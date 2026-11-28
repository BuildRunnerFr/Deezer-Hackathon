"""Votes d'artistes et source `artiste_vote` (banc.mac_titouan.artistes) sur données fictives."""

import numpy as np
import pytest
from scipy import sparse

from banc.mac_titouan import artistes as ar
from banc.modeles.voisins_playlists import Reglages, Voisinage

# 6 morceaux : artiste 0 = morceaux 0, 1, 2 ; artiste 1 = morceaux 3, 4 ; morceau 5 sans artiste
ARTISTE = np.array([0, 0, 0, 1, 1, -1])
COMPTES = np.array([6, 3, 1, 4, 0, 9])  # le morceau 4 n'est dans aucune playlist de la vue


def test_catalogue_parts_et_ordre():
    c = ar.Catalogue(ARTISTE, COMPTES, n_art=2)
    assert c.part.tolist() == pytest.approx([0.6, 0.3, 0.1, 1.0, 0.0, 0.0])
    pos, t = c.morceaux(np.array([0, 1]), n=2)
    assert pos.tolist() == [0, 0, 1] and t.tolist() == [0, 1, 3]  # 4 jamais vu : absent


def test_matrice_artistes_et_vote_d_artiste():
    pa = ar.matrice_artistes(ARTISTE, n_colonnes=8, n_art=2)  # 2 colonnes de mots en plus
    votes = sparse.csr_matrix(np.array([[1.0, 2.0, 0, 4.0, 0, 7.0, 0, 0]], dtype=np.float32))
    assert (votes @ pa).toarray().tolist() == [[3.0, 4.0]]


def test_score_vote_part_et_repli():
    c = ar.Catalogue(ARTISTE, COMPTES, n_art=2)
    # playlist 0 : votes 0 -> 2, 3 -> 1 ; vote(artiste 0) = 2 (le morceau 1 n'a pas de vote)
    lv, tv, vv = np.array([0, 0]), np.array([0, 3]), np.array([2.0, 1.0])
    al, aa, av = np.array([0, 0]), np.array([0, 1]), np.array([2.0, 1.0])
    lg, t, s = ar.scores_artiste_vote(lv, tv, vv, al, aa, av, ARTISTE, c, ar.Variante())
    obtenu = dict(zip(t.tolist(), s.tolist(), strict=True))
    # voté : vote(a) · part = vote du morceau ; repli : vote(a) · part dans la vue
    assert obtenu == pytest.approx({0: 2.0, 3: 1.0, 1: 2.0 * 0.3, 2: 2.0 * 0.1})
    assert set(lg.tolist()) == {0}
    # exposant 0,5 sur la part : 2 · (2/2)^0,5 = 2 ; repli 2 · 0,3^0,5
    _, t, s = ar.scores_artiste_vote(
        lv, tv, vv, al, aa, av, ARTISTE, c, ar.Variante(exposant=0.5, melange=0.5)
    )
    obtenu = dict(zip(t.tolist(), s.tolist(), strict=True))
    assert obtenu[0] == pytest.approx(0.5 * 2.0 + 0.5 * 2.0)
    assert obtenu[1] == pytest.approx(0.5 * 2.0 * 0.3**0.5)


def test_score_ignore_les_artistes_non_retenus():
    c = ar.Catalogue(ARTISTE, COMPTES, n_art=2)
    lv, tv, vv = np.array([0, 0, 1]), np.array([0, 3, 3]), np.array([2.0, 1.0, 5.0])
    # ligne 0 ne retient que l'artiste 0, ligne 1 que l'artiste 1
    al, aa, av = np.array([0, 1]), np.array([0, 1]), np.array([2.0, 5.0])
    lg, t, s = ar.scores_artiste_vote(lv, tv, vv, al, aa, av, ARTISTE, c, ar.Variante(n_repli=1))
    paires = sorted(zip(lg.tolist(), t.tolist(), strict=True))
    assert paires == [(0, 0), (1, 3)]  # repli : 0 et 3 déjà votés, rien d'autre


def test_rangs_et_drapeau_visible():
    assert ar.rangs(np.array([0, 0, 0, 2, 2, 5])).tolist() == [1, 2, 3, 1, 2, 1]
    vis_indptr, vis_indices = np.array([0, 1, 1, 2]), np.array([1, 4])
    # lot qui commence à la playlist 1 : ses lignes 0 et 1 sont les playlists 1 et 2
    drap = ar.drapeau_visible(
        np.array([0, 1, 1]), np.array([0, 0, 1]), vis_indptr, vis_indices, ARTISTE, debut=1
    )
    assert drap.tolist() == [False, False, True]


class _Entree:
    def __init__(self, indptr, indices):
        self.visibles_indptr, self.visibles_indices = np.array(indptr), np.array(indices)
        n = len(indptr) - 1
        self.titres = np.full(n, None, dtype=object)
        self.lignes = np.full(n, -1)
        self.ordonnee = np.ones(n, dtype=bool)

    def __len__(self):
        return len(self.visibles_indptr) - 1

    @property
    def visibles(self):
        return self.visibles_indptr, self.visibles_indices


def test_calculer_de_bout_en_bout():
    # vue : 3 playlists ; artiste 0 = morceaux 0-2, artiste 1 = 3-4
    indptr, indices = np.array([0, 3, 5, 7]), np.array([0, 1, 3, 0, 2, 3, 4])
    modele = Voisinage(indptr, indices, 6)
    e = _Entree([0, 1], [0])  # une playlist qui ne contient que le morceau 0
    comptes = np.bincount(indices, minlength=6)
    c = ar.Catalogue(ARTISTE, comptes, n_art=2)
    r = Reglages(k=10, lissage=0.0, poids_titre=0.0)
    table, sorties = ar.calculer(modele, e, ARTISTE, c, [ar.Variante(n_artistes=1)], r)
    assert table["artiste"].to_list()[0] == 0 and table["rang"].to_list()[:1] == [1]
    assert table["visible"].to_list()[0] is True
    assert dict(table.schema) == ar.SCHEMA_VOTES
    lg, t, s = sorties[ar.Variante(n_artistes=1).nom()]
    assert 0 not in t.tolist()  # visible retiré
    assert set(t.tolist()) == {1, 2}  # seul l'artiste 0 est retenu
    assert np.all(np.diff(s) <= 0)
