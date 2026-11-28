"""Gain de chaque source par RETRAIT, sur des tables déjà écrites (un seul processus, un verrou).

    uv run python -X utf8 scripts/arbitre_retrait.py --train B:d12_pas2_n25 \
        --note V:d12_pair V:d12_impair --modele arbitre-d12 --un-lot-sur 2 \
        deuxtours artiste_vote titre_passe2 voisins_oeuvre

Pour chaque source x : on retire les candidats que x est seule à proposer, ses variables
(`n_x`, `r_x`, `a_x`, `c_x`, `m_x`), et on recalcule `rrf` et `nb_sources` sans elle ; puis on
réentraîne (mêmes réglages que le modèle `--modele`, sur un lot sur `--un-lot-sur` de la table
d'apprentissage) et on note sur V. Le repère est le même entraînement AVEC toutes les sources,
sur les mêmes lots. Écart apparié et intervalle à 95 % par source, écrits au journal.
Les variables des familles `paires` et `signaux` ne dépendent pas des sources : inchangées.
"""

import argparse
import json
import shutil
import time

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import reclasseur, suivi, table

COLONNES_SOURCE = ("n_", "r_", "a_", "c_", "m_")


def sans_source(lot: pl.DataFrame, x: str) -> pl.DataFrame:
    """Le lot tel qu'il serait sans la source `x`."""
    if f"a_{x}" not in lot.columns:
        return lot
    present = lot[f"a_{x}"] == 0
    lot = lot.filter(~(present & (lot["nb_sources"] == 1)))  # candidats de x seule : retirés
    present = (lot[f"a_{x}"] == 0).to_numpy()
    rang = lot[f"r_{x}"].to_numpy().astype(np.float64)
    part = np.where(present, 1.0 / (60.0 + np.nan_to_num(rang, nan=1e9)), 0.0)
    lot = lot.with_columns(
        (pl.col("rrf") - pl.Series(part.astype(np.float32))).alias("rrf"),
        (pl.col("nb_sources") - pl.Series(present.astype(np.int8))).alias("nb_sources"),
    )
    return lot.drop([f"{p}{x}" for p in COLONNES_SOURCE if f"{p}{x}" in lot.columns])


def ecrire_copie(chemins, dossier, x: str | None) -> list:
    dossier.mkdir(parents=True, exist_ok=True)
    sorties = []
    for i, chemin in enumerate(chemins):
        lot = pl.read_parquet(chemin)
        if x is not None:
            lot = sans_source(lot, x)
        sortie = dossier / f"lot-{i:04d}.parquet"
        lot.write_parquet(sortie)
        sorties.append(sortie)
    return sorties


def classer(booster, chemins, colonnes, x: str | None) -> pl.DataFrame:
    parts = []
    for chemin in chemins:
        lot = pl.read_parquet(chemin)
        if x is not None:
            lot = sans_source(lot, x)
        xs = lot.select([pl.col(c).cast(pl.Float32) for c in colonnes]).to_numpy()
        score = booster.predict(xs, num_threads=reclasseur.FILS).astype(np.float32)
        parts.append(
            lot.select("playlist_idx", "track_idx").with_columns(pl.Series("score", score))
        )
    t = pl.concat(parts)
    return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("sources", nargs="+")
    p.add_argument("--train", required=True)
    p.add_argument("--note", nargs="+", required=True)
    p.add_argument("--modele", required=True)
    p.add_argument("--un-lot-sur", type=int, default=2)
    p.add_argument("--tours", type=int, default=300)
    p.add_argument("--troncature", type=int, default=300)
    p.add_argument("--memoire", type=float, default=2.5)
    a = p.parse_args()
    infos = json.loads(
        (suivi.dossier() / "modeles" / f"{a.modele}.json").read_text(encoding="utf-8")
    )
    colonnes_toutes = infos["colonnes"]
    params = dict(reclasseur.PARAMETRES) | {"lambdarank_truncation_level": a.troncature}
    decoupe_train, nom_train = a.train.split(":")
    lots_train = table.lots(decoupe_train, nom_train)[:: a.un_lot_sur]
    lots_note = [c for cible in a.note for c in table.lots(*cible.split(":"))]
    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    ref = candidats.lire("voisins", "V")
    tmp = suivi.dossier() / "table" / "_retrait"
    resultats = {}
    with suivi.reserver(f"retrait de sources ({len(a.sources)})", a.memoire):
        for x in [None, *a.sources]:
            debut = time.perf_counter()
            colonnes = [
                c
                for c in colonnes_toutes
                if x is None or c not in {f"{q}{x}" for q in COLONNES_SOURCE}
            ]
            copie = ecrire_copie(lots_train, tmp / (x or "toutes"), x)
            booster = reclasseur.entrainer(
                copie, colonnes, params, a.tours, dire=lambda _: None, poids=True
            )
            shutil.rmtree(tmp / (x or "toutes"), ignore_errors=True)
            pred = reclasseur.propositions(
                classer(booster, lots_note, colonnes, x), e, secours=[ref], repli=repli
            )
            notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
            resultats[x] = notes
            nom = x or "toutes les sources"
            ligne = f"{nom:<20} V {notes.score()['score']:.4f}"
            if x is not None:
                base = resultats[None]
                c = comparer.comparer(notes, base, scenarios=e.scenario)
                v, bas, haut = c["ecart"]["score"]
                pair = np.arange(len(e)) % 2 == 0
                m = [
                    comparer.Notes(base.ndcg[s], base.recall[s]).score()["score"]
                    - comparer.Notes(notes.ndcg[s], notes.recall[s]).score()["score"]
                    for s in (pair, ~pair)
                ]
                ligne += (
                    f" ; apport de la source (avec − sans) {v:+.4f} [{bas:+.4f} ; {haut:+.4f}],"
                    f" moitiés {m[0]:+.4f} et {m[1]:+.4f} ; par scénario : "
                    + ", ".join(f"{s} {d['score']:+.4f}" for s, d in c["par_scenario"].items())
                )
            print(ligne + f" ({time.perf_counter() - debut:.0f} s)", flush=True)
            suivi.resultat(
                f"retrait_{x or 'aucun'}",
                {"modele": a.modele, "train": a.train, "un_lot_sur": a.un_lot_sur},
                "V", notes, e.scenario,
            )  # fmt: skip


if __name__ == "__main__":
    main()
