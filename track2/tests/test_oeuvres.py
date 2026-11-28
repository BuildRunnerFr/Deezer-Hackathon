"""Table des œuvres : nettoyage des titres et regroupement des versions."""

import numpy as np
import polars as pl
import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import cache, masquage, oeuvres


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("Shape of You", "shape of you (Remastered 2017)"),
        ("Hey Jude", "Hey Jude - Remastered"),
        ("Stay (feat. Justin Bieber)", "Stay"),
        ("Stay feat. Justin Bieber", "Stay"),
        ("Bohemian Rhapsody [Radio Edit]", "Bohemian Rhapsody (Album Version)"),
        ("Été indien", "ete indien (2011)"),
    ],
)
def test_emballage_et_credits_retires(a, b):
    assert oeuvres.normaliser(a) == oeuvres.normaliser(b)


@pytest.mark.parametrize(
    ("a", "b"),
    [
        ("Hotel California", "Hotel California (Live)"),
        ("Blinding Lights", "Blinding Lights (Remix)"),
        ("Layla", "Layla (Acoustic)"),
        ("Symphonie", "Symphonie - II. Andante"),
        ("Suite", "Suite (Pt. 2)"),
        ("Home", "Home (Interlude)"),
    ],
)
def test_ce_qui_change_l_enregistrement_est_garde(a, b):
    assert oeuvres.normaliser(a) != oeuvres.normaliser(b)


def _cles(titres, artistes):
    g = pl.Series([oeuvres.normaliser(t) for t in titres])
    a = pl.Series([x.lower() for x in artistes])
    sans = ((g == "") | (a == "")).to_numpy()
    return g.hash(seed=1).to_numpy(), a.hash(seed=2).to_numpy(), sans


def test_regroupement_par_texte_et_par_vecteur():
    titres = [
        "Mas Que Nada",
        "Mais Que Nada",
        "Mas Que Nada (Remastered)",
        "Autre chose",
        "Intro",
        "",
    ]
    artistes = ["Jorge Ben", "Jorge Ben", "Jorge Ben", "Quelqu'un", "Jorge Ben", "Jorge Ben"]
    vecteurs = np.zeros((6, 128), dtype=np.int8)
    vecteurs[0], vecteurs[1], vecteurs[2] = 5, 5, 9  # 0 et 1 : même vecteur (faute dans le titre)
    vecteurs[3] = 5  # même vecteur que 0, mais ni le titre ni l'artiste ne concordent
    vecteurs[4] = 7
    a_vecteur = np.array([True, True, True, True, True, False])
    hg, ha, sans = _cles(titres, artistes)
    table = oeuvres.regrouper(
        hg,
        ha,
        sans,
        oeuvres.empreintes_vecteurs(vecteurs),
        a_vecteur,
        np.array([50, 10, 30, 5, 4, 1]),
    )
    o = table["oeuvre"].to_list()
    assert o[0] == o[1] == o[2]  # vecteur (0-1) puis texte (0-2) : une seule œuvre
    assert len({o[0], o[3], o[4], o[5]}) == 4  # les autres restent seuls
    assert table["principale"].to_list() == [True, False, False, True, True, True]
    assert table["nb_versions"].to_list() == [3, 3, 3, 1, 1, 1]
    enr = table["enr"].to_list()
    assert enr[0] == enr[1] and enr[2] != enr[0]  # deux enregistrements dans la même œuvre
    part = oeuvres.parts(table["oeuvre"].to_numpy(), np.array([50, 10, 30, 5, 4, 1]))
    assert part[:3] == pytest.approx([50 / 90, 10 / 90, 30 / 90]) and part[3] == 1
    jamais_vue = oeuvres.parts(table["oeuvre"].to_numpy(), np.zeros(6))
    assert jamais_vue[:3] == pytest.approx([1 / 3] * 3)


def _chaine(maillons: int):
    """Une chaîne de compilations : chaque maillon relie le titre i à l'artiste i + 1 par un
    vecteur partagé, puis l'artiste i + 1 au titre i + 1 par un autre. 4 morceaux par maillon."""
    titres, artistes, vecteurs = [], [], []
    for i in range(maillons):
        titres += [f"titre {i}", f"titre {i}", f"titre {i}", f"titre {i + 1}"]
        artistes += [f"artiste {i}", f"artiste {i + 1}", f"artiste {i + 1}", f"artiste {i + 1}"]
        vecteurs += [2 * i + 1, 2 * i + 1, 2 * i + 2, 2 * i + 2]
    matrice = np.zeros((len(titres), 128), dtype=np.int8)
    matrice[:, 0] = vecteurs
    hg, ha, sans = _cles(titres, artistes)
    n = len(titres)
    return oeuvres.regrouper(
        hg, ha, sans, oeuvres.empreintes_vecteurs(matrice), np.ones(n, dtype=bool), np.ones(n)
    )


def test_composante_emballee_dissoute():
    """Une chaîne qui mêle plus de 5 titres ET plus de 5 artistes ne fait pas une œuvre."""
    courte = _chaine(3)  # 4 titres, 4 artistes : toléré, une seule œuvre de 12 morceaux
    assert courte["nb_versions"].max() == 12 and courte["oeuvre"].n_unique() == 1
    longue = _chaine(6)  # 7 titres, 7 artistes : dissoute, retour aux couples (titre, artiste)
    assert longue["nb_versions"].max() == 2
    assert longue["oeuvre"].n_unique() == 13  # un couple (titre, artiste) = une œuvre


def test_table_ecrite_et_lue_par_le_socle(data_complet):  # noqa: F811
    data, _ = data_complet
    masquage.figer_decoupe(data, masquage.regle_uniforme("essai", 35), {"B": 60, "V": 30, "V2": 20})
    resume = oeuvres.construire(data, dire=lambda _: None)
    socle = cache.charger(data)
    table = socle.oeuvres
    assert table.height == socle.n_morceaux == resume["morceaux"]
    assert table.columns == [
        "oeuvre",
        "enr",
        "principale",
        "nb_versions",
        "part_test",
        "part_validation",
    ]
    assert table["oeuvre"].dtype == pl.Int32 and table["part_test"].dtype == pl.Float32
    # Données de synthèse : chaque titre est unique, donc une œuvre par morceau, part 1.
    assert table["principale"].all() and (table["part_test"] == 1).all()
