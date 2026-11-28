"""Reclasseur appris : LightGBM qui relit les candidats de chaque playlist et les reclasse.

La table d'apprentissage reste sur le disque (lots Parquet de `banc.arbitre.table`) : LightGBM
la lit lot par lot par une `Sequence`, et ne garde en mémoire que sa version « mise en
classes » (un octet par valeur).

    booster = reclasseur.entrainer(table.lots("B", "b15k"), colonnes, reclasseur.PARAMETRES)
    classement = reclasseur.predire(booster, table.lots("V", "tout"), colonnes)
    pred = reclasseur.propositions(classement, e, secours=[voisins], repli=populaires)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
"""

from collections import OrderedDict
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

from banc import candidats

FILS = 12  # la machine est partagée : 12 fils sur 20

PARAMETRES = {
    "objective": "lambdarank",
    "metric": "ndcg",
    "eval_at": [50],
    "lambdarank_truncation_level": 60,
    "learning_rate": 0.08,
    "num_leaves": 127,
    "min_data_in_leaf": 100,
    "feature_fraction": 0.7,
    "bagging_fraction": 0.8,
    "bagging_freq": 1,
    "bagging_by_query": True,
    "lambda_l2": 10.0,
    "max_bin": 255,
    "num_threads": FILS,
    "verbosity": -1,
    "seed": 20261128,
}

PARAMETRES_BINAIRE = PARAMETRES | {
    "objective": "binary",
    "metric": "binary_logloss",
    "bagging_by_query": False,
}
for _cle in ("eval_at", "lambdarank_truncation_level"):
    PARAMETRES_BINAIRE.pop(_cle)

CATEGORIES = ("scenario", "t_forme", "t_marche_famille", "t_marche_visible", "g_type")
_MEMO: OrderedDict = OrderedDict()
_MEMO_MAX = 2


def _lire_lot(chemin: Path, colonnes: tuple) -> np.ndarray:
    """Variables d'un lot en tableau float32 `(lignes, variables)`, avec un petit cache."""
    cle = (str(chemin), colonnes)
    if cle in _MEMO:
        _MEMO.move_to_end(cle)
        return _MEMO[cle]
    lot = pl.read_parquet(chemin, columns=list(colonnes)).select(
        [pl.col(c).cast(pl.Float32) for c in colonnes]
    )
    tableau = np.ascontiguousarray(lot.to_numpy(), dtype=np.float32)
    _MEMO[cle] = tableau
    while len(_MEMO) > _MEMO_MAX:
        _MEMO.popitem(last=False)
    return tableau


class Lot(lgb.Sequence):
    """Un lot Parquet vu par LightGBM comme une suite de lignes, chargé à la demande."""

    def __init__(self, chemin: Path, colonnes, batch_size: int = 100_000):
        self.chemin = Path(chemin)
        self.colonnes = tuple(colonnes)
        self.batch_size = batch_size
        self._n = pl.scan_parquet(self.chemin).select(pl.len()).collect().item()

    def __len__(self) -> int:
        return self._n

    def __getitem__(self, idx):
        # LightGBM exige des float64 ici ; seul le morceau demandé est converti.
        return _lire_lot(self.chemin, self.colonnes)[idx].astype(np.float64)


def etiquettes_et_groupes(chemins) -> tuple[np.ndarray, np.ndarray]:
    """Étiquettes (float32) et tailles des groupes (lignes par playlist), dans l'ordre des
    lots. Les lignes d'une playlist sont contiguës (les lots sont triés par playlist)."""
    etiquettes, groupes = [], []
    for chemin in chemins:
        lot = pl.read_parquet(chemin, columns=["playlist_idx", "etiquette"])
        etiquettes.append(lot["etiquette"].to_numpy().astype(np.float32))
        p = lot["playlist_idx"].to_numpy()
        if len(p) and (np.diff(p) < 0).any():
            raise ValueError(f"{chemin} : lignes non triées par playlist.")
        coupes = np.flatnonzero(np.diff(p)) + 1
        groupes.append(np.diff(np.concatenate([[0], coupes, [len(p)]])))
    return np.concatenate(etiquettes), np.concatenate(groupes)


def poids_idcg(etiquettes: np.ndarray, groupes: np.ndarray) -> np.ndarray:
    """Poids de chaque ligne = IDCG(min(m, 50)) de sa playlist, m = nombre de morceaux cachés
    parmi ses candidats (rapport X7 : +0,0016 avec la troncature au nombre de candidats).
    Une playlist sans caché parmi ses candidats pèse 0 (elle n'apprend rien)."""
    debuts = np.concatenate([[0], np.cumsum(groupes)[:-1]]).astype(np.int64)
    m = np.add.reduceat(etiquettes, debuts) if len(groupes) else np.zeros(0)
    idcg = np.concatenate([[0.0], np.cumsum(1.0 / np.log2(np.arange(2, 52)))])
    return np.repeat(idcg[np.minimum(m.astype(np.int64), 50)], groupes).astype(np.float32)


def jeu(chemins, colonnes, parametres: dict, reference=None, poids: bool = False):
    """Jeu LightGBM lu lot par lot. La somme des groupes égale le nombre de lignes (vérifié).
    `poids` : poids de groupe IDCG(min(m, 50)) (voir `poids_idcg`)."""
    chemins = list(chemins)
    etiquettes, groupes = etiquettes_et_groupes(chemins)
    if int(groupes.sum()) != len(etiquettes):
        raise ValueError("La somme des groupes ne vaut pas le nombre de lignes.")
    categories = [c for c in CATEGORIES if c in colonnes]
    return lgb.Dataset(
        [Lot(c, colonnes) for c in chemins],
        label=etiquettes,
        group=groupes,
        weight=poids_idcg(etiquettes, groupes) if poids else None,
        feature_name=list(colonnes),
        categorical_feature=categories,
        params={k: parametres[k] for k in ("max_bin", "min_data_in_leaf") if k in parametres},
        reference=reference,
        free_raw_data=True,
    )


