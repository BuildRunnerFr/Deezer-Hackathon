"""Fabrique un jeu de validation « visible / masqué » qui imite les six scénarios du test."""

from dataclasses import dataclass
from typing import NamedTuple

import numpy as np

from banc.donnees import Playlist


class Scenario(NamedTuple):
    nom: str
    poids: int  # nombre de playlists dans le test (7 000 au total)
    avec_titre: bool
    nb_visibles: int
    hasard: bool = False  # morceaux visibles tirés au hasard (ordre conservé) au lieu des premiers


SCENARIOS = (
    Scenario("titre_seul", 702, True, 0),
    Scenario("titre_1", 682, True, 1),
    Scenario("5_morceaux", 710, False, 5),
    Scenario("10_morceaux", 722, False, 10),
    Scenario("titre_10", 3500, True, 10),
    Scenario("titre_25_hasard", 684, True, 25, hasard=True),
)

# Règle de longueur : 25 visibles au maximum + 10 masqués au minimum, soit 35 titres distincts.
# Toute playlist retenue peut donc tomber dans n'importe quel scénario avec au moins 10 masqués.
LONGUEUR_MIN = 35


@dataclass
class Validation:
    visibles: list[Playlist]
    masques: dict[str, list[str]]
    scenarios: dict[str, str]  # playlist_id -> nom du scénario
    entrainement: list[Playlist]  # les playlists de validation en sont retirées


def repartir(total: int) -> list[int]:
    """Répartit `total` playlists entre les scénarios au prorata du test (plus fort reste)."""
    poids_total = sum(s.poids for s in SCENARIOS)
    exact = [total * s.poids / poids_total for s in SCENARIOS]
    nombres = [int(e) for e in exact]
    restes = sorted(range(len(exact)), key=lambda i: exact[i] - nombres[i], reverse=True)
    for i in restes[: total - sum(nombres)]:
        nombres[i] += 1
    return nombres


def _decouper(playlist: Playlist, scenario: Scenario, rng: np.random.Generator):
    morceaux = playlist.morceaux
    if scenario.hasard:
        choisis = np.sort(rng.choice(len(morceaux), scenario.nb_visibles, replace=False))
        visibles = [morceaux[i] for i in choisis]
    else:
        visibles = morceaux[: scenario.nb_visibles]
    fournis = set(visibles)
    masques = [m for m in morceaux if m not in fournis]
    titre = playlist.titre if scenario.avec_titre else None
    return Playlist(playlist.playlist_id, titre, visibles), masques


def creer_validation(
    playlists: list[Playlist],
    n_validation: int,
    graine: int = 42,
    longueur_min: int = LONGUEUR_MIN,
) -> Validation:
    rng = np.random.default_rng(graine)
    # Doublons retirés (ordre conservé) : un titre n'est jamais à la fois visible et masqué.
    uniques = [Playlist(p.playlist_id, p.titre, list(dict.fromkeys(p.morceaux))) for p in playlists]
    eligibles = [i for i, p in enumerate(uniques) if len(p.morceaux) >= longueur_min]
    if len(eligibles) < n_validation:
        raise ValueError(
            f"{len(eligibles)} playlists d'au moins {longueur_min} titres, "
            f"{n_validation} demandées pour la validation."
        )
    choisis = rng.permutation(eligibles)[:n_validation]
    noms = [s for s, n in zip(SCENARIOS, repartir(n_validation), strict=True) for _ in range(n)]
    noms = [noms[i] for i in rng.permutation(len(noms))]

    visibles, masques, scenarios = [], {}, {}
    for i, scenario in zip(choisis, noms, strict=True):
        visible, masque = _decouper(uniques[i], scenario, rng)
        visibles.append(visible)
        masques[visible.playlist_id] = masque
        scenarios[visible.playlist_id] = scenario.nom
    entrainement = [p for p in playlists if p.playlist_id not in masques]
    return Validation(visibles, masques, scenarios, entrainement)
