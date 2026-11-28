"""Radiographie des données à partir du socle en entiers (étape 2). Depuis track2/ :

    uv run python -X utf8 scripts/radiographie.py            # tous les blocs
    uv run python -X utf8 scripts/radiographie.py A04 A07    # quelques blocs

Chaque bloc imprime son code (la « requête ») puis ses résultats. Aucun modèle n'est entraîné.
Les blocs B* demandent les métadonnées (socle complet).
"""

import inspect
import sys
import time

import numpy as np
import polars as pl

from banc import cache
from banc.masquage import SCENARIOS

s = cache.charger()
indptr, indices = np.asarray(s.train_indptr), np.asarray(s.train_indices)
longueurs = np.diff(indptr)
N, M = s.n_playlists, s.n_morceaux_train
freq = np.bincount(indices, minlength=s.n_morceaux)  # nb de playlists du train par morceau
t_indptr, t_indices = np.asarray(s.test_indptr), np.asarray(s.test_indices)
t_scenario = s.test["scenario"].to_numpy()
t_nb = np.diff(t_indptr)
NOMS = [sc.nom for sc in SCENARIOS]
rng = np.random.default_rng(0)
pl.Config.set_tbl_rows(40)
pl.Config.set_fmt_str_lengths(40)
BLOCS = {}


def bloc(fonction):
    BLOCS[fonction.__name__] = fonction
    return fonction


def pct(x) -> str:
    return f"{100 * float(x):.2f} %"


def empreintes(ptr, ind, k):
    """Empreinte 64 bits des k premiers morceaux de chaque playlist d'au moins k morceaux."""
    lignes = np.flatnonzero(np.diff(ptr) >= k)
    debut = ptr[lignes].astype(np.int64)
    h = np.zeros(len(lignes), dtype=np.uint64)
    for j in range(k):
        h = h * np.uint64(1099511628211) + ind[debut + j].astype(np.uint64) + np.uint64(j + 1)
    return lignes, h


@bloc
def A01():
    """Tailles."""
    print("playlists lues / gardées :", s.infos["n_playlists_lues"], "/", N)
    print("morceaux distincts dans le train :", M, "| occurrences :", len(indices))
    print("morceaux connus au total (train + test + contrôles + métadonnées) :", s.n_morceaux)
    print("longueur moyenne :", round(len(indices) / N, 2))
    print("répétitions retirées dans les playlists :", s.infos["repetitions_retirees"])


@bloc
def A02():
    """Longueurs des playlists (morceaux distincts)."""
    print("déciles 0..100 :", np.percentile(longueurs, np.arange(0, 101, 10)).astype(int).tolist())
    print("centiles 1, 5, 95, 99 :", np.percentile(longueurs, [1, 5, 95, 99]).astype(int).tolist())
    for seuil in (6, 11, 26, 35, 51, 60, 110, 251):
        print(f"  au moins {seuil:>3} morceaux : {pct((longueurs >= seuil).mean())}")
    nb_tracks = s.playlists["nb_tracks"].to_numpy()
    print("nb_tracks : min", nb_tracks.min(), "max", nb_tracks.max())
    print("nb_tracks == longueur de la liste :", pct((nb_tracks == longueurs).mean()))
    ecart = longueurs - nb_tracks
    print(
        "liste plus longue que nb_tracks :",
        int((ecart > 0).sum()),
        "| plus courte :",
        int((ecart < 0).sum()),
    )
    print(
        "longueurs > 250 :",
        int((longueurs > 250).sum()),
        "| longueurs < 5 :",
        int((longueurs < 5).sum()),
    )
    print(
        "écarts (liste - nb_tracks), centiles 1/50/99 des cas différents :",
        np.percentile(ecart[ecart != 0], [1, 50, 99]).tolist(),
    )


@bloc
def A03():
    """Colonnes des playlists : favoris, artistes et albums distincts."""
    p = s.playlists
    print(
        p.select(
            pl.col("nb_favorites").min().alias("fav_min"),
            pl.col("nb_favorites").quantile(0.5).alias("fav_med"),
            pl.col("nb_favorites").quantile(0.9).alias("fav_p90"),
            pl.col("nb_favorites").quantile(0.99).alias("fav_p99"),
            pl.col("nb_favorites").max().alias("fav_max"),
            (pl.col("nb_favorites") == 1).mean().alias("part_fav_1"),
            pl.col("nb_distinct_artists").min().alias("art_min"),
            pl.col("nb_distinct_albums").min().alias("alb_min"),
            (pl.col("nb_distinct_artists") == 1).mean().alias("mono_artiste"),
            (pl.col("nb_distinct_albums") == 1).mean().alias("mono_album"),
            (pl.col("nb_distinct_artists") <= 3).mean().alias("art<=3"),
            (pl.col("nb_distinct_albums") <= 2).mean().alias("alb<=2"),
            (pl.col("nb_distinct_artists") / pl.col("nb_tracks"))
            .median()
            .alias("art/morceaux med"),
        )
    )
    print(
        "corrélation favoris / longueur :",
        round(float(np.corrcoef(np.log1p(p["nb_favorites"].to_numpy()), longueurs)[0, 1]), 3),
    )


@bloc
def A04():
    """Fréquence des morceaux (nombre de playlists du train qui les contiennent)."""
    f = np.sort(freq[:M])[::-1].astype(np.int64)
    cumul = np.cumsum(f) / f.sum()
    for part in (0.5, 0.8, 0.9, 0.95):
        n = int(np.searchsorted(cumul, part) + 1)
        print(
            f"  {int(part * 100)} % des occurrences couvertes par {n} morceaux ({pct(n / M)} du catalogue)"
        )
    for seuil in (10_000, 50_000, 100_000, 200_000, 500_000, 1_000_000):
        print(
            f"  les {seuil:>9} morceaux les plus fréquents couvrent {pct(cumul[min(seuil, M) - 1])}"
        )
    for k in (1, 2, 5, 10):
        petits = f <= k
        print(
            f"  morceaux vus dans {k} playlist(s) ou moins : {pct(petits.mean())} des morceaux, "
            f"{pct(f[petits].sum() / f.sum())} des occurrences"
        )
    print(
        "fréquence max :", int(f[0]), "| top 5 :", f[:5].tolist(), "| médiane :", int(np.median(f))
    )


