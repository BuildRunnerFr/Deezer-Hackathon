import numpy as np

from banc.mac_titouan import ease


def _donnees(graine=0, n_lignes=200, n_morceaux=60):
    rng = np.random.default_rng(graine)
    lignes = [
        np.unique(rng.choice(n_morceaux, rng.integers(2, 12), p=None)) for _ in range(n_lignes)
    ]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in lignes])])
    return indptr, np.concatenate(lignes), n_morceaux


def test_inversion_en_place_egale_formule_dense():
    indptr, indices, nm = _donnees()
    tete = ease.tete(np.bincount(indices, minlength=nm), 40)
    x = ease.restreindre(indptr, indices, ease.position(tete, nm), len(tete))
    g = ease.gram(x, bloc=7)
    attendu_g = (x.T @ x).toarray()
    assert np.allclose(g, attendu_g)
    attendu = np.linalg.inv(attendu_g.astype(np.float64) + 5.0 * np.eye(len(tete)))
    p = ease.inverser_en_place(g, 5.0, bloc=6)
    assert np.allclose(p, attendu, atol=1e-5)
    assert np.allclose(p, p.T)


def test_scores_egaux_a_b_dense_et_visibles_exclus():
    indptr, indices, nm = _donnees(1)
    tete = ease.tete(np.bincount(indices, minlength=nm), 30)
    pos = ease.position(tete, nm)
    x = ease.restreindre(indptr, indices, pos, len(tete))
    p = ease.inverser_en_place(ease.gram(x), 10.0)
    b = -p / np.diag(p)[None, :]
    np.fill_diagonal(b, 0)
    vis_indptr = np.array([0, 3, 3, 5])
    vis_indices = np.array([tete[0], tete[4], 59 if pos[59] < 0 else tete[1], tete[2], tete[7]])
    pi, ti, sc = ease.scorer(p, vis_indptr, vis_indices, pos, tete, n_cand=10, paquet=2)
    assert 1 not in set(pi.tolist())  # playlist sans visible : aucun candidat
    for k in (0, 2):
        vis = vis_indices[vis_indptr[k] : vis_indptr[k + 1]]
        cand = ti[pi == k]
        assert not set(cand.tolist()) & set(vis.tolist())
        assert set(cand.tolist()) <= set(tete.tolist())  # zéro hors vue (tête : compte >= 1)
        cols = pos[vis][pos[vis] >= 0]
        dense = b[cols].sum(axis=0)
        dense[cols] = -np.inf
        haut = np.argsort(-dense)[:10]
        assert np.allclose(np.sort(sc[pi == k]), np.sort(dense[haut]), atol=1e-4)


def test_tete_exclut_les_morceaux_absents_de_la_vue():
    comptes = np.array([0, 5, 0, 3, 3, 1])
    assert ease.tete(comptes, 10).tolist() == [1, 3, 4, 5]


def test_rappel():
    m_indptr = np.array([0, 2, 4])
    m_indices = np.array([1, 2, 3, 4])
    assert ease.rappel([0, 0, 1], [1, 9, 9], m_indptr, m_indices) == 0.25
    assert ease.rappel([0], [1], m_indptr, m_indices, lignes=[0]) == 0.5
