"""Entraîne le reclasseur et le note sur une découpe, avec le score officiel.

    # deux moitiés croisées de V (chaque moitié est classée par le modèle appris sur l'autre)
    uv run python -X utf8 scripts/arbitre_reclasser.py croise --nom essai1
    # entraîné sur B, noté sur V (puis V2 avec --note V2:tout)
    uv run python -X utf8 scripts/arbitre_reclasser.py entrainer --train B:b15k --note V:pair V:impair

`--sans famille…` retire des familles de variables ; `--objectif binaire` ; `--troncature 100`.
Les prédictions vont dans `RACINE/arbitre/pred_<decoupe>_<nom>.npy`, le modèle dans
`RACINE/arbitre/modeles/<nom>.txt`.
"""

import argparse

import numpy as np

from banc import candidats, comparer, journal
from banc.arbitre import reclasseur, suivi, table, variables

REFERENCE = "voisins"


def colonnes_gardees(decoupe: str, nom: str, sans: list[str], sans_colonnes: list[str]):
    toutes = table.noms_variables(decoupe, nom)
    return [
        c
        for c in toutes
        if variables.famille_de(c) not in sans and c not in sans_colonnes
    ]


def parametres(a) -> dict:
    base = reclasseur.PARAMETRES_BINAIRE if a.objectif == "binaire" else reclasseur.PARAMETRES
    p = dict(base)
    if a.objectif != "binaire":
        p["lambdarank_truncation_level"] = a.troncature
    p["learning_rate"] = a.pas_apprentissage
    p["num_leaves"] = a.feuilles
    return p


def noter(decoupe: str, classement, nom: str, a, chrono, colonnes, note: str = ""):
    """Note un classement sur une découpe, le compare à la référence, journalise, sauve."""
    e = candidats.entree(decoupe)
    repli = candidats.vue(decoupe).populaires()
    ref = candidats.lire(REFERENCE, decoupe)
    pred_ref = candidats.predictions(ref, len(e), repli, e.visibles)
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    servies = np.unique(classement["playlist_idx"].to_numpy())
    notes_ref = comparer.noter(pred_ref, e.masques_indptr, e.masques_indices)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    if len(servies) < len(e):  # notation partielle : seulement les playlists classées
        notes_ref = comparer.Notes(notes_ref.ndcg[servies], notes_ref.recall[servies])
        notes = comparer.Notes(notes.ndcg[servies], notes.recall[servies])
        scenarios = e.scenario[servies]
    else:
        scenarios = e.scenario
    print(f"\n=== {nom} (B) contre {REFERENCE} seul (A), sur {decoupe} ===")
    print(comparer.afficher(comparer.comparer(notes_ref, notes, scenarios=scenarios)))
    pair = servies % 2 == 0 if len(servies) < len(e) else np.arange(len(e)) % 2 == 0
    for libelle, m in (("paire", pair), ("impaire", ~pair)):
        if m.any():
            sa = comparer.Notes(notes_ref.ndcg[m], notes_ref.recall[m]).score()["score"]
            sb = comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"]
            print(f"  moitié {libelle} : {sa:.4f} -> {sb:.4f} ({sb - sa:+.4f})")
    pa, pb = notes_ref.par_scenario(scenarios), notes.par_scenario(scenarios)
    print("  par scénario (score) : référence -> reclasseur")
    for s in pa:
        print(f"    {s:<16} {pa[s]['score']:.4f} -> {pb[s]['score']:.4f}")
    np.save(suivi.dossier() / f"pred_{decoupe}_{nom}.npy", pred)
    suivi.resultat(
        f"reclasseur_{nom}",
        {
            "objectif": a.objectif,
            "troncature": a.troncature,
            "tours": a.tours,
            "feuilles": a.feuilles,
            "pas": a.pas_apprentissage,
            "sans": a.sans,
            "variables": len(colonnes),
            "playlists_notees": int(len(servies)),
        },
        decoupe,
        notes,
        scenarios,
        chrono,
        note=note,
    )
    return notes


def croise(a) -> None:
    """Deux moitiés de V : chaque moitié est classée par le modèle appris sur l'autre."""
    colonnes = colonnes_gardees("V", "pair", a.sans, a.sans_colonnes)
    print(f"{len(colonnes)} variables : {colonnes}")
    suivi.attendu(f"reclasseur_{a.nom}", a.attendu)
    parts = []
    with journal.Chrono() as chrono:
        for train, autre in (("pair", "impair"), ("impair", "pair")):
            booster = reclasseur.entrainer(
                table.lots("V", train), colonnes, parametres(a), a.tours
            )
            parts.append(reclasseur.predire(booster, table.lots("V", autre), colonnes))
            if train == "pair":
                print("  importance (gain, %) :")
                for nom, gain in reclasseur.importances(booster)[:25]:
                    print(f"    {nom:<22}{gain:6.1f}")
    import polars as pl

    classement = pl.concat(parts).sort(["playlist_idx", "rang"])
    noter("V", classement, a.nom, a, chrono, colonnes, note="deux moitiés croisées de V")


def entrainer(a) -> None:
    decoupe_train, nom_train = a.train.split(":")
    colonnes = colonnes_gardees(decoupe_train, nom_train, a.sans, a.sans_colonnes)
    print(f"{len(colonnes)} variables : {colonnes}")
    suivi.attendu(f"reclasseur_{a.nom}", a.attendu)
    with journal.Chrono() as chrono:
        booster = reclasseur.entrainer(
            table.lots(decoupe_train, nom_train), colonnes, parametres(a), a.tours
        )
    dossier = suivi.dossier() / "modeles"
    dossier.mkdir(exist_ok=True)
    booster.save_model(str(dossier / f"{a.nom}.txt"))
    suivi.ecrire_json(dossier / f"{a.nom}.json", {"colonnes": colonnes, "train": a.train})
    print("  importance (gain, %) :")
    for nom, gain in reclasseur.importances(booster)[:30]:
        print(f"    {nom:<22}{gain:6.1f}")
    par_decoupe: dict = {}
    for cible in a.note:
        decoupe, nom_table = cible.split(":")
        par_decoupe.setdefault(decoupe, []).extend(table.lots(decoupe, nom_table))
    for decoupe, chemins in par_decoupe.items():
        classement = reclasseur.predire(booster, chemins, colonnes)
        noter(decoupe, classement, a.nom, a, chrono, colonnes, note=f"entraîné sur {a.train}")


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("mode", choices=("croise", "entrainer"))
    p.add_argument("--nom", required=True)
    p.add_argument("--train", default="B:b15k")
    p.add_argument("--note", nargs="*", default=["V:pair", "V:impair"])
    p.add_argument("--sans", nargs="*", default=[])
    p.add_argument("--sans-colonnes", nargs="*", default=[])
    p.add_argument("--objectif", choices=("lambdarank", "binaire"), default="lambdarank")
    p.add_argument("--troncature", type=int, default=60)
    p.add_argument("--tours", type=int, default=400)
    p.add_argument("--feuilles", type=int, default=127)
    p.add_argument("--pas-apprentissage", type=float, default=0.08)
    p.add_argument("--attendu", default="non précisé")
    p.add_argument("--memoire", type=float, default=2.0)
    a = p.parse_args()
    with suivi.reserver(f"reclasseur {a.nom} ({a.mode})", a.memoire):
        (croise if a.mode == "croise" else entrainer)(a)


if __name__ == "__main__":
    main()
