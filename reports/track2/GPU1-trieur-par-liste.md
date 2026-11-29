# GPU1 · Trieur par liste (auto-attention entre candidats) : ne pas le brancher
29 nov. 2026, 0h30 · carte RTX 5060 · scripts et sorties dans `data/_scratch/gpu1/`

**Verdict : non.** Aucune version n'atteint le seuil (+0,003 sur V impair, intervalle hors de 0), ni la porte du coordinateur (mélange au-dessus de l'arbitre avec une borne basse > +0,0005). Meilleur mélange : +0,0001 [−0,0000 ; +0,0002].
(a) = notre ordre actuel, moyenne centrée-réduite g12 + g12b + f12 : 0,2033 sur V, reproduit à l'identique (100 % des listes égales au fichier record), **0,2007 sur V impair**. (b) = trieur seul. (c) = mélange z(a) + w·z(trieur), w réglé sur V pair. Intervalles à 95 % : bootstrap apparié de `banc.comparer`, 7 000 playlists impaires.

| Version | Appris sur | (b) trieur seul − (a) | (c) mélange − (a) |
|---|---|---|---|
| A1 métrique lissée, 40 époques | V pair (6 000) | 0,2009 : +0,0002 [0,0000 ; +0,0004] | 0,2008 : +0,0001 [−0,0000 ; +0,0002], w 0,5 |
| A2 idem, régularisé | V pair | 0,2008 : +0,0001 [−0,0001 ; +0,0003] | 0,2008 : +0,0001 [−0,0001 ; +0,0003], w 0,9 |
| A3 ListNet / A4 mélange des pertes | V pair | 0,1998 / 0,2004 | 0,2008 / 0,2008 |
| R4 résiduel sur g12, ListNet | B impair (30 000) | 0,1975 : −0,0032 [−0,0038 ; −0,0027] | 0,2007 : 0, w 0 |
| R5 = R4, ~250 premiers de B | B impair | 0,1948 : −0,0060 [−0,0066 ; −0,0052] | 0,2006 : −0,0001 [−0,0002 ; +0,0001], w 0,1 |

Par scénario, A1 (n ; (a) ; (b) − (a) ; (c) − (a)) :

| Scénario | n | (a) | (b) − (a) | (c) − (a) |
|---|---|---|---|---|
| titre + 1 | 684 | 0,1732 | +0,0003 [−0,0002 ; +0,0009] | +0,0002 [−0,0003 ; +0,0007] |
| 5 morceaux | 706 | 0,2017 | +0,0001 [−0,0004 ; +0,0006] | 0,0000 [−0,0004 ; +0,0005] |
| 25 au hasard | 678 | 0,3319 | +0,0003 [−0,0003 ; +0,0008] | +0,0002 [−0,0003 ; +0,0006] |
| titre + 10 | 3 524 | 0,2001 | +0,0002 [−0,0000 ; +0,0004] | +0,0001 [−0,0001 ; +0,0003] |
| 10 morceaux | 705 | 0,1991 | +0,0002 [−0,0004 ; +0,0007] | 0,0000 [−0,0004 ; +0,0005] |
| titre seul | 703 | 0,1040 | +0,0002 [−0,0001 ; +0,0005] | +0,0002 [−0,0001 ; +0,0004] |

R4 et R5 : (b) est sous (a) dans les 6 scénarios, intervalles entièrement sous 0 (R4 de −0,0022 à −0,0038, R5 de −0,0043 à −0,0084) ; (c) reste à ±0,0004 de (a) partout.

## Pourquoi ça ne paie pas
- **Le défaut visé n'apparaît pas dans nos listes.** L'artiste le plus répété occupe en moyenne 11,4 de nos 50 places, et 32 % des 50 sont au moins le 3e titre de leur artiste. Mais, à rang égal, ces répétitions sont aussi souvent cachées, voire plus souvent. Aux rangs 1 à 10, la part de titres cachés vaut 0,279 pour le 1er titre de l'artiste, 0,319 du 3e au 5e et 0,361 au-delà ; aux rangs 11 à 25, 0,191 / 0,183 / 0,243 (`diag.py`). Le reclasseur ne surclasse donc pas les doublons, et sa famille L (`l_art_*`, `l_rang_rrf`) lui donne déjà le contexte de la liste.
- Appris sur V pair, la meilleure époque est toujours la 1re ou la 2e, puis le score baisse : le réseau ne trouve rien de général au-delà de notre ordre.
- Appris sur B, la perte baisse pendant que V pair recule : 0,2048 (époque 0 = g12 exact), puis 0,2026, 0,1972, 0,1939 (R4) ; 0,1999, 0,1927, 0,1820 (R5). Le réseau apprend dans B un signal qui ne passe pas à V. Je n'en ai pas trouvé la cause, c'est une question ouverte. Piste : les tables de B gardent 100 % des cachés et 10 % des négatifs. Les votes (`g_vote*`), eux, sont propres (table externe par playlist et par artiste).

