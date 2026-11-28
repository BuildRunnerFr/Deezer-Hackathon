// Banc sur les vrais fredonnements (data/hum/essais/recu-*.wav) : hum2song, ACRCloud et moteur local, en top 1 et top 3,
// puis la chaîne de l'application (ACRCloud + hum2song) et le calibrage du seuil. ACRCloud n'est PAS rappelé : on relit
// le .json gardé à côté de chaque WAV. Prérequis : `npm run hum2song` ; pour la colonne « local, même catalogue »,
// une fois `data/hum/py/bin/python track1/scripts/hum/h2s.py contours-locaux`.
//   node scripts/hum/h2s-essais.ts            (depuis track1/)
import {readFileSync, existsSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {decodeWav, encodeWav} from '../../src/hum/wav.ts';
import {identifyWithMelody, loadMelody, createDeezer, type Candidate} from '../../src/hum/contracts.ts';
import {identifyWithHum2song, type Hum2songMatch} from '../../src/hum/hum2song.ts';
import {rankHum, secondOpinion, workKey, H2S_SURE, H2S_MARGIN} from '../../src/hum/routes.ts';

const repo = fileURLToPath(new URL('../../../', import.meta.url));
const essais = join(repo, 'data', 'hum', 'essais');
const MENINA = [3045191821, 'Menina de Vermelho'] as const;
const DADDY = [1404533132, 'Daddy chocolat'] as const;
const ANOTHER = [65723649, 'Another Love'] as const;
const RR = [667799802, 'RR 9.1'] as const;
const PAPA = [69879250, 'Papaoutai'] as const;
const SIRENES = [81263834, 'Le chant des sirènes'] as const;
// Titre attendu de chaque prise (étiquettes de Titouan ; 172642 : probablement Another Love).
const LABELS: Record<string, readonly [number, string]> = {
  '155909': MENINA, '160003': MENINA, '172902': MENINA, '160027': DADDY, '160152': PAPA,
  '163928': ANOTHER, '172642': ANOTHER, '171226': RR, '170151': RR, '170340': RR,
  // Soirée du 28 : 212559 et 212803 d'après la prise et la précision suivantes ; 213045 d'après ACRCloud à 0,99.
  '212559': SIRENES, '212803': SIRENES, '213045': PAPA, '215946': [3484365861, 'PARISIENNE'],
  // 233802 et 234007 d'après ACRCloud à 0,96 et plus ; 234517 et 234546 : les paroles transcrites sont les siennes.
  '233802': PAPA, '234007': PAPA, '234430': MENINA, '234517': SIRENES, '234546': SIRENES,
};
const isIt = (c: {trackId: number; title: string}, [id, title]: readonly [number, string]) => c.trackId === id || workKey(c.title) === workKey(title);
const rankOf = (list: {trackId: number; title: string}[], want: readonly [number, string]) => {
  const at = list.findIndex(c => isIt(c, want));
  return at < 0 ? 0 : at + 1;
};
const show = (rank: number) => (rank ? String(rank) : '–');

// L'air commence après la phrase dite au début (speechEnd, quand la transcription l'a donné).
function cut(wav: Buffer, speechEnd: number): Buffer {
  if (!(speechEnd > 0)) return wav;
  const pcm = decodeWav(wav);
  return encodeWav(pcm.samples.slice(Math.floor(speechEnd * pcm.sampleRate)), pcm.sampleRate);
}

const melody = await loadMelody();
const fullIndexFile = join(repo, 'data', 'hum', 'h2s', 'index-local.json');
const fullIndex = existsSync(fullIndexFile) ? JSON.parse(readFileSync(fullIndexFile, 'utf8')) : null;
const deezer = createDeezer();
const ENGINES = ['hum2song', 'ACRCloud', 'local (index de l’app)', 'local (même catalogue)', 'app : ACRCloud + hum2song'] as const;
const ranks: Record<string, number[]> = Object.fromEntries(ENGINES.map(e => [e, []]));
const rows: string[] = [], rightTop: string[] = [], wrongTop: string[] = [], others: string[] = [];

for (const file of readdirSync(essais).filter(f => /^recu-\d{8}-\d{6}(-\d+)?\.wav$/.test(f)).sort()) {
  const stamp = file.slice('recu-20261128-'.length, -4);
  const jsonFile = join(essais, file.slice(0, -4) + '.json');
  const saved = existsSync(jsonFile) ? JSON.parse(readFileSync(jsonFile, 'utf8')) : {};
  const wav = cut(readFileSync(join(essais, file)), Number(saved.speechEnd) || 0);
  const hum: Hum2songMatch[] = await identifyWithHum2song(wav, process.env, fetch, 30_000);
  const want = LABELS[stamp];
  const first = hum[0], gap = first ? first.score - (hum[1]?.score ?? 0) : 0;
  if (!want) { // prise sans étiquette, ou précision parlée : sert à voir ce que hum2song affirmerait à tort
    if (first) others.push(`${stamp} ${saved.kind === 'refine' ? '(parole)' : '(sans étiquette)'} : ${first.score.toFixed(3)} (+${gap.toFixed(3)}) ${first.artist} — ${first.title}`);
    continue;
  }
  if (!hum.length) throw new Error(`hum2song ne répond pas (${stamp}) : lance « npm run hum2song » dans track1/`);
  const acr: Candidate[] = (saved.candidates || []).filter((c: Candidate) => c.source === 'acr');
  const pcm = decodeWav(wav);
  const local = await identifyWithMelody(pcm.samples, pcm.sampleRate, repo);
  const full = melody && fullIndex ? melody.matchHum(melody.pitchContour(pcm.samples, pcm.sampleRate), fullIndex, 5)
    .map(m => ({...m, title: fullIndex.tracks.find((t: any) => t.trackId === m.trackId)?.title || ''})) : [];
  // Chaîne de l'application : la sortie ACRCloud enregistrée repasse par rankHum, puis le second avis.
  const app = await secondOpinion(await rankHum(acr, [], false, deezer), hum, deezer);
  const got = [rankOf(hum, want), rankOf(acr, want), rankOf(local, want), rankOf(full, want), rankOf(app.top, want)];
  ENGINES.forEach((e, i) => ranks[e].push(got[i]));
  rows.push(`| ${stamp} | ${want[1]} | ${got.map(show).join(' | ')}${app.found ? (got[4] === 1 ? ' (trouvé)' : ' (FAUX trouvé)') : ''} | ${first.score.toFixed(3)} (+${gap.toFixed(3)}) ${first.title} |`);
  const wrong = hum.find(c => !isIt(c, want));
  if (isIt(first, want)) rightTop.push(`${first.score.toFixed(3)} (+${gap.toFixed(3)})`);
  if (wrong) wrongTop.push(wrong.score.toFixed(3));
}

console.log(`Rang du bon titre (– : absent des candidats renvoyés)\n\n| prise | attendu | ${ENGINES.join(' | ')} | 1er de hum2song |\n|${'---|'.repeat(ENGINES.length + 3)}`);
console.log(rows.join('\n'));
console.log(`\n| moteur | top 1 | top 3 |\n|---|---|---|`);
for (const e of ENGINES) {
  if (e === 'local (même catalogue)' && !fullIndex) continue;
  const n = ranks[e].length;
  console.log(`| ${e} | ${ranks[e].filter(r => r === 1).length}/${n} | ${ranks[e].filter(r => r >= 1 && r <= 3).length}/${n} |`);
}
console.log(`\nCalibrage (seuil actuel ${H2S_SURE}, avance ${H2S_MARGIN})`);
console.log(`  score du bon titre quand il est 1er (avance) : ${rightTop.join(', ') || 'jamais'}`);
console.log(`  meilleur score d'un mauvais titre, prise par prise : ${wrongTop.join(', ')}`);
console.log(`  autres prises (1er de hum2song) :\n    ${others.join('\n    ')}`);
