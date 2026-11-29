// La voix branchée dans la réplique (public/voice/socle.js, lot « voix », ticket #15), testée sous Node sans navigateur :
// le maintien du volume de la musique (makeDucker, avec une horloge factice) et les fins de parcours de l'agent
// (wireAgent, avec un faux dz.agent et les fonctions de voice.js remplacées).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// socle.js importe '/voice/voice.js' (chemin du serveur) : on le fait pointer vers public/.
const publicDir = new URL('../public/', import.meta.url).href;
const brandDir = new URL('../../brand/', import.meta.url).href; // /brand/ est servi depuis le kit de marque du dépôt
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
    if (specifier.startsWith('/brand/')) return { url: ${JSON.stringify(brandDir)} + specifier.slice(7), shortCircuit: true };
    if (/^\\/(voice|hum)\\//.test(specifier)) return { url: ${JSON.stringify(publicDir)} + specifier.slice(1), shortCircuit: true };
    return next(specifier, context);
  }`)}`);

// --- Un DOM minimal : ce que voice.js et socle.js touchent ---
const events = new EventTarget();
globalThis.window = globalThis;
globalThis.dispatchEvent = events.dispatchEvent.bind(events);
globalThis.addEventListener = events.addEventListener.bind(events);
globalThis.removeEventListener = events.removeEventListener.bind(events);
globalThis.location = { hash: '#/' };
const docEvents = new EventTarget();
const bodyClasses = new Set();
const node = () => ({ dataset: {}, setAttribute() {}, append() {}, classList: { add() {}, remove() {}, contains: () => false } });
let toastNode = null;
globalThis.document = {
  dispatchEvent: docEvents.dispatchEvent.bind(docEvents),
  addEventListener: docEvents.addEventListener.bind(docEvents),
  removeEventListener: docEvents.removeEventListener.bind(docEvents),
  createElement: () => node(),
  querySelector: (sel) => (sel === '.vx-toast' ? toastNode : null),
  body: { classList: { contains: (c) => bodyClasses.has(c) }, append(n) { toastNode = n; } },
};

const { voice } = await import('/voice/voice.js');
const { makeDucker, wireAgent, music, createHumCap, ficheEyebrow, asksWhatPlays } = await import('../public/voice/socle.js');

// --- Une horloge factice : le temps n'avance que par advance(ms) ---
function fakeClock() {
  let t = 0, seq = 0;
  const timers = new Map();
  const add = (fn, ms, every) => { const id = ++seq; timers.set(id, { fn, at: t + ms, ms, every }); return id; };
  return {
    now: () => t,
    every: (fn, ms) => add(fn, ms, true), after: (fn, ms) => add(fn, ms, false),
    stopEvery: (id) => timers.delete(id), cancel: (id) => timers.delete(id),
    advance(ms) {
      const end = t + ms;
      for (;;) {
        let next = null;
        for (const [id, timer] of timers) if (timer.at <= end && (!next || timer.at < next[1].at)) next = [id, timer];
        if (!next) break;
        const [id, timer] = next;
        t = timer.at;
        if (timer.every) timer.at += timer.ms; else timers.delete(id);
        timer.fn();
      }
      t = end;
    },
  };
}
const near = (a, b, msg) => assert.ok(Math.abs(a - b) < 0.011, `${msg ?? ''} : ${a} au lieu de ${b}`);

test('makeDucker : la musique glisse à 15 %, puis revient à son volume 450 ms après la dernière raison', () => {
  const clock = fakeClock(), audio = { volume: 0.8 };
  const d = makeDucker({ audio, clock });
  d.hold('agent', true);
  clock.advance(350);
  near(audio.volume, 0.15, 'baissée');
  d.hold('agent', false);
  clock.advance(400);
  near(audio.volume, 0.15, 'pas encore remontée');
  clock.advance(50 + 700);
  near(audio.volume, 0.8, 'rendue');
});

test('makeDucker : tant qu’une raison tient, un volume remonté par le socle est rebaissé, puis rendu à la fin', () => {
  const clock = fakeClock(), audio = { volume: 0.2 }; // le socle a déjà baissé à 0,2 en ouvrant l'agent
  const d = makeDucker({ audio, clock });
  d.hold('agent', true);
  clock.advance(400);
  audio.volume = 1; d.onVolumeChange(); // le socle remet le volume d'avant en fermant l'agent
  near(audio.volume, 0.15, 'rebaissée tout de suite');
  d.hold('agent', false);
  clock.advance(450 + 700);
  near(audio.volume, 1, 'le plus haut volume vu est rendu');
});

