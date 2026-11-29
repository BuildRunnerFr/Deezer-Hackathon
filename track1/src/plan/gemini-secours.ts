// Filet général (29 nov.) : quand Gemini refuse (quota, clé morte, panne), Claude Code en local répond à sa place.
// Une enveloppe autour de globalThis.fetch, posée au chargement de src/plan/routes.ts (jamais pendant les tests) :
// - seuls les POST vers generativelanguage.googleapis.com/…:generateContent sont regardés ; tout le reste passe tel quel ;
// - une requête avec `tools` (le cerveau de la voix) passe telle quelle : son propre repli claude -p s'en charge ;
// - Gemini est appelé normalement ; sur 429, 403, 400 « API key », 5xx ou erreur réseau, la requête est traduite pour
//   `claude -p` et la réponse rendue au format Gemini (HTTP 200), pour que l'appelant ne voie aucune différence ;
// - après un refus de quota ou de clé, plus d'appel à Gemini pendant 5 minutes (disjoncteur) ;
// - GEMINI_SECOURS=claude : Claude directement ; GEMINI_SECOURS=0, AGENT_CLAUDE=0 ou `claude` absent : pas d'enveloppe.
// Le délai de l'appelant (son signal) est respecté : abandon = processus arrêté, même erreur qu'un fetch abandonné.
// La clé et l'en-tête x-goog-api-key ne sont jamais lus ni journalisés.
// Modèle : celui de l'agent (sonnet). Mesuré le 29 nov. sur le K8 : claude -p haiku 2,4 à 3,0 s, sonnet 3,2 à 3,5 s ;
// l'écart (0,7 s) ne fait entrer aucun appelant de plus dans son délai, donc pas de choix selon le temps restant.
import {claudeBin, claudeMissing, claudeOffline, claudeRunner, stripMarkdown, type Runner} from './understand.ts';

