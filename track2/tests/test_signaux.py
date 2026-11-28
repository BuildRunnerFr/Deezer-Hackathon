"""Récence (époque) et audio réduit (son)."""

import numpy as np
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import cache, masquage, signaux


def test_recence_compare_a_frequence_egale():
    #                 même tranche de fréquence (8 à 15)      autre tranche   inconnus
    pop = np.array([10, 500, 900_000, 50_000, 100, 999_999, 0, 800])
    freq = np.array([8, 9, 15, 12, 1100, 1500, 9, 0])
    r = signaux.recence(pop, freq)
    assert r[:4].tolist() == pytest.approx([0.125, 0.375, 0.875, 0.625])  # rang parmi les 4
    assert r[4] < r[5]  # dans sa propre tranche, le plus écouté est le plus récent
    assert np.isnan(r[6]) and np.isnan(r[7])  # sans métadonnées, ou jamais vu en playlist
    # Un vieux succès très présent n'est pas « récent » parce qu'il est populaire :
    assert r[4] == pytest.approx(0.25) and r[2] > r[4]


def test_recence_ecrite_dans_le_cache(data_complet):  # noqa: F811
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    resume = signaux.construire_recence(data)
    table = cache.charger(data).recence
    assert table.columns == ["recence_validation", "recence_test", "recence_commune"]
    assert table.height == resume["morceaux"] == cache.charger(data).n_morceaux
    valeurs = table["recence_test"].to_numpy()
    assert np.nanmin(valeurs) > 0 and np.nanmax(valeurs) < 1 and 0 < resume["part_definie"] <= 1


def _vecteurs(rng, n=600):
    """Deux familles de sons, bien séparées, en 40 dimensions (comme des int8)."""
    centres = rng.normal(0, 1, (2, 40))
    famille = rng.integers(0, 2, n)
    return (centres[famille] * 60 + rng.normal(0, 8, (n, 40))).clip(-127, 127).astype(
        np.int8
    ), famille


def test_acp_garde_le_voisinage():
    rng = np.random.default_rng(0)
    vecteurs, famille = _vecteurs(rng)
    moyenne, axes, part = signaux.ajuster_acp(vecteurs, dimensions=4)
    assert axes.shape == (4, 40) and 0.5 < part <= 1
    reduit = signaux.projeter(vecteurs, moyenne, axes).astype(np.float32)
    assert reduit.shape == (600, 4) and reduit.dtype == np.float32
    u = reduit / np.linalg.norm(reduit, axis=1, keepdims=True)
    meme = (u[famille == 0][:50] @ u[famille == 0][50:100].T).mean()
    autre = (u[famille == 0][:50] @ u[famille == 1][:50].T).mean()
    assert meme > 0.8 and autre < 0  # les deux familles restent opposées après réduction
    # Un morceau sans audio (ligne nulle) reste nul.
    vide = signaux.projeter(np.zeros((2, 40), dtype=np.int8), moyenne, axes)
    assert not vide.any()


