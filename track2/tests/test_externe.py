"""Variables externes par couple : normalisation des noms, cosinus de genres, SNEP."""

import numpy as np
from scipy import sparse

from banc import externe


def test_normaliser():
    assert externe.normaliser("The Beatles") == "beatles"
    assert externe.normaliser("Beyoncé") == "beyonce"
    assert externe.normaliser("Bigflo & Oli") == "bigflo oli"
    assert externe.normaliser(None) == ""
    parts = [externe.normaliser(x) for x in externe.SEPARATEURS.split("Ninho feat. Jul")]
    assert parts == ["ninho", "jul"]


def test_colonnes_des_couples_a_la_main():
    # 3 artistes, 3 genres : a0 = {rap}, a1 = {rap, pop}, a2 = aucun genre.
    lignes, cols = np.array([0, 1, 1]), np.array([0, 0, 1])
    val = np.array([1.0, 2**-0.5, 2**-0.5], dtype=np.float32)
    profils = sparse.csr_matrix((val, (lignes, cols)), shape=(3, 3))
    artiste_du_morceau = np.array([0, 1, 2, -1])  # morceau 3 : artiste inconnu
    # Playlist 0 : visibles = morceaux 0 et 1 ; playlist 1 : morceau 2 seul (aucun genre).
    v_ptr, v_ind = np.array([0, 2, 3]), np.array([0, 1, 2])
    pp = externe.profils_des_playlists(v_ptr, v_ind, artiste_du_morceau, profils)
    attendu = (np.array([1, 0, 0]) + np.array([2**-0.5, 2**-0.5, 0])) / 2
    assert np.allclose(pp[0], attendu) and np.allclose(pp[1], 0)
    masque = np.array([1 << 4, 0, 1 << 4], dtype=np.int32)  # a0 et a2 au SNEP en 2018
    annee = np.array([2018.0, 2010.0])
    p, t = np.array([0, 0, 0, 1]), np.array([0, 2, 3, 0])
    g, s = externe.colonnes_des_couples(p, t, pp, annee, profils, masque, artiste_du_morceau)
    assert np.isclose(g[0], attendu[0] / np.linalg.norm(attendu))
    assert np.isnan(g[1]) and np.isnan(g[2]) and np.isnan(g[3])  # sans genre / inconnu / vide
    assert s[0] == 1 and s[1] == 1 and s[2] == 0  # même année ; artiste inconnu : 0
    assert np.isnan(s[3])  # 2010 : avant les classements
