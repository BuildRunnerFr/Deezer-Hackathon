import {createServer} from 'node:http';
import {createApp} from './app.ts';
// PORT (3000 par défaut) : la vraie appli peut tourner sur un second port à côté de la démo du pitch (scripts/vraie-appli.sh).
// La connexion Deezer (OAuth) n'est déclarée que pour localhost:3000 : sur un autre port, les titres restent en extraits.
const port = Number(process.env.PORT) || 3000;
const server = createServer(createApp({clientId: process.env.DEEZER_CLIENT_ID || '', appId: process.env.DEEZER_APP_ID || '', ...(port === 3000 ? {} : {hosts: [`localhost:${port}`]})}));
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port} — Ctrl+C to stop.`));
server.on('error', () => {console.error(`Cannot start: check that port ${port} is free.`); process.exitCode = 1;});
