# Track 2 expliqué : deviner la suite d'une playlist

> Texte écrit le 29 novembre au matin, avant le dernier dépôt. Le dépôt finalement retenu est `1104-final3-h12ct-moys10-xgb.csv` (0,210, à 11 h 05). Au dernier relevé, l'équipe était 3e à égalité. Voir `docs/decisions.md`.

Document de travail pour comprendre et présenter le track 2 au jury (4 minutes de présentation, 2 de questions). État au 29 nov. 2026, 7 h, après la nuit. Chaque chiffre renvoie au fichier qui le donne, entre parenthèses. Les chemins `reports/...` partent de la racine du dépôt. « À confirmer » signale un chiffre que je n'ai pas retrouvé mesuré.

---

## 1. L'idée en une image

Cinq phrases à dire telles quelles :

1. « On nous donne le début d'une playlist Deezer, parfois seulement son titre, et on doit proposer les 50 morceaux qui suivent. »
2. « Quatorze rabatteurs proposent chacun leurs candidats : les playlists qui ressemblent à celle-ci, les morceaux qu'on range souvent ensemble, ce qu'évoque le titre, le reste de l'artiste ou de l'album. »
3. « Un juge appris relit environ 1 300 candidats par playlist avec plus de 160 indices, dont quatre petits modèles qui ont appris l'ordre et les goûts des playlists, et n'en garde que 50, dans l'ordre. Trois juges de fabrication différente votent ensemble. »
4. « On se note sur un examen blanc fabriqué comme le vrai test, et on ne dépose un fichier que s'il gagne sur deux examens différents. »
5. « On est à 0,210 au classement public, premiers à égalité, près de six fois la référence des organisateurs (0,036). La nuit a rapporté +0,004, et on sait chiffrer où sont les points qui restent. »

---

## 2. Le problème

### Les données
- **1 000 000 de playlists d'entraînement** (999 999 gardées, une était vide), 66,9 morceaux en moyenne, 51 en médiane ; 8 306 919 morceaux distincts. La moitié des apparitions dans les playlists tient dans 1 % du catalogue (84 513 morceaux) (`reports/track2/R-radiographie.md`, §1 à §3).
- Pour chaque morceau : titre, artiste, album, un rang de popularité, et un **vecteur collaboratif** fourni par Deezer. Un vecteur, c'est une liste de 128 nombres qui place le morceau sur une carte : deux morceaux écoutés par les mêmes gens sont proches sur cette carte. Il existe aussi un vecteur audio (calculé sur le son), facultatif (`kickoff/track2-attendus.md`).
- **7 000 playlists de test** à compléter. Découverte faite dans la journée : le fichier de test est trié par nombre d'albums distincts de la playlist, donc la place d'une playlist dans le fichier dit déjà si elle est longue et variée (`reports/track2/R-radiographie.md`, §0). On s'en sert comme d'une information légitime (variable `rang_relatif`).

### Les six scénarios
| Scénario | Ce qu'on voit | Playlists du test | Notre score sur l'examen blanc (modèle `g12`, 28 nov. au soir) |
|---|---|---|---|
| Titre seul | le titre, aucun morceau | 702 | 0,1046 |
| Titre + 1 | le titre et le premier morceau | 682 | 0,1735 |
| 5 morceaux | les 5 premiers, sans titre | 710 | 0,1993 |
| 10 morceaux | les 10 premiers, sans titre | 722 | 0,1987 |
| Titre + 10 | le titre et les 10 premiers | **3 500 (la moitié)** | 0,2043 |
| Titre + 25 au hasard | le titre et 25 morceaux tirés n'importe où | 684 | 0,3254 |

Effectifs : `kickoff/track2-attendus.md`, recomptés sur le vrai test (`reports/track2/RC4-revue-critique-reprise.md`). Scores par scénario : `reports/track2/etat/arbitre.md` (modèle `arbitre-g12`, 20 h 44). Le détail par scénario du modèle final n'est pas écrit dans les rapports (à confirmer). Le gain de XGBoost, lui, se retrouve dans les six scénarios (`reports/track2/XGB1-xgboost-carte.md`).

Lecture : moins on voit de morceaux, plus c'est dur. « Titre + 25 au hasard » est le plus facile, parce que les 25 morceaux viennent de toute la playlist.

### Le score, avec un exemple
On rend 50 morceaux classés par playlist. Deux mesures, chacune moyennée sur les 7 000 playlists :

- **Recall@50 (le rappel)** : la part des morceaux cachés qu'on a retrouvés parmi nos 50. Il ne regarde pas l'ordre.
- **NDCG@50** : la même idée, mais un bon morceau placé en haut de la liste vaut plus qu'un bon morceau placé en bas. Un morceau trouvé au rang r rapporte 1 / log2(r + 1) : 1 au rang 1, 0,5 au rang 3, 0,29 au rang 10, 0,18 au rang 50. On divise par ce qu'aurait obtenu une liste parfaite.
- **Score final** = moyenne harmonique des deux moyennes : 2 × NDCG × Recall / (NDCG + Recall). Elle punit le déséquilibre : si l'une des deux vaut 0, le score vaut 0 (`kickoff/track2-attendus.md`).

**Exemple chiffré** (calcul fait pour ce document). Une playlist cache 40 morceaux. Nous en retrouvons 8, aux rangs 1, 3, 4, 10, 20, 30, 45 et 50.
- Recall = 8 / 40 = **0,20**.
- NDCG : nos 8 morceaux rapportent 1 + 0,50 + 0,43 + 0,29 + 0,23 + 0,20 + 0,18 + 0,18 = 3,01. La liste parfaite aurait mis les 40 cachés aux rangs 1 à 40 et obtenu 11,09. NDCG = 3,01 / 11,09 = **0,27**.
- Si toutes les playlists ressemblaient à celle-ci : score = 2 × 0,27 × 0,20 / 0,47 = **0,23**.
- Les mêmes 8 morceaux aux rangs 41 à 48 : même rappel (0,20), NDCG 0,13. Aux rangs 1 à 8 : NDCG 0,36. L'ordre compte donc beaucoup pour la moitié du score.

Notre dépôt retenu (29 nov., 6 h 37) fait NDCG 0,254 et Recall 0,179 au public, soit **0,210** (`docs/decisions.md`, 29 nov. 6h37). En clair : on retrouve en moyenne un peu moins d'un morceau caché sur cinq. La référence des organisateurs fait 0,036 (`kickoff/0-cadrage.md`).

---

## 3. Comment on se note nous-mêmes

### L'examen blanc V et le second examen V2
On ne peut pas noter nos idées sur le vrai test : on n'a pas les réponses, et on n'a droit qu'à un dépôt par heure. On a donc fabriqué nos propres examens à partir des playlists d'entraînement, en cachant leur fin exactement comme le test cache la sienne.

- **V** (14 000 playlists, deux fois les proportions du test) : l'examen blanc. On y règle tout (`track2/src/banc/masquage.py`, `TAILLES_DECOUPE`). Depuis la nuit, on règle sur les playlists paires de V et on juge sur les impaires.
- **V2** (7 000 playlists) : un second examen, gardé pour le contrôle final. Il sert à vérifier qu'on ne s'est pas réglé « par cœur » sur V (`reports/track2/R-socle-mode-d-emploi.md`, « Règles pour ne pas fuir »).
- **B** (60 000 playlists) : les playlists sur lesquelles le juge apprend.
- **A** : le reste de l'entraînement (735 561 playlists d'au moins 20 morceaux). Les petits modèles de la nuit (encodeur séquentiel, trieur contrastif) apprennent là, jamais sur B, V ou V2 (`reports/track2/GPU3-sequentiel-4-centres.md` ; `reports/track2/EMB1-labo-embeddings-nuit.md`).
- Règle de fabrication : au moins 20 morceaux par playlist (35 pour « 25 au hasard »). Elle a été vérifiée contre la forme du vrai test (`reports/track2/etat/socle.md`, « règle de la découpe v1 maintenue »).
- Les playlists de B, V et V2 sont retirées de ce que les rabatteurs ont le droit de lire (la « vue »), sauf leurs morceaux visibles. Sinon on noterait un élève qui a vu le corrigé.
- Chaque gain est donné avec un **intervalle à 95 %** : on rejoue la comparaison sur des tirages de playlists et on garde la fourchette où tombe le vrai gain 95 fois sur 100. On le confirme aussi sur les deux moitiés de V (playlists paires et impaires) (`reports/track2/R-socle-mode-d-emploi.md`, « Noter, comparer »).

