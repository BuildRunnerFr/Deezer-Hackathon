// Tests du cerveau (lot « voix », ticket #15) : Gemini est simulé, aucun appel réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createBrain, describe, factsOf, placesGuide, DEFAULT_MODELS} from '../src/voice/brain.ts';
import {createVoice} from '../src/voice/voice.ts';
import type {Fiche} from '../src/fiche/fiche.ts';

const FICHE: Fiche = {
  artistId: '13726', name: 'Moreira da Silva', country: 'Brésil', human: true, sources: [],
  bio20s: 'Moreira da Silva est un chanteur brésilien, créateur de la samba de breque.',
  facts: {fans: 4207, genres: ['Brazilian Music'], topTracks: [{id: 1, title: 'Conversa de Botequim'}], related: [{id: 2, name: 'Cartola'}], firstRelease: '1958', lastRelease: '2012'},
};
const call = (name: string, args: unknown = {}) => ({candidates: [{content: {role: 'model', parts: [{functionCall: {name, args}, thoughtSignature: 'sig'}]}}]});
const say = (text: string) => ({candidates: [{content: {role: 'model', parts: [{text}]}}]});

function gemini(script: (model: string, body: any) => unknown | number) {
  const seen: {model: string; body: any; headers: any}[] = [];
  const fetcher = (async (url: any, init: any) => {
    const model = /models\/([^:]+):generateContent$/.exec(String(url))![1];
    const body = JSON.parse(init.body);
    seen.push({model, body, headers: init.headers});
    const out = script(model, body);
    return typeof out === 'number' ? new Response('{"error":{}}', {status: out}) : new Response(JSON.stringify(out));
  }) as typeof fetch;
  return {fetcher, seen};
}

test('un voyage devient une intention plan, au format de l\'agent du lot trajet', async () => {
  const {fetcher, seen} = gemini(() => call('trajet', {from: ' rap parisien ', via: ['drill UK'], to: 'samba', minutes: 45, avoid: null}));
  const brain = createBrain({apiKey: 'cle', fetcher});
  const out = await brain.understand({text: 'Je pars de Paris, je finis à São Paulo en passant par Londres', tastes: {artists: ['Nekfeu', 'PNL']}});
  assert.deepEqual(out, {intent: {intent: 'plan', from: 'rap parisien', via: ['drill UK'], to: 'samba', avoid: [], minutes: 45}, say: '', model: DEFAULT_MODELS[0]});
  assert.equal(seen[0].headers['x-goog-api-key'], 'cle');
  const sent = seen[0].body.contents[0].parts[0].text;
  assert.match(sent, /Je pars de Paris/);
  assert.match(sent, /Nekfeu, PNL/);
  assert.deepEqual(seen[0].body.tools[0].functionDeclarations.map((f: any) => f.name), ['trajet', 'fiche_courante', 'question_artiste', 'pourquoi_ce_titre', 'ouvrir', 'fredonner']);
});

test('fiche, pourquoi, fredonner et phrase libre', async () => {
  for (const [tool, intent] of [['fiche_courante', 'fiche'], ['pourquoi_ce_titre', 'why'], ['fredonner', 'hum']] as const) {
    const brain = createBrain({apiKey: 'k', fetcher: gemini(() => call(tool)).fetcher});
    assert.deepEqual((await brain.understand({text: 'x'})).intent, {intent});
  }
  const chat = await createBrain({apiKey: 'k', fetcher: gemini(() => say('  Salut !  Dis-moi où tu veux aller. ')).fetcher}).understand({text: 'salut'});
  assert.deepEqual(chat, {intent: {intent: 'inconnu'}, say: 'Salut ! Dis-moi où tu veux aller.', model: DEFAULT_MODELS[0]});
  assert.deepEqual(await createBrain({apiKey: 'k', fetcher: gemini(() => { throw new Error('jamais appelé'); }).fetcher}).understand({text: '   '}), {intent: {intent: 'inconnu'}, say: '', model: ''});
});

