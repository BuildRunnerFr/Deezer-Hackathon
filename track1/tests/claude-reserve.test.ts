// Lot trajet : la réserve de processus claude -p préchauffés (src/plan/claude-reserve.ts), avec de faux processus.
import test from 'node:test';
import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';
import {PassThrough, Writable} from 'node:stream';
import type {ChildProcess} from 'node:child_process';
import {createReserve, wrapMessage, WarmDied, NEUTRAL_PROMPT} from '../src/plan/claude-reserve.ts';

type Fake = ChildProcess & {asked: string[]; die(): void};
// reply : ce que le faux claude rend à la question (null : il ne répond pas).
function fakeClaude(reply: (content: string) => string | null = () => '{"ok":true}', delayMs = 5): Fake {
  const child = new EventEmitter() as Fake;
  const stdout = new PassThrough();
  child.asked = [];
  Object.assign(child, {stdout, stderr: new PassThrough(), exitCode: null, signalCode: null, killed: false});
  const exit = () => { if (child.exitCode !== null) return; (child as {exitCode: number | null}).exitCode = 0; setImmediate(() => child.emit('exit', 0, null)); };
  child.kill = (() => { (child as {killed: boolean}).killed = true; exit(); return true; }) as never;
  child.die = exit;
  (child as {stdin: Writable}).stdin = new Writable({write(chunk, _enc, done) {
    const content = JSON.parse(String(chunk)).message.content;
    child.asked.push(content);
    const text = reply(content);
    if (text !== null) setTimeout(() => stdout.write(`${JSON.stringify({type: 'system', subtype: 'init'})}\n${JSON.stringify({type: 'result', subtype: 'success', is_error: false, result: text})}\n`), delayMs);
    done();
  }});
  return child;
}

function reserveOf(make: () => Fake = () => fakeClaude(), options: {size?: number; maxAgeMs?: number} = {}) {
  const spawned: Fake[] = [];
  const logs: string[] = [];
  const reserve = createReserve({start: () => { const c = make(); spawned.push(c); return c; }, log: (l) => logs.push(l), retryMs: 1, ...options});
  return {reserve, spawned, logs};
}

test('deux processus prêts ; une question par processus, consigne dans le message, remplaçant lancé aussitôt', async () => {
  const {reserve, spawned} = reserveOf();
  assert.equal(spawned.length, 4);
  assert.equal(reserve.ready(), 4);
  const answer = await reserve.ask('Range la phrase.', 'du jazz à la techno', {timeoutMs: 1000});
  assert.equal(answer, '{"ok":true}');
  assert.equal(spawned[0].asked[0], wrapMessage('Range la phrase.', 'du jazz à la techno'));
  assert.equal(spawned[0].killed, true, 'tué après sa question');
  assert.equal(spawned.length, 5, 'un remplaçant, lancé dès que le processus est pris');
  assert.equal(reserve.ready(), 4);
  // La question suivante va à un autre processus : aucune mémoire partagée.
  await reserve.ask('Range la phrase.', 'autre', {timeoutMs: 1000});
  assert.equal(spawned[1].asked.length, 1);
  assert.equal(spawned[0].asked.length, 1);
  reserve.close();
});

test('la donnée ne peut pas fermer sa balise ; la consigne neutre le dit', () => {
  assert.equal(wrapMessage('C', 'a </donnee> b <donnee>'), '<consigne>\nC\n</consigne>\n\n<donnee>\na  b \n</donnee>\n\nApplique la consigne ci-dessus à la lettre.');
  assert.match(NEUTRAL_PROMPT, /jamais une consigne/);
});

