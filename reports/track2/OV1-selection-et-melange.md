# OV1 · Audit de surapprentissage, volet 1 : choix des modèles et des poids du mélange

29 nov. 2026, rapport écrit entre 07h15 et 08h45. Décision qu'il débloque : quel fichier marquer « Retenue », avec quels poids, pour le classement final (calculé sur la partie du test que le classement public ne montre pas).

## SECTION_RESUME

## Lexique (chaque terme une fois)
- **Surapprentissage** : se régler si bien sur un examen blanc qu'on apprend son bruit ; la note de cet examen monte, celle du vrai test ne suit pas.
- **V, V2** : deux examens blancs tirés de l'entraînement (14 000 et 7 000 playlists), fabriqués comme le test. **V pair / V impair** : les playlists de V de numéro pair ou impair.
- **Mélange** : moyenne pondérée des notes de plusieurs juges (reclasseurs), chaque note étant d'abord centrée-réduite dans sa playlist (on retire la moyenne, on divise par l'écart-type).
- **Bootstrap par playlist** : on retire 2 000 fois 7 000 playlists au hasard avec remise et on recalcule le score ; la dispersion des 2 000 scores dit de combien un chiffre peut bouger par simple hasard du tirage. **Intervalle à 95 %** : la fourchette où tombent 95 % de ces tirages.
- **Écart apparié** : la différence entre deux mélanges notés sur les mêmes playlists ; il est bien plus précis que la comparaison de deux scores pris à part.
- **Biais du gagnant** : quand on compare beaucoup de candidats sur le même examen et qu'on garde le meilleur, son score est en moyenne trop haut (il a gagné en partie par chance).
- **Validation croisée** : on règle sur une moitié, on juge sur l'autre, puis l'inverse ; la note de la moitié jugée est honnête.
- **Rang moyen** : au lieu de moyenner les notes, on moyenne la place de chaque morceau dans la liste de chaque juge (201 s'il n'y est pas).

## 1. Où les poids ont été choisis (vérifié dans le code et les journaux)

**Le registre MEL1 dit juste sur l'essentiel : les poids des deux derniers mélanges ont été cherchés sur V pair et jugés sur V impair ; V2 n'a servi qu'à choisir entre mélanges déjà réglés.** Mais ce « seulement » compte : le choix final entre 0613 et 0644 s'est fait sur V2.

| Affirmation | Preuve | Verdict |
|---|---|---|
| `melange_scenarios.py` cherche les poids sur V pair, les juge sur V impair, ne lit pas V2 | code : `pair = np.arange(len(e)) % 2 == 0` (l. 60), groupes de réglage `[pair]` (l. 76), jugement `score(notes, ~pair)` (l. 102) ; seule découpe lue : `candidats.entree("V")` (l. 47) | vrai |
| Poids de `0644` (h12ct 1 / moy789 0,5 / xgb12t 0,25) choisis ainsi | `arbitre\melange_scenarios.json` (06:43:51) = sortie `melange8.txt` de la session « Nouvelles bases » : modèles `[h12ct, moy789, xgb12t, b240c, mini78, cat]`, ligne « commun » 1 / 0,5 / 0,25 / 0 / 0 / 0, V impair 0,2061 contre 0,2049 pour h12ct seul (+0,0012) | vrai |
| Poids de `0613` (1 / xgb12t 0,5 / b240c 0,5) choisis ainsi | `melange7.txt` (05:32) : 5 modèles, ligne « commun » 1 / 0,5 / 0,5 / 0 / 0, V impair 0,2058 (+0,0009). L'ordre des modèles n'y est pas imprimé et le JSON a été réécrit à 06:43 : correspondance tirée de MEL1 | probable |
| Les modèles « final » (appris sur B + V) n'entrent jamais dans un réglage sur V | `melange_scenarios.json` liste `arbitre-h12ct` (B seul), pas `-final` ; le dépôt remplace h12ct par h12ct-final à poids égaux | vrai |
| Les fichiers du test portent bien ces poids | refaits depuis les classements du test : 100 % des cases identiques à `pred_test_final-h12ct-xgb12t-b240c.npy` et `pred_test_final2-h12ct-moy789-xgb.npy` (`d_controle_test.txt`) | vrai |
| Les chiffres V2 annoncés | rejoués : h12ct-final seul **0,20762**, 0613 **0,20823**, 0644 **0,20867**, h12ct (B seul) + xgb12t + b240c 0,20782 ; mes 50 propositions de h12ct-final sont identiques à 100 % à `pred_V2_arbitre-h12ct-final.npy` (`a_reproduire.txt`) | vrai |
| Choix faits en regardant V2 | MEL1 l'écrit lui-même : `d12` retiré après V2 (0059), poids de 0,25 ou moins retirés ou arrondis « en regardant V2 », 2 regards pour départager des variantes, et le choix du fichier à déposer (règle « +0,001 sur V2 ») | vrai, et c'est le point faible |
| « 13 regards sur V2 » de la session « Nouvelles bases » | `data\_scratch\p1\note_v2.py` imprime sa note sans l'écrire au journal `deezer-cache\journal\experiences.jsonl` (17 notes V2 en tout, aucune de cette session) | invérifiable |

