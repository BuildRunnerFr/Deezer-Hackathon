// Lot humeur (#28) : la page #/lot/mood de la réplique. On dit ou on écrit une envie (« une playlist triste qui, dans
// une heure, me motive ») ; POST /api/mood/plan rend la playlist et son arc ; la lecture passe par le lecteur du socle.
// Aussi ouvert par une adresse : #/lot/mood?q=<la phrase>.
import { drawArc, SERIES } from './arc.js';

const EXAMPLES = [
  'Une playlist triste qui, dans une heure, me motive',
  'Je suis énervé, calme-moi en 20 minutes',
  'Du calme pour réviser pendant 45 minutes',
  'On commence chill et on finit en grosse soirée, 1 h 30, en français',
];
const STYLES = ['/brand/kit/fonts.css', '/mood/mood.css'];

// Gardés d'une visite à l'autre : la dernière playlist reste là quand on revient sur la page.
let last = null;
let useTastes = false;

const el = (tag, className, text) => { const n = document.createElement(tag); if (className) n.className = className; if (text != null) n.textContent = text; return n; };
const button = (className, text, onClick) => { const b = el('button', className, text); b.type = 'button'; if (onClick) b.addEventListener('click', onClick); return b; };
const minutes = (seconds) => `${Math.round(seconds / 60)} min`;
const cover = (dz, md5, size) => (md5 ? dz.data.img(`https://cdn-images.dzcdn.net/images/cover/${md5}/${size}x${size}-000000-80-0-0.jpg`) : '');

