// Lot voix (ticket #15). Les réponses de l'API publique Deezer, gardées sur le disque (data/voix/deezer/, hors git).
//
// Pourquoi : au pitch, quinze équipes sortent par la même adresse, et le quota de l'API (50 appels par 5 s et par
// adresse) se partage entre toutes. Une demande déjà faite une fois (une répétition le matin, un essai la veille) ne
// doit plus dépendre du réseau : fiche d'un artiste, ses titres les plus écoutés, une recherche.
//
// Règle : une réponse de moins de six heures est resservie sans appel. Plus vieille, on redemande ; si l'API refuse
// (quota, panne, erreur) ou tarde plus de 1,5 s, l'ancienne réponse sert. Une erreur n'est jamais gardée. Tout ce qui
// n'est pas un GET vers api.deezer.com passe tel quel. Le moindre souci du cache lui-même retombe sur l'appel direct.
import {createHash} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

type Entry = {at: number; body: string};

export function createDeezerCache(options: {dir: string; fetcher?: typeof fetch; freshMs?: number; staleAfterMs?: number; now?: () => number; log?: (message: string, error?: unknown) => void}): typeof fetch {
  const inner = options.fetcher ?? fetch, fresh = options.freshMs ?? 6 * 3600_000, patience = options.staleAfterMs ?? 1500, now = options.now ?? Date.now;
  const memory = new Map<string, Entry>();
  const fileOf = (url: string) => join(options.dir, `${createHash('sha1').update(url).digest('hex')}.json`);
  const json = (body: string) => new Response(body, {status: 200, headers: {'Content-Type': 'application/json'}});

  async function load(url: string): Promise<Entry | null> {
    const kept = memory.get(url);
    if (kept) return kept;
    try {
      const read = JSON.parse(await readFile(fileOf(url), 'utf8'));
      if (read?.url !== url || typeof read.body !== 'string') return null;
      const entry = {at: Number(read.at) || 0, body: read.body};
      memory.set(url, entry);
      return entry;
    } catch { return null; }
  }
  async function store(url: string, body: string): Promise<void> {
    const entry = {at: now(), body};
    memory.set(url, entry);
    if (memory.size > 2000) memory.delete(memory.keys().next().value!);
    try {
      await mkdir(options.dir, {recursive: true});
      const file = fileOf(url);
      await writeFile(`${file}.tmp`, JSON.stringify({url, at: entry.at, body}));
      await rename(`${file}.tmp`, file); // fichier temporaire puis renommage : jamais de JSON tronqué
    } catch (error) { options.log?.('cache Deezer non écrit', error); }
  }

  /** L'appel réseau : la réponse si elle est bonne (et on la garde), sinon null. */
  async function ask(input: any, init: any, url: string): Promise<string | null> {
    const response = await inner(input, init);
    if (!response.ok) return null;
    const body = await response.text();
    let parsed: any = null;
    try { parsed = JSON.parse(body); } catch { return null; }
    if (!parsed || parsed.error) return null; // quota dépassé : Deezer répond 200 avec {error}
    if (body.length <= 300_000) void store(url, body);
    return body;
  }

  return (async (input: any, init?: any) => {
    let url = '';
    try { url = typeof input === 'string' ? input : String(input?.url ?? input); } catch { /* entrée inattendue : appel direct */ }
    if (!url.startsWith('https://api.deezer.com/') || String(init?.method || 'GET').toUpperCase() !== 'GET') return inner(input, init);
    let kept: Entry | null = null;
    try { kept = await load(url); } catch { kept = null; }
    if (kept && now() - kept.at < fresh) return json(kept.body);
    if (!kept) {
      // Rien de gardé : l'appel direct, tel quel pour l'appelant (ses erreurs, ses délais), la bonne réponse gardée au passage.
      const response = await inner(input, init);
      if (!response.ok) return response;
      const body = await response.text();
      try { const parsed = JSON.parse(body); if (parsed && !parsed.error && body.length <= 300_000) void store(url, body); } catch { /* pas du JSON : rendu tel quel */ }
      return json(body);
    }
    // Une ancienne réponse existe : le réseau a 1,5 s pour faire mieux, sinon elle sert.
    const old = kept.body;
    const network = ask(input, init, url).catch(() => null);
    const late = new Promise<null>(done => { const timer = setTimeout(() => done(null), patience); void network.finally(() => clearTimeout(timer)); });
    return json((await Promise.race([network, late])) ?? old);
  }) as typeof fetch;
}
