# Idées, angle « Transfert » : une mécanique d'un autre domaine posée sur une douleur de la fiche terrain

### Idée 1
- **En une phrase** : L'auditeur écoute cinq titres sans nom ni pochette, dit à voix haute ce qu'il en pense, puis le système révèle qui chantait et à quelle distance de ses favoris se trouve chaque artiste.
- **Mécanique d'origine** : Dégustation à l'aveugle. Cacher l'étiquette retire le prix, la région et la réputation du jugement ; le dégustateur compare ensuite son verdict à l'étiquette et recalibre son palais.
- **Mécanique centrale** : Le système choisit des titres proches des favoris par le son (embedding audio) mais éloignés par les cercles d'écoute (embedding collaboratif) : même goût, autre monde. Après la révélation, il décale la suite à partir de ce que l'auditeur a aimé sans connaître le nom.
- **Fondée sur** : Enjeu 3 (le signal est mal compris, un nom connu écrase le reste) et le chiffre de 23 % des sondés qui découvrent par les recommandations.
- **Outils Deezer utilisés** : SDK (jouer le titre complet sans afficher ses métadonnées) ; dataset (les deux embeddings pour choisir) ; GraphQL (favoris, popularité pour viser des titres peu connus, biographie de l'artiste pour la révélation) ; Gradium (écouter « j'adore », « bof », « suivant »).
- **Le moment où le jury agit** : Il écoute sans rien voir et réagit à la voix. À la révélation, l'écran affiche le nom, l'artiste et sa distance aux favoris côté cercles d'écoute, et le bloc suivant change aussitôt.
- **Le risque principal** : « Même son, autre cercle » peut donner des titres incohérents ; les identifiants du dataset et ceux de l'API doivent correspondre ; le jury doit pouvoir juger en 40 secondes par titre.

