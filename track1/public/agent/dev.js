// Branchement de la page de dev : champ texte à la place du micro, boutons des phrases du pitch.
// ?faux=1 remplace /api/plan et /api/why par une fausse API (sans le planificateur).

import './stubs.js';
import { ask, state } from './agent.js';

if (new URLSearchParams(location.search).has('faux')) {
  const { installFakeApi } = await import('./fake-api.js');
  installFakeApi();
}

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
  const pending = ask(clean);
  const { result } = pending;
  const item = document.createElement('li');
  const said = document.createElement('p');
  said.className = 'log-said';
  said.textContent = `« ${clean} »`;
  item.append(said);
  const calls = result.calls.length ? result.calls.map(describe) : [`aucun outil (${result.intent.intent})`];
  for (const c of calls) {
    const line = document.createElement('code');
    line.textContent = c;
    item.append(line);
  }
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
