// Les playlists créées dans la réplique (voyage, soirée...) : logique pure, sans DOM, testée dans tests/socle.test.ts.
// js/playlists.js la branche sur la barre latérale, la bibliothèque et window.dz.playlists.
//
// Une playlist : { id: 'local-<n>', title, sub, cover, kind, collaborative, members, tracks, created, updated }.
// Même `kind` et même titre : la playlist existante est mise à jour au lieu d'être doublée. Sans `kind` (défaut
// 'playlist'), la playlist rejoint celle du même titre, quel que soit son kind.

export const STORAGE_KEY = 'dz.playlists.v1';
export const DEFAULT_MEMBERS = ['Thiago', 'Inès', 'Sam'];

/** « avec Thiago, Inès et Sam » ; « avec Inès » ; '' sans membre. */
export function membersLine(members) {
  const m = (members || []).map((s) => String(s).trim()).filter(Boolean);
  if (!m.length) return '';
  if (m.length === 1) return `avec ${m[0]}`;
  return `avec ${m.slice(0, -1).join(', ')} et ${m[m.length - 1]}`;
}

/** Version compacte d'un titre, assez pour le rejouer et l'afficher (pochette, artiste, album, durée). */
export function compactTrack(t) {
  if (!t || typeof t !== 'object') return null;
  const artist = typeof t.artist === 'string' ? { id: null, name: t.artist } : (t.artist || {});
  const album = t.album || {};
  const out = {
    id: t.id ?? null,
    title: t.title || t.title_short || 'Sans titre',
    artist: { id: artist.id ?? null, name: artist.name || '' },
    album: { id: album.id ?? null, title: album.title || '', md5: album.md5 || album.md5_image || '' },
    duration: Number(t.duration) || 0,
    preview: t.preview || '',
  };
  // album.cover* : la forme des titres de l'API publique Deezer (cover_medium, cover, cover_big…)
  const coverUrl = t.coverUrl || t.cover || album.cover_medium || album.cover_big || album.cover || album.cover_small || '';
  if (coverUrl) out.coverUrl = coverUrl;
  if (t.explicit) out.explicit = true;
  if (t.contributors?.length) out.contributors = t.contributors.slice(0, 3);
  return out;
}

const norm = (s) => String(s || '').trim().toLowerCase();

/**
 * storage : un objet { getItem, setItem } (localStorage) ou null ; toute erreur de stockage est ignorée.
 * now : horloge (tests).
 */
export function createStore({ storage = null, now = () => Date.now() } = {}) {
  let items = [];
  let seq = 0;
  const listeners = new Map();

  try {
    const raw = storage?.getItem(STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (Array.isArray(parsed?.items)) items = parsed.items.filter((p) => p && /^local-\d+$/.test(p.id));
    seq = Math.max(Number(parsed?.seq) || 0, ...items.map((p) => Number(p.id.slice(6)) || 0));
  } catch { items = []; seq = 0; }

  const save = () => { try { storage?.setItem(STORAGE_KEY, JSON.stringify({ seq, items })); } catch { /* stockage plein ou interdit */ } };
  const emit = (event, p) => {
    for (const fn of listeners.get(event) || []) { try { fn(p); } catch (e) { console.error(`[dz.playlists] écouteur « ${event} »`, e); } }
  };
  const copy = (p) => (p ? { ...p, members: p.members.slice(), tracks: p.tracks.map((t) => ({ ...t })) } : null);

  function create(opts = {}) {
    const title = String(opts.title || '').trim() || 'Nouvelle playlist';
    const kind = String(opts.kind || 'playlist');
    const membersOf = (collab, prev = []) => (collab ? (Array.isArray(opts.members) && opts.members.length ? opts.members.map(String) : prev.length ? prev : DEFAULT_MEMBERS.slice()) : []);
    const given = Array.isArray(opts.tracks) ? opts.tracks.map(compactTrack).filter(Boolean) : null;
    const t = now();
    // Le kind par défaut ('playlist', celui de dz.fx.playlistCreated) rejoint une playlist du même titre de n'importe quel kind.
    const existing = items.find((p) => norm(p.title) === norm(title) && (p.kind === kind || p.kind === 'playlist' || kind === 'playlist'));
    if (existing) {
      if (kind !== 'playlist') existing.kind = kind;
      const collaborative = opts.collaborative === undefined ? existing.collaborative : !!opts.collaborative;
      Object.assign(existing, { title, tracks: given ?? existing.tracks, sub: opts.sub ?? existing.sub, cover: opts.cover ?? existing.cover, collaborative, members: membersOf(collaborative, existing.members), updated: t });
      save(); emit('update', copy(existing));
      return { id: existing.id, updated: true };
    }
    const p = { id: `local-${++seq}`, title, sub: opts.sub || '', cover: opts.cover || '', kind, collaborative: !!opts.collaborative, members: membersOf(!!opts.collaborative), tracks: given || [], created: t, updated: t };
    items.unshift(p);
    save(); emit('create', copy(p));
    return { id: p.id, updated: false };
  }

  return {
    create,
    list: () => items.map(copy),
    get: (id) => copy(items.find((p) => p.id === String(id))),
    findByTitle: (title) => copy(items.find((p) => norm(p.title) === norm(title))),
    /** Modifie une playlist existante : { title?, tracks?, sub?, cover?, collaborative?, members? }. Émet 'update'.
     *  Rend la playlist modifiée, ou null si l'id est inconnu. Sert à enrichir à plusieurs la playlist d'un voyage. */
    update(id, patch = {}) {
      const p = items.find((x) => x.id === String(id));
      if (!p) return null;
      if (patch.title !== undefined) p.title = String(patch.title).trim() || p.title;
      if (Array.isArray(patch.tracks)) p.tracks = patch.tracks.map(compactTrack).filter(Boolean);
      if (patch.sub !== undefined) p.sub = String(patch.sub || '');
      if (patch.cover !== undefined) p.cover = String(patch.cover || '');
      if (patch.collaborative !== undefined) p.collaborative = !!patch.collaborative;
      if (Array.isArray(patch.members) && patch.members.length) p.members = patch.members.map(String);
      else if (p.collaborative && !p.members.length) p.members = DEFAULT_MEMBERS.slice();
      if (!p.collaborative) p.members = [];
      p.updated = now();
      save(); emit('update', copy(p));
      return copy(p);
    },
    remove(id) {
      const i = items.findIndex((p) => p.id === String(id));
      if (i < 0) return false;
      const [p] = items.splice(i, 1);
      save(); emit('remove', copy(p));
      return true;
    },
    /** Événements : create, update, remove. Renvoie le désabonnement. */
    on(event, fn) {
      if (!listeners.has(event)) listeners.set(event, new Set());
      listeners.get(event).add(fn);
      return () => listeners.get(event).delete(fn);
    },
  };
}

/** Durée totale en secondes. */
export const totalDuration = (tracks) => (tracks || []).reduce((s, t) => s + (Number(t.duration) || 0), 0);
