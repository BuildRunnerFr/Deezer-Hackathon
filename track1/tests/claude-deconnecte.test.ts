// Lot trajet : Claude non connecté (« Not logged in · Please run /login ») est toujours un échec, jamais une réponse,
// à froid comme dans la réserve ; l'essai du démarrage le dit franchement et le repli se coupe.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough, Writable} from 'node:stream';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import type {ChildProcess} from 'node:child_process';
import {claudeRunner, claudeOffline, setClaudeOffline, probeClaude, ClaudeNotLoggedIn, ClaudeAbsent} from '../src/plan/understand.ts';
import {createReserve} from '../src/plan/claude-reserve.ts';
import {wrapFetch} from '../src/plan/gemini-secours.ts';

const bin = fileURLToPath(new URL('./fixtures/faux-claude-deconnecte.mjs', import.meta.url));
const cwd = mkdtempSync(join(tmpdir(), 'deconnecte-'));

test('à froid : « Not logged in » est un échec, puis le repli est coupé (réponse immédiate, sans lancer claude)', async () => {
  setClaudeOffline(false);
  const run = claudeRunner({bin, cwd, timeoutMs: 5000, secoursCmd: ''});
  await assert.rejects(run('C', 'question'), (e) => e instanceof ClaudeNotLoggedIn);
  assert.equal(claudeOffline(), true);
  const t = Date.now();
  await assert.rejects(run('C', 'encore'), (e) => e instanceof ClaudeAbsent);
  assert.ok(Date.now() - t < 50, 'aucun délai consommé');
  setClaudeOffline(false);
});

test('essai du démarrage : NON CONNECTÉ dans le journal et repli coupé ; connecté sinon', async () => {
  setClaudeOffline(false);
  const lines: string[] = [];
  const warn = console.warn, info = console.info;
  console.warn = (l: string) => lines.push(l); console.info = (l: string) => lines.push(l);
  try {
    assert.equal(await probeClaude(claudeRunner({bin, cwd, timeoutMs: 5000, secoursCmd: ''})), false);
    assert.match(lines.join('\n'), /repli Claude : NON CONNECTÉ \(lancer claude puis \/login\)/);
    assert.equal(claudeOffline(), true);
    setClaudeOffline(false);
    lines.length = 0;
    assert.equal(await probeClaude(async () => 'OK'), true);
    assert.match(lines.join('\n'), /repli Claude : connecté/);
  } finally { console.warn = warn; console.info = info; setClaudeOffline(false); }
});

test('réserve : un résultat « Not logged in » (is_error vrai) est rejeté, jamais rendu comme texte', async () => {
  const fake = () => {
    const child = new EventEmitter() as ChildProcess;
    const stdout = new PassThrough();
    Object.assign(child, {stdout, stderr: new PassThrough(), exitCode: null, signalCode: null, killed: false, kill: () => true});
    (child as {stdin: Writable}).stdin = new Writable({write(_c, _e, done) {
      setImmediate(() => stdout.write(`${JSON.stringify({type: 'result', subtype: 'success', is_error: true, result: 'Not logged in · Please run /login'})}\n`));
      done();
    }});
    return child;
  };
  const reserve = createReserve({start: fake, size: 1, log: () => {}});
  await assert.rejects(reserve.ask('C', 'x', {timeoutMs: 1000})!, (e) => e instanceof ClaudeNotLoggedIn);
  // Même sans is_error, le texte n'est jamais pris pour une réponse.
  const lax = createReserve({start: () => { const c = fake(); (c as {stdin: Writable}).stdin = new Writable({write(_c, _e, done) { setImmediate(() => c.stdout!.emit('data', `${JSON.stringify({type: 'result', is_error: false, result: 'Not logged in · Please run /login'})}\n`)); done(); }}); return c; }, size: 1, log: () => {}});
  await assert.rejects(lax.ask('C', 'x', {timeoutMs: 1000})!, (e) => e instanceof ClaudeNotLoggedIn);
  reserve.close(); lax.close();
});

test('filet Gemini : repli coupé = la réponse de Gemini revient telle quelle, sans attendre Claude', async () => {
  const refused = new Response('{}', {status: 429});
  let runs = 0;
  const wrapped = wrapFetch({fetch: (async () => refused) as never, run: async () => { runs++; return 'x'; }, offline: () => true, log: () => {}});
  const res = await wrapped('https://generativelanguage.googleapis.com/v1beta/models/m:generateContent', {method: 'POST', body: JSON.stringify({contents: []})});
  assert.equal(res, refused);
  assert.equal(runs, 0);
});
