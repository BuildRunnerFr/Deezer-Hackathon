import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync, readFileSync, statSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createTeam, PIPE_URL} from '../src/room/team.ts';

const TOKEN = 'frXyz0123456789abcdefTOKEN';

/** Un faux pipe.deezer.com : rend un trackMix, ou le statut demandé. */
function fakePipe(status = 200) {
  const calls: {url: string; headers: any; body: any}[] = [];
  const fetch = (async (url: string, init: RequestInit) => {
    calls.push({url, headers: init.headers, body: JSON.parse(String(init.body))});
    if (status !== 200) return new Response('{}', {status});
    return new Response(JSON.stringify({data: {trackMix: {tracks: [{track: {id: '11'}}, {track: {id: '12'}}, {track: {id: '11'}}, {track: {id: 'x'}}]}}}));
  }) as unknown as typeof globalThis.fetch;
  return {calls, fetch};
}

// Windows n'a pas de droits POSIX (il rend 0666 quoi qu'on demande) : le mode n'est vérifié que sous Linux et macOS.
test('jeton d’équipe : le fichier est en 0600 (lisible par son seul propriétaire)', {skip: process.platform === 'win32' ? 'Windows n’a pas de droits POSIX : mode 0600 vérifié seulement sous Linux et macOS' : false}, (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'salle-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = join(dir, 'room', 'token.json');
  createTeam({file, now: () => 1_000_000, log: () => {}}).save(TOKEN, 1_000_000 + 3_600_000);
  assert.equal(statSync(file).mode & 0o777, 0o600);
});

test('jeton d’équipe : gardé sur disque, relu au redémarrage, jamais rendu', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'salle-'));
  t.after(() => rmSync(dir, {recursive: true, force: true}));
  const file = join(dir, 'room', 'token.json');
  let now = 1_000_000;
  const logs: string[] = [];
  const team = createTeam({file, now: () => now, log: (m) => logs.push(m)});
  assert.deepEqual(team.status(), {connected: false, expiresAt: null});
  const saved = team.save(TOKEN, now + 3_600_000);
  assert.deepEqual(saved, {ok: true, expiresAt: now + 3_600_000});
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).token, TOKEN);
  assert.ok(!JSON.stringify(team.status()).includes(TOKEN));
  assert.ok(logs.every((l) => !l.includes(TOKEN)), 'le jeton n’est jamais dans un log');
  const restarted = createTeam({file, now: () => now});
  assert.equal(restarted.status().connected, true);
  now += 3_600_000;
  assert.equal(restarted.status().connected, false, 'expiré');
});

test('jeton d’équipe : mal formé ou déjà expiré → refusé ; sans expiration → 30 min', () => {
  const now = 1_000_000;
  const team = createTeam({now: () => now});
  for (const bad of ['', 'court', 'a b c d e f g h i j k l', 42, null, 'x'.repeat(3000)]) assert.equal(team.save(bad).ok, false, String(bad));
  assert.equal(team.save(TOKEN, now - 1).ok, false);
  assert.equal(team.save(TOKEN, 'demain').ok, false);
  assert.equal(team.save(TOKEN).expiresAt, now + 30 * 60 * 1000);
  assert.equal(team.save(TOKEN, now + 7 * 24 * 3_600_000).expiresAt, now + 24 * 3_600_000, 'plafonné à 24 h');
});

test('trackMix serveur : même requête que la page, jeton en en-tête, identifiants nettoyés', async () => {
  const pipe = fakePipe();
  const team = createTeam({fetch: pipe.fetch});
  assert.equal(await team.trackMix([1, 2]), null, 'sans jeton, aucun appel');
  assert.equal(pipe.calls.length, 0);
  team.save(TOKEN);
  assert.deepEqual(await team.trackMix([1, 2]), [11, 12]);
  const call = pipe.calls[0];
  assert.equal(call.url, PIPE_URL);
  assert.equal(call.headers.Authorization, `Bearer ${TOKEN}`);
  assert.match(call.body.query, /trackMix\(trackIds: \$ids, limit: \$limit, startWithInputTrack: false\)/);
  assert.deepEqual(call.body.variables, {ids: ['1', '2'], limit: 40});
});

test('trackMix serveur : un jeton refusé par Deezer est oublié, une panne ne l’est pas', async () => {
  const refused = createTeam({fetch: fakePipe(401).fetch});
  refused.save(TOKEN);
  assert.equal(await refused.trackMix([1, 2]), null);
  assert.equal(refused.status().connected, false);
  const down = createTeam({fetch: fakePipe(503).fetch});
  down.save(TOKEN);
  assert.equal(await down.trackMix([1, 2]), null);
  assert.equal(down.status().connected, true);
});
