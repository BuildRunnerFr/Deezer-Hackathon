"""Deux contrôles à passer avant de brûler un créneau de dépôt.

1. VALIDATION ADVERSE : les variables du reclasseur ont-elles la même tête sur le test que sur
   la validation ? Un petit classifieur essaie de distinguer les lignes des deux tables ; son
   AUC vaut 0,5 s'il n'y arrive pas (bon signe), 1 s'il y arrive toujours.

       python -m banc.depot_final adverse <table_V> <table_test> [lignes] [variables_a_ecarter]

   Une table = un fichier Parquet, ou un dossier de `lot-*.parquet` ; plusieurs tables d'un
   même côté se joignent par `+` (`table/V/s7_pair+table/V/s7_impair`). `lignes` : taille de
   l'échantillon par côté (200 000 par défaut) ; `variables_a_ecarter` : liste séparée par des
   virgules, pour voir ce qui reste du décalage une fois les coupables retirées. Au-dessus de 0,52
   (repère du rapport X7), les variables listées sont à recaler avant de déposer.

2. CONTRÔLE D'UN FICHIER DE DÉPÔT contre un fichier de référence déjà déposé :

       python -m banc.depot_final fichier <candidat.csv> <reference.csv>

   Format (via `banc.soumission.valider`), recouvrement des 50 morceaux par scénario, part de
   morceaux jamais vus à l'entraînement, popularité des morceaux proposés, versions en double.
   Un fichier anormal se voit ici, pas au classement.

3. CONVERTIR des prédictions en entiers (venues d'un Mac) en fichier de dépôt contrôlé :

       python -m banc.depot_final convertir <predictions.parquet> <sortie.csv> [reference.csv]

   Le parquet porte `playlist_idx` (ligne dans `socle.test`), `track_idx` (entier du socle) et
   `rang` (1 à 50). La commande vérifie les 7 000 playlists, retire morceaux visibles et
   doublons, complète par les morceaux les plus fréquents en le signalant, écrit le CSV du
   site, le fait valider par `banc.soumission.valider`, puis le compare à la référence (par
   défaut : le CSV le plus récent de `RACINE/soumissions`).

4. NOTER des prédictions de V annoncées par une autre machine, avant de les croire :

       python -m banc.depot_final convertir <predictions_V.parquet> --decoupe V

   Même format (`playlist_idx` = ligne de `cache.charger_decoupe("V")`). Score officiel
   global et par scénario, écrit au journal. Aucun CSV.

   `python -m banc.depot_final entiers <fichier.csv> <sortie.parquet>` fait le chemin inverse.

5. CONTRÔLES DE PROVENANCE (128 playlists facultatives, hors score) : ajouter `--controles cooc`
   (cooccurrence sur tout le fichier d'entraînement fourni, y compris ses 512 playlists de
   contrôle) ou `--controles <parquet>` à `convertir`. Le fichier est alors validé selon les
   règles du script officiel, contrôles passés en playlists facultatives.

Lecture seule, léger (moins de 1 Go), aucun verrou nécessaire. Rien n'est envoyé.
"""

import sys
from pathlib import Path

import numpy as np

CLES = ("playlist_idx", "track_idx", "etiquette")
SEUIL_AUC = 0.52  # repère du rapport X7 : au-delà, des variables sont à recaler


# --------------------------------------------------------------------------------------
# 1. Validation adverse
# --------------------------------------------------------------------------------------


def lire_table(chemins: str, n_lignes: int, graine: int = 0):
    """Échantillon d'environ `n_lignes` lignes d'une table (fichier, dossier de lots, ou
    plusieurs joints par `+`), tiré lot par lot pour ne jamais tout charger."""
    import polars as pl

    fichiers = []
    for chemin in str(chemins).split("+"):
        chemin = Path(chemin)
        if not chemin.exists():
            raise FileNotFoundError(f"Table introuvable : {chemin}")
        fichiers += sorted(chemin.glob("*.parquet")) if chemin.is_dir() else [chemin]
    if not fichiers:
        raise FileNotFoundError(f"Aucun fichier Parquet dans {chemins}")
    total = sum(pl.scan_parquet(f).select(pl.len()).collect().item() for f in fichiers)
    part = min(1.0, n_lignes / max(total, 1))
    morceaux = [
        pl.read_parquet(f).sample(fraction=part, seed=graine + i) for i, f in enumerate(fichiers)
    ]
    return pl.concat(morceaux, how="diagonal_relaxed"), total


def auc(scores: np.ndarray, classe: np.ndarray) -> float:
    """Aire sous la courbe ROC par les rangs (0,5 = hasard) ; ex æquo au rang moyen."""
    from scipy.stats import rankdata

    positifs = classe.astype(bool)
    n1, n0 = int(positifs.sum()), int((~positifs).sum())
    if n1 == 0 or n0 == 0:
        return 0.5
    rangs = rankdata(scores)
    return float((rangs[positifs].sum() - n1 * (n1 + 1) / 2) / (n1 * n0))


