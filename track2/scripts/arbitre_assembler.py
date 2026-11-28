"""Assemble le fichier final à partir de plusieurs classements : un modèle par scénario.

    uv run python -X utf8 scripts/arbitre_assembler.py --nom arbitre-final \
        --defaut arbitre-b8t --pour titre_seul,titre_1=arbitre-g1 titre_10=arbitre-g3 \
        [--melange titre_seul=melange_vt] [--une-version] [--v2] [--depot]

Chaque modèle cité doit avoir ses classements `classement_<découpe>_<modèle>.parquet` (écrits
par `arbitre_chaine.py`, option `--classements` pour V2 et le test). Note l'assemblage sur V
(global, par scénario, intervalle à 95 % contre `voisins` seul et contre `--base`) ; `--v2` :
contrôle unique sur V2 ; `--depot` : fichier validé pour le vrai test. `--une-version` : ne
propose qu'une version de chaque œuvre. Rien n'est envoyé.
"""

import argparse

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import depot, reclasseur, suivi

REFERENCE = "voisins"
MELANGES = {"V": "pred_V_{}_croise.npy", "V2": "pred_V2_{}_applique.npy", "test": None}


def assembler(decoupe: str, a, oeuvre=None):
    e = candidats.entree(decoupe)
    d = suivi.dossier()
    modele_de = {s: a.defaut for s in dict.fromkeys(e.scenario.tolist())}
    for regle in a.pour:
        scenarios, modele = regle.split("=")
        for s in scenarios.split(","):
            modele_de[s] = modele
    ref = candidats.lire(REFERENCE, decoupe)
    repli = candidats.vue(decoupe).populaires()
    pred = np.full((len(e), 50), -1, dtype=np.int32)
    for modele in dict.fromkeys(modele_de.values()):
        classement = pl.read_parquet(d / f"classement_{decoupe}_{modele}.parquet")
        if oeuvre is not None:
            from arbitre_post import une_version

            classement = une_version(classement, oeuvre)
        p = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
        masque = np.isin(e.scenario, [s for s, m in modele_de.items() if m == modele])
        pred[masque] = p[masque]
    for regle in a.melange:
        scenarios, nom = regle.split("=")
        if decoupe == "test":
            pred_m = np.load(d / f"pred_test_{a.melange_test}.npy")
        else:
            pred_m = np.load(d / MELANGES[decoupe].format(nom))
        masque = np.isin(e.scenario, scenarios.split(","))
        pred[masque] = pred_m[masque]
    return e, ref, repli, pred, modele_de


def noter(decoupe: str, a, oeuvre) -> None:
    e, ref, repli, pred, modele_de = assembler(decoupe, a, oeuvre)
    notes_ref = comparer.noter(
        candidats.predictions(ref, len(e), repli, e.visibles), e.masques_indptr, e.masques_indices
    )
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    print(f"\n=== {a.nom} sur {decoupe} : {modele_de} ; mélange : {a.melange}")
    bases = [(f"{REFERENCE} seul", notes_ref)]
    chemin_base = suivi.dossier() / f"pred_{decoupe}_{a.base}.npy"
    if a.base and chemin_base.exists():
        bases.append(
            (a.base, comparer.noter(np.load(chemin_base), e.masques_indptr, e.masques_indices))
        )
    for libelle, base in bases:
        print(f"--- contre {libelle} (A)")
        print(comparer.afficher(comparer.comparer(base, notes, scenarios=e.scenario)))
        m = [
            comparer.Notes(notes.ndcg[x], notes.recall[x]).score()["score"]
            - comparer.Notes(base.ndcg[x], base.recall[x]).score()["score"]
            for x in (pair, ~pair)
        ]
        print(f"  moitiés {m[0]:+.4f} et {m[1]:+.4f}")
    print(
        "  par scénario :",
        {s: round(v["score"], 4) for s, v in notes.par_scenario(e.scenario).items()},
    )
    np.save(suivi.dossier() / f"pred_{decoupe}_{a.nom}.npy", pred)
    suivi.resultat(
        f"assemblage_{a.nom}",
        {"defaut": a.defaut, "pour": a.pour, "melange": a.melange, "une_version": a.une_version},
        decoupe, notes, e.scenario,
    )  # fmt: skip


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--nom", required=True)
    p.add_argument("--defaut", required=True)
    p.add_argument("--pour", nargs="*", default=[])
    p.add_argument("--melange", nargs="*", default=[])
    p.add_argument("--melange-test", default="melange-voisins-titre")
    p.add_argument("--base")
    p.add_argument("--une-version", action="store_true")
    p.add_argument("--v2", action="store_true")
    p.add_argument("--depot", action="store_true")
    a = p.parse_args()
    oeuvre = None
    if a.une_version:
        from arbitre_post import oeuvres

        oeuvre = oeuvres()
    noter("V", a, oeuvre)
    if a.v2:
        print("\n##### CONTRÔLE V2 (à ne regarder qu'une fois par candidat au dépôt)")
        noter("V2", a, oeuvre)
    if a.depot:
        e, _, _, pred, _ = assembler("test", a, oeuvre)
        chemin = depot.ecrire(pred, a.nom)
        np.save(suivi.dossier() / f"pred_test_{a.nom}.npy", pred)
        print("FICHIER DE DÉPÔT VALIDÉ :", chemin)


if __name__ == "__main__":
    main()
