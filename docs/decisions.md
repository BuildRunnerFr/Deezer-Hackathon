# Décisions (on ajoute en bas, datées)

- 28 nov., 11h30 : harnais repris du hack Accel (tickets, garde-fou, vérification, fusion, journal), adapté à deux sous-projets `app/` et `ml/`. Ajout : le crochet `pre-commit` refuse les données Deezer et tout fichier de plus de 2 Mo, parce que le dépôt est public et que le dataset ne se redistribue pas.
- 28 nov., 11h30 : leçons de la rétro Accel appliquées d'office. Un seul tronc ; script de démo joué en entier dans un navigateur à chaque fusion ; script gelé samedi soir.
- 28 nov., 11h50 (Adem) : on fait le track 1 et le track 2. Le règlement lu sur le site dit un track par équipe : demander au staff sur lequel on est jugés, et si on peut soumettre au classement du data challenge en plus.
- 28 nov., 11h50 (Adem, « tout parfait ») : ambition = une démo spectaculaire et qui tourne sans accroc dimanche 14h. Les deux, pas l'un contre l'autre.
- 28 nov., 11h50 (Adem) : dépôt poussé sur `BuildRunnerFr/Deezer-Hackathon`. Le harnais rejoint `main` par le lot `harnais`, au-dessus du kit de marque de Nicolas (`brand/`, classé hors code dans le garde-fou).
- 28 nov., 12h00 : la fusion se prépare dans un worktree à part (une copie de travail du dépôt), parce que changer de branche dans le dossier d'une session ouverte supprime `.claude/` sous les pieds de l'application et verrouille le dossier sous Windows.
- 28 nov., 12h40 : socle de `app/` = le kit officiel TypeScript plutôt que le kit Python (un seul langage du serveur à l'écran, 3D et son possibles dans le navigateur). Option écartée : repartir de zéro avec un framework, qui obligerait à réécrire la connexion et les relais déjà testés du kit.
- 28 nov., 12h40 (Adem) : l'équipe a déjà ses pistes pour le track 1, il les donne plus tard ; les 37 idées de `kickoff/2-idees.md` restent une réserve. Le dataset du data challenge attend la validation de l'équipe par les organisateurs.
- 28 nov., 13h00 (Adem) : les dossiers s'appellent `track1/` et `track2/` (avant : `app/` et `ml/`), pour qu'on lise le dépôt d'un coup d'œil.
- 28 nov., 13h00 (Adem, « un truc bien propre ») : un `README.md` d'accueil à la racine, le mode d'emploi de l'équipe dans `docs/equipe.md`, les clés de l'application dans `track1/.env` et celles de l'outillage dans `.env`.
- 28 nov., 13h15 (Adem) : tous les sous-agents tournent en Opus. Le garde-fou, qui imposait Sonnet ou Haiku, est inversé.
- 28 nov., 14h (Titouan) : concept du track 1 choisi : un voyage raconté sur la galaxie d'artistes des maquettes de Nicolas (fredonner, trajet, « c'est qui ? » avec Gradium, soirée, jeu, partage). Plan : `docs/plan-track1.md`, script : `demo/SCRIPT.md`, recherche : `docs/recherche-track1.md`.
- 28 nov., 14h (Titouan) : une seule carte, la galaxie d'artistes ; pas de carte du monde. Carte commune en 2D, personnalisation par une couche (constellation, chemins).
- 28 nov., 14h (Titouan) : app web ; démo préparée avec beaucoup de cache ; agent simulé tant qu'on n'a pas de clé API ; profil utilisateur simulé ; le jury n'agit pas, pitch de 4 à 6 min mené par l'équipe.
- 28 nov., 14h (Titouan) : répartition. Socle : tous. Nicolas : carte (#6), trajet + cerveau de l’agent + animation du voyage (#11), collectif (#7), jeu (#8). Titouan : fredonnement (#13) et embeddings (#14). Ethan : voix Gradium et fiche artiste (#15). Tickets alignés sur les fiches `kickoff/taches/` de Nicolas. Story Insta mise de côté, à faire ensemble à la fin. Adem : track 2.
- 28 nov., 14h : que des artistes humains dans les découvertes (sources Deezer + fiche Wikidata ou MusicBrainz), aucune API ne signalant les sons générés par IA.
- 28 nov., 14h (Titouan) : le jury n'agit pas pendant la démo ; potes de la soirée et joueurs du jeu simulés. Remplace l'étape « le jury agit » (QR code) de `kickoff/taches/README.md`.
- 28 nov. (Nicolas) : le jeu (#8) se fait d'abord en local, sur un seul écran, avec des joueurs simulés. Les événements `game:turn`, `game:guess` et `game:reveal` passent par un bus local, pour brancher plus tard une version à plusieurs téléphones sans réécrire le jeu. La version collaborative va dans « plus tard ».
- 28 nov., 15h30 (Nicolas, lot carte) : les lots montent leurs routes et leurs pages sans toucher `track1/src/app.ts`. Routes : `track1/src/<lot>/routes.ts` exporte `async function serve({path, url, req, res, root})`, qui renvoie true quand elle a répondu ; le chargeur les attend dans l'ordre. Pages : `track1/public/<lot>/` servi sous `/<lot>/` sans liste blanche, `brand/` sous `/brand/`. Couture détaillée en commentaire sur #7, #8 et #11.
- 28 nov., 15h30 (Nicolas, lot carte) : un lot peut fusionner par morceaux ; `tools/fusionner.mjs` ferme le ticket à chaque fusion, on le rouvre tant que le lot n'est pas fini.
- 28 nov., 15h (Nicolas) : le lot collectif (#7) tourne sur une seule machine, en tour par tour : on se passe le Mac pour ajouter son son. Ni WebSocket ni QR code ni téléphones. Le serveur de la salle est sans état (recherche et mix) ; la proximité du mix est branchable : graphe de la carte (#6) dès que son fichier existe, puis embeddings (#14), sinon les similaires Deezer. En attendant, des goûts éloignés donnent trois blocs honnêtes.
- 28 nov., 16h (Nicolas) : la démo s'ouvre pendant l'installation des PC. Celui qui installe dit « on est presque prêts, mais j'ai une musique qui me reste dans la tête », appuie sur le bouton et dit « Deezer, c'est quoi cette musique déjà ? » avant de fredonner. Détail dans `kickoff/pitch-fil-rouge.md`, étape 1, et `demo/SCRIPT.md`.

## 28 nov., 17h : la démo se joue dans la réplique Deezer
La réplique de la web app Deezer connectée (lot socle #10) est sur main. Décision de Nicolas : chaque nouvelle fonction de track 1 se construit directement dedans, branchée par un module `socle.js` dans le dossier du lot (`mount(root, dz)`). Détail dans `track1/public/socle/README.md`.

## 28 nov., soir : le jeu devient « Que t'évoque ce son ? »
Décision de Nicolas (grill du lot jeu, #8). Le titre du mode est aussi la question, la même à chaque tour ; seules les trois réponses changent selon le son. Sur scène, le présentateur ajoute Menina de Vermelho et enregistre son souvenir au micro, « Sans souvenir » en secours. Le jeu tourne dans la réplique (`#/jeu`, `/game/socle.js`), le son passe par le lecteur du bas. Prénoms des potes et place du jeu dans les 4 minutes : à revoir plus tard.

## 28 nov., fin d'après-midi : le bouton agent et le creuset
- Le bouton agent Deezer est la pastille violette en bas à droite, avec le cœur du logo en « lueur ». Le mémo vocal reste l'icône de rechange (`?agent-icon=memo`). C'est l'entrée unique des tâches vocales, le fredonnement en premier.
- Le fond de la soirée (#7) est le creuset de l'alchimie (maquette 6), pas la carte.

## 28 nov., soir : le trajet garde les Hits
- Décision de Nicolas : le planificateur du trajet (#11) n'évite pas le quartier Hits par défaut. Le plus court chemin peut passer par des titres très connus ; l'underground vérifié reste l'étape de découverte.
## 28 nov., soir : le présentateur écrit sa phrase
Décision de Nicolas (lot jeu, #8) : dans « Que t'évoque ce son ? », le présentateur écrit librement ce que le son lui évoque, au clavier, au lieu d'un souvenir enregistré au micro. Il touche la bonne tuile pour les points, sa phrase s'affiche à la révélation et entre dans la playlist de la soirée.
