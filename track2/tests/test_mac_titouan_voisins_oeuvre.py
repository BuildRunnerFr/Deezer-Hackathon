"""Source voisins_oeuvre (banc.mac_titouan.voisins_oeuvre) : matrices jouets, puis bout en bout
sur le faux socle de test_cache / test_decoupe (variable BANC_DATA)."""

import numpy as np
import pytest
from scipy import sparse
from test_cache import data_complet  # noqa: F401  (fixtures réutilisées)
from test_decoupe import decoupe  # noqa: F401

from banc import cache, candidats
from banc.mac_titouan import oeuvres, voisins_oeuvre
from banc.modeles.voisins_playlists import Reglages, Voisinage


def csr(listes):
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    return indptr, np.array([t for x in listes for t in x], dtype=np.int32)


def test_projection_egale_au_produit_creux_et_garde_l_ordre():
    oeuvre_idx = np.array([0, 0, 1, 2, 2, 3], dtype=np.int32)
    indptr, indices = csr([[4, 3, 0, 1], [5], [], [2, 1, 0]])
    oi, ox = voisins_oeuvre.vers_oeuvres(indptr, indices, oeuvre_idx)
    assert oi.tolist() == [0, 2, 3, 3, 5]
    assert ox.tolist() == [2, 0, 3, 1, 0]  # 4 et 3 -> œuvre 2 une fois, à sa place
    x = sparse.csr_matrix((np.ones(len(indices)), indices, indptr), shape=(4, 6))
    produit = (x @ voisins_oeuvre.projection(oeuvre_idx)).toarray() > 0
    attendu = np.zeros_like(produit)
    for i in range(4):
        attendu[i, ox[oi[i] : oi[i + 1]]] = True
    assert (produit == attendu).all()


def test_graine_inconnue_trouve_ses_voisines_par_son_oeuvre():
    # Le morceau 3 n'est dans aucune playlist de la vue, mais c'est une version de l'œuvre du 0.
    oeuvre_idx = np.array([0, 1, 2, 0], dtype=np.int32)
    part = oeuvres.parts_de_version(oeuvre_idx, [5, 2, 2, 0])
    vue_indptr, vue_indices = csr([[0, 1], [0, 1], [2]])
    modele = voisins_oeuvre.VoisinageOeuvres(vue_indptr, vue_indices, 4, oeuvre_idx, part)
    p, t, s = modele.candidats(*csr([[3]]), Reglages(k=5))
    assert t.tolist() == [1]  # par l'œuvre du 0, les voisines proposent le 1
    seul = Voisinage(vue_indptr, vue_indices, 4)
    assert len(seul.candidats(*csr([[3]]), Reglages(k=5))[1]) == 0  # sans les œuvres : rien


def test_classement_par_produit_sans_limite_d_une_version():
    oeuvre_idx = np.array([0, 0, 0, 1], dtype=np.int32)
    part = np.array([0.6, 0.3, 0.1, 1.0], dtype=np.float32)
    versions = voisins_oeuvre.versions_par_oeuvre(oeuvre_idx, part)
    p, t, s = voisins_oeuvre.classer_par_produit([0, 0], [0, 1], [1.0, 0.5], versions, part, 2)
    assert t.tolist() == [0, 1, 3]  # deux versions de l'œuvre 0 (max_versions = 2), puis le 3
    assert s.tolist() == pytest.approx([0.6, 0.3, 0.5])


def test_choix_de_la_version_par_le_vote():
    oeuvre_idx = np.array([0, 0, 0, 1, 1], dtype=np.int32)
    part = np.array([0.7, 0.2, 0.1, 0.5, 0.5], dtype=np.float32)
    principale = oeuvres.version_principale(oeuvre_idx, part)
    # Playlist 0 : les voisines votent 1 (3,0) et 0 (1,0) pour l'œuvre 0 ; rien pour l'œuvre 1.
    votes = sparse.csr_matrix(np.array([[1.0, 3.0, 0, 0, 0]], dtype=np.float32))
    p, t, s = voisins_oeuvre.choisir_versions(
        [0, 0], [0, 1], [2.0, 1.0], votes, oeuvre_idx, part, principale
    )
    assert sorted(zip(t.tolist(), s.tolist(), strict=True)) == [(1, 2.0), (3, 1.0)]
    # Deux versions : la 2e (0) vaut 2,0 × 1/4 = 0,5 > seuil (moins de 50 candidats -> 0).
    p, t, s = voisins_oeuvre.choisir_versions(
        [0, 0], [0, 1], [2.0, 1.0], votes, oeuvre_idx, part, principale, deux_versions=True
    )
    assert sorted(zip(t.tolist(), s.tolist(), strict=True)) == [(0, 0.5), (1, 2.0), (3, 1.0)]
    # Seuil au 2e candidat (1,0) : 0,5 ne passe plus.
    p, t, s = voisins_oeuvre.choisir_versions(
        [0, 0], [0, 1], [2.0, 1.0], votes, oeuvre_idx, part, principale, True, rang_seuil=2
    )
    assert sorted(t.tolist()) == [1, 3]


def test_bout_en_bout_sur_le_faux_socle(decoupe, monkeypatch):  # noqa: F811
    data, _ = decoupe
    monkeypatch.setenv("BANC_DATA", str(data))
    chemin = voisins_oeuvre.lancer("V", Reglages(k=50), dire=None)
    assert chemin == data / "_candidats" / "V" / "voisins_oeuvre.parquet"
    table = candidats.lire("voisins_oeuvre", "V")
    e = candidats.entree("V")
    assert len(table) > 0 and table["rang"].max() <= 300
    for i in range(len(e)):
        propose = set(table.filter(table["playlist_idx"] == i)["track_idx"].to_list())
        assert not propose & set(
            e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]
        )
    # Table des œuvres écrite hors de git, sous data/_mac_titouan.
    socle = cache.charger()
    assert len(oeuvres.charger_oeuvres()) == socle.n_morceaux
    assert oeuvres.charger_part("V") is not None
    # Dans ce faux socle, titres et vecteurs sont tous distincts : chaque morceau est sa propre
    # œuvre, et la source doit rendre exactement les candidats de `voisins`.
    o = oeuvres.charger_oeuvres()
    assert len(np.unique(o)) == len(o)
    vue = candidats.vue("V")
    p, t, s = Voisinage(vue.indptr, vue.indices, vue.n_morceaux).candidats(
        *e.visibles, Reglages(k=50), lignes=e.lignes, ordonnee=e.ordonnee
    )
    attendu = candidats.normaliser(p, t, s, e.visibles)
    assert (
        table.select("playlist_idx", "track_idx").rows()
        == attendu.select("playlist_idx", "track_idx").rows()
    )
