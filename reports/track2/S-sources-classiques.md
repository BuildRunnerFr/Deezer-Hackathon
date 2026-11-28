# S · Sources classiques de candidats : scores et plafonds (track 2)

Session « Candidats », 28 nov. 2026. Tout est mesuré sur la découpe V (14 000 playlists masquées comme le test, proportions du test), avec des modèles qui ne voient que la partie A et la partie visible des playlists masquées. Chaque essai est au journal (`C:\Users\Adem\deezer-cache\journal\experiences.jsonl`, session `candidats` : une ligne « ATTENDU » avant, une ligne de résultat après) ; les mesures complètes sont dans `C:\Users\Adem\deezer-cache\candidats\mesures.jsonl`. V2 n'a pas été regardée.

Lecture des tableaux : `score` = score officiel (moyenne harmonique du NDCG@50 et du Recall@50) ; `r@k` = part des morceaux cachés présents dans les k premiers candidats ; `pl@k` = le Recall@50 qu'un classement parfait de ces k candidats donnerait. Une source « rabat » des candidats : ce qu'aucune source n'a rabattu est perdu.

## 1. En une image

Six rabatteurs, du plus fort au plus faible quand ils travaillent seuls :

| Source | Idée | Score sur V (fichier écrit) | r@300 | Durée sur V |
|---|---|---|---|---|
| `voisins` (playlists jumelles) | les playlists qui partagent nos morceaux, les rares comptant plus, votent ; les mots du titre servent de faux morceaux | **0,1702** | 0,314 | 27 s |
| `cooc` (morceaux souvent réunis) | les morceaux qui partagent beaucoup de playlists avec les nôtres | 0,1515 | 0,280 | 110 s |
| `album` (album + albums voisins) | le reste des albums entamés, puis des albums qui vont avec | 0,1241 (corrigé ; 0,1250 avec la fuite) | 0,216 | 112 s |
| `suites` (paires ordonnées) | ce qui vient APRÈS nos derniers morceaux dans les autres playlists | 0,1228 | 0,224 | 108 s |
| `artiste` (artiste + artistes voisins) | les autres morceaux des artistes présents, les plus écoutés d'abord | 0,0872 (corrigé ; 0,0875 avec la fuite) | 0,194 | 38 s |
| `jumeaux` (même début) | les playlists qui commencent par les mêmes morceaux dans le même ordre : on recopie leur suite | 0,0623 | 0,095 | 11 s |
| morceaux populaires (repère) | les 50 morceaux les plus fréquents | 0,0114 | – | – |

Les scores de ce tableau sont ceux des fichiers de candidats écrits (réglages finaux, cooccurrence avec b par scénario, artiste et album avec la popularité Deezer). Les tableaux du §2 viennent des grilles : cooccurrence avec b = 0,2 partout (0,1501), album et artiste sans popularité Deezer (0,1241 et 0,0873).

Classement public le 28 nov. à 13h30 : 0,180 et 0,172.

## 2. Tableaux par source et par scénario

**Playlists jumelles (`voisins`)** : score 0,1702, moitiés de V 0,1729 / 0,1676

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,170 | 0,206 | 0,145 | 0,145 | 0,205 | 0,314 | 0,202 | 0,301 |
| titre seul | 0,078 | 0,100 | 0,064 | 0,064 | 0,094 | 0,156 | 0,093 | 0,152 |
| titre + 1 | 0,148 | 0,190 | 0,122 | 0,122 | 0,174 | 0,272 | 0,172 | 0,263 |
| 5 morceaux | 0,168 | 0,208 | 0,141 | 0,141 | 0,202 | 0,308 | 0,198 | 0,295 |
| 10 morceaux | 0,169 | 0,201 | 0,146 | 0,146 | 0,210 | 0,326 | 0,207 | 0,313 |
| titre + 10 | 0,174 | 0,207 | 0,150 | 0,150 | 0,213 | 0,327 | 0,209 | 0,313 |
| 25 au hasard | 0,272 | 0,333 | 0,230 | 0,230 | 0,310 | 0,447 | 0,304 | 0,423 |

