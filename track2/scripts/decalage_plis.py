"""Les variables d'un pli B2 ressemblent-elles à celles du test ? Depuis track2/ :

    python -X utf8 scripts/decalage_plis.py [playlists par jeu, 2000 par défaut]

Une source simple (« voisins » : les 100 playlists de la vue qui partagent le plus de morceaux
visibles, pondération IDF, la playlist elle-même exclue) est calculée de la même façon pour :
  - B      : vue commune (A entier + visibles de B, V, V2 ; −8,7 % d'occurrences) ;
  - B2a    : sa vue de pli (tout l'entraînement moins ses seuls cachés ; −6,3 %) ;
  - B2a-1  : le même pli dans une vue unique pour les 4 plis (−25 %), la variante écartée ;
  - test   : tout l'entraînement (la vue du dépôt).
Pour chaque couple (playlist, candidat) : rang, score, score / score du 1er, score / score du
50e, log de la fréquence du candidat dans la vue, nombre de voisines qui le contiennent, nombre
de visibles. Puis validation adverse (`banc.depot_final.adverse`) de chaque jeu contre le test :
AUC 0,5 = indiscernable. Aucun modèle de recommandation n'est entraîné.
"""

import sys
import time

import numpy as np
import polars as pl
from scipy import sparse

from banc import cache, depot_final, ressources

N = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
K, CANDIDATS = 100, 300
debut = time.perf_counter()


def dire(message):
    print(f"[{time.perf_counter() - debut:5.0f} s] {message}", flush=True)


def source_simple(indptr, indices, n_morceaux, visibles, propres, scenarios):
    """Table de variables de la source « voisins » pour une liste de playlists à compléter.

    Les similarités se calculent par produit creux par paquets ; le vote des 100 voisines se
    fait en numpy (concaténation de leurs morceaux, puis comptes pondérés), sans matrice.
    """
    n_vue = len(indptr) - 1
    comptes = np.bincount(indices, minlength=n_morceaux)
    idf = np.log(n_vue / np.maximum(comptes, 1)).astype(np.float32)
    x = sparse.csr_matrix(
        (np.ones(len(indices), dtype=np.float32), indices, indptr), shape=(n_vue, n_morceaux)
    )
    xt = x.T.tocsr()
    del x
    longueurs = np.diff(indptr)
    lignes = []
    for depart in range(0, len(visibles), 250):
        bloc = visibles[depart : depart + 250]
        tailles = np.array([len(v) for v in bloc])
        cols = np.concatenate(bloc)
        q = sparse.csr_matrix(
            (idf[cols], cols, np.r_[0, np.cumsum(tailles)]), shape=(len(bloc), n_morceaux)
        )
        sims = (q @ xt).tocsr()
        for k in range(len(bloc)):
            i = depart + k
            p = sims.indices[sims.indptr[k] : sims.indptr[k + 1]]
            s = sims.data[sims.indptr[k] : sims.indptr[k + 1]]
            garde = p != propres[i]
            p, s = p[garde], s[garde]
            if len(p) > K:
                choix = np.argpartition(-s, K)[:K]
                p, s = p[choix], s[choix]
            if len(p) == 0:
                continue
            morceaux = np.concatenate([indices[indptr[j] : indptr[j + 1]] for j in p])
            poids = np.repeat(s, longueurs[p])
            t, inverse = np.unique(morceaux, return_inverse=True)
            score = np.bincount(inverse, weights=poids)
            nb_votes = np.bincount(inverse)
            hors = ~np.isin(t, bloc[k])
            t, score, nb_votes = t[hors], score[hors], nb_votes[hors]
            if len(t) == 0:
                continue
            ordre = np.lexsort((t, -score))[:CANDIDATS]
            t, score, nb_votes = t[ordre], score[ordre], nb_votes[ordre]
            lignes.append(
                pl.DataFrame(
                    {
                        "playlist_idx": np.full(len(t), i, dtype=np.int32),
                        "rang": np.arange(1, len(t) + 1, dtype=np.float32),
                        "score": score.astype(np.float32),
                        "rapport_1er": (score / score[0]).astype(np.float32),
                        "rapport_50e": (score / score[min(49, len(score) - 1)]).astype(np.float32),
                        "freq": np.log1p(comptes[t]).astype(np.float32),
                        "nb_voisines": nb_votes.astype(np.float32),
                        "nb_visibles": np.full(len(t), len(bloc[k]), dtype=np.float32),
                        "scenario_hasard": np.full(
                            len(t), float(scenarios[i] == "titre_25_hasard"), dtype=np.float32
                        ),
                    }
                )
            )
    del xt
    return pl.concat(lignes)


