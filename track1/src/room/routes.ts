// Routes du lot collectif pour le chargeur des lots de src/app.ts : /room/ et /room/api/….
// La salle est créée au premier appel, avec le catalogue Deezer et les sources de proximité dans l'ordre de préférence :
// le graphe de la carte (data/map/map.json du lot carte, chemin modifiable par ROOM_MAP_GRAPH), sinon les similaires Deezer.
import {join} from 'node:path';
import type {IncomingMessage, ServerResponse} from 'node:http';
import {createRoom, type Room} from './room.ts';
import {createDeezerCatalog} from './catalog.ts';
import {mapGraphSource} from './sources.ts';

type LotRequest = {path: string; url: URL; req: IncomingMessage; res: ServerResponse; root: string};

let room: Room | null = null;

export async function serve({path, req, res, root}: LotRequest): Promise<boolean> {
  if (path !== '/room' && !path.startsWith('/room/')) return false;
  room ??= createRoom({
    catalog: createDeezerCatalog(),
    sources: [mapGraphSource({file: process.env.ROOM_MAP_GRAPH || join(root, '..', 'data', 'map', 'map.json')})],
    root,
  });
  return room.handleRequest(req, res);
}
