"""Chaîne entière du reclasseur dans un seul processus (un seul verrou, un seul chargement).

    # deux moitiés croisées de V, puis modèle appris sur tout V et fichier de dépôt
    uv run python -X utf8 scripts/arbitre_chaine.py --sources voisins titre --prefixe vt \
        --nom arbitre-vt --depot --melange melange_vt --melange-test melange-voisins-titre
    # appris sur B (une playlist sur 4), noté sur V, contrôlé une fois sur V2, puis dépôt
    uv run python -X utf8 scripts/arbitre_chaine.py --sources … --prefixe s7 --nom arbitre-b \
        --train-b 4 --v2 --depot --paires

Étapes : tables manquantes (V en deux moitiés, B, V2, test), famille « paires » si demandée,
entraînement, notes sur V (global, par scénario, par moitié, intervalle à 95 % contre `voisins`
seul et contre le mélange), puis dépôt. `--melange NOM` : garde le mélange `pred_V_<NOM>_
croise.npy` pour les scénarios où il bat le reclasseur sur V (`--melange-test` : le fichier
`pred_test_<…>.npy` correspondant). `--plafonds suites=150 artiste=100` : candidats gardés par
source. Rien n'est envoyé.
"""

import argparse

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import depot, reclasseur, suivi, table

REFERENCE = "voisins"
SILENCE = {"dire": lambda _: None}


def moities(notes_a, notes_b, masque) -> str:
    morceaux = []
    for libelle, m in (("paire", masque), ("impaire", ~masque)):
        sa = comparer.Notes(notes_a.ndcg[m], notes_a.recall[m]).score()["score"]
        sb = comparer.Notes(notes_b.ndcg[m], notes_b.recall[m]).score()["score"]
        morceaux.append(f"moitié {libelle} {sa:.4f} -> {sb:.4f} ({sb - sa:+.4f})")
    return " ; ".join(morceaux)


def preparer(decoupe: str, nom: str, a, playlists=None) -> None:
    """Écrit la table si elle manque, et lui ajoute la famille « paires » si demandée."""
    if a.refaire or not table.lots(decoupe, nom):
        r = table.ecrire(decoupe, a.sources, playlists, nom, plafonds=a.plafonds, **SILENCE)
        print(
            f"table {decoupe}/{nom} : {r['playlists']} playlists, {r['lignes']} lignes, "
            f"{r['duree_s']} s, pic {r['memoire_max_mo']} Mo"
        )
    if a.paires and "co_max" not in table.noms_variables(decoupe, nom):
        with journal.Chrono() as c:
            table.ajouter_paires(decoupe, nom, **SILENCE)
        print(f"  paires ajoutées à {decoupe}/{nom} en {c.duree_s:.0f} s")
    if a.oeuvres and "version_part" not in table.noms_variables(decoupe, nom):
        table.ajouter_oeuvres(decoupe, nom, **SILENCE)
        print(f"  variables d'œuvre ajoutées à {decoupe}/{nom}")
    if a.titres and "t_etage" not in table.noms_variables(decoupe, nom):
        with journal.Chrono() as c:
            table.ajouter_titres(decoupe, nom, **SILENCE)
        print(f"  variables de titre ajoutées à {decoupe}/{nom} en {c.duree_s:.0f} s")


