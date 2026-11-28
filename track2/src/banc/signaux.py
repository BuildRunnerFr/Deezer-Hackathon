"""Deux signaux par morceau, hors cooccurrence : l'époque (« récence ») et le son (audio réduit).

RÉCENCE. Nous n'avons aucune date, mais deux mesures indépendantes : `popularity_rank` (l'écoute
du moment) et le nombre de playlists qui contiennent le morceau. Un morceau très écouté
aujourd'hui mais peu présent dans les playlists est une sortie récente ; l'inverse, un vieux
succès. `recence` = place du `popularity_rank` d'un morceau parmi les morceaux aussi présents
que lui dans les playlists (tranches de fréquence qui doublent) : 0 = vieux succès, 1 = récent.

    from banc import cache
    r = cache.charger().recence          # polars, ligne i = morceau i
    r["recence_validation"]              # fréquences de la vue des générateurs (sans fuite)
    r["recence_test"]                    # fréquences comptées sur tout le train (pour le dépôt)
    r["recence_commune"]                 # À UTILISER PARTOUT (V, B, V2, plis B2, test) : mêmes
                                         # valeurs pour un morceau dans tous les jeux, sans fuite
    # NaN : morceau sans métadonnées, ou jamais vu dans une playlist de la vue.

ANNÉE ESTIMÉE (rapport H1). 33 341 playlists portent une année dans leur titre : un morceau vu
dans au moins 3 d'entre elles reçoit le dixième centile de ces années ; les autres prennent
l'année médiane de leur album.

    a = cache.charger().annee            # polars, ligne i = morceau i
    a["annee_validation"], a["annee_test"]       # int16, -1 = inconnue
    a["directe_validation"], a["directe_test"]   # faux = année héritée de l'album
    a["epoque_validation"], a["epoque_test"]     # float32 : année décimale pour TOUT le catalogue

ÉPOQUE ÉTENDUE (rapport H3). `e1` = date moyenne des playlists datées qui contiennent le morceau
(décennies comprises : « années 80 » = 1984,5), `c` = leur nombre. Un modèle d'arbres apprend à
retrouver `e1` à partir de l'album, de l'artiste, des playlists voisines, du vecteur Deezer, de
la fréquence et de la popularité, chaque voie étant calculée sans le morceau lui-même ; il sert
d'a priori : `epoque = (c × e1 + 3 × a priori) / (c + 3)`. C'est l'année à utiliser.

SON. L'audio d'origine fait 1 024 nombres par morceau et 8,5 Go sur E: : trop lourd pour comparer
des millions de couples. `audio_reduit` le ramène à 64 nombres par ACP (analyse en composantes
principales : les 64 directions qui portent le plus de variation), rangés dans le cache, alignés
sur les entiers de morceaux.

    from banc import signaux
    c = signaux.cos_audio("V", playlist_idx, track_idx)   # un cosinus par couple, NaN sans audio
    t = signaux.table_audio("V")      # par playlist : homogénéité, nombre de visibles avec audio

Construire, dans cet ordre : `python -X utf8 -m banc.signaux recence`, `... annee`,
`... epoque` (sous verrou), `... audio` (une passe sur le gros fichier, 8 min), `... tables`.
"""

import re
import sys
import time
from pathlib import Path

import numpy as np

DIMENSIONS = 64


# --------------------------------------------------------------------------------------
# Récence
# --------------------------------------------------------------------------------------


def recence(popularity_rank: np.ndarray, frequence: np.ndarray) -> np.ndarray:
    """Place (0 à 1) du `popularity_rank` de chaque morceau parmi ceux de même tranche de
    fréquence (1, 2-3, 4-7, 8-15...). NaN si le rang est nul (pas de métadonnées) ou si le
    morceau n'est dans aucune playlist."""
    from scipy.stats import rankdata

    resultat = np.full(len(popularity_rank), np.nan, dtype=np.float32)
    connus = np.flatnonzero((popularity_rank > 0) & (frequence > 0))
    tranche = np.floor(np.log2(frequence[connus])).astype(np.int64)
    for valeur in np.unique(tranche):
        dans = connus[tranche == valeur]
        resultat[dans] = (rankdata(popularity_rank[dans]) - 0.5) / len(dans)
    return resultat


def comptes_communs(data: Path | None = None) -> np.ndarray:
    """Nombre de playlists qui contiennent chaque morceau dans la vue COMMUNE À TOUS LES JEUX :
    l'entraînement sans les morceaux cachés de B, V, V2 ni des plis (B2a...). Aucun jeu n'y
    retrouve un de ses morceaux cachés."""
    from banc import cache

    comptes = cache.charger_generateurs(data).nb_playlists_par_morceau().astype(np.int64)
    for nom in cache.plis("B2", data):
        caches = np.asarray(cache.charger_decoupe(nom, data).masques_indices)
        comptes -= np.bincount(caches, minlength=len(comptes))
    return comptes


