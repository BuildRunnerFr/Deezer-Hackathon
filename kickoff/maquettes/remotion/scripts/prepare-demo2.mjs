// Démo 2 : carte pilotée à la voix, du rap français vers la chanson, file qui change.
import fs from 'node:fs';
import { getTracks } from './tracks.mjs';
const M = JSON.parse(fs.readFileSync(new URL('../public/data/map.json', import.meta.url)));
const idx = name => { const i = M.nodes.findIndex(n => n.n === name); if (i < 0) throw new Error('absent ' + name); return i; };
const START = 'Maes', OLD = ['Niska', 'Koba LaD', 'Kaaris', 'Leto', 'Djadja & Dinaz', 'Ninho'];
const NEXT = 'Feu! Chatterton', NEW = ['Ben Mazué', 'Grand Corps Malade', 'Coeur De Pirate', 'Renaud', 'Francis Cabrel', 'Serge Gainsbourg'];
const all = [START, ...OLD, NEXT, ...NEW].map(idx);
const tr = await getTracks(all.map(i => M.nodes[i].tid));
const row = (i, k) => ({ idx: i, ...tr[k] });
const out = { start: row(all[0], 0), old: OLD.map((_, k) => row(all[1 + k], 1 + k)), next: row(all[1 + OLD.length], 1 + OLD.length), neu: NEW.map((_, k) => row(all[2 + OLD.length + k], 2 + OLD.length + k)),
  routeCtrl: [[166, -52], [110, -78], [52, -104], [-12, -142], [-48, -170], [-60, -212], [-58, -252]] };
fs.writeFileSync(new URL('../public/data/demo2.json', import.meta.url), JSON.stringify(out, null, 1));
console.log([out.start, ...out.old, out.next, ...out.neu].map(t => `${t.artist} – ${t.title} (${t.dur}s, bpm ${t.bpm})`).join('\n'));
