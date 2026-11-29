// Les routes du lot « voix » (ticket #15) : parler, écouter, et la fiche « c'est qui ? ».
// `handleRequest` rend `true` s'il a pris la requête ; src/voice/routes.ts le branche sur le chargeur de lots de src/app.ts.
//
//   POST /api/voice/say      {text, voice?}  → audio/wav   (chaque phrase est gardée sur disque : rejouable sans réseau)
//   POST /api/voice/listen   corps audio/wav → {text, words: [{text, start, stop}]}
//   POST /api/voice/live → {id} ; POST /api/voice/live/:id (PCM 16 bits mono 24 kHz) → {text, quiet} ; POST /api/voice/live/:id/end → {text, words}
//        (transcription en direct : le texte est prêt 0,3 à 0,6 s après la fin de la phrase, au lieu de 2,5 à 4,5 s.
//         Erreurs : 503 live_unavailable, 429 too_many_live, 404 live_unknown, 502 live_failed — Gradium en panne ou
//         conclusion incomplète : la page transcrit alors l'enregistrement entier)
//   POST /api/voice/suggest {text?, envie?, tastes, count?} → {title, why, tracks} : des titres selon les goûts, chacun avec sa raison (conseil.ts)
//   POST /api/voice/understand {text, tastes?, context?} → {intent, say, model} : le modèle de langage choisit l'outil (brain.ts)
//   GET  /api/voice/status                   → {configured, brain, voice, voices, themes} (themes : nombre de thèmes de l'index, 0 s'il n'est pas installé sur ce poste)
//   GET  /api/fiche/:artistId[?cached=1]     → {artistId, name, country, bio20s, human, sources}, 404 not_verified, ou 503 upstream_busy
//        (cached=1 : seulement une fiche déjà gardée, sans interroger Wikidata ; sert à donner la priorité à la bio Deezer)
//        (catalog=1 : sans fiche vérifiée, rend une fiche bâtie sur le catalogue Deezer, marquée catalog: true, human: false)
//   POST /api/fiche/:artistId/facts {name, facts} → fiche « catalogue » bâtie sur les chiffres lus par le navigateur connecté (sans API publique)
//   POST /api/fiche/:artistId/bio {name, bio, facts?} → fiche bâtie sur la biographie écrite par Deezer (lue par le navigateur connecté), réduite pour la voix
//   GET  /voice/…                            → fichiers de public/voice/
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createHash, randomBytes} from 'node:crypto';
import {mkdir, readFile, rename, writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {forSpeech, fixHeard, tightenPauses, createTightener, type Gradium, type LiveAsr} from './gradium.ts';
import {spokenBio, catalogFiche, cleanFacts, type Fiche, type Catalog, type Facts} from '../fiche/fiche.ts';
import type {Understanding, Tastes, Context} from './brain.ts';
import {themeOf, themed, byArtist, zonePlaylist, type AdvisorTastes, type Suggestion, type ZoneArtist} from './conseil.ts';
import {createThemes, foldTheme, type Themes} from './themes.ts';
import {createDeezerCache} from './deezer-cache.ts';
// Le lanceur de `claude -p` du lot trajet, repris tel quel (invitation de Nicolas, #15) : le modèle de secours du poste.
import {claudeRunner, claudeMissing, claudeBin} from '../plan/understand.ts';
import {agyRunner, agyMissing, agyBin, firstOf} from './agy.ts';
// La carte du lot trajet, en lecture seule : sert à savoir si un terme y existe (sinon c'est un thème, pas un voyage).
import {loadGraph} from '../plan/graph.ts';
import {resolve as onTheMap} from '../plan/zones.ts';

const ORIGIN = 'http://localhost:3000';

/** Voix françaises du catalogue Gradium retenues pour l'application. La première est la voix par défaut. */
export const VOICES: Record<string, string> = {
  clemence: 'm8gFF1h4OyN25fRO',
  baptiste: 'rqqeErpASHVQXHDd',
  armand: 'F7Iib4MAyHIRed0x',
  apolline: '6oIkS98REoVZ1dEw',
};
export const DEFAULT_VOICE = 'clemence';
// Antigravity en ligne de commande : le modèle demandé (un modèle rapide ; s'il n'existe pas pour le compte, `agy` garde
// son modèle par défaut) et la patience qu'on lui accorde avant de passer à Claude.
const AGY_MODEL = 'gemini-3.8-flash-medium';
const AGY_PATIENCE_MS = 6000;
/**
 * Écoute en direct : 3 sessions au plus (limite de l'offre gratuite de Gradium), 3 s pour ouvrir, 45 s de vie, 512 Ko par
 * envoi (10 s de son). `idleMs` : sans envoi pendant 6 s, la session est fermée. La page envoie toutes les 240 ms ; une
 * page fermée ou une écoute abandonnée (abandon() de voice.js n'appelle pas le serveur) gardait sinon sa place 45 s, et
 * trois abandons de suite bloquaient l'écoute en direct pour tout le monde.
 */
export const LIVE = {sessions: 3, openMs: 3000, lifeMs: 45_000, idleMs: 6000, chunkBytes: 512 * 1024};
type LiveEntry = {session: LiveAsr; life: ReturnType<typeof setTimeout>; idle: ReturnType<typeof setTimeout>};
export const LIMITS = {textLength: 1500, audioBytes: 6 * 1024 * 1024, jsonBytes: 16 * 1024};

export type VoiceOptions = {
  /** Port du serveur (3000 par défaut). La vraie appli à côté de la démo du pitch tourne sur 3001 : la voix n'accepte que l'adresse de son propre serveur. */
  port?: number;
  gradium?: Gradium; // absent : pas de clé, seules les phrases déjà en cache se jouent
  /** Rythme de la voix : débit (padding_bonus de Gradium, négatif = plus vif) et pause maximale entre deux phrases, en secondes. */
  pace?: {paddingBonus?: number; maxPause?: number};
  /** Voix personnalisée du compte Gradium (GRADIUM_VOICE_ID) : elle devient la voix par défaut, sous le nom « maison ». */
  customVoiceId?: string;
  fiches?: {fiche(artistId: string, options?: {cachedOnly?: boolean}): Promise<Fiche | null>; remember?(artistId: string, name: string, bio20s: string, facts?: Facts | null): Promise<Fiche>; catalog?(artistId: string): Promise<Catalog | null>; rememberCatalog?(artistId: string, name: string, facts: Facts): Catalog};
  /** La requête vient-elle de l'onglet du pitch (version de démo) ? Absent : jamais. */
  demo?: (req: IncomingMessage) => boolean;
  brain?: {understand(input: {text: string; tastes?: Tastes; context?: Context; pitch?: boolean}): Promise<Understanding>; condense?(name: string, bio: string): Promise<string>}; // absent : pas de clé de modèle
  /** Le conseiller : des titres proposés d'après les goûts, chacun avec sa raison (conseil.ts). */
  advisor?: {suggest(input: {tastes: AdvisorTastes; envie?: string | null; count?: number}): Promise<Suggestion>};
  /** Playlists par thème, tirées des titres de playlists du dataset (themes.ts). Absent : la recherche Deezer seule. */
  themes?: Pick<Themes, 'suggest'>;
  /** Nombre de thèmes de l'index chargé, pour que l'équipe voie d'un coup d'œil s'il est installé sur le poste du pitch. */
  themesCount?: number;
  /** Le quartier ou le genre de la carte que ce thème nomme, avec ses artistes et leur titre phare. null sinon. */
  zoneArtists?: (theme: string) => {name: string; artists: ZoneArtist[]} | null;
  /** Cet artiste est-il sur la carte ? (un artiste peu suivi mais présent sur la galaxie a droit à sa playlist) */
  artistOnMap?: (name: string) => boolean;
  /** L'accès à l'API publique Deezer pour les propositions (avec son cache disque) ; par défaut, fetch. */
  deezerFetch?: typeof fetch;
  cacheDir?: string; // data/voix/ ; sans dossier, pas de cache
  root?: string; // racine de track1/
  log?: (message: string, error?: unknown) => void;
};
export type Voice = {
  handleRequest(req: IncomingMessage, res: ServerResponse): boolean;
  /** Ferme les écoutes en direct encore ouvertes (arrêt du serveur, fin d'un test). */
  close(): void;
};

const CSP = [
  "default-src 'self'", "script-src 'self'", "style-src 'self'", "font-src 'self'",
  "img-src 'self' data: https://*.dzcdn.net", "media-src 'self' blob:", "connect-src 'self'",
  "frame-ancestors 'none'", "base-uri 'none'",
].join('; ');

// Fichiers de public/voice/ servis, et rien d'autre.
const PAGES: Record<string, [string, string]> = {
  '/voice/': ['public/voice/index.html', 'text/html; charset=utf-8'],
  '/voice/voice.js': ['public/voice/voice.js', 'text/javascript; charset=utf-8'],
  '/voice/demo.js': ['public/voice/demo.js', 'text/javascript; charset=utf-8'],
  '/voice/voice.css': ['public/voice/voice.css', 'text/css; charset=utf-8'],
  '/voice/socle.js': ['public/voice/socle.js', 'text/javascript; charset=utf-8'],
  '/voice/socle.css': ['public/voice/socle.css', 'text/css; charset=utf-8'],
  '/voice/gouts-demo.json': ['public/voice/gouts-demo.json', 'application/json; charset=utf-8'],
  '/voice/profil-demo.json': ['public/voice/profil-demo.json', 'application/json; charset=utf-8'],
};

/** Le texte tel qu'il sert de clé de cache : espaces réduits, pour qu'une même phrase retombe sur le même fichier. */
export const normalizeText = (text: string) => text.replace(/\s+/g, ' ').trim();
export const cacheKey = (voiceId: string, text: string) => createHash('sha256').update(voiceId + '\n' + normalizeText(text)).digest('hex').slice(0, 32);

class HttpError extends Error {status: number; constructor(status: number, code: string) {super(code); this.status = status;}}

async function readBody(req: IncomingMessage, max: number): Promise<Buffer> {
  if (Number(req.headers['content-length']) > max) throw new HttpError(413, 'body_too_large');
  let size = 0; const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > max) throw new HttpError(413, 'body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

export function createVoice(options: VoiceOptions = {}): Voice {
  const root = options.root || fileURLToPath(new URL('../../', import.meta.url));
  const log = options.log || (() => {});
  // Écoutes en direct ouvertes : identifiant tiré au hasard → session Gradium et ses deux minuteurs d'abandon.
  const live = new Map<string, LiveEntry>();
  let opening = 0; // sessions en train de s'ouvrir chez Gradium, comptées dans la limite
  /** Ferme une écoute et rend sa place (abandon, fin de vie, erreur de Gradium). */
  const dropLive = (id: string) => {
    const entry = live.get(id);
    if (!entry) return;
    live.delete(id); clearTimeout(entry.life); clearTimeout(entry.idle); entry.session.close();
  };
  // L'adresse que la voix accepte : celle de son propre serveur, et aucune autre (une autre page ne dépense pas nos crédits).
  const ownHost = `localhost:${Number.isInteger(options.port) && options.port! > 0 && options.port! < 65536 ? options.port : 3000}`;
  const pending = new Map<string, Promise<Buffer>>(); // une même phrase demandée deux fois ne coûte qu'un appel
  // Un identifiant de voix Gradium fait 16 caractères alphanumériques ; autre chose est ignoré.
  const custom = /^[A-Za-z0-9]{8,32}$/.test(options.customVoiceId || '') ? options.customVoiceId! : '';
  const voices: Record<string, string> = custom ? {maison: custom, ...VOICES} : VOICES;
  const defaultVoice = custom ? 'maison' : DEFAULT_VOICE;
  let customBroken = false; // la voix « maison » a échoué là où la voix d'origine a réussi : on ne la réessaie plus
  const bonus = Number.isFinite(options.pace?.paddingBonus) ? Math.max(-2, Math.min(2, options.pace!.paddingBonus!)) : 0;
  const maxPause = Number.isFinite(options.pace?.maxPause) ? Math.max(0, Math.min(2, options.pace!.maxPause!)) : 0;
  // Le rythme fait partie de la clé de cache : une phrase gardée à l'ancien rythme n'est pas resservie.
  const paceTag = bonus || maxPause ? `|${bonus}|${maxPause}` : '';

  /**
   * Dit une phrase neuve au fil de l'eau : chaque morceau reçu de Gradium part aussitôt vers la page, silences déjà
   * raccourcis, puis le tout est gardé en cache tel qu'il a été entendu. Rend `false` sans rien envoyer quand le chemin
   * habituel s'applique (phrase déjà en cache ou en cours de synthèse, pas de synthèse au fil de l'eau).
   */
  async function sayStream(shown: string, voiceId: string, res: ServerResponse): Promise<boolean> {
    if (!options.gradium?.ttsStream) return false;
    const text = normalizeText(forSpeech(normalizeText(shown)));
    const key = cacheKey(voiceId + paceTag, text);
    const file = options.cacheDir ? join(options.cacheDir, `${key}.wav`) : null;
    if (pending.has(key)) return false;
    if (file) { try { await readFile(file); return false; } catch { /* pas encore dite */ } }
    // Revérifié après la lecture du disque : deux demandes simultanées de la même phrase neuve passaient toutes deux le
    // premier test pendant cette attente, et Gradium était payé deux fois. La seconde attend maintenant la première.
    if (pending.has(key)) return false;
    let finish!: (audio: Buffer) => void, fail!: (error: unknown) => void;
    const job = new Promise<Buffer>((resolve, reject) => { finish = resolve; fail = reject; });
    job.catch(() => {}); // une demande parallèle de la même phrase attend ce résultat ; seule, l'erreur ne doit pas rester sans suite
    pending.set(key, job);
    try {
      const stream = await (bonus ? options.gradium.ttsStream(text, voiceId, bonus) : options.gradium.ttsStream(text, voiceId));
      const tightener = createTightener(maxPause);
      let size = 0;
      for await (const chunk of stream) {
        size += chunk.length;
        if (size > LIMITS.audioBytes * 3) throw new Error('upstream_too_large');
        const out = tightener.push(Buffer.from(chunk));
        if (!out.length || res.destroyed || res.writableEnded) continue; // page partie (phrase coupée) : on lit quand même, pour le cache
        // En-têtes posés au premier son seulement : une erreur avant (Gradium muet, flux illisible) rend l'erreur JSON
        // habituelle, sans « X-Voice-Stream » qui ferait lire du JSON comme du son.
        if (!res.headersSent) {
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('X-Voice-Cache', 'miss');
          res.setHeader('X-Voice-Stream', '1');
        }
        res.write(out);
      }
      const audio = tightener.file();
      if (!audio) throw new Error('tts_invalid_audio');
      if (file) {
        try { await mkdir(options.cacheDir!, {recursive: true}); await writeFile(file, audio); } catch (error) { log('cache voix non écrit', error); }
      }
      finish(audio);
      if (!res.writableEnded) res.end();
    } catch (error) {
      fail(error);
      if (!res.headersSent) throw error; // rien n'est parti : l'erreur habituelle est rendue
      log("voix au fil de l'eau interrompue", error);
      res.destroy(); // le son était en route : on coupe, la page le voit comme une lecture ratée
    } finally { pending.delete(key); }
    return true;
  }

  async function speech(shown: string, voiceId: string): Promise<{audio: Buffer; cached: boolean}> {
    // La clé de cache est bâtie sur le texte DIT (après forSpeech), pas sur le texte affiché :
    // - un texte que forSpeech ne change pas (presque toutes les phrases) garde exactement sa clé d'avant : les voix déjà
    //   gardées pour la démo restent servies, sans nouvel appel ;
    // - un texte qu'il change reçoit une nouvelle clé : l'ancien fichier, mal prononcé, n'est plus resservi ;
    // - deux textes qui se disent pareil (« MA2X » et « Ma deux X ») partagent le même fichier.
    const text = normalizeText(forSpeech(normalizeText(shown)));
    const key = cacheKey(voiceId + paceTag, text);
    const file = options.cacheDir ? join(options.cacheDir, `${key}.wav`) : null;
    if (file) {
      try { return {audio: await readFile(file), cached: true}; } catch { /* pas encore dite */ }
    }
    if (!options.gradium) throw new HttpError(503, 'voice_not_configured');
    let job = pending.get(key);
    if (!job) {
      const raw = bonus ? options.gradium.tts(normalizeText(text), voiceId, bonus) : options.gradium.tts(normalizeText(text), voiceId);
      job = raw.then(audio => (maxPause ? tightenPauses(audio, maxPause) : audio)).finally(() => pending.delete(key));
      pending.set(key, job);
    }
    const audio = await job;
    if (file) {
      try { await mkdir(options.cacheDir!, {recursive: true}); await writeFile(file, audio); } catch (error) { log('cache voix non écrit', error); }
    }
    return {audio, cached: false};
  }

  async function handle(req: IncomingMessage, res: ServerResponse, path: string) {
    const send = (status: number, data: unknown) => {res.statusCode = status; res.setHeader('Content-Type', 'application/json; charset=utf-8'); res.end(JSON.stringify(data));};
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'same-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Content-Security-Policy', CSP);
    try {
      if (req.headers.host !== ownHost) throw new HttpError(403, 'forbidden');
      if (req.method === 'GET') {
        const page = PAGES[path];
        if (page) {
          res.setHeader('Content-Type', page[1]);
          // Le micro n'est permis que pour notre propre origine.
          res.setHeader('Permissions-Policy', 'microphone=(self)');
          return res.end(await readFile(join(root, page[0])));
        }
        if (path === '/api/voice/status') return send(200, {configured: Boolean(options.gradium), brain: Boolean(options.brain), voice: defaultVoice, voices: Object.keys(voices), themes: options.themesCount ?? 0});
        const match = /^\/api\/fiche\/(\d{1,12})$/.exec(path);
        if (match) {
          if (!options.fiches) throw new HttpError(503, 'fiche_not_configured');
          const cachedOnly = new URL(req.url || '/', ORIGIN).searchParams.get('cached') === '1';
          const wantsCatalog = new URL(req.url || '/', ORIGIN).searchParams.get('catalog') === '1' && Boolean(options.fiches.catalog);
          let fiche: Fiche | null = null, failure: unknown = null;
          // Wikipédia ou MusicBrainz saturés (toute la salle partage la même adresse) : avec catalog=1, on ne rend pas une
          // erreur, on dit ce que le catalogue Deezer montre. Sans lui, l'erreur remonte comme avant.
          try { fiche = await options.fiches.fiche(match[1], cachedOnly ? {cachedOnly: true} : undefined); }
          catch (error) { if (!wantsCatalog) throw error; failure = error; log('fiche : sources saturées, repli sur le catalogue', error); }
          if (fiche) return send(200, fiche);
          // catalog=1 : pas de fiche vérifiée, mais l'artiste est au catalogue : on rend ce que Deezer en montre (style, fans, titres, proches).
          const known = wantsCatalog ? await options.fiches.catalog!(match[1]).catch(() => null) : null;
          if (known) return send(200, catalogFiche(known));
          if (failure) throw failure;
          return send(404, {error: 'not_verified'});
        }
        return send(404, {error: 'not_found'});
      }
      if (req.method !== 'POST') throw new HttpError(405, 'method_not_allowed');
      // Une autre page web ne doit pas pouvoir dépenser nos crédits de voix.
      if (req.headers.origin !== `http://${ownHost}`) throw new HttpError(403, 'forbidden');
      const type = String(req.headers['content-type'] || '');
      if (path === '/api/voice/say') {
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_content_type');
        let body: any;
        try { body = JSON.parse((await readBody(req, LIMITS.jsonBytes)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
        const text = typeof body?.text === 'string' ? normalizeText(body.text) : '';
        if (!text || text.length > LIMITS.textLength) throw new HttpError(400, 'invalid_text');
        const voiceName = body.voice === undefined ? defaultVoice : body.voice;
        const voiceId = typeof voiceName === 'string' && Object.hasOwn(voices, voiceName) ? voices[voiceName] : '';
        if (!voiceId) throw new HttpError(400, 'invalid_voice');
        // Phrase neuve : le son part vers la page à mesure que Gradium le produit (la voix commence en moins d'une seconde
        // au lieu d'attendre la phrase entière, 5 à 7 s). Phrase déjà dite : le fichier gardé, d'un bloc.
        const sayWith = async (id: string) => {
          if (await sayStream(text, id, res)) return;
          const {audio, cached} = await speech(text, id);
          res.statusCode = 200;
          res.setHeader('Content-Type', 'audio/wav');
          res.setHeader('Content-Length', String(audio.length));
          res.setHeader('X-Voice-Cache', cached ? 'hit' : 'miss');
          res.end(audio);
        };
        // La voix « maison » (GRADIUM_VOICE_ID) n'existe que dans un compte Gradium : sur un poste qui a la clé d'un autre
        // compte (le pitch se joue sur un autre Mac), sa synthèse échoue et la fiche n'était plus lue. Si la voix
        // d'origine réussit là où elle vient d'échouer, on y reste pour la suite, sans la réessayer à chaque phrase.
        const isCustom = Boolean(custom) && voiceId === custom;
        if (!isCustom) return void await sayWith(voiceId);
        if (customBroken) return void await sayWith(voices[DEFAULT_VOICE]);
        try { return void await sayWith(voiceId); }
        catch (error) {
          if (res.headersSent) throw error;
          await sayWith(voices[DEFAULT_VOICE]); // si elle échoue aussi, c'est Gradium ou le réseau : l'erreur remonte, rien n'est retenu
          customBroken = true;
          log('voix : la voix « maison » ne répond pas avec cette clé Gradium, la voix d’origine la remplace', error);
          return;
        }
      }
      // Chiffres d'un artiste sans biographie, lus par le navigateur avec le compte Deezer connecté (GraphQL) : fiche « catalogue ».
      const factsMatch = /^\/api\/fiche\/(\d{1,12})\/facts$/.exec(path);
      if (factsMatch) {
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_content_type');
        if (!options.fiches?.rememberCatalog) throw new HttpError(503, 'fiche_not_configured');
        let body: any;
        try { body = JSON.parse((await readBody(req, LIMITS.jsonBytes)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
        const name = typeof body?.name === 'string' ? normalizeText(body.name).slice(0, 120) : '';
        const facts = cleanFacts(body?.facts);
        if (!name || !facts) throw new HttpError(400, 'invalid_facts');
        return send(200, catalogFiche(options.fiches.rememberCatalog(factsMatch[1], name, facts)));
      }
      const bioMatch = /^\/api\/fiche\/(\d{1,12})\/bio$/.exec(path);
      if (bioMatch) {
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_content_type');
        if (!options.fiches?.remember) throw new HttpError(503, 'fiche_not_configured');
        let body: any;
        try { body = JSON.parse((await readBody(req, 4 * LIMITS.jsonBytes)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
        const name = typeof body?.name === 'string' ? normalizeText(body.name).slice(0, 120) : '';
        // La bio de Deezer arrive parfois avec des balises : on ne garde que le texte.
        const bio = typeof body?.bio === 'string' ? normalizeText(body.bio.replace(/<[^>]*>/g, ' ')) : '';
        if (!name || bio.length < 40) throw new HttpError(400, 'invalid_bio');
        // Réduite par le modèle (français, deux ou trois phrases) ; sans modèle, coupée à la phrase entière.
        const short = (await options.brain?.condense?.(name, bio).catch(() => '')) || '';
        return send(200, await options.fiches.remember(bioMatch[1], name, spokenBio(short || bio), cleanFacts(body?.facts)));
      }
      if (path === '/api/voice/understand') {
        // Jusqu'à 128 Ko : les goûts portent les titres aimés (300 au plus), que le modèle résume en quelques lignes.
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_content_type');
        if (!options.brain) throw new HttpError(503, 'brain_not_configured');
        let body: any;
        try { body = JSON.parse((await readBody(req, 8 * LIMITS.jsonBytes)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
        const text = typeof body?.text === 'string' ? fixHeard(normalizeText(body.text)) : ''; // mêmes corrections d'écoute que la transcription : la phrase peut venir d'un autre lot
        if (!text || text.length > 600) throw new HttpError(400, 'invalid_text');
        const object = (v: unknown) => (v && typeof v === 'object' && !Array.isArray(v) ? v : undefined);
        try {
          const understood = await options.brain.understand({text, tastes: object(body.tastes) as Tastes | undefined, context: object(body.context) as Context | undefined, ...(options.demo?.(req) ? {pitch: true} : {})});
          // Journal local (console du serveur seulement) : ce qui a été entendu et ce qui en a été compris, pour diagnostiquer un « je ne trouve pas ».
          const i = understood.intent as Record<string, unknown>;
          log(`entendu « ${text.slice(0, 120)} » → ${i.intent}${i.intent === 'plan' ? ` (${i.from} → ${i.to}${i.mood ? ', humeur' : ''})` : i.intent === 'question' ? ` (${i.artist}, ${i.artistId ? 'trouvé' : 'introuvable'})` : ''}`);
          return send(200, understood);
        }
        catch (error) { log('cerveau : aucun modèle ne répond', error); throw new HttpError(503, 'brain_unavailable'); } // l'appelant garde son analyse locale
      }
      // Propositions de titres selon les goûts : { text?, envie?, tastes, count? } → { title, why, tracks: [{ …, why }] }.
      if (path === '/api/voice/suggest') {
        if (!type.startsWith('application/json')) throw new HttpError(415, 'unsupported_content_type');
        if (!options.advisor) throw new HttpError(503, 'advisor_unavailable');
        let body: any;
        try { body = JSON.parse((await readBody(req, 8 * LIMITS.jsonBytes)).toString('utf8')); } catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'invalid_json'); }
        // Tout ce qui vient de la page est borné : nombre d'éléments, longueur des textes, types.
        const text = (v: unknown, max: number) => (typeof v === 'string' ? normalizeText(v).replace(/[<>]/g, ' ').slice(0, max) : '');
        const list = (v: unknown, max: number): any[] => (Array.isArray(v) ? v.slice(0, max) : []);
        const raw = body?.tastes && typeof body.tastes === 'object' ? body.tastes : {};
        const tastes: AdvisorTastes = {
          artists: list(raw.artists, 60).map(a => text(a, 120)).filter(Boolean),
          genres: list(raw.genres, 12).map(g => text(g, 80)).filter(Boolean),
          likes: list(raw.likes, 300).map(l => ({...(Number.isInteger(l?.id) && l.id > 0 ? {id: l.id as number} : {}), title: text(l?.title, 120), artist: text(l?.artist, 120), ...(text(l?.genre, 60) ? {genre: text(l?.genre, 60)} : {})})).filter(l => l.title && l.artist),
          playlists: list(raw.playlists, 20).map(p => ({title: text(p?.title, 120)})).filter(p => p.title),
        };
        const envie = text(body?.envie, 200) || text(body?.text, 200) || null;
        const count = Number.isInteger(body?.count) && body.count >= 1 && body.count <= 12 ? body.count : 8;
        // Un thème (« Disney », « années 80 », un artiste) : la recherche Deezer d'abord. Sinon, ou si elle ne donne rien, les goûts.
        const theme = /\b(?:underground|p[ée]pites?|peu connus?|inconnus?)\b/i.test(envie || '') ? '' : themeOf(text(body?.envie, 200));
        // Dans l'ordre : ce que les auditeurs Deezer ont eux-mêmes rangé sous ce thème (index tiré du dataset) ; un quartier
        // ou un genre de la galaxie (ses titres phares, sans réseau) ; un artiste nommé (ses titres les plus écoutés) ; à
        // défaut la recherche Deezer. « rap parisien » y donnait des titres au hasard, « Daft Punk » deux titres de lui.
        let suggestion: Suggestion | null = null;
        if (theme) {
          const zone = options.zoneArtists?.(theme);
          const onMap = (name: string) => Boolean(options.artistOnMap?.(name));
          // Une échéance commune : la page attend 15 s. Quand Deezer ne répond pas, chaque étape garde son délai mais
          // l'ensemble ne dépasse pas 11 s (mesuré par la revue du 29 : « Stromae », 20 s, la page avait abandonné).
          const startedAt = Date.now(), left = () => 11_000 - (Date.now() - startedAt);
          const within = <T>(work: Promise<T | null> | undefined, ms: number): Promise<T | null> => (!work || ms <= 0 ? Promise.resolve(null)
            : Promise.race([work.catch(() => null), new Promise<null>(done => setTimeout(() => done(null), ms))]));
          suggestion = await within(options.themes?.suggest(theme, tastes, count), Math.min(8500, left()));
          // Le thème est le nom d'un artiste (ses playlists ne contiennent que lui) : ses titres les plus écoutés valent
          // mieux que ceux « propres au thème », qui écartent justement ses tubes (« Michael Jackson » sans Billie Jean).
          const byName = suggestion ? suggestion.tracks.filter(t => foldTheme(t.artist.name) === foldTheme(theme)).length : 0;
          // Même chose quand le thème est un artiste de la carte et que ces playlists contiennent au moins un titre de lui
          // (« Coldplay », 18 playlists : des remix et deux titres du groupe) ; sans aucun titre de lui, le thème parle
          // d'autre chose (« Avatar » le film, pas le groupe) et l'index reste.
          if (suggestion && (byName >= Math.ceil(suggestion.tracks.length * 0.6) || (byName >= 1 && onMap(theme)))) suggestion = await within(byArtist(theme, tastes, count, options.deezerFetch, onMap), Math.min(4000, left())) || suggestion;
          suggestion = suggestion
            || (zone ? zonePlaylist(zone.name, zone.artists, tastes, count) : null)
            || await within(byArtist(theme, tastes, count, options.deezerFetch, onMap), Math.min(5000, left() - 1500))
            || await within(themed(theme, tastes, count, options.deezerFetch), Math.min(5000, left() - 500));
        }
        suggestion ||= await options.advisor.suggest({tastes, envie, count});
        log(`conseil « ${(envie || '').slice(0, 80)} » → ${suggestion.tracks.length} titres (${tastes.likes?.length || 0} titres aimés reçus)`);
        return send(200, suggestion);
      }
      // Transcription en direct, en trois temps : ouvrir, envoyer le son par petits morceaux pendant qu'on parle, conclure.
      if (path === '/api/voice/live') {
        if (!options.gradium?.asrLive) throw new HttpError(503, 'live_unavailable');
        // Les sessions en cours d'ouverture comptent aussi : quatre demandes simultanées passaient toutes le test.
        if (live.size + opening >= LIVE.sessions) throw new HttpError(429, 'too_many_live');
        opening++;
        let session: LiveAsr;
        try {
          session = options.gradium.asrLive('fr');
          let wait: ReturnType<typeof setTimeout> | undefined;
          const opened = await Promise.race([session.ready.then(() => true, () => false), new Promise<boolean>(resolve => { wait = setTimeout(() => resolve(false), LIVE.openMs); })]);
          clearTimeout(wait);
          if (!opened) { session.close(); throw new HttpError(502, 'live_failed'); }
        } catch (error) {
          if (error instanceof HttpError) throw error;
          log('écoute en direct : ouverture en échec', error); throw new HttpError(502, 'live_failed');
        } finally { opening--; }
        const id = randomBytes(12).toString('hex');
        const entry: LiveEntry = {session, life: setTimeout(() => dropLive(id), LIVE.lifeMs), idle: setTimeout(() => dropLive(id), LIVE.idleMs)};
        entry.life.unref?.(); entry.idle.unref?.();
        live.set(id, entry);
        return send(200, {id});
      }
      const liveMatch = /^\/api\/voice\/live\/([a-f0-9]{24})(\/end)?$/.exec(path);
      if (liveMatch) {
        const id = liveMatch[1], entry = live.get(id);
        if (!entry) throw new HttpError(404, 'live_unknown');
        if (liveMatch[2]) {
          // La place est rendue dès la conclusion demandée, avant même la réponse de Gradium.
          clearTimeout(entry.life); clearTimeout(entry.idle); live.delete(id);
          const heard = await entry.session.finish();
          // Gradium n'a pas conclu (erreur, session fermée, délai) : le texte peut manquer ses derniers mots. La page
          // transcrit alors l'enregistrement entier, plutôt que d'agir sur une phrase tronquée.
          if (!heard.complete) { log(`écoute en direct : conclusion incomplète (« ${heard.text.slice(0, 60)} »)`); throw new HttpError(502, 'live_failed'); }
          return send(200, {text: heard.text, words: heard.words});
        }
        if (!type.startsWith('application/octet-stream')) throw new HttpError(415, 'unsupported_content_type');
        clearTimeout(entry.idle); entry.idle = setTimeout(() => dropLive(id), LIVE.idleMs); entry.idle.unref?.();
        const pcm = await readBody(req, LIVE.chunkBytes); // PCM 16 bits mono à 24 kHz
        if (live.get(id) !== entry) throw new HttpError(404, 'live_unknown'); // conclue ou fermée pendant la lecture du corps
        const now = entry.session.state();
        if (now.failed) { dropLive(id); throw new HttpError(502, 'live_failed'); } // Gradium a lâché : la page passe à la transcription entière
        entry.session.send(pcm);
        return send(200, {text: now.text, quiet: now.quiet});
      }
      if (path === '/api/voice/listen') {
        if (!type.startsWith('audio/wav')) throw new HttpError(415, 'unsupported_content_type');
        if (!options.gradium) throw new HttpError(503, 'voice_not_configured');
        const wav = await readBody(req, LIMITS.audioBytes);
        if (wav.length < 44 || wav.toString('latin1', 0, 4) !== 'RIFF' || wav.toString('latin1', 8, 12) !== 'WAVE') throw new HttpError(400, 'invalid_audio');
        return send(200, await options.gradium.asr(wav, 'fr'));
      }
      return send(404, {error: 'not_found'});
    } catch (error) {
      // Source de fiches saturée (limite par adresse IP) : à réessayer, ce n'est pas une panne.
      if (error instanceof Error && error.message === 'upstream_busy') return send(503, {error: 'upstream_busy'});
      if (!(error instanceof HttpError)) log('voix : requête en échec', error);
      // On ne renvoie jamais le détail d'une erreur amont (il pourrait contenir la clé ou une URL signée).
      return send(error instanceof HttpError ? error.status : 502, {error: error instanceof HttpError ? error.message : 'upstream_failed'});
    }
  }

  return {
    handleRequest(req, res) {
      const path = new URL(req.url || '/', ORIGIN).pathname;
      if (!(path === '/voice' || path.startsWith('/voice/') || path.startsWith('/api/voice/') || path.startsWith('/api/fiche/'))) return false;
      if (path === '/voice') { res.statusCode = 308; res.setHeader('Location', '/voice/'); res.end(); return true; }
      void handle(req, res, path);
      return true;
    },
    close() { for (const id of [...live.keys()]) dropLive(id); },
  };
}

/**
 * Réponses du modèle gardées sur disque (data/voix/cerveau.json, hors git) : 400 au plus, 18 h chacune. Le modèle
 * gratuit est limité à 500 appels par jour pour toute l'équipe : une phrase déjà comprise ne le rappelle pas, et les
 * phrases de la démo jouées une fois le matin ne dépendent plus de lui l'après-midi.
 */
export async function answersCache(file: string, log: (message: string, error?: unknown) => void = () => {}, now: () => number = Date.now) {
  const LIFE = 18 * 3600_000, MAX = 400;
  let entries = new Map<string, {at: number; value: Understanding}>();
  try { entries = new Map(Object.entries(JSON.parse(await readFile(file, 'utf8')))); } catch { /* pas encore de cache */ }
  let writing: Promise<void> = Promise.resolve();
  const save = () => {
    writing = writing.then(async () => {
      // Fichier temporaire puis renommage : un serveur arrêté en pleine écriture ne laisse pas un JSON tronqué.
      try { await mkdir(join(file, '..'), {recursive: true}); await writeFile(`${file}.tmp`, JSON.stringify(Object.fromEntries(entries))); await rename(`${file}.tmp`, file); } catch (error) { log('cache du modèle non écrit', error); }
    });
  };
  return {
    get(key: string) {
      const found = entries.get(key);
      if (!found) return undefined;
      if (now() - found.at > LIFE) { entries.delete(key); return undefined; }
      return found.value;
    },
    set(key: string, value: Understanding) {
      entries.delete(key); entries.set(key, {at: now(), value});
      while (entries.size > MAX) entries.delete(entries.keys().next().value!);
      save();
    },
    /** Pour les tests : attend la fin de l'écriture en cours. */
    flushed: () => writing,
  };
}

/** Assemble le lot avec la configuration du poste : clé dans GRADIUM_API_KEY, caches dans data/ (hors git). */
export async function createVoiceFromEnv(env: NodeJS.ProcessEnv = process.env): Promise<Voice> {
  const {createGradium} = await import('./gradium.ts');
  const {createFiches} = await import('../fiche/fiche.ts');
  const data = fileURLToPath(new URL('../../../data/', import.meta.url));
  const {createBrain} = await import('./brain.ts');
  const {createAdvisor} = await import('./conseil.ts');
  const key = (env.GRADIUM_API_KEY || '').trim();
  const log = (message: string, error?: unknown) => console.error(message, error instanceof Error ? error.message : '');
  // Les réponses de l'API publique Deezer sont gardées sur le disque : au pitch, le quota se partage entre toutes les
  // équipes de la salle, et une demande déjà répétée ne doit plus en dépendre (deezer-cache.ts).
  const deezer = createDeezerCache({dir: join(data, 'voix', 'deezer'), log});
  // Le voyage figé du pitch (#10) : la fiche de l'artiste peu connu dit pourquoi il est dans ce voyage. Le texte est composé
  // à partir du trajet réellement en place, et la page ne le prend que si la fiche est ouverte depuis ce voyage. Servi
  // sans drapeau de démo (consigne de la session de Nicolas : un contenu préparé pour une entrée précise). Sans fichier
  // de trajet sur le poste, rien ne change.
  let demoFiches: Record<string, Fiche> | null = null;
  try {
    const {tailorFiches} = await import('../fiche/demo.ts');
    demoFiches = tailorFiches(JSON.parse(await readFile(join(data, 'trajet-demo.json'), 'utf8')));
    log(`fiche : ${Object.keys(demoFiches).length} fiche(s) écrite(s) pour le voyage figé (${Object.values(demoFiches).map(f => f.name).join(', ') || 'aucune'})`);
  } catch { /* pas de trajet figé sur ce poste : fiches habituelles */ }
  const {PREPARED} = await import('../fiche/preparees.ts');
  const fiches = createFiches({cacheDir: join(data, 'fiches'), fetcher: deezer, ...(demoFiches && Object.keys(demoFiches).length ? {prepared: {...PREPARED, ...demoFiches}} : {})});
  // Clé Gemini dans GEMINI_API_KEY ; GEMINI_MODELS (noms séparés par des virgules) change l'ordre des modèles essayés.
  const gemini = (env.GEMINI_API_KEY || '').trim();
  const models = (env.GEMINI_MODELS || '').split(',').map(m => m.trim()).filter(Boolean);
  // Table lieu → styles, produite hors git (données Deezer) ; absente, le modèle s'appuie sur ses connaissances.
  let places: unknown[] = [];
  try { const table = JSON.parse(await readFile(join(data, 'styles', 'styles-par-pays.json'), 'utf8')); if (Array.isArray(table?.places)) places = table.places; } catch { /* pas de table sur ce poste */ }
  // Les zones que la carte de ce poste connaît (genres et quartiers) : la table des humeurs ne propose que celles-là.
  let zones: string[] = [];
  // Le quartier de chaque artiste de la carte, par nom : sert à déduire les styles aimés des artistes favoris d'un compte.
  const artistZones = new Map<string, string>();
  const zoneArtists = new Map<string, {name: string; artists: ZoneArtist[]}>();
  const foldName = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  try {
    const map = JSON.parse(await readFile(join(data, 'map', 'map.json'), 'utf8'));
    const names = [...(Array.isArray(map?.genres) ? map.genres : []), ...(Array.isArray(map?.districts) ? map.districts.map((d: any) => d?.name) : [])];
    zones = [...new Set(names.filter((n: unknown): n is string => typeof n === 'string' && n.length > 0 && n.length <= 60))].slice(0, 300);
    for (const node of Array.isArray(map?.nodes) ? map.nodes : []) {
      if (typeof node?.n !== 'string' || typeof node?.s !== 'string') continue;
      artistZones.set(foldName(node.n), node.s);
      // Titre phare de chaque artiste, rangé sous son quartier et sous son genre : de quoi faire une playlist par zone.
      if (!Number.isInteger(node.id) || !Number.isInteger(node.tid) || typeof node.t !== 'string' || !node.t) continue;
      const artist: ZoneArtist = {id: node.id, name: node.n, fans: Number(node.f) || 0, trackId: node.tid, track: node.t};
      for (const name of [node.s, Array.isArray(map.genres) ? map.genres[node.g] : null]) {
        if (typeof name !== 'string' || !name) continue;
        const entry = zoneArtists.get(foldName(name)) || {name, artists: []};
        if (!entry.artists.includes(artist)) entry.artists.push(artist);
        zoneArtists.set(foldName(name), entry);
      }
    }
  } catch { /* pas de carte sur ce poste : la table garde ses zones d'origine */ }
  // Secours du modèle : la commande `claude` du poste, avec la connexion Claude Code déjà faite (aucun identifiant ici).
  // Elle répond quand Gemini refuse (quota), tarde, ou n'a pas de clé. AGENT_CLAUDE=0 la coupe, CLAUDE_BIN donne son chemin.
  const claude = env.AGENT_CLAUDE === '0' || claudeMissing(claudeBin()) ? undefined : claudeRunner({timeoutMs: 7000});
  const claudeName = `claude ${env.AGENT_CLAUDE_MODEL || 'sonnet'}`;
  // Antigravity en ligne de commande (demande d'Ethan, 29 nov.) : avec AGENT_AGY=1, et la commande `agy` installée et
  // connectée, il répond avant Claude, qui reste le filet. Sans cette variable rien ne change, même si `agy` est installé :
  // l'équipe a mesuré Claude préchauffé à 1 à 1,7 s et n'a pas décidé de changer de modèle sur le poste du pitch (#10).
  // AGY_BIN donne son chemin, AGENT_AGY_MODEL son modèle (vide = celui du compte). Jamais lancé pendant les tests.
  const wantsAgy = env.AGENT_AGY === '1' && !process.env.NODE_TEST_CONTEXT;
  if (wantsAgy && agyMissing(agyBin(env), env)) log('cerveau : AGENT_AGY=1 mais la commande agy est introuvable (AGY_BIN donne son chemin)');
  const agy = !wantsAgy || agyMissing(agyBin(env), env) ? undefined
    : agyRunner({model: env.AGENT_AGY_MODEL ?? AGY_MODEL, timeoutMs: AGY_PATIENCE_MS, reserve: 2, env, log});
  // Avec `agy` branché ici, la commande de secours du lot trajet (SECOURS_CMD, lancée à froid avant claude) est coupée pour
  // la voix : elle relancerait le même outil une seconde fois, et mangerait le temps qui reste à Claude.
  const claudeOnly = agy && claude ? claudeRunner({timeoutMs: 7000, secoursCmd: ''}) : claude;
  const local = agy && claudeOnly ? firstOf({name: 'antigravity', run: agy}, {name: claudeName, run: claudeOnly}, {log}) : agy ?? claude;
  log(agy ? `cerveau : Antigravity en premier (agy)${claude ? ', Claude en secours (claude -p)' : ''}`
    : claude ? 'cerveau : secours local prêt (claude -p)' : 'cerveau : pas de secours local (commandes agy et claude absentes, ou coupées)');
  const themes = createThemes({file: join(data, 'voix', 'themes.json'), idsFile: join(data, 'voix', 'themes-ids.json'), log});
  const themesIndex: {keys?: object} | null = await themes.ready();
  const themesCount = themesIndex?.keys ? Object.keys(themesIndex.keys).length : 0;
  if (!themesCount) log('thèmes : index absent (data/voix/themes.json) ; les thèmes passeront par la recherche Deezer. Pour le construire : uv run --project track2 python -I track1/src/voice/themes.py');
  const {isDemoRequest} = await import('../socle/demo.ts');
  return createVoice({
    demo: req => isDemoRequest(env, req),
    // PORT=3001 pour la vraie appli lancée à côté de la démo du pitch (demo/PITCH.md) ; sans variable, 3000.
    port: Number(env.PORT) || undefined,
    gradium: key ? createGradium(key) : undefined,
    customVoiceId: (env.GRADIUM_VOICE_ID || '').trim(),
    // Rythme par défaut : un peu plus vif, et jamais plus de 0,28 s de blanc entre deux phrases. VOICE_PADDING_BONUS=0 et VOICE_MAX_PAUSE=0 rendent le rythme d'origine.
    pace: {paddingBonus: Number(env.VOICE_PADDING_BONUS ?? -1), maxPause: Number(env.VOICE_MAX_PAUSE ?? 0.28)},
    fiches,
    advisor: createAdvisor({fetcher: deezer}),
    deezerFetch: deezer,
    themes,
    themesCount,
    zoneArtists: theme => zoneArtists.get(foldName(theme)) ?? null,
    artistOnMap: name => artistZones.has(foldName(name)),
    brain: gemini || local ? createBrain({
      apiKey: gemini, local, localName: agy && !claude ? 'antigravity' : claudeName, models, log, places: places as never, zones, cache: await answersCache(join(data, 'voix', 'cerveau.json'), log), zoneOfArtist: name => artistZones.get(foldName(name)) ?? null,
      // Carte absente ou illisible : on ne conclut rien (tout terme est supposé connu, comme avant).
      onMap: term => { try { return Boolean(onTheMap(loadGraph(), term)); } catch { return true; } },
      isTheme: term => themes.has(term),
      // Fiche vérifiée d'abord ; à défaut, ce que le catalogue Deezer montre (sans bio).
      ficheById: async id => (await fiches.fiche(id)) || fiches.catalog(id),
      lookupArtist: async name => { const id = await fiches.findArtist(name); return id ? (await fiches.fiche(id)) || fiches.catalog(id) : null; },
    }) : undefined,
    cacheDir: join(data, 'voix'),
    log,
  });
}