@bloc
def A05():
    """Morceaux FOURNIS dans le test : absents du train ? rares ?"""
    f = freq[t_indices]
    print(
        f"toutes playlists : {len(f)} graines, absentes du train {pct((f == 0).mean())}, "
        f"vues < 5 fois {pct((f < 5).mean())}, médiane {int(np.median(f))}"
    )
    distinctes = np.unique(t_indices)
    print(
        f"graines distinctes : {len(distinctes)}, absentes du train {pct((freq[distinctes] == 0).mean())}"
        f" ({int((freq[distinctes] == 0).sum())}), vues < 5 fois {pct((freq[distinctes] < 5).mean())}"
    )
    lignes = np.repeat(np.arange(len(t_nb)), t_nb)
    for nom in NOMS:
        choix = t_scenario[lignes] == nom
        if choix.any():
            playlists_touchees = np.unique(lignes[choix & (f == 0)])
            print(
                f"  {nom:<16} absentes {pct((f[choix] == 0).mean())}  < 5 fois {pct((f[choix] < 5).mean())}"
                f"  médiane {int(np.median(f[choix]))}  playlists avec ≥ 1 graine absente : "
                f"{len(playlists_touchees)} / {int((t_scenario == nom).sum())}"
            )
    sans_rien = [(t_scenario == n).sum() for n in NOMS]
    print("playlists par scénario :", dict(zip(NOMS, map(int, sans_rien), strict=True)))
    toutes_absentes = np.array(
        [
            (freq[t_indices[t_indptr[i] : t_indptr[i + 1]]] == 0).all()
            for i in range(len(t_nb))
            if t_nb[i] > 0
        ]
    )
    print("playlists dont TOUTES les graines sont absentes du train :", int(toutes_absentes.sum()))


@bloc
def A06():
    """Identifiants du test présents dans le train ; colonnes du test."""
    communs = s.test.join(s.playlists.select("playlist_id"), on="playlist_id", how="semi")
    print("playlist_id du test présents dans le train :", len(communs))
    print(
        "colonnes du test :",
        s.test.columns,
        "(nb_tracks absent du fichier d'origine : voir controle)",
    )


@bloc
def A07():
    """Préfixes exacts : les k premières graines d'une playlist de test = début d'une du train ?"""
    for k in (5, 10):
        _, h_train = empreintes(indptr, indices, k)
        valeurs, comptes = np.unique(h_train, return_counts=True)
        print(
            f"k = {k} : débuts distincts dans le train {len(valeurs)} / {len(h_train)} playlists ; "
            f"playlists du train dont le début existe ailleurs dans le train : {pct((comptes[np.searchsorted(valeurs, h_train)] > 1).mean())}"
        )
        for nom, sc in zip(NOMS, SCENARIOS, strict=True):
            if sc.hasard or sc.nb_visibles < k:
                continue
            lignes_t = np.flatnonzero(t_scenario == nom)
            sous_ptr = np.concatenate([[0], np.cumsum(t_nb[lignes_t])])
            sous_ind = np.concatenate([t_indices[t_indptr[i] : t_indptr[i + 1]] for i in lignes_t])
            _, h_test = empreintes(sous_ptr, sous_ind, k)
            pos = np.searchsorted(valeurs, h_test)
            pos[pos == len(valeurs)] = 0
            trouve = valeurs[pos] == h_test
            print(
                f"   {nom:<14} playlists de test dont les {k} premières graines ouvrent une playlist "
                f"du train : {int(trouve.sum())} / {len(h_test)} ({pct(trouve.mean())})"
            )


@bloc
def A08():
    """Quasi-doublons : la playlist du train la plus proche contient quelle part des graines ?"""
    from scipy import sparse

    x = sparse.csr_matrix(
        (np.ones(len(indices), dtype=np.int8), indices, indptr), shape=(N, s.n_morceaux)
    )
    xt = x.T.tocsr()  # morceaux × playlists
    del x
    resultats = {}
    for depart in range(0, len(t_nb), 250):
        fin = min(depart + 250, len(t_nb))
        sous = sparse.csr_matrix(
            (
                np.ones(t_indptr[fin] - t_indptr[depart], dtype=np.int32),
                t_indices[t_indptr[depart] : t_indptr[fin]],
                t_indptr[depart : fin + 1] - t_indptr[depart],
            ),
            shape=(fin - depart, s.n_morceaux),
        )
        communs = sous @ xt  # playlists de test × playlists du train : nombre de graines communes
        meilleur = communs.max(axis=1).toarray().ravel()
        for i, valeur in enumerate(meilleur):
            resultats[depart + i] = valeur
    meilleur = np.array([resultats[i] for i in range(len(t_nb))])
    for nom in NOMS:
        choix = (t_scenario == nom) & (t_nb >= 5)
        if choix.any():
            part = meilleur[choix] / t_nb[choix]
            print(
                f"  {nom:<16} recouvrement moyen du meilleur voisin {part.mean():.3f} ; "
                f"voisin avec ≥ 80 % des graines : {pct((part >= 0.8).mean())} ; "
                f"avec 100 % : {pct((part >= 1).mean())} ; médiane {np.median(part):.2f}"
            )