test('question sur un artiste : le modèle reçoit les faits vérifiés, puis répond', async () => {
  const looked: string[] = [];
  const {fetcher, seen} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Moreira da Silva'}) : say('Il vient du Brésil, et il a inventé la samba de breque.')));
  const brain = createBrain({apiKey: 'k', fetcher, lookupArtist: async name => { looked.push(name); return FICHE; }});
  const out = await brain.understand({text: 'Il vient d\'où Moreira da Silva ?'});
  assert.deepEqual(out.intent, {intent: 'question', artistId: '13726', artist: 'Moreira da Silva', verified: true, answer: 'Il vient du Brésil, et il a inventé la samba de breque.'});
  assert.equal(out.say, out.intent.intent === 'question' ? out.intent.answer : '');
  assert.deepEqual(looked, ['Moreira da Silva']);
  // Second tour : la réponse du modèle est renvoyée telle quelle (signature de réflexion comprise), suivie des faits.
  const second = seen[1].body.contents;
  assert.equal(second[1].parts[0].thoughtSignature, 'sig');
  assert.deepEqual(second[2].parts[0].functionResponse, {name: 'question_artiste', response: {trouve: true, faits: factsOf(FICHE)}});
  assert.equal(factsOf(FICHE).pays, 'Brésil');
});

test('question sur l\'artiste en cours, artiste introuvable, et modèle qui redemande des faits', async () => {
  const byId: string[] = [];
  const current = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {}) : say('C\'est de la samba.')));
  const out = await createBrain({apiKey: 'k', fetcher: current.fetcher, ficheById: async id => { byId.push(id); return FICHE; }}).understand({text: 'c\'est quel style ?', context: {current: {artist: 'Moreira da Silva', artistId: 13726}}});
  assert.deepEqual(byId, ['13726']);
  assert.equal(out.say, 'C\'est de la samba.');

  const unknown = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Personne'}) : say('Je ne peux pas te présenter cet artiste.')));
  const none = await createBrain({apiKey: 'k', fetcher: unknown.fetcher, lookupArtist: async () => null}).understand({text: 'qui est Personne ?'});
  assert.deepEqual(none.intent, {intent: 'question', artistId: null, artist: 'Personne', verified: false, answer: 'Je ne peux pas te présenter cet artiste.'});
  assert.equal(unknown.seen[1].body.contents[2].parts[0].functionResponse.response.trouve, false);

  // Une fiche en panne ne fait pas tomber la réponse.
  const broken = await createBrain({apiKey: 'k', fetcher: gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'X'}) : say('Je ne sais pas.'))).fetcher, lookupArtist: async () => { throw new Error('upstream_busy'); }}).understand({text: 'qui est X ?'});
  assert.equal(broken.say, 'Je ne sais pas.');

  const loop = gemini(() => call('question_artiste', {artiste: 'X'}));
  assert.deepEqual((await createBrain({apiKey: 'k', fetcher: loop.fetcher, lookupArtist: async () => FICHE}).understand({text: 'qui est X ?'})).intent, {intent: 'inconnu'});
  assert.equal(loop.seen.length, 2, 'pas de boucle sans fin');
});

test('un modèle saturé passe la main au suivant ; si tous échouent, erreur', async () => {
  const {fetcher, seen} = gemini(model => (model === 'rapide' ? 503 : call('fredonner')));
  const out = await createBrain({apiKey: 'k', fetcher, models: ['rapide', 'Nom Invalide!', 'solide']}).understand({text: 'x'});
  assert.equal(out.model, 'solide');
  assert.deepEqual(seen.map(s => s.model), ['rapide', 'solide']);
  await assert.rejects(createBrain({apiKey: 'k', fetcher: gemini(() => 429).fetcher, models: ['a1b', 'b2c']}).understand({text: 'x'}), /model_429/);
  await assert.rejects(createBrain({apiKey: 'k', fetcher: gemini(() => ({candidates: []})).fetcher, models: ['a1b']}).understand({text: 'x'}), /model_empty/);
});

test('describe borne ce qui part vers le modèle', () => {
  const text = describe('a'.repeat(2000), {artists: Array.from({length: 100}, (_, i) => `Artiste ${i}`), genres: ['rap', 42 as any, '']}, {current: {artist: 'Cartola', title: 'O Mundo é um Moinho'}});
  assert.ok(text.length < 1600, String(text.length));
  assert.match(text, /Artiste 39\./);
  assert.doesNotMatch(text, /Artiste 40\b/);
  assert.match(text, /Ses styles préférés : rap\./);
  assert.match(text, /« O Mundo é um Moinho » de Cartola/);
  assert.match(describe('salut'), /goûts ne sont pas connus/);
});

