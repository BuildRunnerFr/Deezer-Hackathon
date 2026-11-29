"""Nettoyage des titres : règles sûres, lettres non latines gardées, clés de rapprochement."""

import pytest

from banc.titres import normaliser as n


@pytest.mark.parametrize(
    ("brut", "attendu"),
    [
        ("  Soirée  ", "soiree"),
        ("forró", "forro"),
        ("électro", "electro"),
        ("hip-hop", "hip hop"),
        ("80's", "80s"),
        ("a l’ancienne", "a l ancienne"),
        ("rock.", "rock"),
        ("voiture 🚗", "voiture"),
        ("coool", "cool"),
        ("aaaaa", "aa"),
        ("c h i l l", "chill"),
        ("r'n'b", "rnb"),
        ("r&b", "r&b"),
        ("$uicideboy$", "suicideboys"),
        ("❤️", "❤"),
        ("<3", "❤"),
        ("❤❤❤", "❤"),
        ("...", "."),
        (":)", ":)"),
        ("🇺🇸", "🇺🇸"),
        ("рок", "рок"),
        ("موسيقى", "موسيقى"),
        ("케이팝", "케이팝"),
        ("", ""),
        (None, ""),
    ],
)
def test_canonique(brut, attendu):
    assert n.canonique(brut) == attendu


def test_canonique_est_stable():
    for titre in ["Soirée !!!", "hip-hop", "❤️❤️", "R.A.P", "années 80", "рок-н-ролл", "$$$"]:
        une_fois = n.canonique(titre)
        assert n.canonique(une_fois) == une_fois


def test_detail_nomme_les_regles():
    assert n.canonique_detail("Soirée")[1] == ("unicode", "accents")
    assert n.canonique_detail("rock")[1] == ()
    assert "emojis" in n.canonique_detail("voiture 🚗")[1]
    assert "signes" in n.canonique_detail("...")[1]


def test_lettres_non_latines_jamais_vides():
    for titre in ["русский рэп", "أغاني", "日本語", "ελληνικά", "हिंदी"]:
        assert n.canonique(titre) != ""
    assert n.canonique("русский рэп") != n.canonique("أغاني")


def test_cles():
    assert n.cle_sans_espace("hip hop") == n.cle_sans_espace("hiphop")
    assert n.cle_pluriel("cumbias") == "cumbia"
    assert n.cle_pluriel("soirees") == "soiree"
    assert n.cle_pluriel("80s") == "80s"
    assert n.cle_pluriel("jazz") == "jazz"
    assert n.cle_pluriel("bass") == "bass"
    assert n.cle_lettres_chiffres("rap2024") == "rap 2024"
    assert n.cle_lettres_chiffres("80s") == "80s"
    assert n.cle_ordre("rock pop") == n.cle_ordre("pop rock")
    assert n.cle_mots_vides("ma playlist rock") == "rock"
    assert n.cle_mots_vides("ma playlist") == "ma playlist"
    assert n.cle_repetitions("loove") == "love"


@pytest.mark.parametrize("titre", ["annee 80", "annees 80", "80s", "80", "eighties", "anos 80"])
def test_decennie(titre):
    assert n.cle_decennie(titre) == "dec80"


def test_decennie_ne_touche_pas_le_reste():
    assert n.cle_decennie("rock 80") == "rock 80"
    assert n.cle_decennie("2015") == "2015"


def test_suppressions_rapprochent_les_fautes():
    assert n.suppressions("reggaeton") & n.suppressions("regaeton")
    assert n.suppressions("reggaeton") & n.suppressions("salsa") == set()


def test_ecriture():
    assert n.ecriture("rock") == "latin"
    assert n.ecriture("рок") == "cyrillique"
    assert n.ecriture("2015") == "chiffres"
    assert n.ecriture("❤") == "signes"
