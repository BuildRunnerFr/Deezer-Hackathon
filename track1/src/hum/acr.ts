// Reconnaissance d'un air fredonné par ACRCloud (Identification API, « identify protocol 1 »).
// On envoie un enregistrement WAV signé (HMAC-SHA1), on lit les candidats `metadata.humming[]` (fredonnement,
// score 0..1 en texte) et `metadata.music[]` (enregistrement original, score 70..100), puis on ne garde que ceux
// qui ont un identifiant Deezer : fourni par ACRCloud (`external_metadata.deezer.track.id`) ou retrouvé par la
// recherche publique Deezer. Pochette et artistId viennent de `https://api.deezer.com/track/{id}`.
// Les clés et la signature ne sont jamais journalisées ni renvoyées dans un message d'erreur.
import {createHmac} from 'node:crypto';

export type Candidate = {trackId: number; title: string; artist: string; artistId?: number; cover?: string; confidence: number; source: 'acr' | 'local'};
type Options = {transport?: typeof fetch; env?: NodeJS.ProcessEnv; now?: () => number};
type Raw = {title: string; artist: string; confidence: number; deezerId?: number};

const PATH = '/v1/identify';
const DEEZER = 'https://api.deezer.com';
const MAX = 5;
const NO_RESULT = 1001;

// Chaîne signée : méthode, chemin, clé, type de donnée, version de signature, horodatage, séparés par « \n ».
export function signAcr(secret: string, accessKey: string, timestamp: string): string {
  const toSign = ['POST', PATH, accessKey, 'audio', '1', timestamp].join('\n');
  return createHmac('sha1', secret).update(toSign, 'utf8').digest('base64');
}

function config(env: NodeJS.ProcessEnv) {
  const host = env.ACRCLOUD_HOST?.trim(), key = env.ACRCLOUD_ACCESS_KEY?.trim(), secret = env.ACRCLOUD_ACCESS_SECRET?.trim();
  const missing = [!host && 'ACRCLOUD_HOST', !key && 'ACRCLOUD_ACCESS_KEY', !secret && 'ACRCLOUD_ACCESS_SECRET'].filter(Boolean);
  if (missing.length) throw new Error(`ACRCloud n'est pas configuré : il manque ${missing.join(', ')} dans track1/.env (page « Projects » de la console ACRCloud).`);
  const cleanHost = host!.replace(/^https?:\/\//, '').replace(/\/+$/, '');
  if (!/^[a-z0-9.-]+$/i.test(cleanHost)) throw new Error('ACRCLOUD_HOST doit être un nom d’hôte, par exemple identify-eu-west-1.acrcloud.com.');
  return {host: cleanHost, key: key!, secret: secret!};
}

function toId(value: unknown): number | undefined {
  const n = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN;
  return Number.isSafeInteger(n) && n > 0 ? n : undefined;
}

function clamp(n: number): number {return Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));}

// Lit une réponse ACRCloud : humming (score « 0.88 ») et music (score 70..100, ramené à 0..1).
export function parseAcrResponse(body: any): Raw[] {
  const meta = body?.metadata ?? {};
  const read = (items: unknown, scale: (s: unknown) => number): Raw[] =>
    (Array.isArray(items) ? items : []).flatMap((item: any) => {
      const title = typeof item?.title === 'string' ? item.title.trim() : '';
      const artist = Array.isArray(item?.artists) ? item.artists.map((a: any) => a?.name).filter((n: unknown) => typeof n === 'string' && n).join(', ') : '';
      if (!title) return [];
      return [{title, artist, confidence: clamp(scale(item.score)), deezerId: toId(item?.external_metadata?.deezer?.track?.id)}];
    });
  return [
    ...read(meta.humming, s => parseFloat(String(s))),
    ...read(meta.music, s => {const n = parseFloat(String(s)); return n > 1 ? n / 100 : n;}),
  ].sort((a, b) => b.confidence - a.confidence);
}

async function getJson(transport: typeof fetch, url: string): Promise<any> {
  try {
    const res = await transport(url, {headers: {Accept: 'application/json'}});
    if (!res.ok) return undefined;
    const data: any = await res.json();
    return data?.error ? undefined : data;
  } catch {return undefined;}
}

// Recherche Deezer publique (sans clé) quand ACRCloud ne donne pas l'identifiant.
async function searchDeezer(transport: typeof fetch, title: string, artist: string): Promise<number | undefined> {
  const quote = (s: string) => s.replace(/"/g, '');
  const first = artist.split(',')[0]?.trim() ?? '';
  const q = first ? `artist:"${quote(first)}" track:"${quote(title)}"` : `track:"${quote(title)}"`;
  const data = await getJson(transport, `${DEEZER}/search?limit=1&q=${encodeURIComponent(q)}`);
  return toId(data?.data?.[0]?.id);
}

export async function identifyWithAcr(wav: Buffer, opts: Options = {}): Promise<Candidate[]> {
  const transport = opts.transport ?? fetch;
  const {host, key, secret} = config(opts.env ?? process.env);
  if (!wav.length) throw new Error('Enregistrement vide : rien à envoyer à ACRCloud.');
  const timestamp = String(Math.floor((opts.now ?? Date.now)() / 1000));
  const form = new FormData();
  form.append('sample', new Blob([new Uint8Array(wav)], {type: 'audio/wav'}), 'sample.wav');
  form.append('sample_bytes', String(wav.length));
  form.append('access_key', key);
  form.append('data_type', 'audio');
  form.append('signature_version', '1');
  form.append('signature', signAcr(secret, key, timestamp));
  form.append('timestamp', timestamp);

  let body: any;
  try {
    const res = await transport(`https://${host}${PATH}`, {method: 'POST', body: form});
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    body = await res.json();
  } catch (error) {
    throw new Error(`ACRCloud ne répond pas correctement (${error instanceof Error ? error.message : 'erreur réseau'}).`);
  }
  const code = Number(body?.status?.code);
  if (code === NO_RESULT) return [];
  if (code !== 0) throw new Error(`ACRCloud refuse la requête (code ${Number.isFinite(code) ? code : 'inconnu'} : ${typeof body?.status?.msg === 'string' ? body.status.msg.slice(0, 120) : 'sans message'}).`);

  // Identifiant Deezer : donné par ACRCloud, sinon recherche ; les candidats sans identifiant sont écartés.
  const raws = parseAcrResponse(body).slice(0, MAX * 2);
  const byId = new Map<number, Raw & {deezerId: number}>();
  for (const raw of raws) {
    const id = raw.deezerId ?? await searchDeezer(transport, raw.title, raw.artist);
    if (!id) continue;
    const seen = byId.get(id);
    if (!seen || seen.confidence < raw.confidence) byId.set(id, {...raw, deezerId: id});
    if (byId.size >= MAX && !seen) break;
  }

  const picked = [...byId.values()].sort((a, b) => b.confidence - a.confidence).slice(0, MAX);
  return Promise.all(picked.map(async (raw): Promise<Candidate> => {
    const track = await getJson(transport, `${DEEZER}/track/${raw.deezerId}`);
    const candidate: Candidate = {
      trackId: raw.deezerId,
      title: typeof track?.title === 'string' && track.title ? track.title : raw.title,
      artist: typeof track?.artist?.name === 'string' && track.artist.name ? track.artist.name : raw.artist,
      confidence: raw.confidence,
      source: 'acr',
    };
    const artistId = toId(track?.artist?.id);
    if (artistId) candidate.artistId = artistId;
    if (typeof track?.album?.cover_medium === 'string' && track.album.cover_medium.startsWith('https://')) candidate.cover = track.album.cover_medium;
    return candidate;
  }));
}
