"""Lecture des Parquet du défi. Les identifiants restent des chaînes.

Pour les vraies données (1 M de playlists et plus), ne pas utiliser `lire_entrainement` :
passer par `banc.cache.charger()`, qui rend des tableaux d'entiers mappés sur le disque.
"""

import os
from dataclasses import dataclass
from pathlib import Path

import duckdb

# Arborescence réelle sous `data/` (contrôlée le 28 nov. sur l'archive extraite).
MOTIF_TRAIN = "playlists/train/playlists_train-part-*.parquet"  # sans les contrôles
MOTIF_TEST = "playlists/test-input/playlists_test_input-[0-9]*.parquet"  # sans les contrôles
MOTIF_CONTROLES = "playlists/test-input/playlists_test_input-controls-*.parquet"
MOTIF_CONTROLES_TRAIN = "playlists/train/playlists_train-controls-*.parquet"
MOTIF_METADONNEES = "tracks/tracks_metadata-part-*.parquet"
MOTIF_AUDIO = "embeddings-audio/tracks_audio_embeddings-*.parquet"


def dossier_data() -> Path:
    """Le dossier `data/` du dépôt (hors git), ou celui de la variable `BANC_DATA`."""
    if os.environ.get("BANC_DATA"):
        return Path(os.environ["BANC_DATA"])
    return Path(__file__).resolve().parents[3] / "data"


def fichiers(motif: str, data: Path | None = None) -> list[str]:
    """Chemins (barres obliques, triés) des partitions qui suivent `motif` sous `data/`."""
    data = Path(data) if data else dossier_data()
    trouves = sorted(data.glob(motif))
    if not trouves:
        raise FileNotFoundError(f"Aucun fichier {motif} dans {data}")
    return [f.as_posix() for f in trouves]


@dataclass(frozen=True)
class Playlist:
    playlist_id: str
    titre: str | None
    morceaux: list[str]


def lire_playlists(data: Path, motif: str) -> list[Playlist]:
    """Lit toutes les partitions `data/<motif>`, triées par playlist_id."""
    lignes = duckdb.execute(
        "SELECT CAST(playlist_id AS VARCHAR), CAST(title AS VARCHAR), CAST(tracks AS VARCHAR[]) "
        "FROM read_parquet(?)",
        [fichiers(motif, data)],
    ).fetchall()
    return sorted(
        (Playlist(pid, titre, list(morceaux or [])) for pid, titre, morceaux in lignes),
        key=lambda p: p.playlist_id,
    )


def lire_entrainement(data: Path) -> list[Playlist]:
    return lire_playlists(data, MOTIF_TRAIN)


def lire_test(data: Path) -> list[Playlist]:
    """Les 7 000 playlists notées. Les 128 playlists de contrôle (hors score) sont exclues."""
    return lire_playlists(data, MOTIF_TEST)