@bloc
def A09():
    """Titres : casse, distincts, recouvrement test / train, top 30, titres « génériques »."""
    titres = s.playlists["title"]
    comptes = titres.value_counts(sort=True)
    print("playlists sans titre :", titres.null_count(), "| titres distincts :", len(comptes))
    print("tous en minuscules :", bool((titres == titres.str.to_lowercase()).all()))
    print(
        "titres portés par une seule playlist :",
        pct((comptes["count"] == 1).mean()),
        "des titres,",
        pct((comptes["count"] == 1).sum() / N),
        "des playlists",
    )
    print(
        "playlists dont le titre a un caractère non ASCII :",
        pct(titres.str.contains(r"[^\x00-\x7F]").mean()),
    )
    print(
        "longueur du titre (caractères), déciles :",
        np.percentile(titres.str.len_chars().to_numpy(), np.arange(0, 101, 10))
        .astype(int)
        .tolist(),
    )
    cumul = comptes["count"].cum_sum() / N
    for n in (30, 100, 200, 1000, 5000, 20000):
        print(
            f"  les {n:>5} titres les plus fréquents couvrent {pct(cumul[n - 1])} des playlists du train"
        )
    for seuil in (10, 100, 1000):
        print(
            f"  playlists dont le titre est porté par ≥ {seuil} playlists : "
            f"{pct(comptes.filter(pl.col('count') >= seuil)['count'].sum() / N)}"
        )
    print("top 30 du train :", ", ".join(f"{t} ({c})" for t, c in comptes.head(30).iter_rows()))
    test = s.test.filter(pl.col("title").is_not_null())
    joint = test.join(comptes, on="title", how="left")
    vus = joint["count"].fill_null(0).to_numpy()
    print(f"TEST : {len(test)} playlists titrées, {test['title'].n_unique()} titres distincts")
    print(
        "  titre du test présent à l'identique dans le train :",
        pct((vus > 0).mean()),
        "des playlists ;",
        pct(
            test.select("title").unique().join(comptes, on="title", how="inner").height
            / test["title"].n_unique()
        ),
        "des titres distincts",
    )
    for seuil in (2, 10, 100, 1000):
        print(
            f"  titre du test porté par ≥ {seuil} playlists du train : {pct((vus >= seuil).mean())}"
        )
    for nom in NOMS:
        choix = (joint["scenario"] == nom).to_numpy()
        if choix.any():
            print(
                f"  {nom:<16} titre vu dans le train {pct((vus[choix] > 0).mean())}, médiane du nombre "
                f"de playlists du train au même titre : {int(np.median(vus[choix]))}"
            )
    rang_titre = {t: i for i, t in enumerate(comptes["title"].to_list())}
    rangs_test = np.array([rang_titre.get(t, len(rang_titre)) for t in test["title"].to_list()])
    for n in (30, 200, 1000):
        print(
            f"  playlists du TEST dont le titre est dans le top {n} du train : {pct((rangs_test < n).mean())}"
        )
    # Le test a-t-il la même loi de titres que le train ? (fréquence du titre, tirage de 5 568 playlists)
    tirage = rng.choice(N, len(test), replace=False)
    vus_train = (
        comptes.join(s.playlists[tirage].select("title"), on="title", how="right")[
            "count"
        ].to_numpy()
        - 1
    )
    print(
        "  médiane du nombre d'AUTRES playlists au même titre : test",
        int(np.median(vus)),
        "| tirage du train",
        int(np.median(vus_train)),
        "| titre unique : test",
        pct((vus == 0).mean()),
        "| train",
        pct((vus_train == 0).mean()),
    )


@bloc
def A10():
    """Playlists du train identiques ou de même début ; lignes voisines du fichier."""
    cles = np.add.reduceat(
        indices.astype(np.uint64) * np.uint64(0x9E3779B97F4A7C15) % np.uint64(2**61 - 1),
        indptr[:-1][longueurs > 0],
    )
    print(
        "ensembles de morceaux distincts (somme de hachages) :",
        len(np.unique(cles)),
        "/",
        int((longueurs > 0).sum()),
    )
    for k in (5, 10, 25):
        lignes, h = empreintes(indptr, indices, k)
        print(f"débuts de {k} morceaux distincts : {len(np.unique(h))} / {len(lignes)}")
    # Deux lignes voisines du fichier se ressemblent-elles plus que deux playlists au hasard ?
    echantillon = rng.choice(N - 1, 20000, replace=False)

    def commun(a, b):
        return len(
            np.intersect1d(indices[indptr[a] : indptr[a + 1]], indices[indptr[b] : indptr[b + 1]])
        ) / max(1, longueurs[a])

    voisin = np.mean([commun(i, i + 1) for i in echantillon])
    hasard = np.mean(
        [commun(i, j) for i, j in zip(echantillon, rng.permutation(echantillon), strict=True)]
    )
    print(
        f"part de morceaux communs avec la ligne suivante : {voisin:.5f} ; avec une playlist au hasard : {hasard:.5f}"
    )


@bloc
def A11():
    """L'ordre des lignes porte-t-il une information ? (test et train, par tranches de lignes)"""
    lignes = np.repeat(np.arange(len(t_nb)), t_nb)
    f = freq[t_indices]
    print(
        "TEST, par tranche de 700 lignes : fréquence médiane des graines dans le train, part de "
        "graines absentes, part de « 25 au hasard », part de « titre seul »"
    )
    for d in range(10):
        choix = (lignes >= d * 700) & (lignes < (d + 1) * 700)
        tranche = t_scenario[d * 700 : (d + 1) * 700]
        print(
            f"  lignes {d * 700:>4}-{(d + 1) * 700 - 1:<4} médiane {int(np.median(f[choix])):>5}  absentes "
            f"{pct((f[choix] == 0).mean()):>8}  25_hasard {pct((tranche == 'titre_25_hasard').mean()):>8}"
            f"  titre_seul {pct((tranche == 'titre_seul').mean()):>8}"
        )
    print(
        "TRAIN, par dixième du fichier (ordre de lecture) : longueur médiane, favoris médians, "
        "fréquence médiane des 10 premiers morceaux"
    )
    favoris = s.playlists["nb_favorites"].to_numpy()
    for d in range(10):
        a, b = d * N // 10, (d + 1) * N // 10
        dix = np.concatenate([indices[indptr[i] : indptr[i] + 10] for i in range(a, b, 50)])
        print(
            f"  dixième {d}  longueur {int(np.median(longueurs[a:b])):>4}  favoris {int(np.median(favoris[a:b]))}"
            f"  fréquence {int(np.median(freq[dix])):>5}"
        )
    fichier = np.searchsorted(
        np.cumsum([166063, 112619, 166403, 111398, 166169, 110827, 166521]),
        np.arange(N),
        side="right",
    )
    print(
        "TRAIN, par fichier : longueur médiane",
        [int(np.median(longueurs[fichier == k])) for k in range(7)],
    )


