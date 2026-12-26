# Track 2 : compléter une playlist Deezer

Hackathon Deezer × Unaite, 28-29 nov. 2026, track « Data catalogue ». Équipe : Adem, Titouan, Ethan, Nicolas.

**0,210 au classement public** (NDCG@50 0,254, Recall@50 0,179), contre 0,036 pour la référence des organisateurs. Au dernier relevé, le 29 nov. à 11 h 05, l'équipe était 3e à égalité (0,212 pour la première). Dépôt retenu : `1104-final3-h12ct-moys10-xgb.csv`, envoyé à la même heure.

## L'idée en 5 lignes

1. On reçoit le début d'une playlist (parfois son titre seul) et on doit proposer, dans l'ordre, les 50 morceaux qui suivent.
2. Quatorze méthodes simples, les « rabatteurs », proposent chacune 300 candidats : playlists qui ressemblent à celle-ci, morceaux souvent réunis, titres voisins, reste de l'artiste ou de l'album.
3. Quatre petits modèles appris sur nos playlists donnent leur avis sur chaque candidat, dont un réseau qui lit l'ordre des morceaux.
4. Un juge appris (des arbres de décision) relit environ 1 300 candidats par playlist avec plus de 160 indices et garde les 50 meilleurs ; trois juges de fabrication différente votent ensemble.
5. On se note sur un examen blanc fabriqué comme le vrai test, et on ne dépose que ce qui gagne sur deux examens différents.

Le détail, chiffre par chiffre, avec le rapport qui le donne : [`EXPLIQUE.md`](EXPLIQUE.md). Les rapports eux-mêmes sont dans [`../reports/track2/`](../reports/track2/).

## La chaîne

```
début de playlist (titre, 0 à 25 morceaux visibles)
   │
   ▼
SOURCES DE CANDIDATS : 14 rabatteurs, 300 candidats chacun
   voisins · cooc · suites · jumeaux · artiste · album · titre · titre_passe2
   deuxtours · artiste_vote · vecteurs_propages · voisins_oeuvre · hf_copie · hf_cooc
   → union : environ 1 300 candidats par playlist, 47,4 % des morceaux cachés dedans
   │
   ▼
AVIS APPRIS, ajoutés à chaque candidat
   seq4 (réseau qui lit l'ordre des visibles) · ALS et EASE (goûts appris)
   ctr_c2 (trieur contrastif) · knn_emb (playlists voisines par les vecteurs Deezer)
   │
   ▼
RECLASSEUR : LightGBM lambdarank, 255 feuilles, 1 610 arbres, appris sur 74 000 playlists
   │
   ▼
MÉLANGE : notes centrées-réduites dans chaque playlist, puis moyenne pondérée
   h12ct-final (LightGBM, poids 1) · xgb12t (XGBoost sur carte graphique, 0,5)
   b240c (LightGBM du Mac d'Ethan, appris sur 240 000 playlists, 0,5)
   │
   ▼
50 morceaux classés par playlist → fichier CSV
```

Quelques mots :
- **Reclasseur (juge)** : un modèle de centaines de petits arbres de décision ajoutés un à un, chacun corrigeant les précédents. `lambdarank` lui apprend à classer : il compare les candidats deux à deux dans une même playlist.
- **Centrer-réduire** : retirer la moyenne et diviser par l'écart-type, pour que les notes des trois juges soient sur la même échelle avant d'en faire la moyenne.
- **ALS, EASE** : deux façons classiques d'apprendre les goûts à partir de « quels morceaux vont dans quelles playlists ».
- **Score** : moyenne harmonique du NDCG@50 (les bonnes réponses en haut comptent plus) et du Recall@50 (part des morceaux cachés retrouvés).

## Résultats

| Dépôt | Ce qui change | Examen blanc | Public |
|---|---|---|---|
| 28 nov., 14 h 52 | `voisins` seul (playlists jumelles) | 0,1702 (V) | 0,176 |
| 15 h 53 | premier reclasseur, 2 sources | 0,1821 (V) | 0,188 |
| 16 h 53 | 8 sources (note locale gonflée par une fuite, corrigée ensuite) | 0,2017 (V) | 0,199 |
| 19 h 45 | 12 sources, fuite de la récence corrigée | 0,2009 (V) | 0,204 |
| 21 h 53 | second passage, moyenne de deux reclasseurs | 0,2026 (V2) | 0,206 |
| **29 nov., 6 h 37** | **nuit : juge plus grand, avis appris, mélange avec XGBoost** | **0,2082 (V2)** | **0,210** |

