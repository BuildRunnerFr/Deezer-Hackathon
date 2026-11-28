# X3 · Événements rares et lissage : ce que les modèles de langue savent faire de comptages de 1, 2, 3

Décision débloquée : quelles techniques de statistique des petits comptages coder dans les douze prochaines heures. Recherche du 28 nov. 2026. Un lien par affirmation tirée d'une source ; `[?]` = non vérifié ; `[calcul]` et `[dérivation]` = de ma main, à rejouer. Ne répète pas A à N (Tversky, « shrink », BM25, IDF, RP3beta, EASE sont dans D). Notation : X = playlists × morceaux, C_ij = nombre de playlists contenant i et j, n_i = nombre de playlists de i, len_p = longueur de p, M = 8,3 M de morceaux, N = nombre de graines.

## 0. Version simple
Un comptage de 1 ressemble à un témoin unique : il a vu quelque chose, mais on ne parie pas tout sur lui. Les modèles de langue à n-grammes ont le même souci depuis trente ans (prédire le mot suivant avec des suites vues une fois) et ont deux gestes rodés : **retirer un peu à chaque comptage** (la « décote »), puis **donner la part retirée à un niveau plus grossier** (le « repli »). Nous avons les niveaux grossiers tout prêts : œuvre, album, artiste, étiquette, marché. Trois constats changent le plan :
1. Aucune formule d'association ne sauve un comptage de 1 : il faut le peser par ce qu'il vaut vraiment (mesurable en 20 minutes), puis se replier.
2. Plusieurs techniques demandées sont déjà dans notre code sous un autre nom (§5) : inutile de les recoder.
3. La borne de Wilson vise la mauvaise cible pour notre score (§6).

