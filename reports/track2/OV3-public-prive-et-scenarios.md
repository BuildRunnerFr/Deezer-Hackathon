# OV3 · Classement public contre classement final, et composition du test

Audit de surapprentissage, volet 3. 29 nov. 2026, 07h10 à 07h40. Décision débloquée : peut-on se fier aux écarts de quelques millièmes vus au public, et quelle règle suivre pour l'étoile « Retenue » avant 12h00.

## Réponse courte
- **Entre deux de nos fichiers proches, le public dit le bon ordre dès qu'il affiche 1 millième d'écart, mais une égalité affichée ne dit rien.** Avec une partie publique de 30 %, un vrai gain de +0,0004 (0644 contre 0613) s'affiche comme une égalité 56 fois sur 100 et comme une perte 1 fois sur 1 000.
- **Entre deux équipes, un écart public de 0,001 ne tient au final qu'environ 2 fois sur 3.** Il faut 0,004 pour en être presque sûr.
- **Le test a la même composition que V2** : mêmes effectifs par scénario, mêmes marchés et mêmes types de playlists à la précision de la mesure. Repondérer V2 sur le test ne change pas l'ordre des trois meilleurs fichiers.
- **La partie publique n'est pas un bloc du fichier** : aucun bloc contigu ne reproduit à la fois le NDCG et le Recall publics. Ce qui gagne au public gagne donc au final, pour nos fichiers.
- **Un risque moyen** : depuis 19h45, nos gains locaux ne passent qu'à 70 % environ au public (+0,006 au public pour +0,0084 sur V2, z = −2,5). C'est probablement un léger décalage entre V2 et le test, pas une erreur d'ordre : le gain est positif dans toutes les strates mesurées.
- **Recommandation** : garder l'étoile sur le meilleur fichier de V2. Aujourd'hui c'est `0644-final2-h12ct-moy789-xgb.csv`, sauf si son score public s'affiche **0,209 ou moins**. Mettre l'étoile à la main : le site retient seul le meilleur score public, et à égalité il peut garder 0613.

