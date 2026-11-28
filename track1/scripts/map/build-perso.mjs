// Goûts de démo pour la galaxie personnelle (essai ?perso=) : les artistes aimés du compte de l'équipe, lus dans le
// profil local du lot profil (etat.json), sans les artistes des titres refusés (rapport.json, négatifs).
// Écrit data/map/perso.json : { source, artists: [{ id, n, w }] }. Le profil n'a pas de nombre d'écoutes ; le poids w
// en tient lieu : titres aimés (coups de cœur, sinon titres trouvés) + 2 par titre placé dans les playlists du compte
// + 1 si l'artiste est suivi.
// Données locales, jamais commitées (data/ est ignoré par git).
// Usage : node scripts/map/build-perso.mjs [dossier du profil]   (défaut : ../profil/data/profil à côté du dépôt)
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const repo = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const dir = process.argv[2] || process.env.MAP_PROFIL || join(repo, '..', 'profil', 'data', 'profil');
const out = join(repo, 'data', 'map', 'perso.json');

/** @returns {{ id: number, n: string, w: number }[]} */
export function likedArtists(etat, rapport = {}) {
  const refused = new Set((rapport.negatifs || []).map((p) => String(p.artiste || '').toLowerCase()));
  const by = new Map(), ofTrack = new Map();
  const likes = etat.likes ? new Set(Object.keys(etat.likes).map(Number)) : null;
  for (const v of Object.values(etat.recherches || {})) {
    if (!v || v.statut !== 'trouve' || !v.artisteId || refused.has(String(v.artiste || '').toLowerCase())) continue;
    const a = by.get(v.artisteId) || { id: Number(v.artisteId), n: v.artiste, w: 0 };
    if (!likes || likes.has(Number(v.id))) a.w += 1;
    by.set(v.artisteId, a);
    if (v.id) ofTrack.set(Number(v.id), a);
  }
  for (const [name, p] of Object.entries(etat.playlists || {})) {
    if (/NEGATIVE/i.test(name)) continue;
    for (const t of p?.ajoutes || []) { const a = ofTrack.get(Number(t)); if (a) a.w += 2; }
  }
  for (const id of Object.keys(etat.suivis || {})) { const a = by.get(Number(id)); if (a) a.w += 1; }
  for (const [id, a] of by) if (a.w <= 0) by.delete(id);
  return [...by.values()].sort((a, b) => b.w - a.w || a.id - b.id);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const etatPath = join(dir, 'etat.json');
  if (!existsSync(etatPath)) { console.error(`profil introuvable : ${etatPath}`); process.exit(1); }
  const etat = JSON.parse(readFileSync(etatPath, 'utf8'));
  const rp = join(dir, 'rapport.json');
  const rapport = existsSync(rp) ? JSON.parse(readFileSync(rp, 'utf8')) : {};
  const artists = likedArtists(etat, rapport);
  writeFileSync(out, JSON.stringify({ source: 'profil', artists }));
  console.log(`perso.json : ${artists.length} artistes aimés (${out})`);
}
