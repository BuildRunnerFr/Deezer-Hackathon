"""L'époque d'une playlist : année estimée, règle « rien de postérieur », succès de la cohorte.

    python -X utf8 scripts/epoque.py [nombre de playlists de V, 1000 par défaut]

Même échantillon et même union de candidats que `signaux_audio_recence.py` (graine 17).
1. Couverture : part des couples (playlist, candidat) dont le candidat a une année estimée.
2. AUC de « écart d'année entre le candidat et la médiane des visibles ».
3. Règle « rien de postérieur à la playlist » : on retire les candidats dont l'année dépasse la
   plus récente des visibles de plus d'un an ; combien de non-cachés partent, combien de cachés ?
4. Source « succès de la cohorte » : les morceaux les plus fréquents des playlists du même marché
   et de la même année (à un an près) ; ses cachés HORS de l'union des sept sources.
Tout est compté sur la vue des générateurs (aucun morceau caché n'est lu). Aucun modèle entraîné.
"""

import sys
import time

import numpy as np
import polars as pl
from scipy.stats import spearmanr

from banc import cache, ressources
from banc.depot_final import auc
from banc.titres import familles, marche

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
SOURCES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album"]
K_COHORTE = 300
debut = time.perf_counter()


def dire(message):
    print(f"[{time.perf_counter() - debut:5.0f} s] {message}", flush=True)


