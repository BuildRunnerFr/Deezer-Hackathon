# 06 · La playlist entre amis et son mix

**Rôle** : cœur · **Étape** : 4 (le jury agit) · **Qui** : Nicolas · **Ticket** : #7 · **Dossiers** : `track1/src/room/`, `track1/public/room/`, `track1/src/server.ts` · **Durée estimée** : 5 h

## Ce que ça fait marcher

Trois amis **simulés** (décision du 28 nov. : le jury n'agit pas, l'équipe mène la démo) ajoutent chacun un son, déclenché par l'équipe. Le QR code et les téléphones restent un bonus. Sur le grand écran, chaque son apparaît sur la carte, puis la playlist se recompose pour passer entre les goûts de chacun et plaire à tout le monde. Un seul haut-parleur joue.

## Coutures

- WebSocket sur le serveur de `track1/` : `room:join { name }`, `room:add { trackId }`, `room:update { members, tracks, playlist }`.
- `mix(seedTrackIds)` → `{ playlist: [trackId], reasons: [] }`.
- `map.setMine(...)` par membre (une couleur par personne), `map.showRoute(...)` pour le mix.

## Comment faire le mix

Trois façons, à combiner :

1. **Par la carte** : chercher le chemin qui relie les artistes de chacun (plus courts chemins entre les sons, dans un ordre qui minimise la longueur totale) et y ajouter des étapes intermédiaires. On voit la playlist passer « au milieu » des goûts.
2. **Par les embeddings** : la moyenne des embeddings des sons choisis, puis les titres les plus proches. C'est l'alchimie de la maquette 6, avec plusieurs ingrédients au lieu de deux.
3. **Par l'équité** : la littérature des recommandations de groupe propose la moyenne (plaire au plus grand nombre) ou la « moindre misère » (ne laisser personne loin de ses goûts). Avec la moindre misère, le score d'un titre est son score le plus bas parmi les membres. C'est une bonne phrase de pitch.

## Ce que l'équipe a déjà

- Maquette 6 (alchimie) et maquette 7 (jeu de groupe sur quatre téléphones) : fiche [`kickoff/maquettes.md`](../../maquettes.md), vidéos dans la release `maquettes-video`.
- `kickoff/maquettes/remotion/scripts/alchemy.mjs` : score = moyenne des cosinus avec les titres ajoutés − 0,7 × cosinus avec un titre retiré + bonus d'un mot. Embeddings centrés sur la moyenne du vivier.
- `scripts/clap_embed.py` : embeddings audio CLAP des extraits. Les embeddings du dataset du hackathon peuvent les remplacer.
- `scripts/path.mjs` : plus court chemin sur la carte.

## Open source et documentation

- [ws](https://github.com/websockets/ws) : WebSocket pour le serveur Node de `track1/`, sans framework.
- [node-qrcode](https://github.com/soldair/node-qrcode) : le QR code de la salle.
- [PartyKit](https://github.com/partykit/partykit) ou [Yjs](https://github.com/yjs/yjs) si l'on veut un état partagé sans écrire le serveur. Pour une salle de démo, `ws` suffit.
- Le téléphone doit joindre le portable de démo : même Wi-Fi, ou un tunnel HTTPS. La connexion Deezer n'accepte que `localhost:3000` : la page téléphone ne demande donc pas de connexion, elle passe par le serveur.

## Plan d'attaque

1. Salle WebSocket et page téléphone minimale (recherche, ajout).
2. Affichage des membres et de leurs sons sur la carte.
3. `mix()` par la carte et les embeddings, avec la phrase « pour plaire à tout le monde ».
4. Répétition du parcours simulé de l'étape 4 (téléphones : bonus seulement).
