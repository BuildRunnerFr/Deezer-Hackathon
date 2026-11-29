// Énergie mesurée sur l'extrait de 30 s : sonie intégrée (EBU R128) + brillance (centroïde spectral) + densité d'attaques.
import { spawnSync } from 'node:child_process';
export function measure(file) {
  const run = af => { const r = spawnSync('ffmpeg', ['-hide_banner', '-nostats', '-i', file, '-af', af, '-f', 'null', '-'], { encoding: 'utf8', maxBuffer: 64 << 20 }); return (r.stdout || '') + (r.stderr || ''); };
  const r128 = run('ebur128');
  const I = parseFloat((r128.match(/I:\s+(-?[\d.]+) LUFS/g) || []).pop()?.match(/-?[\d.]+/)[0] ?? -20);
  const LRA = parseFloat((r128.match(/LRA:\s+([\d.]+) LU/g) || []).pop()?.match(/[\d.]+/)[0] ?? 8);
  const sp = run('aspectralstats=measure=centroid+flux,ametadata=print:key=lavfi.aspectralstats.1.centroid:file=-');
  const cents = [...sp.matchAll(/centroid=([\d.]+)/g)].map(m => +m[1]);
  const centroid = cents.length ? cents.reduce((a, b) => a + b, 0) / cents.length : 2000;
  return { lufs: I, lra: LRA, centroid };
}
export function energyOf(m) { // 0..1
  const l = Math.max(0, Math.min(1, (m.lufs + 16) / 10));
  const c = Math.max(0, Math.min(1, (m.centroid - 1200) / 2600));
  const d = Math.max(0, Math.min(1, 1 - (m.lra - 3) / 12));
  return Math.round((0.55 * l + 0.3 * c + 0.15 * d) * 100) / 100;
}
