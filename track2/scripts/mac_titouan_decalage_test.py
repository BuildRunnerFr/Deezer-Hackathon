"""Diagnostic « décalage de vue au test » : `voisins` (réglages de la session candidats) lancé
sur trois vues, tout en mémoire, sans rien écrire dans `RACINE/candidats/`.

    (A) V    sur la vue commune (`cache.charger_generateurs()`, A + visibles de B, V, V2) ;
    (B) test sur la vue test actuelle (`candidats.vue("test")` : tout l'entraînement + test) ;
    (C) test sur la vue commune + les lignes des 7 000 playlists du test (visibles et titre,
        ajoutées à la fin exactement comme dans `vue("test")`).

On compare, par scénario puis pondéré par la répartition du test, la médiane du score aux rangs
1, 10, 50, 300, la moyenne au rang 1, le compte (playlists de la vue utilisée) des candidats du
top 50 et le recouvrement des top 50 entre B et C. Intervalles : bootstrap par playlist.

    UV_NO_SYNC=1 .venv/bin/python -X utf8 scripts/mac_titouan_decalage_test.py

Résultats hors git : `RACINE/mac_titouan/decalage/resultats.txt`.
"""

import resource
import sys
import time

import numpy as np

from banc import cache, candidats, ressources
from banc.modeles import etapes, lancer
from banc.modeles.voisins_playlists import Voisinage

SESSION = "mac_titouan"
RANGS = (1, 10, 50, 300)
N = 300
N_BOOT = 1000
DEBUT = time.perf_counter()
LIGNES: list[str] = []


def dire(message: str = "") -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)
    LIGNES.append(message)


def pic_go() -> float:
    octets = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss  # macOS : octets
    return octets / (1 << 30) if sys.platform == "darwin" else octets / (1 << 20)


def vue_commune() -> candidats.Vue:
    return candidats.vue("V")


def vue_commune_plus_test(commune: candidats.Vue) -> candidats.Vue:
    """La vue commune, puis les lignes du test ajoutées à la fin comme dans `vue("test")`."""
    socle = cache.charger()
    decalage = np.asarray(socle.test_indptr[1:], dtype=np.int64) + int(commune.indptr[-1])
    indptr = np.concatenate([np.asarray(commune.indptr, dtype=np.int64), decalage])
    indices = np.concatenate([commune.indices, socle.test_indices]).astype(np.int32)
    titres = np.concatenate([commune.titres, socle.test["title"].to_numpy()])
    return candidats.Vue(indptr, indices, titres, commune.n_morceaux)


def controler_c(c: candidats.Vue, b: candidats.Vue, commune: candidats.Vue) -> None:
    """C ne contient rien de caché de B, V, V2, et chaque ligne de C est incluse dans celle de B."""
    for d in ("B", "V", "V2"):
        e = candidats.entree(d)
        tailles = np.diff(c.indptr)[e.lignes]
        if not np.array_equal(tailles, np.diff(e.visibles_indptr)):
            raise ValueError(f"C contient des cachés de {d} (fuite).")
        # mêmes morceaux, pas seulement même taille
        for k in np.random.default_rng(0).choice(len(e), 500, replace=False):
            ligne = c.indices[c.indptr[e.lignes[k]] : c.indptr[e.lignes[k] + 1]]
            vis = e.visibles_indices[e.visibles_indptr[k] : e.visibles_indptr[k + 1]]
            if set(ligne.tolist()) != set(vis.tolist()):
                raise ValueError(f"C : ligne de {d} différente de ses visibles.")
        dire(f"  contrôle : lignes de {d} dans C = leurs seuls visibles ({len(e)} playlists)")
    if len(c.indptr) != len(b.indptr):
        raise ValueError("C et B n'ont pas le même nombre de lignes.")
    tc, tb = np.diff(c.indptr), np.diff(b.indptr)
    if (tc > tb).any():
        raise ValueError("Une ligne de C est plus longue que dans B.")
    n_train = len(commune.indptr) - 1
    if not np.array_equal(c.indices[c.indptr[n_train] :], b.indices[b.indptr[n_train] :]):
        raise ValueError("Les lignes du test diffèrent entre B et C.")
    dire(f"  contrôle : C ⊂ B ligne à ligne ; lignes du test identiques ; "
         f"occurrences C/B = {c.indptr[-1] / b.indptr[-1]:.4f}")  # fmt: skip