@bloc
def A12():
    """Le test ressemble-t-il à des playlists du train coupées pareil ? (graines « seules au monde »)

    Pour une playlist du train, une graine « absente du reste du train » a freq == 1.
    On compare au test (freq == 0), par tranche de longueur de la playlist d'origine.
    """
    tranches = [(5, 10), (11, 25), (26, 50), (51, 100), (101, 250)]
    print("TEST : part de graines absentes du train / médiane de fréquence des graines")
    lignes = np.repeat(np.arange(len(t_nb)), t_nb)
    for nom in NOMS:
        choix = t_scenario[lignes] == nom
        if choix.any():
            f = freq[t_indices[choix]]
            print(
                f"  {nom:<16} absentes {pct((f == 0).mean()):>8}  médiane {int(np.median(f)):>5}  "
                f"moyenne log {np.log1p(f).mean():.3f}"
            )
    print("TRAIN (les 10 premiers morceaux, fréquence diminuée de 1), par longueur de playlist :")
    for bas, haut in tranches:
        lot = np.flatnonzero((longueurs >= max(bas, 11)) & (longueurs <= haut))
        if len(lot) == 0:
            continue
        lot = rng.choice(lot, min(20000, len(lot)), replace=False)
        f = np.concatenate([freq[indices[indptr[i] : indptr[i] + 10]] for i in lot]) - 1
        print(
            f"  longueur {bas:>3}-{haut:<3} absentes {pct((f == 0).mean()):>8}  médiane {int(np.median(f)):>5}  "
            f"moyenne log {np.log1p(f).mean():.3f}"
        )
    print("TRAIN (25 morceaux au hasard, fréquence diminuée de 1), par longueur de playlist :")
    for bas, haut in ((26, 50), (51, 100), (101, 150), (151, 250)):
        lot = np.flatnonzero((longueurs >= bas) & (longueurs <= haut))
        lot = rng.choice(lot, min(10000, len(lot)), replace=False)
        f = (
            np.concatenate(
                [
                    freq[rng.choice(indices[indptr[i] : indptr[i + 1]], 25, replace=False)]
                    for i in lot
                ]
            )
            - 1
        )
        print(
            f"  longueur {bas:>3}-{haut:<3} absentes {pct((f == 0).mean()):>8}  médiane {int(np.median(f)):>5}  "
            f"moyenne log {np.log1p(f).mean():.3f}"
        )


@bloc
def A13():
    """Les premiers morceaux sont-ils plus fréquents que la suite ? (échantillon de 50 000 playlists)"""
    lot = rng.choice(np.flatnonzero(longueurs >= 60), 50000, replace=False)
    for a, b in ((0, 1), (1, 5), (5, 10), (10, 20), (20, 40), (40, 60)):
        f = np.concatenate([freq[indices[indptr[i] + a : indptr[i] + b]] for i in lot])
        print(
            f"  positions {a + 1:>2}-{b:<2} fréquence médiane {int(np.median(f)):>5}  moyenne log {np.log1p(f).mean():.3f}"
            f"  vus une seule fois {pct((f == 1).mean())}"
        )


@bloc
def A14():
    """Combien de morceaux cachés par scénario selon la règle de longueur ? (plafond du Recall@50)"""
    regles = {
        "naturelle (longueur > graines)": {n: (0, 10**9) for n in NOMS},
        "35 et plus (règle actuelle)": {n: (35, 10**9) for n in NOMS},
        "façon 2018": {
            "titre_seul": (10, 50),
            "titre_1": (10, 78),
            "5_morceaux": (10, 100),
            "10_morceaux": (40, 100),
            "titre_10": (40, 100),
            "titre_25_hasard": (101, 250),
        },
    }
    for nom_regle, bornes in regles.items():
        print(nom_regle)
        for sc in SCENARIOS:
            bas, haut = bornes[sc.nom]
            ok = (longueurs > sc.nb_visibles) & (longueurs >= bas) & (longueurs <= haut)
            caches = longueurs[ok] - sc.nb_visibles
            print(
                f"  {sc.nom:<16} éligibles {pct(ok.mean()):>8}  cachés : médiane {int(np.median(caches)):>4} "
                f"moyenne {caches.mean():6.1f}  plus de 50 cachés {pct((caches > 50).mean()):>8}  "
                f"Recall@50 maximal {np.minimum(50, caches).sum() / caches.sum():.3f} (pondéré) "
                f"{(np.minimum(50, caches) / caches).mean():.3f} (moyen)"
            )


@bloc
def A16():
    """Étalon : score des 50 morceaux les plus fréquents selon la règle de longueur.

    Le classement affiche une « Référence (baseline) » à NDCG 0,048 / Recall 0,029 / score 0,036.
    Si c'est la popularité, la règle de longueur qui la reproduit est la bonne candidate.
    Morceau i = i-ième plus fréquent : les 50 propositions sont les 50 plus petits entiers non fournis.
    """
    from banc import comparer
    from banc.masquage import masquer

    lot = rng.choice(N, 150_000, replace=False)
    notes = {}
    for sc in SCENARIOS:
        ok = lot[longueurs[lot] > sc.nb_visibles]
        predictions = np.empty((len(ok), 50), dtype=np.int32)
        caches, tailles = [], []
        for j, i in enumerate(ok):
            vus, masques = masquer(indices[indptr[i] : indptr[i + 1]], sc, rng)
            libres = np.setdiff1d(np.arange(50 + sc.nb_visibles), vus)[:50]
            predictions[j] = libres
            caches.append(masques)
            tailles.append(len(masques))
        ptr = np.concatenate([[0], np.cumsum(tailles)])
        n = comparer.noter(predictions, ptr, np.concatenate(caches))
        notes[sc.nom] = (longueurs[ok], n.ndcg, n.recall)
    regles = {
        "naturelle": {n: (0, 10**9) for n in NOMS},
        "20 et plus": {n: (20, 10**9) for n in NOMS},
        "35 et plus": {n: (35, 10**9) for n in NOMS},
        "51 et plus": {n: (51, 10**9) for n in NOMS},
        "façon 2018": {
            "titre_seul": (10, 50),
            "titre_1": (10, 78),
            "5_morceaux": (10, 100),
            "10_morceaux": (40, 100),
            "titre_10": (40, 100),
            "titre_25_hasard": (101, 250),
        },
    }
    poids = np.array([sc.poids for sc in SCENARIOS]) / 7000
    for nom_regle, bornes in regles.items():
        ndcgs, recalls = [], []
        for sc in SCENARIOS:
            lg, nd, rc = notes[sc.nom]
            choix = (lg >= bornes[sc.nom][0]) & (lg <= bornes[sc.nom][1])
            ndcgs.append(nd[choix].mean())
            recalls.append(rc[choix].mean())
        nd, rc = float(np.dot(poids, ndcgs)), float(np.dot(poids, recalls))
        print(
            f"{nom_regle:<12} NDCG {nd:.4f}  Recall {rc:.4f}  score {comparer.harmonique(nd, rc):.4f}  "
            f"NDCG/Recall {nd / rc:.2f}   par scénario (NDCG, Recall) : "
            + "  ".join(f"{a:.3f}/{b:.3f}" for a, b in zip(ndcgs, recalls, strict=True))
        )
    print("par tranche de longueur, scénario titre_10 (NDCG, Recall, rapport) :")
    lg, nd, rc = notes["titre_10"]
    for bas, haut in ((11, 20), (21, 35), (36, 50), (51, 75), (76, 100), (101, 150), (151, 250)):
        choix = (lg >= bas) & (lg <= haut)
        print(
            f"  {bas:>3}-{haut:<3} NDCG {nd[choix].mean():.4f}  Recall {rc[choix].mean():.4f}  rapport {nd[choix].mean() / rc[choix].mean():.2f}"
        )


