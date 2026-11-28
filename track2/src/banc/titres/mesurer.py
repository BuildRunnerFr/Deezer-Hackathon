"""Produire et mesurer les candidats de la source « titre » sur une découpe.

    uv run python -X utf8 -m banc.titres.mesurer V                 # écrit titre.parquet et mesure
    uv run python -X utf8 -m banc.titres.mesurer test              # écrit seulement (pas de vérité)

En Python :
    table, modele, etages = produire("V", parametres={"kappa": 8})
    mesure = mesurer_et_journaliser(table, "V", "titre", {...}, attendu="...")
"""

import sys
import time

import numpy as np

from banc import candidats, journal, ressources
from banc.titres import familles, source

SESSION = "titres"
SCENARIOS_TITRE = ("titre_seul", "titre_1", "titre_10", "titre_25_hasard")
REGLAGES = {"kappa": 2.0, "alpha": 0.0, "part_voisines": 0.7}  # adoptés sur V
AVEC_MARCHE = True  # comptages par marché pour les playlists qui ont des morceaux visibles


def construire_modele(decoupe: str, fusions=None, **parametres) -> source.ModeleTitre:
    """Modèle de titres sur ce que la découpe a le droit de voir (pas de fuite)."""
    return source.construire(candidats.vue(decoupe), fusions, **parametres)


def produire(decoupe: str, modele=None, nom: str | None = "titre", parametres=None, fusions=None):
    """Candidats « titre » de toutes les playlists titrées de la découpe.

    Rend `(table au format commun, modèle, étage par playlist)`. Si `nom` est donné, le fichier
    `RACINE/candidats/<decoupe>/<nom>.parquet` est écrit.
    """
    parametres = parametres or {}
    if modele is None:
        modele = construire_modele(decoupe, fusions, **parametres)
    else:
        for cle, valeur in parametres.items():
            if hasattr(modele, cle):
                setattr(modele, cle, valeur)
    e = candidats.entree(decoupe)
    morceaux, scores, etages = modele.candidats(e.titres, e.visibles_indptr, e.visibles_indices)
    lignes, _ = np.nonzero(morceaux >= 0)
    garde = morceaux >= 0
    table = candidats.normaliser(lignes, morceaux[garde], scores[garde], e.visibles)
    if nom:
        candidats.ecrire(nom, decoupe, lignes, morceaux[garde], scores[garde], e.visibles,
                         parametres={"modele": "titre", **parametres},
                         compte_vue=candidats.vue(decoupe).comptes())  # fmt: skip
    return table, modele, etages


def mesurer_et_journaliser(table, decoupe: str, nom: str, parametres: dict, attendu: str = "",
                           duree_s=None, repli=None, journaliser: bool = True) -> dict:  # fmt: skip
    """Score de la source seule (repli : morceaux populaires) et ligne au journal commun.

    `attendu` : le résultat prédit AVANT de lancer, gardé dans la note du journal.
    """
    e = candidats.entree(decoupe)
    if repli is None:
        repli = candidats.vue(decoupe).populaires()
    mesure = candidats.mesurer(table, e, repli=repli)
    if journaliser:
        journal.journaliser(
            session=SESSION, modele=nom, parametres=parametres, decoupe=decoupe,
            score=mesure["score"], par_scenario=mesure["par_scenario"], duree_s=duree_s,
            memoire_max_mo=journal.memoire_max_mo(),
            note=f"attendu : {attendu} | moitiés {mesure['moities'][0]:.4f} / "
                 f"{mesure['moities'][1]:.4f}",
        )  # fmt: skip
    return mesure


def resume(mesure: dict, scenarios=SCENARIOS_TITRE) -> str:
    """Une ligne : score de chaque scénario titré."""
    return "  ".join(f"{s}={mesure['par_scenario'][s]['score']:.4f}" for s in scenarios)


