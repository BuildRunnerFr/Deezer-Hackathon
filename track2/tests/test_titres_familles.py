"""Grille des familles et source « titre » sur des données de synthèse.

Trois familles de morceaux (rock 0-29, salsa 30-59, tubes 60-69 partout). Les titres « rock »,
« Rock ! » et « rocks » désignent la même famille ; « salsa » une autre ; « rosk » (une faute)
ressemble à « rock » par l'écriture mais contient de la salsa : il ne doit PAS être fusionné.
"""

import numpy as np
import pytest

from banc.titres import familles, source

N_MORCEAUX = 80


def _playlist(rng, debut):
    propres = debut + rng.choice(30, 12, replace=False)
    tubes = 60 + rng.choice(10, 2, replace=False)
    return np.concatenate([propres, tubes])


@pytest.fixture(scope="module")
def vue():
    rng = np.random.default_rng(0)
    plan = (
        [("rock", 0)] * 60
        + [("Rock !", 0)] * 8
        + [("rocks", 0)] * 12
        + [("salsa", 30)] * 60
        + [("rosks", 30)] * 12
        + [(None, 0)] * 5
    )
    listes = [_playlist(rng, debut) for _, debut in plan]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    titres = np.array([t for t, _ in plan], dtype=object)
    return familles.Vue(indptr, np.concatenate(listes).astype(np.int32), titres, N_MORCEAUX)


def test_grille_compte_par_etiquette_canonique(vue):
    grille = familles.construire_grille(vue)
    assert set(grille.noms) == {"rock", "rocks", "salsa", "rosks"}
    assert grille.nb[grille.index["rock"]] == 68  # « rock » + « Rock ! »
    assert grille.codes[-1] == -1  # playlist sans titre
    ligne = grille.comptes[grille.index["salsa"]].toarray().ravel()
    assert ligne[:30].sum() == 0 and ligne[30:60].sum() == 60 * 12


def test_fusion_acceptee_si_memes_morceaux_refusee_sinon(vue):
    grille = familles.construire_grille(vue)
    proposees = familles.proposer_fusions(grille)
    paires = {(f["nom_petite"], f["nom_grande"]) for f in proposees}
    assert ("rocks", "rock") in paires
    # « rosks » ressemble à « rocks » par l'écriture : on force la paire, les données la refusent.
    force = {
        "regle": "essai", "petite": grille.index["rosks"], "grande": grille.index["rock"],
        "nom_petite": "rosks", "nom_grande": "rock", "nb_petite": 12, "nb_grande": 68,
    }  # fmt: skip
    jugees = familles.verifier_fusions(grille, vue, proposees + [force])
    verdict = {(f["nom_petite"], f["nom_grande"]): f["fusion"] for f in jugees}
    assert verdict[("rocks", "rock")] is True
    assert verdict[("rosks", "rock")] is False
    fusionnee = familles.appliquer_fusions(grille, jugees)
    assert fusionnee.famille_de("rocks") == fusionnee.famille_de("Rock")
    assert fusionnee.famille_de("rosks") != fusionnee.famille_de("rock")
    assert fusionnee.nb_familles[fusionnee.famille_de("rock")] == 80


def test_forme_des_etiquettes(vue):
    grille = familles.construire_grille(vue)
    table = familles.forme_des_etiquettes(vue, grille, artiste_de=np.arange(N_MORCEAUX) // 10)
    rock = table.filter(table["etiquette"] == "rock").row(0, named=True)
    assert rock["nb_playlists"] == 68
    assert rock["longueur_mediane"] == 14
    assert rock["retrouve_famille"] > rock["retrouve_populaires"]
    assert 0 < rock["part_top5_artistes"] <= 1


def test_source_propose_la_famille_puis_les_voisines(vue):
    modele = source.construire(vue)
    titres = ["rock", "salsa", "rockeur", "zzzzqqq", None]
    visibles_indptr = np.array([0, 2, 2, 2, 2, 2])
    visibles_indices = np.array([0, 1], dtype=np.int32)
    morceaux, scores, etages = modele.candidats(titres, visibles_indptr, visibles_indices, k=20)
    assert etages.tolist() == [3, 3, 1, 0, -1]
    assert (morceaux[0] < 30).all() and not {0, 1} & set(morceaux[0].tolist())
    assert ((morceaux[1] >= 30) & (morceaux[1] < 60)).all()
    assert (morceaux[2] < 30).mean() > 0.8  # « rockeur » : voisine de « rock » par l'écriture
    assert (morceaux[4] == -1).all()
    assert (np.diff(scores[0]) <= 1e-9).all()


def test_voisines_par_ecriture():
    index = source.IndexVoisines.construire(["rock", "rock alternatif", "salsa", "reggaeton"])
    ((etiquettes, ressemblances),) = index.chercher(["regaeton"], k=2, seuil=0.2)
    assert etiquettes[np.argmax(ressemblances)] == 3


def test_etiquette_plus_large_prete_ses_morceaux(vue):
    modele = source.construire(vue)
    avant, _, etages = modele.candidats(["xyloqwerty"], k=20)
    assert etages[0] == 0  # inconnue : morceaux populaires
    modele.parents = {"xyloqwerty": [("salsa", 5.0)]}
    apres, _, _ = modele.candidats(["xyloqwerty"], k=20)
    assert ((apres[0] >= 30) & (apres[0] < 60)).mean() > 0.8
    assert ((avant[0] >= 30) & (avant[0] < 60)).mean() < 0.8


def test_artistes_frequents(vue):
    from banc.titres import pilote

    grille = familles.construire_grille(vue)
    artiste_de = np.arange(N_MORCEAUX) // 10  # 8 artistes de 10 morceaux
    noms = {i: f"artiste {i}" for i in range(8)}
    trouves = pilote.artistes_frequents(grille, grille.index["salsa"], noms, artiste_de, n=3)
    assert set(trouves) == {"artiste 3", "artiste 4", "artiste 5"}


def test_artiste_du_titre():
    from banc.titres import entites

    artistes = {"jul": 7, "india arie": 3, "queen": 9}
    assert entites.artiste_du_titre("India Arie", artistes) == (3, 3)
    assert entites.artiste_du_titre("best of india arie", artistes) == (-1, 3)
    assert entites.artiste_du_titre("jul", artistes) == (7, 7)
    assert entites.artiste_du_titre("jul 2020", artistes) == (-1, -1)  # mot court : égal seulement
    assert entites.artiste_du_titre("queen live", artistes) == (-1, 9)
    assert entites.artiste_du_titre("soirée", artistes) == (-1, -1)
    assert entites.artiste_du_titre(None, artistes) == (-1, -1)
