// Reconnaissance d'un air fredonné par ACRCloud (Identification API, « identify protocol 1 »).
// On envoie un enregistrement WAV signé (HMAC-SHA1), on lit les candidats `metadata.humming[]` (fredonnement,
// score 0..1 en texte) et `metadata.music[]` (enregistrement original, score 70..100), puis on ne garde que ceux
// qui ont un identifiant Deezer : fourni par ACRCloud (`external_metadata.deezer.track.id`) ou retrouvé par la
// recherche publique Deezer. Pochette et artistId viennent de `https://api.deezer.com/track/{id}`.
// Un fredonnement envoyé tel quel (data_type=audio) renvoie le code 2004 « Can't generate fingerprint » : ACRCloud attend
// une empreinte de fredonnement (champ sample_hum, data_type=fingerprint), calculée sur la machine par la bibliothèque
// officielle pyacrcloud via scripts/hum/acr_empreinte.py. Si ce calcul est impossible (pas d'uv, pas de réseau pour
// l'installer), on retombe sur l'envoi audio, qui reconnaît encore un enregistrement original.
// Les clés et la signature ne sont jamais journalisées ni renvoyées dans un message d'erreur.
import {createHmac} from 'node:crypto';
import {execFile} from 'node:child_process';
import {homedir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodeWav, encodeWav} from './wav.ts';
import {treat} from './prepare.ts';

// startMs : où démarrer le morceau complet pour tomber sur le passage fredonné (début du passage reconnu moins 2 s).
export type Candidate = {trackId: number; title: string; artist: string; artistId?: number; cover?: string; startMs?: number; confidence: number; source: 'acr' | 'local'};
// Une empreinte par fenêtre : la prise entière, puis jusqu'à deux extraits plus courts (offsetMs, durationMs dans la prise nettoyée).
export type Fingerprints = {sampleHum?: Buffer; sample?: Buffer; label?: string; offsetMs?: number; durationMs?: number};
/** Ce qu'on envoie à ACRCloud : l'empreinte calculée ici (défaut), la prise nettoyée telle quelle (data_type=audio), ou les deux. */
export type Route = 'fingerprint' | 'audio' | 'both';
type Options = {route?: Route; audioRate?: number; transport?: typeof fetch; env?: NodeJS.ProcessEnv; now?: () => number; fingerprint?: (wav: Buffer, env: NodeJS.ProcessEnv) => Promise<Fingerprints[] | Fingerprints | null>; qpsDelayMs?: number};
type Raw = {title: string; artist: string; confidence: number; deezerId?: number; startMs?: number};

const PATH = '/v1/identify';
const DEEZER = 'https://api.deezer.com';
const MAX = 5;
const NO_RESULT = 1001;
const QPS = 2; // limite de l'essai ACRCloud : 2 requêtes par seconde
const SEEN_AGAIN = 0.8; // un titre revu dans une autre fenêtre : la part de doute restante est multipliée par 0,8
const TRACK1 = fileURLToPath(new URL('../../', import.meta.url));
const SCRIPT = join(TRACK1, 'scripts', 'hum', 'acr_empreinte.py');

// Chaîne signée : méthode, chemin, clé, type de donnée, version de signature, horodatage, séparés par « \n ».
export function signAcr(secret: string, accessKey: string, timestamp: string, dataType: 'audio' | 'fingerprint' = 'audio'): string {
  const toSign = ['POST', PATH, accessKey, dataType, '1', timestamp].join('\n');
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

// Début du passage reconnu dans le morceau complet, moins START_LEAD_MS pour entendre l'entrée.
// music[] : db_begin_time_offset_ms (position du début de la reconnaissance dans le morceau de référence).
// humming[] : seul play_offset_ms est documenté (« position de la reconnaissance ») ; comme pour music, c'est la position atteinte
// en fin d'extrait, donc on retire la durée de l'enregistrement. Offset absent, négatif, non numérique ou au-delà de la durée : rien.
export const START_LEAD_MS = 2000;
const ms = (v: unknown): number | undefined => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && /^\d+(\.\d+)?$/.test(v.trim()) ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? n : undefined;
};
export function passageStart(item: any, sampleMs?: number): number | undefined {
  const duration = ms(item?.duration_ms);
  let begin = ms(item?.db_begin_time_offset_ms);
  if (begin === undefined) {
    const play = ms(item?.play_offset_ms);
    if (play === undefined) return undefined;
    begin = Math.max(0, play - (sampleMs ?? 0));
  }
  if (duration !== undefined && begin >= duration) return undefined; // incohérent : après la fin du morceau
  return Math.max(0, Math.round(begin - START_LEAD_MS));
}

