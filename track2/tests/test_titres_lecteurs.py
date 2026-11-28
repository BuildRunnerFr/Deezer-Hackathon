"""Rattachement des paris des lecteurs (noms d'artistes, « artiste — titre ») à nos entiers."""

import numpy as np

from banc.titres import lecteurs


def test_normalisation():
    assert lecteurs.normal("Beyoncé") == "beyonce"
    assert lecteurs.normal("The Beatles") == "beatles"
    assert lecteurs.normal("AC/DC") == "ac dc"
    assert lecteurs.cle_artiste("Gims feat. Vianney") == "gims"
    parties = lecteurs.parties_artiste("Henrique & Juliano")
    assert parties == ["henrique juliano", "henrique", "juliano"]
    assert lecteurs.cle_titre("Here Comes the Sun (Remastered 2009)") == "here comes the sun"
    assert lecteurs.cle_titre("Bohemian Rhapsody - Remastered 2011") == "bohemian rhapsody"
    assert lecteurs.cle_titre("(I Can't Get No) Satisfaction") == "satisfaction"
    assert lecteurs.couper_morceau("Stromae — Papaoutai") == ("Stromae", "Papaoutai")
    assert lecteurs.couper_morceau("Stromae - Papaoutai") == ("Stromae", "Papaoutai")
    assert lecteurs.couper_morceau({"a": "Jul", "t": "Tchikita"}) == ("Jul", "Tchikita")


def _catalogue():
    # Morceaux : 0-2 de « Stromae » (0), 3-4 de « Jul » (1), 5 d'un homonyme de Jul (2), jamais vu.
    titres = ["Papaoutai", "Alors on danse (Radio Edit)", "Formidable", "Tchikita",
              "Bande organisée", "Tchikita"]
    frequence = np.array([50, 80, 10, 30, 40, 0])
    artiste_de = np.array([0, 0, 0, 1, 1, 2])
    noms = ["Stromae", "JUL", "Jul"]
    return lecteurs.Catalogue(frequence, artiste_de, noms, lambda m: [titres[i] for i in m])


def test_rattachement_artistes_et_morceaux():
    c = _catalogue()
    assert c.artiste("stromae") == 0
    assert c.artiste("Jul") == 1  # l'homonyme jamais vu dans la vue est ignoré
    assert c.artiste("Stromae feat. Personne") == 0
    assert c.artiste("Inconnu") == -1
    assert c.morceau("Stromae", "Alors On Danse") == 1
    assert c.morceau("Jul", "Tchikita (Clip officiel)") == 3
    assert c.morceau("Jul", "Titre inventé") == -1
    assert c.morceaux_de(0).tolist() == [1, 0, 2]  # du plus au moins fréquent


def test_source_lecteur():
    c = _catalogue()
    paris = {7: {"artistes": [1, 0], "morceaux": [2]}}
    table = lecteurs.source_lecteur(paris, c, {7: np.array([4])}, k=10)
    morceaux = table.sort("rang")["track_idx"].to_list()
    assert morceaux[0] == 2  # le morceau précis d'abord
    assert 4 not in morceaux  # jamais un morceau visible
    assert morceaux[1] == 3  # puis le meilleur morceau du premier artiste parié


def test_fusion_et_bonus():
    base = {0: np.array([10, 11, 12])}
    assert lecteurs.fusion(base, {0: [12]}, 0.0)[0] == [10, 11, 12]
    assert lecteurs.fusion(base, {0: [12]}, 5.0)[0][0] == 12
    artiste_de = np.zeros(20, dtype=int)
    artiste_de[12] = 3
    sortie = lecteurs.bonus_artistes(base, {0: {"artistes": [3]}}, artiste_de, 5.0)
    assert sortie[0][0] == 12
