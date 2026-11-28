// Banc d'essai du lot voix : parler, faire dire une phrase, lire une fiche. Sert de preuve tant que le socle n'est pas fusionné.
import { voice } from '/voice/voice.js';

const $ = (id) => document.getElementById(id);
const status = $('status'), reply = $('reply');

// Faux lecteur tant que le socle n'expose pas window.player : on voit passer les appels de ducking.
if (!window.player) window.player = { duck(on) { document.body.dataset.ducked = String(Boolean(on)); } };

const ERRORS = {
  voice_not_configured: 'Pas de clé Gradium sur ce poste : seules les phrases déjà enregistrées se jouent.',
  invalid_text: 'Phrase vide ou trop longue (1 500 caractères au plus).',
  upstream_failed: 'Gradium ne répond pas. Réessaie dans un instant.',
  fiche_failed: 'La fiche est indisponible pour le moment (source saturée ou hors ligne). Réessaie dans un instant.',
};
const explain = (error) => ERRORS[error?.message] || 'Quelque chose a coincé. Réessaie.';

const ui = voice.mount($('voice'), {
  async onHeard(heard) {
    reply.hidden = false; reply.firstElementChild.textContent = `Entendu : « ${heard.text} »`;
  },
});

try {
  const info = await (await fetch('/api/voice/status', { cache: 'no-store' })).json();
  status.textContent = info.configured ? 'Voix prête. Maintiens le bouton, ou la barre d’espace, pour parler.' : ERRORS.voice_not_configured;
  for (const name of info.voices) $('say-voice').add(new Option(name[0].toUpperCase() + name.slice(1), name, name === info.voice, name === info.voice));
} catch { status.textContent = 'Le serveur de voix ne répond pas.'; }

$('say-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter; button.disabled = true;
  const text = $('say-text').value;
  const show = ui.showSaid(text);
  try { await voice.say(text, { voice: $('say-voice').value, onWord: show }); show(Infinity); status.textContent = 'Phrase dite.'; }
  catch (error) { status.textContent = explain(error); }
  finally { button.disabled = false; }
});

$('fiche-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter; button.disabled = true;
  try {
    const found = await voice.openFiche($('fiche-id').value.trim());
    if (!found) { $('fiche').hidden = true; status.textContent = 'Artiste non vérifiable (ni Wikidata, ni MusicBrainz) : pas de fiche.'; }
  } catch (error) { status.textContent = explain(error); }
  finally { button.disabled = false; }
});

$('prepare-form').addEventListener('submit', async (event) => {
  event.preventDefault();
  const button = event.submitter; button.disabled = true;
  try {
    const plan = await (await fetch('/plan/api/plan?from=Paris&via=drill%20UK&to=S%C3%A3o%20Paulo', { cache: 'no-store' })).json();
    const ids = [...new Set((plan.tracks || []).map((t) => t.artistId))];
    if (!ids.length) { status.textContent = 'Le voyage est vide : la carte est-elle générée sur ce poste ?'; return; }
    const done = await voice.prepare(ids, (i, total, name) => { status.textContent = `Préparation ${i}/${total} : ${name || 'sans fiche'}`; });
    const count = (source) => done.filter((d) => d.source === source).length;
    const missing = done.filter((d) => !d.source).length;
    status.textContent = `Voyage prêt : ${count('Deezer')} fiches Deezer, ${count('Wikipédia')} fiches Wikipédia, ${missing} sans fiche.`;
  } catch { status.textContent = 'La préparation a échoué. Le serveur tourne-t-il ?'; }
  finally { button.disabled = false; }
});

document.addEventListener('fiche:open', (event) => {
  const { fiche } = event.detail;
  $('fiche-country').textContent = fiche.country || '';
  $('fiche-name').textContent = fiche.name;
  $('fiche-bio').textContent = fiche.bio20s;
  $('fiche-sources').replaceChildren(...fiche.sources.flatMap((url, i) => {
    const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noreferrer'; a.textContent = new URL(url).host;
    return i ? [' · ', a] : ['Sources : ', a];
  }));
  $('fiche').hidden = false;
  status.textContent = 'Lecture de la fiche…';
});
document.addEventListener('fiche:close', () => { status.textContent = 'Fiche lue.'; });
