# Script de démo du track 1 (entre 4 et 6 minutes, mené par l'équipe)

Le critère unique : chaque ticket sert une étape numérotée ci-dessous. Une tâche qui n'en sert aucune est coupée.
Pour un jury qui n'a pas suivi le projet. Le projet tourne en direct, dans la réplique de la web app Deezer, une seule histoire du premier son au récap. Le jury n'agit pas : l'équipe mène tout. Détail et coutures : `docs/plan-track1.md`.
Tout est calculé en direct : il n'y a pas de version de démo, pas de réponse préparée, pas de trajet ni de mélange gardés d'avance. Le résultat dépend de ce qui est dit, fredonné et écouté ; les titres cités ci-dessous sont des exemples. Les temps sont indicatifs (version 4 min) ; l'équipe ajuste.
`demo/parcours.json` joue le même fil dans un vrai navigateur (`node tools/capture.mjs`, agent `testeur-parcours`), sans le fredonnement, qui demande un vrai micro.

## Lancement

Depuis `track1/` :

```
npm start                              # http://localhost:3000
```

Puis ouvrir `http://localhost:3000/socle/` et autoriser le micro pour `localhost:3000`.

## Le fil

| N | Temps | Écran (ce que le jury voit) | Voix (ce qu'on dit) | Lots |
|---|---|---|---|---|
| 1 | 0:00–0:35 | On appuie sur le bouton de l'agent, le rond violet « Parle à Deezer » en bas à droite. La carte d'écoute s'ouvre et on fredonne au vrai micro. La fiche du son trouvé apparaît, « Trouvé en fredonnant », avec le titre reconnu, la confiance en mots et d'autres pistes sous « Ou peut-être ». On clique « Voir sur la galaxie » : l'étoile du son naît sur la galaxie et il joue. Si la fiche dit « Peut-être l'un de ceux-là ? » : cliquer le bon candidat, il joue, puis on enchaîne pareil. | Pendant l'installation des PC, avant le « vrai » début : « Ah, on est presque prêts… mais j'ai une musique qui me reste dans la tête. » Bouton, puis « Deezer, c'est quoi cette musique déjà ? » et on fredonne. | `fredonnement`, `voix`, `carte`, `socle` |
| 2 | 0:35–1:20 | On redemande à l'agent : « Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage. » L'agent redit les arrêts qu'il a compris. Le trajet est calculé sur la galaxie, se trace étoile après étoile, et l'aperçu de la playlist s'affiche à côté (sous la carte sur un écran de 1024 px). Une arrivée dite sans départ (« un voyage à São Paulo ») part du titre qui joue ; si rien ne joue, l'agent demande d'où on part. | Ce qui était un son devient un voyage. L'agent choisit le chemin, une règle fixe ne le ferait pas. | `trajet`, `carte`, `voix`, `socle` |
| 3 | 1:20–1:55 | Dans l'aperçu, on clique la ligne d'un artiste peu connu du voyage : son titre joue. On demande à l'agent : « C'est qui ? ». Sa fiche s'ouvre, la musique baisse, et la voix Gradium lit les premières phrases de sa biographie vérifiée, puis la raison pour laquelle il est dans ce voyage. Puis la musique reprend. | « Chaque artiste qu'on vous fait découvrir est un humain vérifié. » | `voix`, `trajet`, `carte` |
| 4 | 1:55–2:55 | Échap ferme la fiche. On clique « Voir la playlist » : la vraie page playlist de Deezer s'ouvre. On clique « Inviter des amis » : la Soirée s'ouvre sur la playlist, le son de la séance déjà posé. On glisse un titre depuis « Récemment écoutés », puis on tape un mot, par exemple « piano ». La playlist se recompose à chaque geste, calculée à partir de l'écoute des titres. « Enregistrer la playlist » apparaît après le premier ajout. | Des goûts différents, une seule playlist qui les relie. | `collectif`, `trajet`, `socle` |
| 5 | 2:55–3:30 | On ouvre « Ma galaxie » dans la barre latérale : la carte aux goûts de l'utilisateur. On passe d'un onglet à l'autre, « Tout · Pépites · Mes artistes ». | Les détails techniques, à l'oral : ce qui vient des outils Deezer (le SDK, GraphQL, le dataset), la voix Gradium. | `carte`, `socle` |
| 6 | 3:30–4:00 | On clique « Mon récap 2026 », en haut à droite de la galaxie : la carte devient une planète sur tout l'écran, puis les 30 s du récap se jouent en pleine page avec le son, jusqu'à la carte finale « Ma constellation ». Dessous, « Revoir », « Enregistrer la vidéo » et « Partager en story » (ce dernier ouvre le cadre de téléphone). Échap ou la croix ramènent à la galaxie. | La suite, en une phrase : « à ajouter à ton récap de l'année ». | `story`, `socle` |

Le jeu (« Pourquoi ce son ? ») est hors pitch. Il reste accessible dans l'appli, par sa tuile « Pourquoi ce son ? » dans Blind Test (`#/blind-test`), si le jury pose la question.

## Plan B
- Le fredonnement hésite : la fiche dit « Peut-être l'un de ceux-là ? », on clique le bon candidat et on enchaîne.
- Wifi invité instable : titres déjà chargés, voix déjà générée pour les phrases courantes. Géré par l'équipe, hors des lots.
- Par défaut, la démo joue des extraits de 30 secondes (le lecteur affiche « Extrait »). Le morceau complet demande « Se connecter à Deezer », le compte Premium et le SDK ; s'ils manquent, on reste sur les extraits et on le dit.
- Entre deux répétitions : sur la page de chaque playlist créée (voyage, Soirée), la corbeille « Supprimer la playlist » permet de repartir de zéro.
- Vidéo de secours : `demo/secours.mp4` (non gardée dans le dépôt), enregistrée dimanche matin sur une machine sans agents.
