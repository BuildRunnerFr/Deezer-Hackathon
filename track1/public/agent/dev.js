// Branchement de la page de dev : champ texte à la place du micro, boutons des phrases du pitch.
// Ordre : la vraie carte et la vraie voix si elles sont servies (/map/map.js, /voice/voice.js, facultatifs), puis les faux
// pour ce qui manque, puis l'agent (qui monte la barre de voix si voice.mount existe).

try {
  await import('/map/map.js');
} catch {
  // Lot carte pas encore fusionné : le faux map prend le relais.
}
try {
  await import('/voice/voice.js'); // voix Gradium et modèle de langage du lot voix (#15), s'ils sont servis
} catch {
  // Lot voix pas encore fusionné : le faux voice prend le relais, et la grammaire locale comprend seule.
}
await import('./stubs.js');
const { ask, state } = await import('./agent.js');

const form = document.getElementById('agent-form');
const input = document.getElementById('agent-input');
const log = document.getElementById('agent-log');

const describe = (call) => {
  const a = call.args;
  if (call.tool === 'plan') {
    const parts = [`départ ${a.from}`, ...a.via.map((v) => `escale ${v}`), `arrivée ${a.to}`];
    if (a.minutes) parts.push(`${a.minutes} min`);
    if (a.avoid?.length) parts.push(`sans ${a.avoid.join(', ')}`);
    return `plan · ${parts.join(' · ')}`;
  }
  return `${call.tool} · ${Object.values(a).join(', ')}`;
};

function send(text) {
  const clean = text.trim();
  if (!clean) return;
  const item = document.createElement('li');
  const said = document.createElement('p');
  said.className = 'log-said';
  said.textContent = `« ${clean} »`;
  item.append(said);
  const pending = ask(clean).then((result) => {
    const calls = result.calls.length ? result.calls.map(describe) : [`aucun outil (${result.intent.intent})`];
    for (const c of [...calls, `compris par : ${result.source === 'model' ? 'le modèle de langage' : 'la grammaire locale'}`]) {
      const line = document.createElement('code');
      line.textContent = c;
      item.append(line);
    }
    return result;
  });
  log.prepend(item);
  document.body.dataset.agentBusy = 'true';
  pending.finally(() => {
    document.body.dataset.agentBusy = 'false';
  });
}

form.addEventListener('submit', (ev) => {
  ev.preventDefault();
  send(input.value);
  input.value = '';
});

for (const button of document.querySelectorAll('[data-phrase]')) {
  button.addEventListener('click', () => send(button.dataset.phrase));
}

window.agentDev = { send, state };
