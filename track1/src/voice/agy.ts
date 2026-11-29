/**
 * Antigravity en ligne de commande (`agy`) comme modèle du poste.
 *
 * Décision d'Ethan (29 nov.) : au lieu d'une clé Gemini, l'équipe passe par la ligne de commande Antigravity, connectée
 * une fois avec un compte Google (`agy` lancé à la main dans un terminal). Le cerveau de la voix lui pose alors ses
 * questions comme il les posait à `claude -p`.
 *
 * Trois précautions, parce qu'`agy` est un agent et pas un simple modèle :
 * - il tourne en mode « default » (agentMode vide) : toute action demande un accord qu'il ne peut pas obtenir ici, donc
 *   aucune commande et aucune écriture de fichier ; sans ce réglage, la version 1.5.7 et suivantes partent en mode
 *   « auto », où les fichiers du dossier de travail peuvent être modifiés sans rien demander ;
 * - son dossier de travail est un dossier vide du répertoire temporaire, pas le dépôt ;
 * - une phrase dite au micro ne peut pas devenir une commande de l'outil (--disable-slash-commands).
 *
 * Vitesse : lancer `agy` coûte plus cher que la réponse elle-même. On garde donc un ou deux processus déjà lancés, en
 * attente sur leur entrée (format « stream-json » de la documentation, https://antigravity.google/docs/cli/headless).
 * Chaque processus répond à UNE question puis s'arrête : deux phrases sans rapport ne partagent jamais leur contexte.
 */
