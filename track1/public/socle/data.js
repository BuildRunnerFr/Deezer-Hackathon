// Accès aux données de la réplique. Tout passe par ce module, et par deux portes seulement :
//   img(url)  pour TOUTES les images (pochettes, photos d'artistes, avatars) ;
//   api(path) pour TOUS les appels à l'API Deezer.
// Pour brancher plus tard l'API GraphQL du kit, il suffit de réécrire les fonctions get*/search
// en gardant leurs formes de retour.

// ---------- Interrupteur unique ----------
// 'kit'      : servi par le kit sous /socle/ (CSP stricte) ; images par /socle/img?u=, API par /socle/api/.
// 'statique' : servi tel quel (k8:8095) ; images directes depuis le CDN, JSON préparés, API en JSONP.
export const MODE = /^\/soc(le|Ie)\//.test(location.pathname) ? 'kit' : 'statique';

const DATA_BASE = new URL('./data/', import.meta.url); // chemins relatifs : le dossier marche sous /socle/

// ---------- Porte 1 : images ----------
export function img(url) {
  if (!url) return '';
  if (/^(data:|blob:)/.test(url)) return url;
  if (!/^https?:/i.test(url)) return url; // fichier local (relatif)
  // v=2 : nouvelle adresse pour que les navigateurs lâchent les images gardées avant un remplacement de pochette (COVER_SWAPS).
  if (MODE === 'kit') return `/socle/img?u=${encodeURIComponent(url)}&v=2`;
  return url;
}
const CDN = 'https://cdn-images.dzcdn.net/images';
function cdn(type, md5, size = 250) {
  if (!md5) return '';
  return `${CDN}/${type}/${md5}/${size}x${size}-000000-80-0-0.jpg`;
}
export const cover = (md5, size) => img(cdn('cover', md5, size));
export const picture = (md5, size) => img(cdn('artist', md5, size));
export const userPicture = (md5, size) => img(cdn('user', md5, size));
export const playlistPicture = (p, size) => img(cdn(p.pictureType || 'playlist', p.md5, size));

// ---------- Porte 2 : API Deezer ----------
let jsonpSeq = 0;
function jsonp(url, timeout = 8000) {
  return new Promise((resolve, reject) => {
    const name = `__dzjsonp${Date.now().toString(36)}${jsonpSeq++}`;
    const s = document.createElement('script');
    const done = (err, data) => {
      clearTimeout(timer); delete window[name]; s.remove();
      err ? reject(err) : resolve(data);
    };
    const timer = setTimeout(() => done(new Error('JSONP : délai dépassé')), timeout);
    window[name] = (data) => done(null, data);
    s.src = `${url}${url.includes('?') ? '&' : '?'}output=jsonp&callback=${name}`;
    s.onerror = () => done(new Error('JSONP : échec du chargement'));
    document.head.appendChild(s);
  });
}
/** Lecture de https://api.deezer.com/<path> (ex. 'search?q=aya', 'artist/27/top'). */
export async function api(path) {
  path = String(path).replace(/^\/+/, '');
  let data;
  if (MODE === 'kit') {
    const r = await fetch(`/socle/api/${path}`);
    if (!r.ok) throw new Error(`api ${path} : ${r.status}`);
    data = await r.json();
  } else {
    // api.deezer.com n'envoie pas d'en-tête CORS : JSONP (balise <script src>, aucun script en ligne)
    data = await jsonp(`https://api.deezer.com/${path}`);
  }
  if (data && data.error) throw new Error(`api ${path} : ${data.error.message || data.error.type}`);
  return data;
}

// ---------- JSON préparés (outils/construire-donnees.py) ----------
const cache = new Map();
function load(name) {
  if (!cache.has(name)) {
    cache.set(name, fetch(new URL(name + '.json', DATA_BASE)).then((r) => {
      if (!r.ok) throw new Error(`data/${name}.json : ${r.status}`);
      return r.json();
    }));
  }
  return cache.get(name);
}