## Architecture exacte
- **Sur V pair (`prep.py`, `train.py`).** Les 150 premiers candidats de (a), avec 83 variables par candidat :
  - les rangs et scores de 12 sources, 41 variables de couple, 3 de playlist ;
  - 15 rangs et indicateurs de liste (rang du candidat parmi ceux du même artiste ou du même album, effectifs) ;
  - chacune sous trois formes (valeur standardisée, z-score dans la liste, indicateur de valeur manquante), plus les 4 scores des modèles, le scénario, le nombre de visibles et le type de playlist.

  Le réseau : 2 couches Transformer pré-normalisées (chaque candidat regarde les autres), 4 têtes, dimension 64, couche intermédiaire 128, dropout 0,1, plus un biais d'attention appris par tête quand deux candidats partagent l'artiste ou l'album. Sortie = α·z(a) + correction, couche finale à zéro au départ. Pertes : NDCG@50 et rappel lissés par rang approché, combinés en moyenne harmonique du lot (le rappel pèse alors environ 2 fois), ListNet ou les deux. AdamW, 20 à 40 époques, arrêt sur 1 000 listes de V pair.
- **Sur B (`prep3.py`, `train4.py`, consignes d'Adem et du coordinateur).** Un candidat ne regarde jamais les autres candidats de B tels qu'ils sont dans la table, sinon un voisin présent trahirait sa réponse. Il regarde un contexte tiré sans les étiquettes : tous les négatifs gardés plus 10 % des cachés, soit un tirage uniforme de 10 % de la vraie liste. Il est exclu de ce contexte et de ses statistiques. Dans V, V2 et test, le contexte est 10 % des lignes tirées au hasard.
  - Attention requête → contexte, 2 couches, 4 têtes, d = 64.
  - Score = z(g12 dans le contexte) + 0,2 × sortie, couches finales à zéro (époque 0 = g12 exact).
  - Perte ListNet pondérée par IDCG(min(m, 50)), chaque négatif de B compté 10 fois.
  - 5 époques, recuit cosinus, taux 1e-3, lots de 64 listes, B lu par blocs de 2 000 playlists.

  Seules les 30 000 playlists **impaires** de B servent : g12 et f12 ont appris sur les paires, g12b sur tout B, et un score appris sur la même playlist ferait une base trop confiante. Requêtes : toutes les lignes de B (R4), ou les ~250 premières de la vraie liste selon g12 (R5, conforme à K = 250). Dans V, la réunion des trois listes de 200 ne donne que 235 candidats en moyenne.
- Abandonné : `train2.py` (sans résiduel). Sa porte « top 50 » linéaire de largeur 1 annulait le gradient (rangs initiaux vers 600) : époque 1 à 0,1461, arrêté.

## Temps et mémoire
- `prep.py` 94 s, pic 1 532 Mo. `train.py` : chargement 33 s, 30 à 104 s par variante ; mémoire vive 960 à 980 Mo, au-dessus de la consigne de 800 Mo (environ 700 Mo de bibliothèques CUDA) ; carte 1,27 Go.
- **Dépassements :**
  - `prep2.py` : 2 442 Mo, puis 2 051 Mo. Cause : les pages écrites d'un fichier projeté en mémoire comptent en mémoire vive. Corrigé par des écritures séquentielles.
  - `train2.py` (B entier sur la carte, 2,8 Go) : 1,7 Go de mémoire de travail, arrêté.
- `prep3.py` : B impair 131 s, V 132 s, V2 61 s, test 56 s, 606 Mo au plus. `train4.py` : R4 253 s, R5 383 s, 1 350 Mo au plus (au chargement), carte 1,27 Go. Chaque script attend plus de 2 Go libres (3 Go pour l'apprentissage) avant de démarrer.

## Pour le brancher (déconseillé)
- Déjà prêts, au format demandé (`playlist_idx`, `track_idx`, `score`, environ 235 lignes par playlist) : `scores_{V,V2,test}_trieur_R4.parquet` et `_R5_k250`. Mais leur poids optimal dans le mélange vaut 0 (R4) ou 0,1 (R5) sur V pair : rien à gagner.
- Un apprentissage propre sur B demanderait des tables de B avec **tous** les négatifs des ~250 premiers (environ 15 millions de lignes, constructeur à revoir : 5 à 7 Go au pic aujourd'hui). Il faudrait aussi un score de reclasseur hors pli sur tout B (deux LightGBM croisés) pour utiliser les 60 000 playlists, puis appliquer le tout au test avec les `classement_test_*` des mêmes modèles. Compter environ 1 h de machine, pour un gain attendu ≤ +0,0005 au vu de V pair.
- **Recommandation : arrêter cette piste.** Le temps rapporte plus ailleurs (rapport Y2 : il manque de l'information par couple, pas du contexte de liste).
