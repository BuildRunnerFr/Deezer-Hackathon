# Idées, angle « Adopter, Adapter, Scaler »

Lecture : on part d'un geste réel d'auditeur ou d'une réponse qui a marché, on l'adapte à une douleur attestée chez Deezer, puis on fait faire au modèle (celui qui devine la suite d'une playlist, plus les deux embeddings) ce qu'un humain ne tiendrait pas.

### Idée 1
- **En une phrase** : L'auditeur garde ses cinq titres préférés à leur place, et chaque jour la file qui les relie est différente, sans qu'un seul enchaînement sonne faux.
- **Mécanique centrale** : Les favoris servent d'ancres. Entre deux ancres, le modèle propose les titres les plus probables à la suite du précédent, tirés au hasard avec une graine propre à la date, donc l'ordre change chaque jour.
- **Fondée sur** : Le fil « Regression flow » (2026) et la plainte de 2020 « le même ordre et les mêmes chansons » ; Spotify a mis cinq ans à livrer « moins de répétitions ». Geste manuel : les gens remélangent à la main la liste qu'on leur sert.
- **Outils Deezer utilisés** : GraphQL (favoris du compte connecté, titres proches) ; modèle de suite de playlist pour choisir les liens ; lecteur web pour jouer la file et la réécrire en direct.
- **Le moment où le jury agit** : Il appuie sur « jour suivant ». La file affichée se réécrit sous ses yeux : les ancres ne bougent pas, tout ce qui les sépare change, et le premier lien se lance.
- **Le risque principal** : En 4 minutes, la différence entre deux jours doit se voir sans explication ; il faut afficher les deux files côte à côte, et avoir assez de favoris sur le compte Premium.

### Idée 2
- **En une phrase** : L'auditeur lance une berceuse ou un titre d'enfant, et la suite reste dans cet univers, tandis que ses recommandations normales reviennent intactes après.
- **Mécanique centrale** : Les favoris sont regroupés en plusieurs zones d'écoute grâce à l'embedding collaboratif. Dès qu'un titre est joué, le système repère la zone où il tombe et construit la suite uniquement dans cette zone ; le modèle ne mélange jamais deux zones.
- **Fondée sur** : « Thousands of messages » reçus par Spotify sur la musique des enfants ou du sommeil qui dérègle le profil, et trois remèdes livrés en 2023, 2025 et 2026. Geste manuel : ouvrir un second compte ou une session privée.
- **Outils Deezer utilisés** : Dataset (embedding collaboratif pour former les zones) ; GraphQL (favoris) ; lecteur web (file qui change de zone sans coupure).
- **Le moment où le jury agit** : Il cherche n'importe quel titre et le lance. La zone détectée s'affiche, la file se refait dedans, puis un « retour à moi » remet la file d'avant à l'identique.
- **Le risque principal** : Une zone mal découpée sur un compte de démonstration pauvre ; il faut un compte avec au moins deux univers très différents, préparé à l'avance.

### Idée 3
- **En une phrase** : L'auditeur dit « plus jamais ça » à voix haute pendant un titre, et tout ce qui lui ressemble disparaît de la file d'un coup.
- **Mécanique centrale** : Le système fait la différence entre « pas maintenant » (le titre revient plus tard) et « plus jamais » (le titre et ses voisins proches dans les deux embeddings sont retirés). Le modèle recalcule alors la suite en l'écartant de cette zone.
- **Fondée sur** : « Ça doit faire 100 fois que je clique » (Deezer, 2020) et 96 réponses sur un fil V2EX : le « je n'aime pas » est ignoré. Geste manuel : cliquer cent fois.
- **Outils Deezer utilisés** : Gradium (reconnaissance en français) ; GraphQL (titres proches) ; lecteur web (retrait de la file en direct).
- **Le moment où le jury agit** : Il prononce la phrase pendant un titre. Un compteur annonce « 14 titres retirés », la file raccourcit à l'écran et le titre suivant est d'un autre style.
- **Le risque principal** : Le bruit de la salle perturbe la reconnaissance vocale ; prévoir un bouton de secours, et une phrase courte et fixe.

### Idée 4
- **En une phrase** : L'auditeur tape un rythme sur la table pendant dix secondes, et la file s'accélère ou ralentit en douceur jusqu'à ce rythme, sans jamais sortir de ses goûts.
- **Mécanique centrale** : Le micro mesure le rythme tapé et le système fixe un BPM d'arrivée. Le modèle construit une suite de titres dont le BPM monte ou descend par petits pas, chaque titre restant probable après le précédent.
- **Fondée sur** : L'humeur se choisit à la main parmi 6 chez Deezer, sans contexte de tâche ; Yandex a retiré ses réglages de contexte en mai 2026 (16 000 lectures de la critique). Pratique réelle : régler sa musique à la foulée ou au geste.
- **Outils Deezer utilisés** : BPM des titres (GraphQL) ; modèle de suite pour garder les enchaînements crédibles ; lecteur web pour la file ; Gradium ou micro du navigateur pour le rythme.
- **Le moment où le jury agit** : Il tape lentement, puis vite. La courbe de BPM prévue se redessine, et la file affiche les huit prochains titres rangés du lent au rapide.
- **Le risque principal** : Mesurer un rythme tapé de façon fiable dans une salle bruyante ; prévoir une saisie au clic comme secours.

### Idée 5
- **En une phrase** : Deux personnes aux goûts éloignés donnent chacune un titre, et le système joue le chemin de cinq titres qui mène de l'un à l'autre en passant par des titres que les deux acceptent.
- **Mécanique centrale** : Le système cherche dans l'embedding collaboratif la suite la plus courte entre les deux titres. Le modèle de suite écarte les étapes qu'aucune playlist réelle n'enchaînerait.
- **Fondée sur** : Spotify Jam, 100 millions d'heures par mois (août 2025) ; les outils de soirée tiers règlent le tour de parole, pas le goût commun. Geste manuel : alterner son titre et celui de l'autre.
- **Outils Deezer utilisés** : Dataset (embeddings, playlists réelles) ; GraphQL (titres proches) ; lecteur web (file écrite d'un coup).
- **Le moment où le jury agit** : Deux membres du jury tapent chacun un titre. Les cinq étapes apparaissent, la lecture démarre, et chacun peut remplacer une étape par une autre proposée.
- **Le risque principal** : Les deux titres choisis sont trop éloignés et le chemin passe par des titres sans lien ; limiter le choix à des titres présents dans le dataset.

### Idée 6
- **En une phrase** : Quand un titre inconnu arrive, l'auditeur dit « pourquoi ? » et reçoit en deux phrases la preuve réelle, par exemple le nombre de playlists qui réunissent ce titre et l'un de ses favoris.
- **Mécanique centrale** : Le système compte, dans les playlists du dataset, les cas où le titre proposé côtoie les favoris, et nomme la plus forte association. La réponse n'arrive que sur demande, jamais d'elle-même, et un mot l'arrête.
- **Fondée sur** : Aucune explication du « pourquoi ce titre » chez Deezer ; l'animateur qui parle trop est le reproche récurrent fait à Spotify DJ, et la voix imposée sans bouton d'arrêt a échoué (YouTube, radio polonaise en 6 jours).
- **Outils Deezer utilisés** : Dataset (co-occurrence dans les playlists) ; GraphQL (noms, biographie et artistes proches) ; Gradium (question et réponse parlées) ; lecteur web.
- **Le moment où le jury agit** : Il demande « pourquoi ? » pendant un titre. La voix répond avec un nombre vérifiable et le titre favori concerné, qui s'affiche à l'écran.
- **Le risque principal** : Les chiffres de co-occurrence sont faibles pour un titre rare ; prévoir un repli sur l'artiste proche, annoncé comme tel.

### Idée 7
- **En une phrase** : Après une obsession de deux jours pour un titre, l'auditeur reçoit le titre le plus éloigné par le son mais aimé par les mêmes gens, et c'est ce qui lui fait quitter la boucle.
- **Mécanique centrale** : Le système cherche un titre loin du premier dans l'embedding audio et proche dans l'embedding collaboratif. Le modèle de suite vérifie que ce titre vient bien après le premier dans de vraies playlists.
- **Fondée sur** : Le brief : « écouter un titre en boucle et vouloir tout autre chose le lendemain » ; un engouement de deux jours écrase le reste du profil. Geste manuel : passer à un autre genre en cherchant au hasard.
- **Outils Deezer utilisés** : Dataset (les deux embeddings, des listes de playlists) ; GraphQL (popularité, titres recommandés pour comparer) ; lecteur web.
- **Le moment où le jury agit** : Il choisit le titre qu'il écouterait en boucle, le système affiche le titre « contraire » et le lance ; un curseur « plus loin, moins loin » déplace aussitôt le choix.
- **Le risque principal** : Le titre trouvé est loin et mauvais, car la distance audio seule peut tomber sur une erreur de donnée ; fixer une limite haute sur la distance collaborative.