def adverse(table_a, table_b, n_plis: int = 3, graine: int = 0) -> dict:
    """Compare deux tables polars de variables (A = validation, B = test).

    Renvoie l'AUC d'un classifieur LightGBM (validation croisée par playlist entière, pour
    qu'il n'apprenne pas à reconnaître une playlist), et pour chaque variable son AUC prise
    seule, sa moyenne des deux côtés et l'écart en écarts-types.
    """
    import lightgbm as lgb
    import polars as pl

    numeriques = [
        c
        for c in table_a.columns
        if c in table_b.columns and c not in CLES and table_a[c].dtype.is_numeric()
    ]
    if not numeriques:
        raise ValueError("Aucune variable numérique commune aux deux tables.")
    absentes = sorted((set(table_a.columns) ^ set(table_b.columns)) - set(CLES))
    x = pl.concat([table_a.select(numeriques), table_b.select(numeriques)], how="vertical_relaxed")
    x = x.cast(pl.Float32).to_numpy()
    y = np.r_[np.zeros(table_a.height), np.ones(table_b.height)].astype(np.int8)
    # Plis par playlist entière : (côté, playlist) -> pli.
    if "playlist_idx" in table_a.columns and "playlist_idx" in table_b.columns:
        playlists = np.r_[table_a["playlist_idx"].to_numpy(), table_b["playlist_idx"].to_numpy()]
    else:
        playlists = np.arange(len(y))
    rng = np.random.default_rng(graine)
    cle = playlists.astype(np.int64) * 2 + y
    uniques, inverse = np.unique(cle, return_inverse=True)
    pli = rng.integers(0, n_plis, len(uniques))[inverse]
    proba = np.zeros(len(y))
    gains = np.zeros(len(numeriques))
    reglages = {
        "objective": "binary",
        "learning_rate": 0.1,
        "num_leaves": 15,
        "min_data_in_leaf": 50,
        "feature_fraction": 0.8,
        "verbose": -1,
        "num_threads": 4,
        "seed": graine,
    }
    for k in range(n_plis):
        dedans = pli != k
        modele = lgb.train(reglages, lgb.Dataset(x[dedans], y[dedans]), num_boost_round=80)
        proba[~dedans] = modele.predict(x[~dedans])
        gains += modele.feature_importance(importance_type="gain")
    variables = []
    for j, nom in enumerate(numeriques):
        colonne = x[:, j]
        connu = ~np.isnan(colonne)
        a, b = colonne[connu & (y == 0)], colonne[connu & (y == 1)]
        ecart_type = float(np.concatenate([a, b]).std()) if len(a) + len(b) else 0.0
        variables.append(
            {
                "variable": nom,
                "auc_seule": auc(colonne[connu], y[connu]) if connu.any() else 0.5,
                "moyenne_a": float(a.mean()) if len(a) else float("nan"),
                "moyenne_b": float(b.mean()) if len(b) else float("nan"),
                "ecart_en_ecarts_types": (
                    float((b.mean() - a.mean()) / ecart_type)
                    if ecart_type > 0 and len(a) and len(b)
                    else 0.0
                ),
                "part_du_gain": float(gains[j] / gains.sum()) if gains.sum() > 0 else 0.0,
            }
        )
    variables.sort(key=lambda v: (-abs(v["auc_seule"] - 0.5), -v["part_du_gain"]))
    valeur = auc(proba, y)
    return {
        "auc": valeur,
        "decalage": valeur > SEUIL_AUC,
        "lignes_a": table_a.height,
        "lignes_b": table_b.height,
        "n_variables": len(numeriques),
        "variables_absentes_d_un_cote": absentes,
        "variables": variables,
    }


