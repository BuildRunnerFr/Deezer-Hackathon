// Lot voix (#15) : le conseiller « propose-moi des sons ». Tout hors ligne : une petite carte en dur et un faux `fetcher`.
// On vérifie surtout que chaque phrase chiffrée dit vrai d'après les données reçues.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdvisor, fansText, type AdvisorTastes, type Suggestion, type TasteLike} from '../src/voice/conseil.ts';
import {MOODS, fold} from '../src/voice/humeur.ts';

const node = (id: number, n: string, s: string, g: number, f: number, t: string, x: number, y: number) => ({id, n, s, g, f, t, tid: 100 + id, x, y});
const MAP = {
  genres: ['Rap', 'Latino', 'Jazz'],
  continents: [], districts: [],
  nodes: [
    node(1, 'Damso', 'Rap français', 0, 5_000_000, 'Signaler', 0, 0), // 0
    node(2, 'Ninho', 'Rap français', 0, 4_000_000, 'Lettre', 5, 0), // 1
    node(3, 'Hamza', 'Rap français', 0, 2_000_000, 'Paradise', 2, 3), // 2
    node(4, 'Petit Rappeur', 'Rap français', 0, 8_200, 'Premier son', 1, 1), // 3
    node(5, 'MC Kevin', 'Funk brésilien', 1, 1_500_000, 'Baile', 50, 50), // 4
    node(6, 'MC Lan', 'Funk brésilien', 1, 900_000, 'Rave', 52, 50), // 5
    node(7, 'MC Discret', 'Funk brésilien', 1, 12_400, 'Favela', 51, 52), // 6
    node(8, 'Miles', 'Jazz', 2, 3_000_000, 'So What', -50, 50), // 7
    node(9, 'Coltrane', 'Jazz', 2, 2_000_000, 'Naima', -52, 50), // 8
    node(10, 'Jazz Inconnu', 'Jazz', 2, 20_000, 'Nuit', -51, 52), // 9
    node(11, 'SCH', 'Rap français', 0, 3_000_000, 'Le code', 6, 1), // 10
    node(12, 'Bossa', 'Bossa Nova', 1, 500_000, 'Garota', -40, 40), // 11
    // Sans lien avec ses favoris : seulement voisins sur la galaxie.
    node(13, 'Gros Rappeur', 'Rap français', 0, 1_000_000, 'Banger', 3, 2), // 12
    node(14, 'Rappeur Discret', 'Rap français', 0, 30_000, 'Sous-sol', 4, 4), // 13
    node(15, 'Funk Star', 'Funk brésilien', 1, 700_000, 'Tamborzão', 49, 49), // 14
  ],
  links: [[0, 2], [0, 3], [1, 2], [1, 10], [4, 5], [4, 6], [7, 8], [8, 9], [7, 11]],
};
const nodeByName = new Map(MAP.nodes.map(n => [n.n, n]));

const likes = (artist: string, n: number, genre: string, from: number): TasteLike[] => Array.from({length: n}, (_, i) => ({id: from + i, title: `${artist} ${i}`, artist, genre}));
const RICH: AdvisorTastes = {
  likes: [
    ...likes('Damso', 11, 'Rap français', 1000),
    {title: 'Signaler', artist: 'Damso', genre: 'Rap français'}, // son titre phare, aimé sans identifiant : 12 titres de Damso
    ...likes('Ninho', 2, 'Rap français', 2000),
    {id: 102, title: 'Lettre', artist: 'Ninho', genre: 'Rap français'}, // le titre phare de Ninho, déjà aimé
    ...likes('MC Kevin', 4, 'Funk brésilien', 3000),
  ],
  playlists: [{title: 'Sport : baile et trap'}],
};
const likeCount = (name: string) => RICH.likes!.filter(l => l.artist === name).length;

const offline = (() => { throw new Error('hors ligne'); }) as unknown as typeof fetch;
const json = (body: unknown) => ({json: async () => body}) as unknown as Response;

