// Antigravity en ligne de commande comme modèle du poste (src/voice/agy.ts), joué contre un faux `agy` qui parle le
// même protocole que le vrai (une ligne JSON par message, https://antigravity.google/docs/cli/headless).
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chmodSync, mkdtempSync, readFileSync, readdirSync, writeFileSync, existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {agyRunner, agyMissing, firstOf} from '../src/voice/agy.ts';

// Le faux : FAUX_AGY choisit son comportement, FAUX_AGY_JOURNAL reçoit une ligne par lancement (ses arguments, son dossier).
const FAKE = `#!/usr/bin/env node
const fs = require('node:fs');
const how = process.env.FAUX_AGY || 'ok';
const args = process.argv.slice(2);
if (process.env.FAUX_AGY_JOURNAL) fs.appendFileSync(process.env.FAUX_AGY_JOURNAL, JSON.stringify({args, cwd: process.cwd()}) + '\\n');
const out = (o) => process.stdout.write(JSON.stringify(o) + '\\n');
const fail = (error) => { out({event: 'result', result: {conversation_id: '', status: 'ERROR', response: '', error}}); };
if (how === 'non_connecte') { process.stderr.write("Error: authentication required. Run 'antigravity' to log in, then retry.\\n"); fail('authentication failed or timed out'); process.exit(1); }
if (how === 'modele' && args.includes('--model')) { fail('invalid model selection (--model "x" --effort ""): model x is not recognized as a known model'); process.exit(1); }
if (how === 'meurt_pret') setTimeout(() => process.exit(0), 150);
out({event: 'init', conversation_id: 'c1', init: {cwd: process.cwd(), tools: ['run_command'], permission_mode: 'request-review'}});
let buffer = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  for (let i = buffer.indexOf('\\n'); i >= 0; i = buffer.indexOf('\\n')) {
    const line = buffer.slice(0, i); buffer = buffer.slice(i + 1);
    if (!line.trim()) continue;
    const message = JSON.parse(line);
    const content = message.message.content;
    if (how === 'muet') return;
    if (how === 'meurt') process.exit(3);
    out({event: 'step_update', step_update: {step_index: 0, state: 'DONE', step_type: 'user_input'}});
    out({event: 'result', result: {conversation_id: 'c1', status: 'SUCCESS', response: 'REÇU ' + content.length + ' : ' + content.slice(-40) + '\\n', num_turns: 1}});
  }
});
process.stdin.on('end', () => process.exit(0));
`;

function fake(t: {after: (fn: () => void) => void}, how: string) {
  const dir = mkdtempSync(join(tmpdir(), 'faux-agy-'));
  const bin = join(dir, 'agy');
  writeFileSync(bin, FAKE);
  chmodSync(bin, 0o755);
  const journal = join(dir, 'journal.txt');
  const cwd = join(dir, 'travail');
  const logs: string[] = [];
  const make = (options: Record<string, unknown> = {}) => {
    const run = agyRunner({bin, cwd, env: {...process.env, FAUX_AGY: how, FAUX_AGY_JOURNAL: journal}, log: m => logs.push(m), timeoutMs: 4000, reserve: 1, ...options});
    t.after(() => run.close());
    return run;
  };
  const launches = () => (existsSync(journal) ? readFileSync(journal, 'utf8').trim().split('\n').filter(Boolean).map(l => JSON.parse(l)) : []);
  return {make, launches, logs, cwd, dir};
}
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

test('agy : une question reçoit sa réponse, les consignes et la phrase partent ensemble', async t => {
  const {make, launches, cwd} = fake(t, 'ok');
  const run = make();
  const answer = await run('CONSIGNES DU CERVEAU', 'une playlist Ghibli');
  assert.match(answer, /^REÇU \d+ : /);
  assert.ok(answer.endsWith('une playlist Ghibli'), answer);
  assert.equal(run.state(), 'pret');
  // Verrous : mode « default » (aucune action sans accord), pas de commande « / », dossier de travail vide et à part.
  const first = launches()[0];
  assert.deepEqual(first.args.slice(0, 5), ['--input-format', 'stream-json', '--output-format', 'stream-json', '--disable-slash-commands']);
  assert.equal(first.args[first.args.indexOf('--settings') + 1], '{"agentMode":""}');
  assert.ok(!first.args.includes('--dangerously-skip-permissions'));
  assert.ok(first.cwd.endsWith('travail'), first.cwd);
  assert.deepEqual(readdirSync(cwd), []);
});

