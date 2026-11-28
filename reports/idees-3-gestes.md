# Idées, angle « le geste des communautés »

Sept gestes manuels, sept idées. Geste non retenu : « 10 titres chacun puis la radio continue », parce qu'il mène à une playlist de groupe, déjà couverte par d'autres services. Pour chaque geste, la première idée venue a été écartée (bascule automatique en session privée, exclusion simple d'un titre, radio à partir d'un titre, questionnaire d'artistes au départ, baisse du poids du récent, rappel de titres anciens, radio à partir d'une playlist).

### Idée 1
- **En une phrase** : Un enfant ou un invité lance trois titres très éloignés de mes goûts sur mon lecteur ; la file bascule seule dans un fil « invité » qui continue dans leur direction sans toucher à mon profil, puis revient à mes goûts dès que je relance un de mes titres.
- **Mécanique centrale** : Le système compare les embeddings des trois derniers titres joués à ceux des favoris de l'utilisateur ; au-delà d'un seuil, il ouvre un fil invité, remplit la file avec les titres proches du dernier titre joué et n'écrit rien dans l'état « mes goûts ». Quand un titre proche des favoris est relancé, le fil invité se ferme et la file reprend les goûts de l'utilisateur.
- **Fondée sur** : La session privée lancée avant les enfants ou le sommeil (« I always start a private session », Hacker News 25519067, rapport §3), le rap d'une fête encore présent un an après (Spotify Community 2021) et la plainte sur l'enfant qui « ruine » le compte (rapport §1, point 3).
- **Outils Deezer utilisés** : Favoris de l'utilisateur connecté (API GraphQL) pour fixer le centre de ses goûts ; embeddings collaboratif et audio du dataset pour mesurer l'écart et remplir le fil invité ; file modifiable en direct du lecteur web pour remplacer la file.
- **Le moment où le jury agit** : Il lance trois titres de son choix hors de ses goûts (une comptine, du métal) sur le lecteur ; au troisième, un bandeau « invité » apparaît et la file est remplacée par des titres dans cette direction ; il relance un de ses favoris et la file d'origine revient.
- **Le risque principal** : Un jury aux goûts très larges peut déclencher le fil invité à tort ou jamais ; on règle le seuil sur le compte de test de l'équipe et on garde un bouton de bascule manuelle en secours.

### Idée 2
- **En une phrase** : Sur un titre que je ne veux plus entendre, je choisis « pas ce son » ou « pas ce public » et la file retire aussitôt tous les titres du même son, ou tous ceux que les mêmes auditeurs écoutent, mais pas les autres.
- **Mécanique centrale** : « Pas ce son » retire de la file et des candidats suivants les titres proches du titre refusé dans l'embedding audio ; « pas ce public » fait la même chose dans l'embedding collaboratif. Les titres retirés restent visibles, grisés, avec la raison.
- **Fondée sur** : La playlist de ce qu'on déteste, dont on exclut chaque titre à la main selon le conseil officiel de Deezer, et le « ça doit faire 100 fois que je clique sur ne pas me recommander cet artiste » (Deezer 2020, rapport §1 point 4 et §3).
- **Outils Deezer utilisés** : Les deux embeddings du dataset, qui permettent de séparer le son du public ; file modifiable en direct du lecteur web ; titres recommandés de l'API GraphQL comme réserve de candidats ; voix Gradium pour dire « pas ce son » à voix haute.
- **Le moment où le jury agit** : Il appuie sur « pas ce son » sur un titre en cours : une partie de la file se grise et disparaît ; il refait la même chose sur un autre titre avec « pas ce public » et voit une autre partie partir, ce qui montre que le système distingue les deux refus.
- **Le risque principal** : L'embedding audio peut ne pas correspondre à ce que l'oreille appelle le son ; il faut tester une vingtaine de titres à l'avance et vérifier que les identifiants du dataset se jouent bien dans le lecteur.

