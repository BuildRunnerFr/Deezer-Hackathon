// Calcule un trajet en ligne de commande et remplit le cache des vérifications humaines (utile avant la démo).
// Usage, depuis track1/ : node src/plan/cli.ts --from Paris --via "drill UK" --to samba [--end 3045191821] [--minutes 30] [--avoid "Années 80"] [--json]
import {loadGraph} from './graph.ts';
import {createVerifier} from './humans.ts';
import {plan} from './plan.ts';
import {createOwnTrack} from './tracks.ts';

const args = process.argv.slice(2);
const values = (name: string) => args.flatMap((a, i) => (a === `--${name}` && args[i + 1] ? [args[i + 1]] : []));
const result = await plan(
  {from: values('from')[0] || 'Paris', via: args.includes('--from') || args.includes('--via') ? values('via') : ['drill UK'], to: values('to')[0] || 'samba', minutes: Number(values('minutes')[0]) || undefined, avoid: values('avoid'), end: Number(values('end')[0]) || undefined},
  {graph: loadGraph(), verify: createVerifier(), own: createOwnTrack()},
);
if (args.includes('--json')) console.log(JSON.stringify(result, null, 1));
else {
  console.log(result.stops.map((s) => `${s.role} « ${s.label} » → ${s.zone || 'artiste'}`).join('\n'));
  for (const [k, t] of result.tracks.entries()) console.log(`${String(k + 1).padStart(2)}. ${t.underground ? '★ ' : ''}${t.artist} · ${t.title}\n    ${t.why}`);
}
