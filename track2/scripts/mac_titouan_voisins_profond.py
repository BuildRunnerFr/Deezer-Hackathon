"""ORDRE 17 : `voisins` (réglages de la session candidats) creusé à 1 000 ou 3 000 candidats,
pour B, V2, test, B2a, B2b. Préparé en attendant le verdict de la mesure sur V.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_titouan_voisins_profond.py 1000 B V2 test B2a B2b

Chaque pli lit SA vue ; un morceau absent de la vue n'est jamais proposé. Les listes vont hors
git dans `RACINE/mac_titouan/profond/<decoupe>_voisins_<n>.parquet` (format commun sans plafond).
"""

import json
import sys
import time

import numpy as np
import polars as pl

from banc import cache, candidats, ressources
from banc.mac_titouan import suivi
from banc.modeles import etapes, lancer
from banc.modeles.voisins_playlists import Voisinage

COMMUNE = ("V", "B", "V2")
SESSION = "mac_titouan"


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def vue_de(decoupe: str) -> candidats.Vue:
    if decoupe in candidats.DECOUPES:
        return candidats.vue(decoupe)
    g = cache.charger_generateurs(decoupe=decoupe)  # vue du pli, jamais la vue commune
    titres = cache.charger().playlists["title"].to_numpy()
    titres = np.where(np.asarray(g.titre_visible), titres, None)
    return candidats.Vue(np.asarray(g.indptr), np.asarray(g.indices), titres, g.n_morceaux)


def verifier_pli(v: candidats.Vue, e: candidats.Entree) -> None:
    """Un pli : la ligne de chaque playlist dans sa vue ne contient que ses morceaux visibles."""
    tailles_vue = np.diff(v.indptr)[e.lignes]
    if not np.array_equal(tailles_vue, np.diff(e.visibles_indptr)):
        raise ValueError(f"{e.nom} : la vue contient autre chose que les visibles (fuite).")


def produire(n: int, decoupes: list[str]) -> None:
    dossier = candidats.racine() / "mac_titouan" / "profond"
    dossier.mkdir(parents=True, exist_ok=True)
    groupes: dict[str, list[str]] = {}
    for d in decoupes:
        groupes.setdefault("V" if d in COMMUNE else d, []).append(d)
    for cle, membres in groupes.items():
        with ressources.reserver("lourd", memoire_go=6, travail=f"voisins {n} {cle}",
                                 session=SESSION, attendre_s=3600, marge_go=0.3):  # fmt: skip
            v = vue_de(cle)
            compte = np.bincount(v.indices, minlength=v.n_morceaux)
            modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
            for d in membres:
                debut = time.perf_counter()
                e = candidats.entree(d)
                if d != "test":
                    verifier_pli(v, e)
                # Par tranches : une grande découpe ne tient pas d'un bloc à 3 000.
                tables = []
                for a in range(0, len(e), 10_000):
                    choix = np.arange(a, min(len(e), a + 10_000))
                    se = lancer.sous_entree(e, choix)
                    p, t, s = lancer.par_scenario(
                        se,
                        etapes.REGLAGES_VOISINS,
                        lambda x, r, m=modele: lancer.voisins(m, x, r, n),
                    )
                    garde = compte[t] >= 1
                    table = candidats.normaliser(p[garde], t[garde], s[garde], se.visibles, n_max=n)
                    tables.append(table.with_columns(pl.col("playlist_idx") + a))
                    dire(f"{d} : {choix[-1] + 1}/{len(e)}")
                table = pl.concat(tables)
                sortie = dossier / f"{d}_voisins_{n}.parquet"
                table.write_parquet(sortie, compression="zstd")
                infos = {"source": f"voisins_{n}", "decoupe": d, "vue": cle, "lignes": len(table),
                         "reglages": str(etapes.REGLAGES_VOISINS), "filtre_compte_vue": True}  # fmt: skip
                sortie.with_suffix(".json").write_text(
                    json.dumps(infos, ensure_ascii=False, indent=1)
                )
                dire(
                    f"PRET {d} {sortie} ({len(table)} lignes, {time.perf_counter() - debut:.0f} s)"
                )
            del modele, v


if __name__ == "__main__":
    if len(sys.argv) < 3:
        raise SystemExit(__doc__)
    with suivi.Etape("voisins profonds"):
        produire(int(sys.argv[1]), sys.argv[2:])