test('makeDucker : le socle qui remonte le volume pendant la descente n’est pas écrasé en silence, le garde le note', () => {
  const clock = fakeClock(), audio = { volume: 0.2 };
  const d = makeDucker({ audio, clock });
  d.hold('agent', true);
  clock.advance(100);
  audio.volume = 1; // pendant le glissement
  clock.advance(300);
  near(audio.volume, 0.15, 'rebaissée par le garde');
  d.hold('agent', false);
  clock.advance(450 + 700);
  near(audio.volume, 1, 'et le volume du socle est rendu (avant : 0,2)');
});

test('makeDucker : une raison qui revient pendant le délai de 450 ms garde la musique basse, sans aller-retour', () => {
  const clock = fakeClock(), audio = { volume: 0.7 };
  const d = makeDucker({ audio, clock });
  d.hold('voice', true); clock.advance(350);
  d.hold('voice', false); clock.advance(200);
  d.hold('answer-1', true);
  let max = 0;
  for (let i = 0; i < 20; i++) { clock.advance(50); max = Math.max(max, audio.volume); }
  near(max, 0.15, 'jamais remontée');
  d.hold('answer-1', false); clock.advance(450 + 700);
  near(audio.volume, 0.7, 'rendue');
});

test('makeDucker : rebaissée en pleine remontée, la musique revient ensuite au volume d’origine, pas à mi-chemin', () => {
  const clock = fakeClock(), audio = { volume: 1 };
  const d = makeDucker({ audio, clock });
  d.hold('agent', true); clock.advance(350);
  d.hold('agent', false); clock.advance(450 + 300); // à mi-remontée
  assert.ok(audio.volume > 0.3 && audio.volume < 0.9, `à mi-chemin : ${audio.volume}`);
  d.hold('agent', true); clock.advance(350);
  near(audio.volume, 0.15, 'rebaissée');
  d.hold('agent', false); clock.advance(450 + 700);
  near(audio.volume, 1, 'volume d’origine');
});

test('makeDucker : la remontée va au bout même si la fiche « son trouvé » a remis le volume à 0 pour son fondu', () => {
  const clock = fakeClock(), audio = { volume: 0.9 };
  const d = makeDucker({ audio, clock });
  d.hold('agent', true); clock.advance(350);
  d.hold('agent', false); clock.advance(450 + 60);
  audio.volume = 0; // found.js part de 0
  clock.advance(700);
  near(audio.volume, 0.9, 'rendue');
});

test('makeDucker : musique déjà basse, ou pas d’audio du tout : rien ne bouge et rien ne casse', () => {
  const clock = fakeClock(), audio = { volume: 0.1 };
  const d = makeDucker({ audio, clock });
  d.hold('agent', true); clock.advance(500); near(audio.volume, 0.1);
  d.hold('agent', false); clock.advance(2000); near(audio.volume, 0.1);
  const none = makeDucker({ audio: () => null, clock });
  none.hold('agent', true); none.onVolumeChange(); none.hold('agent', false); clock.advance(2000);
  assert.equal(none.ducked, false);
});

// --- wireAgent : un faux dz.agent ---
function fakeDz({ current = null, playing = false } = {}) {
  const on = { open: [], close: [], done: [], refine: [] };
  const log = [];
  const agent = {
    isOpen: false,
    on: (event, fn) => { (on[event] ||= []).push(fn); },
    state: (name, text) => log.push(['state', name, text]),
    level() {},
    close() { if (!agent.isOpen) return; agent.isOpen = false; log.push(['close']); on.close.forEach((fn) => fn()); },
    found(tracks) { log.push(['found', tracks]); agent.close(); return Promise.resolve(null); },
    open() { agent.isOpen = true; return Promise.all(on.open.map((fn) => fn())); },
  };
  const dz = { agent, current: () => current, isPlaying: () => playing, navigate: (hash) => log.push(['navigate', hash]) };
  wireAgent(dz);
  return { dz, agent, log, said: () => log.filter((e) => e[0] === 'state' && (e[1] === 'parle' || e[1] === 'repond')).map((e) => e[2]) };
}
const deferred = () => { let resolve, reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };
const wav = (seconds) => ({ size: 44 + seconds * 24000 * 2 });
const tick = () => new Promise((r) => setTimeout(r, 0));