def construire_recence(data: Path | None = None) -> dict:
    """Écrit `recence.parquet` dans le cache (ligne i = morceau i)."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    pop = socle.morceaux["popularity_rank"].to_numpy()
    complet = socle.morceaux["nb_playlists"].to_numpy()
    vue = cache.charger_generateurs(data).nb_playlists_par_morceau()
    table = pl.DataFrame(
        {
            "recence_validation": recence(pop, vue),
            "recence_test": recence(pop, complet),
            # LA colonne à utiliser, pour V, B, V2, les plis et le test : mêmes valeurs pour un
            # morceau quel que soit le jeu (deux colonnes différentes trahissent le test :
            # validation adverse 0,80 au lieu de 0,65), et sans fuite pour aucun jeu.
            "recence_commune": recence(pop, comptes_communs(data)),
        }
    )
    table.write_parquet(socle.dossier / "recence.parquet", compression="zstd")
    definie = np.isfinite(table["recence_test"].to_numpy())
    return {"morceaux": table.height, "part_definie": round(float(definie.mean()), 4)}


# --------------------------------------------------------------------------------------
# Année estimée (méthode du rapport H1 : les playlists qui portent une année dans leur titre)
# --------------------------------------------------------------------------------------

ANNEE = re.compile(r"(?<!\d)(19[6-9]\d|20[0-2]\d)(?!\d)")
ANNEE_MAX = 2026
MIN_PLAYLISTS_DATEES = 3


def annee_du_titre(titre: str | None) -> int:
    """L'année écrite dans un titre de playlist (« été 2021 » -> 2021), 0 s'il n'y en a pas
    exactement une ou si elle dépasse 2026."""
    trouvees = ANNEE.findall(titre or "")
    if len(trouvees) != 1 or int(trouvees[0]) > ANNEE_MAX:
        return 0
    return int(trouvees[0])


def annee_estimee(indptr, indices, annee_playlist, album, n_morceaux: int):
    """Année estimée de chaque morceau : (année int16, -1 si inconnue ; vrai si datée directement).

    Un morceau présent dans au moins 3 playlists à année reçoit le dixième centile de ces années
    (la plus petite année où il apparaît nettement : une playlist « 2021 » contient aussi des
    morceaux plus anciens, presque jamais de plus récents). Un morceau non daté prend l'année
    médiane des morceaux datés de son album.
    """
    datees = np.flatnonzero(annee_playlist > 0)
    if len(datees) == 0:  # aucune playlist à année : rien n'est daté
        return np.full(n_morceaux, -1, dtype=np.int16), np.zeros(n_morceaux, dtype=bool)
    longueurs = np.diff(indptr)[datees]
    morceaux = np.concatenate([indices[indptr[i] : indptr[i + 1]] for i in datees]).astype(np.int64)
    annees = np.repeat(annee_playlist[datees].astype(np.int16), longueurs)
    ordre = np.lexsort((annees, morceaux))
    morceaux, annees = morceaux[ordre], annees[ordre]
    uniques, debut, compte = np.unique(morceaux, return_index=True, return_counts=True)
    dixieme = annees[debut + np.floor(0.10 * (compte - 1)).astype(np.int64)]
    annee = np.full(n_morceaux, -1, dtype=np.int16)
    assez = compte >= MIN_PLAYLISTS_DATEES
    annee[uniques[assez]] = dixieme[assez]
    directe = annee > 0
    # Extension par l'album : médiane des années des morceaux datés du même album.
    dates = np.flatnonzero(directe & (album >= 0))
    ordre = np.lexsort((annee[dates], album[dates]))
    albums_tries, annees_triees = album[dates][ordre], annee[dates][ordre]
    albums, debut, compte = np.unique(albums_tries, return_index=True, return_counts=True)
    mediane = annees_triees[debut + (compte - 1) // 2]
    annee_de_l_album = np.full(int(album.max()) + 2, -1, dtype=np.int16)
    annee_de_l_album[albums] = mediane
    a_etendre = ~directe & (album >= 0)
    annee[a_etendre] = annee_de_l_album[album[a_etendre]]
    return annee, directe


def construire_annee(data: Path | None = None) -> dict:
    """Écrit `annee.parquet` dans le cache : `annee_validation`, `annee_test` (int16, -1 =
    inconnue) et `directe_validation`, `directe_test` (faux = année héritée de l'album)."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    album = socle.morceaux["album"].to_numpy()
    annee_titre = np.array(
        [annee_du_titre(t) for t in socle.playlists["title"].to_list()], dtype=np.int16
    )
    vue = cache.charger_generateurs(data)
    # Validation : un titre caché par le scénario ne date rien (il serait une fuite).
    annee_vue = np.where(np.asarray(vue.titre_visible), annee_titre, 0).astype(np.int16)
    a_val, d_val = annee_estimee(
        np.asarray(vue.indptr), np.asarray(vue.indices), annee_vue, album, socle.n_morceaux
    )
    a_test, d_test = annee_estimee(
        np.asarray(socle.train_indptr),
        np.asarray(socle.train_indices),
        annee_titre,
        album,
        socle.n_morceaux,
    )
    pl.DataFrame(
        {
            "annee_validation": a_val,
            "annee_test": a_test,
            "directe_validation": d_val,
            "directe_test": d_test,
        }
    ).write_parquet(socle.dossier / "annee.parquet", compression="zstd")
    occurrences = socle.morceaux["nb_playlists"].to_numpy().astype(np.int64)
    return {
        "playlists_a_annee": int((annee_titre > 0).sum()),
        "morceaux_dates_directement": int(d_test.sum()),
        "morceaux_dates_avec_l_album": int((a_test > 0).sum()),
        "part_des_occurrences_datees_directement": round(
            float(occurrences[d_test].sum() / occurrences.sum()), 4
        ),
        "part_des_occurrences_datees": round(
            float(occurrences[a_test > 0].sum() / occurrences.sum()), 4
        ),
    }


# --------------------------------------------------------------------------------------
# Époque étendue à tout le catalogue (méthode du rapport H3)
# --------------------------------------------------------------------------------------

DECENNIE = re.compile(
    r"(?:ann[ée]es?|anos|a[ñn]os)\s*(\d{2})(?!\d)|(?<!\d)(\d{2})\s*'?s\b|(?<!\d)((?:19|20)\d0)\s*'?s\b"
)
NOMBRE = re.compile(r"(?<!\d)(19[5-9]\d|20[0-2]\d)(?!\d)")
POIDS_A_PRIORI = 3.0  # E = (c × e1 + 3 × a priori) / (c + 3)
MIN_APPRENTISSAGE = 5  # le modèle apprend sur les morceaux vus dans au moins 5 playlists datées


def date_du_titre(titre: str | None) -> float:
    """Date portée par un titre de playlist, 0 s'il n'y en a pas.

    Une décennie (« années 80 », « anos 90 », « 80s », « 2000's ») vaut son milieu (1984,5).
    Sinon un seul nombre de 1950 à 2026 vaut cette année, sauf s'il finit par 0 avant 2010
    (« 1980 », « 2000 » désignent une décennie : milieu).
    """
    texte = (titre or "").lower()
    trouve = DECENNIE.search(texte)
    if trouve:
        brut = trouve.group(1) or trouve.group(2) or trouve.group(3)
        valeur = int(brut)
        if valeur < 100:
            valeur += 1900 if valeur >= 30 else 2000
        return valeur - valeur % 10 + 4.5 if 1950 <= valeur <= ANNEE_MAX else 0.0
    nombres = NOMBRE.findall(texte)
    if len(nombres) != 1 or int(nombres[0]) > ANNEE_MAX:
        return 0.0
    valeur = int(nombres[0])
    return valeur + 4.5 if valeur % 10 == 0 and valeur < 2010 else float(valeur)


def indice_brut(indptr, indices, date_playlist, n_morceaux: int):
    """`e1` (date moyenne des playlists datées qui contiennent le morceau, NaN si aucune) et
    `c` (leur nombre)."""
    datees = np.flatnonzero(date_playlist > 0)
    somme = np.zeros(n_morceaux, dtype=np.float64)
    c = np.zeros(n_morceaux, dtype=np.int32)
    for depart in range(0, len(datees), 20_000):
        lot = datees[depart : depart + 20_000]
        morceaux = np.concatenate([indices[indptr[i] : indptr[i + 1]] for i in lot])
        dates = np.repeat(date_playlist[lot], np.diff(indptr)[lot])
        somme += np.bincount(morceaux, weights=dates, minlength=n_morceaux)
        c += np.bincount(morceaux, minlength=n_morceaux).astype(np.int32)
    e1 = np.full(n_morceaux, np.nan, dtype=np.float32)
    e1[c > 0] = (somme[c > 0] / c[c > 0]).astype(np.float32)
    return e1, c


def _secours_par_groupe(groupe: np.ndarray, e1: np.ndarray, c: np.ndarray) -> np.ndarray:
    """Date moyenne des AUTRES morceaux du même groupe (album ou artiste), poids min(c, 20)."""
    poids = np.minimum(c, 20).astype(np.float64)
    valeur = np.where(c > 0, e1, 0).astype(np.float64)
    connu = groupe >= 0
    taille = int(groupe.max()) + 1 if connu.any() else 1
    somme = np.bincount(groupe[connu], weights=(poids * valeur)[connu], minlength=taille)
    total = np.bincount(groupe[connu], weights=poids[connu], minlength=taille)
    resultat = np.full(len(groupe), np.nan, dtype=np.float32)
    reste = total[groupe[connu]] - poids[connu]
    num = somme[groupe[connu]] - (poids * valeur)[connu]
    resultat[connu] = np.where(reste > 1e-9, num / np.where(reste > 1e-9, reste, 1), np.nan)
    return resultat


def secours(indptr, indices, e1, c, album, artiste, n_morceaux: int, lot: int = 100_000):
    """Les voies de secours de chaque morceau, calculées SANS le morceau lui-même :
    `album`, `artiste` (date moyenne des autres morceaux), `propagation` (date moyenne des
    playlists qui le contiennent, la date d'une playlist étant la moyenne de e1 de ses autres
    morceaux, poids c / (c + 2)) et `position` (place moyenne dans la playlist, 0 = début)."""
    v = np.where(c > 0, c / (c + 2.0), 0.0).astype(np.float32)
    ve = (v * np.where(c > 0, e1, 0)).astype(np.float32)
    somme_dates = np.zeros(n_morceaux, dtype=np.float64)
    nombre = np.zeros(n_morceaux, dtype=np.float64)
    somme_positions = np.zeros(n_morceaux, dtype=np.float64)
    occurrences = np.zeros(n_morceaux, dtype=np.float64)
    n = len(indptr) - 1
    for depart in range(0, n, lot):  # par blocs de playlists : mémoire bornée
        fin = min(depart + lot, n)
        a, b = int(indptr[depart]), int(indptr[fin])
        if a == b:
            continue
        morceaux = np.asarray(indices[a:b])
        longueurs = np.diff(indptr[depart : fin + 1]).astype(np.int64)
        pleines = longueurs > 0
        debuts = (indptr[depart:fin][pleines] - a).astype(np.int64)
        s_p = np.add.reduceat(ve[morceaux].astype(np.float64), debuts)
        v_p = np.add.reduceat(v[morceaux].astype(np.float64), debuts)
        ligne = np.repeat(np.arange(int(pleines.sum())), longueurs[pleines])
        reste = v_p[ligne] - v[morceaux]
        date = (s_p[ligne] - ve[morceaux]) / np.where(reste > 1e-6, reste, 1)
        ok = reste > 1e-6
        somme_dates += np.bincount(morceaux[ok], weights=date[ok], minlength=n_morceaux)
        nombre += np.bincount(morceaux[ok], minlength=n_morceaux)
        rang = np.arange(len(morceaux)) - np.repeat(debuts, longueurs[pleines])
        relatif = rang / np.maximum(np.repeat(longueurs[pleines], longueurs[pleines]) - 1, 1)
        somme_positions += np.bincount(morceaux, weights=relatif, minlength=n_morceaux)
        occurrences += np.bincount(morceaux, minlength=n_morceaux)
    propagation = np.full(n_morceaux, np.nan, dtype=np.float32)
    propagation[nombre > 0] = (somme_dates[nombre > 0] / nombre[nombre > 0]).astype(np.float32)
    position = np.full(n_morceaux, np.nan, dtype=np.float32)
    position[occurrences > 0] = somme_positions[occurrences > 0] / occurrences[occurrences > 0]
    return {
        "album": _secours_par_groupe(album, e1, c),
        "artiste": _secours_par_groupe(artiste, e1, c),
        "propagation": propagation,
        "position": position,
        "frequence": np.log1p(occurrences).astype(np.float32),
    }


def _variables(tranche, voies, vecteurs, echelles, pop, recence_) -> np.ndarray:
    """Variables du modèle pour une tranche de morceaux : 128 nombres du vecteur + 7 autres."""
    brut = np.asarray(vecteurs[tranche]).astype(np.float32)
    brut[np.asarray(echelles[tranche]) == 0] = np.nan  # pas de vecteur : inconnu, pas zéro
    rang = pop[tranche].astype(np.float32)
    rang[rang == 0] = np.nan
    autres = [
        voies[n][tranche] for n in ("album", "artiste", "propagation", "frequence", "position")
    ]
    return np.column_stack([brut, *autres, rang, recence_[tranche]]).astype(np.float32)


def _hors_du_modele(a_priori, voies):
    """Un morceau sans AUCUNE voisine datée (absent de la vue, ou seulement dans des playlists
    dont aucun autre morceau n'est daté) n'a pas de `propagation` : le modèle, appris sur des
    morceaux vus dans 5 playlists datées ou plus, lui rend une valeur par défaut (1978,6 ± 4,6
    ans pour les 425 181 morceaux absents de la vue commune ; « White Claw Addict » en 1981).
    Pour eux, l'a priori devient la date de son album, sinon de son artiste, sinon NaN : une
    valeur manquante vaut mieux qu'une fausse année."""
    repli = np.where(np.isfinite(voies["album"]), voies["album"], voies["artiste"])
    return np.where(np.isfinite(voies["propagation"]), a_priori, repli).astype(np.float32)


def corriger_sans_voisin(data: Path | None = None) -> dict:
    """Applique `_hors_du_modele` aux colonnes `epoque_*` déjà écrites, sans réapprendre le
    modèle : l'a priori se relit exactement, a = ((c + 3) × E − c × e1) / 3."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    dates = np.array([date_du_titre(t) for t in socle.playlists["title"].to_list()])
    album = socle.morceaux["album"].to_numpy()
    artiste = socle.morceaux["artiste"].to_numpy()
    vue = cache.charger_generateurs(data)
    colonnes, bilan = {}, {}
    for nom, indptr, indices, d in (
        ("validation", vue.indptr, vue.indices, np.where(np.asarray(vue.titre_visible), dates, 0)),
        ("test", socle.train_indptr, socle.train_indices, dates),
    ):
        indptr, indices = np.asarray(indptr), np.asarray(indices)
        ancien = socle.annee[f"epoque_{nom}"].to_numpy().astype(np.float64)
        e1, c = indice_brut(indptr, indices, d, socle.n_morceaux)
        voies = secours(indptr, indices, e1, c, album, artiste, socle.n_morceaux)
        c = c.astype(np.float64)
        somme = np.where(c > 0, c * np.nan_to_num(e1), 0.0)
        a = np.where(c > 0, ((c + POIDS_A_PRIORI) * ancien - somme) / POIDS_A_PRIORI, ancien)
        a = _hors_du_modele(a, voies).astype(np.float64)
        e = (somme + POIDS_A_PRIORI * a) / (c + POIDS_A_PRIORI)
        e = np.where(np.isfinite(a), e, np.where(c > 0, somme / np.maximum(c, 1), np.nan))
        hors = ~np.isfinite(voies["propagation"])
        colonnes[f"epoque_{nom}"] = e.astype(np.float32)
        bilan[nom] = {
            "sans_voisine_datee": int(hors.sum()),
            "devenus_nan": int((hors & ~np.isfinite(e)).sum()),
            "modifies": int(
                (np.abs(np.nan_to_num(e, nan=-1) - np.nan_to_num(ancien, nan=-1)) > 1e-3).sum()
            ),
        }
    table = socle.annee.drop(list(colonnes))
    table.with_columns([pl.Series(k, v) for k, v in colonnes.items()]).write_parquet(
        socle.dossier / "annee.parquet", compression="zstd"
    )
    return bilan


def epoque_d_une_vue(indptr, indices, date_playlist, socle, recence_, dire=print, graine=0):
    """Indice d'époque E de tous les morceaux pour une vue, et un bilan d'erreur.

    E = (c × e1 + 3 × a priori) / (c + 3). L'a priori vient d'un modèle d'arbres appris sur les
    morceaux vus dans au moins 5 playlists datées ; un cinquième d'entre eux est mis de côté
    pour mesurer l'erreur. Sans assez de morceaux datés : album, sinon playlists voisines,
    sinon artiste.
    """
    import lightgbm as lgb

    n = socle.n_morceaux
    album = socle.morceaux["album"].to_numpy()
    artiste = socle.morceaux["artiste"].to_numpy()
    pop = socle.morceaux["popularity_rank"].to_numpy()
    e1, c = indice_brut(indptr, indices, date_playlist, n)
    voies = secours(indptr, indices, e1, c, album, artiste, n)
    dire(f"e1 connu pour {int((c > 0).sum())} morceaux ; voies de secours calculées")
    repli = np.where(np.isfinite(voies["album"]), voies["album"], voies["propagation"])
    repli = np.where(np.isfinite(repli), repli, voies["artiste"]).astype(np.float32)
    appris = np.flatnonzero(c >= MIN_APPRENTISSAGE)
    bilan = {"morceaux_dates_par_les_titres": int((c > 0).sum()), "appris": int(len(appris))}
    if len(appris) < 200:  # pas assez de playlists datées (données de synthèse) : repli simple
        a_priori = repli
    else:
        rng = np.random.default_rng(graine)
        cote = rng.random(len(appris)) < 0.2
        x = _variables(appris, voies, socle.embeddings, socle.echelles, pop, recence_)
        y = e1[appris]
        reglages = {
            "objective": "regression_l1",
            "learning_rate": 0.06,
            "num_leaves": 63,
            "min_data_in_leaf": 20,
            "feature_fraction": 0.8,
            "verbose": -1,
            "num_threads": 6,
            "seed": graine,
        }
        modele = lgb.train(reglages, lgb.Dataset(x[~cote], y[~cote]), num_boost_round=500)
        erreur = np.abs(modele.predict(x[cote]) - y[cote])
        bilan |= {
            "mis_de_cote": int(cote.sum()),
            "erreur_mediane_ans": round(float(np.median(erreur)), 2),
            "erreur_moyenne_ans": round(float(erreur.mean()), 2),
            "correlation": round(float(np.corrcoef(modele.predict(x[cote]), y[cote])[0, 1]), 3),
            "erreur_mediane_album_seul": round(
                float(np.nanmedian(np.abs(voies["album"][appris][cote] - y[cote]))), 2
            ),
        }
        del x
        dire(
            f"modèle appris sur {int((~cote).sum())} morceaux ; erreur médiane sur "
            f"{int(cote.sum())} "
            f"morceaux mis de côté : {bilan['erreur_mediane_ans']} an"
        )
        a_priori = np.empty(n, dtype=np.float32)
        for depart in range(0, n, 400_000):  # le vecteur Deezer se lit par blocs
            tranche = np.arange(depart, min(depart + 400_000, n))
            a_priori[tranche] = modele.predict(
                _variables(tranche, voies, socle.embeddings, socle.echelles, pop, recence_)
            )
    a_priori = _hors_du_modele(a_priori, voies)
    e = (c * np.where(c > 0, e1, 0) + POIDS_A_PRIORI * a_priori) / (c + POIDS_A_PRIORI)
    e = np.where(np.isfinite(a_priori), e, np.where(c > 0, e1, np.nan)).astype(np.float32)
    bilan["part_des_morceaux_dates"] = round(float(np.isfinite(e).mean()), 4)
    return e, bilan


def construire_epoque(data: Path | None = None, dire=print) -> dict:
    """Ajoute `epoque_validation` et `epoque_test` (float32, année décimale) à `annee.parquet`."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    dates = np.array(
        [date_du_titre(t) for t in socle.playlists["title"].to_list()], dtype=np.float32
    )
    vue = cache.charger_generateurs(data)
    recence_ = socle.recence
    bilans = {}
    colonnes = {}
    for nom, indptr, indices, dates_vue in (
        ("validation", vue.indptr, vue.indices, np.where(np.asarray(vue.titre_visible), dates, 0)),
        ("test", socle.train_indptr, socle.train_indices, dates),
    ):
        dire(f"--- vue « {nom} » : {int((dates_vue > 0).sum())} playlists datées")
        colonnes[f"epoque_{nom}"], bilans[nom] = epoque_d_une_vue(
            np.asarray(indptr),
            np.asarray(indices),
            dates_vue.astype(np.float32),
            socle,
            recence_[f"recence_{nom}"].to_numpy(),
            dire,
        )
    table = socle.annee.drop(["epoque_validation", "epoque_test"], strict=False)
    table.with_columns([pl.Series(k, v) for k, v in colonnes.items()]).write_parquet(
        socle.dossier / "annee.parquet", compression="zstd"
    )
    return bilans


