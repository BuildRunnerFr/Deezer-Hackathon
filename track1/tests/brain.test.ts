// Tests du cerveau (lot « voix », ticket #15) : Gemini est simulé, aucun appel réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request} from 'node:http';
import type {AddressInfo} from 'node:net';
import {createBrain, describe, factsOf, placesGuide, summarizeLikes, checkReason, UNCLEAR, DEFAULT_MODELS} from '../src/voice/brain.ts';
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
  assert.deepEqual(seen[0].body.tools[0].functionDeclarations.map((f: any) => f.name), ['trajet', 'fiche_courante', 'question_artiste', 'pourquoi_ce_titre', 'ouvrir', 'fredonner', 'conseiller']);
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

// --- Goûts riches (titres aimés, playlists), raison du trajet, conseils « pour moi » ---

const like = (artist: string, genre: string, n: number) => Array.from({length: n}, (_, i) => ({title: `${artist} ${i}`, artist, genre}));
const RICH = {
  artists: ['Damso', 'Ninho'],
  likes: [...like('Damso', 'Rap français', 12), ...like('Ninho', 'Rap français', 9), ...like('MC Hariel', 'Funk brésilien', 6), ...like('Miles Davis', 'Jazz', 3)],
  playlists: [{title: 'Sport : baile et trap'}, {title: 'Chill : jazz de fin de soirée'}],
};

test('describe résume les titres aimés en chiffres, sans la liste brute ; sans titres aimés, rien ne change', () => {
  const text = describe('fais-moi un voyage', RICH);
  assert.match(text, /Ses 30 titres aimés : les artistes qui reviennent le plus sont Damso \(12 titres aimés\), Ninho \(9\), MC Hariel \(6\), Miles Davis \(3\)\./);
  assert.match(text, /Styles dominants de ses titres aimés : Rap français 70 %, Funk brésilien 20 %, Jazz 10 %\./);
  assert.match(text, /Ses playlists : « Sport : baile et trap », « Chill : jazz de fin de soirée »\./);
  assert.doesNotMatch(text, /Damso 3|goûts ne sont pas connus/);
  // Bornes : 300 titres au plus, 8 artistes, 20 playlists ; la casse ne sépare pas un artiste ; l'objet Deezer {name} est lu.
  const many = {likes: [...Array.from({length: 400}, (_, i) => ({title: 't', artist: `A${i % 20}`})), ...like('Hors borne', 'x', 50)], playlists: Array.from({length: 30}, (_, i) => ({title: `P${i}`}))};
  const lines = summarizeLikes(many);
  assert.match(lines[0], /^Ses 300 titres aimés/);
  assert.equal(lines[0].split('),').length, 8);
  assert.doesNotMatch(lines.join('\n'), /Hors borne|P20\b/);
  assert.match(summarizeLikes({likes: [{title: 'a', artist: 'PEDRO SAMPAIO'}, {title: 'b', artist: 'Pedro Sampaio'}, {title: 'c', artist: {name: 'Anitta'} as any}]})[0], /PEDRO SAMPAIO \(2 titres aimés\), Anitta \(1\)/);
  assert.equal(describe('x', {artists: ['Damso']}), describe('x', {artists: ['Damso'], likes: []}));
  assert.deepEqual(summarizeLikes({artists: ['Damso']}), []);
});

test('les titres aimés pèsent dans les styles déduits de la carte', async () => {
  const zoneOf: Record<string, string> = {damso: 'Rap français', 'mc hariel': 'Funk brésilien', 'miles davis': 'Jazz'};
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher, zoneOfArtist: n => zoneOf[n.toLowerCase()] ?? null}).understand({text: 'x', tastes: {artists: ['Miles Davis'], likes: [...like('MC Hariel', 'Funk brésilien', 3), ...like('Damso', 'Rap français', 2)]}});
  assert.match(seen[0].body.contents[0].parts[0].text, /Ses styles préférés : Funk brésilien, Rap français, Jazz\./);
});

