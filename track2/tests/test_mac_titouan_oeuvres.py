"""Table des œuvres (banc.mac_titouan.oeuvres) sur de petites données fictives."""

import numpy as np
import polars as pl
import pytest

from banc.mac_titouan import oeuvres


def numeros(lignes, **options):
    """`lignes` : liste de (titre, artiste) -> oeuvre_idx."""
    textes = pl.DataFrame(
        {"song_title": [t for t, _ in lignes], "artist_name": [a for _, a in lignes]},
        schema={"song_title": pl.String, "artist_name": pl.String},
    )
    return oeuvres.numeroter(textes, **options)


def meme(o, *rangs):
    return len({int(o[r]) for r in rangs}) == 1


def test_emballage_et_invite_fusionnes():
    o = numeros(
        [
            ("Wonderwall", "Oasis"),
            ("Wonderwall - Remastered 2011", "Oasis"),
            ("Wonderwall (Radio Edit)", "Oasis"),
            ("Wonderwall (feat. Liam)", "Oasis feat. Noel"),
            ("Wonderwall - 2009 Digital Remaster", "Oasis"),
            ("Wonderwall [Single Version]", "Oasis (feat. X)"),
            ("Wonderwall (Remastered) [Mono]", "Oasis ft. Y"),
            ("Wonderwall ft. Jay-Z", "Oasis"),
        ]
    )
    assert meme(o, *range(8))
    assert o.dtype == np.int32 and o.tolist() == [0] * 8


def test_live_remix_acoustic_cover_non_fusionnes():
    lignes = [
        ("Wonderwall", "Oasis"),
        ("Wonderwall (Live)", "Oasis"),
        ("Wonderwall - Remix", "Oasis"),
        ("Wonderwall (Acoustic)", "Oasis"),
        ("Wonderwall (Cover)", "Oasis"),
        ("Wonderwall - Instrumental", "Oasis"),
        ("Wonderwall (Unplugged)", "Oasis"),
        ("Wonderwall - Extended Mix", "Oasis"),
        ("Wonderwall (Version acoustique)", "Oasis"),
    ]
    o = numeros(lignes)
    assert len(set(o.tolist())) == len(lignes)
    # Mais la version en public remasterisée rejoint la version en public.
    o = numeros([("Wonderwall (Live)", "Oasis"), ("Wonderwall - Live - Remastered 2011", "Oasis")])
    assert meme(o, 0, 1)


def test_accents_casse_et_ponctuation():
    o = numeros([("Café Déjà Vu", "Beyoncé"), ("CAFE DEJA VU!", "beyonce"), ("Cœur", "A")])
    assert meme(o, 0, 1) and o[2] != o[0]
    titres = pl.DataFrame({"t": ["Stereo Love", "Stereo Love (Radio Edit)", "Œuvre – Mono"]})
    sortie = titres.select(oeuvres.normaliser_titre(pl.col("t"))).to_series().to_list()
    assert sortie == ["stereo love", "stereo love", "oeuvre"]  # « Stereo » garde son titre


def test_artiste_different_titre_absent_et_numerotation():
    o = numeros(
        [
            ("Hello", "Adele"),
            ("Hello", "Lionel Richie"),
            (None, "Adele"),
            (None, "Adele"),
            ("Hello", None),
            ("Hello - Remastered", "Adele"),
        ]
    )
    assert o[0] != o[1]
    assert o[2] != o[3] and o[2] != o[0]  # sans titre : chacun sa propre œuvre
    assert o[4] not in (o[0], o[1])  # sans nom d'artiste : pas de regroupement par le texte
    assert meme(o, 0, 5)
    assert sorted(set(o.tolist())) == list(range(o.max() + 1)) and o[0] == 0
    # Des morceaux sans ligne de texte : chacun sa propre œuvre.
    o = numeros([("A", "x"), ("A", "x")], n_morceaux=4)
    assert o.tolist() == [0, 0, 1, 2]