# --------------------------------------------------------------------------------------
# Époque des morceaux VISIBLES d'une playlist, sans sa propre playlist (même règle pour tous)
# --------------------------------------------------------------------------------------
# Dans V, B, V2 et les plis, la playlist à compléter est dans la vue (sa partie visible et son
# titre s'il est montré) : si son titre porte une année, elle date ses propres graines. Le test,
# lui, n'est pas dans la vue. Sans correction, les graines de V et B paraissent plus récentes
# que celles du test (rapport RN1 : 0,6 à 1,6 an). On retire donc, graine par graine, la
# contribution de la playlist elle-même :
# epoque = (c × e1 − date propre + 3 × a priori) / (c − 1 + 3).
# L'a priori se relit exactement dans la colonne déjà calculée : a = ((c + 3) × E − c × e1) / 3.


def _parts_de_l_epoque(indptr, indices, date_playlist, epoque, n_morceaux):
    """(c, somme des dates, a priori) d'une vue, l'a priori relu dans la colonne `epoque`."""
    e1, c = indice_brut(indptr, indices, date_playlist, n_morceaux)
    somme = np.where(c > 0, c * np.nan_to_num(e1), 0.0)
    a_priori = np.where(c > 0, ((c + POIDS_A_PRIORI) * epoque - somme) / POIDS_A_PRIORI, epoque)
    return c.astype(np.float64), somme, a_priori