test('trajet : la raison fondée sur ses goûts est gardée, une raison qui invente un artiste est retirée, sans goûts pas de raison', async () => {
  const reason = "Je pars du rap français, que tu écoutes le plus avec Damso et Ninho, et je t'emmène vers le funk brésilien de MC Hariel.";
  const plan = (raison: string, tastes?: any) => createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'Rap français', to: 'Funk brésilien', raison})).fetcher}).understand({text: 'emmène-moi du rap au funk brésilien', tastes});
  assert.deepEqual((await plan(reason, RICH)).intent, {intent: 'plan', from: 'Rap français', via: [], to: 'Funk brésilien', avoid: [], why: reason});
  // Artiste inventé (absent des goûts reçus) : on ne dit pas une raison fausse.
  assert.deepEqual((await plan('Je pars de Damso et je file vers Aya Nakamura, que tu adores.', RICH)).intent, {intent: 'plan', from: 'Rap français', via: [], to: 'Funk brésilien', avoid: []});
  // Goûts inconnus : la raison n'est fondée sur rien.
  assert.equal('why' in (await plan('Je pars du rap français, ton style préféré.')).intent, false);
  // Vide ou trop longue : pas de champ.
  assert.equal('why' in (await plan('   ', RICH)).intent, false);
  assert.equal('why' in (await plan(`Je pars de Damso ${'et encore '.repeat(20)}`, RICH)).intent, false);
  // Les noms d'un artiste aimé passent en morceaux (« Jackson »), les styles et lieux aussi ; un nom dit par l'auditeur aussi.
  const known = ['Michael Jackson', 'J. Cole', 'Kool & The Gang'];
  assert.ok(checkReason('Tu écoutes Michael Jackson et J. Cole : cap sur le Funk-Pop, puis le Brésil avec Kool & The Gang.', known, ['Funk-Pop']));
  assert.ok(checkReason('Jackson revient partout dans tes titres aimés.', known));
  assert.ok(!checkReason('Comme Kendrick Lamar, que tu adores.', known));
  assert.ok(checkReason('Tu veux finir sur Aya Nakamura, alors on y va.', known, ['de Damso à Aya Nakamura']));
  const tools = (await (async () => { const g = gemini(() => call('fredonner')); await createBrain({apiKey: 'k', fetcher: g.fetcher}).understand({text: 'x'}); return g.seen[0].body; })());
  assert.match(tools.tools[0].functionDeclarations[0].parameters.properties.raison.description, /160 caractères/);
});

test('conseiller : des propositions pour lui donnent un conseil ; une humeur dite reste un trajet sur la carte', async () => {
  const advise = (args: unknown, text: string) => createBrain({apiKey: 'k', fetcher: gemini(() => call('conseiller', args)).fetcher, zones: ZONES}).understand({text, tastes: RICH});
  assert.deepEqual(await advise({envie: ' des découvertes '}, 'fais-moi découvrir des trucs'), {intent: {intent: 'conseil', envie: 'des découvertes'}, say: '', model: DEFAULT_MODELS[0]});
  assert.deepEqual((await advise({}, 'propose-moi des sons')).intent, {intent: 'conseil', envie: null});
  assert.deepEqual((await advise({envie: 42}, 'un truc dans mon style')).intent, {intent: 'conseil', envie: null});
  // « pour courir » a une arrivée dans la table des humeurs : la page garde sa route sur la galaxie.
  const run = (await advise({envie: 'pour courir'}, 'fais-moi une playlist pour courir')).intent;
  assert.equal(run.intent, 'plan');
  assert.equal(run.intent === 'plan' && run.mood, true);
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher}).understand({text: 'x'});
  assert.match(seen[0].body.systemInstruction.parts[0].text, /Frontière "trajet" \/ "conseiller"/);
});

test('la raison doit parler de la route rendue : une arrivée remplacée par la table des humeurs fait taire la raison', async () => {
  const {fetcher} = gemini(() => call('trajet', {from: 'quelque chose de badant', to: 'Rap français', raison: 'Je pars du rap français de Damso et je reste dans le rap français.'}));
  const out = await createBrain({apiKey: 'k', fetcher, zones: ZONES}).understand({text: "j'ai le moral à zéro, emmène-moi vers le rap français", tastes: RICH});
  assert.equal(out.intent.intent, 'plan');
  assert.equal('why' in out.intent, false);
  // Une raison qui parle d'une autre route que celle choisie (drill UK → samba) n'est pas dite.
  const other = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'drill UK', to: 'samba', raison: 'Je pars du rap français que tu aimes et je t\'emmène vers le funk brésilien.'})).fetcher}).understand({text: 'de Londres au Brésil', tastes: RICH});
  assert.equal('why' in other.intent, false);
});

test("une question précise rendue en fiche_courante (« il vient d'où lui ») reçoit quand même une réponse", async () => {
  const {fetcher, seen} = gemini((_m, body) => (body.contents.length === 1 ? call('fiche_courante') : say('Il vient du Brésil.')));
  const out = await createBrain({apiKey: 'k', fetcher, ficheById: async () => FICHE}).understand({text: "il vient d'où lui", context: {current: {artist: 'Moreira da Silva', artistId: 13726}}});
  assert.deepEqual(out.intent, {intent: 'question', artistId: '13726', artist: 'Moreira da Silva', verified: true, answer: 'Il vient du Brésil.'});
  assert.equal(seen[1].body.contents[2].parts[0].functionResponse.name, 'fiche_courante');
  assert.deepEqual((await createBrain({apiKey: 'k', fetcher: gemini(() => call('fiche_courante')).fetcher}).understand({text: "c'est qui lui"})).intent, {intent: 'fiche'});
});