def test_cos_audio_par_couples(data_complet, monkeypatch):  # noqa: F811
    """Sur le faux `data/` : audio réduit fabriqué, centres par playlist, cosinus par couple."""
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    socle = cache.charger(data)
    rng = np.random.default_rng(1)
    reduit = rng.normal(0, 1, (socle.n_morceaux, 8)).astype(np.float16)
    reduit[5] = 0  # le morceau 5 n'a pas d'audio
    np.save(socle.dossier / "audio64.npy", reduit)
    signaux._CENTRES.clear()
    v = cache.charger_decoupe("V", data)
    i = int(np.flatnonzero(np.diff(v.visibles_indptr) >= 5)[0])
    visibles = v.visibles(i)
    visibles = visibles[visibles != 5]
    u = reduit[visibles].astype(np.float32)
    u /= np.linalg.norm(u, axis=1, keepdims=True)
    centre = u.mean(axis=0) / np.linalg.norm(u.mean(axis=0))
    candidats = np.array([int(visibles[0]), 5, 40])
    attendu = (
        reduit[candidats].astype(np.float32)
        @ centre
        / np.maximum(np.linalg.norm(reduit[candidats].astype(np.float32), axis=1), 1e-9)
    )
    obtenu = signaux.cos_audio("V", np.full(3, i), candidats, data)
    assert obtenu[0] == pytest.approx(attendu[0], abs=1e-3) and obtenu[2] == pytest.approx(
        attendu[2], abs=1e-3
    )
    assert np.isnan(obtenu[1])  # morceau sans audio
    sans_visible = int(np.flatnonzero(np.diff(v.visibles_indptr) == 0)[0])
    assert np.isnan(signaux.cos_audio("V", [sans_visible], [40], data)[0])  # « titre seul »
    table = signaux.table_audio("V", data)
    assert table.columns == ["playlist_idx", "audio_homogeneite", "audio_nb_visibles"]
    assert table.height == len(v) and table["audio_nb_visibles"][sans_visible] == 0
    assert 0 < table["audio_homogeneite"][i] <= 1
    tailles = signaux.ecrire_tables_audio(("V", "test"), data)
    assert tailles == {"V": len(v), "test": 3}
    import polars as pl

    ecrite = pl.read_parquet(socle.dossier / "audio_playlists_V.parquet")
    assert ecrite.height == len(v) and ecrite.columns[:3] == table.columns
    assert ecrite.columns[3] == "c00" and len(ecrite.columns) == 3 + 8
    assert np.linalg.norm(ecrite.row(i)[3:]) == pytest.approx(1.0, abs=1e-4)  # centre unitaire
    # Le test se lit de la même façon.
    assert signaux.cos_audio("test", [1, 1], [40, 41], data).shape == (2,)
    signaux._CENTRES.clear()


def test_annee_du_titre():
    assert signaux.annee_du_titre("été 2021") == 2021
    assert signaux.annee_du_titre("2019") == 2019 and signaux.annee_du_titre("top1998!") == 1998
    assert signaux.annee_du_titre("2019-2020") == 0  # deux années : on ne tranche pas
    assert signaux.annee_du_titre("soirée") == 0 and signaux.annee_du_titre(None) == 0
    assert signaux.annee_du_titre("120193") == 0 and signaux.annee_du_titre("rétro 2029") == 0


def test_annee_estimee_dixieme_centile_et_album():
    # 5 playlists ; le morceau 0 est dans celles de 2015, 2016, 2018, 2020 (et une sans année).
    listes = [[0, 1, 2], [0, 1, 3], [0, 1, 4], [0, 5], [0, 1, 2, 6]]
    annees = np.array([2015, 2016, 2018, 2020, 0], dtype=np.int16)
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    indices = np.concatenate(listes)
    album = np.array([10, 11, 11, 11, 12, -1, 11, 13])
    annee, directe = signaux.annee_estimee(indptr, indices, annees, album, 8)
    assert annee[0] == 2015 and annee[1] == 2015  # la plus petite année où ils apparaissent
    assert directe[:2].tolist() == [True, True]
    assert (
        not directe[2] and annee[2] == 2015
    )  # vu dans 1 seule playlist datée : hérite de l'album 11
    assert annee[3] == 2015 and annee[6] == 2015  # même album que le morceau 1
    assert (
        annee[4] == -1 and annee[5] == -1 and annee[7] == -1
    )  # album sans morceau daté, ou sans album


def test_annee_ecrite_dans_le_cache(data_complet):  # noqa: F811
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    resume = signaux.construire_annee(data)
    table = cache.charger(data).annee
    assert table.columns == ["annee_validation", "annee_test", "directe_validation", "directe_test"]
    assert table.height == cache.charger(data).n_morceaux
    assert (
        resume["playlists_a_annee"] == 0 and (table["annee_test"] == -1).all()
    )  # titres sans année


@pytest.mark.parametrize(
    ("titre", "attendu"),
    [
        ("été 2021", 2021.0),
        ("top 2019", 2019.0),
        ("années 80", 1984.5),
        ("anos 90", 1994.5),
        ("80s rock", 1984.5),
        ("2000's", 2004.5),
        ("1980", 1984.5),  # un nombre rond avant 2010 désigne une décennie
        ("2010", 2010.0),
        ("soirée", 0.0),
        ("2019-2020", 0.0),
        ("rétro 2029", 0.0),
        (None, 0.0),
    ],
)
def test_date_du_titre(titre, attendu):
    assert signaux.date_du_titre(titre) == attendu