### Idée 3
- **En une phrase** : Quand je saute un de mes favoris qui revient trop tôt, le lecteur espace son retour, espace aussi celui des titres qui lui ressemblent, et ressort chaque titre à un rythme qui s'ajuste seul, comme les listes « à écouter de temps en temps » que je tenais à la main.
- **Mécanique centrale** : Chaque favori a un intervalle de retour ; une écoute complète le raccourcit, un saut l'allonge. La variation est appliquée aussi aux 20 titres les plus proches dans l'embedding, pondérée par la distance, de sorte que des titres jamais sautés héritent de l'intervalle.
- **Fondée sur** : Les playlists « À écouter occasionnellement » et « Jeter un coup d'œil » tenues à la main faute de fréquence réglable (Deezer, idée 49580, rapport §3) et la plainte « les titres reviennent très vite » (fil « Regression flow », 2026).
- **Outils Deezer utilisés** : Favoris de l'utilisateur (API GraphQL) comme stock de titres ; embedding collaboratif du dataset pour propager un saut aux voisins ; file modifiable en direct du lecteur pour réinsérer les titres à l'échéance.
- **Le moment où le jury agit** : Il saute un titre qui vient de revenir ; l'écran montre sa prochaine date de retour qui recule, puis celle de trois titres voisins qu'il n'a jamais touchés, qui reculent aussi.
- **Le risque principal** : La démo de quatre minutes impose une horloge accélérée (une minute pour un jour), qui peut sembler truquée ; il faut l'afficher comme telle, et garder le propagateur aux voisins comme seule chose montrée, car c'est lui qui demande le modèle.