// Lit une réponse ACRCloud : humming (score « 0.88 ») et music (score 70..100, ramené à 0..1).
export function parseAcrResponse(body: any, sampleMs?: number): Raw[] {
  const meta = body?.metadata ?? {};
  const read = (items: unknown, scale: (s: unknown) => number): Raw[] =>
    (Array.isArray(items) ? items : []).flatMap((item: any) => {
      const title = typeof item?.title === 'string' ? item.title.trim() : '';
      const artist = Array.isArray(item?.artists) ? item.artists.map((a: any) => a?.name).filter((n: unknown) => typeof n === 'string' && n).join(', ') : '';
      if (!title) return [];
      const startMs = passageStart(item, sampleMs);
      return [{title, artist, confidence: clamp(scale(item.score)), deezerId: toId(item?.external_metadata?.deezer?.track?.id), ...(startMs !== undefined ? {startMs} : {})}];
    });
  return [
    ...read(meta.humming, s => parseFloat(String(s))),
    ...read(meta.music, s => {const n = parseFloat(String(s)); return n > 1 ? n / 100 : n;}),
  ].sort((a, b) => b.confidence - a.confidence);
}

// Lance scripts/hum/acr_empreinte.py par uv (ACRCLOUD_UV, sinon uv du PATH, ~/bin, ~/.local/bin, Homebrew).
// Le premier lancement installe pyacrcloud dans le cache d'uv. Renvoie null si aucun uv ne marche.
function runUv(uv: string, wav: Buffer): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = execFile(uv, ['run', '-q', '-p', '3.12', '--no-project', '--with', 'pyacrcloud', '--with', 'numpy', 'python', SCRIPT],
      {cwd: TRACK1, timeout: 90_000, maxBuffer: 4 * 1024 * 1024, encoding: 'utf8'},
      (error, stdout) => error ? reject(error) : resolve(stdout));
    child.stdin?.end(wav);
  });
}
let warned = false;
export async function fingerprintWithSdk(wav: Buffer, env: NodeJS.ProcessEnv): Promise<Fingerprints[] | null> {
  const home = homedir();
  const uvs = [env.ACRCLOUD_UV, 'uv', join(home, 'bin', 'uv'), join(home, '.local', 'bin', 'uv'), '/opt/homebrew/bin/uv'].filter((u): u is string => !!u);
  for (const uv of uvs) {
    try {
      const out = JSON.parse((await runUv(uv, wav)).trim().split('\n').pop() ?? '{}');
      const decode = (v: unknown) => typeof v === 'string' && v ? Buffer.from(v, 'base64') : undefined;
      const num = (v: unknown) => typeof v === 'number' && Number.isFinite(v) ? v : undefined;
      const prints: Fingerprints[] = (Array.isArray(out.windows) ? out.windows : []).map((w: any) => ({
        sampleHum: decode(w?.sample_hum), sample: decode(w?.sample), label: typeof w?.label === 'string' ? w.label : undefined,
        offsetMs: num(w?.offset_ms), durationMs: num(w?.duration_ms),
      })).filter((p: Fingerprints) => p.sampleHum || p.sample);
      return prints.length ? prints : null;
    } catch (error: any) {
      if (error?.code === 'ENOENT') continue; // cet uv n'existe pas, on essaie le suivant
      break;
    }
  }
  if (!warned) {warned = true; console.warn('Empreinte de fredonnement ACRCloud impossible (uv ou pyacrcloud indisponible) : envoi audio brut, les fredonnements risquent le code 2004.');}
  return null;
}

// Deezer limite à 50 requêtes par 5 s (erreur code 4 « Quota limit exceeded ») : on attend et on réessaie deux fois.
async function getJson(transport: typeof fetch, url: string, retries = 2): Promise<any> {
  try {
    const res = await transport(url, {headers: {Accept: 'application/json'}});
    if (!res.ok) return undefined;
    const data: any = await res.json();
    if (data?.error?.code === 4 && retries > 0) {
      await new Promise(resolve => setTimeout(resolve, 1500));
      return getJson(transport, url, retries - 1);
    }
    return data?.error ? undefined : data;
  } catch {return undefined;}
}

