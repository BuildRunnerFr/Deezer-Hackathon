# 09 · Le script et le filet

**Rôle** : fil rouge · **Étapes** : toutes · **Dossiers** : `demo/`, `kickoff/` · **Durée** : en continu

## Ce que ça fait marcher

Une démo de 4 minutes qui tourne en direct sans accroc, comprise par un jury qui n'a pas suivi le projet, avec un plan B pour chaque étape.

## Ce qu'il faut produire

- `demo/SCRIPT.md` rempli (étapes, temps, voix, tâche responsable), gelé samedi 22 h.
- `demo/parcours.json` : le parcours joué dans un navigateur à chaque fusion (`node tools/capture.mjs --demo`).
- Un mode démo hors ligne : graine fixe, réponses du LLM et de la reconnaissance en cache, titres déjà chargés.
- `demo/secours.mp4` (non gardée dans le dépôt) : la démo enregistrée dimanche matin.
- Trois répétitions chronométrées.

## Ce que l'équipe a déjà

- La démo finale de 54 s (`08-demo-finale.mp4`, release `maquettes-video`) montre le rythme voulu : une phrase, une conséquence visible, la musique qui continue.
- Les moments qui font réagir un jury, relevés dans la recherche : le pont nommé entre deux artistes éloignés, l'avant/après sur un même écran, le changement de cap sans couper la musique, une explication fondée sur une donnée vraie, et un juré qui agit lui-même.
- Les critères du jury (`CLAUDE.md`) : utilité, originalité, réalisation (ça marche et ça tire parti des outils fournis), pitch compris en 4 minutes.

## Les pièges à éviter (schéma de l'équipe)

- Trop de visuel : une seule chose à regarder par écran.
- Oublier l'instant musique : un son à chaque étape.
- Rendre le résultat partageable sur les réseaux sociaux.
- Utiliser le kit de marque Deezer (`brand/kit/`).

## À l'étape 6, dire ce qui vient de Deezer

SDK et lecture complète (compte Premium), API GraphQL, dataset et ses embeddings, voix Gradium.
