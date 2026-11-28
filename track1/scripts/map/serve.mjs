// Lance l'application sur un autre port que 3000 (pris par le serveur officiel ou une autre session),
// pour travailler sur la carte : PORT=3107 node scripts/map/serve.mjs, puis http://localhost:3107/map/.
// HOSTS (liste séparée par des virgules) ajoute des noms d'hôte acceptés, par exemple HOSTS=k8:3107 avec BIND=0.0.0.0.
import { createServer } from 'node:http';
import { createApp } from '../../src/app.ts';

/**
 * Démarre le serveur et renvoie { server, url }. port 0 = un port libre au hasard.
 * @param {{ port?: number, bind?: string, hosts?: string[] }} [o]
 */
export async function startServer(o = {}) {
  const port = o.port ?? 0, bind = o.bind || '127.0.0.1';
  const server = createServer();
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, bind, resolve); });
  const real = server.address().port;
  const hosts = [`localhost:${real}`, `127.0.0.1:${real}`, ...(o.hosts || [])];
  server.on('request', createApp({ clientId: process.env.DEEZER_CLIENT_ID || '', appId: process.env.DEEZER_APP_ID || '', hosts }));
  server.requestTimeout = 30_000;
  server.headersTimeout = 10_000;
  return { server, url: `http://localhost:${real}` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const port = Number(process.env.PORT || 3107);
  const hosts = (process.env.HOSTS || '').split(',').map((h) => h.trim()).filter(Boolean);
  startServer({ port, bind: process.env.BIND, hosts })
    .then(({ url }) => console.log(`Carte : ${url}/map/ (Ctrl+C pour arrêter)`))
    .catch((e) => { console.error(`Impossible de démarrer sur le port ${port} : ${e.code || e.message}. Vérifie avec ss -ltnp et choisis un autre PORT.`); process.exitCode = 1; });
}
