# X10 · Les modèles récents (2023-2026) face à notre chaîne : lequel lancer cette nuit

29 nov. 2026, nuit. **Décision débloquée** : quel modèle récent lancer avant 8 h sur nos machines pour battre la chaîne actuelle (14 sources, LightGBM `lambdarank`, moyennes ; 0,206 au public).

Lecture seule. J'ai lu X9, G, GPU1, GPU3, RC4, M, `etat/arbitre.md` et les fichiers de `data/_scratch/gpu3/` (dont `empile_petit2.json`). J'ai aussi cherché sur le web les articles, les dépôts GitHub (étoiles et licences relevées par `gh api` le 29 nov.) et les études de reproductibilité. Aucun calcul n'a été lancé, aucun code n'a été modifié. `[?]` marque une estimation ou une déduction de ma part.

## Mots
- **Modèle séquentiel** : un réseau qui lit les morceaux d'une playlist dans l'ordre, comme les mots d'une phrase, et donne un score à chaque morceau du catalogue.
- **SASRec** : le modèle séquentiel de référence, un *transformer* (réseau où chaque morceau « regarde » les autres) qui lit de gauche à droite.
- **Entropie croisée (CE)** et **softmax échantillonné** : on apprend au modèle à placer le bon morceau au-dessus de tout le catalogue (CE complète), ou au-dessus de quelques milliers de mauvais morceaux tirés au hasard (version échantillonnée). Le SASRec d'origine n'en comparait qu'un seul, et c'est ce qui le rendait faible.
- **Voisinage** (ItemKNN, SKNN) : on recommande ce qui apparaît souvent avec les morceaux visibles, ou dans les playlists qui leur ressemblent.
- **Modèle linéaire** (EASE et ses dérivés) : une grande table morceau × morceau, apprise d'un coup par une inversion de matrice. Elle sait qu'un morceau déjà « expliqué » par un autre ne compte pas deux fois.
- **Identifiant sémantique** : chaque morceau reçoit une courte suite de codes, et deux morceaux proches partagent leurs premiers codes. Un générateur écrit ensuite ces codes à la place des morceaux.
- **Variable du reclasseur** : une colonne de plus dans la table du LightGBM, pour chaque couple playlist-morceau déjà candidat. **Source** : une liste de candidats de plus.
- **Empilement** (`empile.py`) : un petit LightGBM qui réordonne les 200 premiers de g12b à partir de leur rang et de leur score, avec ou sans la variable testée.

## Version simple
Imaginez un concours de cuisine où un plat simple, bien assaisonné, bat la plupart des recettes à la mode. En recommandation, c'est ce que disent toutes les études de reproductibilité depuis 2019 : une fois les voisinages bien réglés, la plupart des modèles neufs ne font pas mieux. Une seule famille a tenu le choc sur de grands jeux musicaux : **SASRec appris avec la bonne perte (entropie croisée) et jusqu'au bout de son apprentissage**. Les identifiants sémantiques, HSTU et les LLM n'ont pas fait leurs preuves face à un SASRec bien réglé, et aucun ne tourne cette nuit sur nos machines.

Or nous possédons déjà ce modèle : `seq4.py` (GPU3) suit cette recette (softmax échantillonné corrigé de la popularité, plusieurs cibles futures par playlist). Il n'a jamais appris plus de 97 pas sur les 8 616 prévus, soit 1 % de son apprentissage. L'apprentissage complet prend **environ 20 minutes** sur la RTX 5060. C'est le pari le moins cher de la nuit, et c'est lui qui fermera, ou non, toute la famille des réseaux.

