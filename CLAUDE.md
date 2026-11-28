# Hack Deezer × Unaite (28-29 nov. 2026)

Faits et décisions propres à ce dépôt. À mettre à jour dans la minute qui suit chaque décision. Le journal daté des décisions est dans `docs/decisions.md`.

## Le hack
- Hackathon Deezer × Unaite, chez Deezer (Paris), partenaire Gradium (voix). 15 équipes de 4. Build du samedi 28 nov. 10h45 au dimanche 29 nov. 12h00, projets figés à 12h00. Source : https://unaite.deezer.events/ et le Discord « Hack Deezer X Unaite ». Détail mot pour mot : `kickoff/0-cadrage.md`.
- Deux tracks. Le règlement dit « chaque équipe travaille sur l'un des 2 tracks » ; **décision d'Adem (28 nov.) : l'équipe fait les deux**, `track1/` et `track2/` avancent en parallèle. Reste à demander au staff sur lequel on est jugés.
  - Track 1, « Hyper-personnalisation » (GenAI, applicatif, format libre) : une expérience d'écoute qui s'adapte aux goûts, aux envies ou aux personnes avec qui on écoute.
  - Track 2, « Data catalogue » (machine learning, classement) : compléter des playlists. Score = moyenne harmonique du NDCG@50 et du Recall@50 sur 7 000 playlists de test, une soumission CSV valide par heure.
- Rendu : lien du projet (dépôt, notebook ou démo en ligne) et quelques lignes sur Discord avant dimanche 13h00. Pitch dimanche 14h00 : 4 min de présentation, 2 min de questions, « montrez le projet qui tourne », slides facultatives. Finale à 16h00 pour 3 équipes par track : 6 min + 3 min.
- Jury, quatre critères : utilité (un vrai besoin d'écoute ou d'exploration du catalogue), originalité, réalisation (ça fonctionne et ça tire parti des outils fournis), pitch (compris en 4 minutes).
- Outils fournis : SDK Deezer (front, par exemple React), API GraphQL (artistes, titres, albums, playlists), un compte Premium par équipe, crédits voix Gradium (track 1), dataset de playlists avec métadonnées et embeddings (vecteurs de nombres qui résument un titre). Identifiants sur la page « Mes accès équipe » du site.
- **Données Deezer** : réservées au hackathon, ni redistribution ni publication. Ce dépôt est public : aucune donnée, aucun identifiant, aucun fichier de soumission n'y entre. Le crochet `pre-commit` les refuse ; les données vivent dans `data/` (ignoré par git).
- Le code doit être écrit pendant le hackathon. Bibliothèques, API et modèles open source autorisés.

## L'équipe
- Adem (adembnn), Titouan (LaRacine23), Ethan Blomboud, Nicolas (NgrimaldiN).
- Titouan est le responsable des accès : il a lancé `/acces creer` et détient le code d'équipe et le mot de passe des ressources. Chacun ouvre « Mes accès équipe » lui-même avec ces deux valeurs, reçues en privé. Dépôt : `BuildRunnerFr/Deezer-Hackathon`.

