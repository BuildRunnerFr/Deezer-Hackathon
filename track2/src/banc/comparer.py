"""Noter des prédictions en entiers et comparer deux modèles avec un intervalle à 95 %.

Les prédictions sont un tableau `(n_playlists, 50)` d'entiers de morceaux (ceux du cache),
aligné sur les playlists d'une découpe ; la vérité est la partie masquée de cette découpe.

    from banc import cache, comparer
    v = cache.charger_decoupe("V")
    notes_a = comparer.noter(pred_a, v.masques_indptr, v.masques_indices)   # NDCG, Recall par
    notes_b = comparer.noter(pred_b, v.masques_indptr, v.masques_indices)   # playlist
    comparer.comparer(notes_a, notes_b, scenarios=v.scenario)   # écart B − A, intervalle à 95 %
    comparer.comparer_fichiers("a.npy", "b.npy", "V")           # idem depuis deux fichiers

L'intervalle vient d'un rééchantillonnage apparié (bootstrap) : on retire les playlists au
hasard avec remise, les mêmes pour A et B, et on recalcule à chaque tirage la moyenne
harmonique du NDCG moyen et du Recall moyen. Si l'intervalle de l'écart contient 0, la
différence peut être due au hasard du choix des playlists.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np

K = 50
_GAINS = 1.0 / np.log2(np.arange(2, K + 2))
_IDCG = np.cumsum(_GAINS)


@dataclass(frozen=True)
class Notes:
    """NDCG@50 et Recall@50 de chaque playlist (tableaux de même longueur)."""

    ndcg: np.ndarray
    recall: np.ndarray

    def score(self) -> dict:
        n, r = float(self.ndcg.mean()), float(self.recall.mean())
        return {"score": harmonique(n, r), "ndcg": n, "recall": r}

    def par_scenario(self, scenarios: np.ndarray) -> dict[str, dict]:
        resultat = {}
        for nom in dict.fromkeys(scenarios.tolist()):
            choix = scenarios == nom
            resultat[str(nom)] = Notes(self.ndcg[choix], self.recall[choix]).score()
        return resultat


def harmonique(n, r):
    """Moyenne harmonique (0 si l'un des deux vaut 0) ; accepte des nombres ou des tableaux."""
    n, r = np.asarray(n, dtype=float), np.asarray(r, dtype=float)
    somme = n + r
    resultat = np.where(somme > 0, 2 * n * r / np.where(somme > 0, somme, 1), 0.0)
    return float(resultat) if resultat.ndim == 0 else resultat


def noter(predictions: np.ndarray, masques_indptr: np.ndarray, masques_indices: np.ndarray):
    """NDCG@50 et Recall@50 par playlist. Même formule que `banc.score` (testé à l'identique).

    `predictions` : `(n, k)` entiers, k ≤ 50, -1 = case vide. Un morceau répété dans une ligne
    ne compte qu'à son premier rang. Une playlist sans morceau masqué est refusée.
    """
    predictions = np.asarray(predictions)
    n, k = predictions.shape
    if k > K:
        raise ValueError(f"Au plus {K} morceaux par playlist, reçu {k}.")
    nb_masques = np.diff(masques_indptr).astype(np.int64)
    if len(nb_masques) != n:
        raise ValueError(f"{n} lignes de prédictions pour {len(nb_masques)} playlists.")
    if (nb_masques == 0).any():
        raise ValueError("Une playlist sans titre masqué ne peut pas être notée.")
    # Clé unique (playlist, morceau) : appartenance testée d'un seul coup.
    base = np.int64(max(int(masques_indices.max()), int(predictions.max())) + 2)
    lignes = np.repeat(np.arange(n, dtype=np.int64), nb_masques)
    cles_masques = lignes * base + masques_indices.astype(np.int64)
    cles_pred = np.arange(n, dtype=np.int64)[:, None] * base + predictions.astype(np.int64)
    trouve = np.isin(cles_pred, cles_masques) & (predictions >= 0)
    # Répétitions dans une ligne : seul le premier rang compte.
    ordre = np.argsort(predictions, axis=1, kind="stable")
    tries = np.take_along_axis(predictions, ordre, axis=1)
    repete_trie = np.zeros_like(trouve)
    repete_trie[:, 1:] = tries[:, 1:] == tries[:, :-1]
    repete = np.zeros_like(trouve)
    np.put_along_axis(repete, ordre, repete_trie, axis=1)
    trouve &= ~repete
    dcg = (trouve * _GAINS[:k]).sum(axis=1)
    ndcg = dcg / _IDCG[np.minimum(K, nb_masques) - 1]
    recall = trouve.sum(axis=1) / nb_masques
    return Notes(ndcg, recall)


def comparer(
    a: Notes,
    b: Notes,
    scenarios: np.ndarray | None = None,
    n_tirages: int = 2000,
    graine: int = 0,
) -> dict:
    """Écart B − A sur le score, le NDCG et le Recall, avec intervalle à 95 % apparié.

    Renvoie `{"a": ..., "b": ..., "ecart": {"score": (valeur, bas, haut), ...},
    "p_b_meilleur": part des tirages où B bat A, "par_scenario": {...}}`.
    `tranche` vaut « B meilleur », « A meilleur » ou « indécis » selon l'intervalle du score.
    """
    n = len(a.ndcg)
    if len(b.ndcg) != n:
        raise ValueError("Les deux modèles doivent être notés sur les mêmes playlists.")
    rng = np.random.default_rng(graine)
    tirages = {cle: np.empty(n_tirages) for cle in ("score", "ndcg", "recall")}
    colonnes = np.stack([a.ndcg, a.recall, b.ndcg, b.recall], axis=1)
    fait = 0
    while fait < n_tirages:  # par paquets, pour borner la mémoire (paquet × n entiers)
        paquet = min(n_tirages - fait, max(1, 4_000_000 // n))
        moyennes = colonnes[rng.integers(0, n, size=(paquet, n))].mean(axis=1)
        na, ra, nb, rb = moyennes.T
        tirages["ndcg"][fait : fait + paquet] = nb - na
        tirages["recall"][fait : fait + paquet] = rb - ra
        tirages["score"][fait : fait + paquet] = harmonique(nb, rb) - harmonique(na, ra)
        fait += paquet
    sa, sb = a.score(), b.score()
    ecart = {}
    for cle, valeurs in tirages.items():
        bas, haut = np.percentile(valeurs, [2.5, 97.5])
        ecart[cle] = (sb[cle] - sa[cle], float(bas), float(haut))
    _, bas, haut = ecart["score"]
    resultat = {
        "n_playlists": n,
        "a": sa,
        "b": sb,
        "ecart": ecart,
        "p_b_meilleur": float((tirages["score"] > 0).mean()),
        "tranche": "B meilleur" if bas > 0 else "A meilleur" if haut < 0 else "indécis",
    }
    if scenarios is not None:
        pa, pb = a.par_scenario(scenarios), b.par_scenario(scenarios)
        resultat["par_scenario"] = {
            nom: {cle: pb[nom][cle] - pa[nom][cle] for cle in ("score", "ndcg", "recall")}
            for nom in pa
        }
    return resultat


def lire_predictions(chemin: Path | str, decoupe) -> np.ndarray:
    """Lit des prédictions alignées sur une découpe.

    `.npy` : tableau `(n, 50)` d'entiers de morceaux, dans l'ordre des playlists de la découpe.
    `.csv` ou `.parquet` : colonnes `playlist_id, rank, track_id` (format de soumission), avec
    des identifiants Deezer en chaînes ; ils sont convertis en entiers par le cache.
    """
    chemin = Path(chemin)
    if chemin.suffix == ".npy":
        return np.load(chemin)
    import polars as pl

    from banc import cache

    table = pl.read_csv(chemin) if chemin.suffix == ".csv" else pl.read_parquet(chemin)
    socle = cache.charger()
    rang_playlist = {pid: i for i, pid in enumerate(decoupe.playlist_id)}
    predictions = np.full((len(rang_playlist), K), -1, dtype=np.int32)
    lignes = np.array([rang_playlist[p] for p in table["playlist_id"].to_list()])
    morceaux = socle.entiers_de(table["track_id"].to_list())
    predictions[lignes, table["rank"].to_numpy() - 1] = morceaux
    return predictions


def comparer_fichiers(chemin_a, chemin_b, nom_decoupe: str = "V", **options) -> dict:
    """Compare deux fichiers de prédictions sur une découpe figée (« V », « V2 », « B »)."""
    from banc import cache

    decoupe = cache.charger_decoupe(nom_decoupe)
    notes = [
        noter(lire_predictions(c, decoupe), decoupe.masques_indptr, decoupe.masques_indices)
        for c in (chemin_a, chemin_b)
    ]
    return comparer(notes[0], notes[1], scenarios=decoupe.scenario, **options)


def afficher(resultat: dict) -> str:
    """Résumé lisible d'une comparaison, à coller dans un rapport."""
    lignes = [f"{resultat['n_playlists']} playlists, B − A (intervalle à 95 %) :"]
    for cle in ("score", "ndcg", "recall"):
        valeur, bas, haut = resultat["ecart"][cle]
        lignes.append(
            f"  {cle:<7} A {resultat['a'][cle]:.4f}  B {resultat['b'][cle]:.4f}  "
            f"écart {valeur:+.4f} [{bas:+.4f} ; {haut:+.4f}]"
        )
    lignes.append(f"  verdict : {resultat['tranche']} (B gagne {resultat['p_b_meilleur']:.0%})")
    for nom, ecart in resultat.get("par_scenario", {}).items():
        lignes.append(f"  {nom:<16} NDCG {ecart['ndcg']:+.4f}  Recall {ecart['recall']:+.4f}")
    return "\n".join(lignes)
