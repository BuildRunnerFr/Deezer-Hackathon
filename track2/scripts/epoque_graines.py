"""Époque des graines : V, B, V2 et le test se ressemblent-ils une fois l'auto-inclusion retirée ?

    python -X utf8 scripts/epoque_graines.py

Pour chaque jeu : époque médiane des morceaux visibles de chaque playlist, moyenne par jeu (IC à
95 %), avec les colonnes actuelles (`epoque_validation` pour V, B, V2 ; `epoque_test` pour le test)
puis avec `signaux.epoque_des_visibles` (la playlist ne date plus ses propres graines). Puis
validation adverse au niveau des playlists (médiane, min, max, quartiles, écart-type de l'époque
des visibles, nombre de visibles), B contre test et V contre test. Léger (moins de 1 Go).
"""

import numpy as np
import polars as pl

from banc import cache, depot_final, signaux

s = cache.charger()
ep_v = s.annee["epoque_validation"].to_numpy()
ep_t = s.annee["epoque_test"].to_numpy()


def resume_actuel(indptr, indices, epoque):
    lignes = []
    for i in range(len(indptr) - 1):
        x = epoque[indices[indptr[i] : indptr[i + 1]]]
        x = x[np.isfinite(x)]
        if len(x):
            q1, med, q3 = np.percentile(x, [25, 50, 75])
            lignes.append((i, len(x), med, x.min(), x.max(), q1, q3, x.std()))
    return pl.DataFrame(
        lignes,
        schema=["playlist_idx", "ep_n", "ep_med", "ep_min", "ep_max", "ep_q1", "ep_q3", "ep_std"],
        orient="row",
    )


tables = {}
for nom in ("V", "B", "V2", "test"):
    if nom == "test":
        ptr, ind, sc = (
            np.asarray(s.test_indptr),
            np.asarray(s.test_indices),
            s.test["scenario"].to_numpy(),
        )
        actuel = resume_actuel(ptr, ind, ep_t)
    else:
        d = cache.charger_decoupe(nom)
        ptr, ind, sc = np.asarray(d.visibles_indptr), np.asarray(d.visibles_indices), d.scenario
        actuel = resume_actuel(ptr, ind, ep_v)
    corrige = signaux.epoque_des_visibles(nom).filter(pl.col("ep_n") > 0)
    scen = pl.DataFrame({"playlist_idx": np.arange(len(sc), dtype=np.int32), "scenario": sc})
    tables[nom] = {
        "actuel": actuel.with_columns(pl.col("playlist_idx").cast(pl.Int32)).join(
            scen, on="playlist_idx"
        ),
        "corrige": corrige.join(scen, on="playlist_idx"),
    }


def ic(x):
    x = np.asarray(x, float)
    return f"{x.mean():.3f} ± {1.96 * x.std() / np.sqrt(len(x)):.3f}"


print("=== Époque médiane des graines, moyenne par jeu (IC à 95 %)")
for version in ("actuel", "corrige"):
    print(f"-- {version}")
    for scen in ("titre_10", "titre_1", "5_morceaux", "10_morceaux", "titre_25_hasard", None):
        morceaux = []
        for nom in ("test", "V", "V2", "B"):
            t = tables[nom][version]
            t = t if scen is None else t.filter(pl.col("scenario") == scen)
            morceaux.append(f"{nom} {ic(t['ep_med'].to_numpy())}")
        print(f"   {scen or 'TOUS':<17} " + " | ".join(morceaux))

print(
    "\n=== Validation adverse au niveau des playlists (variables d'époque des graines + nombre de visibles)"
)
for version in ("actuel", "corrige"):
    for nom in ("B", "V"):
        a = tables[nom][version].drop("scenario")
        b = tables["test"][version].drop("scenario")
        r = depot_final.adverse(a, b)
        tete = ", ".join(f"{x['variable']} {x['auc_seule']:.3f}" for x in r["variables"][:3])
        print(
            f"{version:<8} {nom} contre test : AUC {r['auc']:.4f} ({a.height} / {b.height} playlists) ; tête : {tete}"
        )

print(
    "\n=== Même mesure avec UNE colonne pour tous : `epoque_validation` aussi pour les graines du test"
)
ptr, ind = np.asarray(s.test_indptr), np.asarray(s.test_indices)
test_unique = resume_actuel(ptr, ind, ep_v).with_columns(pl.col("playlist_idx").cast(pl.Int32))
for nom in ("B", "V"):
    r = depot_final.adverse(tables[nom]["actuel"].drop("scenario"), test_unique)
    tete = ", ".join(f"{x['variable']} {x['auc_seule']:.3f}" for x in r["variables"][:3])
    print(f"colonne unique  {nom} contre test : AUC {r['auc']:.4f} ; tête : {tete}")
t = test_unique.join(
    pl.DataFrame(
        {
            "playlist_idx": np.arange(len(s.test), dtype=np.int32),
            "scenario": s.test["scenario"].to_numpy(),
        }
    ),
    on="playlist_idx",
)
print(
    "époque médiane des graines du test avec la colonne unique : titre_10",
    ic(t.filter(pl.col("scenario") == "titre_10")["ep_med"].to_numpy()),
    "| TOUS",
    ic(t["ep_med"].to_numpy()),
)
ok = np.isfinite(ep_v) & np.isfinite(ep_t)
for nom, garde in (
    ("tous les morceaux", ok),
    ("graines du test", np.isin(np.arange(len(ep_v)), ind) & ok),
):
    print(
        f"epoque_test − epoque_validation sur {nom} : moyenne {np.mean(ep_t[garde] - ep_v[garde]):+.3f} an, "
        f"médiane {np.median(ep_t[garde] - ep_v[garde]):+.3f}, part à plus de 5 ans d'écart {100 * np.mean(np.abs(ep_t[garde] - ep_v[garde]) > 5):.1f} %"
    )
