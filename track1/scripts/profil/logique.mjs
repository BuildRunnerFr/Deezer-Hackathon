// Logique pure du remplissage du compte de démo (ticket #25) : lecture du fichier de Titouan, requêtes de recherche,
// choix du bon résultat, listes à liker, à suivre et à mettre en playlist. Aucun accès réseau ni disque ici : c'est ce que
// teste tests/profil.test.mjs. Le script qui parle à Deezer est remplir.mjs.

/** Texte comparable : sans accents, minuscules, « & » devenu « and », « $ » devenu « s », ponctuation retirée. */
export function normaliser(texte) {
  return String(texte ?? '')
    .normalize('NFKD').replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/&/g, ' and ').replace(/\$/g, 's')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim().replace(/\s+/g, ' ');
}

/** Clé d'un titre (artiste + titre normalisés), pour dédoublonner et pour exclure les signaux négatifs. */
export const cle = (artist, title) => `${normaliser(artist)}|${normaliser(title)}`;

/** Titre sans parenthèses ni crochets, sans préfixe du type « Θ. », sans mots masqués par des astérisques. */
export function titrePropre(title) {
  return String(title ?? '')
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .replace(/^\s*[^\p{Script=Latin}\p{N}\s]{1,3}\.\s+/u, '') // « Θ. Macarena » → « Macarena »
    .replace(/\S*\*+\S*/g, ' ')
    .replace(/"/g, ' ')
    .trim().replace(/\s+/g, ' ');
}

// Base d'un titre pour la comparaison : sans parenthèses, sans « feat. … », sans suffixe « - … ».
function base(title) {
  const t = String(title ?? '').replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/\s(feat|ft)\.?\s.*$/i, ' ').replace(/\s-\s.*$/, ' ');
  return normaliser(titrePropre(t) || t);
}

/**
 * Lit le fichier deezer_seed_dataset.json (déjà parsé) et renvoie ce que le script doit faire.
 * Les titres positifs qui figurent aussi dans negative_signals sont retirés (liste `exclus`) : ils ne seront jamais likés.
 */
export function lireProfil(data) {
  if (!data || typeof data !== 'object') throw new Error('profil illisible : objet attendu');
  const groupes = data.positive_tracks;
  if (!groupes || typeof groupes !== 'object' || Array.isArray(groupes)) throw new Error('profil illisible : positive_tracks manquant');
  const valide = (t) => t && typeof t.artist === 'string' && t.artist.trim() && typeof t.title === 'string' && t.title.trim();

  const negs = data.negative_signals?.tracks;
  if (!Array.isArray(negs)) throw new Error('profil illisible : negative_signals.tracks manquant');
  const negatifs = [];
  const clesNegatives = new Set();
  for (const t of negs) {
    if (!valide(t)) throw new Error(`signal négatif illisible : ${JSON.stringify(t)}`);
    const k = cle(t.artist, t.title);
    if (clesNegatives.has(k)) continue;
    clesNegatives.add(k);
    negatifs.push({ cle: k, artist: t.artist.trim(), title: t.title.trim(), genre: t.genre || '' });
  }

  const positifs = [];
  const exclus = [];
  const vus = new Map();
  for (const [genre, liste] of Object.entries(groupes)) {
    if (!Array.isArray(liste)) throw new Error(`profil illisible : positive_tracks.${genre} n'est pas une liste`);
    for (const t of liste) {
      if (!valide(t)) throw new Error(`titre illisible dans ${genre} : ${JSON.stringify(t)}`);
      const k = cle(t.artist, t.title);
      if (clesNegatives.has(k)) { exclus.push({ artist: t.artist, title: t.title, genre }); continue; }
      const deja = vus.get(k);
      if (deja) { deja.follow ||= t.follow_artist === true; continue; }
      const p = { cle: k, artist: t.artist.trim(), title: t.title.trim(), genre, follow: t.follow_artist === true };
      vus.set(k, p);
      positifs.push(p);
    }
  }

  const playlists = (data.contextual_playlists || []).map((p) => ({
    nom: String(p.playlist_name),
    description: String(p.description || ''),
    cible: Number(p.target_track_count) || 25,
    genres: Array.isArray(p.source_genres) ? p.source_genres : [],
    vedettes: Array.isArray(p.featured_artists) ? p.featured_artists : [],
  }));
  const playlistNegative = String(data.negative_signals.playlist_name || 'AI_NEGATIVE_EXCLUDE');
  const g = data.implementation_guidelines?.anti_ban_and_rate_limiting || {};
  const [min, max] = Array.isArray(g.delay_between_requests_sec) ? g.delay_between_requests_sec : [1.5, 3];
  const rythme = { delaiMinMs: min * 1000, delaiMaxMs: max * 1000, lot: g.batch_size || 60, pauseMs: (g.pause_between_batches_sec || 120) * 1000 };
  return { positifs, negatifs, exclus, playlists, playlistNegative, rythme };
}

