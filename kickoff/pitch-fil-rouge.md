# Le fil rouge du pitch du track 1 : un voyage

Raconté par Titouan le 28 nov. (début d'après-midi), à partir du tableau blanc de l'équipe. C'est l'histoire que la démo raconte, dans l'ordre. Les étapes techniques et les lots sont dans `demo/SCRIPT.md` et `docs/plan-track1.md` ; ce fichier dit **pourquoi** et **comment on le raconte**.

## L'idée

On ne présente pas une liste de fonctions. On raconte **un voyage**, du début à la fin, et chaque fonction arrive parce que l'histoire en a besoin. Le voyage couvre trois usages : **seul**, **en groupe**, et la **découverte d'artistes peu connus (underground)**. Tout se passe sur **la galaxie d'artistes** (pas de carte du monde) : les chemins qu'on y trace sont le fil visuel de toute la démo.

Personnage : moi, le présentateur. Il y a un mois, je partais rejoindre mes potes au Brésil (Paris → São Paulo). Le trajet de la démo est scripté ; Paris → Brésil est l'exemple, le produit marche pour n'importe quel voyage.

## Les étapes

### 1. « C'est quoi ce son déjà ? » (le fredonnement)
- **L'ouverture se joue pendant l'installation** (précision de Nicolas, 28 nov.). Le jury croit qu'on n'a pas encore commencé : l'un de nous finit de brancher les PC et lâche « Ah, on est presque prêts… mais j'ai une musique qui me reste dans la tête. » Il appuie sur un bouton de l'app et dit **« Deezer, c'est quoi cette musique déjà ? »**, puis il **fredonne**. Deezer retrouve le son, et la présentation démarre vraiment à ce moment-là.
- Conséquences pour les lots : un seul bouton bien visible déjà affiché à l'écran au moment de l'installation (pas de menu à ouvrir), la phrase « Deezer, c'est quoi cette musique déjà ? » est dite avant l'air et ne doit pas gêner la reconnaissance (la transcription Gradium la reconnaît comme la demande, l'air qui suit part vers la recherche par fredonnement), et une réponse rapide : le silence pendant l'installation tue l'effet.
- L'agent trouve **du premier coup** : **« Menina de Vermelho » de MC Menor JP** (Deezer 3045191821). Effet waouh. C'est le son de la fin du voyage : celui qui m'attend à l'arrivée, au Brésil.
- La voix (Gradium) restitue à l'oral ce qu'elle a trouvé ; je choisis, et on passe à la suite.
- **Si l'agent ne trouve pas** : la petite voix dit « je ne trouve pas, aide-moi », et là je ne fredonne plus, je **parle** : « non, c'était plutôt un funk… », « c'était plus jazz ». Un modèle de langage comprend la précision et resserre la recherche avec les métadonnées Deezer, jusqu'à deviner le bon son. Ça nous distingue de SongCatcher (qui existe déjà chez Deezer) : c'est un **échange avec un agent**, pas un bouton qui écoute.
- Pas d'impression « un micro m'écoute » façon Shazam : l'air fredonné se dessine comme un fil mélodique sur la galaxie, et l'agent commente.
- Le son trouvé apparaît comme une étoile sur la galaxie.

### 2. La playlist du voyage
- « Je pars de Paris et je rejoins mes potes à São Paulo. Fais-moi une playlist pour le voyage. » Elle démarre à Paris, passe par d'autres univers (par exemple la **drill UK**) et finit en **samba / funk brésilien**, sur le son de l'étape 1.
- La playlist se dessine comme un **trajet animé sur la galaxie** : les morceaux s'enchaînent dans l'ordre du voyage (le français au début, le brésilien à la fin).
- C'est la fonction phare : aucun service ne fait une playlist qui suit un trajet sur une carte musicale.

### 3. « C'est qui ? » (la découverte underground)
- En composant la playlist, l'agent a glissé des **artistes peu connus**, et **uniquement des humains** (aucun son généré par IA), en phase avec la ligne de Deezer sur la musique IA.
- Pendant l'écoute, un son me plaît et je ne le connais pas : j'appuie sur « c'est qui ? ». La musique baisse un peu, la **voix Gradium** présente l'artiste comme si elle lisait sa fiche (qui c'est, d'où il vient, pourquoi il est là), puis la musique reprend.
- But : mettre en avant des artistes encore peu référencés.

### 4. La soirée entre potes (le mix)
- J'ai rejoint mes potes. Le soir, on fait la fête, et on se rend compte qu'on a tous des goûts différents : la playlist ne plaît pas à tout le monde.
- Chacun met un son qu'il aime (un thème, un genre, un artiste : l'un écoute du jazz, l'autre du rap…). L'agent crée **une playlist commune** avec des **transitions douces qui traversent les genres** : on passe d'un genre à l'autre, et au final on fait le pont entre les goûts de chacun. Les chemins se voient sur la galaxie.
- Deezer a déjà Shaker (fusion de goûts) : on ne le présente pas comme une invention, on montre les ponts et les transitions sur la carte.
- Pendant la démo, les potes sont **simulés** ; le jury n'agit pas, l'équipe mène tout.

### 5. Le jeu (si le temps le permet, sinon en finale)
- Chaque joueur ajoute un son, et les autres doivent deviner **dans quel cadre il l'a découvert**, ou où il l'écoute le plus. Un quiz interactif, sur les souvenirs plutôt que sur les statistiques d'écoute.
- Joueurs simulés pendant la démo.

### 6. Le partage et le clin d'œil au récap de l'année
- Tout ça se partage sur Instagram en story : **ma carte perso**, mon profil musical vu à travers la galaxie et les chemins de mon voyage.
- Le clin d'œil : « C'est bientôt le 31 décembre, il va y avoir le récap de l'année. » On ne construit pas le récap : on montre que notre carte, avec les chemins des sons qu'on a beaucoup écoutés à travers les genres, se greffe au récap de l'année. Ça montre qu'on connaît la culture Deezer.

## Les pièges à éviter (tableau blanc)
- **Tomber dans l'overvisuel** : une seule chose à regarder par écran.
- **Oublier l'instant musique** : un son joue à chaque étape.
- **Le partage sur les réseaux** : tout ce qui se partage tient en story.
- **Le kit de marque Deezer** : couleurs, polices et formes de `brand/kit/` uniquement (et `brand/refero/RESUME.md`).

## Les fonctions, rappel
Fredonnement (hum) · galaxie et chemins · collaboratif (musique + musique) · jeu · partage Instagram fluide (story) · fonctions autour de Gradium · un modèle de langage derrière l'agent.

## Durée
Entre 4 et 6 minutes, mené par l'équipe (premier passage : 4 min + 2 min de questions ; finale : 6 + 3). Les temps du tableau blanc sont indicatifs ; l'équipe s'adapte.