export async function fetchPlan(body, fetcher = fetch) {
  const response = await fetcher('/api/mood/plan', { method: 'POST', credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || 'mood_failed');
  return data;
}

export function mount(root, dz) {
  for (const href of STYLES) if (!document.querySelector(`link[href="${href}"]`)) document.head.append(Object.assign(el('link'), { rel: 'stylesheet', href }));
  let chart = null, run = 0, alive = true, listening = false, voiceModule = null;
  const unsubscribe = [];

  const page = el('div', 'md-page');
  page.append(el('p', 'md-eyebrow', 'Humeur'), el('h1', 'md-title', 'Comment tu veux te sentir ?'));
  page.append(el('p', 'md-lead', 'Dis d’où tu pars et où tu veux arriver. La playlist suit le chemin, titre après titre.'));

  const form = el('form', 'md-form');
  const input = el('input', 'md-input');
  input.type = 'text'; input.maxLength = 300; input.autocomplete = 'off'; input.placeholder = EXAMPLES[0]; input.setAttribute('aria-label', 'Ton envie du moment');
  const mic = button('md-mic', '', () => talk());
  mic.setAttribute('aria-label', 'Le dire à voix haute'); mic.title = 'Le dire à voix haute';
  mic.append(...Array.from({ length: 5 }, () => el('i')));
  const submit = el('button', 'md-btn', 'Créer'); submit.type = 'submit';
  form.append(input, mic, submit);
  form.addEventListener('submit', (event) => { event.preventDefault(); ask(input.value || input.placeholder); });

  const chips = el('div', 'md-chips');
  chips.append(...EXAMPLES.map((text) => button('md-chip', text, () => { input.value = text; ask(text); })));
  const tastes = button('md-chip md-chip--toggle', 'Selon mes goûts', () => { useTastes = !useTastes; tastes.setAttribute('aria-pressed', String(useTastes)); if (last) ask(last.text); });
  tastes.setAttribute('aria-pressed', String(useTastes));
  chips.append(tastes);

  const status = el('p', 'md-status'); status.setAttribute('role', 'status');
  const result = el('section', 'md-result');
  page.append(form, chips, status, result);
  root.replaceChildren(page);

  const busy = (on, text = '') => {
    page.classList.toggle('is-busy', on);
    submit.disabled = on;
    status.textContent = text;
  };

  const voice = async () => (voiceModule ??= await import('/voice/voice.js').then((m) => m.voice));

  async function talk() {
    try {
      const v = await voice();
      if (listening) return v.stop();
      listening = true; mic.classList.add('is-live'); status.textContent = 'Je t’écoute…';
      const heard = await v.listen({ autoStop: true, maxMs: 14000, onLevel: (level) => mic.style.setProperty('--level', Math.min(1, level * 4).toFixed(2)) });
      if (!alive) return;
      if (!heard.text) { status.textContent = 'Je n’ai rien entendu. Réessaie ou écris ta phrase.'; return; }
      input.value = heard.text;
      await ask(heard.text);
    } catch (error) {
      if (alive) status.textContent = error?.name === 'NotAllowedError' ? 'Autorise le micro dans le navigateur, ou écris ta phrase.' : 'La voix est indisponible. Écris ta phrase.';
    } finally {
      listening = false; mic.classList.remove('is-live');
    }
  }

  async function ask(text) {
    const phrase = text.trim();
    if (!phrase) return;
    const mine = ++run;
    input.value = phrase;
    busy(true, 'Je trace ton arc et je choisis les titres…');
    try {
      let seeds;
      if (useTastes) seeds = await voice().then((v) => v.tastes()).then((t) => (t?.artists || []).map((a) => a?.name || a).slice(0, 12)).catch(() => undefined); // 12, comme la voix : même demande, même réponse
      const plan = await fetchPlan({ text: phrase, ...(seeds?.length ? { seeds } : {}) });
      if (!alive || mine !== run) return;
      last = plan;
      busy(false);
      show(plan);
    } catch (error) {
      if (!alive || mine !== run) return;
      busy(false, error.message === 'mood_unavailable' ? 'Les étiquettes d’humeur manquent et rien n’est en cache. Lance scripts/mood/build.py.' : 'La playlist n’a pas pu être créée. Réessaie.');
    }
  }

  const play = (plan, index = 0) => dz.queue(plan.tracks, { play: true, startIndex: index });

  function show(plan) {
    chart?.destroy();
    const head = el('div', 'md-head');
    const titles = el('div');
    const meta = [`${plan.tracks.length} titres`, minutes(plan.duration_s), plan.source === 'cache' ? 'réponse gardée' : null].filter(Boolean).join(' · ');
    titles.append(el('h2', 'md-arc-title', plan.arc.label), el('p', 'md-meta', meta));
    const actions = el('div', 'md-actions');
    actions.append(
      button('md-btn', 'Écouter l’arc', () => play(plan)),
      button('md-btn md-btn--ghost', 'Ajouter à la file', (event) => dz.addToQueue(plan.tracks, { fx: event.currentTarget })),
    );
    head.append(titles, actions);

    const figure = el('figure', 'md-figure');
    const legend = el('figcaption', 'md-legend');
    for (const series of SERIES) {
      const item = el('span', 'md-legend__item');
      item.append(el('i', `md-key md-key--${series.key}`), el('b', null, series.label), el('span', null, series.scale));
      legend.append(item);
    }
    legend.append(el('span', 'md-legend__note', 'Ligne : le trajet demandé. Points : les titres.'));
    const box = el('div', 'md-chart');
    figure.append(legend, box);

    const list = el('ol', 'md-list');
    plan.tracks.forEach((track, index) => {
      const row = el('li');
      const line = button('md-row', null, () => play(plan, index));
      line.setAttribute('aria-label', `Écouter ${track.title}, de ${track.artist.name}`);
      const image = el('img', 'md-row__cover'); image.alt = ''; image.loading = 'lazy'; image.src = cover(dz, track.album.md5, 56);
      const text = el('span', 'md-row__text');
      text.append(el('span', 'md-row__title ellipsis', track.title), el('span', 'md-row__artist ellipsis', track.artist.name));
      const values = el('span', 'md-row__values');
      for (const series of SERIES) {
        const value = el('span'); value.title = `${series.label} : ${series.scale}`;
        value.append(el('i', `md-key md-key--${series.key}`), el('span', null, `${series.label} ${Math.round(track.mood[series.key] * 100)}`));
        values.append(value);
      }
      line.append(el('span', 'md-row__at', minutes(track.at)), image, text, values, el('span', 'md-row__bpm', track.bpm ? `${Math.round(track.bpm)} BPM` : ''));
      row.append(line);
      list.append(row);
    });

    result.replaceChildren(head, figure, list);
    chart = drawArc(box, plan, { onPick: (index) => play(plan, index) });
    highlight(dz.current?.());
  }

  function highlight(current) {
    if (!last || !chart) return;
    const index = last.tracks.findIndex((t) => t.id === current?.id);
    chart.current(index);
    result.querySelectorAll('.md-row').forEach((row, i) => row.classList.toggle('is-playing', i === index));
  }
  unsubscribe.push(dz.on('track', (track) => highlight(track?.track || track || dz.current?.())));

  const asked = new URLSearchParams(location.hash.split('?')[1] || '').get('q');
  // La voix ouvre cette adresse après avoir posé la question avec les goûts : on la repose à l'identique.
  if (asked && asked.trim() !== last?.text) { useTastes = true; tastes.setAttribute('aria-pressed', 'true'); ask(asked); }
  else if (last) { input.value = last.text; show(last); }

  return () => {
    alive = false;
    if (listening) voiceModule?.stop();
    chart?.destroy();
    for (const off of unsubscribe) off?.();
  };
}
