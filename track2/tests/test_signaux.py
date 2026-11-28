"""Récence (époque) et audio réduit (son)."""

import numpy as np
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import cache, masquage, signaux


def test_recence_compare_a_frequence_egale():
    #                 même tranche de fréquence (8 à 15)      autre tranche   inconnus
    pop = np.array([10, 500, 900_000, 50_000, 100, 999_999, 0, 800])
    freq = np.array([8, 9, 15, 12, 1100, 1500, 9, 0])
    r = signaux.recence(pop, freq)
    assert r[:4].tolist() == pytest.approx([0.125, 0.375, 0.875, 0.625])  # rang parmi les 4
    assert r[4] < r[5]  # dans sa propre tranche, le plus écouté est le plus récent
    assert np.isnan(r[6]) and np.isnan(r[7])  # sans métadonnées, ou jamais vu en playlist
    # Un vieux succès très présent n'est pas « récent » parce qu'il est populaire :
    assert r[4] == pytest.approx(0.25) and r[2] > r[4]


def test_recence_ecrite_dans_le_cache(data_complet):  # noqa: F811
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    resume = signaux.construire_recence(data)
    table = cache.charger(data).recence
    assert table.columns == ["recence_validation", "recence_test"]
    assert table.height == resume["morceaux"] == cache.charger(data).n_morceaux
    valeurs = table["recence_test"].to_numpy()
    assert np.nanmin(valeurs) > 0 and np.nanmax(valeurs) < 1 and 0 < resume["part_definie"] <= 1


def _vecteurs(rng, n=600):
    """Deux familles de sons, bien séparées, en 40 dimensions (comme des int8)."""
    centres = rng.normal(0, 1, (2, 40))
    famille = rng.integers(0, 2, n)
    return (centres[famille] * 60 + rng.normal(0, 8, (n, 40))).clip(-127, 127).astype(
        np.int8
    ), famille


def test_acp_garde_le_voisinage():
    rng = np.random.default_rng(0)
    vecteurs, famille = _vecteurs(rng)
    moyenne, axes, part = signaux.ajuster_acp(vecteurs, dimensions=4)
    assert axes.shape == (4, 40) and 0.5 < part <= 1
    reduit = signaux.projeter(vecteurs, moyenne, axes).astype(np.float32)
    assert reduit.shape == (600, 4) and reduit.dtype == np.float32
    u = reduit / np.linalg.norm(reduit, axis=1, keepdims=True)
    meme = (u[famille == 0][:50] @ u[famille == 0][50:100].T).mean()
    autre = (u[famille == 0][:50] @ u[famille == 1][:50].T).mean()
    assert meme > 0.8 and autre < 0  # les deux familles restent opposées après réduction
    # Un morceau sans audio (ligne nulle) reste nul.
    vide = signaux.projeter(np.zeros((2, 40), dtype=np.int8), moyenne, axes)
    assert not vide.any()


def test_cos_audio_par_couples(data_complet, monkeypatch):  # noqa: F811
    """Sur le faux `data/` : audio réduit fabriqué, centres par playlist, cosinus par couple."""
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    socle = cache.charger(data)
    rng = np.random.default_rng(1)
    reduit = rng.normal(0, 1, (socle.n_morceaux, 8)).astype(np.float16)
    reduit[5] = 0  # le morceau 5 n'a pas d'audio
    np.save(socle.dossier / "audio64.npy", reduit)
    signaux._CENTRES.clear()
    v = cache.charger_decoupe("V", data)
    i = int(np.flatnonzero(np.diff(v.visibles_indptr) >= 5)[0])
    visibles = v.visibles(i)
    visibles = visibles[visibles != 5]
    u = reduit[visibles].astype(np.float32)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    centre = u.mean(axis=0) / np.linalg.norm(u.mean(axis=0))
    candidats = np.array([int(visibles[0]), 5, 40])
    attendu = (
        reduit[candidats].astype(np.float32)
        @ centre
        / np.maximum(np.linalg.norm(reduit[candidats].astype(np.float32), axis=1), 1e-9)
    )
    obtenu = signaux.cos_audio("V", np.full(3, i), candidats, data)
    assert obtenu[0] == pytest.approx(attendu[0], abs=1e-3) and obtenu[2] == pytest.approx(
        attendu[2], abs=1e-3
    )
    assert np.isnan(obtenu[1])  # morceau sans audio
    sans_visible = int(np.flatnonzero(np.diff(v.visibles_indptr) == 0)[0])
    assert np.isnan(signaux.cos_audio("V", [sans_visible], [40], data)[0])  # « titre seul »
    table = signaux.table_audio("V", data)
    assert table.columns == ["playlist_idx", "audio_homogeneite", "audio_nb_visibles"]
    assert table.height == len(v) and table["audio_nb_visibles"][sans_visible] == 0
    assert 0 < table["audio_homogeneite"][i] <= 1
    # Le test se lit de la même façon.
    assert signaux.cos_audio("test", [1, 1], [40, 41], data).shape == (2,)
    signaux._CENTRES.clear()
