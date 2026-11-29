// Routes du lot collectif pour le chargeur des lots de src/app.ts : /room/ et /room/api/….
// Les ponts viennent d'abord de trackMix par paire (demandé par la page connectée), puis du graphe de la carte
// (data/map/map.json du lot carte, chemin modifiable par ROOM_MAP_GRAPH), puis des similaires Deezer.
// Réponses figées pour la démo dans data/room/ (ignoré par git) : une répétition connectée les remplit.
// L'écoute (mots et retraits, maquette 6) : le service CLAP local (src/room/clap_server.py, ROOM_CLAP_URL ou
// http://127.0.0.1:3297), vecteurs gardés dans data/room/clap.json. Les mots tapés : dictionnaire, puis Claude si
// ANTHROPIC_API_KEY est défini (traductions gardées dans data/room/words.json). trackMix côté serveur : avec le jeton
// de l'équipe remis par une page connectée (data/room/token.json, droits 0600).
import {join} from 'node:path';
import type {LotRequest} from '../app.ts';
import {createRoom, type Room} from './room.ts';
import {createDeezerCatalog} from './catalog.ts';
import {mapGraphSource} from './sources.ts';
import {createJsonStore} from './store.ts';
import {createClapSpace, DEFAULT_CLAP_URL} from './clap.ts';
import {createLexicon} from './lexicon.ts';
import {createClaudeTranslator} from './translator.ts';
import {createTeam} from './team.ts';

let room: Room | null = null;

export async function serve({path, req, res, root}: LotRequest): Promise<boolean> {
  if (path !== '/room' && !path.startsWith('/room/')) return false;
  if (!room) {
    const log = (message: string, error?: unknown) => console.error(`[salle] ${message}`, error ?? '');
    const data = join(root, '..', 'data');
    // Les mots libres : repli immédiat, puis `claude -p` en arrière-plan (ROOM_CLAUDE_CLI=0 le coupe).
    const translate = process.env.ROOM_CLAUDE_CLI === '0' ? undefined : createClaudeTranslator({cwd: join(data, 'room', 'claude-cwd'), log});
    room = createRoom({
      catalog: createDeezerCatalog({store: createJsonStore(join(data, 'room', 'catalogue.json'), log)}),
      pairMixes: createJsonStore(join(data, 'room', 'trackmix.json'), log),
      frozenMixes: createJsonStore(join(data, 'room', 'mix-figes.json'), log),
      recordFrozenMixes: process.env.ROOM_FIGER_MIX === '1',
      frozenLead: Number(process.env.ROOM_FIGER_TETE) || undefined,
      sources: [mapGraphSource({file: process.env.ROOM_MAP_GRAPH || join(data, 'map', 'map.json'), log})],
      lexicon: createLexicon({store: createJsonStore(join(data, 'room', 'words.json'), log), translate, log}),
      team: createTeam({file: join(data, 'room', 'token.json'), log}),
      space: createClapSpace({url: process.env.ROOM_CLAP_URL || DEFAULT_CLAP_URL, store: createJsonStore(join(data, 'room', 'clap.json'), log), log}),
      root,
      log,
    });
  }
  return room.handleRequest(req, res);
}
