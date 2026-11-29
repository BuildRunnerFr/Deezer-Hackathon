// Banc d'essai automatique du fredonnement : fait passer des fredonnements (synthèse et vrais essais) par NOTRE chaîne réelle,
// identifyWithAcr (acr.ts) puis rankHum (fusion de routes.ts), et mesure top 1, top 3, « trouvé » juste ou faux, temps de réponse.
// Usage (depuis la racine du dépôt, clés par l'environnement, jamais lues ici) :
//   node --env-file-if-exists=<checkout>/track1/.env track1/scripts/hum/banc.ts --data <data/hum> --set synth|reel|tout
//        [--label nom] [--only motif] [--limit n] [--prepare '{"…": …}'] [--route fingerprint|audio|both] [--audio-rate 8000|16000] [--dry]
// --route : empreinte calculée ici (défaut), prise nettoyée envoyée en data_type=audio, ou les deux fusionnées.
// --dry : n'envoie rien à ACRCloud (seules les réponses déjà en cache comptent ; les autres sont sautées).
// --second : ajoute le second avis hum2song (serveur lancé) ; chaque ligne garde alors la liste sans lui (base) et ses réponses (hum).
// Quota : 300 requêtes ACRCloud au plus, 2 par seconde, réponses en cache par empreinte (banc-acr.ts).
// Sorties dans <data>/banc/ : resultats-<horodatage>.json et RESUME.md (historique de toutes les passes). Rien dans git.
import {createHash} from 'node:crypto';
import {existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync} from 'node:fs';
import {join, resolve, dirname, basename} from 'node:path';
import {fileURLToPath} from 'node:url';
import {identifyWithAcr, fingerprintWithSdk, type Fingerprints, type Route} from '../../src/hum/acr.ts';
import {rankHum, secondOpinion, workKey, type RankOptions} from '../../src/hum/routes.ts';
import {identifyWithHum2song} from '../../src/hum/hum2song.ts';
import {createDeezer, type Candidate} from '../../src/hum/contracts.ts';
import {prepareHum, mergeWindows, type PrepareOptions} from '../../src/hum/prepare.ts';
import {createBancTransport, deezerCache, readQuota, QUOTA_MAX} from './banc-acr.ts';

const here = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const flag = (n: string, d?: string) => {const i = argv.indexOf(`--${n}`); return i >= 0 ? argv[i + 1] : d;};
const DATA = resolve(flag('data', process.env.HUM_DATA || resolve(here, '../../../data/hum'))!);
const BANC = join(DATA, 'banc');
const SET = flag('set', 'synth')!;
const LABEL = flag('label', 'base')!;
const ONLY = flag('only');
const LIMIT = Number(flag('limit', '0'));
const DRY = argv.includes('--dry');
const SECOND = argv.includes('--second');
const ROUTE = flag('route', 'fingerprint') as Route;
const AUDIO_RATE = Number(flag('audio-rate', '8000'));
const PREPARE: PrepareOptions = JSON.parse(flag('prepare', '{}')!);
const RANK: RankOptions = JSON.parse(flag('rank', '{}')!);

type Case = {file: string; path: string; set: 'synth' | 'reel'; trackId: number; title: string; artist: string; meta?: Record<string, unknown>};

function cases(): Case[] {
  const out: Case[] = [];
  if (SET !== 'reel') {
    const manifest = JSON.parse(readFileSync(join(BANC, 'fredons.json'), 'utf8'));
    // Mélodie quasi absente (RMVPE ne suit que la voix : piano seul, par exemple) : pas un fredonnement crédible, écarté.
    for (const [file, m] of Object.entries<any>(manifest)) if (m.voise >= 0.2) out.push({file, path: join(BANC, 'fredons', file), set: 'synth', trackId: m.trackId, title: m.title, artist: m.artist, meta: m});
  }
  if (SET !== 'synth') {
    const labels = JSON.parse(readFileSync(join(BANC, 'etiquettes.json'), 'utf8'));
    for (const [file, l] of Object.entries<any>(labels)) if (l.trackId) out.push({file, path: join(DATA, 'essais', file), set: 'reel', trackId: l.trackId, title: l.title, artist: l.artist});
  }
  const sel = out.filter(c => !ONLY || new RegExp(ONLY).test(c.file) || new RegExp(ONLY, 'i').test(c.title));
  return LIMIT ? sel.slice(0, LIMIT) : sel;
}

