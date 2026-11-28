# C. Le titre et le démarrage à froid (track 2)

Décision débloquée : quel modèle construire pour « titre seul » (702 playlists) et « titre + premier morceau » (682), et que faire du titre dans les 4 184 playlists de test qui ont aussi des morceaux. Recherche du 28 nov. 2026, en complément de `reports/terrain-4-track2-etat-de-lart.md` (non répété). `[?]` = non vérifié, estimation ou déduction. Les scores 2018 portent sur 500 propositions et d'autres mesures que les nôtres : seuls les écarts relatifs se transposent. Aucune mesure n'a été faite sur nos données (pas encore téléchargées).

## 0. Version simple

Un titre de playlist se traite comme une question posée à un disquaire qui a déjà vu des centaines de milliers de playlists. Il cherche celles qui portent exactement ce nom, puis celles au nom presque pareil (faute de frappe, pluriel, emoji en plus), puis celles au nom de même sens dans une autre langue, et il propose les morceaux qui reviennent le plus souvent dans ce tas. S'il ne trouve rien de proche (« playlist de Léa »), il sert les succès du moment. En 2018, ce comptage a fait jeu égal avec les réseaux de neurones.

## 1. Ce que les meilleurs de 2018 ont fait du titre

Deux mesures : la **R-précision** (part des morceaux cachés retrouvés dans les R premières propositions, R étant le nombre de cachés) et le **NDCG** (même idée, une bonne réponse compte plus en haut de liste). Jeu de test officiel, piste principale ([Zamani], table 4) :

| Rang final | Équipe | Titre seul (R-préc. / NDCG) | Titre + 1er morceau | Méthode pour le titre |
|---|---|---|---|---|
| 1 | vl6 | 0,0978 / 0,2044 | 0,1510 / 0,3087 | factorisation d'une matrice « playlists et morceaux × noms » ([vl6]) |
| 2 | hello world! | 0,0870 / 0,1925 | 0,1408 / 0,2901 | réseau convolutif qui lit le titre lettre par lettre ([Zamani]) |
| 3 | Avito | 0,0845 / 0,1881 | 0,1429 / 0,2927 | LightFM (factorisation) entraîné sur les titres ([Zamani]) |
| 4 | Creamy Fireflies | 0,0949 / 0,1959 | 0,1402 / 0,2916 | mots du titre + leurs racines, voisinage de titres, et titre identique ([Creamy]) |
| 4 | MIPT_MSU | 0,0948 / 0,1994 | 0,1489 / 0,3029 | pas d'article publié [?] |
| 7 | KAENEN | 0,0953 / **0,2053** | 0,1402 / 0,2906 | titre le plus ressemblant + factorisation des titres ([KAENEN]) |
| 9 | Definitive Turtles | 0,0960 / 0,2001 | 0,1377 / 0,2917 | titre identique après nettoyage, puis comptage ([Kelen]) |