def detail(mesure: dict, e, scenarios=SCENARIOS_TITRE) -> dict:
    """{scénario: (score, score moitié paire, score moitié impaire, rappel sur 300 candidats)}.

    Les deux moitiés servent à la règle d'adoption : même sens sur les deux.
    """
    from banc import comparer

    notes = mesure["notes"]
    pair = np.arange(len(e)) % 2 == 0
    sortie = {}
    for s in scenarios:
        c = e.scenario == s
        moities = [
            comparer.Notes(notes.ndcg[c & m], notes.recall[c & m]).score()["score"]
            for m in (pair, ~pair)
        ]
        rappel = mesure["plafonds"][s][300]["rappel"]
        sortie[s] = (mesure["par_scenario"][s]["score"], moities[0], moities[1], rappel)
    return sortie


def ligne(nom: str, d: dict) -> str:
    """Une ligne lisible du tableau des essais."""
    return nom.ljust(22) + " | ".join(
        f"{s[6:]:>9} {v[0]:.4f} ({v[1]:.4f}/{v[2]:.4f}) r300 {v[3]:.3f}" for s, v in d.items()
    )


def pli(decoupe: str | None) -> bool:
    """Vrai pour un pli du grand jeu d'entraînement (B2a, B2b...) : il a SA vue."""
    return bool(decoupe) and decoupe.startswith("B2")


def fusions_retenues(decoupe: str | None = None) -> list[dict]:
    """Les paires jugées sur une vue sans fuite, acceptées au seuil `familles.SEUIL_FUSION`.

    V, V2, B et le test partagent les décisions prises sur la vue de validation (aucun de leurs
    morceaux cachés n'y est). Un pli B2 est dans la partie A, donc dans cette vue : ses fusions
    sont rejugées sur SA vue (`fusions_<pli>.parquet`, 30 s la première fois).
    """
    nom = f"fusions_{decoupe}" if pli(decoupe) else "fusions_V"
    if pli(decoupe) and not (familles.dossier_titres() / f"{nom}.parquet").exists():
        vue = candidats.vue(decoupe)
        grille = familles.construire_grille(vue)
        jugees = familles.verifier_fusions(grille, vue, familles.proposer_fusions(grille))
        familles.ecrire_fusions(jugees, nom)
    return [
        dict(f, fusion=True)
        for f in familles.lire_fusions(nom, acceptees=False)
        if not np.isnan(f["rapport"]) and f["rapport"] >= familles.SEUIL_FUSION
    ]


def modele_retenu(decoupe: str) -> source.ModeleTitre:
    """Le modèle avec les réglages adoptés sur V (voir T-etiquettes.md)."""
    vue = candidats.vue(decoupe)
    modele = source.construire(vue, fusions_retenues(decoupe), **REGLAGES)
    if AVEC_MARCHE:
        source.ajouter_marche(modele, vue)
    return modele


def main(arguments: list[str]) -> None:
    """`mesurer V V2 B test` : écrit `titre.parquet` pour chaque découpe et la mesure."""
    for decoupe in arguments or ["V"]:
        debut = time.perf_counter()
        with ressources.reserver("lourd", memoire_go=2.5, travail=f"source titre ({decoupe})",
                                 session=SESSION, attendre_s=1800, marge_go=0.3):  # fmt: skip
            modele = modele_retenu(decoupe)
            reglages = REGLAGES | {"seuil_fusion": familles.SEUIL_FUSION, "marche": AVEC_MARCHE}
            table, modele, etages = produire(decoupe, modele=modele, parametres=reglages | {})
            duree = time.perf_counter() - debut
            servies = table["playlist_idx"].n_unique()
            print(f"{decoupe} : {len(table)} candidats, {servies} playlists, {duree:.0f} s, "
                  f"pic {journal.memoire_max_mo():.0f} Mo", flush=True)  # fmt: skip
            noms = {3: "famille", 2: "petite famille", 1: "voisines", 0: "populaires", -1: "-"}
            compte = dict(zip(*np.unique(etages, return_counts=True), strict=True))
            print("étages :", {noms[int(e)]: int(n) for e, n in compte.items()})
            if decoupe in ("V", "V2", "B"):
                mesure = mesurer_et_journaliser(
                    table, decoupe, "titre", reglages,
                    attendu="comme l'essai retenu sur V", duree_s=duree,
                )  # fmt: skip
                print(candidats.afficher(mesure, f"source titre seule sur {decoupe}"))
                print(ligne("moitiés", detail(mesure, candidats.entree(decoupe))), flush=True)
            del modele, table


if __name__ == "__main__":
    main(sys.argv[1:])
