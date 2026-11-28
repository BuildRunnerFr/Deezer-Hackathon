import numpy as np
import polars as pl
import pytest

from banc import candidats


def _entree(visibles: list[list[int]], masques: list[list[int]], scenarios=None):
    def csr(listes):
        indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
        return indptr, np.array([t for x in listes for t in x], dtype=np.int32)

    n = len(visibles)
    return candidats.Entree(
        "V",
        np.array([f"p{i}" for i in range(n)]),
        np.array(scenarios or ["titre_10"] * n, dtype=object),
        np.full(n, None, dtype=object),
        np.arange(n),
        *csr(visibles),
        *csr(masques),
    )


def test_normaliser_trie_numerote_retire_visibles_et_doublons():
    e = _entree([[7], []], [[1], [2]])
    table = candidats.normaliser(
        [1, 0, 0, 0, 0, 1], [5, 7, 3, 4, 3, 6], [0.5, 9.0, 1.0, 2.0, 3.0, 0.5], e.visibles
    )
    assert dict(table.schema) == candidats.SCHEMA
    # Playlist 0 : le 7 est visible (retiré), le 3 est en double (meilleur score gardé : 3,0).
    assert table.rows() == [(0, 3, 3.0, 1), (0, 4, 2.0, 2), (1, 5, 0.5, 1), (1, 6, 0.5, 2)]


def test_normaliser_coupe_a_300_et_refuse_les_scores_non_finis():
    table = candidats.normaliser(np.zeros(400), np.arange(400), np.arange(400, dtype=float))
    assert len(table) == 300 and table["rang"].max() == 300 and table["track_idx"][0] == 399
    with pytest.raises(ValueError, match="non finis"):
        candidats.normaliser([0], [1], [float("nan")])


def test_ecrire_puis_lire(tmp_path):
    e = _entree([[7], []], [[1], [2]])
    chemin = candidats.ecrire(
        "essai", "V", [0, 1, 0], [7, 2, 1], [1, 1, 2], e.visibles, {"k": 3}, dossier=tmp_path
    )
    assert chemin == tmp_path / "V" / "essai.parquet"
    assert chemin.with_suffix(".json").exists()
    table = candidats.lire("essai", "V", dossier=tmp_path)
    assert table.rows() == [(0, 1, 2.0, 1), (1, 2, 1.0, 1)]
    with pytest.raises(ValueError, match="hors de la découpe"):
        candidats.ecrire("essai", "V", [5], [1], [1.0], e.visibles, dossier=tmp_path)
    with pytest.raises(ValueError, match="Découpe inconnue"):
        candidats.chemin("essai", "W", tmp_path)


def test_predictions_complete_avec_le_repli_sans_visible_ni_doublon():
    e = _entree([[0, 1]], [[9]])
    table = candidats.normaliser([0, 0], [5, 2], [2.0, 1.0], e.visibles)
    pred = candidats.predictions(table, 1, repli=np.arange(100), visibles=e.visibles)
    assert pred.shape == (1, 50)
    assert pred[0, :4].tolist() == [5, 2, 3, 4]  # 0 et 1 visibles, 2 et 5 déjà pris
    assert len(set(pred[0].tolist())) == 50 and not {0, 1} & set(pred[0].tolist())
    sans_repli = candidats.predictions(table, 1)
    assert sans_repli[0, :3].tolist() == [5, 2, -1]


def test_mesurer_score_et_plafonds():
    # Playlist 0 : cachés {1, 2}, candidats 1 (rang 1) et 9 ; playlist 1 : caché {3}, rien.
    e = _entree([[0], [0]], [[1, 2], [3]], ["titre_10", "5_morceaux"])
    table = candidats.normaliser([0, 0], [1, 9], [2.0, 1.0], e.visibles)
    m = candidats.mesurer(table, e)
    assert m["par_scenario"]["titre_10"]["recall"] == pytest.approx(0.5)
    assert m["par_scenario"]["5_morceaux"]["recall"] == 0
    assert m["score"]["recall"] == pytest.approx(0.25)
    assert m["plafonds"]["global"][50] == {"rappel": 0.25, "plafond": 0.25}
    assert m["plafonds"]["titre_10"][300]["rappel"] == pytest.approx(0.5)
    assert "titre_10" in candidats.afficher(m)


