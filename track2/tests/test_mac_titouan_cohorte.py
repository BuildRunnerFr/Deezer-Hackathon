"""Source « cohorte » sur de petites données fictives (aucune donnée réelle lue)."""

import numpy as np

from banc.mac_titouan import cohorte as co


def csr(listes):
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    indices = np.array([m for x in listes for m in x], dtype=np.int32)
    return indptr, indices


def test_medianes_par_ligne_ignore_nan_et_lignes_vides():
    indptr, indices = csr([[0, 1, 2], [], [3], [0, 3]])
    valeurs = np.array([1990, 2000, 2010, np.nan], dtype=np.float32)
    m = co.medianes_par_ligne(indptr, indices, valeurs, lot=2)
    assert m[0] == 2000
    assert np.isnan(m[1]) and np.isnan(m[2])
    assert m[3] == 1990


def test_case_annee_borne_et_inconnue():
    cases = co.case_annee(np.array([1949.0, 1950.2, 2026.9, np.nan]))
    assert cases.tolist() == [0, 0, co.AN_MAX - co.AN_MIN, co.N_ANS - 1]


def test_par_titre_marche_et_epoque():
    codes = np.array([0, 0, 0, 1, -1])
    marche = np.array([1, 1, 2, 0, 0], dtype=np.int8)
    assert co.par_titre(codes, marche, 2, 2, "marche").tolist() == [1, -1]
    ep = np.array([1990, 2000, 2010, 1980, 1970], dtype=np.float32)
    e = co.par_titre(codes, ep, 2, 2, "epoque")
    assert e[0] == 2000 and np.isnan(e[1])


def _comptes_fictifs():
    """Six playlists : marché 0 / type 0 vers 2000 (morceaux 0-2), même marché et type vers
    1980 (morceaux 5-6), marché 1 vers 2000 (morceaux 8-9)."""
    indptr, indices = csr([[0, 1], [0, 2], [0, 1, 2], [5, 6], [5], [8, 9]])
    marche = np.array([0, 0, 0, 0, 0, 1])
    type_ = np.zeros(6, dtype=np.int64)
    epoque = np.array([2000, 2001, 1999, 1980, 1981, 2000], dtype=np.float32)
    cellules = co.cellule(marche, type_, co.case_annee(epoque))
    return co.compter_cellules(indptr, indices, cellules, 12, lot=4)


def test_cohorte_filtre_marche_type_et_fenetre():
    c = _comptes_fictifs()
    morceaux, parts, taille = c.cohorte(0, 0, 1997, 2003, reserve=10)
    assert taille == 3
    assert morceaux.tolist() == [0, 1, 2]  # 0 dans 3 playlists, puis 1 et 2 (2 chacun)
    assert np.allclose(parts, [1, 2 / 3, 2 / 3])
    morceaux, _, taille = c.cohorte(0, 0, None, None, reserve=10)
    assert taille == 5 and set(morceaux.tolist()) == {0, 1, 2, 5, 6}
    morceaux, _, taille = c.cohorte(co.JOKER, co.JOKER, None, None, reserve=2)
    assert taille == 6 and len(morceaux) == 2


def _cles(marche, type_, epoque):
    n = len(marche)
    return co.Cles(np.array(marche, np.int8), np.array(type_, np.int8),
                   np.array(epoque, np.float32), np.full(n, ""), np.full(n, ""))  # fmt: skip


def test_candidats_sans_visible_ni_exclus_et_repli():
    c = _comptes_fictifs()
    r = co.Reglages(min_playlists=3, n_max=4, niveaux=((True, True, 3.0), (False, False, None)))
    vis_indptr, vis_indices = csr([[1], [], []])
    cles = _cles([0, 0, 1], [0, 0, 0], [2000, 1980, 2000])
    p, t, s, niveau = co.candidats_cohorte(c, cles, vis_indptr, vis_indices, r,
                                           exclure={0: {2}})  # fmt: skip
    # Playlist 0 : cohorte vers 2000 (3 playlists) ; 1 visible, 2 exclu ; complété au niveau 2.
    t0 = t[p == 0].tolist()
    assert t0[0] == 0 and 1 not in t0 and 2 not in t0 and len(t0) == 4
    assert niveau[0] == 0
    # Playlist 1 : cohorte vers 1980 trop petite (2 < 3) -> repli au niveau « tout ».
    assert niveau[1] == 1
    # Playlist 2 : marché 1, une seule playlist -> repli aussi.
    assert niveau[2] == 1
    # Scores : décroissants par playlist, niveau d'abord.
    for i in range(3):
        assert np.all(np.diff(s[p == i]) <= 0)
    assert np.isfinite(s).all()


def test_candidats_sans_completer_s_arrete_au_premier_niveau():
    c = _comptes_fictifs()
    r = co.Reglages(min_playlists=1, n_max=10, completer=False,
                    niveaux=((True, True, 3.0), (False, False, None)))  # fmt: skip
    vis_indptr, vis_indices = csr([[]])
    p, t, s, niveau = co.candidats_cohorte(c, _cles([0], [0], [2000]), vis_indptr, vis_indices, r)
    assert sorted(t.tolist()) == [0, 1, 2] and niveau[0] == 0


