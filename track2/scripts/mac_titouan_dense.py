"""ORDRE 28/29 : colonnes denses sur les couples de l'union (voir `banc.mac_titouan.dense`).

    .venv/bin/python -X utf8 scripts/mac_titouan_dense.py als V2,test,V,B
        colonnes iALS -> $DEEZER_CACHE/mac_titouan/dense/mac_titouan-<d>-als_dense.parquet
    .venv/bin/python -X utf8 scripts/mac_titouan_dense.py ease V2,test,V,B [--candidats V2,test,B]
        inverse G + λI une fois (P gardé sur le disque, hors git), écrit ease_score sur les
        couples, puis 300 candidats EASE par playlist pour les découpes de --candidats

Couples lus dans `$DEEZER_CACHE/echanges/pc-<d>-union_couples.parquet`, traités par tranches
de playlists et écrits au fil de l'eau (mêmes lignes, même ordre). Suivi : dense/progres.log,
une ligne `PRET <chemins>` par fichier complet. Vue commune pour toutes les découpes (test
compris : même modèle, sans fuite).
"""

import gc
import json
import resource
import subprocess
import sys
import time
from types import SimpleNamespace

import numpy as np
import polars as pl
import pyarrow as pa
import pyarrow.parquet as pq

from banc import cache, candidats
from banc.mac_titouan import dense, ease

RACINE = cache.dossier_derive("mac_titouan")
DOSSIER = RACINE / "dense"
IALS = RACINE / "ials"
EASE = RACINE / "ease"
ECHANGES = RACINE.parent / "echanges"
N, LAM = 40_000, 9000.0
TRANCHE = 2000  # playlists par tranche écrite
T0 = time.time()
_dernier = [0.0]


