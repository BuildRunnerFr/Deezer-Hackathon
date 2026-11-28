"""ORDRE 42 (2) du ticket 21 : vecteurs du deux tours `deuxtours_b2` (modèle de la vue B2tous).

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_export_vecteurs.py V V2 B test B2a B2b B2c B2d

Écrit dans `RACINE/mac_ethan/export_vecteurs/` :
- `mac_ethan-vecteurs_morceaux.npy` : (n_morceaux, 128) float16, ligne i = morceau d'entier i du
  cache (tour morceau, norme 1 ; un morceau sans vecteur ni résidu a une ligne nulle) ;
- `mac_ethan-vecteurs_playlists_<decoupe>.npy` : (n_playlists, 128) float16, ligne i = ligne i de
  la découpe (`candidats.entree`), même ordre que `playlist_idx` (tour playlist, norme 1).
Score d'un couple = produit scalaire des deux lignes (c'est `deuxtours_cos`, β = 0).
"""

import sys
import time
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).parent))

from banc import cache, candidats  # noqa: E402
from banc.mac_ethan import deuxtours  # noqa: E402


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def main(decoupes: list[str]) -> None:
    import mac_ethan_deuxtours as d2

    dev, modele, _, _ = d2.charger_modele("B2tous")
    sortie = cache.dossier_derive("mac_ethan") / "export_vecteurs"
    sortie.mkdir(parents=True, exist_ok=True)
    n = cache.charger().n_morceaux
    v = deuxtours.vecteurs_catalogue(modele, np.arange(n), dev)
    np.save(sortie / "mac_ethan-vecteurs_morceaux.npy", v.cpu().numpy().astype(np.float16))
    dire(f"morceaux : {n} × {v.shape[1]}")
    del v
    for d in decoupes:
        e = candidats.entree(d)
        u = deuxtours.vecteurs_playlists(modele, *e.visibles, e.titres, dev)
        np.save(sortie / f"mac_ethan-vecteurs_playlists_{d}.npy", u.astype(np.float16))
        dire(f"{d} : {u.shape[0]} playlists")


if __name__ == "__main__":
    main(sys.argv[1:])
