"""Journal d'expériences commun : une ligne JSON par expérience, ajoutée à
`RACINE/journal/experiences.jsonl` (`banc.cache.RACINE`). Toutes les sessions y écrivent.

    from banc import journal
    journal.journaliser(session="socle", modele="populaires", parametres={"k": 50},
                        decoupe="V", score=total, par_scenario=detail,
                        duree_s=3.2, memoire_max_mo=850)
    journal.lire()        # liste de dictionnaires, dans l'ordre d'écriture
    journal.meilleurs()   # la meilleure ligne par modèle sur une découpe donnée
"""

import dataclasses
import json
import os
import time
from datetime import datetime
from pathlib import Path


def chemin_journal() -> Path:
    from banc.cache import dossier_derive

    return dossier_derive("journal") / "experiences.jsonl"


def _en_dict(score) -> dict:
    """Accepte un `banc.score.Score`, un dictionnaire ou None ; arrondit à 5 décimales."""
    if score is None:
        return {}
    brut = dataclasses.asdict(score) if dataclasses.is_dataclass(score) else dict(score)
    return {cle: round(float(valeur), 5) for cle, valeur in brut.items()}


def journaliser(
    *,
    session: str,
    modele: str,
    parametres: dict,
    decoupe: str,
    score,
    par_scenario: dict | None = None,
    duree_s: float | None = None,
    memoire_max_mo: float | None = None,
    note: str = "",
    chemin: Path | None = None,
) -> dict:
    """Ajoute une ligne au journal et la renvoie.

    `score` : un `Score` (ou un dictionnaire) avec `score`, `ndcg`, `recall` ;
    `par_scenario` : {nom du scénario: Score} ; `decoupe` : « V », « V2 », « B »...
    """
    global_ = _en_dict(score)
    ligne = {
        "heure": datetime.now().isoformat(timespec="seconds"),
        "session": session,
        "modele": modele,
        "parametres": parametres,
        "decoupe": decoupe,
        "score": global_.get("score"),
        "ndcg": global_.get("ndcg"),
        "recall": global_.get("recall"),
        "par_scenario": {nom: _en_dict(s) for nom, s in (par_scenario or {}).items()},
        "duree_s": None if duree_s is None else round(float(duree_s), 2),
        "memoire_max_mo": None if memoire_max_mo is None else round(float(memoire_max_mo)),
        "note": note,
    }
    chemin = Path(chemin) if chemin else chemin_journal()
    chemin.parent.mkdir(parents=True, exist_ok=True)
    texte = json.dumps(ligne, ensure_ascii=False) + "\n"
    with _verrou(chemin), open(chemin, "a", encoding="utf-8") as fichier:
        fichier.write(texte)
    return ligne


def lire(chemin: Path | None = None) -> list[dict]:
    """Toutes les lignes du journal ; une ligne abîmée est ignorée, pas fatale."""
    chemin = Path(chemin) if chemin else chemin_journal()
    if not chemin.exists():
        return []
    lignes = []
    for brut in chemin.read_text(encoding="utf-8").splitlines():
        try:
            lignes.append(json.loads(brut))
        except json.JSONDecodeError:
            continue
    return lignes


def meilleurs(decoupe: str = "V", chemin: Path | None = None) -> list[dict]:
    """La meilleure ligne de chaque modèle sur une découpe, du meilleur score au moins bon."""
    par_modele: dict[str, dict] = {}
    for ligne in lire(chemin):
        if ligne.get("decoupe") != decoupe or ligne.get("score") is None:
            continue
        actuel = par_modele.get(ligne["modele"])
        if actuel is None or ligne["score"] > actuel["score"]:
            par_modele[ligne["modele"]] = ligne
    return sorted(par_modele.values(), key=lambda ligne: -ligne["score"])


class _verrou:
    """Verrou d'écriture très court : un fichier `.verrou` créé en exclusivité.

    Deux sessions qui journalisent en même temps écrivent l'une après l'autre.
    Un verrou de plus de 10 secondes est considéré comme abandonné.
    """

    def __init__(self, chemin: Path):
        self.chemin = chemin.with_suffix(chemin.suffix + ".verrou")

    def __enter__(self):
        debut = time.monotonic()
        while True:
            try:
                os.close(os.open(self.chemin, os.O_CREAT | os.O_EXCL | os.O_WRONLY))
                return self
            except FileExistsError:
                if time.monotonic() - debut > 10:
                    self.chemin.unlink(missing_ok=True)
                    debut = time.monotonic()
                time.sleep(0.02)

    def __exit__(self, *_):
        self.chemin.unlink(missing_ok=True)


class Chrono:
    """Mesure la durée et le pic de mémoire vive du processus (Windows : `peak_wset`).

    with journal.Chrono() as c:
        ...
    c.duree_s, c.memoire_max_mo
    """

    def __enter__(self):
        self._debut = time.perf_counter()
        self.duree_s = 0.0
        self.memoire_max_mo = 0.0
        return self

    def __exit__(self, *_):
        self.duree_s = time.perf_counter() - self._debut
        self.memoire_max_mo = memoire_max_mo()


def memoire_max_mo() -> float:
    """Pic de mémoire vive du processus courant depuis son lancement, en Mo."""
    import psutil

    info = psutil.Process().memory_info()
    return getattr(info, "peak_wset", info.rss) / 2**20
