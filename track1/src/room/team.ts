// « Déjà connecté » (décision de Nicolas, 28 nov.) : pendant la démo, ni le jury ni le présentateur ne se connectent.
// Le serveur de la salle appelle donc trackMix lui-même, avec le jeton du compte de l'équipe.
//
// Bouche-trou, en attendant la couture du socle (ticket #10) : quand un navigateur connecté ouvre la salle, la page
// lit /api/token (kit) et le remet ici (POST /room/api/team-token). On le garde dans data/room/token.json (droits
// 0600, ignoré par git) avec son expiration. Le jeton n'apparaît jamais dans un log ni dans une réponse.
// Sans jeton valide : trackMix n'est pas appelé, la salle se sert du cache puis de la carte, comme avant.
import {readFileSync, writeFileSync, mkdirSync, renameSync, chmodSync} from 'node:fs';
import {dirname} from 'node:path';

export const PIPE_URL = 'https://pipe.deezer.com/api';
// Même requête que deezerMixes dans public/room/player.js.
export const TRACK_MIX_QUERY = 'query RoomPairMix($ids: [String!]!, $limit: Int!) { trackMix(trackIds: $ids, limit: $limit, startWithInputTrack: false) { tracks { track { id } } } }';
export const TRACK_MIX_LIMIT = 40;
const DEFAULT_TTL_MS = 30 * 60 * 1000; // sans expiration connue : 30 min
const MAX_TTL_MS = 24 * 60 * 60 * 1000;
const MARGIN_MS = 60 * 1000; // un jeton qui expire dans moins d'une minute ne sert plus
const TOKEN = /^[A-Za-z0-9._~+/=-]{16,2048}$/;

export type TeamOptions = {
  file?: string; // data/room/token.json ; sans fichier, le jeton reste en mémoire (tests)
  fetch?: typeof fetch;
  now?: () => number;
  timeoutMs?: number; // délai d'un appel trackMix, 10 s par défaut
  log?: (message: string, error?: unknown) => void;
};

export type Team = {
  /** Garde le jeton remis par une page connectée. false si le jeton ou l'expiration est mal formé. */
  save(token: unknown, expiresAt?: unknown): {ok: boolean; expiresAt?: number};
  /** L'état, sans jamais le jeton. */
  status(): {connected: boolean; expiresAt: number | null};
  /** Le trackMix des sons d'une paire, dans l'ordre de Deezer ; null sans jeton valide ou si Deezer refuse. */
  trackMix(seedIds: number[]): Promise<number[] | null>;
};

type Stored = {token: string; expires: number};

export function createTeam(opts: TeamOptions = {}): Team {
  const doFetch = opts.fetch ?? globalThis.fetch;
  const now = opts.now ?? Date.now;
  const timeoutMs = opts.timeoutMs ?? 10_000;
  const log = opts.log ?? (() => {});
  let current: Stored | null = null;
  let loaded = !opts.file;

  const load = () => {
    if (loaded) return;
    loaded = true;
    try {
      const d = JSON.parse(readFileSync(opts.file!, 'utf8'));
      if (typeof d?.token === 'string' && TOKEN.test(d.token) && Number.isFinite(d.expires)) current = {token: d.token, expires: d.expires};
    } catch {} // absent ou illisible : pas de jeton
  };
  const persist = () => {
    if (!opts.file) return;
    try {
      mkdirSync(dirname(opts.file), {recursive: true});
      writeFileSync(opts.file + '.tmp', JSON.stringify(current ?? {}), {mode: 0o600});
      chmodSync(opts.file + '.tmp', 0o600);
      renameSync(opts.file + '.tmp', opts.file);
    } catch (error) {
      log(`jeton d'équipe non écrit sur disque : ${(error as NodeJS.ErrnoException)?.code ?? 'erreur'}`);
    }
  };
  const valid = (): Stored | null => {
    load();
    return current && current.expires > now() + MARGIN_MS ? current : null;
  };
  const forget = () => {current = null; persist();};

  return {
    save(token, expiresAt) {
      if (typeof token !== 'string' || !TOKEN.test(token)) return {ok: false};
      let expires = now() + DEFAULT_TTL_MS;
      if (expiresAt !== undefined && expiresAt !== null) {
        const e = Number(expiresAt);
        if (!Number.isFinite(e) || e <= now() + MARGIN_MS) return {ok: false};
        expires = Math.min(e, now() + MAX_TTL_MS);
      }
      load();
      current = {token, expires};
      persist();
      log(`jeton d'équipe reçu, valable jusqu'à ${new Date(expires).toLocaleTimeString('fr-FR')}`);
      return {ok: true, expiresAt: expires};
    },
    status() {
      const v = valid();
      return {connected: Boolean(v), expiresAt: v?.expires ?? null};
    },
    async trackMix(seedIds) {
      const v = valid();
      if (!v || !seedIds.length) return null;
      try {
        const res = await doFetch(PIPE_URL, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
          headers: {'Content-Type': 'application/json', Authorization: `Bearer ${v.token}`},
          body: JSON.stringify({query: TRACK_MIX_QUERY, variables: {ids: seedIds.map(String), limit: TRACK_MIX_LIMIT}}),
        });
        if (res.status === 401 || res.status === 403) {
          log(`jeton d'équipe refusé par Deezer (HTTP ${res.status}) : oublié, une page connectée devra le remettre`);
          if (current === v) forget();
          return null;
        }
        if (!res.ok) { log(`trackMix serveur indisponible (HTTP ${res.status})`); return null; }
        const data: any = await res.json();
        if (Array.isArray(data?.errors) && data.errors.some((e: any) => /auth|token|unauthori[sz]ed/i.test(String(e?.message ?? '')))) {
          log('jeton d\'équipe refusé par Deezer (erreur GraphQL d\'authentification) : oublié');
          if (current === v) forget();
          return null;
        }
        const ids = (data?.data?.trackMix?.tracks ?? []).map((t: any) => Number(t?.track?.id)).filter((id: number) => Number.isSafeInteger(id) && id > 0);
        return ids.length ? [...new Set<number>(ids)] : null;
      } catch (error) {
        // Jamais le détail : il pourrait contenir l'en-tête Authorization.
        log(`trackMix serveur indisponible (${(error as Error)?.name === 'TimeoutError' ? `pas de réponse en ${timeoutMs / 1000} s` : 'Deezer injoignable'})`);
        return null;
      }
    },
  };
}