const WORDS = ['zéro', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit'];

/** Les vérités communes à toute proposition. */
function checkBasics(s: Suggestion, tastes: AdvisorTastes) {
  assert.ok(s.title.length > 0 && s.title.length < 50, s.title);
  assert.ok(s.why.length > 0);
  const liked = new Set((tastes.likes || []).map(l => l.id).filter(Boolean));
  const likedKeys = new Set((tastes.likes || []).map(l => `${fold(l.artist)}|${fold(l.title)}`));
  for (const t of s.tracks) {
    assert.ok(!liked.has(t.id), `déjà aimé : ${t.title}`);
    assert.ok(!likedKeys.has(`${fold(t.artist.name)}|${fold(t.title)}`), `déjà aimé (titre) : ${t.title}`);
    assert.ok(t.why.length > 10, t.why);
  }
  const artists = s.tracks.map(t => t.artist.name);
  assert.equal(new Set(artists).size, artists.length, `artiste en double : ${artists}`);
}

/** Chaque nombre cité correspond aux données. */
function checkNumbers(s: Suggestion, counts: (name: string) => number, fans: (name: string) => number | undefined) {
  for (const t of s.tracks) {
    for (const m of t.why.matchAll(/tu as aimé (\d+) titres? de ([^,;]+?)(?: et (\d+) de ([^,;]+?))?, et Deezer/g)) {
      assert.equal(Number(m[1]), counts(m[2]), t.why);
      if (m[3]) assert.equal(Number(m[3]), counts(m[4]), t.why);
    }
    for (const m of t.why.matchAll(/dont tu as aimé (\d+) titres?/g)) assert.equal(Number(m[1]), counts(t.artist.name) || counts(t.why.match(/de ([^,]+), dont/)![1]), t.why);
    const f = t.why.match(/découverte : (environ )?(\d+) 000 fans/);
    if (f) {
      const real = fans(t.artist.name)!;
      assert.equal(Number(f[2]), Math.round(real / 1000), t.why);
      assert.ok(real < 50_000, t.why);
      assert.equal(!!f[1], real % 1000 !== 0, t.why);
    }
    const where = t.why.match(/d'où viennent (\d+) titres? que tu as aimés/);
    if (where) {
      const district = nodeByName.get(t.artist.name)!.s;
      const total = MAP.nodes.filter(n => n.s === district).reduce((sum, n) => sum + counts(n.n), 0);
      assert.equal(Number(where[1]), total, t.why);
    }
  }
  const n = s.tracks.length, k = s.tracks.filter(t => t.why.startsWith('une découverte')).length;
  assert.match(s.why, new RegExp(`je te propose ${WORDS[n]} titre`), s.why);
  if (k) assert.match(s.why, new RegExp(`dont ${k === 1 ? 'une' : WORDS[k]} découverte`), s.why);
  else assert.doesNotMatch(s.why, /découverte/);
}

test('goûts riches, sans réseau : huit titres mêlés, rationnels exacts', async () => {
  const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes: RICH});
  checkBasics(s, RICH);
  assert.equal(s.tracks.length, 8);
  checkNumbers(s, likeCount, name => nodeByName.get(name)?.f);
  // Les trois sortes : un titre d'un favori, un artiste proche, des découvertes.
  assert.ok(s.tracks.some(t => t.artist.name === 'MC Kevin' && /titre phare de MC Kevin, dont tu as aimé 4 titres/.test(t.why)));
  assert.ok(s.tracks.some(t => t.artist.name === 'Hamza' && /Deezer rapproche Hamza des deux/.test(t.why)), 'Hamza est lié à Damso et à Ninho');
  assert.ok(s.tracks.some(t => t.artist.name === 'Petit Rappeur' && /^une découverte : environ 8 000 fans sur Deezer, dans le rap français, d'où viennent 15 titres que tu as aimés/.test(t.why)));
  // Le titre phare de Damso est déjà aimé (par son titre) et celui de Ninho (par son identifiant) : aucun des deux.
  assert.ok(!s.tracks.some(t => t.id === 101 || t.id === 102));
  assert.match(s.why, /^Tu écoutes surtout du rap français et du funk brésilien ; ton artiste numéro un, c'est Damso, avec 12 titres aimés : /);
  assert.match(s.why, /dont deux découvertes\.$/);
});

test('goûts vides : une sélection par défaut honnête', async () => {
  for (const tastes of [{}, {likes: [], artists: [], genres: []}]) {
    const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes});
    checkBasics(s, tastes);
    assert.match(s.why, /^Je ne connais pas encore tes goûts/);
    assert.ok(s.tracks.length > 0);
    assert.doesNotMatch(s.tracks.map(t => t.why).join(' '), /tu as aimé|découverte/);
    // Le premier de chaque style est vraiment le plus suivi de son genre sur la carte.
    const first = s.tracks[0];
    assert.equal(first.artist.name, 'Damso');
    assert.match(first.why, /^Damso : 5 millions de fans sur Deezer, l'artiste le plus suivi du rap sur la galaxie/);
  }
});

test('envie d\'humeur : « plus calme » reste dans les styles calmes', async () => {
  const calm = MOODS.find(m => m.key === 'calme')!;
  const tastes: AdvisorTastes = {likes: [...RICH.likes!, ...likes('Miles', 2, 'Jazz', 4000)]};
  const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes, envie: 'mets-moi un truc plus calme'});
  checkBasics(s, tastes);
  assert.ok(s.tracks.length > 0);
  for (const t of s.tracks) assert.ok(calm.zones.includes(nodeByName.get(t.artist.name)!.s), `${t.artist.name} n'est pas calme`);
  assert.match(s.title, /calme/i);
  assert.match(s.why, /Pour te poser/);
  checkNumbers(s, name => tastes.likes!.filter(l => l.artist === name).length, name => nodeByName.get(name)?.f);
});

