"""Lot « mac-mini » (ticket 29) : reclasseurs appris sur les plis B2, sur le Mac mini d'Ethan.

Les tables d'apprentissage viennent du Mac d'Ethan (lots Parquet de `banc.arbitre.table`).
Ce module ne fait que les découper : une table par scénario, écrite à côté de l'originale.
"""

from pathlib import Path

import numpy as np
import polars as pl


def filtrer_lot(lot: pl.DataFrame, scenario: int, parite: int | None = None) -> pl.DataFrame:
    """Lignes du lot dont la playlist est du scénario `scenario` (code de la colonne `scenario`
    de la table, rang du scénario dans `banc.masquage.SCENARIOS`), dans le même ordre : les
    lignes d'une playlist restent contiguës et triées, ce que le reclasseur exige.
    `parite` : 0 pour ne garder que les playlists de numéro pair, 1 pour les impaires."""
    garde = lot["scenario"].to_numpy() == scenario
    if parite is not None:
        garde &= lot["playlist_idx"].to_numpy() % 2 == parite
    return lot.filter(pl.Series(garde))


def ecrire_table_filtree(
    lots: list[Path], sortie: Path, scenario: int, parite: int | None = None
) -> dict:
    """Recopie les `lots` dans `sortie` en ne gardant que les playlists du scénario (voir
    `filtrer_lot`). Un lot qui n'en contient aucune n'est pas écrit. Renvoie le nombre de lots,
    de lignes et de playlists."""
    sortie.mkdir(parents=True, exist_ok=True)
    for ancien in sortie.glob("lot-*.parquet"):
        ancien.unlink()
    n_lots = lignes = playlists = 0
    for chemin in lots:
        lot = filtrer_lot(pl.read_parquet(chemin), scenario, parite)
        if not len(lot):
            continue
        lot.write_parquet(sortie / Path(chemin).name, compression="zstd")
        n_lots += 1
        lignes += len(lot)
        playlists += lot["playlist_idx"].n_unique()
    return {"lots": n_lots, "lignes": lignes, "playlists": playlists}


def moities(notes, choix: np.ndarray) -> dict:
    """Score officiel sur les playlists `choix` (masque booléen) : entier, numéros pairs,
    numéros impairs. `notes` : `banc.comparer.Notes` de toute la découpe."""
    from banc.comparer import Notes

    numeros = np.arange(len(choix))
    resultat = {}
    for nom, masque in (
        ("entier", choix),
        ("pair", choix & (numeros % 2 == 0)),
        ("impair", choix & (numeros % 2 == 1)),
    ):
        resultat[nom] = Notes(notes.ndcg[masque], notes.recall[masque]).score()
    return resultat