def test_indice_brut_et_voies_de_secours_sans_le_morceau():
    # 4 playlists datées 2010, 2012, 2020 et une sans date.
    listes = [[0, 1, 2], [0, 1, 3], [4, 5], [0, 4, 6]]
    dates = np.array([2010, 2012, 2020, 0], dtype=np.float32)
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    indices = np.concatenate(listes)
    e1, c = signaux.indice_brut(indptr, indices, dates, 8)
    assert c.tolist() == [2, 2, 1, 1, 1, 1, 0, 0]
    assert e1[:6].tolist() == [2011, 2011, 2010, 2012, 2020, 2020] and np.isnan(e1[6])
    album = np.array([0, 0, 0, 1, 2, 2, -1, 0])
    artiste = np.array([0, 0, 0, 0, 1, 1, 1, -1])
    voies = signaux.secours(indptr, indices, e1, c, album, artiste, 8)
    # Album 0 = morceaux 0, 1, 2 (poids 2, 2, 1) : pour le morceau 0, il reste 1 et 2.
    assert voies["album"][0] == pytest.approx((2 * 2011 + 1 * 2010) / 3)
    assert voies["album"][7] == pytest.approx(
        (2 * 2011 + 2 * 2011 + 2010) / 5
    )  # jamais vu : tout l'album
    assert np.isnan(voies["album"][3]) and np.isnan(
        voies["album"][6]
    )  # seul dans son album, ou sans album
    assert voies["artiste"][6] == pytest.approx(2020)  # artiste 1 = morceaux 4 et 5
    # Propagation du morceau 6 : sa seule playlist contient 0 (poids 2/4) et 4 (poids 1/3).
    attendu = (0.5 * 2011 + (1 / 3) * 2020) / (0.5 + 1 / 3)
    assert voies["propagation"][6] == pytest.approx(attendu, rel=1e-6)
    # Le morceau 2 n'est que dans la playlist 0 : sa date vient des AUTRES (0 et 1).
    assert voies["propagation"][2] == pytest.approx(2011)
    assert voies["position"][0] == pytest.approx(0.0) and voies["position"][6] == pytest.approx(1.0)
    assert np.isnan(voies["propagation"][7]) and np.isnan(voies["position"][7])


def test_epoque_ecrite_dans_le_cache(data_complet):  # noqa: F811
    """Données de synthèse : aucun titre daté, donc aucune époque, mais la table reste lisible."""
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    signaux.construire_recence(data)
    signaux.construire_annee(data)
    cache.charger(data)  # relit le socle après écriture
    bilans = signaux.construire_epoque(data, dire=lambda _: None)
    table = cache.charger(data).annee
    assert {"epoque_validation", "epoque_test", "annee_test"} <= set(table.columns)
    assert table["epoque_test"].dtype.is_float() and table.height == cache.charger(data).n_morceaux
    assert bilans["test"]["appris"] == 0 and bilans["test"]["part_des_morceaux_dates"] == 0
    # Relancer ne duplique pas les colonnes.
    signaux.construire_epoque(data, dire=lambda _: None)
    assert cache.charger(data).annee.columns.count("epoque_test") == 1