// ---------- Mise en forme des réponses brutes de l'API (même forme que les JSON préparés) ----------
const md5Of = (url) => { try { return url.split('/images/')[1].split('/')[1]; } catch { return ''; } };
export function mapTrack(t) {
  if (!t || t.type !== 'track') return null;
  const al = t.album || {};
  return {
    id: t.id, title: t.title || t.title_short, version: t.title_version || '', duration: t.duration || 0,
    explicit: !!t.explicit_lyrics, rank: t.rank || 0, preview: t.preview || '',
    artist: { id: t.artist.id, name: t.artist.name },
    contributors: (t.contributors || []).map((c) => c.name).slice(0, 3),
    album: { id: al.id, title: al.title || '', md5: al.md5_image || t.md5_image || '' },
    added: t.time_add,
  };
}
const mapArtist = (a) => ({ id: a.id, name: a.name, fans: a.nb_fan || 0, md5: md5Of(a.picture_medium || '') });
const mapPlaylist = (p) => ({
  id: p.id, title: p.title, tracks: p.nb_tracks || 0, fans: p.fans || 0,
  md5: p.md5_image || md5Of(p.picture_medium || ''), pictureType: p.picture_type || 'playlist',
  user: (p.creator || p.user || {}).name || '',
});
const mapAlbum = (a) => ({
  id: a.id, title: a.title, md5: a.md5_image || md5Of(a.cover_medium || ''), artist: (a.artist || {}).name || '',
  release: a.release_date || '', explicit: !!a.explicit_lyrics, type: a.record_type || 'album',
});

// ---------- Lecture des collections ----------
export async function getHome() {
  const [home, artists, playlists] = await Promise.all([load('home'), load('artists'), load('playlists')]);
  return {
    favoriteArtists: home.favoriteArtists.map((id) => artists[id]).filter(Boolean),
    mixes: home.mixes,
    forYou: home.forYou.map((c, i) => ({ ...c, index: i, artists: c.artists.map((id) => artists[id]).filter(Boolean) })),
    moods: home.moods,
    playlistsForYou: home.playlistsForYou.map((id) => playlists[id]).filter(Boolean),
    chart: home.chart,
  };
}

const live = { artists: new Map(), playlists: new Map() };

export async function getPlaylist(id) {
  if (String(id) === 'favorites') return (await getLibrary()).favoritesPlaylist;
  const playlists = await load('playlists');
  const local = playlists[id] || Object.values(playlists).find((p) => p.key === id);
  if (local) return local;
  if (!/^\d+$/.test(String(id))) return null;
  if (!live.playlists.has(id)) {
    live.playlists.set(id, (async () => {
      try {
        const [p, tr] = await Promise.all([api(`playlist/${id}`), api(`playlist/${id}/tracks?limit=100`)]);
        return {
          ...mapPlaylist(p), description: p.description || '', duration: p.duration || 0, modDate: p.mod_date || '',
          creatorId: (p.creator || {}).id, creatorMd5: '', list: (tr.data || []).map(mapTrack).filter(Boolean),
        };
      } catch (e) { console.warn('[data] playlist', id, e.message); return null; }
    })());
  }
  return live.playlists.get(id);
}

export async function getArtist(id) {
  const artists = await load('artists');
  const local = artists[id] || Object.values(artists).find((a) => a.key === id);
  if (local) return local;
  if (!/^\d+$/.test(String(id))) return null;
  if (!live.artists.has(id)) {
    live.artists.set(id, (async () => {
      try {
        const [a, top, related, pls, albums] = await Promise.all([
          api(`artist/${id}`), api(`artist/${id}/top?limit=20`), api(`artist/${id}/related?limit=12`),
          api(`artist/${id}/playlists?limit=6`), api(`artist/${id}/albums?limit=24`),
        ]);
        return {
          ...mapArtist(a), albumsCount: a.nb_album || 0,
          top: (top.data || []).map(mapTrack).filter(Boolean),
          related: (related.data || []).map(mapArtist),
          playlists: (pls.data || []).map(mapPlaylist),
          albums: (albums.data || []).map(mapAlbum),
        };
      } catch (e) { console.warn('[data] artiste', id, e.message); return null; }
    })());
  }
  return live.artists.get(id);
}