def epoque_des_visibles(decoupe: str, data: Path | None = None):
    """Par playlist : résumé de l'époque de ses morceaux visibles, SANS sa propre playlist.

    Deux corrections, pour que V, B, V2, les plis et le test se ressemblent :
    1. une graine vue ailleurs : on retire la date du titre de sa propre playlist ;
    2. une graine vue NULLE PART ailleurs (6 % des graines de V et B, présentes dans leur seule
       playlist ; 5,7 % des graines du test, absentes de l'entraînement) : l'époque calculée la
       datait grâce à ses voisines de playlist dans V et B, mais pas au test, où le modèle rend
       une valeur dégénérée (1980 ± 4,5 ans). Pour toutes ces graines, on prend la date moyenne
       des autres morceaux de son album, sinon de son artiste, sinon rien.
    Colonnes : `playlist_idx`, `ep_n` (visibles datés), `ep_med`, `ep_min`, `ep_max`, `ep_q1`,
    `ep_q3`, `ep_std`. La colonne de morceaux qui va avec, pour les candidats : `epoque_validation`
    (V, B, V2), `epoque_test` (test), `par_vue/<pli>.parquet` (plis).
    """
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    dates_titres = np.array([date_du_titre(t) for t in socle.playlists["title"].to_list()])
    album = socle.morceaux["album"].to_numpy()
    artiste = socle.morceaux["artiste"].to_numpy()
    if decoupe == "test":
        epoque = socle.annee["epoque_test"].to_numpy().astype(np.float64)
        indptr, indices = np.asarray(socle.train_indptr), np.asarray(socle.train_indices)
        dates = dates_titres
        g_ptr, g_ind = np.asarray(socle.test_indptr), np.asarray(socle.test_indices)
        graines = [g_ind[g_ptr[i] : g_ptr[i + 1]] for i in range(len(g_ptr) - 1)]
        propres = [0.0] * len(graines)  # le test n'est pas dans la vue
    else:
        d = cache.charger_decoupe(decoupe, data)
        vue = cache.charger_generateurs(data, decoupe=decoupe)
        if decoupe in cache.NOMS_DECOUPES:
            epoque = socle.annee["epoque_validation"].to_numpy().astype(np.float64)
        else:  # un pli : son époque est calculée sur sa vue (`colonnes_de_vue`)
            epoque = pl.read_parquet(cache.dossier_cache(data) / "par_vue" / f"{decoupe}.parquet")
            epoque = epoque["epoque"].to_numpy().astype(np.float64)
        indptr, indices = np.asarray(vue.indptr), np.asarray(vue.indices)
        dates = np.where(np.asarray(vue.titre_visible), dates_titres, 0.0)
        graines = [np.asarray(d.visibles(i)) for i in range(len(d))]
        propres = dates[np.asarray(d.lignes)]
    c, somme, a_priori = _parts_de_l_epoque(indptr, indices, dates, epoque, socle.n_morceaux)
    e1 = np.where(c > 0, somme / np.maximum(c, 1), np.nan)
    secours = _secours_par_groupe(album, e1, c.astype(np.int64))
    secours = np.where(
        np.isfinite(secours), secours, _secours_par_groupe(artiste, e1, c.astype(np.int64))
    )
    presence = np.bincount(indices, minlength=socle.n_morceaux)
    dans_la_vue = 0 if decoupe == "test" else 1  # la playlist elle-même compte-t-elle ?
    par_graine = []
    for g, propre in zip(graines, propres, strict=True):
        if len(g) == 0:
            par_graine.append(np.zeros(0))
            continue
        ailleurs = presence[g] - dans_la_vue
        valeur = epoque[g].copy()
        if propre > 0:  # sa propre playlist date ses graines : on retire sa date
            reste = c[g] - 1
            sans = (somme[g] - propre + POIDS_A_PRIORI * a_priori[g]) / (reste + POIDS_A_PRIORI)
            valeur = np.where(np.isfinite(a_priori[g]), sans, valeur)
        valeur = np.where(ailleurs > 0, valeur, secours[g])  # vue nulle part ailleurs : album
        par_graine.append(valeur)
    n = len(par_graine)
    noms = ("ep_med", "ep_min", "ep_max", "ep_q1", "ep_q3", "ep_std")
    colonnes = {k: np.full(n, np.nan, dtype=np.float32) for k in noms}
    nb = np.zeros(n, dtype=np.int16)
    for i, valeurs in enumerate(par_graine):
        valeurs = valeurs[np.isfinite(valeurs)]
        nb[i] = len(valeurs)
        if len(valeurs):
            q1, med, q3 = np.percentile(valeurs, [25, 50, 75])
            colonnes["ep_med"][i], colonnes["ep_q1"][i], colonnes["ep_q3"][i] = med, q1, q3
            colonnes["ep_min"][i], colonnes["ep_max"][i] = valeurs.min(), valeurs.max()
            colonnes["ep_std"][i] = valeurs.std()
    return pl.DataFrame({"playlist_idx": np.arange(n, dtype=np.int32), "ep_n": nb, **colonnes})


