# W2 · Les tubes cachés que nos 14 sources ne proposent pas (track 2)

Session W2, 28 nov. 2026, 20h-22h. Mesures sur V impaire (7 000 playlists), 300 places par playlist prises HORS de l'union des 14 sources et hors visibles ; « point » = 1 % des cachés d'une playlist, moyenne sur les playlists. Union des 14 à 300 : 47,18 points. Vue sans fuite (`charger_generateurs`), aucun candidat de compte 0. Scripts et chiffres bruts : `data/_scratch/w2/` (w2_0 à w2_9).

## Réponse courte

**Une correction passe le seuil, de justesse : la cooccurrence « pleine » sur les morceaux courants, +3,06 points hors union des 14 sur V impaire (quarts +3,09 / +3,03), confirmé sur V paire jamais regardée pour régler : +3,05 (quarts +3,10 / +3,00).** Contre l'union actuelle à 15 (avec `deuxtours_b2`, écrit à 19:50), elle ne fait plus que +2,76 (impaire) et +2,73 (paire) : sous le seuil. Recette : la même cooccurrence que `cooc` (gamma 0,5, a 0,5) mais **sans élaguer chaque visible à ses 500 meilleurs voisins**, candidats pris parmi les morceaux de compte ≥ 50 dans la vue, pénalité des tubes **plus forte** (b = 0,4 au lieu de 0,2), et pour « titre seul » (et « titre + 1 », poids 0,5) les 10 premiers de `titre` servent de faux visibles.
- Ce qui tient ces tubes dehors n'est pas la pénalité de popularité (l'adoucir fait PERDRE : b = 0 donne 1,90 contre 2,14 avec b = 0,4 sur les compte ≥ 200), c'est l'élagage à 500 voisins par visible et la concurrence de morceaux plus proches de la playlist en époque et en style.
- Les deux autres corrections restent sous le seuil : tourniquet par visible +1,77, vecteurs Deezer +1,42.

## 1. Pourquoi ils n'entrent pas (2 019 tubes absents, 137 playlists impaires tirées au hasard)

Cible = caché de compte ≥ 200 dans la vue, absent de l'union (71 862 sur V impaire, 10 par playlist, 12,5 points sur les 52,8 qui manquent). `voisins` et `cooc` refaits à l'identique sur l'échantillon (recouvrement de leurs 300 premiers avec les fichiers : 98 à 100 % et 100 %), puis prolongés sans limite.

| où arrive la cible | absente du calcul | rang médian si présente | dans les 1 000 premiers |
|---|---|---|---|
| `voisins` tel quel (500 voisines) | 38,3 % (dans aucune voisine) | 2 205 | 14,1 % |
| `voisins`, toutes les playlists qui partagent un visible | 5,7 % | 2 594 | 17,6 % |
| `cooc` tel quel (500 voisins par visible) | **75,8 %** (élaguée) | 1 220 | 9,4 % |
| `cooc` non élaguée, b = 0,2 / b = 0 / b = −0,2 | 17,3 % (titre seul : pas de visible) | 2 868 / 2 313 / 2 243 | 14,6 / 17,8 / 17,7 % |

- **Un lien existe, il n'est pas écrasé par la normalisation : il est noyé.** 94 % des cibles côtoient au moins un visible (80 % des visibles en médiane) ; le « lift » maximal (cooccurrence / attendu au hasard) vaut 17 en médiane, ≥ 3 pour 89 % : c'est bien plus que le hasard. Mais seules 6 % des playlists de la cible partagent un visible (médiane), et des milliers d'autres morceaux font mieux.
- **Qui prend leur place : des morceaux du même moment et du même son, pas des morceaux plus populaires.** Médianes, cibles / 300 premiers de `voisins` / de `cooc` / tubes cachés présents : compte 684 / 603 / 897 / 1 483 ; écart d'année au milieu des visibles 6,3 / 2,6 / 2,3 / 2,6 ans (plus de 5 ans : 56 % / 35 % / 31 % / 34 %) ; cosinus des vecteurs Deezer au centre des visibles 0,66 / 0,87 / 0,85 / 0,86.
- **Les cibles sont « hors profil », dans les deux sens du temps** : plus récentes de 3 ans ou plus pour 35 % (tubes présents : 21 %), plus anciennes de 3 ans ou plus pour 30 % (23 %). Aucune direction à exploiter : une source « année de sortie des visibles » ou « époque » vise à côté (la cohorte marché × époque faisait +0,72) ; non refaite.
- Par popularité, la cible est d'autant mieux classée qu'elle est populaire (5 000+ : rang médian 699 en cooc non élaguée b = 0) ; la tranche 200-499, la plus nombreuse (39 % des cibles), est la plus loin (3 744).