def test_morceau_sans_voisine_datee_ni_valeur_par_defaut(data_complet, monkeypatch):  # noqa: F811
    """Un morceau sans voisine datée ne garde pas la valeur par défaut du modèle (1978) :
    il prend la date de son album, sinon de son artiste, sinon NaN. Les autres ne bougent pas."""
    import polars as pl

    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    signaux.construire_annee(data)
    socle = cache.charger(data)
    ids = socle.playlists["playlist_id"].to_list()
    titres = pl.Series("title", [f"top {2010 + i % 10}" for i in range(len(ids))])
    playlists = socle.playlists.with_columns(titres)
    monkeypatch.setattr(type(socle), "playlists", property(lambda _: playlists))
    defaut = pl.Series(np.full(socle.n_morceaux, 1978.0, dtype=np.float32))
    socle.annee.with_columns(
        defaut.alias("epoque_validation"), defaut.alias("epoque_test")
    ).write_parquet(socle.dossier / "annee.parquet")
    bilan = signaux.corriger_sans_voisin(data)
    apres = cache.charger(data).annee["epoque_validation"].to_numpy()
    vue = cache.charger_generateurs(data)
    ip, ix = np.asarray(vue.indptr), np.asarray(vue.indices)
    dates = np.array([signaux.date_du_titre(t) for t in titres.to_list()])
    dates = np.where(np.asarray(vue.titre_visible), dates, 0)
    e1, c = signaux.indice_brut(ip, ix, dates, socle.n_morceaux)
    album, artiste = socle.morceaux["album"].to_numpy(), socle.morceaux["artiste"].to_numpy()
    voies = signaux.secours(ip, ix, e1, c, album, artiste, socle.n_morceaux)
    hors = ~np.isfinite(voies["propagation"])
    assert hors.any() and (~hors).any()
    assert bilan["validation"]["sans_voisine_datee"] == int(hors.sum())
    assert np.allclose(apres[~hors], 1978.0)  # dans le domaine du modèle : inchangé
    repli = np.where(np.isfinite(voies["album"]), voies["album"], voies["artiste"])
    attendu = (c * np.nan_to_num(e1) + 3 * repli) / (c + 3)
    attendu = np.where(np.isfinite(repli), attendu, np.where(c > 0, e1, np.nan))
    assert np.allclose(apres[hors], attendu[hors], equal_nan=True, atol=1e-3)
    assert not np.any(np.isclose(apres[hors], 1978.0))  # plus aucune valeur par défaut


def test_epoque_des_visibles_sans_sa_propre_playlist(data_complet, monkeypatch):  # noqa: F811
    """La playlist à compléter ne date pas ses propres graines (défaut relevé par RN1)."""
    import polars as pl

    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    signaux.construire_annee(
        data
    )  # crée annee.parquet ; la colonne d'époque est remplacée plus bas
    socle = cache.charger(data)
    v = cache.charger_decoupe("V", data)
    vue = cache.charger_generateurs(data)
    # Titres fabriqués : chaque playlist porte une année ; époque = a priori constant 2000.
    annees = {t: 2010 + i % 10 for i, t in enumerate(socle.playlists["playlist_id"].to_list())}
    titres = [f"top {annees[pid]}" for pid in socle.playlists["playlist_id"].to_list()]
    socle_playlists = socle.playlists.with_columns(pl.Series("title", titres))
    monkeypatch.setattr(type(socle), "playlists", property(lambda _: socle_playlists))
    dates = np.array([signaux.date_du_titre(t) for t in titres])
    dates_vue = np.where(np.asarray(vue.titre_visible), dates, 0.0)
    e1, c = signaux.indice_brut(
        np.asarray(vue.indptr), np.asarray(vue.indices), dates_vue, socle.n_morceaux
    )
    epoque = ((c * np.nan_to_num(e1) + 3 * 2000.0) / (c + 3)).astype(np.float32)
    annee = cache.charger(data).annee.with_columns(pl.Series("epoque_validation", epoque))
    monkeypatch.setattr(type(socle), "annee", property(lambda _: annee))
    table = signaux.epoque_des_visibles("V", data)
    assert table.height == len(v)
    # Contrôle à la main sur une playlist titrée avec des graines.
    i = next(k for k in range(len(v)) if v.titre[k] is not None and len(v.visibles(k)) >= 5)
    ligne = int(v.lignes[i])
    attendu = []
    for g in v.visibles(i):
        reste_c = c[g] - 1
        reste_somme = c[g] * e1[g] - dates[ligne]
        attendu.append((reste_somme + 3 * 2000.0) / (reste_c + 3))
    assert table["ep_med"][i] == pytest.approx(float(np.median(attendu)), abs=1e-3)
    assert table["ep_n"][i] == len(v.visibles(i))
    # Sans titre montré (scénario sans titre), rien n'est retiré : on lit la colonne telle quelle.
    j = next(k for k in range(len(v)) if v.titre[k] is None and len(v.visibles(k)) >= 5)
    assert table["ep_med"][j] == pytest.approx(float(np.median(epoque[v.visibles(j)])), abs=1e-3)