def afficher_adverse(resultat: dict, n: int = 10) -> str:
    verdict = (
        f"DÉCALAGE (AUC > {SEUIL_AUC}) : recaler les variables ci-dessous avant de déposer"
        if resultat["decalage"]
        else f"pas de décalage détecté (AUC ≤ {SEUIL_AUC})"
    )
    lignes = [
        f"Validation adverse : {resultat['lignes_a']} lignes (A, validation) contre "
        f"{resultat['lignes_b']} (B, test), {resultat['n_variables']} variables",
        f"AUC du classifieur : {resultat['auc']:.4f}  ->  {verdict}",
    ]
    if resultat["variables_absentes_d_un_cote"]:
        lignes.append(
            f"Variables présentes d'un seul côté : {resultat['variables_absentes_d_un_cote']}"
        )
    lignes.append(
        f"Les {n} variables qui trahissent le plus (AUC de la variable seule, 0,5 = rien) :"
    )
    lignes.append(
        f"  {'variable':<34}{'AUC seule':>10}{'moy. A':>12}{'moy. B':>12}"
        f"{'écart (σ)':>11}{'gain':>8}"
    )
    for v in resultat["variables"][:n]:
        lignes.append(
            f"  {v['variable']:<34}{v['auc_seule']:>10.4f}{v['moyenne_a']:>12.4g}"
            f"{v['moyenne_b']:>12.4g}"
            f"{v['ecart_en_ecarts_types']:>+11.3f}{100 * v['part_du_gain']:>7.1f}%"
        )
    lignes.append(
        f"Les {n} variables dont le classifieur se sert le plus (part du gain) : une variable peut "
        "trahir en combinaison sans trahir seule"
    )
    for v in sorted(resultat["variables"], key=lambda v: -v["part_du_gain"])[:n]:
        lignes.append(
            f"  {v['variable']:<34}{v['auc_seule']:>10.4f}{v['moyenne_a']:>12.4g}"
            f"{v['moyenne_b']:>12.4g}{v['ecart_en_ecarts_types']:>+11.3f}"
            f"{100 * v['part_du_gain']:>7.1f}%"
        )
    return "\n".join(lignes)


# --------------------------------------------------------------------------------------
# 2. Contrôle d'un fichier de dépôt contre une référence
# --------------------------------------------------------------------------------------


def comparer_depots(
    candidat: np.ndarray,
    reference: np.ndarray,
    scenarios: np.ndarray,
    n_morceaux_train: int,
    oeuvre: np.ndarray | None = None,
) -> dict:
    """Statistiques de deux dépôts `(n, 50)` en entiers de morceaux (0 = le plus fréquent).

    Par scénario : nombre moyen de morceaux communs sur 50, part de playlists au même premier
    morceau. Par fichier : part de morceaux jamais vus à l'entraînement, rang de fréquence
    (médiane, parts dans le top 1 000 / 100 000), nombre de morceaux distincts, part de listes
    portant deux versions d'une même œuvre. `alertes` : ce qui mérite un regard avant dépôt.
    """
    n, k = candidat.shape
    if reference.shape != candidat.shape:
        raise ValueError(f"Formes différentes : {candidat.shape} et {reference.shape}.")
    base = np.int64(max(int(candidat.max()), int(reference.max())) + 1)
    lignes = np.arange(n, dtype=np.int64)[:, None] * base
    communs = np.isin(candidat + lignes, reference + lignes).sum(axis=1)

    def profil(pred: np.ndarray) -> dict:
        compte = np.bincount(pred.ravel())
        profil = {
            "jamais_vus_a_l_entrainement": float((pred >= n_morceaux_train).mean()),
            "rang_de_frequence_median": int(np.median(pred)),
            "dans_le_top_1000": float((pred < 1000).mean()),
            "dans_le_top_100000": float((pred < 100_000).mean()),
            "morceaux_distincts": int((compte > 0).sum()),
            "morceau_le_plus_propose_part_des_playlists": float(compte.max() / n),
            "listes_avec_un_doublon": float(
                np.mean([len(set(liste)) < k for liste in pred.tolist()])
            ),
        }
        if oeuvre is not None:
            o = np.sort(oeuvre[pred], axis=1)
            profil["listes_avec_deux_versions_d_une_oeuvre"] = float(
                (o[:, 1:] == o[:, :-1]).any(axis=1).mean()
            )
        return profil

    par_scenario = {}
    for nom in dict.fromkeys(scenarios.tolist()):
        choix = scenarios == nom
        par_scenario[str(nom)] = {
            "playlists": int(choix.sum()),
            "morceaux_communs_sur_50": float(communs[choix].mean()),
            "meme_premier_morceau": float((candidat[choix, 0] == reference[choix, 0]).mean()),
            "listes_identiques": float((communs[choix] == k).mean()),
            "aucun_morceau_commun": float((communs[choix] == 0).mean()),
        }
    resultat = {
        "morceaux_communs_sur_50": float(communs.mean()),
        "par_scenario": par_scenario,
        "candidat": profil(candidat),
        "reference": profil(reference),
    }
    alertes = []
    c, r = resultat["candidat"], resultat["reference"]
    if c["listes_avec_un_doublon"] > 0:
        alertes.append("des listes contiennent deux fois le même morceau")
    if c["jamais_vus_a_l_entrainement"] > max(0.01, 3 * r["jamais_vus_a_l_entrainement"]):
        alertes.append(
            f"{100 * c['jamais_vus_a_l_entrainement']:.2f} % de morceaux jamais vus à "
            "l'entraînement "
            f"(référence : {100 * r['jamais_vus_a_l_entrainement']:.2f} %)"
        )
    if c["morceau_le_plus_propose_part_des_playlists"] > 0.5:
        alertes.append(
            "un même morceau est proposé à plus de la moitié des playlists (repli massif ?)"
        )
    if c["morceaux_distincts"] < 0.25 * r["morceaux_distincts"]:
        alertes.append("quatre fois moins de morceaux distincts que la référence")
    if not 0.2 <= (c["rang_de_frequence_median"] + 1) / (r["rang_de_frequence_median"] + 1) <= 5:
        alertes.append(
            "popularité médiane des morceaux très différente de la référence (facteur 5)"
        )
    for nom, s in par_scenario.items():
        if s["aucun_morceau_commun"] > 0.5:
            alertes.append(
                f"{nom} : plus de la moitié des playlists sans aucun morceau commun "
                "avec la référence"
            )
    resultat["alertes"] = alertes
    return resultat


