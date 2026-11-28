"""La découpe figée A / B / V / V2 en entiers, sur le faux `data/` de test_cache."""

import numpy as np
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import cache, masquage

TAILLES = {"B": 60, "V": 30, "V2": 20}


@pytest.fixture(scope="module")
def decoupe(data_complet):  # noqa: F811
    data, _ = data_complet
    regle = masquage.regle_uniforme("essai", 35)
    resume = masquage.figer_decoupe(data, regle, TAILLES, graine=7)
    return data, resume


def test_tailles_et_proportions(decoupe):
    data, resume = decoupe
    noms = [s.nom for s in masquage.SCENARIOS]
    for jeu, taille in TAILLES.items():
        d = cache.charger_decoupe(jeu, data)
        assert len(d) == taille == resume["jeux"][jeu]["playlists"]
        comptes = [int((d.scenario == nom).sum()) for nom in noms]
        assert comptes == masquage.repartir(taille)
    assert resume["jeux"]["A"]["playlists"] == 501 - sum(TAILLES.values())


def test_aucune_playlist_dans_deux_jeux(decoupe):
    data, _ = decoupe
    lignes = np.concatenate([cache.charger_decoupe(j, data).lignes for j in TAILLES])
    assert len(set(lignes.tolist())) == len(lignes)
    role = cache.charger_generateurs(data).role
    for jeu in TAILLES:
        assert (role[cache.charger_decoupe(jeu, data).lignes] == cache.ROLES[jeu]).all()
    assert (role == 0).sum() == 501 - len(lignes)


def test_masquage_conforme_au_scenario(decoupe):
    data, _ = decoupe
    socle = cache.charger(data)
    par_nom = {s.nom: s for s in masquage.SCENARIOS}
    for jeu in TAILLES:
        d = cache.charger_decoupe(jeu, data)
        for i in range(len(d)):
            scenario = par_nom[d.scenario[i]]
            complete = socle.morceaux_de(d.lignes[i]).tolist()
            visibles, masques = d.visibles(i).tolist(), d.masques(i).tolist()
            assert len(visibles) == scenario.nb_visibles and len(masques) >= 10
            assert not set(visibles) & set(masques)
            assert sorted(visibles + masques) == sorted(complete)
            assert (d.titre[i] is not None) == scenario.avec_titre
            if scenario.hasard:  # sous-suite de la playlist, dans l'ordre
                positions = [complete.index(m) for m in visibles]
                assert positions == sorted(positions)
            else:
                assert visibles == complete[: scenario.nb_visibles]
                assert masques == complete[scenario.nb_visibles :]


def test_generateurs_sans_fuite(decoupe):
    """Aucun morceau masqué de B, V, V2 n'est lisible par les générateurs."""
    data, resume = decoupe
    socle = cache.charger(data)
    g = cache.charger_generateurs(data)
    assert len(g.indptr) == len(socle.train_indptr)
    assert resume["occurrences_generateurs"] == len(g.indices)
    for jeu in TAILLES:
        d = cache.charger_decoupe(jeu, data)
        for i in range(len(d)):
            vu = g.indices[g.indptr[d.lignes[i]] : g.indptr[d.lignes[i] + 1]]
            assert vu.tolist() == d.visibles(i).tolist()
            assert g.titre_visible[d.lignes[i]] == (d.titre[i] is not None)
    en_a = np.flatnonzero(g.role == 0)
    for ligne in en_a[:20]:
        vu = g.indices[g.indptr[ligne] : g.indptr[ligne + 1]]
        assert vu.tolist() == socle.morceaux_de(ligne).tolist()
    assert g.matrice().shape == (501, socle.n_morceaux)
    assert g.nb_playlists_par_morceau().sum() == len(g.indices)


def test_graine_reproductible():
    longueurs = np.full(2000, 50)
    titre = np.ones(2000, dtype=bool)
    regle = masquage.regle_uniforme("essai", 35)
    a = masquage.tirer_decoupe(longueurs, titre, regle, {"V": 100}, graine=1)
    b = masquage.tirer_decoupe(longueurs, titre, regle, {"V": 100}, graine=1)
    c = masquage.tirer_decoupe(longueurs, titre, regle, {"V": 100}, graine=2)
    assert (a["V"][0] == b["V"][0]).all() and (a["V"][0] != c["V"][0]).any()


def test_bornes_et_titre_respectes():
    rng = np.random.default_rng(0)
    longueurs = rng.integers(1, 300, 5000)
    titre = rng.random(5000) < 0.7
    bornes = {s.nom: (10, 60) for s in masquage.SCENARIOS} | {"titre_25_hasard": (101, 250)}
    regle = masquage.Regle("par-scenario", bornes)
    lignes, numeros = masquage.tirer_decoupe(longueurs, titre, regle, {"V": 700})["V"]
    for ligne, numero in zip(lignes, numeros, strict=True):
        scenario = masquage.SCENARIOS[numero]
        minimum, maximum = bornes[scenario.nom]
        assert max(minimum, scenario.nb_visibles + 1) <= longueurs[ligne] <= maximum
        assert titre[ligne] or not scenario.avec_titre


def test_pas_assez_de_playlists():
    regle = masquage.regle_uniforme("essai", 35)
    with pytest.raises(ValueError, match="éligibles"):
        masquage.tirer_decoupe(np.full(10, 50), np.ones(10, dtype=bool), regle, {"V": 100})


def test_lignes_triees_comme_le_test(decoupe):
    """Chaque jeu est trié par nombre d'albums distincts croissant (clé de tri du test)."""
    data, _ = decoupe
    albums = cache.charger(data).playlists["nb_distinct_albums"].to_numpy()
    for jeu in TAILLES:
        d = cache.charger_decoupe(jeu, data)
        cles = albums[d.lignes]
        assert (np.diff(cles) >= 0).all() and len(set(cles.tolist())) > 3
        assert d.rang_relatif[0] == 0.5 / len(d) and d.rang_relatif[-1] < 1


def test_cache_neuf_cree_la_version_1(tmp_path, monkeypatch):
    """Sur une machine neuve, `VERSION.txt` n'existe pas : la découpe part en version 1."""
    monkeypatch.delenv("BANC_DATA", raising=False)
    monkeypatch.setattr(cache, "RACINE", tmp_path / "deezer-cache")
    assert cache.version_decoupe() == 1
    assert (tmp_path / "deezer-cache" / "decoupe" / "VERSION.txt").read_text().strip() == "1"
    assert cache.dossier_decoupe() == tmp_path / "deezer-cache" / "decoupe" / "v1"
    assert cache.dossier_decoupe(version=2).name == "v2"
    (tmp_path / "deezer-cache" / "decoupe" / "VERSION.txt").write_text("2\n")
    assert cache.dossier_decoupe().name == "v2"


def test_regle_retenue():
    bornes = masquage.REGLE_RETENUE.bornes
    assert bornes["titre_25_hasard"][0] == 35
    assert {bornes[s.nom][0] for s in masquage.SCENARIOS if not s.hasard} == {20}
