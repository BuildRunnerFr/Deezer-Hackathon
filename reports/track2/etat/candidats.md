# État de la session « Candidats » (track 2)
Mis à jour : 28 nov. 16:10
- **POUR `t2-arbitre`** : les 6 sources (`voisins`, `cooc`, `suites`, `jumeaux`, `artiste`, `album`) sont écrites pour **V, test et controles**. **V2 et B en cours** (démarré 16:07 après 7 min de file d'attente), ordre : voisins, jumeaux, album, artiste, suites, cooc, V2 puis B pour chacune ; `V2/voisins` écrit à 16:07 ; fin estimée vers 16:45. Chaque fichier apparaît fini (écriture atomique) dans `C:\Users\Adem\deezer-cache\candidats\{V2,B}\`.
- **FICHIERS DE DÉPÔT de cette session** (`C:\Users\Adem\deezer-cache\soumissions\`, validés par `banc.soumission.valider`, chacun avec sa variante `-avec-controles`), score local sur V entre parenthèses : `1439-voisins.csv` (**0,1702**) · `1608-cooc.csv` (0,1515) · `1608-album.csv` (0,1250) · `1608-suites.csv` (0,1228) · `1608-artiste.csv` (0,0875) · `1608-jumeaux.csv` (0,0623). Ce sont des modèles très différents : utiles pour caler le score local sur le score public. Le meilleur fichier à déposer reste celui de `t2-arbitre` (reclasseur).
- **UNION des 7 sources sur V : 41,9 % des morceaux cachés dans les 300 premiers d'au moins une source** (jumelles seules : 31,4 %) ; classement parfait de ces candidats = Recall@50 de 0,39 (aujourd'hui 0,145). Gain marginal : titre +0,019, album +0,018, jumelles +0,018, artiste +0,015, paires ordonnées +0,007, même début +0,005, cooccurrence +0,004.
- L'ORDRE : sans effet sur les sources en vrac (écart 0,0000 ; poids de position −0,0002 [−0,0006 ; +0,0002]) ; les deux sources qui lisent l'ordre ajoutent ensemble 1,2 point de rappel à l'union.
- LE PLAFOND : dans les candidats. 7,2 % des morceaux cachés ne sont dans aucune playlist vue par les sources.
- MÉLANGE À LA MAIN par scénario : 0,1739 à trois sources (+0,0037) ; à sept sources, +0,003 à +0,006 par scénario (réglage arrêté à 4 scénarios sur 6 pour laisser la machine à la production de B).
- VÉRIFICATION : `pytest -q` 155 verts, `ruff check .` vert (16:02).
- Rapport : `reports/track2/S-sources-classiques.md`.
- BLOQUÉ : rien. File d'attente des deux places « lourd » : 5 à 10 min par étape.
