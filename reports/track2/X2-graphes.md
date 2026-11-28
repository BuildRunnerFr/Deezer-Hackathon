# X2 · Graphes : ce que la prédiction de liens apporte à la complétion de playlists

Décision débloquée : quelles techniques de graphes coder d'ici dimanche 12 h. Recherche du 28 nov. 2026. Un lien par affirmation tirée d'une source ; `[?]` = non vérifié, estimation ou transposition de ma part. Ne répète pas `D` (noyau à trois exposants, RP3beta, EASE, ALS) ni les rapports `A` à `N`.

## 0. Version simple
Nos playlists et nos morceaux forment un graphe biparti (deux familles de nœuds ; une arête relie toujours une playlist à un morceau). Compléter une playlist est une prédiction de liens (deviner quelles arêtes absentes devraient exister). Image : les playlists sont des rues, les morceaux des maisons ; nos sources regardent déjà les maisons des rues qui croisent la nôtre (« un saut »). Le domaine dit trois choses, et la première contredit l'intuition :
1. **Marcher plus loin classe moins bien.** Sur le graphe de playlists de Spotify, la marche la plus courte possible gagne (§2). Les sauts en plus servent à repêcher les requêtes pauvres, à petite dose.
2. **Nettoyer le graphe rapporte.** Retirer les arêtes « hors sujet » des morceaux très fréquents est le seul geste de graphe dont le gain est mesuré sur des playlists (§3).
3. **Ce qui est hors de portée se rattrape en ajoutant des nœuds** (œuvre, artiste, album, mot du titre) : 7 % des cachés n'ont aucun chemin court par les playlists, et allonger la marche n'y suffit pas (§4).