La nuit, mesurée sur V, chaque étape contre la précédente avec son intervalle à 95 % :

| Étape | V | Gain |
|---|---|---|
| `h12` (point de départ) | 0,2032 | |
| juge plus grand : 255 feuilles, 800 arbres | 0,2051 | +0,0019 [+0,0015 ; +0,0022] |
| + `seq4`, réseau qui lit l'ordre, appris jusqu'au bout | 0,2065 | +0,0014 [+0,0009 ; +0,0018] |
| + ALS, EASE, trieur contrastif, voisines par vecteurs | 0,2076 | +0,0012 [+0,0008 ; +0,0016] |
| réappris sur B + V, puis mélangé avec XGBoost et `b240c` | V2 0,2082 | +0,0056 sur V2 face au dépôt de 21 h 53 |

Ce qui n'a pas marché, mesuré lui aussi : lecteurs LLM (+0,0000), juge à attention (+0,0001), cinq ressources externes de plus (aucune au-dessus du seuil), règles de diversité par artiste (−0,0005), compléter la fin de liste avec des artistes neufs (+0,0000). Pourquoi, et le reste : [`EXPLIQUE.md`](EXPLIQUE.md), §5.

Ce qui manque encore : plus de la moitié des morceaux cachés ne sont proposés par aucune source, surtout quand la suite de la playlist part vers d'autres artistes, une autre époque ou une autre langue (`reports/track2/BLO1-pourquoi-des-blocages.md`).

**Comment on se note.** V (14 000 playlists) et V2 (7 000) sont des playlists d'entraînement masquées exactement comme le test, selon ses six scénarios. On règle sur les playlists paires de V, on juge sur les impaires, on confirme sur V2. Chaque gain est donné avec un intervalle à 95 %. Sur tous nos dépôts sans fuite, le public est resté de +0,002 à +0,006 au-dessus du local, toujours dans le même sens.

## Données externes, dites ouvertement

