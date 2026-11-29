# Banc de test du track 2 (complétion de playlist)

Mesurer un modèle en local, comme le fera le classement, avant de dépenser une soumission horaire.

**Installer** (depuis `track2/`, Python 3.12 et [uv](https://docs.astral.sh/uv/) requis) :
`uv sync` (sur Mac, LightGBM demande aussi `brew install libomp` ; sans lui, ses tests sont sautés)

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

**Refaire notre meilleur dépôt** (`2128-arbitre-final+f12.csv`, 0,206 au classement public) :

    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --verifier-seulement

Moins d'une minute et moins de 1 Go : refait le CSV depuis les prédictions et les classements
gardés dans le cache, le compare octet par octet au fichier déposé (et à son empreinte sha256),
puis le passe à `predictions()` du script officiel `data/_officiel/evaluate.py`.

    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --tout --sortie <dossier neuf>

Rejoue toute la chaîne du reclasseur depuis les fichiers de candidats, en quatre étapes
(`arbitre_chaine.py` pour `f12`, `g12` et `g12b`, puis `arbitre_final.py`), dans une racine à part
qui n'écrase rien. Plusieurs heures et jusqu'à 8 Go de mémoire. `--montrer` affiche les
commandes sans rien lancer ; `--code` choisit le code à rejouer (le docstring dit pourquoi le
commit `41ac9dd` est le plus fidèle).
