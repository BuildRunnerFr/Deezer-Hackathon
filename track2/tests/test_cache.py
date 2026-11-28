"""Le socle en entiers, construit sur un faux `data/` au schéma du défi."""

import numpy as np
import pytest
from conftest import NB_GROUPES, NB_TUBES, TITRES_PAR_GROUPE, ecrire_parquet

from banc import cache

DIMENSION = 8


@pytest.fixture(scope="module")
def data_complet(tmp_path_factory, playlists):
    """Train en deux partitions + une partition « sale », test, contrôles, métadonnées, audio."""
    data = tmp_path_factory.mktemp("data")
    train = data / "playlists" / "train"

    def colonnes(parties, ids=None, morceaux=None):
        return {
            "playlist_id": ids or [p.playlist_id for p in parties],
            "title": [p.titre for p in parties],
            "nb_tracks": [len(p.morceaux) for p in parties],
            "nb_distinct_artists": [3 for _ in parties],
            "nb_distinct_albums": [2 + len(p.playlist_id + p.morceaux[0]) % 9 for p in parties],
            "nb_favorites": [0 for _ in parties],
            "tracks": morceaux or [p.morceaux for p in parties],
        }

    ecrire_parquet(train / "playlists_train-part-0001.parquet", colonnes(playlists[:250]))
    ecrire_parquet(train / "playlists_train-part-0002.parquet", colonnes(playlists[250:]))
    # Partition sale : un identifiant déjà vu, un identifiant vide, une liste vide, puis une
    # playlist valide dont le premier morceau est répété.
    sales = playlists[:4]
    repete = [sales[3].morceaux[0], *sales[3].morceaux]
    ecrire_parquet(
        train / "playlists_train-part-0003.parquet",
        colonnes(
            sales,
            ids=[playlists[0].playlist_id, "", "p-vide", "p-repete"],
            morceaux=[sales[0].morceaux, sales[1].morceaux, [], repete],
        ),
    )
    test = data / "playlists" / "test-input"
    ecrire_parquet(
        test / "playlists_test_input-000000000000.parquet",
        {
            "playlist_id": ["t0", "t1", "t2"],
            "title": ["rock", None, "été"],
            "tracks": [[], ["tube-1", "g0-1", "g0-2", "g0-3", "g0-4"], ["inconnu-du-train"]],
        },
    )
    ecrire_parquet(
        test / "playlists_test_input-controls-v1.parquet",
        {"playlist_id": ["c0"], "title": [None], "tracks": [["tube-0"]]},
    )
    rng = np.random.default_rng(0)
    songs = [f"g{g}-{t}" for g in range(NB_GROUPES) for t in range(TITRES_PAR_GROUPE)]
    songs += [f"tube-{t}" for t in range(NB_TUBES)] + ["froid-0"]
    vecteurs = [rng.integers(-127, 128, DIMENSION).tolist() for _ in songs]
    vecteurs[0] = None  # g0-0 : pas d'embedding
    vecteurs[1 + TITRES_PAR_GROUPE] = []  # g1-1 : liste vide, comme dans les vraies données
    moitie = len(songs) // 2
    for numero, tranche in enumerate((slice(0, moitie), slice(moitie, None))):
        ecrire_parquet(
            data / "tracks" / f"tracks_metadata-part-{numero + 1:04d}.parquet",
            {
                "song_id": songs[tranche],
                "album_id": [f"album-{s.split('-')[0]}" for s in songs[tranche]],
                "artist_id": [f"artiste-{s.split('-')[0]}" for s in songs[tranche]],
                "song_title": [f"Titre {s}" for s in songs[tranche]],
                "album_title": ["Album" for _ in songs[tranche]],
                "artist_name": [f"Artiste {s.split('-')[0]}" for s in songs[tranche]],
                "popularity_rank": [i % 7 for i, _ in enumerate(songs[tranche])],
                "collaborative_embedding": vecteurs[tranche],
                "collaborative_embedding_scale": [0.5 for _ in songs[tranche]],
            },
        )
    ecrire_parquet(
        data / "embeddings-audio" / "tracks_audio_embeddings-000000000000.parquet",
        {
            "song_id": ["tube-0", "g1-1", "jamais-vu-nulle-part"],
            "audio_embedding": [[1, 2, 3, 4], [5, 6, 7, 8], [9, 9, 9, 9]],
            "audio_embedding_scale": [0.1, 0.2, 0.3],
        },
    )
    infos = cache.construire(data, dire=lambda _: None)
    return data, infos


def test_playlists_valides_seulement(data_complet, playlists):
    data, infos = data_complet
    socle = cache.charger(data)
    assert infos["n_playlists_lues"] == 504 and socle.n_playlists == 501
    assert infos["repetitions_retirees"] == 1
    ids = socle.playlists["playlist_id"].to_list()
    assert len(set(ids)) == 501 and "" not in ids and "p-vide" not in ids
    assert ids[:500] == [p.playlist_id for p in playlists]


def test_ordre_des_morceaux_conserve(data_complet, playlists):
    socle = cache.charger(data_complet[0])
    for ligne in (0, 250, 499):
        assert socle.song_ids[socle.morceaux_de(ligne)].tolist() == playlists[ligne].morceaux
    # La playlist au morceau répété : une seule occurrence, à sa première position.
    assert socle.song_ids[socle.morceaux_de(500)].tolist() == playlists[3].morceaux
    assert socle.playlists["longueur"].to_list() == np.diff(socle.train_indptr).tolist()
    assert socle.train_indices.dtype == np.int32 and socle.train_indptr.dtype == np.int32


