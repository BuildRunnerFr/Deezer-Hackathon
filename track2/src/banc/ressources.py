"""Partage de la machine entre sessions : au plus UN travail GPU et DEUX travaux lourds en
mémoire à la fois. Un verrou = un fichier JSON dans `RACINE/verrous/` (`banc.cache.RACINE`).

    from banc import ressources
    with ressources.reserver("lourd", memoire_go=6, travail="ALS 128 facteurs", session="mf"):
        ...                                   # le verrou est rendu à la sortie, même en erreur
    with ressources.reserver("gpu", memoire_go=4, travail="...", session="...", attendre_s=600):
        ...                                   # attend jusqu'à 10 min qu'une place se libère
    ressources.etat()                         # les verrous vivants (liste de dictionnaires)

Refus (`RessourceRefusee`) si toutes les places sont prises, ou si la mémoire vive libre
mesurée par `psutil`, diminuée de ce que les autres travaux ont réservé sans l'avoir encore
consommé, ne couvre pas `memoire_go` + la marge. Un verrou dont le processus est mort
(PID disparu ou réutilisé) est supprimé automatiquement.
"""

import json
import os
import time
from contextlib import contextmanager
from datetime import datetime
from pathlib import Path

import psutil

PLACES = {"gpu": 1, "lourd": 2}
MARGE_GO = 1.5  # mémoire laissée au système et aux sessions Claude


class RessourceRefusee(RuntimeError):
    """Pas de place ou pas assez de mémoire : le travail ne doit pas démarrer."""


def dossier_verrous() -> Path:
    from banc.cache import dossier_derive

    return dossier_derive("verrous")


def _vivant(verrou: dict) -> bool:
    """Le processus existe encore et c'est bien le même (même heure de création)."""
    try:
        processus = psutil.Process(verrou["pid"])
        return abs(processus.create_time() - verrou["pid_cree"]) < 2
    except (psutil.NoSuchProcess, psutil.AccessDenied, KeyError):
        return False


def etat(dossier: Path | None = None) -> list[dict]:
    """Les verrous vivants ; les verrous morts ou illisibles sont supprimés au passage."""
    dossier = Path(dossier) if dossier else dossier_verrous()
    vivants = []
    for fichier in sorted(dossier.glob("*.json")):
        try:
            verrou = json.loads(fichier.read_text(encoding="utf-8"))
        except (json.JSONDecodeError, OSError):
            # Fichier en cours d'écriture par un autre processus : on le laisse 5 secondes.
            if time.time() - fichier.stat().st_mtime > 5:
                fichier.unlink(missing_ok=True)
            continue
        if _vivant(verrou):
            vivants.append(verrou | {"fichier": fichier.name})
        else:
            fichier.unlink(missing_ok=True)
    return vivants


def memoire_disponible_go(dossier: Path | None = None) -> float:
    """Mémoire libre mesurée, moins ce que les travaux en cours ont réservé et pas encore pris."""
    libre = psutil.virtual_memory().available / 2**30
    for verrou in etat(dossier):
        if verrou["pid"] == os.getpid():
            continue
        try:
            pris = psutil.Process(verrou["pid"]).memory_info().rss / 2**30
        except (psutil.NoSuchProcess, psutil.AccessDenied):
            pris = 0.0
        libre -= max(0.0, verrou["memoire_go"] - pris)
    return libre


def prendre(
    genre: str,
    memoire_go: float,
    travail: str,
    session: str,
    dossier: Path | None = None,
    marge_go: float = MARGE_GO,
) -> Path:
    """Prend une place et renvoie le fichier du verrou, ou lève `RessourceRefusee`."""
    if genre not in PLACES:
        raise ValueError(f"Genre inconnu : {genre!r} (attendu : {sorted(PLACES)})")
    dossier = Path(dossier) if dossier else dossier_verrous()
    dossier.mkdir(parents=True, exist_ok=True)
    disponible = memoire_disponible_go(dossier)  # nettoie aussi les verrous morts
    if disponible < memoire_go + marge_go:
        raise RessourceRefusee(
            f"Mémoire insuffisante pour « {travail} » : {disponible:.1f} Go disponibles, "
            f"{memoire_go:.1f} Go demandés + {marge_go:.1f} Go de marge."
        )
    contenu = {
        "genre": genre,
        "pid": os.getpid(),
        "pid_cree": psutil.Process().create_time(),
        "session": session,
        "travail": travail,
        "memoire_go": float(memoire_go),
        "debut": datetime.now().isoformat(timespec="seconds"),
    }
    for place in range(PLACES[genre]):
        fichier = dossier / f"{genre}-{place}.json"
        try:
            descripteur = os.open(fichier, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
        except FileExistsError:
            continue
        with os.fdopen(descripteur, "w", encoding="utf-8") as sortie:
            json.dump(contenu, sortie, ensure_ascii=False)
        return fichier
    occupants = [f"{v['session']} : {v['travail']}" for v in etat(dossier) if v["genre"] == genre]
    raise RessourceRefusee(
        f"Les {PLACES[genre]} place(s) « {genre} » sont prises ({' ; '.join(occupants)})."
    )


def rendre(fichier: Path) -> None:
    Path(fichier).unlink(missing_ok=True)


@contextmanager
def reserver(
    genre: str,
    memoire_go: float,
    travail: str,
    session: str,
    attendre_s: float = 0,
    dossier: Path | None = None,
    marge_go: float = MARGE_GO,
):
    """Réserve une place le temps du bloc `with`. `attendre_s` > 0 : réessaie toutes les 5 s."""
    limite = time.monotonic() + attendre_s
    while True:
        try:
            fichier = prendre(genre, memoire_go, travail, session, dossier, marge_go)
            break
        except RessourceRefusee:
            if time.monotonic() >= limite:
                raise
            time.sleep(min(5, max(0.05, limite - time.monotonic())))
    try:
        yield fichier
    finally:
        rendre(fichier)
