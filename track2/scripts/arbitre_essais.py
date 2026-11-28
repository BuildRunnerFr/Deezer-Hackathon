"""Série d'essais du reclasseur en deux moitiés croisées de V, dans un seul processus.

    uv run python -X utf8 scripts/arbitre_essais.py base "paires:+paires" "binaire:+paires;objectif=binaire"

Premier argument facultatif `base=<nom>` : repère lu dans `pred_V_<nom>.npy`.
Chaque essai s'écrit `nom[:réglage;réglage…]`. Réglages : `+paires` (ajoute la famille de
paires aux tables si elle manque), `sans=famille|famille`, `objectif=binaire`,
`troncature=100`, `tours=600`, `pas=0.05`, `feuilles=63`, `tables=pair|impair` (noms des deux
tables de V). Chaque essai est comparé à `voisins` seul et au premier essai de la série, avec
l'intervalle à 95 %, et journalisé avec son résultat attendu (`attendu=texte_sans_espace`).
"""

import sys

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import reclasseur, suivi, table, variables

REFERENCE = "voisins"


def lire(texte: str) -> tuple[str, dict]:
    nom, _, suite = texte.partition(":")
    reglages = {"sans": [], "objectif": "lambdarank", "troncature": 60, "tours": 300, "pas": 0.08,
                "feuilles": 127, "tables": ["pair", "impair"], "paires": False, "attendu": "non précisé"}  # fmt: skip
    for morceau in filter(None, suite.split(";")):
        if morceau == "+paires":
            reglages["paires"] = True
            continue
        cle, _, valeur = morceau.partition("=")
        if cle in ("sans", "tables"):
            reglages[cle] = valeur.split("|")
        elif cle in ("troncature", "tours", "feuilles"):
            reglages[cle] = int(valeur)
        elif cle == "pas":
            reglages[cle] = float(valeur)
        else:
            reglages[cle] = valeur.replace("_", " ") if cle == "attendu" else valeur
    return nom, reglages


def essai(nom: str, r: dict, e, ref, repli):
    params = dict(
        reclasseur.PARAMETRES_BINAIRE if r["objectif"] == "binaire" else reclasseur.PARAMETRES
    )
    if r["objectif"] != "binaire":
        params["lambdarank_truncation_level"] = r["troncature"]
    params |= {"learning_rate": r["pas"], "num_leaves": r["feuilles"]}
    tables = r["tables"]
    for t in tables:
        if r["paires"] and "co_max" not in table.noms_variables("V", t):
            with journal.Chrono() as c:
                table.ajouter_paires("V", t, dire=lambda _: None)
            print(f"  famille paires ajoutée à V/{t} en {c.duree_s:.0f} s")
    sans = set(r["sans"]) | (set() if r["paires"] else {"paires"})
    colonnes = [
        c for c in table.noms_variables("V", tables[0]) if variables.famille_de(c) not in sans
    ]
    suivi.attendu(f"reclasseur_{nom}", r["attendu"])
    parts, booster = [], None
    with journal.Chrono() as chrono:
        for m in (0, 1):
            booster = reclasseur.entrainer(
                table.lots("V", tables[m]), colonnes, params, r["tours"], dire=lambda _: None
            )
            parts.append(reclasseur.predire(booster, table.lots("V", tables[1 - m]), colonnes))
    classement = pl.concat(parts).sort(["playlist_idx", "rang"])
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    np.save(suivi.dossier() / f"pred_V_{nom}.npy", pred)
    suivi.resultat(
        f"reclasseur_{nom}",
        {k: v for k, v in r.items() if k != "attendu"} | {"variables": len(colonnes)},
        "V", notes, e.scenario, chrono, note="deux moitiés croisées de V",
    )  # fmt: skip
    print(f"  {len(colonnes)} variables, {chrono.duree_s:.0f} s ; importance :",
          [(n, round(g, 1)) for n, g in reclasseur.importances(booster)[:14]])  # fmt: skip
    return notes


def main(arguments: list[str]) -> None:
    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    ref = candidats.lire(REFERENCE, "V")
    notes_ref = comparer.noter(
        candidats.predictions(ref, len(e), repli, e.visibles), e.masques_indptr, e.masques_indices
    )
    pair = np.arange(len(e)) % 2 == 0
    premier = None
    if arguments and arguments[0].startswith("base="):  # essai déjà noté, servi en repère
        pred_base = np.load(suivi.dossier() / f"pred_V_{arguments[0][5:]}.npy")
        premier = comparer.noter(pred_base, e.masques_indptr, e.masques_indices)
        arguments = arguments[1:]
    for texte in arguments:
        nom, r = lire(texte)
        print(f"\n##### essai {nom} : {r}")
        notes = essai(nom, r, e, ref, repli)
        for libelle, base in ((REFERENCE, notes_ref), ("premier essai", premier)):
            if base is None:
                continue
            c = comparer.comparer(base, notes, scenarios=e.scenario)
            v, bas, haut = c["ecart"]["score"]
            sa = [
                comparer.Notes(base.ndcg[m], base.recall[m]).score()["score"] for m in (pair, ~pair)
            ]
            sb = [
                comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"]
                for m in (pair, ~pair)
            ]
            print(
                f"  contre {libelle} : {c['a']['score']:.4f} -> {c['b']['score']:.4f} "
                f"({v:+.4f} [{bas:+.4f} ; {haut:+.4f}]) ; NDCG {c['b']['ndcg']:.4f}, Recall "
                f"{c['b']['recall']:.4f} ; moitiés {sb[0] - sa[0]:+.4f} et {sb[1] - sa[1]:+.4f}"
            )
        print(
            "  par scénario :",
            {s: round(v["score"], 4) for s, v in notes.par_scenario(e.scenario).items()},
        )
        premier = premier or notes


if __name__ == "__main__":
    with suivi.reserver("série d'essais du reclasseur", memoire_go=2.0):
        main(sys.argv[1:])