def ecrire_epoque_des_visibles(decoupes=("V", "B", "V2", "test"), data: Path | None = None) -> dict:
    """Écrit `cache/epoque_visibles_<decoupe>.parquet` pour chaque jeu."""
    from banc import cache

    tailles = {}
    for nom in decoupes:
        table = epoque_des_visibles(nom, data)
        table.write_parquet(
            cache.dossier_cache(data) / f"epoque_visibles_{nom}.parquet", compression="zstd"
        )
        tailles[nom] = table.height
    return tailles


# --------------------------------------------------------------------------------------
# Les variables par morceau d'une vue donnée (pour les plis B2a, B2b...)
# --------------------------------------------------------------------------------------


def colonnes_de_vue(decoupe: str, data: Path | None = None, avec_epoque: bool = True, dire=print):
    """Recalcule, sur la vue d'un pli, les variables par morceau qui dépendent de la vue, et les
    écrit dans `cache/par_vue/<decoupe>.parquet` (ligne i = morceau i).

    Pour un pli, les colonnes `*_validation` (calculées sur la vue commune, qui contient les
    playlists du pli ENTIÈRES) seraient une fuite : la fréquence, la part de la version, la
    récence et l'époque d'un morceau caché y comptent la playlist elle-même.
    Colonnes : `nb_playlists` (int32), `part_version`, `epoque` (float32). La récence n'y est pas :
    prendre `cache.charger().recence["recence_commune"]`, la même pour tous les jeux.
    """
    import polars as pl

    from banc import cache, oeuvres

    socle = cache.charger(data)
    vue = cache.charger_generateurs(data, decoupe=decoupe)
    comptes = vue.nb_playlists_par_morceau()
    pop = socle.morceaux["popularity_rank"].to_numpy()
    # Pas de récence ici : prendre `recence_commune` (une seule colonne pour tous les jeux).
    colonnes = {"nb_playlists": comptes.astype(np.int32)}
    chemin_oeuvres = cache.dossier_cache(data) / "oeuvres.parquet"
    if chemin_oeuvres.exists():
        oeuvre = pl.read_parquet(chemin_oeuvres, columns=["oeuvre"])["oeuvre"].to_numpy()
        colonnes["part_version"] = oeuvres.parts(oeuvre, comptes)
    if avec_epoque:
        dates = np.array(
            [date_du_titre(t) for t in socle.playlists["title"].to_list()], dtype=np.float32
        )
        dates = np.where(np.asarray(vue.titre_visible), dates, 0).astype(np.float32)
        colonnes["epoque"], bilan = epoque_d_une_vue(
            np.asarray(vue.indptr),
            np.asarray(vue.indices),
            dates,
            socle,
            recence(pop, comptes),
            dire,
        )
        dire(f"{decoupe} : époque, {bilan}")
    sortie = cache.dossier_cache(data) / "par_vue"
    sortie.mkdir(parents=True, exist_ok=True)
    pl.DataFrame(colonnes).write_parquet(sortie / f"{decoupe}.parquet", compression="zstd")
    return {
        "decoupe": decoupe,
        "colonnes": list(colonnes),
        "occurrences_de_la_vue": int(comptes.sum()),
    }