test('paroles chantées : fredonner avec les paroles, et un trajet sur des paroles redevient une recherche par les paroles', async () => {
  const sung = "Sous les néons de la gare, je compte les trains qui ne viennent pas";
  const hum = (args: unknown, text: string) => createBrain({apiKey: 'k', fetcher: gemini(() => call('fredonner', args)).fetcher}).understand({text});
  assert.deepEqual((await hum({paroles: sung}, sung)).intent, {intent: 'hum', lyrics: sung});
  assert.deepEqual((await hum({paroles: 'sous les néons de la gare'}, "c'est quoi ce son, ça fait sous les néons de la gare")).intent, {intent: 'hum', lyrics: 'sous les néons de la gare'});
  // Des « paroles » de moins de trois vrais mots (inventées, ou un air transcrit en syllabes) : c'est l'air qu'on cherche.
  assert.deepEqual((await hum({paroles: 'texte inventé'}, 'c\'est quoi ce son')).intent, {intent: 'hum'});
  assert.deepEqual((await hum({paroles: 'Pa pa pa pa pa'}, "Deezer, c'est quoi cette musique déjà ? Pa pa pa pa pa.")).intent, {intent: 'hum'});
  assert.deepEqual((await hum({}, "j'ai un air dans la tête")).intent, {intent: 'hum'});
  const long = 'sous les néons de la gare je compte les trains '.repeat(20);
  assert.equal(((await hum({paroles: long}, long)).intent as any).lyrics.length, 300);
  const wrong = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'Années 80', to: 'Jazz'})).fetcher, zones: ZONES}).understand({text: sung});
  assert.deepEqual(wrong.intent, {intent: 'hum', lyrics: sung});
  const {fetcher, seen} = gemini(() => call('fredonner'));
  await createBrain({apiKey: 'k', fetcher}).understand({text: 'x'});
  assert.ok(seen[0].body.tools[0].functionDeclarations.find((f: any) => f.name === 'fredonner').parameters.properties.paroles);
  assert.match(seen[0].body.systemInstruction.parts[0].text, /n'appelle AUCUN outil, demande-lui de préciser/);
});

test('un bout de phrase ne lance jamais un voyage ; les phrases de la démo restent des trajets', async () => {
  const trip = (text: string) => createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'Rap français', to: 'Jazz'})).fetcher, zones: ZONES}).understand({text});
  for (const text of ["Tout à l'heure", 'part de un son de', 'vas-y'])
    assert.deepEqual(await trip(text), {intent: {intent: 'inconnu'}, say: UNCLEAR, model: DEFAULT_MODELS[0]}, text);
  for (const text of ['Je pars de Paris et je rejoins mes potes à São Paulo.', 'Je pars de Paris, je finis en samba, en passant par la drill UK.', 'du rap au jazz', 'un truc pour courir'])
    assert.equal((await trip(text)).intent.intent, 'plan', text);
});

test("sans outil, une promesse que rien ne tiendra devient une demande de précision", async () => {
  const {UNCLEAR} = await import('../src/voice/brain.ts');
  const promise = await createBrain({apiKey: 'k', fetcher: gemini(() => say("Tu veux une sélection pour cette fin de nuit ? J'ouvre tes playlists pour t'accompagner.")).fetcher}).understand({text: "Tout à l'heure"});
  assert.deepEqual(promise.intent, {intent: 'inconnu'}); assert.equal(promise.say, UNCLEAR);
  const chat = await createBrain({apiKey: 'k', fetcher: gemini(() => say('Je ne connais pas la météo, mais dis-moi ce que tu veux écouter.')).fetcher}).understand({text: 'il fait quel temps'});
  assert.equal(chat.say, 'Je ne connais pas la météo, mais dis-moi ce que tu veux écouter.');
});

test('un voyage coupé avant la destination : on demande jusqu’où, on ne devine pas', async () => {
  const {WHERE_TO} = await import('../src/voice/brain.ts');
  const guess = gemini(() => call('trajet', {from: 'Paradono', to: 'rap français'})).fetcher;
  const cut = await createBrain({apiKey: 'k', fetcher: guess}).understand({text: 'fais-moi une playlist qui part de Paradono by Lau, la musique que je viens de mettre, et qui aille'});
  assert.deepEqual(cut.intent, {intent: 'inconnu'}); assert.equal(cut.say, WHERE_TO);
  const until = await createBrain({apiKey: 'k', fetcher: guess}).understand({text: "je pars de Paris et je vais jusqu'à"});
  assert.equal(until.say, WHERE_TO);
  const whole = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'rap parisien', to: 'samba'})).fetcher}).understand({text: 'Je pars de Paris et je rejoins mes potes à São Paulo.'});
  assert.equal(whole.intent.intent, 'plan');
});

