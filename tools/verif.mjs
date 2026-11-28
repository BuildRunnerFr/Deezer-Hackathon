// Vérification du projet. Le dépôt porte deux sous-projets : `track1/` (track 1, web) et `track2/` (track 2, Python).
// Pour `track1/` avec un package.json : les scripts npm qui existent parmi lint, typecheck, test, build
// (ou le seul script « verifier » s'il existe). Pour `track2/` avec un pyproject.toml : ruff si [tool.ruff] est configuré, pytest si track2/tests existe.
// Puis les commandes propres au lot déclarées dans son ticket (ligne **Vérification**, lues par tools/lot.mjs avec cache). Code 1 si l'une échoue.
// Aucun sous-projet : « pas encore de projet », code 0. Un sous-projet sans aucune vérification : code 1 (une vérification vide n'est pas verte).
import { execSync, execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { trouverTicket } from './lot.mjs';

const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const etapes = []; // [nom, commande, dossier]
let projets = 0;

const track1 = join(dir, 'track1');
if (existsSync(join(track1, 'package.json'))) {
  projets++;
  const scripts = JSON.parse(readFileSync(join(track1, 'package.json'), 'utf8')).scripts || {};
  const noms = scripts.verifier ? ['verifier'] : ['lint', 'typecheck', 'test', 'build'].filter((s) => scripts[s]);
  if (!noms.length) { console.log('❌ track1/package.json sans script lint/typecheck/test/build/verifier : une vérification vide n’est pas verte. Ajoute au moins un script.'); process.exit(1); }
  for (const s of noms) etapes.push([`track1 · ${s}`, `npm run ${s} --silent`, track1]);
}

const track2 = join(dir, 'track2');
if (existsSync(join(track2, 'pyproject.toml'))) {
  projets++;
  const avant = etapes.length;
  if (/^\[tool\.ruff/m.test(readFileSync(join(track2, 'pyproject.toml'), 'utf8'))) etapes.push(['track2 · ruff', 'uv run ruff check .', track2]);
  if (existsSync(join(track2, 'tests'))) etapes.push(['track2 · pytest', 'uv run pytest -q', track2]);
  if (etapes.length === avant) { console.log('❌ track2/pyproject.toml sans [tool.ruff] ni dossier track2/tests : une vérification vide n’est pas verte. Ajoute au moins un test.'); process.exit(1); }
}

if (!projets) { console.log('Pas de track1/package.json ni de track2/pyproject.toml : pas encore de projet à vérifier.'); process.exit(0); }

try {
  const branche = execFileSync('git', ['branch', '--show-current'], { cwd: dir, encoding: 'utf8', stdio: 'pipe' }).trim();
  if (/^lot\//.test(branche)) {
    const ticket = trouverTicket(branche.slice(4), dir);
    for (const [k, cmd] of (ticket?.verification || []).entries()) etapes.push([`lot ${branche.slice(4)}${k ? ' ' + (k + 1) : ''}`, cmd, dir]);
  }
} catch {}

let ok = true;
for (const [nom, cmd, cwd] of etapes) {
  const debut = Date.now();
  try {
    execSync(cmd, { cwd, stdio: 'pipe', encoding: 'utf8', shell: true, env: { ...process.env, CI: '1', FORCE_COLOR: '0' } });
    console.log(`✅ ${nom} (${((Date.now() - debut) / 1000).toFixed(1)} s)`);
  } catch (e) {
    ok = false;
    const log = `${e.stdout || ''}\n${e.stderr || ''}`.trim().split('\n').slice(-25).join('\n');
    console.log(`❌ ${nom} a échoué :\n${log}`);
    break;
  }
}
process.exit(ok ? 0 : 1);
