"""Fichier de dépôt : 7 000 playlists × 50 morceaux, contrôlé par `banc.soumission.valider`.

Rien n'est envoyé : la session principale choisit et dépose.

    chemin = depot.ecrire(pred, "arbitre")     # pred : (7000, 50) entiers de morceaux
"""

import time
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats, soumission
from banc.donnees import Playlist


def dossier() -> Path:
    d = cache.dossier_derive("soumissions")
    d.mkdir(parents=True, exist_ok=True)
    return d


def ecrire(pred: np.ndarray, nom: str, heure: str | None = None, sortie: Path | None = None):
    """Écrit `<hhmm>-<nom>.csv` pour le vrai test, puis le relit et le valide."""
    e = candidats.entree("test")
    pred = np.asarray(pred)
    if pred.shape != (len(e), 50) or (pred < 0).any():
        raise ValueError(f"Il faut {len(e)} listes pleines de 50 morceaux, reçu {pred.shape}.")
    socle = cache.charger()
    ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    noms = np.array(ids.gather(pred.ravel()).to_list(), dtype=object).reshape(pred.shape)
    visibles = ids.gather(np.asarray(e.visibles_indices)).to_list()
    bornes = np.asarray(e.visibles_indptr)
    playlists = [
        Playlist(str(pid), None, visibles[bornes[i] : bornes[i + 1]])
        for i, pid in enumerate(e.playlist_id)
    ]
    predictions = {str(pid): noms[i].tolist() for i, pid in enumerate(e.playlist_id)}
    sortie = sortie or dossier() / f"{heure or time.strftime('%H%M')}-{nom}.csv"
    soumission.ecrire(predictions, playlists, sortie)  # écrit puis valide (lève si refusé)
    return sortie