# --------------------------------------------------------------------------------------
# Son : audio réduit à 64 dimensions
# --------------------------------------------------------------------------------------


def _unitaires(matrice: np.ndarray) -> np.ndarray:
    m = np.asarray(matrice, dtype=np.float32)
    normes = np.linalg.norm(m, axis=1, keepdims=True)
    return np.divide(m, normes, out=np.zeros_like(m), where=normes > 0)


def ajuster_acp(vecteurs: np.ndarray, dimensions: int = DIMENSIONS):
    """ACP sur des vecteurs unitaires : renvoie (moyenne, axes `(dimensions, d)`)."""
    x = _unitaires(vecteurs)
    moyenne = x.mean(axis=0)
    x -= moyenne
    covariance = (x.T @ x) / len(x)
    valeurs, axes = np.linalg.eigh(covariance.astype(np.float64))
    ordre = np.argsort(valeurs)[::-1][:dimensions]
    part = float(valeurs[ordre].sum() / valeurs.sum())
    return moyenne.astype(np.float32), axes[:, ordre].T.astype(np.float32), part


def projeter(vecteurs: np.ndarray, moyenne: np.ndarray, axes: np.ndarray) -> np.ndarray:
    """Vecteurs réduits, float16. Une ligne nulle en entrée reste nulle en sortie."""
    x = _unitaires(vecteurs)
    presents = np.abs(x).sum(axis=1) > 0
    reduit = (x - moyenne) @ axes.T
    reduit[~presents] = 0
    return reduit.astype(np.float16)


