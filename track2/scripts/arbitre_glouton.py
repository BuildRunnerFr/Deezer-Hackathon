"""Sélection gloutonne des 50 finaux avec pénalité douce par artiste et par album (léger).

    uv run python -X utf8 scripts/arbitre_glouton.py arbitre-h12ct [--appliquer arbitre-h12ct-final]

Dans le top 150 d'un classement écrit, on choisit les 50 propositions une à une :
score_effectif(c) = z(c) − λ_art × (déjà pris du même artiste) − λ_alb × (déjà pris du même
album), où z est le score centré-réduit dans la playlist. Les λ dépendent de la case
(scénario, tranche de concentration des artistes parmi les visibles). Réglés sur V pair,
notés sur V impair ; adoptés seulement si la borne basse à 95 % du gain est > 0. Avec
`--appliquer`, écrit les classements V2 et test du modèle donné avec les λ retenus (V2 noté).
"""

import argparse
import itertools

import numba
import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import reclasseur, suivi, variables

N_TETE = 150
GRILLE_ART = (0.0, -0.05, -0.02, 0.02, 0.05, 0.1, 0.2)  # négatif = bonus
GRILLE_ALB = (0.0, -0.05, -0.02, 0.02, 0.05, 0.1)
BORNES_CONC = (0.0, 0.2, 0.4, 0.7, 1.01)  # part de l'artiste le plus présent parmi les visibles


@numba.njit(cache=True)
def _glouton(z, art, alb, lam_art, lam_alb, k):
    n, m = z.shape
    sortie = np.full((n, k), -1, np.int64)
    for i in range(n):
        pris = np.zeros(m, np.bool_)
        for r in range(k):
            meilleur, j_m = -1e30, -1
            for j in range(m):
                if pris[j] or not np.isfinite(z[i, j]):
                    continue
                na = 0
                nb = 0
                for q in range(r):
                    jj = sortie[i, q]
                    if art[i, jj] == art[i, j]:
                        na += 1
                    if alb[i, jj] == alb[i, j]:
                        nb += 1
                s = z[i, j] - lam_art[i] * na - lam_alb[i] * nb
                if s > meilleur:
                    meilleur, j_m = s, j
            if j_m < 0:
                break
            pris[j_m] = True
            sortie[i, r] = j_m
    return sortie


class Tete:
    """Top 150 d'un classement en tableaux denses (playlists × 150)."""

    def __init__(self, classement: pl.DataFrame, n: int, ctx):
        t = classement.filter(pl.col("rang") <= N_TETE)
        p = t["playlist_idx"].to_numpy()
        r = t["rang"].to_numpy().astype(np.int64) - 1
        s = pl.col("score").cast(pl.Float64)
        t = t.with_columns(
            ((s - s.mean().over("playlist_idx")) / s.std().over("playlist_idx").fill_null(1.0))
            .fill_nan(0.0)
            .alias("z")
        )
        self.track = np.full((n, N_TETE), -1, np.int64)
        self.z = np.full((n, N_TETE), np.nan)
        self.track[p, r] = t["track_idx"].to_numpy()
        self.z[p, r] = t["z"].to_numpy()
        vide = self.track < 0
        self.art = np.where(vide, -1, ctx.artiste[np.maximum(self.track, 0)]).astype(np.int64)
        self.alb = np.where(vide, -2, ctx.album[np.maximum(self.track, 0)]).astype(np.int64)

    def classement(self, lam_art, lam_alb) -> pl.DataFrame:
        ordre = _glouton(self.z, self.art, self.alb, lam_art, lam_alb, 50)
        lignes, rangs = np.nonzero(ordre >= 0)
        tracks = self.track[lignes, ordre[lignes, rangs]]
        return pl.DataFrame(
            {
                "playlist_idx": lignes.astype(np.int32),
                "track_idx": tracks.astype(np.int32),
                "score": (1000.0 - rangs).astype(np.float32),
                "rang": (rangs + 1).astype(np.int32),
            }
        )


def cases(e, ctx) -> np.ndarray:
    """Numéro de case par playlist : scénario × tranche de concentration des artistes."""
    ptr, ind = np.asarray(e.visibles_indptr), np.asarray(e.visibles_indices)
    conc = np.zeros(len(e))
    for i in range(len(e)):
        a = ctx.artiste[ind[ptr[i] : ptr[i + 1]]]
        if len(a):
            conc[i] = np.bincount(a - a.min()).max() / len(a)
    tranche = np.searchsorted(BORNES_CONC, conc, side="right") - 1
    scen = np.unique(e.scenario, return_inverse=True)[1]
    return scen * (len(BORNES_CONC) - 1) + tranche