// Recherche Deezer publique (sans clé) quand ACRCloud ne donne pas l'identifiant.
async function searchDeezer(transport: typeof fetch, title: string, artist: string): Promise<number | undefined> {
  const quote = (s: string) => s.replace(/"/g, '');
  const first = artist.split(',')[0]?.trim() ?? '';
  const q = first ? `artist:"${quote(first)}" track:"${quote(title)}"` : `track:"${quote(title)}"`;
  const data = await getJson(transport, `${DEEZER}/search?limit=1&q=${encodeURIComponent(q)}`);
  const id = toId(data?.data?.[0]?.id);
  if (id) return id;
  // Titre trop précis (« Volta La Carta (Live Tour …) ») : nouvel essai sans parenthèses ni crochets.
  const short = title.replace(/\s*[([][^)\]]*[)\]]/g, '').trim();
  if (short && short !== title) return searchDeezer(transport, short, artist);
  // Recherche stricte vide (accents, artistes multiples) : recherche libre, gardée seulement si le titre concorde
  // (sans accents, casse ni parenthèses) ; une reprise du même titre est acceptée.
  const loose = await getJson(transport, `${DEEZER}/search?limit=5&q=${encodeURIComponent(`${first} ${title}`.trim())}`);
  const norm = (v: unknown) => String(v ?? '').replace(/\s*[([][^)\]]*[)\]]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const hit = (Array.isArray(loose?.data) ? loose.data : []).find((t: any) => norm(t?.title) === norm(title));
  return toId(hit?.id);
}

// Fusion des fenêtres : un titre (sans accents ni parenthèses, premier artiste) garde sa meilleure confiance,
// et chaque fenêtre supplémentaire qui le revoit réduit le doute restant (1 − c) d'un facteur SEEN_AGAIN.
const titleKey = (r: Raw) => [r.title, r.artist.split(',')[0] ?? ''].map(v => v.replace(/\s*[([][^)\]]*[)\]]/g, '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()).join('|');
export function mergeWindows(windows: Raw[][]): Raw[] {
  const best = new Map<string, {raw: Raw; seen: number}>();
  for (const raws of windows) {
    const once = new Map<string, Raw>();
    for (const raw of raws) {const k = titleKey(raw); if (!once.has(k) || once.get(k)!.confidence < raw.confidence) once.set(k, raw);}
    for (const [k, raw] of once) {
      const prev = best.get(k);
      best.set(k, {raw: !prev || prev.raw.confidence < raw.confidence ? {...raw, deezerId: raw.deezerId ?? prev?.raw.deezerId} : {...prev.raw, deezerId: prev.raw.deezerId ?? raw.deezerId}, seen: (prev?.seen ?? 0) + 1});
    }
  }
  return [...best.values()].map(({raw, seen}) => ({...raw, confidence: clamp(1 - (1 - raw.confidence) * SEEN_AGAIN ** (seen - 1))}))
    .sort((a, b) => b.confidence - a.confidence);
}

/** Rééchantillonne par moyenne glissante puis interpolation linéaire : suffisant pour descendre une voix à 8 ou 16 kHz. */
export function resample(samples: Float32Array, from: number, to: number): Float32Array {
  if (from === to || !samples.length) return samples;
  const ratio = from / to, out = new Float32Array(Math.max(1, Math.floor(samples.length / ratio)));
  const half = Math.max(0, Math.floor(ratio / 2));
  for (let i = 0; i < out.length; i++) {
    const center = i * ratio, lo = Math.floor(center), frac = center - lo;
    if (half) { // descente : moyenne des échantillons autour du point, pour ne pas replier les aigus
      let sum = 0, n = 0;
      for (let k = Math.max(0, lo - half); k <= Math.min(samples.length - 1, lo + half); k++) {sum += samples[k]; n++;}
      out[i] = n ? sum / n : 0;
    } else out[i] = samples[lo] * (1 - frac) + (samples[Math.min(samples.length - 1, lo + 1)] ?? 0) * frac;
  }
  return out;
}

/**
 * La prise telle qu'on l'envoie en data_type=audio : silences du début et de la fin coupés, bande voix, niveau ramené,
 * puis WAV mono 16 bits à `rate` Hz (8 000 ou 16 000). Un enregistrement illisible part tel quel.
 */
export function audioSample(wav: Buffer, rate = 8000): Buffer {
  try {
    const pcm = decodeWav(treat(wav, {trim: true, band: true, normalize: true}));
    return encodeWav(resample(pcm.samples, pcm.sampleRate, rate), rate);
  } catch {return wav;}
}