### Idée 4
- **En une phrase** : Je repars de zéro : le lecteur joue deux extraits de huit secondes l'un après l'autre, je touche celui que je préfère, et après six duels il lance une file qui me ressemble sans que j'aie nommé un seul artiste.
- **Mécanique centrale** : À chaque duel, le système choisit deux titres éloignés l'un de l'autre dans l'embedding audio, à l'intérieur de la zone encore possible ; le choix réduit la zone. Après six duels, la file est remplie avec les titres proches du centre de la zone, en écartant les plus populaires.
- **Fondée sur** : Le compte neuf pour repartir de zéro (conseil donné à WIRED.jp, rapport §3) et la complainte du travail de « dressage » (Deezer demande 15 artistes favoris avant que Flow s'affiche, rapport §1 point 9).
- **Outils Deezer utilisés** : Embeddings audio et collaboratif du dataset pour choisir les paires et remplir la file ; popularité et BPM de l'API GraphQL pour écarter les tubes et lisser la file ; lecteur web pour jouer les extraits à partir d'un point choisi dans le titre.
- **Le moment où le jury agit** : Il fait les six duels en moins d'une minute en touchant l'écran, entend une file naître, puis recommence avec d'autres choix et obtient une file différente.
- **Le risque principal** : Un jury aux goûts larges peut obtenir une file vague ; les extraits pris au début d'un titre ne le représentent pas, il faut démarrer chaque extrait vers 40 % de la durée. Idée la moins surprenante des sept.

### Idée 5
- **En une phrase** : Après une longue série dans un seul genre, je dis « ça suffit » et la file ramène mes autres goûts en une dizaine de titres, sans à-coup, au lieu que je laisse tourner autre chose toute la nuit pour rééquilibrer.
- **Mécanique centrale** : Le système regroupe les favoris en zones de titres proches et mesure la part de chaque zone dans la session en cours. Après « ça suffit », il choisit chaque titre suivant dans la zone la plus en retard, à une distance et un écart de tempo limités par rapport au titre précédent.
- **Fondée sur** : Le rap laissé toute la nuit pour rééquilibrer l'algorithme (gijs.substack.com, rapport §1 point 5 et §3) et l'engouement de deux jours qui écrase le reste (V2EX, 55 réponses).
- **Outils Deezer utilisés** : Favoris de l'utilisateur et BPM (API GraphQL) ; embeddings du dataset pour former les zones et mesurer les écarts ; file modifiable en direct du lecteur ; voix Gradium pour dire « ça suffit ».
- **Le moment où le jury agit** : Il laisse jouer cinq titres du même genre, dit « ça suffit », et voit les parts de chaque zone se rééquilibrer pendant que la file passe de zone en zone sans rupture de tempo.
- **Le risque principal** : Si les favoris du compte de test sont peu variés ou si les zones se recoupent, le rééquilibrage ne s'entend pas ; il faut tester sur un compte aux goûts nets et ne pas dessiner une carte qui ne reflète pas les vraies distances.

### Idée 6
- **En une phrase** : Je donne un titre que j'aime et le lecteur propose cinq titres qui ont le même son mais que les auditeurs ne mettent jamais dans les mêmes playlists, et cinq autres que les auditeurs réunissent mais qui sonnent autrement ; je choisis laquelle des deux files continue.
- **Mécanique centrale** : Le système cherche les voisins du titre dans l'embedding audio qui sont loin dans l'embedding collaboratif, puis l'inverse, et retire ceux que l'API de titres proches ou recommandés renvoie déjà. Les résultats sont classés par faible popularité.
- **Fondée sur** : Demander « si tu aimes X » à des inconnus (r/ifyoulikeblank, environ 944 000 abonnés, plus de 23 000 posts en 2022, rapport §3) et la découverte qui ramène aux tubes (WIRED.jp, rapport §1 point 6).
- **Outils Deezer utilisés** : Les deux embeddings du dataset, dont l'écart fait la réponse ; titres proches, recommandés et popularité de l'API GraphQL pour écarter l'évident ; artistes proches pour nommer le lien ; lecteur web pour jouer les titres complets ; voix Gradium pour dire le titre de départ.
- **Le moment où le jury agit** : Il dit ou tape un titre de son choix ; deux colonnes de cinq titres apparaissent, il joue un titre de chaque colonne et entend la différence, puis choisit la colonne qui alimente la file.
- **Le risque principal** : Des voisins audio sans lien perçu peuvent donner des propositions absurdes ; il faut vérifier à la main vingt titres de départ, fixer un seuil, et prévoir un message clair si le titre du jury est absent du dataset.

### Idée 7
- **En une phrase** : Je lance deux ou trois titres, le lecteur retrouve une vraie playlist d'un autre auditeur qui les contient dans cet ordre, affiche son titre et joue la suite dans l'ordre de cette personne ; si je saute deux fois, il passe à une autre playlist.
- **Mécanique centrale** : Le modèle de suite de playlist classe les playlists du dataset par proximité avec les derniers titres joués et leur ordre. La meilleure fournit la file dans son ordre d'origine ; deux sauts de suite font passer à la suivante du classement.
- **Fondée sur** : Suivre les listes d'autres personnes plutôt que ses propres recommandations (androidauthority, rapport §3) et la plainte « même ordre, mêmes chansons » (Deezer 2020, rapport §1 point 1), qui vise l'ordre fixe d'un algorithme, non celui d'un humain.
- **Outils Deezer utilisés** : Dataset de playlists (titres, ordre, titre de la playlist) ; modèle de suite de playlist du track 2 comme moteur de classement ; file modifiable en direct du lecteur ; playlists et favoris de l'API GraphQL pour retrouver les titres jouables.
- **Le moment où le jury agit** : Il lance trois titres ; le nom d'une playlist apparaît avec sa liste, la position actuelle surlignée ; il saute deux fois et une autre playlist prend le relais, avec un autre ordre.
- **Le risque principal** : Des titres du dataset peuvent manquer au catalogue du lecteur, et les titres de playlists peuvent être anonymisés ou personnels ; il faut mesurer la part de titres jouables et n'afficher que ce que le règlement du dataset autorise.