export async function getLibrary() {
  const [lib, playlists, artists] = await Promise.all([load('library'), load('playlists'), load('artists')]);
  const favoritesPlaylist = {
    id: 'favorites', title: 'Coups de cœur', user: lib.user.name, list: lib.favorites.list,
    tracks: lib.favorites.list.length, modDate: lib.favorites.updated, isFavorites: true,
  };
  const generic = {
    history: { id: 'history', title: "Historique d'écoute", user: lib.user.name, generic: 'clock' },
    mp3: { id: 'mp3', title: 'Mes MP3', user: lib.user.name, generic: 'note' },
    toptracks: { id: 'toptracks', title: 'Top titres', user: lib.user.name, generic: 'top' },
    favorites: { ...favoritesPlaylist, generic: 'heart' },
  };
  return {
    user: lib.user,
    favoritesPlaylist,
    playlists: lib.playlists.map((p) => generic[p] || playlists[p]).filter(Boolean),
    sidebarPlaylists: lib.sidebarPlaylists.map((id) => playlists[id]).filter(Boolean),
    albums: lib.albums,
    artists: lib.artists.map((id) => artists[id]).filter(Boolean),
    queue: lib.queue,
  };
}

export async function getExplorer() {
  const playlists = await load('playlists');
  return { discovery: Object.values(playlists).find((p) => p.key === 'rapstars') };
}

// ---------- Recherche ----------
const norm = (s) => (s || '').toString().normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

let indexPromise = null;
function buildIndex() {
  if (!indexPromise) {
    indexPromise = Promise.all([load('artists'), load('playlists'), load('home'), load('library'), load('search')]).then(([artists, playlists, home, lib, presets]) => {
      const tracks = new Map();
      const albums = new Map();
      const addTrack = (t) => { if (t && !tracks.has(t.id)) tracks.set(t.id, t); };
      const addAlbum = (a, artistName) => { if (a && a.id && !albums.has(a.id)) albums.set(a.id, { ...a, artist: a.artist || artistName }); };
      for (const a of Object.values(artists)) { a.top.forEach(addTrack); a.albums.forEach((al) => addAlbum(al, a.name)); }
      for (const p of Object.values(playlists)) p.list.forEach(addTrack);
      home.mixes.forEach(addTrack); home.chart.forEach(addTrack); lib.queue.forEach(addTrack);
      for (const pr of Object.values(presets)) { pr.tracks.forEach(addTrack); pr.albums.forEach((al) => addAlbum(al)); }
      for (const t of tracks.values()) addAlbum({ id: t.album.id, title: t.album.title, md5: t.album.md5 }, t.artist.name);
      const plist = new Map(Object.values(playlists).map((p) => [p.id, p]));
      for (const pr of Object.values(presets)) pr.playlists.forEach((p) => { if (!plist.has(p.id)) plist.set(p.id, p); });
      return { artists, presets, tracks: [...tracks.values()], albums: [...albums.values()], playlists: [...plist.values()] };
    });
  }
  return indexPromise;
}

function score(text, q) {
  const t = norm(text);
  if (!t || !q) return 0;
  if (t === q) return 100;
  if (t.startsWith(q)) return 80;
  if (t.split(' ').some((w) => w.startsWith(q))) return 60;
  if (t.includes(q)) return 40;
  const words = q.split(' ');
  if (words.length > 1 && words.every((w) => t.includes(w))) return 30;
  return 0;
}

