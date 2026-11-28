// Le fredonnement dans la réplique Deezer (/socle/#/lot/hum). Contrat du socle : mount(root, dz) → démontage.
// La page s'ouvre sous la barre du haut et au-dessus du lecteur ; le titre trouvé part dans le lecteur du bas (dz.play).
import { startHum } from './hum.js';

const here = (f) => new URL(f, import.meta.url).href;

// feuilles de style du kit et du fredonnement, ajoutées une fois (pas de <style> en ligne : CSP)
function ensureCss(href) {
  if ([...document.styleSheets].some((s) => s.href === href) || document.querySelector(`link[href="${href}"]`)) return;
  const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = href; document.head.append(l);
}

export async function mount(root, dz) {
  ensureCss(new URL('/brand/kit/deezer.css', location.href).href);
  ensureCss(here('./hum.css'));
  try { if (!window.voice) { const m = await import('/voice/voice.js'); window.voice ??= m.voice; } } catch { /* lot voix absent : repli dans lecture.js */ }

  const q = new URLSearchParams(location.hash.split('?')[1] || '');
  const demo = q.get('demo') === 'miss' ? 'miss' : q.has('demo');
  const scene = document.createElement('section');
  scene.className = 'hum-socle';
  scene.setAttribute('aria-label', 'Retrouver un son fredonné');
  const head = document.createElement('header'); head.className = 'hum-socle__tete';
  const eyebrow = document.createElement('p'); eyebrow.className = 'dz-eyebrow'; eyebrow.textContent = 'Fredonner';
  const title = document.createElement('h2'); title.className = 'dz-h1'; title.textContent = 'Un son en tête, mais pas son nom ?';
  head.append(eyebrow, title);
  const invite = document.createElement('div'); invite.className = 'hum-invite hum-invite--socle';
  const reply = document.createElement('div'); reply.className = 'dz-reply';
  const heart = document.createElement('img'); heart.src = '/brand/logo-coeur-violet.png'; heart.alt = '';
  const p = document.createElement('p'); p.textContent = 'Fredonne-le, je le retrouve et je le lance.';
  reply.append(heart, p);
  const go = document.createElement('button'); go.className = 'dz-btn'; go.type = 'button'; go.textContent = 'Je le fredonne';
  invite.append(reply, go);
  scene.append(head, invite);
  root.replaceChildren(scene);

  let run = null;
  const start = () => { // appelé dans le clic : ce geste débloque la voix et la lecture
    invite.hidden = true; head.hidden = true;
    run = startHum({ mount: scene, dz, filHost: scene, demo });
    run.then((c) => console.log('fredonner:found', c)).catch((e) => console.error(e));
  };
  go.addEventListener('click', start);
  if (q.has('auto')) start();
  return () => { run?.cancel?.(); };
}
