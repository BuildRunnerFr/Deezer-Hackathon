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
