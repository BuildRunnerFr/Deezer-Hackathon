"""Ligne de commande : `python -m banc evaluer ...` et `python -m banc soumettre ...`."""

import argparse
from pathlib import Path

from banc import donnees, masquage, soumission
from banc.modeles import MODELES
from banc.score import calculer_score, score_par_scenario


def evaluer(args: argparse.Namespace) -> None:
    playlists = donnees.lire_entrainement(args.data)
    validation = masquage.creer_validation(playlists, args.n_validation, args.graine)
    recommander = MODELES[args.modele](validation.entrainement)
    predictions = recommander(validation.visibles)

    total = calculer_score(predictions, validation.masques)
    print(f"Modèle {args.modele} : {len(validation.visibles)} playlists de validation")
    print(
        f"Score global : {total.score:.4f} (NDCG@50 {total.ndcg:.4f}, Recall@50 {total.recall:.4f})"
    )
    print(f"{'scénario':<18}{'playlists':>10}{'NDCG@50':>10}{'Recall@50':>11}{'score':>9}")
    par_scenario = score_par_scenario(predictions, validation.masques, validation.scenarios)
    for scenario in masquage.SCENARIOS:
        if scenario.nom in par_scenario:
            s = par_scenario[scenario.nom]
            n = sum(1 for nom in validation.scenarios.values() if nom == scenario.nom)
            print(f"{scenario.nom:<18}{n:>10}{s.ndcg:>10.4f}{s.recall:>11.4f}{s.score:>9.4f}")


def soumettre(args: argparse.Namespace) -> None:
    recommander = MODELES[args.modele](donnees.lire_entrainement(args.data))
    test = donnees.lire_test(args.data)
    soumission.ecrire(recommander(test), test, args.sortie)
    print(f"{len(test)} playlists écrites et validées dans {args.sortie}")


def main(argv: list[str] | None = None) -> int:
    parseur = argparse.ArgumentParser(prog="banc", description=__doc__)
    sous = parseur.add_subparsers(dest="commande", required=True)
    for nom, fonction in (("evaluer", evaluer), ("soumettre", soumettre)):
        p = sous.add_parser(nom)
        p.add_argument("--data", type=Path, required=True, help="dossier data/ (non versionné)")
        p.add_argument("--modele", choices=sorted(MODELES), required=True)
        p.set_defaults(fonction=fonction)
        if nom == "evaluer":
            p.add_argument("--n-validation", type=int, default=7000)
            p.add_argument("--graine", type=int, default=42)
        else:
            p.add_argument("--sortie", type=Path, required=True)
    args = parseur.parse_args(argv)
    try:
        args.fonction(args)
    except (FileNotFoundError, ValueError) as erreur:
        print(f"Erreur : {erreur}")
        return 1
    return 0