def lire_depot(chemin: Path, socle, ids=None) -> np.ndarray:
    """Lit un CSV de dépôt et le valide ; rend `(7000, 50)` entiers dans l'ordre du test.

    `ids` : la colonne `song_id` du socle (lue une seule fois quand on compare deux fichiers).
    """
    import polars as pl

    from banc import soumission
    from banc.donnees import Playlist

    if ids is None:
        ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    bornes = np.asarray(socle.test_indptr)
    graines = ids.gather(np.asarray(socle.test_indices)).to_list()
    ids_test = socle.test["playlist_id"].to_list()
    test = [
        Playlist(pid, None, graines[bornes[i] : bornes[i + 1]]) for i, pid in enumerate(ids_test)
    ]
    soumission.valider(Path(chemin), test)  # lève ValueError avec les dix premiers défauts
    table = pl.read_csv(chemin).filter(pl.col("playlist_id").is_in(ids_test))
    entiers = (
        pl.DataFrame({"track_id": ids})
        .with_row_index("entier")
        .join(table.select("track_id").unique(), on="track_id", how="inner")
    )
    rang_playlist = pl.DataFrame({"playlist_id": ids_test}).with_row_index("ligne")
    table = table.join(entiers, on="track_id", how="left").join(rang_playlist, on="playlist_id")
    if table["entier"].null_count():
        raise ValueError(
            f"{table['entier'].null_count()} morceaux inconnus du socle dans {chemin}."
        )
    pred = np.full((len(ids_test), 50), -1, dtype=np.int64)
    pred[table["ligne"].to_numpy(), table["rank"].to_numpy() - 1] = table["entier"].to_numpy()
    return pred


def afficher_depots(resultat: dict, nom_candidat: str, nom_reference: str) -> str:
    lignes = [
        f"Candidat : {nom_candidat}   Référence : {nom_reference}",
        f"Morceaux communs sur 50, toutes playlists : {resultat['morceaux_communs_sur_50']:.1f}",
        f"  {'scénario':<18}{'playlists':>10}{'communs/50':>12}{'même n° 1':>11}"
        f"{'identiques':>12}{'rien en commun':>16}",
    ]
    for nom, s in resultat["par_scenario"].items():
        lignes.append(
            f"  {nom:<18}{s['playlists']:>10}{s['morceaux_communs_sur_50']:>12.1f}"
            f"{100 * s['meme_premier_morceau']:>10.1f}%{100 * s['listes_identiques']:>11.1f}%"
            f"{100 * s['aucun_morceau_commun']:>15.1f}%"
        )
    lignes.append(f"  {'mesure':<46}{'candidat':>14}{'référence':>14}")
    for cle in resultat["candidat"]:
        c, r = resultat["candidat"][cle], resultat["reference"][cle]
        if isinstance(c, int):
            lignes.append(f"  {cle:<46}{c:>14}{r:>14}")
        else:
            lignes.append(f"  {cle:<46}{100 * c:>13.2f}%{100 * r:>13.2f}%")
    if resultat["alertes"]:
        lignes += ["ALERTES :"] + [f"  - {a}" for a in resultat["alertes"]]
    else:
        lignes.append("Aucune alerte : le fichier ressemble à la référence sur ces mesures.")
    return "\n".join(lignes)


def controler_fichier(candidat: Path, reference: Path) -> dict:
    """Valide les deux CSV puis les compare (voir `comparer_depots`)."""
    import polars as pl

    from banc import cache

    socle = cache.charger()
    try:
        oeuvre = socle.oeuvres["oeuvre"].to_numpy()
    except FileNotFoundError:
        oeuvre = None
    ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    return comparer_depots(
        lire_depot(candidat, socle, ids),
        lire_depot(reference, socle, ids),
        socle.test["scenario"].to_numpy(),
        socle.n_morceaux_train,
        oeuvre,
    )


# --------------------------------------------------------------------------------------
# 3. Convertir des prédictions en entiers en fichier de dépôt ; noter des prédictions de V
# --------------------------------------------------------------------------------------


