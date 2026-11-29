"""Plis supplémentaires du reclasseur (B2a, B2b...) et leurs vues, sur le faux `data/`."""

import numpy as np
import polars as pl
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import cache, masquage, signaux

TAILLES = {"B": 60, "V": 30, "V2": 20}
REGLE = masquage.regle_uniforme("essai", 35)


@pytest.fixture(scope="module")
def plis(data_complet):  # noqa: F811
    data, _ = data_complet
    masquage.figer_decoupe(data, REGLE, TAILLES, graine=7)
    resume = masquage.figer_plis("B2", 3, 50, data, REGLE)
    return data, resume


def test_plis_lus_comme_b(plis):
    data, resume = plis
    assert resume["plis"] == ["B2a", "B2b", "B2c"] == cache.plis("B2", data)
    for nom in resume["plis"]:
        d = cache.charger_decoupe(nom, data)
        assert len(d) == 50
        comptes = [int((d.scenario == s.nom).sum()) for s in masquage.SCENARIOS]
        assert comptes == masquage.repartir(50)
        albums = cache.charger(data).playlists["nb_distinct_albums"].to_numpy()[d.lignes]
        assert (np.diff(albums) >= 0).all()  # trié comme le test
    with pytest.raises(ValueError, match="Découpe inconnue"):
        cache.charger_decoupe("B9z", data)
    assert cache.plis("ZZ", data) == []


def test_plis_pris_dans_a_seulement_et_disjoints(plis):
    data, resume = plis
    role = np.asarray(cache.charger_generateurs(data).role)
    vus = []
    for nom in resume["plis"]:
        lignes = cache.charger_decoupe(nom, data).lignes
        assert (role[lignes] == cache.ROLES["A"]).all()
        vus += lignes.tolist()
    assert len(vus) == len(set(vus)) == 150
    # B, V, V2 et la vue commune n'ont pas bougé.
    assert len(cache.charger_decoupe("B", data)) == 60 and (role >= 0).all()


def test_masquage_conforme(plis):
    data, resume = plis
    socle = cache.charger(data)
    par_nom = {s.nom: s for s in masquage.SCENARIOS}
    for nom in resume["plis"]:
        d = cache.charger_decoupe(nom, data)
        for i in range(len(d)):
            scenario = par_nom[d.scenario[i]]
            complete = socle.morceaux_de(d.lignes[i]).tolist()
            vus, caches = d.visibles(i).tolist(), d.masques(i).tolist()
            assert len(vus) == scenario.nb_visibles and sorted(vus + caches) == sorted(complete)
            assert (d.titre[i] is not None) == scenario.avec_titre
            positions = [complete.index(m) for m in vus]
            assert positions == sorted(positions)  # dans l'ordre de la playlist
            if not scenario.hasard:
                assert vus == complete[: scenario.nb_visibles]


def test_aucun_cache_d_un_pli_lisible_dans_sa_vue(plis):
    """La garantie qui compte : la vue d'un pli ne contient AUCUN de ses morceaux cachés."""
    data, resume = plis
    socle = cache.charger(data)
    for nom in resume["plis"]:
        d = cache.charger_decoupe(nom, data)
        vue = cache.charger_generateurs(data, decoupe=nom)
        assert len(vue.indptr) == len(socle.train_indptr)
        dans_le_pli = np.zeros(socle.n_playlists, dtype=bool)
        dans_le_pli[d.lignes] = True
        for i, ligne in enumerate(d.lignes):
            ligne_vue = vue.indices[vue.indptr[ligne] : vue.indptr[ligne + 1]]
            assert ligne_vue.tolist() == d.visibles(i).tolist()
            assert not np.isin(d.masques(i), ligne_vue).any()
            assert vue.titre_visible[ligne] == (d.titre[i] is not None)
        # Les autres playlists (B, V, V2, autres plis compris) sont entières.
        for ligne in np.flatnonzero(~dans_le_pli)[:200]:
            assert (
                vue.indices[vue.indptr[ligne] : vue.indptr[ligne + 1]].tolist()
                == socle.morceaux_de(ligne).tolist()
            )
        assert (vue.role[d.lignes] == cache.ROLES["pli"]).all() and (
            vue.role[~dans_le_pli] == 0
        ).all()
        cachees = int(np.diff(d.masques_indptr).sum())
        assert len(vue.indices) == len(socle.train_indices) - cachees
        assert resume["jeux"][nom]["masques"] == cachees


