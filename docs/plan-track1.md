# Plan du track 1 : le voyage sur la galaxie d'artistes

Décidé le 28 nov. vers 14h avec Titouan (Titouan, Nicolas, Ethan sur le track 1 ; Adem seul sur le track 2). Ce plan reprend les fiches de Nicolas (`kickoff/taches/`, mêmes noms de tâches, mêmes coutures) et y ajoute les décisions de l'équipe et la répartition. Faits techniques : `docs/recherche-track1.md`. Visuels : `kickoff/maquettes.md` et la release GitHub `maquettes-video`.

## L'idée en une phrase

Un agent musical qu'on pilote à la voix, qui raconte **un voyage** sur une **galaxie d'artistes** Deezer : retrouver un son fredonné, tracer la playlist d'un trajet, découvrir des artistes underground humains racontés par une voix, mettre une soirée d'accord, jouer, et partager sa constellation.

On ne présente pas une liste de fonctions : une seule histoire, du début à la fin, sur la même carte.

## Ce qui est décidé

- **Une seule carte : la galaxie d'artistes** des maquettes de Nicolas (artistes reliés par « artistes similaires », regroupés en continents de genres). Pas de carte du monde, pas de région associée à un style. On part du code de Nicolas et on regarde les dépôts open source existants.
- **Carte commune, couche personnelle** : la galaxie est la même pour tous (chaque artiste garde sa place). La personnalisation est une couche par-dessus (`map.setMine`) : ses artistes s'allument en constellation, ses chemins se tracent, le reste s'estompe. On reste en 2D.
- **App web** sur `http://localhost:3000`, partie du kit TypeScript déjà dans `track1/`. Interface à la manière des maquettes.
- **Démo préparée, beaucoup de cache.** On fait du vrai quand on a le temps. Pas de clé de modèle de langage pour l'instant : l'agent est simulé (réponses préparées), des clés API viendront plus tard. Le mode démo et le pitch (`kickoff/taches/09-pitch/`) sont gérés par l'équipe, hors des lots.
- **Le jury n'agit pas** : l'équipe mène toute la démo, de 4 à 6 minutes. Les potes de la soirée et les joueurs du jeu sont **simulés** (le QR code et les téléphones des jurés ne sont plus le chemin de la démo ; à garder en bonus seulement s'ils ne coûtent rien). Remplace l'étape « le jury agit » de `kickoff/taches/README.md`.
- **Profil simulé** : le compte Premium de l'équipe est neuf. La constellation perso et l'historique viennent d'un profil inventé (une trentaine d'artistes).
- **Fredonner, puis préciser** : on clique, on fredonne, l'app propose des sons et la voix les lit ; si rien ne colle, on précise en parlant (« plutôt funk ») et la recherche se resserre. Chaque enregistrement part en parallèle vers ACRCloud et vers la transcription Gradium : de vrais mots = une précision, sinon un air fredonné.
- **Que des artistes humains** dans les découvertes : l'API ne dit pas si un son est généré par IA. On pioche dans les sources Deezer (tops, radios, artistes similaires) et on ne garde un artiste underground que s'il a une fiche Wikidata ou MusicBrainz.
- **Originalité à dire au pitch** : le fredonnement (SongCatcher), la playlist par phrase, la fusion de goûts (Shaker) et le récap annuel existent déjà chez Deezer : ce sont des briques que le voyage relie. Ce qui est neuf : le trajet sur la galaxie, la voix qui raconte les artistes underground humains, le jeu sur les souvenirs, l'enchaînement en un voyage. Le récap annuel n'est pas construit : c'est un clin d'œil au pitch (« notre carte se greffe à ton récap »).

## Le parcours (détail dans `demo/SCRIPT.md`)

1. **Fredonner** : le son retrouvé devient une étoile, la caméra vole vers lui, il joue.
2. **Le voyage** : « une playlist qui démarre à Paris, passe par la drill UK et finit en samba ». Le trajet se dessine et s'anime sur la galaxie, la musique continue.
3. **« C'est qui ? »** : un artiste underground humain du trajet ; un clic, la musique baisse, la voix Gradium lit sa fiche, la musique reprend.
4. **La soirée** : chaque pote (simulé) met un son ; la playlist commune passe par toutes les étoiles, avec des transitions qui traversent les genres.
5. **Le jeu** (version 6 min) : chacun ajoute un son, les autres devinent pourquoi.
6. **Le partage** : la constellation et les chemins deviennent une story Insta, clin d'œil au récap de l'année.