test('route /api/voice/understand : réponse, refus et repli', async t => {
  const asked: any[] = [];
  const serve = async (voice: ReturnType<typeof createVoice>) => {
    const server = createServer((req, res) => { if (!voice.handleRequest(req, res)) { res.statusCode = 418; res.end(); } });
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    t.after(() => new Promise(resolve => server.close(resolve)));
    const port = (server.address() as AddressInfo).port;
    return (body: unknown, headers: Record<string, string> = {}) => new Promise<{status: number; data: any}>((resolve, reject) => {
      const req = request({host: '127.0.0.1', port, method: 'POST', path: '/api/voice/understand', headers: {host: 'localhost:3000', origin: 'http://localhost:3000', 'content-type': 'application/json', ...headers}}, res => {
        const chunks: Buffer[] = []; res.on('data', c => chunks.push(c)); res.on('end', () => resolve({status: res.statusCode || 0, data: JSON.parse(Buffer.concat(chunks).toString() || 'null')}));
      });
      req.on('error', reject); req.end(typeof body === 'string' ? body : JSON.stringify(body));
    });
  };
  const ok = await serve(createVoice({brain: {async understand(input) { asked.push(input); return {intent: {intent: 'hum'}, say: '', model: 'm'}; }}}));
  assert.deepEqual(await ok({text: ' je cherche   un son ', tastes: {artists: ['PNL']}, context: 'pas un objet'}), {status: 200, data: {intent: {intent: 'hum'}, say: '', model: 'm'}});
  assert.deepEqual(asked, [{text: 'je cherche un son', tastes: {artists: ['PNL']}, context: undefined}]);
  assert.deepEqual(await ok({text: ''}), {status: 400, data: {error: 'invalid_text'}});
  assert.deepEqual(await ok({text: 'a'.repeat(601)}), {status: 400, data: {error: 'invalid_text'}});
  assert.deepEqual(await ok({text: 'x'}, {origin: 'https://ailleurs.example'}), {status: 403, data: {error: 'forbidden'}});
  assert.deepEqual(await (await serve(createVoice({})))({text: 'x'}), {status: 503, data: {error: 'brain_not_configured'}});
  const down = await serve(createVoice({brain: {async understand() { throw new Error('model_503 avec la clé AQ.secret'); }}}));
  assert.deepEqual(await down({text: 'x'}), {status: 503, data: {error: 'brain_unavailable'}});
});

test('la table lieu → styles entre dans la consigne, styles confirmés d\'abord', async () => {
  const places = [
    {city: 'Lagos', country: 'Nigeria', styles: [{name: 'Afrobeat', confirmedBy: ['hypothèse']}, {name: 'Afrobeats', confirmedBy: ['wikidata:P495']}, {name: 'Fuji', confirmedBy: ['wikidata:P495']}, {name: 'Highlife', confirmedBy: ['deezer:top-NG']}, {name: 'Juju', confirmedBy: ['wikidata:P495']}]},
    {city: 'Nulle part', styles: []}, {styles: [{name: 'Sans lieu'}]},
  ];
  assert.equal(placesGuide(places).trim().split('\n').pop(), 'Lagos, Nigeria : Afrobeats, Fuji, Highlife, Juju');
  assert.equal(placesGuide([]), '');
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher, places}).understand({text: 'x'});
  assert.match(seen[0].body.systemInstruction.parts[0].text, /Lagos, Nigeria : Afrobeats, Fuji/);
});

test('ouvrir une page : seules les pages connues passent', async () => {
  const open = await createBrain({apiKey: 'k', fetcher: gemini(() => call('ouvrir', {page: 'galaxie'})).fetcher}).understand({text: 'montre-moi la galaxie'});
  assert.deepEqual(open.intent, {intent: 'ouvrir', page: 'galaxie'});
  const odd = await createBrain({apiKey: 'k', fetcher: gemini(() => call('ouvrir', {page: '../admin'})).fetcher}).understand({text: 'ouvre admin'});
  assert.deepEqual(odd.intent, {intent: 'inconnu'});
});

test('artiste sans fiche vérifiée : le modèle reçoit les faits du catalogue, sans bio ni pays, avec la consigne de ne rien affirmer', async () => {
  const catalog = {artistId: '4346637', name: 'MA2X', facts: {fans: 85687, genres: ['Rap/Hip Hop'], topTracks: [{id: 9, title: 'Te quiero'}], related: [{id: 1, name: 'RIDSA'}], firstRelease: '2014', lastRelease: '2025'}};
  const facts = factsOf(catalog);
  assert.equal(facts.bio, null); assert.equal(facts.pays, null);
  assert.match(String(facts.note), /Pas de biographie vérifiée/);
  assert.deepEqual(facts.titres_phares, ['Te quiero']);
  const {fetcher, seen} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: 'Ma2x'}) : say('MA2X fait du rap, son titre le plus écouté est Te quiero.')));
  const out = await createBrain({apiKey: 'k', fetcher, lookupArtist: async () => catalog}).understand({text: 'c\'est qui Ma2x ?'});
  assert.deepEqual(out.intent, {intent: 'question', artistId: '4346637', artist: 'MA2X', verified: false, answer: 'MA2X fait du rap, son titre le plus écouté est Te quiero.'});
  assert.equal(seen[1].body.contents[2].parts[0].functionResponse.response.faits.bio, null);
});