def test_reproductible_et_independant_de_l_ordre(plis):
    data, resume = plis
    # Même sel, même socle : mêmes plis, même empreinte.
    assert masquage.figer_plis("B2", 3, 50, data, REGLE)["empreinte"] == resume["empreinte"]
    # L'ordre des lignes ne compte pas : seuls les identifiants entrent dans le tirage.
    socle = cache.charger(data)
    ids = socle.playlists["playlist_id"].to_numpy()
    longueurs = np.diff(np.asarray(socle.train_indptr))
    titre = np.ones(len(ids), dtype=bool)
    libres = np.ones(len(ids), dtype=bool)
    tirage, _ = masquage.tirer_plis(ids, longueurs, titre, libres, REGLE, 2, 40)
    permutation = np.random.default_rng(0).permutation(len(ids))
    melange, _ = masquage.tirer_plis(
        ids[permutation], longueurs[permutation], titre, libres, REGLE, 2, 40
    )
    for (a, sa), (b, sb) in zip(tirage, melange, strict=True):
        assert set(ids[a]) == set(ids[permutation][b])
        assert dict(zip(ids[a], sa, strict=True)) == dict(zip(ids[permutation][b], sb, strict=True))
    # Un autre sel donne d'autres plis.
    autre = masquage.figer_plis("B3", 3, 50, data, REGLE, sel="autre")
    assert autre["empreinte"] != resume["empreinte"]


def test_masquage_par_empreinte_stable():
    morceaux = np.arange(100, 140)
    scenario = next(s for s in masquage.SCENARIOS if s.hasard)
    a = masquage.masquer_par_empreinte(morceaux, scenario, "pid", "sel")
    b = masquage.masquer_par_empreinte(morceaux, scenario, "pid", "sel")
    assert (a[0] == b[0]).all() and len(a[0]) == 25 and len(a[1]) == 15
    assert (np.diff(a[0]) > 0).all()  # ordre d'origine conservé
    c = masquage.masquer_par_empreinte(morceaux, scenario, "autre-pid", "sel")
    assert set(a[0].tolist()) != set(c[0].tolist())


def test_colonnes_de_vue_sans_le_cache_du_pli(plis):
    data, resume = plis
    from banc import oeuvres

    signaux.construire_recence(data)
    oeuvres.construire(data, dire=lambda _: None)
    nom = resume["plis"][0]
    bilan = signaux.colonnes_de_vue(nom, data, avec_epoque=True, dire=lambda _: None)
    table = pl.read_parquet(cache.dossier_cache(data) / "par_vue" / f"{nom}.parquet")
    assert set(bilan["colonnes"]) == {"nb_playlists", "part_version", "epoque"}
    vue = cache.charger_generateurs(data, decoupe=nom)
    assert (table["nb_playlists"].to_numpy() == vue.nb_playlists_par_morceau()).all()
    complet = np.bincount(np.asarray(cache.charger(data).train_indices), minlength=table.height)
    cachees = np.asarray(cache.charger_decoupe(nom, data).masques_indices)
    # Chaque morceau caché compte une playlist de moins que dans tout l'entraînement.
    ecart = complet - table["nb_playlists"].to_numpy()
    assert (ecart == np.bincount(cachees, minlength=table.height)).all()


def test_plis_sans_biais_de_longueur():
    """Chaque case (pli, scénario) tire dans la même population. Défaut corrigé le 28 nov. :
    quand les scénarios partageaient une empreinte, la case servie juste après « 25 au hasard »
    ne recevait que des playlists courtes (part de longues 0,00 au lieu de 0,45 ici)."""
    n = 20_000
    ids = np.array([f"p{i}" for i in range(n)])
    longueurs = np.where(np.arange(n) % 2 == 0, 25, 150)  # moitié courtes, moitié longues
    tout = np.ones(n, dtype=bool)
    tirage, _ = masquage.tirer_plis(ids, longueurs, tout, tout, masquage.REGLE_RETENUE, 4, 2000)
    parts = [
        (longueurs[lignes[scenarios == k]] == 150).mean()
        for lignes, scenarios in tirage
        for k in range(5)  # les cinq scénarios où les longues et les courtes sont éligibles
    ]
    assert min(parts) > 0.35 and max(parts) < 0.60


def test_recence_commune_sans_fuite_pour_aucun_jeu(plis):
    """La vue commune ne contient aucun morceau caché de B, V, V2 ni des plis."""
    data, resume = plis
    comptes = signaux.comptes_communs(data)
    socle = cache.charger(data)
    attendu = np.bincount(np.asarray(socle.train_indices), minlength=socle.n_morceaux)
    for nom in ["B", "V", "V2", *resume["plis"]]:
        attendu = attendu - np.bincount(
            np.asarray(cache.charger_decoupe(nom, data).masques_indices), minlength=socle.n_morceaux
        )
    assert (comptes == attendu).all() and (comptes >= 0).all()
    signaux.construire_recence(data)
    table = cache.charger(data).recence
    assert "recence_commune" in table.columns
    pop = socle.morceaux["popularity_rank"].to_numpy()
    assert np.allclose(
        table["recence_commune"].to_numpy(), signaux.recence(pop, comptes), equal_nan=True
    )
