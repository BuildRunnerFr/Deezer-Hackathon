"""Lot mac-mini : tirage des négatifs, score par moitiés."""

import numpy as np

from banc import mac_mini
from banc.comparer import Notes


def test_moities_separent_pairs_et_impairs():
    notes = Notes(np.array([1.0, 0.0, 1.0, 0.5]), np.array([1.0, 0.0, 1.0, 0.5]))
    m = mac_mini.moities(notes, np.array([True, True, True, False]))
    assert m["pair"]["score"] == 1.0  # playlists 0 et 2
    assert m["impair"]["score"] == 0.0  # playlist 1 seule (la 3 n'est pas choisie)
    assert abs(m["entier"]["ndcg"] - 2 / 3) < 1e-9


def test_tirer_garde_tous_les_positifs_et_la_part_demandee():
    etiquettes = np.zeros(20_000, dtype=np.int8)
    etiquettes[:500] = 1
    garde = mac_mini.tirer(etiquettes, 0.1, graine=7, numero=3)
    assert garde[:500].all()
    assert 0.08 < garde[500:].mean() < 0.12


def test_tirer_est_rejouable_et_change_avec_la_graine_et_le_lot():
    etiquettes = np.zeros(5_000, dtype=np.int8)
    a = mac_mini.tirer(etiquettes, 0.1, graine=7, numero=0)
    assert (a == mac_mini.tirer(etiquettes, 0.1, graine=7, numero=0)).all()
    assert (a != mac_mini.tirer(etiquettes, 0.1, graine=8, numero=0)).any()
    assert (a != mac_mini.tirer(etiquettes, 0.1, graine=7, numero=1)).any()
