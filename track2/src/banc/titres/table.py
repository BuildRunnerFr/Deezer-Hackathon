"""La table des étiquettes : une ligne par étiquette canonique, écrite dans
`RACINE/cache/etiquettes.parquet` (`banc.cache.dossier_cache()`).

    uv run python -X utf8 -m banc.titres.table

Colonnes : `etiquette`, `famille` (étiquette représentante après fusions), `nb_playlists`,
`nb_playlists_famille`, `longueur_mediane`, `morceaux_distincts`, `entropie_morceaux`,
`entropie_relative`, `part_top50`, `retrouve_famille`, `retrouve_populaires`, `forme`
(serree, eparpillee, sans_signal, petite), `ecriture`, `marche` (fr, br, es, de, en),
`part_marche` (part des playlists de l'étiquette dans son marché dominant), une colonne
`part_<marché>` par marché, et, si le socle a les métadonnées, `part_top5_artistes`,
`artistes_effectifs`.
"""

import time

import numpy as np
import polars as pl

from banc import cache, journal, ressources
from banc.titres import familles, marche, source


def construire_table(vue, grille: familles.Grille, artiste_de=None, tours: int = 2):
    """Forme et marché de chaque étiquette de la grille (voir le module)."""
    table = familles.forme_des_etiquettes(vue, grille, artiste_de)
    _, parts = marche.propager(vue, marche.marche_des_graines(grille), tours)
    valides = (grille.codes >= 0) & (np.diff(vue.indptr) > 0)
    choix = parts.argmax(axis=1)
    k, n = len(marche.MARCHES), len(grille.noms)
    compte = np.bincount(grille.codes[valides] * k + choix[valides], minlength=n * k)
    compte = compte.reshape(n, k).astype(np.float64)
    part = compte / np.maximum(compte.sum(axis=1, keepdims=True), 1)
    colonnes = {
        "marche": [marche.MARCHES[i] for i in part.argmax(axis=1)],
        "part_marche": np.round(part.max(axis=1), 3),
    }
    colonnes |= {f"part_{nom}": np.round(part[:, i], 3) for i, nom in enumerate(marche.MARCHES)}
    return table.with_columns(**{nom: pl.Series(v) for nom, v in colonnes.items()})


def chemin_table(decoupe: str | None = None):
    """`RACINE/cache/etiquettes.parquet` (tout l'entraînement : V, B, V2, test), ou
    `etiquettes_<pli>.parquet` pour un pli B2, calculée sur SA vue (sinon fuite : la table
    entière compte les morceaux cachés du pli)."""
    if decoupe and decoupe.startswith("B2"):
        return cache.dossier_cache() / f"etiquettes_{decoupe}.parquet"
    return cache.dossier_cache() / "etiquettes.parquet"


def main(decoupe: str | None = None) -> None:
    debut = time.perf_counter()
    with ressources.reserver("lourd", memoire_go=2.5, travail="table des étiquettes",
                             session="titres", attendre_s=900, marge_go=0.3):  # fmt: skip
        socle = cache.charger()
        if decoupe and decoupe.startswith("B2"):
            from banc import candidats
            from banc.titres import mesurer

            vue = candidats.vue(decoupe)
            nom_fusions = f"fusions_{decoupe}"
            mesurer.fusions_retenues(decoupe)  # écrit les fusions du pli s'il le faut
        else:
            vue = familles.vue_complete(socle)
            nom_fusions = "fusions_V"
        grille = familles.construire_grille(vue)
        fusions = source.traduire_fusions(grille, familles.lire_fusions(nom_fusions))
        grille = familles.appliquer_fusions(grille, fusions)
        artiste_de = socle.morceaux["artiste"].to_numpy()
        table = construire_table(vue, grille, artiste_de if (artiste_de >= 0).any() else None)
        table.write_parquet(chemin_table(decoupe))
    duree, pic = time.perf_counter() - debut, journal.memoire_max_mo()
    print(f"{chemin_table(decoupe)} : {table.height} étiquettes, {table.width} colonnes")
    print(f"{duree:.0f} s, pic {pic:.0f} Mo")
    print(table.group_by("forme").agg(pl.len(), pl.col("nb_playlists").sum()).sort("forme"))
    print(table.group_by("marche").agg(pl.len(), pl.col("nb_playlists").sum()).sort("marche"))


if __name__ == "__main__":
    import sys

    main(sys.argv[1] if len(sys.argv) > 1 else None)