## 1. Ce que vaut un comptage de 1
- **Good-Turing** (estimer la part du « jamais vu » à partir du nombre de choses vues une seule fois) : probabilité que la prochaine occurrence soit un inconnu = N₁/N, où N₁ = nombre d'espèces vues une fois (https://en.wikipedia.org/wiki/Good%E2%80%93Turing_frequency_estimation). Chez nous : 55,59 % × 8 306 919 morceaux / 66 935 312 occurrences = **6,9 %** `[calcul]`. La radiographie mesure 5,74 % de graines absentes du train et 7,2 % de cachés hors de toute playlist vue : la formule tombe juste. Conséquence : environ 7 % de la cible est hors de portée de toute cooccurrence au niveau morceau, quel que soit le réglage ; seuls l'œuvre, l'album, l'artiste et l'embedding y mènent.
- **Comptage corrigé** : r* = (r+1)·N_{r+1}/N_r, avec N_r = nombre de paires vues exactement r fois (même source). Sans hyperparamètre.
- **Mesure « moitié contre moitié »** (Church et Gale) : sur 22 millions de mots, une paire vue 1 fois dans une moitié apparaît 0,448 fois dans l'autre, 2 fois → 1,25, 3 fois → 2,24 ; d'où l'idée de retirer environ 0,75 à tout comptage (https://web.stanford.edu/~jurafsky/slp3/C.pdf). Décote fermée : D = n₁/(n₁ + 2n₂), n₁ et n₂ = nombres de paires vues une et deux fois (même source).
- **Les mesures d'association n'y changent rien.** Sur des paires de mots vues 1 ou 2 fois, aucune des cinq mesures testées (fréquence, test t, rapport de vraisemblance, khi-deux, information mutuelle) n'extrait un nombre substantiel de vraies associations, et les auteurs contestent l'idée que le rapport de vraisemblance gère bien les basses fréquences (https://aclanthology.org/P01-1025.pdf). Avec 1 M de playlists, une cooccurrence unique entre deux morceaux vus une fois donne G² ≈ 28, bien au-dessus du seuil 10,83 (p = 0,001) `[calcul]` : le test dit « significatif » alors que l'estimation ne vaut rien, parce que l'hypothèse nulle (tirages indépendants) est fausse pour des playlists recopiées par albums `[?]`.

## 2. Le repli hiérarchique : Kneser-Ney, Pitman-Yor, KDD Cup 2011
**Kneser-Ney interpolé** (la méthode de lissage de référence des n-grammes : décote fixe, et la masse retirée va à un modèle plus grossier) (https://web.stanford.edu/~jurafsky/slp3/C.pdf) :
`P(w | contexte) = max(C(contexte, w) − d, 0) / C(contexte) + λ(contexte) · P_repli(w)`, avec `λ(contexte) = d · T(contexte) / C(contexte)` et T = nombre de suites distinctes vues après ce contexte.
Le point qui nous sert : **λ n'est pas réglé, il se calcule**. Un contexte vu peu, avec presque autant de suites distinctes que d'occurrences, renvoie presque tout au repli ; un contexte riche garde sa propre statistique. C'est le dosage automatique « graine rare → fais confiance à son artiste » que nous réglons aujourd'hui à la main avec l'IDF.
**Probabilité de continuation** : au niveau de repli, on ne classe plus par fréquence mais par nombre de contextes distincts où le mot est apparu ; « Kong » est fréquent mais ne suit que « Hong », « lunettes » suit beaucoup de mots et fait un meilleur repli (même source).
**Transposition avec nos objets** `[dérivation]`. Niveaux ℓ = 0 morceau, 1 œuvre, 2 artiste ; g_ℓ(i) = groupe de i ; C_ℓ(u,v) = Σ des C_ij pour i ∈ u, j ∈ v ; n_ℓ(u) = Σ_v C_ℓ(u,v) ; T_ℓ(u) = nombre de v distincts.
```
P_0(j|i) = max(C_0(i,j) − D_0, 0)/n_0(i) + [D_0·T_0(i)/n_0(i)] · P_1(œuvre(j) | œuvre(i)) · part(j dans son œuvre)
P_1(v|u) = max(C_1(u,v) − D_1, 0)/n_1(u) + [D_1·T_1(u)/n_1(u)] · P_2(artiste(v) | artiste(u)) · part(v chez son artiste)
P_2(b|a) = max(C_2(a,b) − D_2, 0)/n_2(a) + [D_2·T_2(a)/n_2(a)] · P_cont(b),   P_cont(b) ∝ nombre d'artistes distincts qui accompagnent b
score(j | playlist) = Σ_{i graine} poids_i · P_0(j|i)
```
On garde la somme sur les graines, pas le produit `[?]` : sur le jeu musical très creux R3-Yahoo, le modèle qui multiplie sur les morceaux du profil (RM2) fait moins bien que celui qui fait voter des voisins (RM1) (https://www.dc.fi.udc.es/~dvalcarce/pubs/valcarce-etal-ecir2015.pdf), comme chez nous `voisins` (0,170) devant `cooccurrence` (0,145).
- **Réglage en dix minutes** : D_ℓ = n₁/(n₁+2n₂) lu sur l'histogramme des comptages du noyau à chaque niveau ; rien d'autre.
- **Remplace** : l'option `idf` et le poids par graine de `cooccurrence.py` ; ajoute deux noyaux (œuvre, artiste) calculés par la même fonction `noyau` sur X regroupée.
- **Coût** : X_œuvre et X_artiste ≈ 0,3 à 0,6 Go chacune ; lignes des seules graines ; plafonner à 20 000 playlists tirées au hasard par artiste très présent `[calcul]`.
- **Pitman-Yor hiérarchique** (modèle bayésien complet dont les tirages suivent une loi de puissance, comme nos fréquences) : Kneser-Ney interpolé en est exactement une approximation, et l'inférence complète ne fait que rejoindre le Kneser-Ney modifié (https://www.cl.uni-heidelberg.de/courses/ws12/bayesmethods/Teh06.pdf). Donc ne pas le coder : la formule ci-dessus en est la version à coût nul. Même conclusion pour les processus de Dirichlet hiérarchiques `[?]`.
- **Gain publié de la taxonomie, KDD Cup 2011 piste 2** (Yahoo! Music : distinguer trois morceaux aimés de trois non notés, avec la hiérarchie morceau → album → artiste → genre) :
  - Vainqueurs (Taïwan, 97,45 % de réussite : https://proceedings.mlr.press/v18/mckenzie12a.html). Ils fabriquent des « quasi-données » : chaque morceau remplacé par son album, puis par son artiste, et les mêmes modèles relancés dessus ; gain de 0,9 à 1,8 % pour certains modèles. Leur voisinage « conscient de la taxonomie » note la parenté de deux morceaux par Σ_{groupes communs} 1/(taille du groupe + λ_g), λ_g = 100 : 7,30 % d'erreur avec la taxonomie seule, 3,88 % une fois multiplié par des corrélations de cooccurrence ; c'est leur deuxième meilleur modèle seul en validation (4,29 % contre 4,04 % pour la factorisation) (https://chunliangli.github.io/docs/wskdd11cup_two.pdf).
  - Mnih : vecteur du morceau = vecteur propre + poids × vecteur de l'album + poids × vecteur de l'artiste ; erreur 6,017 % → 5,350 %. Quatre variables « l'utilisateur a-t-il noté l'album, l'artiste » font mieux encore : 3,916 %, et 3,708 % avec les deux. Le genre n'apporte rien (https://www.cs.toronto.edu/~amnih/papers/kddcup_2011.pdf).
  - Leçon : la taxonomie rapporte d'abord comme **variables du second étage**, ensuite comme repli dans les générateurs.

## 3. Bayesian Sets (Ghahramani et Heller) : notre énoncé, en forme fermée
Énoncé du papier : on donne quelques éléments d'un ensemble, on classe tous les autres par score(x) = p(x | graines) / p(x), un facteur de Bayes (rapport entre « x vient du même moule que les graines » et « x est quelconque ») (https://mlg.eng.cam.ac.uk/zoubin/papers/bsets-nips05.pdf). Chaque élément est un vecteur de caractéristiques binaires indépendantes, avec un a priori Bêta(α_f, β_f) par caractéristique f. Le logarithme du score est **linéaire** (même source) :
`log score(x) = c + Σ_f q_f·x_f`, `q_f = log(α_f + s_f) − log α_f − log(β_f + N − s_f) + log β_f`, s_f = nombre de graines qui ont f ; a priori `α = c·m`, `β = c·(1 − m)`, m = part du catalogue qui a f, c = 2 dans le papier.
Coût : un seul produit matrice creuse × vecteur ; 1,1 s par requête sur 2,4 M d'entrées non nulles, en Matlab sur un portable de 2005 (même source).
**Avec nos objets** `[dérivation]` : caractéristiques du morceau j = « j est dans la playlist p » (1 M de colonnes), plus « artiste a », « album b », « œuvre o ». Pour une playlist p : m_p = len_p / M. En ne gardant que ce qui dépend de j :
`score(j) = Σ_{p ∋ j, s_p ≥ 1} [ ln(1 + s_p·M/(c·len_p)) + ln((c+N)/(c+N−s_p)) ] − n_j · ln(1 + N/c)` + même terme pour l'artiste, l'album, l'œuvre de j (avec m_a = nombre de morceaux de a / M).
Lecture : c'est un vote de playlists voisines où (a) le poids d'une voisine croît comme le **logarithme** du nombre de graines partagées, pas comme une puissance ; (b) une playlist courte pèse plus (len_p au dénominateur) ; (c) chaque playlist de j qui ne contient aucune graine **retire** des points. Avec c = 2 et N = 10 : +11,1 par playlist partagée, −1,79 par playlist non partagée, donc j n'est bien classé que si plus de 16 % de ses playlists touchent une graine ; avec c = 200, le seuil tombe à 0,8 % `[calcul]`. **c est donc le curseur de pénalité de popularité** : c'est lui qu'on règle, sur {2 ; 20 ; 200 ; 2 000}, quatre passes.
- **Remplace** : dans `voisins_playlists.Reglages`, les quatre réglages `ponderation`, `exp_longueur`, `puissance`, `exp_cible` par un seul (c). Même deux produits creux, plus un vecteur `pop × ln(1+N/c)` soustrait.
- **Ce qu'il apporte que le cosinus n'a pas** : une échelle commune pour mêler playlists, artiste, album et œuvre dans un même score, utile pour les 56 % de morceaux vus une fois, où la seule caractéristique « playlist » ne dit presque rien.
- **Gain publié** : aucun chiffre de rappel ; seulement un test de préférence sur 30 personnes (81,5 à 96,7 % préfèrent ses listes à celles de Google Sets) (même source). Gain chez nous : inconnu `[?]`. L'hypothèse d'indépendance des caractéristiques est fausse pour des playlists qui se recopient : s'attendre à des scores trop tranchés.

## 4. Rétrécir vers le parent : Dirichlet, Bêta-binomial, vraisemblance de requête
- **Lissage de Dirichlet** (ajouter μ pseudo-observations tirées d'un modèle de fond) : p(i | u) = (compte + μ·p(i | fond)) / (total + μ) (https://www.dc.fi.udc.es/~dvalcarce/pubs/valcarce-etal-ecir2016b.pdf). **C'est déjà la formule de notre source titre** (`[compte + kappa × attendu] / (n + kappa)`, rapport T).
- **Bayésien empirique** (apprendre l'a priori sur l'ensemble des données, puis tirer chaque petite estimation vers la moyenne de son groupe) : moins on a d'observations, plus on est ramené à la moyenne (https://www.r-bloggers.com/2015/09/understanding-empirical-bayes-estimation-using-baseball-statistics/). Avec nos objets `[dérivation]` : `p̂(j | i) = (C_ij + κ·P(j | artiste(i))) / (n_i + κ)`. κ par la méthode des moments : κ = m(1−m)/v − 1 (m, v = moyenne et variance de C_ij/n_i chez les graines bien observées du même artiste), ou trois essais {2 ; 10 ; 50}. James-Stein est le même geste pour des moyennes gaussiennes `[?]`.
- **Combien lisser ?** En recommandation, un peu de lissage est décisif, beaucoup dégrade ; la décote absolue est la seule dont le réglage ne change pas le résultat de façon significative (https://www.dc.fi.udc.es/~dvalcarce/pubs/valcarce-etal-ecir2015.pdf). Cohérent avec T : kappa 0,5, 2 ou 8 donnent le même score. Ne pas passer de temps sur κ.
- **Vraisemblance de requête pour choisir les voisines** (classer les playlists d'entraînement par la probabilité qu'elles « génèrent » nos graines, lissée par Dirichlet) : remplace le cosinus dans la sélection des voisins. nDCG@10 : 0,3430 → 0,3622 sur MovieLens 1M, 0,2476 → 0,2537 sur LibraryThing (livres, très creux), 0,0274 → 0,0276 sur R3-Yahoo ; μ optimal 4 500 à 10 000 ; la décote absolue, elle, fait moins bien que le cosinus à cet endroit (https://www.dc.fi.udc.es/~dvalcarce/pubs/valcarce-etal-ecir2016b.pdf). Forme utile `[dérivation]` : `sim(q, n) = Σ_{i ∈ q ∩ n} ln(1 + T/(μ·n_i)) − |q|·ln(len_n + μ)`, T = 66,9 M d'occurrences. Petit μ : forte pénalité des longues playlists ; grand μ : presque aucune.
- **Mise en garde** : le même article trouve que le terme de « shrink » ajouté au cosinus **dégrade** le classement (même source). Notre réglage `lissage` peut rester à 0.

## 5. Mesures d'association : laquelle, et ce qu'on a déjà
| Mesure | Formule avec nos objets | Comportement sur comptages de 1 à 3 | Verdict |
|---|---|---|---|
| Lift, information mutuelle ponctuelle (PMI) | ln(C_ij·N / (n_i·n_j)) | biais connu vers les événements rares : un contexte rare vu une fois obtient un score énorme (https://aclanthology.org/Q15-1016.pdf) | c'est notre noyau avec a = b = 1 : à éviter |
| PMI à contexte lissé | n_j remplacé par n_j^0,75 | réduit ce biais, améliore de façon constante sur toutes les tâches testées (même source) | **déjà là** : b = 0,75 dans notre noyau |
| PMI décalée | max(PMI − ln k, 0), k ∈ {1 ; 5 ; 15} (même source) | coupe les paires à faible lift, donc tubes × tubes ; ne touche pas rare × rare `[calcul]` | un seuil de lift, 3 lignes, gain faible `[?]` |
| PMI^k | un facteur p(i,j) de plus dans le logarithme, pour corriger le biais des basses fréquences (https://www.scitepress.org/Papers/2011/36551/36551.pdf) | PMI² = ln(C²/(n_i·n_j)) = ln(cosinus²) `[dérivation]` | **déjà là** : cosinus avec `puissance` |
| Rapport de vraisemblance G² (Dunning) | 2·Σk·(H(k) − H(lignes) − H(colonnes)) sur le tableau 2×2 (https://tdunning.blogspot.com/2008/03/surprise-and-coincidence.html) | les tests fondés sur la loi normale surestiment la significativité des événements rares, G² non (https://aclanthology.org/J93-1003/) ; mais voir §1 | **masque, pas poids** : Dunning recommande de s'en servir comme filtre puis de mesurer la force autrement (lien du blog) |
| Khi-deux, test t | (C − E)²/E ; (C − E)/√C | khi-deux et PMI remplissent leur tête de liste de paires rares (https://aclanthology.org/P01-1025.pdf) | non |
| Score Amazon | (C_ij − E_ij)/√E_ij, E_ij corrigé du fait que les gros acheteurs achètent de tout (https://muratbuffalo.blogspot.com/2017/07/paper-summary-two-decades-of.html) ; E_ij = Σ_{p ∋ i} [1 − (1 − P_j)^len_p] `[?]` | retire les tubes attendus par hasard dans les longues playlists | notre exposant `gamma` en est la version rapide ; variable possible du reclasseur |
| Jaccard, conviction | C/(n_i+n_j−C) ; (1 − n_j/N)/(1 − C/n_i) | 1/1 donne le score maximal | non `[?]` |

Masque G² traduit en règle simple `[calcul]` : au seuil 10,83, un comptage de 1 ne passe que si n_i·n_j < 1 700 environ, un comptage de 2 que si n_i·n_j < 49 000. Autrement dit le masque retire les cooccurrences uniques entre deux morceaux moyennement fréquents, là où elles sont le plus sûrement du hasard.

## 6. Fiabilité d'un score : Wilson, et pourquoi s'en passer
Borne basse de Wilson (classer par la valeur que la vraie proportion dépasse avec 95 % de confiance) : `(p̂ + z²/2n − z·√((p̂(1−p̂) + z²/4n)/n)) / (1 + z²/n)`, z = 1,96 (https://www.evanmiller.org/how-not-to-sort-by-average-rating.html). Avec p̂ = C_ij/n_i `[calcul]` : 1/1 → 0,21 ; 2/2 → 0,34 ; 5/10 → 0,24 ; 20/100 → 0,13. Elle place 2/2 au-dessus de 5/10. Or Recall et NDCG se maximisent en classant par probabilité **moyenne** d'être caché, pas par borne prudente `[?]` ; la moyenne rétrécie du §4 (κ = 10, fond 0,01) donne 0,10 ; 0,18 ; 0,26 ; 0,18 et remet 5/10 en tête. Wilson : au mieux une variable du reclasseur, jamais un score.

## Les cinq recettes à coder, dans l'ordre
Les gains attendus chez nous sont des estimations `[?]` ; seuls les chiffres liés sont publiés. Vérification de chaque recette : score officiel sur V, deux moitiés dans le même sens, journalisé.

**1. La table « ce que vaut un comptage » (30 min, décide de la suite).**
Formule : histogramme N_c des comptages du noyau (gamma = 0, b = 0) sur 5 000 graines ; r*(c) = (c+1)·N_{c+1}/N_c ; contrôle en coupant A en deux moitiés (comptage c dans l'une → moyenne dans l'autre). Puis dans `cooccurrence.noyau` : multiplier chaque case par r*(C)/C pour C ≤ 3, par (C − D)/C au-delà, D = n₁/(n₁+2n₂). Même décote sur le nombre de voisines qui votent pour un morceau dans `voisins_playlists`.
Gain : la famille « décote » est la meilleure des n-grammes (https://web.stanford.edu/~jurafsky/slp3/C.pdf) ; chez nous +0,001 à +0,004 sur `cooccurrence`.
Arrêt : si r*(1) ≥ 0,8, les comptages de 1 sont fiables et le diagnostic est faux : abandonner 1 et 5, garder 2 et 3 pour les seuls morceaux jamais vus.

**2. Variables « petits effectifs » et taxonomie pour le reclasseur (45 min, en parallèle de 1).**
Dans `arbitre/variables.py`, par couple (playlist, candidat j) : nombre de graines distinctes liées à j (C_ij > 0), max et somme des C_ij bruts, somme des r*(C_ij) ; les mêmes au niveau œuvre et artiste ; moyenne rétrécie (C_ij + 10·P(j | artiste(i)))/(n_i + 10) ; nombre d'étiquettes distinctes et d'artistes distincts qui accompagnent j, rapporté à n_j (continuation) ; niveau le plus fin où j est relié (0, 1, 2).
Gain : erreur 6,017 % → 3,916 % avec quatre variables de taxonomie chez Mnih (https://www.cs.toronto.edu/~amnih/papers/kddcup_2011.pdf).
Arrêt : importance des nouvelles variables sous 5 % du total et moins de +0,002 sur V.

**3. Repli œuvre → artiste à la Kneser-Ney, comme source `repli` (2 h).**
Formule du §2. D'abord la mesure de 10 minutes : plafond@300 de l'union avec et sans les candidats de niveau œuvre et artiste ; coder seulement si le plafond monte d'au moins 0,01.
Gain : +0,9 à +1,8 % avec les quasi-données album et artiste (https://chunliangli.github.io/docs/wskdd11cup_two.pdf) ; chez nous le gisement mesuré est de 76 % d'occurrences sur des œuvres à versions multiples.
Arrêt : moins de +0,003 sur `cooccurrence` seule et moins de +0,01 de rappel@300 dans l'union.

**4. Bayesian Sets, pondération `bsets` de `voisins_playlists` (1 h).**
Formule du §3, caractéristiques playlist + artiste + album + œuvre, c ∈ {2 ; 20 ; 200 ; 2 000}, réglé par scénario (viser « titre + 1 » et « 5 morceaux »).
Gain : pas de chiffre publié (https://mlg.eng.cam.ac.uk/zoubin/papers/bsets-nips05.pdf) ; pari sur la diversité des candidats apportés au reclasseur.
Arrêt : au meilleur c, plus de 0,01 sous `voisins` seul ET moins de +0,005 de rappel@300 ajouté à l'union.

**5. Voisines choisies par vraisemblance de requête, lissage de Dirichlet (40 min).**
Formule du §4 à la place du cosinus dans `Voisinage._poids` ; μ ∈ {100 ; 1 000 ; 5 000 ; 20 000} ; vote inchangé.
Gain : +5,6 % et +2,5 % de nDCG@10 sur deux jeux, nul sur le jeu musical (https://www.dc.fi.udc.es/~dvalcarce/pubs/valcarce-etal-ecir2016b.pdf) ; chez nous 0 à +0,004.
Arrêt : moins de +0,002 après les quatre μ.

## À ne pas coder
Pitman-Yor et Dirichlet hiérarchiques (§2) ; G² ou khi-deux comme poids (§5) ; Wilson comme score (§6) ; une grille de plus sur κ, `lissage` ou les exposants a, b (§4, §5).

## Non vérifié
- Formule exacte de E_ij chez Amazon : article derrière une barrière, lu par un résumé.
- Les trois décotes du Kneser-Ney modifié (Chen et Goodman) : existence confirmée, formules non relues à la source.
- Aucun de ces gains n'a été mesuré sur des playlists ; toutes les dérivations « avec nos objets » sont à tester sur 500 playlists de V avant un passage complet.