test('un nom complété par le modèle reste un trajet ; un modèle lent est réessayé, un modèle saturé non', async () => {
  const aya = await createBrain({apiKey: 'k', fetcher: gemini(() => call('trajet', {from: 'rap français', to: 'Aya Nakamura'})).fetcher}).understand({text: 'mets Aya'});
  assert.equal(aya.intent.intent, 'plan');
  let calls = 0;
  const slowThenOk = (async (url: string) => { calls++; if (calls === 1) throw Object.assign(new Error('The operation was aborted due to timeout'), {name: 'TimeoutError'}); return Response.json({candidates: [{content: {role: 'model', parts: [{functionCall: {name: 'fredonner', args: {}}}]}}]}); }) as unknown as typeof fetch;
  const out = await createBrain({apiKey: 'k', fetcher: slowThenOk, models: ['rapide', 'solide']}).understand({text: 'c est quoi cette musique'});
  assert.equal(out.model, 'rapide'); assert.equal(calls, 2);
});

test('réponses gardées : la même demande ne rappelle pas le modèle ; un quota dépassé ne brûle pas le modèle de secours', async () => {
  const store = new Map<string, any>();
  const cache = {get: (k: string) => store.get(k), set: (k: string, v: any) => { store.set(k, v); }};
  const {fetcher, seen} = gemini(() => call('trajet', {from: 'rap parisien', to: 'samba'}));
  const brain = createBrain({apiKey: 'k', fetcher, cache, now: () => new Date('2026-11-29T14:00:00')});
  const first = await brain.understand({text: 'Je pars de Paris, je finis en samba.', tastes: {genres: ['Rap français']}});
  const again = await brain.understand({text: 'je pars de paris je finis en samba', tastes: {genres: ['Rap français']}});
  assert.equal(seen.length, 1); assert.deepEqual(again.intent, first.intent); assert.equal(again.model, 'gardé');
  await brain.understand({text: 'Je pars de Paris, je finis en samba.', tastes: {genres: ['Jazz']}}); // autres goûts : autre réponse possible
  assert.equal(seen.length, 2);
  // « Je n'ai pas compris » n'est pas gardé.
  const vague = gemini(() => say('Dis-moi ce que tu veux écouter.'));
  const b2 = createBrain({apiKey: 'k', fetcher: vague.fetcher, cache});
  await b2.understand({text: 'hein quoi comment'}); await b2.understand({text: 'hein quoi comment'});
  assert.equal(vague.seen.length, 2);
  // 429 sur le premier modèle : pas d'appel au second.
  const quota = gemini(() => 429);
  await assert.rejects(createBrain({apiKey: 'k', fetcher: quota.fetcher, models: ['a1b', 'b2c']}).understand({text: 'Je pars de Paris, je finis en samba.'}), /model_429/);
  assert.deepEqual(quota.seen.map(s => s.model), ['a1b']);
});

test('thèmes et univers : ce que la carte ne connaît pas devient une playlist sur ce thème, pas un voyage', async () => {
  const onMap = (term: string) => /samba|rap|jazz|stromae|pause acoustique/i.test(term);
  // Dit en clair : sans le modèle.
  const none = gemini(() => 429);
  const isTheme = (term: string) => /^(?:ghibli|studio ghibli)$/i.test(term);
  const local = await createBrain({apiKey: 'k', fetcher: none.fetcher, onMap, isTheme}).understand({text: 'Fais-moi une playlist Ghibli.'});
  assert.deepEqual(local.intent, {intent: 'conseil', envie: 'Ghibli'}); assert.equal(none.seen.length, 0);
  // Un terme que la carte connaît reste l'affaire du modèle.
  const known = gemini(() => call('trajet', {from: 'rap français', to: 'samba'}));
  assert.equal((await createBrain({apiKey: 'k', fetcher: known.fetcher, onMap}).understand({text: 'Fais-moi une playlist samba.'})).intent.intent, 'plan');
  assert.equal(known.seen.length, 1);
  // Le modèle invente un voyage vers un univers hors carte : playlist sur ce thème.
  const trip = gemini(() => call('trajet', {from: 'Pause acoustique', to: 'studio Ghibli'}));
  const out = await createBrain({apiKey: 'k', fetcher: trip.fetcher, onMap}).understand({text: 'je veux me faire une playlist, des sons posés, tu vois un peu le studio Ghibli'});
  assert.deepEqual(out.intent, {intent: 'conseil', envie: 'studio Ghibli'});
  // Modèle en panne, thème dit en clair mais connu de la carte : des propositions sur ce thème plutôt qu'une erreur.
  const down = gemini(() => 429);
  assert.deepEqual((await createBrain({apiKey: 'k', fetcher: down.fetcher, onMap}).understand({text: 'Mets-moi du Stromae.'})).intent, {intent: 'conseil', envie: 'Stromae'});
  // Sans carte (onMap absent) : rien ne change.
  const plain = gemini(() => call('trajet', {from: 'rap français', to: 'studio Ghibli'}));
  assert.equal((await createBrain({apiKey: 'k', fetcher: plain.fetcher}).understand({text: 'emmène-moi du rap français vers le studio Ghibli'})).intent.intent, 'plan');
});

