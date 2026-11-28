"""Les playlists à beaucoup de fans sont-elles de meilleures voisines ? Depuis track2/ :

    python -X utf8 scripts/voisines_favoris.py [nombre de playlists de V, 1000 par défaut]

Pour chaque playlist de l'échantillon (graine 17), ses 100 voisines sont les playlists entières de
A qui partagent le plus de morceaux visibles (somme des IDF). Deux mesures :
1. la justesse d'une voisine = part de ses morceaux (hors visibles) qui sont des morceaux cachés ;
   comparée selon son nombre de fans, à l'intérieur d'une même playlist à compléter ;
2. le vote : chaque voisine vote pour ses morceaux avec le poids `ressemblance × fans^β` ;
   score des 50 premiers pour β = 0 (les fans ne comptent pas) et β > 0, écart avec intervalle.
Vue des générateurs seulement (aucun morceau caché lu). Aucun modèle entraîné.
"""

import sys
import time

import numpy as np
from scipy import sparse

from banc import cache, comparer, ressources

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
K = 100
BETAS = (0.0, 0.1, 0.25, 0.5)
debut = time.perf_counter()


def dire(message):
    print(f"[{time.perf_counter() - debut:5.0f} s] {message}", flush=True)


place = ressources.reserver(
    "lourd", 2.0, "voisines et favoris", "socle", attendre_s=3600, marge_go=0.4
)
place.__enter__()
try:
    s = cache.charger()
    v = cache.charger_decoupe("V")
    g = cache.charger_generateurs()
    ind, ptr = np.asarray(g.indices), np.asarray(g.indptr)
    n_playlists = len(ptr) - 1
    favoris = s.playlists["nb_favorites"].to_numpy()
    entiere = np.asarray(g.role) == 0
    frequence = g.nb_playlists_par_morceau()
    idf = np.log(n_playlists / np.maximum(frequence, 1)).astype(np.float32)
    x = sparse.csr_matrix(
        (np.ones(len(ind), dtype=np.int8), ind, ptr), shape=(n_playlists, s.n_morceaux)
    )
    xt = x.T.tocsr()
    rng = np.random.default_rng(17)
    lot = np.sort(rng.choice(np.flatnonzero(np.diff(v.visibles_indptr) > 0), N, replace=False))
    dire(
        f"matrices prêtes ; part de playlists à 100 fans ou plus : {100 * (favoris >= 100).mean():.2f} %, "
        f"à 10 ou plus : {100 * (favoris >= 10).mean():.2f} %, à un seul fan : {100 * (favoris == 1).mean():.1f} %"
    )

    TRANCHES = ((1, 1), (2, 9), (10, 99), (100, 10**9))
    justesse = {t: [] for t in TRANCHES}  # moyenne par playlist à compléter, pour chaque tranche
    ressemblance = {t: [] for t in TRANCHES}
    apparies = {t: [] for t in TRANCHES[1:]}  # écart à la tranche « 1 fan » dans la même playlist
    predictions = {b: np.full((N, 50), -1, dtype=np.int64) for b in BETAS}
    populaires = np.argsort(-frequence, kind="stable")[:200]
    for depart in range(0, N, 200):
        bloc = lot[depart : depart + 200]
        visibles = [v.visibles(i) for i in bloc]
        tailles = np.array([len(a) for a in visibles])
        cols = np.concatenate(visibles)
        q = sparse.csr_matrix(
            (idf[cols], cols, np.concatenate([[0], np.cumsum(tailles)])),
            shape=(len(bloc), s.n_morceaux),
        )
        scores = (q @ xt).tocsr()
        for k, i in enumerate(bloc):
            proches = scores.indices[scores.indptr[k] : scores.indptr[k + 1]]
            valeurs = scores.data[scores.indptr[k] : scores.indptr[k + 1]]
            garde = entiere[proches]
            proches, valeurs = proches[garde], valeurs[garde]
            if len(proches) > K:
                choix = np.argpartition(-valeurs, K)[:K]
                proches, valeurs = proches[choix], valeurs[choix]
            caches, vis = v.masques(i), visibles[k]
            just, fans = np.zeros(len(proches)), favoris[proches]
            votes = {b: {} for b in BETAS}
            for j, (p, sim) in enumerate(zip(proches, valeurs, strict=True)):
                morceaux = ind[ptr[p] : ptr[p + 1]]
                morceaux = morceaux[~np.isin(morceaux, vis)]
                if len(morceaux):
                    just[j] = np.isin(morceaux, caches).mean()
                for b in BETAS:
                    poids = float(sim) * float(fans[j]) ** b
                    table = votes[b]
                    for m in morceaux.tolist():
                        table[m] = table.get(m, 0.0) + poids
            moyennes = {}
            for t in TRANCHES:
                dans = (fans >= t[0]) & (fans <= t[1])
                if dans.any():
                    moyennes[t] = just[dans].mean()
                    justesse[t].append(moyennes[t])
                    ressemblance[t].append(valeurs[dans].mean())
            for t in TRANCHES[1:]:
                if t in moyennes and TRANCHES[0] in moyennes:
                    apparies[t].append(moyennes[t] - moyennes[TRANCHES[0]])
            for b in BETAS:
                classes = sorted(votes[b], key=lambda m: -votes[b][m])[:50]
                classes += [
                    m
                    for m in populaires.tolist()
                    if m not in votes[b] and m not in set(vis.tolist())
                ]
                predictions[b][depart + k] = classes[:50]
    dire("voisines et votes calculés")

    print(
        "\n=== 1. Justesse d'une voisine selon son nombre de fans (moyennes par playlist à compléter)"
    )
    print(
        f"{'fans de la voisine':<20}{'playlists':>10}{'justesse':>10}{'ressemblance':>14}"
        f"{'écart à « 1 fan », même playlist':>36}"
    )
    for t in TRANCHES:
        nom = (
            f"{t[0]}"
            if t[0] == t[1]
            else (f"{t[0]} et plus" if t[1] > 10**8 else f"{t[0]} à {t[1]}")
        )
        ligne = f"{nom:<20}{len(justesse[t]):>10}{100 * np.mean(justesse[t]):>9.2f}%{np.mean(ressemblance[t]):>14.2f}"
        if t in apparies and apparies[t]:
            e = np.array(apparies[t])
            tirages = [e[rng.integers(0, len(e), len(e))].mean() for _ in range(1000)]
            bas, haut = np.percentile(tirages, [2.5, 97.5])
            ligne += (
                f"{100 * e.mean():>+14.2f} pt [{100 * bas:+.2f} ; {100 * haut:+.2f}] sur {len(e)}"
            )
        print(ligne)

    print("\n=== 2. Vote des 100 voisines, poids = ressemblance × fans^β : score des 50 premiers")
    notes = {}
    bornes = np.concatenate([[0], np.cumsum([len(v.masques(i)) for i in lot])])
    verite = np.concatenate([v.masques(i) for i in lot])
    for b in BETAS:
        notes[b] = comparer.noter(predictions[b], bornes, verite)
        total = notes[b].score()
        ligne = f"β = {b:<5} score {total['score']:.4f}  NDCG {total['ndcg']:.4f}  Recall {total['recall']:.4f}"
        if b > 0:
            c = comparer.comparer(notes[0.0], notes[b], n_tirages=1000)
            e, bas, haut = c["ecart"]["score"]
            ligne += (
                f"   écart au vote sans fans : {e:+.4f} [{bas:+.4f} ; {haut:+.4f}] ({c['tranche']})"
            )
        print(ligne)
    dire("fin")
finally:
    place.__exit__(None, None, None)