def lancer_voisins(v: candidats.Vue, e: candidats.Entree, nom: str) -> dict:
    """Candidats `voisins` (300) ; rend, par playlist, les scores aux RANGS, la moyenne du
    top 50, la médiane du compte vue des candidats du top 50 et les top 50."""
    debut = time.perf_counter()
    compte = np.bincount(v.indices, minlength=v.n_morceaux)
    modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
    dire(f"  {nom} : modèle construit ({time.perf_counter() - debut:.0f} s, pic {pic_go():.1f} Go)")
    n = len(e)
    scores = np.full((n, len(RANGS)), np.nan, dtype=np.float64)
    moy50 = np.full(n, np.nan)
    compte50 = np.full(n, np.nan)
    top50: list[np.ndarray] = [np.empty(0, dtype=np.int32)] * n
    for a in range(0, n, 7_000):
        choix = np.arange(a, min(n, a + 7_000))
        se = lancer.sous_entree(e, choix)
        p, t, s = lancer.par_scenario(
            se, etapes.REGLAGES_VOISINS, lambda x, r, m=modele: lancer.voisins(m, x, r, N)
        )
        garde = compte[t] >= 1
        table = candidats.normaliser(p[garde], t[garde], s[garde], se.visibles, n_max=N)
        pi = table["playlist_idx"].to_numpy()
        ti = table["track_idx"].to_numpy()
        sc = table["score"].to_numpy().astype(np.float64)
        rg = table["rang"].to_numpy()
        for j, r in enumerate(RANGS):
            m = rg == r
            scores[a + pi[m], j] = sc[m]
        bornes = np.searchsorted(pi, np.arange(len(choix) + 1))
        for k in range(len(choix)):
            d, f = bornes[k], min(bornes[k + 1], bornes[k] + 50)
            if f > d:
                moy50[a + k] = sc[d:f].mean()
                compte50[a + k] = np.median(compte[ti[d:f]])
                top50[a + k] = ti[d:f]
    dire(f"  {nom} : {n} playlists en {time.perf_counter() - debut:.0f} s, pic {pic_go():.1f} Go")
    del modele
    return {"scores": scores, "moy50": moy50, "compte50": compte50, "top50": top50,
            "scenario": np.asarray(e.scenario)}  # fmt: skip


def mediane(x):
    x = x[~np.isnan(x)]
    return np.median(x) if len(x) else np.nan


def rapport_boot(x_num, x_den, f, pairs=False, rng=None):
    """Rapport f(num)/f(den) et IC 95 % bootstrap par playlist (apparié si `pairs`)."""
    est = f(x_num) / f(x_den)
    vals = np.empty(N_BOOT)
    for b in range(N_BOOT):
        i = rng.integers(0, len(x_num), len(x_num))
        j = i if pairs else rng.integers(0, len(x_den), len(x_den))
        vals[b] = f(x_num[i]) / f(x_den[j])
    lo, hi = np.nanpercentile(vals, [2.5, 97.5])
    return est, lo, hi