def reference_n(tables):
    return tables["test (tout l'entraînement)"].height


def echantillon(d, n, graine):
    rng = np.random.default_rng(graine)
    utiles = np.flatnonzero(np.diff(d.visibles_indptr) > 0)
    choix = np.sort(rng.choice(utiles, min(n, len(utiles)), replace=False))
    return choix, [np.asarray(d.visibles(i)) for i in choix]


place = ressources.reserver(
    "lourd", 2.5, "décalage des plis B2 (mesure)", "socle", attendre_s=3600, marge_go=0.4
)
place.__enter__()
try:
    s = cache.charger()
    n_m = s.n_morceaux
    tables = {}

    b = cache.charger_decoupe("B")
    choix, vis = echantillon(b, N, 1)
    g = cache.charger_generateurs()
    tables["B (vue commune)"] = source_simple(
        np.asarray(g.indptr), np.asarray(g.indices), n_m, vis, b.lignes[choix], b.scenario[choix]
    )
    dire(f"B : {tables['B (vue commune)'].height} couples")

    pli = cache.charger_decoupe("B2a")
    choix, vis = echantillon(pli, N, 2)
    g = cache.charger_generateurs(decoupe="B2a")
    tables["B2a (vue du pli)"] = source_simple(
        np.asarray(g.indptr),
        np.asarray(g.indices),
        n_m,
        vis,
        pli.lignes[choix],
        pli.scenario[choix],
    )
    dire(f"B2a dans sa vue : {tables['B2a (vue du pli)'].height} couples")
    del g

    # Variante écartée : une vue unique sans les cachés des quatre plis.
    indptr, indices = np.asarray(s.train_indptr), np.asarray(s.train_indices)
    garde = np.ones(len(indices), dtype=bool)
    longueurs = np.diff(indptr).copy()
    for nom in cache.plis("B2"):
        d = cache.charger_decoupe(nom)
        vp, vi = np.asarray(d.visibles_indptr), np.asarray(d.visibles_indices)
        for k, ligne in enumerate(np.asarray(d.lignes)):
            a, z = int(indptr[ligne]), int(indptr[ligne + 1])
            garde[a:z] = np.isin(indices[a:z], vi[vp[k] : vp[k + 1]])
        longueurs[d.lignes] = np.diff(vp)
    unique_indptr = np.r_[0, np.cumsum(longueurs)]
    unique_indices = indices[garde]
    dire(
        f"vue unique des 4 plis : {len(unique_indices)} occurrences ({100 * (1 - len(unique_indices) / len(indices)):.1f} % de moins que le train)"
    )
    tables["B2a (vue unique des 4 plis)"] = source_simple(
        unique_indptr, unique_indices, n_m, vis, pli.lignes[choix], pli.scenario[choix]
    )
    del unique_indices, garde

    test = s.test
    rng = np.random.default_rng(3)
    t_ptr, t_ind = np.asarray(s.test_indptr), np.asarray(s.test_indices)
    utiles = np.flatnonzero(np.diff(t_ptr) > 0)
    choix = np.sort(rng.choice(utiles, min(N, len(utiles)), replace=False))
    vis = [t_ind[t_ptr[i] : t_ptr[i + 1]] for i in choix]
    tables["test (tout l'entraînement)"] = source_simple(
        indptr, indices, n_m, vis, np.full(len(choix), -1), test["scenario"].to_numpy()[choix]
    )
    dire(f"test : {reference_n(tables)} couples")

    reference = tables["test (tout l'entraînement)"]
    print(
        f"\n=== Validation adverse de chaque jeu contre le test ({N} playlists par jeu, source « voisins » simple)"
    )
    for nom in ("B (vue commune)", "B2a (vue du pli)", "B2a (vue unique des 4 plis)"):
        r = depot_final.adverse(
            tables[nom].sample(min(200_000, tables[nom].height), seed=0),
            reference.sample(min(200_000, reference.height), seed=0),
        )
        trois = ", ".join(f"{v['variable']} {v['auc_seule']:.3f}" for v in r["variables"][:3])
        print(f"{nom:<30} AUC {r['auc']:.4f}   variables qui trahissent le plus : {trois}")
    print("\nMoyennes par jeu :")
    colonnes = ["score", "rapport_1er", "rapport_50e", "freq", "nb_voisines"]
    print(f"{'jeu':<30}" + "".join(f"{c:>14}" for c in colonnes))
    for nom, table in tables.items():
        print(f"{nom:<30}" + "".join(f"{table[c].mean():>14.4f}" for c in colonnes))
    dire("fin")
finally:
    place.__exit__(None, None, None)