## Repères
- **V2** : 7 000 playlists d'entraînement coupées comme le test, rangées dans le même ordre (par nombre d'albums), jamais apprises par aucun modèle final. C'est le seul juge propre de `h12ct-final`, qui a appris sur B + V.
- **Partie publique** : la part du test qui note chaque dépôt sur le site. Sa taille n'est pas publiée ; on teste 20 %, 30 % et 50 %. Le **final** est noté sur le reste.
- **Écart apparié** : la différence entre deux fichiers notés sur les mêmes playlists. Comme les deux fichiers réussissent et ratent souvent les mêmes playlists, ce bruit est bien plus petit que celui d'un score seul.
- **σ** (écart-type) : la taille typique du bruit ; deux σ laissent environ 5 % de chances au hasard. **z** = écart observé divisé par σ.
- **Arrondi** : le site affiche trois décimales. La différence de deux arrondis ajoute un bruit de σ = 0,00041.
- Scripts et sorties : `E:\Hack Deezer\data\_scratch\overfit\ov3\`. Pour rejouer, depuis ce dossier : `$env:POLARS_MAX_THREADS=2; & "E:\Hack Deezer\track2\.venv\Scripts\python.exe" -I -X utf8 <script>.py > <script>.txt`. Les quatre scripts prennent moins d'une minute et moins de 300 Mo de mémoire. Aucun ne lit les morceaux cachés du test ni le site du concours.

## 1. Historique : l'écart local → public est-il stable ?
Les scores V2 sont tous rejoués à la quatrième décimale près (`notes_v2.txt` ; `gains.txt` pour `voisins`).

| Dépôt | V2 | Public | Public − V2 : score / NDCG / Recall |
|---|---|---|---|
| 14h52 `1439-voisins` | 0,1702 | 0,176 | +0,0058 / · / · |
| 19h45 `1838-arbitre-d12r` | 0,1998 | 0,204 (0,246 ; 0,174) | +0,0042 / +0,0017 / +0,0050 |
| 21h53 `2128-arbitre-final+f12` | 0,2026 | 0,206 (0,249 ; 0,176) | +0,0034 / +0,0016 / +0,0045 |
| 6h37 `0613-final-h12ct-xgb12t-b240c` | 0,2082 | 0,210 (0,254 ; 0,179) | +0,0018 / −0,0004 / +0,0027 |
| (7h37 prévu) `0644-final2` | 0,2087 | · | · |

- **Pris un à un, ces écarts sont du bruit** : z de +0,3 à +1,1 pour une partie publique de 20 à 50 % (`analyse.txt` §3).
- **Leur baisse régulière n'en est pas.** Le gain de 19h45 à 6h37 vaut +0,006 au public (entre 0,005 et 0,007 avec l'arrondi) contre +0,0084 sur V2. Il manque 0,0024, pour un bruit de 0,0010 : z = −2,5 à 30 %, −2,2 à 20 %, −3,0 à 50 % (§3). Sur 4 000 parties publiques de 30 % tirées dans V2, le gain le plus bas vaut +0,0063 (`gains.txt` §3). Part du gain local qui passe au public : 95 % de 14h52 à 19h45, 71 % de 19h45 à 21h53, 71 % de 21h53 à 6h37 (calcul sur les lignes du tableau).
- **Ce n'est pas une affaire de strate.** Le gain de 19h45 à 6h37 est positif partout : de +0,0040 (titre seul) à +0,0136 (25 au hasard), de +0,0057 (dernier tiers du fichier) à +0,0116 (premier tiers), de +0,0076 à +0,0117 selon le marché (`gains.txt` §2). Pour qu'il tombe à +0,006, il faudrait une partie publique faite surtout de longues playlists ; leur score est inférieur de 0,05, alors que le public est au-dessus de V2.
- Causes possibles, non tranchées : un décalage des variables entre la validation et le test (la vue de validation a 8,65 % d'occurrences de moins que celle du test, `RN1` ; validation adverse du modèle entier à 0,717 à cause des titres, `AUD1`), ou une règle de longueur du test un peu différente de la nôtre (seuils connus à ±3 et ±4 morceaux près, `R-radiographie.md` §10). Les regards répétés sur V2 ne suffisent pas : leur effet est mesuré à +0,00004 (`AUD1`, point 5).
- **Aucun choix de modèle n'a été fait sur un score public.** Le public a servi deux fois, à bon droit : comme alarme à 16h53 (la fuite a ensuite été prouvée en local, 41 % de cachés parmi les morceaux jamais vus), et comme sonde à un bit à 19h45 (0,204, loin des 0,211 de l'hypothèse « cachés filtrés »). Depuis 0h20, la règle écrite retient le fichier d'après V et V2 (`docs/decisions.md`).

## 2. Bruit du classement public
Méthode : V2 tient le rôle du test (même taille, mêmes proportions). On tire 4 000 fois une partie publique au hasard ; le reste fait le final (`analyse.txt` §1 et §2 ; `ecart_equipes.txt`).

| Partie publique | 20 % (1 400) | 30 % (2 100) | 50 % (3 500) |
|---|---|---|---|
| σ du score public d'un fichier | 0,0048 | 0,0037 | 0,0024 |
| σ de (public − final) d'un fichier | 0,0060 | 0,0052 | 0,0048 |
| σ de l'écart apparié 0644 − 0613 (V2 +0,0004) | 0,0003 | 0,0002 | 0,0001 |
| σ de l'écart apparié 0613 − 1838 (V2 +0,0084) | 0,0008 | 0,0006 | 0,0004 |
| σ de l'écart entre deux systèmes très différents (0613 − `voisins`) | 0,0019 | 0,0014 | 0,0009 |
| σ de (écart public − écart final), systèmes différents | 0,0023 | 0,0020 | 0,0018 |
| 0644 contre 0613, affiché : plus haut / égal / plus bas | 44 / 55 / 0,7 % | 44 / 56 / 0,1 % | 44 / 56 / 0,0 % |

- Avec l'arrondi, le seuil à deux σ entre deux de nos fichiers proches vaut 0,0009 à 0,0012 ; il vaut 0,0011 à 0,0018 face aux fichiers de la veille (§2). En pratique, **1 millième d'écart affiché entre deux de nos fichiers donne presque toujours le bon ordre**, et une égalité affichée est le résultat le plus probable d'un vrai gain de +0,0004.
- **Entre équipes**, les systèmes sont différents : l'écart final s'écarte de l'écart public de σ ≈ 0,0020, arrondi compris. Les chances que l'ordre public tienne au final sont d'environ 69 % pour 0,001 d'écart, 84 % pour 0,002, 93 % pour 0,003 et 98 % pour 0,004. C'est une estimation (Φ(écart / 0,0020), Φ étant la loi normale), pas une mesure. À 6h40, nous et Deezcovery à 0,210, « 12 » et theodoraTEAM à 0,209 : le podium final n'est pas lisible.
- `EXPLIQUE.md` §3 donne « ± 0,0015 » pour l'écart entre deux modèles. Ce chiffre vaut pour des systèmes différents (une autre équipe). Entre nos fichiers successifs, l'écart apparié est 3 à 7 fois plus petit.

## 3. Composition du test face à V2
Les étiquettes sont calculées sur la partie visible seulement (`types_playlist_V2.parquet` et `types_playlist_test.parquet` du cache), et « ± » vaut deux σ (`analyse.txt` §5).
- **Scénarios** : identiques, 702 / 682 / 710 / 722 / 3 500 / 684 des deux côtés.
- **Marchés** (V2 contre test) : fr 40,2 contre 40,4 %, en 24,3 contre 23,2 % (± 1,4), br 15,4 contre 16,0 %, es 11,9 contre 11,6 %, de 4,3 contre 4,4 %, inconnu 3,9 contre 4,4 %. Tous dans le bruit, y compris par moitié de fichier.
- **Types de playlist** : 15 sur 16 dans le bruit ; « calendrier » 1,6 contre 1,1 % (± 0,4), ce qu'on attend du hasard sur 16 comparaisons.
- **Taille** : le nombre d'albums parmi les graines, par dixième du fichier, est le même à ±0,3 près pour 10 graines (3,91 contre 4,20 au premier dixième, 9,04 contre 9,14 au dernier) et à ±0,9 près pour « 25 au hasard », qui ne compte que 20 à 100 playlists par dixième. Les scénarios se répartissent pareil le long du fichier, « 25 au hasard » compris (rare en tête dans les deux).
- **La partie publique n'est pas un bloc contigu** (§4). Le fichier est trié par nombre d'albums : un bloc de 30 % décale le NDCG ou le Recall de plusieurs points, souvent en sens contraires (premier tiers : Recall +0,03 à +0,07 ; milieu : NDCG −0,03 à −0,04 ; fin : NDCG +0,03 et Recall −0,07). Les décalages publics observés sont petits sur les deux à la fois (NDCG +0,0017, Recall +0,0050 pour 1838). Aucun bloc de 20, 30 ou 50 % ne les reproduit. La partie publique est donc répartie dans tout le fichier, ce que RN1 avait trouvé avec `voisins` seul.
- Même si le public était un bloc, l'ordre final tiendrait. Pour chaque bloc, l'écart 0644 − 0613 sur le reste du fichier vaut au moins +0,0002, et 0613 − 0612 au moins +0,0003 (§4). Le seul piège serait inverse : sur un bloc de fin de fichier, 0644 peut paraître sous 0613 (−0,0002) alors qu'il gagne au final.

## 4. V2 repondéré et classement des meilleurs fichiers
- **Repondérer V2** consiste à donner à chaque playlist de V2 un poids tel que ses strates aient les effectifs du test (`analyse.txt` §7). Résultats pour 0612 / 0613 / 0644 :

| Repondération | 0612 `h12ct-final` | 0613 (déposé) | 0644 `final2` | Ordre |
|---|---|---|---|---|
| Aucune | 0,2076 | 0,2082 | 0,2087 | 0644 > 0613 > 0612 |
| Scénario × dixième du fichier | 0,2079 | 0,2085 | 0,2089 | inchangé |
| Scénario × marché | 0,2079 | 0,2086 | 0,2090 | inchangé |
| Scénario × marché × tiers du fichier | 0,2085 | 0,2091 | 0,2096 | inchangé |
| Type de playlist | 0,2076 | 0,2082 | 0,2087 | inchangé |

- **Par strate** (§6) : 0644 − 0613 est positif dans 16 strates sur 18. Les deux exceptions restent dans le bruit : « 10 morceaux » −0,0003 [−0,0011 ; +0,0004] et dernier tiers du fichier −0,0001 [−0,0003 ; +0,0003]. Les gains les plus nets : titre + 10 +0,0005 [+0,0001 ; +0,0009], 5 morceaux +0,0009, tiers central +0,0007 [+0,0003 ; +0,0010]. Pour 0613 − 0612, les gains viennent surtout du marché brésilien (+0,0022) et des « 25 au hasard » (+0,0025).
- **Sur V2 entier** (§8, 4 000 tirages avec remise des playlists) : 0644 − 0613 = +0,0004 [+0,0002 ; +0,0007], σ ≈ 0,0001 ; 0644 est le meilleur des trois dans 99,9 % des tirages. MEL1 situait le bruit de V2 à 0,0005 ; pour deux mélanges aussi proches, il est en fait quatre fois plus petit.
- **Les poids des mélanges ne sont pas appris sur les playlists qui les notent.** Ils sont choisis sur V pair, jugés sur V impair, puis contrôlés une fois sur V2 (MEL1). Pour 0644, la ligne « commun » de `melange_scenarios.json` (h12ct 1 / moy789 0,5 / xgb12t 0,25) fait 0,2061 sur V impair. Les poids par scénario y font 0,2060 et sont écartés, comme dans AUD1. Deux réserves, petites : les modèles des Mac lisent leur nombre d'arbres sur V (V impair un peu optimiste, V2 intact), et V2 a été regardé une fois par mélange retenu (optimisme estimé à 0,0001 au plus, sous l'écart de 0,0004).

## 5. Recommandation : règle de l'étoile « Retenue »
1. **On retient le meilleur fichier sur V2.** Un nouveau fichier ne prend l'étoile que s'il gagne au moins **+0,0003 sur V2** (deux σ appariés), si son jumeau appris sur B seul gagne aussi sur V impair, et s'il passe `depot_final`.
2. **Le public ne sert que de garde-fou.** On revient au fichier précédent seulement si le nouveau s'affiche **au moins 1 millième plus bas**. Une égalité affichée n'est pas un échec : à cause de l'arrondi, c'est le résultat le plus probable. On ne choisit jamais entre plusieurs fichiers d'après leur score public.
3. **Pour 0644 à 7h37** : à 0,210 ou 0,211, il prend l'étoile, à poser à la main (« Retenir cette soumission »). D'après `DEPOT.md`, le site retient seul le meilleur score public, et à égalité il peut garder 0613. À 0,209 ou moins, on garde 0613 : ce résultat a au plus 1 % de chances si le gain est réel (0,1 à 0,7 % au tirage, §1 de `analyse.txt`), et signalerait qu'il ne passe pas au test.
4. **Avant 12h00**, vérifier sur « Mon équipe » le nom du fichier sous l'étoile.
5. **Pour les dépôts de 8h37 à 11h30** : un gain V2 de moins de +0,0015 se lira le plus souvent comme une égalité au public, puisque seuls 70 % du gain local y passent. Ce n'est pas une raison de le refuser si la règle 1 est remplie.

## Limites
- La taille de la partie publique est inconnue ; les conclusions tiennent de 20 à 50 %.
- Le modèle de bruit suppose que le test se comporte comme V2. Le manque de 30 % sur les gains (§1) montre que ce n'est vrai qu'à peu près : les probabilités d'inversion données ici sont des bornes basses.
- Les étiquettes de marché et de type viennent d'un calcul antérieur sur la partie visible (`types_playlist_*`), non revérifié ici.
- La composante qui transmet mal son gain (pile `h12`, données Hugging Face, juges de la nuit, réapprentissage sur B + V) n'est pas isolée : il faudrait un dépôt par composante, ce qui serait justement du surapprentissage du public.