// --- Humeurs, moments de la journée, noms dictés ---
import {findMoods, moodPlan, zoneFor, translate, MOODS} from '../src/voice/humeur.ts';
import {soundsLike, spokenKey} from '../src/fiche/fiche.ts';

const ZONES = ['Blues', 'Soul', 'Pause acoustique', 'Dance', 'Funk', 'Rap français', 'Rap US', 'Jazz', 'Pop', 'Metal', 'Disco', 'Motown', 'Néo-classique'];
const LIKED = ['Rap Français', 'Rap US', 'Funk Brésilienne', 'Soul', 'Jazz'];

test("une phrase d'humeur donne un voyage dans les mots de la carte, selon les goûts", () => {
  const said = "Pars de quelque chose de badant un peu, j'ai le moral à zéro, et jusqu'à quelque chose de plus tonique. Fais-moi une playlist sur ce sentiment.";
  assert.deepEqual(findMoods(said).map(m => m.key), ['triste', 'tonique']);
  assert.deepEqual(moodPlan(said, LIKED, ZONES), {from: 'Soul', to: 'Rap français'}); // ses goûts : soul et rap
  assert.deepEqual(moodPlan(said, [], ZONES), {from: 'Blues', to: 'Dance'}); // sans goûts : la première zone de chaque famille
  assert.deepEqual(moodPlan("j'ai le moral à zéro", [], ZONES), {from: 'Blues', to: 'Funk'}); // un état à quitter : on arrive à ce qui fait du bien
  assert.deepEqual(moodPlan('un truc pour me motiver', LIKED, ZONES), {from: 'Rap français', to: 'Rap US'}); // une envie : on part de son style, on arrive à la zone tonique la plus proche de ses goûts, sans rester sur place
  assert.equal(moodPlan('Je pars de Paris, je finis en samba', LIKED, ZONES), null);
  assert.equal(zoneFor(MOODS.find(m => m.key === 'triste')!, [], ['Dance']), 'Blues'); // aucune zone de la famille sur la carte : on garde la table
});

test("un terme d'humeur laissé par le modèle est remplacé, un style est gardé", () => {
  assert.deepEqual(translate('quelque chose de badant', [], ZONES), {zone: 'Blues', changed: true});
  assert.deepEqual(translate('Dance', [], ZONES), {zone: 'Dance', changed: false});
  assert.deepEqual(translate('samba', [], ZONES), {zone: 'samba', changed: false});
});

test('le modèle muet, une phrase d’humeur est quand même traduite ; les autres échouent comme avant', async () => {
  const down = (async () => new Response('saturé', {status: 503})) as typeof fetch;
  const brain = createBrain({apiKey: 'k', fetcher: down, zones: ZONES});
  const out = await brain.understand({text: "j'ai le moral à zéro, emmène-moi vers quelque chose de tonique", tastes: {genres: LIKED}});
  assert.deepEqual(out.intent, {intent: 'plan', from: 'Soul', via: [], to: 'Rap français', avoid: [], mood: true});
  assert.equal(out.model, 'table');
  await assert.rejects(brain.understand({text: 'Je pars de Paris, je finis en samba'}));
});

test('la réponse du modèle est corrigée quand il laisse une humeur dans le trajet', async () => {
  const reply = (async () => Response.json({candidates: [{content: {role: 'model', parts: [{functionCall: {name: 'trajet', args: {from: 'quelque chose de badant', to: 'ce sentiment'}}}]}}]})) as typeof fetch;
  const out = await createBrain({apiKey: 'k', fetcher: reply, zones: ZONES}).understand({text: "pars de quelque chose de badant jusqu'à quelque chose de tonique, une playlist sur ce sentiment"});
  assert.deepEqual(out.intent, {intent: 'plan', from: 'Blues', via: [], to: 'Dance', avoid: [], mood: true}); // « ce sentiment » n'est pas un lieu : la phrase entière donne l'arrivée
});