test('envie d\'activité : « pour courir » cite la playlist de sport', async () => {
  const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes: RICH, envie: 'pour courir'});
  checkBasics(s, RICH);
  const tonic = MOODS.find(m => m.key === 'tonique')!;
  for (const t of s.tracks) assert.ok(tonic.zones.includes(nodeByName.get(t.artist.name)!.s), t.artist.name);
  assert.match(s.why, /ta playlist « Sport : baile et trap »/);
});

test('réseau en panne ou quota dépassé : même résultat que hors ligne, sans exception', async () => {
  const base = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes: RICH});
  let calls = 0;
  const quota = (async () => { calls++; return json({error: {code: 4, message: 'Quota limit exceeded'}}); }) as unknown as typeof fetch;
  const garbage = (async () => ({json: async () => { throw new SyntaxError('pas du JSON'); }})) as unknown as typeof fetch;
  const rejecting = (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch;
  for (const fetcher of [quota, garbage, rejecting]) {
    const s = await createAdvisor({map: MAP, fetcher, retryMs: 0}).suggest({tastes: RICH});
    assert.deepEqual(s, base);
  }
  assert.ok(calls <= 10, `${calls} appels pour une proposition`);
});

test('pas de carte du tout : on rend ce qu\'on peut sans lever', async () => {
  const s = await createAdvisor({map: {nope: true}, fetcher: offline}).suggest({tastes: RICH});
  assert.ok(Array.isArray(s.tracks));
  assert.ok(s.why.length > 0);
});

test('le réseau ajoute de la variété : top Deezer et artistes similaires hors carte', async () => {
  const urls: string[] = [];
  const fetcher = (async (url: string) => {
    urls.push(url);
    if (url.endsWith('/artist/1/top?limit=10')) return json({data: [
      {id: 1001, title: 'Damso 1', artist: {id: 1, name: 'Damso'}}, // déjà aimé
      {id: 9001, title: 'Nouveau', duration: 180, artist: {id: 1, name: 'Damso'}, album: {id: 77, title: 'Album', cover_medium: 'https://x/250.jpg'}},
    ]});
    if (url.endsWith('/artist/1/related?limit=20')) return json({data: [{id: 3, name: 'Hamza', nb_fan: 2_000_000}, {id: 500, name: 'Zed', nb_fan: 300_000}]});
    if (url.endsWith('/artist/500/top?limit=5')) return json({data: [{id: 5001, title: 'Zed hit', artist: {id: 500, name: 'Zed'}}]});
    return json({data: []});
  }) as unknown as typeof fetch;
  const s = await createAdvisor({map: MAP, fetcher}).suggest({tastes: RICH});
  checkBasics(s, RICH);
  checkNumbers(s, likeCount, name => nodeByName.get(name)?.f);
  const damso = s.tracks.find(t => t.artist.name === 'Damso');
  assert.equal(damso?.id, 9001);
  assert.equal(damso?.album?.cover_medium, 'https://x/250.jpg');
  assert.match(damso!.why, /^un des titres les plus écoutés de Damso sur Deezer, dont tu as aimé 12 titres/);
  const zed = s.tracks.find(t => t.artist.name === 'Zed');
  assert.ok(zed, s.tracks.map(t => t.artist.name).join());
  assert.equal(zed.why, 'parce que tu as aimé 12 titres de Damso, et Deezer rapproche Zed de lui');
  assert.ok(urls.length <= 10, `${urls.length} appels`);
});

