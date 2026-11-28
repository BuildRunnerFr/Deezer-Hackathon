"""Chaîne de la session « Candidats » : essais journalisés, candidats au format commun, dépôts.

    uv run python -m banc.modeles.lancer grille-voisins        # essais sur V, journalisés
    uv run python -m banc.modeles.lancer grille-cooc
    uv run python -m banc.modeles.lancer ordre                 # l'ordre compte-t-il ?
    uv run python -m banc.modeles.lancer produire V V2 B test  # candidats au format commun
    uv run python -m banc.modeles.lancer deposer               # CSV du test (rien n'est envoyé)

Chaque essai écrit d'abord au journal ce qu'on attend, puis le résultat mesuré. Les mesures
complètes (plafonds par scénario) vont dans `RACINE/candidats/mesures.jsonl`.
"""

import contextlib
import dataclasses
import json
import sys
import time
from pathlib import Path

import numpy as np

from banc import candidats, journal, ressources
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.cooccurrence import Reglages as ReglagesCooc
from banc.modeles.voisins_playlists import Reglages as ReglagesVoisins
from banc.modeles.voisins_playlists import Voisinage

SESSION = "candidats"
SCENARIOS = ("titre_seul", "titre_1", "5_morceaux", "10_morceaux", "titre_10", "titre_25_hasard")
GAIN_MIN = 0.002  # règle d'adoption : +0,002, même sens sur les deux moitiés, titre_10 intact


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


# --------------------------------------------------------------------------------------
# Essais journalisés
# --------------------------------------------------------------------------------------


def resume(mesure: dict) -> dict:
    """Une mesure sans ses tableaux (pour l'écrire en JSON)."""
    return {cle: mesure[cle] for cle in ("score", "par_scenario", "moities", "plafonds")}


def noter_mesure(nom: str, parametres: dict, decoupe: str, mesure: dict, duree_s: float) -> None:
    ligne = {
        "heure": time.strftime("%Y-%m-%d %H:%M:%S"),
        "nom": nom,
        "parametres": parametres,
        "decoupe": decoupe,
        "duree_s": round(duree_s, 1),
    } | resume(mesure)
    chemin = candidats.racine() / "candidats" / "mesures.jsonl"
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with chemin.open("a", encoding="utf-8") as sortie:
        sortie.write(json.dumps(ligne, ensure_ascii=False) + "\n")


def essayer(nom, parametres, attendu, fabrique, e, repli, decoupe="V"):
    """Un essai : journalise l'attente, calcule, mesure, journalise le résultat.

    `fabrique()` rend les triplets (playlist_idx, track_idx, score). Renvoie (table, mesure).
    """
    journal.journaliser(
        session=SESSION,
        modele=nom,
        parametres=parametres,
        decoupe=decoupe,
        score=None,
        note="ATTENDU : " + attendu,
    )
    with journal.Chrono() as chrono:
        table = candidats.normaliser(*fabrique(), e.visibles)
    mesure = candidats.mesurer(table, e, repli)
    a, b = mesure["moities"]
    p = mesure["plafonds"]["global"]
    journal.journaliser(
        session=SESSION,
        modele=nom,
        parametres=parametres,
        decoupe=decoupe,
        score=mesure["score"],
        par_scenario=mesure["par_scenario"],
        duree_s=chrono.duree_s,
        memoire_max_mo=chrono.memoire_max_mo,
        note=f"moitiés {a:.4f}/{b:.4f} ; rappel@50/100/300 {p[50]['rappel']:.4f}/"
        f"{p[100]['rappel']:.4f}/{p[300]['rappel']:.4f} ; attendu : {attendu}",
    )
    noter_mesure(nom, parametres, decoupe, mesure, chrono.duree_s)
    detail = " ".join(f"{mesure['par_scenario'][s]['score']:.4f}" for s in SCENARIOS)
    dire(
        f"{nom:<28} {mesure['score']['score']:.4f} | {detail} | r@300 {p[300]['rappel']:.4f}"
        f" | {chrono.duree_s:5.0f} s | {parametres}"
    )
    return table, mesure


def adopte(nouveau: dict, reference: dict) -> tuple[bool, str]:
    """Règle d'adoption : +0,002 de score, même sens sur les deux moitiés, pas de perte sur
    « titre + 10 ». Renvoie (verdict, explication)."""
    gain = nouveau["score"]["score"] - reference["score"]["score"]
    moities = [n - r for n, r in zip(nouveau["moities"], reference["moities"], strict=True)]
    t10 = (
        nouveau["par_scenario"]["titre_10"]["score"]
        - reference["par_scenario"]["titre_10"]["score"]
    )
    ok = gain >= GAIN_MIN and min(moities) > 0 and t10 >= 0
    texte = (
        f"gain {gain:+.4f}, moitiés {moities[0]:+.4f}/{moities[1]:+.4f}, titre_10 {t10:+.4f}"
        f" -> {'ADOPTÉ' if ok else 'refusé'}"
    )
    return ok, texte


# --------------------------------------------------------------------------------------
# Sous-ensembles et réglages par scénario
# --------------------------------------------------------------------------------------