### Idée 2
- **En une phrase** : L'auditeur choisit un point d'arrivée, par exemple finir sur un titre lent, la file devient un trajet, et chaque titre sauté est un détour après lequel le reste du trajet est recalculé.
- **Mécanique d'origine** : GPS qui recalcule. Il ne reproche jamais le détour : il repart de l'endroit où l'on est vers la même destination, et le conducteur garde la main sans refaire son plan.
- **Mécanique centrale** : Le système trace un chemin dans l'espace des embeddings, du titre en cours à la destination, avec des pas bornés et le BPM comme vitesse. À chaque saut, ajout ou « plus calme », il recalcule la suite et réécrit la file en direct.
- **Fondée sur** : Enjeu 3 (un skip veut parfois dire « pas maintenant ») et enjeu 4 (l'humeur se règle à la main parmi 6, rien ne suit le moment).
- **Outils Deezer utilisés** : SDK (file d'attente modifiable en direct) ; GraphQL (BPM, titres proches et recommandés comme arêtes du graphe) ; dataset (embeddings pour les distances) ; modèle de suite de playlist (score de chaque pas) ; Gradium (« pas par là », « on arrive ? »).
- **Le moment où le jury agit** : Il pose la destination sur un titre, saute deux titres ou dit « pas par là ». La route se redessine sur l'écran et les titres suivants de la file changent en quelques secondes.
- **Le risque principal** : Une destination très éloignée ne donne pas de chemin plausible en 6 à 8 titres ; les recalculs peuvent osciller ; la latence d'écriture de la file reste à mesurer.

### Idée 3
- **En une phrase** : L'auditeur note chaque titre à voix haute avec quatre réponses (« pas maintenant », « pas du tout », « bien », « encore ») et la zone musicale concernée revient plus tard, plus tôt ou plus jamais.
- **Mécanique d'origine** : Mémoire espacée des applis de révision. Une fiche réapparaît juste avant l'oubli ; son intervalle s'allonge après une réussite et retombe après un échec, et un échec isolé ne supprime pas la fiche.
- **Mécanique centrale** : Le catalogue est découpé en zones de titres voisins dans les embeddings. Chaque zone porte une confiance et un prochain retour compté en titres (pour que la démo le montre) ; une réponse règle l'intervalle, et le modèle choisit dans la zone due un titre différent de celui refusé.
- **Fondée sur** : Enjeu 3 (« ça doit faire 100 fois que je clique », un skip mal lu) et enjeu 2 (une soirée de musique d'enfants ne crée qu'une carte fragile, qui s'éteint faute de retour confirmé).
- **Outils Deezer utilisés** : Dataset (embeddings pour les zones) ; GraphQL (favoris pour les premières cartes, titres proches pour varier dans la zone) ; modèle de suite (placer le titre qui rouvre la zone) ; SDK (file) ; Gradium (les quatre réponses).
- **Le moment où le jury agit** : Il dit « pas maintenant » à un titre de jazz, et une bande sous le lecteur montre la zone jazz reprogrammée dans 12 titres ; il dit « pas du tout » à une autre zone et la voit sortir.
- **Le risque principal** : Compter en titres et non en jours laisse croire à un effet de long terme qu'on ne démontre pas ; une réponse vocale mal reconnue (prévoir quatre boutons) ; des zones trop larges qui mélangent des univers.

### Idée 4
- **En une phrase** : Le système enchaîne sans rien demander quand la suite d'un titre est presque imposée, et s'arrête à une fourche pour montrer deux ou trois branches quand plusieurs suites se valent.
- **Mécanique d'origine** : Échecs. Dans une position forcée il n'y a qu'une réponse, on la joue vite ; dans une position ouverte on choisit ; le livre d'ouvertures sait où l'arbre se ramifie, et l'analyse après partie ne s'arrête que sur les moments critiques.
- **Mécanique centrale** : Le modèle de suite de playlist donne une distribution sur les titres suivants ; sa dispersion tranche entre coup forcé (joué direct) et position ouverte (fourche avec trois branches, dont une éloignée). Le choix de l'auditeur oriente les fourches suivantes.
- **Fondée sur** : Enjeu 1 (mêmes titres, même ordre) et question d'expert n° 8 (comment un skip est interprété) : le système ne dérange que là où il ne sait pas.
- **Outils Deezer utilisés** : Modèle de suite de playlist du track 2 (sa dispersion est le signal) ; dataset (entraînement, repli par embeddings) ; GraphQL (titres recommandés si le modèle n'est pas prêt) ; SDK (jouer une branche, file) ; Gradium (« la deuxième »).
- **Le moment où le jury agit** : À une fourche, il choisit une branche au doigt ou à la voix, l'enchaînement part, puis il voit plusieurs coups forcés passer sans aucune question.
- **Le risque principal** : Le modèle du track 2 n'existera que tard dans les 20 h ; sans repli sur la distance entre voisins, il n'y a rien à montrer ; une dispersion mal calibrée donne une fourche à chaque titre ou jamais.

### Idée 5
- **En une phrase** : Les cinq prochains titres s'affichent comme une prévision, sûrs au début puis de plus en plus ouverts en cône, et chaque réaction de l'auditeur resserre ou élargit le cône.
- **Mécanique d'origine** : Météo et ses prévisions avec incertitude. Une prévision donne une fourchette qui s'élargit avec l'échéance et se corrige à chaque relevé ; elle sépare le temps d'aujourd'hui du climat.
- **Mécanique centrale** : Le système tient un climat (les favoris, lent) et une météo (les dernières minutes, rapide), et mesure l'incertitude par la dispersion des voisins en un point. L'écart d'exploration grandit le long de la file : titre 1 sûr, titre 5 pari ; un épisode atypique décroît vers le climat au lieu de le déplacer.
- **Fondée sur** : Enjeu 1 (la boucle, 23 % découvrent par recommandation) et enjeu 2 (une écoute parasite dérègle le profil pendant des mois).
- **Outils Deezer utilisés** : GraphQL (favoris pour le climat, titres proches, popularité) ; dataset (dispersion dans les embeddings) ; SDK (réécrire la file) ; Gradium (« surprends-moi dans trois titres »).
- **Le moment où le jury agit** : Il lance un titre qui n'a rien à voir (musique d'enfants) puis demande une surprise ; le cône se déplace, la file se réécrit et le titre 4 et le titre 5 changent à l'écran.
- **Le risque principal** : L'incertitude est une mesure maison, difficile à justifier devant des gens de machine learning ; le cône peut ressembler à un graphique de tableau de bord ; l'effet peut passer pour un simple curseur d'audace.

### Idée 6
- **En une phrase** : La file est une population de huit titres qui vit : ceux écoutés jusqu'au bout donnent un titre né de leur croisement, ceux que l'auditeur saute disparaissent, et un titre éloigné est introduit de temps en temps.
- **Mécanique d'origine** : Sélection naturelle. La variation, le tri par survie et l'hérédité font évoluer une population sans plan central ; la mutation évite l'impasse et plusieurs niches survivent côte à côte.
- **Mécanique centrale** : Chaque titre à venir porte une valeur d'adaptation (écouté en entier, sauté, réécouté) pondérée par le modèle de suite. Les survivants se croisent (point médian de deux titres dans l'embedding, puis le titre inconnu le plus proche), une mutation tire un titre loin des survivants, et une niche menacée garde un représentant.
- **Fondée sur** : Enjeu 1 (« même ordre, mêmes chansons ») et enjeu 3 (un engouement de deux jours écrase le reste : la niche protégée l'empêche).
- **Outils Deezer utilisés** : Dataset (croisement et mutation dans les embeddings) ; modèle de suite (valeur de départ de chaque titre) ; GraphQL (voisins comme candidats) ; SDK (file en direct, événements de fin de titre et de saut) ; Gradium (« supprime celui-là »).
- **Le moment où le jury agit** : Il saute trois titres de la même couleur ; la population se réorganise, et un titre né de deux titres qu'il a aimés arrive en tête avec ses deux parents indiqués.
- **Le risque principal** : Les croisements peuvent donner des titres incohérents ; la détection du saut dans le SDK est à vérifier tôt ; la visualisation de la population doit rester lisible en quatre minutes.

### Idée 7
- **En une phrase** : Deux personnes face à face reçoivent chacune une offre d'échange (« tu écoutes ce titre de son monde, il écoute celui-ci du tien »), chacune accepte ou refuse après vingt secondes, et le système apprend le taux de change de chacune.
- **Mécanique d'origine** : Troc. L'échange a lieu parce que les deux valorisent différemment ce qu'ils possèdent ; on procède par offre et contre-offre jusqu'à l'accord, sans prix fixé d'avance.
- **Mécanique centrale** : Pour chaque personne, le système cherche chez l'autre des titres hors de son cercle d'écoute mais proches par le son de ses favoris (prix bas, valeur haute) et propose l'offre croisée. Un refus ramène une contre-offre plus proche ; un accord rend la suivante un peu plus lointaine.
- **Fondée sur** : Enjeu 5 (les outils de soirée règlent le tour de parole, pas le goût commun) et question d'expert n° 9 (qui décide quand les goûts ne se recoupent pas).
- **Outils Deezer utilisés** : GraphQL (favoris du compte connecté) ; dataset (embeddings audio et collaboratif pour l'offre) ; SDK (jouer vingt secondes de chaque titre en alternance) ; Gradium (« j'accepte », « je refuse », « plus loin »).
- **Le moment où le jury agit** : Un juré cite cinq titres qu'il aime, un autre est le compte connecté ; chacun entend l'offre venue de l'autre, répond à la voix, et la contre-offre arrive aussitôt.
- **Le risque principal** : Un seul compte connecté, donc le second profil est fabriqué à partir de cinq titres cités ; si l'équipe ramène l'échange à une file commune, l'idée tombe dans Blend et Shaker, que la carte de rejet exclut.
