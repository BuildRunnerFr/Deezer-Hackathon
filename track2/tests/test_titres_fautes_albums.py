import numpy as np

from banc.titres import familles, fautes_albums, source


def _vue():
    """« rock » : 40 playlists de 2 albums (morceaux 0-29), 40 compilations (morceaux 30-59)."""
    rng = np.random.default_rng(3)
    listes = [rng.choice(30, 8, replace=False) for _ in range(40)]
    listes += [30 + rng.choice(30, 8, replace=False) for _ in range(40)]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    titres = np.array(["rock"] * 80, dtype=object)
    vue = familles.Vue(indptr, np.concatenate(listes).astype(np.int32), titres, 60)
    albums = np.array([2] * 40 + [100] * 40)
    return vue, albums


def _modele(vue, albums):
    base = source.construire(vue)
    famille = base.grille.famille[base.grille.codes]
    ordre = np.argsort(famille, kind="stable").astype(np.int32)
    bornes = np.searchsorted(famille[ordre], np.arange(len(base.grille.noms) + 1))
    return fautes_albums.ModeleConditionne(
        base.grille, base.frequence, base.n_playlists, base.index_voisines, kappa=2.0,
        vue_indptr=vue.indptr, vue_indices=vue.indices,
        log_albums=np.log(albums).astype(np.float32), marche_vue=np.full(80, -1, np.int8),
        ordre=ordre, bornes=bornes,
    )  # fmt: skip


def test_rangees_met_les_lignes_bout_a_bout():
    indptr = np.array([0, 2, 2, 5])
    indices = np.array([7, 8, 1, 2, 3])
    colonnes, longueurs = fautes_albums._rangees(indptr, indices, np.array([2, 0]))
    assert colonnes.tolist() == [1, 2, 3, 7, 8] and longueurs.tolist() == [3, 2]


def test_poids_nul_refait_la_source_titre():
    vue, albums = _vue()
    modele = _modele(vue, albums)
    sans, s1, _ = modele.candidats(["rock"], k=30)
    modele.beta = 0.0
    nul, s2, _ = modele.candidats(["rock"], contextes=[2.0], k=30)
    assert sans.tolist() == nul.tolist() and np.allclose(s1, s2)


def test_le_nombre_d_albums_choisit_les_bonnes_playlists():
    vue, albums = _vue()
    modele = _modele(vue, albums)
    modele.beta = 2.0
    petits, _, _ = modele.candidats(["rock", "rock"], contextes=[2.0, 100.0], k=20)
    assert (petits[0] < 30).mean() == 1.0
    assert (petits[1] >= 30).mean() == 1.0


def test_melanger_met_l_entite_devant_sans_les_visibles():
    titre = np.array([5, 6, 7, -1])
    entite = np.array([9, 6, 4])
    tete = fautes_albums.melanger(titre, entite, vus=np.array([4]), mode="tete", k=10)
    assert tete.tolist() == [9, 6, 5, 7]
    rangs = fautes_albums.melanger(titre, entite, vus=np.array([4]), mode="rangs", k=10)
    assert rangs[0] == 6  # présent dans les deux listes
