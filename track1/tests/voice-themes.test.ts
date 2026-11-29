// Lot voix (ticket #15) : les playlists par thème tirées de l'index du dataset (src/voice/themes.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, writeFile, readFile} from 'node:fs/promises';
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
  assert.equal(ghibli.title, 'Playlist studio Ghibli');
  assert.match(ghibli.why, /^Sur un million de playlists Deezer, 128 parlent de studio Ghibli/);
  // Joe Hisaishi fait plus de la moitié du thème : pas de plafond par artiste. Le titre introuvable est sauté.
  assert.deepEqual(ghibli.tracks.map(t => t.title), ['One Summer Day', 'A Town with an Ocean View', 'Merry-Go-Round of Life (From "Howl")', 'The Legend of Ashitaka', 'Always with Me']);
  assert.equal(ghibli.tracks[0].why, 'dans 48 des 128 playlists « ghibli »');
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
  assert.match(disney.why, /3 922 parlent de Disney.*1 vient d'artistes que tu écoutes déjà/);
});

test('thèmes : hors index, sans index ou trop peu de titres retrouvés → null (la recherche Deezer prend le relais)', async () => {
  const {themes, dir} = await setup();
  assert.equal(await themes.suggest('Pokémon', {artists: [], likes: []}), null);
  const none = createThemes({file: join(dir, 'absent.json')});
  await none.ready();
  assert.equal(none.has('ghibli'), false);
  assert.equal(await none.suggest('Ghibli', {artists: [], likes: []}), null);
  const down = createThemes({file: join(dir, 'themes.json'), retryMs: 1, fetcher: (async () => new Response('{"error":{"code":4}}', {status: 200})) as typeof fetch});
  assert.match((await themes.suggest('années 80', {artists: [], likes: []}))!.why, /1 561 parlent d'années 80/);
  assert.equal(await down.suggest('Ghibli', {artists: [], likes: []}), null);
});
