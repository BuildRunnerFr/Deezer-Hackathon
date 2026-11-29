"""Capacité du reclasseur sur des tables déjà écrites : plus de feuilles, plus d'arbres, et la
courbe du score officiel sur V tous les `--pas-courbe` arbres (rapport ML1).

    uv run python -X utf8 scripts/arbitre_capacite.py --modele arbitre-h12 --train B:h12_pas1_n10 \
        --nom arbitre-h12c --feuilles 255 --min-feuille 300 --taux 0.05 --tours 900

Les variables sont celles du modèle `--modele` (même table, même mesure attribuable). Le nombre
d'arbres retenu est lu sur la courbe de V ; on écrit les classements de V, V2 et du test à ce
nombre d'arbres (V2 n'est pas noté ici). Rien n'est envoyé.
"""

import argparse
import json

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import reclasseur, suivi, table


def classer(booster, lots, colonnes, n_tours):
    parts = []
    for chemin in lots:
        cles = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx"])
        x = reclasseur._lire_lot(chemin, tuple(colonnes))
        s = booster.predict(x, num_iteration=n_tours, num_threads=reclasseur.FILS)
        parts.append(cles.with_columns(pl.Series("score", s.astype(np.float32))))
    t = pl.concat(parts)
    return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--modele", required=True)
    p.add_argument("--train", required=True)
    p.add_argument("--notes", nargs="+", default=["V:h12_pair", "V:h12_impair"])
    p.add_argument("--v2", default="V2:h12")
    p.add_argument("--test", default="test:h12")
    p.add_argument("--nom", required=True)
    p.add_argument("--feuilles", type=int, default=255)
    p.add_argument("--min-feuille", type=int, default=300)
    p.add_argument("--taux", type=float, default=0.05)
    p.add_argument("--tours", type=int, default=900)
    p.add_argument("--pas-courbe", type=int, default=100)
    p.add_argument("--graine", type=int, default=20261128)
    p.add_argument("--memoire", type=float, default=3.0)
    p.add_argument("--plus-colonnes", nargs="*", default=[], help="colonnes ajoutées (greffes)")
    p.add_argument("--base", default=None, help="modèle de comparaison (défaut : --modele)")
    a = p.parse_args()
    d = suivi.dossier()
    colonnes = json.loads((d / "modeles" / f"{a.modele}.json").read_text(encoding="utf-8"))[
        "colonnes"
    ]
    colonnes = colonnes + [c for c in a.plus_colonnes if c not in colonnes]
    a.base = a.base or a.modele
    params = dict(reclasseur.PARAMETRES) | {
        "lambdarank_truncation_level": 300,
        "num_leaves": a.feuilles,
        "min_data_in_leaf": a.min_feuille,
        "learning_rate": a.taux,
        "seed": a.graine,
    }
    e = candidats.entree("V")
    ref = candidats.lire("voisins", "V")
    repli = candidats.vue("V").populaires()
    base = np.load(d / f"pred_V_{a.base}.npy")
    notes_base = comparer.noter(base, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    suivi.attendu(
        f"reclasseur_{a.nom}",
        f"+0,0005 à +0,002 contre {a.modele} : {a.feuilles} feuilles, min {a.min_feuille}, "
        f"taux {a.taux}, jusqu'à {a.tours} arbres (le Mac : capacité + volume = +0,0044)",
    )
    with suivi.reserver(f"capacité {a.nom}", a.memoire):
        lots = table.lots(*a.train.split(":"))
        booster = reclasseur.entrainer(
            lots, colonnes, params, a.tours, dire=lambda m: print(m, flush=True), poids=True
        )
        booster.save_model(str(d / "modeles" / f"{a.nom}.txt"))
        suivi.ecrire_json(
            d / "modeles" / f"{a.nom}.json",
            {"colonnes": colonnes, "train": a.train, "parametres": params},
        )
        lots_v = [c for cible in a.notes for c in table.lots(*cible.split(":"))]
        meilleur = (None, -1.0, None)
        for n in range(a.pas_courbe, a.tours + 1, a.pas_courbe):
            c = classer(booster, lots_v, colonnes, n)
            pred = reclasseur.propositions(c, e, secours=[ref], repli=repli)
            notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
            r = comparer.comparer(notes_base, notes, scenarios=e.scenario)
            v, bas, haut = r["ecart"]["score"]
            m = [
                comparer.Notes(notes.ndcg[x], notes.recall[x]).score()["score"]
                - comparer.Notes(notes_base.ndcg[x], notes_base.recall[x]).score()["score"]
                for x in (pair, ~pair)
            ]
            print(
                f"  {n:>4} arbres : V {r['b']['score']:.4f} ; contre {a.base} {v:+.4f} "
                f"[{bas:+.4f} ; {haut:+.4f}], moitiés {m[0]:+.4f} / {m[1]:+.4f}",
                flush=True,
            )
            if r["b"]["score"] > meilleur[1]:
                meilleur = (n, r["b"]["score"], (c, pred, notes))
        n, score, (c, pred, notes) = meilleur
        print(f"retenu : {n} arbres, V {score:.4f}", flush=True)
        c.filter(pl.col("rang") <= 200).write_parquet(
            d / f"classement_V_{a.nom}.parquet", compression="zstd"
        )
        np.save(d / f"pred_V_{a.nom}.npy", pred)
        suivi.resultat(f"reclasseur_{a.nom}", {"arbres": n, **params}, "V", notes, e.scenario)
        for cible in (a.v2, a.test):
            decoupe, nom_table = cible.split(":")
            c = classer(booster, table.lots(decoupe, nom_table), colonnes, n)
            c.filter(pl.col("rang") <= 200).write_parquet(
                d / f"classement_{decoupe}_{a.nom}.parquet", compression="zstd"
            )
        print("classements V2 et test écrits (non notés)", flush=True)


if __name__ == "__main__":
    main()
