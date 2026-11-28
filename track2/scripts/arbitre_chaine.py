"""Chaîne entière du reclasseur dans un seul processus (un seul verrou, un seul chargement) :
tables de V en deux moitiés, reclasseur croisé noté sur V, puis, avec `--depot`, modèle appris
sur tout V, table du vrai test, prédictions et fichier de dépôt validé.

    uv run python -X utf8 scripts/arbitre_chaine.py --sources voisins titre --prefixe vt \
        --nom arbitre-vt --depot [--paires] [--melange melange_vt]

`--melange NOM` : compare aussi au mélange croisé `pred_V_<NOM>_croise.npy`, et garde le mélange
pour les scénarios où il bat le reclasseur sur V (le fichier `pred_test_<fichier>.npy` du
mélange doit alors exister pour le test : `--melange-test`).
"""

import argparse

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import depot, reclasseur, suivi, table

REFERENCE = "voisins"


def moities(notes_a, notes_b, masque) -> str:
    morceaux = []
    for libelle, m in (("paire", masque), ("impaire", ~masque)):
        sa = comparer.Notes(notes_a.ndcg[m], notes_a.recall[m]).score()["score"]
        sb = comparer.Notes(notes_b.ndcg[m], notes_b.recall[m]).score()["score"]
        morceaux.append(f"moitié {libelle} {sa:.4f} -> {sb:.4f} ({sb - sa:+.4f})")
    return " ; ".join(morceaux)


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--sources", nargs="+", required=True)
    p.add_argument("--prefixe", required=True)
    p.add_argument("--nom", required=True)
    p.add_argument("--tours", type=int, default=300)
    p.add_argument("--troncature", type=int, default=60)
    p.add_argument("--objectif", choices=("lambdarank", "binaire"), default="lambdarank")
    p.add_argument("--paires", action="store_true")
    p.add_argument("--refaire", action="store_true")
    p.add_argument("--depot", action="store_true")
    p.add_argument("--melange")
    p.add_argument("--melange-test")
    p.add_argument("--sans-colonnes", nargs="*", default=[])
    p.add_argument("--attendu", default="non précisé")
    p.add_argument("--memoire", type=float, default=2.0)
    a = p.parse_args()
    params = dict(
        reclasseur.PARAMETRES_BINAIRE if a.objectif == "binaire" else reclasseur.PARAMETRES
    )
    if a.objectif != "binaire":
        params["lambdarank_truncation_level"] = a.troncature
    noms = {0: f"{a.prefixe}_pair", 1: f"{a.prefixe}_impair"}
    with suivi.reserver(f"chaîne du reclasseur {a.nom}", a.memoire), journal.Chrono() as chrono:
        e = candidats.entree("V")
        tout = np.arange(len(e))
        for m, nom in noms.items():
            if a.refaire or not table.lots("V", nom):
                r = table.ecrire("V", a.sources, tout[tout % 2 == m], nom, dire=lambda _: None)
                print(f"table V/{nom} : {r['lignes']} lignes, {r['duree_s']} s")
                if a.paires:
                    table.ajouter_paires("V", nom, dire=lambda _: None)
            elif a.paires and "co_max" not in table.noms_variables("V", nom):
                table.ajouter_paires("V", nom, dire=lambda _: None)
        colonnes = [c for c in table.noms_variables("V", noms[0]) if c not in a.sans_colonnes]
        print(f"{len(colonnes)} variables : {colonnes}")
        suivi.attendu(f"reclasseur_{a.nom}", a.attendu)
        parts = []
        for m in (0, 1):
            booster = reclasseur.entrainer(table.lots("V", noms[m]), colonnes, params, a.tours)
            parts.append(reclasseur.predire(booster, table.lots("V", noms[1 - m]), colonnes))
        print("importance (gain, %) :", [(n, round(g, 1)) for n, g in reclasseur.importances(booster)[:20]])
        classement = pl.concat(parts).sort(["playlist_idx", "rang"])
        repli = candidats.vue("V").populaires()
        ref = candidats.lire(REFERENCE, "V")
        pred_ref = candidats.predictions(ref, len(e), repli, e.visibles)
        pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
        notes_ref = comparer.noter(pred_ref, e.masques_indptr, e.masques_indices)
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        pair = tout % 2 == 0
        print(f"\n=== {a.nom} en croisé (B) contre {REFERENCE} seul (A), V entier ===")
        print(comparer.afficher(comparer.comparer(notes_ref, notes, scenarios=e.scenario)))
        print(" ", moities(notes_ref, notes, pair))
        par = {"reference": notes_ref.par_scenario(e.scenario), "reclasseur": notes.par_scenario(e.scenario)}
        garder_melange: list[str] = []
        if a.melange:
            pred_m = np.load(suivi.dossier() / f"pred_V_{a.melange}_croise.npy")
            notes_m = comparer.noter(pred_m, e.masques_indptr, e.masques_indices)
            par["melange"] = notes_m.par_scenario(e.scenario)
            ca, cb = (lambda s: (s["ndcg"], s["recall"]))(notes_ref.score())
            somme = (ca + cb) ** 2
            ka, kb = 2 * cb**2 / somme, 2 * ca**2 / somme
            for s in par["reclasseur"]:
                val = lambda x, s=s: ka * x[s]["ndcg"] + kb * x[s]["recall"]  # noqa: E731
                if val(par["melange"]) > val(par["reclasseur"]) + 0.001:
                    garder_melange.append(s)
            print(f"\n=== {a.nom} (B) contre le mélange {a.melange} (A) ===")
            print(comparer.afficher(comparer.comparer(notes_m, notes, scenarios=e.scenario)))
            print(" ", moities(notes_m, notes, pair))
        print("\npar scénario (score) : " + " | ".join(par))
        for s in par["reclasseur"]:
            print(f"  {s:<16} " + " | ".join(f"{par[k][s]['score']:.4f}" for k in par))
        np.save(suivi.dossier() / f"pred_V_{a.nom}.npy", pred)
        suivi.resultat(
            f"reclasseur_{a.nom}",
            {"sources": a.sources, "tours": a.tours, "objectif": a.objectif,
             "troncature": a.troncature, "variables": len(colonnes), "paires": a.paires},
            "V", notes, e.scenario, chrono, note="deux moitiés croisées de V",
        )  # fmt: skip
        if garder_melange:
            masque = np.isin(e.scenario, garder_melange)
            pred_h = np.where(masque[:, None], pred_m, pred)
            notes_h = comparer.noter(pred_h, e.masques_indptr, e.masques_indices)
            print(f"\n=== hybride : mélange pour {garder_melange}, reclasseur ailleurs ===")
            print(comparer.afficher(comparer.comparer(notes_ref, notes_h, scenarios=e.scenario)))
            print(" ", moities(notes_ref, notes_h, pair))
            np.save(suivi.dossier() / f"pred_V_{a.nom}_hybride.npy", pred_h)
            suivi.resultat(
                f"reclasseur_{a.nom}_hybride", {"melange_pour": garder_melange}, "V", notes_h,
                e.scenario, chrono, note="reclasseur croisé + mélange sur les scénarios cités",
            )  # fmt: skip
        if not a.depot:
            return
        # ---- Dépôt : modèle appris sur tout V, appliqué au vrai test ----
        final = reclasseur.entrainer(
            table.lots("V", noms[0]) + table.lots("V", noms[1]), colonnes, params, a.tours
        )
        dossier = suivi.dossier() / "modeles"
        dossier.mkdir(exist_ok=True)
        final.save_model(str(dossier / f"{a.nom}.txt"))
        suivi.ecrire_json(dossier / f"{a.nom}.json", {"colonnes": colonnes, "train": "V entier"})
        if a.refaire or not table.lots("test", a.prefixe):
            r = table.ecrire("test", a.sources, None, a.prefixe, dire=lambda _: None)
            print(f"table test/{a.prefixe} : {r['lignes']} lignes, {r['duree_s']} s")
            if a.paires:
                table.ajouter_paires("test", a.prefixe, dire=lambda _: None)
        t = candidats.entree("test")
        classement_t = reclasseur.predire(final, table.lots("test", a.prefixe), colonnes)
        secours = [candidats.lire(s, "test") for s in a.sources]
        courtes = int((candidats.predictions(classement_t, len(t)) < 0).any(axis=1).sum())
        pred_t = reclasseur.propositions(
            classement_t, t, secours=secours, repli=candidats.vue("test").populaires()
        )
        if garder_melange and a.melange_test:
            pred_mt = np.load(suivi.dossier() / f"pred_test_{a.melange_test}.npy")
            masque_t = np.isin(t.scenario, garder_melange)
            pred_t = np.where(masque_t[:, None], pred_mt, pred_t)
            print(f"test : mélange gardé pour {int(masque_t.sum())} playlists ({garder_melange})")
        chemin = depot.ecrire(pred_t, a.nom)
        np.save(suivi.dossier() / f"pred_test_{a.nom}.npy", pred_t)
        print(f"{courtes} playlists du test complétées par le secours ou les morceaux fréquents")
        print("FICHIER DE DÉPÔT VALIDÉ :", chemin)


if __name__ == "__main__":
    main()
