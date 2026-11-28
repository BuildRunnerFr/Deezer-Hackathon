"""ORDRE 2 du ticket 21 : contrôle de la propagation des vecteurs Deezer, puis écriture.

    uv run python -X utf8 scripts/mac_ethan_propagation.py controle      # cosinus médian
    uv run python -X utf8 scripts/mac_ethan_propagation.py ecrire V      # vecteurs de la vue V
    uv run python -X utf8 scripts/mac_ethan_propagation.py ecrire test   # vecteurs de la vue test

Contrôle : 20 000 morceaux qui ont un vecteur et apparaissent dans la vue V perdent leur
vecteur, on le reconstruit par propagation, on compare (cosinus). Signal d'arrêt : médiane
sous 0,5. Les vecteurs écrits (float16, norme 1, ligne nulle = toujours sans vecteur) vont dans
`RACINE/mac_ethan/vecteurs_<vue>.npy` (hors git).
"""

import json
import sys
import time

import numpy as np

from banc import cache, candidats, journal
from banc.mac_ethan import pic_memoire_mo, propagation


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def vue_x(nom: str):
    if nom == "B2tous":  # vue sans les cachés des quatre plis B2 (ORDRE 23)
        from banc.mac_ethan import vue_b2

        indptr, indices, _, _ = vue_b2.construire()
        return propagation.matrice(indptr, indices, cache.charger().n_morceaux)
    v = candidats.vue(nom)
    return propagation.matrice(v.indptr, v.indices, v.n_morceaux)


def controle() -> None:
    s = cache.charger()
    connu = np.asarray(s.echelles) > 0
    x = vue_x("V")
    for normer in (True, False):
        with journal.Chrono() as c:
            choisis, cos, freq = propagation.controle(
                x, s.embeddings, s.echelles, connu, normer=normer
            )
        tranches = {
            "1": freq == 1,
            "2-5": (freq >= 2) & (freq <= 5),
            "6-50": (freq >= 6) & (freq <= 50),
            ">50": freq > 50,
        }
        detail = {
            k: (int(m.sum()), round(float(np.median(cos[m])), 4)) for k, m in tranches.items()
        }
        mediane = float(np.median(cos))
        dire(
            f"normer={normer} : cosinus médian {mediane:.4f}, moyen {cos.mean():.4f}, "
            f"quartiles {np.percentile(cos, 25):.4f}/{np.percentile(cos, 75):.4f} ; par fréquence "
            f"(n, médiane) {detail} ; {c.duree_s:.0f} s, {pic_memoire_mo():.0f} Mo (pic)"
        )
        journal.journaliser(
            session="mac_ethan",
            modele="propagation_controle",
            parametres={"n": 20_000, "normer": normer, "vue": "V"},
            decoupe="V",
            score=None,
            duree_s=c.duree_s,
            memoire_max_mo=pic_memoire_mo(),
            note=f"cosinus médian {mediane:.4f} ; par fréquence {json.dumps(detail)}",
        )


def ecrire(nom: str, normer: bool = True) -> None:
    s = cache.charger()
    connu = np.asarray(s.echelles) > 0
    x = vue_x(nom)
    with journal.Chrono() as c:
        frequence = np.bincount(x.indices, minlength=x.shape[1])
        cibles = np.flatnonzero(~connu & (frequence > 0))
        propages = propagation.propager(x, s.embeddings, s.echelles, connu, cibles, normer=normer)
        sortie = cache.dossier_derive("mac_ethan") / f"vecteurs_{nom}.npy"
        sortie.parent.mkdir(parents=True, exist_ok=True)
        tout = np.lib.format.open_memmap(
            sortie.with_suffix(".tmp.npy"), mode="w+", dtype=np.float16, shape=(s.n_morceaux, 128)
        )
        pas = 1_000_000
        for debut in range(0, s.n_morceaux, pas):
            fin = min(s.n_morceaux, debut + pas)
            b = np.asarray(s.embeddings[debut:fin], dtype=np.float32) * s.echelles[debut:fin, None]
            b /= np.maximum(np.linalg.norm(b, axis=1), 1e-12)[:, None]
            tout[debut:fin] = b
        tout[cibles] = propages.astype(np.float16)
        tout.flush()
        del tout
        sortie.with_suffix(".tmp.npy").replace(sortie)
    a_vecteur = int(connu.sum() + (np.linalg.norm(propages, axis=1) > 0).sum())
    dire(
        f"{nom} : {len(cibles)} morceaux propagés, {a_vecteur} / {s.n_morceaux} avec vecteur, "
        f"{c.duree_s:.0f} s, {pic_memoire_mo():.0f} Mo (pic) -> {sortie}"
    )


if __name__ == "__main__":
    etape, *reste = sys.argv[1:] or ["controle"]
    if etape == "controle":
        controle()
    elif etape == "ecrire":
        for nom in reste or ["V"]:
            ecrire(nom)
    else:
        print(__doc__)
        sys.exit(1)
