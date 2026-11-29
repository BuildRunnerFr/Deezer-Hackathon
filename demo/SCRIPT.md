# Script de démo du track 1 (entre 4 et 6 minutes, mené par l'équipe)

Le critère unique : chaque ticket sert une étape numérotée ci-dessous. Une tâche qui n'en sert aucune est coupée.
Pour un jury qui n'a pas suivi le projet. Le projet tourne en direct, dans la réplique de la web app Deezer, une seule histoire du premier son à la story. Le jury n'agit pas : l'équipe mène tout. Détail et coutures : `docs/plan-track1.md`.
Fil figé par Nicolas le 29 nov. : il remplace les six étapes d'avant. Les temps sont indicatifs (version 4 min) ; l'équipe ajuste.
À chaque fusion dans `main`, le script est joué en entier dans un vrai navigateur (`node tools/capture.mjs --demo`, agent `testeur-parcours`). `demo/parcours.json` suit ce fil : étapes 1 à 7 enchaînées comme ici, l'étape 8 vérifie que « Fais-moi une playlist pour mon voyage à São Paulo » rend un titre de Gina García, et les étapes 9 à 11 gardent les anciens parcours (soirée seule, jeu, story depuis l'étoile).

| N | Temps | Écran (ce que le jury voit) | Voix (ce qu'on dit) | Lots |
|---|---|---|---|---|
| 1 | 0:00–0:35 | On appuie sur le bouton de l'agent, en bas à droite. La carte d'écoute s'ouvre et on fredonne. La fiche du son trouvé apparaît : le titre, l'artiste, « Pile dessus », les deux autres candidats en dessous. On clique « Voir sur la galaxie » : l'étoile du son naît sur la galaxie et il joue. | Pendant l'installation des PC, avant le « vrai » début : « Ah, on est presque prêts… mais j'ai une musique qui me reste dans la tête. » Bouton, puis « Deezer, c'est quoi cette musique déjà ? » et on fredonne. | `fredonnement`, `voix`, `carte`, `socle` |
| 2 | 0:35–1:20 | On redemande à l'agent : « Fais-moi une playlist pour mon voyage à São Paulo. » Le trajet se trace sur la galaxie, étoile après étoile, et l'aperçu de la playlist se remplit à côté. | Ce qui était un son devient un voyage. L'agent choisit le chemin, une règle fixe ne le ferait pas. | `trajet`, `carte`, `voix`, `socle` |
| 3 | 1:20–1:55 | On demande à l'agent : « Qui est l'artiste underground de ce trajet ? » Sa fiche s'ouvre, la musique baisse, la voix Gradium la lit à voix haute (qui, d'où, pourquoi il est là), puis la musique reprend. | « Chaque artiste qu'on vous fait découvrir est un humain vérifié. » | `voix`, `trajet`, `carte` |
| 4 | 1:55–2:10 | On clique « Voir la playlist » : la vraie page playlist de Deezer s'ouvre, avec la pochette, les titres et le bouton de lecture. | Ce n'est pas une maquette : la playlist existe, on peut l'écouter tout de suite. | `trajet`, `socle` |
| 5 | 2:10–2:55 | On clique « Inviter des amis » (le bouton est sur toute playlist : celle du voyage, une playlist Deezer, les Coups de cœur). La soirée s'ouvre sur la playlist, avec sa ligne d'en-tête (pochette, titre, nombre de titres). Deux amis ajoutent chacun un son, la playlist se recompose pour faire le pont entre leurs goûts. On clique « Enregistrer la playlist ». | Des goûts différents, une seule playlist qui les relie. | `collectif`, `carte`, `socle` |
| 6 | 2:55–3:30 | On ouvre « Ma galaxie » dans la barre latérale : la carte aux goûts de l'utilisateur. On passe d'un onglet à l'autre, « Tout · Pépites · Mes artistes ». | Ce qui vient des outils Deezer : le SDK, GraphQL, le dataset, la voix Gradium. | `carte`, `socle` |
| 7 | 3:30–4:00 | On clique « Mon récap 2026 », en haut à droite de la galaxie : un cadre de téléphone s'ouvre et le récap de 30 s s'y joue avec le son, comme une story. Dessous, « Enregistrer la vidéo » et « Partager ». Échap ou la croix ramènent à la galaxie. | La suite, en une phrase : « à ajouter à ton récap de l'année ». | `story`, `socle` |

Le jeu (« Pourquoi ce son ? ») est hors pitch. Il reste accessible dans l'appli, par sa tuile dans Blind Test (`#/jeu`), si le jury pose la question.

## Plan B
- Wifi invité instable : réponses en cache (fredonnement, trajet, fiche, voix déjà générée), titres déjà chargés. Géré par l'équipe, hors des lots.
- Compte Premium ou SDK indisponible : extraits de 30 secondes et lecture locale, et on le dit.
- Vidéo de secours : `demo/secours.mp4`, enregistrée dimanche matin sur une machine sans agents.