## Ce que valent vraiment les modèles récents (études de reproductibilité)
- **Dacrema et al., RecSys 2019** : sur 18 méthodes neuronales publiées, 7 seulement se reproduisent, et 6 de ces 7 sont battues par des heuristiques simples bien réglées (https://arxiv.org/abs/1907.06902).
- **Anelli et al., RecSys 2023** : RP3beta et EASE restent au niveau des réseaux sur graphe (LightGCN et suivants), et les battent parfois (https://arxiv.org/abs/2308.00404).
- **Klenitskiy et Vasilev, RecSys 2023 (« Turning Dross Into Gold Loss »)** : l'avantage de BERT4Rec venait de sa perte, pas de son architecture. SASRec appris en entropie croisée (SASRec+) atteint 0,1833 de NDCG@10 sur ML-20M, contre 0,1703 pour BERT4Rec et 0,1067 pour le SASRec d'origine. Il apprend aussi plus vite. Avec un softmax échantillonné, environ 1 000 négatifs suffisent (https://arxiv.org/abs/2309.07602).
- **Betello et al., 2024** : SASRec ne bat pas toujours GRU4Rec. Il ne domine qu'avec beaucoup de paramètres (https://arxiv.org/abs/2408.03873).
- **Yambda, Yandex Music, 2025** : c'est le plus proche de nous (de la musique, un catalogue de 9,4 M de morceaux). Sur 50 M d'écoutes, ItemKNN fait 0,0781 de NDCG@10 et SASRec 0,0748 : égalité. Sur 500 M, SASRec passe devant, avec 0,0884 de NDCG@100 contre 0,0771 pour ItemKNN et 0,0621 pour iALS. SANSA s'effondre (0,0069 à 50 M) et ne tourne plus à 500 M (https://arxiv.org/abs/2505.22238).
- **Identifiants sémantiques, étude de sept. 2026** : aucune méthode ne domine, et SASRec bat plusieurs méthodes génératives sur deux jeux sur trois (https://arxiv.org/html/2609.24430).
- **LLM comme reclasseurs** : dans une comparaison contrôlée, de simples encodeurs de texte les battent, et les LLM font souvent moins bien que BM25 (https://arxiv.org/abs/2512.13001). Chez nous, les lecteurs LLM ont fait +0,0000.

**Pour la complétion de playlists** : sur le MPD (le jeu Spotify de 2018, comparable au nôtre), le transformer de Deezer bat le meilleur voisinage de +5 % en NDCG (29,04 contre 27,66) et de +7,6 % en Recall. Le voisinage repasse devant à 1 ou 2 morceaux visibles (https://arxiv.org/abs/2304.09061). Les gagnants de 2018 et d'OTTO ont tous la même charpente que nous : des sources, puis des arbres. Chez le 1er d'OTTO, retirer les réseaux coûte −0,9 % (rapport G). Je n'ai trouvé aucun chiffre publié d'EASE ou de SANSA sur le MPD (comme le rapport D).

## Le tableau (12 modèles)
Charge pour nous : 1 M de playlists. Le PC a une RTX 5060 de 8 Go et 1 à 4 Go de mémoire vive libre ; les Mac M-series ont 16 à 24 Go. Gains exprimés sur notre score (V impair), **tous supposés** sauf mention contraire.

| # | Modèle (année) | Résultat publié, jeu comparable | Code (dépôt, étoiles, licence) | Temps et mémoire chez nous | Branchement | Gain attendu, honnête |
|---|---|---|---|---|---|---|
| 1 | **SASRec en entropie croisée échantillonnée, plusieurs cibles futures** (SASRec+ 2023, eSASRec 2025) ; **chez nous : `seq4.py`** | Yambda 500 M : NDCG@100 0,0884 contre 0,0771 (ItemKNN) ([lien](https://arxiv.org/abs/2505.22238)) ; ML-20M : 0,1833 contre 0,1067 pour le SASRec d'origine ([lien](https://arxiv.org/abs/2309.07602)) ; eSASRec : +23 % sur ActionPiece, au niveau de HSTU ([lien](https://arxiv.org/abs/2508.06450)) | Notre `data/_scratch/gpu3/seq4.py`, déjà écrit ; sinon RecTools v0.19.0 (12 juin 2026), 460 ★, Apache-2.0 ([dépôt](https://github.com/MTSWebServices/RecTools)) | **Mesuré** (GPU3) : 130 à 146 ms par pas, 12 époques sur A = 8 616 pas, soit **19 à 21 min**. Pic carte 4,5 à 4,75 Go, mémoire vive 1,5 Go. Sur Mac : non testé, `SparseAdam` et demi-précision sur MPS incertains `[?]` | Variable : `s_agg`, `s_max`, `s_moy_k`, `ecart` par `greffe.py`. Source en appoint seulement | **0 à +0,002.** Le modèle à 97 pas, empilé, a fait −0,0004 (0,1989 contre 0,1993, `empile_petit2.json`), mais il n'avait appris que 1 % du prévu, et `s_agg` n'a pas été testé |
| 2 | gSASRec (perte gBCE, RecSys 2023) | Gowalla : NDCG@10 0,1616 contre 0,1097 pour SASRec ([lien](https://arxiv.org/abs/2308.07192)) | [asash/gSASRec-pytorch](https://github.com/asash/gSASRec-pytorch), 59 ★, Apache-2.0, dernier envoi en févr. 2024 | 256 négatifs par position : 1 à 2 h sur la 5060, 2 à 3 Go de carte `[?]` | Comme le n° 1 | Pas en plus du n° 1 : même famille, autre perte. « Comparable » au softmax échantillonné (rapport G) |
| 3 | Transformer de Deezer « représenter puis agréger » (2023) | **MPD** : NDCG 29,04 contre 27,66 pour SKNN, Recall 39,76 contre 36,94 ([lien](https://arxiv.org/abs/2304.09061)) | [deezer/APC-RTA](https://github.com/deezer/APC-RTA), 7 ★, **pas de licence**, figé depuis 2023 | ~5 h sur P100 ; 2 à 3 h chez nous `[?]` | Comme le n° 1 | C'est la preuve sur le MPD que la famille n° 1 bat un voisinage **seul**. Notre chaîne n'est pas un voisinage seul. À lire, pas à lancer |
| 4 | BERT4Rec | Battu par SASRec à perte égale ([lien](https://arxiv.org/abs/2309.07602)) ; plus de 100 Go de carte en CE complète sur Gowalla ([lien](https://arxiv.org/abs/2308.07192)) | RecTools | Ne tient pas en CE complète ; en version échantillonnée, plus lent que le n° 1 | — | Aucun |
| 5 | HSTU (Meta, 2024) | +65,8 % de NDCG sur SASRec, selon ses auteurs ([lien](https://arxiv.org/abs/2402.17152)) ; eSASRec fait jeu égal sur un banc de type production ([lien](https://arxiv.org/abs/2508.06450)) | [meta-recsys/generative-recommenders](https://github.com/meta-recsys/generative-recommenders), 2 034 ★, Apache-2.0 | Noyaux Triton pensés pour Linux et plusieurs cartes ; ni Windows natif ni Mac `[?]` | — | Aucun cette nuit |
| 6 | TIGER et identifiants sémantiques (banc GRID, 2025) | Aucune méthode ne domine, SASRec gagne sur 2 jeux sur 3 ([lien](https://arxiv.org/html/2609.24430)) ; GRID : R@10 0,0639 ([lien](https://arxiv.org/abs/2507.22224)) | [snap-research/GRID](https://github.com/snap-research/GRID), 775 ★, licence non déclarée | Codes en minutes ; générateur puis recherche en faisceau pour 7 000 × 50 morceaux : plusieurs heures `[?]` | Source | ≈ 0 |
| 7 | LLM pour la recommandation (LLM2Rec, LLM reclasseurs) | Encodeurs de texte > LLM reclasseurs ; LLM souvent < BM25 ([lien](https://arxiv.org/abs/2512.13001)) | [HappyPointer/LLM2Rec](https://github.com/HappyPointer/LLM2Rec) | Affiner un LLM sur 8 Go en une nuit : hors budget | — | Fermé (lecteurs LLM : +0,0000) |
| 8 | **EASE et ses variantes** : EDLAE, **DAN** (normalisation adaptée aux données, SIGIR 2025) | MSD (morceaux) : Recall@50 0,428 contre 0,312 pour WMF ([lien](https://arxiv.org/abs/1905.03375)) ; DAN : jusqu'à +128,6 % sur les morceaux de queue, +12,4 % en évaluation sans biais ([lien](https://arxiv.org/abs/2504.05805)) | Quelques lignes de numpy | Dense : 4n² octets. 40 000 morceaux = 6,4 Go, deux copies, donc Mac 24 Go, minutes. DAN coûte pareil | Variable (greffe `ease` en cours) | 0 à +0,001. DAN ne se tente que si la greffe EASE en cours paie |
| 9 | SANSA (RecSys 2023) : EASE à très grand catalogue | Amazon Books, 91 599 articles : Recall@20 0,077 contre 0,071 pour EASE, 49 s, 9,2 Go ([lien](https://doi.org/10.1145/3604915.3608827)) ; musique Yambda : 0,0069 contre 0,0781 pour ItemKNN ([lien](https://arxiv.org/abs/2505.22238)) | [glami/sansa](https://github.com/glami/sansa), 47 ★, Apache-2.0 ; dépend de SuiteSparse (Ubuntu, macOS) | Mémoire proportionnelle aux paires de XᵀX : à 1,4 M de morceaux, des milliards de paires, trop pour 24 Go `[?]`. Il faudrait réduire à ~200 000 morceaux | Variable | 0 à +0,001, risque élevé |
| 10 | RP3beta, ItemKNN bien réglés | Au niveau des réseaux sur graphe ([lien](https://arxiv.org/abs/2308.00404)) ; ItemKNN = SASRec sur Yambda 50 M | Quelques lignes de scipy | Minutes sur les couples de l'union | Variable | ≤ +0,0003 : nos variantes de cooccurrence ont toutes mesuré moins (X9, n° 9) |
| 11 | Mult-VAE, RecVAE (auto-encodeurs non linéaires) | EASE bat Mult-VAE de 23 % en NDCG@100 sur MSD ([lien](https://arxiv.org/abs/1905.03375)) | [ilya-shenbin/RecVAE](https://github.com/ilya-shenbin/RecVAE), 119 ★, Apache-2.0 | Vocabulaire de 200 000 morceaux sur la carte : 30 à 60 min, 2 à 3 Go | Variable | 0 à +0,001, à condition que la greffe EASE paie (X9, n° 7) |
| 12 | ELSA (RecSys 2022) : EASE de rang faible sur carte | Article : https://dl.acm.org/doi/10.1145/3523227.3551482 | [recombee/ELSA](https://github.com/recombee/ELSA), 26 ★, MIT, `pip install elsarec` | 1,4 M × 256 en 32 bits = 1,4 Go de carte ; quelques époques, de quelques minutes à une heure `[?]` | Variable | ≈ 0 : son score est un produit de vecteurs de rang faible, la famille d'ALS et de `deuxtours`, déjà couverte |

## Pourquoi le n° 1 malgré la fermeture de GPU3 (les raisons neuves)
1. **GPU3 a fermé un modèle à 97 pas, pas la famille.** `petit2` a appris 97 pas, soit 13 % d'une époque sur 100 000 playlists. Le plan complet en prévoit 8 616. Le journal de la version complète, arrêtée au pas 900 parce qu'on avait pris la charge de la carte pour de la mémoire vive (GPU3), montre que le rang médian du premier caché baissait encore : 831, puis 610, puis 466. Sur OTTO, une époque complète donne 92 % du résultat final (rapport G). Nous n'avons jamais vu ce point.
2. **La porte utilisée n'était pas la bonne mesure.** Elle jugeait la source sur des tranches larges, dont GPU3 lui-même écrit qu'elles « trompent ». Et `empile.py` teste `s_max`, `s_moy_k` et `ecart`, mais **pas `s_agg`**, le score principal du modèle (ligne 27 de `empile.py`).
3. **La littérature récente ne valide que cette famille-là.** Pertes en entropie croisée (2023), eSASRec (2025), Yambda (musique, 2025) : c'est la seule où un réseau bat un voisinage à grande échelle. Elle n'avait pas été rassemblée dans G ni dans M.
4. **Le coût est minuscule** : environ 20 min de carte, inoccupée cette nuit, et un empilement de quelques minutes sur le processeur. La réponse vaut plus que le gain attendu : si le modèle appris jusqu'au bout ne paie pas, on ferme les réseaux pour de bon et la carte passe à XGBoost (X9, n° 4).

Limite honnête : dans le même empilement, `deuxtours_b2` (d2) ne rapporte rien non plus (0,1992 contre 0,1993), alors qu'il paie +0,0018 dans la vraie table. L'empilement sur deux variables est donc un test sévère. Une porte ratée de peu n'y vaut pas un non définitif.

## LE modèle à lancer cette nuit
**SASRec en entropie croisée échantillonnée, appris jusqu'au bout : notre `seq4.py`, version `plein`, sur la RTX 5060, comme variable du reclasseur.**

**Installation.** Rien à installer : le torch CUDA du PC est déjà dans le venv (commit `e89e818`). Contrôle, depuis `E:\Hack Deezer\track2` :
```powershell
.venv\Scripts\python.exe -c "import torch; print(torch.__version__, torch.cuda.is_available(), 'sm_120' in torch.cuda.get_arch_list())"
```
Plan de repli, seulement si `seq4.py` casse : `uv pip install "rectools[torch]==0.19.0"`, avec `SASRecModel(loss="sampled_softmax", transformer_layers_type=LiGRLayers)`, la recette eSASRec. Il faudrait alors écrire la conversion et la notation des couples, 2 à 3 h `[?]`.

**Plan d'essai en 3 étapes**
1. **Apprendre jusqu'au bout** (environ 25 min, carte) :
   `.venv\Scripts\python.exe -X utf8 ..\data\_scratch\gpu3\seq4.py tout --nom plein --epoques 12`
   `tout` enchaîne l'apprentissage et la mesure sur V, puis écrit `couples_V_g12b_plein.npz`. Ne pas arrêter si la « charge validée » de Windows monte vers 8 Go : c'est la carte, pas la mémoire vive (GPU3). Sur la piste : le rang médian du premier caché doit passer nettement sous 104 (la valeur de `petit2`).
2. **Porte** (quelques minutes, processeur). Ajouter d'abord `s_agg` aux variantes de `empile.py` (une ligne, à faire par le propriétaire du lot), puis :
   `.venv\Scripts\python.exe -X utf8 ..\data\_scratch\gpu3\empile.py plein`
   On continue si la variante avec `s_agg` dépasse `base` avec une borne basse de l'intervalle au-dessus de 0, **ou** si l'AUC dans les tranches de 5 rangs dépasse 0,53 dans la tranche 1-15 (`petit2` : 0,518). Sinon, on ferme la famille des réseaux et la carte passe à XGBoost.
3. **Production et juge** (environ 1 h à 1 h 30 `[?]`) :
   `seq4.py produire --nom plein --decoupes V V2 B test`, puis `greffe.Livraison("seq", <motif>, ["s_agg", "s_max", "s_moy_k", "ecart"])`, puis `controler` et `ajouter` sur les tables g12. On réapprend g12 avec les colonnes `x_seq_*`. Écart apparié sur V impair, porte : borne basse > +0,0003. Ensuite V2 une seule fois, et un dépôt seulement si les deux confirment. Le modèle n'apprend que sur A : ses scores sur B ne fuient pas.

**En parallèle sur un Mac** (rien n'est partagé avec la carte) : si la greffe EASE en cours passe 0,52 dans les tranches, refaire EASE avec la normalisation DAN (n° 8). Elle coûte le même prix et vise précisément les morceaux de queue.

## Limites
- Les gains du tableau sont supposés. Les seuls chiffres mesurés chez nous sont ceux de GPU3 (temps, mémoire, empilement de `petit2`), lus dans ses fichiers et non rejoués.
- Je n'ai pas lu les tableaux complets de Dacrema 2019, d'Anelli 2023 ni de l'étude de sept. 2026. Leurs conclusions viennent des résumés et des rapports précédents.
- Le comportement de `seq4.py` sur un Mac (MPS) n'est pas vérifié. La durée de `produire` sur B n'a jamais été mesurée.
- `s_agg` est bien dans `couples_V_g12b_petit2.npz` (clés vérifiées : p, y, rang, s_agg, s_max, s_moy_k, ecart, d2). Le venv est `track2\.venv`, pas `..\.venv` comme l'écrit GPU3 : les commandes de ce rapport sont corrigées en conséquence.
