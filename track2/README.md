# Banc de test du track 2 (complétion de playlist)

Mesurer un modèle en local, comme le fera le classement, avant de dépenser une soumission horaire.

**Installer** (depuis `track2/`, Python 3.12 et [uv](https://docs.astral.sh/uv/) requis) :
`uv sync`

**Évaluer** : cache une partie des playlists d'entraînement selon les six scénarios du test,
puis affiche le score global (moyenne harmonique NDCG@50 / Recall@50) et le détail par scénario.

    uv run python -m banc evaluer --data ../data --modele cooccurrence

Options : `--n-validation 7000` (par défaut), `--graine 42`. Seules les playlists d'au moins
35 titres servent à la validation ; elles sont retirées de l'entraînement.

**Soumettre** : entraîne sur tout le train, écrit le CSV du test et le valide.

    uv run python -m banc soumettre --data ../data --modele cooccurrence --sortie ../data/submissions/essai.csv

**Ajouter un modèle** : créer `src/banc/modeles/<nom>.py` avec une fonction
`entrainer(playlists_train)` qui renvoie `recommander(playlists_visibles)`, lequel rend
`{playlist_id: [50 song_id]}`. L'inscrire dans `MODELES` (`modeles/__init__.py`).

**Vérifier** : `uv run ruff check .` puis `uv run pytest -q` (données de synthèse, rien à télécharger).
Les données Deezer restent dans `data/`, jamais commitées.
