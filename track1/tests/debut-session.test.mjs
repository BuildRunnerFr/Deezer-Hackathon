// Message de début de session (.claude/hooks/debut-session.mjs, lot menage-decembre) : seuls les tickets et les
// commentaires de l'équipe y figurent. Un faux `gh` répond à la place de GitHub, dans un dossier temporaire sans git.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HOOK = fileURLToPath(new URL('../../.claude/hooks/debut-session.mjs', import.meta.url));
const comment = (login, body) => ({ author: { login }, body, createdAt: '2026-12-02T10:00:00Z' });
const issue = (number, login, title, comments = []) => ({ number, title, author: { login }, labels: [{ name: 'ready-for-agent' }], assignees: [], body: '', comments });
const ISSUES = [
  issue(1, 'adembnn', 'Lot carte', [comment('LaRacine23', 'coutures prêtes'), comment('quelquun', 'message du dehors')]),
  issue(2, 'quelquun', 'Ticket du dehors', [comment('quelquun', 'autre message du dehors')]),
];
// Comme le vrai `gh` : il ne rend que les champs demandés par --json.
const GH = `const fields = process.argv[process.argv.indexOf('--json') + 1].split(',');
console.log(JSON.stringify(${JSON.stringify(ISSUES)}.map((t) => Object.fromEntries(fields.map((f) => [f, t[f]])))));`;

test('début de session : seuls les tickets et commentaires de l’équipe', { skip: process.platform === 'win32' && 'faux gh écrit en sh' }, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'debut-session-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'bin'));
  mkdirSync(join(dir, 'journal'));
  writeFileSync(join(dir, 'journal', 'derniere-session.txt'), '2026-12-01T00:00:00Z');
  writeFileSync(join(dir, 'gh.mjs'), GH);
  writeFileSync(join(dir, 'bin', 'gh'), `#!/bin/sh\nexec "${process.execPath}" "${join(dir, 'gh.mjs')}" "$@"\n`);
  chmodSync(join(dir, 'bin', 'gh'), 0o755);
  const out = execFileSync(process.execPath, [HOOK], {
    encoding: 'utf8', env: { ...process.env, PATH: join(dir, 'bin') + delimiter + process.env.PATH, CLAUDE_PROJECT_DIR: dir },
  });
  assert.match(out, /#1 Lot carte/);
  assert.match(out, /LaRacine23 : coutures prêtes/);
  assert.doesNotMatch(out, /du dehors/);
});
