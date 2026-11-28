// Le lexique de la soirée : la seule porte par laquelle un mot tapé devient un son que CLAP comprend. Un mot n'est
// jamais refusé (sauf un texte vide, de plus de 40 caractères ou sans aucune lettre), et la réponse est immédiate.
// 1. Le dictionnaire (words.ts, environ 165 mots et leurs variantes).
// 2. Les mots déjà traduits, gardés dans data/room/words.json : rejouables sans réseau le jour de la démo.
// 3. Sinon, le repli : le mot tel quel dans l'encodeur de texte de CLAP (« orchestre music »), marqué `rough`.
//    En même temps, la traduction part en arrière-plan (translator.ts, `claude -p`, une à la fois) ; validée, elle
//    est gardée et sert dès le geste suivant.
// Le texte tapé est une donnée, jamais une consigne : il part sérialisé en JSON au traducteur, et la sortie est
// validée (longueur, caractères) avant d'être gardée.
import {memoryStore, type JsonStore} from './store.ts';
import type {Translate} from './translator.ts';
import {normalize, resolveWord, type WordDef} from './words.ts';

export const MAX_INPUT = 40;
export const NOT_UNDERSTOOD = `Un mot de 1 à ${MAX_INPUT} caractères, avec au moins une lettre.`;
const RETRY_MS = 60_000; // une traduction ratée (panne, délai, sortie illisible) se retente au plus une fois par minute

export type LexiconOptions = {
  store?: JsonStore; // data/room/words.json : clé = texte normalisé, valeur = {prompt} ou {rejected: true}
  translate?: Translate; // sans traducteur, le repli reste le seul sens des mots libres
  now?: () => number;
  log?: (message: string, error?: unknown) => void;
};

export type Lexicon = {
  /** Synchrone et immédiat : le dictionnaire, le cache, sinon le repli (et la traduction part en arrière-plan). null si le texte n'est pas un mot. */
  known(input: unknown): WordDef | null;
  /** Comme known, mais attend la traduction en cours d'un mot libre (essais, tests). */
  resolve(input: unknown): Promise<WordDef | null>;
  /** true si un traducteur est branché. */
  canTranslate: boolean;
};

const PROMPT = /^[A-Za-z0-9][A-Za-z0-9 ,'&/-]{2,99}$/;

/** Le texte tapé, nettoyé pour servir d'identifiant (WordRef.word) : espaces simples, 40 caractères au plus, une lettre au moins. */
export function cleanInput(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const text = input.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  return text && [...text].length <= MAX_INPUT && /\p{L}/u.test(text) ? text : null;
}

/** Le repli : le mot tel quel, dans un gabarit court. CLAP comprend un peu le français proche de l'anglais (words.ts). */
export function roughPrompt(text: string): string {
  return `${text} music`;
}

/** Valide la sortie du traducteur ; renvoie le prompt anglais, 'rejected' pour un refus explicite, ou null. */
export function parseTranslation(text: string): string | 'rejected' | null {
  const match = /\{[\s\S]*\}/.exec(text);
  if (!match) return null;
  let data: any;
  try { data = JSON.parse(match[0]); } catch { return null; }
  if (data?.ok === false) return 'rejected';
  if (data?.ok !== true || typeof data.prompt !== 'string') return null;
  const prompt = data.prompt.trim().replace(/\s+/g, ' ');
  return PROMPT.test(prompt) ? prompt : null;
}

export function createLexicon(opts: LexiconOptions = {}): Lexicon {
  const {translate, now = Date.now, log = () => {}} = opts;
  const store = opts.store ?? memoryStore(); // sans fichier, les traductions restent en mémoire
  const inflight = new Map<string, Promise<void>>();
  const failedAt = new Map<string, number>();
  let chain: Promise<unknown> = Promise.resolve(); // une seule traduction à la fois

  const free = (text: string, prompt: string, rough: boolean): WordDef => ({id: text, label: text, prompt, free: true, ...(rough ? {rough: true} : {})});

  /** Le cache : la traduction gardée, 'rejected' (le traducteur a refusé : le repli reste), ou null. */
  const fromStore = (key: string): string | 'rejected' | null => {
    const v = store.get(key) as {prompt?: unknown; rejected?: unknown} | undefined;
    if (v?.rejected === true) return 'rejected';
    return typeof v?.prompt === 'string' && PROMPT.test(v.prompt) ? v.prompt : null;
  };

  function refine(text: string, key: string): Promise<void> {
    const running = inflight.get(key);
    if (running) return running;
    if (!translate || now() - (failedAt.get(key) ?? -Infinity) < RETRY_MS) return Promise.resolve();
    const job = chain.then(async () => {
      if (fromStore(key)) return;
      const answer = await translate(text).catch(() => null);
      const parsed = answer === null ? null : parseTranslation(answer);
      if (parsed === 'rejected') store.set(key, {rejected: true});
      else if (parsed) store.set(key, {prompt: parsed});
      else failedAt.set(key, now());
    }).finally(() => inflight.delete(key));
    chain = job.catch(() => {});
    inflight.set(key, job);
    return job;
  }

  function lookup(input: unknown): {def: WordDef; text: string; key: string} | null {
    const text = cleanInput(input);
    if (!text) return null;
    const dict = resolveWord(text);
    if (dict) return {def: dict, text, key: ''};
    const key = normalize(text) || text.toLowerCase();
    const cached = fromStore(key);
    return {def: cached && cached !== 'rejected' ? free(text, cached, false) : free(text, roughPrompt(text), cached !== 'rejected'), text, key};
  }

  function known(input: unknown): WordDef | null {
    const hit = lookup(input);
    if (hit?.def.rough) void refine(hit.text, hit.key).catch((error) => log('traduction du mot impossible', error));
    return hit?.def ?? null;
  }

  async function resolve(input: unknown): Promise<WordDef | null> {
    const hit = lookup(input);
    if (!hit?.def.rough) return hit?.def ?? null;
    await refine(hit.text, hit.key).catch(() => {});
    return lookup(input)?.def ?? null;
  }

  return {known, resolve, canTranslate: Boolean(translate)};
}
