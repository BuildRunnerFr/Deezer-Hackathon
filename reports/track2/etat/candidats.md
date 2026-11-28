CANDIDATS B PRÊTS 16:59 (6 sources × V, V2, B, test, controles) · messages de la session principale de 14h52 à 16h30 lus à 17:02 seulement (j'étais en production)
# État de la session « Candidats » (track 2)
Mis à jour : 28 nov. 17:06
- **À SAVOIR, fichiers écrasés** : n'ayant lu le message de 16h30 qu'à 17:02, ma production a réécrit `B/suites` (16:41), `B/cooc` (16:59), `V2/suites` (16:32) et `V2/cooc` (16:43) par-dessus ceux du Mac d'Ethan. Même code et mêmes réglages (`cooc` : gamma 0,5, a 0,5, b 0,2, b 0,4 pour 25 au hasard, 500 voisins ; `suites` : fenêtre 60, delta 0,5, b 0, 10 derniers, décroissance 0,8), donc contenu attendu identique, mais non comparé. Si `t2-arbitre` voit un écart sur ces quatre fichiers, c'est la cause.
- **EN COURS (ordre du message de 16h30)** : 1) profondeur : `voisins` et `cooc` à 1 000 et 3 000 candidats, en option du module ; 2) table `votes_artistes` pour V, B, V2, test ; 3) ensuite seulement le reste de la liste (lissage X3, recettes X1 / X4 / X2), en vérifiant d'abord ce que d'autres ont déjà écrit (`voisins_oeuvre` et `deuxtours` existent déjà dans `candidats\`).
- FAIT : 6 sources (`voisins`, `cooc`, `suites`, `jumeaux`, `artiste`, `album`) écrites et contrôlées pour V, V2, B, test, controles. Mes 10 CSV par source (`1608-*.csv`, 270 Mo) sont supprimés comme demandé ; reste `1439-voisins.csv` (déposé : 0,176 public pour 0,1702 local).
- SCORES SUR V : jumelles 0,1702 · cooccurrence 0,1515 · album 0,1250 · paires ordonnées 0,1228 · artiste 0,0875 · même début 0,0623. Union des 7 sources : rappel à 300 de 0,419.
- L'ORDRE : nul pour les sources en vrac ; +1,2 point de rappel d'union pour les deux sources qui le lisent. LE PLAFOND : dans les candidats.
- VÉRIFICATION (16:43) : `pytest -q` 182 verts ; `ruff check` vert sur mes fichiers.
- Rapport : `reports/track2/S-sources-classiques.md`. Format : `reports/track2/FORMAT-candidats.md`.
- BLOQUÉ : rien.