def entrainer(
    chemins,
    colonnes,
    parametres: dict | None = None,
    n_tours: int = 400,
    chemins_temoin=None,
    arret: int = 40,
    dire=print,
    poids: bool = False,
) -> lgb.Booster:
    """Entraîne le reclasseur. Avec `chemins_temoin`, arrêt anticipé sur la métrique de
    LightGBM (qui n'est PAS notre score : elle ignore les morceaux cachés non candidats)."""
    parametres = dict(parametres or PARAMETRES)
    donnees = jeu(chemins, colonnes, parametres, poids=poids)
    temoins, rappels = [], [lgb.log_evaluation(50)]
    if chemins_temoin:
        temoins = [jeu(chemins_temoin, colonnes, parametres, reference=donnees, poids=poids)]
        rappels.append(lgb.early_stopping(arret, verbose=False))
    booster = lgb.train(
        parametres, donnees, num_boost_round=n_tours, valid_sets=temoins, callbacks=rappels
    )
    dire(f"  entraîné : {booster.num_trees()} arbres, meilleur tour {booster.best_iteration}")
    return booster


def predire(booster, chemins, colonnes=None, n_tours: int | None = None) -> pl.DataFrame:
    """Classement des candidats par le reclasseur, au format commun (rang 1 = meilleur).

    `booster` : un modèle (avec `colonnes`), ou une liste de couples `(modèle, colonnes)` dont
    on fait la moyenne. Dans ce cas chaque modèle est d'abord centré-réduit à l'intérieur de
    chaque playlist, pour que tous pèsent autant."""
    modeles = booster if isinstance(booster, list) else [(booster, colonnes)]
    parts = []
    for chemin in chemins:
        cles = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx"])
        total = np.zeros(len(cles), dtype=np.float64)
        for modele, cols in modeles:
            x = _lire_lot(Path(chemin), tuple(cols))
            score = modele.predict(x, num_iteration=n_tours, num_threads=FILS)
            if len(modeles) > 1:
                score = _centrer_par_playlist(cles["playlist_idx"].to_numpy(), score)
            total += score
        total /= len(modeles)
        parts.append(cles.with_columns(pl.Series("score", total.astype(np.float32))))
    t = pl.concat(parts)
    return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)


def _centrer_par_playlist(playlists: np.ndarray, score: np.ndarray) -> np.ndarray:
    """(score − moyenne) / écart-type, calculés dans chaque playlist (lignes contiguës)."""
    coupes = np.flatnonzero(np.diff(playlists)) + 1
    debuts = np.concatenate([[0], coupes])
    tailles = np.diff(np.concatenate([debuts, [len(score)]]))
    moyenne = np.add.reduceat(score, debuts) / tailles
    centre = score - np.repeat(moyenne, tailles)
    ecart = np.sqrt(np.add.reduceat(centre**2, debuts) / tailles)
    return centre / np.repeat(np.where(ecart > 0, ecart, 1.0), tailles)


def charger_modele(nom: str, dossier: Path):
    """`(modèle, colonnes)` d'un modèle enregistré par la chaîne (`<nom>.txt` + `<nom>.json`)."""
    import json

    infos = json.loads((Path(dossier) / f"{nom}.json").read_text(encoding="utf-8"))
    return lgb.Booster(model_file=str(Path(dossier) / f"{nom}.txt")), infos["colonnes"]


def propositions(classement: pl.DataFrame, e, secours=(), repli=None, k: int = 50) -> np.ndarray:
    """Les `k` propositions de chaque playlist. Une liste trop courte est complétée par les
    tables de `secours` (dans l'ordre, par exemple la meilleure source seule), puis par les
    morceaux fréquents `repli`."""
    n = len(e)
    resultat = candidats.predictions(classement, n, None, e.visibles, k)
    courtes = np.flatnonzero((resultat < 0).any(axis=1))
    if not len(courtes):
        return resultat
    choix = pl.DataFrame({"playlist_idx": courtes.astype(np.int32)})
    listes = [
        dict(
            t.join(choix, on="playlist_idx", how="semi")
            .sort(["playlist_idx", "rang"])
            .group_by("playlist_idx", maintain_order=True)
            .agg("track_idx")
            .iter_rows()
        )
        for t in secours
    ]
    for i in courtes:
        pris = [int(x) for x in resultat[i] if x >= 0]
        interdits = set(pris)
        debut, fin = e.visibles_indptr[i], e.visibles_indptr[i + 1]
        interdits |= set(e.visibles_indices[debut:fin].tolist())
        suite = [m for liste in listes for m in liste.get(int(i), [])]
        if repli is not None:
            suite += [int(m) for m in repli]
        for m in suite:
            if len(pris) >= k:
                break
            if m not in interdits:
                pris.append(m)
                interdits.add(m)
        resultat[i, : len(pris)] = pris
    return resultat


def importances(booster: lgb.Booster) -> list[tuple[str, float]]:
    """Variables par gain décroissant (part du gain total, en %)."""
    gains = booster.feature_importance(importance_type="gain")
    total = max(float(gains.sum()), 1e-9)
    paires = zip(booster.feature_name(), (100 * gains / total).tolist(), strict=True)
    return sorted(paires, key=lambda x: -x[1])