// Empreintes en cache par contenu du WAV préparé (le calcul par uv prend environ une seconde).
async function fingerprint(wav: Buffer, env: NodeJS.ProcessEnv): Promise<Fingerprints | null> {
  const dir = join(BANC, 'fp-cache'); mkdirSync(dir, {recursive: true});
  const f = join(dir, createHash('sha256').update(wav).digest('hex') + '.json');
  if (existsSync(f)) {const j = JSON.parse(readFileSync(f, 'utf8')); return {sampleHum: j.h ? Buffer.from(j.h, 'base64') : undefined, sample: j.s ? Buffer.from(j.s, 'base64') : undefined};}
  const p = await fingerprintWithSdk(wav, env);
  if (p) writeFileSync(f, JSON.stringify({h: p.sampleHum?.toString('base64'), s: p.sample?.toString('base64')}));
  return p;
}

const plain = (s: string) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// Juste : même identifiant, ou même œuvre (titre normalisé) du même artiste principal (autre édition du même titre).
export function sameSong(c: Pick<Candidate, 'trackId' | 'title' | 'artist'>, k: Case): boolean {
  if (c.trackId === k.trackId) return true;
  const a = plain(k.artist).split(' ')[0];
  return workKey(c.title) === workKey(k.title) && !!a && plain(c.artist).includes(a);
}

const {transport, stats, last} = createBancTransport(BANC, DRY ? {max: 0} : {});
const deezer = createDeezer(path => deezerCache(join(BANC, 'deezer-cache'))(`https://api.deezer.com${path}`).then(r => r.json()), Date.now, 0);

const rows: any[] = [];
const list = cases();
console.log(`${list.length} cas · passe « ${LABEL} » · préparation ${JSON.stringify(PREPARE)} · classement ${JSON.stringify(RANK)} · quota ${readQuota(BANC).count}/${QUOTA_MAX}`);
for (const k of list) {
  const raw = readFileSync(k.path);
  const t0 = performance.now();
  let acr: Candidate[] | null, error: string | undefined;
  const wavs = prepareHum(raw, PREPARE);
  try {
    // Plusieurs fenêtres possibles : on garde, par titre, la meilleure confiance (fusion des listes).
    const lists: Candidate[][] = [];
    for (const w of wavs) lists.push(await identifyWithAcr(w, {transport, env: process.env, fingerprint, route: ROUTE, audioRate: AUDIO_RATE}) as Candidate[]);
    acr = lists.length > 1 ? mergeWindows(lists) : lists[0];
  } catch (e: any) {
    error = String(e?.message || e);
    if (/quota_atteint/.test(error)) {console.log(`⛔ ${error} : arrêt.`); if (!DRY) break; else {continue;}}
    acr = null;
  }
  const ms = Math.round(performance.now() - t0);
  const base = await rankHum(acr, [], false, deezer, RANK);
  const hum = SECOND ? await identifyWithHum2song(raw, process.env, fetch, 60_000) : [];
  const {top, found} = await secondOpinion(base, hum, deezer);
  const rank = top.findIndex(c => sameSong(c, k)) + 1;
  const rawRank = (acr || []).findIndex(c => sameSong(c, k)) + 1;
  const row = {
    ...(SECOND ? {base: {top: base.top, found: base.found, useLocal: base.useLocal, engine: base.engine}, hum} : {}),
    file: k.file, set: k.set, expected: {trackId: k.trackId, title: k.title, artist: k.artist}, meta: k.meta,
    top: top.map(c => ({trackId: c.trackId, title: c.title, artist: c.artist, confidence: c.confidence})),
    acr: (acr || []).map(c => ({trackId: c.trackId, title: c.title, artist: c.artist, confidence: c.confidence})),
    found, rank, rawRank, top1: rank === 1, top3: rank >= 1 && rank <= 3, foundRight: found && rank === 1, falsePositive: found && rank !== 1,
    ms, acrMs: last().ms, cached: last().cached, windows: wavs.length, error,
  };
  rows.push(row);
  if (!argv.includes('--quiet')) console.log(`${row.top1 ? '✅' : row.top3 ? '🟡' : '❌'} ${k.file.padEnd(32)} ${k.artist} — ${k.title} → ${top[0] ? `${top[0].title} (${top[0].artist}) ${top[0].confidence.toFixed(2)}` : '∅'}${found ? ' [trouvé]' : ''}${error ? ` ⚠ ${error.slice(0, 60)}` : ''}${row.cached ? '' : ' ·req'}`);
}

