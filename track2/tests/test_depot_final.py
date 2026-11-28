"""Validation adverse et contrôle d'un fichier de dépôt contre une référence."""

import numpy as np
import polars as pl
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import depot_final


def _table(n_playlists, rng, decalage=0.0, facteur=1.0):
    n = n_playlists * 20
    return pl.DataFrame(
        {
            "playlist_idx": np.repeat(np.arange(n_playlists), 20).astype(np.int32),
            "track_idx": rng.integers(0, 1000, n).astype(np.int32),
            "rang_voisins": np.tile(np.arange(1, 21), n_playlists).astype(np.float32),
            "score_voisins": (rng.gamma(2.0, 1.0, n) * facteur).astype(np.float32),
            "rapport": rng.random(n).astype(np.float32),
            "bruit": (rng.normal(0, 1, n) + decalage).astype(np.float32),
        }
    )


def test_auc_par_les_rangs():
    assert depot_final.auc(np.array([0.1, 0.2, 0.8, 0.9]), np.array([0, 0, 1, 1])) == 1.0
    assert depot_final.auc(np.array([0.9, 0.8, 0.2, 0.1]), np.array([0, 0, 1, 1])) == 0.0
    assert depot_final.auc(np.array([1.0, 1.0, 1.0, 1.0]), np.array([0, 1, 0, 1])) == 0.5


def test_memes_lois_pas_de_decalage():
    rng = np.random.default_rng(0)
    a = _table(400, rng).with_columns(pl.lit(1).alias("etiquette"))  # étiquette : ignorée
    resultat = depot_final.adverse(a, _table(300, rng))
    assert 0.45 < resultat["auc"] < 0.53 and not resultat["decalage"]
    assert resultat["n_variables"] == 4  # ni les clés ni l'étiquette
    assert "pas de décalage" in depot_final.afficher_adverse(resultat)


def test_score_gonfle_detecte_et_nomme():
    """Le piège du dernier dépôt : un score brut multiplié par 1,23 sur le test."""
    rng = np.random.default_rng(1)
    resultat = depot_final.adverse(_table(400, rng), _table(400, rng, facteur=1.23))
    assert resultat["decalage"] and resultat["auc"] > 0.53
    assert resultat["variables"][0]["variable"] == "score_voisins"
    assert resultat["variables"][0]["auc_seule"] > 0.53
    texte = depot_final.afficher_adverse(resultat)
    assert "DÉCALAGE" in texte and "score_voisins" in texte


def test_variable_absente_d_un_cote_signalee():
    rng = np.random.default_rng(2)
    a = _table(100, rng).with_columns(pl.lit(1.0).alias("que_dans_a"))
    resultat = depot_final.adverse(a, _table(100, rng))
    assert resultat["variables_absentes_d_un_cote"] == ["que_dans_a"]


def test_lire_table_dossier_de_lots_et_union(tmp_path):
    rng = np.random.default_rng(3)
    for nom in ("pair", "impair"):
        (tmp_path / nom).mkdir()
        for lot in range(3):
            _table(50, rng).write_parquet(tmp_path / nom / f"lot-{lot:04d}.parquet")
    table, total = depot_final.lire_table(f"{tmp_path / 'pair'}+{tmp_path / 'impair'}", 1500)
    assert total == 6000 and 1300 < table.height < 1700
    entiere, _ = depot_final.lire_table(tmp_path / "pair" / "lot-0000.parquet", 10**9)
    assert entiere.height == 1000
    with pytest.raises(FileNotFoundError):
        depot_final.lire_table(tmp_path / "vide", 10)