def lire_predictions(chemin: Path, n_playlists: int) -> np.ndarray:
    """Lit un parquet (`playlist_idx`, `track_idx`, `rang`) en tableau `(n, 50)`, -1 = vide.

    Refuse un numéro de playlist hors bornes, un rang hors de 1 à 50 ou une place prise deux
    fois : ce sont des erreurs de fabrication, pas des trous à combler.
    """
    import polars as pl

    table = pl.read_parquet(chemin)
    if "rang" not in table.columns and "rank" in table.columns:
        table = table.rename({"rank": "rang"})
    manquantes = {"playlist_idx", "track_idx", "rang"} - set(table.columns)
    if manquantes:
        raise ValueError(f"Colonnes manquantes dans {chemin} : {sorted(manquantes)}")
    playlists = table["playlist_idx"].to_numpy().astype(np.int64)
    morceaux = table["track_idx"].to_numpy().astype(np.int64)
    rangs = table["rang"].to_numpy().astype(np.int64)
    if len(playlists) and (playlists.min() < 0 or playlists.max() >= n_playlists):
        raise ValueError(f"playlist_idx hors de 0 à {n_playlists - 1} dans {chemin}")
    if len(rangs) and (rangs.min() < 1 or rangs.max() > 50):
        raise ValueError(f"rang hors de 1 à 50 dans {chemin}")
    if len(np.unique(playlists * 64 + rangs)) != len(rangs):
        raise ValueError(f"Une même place (playlist, rang) est donnée deux fois dans {chemin}")
    pred = np.full((n_playlists, 50), -1, dtype=np.int64)
    pred[playlists, rangs - 1] = morceaux
    return pred


def reparer(pred, visibles_indptr, visibles_indices, frequents) -> tuple[np.ndarray, dict]:
    """Rend des listes pleines de 50 morceaux distincts et jamais visibles.

    Retire les morceaux visibles et les doublons (on garde la première place), resserre les
    rangs, puis complète par `frequents` (morceaux du plus au moins fréquent). Le bilan compte
    ce qui a été touché : un fichier sain a un bilan à zéro.
    """
    n = len(pred)
    sortie = np.empty((n, 50), dtype=np.int64)
    bilan = {
        "playlists": n,
        "playlists_incompletes": 0,
        "playlists_vides": 0,
        "morceaux_visibles_retires": 0,
        "doublons_retires": 0,
        "places_completees": 0,
        "exemples": [],
    }
    for i in range(n):
        visibles = set(visibles_indices[visibles_indptr[i] : visibles_indptr[i + 1]].tolist())
        gardes, vus = [], set()
        for morceau in pred[i].tolist():
            if morceau < 0:
                continue
            if morceau in visibles:
                bilan["morceaux_visibles_retires"] += 1
            elif morceau in vus:
                bilan["doublons_retires"] += 1
            else:
                vus.add(morceau)
                gardes.append(morceau)
        manque = 50 - len(gardes)
        if manque:
            bilan["playlists_incompletes"] += 1
            bilan["playlists_vides"] += not gardes
            bilan["places_completees"] += manque
            if len(bilan["exemples"]) < 10:
                bilan["exemples"].append(i)
            for morceau in frequents.tolist():
                if morceau not in vus and morceau not in visibles:
                    vus.add(morceau)
                    gardes.append(morceau)
                    if len(gardes) == 50:
                        break
        sortie[i] = gardes
    return sortie, bilan


def afficher_bilan(bilan: dict) -> str:
    if not bilan["playlists_incompletes"]:
        return (
            f"{bilan['playlists']} playlists, 50 morceaux distincts chacune, aucun morceau "
            "visible : rien à réparer."
        )
    return (
        f"RÉPARÉ : {bilan['playlists_incompletes']} playlists incomplètes sur "
        f"{bilan['playlists']} (dont {bilan['playlists_vides']} vides), "
        f"{bilan['places_completees']} places complétées par les morceaux les plus fréquents ; "
        f"{bilan['morceaux_visibles_retires']} morceaux visibles et "
        f"{bilan['doublons_retires']} doublons retirés. "
        f"Premières lignes touchées : {bilan['exemples']}"
    )


def ecrire_csv(pred: np.ndarray, socle, sortie: Path, ids=None) -> None:
    """Écrit le CSV du site (ordre du test, rangs 1 à 50) et le fait valider."""
    import polars as pl

    from banc import soumission
    from banc.donnees import Playlist

    if ids is None:
        ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    bornes = np.asarray(socle.test_indptr)
    graines = ids.gather(np.asarray(socle.test_indices)).to_list()
    noms = np.array(ids.gather(pred.ravel()).to_list(), dtype=object).reshape(pred.shape)
    ids_test = socle.test["playlist_id"].to_list()
    test = [
        Playlist(pid, None, graines[bornes[i] : bornes[i + 1]]) for i, pid in enumerate(ids_test)
    ]
    predictions = {pid: noms[i].tolist() for i, pid in enumerate(ids_test)}
    soumission.ecrire(predictions, test, Path(sortie))  # écrit, relit et valide