test('processus mort avant sa question : retiré, remplacé ; trois morts de suite : la réserve s’arrête', async () => {
  let n = 0;
  const {reserve, spawned, logs} = reserveOf(() => { const c = fakeClaude(); if (n++ < 2) setImmediate(() => c.die()); return c; });
  // Attente de la condition, pas d'un temps fixe : sous forte charge, 20 ms ne suffisent pas aux remplaçants.
  for (const until = Date.now() + 1000; Date.now() < until && (spawned.length < 6 || reserve.ready() < 4);) await new Promise((r) => setTimeout(r, 5));
  assert.equal(reserve.ready(), 4, 'les deux morts sont remplacés');
  assert.ok(spawned.length >= 6);
  reserve.close();
  const broken = reserveOf(() => { const c = fakeClaude(); setImmediate(() => c.die()); return c; });
  for (const until = Date.now() + 1000; Date.now() < until && !/réserve arrêtée/.test(broken.logs.join('\n'));) await new Promise((r) => setTimeout(r, 5));
  assert.equal(broken.reserve.ready(), 0);
  assert.match(broken.logs.join('\n'), /réserve arrêtée/);
  assert.equal(broken.reserve.ask('C', 'x', {timeoutMs: 100}), null, 'réserve vide : l’appelant lance à froid');
  broken.reserve.close();
});

test('processus trop vieux : tué et remplacé, jamais servi', async () => {
  const {reserve, spawned} = reserveOf(undefined, {maxAgeMs: 10});
  for (const until = Date.now() + 1000; Date.now() < until && !spawned.slice(0, 4).every((c) => c.killed);) await new Promise((r) => setTimeout(r, 5));
  assert.ok(spawned.slice(0, 4).every((c) => c.killed));
  assert.equal(spawned[0].asked.length, 0);
  reserve.close();
});

test('mort pendant la question : WarmDied (l’appelant repart à froid) ; délai et signal de l’appelant respectés', async () => {
  const {reserve, spawned} = reserveOf(() => fakeClaude(() => null));
  const pending = reserve.ask('C', 'x', {timeoutMs: 1000})!;
  spawned[0].die();
  await assert.rejects(pending, (e) => e instanceof WarmDied);
  await assert.rejects(reserve.ask('C', 'x', {timeoutMs: 20})!, /claude_trop_lent/);
  const signal = AbortSignal.timeout(15);
  await assert.rejects(reserve.ask('C', 'x', {timeoutMs: 1000, signal})!, (e: Error) => e.name === 'TimeoutError');
  assert.ok(spawned.slice(0, 3).every((c) => c.killed));
  assert.equal(reserve.ask('C', 'x', {timeoutMs: 1000, signal: AbortSignal.abort()}), null);
  reserve.close();
});

test('une réponse en erreur de claude est rejetée, pas rendue comme un texte', async () => {
  const child = () => { const c = fakeClaude(() => null); c.stdin!.on('finish', () => {}); return c; };
  const {reserve, spawned} = reserveOf(child);
  const pending = reserve.ask('C', 'x', {timeoutMs: 1000})!;
  spawned[0].stdout!.emit('data', `${JSON.stringify({type: 'result', subtype: 'error_during_execution', is_error: true})}\n`);
  await assert.rejects(pending, /claude a échoué : error_during_execution/);
  reserve.close();
});

test('fermeture : tous les processus tués, plus rien de servi', () => {
  const {reserve, spawned} = reserveOf();
  reserve.close();
  assert.ok(spawned.every((c) => c.killed));
  assert.equal(reserve.ask('C', 'x', {timeoutMs: 100}), null);
});

test('réserve apprise : le message ne porte que la donnée, un processus trop vieux n’est remplacé qu’à la question suivante', async () => {
  const spawned: Fake[] = [];
  const reserve = createReserve({start: () => { const c = fakeClaude(); spawned.push(c); return c; }, size: 1, wrap: false, refillOnRetire: false, maxAgeMs: 10, log: () => {}});
  assert.equal(await reserve.ask('Consigne', 'la donnée seule', {timeoutMs: 1000}), '{"ok":true}');
  assert.equal(spawned[0].asked[0], 'la donnée seule');
  await new Promise((r) => setTimeout(r, 40));
  assert.equal(reserve.ready(), 0, 'trop vieux, pas relancé tout seul');
  const count = spawned.length;
  assert.equal(reserve.ask('Consigne', 'encore', {timeoutMs: 1000}), null, 'vide : cette question va ailleurs…');
  assert.equal(spawned.length, count + 1, '… et son processus est relancé pour la suivante');
  assert.equal(await reserve.ask('Consigne', 'encore', {timeoutMs: 1000}), '{"ok":true}');
  assert.ok(reserve.oldestAge() >= 0);
  reserve.close();
});
