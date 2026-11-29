# H. Concours récents et stratégie de classement (track 2)

Décision débloquée : quelles recettes de concours reprendre, et comment jouer un classement à une soumission par heure dont le verdict tombe sur une partie cachée. Complète `reports/terrain-4-track2-etat-de-lart.md` sans le répéter. Recherche du 28 nov. 2026. Un lien par affirmation ; `[?]` = non vérifié ou déduction ; `[calcul]` = calculé ici. Les chiffres du §4 sortent d'une simulation, pas d'une mesure.

## 0. Version simple
Un concours de recommandation ressemble à un concours de pêche. On jette d'abord beaucoup de filets bon marché pour être sûr que le bon poisson est dedans (les candidats), puis on trie la prise avec soin (le reclasseur). Les gagnants de 2022-2023 n'ont pas de filet secret : ils ont vingt variantes du même filet et une balance fiable chez eux (la validation locale), si fiable qu'ils regardent à peine le tableau d'affichage. Notre tableau d'affichage est une petite balance qui tremble : elle sert à vérifier qu'on n'a pas envoyé le mauvais fichier ; les choix se font sur la balance de la maison.

## 1. OTTO (Kaggle, 2022-2023), le concours le plus proche du nôtre
Tâche : prolonger une session d'achats tronquée, score = rappel sur 20 propositions. Vocabulaire : une **matrice de co-visitation** compte, pour chaque paire d'articles, le nombre de sessions qui les contiennent tous les deux (chez nous : le nombre de playlists qui contiennent les deux morceaux) ; les **candidats** sont les quelques centaines de morceaux plausibles qu'on en tire ; le **reclasseur** est un modèle d'arbres boostés (des centaines de petits arbres de décision additionnés : LightGBM, XGBoost, CatBoost) qui remet ces candidats dans le bon ordre.