def derniere_reference(sortie: Path) -> Path | None:
    """Le CSV de dépôt le plus récent de `RACINE/soumissions` (hors contrôles et hors `sortie`)."""
    from banc import cache

    candidats = [
        f
        for f in cache.dossier_derive("soumissions").glob("*.csv")
        if "avec-controles" not in f.name and f.resolve() != Path(sortie).resolve()
    ]
    return max(candidats, key=lambda f: f.stat().st_mtime) if candidats else None


def convertir(
    predictions: Path, sortie: Path, reference: Path | None = None, controles=None
) -> dict:
    """Parquet d'entiers du test -> CSV validé, puis contrôle contre une référence."""
    import polars as pl

    from banc import cache

    socle = cache.charger()
    n = len(socle.test_indptr) - 1
    pred, bilan = reparer(
        lire_predictions(predictions, n),
        np.asarray(socle.test_indptr),
        np.asarray(socle.test_indices),
        np.arange(200),  # entier i = i-ième morceau le plus fréquent de tout le train
    )
    ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    ecrire_csv(pred, socle, sortie, ids)
    resultat = {"bilan": bilan, "sortie": str(sortie), "reference": None, "controle": None}
    if controles is not None:
        resultat["controles"] = ajouter_controles(sortie, socle, ids, controles)
    reference = Path(reference) if reference else derniere_reference(sortie)
    if reference:
        try:
            oeuvre = socle.oeuvres["oeuvre"].to_numpy()
        except FileNotFoundError:
            oeuvre = None
        resultat["reference"] = str(reference)
        resultat["controle"] = comparer_depots(
            pred,
            lire_depot(reference, socle, ids),
            socle.test["scenario"].to_numpy(),
            socle.n_morceaux_train,
            oeuvre,
        )
    return resultat


def csv_vers_entiers(fichier: Path, sortie: Path) -> int:
    """Chemin inverse : CSV de dépôt -> parquet (`playlist_idx`, `track_idx`, `rang`)."""
    import polars as pl

    from banc import cache

    pred = lire_depot(fichier, cache.charger())
    n = len(pred)
    pl.DataFrame(
        {
            "playlist_idx": np.repeat(np.arange(n, dtype=np.int32), 50),
            "track_idx": pred.ravel().astype(np.int32),
            "rang": np.tile(np.arange(1, 51, dtype=np.int16), n),
        }
    ).write_parquet(sortie, compression="zstd")
    return n


def noter_decoupe(predictions: Path, nom_decoupe: str = "V", session: str = "socle") -> dict:
    """Note un parquet de prédictions d'une découpe contre la vérité et l'écrit au journal."""
    from banc import cache, comparer, journal

    decoupe = cache.charger_decoupe(nom_decoupe)
    vus = cache.charger_generateurs().nb_playlists_par_morceau()
    frequents = np.argsort(-vus, kind="stable")[:200]
    pred, bilan = reparer(
        lire_predictions(predictions, len(decoupe)),
        np.asarray(decoupe.visibles_indptr),
        np.asarray(decoupe.visibles_indices),
        frequents,
    )
    notes = comparer.noter(pred, decoupe.masques_indptr, decoupe.masques_indices)
    total, detail = notes.score(), notes.par_scenario(decoupe.scenario)
    journal.journaliser(
        session=session,
        modele=f"verification:{Path(predictions).name}",
        parametres={"fichier": str(predictions), "reparations": bilan["places_completees"]},
        decoupe=nom_decoupe,
        score=total,
        par_scenario=detail,
        note="score recalculé ici à partir des prédictions d'une autre machine",
    )
    return {"bilan": bilan, "score": total, "par_scenario": detail, "n": len(decoupe)}


def afficher_note(resultat: dict, nom: str, nom_decoupe: str) -> str:
    total = resultat["score"]
    lignes = [
        f"{nom} noté sur {nom_decoupe} ({resultat['n']} playlists) : score {total['score']:.4f}  "
        f"NDCG@50 {total['ndcg']:.4f}  Recall@50 {total['recall']:.4f}",
        f"  {'scénario':<18}{'NDCG@50':>10}{'Recall@50':>11}{'score':>9}",
    ]
    for scenario, d in resultat["par_scenario"].items():
        lignes.append(f"  {scenario:<18}{d['ndcg']:>10.4f}{d['recall']:>11.4f}{d['score']:>9.4f}")
    lignes.append(afficher_bilan(resultat["bilan"]))
    lignes.append("Écrit au journal (modèle « verification:<fichier> »).")
    return "\n".join(lignes)


# --------------------------------------------------------------------------------------
# 5. Les 128 playlists de contrôle de provenance (facultatives, hors score)
# --------------------------------------------------------------------------------------


