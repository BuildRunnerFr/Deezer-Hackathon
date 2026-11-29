# MEL1 · Registre des mélanges de la nuit (28-29 nov.)

Pour les vérifications de surapprentissage (OV1 à OV3). Un mélange est une moyenne pondérée des scores de plusieurs reclasseurs, chacun ramené à la même échelle dans chaque playlist (centré-réduit). Code : `track2/scripts/arbitre_moyenne.py` (calcul), `track2/scripts/melange_scenarios.py` (recherche des poids), `track2/scripts/depot_moyenne.py` (fichier du test).

## Comment les poids ont été choisis (le même protocole partout)
- **Choix** : sur les playlists PAIRES de V (7 000), par montée sur une petite grille (0 ; 0,25 ; 0,5 ; 1 ; 1,5 ; 2), deux passes, un modèle à la fois. Le premier modèle de la liste part à 1.
- **Jugement** : sur les playlists IMPAIRES de V (7 000), jamais vues par le choix. La ligne « commun » de `melange_scenarios.py` (mêmes poids pour tous les scénarios) est celle retenue ; les poids par scénario ont toujours été écartés (ils font moins bien sur les impaires).
- **V2** (7 000 playlists) : regardé seulement pour le candidat au dépôt, une fois par mélange retenu. Total de mes regards sur V2 cette nuit : 13 (dont 2 pour retirer `d12` et 2 pour comparer deux variantes). L'Arbitre en a fait d'autres de son côté (au moins 19 avant minuit, selon AUD1).
- **Arrondi des poids** : pour le fichier de dépôt, j'ai parfois retiré les poids de 0,25 ou moins, ou repris les poids de la ligne « commun » arrondis. Ce sont des choix faits en regardant V2 : c'est un biais du gagnant possible, petit (écarts de 0,0001 à 0,0002 entre variantes, sous le bruit de V2, environ 0,0005).
- **Modèles appris sur V** (`h12ct-final`, `-final2`) : ils n'entrent jamais dans un choix de poids sur V. On reprend les poids choisis avec leur jumeau appris sur B seul (`h12ct`), puis on contrôle sur V2.

## Les mélanges, dans l'ordre
| Fichier du test | Modèles et poids | Poids choisis sur | V impair | V2 | Déposé |
|---|---|---|---|---|---|
| (référence) `2128-arbitre-final+f12` | g12 (B + V) + f12 | Arbitre, avant la nuit | (appris sur V) | 0,2026 | 21h53 : 0,206 |
| `0037-test-moyenne-commune` | h12 1,5 / f12 0,5 / g12b 0,25 / g12 0,25 / d12 0,25 | V pair | 0,2015 | 0,2034 | non |
| `0059-moyenne-h12-f12-b240c` | h12 1,5 / f12 0,5 / b240c 2 (d12 retiré après V2) | V pair | 0,2026 | 0,2044 | non |
| `0235-moyenne-h12c-b240c` | h12c 1,5 / h12 0,25 / f12 0,25 / b240c 1,5 | V pair | 0,2032 | 0,2053 | non |
| `0254-moyenne-h12c-xgb-b240c` | h12c 1 / xgb12 0,5 / b240c 1 / f12 0,25 | V pair | 0,2036 | 0,2055 | non |
| `0402-moyenne-h12cs` | h12cs 1 / xgb12 0,25 / b240c 0,5 / h12c 0,5 | V pair | 0,2047 | 0,2067 | non |
| (non écrit) | h12cs 1 / xgb12s 0,5 / b240c 0,5 / h12c 0,25 | V pair | 0,2049 | 0,2068 | non (écart sous le bruit) |
| `0613-final-h12ct-xgb12t-b240c` | **h12ct-final** 1 / xgb12t 0,5 / b240c 0,5 | V pair, avec h12ct (B seul) à la place de final | 0,2058 (avec h12ct) | 0,2078 (h12ct) ; **0,2082** (final) | **6h37 : 0,210** |
| `0644-final2-h12ct-moy789-xgb` | h12ct-final 1 / moy789 0,5 / xgb12t 0,25 | V pair, avec h12ct | 0,2061 (avec h12ct) | **0,2087** | **7h40 : 0,210, Retenue** |
| (non écrit) | final, final2, final3 à 1/3 chacun / moy789 0,5 / xgb12t 0,25 | poids repris de 0644 (aucun choix) | (appris sur V) | 0,20869 (+0,00002) | non : sous le seuil de +0,0003 |
| (non écrit) | h12ct-final 1 / moy789 0,5 / **xgb12t-final** 0,25 | poids repris de 0644 | (appris sur V) | 0,20865 (−0,00002) | non : sans gain |
| (non écrit) | h12ct(-final) 1 / **moy789_f1023** (Mac mini) 0,5 / xgb12t 0,25 | poids repris de 0644 | 0,20617 (+0,00009) | 0,20875 (+0,00008) | non : sous le seuil de +0,0003 |
| (non écrit) | **final 0,5 + final-n2 0,5** (second vrai tirage des négatifs de B) / moy789 0,5 / xgb12t 0,25 | poids repris de 0644 | (appris sur V) | 0,20876 (+0,00009) ; n2 seul à la place de final : 0,20861 | non : sous le seuil |
| (non écrit) | 0644 (h12ct) + **xgb240n** (Mac de Titouan) 0,1 ou 0,25 | V pair : 0,21151 (0,1) et 0,21144 (0,25) contre 0,21161 sans | perd | non regardé | non : perd dès V pair |
| (non écrit) | 0644 (h12ct) + **xgb240** (Mac d'Ethan) 0,1 ou 0,25 | V pair : 0,21159 (0,1) et 0,2113 (0,25) contre 0,21161 sans | perd | non regardé | non : perd dès V pair |
| (non écrit) | h12ct(-final) 1 / **moy789_f1023_s10** (Mac mini, graine 10) 0,5 / xgb12t 0,25 ; meilleur sur V pair (0,21177) parmi 4 variantes (avec ou sans e9f d'Ethan) | V pair | 0,20616 (+0,00008) | 0,20875 (+0,00008) | non : sous le seuil de +0,0003, 0644 reste retenu |

Sources des chiffres : sorties `scratchpad/melange1.txt` à `melange8.txt` et `data/_scratch/p1/note_v2.py` (session « Nouvelles bases »), rejouables par les commandes ci-dessus.

## Ce que je ne sais pas
- Si les 0,0005 qui séparent `0644` de `0613` sur V2 sont réels : c'est la taille du bruit de V2. Le classement public tranchera mal (il porte sur une petite partie du test).
- Les modèles des Mac (`b240c`, `moy789`) ont leurs propres choix (nombre d'arbres lu sur V) : voir les tickets #21 et #29.
