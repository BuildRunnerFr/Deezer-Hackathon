"""Type d'une playlist d'après les mots de son titre."""

import pytest

from banc.titres import types


@pytest.mark.parametrize(
    ("titre", "attendu", "annee", "decennie"),
    [
        ("rock", "genre_scene", -1, -1),
        ("rap fr", "genre_scene", -1, -1),
        ("sport", "usage", -1, -1),
        ("road trip", "usage", -1, -1),
        ("chill", "humeur", -1, -1),
        ("soiree", "soiree_evenement", -1, -1),
        ("soiree rock", "soiree_evenement", -1, -1),
        ("noel", "calendrier", -1, -1),
        ("ete 2021", "periode_de_vie", 2021, -1),
        ("2019", "periode_de_vie", 2019, -1),
        ("2020", "periode_de_vie", 2020, -1),
        ("janvier", "periode_de_vie", -1, -1),
        ("annees 80", "decennie", -1, 80),
        ("80s", "decennie", -1, 80),
        ("1980", "decennie", -1, 80),
        ("annees 2000", "decennie", -1, 2000),
        ("old school", "decennie", -1, -1),
        ("divers", "fourre_tout", -1, -1),
        ("❤", "fourre_tout", -1, -1),
        ("disney", "univers_bo", -1, -1),
        ("gospel", "religieux", -1, -1),
        ("top 2021", "liste_machine", 2021, -1),
        ("daily mix 1", "liste_machine", -1, -1),
        ("top 50 france", "copie_editoriale", -1, -1),
        ("amandine", "autre", -1, -1),
        ("", "sans_titre", -1, -1),
    ],
)
def test_type_du_titre(titre, attendu, annee, decennie):
    assert types.type_du_titre(titre) == (attendu, annee, decennie)


def test_suite_d_album():
    import numpy as np

    assert types._suite(np.array([3, 3, 3, 5, 5, -1, -1, 3])) == 3
    assert types._suite(np.array([-1, -1])) == 0
    assert types._suite(np.array([], dtype=int)) == 0


def test_tous_les_types_ont_un_nom_connu():
    for nom in types.LEXIQUES:
        assert nom in types.TYPES
