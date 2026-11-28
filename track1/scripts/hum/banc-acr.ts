// Banc d'essai du fredonnement : transport ACRCloud économe, à passer à identifyWithAcr({transport}).
// - Cache par empreinte : la clé est le SHA-256 des empreintes envoyées (sample_hum, sample) ; une requête déjà faite
//   n'est jamais rejouée, la réponse brute est relue depuis <dossier>/acr-cache/<clé>.json.
// - Quota strict : compteur persistant dans <dossier>/quota.json ; au-delà de `max` requêtes, plus aucun envoi (erreur quota_atteint).
// - Débit : au plus 2 requêtes par seconde (écart minimal de 600 ms, mémorisé dans le même fichier).
// Les autres adresses (API Deezer) passent par `deezerCache` : réponses JSON gardées sur disque, pour ne pas solliciter Deezer à chaque passe.
// Aucune clé n'est lue ni écrite ici : la signature est faite par acr.ts, qui reçoit les clés par l'environnement.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {join} from 'node:path';

export const QUOTA_MAX = 300;
export const MIN_GAP_MS = 600;
type Quota = {count: number; last: number; log: {at: string; key: string; ms: number}[]};
export type AcrStats = {cached: number; sent: number};

export function readQuota(dir: string): Quota {
  const f = join(dir, 'quota.json');
  return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : {count: 0, last: 0, log: []};
}

// Clé de cache : empreintes envoyées, dans l'ordre des champs, et type de donnée.
export async function formKey(form: FormData): Promise<string> {
  const h = createHash('sha256');
  for (const name of ['data_type', 'sample', 'sample_hum']) {
    const v = form.get(name);
    if (v === null) continue;
    h.update(name + '\0');
    h.update(typeof v === 'string' ? v : new Uint8Array(await v.arrayBuffer()));
    h.update('\0');
  }
  return h.digest('hex');
}

export function createBancTransport(dir: string, opts: {max?: number; fetch?: typeof fetch; now?: () => number; sleep?: (ms: number) => Promise<void>} = {}) {
  const max = opts.max ?? QUOTA_MAX;
  const real = opts.fetch ?? fetch;
  const now = opts.now ?? Date.now;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>(r => setTimeout(r, ms)));
  const cacheDir = join(dir, 'acr-cache'), deezerDir = join(dir, 'deezer-cache');
  mkdirSync(cacheDir, {recursive: true}); mkdirSync(deezerDir, {recursive: true});
  const stats: AcrStats = {cached: 0, sent: 0};
  let lastKey = '', lastLatency = 0, lastCached = false;
  const json = (body: unknown) => new Response(JSON.stringify(body), {status: 200, headers: {'content-type': 'application/json'}});

  const transport = (async (input: any, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url.includes('/v1/identify')) {
      const key = await formKey(init!.body as FormData);
      lastKey = key;
      const file = join(cacheDir, `${key}.json`);
      if (existsSync(file)) {
        const hit = JSON.parse(readFileSync(file, 'utf8'));
        stats.cached++; lastCached = true; lastLatency = hit.ms ?? 0;
        return json(hit.body);
      }
      const q = readQuota(dir);
      if (q.count >= max) throw new Error(`quota_atteint (${q.count}/${max})`);
      const wait = q.last + MIN_GAP_MS - now();
      if (wait > 0) await sleep(wait);
      q.count++; q.last = now();
      writeFileSync(join(dir, 'quota.json'), JSON.stringify(q, null, 1)); // compté avant l'envoi : un échec réseau compte aussi
      const t0 = now();
      const res = await real(url, init);
      const body = await res.json();
      const ms = now() - t0;
      q.log.push({at: new Date(t0).toISOString(), key, ms});
      writeFileSync(join(dir, 'quota.json'), JSON.stringify(q, null, 1));
      if (res.ok) writeFileSync(file, JSON.stringify({ms, body}));
      stats.sent++; lastCached = false; lastLatency = ms;
      return json(body);
    }
    return deezerCache(deezerDir, real)(input, init);
  }) as typeof fetch;
  return {transport, stats, last: () => ({key: lastKey, ms: lastLatency, cached: lastCached})};
}

// Cache disque des réponses GET de l'API Deezer (identifiants, recherches : pas d'URL d'extrait réutilisée).
export function deezerCache(dir: string, real: typeof fetch = fetch): typeof fetch {
  mkdirSync(dir, {recursive: true});
  let next = 0;
  return (async (input: any, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    const file = join(dir, createHash('sha1').update(url).digest('hex') + '.json');
    if (existsSync(file)) return new Response(readFileSync(file), {status: 200, headers: {'content-type': 'application/json'}});
    const wait = next - Date.now(); next = Math.max(Date.now(), next) + 130;
    if (wait > 0) await new Promise(r => setTimeout(r, wait));
    const res = await real(url, init);
    const text = await res.text();
    if (res.ok && !/"error"/.test(text.slice(0, 200))) writeFileSync(file, text);
    return new Response(text, {status: res.status, headers: {'content-type': 'application/json'}});
  }) as typeof fetch;
}
