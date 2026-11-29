"""Choix du morceau dans un artiste voté (banc.mac_titouan.choix_morceau), données fictives."""

import numpy as np
import pytest

from banc.mac_titouan import artistes as ar
from banc.mac_titouan import choix_morceau as cm

# 7 morceaux : artiste 0 = 0, 1, 2, 6 ; artiste 1 = 3, 4 ; 5 sans artiste
ARTISTE = np.array([0, 0, 0, 1, 1, -1, 0])
ALBUM = np.array([10, 10, 11, 12, 12, -1, 11])
COMPTES = np.array([6, 3, 1, 4, 0, 9, 2])  # 4 : compte nul dans la vue


def test_rang_dans_artiste():
    assert cm.rang_dans_artiste(ARTISTE, COMPTES).tolist() == [1, 2, 4, 1, 2, 0, 3]


def test_lignes_artistes_votes_puis_repli():
    c = ar.Catalogue(ARTISTE, COMPTES, n_art=2, n_max=10)
    # playlist 0 : votes 0 -> 2, 3 -> 1, 5 -> 4 (sans artiste : ignoré) ; artistes 0 et 1 retenus
    lv, tv, vv = np.array([0, 0, 0]), np.array([0, 3, 5]), np.array([2.0, 1.0, 4.0])
    li, t, pos, direct = cm.lignes_artistes(lv, tv, vv, np.array([0, 0]), np.array([0, 1]),
                                            ARTISTE, c, n_repli=10)  # fmt: skip
    obtenu = {int(x): (int(p), float(d)) for x, p, d in zip(t, pos, direct, strict=True)}
    # votés : 0 (artiste 0, position 0), 3 (artiste 1) ; repli : 1, 6, 2 (4 jamais vu)
    assert obtenu == {0: (0, 2.0), 3: (1, 1.0), 1: (0, 0.0), 6: (0, 0.0), 2: (0, 0.0)}
    assert set(li.tolist()) == {0}


def test_compter_par_cle_et_rangs_groupes():
    assert cm.compter_par_cle([5, 5, 7], [5, 6, 7], [1.0, 2.0, 4.0]).tolist() == [3.0, 0.0, 4.0]
    assert cm.compter_par_cle([], [1, 2]).tolist() == [0.0, 0.0]
    groupe = np.array([0, 0, 0, 1, 1])
    critere = np.array([0.1, 0.5, 0.5, 2.0, 1.0])
    departage = np.array([0, 1, 3, 0, 0])
    morceau = np.array([9, 8, 7, 1, 2])
    assert cm.rangs_groupes(groupe, critere, departage, morceau).tolist() == [3, 2, 1, 1, 2]


def test_centres_cosinus_et_repli():
    emb = np.array([[2, 0], [0, 3], [1, 1], [0, 0]], dtype=np.int8)
    normes = cm.normes_vecteurs(emb, morceau_par_bloc=3)
    assert normes.tolist() == pytest.approx([2.0, 3.0, np.sqrt(2), 0.0])
    # playlist 0 : morceaux 0 et 1 ; playlist 1 : morceau 3 (sans vecteur) -> repli morceau 0
    c = cm.centres([0, 2, 3], [0, 1, 3], emb, normes, [0, 0, 1], [0])
    assert c[0] == pytest.approx([np.sqrt(0.5), np.sqrt(0.5)])
    assert c[1] == pytest.approx([1.0, 0.0])
    cos = cm.cosinus([0, 1, 1], [2, 1, 3], emb, normes, c, bloc=2)
    assert cos.tolist() == pytest.approx([1.0, 0.0, 0.0])


def test_caracteristiques_retire_visibles_et_comptes_nuls():
    emb = np.eye(7, 4, dtype=np.int8)
    normes = cm.normes_vecteurs(emb)
    part = ar.Catalogue(ARTISTE, COMPTES, n_art=2).part
    # une playlist, visible : morceau 2 (artiste 0, album 11)
    ctx = cm.Contexte(ARTISTE, ALBUM, COMPTES, part, np.zeros(7), emb, normes,
                      np.eye(1, 4, dtype=np.float32), [0, 1], [2], [True])  # fmt: skip
    li = np.array([0, 0, 0, 0, 0, 0])
    t = np.array([0, 1, 2, 6, 3, 4])
    pos = np.array([0, 0, 0, 0, 1, 1])
    direct = np.array([2.0, 0.0, 1.0, 0.0, 1.0, 0.0])
    art_l, art_a, art_v = np.array([0, 0]), np.array([0, 1]), np.array([3.0, 1.0])
    garde, li2, t2, a2, va, part_a, f, rangs, _ = cm.caracteristiques(
        li, t, pos, direct, art_l, art_a, art_v, np.array([1, 2]), np.array([2.0]), 0, ctx
    )
    assert t2.tolist() == [0, 1, 6, 3]  # 2 visible, 4 de compte nul : retirés
    assert garde.tolist() == [True, True, False, True, True, False]
    # album : 6 partage l'album 11 du visible 2 (et son vote 1 / 3) ; 0 et 1 l'album 10
    assert f["album_visibles"].tolist() == [0, 0, 1, 0]
    assert f["album_autres"] == pytest.approx([0.0, 2 / 3, 1 / 3, 0.0])
    assert rangs["c_album"].tolist() == [3, 2, 1, 1]  # 6 (album du visible) passe devant
    assert rangs["b_marche"].tolist() == [1, 2, 3, 1]
    assert rangs["a_part_voisines"][0] == 1  # part de vote 2/3, la plus haute
    assert f["artiste_visibles"].tolist() == [1, 1, 1, 0]
    assert f["cosinus"].tolist() == pytest.approx([1.0, 0.0, 0.0, 0.0])
    assert f["a_vecteur"].tolist() == [1, 1, 0, 1]
    assert rangs["d_vecteur"].tolist() == [1, 2, 3, 1]
    assert cm.matrice(f).shape == (4, len(cm.NOMS))
    assert cm.parts_retrouvees(rangs["c_album"], np.array([False, False, True, False]), 1) == 1.0