def predictions_controles_cooc(socle) -> np.ndarray:
    """Propositions pour les 128 contrôles, comme les ferait une cooccurrence (pondérée par la
    longueur des playlists) apprise sur TOUT le
    fichier d'entraînement fourni, y compris `playlists_train-controls-v1.parquet` (que le socle
    écarte de l'entraînement). Pour chaque graine : les morceaux qui partagent le plus de
    playlists avec elle, puis les plus fréquents. Rend `(128, 50)` entiers."""
    c = socle.controles
    graines = np.asarray(c["test_indices"])
    g_ptr = np.asarray(c["test_indptr"])
    listes = [(np.asarray(socle.train_indptr), np.asarray(socle.train_indices))]
    if "train_indptr" in c:  # + les 512 playlists de contrôle d'entraînement
        listes.append((np.asarray(c["train_indptr"]), np.asarray(c["train_indices"])))
    frequents = np.arange(200)  # entier i = i-ième morceau le plus fréquent
    sortie = np.full((len(g_ptr) - 1, 50), -1, dtype=np.int64)
    for k in range(len(g_ptr) - 1):
        seed = graines[g_ptr[k] : g_ptr[k + 1]]
        voisins = []
        for indptr, indices in listes:
            positions = np.flatnonzero(np.isin(indices, seed))
            lignes = np.unique(np.searchsorted(indptr, positions, side="right") - 1)
            voisins += [indices[indptr[ligne] : indptr[ligne + 1]] for ligne in lignes]
        # Cooccurrence pondérée par la longueur (une playlist pèse 1 / nombre de ses morceaux) :
        # la pondération classique, qui fait peser une courte playlist plus qu'une longue.
        poids = [np.full(len(x), 1.0 / len(x)) for x in voisins]
        morceaux = np.concatenate(voisins) if voisins else np.zeros(0, dtype=np.int64)
        poids = np.concatenate(poids) if poids else np.zeros(0)
        garde = ~np.isin(morceaux, seed)
        morceaux, poids = morceaux[garde], poids[garde]
        uniques, inverse = np.unique(morceaux, return_inverse=True)
        scores = np.bincount(inverse, weights=poids) if len(uniques) else np.zeros(0)
        classes = uniques[np.lexsort((uniques, -scores))].tolist()  # à égalité : le plus fréquent
        classes += [
            m for m in frequents.tolist() if m not in set(classes) and m not in set(seed.tolist())
        ]
        sortie[k] = classes[:50]
    return sortie


def valider_regles_officielles(chemin: Path, graines_test: dict, graines_facultatives: dict) -> int:
    """Rejoue les règles de `predictions()` du script officiel (`data/_officiel/evaluate.py`) :
    en-tête, trois colonnes, playlist du test ou facultative, rang de 1 à 50 sans doublon, aucun
    morceau de départ, toutes les playlists du test, 50 morceaux distincts par playlist présente.
    Lève `ValueError` comme le site refuserait ; rend le nombre de playlists du fichier."""
    import csv

    lignes: dict[str, dict[int, str]] = {}
    with Path(chemin).open(encoding="utf-8-sig", newline="") as flux:
        lecteur = csv.reader(flux)
        if tuple(next(lecteur, [])) != ("playlist_id", "rank", "track_id"):
            raise ValueError("En-tête attendu : playlist_id,rank,track_id.")
        for valeurs in lecteur:
            if not valeurs:
                continue
            if len(valeurs) != 3:
                raise ValueError(f"Ligne {lecteur.line_num} : trois colonnes attendues.")
            cle, rang, morceau = valeurs
            if cle not in graines_test and cle not in graines_facultatives:
                raise ValueError(f"Ligne {lecteur.line_num} : playlist inconnue.")
            if rang not in {str(r) for r in range(1, 51)}:
                raise ValueError(
                    f"Ligne {lecteur.line_num} : rank doit être compris entre 1 et 50."
                )
            graines = graines_test.get(cle, graines_facultatives.get(cle))
            if morceau in graines:
                raise ValueError(f"Ligne {lecteur.line_num} : un morceau de départ est proposé.")
            rangs = lignes.setdefault(cle, {})
            if int(rang) in rangs:
                raise ValueError(f"Ligne {lecteur.line_num} : rang dupliqué.")
            rangs[int(rang)] = morceau
    if not graines_test.keys() <= lignes.keys():
        raise ValueError("Le CSV doit contenir toutes les playlists du test.")
    for rangs in lignes.values():
        if len(rangs) != 50 or len(set(rangs.values())) != 50:
            raise ValueError("Chaque playlist doit avoir 50 morceaux distincts et 50 rangs.")
    return len(lignes)


