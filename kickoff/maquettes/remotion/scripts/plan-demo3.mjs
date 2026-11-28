// Démo 3 : plan initial (40 min, montée) puis replanification « atterris en douceur dans 20 min ».
import fs from 'node:fs';
const P = JSON.parse(fs.readFileSync(new URL('../cache/demo3-pool.json', import.meta.url)));
const adj = new Map(P.adj); const items = P.items.map(t => ({ ...t, title: t.title.replace(/\s*\[.*?\]\s*/g, '').replace(/\s*\(feat\..*?\)/i, '') }));
const by = a => items.find(t => t.artist === a);
const played = [by('Daft Punk'), by('Mark Ronson')]; const current = by('Jamiroquai');
const used = new Set([...played, current].map(t => t.id));
function plan(targetAt, startT, endT, prev) {
  const out = []; let t = startT; let last = prev;
  while (t < endT - 60) {
    const goal = targetAt(t + 100);
    const cand = items.filter(x => !used.has(x.id));
    cand.sort((a, b) => { const na = (adj.get(last.idx) || []).includes(a.idx) ? 0.04 : 0, nb = (adj.get(last.idx) || []).includes(b.idx) ? 0.04 : 0; return (Math.abs(a.energy - goal) - na) - (Math.abs(b.energy - goal) - nb); });
    const pick = cand[0]; if (!pick) break; used.add(pick.id); out.push({ ...pick, start: t, target: goal }); t += pick.dur; last = pick;
  }
  return out;
}
let t = 0; const hist = played.map(p => { const o = { ...p, start: t }; t += p.dur; return o; });
const cur = { ...current, start: t }; const afterCur = t + current.dur;
const NOW = t + 95; // moment de l'interruption, en secondes de session
const usedBefore = new Set(used);
const rise = s => 0.55 + 0.42 * Math.min(1, s / (28 * 60)) - (s > 30 * 60 ? 0.1 * (s - 30 * 60) / 600 : 0);
const oldQ = plan(rise, afterCur, 40 * 60, current);
used.clear(); for (const id of usedBefore) used.add(id);
const LAND = NOW + 20 * 60;
const land = s => { const k = Math.max(0, Math.min(1, (s - NOW) / (LAND - NOW))); return current.energy + (0.4 - current.energy) * (0.5 - 0.5 * Math.cos(Math.PI * k)); };
const newQ0 = plan(s => Math.max(0.41, land(s)), afterCur, LAND - 100, current).sort((a, b) => b.energy - a.energy);
let tt = afterCur; const newQ = newQ0.map(x => { const o = { ...x, start: tt }; tt += x.dur; return o; });
const nxt = newQ[0];
const friend = [...hist, cur].find(p => (adj.get(p.idx) || []).includes(nxt.idx));
const fmt = e => e.toFixed(2).replace('.', ',');
const why = `${friend ? `${nxt.artist} est un voisin direct de ${friend.artist}, que tu as écouté il y a ${Math.round((NOW - friend.start) / 60)} min. ` : ''}Son énergie (${fmt(nxt.energy)}) commence la descente.`;
const out = { played: hist, current: cur, now: NOW, land: LAND, oldQ, newQ, why, total0: oldQ.length ? oldQ[oldQ.length - 1].start + oldQ[oldQ.length - 1].dur : 2400 };
fs.writeFileSync(new URL('../public/data/demo3.json', import.meta.url), JSON.stringify(out, null, 1));
const show = q => q.map(x => `${Math.round(x.start / 60)}' ${x.energy.toFixed(2)} ${x.artist} – ${x.title}`).join('\n');
console.log('AVANT\n' + show([...hist, cur, ...oldQ]) + '\nAPRÈS\n' + show(newQ) + '\nPOURQUOI : ' + why);