test('agy : un processus est gardé prêt d’avance, et chaque question a le sien', async t => {
  const {make, launches} = fake(t, 'ok');
  const run = make();
  await wait(300);
  assert.equal(launches().length, 1, 'un processus lancé avant toute question');
  await run('s', 'première');
  await run('s', 'seconde');
  await wait(300);
  // Deux questions = deux processus servis, plus celui qui attend la suivante : jamais deux questions dans le même.
  assert.equal(launches().length, 3);
});

test('agy : le modèle demandé est passé ; refusé par le compte, le modèle par défaut le remplace sans perdre la question', async t => {
  const ok = fake(t, 'ok');
  await ok.make({model: 'gemini-3.8-flash-medium'})('s', 'x');
  const args = ok.launches()[0].args;
  assert.equal(args[args.indexOf('--model') + 1], 'gemini-3.8-flash-medium');
  const refused = fake(t, 'modele');
  const run = refused.make({model: 'modele-inconnu', reserve: 0});
  assert.match(await run('s', 'bonjour'), /bonjour$/);
  assert.ok(refused.logs.some(l => /ne connaît pas le modèle « modele-inconnu »/.test(l)), refused.logs.join(' | '));
  assert.ok(!refused.launches().at(-1).args.includes('--model'));
});

test('agy : non connecté, l’échec est immédiat, dit une fois, et on ne relance pas un processus à chaque phrase', async t => {
  const {make, launches, logs} = fake(t, 'non_connecte');
  const run = make();
  const started = Date.now();
  await assert.rejects(run('s', 'x'), /agy_non_connecte/);
  await assert.rejects(run('s', 'y'), /agy_non_connecte/);
  await assert.rejects(run('s', 'z'), /agy_non_connecte/);
  assert.ok(Date.now() - started < 3000, 'pas d’attente de la patience entière');
  assert.equal(run.state(), 'non_connecte');
  assert.equal(logs.filter(l => /n'est pas connecté/.test(l)).length, 1);
  assert.ok(launches().length <= 2, `${launches().length} lancements`);
});

test('agy : sans réponse, la patience coupe ; un processus qui meurt rend une erreur, pas une attente', async t => {
  const mute = fake(t, 'muet');
  const started = Date.now();
  await assert.rejects(mute.make({timeoutMs: 400, reserve: 0})('s', 'x'), /agy_timeout/);
  assert.ok(Date.now() - started < 2000);
  const dies = fake(t, 'meurt');
  await assert.rejects(dies.make({reserve: 0})('s', 'x'), /agy_arret/);
});

test('agy : un processus prêt mort entre-temps ne perd pas la question (nouvel essai à froid)', async t => {
  const {make, dir} = fake(t, 'meurt_pret');
  const run = make();
  await wait(500); // le processus gardé prêt s'est arrêté tout seul
  // Les suivants vivent assez longtemps pour répondre : le faux ne meurt qu'après 150 ms, la réponse est immédiate.
  assert.match(await run('s', 'toujours là'), /toujours là$/);
  assert.ok(dir);
});

test('agy : une demande annulée s’arrête tout de suite', async t => {
  const {make} = fake(t, 'muet');
  const stop = new AbortController();
  const pending = make({reserve: 0})('s', 'x', {signal: stop.signal});
  setTimeout(() => stop.abort(), 100);
  await assert.rejects(pending, /agy_annule/);
});

test('agyMissing : la commande est cherchée dans le PATH ou à son chemin', t => {
  const {dir} = fake(t, 'ok');
  assert.equal(agyMissing('agy', {PATH: dir}), false);
  assert.equal(agyMissing('agy', {PATH: '/dossier/absent'}), true);
  assert.equal(agyMissing(join(dir, 'agy')), false);
  assert.equal(agyMissing(join(dir, 'pas-la')), true);
});

test('firstOf : le premier répond ; sinon le second, et le premier se repose avant d’être réessayé', async () => {
  let clock = 0; const calls: string[] = []; let firstFails = true;
  const first = {name: 'antigravity', run: async () => { calls.push('a'); if (firstFails) throw new Error('agy_timeout'); return 'par a'; }};
  const second = {name: 'claude sonnet', run: async () => { calls.push('c'); return 'par c'; }};
  const logs: string[] = [];
  const both = firstOf(first, second, {now: () => clock, restMs: 1000, log: m => logs.push(m)});
  assert.deepEqual(await both('s', 'x'), {text: 'par c', model: 'claude sonnet'});
  assert.deepEqual(await both('s', 'x'), {text: 'par c', model: 'claude sonnet'});
  assert.deepEqual(calls, ['a', 'c', 'c'], 'pendant le repos, le premier n’est pas rappelé');
  assert.equal(logs.length, 1);
  clock = 1500; firstFails = false;
  assert.deepEqual(await both('s', 'x'), {text: 'par a', model: 'antigravity'});
});
