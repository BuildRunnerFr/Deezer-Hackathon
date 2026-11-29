"""Petits outils communs de la session Arbitre : dossier de travail, journal, verrou."""

import contextlib
import json
import time
from pathlib import Path

from banc import cache, journal, ressources
from banc.arbitre import SESSION


def dossier() -> Path:
    """`RACINE/arbitre/` : tables d'apprentissage, modèles, prédictions (hors git)."""
    d = cache.dossier_derive("arbitre")
    d.mkdir(parents=True, exist_ok=True)
    return d


def attendu(modele: str, texte: str, decoupe: str = "V") -> None:
    """Écrit au journal, AVANT l'essai, le résultat attendu."""
    journal.journaliser(
        session=SESSION,
        modele=modele,
        parametres={},
        decoupe=decoupe,
        score=None,
        note=f"ATTENDU : {texte}",
    )


def resultat(modele: str, parametres: dict, decoupe: str, notes, scenarios, chrono=None, note=""):
    """Écrit au journal le résultat d'un essai noté."""
    return journal.journaliser(
        session=SESSION,
        modele=modele,
        parametres=parametres,
        decoupe=decoupe,
        score=notes.score(),
        par_scenario=notes.par_scenario(scenarios),
        duree_s=getattr(chrono, "duree_s", None),
        memoire_max_mo=journal.memoire_max_mo(),
        note=note,
    )


@contextlib.contextmanager
def reserver(travail: str, memoire_go: float = 1.5, marge_go: float = 0.5, attendre_s=1800):
    """Verrou « lourd » de `banc.ressources` (un seul travail lourd à la fois de notre côté)."""
    with ressources.reserver(
        "lourd", memoire_go, travail, SESSION, attendre_s=attendre_s, marge_go=marge_go
    ):
        yield


def ecrire_json(chemin: Path, contenu: dict) -> None:
    Path(chemin).write_text(json.dumps(contenu, indent=1, ensure_ascii=False), encoding="utf-8")


def heure() -> str:
    return time.strftime("%H:%M")
