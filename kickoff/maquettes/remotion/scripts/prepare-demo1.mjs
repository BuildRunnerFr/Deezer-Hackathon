// Démo 1 : constellation, lasso Soul/Motown, route vers le Jazz vocal. Écrit public/data/demo1.json.
import fs from 'node:fs';
import { smoothPath, pointInPoly, distToPolyline } from './geo.mjs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const L = JSON.parse(fs.readFileSync(new URL('../cache/layout-tops.json', import.meta.url)));
const idx = name => { const i = M.nodes.findIndex(n => n.n === name); if (i < 0) console.warn('absent', name); return i; };
const MINE = ['Daft Punk', 'Justice', 'Jamiroquai', 'Phoenix', "L'Impératrice", 'Radiohead', 'Angèle', 'Feu! Chatterton', 'Serge Gainsbourg', 'Nils Frahm', 'Kendrick Lamar', 'Kanye West', 'Fela Kuti', 'Burna Boy', 'SZA', 'Amy Winehouse', 'Stevie Wonder', 'Nina Simone'].map(idx).filter(i => i >= 0);
// ordre de la constellation : plus proche voisin depuis le premier
const order = [MINE[0]]; const rest = new Set(MINE.slice(1));
while (rest.size) { const a = M.nodes[order[order.length - 1]]; let b = null, bd = 1e9; for (const j of rest) { const d = Math.hypot(M.nodes[j].x - a.x, M.nodes[j].y - a.y); if (d < bd) { bd = d; b = j; } } order.push(b); rest.delete(b); }
const lassoCtrl = [[188, 352], [232, 345], [276, 356], [300, 384], [290, 414], [252, 428], [208, 424], [182, 400]];
const lasso = smoothPath(lassoCtrl, true, 10);
const routeCtrl = [[185, 412], [140, 420], [100, 428], [62, 436], [24, 470], [-10, 505], [-32, 522]];
const route = smoothPath(routeCtrl, false, 10);
const inside = M.nodes.map((n, i) => i).filter(i => pointInPoly(M.nodes[i].x, M.nodes[i].y, lasso));
const pick = (ids, k) => { const seen = new Set(); const out = []; for (const i of ids) { const n = M.nodes[i]; if (!n.tid || seen.has(n.tid) || /christmas|noël/i.test(n.t)) continue; seen.add(n.tid); out.push(i); if (out.length >= k) break; } return out; };
const lassoSel = pick([...inside].sort((a, b) => M.nodes[b].f - M.nodes[a].f), 8);
const near = M.nodes.map((n, i) => ({ i, ...distToPolyline(n.x, n.y, route) })).filter(o => o.d < 14 && !inside.includes(o.i));
const routeSel = pick(near.sort((a, b) => M.nodes[b.i].f - M.nodes[a.i].f).map(o => o.i), 7).map(i => ({ i, t: near.find(o => o.i === i).t })).sort((a, b) => a.t - b.t);
const HOVER = idx('Stevie Wonder'), NEAR = idx('Marvin Gaye');
const ids = [...new Set([M.nodes[HOVER].tid, M.nodes[NEAR].tid, ...lassoSel.map(i => M.nodes[i].tid), ...routeSel.map(o => M.nodes[o.i].tid)])];
const tr = await getTracks(ids);
const T = Object.fromEntries(tr.filter(Boolean).map(t => [t.id, t]));
const row = i => ({ idx: i, ...T[M.nodes[i].tid] });
const out = { mine: order, inside, lassoCtrl, routeCtrl, hover: row(HOVER), near: row(NEAR), lasso: lassoSel.map(row), route: routeSel.map(o => ({ ...row(o.i), t: o.t })) };
fs.writeFileSync(new URL('../public/data/demo1.json', import.meta.url), JSON.stringify(out, null, 1));
console.log('mine', order.map(i => M.nodes[i].n).join(' > '));
console.log('dans le lasso', inside.length, '→', out.lasso.map(r => r.artist + ' – ' + r.title).join(' | '));
console.log('route', out.route.map(r => r.artist + ' – ' + r.title + ' @' + r.t.toFixed(2)).join(' | '));
console.log('survol', out.hover.title, '/ approche', out.near.title);
