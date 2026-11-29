# OV1 · Audit de surapprentissage, volet 1 : choix des modèles et des poids du mélange

29 nov. 2026, rapport écrit entre 07h15 et 07h35. Décision qu'il débloque : quel fichier marquer « Retenue », avec quels poids, pour le classement final (calculé sur la partie du test que le classement public ne montre pas).

## En une image
On a fait passer une dizaine de copies au même examen blanc (V2) et gardé la meilleure. La crainte : qu'elle ait gagné par chance, comme un élève qui tombe sur la seule question qu'il a révisée. Verdict : pas ici. La copie gagnante, `0644`, gagne dans presque tous les tirages de l'examen, elle gagne aussi sur un second examen qui n'a pas servi au choix (V impair), et ses poids se retrouvent tout seuls quand on les recherche sur l'une ou l'autre moitié de V2.

**Recommandation : marquer « Retenue » `0644-final2-h12ct-moy789-xgb.csv` (h12ct-final 1 / moy789 0,5 / xgb12t 0,25), sans toucher aux poids.** Gain attendu sur la partie cachée face au fichier retenu aujourd'hui (`0613`) : environ **+0,0003**, dans le bon sens environ 95 fois sur 100. Le score V2 annoncé (0,2087) est gonflé de 0,0001 au plus.

