# Y1 · Comment les gens fabriquent leurs playlists, et ce que ça permet de retrouver

Mesures du 28 nov. 2026, aucun modèle entraîné. Décision débloquée : quelles sources de candidats et quelles variables de reclassement coder cette nuit. Scripts et sorties brutes hors dépôt (voir « Rejouer »).

## 0. Version simple
Imagine une bibliothécaire qui sort 300 livres pour un lecteur, puis n'en pose que 50 sur la table. Aujourd'hui les bons livres sont deux fois plus nombreux dans la pile de 300 que sur la table : **le tri final perd la moitié de ce que les sources ont trouvé**. Chaque « façon de fabriquer une playlist » (bloc d'album, bloc d'artiste, copie, radio) existe bien dans les données, mais aucune ne rapporte beaucoup de morceaux nouveaux : chacune ajoute 1 à 3 points. Leur vraie valeur est de dire au tri final quels candidats remonter. Les deux gros gisements sont ailleurs : mieux trier les 300, et aller chercher 1 000 candidats au lieu de 300.

## Repères
- **Découpe V** : 14 000 playlists d'entraînement coupées comme le test (1 004 509 morceaux cachés). **Candidats** : les 300 morceaux qu'une source propose avant le tri final. **Reclasseur** : le modèle qui trie ces candidats pour n'en garder que 50.
- **« Trouvé aujourd'hui »** = le morceau caché figure dans les 300 candidats d'au moins un des six fichiers de `candidats/V` lus à 15 h 30 (`voisins`, `jumeaux`, `titre`, `cooc`, `melange`, `melange_vt`) : **32,6 % des cachés**. Restent 677 000 « non trouvés ».
- **Recall@50 officiel sur V** (cachés retrouvés ÷ cachés, moyenne par playlist) : mélange actuel **0,148** ; tri PARFAIT de ses 300 candidats **0,304** ; tri parfait de l'union des six fichiers 0,350 ; plafond absolu 0,761.
- **Cooccurrence** : nombre de playlists qui contiennent les deux morceaux, divisé par la racine du produit de leurs fréquences. **Cosinus Deezer** : ressemblance de 0 à 1 entre les vecteurs fournis (`s.embeddings`). Toute statistique apprise vient de `charger_generateurs()`.

## 1. Ajouts en bloc (album entier, série d'un artiste)
- Entraînement, 50 000 playlists (3 287 223 morceaux) : 22,1 % des morceaux sont dans une suite d'au moins 2 morceaux consécutifs du même album (4,9 % si on mélange l'ordre), 10,9 % dans une suite de 5 ou plus (0,5 %). Même artiste : 36,4 % (11,6 %) et 19,8 % (2,4 %). Une playlist sur deux a une suite d'album de 3 ou plus (49,9 % contre 12,3 % mélangé), deux sur trois une suite d'artiste (68,3 % contre 27,2 %). Longueur des suites : médiane 2, un dixième dépasse 7.
- **Une suite entamée continue** : après 1 morceau d'un album, le suivant est du même album dans 7 % des cas ; après 2 : 43 % ; après 3 : 61 % ; après 5 : 78 % ; après 7 : 86 %. Artiste : 12 %, 50 %, 64 %, 76 %, 82 %.
- V, 9 864 playlists à 5 ou 10 visibles ordonnés (692 945 cachés) : la coupe tombe dans un bloc d'album (2 derniers visibles ou plus du même album) dans 18,4 % des playlists, dans un bloc d'artiste dans 31,4 %. Bloc de 5 ou plus : 8,0 % des playlists pour l'album (la suite continue dans 85 % des cas, 7,4 cachés d'affilée en moyenne), 15,1 % pour l'artiste (86 %, 10,0 cachés).
- **Ce que ça récupère** : la « suite directe du bloc » pèse 1,4 % des cachés (album) et 3,2 % (artiste), mais les sources actuelles en trouvent déjà la plupart : restent 2 606 et 7 140 non trouvés (0,6 % et 1,5 % des non trouvés). Plus large : 13,4 % des cachés sont d'un artiste visible, dont 39 % non trouvés (7,9 % des non trouvés) ; 4,1 % d'un album visible, dont 25 % non trouvés (1,5 %).
- **Le compteur qui trie** : justesse (part des candidats qui sont vraiment cachés) du « reste de l'album » selon le nombre de visibles de cet album : 1 visible 2,2 %, 2 : 6,2 %, 3-4 : 12,1 %, 5 ou plus : **43,4 %** (8 444 playlists à 10 visibles). Scénario « 25 au hasard » (1 368 playlists) : 3,4 %, 15,5 %, 35,1 %, **65,9 %**. Pour comparer, le mélange actuel est juste à 26,2 % aux rangs 1 à 5, 11,3 % aux rangs 41 à 50, 2,8 % aux rangs 201 à 300 (2 500 playlists).
- **À coder** : source « reste des albums visibles » (60 morceaux au plus par album) et « 30 morceaux les plus fréquents de chaque artiste visible » ; variables « nombre de visibles du même album », « du même artiste », « longueur du bloc en cours à la coupe », « même album que le dernier visible » (candidats justes à 36,7 % contre 15,5 % dans les 50 premiers, 14,8 % contre 4,6 % au-delà).