**Morceaux souvent réunis (`cooc`, b = 0,2)** : score 0,1501, moitiés 0,1519 / 0,1483

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,150 | 0,183 | 0,127 | 0,126 | 0,179 | 0,279 | 0,177 | 0,269 |
| titre seul | 0,013 | 0,018 | 0,010 | 0,000 | 0,000 | 0,000 | 0,000 | 0,000 |
| titre + 1 | 0,133 | 0,173 | 0,108 | 0,108 | 0,153 | 0,245 | 0,152 | 0,237 |
| 5 morceaux | 0,159 | 0,199 | 0,132 | 0,132 | 0,188 | 0,293 | 0,185 | 0,282 |
| 10 morceaux | 0,158 | 0,190 | 0,136 | 0,136 | 0,197 | 0,309 | 0,194 | 0,299 |
| titre + 10 | 0,161 | 0,193 | 0,137 | 0,137 | 0,197 | 0,308 | 0,194 | 0,297 |
| 25 au hasard | 0,236 | 0,289 | 0,199 | 0,199 | 0,273 | 0,409 | 0,269 | 0,390 |

Dans le fichier de candidats, « 25 au hasard » garde b = 0,4 (0,250 contre 0,236 avec b = 0,2).

**Paires ordonnées (`suites`, fenêtre 60)** : score 0,1228, moitiés 0,1245 / 0,1210

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,123 | 0,150 | 0,104 | 0,102 | 0,145 | 0,224 | 0,144 | 0,219 |
| titre seul | 0,013 | 0,018 | 0,010 | 0,000 | 0,000 | 0,000 | 0,000 | 0,000 |
| titre + 1 | 0,126 | 0,162 | 0,103 | 0,103 | 0,146 | 0,229 | 0,146 | 0,225 |
| 5 morceaux | 0,151 | 0,189 | 0,126 | 0,126 | 0,179 | 0,275 | 0,178 | 0,268 |
| 10 morceaux | 0,154 | 0,184 | 0,132 | 0,132 | 0,187 | 0,291 | 0,185 | 0,285 |
| titre + 10 | 0,154 | 0,185 | 0,131 | 0,131 | 0,186 | 0,287 | 0,185 | 0,281 |
| 25 au hasard | 0,012 | 0,016 | 0,010 | 0,000 | 0,000 | 0,000 | 0,000 | 0,000 |

**Album + albums voisins (`album`, beta 0,3)** : score 0,1241, moitiés 0,1259 / 0,1223 (mesuré sans la popularité Deezer ; le fichier de candidats l'ajoute, +0,006 mesuré sur l'album seul)

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,124 | 0,151 | 0,105 | 0,104 | 0,146 | 0,215 | 0,145 | 0,211 |
| titre seul | 0,013 | 0,018 | 0,010 | 0,000 | 0,000 | 0,000 | 0,000 | 0,000 |
| titre + 1 | 0,111 | 0,148 | 0,089 | 0,089 | 0,112 | 0,134 | 0,112 | 0,131 |
| 5 morceaux | 0,130 | 0,163 | 0,109 | 0,109 | 0,154 | 0,219 | 0,153 | 0,215 |
| 10 morceaux | 0,126 | 0,151 | 0,109 | 0,109 | 0,154 | 0,238 | 0,153 | 0,234 |
| titre + 10 | 0,129 | 0,153 | 0,111 | 0,111 | 0,158 | 0,239 | 0,157 | 0,235 |
| 25 au hasard | 0,216 | 0,267 | 0,182 | 0,182 | 0,254 | 0,371 | 0,252 | 0,359 |

**Artiste + artistes voisins (`artiste`, beta 0,3)** : score 0,0873, moitiés 0,0874 / 0,0873

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,087 | 0,106 | 0,074 | 0,073 | 0,111 | 0,194 | 0,111 | 0,192 |
| titre seul | 0,013 | 0,018 | 0,010 | 0,000 | 0,000 | 0,000 | 0,000 | 0,000 |
| titre + 1 | 0,093 | 0,120 | 0,076 | 0,076 | 0,111 | 0,179 | 0,111 | 0,178 |
| 5 morceaux | 0,095 | 0,119 | 0,079 | 0,079 | 0,121 | 0,209 | 0,120 | 0,206 |
| 10 morceaux | 0,091 | 0,108 | 0,078 | 0,078 | 0,121 | 0,214 | 0,120 | 0,211 |
| titre + 10 | 0,091 | 0,108 | 0,078 | 0,078 | 0,120 | 0,213 | 0,120 | 0,212 |
| 25 au hasard | 0,127 | 0,159 | 0,106 | 0,106 | 0,156 | 0,272 | 0,156 | 0,267 |

**Même début (`jumeaux`)** : score 0,0623, moitiés 0,0641 / 0,0606. La jumelle exacte seule (tout le début visible identique) fait 0,033 ; les débuts communs de 5, 2 et 1 morceaux apportent le reste.

