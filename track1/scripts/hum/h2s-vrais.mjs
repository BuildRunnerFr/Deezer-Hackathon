// Moteur local (melody.ts) et ACRCloud (réponse gardée par la vitrine à côté du WAV) sur les vrais fredonnements.
import { readFileSync, existsSync } from 'node:fs';
import { decodeWav } from '../../src/hum/wav.ts';
import { pitchContour, matchHum } from '../../src/hum/melody.ts';
const D = process.argv[2];
const K8 = process.argv[3] || 'data/hum'; // dossier data/hum de la vitrine (index.json, contours/)
const cases = JSON.parse(readFileSync(`${D}/vrais.json`, 'utf8'));
const rmvpeIdx = JSON.parse(readFileSync(`${D}/index-local.json`, 'utf8'));             // 100 titres, contours RMVPE
const ids = rmvpeIdx.tracks.map((t) => t.trackId);
const salIdx = { version: 1, tracks: ids.filter((id) => existsSync(`${K8}/contours/${id}.json`)).map((id) => {
  const e = JSON.parse(readFileSync(`${K8}/contours/${id}.json`, 'utf8')); return e.contour ? { trackId: id, title: e.title, artist: e.artist, contours: [e.contour] } : null; }).filter(Boolean) };
const k8Idx = JSON.parse(readFileSync(`${K8}/index.json`, 'utf8'));                      // index de la vitrine (galaxie)
const rankOf = (hum, idx, id) => { if (!idx.tracks.some((t) => t.trackId === id)) return 'absent'; const r = matchHum(hum, idx, idx.tracks.length).findIndex((m) => m.trackId === id); return r >= 0 ? r + 1 : '>pré-tri'; };
const tally = {};
const add = (k, r) => { tally[k] ??= [0, 0, 0]; tally[k][2]++; if (r === 1) tally[k][0]++; if (typeof r === 'number' && r <= 3) tally[k][1]++; };
for (const c of cases) {
  const { samples, sampleRate } = decodeWav(readFileSync(c.file));
  const yin = pitchContour(samples, sampleRate);
  const rm = c.rmvpe.map((v) => v ?? NaN);
  const acrFile = c.file.replace(/\.wav$/, '.json');
  const acr = existsSync(acrFile) ? (JSON.parse(readFileSync(acrFile, 'utf8')).candidates || []) : [];
  const acrRank = acr.findIndex((x) => Number(x.trackId) === c.trackId) + 1 || '>liste';
  const r = {
    'ACRCloud (vitrine)': acrRank,
    'local · index vitrine (saillance) · requête YIN': rankOf(yin, k8Idx, c.trackId),
    'local · 100 titres saillance · requête YIN': rankOf(yin, salIdx, c.trackId),
    'local · 100 titres RMVPE · requête YIN': rankOf(yin, rmvpeIdx, c.trackId),
    'local · 100 titres RMVPE · requête RMVPE': rankOf(rm, rmvpeIdx, c.trackId),
    'hum2song · 100 titres · index voix': c.h2s.voix.rank ?? 'absent',
    'hum2song · 100 titres · index mélange': c.h2s.mix.rank ?? 'absent',
  };
  console.log(`\n${c.file.split('/').pop()} → ${c.trackId}`);
  for (const [k, v] of Object.entries(r)) { console.log(`  ${String(v).padStart(8)}  ${k}`); add(k, v); }
  console.log(`  hum2song voix top 3 : ${c.h2s.voix.top3.map((t) => `${t[0]} — ${t[1]} (${t[2].toFixed(2)})`).join(' | ')}`);
  console.log(`  ACRCloud top 3 : ${acr.slice(0, 3).map((x) => `${x.artist} — ${x.title} (${x.confidence})`).join(' | ')}`);
}
console.log(`\nRésumé (${cases.length} fredonnements ; index vitrine : ${k8Idx.tracks.length} titres ; saillance : ${salIdx.tracks.length} des 100) :`);
for (const [k, [t1, t3, n]] of Object.entries(tally)) console.log(`  top 1 ${t1}/${n}  top 3 ${t3}/${n}  ${k}`);