## Le dépôt
- Un seul tronc. `track1/` : le produit du track 1 (web), parti du kit officiel TypeScript (`PaulCailly/unaite-deezer-sample-typescript`, version 1.1.1, licence MIT) : connexion Deezer, recherche, lecteur, bac à sable GraphQL. Il se lance par `npm start` dans `track1/` et s'ouvre sur `http://localhost:3000`, jamais une autre adresse. Son `.env` (téléchargé depuis « Mes accès équipe ») va dans `track1/.env`. Le lecteur demande en plus `npm run sdk:install` avec `JFROG_TOKEN` défini dans le terminal. `track2/` : le modèle du track 2 (Python, géré par uv). `data/` : données locales, jamais commitées. `README.md` : la page d'accueil du dépôt, celle que lit le jury. `docs/equipe.md` : le mode d'emploi pour les coéquipiers. `brand/` : kit de marque Deezer relevé par Nicolas (couleurs, typographie, logos), à suivre pour toute interface. `kickoff/` : cadrage, terrain, concept, démo, pitch. `demo/SCRIPT.md` : le script de démo. `reports/` : rapports d'agents. `docs/` : décisions datées, mode d'emploi de l'équipe, `docs/adr/` (s'il existe).
- Une maquette devient le produit ou s'arrête : jamais deux versions en parallèle.
- **La démo se joue dans la réplique de la web app Deezer** (lot socle #10) : `npm start` dans `track1/`, puis `http://localhost:3000/socle/`. Toute nouvelle fonction de track 1 s'y construit directement, pas dans une page à part. Un lot s'y branche sans toucher au socle : il ajoute `socle.js` dans son dossier public, un module qui exporte `mount(root, dz)` (`#/galaxie` charge `/map/socle.js`, `#/voyage` `/agent/socle.js`, `#/soiree` `/room/socle.js`, `#/jeu` `/game/socle.js`, `#/lot/<dossier>` `/<dossier>/socle.js`). `window.dz` pilote le lecteur, la file d'attente et le menu « … » des titres. Mode d'emploi : `track1/public/socle/README.md`. Données de l'accueil, une fois : `python3 -I track1/scripts/socle/construire-donnees.py`.

## Règles de construction (non négociables, appliquées par les hooks)
1. **Tout passe par un ticket.** Un lot = un ticket GitHub (modèle « Lot ») + une branche `lot/<nom>` + des dossiers autorisés + une commande de vérification + une étape de `demo/SCRIPT.md`. Le garde-fou refuse le code sur `main`, sans ticket, ou dans le dossier d'un autre lot.
2. **« Fini » = vérification verte collée.** `node tools/verif.mjs` doit passer ; le hook de fin de réponse renvoie toute réponse qui annonce un résultat sans sortie de commande. Non vérifié = non fusionné.
3. **Le script de démo est le critère unique.** Une tâche qui ne sert aucune étape de `demo/SCRIPT.md` est coupée, pas faite. Dès le premier lot fusionné, le script est joué en entier dans un vrai navigateur à chaque fusion. Il est gelé à mi-parcours (samedi soir) : ensuite un changement remplace une étape, il n'en ajoute pas.
4. **Un besoin sur un autre lot = un commentaire sur son ticket**, jamais une modification de son code. Les coutures (interfaces entre lots) sont écrites dans le ticket avant de coder.
5. **Modèles** : tout sous-agent tourne en Opus (décision d'Adem, 28 nov.), et chaque lancement nomme son modèle.
6. **Secrets** : tout vient de `.env` (jamais lu, jamais commité, jamais collé dans le chat). `tools/preparer.mjs` crée `.env` (outillage) et `track1/.env` (clés de l'application) depuis leurs modèles `.env.example`.
7. **Un commit par lot terminé**, message en français ; on rejoint `main` seulement par `tools/fusionner.mjs` (vérification verte obligatoire). Pas de push forcé.
8. **Français clair** dans les tickets, commentaires, commits et rapports ; identifiants de code en anglais dans `track1/`, en français dans `track2/`. Chaque terme technique est expliqué à sa première apparition. Vocabulaire : `GLOSSARY.md`.
9. **Aucune donnée dans git** : ni dataset, ni embeddings, ni modèle entraîné, ni CSV de soumission, ni fichier de plus de 2 Mo.

## Boucle de travail d'un orchestrateur
1. Au début de session, le hook affiche la frontière (tickets prêts), les tickets en cours et les nouveaux commentaires. Prends un ticket prêt : `gh issue edit <n> --add-label in-progress --remove-label ready-for-agent --add-assignee @me`, puis `git switch -c lot/<nom>` depuis `main` à jour.
2. Lis le ticket, `GLOSSARY.md`, `docs/adr/` (s'il existe). Découpe en morceaux indépendants et lance un sous-agent Opus par morceau, en parallèle, chacun dans son worktree (`implement-spec` pour un spec entier ; `implement` pour un ticket seul ; `tdd` seulement aux coutures nommées dans le ticket).
3. Coche chaque critère du ticket dès qu'il passe, avec la sortie de commande en commentaire.
4. `node tools/verif.mjs` vert → `code-review` une fois (une seule passe de correction) → PR avec le skill `pr` (captures du parcours de démo + sortie de vérification) → `node tools/fusionner.mjs` qui fusionne dans `main`, pose `done` et ferme le ticket.
5. Si tu bloques plus de 15 min sur une décision qui n'est pas la tienne (design, produit, fournisseur, argent) : étiquette `bloque`, commentaire qui dit quoi, et prends un autre ticket.

## Agent skills (skills Pocock copiés dans `.claude/skills/`, aucun plugin à installer)
### Issue tracker
GitHub Issues du dépôt, via `gh`. Voir `docs/agents/issue-tracker.md`.
### Domain docs
Contexte unique : `GLOSSARY.md` à la racine et `docs/adr/`. Voir `docs/agents/domain.md`.
### Standards de code
`CODING_STANDARDS.md`, lu par la revue, pas par l'implémenteur.

## Décisions
Journal daté dans `docs/decisions.md` (on ajoute en bas). Méthode d'idéation : cadrage, terrain, idées, concept, démo, pitch, dans cet ordre (dossier `kickoff/`). Pas de nom, pas de pitch, pas de code produit avant le choix du concept par l'équipe.