def construire_audio(data: Path | None = None, dire=print, lot: int = 100_000) -> dict:
    """Écrit `audio64.npy` (n_morceaux × 64, float16, aligné sur les entiers) dans le cache.

    Lecture séquentielle du gros fichier audio (une seule passe), moins de 1,5 Go de mémoire.
    """
    from banc import cache

    debut = time.perf_counter()
    socle = cache.charger(data)
    audio, ligne = socle.audio, np.asarray(socle.audio_ligne)
    if audio is None:
        raise FileNotFoundError("Embeddings audio absents : `python -m banc.cache --audio-seul`.")
    n_lignes = int(ligne.max()) + 1
    # ACP sur un échantillon de 100 000 morceaux, pris dans les plus fréquents (ceux qui comptent).
    avec = np.flatnonzero(ligne >= 0)
    rng = np.random.default_rng(3)
    echantillon = np.sort(
        ligne[rng.choice(avec[:2_000_000], min(100_000, len(avec)), replace=False)]
    )
    moyenne, axes, part = ajuster_acp(audio[echantillon])
    dire(
        f"[{time.perf_counter() - debut:5.0f} s] ACP ajustée : {DIMENSIONS} axes portent "
        f"{100 * part:.1f} % de la variation"
    )
    morceau_de_la_ligne = np.full(n_lignes, -1, dtype=np.int64)
    morceau_de_la_ligne[ligne[avec]] = avec
    reduit = np.zeros((socle.n_morceaux, DIMENSIONS), dtype=np.float16)
    for depart in range(0, n_lignes, lot):  # dans l'ordre du fichier : le disque ne revient pas
        cibles = morceau_de_la_ligne[depart : depart + lot]
        bloc = projeter(audio[depart : depart + len(cibles)], moyenne, axes)
        reduit[cibles[cibles >= 0]] = bloc[cibles >= 0]
    np.save(socle.dossier / "audio64.npy", reduit)
    np.savez(socle.dossier / "audio64_acp.npz", moyenne=moyenne, axes=axes)
    return {
        "morceaux_avec_audio": int(len(avec)),
        "part_de_variation": round(part, 4),
        "duree_s": round(time.perf_counter() - debut, 1),
    }


def audio_reduit(data: Path | None = None) -> np.ndarray:
    """Matrice `(n_morceaux, 64)` float16 mappée ; ligne nulle = pas d'audio."""
    from banc import cache

    return np.load(cache.dossier_cache(data) / "audio64.npy", mmap_mode="r")


def _entree(nom_decoupe: str, data: Path | None = None):
    """(visibles_indptr, visibles_indices) d'une découpe, ou du test."""
    from banc import cache

    if nom_decoupe == "test":
        socle = cache.charger(data)
        return np.asarray(socle.test_indptr), np.asarray(socle.test_indices)
    decoupe = cache.charger_decoupe(nom_decoupe, data)
    return np.asarray(decoupe.visibles_indptr), np.asarray(decoupe.visibles_indices)


