# Script de démo du track 1 (entre 4 et 6 minutes, mené par l'équipe)

Le critère unique : chaque ticket sert une étape numérotée ci-dessous. Une tâche qui n'en sert aucune est coupée.
Pour un jury qui n'a pas suivi le projet. Le projet tourne en direct, dans la réplique de la web app Deezer, une seule histoire du premier son au récap. Le jury n'agit pas : l'équipe mène tout. Détail et coutures : `docs/plan-track1.md`.
Fil de Nicolas du 29 nov. à 9 h 05, joué dans la **version de démo** (`/socIe/`) : ce qui est vrai, ce qui est préparé, par quel lot et dans quel état, tout est dans `demo/PITCH.md`. Les temps sont indicatifs (version 4 min) ; l'équipe ajuste.
À chaque fusion dans `main`, `demo/parcours.json` est joué en entier dans un vrai navigateur (`node tools/capture.mjs`, agent `testeur-parcours`). Ses étapes 1 à 11 jouent la vraie appli dans l'ancien ordre (le filet) ; les étapes 12 à 14 jouent la version de démo à `/socIe/` (page de démo, fredonnement, fiche).

## Lancement sur le poste du pitch

Le serveur du pitch, depuis `track1/` :

```
DEMO_PITCH=1 npm start                 # http://localhost:3000
```

À côté, dans un second terminal, la vraie appli sans rien de figé (#35, Titouan) :

```
sh track1/scripts/vraie-appli.sh       # depuis la racine du dépôt, http://localhost:3001
```

Les onglets ouverts dans Chrome :
- `http://localhost:3000/socIe/` (un i majuscule à la place du l) : **la démo**, celle du fil ci-dessous ;
- `http://localhost:3000/socle/` : la vraie appli sur le même serveur ; le fredonnement y est réel, le contenu préparé pour les phrases exactes de la démo y reste servi ;
- `http://localhost:3001/socle/` : la vraie appli sans rien de figé, pour les manipulations libres et le public (voyage recalculé, extraits de 30 s).

Micro autorisé pour `localhost:3000` et pour `localhost:3001` (Chrome le demande pour chaque port). Rien à l'écran ne distingue la démo de la vraie appli.
Seul le fredonnement dépend de l'adresse de démo (il rend toujours Menina de Vermelho). La fiche personnalisée, le trajet figé et le mix figé sont servis par le serveur du pitch à `/socIe/` comme à `/socle/`.

## Le fil

| N | Temps | Écran (ce que le jury voit) | Voix (ce qu'on dit) | Lots |
|---|---|---|---|---|
| 1 | 0:00–0:35 | On appuie sur le bouton de l'agent, le rond violet « Parle à Deezer » en bas à droite. La carte d'écoute s'ouvre et on fredonne au vrai micro. La fiche du son trouvé apparaît, « Trouvé en fredonnant » : Menina de Vermelho, MC Menor JP, la confiance en mots, et sous « Ou peut-être » MC Kevin o Chris et LUDMILLA. On clique « Voir sur la galaxie » : l'étoile du son naît sur la galaxie et il joue. Dans la vraie appli, si la fiche dit « Peut-être l'un de ceux-là ? » : cliquer le premier candidat sous « Ou peut-être », il joue, puis on enchaîne pareil. | Pendant l'installation des PC, avant le « vrai » début : « Ah, on est presque prêts… mais j'ai une musique qui me reste dans la tête. » Bouton, puis « Deezer, c'est quoi cette musique déjà ? » et on fredonne. | `fredonnement`, `voix`, `carte`, `socle` |
| 2 | 0:35–1:20 | On redemande à l'agent : « Fais-moi une playlist pour mon voyage à São Paulo. » L'agent annonce « Paris, la drill UK, puis São Paulo ». Le trajet se trace sur la galaxie, étoile après étoile, et l'aperçu de la playlist « Paris → São Paulo » s'affiche à côté (sous la carte sur un écran de 1024 px) : 30 titres, variété française, drill UK puis funk brésilien, Menina de Vermelho en dernier. | Ce qui était un son devient un voyage. L'agent choisit le chemin, une règle fixe ne le ferait pas. | `trajet`, `carte`, `voix`, `socle` |
| 3 | 1:20–1:55 | Dans l'aperçu, on clique la ligne de Luísa Sonza (titre 24, « BRABA ») : son titre joue. On demande à l'agent : « C'est qui ? ». Sa fiche s'ouvre, la musique baisse, la voix Gradium lit le texte préparé : « Luísa Sonza est une chanteuse brésilienne née en 1998. Révélée par ses reprises sur YouTube, elle a sorti les albums Pandora en 2019 et Doce 22 en 2021. Deezer la rapproche de Anitta et de Gloria Groove, que tu retrouves dans ce voyage. Comme tu aimes ces tonalités, elle peut être une belle découverte. » Puis la musique reprend. | « Chaque artiste qu'on vous fait découvrir est un humain vérifié. » | `voix`, `trajet`, `carte` |
| 4 | 1:55–2:55 | Échap ferme la fiche. On clique « Voir la playlist » : la vraie page playlist de Deezer s'ouvre. On clique « Inviter des amis » : la Soirée s'ouvre sur la playlist, Menina de Vermelho déjà posée. On glisse Get Lucky depuis « Récemment écoutés », puis on tape le mot « piano ». La playlist se recompose à chaque fois, et son premier titre a du sens. « Enregistrer la playlist » apparaît après le premier ajout. | Des goûts différents, une seule playlist qui les relie. | `collectif`, `trajet`, `socle` |
| 5 | 2:55–3:30 | On ouvre « Ma galaxie » dans la barre latérale : la carte aux goûts de l'utilisateur. On passe d'un onglet à l'autre, « Tout · Pépites · Mes artistes ». | Les détails techniques, à l'oral : ce qui vient des outils Deezer (le SDK, GraphQL, le dataset), la voix Gradium. | `carte`, `socle` |
| 6 | 3:30–4:00 | On clique « Mon récap 2026 », en haut à droite de la galaxie : la carte devient une planète sur tout l'écran, puis les 30 s du récap se jouent en pleine page avec le son, jusqu'à la carte finale « Ma constellation ». Dessous, « Revoir », « Enregistrer la vidéo » et « Partager en story » (ce dernier ouvre le cadre de téléphone). Échap ou la croix ramènent à la galaxie. | La suite, en une phrase : « à ajouter à ton récap de l'année ». | `story`, `socle` |

Le jeu (« Pourquoi ce son ? ») est hors pitch. Il reste accessible dans l'appli, par sa tuile « Pourquoi ce son ? » dans Blind Test (`#/blind-test`), si le jury pose la question.

## Plan B
- La démo figée casse : on passe sur un onglet de la vraie appli (`localhost:3000/socle/`, ou `localhost:3001/socle/` sans rien de figé) et on joue le même fil, avec le chemin « Peut-être » de l'étape 1 si besoin.
- Wifi invité instable : réponses en cache (fredonnement, trajet, fiche, voix déjà générée), titres déjà chargés. Géré par l'équipe, hors des lots.
- Par défaut, la démo joue des extraits de 30 secondes (le lecteur affiche « Extrait »). Le morceau complet demande « Se connecter à Deezer », le compte Premium et le SDK ; s'ils manquent, on reste sur les extraits et on le dit.
- Entre deux répétitions : sur la page de chaque playlist créée (voyage, Soirée), la corbeille « Supprimer la playlist » permet de repartir de zéro.
- Vidéo de secours : `demo/secours.mp4`, enregistrée dimanche matin sur une machine sans agents.
