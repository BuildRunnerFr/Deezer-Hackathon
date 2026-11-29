// La voix branchée dans la réplique (public/voice/socle.js, lot « voix », ticket #15), testée sous Node sans navigateur :
// le maintien du volume de la musique (makeDucker, avec une horloge factice) et les fins de parcours de l'agent
// (wireAgent, avec un faux dz.agent et les fonctions de voice.js remplacées).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// socle.js importe '/voice/voice.js' (chemin du serveur) : on le fait pointer vers public/.
const publicDir = new URL('../public/', import.meta.url).href;
register(`data:text/javascript,${encodeURIComponent(`
  export async function resolve(specifier, context, next) {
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
const { makeDucker, wireAgent, music } = await import('../public/voice/socle.js');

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
function fakeDz({ current = null } = {}) {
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
  const dz = { agent, current: () => current, navigate: (hash) => log.push(['navigate', hash]) };
  wireAgent(dz);
  return { dz, agent, log, said: () => log.filter((e) => e[0] === 'state' && e[1] === 'parle').map((e) => e[2]) };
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
    assert.deepEqual(sent, ['ce qui l’artiste peut tourner du trajet']);
    assert.equal(agent.isOpen, false, 'le rideau laisse la galaxie à son agent');
    assert.ok(toastNode?.dataset.show, 'la réponse est affichée');
    assert.match(toastNode.textContent, /ce qui l’artiste peut tourner du trajet/);
    assert.match(toastNode.textContent, /Dis-moi d’où on part/);
    // Une phrase dite après la fin de l'échange (une autre page, un autre lot) ne s'affiche pas sous la sienne.
    document.dispatchEvent(new CustomEvent('voice:say', { detail: { text: 'Autre chose' } }));
    assert.doesNotMatch(toastNode.textContent, /Autre chose/);
  } finally { delete window.agentVoyage; location.hash = '#/'; restore(); }
});
