# H3 · Le temps caché dans les données

Mesures du 28 nov. 2026, découpe V, statistiques apprises sur la seule vue des générateurs (aucune fuite des morceaux cachés). Décision débloquée : existe-t-il un indice de temps exploitable, et combien de morceaux cachés fait-il gagner. Ce rapport chiffre les idées 1 et 2 de `H1` (« année estimée », « succès de la cohorte »).

## 0. Version simple
Les données n'ont aucune date, mais 3,4 % des playlists en portent une sur leur étiquette (« 2019 », « été 2023 »). En regardant dans quelles playlists datées un morceau apparaît, on lui donne une année, puis on étend aux autres morceaux par leur album, leur artiste et leur vecteur. Résultat : **on date chaque morceau à environ un an près**, et une playlist est bien concentrée sur une époque. Mais cette information est déjà contenue dans les playlists voisines : une playlist de 2019 ressemble d'abord à d'autres playlists de 2019. Ajouter le temps au tri final rapporte **+0,001 de score, soit environ 450 morceaux cachés de plus sur 500 000**. Le temps se mesure très bien et rapporte très peu.

## Repères
- **Corrélation de rangs** (Spearman) : 1 = deux classements identiques, 0 = aucun lien. **AUC** : 0,5 = une variable ne trie rien, 1 = elle trie parfaitement. **Intervalle à 95 %** : fourchette dans laquelle tombe l'écart si on retire d'autres playlists.
- **E** : l'indice de temps d'un morceau, en années (voir la formule en bas). **Époque d'une playlist** : médiane (valeur du milieu) de E sur ses morceaux.
- **Reclasseur** : le modèle qui trie les 300 candidats d'une source pour en garder 50. **voisins**, **melange** : fichiers de candidats de `candidats/V`.

## 1. Les identifiants : aucune date dedans
- `playlist_id` (999 999), `song_id` (8 315 750), `album_id` et `artist_id` (82 480 lignes lues) sont tous des UUID version 4, c'est-à-dire des identifiants tirés au hasard : le chiffre de version vaut « 4 » partout, les débuts sont répartis à plat (62 200 à 63 252 playlists par seizième).
- Corrélation de rangs entre le début de l'identifiant et : la ligne du fichier 0,001 ; le nombre de morceaux −0,002 ; `popularity_rank` 0,0003 (4 539 462 morceaux classés) ; le nombre de playlists 0,00007 (8 315 750 morceaux). Le fichier des métadonnées est trié par `song_id`, donc son ordre ne dit rien non plus.

