# Track 2 expliqué : deviner la suite d'une playlist

Document de travail pour comprendre et présenter le track 2 au jury (4 minutes de présentation, 2 de questions). État au 29 nov. 2026, vers 1 h. Chaque chiffre renvoie au fichier qui le donne, entre parenthèses. Les chemins `reports/...` partent de la racine du dépôt. « À confirmer » signale un chiffre que je n'ai pas retrouvé mesuré.

---

## 1. L'idée en une image

Cinq phrases à dire telles quelles :

1. « On nous donne le début d'une playlist Deezer, parfois seulement son titre, et on doit proposer les 50 morceaux qui suivent. »
2. « Une quinzaine de rabatteurs proposent chacun leurs candidats : les playlists qui ressemblent à celle-ci, les morceaux qu'on range souvent ensemble, ce qu'évoque le titre, le reste de l'artiste ou de l'album. »
3. « Un juge appris relit environ 1 300 candidats par playlist et n'en garde que 50, dans l'ordre. »
4. « On se note sur un examen blanc fabriqué comme le vrai test, et on ne dépose un fichier que s'il gagne sur deux examens différents. »
5. « On est à 0,206 au classement public, à un millième du premier, et on sait chiffrer où sont les points qui restent. »

---

## 2. Le problème

### Les données
- **1 000 000 de playlists d'entraînement** (999 999 gardées, une était vide), 66,9 morceaux en moyenne, 51 en médiane ; 8 306 919 morceaux distincts. La moitié des apparitions dans les playlists tient dans 1 % du catalogue (84 513 morceaux) (`reports/track2/R-radiographie.md`, §1 à §3).
- Pour chaque morceau : titre, artiste, album, un rang de popularité, et un **vecteur collaboratif** fourni par Deezer. Un vecteur, c'est une liste de 128 nombres qui place le morceau sur une carte : deux morceaux écoutés par les mêmes gens sont proches sur cette carte. Il existe aussi un vecteur audio (calculé sur le son), facultatif (`kickoff/track2-attendus.md`).
- **7 000 playlists de test** à compléter. Découverte faite dans la journée : le fichier de test est trié par nombre d'albums distincts de la playlist, donc la place d'une playlist dans le fichier dit déjà si elle est longue et variée (`reports/track2/R-radiographie.md`, §0). On s'en sert comme d'une information légitime (variable `rang_relatif`).

### Les six scénarios
| Scénario | Ce qu'on voit | Playlists du test | Notre score sur l'examen blanc (modèle `g12`) |
|---|---|---|---|
| Titre seul | le titre, aucun morceau | 702 | 0,1046 |
| Titre + 1 | le titre et le premier morceau | 682 | 0,1735 |
| 5 morceaux | les 5 premiers, sans titre | 710 | 0,1993 |
| 10 morceaux | les 10 premiers, sans titre | 722 | 0,1987 |
| Titre + 10 | le titre et les 10 premiers | **3 500 (la moitié)** | 0,2043 |
| Titre + 25 au hasard | le titre et 25 morceaux tirés n'importe où | 684 | 0,3254 |

Effectifs : `kickoff/track2-attendus.md`, recomptés sur le vrai test (`reports/track2/RC4-revue-critique-reprise.md`). Scores par scénario : `reports/track2/etat/arbitre.md` (modèle `arbitre-g12`, 20 h 44).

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

Notre dépôt retenu fait NDCG 0,249 et Recall 0,176 au public, soit 0,206 (`docs/decisions.md`, 28 nov. 21h50). En clair : on retrouve en moyenne un peu moins d'un morceau caché sur cinq. La référence des organisateurs fait 0,036 (`kickoff/0-cadrage.md`).

---

## 3. Comment on se note nous-mêmes

### L'examen blanc V et le second examen V2
On ne peut pas noter nos idées sur le vrai test : on n'a pas les réponses, et on n'a droit qu'à un dépôt par heure. On a donc fabriqué nos propres examens à partir des playlists d'entraînement, en cachant leur fin exactement comme le test cache la sienne.

- **V** (14 000 playlists, deux fois les proportions du test) : l'examen blanc. On y règle tout (`track2/src/banc/masquage.py`, `TAILLES_DECOUPE`).
- **V2** (7 000 playlists) : un second examen, regardé une seule fois par modèle, au contrôle final. Il sert à vérifier qu'on ne s'est pas réglé « par cœur » sur V (`reports/track2/R-socle-mode-d-emploi.md`, « Règles pour ne pas fuir »).
- **B** (60 000 playlists) : les playlists sur lesquelles le juge apprend.
- Règle de fabrication : au moins 20 morceaux par playlist (35 pour « 25 au hasard »). Elle a été vérifiée contre la forme du vrai test (`reports/track2/etat/socle.md`, « règle de la découpe v1 maintenue »).
- Les playlists de B, V et V2 sont retirées de ce que les rabatteurs ont le droit de lire (la « vue »), sauf leurs morceaux visibles. Sinon on noterait un élève qui a vu le corrigé.
- Chaque gain est donné avec un **intervalle à 95 %** : on rejoue la comparaison sur des tirages de playlists et on garde la fourchette où tombe le vrai gain 95 fois sur 100. On le confirme aussi sur les deux moitiés de V (playlists paires et impaires) (`reports/track2/R-socle-mode-d-emploi.md`, « Noter, comparer »).

