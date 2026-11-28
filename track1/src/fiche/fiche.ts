// La fiche « c'est qui ? » d'un artiste (lot « voix », ticket #15).
// Règle de l'équipe : on ne raconte que des artistes dont l'identité est vérifiable.
// Ordre : fiche préparée (relue à la main) → Wikidata + Wikipédia FR → MusicBrainz → refus.
// Rien n'est inventé : la bio est un extrait coupé proprement, jamais une réécriture libre.
import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {PREPARED} from './preparees.ts';

export type Fiche = {
  artistId: string;
  name: string;
  country: string | null;
  /** Texte à dire, environ 20 secondes (350 caractères au plus). */
  bio20s: string;
  human: true;
  sources: string[];
};

export type FicheOptions = {
  cacheDir?: string; // data/fiches/ ; sans dossier, pas de cache disque
  fetcher?: typeof fetch;
  prepared?: Record<string, Fiche>;
};

const USER_AGENT = 'hackathon-music-app/0.1 (local dev)';
const HOSTS = new Set(['www.wikidata.org', 'fr.wikipedia.org', 'musicbrainz.org']);
export const BIO_MAX = 350;

/** Coupe un texte à la dernière phrase entière qui tient dans `max` caractères, sans les parenthèses (illisibles à voix haute). */
export function spokenBio(extract: string, max = BIO_MAX): string {
  let text = extract.replace(/\s+/g, ' ').trim();
  // Les parenthèses et crochets (prononciations, dates de naissance détaillées) se lisent mal.
  for (let i = 0; i < 4 && /[([][^()[\]]*[)\]]/.test(text); i++) text = text.replace(/\s*[([][^()[\]]*[)\]]/g, '');
  text = text.replace(/\s+([,.;:!?])/g, '$1').replace(/\s+/g, ' ').trim();
  if (text.length <= max) return text;
  const sentences = text.match(/[^.!?]+[.!?]+(?=\s|$)/g) || [];
  let out = '';
  for (const sentence of sentences) {
    if ((out + sentence).trim().length > max) break;
    out += sentence;
  }
  out = out.trim();
  if (out) return out;
  // Une seule phrase trop longue : on coupe au dernier mot entier.
  const cut = text.slice(0, max - 1);
  return cut.slice(0, cut.lastIndexOf(' ') > 0 ? cut.lastIndexOf(' ') : cut.length).replace(/[,;:]$/, '') + '…';
}