## 2. L'ordre
Entraînement, 20 000 playlists d'au moins 45 morceaux, 120 000 paires par ligne :

| Écart de position | Même artiste | Même album | Cosinus Deezer | Cooccurrence |
|---|---|---|---|---|
| 1 | 28,0 % | 16,3 % | 0,790 | 0,108 |
| 2 | 21,8 % | 12,5 % | 0,765 | 0,090 |
| 5 | 14,3 % | 7,5 % | 0,736 | 0,069 |
| 10 | 9,6 % | 4,2 % | 0,717 | 0,053 |
| 20 | 6,1 % | 1,7 % | 0,701 | 0,041 |
| 40 | 4,2 % | 0,7 % | 0,686 | 0,032 |
| Deux places au hasard, même playlist | 7,3 % | 2,8 % | 0,702 | 0,043 |
| Deux playlists différentes | 0,0 % | 0,0 % | 0,159 | 0,001 |

- Le voisinage compte, mais sur une vingtaine de positions seulement ; au-delà, deux morceaux d'une playlist sont liés comme deux places tirées au hasard.
- V, 8 444 playlists à 10 visibles : lien (cooccurrence) du visible n° j avec les cachés, rapporté au visible n° 1. Sur tous les cachés : 1,00 · 1,03 · 1,03 · 1,05 · 1,06 · 1,07 · 1,08 · 1,11 · 1,16 · **1,20**. Sur les 5 premiers cachés : de 1,00 à **1,56** (même artiste : 1,96). Sur les cachés 21 et suivants : plat (0,96 à 1,05).
- **Pondération qui en découle** : poids 1 pour les visibles 1 à 7, puis 1,1 · 1,15 · 1,2 pour les trois derniers. C'est trop peu pour bouger un score (la session Candidats a mesuré −0,0002 avec un poids de position, c'est cohérent). L'ordre sert autrement : variables « lien avec les 2 derniers visibles » pour le reclasseur, à croiser avec la place dans le fichier (peu de cachés attendus = les premiers cachés pèsent lourd).

## 3. Copies et quasi-copies
Jumelle = playlist d'entraînement entière (918 999 possibles) qui contient une part donnée des visibles, dans n'importe quel ordre.

| Scénario (playlists de V) | Jumelle ≥ 50 % | ≥ 80 % | 100 % | Cachés dans LA meilleure jumelle (50 / 80 / 100 %) | Dans les 50 meilleures |
|---|---|---|---|---|---|
| 5 visibles (1 420) | 75,5 % | 53,3 % | 29,7 % | 11 / 14 / 17 % | 41 / 39 / 40 % |
| 10 visibles (8 444) | 64,4 % | 28,5 % | 13,2 % | 16 / 25 / 31 % | 43 / 44 / 47 % |
| 25 au hasard (1 368) | 16,8 % | 5,8 % | 2,2 % | 62 / 88 / 97 % | 72 / 91 / 99 % |

