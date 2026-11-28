# Idées, angle « système ambitieux »

Briques communes : le modèle de suite de playlist propose les titres qui peuvent suivre ; les embeddings placent les titres sur une carte ; le lecteur du SDK joue et modifie la file. Pour tenir 4 minutes, la démo joue environ 25 secondes par titre (saut dans le titre si le SDK le permet [?], sinon 4 titres par enchaînement).

### Idée 1
- **En une phrase** : L'auditeur tape un rythme avec les mains sur la table, et le titre suivant a un tempo proche de ce rythme.
- **Mécanique centrale** : Le micro du navigateur détecte les frappes et en tire un tempo en quelques secondes. Le modèle propose les titres qui peuvent suivre la file ; on garde ceux dont le BPM est proche du rythme tapé (ou du double, ou de la moitié), classés par proximité audio avec le titre en cours.
- **Fondée sur** : Enjeu 4, le contexte absent : chez Deezer l'humeur se choisit à la main parmi 6, rien ne suit ce que fait la personne ; Yandex a retiré ses réglages de contexte en mai 2026 et a été critiqué.
- **Outils Deezer utilisés** : micro du navigateur ; GraphQL (BPM des titres) ; modèle de suite et embeddings audio pour classer ; SDK pour insérer le titre dans la file avec un fondu.
- **Le moment où le jury agit** : Un juré tape lentement, puis vite. En moins de 10 secondes, la file affichée change et le titre suivant porte un BPM annoncé à l'écran proche du rythme tapé ; on l'entend à la fin du titre en cours.
- **Le risque principal** : Le bruit de la salle fausse la détection, et le BPM du catalogue est parfois faux de moitié. Version réduite : le juré tape sur un bouton de l'écran (tap tempo) au lieu du micro.

### Idée 2
- **En une phrase** : Deux personnes choisissent chacune un titre qu'elles aiment, et le système joue huit titres qui glissent de l'un à l'autre, chacun un peu plus proche de l'autre goût.
- **Mécanique centrale** : À chaque pas, le modèle propose les titres qui peuvent suivre le précédent, et on garde celui dont l'embedding se rapproche le plus de l'arrivée. La carte projetée montre les deux points de départ et le chemin qui se construit.
- **Fondée sur** : Enjeu 5 et question 9 de la fiche (qui décide quand les goûts ne se recoupent pas) : les outils de soirée règlent le tour de parole, pas le goût commun ; Jam compte 100 millions d'heures d'écoute par mois.
- **Outils Deezer utilisés** : Gradium (chaque juré dit son titre à voix haute) ; GraphQL (recherche du titre, titres proches) ; modèle de suite ; embeddings pour le choix du pas et la carte ; SDK pour la file.
- **Le moment où le jury agit** : Deux jurés disent chacun un titre. En quelques secondes le chemin de huit titres apparaît sur la carte et le premier démarre ; les jurés entendent si le passage de l'un à l'autre est crédible.
- **Le risque principal** : Deux goûts très éloignés donnent un chemin qui saute. Versions réduites : 12 pas au lieu de 8 si l'écart est grand ; saisie du titre au clavier si la reconnaissance vocale échoue sur les noms d'artistes.