### Est-ce que l'examen blanc prédit le vrai classement ?
Oui. Hors du dépôt de 16 h 53, faussé par une fuite, le public est toujours au-dessus du local, de +0,003 à +0,006 :

| Dépôt | Note locale | Public |
|---|---|---|
| 14 h 52, `voisins` seul | 0,1702 (V) | 0,176 |
| 15 h 53, juge à 2 rabatteurs | 0,1821 (V) | 0,188 |
| 16 h 53, juge à 8 rabatteurs | 0,2017 (V, gonflé par une fuite) | 0,199 |
| 19 h 45, `d12` | 0,2009 (V) | 0,204 |
| 21 h 53, `final+f12` | 0,2026 (V2) | 0,206 |

Sources : `reports/track2/M-melange-et-arbitre.md` (tableau des écarts), `reports/track2/RC4-revue-critique-reprise.md`, `docs/decisions.md`.

### La chasse aux fuites
Une **fuite**, c'est un indice sur la réponse qui se glisse dans l'examen blanc et qui n'existera pas dans le vrai test. Le juge l'apprend, la note locale monte, le classement ne suit pas. On en a trouvé et corrigé plusieurs dans la journée :
- **Morceaux « jamais vus »** : les rabatteurs `album` et `artiste` proposaient des morceaux absents de la vue. En validation, un tel morceau n'existe que parce qu'il est caché dans la playlist : 41 % de ces propositions étaient des bonnes réponses. Part fictive du score : 0,0054 sur V. C'est ce qui expliquait l'écart de 16 h 53 (0,2017 en local, 0,199 au public) (`reports/track2/etat/arbitre.md`, alerte 17 h 12).
- **Récence calculée deux fois** : une colonne pour la validation, une autre pour le test, presque identiques mais reconnaissables. On l'a vue grâce à la **validation adverse** : on entraîne un classifieur à distinguer une ligne de V d'une ligne du test. S'il y arrive, nos variables ne se ressemblent pas d'un jeu à l'autre. Il y arrivait à 0,766 (0,5 = impossible à distinguer) ; après correction, 0,555, puis 0,540 (`reports/track2/etat/arbitre.md`).
- **Une époque par défaut fausse** (1978) pour 425 181 morceaux, et une fuite par les ex æquo, évaluée à environ 0,0003 (`reports/track2/RC4-revue-critique-reprise.md`, point 3 ; `reports/track2/RC2-critique-severe.md`, §1).
- Une relecture indépendante du masquage sur sept points n'a trouvé aucun écart de plus de 0,001 (`reports/track2/RC2-critique-severe.md`).

### Pourquoi on ne court pas après le classement public
- Le score public ne porte que sur une partie du test ; le classement final se calcule sur le reste (`kickoff/track2-attendus.md`). Nos rapports supposent que cette partie fait 30 % du test (à confirmer auprès des organisateurs).
- Sur une telle partie, le score d'un même modèle bouge de ± 0,0041 selon le tirage, et l'écart entre deux modèles de ± 0,0015 (`reports/track2/RN1-regard-neuf-fabrication-du-test.md` ; `reports/track2/M-melange-et-arbitre.md`). Notre 0,206 et le 0,207 du premier sont donc à égalité dans le bruit.
- Régler nos choix sur le public reviendrait à s'adapter à ce tirage-là, qui ne compte pas à la fin.
- C'est nous qui choisissons la soumission retenue (étoile « Retenue » sur le site). On la choisit d'après V et V2, pas d'après le public (`docs/decisions.md`, 29 nov. 0h20).
- Règle de la nuit : un nouveau dépôt seulement s'il bat celui de 21 h 53 d'au moins 0,001 sur V et sur V2, et passe le contrôle `depot_final` (`docs/decisions.md`, 29 nov. 0h30).

---

## 4. La chaîne, étape par étape