/** Délai avant la prochaine requête, tiré entre les bornes du fichier. `hasard` renvoie un nombre dans [0, 1). */
export const delai = (rythme, hasard = Math.random) => Math.round(rythme.delaiMinMs + hasard() * (rythme.delaiMaxMs - rythme.delaiMinMs));

/** Vrai quand la n-ième écriture (comptée à partir de 1) clôt un lot : on fait alors la grande pause. */
export const finDeLot = (n, rythme) => n > 0 && n % rythme.lot === 0;

/** Requêtes de recherche à essayer dans l'ordre : stricte, stricte sur le titre nettoyé, puis libre. */
export function requetes(artist, title) {
  const a = String(artist).replace(/"/g, ' ').trim();
  const t = String(title).replace(/"/g, ' ').trim();
  const propre = titrePropre(title);
  const liste = [`artist:"${a}" track:"${t}"`];
  if (propre && propre !== t) liste.push(`artist:"${a}" track:"${propre}"`);
  liste.push(`${a} ${t}`); // libre avec le titre entier : « F**kin' Problems » ne sort qu'ainsi
  if (propre && propre !== t) liste.push(`${a} ${propre}`);
  liste.push(`track:"${t}"`); // titre seul, en dernier : morceau publié sous un autre artiste (« Tubarão Te Amo »)
  return [...new Set(liste)];
}

/** URL de recherche de l'API publique (sans jeton). */
export const urlRecherche = (q, limite = 25) => `https://api.deezer.com/search?${new URLSearchParams({ q, limit: String(limite) })}`;

const VERSIONS = ['live', 'remix', 'instrumental', 'karaoke', 'acoustic', 'acapella', 'cover', 'sped up', 'slowed', 'reverb', 'tribute', 'medley', 'demo'];

/** Note d'un résultat de recherche face au titre voulu : artiste (0 à 2), titre (0 à 3), version non voulue (0 ou 1). */
export function noter(candidat, voulu) {
  const artisteC = normaliser(candidat?.artist?.name);
  const artisteV = normaliser(voulu.artist);
  const contient = (x, y) => x && y && ` ${x} `.includes(` ${y} `);
  const artiste = artisteC === artisteV ? 2 : contient(artisteC, artisteV) || contient(artisteV, artisteC) ? 1 : 0;

  const tv = normaliser(voulu.title);
  const exact = [candidat?.title, candidat?.title_short].some((x) => normaliser(x) === tv);
  const bc = base(candidat?.title_short || candidat?.title), bv = base(voulu.title);
  const titre = exact ? 3 : bc && bc === bv ? 2 : bc.length >= 3 && bv.length >= 3 && (contient(bc, bv) || contient(bv, bc)) ? 1 : 0;

  // Titre et version seulement : l'album « LONG.LIVE.A$AP » ne fait pas d'un titre studio un live.
  const complet = normaliser(`${candidat?.title || ''} ${candidat?.title_version || ''}`);
  const version = VERSIONS.some((m) => contient(complet, m) && !contient(tv, m)) ? 1 : 0;
  return { artiste, titre, version };
}

/** Statut d'une note : « trouve », « douteux » ou « introuvable ». */
export function statut({ artiste, titre, version }) {
  if (artiste >= 1 && titre >= 2 && !version) return 'trouve';
  if ((artiste >= 1 && titre >= 1) || (artiste === 0 && titre >= 2)) return 'douteux';
  return 'introuvable';
}

/** Meilleur résultat d'une liste renvoyée par /search, avec sa note et son statut (null si la liste est vide). */
export function choisir(resultats, voulu) {
  let meilleur = null;
  for (const [i, c] of (resultats || []).entries()) {
    if (!c || c.type && c.type !== 'track' || !c.id) continue;
    const note = noter(c, voulu);
    // Le statut passe avant tout : un bon titre chez un autre artiste (douteux) bat un autre titre du bon artiste (introuvable).
    const score = { trouve: 200, douteux: 100, introuvable: 0 }[statut(note)] + note.artiste * 10 + note.titre * 3 - note.version * 5;
    const rang = Number(c.rank) || 0;
    if (!meilleur || score > meilleur.score || (score === meilleur.score && rang > meilleur.rang)) meilleur = { c, note, score, rang, i };
  }
  if (!meilleur) return null;
  const { c, note } = meilleur;
  return {
    statut: statut(note), note,
    id: c.id, titre: c.title, artiste: c.artist?.name || '', artisteId: c.artist?.id || null, album: c.album?.title || '',
  };
}

// Un douteux n'est retenu (option --avec-douteux) que si le titre correspond en entier dans sa version d'origine : c'est
// le cas d'un morceau publié sous l'artiste invité (« Ric Flair Drip » chez Offset), pas d'un titre voisin (« Same Problems? »).
/**
 * Un titre publié sous un autre artiste principal (« After The Storm » chez Kali Uchis) est confirmé quand l'artiste voulu
 * figure parmi ses contributeurs (GET /track/{id}) : il passe alors en « trouve », et c'est cet artiste-là qu'on suivra.
 */
export function confirmerParContributeurs(resultat, contributeurs, voulu) {
  if (!resultat || resultat.note.artiste > 0) return resultat;
  const c = (contributeurs || []).find((x) => normaliser(x?.name) === normaliser(voulu.artist));
  if (!c) return resultat;
  const note = { ...resultat.note, artiste: 1 };
  return { ...resultat, note, statut: statut(note), artisteId: c.id || null, parContributeur: c.name };
}

const accepte = (r, avecDouteux) => r && r.id && (r.statut === 'trouve' || (avecDouteux && r.statut === 'douteux' && r.note?.titre >= 2 && !r.note?.version));

/**
 * Identifiants des titres à liker : positifs retrouvés, sans doublon, et jamais un titre qui sort aussi d'un signal négatif.
 * `resolus` associe une clé (voir `cle`) au résultat de `choisir`.
 */
export function aLiker(profil, resolus, avecDouteux = false) {
  const interdits = new Set(profil.negatifs.map((n) => resolus[n.cle]?.id).filter(Boolean));
  const ids = [];
  for (const p of profil.positifs) {
    const r = resolus[p.cle];
    if (accepte(r, avecDouteux) && !interdits.has(r.id) && !ids.includes(r.id)) ids.push(r.id);
  }
  return ids;
}

/** Identifiants des artistes à suivre : marqués follow_artist, retrouvés, et dont le nom correspond bien. */
export function aSuivre(profil, resolus, avecDouteux = false) {
  const ids = [];
  for (const p of profil.positifs) {
    const r = resolus[p.cle];
    if (p.follow && accepte(r, avecDouteux) && r.note.artiste >= 1 && r.artisteId && !ids.includes(r.artisteId)) ids.push(r.artisteId);
  }
  return ids;
}

/** Titres de la playlist négative : les signaux négatifs retrouvés (trouvés ou douteux), sans doublon. */
export function titresNegatifs(profil, resolus) {
  const ids = [];
  for (const n of profil.negatifs) {
    const r = resolus[n.cle];
    if (accepte(r, true) && !ids.includes(r.id)) ids.push(r.id);
  }
  return ids;
}

/**
 * Titres d'une playlist de contexte, pris parmi les titres likés de ses genres : d'abord les artistes vedettes (un titre
 * chacun, à tour de rôle), puis les autres genres à tour de rôle, jusqu'à la taille voulue. Déterministe.
 */
export function choisirPlaylist(def, profil, resolus, likes) {
  const permis = new Set(likes);
  const parGenre = new Map(def.genres.map((g) => [g, []]));
  for (const p of profil.positifs) {
    const r = resolus[p.cle];
    if (parGenre.has(p.genre) && r && permis.has(r.id)) parGenre.get(p.genre).push({ p, id: r.id });
  }
  const choisis = [];
  const prendre = (id) => { if (choisis.length < def.cible && !choisis.includes(id)) choisis.push(id); };
  const vedettes = def.vedettes.map((v) => [...parGenre.values()].flat().filter((x) => normaliser(x.p.artist) === normaliser(v)));
  for (let tour = 0; choisis.length < def.cible && vedettes.some((l) => l.length > tour); tour++) {
    for (const l of vedettes) if (l[tour]) prendre(l[tour].id);
    if (tour >= 1) break; // deux titres par vedette au plus, le reste vient des genres
  }
  const files = [...parGenre.values()];
  for (let i = 0; choisis.length < def.cible && files.some((f) => f.length > i); i++) {
    for (const f of files) if (f[i]) prendre(f[i].id);
  }
  return choisis;
}
