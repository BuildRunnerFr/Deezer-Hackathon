# Idées, angle inversion (track 1, hyper-personnalisation)

### Idée 1
- **En une phrase** : L'auditeur écoute sa file habituelle, et de temps en temps un titre volontairement décalé passe : il le laisse jouer ou le saute, et la suite s'élargit seulement dans le sens qu'il a toléré.
- **Mécanique centrale** : Tous les cinq ou six titres, le système insère un titre proche des favoris sur tous les critères sauf un (tempo, popularité, public, son), choisi avec les deux embeddings. Un titre écouté plus de 30 secondes ouvre ce critère, un saut rapide le ferme, et la file suivante s'écarte en conséquence.
- **Fondée sur** : un skip veut parfois dire « pas maintenant » (enjeu 3) ; question d'expert n° 8 : comment un skip est-il interprété ; plainte récurrente « le même ordre, les mêmes chansons ».
- **Outils Deezer utilisés** : SDK (insertion dans la file, durée écoutée, détection du saut) ; GraphQL (BPM, popularité, titres proches) ; embeddings collaboratif et audio (fabriquer un écart sur un seul critère) ; favoris du compte connecté.
- **Le moment où le jury agit** : Il saute ou laisse passer deux titres décalés. L'écran indique aussitôt quels critères sont ouverts ou fermés, et les titres à venir sont remplacés à la vue du jury.
- **Le risque principal** : Un titre qui diffère sur un seul critère est difficile à trouver, sinon le signal est brouillé ; un jury qui saute par curiosité donne un faux signal. Prévoir deux ou trois gestes suffisants et un seuil réglé en répétition.

### Idée 2
- **En une phrase** : L'auditeur désigne un artiste ou une période de ses favoris à oublier, et sa file est refaite sans eux ni les titres qui n'étaient là qu'à cause d'eux.
- **Mécanique centrale** : Le profil est calculé à partir des embeddings des favoris ; le système retire les titres désignés, recalcule le profil, puis écarte de la file les titres dont le score venait surtout des titres oubliés. L'auditeur peut comparer la file avant et après, et rétablir.
- **Fondée sur** : l'écoute parasite (enjeu 2) : musique des enfants ou playlist de sommeil qui dérèglent le profil pendant des mois ; les remèdes de Spotify excluent une écoute, sans prouvé qu'ils retirent ce qu'elle a entraîné [?].
- **Outils Deezer utilisés** : GraphQL (favoris du compte connecté, artistes) ; embeddings (profil, calcul du score avec et sans la part oubliée) ; SDK (file recomposée en direct).
- **Le moment où le jury agit** : Il choisit un artiste dans les favoris affichés et l'oublie d'un geste. Un tiers de la file disparaît à l'écran, la lecture reprend sans ces titres, et un bouton « rétablir » les remet.
- **Le risque principal** : Le compte de démo doit avoir une centaine de favoris variés, sinon la différence ne se voit pas. L'accès aux favoris n'est pas vérifié (guide technique non lu) ; le retrait peut aussi vider la file.