- **Ce que ça récupère : presque rien de nouveau.** Avec 10 visibles, les jumelles à 80 % ne contiennent que 7 549 cachés non trouvés (2,0 % des non trouvés), celles à 100 % : 2 129 (0,6 %). Sur les 2 404 playlists qui ont une jumelle à 80 %, le mélange actuel fait déjà mieux (rappel plafonné, c'est-à-dire cachés retrouvés ÷ min(50, cachés) : 0,365) qu'un vote des seules jumelles (0,345).
- Ce que ça dit quand même : avec jumelle à 80 % le mélange retrouve 0,365, sans jumelle 0,136. **À coder** : une variable « nombre de jumelles à 80 % » pour le reclasseur ; aucune source supplémentaire.

## 4. Suggestions de la plateforme, effet « radio »
- Entraînement, 5 867 playlists : deux voisins immédiats d'artistes différents ont un cosinus de 0,742 contre 0,694 pour deux places au hasard. 37,9 % des playlists sont « en chaîne » (voisins plus proches de 0,05 ou plus), 17,2 % font l'inverse. Un morceau est plus proche du centre des 10 précédents (0,828) que de son prédécesseur (0,784) ; le prédécesseur ne gagne que dans 38 % des 46 936 tirages.
- V, 8 444 playlists : cosinus d'un caché avec le dernier visible, le premier, le centre des 10 : cachés 1 à 5 : 0,779 · 0,742 · **0,837** ; cachés 51 et plus : 0,668 · 0,671 · 0,745. Le centre gagne partout ; le dernier visible ne compte que pour les tout premiers cachés.
- **Une source « plus proches voisins par vecteur »** (400 playlists à 10 visibles, 28 063 cachés, recherche parmi 1 751 627 morceaux) : le centre retrouve 9,6 % des cachés dans ses 300 candidats, dont **+2,4 points de nouveaux** ; le dernier visible seul 6,4 % (+1,6) ; un vote de chaque visible 9,5 %. Avec un seul visible (600 playlists) : 7,6 %, +1,7 point. Comme variable de tri, le cosinus avec le centre a une AUC de 0,60 parmi les candidats (AUC : 0,5 = ne trie rien, 1 = trie parfaitement ; 2 500 playlists).
- **À coder** : variable « cosinus avec le centre des visibles » ; la source vectorielle seulement pour le scénario à 1 visible.

## 5. Popularité et époque
- V, 8 438 playlists à 10 visibles : rang de popularité médian des visibles 248 428, des cachés 258 246 ; les cachés sont moins populaires dans 49,6 % des playlists : **aucun glissement**. En revanche ils sont plus rares dans les playlists (fréquence médiane 100 contre 138, plus rares dans 65,7 % des cas).
- Le niveau des visibles prédit celui des cachés : corrélation de rangs 0,80 sur la fréquence, 0,68 sur `popularity_rank`. **À coder** : variable « écart entre la fréquence du candidat et la fréquence médiane des visibles » (AUC 0,56 à 0,58).
- Classements : sur 50 000 playlists, 0,0 % ont la moitié de leurs morceaux dans les 10 000 plus écoutés du moment, 0,2 % dans les 100 000 ; 0,7 % ont 90 % de leurs morceaux parmi les 10 000 plus fréquents en playlists. Pas de playlists « top » à exploiter. À l'opposé, 11,5 % des playlists sont faites pour moitié de morceaux vus 5 fois ou moins.
- Époque : aucune date dans les données, non mesurable.
- **Qui sont les non trouvés** (V entier) : part des cachés · taux trouvé aujourd'hui · part des non trouvés, selon le nombre de playlists où le morceau figure : jamais vu 7,2 % · 0 % · 10,7 % ; 1 à 4 : 10,6 % · 15,8 % · 13,2 % ; 5 à 19 : 13,9 % · 21,0 % · 16,3 % ; 20 à 99 : 19,6 % · 25,0 % · 21,8 % ; 100 à 999 : 29,3 % · 38,1 % · 26,9 % ; 1 000 et plus : 19,4 % · 61,5 % · 11,1 %. **38 % des non trouvés sont des morceaux courants**, pas des raretés.

## 6. Versions (même titre + même artiste, identifiants différents)
- V : 74,6 % des cachés (749 783) sont des œuvres dont au moins 2 versions ont déjà été vues. La version cachée est **la plus fréquente dans 69,1 %** des cas, la plus écoutée (`popularity_rank`) dans 56,8 %. Quand les deux diffèrent (31,4 % des cas) : la plus fréquente gagne à 57,1 % contre 17,7 %.
- Album : une version est sur un album déjà visible dans 6,3 % des cas, et c'est alors la bonne à 68,5 % (la plus fréquente : 60,0 %). Une version partage son album avec un autre morceau de la playlist entière dans 39,5 % des cas, bonne à 73,4 % (la plus fréquente : 63,9 %).
- **Ce que ça coûte aujourd'hui** : dans les 50 propositions du mélange, 15 959 œuvres cachées sur 125 959 (12,7 %) sont proposées sous le mauvais identifiant ; la bonne version est plus bas dans les 300 candidats dans 44,3 % de ces cas. Plafond mesuré en trichant (toujours la bonne version) : score 0,1744 → 0,1963, soit **+0,0218**.
- **Les règles simples font perdre** (V entier, score officiel) : remplacer par la version la plus fréquente −0,0143 ; additionner les scores des versions d'une œuvre −0,0128 ; version d'un album visible −0,0042 ; une seule version par œuvre −0,0010. Ajouter à l'aveugle la « version sœur » d'un candidat du top 10 : juste dans 1,9 % des cas (21 194 essais).
- **Règle à retenir** : garder la version que la cooccurrence a choisie dans son contexte, ne jamais substituer. Donner au reclasseur : « part de cette version dans les occurrences de son œuvre », « une autre version de la même œuvre est mieux classée » (justesse 11,8 % contre 16,3 %), « autre version d'un morceau visible » (6,8 % contre 16,3 %), « album partagé avec un visible ou avec d'autres candidats bien classés ».

## 7. Longueur et variété
V, 8 444 playlists à 10 visibles, selon le nombre d'artistes distincts parmi les visibles :

| Artistes visibles | Playlists | Cachés (médiane) | Cachés d'un artiste visible | d'un album visible | Artistes distincts dans les 10 premiers cachés |
|---|---|---|---|---|---|
| 1 | 8,6 % | 60 | 27,2 % | 8,8 % | 2,4 |
| 2-3 | 12,6 % | 47 | 20,6 % | 7,1 % | 3,9 |
| 4-6 | 20,5 % | 47 | 16,2 % | 4,8 % | 5,8 |
| 7-9 | 37,3 % | 54 | 11,2 % | 2,7 % | 7,9 |
| 10 | 21,0 % | 56 | 6,6 % | 2,3 % | 9,2 |

- À place égale dans le fichier, peu d'artistes visibles = plus de cachés : premier tiers du fichier 31 cachés (1 à 3 artistes) contre 18 (10 artistes) ; dernier tiers 142 contre 108.
- 10 visibles d'un seul artiste (726 playlists) : cet artiste fait 63,7 % des 10 premiers cachés, 33,2 % des cachés 11 à 30, 17,7 % ensuite. Il faut donc proposer l'artiste, puis s'en éloigner.
- **À coder** : variables « nombre d'artistes distincts parmi les visibles », « nombre de visibles du même artiste que le candidat » (AUC 0,65 parmi les candidats des rangs 51 à 300), croisées avec la place dans le fichier.

## 8. Vu à l'œil sur 30 playlists (16 premiers morceaux chacune)
- Blocs d'artiste dans une playlist sur deux, souvent sur des singles : chaque single est son propre « album », donc le signal album le rate et le signal artiste le voit.
- Après un artiste vient un artiste lié : Akhenaton → IAM → Shurik'n ; Suprême NTM → Kool Shen → JoeyStarr ; Snoop Dogg → Eminem → 50 Cent. Mesuré par une source « playlists qui partagent un ARTISTE visible » (400 playlists à 10 visibles) : 21,6 % des cachés dans ses 300 candidats, +1,5 point de nouveaux (84 % d'un artiste absent des visibles) ; à 1 000 candidats : 35,2 %, +7,5 points. Avec 1 visible (300 playlists) : 20,3 %, +1,9 point.
- Bandes originales (« descendant », « 13 reasons why », « guitar hero ») : visibles à l'œil, mais « titre de playlist = nom d'artiste » ne récupère que 0,2 à 0,7 % des non trouvés, « = titre d'album » 0,1 %, parce que les titres génériques (« rock », « love ») sont aussi des noms d'albums.
- Même chanson ajoutée deux fois (reprise, remix, deux albums) : 60,3 % des playlists de 20 morceaux ou plus contiennent deux fois le même titre nettoyé (20 000 playlists), mais cela ne pèse que 0,7 % des cachés.