def centres_audio(nom_decoupe: str, data: Path | None = None):
    """Par playlist : centre (unitaire) des vecteurs audio réduits de ses morceaux visibles,
    homogénéité (norme de la moyenne des vecteurs unitaires : 1 = tous pareils) et nombre de
    visibles qui ont un vecteur audio. Centre nul si aucun visible n'a d'audio."""
    reduit = audio_reduit(data)
    indptr, indices = _entree(nom_decoupe, data)
    n = len(indptr) - 1
    centres = np.zeros((n, reduit.shape[1]), dtype=np.float32)
    homogeneite = np.full(n, np.nan, dtype=np.float32)
    avec_audio = np.zeros(n, dtype=np.int16)
    for i in range(n):
        v = _unitaires(reduit[np.sort(indices[indptr[i] : indptr[i + 1]])])
        v = v[np.abs(v).sum(axis=1) > 0]
        avec_audio[i] = len(v)
        if len(v):
            moyenne = v.mean(axis=0)
            norme = float(np.linalg.norm(moyenne))
            homogeneite[i] = norme
            centres[i] = moyenne / max(norme, 1e-9)
    return centres, homogeneite, avec_audio


def cos_audio(nom_decoupe: str, playlist_idx, track_idx, data: Path | None = None) -> np.ndarray:
    """Cosinus entre le centre audio des visibles de chaque playlist et chaque morceau candidat.

    `playlist_idx` : ligne dans la découpe (ou dans le test) ; `track_idx` : entier de morceau.
    Un tableau float32 par couple ; NaN si le morceau ou la playlist n'a pas d'audio.
    Les centres d'une découpe sont calculés une fois puis gardés en mémoire.
    """
    cle = (nom_decoupe, str(data))
    if cle not in _CENTRES:
        _CENTRES[cle] = centres_audio(nom_decoupe, data)[0]
    centres = _CENTRES[cle]
    reduit = audio_reduit(data)
    playlist_idx, track_idx = np.asarray(playlist_idx), np.asarray(track_idx)
    resultat = np.full(len(track_idx), np.nan, dtype=np.float32)
    for depart in range(0, len(track_idx), 500_000):  # par lots : mémoire bornée
        tranche = slice(depart, depart + 500_000)
        morceaux = _unitaires(reduit[track_idx[tranche]])
        centre = centres[playlist_idx[tranche]]
        valeur = (morceaux * centre).sum(axis=1)
        absent = (np.abs(morceaux).sum(axis=1) == 0) | (np.abs(centre).sum(axis=1) == 0)
        valeur[absent] = np.nan
        resultat[tranche] = valeur
    return resultat


_CENTRES: dict = {}


def table_audio(nom_decoupe: str, data: Path | None = None):
    """Table polars par playlist : `playlist_idx`, `audio_homogeneite`, `audio_nb_visibles`."""
    import polars as pl

    _, homogeneite, avec_audio = centres_audio(nom_decoupe, data)
    return pl.DataFrame(
        {
            "playlist_idx": np.arange(len(homogeneite), dtype=np.int32),
            "audio_homogeneite": homogeneite,
            "audio_nb_visibles": avec_audio,
        }
    )


def ecrire_tables_audio(decoupes=("V", "B", "V2", "test"), data: Path | None = None) -> dict:
    """Écrit `audio_playlists_<decoupe>.parquet` dans le cache : une ligne par playlist, avec
    `playlist_idx`, `audio_homogeneite`, `audio_nb_visibles` et le centre audio `c00` à `c63`."""
    import polars as pl

    from banc import cache

    tailles = {}
    for nom in decoupes:
        centres, homogeneite, avec_audio = centres_audio(nom, data)
        colonnes = {
            "playlist_idx": np.arange(len(centres), dtype=np.int32),
            "audio_homogeneite": homogeneite,
            "audio_nb_visibles": avec_audio,
        }
        colonnes |= {f"c{j:02d}": centres[:, j] for j in range(centres.shape[1])}
        chemin = cache.dossier_cache(data) / f"audio_playlists_{nom}.parquet"
        pl.DataFrame(colonnes).write_parquet(chemin, compression="zstd")
        tailles[nom] = len(centres)
    return tailles


if __name__ == "__main__":
    quoi = sys.argv[1] if len(sys.argv) > 1 else ""
    if quoi == "recence":
        print(construire_recence())
    elif quoi == "audio":
        from banc import ressources

        with ressources.reserver(
            "lourd", 1.8, "audio réduit à 64 dimensions", "socle", attendre_s=3600, marge_go=0.4
        ):
            print(construire_audio())
    elif quoi == "annee":
        print(construire_annee())
    elif quoi == "epoque":
        from banc import ressources
        from banc.journal import memoire_max_mo

        with ressources.reserver(
            "lourd",
            2.5,
            "époque étendue à tout le catalogue",
            "socle",
            attendre_s=3600,
            marge_go=0.4,
        ):
            bilan = construire_epoque()
        print(bilan, "pic", round(memoire_max_mo()), "Mo")
    elif quoi == "par_vue":
        from banc import ressources

        for nom in sys.argv[2:]:
            with ressources.reserver(
                "lourd",
                2.5,
                f"variables par morceau de la vue {nom}",
                "socle",
                attendre_s=3600,
                marge_go=0.4,
            ):
                print(colonnes_de_vue(nom))
    elif quoi == "epoque_visibles":
        from banc import ressources

        with ressources.reserver(
            "lourd", 2.5, "époque des graines", "socle", attendre_s=3600, marge_go=0.4
        ):
            print(ecrire_epoque_des_visibles(tuple(sys.argv[2:]) or ("V", "B", "V2", "test")))
    elif quoi == "epoque_sans_voisin":
        from banc import ressources

        with ressources.reserver(
            "lourd", 1.5, "époque des morceaux sans voisine datée", "socle", attendre_s=3600
        ):
            print(corriger_sans_voisin())
    elif quoi == "tables":
        print(ecrire_tables_audio())
    else:
        print(__doc__)
