// Montage vidéo du récap (?perso=R) : chaque image est rendue dans le navigateur (temps piloté, donc fluide même avec
// un rendu WebGL logiciel), puis ffmpeg assemble le mp4 h264 1080 × 1920 avec l'extrait audio.
// Usage : node scripts/map/recap-video.mjs <adresse du serveur> <sortie.mp4> [extrait.mp3]
// Les images temporaires vont dans un dossier temporaire supprimé à la fin. Rien n'est envoyé.
import { chromium } from 'playwright';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const [base, out, audio] = process.argv.slice(2);
if (!base || !out) { console.error('Usage : node scripts/map/recap-video.mjs <adresse> <sortie.mp4> [extrait.mp3]'); process.exit(1); }
const dir = mkdtempSync(join(tmpdir(), 'recap-'));
const b = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const p = await (await b.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  p.on('pageerror', (e) => console.error('page :', String(e)));
  await p.goto(`${base}/socle/#/galaxie?perso=R`);
  await p.waitForFunction(() => window.map && window.map.perso === 'R', null, { timeout: 60000 });
  const info = await p.evaluate(async () => {
    const m = await import('/map/perso-r.js');
    for (let k = 0; k < 300; k++) { try { await m.ready(); return { total: m.TOTAL_MS, fps: m.FPS }; } catch { await new Promise((r) => setTimeout(r, 100)); } }
    throw new Error('récap pas prêt');
  });
  const n = Math.round((info.total / 1000) * info.fps), t0 = Date.now();
  for (let i = 0; i < n; i++) {
    const d = await p.evaluate(async (t) => (await import('/map/perso-r.js')).exportFrame(t), (i * 1000) / info.fps);
    writeFileSync(join(dir, `f${String(i).padStart(4, '0')}.jpg`), Buffer.from(d.split(',')[1], 'base64'));
  }
  console.log(`${n} images en ${Math.round((Date.now() - t0) / 1000)} s`);
  const secs = String(info.total / 1000);
  const args = ['-v', 'error', '-y', '-framerate', String(info.fps), '-i', join(dir, 'f%04d.jpg')];
  if (audio) args.push('-i', audio, '-map', '0:v', '-map', '1:a', '-af', `alimiter=limit=0.89:level=false,afade=t=in:d=0.3,afade=t=out:st=${info.total / 1000 - 0.6}:d=0.6`, '-c:a', 'aac', '-b:a', '160k');
  args.push('-t', secs, '-vf', 'scale=in_range=full:out_range=tv,format=yuv420p', '-c:v', 'libx264', '-preset', 'slow', '-crf', '22',
    '-maxrate', '3500k', '-bufsize', '7000k', '-movflags', '+faststart', out);
  execFileSync('ffmpeg', args, { stdio: 'inherit' });
  console.log(`vidéo : ${out}`);
} finally {
  await b.close();
  rmSync(dir, { recursive: true, force: true });
}
