// Réponses enregistrées pour rejouer la démo sans réseau : <dépôt>/data/hum/cache/<sha1>.json (data/ est ignoré par git).
// La clé est l'empreinte SHA-1 de la route et de ce qu'on a reçu (octets audio, texte, candidats). Rien de secret n'y entre.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, renameSync} from 'node:fs';
import {join} from 'node:path';

export const cacheDir = (repoRoot: string) => join(repoRoot, 'data', 'hum', 'cache');

export function cacheKey(...parts: (string | Buffer)[]): string {
  const hash = createHash('sha1');
  for (const part of parts) {hash.update(String(part.length)); hash.update(':'); hash.update(part);} // longueur en préfixe : pas de collision par concaténation
  return hash.digest('hex');
}

export function readCache(dir: string, key: string): unknown | null {
  if (!/^[0-9a-f]{40}$/.test(key)) return null;
  try {return JSON.parse(readFileSync(join(dir, key + '.json'), 'utf8'));} catch {return null;}
}

export function writeCache(dir: string, key: string, data: unknown): void {
  if (!/^[0-9a-f]{40}$/.test(key)) return;
  try {
    mkdirSync(dir, {recursive: true});
    const file = join(dir, key + '.json');
    writeFileSync(file + '.tmp', JSON.stringify(data, null, 2));
    renameSync(file + '.tmp', file); // écriture atomique : jamais de fichier à moitié écrit relu en démo
  } catch {} // un cache qui n'écrit pas ne casse pas la réponse
}