/** Remplace les fonctions de voice.js le temps d'un test. */
function stubVoice(stubs) {
  const saved = {};
  for (const [k, v] of Object.entries({ stop() {}, say: async () => ({ cancelled: false }), ...stubs })) { saved[k] = voice[k]; voice[k] = v; }
  return () => Object.assign(voice, saved);
}

test('wireAgent : une question reçoit sa réponse, dite puis le rideau se ferme, et la musique est rendue', async () => {
  const spoken = [];
  const restore = stubVoice({
    listen: async () => ({ text: 'Il fait quel style ?', words: [], wav: wav(2), speechEnd: 1.5 }),
    understand: async () => ({ intent: { intent: 'question', answer: 'Du jazz brésilien.' }, say: '' }),
    say: async (text) => { spoken.push(text); assert.ok(music.reasons.includes('agent'), 'musique tenue pendant la réponse'); return {}; },
  });
  try {
    const { agent, log, said } = fakeDz();
    await agent.open();
    assert.deepEqual(spoken, ['Du jazz brésilien.']);
    assert.ok(said().includes('Du jazz brésilien.'));
    assert.equal(log.at(-1)[0], 'close');
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : le modèle ne choisit rien et ne dit rien : l’agent le dit, au lieu de se fermer en silence', async () => {
  const spoken = [];
  const restore = stubVoice({
    listen: async () => ({ text: 'Blablabla', words: [], wav: wav(2), speechEnd: 1 }),
    understand: async () => ({ intent: { intent: 'inconnu' }, say: '' }),
    say: async (text) => { spoken.push(text); return {}; },
  });
  try {
    const { agent } = fakeDz();
    await agent.open();
    assert.equal(spoken.length, 1);
    assert.match(spoken[0], /pas compris/);
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : la voix en panne au moment de répondre : la réponse reste affichée, la musique est rendue', async () => {
  const restore = stubVoice({
    listen: async () => ({ text: 'Il ressemble à qui ?', words: [], wav: wav(2), speechEnd: 1 }),
    understand: async () => ({ intent: { intent: 'question', answer: 'À Milton Nascimento.' }, say: '' }),
    say: async () => { throw new Error('voice_say_failed'); },
  });
  try {
    const { agent, said, log } = fakeDz();
    await agent.open();
    assert.equal(said().at(-1), 'À Milton Nascimento.');
    assert.ok(agent.isOpen, 'rideau toujours ouvert, la réponse se lit');
    assert.ok(!log.some((e) => e[0] === 'close'));
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : micro refusé : le message s’affiche, la musique est rendue', async () => {
  const restore = stubVoice({ listen: async () => { throw Object.assign(new Error('refusé'), { name: 'NotAllowedError' }); } });
  try {
    const { agent, said } = fakeDz();
    await agent.open();
    assert.match(said().at(-1), /Autorise le micro/);
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : transcription ou modèle en panne (understand rend null) : un message dit, rideau fermé ensuite', async () => {
  const spoken = [];
  const restore = stubVoice({
    listen: async () => ({ text: 'Joue un truc', words: [], wav: wav(2), speechEnd: 1 }),
    understand: async () => null,
    say: async (text) => { spoken.push(text); return {}; },
  });
  try {
    const { agent } = fakeDz();
    await agent.open();
    assert.match(spoken[0], /pas pu réfléchir/);
    assert.equal(agent.isOpen, false);
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : « c’est qui ? » sans titre en cours : la phrase reste dans le rideau pendant qu’elle est dite', async () => {
  const spoken = [];
  const restore = stubVoice({
    listen: async () => ({ text: 'C’est qui ?', words: [], wav: wav(2), speechEnd: 1 }),
    understand: async () => ({ intent: { intent: 'fiche' }, say: '' }),
    say: async (text) => { spoken.push(text); return {}; },
  });
  try {
    const { agent, said } = fakeDz();
    await agent.open();
    assert.match(spoken[0], /Lance un titre/);
    assert.match(said().at(-1), /Lance un titre/);
    assert.equal(agent.isOpen, false);
  } finally { restore(); }
});

test('wireAgent : rideau fermé pendant l’écoute : la réponse tardive est oubliée, rien n’est dit', async () => {
  const heard = deferred();
  let understood = 0;
  const spoken = [];
  const restore = stubVoice({
    listen: () => heard.promise,
    understand: async () => { understood++; return { intent: { intent: 'question', answer: 'Trop tard.' }, say: '' }; },
    say: async (text) => { spoken.push(text); return {}; },
  });
  try {
    const { agent } = fakeDz();
    const opened = agent.open();
    await tick();
    agent.close();
    assert.deepEqual(music.reasons, [], 'la fermeture rend la musique');
    heard.resolve({ text: 'Il fait quel style ?', words: [], wav: wav(2), speechEnd: 1 });
    await opened;
    assert.equal(understood, 0);
    assert.deepEqual(spoken, []);
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : rouvert pendant la réflexion : la réponse du premier échange n’est ni dite ni affichée', async () => {
  const first = deferred();
  let calls = 0;
  const spoken = [];
  const restore = stubVoice({
    listen: async () => ({ text: calls === 0 ? 'Première question' : 'Seconde question', words: [], wav: wav(2), speechEnd: 1 }),
    understand: () => (calls++ === 0 ? first.promise : Promise.resolve({ intent: { intent: 'question', answer: 'Seconde réponse.' }, say: '' })),
    say: async (text) => { spoken.push(text); return {}; },
  });
  try {
    const { agent, said } = fakeDz();
    const a = agent.open();
    await tick();
    agent.close();
    await agent.open();
    first.resolve({ intent: { intent: 'question', answer: 'Première réponse.' }, say: '' });
    await a;
    assert.deepEqual(spoken, ['Seconde réponse.']);
    assert.ok(!said().includes('Première réponse.'));
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('wireAgent : fredonnement trop court : la seconde prise garde la musique basse (avant : rendue dès son début)', async () => {
  const takes = [];
  let heldDuringTake = null;
  const restore = stubVoice({
    listen: async (options) => {
      takes.push(options);
      if (takes.length === 1) return { text: '', words: [], wav: wav(3), speechEnd: 0 };
      heldDuringTake = music.reasons.includes('agent');
      return { text: '', words: [], wav: wav(11), speechEnd: 0 };
    },
  });
  // Le lot fredonnement prend la main : on vérifie ce qu'il reçoit, sans appeler /api/hum.
  let received = null;
  const take = (event) => { received = event.detail; event.preventDefault(); };
  window.addEventListener('agent:hum', take);
  try {
    const { agent } = fakeDz();
    await agent.open();
    assert.equal(takes.length, 2);
    assert.equal(takes[1].transcribe, false);
    assert.equal(heldDuringTake, true);
    assert.equal(received.wav.size, wav(11).size);
    assert.deepEqual(music.reasons, []);
  } finally { window.removeEventListener('agent:hum', take); restore(); }
});

test('wireAgent : rideau fermé pendant la seconde prise du fredonnement : rien ne part au lot fredonnement', async () => {
  const take = deferred();
  let n = 0;
  const restore = stubVoice({
    listen: () => (n++ === 0 ? Promise.resolve({ text: '', words: [], wav: wav(3), speechEnd: 0 }) : take.promise),
    stop: () => take.resolve({ text: '', words: [], wav: wav(4), speechEnd: 0 }), // la fermeture coupe le micro
  });
  let sent = 0;
  const count = (event) => { sent++; event.preventDefault(); };
  window.addEventListener('agent:hum', count);
  try {
    const { agent } = fakeDz();
    const opened = agent.open();
    await tick(); await tick();
    assert.equal(n, 2, 'seconde prise en cours');
    agent.close();
    await opened;
    assert.equal(sent, 0);
    assert.deepEqual(music.reasons, []);
  } finally { window.removeEventListener('agent:hum', count); restore(); }
});

test('wireAgent : seconde prise impossible (micro coupé entre-temps) : l’erreur est affichée, plus de rejet perdu', async () => {
  let n = 0;
  const restore = stubVoice({
    listen: async () => { if (n++ === 0) return { text: '', words: [], wav: wav(3), speechEnd: 0 }; throw new Error('micro perdu'); },
  });
  try {
    const { agent, said } = fakeDz();
    await agent.open();
    assert.match(said().at(-1), /indisponible/);
    assert.deepEqual(music.reasons, []);
  } finally { restore(); }
});

test('ficheEyebrow : « Biographie Deezer » seulement pour une vraie biographie Deezer, jamais pour une fiche préparée', () => {
  const gina = { prepared: true, human: true, country: 'Brésil', sources: ['https://pt.wikipedia.org/wiki/Gloria_Groove', 'https://musicbrainz.org/artist/27744d27', 'https://api.deezer.com/artist/13191619/top'] };
  assert.equal(ficheEyebrow(gina), 'Humain vérifié · Brésil');
  assert.equal(ficheEyebrow({ ...gina, prepared: false }), 'Humain vérifié · Brésil', 'une adresse de l’API ne fait pas une biographie');
  assert.equal(ficheEyebrow({ ...gina, human: false }), 'Brésil');
  assert.equal(ficheEyebrow({ country: 'France', sources: ['https://www.deezer.com/artist/27'] }), 'Biographie Deezer · France');
  assert.equal(ficheEyebrow({ catalog: true, sources: [] }), 'Catalogue Deezer');
  assert.equal(ficheEyebrow({ sources: [] }), 'Artiste');
});

// --- Revue du fil de démo : fredonnement coupé seul vers 10 s d'air ---
test('createHumCap : un air sans paroles est annoncé à 3 s, « Terminer » rappelé à 8 s, l’écoute coupée à 10 s', () => {
  const cap = createHumCap({ isHumCue: () => false });
  const steps = [];
  for (let t = 0; t <= 12000; t += 100) { const step = cap.push(0.3, t, { text: '', at: t }); if (step) steps.push([step, t]); }
  assert.deepEqual(steps, [['hum', 3000], ['hint', 8000], ['stop', 10000]]);
});

test('createHumCap : une phrase parlée, ou pas de transcription en direct, n’est jamais coupée', () => {
  const spoken = createHumCap({ isHumCue: () => false }), blind = createHumCap();
  for (let t = 0; t <= 30000; t += 100) {
    assert.equal(spoken.push(0.3, t, { text: 'je pars de Paris et je vais', at: t }), null);
    assert.equal(blind.push(0.3, t, null), null);
    assert.equal(blind.push(0.3, t, { text: '', at: t - 5000 }), null, 'texte en direct trop vieux');
  }
});

test('createHumCap : après « c’est quoi cette musique ? », l’air se compte depuis la fin de la phrase', () => {
  const cap = createHumCap({ isHumCue: (text) => /musique/.test(text) });
  let stop = null;
  for (let t = 0; t <= 20000 && !stop; t += 100) {
    const text = t < 1000 ? '' : t < 3000 ? 'c’est quoi' : 'c’est quoi cette musique ?'; // texte complet reçu à 3 s
    if (cap.push(0.3, t, { text, at: t }) === 'stop') stop = t;
  }
  assert.equal(stop, 3000 - 1200 + 10000); // 1,2 s de retard du texte en direct sur la voix
});

test('createHumCap : silence pendant l’air : rien (l’arrêt au silence de voice.js s’en charge)', () => {
  const cap = createHumCap({ isHumCue: () => false });
  for (let t = 0; t <= 2000; t += 100) cap.push(0.3, t, { text: '', at: t });
  for (let t = 2100; t <= 30000; t += 100) assert.notEqual(cap.push(0, t, { text: '', at: t }), 'stop');
});

// --- Page du voyage : la fiche et les pannes du serveur (pitch, étapes 2 et 3) ---
async function onVoyagePage(heardText, understood, run) {
  const sent = [];
  let understandCalls = 0;
  const restore = stubVoice({
    listen: async () => ({ text: heardText, words: [], wav: wav(2), speechEnd: 1.5 }),
    understand: async () => { understandCalls++; return understood; },
  });
  window.agentVoyage = { send: async (text) => { sent.push(text); return {}; } };
  location.hash = '#/voyage';
  try { const env = fakeDz(); await env.agent.open(); return run({ ...env, sent, understandCalls }); }
  finally { delete window.agentVoyage; location.hash = '#/'; restore(); }
}

test('wireAgent : page du voyage, intention fiche du serveur : l’agent du voyage reçoit « C’est qui ? », pas la phrase abîmée', async () => {
  await onVoyagePage('ce qui l’artiste peut tourner du trajet', { intent: { intent: 'fiche' }, say: '', model: 'local' }, ({ sent, agent }) => {
    assert.deepEqual(sent, ['C’est qui ?']);
    assert.equal(agent.isOpen, false);
  });
});

test('wireAgent : serveur en panne, page du voyage : une question sur l’artiste du trajet ouvre quand même la fiche', async () => {
  await onVoyagePage('qui est l’artiste underground de ce trajet', null, ({ sent }) => assert.deepEqual(sent, ['C’est qui ?']));
});

test('wireAgent : serveur en panne, ailleurs : une phrase de voyage ouvre la page du voyage avec la phrase', async () => {
  const restore = stubVoice({ listen: async () => ({ text: 'Fais-moi une playlist pour mon voyage à São Paulo.', words: [], wav: wav(3), speechEnd: 2.5 }), understand: async () => null });
  const sent = [];
  window.agentVoyage = { send: async (text) => { sent.push(text); return {}; } };
  try {
    const { agent, log } = fakeDz();
    await agent.open();
    assert.ok(log.some((e) => e[0] === 'navigate' && e[1] === '#/voyage'));
    assert.deepEqual(sent, ['Fais-moi une playlist pour mon voyage à São Paulo.']);
  } finally { delete window.agentVoyage; restore(); }
});

test('wireAgent : serveur en panne, ailleurs, phrase sans voyage : la phrase entendue et quoi faire s’affichent', async () => {
  const restore = stubVoice({ listen: async () => ({ text: 'Fais-moi une playlist Ghibli.', words: [], wav: wav(2), speechEnd: 1.5 }), understand: async () => null });
  toastNode = null;
  try {
    const { agent } = fakeDz();
    await agent.open();
    assert.ok(toastNode?.dataset.show);
    assert.match(toastNode.textContent, /« Fais-moi une playlist Ghibli\. »/);
    assert.match(toastNode.textContent, /redis ta phrase/);
  } finally { restore(); }
});

test('wireAgent : phrase mal comprise hors du voyage : la phrase entendue et un exemple s’affichent pendant la réponse', async () => {
  const restore = stubVoice({ listen: async () => ({ text: 'Blablabla', words: [], wav: wav(2), speechEnd: 1 }), understand: async () => ({ intent: { intent: 'inconnu' }, say: 'Je n’ai pas compris.' }) });
  toastNode = null;
  try {
    const { agent, said } = fakeDz();
    await agent.open();
    assert.match(said().at(-1), /pas compris/);
    assert.match(toastNode?.textContent || '', /« Blablabla » Essaie « C’est qui \? »/);
  } finally { restore(); }
});

test('wireAgent : page du voyage, humeur : la phrase part à l’agent du voyage par l’intention plan, sans speaksOfMood', async () => {
  await onVoyagePage('J’ai le moral à zéro ce soir', { intent: { intent: 'plan', mood: true }, say: '' }, ({ sent, understandCalls }) => {
    assert.equal(understandCalls, 1, 'la phrase passe par le serveur');
    assert.deepEqual(sent, ['J’ai le moral à zéro ce soir']);
  });
  // « une playlist de Noël pour ce soir » ne part plus telle quelle au voyage : c'est le serveur qui décide.
  await onVoyagePage('Une playlist de Noël pour ce soir', { intent: { intent: 'question', answer: 'Voici.' }, say: '' }, ({ sent, understandCalls }) => {
    assert.equal(understandCalls, 1);
    assert.deepEqual(sent, []);
  });
});

test('wireAgent : un air de moins de 7 s n’est jamais annoncé comme sûr', async () => {
  const spoken = [];
  const restore = stubVoice({ listen: async () => ({ text: '', words: [], wav: new Blob([new Uint8Array(wav(5).size)]), speechEnd: 0 }), say: async (text) => { spoken.push(text); return {}; } }); // un vrai Blob : il part dans un FormData
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async (url) => ({ ok: true, json: async () => (String(url).includes('/api/session') ? { csrf: '' } : { found: true, candidates: [{ trackId: '1', title: 'Menina', artist: 'Gina', confidence: 0.97 }] }) });
  try {
    const { dz, agent, log } = fakeDz();
    dz.data = { api: async () => { throw new Error('hors ligne'); } };
    await agent.open();
    assert.ok(log.some((e) => e[0] === 'found'), JSON.stringify(log.map((e) => e.slice(0, 3))));
    assert.equal(spoken.length, 1);
    assert.match(spoken[0], /pas sûre/);
  } finally { globalThis.fetch = savedFetch; restore(); }
});

// Revue à froid de Nicolas (#15, point 3) : sur la page du voyage, le rideau se ferme avant la réponse de son agent,
// qui n'est que dite. Ce qu'il dit doit s'afficher avec la phrase entendue, assez longtemps pour être lu.
const realSay = voice.say;
test('voice.say annonce la phrase qu’il va dire (voice:say), même si la voix tombe en panne ensuite', async () => {
  const seen = [];
  const listen = (event) => seen.push(event.detail.text);
  document.addEventListener('voice:say', listen);
  const savedFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('hors ligne'); };
  try {
    await realSay('Je n’ai pas compris.').catch(() => {});
    assert.deepEqual(seen, ['Je n’ai pas compris.']);
  } finally { globalThis.fetch = savedFetch; document.removeEventListener('voice:say', listen); }
});

test('wireAgent : page du voyage, phrase mal comprise : la phrase entendue et la réponse de son agent s’affichent', async () => {
  const restore = stubVoice({
    listen: async () => ({ text: 'ce qui l’artiste peut tourner du trajet', words: [], wav: wav(2), speechEnd: 1.5 }),
    understand: async () => null,
  });
  const sent = [];
  // Le faux agent du voyage répond comme le vrai : par voice.say, qui annonce la phrase (voice:say) avant de la dire.
  window.agentVoyage = { send: async (text) => { sent.push(text); document.dispatchEvent(new CustomEvent('voice:say', { detail: { text: 'Je n’ai pas compris. Dis-moi d’où on part ?' } })); return {}; } };
  location.hash = '#/voyage';
  toastNode = null;
  try {
    const { agent } = fakeDz();
    await agent.open();
    assert.deepEqual(sent, ['C’est qui ?']); // 62e3101 attendait la phrase brute ; une question sur l'artiste remet « C’est qui ? »
    assert.equal(agent.isOpen, false, 'le rideau laisse la galaxie à son agent');
    assert.ok(toastNode?.dataset.show, 'la phrase entendue est affichée');
    assert.match(toastNode.textContent, /ce qui l’artiste peut tourner du trajet/);
    assert.doesNotMatch(toastNode.textContent, /Dis-moi d’où on part/, 'la réponse est écrite par la page du voyage (c8d87e2), pas en double ici');
    // Une phrase dite après la fin de l'échange (une autre page, un autre lot) ne s'affiche pas sous la sienne.
    document.dispatchEvent(new CustomEvent('voice:say', { detail: { text: 'Autre chose' } }));
    assert.doesNotMatch(toastNode.textContent, /Autre chose/);
  } finally { delete window.agentVoyage; location.hash = '#/'; restore(); }
});

// Revue du 29 nov. : « c'est quoi ce titre ? » pendant qu'un titre joue demandait de fredonner.
test('« c’est quoi ce titre ? » tout court se reconnaît ; avec « déjà », un air annoncé ou des syllabes, non', () => {
  for (const text of ['C’est quoi ce titre ?', 'Deezer, c’est quoi ce son ?', 'c’est quoi cette musique là', 'Quel est ce morceau ?', 'c’est quoi le titre qui passe']) assert.ok(asksWhatPlays(text), text);
  for (const text of ['Deezer, c’est quoi cette musique déjà ? Attends, je te la fredonne.', 'c’est quoi cette musique déjà', 'c’est quoi ce son, ça fait na na na', 'C’est qui ?', 'c’est quoi ce style', '']) assert.ok(!asksWhatPlays(text), text);
});

test('wireAgent : la question sur le titre qui joue reçoit sa réponse ; sans titre en cours, ou avec un air, c’est un fredonnement', async () => {
  const track = { id: 1, title: 'Menina de Vermelho', artist: { id: 2, name: 'MC Menor JP' } };
  const listens = [];
  const restore = stubVoice({
    listen: async (options) => { listens.push(options?.transcribe); return { text: 'C’est quoi ce titre ?', words: [{ text: 'titre', start: 1.2, stop: 1.6 }], wav: wav(2), speechEnd: 1.6 }; },
    understand: async () => { throw new Error('le modèle ne doit pas être appelé'); },
  });
  try {
    const playing = fakeDz({ current: track, playing: true });
    await playing.agent.open();
    assert.deepEqual(playing.said().filter((t) => /Menina/.test(t)), ['C’est Menina de Vermelho, de MC Menor JP.']);
    assert.equal(listens.length, 1, 'aucune seconde prise');
    // Rien ne joue : la même phrase annonce un air, la pastille le demande.
    const silent = fakeDz({ current: track, playing: false });
    await silent.agent.open();
    assert.ok(silent.log.some((e) => e[0] === 'state' && /fredonne/.test(e[2] || '')), 'elle demande l’air');
  } finally { restore(); }
});

// --- Onglet du pitch : le voyage figé pour toute demande de ce voyage dite avec ses propres mots ---
test('pitchJourney : la demande du voyage du pitch se reconnaît à ce qu’elle contient, pas à sa tournure', async () => {
  const { pitchJourney } = await import('../public/voice/socle.js');
  for (const said of [
    // Entendus en vrai sur le poste du pitch (29 nov.), fautes de transcription et mots de liaison compris.
    'Ok, trop bien, là maintenant du coup je voudrais que tu me fasses une playlist qui parle de la variété française en passant par la drill UK et qui finisse par ce son de MCMénor, je veux qu’elle dure deux heures environ.',
    'ok putain c’est excellent là je vais prendre mon vol, je veux une playlist qui pose la variété française à la drill UK et qui finit par ce son de McMinorve, qu’elle dure une heure s’il te plaît, une à deux heures',
    'Ok, fais moi une playlist qui va de Paris à São Paulo en passant de la variété française au UK et puis à la funk brésilienne',
    'Là, fais-moi un trajet de Paris en passant par UK jusqu’à São Paulo.',
    // D'autres tournures du même voyage.
    'Fais-moi une playlist qui part du rap français, passe par la variété française, la drill et le funk énergique, et finit sur Menina de Vermelho.',
    'Je veux un trajet de Paris à São Paulo en passant par la drill UK et la samba.',
    'Fais-moi une playlist de Paris à São Paulo.',
    'Emmène-moi de Paris jusqu’au Brésil, fais-moi un voyage.',
    'Fais-moi une playlist pour mon voyage à São Paulo.',
    'Une playlist qui part de la variété française et qui finit par ce son de MC Menor JP, 2 heures.',
    'Je prends l’avion, fais-moi une playlist qui va du rap français au funk.',
  ]) assert.equal(pitchJourney(said), true, said);
  for (const said of [
    'Fais-moi une playlist de variété française.', // pas d'arrivée du pitch
    'Fais-moi une playlist qui va de Paris à Londres en passant par la drill UK.', // une autre arrivée
    'Fais-moi un trajet de Tokyo à São Paulo.', // un lieu étranger à ce voyage
    'Une playlist de jazz pour aller à São Paulo.', // un style étranger à ce voyage
    'Fais-moi une playlist qui va du rock au funk.', // idem
    'Fais-moi une playlist triste qui finit par ce son.', 'Une playlist qui me motive pour mon voyage à São Paulo.', // une humeur : le lot humeur
    'C’est quoi ce son ?', 'C’est qui ?', 'Je me souviens plus de ce son.', // ni playlist ni voyage
    'Mets ce son dans ma playlist.', 'Ajoute ce titre à la playlist.', 'Fais-moi une playlist avec ce son.', // pas un voyage
    'Une playlist de São Paulo.', // la musique d'une ville, pas un trajet
    'Fais-moi une playlist qui finit par ce son.', // ni lieu ni style de ce voyage : le voyage habituel s'en charge
    '', 'São Paulo',
  ]) assert.equal(pitchJourney(said), false, said);
});

test('wireAgent : onglet du pitch, le voyage dit avec ses propres mots part comme la phrase du script ; hors pitch, rien ne change', async () => {
  const heardText = 'Je voudrais que tu me fasses une playlist qui parle de la variété française en passant par la drill UK et qui finisse par ce son de MCMénor.';
  const play = async (demo, hash) => {
    let understood = 0;
    const restore = stubVoice({ listen: async () => ({ text: heardText, words: [], wav: wav(4), speechEnd: 3.5 }), understand: async () => { understood++; return { intent: { intent: 'conseil', envie: 'MCMénor' }, say: '' }; } });
    const sent = [];
    window.agentVoyage = { send: async (text) => { sent.push(text); return {}; } };
    location.hash = hash;
    try {
      const { dz, agent, log } = fakeDz();
      dz.demo = demo;
      await agent.open();
      return { sent, understood, navigated: log.some((e) => e[0] === 'navigate' && e[1] === '#/voyage') };
    } finally { delete window.agentVoyage; location.hash = '#/'; restore(); }
  };
  // Onglet du pitch, depuis l'accueil : la page du voyage s'ouvre et reçoit la phrase du script, sans attendre de modèle.
  assert.deepEqual(await play(true, '#/'), { sent: ['Fais-moi une playlist pour mon voyage à São Paulo.'], understood: 0, navigated: true });
  // Onglet du pitch, déjà sur le voyage : son agent reçoit la phrase du script.
  assert.deepEqual(await play(true, '#/voyage'), { sent: ['Fais-moi une playlist pour mon voyage à São Paulo.'], understood: 0, navigated: false });
  // Vraie appli (autre onglet) : la phrase suit le chemin habituel, le modèle est consulté.
  const real = await play(false, '#/');
  assert.equal(real.understood, 1);
  assert.ok(!real.sent.includes('Fais-moi une playlist pour mon voyage à São Paulo.'));
});
