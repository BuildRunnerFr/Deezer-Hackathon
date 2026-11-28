"""Lot mac-mini : découpe des tables par scénario, score par moitiés."""

import numpy as np
import polars as pl

from banc import mac_mini
from banc.comparer import Notes


def _lot(playlists):
    return pl.DataFrame(
        {
            "playlist_idx": np.array(playlists, dtype=np.int32),
            "track_idx": np.arange(len(playlists), dtype=np.int32),
            "etiquette": np.zeros(len(playlists), dtype=np.int8),
        }
    )


def test_filtrer_lot_garde_l_ordre_et_les_seules_playlists_demandees():
    lot = _lot([0, 0, 1, 2, 2, 2, 5])
    f = mac_mini.filtrer_lot(lot, np.array([2, 5]))
    assert f["playlist_idx"].to_list() == [2, 2, 2, 5]
    assert f["track_idx"].to_list() == [3, 4, 5, 6]


def test_table_filtree_saute_les_lots_vides(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    _lot([0, 0, 1]).write_parquet(source / "lot-0000.parquet")
    _lot([2, 3, 3]).write_parquet(source / "lot-0001.parquet")
    sortie = tmp_path / "cible"
    r = mac_mini.ecrire_table_filtree(sorted(source.glob("lot-*.parquet")), sortie, np.array([3]))
    assert r == {"lots": 1, "lignes": 2, "playlists": 1}
    assert [c.name for c in sortie.glob("lot-*.parquet")] == ["lot-0001.parquet"]


def test_table_filtree_efface_les_anciens_lots(tmp_path):
    source = tmp_path / "source"
    source.mkdir()
    _lot([0, 1]).write_parquet(source / "lot-0000.parquet")
    sortie = tmp_path / "cible"
    sortie.mkdir()
    _lot([9]).write_parquet(sortie / "lot-0007.parquet")
    mac_mini.ecrire_table_filtree([source / "lot-0000.parquet"], sortie, np.array([1]))
    assert [c.name for c in sortie.glob("lot-*.parquet")] == ["lot-0000.parquet"]


def test_moities_separent_pairs_et_impairs():
    notes = Notes(np.array([1.0, 0.0, 1.0, 0.5]), np.array([1.0, 0.0, 1.0, 0.5]))
    m = mac_mini.moities(notes, np.array([True, True, True, False]))
    assert m["pair"]["score"] == 1.0  # playlists 0 et 2
    assert m["impair"]["score"] == 0.0  # playlist 1 seule (la 3 n'est pas choisie)
    assert abs(m["entier"]["ndcg"] - 2 / 3) < 1e-9
