// Lot voix (ticket #15) : les playlists par thème tirées de l'index du dataset (src/voice/themes.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile, readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createThemes} from '../src/voice/themes.ts';

const TRACKS: [string, string][] = [
  ['One Summer Day', 'Joe Hisaishi'], ['A Town with an Ocean View', 'Joe Hisaishi'], ['Merry-Go-Round of Life (From "Howl")', 'Joe Hisaishi'], ['Always with Me', 'Yumi Kimura'],
  ['The Legend of Ashitaka', 'Joe Hisaishi'], ['Introuvable', 'Personne'], ['Libérée, Délivrée', 'Anaïs Delva'], ['Prince Ali', 'Richard Darbois'], ['Je Voudrais un Bonhomme de Neige', 'Anaïs Delva'],
  ['Comme un homme', 'Patrick Fiori'], ['Le bleu lumière', 'Cerise Calixte'], ['Autre titre', 'Anaïs Delva'],
];
const INDEX = {playlists: 1_000_000, tracks: TRACKS, keys: {
  ghibli: [128, [[0, 48], [1, 44], [2, 41], [5, 40], [4, 38], [3, 34]]],
  disney: [3922, [[6, 1036], [10, 917], [7, 831], [8, 822], [11, 800], [9, 758]]],
  'annees 80': [1561, [[6, 5], [7, 5], [8, 5], [9, 5], [10, 5]]],
}};

async function setup() {
  const dir = await mkdtemp(join(tmpdir(), 'themes-'));
  await writeFile(join(dir, 'themes.json'), JSON.stringify(INDEX));
  const asked: string[] = [];
  const fetcher = (async (url: string) => {
    const q = decodeURIComponent(String(url).split('q=')[1]); asked.push(q);
    const hit = TRACKS.find(([title, artist]) => title !== 'Introuvable' && q.includes(artist) && q.includes(title.replace(/\s*[([].*$/, '')));
    const data = hit ? [{id: 1000 + TRACKS.indexOf(hit), title: hit[0], duration: 200, artist: {id: 7, name: hit[1]}, album: {id: 9, title: 'Album', cover_medium: 'https://e-cdns-images.dzcdn.net/x.jpg'}}] : [];
    return new Response(JSON.stringify({data}), {status: 200});
  }) as typeof fetch;
  return {dir, asked, themes: createThemes({file: join(dir, 'themes.json'), idsFile: join(dir, 'ids.json'), fetcher})};
}

test('un thème de l’index donne les titres qui reviennent dans les playlists nommées ainsi, retrouvés sur Deezer', async () => {
  const {themes, dir, asked} = await setup();
  assert.equal(themes.has('Ghibli'), false); // pas encore chargé
  await themes.ready();
  assert.ok(themes.has('Ghibli') && themes.has('années 80') && themes.has('Disneys') && !themes.has('studio Ghibli') && !themes.has('zzz'));
  const ghibli = await themes.suggest('studio Ghibli', {artists: [], likes: []}, 8);
  assert.ok(ghibli);
  // Le compte annoncé est celui de la clé « ghibli » : le libellé reprend ses mots, pas la demande entière.
  assert.equal(ghibli.title, 'Playlist Ghibli');
  assert.match(ghibli.why, /^Sur un million de playlists Deezer, 128 ont Ghibli dans leur titre/);
  // Joe Hisaishi fait plus de la moitié du thème : pas de plafond par artiste. Le titre introuvable est sauté.
  assert.deepEqual(ghibli.tracks.map(t => t.title), ['One Summer Day', 'A Town with an Ocean View', 'Merry-Go-Round of Life (From "Howl")', 'The Legend of Ashitaka', 'Always with Me']);
  assert.equal(ghibli.tracks[0].why, 'dans 48 des 128 playlists « Ghibli »');
  assert.ok(ghibli.tracks.every(t => Number.isInteger(t.id) && t.album?.cover_medium));
  // Les réponses sont gardées : la même demande ne rappelle pas Deezer.
  await themes.flushed();
  const before = asked.length;
  await themes.suggest('Ghibli', {artists: [], likes: []}, 8);
  assert.equal(asked.length, before);
  assert.ok(Object.keys(JSON.parse(await readFile(join(dir, 'ids.json'), 'utf8'))).length >= 5);
});

test('thèmes : ses artistes d’abord, deux titres au plus par artiste, et la raison le dit', async () => {
  const {themes} = await setup();
  const disney = await themes.suggest('Disney', {artists: [], likes: [{title: 'x', artist: 'Patrick Fiori'}]}, 8);
  assert.ok(disney);
  assert.equal(disney.tracks[0].artist.name, 'Patrick Fiori');
  assert.match(disney.tracks[0].why, /tu as déjà aimé 1 titre de Patrick Fiori/);
  assert.equal(disney.tracks.filter(t => t.artist.name === 'Anaïs Delva').length, 2);
  assert.match(disney.why, /3 922 ont Disney dans leur titre.*1 vient d'artistes que tu écoutes déjà/);
});

test('thèmes : hors index, sans index ou trop peu de titres retrouvés → null (la recherche Deezer prend le relais)', async () => {
  const {themes, dir} = await setup();
  assert.equal(await themes.suggest('Pokémon', {artists: [], likes: []}), null);
  const none = createThemes({file: join(dir, 'absent.json')});
  await none.ready();
  assert.equal(none.has('ghibli'), false);
  assert.equal(await none.suggest('Ghibli', {artists: [], likes: []}), null);
  const down = createThemes({file: join(dir, 'themes.json'), retryMs: 1, fetcher: (async () => new Response('{"error":{"code":4}}', {status: 200})) as typeof fetch});
  assert.match((await themes.suggest('années 80', {artists: [], likes: []}))!.why, /1 561 ont années 80 dans leur titre/);
  assert.equal(await down.suggest('Ghibli', {artists: [], likes: []}), null);
});

// Index de test plus riche : des clés « pièges » que le vrai index contient aussi.
const TRAPS = {playlists: 1_000_000, tracks: TRACKS, artists: ['daft punk', 'jul'], alias: {'dessin anime': 'dessins animes'}, keys: {
  ...INDEX.keys,
  'star wars': [170, [[0, 9], [1, 8], [2, 7], [3, 6], [4, 5]]], 'dans le': [39, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]],
  rap: [29813, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]], punk: [1607, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]],
  musique: [14605, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]], 'il te plait': [40, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]], preferes: [19, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]],
  'dessins animes': [407, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]], 'les annees': [171, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]], 'annees 90': [995, [[6, 9], [7, 8], [8, 7], [9, 6], [10, 5]]],
}};