### Idée 3
- **En une phrase** : Pour chaque titre suivant, l'écran montre les trois titres déjà écoutés qui l'ont fait venir, et l'auditeur peut en désactiver un (« ça, c'était pour les enfants ») ; le suivant change aussitôt.
- **Mécanique centrale** : On mesure combien chaque titre récent pèse dans la proposition du modèle en le retirant à tour de rôle et en regardant ce qui change. Le titre désactivé est retiré du contexte, le modèle repropose, et la file est remplacée.
- **Fondée sur** : Enjeu 2, l'écoute parasite : une directrice de Spotify dit avoir lu « thousands of messages » là-dessus ; chez Deezer, aucune explication du « pourquoi ce titre » n'existe d'après la recherche (absence non prouvée).
- **Outils Deezer utilisés** : modèle de suite (c'est lui qui donne les causes) ; SDK pour l'historique de la session et la file ; GraphQL pour les favoris au démarrage et l'affichage des titres ; Gradium en option pour dire « oublie celui-là ».
- **Le moment où le jury agit** : On joue cinq titres dont une berceuse ; le suivant a un air de berceuse. Le juré touche la berceuse à l'écran, et le titre proposé change tout de suite : on entend la différence.
- **Le risque principal** : Retirer chaque titre exige plusieurs appels au modèle, donc de la latence. Version réduite : un modèle de voisinage item-item (titres souvent réunis), où retirer un titre est instantané.

### Idée 4
- **En une phrase** : L'auditeur dit pourquoi il passe un titre, « pas maintenant », « pas ce soir » ou « jamais ça », et le système traite chaque cas différemment sur la durée.
- **Mécanique centrale** : Gradium transcrit la phrase ; le système éteint sur la carte la zone autour du titre (les titres dont l'embedding est proche) pour 10 titres, la session ou pour toujours. Le modèle remplit ensuite la file avec des titres qui suivent le contexte, hors de la zone éteinte ; en cas de « pas maintenant », la zone rouvre et le modèle choisit où réinsérer le titre.
- **Fondée sur** : Enjeu 3, le signal mal compris : « ça doit faire 100 fois que je clique » (Deezer, 2020) ; 96 réponses sur un fil V2EX ; un skip peut vouloir dire « pas maintenant ».
- **Outils Deezer utilisés** : Gradium (écouter) ; embeddings (définir la zone) ; modèle de suite (remplir la file) ; SDK (retirer les titres de la zone déjà en file).
- **Le moment où le jury agit** : Pendant un titre, le juré dit « pas ce soir ». Le titre passe, une zone grise s'étend sur la carte, la file se vide de ses voisins et se remplit d'autres titres.
- **Le risque principal** : Idée où le modèle pèse le moins : sans lui, la zone éteinte marche encore, seul le remplissage de la file s'appauvrit. Version réduite : trois phrases reconnues par mots-clés et trois boutons de secours.

### Idée 5
- **En une phrase** : À partir du même titre de départ, le système propose un trajet, puis un deuxième qui ne repasse par aucun des mêmes titres, et les deux se voient côte à côte sur la carte.
- **Mécanique centrale** : Le modèle donne une probabilité pour chaque suite possible ; on tire au sort dans cette distribution en pénalisant les titres déjà joués depuis ce départ. Les trajets sont gardés d'une écoute à l'autre et affichés en couleurs différentes.
- **Fondée sur** : Enjeu 1, la boucle : plus de 10 fils entre 2018 et 2026, « Regression flow » chez Deezer en 2026 malgré un correctif annoncé en février 2025 ; Spotify a livré « Fewer Repeats » en novembre 2025.
- **Outils Deezer utilisés** : modèle de suite (la distribution) ; embeddings (carte et trajets) ; GraphQL (titres proches pour compléter) ; SDK (file).
- **Le moment où le jury agit** : Un juré choisit un titre de départ et écoute les trois premiers titres du trajet A. Il appuie sur « encore », le trajet B part du même titre, et il entend trois autres titres tout en gardant la même ambiance.
- **Le risque principal** : Plus de variété peut donner des titres moins justes. Version réduite : deux trajets de cinq titres, tirage limité aux dix suites les plus probables.

### Idée 6
- **En une phrase** : L'auditeur incline son téléphone pour déplacer un curseur dans le nuage de titres projeté en 3D (axe 1 : tempo, axe 2 : titres connus ou rares), et la file suit.
- **Mécanique centrale** : Les titres autour du titre en cours sont affichés avec leur BPM et leur popularité, tirés de l'API ; le gyroscope déplace une zone. Le modèle classe les titres de la zone selon qu'ils peuvent suivre ce qui joue.
- **Fondée sur** : Enjeux 1 et 3 : seuls 23 % des sondés découvrent de la musique par les recommandations de leur service (Deloitte 2024) ; l'auditeur subit la recommandation au lieu de la conduire.
- **Outils Deezer utilisés** : GraphQL (BPM, popularité, titres proches et recommandés) ; embeddings pour la position dans la 3D ; modèle de suite pour classer ; SDK pour la file.
- **Le moment où le jury agit** : Un juré prend son téléphone et l'incline vers « rare » : la zone s'éclaire sur la projection et, dans les cinq secondes, les titres suivants sont moins connus ; on entend le changement.
- **Le risque principal** : Le gyroscope demande un clic d'autorisation sur iPhone, et les identifiants du dataset peuvent ne pas correspondre à ceux de l'API. Version réduite : curseur à la souris, 500 titres.

### Idée 7
- **En une phrase** : L'auditeur couvre la caméra du téléphone avec la main ou le pose immobile, et la musique descend en huit titres vers le calme puis s'arrête, sans que cette écoute compte pour son profil.
- **Mécanique centrale** : La caméra mesure la lumière et l'accéléromètre l'immobilité ; quand les deux tombent, le système construit un chemin de BPM décroissant, chaque pas étant choisi parmi les suites proposées par le modèle. Cette session est étiquetée « hors profil » et n'écrit rien dans les favoris.
- **Fondée sur** : Enjeu 2 : une soirée ou une playlist de sommeil dérègle le profil pendant des mois ; Spotify a livré trois remèdes (2023, 2025, septembre 2026), donc la douleur persiste.
- **Outils Deezer utilisés** : caméra et accéléromètre du navigateur ; GraphQL (BPM) ; modèle de suite ; SDK (file et baisse de volume).
- **Le moment où le jury agit** : Un juré pose la main sur la caméra : la file se réécrit en descendant, le volume baisse, le dernier titre s'éteint. La démo saute de 25 secondes en 25 secondes.
- **Le risque principal** : Le « hors profil » est difficile à prouver sur scène sans accès à un vrai profil. Version réduite : une pastille « session non enregistrée » et un journal visible qui montre qu'aucun favori n'a été écrit.
