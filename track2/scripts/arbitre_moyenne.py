"""Moyenne de plusieurs reclasseurs déjà appris, à partir de leurs classements écrits (léger).

    uv run python -X utf8 scripts/arbitre_moyenne.py V arbitre-g12 arbitre-f12 arbitre-d12

Lit `RACINE/arbitre/classement_<découpe>_<modèle>.parquet` (200 premiers candidats par playlist).
Dans chaque playlist, le score de chaque modèle est centré-réduit ; un candidat absent des 200
premiers d'un modèle reçoit le plus petit score de ce modèle dans la playlist. On fait la
moyenne, on classe, on complète les listes courtes par `voisins` puis les morceaux fréquents.
Compare au premier modèle de la liste (écart apparié et intervalle à 95 %) : toutes les
combinaisons de 2 modèles et plus qui contiennent le premier. Écrit au journal.
"""

import itertools
import sys

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import reclasseur, suivi


def centrer(t: pl.DataFrame, nom: str) -> pl.DataFrame:
    s = pl.col("score").cast(pl.Float64)
    z = (s - s.mean().over("playlist_idx")) / s.std().over("playlist_idx").fill_null(1.0)
    return t.select("playlist_idx", "track_idx", z.fill_nan(0.0).alias(nom))


def moyenne(classements: dict, poids: dict | None = None) -> pl.DataFrame:
    """Moyenne pondérée (`poids` : {modèle: poids}, 1 par défaut) des scores centrés-réduits."""
    noms = list(classements)
    poids = {n: (poids or {}).get(n, 1.0) for n in noms}
    u = None
    for nom, t in classements.items():
        z = centrer(t, nom)
        u = (
            z
            if u is None
            else u.join(z, on=["playlist_idx", "track_idx"], how="full", coalesce=True)
        )
    planchers = [pl.col(n).fill_null(pl.col(n).min().over("playlist_idx")) for n in noms]
    u = u.with_columns(planchers).with_columns(
        (pl.sum_horizontal([pl.col(n) * poids[n] for n in noms]) / sum(poids.values()))
        .cast(pl.Float32)
        .alias("score")
    )
    return candidats.normaliser(u["playlist_idx"], u["track_idx"], u["score"], n_max=None)


EXTERNES = {  # classements venus d'une autre machine (colonnes playlist_idx, track_idx, score)
    "b240": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240.parquet",
    "b240p": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240p.parquet",
    "b240g": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240g.parquet",
    "b240h": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240h.parquet",
    "b240c": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240c.parquet",
    "moy789": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240pilelent_moy789.parquet",
    "mini78": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_mini-{decoupe}-reclasseur_b240pilelent_moy78.parquet",
    "cat": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240cat.parquet",
    "xgb240": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240xgb.parquet",
    "xgb240n": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_titouan-{decoupe}-reclasseur_b240xgbn.parquet",
    "f1023": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_mini-{decoupe}-reclasseur_b240pilelent_f1023.parquet",
    "moy789f": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_mini-{decoupe}-reclasseur_b240pilelent_moy789_f1023.parquet",
    "moys10": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_mini-{decoupe}-reclasseur_b240pilelent_moy789_f1023_s10.parquet",
    "e9f": r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-reclasseur_b240pilelent9_f1023.parquet",
}


def lire_classement(d, decoupe: str, modele: str) -> pl.DataFrame:
    if modele in EXTERNES:
        t = pl.read_parquet(EXTERNES[modele].format(decoupe=decoupe))
        return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)
    return pl.read_parquet(d / f"classement_{decoupe}_{modele}.parquet")


def main(decoupe: str, modeles: list[str]) -> None:
    d = suivi.dossier()
    e = candidats.entree(decoupe)
    ref = candidats.lire("voisins", decoupe)
    repli = candidats.vue(decoupe).populaires()
    cl = {m: lire_classement(d, decoupe, m) for m in modeles}

    def noter(t):
        pred = reclasseur.propositions(t, e, secours=[ref], repli=repli)
        return pred, comparer.noter(pred, e.masques_indptr, e.masques_indices)

    pred0, base = noter(cl[modeles[0]])
    pair = np.arange(len(e)) % 2 == 0
    print(f"{decoupe} : {modeles[0]} seul {base.score()['score']:.4f}")
    for k in range(2, len(modeles) + 1):
        for combi in itertools.combinations(modeles, k):
            if modeles[0] not in combi:
                continue
            pred, notes = noter(moyenne({m: cl[m] for m in combi}))
            c = comparer.comparer(base, notes, scenarios=e.scenario)
            v, bas, haut = c["ecart"]["score"]
            moities = [
                comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"]
                - comparer.Notes(base.ndcg[m], base.recall[m]).score()["score"]
                for m in (pair, ~pair)
            ]
            nom = "+".join(x.removeprefix("arbitre-") for x in combi)
            print(
                f"  moyenne {nom:<14} {c['b']['score']:.4f} (NDCG {c['b']['ndcg']:.4f}, Recall "
                f"{c['b']['recall']:.4f}) : {v:+.4f} [{bas:+.4f} ; {haut:+.4f}], moitiés "
                f"{moities[0]:+.4f} / {moities[1]:+.4f}"
            )
            np.save(d / f"pred_{decoupe}_moyenne_{nom}.npy", pred)
            suivi.resultat(f"moyenne_{nom}", {"modeles": list(combi)}, decoupe, notes, e.scenario)


if __name__ == "__main__":
    main(sys.argv[1], sys.argv[2:])