test('un nom dicté retrouve son artiste : MA2X sous toutes ses formes', () => {
  for (const heard of ['ma deux x', 'ma 2X', 'Ma2x', 'ma deux', 'madeux']) assert.ok(soundsLike('MA2X', heard), heard);
  assert.equal(spokenKey('MA2X'), 'madeuxx');
  for (const other of ['Maes', 'Mareux', 'Damso', 'MA']) assert.ok(!soundsLike(other, 'ma deux x'), other);
  assert.ok(!soundsLike('Jul', 'Ju')); // trop court pour deviner
});

test('artiste connu du seul catalogue : une fiche dite à partir des chiffres de Deezer, sans rien sur sa vie', async () => {
  const {spokenCatalog, catalogFiche} = await import('../src/fiche/fiche.ts');
  const ma2x = {artistId: '4346637', name: 'MA2X', facts: {fans: 85912, genres: ['Pop', 'Rap/Hip Hop'], topTracks: [{id: 1, title: 'Rappelle-Toi'}, {id: 2, title: 'Reste Avec Moi'}, {id: 3, title: 'Autre'}], related: [{id: 4, name: 'RIDSA'}, {id: 5, name: 'Souf'}, {id: 6, name: 'Djena Della'}], firstRelease: null, lastRelease: null}};
  assert.equal(spokenCatalog(ma2x), 'MA2X est classé en pop sur Deezer, avec plus de 85 000 fans. Titres phares : Rappelle-Toi et Reste Avec Moi.');
  const fiche = catalogFiche(ma2x);
  assert.equal(fiche.human, false); assert.equal(fiche.catalog, true); assert.equal(fiche.country, null); assert.deepEqual(fiche.sources, []);
  const bare = spokenCatalog({artistId: '1', name: 'Inconnu', facts: {fans: 12, genres: [], topTracks: [], related: [], firstRelease: null, lastRelease: null}});
  assert.equal(bare, 'Inconnu est sur Deezer.');
});

test('une fiche relue à la main ne se remplace pas : ni par la biographie Deezer, ni par un fichier gardé', async () => {
  const {createFiches} = await import('../src/fiche/fiche.ts');
  const {PREPARED} = await import('../src/fiche/preparees.ts');
  const offline = (async () => { throw new Error('hors ligne'); }) as typeof fetch;
  const fiches = createFiches({fetcher: offline, retryMs: 0, prepared: PREPARED});
  const before = await fiches.fiche('121890');
  assert.equal(before?.prepared, true);
  const after = await fiches.remember('121890', 'Eduardo Gudin', 'Un résumé écrit par un modèle, à ne pas lire devant le jury.');
  assert.equal(after.bio20s, PREPARED['121890'].bio20s);
  assert.equal((await fiches.fiche('121890'))?.bio20s, PREPARED['121890'].bio20s);
  assert.deepEqual(after.sources, PREPARED['121890'].sources);
});

// --- Choix d'outil sur des phrases dictées réelles (pièges relevés au banc d'essai du 28 nov.) ---

test('la consigne tranche les pièges du banc d\'essai', async () => {
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher}).understand({text: "c'est quoi cette musique déjà"});
  const system = seen[0].body.systemInstruction.parts[0].text;
  assert.match(system, /c'est quoi cet article/); // « c'est qui cet artiste » mal transcrit → fiche_courante
  assert.match(system, /pour l'artiste en cours, laisse "artiste" vide/); // « il vient d'où lui », « il ressemble à qui »
  assert.match(system, /« c'est quel style ça \? » est une "question_artiste"/); // le modèle choisissait pourquoi_ce_titre
  assert.match(system, /emmène-moi dans la galaxie/);
  assert.match(system, /« ma deux x » reste « ma deux x »/);
  const declarations = seen[0].body.tools[0].functionDeclarations;
  assert.match(declarations.find((f: any) => f.name === 'question_artiste').parameters.properties.artiste.description, /mot pour mot/);
});

test('un nom dicté part tel quel vers la recherche du catalogue, sans correction', async () => {
  const looked: string[] = [];
  const {fetcher} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {artiste: ' ma 2X '}) : say('Je ne peux pas te le présenter.')));
  const out = await createBrain({apiKey: 'k', fetcher, lookupArtist: async name => { looked.push(name); return null; }}).understand({text: "c'est qui ma 2X"});
  assert.deepEqual(looked, ['ma 2X']);
  assert.deepEqual(out.intent, {intent: 'question', artistId: null, artist: 'ma 2X', verified: false, answer: 'Je ne peux pas te le présenter.'});
});