def test_joker_epoque_inconnue():
    c = _comptes_fictifs()
    r = co.Reglages(min_playlists=1, n_max=10, completer=False)
    vis_indptr, vis_indices = csr([[]])
    _, t, _, _ = co.candidats_cohorte(c, _cles([0], [0], [np.nan]), vis_indptr, vis_indices, r)
    assert set(t.tolist()) == {0, 1, 2, 5, 6}


def test_cles_cibles_marche_par_visibles_puis_titre():
    parts = np.zeros((10, len(co.ma.MARCHES)), dtype=np.float16)
    parts[:, 1] = 1  # tous les morceaux « br »
    epoque = np.full(10, 2005, dtype=np.float32)
    vis_indptr, vis_indices = csr([[3, 4], [], []])
    titres = np.array(["sertanejo", "soiree", None], dtype=object)
    r = co.Reglages()
    cles = co.cles_cibles(vis_indptr, vis_indices, titres, parts, epoque,
                          {"soiree": 0}, {"soiree": 1990.0}, r)  # fmt: skip
    assert cles.marche.tolist() == [1, 0, -1]
    assert cles.origine_marche.tolist() == ["visibles", "titre", "aucune"]
    assert cles.epoque[0] == 2005 and cles.epoque[1] == 1990 and np.isnan(cles.epoque[2])
    assert cles.type_[2] == co.JOKER  # sans titre : joker
    assert cles.type_[0] == co.TYPES.index("genre_scene")


def test_construire_et_proposer_bout_a_bout():
    # Vue : 4 playlists « sertanejo » (graine br) et 4 « soiree » (graine fr), morceaux séparés.
    listes = [[0, 1, 2], [0, 1], [0, 2], [1, 2], [5, 6, 7], [5, 6], [5, 7], [6, 7]]
    indptr, indices = csr(listes)
    titres = np.array(["sertanejo"] * 4 + ["soiree"] * 4, dtype=object)
    epoque = np.full(10, 2010, dtype=np.float32)
    r = co.Reglages(min_playlists=2, min_meme_titre=2, n_max=5)
    modele = co.construire(indptr, indices, titres, epoque, 10, r, dire=lambda *_: None)
    vis_indptr, vis_indices = csr([[0], []])
    p, t, s, niveau, cles = co.proposer(modele, vis_indptr, vis_indices,
                                        np.array([None, "soiree"], dtype=object), r)  # fmt: skip
    assert cles.origine_marche.tolist() == ["visibles", "titre"]
    assert cles.marche[0] != cles.marche[1]
    t0 = t[p == 0].tolist()
    assert 0 not in t0 and set(t0[:2]) == {1, 2}  # même marché que le visible 0
    t1 = t[p == 1].tolist()
    assert set(t1[:3]) == {5, 6, 7}  # marché par le titre « soiree »
    assert (np.bincount(indices, minlength=10)[t] >= 1).all()  # compte >= 1 dans la vue


def test_epoque_simple_date_du_titre_et_album():
    indptr, indices = csr([[0, 1], [0], [2]])
    titres = ["annees 80", "1985", None]
    album = np.array([7, 7, 7, -1])
    artiste = np.array([1, 1, 2, -1])
    e = co.epoque_simple(indptr, indices, titres, album, artiste, 4)
    assert 1980 < e[0] < 1990 and 1980 < e[1] < 1990
    assert np.isfinite(e[2])  # par l'album
    assert np.isnan(e[3])


def _script():
    import importlib.util
    from pathlib import Path

    chemin = Path(__file__).resolve().parents[1] / "scripts" / "mac_titouan_cohorte.py"
    spec = importlib.util.spec_from_file_location("mac_titouan_cohorte", chemin)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_script_options_et_ecriture_d_un_pli(tmp_path, monkeypatch):
    s = _script()
    vus, opts = s.options(["V", "B2a", "--exclure", "a,b", "--min", "10", "--sans-completer"])
    assert vus == ["V", "B2a"] and opts["exclure"] == "a,b"
    r = s.reglages_de(opts)
    assert r.min_playlists == 10 and not r.completer and r.niveaux[0] == (True, True, 3.0)
    monkeypatch.setattr(s, "chemin_source", lambda src, d: tmp_path / d / f"{src}.parquet")

    class E:
        visibles = csr([[1], []])

        def __len__(self):
            return 2

    p = np.array([0, 0, 1], dtype=np.int32)
    t = np.array([1, 2, 3], dtype=np.int32)
    chemin = s.ecrire("cohorte", "B2a", p, t, np.ones(3), E(), np.ones(5), {"x": 1})
    table = __import__("polars").read_parquet(chemin)
    assert table["track_idx"].to_list() == [2, 3]  # le visible 1 est retiré
    import pytest

    from banc import candidats

    with pytest.raises(candidats.HorsVue):
        s.ecrire("cohorte", "B2a", p, t, np.ones(3), E(), np.array([1, 1, 0, 1, 1]), {})