test('un univers cité dans une phrase d’humeur est la demande, s’il est un thème de playlists absent de la carte', async () => {
  const none = gemini(() => call('trajet', {from: 'Pop', to: 'Pause acoustique'}));
  const options = {apiKey: 'k', fetcher: none.fetcher, onMap: (t: string) => /rap|samba|pause acoustique|pop/i.test(t), isTheme: (t: string) => ['studio ghibli', 'ghibli', 'rap', 'habitude'].includes(t)};
  const out = await createBrain(options).understand({text: 'je suis dans un mood un peu calme, je veux des sons posés, un peu comme le studio Ghibli tu vois'});
  assert.deepEqual(out.intent, {intent: 'conseil', envie: 'studio Ghibli'}); assert.equal(none.seen.length, 0);
  // Un style de la carte après « genre » reste au modèle.
  assert.equal((await createBrain(options).understand({text: 'un truc calme genre rap pour ce soir'})).intent.intent, 'plan');
});

test('pitch : les deux phrases dites à l’agent se comprennent sans le modèle', async () => {
  const none = gemini(() => 429);
  const onMap = (t: string) => ['sao paulo', 'paris', 'samba', 'jazz', 'mc menor jp', 'damso'].includes(t);
  const brain = createBrain({apiKey: 'k', fetcher: none.fetcher, onMap, zoneOfArtist: n => (/^damso$/i.test(n) ? 'Rap français' : null)});
  // Étape 3, avec ses déformations de transcription (la deuxième a été entendue telle quelle pendant la revue du fil).
  for (const said of ['Qui est l’artiste underground de ce trajet ?', 'ce qui l’artiste peut tourner du trajet', 'c’est qui l’artiste là ?', 'Qui est l’artiste on the ground de ce trajet ?', 'qui est le chanteur underground du voyage'])
    assert.deepEqual((await brain.understand({text: said})).intent, {intent: 'fiche'}, said);
  // Étape 2, et l'ancienne phrase de démo.
  assert.deepEqual((await brain.understand({text: 'Fais-moi une playlist pour mon voyage à São Paulo.'})).intent, {intent: 'plan', from: null, via: [], to: 'São Paulo', avoid: []});
  assert.deepEqual((await brain.understand({text: 'Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage.'})).intent, {intent: 'plan', from: 'Paris', via: [], to: 'São Paulo', avoid: []});
  assert.deepEqual((await brain.understand({text: 'Fais-moi une playlist qui va jusqu’à MC Menor JP.'})).intent, {intent: 'plan', from: null, via: [], to: 'MC Menor JP', avoid: []});
  assert.equal(none.seen.length, 0);
});

test('pitch : ce que le modèle doit trancher lui reste, et sa panne ne laisse pas un voyage sans réponse', async () => {
  const onMap = (t: string) => ['sao paulo', 'paris', 'samba', 'jazz', 'damso'].includes(t);
  const base = {apiKey: 'k', onMap, zoneOfArtist: (n: string) => (/^damso$/i.test(n) ? 'Rap français' : null), places: [{city: 'Londres', country: 'Royaume-Uni'}] as never};
  const asked = async (text: string) => { const g = gemini(() => say('ok')); await createBrain({...base, fetcher: g.fetcher}).understand({text}); return g.seen.length; };
  // Un artiste nommé, un lieu à traduire, un départ flou, une humeur, une question générale : un appel au modèle.
  for (const text of ['Qui est l’artiste Damso ?', 'Emmène-moi à Londres.', 'Je pars de chez moi et je vais jusqu’à la samba.', 'Un voyage tout calme vers la samba.', 'Qui est l’artiste le plus connu du Royaume-Uni ?', 'Fais-moi un trajet avec l’artiste Damso.'])
    assert.equal(await asked(text), 1, text);
  // Modèle en panne : le voyage est lu sur place, même si la carte ne connaît pas encore la destination.
  const down = gemini(() => 429);
  assert.deepEqual((await createBrain({...base, fetcher: down.fetcher}).understand({text: 'Emmène-moi à Londres.'})).intent, {intent: 'plan', from: null, via: [], to: 'Londres', avoid: []});
  // … mais une phrase sans voyage ni thème reste une erreur (l'appelant garde son analyse).
  await assert.rejects(createBrain({...base, fetcher: gemini(() => 429).fetcher}).understand({text: 'Raconte-moi une blague.'}), /model_429/);
});

test('revue du 29 nov. : politesse, ville traduite et question sans fiche', async () => {
  const onMap = (t: string) => /^(?:samba|rap francais|paris|jazz)$/.test(t);
  const isTheme = (t: string) => /^(?:ghibli|disney)$/i.test(t);
  // « s'il te plaît » n'est pas un thème : le modèle décide (ici il demande de préciser).
  const polite = gemini(() => say('Dis-moi ce que tu veux écouter.'));
  await createBrain({apiKey: 'k', fetcher: polite.fetcher, onMap, isTheme}).understand({text: 'Fais-moi une playlist s’il te plaît.'});
  assert.equal(polite.seen.length, 1);
  // Une ville que le modèle traduit en style absent de la carte reste un voyage : « J-pop » n'a pas été prononcé.
  const tokyo = gemini(() => call('trajet', {from: 'rap français', to: 'J-pop'}));
  assert.equal((await createBrain({apiKey: 'k', fetcher: tokyo.fetcher, onMap, isTheme}).understand({text: 'Fais-moi un voyage de Paris à Tokyo.'})).intent.intent, 'plan');
});