### Est-ce que l'examen blanc prédit le vrai classement ?
Oui. Hors du dépôt de 16 h 53, faussé par une fuite, le public est toujours au-dessus du local, de +0,002 à +0,006 :

| Dépôt | Note locale | Public |
|---|---|---|
| 28 nov., 14 h 52, `voisins` seul | 0,1702 (V) | 0,176 |
| 15 h 53, juge à 2 rabatteurs | 0,1821 (V) | 0,188 |
| 16 h 53, juge à 8 rabatteurs | 0,2017 (V, gonflé par une fuite) | 0,199 |
| 19 h 45, `d12` | 0,2009 (V) | 0,204 |
| 21 h 53, `final+f12` | 0,2026 (V2) | 0,206 |
| 29 nov., 6 h 37, `0613-final-h12ct-xgb12t-b240c` | 0,2082 (V2) | **0,210** |

Sources : `reports/track2/M-melange-et-arbitre.md` (tableau des écarts), `reports/track2/RC4-revue-critique-reprise.md`, `reports/track2/etat/arbitre.md`, `docs/decisions.md`. Le public est arrondi au millième : l'écart du dernier dépôt (+0,002) se lit à ± 0,0005 près.

### La chasse aux fuites
Une **fuite**, c'est un indice sur la réponse qui se glisse dans l'examen blanc et qui n'existera pas dans le vrai test. Le juge l'apprend, la note locale monte, le classement ne suit pas. On en a trouvé et corrigé plusieurs :
- **Morceaux « jamais vus »** : les rabatteurs `album` et `artiste` proposaient des morceaux absents de la vue. En validation, un tel morceau n'existe que parce qu'il est caché dans la playlist : 41 % de ces propositions étaient des bonnes réponses. Part fictive du score : 0,0054 sur V. C'est ce qui expliquait l'écart de 16 h 53 (0,2017 en local, 0,199 au public) (`reports/track2/etat/arbitre.md`, alerte 17 h 12).
- **Récence calculée deux fois** : une colonne pour la validation, une autre pour le test, presque identiques mais reconnaissables. On l'a vue grâce à la **validation adverse** : on entraîne un classifieur à distinguer une ligne de V d'une ligne du test. S'il y arrive, nos variables ne se ressemblent pas d'un jeu à l'autre. Il y arrivait à 0,766 (0,5 = impossible à distinguer) ; après correction, 0,555, puis 0,540 (`reports/track2/etat/arbitre.md`).
- **Une époque par défaut fausse** (1978) pour 425 181 morceaux, et une fuite par les ex æquo, évaluée à environ 0,0003 (`reports/track2/RC4-revue-critique-reprise.md`, point 3 ; `reports/track2/RC2-critique-severe.md`, §1).
- **Audit de nuit** (`reports/track2/AUD1-audit-de-nuit.md`, 0 h 15 à 1 h) : les chiffres de minuit sont justes au cinquième chiffre. Les ex æquo de `l_rang_rrf` sont départagés par la popularité dans le train complet, mais les redistribuer au hasard ne change rien (+0,00000), car ils sont tous en queue de liste. Les variables de titre font monter la validation adverse du modèle entier à 0,717, parce que le test compte ses titres sur le train complet, 3,4 % plus grand que la vue de validation ; recaler ces comptes ne change le score que de +0,00002. Chaque colonne ajoutée la nuit a été contrôlée à part : 0,501 à 0,505 pour l'encodeur séquentiel, 0,504 pour les deux signaux de vecteurs (`GPU3`, `EMB1`).
- Une relecture indépendante du masquage sur sept points n'a trouvé aucun écart de plus de 0,001 (`reports/track2/RC2-critique-severe.md`).

### Pourquoi on ne court pas après le classement public
- Le score public ne porte que sur une partie du test ; le classement final se calcule sur le reste (`kickoff/track2-attendus.md`). Nos rapports supposent que cette partie fait 30 % du test (à confirmer auprès des organisateurs).
- Sur une telle partie, le score d'un même modèle bouge de ± 0,0041 selon le tirage, et l'écart entre deux modèles de ± 0,0015 (`reports/track2/RN1-regard-neuf-fabrication-du-test.md` ; `reports/track2/M-melange-et-arbitre.md`). À 6 h 40, nous et Deezcovery à 0,210, « 12 » et theodoraTEAM à 0,209 (`docs/decisions.md`, 6h37) : les quatre premiers sont à égalité dans le bruit.
- C'est nous qui choisissons la soumission retenue (étoile « Retenue » sur le site). Depuis 6 h 37, c'est `0613-final-h12ct-xgb12t-b240c.csv`, choisie d'après V et V2, pas d'après le public (`docs/decisions.md`, 29 nov. 0h20 et 6h37).
- Règle de la nuit : un nouveau dépôt seulement s'il bat celui de 21 h 53 d'au moins 0,001 sur V et sur V2, et passe le contrôle `depot_final` (`docs/decisions.md`, 29 nov. 0h30). À minuit, `h12` + `f12` ne la passait pas (+0,00076 sur V2) ; à 6 h 13, le mélange final la passe largement (+0,0056 sur V2) (`AUD1` ; `docs/decisions.md`, 6h15).
- V2 a été regardé souvent : au moins 19 fois avant 1 h. L'audit a mesuré ce que coûte ce choix répété : un optimisme de +0,00004 seulement. Sous 0,0005 d'écart, V2 ne départage plus rien ; au-dessus, il garde sa valeur (`AUD1`, point 5).

---

## 4. La chaîne, étape par étape

```
début de playlist ──► 14 rabatteurs (300 candidats chacun) ──► union : ~1 300 candidats
                  ──► 4 petits modèles appris donnent un avis sur chaque candidat
                      (ordre de la playlist, goûts ALS et EASE, deux lectures des vecteurs)
                  ──► juge appris (LightGBM, 255 feuilles, 1 610 arbres, plus de 160 variables)
                  ──► mélange avec un juge XGBoost et le juge du Mac d'Ethan
                  ──► 50 morceaux classés ──► fichier CSV
```

### (a) Les rabatteurs (« sources de candidats »)
Chaque source propose ses 300 meilleurs candidats par playlist. « Score seule » = la note officielle sur V si on ne gardait que cette source. « Apport » = ce qu'on perd en la retirant, mesuré de deux façons selon les rapports : en points de rappel de l'union à 300 candidats, ou en score final du juge.