### Idée 3
- **En une phrase** : L'auditeur met un seul titre en boucle, et à chaque tour le titre rejoué est un peu différent, jusqu'à ce qu'il écoute, sans avoir rien sauté, un artiste qu'on ne lui aurait jamais proposé.
- **Mécanique centrale** : Le système choisit comme arrivée un artiste peu populaire, proche du titre de départ par les embeddings et absent des favoris, puis construit un chemin de huit à dix titres où chaque pas est petit et rapproche de l'arrivée. Le modèle de suite de playlist vérifie que chaque enchaînement est plausible.
- **Fondée sur** : le brief (« écouter un titre en boucle ») ; la boucle, plus de 10 fils entre 2018 et 2026, et « Fewer Repeats » chez Spotify en novembre 2025 ; 23 % seulement découvrent par les recommandations (Deloitte 2024).
- **Outils Deezer utilisés** : GraphQL (titres proches, artistes proches, popularité) ; embeddings (choix de l'arrivée, taille des pas) ; modèle de suite de playlist (validation des enchaînements) ; SDK (file modifiable, lecture complète).
- **Le moment où le jury agit** : Il lance une boucle sur le titre de son choix et appuie sur « dériver ». La file se remplit avec l'arrivée visible dès le départ ; il barre une étape et le chemin se recalcule.
- **Le risque principal** : En 4 minutes, dix titres entiers ne passent pas : il faut lire chaque titre 20 secondes seulement, et vérifier que le pas reste audible comme petit. Un chemin trop court ressemble à un saut ordinaire.

### Idée 4
- **En une phrase** : Entre deux titres, l'auditeur dit à voix haute pourquoi il refuse (« pas ce soir », « jamais cet artiste », « pas ce genre de son aujourd'hui »), et le refus s'applique à la bonne étendue et pour la bonne durée.
- **Mécanique centrale** : Un court silence est laissé entre les titres ; la voix est transcrite et un modèle de langage la traduit en règle : cible (titre, artiste, zone sonore définie par l'embedding audio) et durée (maintenant, ce soir, toujours). Les règles actives restent visibles et annulables à la voix.
- **Fondée sur** : « ça doit faire 100 fois que je clique » (Deezer, 2020) ; 96 réponses sur le fil V2EX où le « je n'aime pas » est ignoré ; skip qui veut dire « pas maintenant ».
- **Outils Deezer utilisés** : Gradium (écoute et réponse courte en français) ; SDK (silence entre titres, file modifiée) ; GraphQL (artistes, titres) ; embedding audio (définir « ce son »).
- **Le moment où le jury agit** : Il dit « pas ce soir » après un titre. L'artiste quitte la file aussitôt, la règle s'affiche avec sa durée, et « en fait si » l'annule.
- **Le risque principal** : La voix en salle bruyante ; la musique doit être coupée pendant l'écoute, d'où le silence. La portée de « ce son » est ambiguë et la latence de Gradium n'est pas mesurée.

### Idée 5
- **En une phrase** : Quand des gens parlent autour de l'appareil, la musique passe à des titres moins chantés et moins forts ; quand la pièce se tait, la file reprend ses titres habituels.
- **Mécanique centrale** : Le micro mesure la part de temps où la pièce parle ; si elle dépasse un seuil, la sélection bascule vers des titres du goût de l'auditeur dont l'embedding audio est proche d'un groupe de titres choisis à la main (peu de voix, tempo modéré). Le retour se fait après 15 secondes de silence.
- **Fondée sur** : le contexte absent (enjeu 4) : chez Deezer, rien ne suit la tâche ou le lieu [?] ; Yandex a retiré des réglages de contexte en mai 2026 et en a été critiqué.
- **Outils Deezer utilisés** : Gradium (détection de parole) ; embedding audio et BPM (zone « discrète ») ; favoris et titres proches (rester dans le goût) ; SDK (volume et file).
- **Le moment où le jury agit** : Il parle dix secondes à son voisin. En deux titres la file change et le volume baisse ; il se tait et la file remonte.
- **Le risque principal** : Le haut-parleur capté par le micro compte comme de la parole ; la salle de démo est bruyante. L'embedding audio sépare peut-être mal « avec voix » et « sans voix » : à tester dans les deux premières heures.

### Idée 6
- **En une phrase** : Un jury sans compte réagit à huit titres choisis parce qu'ils divisent les gens, et obtient une file à son goût sans avoir rien déclaré.
- **Mécanique centrale** : À chaque tour, le système joue le titre qui coupe le mieux en deux l'ensemble des profils encore possibles (playlists du dataset regroupées par embedding collaboratif). Après huit garder-ou-sauter, le groupe restant alimente la file avec le modèle de suite de playlist.
- **Fondée sur** : question d'expert n° 6 : que se passe-t-il pour un auditeur sans historique ; 23 % seulement découvrent par les recommandations.
- **Outils Deezer utilisés** : dataset (embeddings collaboratifs, popularité, regroupement des playlists) ; modèle de suite de playlist (file finale) ; SDK (lecture complète, file) ; GraphQL (métadonnées des titres choisis).
- **Le moment où le jury agit** : Il réagit huit fois. Le nombre de profils possibles passe de plusieurs milliers à quelques dizaines à l'écran, puis la file démarre.
- **Le risque principal** : Le dataset est peut-être peu français ou peu représentatif de ce jury ; huit réponses peuvent ne pas suffire. La qualité se mesure sur le banc local de l'autre track avant de s'engager.

### Idée 7
- **En une phrase** : L'auditeur nomme un titre découvert ailleurs que la recommandation ne lui a jamais proposé, et le système le joue puis donne, chiffres à l'appui, la raison pour laquelle il ne l'avait pas reçu.
- **Mécanique centrale** : Le système retrouve le titre, mesure sa distance aux favoris dans les deux embeddings, son rang dans la liste que le modèle de suite de playlist aurait produite à partir des favoris, et sa popularité. Il remplit ensuite la file avec la zone du catalogue que la recommandation ne visitait pas.
- **Fondée sur** : l'absence chez Deezer d'une explication du « pourquoi ce titre » (absence non prouvée) ; 23 % seulement découvrent par les recommandations.
- **Outils Deezer utilisés** : Gradium (nommer le titre) ; GraphQL (recherche, titres proches, popularité) ; embeddings (distances) ; modèle de suite de playlist (rang) ; SDK (lecture, file).
- **Le moment où le jury agit** : Il dit le titre. La lecture démarre et l'écran affiche une raison chiffrée, par exemple « classé 3 812e ; proche par le son, loin par le public » ; la file qui suit prend cette zone.
- **Le risque principal** : Seuls les titres présents dans le dataset ont un embedding ; un titre hors dataset ne donne aucune raison. Le nom d'un titre dit à voix haute est mal reconnu : prévoir une saisie de secours.
