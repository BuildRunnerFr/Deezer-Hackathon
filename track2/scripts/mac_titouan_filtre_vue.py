"""Alerte de fuite du 28 nov. (17h17) : en validation, une source ne propose que des morceaux
présents dans la vue (compte >= 1). Refiltre nos sources déjà livrées et mesure l'avant/après.

    uv run python -X utf8 scripts/mac_titouan_filtre_vue.py            # filtre et réécrit
    uv run python -X utf8 scripts/mac_titouan_filtre_vue.py --mesurer  # mesure seulement (V)
"""

import json
import sys

import numpy as np
import polars as pl

from banc import candidats

NOS_SOURCES = ("voisins_oeuvre", "artiste_vote")
HUIT = ("voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "vecteurs_propages")
DECOUPES = ("V", "B", "V2", "test")


def comptes(decoupe: str) -> np.ndarray:
    v = candidats.vue(decoupe)
    return np.bincount(v.indices, minlength=v.n_morceaux)


def filtrer(table: pl.DataFrame, compte: np.ndarray) -> pl.DataFrame:
    garde = compte[table["track_idx"].to_numpy()] >= 1
    return table.filter(pl.Series(garde))


def cles(t: pl.DataFrame) -> np.ndarray:
    return t["playlist_idx"].to_numpy().astype(np.int64) * 10_000_000 + t["track_idx"].to_numpy()


def mesurer(compte: np.ndarray, filtre: bool) -> dict:
    e = candidats.entree("V")
    n = len(e)
    m_indptr, m_indices = e.masques_indptr, e.masques_indices
    lig = np.repeat(np.arange(n, dtype=np.int64), np.diff(m_indptr))
    caches = lig * 10_000_000 + m_indices.astype(np.int64)
    taille = np.maximum(np.diff(m_indptr), 1)

    def lire(s):
        t = candidats.lire(s, "V")
        return filtrer(t, compte) if filtre else t

    union = np.unique(np.concatenate([cles(lire(s)) for s in HUIT]))
    dans_u = np.isin(caches, union)
    moy = lambda masque: float((np.bincount(lig[masque], minlength=n) / taille).mean())  # noqa: E731
    sortie = {"union8_r300": moy(dans_u), "union8_part": float(dans_u.mean())}
    for s in NOS_SOURCES:
        t = lire(s)
        trouve = np.isin(caches, np.unique(cles(t)))
        nouv = trouve & ~dans_u
        sortie[s] = {
            "r300_seule": moy(trouve),
            "hors_union8": int(nouv.sum()),
            "hors_union8_part": float(nouv.mean()),
            "union8_avec_r300": moy(dans_u | trouve),
        }
    return sortie


def main(arguments):
    rapport = {}
    compte_v = comptes("V")
    if "--deja-filtre" not in arguments:
        rapport["avant"] = mesurer(compte_v, filtre=False)
        print("avant (rien de filtré) :", rapport["avant"], flush=True)
    if "--mesurer" not in arguments:
        for d in DECOUPES:
            compte = comptes(d)
            for s in NOS_SOURCES:
                t = candidats.lire(s, d)
                f = filtrer(t, compte)
                infos = json.loads(candidats.chemin(s, d).with_suffix(".json").read_text())
                parametres = dict(infos.get("parametres") or {}) | {"filtre_compte_vue": True}
                if len(f) < len(t):
                    candidats.ecrire(
                        s, d, f["playlist_idx"], f["track_idx"], f["score"], parametres=parametres
                    )
                rapport[f"{d}/{s}"] = {"avant": len(t), "apres": len(f), "retires": len(t) - len(f)}
                print(d, s, rapport[f"{d}/{s}"], flush=True)
    rapport["apres"] = mesurer(compte_v, filtre=True)
    print("après (tout filtré) :", rapport["apres"], flush=True)
    print(json.dumps(rapport, indent=1))


if __name__ == "__main__":
    main(sys.argv[1:])