Scores par méthode, sur les validations des équipes (non comparables entre elles) :
- Morceaux les plus populaires : 0,0395 / 0,0815. **Factorisation des noms** (SVD : on résume chaque nom par un petit vecteur appris à partir des morceaux qu'il accompagne) : 0,1106 / 0,2083, calculée en quelques minutes ([vl6]).
- **Appariement de chaînes** (on prend les playlists au nom le plus proche et on compte leurs morceaux), après **racinisation** (réduire un mot à sa racine, « running » → « run », algorithme de Porter) et repli sur la **distance de Levenshtein** (nombre de lettres à changer) si le nom est inconnu : 0,096 / 0,215. Avec la factorisation des titres (ALS, une factorisation par moindres carrés alternés ; noms uniques en guise d'utilisateurs, k noms voisins) : 0,100 / 0,223, soit +4 % de NDCG. Mélange des deux à poids 0,5 : 0,100 / 0,224 ([KAENEN]).
- **fastText** (vecteurs de mots bâtis sur des bouts de mots) : 0,0837 / 0,1260 ; réseau récurrent sur le titre : 0,0760 / 0,1866 ; similarité de titres d'IN3PD : 0,1093 / 0,2451 (chiffres repris par [EURECOM-26]).
- Rang 12 (Latte), modèles de voisinage dont un sur les noms : NDCG 0,179 en titre seul ([Latte], table 6).

Ce qu'on en tire :
- Tout le haut du tableau tient entre 0,188 et 0,205 de NDCG. Le simple « titre identique puis comptage » (0,2001) est à 2,5 % du meilleur, et devant le réseau qui lit les lettres (0,1925) ([Zamani]) ; la chaîne complète de hello world! demandait 3 à 4 jours d'entraînement sur 4 cartes GTX 1080 Ti ([hello]).
- Le nettoyage fait le gros du travail : 92 941 noms deviennent 16 752 après passage en minuscules et retrait des caractères spéciaux, et il ne reste que 6 titres de test sans jumeau ([Kelen]).
- **Réserve qui change tout pour nous** : le jeu de 2018, tiré d'utilisateurs américains, n'a gardé que des playlists dont le titre était partagé par d'autres playlists ([Niedek], §3.1). Le « titre identique » y est donc presque toujours disponible. Rien ne dit que Deezer a filtré de la même façon [?] : la part de titres jamais vus sera plus haute chez nous, et c'est le premier chiffre à mesurer.

## 2. Ce qu'on ferait en 2026

**Encodeur de phrases** : un modèle qui transforme un texte en vecteur, de sorte que deux textes de même sens, même dans deux langues, aient des vecteurs proches (mesuré par le **cosinus**, l'angle entre les deux).

Preuves récentes sur le titre seul :
- EURECOM (RecSys 2025, étendu en oct. 2026) : encodeur → 50 playlists au titre le plus proche → vote au nombre d'apparitions. Sur des titres jamais vus à l'entraînement et 66 propositions, l'encodeur sorti de la boîte (all-MiniLM-L6-v2, anglais) donne R-préc. 0,0477 et rappel (part des cachés retrouvés) 0,0647 ; réentraîné pour rapprocher les titres de playlists qui partagent des morceaux : 0,1332 et 0,1383. À 500 propositions l'écart disparaît (0,1570 contre 0,1556) ([EURECOM-26], table 1).
- Les grands modèles de langage font moins bien : sur les 22 mêmes playlists, GPT-4o sans exemple obtient une précision à 10 (part de bonnes réponses dans les 10 premières) de 0,064 contre 0,209 pour la recherche + vote, et 0,182 quand on lui fait seulement reclasser les candidats ([EURECOM-26], tables 6 et 8). Écarté, d'autant que nos données ne sortent pas de la machine.
- Projet d'étudiants de 2026, non relu par des pairs, sur 100 000 playlists : chercher les mots du titre dans un **pseudo-document** par morceau (son nom, son artiste, son album et les titres de toutes les playlists qui le contiennent) donne R-préc. 0,0617 avec un modèle de langue lissé (probabilité que le document « produise » les mots de la requête, avec une réserve pour les mots absents), 0,0267 avec BM25, 0,0237 avec un encodeur réentraîné ; le mélange des signaux monte à 0,0638, et un **reclassement** (un second modèle, ici des arbres XGBoost, qui retrie les candidats) à 0,0645 ([Yilmazel], table 1).
- Lecture : le signal fort est « quels morceaux vont avec quels mots de titre », appris sur nos playlists. L'encodeur généraliste reste un filet pour les titres jamais vus (traductions, synonymes).

Encodeurs multilingues qui tiennent dans 8 Go (débits mesurés sur RTX 3090 et i7-13700K, textes bien plus longs qu'un titre, [HF-statique]) :

| Modèle | Taille, vecteur | Langues | Débit publié | À savoir |
|---|---|---|---|---|
| paraphrase-multilingual-MiniLM-L12-v2 | 0,1 Md de paramètres, 384 | 50+ | celui d'all-MiniLM-L12-v2, même gabarit [?] : 9 916 textes/s sur carte, 910 sur processeur | entraîné sur des paraphrases, 128 jetons (morceaux de mots) au plus ([MiniLM]) |
| multilingual-e5-small | 12 couches, 384 | 100 | même classe [?] | chaque texte doit commencer par « query: » ([e5]) |
| bge-m3 | 567 M ([ST-vitesse]), 1 024 | 100+ | 1 435 textes/s sur carte, 81 sur processeur | rend aussi des poids par mot ; `use_fp16=True` ([bge-m3]) |
| gte-multilingual-base | 305 M, 768 | 70+ | non publié | ([gte]) |
| LaBSE | 768 | 109 | non publié | fait pour apparier des traductions, moins fiable pour la similarité ([ST-modeles]) |
| static-similarity-mrl-multilingual-v1 | aucun calcul : moyenne de vecteurs de mots, 1 024 | 50, dont arabe, français, espagnol, portugais | 100 à 400 fois e5-small sur processeur, 10 à 25 fois sur carte | 92,3 % de e5-small en similarité ([statique]) |
| potion-multilingual-128M (model2vec) | statique, copie réduite de bge-m3 ([potion]) | 101 | « ordres de grandeur » plus rapide | 90,9 % de LaBSE sur le banc d'essai MMTEB ([potion-scores]) |

Sur notre portable [?, à mesurer] : on n'encode que les titres **uniques après nettoyage**. Pour un million de titres de 3 à 6 mots, compter 1 à 3 min avec MiniLM ou e5-small sur la RTX 5060, 5 à 10 min avec bge-m3 en demi-précision (nombres sur 16 bits), moins de 30 s avec un modèle statique sur le processeur.

Recherche et fusion :
- Pas d'index de voisins approchés : un million de vecteurs de 384 nombres pèsent 1,5 Go, et 1 384 titres de test contre un million se comparent par un simple produit de matrices ; faiss, hnswlib et usearch ne serviraient qu'au-delà [?].
- **n-grammes de caractères** (découper « workout » en « wor », « ork », « rko »… pour résister aux fautes et aux variantes) pondérés en **TF-IDF** (un bout rare pèse plus qu'un bout courant) : `TfidfVectorizer(analyzer="char_wb", ngram_range=(2,4))` de scikit-learn ([sklearn-ngrammes]). C'est le remplaçant multilingue de la racinisation, qui n'existait qu'en anglais en 2018 ([Creamy]).
- **BM25** (le classement par mots des moteurs de recherche) : bm25s répond à 272 à 480 requêtes par seconde sur le jeu Quora avec un seul fil ([bm25s]). Sur des textes de trois mots, il a fait moins bien qu'un modèle lissé ([Yilmazel]) : à tester avant de l'adopter.
- Recherche floue : `rapidfuzz.process.cdist(..., workers=-1)` compare sur tous les cœurs ([rapidfuzz]) ; utile seulement pour les titres sans jumeau.
- **Vote pondéré** : chaque playlist voisine donne à ses morceaux un poids égal à sa similarité élevée au carré, exposant optimal ou presque sur tous les scénarios de Definitive Turtles ([Kelen]). En titre seul, ne pas pénaliser les morceaux populaires : la factorisation des titres gagne du NDCG, selon ses auteurs parce qu'elle penche vers eux ([KAENEN]).
- **Fusion RRF** (additionner 1/(60 + rang) sur chaque liste, sans comparer des scores d'échelles différentes) ([RRF]) ; ou somme pondérée après mise à l'échelle 0-1 des 500 premiers ([KAENEN]).

## 3. Astuces propres aux titres

- **Nettoyage** : minuscules, une seule écriture par caractère (forme Unicode NFKC), espaces resserrés, « c h i l l » recollé, lettres et chiffres séparés (« rap2024 » → « rap 2024 ») ([Creamy]). Garder les lettres non latines : le nettoyage de 2018 se bornait aux minuscules et au retrait d'une liste de signes de ponctuation ([Ferraro]).
- **Emojis** : un titre fait seulement d'emojis se normalise en retirant les doublons et en triant ([Kelen]) ; Creamy Fireflies a gardé une voie « titre identique » exprès pour eux ([Creamy]). `emoji.demojize` les traduit en mots, en français, espagnol et portugais aussi ([emoji]).
- **Titres génériques** : la fréquence d'un titre prédit mal son utilité, et les titres qui nomment un album, un artiste ou une bande originale donnent les recommandations les plus justes ([Yurekli]). Ne pas tenir de liste de mots : mesurer par titre si le vote bat la popularité en validation, et retomber sur la popularité quand la meilleure similarité est faible [?].
- **Artiste, genre, année, humeur, activité** : aucune équipe n'a cherché à déduire l'intention du titre ([Zamani]) ; BachPropagate s'est contenté de trois drapeaux dans son reclassement (top/best/hits, new/latest, remix) ([BachPropagate], table 1). Le vote sur les titres voisins capte déjà genre, année et activité sans règle écrite [?].
- **Langue et pays** : les marchés clés de Deezer sont la France, le Brésil, l'Allemagne, le Royaume-Uni et les États-Unis ([Deezer-URD]) ; parmi les écoutes étiquetées, 50 % vont à des artistes du pays en France, 40 % en Allemagne, 48 % au Brésil ([Deezer-local]). Une popularité par langue vaut donc mieux qu'une popularité mondiale [?]. La détection de langue se dégrade nettement sous 10 à 20 mots ([langue]) : ne détecter que l'écriture (arabe, cyrillique, latine), et laisser l'encodeur multilingue séparer français, espagnol et portugais. La « popularité par langue » devient alors le vote des playlists dont le titre est dans la même écriture.

## 4. Le titre quand on a aussi des morceaux (60 % du test)

- Mesuré en 2018 : Definitive Turtles n'a rien gagné avec le titre au-delà d'un morceau ([Kelen]). Chez Latte, le groupe « 5 morceaux » passe de 0,270 à 0,271 de NDCG avec le titre, le groupe « 10 morceaux » de 0,259 à 0,263 ([Latte], table 6). Les organisateurs concluent que le titre nuit (type 2 contre type 3), alors que leur tableau montre un gain à 10 morceaux (0,3973 avec titre, 0,3737 sans, chez vl6) ([Zamani]). Ces groupes sont des playlists différentes : l'effet est petit et son signe reste à mesurer chez nous.
- Trois façons de le brancher, de la moins chère à la plus complète :
  1. **Mots du titre comme faux morceaux** dans la matrice playlists × morceaux, pour les mots vus au moins 5 fois : le 2ᵉ du défi Melon 2020 l'a fait ([Melon-2]) ; tous nos modèles de voisinage en profiteraient sans code de plus [?].
  2. **Générateur de candidats** (les morceaux que le reclassement aura le droit de choisir) : Avito réunit les candidats du modèle « morceaux » et du modèle « titres » avant XGBoost ([Zamani]). Utile quand les 10 premiers morceaux viennent du même album et que seul le titre dit le thème [?].
  3. **Variables du reclassement** : vl6 y met le nom de la playlist ([vl6], §2.2) ; BachPropagate, le rang du candidat dans la recherche par titre ([BachPropagate]). À nous : score du vote par titre, rang dans chaque source titre, nombre de jumeaux exacts, meilleure similarité, « le titre contient le nom de l'artiste du candidat ».
- Poids selon le nombre de morceaux visibles : hello world! pèse le titre plus fort sur les playlists courtes ([Zamani]) ; Definitive Turtles trouve 7 % pour le titre et 93 % pour le morceau à 1 morceau ([Kelen]). Grille de départ [?] : 1,0 à 0 morceau ; 0,05 à 0,3 à 1 morceau ; 0 à 0,05 à 10 et 25 morceaux, puis laisser le reclassement décider.

## 5. Titre + premier morceau

- Le morceau porte l'essentiel. Sources à réunir : les playlists qui contiennent ce morceau et celles qui contiennent un morceau du même album, avec comptage ([Creamy], §4.1) ; le voisinage de playlists, meilleur que la cooccurrence morceau à morceau (morceaux souvent rangés ensemble) quand il n'y a qu'un morceau ([KAENEN], fig. 2) ; et, si le morceau est rare chez nous, ses voisins dans l'embedding collaboratif fourni [?].
- Le titre affine : KAENEN mélange le bloc « noms » et le bloc « morceaux » pour ce seul cas ([KAENEN], §3.3) ; chez Definitive Turtles, 7 % de poids au titre rapportent au plus +0,003 de NDCG, lu sur leur figure 2 ([Kelen]).
- Deux pistes mesurées qui ne marchent pas : partir des playlists au titre voisin et favoriser celles qui contiennent le morceau ne fait pas mieux que le titre seul (précision à 10 de 0,173 contre 0,179), et classer les candidats par ressemblance de leur nom avec celui du morceau s'effondre à 0,048 ([EURECOM-26], table 3). Il faut donc partir du morceau, puis pondérer par le titre.
- Cas à part [?] : si le titre contient le nom de l'artiste ou de l'album du premier morceau, la playlist est sans doute mono-artiste : pousser ses autres morceaux (le « coup de pouce album » de Creamy Fireflies améliorait surtout le premier bon résultat, [Creamy], §6.1.3).

## 6. Chercher les mots du titre dans les métadonnées des morceaux

- Mesuré : interroger avec le titre un index fait des **titres des playlists parentes** de chaque morceau donne un rappel à 500 de 0,309 et un NDCG de 0,217 ; le même index fait du nom du morceau, de l'artiste et de l'album donne 0,016 et 0,010, vingt fois moins ([BachPropagate], table 2). Une recherche plein texte dans `song_title`, `artist_name`, `album_title` ne vaut pas son temps.
- Ce qui reste utile : la correspondance **d'entité**. Titre nettoyé égal à un nom d'artiste ou d'album connu → ses morceaux les plus fréquents, comme source de candidats de plus (thèmes les plus sûrs selon [Yurekli]). Garde-fou : ne garder une association « mot du titre → artiste » que si elle se vérifie dans nos playlists d'entraînement, sinon « Air », « Queen » ou « Love » polluent [?].
- `lyrics_extract` : aucune source ne montre un gain à chercher les mots du titre dans les paroles [?]. Usage possible : 500 caractères suffisent à détecter la langue d'un morceau, pour la popularité par langue [?].

## 7. Apport réaliste et test en une heure

- Titre seul : passer de la popularité à un modèle de titre multiplie le NDCG par 2,6 (0,0815 → 0,2083, [vl6]). En 2018 le titre seul vaut 52 % du score moyen de vl6 et le titre + 1 morceau 78 % ([Zamani]). Transposé à un score de tête de 0,180 : environ 0,09 en titre seul contre 0,036 pour la référence, sur 10 % du test, soit **+0,005 au score global** [?].
- Titre + 1 : le titre ajoute environ 1 % ([Kelen]) ; le gain vient du traitement du morceau unique.
- Titre + 10 ou 25 : +0,4 à +1,5 % de NDCG ([Latte]) sur 60 % du test, soit +0,001 global [?].
- Total attendu du chantier titre : **+0,006 à +0,008** [?], l'écart actuel entre le 1ᵉʳ (0,180) et le 2ᵉ (0,172). Plafond plus bas si nos titres sont plus dispersés qu'en 2018.

Protocole (banc `python -m banc evaluer`, un modèle = un fichier dans `track2/src/banc/modeles/`) :
1. 10 min, comptages sur l'entraînement : titres uniques avant et après nettoyage ; part des titres de validation ayant au moins 1 et au moins 5 jumeaux exacts ; répartition des écritures ; part des playlists de validation ayant une quasi-copie dans l'entraînement.
2. 15 min, `titre_exact` (jumeaux + comptage, complété par la popularité) contre `populaires`.
3. 15 min, `titre_ngrammes` (TF-IDF de caractères, 200 titres voisins, vote au carré).
4. 15 min, `titre_semantique` (MiniLM multilingue, puis le modèle statique) et la fusion RRF des trois.
5. 5 min, tableau par tranche (5 jumeaux ou plus, 1 à 4, aucun) : c'est lui qui fixe la cascade. Règle de décision : 80 % de titres avec jumeau ou plus → les étapes 2 et 3 suffisent ; moins de 50 % → l'encodeur et la factorisation des titres passent en tête.

## Ce qu'on fait, dans l'ordre

| # | Action | Temps estimé | Gain attendu et source |
|---|---|---|---|
| 1 | Comptages du protocole (étape 1) | 10 min | aucun point ; choisit la suite |
| 2 | Nettoyage des titres + `titre_exact` | 20 min | NDCG titre seul ×2,6 sur la popularité ([vl6]) ; 97,5 % du meilleur de 2018 ([Zamani]) ; ≈ +0,005 global [?] |
| 3 | `titre_ngrammes` en repli quand il y a moins de 5 jumeaux | 30 min | couvre les titres sans jumeau, comme le repli Levenshtein de [KAENEN] ; ampleur selon l'étape 1 |
| 4 | Factorisation des titres (ALS d'`implicit` ou `TruncatedSVD`, [sklearn-svd]) mélangée à poids 0,5 | 45 min | +4 % de NDCG sur l'appariement seul ([KAENEN]) |
| 5 | `titre_semantique` (MiniLM multilingue sur carte, modèle statique en comparaison), fusion RRF | 45 min | filet pour traductions et synonymes ; seul et à 66 propositions, deux à trois fois plus faible qu'un encodeur appris sur les playlists ([EURECOM-26]) |
| 6 | Titre + 1 : playlists du morceau, de son album, voisins, pondérés par le titre (grille 0,05 à 0,3) | 40 min | le morceau fait +50 % de NDCG sur le titre seul ([Zamani]) ; le titre +1 % ([Kelen]) |
| 7 | Variables « titre » et 100 candidats « titre » dans le reclassement ; mots du titre en faux morceaux | 1 h | +0,4 à +1,5 % de NDCG sur 60 % du test ([Latte]) |
| 8 | Entités : titre égal à un artiste ou un album | 30 min | thèmes les plus sûrs ([Yurekli]) ; non chiffré [?] |

Non retenu : réentraîner l'encodeur à la manière d'EURECOM (l'étape 4 apprend le même lien titres-morceaux en quelques minutes), réseau sur les lettres, grand modèle de langage, recherche plein texte dans les noms de morceaux.

## Pièges

- **2018 flatte le « titre identique »** : ses playlists ont été choisies pour partager leur titre ([Niedek]). Ne rien promettre avant l'étape 1.
- **Le banc ne garde que les playlists de 35 morceaux et plus** (`masquage.py`) ; les vraies playlists « titre seul » du test peuvent être plus courtes [?]. Rejouer les modèles de titre aussi sur des playlists de 10 à 34 morceaux.
- **Bruit** : 702 playlists par scénario donnent une incertitude de l'ordre de ±0,006 sur le score du scénario [?]. Un modèle de titre n'a pas besoin des morceaux : le noter sur les 7 000 playlists de validation, toutes masquées en entier, et comparer deux modèles sur les mêmes playlists.
- **Classement public** : il ne porte que sur une partie du test, donc sur une fraction des 702 titres seuls. Un gain de 0,005 global ne s'y lit pas de façon fiable ; se fier au banc.
- **Fuite** : l'index des titres se construit sur `validation.entrainement`, jamais sur tout le train ; les modèles de 2018 sur-apprenaient les titres vus ([Zamani]). Compter aussi les quasi-copies (même titre, mêmes morceaux) : si elles existent dans le test, c'est un signal réel ; si elles n'existent qu'entre validation et entraînement, le banc ment [?].
- **Nettoyage trop agressif** : une règle de nettoyage limitée aux lettres sans accent efface l'arabe, le cyrillique et les emojis, et transforme ces titres en chaîne vide, donc en faux jumeaux entre eux.
- **Encodeurs** : oublier « query: » avec e5 dégrade les vecteurs ([e5]) ; LaBSE est réglé pour rapprocher des traductions ([ST-modeles]) ; gte-multilingual-base demande du code distant à l'installation [?]. Mettre le cache Hugging Face sur `E:` (variable d'environnement `HF_HOME`), `C:` n'a que 32 Go libres.
- **Textes de trois mots** : la saturation de BM25 est faite pour des documents longs ([Yilmazel]), préférer cosinus TF-IDF ou comptage ; la détection de langue y est peu fiable ([langue]), s'en tenir à l'écriture.
- **Scénario** : un titre absent peut arriver vide, nul ou fait d'espaces [?] ; décider du scénario sur le titre nettoyé et le nombre de morceaux.
- **Temps** : huit étapes font près de cinq heures pour +0,006 à +0,008 [?]. Si le reclassement principal n'est pas encore en place, s'arrêter après l'étape 3 et y revenir.

[Zamani]: https://arxiv.org/html/1810.01520v2
[vl6]: https://www.cs.toronto.edu/~mvolkovs/recsys2018_challenge.pdf
[Creamy]: https://arxiv.org/pdf/2010.06233
[KAENEN]: https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf
[Kelen]: https://eprints.sztaki.hu/9560/1/Kelen_1_30347064_ny.pdf
[Latte]: https://arxiv.org/pdf/1808.04288
[hello]: https://github.com/hojinYang/spotify_recSys_challenge_2018
[Niedek]: https://www.cs.ru.nl/masters-theses/2018/T_van_Niedek___Random_walk_with_restart_for_automatic_playlist_continuation_and_query-specific_adaptations.pdf
[BachPropagate]: https://arxiv.org/pdf/1807.08061
[Ferraro]: https://arxiv.org/html/1901.00450v1
[Yurekli]: https://link.springer.com/article/10.1007/s12652-020-02777-3
[EURECOM-26]: https://www.eurecom.fr/publication/9010/download/data-publi-9010.pdf
[Yilmazel]: https://oz03-hub.github.io/public/papers/coldstartmpd.pdf
[Melon-2]: https://github.com/JunsolKim/kakao-arena-melon-ysocio13
[HF-statique]: https://github.com/huggingface/blog/blob/main/static-embeddings.md
[MiniLM]: https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2
[e5]: https://huggingface.co/intfloat/multilingual-e5-small
[bge-m3]: https://huggingface.co/BAAI/bge-m3
[gte]: https://huggingface.co/Alibaba-NLP/gte-multilingual-base
[statique]: https://huggingface.co/sentence-transformers/static-similarity-mrl-multilingual-v1
[potion]: https://huggingface.co/minishlab/potion-multilingual-128M
[potion-scores]: https://minish.ai/packages/model2vec/results/
[ST-modeles]: https://sbert.net/docs/sentence_transformer/pretrained_models.html
[ST-vitesse]: https://sbert.net/docs/sentence_transformer/usage/efficiency.html
[sklearn-ngrammes]: https://scikit-learn.org/stable/modules/feature_extraction.html
[sklearn-svd]: https://scikit-learn.org/stable/modules/generated/sklearn.decomposition.TruncatedSVD.html
[bm25s]: https://github.com/xhluca/bm25-benchmarks
[rapidfuzz]: https://rapidfuzz.github.io/RapidFuzz/Usage/process.html
[RRF]: https://cormack.uwaterloo.ca/cormacksigir09-rrf.pdf
[emoji]: https://carpedm20.github.io/emoji/docs/index.html
[Deezer-URD]: https://www.deezer-investors.com/wp-content/uploads/2026/04/DZR2025_URD_EN_PDF_MEL_26_04_29.pdf
[Deezer-local]: https://dl.acm.org/doi/fullHtml/10.1145/3640457.3688065
[langue]: https://mbrenndoerfer.com/writing/language-identification-models-multilingual-code-switching
