// Moteur local de Titouan (melody.ts, matchHum) sur les mêmes requêtes.
import { readFileSync } from 'node:fs';
import { matchHum } from '../../src/hum/melody.ts';
const D = process.argv[2];
const index = JSON.parse(readFileSync(`${D}/index-local.json`, 'utf8'));
for (const m of ['brut', 'deforme']) {
  const qs = JSON.parse(readFileSync(`${D}/requetes-${m}.json`, 'utf8'));
  let t1 = 0, t3 = 0, ms = 0;
  for (const q of qs) {
    const t0 = performance.now();
    const r = matchHum(q.hum.map((v) => v ?? NaN), index, 3).map((x) => x.trackId);
    ms += performance.now() - t0;
    t1 += r[0] === q.trackId; t3 += r.includes(q.trackId);
  }
  console.log(`local    ${m.padEnd(8)} : ${qs.length} requêtes, top 1 ${t1} (${Math.round(100 * t1 / qs.length)} %), top 3 ${t3} (${Math.round(100 * t3 / qs.length)} %), ${Math.round(ms / qs.length)} ms/requête`);
}