def swap() -> str:
    return subprocess.run(
        ["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True
    ).stdout.strip()


def pic_go() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9


def log(msg: str, force: bool = True) -> None:
    if not force and time.time() - _dernier[0] < 30:
        return
    _dernier[0] = time.time()
    ligne = f"{time.strftime('%H:%M:%S')} [{time.time() - T0:6.0f} s, pic {pic_go():.1f} Go] {msg}"
    print(ligne, flush=True)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    with open(DOSSIER / "progres.log", "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


def couples(d: str) -> pl.DataFrame:
    t = pl.read_parquet(
        ECHANGES / f"pc-{d}-union_couples.parquet", columns=["playlist_idx", "track_idx"]
    )
    dense.bornes(t["playlist_idx"].to_numpy())  # contrôle du tri
    return t


def ecrire_par_tranches(d, nom, t, calcul, schema_cols, meta):
    """`calcul(p, tr) -> dict de colonnes` appelé par tranche de playlists ; écriture atomique."""
    sortie = DOSSIER / f"mac_titouan-{d}-{nom}.parquet"
    prov = sortie.with_suffix(".tmp")
    p_all = t["playlist_idx"].to_numpy()
    n_pl = int(p_all.max()) + 1 if len(p_all) else 0
    writer, comptes = None, {c: 0 for c in schema_cols}
    lignes = 0
    for debut in range(0, n_pl, TRANCHE):
        a, z = np.searchsorted(p_all, [debut, debut + TRANCHE])
        tr = t.slice(int(a), int(z - a))
        cols = calcul(tr["playlist_idx"].to_numpy(), tr["track_idx"].to_numpy())
        for c in schema_cols:
            if not np.isfinite(cols[c]).all():
                raise ValueError(f"{nom} {d} : valeur non finie dans {c}")
            comptes[c] += int((cols[c] == 0).sum())
        tab = pa.table(
            {
                "playlist_idx": tr["playlist_idx"].to_arrow(),
                "track_idx": tr["track_idx"].to_arrow(),
                **{c: pa.array(cols[c]) for c in schema_cols},
            }
        )
        if writer is None:
            writer = pq.ParquetWriter(prov, tab.schema, compression="zstd")
        writer.write_table(tab)
        lignes += len(tr)
        log(
            f"{nom} {d} : {min(debut + TRANCHE, n_pl)}/{n_pl} playlists, {lignes} couples ({swap()})",
            force=False,
        )
    writer.close()
    prov.replace(sortie)
    parts = {c: round(comptes[c] / max(lignes, 1), 4) for c in schema_cols}
    infos = {
        "ordre": 28,
        "decoupe": d,
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "lignes": lignes,
        "source_couples": f"pc-{d}-union_couples.parquet (mêmes lignes, même ordre)",
        "part_valeurs_nulles": parts,
        **meta,
    }
    sortie.with_suffix(".json").write_text(
        json.dumps(infos, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    log(f"PRET {sortie} {sortie.with_suffix('.json')} ({lignes} lignes, part de 0 : {parts})")
    return parts


def etape_als(decoupes):
    meta_ials = json.loads((IALS / "mac_titouan-ials.json").read_text())
    V = np.load(IALS / "mac_titouan-ials_morceaux.npy", mmap_mode="r")
    V = np.asarray(V, dtype=np.float32)  # 1,2 Go
    index = np.load(IALS / "mac_titouan-ials_morceaux_index.npy").astype(np.int64)
    position = np.full(int(index.max()) + 1, -1, dtype=np.int64)
    position[index] = np.arange(len(index))
    log(f"als : facteurs chargés {V.shape} ({swap()})")
    for d in decoupes:
        if not (ECHANGES / f"pc-{d}-union_couples.parquet").exists():
            log(f"als {d} : couples absents, sautée")
            continue
        e = candidats.entree(d)
        U = np.load(IALS / f"mac_titouan-ials_playlists_{d}.npy").astype(np.float32)
        assert len(U) == len(e), (len(U), len(e))
        t = couples(d)
        p_all, t_all = t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy().astype(np.int64)
        dedans = t_all < len(position)
        sans_fact = float(1 - (position[t_all[dedans]] >= 0).sum() / len(t_all))
        u_nulle = (
            float((np.abs(U[p_all]).sum(axis=1) == 0).mean()) if len(p_all) < 30_000_000 else None
        )
        vis_f = np.zeros(len(e), bool)
        for i in range(len(e)):
            v = e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]
            v = v[v < len(position)]
            vis_f[i] = bool((position[v] >= 0).any())
        sans_vis = float((~vis_f[p_all]).mean())
        log(
            f"als {d} : {len(t)} couples ; candidat sans facteur {sans_fact:.4f} ; couples de playlist "
            f"sans visible factorisé {sans_vis:.4f} ; facteur de playlist nul {u_nulle}"
        )
        meta = {
            "facteurs": "mac_titouan-ials (ORDRE 23)",
            "reglages_ials": meta_ials.get("reglages"),
            "conventions": "0 pour un candidat sans facteur (als_dot, als_cos, als_max_vis, als_fin_vis) ; "
            "visible sans facteur ignoré ; playlist sans visible factorisé -> als_max_vis = als_fin_vis = 0 ; "
            "facteur de playlist nul -> als_dot = als_cos = 0 ; als_rang_liste toujours défini "
            "(rang de als_dot dans la playlist, 1 = meilleur, égalité -> ordre du fichier)",
            "parts_couples": {
                "candidat_sans_facteur": round(sans_fact, 4),
                "playlist_sans_visible_factorise": round(sans_vis, 4),
                "facteur_playlist_nul": None if u_nulle is None else round(u_nulle, 4),
            },
        }

        def calcul(p, tr, U=U, e=e):
            c = dense.colonnes_als(p, tr, U, V, position, e.visibles_indptr, e.visibles_indices)
            c["als_rang_liste"] = c["als_rang_liste"].astype(np.int32)
            return c

        ecrire_par_tranches(d, "als_dense", t, calcul, list(dense.COLONNES_ALS), meta)
        del t, p_all, t_all
        gc.collect()


def charger_p():
    chemin_p = EASE / f"P_commune_n{N}_lam{int(LAM)}.npy"
    if chemin_p.exists():
        log(f"P relu depuis {chemin_p}")
        return np.load(chemin_p)
    g = np.load(EASE / f"G_commune_n{N}.npy")
    log(f"inversion λ={LAM} : début ({swap()})")
    t = time.time()
    p = ease.inverser_en_place(g, LAM)
    log(f"inversion : {time.time() - t:.0f} s ({swap()})")
    gm = np.load(EASE / f"G_commune_n{N}.npy", mmap_mode="r")
    rng = np.random.default_rng(1)
    lignes = np.sort(rng.choice(N, 16, replace=False))
    gl = np.array(gm[lignes], dtype=np.float64)
    gl[np.arange(16), lignes] += LAM
    res = ease.residu(gl, p, lignes, lignes)
    del gm
    log(f"résidu max {res:.2e}")
    np.save(chemin_p, p)
    log(f"P écrit {chemin_p}")
    return p


def etape_ease(decoupes, decoupes_cand):
    v = candidats.vue("V")
    comptes = v.comptes()
    n_morceaux = v.n_morceaux
    del v
    gc.collect()
    tete = np.load(EASE / f"tete_commune_n{N}.npy")
    pos = ease.position(tete, n_morceaux)
    # Visibles chargés AVANT P (le socle du test pèse plusieurs Go ; on n'en garde que les CSR).
    vis = {}
    for d in dict.fromkeys([*decoupes, *decoupes_cand]):
        e = candidats.entree(d)
        vis[d] = SimpleNamespace(
            visibles_indptr=e.visibles_indptr.copy(),
            visibles_indices=e.visibles_indices.copy(),
            n=len(e),
        )
        del e
        gc.collect()
        log(f"ease : visibles de {d} chargés ({swap()})")
    P = charger_p()
    for d in decoupes:
        if not (ECHANGES / f"pc-{d}-union_couples.parquet").exists():
            log(f"ease {d} : couples absents, sautée")
            continue
        e = vis[d]
        t = couples(d)
        p_all, t_all = t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy().astype(np.int64)
        hors = float((pos[t_all] < 0).mean())
        vt = np.bincount(
            np.repeat(np.arange(e.n), np.diff(e.visibles_indptr)),
            weights=(pos[e.visibles_indices] >= 0),
            minlength=e.n,
        )
        sans = float((vt[p_all] == 0).mean())
        log(
            f"ease {d} : {len(t)} couples ; candidat hors tête {hors:.4f} ; couples de playlist sans "
            f"visible de tête {sans:.4f}"
        )
        meta = {
            "modele": f"EASE vue commune, n={N} morceaux de tête, λ={LAM} (même modèle pour le test)",
            "conventions": "ease_score = 0 pour un candidat hors tête ou une playlist sans visible de tête",
            "parts_couples": {
                "candidat_hors_tete": round(hors, 4),
                "playlist_sans_visible_de_tete": round(sans, 4),
            },
        }

        def calcul(p, tr, e=e):
            return {
                "ease_score": dense.score_ease_couples(
                    P, p, tr, e.visibles_indptr, e.visibles_indices, pos
                )
            }

        ecrire_par_tranches(d, "ease_dense", t, calcul, ["ease_score"], meta)
        del t, p_all, t_all
        gc.collect()
    for d in decoupes_cand:
        e = vis[d]
        log(f"candidats EASE {d} : début")
        morceaux = []
        for debut in range(0, e.n, 5000):
            fin = min(e.n, debut + 5000)
            ip = e.visibles_indptr[debut : fin + 1]
            ind = e.visibles_indices[ip[0] : ip[-1]]
            a_, b_, c_ = ease.scorer(P, ip - ip[0], ind, pos, tete)
            morceaux.append((a_ + debut, b_, c_))
            log(f"candidats EASE {d} : {fin}/{e.n} playlists ({swap()})")
        pi, ti, sc = (np.concatenate(x) for x in zip(*morceaux, strict=True))
        chemin = candidats.ecrire(
            "ease",
            d,
            pi,
            ti,
            sc,
            compte_vue=comptes,
            visibles=(e.visibles_indptr, e.visibles_indices),
            parametres={"n": N, "lambda": LAM, "vue": "commune (test compris)"},
        )
        log(f"PRET {chemin} {chemin.with_suffix('.json')} (candidats EASE 300, {len(pi)} lignes)")


def main(args):
    decoupes = args[1].split(",")
    log(f"début {args} ({swap()})")
    if args[0] == "als":
        etape_als(decoupes)
    elif args[0] == "ease":
        cand = args[args.index("--candidats") + 1].split(",") if "--candidats" in args else []
        etape_ease(decoupes, cand)
    log(f"fin {args[0]} ({swap()})")


if __name__ == "__main__":
    main(sys.argv[1:])
