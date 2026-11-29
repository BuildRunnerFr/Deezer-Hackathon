"""Données de synthèse : des groupes de titres qui vont ensemble, plus quelques tubes partout."""

import numpy as np
import pyarrow as pa
import pyarrow.parquet as pq
import pytest

from banc.donnees import Playlist

# Sur un Mac sans `libomp` (pas de Homebrew), LightGBM ne se charge pas (OSError au dlopen) :
# les tests du reclasseur sont alors écartés, avec la raison affichée, au lieu de rendre toute
# la vérification rouge. Partout où LightGBM se charge (PC, Mac d'Ethan), ils tournent.
# Les tests qui ne chargent LightGBM qu'à l'exécution (depot_final, signaux, titres) sont
# marqués « sautés » par le crochet plus bas, avec la même raison.
# BANC_SIMULER_SANS_LIGHTGBM=1 simule ce cas sur une machine où LightGBM marche (contrôle).
import os  # noqa: E402

RAISON_LIGHTGBM = "LightGBM indisponible (libomp absent ; sur Mac : brew install libomp)"
collect_ignore = []
try:
    if os.environ.get("BANC_SIMULER_SANS_LIGHTGBM") == "1":
        raise OSError("simulation : dlopen lib_lightgbm.dylib, libomp.dylib introuvable")
    import lightgbm  # noqa: F401

    LIGHTGBM_OK = True
except (ImportError, OSError) as erreur:
    LIGHTGBM_OK = False
    collect_ignore = ["test_arbitre.py", "test_plis.py"]
    print(f"\n[conftest] {RAISON_LIGHTGBM} ({type(erreur).__name__}) : test_arbitre.py et test_plis.py écartés.")


@pytest.hookimpl(hookwrapper=True)
def pytest_runtest_makereport(item, call):
    """Sans LightGBM, un test qui échoue sur son chargement (OSError lightgbm/libomp) est « sauté »."""
    resultat = yield
    rapport = resultat.get_result()
    if LIGHTGBM_OK or call.excinfo is None or not call.excinfo.errisinstance(OSError):
        return
    message = str(call.excinfo.value).lower()
    if "lightgbm" in message or "libomp" in message:
        rapport.outcome = "skipped"
        rapport.longrepr = (str(item.path), item.location[1] or 0, f"Skipped: {RAISON_LIGHTGBM}")

NB_GROUPES = 10
TITRES_PAR_GROUPE = 60
NB_TUBES = 20


def fabriquer_playlists(n: int, graine: int = 0) -> list[Playlist]:
    """Chaque playlist : 45 titres de son groupe + 5 tubes (communs à tous), dans le désordre."""
    rng = np.random.default_rng(graine)
    playlists = []
    for i in range(n):
        groupe = int(rng.integers(NB_GROUPES))
        propres = rng.choice(TITRES_PAR_GROUPE, 45, replace=False)
        tubes = rng.choice(NB_TUBES, 5, replace=False)
        morceaux = [f"g{groupe}-{t}" for t in propres] + [f"tube-{t}" for t in tubes]
        morceaux = [morceaux[j] for j in rng.permutation(len(morceaux))]
        playlists.append(Playlist(f"p{i:05d}", f"Playlist du groupe {groupe}", morceaux))
    return playlists


@pytest.fixture(scope="session")
def playlists() -> list[Playlist]:
    return fabriquer_playlists(500)


def ecrire_parquet(chemin, colonnes: dict) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    pq.write_table(pa.table(colonnes), chemin)


@pytest.fixture
def dossier_data(tmp_path, playlists):
    """Un faux `data/` au schéma du défi : train en deux partitions, test-input en une."""
    train = tmp_path / "playlists" / "train"
    for numero, partie in enumerate((playlists[:250], playlists[250:])):
        ecrire_parquet(
            train / f"playlists_train-part-{numero + 1:04d}.parquet",
            {
                "playlist_id": [p.playlist_id for p in partie],
                "title": [p.titre for p in partie],
                "nb_tracks": [len(p.morceaux) for p in partie],
                "nb_distinct_artists": [3 for _ in partie],
                "nb_distinct_albums": [4 for _ in partie],
                "nb_favorites": [0 for _ in partie],
                "tracks": [p.morceaux for p in partie],
            },
        )
    test = fabriquer_playlists(12, graine=99)
    ecrire_parquet(
        tmp_path / "playlists" / "test-input" / "playlists_test_input-000000000000.parquet",
        {
            "playlist_id": [f"t{i:03d}" for i in range(len(test))],
            "title": [p.titre if i % 2 else None for i, p in enumerate(test)],
            "tracks": [p.morceaux[: i * 2] for i, p in enumerate(test)],  # de 0 à 22 morceaux
        },
    )
    return tmp_path
