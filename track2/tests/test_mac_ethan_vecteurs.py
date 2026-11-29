"""Lot mac-ethan : propagation des vecteurs, centres, tirage des exemples du deux tours."""

import numpy as np

from banc.mac_ethan import deuxtours, propagation, recherche


def _jeu():
    # 3 playlists, 5 morceaux ; le morceau 4 n'a pas de vecteur
    indptr = np.array([0, 3, 5, 7])
    indices = np.array([0, 1, 4, 2, 3, 0, 4], dtype=np.int32)
    emb = np.zeros((5, 128), dtype=np.int8)
    emb[0, 0] = emb[1, 0] = 100
    emb[2, 1] = emb[3, 1] = 100
    echelles = np.array([0.01, 0.01, 0.01, 0.01, 0.0], dtype=np.float32)
    return indptr, indices, emb, echelles


def test_propagation_moyenne_des_centres():
    indptr, indices, emb, echelles = _jeu()
    x = propagation.matrice(indptr, indices, 5)
    connu = echelles > 0
    v = propagation.propager(x, emb, echelles, connu, np.array([4]))
    # le morceau 4 est dans les playlists 0 (centre = axe 0) et 2 (centre = axe 0) : axe 0
    assert np.allclose(v[0, :2], [1.0, 0.0], atol=1e-6)


def test_centres_ignorent_les_morceaux_sans_vecteur():
    vecteurs = np.zeros((5, 128), dtype=np.float16)
    vecteurs[0, 0] = vecteurs[2, 1] = 1.0
    c = recherche.centres(vecteurs, np.array([0, 2, 3]), np.array([0, 4, 2]))
    assert np.allclose(c[0, :2], [1.0, 0.0])
    assert np.allclose(c[1, :2], [0.0, 1.0])


def test_tirage_respecte_les_scenarios():
    rng = np.random.default_rng(0)
    longueurs = rng.integers(20, 60, 200)
    indptr = np.concatenate([[0], np.cumsum(longueurs)])
    indices = np.concatenate([rng.permutation(1000)[:n] for n in longueurs]).astype(np.int32)
    tri, ent = deuxtours.coder_titres(["rock"] * 200)
    t = deuxtours.Tirage(indptr, indices, np.arange(200), tri, ent, graine=1)
    vis, tri_l, ent_l, pos, scen = t.lot(256, 8)
    nb = (vis >= 0).sum(1)
    attendu = np.array(deuxtours.NB_VISIBLES)[scen]
    assert (nb == attendu).all()
    assert ((ent_l > 0) == np.array(deuxtours.AVEC_TITRE)[scen]).all()
    for i in range(256):
        assert not set(pos[i].tolist()) & set(vis[i][vis[i] >= 0].tolist())


def test_masque_propres_egal_a_la_comparaison_directe():
    import torch

    g = torch.Generator().manual_seed(0)
    negatifs = torch.randint(0, 50, (300,), generator=g)
    propres = torch.randint(-1, 50, (7, 12), generator=g)
    attendu = torch.zeros((7, 300), dtype=torch.bool)
    for c in range(12):
        attendu |= (negatifs[None, :] == propres[:, c : c + 1]) & (propres[:, c : c + 1] >= 0)
    assert torch.equal(deuxtours.masque_propres(negatifs, propres), attendu)