@bloc
def A15():
    """Les 128 + 512 playlists de contrôle : leurs morceaux existent-ils dans le train ?"""
    c = s.controles
    for cle in ("train", "test"):
        if f"{cle}_indices" not in c:
            print(cle, ": absent")
            continue
        ind, ptr = c[f"{cle}_indices"], c[f"{cle}_indptr"]
        print(
            f"contrôles {cle} : {len(ptr) - 1} playlists, longueurs {sorted(set(np.diff(ptr).tolist()))}, "
            f"{len(np.unique(ind))} morceaux distincts, dont présents dans le train : {int((freq[np.unique(ind)] > 0).sum())}"
            f" ; fréquence médiane dans le train {int(np.median(freq[np.unique(ind)]))}"
        )
    graines = c["test_indices"]
    par_graine = [int((c["train_indices"] == g).sum()) for g in graines]
    print(
        "chaque graine de contrôle du test figure dans combien de playlists de contrôle du train :",
        sorted(set(par_graine)),
    )
    premier = c["train_indices"][c["train_indptr"][:-1]]
    print(
        "la graine est le 1er morceau de la playlist de contrôle :",
        pct(np.isin(premier, graines).mean()),
    )
    dans_test = np.isin(c["train_indices"], t_indices)
    print(
        "morceaux des contrôles du train présents parmi les graines du test (hors contrôles) :",
        int(dans_test.sum()),
    )
    autres = c["train_indices"][~np.isin(c["train_indices"], graines)]
    print(
        "compagnons distincts des graines :",
        len(np.unique(autres)),
        "sur",
        len(autres),
        "places ; compagnons présents dans le train :",
        int((freq[np.unique(autres)] > 0).sum()),
    )


@bloc
def A17():
    """Jumeaux : quand deux playlists du train ont les mêmes 10 premiers morceaux, la suite de
    l'une prédit-elle la suite de l'autre ? (simple recopie, aucun modèle)"""
    from banc import comparer

    for k in (10, 5):
        lignes, h = empreintes(indptr, indices, k)
        ordre = np.argsort(h, kind="stable")
        h_trie, lignes_triees = h[ordre], lignes[ordre]
        meme = np.flatnonzero(h_trie[1:] == h_trie[:-1])  # paires voisines de même début
        a, b = lignes_triees[meme], lignes_triees[meme + 1]
        garde = (longueurs[a] > k) & (longueurs[b] > k)
        a, b = a[garde], b[garde]
        if len(a) > 20000:
            choix = rng.choice(len(a), 20000, replace=False)
            a, b = a[choix], b[choix]
        predictions = np.full((len(a), 50), -1, dtype=np.int32)
        caches, tailles = [], []
        for j, (x, y) in enumerate(zip(a, b, strict=True)):
            suite = indices[indptr[y] + k : indptr[y + 1]][:50]
            predictions[j, : len(suite)] = suite
            caches.append(indices[indptr[x] + k : indptr[x + 1]])
            tailles.append(longueurs[x] - k)
        notes = comparer.noter(
            predictions, np.concatenate([[0], np.cumsum(tailles)]), np.concatenate(caches)
        )
        identiques = np.mean([longueurs[x] == longueurs[y] for x, y in zip(a, b, strict=True)])
        print(
            f"k = {k} : {len(a)} paires ; recopier la suite du jumeau donne NDCG {notes.ndcg.mean():.3f}, "
            f"Recall {notes.recall.mean():.3f} ; Recall ≥ 0,9 pour {pct((notes.recall >= 0.9).mean())} des paires ; "
            f"Recall nul pour {pct((notes.recall == 0).mean())} ; même longueur {pct(identiques)}"
        )


