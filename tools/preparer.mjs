// Prépare la machine d'un coéquipier, sans rien lui demander. Lancé par le hook de début de session (idempotent, rapide),
// ou à la main : node tools/preparer.mjs
// 1) crochets git du dépôt (.githooks) ; 2) .env créé depuis .env.example s'il manque ; 3) dépendances npm si package.json
// et pas de node_modules ; 4) vérifie gh (GitHub CLI) et git user.name, et dit quoi faire si ça manque. Jamais de valeur de .env affichée.
import { execSync } from 'node:child_process';
import { existsSync, copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const dir = process.env.CLAUDE_PROJECT_DIR || process.cwd();
const run = (cmd) => execSync(cmd, { cwd: dir, encoding: 'utf8', stdio: 'pipe', shell: true }).trim();
const notes = [];

// 1) crochets git
try {
  if (run('git config core.hooksPath') !== '.githooks') { run('git config core.hooksPath .githooks'); notes.push('crochets git branchés (.githooks)'); }
} catch { try { run('git config core.hooksPath .githooks'); notes.push('crochets git branchés (.githooks)'); } catch {} }

// 1 bis) crochets exécutables (git ignore un crochet sans le bit x sur macOS et Linux)
try { if (process.platform !== 'win32') run('chmod +x .githooks/pre-commit .githooks/pre-push'); } catch {}

// 2) .env : créé depuis le modèle, puis ouvert dans l'éditeur pour que l'humain le remplisse (jamais dans le chat)
if (!existsSync(join(dir, '.env')) && existsSync(join(dir, '.env.example'))) {
  copyFileSync(join(dir, '.env.example'), join(dir, '.env'));
  notes.push('.env créé depuis .env.example : remplis-le dans ton éditeur (il vient de s’ouvrir), jamais dans le chat');
  const ouvrir = process.platform === 'win32' ? ['code .env', 'notepad .env'] : process.platform === 'darwin' ? ['code .env', 'open -e .env'] : ['code .env', 'xdg-open .env'];
  for (const c of ouvrir) { try { execSync(c, { cwd: dir, stdio: 'ignore', shell: true, timeout: 5000 }); break; } catch {} }
}

// 3) dépendances
for (const racine of ['.', 'app']) {
  if (existsSync(join(dir, racine, 'package.json')) && !existsSync(join(dir, racine, 'node_modules'))) {
    try { execSync('npm install --no-audit --no-fund --silent', { cwd: join(dir, racine), stdio: 'pipe', shell: true }); notes.push(`dépendances npm installées (${racine})`); }
    catch (e) { notes.push(`npm install a échoué dans ${racine} : ${String(e.message).split('\n')[0].slice(0, 100)}`); }
  }
}
// 3 bis) Python (track 2) : environnement créé par uv (gestionnaire Python rapide) s'il manque
if (existsSync(join(dir, 'ml', 'pyproject.toml')) && !existsSync(join(dir, 'ml', '.venv'))) {
  try { execSync('uv sync --quiet', { cwd: join(dir, 'ml'), stdio: 'pipe', shell: true }); notes.push('environnement Python créé (ml/.venv)'); }
  catch { notes.push('uv absent ou en échec : installe uv (https://docs.astral.sh/uv/) puis `uv sync` dans ml/'); }
}

// 4) identité et GitHub
try { if (!run('git config user.name')) notes.push('git ne connaît pas ton nom : git config --global user.name "Prénom" ; git config --global user.email "mail"'); }
catch { notes.push('git ne connaît pas ton nom : git config --global user.name "Prénom" ; git config --global user.email "mail"'); }
try { run('gh auth status'); } catch { notes.push('GitHub CLI non connecté : lance `gh auth login` (navigateur), sinon les tickets ne sont pas lus'); }
try { const v = Number(run('node -v').replace(/^v/, '').split('.')[0]); if (v < 20) notes.push(`Node ${v} trop ancien : il faut Node 20 ou plus`); } catch {}

if (notes.length) console.log('Préparation : ' + notes.join(' · '));
else console.log('Préparation : tout est en place.');
