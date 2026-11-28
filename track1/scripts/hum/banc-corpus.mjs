// Banc d'essai du fredonnement, étape 1 : le corpus de 40 titres très connus, vérifiés par l'API publique Deezer.
// Usage (depuis la racine du dépôt) : node track1/scripts/hum/banc-corpus.mjs [--data <dossier data/hum>]
// Écrit <data>/banc/corpus.json et télécharge chaque extrait de 30 s dans <data>/banc/extraits/<id>.mp3.
// Les extraits sont des données Deezer : ils restent dans data/ (ignoré par git), jamais ailleurs.
import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d; };
const DATA = resolve(flag('data', process.env.HUM_DATA || resolve(here, '../../../data/hum')));
const OUT = join(DATA, 'banc');

// [genre, artiste, titre, identifiant imposé]
export const CORPUS = [
  ['funk-br', 'MC Menor JP', 'Menina de Vermelho', 3045191821],
  ['funk-br', 'MC Fioti', 'Bum Bum Tam Tam'],
  ['funk-br', 'Anitta', 'Envolver'],
  ['funk-br', 'MC Kevinho', 'Olha a Explosão'],
  ['pop-fr', 'Stromae', 'Papaoutai', 69879250],
  ['pop-fr', 'Stromae', 'Alors on danse'],
  ['pop-fr', 'Angèle', 'Balance ton quoi'],
  ['pop-fr', 'Indila', 'Dernière danse'],
  ['pop-fr', 'Zaz', 'Je veux'],
  ['pop-fr', 'Aya Nakamura', 'Djadja'],
  ['pop-fr', 'Vianney', 'Je m\'en vais'],
  ['pop-fr', 'Christine and the Queens', 'Christine'],
  ['rap-fr', 'Koba LaD', 'Daddy chocolat', 1404533132],
  ['rap-fr', 'Koba LaD', 'RR 9.1'],
  ['rap-fr', 'PNL', 'Au DD'],
  ['rap-fr', 'Ninho', 'Jefe'],
  ['rap-fr', 'Orelsan', 'La Quête'],
  ['rap-fr', 'Niska', 'Réseaux'],
  ['rap-fr', 'Tiakola', 'Meuda'],
  ['rap-fr', 'Jul', 'Tchikita'],
  ['pop-int', 'Tom Odell', 'Another Love'],
  ['pop-int', 'Ed Sheeran', 'Shape of You'],
  ['pop-int', 'Adele', 'Rolling in the Deep'],
  ['pop-int', 'The Weeknd', 'Blinding Lights'],
  ['pop-int', 'Dua Lipa', 'Levitating'],
  ['pop-int', 'Michael Jackson', 'Billie Jean'],
  ['pop-int', 'Harry Styles', 'As It Was'],
  ['pop-int', 'Luis Fonsi', 'Despacito'],
  ['pop-int', 'Billie Eilish', 'bad guy'],
  ['pop-int', 'Coldplay', 'Viva La Vida'],
  ['pop-int', 'Toto', 'Africa'],
  ['pop-int', 'Imagine Dragons', 'Believer'],
  ['classique', 'Bill Withers', 'Ain\'t No Sunshine'],
  ['classique', 'Louis Armstrong', 'What A Wonderful World'],
  ['classique', 'Édith Piaf', 'La vie en rose'],
  ['classique', 'Joe Dassin', 'Les Champs-Élysées'],
  ['classique', 'Aretha Franklin', 'Respect'],
  ['classique', 'Ben E. King', 'Stand By Me'],
  ['classique', 'The Beatles', 'Hey Jude'],
  ['classique', 'Ludwig van Beethoven', 'Für Elise'],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function get(path) {
  for (let k = 0; k < 3; k++) {
    await sleep(150);
    const data = await (await fetch(`https://api.deezer.com${path}`)).json();
    if (data?.error?.code === 4) { await sleep(1500); continue; }
    return data;
  }
  return null;
}
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\([^)]*\)|\[[^\]]*\]/g, ' ').replace(/[^a-z0-9]+/g, ' ').trim();

async function resolveTrack([genre, artist, title, id]) {
  if (id) {
    const t = await get(`/track/${id}`);
    if (!t || t.error) throw new Error(`identifiant ${id} inconnu de Deezer`);
    return { genre, trackId: t.id, title: t.title, artist: t.artist?.name, rank: t.rank, preview: t.preview };
  }
  const res = await get(`/search?limit=25&q=${encodeURIComponent(`artist:"${artist}" track:"${title}"`)}`);
  const loose = res?.data?.length ? res : await get(`/search?limit=25&q=${encodeURIComponent(`${artist} ${title}`)}`);
  const hits = (loose?.data || []).filter((t) => norm(t.title).startsWith(norm(title)) && norm(t.artist?.name).includes(norm(artist).split(' ')[0]) && t.preview);
  if (!hits.length) throw new Error(`introuvable : ${artist} — ${title}`);
  const best = hits.reduce((a, b) => (b.rank > a.rank ? b : a));
  const t = await get(`/track/${best.id}`); // vérification par l'identifiant
  return { genre, trackId: t.id, title: t.title, artist: t.artist?.name, rank: t.rank, preview: t.preview };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  mkdirSync(join(OUT, 'extraits'), { recursive: true });
  const tracks = [];
  for (const row of CORPUS) {
    try {
      const t = await resolveTrack(row);
      const mp3 = join(OUT, 'extraits', `${t.trackId}.mp3`);
      if (!existsSync(mp3)) writeFileSync(mp3, Buffer.from(await (await fetch(t.preview)).arrayBuffer()));
      delete t.preview; // URL signée et temporaire : inutile de la garder
      tracks.push(t);
      console.log(`✓ ${t.trackId}  ${t.artist} — ${t.title}  (rank ${t.rank})`);
    } catch (e) { console.log(`✗ ${row[1]} — ${row[2]} : ${e.message}`); }
  }
  writeFileSync(join(OUT, 'corpus.json'), JSON.stringify({ version: 1, tracks }, null, 2));
  console.log(`${tracks.length}/${CORPUS.length} titres → ${join(OUT, 'corpus.json')}`);
}
