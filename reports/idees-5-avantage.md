# Idées, angle « l'avantage propre à l'équipe »

Chaque idée retire le modèle de suite de playlist : sans lui, elle ne tient plus. Le score officiel du modèle (classement du track 2) peut s'afficher à l'écran à côté de la démo.

### Idée 1
- **En une phrase** : L'auditeur reçoit le début d'une vraie playlist, choisit lui-même les trois titres suivants, puis entend ce que le modèle aurait mis et ce que le créateur de la playlist a mis, sans savoir lequel est lequel.
- **Mécanique centrale** : Le système tire une playlist d'entraînement, cache la suite, joue le début en entier et compare trois suites : celle de l'auditeur, celle du modèle, la vraie. Chaque choix de l'auditeur déplace le profil que le modèle utilise pour la manche suivante, donc les propositions se rapprochent de son goût en trois manches.
- **Fondée sur** : La plainte « mêmes titres, même ordre » (enjeu 1) et le fait que le score de référence est de 0,036 : le jury voit une distance chiffrée entre goût humain et modèle.
- **Avantage de l'équipe utilisé** : Le modèle du track 2 et son classement (avantage 1), plus l'habitude des jeux jouables dans le navigateur (avantage 4). Une équipe sans modèle mesuré n'a rien à opposer au jury.
- **Outils Deezer utilisés** : Lecteur web pour jouer les titres complets, file d'attente modifiée à chaque manche, API du catalogue pour les titres et leur popularité, dataset pour les playlists.
- **Le moment où le jury agit** : Il choisit un titre parmi six dans la file ; la suite se joue aussitôt et l'écran affiche si le modèle avait proposé le même titre.
- **Le risque principal** : Les playlists du dataset sont des identifiants sans titres lisibles pour tous ; il faut vérifier que chaque titre tiré existe dans le catalogue jouable.

### Idée 2
- **En une phrase** : L'auditeur marche dans un espace 3D où chaque titre est un point ; la musique qui joue est celle du point le plus proche, et il peut entourer une zone avec le pointeur pour la déclarer « écoute qui n'est pas la mienne ».
- **Mécanique centrale** : Les embeddings de tous les titres du dataset sont projetés en 3D avant la démo ; la file se remplit avec les voisins de la position de l'auditeur, classés par le modèle de suite. Une zone entourée est retirée du calcul de la file et de ses favoris pour le reste de la session.
- **Fondée sur** : L'écoute parasite (enjeu 2) : enfants, sommeil, une soirée, et trois remèdes successifs chez Spotify qui n'agissent pas sur une zone choisie à la main.
- **Avantage de l'équipe utilisé** : La 3D dans le navigateur (avantage 2) et le pré-calcul de nuit de la projection sur tout le catalogue du dataset (avantage 5). Le jury marche dans la matière de ses propres favoris.
- **Outils Deezer utilisés** : Embeddings collaboratifs pour la position, favoris de l'utilisateur connecté pour allumer ses titres, lecteur et file pour jouer en direct.
- **Le moment où le jury agit** : Il entoure un groupe de points ; les titres disparaissent de la carte, la file en cours est refaite sans eux et le titre suivant change.
- **Le risque principal** : Une projection en 3D déforme les distances ; si les zones ne ressemblent à rien d'écoutable, le geste n'a pas de sens. À tester sur des genres connus dès la première heure.

### Idée 3
- **En une phrase** : Quand l'auditeur passe un titre, le système affiche ce qu'il en conclut (pas maintenant, pas ce titre, pas cet artiste, pas ce genre), et l'auditeur corrige d'un geste avant que la suite change.
- **Mécanique centrale** : Le système lit le moment du saut dans le titre, la distance du titre aux précédents dans l'embedding et la popularité, puis choisit une des quatre lectures et réordonne la file. Si l'auditeur corrige la lecture, la file est refaite avec l'autre règle.
- **Fondée sur** : Le signal mal compris (enjeu 3) : « ça doit faire 100 fois que je clique » sur le « je n'aime pas » ignoré, 96 réponses sur un fil de forum.
- **Avantage de l'équipe utilisé** : Le modèle chiffré (avantage 1) : la règle de lecture se règle sur des playlists où l'on sait ce qui suit réellement un titre. Une autre équipe devrait inventer la règle sans base de test.
- **Outils Deezer utilisés** : Lecteur web (position de lecture au moment du saut, file modifiable), BPM et popularité du catalogue, embeddings pour la distance.
- **Le moment où le jury agit** : Il passe un titre au bout de huit secondes ; l'écran dit « pas maintenant » et la file garde l'artiste, il le corrige en « pas cet artiste » et la file change aussitôt.
- **Le risque principal** : Les règles viennent d'hypothèses, pas de données de sauts réels (non fournies) ; la démo reste un cas construit, à dire franchement.

