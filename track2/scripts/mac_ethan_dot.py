"""ORDRES 47 et 48 du ticket 21 : `dot_deuxtours_b2` sur des couples fournis (sans transférer les
vecteurs). Entrée : `pc-<decoupe>-union_couples.parquet` (playlist_idx, track_idx), téléchargé de
la publication `echanges` dans `RACINE/telechargements/`. Sortie :
`RACINE/depot/<decoupe>/mac_ethan-<decoupe>-dot_deuxtours_b2.parquet` (playlist_idx, track_idx,
dot_deuxtours_b2, dot_deuxtours_b2_rang), même ordre de lignes que l'entrée.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_dot.py V2 test V B
"""

import sys
import time

import numpy as np
import polars as pl

from banc import cache


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def main(decoupes: list[str]) -> None:
    racine = cache.dossier_derive("mac_ethan").parent
    vecteurs = cache.dossier_derive("mac_ethan") / "export_vecteurs"
    morceaux = np.load(vecteurs / "mac_ethan-vecteurs_morceaux.npy", mmap_mode="r")
    for d in decoupes:
        couples = pl.read_parquet(racine / "telechargements" / f"pc-{d}-union_couples.parquet")
        p = couples["playlist_idx"].to_numpy().astype(np.int64)
        t = couples["track_idx"].to_numpy().astype(np.int64)
        u = np.load(vecteurs / f"mac_ethan-vecteurs_playlists_{d}.npy").astype(np.float32)
        dot = np.empty(len(p), dtype=np.float32)
        for a in range(0, len(p), 2_000_000):
            vt = np.asarray(morceaux[t[a : a + 2_000_000]], dtype=np.float32)
            dot[a : a + 2_000_000] = (u[p[a : a + 2_000_000]] * vt).sum(axis=1)
        # Morceau hors vocabulaire (ni vecteur ni résidu : ligne nulle) : valeur vide, pas 0.
        couvert = np.zeros(len(morceaux), dtype=bool)
        uniques = np.unique(t)
        couvert[uniques] = np.abs(np.asarray(morceaux[uniques], np.float32)).sum(axis=1) > 0
        sortie = pl.DataFrame(
            {
                "playlist_idx": p.astype(np.int32),
                "track_idx": t.astype(np.int32),
                "dot_deuxtours_b2": pl.Series(dot).set(pl.Series(~couvert[t]), None),
            }
        ).with_columns(
            pl.col("dot_deuxtours_b2")
            .rank("ordinal", descending=True)
            .over("playlist_idx")
            .cast(pl.Int32)
            .alias("dot_deuxtours_b2_rang")
        )
        dossier = racine / "depot" / d
        dossier.mkdir(parents=True, exist_ok=True)
        chemin = dossier / f"mac_ethan-{d}-dot_deuxtours_b2.parquet"
        sortie.write_parquet(chemin, compression="zstd")
        nuls = int((~couvert[t]).sum())
        dire(f"{d} : {len(sortie)} couples, {sortie['playlist_idx'].n_unique()} playlists, "
             f"NaN {int(np.isnan(dot).sum())}, couples hors vocabulaire (vides) {nuls} -> {chemin}")  # fmt: skip


if __name__ == "__main__":
    main(sys.argv[1:])