## Lexique (chaque terme une fois)
- **Surapprentissage** : se régler si bien sur un examen blanc qu'on apprend son bruit ; la note de cet examen monte, celle du vrai test ne suit pas.
- **V, V2** : deux examens blancs tirés de l'entraînement (14 000 et 7 000 playlists), fabriqués comme le test. **V pair / V impair** : les playlists de V de numéro pair ou impair (7 000 chacune).
- **Juge (reclasseur)** : le modèle qui trie les candidats d'une playlist. **Mélange** : moyenne pondérée des notes de plusieurs juges, chaque note étant d'abord centrée-réduite dans sa playlist (on retire la moyenne, on divise par l'écart-type).
- **Bootstrap par playlist** : on retire 2 000 fois les playlists au hasard avec remise et on recalcule le score ; la dispersion dit de combien un chiffre bouge par simple hasard du tirage. **Intervalle à 95 %** : la fourchette où tombent 95 % de ces tirages.
- **Écart apparié** : la différence entre deux mélanges notés sur les mêmes playlists ; bien plus précis que deux scores pris à part (écart-type 0,0024 pour un score V2 seul, 0,00013 pour l'écart 0644 − 0613).
- **Biais du gagnant** : quand on compare beaucoup de candidats sur le même examen et qu'on garde le meilleur, son score est en moyenne trop haut.
- **Validation croisée** : on règle sur une moitié, on juge sur l'autre, puis l'inverse ; la note de la moitié jugée est honnête.
- **Rang moyen** : au lieu de moyenner les notes, on moyenne la place du morceau dans la liste de chaque juge (201 s'il n'y est pas).

## 1. Où les poids ont été choisis (vérifié dans le code et les journaux)

**Le registre MEL1 dit juste sur l'essentiel : les poids des deux derniers mélanges ont été cherchés sur V pair et jugés sur V impair ; V2 n'a servi qu'à choisir entre mélanges déjà réglés.** Ce choix final entre 0613 et 0644 s'est bien fait sur V2 ; les parties 2 à 4 mesurent ce qu'il coûte.

| Affirmation | Preuve | Verdict |
|---|---|---|
| `melange_scenarios.py` cherche les poids sur V pair, les juge sur V impair, ne lit pas V2 | `pair = np.arange(len(e)) % 2 == 0` (l. 60), réglage sur `[pair]` (l. 76), jugement `score(notes, ~pair)` (l. 102) ; seule découpe lue : `candidats.entree("V")` (l. 47) | vrai |
| Poids de `0644` (h12ct 1 / moy789 0,5 / xgb12t 0,25) choisis ainsi | `arbitre\melange_scenarios.json` (06:43:51) = `melange8.txt` de la session « Nouvelles bases » : modèles `[h12ct, moy789, xgb12t, b240c, mini78, cat]`, ligne « commun » 1 / 0,5 / 0,25 / 0 / 0 / 0, V impair 0,2061 contre 0,2049 pour h12ct seul. Rejoué : **0,20608 contre 0,20490** (`e_v_impair_v2.txt`) | vrai |
| Poids de `0613` (1 / xgb12t 0,5 / b240c 0,5) choisis ainsi | `melange7.txt` (05:32) : ligne « commun » 1 / 0,5 / 0,5 / 0 / 0, V impair 0,2058 ; rejoué **0,20583**. L'ordre des modèles n'y est pas imprimé (JSON réécrit à 06:43) : correspondance par MEL1 et par le chiffre rejoué | vrai |
| Les modèles « final » (appris sur B + V) n'entrent dans aucun réglage sur V | `melange_scenarios.json` liste `arbitre-h12ct` (B seul) ; le dépôt remplace h12ct par h12ct-final au même poids | vrai |
| Les fichiers du test portent ces poids | refaits depuis les classements du test : 100 % des cases identiques à `pred_test_final-h12ct-xgb12t-b240c.npy` et `pred_test_final2-h12ct-moy789-xgb.npy` (`d_controle_test.txt`) | vrai |
| Chiffres V2 annoncés | rejoués : h12ct-final seul **0,20762**, 0613 **0,20823**, 0644 **0,20867** ; mes 50 propositions de h12ct-final sont identiques à 100 % à `pred_V2_arbitre-h12ct-final.npy` (`a_reproduire.txt`) | vrai |
| Choix faits en regardant V2 | MEL1 l'écrit : `d12` retiré après V2, poids de 0,25 ou moins retirés ou arrondis « en regardant V2 », 2 regards pour départager des variantes, et le choix du fichier à déposer (règle « +0,001 sur V2 ») | vrai |
| « 13 regards sur V2 » de « Nouvelles bases » | `data\_scratch\p1\note_v2.py` imprime sa note sans l'écrire au journal `deezer-cache\journal\experiences.jsonl` | invérifiable |

Les autres scripts :
- `arbitre_moyenne.py` ne cherche aucun poids (poids égaux) mais note toutes les combinaisons de 2 modèles et plus sur la découpe demandée : lancé sur V2 (20h53, 21h16, 00h03), chaque appel fait 3 regards d'un coup.
- `depot_moyenne.py` applique au test des poids donnés, sans rien noter. `arbitre_final.py` note V2 une fois par modèle final.
- `arbitre_melange.py` et `arbitre_depot_melange.py` (28 nov., 15h) mélangeaient des sources (voisins, jumeaux, titre) ; ils n'entrent plus dans le fichier final.

Réglages en amont, sans effet mesurable sur le choix :
- Le nombre d'arbres de `h12ct` (1 400) a été lu sur V entier, moitié impaire comprise (`arbitre_capacite.py` l. 103-106, `journal_h12ct.txt`). La courbe monte encore à 1 400 : c'est « le plus grand essayé », presque rien de volé à V impair.
- `xgb12t` : 3 000 arbres, le maximum appris, meilleur sur V pair (`XGB1`, l. 73). `moy789` : nombre d'arbres lu sur V pair par le Mac d'Ethan (ticket #21, non relu ici). Pendant la recherche des poids sur V pair, ces deux juges sont donc un peu flattés ; V impair et V2 restent propres pour eux, et la partie 3 montre que V2 retrouve les mêmes poids.

## 2. Combien de candidats sur V2, et de combien le meilleur est gonflé

**Regards sur V2 cette nuit : au moins 34.** 17 notes au journal `experiences.jsonl` (1 de la session Titres, 16 de l'Arbitre, dont h12ct-final à 06:12) ; 3 lignes « seul » imprimées par `arbitre_moyenne.py` sans journal (AUD1) ; 13 de « Nouvelles bases » (MEL1, invérifiable) ; h12ct (B seul) à 0,2070 (`etat/arbitre.md`, l. 20). Non comptés : le Mac mini (`mac_mini_m1.py`) et le modèle `h12ct-final2` en cours d'apprentissage depuis 06:40 (`journal_final2.txt`), qui fera un regard de plus.

Seuls comptent pour le biais les candidats proches du gagnant. Ceux d'avant 06h (0,2068 et moins) sont à plus de 0,0018 : ils ne gagnent jamais.

**Les meilleurs candidats sur V2** (écart apparié contre 0613, bootstrap de 2 000 tirages, `b_c_v2.txt` ; intervalles des scores eux-mêmes, `g_intervalles.txt`) :

| Candidat | V2 [95 %] | écart contre 0613 [95 %] | moitié paire / impaire |
|---|---|---|---|
| **0644** h12ct-final 1 / moy789 0,5 / xgb12t 0,25 | **0,20867** [0,2040 ; 0,2135] | **+0,00044 [+0,00018 ; +0,00070]** | 0,20893 / 0,20841 |
| final 1 / moy789 0,5 | 0,20858 | +0,00034 [+0,00001 ; +0,00067] | 0,20883 / 0,20832 |
| final 1 / moy789 0,5 / xgb12t 0,5 | 0,20857 | +0,00033 [+0,00009 ; +0,00057] | 0,20888 / 0,20825 |
| final 1 / moy789 0,5 / xgb12t 0,25 / b240c 0,25 | 0,20856 | +0,00033 [+0,00007 ; +0,00060] | 0,20867 / 0,20845 |
| **0613** (retenu, déposé 6h37) | 0,20823 [0,2035 ; 0,2128] | 0 | 0,20837 / 0,20810 |
| h12ct (B seul) + xgb12t + b240c | 0,20782 | −0,00042 | |
| h12ct-final seul | 0,20762 [0,2029 ; 0,2121] | −0,00062 | |

L'intervalle d'un score seul (± 0,0047) est dix fois plus large que celui d'un écart apparié : seuls les écarts appariés départagent ces fichiers.

**Biais du gagnant** (on refait le choix « le meilleur sur V2 » dans chaque tirage bootstrap et on regarde de combien son score du tirage dépasse son score réel ; `b_c_v2.txt`, `f_biais_et_accord.txt`) :
- Dernier tour, 5 candidats (final seul, h12ct seul, 0613, son jumeau B seul, 0644) : **+0,00000**. 0644 gagne 99,9 % des tirages. Méthode d'AUD1 (choisir sur une moitié tirée au hasard, lire le gain apparié sur l'autre) : −0,00001.
- Élargi à 9 candidats (les 4 variantes de poids ci-dessus en plus) : **+0,00007** ; méthode d'AUD1 +0,00012 à 3 500 playlists, soit environ +0,00008 à 7 000. 0644 ne gagne plus que 60 % des tirages, mais les variantes qui le battent par chance ont presque le même score.
- **Le 0,2087 annoncé vaut donc environ 0,2086 une fois le biais retiré.** L'écart 0644 − 0613 est quatre fois plus grand que ce biais.

Par scénario, 0644 bat 0613 partout sauf « 10 morceaux » (−0,0003 sur 722 playlists, dans le bruit) : titre + 10 +0,0005, 5 morceaux +0,0009, 25 au hasard +0,0008.

## 3. Validation croisée des poids sur les moitiés de V2

Même recherche que `melange_scenarios.py` (grille 0 ; 0,25 ; 0,5 ; 1 ; 1,5 ; 2, deux passes, h12ct-final fixé à 1), mêmes 6 juges, mais réglée sur une moitié de V2 et jugée sur l'autre (`b_c_v2.txt`, partie C).

| Réglé sur | Poids trouvés (final / moy789 / xgb12t / b240c / mini78 / cat) | Jugé sur l'autre moitié | contre 0644 sur cette moitié |
|---|---|---|---|
| V pair (cette nuit) | 1 / 0,5 / 0,25 / 0 / 0 / 0 | = 0644 | 0 |
| V2 pair | **1 / 0,5 / 0,25 / 0 / 0 / 0** | 0,20841 (impaires) | +0,00000 (mêmes poids) |
| V2 impair | 1 / 0,5 / 0,25 / **0,25** / 0 / 0 | 0,20867 (paires) | −0,00026 [−0,00056 ; +0,00007] |
| V2 pair, poids par scénario | 36 poids | 0,20827 | −0,00015 [−0,00045 ; +0,00016] |
| V2 impair, poids par scénario | 36 poids | 0,20862 | −0,00030 [−0,00072 ; +0,00011] |

- **Trois réglages faits sur trois moitiés différentes (V pair, V2 pair, V2 impair) tombent sur les mêmes poids, à un poids de 0,25 près.** Les poids de 0644 ne sont pas un accident de V pair.
- **Les poids par scénario perdent** (−0,00015 et −0,00030), comme AUD1 l'avait mesuré sur V (−0,00015). Ne pas y revenir.

**Poids simples, notés sur les deux examens honnêtes** (V impair avec le jumeau h12ct, V2 avec h12ct-final ; aucun de ces poids n'a été réglé sur ces playlists ; `e_v_impair_v2.txt`) :

| Schéma | V impair | V2 | écart contre 0644, moyenne des deux [95 %] |
|---|---|---|---|
| 0644 (1 / 0,5 / 0,25) | 0,20608 | 0,20867 | 0 |
| juge, moy789, xgb12t à poids égaux | 0,20603 | 0,20833 | −0,00020 [−0,00038 ; −0,00002] |
| rang moyen des 3 mêmes | 0,20575 | 0,20793 | −0,00053 [−0,00075 ; −0,00032] |
| 4 juges à poids égaux (+ b240c) | 0,20579 | 0,20792 | −0,00052 |
| 6 juges à poids égaux | 0,20471 | 0,20688 | −0,00158 |
| rang moyen des 6 | 0,20473 | 0,20657 | −0,00172 |
| 0613 (1 / xgb12t 0,5 / b240c 0,5) | 0,20583 | 0,20823 | −0,00034 [−0,00055 ; −0,00015] |
| juge seul | 0,20490 | 0,20762 | −0,00112 |

Les poids simples ne sont pas plus sûrs ici : ils perdent sur les deux examens. Le juge principal doit peser plus que les autres, et `mini78`, `cat` font baisser le mélange.

## 4. Les deux examens honnêtes réunis : V impair et V2

- **0644 − 0613 : V impair +0,00025, V2 +0,00044 ; moyenne des deux +0,00034 [+0,00015 ; +0,00055]**, 0644 meilleur dans 100 % des tirages (`e_v_impair_v2.txt`). V impair n'a servi à aucun choix entre ces deux fichiers : c'est la confirmation la plus propre.
- **Le test se comporte comme V2 pour ces juges.** Morceaux communs dans les 50 premiers, V2 puis test : h12ct-final / moy789 39,58 et 39,74 ; h12ct-final / xgb12t 43,08 et 43,13 ; 0644 / 0613 48,34 et 48,35 (`f_biais_et_accord.txt`). Aucun juge ne change de comportement sur le test (un fichier du Mac mal aligné l'aurait montré).
- **Ce qu'on peut attendre sur la partie cachée** (environ 4 900 playlists si le public en couvre 30 %, hypothèse de RN1) : gain de 0644 sur 0613 d'environ +0,0003 (+0,00034 moins le biais de 0 à 0,0001), avec un écart-type d'environ 0,00019 (bruit du tirage caché 0,00016 et incertitude de l'estimation 0,0001). Il tombe du bon côté environ 95 fois sur 100. Le classement arrondit au millième : +0,0003 ne change l'affichage qu'environ une fois sur trois.

## 5. Recommandation

1. **Fichier à marquer « Retenue » : `C:\Users\Adem\deezer-cache\soumissions\0644-final2-h12ct-moy789-xgb.csv`**, poids h12ct-final 1 / moy789 0,5 / xgb12t 0,25, tels quels. Écart attendu face au mélange annoncé : nul (c'est lui) ; face au fichier retenu aujourd'hui (0613) : environ +0,0003 sur la partie cachée.
   - Le fichier existe déjà et porte ces poids (partie 1). Pour le refabriquer, sans rien noter sur le test, depuis `E:\Hack Deezer\track2` :
     `uv run --no-sync python -X utf8 scripts/depot_moyenne.py final2-h12ct-moy789-xgb arbitre-h12ct-final=1 moy789=0.5 arbitre-xgb12t=0.25`
2. **Ne pas le défaire d'après le score public.** Sur environ 2 100 playlists, l'écart 0644 − 0613 a un écart-type d'environ 0,00024 : le public affichera le plus souvent le même millième, et 0644 plus bas que 0613 environ une fois sur dix, sans que rien soit faux. Seule une chute de 0,002 ou plus signalerait un fichier cassé.
3. **Pas de poids par scénario, pas de « rang moyen », pas de `mini78` ni `cat`** : tous perdent sur les deux examens honnêtes.
4. **Pour tout nouveau mélange avant 11h30** (livraisons des Mac, `h12ct-final2`) : régler sur V pair avec le jumeau appris sur B seul, juger sur V impair, regarder V2 une seule fois, et n'adopter que si V impair et V2 donnent chacun au moins +0,0003 d'écart apparié contre 0644. Moyenner `h12ct-final` et `h12ct-final2` (même modèle, autre graine) devrait rapporter 0,0001 au plus (écart-type de graine 0,00007, EXPLIQUE §4(d)) : sous la résolution de V2, ce n'est pas un motif de changer de fichier. Écrire chaque regard sur V2 au journal `experiences.jsonl`.

## 6. Ce qui n'est pas vérifié
- Le nombre de regards sur V2 de « Nouvelles bases » (13) et du Mac mini : aucun journal.
- Le nombre d'arbres de `moy789` lu sur V pair : repris de la consigne et de MEL1, ticket #21 non relu.
- La correspondance entre le CSV `0644-…csv` et sa prédiction `pred_test_final2-h12ct-moy789-xgb.npy` : vérifiée par `depot.ecrire` à l'écriture, pas recontrôlée ici. Seule la prédiction a été refaite.
- La taille de la partie publique (30 %) : hypothèse de RN1.
- Ce que vaut V2 pour le test lui-même (écart de corpus de 3,4 %, AUD1) : hors de ce volet.

## Rejouer
Scripts dans `E:\Hack Deezer\data\_scratch\overfit\ov1\`. Ils ne lisent que les classements déjà écrits et n'écrivent que dans ce dossier ; chaque sortie `.txt` est à côté de son script. Depuis ce dossier, en PowerShell :
```
$env:POLARS_MAX_THREADS = 2
$py = "E:\Hack Deezer\track2\.venv\Scripts\python.exe"
& $py -I -X utf8 a_reproduire.py      # chiffres annoncés rejoués, contrôle à l'identique
& $py -I -X utf8 b_c_v2.py            # bootstrap des meilleurs, biais du gagnant, validation croisée V2 (6 min)
& $py -I -X utf8 d_controle_test.py   # les fichiers du test portent les poids annoncés
& $py -I -X utf8 e_v_impair_v2.py     # V impair + V2 réunis, poids simples
& $py -I -X utf8 f_biais_et_accord.py # biais apparié façon AUD1, recouvrement V2 / test
& $py -I -X utf8 g_intervalles.py     # intervalles des scores V2 eux-mêmes
```
Pic de mémoire mesuré : environ 300 Mo par script, une découpe à la fois ; aucun apprentissage, aucun appel au site du concours.