test('thèmes : la clé couvre les mots qui comptent, sinon rien (pas de faux compte annoncé)', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'themes-'));
  await writeFile(join(dir, 'themes.json'), JSON.stringify(TRAPS));
  const themes = createThemes({file: join(dir, 'themes.json')});
  await themes.ready();
  // Un morceau qui commence ou finit par un mot outil n'est pas un thème.
  assert.equal(themes.keyFor('dans le thème Star Wars'), 'star wars');
  assert.equal(themes.keyFor('les années 90'), 'annees 90');
  // Un mot qui compte laissé de côté : null, la recherche Deezer prend le relais (pas « 29 813 parlent de rap parisien »).
  assert.equal(themes.keyFor('rap parisien'), null);
  assert.equal(themes.keyFor('Daft Punk'), null); // un nom d'artiste n'est pas le thème « punk »
  assert.equal(themes.keyFor('Jul'), null); // artiste connu sans clé exacte
  // Une décennie précise la demande sans la remplacer.
  assert.equal(themes.keyFor('Disney et années 80'), 'disney');
  assert.equal(themes.keyFor('Disney années 80'), 'disney');
  // Singulier et pluriel : un seul thème.
  assert.ok(themes.has('dessin animé') && themes.has('dessins animés') && themes.has('Disneys'));
  // has() est exact et refuse ce qui n'est pas un thème, même si l'index a la clé.
  for (const not of ['s’il te plaît', 'musique', 'mes titres préférés', 'studio Ghibli', 'rap parisien']) assert.equal(themes.has(not), false, not);
});

test('thèmes : quatre recherches Deezer à la fois au plus, arrêt dès que la playlist est pleine, cache écrit sans fichier tronqué', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'themes-'));
  const many: [string, string][] = Array.from({length: 40}, (_, i) => [`Titre ${i}`, `Artiste ${i}`]);
  await writeFile(join(dir, 'themes.json'), JSON.stringify({playlists: 1_000_000, tracks: many, keys: {gros: [900, many.map((_, i) => [i, 100 - i])]}}));
  // Une entrée écrite par le pré-remplissage avant le démarrage : elle doit survivre aux écritures du serveur.
  await writeFile(join(dir, 'ids.json'), JSON.stringify({'ailleurs|quelqu un': null}));
  let inFlight = 0, most = 0, calls = 0;
  const fetcher = (async (url: string) => {
    calls++; inFlight++; most = Math.max(most, inFlight);
    await new Promise(r => setTimeout(r, 5));
    inFlight--;
    const q = decodeURIComponent(String(url).split('q=')[1]), i = Number(q.match(/Titre (\d+)/)?.[1]);
    return Response.json({data: [{id: 500 + i, title: `Titre ${i}`, artist: {id: i, name: `Artiste ${i}`}, album: {id: 1, title: 'A'}}]});
  }) as typeof fetch;
  const themes = createThemes({file: join(dir, 'themes.json'), idsFile: join(dir, 'ids.json'), fetcher});
  const out = await themes.suggest('gros', {}, 8);
  assert.equal(out!.tracks.length, 8);
  assert.ok(most <= 4, `au plus 4 en parallèle (vu ${most})`);
  assert.ok(calls <= 8 + 3, `arrêt dès 8 titres (vu ${calls} appels)`);
  await themes.flushed();
  const saved = JSON.parse(await readFile(join(dir, 'ids.json'), 'utf8'));
  assert.ok('ailleurs|quelqu un' in saved && Object.keys(saved).length >= 9);
  assert.deepEqual((await readdir(dir)).filter(f => f.endsWith('.tmp')), []);
  // Pré-remplissage : les titres du thème sont cherchés une fois, puis servis par le cache.
  assert.deepEqual(await themes.warm('gros', 12), [12, 12]);
  const before = calls;
  assert.deepEqual(await themes.warm('gros', 12), [12, 12]);
  assert.equal(calls, before);
  assert.equal(await themes.warm('absent'), null);
});