// Une requête signée : empreinte(s) en data_type=fingerprint, ou WAV brut en data_type=audio si aucune empreinte.
async function askAcr(transport: typeof fetch, host: string, accessKey: string, secret: string, now: (() => number) | undefined, prints: Fingerprints | null, wav?: Buffer): Promise<any> {
  const dataType = prints ? 'fingerprint' : 'audio';
  const timestamp = String(Math.floor((now ?? Date.now)() / 1000));
  const form = new FormData();
  const file = (name: string, bytes: Buffer, type: string) => {
    form.append(name, new Blob([new Uint8Array(bytes)], {type}), name);
    form.append(`${name}_bytes`, String(bytes.length));
  };
  if (!prints) file('sample', wav!, 'audio/wav');
  else {
    if (prints.sample) file('sample', prints.sample, 'application/octet-stream');
    if (prints.sampleHum) file('sample_hum', prints.sampleHum, 'application/octet-stream');
  }
  form.append('access_key', accessKey);
  form.append('data_type', dataType);
  form.append('signature_version', '1');
  form.append('signature', signAcr(secret, accessKey, timestamp, dataType));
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
  if (code === NO_RESULT) return {};
  if (code !== 0) throw new Error(`ACRCloud refuse la requête (code ${Number.isFinite(code) ? code : 'inconnu'} : ${typeof body?.status?.msg === 'string' ? body.status.msg.slice(0, 120) : 'sans message'}).`);
  return body;
}

export async function identifyWithAcr(wav: Buffer, opts: Options = {}): Promise<Candidate[]> {
  const transport = opts.transport ?? fetch;
  const env = opts.env ?? process.env;
  const {host, key, secret} = config(env);
  if (!wav.length) throw new Error('Enregistrement vide : rien à envoyer à ACRCloud.');
  const asked = opts.route ?? env.ACR_ROUTE;
  const route: Route = asked === 'audio' || asked === 'both' ? asked : 'fingerprint';
  const rate = [8000, 16000].includes(Number(opts.audioRate ?? env.ACR_AUDIO_RATE)) ? Number(opts.audioRate ?? env.ACR_AUDIO_RATE) : 8000;
  const got = route === 'audio' ? null : await (opts.fingerprint ?? fingerprintWithSdk)(wav, env).catch(() => null);
  const prints = got === null ? [] : Array.isArray(got) ? got : [got];
  let sampleMs: number | undefined;
  try {const pcm = decodeWav(wav); sampleMs = (pcm.samples.length / pcm.sampleRate) * 1000;} catch {}

  // Une requête par fenêtre, au plus QPS à la fois, une seconde entre deux vagues.
  const jobs: (() => Promise<Raw[]>)[] = prints.length
    ? prints.map(p => () => askAcr(transport, host, key, secret, opts.now, p).then(body => parseAcrResponse(body, p.durationMs ?? sampleMs)))
    : [() => askAcr(transport, host, key, secret, opts.now, null, route === 'audio' ? audioSample(wav, rate) : wav).then(body => parseAcrResponse(body, sampleMs))];
  // Voie « both » : la prise nettoyée part aussi en audio ; un refus (code 2004) n'annule pas les empreintes.
  if (route === 'both' && prints.length) jobs.push(() => askAcr(transport, host, key, secret, opts.now, null, audioSample(wav, rate)).then(body => parseAcrResponse(body, sampleMs)));
  const results: PromiseSettledResult<Raw[]>[] = [];
  let wave = 0;
  for (let i = 0; i < jobs.length; i += QPS) {
    // La seconde se compte depuis le départ de la vague précédente (limite : QPS requêtes par seconde), pas depuis son retour.
    if (i) await new Promise(resolve => setTimeout(resolve, Math.max(0, wave + (opts.qpsDelayMs ?? 1000) - Date.now())));
    wave = Date.now();
    results.push(...await Promise.allSettled(jobs.slice(i, i + QPS).map(job => job())));
  }
  const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failed && results.every(r => r.status === 'rejected')) throw failed.reason;
  const raws = mergeWindows(results.flatMap(r => r.status === 'fulfilled' ? [r.value] : [])).slice(0, MAX * 2);
  const byId = new Map<number, Raw & {deezerId: number}>();
  // Identifiants manquants cherchés à plusieurs en même temps (par paquets de 4), puis lus dans l'ordre : même résultat.
  const found = new Map<Raw, Promise<number | undefined>>();
  for (const [n, raw] of raws.entries()) {
    if (!found.has(raw)) for (const next of raws.slice(n, n + 4)) found.set(next, Promise.resolve(next.deezerId ?? searchDeezer(transport, next.title, next.artist)));
    const id = await found.get(raw);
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
    if (raw.startMs !== undefined) candidate.startMs = raw.startMs;
    const artistId = toId(track?.artist?.id);
    if (artistId) candidate.artistId = artistId;
    if (typeof track?.album?.cover_medium === 'string' && track.album.cover_medium.startsWith('https://')) candidate.cover = track.album.cover_medium;
    return candidate;
  }));
}
