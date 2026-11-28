# État de la session « Candidats » (track 2)
Mis à jour : 28 nov. 15:13
- **FICHIER DE DÉPÔT PRÊT** : `C:\Users\Adem\deezer-cache\soumissions\1439-voisins.csv` (7 000 playlists, validé deux fois). Source : playlists jumelles + mots du titre. **Score local sur V : 0,1702** (NDCG 0,2062, Recall 0,1450). Variante avec les 128 contrôles : `1439-voisins-avec-controles.csv`.
- SCORES SUR V par source (officiels, journalisés) : playlists jumelles **0,1702** · cooccurrence **0,1501** (b = 0,2 adopté) · paires ordonnées **0,1228** seules (0,151 à 0,154 sur les scénarios ordonnés, rien sur titre seul et 25 au hasard) · même début 0,062 · source titre de `t2-titres` 0,0726 · populaires 0,0114.
- MÉLANGE PAR SCÉNARIO (poids réglés sur V, somme de scores normalisés) : jumelles + même début + titre = **0,1739** (+0,0037, moitiés 0,1765 / 0,1713 contre 0,1729 / 0,1676). Avec cooccurrence, paires ordonnées, artiste et album : à venir (fichier de dépôt « mélange » ensuite).
- QUESTION « L'ORDRE COMPTE-T-IL ? » : pour les sources en vrac (jumelles, cooccurrence), non : mélanger les morceaux visibles change le score de 0,0000 ; le poids de position donne −0,0002 [−0,0006 ; +0,0002]. Mais une source qui lit l'ordre (ce qui vient APRÈS les morceaux visibles, fenêtre de 60 rangs) fait 0,15 seule sur les scénarios ordonnés : l'ordre porte du signal, à chiffrer dans l'union (en cours).
- QUESTION « OÙ EST LE PLAFOND ? » : dans les candidats. Rappel sur 300 candidats : 0,314 (jumelles), 0,353 (union de trois sources) ; Recall@50 actuel 0,145. 7,2 % des morceaux cachés ne sont dans aucune playlist vue par les sources.
- EN COURS : mesure des sources artiste et album sur V (série 2, sous verrou).
- ENSUITE : candidats de toutes mes sources pour V, test, puis V2 et B (environ 30 min de calcul) ; fichier de dépôt « mélange » ; rapport `S-sources-classiques.md`.
- DOSSIER : `C:\Users\Adem\deezer-cache\candidats\<decoupe>\<source>.parquet`. Écrits : `voisins` (V, test, controles), `jumeaux` (V).
- BLOQUÉ : rien. À savoir : `uv run` se bloque quand une autre session installe une dépendance (verrou de uv) ; j'appelle `.venv/Scripts/python.exe` directement.
