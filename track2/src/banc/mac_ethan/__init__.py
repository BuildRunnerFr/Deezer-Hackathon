"""Lot « mac-ethan » (ticket 21) : vecteurs Deezer propagés, source `vecteurs_propages`,
modèle à deux tours. Tout lit le socle (`banc.cache`) et écrit au format commun."""


def pic_memoire_mo() -> float:
    """Pic de mémoire résidente du processus depuis son lancement, en Mo (macOS : octets ;
    `journal.Chrono` ne donne sous macOS que la mémoire courante). Compte aussi les pages
    lues des fichiers mappés du socle."""
    import resource
    import sys

    pic = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss
    return pic / 2**20 if sys.platform == "darwin" else pic / 2**10
