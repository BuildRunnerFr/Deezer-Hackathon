"""Le titre nomme-t-il un artiste du catalogue ? Variable pour le reclassement.

Mesuré sur V (« titre seul », 1 404 playlists) : 21 % des titres sont égaux à un nom d'artiste,
mais c'est le plus souvent un hasard (« rock », « love » sont aussi des noms d'artistes) ; l'artiste
ne fait 30 % ou plus des morceaux cachés que pour 2,0 % des playlists. Les albums : 0 %. Trop peu
pour une source de candidats ; utile comme variable « le candidat est de l'artiste du titre ».

    uv run python -X utf8 -m banc.titres.entites V test B V2

Écrit `RACINE/cache/variables_titre_artiste_<decoupe>.parquet`, une ligne par playlist :
`playlist_idx`, `artiste_titre_egal` (entier d'artiste du socle si le titre nettoyé est égal à un
nom d'artiste, -1 sinon), `artiste_titre_contient` (idem si le titre contient le nom : au moins
deux mots, ou un mot de cinq lettres), `poids_artiste` (occurrences visibles de cet artiste).
Pour un candidat : `socle.morceaux["artiste"][track_idx] == artiste_titre_egal[playlist_idx]`.
"""

import sys

import numpy as np
import polars as pl

from banc import cache, candidats
from banc.titres import normaliser

MINIMUM = 20  # occurrences visibles au moins, pour qu'un nom d'artiste compte


def dictionnaire_artistes(socle, vue, minimum: int = MINIMUM):
    """({nom canonique: entier d'artiste}, occurrences visibles par artiste). À nom égal,
    l'artiste le plus présent dans la vue l'emporte."""
    colonnes = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["artiste"])
    artiste_de = colonnes["artiste"].to_numpy()
    noms = pl.read_parquet(socle.dossier / "artistes.parquet")["artist_name"].to_list()
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux)
    connus = artiste_de >= 0
    poids = np.bincount(artiste_de[connus], weights=frequence[connus], minlength=len(noms))
    sortie: dict[str, int] = {}
    for i in np.flatnonzero(poids >= minimum):
        if not noms[i]:
            continue
        canon = normaliser.canonique(noms[i])
        if len(canon) < 3:
            continue
        actuel = sortie.get(canon)
        if actuel is None or poids[i] > poids[actuel]:
            sortie[canon] = int(i)
    return sortie, poids


def artiste_du_titre(titre: str | None, artistes: dict[str, int]) -> tuple[int, int]:
    """(artiste si le titre est égal à son nom, artiste si le titre contient son nom) ; -1 sinon."""
    if not titre:
        return -1, -1
    canon = normaliser.canonique(titre)
    egal = artistes.get(canon, -1)
    mots = canon.split(" ")
    for taille in range(len(mots), 0, -1):
        for debut in range(len(mots) - taille + 1):
            cle = " ".join(mots[debut : debut + taille])
            if cle in artistes and (taille >= 2 or len(cle) >= 5):
                return egal, artistes[cle]
    return egal, egal  # un titre égal à un nom court (« jul ») le contient aussi


def variables(decoupe: str) -> pl.DataFrame:
    socle = cache.charger()
    e = candidats.entree(decoupe)
    artistes, poids = dictionnaire_artistes(socle, candidats.vue(decoupe))
    trouves = np.array([artiste_du_titre(t, artistes) for t in e.titres], dtype=np.int32)
    contient = trouves[:, 1]
    return pl.DataFrame(
        {
            "playlist_idx": np.arange(len(e), dtype=np.int32),
            "artiste_titre_egal": trouves[:, 0],
            "artiste_titre_contient": contient,
            "poids_artiste": np.where(contient >= 0, poids[np.maximum(contient, 0)], 0).astype(
                np.float32
            ),
        }
    )


def main(arguments: list[str]) -> None:
    for decoupe in arguments or ["V"]:
        table = variables(decoupe)
        chemin = cache.dossier_cache() / f"variables_titre_artiste_{decoupe}.parquet"
        table.write_parquet(chemin)
        egal = int((table["artiste_titre_egal"] >= 0).sum())
        contient = int((table["artiste_titre_contient"] >= 0).sum())
        print(f"{chemin} : {table.height} playlists, {egal} titres égaux à un nom d'artiste, "
              f"{contient} qui en contiennent un", flush=True)  # fmt: skip


if __name__ == "__main__":
    main(sys.argv[1:])
