// Lance l'application avec les routes du lot « voix » branchées, en attendant leur montage dans src/server.ts
// (fichier du lot collectif, #7) : node --env-file-if-exists=.env src/voice/dev.ts
import {createServer} from 'node:http';
import {createApp} from '../app.ts';
import {createVoiceFromEnv} from './voice.ts';
const voice = await createVoiceFromEnv();
const app = createApp({clientId: process.env.DEEZER_CLIENT_ID || '', appId: process.env.DEEZER_APP_ID || ''});
const server = createServer((req, res) => {if (!voice.handleRequest(req, res)) void app(req, res);});
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(3000, '127.0.0.1', () => console.log('Open http://localhost:3000/voice/ — Ctrl+C to stop.'));
server.on('error', () => {console.error('Cannot start: check that port 3000 is free.'); process.exitCode = 1;});