test('deux demandes de suite : la seconde propose d\'autres titres', async () => {
  const advisor = createAdvisor({map: MAP, fetcher: offline});
  const a = await advisor.suggest({tastes: RICH, count: 3});
  const b = await advisor.suggest({tastes: RICH, count: 3});
  assert.equal(a.tracks.length, 3);
  assert.notDeepEqual(a.tracks.map(t => t.id), b.tracks.map(t => t.id));
});

test('« découvrir » donne plus de découvertes, et count est respecté', async () => {
  const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes: RICH, envie: 'je veux découvrir des nouveaux sons'});
  checkBasics(s, RICH);
  checkNumbers(s, likeCount, name => nodeByName.get(name)?.f);
  assert.ok(s.tracks.filter(t => t.why.startsWith('une découverte')).length >= 3);
  assert.match(s.title, /^Découvertes/);
  const few = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes: RICH, count: 2});
  assert.equal(few.tracks.length, 2);
});

test('seulement des artistes déclarés : aucun « tu as aimé » inventé', async () => {
  const tastes: AdvisorTastes = {artists: ['Damso', 'MC Kevin'], genres: ['Rap français', 'Funk brésilien']};
  const s = await createAdvisor({map: MAP, fetcher: offline}).suggest({tastes});
  checkBasics(s, tastes);
  const all = [s.why, ...s.tracks.map(t => t.why)].join(' ');
  assert.doesNotMatch(all, /tu as aimé|numéro un|d'où viennent/);
  assert.match(all, /Damso fait partie de tes artistes/);
  assert.match(s.why, /^Tu dis aimer du rap français et du funk brésilien/);
});

test('fansText : exact sous 1 000, au millier ou au dixième de million près', () => {
  assert.equal(fansText(850), '850 fans');
  assert.equal(fansText(8000), '8 000 fans');
  assert.equal(fansText(18_998), 'environ 19 000 fans');
  assert.equal(fansText(1_000_000), '1 million de fans');
  assert.equal(fansText(9_381_281), 'environ 9,4 millions de fans');
});

test('thème : « avec les Disney » donne une playlist par la recherche Deezer, avec une raison honnête', async () => {
  const {themeOf, themed} = await import('../src/voice/conseil.ts');
  assert.equal(themeOf('avec les Disney'), 'Disney'); assert.equal(themeOf('années 80'), 'années 80'); assert.equal(themeOf('du Stromae'), 'Stromae');
  for (const not of ['', null, 'des découvertes', 'du récent', 'pour courir', 'plus calme', 'dans mon style', 'des sons']) assert.equal(themeOf(not as any), '', String(not));
  const rows = Array.from({length: 12}, (_, i) => ({id: 100 + i, title: `Chanson ${i}`, title_short: `Chanson ${i}`, rank: 1000 - i, duration: 180, artist: {id: i < 6 ? 1 : 10 + i, name: i < 6 ? 'Disney' : `Artiste ${i}`}, album: {id: 5, title: 'Album', cover_medium: 'https://cdn-images.dzcdn.net/images/cover/x/250x250.jpg'}}));
  const fetcher = (async (url: string) => { assert.match(String(url), /api\.deezer\.com\/search\?limit=50&q=Disney/); return Response.json({data: rows}); }) as unknown as typeof fetch;
  const out = (await themed('Disney', {likes: [{title: 'x', artist: 'Artiste 7'}]}, 8, fetcher))!;
  assert.equal(out.title, 'Playlist Disney'); assert.equal(out.tracks.length, 8);
  assert.equal(out.tracks.filter(t => t.artist.name === 'Disney').length, 2); // deux titres au plus par artiste
  assert.match(out.why, /^Tu m'as demandé Disney : voici 8 titres trouvés sur Deezer pour ce thème\. 1 vient d'artistes que tu as déjà aimés\.$/);
  assert.match(out.tracks.find(t => t.artist.name === 'Artiste 7')!.why, /tu as déjà aimé 1 titre de Artiste 7/);
  // La recherche est tolérante : quand assez de titres portent vraiment le mot du thème, les voisins de consonance sortent.
  const fuzzy = [
    ...Array.from({length: 5}, (_, i) => ({id: 300 + i, title: `Thème ${i}`, title_short: `Thème ${i}`, rank: 100 - i, artist: {id: 30 + i, name: `Compositeur ${i}`}, album: {id: 7, title: 'Pixar Greatest'}})),
    ...Array.from({length: 5}, (_, i) => ({id: 400 + i, title: `Tube ${i}`, title_short: `Tube ${i}`, rank: 9000 - i, artist: {id: 40 + i, name: `Pilar ${i}`}, album: {id: 8, title: 'Picardía'}})),
  ];
  const pixar = (await themed('Pixar', {}, 8, (async () => Response.json({data: fuzzy})) as unknown as typeof fetch))!;
  assert.deepEqual(pixar.tracks.map(t => t.album?.title), Array(5).fill('Pixar Greatest'));
  // … et s'ils sont trop peu, on garde tout plutôt que rien.
  assert.equal((await themed('Pixar', {}, 8, (async () => Response.json({data: fuzzy.slice(3)})) as unknown as typeof fetch))!.tracks.length, 7);
  // Quota, panne ou thème inconnu : null, l'appelant propose selon les goûts.
  assert.equal(await themed('Disney', {}, 8, (async () => Response.json({error: {code: 4}})) as unknown as typeof fetch), null);
  assert.equal(await themed('Disney', {}, 8, (async () => { throw new Error('réseau'); }) as unknown as typeof fetch), null);
});

test('le thème d’une demande dite en clair se lit sans le modèle', async () => {
  const {themeRequest} = await import('../src/voice/conseil.ts');
  const cases: [string, string][] = [
    ['Fais-moi une playlist Ghibli.', 'Ghibli'], ['je veux une playlist studio Ghibli', 'studio Ghibli'], ['Fais-moi une playlist avec les Disney.', 'Disney'],
    ['une playlist spéciale Star Wars s’il te plaît', 'Star Wars'], ['Mets-moi du Disney', 'Disney'], ['je veux les musiques de Naruto', 'Naruto'],
    ['Une playlist dans l’univers de Harry Potter', 'Harry Potter'], ['une playlist années 80', 'années 80'],
  ];
  for (const [said, theme] of cases) assert.equal(themeRequest(said), theme, said);
  // Trajet, humeur, moment, phrase longue ou sans thème : au modèle de décider.
  for (const said of ['', 'Fais-moi une playlist', 'Je pars de Paris et je finis en samba, fais-moi une playlist', 'une playlist qui va vers le jazz', 'une playlist pour courir',
    'une playlist calme', 'une playlist de Paris à São Paulo', 'c’est qui ?', 'Fais-moi une playlist uniquement Disney avec les Disney les plus anciens du monde entier']) assert.equal(themeRequest(said), '', said);
});

test('thème dit à l’oral : hésitations, tutoiement, « balance », « t’as pas », fautes de transcription', async () => {
  const {themeRequest, themeOf} = await import('../src/voice/conseil.ts');
  const cases: [string, string][] = [
    ['Euh, fais-moi une playlist Ghibli s\'te plaît', 'Ghibli'], ['Fais-moi une playlist euh… Ghibli', 'Ghibli'], ['Fais-moi une playlist Ghibli tu vois', 'Ghibli'],
    ['Genre, une playlist Disney, tu vois ?', 'Disney'], ['Balance du Disney', 'Disney'], ['Balance-moi du Disney stp', 'Disney'], ['Mets du Disney, merci', 'Disney'],
    ['T\'as pas une playlist Harry Potter ?', 'Harry Potter'], ['t\'as pas des musiques de Star Wars', 'Star Wars'], ['Une playliste Ghibli', 'Ghibli'], ['une play list Disney', 'Disney'],
    ['Mets-moi des chansons de Noël', 'Noël'], ['Mets-moi des musiques de jeux vidéo', 'jeux vidéo'], ['Fais une playlist pour Halloween', 'Halloween'],
    ['Une playlist en espagnol', 'espagnol'], ['Tu peux me mettre les génériques des années 80 ?', 'années 80'], ['Mets-moi la BO de Pirates des Caraïbes', 'Pirates des Caraïbes'],
    ['Mets-moi la bande originale d\'Interstellar', 'Interstellar'], ['Une playlist dans l\'univers de Harry Potter', 'Harry Potter'], ['Je voudrais une playlist sur le thème de Harry Potter', 'Harry Potter'],
    ['Fais-moi une playlist dans le thème Star Wars', 'Star Wars'], ['une playlist Disney pour les enfants', 'Disney'], ['Fais-moi une playlist années 2000 genre', 'années 2000'],
    ['Une playlist Disney années 80', 'Disney années 80'], ['mets-moi des sons comme Damso', 'Damso'],
  ];
  for (const [said, theme] of cases) assert.equal(themeRequest(said), theme, said);
  // Les phrases de la démo et leurs cousines : trajet, humeur, question, goûts. Jamais un thème.
  for (const said of [
    'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.', 'Fais-moi une playlist pour mon voyage à São Paulo',
    'Fais-moi une playlist qui va jusqu\'à MC Menor JP.', 'Je pars de Paris, je finis en samba, en passant par la drill UK.', 'C\'est qui ?',
    'C\'est quoi cette musique déjà ? Attends, je te la fredonne.',
    'pars de quelque chose de badant, j\'ai le moral à zéro, jusqu\'à quelque chose de plus tonique, fais-moi une playlist sur ce sentiment',
    'fais-moi une playlist du rap français à la samba', 'fais-moi une playlist des années 80 aux années 2000', 'une playlist d\'Oslo à Rome', 'Une playlist du rap au jazz',
    'Fais-moi voyager jusqu\'au Japon', 'Je rejoins mes potes à Lisbonne, fais-moi une playlist', 'Une playlist pour ce soir', 'Fais-moi une playlist Ghibli, genre calme',
    'fais-moi une playlist s\'il te plaît', 'fais-moi une playlist stp', 'mets-moi de la musique', 'fais-moi une playlist avec mes titres préférés',
    'fais-moi une playlist avec des artistes que j\'aime', 'Fais-moi une playlist avec ce que j\'aime', 'Une playlist sur ce que je ressens', 'Fais-moi une playlist sur mon humeur',
    'Propose-moi des sons', 'Fais-moi découvrir des trucs', 'Balance des sons que je connais pas', 'T\'as pas des sons pour moi ?', 'Mets-moi des nouveautés',
    'C\'est quoi ce son ?', 'Qui chante ça ?', 'Tu connais cette chanson ?', 'Passe au titre suivant', 'Mets-moi un son',
  ]) assert.equal(themeRequest(said), '', said);
  // themeOf reçoit aussi l'envie choisie par le modèle : mêmes refus, mêmes nettoyages.
  assert.equal(themeOf('dans le thème Star Wars'), 'Star Wars'); assert.equal(themeOf('sur le thème de Harry Potter'), 'Harry Potter'); assert.equal(themeOf('dans l\'univers de Ghibli'), 'Ghibli');
  for (const not of ['musique', 's\'il te plaît', 'avec mes titres préférés', 'des artistes que j\'aime', 'mon voyage']) assert.equal(themeOf(not), '', not);
});

test('un quartier de la galaxie donne ses titres phares : ses artistes d’abord, les plus suivis, deux découvertes', async () => {
  const {zonePlaylist} = await import('../src/voice/conseil.ts');
  const artists = [
    {id: 1, name: 'Ninho', fans: 4_000_000, trackId: 11, track: 'Lettre à une femme'}, {id: 2, name: 'PNL', fans: 3_000_000, trackId: 12, track: 'Au DD'},
    {id: 3, name: 'Dinos', fans: 600_000, trackId: 13, track: 'Helsinki'}, {id: 4, name: 'Hamza', fans: 500_000, trackId: 14, track: 'Fade Up'},
    {id: 5, name: 'Jok’air', fans: 300_000, trackId: 15, track: 'Las Vegas'}, {id: 6, name: 'Luidji', fans: 200_000, trackId: 16, track: 'Pour deux âmes solitaires'},
    {id: 7, name: 'Petite A', fans: 40_000, trackId: 17, track: 'Découverte A'}, {id: 8, name: 'Petite B', fans: 9_000, trackId: 18, track: 'Découverte B'},
    {id: 9, name: 'Sans titre', fans: 900_000, trackId: NaN, track: ''},
  ];
  const out = zonePlaylist('Rap parisien', artists, {artists: ['Dinos'], likes: []}, 6)!;
  assert.equal(out.source, 'galaxie'); assert.equal(out.title, 'Playlist Rap parisien');
  // Dinos (écouté) d'abord, puis les plus suivis, puis les deux découvertes ; l'artiste sans titre phare est écarté.
  assert.deepEqual(out.tracks.map(t => t.artist.name), ['Dinos', 'Ninho', 'PNL', 'Hamza', 'Petite A', 'Petite B']);
  assert.equal(out.tracks[0].why, 'tu écoutes déjà Dinos');
  assert.equal(out.tracks[1].why, 'parmi les plus suivis du quartier : 4 000 000 fans');
  assert.equal(out.tracks[5].why, 'une découverte du quartier : 9 000 fans');
  assert.equal(out.why, 'Sur la galaxie, le quartier Rap parisien réunit 8 artistes : voici les titres phares des plus suivis, avec 1 que tu écoutes déjà et 2 découvertes.');
  assert.equal(zonePlaylist('Vide', artists.slice(0, 3), {artists: [], likes: []}, 6), null);
});

test('un artiste nommé donne ses titres les plus écoutés, pas deux titres noyés dans une recherche', async () => {
  const {byArtist} = await import('../src/voice/conseil.ts');
  const asked: string[] = [];
  const row = (id: number, title: string) => ({id, title, title_short: title.replace(/ \(.*$/, ''), duration: 200, album: {id: 9, title: 'Album', cover_medium: 'https://e-cdns-images.dzcdn.net/x.jpg'}});
  const fetcher = (async (url: string) => {
    asked.push(String(url));
    if (String(url).includes('/search/artist')) return new Response(JSON.stringify({data: [{id: 27, name: 'Daft Punk', nb_fan: 5_000_000}, {id: 99, name: 'Daft Punk Tribute', nb_fan: 12}, {id: 5, name: 'Interstellar', nb_fan: 300}, {id: 6, name: 'Gina García', nb_fan: 107}]}), {status: 200});
    const id = Number(/artist\/(\d+)\/top/.exec(String(url))?.[1]);
    return new Response(JSON.stringify({data: [row(id * 10 + 1, 'Get Lucky'), row(id * 10 + 2, 'One More Time'), row(id * 10 + 3, 'Get Lucky (Radio Edit)'), row(id * 10 + 4, 'Around the World'), row(id * 10 + 5, 'Instant Crush')]}), {status: 200});
  }) as typeof fetch;
  const out = (await byArtist('daft punk', {artists: [], likes: [{id: 272, title: 'One More Time', artist: 'Daft Punk'}]}, 8, fetcher))!;
  assert.equal(out.source, 'artiste'); assert.equal(out.title, 'Playlist Daft Punk');
  assert.deepEqual(out.tracks.map(t => t.title), ['Get Lucky', 'One More Time', 'Around the World', 'Instant Crush']); // la même chanson une seule fois
  assert.ok(out.tracks.every(t => t.artist.name === 'Daft Punk'));
  assert.equal(out.tracks[1].why, 'un de ses titres les plus écoutés, et tu l’as déjà aimé');
  assert.equal(out.why, `Tu m'as demandé Daft Punk : voici ses 4 titres les plus écoutés sur Deezer. Tu en as déjà aimé 1.`);
  // Un petit homonyme (« Interstellar », 300 fans) ne prend pas la place du film ; sur la carte, un artiste peu suivi a sa playlist.
  assert.equal(await byArtist('Interstellar', {artists: [], likes: []}, 8, fetcher), null);
  assert.equal((await byArtist('Gina García', {artists: [], likes: []}, 8, fetcher, name => name === 'Gina García'))!.title, 'Playlist Gina García');
  assert.equal(await byArtist('Personne', {artists: [], likes: []}, 8, fetcher), null);
});
