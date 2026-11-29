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
- 28 nov., 16h (Nicolas) : l'étape 4 suit le fil rouge du pitch (`kickoff/pitch-fil-rouge.md`). Soirée à São Paulo avec des potes simulés : Moi (MC Menor JP « Menina de Vermelho », le son du fredonnement), Bia (Stan Getz « The Girl from Ipanema », jazz), Caio (Central Cee « Doja », drill UK). Écran `/room/soiree` : la galaxie seule et une carte d'information, le présentateur avance au clavier. Ponts par `trackMix` par paire (source principale) ; MC Menor JP n'a aucun artiste similaire sur Deezer, seul `trackMix` le relie. Réponses figées dans `data/room/`, remplies par une répétition connectée.
- 28 nov., 16h (Nicolas) : la démo s'ouvre pendant l'installation des PC. Celui qui installe dit « on est presque prêts, mais j'ai une musique qui me reste dans la tête », appuie sur le bouton et dit « Deezer, c'est quoi cette musique déjà ? » avant de fredonner. Détail dans `kickoff/pitch-fil-rouge.md`, étape 1, et `demo/SCRIPT.md`.
- 28 nov., fin d'après-midi (Nicolas) : la soirée reprend l'alchimie de la maquette 6. Un pote peut mettre un mot (« cuivres ») au lieu d'un son, et la salle peut retirer un titre. Les ponts trackMix sont reclassés par les embeddings audio CLAP (`laion/clap-htsat-unfused`, open source, service Python local sur le K8) : proche des sons, loin du retiré, penché vers le mot. Mots en puces testées d'avance. Vecteurs gardés dans `data/room/clap.json` pour rejouer sans Python le jour de la démo. Dans l'histoire, Bia demande « plus de cuivres » après les trois sons.
- 28 nov., 17h (Nicolas, lot carte) : à l'étape 1, on part du menu Deezer, on parle à l'agent, le son trouvé apparaît dans un dialogue avec un bouton « Voir sur la carte » (libellé à confirmer). Au clic, l'étoile du son se pose sur fond noir puis la galaxie apparaît autour, sans autre geste. La galaxie est la même pour tous (les grands genres), rien de personnel à ce moment-là : les étoiles des potes arrivent à l'étape 4, la carte perso à l'étape 6 (story).
- 28 nov., 17h (Nicolas, lot carte) : le son au survol reste actif pendant la démo. Un seul rendu, celui du pitch (pas de mode démo visuel à part), projeté au projecteur.
- 28 nov., 17h (Nicolas, lot carte) : l'animation d'apparition de la galaxie (A onde depuis l'étoile, B continents un par un, C zoom arrière depuis l'étoile) et la caméra du trajet (A cadrer puis dessiner, B suivre la tête du trajet, C plan large puis plongée sur les escales) se choisissent sur une page d'essai interactive, `/map/?essai=1`, avec le vrai voyage Paris → drill UK → MC Menor JP. Le gagnant reste, les boutons partent.

