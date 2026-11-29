# Script de démo du track 1 (entre 4 et 6 minutes, mené par l'équipe)

Le critère unique : chaque ticket sert une étape numérotée ci-dessous. Une tâche qui n'en sert aucune est coupée.
Pour un jury qui n'a pas suivi le projet. Le projet tourne en direct, une seule histoire sur la galaxie d'artistes. Le jury n'agit pas : l'équipe mène tout. Détail et coutures : `docs/plan-track1.md`.
Gelé samedi soir : ensuite un changement remplace une étape, il n'en ajoute pas. Les temps sont indicatifs (version 4 min) ; l'équipe ajuste.
À chaque fusion dans `main`, le script est joué en entier dans un vrai navigateur (`node tools/capture.mjs --demo`, agent `testeur-parcours`, une fois `demo/parcours.json` écrit).

| N | Temps | Écran (ce que le jury voit) | Voix (ce qu'on dit) | Lots |
|---|---|---|---|---|
| 1 | 0:00–0:40 | La galaxie d'artistes. On clique sur le micro et on fredonne ; 3 candidats s'affichent et la voix les lit ; une précision dite à voix haute (« plutôt funk ») resserre la recherche. Le son choisi devient une étoile, la caméra vole vers lui, il joue. | Pendant l'installation des PC, avant le « vrai » début : « Ah, on est presque prêts… mais j'ai une musique qui me reste dans la tête. » Bouton, puis « Deezer, c'est quoi cette musique déjà ? » et on fredonne. | `fredonnement`, `voix`, `carte`, `socle` |
| 2 | 0:40–1:40 | « Fais-moi une playlist pour mon voyage : je pars de Paris, je finis en samba, en passant par la drill UK. » Puces d'intention, trajet qui se dessine et s'anime sur la galaxie avec une escale, file qui se remplit à droite. | Ce qui était un son devient un voyage. Ce que l'agent fait et qu'une règle fixe ne fait pas. | `trajet`, `carte`, `voix`, `socle` |
| 3 | 1:40–2:20 | Un artiste underground sur le trajet : clic, la musique baisse, la voix Gradium lit sa fiche (qui, d'où, pourquoi il est là), la musique reprend. | « Chaque artiste qu'on vous fait découvrir est un humain vérifié. » | `voix`, `trajet`, `carte` |
| 4 | 2:20–3:10 | La soirée : trois potes mettent chacun un son (une étoile chacun). La playlist commune passe par toutes les étoiles, avec des transitions qui traversent les genres. | Des goûts différents, une seule playlist qui fait le pont. | `collectif`, `carte`, `embeddings` |
| 5 | 3:10–3:40 | (Si le temps le permet, sinon en finale.) Le jeu : un pote ajoute un son, les autres devinent pourquoi il l'a choisi ; points, playlist du groupe. | Ce qui vient des outils Deezer (SDK, GraphQL, dataset, voix Gradium). | `jeu` |
| 6 | 3:40–4:00 | La constellation et les chemins du voyage deviennent une story Insta ; « à ajouter à ton récap de l'année ». | La suite, en une phrase. | `story`, à faire ensemble à la fin |

## Plan B
- Wifi invité instable : réponses en cache (fredonnement, trajet, fiche, voix déjà générée), titres déjà chargés. Géré par l'équipe, hors des lots.
- Compte Premium ou SDK indisponible : extraits de 30 secondes et lecture locale, et on le dit.
- Vidéo de secours : `demo/secours.mp4`, enregistrée dimanche matin sur une machine sans agents.