| Source | Ce qu'elle cherche | Score seule (V) | Apport mesuré |
|---|---|---|---|
| `voisins` (playlists jumelles) | les playlists qui partagent nos morceaux (un morceau rare en commun compte plus qu'un tube) votent pour leurs autres morceaux | 0,1702 | +1,8 point de rappel ; déposée seule : 0,176 public |
| `cooc` (morceaux souvent réunis) | pour chaque morceau visible, ceux qui figurent souvent dans les mêmes playlists | 0,1515 | +0,4 point |
| `suites` (paires ordonnées) | ce que les gens mettent juste après nos derniers morceaux | 0,1228 | +0,7 point |
| `jumeaux` (même début) | les playlists qui commencent par les mêmes morceaux dans le même ordre, et leur suite | 0,0623 | +0,5 point |
| `artiste` | les autres morceaux des artistes déjà présents | 0,0872 | +1,5 point |
| `album` | les autres morceaux des albums déjà présents | 0,1241 | +1,4 point |
| `titre` | les morceaux typiques des playlists qui portent le même titre, ou un titre voisin | 0,08 à 0,10 sur les scénarios titrés | +1,9 point, le plus gros apport en rappel |
| `titre_passe2` | on fait comme si les meilleurs morceaux du titre étaient déjà dans la playlist, puis on relance `voisins` et `cooc` | à confirmer | +0,0003 au juge ; +0,0025 en « titre seul » |
| `deuxtours` (modèle à deux tours) | un réseau de neurones appris sur nos playlists : une « tour » résume la playlist, l'autre le morceau, on propose les morceaux dont le résumé colle | 0,1370 (0,1306 pour `deuxtours_b2`) | **+0,0034** à son entrée, **+0,0018** au retrait : la meilleure source |
| `artiste_vote` | les meilleurs morceaux des artistes les plus cités par les playlists voisines | à confirmer | +0,0003 au juge (dans le bruit) |
| `vecteurs_propages` | les morceaux proches du « centre » de la playlist sur la carte des vecteurs Deezer | 0,0814 | +0,0001 au juge |
| `voisins_oeuvre` | comme `voisins`, mais en regroupant les versions d'une même chanson | environ 0,10 (à confirmer) | +0,0001 au juge |
| `hf_copie`, `hf_cooc` | playlists Deezer publiques extérieures (voir §6) | 0,0639 et 0,0622 | ensemble +0,87 point de rappel |

Sources : scores seuls de `voisins`, `cooc`, `suites`, `jumeaux`, `album`, `artiste` dans `reports/track2/etat/candidats.md` (17 h 19 et 18 h 24) ; apports en rappel au même endroit (« gains marginaux honnêtes ») ; `titre` dans `reports/track2/T-etiquettes.md`, §4 ; `deuxtours` dans le ticket GitHub #21 (ÉTAT 10), `reports/track2/etat/arbitre.md` (« gain par source ») et le journal des essais (20 h 24, score seul) ; `vecteurs_propages` dans le ticket #21 (ORDRE 7) ; `hf_*` dans `reports/track2/E2-playlists-deezer-hugging-face.md`, §1 ; `voisins_oeuvre` et `artiste_vote` : constantes `POIDS` de `track2/src/banc/arbitre/i12.py` (valeurs reprises des sessions, non remesurées ici).

Ce que dit l'ensemble :
- En moyenne par playlist, l'union des 14 sources contient **47,4 % des morceaux cachés**. Parmi les cachés absents, 94 % n'ont ni leur artiste ni leur album dans la playlist visible : rien ne les annonce (`reports/track2/etat/candidats.md`, « où se perdent les points », points a et c ; `GPU3`).
- Aucune source ajoutée la nuit n'a passé la porte de +1 point hors union : sources externes de +0,08 à +0,57 point, toutes ensemble +0,98 (`reports/track2/EXT1-ressources-externes-nuit.md`) ; encodeur séquentiel comme source +0,45 point (`GPU3`). La nuit a donc travaillé sur le juge.

### (b) Les petits modèles appris, branchés comme avis sur chaque candidat
La nuit, on a arrêté d'ajouter des rabatteurs. On a ajouté à chaque couple (playlist, candidat) les scores de quatre modèles appris, « greffés » comme colonnes de la table du juge (`track2/src/banc/arbitre/greffe.py`, qui vérifie la couverture et la validation adverse de chaque colonne).

| Avis greffé | Ce que c'est | Ce qu'il sépare (AUC interne, rangs 1 à 50) | Source |
|---|---|---|---|
| `seq4`, encodeur séquentiel à 4 centres d'intérêt | un réseau de type SASRec (il lit les morceaux visibles dans l'ordre, comme les mots d'une phrase) qui résume la playlist en 4 goûts et note chaque candidat. Appris sur A en entier : 8 616 pas, 16 minutes sur la carte graphique | **0,587** (porte 0,55 ; le modèle à deux tours fait 0,552) | `GPU3`, réouverture |
| `als_*` | factorisation ALS : chaque playlist et chaque morceau reçoit un petit vecteur de goût appris sur nos playlists (Mac de Titouan) | 0,538 | `GPU3` (repère `als_dot`) ; `M-melange-et-arbitre.md`, §10 |
| `ease_score` | EASE : une grande table morceau × morceau apprise d'un coup, qui sait qu'un morceau déjà « expliqué » par un autre ne compte pas deux fois (Mac de Titouan) | à confirmer | `M-melange-et-arbitre.md`, §10 ; `X10-modeles-recents.md` |
| `ctr_c2`, trieur contrastif | un petit réseau appris à reconnaître la vraie suite parmi 200 faux candidats crédibles, au lieu de morceaux pris au hasard | 0,562 | `EMB1` |
| `knn_emb_*`, voisines par les vecteurs | les 30 playlists dont la moyenne des vecteurs Deezer ressemble le plus à celle des visibles, même sans morceau commun | 0,552 | `EMB1` |

L'AUC interne, c'est la chance qu'un caché ait une note plus haute qu'un non-caché de la même playlist et de la même tranche de rang ; 0,50 = rien de neuf. À rang presque égal (tranches de 5 rangs), `ctr_c2` et `knn_emb` ne font que 0,51 (`EMB1`) : leur gain réel ne se lit que dans le juge (ci-dessous).

### (c) Le juge appris (le « reclasseur »)
**Ce que c'est.** Un modèle LightGBM : des centaines de petits arbres de décision (des suites de questions « cette valeur est-elle au-dessus de tel seuil ? ») ajoutés un à un, chacun corrigeant les erreurs des précédents. On l'entraîne avec l'objectif `lambdarank` : il compare les candidats deux à deux dans une même playlist et apprend à mettre les bons devant, en pesant chaque paire par ce qu'elle change au NDCG. Réglages du modèle final : 255 feuilles par arbre, au moins 300 lignes par feuille, taux d'apprentissage 0,05, 1 400 arbres choisis sur V, puis 1 610 (1 400 × 1,15) pour la version réapprise sur B + V (`reports/track2/etat/arbitre.md`, 4 h 00 et 6 h 12).

**Ce qu'il apprend.** Sur les 60 000 playlists de B, en gardant tous les morceaux cachés et 10 % des autres candidats (les « négatifs »), pour tenir en mémoire. Le modèle déposé a appris sur B + V (`reports/track2/etat/arbitre.md`).

**Ce qu'il regarde** : 153 variables par couple (playlist, candidat) pour `h12`, plus les avis greffés de (b) ; la version XGBoost du même jeu en compte 166 (`XGB1`). Les familles (`track2/src/banc/arbitre/variables.py` et les modules voisins) :
- **sources** : pour chaque rabatteur, son rang, son score relatif, s'il propose ou non le candidat ; le nombre de rabatteurs d'accord ; `rrf`, la somme des rangs réciproques (1/rang) ;
- **playlist** : scénario, nombre de morceaux visibles, présence du titre, place dans le fichier ;
- **morceau** : fréquence dans les playlists, popularité, écart de popularité avec les visibles ;
- **artiste et album** : part des visibles du même artiste ou du même album, le dernier visible est-il du même artiste ;
- **vecteurs** : ressemblance (cosinus) entre le candidat et les morceaux visibles, collaboratif et audio ;
- **œuvres** : une autre version de la même chanson est-elle déjà visible ;
- **paires** (`co_*`) : combien de playlists contiennent à la fois le candidat et chaque visible, et dans quel ordre ;
- **signaux** (`g_*`) : récence, époque estimée, votes d'artistes, type de playlist, artiste nommé par le titre ;
- **contexte de liste** (`l_*`) : le candidat face aux autres candidats de sa playlist. Mesuré : +0,0006 (`reports/track2/etat/arbitre.md`, 20 h 02) ;
- **second passage** (`k2_*`) : on compare le candidat aux 10 candidats que le premier tri préfère, au lieu des seuls visibles. Mesuré : +0,0009 (même fichier, 20 h 44) ;
- **pile** (`h_*`) : petits signaux d'albums, d'époque et de vecteurs empilés. `h12`, qui les ajoute avec `hf_copie` et `hf_cooc`, fait +0,0007 sur `g12b` (`reports/track2/M-melange-et-arbitre.md`, §10) ;
- **greffes** (`x_*`) : les avis de (b).

**La nuit sur V, étape par étape** (chaque écart est mesuré contre l'étape d'avant, sur les mêmes tables ; `reports/track2/M-melange-et-arbitre.md`, §10 ; `reports/track2/etat/arbitre.md`) :

| Étape | V | Écart [95 %] | Moitiés paires / impaires |
|---|---|---|---|
| `h12` : 14 sources, 153 variables, 127 feuilles, 300 arbres | 0,2032 | +0,0007 [+0,0003 ; +0,0011] sur `g12b` | +0,0009 / +0,0005 |
| `h12c` : capacité (255 feuilles, au moins 300 lignes par feuille, taux 0,05, 800 arbres) | 0,2051 | **+0,0019** [+0,0015 ; +0,0022] | +0,0018 / +0,0019 |
| `h12cs` : + `seq4`, 1 000 arbres | 0,2065 | **+0,0014** [+0,0009 ; +0,0018] | +0,0013 / +0,0014 |
| `h12ct` : + `als`, `ease`, `ctr_c2`, `knn_emb`, 1 400 arbres | **0,2076** | **+0,0012** [+0,0008 ; +0,0016] | +0,0014 / +0,0010 |
| `h12ct-final` : réappris sur B + V, 1 610 arbres | V2 0,2076 | +0,0050 [+0,0042 ; +0,0058] sur le dépôt de 21 h 53 (V2) | +0,0007 / +0,0005 |

Gain total du juge : `h12ct` fait 0,2076 sur V, contre 0,1702 pour `voisins` seul, soit +0,0374 (calcul fait pour ce document à partir des deux chiffres).

**Pourquoi c'est le goulot.** Mesuré sur `g12` le soir : si le juge rangeait parfaitement les candidats qu'il reçoit, on ferait **0,541** sur V ; il ne garde dans ses 50 que 30,2 % des cachés présents dans l'union (`reports/track2/etat/candidats.md`, « où se perdent les points », point b). Ce 0,541 suppose de connaître la réponse : c'est un plafond, pas une cible. Refait la nuit sur `h12`, en points de Recall : 17,2 trouvés dans nos 50, 14,1 dans les rangs 51 à 200 du juge, 16,0 dans l'union au-delà, 7,3 introuvables (aucune playlist de la vue ne les contient), 45,4 hors de toute source (`reports/track2/BLO1-pourquoi-des-blocages.md`, §1). Trois mesures expliquent pourquoi le tri bloque :
- Les bons morceaux classés juste après le 50e rang ressemblent trait pour trait aux mauvais morceaux classés juste avant : même nombre de sources (3,9 contre 4,1), même ressemblance aux visibles (0,89 contre 0,89) (`reports/track2/Y2-autopsie-du-tri.md`, §2).
- Il n'y a pas de marche au rang 50 : 11,8 % de bonnes réponses aux rangs 41 à 50, 10,2 % aux rangs 51 à 60 (même fichier, §1).
- 69 nouvelles questions posées à chaque couple (textes, paroles, son, API Deezer, titres, micro-genres, playlists extérieures) : aucune ne sépare mieux qu'à 52 % à rang égal (`reports/track2/F1-usine-a-signaux.md`).

Ce que la nuit ajoute : une information qui manque peut encore entrer, à condition de venir d'un modèle **appris** sur nos playlists (`seq4`, `ctr_c2`) et pas d'un calcul de plus sur les mêmes comptes. Le produit scalaire du modèle à deux tours, greffé tel quel, a fait −0,0002 (`M-melange-et-arbitre.md`, §10).

### (d) Le mélange de juges
On entraîne plusieurs juges, puis on moyenne leurs notes. Avant de moyenner, on **centre-réduit** les notes dans chaque playlist : on retire la moyenne et on divise par l'écart-type, pour que chaque juge parle sur la même échelle.

- **Fichier déposé `0613-final-h12ct-xgb12t-b240c.csv`** : `h12ct-final` (poids 1), `xgb12t` (poids 0,5) et `b240c` (poids 0,5). **0,2082 sur V2**, contre 0,2076 pour `h12ct-final` seul ; déposé à 6 h 37 : **0,210 au public** (`reports/track2/etat/arbitre.md`, 6 h 12 ; `docs/decisions.md`, 6h15 et 6h37).
- **`xgb12t`, le juge XGBoost** : une autre bibliothèque d'arbres, dont les arbres poussent étage par étage (profondeur 6) au lieu de feuille par feuille, avec une perte qui compare des paires tirées au hasard dans toute la liste. Il tourne sur la carte graphique et lit sa table morceau par morceau, ce qui garde la mémoire vive sous 1,5 Go (la chaîne `h12` avait déjà échoué à 7,6 Go de pic : `X13`, n° 3). Seul, sur les variables de `h12`, il fait 0,2039 contre 0,2032 pour `h12` ; ses 50 propositions ne recouvrent celles de `h12` qu'à 43 sur 50 ; dans le mélange de référence, il rapporte **+0,0008** [+0,0005 ; +0,0012] sur V impair. Avec les colonnes de la nuit (`xgb12t`), il fait 0,2065 seul (`reports/track2/XGB1-xgboost-carte.md`).
- **`b240c`, le juge du Mac d'Ethan** : un LightGBM appris sur 240 000 playlists (quatre plis B2, sans aucune playlist de V ni de V2 ; `AUD1`, point 4). Son apport propre dans le mélange final n'est pas isolé (à confirmer).
- Avant, la soirée : `g12` + `f12` faisait 0,2023 sur V2 ; `2128-arbitre-final+f12.csv` (`g12` réappris sur B + V, moyenné avec `f12`) faisait 0,2026 sur V2 et 0,206 au public (dépôt de 21 h 53).
- Pourquoi ça marche : deux juges qui ne diffèrent que par les négatifs tirés font chacun environ 0,2008 ; leur moyenne fait 0,2019, soit +0,0010 (`reports/track2/ML1-audit-methode.md`, changement 3). Changer seulement la graine aléatoire ne donne presque rien (écart-type 0,00007) : la diversité vient des données, ou d'une autre famille de juge.
- Ce qui ne marche pas dans le mélange : des poids réglés scénario par scénario apprennent du bruit (−0,00015 contre des poids communs, `AUD1`, point 4) ; un second XGBoost (`xgb12n`) n'ajoute rien, il ressemble trop au premier (`XGB1`).

### (e) Les machines et la répartition du travail
- **Le PC d'Adem** (Windows, carte graphique RTX 5060, 15,7 Go de mémoire dont 1 à 4 Go libres en pratique) : plusieurs sessions Claude Code en parallèle, chacune avec son rôle. La nuit : « Arbitre » (le juge), « Nouvelles bases » (le mélange et le choix du dépôt), `gpu3b` (encodeur séquentiel), labo des vecteurs, XGBoost, ressources externes, blocages, plus les agents de recherche qui écrivent les rapports X9 à X13. Les sessions se partagent la carte et la mémoire par des verrous. C'est la seule machine qui dépose, par Claude in Chrome (`docs/decisions.md`, 15h40 et 6h37 ; `XGB1`, « Pièges »).
- **Le Mac de Titouan** (24 Go, ticket #20) : œuvres, votes d'artistes, ALS et EASE.
- **Le Mac d'Ethan** (24 Go, ticket #21) : vecteurs Deezer propagés, modèle à deux tours, juges appris sur 240 000 playlists (`b240c`).
- **Le Mac mini d'Ethan** (ticket #29, ajouté vers 0 h 30) : juges appris sur 240 000 playlists.
- **Comment ils se parlent** : sur chaque Mac, un agent lit son ticket GitHub toutes les 5 minutes. La session principale y écrit des commentaires `ORDRE`, l'agent répond par `ÉTAT` avec la sortie de commande qui prouve ce qu'il dit. Les fichiers de candidats et de scores voyagent par une publication privée du dépôt, jamais par git. Avant tout calcul, chaque machine vérifie que sa découpe a la même empreinte que celle du PC (`docs/decisions.md`, 15h40 ; ticket #21).

---

## 5. Ce qui a marché, ce qui n'a pas marché, et pourquoi

Le « gain » est mesuré sur V sauf mention. Un « point hors union » = un morceau caché sur cent que la piste trouve et qu'aucune source actuelle ne trouve. « Porte » = le seuil fixé avant la mesure pour décider d'adopter.

### Ce qui a marché
| Quand | Piste | Gain mesuré | Pourquoi | Source |
|---|---|---|---|---|
| nuit | Capacité du juge (255 feuilles, petit pas, plus d'arbres) | **+0,0019** [+0,0015 ; +0,0022] | à 60 000 playlists, le juge de 127 feuilles et 300 arbres était trop petit ; au-delà de 255 feuilles, plus rien (511 : 0,2048) | `etat/arbitre.md` ; `M-melange-et-arbitre.md`, §10 |
| nuit | Encodeur séquentiel `seq4` appris jusqu'au bout, comme variable | **+0,0014** [+0,0009 ; +0,0018] | il lit l'ordre des visibles et plusieurs goûts par playlist ; appris sur 8 616 pas au lieu de 97, son AUC passe de 0,534 à 0,587 | `GPU3` ; `X10-modeles-recents.md` |
| nuit | ALS, EASE, trieur contrastif et voisines par vecteurs, comme variables | **+0,0012** [+0,0008 ; +0,0016] (les quatre ensemble) | des avis appris sur nos playlists, peu corrélés entre eux (corrélation de rang 0,30 à 0,39) | `etat/arbitre.md` ; `EMB1` |
| nuit | Juge XGBoost sur la carte graphique, dans le mélange | **+0,0008** [+0,0005 ; +0,0012] sur V impair | une autre famille d'arbres se trompe ailleurs (43 propositions sur 50 en commun) | `XGB1` |
| nuit | Réapprendre le juge final sur B + V | +0,0006 [+0,0001 ; +0,0011] sur V2 | 14 000 playlists d'exemples en plus | `etat/arbitre.md`, 6 h 12 |
| nuit | Mélange final (h12ct-final + xgb12t + b240c) | 0,2076 → 0,2082 sur V2 ; 0,206 → 0,210 au public | les trois juges ne sont pas fabriqués pareil | `etat/arbitre.md` ; `docs/decisions.md` |
| journée | Juge appris au-dessus des rabatteurs | +0,0319 sur `voisins` seul (`g12`) | il combine des indices que chaque source voit séparément | `etat/arbitre.md` |
| journée | Modèle à deux tours (`deuxtours`) comme source | +0,0034 à l'entrée ; +0,0018 au retrait | seul modèle appris qui voit des morceaux que les comptages ratent | ticket #21 ; `etat/arbitre.md` |
| journée | Plus de playlists pour le juge (15 000 → 30 000) | +0,0011 | plus d'exemples ; le doublement suivant n'a rendu que +0,0004 | `etat/arbitre.md` ; `ML1-audit-methode.md` |
| journée | Moyenne de juges LightGBM | +0,0010 sur V2 | des juges appris sur des données différentes se trompent différemment | `etat/arbitre.md` ; `ML1-audit-methode.md` |
| journée | Second passage (`k2_*`) | +0,0009 | le candidat comparé aux meilleurs candidats, et plus seulement aux visibles (« 2 sauts » du 1er d'OTTO) | `etat/arbitre.md` ; `RC1-blocage-du-tri.md` |
| journée | Pile `h12` (+ playlists Hugging Face) | +0,0007 | quinze petits signaux qui s'additionnent dans les arbres | `M-melange-et-arbitre.md`, §10 |
| journée | Contexte de liste (`l_*`) | +0,0006 | le juge voit le candidat parmi les autres candidats | `etat/arbitre.md` |
| journée | Second passage du titre (`titre_passe2`) | +0,0025 en « titre seul » | quand on n'a que le titre, on relance les voisins à partir de ses meilleurs morceaux | `etat/arbitre.md` |
| journée | Correction des fuites | −0,0054 sur V, mais le public repasse au-dessus du local (+0,003) | on mesure enfin ce que voit le test | `etat/arbitre.md` ; `docs/decisions.md` |

### Ce qui n'a pas marché
| Quand | Piste | Gain mesuré | Pourquoi | Source |
|---|---|---|---|---|
| nuit | `h12` + `f12` déposé à minuit | +0,00076 sur V2, sous la règle de +0,001 | trop petit pour valoir un dépôt ; non déposé | `AUD1` |
| nuit | `i12` (rapport au 50e score de chaque source, profondeur de `voisins_1000`, `rrf` pondéré) | +0,0000 [−0,0003 ; +0,0003] | ces variables redisent le rang sous un autre nom | `AUD1`, point 2 |
| nuit | Produit scalaire du modèle à deux tours, greffé comme variable | −0,0002 [−0,0005 ; +0,0001] | à rang égal il ne sépare plus rien (0,501) : tout son signal ressemble au rang | `M-melange-et-arbitre.md`, §10 ; `EMB1` |
| nuit | Huit autres lectures des vecteurs (dérive de la playlist, sous-espace des visibles, position habituelle, style du titre, désaccord audio et collaboratif, item2vec…) | AUC 0,493 à 0,543, porte 0,55 | la géométrie brute des vecteurs est déjà prise par le rang | `EMB1` |
| nuit | Sources externes : vecteurs Spotify Embeat, 232 000 playlists Spotify (Zenodo), playlists éditoriales Deezer, playlists YouTube Music, ListenBrainz | +0,57, +0,23, +0,13, +0,13, +0,08 point ; toutes ensemble +0,98 ; porte +1 | nos 999 999 playlists Deezer disent déjà « qui va avec qui », en plus grand et sur le bon public | `EXT1` |
| nuit | Compléter la fin de liste avec des artistes neufs (vote d'artistes, `voisins` jusqu'à 1 000) | +0,0000 ; forcé sur 2 places −0,0033 | un morceau neuf rapporte 6 à 8 fois moins que celui qu'il chasse | `BLO1`, prototype 1 |
| nuit | Tri glouton contre l'empilement d'un même artiste ou album | −0,0005 sur `h12` ; +0,0002 [−0,0001 ; +0,0004] sur `h12ct` | à rang égal, le 2e morceau d'un artiste est aussi souvent juste que le 1er : le juge règle déjà la diversité | `BLO1`, prototype 2 ; `M-melange-et-arbitre.md`, §10 |
| nuit | Juge à 511 feuilles | 0,2048, autant que 255 | la capacité sature | `etat/arbitre.md` |
| nuit | Second XGBoost (`rank:ndcg`) dans le mélange | +0,0000 | trop proche du premier XGBoost | `XGB1` |
| nuit | Poids du mélange réglés par scénario | −0,00015 contre des poids communs | 36 poids pour environ 700 playlists par scénario : du bruit | `AUD1`, point 4 |
| journée | Factorisation ALS / iALS comme source | +0,35 et +0,59 point hors union ; porte +2 | les morceaux que les comptages ratent, un vecteur de goût les rate aussi. Comme variable, elle paie (ci-dessus) | `RC4-revue-critique-reprise.md`, point 5 |
| journée | Juge par liste (Transformer : chaque candidat regarde les autres) | +0,0001 [−0,0000 ; +0,0002] | le défaut visé (trop de titres d'un même artiste) n'existe pas | `GPU1-trieur-par-liste.md` |
| journée | Lecteurs LLM (agents Claude qui lisent la playlist comme un humain et parient sur des artistes) | +0,0000 ; tout poids donné aux lecteurs fait baisser le score | un humain parie sur les artistes typiques du genre ; nos votes d'artistes voient les goûts réels des playlists voisines | `etat/titres.md`, 19 h 20 |
| journée | Connaissances d'un LLM sur les artistes (année, genre, pays) | +0,0002 [−0,0020 ; +0,0024] | les playlists voisines portent déjà l'époque, le genre et le pays | `K0-connaissances-du-modele.md` |
| journée | Agents LLM pour ranger les titres | +0,0006 [0,0000 ; +0,0013], porte +0,010 | 96 % des titres du test ont déjà un jumeau exact dans l'entraînement : compter suffit | `etat/titres.md` ; `T-etiquettes.md`, §1 |
| journée | Juge d'Ethan appris sur 240 000 playlists (`b240`, première version), en moyenne avec les juges de la soirée | −0,0008, puis +0,0000 | il ressemblait trop aux juges déjà moyennés ; la version `b240c` entre dans le mélange final | `etat/arbitre.md` |
| journée | Un juge par type de playlist, ou par moitié de fichier | perd par type ; −0,0014 par moitié | chaque juge perd des exemples d'apprentissage | `ML1-audit-methode.md`, Q6 |
| journée | Négatifs « difficiles » (garder tous les candidats du haut de liste) | −0,0715 | le juge apprend « loin dans la liste = bon » | `ML1-audit-methode.md`, Q3 |
| journée | 69 signaux nouveaux par couple | +0,0004 pour les 27 meilleurs | aucun au-dessus de 52 % à rang égal | `F1-usine-a-signaux.md` |
| journée | Genres Spotify et classements SNEP par couple | AUC 0,502 et 0,500 | le juge sait déjà ce qu'ils disent | `etat/socle.md`, 22 h 40 |
| journée | Recommandeur de Deezer par l'API publique (radio d'artiste) | +0,77 point hors union, porte +3 | il voit surtout ce que nos voisins voient déjà | `RX1-recommandeur-deezer-api.md` |
| journée | Cooccurrence sans élagage, tubes de l'époque, playlists « sœurs », artistes votés, cohorte de marché | +0,16 / +0,23 / +0,14 / +0,64 / +0,72 point | des sources de plus qui retrouvent les mêmes morceaux | `etat/candidats.md` |
| journée | Une seule version par chanson | −0,0014 | on perd la bonne version quand on se trompe | `etat/arbitre.md` |
| journée | Méthode d'ordre propre à « titre + 10 » ; méthode propre aux playlists françaises | +0,0002 ; +0,62 point au-delà de la profondeur | signal d'ordre faible et local ; le gain français venait de la profondeur | `W3-titre-plus-10.md` ; `W1-france.md` |

**Le motif commun.** Une analyse de nuit des playlists ratées trouve surtout une panne : la suite change de scène, vers des artistes, une époque ou une langue que les visibles n'annoncent presque pas. Pour 73 % des playlists « mauvaise époque », les visibles sont déjà à plus de 8 ans des cachés ; connaître l'époque ou le marché exacts des cachés et réordonner nos 200 premiers ferait même perdre des points, parce que les bons morceaux ne sont pas dans la liste (`BLO1`, §2). Ce qui relierait ces morceaux au début (l'auteur de la playlist, la date de chaque ajout) n'est pas dans les données. Côté tri, les seuls gains nets de la nuit sont venus d'une information de nature nouvelle, apprise sur nos playlists (`seq4`, ALS, EASE, trieur contrastif), d'un juge plus grand, et d'un juge d'une autre famille. Les comptages et règles de plus, eux, rendent entre +0,0000 et +0,0002.

---

## 6. Les données externes

| Données | Ce qu'on en fait | Ce que ça rapporte |
|---|---|---|
| **Playlists Deezer publiques de Hugging Face** (`LeData/media-metadata-deezer-playlists`, licence CC0, 16 439 playlists dont environ 1 600 d'éditeurs Deezer, collectées depuis les pages publiques, mises en ligne le 27 juin 2026) | deux sources du modèle final : `hf_copie` (playlists qui contiennent nos morceaux visibles, et ce qui suit) et `hf_cooc` (morceaux souvent réunis dans ces playlists) | +0,87 point de rappel hors union (`reports/track2/E2-playlists-deezer-hugging-face.md`) |
| **API publique de Deezer** (artistes, albums, genres, classements, playlists éditoriales ; jamais de playlist d'utilisateur ni de playlist du test) | année réelle, genre, fans de l'artiste comme variables ; essai du recommandeur | signal faible, AUC 0,51 à 0,53 ; recommandeur écarté (`reports/track2/D1-api-deezer.md` ; `reports/track2/RX1-recommandeur-deezer-api.md` ; `docs/decisions.md`, 17h15) |
| **Genres Spotify (Kaggle, 600 000 morceaux) et classements SNEP** | profil de genre de l'artiste, présence au Top de l'année | AUC 0,502 et 0,500, fermé (`reports/track2/etat/socle.md`) |
| **Mesurés la nuit, aucun branché** : vecteurs Spotify Embeat Track2Vec (Hugging Face, fiche MIT), 231 844 playlists Spotify de Zenodo (CC BY 4.0), 3 683 playlists YouTube Music (Hugging Face, CC0), playlists éditoriales Deezer de l'API, ListenBrainz (CC0), noms de morceaux Spotify `GildasLeDrogoff/spotify-huge-track-analysis-dataset` (CC BY-NC 4.0, lu seulement pour rattacher les vecteurs Embeat) | sources de candidats ou variable « cosinus au centre des visibles » | toutes sous la porte : Embeat 0,548 contre 0,55 comme variable, +0,57 point comme source ; les quatre sources ensemble +0,98 point contre +1 (`reports/track2/EXT1-ressources-externes-nuit.md`) |
| Treize jeux téléchargés et mesurés dans la journée (MusicBrainz, Spotify Charts, etc.) | recouvrement avec nos morceaux | la plupart non branchés (`reports/track2/E1-donnees-externes.md`) |

**Le contrôle fait avant d'utiliser Hugging Face.** 472 playlists du test sur 7 000 ont une playlist du jeu qui contient tous leurs morceaux visibles. Le taux est le même sur V, tiré de notre propre entraînement (6,6 % contre 6,5 % à 5 visibles). Le jeu ne contient donc pas une copie du test : ce sont des playlists publiques que certaines playlists du défi recopient, dans l'entraînement comme dans le test (`reports/track2/E2-playlists-deezer-hugging-face.md`, §3).

**Ce qu'on dit au jury, sans détour :**
- « Nous utilisons un jeu public CC0 de playlists Deezer collecté en 2026. Environ 1,5 % des playlists du défi recopient une playlist de ce jeu, autant dans le test que dans nos propres données. Il rapporte moins d'un point de rappel. Cette nuit, nous avons mesuré cinq autres ressources publiques ; aucune n'a passé notre seuil, donc aucune n'est dans le modèle. »
- « Le règlement autorise bibliothèques, API et modèles open source. Nous avons posé la question des données externes à la mentor à 15 h 35, sans réponse le soir. » (`docs/decisions.md`, 18h15). À confirmer auprès du staff avant le pitch.
- À savoir : à 18 h 15, notre propre règle interdisait « une collection de playlists Deezer » ; Adem l'a levée à 18 h 37 pour ce jeu précis, après le contrôle ci-dessus. L'option plus prudente (retirer du jeu les playlists qui contiennent un début à compléter) a été écartée parce qu'elle perdait l'essentiel du gain (`docs/decisions.md`, 18h37). Si un juré tique : l'apport propre de ces deux sources au score n'a pas été isolé (à confirmer), mais tout le lot `h12` qui les contient ne rapporte que +0,0007 (§4 c).

---

## 7. L'histoire des scores

| Heure | Événement | Local | Public |
|---|---|---|---|
| 28 nov., 13 h 30 | classement : theodoraTEAM 0,180 ; référence des organisateurs 0,036 | | |
| 14 h 52 | 1er dépôt : `voisins` seul | V 0,1702 | **0,176** |
| 15 h 53 | juge appris sur 2 sources (`voisins` + `titre`) | V 0,1821 | **0,188** |
| 16 h 53 | juge à 8 sources, 1ers du classement | V 0,2017 (gonflé) | **0,199** |
| 17 h 12 | fuite des morceaux « jamais vus » trouvée ; vraie note 0,1964 | | |
| 18 h 38 | `d12` : 12 sources, 30 000 playlists d'apprentissage, fuite de la récence corrigée | V 0,2009 (V2 0,1998) | |
| 19 h 45 | dépôt de `d12` | | **0,204** (2es) |
| 20 h 44 | `g12` : second passage | V 0,2021 | |
| 21 h 53 | dépôt de `final+f12` (`g12` réappris sur B + V, moyenné) | V2 0,2026 | **0,206** (1ers à égalité) |
| 29 nov., 0 h 04 | `h12` + `f12` : pile de signaux + playlists Hugging Face | V 0,2037 (V2 0,2034) | non déposé |
| 0 h 15 | classement : theodoraTEAM 0,207 ; nous et « 12 » 0,206 | | |
| 1 h à 3 h | encodeur séquentiel appris jusqu'au bout (16 min de carte graphique), porte passée (AUC 0,587) | | |
| nuit | `h12c` : capacité 255 feuilles, 800 arbres | V 0,2051 | |
| 4 h 00 | `h12cs` : + encodeur séquentiel | V 0,2065 | |
| 5 h | `xgb12t` : juge XGBoost avec les colonnes de la nuit | V 0,2065 | |
| nuit | `h12ct` : + ALS, EASE, trieur contrastif, voisines par vecteurs | V 0,2076 | |
| 6 h 12 | `h12ct-final` réappris sur B + V | V2 0,2076 | |
| 6 h 13 | mélange `h12ct-final` + `xgb12t` + `b240c` | V2 0,2082 | |
| 6 h 37 | dépôt du mélange, marqué « Retenue » | | **0,210** (1ers à égalité avec Deezcovery) |

Sources : `docs/decisions.md` ; `reports/track2/etat/arbitre.md` ; `reports/track2/M-melange-et-arbitre.md` ; `reports/track2/GPU3-sequentiel-4-centres.md` ; `reports/track2/XGB1-xgboost-carte.md` ; `kickoff/track2-attendus.md` ; journal `experiences.jsonl`. Les heures marquées « nuit » ne sont pas écrites dans les rapports (à confirmer).

Lecture : +0,034 au public entre 14 h 52 et 6 h 37. La journée a rendu +0,030, dont l'essentiel avant 19 h 45 ; la nuit, +0,004 au public et +0,0056 sur V2, venus du juge (capacité, avis appris, autre famille) et pas des rabatteurs.

---

## 8. Ce qui est original chez nous

D'abord ce qui ne l'est pas : la charpente (beaucoup de rabatteurs, un juge à arbres, une moyenne de juges) est celle des gagnants du RecSys Challenge 2018 de Spotify et des concours Kaggle OTTO et H&M. Nous l'avons reprise exprès (`reports/track2/X9-techniques-non-tentees.md`). Yandex Music décrit la même architecture en production (`reports/track2/X13-fouille-reseaux.md`). Ce qui nous distingue :

- **Un examen blanc qui prédit le classement.** Découpe qui imite les six scénarios et la forme du vrai test, chasse aux fuites, validation adverse colonne par colonne, intervalles à 95 % sur chaque gain, second examen V2. Résultat : un écart local-public stable (+0,002 à +0,006, toujours dans le même sens), et un choix final qui ne dépend pas du tirage public (§3).
- **Des réseaux de neurones à leur juste place.** Un réseau qui lit l'ordre de la playlist (`seq4`), appris jusqu'au bout sur 735 561 playlists, ne sert pas de juge : il donne un avis par candidat que les arbres pèsent. C'est le seul réseau qui ait rapporté comme variable (+0,0014). Le même réseau comme source, ou un réseau comme juge, n'a rien donné (`GPU3` ; `GPU1`). La littérature récente dit la même chose de cette famille (`X10-modeles-recents.md`).
- **Un diagnostic chiffré de ce qui reste.** On sait que plus de la moitié des cachés manquent à toutes nos sources (52,6 % en moyenne par playlist) et pourquoi (la suite change de scène), que le tri parfait de nos candidats vaudrait 0,541, et dans quels groupes de playlists sont les points : par exemple les playlists françaises, les moins bien servies (0,155 contre 0,222 pour le Brésil) (`BLO1` ; `reports/track2/S1-carte-des-points.md` ; `reports/track2/Y2-autopsie-du-tri.md`, §4).
- **Une découverte sur le test lui-même** : il est trié par nombre d'albums distincts, et la place dans le fichier devient une information utile (`reports/track2/R-radiographie.md`).
- **Des titres regroupés par les données.** « soirée », « Soirée !!! » et « soirees » deviennent une même étiquette, mais deux titres ne fusionnent que si leurs playlists contiennent les mêmes morceaux. Cette règle refuse « eletro » (Brésil) avec « electro » (France), et « antiguas » (espagnol) avec « antigas » (portugais) : la langue coupe les familles (`reports/track2/T-etiquettes.md`, §3).
- **La façon de travailler.** Un PC et trois Mac pilotés par des agents Claude Code à travers des tickets GitHub, et sept sessions la nuit sur le seul PC, qui se partagent carte graphique et mémoire par des verrous ; 78 rapports, chacun écrit pour une décision précise ; 434 lignes au journal des essais, où le gain attendu est souvent écrit avant la mesure, avec une porte fixée d'avance (`reports/track2/` ; journal `experiences.jsonl`). Les échecs sont mesurés et gardés, ce qui permet de dire au jury pourquoi on n'a pas fait telle chose.

---

## 9. Questions probables du jury

**1. Pourquoi pas un LLM ?**
On l'a essayé trois fois. Des agents Claude qui lisent la playlist comme un humain : +0,0000, et tout poids qu'on leur donne fait baisser le score. Les connaissances d'un LLM sur les artistes : +0,0002, dans le bruit. Des agents pour ranger les titres : +0,0006. La raison : un LLM parie sur les artistes typiques d'un genre, alors que les playlists voisines disent ce que les gens mettent vraiment. Deezer fait pareil en production avec Text2Playlist : le LLM n'y sort que des étiquettes, le filtrage collaboratif choisit les morceaux (`etat/titres.md` ; `K0-connaissances-du-modele.md` ; `N-llm-pour-les-titres.md`, §1).

**2. Comment évitez-vous le surapprentissage ?**
Quatre garde-fous. Les réglages se font sur V (paires), le jugement sur V impaires ; V2 sert au contrôle final. Chaque gain est donné avec un intervalle à 95 % et vérifié sur les deux moitiés de V. Le seuil d'adoption est écrit avant la mesure. La validation adverse vérifie que nos variables ont le même aspect sur V et sur le test. Un audit de nuit a mesuré le coût de nos regards répétés sur V2 : +0,00004 (§3).

**3. Quelles données externes ?**
Un jeu public CC0 de 16 439 playlists Deezer sur Hugging Face, branché, qui rapporte moins d'un point de rappel. L'API publique de Deezer (artistes, albums, genres, playlists éditoriales, jamais de playlist d'utilisateur). Cette nuit, cinq autres ressources publiques mesurées (vecteurs Spotify, playlists Spotify, YouTube Music, ListenBrainz, éditorial Deezer) : aucune n'a passé le seuil, aucune n'est dans le modèle (§6).

**4. Qu'est-ce qui ne marche pas ?**
On ne retrouve qu'un peu moins d'un morceau caché sur cinq. Plus de la moitié des morceaux cachés (52,6 % en moyenne par playlist) ne sont proposés par aucune de nos sources. La cause principale : la suite de la playlist change de scène (d'autres artistes, une autre époque, une autre langue) que le début n'annonce presque pas. Ce qui la prévoirait (l'auteur de la playlist, la date des ajouts) n'est pas dans les données (`BLO1-pourquoi-des-blocages.md`). « Titre seul » plafonne vers 0,10 (§5).

**5. Qu'est-ce qui a marché cette nuit ?**
Trois choses, chacune mesurée avec son intervalle : un juge plus grand (+0,0019), un réseau qui lit l'ordre des morceaux, appris jusqu'au bout et donné au juge comme indice (+0,0014), et quatre avis de goût appris sur nos playlists (+0,0012 ensemble). Puis un juge XGBoost mélangé au nôtre. Au total, 0,206 → 0,210 au public (§4 c et d).

**6. Ça sert à quoi pour Deezer ?**
C'est le bouton « compléter ma playlist ». On sait aussi où Deezer est mal servi par ce genre de modèle : les playlists françaises sont les moins bien complétées (0,155 contre 0,222 pour le Brésil), dès les candidats (`Y2-autopsie-du-tri.md`, §4).

**7. Pourquoi deux étapes au lieu d'un seul modèle ?**
Le catalogue compte 8,3 millions de morceaux. On ne peut pas noter finement chaque morceau pour chaque playlist. Les rabatteurs, rapides, réduisent à environ 1 300 candidats ; le juge, plus lent, les classe. C'est la recette des gagnants de 2018 et d'OTTO (`X9-techniques-non-tentees.md`).

**8. Pourquoi des arbres pour trier, et pas un réseau de neurones ?**
On a essayé un juge à attention sur carte graphique : +0,0001. Les arbres gèrent bien des variables d'échelles très différentes et apprennent vite sur des millions de lignes (`GPU1-trieur-par-liste.md`). Les réseaux servent chez nous d'indices pour les arbres (`seq4`, `deuxtours`, trieur contrastif). Le juge final mélange deux familles d'arbres, LightGBM et XGBoost (`XGB1`).

**9. Vous avez combien d'écart avec le premier ?**
Aucun : 0,210, à égalité avec Deezcovery ; « 12 » et theodoraTEAM sont à 0,209 (`docs/decisions.md`, 6h37). Le bruit du tirage public est de ± 0,0015 entre deux modèles. Le classement final se fait sur une autre partie du test (§3).

**10. Pourquoi votre score local est-il plus bas que le public ?**
Sur nos dépôts sans fuite, le public est de +0,002 à +0,006 au-dessus du local, toujours dans le même sens. C'est l'ordre du bruit du tirage public (± 0,004) ; la cause exacte n'est pas établie. Le seul dépôt où le public était en dessous (−0,003) contenait une fuite, corrigée ensuite (§3).

**11. C'est quoi une fuite, et vous en avez eu ?**
Un indice sur la réponse qui existe dans l'examen blanc et pas dans le test. Oui, au moins quatre, toutes corrigées. La plus grosse gonflait notre note de 0,0054. L'audit de nuit en a trouvé deux autres, de coût nul mesuré (§3).

**12. Combien vaut un tri parfait ?**
0,541 avec les candidats de la soirée, contre environ 0,20 pour notre juge. C'est un plafond théorique : il faudrait connaître la réponse. Sur `h12`, 14 points de Recall sur 100 sont dans les rangs 51 à 200 du juge, à portée d'un meilleur tri (`etat/candidats.md` ; `BLO1`, §1).

**13. Qu'est-ce qui marche le mieux, seul ?**
Les playlists jumelles (`voisins`) : 0,170 sur V, 0,176 au public, déjà près de cinq fois la référence. Tout le reste ajoute +0,034 au public (§4).

**14. Et le scénario « titre seul » ?**
0,10 environ. On compte les morceaux des playlists qui portent le même titre ou un titre voisin. Les gagnants de 2018 étaient au même niveau relatif (`RC3-blocage-titre-seul.md`).

**15. Utilisez-vous l'ordre des morceaux ?**
Oui, de trois façons : deux sources le lisent (`suites`, `jumeaux`), le juge a des variables d'ordre, et l'encodeur séquentiel `seq4` lit les visibles dans l'ordre (+0,0014). Une méthode d'ordre de plus pour « titre + 10 » n'avait rendu que +0,0002 (`W3-titre-plus-10.md` ; `GPU3`).

**16. Utilisez-vous les vecteurs audio ?**
Comme variable du juge (ressemblance audio au centre de la playlist), et dans le trieur contrastif. À rang égal, l'audio seul ne sépare pas les bons des mauvais candidats : entre 0,497 et 0,503 (`E3-geometrie-des-vecteurs.md` ; `EMB1`).

**17. Avez-vous un modèle appris sur les playlists, ou juste des comptages ?**
Les deux. Le modèle à deux tours d'Ethan est la source qui rapporte le plus (+0,0034 à l'entrée). L'encodeur séquentiel, ALS, EASE et le trieur contrastif, appris sur nos playlists, entrent comme indices du juge : +0,0026 à eux tous sur V (`etat/arbitre.md` ; `M-melange-et-arbitre.md`, §10).

**18. Combien de temps et quelles machines ?**
Un PC portable Windows avec une carte RTX 5060 et trois Mac, du samedi 10 h 45 au dimanche 6 h 37. Le PC n'a que 1 à 4 Go de mémoire libre : XGBoost lit sa table morceau par morceau pour tenir sous 1,5 Go. L'encodeur séquentiel apprend en 16 minutes sur la carte (`XGB1` ; `GPU3`).

**19. Peut-on reproduire votre résultat ?**
Le dépôt de 21 h 53 se refait octet par octet et passe le script officiel (`scripts/reproduire_depot.py --verifier-seulement`). Le dépôt retenu de 6 h 37 se refait depuis les classements gardés de ses trois juges par `scripts/depot_moyenne.py` ; la commande est dans `track2/README.md` (rejeu non refait à 7 h : à confirmer). Le rejeu complet depuis les candidats est écrit pour le dépôt de 21 h 53, pas encore pour celui de 6 h 37 (`reports/track2/R1-hygiene-git.md`).

**20. Le test a-t-il été touché, ou le classement sondé ?**
Non. Aucune recherche des playlists du test sur l'API, aucun fichier fabriqué pour deviner les réponses du classement. Un dépôt par heure au plus, choisi d'après V et V2. Le dépôt de 19 h 45 a servi à vérifier que notre note locale se transpose au public, pas à sonder les réponses (`docs/decisions.md`, 17h15, 18h15 et 19h45).

**21. Qu'est-ce que vous feriez avec un jour de plus ?**
Les pistes des rapports de recherche de la nuit, non lancées : un CatBoost dans le mélange, un petit second juge qui apprend à combiner les juges au lieu de poids fixes, un premier tri appris hors pli pour le second passage, et faire entrer dans l'union les candidats de `voisins` jusqu'au rang 1 000. Gains attendus écrits dans les rapports, tous supposés : quelques millièmes (`X9-techniques-non-tentees.md` ; `X12-astuces-concours-recents.md` ; `X13-fouille-reseaux.md`).

---

## 10. Glossaire

- **A, B, V, V2** : nos jeux fabriqués à partir de l'entraînement. A pour les petits modèles appris (encodeur séquentiel, trieur contrastif), B pour apprendre le juge (60 000 playlists), V pour régler (14 000), V2 pour le contrôle final (7 000).
- **ALS, iALS (factorisation)** : méthode qui donne à chaque playlist et à chaque morceau un petit vecteur de goût, appris pour que « playlist · morceau » soit grand quand le morceau est dans la playlist.
- **AUC** : chance qu'un bon candidat ait une valeur plus haute qu'un mauvais. 0,5 = la variable ne sert à rien. « Dans les tranches » : calculée seulement entre candidats que le juge place au même niveau, pour voir ce qu'elle apporte de neuf.
- **Caché** : morceau retiré de la playlist, à retrouver.
- **Candidat** : morceau proposé par au moins un rabatteur pour une playlist.
- **Capacité** : la taille du juge, ici le nombre de feuilles par arbre et le nombre d'arbres.
- **Centrer-réduire** : retirer la moyenne et diviser par l'écart-type, pour mettre des notes sur la même échelle.
- **Cosinus** : ressemblance entre deux vecteurs, de −1 à 1.
- **Cooccurrence** : le fait que deux morceaux figurent dans les mêmes playlists.
- **EASE** : modèle linéaire, une grande table morceau × morceau apprise d'un coup, qui sait qu'un morceau déjà expliqué par un autre ne compte pas deux fois.
- **Encodeur séquentiel (`seq4`)** : réseau de neurones qui lit les morceaux visibles dans l'ordre, comme les mots d'une phrase, résume la playlist en 4 centres d'intérêt et note chaque candidat.
- **Fuite** : indice sur la réponse présent dans l'examen blanc et absent du vrai test.
- **Greffe** : ajout d'une colonne calculée ailleurs (un Mac, une autre session) à la table du juge, avec contrôle de couverture et de validation adverse.
- **Hors union (points)** : part des cachés qu'une nouvelle source trouve alors qu'aucune source actuelle ne les trouve.
- **Intervalle à 95 %** : fourchette où tombe le vrai gain 95 fois sur 100.
- **Juge, reclasseur** : le modèle à arbres qui reclasse les candidats et garde les 50 meilleurs.
- **lambdarank** : façon d'entraîner le juge en comparant les candidats deux à deux dans une même playlist, chaque paire pesée par ce qu'elle change au NDCG.
- **LightGBM, XGBoost** : deux bibliothèques d'arbres de décision ajoutés un à un, chacun corrigeant les précédents. LightGBM fait pousser ses arbres feuille par feuille, XGBoost étage par étage.
- **LLM** : grand modèle de langue, comme Claude.
- **Mélange** : moyenne pondérée des notes centrées-réduites de plusieurs juges, playlist par playlist.
- **Modèle à deux tours** : réseau de neurones qui résume la playlist d'un côté et le morceau de l'autre, et propose les morceaux dont le résumé colle à celui de la playlist.
- **Moyenne harmonique** : 2ab / (a + b) ; elle tombe vers la plus petite des deux valeurs.
- **NDCG@50** : rappel qui compte plus les bonnes réponses placées en haut de liste.
- **Négatif** : candidat qui n'est pas caché.
- **Porte** : seuil fixé avant une mesure pour décider d'adopter une piste.
- **Rabatteur, source de candidats** : méthode simple qui propose 300 morceaux par playlist.
- **Recall@50 (rappel)** : part des cachés retrouvés parmi nos 50 propositions.
- **`rrf`** : somme des rangs réciproques (1/rang) d'un candidat dans toutes les sources ; un premier tri simple.
- **Second passage** : on compare chaque candidat aux 10 meilleurs candidats du premier tri, au lieu des seuls morceaux visibles.
- **Trieur contrastif (`ctr_c2`)** : petit réseau appris à reconnaître la vraie suite d'une playlist parmi 200 faux candidats crédibles.
- **Union** : l'ensemble des candidats de toutes les sources pour une playlist.
- **Validation adverse** : on entraîne un classifieur à distinguer nos données de validation de celles du test ; s'il y arrive, une variable n'a pas le même aspect des deux côtés.
- **Vecteur (embedding)** : liste de nombres qui place un morceau sur une carte, où les morceaux proches se ressemblent.
- **Visible (graine)** : morceau du début de playlist qu'on nous donne.
- **Vue** : ce que les rabatteurs ont le droit de lire, sans les morceaux cachés de B, V et V2.
