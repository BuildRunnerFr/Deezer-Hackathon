// « Humain vérifié » : l'API Deezer ne dit pas si un son est généré par IA. On ne présente un artiste peu connu
// que s'il a une fiche publique qui le relie à son identifiant Deezer :
// 1. Wikidata, propriété P2722 (identifiant d'artiste Deezer), élément de type humain ou groupe de musique ;
// 2. à défaut, MusicBrainz, lien vers https://www.deezer.com/artist/<id> rattaché à une personne ou un groupe.
// Les réponses (positives et négatives) sont gardées dans data/humains.json ; une panne réseau n'est jamais gardée.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {dataDir} from './graph.ts';

export type HumanCheck = {human: boolean; source?: 'Wikidata' | 'MusicBrainz'; url?: string};
export type Verifier = (artistIds: number[]) => Promise<Map<number, HumanCheck>>;

const USER_AGENT = 'deezer-hackathon-trajet/0.1 (https://github.com/BuildRunnerFr/Deezer-Hackathon)';
const WIKIDATA = 'https://query.wikidata.org/sparql';
const MUSICBRAINZ = 'https://musicbrainz.org/ws/2/url';
const MAX_MUSICBRAINZ = 4; // MusicBrainz demande au plus une requête par seconde
const delay = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function askWikidata(ids: number[], fetchImpl: typeof fetch): Promise<Map<number, HumanCheck>> {
  // Humain (Q5), groupe de musique (Q215380) ou ensemble musical (Q2088357), sous-classes comprises.
  const query = `SELECT ?id ?item WHERE { VALUES ?id { ${ids.map((i) => `"${i}"`).join(' ')} } ?item wdt:P2722 ?id .
    { ?item wdt:P31 wd:Q5 } UNION { ?item wdt:P31/wdt:P279* wd:Q215380 } UNION { ?item wdt:P31/wdt:P279* wd:Q2088357 } }`;
  const res = await fetchImpl(`${WIKIDATA}?${new URLSearchParams({query})}`, {
    headers: {Accept: 'application/sparql-results+json', 'User-Agent': USER_AGENT}, signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`wikidata_${res.status}`);
  const body = await res.json() as {results: {bindings: {id: {value: string}; item: {value: string}}[]}};
  const found = new Map<number, HumanCheck>();
  for (const b of body.results.bindings) found.set(Number(b.id.value), {human: true, source: 'Wikidata', url: b.item.value});
  return found;
}

async function askMusicBrainz(id: number, fetchImpl: typeof fetch): Promise<HumanCheck> {
  const params = new URLSearchParams({resource: `https://www.deezer.com/artist/${id}`, inc: 'artist-rels', fmt: 'json'});
  const res = await fetchImpl(`${MUSICBRAINZ}?${params}`, {headers: {Accept: 'application/json', 'User-Agent': USER_AGENT}, signal: AbortSignal.timeout(6000)});
  if (res.status === 404) return {human: false};
  if (!res.ok) throw new Error(`musicbrainz_${res.status}`);
  const body = await res.json() as {relations?: {artist?: {id: string; type?: string}}[]};
  const artist = body.relations?.map((r) => r.artist).find((a) => a && (a.type === 'Person' || a.type === 'Group'));
  return artist ? {human: true, source: 'MusicBrainz', url: `https://musicbrainz.org/artist/${artist.id}`} : {human: false};
}

export function createVerifier(options: {cachePath?: string; fetchImpl?: typeof fetch; musicBrainzDelay?: number} = {}): Verifier {
  const cachePath = options.cachePath || join(dataDir(), 'humains.json');
  const fetchImpl = options.fetchImpl || fetch;
  const pause = options.musicBrainzDelay ?? 1100;
  // mb = MusicBrainz déjà interrogé pour cet artiste.
  let cache: Record<string, HumanCheck & {mb?: boolean}> = {};
  try { cache = JSON.parse(readFileSync(cachePath, 'utf8')); } catch { /* pas encore de cache : il naît au premier appel */ }
  const save = () => {
    try { mkdirSync(dirname(cachePath), {recursive: true}); writeFileSync(cachePath, JSON.stringify(cache, null, 1)); } catch (error) { console.warn('Cache des vérifications non écrit', error instanceof Error ? error.message : error); }
  };
  return async (artistIds) => {
    let changed = false;
    const unknown = artistIds.filter((id) => !cache[id]);
    if (unknown.length) {
      try {
        const found = await askWikidata(unknown, fetchImpl);
        for (const id of unknown) cache[id] = found.get(id) || {human: false};
        changed = true;
      } catch (error) { console.warn('Wikidata injoignable', error instanceof Error ? error.message : error); }
    }
    // MusicBrainz pour les premiers candidats que Wikidata ne confirme pas, dans l'ordre de préférence reçu.
    let asked = 0;
    for (const id of artistIds) {
      const entry = cache[id];
      if ((entry && (entry.human || entry.mb)) || asked >= MAX_MUSICBRAINZ) continue;
      if (asked++) await delay(pause);
      try {
        const check = await askMusicBrainz(id, fetchImpl);
        if (check.human || entry) { cache[id] = {...check, mb: true}; changed = true; } // un négatif n'est gardé que si Wikidata a aussi répondu
      } catch (error) { console.warn('MusicBrainz injoignable', error instanceof Error ? error.message : error); }
    }
    if (changed) save();
    return new Map(artistIds.filter((id) => cache[id]).map((id) => {
      const {human, source, url} = cache[id];
      return [id, {human, source, url}];
    }));
  };
}
