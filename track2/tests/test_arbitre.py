"""Arbitre : union, mélange, variables sans fuite, table et reclasseur, sur données de synthèse."""

import dataclasses

import numpy as np
import polars as pl
import pytest

from banc import candidats, comparer
from banc.arbitre import melange, paires, reclasseur, table, union, variables


def _table(lignes):
    """Table au format commun depuis des triplets (playlist, morceau, score)."""
    p, t, s = zip(*lignes, strict=True)
    return candidats.normaliser(p, t, s)


def _entree(visibles, masques, scenarios, titres):
    def csr(listes):
        tailles = [len(x) for x in listes]
        indptr = np.concatenate([[0], np.cumsum(tailles)]).astype(np.int32)
        plat = [m for liste in listes for m in liste]
        return indptr, np.array(plat, dtype=np.int32)

    vi, vx = csr(visibles)
    mi, mx = csr(masques)
    n = len(visibles)
    return candidats.Entree(
        "V",
        np.array([f"p{i}" for i in range(n)], dtype=object),
        np.array(scenarios, dtype=object),
        np.array(titres, dtype=object),
        np.arange(n, dtype=np.int64),
        vi,
        vx,
        mi,
        mx,
    )


def _contexte(n_morceaux=40, graine=0):
    rng = np.random.default_rng(graine)
    vecteurs = rng.integers(-127, 128, size=(n_morceaux, 8)).astype(np.int8)
    normes = np.linalg.norm(vecteurs.astype(np.float32), axis=1)
    echelles = (1.0 / normes).astype(np.float32)
    echelles[5] = 0.0  # le morceau 5 n'a pas de vecteur
    vecteurs[5] = 0
    return variables.Contexte(
        freq=np.linspace(5, 1, n_morceaux).astype(np.float32),
        artiste=(np.arange(n_morceaux) // 4).astype(np.int32),
        album=(np.arange(n_morceaux) // 2).astype(np.int32),
        pop=np.arange(n_morceaux, dtype=np.float32),
        a_vecteur=echelles > 0,
        vecteurs=vecteurs,
        echelles=echelles,
    )


@pytest.fixture
def cas():
    e = _entree(
        visibles=[[0, 1, 2], [8], []],
        masques=[[3, 9, 30], [10, 11], [20, 21]],
        scenarios=["5_morceaux", "titre_1", "titre_seul"],
        titres=[None, "rock", "soirée"],
    )
    a = _table([(0, 3, 9.0), (0, 4, 5.0), (0, 9, 1.0), (1, 10, 2.0), (1, 12, 1.0), (2, 20, 3.0)])
    b = _table([(0, 9, 0.9), (0, 5, 0.5), (1, 11, 0.4), (2, 21, 0.7), (2, 22, 0.6)])
    return e, {"a": a, "b": b}


def test_union_garde_chaque_source_et_etiquette(cas):
    e, tables = cas
    u = union.etiqueter(union.unir(tables), e)
    assert union.sources_de(u) == ["a", "b"]
    assert len(u) == 10  # (0, 9) est proposé par les deux sources : une seule ligne
    ligne = u.filter((pl.col("playlist_idx") == 0) & (pl.col("track_idx") == 9)).row(0, named=True)
    assert ligne["r_a"] == 3 and ligne["r_b"] == 1 and ligne["etiquette"] == 1
    assert ligne["n_a"] == pytest.approx(1 / 9) and ligne["n_b"] == pytest.approx(1.0)
    absent = u.filter((pl.col("playlist_idx") == 0) & (pl.col("track_idx") == 4)).row(0, named=True)
    assert absent["r_b"] is None and absent["etiquette"] == 0
    assert u["etiquette"].sum() == 6
    assert len(union.unir(tables, playlists=[1])) == 3


def test_bloc_note_comme_le_banc(cas):
    e, tables = cas
    u = union.etiqueter(union.unir(tables), e)
    bloc = melange.Bloc.depuis(u, np.arange(3), e.masques_indptr)
    score = melange.melanger(u, {"a": 1.0, "b": 0.5}, "rr")
    notes = bloc.noter(score)
    classement = candidats.normaliser(u["playlist_idx"], u["track_idx"], score, n_max=None)
    pred = candidats.predictions(classement, 3)
    attendu = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    np.testing.assert_allclose(notes.ndcg, attendu.ndcg, rtol=1e-6)
    np.testing.assert_allclose(notes.recall, attendu.recall, rtol=1e-6)


def test_regler_donne_du_poids_a_la_source_utile():
    rng = np.random.default_rng(1)
    n = 60
    masques = [[100 + i, 200 + i] for i in range(n)]
    e = _entree([[i] for i in range(n)], masques, ["titre_1"] * n, ["x"] * n)
    # La source « bonne » classe un caché premier ; « bruit » ne propose que du faux, bien noté.
    bonne, bruit = [], []
    for i in range(n):
        bonne += [(i, 100 + i, 5.0), (i, 200 + i, 4.0)]
        vrac = zip(300 + rng.permutation(60), rng.random(60), strict=True)
        bonne += [(i, int(m), float(s)) for m, s in vrac]
        faux = zip(400 + np.arange(55), rng.random(55), strict=True)
        bruit += [(i, int(m), 10.0 + float(s)) for m, s in faux]
    u = union.etiqueter(union.unir({"bruit": _table(bruit), "bonne": _table(bonne)}), e)
    bloc = melange.Bloc.depuis(u, np.arange(n), e.masques_indptr)
    poids, forme, valeur = melange.regler(bloc, u, 0.34, 0.69)
    assert poids["bonne"] > poids["bruit"]
    assert valeur == pytest.approx(0.34 + 0.69)  # les deux cachés en tête partout
    a, b = melange.coefficients(0.2, 0.1)
    assert b == pytest.approx(4 * a)  # le rappel pèse (N / R)² fois plus


def test_variables_sans_fuite(cas):
    """Changer les morceaux cachés (leur nombre comme leur identité) ne change AUCUNE variable."""
    e, tables = cas
    ctx = _contexte()
    u = union.unir(tables)
    v1 = variables.calculer(u, variables.situation(e), ctx)
    autre = dataclasses.replace(
        e,
        masques_indptr=np.array([0, 1, 30, 31], dtype=np.int32),
        masques_indices=np.arange(31, dtype=np.int32),
    )
    v2 = variables.calculer(u, variables.situation(autre), ctx)
    assert v1.keys() == v2.keys() and len(v1) >= 25
    for nom in v1:
        np.testing.assert_array_equal(v1[nom], v2[nom], err_msg=nom)
    champs = {f.name for f in dataclasses.fields(variables.Situation)}
    assert not any("masque" in c or "longueur" in c for c in champs)


def test_variables_valeurs(cas):
    e, tables = cas
    ctx = _contexte()
    u = union.unir(tables)
    v = variables.calculer(u, variables.situation(e), ctx)
    cles = zip(u["playlist_idx"], u["track_idx"], strict=True)
    lignes = {(p, t): i for i, (p, t) in enumerate(cles)}
    # visibles 0, 1, 2 : artiste 0, albums 0, 0, 1 ; candidat 3 : artiste 0, album 1
    i = lignes[(0, 3)]
    assert v["part_artiste"][i] == pytest.approx(1.0)
    assert v["part_album"][i] == pytest.approx(1 / 3)
    assert v["artiste_dernier"][i] == 1 and v["album_dernier"][i] == 1
    assert v["conc_artistes"][i] == pytest.approx(1 / 3)
    assert v["conc_albums"][i] == pytest.approx(2 / 3)
    assert v["nb_visibles"][i] == 3 and v["titre_present"][i] == 0 and v["scenario"][i] == 2
    assert v["nb_sources"][lignes[(0, 9)]] == 2 and v["a_b"][i] == 1 and np.isnan(v["r_b"][i])
    vrais = ctx.vecteurs.astype(np.float32) * ctx.echelles[:, None]
    cos = vrais[3] @ vrais[[0, 1, 2]].T
    assert v["cos_moy"][i] == pytest.approx(cos.mean(), abs=1e-5)
    assert v["cos_max"][i] == pytest.approx(cos.max(), abs=1e-5)
    assert v["cos_dernier"][i] == pytest.approx(cos[2], abs=1e-5)
    assert np.isnan(v["cos_moy"][lignes[(0, 5)]])  # candidat sans vecteur
    j = lignes[(2, 20)]  # titre seul : aucun morceau visible
    assert np.isnan(v["part_artiste"][j]) and np.isnan(v["cos_moy"][j])
    assert v["titre_present"][j] == 1
    assert v["rang_relatif"][j] == pytest.approx(2.5 / 3)
    assert variables.famille_de("part_album") == "artiste"
    assert variables.famille_de("r_voisins") == "sources"
    assert variables.famille_de("cos_max") == "vecteurs"


def test_variables_noms_uniques_avec_la_source_titre(cas):
    """Une source nommée « titre » ne doit écraser aucune variable de la playlist."""
    e, tables = cas
    u = union.unir({"titre": tables["a"], "voisins": tables["b"]})
    v = variables.calculer(u, variables.situation(e), _contexte())
    assert {"a_titre", "titre_present", "a_voisins"} <= set(v)
    assert v["a_titre"].tolist() != v["titre_present"].tolist()


def test_garder_tete(cas):
    _, tables = cas
    u = table.garder_tete(union.unir(tables), 2)
    assert u.group_by("playlist_idx").len()["len"].max() == 2
    assert 9 in u.filter(pl.col("playlist_idx") == 0)["track_idx"].to_list()  # deux sources


def test_reclasseur_apprend_et_complete(tmp_path):
    """Chaîne entière sur un petit cas : table par lots, LightGBM, classement, 50 propositions."""
    rng = np.random.default_rng(3)
    n, n_morceaux = 80, 400
    visibles = [[int(m)] for m in rng.integers(0, 20, n)]
    masques = [rng.choice(np.arange(20, 120), 6, replace=False).tolist() for _ in range(n)]
    e = _entree(visibles, masques, ["titre_1"] * n, ["x"] * n)
    lignes = []
    for i in range(n):
        faux = rng.choice(np.arange(120, n_morceaux), 60, replace=False)
        lignes += [(i, int(m), float(rng.random())) for m in faux]
        lignes += [(i, int(m), 1.0 + float(rng.random())) for m in masques[i][:5]]
    tables = {"a": _table(lignes)}
    sit, ctx = variables.situation(e), _contexte(n_morceaux)
    chemins = []
    for numero, depart in enumerate(range(0, n, 20)):
        lot = table.construire_lot(tables, e, sit, ctx, np.arange(depart, depart + 20))
        chemins.append(tmp_path / f"lot-{numero:04d}.parquet")
        lot.write_parquet(chemins[-1])
    colonnes = [c for c in lot.columns if c not in table.CLES]
    etiquettes, groupes = reclasseur.etiquettes_et_groupes(chemins)
    assert groupes.sum() == len(etiquettes) and len(groupes) == n and etiquettes.sum() == 5 * n
    params = reclasseur.PARAMETRES | {"min_data_in_leaf": 5, "num_leaves": 7, "num_threads": 1}
    booster = reclasseur.entrainer(chemins[:3], colonnes, params, n_tours=20, dire=lambda _: None)
    classement = reclasseur.predire(booster, chemins[3:], colonnes)
    assert set(classement["playlist_idx"].unique().to_list()) == set(range(60, 80))
    tete = classement.filter(pl.col("rang") <= 5)
    cles = set(zip(tete["playlist_idx"].to_list(), tete["track_idx"].to_list(), strict=True))
    vrais = {(i, m) for i in range(60, 80) for m in masques[i][:5]}
    assert len(cles & vrais) >= 90  # sur 100 : le modèle a appris que le score fait foi
    # 65 candidats par playlist servie, aucun pour les autres : secours puis repli.
    pred = reclasseur.propositions(
        classement, e, secours=[tables["a"]], repli=np.arange(n_morceaux - 100, n_morceaux)
    )
    assert (pred >= 0).all()
    for i in range(n):
        assert len(set(pred[i].tolist())) == 50 and visibles[i][0] not in pred[i]
    assert reclasseur.importances(booster)[0][1] > 0


def test_paires_comptes_a_la_main():
    """Vue de 4 playlists ; la playlist à compléter a pour visibles [0, 1]."""
    listes = [[0, 5, 6, 1], [0, 6], [1, 5], [0, 1]]  # la dernière : notre playlist, réduite
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    indices = np.array([m for x in listes for m in x], dtype=np.int32)
    inverse = paires.index_inverse(indptr, indices, 8)
    assert np.asarray(inverse[1][inverse[0][0] : inverse[0][1]]).tolist() == [0, 1, 3]
    vis_indptr, vis_indices = np.array([0, 2]), np.array([0, 1])
    v = paires.calculer([0, 0, 0], [5, 6, 7], vis_indptr, vis_indices, indptr, indices, inverse, 2)
    # candidat 5 : avec 0 dans 1 playlist (sur 3 qui ont 0), avec 1 dans 2 (sur 3) ; fréquence 2
    assert v["co_cond_moy"][0] == pytest.approx((1 / 3 + 2 / 3) / 2)
    assert v["co_cond_max"][0] == pytest.approx(2 / 3)
    assert v["co_max"][0] == pytest.approx(2 / np.sqrt(2 * 3))
    assert v["co_dernier"][0] == pytest.approx(2 / np.sqrt(2 * 3))
    assert v["co_part"][0] == 1.0
    # 5 vient après 0 dans la playlist 0, après 1 dans la playlist 2 ; jamais après 1 dans la 0
    assert v["suite_moy"][0] == pytest.approx((1 / 3 + 1 / 3) / 2)
    assert v["suite_dernier"][0] == pytest.approx(1 / 3)
    # candidat 6 : avec 0 dans 2 playlists, avec 1 dans 1 (où il est AVANT 1)
    assert v["co_cond_moy"][1] == pytest.approx((2 / 3 + 1 / 3) / 2)
    assert v["suite_dernier"][1] == 0.0 and v["suite_max"][1] == pytest.approx(2 / 3)
    # candidat 7 : jamais vu
    assert v["co_max"][2] == 0.0 and v["co_part"][2] == 0.0
    # playlist sans morceau visible : variables vides
    vide = paires.calculer([0], [5], np.array([0, 0]), np.array([]), indptr, indices, inverse, 1)
    assert np.isnan(vide["co_max"][0])
    assert variables.famille_de("suite_max") == "paires"


def test_variables_titre_jointes_dans_l_ordre(tmp_path, monkeypatch):
    pl.DataFrame(
        {
            "playlist_idx": [0, 1], "a_titre": [True, False], "etage": [3, -1],
            "nb_etiquette": [9, 0], "nb_famille": [99, 0], "part_top50": [0.5, 0.0],
            "entropie_relative": [0.2, 0.0], "forme": ["serree", "jamais_vue"],
            "marche_famille": ["br", "inconnu"], "part_marche_famille": [1.0, 0.0],
            "marche_visible": ["fr", "de"], "confiance_marche": [0.9, 0.1],
            "nb_famille_marche": [3, 0],
        }
    ).write_parquet(tmp_path / "variables_titre_V.parquet")  # fmt: skip
    pl.DataFrame(
        {
            "playlist_idx": [0], "track_idx": [7], "compte_famille": [4.0],
            "part_famille": [0.25], "compte_famille_marche": [1.0],
            "part_famille_marche": [0.5], "accord_marche": [-1.0], "frequence_generale": [0.1],
        }
    ).write_parquet(tmp_path / "variables_titre_paires_V.parquet")  # fmt: skip
    par_playlist, par_couple = table.variables_titre(tmp_path, "V")
    assert par_playlist["t_forme"].to_list() == [0, 6]  # valeur inconnue : code de repli
    assert par_playlist["t_marche_famille"].to_list() == [2, 5]
    assert par_playlist["t_nb_famille"][0] == pytest.approx(np.log(100))
    assert par_couple["t_compte_famille"][0] == pytest.approx(np.log(5))
    assert variables.famille_de("t_part_famille") == "titres"


def test_variables_oeuvres(cas):
    e, tables = cas
    ctx = _contexte()
    ctx.oeuvre = (np.arange(40) // 3).astype(np.int32)  # morceaux 0, 1, 2 : même œuvre ; 3, 4, 5…
    ctx.part_version = np.full(40, 0.25, dtype=np.float32)
    ctx.nb_versions = np.full(40, np.log1p(3), dtype=np.float32)
    u = union.unir(tables)
    v = variables.calculer(u, variables.situation(e), ctx, familles=("oeuvres",))
    assert set(v) == {"version_part", "version_nb", "oeuvre_visible"}
    cles = list(zip(u["playlist_idx"], u["track_idx"], strict=True))
    # playlist 1 : visible 8 (œuvre 2, avec 6 et 7) ; candidats 10, 11, 12 : œuvres 3, 3, 4
    assert v["oeuvre_visible"][cles.index((1, 10))] == 0
    # playlist 0 : visibles 0, 1, 2 (œuvre 0) ; candidat 3 : œuvre 1
    assert v["oeuvre_visible"][cles.index((0, 3))] == 0
    ctx.oeuvre[3] = 0  # le candidat 3 devient une autre version d'un morceau visible
    v = variables.calculer(u, variables.situation(e), ctx, familles=("oeuvres",))
    assert v["oeuvre_visible"][cles.index((0, 3))] == 1
    assert v["version_part"][0] == pytest.approx(0.25)
    assert variables.famille_de("version_nb") == "oeuvres"


def test_candidats_jamais_vus_retires(cas):
    """Fuite du 28 nov. : un candidat absent de la vue des sources ne doit pas entrer en table."""
    _, tables = cas
    freq = np.ones(40, dtype=np.float32)
    freq[[3, 21]] = 0.0  # morceaux jamais vus par les sources
    propres = table.retirer_jamais_vus(tables, freq)
    a, b = propres["a"], propres["b"]
    assert 3 not in a["track_idx"].to_list() and 21 not in b["track_idx"].to_list()
    assert a.filter(pl.col("playlist_idx") == 0)["rang"].to_list() == [1, 2]  # 4 puis 9
    assert a.filter(pl.col("playlist_idx") == 0)["track_idx"].to_list() == [4, 9]
    assert b.filter(pl.col("playlist_idx") == 2)["track_idx"].to_list() == [22]
    assert len(a) == len(tables["a"]) - 1 and len(b) == len(tables["b"]) - 1
    assert table.retirer_jamais_vus(tables, np.ones(40, dtype=np.float32))["a"] is tables["a"]


def test_signaux_recence_annee_et_votes():
    from banc.arbitre import signaux_table

    rec = np.array([0.1, 0.5, 0.9, 0.3, np.nan], dtype=np.float32)
    annee = np.array([2000, 2010, np.nan, 2015, 1990], dtype=np.float32)
    vis = np.full((2, 25), -1)
    vis[0, :3] = [0, 1, 2]  # playlist 0 : récences 0,1 / 0,5 / 0,9 ; années 2000, 2010, inconnue
    p_local, t = np.array([0, 0, 1]), np.array([3, 4, 3])
    v = signaux_table.par_morceau(rec, annee, vis, p_local, t)
    assert v["g_rec_ecart"][0] == pytest.approx(0.2)  # |0,3 − médiane 0,5|
    assert v["g_annee_ecart"].tolist()[:2] == [5.0, -20.0]  # 2015 et 1990 face à 2010
    # candidat sans récence, puis playlist sans morceau visible
    assert np.isnan(v["g_rec_ecart"][1]) and np.isnan(v["g_rec_ecart"][2])
    assert np.isnan(v["g_annee_ecart"][2])
    votes = pl.DataFrame(
        {
            "playlist_idx": [0, 0], "artiste": [7, 8],
            "g_vote": [1.0, 0.5], "g_vote_rang": [1.0, 2.0],
        },
        schema_overrides={"playlist_idx": pl.Int32, "artiste": pl.Int32},
    )  # fmt: skip
    par_playlist = pl.DataFrame(
        {
            "playlist_idx": [0, 1], "artiste_titre_egal": [-1, 9],
            "artiste_titre_contient": [8, -1],
            "g_type": [3, 0], "g_audio_homog": [0.7, None],
        },
        schema_overrides={"playlist_idx": pl.Int32, "g_type": pl.Int8},
    )  # fmt: skip
    a = signaux_table.par_artiste([0, 0, 1, 1], [8, 5, 9, -1], votes, par_playlist)
    assert a["g_vote"][0] == 0.5 and a["g_vote_rang"][0] == 2.0 and np.isnan(a["g_vote"][1])
    assert a["g_artiste_titre"].tolist() == [1, 0, 1, 0]  # un artiste inconnu (-1) ne compte pas
    assert a["g_type"].tolist() == [3, 3, 0, 0] and np.isnan(a["g_audio_homog"][2])
    assert variables.famille_de("g_vote") == "signaux"


def test_poids_idcg_par_playlist():
    etiquettes = np.array([1, 0, 1, 0, 0, 0, 1], dtype=np.float32)
    groupes = np.array([4, 2, 1])  # 2 cachés, aucun, 1
    w = reclasseur.poids_idcg(etiquettes, groupes)
    deux = 1.0 + 1.0 / np.log2(3)
    np.testing.assert_allclose(w, [deux] * 4 + [0.0, 0.0] + [1.0], rtol=1e-6)


def test_contexte_de_liste():
    from banc.arbitre import contexte

    lot = pl.DataFrame(
        {
            "playlist_idx": [0, 0, 0, 0, 1, 1],
            "track_idx": [0, 1, 2, 3, 4, 5],
            "rrf": [0.4, 0.1, 0.3, 0.2, 0.5, 0.5],
            "co_moy": [0.1, 0.9, np.nan, 0.5, 0.2, 0.1],
            "freq": [1.0, 2.0, 3.0, 4.0, 1.0, 1.0],
        }
    )
    artiste = np.array([7, 7, 8, -1, 7, 7])  # les morceaux 0 et 1 du même artiste ; 3 inconnu
    album = np.array([1, 2, 2, -1, 3, 3])
    v = contexte.calculer(lot, artiste, album)
    assert v["l_rang_rrf"][:4].tolist() == [1, 4, 2, 3]
    assert v["l_art_rrf"][0] == pytest.approx(0.5) and v["l_art_n"][:4].tolist() == [2, 2, 1, 1]
    assert v["l_art_rang"][:2].tolist() == [1, 2]  # 0 avant 1 parmi les morceaux de l'artiste 7
    assert v["l_alb_n"][:4].tolist() == [1, 2, 2, 1] and v["l_alb_rrf"][1] == pytest.approx(0.4)
    assert v["l_q_co_moy"][1] == 0.0 and np.isnan(v["l_q_co_moy"][2])  # vide reste vide
    assert v["l_q_freq"][3] == 0.0 and v["l_q_freq"][0] == pytest.approx(0.75)
    assert v["l_art_n"][4] == 2 and v["l_art_top50"][4] == 2  # autre playlist : à part
    assert variables.famille_de("l_art_rrf") == "contexte"


def test_vote_dense_a_la_main():
    from banc.arbitre import paires, vote

    listes = [[0, 5, 6, 1], [0, 6], [1, 5], [9, 8]]  # 4 playlists de la vue
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    indices = np.array([m for x in listes for m in x], dtype=np.int32)
    inverse = paires.index_inverse(indptr, indices, 10)
    artiste = np.array([0, 0, -1, -1, -1, 3, 4, -1, 5, 6])
    vis_indptr, vis_indices = np.array([0, 2]), np.array([0, 1])  # notre playlist voit 0 et 1
    v = vote.calculer([0, 0, 0], [5, 6, 8], vis_indptr, vis_indices, indptr, indices, inverse,
                      artiste, 2)  # fmt: skip
    # fréquences : 0 et 1 dans 2 playlists chacun ; N = 4 ; w = ln(1 + 4/2) = ln 3
    w = np.log(3.0)
    s = {0: 2 * w / np.sqrt(4), 1: w / np.sqrt(2), 2: w / np.sqrt(2)}  # la 4e n'est pas voisine
    total = sum(s.values())
    assert v["vd_s1"][0] == pytest.approx((s[0] + s[2]) / total, rel=1e-5)  # 5 : voisines 0, 2
    assert v["vd_s1"][1] == pytest.approx((s[0] + s[1]) / total, rel=1e-5)  # 6 : voisines 0, 1
    assert v["vd_s1"][2] == 0.0  # 8 : seulement dans une non-voisine
    # 5 vient après le dernier visible dans la voisine 2 seulement (dans la 0, 1 est après 5)
    assert v["vd_apres"][0] == pytest.approx(s[2] / (s[0] + s[2]), rel=1e-5)
    assert v["vd_art"][0] == pytest.approx(v["vd_s1"][0], rel=1e-5)  # artiste 3 : seul le 5
    assert v["vd_q_s1"][2] == pytest.approx(2 / 3)
    assert variables.famille_de("vd_s1") == "vote"


def test_deux_passes_premier_tri_et_soi_exclu():
    from banc.arbitre import deux_passes, paires

    listes = [[0, 5, 6, 1], [0, 6], [1, 5], [5, 6]]  # vue des sources
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    indices = np.array([m for x in listes for m in x], dtype=np.int32)
    inverse = paires.index_inverse(indptr, indices, 10)
    lot = pl.DataFrame(
        {
            "playlist_idx": np.array([1, 1, 1], dtype=np.int32),
            "track_idx": np.array([5, 6, 0], dtype=np.int32),
            "rrf": [0.3, 0.2, 0.1],
        }
    )
    vec = np.zeros((10, 4), dtype=np.int8)
    vec[5] = vec[6] = [100, 0, 0, 0]  # 5 et 6 : même vecteur
    vec[0] = [0, 100, 0, 0]
    ech = np.full(10, 0.01, dtype=np.float32)
    v = deux_passes.calculer(lot, 3, indptr, indices, inverse, vec, ech, k_top=2, k_lignes=2)
    # top 2 de la playlist 1 par rrf : 5 puis 6 ; seules les lignes de rang <= 2 sont calculées
    assert np.isnan(v["k2_co_moy"][2])
    # 5 face au top sans lui-même = face à 6 seul : n(5, 6) = 2 (playlists 0 et 3), f5 = f6 = 3
    assert v["k2_co_moy"][0] == pytest.approx(2 / 3, rel=1e-5)
    assert v["k2_co_max"][0] == pytest.approx(2 / 3, rel=1e-5)
    assert v["k2_cond_moy"][0] == pytest.approx(2 / 3, rel=1e-5)
    assert v["cos2_moy"][0] == pytest.approx(1.0) and v["cos2_max"][1] == pytest.approx(1.0)
    assert variables.famille_de("k2_part") == "deux_passes"
    assert variables.famille_de("cos2_max") == "deux_passes"


def test_un_pli_a_sa_propre_vue():
    """Un pli B2 ne relit jamais les fichiers gardés de la vue commune (qui le contient en
    entier, cachés compris)."""
    assert variables.nom_de_vue("V") == variables.nom_de_vue("B") == "validation"
    assert variables.nom_de_vue("test") == variables.nom_de_vue("controles") == "test"
    assert variables.nom_de_vue("B2a") == "B2a" and variables.nom_de_vue("B2c") == "B2c"


def test_pile_rang_dans_artiste_et_paires_idf():
    from banc.arbitre import paires, pile

    freq = np.array([5.0, 9.0, 1.0, 0.0, 3.0], dtype=np.float32)
    artiste = np.array([1, 1, 1, 1, -1])
    rang, nb = pile.rangs_dans_artiste(freq, artiste)
    assert rang[:3].tolist() == [2.0, 1.0, 3.0]  # 1 = le plus fréquent de l'artiste 1
    assert np.isnan(rang[3]) and np.isnan(rang[4])  # non vu ; sans artiste
    assert nb[0] == pytest.approx(np.log1p(3))
    # IDF : la vue a 4 playlists ; visibles 0 (dans 3 playlists) et 1 (dans 1)
    listes = [[0, 5], [0, 5], [0, 6], [1, 6]]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    indices = np.array([m for x in listes for m in x], dtype=np.int32)
    inverse = paires.index_inverse(indptr, indices, 8)
    v = paires.calculer([0, 0], [5, 6], np.array([0, 2]), np.array([0, 1]), indptr, indices,
                        inverse, 1)  # fmt: skip
    s5 = [2 / np.sqrt(2 * 3), 0.0]  # 5 : avec 0 dans 2 playlists ; jamais avec 1
    s6 = [1 / np.sqrt(2 * 3), 1 / np.sqrt(2 * 1)]
    w = [np.log(4 / 3), np.log(4 / 1)]
    assert v["co_idf_moy"][0] == pytest.approx(np.dot(w, s5) / sum(w), rel=1e-5)
    assert v["co_idf_moy"][1] == pytest.approx(np.dot(w, s6) / sum(w), rel=1e-5)
    assert v["co_3_premiers"][1] == pytest.approx(np.mean(s6), rel=1e-5)
    assert variables.famille_de("h_cos_top3") == "pile"


def test_greffe_des_mac_sur_un_faux_fichier(tmp_path):
    from banc.arbitre import greffe

    lot = pl.DataFrame(
        {"playlist_idx": [3, 3, 4, 4], "track_idx": [10, 11, 10, 12]},
        schema={"playlist_idx": pl.Int32, "track_idx": pl.Int32},
    )
    livre = pl.DataFrame(
        {
            "playlist_idx": [4, 3, 3, 4, 9],  # dans le désordre, avec une playlist hors du lot
            "track_idx": [12, 11, 10, 10, 1],
            "s": [4.0, 2.0, 1.0, 3.0, 9.0],
        },
        schema={"playlist_idx": pl.Int32, "track_idx": pl.Int32, "s": pl.Float32},
    )
    livre.write_parquet(tmp_path / "f-V.parquet")
    liv = greffe.Livraison("essai", str(tmp_path / "f-{decoupe}.parquet"), ["s"])
    cols, part = greffe.joindre(lot, pl.scan_parquet(liv.chemin("V")), liv)
    assert cols["x_s"].tolist() == [1.0, 2.0, 3.0, 4.0] and part == 1.0  # aligné sur le lot
    liv.z = {"s"}
    cols, _ = greffe.joindre(lot, pl.scan_parquet(liv.chemin("V")), liv)
    assert cols["x_s"][:2].tolist() == pytest.approx([-0.7071, 0.7071], abs=1e-3)
    manque = lot.vstack(pl.DataFrame({"playlist_idx": [4], "track_idx": [99]}, schema=lot.schema))
    _, part = greffe.joindre(manque, pl.scan_parquet(liv.chemin("V")), liv)
    assert part == pytest.approx(0.8)  # un couple absent du fichier : couverture < 1
    assert variables.famille_de("x_s") == "mac" and variables.famille_de("i_r_v1000") == "i12"
