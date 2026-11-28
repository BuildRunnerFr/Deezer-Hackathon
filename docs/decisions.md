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