def comparer(ra: dict, rb: dict, rc: dict) -> None:
    rng = np.random.default_rng(1)
    sc_t, sc_v = rb["scenario"], ra["scenario"]
    noms = sorted(set(sc_t.tolist()))
    poids = {s: float(np.mean(sc_t == s)) for s in noms}
    poids_v = {s: float(np.mean(sc_v == s)) for s in noms}
    dire("Répartition des scénarios (test / V) : "
         + ", ".join(f"{s} {poids[s]:.3f}/{poids_v[s]:.3f}" for s in noms))  # fmt: skip

    mesures = [(f"médiane rang {r}", lambda d, j=j: d["scores"][:, j], mediane)
               for j, r in enumerate(RANGS)]  # fmt: skip
    mesures += [
        ("moyenne rang 1", lambda d: d["scores"][:, 0], lambda x: np.nanmean(x)),
        ("moyenne top 50", lambda d: d["moy50"], lambda x: np.nanmean(x)),
        ("médiane compte vue top 50", lambda d: d["compte50"], mediane),
    ]
    for titre, prendre, f in mesures:
        dire("")
        dire(f"== {titre} : rapports B/A, C/A, C/B [IC 95 % bootstrap par playlist] ==")
        dire(f"{'scénario':<16}{'A (V)':>10}{'B':>10}{'C':>10}   {'B/A':<22}{'C/A':<22}{'C/B':<22}")
        pond = {"BA": [0, 0, 0], "CA": [0, 0, 0], "CB": [0, 0, 0]}
        for s in noms:
            xa, xb, xc = (prendre(d)[d["scenario"] == s] for d in (ra, rb, rc))
            ba = rapport_boot(xb, xa, f, rng=rng)
            ca = rapport_boot(xc, xa, f, rng=rng)
            cb = rapport_boot(xc, xb, f, pairs=True, rng=rng)
            for cle, val in (("BA", ba), ("CA", ca), ("CB", cb)):
                if np.isfinite(val[0]):
                    for i in range(3):
                        pond[cle][i] += poids[s] * val[i]

            def fmt(v):
                return f"{v[0]:.3f} [{v[1]:.3f};{v[2]:.3f}]"

            dire(f"{s:<16}{f(xa):>10.4g}{f(xb):>10.4g}{f(xc):>10.4g}   "
                 f"{fmt(ba):<22}{fmt(ca):<22}{fmt(cb):<22}")  # fmt: skip
        dire(f"{'pondéré test':<46}   " + "".join(
            f"{pond[c][0]:.3f} [{pond[c][1]:.3f};{pond[c][2]:.3f}]".ljust(22) for c in ("BA", "CA", "CB")
        ))  # fmt: skip
        dire(f"(médiane/moyenne globale brute : A {f(prendre(ra)):.4g}, B {f(prendre(rb)):.4g}, "
             f"C {f(prendre(rc)):.4g})")  # fmt: skip

    dire("")
    dire("== Recouvrement des top 50 entre B et C (|B ∩ C| / 50, playlists servies) ==")
    rec = np.array([len(np.intersect1d(x, y)) / 50 if len(x) and len(y) else np.nan
                    for x, y in zip(rb["top50"], rc["top50"], strict=True)])  # fmt: skip
    for s in noms:
        r = rec[sc_t == s]
        dire(f"{s:<16} moyenne {np.nanmean(r):.3f}  médiane {np.nanmedian(r):.3f}")
    dire(f"{'tout le test':<16} moyenne {np.nanmean(rec):.3f}  médiane {np.nanmedian(rec):.3f}")


def main() -> None:
    socle = cache.charger()
    commune = vue_commune()
    dire(f"Vue commune : {commune.indptr[-1]} occurrences ; entraînement : "
         f"{socle.train_indptr[-1]} ; manque {1 - commune.indptr[-1] / socle.train_indptr[-1]:.4%}")  # fmt: skip
    dire(f"Réglages voisins : {etapes.REGLAGES_VOISINS}")
    with ressources.reserver("lourd", memoire_go=6, travail="decalage voisins A/B/C",
                             session=SESSION, attendre_s=3600, marge_go=0.3):  # fmt: skip
        dire("(A) V sur la vue commune")
        ra = lancer_voisins(commune, candidats.entree("V"), "A")
        et = candidats.entree("test")
        dire("(B) test sur la vue test actuelle")
        vb = candidats.vue("test")
        rb = lancer_voisins(vb, et, "B")
        dire("(C) test sur la vue commune + lignes du test")
        vc = vue_commune_plus_test(commune)
        controler_c(vc, vb, commune)
        del vb
        rc = lancer_voisins(vc, et, "C")
        del vc
    comparer(ra, rb, rc)
    dire("")
    dire(f"Temps total {time.perf_counter() - DEBUT:.0f} s ; pic mémoire {pic_go():.2f} Go")
    sortie = candidats.racine() / "mac_titouan" / "decalage"
    sortie.mkdir(parents=True, exist_ok=True)
    (sortie / "resultats.txt").write_text("\n".join(LIGNES) + "\n", encoding="utf-8")
    print(f"écrit : {sortie / 'resultats.txt'}")


if __name__ == "__main__":
    main()
