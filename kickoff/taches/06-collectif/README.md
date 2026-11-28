# 06 · La playlist entre amis et son mix

**Rôle** : cœur · **Étape** : 4 (le jury agit) · **Qui** : Nicolas · **Ticket** : #7 · **Dossiers** : `track1/src/room/`, `track1/public/room/`, `track1/src/server.ts` · **Durée estimée** : 5 h

## Ce que ça fait marcher

Une seule machine, tour par tour (décision de Nicolas, 28 nov.) : on se passe le Mac, chacun donne son prénom, cherche un son et l'ajoute. Sur l'écran, chaque son apparaît sur la carte, puis la playlist se recompose pour passer entre les goûts de chacun et plaire à tout le monde. Un seul haut-parleur joue. Ni téléphone, ni QR code, ni réseau local.

## Coutures

- Routes HTTP de la salle (`track1/src/room/room.ts`, contrat dans `track1/src/room/types.ts`) : `GET /room/`, `GET /room/api/search?q=`, `POST /room/api/mix`.
- Proximité branchable (`track1/src/room/sources.ts`) : graphe de la carte (#6), embeddings (#14), repli sur les artistes similaires Deezer.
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

- Écartés le 28 nov. avec le passage à une seule machine : [ws](https://github.com/websockets/ws), [node-qrcode](https://github.com/soldair/node-qrcode), PartyKit, Yjs.

## Plan d'attaque

1. Page tour par tour (prénom, recherche, ajout) et `mix()`, avec la phrase « pour plaire à tout le monde ».
2. Lecture de la playlist par le SDK Deezer, repli sur les extraits.
3. Mix par le graphe de la carte (#6), puis par `trackMix` de GraphQL et les embeddings (#14) ; membres et playlist sur la carte.
4. Répétition à trois sur une seule machine.