def _graines_en_texte(socle, ids):
    tp, ti = np.asarray(socle.test_indptr), np.asarray(socle.test_indices)
    g = ids.gather(ti).to_list()
    test = {
        pid: set(g[tp[i] : tp[i + 1]]) for i, pid in enumerate(socle.test["playlist_id"].to_list())
    }
    c = socle.controles
    cg = ids.gather(np.asarray(c["test_indices"])).to_list()
    cp = np.asarray(c["test_indptr"])
    facultatives = {str(pid): set(cg[cp[i] : cp[i + 1]]) for i, pid in enumerate(c["test_ids"])}
    return test, facultatives


def ajouter_controles(chemin_csv: Path, socle, ids, predictions_controles) -> dict:
    """Ajoute au CSV les 128 playlists de contrôle, puis valide le tout selon les règles
    officielles. `predictions_controles` : « cooc » (voir `predictions_controles_cooc`) ou un
    parquet (`playlist_idx` = ligne dans `socle.controles["test_ids"]`, `track_idx`, `rang`)."""
    import csv

    c = socle.controles
    n = len(c["test_ids"])
    if str(predictions_controles) == "cooc":
        brut = predictions_controles_cooc(socle)
    else:
        brut = lire_predictions(Path(predictions_controles), n)
    pred, bilan = reparer(
        brut, np.asarray(c["test_indptr"]), np.asarray(c["test_indices"]), np.arange(200)
    )
    noms = np.array(ids.gather(pred.ravel()).to_list(), dtype=object).reshape(pred.shape)
    with Path(chemin_csv).open("a", encoding="utf-8", newline="") as flux:
        ecrivain = csv.writer(flux, lineterminator="\n")
        for i, pid in enumerate(c["test_ids"]):
            for rang, morceau in enumerate(noms[i], start=1):
                ecrivain.writerow([str(pid), rang, morceau])
    test, facultatives = _graines_en_texte(socle, ids)
    bilan["playlists_du_fichier"] = valider_regles_officielles(chemin_csv, test, facultatives)
    return bilan


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    controles = None
    if "--controles" in argv:  # « --controles cooc » ou « --controles <parquet> »
        k = argv.index("--controles")
        controles = argv[k + 1]
        del argv[k : k + 2]
    if len(argv) >= 3 and argv[0] == "adverse":
        n = int(argv[3]) if len(argv) > 3 else 200_000
        table_a, total_a = lire_table(argv[1], n)
        table_b, total_b = lire_table(argv[2], n)
        print(f"A : {argv[1]} ({total_a} lignes)\nB : {argv[2]} ({total_b} lignes)")
        if len(argv) > 4:  # variables à écarter, séparées par des virgules : « et sans elles ? »
            ecartees = [v for v in argv[4].split(",") if v]
            table_a = table_a.drop(ecartees, strict=False)
            table_b = table_b.drop(ecartees, strict=False)
            print(f"Variables écartées : {ecartees}")
        resultat = adverse(table_a, table_b)
        print(afficher_adverse(resultat))
        return 1 if resultat["decalage"] else 0
    if len(argv) == 3 and argv[0] == "fichier":
        resultat = controler_fichier(Path(argv[1]), Path(argv[2]))
        print(afficher_depots(resultat, Path(argv[1]).name, Path(argv[2]).name))
        return 1 if resultat["alertes"] else 0
    if len(argv) == 4 and argv[0] == "convertir" and argv[2] == "--decoupe":
        resultat = noter_decoupe(Path(argv[1]), argv[3])
        print(afficher_note(resultat, Path(argv[1]).name, argv[3]))
        return 0
    if len(argv) in (3, 4) and argv[0] == "convertir":
        reference = Path(argv[3]) if len(argv) == 4 else None
        resultat = convertir(Path(argv[1]), Path(argv[2]), reference, controles)
        print(afficher_bilan(resultat["bilan"]))
        if "controles" in resultat:
            print("CONTRÔLES : " + afficher_bilan(resultat["controles"]))
            print(
                f"{resultat['controles']['playlists_du_fichier']} playlists, règles du script "
                "officiel respectées (contrôles passés en playlists facultatives)"
            )
        print(f"FICHIER DE DÉPÔT VALIDÉ : {resultat['sortie']}")
        if resultat["controle"]:
            nom_reference = Path(resultat["reference"]).name
            print(afficher_depots(resultat["controle"], Path(argv[2]).name, nom_reference))
            return 1 if resultat["controle"]["alertes"] else 0
        print("Aucun fichier de référence : contrôle de ressemblance non fait.")
        return 0
    if len(argv) == 3 and argv[0] == "entiers":
        n = csv_vers_entiers(Path(argv[1]), Path(argv[2]))
        print(f"{argv[2]} : {n} playlists × 50 morceaux en entiers")
        return 0
    print(__doc__)
    return 2


if __name__ == "__main__":
    sys.exit(main())
