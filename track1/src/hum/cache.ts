// Réponses enregistrées pour rejouer la démo sans réseau : <dépôt>/data/hum/cache/<sha1>.json (data/ est ignoré par git).
// La clé est l'empreinte SHA-1 de la route et de ce qu'on a reçu (octets audio, texte, candidats). Rien de secret n'y entre.
import {createHash} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, renameSync, existsSync} from 'node:fs';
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

// Essais pour calibrer le moteur de mélodies : chaque WAV reçu est gardé dans <dépôt>/data/hum/essais/recu-<AAAAMMJJ-HHMMSS>.wav,
// avec à côté un .json de la réponse renvoyée (candidats et confiances). Activé par défaut pendant le hack ; HUM_SAVE=0 le coupe.
// data/ est ignoré par git : ces enregistrements ne quittent pas la machine.
export const essaisDir = (repoRoot: string) => join(repoRoot, 'data', 'hum', 'essais');

export function saveTrial(dir: string, wav: Buffer, reply: unknown, when: Date): string | null {
  const p = (n: number) => String(n).padStart(2, '0');
  const stamp = `${when.getFullYear()}${p(when.getMonth() + 1)}${p(when.getDate())}-${p(when.getHours())}${p(when.getMinutes())}${p(when.getSeconds())}`;
  try {
    mkdirSync(dir, {recursive: true});
    let base = join(dir, `recu-${stamp}`);
    for (let n = 2; existsSync(base + '.wav'); n++) base = join(dir, `recu-${stamp}-${n}`); // deux envois dans la même seconde
    writeFileSync(base + '.wav', wav);
    writeFileSync(base + '.json', JSON.stringify(reply, null, 2));
    return base;
  } catch {return null;} // un essai non enregistré ne casse pas la réponse
}