place = ressources.reserver(
    "lourd", 2.5, "époque : année estimée et cohorte", "socle", attendre_s=3600, marge_go=0.4
)
place.__enter__()
try:
    s = cache.charger()
    v = cache.charger_decoupe("V")
    g = cache.charger_generateurs()
    annee = s.annee["annee_validation"].to_numpy().astype(np.int32)
    directe = s.annee["directe_validation"].to_numpy()
    rng = np.random.default_rng(17)
    lot = np.sort(rng.choice(np.flatnonzero(np.diff(v.visibles_indptr) > 0), N, replace=False))
    tables = [
        pl.read_parquet(
            cache.RACINE / "candidats" / "V" / f"{src}.parquet",
            columns=["playlist_idx", "track_idx"],
        ).filter(pl.col("playlist_idx").is_in(lot.tolist()))
        for src in SOURCES
    ]
    union = pl.concat(tables).unique().sort(["playlist_idx", "track_idx"])
    p_union = union["playlist_idx"].to_numpy().astype(np.int64)
    t_union = union["track_idx"].to_numpy().astype(np.int64)
    bornes = np.searchsorted(p_union, np.r_[lot, lot[-1] + 1])
    cache_ = np.zeros(len(t_union), dtype=bool)
    for k, i in enumerate(lot):
        cache_[bornes[k] : bornes[k + 1]] = np.isin(
            t_union[bornes[k] : bornes[k + 1]], v.masques(i)
        )
    k_ligne = np.repeat(np.arange(N), np.diff(bornes))
    scenarios = v.scenario[lot]
    dire(f"{N} playlists, {len(t_union)} couples, {int(cache_.sum())} cachés dans l'union")

    # ---------------------------------------------------------------- 1. couverture
    a_union = annee[t_union]
    print("\n=== 1. Couverture de l'année estimée (vue des générateurs)")
    frequence = g.nb_playlists_par_morceau()
    occurrences = frequence.astype(np.int64)
    print(
        f"morceaux datés : {int((annee > 0).sum())} dont {int(directe.sum())} directement ; "
        f"part des occurrences de la vue : {100 * occurrences[annee > 0].sum() / occurrences.sum():.1f} % "
        f"(directement : {100 * occurrences[directe].sum() / occurrences.sum():.1f} %)"
    )
    print(
        f"couples avec année : cachés {100 * (a_union[cache_] > 0).mean():.1f} %, "
        f"autres candidats {100 * (a_union[~cache_] > 0).mean():.1f} % ; "
        f"datés directement : cachés {100 * directe[t_union][cache_].mean():.1f} %, "
        f"autres {100 * directe[t_union][~cache_].mean():.1f} %"
    )
    tous_caches = np.concatenate([v.masques(i) for i in lot])
    print(
        f"tous les morceaux cachés (dans l'union ou non) : {100 * (annee[tous_caches] > 0).mean():.1f} % datés"
    )

    # ---------------------------------------------------------------- 2. écart d'année
    med_vis, max_vis, med_cache, nb_dates = (np.full(N, np.nan) for _ in range(4))
    for k, i in enumerate(lot):
        y = annee[v.visibles(i)]
        y = y[y > 0]
        nb_dates[k] = len(y)
        if len(y):
            med_vis[k], max_vis[k] = np.median(y), y.max()
        h = annee[v.masques(i)]
        h = h[h > 0]
        if len(h) >= 5:
            med_cache[k] = np.median(h)
    print("\n=== 2. L'année des visibles annonce-t-elle celle des cachés ?")
    print(
        f"playlists avec au moins un visible daté : {100 * np.isfinite(med_vis).mean():.1f} % ; "
        f"visibles datés par playlist (médiane) : {int(np.median(nb_dates))}"
    )
    ok = np.isfinite(med_vis) & np.isfinite(med_cache)
    print(
        f"corrélation année médiane des visibles / des cachés : Pearson "
        f"{np.corrcoef(med_vis[ok], med_cache[ok])[0, 1]:.3f}, de rangs "
        f"{spearmanr(med_vis[ok], med_cache[ok]).statistic:.3f} ({int(ok.sum())} playlists)"
    )
    ecart = np.where(
        (a_union > 0) & np.isfinite(med_vis[k_ligne]), -np.abs(a_union - med_vis[k_ligne]), np.nan
    )
    print(
        f"{'scénario':<17}{'playlists':>10}{'AUC globale':>13}{'par playlist':>14}{'couples notés':>15}"
    )
    for nom in [*dict.fromkeys(scenarios.tolist()), "TOUS"]:
        choix_pl = np.ones(N, dtype=bool) if nom == "TOUS" else scenarios == nom
        choix = choix_pl[k_ligne] & np.isfinite(ecart)
        locales = []
        for k in np.flatnonzero(choix_pl):
            x, y = ecart[bornes[k] : bornes[k + 1]], cache_[bornes[k] : bornes[k + 1]]
            d = np.isfinite(x)
            if y[d].any() and (~y[d]).any():
                locales.append(auc(x[d], y[d]))
        print(
            f"{nom:<17}{int(choix_pl.sum()):>10}{auc(ecart[choix], cache_[choix]):>13.3f}"
            f"{np.mean(locales):>14.3f}{100 * choix.sum() / choix_pl[k_ligne].sum():>14.1f}%"
        )

    # ---------------------------------------------------------------- 3. rien de postérieur
    print(
        "\n=== 3. Règle « rien de postérieur à la playlist » : on retire les candidats dont l'année "
        "dépasse la plus récente des visibles de plus de M ans"
    )
    print(
        f"{'marge M':<9}{'visibles datés ≥':>17}{'non-cachés retirés':>20}{'cachés perdus':>15}"
        f"{'rapport':>9}{'  (en part de TOUS les couples de l union)'}"
    )
    for minimum in (1, 3, 5):
        for marge in (0, 1, 2, 3):
            applicable = (nb_dates[k_ligne] >= minimum) & (a_union > 0)
            retire = applicable & (a_union > max_vis[k_ligne] + marge)
            perdus, ecartes = retire[cache_].mean(), retire[~cache_].mean()
            print(
                f"{marge:<9}{minimum:>17}{100 * ecartes:>19.2f}%{100 * perdus:>14.2f}%"
                f"{ecartes / max(perdus, 1e-9):>9.1f}"
            )
    for nom in dict.fromkeys(scenarios.tolist()):
        choix = (scenarios == nom)[k_ligne]
        retire = choix & (nb_dates[k_ligne] >= 3) & (a_union > 0) & (a_union > max_vis[k_ligne] + 1)
        print(
            f"  {nom:<16} (marge 1, ≥ 3 visibles datés) : non-cachés retirés "
            f"{100 * retire[~cache_ & choix].sum() / max((~cache_ & choix).sum(), 1):.2f} %, cachés perdus "
            f"{100 * retire[cache_ & choix].sum() / max((cache_ & choix).sum(), 1):.2f} %"
        )
    apres = [
        (annee[v.masques(i)][annee[v.masques(i)] > 0] > max_vis[k] + 1).mean()
        for k, i in enumerate(lot)
        if nb_dates[k] >= 3 and (annee[v.masques(i)] > 0).any()
    ]
    print(
        f"sur TOUS les cachés datés (pas seulement l'union) : {100 * np.mean(apres):.2f} % sont postérieurs "
        f"de plus d'un an à la plus récente des visibles"
    )

    # ---------------------------------------------------------------- 4. succès de la cohorte
    dire("marchés (code de la session Titres) et année de chaque playlist de la vue")
    vue = familles.vue_validation(s, g)
    grille = familles.construire_grille(vue)
    parts_morceaux, parts_playlists = marche.propager(vue, marche.marche_des_graines(grille))
    marche_playlist = parts_playlists.argmax(axis=1).astype(np.int8)
    del parts_playlists, vue, grille
    ind, ptr = np.asarray(g.indices), np.asarray(g.indptr)
    longueur = np.diff(ptr)
    a_occ = annee[ind]
    datee = (a_occ > 0).astype(np.int64)
    pleines = longueur > 0
    somme = np.zeros(len(longueur))
    nombre = np.zeros(len(longueur))
    somme[pleines] = np.add.reduceat(
        np.where(a_occ > 0, a_occ, 0).astype(np.float64), ptr[:-1][pleines]
    )
    nombre[pleines] = np.add.reduceat(datee, ptr[:-1][pleines])
    annee_playlist = np.where(nombre >= 5, np.round(somme / np.maximum(nombre, 1)), 0).astype(
        np.int16
    )
    entieres = np.asarray(g.role) == 0  # la cohorte ne compte que les playlists entières de A
    dire(
        f"{int((annee_playlist > 0).sum())} playlists de la vue ont une année (≥ 5 morceaux datés) ; "
        f"marchés : {dict(zip(marche.MARCHES, np.bincount(marche_playlist, minlength=5).tolist(), strict=True))}"
    )
    cle_playlist = np.where(
        entieres & (annee_playlist > 0),
        marche_playlist.astype(np.int32) * 10000 + annee_playlist,
        -1,
    )
    cle_occ = np.repeat(cle_playlist, longueur)
    tops = {}

    def succes(m: int, y: int) -> np.ndarray:
        if (m, y) not in tops:
            dans = (cle_occ >= m * 10000 + y - 1) & (cle_occ <= m * 10000 + y + 1)
            comptes = np.bincount(ind[dans], minlength=s.n_morceaux)
            tops[(m, y)] = np.argsort(-comptes, kind="stable")[: K_COHORTE + 30]
        return tops[(m, y)]

    print(
        "\n=== 4. Source « succès de la cohorte » (même marché, même année à un an près, playlists de A)"
    )
    total_caches = hors_union_300 = hors_union_100 = dans_300 = sans_cohorte = 0
    par_scenario = {}
    for k, i in enumerate(lot):
        caches = v.masques(i)
        total_caches += len(caches)
        if not np.isfinite(med_vis[k]) or nb_dates[k] < 3:
            sans_cohorte += 1
            continue
        m, _ = marche.marche_d_une_selection(parts_morceaux, v.visibles(i))
        top = succes(m, int(round(med_vis[k])))
        top = top[~np.isin(top, v.visibles(i))][:K_COHORTE]
        trouves = np.isin(caches, top)
        dans_union = np.isin(caches, t_union[bornes[k] : bornes[k + 1]])
        dans_300 += trouves.sum()
        hors_union_300 += (trouves & ~dans_union).sum()
        hors_union_100 += (np.isin(caches, top[:100]) & ~dans_union).sum()
        a = par_scenario.setdefault(scenarios[k], [0, 0, 0])
        a[0] += len(caches)
        a[1] += trouves.sum()
        a[2] += (trouves & ~dans_union).sum()
    couverts_union = int(cache_.sum())
    print(f"playlists sans cohorte (moins de 3 visibles datés) : {sans_cohorte} sur {N}")
    print(
        f"cachés au total : {total_caches} ; dans l'union des 7 sources : {couverts_union} "
        f"({100 * couverts_union / total_caches:.2f} %)"
    )
    print(
        f"cachés dans les {K_COHORTE} succès de la cohorte : {int(dans_300)} ({100 * dans_300 / total_caches:.2f} %)"
    )
    print(
        f"dont HORS de l'union : {int(hors_union_300)} = +{100 * hors_union_300 / total_caches:.2f} point "
        f"de plafond avec 300 candidats ; +{100 * hors_union_100 / total_caches:.2f} point avec 100"
    )
    for nom, (n, t, h) in par_scenario.items():
        print(
            f"  {nom:<16} cachés {n:>6}, dans la cohorte {100 * t / n:5.2f} %, hors union +{100 * h / n:.2f} point"
        )
    dire("fin")
finally:
    place.__exit__(None, None, None)
