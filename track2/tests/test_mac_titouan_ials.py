"""Tests de `banc.mac_titouan.ials` sur données fictives : colonnes de titres, alignement des
index, repli = équation normale dense (et = `implicit.recalculate_user`)."""

import numpy as np
import pytest

from banc.mac_titouan import ials
from banc.modeles import mots_titre


def test_morceaux_gardes_et_position():
    comptes = np.array([5, 0, 3, 2, 7])
    morceaux, position = ials.morceaux_gardes(comptes, 3)
    assert morceaux.tolist() == [0, 2, 4]
    assert position.tolist() == [0, -1, 1, -1, 2]


def test_matrice_colonnes_morceaux_puis_mots():
    position = np.array([0, -1, 1, -1, 2])  # morceaux gardés 0, 2, 4
    vocab = mots_titre.vocabulaire(["Rock Noël", "rock", "noel"], min_playlists=2)
    indptr = np.array([0, 3, 4, 4])
    indices = np.array([0, 1, 4, 3])  # le 1 et le 3 ne sont pas factorisés
    m = ials.matrice(indptr, indices, ["Rock noël", None, "ROCK"], position, vocab)
    assert m.shape == (3, 3 + len(vocab))
    assert set(m[0].indices.tolist()) == {0, 2, 3 + vocab["rock"], 3 + vocab["noel"]}
    assert m[1].nnz == 0  # morceau non factorisé et titre caché
    assert m[2].indices.tolist() == [3 + vocab["rock"]]
    assert np.all(m.data == 1.0)


def test_replier_dense_resout_l_equation_normale():
    rng = np.random.default_rng(0)
    Y = rng.normal(size=(6, 3))
    m = ials.matrice(np.array([0, 2, 2]), np.array([1, 4]), [None, None], np.arange(6), {})
    u = ials.replier_dense(Y, 0.5, 10.0, m)
    y = Y[[1, 4]]
    A = Y.T @ Y + 0.5 * np.eye(3) + 9.0 * y.T @ y
    assert np.allclose(A @ u[0], 10.0 * y.sum(0), atol=1e-4)
    assert np.all(u[1] == 0)


def test_repli_implicit_egal_dense():
    implicit = pytest.importorskip("implicit")
    rng = np.random.default_rng(1)
    position = np.arange(30)
    indptr = np.concatenate([[0], np.cumsum(rng.integers(1, 6, size=40))])
    indices = rng.integers(0, 30, size=indptr[-1])
    m = ials.matrice(indptr, indices, [None] * 40, position, {})
    modele = implicit.cpu.als.AlternatingLeastSquares(
        factors=4, regularization=0.01, alpha=40.0, iterations=3, random_state=0
    )
    modele.fit(m, show_progress=False)
    dense = ials.replier_dense(modele.item_factors, 0.01, 40.0, m[:5])
    natif = ials.replier(modele, m[:5])
    assert np.allclose(dense, natif, rtol=1e-2, atol=1e-3)


def test_meilleurs_aligne_les_index_et_exclut_les_visibles():
    morceaux = np.array([10, 20, 30])
    Y = np.eye(3, dtype=np.float32)
    P = np.array([[0.1, 0.9, 0.5], [0, 0, 0]], dtype=np.float32)
    li, mo, sc = ials.meilleurs(P, Y, morceaux, 2, np.array([0, 1, 1]), np.array([20]))
    assert li.tolist() == [0, 0]
    assert mo.tolist() == [30, 10]  # 20 visible exclu ; la ligne nulle ne rend rien
    assert np.allclose(sc, [0.5, 0.1])
