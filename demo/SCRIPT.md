# Script de démo (4 minutes, puis 2 minutes de questions)

Le critère unique : chaque ticket sert une étape numérotée ci-dessous. Une tâche qui n'en sert aucune est coupée.
Pour un jury qui n'a pas suivi le projet. Le projet tourne en direct : pas de slides à la place de l'écran. Un moment où le jury agit.
À remplir dès que le concept est choisi (`kickoff/4-demo.md`, une fois créé, en est la source). Gelé samedi soir : ensuite un changement remplace une étape, il n'en ajoute pas.
À chaque fusion dans `main`, le script est joué en entier dans un vrai navigateur (`node tools/capture.mjs --demo`, agent `testeur-parcours`, une fois `demo/parcours.json` écrit).

| N | Temps | Écran (ce que le jury voit) | Voix (ce qu'on dit) | Lot qui le fait passer |
|---|---|---|---|---|
| 1 | 0:00–0:25 | | Le besoin d'écoute, en une phrase, avec un chiffre. L'auditeur, nommé. | |
| 2 | 0:25–1:15 | | | |
| 3 | 1:15–2:15 | | Ce que le modèle fait et qu'une règle fixe ne peut pas faire. | |
| 4 | 2:15–3:00 | | **Le jury agit.** | |
| 5 | 3:00–3:40 | | Ce qui vient des outils Deezer (SDK, GraphQL, dataset, voix Gradium). | |
| 6 | 3:40–4:00 | | La suite, en une phrase. | |

## Plan B
- Wifi invité instable : un mode démo à construire avec le concept (graine fixe, réponses du modèle en cache, titres déjà chargés). Pas encore implémenté.
- Compte Premium ou SDK indisponible : extraits de 30 secondes et lecture locale, et on le dit.
- Vidéo de secours : `demo/secours.mp4`, enregistrée dimanche matin sur une machine sans agents.