def test_union_de_deux_sources_monte_le_plafond():
    e = _entree([[0]], [[1, 2]])
    a = candidats.normaliser([0], [1], [1.0], e.visibles)
    b = candidats.normaliser([0, 0], [2, 8], [5.0, 4.0], e.visibles)
    seul = candidats.mesurer(a, e)["plafonds"]["global"][300]["rappel"]
    union = candidats.mesurer([a, b], e)
    assert seul == pytest.approx(0.5)
    assert union["plafonds"]["global"][300]["rappel"] == pytest.approx(1.0)
    assert union["score"]["recall"] == pytest.approx(1.0)


def test_fusionner_additionne_les_rangs_reciproques():
    a = candidats.normaliser([0, 0], [1, 2], [9.0, 8.0])
    b = candidats.normaliser([0, 0], [2, 3], [9.0, 8.0])
    fusion = candidats.fusionner([a, b])
    assert fusion["track_idx"].to_list() == [2, 1, 3]  # le 2 est proposé par les deux sources
    assert isinstance(fusion, pl.DataFrame)


def test_fusion_par_scores_et_par_scenario():
    e = _entree([[0], [0]], [[1], [2]], ["titre_10", "titre_seul"])
    a = candidats.normaliser([0, 0, 1], [1, 2, 5], [10.0, 5.0, 3.0])
    b = candidats.normaliser([0, 1, 1], [2, 6, 5], [1.0, 4.0, 2.0])
    # Scores divisés par le maximum de la playlist : a donne (1 ; 0,5), b donne 1 au morceau 2.
    fusion = candidats.fusionner_scores([a, b], [1.0, 0.8])
    assert fusion.filter(fusion["playlist_idx"] == 0)["track_idx"].to_list() == [2, 1]
    assert fusion["score"][0] == pytest.approx(0.5 + 0.8)
    # Poids par scénario : titre_seul n'écoute que la source b, les autres que la source a.
    poids = {"defaut": {"a": 1.0}, "titre_seul": {"b": 1.0}}
    mixte = candidats.fusionner_par_scenario({"a": a, "b": b}, e, poids)
    assert mixte.filter(mixte["playlist_idx"] == 0)["track_idx"].to_list() == [1, 2]
    assert mixte.filter(mixte["playlist_idx"] == 1)["track_idx"].to_list() == [6, 5]
    assert mixte["rang"].to_list() == [1, 2, 1, 2]


def test_ecriture_refusee_hors_de_la_vue(tmp_path):
    e = _entree([[0], [0]], [[1], [2]])
    comptes = np.array([3, 1, 0, 2])  # le morceau 2 n'est dans aucune playlist de la vue
    with pytest.raises(candidats.HorsVue, match="1 candidats hors de la vue"):
        candidats.ecrire(
            "fuite",
            "V",
            [0, 1],
            [1, 2],
            [1.0, 1.0],
            e.visibles,
            dossier=tmp_path,
            compte_vue=comptes,
        )
    assert not (tmp_path / "V" / "fuite.parquet").exists()
    candidats.ecrire(
        "propre",
        "V",
        [0, 1],
        [1, 3],
        [1.0, 1.0],
        e.visibles,
        dossier=tmp_path,
        compte_vue=comptes,
    )
    table = candidats.lire("propre", "V", dossier=tmp_path)
    assert candidats.hors_vue(table, comptes) == 0
    assert candidats.hors_vue(candidats.normaliser([0], [9], [1.0]), comptes) == 1


def test_plis_b2_ont_chacun_leur_vue():
    assert "B2a" in candidats.DECOUPES and "B2d" in candidats.DECOUPES
    assert candidats.chemin("x", "B2c", "d").as_posix() == "d/B2c/x.parquet"
    assert candidats.groupes_par_vue(["V", "B2a", "B", "test", "B2b", "V2"]) == [
        ["V", "B", "V2"],
        ["B2a"],
        ["test", "controles"],
        ["B2b"],
    ]
    # Les découpes d'avant ne changent pas de groupe.
    assert candidats.groupes_par_vue(["V", "V2", "B", "test"]) == [
        ["V", "V2", "B"],
        ["test", "controles"],
    ]
    assert candidats.cle_de_vue("controles") == "test"