@bloc
def A18():
    """Le tri du test trahit-il la règle de longueur ? Répartition de chaque scénario le long du fichier.

    Constat A11 : le test est trié du contenu rare au contenu courant. Si tous les scénarios
    tiraient dans la même population, chacun serait réparti à plat le long du fichier. On compare
    la répartition observée à celle que produirait chaque règle sur le train, en triant par une
    clé de remplacement : la log-fréquence moyenne des morceaux de la playlist entière.
    """
    print(
        "OBSERVÉ (test) : part de chaque scénario dans chaque cinquième du fichier (attendu 20 % si à plat)"
    )
    observe = {}
    for nom in NOMS:
        l_sc = np.flatnonzero(t_scenario == nom)
        observe[nom] = np.bincount(l_sc * 5 // len(t_scenario), minlength=5) / len(l_sc)
        attendu = len(l_sc) / 5
        chi2 = (
            (np.bincount(l_sc * 5 // len(t_scenario), minlength=5) - attendu) ** 2 / attendu
        ).sum()
        print(
            f"  {nom:<16}",
            " ".join(f"{100 * v:5.1f}" for v in observe[nom]),
            f"  khi2 (4 ddl) = {chi2:5.1f}",
        )
    # Clé de remplacement sur un échantillon du train.
    lot = rng.choice(N, 200_000, replace=False)
    somme = np.add.reduceat(np.log(freq[indices].astype(np.float64)), indptr[:-1][longueurs > 0])
    cle_toutes = np.zeros(N)
    cle_toutes[longueurs > 0] = somme / longueurs[longueurs > 0]
    cle, lg = cle_toutes[lot], longueurs[lot]
    print(
        "lien clé / longueur dans le train : corrélation",
        round(float(np.corrcoef(cle, np.log(lg))[0, 1]), 3),
        "| clé moyenne par tranche de longueur :",
        {
            f"{a}-{b}": round(float(cle[(lg >= a) & (lg <= b)].mean()), 2)
            for a, b in ((5, 10), (11, 25), (26, 50), (51, 100), (101, 250))
        },
    )
    regles = {
        "naturelle": {n: (0, 10**9) for n in NOMS},
        "35 et plus": {n: (35, 10**9) for n in NOMS},
        "façon 2018": {
            "titre_seul": (10, 50),
            "titre_1": (10, 78),
            "5_morceaux": (10, 100),
            "10_morceaux": (40, 100),
            "titre_10": (40, 100),
            "titre_25_hasard": (101, 250),
        },
    }
    for nom_regle, bornes in regles.items():
        cles, scen = [], []
        for numero, sc in enumerate(SCENARIOS):
            ok = np.flatnonzero(
                (lg > sc.nb_visibles) & (lg >= bornes[sc.nom][0]) & (lg <= bornes[sc.nom][1])
            )
            pris = rng.choice(ok, sc.poids * 20, replace=True)
            cles.append(cle[pris])
            scen.append(np.full(len(pris), numero))
        cles, scen = np.concatenate(cles), np.concatenate(scen)
        cinquieme = np.argsort(np.argsort(cles)) * 5 // len(cles)
        print(f"SIMULÉ, règle {nom_regle} :")
        ecart_total = 0.0
        for numero, nom in enumerate(NOMS):
            part = np.bincount(cinquieme[scen == numero], minlength=5) / (scen == numero).sum()
            ecart = float(np.abs(part - observe[nom]).sum())
            ecart_total += ecart * SCENARIOS[numero].poids / 7000
            print(
                f"  {nom:<16}",
                " ".join(f"{100 * v:5.1f}" for v in part),
                f"  écart absolu à l'observé {100 * ecart:5.1f} points",
            )
        print(f"  écart moyen pondéré : {100 * ecart_total:.1f} points")


def _meta():
    m = s.morceaux
    return (
        m["artiste"].to_numpy(),
        m["album"].to_numpy(),
        m["popularity_rank"].to_numpy(),
        m["a_embedding"].to_numpy(),
        m["a_metadonnees"].to_numpy(),
    )


@bloc
def B01():
    """Métadonnées et embeddings : couverture (morceaux du train, occurrences, graines du test)."""
    artiste, album, pop, a_emb, a_meta = _meta()
    occ = freq[:M].astype(np.int64)
    print(
        "morceaux au total :", s.n_morceaux, "| du train :", M, "| hors train :", s.n_morceaux - M
    )
    print(
        "dimension collaborative :",
        s.infos["dimension_collab"],
        "| vecteurs :",
        s.infos["n_embeddings_collab"],
        "| dimension audio :",
        s.infos["dimension_audio"],
        "| vecteurs audio :",
        s.infos["n_embeddings_audio"],
    )
    for nom, absent in (
        ("sans métadonnées", ~a_meta),
        ("sans embedding collaboratif", ~a_emb),
        ("popularity_rank nul", pop == 0),
        ("sans artiste", artiste < 0),
        ("sans album", album < 0),
    ):
        hors = pct(absent[M:].mean()) if s.n_morceaux > M else "n/a"
        print(
            f"  {nom:<28} {pct(absent[:M].mean()):>8} des morceaux du train, "
            f"{pct(occ[absent[:M]].sum() / occ.sum()):>8} des occurrences, "
            f"{pct(absent[t_indices].mean()):>8} des graines du test, {hors:>8} des morceaux hors train"
        )
    froides = t_indices[freq[t_indices] == 0]
    print(
        f"graines du test absentes du train : {len(froides)}, dont avec embedding collaboratif "
        f"{pct(a_emb[froides].mean())}, avec métadonnées {pct(a_meta[froides].mean())}, "
        f"popularity_rank nul {pct((pop[froides] == 0).mean())}"
    )
    for seuil in (1, 2, 5, 10):
        rares = freq[:M] <= seuil
        print(
            f"  morceaux du train vus ≤ {seuil} fois : avec embedding {pct(a_emb[:M][rares].mean())}, "
            f"popularity_rank nul {pct((pop[:M][rares] == 0).mean())}"
        )
    ech = np.asarray(s.echelles)
    print(
        "échelles collaboratives : min",
        float(ech[ech > 0].min()),
        "médiane",
        float(np.median(ech[ech > 0])),
        "max",
        float(ech.max()),
    )
    lot = np.sort(rng.choice(np.flatnonzero(a_emb), 20000, replace=False))
    normes = np.linalg.norm(s.vecteurs(lot), axis=1)
    print(
        "norme des vecteurs (échantillon 20 000) : centiles 1/50/99",
        np.percentile(normes, [1, 50, 99]).round(4).tolist(),
    )
    e = np.asarray(s.embeddings[lot])
    print(
        "valeurs int8 : min",
        int(e.min()),
        "max",
        int(e.max()),
        "| part de valeurs à ±127 :",
        pct((np.abs(e) == 127).mean()),
        "| lignes dont le maximum absolu vaut 127 :",
        pct((np.abs(e).max(axis=1) == 127).mean()),
    )
    print("artistes :", int(artiste.max()) + 1, "| albums :", int(album.max()) + 1)


@bloc
def B02():
    """popularity_rank : bornes, valeurs distinctes, lien avec la fréquence dans les playlists."""
    _, _, pop, _, _ = _meta()
    p, f = pop[:M], freq[:M]
    print(
        "min",
        int(p.min()),
        "max",
        int(p.max()),
        "| distincts",
        len(np.unique(p)),
        "| nuls",
        pct((p == 0).mean()),
    )
    print(
        "centiles 10..90 des rangs non nuls :",
        np.percentile(p[p > 0], np.arange(10, 100, 10)).astype(int).tolist(),
    )
    ok = p > 0
    rf = np.argsort(np.argsort(f[ok]))
    rp = np.argsort(np.argsort(p[ok]))
    print(
        "corrélation de rangs (Spearman) popularity_rank / fréquence train :",
        round(float(np.corrcoef(rf, rp)[0, 1]), 3),
    )
    for a, b in ((1, 1), (2, 5), (6, 20), (21, 100), (101, 1000), (1001, 10**6)):
        choix = (f >= a) & (f <= b)
        print(
            f"  fréquence {a:>4}-{b:<7} rang médian {int(np.median(p[choix])):>7}  rang nul {pct((p[choix] == 0).mean())}"
        )
    haut = np.argsort(-p)[:50]
    print(
        "les 50 morceaux au plus haut popularity_rank : rang de fréquence médian dans le train",
        int(np.median(haut)),
        "| dans le top 50 du train :",
        int((haut < 50).sum()),
        "| dans le top 1000 :",
        int((haut < 1000).sum()),
    )
    textes = s.textes
    print(
        "top 5 popularity_rank :",
        [
            (textes["song_title"][int(i)], textes["artist_name"][int(i)], int(p[i]), int(f[i]))
            for i in haut[:5]
        ],
    )
    print(
        "top 5 fréquence train  :",
        [
            (textes["song_title"][i], textes["artist_name"][i], int(p[i]), int(f[i]))
            for i in range(5)
        ],
    )


@bloc
def B03():
    """Doublons de morceaux : même titre + même artiste (en minuscules), song_id différents."""
    t = s.textes.with_row_index("idx").with_columns(pl.Series("n", freq.astype(np.int64)))
    t = t.filter(pl.col("song_title").is_not_null() & (pl.col("idx") < M))
    g = (
        t.select(
            pl.col("song_title").str.to_lowercase().alias("t"),
            pl.col("artist_name").str.to_lowercase().alias("a"),
            "n",
        )
        .group_by("t", "a")
        .agg(
            pl.len().alias("versions"),
            pl.col("n").sum().alias("occ"),
            pl.col("n").max().alias("occ_max"),
        )
    )
    multi = g.filter(pl.col("versions") > 1)
    total_occ = int(g["occ"].sum())
    print(
        "œuvres (titre + artiste) :", len(g), "pour", len(t), "morceaux du train avec métadonnées"
    )
    print(
        "œuvres à plusieurs song_id :",
        len(multi),
        f"({pct(len(multi) / len(g))})",
        "| morceaux concernés :",
        int(multi["versions"].sum()),
        f"({pct(multi['versions'].sum() / len(t))})",
        "| occurrences concernées :",
        pct(multi["occ"].sum() / total_occ),
    )
    print(
        "occurrences portées par une version qui n'est PAS la plus fréquente de son œuvre :",
        pct((multi["occ"].sum() - multi["occ_max"].sum()) / total_occ),
    )
    print(
        "versions par œuvre multiple : médiane",
        int(multi["versions"].median()),
        "max",
        int(multi["versions"].max()),
    )
    print(multi.sort("occ", descending=True).head(8))


@bloc
def B04():
    """Un seul artiste ou un seul album parmi les graines ? (test, et train coupé pareil)"""
    artiste, album, _, _, _ = _meta()
    for nom, sc in zip(NOMS, SCENARIOS, strict=True):
        if sc.nb_visibles < 5:
            continue
        lignes_t = np.flatnonzero(t_scenario == nom)
        g = np.array([t_indices[t_indptr[i] : t_indptr[i + 1]] for i in lignes_t])
        na = np.array([len(np.unique(artiste[x])) for x in g])
        nb = np.array([len(np.unique(album[x])) for x in g])
        lot = rng.choice(np.flatnonzero(longueurs > sc.nb_visibles), 20000, replace=False)
        if sc.hasard:
            gt = indices[
                np.array(
                    [np.sort(rng.choice(longueurs[i], 25, replace=False)) + indptr[i] for i in lot]
                )
            ]
        else:
            gt = indices[indptr[lot][:, None] + np.arange(sc.nb_visibles)]
        ta = np.array([len(np.unique(artiste[x])) for x in gt])
        tb = np.array([len(np.unique(album[x])) for x in gt])
        print(
            f"  {nom:<16} TEST mono-artiste {pct((na == 1).mean()):>7} mono-album {pct((nb == 1).mean()):>7} "
            f"artistes distincts (moy.) {na.mean():.2f} | TRAIN mono-artiste {pct((ta == 1).mean()):>7} "
            f"mono-album {pct((tb == 1).mean()):>7} artistes distincts {ta.mean():.2f}"
        )


@bloc
def B05():
    """Les cachés viennent-ils d'un artiste ou d'un album déjà fourni ? La suite ressemble-t-elle au précédent ?"""
    artiste, album, _, _, _ = _meta()
    lot = rng.choice(np.flatnonzero(longueurs >= 30), 30000, replace=False)
    art_vu = alb_vu = art_vu_1 = n_caches = 0
    for i in lot:
        m = indices[indptr[i] : indptr[i + 1]]
        a, b = artiste[m], album[m]
        art_vu += np.isin(a[10:], a[:10]).sum()
        alb_vu += np.isin(b[10:], b[:10]).sum()
        art_vu_1 += (a[1:] == a[0]).sum()
        n_caches += len(m) - 10
    print(
        f"10 graines : cachés d'un artiste déjà fourni {pct(art_vu / n_caches)}, d'un album déjà fourni {pct(alb_vu / n_caches)}"
    )
    print(
        f"1 graine : cachés du même artiste que la graine {pct(art_vu_1 / (n_caches + 9 * len(lot)))}"
    )
    for a_, b_ in ((1, 2), (2, 5), (5, 10), (10, 20), (20, 30)):
        pos = np.concatenate([np.arange(indptr[i] + a_, indptr[i] + b_) for i in lot])
        print(
            f"  positions {a_ + 1:>2}-{b_:<2} même artiste que le précédent {pct((artiste[indices[pos]] == artiste[indices[pos - 1]]).mean())}"
            f"  même album {pct((album[indices[pos]] == album[indices[pos - 1]]).mean())}"
        )
    na = s.playlists["nb_distinct_artists"].to_numpy()
    ratio = na / np.maximum(longueurs, 1)
    print(
        "artistes distincts / morceaux, médiane par tranche de longueur :",
        {
            f"{a_}-{b_}": round(float(np.median(ratio[(longueurs >= a_) & (longueurs <= b_)])), 2)
            for a_, b_ in ((5, 20), (21, 50), (51, 100), (101, 250))
        },
    )


@bloc
def B06():
    """Les embeddings rapprochent-ils les morceaux d'une même playlist ? (contrôle d'alignement)"""
    _, _, _, a_emb, _ = _meta()
    lot = rng.choice(np.flatnonzero(longueurs >= 12), 20000, replace=False)
    a = indices[indptr[lot] + rng.integers(0, 6, len(lot))]
    b = indices[indptr[lot] + rng.integers(6, 12, len(lot))]
    c = rng.permutation(b)

    def cosinus(matrice, x, y):
        vx = np.stack([matrice[i] for i in x]).astype(np.float32)
        vy = np.stack([matrice[i] for i in y]).astype(np.float32)
        return (vx * vy).sum(axis=1) / (
            np.linalg.norm(vx, axis=1) * np.linalg.norm(vy, axis=1) + 1e-9
        )

    ok = a_emb[a] & a_emb[b] & a_emb[c]
    meme, hasard = cosinus(s.embeddings, a[ok], b[ok]), cosinus(s.embeddings, a[ok], c[ok])
    print(
        f"COLLABORATIF : cosinus moyen entre deux morceaux d'une même playlist {meme.mean():.3f} ; "
        f"de deux playlists différentes {hasard.mean():.3f} ; la même playlist l'emporte dans {pct((meme > hasard).mean())} des paires"
    )
    if s.audio is not None:
        ligne = np.asarray(s.audio_ligne)
        ok = (ligne[a] >= 0) & (ligne[b] >= 0) & (ligne[c] >= 0)
        ok[np.flatnonzero(ok)[4000:]] = False  # 4 000 paires suffisent (lectures dispersées)

        def cosinus_audio(x, y):
            vx, vy = s.vecteurs_audio(x), s.vecteurs_audio(y)
            return (vx * vy).sum(axis=1) / (
                np.linalg.norm(vx, axis=1) * np.linalg.norm(vy, axis=1) + 1e-9
            )

        meme, hasard = cosinus_audio(a[ok], b[ok]), cosinus_audio(a[ok], c[ok])
        print(
            f"AUDIO : cosinus même playlist {meme.mean():.3f} ; hasard {hasard.mean():.3f} ; "
            f"la même playlist l'emporte dans {pct((meme > hasard).mean())} des paires"
        )
        print(
            "AUDIO : couverture",
            pct((ligne[:M] >= 0).mean()),
            "des morceaux du train,",
            pct((ligne[t_indices] >= 0).mean()),
            "des graines du test ; dimension",
            s.audio.shape[1],
        )
        occ = freq[:M].astype(np.int64)
        print(
            "AUDIO : occurrences du train couvertes",
            pct(occ[ligne[:M] >= 0].sum() / occ.sum()),
            "| morceaux sans collaboratif mais avec audio :",
            pct(((ligne[:M] >= 0) & ~a_emb[:M]).mean()),
            "| graines du test sans collaboratif mais avec audio :",
            pct(((ligne[t_indices] >= 0) & ~a_emb[t_indices]).mean()),
        )


@bloc
def B07():
    """Ordre des lignes du test et popularité Deezer des graines (clé de tri ?)."""
    _, _, pop, _, _ = _meta()
    lignes = np.repeat(np.arange(len(t_nb)), t_nb)
    print(
        "tranche de 700 lignes : popularity_rank médian des graines, part de rangs nuls, effectif par scénario"
    )
    for d in range(10):
        choix = (lignes >= d * 700) & (lignes < (d + 1) * 700)
        tranche = t_scenario[d * 700 : (d + 1) * 700]
        print(
            f"  {d * 700:>4}-{(d + 1) * 700 - 1:<4} rang médian {int(np.median(pop[t_indices[choix]])):>7}  "
            f"nuls {pct((pop[t_indices[choix]] == 0).mean()):>7}  ",
            {n[:9]: int((tranche == n).sum()) for n in NOMS},
        )
    for nom in NOMS:
        l_sc = np.flatnonzero((t_scenario == nom) & (t_nb > 0))
        if len(l_sc):
            moy = np.array(
                [np.log1p(freq[t_indices[t_indptr[i] : t_indptr[i + 1]]]).mean() for i in l_sc]
            )
            print(
                f"  {nom:<16} corrélation (rang de ligne, log-fréquence moyenne des graines) : "
                f"{np.corrcoef(l_sc, moy)[0, 1]:+.3f} ; rang de ligne médian {int(np.median(l_sc))}"
            )
    titres = s.test["title"].to_numpy()
    comptes = dict(s.playlists["title"].value_counts().iter_rows())
    avec = np.flatnonzero(np.array([t is not None for t in titres]))
    vus = np.log1p(np.array([comptes.get(titres[i], 0) for i in avec]))
    print(
        f"corrélation (rang de ligne, log du nombre de playlists du train au même titre) : {np.corrcoef(avec, vus)[0, 1]:+.3f}"
    )


if __name__ == "__main__":
    demandes = sys.argv[1:] or list(BLOCS)
    for nom in demandes:
        if nom.endswith("*"):
            demandes = [b for b in BLOCS if b.startswith(nom[:-1])]
    for nom in demandes:
        fonction = BLOCS[nom]
        print(
            f"\n{'=' * 100}\n## {nom} · {(fonction.__doc__ or '').strip().splitlines()[0]}\n{'=' * 100}"
        )
        print(inspect.getsource(fonction))
        print("--- résultat ---")
        debut = time.perf_counter()
        try:
            fonction()
        except Exception as erreur:  # noqa: BLE001 : un bloc cassé n'arrête pas les autres
            print(f"ERREUR : {type(erreur).__name__} : {erreur}")
        print(f"({time.perf_counter() - debut:.1f} s)")