export function createFiches(options: FicheOptions = {}) {
  const fetcher = options.fetcher || fetch;
  const prepared = options.prepared || PREPARED;
  const memory = new Map<string, Fiche | null>();

  async function getJson(url: string): Promise<any | null> {
    if (!HOSTS.has(new URL(url).host)) throw new Error('invalid_upstream');
    const response = await fetcher(url, {
      redirect: 'follow', signal: AbortSignal.timeout(10_000),
      headers: {'User-Agent': USER_AGENT, Accept: 'application/json'},
    });
    if (response.status === 404) return null;
    // Wikimedia limite les appels par adresse IP, et tout le hackathon partage la même : on le dit, on ne met rien en cache.
    if (response.status === 429) throw new Error('upstream_busy');
    if (!response.ok) throw new Error('upstream_failed');
    return response.json();
  }

  const claimIds = (entity: any, property: string): string[] =>
    (entity?.claims?.[property] || []).map((c: any) => c?.mainsnak?.datavalue?.value?.id).filter((x: unknown) => typeof x === 'string');

  async function fromWikidata(artistId: string): Promise<Fiche | null> {
    const search = await getJson('https://www.wikidata.org/w/api.php?action=query&list=search&format=json&srlimit=1&srsearch=' + encodeURIComponent(`haswbstatement:P2722=${artistId}`));
    const qid: unknown = search?.query?.search?.[0]?.title;
    if (typeof qid !== 'string' || !/^Q\d+$/.test(qid)) return null;
    const entities = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${qid}&props=sitelinks%7Cclaims%7Clabels&sitefilter=frwiki&languages=fr%7Cen`);
    const entity = entities?.entities?.[qid];
    if (!entity) return null;
    const name: string = entity.labels?.fr?.value || entity.labels?.en?.value || '';
    const title: string | undefined = entity.sitelinks?.frwiki?.title;
    if (!name || !title) return null; // pas de page Wikipédia FR : MusicBrainz prend le relais
    const summary = await getJson('https://fr.wikipedia.org/api/rest_v1/page/summary/' + encodeURIComponent(title.replace(/ /g, '_')));
    const extract: unknown = summary?.extract;
    if (typeof extract !== 'string' || extract.trim().length < 40 || summary?.type === 'disambiguation') return null;
    // Pays d'origine (P495), sinon nationalité (P27).
    const countryId = claimIds(entity, 'P495')[0] || claimIds(entity, 'P27')[0];
    let country: string | null = null;
    if (countryId) {
      const c = await getJson(`https://www.wikidata.org/w/api.php?action=wbgetentities&format=json&ids=${countryId}&props=labels&languages=fr`).catch(() => null);
      country = c?.entities?.[countryId]?.labels?.fr?.value || null;
    }
    return {
      artistId, name, country, bio20s: spokenBio(extract), human: true,
      sources: [`https://www.wikidata.org/wiki/${qid}`, `https://fr.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`],
    };
  }

  async function fromMusicBrainz(artistId: string): Promise<Fiche | null> {
    const link = await getJson('https://musicbrainz.org/ws/2/url?fmt=json&inc=artist-rels&resource=' + encodeURIComponent(`https://www.deezer.com/artist/${artistId}`));
    const artist = (link?.relations || []).map((r: any) => r?.artist).find((a: any) => a?.id && a?.name);
    if (!artist) return null;
    const detail = await getJson(`https://musicbrainz.org/ws/2/artist/${encodeURIComponent(artist.id)}?fmt=json`).catch(() => null);
    const kind = detail?.type === 'Group' ? 'un groupe' : 'un artiste';
    const area: string | null = detail?.area?.name || null;
    const year: string | undefined = typeof detail?.['life-span']?.begin === 'string' ? detail['life-span'].begin.slice(0, 4) : undefined;
    const note: string = typeof detail?.disambiguation === 'string' ? detail.disambiguation : '';
    let bio = `${artist.name} est ${kind}`;
    if (area) bio += ` référencé en ${area}`;
    if (year) bio += `, actif depuis ${year}`;
    bio += '.';
    if (note) bio += ` Sur MusicBrainz, sa fiche précise : ${note}.`;
    return {artistId, name: artist.name, country: area, bio20s: spokenBio(bio), human: true, sources: [`https://musicbrainz.org/artist/${artist.id}`]};
  }

  /** La fiche d'un artiste Deezer, ou `null` si son identité n'est pas vérifiable (ni Wikidata, ni MusicBrainz). */
  async function fiche(artistId: string): Promise<Fiche | null> {
    if (!/^\d{1,12}$/.test(artistId)) throw new Error('invalid_artist');
    if (prepared[artistId]) return prepared[artistId];
    if (memory.has(artistId)) return memory.get(artistId)!;
    const file = options.cacheDir ? join(options.cacheDir, `${artistId}.json`) : null;
    if (file) {
      try { const cached = JSON.parse(await readFile(file, 'utf8')); memory.set(artistId, cached); return cached; } catch { /* pas en cache */ }
    }
    const found = (await fromWikidata(artistId)) || (await fromMusicBrainz(artistId));
    memory.set(artistId, found);
    if (file) {
      try { await mkdir(options.cacheDir!, {recursive: true}); await writeFile(file, JSON.stringify(found, null, 1)); } catch { /* cache facultatif */ }
    }
    return found;
  }

  return {fiche};
}