const GEMINI = /^https:\/\/generativelanguage\.googleapis\.com\/[^?#]*:generateContent(?:[?#]|$)/;
export const BREAKER_MS = 5 * 60_000;
const MAX_PARALLEL = 3; // chaque secours lance un processus claude
const INSTALLED = Symbol.for('deezer.geminiSecours');

type Part = {text?: string; functionCall?: unknown; functionResponse?: unknown};
type GeminiRequest = {
  systemInstruction?: {parts?: Part[]}; system_instruction?: {parts?: Part[]};
  contents?: {role?: string; parts?: Part[]}[];
  generationConfig?: {responseMimeType?: string; responseSchema?: unknown};
  tools?: unknown;
};

const textOf = (parts: Part[] = []) => parts.map((p) => (typeof p.text === 'string' ? p.text
  : p.functionCall ? JSON.stringify({appel: p.functionCall}) : p.functionResponse ? JSON.stringify({resultat: p.functionResponse}) : '')).filter(Boolean).join('\n');

// La requête Gemini dite à claude -p : consigne (systemInstruction + forme attendue) et échange (rôles compris).
export function toClaude(request: GeminiRequest): {system: string; input: string; json: boolean} {
  const cfg = request.generationConfig || {};
  const json = cfg.responseMimeType === 'application/json';
  const system = [
    textOf((request.systemInstruction || request.system_instruction)?.parts) || 'Tu réponds directement à la demande, sans introduction ni commentaire.',
    ...(json ? ['Réponds par un seul objet JSON, sans texte autour et sans bloc de code.'] : []),
    ...(json && cfg.responseSchema ? [`Cet objet JSON suit ce schéma : ${JSON.stringify(cfg.responseSchema)}`] : []),
  ].join('\n\n');
  const turns = (request.contents || []).map((c) => ({role: c.role === 'model' ? 'model' : 'user', text: textOf(c.parts)})).filter((c) => c.text);
  const input = turns.length === 1 && turns[0].role === 'user' ? turns[0].text
    : turns.map((c) => `${c.role === 'model' ? 'Ta réponse précédente' : 'Utilisateur'} :\n${c.text}`).join('\n\n');
  return {system, input, json};
}

// Le texte de Claude dans la forme d'une réponse Gemini. JSON attendu : seulement l'objet (ni bloc de code ni phrase).
export function geminiReply(text: string, json: boolean): unknown {
  let out = text.trim();
  // Texte libre (un résumé à dire à voix haute) : sans la mise en forme markdown que claude -p ajoute parfois.
  if (!json) out = stripMarkdown(out);
  if (json) {
    const fenced = /```(?:json)?\s*([\s\S]*?)```/.exec(out)?.[1];
    const body = (fenced ?? out).trim();
    const start = body.search(/[{[]/);
    const end = Math.max(body.lastIndexOf('}'), body.lastIndexOf(']'));
    out = start >= 0 && end > start ? body.slice(start, end + 1) : body;
  }
  return {candidates: [{content: {role: 'model', parts: [{text: out}]}, finishReason: 'STOP', index: 0}], modelVersion: 'claude-local'};
}

// Pourquoi une réponse de Gemini ne sert pas : null = elle sert (ou c'est une erreur de la requête, rendue telle quelle).
async function refusal(response: Response): Promise<{reason: string; trip: boolean} | null> {
  const s = response.status;
  if (s === 429) return {reason: 'refus 429', trip: true};
  if (s === 403) return {reason: 'refus 403', trip: true};
  if (s >= 500) return {reason: `refus ${s}`, trip: false};
  if (s === 400) {
    const body = await response.clone().text().catch(() => '');
    return /api[ _]?key/i.test(body) ? {reason: 'refus 400 (clé)', trip: true} : null;
  }
  return null;
}

const failure = (status = 503) => new Response(JSON.stringify({error: {code: status, message: 'secours_indisponible', status: 'UNAVAILABLE'}}), {status, headers: {'Content-Type': 'application/json'}});
const seconds = (ms: number) => `${(ms / 1000).toFixed(1).replace('.', ',')} s`;

export type SecoursOptions = {fetch: typeof fetch; run: Runner; offline?: () => boolean; mode?: 'auto' | 'claude'; breakerMs?: number; maxParallel?: number; now?: () => number; log?: (line: string) => void};

export function wrapFetch(options: SecoursOptions): typeof fetch {
  const base = options.fetch;
  const now = options.now || Date.now;
  const log = options.log || ((line: string) => console.info(line));
  const breakerMs = options.breakerMs ?? BREAKER_MS;
  const maxParallel = options.maxParallel ?? MAX_PARALLEL;
  let openUntil = 0;
  let busy = 0;
  const secours = async (input: Parameters<typeof fetch>[0], init?: RequestInit): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : null;
    if (!url || String(init?.method || 'GET').toUpperCase() !== 'POST' || !GEMINI.test(url) || typeof init?.body !== 'string') return base(input, init);
    let request: GeminiRequest;
    try { request = JSON.parse(init.body); } catch { return base(input, init); }
    if (!request || typeof request !== 'object' || request.tools || options.offline?.()) return base(input, init);
    const signal = init.signal ?? undefined;
    const start = now();
    let reason: string;
    let refused: Response | undefined;
    if (options.mode === 'claude') reason = 'GEMINI_SECOURS=claude';
    else if (now() < openUntil) reason = 'Gemini au repos';
    else {
      let response: Response | undefined;
      try { response = await base(input, init); } catch (error) {
        if (signal?.aborted) throw error; // le délai de l'appelant est passé : plus le temps pour Claude
        reason = 'erreur réseau';
      }
      if (response) {
        const why = await refusal(response);
        if (!why) return response;
        reason = why.reason;
        refused = response;
        if (why.trip) openUntil = now() + breakerMs;
      }
    }
    if (signal?.aborted) throw signal.reason;
    if (busy >= maxParallel) {
      log(`[gemini] ${reason!}, Claude déjà occupé (${busy} demandes) : réponse d'origine`);
      return refused ?? failure();
    }
    busy++;
    try {
      const {system, input: said, json} = toClaude(request);
      const text = await options.run(system, said, {signal});
      log(`[gemini] ${reason!}, Claude prend le relais, ${seconds(now() - start)}`);
      return new Response(JSON.stringify(geminiReply(text, json)), {status: 200, headers: {'Content-Type': 'application/json'}});
    } catch (error) {
      if (signal?.aborted) throw signal.reason;
      log(`[gemini] ${reason!}, Claude a échoué aussi (${error instanceof Error ? error.message.slice(0, 80) : 'erreur'}), ${seconds(now() - start)}`);
      return refused ?? failure();
    } finally {
      busy--;
    }
  };
  return secours as typeof fetch;
}

// Pose l'enveloppe une seule fois. Rend vrai si elle est en place.
export function installGeminiSecours(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.GEMINI_SECOURS === '0' || env.AGENT_CLAUDE === '0') return false;
  const bin = env.CLAUDE_BIN || env.AGENT_CLAUDE_BIN || claudeBin();
  if (claudeMissing(bin, env)) return false;
  const current = globalThis.fetch as typeof fetch & {[INSTALLED]?: true};
  if (current[INSTALLED]) return true;
  const mode = env.GEMINI_SECOURS === 'claude' ? 'claude' : 'auto';
  const wrapped = wrapFetch({fetch: current.bind(globalThis), run: claudeRunner({bin, model: env.GEMINI_SECOURS_MODEL || undefined}), mode, offline: () => claudeOffline() && !env.SECOURS_CMD}) as typeof fetch & {[INSTALLED]?: true};
  wrapped[INSTALLED] = true;
  globalThis.fetch = wrapped;
  console.info(`[gemini] filet Claude local posé (sa connexion est vérifiée par l’essai « repli Claude »)${mode === 'claude' ? ' (GEMINI_SECOURS=claude : Gemini n’est plus appelé)' : ''}.`);
  return true;
}