| Rang | Candidats par session | Reclasseur | Ce qui a compté |
|---|---|---|---|
| 1er | ~1 200 | LGBMRanker seul 0,604 ; neuf moyennés 0,605 | co-visitations en plusieurs versions (poids, période), appliquées plusieurs fois de suite (voisins de voisins), plus un réseau de neurones ; ~200 variables, 100 gardées ([OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)) |
| 2e | repris d'un coéquipier | XGBoost et CatBoost sur GPU | 20 à 30 matrices recalculées en 2 min avec cuDF (un pandas qui tourne sur la carte graphique) ; chaque variable est une façon de pondérer les paires : nombre, écart de temps, écart de position ([OTTO 2e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/sos3-2nd-place-solution-onodera-part)) |
| 3e (part de C. Deotte, 15e en solo) | 100 par cible | XGBoost, 0,601 seul | des centaines de matrices essayées, 20 gardées sur validation locale ; les mêmes candidats triés par des règles écrites à la main donnent 0,590 ([dépôt Deotte](https://github.com/cdeotte/Kaggle-OTTO-Comp), [synthèse Lukan](https://lukan217.github.io/2023/02/12/Kaggle%20Otto%E6%8E%A8%E8%8D%90%E7%B3%BB%E7%BB%9F%E6%AF%94%E8%B5%9BTOP%E6%96%B9%E6%A1%88%E6%80%BB%E7%BB%93/)) |
| 9e | 180 en moyenne, 10 × √(longueur de la session) | un seul modèle, 0,602 | 14 variantes d'item-item pour les candidats, 59 pour les variables ; garder plus de 200 voisins par article n'apporte rien ([OTTO 9e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602)) |
| 14e | ~100 | LGBMRanker ; les versions binaires et CatBoost YetiRank font moins bien | 291 variables, « aucune variable miracle », voisins à 3 sauts ; son regret : trop peu de candidats, il en aurait fallu 150 à 200 ([OTTO 14e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/luftschloss-16th-place-solution-association-x-user)) |

- De 100 à 1 200 candidats, on passe de 0,601 à 0,604 : la quantité de candidats rapporte moins de 1 % ([dépôt Deotte](https://github.com/cdeotte/Kaggle-OTTO-Comp), [OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)).
- Ablation du 1er (on retire une brique, on remesure) sur un score de 0,588 : sans co-visitation −0,005, sans réseau −0,005, sans variables d'article −0,0035, sans variables de session −0,0002. Une fois que le reclasseur a plusieurs sources, chacune pèse moins de 1 % ([OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)).
- Passer des règles à la main au reclasseur appris : +0,011 (0,590 → 0,601) ([synthèse Lukan](https://lukan217.github.io/2023/02/12/Kaggle%20Otto%E6%8E%A8%E8%8D%90%E7%B3%BB%E7%BB%9F%E6%AF%94%E8%B5%9BTOP%E6%96%B9%E6%A1%88%E6%80%BB%E7%BB%93/), [dépôt Deotte](https://github.com/cdeotte/Kaggle-OTTO-Comp)).
- Rythme : le 1er teste chaque idée sur 5 % des données et valide sur 10 % d'autres, avec une corrélation « presque parfaite » entre score local et classement ([OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)).
- Les similarités entre sessions n'ont rien donné au 2e, mais un kNN de sessions a bien marché pour le 10e, qui le dit dans le même fil ([OTTO 2e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/sos3-2nd-place-solution-onodera-part)).
- La partie visible des sessions de test entre aussi dans les matrices ([OTTO 116e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/hidehisa-arai-116th-place-write-up)).

**Ce qu'on reprend pour les playlists.**
1. Une famille de co-occurrences au lieu d'une seule : (a) toutes les paires d'une playlist, pondérées par 1/√longueur ([OTTO 9e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602)) ; (b) paires proches seulement, poids qui décroît avec l'écart de position ([OTTO 2e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/sos3-2nd-place-solution-onodera-part)) ; (c) « morceau suivant », orientée ([dépôt Fedorov](https://github.com/Fedorov-Artem/kaggle_OTTO)) ; (d) normalisée par √(fréquence de i × fréquence de j) ([OTTO 9e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602)) ; (e) au niveau artiste et album, comme NVIDIA sur la marque des produits ([NVIDIA, KDD Cup 2023](https://www.youtube.com/watch?v=IECznzY_Ko4)). Chaque matrice sert deux fois : source de candidats, puis variable du reclasseur par son score et son rang ([OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)).
2. Additionner les voisins des morceaux fournis en pesant plus les derniers : le poids 1/(rang+1) a donné +10 % de rappel et +30 % de précision au 2e de la Yandex Cup, sur de la musique ([Yandex Cup 2e](https://github.com/greenwolf-nsk/yandex-cup-2022-recsys)). Pour le scénario « 25 au hasard », poids égaux [?].
3. 200 à 300 candidats par playlist, davantage quand il y a plus de morceaux fournis ([OTTO 9e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/apolo-9th-place-solution-single-model-lb-0-602)). Mémoire : 300 candidats × 30 000 listes × 50 variables en float32 ≈ 1,8 Go [calcul].
4. Garder tous les positifs et un échantillon des négatifs : 5 à 40 % chez le 1er d'OTTO ([OTTO 1er](https://www.kaggle.com/competitions/otto-recommender-system/writeups/mrkmakr-1st-place-solution)), 30 % à la Yandex Cup ([Yandex Cup 2e](https://github.com/greenwolf-nsk/yandex-cup-2022-recsys)).
5. GPU : XGBoost s'installe par pip sous Windows avec le GPU (`device="cuda"`) ([doc XGBoost](https://xgboost.readthedocs.io/en/latest/install.html)). cuDF passe par WSL2 et recommande 16 Go de mémoire graphique ([doc RAPIDS](https://docs.nvidia.com/datascience/install/)) : avec 8 Go, les matrices se calculent sur le processeur (matrices creuses, 20 fils) et le GPU reste au reclasseur [?].
6. Réglages du 2e de la Yandex Cup, fixés une fois sur un échantillon et jamais retouchés avec profit : lambdarank (une perte qui optimise directement l'ordre de la liste), pas 0,04, 60 % des colonnes et des lignes par arbre, ~600 arbres ([Yandex Cup 2e](https://github.com/greenwolf-nsk/yandex-cup-2022-recsys)).

## 2. H&M (Kaggle, 2022)
- 1er : « la génération de candidats est la clé ». 100 candidats par client et, au début, un seul indicateur : le nombre de bonnes réponses présentes dans ces 100. Les variables sont construites stratégie par stratégie (chaque source laisse son score). Texte et images n'ont rien apporté. Un LightGBM seul 0,0367, douze modèles 0,0371 ([H&M 1er](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/senkin13-30crmnsia-1st-place-solution)).
- 9e : entraîne sur 200 candidats, prédit sur 400 ; classifieur et lambdarank se valent ; score local 0,0363 contre 0,0310 au public, les deux évoluant ensemble ([H&M 9e](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/saber-9th-place-solution)).
- 13e : trois reclasseurs nourris par des candidats différents ; le gain de l'ensemble vient de cette diversité ([H&M 13e](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/pksha-don-t-let-recommend-13th-place-solution)).
- Le classement public ne portait que sur 5 % du test ([mémoire Polimi](https://www.politesi.polimi.it/bitstream/10589/204133/1/Master_Thesis_With_Summary_Arcangelo-Pisa.pdf)) ; le 1er décrit pourtant une corrélation stable entre local et public ([H&M 1er](https://www.kaggle.com/competitions/h-and-m-personalized-fashion-recommendations/writeups/senkin13-30crmnsia-1st-place-solution)).
- À reprendre : mesurer le **rappel des candidats** (part des morceaux cachés présents dans les 300) par scénario avant d'écrire le reclasseur, qui ne peut pas remonter un morceau absent de sa liste.

## 3. Les autres concours
| Concours | Idées rentables | Pour nous |
|---|---|---|
| KDD Cup 2023, Amazon, 1er (NVIDIA) ([NVIDIA, KDD Cup 2023](https://www.youtube.com/watch?v=IECznzY_Ko4)) | plus proches voisins sur des vecteurs de produits déjà calculés, sans entraînement ; 60 à 70 sources fusionnées par moyenne pondérée des rangs avant le reclasseur : +0,01 ; co-visitations sur les attributs (marque) | les vecteurs collaboratifs Deezer sont fournis : voisins du dernier morceau et de la moyenne des morceaux, en candidats et en variable |
| RecSys 2022, Dressipi, 3e (NVIDIA) ([article](https://doi.org/10.1145/3556702.3556821)) | chaque session retronquée de plusieurs façons : 5 à 10 fois plus de données ; kNN de sessions comme base solide ; au 2e étage, ne garder que les candidats proposés par au moins 2 sources, et donner le plus gros poids au mélange le plus simple, celui qui surajuste le moins | masquer chaque playlist de plusieurs façons pour nourrir le reclasseur |
| même concours, équipe sur portables ([article](https://dl.acm.org/doi/pdf/10.1145/3556702.3556845)) | 24 item-item, 24 user-user, RP3beta et 10 LGBMRanker moyennés, sur portables et ressources gratuites : 0,1994 quand le 1er fait 0,2160 ([Layer 6](https://www.cs.toronto.edu/~cheng/assets/pdf/recsys2022_challenge.pdf)) | beaucoup de variantes simples compensent une petite machine |
| RecSys 2024, EB-NeRD, 1er ([article](https://doi.org/10.1145/3687151.3687160)) | ré-entraîner en incluant la période de validation : +0,010 à +0,012 d'AUC ; pseudo-étiquetage (ajouter le test étiqueté par son propre modèle) ; empilement à 3 étages | voir §7 ; le reste dépasse notre budget |
| RecSys 2025 ([bilan](https://dl.acm.org/doi/10.1145/3705328.3748172)) | fuite : l'ordre des clients dans le fichier trahissait la réponse, l'organisateur a rejoué une manche | regarder 10 min si l'ordre des lignes ou la forme des `playlist_id` du test dit quelque chose |
| RecSys 2023, ShareChat ([bilan](https://dl.acm.org/doi/fullHtml/10.1145/3604915.3610508)) | publicité : variables hiérarchiques, retrait des variables instables dans le temps | peu transposable |
| KDD Cup 2020 Debiasing, Tianchi ([récit du 6e](https://skewcy.com/2020/06/20/kdd-2020.html), [1er, Meituan](https://tech.meituan.com/2020/08/20/KDD-Cup-Debiasing-Practice.html)) | item-item pondéré : sens (1 après, 0,8 avant), distance 0,9^écart, pénalité de popularité (n_i·n_j)^0,2 et d'utilisateur trop actif ; candidats à deux sauts ; agrégation par maximum plutôt que par somme, pour ne pas favoriser les tubes | formules prêtes pour la variante (b) |
| même concours, cas d'école ([récit du 6e](https://skewcy.com/2020/06/20/kdd-2020.html)) | une équipe 1re au classement provisoire finit 6e : une de ses astuces s'appuyait sur des données absentes de la phase finale | ce qui ne marche que sur la partie visible ne survit pas |
| Yandex Cup 2022, titres aimés, 2e ([Yandex Cup 2e](https://github.com/greenwolf-nsk/yandex-cup-2022-recsys)) | sources : co-occurrence « suivant », co-occurrence large (±7 positions), BM25, ALS, populaires, titres phares du dernier artiste ; variables = score et rang de chaque source ; 3 modèles fusionnés par rang inverse | la liste de sources la plus proche de la nôtre |
| Yandex Cup 2022, 3e ([Yandex Cup 3e](https://github.com/ololo123321/yandex-recsys)) | sa meilleure version, finie après l'heure, valait +0,0012 | geler tôt |
| VK RecSys Challenge 2024, 2e ([diapositives](https://storage.yandexcloud.net/ds-ods/files/content/2025/01/22/1089653131d0/7.%20%D0%A5%D1%80%D1%8B%D0%BB%D1%8C%D1%87%D0%B5%D0%BD%D0%BA%D0%BE%20%D0%9A%D0%B8%D1%80%D0%B8%D0%BB%D0%BB.pdf)) | un transformer et deux soumissions en tout | une validation locale juste dispense du classement |
| WSDM Cup 2019, Spotify, 1er ([article](https://arxiv.org/abs/1902.04743)) | réseau récurrent ; vecteurs de morceaux appris en lisant chaque session comme une phrase ; 6 variantes moyennées : 0,648 → 0,651 | l'ensemble final vaut +0,003, à garder pour la fin |
| MPD sur AIcrowd, ouvert depuis 2020 ([classement](https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge/leaderboards)) | meilleur score affiché 0,220 / 0,3858, sous le vainqueur de 2018 (0,2241 / 0,3946, voir terrain-4) | en six ans, personne n'a affiché mieux que « candidats puis reclasseur » |

## 4. Combien vaut un millième au classement ? (calcul)
Simulation : 7 000 playlists aux proportions des six scénarios, rappel moyen 0,15 et NDCG 0,22 à 0,24 (niveau du leader), écart-type par playlist 0,16 à 0,20 pour le rappel et 0,25 à 0,29 pour le NDCG [hypothèses], partie publique tirée au hasard. L'**écart-type** dit de combien le score bouge par le seul hasard du tirage.

| Part publique | Playlists | Écart-type du score public | Écart-type de (public − privé), même fichier | Écart entre deux de nos fichiers à partir duquel y croire |
|---|---|---|---|---|
| 10 % | 700 | 0,007 à 0,009 | 0,007 à 0,009 | 0,006 |
| 30 % | 2 100 | 0,003 à 0,004 | 0,005 à 0,006 | 0,004 |
| 50 % | 3 500 | 0,002 à 0,003 | 0,004 à 0,005 | 0,003 |

- Dernière colonne : deux fichiers sont notés sur les mêmes playlists et se trompent aux mêmes endroits (corrélation supposée 0,9), leur différence est donc moins bruitée que chaque score ; le seuil vaut 2 écarts-types de cette différence. L'arrondi à 0,001 s'y ajoute.
- L'écart actuel entre les deux premiers (0,180 et 0,172) pèse 1,1 à 1,4 écart-type si le public fait 10 %, 2,5 à 3 s'il fait 50 % [calcul, corrélation entre équipes supposée 0,5 à 0,7]. Avec un petit public, le podium peut s'inverser sans que personne ne change rien.
- Taille du public inconnue : la page Info dit seulement « une partie restreinte » ([page Info](https://hackdeezer.unaite.fr/info)). Le défi Spotify de 2018 affichait 50 % ([RecSys 2018](https://www.recsyschallenge.com/2018/)), H&M 5 % ([mémoire Polimi](https://www.politesi.polimi.it/bitstream/10589/204133/1/Master_Thesis_With_Summary_Arcangelo-Pisa.pdf)).
- Choisir le meilleur de 22 essais sur un score bruité ajoute en moyenne 1,9 écart-type d'illusion (maximum de 22 tirages gaussiens), soit 0,004 à 0,017 qui s'évaporent sur la partie privée [calcul, borne haute car nos fichiers se ressemblent].
- À remplacer par une mesure dès le premier passage sur vraies données : le bootstrap (on retire 1 000 fois des playlists au hasard, avec remise, parmi nos scores par playlist, et on regarde la dispersion du score).

## 5. Jouer 22 créneaux
- **Créneau 1, tout de suite** : la cooccurrence telle quelle. Elle prouve que le format passe et donne le premier point (score local, score public).
- **Créneaux 2 et 3** : deux modèles volontairement différents. Trois points disent si local et public montent ensemble. Un vainqueur récent résume : il faut se fier à la relation entre score local et classement plutôt qu'au meilleur score local ([billet du 1er](https://www.kaggle.com/competitions/playground-series-s6e2/writeups/1st-place-solution-diversity-selection-and-t)).
- **Ensuite** : un créneau non utilisé est perdu, donc on dépose chaque heure le meilleur modèle local s'il est nouveau. Aucun réglage n'est choisi d'après le public : « c'est le seul chiffre qu'on regarde », dit C. Deotte du score local ([entretien](https://www.datacamp.com/podcast/data-science-trends-from-2-kaggle-grandmasters)) ; « une moyenne sur 5 407 exemples est une mesure, une moyenne sur 721 est une variable aléatoire » ([AmbrosM, 1er](https://www.kaggle.com/competitions/playground-series-s3e9/writeups/ambrosm-1-solution-cross-validation-and-diversity-)).
- **Quand le public l'emporte sur le local** : quand il montre un défaut de structure, par exemple un local qui monte et un public qui baisse deux fois de suite, ou un écart local − public qui se déplace de plus de 0,01. Le diagnostic est alors « notre validation ne ressemble pas au test » (§6). Des compétiteurs pondèrent local et public par leurs tailles ([Wind et Winther](https://backend.orbit.dtu.dk/ws/portalfiles/portal/100929732/paper_14.pdf)) : avec 14 000 playlists locales, le public pèserait 5 à 20 %.
- **Empreinte gratuite** : le classement affiche NDCG et rappel séparément (leader : 0,217 et 0,154, rapport 1,4). Le rappel baisse quand il y a plus de morceaux cachés ; un rapport local très différent pour un modèle comparable indique des playlists de validation de mauvaise longueur [?].
- **Les deux dernières** : deux fichiers de familles différentes, chacun le meilleur local de sa famille ([Chioka](https://www.chioka.in/how-to-select-your-final-models-in-a-kaggle-competitio/)). Chez nous, S = mélange de sources sans reclasseur (peu de pièces) et S+ = reclasseur. S+ ne passe en dernier que s'il bat S de 0,003 sur les deux plis.
- **Horloge** : déposer à heure fixe, à l'heure pile. Un dépôt à 10 h 50 repousse le suivant à 11 h 50, sans marge si le CSV est refusé [?, quota glissant ou par heure pleine à vérifier au créneau 2].

## 6. Validation locale
- Taille : l'écart-type par playlist vaut 0,18 à 0,24 sur le score [simulation] ; pour passer sous 0,002 il faut 9 000 à 14 000 playlists. On prend **14 000 playlists en deux plis** (deux moitiés disjointes de 7 000, chacune aux proportions exactes des six scénarios). La différence entre deux variantes mesurées sur les mêmes playlists a alors un écart-type d'environ 0,0007 [calcul].
- Règle d'adoption : gain ≥ 0,002 au total, de même signe sur les deux plis, sans perte sur « titre + 10 » (la moitié du score).
- Graines (le nombre qui fixe le hasard) : celle du masquage est fixée une fois pour toutes ; pour le reclasseur final, on moyenne 3 graines ([guide NVIDIA](https://developer.nvidia.com/blog/the-kaggle-grandmasters-playbook-7-battle-tested-modeling-techniques-for-tabular-data/)).
- Trois jeux disjoints : playlists des matrices, listes du reclasseur (30 000, obtenues en masquant 10 000 à 15 000 playlists de 2 ou 3 façons ([article](https://doi.org/10.1145/3556702.3556821))), validation. NVIDIA fait de même en 2022 : ses modèles du 2e étage ne s'entraînent que sur des sessions mises de côté par le 1er, « pour empêcher la fuite » ([billet NVIDIA](https://medium.com/nvidia-merlin/building-a-diverse-models-ensemble-for-fashion-session-based-recommendation-for-recsys2022-2419d2182c4c)).
- **Validation adverse** : un petit classifieur apprend à distinguer la partie visible de nos playlists de validation et les playlists du test, scénario par scénario. S'il échoue (AUC, la part de paires bien ordonnées, proche de 0,5), les deux populations se ressemblent ([KDnuggets](https://www.kdnuggets.com/2016/10/adversarial-validation-explained.html)). Variables : longueur et alphabet du titre, popularité moyenne, min et max des morceaux fournis, nombre d'artistes et d'albums distincts, part de morceaux jamais vus à l'entraînement ou sans vecteur, présence d'une playlist jumelle dans le train (mêmes premiers morceaux). Au-delà de 0,6 : lire les variables qui trahissent, puis corriger le tirage ([Zak Jost](https://blog.zakjost.com/post/adversarial_validation/)). Limite : la méthode ne voit pas un changement dans la partie cachée (nombre de morceaux masqués) ; l'empreinte du §5 couvre ce cas.
- Suspect n° 1 si local et public divergent : notre banc ne tire que des playlists d'au moins 35 titres (`track2/README.md`), et rien ne dit que le test suit cette règle [?].

## 7. Ré-entraînement final sur toutes les données
- Pratique de C. Deotte « dans tous [ses] concours » : poids et réglages choisis sur les plis, puis ré-entraînement sur 100 % avec un nombre d'arbres fixe égal à la moyenne des arrêts × 1,25 (pour 5 plis), plusieurs graines moyennées ([billet Deotte](https://www.kaggle.com/competitions/playground-series-s5e5/writeups/chris-deotte-1st-place-gpu-hill-climbing)). Exception : ses modèles empilés n'y gagnent rien ([billet Deotte](https://www.kaggle.com/competitions/playground-series-s5e6/writeups/chris-deotte-1st-place-fast-gpu-experimentation-wi)).
- Gains publiés : +0,0005 à +0,001 pour une rallonge de données à OTTO ([synthèse Lukan](https://lukan217.github.io/2023/02/12/Kaggle%20Otto%E6%8E%A8%E8%8D%90%E7%B3%BB%E7%BB%9F%E6%AF%94%E8%B5%9BTOP%E6%96%B9%E6%A1%88%E6%80%BB%E7%BB%93/)) ; +0,010 d'AUC à EB-NeRD, où les données récentes comptent ([article](https://doi.org/10.1145/3687151.3687160)).
- Chez nous : les matrices du fichier final se recalculent sur tout le train plus la partie visible du test ([OTTO 116e](https://www.kaggle.com/competitions/otto-recommender-system/writeups/hidehisa-arai-116th-place-write-up)). Gain faible si le corpus est grand, fort s'il est petit [?].
- Précaution 1 : après recalcul, les comptes bruts grossissent ; le reclasseur reçoit des rangs et des scores normalisés plutôt que des comptes [?].
- Précaution 2 : ce fichier n'a plus de score local. Avant dépôt, il doit partager plus de 80 % de ses morceaux, playlist par playlist, avec le fichier validé [seuil indicatif].

## 8. Deux personnes, des agents, une seule machine
- A tient le banc et les sources de candidats. B tient le reclasseur et le classement : lui seul dépose et tient le registre des dépôts. Couture : un format unique de candidats (playlist, morceau, score et rang par source), figé à 20 h.
- Les agents écrivent en parallèle (une source = un module = un worktree, testé sur données de synthèse). Les calculs sur vraies données passent un par un dans une file : 15,7 Go ne portent pas deux matrices à la fois [?].
- Gels : un retour d'expérience place l'arrêt des nouveautés 6 h avant la fin ([M. Ottmann](https://marioottmann.com/articles/hackathon-lessons-17th-place)) ; on le met à 3 h 30 de la fin parce que le ré-entraînement final dure moins d'une heure [?]. La nuit, la machine travaille et les humains dorment : « le code de 3 h du matin est celui qu'on réécrit à 9 h » ([P. Rathour](https://pranjulrathour.github.io/blog/36-hour-hackathon-timeline/)).

## 9. Liste de contrôle avant chaque dépôt
1. Le contrôle du banc passe : 350 000 lignes, 7 000 playlists, rangs 1 à 50, aucun doublon dans une liste, aucun morceau fourni, en-tête exact.
2. Tous les `playlist_id` du test y sont et aucun autre ; les 128 playlists de contrôle selon la consigne [?].
3. Tous les `track_id` existent dans les métadonnées et sont restés des chaînes (pas de notation scientifique, pas de zéros perdus).
4. Registre rempli avant l'envoi : empreinte du fichier, commit, modèle, score local par scénario.
5. Recoupement avec le dépôt précédent entre 40 % et 95 % [indicatif] : 100 % = même fichier renvoyé, 5 % = bug.
6. « 25 au hasard » reste le scénario le mieux noté et « titre seul » le moins bien.
7. Après l'envoi : score public noté à côté du score local, écart cohérent avec les précédents.

## Ce qu'on fait, dans l'ordre
| Quand | Quoi | Preuve |
|---|---|---|
| Sam. 14h-15h | Données sur disque, banc lancé sur vraies données, **dépôt 1** (cooccurrence). Questions envoyées aux organisateurs. | score local et score public notés |
| 15h-17h | Bootstrap du bruit (remplace le §4). Validation portée à 2 × 7 000. Validation adverse par scénario. Dix minutes sur l'ordre et les identifiants du test. Dépôts 2 et 3. | 3 points local/public ; AUC par scénario |
| 17h-20h | Sources de candidats en parallèle : famille de co-occurrences, kNN de playlists, vecteurs Deezer, branche titre. Dépôt horaire du meilleur mélange. | rappel des candidats à 300, par scénario |
| 20h | **Gel 1** : protocole de validation et format des candidats. | |
| 20h-0h | Reclasseur v1 : 300 candidats, ~40 variables (score et rang de chaque source, popularité en rang, nombre de morceaux fournis, scénario, recouvrement d'artiste et d'album). Premier dépôt reclassé avant 23h. | gain local ≥ 0,003 sur les deux plis |
| 0h-1h30 | Lot de nuit en file : variables v2, 3 graines, poids par scénario, résultats écrits à chaque étape. Deux CSV contrôlés prêts pour le matin. | file lancée |
| 1h30-6h30 | Sommeil. Aucun fichier non relu par un humain ne part. | |
| 6h30-8h30 | Lecture des résultats de nuit, choix sur validation, dernier ajout autorisé. | registre à jour |
| 8h30 | **Gel 2** : plus de nouvelle source ni variable. | |
| 8h30-10h | Ré-entraînement sur tout le train et la partie visible du test, contrôle de recoupement. **Dépôt de 9h : S**, la soumission sûre. | S au classement |
| 10h | Dépôt de S+ si elle bat S de 0,003 en local sur les deux plis ; sinon rien. | |
| 11h | Dernier dépôt : le fichier final, selon la règle des organisateurs (question 1). Rien après 11h05. | capture du classement |
| 11h05-12h | Registre, notes de rendu, code poussé. | |

## Pièges
- Choisir un réglage d'après le public : jusqu'à 0,017 d'illusion (§4).
- Modifier la validation après 20h : toutes les comparaisons précédentes tombent. Si c'est inévitable, on repasse les modèles de référence.
- Fuite entre étages : une matrice qui a vu la partie cachée d'une playlist du reclasseur ou de la validation donne des scores trop beaux. Signe : un score local qui s'envole alors que le public ne bouge pas [?].
- Ajouter des sources une fois le reclasseur en place : moins de 1 % chacune (§1) ; le temps va au contrôle et au ré-entraînement.
- Régler le reclasseur sans fin : au 2e de la Yandex Cup, aucun réglage tardif n'a aidé ([Yandex Cup 2e](https://github.com/greenwolf-nsk/yandex-cup-2022-recsys)).
- Trop de candidats pour 15,7 Go : la machine échange sur disque et le lot de nuit ne finit pas.
- Listes de moins de 50 morceaux en « titre seul » : compléter par les populaires, puis revérifier doublons et morceaux fournis.
- Mauvais fichier envoyé, ou fichier d'un modèle plus ancien : le registre et l'empreinte (§9, point 4).
- Fichier final ré-entraîné mais jamais comparé au fichier validé (§7, précaution 2).
- Dépôt hors horloge qui décale le dernier créneau après 11h (§5).
- WSL2 ne reçoit par défaut qu'une partie de la mémoire vive [?] : lancer les gros calculs sous Windows.

## Questions aux organisateurs (avec l'hypothèse retenue faute de réponse)
1. Quelle soumission compte au classement final : la dernière, la meilleure au public, ou une que l'on désigne ? La page Info ne le dit pas ([page Info](https://hackdeezer.unaite.fr/info)). Hypothèse : la dernière.
2. Quelle part des 7 000 playlists est publique, et le tirage respecte-t-il les six scénarios ? Hypothèse : 30 %, au hasard.
3. Les playlists de test ont-elles une longueur minimale ? Hypothèse : comme notre banc, à confirmer par l'empreinte du §5.
4. Le quota est-il de 60 minutes glissantes ou d'une soumission par heure pleine ? Hypothèse : glissant.

Lacunes : deux fils du 3e d'OTTO (Kaggle, discussions 382975 et 383013) n'ont pas pu être ouverts, leur contenu vient de la synthèse [synthèse Lukan](https://lukan217.github.io/2023/02/12/Kaggle%20Otto%E6%8E%A8%E8%8D%90%E7%B3%BB%E7%BB%9F%E6%AF%94%E8%B5%9BTOP%E6%96%B9%E6%A1%88%E6%80%BB%E7%BB%93/) ; le tableau du §4 est une simulation ; cuDF sur RTX 5060 8 Go sous WSL2 n'a pas été essayé.