test('univers dans une phrase d’humeur : « une playlist Ghibli calme » est une playlist Ghibli, un mot banal ne l’est pas', async () => {
  const onMap = (t: string) => /^(?:rap|samba|pop|pause acoustique)$/.test(t);
  const isTheme = (t: string) => ['ghibli', 'studio ghibli', 'habitude', 'truc', 'naruto'].includes(t);
  const run = async (text: string) => { const g = gemini(() => call('trajet', {from: 'Pop', to: 'Pause acoustique'})); const out = await createBrain({apiKey: 'k', fetcher: g.fetcher, onMap, isTheme}).understand({text}); return {intent: out.intent, calls: g.seen.length}; };
  assert.deepEqual(await run('Fais-moi une playlist Ghibli calme.'), {intent: {intent: 'conseil', envie: 'Ghibli'}, calls: 0});
  assert.deepEqual(await run('un truc posé pour ce soir, genre Naruto tu vois'), {intent: {intent: 'conseil', envie: 'Naruto'}, calls: 0});
  // « comme d'habitude », « genre un truc » : des mots banals, le modèle décide. Sans humeur dans la phrase non plus.
  assert.equal((await run('mets-moi un truc calme comme d’habitude')).calls, 1);
  assert.equal((await run('un son tranquille genre un truc doux')).calls, 1);
  assert.equal((await run('des sons comme le studio Ghibli')).calls, 1);
});

test('modèle muet : tous essais confondus, le secours local arrive avant que la page n’abandonne', async () => {
  // Un modèle qui ne répond jamais : la requête ne finit qu'à son délai.
  const seen: string[] = [];
  const fetcher = ((url: string, init: any) => new Promise((_, reject) => {
    seen.push(String(url));
    init?.signal?.addEventListener('abort', () => reject(Object.assign(new Error('délai'), {name: 'TimeoutError'})));
  })) as unknown as typeof fetch;
  // Les délais d'AbortSignal.timeout ne retiennent pas le processus : un minuteur tient la boucle le temps du test.
  const alive = setInterval(() => {}, 50), started = Date.now();
  try {
    const out = await createBrain({apiKey: 'k', fetcher, models: ['a1b', 'b2c'], timeoutMs: 400, budgetMs: 700}).understand({text: 'j’ai le moral à zéro, fais-moi une playlist qui remonte'});
    assert.equal(out.model, 'table'); assert.equal(out.intent.intent, 'plan');
    assert.ok(Date.now() - started < 1100, `secours rendu en ${Date.now() - started} ms`);
    assert.ok(seen.length <= 2, `${seen.length} essais`);
  } finally { clearInterval(alive); }
});

test('une réponse lue sur place n’est pas gardée : une règle corrigée ne reste pas masquée', async () => {
  const store = new Map<string, any>();
  const cache = {get: (k: string) => store.get(k), set: (k: string, v: any) => { store.set(k, v); }};
  const none = gemini(() => 429);
  const brain = createBrain({apiKey: 'k', fetcher: none.fetcher, cache, onMap: t => t === 'sao paulo'});
  assert.equal((await brain.understand({text: 'Fais-moi une playlist pour mon voyage à São Paulo.'})).model, 'local');
  assert.equal((await brain.understand({text: 'Qui est l’artiste underground de ce trajet ?'})).model, 'local');
  assert.equal(store.size, 0);
});

test('« mets-moi du Stromae » : un artiste de la carte se comprend sans le modèle', async () => {
  const none = gemini(() => 429);
  const brain = createBrain({apiKey: 'k', fetcher: none.fetcher, zoneOfArtist: n => (/^(?:stromae|daft punk)$/i.test(n) ? 'Pop' : null), onMap: () => false});
  assert.deepEqual((await brain.understand({text: 'Mets-moi du Stromae.'})).intent, {intent: 'conseil', envie: 'Stromae'});
  assert.deepEqual((await brain.understand({text: 'Fais-moi une playlist Daft Punk'})).intent, {intent: 'conseil', envie: 'Daft Punk'});
  assert.equal(none.seen.length, 0);
  // Un voyage vers cet artiste reste un voyage, et un inconnu reste au modèle.
  const asked = gemini(() => say('ok'));
  await createBrain({apiKey: 'k', fetcher: asked.fetcher, zoneOfArtist: () => null, onMap: () => false}).understand({text: 'Mets-moi du Zorglub.'});
  assert.equal(asked.seen.length, 1);
});