## Qui fait quoi

| Tâche (`kickoff/taches/`) | Lot (branche) | Qui | Étapes | Ticket |
|---|---|---|---|---|
| 01 · socle-ui | `lot/socle` | Tous | toutes | [#10](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/10) |
| 02 · carte | `lot/carte` | Nicolas | 1, 2, 4, 6 | [#6](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/6) |
| 03 · trajet + cerveau de l'agent | `lot/trajet` | Nicolas | 2, 3 | [#11](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/11) |
| 06 · collectif (la soirée, le mix) | `lot/collectif` | Nicolas | 4 | [#7](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/7) |
| 08 · jeu | `lot/jeu` | Nicolas | 5 | [#8](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/8) |
| 05 · fredonnement | `lot/fredonnement` | Titouan | 1 | [#13](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/13) |
| embeddings du dataset | `lot/embeddings` | Titouan | 4 | [#14](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/14) |
| 04 · voix (Gradium) + fiche artiste | `lot/voix` | Ethan | 1, 2, 3 | [#15](https://github.com/BuildRunnerFr/Deezer-Hackathon/issues/15) |
| 07 · story | aucun pour l'instant | ensemble, à la fin | 6 | mise de côté |
| 09 · pitch, mode démo, vidéo de secours | hors lots | l'équipe | toutes | — |

Chacun démarre tout de suite avec des données factices branchées sur les coutures ci-dessous, puis on branche les lots entre eux dès que le socle est fusionné. Jalons de `kickoff/taches/README.md` : socle fusionné samedi 17h, script gelé samedi 22h, plus de nouvelle fonction dimanche 9h, projet figé dimanche 12h.

Chaque coéquipier ouvre Claude Code dans le dépôt, prend son ticket (`docs/equipe.md`), se fait griller dessus (skill `grilling`), puis construit.

## Les coutures (interfaces entre lots)

Reprises des fiches de Nicolas. Un besoin de changement = un commentaire sur le ticket du lot qui possède la couture.

- **socle** : `player.play(trackId)`, `player.pause()`, `player.duck(on)` ; événement `track:change { id, title, artist, cover }` ; zones `#map`, `#playlist`, `#voice` ; `/brand/` servi par le serveur.
- **carte** : `map.flyTo(artistId)`, `map.showRoute(artistIds, { ghost })`, `map.setMine(artistIds, color?)`, `map.snapshot({ width, height })`, événement `map:select { artistId, trackId }`.
- **trajet + agent** : `plan({ from, via: [], to, minutes?, avoid?: [] })` → `{ tracks: [{ id, artistId, title, why, underground? }], artistIds: [] }` ; `why(trackId)` → une phrase fondée sur des faits ; `agent.handle({ text })` → appels d'outils (`plan`, `why`, `flyTo`, `fiche`, `soiree`…), simulé tant qu'il n'y a pas de clé. L'animation du voyage enchaîne `map.showRoute` et `map.flyTo` pendant que la file se remplit.
- **collectif** : `mix(seedTrackIds)` → `{ playlist: [trackId], reasons: [] }` ; potes simulés, une étoile chacun via `map.setMine`.
- **jeu** : `game:turn { who }`, `game:guess { choice }`, `game:reveal { answer, points }` ; joueurs simulés.
- **fredonnement** : `identify(audioBlob)` → `{ kind: 'hum' | 'speech', transcript?, candidates: [{ trackId, title, artist, confidence }] }` ; `refine(text, candidates)` relance la recherche avec une précision ; puis `player.play(trackId)` et `map.flyTo(artistId)`.
- **voix + fiche** : jeton Gradium à usage unique fabriqué par le serveur ; `voice.listen()` → texte mot par mot ; `voice.say(text)` avec `player.duck(true)` pendant la phrase ; `GET /api/fiche/:artistId` → `{ name, country, bio20s, human: true, sources: [] }` et `openFiche(artistId)`.
- **embeddings** : `GET /api/transitions?from=<trackId>&to=<trackId>` → titres de pont classés, consommé par `collectif` et `trajet` quand on en a besoin. Le dataset reste dans `data/`.

## Ce qui reste ouvert

- Clé de modèle de langage pour l'agent : plus tard (les abonnements Claude servent à coder, pas à faire tourner l'app).
- Compte ACRCloud (essai 14 jours) et crédits Gradium du hackathon : à récupérer par le porteur du lot.
- Sur quel track l'équipe est jugée : à demander au staff.