def noter(tete, lam_art, lam_alb, e, ref, repli):
    pred = reclasseur.propositions(tete.classement(lam_art, lam_alb), e, secours=[ref], repli=repli)
    return pred, comparer.noter(pred, e.masques_indptr, e.masques_indices)


def score_sur(notes, masque):
    return comparer.Notes(notes.ndcg[masque], notes.recall[masque]).score()["score"]


def regler(tete, case, e, ref, repli, regle: np.ndarray):
    """λ par case, choisis sur les playlists `regle` : chaque case à son tour, les autres à 0."""
    n = len(e)
    zero = np.zeros(n)
    _, base = noter(tete, zero, zero, e, ref, repli)
    essais = {}
    for la, lb in itertools.product(GRILLE_ART, GRILLE_ALB):
        if la == lb == 0.0:
            continue
        _, nt = noter(tete, np.full(n, la), np.full(n, lb), e, ref, repli)
        essais[(la, lb)] = nt
        print(f"  λ artiste {la}, album {lb} : V {nt.score()['score']:.4f}", flush=True)
    lam = {}
    for c in np.unique(case):
        dans = case == c
        meilleur, choix = score_sur(base, regle), (0.0, 0.0)
        for cle, nt in essais.items():
            nd, rc = base.ndcg.copy(), base.recall.copy()
            nd[dans], rc[dans] = nt.ndcg[dans], nt.recall[dans]
            s = score_sur(comparer.Notes(nd, rc), regle)
            if s > meilleur + 1e-6:
                meilleur, choix = s, cle
        lam[int(c)] = choix
    return base, lam


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("modele")
    p.add_argument("--appliquer", default=None)
    a = p.parse_args()
    d = suivi.dossier()
    ctx = variables.contexte("V", d)
    e = candidats.entree("V")
    ref, repli = candidats.lire("voisins", "V"), candidats.vue("V").populaires()
    tete = Tete(pl.read_parquet(d / f"classement_V_{a.modele}.parquet"), len(e), ctx)
    case = cases(e, ctx)
    pair = np.arange(len(e)) % 2 == 0
    suivi.attendu(
        f"glouton_{a.modele}",
        "+0,0000 à +0,0008 sur V impair (J1 et S1 : un plafond dur par artiste perdait "
        "0,0002 à 0,0006 ; ici pénalité douce par case)",
    )
    base, lam = regler(tete, case, e, ref, repli, pair)
    print("λ retenus (case : artiste, album) :", {c: v for c, v in lam.items() if v != (0, 0)})
    la = np.array([lam[int(c)][0] for c in case])
    lb = np.array([lam[int(c)][1] for c in case])
    _, notes = noter(tete, la, lb, e, ref, repli)
    impair = ~pair
    gain = comparer.comparer(
        comparer.Notes(base.ndcg[impair], base.recall[impair]),
        comparer.Notes(notes.ndcg[impair], notes.recall[impair]),
        scenarios=e.scenario[impair],
    )
    v, bas, haut = gain["ecart"]["score"]
    print(
        f"\nV impair : sans {gain['a']['score']:.4f}, avec {gain['b']['score']:.4f} : "
        f"{v:+.4f} [{bas:+.4f} ; {haut:+.4f}]  → {'GARDÉ' if bas > 0 else 'non gardé'}"
    )
    suivi.resultat(f"glouton_{a.modele}", {"lambdas": str(lam)}, "V", notes, e.scenario)
    if not a.appliquer or bas <= 0:
        return
    for decoupe in ("V2", "test"):
        ed = candidats.entree(decoupe)
        cd = variables.contexte(decoupe, d)
        td = Tete(pl.read_parquet(d / f"classement_{decoupe}_{a.appliquer}.parquet"), len(ed), cd)
        kd = cases(ed, cd)
        lad = np.array([lam.get(int(c), (0, 0))[0] for c in kd])
        lbd = np.array([lam.get(int(c), (0, 0))[1] for c in kd])
        nom = f"{a.appliquer}-glouton"
        td.classement(lad, lbd).write_parquet(d / f"classement_{decoupe}_{nom}.parquet")
        if decoupe == "V2":
            z0 = np.zeros(len(ed))
            rv, rp = candidats.lire("voisins", "V2"), candidats.vue("V2").populaires()
            _, n0 = noter(td, z0, z0, ed, rv, rp)
            _, n1 = noter(td, lad, lbd, ed, rv, rp)
            r = comparer.comparer(n0, n1, scenarios=ed.scenario)
            v, bas, haut = r["ecart"]["score"]
            print(
                f"V2 : {r['a']['score']:.4f} → {r['b']['score']:.4f} : {v:+.4f} [{bas:+.4f} ; {haut:+.4f}]"
            )
    print("classements V2 et test écrits :", nom)


if __name__ == "__main__":
    main()
