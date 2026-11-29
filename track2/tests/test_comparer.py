import numpy as np
import pytest

from banc import comparer
from banc.score import calculer_score, ndcg_recall


def _jeu(n=300, graine=0):
    """Vérité : 5 à 80 morceaux masqués par playlist, tirés parmi 1 000."""
    rng = np.random.default_rng(graine)
    nb = rng.integers(5, 80, n)
    indptr = np.concatenate([[0], np.cumsum(nb)]).astype(np.int32)
    indices = np.concatenate([rng.choice(1000, k, replace=False) for k in nb]).astype(np.int32)
    return rng, indptr, indices


def _predire(rng, indptr, indices, justesse):
    """50 propositions par playlist, dont une part `justesse` de vrais morceaux masqués."""
    lignes = []
    for i in range(len(indptr) - 1):
        vrais = indices[indptr[i] : indptr[i + 1]]
        faux = np.arange(1000, 2000)
        nb_vrais = min(len(vrais), int(rng.binomial(50, justesse)))
        ligne = np.concatenate(
            [rng.choice(vrais, nb_vrais, False), rng.choice(faux, 50 - nb_vrais, False)]
        )
        lignes.append(rng.permutation(ligne))
    return np.array(lignes, dtype=np.int32)


def test_meme_score_que_le_score_officiel():
    rng, indptr, indices = _jeu()
    predictions = _predire(rng, indptr, indices, 0.3)
    predictions[0, 5] = predictions[0, 2]  # un morceau répété ne compte qu'une fois
    predictions[1, 40:] = -1  # liste incomplète
    notes = comparer.noter(predictions, indptr, indices)
    masques = {str(i): [str(m) for m in indices[indptr[i] : indptr[i + 1]]] for i in range(300)}
    en_chaines = {str(i): [str(m) for m in ligne if m >= 0] for i, ligne in enumerate(predictions)}
    for i in (0, 1, 2, 150):
        attendu = ndcg_recall(en_chaines[str(i)], set(masques[str(i)]))
        assert (notes.ndcg[i], notes.recall[i]) == pytest.approx(attendu)
    officiel = calculer_score(en_chaines, masques)
    assert notes.score()["score"] == pytest.approx(officiel.score)
    assert notes.score()["ndcg"] == pytest.approx(officiel.ndcg)
    assert notes.score()["recall"] == pytest.approx(officiel.recall)


def test_ecart_net_detecte_et_ecart_nul_indecis():
    rng, indptr, indices = _jeu()
    faible = comparer.noter(_predire(rng, indptr, indices, 0.2), indptr, indices)
    fort = comparer.noter(_predire(rng, indptr, indices, 0.4), indptr, indices)
    jumeau = comparer.noter(_predire(rng, indptr, indices, 0.2), indptr, indices)
    scenarios = np.array(["x", "y"] * 150)
    net = comparer.comparer(faible, fort, scenarios=scenarios, n_tirages=500)
    valeur, bas, haut = net["ecart"]["score"]
    assert net["tranche"] == "B meilleur" and 0 < bas < valeur < haut
    assert net["p_b_meilleur"] == 1.0 and set(net["par_scenario"]) == {"x", "y"}
    assert comparer.comparer(fort, faible, n_tirages=500)["tranche"] == "A meilleur"
    assert comparer.comparer(faible, jumeau, n_tirages=500)["tranche"] == "indécis"
    assert "verdict : B meilleur" in comparer.afficher(net)


def test_meme_modele_ecart_exactement_nul():
    rng, indptr, indices = _jeu(50)
    notes = comparer.noter(_predire(rng, indptr, indices, 0.3), indptr, indices)
    assert comparer.comparer(notes, notes, n_tirages=100)["ecart"]["score"] == (0.0, 0.0, 0.0)


def test_playlist_sans_masque_refusee():
    vide = np.array([], dtype=np.int32)
    with pytest.raises(ValueError):
        comparer.noter(np.zeros((1, 50), dtype=np.int32), np.array([0, 0]), vide)


def test_harmonique_nulle_si_un_terme_nul():
    assert comparer.harmonique(0.0, 0.5) == 0.0
    assert comparer.harmonique(0.2, 0.2) == pytest.approx(0.2)