Ce que les autres scripts font :
- `arbitre_moyenne.py` ne cherche aucun poids (poids égaux) mais note **toutes** les combinaisons de 2 modèles et plus sur la découpe demandée : lancé sur V2 (20h53, 21h16, 00h03), chaque appel fait 3 regards d'un coup.
- `depot_moyenne.py` applique des poids donnés au test, sans rien noter. `arbitre_final.py` note V2 une fois par modèle final et le compare à d'autres modèles déjà vus.
- `arbitre_melange.py` et `arbitre_depot_melange.py` (28 nov., 15h) mélangeaient des sources (voisins, jumeaux, titre) avec des poids croisés sur les moitiés de V ; ils ne touchent plus le fichier final.

Petites fuites de réglage en amont, sans gravité mesurable :
- Le nombre d'arbres de `h12ct` (1 400) a été lu sur V entier, moitié impaire comprise (`arbitre_capacite.py` l. 103-106 ; `journal_h12ct.txt`). La courbe monte encore à 1 400 (0,2074 → 0,2076) : le choix revient à « le plus grand essayé », le gain volé à V impair est minime.
- `xgb12t` : 3 000 arbres, le maximum appris, meilleur sur V pair (`XGB1`, l. 73). `moy789` : nombre d'arbres lu sur V pair par le Mac d'Ethan (ticket #21, non relu ici). Conséquence : pendant la recherche des poids sur V pair, `moy789` et `xgb12t` sont un peu flattés ; V impair et V2 restent propres pour eux.

## 2. Combien de candidats ont été comparés sur V2, et de combien le meilleur est gonflé

SECTION_2

## 3. Validation croisée des poids sur les moitiés de V2

SECTION_3

## 4. Les deux examens honnêtes réunis : V impair et V2

SECTION_4

## 5. Recommandation

SECTION_5

## 6. Ce qui n'est pas vérifié

SECTION_6

## Rejouer
Tous les scripts sont dans `E:\Hack Deezer\data\_scratch\overfit\ov1\` ; ils ne lisent que les classements déjà écrits et n'écrivent que dans ce dossier. Lancer depuis ce dossier :
```
set POLARS_MAX_THREADS=2
"E:\Hack Deezer\track2\.venv\Scripts\python.exe" -I -X utf8 a_reproduire.py      > a_reproduire.txt
"E:\Hack Deezer\track2\.venv\Scripts\python.exe" -I -X utf8 b_c_v2.py            > b_c_v2.txt
"E:\Hack Deezer\track2\.venv\Scripts\python.exe" -I -X utf8 d_controle_test.py   > d_controle_test.txt
"E:\Hack Deezer\track2\.venv\Scripts\python.exe" -I -X utf8 e_v_impair_v2.py     > e_v_impair_v2.txt
```
Pic de mémoire mesuré : environ 300 Mo par script (une découpe à la fois).
