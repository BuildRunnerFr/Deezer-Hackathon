// Chargeur générique des lots dans src/app.ts : src/<lot>/routes.ts et fichiers de public/<lot>/, sans toucher à app.ts.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer, request as httpRequest} from 'node:http';
import {mkdtempSync, mkdirSync, writeFileSync, symlinkSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createApp} from '../src/app.ts';

// Faux dépôt : <tmp>/brand, <tmp>/secret.txt, <tmp>/track1/{src,public}
function fakeRepo() {
  const repo = mkdtempSync(join(tmpdir(), 'routes-'));
  const root = join(repo, 'track1');
  const put = (path: string, content: string) => {mkdirSync(join(path, '..'), {recursive: true}); writeFileSync(path, content);};
  put(join(repo, 'brand', 'kit', 'tokens.js'), 'export const ok = 1;');
  put(join(repo, 'secret.txt'), 'secret');
  put(join(root, 'src', 'demo', 'routes.ts'), `
    import type {ServerResponse} from 'node:http';
    export async function serve({path, url, res, root}: {path: string; url: URL; res: ServerResponse; root: string}) {
      if (path !== '/demo/api/hello') return false;
      res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify({hello: true, root, q: url.searchParams.get('q')})); return true;
    }`);
  put(join(root, 'src', 'later', 'routes.ts'), `export async function serve({path, req, res}) { if (path !== '/later/echo') return false; res.end(req.method); return true; }`);
  put(join(root, 'src', 'broken', 'routes.ts'), 'throw new Error("lot cassé");');
  put(join(root, 'src', 'noroutes', 'other.ts'), 'export const x = 1;');
  put(join(root, 'public', 'demo', 'index.html'), '<h1>demo</h1>');
  put(join(root, 'public', 'demo', 'js', 'app.js'), 'console.log(1)');
  put(join(root, 'public', 'demo', '.env.json'), '{"key":"secret"}');
  put(join(root, 'public', 'demo', 'notes.ts'), 'secret');
  // Windows sans mode développeur refuse les liens symboliques (EPERM) : le test du lien est alors sauté, pas les autres
  let linked = true;
  try {
    symlinkSync(join(repo, 'secret.txt'), join(root, 'public', 'demo', 'leak.txt'));
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EPERM') throw e;
    linked = false;
  }
  return {repo, root, linked};
}

async function fixture(t: any, hosts?: string[]) {
  const {repo, root, linked} = fakeRepo();
  const errors: unknown[] = []; const original = console.error; console.error = (...a: unknown[]) => {errors.push(a);};
  const server = createServer(createApp({clientId: 'test-client', root, ...(hosts ? {hosts} : {})}));
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>(r => {console.error = original; server.closeAllConnections(); server.close(() => {rmSync(repo, {recursive: true, force: true}); r();});}));
  const base = `http://127.0.0.1:${(server.address() as any).port}`;
  const req = (path: string, method = 'GET', headers: Record<string, string> = {}) => new Promise<{status: number; type: string; body: string; location: string}>((resolve, reject) => {
    const q = httpRequest(base + path, {method, headers: {Host: 'localhost:3000', ...headers}}, res => {
      const chunks: Buffer[] = []; res.on('data', c => chunks.push(c));
      res.on('end', () => resolve({status: res.statusCode || 0, type: String(res.headers['content-type'] || ''), body: Buffer.concat(chunks).toString(), location: String(res.headers.location || '')}));
    });
    q.on('error', reject); q.end();
  });
  return {req, root, errors, linked};
}

test('src/<lot>/routes.ts est chargé et répond ; un lot cassé est ignoré sans faire tomber le serveur', async t => {
  const f = await fixture(t);
  const r = await f.req('/demo/api/hello?q=x');
  assert.equal(r.status, 200);
  assert.deepEqual(JSON.parse(r.body), {hello: true, root: f.root, q: 'x'});
  assert.equal((await f.req('/later/echo')).body, 'GET');
  assert.ok(f.errors.some(e => String((e as unknown[])[0]).includes('src/broken/routes.ts')));
  assert.equal((await f.req('/demo/api/other')).status, 404);
});

test('les écritures vers un lot exigent l’origine de l’application', async t => {
  const f = await fixture(t);
  assert.equal((await f.req('/later/echo', 'POST')).status, 403);
  assert.equal((await f.req('/later/echo', 'POST', {Origin: 'https://evil.example'})).status, 403);
  assert.equal((await f.req('/later/echo', 'POST', {Origin: 'http://localhost:3000'})).body, 'POST');
});

test('un hôte déclaré dans hosts écrit avec sa propre origine ; HEAD sert les fichiers', async t => {
  const f = await fixture(t, ['localhost:3000', 'k8:3107']);
  assert.equal((await f.req('/later/echo', 'POST', {Host: 'k8:3107', Origin: 'http://k8:3107'})).body, 'POST');
  assert.equal((await f.req('/later/echo', 'POST', {Host: 'k8:3107', Origin: 'http://k8:3108'})).status, 403);
  const head = await f.req('/demo/js/app.js', 'HEAD');
  assert.equal(head.status, 200); assert.equal(head.body, '');
});

test('public/<lot>/ est servi sans liste blanche, index.html pour le dossier', async t => {
  const f = await fixture(t);
  const index = await f.req('/demo/');
  assert.equal(index.status, 200); assert.equal(index.body, '<h1>demo</h1>'); assert.match(index.type, /text\/html/);
  const redirect = await f.req('/demo');
  assert.equal(redirect.status, 303); assert.equal(redirect.location, '/demo/');
  const js = await f.req('/demo/js/app.js');
  assert.equal(js.status, 200); assert.match(js.type, /text\/javascript/);
  assert.equal((await f.req('/brand/kit/tokens.js')).status, 200);
});

test('ni fichier caché, ni extension inconnue, ni traversée', async t => {
  const f = await fixture(t);
  for (const path of ['/demo/.env.json', '/demo/notes.ts', '/demo/%2e%2e/%2e%2e/secret.txt', '/demo/..%2f..%2fsecret.txt', '/demo/%00', '/demo/%E0%A4%A', '/brand/../secret.txt', '/brand/', '/nothing/', '/src/app.ts'])
    assert.equal((await f.req(path)).status, 404, path);
});

test('un lien symbolique qui sort du dossier n’est pas servi', async t => {
  const f = await fixture(t);
  if (!f.linked) { t.skip('liens symboliques interdits sur cette machine'); return; }
  assert.equal((await f.req('/demo/leak.txt')).status, 404);
});

test('les routes du kit restent prioritaires et l’hôte reste vérifié', async t => {
  const f = await fixture(t);
  assert.equal((await f.req('/demo/', 'GET', {Host: 'evil.example'})).status, 403);
  assert.equal((await f.req('/api/session')).status, 200);
});
