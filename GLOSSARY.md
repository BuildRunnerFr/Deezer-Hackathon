# Glossaire

Les mots du projet, une ligne chacun. On ajoute un mot dès qu'il sert deux fois.

- **Track** : le sujet sur lequel une équipe est jugée. Track 1 = Hyper-personnalisation (application), track 2 = Data catalogue (modèle).
- **Lot** : un morceau de travail = un ticket GitHub + une branche `lot/<nom>` + ses dossiers + sa vérification + son étape de démo.
- **Complétion de playlist** : on reçoit le début d'une playlist (titre, premiers morceaux, ou les deux) et on propose les 50 morceaux les plus probables pour la suite.
- **song_id** : identifiant anonymisé d'un morceau dans le dataset. Toujours une chaîne de caractères. Dans le CSV de soumission, il va dans la colonne `track_id`.
- **Embedding** : une liste de nombres qui résume un morceau, de sorte que deux morceaux proches ont des listes proches. Le dataset en fournit deux : **collaboratif** (tiré de qui écoute quoi ensemble) et **audio** (tiré du son).
- **Quantification** : les embeddings sont stockés en entiers de −127 à 127 avec une échelle par morceau ; on retrouve le vecteur en multipliant les entiers par l'échelle.
- **Recall@50** : sur les morceaux cachés d'une playlist, la part qu'on retrouve dans nos 50 propositions.
- **NDCG@50** : même idée, mais une bonne réponse compte plus si elle est en haut de la liste.
- **Score** : moyenne harmonique du NDCG@50 et du Recall@50, c'est-à-dire une moyenne qui vaut zéro dès que l'un des deux vaut zéro.
- **Scénario** : une des six façons dont une playlist de test est présentée (titre seul, titre + 1 morceau, 5 morceaux, 10 morceaux, titre + 10, titre + 25 au hasard).
- **Démarrage à froid** : le scénario « titre seul », où l'on n'a aucun morceau pour deviner.
- **SDK Deezer** : la brique fournie pour lire de la musique Deezer dans une application web.
- **API GraphQL** : le point d'accès au catalogue (artistes, titres, albums, playlists) ; on y demande exactement les champs voulus.
- **Gradium** : le partenaire voix (synthèse et reconnaissance de la parole), crédits fournis pour le track 1.
