import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {createApp} from './app.ts';
import {createRoom} from './room/room.ts';
import {createDeezerCatalog} from './room/catalog.ts';
import {mapGraphSource} from './room/sources.ts';
// La salle du lot collectif (/room/) passe en premier : elle gère ses routes, le reste va à l'application.
// Le graphe de la carte (lot #6) sert au mix dès que son fichier existe ; ROOM_MAP_GRAPH permet d'en changer le chemin.
const mapGraph = process.env.ROOM_MAP_GRAPH || fileURLToPath(new URL('../../data/map/graph.json', import.meta.url));
const room = createRoom({catalog: createDeezerCatalog(), sources: [mapGraphSource({file: mapGraph})]});
const app = createApp({clientId: process.env.DEEZER_CLIENT_ID || '', appId: process.env.DEEZER_APP_ID || ''});
const server = createServer((req, res) => {if (!room.handleRequest(req, res)) void app(req, res);});
server.requestTimeout = 30_000;
server.headersTimeout = 10_000;
server.listen(3000, '127.0.0.1', () => console.log('Open http://localhost:3000 — Ctrl+C to stop. Salle : http://localhost:3000/room/'));
server.on('error', () => {console.error('Cannot start: check that port 3000 is free.'); process.exitCode = 1;});