def noter(decoupe: str, classement, e, a, melange: str | None, garder: list[str] | None):
    """Note un classement ; renvoie `(pred, notes, scénarios où le mélange est gardé)`."""
    repli = candidats.vue(decoupe).populaires()
    ref = candidats.lire(REFERENCE, decoupe)
    pred_ref = candidats.predictions(ref, len(e), repli, e.visibles)
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    notes_ref = comparer.noter(pred_ref, e.masques_indptr, e.masques_indices)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    print(f"\n=== {a.nom} (B) contre {REFERENCE} seul (A), {decoupe} entier ===")
    print(comparer.afficher(comparer.comparer(notes_ref, notes, scenarios=e.scenario)))
    print(" ", moities(notes_ref, notes, pair))
    par = {"reference": notes_ref.par_scenario(e.scenario)}
    par["reclasseur"] = notes.par_scenario(e.scenario)
    chemin_melange = suivi.dossier() / f"pred_{decoupe}_{melange}_croise.npy"
    pred_m = None
    if melange and chemin_melange.exists():
        pred_m = np.load(chemin_melange)
        notes_m = comparer.noter(pred_m, e.masques_indptr, e.masques_indices)
        par["melange"] = notes_m.par_scenario(e.scenario)
        if garder is None:  # choix fait une seule fois, sur V
            n, r = notes_ref.score()["ndcg"], notes_ref.score()["recall"]
            ka, kb = 2 * r**2 / (n + r) ** 2, 2 * n**2 / (n + r) ** 2
            garder = [
                s
                for s in par["reclasseur"]
                if ka * par["melange"][s]["ndcg"] + kb * par["melange"][s]["recall"]
                > ka * par["reclasseur"][s]["ndcg"] + kb * par["reclasseur"][s]["recall"] + 0.001
            ]
    print("\npar scénario (score) : " + " | ".join(par))
    for s in par["reclasseur"]:
        print(f"  {s:<16} " + " | ".join(f"{par[k][s]['score']:.4f}" for k in par))
    suivi.resultat(
        f"reclasseur_{a.nom}",
        {"sources": a.sources, "tours": a.tours, "objectif": a.objectif, "paires": a.paires,
         "troncature": a.troncature, "train": f"B/{a.train_b}" if a.train_b else "V croisé",
         "plafonds": a.plafonds},
        decoupe, notes, e.scenario,
    )  # fmt: skip
    np.save(suivi.dossier() / f"pred_{decoupe}_{a.nom}.npy", pred)
    if garder and pred_m is not None:
        pred = np.where(np.isin(e.scenario, garder)[:, None], pred_m, pred)
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        print(f"\n=== hybride : mélange pour {garder}, reclasseur ailleurs, {decoupe} ===")
        print(comparer.afficher(comparer.comparer(notes_ref, notes, scenarios=e.scenario)))
        print(" ", moities(notes_ref, notes, pair))
        suivi.resultat(
            f"reclasseur_{a.nom}_hybride", {"melange_pour": garder}, decoupe, notes, e.scenario
        )
        np.save(suivi.dossier() / f"pred_{decoupe}_{a.nom}_hybride.npy", pred)
    return pred, notes, garder or []


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--sources", nargs="+", required=True)
    p.add_argument("--prefixe", required=True)
    p.add_argument("--nom", required=True)
    p.add_argument("--tours", type=int, default=300)
    p.add_argument("--troncature", type=int, default=60)
    p.add_argument("--objectif", choices=("lambdarank", "binaire"), default="lambdarank")
    p.add_argument("--plafonds", nargs="*", default=[])
    p.add_argument("--paires", action="store_true")
    p.add_argument("--titres", action="store_true", help="variables de la session Titres")
    p.add_argument("--oeuvres", action="store_true", help="variables de la table des œuvres")
    p.add_argument("--refaire", action="store_true")
    p.add_argument("--train-b", type=int, default=0, help="apprendre sur une playlist de B sur N")
    p.add_argument("--v2", action="store_true", help="contrôle unique sur V2")
    p.add_argument("--depot", action="store_true")
    p.add_argument("--melange")
    p.add_argument("--melange-test")
    p.add_argument("--sans-colonnes", nargs="*", default=[])
    p.add_argument("--attendu", default="non précisé")
    p.add_argument("--memoire", type=float, default=2.0)
    a = p.parse_args()
    a.plafonds = {x.split("=")[0]: int(x.split("=")[1]) for x in a.plafonds}
    params = dict(
        reclasseur.PARAMETRES_BINAIRE if a.objectif == "binaire" else reclasseur.PARAMETRES
    )
    if a.objectif != "binaire":
        params["lambdarank_truncation_level"] = a.troncature
    noms = [f"{a.prefixe}_pair", f"{a.prefixe}_impair"]
    with suivi.reserver(f"chaîne du reclasseur {a.nom}", a.memoire):
        e = candidats.entree("V")
        tout = np.arange(len(e))
        for m in (0, 1):
            preparer("V", noms[m], a, tout[tout % 2 == m])
        lots_v = table.lots("V", noms[0]) + table.lots("V", noms[1])
        colonnes = [c for c in table.noms_variables("V", noms[0]) if c not in a.sans_colonnes]
        print(f"{len(colonnes)} variables : {colonnes}")
        suivi.attendu(f"reclasseur_{a.nom}", a.attendu)
        with journal.Chrono() as chrono:
            if a.train_b:
                nb = f"{a.prefixe}_pas{a.train_b}"
                n_b = len(candidats.entree("B"))
                preparer("B", nb, a, np.arange(0, n_b, a.train_b))
                final = reclasseur.entrainer(table.lots("B", nb), colonnes, params, a.tours)
                classement = reclasseur.predire(final, lots_v, colonnes)
            else:
                parts, final = [], None
                for m in (0, 1):
                    booster = reclasseur.entrainer(
                        table.lots("V", noms[m]), colonnes, params, a.tours
                    )
                    parts.append(
                        reclasseur.predire(booster, table.lots("V", noms[1 - m]), colonnes)
                    )
                classement = pl.concat(parts).sort(["playlist_idx", "rang"])
        print(f"entraînement et classement de V : {chrono.duree_s:.0f} s")
        _, _, garder = noter("V", classement, e, a, a.melange, None)
        if a.depot and final is None:  # mode croisé : le modèle déposé est appris sur tout V
            final = reclasseur.entrainer(lots_v, colonnes, params, a.tours)
        if final is not None:
            dossier = suivi.dossier() / "modeles"
            dossier.mkdir(exist_ok=True)
            final.save_model(str(dossier / f"{a.nom}.txt"))
            suivi.ecrire_json(
                dossier / f"{a.nom}.json",
                {"colonnes": colonnes, "sources": a.sources, "plafonds": a.plafonds,
                 "train": f"B une sur {a.train_b}" if a.train_b else "V entier",
                 "melange_pour": garder},
            )  # fmt: skip
            print(
                "importance (gain, %) :",
                [(n, round(g, 1)) for n, g in reclasseur.importances(final)[:25]],
            )
        if a.v2 and final is not None:
            preparer("V2", a.prefixe, a)
            e2 = candidats.entree("V2")
            classement2 = reclasseur.predire(final, table.lots("V2", a.prefixe), colonnes)
            print("\n##### CONTRÔLE V2 (à ne regarder qu'une fois par modèle candidat au dépôt)")
            noter("V2", classement2, e2, a, a.melange, garder)
        if not a.depot:
            return
        preparer("test", a.prefixe, a)
        t = candidats.entree("test")
        classement_t = reclasseur.predire(final, table.lots("test", a.prefixe), colonnes)
        secours = [candidats.lire(s, "test") for s in a.sources]
        courtes = int((candidats.predictions(classement_t, len(t)) < 0).any(axis=1).sum())
        pred_t = reclasseur.propositions(
            classement_t, t, secours=secours, repli=candidats.vue("test").populaires()
        )
        if garder and a.melange_test:
            pred_mt = np.load(suivi.dossier() / f"pred_test_{a.melange_test}.npy")
            masque_t = np.isin(t.scenario, garder)
            pred_t = np.where(masque_t[:, None], pred_mt, pred_t)
            print(f"test : mélange gardé pour {int(masque_t.sum())} playlists ({garder})")
        chemin = depot.ecrire(pred_t, a.nom)
        np.save(suivi.dossier() / f"pred_test_{a.nom}.npy", pred_t)
        print(f"{courtes} playlists du test complétées par le secours ou les morceaux fréquents")
        print("FICHIER DE DÉPÔT VALIDÉ :", chemin)


if __name__ == "__main__":
    main()
