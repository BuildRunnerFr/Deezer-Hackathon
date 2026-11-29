"""Récence, année, époque : quelle version donner au test pour qu'il ressemble à V ? Depuis track2/ :

    python -X utf8 scripts/adverse_signaux.py [lignes par côté, 100000 par défaut]

On part des tables `d12` de l'arbitre (V pair + impair contre test), restreintes aux 88 variables
de son modèle. On recalcule `g_rec`, `g_rec_ecart` (récence du candidat, écart à la médiane des
visibles) et `g_annee_ecart` (année du candidat − année la plus récente des visibles) avec
plusieurs versions des colonnes par morceau, la validation adverse dit laquelle rend le test
indiscernable de V. Lecture seule ; rien n'est écrit chez l'arbitre.
"""

import json
import sys

import numpy as np
import polars as pl

from banc import cache, candidats, depot_final, signaux

N = int(sys.argv[1]) if len(sys.argv) > 1 else 100_000
T = cache.RACINE / "arbitre" / "table"
modele = json.loads(
    (cache.RACINE / "arbitre" / "modeles" / "arbitre-d12.json").read_text(encoding="utf-8")
)
colonnes = modele["colonnes"]
v_table, _ = depot_final.lire_table(f"{T / 'V' / 'd12_pair'}+{T / 'V' / 'd12_impair'}", N)
t_table, _ = depot_final.lire_table(T / "test" / "d12", N)
v_table = v_table.select(["playlist_idx", "track_idx", *colonnes])
t_table = t_table.select(["playlist_idx", "track_idx", *colonnes])
s = cache.charger()
d = s.dossier
rec = pl.read_parquet(d / "recence.parquet")
annee = pl.read_parquet(d / "annee.parquet")
col = {nom: rec[nom].to_numpy().astype(np.float32) for nom in rec.columns}
for nom in ("annee_validation", "annee_test"):
    a = annee[nom].to_numpy().astype(np.float32)
    a[a < 0] = np.nan
    col[nom] = a
for nom in ("epoque_validation", "epoque_test"):
    col[nom] = annee[nom].to_numpy().astype(np.float32)

# Récence « sur une même grille » : les tranches de fréquence sont prises sur le compte rapporté
# au total de la vue (un compte de 10 dans une vue 9 % plus petite vaut 10,9 dans la grande).
pop = s.morceaux["popularity_rank"].to_numpy()
vue_v = cache.charger_generateurs().nb_playlists_par_morceau().astype(np.float64)
complet = s.morceaux["nb_playlists"].to_numpy().astype(np.float64)
complet_test = complet + np.bincount(np.asarray(s.test_indices), minlength=s.n_morceaux)
reference = vue_v.sum()


def recence_grille(comptes):
    return signaux.recence(pop, comptes * (reference / comptes.sum()))


col["recence_grille_validation"] = recence_grille(vue_v)
col["recence_grille_test"] = recence_grille(complet_test)


def visibles(nom):
    e = candidats.entree(nom)
    return np.asarray(e.visibles_indptr), np.asarray(e.visibles_indices)


VIS = {"V": visibles("V"), "test": visibles("test")}


def signaux_de(table, jeu, rec_col, annee_col):
    """Recalcule g_rec, g_rec_ecart, g_annee_ecart pour une table avec les colonnes données."""
    ptr, ind = VIS[jeu]
    p = table["playlist_idx"].to_numpy()
    t = table["track_idx"].to_numpy()
    r, a = col[rec_col], col[annee_col]
    uniques, local = np.unique(p, return_inverse=True)
    mediane = np.array(
        [
            np.nanmedian(r[ind[ptr[i] : ptr[i + 1]]]) if ptr[i + 1] > ptr[i] else np.nan
            for i in uniques
        ]
    )
    recente = np.array(
        [
            np.nanmax(a[ind[ptr[i] : ptr[i + 1]]])
            if np.isfinite(a[ind[ptr[i] : ptr[i + 1]]]).any()
            else np.nan
            for i in uniques
        ]
    )
    return table.with_columns(
        pl.Series("g_rec", r[t]),
        pl.Series("g_rec_ecart", np.abs(r[t] - mediane[local]).astype(np.float32)),
        pl.Series("g_annee_ecart", (a[t] - recente[local]).astype(np.float32)),
    )


# Contrôle : quelle version la table de l'arbitre contient-elle déjà ?
for jeu, table in (("V", v_table), ("test", t_table)):
    t = table["track_idx"].to_numpy()
    g = table["g_rec"].to_numpy()
    ok = np.isfinite(g)
    for nom in ("recence_validation", "recence_test"):
        print(
            f"table {jeu} : g_rec égal à {nom} pour {100 * np.isclose(g[ok], col[nom][t][ok]).mean():.1f} % des lignes"
        )


def mesurer(nom, v, t):
    r = depot_final.adverse(
        v.drop(["playlist_idx", "track_idx"]), t.drop(["playlist_idx", "track_idx"])
    )
    seules = {x["variable"]: x["auc_seule"] for x in r["variables"]}
    gain = {x["variable"]: x["part_du_gain"] for x in r["variables"]}
    tete = ", ".join(f"{x['variable']} {x['auc_seule']:.3f}" for x in r["variables"][:3])
    print(
        f"{nom:<58} AUC {r['auc']:.4f} | g_rec seule {seules['g_rec']:.3f} ({100 * gain['g_rec']:.0f} % du gain), "
        f"g_annee_ecart seule {seules['g_annee_ecart']:.3f} | tête : {tete}"
    )


print(f"\n=== Validation adverse V contre test, 88 variables du modèle d12, {N} lignes par côté")
mesurer("tables telles quelles", v_table, t_table)
variantes = [
    (
        "récence validation / test (l'ancienne erreur)",
        "recence_validation",
        "recence_test",
        "annee_validation",
        "annee_test",
    ),
    (
        "récence validation des deux côtés (version actuelle de l'arbitre)",
        "recence_validation",
        "recence_validation",
        "annee_validation",
        "annee_test",
    ),
    (
        "récence COMMUNE des deux côtés (livrée), année validation / test",
        "recence_commune",
        "recence_commune",
        "annee_validation",
        "annee_test",
    ),
    (
        "récence COMMUNE des deux côtés, époque validation / test",
        "recence_commune",
        "recence_commune",
        "epoque_validation",
        "epoque_test",
    ),
]
for nom, rv, rt, av, at in variantes:
    mesurer(nom, signaux_de(v_table, "V", rv, av), signaux_de(t_table, "test", rt, at))
sans = ["g_rec", "g_rec_ecart", "g_annee_ecart"]
r = depot_final.adverse(
    v_table.drop(["playlist_idx", "track_idx", *sans]),
    t_table.drop(["playlist_idx", "track_idx", *sans]),
)
print(
    f"{'sans les trois variables (repère)':<58} AUC {r['auc']:.4f} | tête : "
    + ", ".join(f"{x['variable']} {x['auc_seule']:.3f}" for x in r["variables"][:3])
)
print("\nCorrélations entre versions (morceaux définis des deux côtés) :")
for a, b in (
    ("recence_validation", "recence_test"),
    ("recence_grille_validation", "recence_grille_test"),
    ("annee_validation", "annee_test"),
    ("epoque_validation", "epoque_test"),
):
    ok = np.isfinite(col[a]) & np.isfinite(col[b])
    print(
        f"  {a} / {b} : {np.corrcoef(col[a][ok], col[b][ok])[0, 1]:.4f} ; écart absolu médian {np.median(np.abs(col[a][ok] - col[b][ok])):.4f}"
    )
