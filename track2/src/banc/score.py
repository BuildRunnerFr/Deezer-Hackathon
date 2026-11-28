"""Score officiel : moyenne harmonique du NDCG@50 et du Recall@50 (chacun moyenné)."""

import math
from dataclasses import dataclass
from itertools import accumulate

K = 50
_GAINS = [1 / math.log2(rang + 1) for rang in range(1, K + 1)]
_IDCG = list(accumulate(_GAINS))  # _IDCG[n - 1] = meilleur DCG possible avec n titres masqués


@dataclass(frozen=True)
class Score:
    ndcg: float
    recall: float
    score: float


def moyenne_harmonique(a: float, b: float) -> float:
    return 0.0 if a == 0 or b == 0 else 2 * a * b / (a + b)


def ndcg_recall(predits: list[str], masques: set[str]) -> tuple[float, float]:
    """NDCG@50 et Recall@50 d'une playlist. Un titre répété ne compte qu'à son premier rang."""
    if not masques:
        raise ValueError("Une playlist sans titre masqué ne peut pas être notée.")
    vus: set[str] = set()
    dcg = 0.0
    trouves = 0
    for rang, titre in enumerate(predits[:K]):
        if titre in masques and titre not in vus:
            dcg += _GAINS[rang]
            trouves += 1
        vus.add(titre)
    idcg = _IDCG[min(K, len(masques)) - 1]
    return dcg / idcg, trouves / len(masques)


def calculer_score(predictions: dict[str, list[str]], masques: dict[str, list[str]]) -> Score:
    """Une playlist sans prédiction compte comme une liste vide (donc 0)."""
    if not masques:
        raise ValueError("Aucune playlist à noter.")
    resultats = [ndcg_recall(predictions.get(pid, []), set(m)) for pid, m in masques.items()]
    ndcg = sum(n for n, _ in resultats) / len(resultats)
    recall = sum(r for _, r in resultats) / len(resultats)
    return Score(ndcg, recall, moyenne_harmonique(ndcg, recall))


def score_par_scenario(
    predictions: dict[str, list[str]],
    masques: dict[str, list[str]],
    scenarios: dict[str, str],
) -> dict[str, Score]:
    """Un score par scénario, dans l'ordre où les scénarios apparaissent."""
    par_scenario: dict[str, dict[str, list[str]]] = {}
    for pid, masque in masques.items():
        par_scenario.setdefault(scenarios[pid], {})[pid] = masque
    return {nom: calculer_score(predictions, m) for nom, m in par_scenario.items()}