import {spawn, type ChildProcess} from 'node:child_process';
import {accessSync, constants, mkdirSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {delimiter, join} from 'node:path';

export type LocalModel = (system: string, input: string, call?: {signal?: AbortSignal}) => Promise<string>;
export type Agy = LocalModel & {
  /** Arrête les processus gardés prêts. */
  close(): void;
  /** `pret` après une réponse, `non_connecte` si `agy` réclame une connexion, `inconnu` avant d'avoir essayé. */
  state(): 'pret' | 'non_connecte' | 'inconnu';
};

export type AgyOptions = {
  bin?: string;
  /** Identifiant de modèle d'`agy models` ; vide = le modèle par défaut du compte. */
  model?: string;
  timeoutMs?: number;
  /** Processus gardés prêts d'avance (0 = aucun, chaque question lance le sien). */
  reserve?: number;
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  log?: (message: string, error?: unknown) => void;
  now?: () => number;
};

export const agyBin = (env: NodeJS.ProcessEnv = process.env) => env.AGY_BIN || env.AGENT_AGY_BIN || 'agy';

export function agyMissing(bin: string, env: NodeJS.ProcessEnv = process.env): boolean {
  const exe = (p: string) => { try { accessSync(p, constants.X_OK); return true; } catch { return false; } };
  return !(bin.includes('/') ? exe(bin) : String(env.PATH || '').split(delimiter).some(d => d && exe(join(d, bin))));
}

// Dit à l'agent qu'on attend de lui une réponse de modèle, rien d'autre. Les consignes du cerveau viennent ensuite.
const PREFACE = "Tu es appelé comme un simple modèle de langage, pas comme un agent : n'utilise aucun outil, ne lis et n'écris aucun fichier, ne lance aucune commande, ne pose aucune question. Réponds uniquement, et tout de suite, avec ce que demandent les consignes ci-dessous.";

const MAX_BUSY = 2; // deux questions à la fois au plus : chacune occupe un processus
const MAX_IDLE_MS = 4 * 60_000; // un processus prêt depuis plus longtemps est remplacé
const SIGNED_OUT_RETRY_MS = 15_000; // non connecté : on ne relance pas un processus à chaque phrase ; l'attente double, jusqu'à une minute
const TICK_MS = 15_000;

type Result = {status?: string; response?: string; error?: string};
type Session = {
  child: ChildProcess;
  born: number;
  result: Result | null;
  gone: Error | null;
  stderr: string;
  retired: boolean;
  settle: ((error: Error | null, text?: string) => void) | null;
};

const reason = (text: string) => (/authenticat|log ?in|sign ?in/i.test(text) ? 'agy_non_connecte'
  : /invalid model selection|not recognized as a known model/i.test(text) ? 'agy_modele_refuse' : 'agy_erreur');

export function agyRunner(options: AgyOptions = {}): Agy {
  const env = options.env ?? process.env;
  const bin = options.bin ?? agyBin(env);
  const model = (options.model ?? '').trim();
  const timeoutMs = options.timeoutMs ?? 7000;
  const reserve = Math.max(0, Math.min(3, options.reserve ?? 1));
  const cwd = options.cwd ?? join(tmpdir(), 'deezer-voix-agy');
  const log = options.log ?? (() => {});
  const now = options.now ?? Date.now;
  try { mkdirSync(cwd, {recursive: true}); } catch { /* le lancement dira l'erreur */ }

  const idle: Session[] = [];
  let busy = 0;
  let closed = false;
  let modelRefused = false;
  let signedOutUntil = 0;
  let signedOutTries = 0;
  let backoffUntil = 0;
  let deaths = 0;
  let known: 'pret' | 'non_connecte' | 'inconnu' = 'inconnu';

  const note = (next: 'pret' | 'non_connecte', error?: unknown) => {
    if (next === known) return;
    known = next;
    log(next === 'pret'
      ? `cerveau : Antigravity répond (agy${model && !modelRefused ? `, modèle ${model}` : ''})`
      : "cerveau : Antigravity n'est pas connecté sur ce poste : lancer « agy » une fois dans un terminal et s'y connecter", error);
  };
  const signedOut = (error?: unknown) => {
    signedOutUntil = now() + Math.min(60_000, SIGNED_OUT_RETRY_MS * 2 ** signedOutTries++);
    note('non_connecte', error);
  };

  function launch(): Session {
    const args = ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands',
      '--settings', JSON.stringify({agentMode: ''}), ...(model && !modelRefused ? ['--model', model] : [])];
    const child = spawn(bin, args, {cwd, env, stdio: ['pipe', 'pipe', 'pipe']});
    const s: Session = {child, born: now(), result: null, gone: null, stderr: '', retired: false, settle: null};
    let buffer = '';
    child.stdout!.setEncoding('utf8');
    child.stdout!.on('data', (chunk: string) => {
      buffer += chunk;
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (!line) continue;
        let message: any;
        try { message = JSON.parse(line); } catch { continue; }
        if (message?.event !== 'result' || s.result) continue;
        s.result = message.result ?? {};
        deliver(s);
      }
    });
    child.stderr!.setEncoding('utf8');
    child.stderr!.on('data', (chunk: string) => { s.stderr = (s.stderr + chunk).slice(-1500); });
    child.stdin!.on('error', () => { /* le processus est parti avant d'avoir lu : `exit` le dira */ });
    const end = (error: Error) => {
      if (s.gone) return;
      s.gone = error;
      if (s.settle) deliver(s);
      else lost(s);
    };
    child.on('error', error => end(error instanceof Error ? error : new Error(String(error))));
    // « close » et non « exit » : il arrive après la fermeture des sorties, donc après la dernière ligne lue. Avec « exit »,
    // un processus qui écrit son refus puis s'arrête pouvait être jugé avant qu'on ait lu pourquoi.
    child.on('close', code => end(new Error(code ? `agy_arret_${code}` : 'agy_arret')));
    return s;
  }

  /** Rend la réponse (ou l'échec) à la question en attente sur ce processus. */
  function deliver(s: Session) {
    const settle = s.settle;
    if (!settle) return;
    s.settle = null;
    const r = s.result;
    if (r && r.status === 'SUCCESS' && typeof r.response === 'string' && r.response.trim()) return settle(null, r.response.trim());
    if (r) return settle(new Error(reason(`${r.error ?? ''} ${s.stderr}`)));
    const why = reason(s.stderr);
    settle(why === 'agy_erreur' ? new Error('agy_arret') : new Error(why));
  }

  /** Un processus gardé prêt s'est arrêté sans avoir servi : on apprend pourquoi, et on ne relance pas en boucle. */
  function lost(s: Session) {
    const at = idle.indexOf(s);
    if (at >= 0) idle.splice(at, 1);
    if (s.retired || closed) return;
    const why = reason(`${s.result?.error ?? ''} ${s.stderr}`);
    if (why === 'agy_non_connecte') return signedOut(s.stderr.trim().split('\n')[0]);
    if (why === 'agy_modele_refuse' && !modelRefused) {
      modelRefused = true;
      log(`cerveau : Antigravity ne connaît pas le modèle « ${model} », son modèle par défaut le remplace`);
      return fill();
    }
    deaths++;
    backoffUntil = now() + Math.min(60_000, 1000 * 2 ** deaths);
  }

  function retire(s: Session) {
    s.retired = true;
    try { s.child.stdin?.end(); } catch { /* déjà fermé */ }
    const kill = setTimeout(() => { try { s.child.kill('SIGKILL'); } catch { /* déjà parti */ } }, 1500);
    kill.unref?.();
  }

  function fill() {
    if (closed || now() < signedOutUntil || now() < backoffUntil) return;
    while (idle.length < reserve) idle.push(launch());
  }

  function takeIdle(): Session | null {
    for (let s = idle.shift(); s; s = idle.shift()) {
      if (!s.gone && !s.result && now() - s.born < MAX_IDLE_MS) return s;
      if (!s.gone) retire(s);
    }
    return null;
  }

  function ask(s: Session, content: string, patience: number, signal?: AbortSignal): Promise<string> {
    return new Promise<string>((resolve, reject) => {
      const stop = (error: Error | null, text?: string) => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', aborted);
        retire(s);
        if (error) reject(error); else resolve(text!);
      };
      const giveUp = (message: string) => {
        if (!s.settle) return;
        s.settle = null;
        try { s.child.kill('SIGKILL'); } catch { /* déjà parti */ }
        stop(new Error(message));
      };
      const timer = setTimeout(() => giveUp('agy_timeout'), patience);
      const aborted = () => giveUp('agy_annule');
      signal?.addEventListener('abort', aborted, {once: true});
      s.settle = stop;
      if (s.result || s.gone) return deliver(s); // déjà arrêté (non connecté, modèle refusé) : l'erreur tout de suite
      if (signal?.aborted) return aborted();
      try { s.child.stdin!.write(`${JSON.stringify({event: 'user', message: {content}})}\n`); } catch { /* `exit` le dira */ }
    });
  }

  const run = (async (system: string, input: string, call: {signal?: AbortSignal} = {}) => {
    if (closed) throw new Error('agy_ferme');
    if (now() < signedOutUntil && !idle.length) throw new Error('agy_non_connecte');
    if (busy >= MAX_BUSY) throw new Error('agy_occupe');
    busy++;
    const started = now();
    const content = `${PREFACE}\n\n${system}\n\n———\n\n${input}`;
    try {
      for (let attempt = 0; ; attempt++) {
        const warm = takeIdle();
        // Le processus gardé prêt vient peut-être de s'arrêter sur « non connecté » : on n'en lance pas un autre pour rien.
        if (!warm && now() < signedOutUntil) throw new Error('agy_non_connecte');
        const s = warm ?? launch();
        setImmediate(fill); // le remplaçant chauffe pendant que celui-ci répond
        try {
          const text = await ask(s, content, Math.max(1, timeoutMs - (now() - started)), call.signal);
          deaths = 0; signedOutTries = 0;
          note('pret');
          return text;
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          if (message === 'agy_non_connecte') signedOut(s.stderr.trim().split('\n')[0]);
          if (message === 'agy_modele_refuse' && !modelRefused) {
            modelRefused = true;
            log(`cerveau : Antigravity ne connaît pas le modèle « ${model} », son modèle par défaut le remplace`);
            if (attempt < 1) continue;
          }
          // Un processus gardé prêt qui est mort en silence : un seul nouvel essai, à froid, s'il reste du temps.
          if (warm && message.startsWith('agy_arret') && attempt < 1 && now() - started < timeoutMs / 2) continue;
          throw error;
        }
      }
    } finally { busy--; }
  }) as Agy;

  const tick = setInterval(() => {
    for (const s of [...idle]) {
      if (now() - s.born < MAX_IDLE_MS) continue;
      idle.splice(idle.indexOf(s), 1);
      retire(s);
    }
    fill();
  }, TICK_MS);
  tick.unref?.();
  const close = () => {
    if (closed) return;
    closed = true;
    clearInterval(tick);
    for (const s of idle.splice(0)) { s.retired = true; try { s.child.kill('SIGKILL'); } catch { /* déjà parti */ } }
  };
  process.once('exit', close);
  run.close = close;
  run.state = () => known;
  fill();
  return run;
}

/**
 * Deux modèles du poste à la suite : le premier répond, sinon le second. Après un échec, le premier se repose un moment
 * pour que les phrases suivantes n'attendent pas sa patience à chaque fois. La réponse dit qui a parlé.
 */
export function firstOf(
  first: {name: string; run: LocalModel}, second: {name: string; run: LocalModel},
  options: {restMs?: number; now?: () => number; log?: (message: string, error?: unknown) => void} = {},
): (system: string, input: string, call?: {signal?: AbortSignal}) => Promise<{text: string; model: string}> {
  const now = options.now ?? Date.now;
  const restMs = options.restMs ?? 60_000;
  let restUntil = 0;
  return async (system, input, call) => {
    if (now() >= restUntil) {
      try { return {text: await first.run(system, input, call), model: first.name}; }
      catch (error) {
        restUntil = now() + restMs;
        options.log?.(`cerveau : ${first.name} ne répond pas, ${second.name} prend le relais`, error);
      }
    }
    return {text: await second.run(system, input, call), model: second.name};
  };
}
