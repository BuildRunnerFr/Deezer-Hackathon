// Réponses figées de la salle, gardées sur disque dans data/room/ (ignoré par git : ce sont des données Deezer).
// Une répétition connectée remplit le magasin ; le jour de la démo, sans réseau ni session, la salle rejoue
// les mêmes réponses (catalogue Deezer, mixes trackMix par paire).
import {readFileSync, writeFileSync, mkdirSync, renameSync} from 'node:fs';
import {dirname} from 'node:path';

export type JsonStore = {
  get(key: string): unknown;
  set(key: string, value: unknown): void;
  keys?(): string[]; // toutes les clés (l'écoute en tire la proximité ordinaire d'un mot)
};

/** Un magasin clé → valeur JSON dans un fichier. Lecture au premier accès, écriture groupée 500 ms après un changement. */
export function createJsonStore(file: string, log: (message: string, error?: unknown) => void = () => {}): JsonStore {
  let data: Record<string, unknown> | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const load = () => {
    if (data) return data;
    try {
      data = JSON.parse(readFileSync(file, 'utf8'));
      if (!data || typeof data !== 'object') data = {};
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') log(`magasin illisible, on repart de zéro : ${file}`, error);
      data = {};
    }
    return data;
  };
  const flush = () => {
    try {
      mkdirSync(dirname(file), {recursive: true});
      writeFileSync(file + '.tmp', JSON.stringify(data));
      renameSync(file + '.tmp', file); // écriture atomique : jamais de fichier à moitié écrit
    } catch (error) {
      log(`magasin non écrit : ${file}`, error);
    }
  };
  return {
    get: (key) => load()[key],
    keys: () => Object.keys(load()),
    set(key, value) {
      load()[key] = value;
      clearTimeout(timer);
      timer = setTimeout(flush, 500);
      timer.unref?.();
    },
  };
}

/** Un magasin en mémoire, pour les tests. */
export function memoryStore(): JsonStore & {data: Record<string, unknown>} {
  const data: Record<string, unknown> = {};
  return {data, get: (k) => data[k], keys: () => Object.keys(data), set: (k, v) => {data[k] = v;}};
}