```
début de playlist ──► 14 rabatteurs (300 candidats chacun) ──► union : ~1 270 candidats
                  ──► juge appris (LightGBM, ~110 variables par candidat)
                  ──► moyenne de plusieurs juges ──► 50 morceaux classés ──► fichier CSV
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
- En moyenne par playlist, l'union des 14 sources contient **47,4 % des morceaux cachés** (300 candidats par source). Comptés un par un, 57,2 % des cachés en sont absents, parce que les longues playlists en cachent beaucoup. Parmi les absents, 94 % n'ont ni leur artiste ni leur album dans la playlist visible : rien ne les annonce (`reports/track2/etat/candidats.md`, « où se perdent les points », points a et c).
- Aller plus profond paie : `voisins` prolongé de 300 à 1 000 candidats retrouve 3,49 points de cachés que personne d'autre ne trouve (`reports/track2/etat/candidats.md`, 19 h 54).

### (b) Le juge appris (le « reclasseur »)
**Ce que c'est.** Un modèle LightGBM : des centaines de petits arbres de décision (des suites de questions « cette valeur est-elle au-dessus de tel seuil ? ») ajoutés un à un, chacun corrigeant les erreurs des précédents. On l'entraîne avec l'objectif `lambdarank` : il compare les candidats deux à deux dans une même playlist et apprend à mettre les bons devant, en pesant chaque paire par ce qu'elle change au NDCG. Réglages : 300 arbres, 127 feuilles par arbre, taux d'apprentissage 0,08 (`track2/src/banc/arbitre/reclasseur.py` ; `reports/track2/ML1-audit-methode.md`).

**Ce qu'il apprend.** Sur les 60 000 playlists de B, en gardant tous les morceaux cachés et 10 à 25 % des autres candidats (les « négatifs »), pour tenir en mémoire (`reports/track2/etat/arbitre.md`).

**Ce qu'il regarde** : un peu plus de 100 variables par couple (playlist, candidat), 109 pour le modèle `g12` (`reports/track2/ML1-audit-methode.md`). Les familles (`track2/src/banc/arbitre/variables.py` et les modules voisins) :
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
- **pile** (`h_*`) : petits signaux d'albums, d'époque et de vecteurs empilés. Le modèle `h12` qui les ajoute (avec `hf_copie` et `hf_cooc`) fait 0,2032 sur V contre 0,2025 pour `g12b`, soit +0,0007 pour le tout (journal `C:\Users\Adem\deezer-cache\journal\experiences.jsonl`, 23 h 51).

Gain total du juge : `g12` fait 0,2021 sur V, contre 0,1702 pour `voisins` seul, soit **+0,0319** (`reports/track2/etat/arbitre.md`, 20 h 44).

**Pourquoi c'est le goulot.** Si le juge rangeait parfaitement les candidats qu'il reçoit, on ferait **0,541** sur V. Il fait **0,201**. Il ne garde dans ses 50 que 30,2 % des cachés présents dans l'union (`reports/track2/etat/candidats.md`, « où se perdent les points », point b). Ce 0,541 suppose de connaître la réponse : c'est un plafond, pas une cible. Trois mesures expliquent pourquoi on n'en prend pas plus :
- Les bons morceaux classés juste après le 50e rang ressemblent trait pour trait aux mauvais morceaux classés juste avant : même nombre de sources (3,9 contre 4,1), même ressemblance aux visibles (0,89 contre 0,89). Aucune des 63 variables d'alors ne les sépare (`reports/track2/Y2-autopsie-du-tri.md`, §2).
- Il n'y a pas de marche au rang 50 : 11,8 % de bonnes réponses aux rangs 41 à 50, 10,2 % aux rangs 51 à 60 (même fichier, §1).
- 69 nouvelles questions posées à chaque couple (textes, paroles, son, API Deezer, titres, micro-genres, playlists extérieures) : aucune ne sépare mieux qu'à 52 % à rang égal. Il faudrait 55 % pour gagner +0,002. Les 27 meilleures ensemble : +0,0004 (`reports/track2/F1-usine-a-signaux.md`).

Conclusion de ces rapports : l'information qui manque n'est pas dans les données par couple qu'on sait fabriquer.

### (c) Les moyennes de juges
On entraîne plusieurs juges sur des données un peu différentes (autres playlists de B, autres négatifs tirés), puis on moyenne leurs notes. Avant de moyenner, on **centre-réduit** les notes dans chaque playlist : on retire la moyenne et on divise par l'écart-type, pour que chaque juge parle sur la même échelle.
- `g12` + `f12` : 0,2028 sur V, 0,2023 sur V2, soit +0,0010 sur V2 par rapport à `g12` seul (`reports/track2/etat/arbitre.md`, 20 h 54).
- **Fichier retenu `2128-arbitre-final+f12.csv`** : `g12` réappris sur B + V, moyenné avec `f12`. 0,2026 sur V2 ; déposé à 21 h 53 : 0,206 au public (même fichier ; `docs/decisions.md`).
- Dernier candidat mesuré : `h12` + `f12`, 0,2037 sur V et 0,2034 sur V2 (journal, 0 h 03-0 h 04). Il bat le fichier retenu de +0,00076 sur V2, sous la barre de +0,001 de la nuit : il n'est donc pas déposé (`reports/track2/AUD1-audit-de-nuit.md`). Sur « titre + 10 » seul, des poids réglés (h12 × 1, f12 × 0,5, g12b × 0,5) rendent +0,0012 [+0,0006 ; +0,0018] (`reports/track2/S10-titre-plus-10-nuit.md`).
- Pourquoi ça marche : deux juges qui ne diffèrent que par les négatifs tirés font chacun environ 0,2008 ; leur moyenne fait 0,2019, soit +0,0010 (`reports/track2/ML1-audit-methode.md`, changement 3). Changer seulement la graine aléatoire ne donne presque rien (écart-type 0,00007) : la diversité vient des données.

### (d) Les machines et la répartition du travail
- **Le PC d'Adem** (Windows, carte graphique RTX 5060, 15,7 Go de mémoire dont 1 à 4 Go libres en pratique) : plusieurs sessions Claude Code en parallèle, chacune avec son rôle (socle des données, rabatteurs, titres, juge), plus des agents de recherche qui écrivent les rapports. C'est la seule machine qui dépose (`docs/decisions.md`, 15h40 ; `kickoff/track2-attendus.md`, « Notre machine »).
- **Le Mac de Titouan** (24 Go, ticket #20) : œuvres, votes d'artistes, factorisation iALS.
- **Le Mac d'Ethan** (24 Go, ticket #21) : vecteurs Deezer propagés, modèle à deux tours, plis d'entraînement supplémentaires (240 000 playlists).
- **Le Mac mini d'Ethan** (ticket #29, ajouté vers 0 h 30) : juges appris sur 240 000 playlists.
- **Comment ils se parlent** : sur chaque Mac, un agent lit son ticket GitHub toutes les 5 minutes. La session principale y écrit des commentaires `ORDRE`, l'agent répond par `ÉTAT` avec la sortie de commande qui prouve ce qu'il dit. Les fichiers de candidats voyagent par une publication privée du dépôt, jamais par git. Avant tout calcul, chaque machine vérifie que sa découpe a la même empreinte que celle du PC (`docs/decisions.md`, 15h40 ; ticket #21).

---

## 5. Ce qui a marché, ce qui n'a pas marché, et pourquoi

Le « gain » est mesuré sur V sauf mention. Un « point hors union » = un morceau caché sur cent que la piste trouve et qu'aucune source actuelle ne trouve. « Porte » = le seuil fixé avant la mesure pour décider d'adopter.

### Ce qui a marché
| Piste | Gain mesuré | Pourquoi | Source |
|---|---|---|---|
| Juge appris au-dessus des rabatteurs | +0,0319 sur `voisins` seul | il combine des indices que chaque source voit séparément | `etat/arbitre.md` |
| Modèle à deux tours (`deuxtours`) | +0,0034 à l'entrée ; +0,0018 au retrait | seul modèle appris qui voit des morceaux que les comptages ratent | ticket #21 ; `etat/arbitre.md` |
| Plus de playlists pour le juge (15 000 → 30 000) | +0,0011 | plus d'exemples ; le doublement suivant n'a rendu que +0,0004 parce qu'il retirait en même temps des négatifs | `etat/arbitre.md` ; `ML1-audit-methode.md` |
| Moyenne de juges | +0,0010 sur V2 | des juges appris sur des données différentes se trompent différemment | `etat/arbitre.md` ; `ML1-audit-methode.md` |
| Second passage (`k2_*`) | +0,0009 | le candidat comparé aux meilleurs candidats, et plus seulement aux visibles (« 2 sauts » du 1er d'OTTO) | `etat/arbitre.md` ; `RC1-blocage-du-tri.md` |
| Contexte de liste (`l_*`) | +0,0006 | le juge voit le candidat parmi les autres candidats | `etat/arbitre.md` |
| Pile `h12` (+ playlists Hugging Face) | +0,0007 | quinze petits signaux qui s'additionnent dans les arbres | journal |
| Second passage du titre (`titre_passe2`) | +0,0025 en « titre seul » | quand on n'a que le titre, on relance les voisins à partir de ses meilleurs morceaux | `etat/arbitre.md` |
| Correction des fuites | −0,0054 sur V, mais le public repasse au-dessus du local (+0,003) | on mesure enfin ce que voit le test | `etat/arbitre.md` ; `docs/decisions.md` |
| `voisins` prolongé à 1 000 candidats | +3,49 points hors union | les bonnes réponses existent plus loin dans la liste des voisines | `etat/candidats.md` |

### Ce qui n'a pas marché
| Piste | Gain mesuré | Pourquoi | Source |
|---|---|---|---|
| Factorisation ALS / iALS comme source (chaque playlist et chaque morceau reçoit un petit vecteur de goût appris sur nos playlists) | +0,35 et +0,59 point hors union ; porte +2 | les morceaux que les comptages ratent, un vecteur de goût les rate aussi. Comme variable du juge : en cours, résultat à confirmer | `RC4-revue-critique-reprise.md`, point 5 |
| Encodeur séquentiel à 4 centres d'intérêt (réseau qui lit l'ordre des visibles et résume la playlist en 4 goûts) | AUC 0,534 dans la tranche 1-15, porte 0,545 ; +0,44 point hors union | à rang égal, il n'en sait pas plus que `deuxtours` ; l'apprentissage complet n'a jamais fini | `GPU3-sequentiel-4-centres.md` |
| Juge par liste (Transformer : chaque candidat regarde les autres) | +0,0001 [−0,0000 ; +0,0002] | le défaut visé (trop de titres d'un même artiste) n'existe pas : ces répétitions sont aussi souvent justes | `GPU1-trieur-par-liste.md` |
| Lecteurs LLM (agents Claude qui lisent la playlist comme un humain et parient sur des artistes) | +0,0000 ; tout poids donné aux lecteurs fait baisser le score | un humain parie sur les artistes typiques du genre ; nos votes d'artistes voient les goûts réels des playlists voisines, et font mieux à tous les paliers | `etat/titres.md`, 19 h 20 |
| Connaissances d'un LLM sur les artistes (année, genre, pays) | +0,0002 [−0,0020 ; +0,0024] | les playlists voisines portent déjà l'époque, le genre et le pays | `K0-connaissances-du-modele.md` |
| Agents LLM pour ranger les titres | +0,0006 [0,0000 ; +0,0013], porte +0,010 | 96 % des titres du test ont déjà un jumeau exact dans l'entraînement : compter suffit | `etat/titres.md` ; `T-etiquettes.md`, §1 |
| Plusieurs centres par playlist (2 ou 3 centres dans les vecteurs Deezer) | dans le bruit | une playlist n'a pas assez de morceaux visibles pour dessiner plusieurs goûts nets (explication supposée) | ticket #21 |
| Graines « décorrélées » (moins de poids aux morceaux visibles qui se ressemblent) | −0,3 à −1,8 point de rappel | les morceaux qui se ressemblent sont le cœur de la playlist ; le morceau isolé est plus souvent un écart | `etat/candidats.md`, 22 h 10 |
| `i12` (rapport au 50e score de chaque source, profondeur de `voisins_1000`, `rrf` pondéré) | +0,0000 (0,20323 contre 0,20322) | ces variables redisent le rang ; et `voisins_1000` n'y est joint que sur les candidats déjà présents, donc ses nouveaux candidats n'entrent pas | journal, 0 h 23 ; `X9-techniques-non-tentees.md` |
| Juge d'Ethan appris sur 240 000 playlists (`b240`), en moyenne | −0,0008, puis +0,0000 | il ressemble trop aux juges déjà moyennés | `etat/arbitre.md` |
| Un juge par type de playlist, ou par moitié de fichier | perd par type ; −0,0014 par moitié | chaque juge perd des exemples d'apprentissage | `ML1-audit-methode.md`, Q6 |
| Négatifs « difficiles » (garder tous les candidats du haut de liste) | −0,0715 | le juge apprend « loin dans la liste = bon » | `ML1-audit-methode.md`, Q3 |
| Notes normalisées par playlist | −0,0008 | les arbres ont déjà la place dans la liste | `ML1-audit-methode.md`, Q4 |
| Transformations de la carte des vecteurs, métrique apprise | AUC 0,508, gain −0,0000 | ce qui sépare bons et mauvais, la popularité, est déjà dans le rang | `E3-geometrie-des-vecteurs.md` |
| 69 signaux nouveaux par couple | +0,0004 pour les 27 meilleurs | aucun au-dessus de 52 % à rang égal | `F1-usine-a-signaux.md` |
| Genres Spotify et classements SNEP par couple | AUC 0,502 et 0,500 | le juge sait déjà ce qu'ils disent | `etat/socle.md`, 22 h 40 |
| Recommandeur de Deezer par l'API publique (radio d'artiste) | +0,77 point hors union, porte +3 | il voit surtout ce que nos voisins voient déjà | `RX1-recommandeur-deezer-api.md` |
| Cooccurrence sans élagage, tubes de l'époque, playlists « sœurs », artistes votés, cohorte de marché | +0,16 / +0,23 / +0,14 / +0,64 / +0,72 point | des sources de plus qui retrouvent les mêmes morceaux | `etat/candidats.md` |
| Une seule version par chanson | −0,0014 | on perd la bonne version quand on se trompe | `etat/arbitre.md` |
| Méthode d'ordre propre à « titre + 10 » | +0,0002 | le signal d'ordre est faible et local, et le juge le suit déjà, même un peu trop | `W3-titre-plus-10.md` |
| Méthode propre aux playlists françaises | +0,62 point au-delà de la profondeur | le gain venait de la profondeur, pas de la France | `W1-france.md` |

**Le motif commun.** Une analyse de nuit des playlists ratées trouve surtout une panne : la suite change de scène, vers des artistes, une époque ou une langue que les visibles n'annoncent presque pas ; nos sources cherchent « ce qui va avec le début » (`reports/track2/BLO1-pourquoi-des-blocages.md`). Presque tout ce qu'on ajoute répète ce que `voisins` et le juge savent déjà. Les seuls gains nets sont venus d'une information de nature nouvelle (`deuxtours`, appris sur nos playlists) ou de plus d'exemples pour le juge. En fin de soirée, chaque ajout rendait entre +0,0003 et +0,0018 : on est sur un plateau vers 0,203 sur V (`reports/track2/RC4-revue-critique-reprise.md`, point 4).

---

## 6. Les données externes

| Données | Ce qu'on en fait | Ce que ça rapporte |
|---|---|---|
| **Playlists Deezer publiques de Hugging Face** (`LeData/media-metadata-deezer-playlists`, licence CC0, 16 439 playlists dont environ 1 600 d'éditeurs Deezer, collectées depuis les pages publiques, mises en ligne le 27 juin 2026) | deux sources : `hf_copie` (playlists qui contiennent nos morceaux visibles, et ce qui suit) et `hf_cooc` (morceaux souvent réunis dans ces playlists) | +0,87 point de rappel hors union (`reports/track2/E2-playlists-deezer-hugging-face.md`) |
| **API publique de Deezer** (artistes, albums, genres, classements, playlists éditoriales ; jamais de playlist d'utilisateur ni de playlist du test) | année réelle, genre, fans de l'artiste comme variables ; essai du recommandeur | signal faible, AUC 0,51 à 0,53 ; recommandeur écarté (`reports/track2/D1-api-deezer.md` ; `reports/track2/RX1-recommandeur-deezer-api.md` ; `docs/decisions.md`, 17h15) |
| **Genres Spotify (Kaggle, 600 000 morceaux) et classements SNEP** | profil de genre de l'artiste, présence au Top de l'année | AUC 0,502 et 0,500, fermé (`reports/track2/etat/socle.md`) |
| Treize jeux téléchargés et mesurés (MusicBrainz, Spotify Charts, etc.) | recouvrement avec nos morceaux | la plupart non branchés (`reports/track2/E1-donnees-externes.md`) |

**Le contrôle fait avant d'utiliser Hugging Face.** 472 playlists du test sur 7 000 ont une playlist du jeu qui contient tous leurs morceaux visibles. Le taux est le même sur V, tiré de notre propre entraînement (6,6 % contre 6,5 % à 5 visibles). Le jeu ne contient donc pas une copie du test : ce sont des playlists publiques que certaines playlists du défi recopient, dans l'entraînement comme dans le test (`reports/track2/E2-playlists-deezer-hugging-face.md`, §3).

**Ce qu'on dit au jury, sans détour :**
- « Nous utilisons un jeu public CC0 de playlists Deezer collecté en 2026. Environ 1,5 % des playlists du défi recopient une playlist de ce jeu, autant dans le test que dans nos propres données. Il rapporte moins d'un point de rappel. »
- « Le règlement autorise bibliothèques, API et modèles open source. Nous avons posé la question des données externes à la mentor à 15 h 35, sans réponse le soir. » (`docs/decisions.md`, 18h15). À confirmer auprès du staff avant le pitch.
- À savoir : à 18 h 15, notre propre règle interdisait « une collection de playlists Deezer » ; Adem l'a levée à 18 h 37 pour ce jeu précis, après le contrôle ci-dessus. L'option plus prudente (retirer du jeu les playlists qui contiennent un début à compléter) a été écartée parce qu'elle perdait l'essentiel du gain (`docs/decisions.md`, 18h37). Si un juré tique : l'apport propre de ces deux sources au score n'a pas été isolé (à confirmer), mais tout le lot `h12` qui les contient ne rapporte que +0,0007 (§4 b).

---

## 7. L'histoire des scores

| Heure | Événement | V (local) | Public |
|---|---|---|---|
| 28 nov., 13 h 30 | classement : theodoraTEAM 0,180 ; référence des organisateurs 0,036 | | |
| 14 h 52 | 1er dépôt : `voisins` seul | 0,1702 | **0,176** |
| 15 h 53 | juge appris sur 2 sources (`voisins` + `titre`) | 0,1821 | **0,188** |
| 16 h 53 | juge à 8 sources, 1ers du classement | 0,2017 (gonflé) | **0,199** |
| 17 h 12 | fuite des morceaux « jamais vus » trouvée ; vraie note 0,1964 | | |
| 18 h 38 | `d12` : 12 sources, 30 000 playlists d'apprentissage, fuite de la récence corrigée | 0,2009 (V2 0,1998) | |
| 19 h 45 | dépôt de `d12` | | **0,204** (2es) |
| 20 h 44 | `g12` : second passage | 0,2021 | |
| 20 h 54 | moyenne `g12` + `f12` (non déposée) | 0,2028 (V2 0,2023) | |
| 21 h 53 | dépôt de `final+f12` (`g12` réappris sur B + V, moyenné) | V2 0,2026 | **0,206** (1ers à égalité) |
| 23 h 51 | `h12` : pile de signaux + playlists Hugging Face | 0,2032 | |
| 29 nov., 0 h 04 | moyenne `h12` + `f12` | 0,2037 (V2 0,2034) | |
| 0 h 15 | classement : theodoraTEAM 0,207 ; nous et « 12 » 0,206 | | |
| 0 h 23 | `h12i` (greffe `i12`) | 0,2032 | |
| vers 1 h | audit de nuit : `h12` + `f12` ne passe pas la règle de dépôt (aucun dépôt après 21 h 53 à cette heure : à confirmer sur le site) | | |

Sources : `docs/decisions.md` ; `reports/track2/etat/arbitre.md` ; `reports/track2/M-melange-et-arbitre.md` ; `kickoff/track2-attendus.md` ; journal `experiences.jsonl`.

Lecture : +0,030 entre 14 h 52 et 21 h 53, dont l'essentiel avant 19 h 45. Les cinq heures suivantes ont rendu +0,007 au public (`reports/track2/RC4-revue-critique-reprise.md`, point 4).

---

## 8. Ce qui est original chez nous

D'abord ce qui ne l'est pas : la charpente (beaucoup de rabatteurs, un juge à arbres, une moyenne de juges) est celle des gagnants du RecSys Challenge 2018 de Spotify et des concours Kaggle OTTO et H&M. Nous l'avons reprise exprès (`reports/track2/X9-techniques-non-tentees.md`). Ce qui nous distingue :

- **Un examen blanc qui prédit le classement.** Découpe qui imite les six scénarios et la forme du vrai test, chasse aux fuites, validation adverse, intervalles à 95 % sur chaque gain, second examen V2 tenu à l'écart. Résultat : un écart local-public stable (+0,003 à +0,006, toujours dans le même sens), et un choix final qui ne dépend pas du tirage public (§3).
- **Un diagnostic chiffré de ce qui reste.** On sait que le tri parfait de nos candidats vaudrait 0,541, que plus de la moitié des morceaux cachés manquent aux candidats, et dans quels groupes de playlists sont les points : par exemple les longues playlists de tubes (9 % du test, 0,035 point en jeu) ou les playlists françaises, les moins bien servies (0,155 contre 0,222 pour le Brésil) (`reports/track2/S1-carte-des-points.md` ; `reports/track2/Y2-autopsie-du-tri.md`, §4).
- **Une découverte sur le test lui-même** : il est trié par nombre d'albums distincts, et la place dans le fichier devient une information utile (`reports/track2/R-radiographie.md`).
- **Des titres regroupés par les données.** « soirée », « Soirée !!! » et « soirees » deviennent une même étiquette, mais deux titres ne fusionnent que si leurs playlists contiennent les mêmes morceaux. Cette règle refuse « eletro » (Brésil) avec « electro » (France), et « antiguas » (espagnol) avec « antigas » (portugais) : la langue coupe les familles (`reports/track2/T-etiquettes.md`, §3).
- **La façon de travailler.** Quatre machines pilotées par des agents Claude Code à travers des tickets GitHub ; 72 rapports, chacun écrit pour une décision précise ; 418 lignes au journal des essais, où le gain attendu est souvent écrit avant la mesure, avec une porte fixée d'avance (`reports/track2/` ; journal `experiences.jsonl`). Les échecs sont mesurés et gardés, ce qui permet de dire au jury pourquoi on n'a pas fait telle chose.

---

## 9. Vingt questions probables du jury

**1. Pourquoi pas un LLM ?**
On l'a essayé trois fois. Des agents Claude qui lisent la playlist comme un humain : +0,0000, et tout poids qu'on leur donne fait baisser le score. Les connaissances d'un LLM sur les artistes : +0,0002, dans le bruit. Des agents pour ranger les titres : +0,0006. La raison : un LLM parie sur les artistes typiques d'un genre, alors que les playlists voisines disent ce que les gens mettent vraiment. Deezer fait pareil en production avec Text2Playlist : le LLM n'y sort que des étiquettes, le filtrage collaboratif choisit les morceaux (`etat/titres.md` ; `K0-connaissances-du-modele.md` ; `N-llm-pour-les-titres.md`, §1).

**2. Comment évitez-vous le surapprentissage ?**
Quatre garde-fous. Tous les réglages se font sur V ; V2 n'est regardé qu'une fois par modèle. Chaque gain est vérifié sur les deux moitiés de V, avec un intervalle à 95 %. Le seuil d'adoption est écrit avant la mesure. Et la validation adverse vérifie que nos variables ont le même aspect sur V et sur le test (§3).

**3. Quelles données externes ?**
Un jeu public CC0 de 16 439 playlists Deezer sur Hugging Face, l'API publique de Deezer (artistes, albums, genres, playlists éditoriales, jamais de playlist d'utilisateur), des genres Spotify et les classements SNEP. Seul le premier est vraiment branché, et il rapporte moins d'un point de rappel (§6).

**4. Qu'est-ce qui ne marche pas ?**
On ne retrouve qu'un peu moins d'un morceau caché sur cinq. Plus de la moitié des morceaux cachés ne sont proposés par aucune de nos sources. La cause principale : la suite de la playlist change de scène (d'autres artistes, une autre époque, une autre langue) que le début n'annonce presque pas (`BLO1-pourquoi-des-blocages.md`). Les modèles neuronaux plus ambitieux (encodeur séquentiel, juge à attention) n'ont rien ajouté. « Titre seul » plafonne vers 0,10 (§5).

**5. Ça sert à quoi pour Deezer ?**
C'est le bouton « compléter ma playlist ». On sait aussi où Deezer est mal servi par ce genre de modèle : les playlists françaises sont les moins bien complétées (0,155 contre 0,222 pour le Brésil), dès les candidats (`Y2-autopsie-du-tri.md`, §4).

**6. Pourquoi deux étapes au lieu d'un seul modèle ?**
Le catalogue compte 8,3 millions de morceaux. On ne peut pas noter finement chaque morceau pour chaque playlist. Les rabatteurs, rapides, réduisent à environ 1 300 candidats ; le juge, plus lent, les classe. C'est la recette des gagnants de 2018 et d'OTTO (`X9-techniques-non-tentees.md`).

**7. Pourquoi LightGBM et pas un réseau de neurones pour trier ?**
On a essayé un juge à attention sur carte graphique : +0,0001. Les arbres gèrent bien des variables d'échelles très différentes, apprennent vite sur des millions de lignes et tournent sur un portable (`GPU1-trieur-par-liste.md`).

**8. Vous avez combien d'écart avec le premier ?**
0,001 au public. Le bruit du tirage public est de ± 0,0015 entre deux modèles : on est à égalité. Le classement final se fait sur une autre partie du test (§3).

**9. Pourquoi votre score local est-il plus bas que le public ?**
Sur nos dépôts sans fuite, le public est de +0,003 à +0,006 au-dessus du local, toujours dans le même sens. C'est l'ordre du bruit du tirage public (± 0,004) ; la cause exacte n'est pas établie. Le seul dépôt où le public était en dessous (−0,003) contenait une fuite, corrigée ensuite (§3).

**10. C'est quoi une fuite, et vous en avez eu ?**
Un indice sur la réponse qui existe dans l'examen blanc et pas dans le test. Oui, au moins quatre, toutes corrigées. La plus grosse gonflait notre note de 0,0054 (§3).

**11. Combien vaut un tri parfait ?**
0,541 avec nos candidats actuels, contre 0,201 pour notre juge. C'est un plafond théorique : il faudrait connaître la réponse. Les meilleurs essais pour se rapprocher rendent quelques millièmes (`etat/candidats.md` ; `Y2-autopsie-du-tri.md`).

**12. Qu'est-ce qui marche le mieux, seul ?**
Les playlists jumelles (`voisins`) : 0,170 sur V, 0,176 au public, déjà cinq fois la référence. Tout le reste ajoute +0,030 (§4).

**13. Et le scénario « titre seul » ?**
0,10 environ. On compte les morceaux des playlists qui portent le même titre ou un titre voisin. Les gagnants de 2018 étaient au même niveau relatif (`RC3-blocage-titre-seul.md`).

**14. Utilisez-vous l'ordre des morceaux ?**
Oui : deux sources le lisent (`suites`, `jumeaux`) et le juge a des variables d'ordre. Une méthode d'ordre de plus pour « titre + 10 » n'a rendu que +0,0002 : le signal d'ordre ne renseigne que sur les 10 à 15 morceaux qui suivent, alors qu'une playlist en cache 53 en médiane (`W3-titre-plus-10.md`).

**15. Utilisez-vous les vecteurs audio ?**
Comme variable du juge (ressemblance audio au centre de la playlist). À rang égal, l'audio ne sépare pas les bons des mauvais candidats : entre 0,497 et 0,503 (`E3-geometrie-des-vecteurs.md`).

**16. Avez-vous un modèle appris sur les playlists, ou juste des comptages ?**
Les deux. Le modèle à deux tours d'Ethan, un réseau appris sur nos playlists, est la source qui rapporte le plus (+0,0034 à l'entrée). Les factorisations ALS, autre façon d'apprendre les goûts, n'ont pas passé la barre comme source (`RC4-revue-critique-reprise.md`, point 5).

**17. Combien de temps et quelles machines ?**
Un PC portable Windows et trois Mac, du samedi après-midi à la nuit. Le meilleur dépôt se refait en moins d'une minute depuis ce qui est gardé ; la chaîne entière depuis les candidats demande plusieurs heures et jusqu'à 8 Go de mémoire (`track2/README.md`).

**18. Peut-on reproduire votre résultat ?**
Oui pour le fichier : `scripts/reproduire_depot.py --verifier-seulement` le refait octet par octet et le passe au script officiel. Le rejeu complet est écrit mais n'a pas encore tourné de bout en bout (`track2/README.md` ; `reports/track2/R1-hygiene-git.md`).

**19. Le test a-t-il été touché, ou le classement sondé ?**
Non. Aucune recherche des playlists du test sur l'API, aucun fichier fabriqué pour deviner les réponses du classement. Un dépôt par heure au plus, choisi d'après V et V2. Le dépôt de 19 h 45 a servi à vérifier que notre note locale se transpose au public, pas à sonder les réponses (`docs/decisions.md`, 17h15, 18h15 et 19h45).

**20. Qu'est-ce que vous feriez avec un jour de plus ?**
Faire entrer dans le juge les candidats trouvés plus loin (`voisins` jusqu'à 1 000, +3,49 points hors union), mesurer ALS comme variable du juge, et ajouter un juge d'une autre famille (CatBoost) dans la moyenne. Attendu réaliste : quelques millièmes (`X9-techniques-non-tentees.md`).

---

## 10. Glossaire

- **ALS, iALS (factorisation)** : méthode qui donne à chaque playlist et à chaque morceau un petit vecteur de goût, appris pour que « playlist · morceau » soit grand quand le morceau est dans la playlist.
- **AUC** : chance qu'un bon candidat ait une valeur plus haute qu'un mauvais. 0,5 = la variable ne sert à rien. « Dans les tranches » : calculée seulement entre candidats que le juge place au même niveau, pour voir ce qu'elle apporte de neuf.
- **B, V, V2** : nos trois jeux fabriqués à partir de l'entraînement. B pour apprendre (60 000 playlists), V pour régler (14 000), V2 pour le contrôle final (7 000).
- **Caché** : morceau retiré de la playlist, à retrouver.
- **Candidat** : morceau proposé par au moins un rabatteur pour une playlist.
- **Centrer-réduire** : retirer la moyenne et diviser par l'écart-type, pour mettre des notes sur la même échelle.
- **Cosinus** : ressemblance entre deux vecteurs, de −1 à 1.
- **Cooccurrence** : le fait que deux morceaux figurent dans les mêmes playlists.
- **Fuite** : indice sur la réponse présent dans l'examen blanc et absent du vrai test.
- **Hors union (points)** : part des cachés qu'une nouvelle source trouve alors qu'aucune source actuelle ne les trouve.
- **Intervalle à 95 %** : fourchette où tombe le vrai gain 95 fois sur 100.
- **Juge, reclasseur** : le modèle LightGBM qui reclasse les candidats et garde les 50 meilleurs.
- **lambdarank** : façon d'entraîner le juge en comparant les candidats deux à deux dans une même playlist, chaque paire pesée par ce qu'elle change au NDCG.
- **LightGBM** : bibliothèque d'arbres de décision ajoutés un à un, chacun corrigeant les précédents.
- **LLM** : grand modèle de langue, comme Claude.
- **Modèle à deux tours** : réseau de neurones qui résume la playlist d'un côté et le morceau de l'autre, et propose les morceaux dont le résumé colle à celui de la playlist.
- **Moyenne harmonique** : 2ab / (a + b) ; elle tombe vers la plus petite des deux valeurs.
- **NDCG@50** : rappel qui compte plus les bonnes réponses placées en haut de liste.
- **Négatif** : candidat qui n'est pas caché.
- **Porte** : seuil fixé avant une mesure pour décider d'adopter une piste.
- **Rabatteur, source de candidats** : méthode simple qui propose 300 morceaux par playlist.
- **Recall@50 (rappel)** : part des cachés retrouvés parmi nos 50 propositions.
- **`rrf`** : somme des rangs réciproques (1/rang) d'un candidat dans toutes les sources ; un premier tri simple.
- **Second passage** : on compare chaque candidat aux 10 meilleurs candidats du premier tri, au lieu des seuls morceaux visibles.
- **Union** : l'ensemble des candidats de toutes les sources pour une playlist.
- **Validation adverse** : on entraîne un classifieur à distinguer nos données de validation de celles du test ; s'il y arrive, une variable n'a pas le même aspect des deux côtés.
- **Vecteur (embedding)** : liste de nombres qui place un morceau sur une carte, où les morceaux proches se ressemblent.
- **Visible (graine)** : morceau du début de playlist qu'on nous donne.
- **Vue** : ce que les rabatteurs ont le droit de lire, sans les morceaux cachés de B, V et V2.