def test_union_vecteur_et_titre():
    lignes = [
        ("Song", "Art"),  # 0 : même vecteur que 1
        ("Totally different title", "Other name"),  # 1
        ("Song - Remastered", "Art"),  # 2 : même texte que 0 -> chaîne 1-0-2
        ("Lonely", "X"),  # 3 : vecteur nul
        ("Alone", "Y"),  # 4 : vecteur nul aussi, jamais regroupé avec 3
        ("Other", "Z"),  # 5 : même entiers que 0 mais autre échelle
    ]
    emb = np.zeros((6, 4), dtype=np.int8)
    emb[[0, 1, 5]] = [1, -2, 3, 4]
    emb[2] = [9, 9, 9, 9]
    ech = np.array([0.5, 0.5, 0.5, 0.0, 0.0, 0.25], dtype=np.float32)
    o = numeros(lignes, embeddings=emb, echelles=ech)
    assert meme(o, 0, 1, 2)
    assert o[3] != o[4] and o[5] != o[0]
    h = oeuvres.cles_vecteur(emb, ech)
    assert h[0] == h[1] and h[3] == h[4] == -1 and h[0] >= 0


def test_garde_fou_du_groupe_geant():
    # 6 morceaux reliés par un même vecteur (compilation) : au-delà de 4, on recoupe par
    # artiste + titre, jamais par titre seul (deux artistes du même titre restent séparés).
    lignes = [
        ("A", "x"),
        ("A - Remastered", "x"),
        ("A", "y"),  # même titre, autre artiste : séparé
        ("B", "x"),
        ("B (Radio Edit)", "x"),
        (None, "z"),  # sans clé texte : regroupé par vecteur (seul ici)
    ]
    emb = np.ones((6, 3), dtype=np.int8)
    ech = np.ones(6, dtype=np.float32)
    assert len(set(numeros(lignes, embeddings=emb, echelles=ech).tolist())) == 1
    o = numeros(lignes, embeddings=emb, echelles=ech, taille_max=4)
    assert meme(o, 0, 1) and meme(o, 3, 4)
    assert o[2] != o[0] and o[5] not in (o[0], o[2], o[3])
    assert len(set(o.tolist())) == 4


def test_garde_fou_sous_groupe_encore_trop_gros_recoupe_par_vecteur():
    # 5 identifiants « x — A » : un sous-groupe artiste + titre de 5 > 3 -> recoupé par
    # vecteur (deux enregistrements), le morceau sans vecteur reste seul.
    lignes = [("A", "x")] * 5
    emb = np.array([[1, 1], [1, 1], [2, 2], [2, 2], [0, 0]], dtype=np.int8)
    ech = np.array([1, 1, 1, 1, 0], dtype=np.float32)
    assert len(set(numeros(lignes, embeddings=emb, echelles=ech).tolist())) == 1
    o = numeros(lignes, embeddings=emb, echelles=ech, taille_max=3)
    assert meme(o, 0, 1) and meme(o, 2, 3) and o[0] != o[2]
    assert o[4] not in (o[0], o[2])


def test_parts_de_version_somment_a_un():
    o = np.array([0, 0, 0, 1, 2, 2], dtype=np.int32)
    part = oeuvres.parts_de_version(o, [6, 3, 1, 0, 0, 0])
    assert part.dtype == np.float32
    assert part.tolist() == pytest.approx([0.6, 0.3, 0.1, 1.0, 0.5, 0.5])
    sommes = np.bincount(o, weights=part)
    assert sommes == pytest.approx(np.ones(3))
    assert oeuvres.version_principale(o, part).tolist() == [0, 3, 4]


def test_sauver_et_charger(tmp_path, monkeypatch):
    monkeypatch.setenv("BANC_DATA", str(tmp_path))
    assert oeuvres.dossier() == tmp_path / "_mac_titouan"
    assert oeuvres.charger_oeuvres() is None
    o = np.array([0, 0, 1], dtype=np.int32)
    oeuvres.sauver(o, {"V": oeuvres.parts_de_version(o, [1, 3, 0])})
    assert oeuvres.charger_oeuvres().tolist() == [0, 0, 1]
    assert oeuvres.charger_part("V").tolist() == pytest.approx([0.25, 0.75, 1.0])
    assert oeuvres.charger_part("test") is None