### Idée 4
- **En une phrase** : Plusieurs personnes dans la salle tiennent chacune un curseur sur leur téléphone ; le titre suivant est choisi pour que la personne la plus mal servie jusque-là soit servie, et l'écran montre qui a le plus attendu.
- **Mécanique centrale** : Chaque téléphone envoie en continu un niveau de gêne ; le système garde pour chaque personne un compte de ce qu'elle a subi, puis cherche dans l'embedding le titre qui aide le plus mal servi sans tomber trop bas pour les autres. Le modèle de suite sert à garder des enchaînements plausibles.
- **Fondée sur** : L'écoute à plusieurs (enjeu 5) : 100 millions d'heures par mois de file partagée, mais les outils tiers règlent le tour de parole, pas le goût commun, et la question « qui décide quand les goûts ne se recoupent pas ? ».
- **Avantage de l'équipe utilisé** : L'habitude du jeu jouable dans le navigateur et de l'affichage en direct (avantages 2 et 4) ; une visualisation lisible en quatre minutes demande ce savoir-faire.
- **Outils Deezer utilisés** : Lecteur et file modifiable en direct, titres proches et recommandés de l'API, favoris de l'utilisateur connecté.
- **Le moment où le jury agit** : Chaque juré monte son curseur sur son téléphone ; la file se réécrit en moins de deux secondes et l'écran désigne le prochain bénéficiaire.
- **Le risque principal** : Un réseau de salle qui lâche. Prévoir un mode avec quatre profils simulés et un lien de téléphone en secours.

### Idée 5
- **En une phrase** : L'auditeur dépose une vidéo verticale de quinze secondes ; le système choisit, parmi ce qu'il aime déjà, le titre dont le tempo et le moment fort tombent sur les coupes de sa vidéo, et la lit avec le titre complet.
- **Mécanique centrale** : Le système détecte les coupes de la vidéo, calcule leur rythme, puis cherche dans les favoris et leurs voisins les titres dont le BPM s'accorde, et choisit le passage du titre où le mouvement tombe sur la coupe. Le modèle de suite classe les titres candidats selon la cohérence avec les favoris, pour ne pas proposer un titre étranger à son goût.
- **Fondée sur** : La demande de « partage » qui a le mieux marché (bilan d'écoute, nom drôle de daylist) : 500 millions de partages, mais jamais avec la vidéo de l'auditeur comme point de départ.
- **Avantage de l'équipe utilisé** : La création de contenu court et le montage (avantages 2 et 3). Une autre équipe ne sait pas ce qu'un bon accord son et image demande à l'œil.
- **Outils Deezer utilisés** : BPM des titres de l'API, favoris pour limiter le choix, lecteur pour le titre complet et la position de départ.
- **Le moment où le jury agit** : Il dépose une vidéo de téléphone ; la musique démarre au bon endroit et la vidéo défile accordée, avec trois autres titres proposés à côté.
- **Le risque principal** : Le droit de diffuser la vidéo avec le titre en dehors du lecteur : la démo reste dans la page, sans export.

### Idée 6
- **En une phrase** : Chaque titre de la file porte la raison de sa présence (les titres qu'il côtoie dans de vraies playlists), et l'auditeur retire une raison, à la voix ou au clic, pour ne plus recevoir de titres venus de cette raison.
- **Mécanique centrale** : Pour chaque titre, le système garde les trois voisins collaboratifs les plus forts et leur nombre de playlists communes, puis les écrit en une ligne ; retirer une raison supprime ce voisin du calcul. Les lignes sont préparées sur tout le catalogue du dataset pendant la nuit.
- **Fondée sur** : Le trou chez Deezer (aucune explication du pourquoi) et le signal mal compris (enjeu 3) ; un « je n'aime pas » sans cause est ignoré, donc l'auditeur ne peut pas corriger la cause.
- **Avantage de l'équipe utilisé** : Le pré-calcul massif par agents en parallèle (avantage 5) et le modèle chiffré (avantage 1). Écrire des raisons justes pour des milliers de titres, c'est du travail de nuit, pas d'une démo.
- **Outils Deezer utilisés** : Titres proches et recommandés de l'API pour les raisons, voix Gradium pour dire « enlève cette raison », lecteur et file pour appliquer le changement.
- **Le moment où le jury agit** : Il dit « plus de titres à cause de celui-là » ; la raison disparaît à l'écran et les trois titres suivants changent.
- **Le risque principal** : Une raison fausse ou vexante ; chaque ligne doit être contrôlée sur un échantillon avant la démo, et la voix peut ne pas comprendre un nom d'artiste.

### Idée 7
- **En une phrase** : L'auditeur dit un artiste qu'il ne connaît pas ; le système construit un chemin de huit titres depuis ce qui joue, chaque pas assez proche du précédent pour être écouté sans choc, et arrive à cet artiste.
- **Mécanique centrale** : Le système cherche dans les embeddings un chemin entre le titre en cours et l'artiste visé, en gardant un pas court à chaque étape et un tempo proche, puis charge la file d'un coup. Le modèle de suite sert à choisir, entre deux chemins possibles, celui où chaque pas est le plus probable dans une vraie playlist.
- **Fondée sur** : La boucle (enjeu 1) et le chiffre de 23 % de sondés qui découvrent par les recommandations de leur service : la découverte demande un chemin qu'on peut suivre.
- **Avantage de l'équipe utilisé** : Le modèle chiffré (avantage 1) et le goût du jeu jouable (avantage 4) : le chemin se montre comme un parcours à étapes, avec un niveau de difficulté.
- **Outils Deezer utilisés** : Biographie et artistes proches de l'API pour relier les mondes, BPM pour garder les transitions fluides, voix Gradium pour nommer l'artiste, lecteur et file pour jouer le chemin.
- **Le moment où le jury agit** : Il nomme à la voix un artiste de son choix ; huit titres apparaissent, le premier démarre, et chaque étape se règle avec un curseur de distance.
- **Le risque principal** : Un artiste hors du dataset ou isolé dans le graphe ; il faut un message clair et un artiste de secours déjà testé.