## Le fait qui commande tout : la profondeur
Vote de toutes les playlists qui partagent au moins un visible (poids : rareté des morceaux communs), 500 playlists à 10 visibles, 33 439 cachés : cachés retrouvés dans les 50 premiers candidats 10,1 %, dans 300 : 26,0 %, dans **1 000 : 40,5 %**, dans 3 000 : 54,1 %, dans 10 000 : 65,9 %. 79,5 % des cachés sont atteignables (réunis au moins une fois avec un visible) ; parmi les non trouvés d'aujourd'hui, 69,3 % le sont : ils existent dans la liste, trop bas. Hors d'atteinte de toute cooccurrence : 20,5 % (un tiers jamais vus nulle part, 9,9 % d'un artiste visible). Avec 1 visible (300 playlists) : 43,9 % hors d'atteinte. Avec 25 au hasard (250 playlists) : 12,4 %, dont 33 % d'un artiste visible et 28 % d'un album visible.

## Les cinq choses à coder, classées par morceaux cachés récupérables
1. **Le reclasseur sur les 300 candidats actuels, avec les variables ci-dessus.** En jeu : 15,6 points de Recall@50 (0,148 livré contre 0,304 présent dans les 300). Variables mesurées, de la plus tranchante à la moins : nombre de visibles du même album (justesse 43 à 66 % à 5 ou plus), même album que le dernier visible (36,7 % contre 15,5 %), bloc d'artiste en cours (28,4 % contre 15,0 %), nombre de visibles du même artiste, cosinus avec le centre, écart de fréquence, nombre de jumelles à 80 %, drapeaux de version, nombre d'artistes visibles × place dans le fichier.
2. **Passer de 300 à 1 000 candidats pour les sources de voisinage** : +14,5 points de cachés présents (26,0 % → 40,5 %). Ne rapporte rien sans le n° 1 : la justesse tombe sous 3 % après le rang 200.
3. **Le choix de version dans le reclasseur** : 1,7 % des cachés (16 916) sont proposés dans les 50 sous un autre identifiant ; plafond +0,022 de score. Variables du § 6, aucune règle fixe.
4. **Sources « reste des albums visibles » et « 30 titres par artiste visible »** : « 25 au hasard » +6,6 et +6,8 points de cachés présents (194 et 524 candidats) ; 10 visibles +1,0 et +1,6 ; 100 titres par artiste +3,3 (566 candidats). Ce sont aussi les seules à atteindre les 7,2 % de cachés jamais vus (17,5 % d'entre eux sont d'un artiste visible, 8,2 % d'un album visible).
5. **Sources « voisins par artiste » et « voisins par vecteur Deezer (centre) »**, d'abord pour le scénario à 1 visible : +1,5 à +2,4 points chacune à 300 candidats.

## Ce qui ne sert à rien
- Une source « jumelles » en plus : déjà captée (2,0 % des non trouvés, et le mélange bat le vote des jumelles).
- Pondérer les visibles par position dans les sources en vrac : ×1,2 au mieux pour le dernier.
- `popularity_rank` comme source ou comme tendance : pas de playlists « top », pas de glissement entre visibles et cachés.
- Toute règle fixe de version (plus fréquente, album visible, une par œuvre, cumul par œuvre) : de −0,001 à −0,014.
- Titre de playlist = nom d'artiste ou d'album ; même titre de chanson qu'un visible : moins de 1 % des non trouvés chacun.
- Voisins vectoriels du seul dernier visible (6,4 % contre 9,6 % pour le centre) ; l'idée d'une « radio » qui suit le morceau précédent.

## Limites
- Points de « nouveaux cachés » mesurés sur échantillons (250 à 600 playlists pour les sources par vote ou par vecteur) : ordre de grandeur, pas un score. Aucune de ces sources n'a été passée dans le mélange ni notée au score officiel ; seules les règles de version l'ont été.
- Les AUC sont calculées tous candidats confondus, pas playlist par playlist : elles classent les variables entre elles, sans plus.
- Les vecteurs Deezer ont peut-être été appris sur nos playlists de validation (voir `R-radiographie.md` § 8) : leur apport peut être surestimé sur V.
- « 25 au hasard » : les positions d'origine des cachés sont inconnues au test, donc aucune mesure d'ordre n'y a été faite.

## Rejouer
Scripts `m0.py` à `m12.py` et sorties `m*.txt` dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\y1` (dossier temporaire, effacé au redémarrage ; à recopier dans `track2/scripts/` par un lot si on veut les garder). Lancement : `track2\.venv\Scripts\python.exe -X utf8 <script>` avec `PYTHONPATH=track2\src`. Chacun tient sous 1,5 Go et sous 3 minutes.
