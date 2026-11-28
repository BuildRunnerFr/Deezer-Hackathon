# X11 · Ce que la musique et les playlists ont de propre, et ce qu'il reste à prendre

29 nov. 2026, nuit. Décision débloquée : quelles techniques propres à la musique et aux playlists ajouter cette nuit à la chaîne du track 2. Lecture seule : rapports A, RC3, H1, F, B, X9, F1, J1, `etat/candidats.md`, modules `banc/modeles/`, `banc/arbitre/` (`variables.py`, `pile.py`, `signaux_table.py`, `paires.py`) et `banc/signaux.py`, `banc/oeuvres.py`. Recherche web en coréen et en anglais, code des solutions Melon téléchargé et lu (rien exécuté). Aucun calcul, aucun fichier de code touché. `[?]` = non vérifié à la source.

## Mots
- **Graine** : un morceau visible de la playlist à compléter.
- **Pseudo-morceau** : un mot du titre (ou une étiquette) traité comme un morceau de plus dans la matrice playlists × morceaux. Deux playlists qui partagent ce mot se ressemblent alors, même sans morceau commun.
- **ALS** (moindres carrés alternés) : factorisation qui donne à chaque playlist et à chaque morceau un petit vecteur de goût. Le produit des deux vecteurs prédit la présence du morceau.
- **Confiance** (dans l'ALS implicite) : le poids donné à une case « présent » de la matrice. Plus il est haut, plus le modèle doit la respecter.
- **Repondération discriminante** : pour chaque playlist, un petit classifieur apprend quelles graines représentent vraiment la playlist et lesquelles sont des intruses. Les graines utiles pèsent ensuite plus dans le vote.
- **Points hors union** : part des cachés qu'une nouvelle source trouve alors qu'aucune de nos sources ne les a dans ses 300 premiers. Le seuil d'écriture de la session Candidats est de +1 à +3 points.
- **AUC dans les tranches** : la chance qu'un caché batte un non-caché de même rang approximatif. Barème F1 : 0,55 vaut environ +0,002 au score, et 0,52 presque rien.

## Version simple
On s'attendait à trouver chez les spécialistes de la musique (Melon, Deezer, Spotify) des astuces que les généralistes n'ont pas : enchaînements de tempo, ordre des pistes d'album, invités, remasters, saisons, bandes originales. Presque tout est déjà chez nous, ou a été mesuré mort. Les signaux audio, les invités, les versions et l'époque ne trient pas mieux qu'une pièce truquée à 52 % (F1). Les gestes propres aux albums et aux artistes coûtent des points quand on les force (J1). La recherche le dit aussi : sur des playlists réelles, caler le tempo fait perdre 6 % de bonnes réponses ([Jannach et al. 2015](https://web-ainf.aau.at/pub/jannach/files/Conference_RecSys2015_2.pdf), tableau 6).

Il reste deux gestes jamais tentés, tous deux issus du défi Melon 2020 :
1. le titre mis en pseudo-morceaux **dans l'ALS**, avec une confiance qui monte pour les morceaux rares (3ᵉ place) ;
2. la repondération des graines par un classifieur propre à chaque playlist (2ᵉ place).

Les deux sont petits : de 0 à +0,0005 au global, d'après les gains publiés. Aucune technique musicale ne promet +0,002. Le levier mesuré reste la profondeur des candidats (`voisins_1000`, +3,49 points hors union) et la moyenne de juges (X9).

## 1. Kakao Arena « Melon Playlist Continuation » 2020
Le défi : 786 équipes, compléter 100 morceaux et 10 étiquettes par playlist, d'avril à juillet 2020 ([Ferraro et al. 2021](https://arxiv.org/abs/2102.00201)). Palmarès d'après la page officielle, relayé par un moteur de recherche (`arena.kakao.com` refuse la connexion depuis ici) `[?]` :
- 1ᵉʳ : 딥린이들 (« les débutants du deep learning ») ;
- 2ᵉ : 연대사회13 (ysocio13) et hics ;
- 3ᵉ : 거위, 추천시스템의미래 et 멜론이 체질.

| Place | Code | Ce qu'il fait exactement (lu dans le code) | Ce qui se transpose | Chez nous |
|---|---|---|---|---|
| 1ʳᵉ, 딥린이들 | **Introuvable** (GitHub, presse coréenne, forum : rien) `[?]` | — | — | — |
| 2ᵉ, ysocio13 | [JunsolKim/kakao-arena-melon-ysocio13](https://github.com/JunsolKim/kakao-arena-melon-ysocio13), `preprocess.py`, `inference.py` | (a) Voisinage morceau-morceau à la HAIR : α = 0,9 (puissance de la popularité), β = 0,7 (poids des playlists courtes), θ = 0,99 ; les étiquettes et les mots du titre vus 5 fois ou plus sont des pseudo-morceaux. (b) Pour chaque playlist, un `LinearSVC` est appris sur tous les morceaux. Variables : la ressemblance du morceau à chaque graine. Cible : 1 si le morceau est une graine. Régularisation C = 0,4 + (100 − nb graines) × 0,0055, bornée à [0,2 ; 1]. Sa sortie remplace le score. (c) Les playlists sans graine reçoivent les plus populaires de leur mois de mise à jour. Score : NDCG morceaux 0,3212 ; 40 Go, 2 à 3 h | (a) Déjà. (b) **Jamais tenté** : X9 n° 6 le décrit comme un classifieur sur les vecteurs Deezer. Le code montre autre chose : le modèle apprend **le poids de chaque graine**. (c) Déjà (cohorte) | (a) `cooccurrence.py` (α = 0,9), `mots_titre.py`. (c) Cohorte, +0,72 point hors union, sous le seuil (`etat/candidats.md`) |
| 3ᵉ ex æquo, 멜론이 체질 | [jjun0127/MelonRec](https://github.com/jjun0127/MelonRec), `recommender.py` | Voisines de la playlist par trois vecteurs : un auto-encodeur des morceaux et étiquettes, le même avec le genre, et un word2vec du titre (découpé par SentencePiece). Une cooccurrence est ensuite comptée **à l'intérieur des voisines** : pour chaque graine s, |voisines contenant s et t| / |voisines contenant s|. Elle est multipliée par la ressemblance de la voisine et par son rang inversé ; les morceaux fréquents valent ×4. Les morceaux sortis après la date de mise à jour de la playlist sont retirés. 5ᵉ au public | Coupe des sorties postérieures : déjà, en variable. Cooccurrence locale aux voisines : variante de `voisins`, non tentée | Année estimée `g_annee_ecart`, `h_ep_*`. Le filtre dur par l'année du titre a été mesuré à −0,0002 (F1, `tx_epoque_titre`) |
| 3ᵉ, attribution incertaine `[?]` | [ksj0622/kakao-arena-melon](https://github.com/ksj0622/kakao-arena-melon), `train.py`, `inference.py` | **Une seule ALS** (`implicit`, réglages par défaut). Matrice : playlists × (morceaux + étiquettes + mots du titre). Les mots sont découpés par l'analyseur Khaiii et gardés seulement s'ils sont des étiquettes connues. Confiance par tranche de popularité : 120 pour les 50 morceaux les plus fréquents, 200 au-delà du 2 000ᵉ. Les étiquettes suivent l'inverse : 100 pour les 50 premières, 10 pour la traîne. Les playlists du test sont dans la matrice d'apprentissage | Le titre dans l'ALS, et la confiance qui monte pour les morceaux rares | **Non** : notre `als.py` ne voit pas le titre (« les lignes sans aucun morceau retenu ne reçoivent rien (titre seul) ») et pondère en BM25 |
| Autres | [RecoEncoder](https://github.com/dohnlee/RecoEncoder) (auto-encodeur puis XGBoost), [Music_RecSys](https://github.com/HyunLee103/Music_RecSys) | — | Couvert par X9 n° 7 | — |

Ce que Melon avait et que nous n'avons pas : des étiquettes posées par les auteurs, une date de mise à jour par playlist, une date de sortie et un genre par morceau. Leurs astuces de date tiennent grâce à ces champs. Nous n'avons qu'une année estimée (H1, H3).

## 2. Défi AIcrowd « Spotify Million Playlist Dataset », rouvert depuis 2020
Rien de neuf depuis le relevé du rapport B (§ 6, 28 nov.). Deux équipes sont premières ex æquo à 0,3858 de NDCG, au niveau du code public du 4ᵉ de 2018. Aucune méthode n'est déclarée, et personne n'a dépassé le vainqueur de 2018 (0,3946). Les articles récents qui utilisent le MPD sortent du format du défi :
- [FusID, 2026](https://arxiv.org/html/2601.08764v1) : identifiants sémantiques, prédiction du morceau suivant ;
- [Shashaani 2025](https://repositum.tuwien.at/bitstream/20.500.12708/223057/1/Shashaani-2025-Towards%20Playlist%20Continuation%20Through%20Large-Scale%20Context%20...-vor.pdf) : séquences, 0,093 de NDCG@50.

Rien à reprendre cette nuit.

## 3. Deezer et Spotify : ce qui marche chez eux en production
| Travail | Ce qui marche chez eux | Chez nous |
|---|---|---|
| Deezer, RTA (transformer sur les 10 derniers morceaux), [SIGIR 2023](https://arxiv.org/abs/2304.09061) | Bat le voisinage dès 3 graines ; +70 % d'ajouts en production | Déjà : `deuxtours`, GPU3 (fermé) |
| Deezer, Track Mix, [RecSys 2023](https://arxiv.org/abs/2307.03045) : voisins d'un morceau dans l'espace Mix-SVD | Le mix d'un titre | Déjà : `cos_*`, `h_cos_*`, `vecteurs_propages` |
| Deezer, cohérence de la moyenne des vecteurs, [2023](https://arxiv.org/pdf/2308.12767v2.pdf) | La moyenne retrouve mal ses propres morceaux | Déjà : max et top 3 en plus de la moyenne |
| Deezer, nouveautés à froid (CF-Cold-Start), [ECIR 2024](https://arxiv.org/abs/2401.02827) | Prédit le vecteur d'un album neuf à partir de ses métadonnées, rafraîchi toutes les 4 h | Peu utile : Deezer nous donne déjà des vecteurs. Les cachés de compte 0 dans la vue (12,6 % des cachés manquants) passent par `vecteurs_propages` et le rapport O1 |
| Deezer, démarrage à froid semi-personnalisé, [KDD 2021](https://arxiv.org/abs/2106.03819) : un nouvel utilisateur est rangé dans un groupe, et reçoit ce que le groupe écoute | Nouveaux utilisateurs | Déjà sous une autre forme : familles de titres (`T`), types de playlist (`g_type`) |
| Deezer, Text2Playlist, [2025](https://arxiv.org/abs/2501.05894) : un LLM tire genre et humeur de la demande, puis on filtre | Requêtes texte | Déjà essayé : lecteurs IA à +0,0000 (RC3), étiquette plus large +0,0006 (T) |
| Spotify, Text2Tracks, [2025](https://arxiv.org/abs/2503.24193) ; identifiants sémantiques, [2025](https://arxiv.org/html/2507.18800v1) | Une demande en texte devient des identifiants de morceaux, sur données internes | Trop lourd pour une nuit ; même famille que les lecteurs IA, mesurés nuls |

Chez Deezer et chez Spotify, la production repose sur des vecteurs appris sur les cooccurrences, puis un modèle de séquence ou un voisinage. Nous avons les deux. Aucune de ces équipes ne publie d'astuce de tempo, de tonalité ou d'album pour compléter une playlist.

## 4. Les signaux propres à la musique
| Signal | Ce qu'on a dans les données | Ce que dit la recherche | Chez nous | Verdict |
|---|---|---|---|---|
| Transitions : tempo, tonalité, énergie | Ni tempo ni tonalité. Seulement le vecteur audio (1 024 nombres, ramenés à 64 par ACP) | [Jannach 2015](https://web-ainf.aau.at/pub/jannach/files/Conference_RecSys2015_2.pdf), 3 jeux de playlists. Ajouter tempo ou volume au voisinage : de .095 à .099 ou .101 de taux de réussite à 100 (AotM), rien ailleurs. Réordonner pour coller au tempo : −6 % de taux de réussite. L'ordre compte peu ([Vall 2019](https://link.springer.com/article/10.1007/s13735-019-00169-8)) | `g_cos_audio`, `g_audio_homog`, `h_aud_*` ; F1 : `au_*` de 0,494 à 0,503 | **Mort**, ne pas rouvrir |
| Cohérence d'album et ordre des pistes | Pas de numéro de piste, mais l'ordre se lit dans les playlists | AlbumBoost +0,0011 et TailBoost +0,0015 de NDCG à 500 ([Creamy, rapport A § 5](https://ar5iv.labs.arxiv.org/html/2010.06233)) | Sources `album`, `suites`, `jumeaux` ; variables `part_album`, `album_dernier`, `h_album_budget`. J1 : remonter l'album en cours, de −0,0007 à −0,0039 | **Déjà** |
| Versions, remasters, live | Titres et albums | — | `oeuvres.py`, `voisins_oeuvre`, `version_*`. « Autres éditions » : +0,62 point hors union. Une seule version par œuvre : −0,0014 | **Déjà** |
| Artistes invités (« feat. ») | Dans les titres | — | `tx_lien_artiste` 0,500 (F1) ; graphe des invités : +0,000 (A4) | **Mort** |
| Succès des artistes voisins (CAGH : les plus grands succès des artistes souvent réunis avec les nôtres, [Bonnin et Jannach 2014](https://dl.acm.org/doi/10.1145/2652481)) | Oui | Ligne de base forte : .334 contre .324 pour le voisinage sur Last.fm (Jannach 2015, tableau 3) | `artiste_vote` (+0,64 point hors union), catalogue des artistes visibles (+0,58) | **Déjà** |
| Diversité des artistes calée sur le début | Oui | Caler la diversité : +28 % de réussite sur AotM (Jannach 2015, tableau 6) | Plafond par artiste : −0,0002 [−0,0004 ; −0,0001] (J1) | **Mesuré négatif** |
| Saisonnalité | Aucune date de playlist ; la saison n'est que dans le titre (« noël ») | Spotify mesure des cycles journaliers et saisonniers d'écoute, pas de playlist | Familles de titres (T), source `titre` | **Déjà** par le titre ; rien d'autre possible |
| Époque et sorties postérieures | Année estimée (H1, H3) | MelonRec retire ce qui sort après la mise à jour | `g_annee_ecart`, `h_ep_*` ; cohorte +0,72 point ; filtre par l'année du titre −0,0002 | **Déjà** |
| Bandes originales, compilations | Titres d'album | — | Source `album` ; exemples BO dans A2 | **Déjà** |

## 5. Le tableau, classé par gain / coût
Gains **supposés**, tirés des gains publiés et de nos mesures voisines. Coûts : temps de machine, mémoire au pic (le PC a de 1 à 4 Go libres).

| # | Technique | Source | Gain publié | Pourquoi ça paierait ici | Coût cette nuit | Mesure qui tranche |
|---|---|---|---|---|---|---|
| 1 | **Titre en pseudo-morceaux dans l'ALS, confiance plus forte pour les morceaux rares** (à faire, greffe de l'ALS en cours) | Melon 3ᵉ ([train.py](https://github.com/ksj0622/kakao-arena-melon/blob/master/train.py)) ; KAENEN 2018, ALS titres × morceaux mêlée 50/50 au titre exact ([rapport A § 4](https://web-ainf.aau.at/pub/jannach/files/Workshop_RecSys_Challenge_2018.pdf)) | KAENEN : titre seul 0,215 → 0,223 de NDCG (+4 % relatif). Melon : non chiffré | Aujourd'hui notre ALS ne rend **rien** en titre seul et presque rien en titre + 1. Les colonnes de mots existent déjà (`mots_titre.jetons`, utilisées par `voisins`). C'est la seule factorisation des titres jamais mesurée : RC3 a testé comptages et voisins, pas une factorisation | 20 à 30 lignes dans `als.py`, plus `recalculate_user=True` pour les lignes sans morceau. Un apprentissage de l'ALS par vue, quelques minutes `[?]`, moins de 2 Go. Attendu : +0,002 à +0,004 sur titre seul et titre + 1, soit **0 à +0,0005** au global | Score de la source `als_titre` seule sur V en titre seul, contre `titre` (0,1004). Puis points hors union (porte +1). Puis la greffe habituelle (AUC dans les tranches, 0,52) |
| 2 | **Repondération discriminante des graines** (à faire) | Melon 2ᵉ ([inference.py](https://github.com/JunsolKim/kakao-arena-melon-ysocio13/blob/master/inference.py)) ; HAIR, 6ᵉ en 2018 (Zhu et al., [code](https://github.com/LauraBowenHe/Recsys-Spotify-2018-challenge)) | Non chiffré `[?]` (article HAIR introuvable en texte). Le 2ᵉ de Melon n'a que ce modèle : NDCG 0,321 | Elle vise les playlists à graines mêlées (fourre-tout, H1 type 10) : une graine intruse tire aujourd'hui `cooc` vers son monde. Elle diffère de `voisins_decorr`, qui a perdu : on n'enlève pas la redondance entre graines, on baisse les graines que les autres ne confirment pas. Limite : E3 et F1 ont trouvé des signaux de paire plats ; ici la source peut changer la composition des 300 premiers | Classifieur linéaire par playlist sur environ 1 300 candidats et 25 graines au plus : quelques ms chacun, 5 à 10 min pour V, moins de 1 Go. 1 h de code. Attendu : **0 à +0,0005** | Score de `cooc_disc` sur V contre `cooc` (0,1515). Puis points hors union. Puis AUC dans les tranches de son score (porte 0,53) |
| 3 | Cooccurrence comptée à l'intérieur des voisines (non tentée) | MelonRec ([recommender.py](https://github.com/jjun0127/MelonRec/blob/master/recommender.py), § 3-1) | Non chiffré ; 5ᵉ au public | Elle croise les deux meilleures sources, `voisins` et `cooc`. Mais le juge reçoit déjà les deux scores et peut faire ce croisement lui-même | 1 h de code, minutes de calcul. Attendu : **0 à +0,0003** | AUC dans les tranches (porte 0,53) |
| 4 | Plus populaires du mois de mise à jour | Melon 2ᵉ (`preprocess.py`) | — | Notre équivalent est la cohorte | — | **Déjà** : +0,72 point, sous le seuil |
| 5 | Calage du tempo, du volume, de la diversité d'artistes | Jannach 2015 | Tempo −6 %, artistes +28 % (AotM) | Mesuré négatif chez nous (J1, F1) | — | **Fermé** |
| 6 | Transformer, Text2Tracks, identifiants sémantiques, FusID | Deezer, Spotify, UCSD | — | Couvert ou trop lourd | — | **Fermé** (GPU3, RC3, N) |

## Ce que je recommande
1. **N° 1, à greffer sur l'ALS en cours** : c'est la même chaîne avec une matrice élargie, et elle comble un trou réel (ALS muette en titre seul). Se contenter de cette porte : si la source seule ne dépasse pas `titre` en titre seul, on arrête.
2. **N° 2, en parallèle, si une place « lourd » se libère** : c'est le seul geste du podium Melon qui n'a pas d'équivalent chez nous.
3. Ne rouvrir aucun signal audio, ni l'album, l'artiste invité, la saison ou le tempo. La recherche et nos mesures disent la même chose.
4. Pour un gain sûr cette nuit, la musique n'est pas le levier. Restent la profondeur (`voisins_1000` dans l'union du juge) et la moyenne de juges (X9 n° 1 à 3).

## Limites
- Le code de la 1ʳᵉ place Melon est introuvable. Le palmarès vient d'un extrait de moteur de recherche, la page officielle étant injoignable d'ici.
- `ksj0622/kakao-arena-melon` ne donne pas son rang dans son README. Le lien avec l'une des trois 3ᵉ places n'est pas vérifié.
- L'article HAIR sur la repondération n'a pas été trouvé en texte : son gain propre est inconnu.
- Tous les gains du tableau sont supposés. Seules nos mesures citées (F1, J1, `etat/candidats.md`, RC3) sont vérifiées, et elles l'ont été par leurs auteurs, pas rejouées ici.
- Code Melon téléchargé dans le dossier temporaire de session (`scratchpad\x11\`), lu sans être exécuté.