## 28 nov., 17h : la démo se joue dans la réplique Deezer
La réplique de la web app Deezer connectée (lot socle #10) est sur main. Décision de Nicolas : chaque nouvelle fonction de track 1 se construit directement dedans, branchée par un module `socle.js` dans le dossier du lot (`mount(root, dz)`). Détail dans `track1/public/socle/README.md`.
- 28 nov., soir (Nicolas) : la soirée vit dans la réplique de la web app Deezer (socle #10), page `/socle/#/soiree` montée par `/room/socle.js`. Écran unique : la galaxie, une rangée de pochettes qui montre les transitions, une barre « Ajoute un son ou un mot », tout tapé en direct pendant le pitch (rien de scénarisé). L'écran `/room/soiree` disparaît. Mots libres traduits pour CLAP par Claude (dictionnaire sans clé). `trackMix` appelé par le serveur avec le jeton du compte de l'équipe, pour que l'app soit déjà connectée.

## 28 nov., soir : le jeu devient « Que t'évoque ce son ? »
Décision de Nicolas (grill du lot jeu, #8). Le titre du mode est aussi la question, la même à chaque tour ; seules les trois réponses changent selon le son. Sur scène, le présentateur ajoute Menina de Vermelho et enregistre son souvenir au micro, « Sans souvenir » en secours. Le jeu tourne dans la réplique (`#/jeu`, `/game/socle.js`), le son passe par le lecteur du bas. Prénoms des potes et place du jeu dans les 4 minutes : à revoir plus tard.
- 28 nov., soir (Nicolas) : le fond de `#/soiree` est le creuset de la maquette 6 (l'alchimie) en version groupe, pas la carte. Chaque pote glisse un son dans le creuset, une case « − moins » retire, un champ « + un mot » fait pencher. Recette sous le creuset, panneau « Ton mélange · 6 titres » avec une étiquette par titre (parts des potes, ou « cuivres + »). Score d'`alchemy.mjs` sur CLAP ; vivier = trackMix des ingrédients + similaires Deezer (marche sans session) ; embeddings #14 à brancher ensuite. La carte devient une option. `claude -p` reporté.

## 28 nov., fin d'après-midi : le bouton agent et le creuset
- Le bouton agent Deezer est la pastille violette en bas à droite, avec le cœur du logo en « lueur ». Le mémo vocal reste l'icône de rechange (`?agent-icon=memo`). C'est l'entrée unique des tâches vocales, le fredonnement en premier.
- Le fond de la soirée (#7) est le creuset de l'alchimie (maquette 6), pas la carte.
- 28 nov., 18h (Nicolas, lot carte) : parmi les cinq pistes visuelles (toile de design), on garde le « ciel en profondeur » : trois couches d'étoiles de fond en parallaxe et un vignettage. Nébuleuses, scintillement et titres en capitales ne sont pas retenus.

## 28 nov., soir : le trajet garde les Hits
- Décision de Nicolas : le planificateur du trajet (#11) n'évite pas le quartier Hits par défaut. Le plus court chemin peut passer par des titres très connus ; l'underground vérifié reste l'étape de découverte.
## 28 nov., soir : le présentateur écrit sa phrase
Décision de Nicolas (lot jeu, #8) : dans « Que t'évoque ce son ? », le présentateur écrit librement ce que le son lui évoque, au clavier, au lieu d'un souvenir enregistré au micro. Ordre du tour : il choisit le son, écrit sa phrase et valide ; alors seulement sa phrase devient l'une des trois tuiles, entre deux leurres, et les potes devinent laquelle est la sienne. Elle entre ensuite dans la playlist de la soirée.
- Décision de Nicolas : sans clé d'API, l'agent du trajet comprend les phrases libres par Claude Code en local (`claude -p` lancé par le serveur de l'appli, `POST /plan/api/understand`), après la grammaire locale et le modèle du lot voix. Il faut une session Claude Code connectée sur la machine de la démo ; `AGENT_CLAUDE=0` le coupe.

## 28 nov. 2026, soir : la galaxie est faite de pochettes (lot carte)
Nicolas trouvait la vue dézoomée « slopesque » (halos flous, points de couleur). Après neuf pistes (toile de design, puis quatre essais sur la vraie carte), il retient la piste B : une pochette par artiste, de 3 à 12 px au plan large selon ses fans, qui reste à tous les zooms. Plus de halo flou ni de point de couleur (les points ne servent que si la planche de vignettes manque). Les pochettes nettes du rendu de près se posent dessus en écartant les vignettes, un nom n'est jamais écrit sur une autre pochette, les genres sont en cartouches sombres, et le zoom maximal passe de 14 à 28. Les pistes A, C et D sont abandonnées et leur code retiré.

## 28 nov., 15h40 : track 2 sur trois machines
- Le dépôt GitHub est passé en privé (Adem). La règle « aucune donnée dans git » reste en vigueur.
- Les Mac de Titouan et d'Ethan (24 Go de mémoire) calculent pour le track 2. Chacun fait tourner un agent qui lit son ticket toutes les 5 minutes : ticket 20 (Titouan : œuvres, artistes, second passage), ticket 21 (Ethan : vecteurs Deezer, modèle à deux tours). La session principale d'Adem écrit des commentaires `ORDRE`, l'agent répond par `ÉTAT`.
- Chaque Mac retélécharge le dataset et reconstruit cache et découpe ; l'empreinte de la découpe (dans le ticket) doit être identique avant tout calcul.
- Les fichiers de candidats (entiers internes du cache) s'échangent par la publication privée `echanges` du dépôt, jamais par git. Les fichiers de soumission ne quittent pas le PC d'Adem, seul à déposer.
- Deux questions posées à la mentor Clémence Vast en message privé : droit d'appeler l'API Deezer pour le track 2, et quelle soumission compte à la fin.

## 28 nov., 17h15 : dépôts, API Deezer, cap sur un grand saut
- Dépôt de 16h53 : 0,199 public, 1er (suivants 0,189). Local 0,2017 : écart inversé par rapport aux deux premiers dépôts, dû à un décalage de variables entre nos données de réglage et le test.
- Adem : plus aucun dépôt avant 3 h du matin sans un grand saut (lu comme 0,25 ou plus en local, à corriger s'il précise).
- Adem : on part du principe que l'API publique de Deezer est autorisée pour le track 2 (question posée à la mentor Clémence Vast à 15h35, sans réponse). Limite gardée par la session : jamais d'interrogation de playlists d'utilisateurs ni de recherche des playlists du test ; seulement artistes, albums, genres, classements et playlists éditoriales.
- Mac de Titouan : source par œuvre arrêtée (+0,7 point), vote des artistes livré (artiste du caché dans les 300 premiers votés : 70,9 %). Mac d'Ethan : tri en deux étages sur 3 000 candidats (plafond 0,53 contre 0,43).

## 28 nov., 18h15 : données externes pour le track 2
- Décision d'Adem (dite dans la session principale dans l'après-midi, rappelée ici par écrit) : les données externes publiques sont autorisées pour le track 2 (jeux Kaggle, Zenodo, MusicBrainz, classements). Le règlement autorise bibliothèques, API et modèles open source ; la mentor Clémence Vast a été interrogée à 15h35 et n'a pas répondu à 18h15.
- Limites : jamais une collection de playlists Deezer ni un jeu qui pourrait contenir des playlists du test ; jamais de sondage du classement public ; données sous `data/externe/` (hors git).
- Mesures du soir : modèles séparés par catégorie de playlist, profondeur à 2 000 candidats, morceaux orphelins, playlists éditoriales : pistes fermées par la mesure (rapports dans `reports/track2/`).

## 28 nov., 18h37 : playlists Deezer publiques de Hugging Face
- Décision d'Adem : on utilise le jeu `LeData/media-metadata-deezer-playlists` (licence CC0, 16 439 playlists publiques, dont éditeurs Deezer, Filtr, Digster). Contrôle d'intégrité (rapport E2) : ce n'est pas une copie du test ; environ 1,5 % des playlists du défi (en validation comme au test) recopient une playlist publique du jeu.
- Usage : deux sources (`hf_copie` pour les playlists recopiées, `hf_cooc` pour le comptage général), même filtre anti-fuite que les autres sources. À dire ouvertement au jury.
- Option écartée : retirer du jeu les playlists qui contiennent un début de playlist à compléter (plus prudent face au jury, mais perd l'essentiel du gain).

## 28 nov., 19h45 à 21h : dépôts
- 19h45, décision d'Adem : dépôt-sonde de `1838-arbitre-d12r.csv` (0,2009 sur V) malgré la barre de 0,25. Public 0,204 (2e ; l'équipe « 12 » à 0,206). La sonde confirme que le test garde tous ses cachés.
- 21h, décision d'Adem : pas de dépôt de `2054-moyenne-g12-f12.csv` (0,2028 sur V, 0,2023 sur V2, environ 0,207 attendu au public) ; « on continue de chercher ». La barre de 0,25 reste la règle.
- 21h35, décision d'Adem (confirmée) : aucun dépôt tant que le local n'atteint pas 0,25. Le candidat `2128-arbitre-final+f12.csv` (0,2026 sur V2) reste en réserve.
- 21h50, décision d'Adem : la barre des 0,25 est levée (« enlève cette règle »). Dépôt de `2128-arbitre-final+f12.csv` à 21h53 : 0,206 au public (NDCG 0,249, Recall 0,176), à égalité avec l'équipe « 12 » en tête.

## 29 nov., vers 0h30 : la nuit du track 2 (Adem)
- La session « Nouvelles bases de travail » pilote l'Arbitre (le tri) ; « Deezer Hackathon setup » garde les ordres aux Mac. Mac mini d'Ethan ajouté (ticket #29).
- Dépôts de nuit : la session les fait seule, sans réveiller Adem, au plus un par heure, si le fichier bat le dépôt de 21h53 d'au moins +0,001 sur V et sur V2 et passe le contrôle `depot_final`.
- Adem : c'est la meilleure soumission qui est retenue au classement final (pas la dernière).
- Pas de réveil d'Adem : la session tranche tout et lui fait un point complet à 5h50.
- Titouan et Ethan lancent `caffeinate -dims` sur leurs Mac avant de dormir.
- La page du track 2 pour le jury (README et slide) se fait à la fin, une fois le modèle figé.
- Adem : on n'a pas fini, les embeddings restent un axe de travail de la nuit.
- 29 nov., 0h20 (constaté sur la page « Mon équipe ») : la soumission qui compte se CHOISIT (étoile « Retenue ») ; aujourd'hui `2128-arbitre-final+f12.csv`. On retient le fichier final d'après V et V2, pas d'après le public. Les dépôts se font par Claude in Chrome (session d'Adem connectée). Classement à 0h15 : theodoraTEAM 0,207, nous et « 12 » 0,206.
- 29 nov., 1h30 (session story, à valider par Nicolas au réveil) : le récap de 30 s s'ouvre par le bouton « Mon récap 2026 », toujours visible dans « Ma galaxie », ou par l'adresse `#/galaxie?recap`. « Partager en story » est l'action dans la feuille ; sur ordinateur elle ouvre toujours la maquette d'éditeur (aucun site ne peut ouvrir un brouillon de story). Les variantes se choisissent par l'adresse (`ouverture=`, `textes=`, `rythme=`) ; sans paramètre, main joue la v6.