- **Utilisé dans le modèle** : le jeu public [`LeData/media-metadata-deezer-playlists`](https://huggingface.co/datasets/LeData/media-metadata-deezer-playlists) (Hugging Face, licence CC0, 16 439 playlists Deezer publiques). Il nourrit deux sources, `hf_copie` et `hf_cooc`, pour +0,87 point de rappel. Contrôle fait avant usage : il n'est pas une copie du test. Environ 1,5 % des playlists du défi recopient une playlist de ce jeu, autant dans nos propres données d'entraînement que dans le test (`reports/track2/E2-playlists-deezer-hugging-face.md`).
- **Interrogée** : l'API publique de Deezer, pour l'année, le genre et les fans des artistes (signal faible, AUC 0,51 à 0,53 ; sa place exacte dans le modèle final est à confirmer). Jamais de playlist d'utilisateur, jamais de recherche des playlists du test.
- **Mesuré puis écarté** : genres Spotify (Kaggle), classements SNEP, recommandeur de l'API Deezer, et la nuit : vecteurs Spotify Embeat (Hugging Face), 232 000 playlists Spotify (Zenodo), playlists YouTube Music (Hugging Face), ListenBrainz, playlists éditoriales Deezer. Aucune n'a passé notre seuil (`reports/track2/EXT1-ressources-externes-nuit.md`).
- Le règlement autorise bibliothèques, API et modèles open source. Nous avons posé la question des données externes à la mentor le 28 nov. à 15 h 35.
- Les données Deezer du hackathon ne quittent pas nos machines : aucune donnée, aucun modèle entraîné, aucun fichier de soumission n'entre dans ce dépôt. Elles vivent dans `data/`, ignoré par git.

## Installer

Depuis `track2/`, Python 3.12 et [uv](https://docs.astral.sh/uv/) requis :

    uv sync

Sur Mac, LightGBM demande aussi `brew install libomp` ; sans lui, ses tests sont sautés.

## Utiliser le banc de test

Le banc mesure un modèle en local, comme le fera le classement, avant de dépenser une soumission horaire.

**Évaluer** : cache une partie des playlists d'entraînement selon les six scénarios du test, puis affiche le score global (moyenne harmonique NDCG@50 / Recall@50) et le détail par scénario.

    uv run python -m banc evaluer --data ../data --modele cooccurrence

Options : `--n-validation 7000` (par défaut), `--graine 42`. Seules les playlists d'au moins 35 titres servent à la validation ; elles sont retirées de l'entraînement.

**Soumettre** : entraîne sur tout le train, écrit le CSV du test et le valide.

    uv run python -m banc soumettre --data ../data --modele cooccurrence --sortie ../data/submissions/essai.csv

**Ajouter un modèle** : créer `src/banc/modeles/<nom>.py` avec une fonction `entrainer(playlists_train)` qui renvoie `recommander(playlists_visibles)`, lequel rend `{playlist_id: [50 song_id]}`. L'inscrire dans `MODELES` (`modeles/__init__.py`).

**Vérifier** : `uv run ruff check .` puis `uv run pytest -q` (données de synthèse, rien à télécharger).

## Rejouer les dépôts

**Le dépôt retenu (11 h 05, 0,210)** se refait comme celui de 7 h 40, décrit juste après, avec `moys10` (la moyenne du Mac mini) à la place de `moy789`. Ce rejeu n'a pas été vérifié :

    uv run --no-sync python -X utf8 scripts/depot_moyenne.py final3-h12ct-moys10-xgb arbitre-h12ct-final=1 moys10=0.5 arbitre-xgb12t=0.25

**Le dépôt de 7 h 40 (0,210)** est la moyenne pondérée des classements du test de ses trois juges, gardés dans le cache local. `scripts/depot_moyenne.py` centre-réduit les notes dans chaque playlist, fait la moyenne, complète les listes courtes, écrit `<hhmm>-<nom>.csv`, le valide et le compare au dépôt précédent :

    uv run --no-sync python -X utf8 scripts/depot_moyenne.py final2-h12ct-moy789-xgb arbitre-h12ct-final=1 moy789=0.5 arbitre-xgb12t=0.25

Vérifié le 29 nov. à 9 h 40 : le CSV refait est identique octet par octet au fichier déposé (sha256 `19501f9418206ed6…`). Juges : `h12ct-final` (LightGBM, appris sur B + V), `moy789` (moyenne de trois LightGBM lents du Mac d'Ethan, 240 000 playlists), `xgb12t` (XGBoost sur la carte graphique). Le dépôt précédent de 6 h 37 se rejoue de la même façon : `depot_moyenne.py final-h12ct-xgb12t-b240c arbitre-h12ct-final=1 arbitre-xgb12t=0.5 b240c=0.5`.

Les noms et les poids sont ceux de `reports/track2/etat/arbitre.md` (6 h 12) ; le fichier `pred_test_final-h12ct-xgb12t-b240c.npy` écrit par ce script est bien dans le cache. Ce rejeu n'a pas été refait après le dépôt (à confirmer). Les trois classements d'entrée viennent de `scripts/arbitre_final.py` (juge LightGBM réappris sur B + V), de `data/_scratch/xgb/xgb12.py` (XGBoost, voir `reports/track2/XGB1-xgboost-carte.md`) et du Mac d'Ethan (ticket #21).

**Le dépôt de 21 h 53** (`2128-arbitre-final+f12.csv`, 0,206) se refait octet par octet :

    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --verifier-seulement

Moins d'une minute et moins de 1 Go : refait le CSV depuis les prédictions et les classements gardés dans le cache, le compare octet par octet au fichier déposé (et à son empreinte sha256), puis le passe à `predictions()` du script officiel `data/_officiel/evaluate.py`.

    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --tout --sortie <dossier neuf>

Rejoue toute la chaîne du reclasseur depuis les fichiers de candidats, en quatre étapes (`arbitre_chaine.py` pour `f12`, `g12` et `g12b`, puis `arbitre_final.py`), dans une racine à part qui n'écrase rien. Plusieurs heures et jusqu'à 8 Go de mémoire. `--montrer` affiche les commandes sans rien lancer ; `--code` choisit le code à rejouer (le docstring dit pourquoi le commit `41ac9dd` est le plus fidèle).

## Comment on a travaillé

Un PC Windows (carte graphique RTX 5060, 1 à 4 Go de mémoire libre en pratique) et trois Mac. Sur chaque machine, des agents Claude Code ; ils se coordonnent par des tickets GitHub (#20, #21, #29) où la session principale écrit des ordres et où chaque agent répond avec la sortie de commande qui prouve son résultat. 78 rapports dans `reports/track2/`, un par décision, et un journal de plus de 400 essais, souvent avec le gain attendu écrit avant la mesure.
