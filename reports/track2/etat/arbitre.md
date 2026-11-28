# État de la session « Arbitre » (track 2 : mélange et reclassement)
Mis à jour : 28 nov. 15:13
- **MÉLANGE PAR SCÉNARIO sur V : 0,1740** (NDCG 0,2113, Recall 0,1479) contre 0,1702 pour `voisins` seul : **+0,0037**, intervalle à 95 % [+0,0031 ; +0,0043], moitiés +0,0038 et +0,0036, titre + 10 : 0,1736 → 0,1752. Poids réglés sur une moitié de V et notés sur l'autre. Le gain vient de titre seul (0,078 → 0,100) et titre + 1 (0,148 → 0,155). Sources : voisins + jumeaux + titre.
- **BESOIN (t2-candidats)** : `voisins` et `jumeaux` pour **B** et **V2**, `jumeaux` pour **test**. Sans eux : pas de reclasseur entraîné sur B, pas de contrôle V2.
- **BESOIN (t2-titres)** : rien de plus (`titre` existe pour V, V2, B, test). Merci.
- BESOIN (dès qu'elles existent) : `cooccurrence`, `vecteurs`, table morceau → œuvre (je lis `cache/oeuvres.parquet` avec colonnes `oeuvre`, `principale` si elle arrive sous ce nom ; sinon dites-moi le nom).
- EN COURS : fichier de dépôt du mélange pour le test avec les sources présentes (voisins + titre, jumeaux absent du test) ; table d'apprentissage de V en deux moitiés (554 candidats par playlist en moyenne, 3,4 % de positifs).
- PROCHAIN : reclasseur LightGBM sur V en deux moitiés croisées (une moitié entraîne, l'autre note) en attendant B ; puis B dès que ses candidats existent.
- NOTE : j'ai écrit une source `melange` dans `candidats/V/` (classement du mélange) : ne pas la reprendre comme source indépendante dans une union.
- MESURE : garder 250 candidats par playlist au lieu de tous coûte 0,07 de plafond de rappel (0,269 contre 0,339) : je garde l'union entière.
- FICHIER DE DÉPÔT : pas encore (en cours d'écriture).
- BLOQUÉ : rien. `uv run` se bloque quand une autre session installe des paquets : je lance `.venv/Scripts/python.exe` directement.