async function searchLocal(query) {
  const q = norm(query);
  const idx = await buildIndex();
  const artists = Object.values(idx.artists)
    .map((a) => ({ a, s: score(a.name, q) })).filter((x) => x.s).sort((x, y) => y.s - x.s || y.a.fans - x.a.fans).map((x) => x.a);
  const tracks = idx.tracks
    .map((t) => ({ t, s: Math.max(score(t.title, q), score(t.artist.name, q) * 0.9, score(t.album.title, q) * 0.5) }))
    .filter((x) => x.s).sort((x, y) => y.s - x.s || y.t.rank - x.t.rank).map((x) => x.t);
  const albums = idx.albums
    .map((al) => ({ al, s: Math.max(score(al.title, q), score(al.artist, q) * 0.8) })).filter((x) => x.s)
    .sort((x, y) => y.s - x.s).map((x) => x.al);
  const playlists = idx.playlists
    .map((p) => ({ p, s: score(p.title, q) })).filter((x) => x.s).sort((x, y) => y.s - x.s || y.p.fans - x.p.fans).map((x) => x.p);

  // Requête préparée (ex. « aya nakamura ») : ordre de l'API, comme sur la capture.
  const presetKey = Object.keys(idx.presets).find((k) => norm(k) === q || (q.length >= 3 && norm(k).startsWith(q)));
  if (presetKey) {
    const pr = idx.presets[presetKey];
    const best = { artist: idx.artists[pr.best.artist], album: pr.best.album };
    const ids = new Set(pr.tracks.map((t) => t.id));
    return {
      query, best,
      tracks: [...pr.tracks, ...tracks.filter((t) => !ids.has(t.id))],
      artists: artists.length ? artists : [best.artist],
      albums: pr.albums.length ? pr.albums : albums,
      playlists: pr.playlists.length ? pr.playlists : playlists,
    };
  }
  let best = null;
  if (artists.length && score(artists[0].name, q) >= 60) {
    const a = artists[0];
    best = { artist: a, album: a.albums[0] ? { ...a.albums[0], artist: a.name } : null };
  }
  return { query, best, tracks, artists, albums, playlists };
}

async function searchLive(query) {
  const q = encodeURIComponent(query);
  const [tr, ar, al, pl] = await Promise.all([
    api(`search?q=${q}&limit=25`), api(`search/artist?q=${q}&limit=12`),
    api(`search/album?q=${q}&limit=12`), api(`search/playlist?q=${q}&limit=12`),
  ]);
  const artists = (ar.data || []).map(mapArtist);
  const albums = (al.data || []).map(mapAlbum);
  let best = null;
  if (artists.length && score(artists[0].name, norm(query)) >= 60) {
    const full = await getArtist(artists[0].id);
    const a = full || { ...artists[0], top: [], albums: [] };
    const alb = albums.find((x) => norm(x.artist) === norm(a.name)) || (a.albums && a.albums[0]);
    best = { artist: a, album: alb ? { ...alb, artist: alb.artist || a.name } : null };
  }
  return { query, best, tracks: (tr.data || []).map(mapTrack).filter(Boolean), artists, albums, playlists: (pl.data || []).map(mapPlaylist) };
}

/** Résultats pendant la frappe. En mode kit : API en direct, repli sur les JSON préparés. */
export async function search(query) {
  if (!norm(query)) return { query, best: null, tracks: [], artists: [], albums: [], playlists: [] };
  if (MODE === 'kit') {
    try { return await searchLive(query); } catch (e) { console.warn('[data] recherche en direct indisponible', e.message); }
  }
  return searchLocal(query);
}

// ---------- Extraits de 30 s ----------
// Les liens `preview` portent une signature qui expire (~15 min) : avant de jouer, on vérifie
// l'échéance et on redemande le titre par api('track/<id>') si besoin.
const previewCache = new Map();
const previewExpiry = (url) => { const m = /exp=(\d+)/.exec(url || ''); return m ? Number(m[1]) * 1000 : Infinity; };

export async function freshPreview(track, force = false) {
  const url = previewCache.get(track.id) || track.preview;
  if (!force && url && previewExpiry(url) - Date.now() > 60_000) return url;
  try {
    const t = await api(`track/${track.id}`);
    if (t && t.preview) { previewCache.set(track.id, t.preview); return t.preview; }
  } catch (e) {
    console.warn('[data] extrait non renouvelé', track.id, e.message);
  }
  // API refusée (quota partagé au pitch) : l'extrait gardé sur le disque par le lot carte, s'il existe.
  if (MODE === 'kit' && /^\d+$/.test(String(track.id))) {
    try {
      const r = await fetch(`/map/api/preview/${track.id}`, { signal: AbortSignal.timeout(3000) });
      const p = r.ok ? (await r.json()).preview : '';
      if (p && previewExpiry(p) - Date.now() > 60_000) { previewCache.set(track.id, p); return p; }
    } catch { /* pas d'extrait gardé */ }
  }
  return url;
}