// Demande de Nicolas (29 nov., clés Gemini à court de quota) : le modèle du poste (`claude -p`) prend le relais.
test('modèle du poste : dès que Gemini refuse, il répond avec la même consigne et les mêmes outils ; Gemini reste au repos', async () => {
  let clockMs = Date.parse('2026-11-29T14:00:00');
  const asked: {system: string; input: string}[] = [];
  const local = async (system: string, input: string) => { asked.push({system, input}); return '{"outil": "trajet", "arguments": {"from": "techno", "to": "pause acoustique", "minutes": 40}}'; };
  const quota = gemini(() => 429);
  const brain = createBrain({apiKey: 'k', fetcher: quota.fetcher, local, localName: 'claude sonnet', now: () => new Date(clockMs)});
  const first = await brain.understand({text: 'emmène-moi de la techno berlinoise vers quelque chose de plus posé, quarante minutes'});
  assert.equal(first.model, 'claude sonnet');
  assert.equal(first.intent.intent, 'plan'); assert.equal((first.intent as any).minutes, 40);
  assert.equal(quota.seen.length, 1, 'un seul essai de Gemini, pas de second modèle');
  // La consigne est la même, suivie du mode d'emploi des outils ; l'entrée porte la phrase.
  assert.match(asked[0].system, /Outils :\n- trajet : /); assert.match(asked[0].system, /\{"outil": "<nom de l'outil>"/);
  assert.match(asked[0].input, /techno berlinoise/);
  // Pendant le repos (dix minutes après un quota dépassé), Gemini n'est plus appelé du tout.
  clockMs += 5 * 60_000;
  await brain.understand({text: 'fais-moi glisser du jazz vers la bossa, une heure'});
  assert.equal(quota.seen.length, 1); assert.equal(asked.length, 2);
  // Après le repos, il est réessayé une fois.
  clockMs += 6 * 60_000;
  await brain.understand({text: 'un voyage du reggae vers le dub, vingt minutes'});
  assert.equal(quota.seen.length, 2);
});

test('modèle du poste : sans clé Gemini il répond seul ; Gemini en forme, il n’est jamais appelé', async () => {
  let calls = 0;
  const local = async () => { calls++; return 'Voilà : {"outil": "conseiller", "arguments": {"envie": "des découvertes"}} (fin)'; };
  const alone = await createBrain({apiKey: '', local, localName: 'claude sonnet'}).understand({text: 'fais-moi découvrir des trucs'});
  assert.deepEqual(alone.intent, {intent: 'conseil', envie: 'des découvertes'}); assert.equal(alone.model, 'claude sonnet'); assert.equal(calls, 1);
  const fine = gemini(() => call('conseiller', {envie: 'du récent'}));
  const out = await createBrain({apiKey: 'k', fetcher: fine.fetcher, local}).understand({text: 'propose-moi du récent'});
  assert.equal(out.model !== 'claude sonnet' && calls === 1, true);
});

test('modèle du poste : question sur un artiste en deux temps, les faits lui reviennent en clair', async () => {
  const inputs: string[] = [];
  const local = async (_system: string, input: string) => { inputs.push(input); return inputs.length === 1 ? '{"outil": "question_artiste", "arguments": {"artiste": "Damso"}}' : '{"texte": "Damso est un rappeur belge né à Kinshasa."}'; };
  const fiche = {artistId: '9197980', name: 'Damso', country: 'Belgique', bio20s: 'Damso est un rappeur belge né à Kinshasa.', human: true as const, sources: ['https://www.wikidata.org/wiki/Q26255308']};
  const out = await createBrain({apiKey: '', local, localName: 'claude sonnet', lookupArtist: async () => fiche as never}).understand({text: 'il vient d’où Damso ?'});
  assert.equal(out.intent.intent, 'question'); assert.equal((out.intent as any).artistId, '9197980');
  assert.equal(out.say, 'Damso est un rappeur belge né à Kinshasa.');
  assert.match(inputs[1], /Tu as choisi l'outil question_artiste/); assert.match(inputs[1], /Résultat de l'outil question_artiste :/); assert.match(inputs[1], /Kinshasa/);
});

test('modèle du poste : une réponse sans forme valable ne passe pas, les secours locaux restent', async () => {
  const quota = gemini(() => 429);
  const junk = async () => '{"outil": "supprimer_tout", "arguments": {}}';
  // Une humeur : la table répond quand même.
  const mood = await createBrain({apiKey: 'k', fetcher: quota.fetcher, local: junk}).understand({text: 'j’ai le moral à zéro, fais-moi une playlist qui remonte'});
  assert.equal(mood.model, 'table');
  // Le modèle du poste en panne (commande absente, délai) : même repli, et l'erreur de Gemini remonte quand rien ne va.
  const down = async () => { throw new Error('claude_trop_lent'); };
  await assert.rejects(createBrain({apiKey: 'k', fetcher: gemini(() => 429).fetcher, local: down}).understand({text: 'raconte-moi une blague'}), /model_429/);
});

test('modèle du poste : quand plusieurs se relaient (Antigravity puis Claude), la réponse dit lequel a parlé', async () => {
  const answer = '{"outil": "conseiller", "arguments": {"envie": "des découvertes"}}';
  const named = await createBrain({apiKey: '', local: async () => ({text: answer, model: 'antigravity'}), localName: 'claude sonnet'}).understand({text: 'fais-moi découvrir des trucs'});
  assert.deepEqual(named.intent, {intent: 'conseil', envie: 'des découvertes'});
  assert.equal(named.model, 'antigravity');
  // Un modèle qui rend son texte seul garde le nom donné à la création.
  const plain = await createBrain({apiKey: '', local: async () => answer, localName: 'claude sonnet'}).understand({text: 'fais-moi découvrir des choses'});
  assert.equal(plain.model, 'claude sonnet');
});

test('annonce d’un air prise pour une question sur l’artiste par le modèle : corrigée en air à fredonner', async () => {
  const ficheBrain = createBrain({apiKey: '', local: async () => '{"outil": "fiche_courante", "arguments": {}}'});
  const context = {current: {title: 'Menina de Vermelho', artist: 'MC Menor JP', artistId: 286253401}};
  for (const said of ['Ok c\'est quoi ce son et c\'est ça', 'ok je me souviens plus trop de ce son qu\'il fait et c\'est', 'Je ne me rappelle plus trop du son, le son', 'ok c\'est quoi déjà ce son qui fait']) {
    const out = await ficheBrain.understand({text: said, context});
    assert.deepEqual(out.intent, {intent: 'hum'}, said);
  }
  // Une vraie question sur l'artiste reste une fiche.
  for (const said of ['c\'est qui ça je connais pas trop ce son', 'ouais je me demande c\'est qui cet artiste je le connais pas']) {
    assert.deepEqual((await ficheBrain.understand({text: said, context})).intent, {intent: 'fiche'}, said);
  }
});

test('onglet du pitch : la phrase de scène de Nicolas rend le voyage vers São Paulo, sans modèle ni réponse gardée ; ailleurs, rien ne change', async () => {
  const said = 'du coup là je suis à Charles de Gaulle je pars pour le Brésil et j\'aimerais bien me mettre dans le mood avec une petite playlist qui suit un peu mon trajet vu que je fais une escale au UK donc je commence par un peu de variété française puis tu m\'enchaînes sur de la drill UK et tu me finis sur de la funk brésilienne énergétique';
  let asked = 0;
  const kept = new Map<string, never>();
  const brain = createBrain({apiKey: '', local: async () => { asked++; return '{"outil": "conseiller", "arguments": {"envie": "funk brésilienne"}}'; }, cache: {get: k => kept.get(k), set: (k, v) => { kept.set(k, v as never); }}});
  // Hors de l'onglet du pitch : le modèle répond comme avant, et sa réponse est gardée.
  assert.equal((await brain.understand({text: said})).intent.intent, 'conseil'); assert.equal(asked, 1);
  // Dans l'onglet du pitch : le voyage, même si une autre réponse est gardée pour cette phrase.
  const out = await brain.understand({text: said, pitch: true});
  assert.deepEqual(out.intent, {intent: 'plan', from: null, via: [], to: 'São Paulo', avoid: []}); assert.equal(out.model, 'local'); assert.equal(asked, 1);
  // Dans l'onglet du pitch, une autre demande suit le chemin habituel.
  assert.equal((await brain.understand({text: 'fais-moi une playlist de jazz pour aller à Tokyo', pitch: true})).intent.intent, 'conseil');
});

test('onglet du pitch : « dis-m\'en plus sur cet artiste » ouvre la fiche sans modèle ; une question précise et le reste de l\'appli ne changent pas', async () => {
  let asked = 0;
  const brain = createBrain({apiKey: '', local: async () => { asked++; return '{"outil": "conseiller", "arguments": {"envie": "pop"}}'; }});
  for (const said of ['ok dis-moi en plus sur cet artiste gros', 'parle-moi de cette artiste', 'vas-y c\'est qui elle', 'tu peux me présenter cette chanteuse', 'donne-moi plus de détails sur cet artiste']) {
    const out = await brain.understand({text: said, pitch: true});
    assert.deepEqual(out.intent, {intent: 'fiche'}, said); assert.equal(out.model, 'local', said);
  }
  assert.equal(asked, 0);
  // Une question précise part au modèle, comme avant.
  await brain.understand({text: 'dis-moi quel âge a cet artiste', pitch: true}); assert.equal(asked, 1);
  // Hors de l'onglet du pitch, la phrase suit le chemin habituel.
  await brain.understand({text: 'ok dis-moi en plus sur cet artiste gros'}); assert.equal(asked, 2);
});
