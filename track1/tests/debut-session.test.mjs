// Seuls les tickets et les commentaires de l'équipe comptent (lot menage-decembre) : dans le message de début de session
// (.claude/hooks/debut-session.mjs) et pour trouver le ticket d'un lot (tools/lot.mjs).
// Un faux `gh` répond à la place de GitHub, dans un dossier temporaire sans git.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../../.claude/hooks/debut-session.mjs', import.meta.url));
const LOT = new URL('../../tools/lot.mjs', import.meta.url).href;
const comment = (login, body) => ({ author: { login }, body, createdAt: '2026-12-02T10:00:00Z' });
const issue = (number, login, title, comments = [], body = '') => ({ number, title, author: { login }, labels: [{ name: 'ready-for-agent' }], assignees: [], body, comments });
const ISSUES = [
  issue(1, 'adembnn', 'Lot carte', [comment('LaRacine23', 'coutures prêtes'), comment('quelquun', 'message du dehors')]),
  issue(2, 'quelquun', 'Ticket du dehors', [comment('quelquun', 'autre message du dehors')]),
  // Le plus récent vient en premier, comme avec le vrai `gh`.
  issue(5, 'quelquun', 'Lot du dehors', [], '**Lot** : `lot/galaxie`'),
  issue(4, 'quelquun', 'Lot coutures du dehors', [], '**Lot** : `lot/coutures`'),
  issue(3, 'LaRacine23', 'Lot coutures', [], '**Lot** : `lot/coutures`'),
];
// Comme le vrai `gh` : il ne rend que les champs demandés par --json.
const GH = `const fields = process.argv[process.argv.indexOf('--json') + 1].split(',');
console.log(JSON.stringify(${JSON.stringify(ISSUES)}.map((t) => Object.fromEntries(fields.map((f) => [f, t[f]])))));`;

const skip = process.platform === 'win32' && 'faux gh écrit en sh';
function lancer(t, args) {
  const dir = mkdtempSync(join(tmpdir(), 'debut-session-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'journal'));
  writeFileSync(join(dir, 'journal', 'derniere-session.txt'), '2026-12-01T00:00:00Z');
  writeFileSync(join(dir, 'gh.mjs'), GH);
  writeFileSync(join(dir, 'bin', 'gh'), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'gh.mjs')}" "$@"\n`);
  chmodSync(join(dir, 'bin', 'gh'), 0o755);
  return execFileSync(process.execPath, args(dir), {
    encoding: 'utf8', env: { ...process.env, PATH: join(dir, 'bin') + delimiter + process.env.PATH, CLAUDE_PROJECT_DIR: dir },
  });
}

test('début de session : seuls les tickets et commentaires de l’équipe', { skip }, (t) => {
  const out = lancer(t, () => [HOOK]);
  assert.match(out, /#1 Lot carte/);
  assert.match(out, /LaRacine23 : coutures prêtes/);
  assert.doesNotMatch(out, /du dehors/);
});

test('ticket d’un lot : celui de l’équipe, jamais celui d’un autre compte', { skip }, (t) => {
  const code = (dir) => `import { trouverTicket } from ${JSON.stringify(LOT)};
    console.log(JSON.stringify(['coutures', 'galaxie'].map((nom) => trouverTicket(nom, ${JSON.stringify(dir)}, { frais: true }))));`;
  const [coutures, galaxie] = JSON.parse(lancer(t, (dir) => ['--input-type=module', '-e', code(dir)]));
  assert.equal(coutures.numero, 3);
  assert.equal(galaxie, null);
});