def sous_entree(e: candidats.Entree, choix: np.ndarray) -> candidats.Entree:
    """Les playlists `choix` (indices) d'une entrée, renumérotées de 0 à len(choix) − 1."""

    def couper(indptr, indices):
        if indptr is None:
            return None, None
        tailles = np.diff(indptr)[choix]
        debuts = np.asarray(indptr)[choix]
        positions = np.repeat(debuts - np.concatenate([[0], np.cumsum(tailles)[:-1]]), tailles)
        positions = positions + np.arange(tailles.sum())
        nouveau = np.concatenate([[0], np.cumsum(tailles)]).astype(np.int64)
        return nouveau, np.asarray(indices)[positions]

    return candidats.Entree(
        e.nom,
        e.playlist_id[choix],
        e.scenario[choix],
        e.titres[choix],
        e.lignes[choix],
        *couper(e.visibles_indptr, e.visibles_indices),
        *couper(e.masques_indptr, e.masques_indices),
    )


def par_scenario(e: candidats.Entree, reglages: dict, calculer):
    """Applique `calculer(sous-entrée, réglage)` aux playlists de chaque réglage distinct.

    `reglages` : {nom de scénario: réglage} avec la clé « defaut » pour les autres scénarios.
    Renvoie les triplets renumérotés dans l'entrée complète.
    """
    choisi = np.array([reglages.get(s, reglages["defaut"]) for s in e.scenario], dtype=object)
    morceaux = []
    for reglage in dict.fromkeys(choisi.tolist()):
        choix = np.flatnonzero(np.array([c == reglage for c in choisi]))
        p, t, s = calculer(sous_entree(e, choix), reglage)
        morceaux.append((choix[p], t, s))
    return tuple(np.concatenate([m[i] for m in morceaux]) for i in range(3))


def voisins(modele: Voisinage, e: candidats.Entree, r: ReglagesVoisins, n: int = 300):
    return modele.candidats(
        *e.visibles, r, lignes=e.lignes, titres=e.titres, ordonnee=e.ordonnee, n_candidats=n
    )


def cooc(modele: Cooccurrence, e: candidats.Entree, r: ReglagesCooc, noyau=None, n: int = 300):
    return modele.candidats(*e.visibles, r, ordonnee=e.ordonnee, n_candidats=n, noyau=noyau)


def cooc_par_tranches(modele, e, r: ReglagesCooc, tranche: int = 15_000, n: int = 300):
    """Cooccurrence par tranches de playlists : le noyau de chaque tranche reste petit."""
    morceaux = []
    for debut in range(0, len(e), tranche):
        choix = np.arange(debut, min(len(e), debut + tranche))
        p, t, s = cooc(modele, sous_entree(e, choix), r, n=n)
        morceaux.append((choix[p], t, s))
        dire(f"cooccurrence : {choix[-1] + 1}/{len(e)} playlists")
    return tuple(np.concatenate([m[i] for m in morceaux]) for i in range(3))


def varier(base, **changements):
    return dataclasses.replace(base, **changements)


# --------------------------------------------------------------------------------------
# Fichiers de dépôt (rien n'est envoyé : la session principale choisit et dépose)
# --------------------------------------------------------------------------------------


def dossier_soumissions() -> Path:
    racine = candidats.racine()
    # Jamais dans le cache des données : à côté (`data/soumissions`) ou dans `deezer-cache`.
    return (racine.parent if racine.name == "_cache" else racine) / "soumissions"


def ecrire_depot(source: str, tables: dict, repli, heure: str | None = None) -> list[Path]:
    """Écrit `<hhmm>-<source>.csv` (7 000 playlists) et `<hhmm>-<source>-avec-controles.csv`
    (7 128), contrôlés par `banc.soumission.valider`. `tables` : {"test": table, "controles":
    table} au format commun."""
    from banc import cache, soumission
    from banc.donnees import Playlist

    socle = cache.charger()
    heure = heure or time.strftime("%H%M")
    dossier = dossier_soumissions()
    predictions, playlists = {}, {}
    for nom, table in tables.items():
        e = candidats.entree(nom)
        pred = candidats.predictions(table, len(e), repli, e.visibles)
        if (pred < 0).any():
            raise ValueError(f"{source}/{nom} : des listes ont moins de 50 morceaux.")
        ids = np.array(socle.ids_de(pred.ravel()), dtype=object).reshape(pred.shape)
        visibles = socle.ids_de(e.visibles_indices)
        bornes = np.asarray(e.visibles_indptr)
        playlists[nom] = [
            Playlist(str(pid), None, visibles[bornes[i] : bornes[i + 1]])
            for i, pid in enumerate(e.playlist_id)
        ]
        predictions[nom] = {str(pid): ids[i].tolist() for i, pid in enumerate(e.playlist_id)}
    sorties = [dossier / f"{heure}-{source}.csv"]
    soumission.ecrire(predictions["test"], playlists["test"], sorties[0])
    if "controles" in tables:
        sorties.append(dossier / f"{heure}-{source}-avec-controles.csv")
        soumission.ecrire(
            predictions["test"] | predictions["controles"],
            playlists["test"] + playlists["controles"],
            sorties[1],
        )
    return sorties


_verrou_tenu = False


@contextlib.contextmanager
def reserver(travail: str, memoire_go: float = 2.5):
    """Verrou « lourd » de `banc.ressources`, attendu jusqu'à 30 min. Réentrant : une étape
    appelée par une série qui tient déjà le verrou ne le reprend pas."""
    global _verrou_tenu
    if _verrou_tenu:
        yield
        return
    with ressources.reserver("lourd", memoire_go, travail, SESSION, attendre_s=1800, marge_go=1.0):
        _verrou_tenu = True
        try:
            yield
        finally:
            _verrou_tenu = False


if __name__ == "__main__":
    from banc.modeles import etapes  # noqa: I001

    sys.exit(etapes.main(sys.argv[1:]))