## 2. Corrections mesurées (V impaire, 300 places hors union, points de cachés)

| correction | global | titre seul | titre + 1 | 5 morc. | 10 morc. | titre + 10 | 25 hasard |
|---|---|---|---|---|---|---|---|
| A. cooc pleine, compte ≥ 200, b 0,4 (b 0,2 : 2,08 ; b 0 : 1,90 ; b −0,2 : 1,70 ; b 0,6 : 2,08 ; b 1 : 1,78) | +2,14 | 0 | +1,85 | +2,56 | +2,88 | +2,38 | +2,21 |
| A'. cooc pleine, compte ≥ 50, b 0,4 (b 0,2 : 2,58 ; b 0,6 : 2,53) | +2,68 | 0 | +2,15 | +2,96 | +3,41 | +3,03 | +3,15 |
| **A''. A' + 10 premiers de `titre` en faux visibles (titre seul ; titre + 1 à poids 0,5)** | **+3,06** | **+3,50** | +2,38 | +2,96 | +3,41 | +3,03 | +3,15 |
| A'' sur V paire (contrôle) | +3,05 | +3,69 | +2,49 | +3,06 | +3,49 | +2,92 | +3,12 |
| A'' contre l'union à 15, V impaire / V paire | +2,76 / +2,73 | +3,22 / +3,37 | +2,20 / +2,33 | +2,66 / +2,72 | +3,05 / +3,10 | +2,72 / +2,60 | +2,82 / +2,77 |
| B. tourniquet (hors évidence) : chaque visible propose à tour de rôle ses tubes de plus forte cooccurrence, compte ≥ 200 | +1,77 | 0 | +1,97 | +2,30 | +2,30 | +1,89 | +1,74 |
| B'. moitié A (b 0,2) + moitié B, en alternance | +2,00 | 0 | +2,00 | +2,45 | +2,64 | +2,19 | +1,92 |
| C. vecteurs Deezer : tubes (compte ≥ 200) les plus proches du centre des visibles / du visible le plus proche | +1,42 / +1,28 | 0 | +1,36 | +1,90 | +1,77 | +1,59 | +1,22 |

Par tranche de popularité du caché (A'', V impaire ; V paire entre parenthèses) : 20-199 +1,27 (+1,19) ; 200-499 +0,65 (+0,67) ; 500-999 +0,37 (+0,40) ; 1 000-4 999 +0,65 (+0,69) ; 5 000+ +0,11 (+0,10). Absents au départ : 16,0 / 5,2 / 3,0 / 3,9 / 0,5 points. La correction reprend un septième des tubes absents (1,78 point sur 12,5) et autant sur les morceaux moyennement courants (20-199). b 0,2 et 0,6 donnent 2,91 et 2,90 (impaire), 2,88 et 2,88 (paire) : l'optimum est plat, le choix de b ne gonfle pas le chiffre. Le tourniquet (idée : une playlist qui mélange deux genres, chaque visible a droit à sa part) ne bat jamais la somme simple ; les vecteurs ne prennent que des tubes 200-499.

## 3. Ce qu'il faut en faire

- **Décision : écrire la source `cooc_pleine`** (A'' : compte ≥ 50, b 0,4, 300 candidats, faux visibles `titre` pour titre seul et titre + 1) pour V, V2, B et test, et laisser le reclasseur la juger : c'est le plus gros gain hors union mesuré aujourd'hui (cohorte +0,72, artistes +0,58, éditions +0,62), même s'il tombe à +2,7 contre l'union à 15. Le gain est du rappel à 300, pas encore du score. Coût mesuré : 3 à 4,5 min pour une moitié de V, en deux passes de moins de 2,5 min, < 700 Mo, sans matrice dense : matrice playlists × morceaux de compte ≥ 50 (35,4 millions de cases) et listes de playlists des seuls visibles.
- Ne pas adoucir la pénalité de `cooc` : la piste est fausse. Ne pas chercher du côté de l'époque : les tubes absents sont justement hors époque.
- Limites : b et le seuil de compte choisis sur V impaire (trois valeurs chacun), d'où le contrôle sur V paire, identique. Compte ≥ 20 non essayé (383 000 morceaux, trop lourd ce soir). `deuxtours_b2` (dans `candidats\V\`, vue « B2tous ») ajoute 0,91 point hors union des 14 ; ce n'est pas une fuite visible (rappel seul 0,269 contre 0,281 pour `deuxtours`, aucun candidat de compte 0).
