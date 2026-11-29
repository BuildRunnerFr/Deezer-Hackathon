// Quota Gemini de l'offre gratuite (flash-lite : 15 requêtes par minute, 500 par jour) : un limiteur partagé par tout le
// fredonnement (12 par minute au plus ; au-delà, on passe sans attendre au repli local : index des paroles, Deezer, règles)
// et un cache des réponses par texte normalisé, gardé dans data/hum/gemini-cache.jsonl (hors git) : une même phrase ne
// coûte qu'une requête, même après un redémarrage. Les autres lots (voix, ambiance) ont leurs propres appels, non comptés.
import {appendFileSync, mkdirSync, readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {dirname} from 'node:path';

export const GEMINI_PER_MINUTE = 12;
export const GEMINI_COOLDOWN_MS = 60_000; // après un refus pour quota (429), plus aucun appel pendant une minute

export type Limiter = {tryTake(): boolean; refused(): void};
export function createLimiter(max = GEMINI_PER_MINUTE, now: () => number = Date.now, windowMs = 60_000): Limiter {
  let taken: number[] = [], blockedUntil = 0;
  return {
    tryTake() {
      const t = now();
      taken = taken.filter(at => t - at < windowMs);
      if (t < blockedUntil || taken.length >= max) return false;
      taken.push(t);
      return true;
    },
    refused() {blockedUntil = now() + GEMINI_COOLDOWN_MS;},
  };
}
export const sharedLimiter = createLimiter();

// Majuscules, accents, ponctuation et espaces ne changent pas la question.
export const normalizeText = (text: string) => text.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const geminiKeyOf = (...parts: string[]) => createHash('sha1').update(JSON.stringify(parts.map(normalizeText))).digest('hex');

export type GeminiCache = {get(key: string): string | undefined; set(key: string, text: string): void};
const caches = new Map<string, GeminiCache>();
export function geminiCache(file: string): GeminiCache {
  let known = caches.get(file);
  if (known) return known;
  const entries = new Map<string, string>();
  try {
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      try {const {k, text} = JSON.parse(line); if (typeof k === 'string' && typeof text === 'string') entries.set(k, text);} catch {}
    }
  } catch {} // pas encore de cache
  known = {
    get: key => entries.get(key),
    set(key, text) {
      entries.set(key, text);
      try {mkdirSync(dirname(file), {recursive: true}); appendFileSync(file, JSON.stringify({k: key, text}) + '\n');} catch {}
    },
  };
  caches.set(file, known);
  return known;
}
