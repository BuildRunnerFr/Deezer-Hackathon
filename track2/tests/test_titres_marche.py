"""Marché d'une playlist : propagation des titres-graines vers les morceaux puis les playlists."""

import numpy as np

from banc.titres import familles, marche, source


def _vue():
    rng = np.random.default_rng(1)
    # Morceaux 0-39 : France ; 40-79 : Brésil ; 80-89 : écoutés partout.
    plan = [("soirée", 0)] * 40 + [("sertanejo", 40)] * 40
    plan += [("rock", 0)] * 20 + [("rock", 40)] * 20
    listes = [
        np.concatenate([debut + rng.choice(40, 10, replace=False), 80 + rng.choice(10, 2, False)])
        for _, debut in plan
    ]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    titres = np.array([t for t, _ in plan], dtype=object)
    return familles.Vue(indptr, np.concatenate(listes).astype(np.int32), titres, 90), plan


def test_graines_sans_doublon_entre_marches():
    toutes = marche.graines()
    assert toutes["soiree"] == marche.MARCHES.index("fr")
    assert toutes["sertanejo"] == marche.MARCHES.index("br")
    total = sum(len(bloc.replace("\n", "|").split("|")) for bloc in marche.GRAINES.values())
    assert len(toutes) >= total - 5  # pas d'étiquette rangée dans deux marchés


def test_propagation_classe_les_playlists_sans_graine():
    vue, plan = _vue()
    grille = familles.construire_grille(vue)
    depart = marche.marche_des_graines(grille)
    assert (depart[:40] == 0).all() and (depart[40:80] == 1).all() and (depart[80:] == -1).all()
    parts_morceaux, parts_playlists = marche.propager(vue, depart)
    trouve = parts_playlists.argmax(axis=1)
    attendu = np.array([0 if debut == 0 else 1 for _, debut in plan])
    assert (trouve == attendu).mean() == 1.0
    assert np.allclose(parts_playlists.sum(axis=1), 1, atol=1e-4)
    choix, confiance = marche.marche_d_une_selection(parts_morceaux, np.array([41, 42, 43]))
    assert choix == 1 and confiance > 0.5
    assert marche.marche_d_une_selection(parts_morceaux, np.array([], dtype=int)) == (-1, 0.0)


def test_source_compte_dans_le_marche_des_morceaux_visibles():
    vue, _ = _vue()
    modele = source.ajouter_marche(source.construire(vue, kappa_marche=1.0), vue)
    titres = ["rock", "rock", "rock"]
    visibles_indptr = np.array([0, 0, 2, 4])
    visibles_indices = np.array([1, 2, 41, 42], dtype=np.int32)  # rien, France, Brésil
    morceaux, _, _ = modele.candidats(titres, visibles_indptr, visibles_indices, k=10)
    assert 2 < (morceaux[0] < 40).sum() < 9  # sans morceau visible : les deux marchés mêlés
    assert ((morceaux[1] < 40) | (morceaux[1] >= 80)).all()  # France (+ tubes de partout)
    assert (morceaux[2] >= 40).all()  # Brésil (+ tubes de partout)


def test_variables_pour_le_reclassement():
    from types import SimpleNamespace

    from banc.titres import variables

    vue, _ = _vue()
    modele = source.ajouter_marche(source.construire(vue), vue)

    class Entree(SimpleNamespace):
        def __len__(self):
            return len(self.titres)

    e = Entree(
        titres=np.array(["rock", "rock", None, "inconnu au bataillon"], dtype=object),
        visibles_indptr=np.array([0, 0, 2, 2, 2]),
        visibles_indices=np.array([41, 42], dtype=np.int32),
    )
    par_playlist = variables.variables_playlists(modele, e)
    assert par_playlist["nb_famille"].to_list() == [40, 40, 0, 0]
    assert par_playlist["marche_visible"].to_list() == ["inconnu", "br", "inconnu", "inconnu"]
    assert par_playlist["nb_famille_marche"][1] == 20
    assert par_playlist["etage"].to_list() == [3, 3, -1, 1]
    paires = variables.variables_paires(modele, e, [0, 1, 1, 3], [45, 45, 5, 45])
    assert paires["compte_famille"][0] == paires["compte_famille"][1] > 0
    assert paires["compte_famille_marche"][0] == 0  # marché inconnu sans morceau visible
    assert paires["compte_famille_marche"][1] == paires["compte_famille"][1]  # morceau brésilien
    assert paires["compte_famille_marche"][2] == 0  # morceau français, playlist brésilienne
    assert paires["accord_marche"][1] > 0.5 > paires["accord_marche"][2] >= 0
    assert paires["compte_famille"][3] == 0 and paires["accord_marche"][3] == -1
