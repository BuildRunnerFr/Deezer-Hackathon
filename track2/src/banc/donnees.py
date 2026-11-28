"""Lecture des Parquet du défi. Les identifiants restent des chaînes."""

from dataclasses import dataclass
from pathlib import Path

import duckdb


@dataclass(frozen=True)
class Playlist:
    playlist_id: str
    titre: str | None
    morceaux: list[str]


def lire_playlists(data: Path, sous_dossier: str, motif: str) -> list[Playlist]:
    """Lit toutes les partitions `data/<sous_dossier>/<motif>`, triées par playlist_id."""
    fichiers = sorted((Path(data) / sous_dossier).glob(motif))
    if not fichiers:
        raise FileNotFoundError(f"Aucun fichier {motif} dans {Path(data) / sous_dossier}")
    lignes = duckdb.execute(
        "SELECT CAST(playlist_id AS VARCHAR), CAST(title AS VARCHAR), CAST(tracks AS VARCHAR[]) "
        "FROM read_parquet(?)",
        [[f.as_posix() for f in fichiers]],
    ).fetchall()
    return sorted(
        (Playlist(pid, titre, list(morceaux or [])) for pid, titre, morceaux in lignes),
        key=lambda p: p.playlist_id,
    )


def lire_entrainement(data: Path) -> list[Playlist]:
    return lire_playlists(data, "playlists/train", "playlists_train-*.parquet")


def lire_test(data: Path) -> list[Playlist]:
    return lire_playlists(data, "playlists/test-input", "playlists_test_input-*.parquet")