def test_morceaux_tries_par_frequence(data_complet):
    socle = cache.charger(data_complet[0])
    frequences = socle.morceaux["nb_playlists"].to_numpy()
    assert (np.diff(frequences) <= 0).all()
    assert (frequences == np.bincount(socle.train_indices, minlength=socle.n_morceaux)).all()
    assert socle.song_ids[0].startswith("tube-")  # les tubes sont dans toutes les playlists
    n_train = socle.n_morceaux_train
    assert (frequences[:n_train] > 0).all() and (frequences[n_train:] == 0).all()
    # Après les morceaux du train : celui du test seul et celui des métadonnées seules.
    assert set(socle.song_ids[n_train:]) == {"inconnu-du-train", "froid-0"}
    assert socle.entiers_de(["tube-0", "pas-la"])[1] == -1


def test_metadonnees_alignees(data_complet):
    socle = cache.charger(data_complet[0])
    i = int(socle.entiers_de(["g3-7"])[0])
    ligne = socle.morceaux.row(i, named=True)
    assert ligne["song_id"] == "g3-7" and ligne["a_metadonnees"] and ligne["a_embedding"]
    assert socle.textes.row(i, named=True)["artist_name"] == "Artiste g3"
    # Tous les morceaux d'un groupe ont le même entier d'artiste, distinct de celui des tubes.
    artistes = socle.morceaux["artiste"].to_numpy()
    groupe3 = socle.entiers_de([f"g3-{t}" for t in range(5)])
    assert len(set(artistes[groupe3])) == 1
    assert artistes[groupe3[0]] != artistes[socle.entiers_de(["tube-0"])[0]]
    inconnu = int(socle.entiers_de(["inconnu-du-train"])[0])
    assert artistes[inconnu] == -1 and not socle.morceaux["a_metadonnees"][inconnu]


def test_embeddings_alignes(data_complet):
    data, infos = data_complet
    socle = cache.charger(data)
    assert infos["dimension_collab"] == DIMENSION
    assert socle.embeddings.shape == (socle.n_morceaux, DIMENSION)
    assert socle.embeddings.dtype == np.int8
    sans, avec = socle.entiers_de(["g0-0", "g0-1"])
    assert socle.echelles[sans] == 0 and not socle.embeddings[sans].any()
    assert not socle.morceaux["a_embedding"][int(sans)]
    assert socle.echelles[avec] == 0.5 and socle.embeddings[avec].any()
    vide = int(socle.entiers_de(["g1-1"])[0])
    assert socle.echelles[vide] == 0 and not socle.morceaux["a_embedding"][vide]
    assert socle.infos["n_embeddings_collab"] == socle.morceaux["a_embedding"].sum()
    assert socle.vecteurs([avec])[0] == pytest.approx(socle.embeddings[avec] * 0.5)
    # Audio : rangé dans l'ordre du fichier ; le morceau inconnu partout est ignoré.
    assert infos["n_embeddings_audio"] == 2 and socle.audio.shape[1] == 4
    tube, autre, sans = socle.entiers_de(["tube-0", "g1-1", "g2-2"])
    assert socle.audio_ligne[tube] == 0 and socle.audio_ligne[autre] == 1
    assert socle.audio_ligne[sans] == -1 and (socle.audio_ligne >= 0).sum() == 2
    assert socle.audio[socle.audio_ligne[tube]].tolist() == [1, 2, 3, 4]
    vrais = socle.vecteurs_audio([sans, autre, tube])
    assert vrais[0].tolist() == [0, 0, 0, 0]
    assert vrais[1] == pytest.approx(np.array([5, 6, 7, 8]) * 0.2)
    assert vrais[2] == pytest.approx(np.array([1, 2, 3, 4]) * 0.1)
    assert socle.morceaux["a_audio"].sum() == 2


def test_test_en_entiers_sans_les_controles(data_complet):
    socle = cache.charger(data_complet[0])
    assert socle.test["playlist_id"].to_list() == ["t0", "t1", "t2"]
    assert socle.test["scenario"].to_list() == ["titre_seul", "5_morceaux", "titre_1"]
    assert np.diff(socle.test_indptr).tolist() == [0, 5, 1]
    fournis = socle.test_indices[socle.test_indptr[1] : socle.test_indptr[2]]
    assert socle.song_ids[fournis].tolist() == ["tube-1", "g0-1", "g0-2", "g0-3", "g0-4"]


def test_matrice_creuse(data_complet):
    socle = cache.charger(data_complet[0])
    matrice = socle.matrice()
    assert matrice.shape == (501, socle.n_morceaux) and matrice.nnz == len(socle.train_indices)
    assert matrice.sum(axis=0).A1[0] == socle.morceaux["nb_playlists"][0]


def test_socle_absent(tmp_path):
    with pytest.raises(FileNotFoundError, match="banc.cache"):
        cache.charger(tmp_path)


def test_ajouter_audio_apres_coup(data_complet):
    """L'audio ajouté après coup range les mêmes vecteurs que la construction complète."""
    data, _ = data_complet
    avant = np.array(cache.charger(data).audio)
    (cache.dossier_cache(data) / "emb_audio.npy").unlink()
    infos = cache.ajouter_audio(data, dire=lambda _: None)
    socle = cache.charger(data)
    assert infos["n_embeddings_audio"] == 2 and (np.array(socle.audio) == avant).all()
    assert (socle.audio_ligne >= 0).sum() == 2
    assert socle.morceaux["a_audio"].sum() == 2