| scénario | score | NDCG | Recall | r@50 | r@100 | r@300 | pl@100 | pl@300 |
|---|---|---|---|---|---|---|---|---|
| **global** | 0,062 | 0,077 | 0,052 | 0,049 | 0,068 | 0,095 | 0,065 | 0,091 |
| titre + 1 | 0,090 | 0,117 | 0,073 | 0,072 | 0,098 | 0,139 | 0,096 | 0,133 |
| 5 morceaux | 0,078 | 0,097 | 0,065 | 0,064 | 0,087 | 0,122 | 0,083 | 0,116 |
| 10 morceaux | 0,074 | 0,088 | 0,064 | 0,063 | 0,087 | 0,119 | 0,082 | 0,112 |
| titre + 10 | 0,071 | 0,087 | 0,060 | 0,059 | 0,081 | 0,114 | 0,078 | 0,109 |

(Rien sur « titre seul » et « 25 au hasard » : la source a besoin d'un début ordonné.)

## 3. Ce que les grilles ont appris (chaque ligne : attente écrite avant, résultat après)

Règle d'adoption : +0,002 de score, même sens sur les deux moitiés de V, pas de perte sur « titre + 10 ».

- **Playlists jumelles** (23 essais). Départ = réglages du rapport A (poids d'un morceau visible 1 / ((pop − 1)^0,38 + 1), ressemblance au carré). La grille est plate : k = 500 voisines (250 : −0,0012 ; 1 000 : −0,0003 ; 2 000 : −0,0015), rho 0,38 (0,3 : −0,0006 ; 0,45 : −0,0009), puissance 2 (1,5 : −0,0017 ; 2,5 : −0,0019). La variante IDF du rapport D perd 0,0044. Le lissage 50 donne +0,0018 (moitiés +0,0015 / +0,0021) : juste sous le seuil, non adopté ; rien ne s'y ajoute (exposant de longueur 0,4 : −0,0005 par-dessus). **Les mots du titre comme faux morceaux valent +0,0086** (titre seul : 0,013 → 0,078 ; titre + 1 : 0,134 → 0,148), poids 0,3.
- **Cooccurrence** (12 essais). Le poids des playlists longues (gamma) : 0,5 est le bon (0 : −0,0025 ; 1 : −0,0071). **La pénalité des tubes (b) : 0,2 adopté, +0,0049** (0,4 : référence ; 0,6 : −0,041), sauf pour « 25 au hasard ». a = 0,7 : −0,0085 ; puissance 0,6 : −0,0020 ; IDF du morceau visible : −0,0033.
- **Paires ordonnées** (15 essais). De 0,0775 à 0,1228 : pas de pénalité des tubes (b = 0 : +0,0165), fenêtre longue (30 : +0,0064 ; 60 : +0,0022 de plus), les 10 derniers morceaux visibles et non 3 (+0,0041), distance moins pénalisée (delta 0,5 : +0,0042). Donner le même poids aux 10 morceaux visibles ne change rien (−0,0003) : ce qui compte est « ce qui vient après, à moins de 60 rangs », pas « le dernier morceau ».
- **Artiste et album** (22 essais). Seuls, les autres morceaux des artistes visibles font 0,073 et ceux des albums visibles 0,065. Ajouter les groupes « qui vont avec » (noyau de cooccurrence calculé entre artistes ou entre albums) : artiste 0,087 (+0,014), **album 0,124 (+0,059)**. La popularité Deezer (`popularity_rank`) fait entrer des morceaux jamais vus en playlist : +0,002 (artiste), +0,006 (album).
- **Mes attentes ratées** : je donnais l'album à 0,03 – 0,07, il fait 0,124 avec ses voisins ; je donnais les paires ordonnées à 0,08 – 0,12 sur les scénarios ordonnés, elles y font 0,15. Dans les deux cas, la structure « album » des playlists Deezer pèse plus que dans les défis de 2018.

## 4. Les deux questions du plan

**(a) L'ordre compte-t-il ?** Deux réponses, selon la source.
- Pour les sources « en vrac » (jumelles, cooccurrence) : non. Même source, morceaux visibles mélangés : écart 0,0000 [−0,0000 ; +0,0000] sans poids de position (contrôle : la source ignore bien l'ordre). Avec un poids de position (le dernier pèse deux fois le premier), l'ordre réel bat l'ordre mélangé de +0,0016 [+0,0011 ; +0,0020], mais ce poids ne bat pas l'absence de poids : −0,0002 [−0,0006 ; +0,0002]. Même constat sur la cooccurrence (+0,0005, +0,0003, −0,0002 pour trois valeurs). « Les derniers morceaux comptent plus » ne rapporte rien ici.
- Pour une source qui lit l'ordre : oui. « Ce qui vient après les morceaux visibles » fait 0,151 à 0,154 seule sur les quatre scénarios ordonnés (les jumelles : 0,168 à 0,174), sans regarder une seule cooccurrence au sens large, et « même début » retrouve 3 % de playlists recopiées. Ce que cela ajoute une fois mélangé aux autres est chiffré au §5.
- Conséquence pour le pari « modèle de séquence » : la porte d'entrée n'est pas fermée, mais le gain à attendre se lit dans le §5 (gain de l'union), pas dans le score de la source seule.

**(b) Où est le plafond ?** Dans les candidats, pas dans le classement.
- La meilleure source place 14,5 % des morceaux cachés dans ses 50 premiers et 31,4 % dans ses 300 premiers. Un classement parfait de ses 300 candidats donnerait un Recall@50 de 0,30, le double d'aujourd'hui : il y a de la marge de classement, mais elle est bornée par ce 0,30.
- Côté données : 7,2 % des morceaux cachés ne figurent dans aucune playlist vue par les sources (inatteignables sans métadonnées ni vecteurs), 3,8 % dans une seule, 6,7 % dans 2 à 4, 13,9 % dans 5 à 19, 68,4 % dans 20 ou plus. Ces parts ne bougent pas d'un scénario à l'autre.
- « Titre seul » plafonne à 0,19 de rappel sur 300 (source titre) : c'est le scénario le plus pauvre en candidats.

## 5. L'union et le mélange

Union = pour chaque playlist, les candidats de toutes les sources réunis. La source `titre` est celle de la session `t2-titres` (0,0726 seule ; 0,100 sur « titre seul »).

**Correction du 28 nov., 18:05 : fuite dans `album` et `artiste`.** Signalée par `t2-arbitre` : ces deux sources proposaient des morceaux absents de toute playlist de la vue, portés par la popularité Deezer. En validation, un tel morceau n'existe que parce qu'il est caché dans une playlist masquée : 41,2 % (album, 7 642 candidats sur V) et 44,7 % (artiste, 1 855) étaient des cachés, contre 1 à 7 % d'ordinaire. Les dix autres fichiers de V (dont `voisins`, `cooc`, `suites`, `jumeaux`, `titre`) n'en contenaient aucun. Désormais `groupes.py` ne propose que des morceaux vus dans la vue, et `candidats.ecrire(..., compte_vue=...)` refuse tout fichier qui en contiendrait. Les chiffres ci-dessous sont ceux d'après la correction ; ceux d'avant sont entre parenthèses.

**Plafond de l'union des 7 sources sur V** (300 premiers de chacune) : **r@300 = 0,414** (0,419), pl@300 = 0,389 (0,393).

| scénario | r@300 de l'union | r@300 de `voisins` seule |
|---|---|---|
| **global** | **0,414** | 0,314 |
| titre seul | 0,211 | 0,156 |
| titre + 1 | 0,392 | 0,272 |
| 5 morceaux | 0,396 | 0,308 |
| 10 morceaux | 0,416 | 0,326 |
| titre + 10 | 0,435 | 0,327 |
| 25 au hasard | 0,551 | 0,447 |

Lecture : 41,4 % des morceaux cachés sont dans les 300 premiers d'au moins une source ; un classement parfait de ces candidats donnerait un Recall@50 de 0,39, contre 0,145 avec la meilleure source seule.

**Gain marginal** = ce que le rappel@300 de l'union perd quand on retire la source (après correction) :

| source retirée | global | titre seul | titre + 1 | 5 morceaux | 10 morceaux | titre + 10 | 25 au hasard |
|---|---|---|---|---|---|---|---|
| `titre` | +0,019 | +0,055 | +0,031 | 0 | 0 | +0,020 | +0,011 |
| `voisins` | +0,018 | +0,019 | +0,010 | +0,016 | +0,019 | +0,016 | +0,032 |
| `artiste` | +0,015 (+0,015) | 0 | +0,021 | +0,020 | +0,018 | +0,015 | +0,015 |
| `album` | +0,014 (+0,018) | 0 | +0,011 | +0,016 | +0,016 | +0,014 | +0,031 |
| `suites` | +0,007 | 0 | +0,008 | +0,008 | +0,010 | +0,008 | 0 |
| `jumeaux` | +0,005 | 0 | +0,008 | +0,008 | +0,007 | +0,006 | 0 |
| `cooc` | +0,004 | 0 | +0,003 | +0,004 | +0,004 | +0,003 | +0,012 |

Aucune source n'est inutile, mais trois niveaux se voient : `titre`, `voisins`, `artiste` et `album` apportent chacune 1,4 à 2 points que les autres n'ont pas ; les deux sources d'ordre un demi-point chacune ; la cooccurrence presque rien (elle retrouve ce que les playlists jumelles ont déjà), elle vaudra surtout comme variable du reclassement. La fuite gonflait l'album de 0,4 point ; elle ne change pas cet ordre.

**Passer de l'union à 50 propositions.** Additionner les sources ne suffit pas :
- fusion par rangs réciproques sans poids : 0,1673 pour les 7 sources, moins bien que `voisins` seule (0,1702) ;
- somme pondérée de scores normalisés, un jeu de poids pour tout V (jumelles + même début + titre) : 0,1720 au mieux (+0,0017) ;
- poids par scénario réglés sur V, trois sources : **0,1739** (+0,0037, moitiés 0,1765 / 0,1713 contre 0,1729 / 0,1676) ;
- poids par scénario, sept sources (réglage arrêté après quatre scénarios sur six, pour libérer la machine) : titre seul 0,1004 (source `titre` seule ; `voisins` : 0,078) ; titre + 1 : 0,1545 (0,1481) ; 5 morceaux 0,1715 (0,1681) ; 10 morceaux 0,1740 (0,1693). Soit +0,003 à +0,006 par scénario, optimiste puisque réglé et mesuré sur V.

Le gros du plafond (0,39) reste donc à prendre par un reclassement appris : c'est le travail de la session `t2-arbitre`, qui annonce 0,1821 sur V en croisé avec deux de ces sources seulement.

## 6. Fichiers

- Candidats au format commun (`reports/track2/FORMAT-candidats.md`) : `C:\Users\Adem\deezer-cache\candidats\<decoupe>\<source>.parquet`, sources `voisins`, `cooc`, `suites`, `jumeaux`, `artiste`, `album`. Écrits le 28 nov. pour les cinq découpes (V, V2, B, test, controles), fin à 16:59 ; les 30 fichiers ont été relus et contrôlés (types, rang de 1 à 300, aucun doublon). Contrôle de cohérence sur B : `voisins` 0,1707 et `album` 0,1245, comme sur V. Chaque parquet a son `<source>.json` (réglages, heure, nombre de lignes).
- Dépôts (rien n'a été déposé par cette session) : `C:\Users\Adem\deezer-cache\soumissions\`. De cette session, un fichier par source, chacun avec sa variante `-avec-controles` (7 128 playlists) : `1439-voisins.csv` (**0,1702 sur V**), `1608-cooc.csv` (0,1515), `1608-album.csv` (0,1250, avec la fuite), `1608-suites.csv` (0,1228), `1608-artiste.csv` (0,0875, avec la fuite), `1608-jumeaux.csv` (0,0623). Les `1608-*.csv` ont été supprimés à 17:02 sur demande (seul le fichier du reclasseur est déposé). Tous validés par `banc.soumission.valider` ; `1439-voisins.csv` l'a été une seconde fois contre le parquet de test d'origine. Pour le test, le modèle voit tout l'entraînement plus la partie visible des 7 000 playlists du test.
- Code : `track2/src/banc/candidats.py` (format, mesures, fusions), `track2/src/banc/modeles/` (`voisins_playlists.py`, `cooccurrence.py`, `suites.py`, `groupes.py`, `jumeaux.py`, `mots_titre.py`, `creux.py`, `lancer.py`, `etapes.py`). Tout tourne en `numpy` + `scipy.sparse`, sans matrice dense, sous 2,5 Go.
- Refaire une mesure : `track2\.venv\Scripts\python.exe -m banc.modeles.lancer grille-voisins V` (ou `grille-cooc`, `suites`, `groupes V album`, `ordre`, `froid`, `mesurer V --sources=voisins,cooc`, `melange V --sources=...`).

## 7. Limites

- Les réglages par scénario (cooccurrence b, poids du mélange) sont choisis et mesurés sur la même découpe V : chiffres un peu flatteurs. V2 n'a pas été regardée par cette session ; c'est à elle de confirmer.
- 300 candidats par source : le rappel monte encore entre 100 et 300 (0,205 → 0,314 pour les jumelles) ; aller à 500 ou 1 000 n'a pas été essayé.
- Non fait : les doublons d'enregistrement (même œuvre sous deux identifiants), une source par vecteurs Deezer (autre session), un réglage des paires ordonnées par scénario, la variante BM25 de la cooccurrence.
- Machine : 0,6 à 3 Go de mémoire libres pendant tout le travail, deux places « travail lourd » pour quatre sessions ; chaque étape a attendu 5 à 10 minutes.
