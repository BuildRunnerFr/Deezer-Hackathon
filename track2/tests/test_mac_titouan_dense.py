"""Colonnes denses (ORDRE 28) sur données fictives : valeurs, conventions des absents, ordre."""

import numpy as np
import pytest

from banc.mac_titouan import dense, ease


def test_rang_dans_groupe_egalites_par_ordre():
    p = np.array([0, 0, 0, 1, 1])
    v = np.array([1.0, 3.0, 1.0, 0.0, 2.0])
    assert dense.rang_dans_groupe(p, v).tolist() == [2, 1, 3, 2, 1]


def test_bornes_refuse_non_trie():
    with pytest.raises(ValueError):
        dense.bornes(np.array([1, 0]))


def test_colonnes_als_valeurs_et_conventions():
    rng = np.random.default_rng(0)
    V = rng.normal(size=(4, 3)).astype(np.float32)  # morceaux 10, 11, 12, 13
    position = np.full(20, -1)
    position[[10, 11, 12, 13]] = [0, 1, 2, 3]
    U = rng.normal(size=(3, 3)).astype(np.float32)
    # playlist 0 : visibles 10, 5 (sans facteur), 11 ; playlist 1 : aucun visible ; 2 : visible 7
    vis_indptr = np.array([0, 3, 3, 4])
    vis_indices = np.array([10, 5, 11, 7])
    p = np.array([0, 0, 0, 1, 2])
    t = np.array([12, 19, 13, 12, 25])  # 19 sans facteur, 25 hors de position
    c = dense.colonnes_als(p, t, U, V, position, vis_indptr, vis_indices)
    d = V[2] @ U[0]
    assert c["als_dot"][0] == pytest.approx(d, rel=1e-5)
    assert c["als_cos"][0] == pytest.approx(
        d / (np.linalg.norm(V[2]) * np.linalg.norm(U[0])), rel=1e-4
    )
    s = np.array([V[2] @ V[0], V[2] @ V[1]])
    assert c["als_max_vis"][0] == pytest.approx(s.max(), rel=1e-5)
    w = np.array([0.8**2, 0.8**0])  # L = 3, positions 1 et 3
    assert c["als_fin_vis"][0] == pytest.approx((s * w).sum() / w.sum(), rel=1e-5)
    for col in ("als_dot", "als_cos", "als_max_vis", "als_fin_vis"):
        assert c[col][1] == 0 and c[col][4] == 0  # candidat sans facteur
    assert c["als_max_vis"][3] == 0 and c["als_fin_vis"][3] == 0  # playlist sans visible
    assert c["als_dot"][3] != 0
    r = c["als_rang_liste"]
    assert sorted(r[:3].tolist()) == [1, 2, 3] and r[3] == 1 and r[4] == 1


def test_score_ease_couples_egal_au_scorer():
    rng = np.random.default_rng(1)
    n_m = 12
    X = (rng.random((30, n_m)) < 0.3).astype(np.float32)
    tete = np.arange(8)
    pos = ease.position(tete, n_m)
    G = (X[:, :8].T @ X[:, :8]).astype(np.float32)
    P = np.linalg.inv(G + 5 * np.eye(8)).astype(np.float32)
    vis_indptr = np.array([0, 2, 3, 3])
    vis_indices = np.array([0, 3, 10])
    pi, ti, sc = ease.scorer(P, vis_indptr, vis_indices, pos, tete, n_cand=8)
    s = dense.score_ease_couples(P, pi, ti, vis_indptr, vis_indices, pos)
    assert np.allclose(s, sc, atol=1e-5)
    # hors tête, playlist sans visible de tête, et candidat visible (poids B, diagonale nulle)
    p = np.array([0, 0, 1, 2])
    t = np.array([9, 0, 2, 1])
    s2 = dense.score_ease_couples(P, p, t, vis_indptr, vis_indices, pos)
    B = -P / np.diag(P)[None, :]
    np.fill_diagonal(B, 0)
    assert s2[0] == 0 and s2[2] == 0 and s2[3] == 0
    assert s2[1] == pytest.approx(B[3, 0], abs=1e-5)
