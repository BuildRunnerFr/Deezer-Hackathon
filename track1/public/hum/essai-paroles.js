// Contrôle à la main de la chaîne des paroles avec la vraie session Deezer : index et recherches, puis paroles complètes
// par /api/pipe. On n'affiche que des titres et des comptes, jamais le texte des paroles.
import { fetchLyrics } from './paroles-pipe.js';

const out = document.querySelector('#resultat');
const line = (text) => { out.textContent += `${text}\n`; };
const list = (candidates = []) => candidates.slice(0, 3).map((c, i) => `  ${i + 1}. ${c.artist} — ${c.title} (${c.confidence}, ${c.source})`).join('\n') || '  aucun';

document.querySelector('#essai').addEventListener('submit', async (event) => {
  event.preventDefault();
  out.textContent = '';
  const lyrics = document.querySelector('#mots').value.trim(), wanted = document.querySelector('#titre').value.trim();
  try {
    const session = await fetch('/api/session', { credentials: 'same-origin' }).then((r) => r.json());
    if (!session.authenticated) return line('Pas connecté : ouvre http://localhost:3000, « Se connecter à Deezer », puis reviens.');
    const post = (url, body) => fetch(url, { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': session.csrf }, body: JSON.stringify(body) }).then((r) => r.json());
    const first = await post('/api/hum/lyrics', { lyrics });
    line(`Sans les paroles complètes :\n${list(first.candidates)}`);
    const ids = [...(first.check?.ids || [])];
    let expected;
    if (wanted) {
      expected = (await post('/api/hum/refine', { text: wanted, candidates: [] })).candidates?.[0];
      if (expected) { line(`Titre attendu : ${expected.artist} — ${expected.title}`); if (!ids.includes(Number(expected.trackId))) ids.push(Number(expected.trackId)); }
    }
    const texts = await fetchLyrics(ids.slice(0, 40), session.csrf);
    line(`Paroles complètes reçues : ${texts.length} titres sur ${Math.min(ids.length, 40)} demandés.`);
    if (expected) line(`  dont le titre attendu : ${texts.some((t) => t.trackId === Number(expected.trackId)) ? 'oui' : 'non'}`);
    if (!texts.length) return;
    const exact = await post('/api/hum/lyrics', { lyrics, candidates: first.candidates, texts });
    line(exact.matched ? `Avec les paroles complètes (${exact.why})\n${list(exact.candidates)}` : 'Avec les paroles complètes : aucun titre ne les contient assez nettement.');
  } catch (error) { line(`Échec : ${error.message}`); }
});