test('question sur l\'artiste en cours : un nom vide ou blanc lit la fiche par identifiant ; sans titre en cours, rien à chercher', async () => {
  for (const args of [{}, {artiste: '   '}]) {
    const byId: string[] = [], byName: string[] = [];
    const {fetcher} = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', args) : say('Il vient du Brésil.')));
    const out = await createBrain({apiKey: 'k', fetcher, ficheById: async id => { byId.push(id); return FICHE; }, lookupArtist: async n => { byName.push(n); return null; }})
      .understand({text: "il vient d'où lui", context: {current: {artist: 'Moreira da Silva', artistId: 13726}}});
    assert.deepEqual([byId, byName], [['13726'], []]);
    assert.deepEqual(out.intent, {intent: 'question', artistId: '13726', artist: 'Moreira da Silva', verified: true, answer: 'Il vient du Brésil.'});
  }
  const lonely = gemini((_m, body) => (body.contents.length === 1 ? call('question_artiste', {}) : say('Je ne sais pas de qui tu parles.')));
  const out = await createBrain({apiKey: 'k', fetcher: lonely.fetcher, ficheById: async () => FICHE}).understand({text: 'il ressemble à qui ce mec'});
  assert.equal(lonely.seen[1].body.contents[2].parts[0].functionResponse.response.trouve, false);
  assert.deepEqual(out.intent, {intent: 'question', artistId: null, artist: null, verified: false, answer: 'Je ne sais pas de qui tu parles.'});
});

test('une activité (« un truc pour courir ») donne un trajet marqué humeur ; un trajet entre styles ne l\'est pas', async () => {
  const run = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'Rap français', to: 'Dance', minutes: 30})).fetcher, zones: ZONES}).understand({text: 'mets-moi un truc pour courir'});
  assert.deepEqual(run.intent, {intent: 'plan', from: 'Rap français', via: [], to: 'Dance', avoid: [], minutes: 30, mood: true});
  const styles = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {to: 'bossa nova', from: 'jazz'})).fetcher, zones: ZONES}).understand({text: 'emmène-moi du jazz à la bossa nova'});
  assert.deepEqual(styles.intent, {intent: 'plan', from: 'jazz', via: [], to: 'bossa nova', avoid: []});
});

test('fredonner reste fredonner pendant une écoute, ouvrir sans page ne passe pas, une réponse libre perd sa mise en forme', async () => {
  const hum = await createBrain({apiKey: 'k', fetcher: gemini(() => call('fredonner')).fetcher}).understand({text: "c'est quoi cette musique déjà", context: {current: {artist: 'Cartola', artistId: 1}}});
  assert.deepEqual(hum.intent, {intent: 'hum'});
  assert.deepEqual((await createBrain({apiKey: 'k', fetcher: gemini(() => call('ouvrir', {})).fetcher}).understand({text: 'ouvre'})).intent, {intent: 'inconnu'});
  const chat = await createBrain({apiKey: 'k', fetcher: gemini(() => say('**Je ne connais pas** la météo, mais je peux te faire une playlist.')).fetcher}).understand({text: 'il fait quel temps demain'});
  assert.deepEqual(chat, {intent: {intent: 'inconnu'}, say: 'Je ne connais pas la météo, mais je peux te faire une playlist.', model: DEFAULT_MODELS[0]});
});

test("compte connecté : les styles aimés se déduisent des artistes favoris, par leur quartier sur la carte", async () => {
  const zoneOf: Record<string, string> = {damso: 'Rap français', ninho: 'Rap français', 'stan getz': 'Jazz'};
  const {fetcher, seen} = gemini(() => call('trajet', {from: 'quelque chose de triste', to: 'quelque chose de tonique'}));
  const brain = createBrain({apiKey: 'k', fetcher, zones: ['Blues', 'Soul', 'Jazz', 'Jazz vocal', 'Dance', 'Rap français', 'Funk'], zoneOfArtist: name => zoneOf[name.toLowerCase()] ?? null});
  const out = await brain.understand({text: 'pars de quelque chose de triste et va vers quelque chose de tonique', tastes: {artists: ['Damso', 'Ninho', 'Stan Getz', 'Inconnu']}});
  assert.match(seen[0].body.contents[0].parts[0].text, /Ses styles préférés : Rap français, Jazz\./);
  assert.deepEqual(out.intent, {intent: 'plan', from: 'Jazz vocal', via: [], to: 'Rap français', avoid: [], mood: true});
});
