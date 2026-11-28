"""Écriture et validation du CSV de soumission : `playlist_id,rank,track_id`."""

import csv
from pathlib import Path

from banc.donnees import Playlist
from banc.score import K

ENTETE = ["playlist_id", "rank", "track_id"]


def ecrire(predictions: dict[str, list[str]], test: list[Playlist], chemin: Path) -> None:
    """Écrit le CSV puis le relit pour le valider ; lève ValueError s'il est refusé."""
    chemin = Path(chemin)
    chemin.parent.mkdir(parents=True, exist_ok=True)
    with chemin.open("w", encoding="utf-8", newline="") as f:
        ecrivain = csv.writer(f, lineterminator="\n")
        ecrivain.writerow(ENTETE)
        for playlist in test:
            for rang, titre in enumerate(predictions.get(playlist.playlist_id, []), start=1):
                ecrivain.writerow([playlist.playlist_id, rang, titre])
    valider(chemin, test)


def valider(chemin: Path, test: list[Playlist]) -> None:
    """Vérifie le CSV contre les playlists du test ; liste les défauts (dix premiers)."""
    fournis = {p.playlist_id: set(p.morceaux) for p in test}
    par_playlist: dict[str, list[tuple[str, str]]] = {}
    erreurs: list[str] = []
    with Path(chemin).open(encoding="utf-8", newline="") as f:
        lecteur = csv.reader(f)
        if next(lecteur, None) != ENTETE:
            raise ValueError(f"CSV refusé : en-tête attendu {','.join(ENTETE)}")
        for numero, ligne in enumerate(lecteur, start=2):
            if len(ligne) != 3:
                erreurs.append(f"ligne {numero} : 3 colonnes attendues")
                continue
            par_playlist.setdefault(ligne[0], []).append((ligne[1], ligne[2]))

    for pid in sorted(par_playlist.keys() - fournis.keys()):
        erreurs.append(f"playlist {pid} inconnue du test")
    for pid in sorted(fournis.keys() - par_playlist.keys()):
        erreurs.append(f"playlist {pid} absente du CSV")
    for pid, lignes in par_playlist.items():
        if pid not in fournis:
            continue
        titres = [t for _, t in lignes]
        if [r for r, _ in lignes] != [str(i) for i in range(1, K + 1)]:
            erreurs.append(f"playlist {pid} : il faut {K} lignes, rangs 1 à {K} dans l'ordre")
        if len(set(titres)) != len(titres):
            erreurs.append(f"playlist {pid} : titre en double")
        if set(titres) & fournis[pid]:
            erreurs.append(f"playlist {pid} : titre déjà fourni dans la playlist")
    if erreurs:
        suite = f" (et {len(erreurs) - 10} autres)" if len(erreurs) > 10 else ""
        raise ValueError("CSV refusé : " + " ; ".join(erreurs[:10]) + suite)
