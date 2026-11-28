import math

import pytest

from banc.score import calculer_score, ndcg_recall, score_par_scenario

LOG3 = math.log2(3)


def test_liste_parfaite():
    # T = {a, b}, prédiction [a, b, ...] : DCG = 1/log2(2) + 1/log2(3) = 1 + 1/log2(3).
    # IDCG sur min(50, 2) = 2 titres = la même somme, donc NDCG = 1 ; Recall = 2/2 = 1 ; score = 1.
    predits = ["a", "b"] + [f"x{i}" for i in range(48)]
    assert ndcg_recall(predits, {"a", "b"}) == pytest.approx((1.0, 1.0))
    score = calculer_score({"p": predits}, {"p": ["a", "b"]})
    assert score.score == pytest.approx(1.0)


def test_un_seul_bon_titre_au_rang_deux():
    # T = {a}, a au rang 2 : DCG = 1/log2(3) ; IDCG = 1/log2(2) = 1 (un seul titre masqué).
    # NDCG = 1/log2(3) = 0,63093 ; Recall = 1/1 = 1 ;
    # score = 2 * 0,63093 * 1 / (0,63093 + 1) = 0,77371.
    predits = ["x", "a"] + [f"y{i}" for i in range(48)]
    ndcg, recall = ndcg_recall(predits, {"a"})
    assert ndcg == pytest.approx(1 / LOG3)
    assert recall == 1.0
    score = calculer_score({"p": predits}, {"p": ["a"]})
    assert score.score == pytest.approx(0.77371, abs=1e-5)


def test_aucun_bon_titre_donne_zero():
    # Aucun titre trouvé : NDCG = 0, Recall = 0, donc score = 0 (pas de division par zéro).
    score = calculer_score({"p": ["x", "y"]}, {"p": ["a", "b"]})
    assert (score.ndcg, score.recall, score.score) == (0.0, 0.0, 0.0)


def test_plus_de_50_titres_masques():
    # 60 titres masqués, les 50 prédits sont tous bons : DCG = IDCG (plafonné à 50 titres),
    # NDCG = 1 ; Recall = 50/60 = 5/6 ; score = 2 * 1 * 5/6 / (1 + 5/6) = 10/11.
    masques = [f"m{i}" for i in range(60)]
    score = calculer_score({"p": masques[:50]}, {"p": masques})
    assert score.ndcg == pytest.approx(1.0)
    assert score.recall == pytest.approx(5 / 6)
    assert score.score == pytest.approx(10 / 11)


def test_moyenne_harmonique_des_moyennes_pas_moyenne_des_scores():
    # p1 : masqué {a}, a au rang 1 -> NDCG 1, Recall 1.
    # p2 : masqués {b, c}, seul b trouvé au rang 1 -> DCG 1, IDCG 1 + 1/log2(3) = 1,63093,
    #      NDCG = 0,61315 ; Recall = 1/2.
    # Moyennes : NDCG = (1 + 0,61315) / 2 = 0,80657 ; Recall = 0,75.
    # Score = 2 * 0,80657 * 0,75 / (0,80657 + 0,75) = 0,77726.
    # (La moyenne des scores par playlist vaudrait (1 + 0,55080) / 2 = 0,77540, autre règle.)
    masques = {"p1": ["a"], "p2": ["b", "c"]}
    predictions = {"p1": ["a"], "p2": ["b", "x"]}
    score = calculer_score(predictions, masques)
    assert score.ndcg == pytest.approx(0.80657, abs=1e-5)
    assert score.recall == pytest.approx(0.75)
    assert score.score == pytest.approx(0.77726, abs=1e-5)


def test_titre_repete_compte_une_fois():
    # T = {a}, prédiction [a, a, ...] : seul le premier rang compte, NDCG = 1 et Recall = 1.
    assert ndcg_recall(["a", "a", "b"], {"a"}) == pytest.approx((1.0, 1.0))


def test_detail_par_scenario():
    masques = {"p1": ["a"], "p2": ["b"]}
    predictions = {"p1": ["a"], "p2": ["x"]}
    detail = score_par_scenario(predictions, masques, {"p1": "s1", "p2": "s2"})
    assert detail["s1"].score == pytest.approx(1.0)
    assert detail["s2"].score == 0.0
