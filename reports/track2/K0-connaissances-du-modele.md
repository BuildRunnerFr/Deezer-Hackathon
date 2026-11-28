# K0 · Ce que le modèle de langue sait des artistes et des albums (pilote du 28 nov. 2026)

**Verdict : on ne lance pas la flotte.** Le modèle connaît bien les artistes et les albums (26 années d'album exactes sur 30 vérifiées), mais cette connaissance ne sépare presque pas les morceaux cachés des autres candidats : ajoutée à un petit reclasseur, elle déplace le score de +0,0002 (entre −0,0020 et +0,0024, 998 playlists). Les playlists voisines portent déjà l'époque, le genre et le pays.

Question posée : faut-il lancer une flotte d'agents pour annoter de mémoire les 20 000 artistes et 30 000 albums les plus présents (année, genre, pays), puisque nos données n'ont aucune de ces informations ?

## 1. Le plafond : ce que la flotte pourrait couvrir au mieux
Compté sur les 66 935 312 occurrences de morceaux dans les playlists d'entraînement (774 352 artistes, 3 093 014 albums).

| Les plus présents | Part des occurrences | | Les plus présents | Part des occurrences |
|---|---|---|---|---|
| 1 000 artistes | 39,0 % | | 1 000 albums | 13,3 % |
| 5 000 artistes | 65,4 % | | 10 000 albums | 38,3 % |
| 20 000 artistes | 83,0 % | | 30 000 albums | 54,0 % |

Vu depuis les candidats (298 626 couples playlist-candidat, étape 4) : l'artiste est dans les 20 000 pour 90,0 % des candidats et 82,9 % des 69 093 morceaux cachés ; l'album est dans les 30 000 pour 69,2 % des candidats et 52,8 % des cachés. L'année d'album plafonne donc à la moitié des cachés.

## 2. Le pilote : 2 000 lignes annotées de mémoire, sans recherche web
- 600 premiers artistes + 400 tirés au hasard entre les rangs 5 000 et 20 000 ; 600 premiers albums + 400 tirés entre 10 000 et 30 000. Par paquets de 100, avec les titres des morceaux les plus présents pour lever les homonymes.
- Artistes : pays, langue, genre, année du premier succès, année du plus grand succès, confiance. Albums : année, type, confiance. Confiance 2 = sûr, 1 = partiel ou déduit du nom et des titres, 0 = inconnu (champs vides).
- Liste fermée de 25 genres : rap français, variété française, pop, rock, électro, rap (hors France), R&B / soul / funk, reggaeton / trap latino, pop latine / salsa / cumbia / vallenato, regional mexicano, sertanejo / forró, funk brésilien, pagode / samba, MPB / rock brésilien, gospel, afro / zouk / kompa, raï / pop arabe, K-pop / J-pop, métal / hard rock, classique, jazz / blues, enfants, bande originale, reggae / dancehall, country / folk ; plus « autre ».
- Débit mesuré à l'horloge : 1 000 artistes en 12 min 33 s (80 par minute), 1 000 albums en 5 min 21 s (187 par minute).

## 3. Contrôle de qualité
**(a) Le modèle sait-il encore quelque chose au rang 20 000 ? Oui.**

| Tranche (taille) | Confiance 2 | Confiance 1 | Confiance 0 | Année remplie |
|---|---|---|---|---|
| Artistes rangs 1 à 600 (600) | 95,8 % | 4,0 % | 0,2 % | 99,3 % |
| Artistes rangs 5 001 à 20 000 (400) | 60,5 % | 34,5 % | 5,0 % | 71,3 % |
| dont rangs 15 001 à 20 000 (139) | 51,1 % | 41,0 % | 7,9 % | 64,7 % |
| Albums rangs 1 à 600 (600) | 89,8 % | 10,2 % | 0 % | 92,3 % |
| Albums rangs 10 001 à 30 000 (400) | 53,2 % | 39,8 % | 7,0 % | 76,0 % |

En queue, le genre est rempli pour 95 % des artistes et le pays pour 84,5 % (400 artistes). Le trou de la tête d'albums vient des compilations : 130 des 600 premiers albums en sont, et 35 % d'entre elles restent sans année.

**(b) Cohérence interne.** Sur 572 albums dont l'artiste principal est aussi annoté, 3 sortent avant le « premier succès » de leur artiste (0,5 %), tous d'un an seulement.

**(c) Calibrage par les titres de playlists.** 33 518 playlists ont une année dans leur titre ; 16 883 ont au moins 5 morceaux d'un album daté. L'année médiane de leurs morceaux suit le titre : corrélation de rangs 0,52, écart médian −1 an, 48 % à 2 ans près, 67 % à 5 ans près. Pour les titres « 2014 » à « 2019 » (6 277 playlists) la médiane vaut chaque fois l'année du titre moins un. Deux biais, qui tiennent au pilote et non aux années : après 2020 la médiane décroche (titres « 2023 » : 2014, 478 playlists) parce que les 600 albums les plus présents sont de vieux succès ; les titres « 1980 » à « 1989 » donnent 1991,5 (276 playlists) parce qu'un best-of porte l'année de sa parution, pas celle de ses chansons.

**(d) 30 vérifications web (15 en tête, 15 en queue, MusicBrainz, Wikipédia, API publique de Deezer).** 26 années exactes, 4 erreurs (13 %) : trois d'un an, une de deux ans, aucune au-delà. Complément automatique sur 120 autres albums hors compilations, dont 52 retrouvés sur MusicBrainz : 46 à la même année ; confiance 2 : 41 sur 43 ; confiance 1 : 5 sur 9. Après lecture des trois gros écarts, une seule vraie erreur (3 ans, confiance 1), les deux autres étant de mauvais appariements de MusicBrainz.
À savoir : l'API publique de Deezer donne souvent la date de l'édition et non de l'œuvre (un album de 1976 daté 2014) ; 6 des 19 albums qu'elle a retrouvés étaient dans ce cas.

## 4. Le signal : la mesure qui décide
1 000 playlists de V ayant au moins 5 morceaux visibles, 298 626 candidats de la source « voisins » (les morceaux des playlists les plus ressemblantes), dont 19 318 cachés. AUC = note de 0,5 (pile ou face) à 1 (tous les cachés rangés devant) ; « globale / moyenne par playlist ».

**(a) L'époque des visibles annonce celle des cachés** : corrélation 0,80 entre les deux années médianes (490 playlists avec 3 morceaux datés de chaque côté). Les cachés ne sont pas plus récents : +0,23 an en moyenne, médiane 0 ; plus récents dans 42 % des playlists, plus anciens dans 40 %.

**(b) et (c) Mais cela ne trie pas les candidats.**

| Variable seule | AUC | Couples (cachés), playlists |
|---|---|---|
| Écart d'année au médian des visibles (album, sinon artiste) | 0,546 / 0,520 | 91 857 (6 777), 491 |
| Écart d'année d'album seule | 0,558 / 0,542 | 18 672 (1 778), 176 |
| Même genre que la majorité des visibles | 0,530 / 0,513 | 87 524 (6 490), 475 |
| Même pays que la majorité des visibles | 0,530 / 0,508 | 87 520 (6 490), 475 |
| Repère : fréquence du morceau | 0,528 / 0,568 | 91 857 (6 777), 491 |
| Repère : écart de « récence » (déjà dans le cache) | 0,535 / 0,513 | mêmes couples |
| Repère : rang donné par « voisins » | 0,681 / 0,683 | mêmes couples |

Un candidat du même genre est caché dans 8,1 % des cas contre 6,2 % sinon : le signal existe. Mais 65 % des candidats sont déjà du genre majoritaire et 59 % du même pays ; le tri par voisins a fait ce travail avant nous. Pris seuls, année, genre et pays valent la fréquence du morceau, qu'on a déjà.

**L'apport réel, une fois ajouté à ce qu'on a** (LightGBM, apprentissage sur une moitié des playlists, mesure sur l'autre, puis l'inverse) :
- score officiel sans annotations 0,1678, avec 0,1680 : écart +0,0002, intervalle à 95 % de −0,0020 à +0,0024 (998 playlists) ; sur les 699 playlists qui ont des annotations : −0,0011 (de −0,0040 à +0,0019) ;
- « même genre » et « même pays » pèsent 0,6 % et 0,4 % du gain du modèle, les écarts d'année 4 % ;
- régression logistique sur les 86 923 couples entièrement annotés : AUC 0,6926 sans, 0,6938 avec.

**(d) Couverture.** Avec le pilote seul : 39,2 % des couples ont un artiste annoté, 14,8 % un album daté, 40,4 % une année. Avec les 20 000 artistes et 30 000 albums, par extrapolation : environ 88 % un genre, 85 % un pays, 80 % une époque d'artiste, 58 % une année d'album (hypothèse : les rangs non tirés, 600 à 5 000 pour les artistes et 600 à 10 000 pour les albums, se situent à mi-chemin entre tête et queue). La couverture serait multipliée par 2,5 ; rien dans les 35 % de couples déjà couverts ne laisse attendre un gain à multiplier.

## 5. Verdict
**On ne lance pas la flotte.** L'annotation est faisable et fiable ; c'est son utilité pour le classement qui manque. Le seul essai qui pourrait renverser ce verdict coûte dix minutes et aucun agent : brancher les deux fichiers pilotes dans le vrai reclasseur de l'Arbitre. Seuil : +0,002 sur V.

Si la flotte est lancée malgré tout, voici ses réglages, tirés du débit mesuré :
- **20 agents** : 10 pour les 19 000 artistes restants (1 900 chacun, environ 24 min), 10 pour les 29 000 albums restants (2 900 chacun, environ 16 min). Prévoir le double pour un agent qui découvre la consigne : 30 à 50 min.
- **Paquets de 100 lignes**, un fichier texte par paquet, entrée `artiste|nom|3 titres` ou `album|titre|artiste|nb d'artistes|2 titres`, à tirer de `artistes.parquet` et `albums.parquet`.
- **Sortie imposée**, une ligne par ligne d'entrée, même ordre, l'entier d'abord, champs séparés par `|` :
  - artistes : `artiste|pays|langue|genre|debut|pic|confiance`, exemple `104|BE|fr|varfr|2009|2013|2` ;
  - albums : `album|annee|type|confiance`, exemple `44|1984|compilation|2`.
- Valeurs permises : `pays` = code à deux lettres ; `langue` = code à deux lettres ou `instr` ; `genre` parmi `rapfr varfr pop rock electro rap rnb reggaeton latin regmx sertanejo funkbr pagode mpb gospel afro maghreb kpop metal classique jazz enfants bo reggae country autre` ; `type` parmi `album single compilation bo live` ; années de 1900 à 2026, `debut` ≤ `pic` ; `confiance` 0, 1 ou 2.
- Règles : confiance 0 = tous les champs vides ; un champ inconnu reste vide même en confiance 1 ou 2 ; l'année est celle de la première parution (pas de la réédition) ; aucune recherche web. Le script `k0_parse.py` refuse toute ligne hors format.
- À corriger par rapport au pilote : pour une compilation, utiliser l'époque de l'artiste et non l'année du best-of.

## Limites
- Un seul annotateur (moi), confiance déclarée par lui-même ; la confiance 1 mêle « je connais à moitié » et « je déduis du nom » (musiques de relaxation, karaokés).
- Mesure faite sur la seule source « voisins » et sur des playlists d'au moins 5 morceaux visibles : « titre seul » et « titre + 1 morceau » (20 % du test) ne sont pas mesurés.
- Le petit reclasseur d'essai classe moins bien que l'ordre brut de voisins (0,1678 contre 0,1754) : il compare « avec » et « sans », il ne remplace pas l'Arbitre.
- Mémoire : le script des listes a culminé à 1,9 Go au lieu des 1,2 Go autorisés, sans incident.

## Fichiers (`C:\Users\Adem\deezer-cache\connaissances\`)
`artistes.parquet` (20 000 lignes : rang, entier `artiste`, nom, occurrences, part cumulée, 3 titres), `albums.parquet` (30 000 lignes : rang, entier `album`, titre, artiste principal, occurrences, part cumulée, 2 titres), `artistes_pilote.parquet` et `albums_pilote.parquet` (1 000 lignes chacun). Sous-dossier `pilote-brut\` : les 20 paquets d'entrée et de sortie, les scripts (`k0_listes.py`, `k0_parse.py`, `k0_qc.py`, `k0_signal.py`, `k0_gbm.py`, `k0_web.py`) et leurs sorties (`qc.json`, `signal.json`, `gbm.json`, `verif_web.json`). Rien de tout cela n'est dans le dépôt.