## 1. Indices de voisinage : comment peser un voisin commun
Degré = nombre d'arêtes d'un nœud : `len_p` pour une playlist, `n_j` pour un morceau. Entre deux morceaux, les « voisins communs » sont les playlists qui les contiennent tous les deux.
- Cinq indices classiques, tous des façons de compter ces voisins : le compte brut (CN) ; Jaccard (compte divisé par l'union) ; Adamic-Adar (AA : chaque voisin commun pèse 1/log de son degré) ; allocation de ressources (RA : il pèse 1/degré) ; attachement préférentiel (PA : produit des deux degrés, sans regarder les voisins) (https://cran.r-project.org/web/packages/linkprediction/vignettes/proxfun.html).
- Comparés sur six réseaux réels : CN et AA en tête des neuf indices classiques, Jaccard à égalité ou en dessous, et RA au-dessus de tous dès que les degrés sont très inégaux (aire sous la courbe 0,955 contre 0,937 pour CN et 0,925 pour AA sur le réseau aérien). PA seul va de 0,45 à 0,91 selon le réseau : il ne vaut que comme a priori de popularité (https://arxiv.org/abs/0901.0553).
- Dans un graphe biparti, le plus court chemin entre une playlist et un morceau absent fait trois arêtes (playlist → graine → playlist voisine → candidat). Pour ces chemins de longueur 3 (« L3 »), le poids qui marche divise par la racine du degré de chacun des deux nœuds intermédiaires (https://www.nature.com/articles/s41467-019-09177-y).
- Chez nous : RA correspond à γ = 1 dans le noyau de `D` §1.2, AA à 1/log(len_p), L3 à γ = 0,5 et a = 0,5. Notre grille a déjà retenu γ = 0,5 (`etat/candidats.md`) : nous sommes sur le réglage L3, entre AA et RA. Cette famille est épuisée, rien à recoder `[?]`.
- Limite connue : beaucoup de paires reçoivent exactement le même score, et c'est le saut suivant qui les départage (https://arxiv.org/abs/0901.0553). C'est notre cas pour les morceaux rares : 84,6 % des morceaux sont dans 5 playlists ou moins (`R` §3), donc un seul chemin, donc des milliers d'ex æquo `[?]`.

## 2. Plusieurs sauts : Katz, chemins locaux, SimRank, marche avec retour
- Katz : somme de tous les chemins entre deux nœuds, chaque arête de plus multipliant le poids par β < 1 ; il faut inverser une matrice de la taille du graphe. L'indice des chemins locaux (LP) s'arrête un cran plus loin que les voisins communs : S = A² + ε·A³ (A = matrice d'adjacence). Il égale Katz en précision pour un coût linéaire (https://arxiv.org/abs/0905.3558), avec ε = 0,001 dans les essais d'origine (https://arxiv.org/abs/0901.0553) : le second terme départage, il ne mène pas.
- SimRank (deux nœuds se ressemblent si leurs voisins se ressemblent, défini en boucle) : mémoire et temps au carré du nombre de nœuds, infaisable au-delà d'un million (https://arxiv.org/abs/2004.03493). Écarté.
- PageRank personnalisé, ou marche aléatoire avec retour : un marcheur part des graines, saute de voisin en voisin et revient au départ avec une probabilité fixe ; on recommande les nœuds les plus visités. P3 est sa version à trois arêtes, P5 à cinq. Sur MovieLens, les marches de longueur 3 donnent les meilleurs résultats, P5 compris dans la comparaison (https://archives.iw3c2.org/www2014/proceedings/companion/p811.pdf).
- **Le résultat qui tranche pour nous.** Sur le million de playlists de Spotify, la qualité monte avec la probabilité de retour jusqu'à 0,99 ou 1, soit un seul aller-retour morceau → playlist → morceau ; à 0,5 c'est le pire réglage, la marche « dérive » loin de la playlist (https://www.cs.ru.nl/masters-theses/2018/T_van_Niedek___Random_walk_with_restart_for_automatic_playlist_continuation_and_query-specific_adaptations.pdf). Cette marche, élagage compris, faisait 0,356 de NDCG au défi 2018 (même source), sous le voisinage morceau-morceau de KAENEN à 0,365 (`D` §2).
- Pinterest observe la même chose : raccourcir la marche a augmenté de 3 % les épingles enregistrées (https://arxiv.org/abs/1711.07601).
- Exception : RecWalk fait marcher K pas sur un modèle morceau-morceau (et non sur le graphe brut) en freinant la dérive ; +16,5 % de NDCG au-dessus d'un cosinus, sur MovieLens (https://arxiv.org/abs/1909.03579). Jamais mesuré sur des playlists `[?]`.
- **Verdict.** Au-delà d'un saut, le rappel ne monte que dans deux cas : la requête pauvre (titre seul, une graine, graines rares) et les ex æquo. Dose : ε ≈ 0,01, jamais une source à part entière `[?]`.

## 3. Pixie (Pinterest) et « Who to Follow » (Twitter) : ce qui se transpose
- Pixie : sur un graphe épingles ↔ tableaux de 3 milliards de nœuds et 17 milliards d'arêtes, des marches courtes partent des épingles de la requête, on compte les visites et on sert les plus visitées en 60 ms (https://arxiv.org/abs/1711.07601). Réglages publiés ensuite : 100 000 pas, retour à 0,5, arrêt dès que le 1 000ᵉ candidat a 20 visites, ce qui double la vitesse (https://medium.com/pinterest-engineering/an-update-on-pixie-pinterests-recommendation-system-6f273f737e1b).
- Idée 1, le bonus « multi-touches » : au lieu d'additionner les visites venues de chaque graine, V[j] = (Σ_graines √V_graine[j])². Quatre graines qui donnent 4 visites chacune valent 64, une seule qui en donne 16 vaut 16 (https://blog.acolyer.org/2018/05/23/pixie-a-system-for-recommending-3-billion-items-to-200-million-users-in-real-time).
- Idée 2, le budget par graine : le nombre de pas alloués croît avec le degré de la graine, mais moins vite que lui (https://arxiv.org/abs/1711.07601). C'est l'inverse de notre IDF, qui baisse les graines fréquentes.
- Idée 3, l'élagage : retirer les 10 % de tableaux les plus dispersés (entropie de leurs sujets), puis ne garder pour chaque épingle de degré n que ses n^δ arêtes vers les tableaux qui lui ressemblent le plus. À δ = 0,91 le graphe garde 20 % de ses arêtes et la prédiction de liens gagne 58 % de F1 (https://arxiv.org/abs/1711.07601).
- **Sur des playlists** (mémoire de 2018, lien §2) : l'élagage est le geste le plus rentable, R-précision 0,1827 → 0,1865 et NDCG 0,3646 → 0,3712 à δ = 0,95, puis 0,1913 et 0,3770 avec un δ par longueur de requête (1,0 sous 5 graines ; 0,95 de 5 à 24 ; 0,9 de 25 à 99). Les idées 1 et 2 ont dégradé le score dans leurs essais préliminaires.
- « Who to Follow » : un « cercle de confiance » (les 500 nœuds les mieux notés par une marche avec retour autour de l'utilisateur), puis SALSA (un va-et-vient de scores entre les deux côtés d'un petit graphe biparti : les « relais » notent les « cibles », qui renotent les relais) sur ce seul cercle ; tout le graphe tient en mémoire sur une machine (https://web.stanford.edu/~rezab/papers/wtf_overview.pdf). Transposition : relais = nos playlists voisines, cibles = leurs morceaux `[?]`.
- Non repris : le tirage au hasard et l'arrêt anticipé, faits pour répondre en 60 ms. Pour 28 000 requêtes, le produit de matrices donne le résultat exact (§7).

## 4. Graphe hétérogène : ajouter des nœuds plutôt que des sauts
Un graphe hétérogène a plusieurs types de nœuds ; un métachemin est une suite de types imposée à la marche, par exemple morceau → artiste → morceau. Chacun répond à un trou mesuré dans `R` :
- **Morceau → œuvre → morceau** (œuvre = même titre et même artiste) : 76 % des occurrences portent sur une œuvre à plusieurs identifiants et 23,5 % sur une version qui n'est pas la plus fréquente (`R` §7). Fusionner les versions en un nœud densifie le graphe ; une graine inconnue du train (5,7 %, `R` §4) retrouve le voisinage de sa version courante `[?]`.
- **Morceau → artiste (ou album) → morceau** : 13 % des cachés sont d'un artiste fourni, 4 % d'un album fourni, 45 % en tête de fichier (`R` §5 et §7). Seul, ce signal est faible (NDCG 0,075 contre 0,387 pour l'ensemble chez Creamy Fireflies), mais leur matrice playlist-morceau « en couches » par album et artiste aidait les playlists à graines tirées au hasard (https://arxiv.org/abs/2010.06233). Pour les morceaux sans historique, passer par le catalogue de l'artiste fait plus que doubler rappel et NDCG face au contenu seul (https://dl.acm.org/doi/10.1145/3774935.3806178).
- **Mot du titre → playlist → morceau → playlist → morceau** : en 2018, « titre seul » se traitait en prenant les morceaux les plus fréquents des playlists au titre proche comme graines d'une marche, 100 au plus (lien §2) ; MIPT_MSU lançait aussi une seconde marche depuis les mots du titre (`A`). Gain isolé non publié `[?]`.
- Piège : un artiste ou un mot courant est un nœud géant qui disperse tout. À l'arrivée sur un artiste, descendre vers ses morceaux en proportion de n_j et s'arrêter à 30 `[?]`.

## 5. Plongements de graphes : lesquels tiennent sur notre machine
Un plongement donne à chaque nœud un vecteur, proche de celui de ses voisins. Nous en avons un, celui de Deezer, absent pour 41 % des morceaux (`R` §8).

| Méthode | Principe | Sur notre machine | Verdict |
|---|---|---|---|
| Propagation des vecteurs Deezer | un morceau sans vecteur reçoit la moyenne de ceux de ses voisins, les vecteurs connus restant fixes | produits creux × dense ; 10 s sur une carte pour 2,5 M de nœuds et 123 M d'arêtes, 4 % de perte relative avec 99 % de vecteurs manquants (https://proceedings.mlr.press/v198/rossi22a.html) | **Recette 2** |
| SVD tronquée + filtre GF-CF | score = requête × (voisinage normalisé + α × projection sur les 256 premiers vecteurs singuliers), sans apprentissage | `torch.svd_lowrank` accepte une matrice creuse (https://docs.pytorch.org/docs/main/generated/torch.svd_lowrank.html) ; 66 s contre 35 h pour LightGCN sur Amazon-book, rappel@20 0,0710 contre 0,0411 (https://arxiv.org/abs/2108.07567) | Réserve : sur les playlists de 2018, la SVD reste sous le kNN (`J`) |
| ProNE | factorisation creuse, puis lissage spectral des vecteurs | un seul fil, 10 à 400 fois plus rapide que node2vec et DeepWalk sur 20 fils (https://www.ijcai.org/Proceedings/2019/0594.pdf) ; 9,3 M de nœuds × 128 en 64 bits = 9,5 Go `[calcul]` | Non, sauf restreint aux morceaux vus 2 fois ou plus |
| node2vec, DeepWalk, GraRep | marches aléatoires puis word2vec, ou puissances de la matrice | 10 à 400 fois plus lents que ProNE (même source) | Non |
| LightGCN | vecteurs appris par descente de gradient, lissés sur le graphe | 35 h sur Amazon-book (lien GF-CF) ; RP3beta, sans apprentissage, finit 2ᵉ sur Yelp devant des réseaux de graphes (https://arxiv.org/abs/2308.00404) | Non |
| PinSage | réseau de graphes de Pinterest nourri de variables de contenu | entraînement long sur carte `[?]` | Non |

## 6. Communautés et propagation d'étiquettes
- Louvain et Leiden regroupent les nœuds en communautés qui maximisent la modularité (plus d'arêtes dedans qu'attendu par hasard) ; Leiden passe à des graphes de millions de nœuds tant qu'ils tiennent en mémoire, avec un paramètre de résolution pour la finesse (https://github.com/vtraag/leidenalg). Temps : de l'ordre de 30 s avec `igraph` pour 3,8 M de nœuds et 16,5 M d'arêtes (https://developer.nvidia.com/blog/how-to-accelerate-community-detection-in-python-using-gpu-powered-leiden/) ; chez nous quelques minutes et 3 à 4 Go `[?]`.
- Usage : trois résolutions donnent trois tailles de « micro-familles » ; variables pour le reclasseur (part des graines dans la famille du candidat) et repli pour « titre seul ». Seul indice de gain : régler le mélange par grappe de playlists, +0,0058 de NDCG chez Creamy Fireflies (https://arxiv.org/abs/2010.06233). Aucun gain de rappel publié `[?]` : en réserve.
- Propagation d'étiquettes (chaque nœud prend l'étiquette majoritaire de ses voisins, en boucle) : rapide, communautés de qualité moyenne (https://arxiv.org/abs/2411.02268). Sa version continue, appliquée aux vecteurs, est la recette 2.

## 7. Mise en œuvre : produits creux sous 3 Go
- X (playlists × morceaux) en CSR (format creux rangé par lignes), indices et valeurs sur 32 bits : 67 M × 8 octets = 0,54 Go, Xᵀ autant ; les deux ensemble sous 1,2 Go `[calcul]`.
- Toujours partir de Q (requêtes × morceaux) et multiplier vers la droite, par lots de 250 à 500 requêtes : Q·Xᵀ (playlists voisines), tronqué aux K meilleures par ligne, puis ·X. Un lot reste sous 1 Go `[? à mesurer sur 500 requêtes]`.
- Tout second saut repart d'un vecteur tronqué (200 à 1 000 morceaux par requête) : sans troncature, la ligne devient dense (8,3 M de valeurs par requête).
- Marche avec retour exacte, si on la veut : PyTorch sur la carte, X et Xᵀ en `torch.sparse_csr_tensor`, lots de 32 à 64 requêtes en dense (8,3 M × 64 × 4 octets = 2,1 Go), deux produits par itération, `topk(300)` à la fin ; de l'ordre de 10 min pour 28 000 requêtes `[? estimation]`.
- **Avant de coder 1 et 4, 20 min de mesure sur V** : part des cachés atteignables (a) par l'œuvre, (b) par les 100 premiers artistes voisins, (c) à deux sauts depuis les 200 premiers candidats. C'est le plafond de chaque recette ; sous +2 points de cachés atteints, on la saute.

## Les cinq recettes à coder, dans l'ordre
Notations : Q requêtes × morceaux, X playlists × morceaux, E vecteurs Deezer (int8, 1,06 Go), `noyau` = le noyau à trois exposants déjà codé. Temps et coûts sont des estimations `[?]` ; chaque recette passe par V avant de rejoindre le mélange.

**1. Nœuds « œuvre », « artiste », « album » (graphe contracté).** Code 1 h 30 · calcul 5 à 10 min · pic 2 Go.
```
Mw = morceaux × œuvres (un 1 par ligne) ; A = morceaux × artistes
Xw = binarise(X @ Mw) ; Qw = binarise(Q @ Mw)        # graine rare ou inconnue → son œuvre
Sw = noyau(Qw[lot], Xw), top 1 000 œuvres par requête
S1 = Sw @ (Mwᵀ ⊙ part)      # part[j] = n_j / n_œuvre : la version la plus courante d'abord
Xa = X @ A ; Sa = noyau(Q[lot] @ A, Xa), top 100 artistes
S2 = Sa @ (Aᵀ ⊙ top30)      # les 30 morceaux les plus fréquents de chaque artiste voisin
écrire « oeuvre » et « artiste-voisin » comme deux sources de plus, 300 candidats chacune
```
Gain attendu : non publié `[?]` ; gisement mesuré : 23,5 % des occurrences sur une version minoritaire, 7 % de cachés sans chemin (`R`). Arrêt : rappel@300 de l'union < +0,01 sur V.

**2. Propagation des vecteurs Deezer le long du graphe.** Code 45 min · calcul 5 min · pic 2 Go.
```
connu[j] = (norme de E[j] > 0)
pour chaque bloc de 16 dimensions :                    # 8,3 M × 16 × 4 octets = 0,5 Go
    P  = (X @ E[:, bloc]) / nb de morceaux connus de la playlist    # centre de chaque playlist
    Em = (Xᵀ @ P) / n_j                                # moyenne des centres de ses playlists
    E[~connu, bloc] = Em[~connu]                       # les vecteurs connus ne bougent pas
graine absente du train : moyenne des vecteurs de son album, sinon de son artiste
contrôle : masquer 5 % des vecteurs connus, propager, mesurer le cosinus avec le vrai
```
Gain attendu : couverture de 59 % à près de 100 % des morceaux du train, soit 11,7 % des occurrences et 11,4 % des graines rendues à la source « vecteurs » (`R` §8) ; 4 % de perte seulement avec 99 % de manquants (lien §5). Arrêt : cosinus médian du contrôle < 0,5 (repères de `R` : 0,771 dans une playlist, 0,147 au hasard).

**3. Élagage des arêtes par cohérence (Pixie).** Code 1 h · calcul 15 min · pic 2,5 Go.
```
C = normalise(X @ E)                                  # centre de chaque playlist, 1 M × 128
coh[p, j] = E[j] · C[p] pour chaque arête, par tranches de 1 M d'arêtes
disp[p] = 1 − ‖moyenne des vecteurs unitaires de p‖  # playlist fourre-tout
retirer les 10 % de playlists les plus dispersées
pour chaque morceau de degré n : garder ses ceil(n^δ) arêtes de plus forte coh
δ = 1,0 (titre + 1) ; 0,95 (5 ou 10 graines) ; 0,90 (25 graines)
relancer « jumelles » et « cooccurrence » sur X_δ, sans autre changement
```
Gain attendu : +0,004 à +0,009 de R-précision et +0,007 à +0,012 de NDCG sur les playlists de 2018 (lien §2) ; +58 % de F1 chez Pinterest (lien §3). Arrêt : < +0,002 de score sur V à δ = 0,95.

**4. Second tour restreint au cercle (SALSA) et repêchage des requêtes pauvres.** Code 1 h 30 · calcul 10 min · pic 2 Go.
```
w  = poids des K = 1 000 playlists voisines (source « jumelles »)      # le cercle
t  = Xᵀ_K @ w                                  # scores des morceaux
w2 = (X_K @ (t ⊙ idf)) / len^γ                 # les playlists riches en morceaux bien notés remontent
t' = Xᵀ_K @ (w/‖w‖ + μ·w2/‖w2‖)                # μ ∈ {0,1 ; 0,3 ; 1}
si requête pauvre (titre seul, 1 graine, ou somme des degrés des graines < 50) :
    graines2 = 200 premiers de t' (titre seul : 100 premiers de la source « titre »)
    t'' = t' + ε · noyau(graines2, X), ε = 0,01   # chemins locaux : départage et repêchage
```
Gain attendu : incertain ; SALSA sur un cercle est ce que Twitter a gardé en production (lien §3), mais la marche longue perd sur les playlists (§2). Arrêt : < +0,002 sur V, ou rappel@300 des requêtes pauvres inchangé.

**5. Bonus multi-touches à l'agrégation des graines.** Code 30 min · calcul 5 min.
```
S_i = ligne de similarité de la graine i, top 2 000       # par graine, avant la somme
score(j) = ( Σ_i (w_i · S_ij)^p )^(1/p)        p ∈ {0,5 ; 0,75 ; 1 ; 1,5}
# p = 0,5 : formule de Pixie ; p = 1 : notre somme actuelle
w_i : idf(i) (actuel) contre un poids croissant avec le degré (Pixie)
régler p par scénario : attendu utile à 25 graines au hasard, sans effet à 1 graine
```
Gain attendu : contradictoire, positif chez Pinterest (lien §3), négatif sur les playlists de 2018 en essai préliminaire (lien §2). Arrêt : une grille de 4 valeurs, gardé seulement à +0,002.

Non retenus : SimRank et Katz (coût), node2vec, ProNE, LightGCN et PinSage (§5), marche avec retour comme source autonome (§2). En réserve : filtre GF-CF, communautés de Leiden.
