// Lot trajet : SECOURS_CMD, un autre modèle en ligne de commande essayé avant claude (agy sur le Mac de Titouan).
import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {claudeRunner, parseSecoursCmd, stripMarkdown} from '../src/plan/understand.ts';

const fixture = (name: string) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const bin = fixture('faux-claude.mjs');
const cwd = mkdtempSync(join(tmpdir(), 'secours-'));
const cmd = (...args: string[]) => JSON.stringify([process.execPath, fixture('faux-secours.mjs'), ...args]);
const runner = (secoursCmd: string | undefined, timeoutMs = 2000) => claudeRunner({bin, cwd, timeoutMs, secoursCmd});

test('succès : {prompt} reçoit consigne et question, la réponse sort sans bloc de code', async () => {
  const out = await runner(cmd('ok', '{prompt}'))('Consigne', 'la phrase');
  assert.deepEqual(JSON.parse(out), {via: 'argument', consigne: true, donnee: true});
});

test('ligne de la CLI Gemini (Mac de Titouan) : consigne et question dans -p, entrée standard fermée vide aussitôt', async () => {
  const out = await runner(cmd('gemini', '-m', 'gemini-2.5-flash', '-o', 'text', '-p', '{prompt}'))('Consigne', 'la phrase');
  assert.deepEqual(JSON.parse(out), {modele: 'gemini-2.5-flash', sortie: 'text', consigne: true, question: true, entree: ''});
});

test('sans {prompt} : consigne et question sur l’entrée standard, markdown retiré', async () => {
  assert.equal(await runner(cmd('entree'))('Consigne', 'la phrase'), 'entrée complète');
});

test('échec, réponse vide ou délai dépassé : claude répond comme avant', async () => {
  assert.equal(await runner(cmd('echec'))('C', 'q1'), 'claude: q1');
  assert.equal(await runner(cmd('vide'))('C', 'q2'), 'claude: q2');
  const t = Date.now();
  assert.equal(await runner(cmd('lent'), 1200)('C', 'q3'), 'claude: q3');
  assert.ok(Date.now() - t < 1200, 'la commande n’a que sa part du délai (la moitié)');
  assert.equal(await runner(JSON.stringify(['/nulle/part/agy', '{prompt}']))('C', 'q4'), 'claude: q4');
});

test('JSON invalide ou variable absente : strictement claude', async () => {
  assert.equal(parseSecoursCmd('agy -p {prompt}'), null);
  assert.equal(parseSecoursCmd('[]'), null);
  assert.equal(parseSecoursCmd('["agy", 3]'), null);
  assert.equal(parseSecoursCmd(undefined), null);
  assert.deepEqual(parseSecoursCmd('["agy","-p","{prompt}"]'), ['agy', '-p', '{prompt}']);
  assert.equal(await runner('agy -p {prompt}')('C', 'q5'), 'claude: q5');
  assert.equal(await runner(undefined)('C', 'q6'), 'claude: q6');
});

test('le délai de l’appelant coupe la commande sans passer à claude', async () => {
  await assert.rejects(runner(cmd('lent'), 5000)('C', 'q7', {signal: AbortSignal.timeout(100)}), (e: Error) => e.name === 'TimeoutError');
});

test('markdown retiré', () => {
  assert.equal(stripMarkdown('```json\n{"a":1}\n```'), '{"a":1}');
  assert.equal(stripMarkdown('## Titre\n**Cartola**, `samba`'), 'Titre\nCartola, samba');
});
