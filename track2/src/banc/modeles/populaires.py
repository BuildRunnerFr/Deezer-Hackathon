"""Modèle de départ : les 50 titres les plus fréquents dans les playlists d'entraînement."""

from collections import Counter

from banc.donnees import Playlist
from banc.score import K


def compter(entrainement: list[Playlist]) -> Counter[str]:
    """Nombre de playlists contenant chaque titre."""
    compte: Counter[str] = Counter()
    for playlist in entrainement:
        compte.update(set(playlist.morceaux))
    return compte


def classer(compte: Counter[str]) -> list[str]:
    """Titres du plus au moins fréquent ; à égalité, l'ordre des identifiants."""
    return sorted(compte, key=lambda titre: (-compte[titre], titre))


def completer(choisis: list[str], classement: list[str], fournis: set[str]) -> list[str]:
    """Complète `choisis` avec les plus populaires (hors fournis et déjà choisis) jusqu'à 50."""
    resultat = list(choisis)
    deja = set(resultat) | fournis
    for titre in classement:
        if len(resultat) >= K:
            break
        if titre not in deja:
            resultat.append(titre)
    return resultat


def entrainer(entrainement: list[Playlist]):
    classement = classer(compter(entrainement))

    def recommander(visibles: list[Playlist]) -> dict[str, list[str]]:
        return {p.playlist_id: completer([], classement, set(p.morceaux)) for p in visibles}

    return recommander
