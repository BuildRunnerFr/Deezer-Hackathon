"""Item2vec ordonné (ORDRE 30) sur vecteurs factices : corpus, colonnes, conventions NaN, AUC.

gensim n'est pas nécessaire : les vecteurs sont fabriqués à la main."""

import numpy as np
import pytest

from banc.mac_titouan import i2v


def test_corpus_garde_l_ordre_et_les_lignes_vides(tmp_path):
    indptr = np.array([0, 3, 3, 5])
    indices = np.array([7, 2, 9, 4, 1], dtype=np.int32)
    chemin = tmp_path / "c.txt"
    assert i2v.ecrire_corpus(indptr, indices, chemin, lot=2) == 3
    assert chemin.read_text().split("\n")[:3] == ["7 2 9", "", "4 1"]


def _monde():
    rng = np.random.default_rng(0)
    vec = rng.normal(size=(5, 4)).astype(np.float32)  # morceaux 10..14
    mots = np.array([10, 11, 12, 13, 14])
    unit = i2v.normer(vec)
    ligne = i2v.table_inverse(mots, 20)
    return unit, ligne


def test_colonnes_valeurs_ordre_et_visible_sans_vecteur():
    unit, ligne = _monde()
    # playlist 0 : visibles 10, 11, 5 (sans vecteur), 12, 13 -> avec vecteur : 10, 11, 12, 13
    vis_indptr = np.array([0, 5])
    vis_indices = np.array([10, 11, 5, 12, 13])
    c = i2v.colonnes(np.array([0, 0]), np.array([14, 10]), unit, ligne, vis_indptr, vis_indices)
    s = unit[4] @ unit[[0, 1, 2, 3]].T
    assert c["i2v_cos_dernier"][0] == pytest.approx(s[-1], rel=1e-5)
    assert c["i2v_cos_3derniers"][0] == pytest.approx(s[-3:].mean(), rel=1e-5)
    assert c["i2v_cos_max"][0] == pytest.approx(s.max(), rel=1e-5)
    m = unit[[0, 1, 2, 3]].mean(axis=0)
    assert c["i2v_cos_moy"][0] == pytest.approx(unit[4] @ m / np.linalg.norm(m), rel=1e-5)
    assert c["i2v_cos_max"][1] == pytest.approx(1.0, rel=1e-5)  # candidat = un visible


def test_colonnes_moins_de_3_visibles_et_nan():
    unit, ligne = _monde()
    # p0 : un visible (11) ; p1 : aucun visible ; p2 : visibles sans vecteur (3, 99)
    vis_indptr = np.array([0, 1, 1, 3])
    vis_indices = np.array([11, 3, 99])
    p = np.array([0, 0, 0, 1, 2])
    t = np.array([12, 19, 50, 12, 12])  # 19 sans vecteur, 50 hors table
    c = i2v.colonnes(p, t, unit, ligne, vis_indptr, vis_indices)
    cos = unit[2] @ unit[1]
    for k in i2v.COLONNES:
        assert c[k][0] == pytest.approx(cos, rel=1e-5)  # un seul visible : tout égal
        assert np.isnan(c[k][1:]).all()


def test_colonnes_refuse_non_trie():
    unit, ligne = _monde()
    with pytest.raises(ValueError):
        i2v.colonnes(np.array([1, 0]), np.array([10, 10]), unit, ligne, [0, 0, 0], [])


def test_auc_par_playlist():
    p = np.array([0, 0, 0, 1, 1, 1, 2, 2])
    v = np.array([3.0, 1.0, 2.0, 1.0, np.nan, 2.0, 5.0, 4.0])
    y = np.array([1, 0, 0, 0, 1, 1, 1, 1], dtype=bool)  # playlist 2 : que des cachés
    a = i2v.auc_par_playlist(p, v, y)
    # p0 : 1,0 ; p1 définis : caché 2 > non caché 1 -> 1 ; nan_bas : (1 + 0) / 2
    assert a["definis"] == pytest.approx(1.0)
    assert a["definis_playlists"] == 2
    assert a["nan_bas"] == pytest.approx((1.0 + 0.5) / 2)


def test_auc_globale():
    assert i2v.auc([1.0, 2.0, np.nan], [0, 1, 0]) == pytest.approx(1.0)