## 2. L'ordre des lignes : une trace de fabrication, pas une date
- Entraînement, 50 000 paires par écart : deux playlists voisines (écart 1) partagent 0,112 morceau en moyenne contre 0,058 pour deux playlists au hasard (4,8 % des paires ont un morceau commun contre 3,1 %) ; à l'écart 10 : 0,069 ; à l'écart 100 : 0,053.
- La cause est le nombre d'albums : deux lignes voisines ont des nombres d'albums corrélés à 0,49 (0,27 à l'écart 2, 0,00 à l'écart 10). Les fichiers sont rangés par petits paquets de playlists de même taille. Contrôle : une playlist partage 0,103 morceau (4,5 %) avec un sosie de sa voisine (même nombre d'albums, même longueur, pris ailleurs dans le fichier). L'effet de voisinage disparaît presque entièrement.
- L'époque ne suit pas l'ordre : corrélation de l'époque entre lignes voisines 0,0006 ; époque moyenne de 2010,1 à 2010,2 dans chaque dixième du fichier.
- Test (7 000 lignes) : 0,28 % des paires voisines ont une graine commune, contre 0,30 à 0,53 % pour des paires tirées dans le même bloc de 500 lignes. L'époque des graines est liée à la ligne à 0,09 seulement.

## 3. Les compteurs (`popularity_rank` contre présence dans les playlists) : trop grossier
- « Récence » = place du `popularity_rank` d'un morceau parmi les morceaux aussi présents que lui (définition de `banc.signaux`). Corrélation de rangs avec l'année vraie de 127 tubes que je connais : 0,44 (`popularity_rank` seul : 0,13). Avec l'indice des titres datés, sur 71 219 morceaux : 0,27.
- Pourquoi : 27,5 % de ces morceaux ont le rang 1 (aucune écoute comptée), dont « Bohemian Rhapsody », « Happy », « Seven Nation Army » : l'écoute est créditée à un autre identifiant du même titre. La récence ne sépare que les sorties de 2023 et après (médiane 0,94 contre 0,44 à 0,71 pour les autres époques).
- La position moyenne d'un morceau dans les playlists (0 = début, 1 = fin) monte aussi pour les sorties récentes (0,56 pour 2023 et après, 0,49 à 0,51 avant), corrélation 0,66 sur les tubes, 0,18 sur les 71 219 morceaux. Comme variable de tri : AUC 0,49 à 0,51, donc rien.

## 4. Les années dans les titres : l'indice qui marche
- 33 586 playlists d'entraînement ont une année dans leur titre et 17 253 une décennie (« années 80 », « 90s »). Les plus fréquentes : « 2020 » 1 396, « 2019 » 1 307, « 2021 » 1 235. Les titres vont jusqu'à 2026 (1 969 playlists).
- **e1** = année moyenne des playlists datées qui contiennent le morceau (44 596 playlists de la vue, dont 20 % mises de côté pour le contrôle). 643 617 morceaux en ont une, soit 62,3 % des occurrences (occurrence = un morceau dans une playlist).
- Contrôle sur 127 tubes dont je connais l'année (de « Paint It, Black » 1966 à « The Fate of Ophelia » 2025) : corrélation de rangs **0,98**. Exemples : « Get Lucky » (2013) 2011,8 ; « Shape of You » (2017) 2016,0 ; « Blinding Lights » (2019) 2019,1 ; « Flowers » (2023) 2022,4 ; « Espresso » (2024) 2024,2 ; « DtMF » (2025) 2025,0. Les vieux titres sont tassés vers le présent (« Hey Jude », 1968, vaut 1992) parce qu'on continue de les ajouter : l'indice dit « à quelle époque on ajoutait ce morceau », et l'ordre reste juste.
- **Extension aux morceaux sans titre daté** : un modèle prédit e1 à partir de l'album, de l'artiste, du vecteur Deezer et des playlists voisines. Sur 14 222 morceaux jamais vus par le modèle : corrélation 0,97, erreur médiane **1,1 an** (0,6 an pour les morceaux de 2019 et après, 1,8 an avant 2000). L'indice complet E couvre tous les morceaux vus ; sur les tubes : corrélation 0,98, erreur médiane 0,6 an après 2009 (77 tubes).
- Contrôle indépendant, les années écrites dans les titres d'albums (36 751 morceaux) : E médian 2010,7 pour « 2010 », 2013,5 pour « 2013 », 2016,6 pour « 2016 », 2018,9 pour « 2019 », 2022,7 pour « 2023 » ; corrélation 0,69 (les rééditions brouillent cette vérité).
- **Dater une playlist** (8 824 playlists à titre daté mises de côté, jamais utilisées pour construire E) : l'époque médiane de ses morceaux croît avec l'année du titre sans exception de 2011 à 2026 (2010,5 · 2012,7 · 2015,8 · 2018,6 · 2020,6 · 2022,2 · 2023,3 pour 2011, 2013, 2016, 2019, 2022, 2024, 2026). Le 9ᵉ décile de E (le niveau de ses morceaux les plus récents) donne la date de création : corrélation 0,87, erreur médiane 1,0 an, à moins de 2 ans dans 79 % des cas (4 816 titres de 2010 à 2026).

## 5. L'époque d'une playlist
- **Concentrée** : l'écart-type (dispersion typique) de E dans une playlist vaut 5,2 ans en médiane, contre 12,2 ans pour un tirage au hasard de même taille (30 000 playlists d'au moins 20 morceaux). 70 % de la variation de E se joue entre playlists. 26 % des playlists tiennent dans un écart-type de 3 ans (0 % au hasard). Les playlists récentes sont les plus serrées : 2,3 ans pour celles d'époque 2021 et après, 8,3 ans avant 1995.
- **Les visibles prédisent les cachés** (découpe V) : corrélation de rangs entre l'époque médiane des visibles et celle des cachés 0,84 à 0,85 avec 10 visibles (7 000 et 1 444 playlists), 0,83 avec 5 (1 420), 0,74 avec un seul (1 364), 0,94 avec 25 au hasard (1 368). Écart médian entre les deux : 1,6 à 1,7 an, 1,8 an, 2,4 ans, 0,9 an.
- **Les cachés ne sont pas plus récents.** Écart médian cachés − visibles : +0,02 an (titre + 10), −0,13 an (10 morceaux), +0,06 an (titre + 1) ; les cachés sont plus récents dans 47 à 51 % des playlists. À l'intérieur d'une playlist entière la dérive existe mais elle est lente : −0,3 an dans le premier dixième, +0,9 an dans le dernier (20 000 playlists d'au moins 40 morceaux).
- 14,0 % des cachés sont plus récents que le plus récent des 10 visibles (d'au moins 6 mois), 7,9 % de plus de 2 ans. Pas de plafond net à exploiter.

## 6. La cohorte (« ce que tout le monde ajoutait à ce moment-là »)
- **À contenu égal, la date compte.** Parmi les playlists qui partagent UN morceau visible avec la nôtre, celles de la même époque (moins d'un an d'écart) ont 1,83 % de leurs morceaux parmi nos cachés ; à plus de 8 ans d'écart : 0,68 %. Avec trois morceaux communs ou plus : 5,61 % contre 3,19 % (2 000 playlists à 10 visibles, 2,8 millions de voisines).
- **Mais le vote des voisines le sait déjà.** Pondérer chaque voisine par exp(−écart d'époque / 12 ans) : score 0,1653 → 0,1665, soit +0,0011, intervalle à 95 % [+0,0001 ; +0,0021]. Avec 6 ans : +0,0011 [−0,0003 ; +0,0025]. Avec 3 ans : −0,0004. Les cachés présents dans les 300 premiers ne bougent pas (28,0 % → 27,9 %).
- **Source « les plus ajoutés par les playlists de la même époque (± 1 an) et du même marché »** (227 cellules, 7 133 playlists par cellule en médiane, V entier, 1 004 509 cachés) : 7,87 % des cachés dans ses 300 candidats, contre 3,69 % pour les 300 plus fréquents du corpus, 5,03 % pour le marché seul, 5,01 % pour l'époque seule. **Nouveaux par rapport aux 300 de voisins : 1,51 % des cachés, autant que le simple top du corpus (1,54 %).** La cohorte trouve deux fois plus de cachés que la popularité brute, mais voisins les a déjà.
- Titres datés (288 playlists de V sur 14 000 ont un titre visible avec une année de 2008 à 2026 ; dans le test, 301 titres sur 7 000 portent une année ou une décennie) : les 300 morceaux les plus fréquents des playlists titrées de la même année apportent 5,0 % de cachés nouveaux en « titre seul » (29 playlists), 0,7 à 1,3 % ailleurs. 13,8 % des cachés d'une playlist « titre + 10 » datée sont postérieurs de plus d'un an à l'année du titre : le titre ne ferme pas la porte.

## 7. Ce que le temps rapporte au score
Parmi les candidats de voisins (3,76 millions de lignes), l'écart d'époque entre le candidat et les visibles trie un peu : AUC 0,57. Part des candidats réellement cachés selon cet écart :

| Écart d'époque avec la médiane des visibles | moins d'un an | 2 à 5 ans | 5 à 10 ans | plus de 10 ans |
|---|---|---|---|---|
| Rangs 1 à 50 | 20,2 % | 15,9 à 16,0 % | 13,5 à 14,7 % | 9,3 à 11,8 % |
| Rangs 51 à 300 | 5,8 % | 4,6 à 4,7 % | 4,3 % | 2,9 à 3,5 % |

Test au score officiel : un reclasseur appris sur les 7 000 playlists paires de V, noté sur les 7 000 impaires (502 681 cachés), avec 9 variables de base (rang, score, nombre de visibles, scénario, place dans le fichier, fréquence, même artiste, même album), puis les mêmes plus le temps.

| Candidats | Sans temps | Avec l'époque | Écart [95 %] | Cachés retrouvés dans les 50 |
|---|---|---|---|---|
| voisins | 0,1702 | 0,1711 | +0,0010 [+0,0003 ; +0,0016] | 55 045 → 55 402 (+357) |
| melange | 0,1737 | 0,1749 | +0,0012 [+0,0005 ; +0,0019] | 56 356 → 56 820 (+464) |

- La variable de cohorte seule (sur-représentation du candidat parmi les playlists de la même époque, AUC 0,574) : −0,0004 [−0,0010 ; +0,0001] sur les deux fichiers. Ajoutée à l'époque : +0,0014 sur voisins, +0,0011 sur melange, donc rien de plus.
- Une règle fixe (multiplier le score par une cloche sur l'écart d'époque, 10 réglages essayés) ne bat jamais la source seule (0,1728 sur les paires).
- Source « morceaux des artistes visibles » (4 000 playlists à 10 visibles, 281 876 cachés) : classer par fréquence moins 0,15 × écart d'époque avec les visibles du même artiste, au lieu de la fréquence seule, fait passer les cachés présents dans 30 morceaux par artiste de 7,16 % à 7,29 %, et les morceaux jamais vus dans une playlist de 863 à 1 041 retrouvés. Avec 25 visibles au hasard (1 368 playlists) : 22,60 % → 23,07 %.

## L'indice de temps retenu et comment le calculer
1. **Playlists datées.** Dans la vue autorisée (en validation : playlists A ; pour le dépôt : tout l'entraînement et les titres du test), lire le titre. Une décennie (« années 80 », « anos 90 », « 80s », « 2000's ») vaut son milieu (1984,5). Sinon un seul nombre de 1950 à 2026 vaut cette année, sauf s'il finit par 0 avant 2010 (« 1980 », « 2000 » : décennie, milieu).
2. **e1(t)** = moyenne de ces années sur les playlists datées qui contiennent le morceau t ; **c(t)** = leur nombre.
3. **Voies de secours**, calculées sans le morceau lui-même : `album(t)` et `artiste(t)` = moyenne de e1 des autres morceaux de l'album ou de l'artiste, pondérée par min(c, 20) ; `propagation(t)` = moyenne, sur toutes les playlists qui contiennent t, de la date de la playlist (moyenne de e1 de ses morceaux, pondérée par c / (c + 2)).
4. **a_priori(t)** = prédiction d'un modèle d'arbres LightGBM (objectif erreur absolue, 500 arbres, 63 feuilles, pas 0,06) appris sur les morceaux à c ≥ 5, avec : les 128 nombres du vecteur Deezer, album, artiste, propagation, log(1 + fréquence), `popularity_rank`, position moyenne, récence. Les voies de secours des morceaux d'apprentissage sont calculées en 5 plis (le morceau est retiré avant le calcul). Sans modèle : prendre l'album (erreur médiane 1,8 an), sinon 1,40 × propagation − 796,5 (2,6 ans), sinon l'artiste (2,3 ans).
5. **E(t) = (c(t) × e1(t) + 3 × a_priori(t)) / (c(t) + 3)**. Époque d'une playlist = médiane de E de ses visibles ; date de création = 9ᵉ décile de E.
Coût mesuré : environ 5 minutes en deux scripts pour tout le catalogue. Le calcul doit lire le vecteur Deezer par blocs de 400 000 morceaux.

## Les variables et la source à coder, classées par morceaux cachés récupérables
1. **Cinq variables d'époque pour le reclasseur** : E du candidat − médiane de E des visibles, sa valeur absolue, E du candidat − E du visible le plus récent, écart-type de E des visibles, E du candidat − premier et troisième quartiles des visibles. Gain mesuré : +0,0010 à +0,0012 de score, **+357 à +464 cachés sur 502 681** (7 000 playlists). C'est tout le gain du temps.
2. **Poids d'époque dans le vote des voisines**, exp(−écart / 12 ans) : +0,0011 [+0,0001 ; +0,0021] sur 2 000 playlists. Fait double emploi avec le n° 1 ; à coder seulement si le reclasseur n'a pas ces variables.
3. **Ordre de la source « artistes visibles »** : log(1 + fréquence) − 0,15 × écart d'époque. +0,13 point de cachés présents (environ +370 sur 281 876), +178 morceaux jamais vus. Une ligne de code si la source existe déjà.
4. **Cohorte de l'année pour les titres datés en « titre seul »** : 4 % des titres du test, +5 % de cachés présents sur ces playlists (29 playlists mesurées, donc fragile). Dernière priorité.

## Pistes mortes
- **Les identifiants** : UUID tirés au hasard, corrélations de 0,000 à 0,002.
- **L'ordre des lignes**, entraînement et test : il ne porte que le nombre d'albums, déjà connu ; époque non corrélée (0,0006).
- **La récence par les compteurs** : 0,27 de corrélation avec l'indice, un quart des morceaux au rang 1. Elle ne garde qu'un rôle de variable d'entrée du modèle (1,2 % de son gain).
- **« La suite glisse vers le récent »** : faux, écart médian de −0,13 à +0,06 an.
- **La source de candidats « cohorte »** (même époque, même marché) : 1,51 % de cachés nouveaux, autant que le top du corpus.
- **La variable « sur-représentation dans la cohorte »** : −0,0004 seule, rien de plus une fois l'époque donnée.
- **Une règle fixe sur l'écart d'époque**, et un plafond « rien après le plus récent visible » ou « rien après l'année du titre » (14 % des cachés sont au-delà).
- **La position moyenne du morceau dans les playlists** : AUC 0,49 à 0,51.

## Limites
- Le gain est mesuré avec un reclasseur rapide (220 arbres, 9 variables de base). Un reclasseur plus riche (cosinus Deezer, nombre de visibles du même album) peut déjà contenir une part de l'époque : +0,001 est un ordre de grandeur, pas une promesse.
- E est tassé avant 2000 (un titre de 1968 vaut 1992) : il classe bien les époques anciennes, il ne donne pas leur année de sortie.
- L'indice de validation est rangé hors dépôt ; celui du dépôt final se recalcule sur tout l'entraînement plus les titres du test.
- Deux de mes scripts ont dépassé la limite de mémoire (3,9 et 4,3 Go affichés, pages du cache comprises) : le calcul de l'étape 4 doit être repris par blocs plus petits avant d'entrer dans le dépôt.

## Rejouer
Scripts `p1.py` à `p13.py`, `commun.py` et sorties `p*.txt` dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\h3` (dossier temporaire, effacé au redémarrage). L'indice de validation y est aussi : `E.npy` (un nombre par entier de morceau). Lancement : `track2\.venv\Scripts\python.exe -X utf8 <script>` depuis ce dossier.