def _depots(n=120):
    rng = np.random.default_rng(4)
    reference = np.array([rng.choice(5000, 50, replace=False) for _ in range(n)])
    scenarios = np.array(["titre_10", "titre_seul"] * (n // 2))
    return reference, scenarios


def test_fichier_proche_de_la_reference_sans_alerte():
    reference, scenarios = _depots()
    candidat = reference.copy()
    candidat[:, 40:] = reference[:, 40:] + 5000  # 40 morceaux communs sur 50
    resultat = depot_final.comparer_depots(candidat, reference, scenarios, n_morceaux_train=20_000)
    assert resultat["morceaux_communs_sur_50"] == pytest.approx(40)
    assert resultat["par_scenario"]["titre_10"]["meme_premier_morceau"] == 1.0
    assert resultat["par_scenario"]["titre_seul"]["playlists"] == 60
    assert resultat["alertes"] == []
    assert "Aucune alerte" in depot_final.afficher_depots(resultat, "a.csv", "b.csv")


def test_fichiers_anormaux_reperes():
    reference, scenarios = _depots()
    n = len(reference)
    # (1) Tout le monde reçoit la même liste des 50 plus fréquents : repli massif.
    repli = np.tile(np.arange(50), (n, 1))
    alertes = depot_final.comparer_depots(repli, reference, scenarios, 20_000)["alertes"]
    assert any("moitié des playlists" in a for a in alertes)
    assert any("moins de morceaux distincts" in a for a in alertes)
    # (2) Des morceaux jamais vus à l'entraînement en masse.
    inconnus = reference + 30_000
    alertes = depot_final.comparer_depots(inconnus, reference, scenarios, 20_000)["alertes"]
    assert any("jamais vus" in a for a in alertes)
    assert any("aucun morceau commun" in a for a in alertes)
    # (3) Un doublon dans une liste.
    double = reference.copy()
    double[0, 1] = double[0, 0]
    alertes = depot_final.comparer_depots(double, reference, scenarios, 20_000)["alertes"]
    assert any("deux fois le même morceau" in a for a in alertes)


def test_deux_versions_d_une_oeuvre_comptees():
    reference, scenarios = _depots(20)
    oeuvre = np.arange(40_000)
    oeuvre[reference[0, 1]] = oeuvre[reference[0, 0]]  # deux versions dans la première liste
    resultat = depot_final.comparer_depots(reference, reference, scenarios, 20_000, oeuvre)
    assert resultat["candidat"]["listes_avec_deux_versions_d_une_oeuvre"] == pytest.approx(1 / 20)
    assert resultat["par_scenario"]["titre_10"]["listes_identiques"] == 1.0


def test_mode_d_emploi_sans_argument(capsys):
    assert depot_final.main([]) == 2
    assert "adverse" in capsys.readouterr().out


# --- Convertir des prédictions en entiers, réparer, noter ---


def _parquet(tmp_path, lignes, nom="pred.parquet", colonne_rang="rang"):
    chemin = tmp_path / nom
    pl.DataFrame(
        {
            "playlist_idx": np.array([x[0] for x in lignes], dtype=np.int32),
            "track_idx": np.array([x[1] for x in lignes], dtype=np.int32),
            colonne_rang: np.array([x[2] for x in lignes], dtype=np.int16),
        }
    ).write_parquet(chemin)
    return chemin


def test_lire_predictions_et_refus(tmp_path):
    lignes = [(0, 10, 1), (0, 11, 2), (1, 12, 1)]
    pred = depot_final.lire_predictions(_parquet(tmp_path, lignes), 3)
    assert pred.shape == (3, 50) and pred[0, :3].tolist() == [10, 11, -1] and pred[2, 0] == -1
    # La colonne peut s'appeler « rank », comme dans le CSV du site.
    pred = depot_final.lire_predictions(_parquet(tmp_path, lignes, "r.parquet", "rank"), 3)
    assert pred[1, 0] == 12
    with pytest.raises(ValueError, match="rang hors"):
        depot_final.lire_predictions(_parquet(tmp_path, [(0, 1, 51)], "a.parquet"), 3)
    with pytest.raises(ValueError, match="playlist_idx hors"):
        depot_final.lire_predictions(_parquet(tmp_path, [(3, 1, 1)], "b.parquet"), 3)
    with pytest.raises(ValueError, match="deux fois"):
        depot_final.lire_predictions(_parquet(tmp_path, [(0, 1, 1), (0, 2, 1)], "c.parquet"), 3)
    pl.DataFrame({"playlist_idx": [0]}).write_parquet(tmp_path / "d.parquet")
    with pytest.raises(ValueError, match="Colonnes manquantes"):
        depot_final.lire_predictions(tmp_path / "d.parquet", 3)


def test_reparer_retire_visibles_et_doublons_puis_complete():
    pred = np.full((3, 50), -1, dtype=np.int64)
    pred[0] = np.arange(100, 150)  # saine
    pred[1, :5] = [7, 200, 200, 3, 201]  # 7 est visible, 200 en double : il reste 200, 3, 201
    # la troisième est vide
    visibles_indptr = np.array([0, 0, 2, 2])
    visibles_indices = np.array([7, 0])  # la playlist 1 fournit les morceaux 7 et 0
    frequents = np.arange(200)
    sortie, bilan = depot_final.reparer(pred, visibles_indptr, visibles_indices, frequents)
    assert sortie[0].tolist() == list(range(100, 150))
    assert sortie[1, :3].tolist() == [200, 3, 201]
    assert sortie[1, 3:6].tolist() == [1, 2, 4]  # ni 0 ni 7 (visibles), ni 3 (déjà là)
    assert sortie[2].tolist() == list(range(50))
    assert all(len(set(ligne)) == 50 for ligne in sortie.tolist())
    assert bilan["playlists_incompletes"] == 2 and bilan["playlists_vides"] == 1
    assert bilan["morceaux_visibles_retires"] == 1 and bilan["doublons_retires"] == 1
    assert bilan["places_completees"] == 47 + 50 and bilan["exemples"] == [1, 2]
    assert "RÉPARÉ : 2 playlists incomplètes" in depot_final.afficher_bilan(bilan)
    _, sain = depot_final.reparer(sortie, visibles_indptr, visibles_indices, frequents)
    assert sain["playlists_incompletes"] == 0
    assert "rien à réparer" in depot_final.afficher_bilan(sain)


@pytest.fixture
def faux_socle(data_complet, monkeypatch):  # noqa: F811
    from banc import masquage

    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    monkeypatch.setenv("BANC_DATA", str(data))
    return data


def test_convertir_puis_retour_identique(faux_socle, tmp_path):
    from banc import cache

    socle = cache.charger()
    n = len(socle.test_indptr) - 1
    rng = np.random.default_rng(0)
    libres = np.setdiff1d(np.arange(300), np.asarray(socle.test_indices))
    lignes = [
        (i, int(m), r + 1) for i in range(n) for r, m in enumerate(rng.choice(libres, 50, False))
    ]
    source = _parquet(tmp_path, lignes)
    resultat = depot_final.convertir(source, tmp_path / "a.csv")
    assert resultat["bilan"]["playlists_incompletes"] == 0 and resultat["controle"] is None
    texte = (tmp_path / "a.csv").read_text(encoding="utf-8").splitlines()
    assert texte[0] == "playlist_id,rank,track_id" and len(texte) == 1 + 50 * n
    # Aller-retour : CSV -> entiers -> CSV, fichier identique à l'octet près.
    assert depot_final.csv_vers_entiers(tmp_path / "a.csv", tmp_path / "retour.parquet") == n
    arguments = ["convertir", str(tmp_path / "retour.parquet"), str(tmp_path / "b.csv")]
    # Code 1 permis : avec 3 playlists de synthèse, l'alerte « même morceau partout » se lève.
    assert depot_final.main([*arguments, str(tmp_path / "a.csv")]) in (0, 1)
    assert (tmp_path / "a.csv").read_bytes() == (tmp_path / "b.csv").read_bytes()
    # Une playlist tronquée est complétée et signalée ; le CSV reste valide.
    tronque = _parquet(tmp_path, [x for x in lignes if not (x[0] == 1 and x[2] > 10)], "t.parquet")
    resultat = depot_final.convertir(tronque, tmp_path / "c.csv", tmp_path / "a.csv")
    assert resultat["bilan"]["playlists_incompletes"] == 1 and resultat["bilan"]["exemples"] == [1]
    assert resultat["bilan"]["places_completees"] == 40
    assert resultat["controle"]["morceaux_communs_sur_50"] > 30


def test_noter_des_predictions_de_v_et_journal(faux_socle, tmp_path, capsys):
    from banc import cache, journal

    v = cache.charger_decoupe("V")
    # Prédictions parfaites pour la première moitié, vides pour l'autre (complétées par le repli).
    lignes = [
        (i, int(m), r + 1) for i in range(len(v) // 2) for r, m in enumerate(v.masques(i)[:50])
    ]
    source = _parquet(tmp_path, lignes, "pred_V.parquet")
    assert depot_final.main(["convertir", str(source), "--decoupe", "V"]) == 0
    sortie = capsys.readouterr().out
    assert "noté sur V (30 playlists)" in sortie and "RÉPARÉ" in sortie
    derniere = journal.lire()[-1]
    assert derniere["modele"] == "verification:pred_V.parquet" and derniere["decoupe"] == "V"
    assert 0.4 < derniere["recall"] < 0.9 and derniere["score"] > 0.4


def test_controles_ajoutes_et_regles_officielles(faux_socle, tmp_path):
    """Les playlists de contrôle s'ajoutent au fichier et respectent les règles du site."""
    from banc import cache

    socle = cache.charger()
    n = len(socle.test_indptr) - 1
    libres = np.setdiff1d(np.arange(300), np.asarray(socle.test_indices))
    lignes = [(i, int(m), r + 1) for i in range(n) for r, m in enumerate(libres[:50])]
    source = _parquet(tmp_path, lignes)
    resultat = depot_final.convertir(source, tmp_path / "c.csv", controles="cooc")
    assert resultat["controles"]["playlists_du_fichier"] == n + len(socle.controles["test_ids"])
    texte = (tmp_path / "c.csv").read_text(encoding="utf-8").splitlines()
    assert len(texte) == 1 + 50 * resultat["controles"]["playlists_du_fichier"]
    # La graine de contrôle « tube-0 » n'est jamais proposée ; ses voisins de playlist le sont.
    lignes_c0 = [ligne.split(",")[2] for ligne in texte if ligne.startswith("c0,")]
    assert len(lignes_c0) == 50 and "tube-0" not in lignes_c0
    # Les règles officielles refusent ce que le site refuserait.
    ids = __import__("polars").read_parquet(
        socle.dossier / "morceaux.parquet", columns=["song_id"]
    )["song_id"]
    test, facultatives = depot_final._graines_en_texte(socle, ids)
    with pytest.raises(ValueError, match="playlist inconnue"):
        depot_final.valider_regles_officielles(tmp_path / "c.csv", test, {})
    abime = tmp_path / "abime.csv"
    abime.write_text("\n".join(texte[:-1]) + "\n", encoding="utf-8")  # 49 morceaux pour c0
    with pytest.raises(ValueError, match="50 morceaux distincts"):
        depot_final.valider_regles_officielles(abime, test, facultatives)
    seme = tmp_path / "seme.csv"
    seme.write_text("\n".join([*texte[:-1], "c0,50,tube-0"]) + "\n", encoding="utf-8")
    with pytest.raises(ValueError, match="morceau de départ"):
        depot_final.valider_regles_officielles(seme, test, facultatives)