const summarize = (rs: any[]) => {
  const n = rs.length || 1;
  const pct = (f: (r: any) => boolean) => Math.round((rs.filter(f).length / n) * 1000) / 10;
  return {n: rs.length, top1: pct(r => r.top1), top3: pct(r => r.top3), found: pct(r => r.found), foundRight: pct(r => r.foundRight), falsePositive: pct(r => r.falsePositive), msMedian: rs.map(r => r.ms).sort((a, b) => a - b)[Math.floor(rs.length / 2)] ?? 0};
};
const synth = rows.filter(r => r.set === 'synth'), reel = rows.filter(r => r.set === 'reel');
const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\..*/, '').replace('T', '-');
const result = {label: LABEL, at: new Date().toISOString(), route: ROUTE, audioRate: AUDIO_RATE, prepare: PREPARE, rank: RANK, dry: DRY, acr: {...stats, quota: readQuota(BANC).count}, synth: summarize(synth), reel: summarize(reel), rows};
if (rows.length && !argv.includes('--no-save')) writeFileSync(join(BANC, `resultats-${stamp}-${LABEL}.json`), JSON.stringify(result, null, 1));
console.log(`\nSynthèse : ${JSON.stringify(result.synth)}\nVrais WAV : ${JSON.stringify(result.reel)}\nACRCloud : ${stats.sent} envoyées, ${stats.cached} en cache, quota ${readQuota(BANC).count}/${QUOTA_MAX}`);
if (!argv.includes('--no-save')) writeSummary();

// RESUME.md : historique de toutes les passes, puis détail par titre et par genre de la dernière passe.
function writeSummary() {
  const files = readdirSync(BANC).filter(f => /^resultats-.*\.json$/.test(f)).sort();
  const all = files.map(f => JSON.parse(readFileSync(join(BANC, f), 'utf8')));
  const line = (r: any, s: any) => s.n ? `${s.n} | ${s.top1} % | ${s.top3} % | ${s.foundRight} % | ${s.falsePositive} % | ${s.msMedian} ms` : '— | | | | |';
  let md = `# Banc d'essai du fredonnement\n\nGénéré par track1/scripts/hum/banc.ts. Données locales (jamais dans git). Quota ACRCloud consommé : ${readQuota(BANC).count}/${QUOTA_MAX}.\n\n`;
  md += `Top 1 / top 3 : bon titre en 1re / dans les 3 premières places après la fusion de routes.ts. Trouvé juste : found et top 1 juste. Faux positif : found sur un mauvais titre.\n\n`;
  md += `| Passe | Fichier | Synthèse : n | top 1 | top 3 | trouvé juste | faux positifs | temps médian | Vrais WAV : n | top 1 | top 3 | trouvé juste | faux positifs | temps médian |\n|---|---|---|---|---|---|---|---|---|---|---|---|---|---|\n`;
  for (const [i, r] of all.entries()) md += `| ${r.label}${r.dry ? ' (cache)' : ''} | ${files[i]} | ${line(r, r.synth)} | ${line(r, r.reel)} |\n`;
  const lastRun = all[all.length - 1];
  if (lastRun) {
    md += `\n## Dernière passe : ${lastRun.label}\n\nPréparation : \`${JSON.stringify(lastRun.prepare)}\` · classement : \`${JSON.stringify(lastRun.rank || {})}\`\n\n`;
    const genres = new Map<string, any[]>();
    for (const r of lastRun.rows) {const g = r.set === 'reel' ? 'vrais WAV' : r.meta?.genre || '?'; genres.set(g, [...(genres.get(g) || []), r]);}
    md += `| Groupe | n | top 1 | top 3 | faux positifs |\n|---|---|---|---|---|\n`;
    for (const [g, rs] of genres) {const s = summarize(rs); md += `| ${g} | ${s.n} | ${s.top1} % | ${s.top3} % | ${s.falsePositive} % |\n`;}
    md += `\n| Fichier | Attendu | Variante | Rang | 1er proposé | Trouvé |\n|---|---|---|---|---|---|\n`;
    for (const r of lastRun.rows) {
      const m = r.meta ? `${r.meta.style} ${r.meta.duree} s, ${r.meta.transpo >= 0 ? '+' : ''}${r.meta.transpo} dt, tempo ${r.meta.tempo}, SNR ${r.meta.snr_db} dB` : 'vrai';
      md += `| ${r.file} | ${r.expected.artist} — ${r.expected.title} | ${m} | ${r.rank || '—'} | ${r.top[0] ? `${r.top[0].artist} — ${r.top[0].title} (${r.top[0].confidence})` : '∅'} | ${r.found ? (r.top1 ? 'oui, juste' : 'oui, FAUX') : 'non'} |\n`;
    }
  }
  writeFileSync(join(BANC, 'RESUME.md'), md);
}
