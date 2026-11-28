"""Contrôle anti-fuite sur les vraies données, avant d'entraîner le reclasseur.

    uv run python -X utf8 scripts/arbitre_controle_fuite.py

1. Ce que les sources ont le droit de lire (`cache.charger_generateurs`) ne contient, pour
   chaque playlist de B, V et V2, que ses morceaux visibles : aucun morceau caché.
2. Aucun fichier de candidats ne propose un morceau visible ni plus de 300 morceaux.
3. Le taux de morceaux cachés retrouvés par une source est du même ordre sur B, V et V2
   (une source qui aurait vu les cachés d'un jeu y brillerait anormalement).
4. Candidats JAMAIS VUS par la vue des sources (compte 0) : en validation, un tel morceau n'est
   dans le catalogue que parce qu'il est caché dans une playlist masquée. Une source qui en
   propose (par les métadonnées ou les vecteurs) fuit : on affiche leur nombre et leur taux
   de morceaux cachés. `banc.arbitre.table.retirer_jamais_vus` les écarte des tables.
Les variables, elles, sont contrôlées par `tests/test_arbitre.py::test_variables_sans_fuite`.
"""

import numpy as np
import polars as pl

from banc import cache, candidats


def main() -> None:
    g = cache.charger_generateurs()
    indptr, indices = np.asarray(g.indptr), g.indices
    compte_vue = g.nb_playlists_par_morceau()
    fautes = alertes = 0
    for nom in ("B", "V", "V2"):
        d = cache.charger_decoupe(nom)
        vus = caches = mauvaises = 0
        for i, ligne in enumerate(d.lignes):
            lu = set(np.asarray(indices[indptr[ligne] : indptr[ligne + 1]]).tolist())
            visibles, masques = set(d.visibles(i).tolist()), set(d.masques(i).tolist())
            vus += len(lu)
            caches += len(lu & masques)
            mauvaises += lu != visibles
        fautes += caches + mauvaises
        print(
            f"{nom:<3} {len(d):>6} playlists : {vus} morceaux lisibles par les sources, "
            f"dont {caches} cachés ; {mauvaises} playlists dont la partie lisible ≠ visible"
        )
    print("\nfichiers de candidats (rappel = part des cachés parmi les 300 candidats) :")
    for decoupe in ("B", "V", "V2"):
        e = candidats.entree(decoupe)
        nb = np.diff(e.masques_indptr)
        base = np.int64(cache.charger().n_morceaux + 1)
        cles_masques = np.repeat(np.arange(len(e), dtype=np.int64), nb) * base + e.masques_indices
        cles_visibles = (
            np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.visibles_indptr)) * base
            + e.visibles_indices
        )
        for chemin in sorted(candidats.chemin("x", decoupe).parent.glob("*.parquet")):
            t = pl.read_parquet(chemin)
            cles = t["playlist_idx"].to_numpy().astype(np.int64) * base + t["track_idx"].to_numpy()
            visibles = int(np.isin(cles, cles_visibles).sum())
            trop = int((t["rang"] > candidats.N_MAX).sum()) if "rang" in t.columns else 0
            doubles = len(cles) - len(np.unique(cles))
            trouve = np.bincount(
                t["playlist_idx"].to_numpy()[np.isin(cles, cles_masques)], minlength=len(e)
            )
            fautes += visibles + doubles
            jamais = compte_vue[t["track_idx"].to_numpy()] == 0
            caches = np.isin(cles[jamais], cles_masques)
            alertes += int(jamais.sum())
            print(
                f"  {decoupe:<3}{chemin.stem:<18} {len(t):>9} lignes, rappel {np.mean(trouve / nb):.4f}"
                f", visibles proposés {visibles}, doublons {doubles}, au-delà de 300 : {trop}"
                f", JAMAIS VUS : {int(jamais.sum())}"
                + (f" dont {caches.mean():.0%} cachés (FUITE)" if jamais.any() else "")
            )
    if alertes:
        print(f"\nALERTE : {alertes} candidats jamais vus par la vue (écartés par l'arbitre).")
    print("\nVERDICT :", "aucune fuite détectée" if fautes == 0 else f"{fautes} ANOMALIES")
    raise SystemExit(0 if fautes == 0 else 1)


if __name__ == "__main__":
    main()
