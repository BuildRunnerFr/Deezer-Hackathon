"""ORDRE 54 du ticket 21 : reclasseur XGBoost sur les tables à 105 variables de `b240pilelent9`.

    UV_NO_SYNC=1 nice -n 10 uv run python -X utf8 scripts/mac_ethan_xgboost.py apprendre
    UV_NO_SYNC=1 nice -n 10 uv run python -X utf8 scripts/mac_ethan_xgboost.py livrer

Réglage d'Adem : `rank:pairwise`, `lambdarank_pair_method='mean'`, `max_depth=6`,
`tree_method='hist'`, `eta=0.05`, jusqu'à 3 000 arbres, arrêt anticipé sur V PAIR seulement
(NDCG@50, patience 100). Apprentissage sur les plis B2a à B2d (tables `mac_mini_s9`, tirage
graine 9, 10 % des négatifs), lus lot par lot dans une `QuantileDMatrix` (34 M lignes × 105
variables ne tiennent pas en float32 dans 19 Go). Notation : tables `mac_mini_notes` de V, V2,
test (toute l'union). Sorties : `RACINE/depot/<jeu>/mac_ethan-<jeu>-reclasseur_b240xgb.parquet`.
"""

import json
import sys
import time

import numpy as np
import polars as pl
import xgboost as xgb

from banc import cache, candidats, comparer, journal
from banc.arbitre import reclasseur, table
from banc.mac_ethan import pic_memoire_mo

PLIS = ["B2a", "B2b", "B2c", "B2d"]
TABLE_PLIS = "mac_mini_s9"
TABLE_NOTES = "mac_mini_notes"
FILS = 12
NOM = "b240xgb"


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message} (pic {pic_memoire_mo():.0f} Mo)", flush=True)


def dossier():
    d = cache.dossier_derive("mac_ethan") / "xgboost"
    d.mkdir(parents=True, exist_ok=True)
    return d


def colonnes() -> list[str]:
    return json.loads(
        (cache.dossier_derive("mac_ethan") / "colonnes_b240pilelent9.json").read_text()
    )


class Lots(xgb.DataIter):
    """Les lots parquet d'une ou plusieurs tables, un par appel (rangés par playlist)."""

    def __init__(self, chemins, cols, decalages, garder=None):
        self.chemins, self.cols, self.decalages, self.i = chemins, cols, decalages, 0
        self.garder = garder  # ensemble de playlist_idx à garder (None = toutes)
        super().__init__(cache_prefix=None)

    def next(self, input_data):
        if self.i == len(self.chemins):
            return 0
        lot = pl.read_parquet(
            self.chemins[self.i], columns=[*self.cols, "playlist_idx", "etiquette"]
        )
        if self.garder is not None:
            lot = lot.filter(pl.col("playlist_idx").is_in(self.garder))
        x = lot.select([pl.col(c).cast(pl.Float32) for c in self.cols]).to_numpy()
        qid = lot["playlist_idx"].to_numpy().astype(np.int64) + self.decalages[self.i]
        input_data(data=x, label=lot["etiquette"].to_numpy().astype(np.float32), qid=qid)
        self.i += 1
        return 1

    def reset(self):
        self.i = 0


def apprendre(max_arbres: int = 3000) -> None:
    """ORDRE 55 : témoin = un quart de V pair (tiré par playlist, graine fixe), noté tous les
    10 tours, patience 100 tours ; eta 0,1, subsample 0,7, max_bin 128 ; heure limite
    MAC_ETHAN_XGB_FIN (« HH:MM »), meilleur tour gardé."""
    import os

    cols = colonnes()
    chemins, decalages = [], []
    for k, pli in enumerate(PLIS):
        for c in table.lots(pli, TABLE_PLIS):
            chemins.append(c)
            decalages.append(k * 1_000_000)  # groupes distincts d'un pli à l'autre
    n_v = len(candidats.entree("V"))
    pairs = np.arange(0, n_v, 2)
    quart = np.sort(np.random.default_rng(55).choice(pairs, size=len(pairs) // 4, replace=False))
    with journal.Chrono() as c:
        dtrain = xgb.QuantileDMatrix(Lots(chemins, cols, decalages), max_bin=128, nthread=FILS)
        temoin = table.lots("V", f"{TABLE_NOTES}_pair")
        dval = xgb.QuantileDMatrix(
            Lots(temoin, cols, [0] * len(temoin), garder=quart.tolist()), ref=dtrain,
            max_bin=128, nthread=FILS,
        )  # fmt: skip
    dire(f"matrices : apprentissage {dtrain.num_row()} lignes, témoin (quart de V pair, "
         f"{len(quart)} playlists) {dval.num_row()} lignes, {len(cols)} variables, {c.duree_s:.0f} s")  # fmt: skip
    params = {
        "objective": "rank:pairwise",
        "lambdarank_pair_method": "mean",
        "max_depth": 6,
        "tree_method": "hist",
        "max_bin": 128,
        "eta": 0.1,
        "subsample": 0.7,
        "eval_metric": "ndcg@50",
        "nthread": FILS,
        "seed": 0,
    }
    h, m = map(int, os.environ.get("MAC_ETHAN_XGB_FIN", "10:15").split(":"))
    t = time.localtime()
    limite = time.mktime((t.tm_year, t.tm_mon, t.tm_mday, h, m, 0, 0, 0, -1))
    debut = time.time()
    etat = {"meilleur": -1.0, "tour": -1}

    class Arret(xgb.callback.TrainingCallback):
        """Note du témoin tous les 10 tours, patience 100 tours, heure limite."""

        def after_iteration(self, model, epoch, evals_log):
            if epoch % 10 == 9 or epoch == 0:
                v = float(model.eval(dval, "temoin").split(":")[-1])
                if v > etat["meilleur"]:
                    etat["meilleur"], etat["tour"] = v, epoch
                dire(f"arbre {epoch + 1} : NDCG@50 témoin {v:.5f} (meilleur {etat['meilleur']:.5f} "
                     f"au tour {etat['tour'] + 1}), {time.time() - debut:.0f} s, "
                     f"{(time.time() - debut) / (epoch + 1):.1f} s/arbre")  # fmt: skip
                if epoch - etat["tour"] >= 100:
                    dire("arrêt anticipé : 100 tours sans progrès")
                    return True
            if time.time() > limite:
                dire("heure limite atteinte")
                return True
            return False

    modele = xgb.train(params, dtrain, num_boost_round=max_arbres, callbacks=[Arret()])
    modele.set_attr(best_iteration=str(etat["tour"]))
    modele.save_model(str(dossier() / f"{NOM}.json"))
    dire(f"{NOM} : meilleur tour {etat['tour'] + 1} (NDCG@50 témoin {etat['meilleur']:.4f}), "
         f"{modele.num_boosted_rounds()} arbres faits, {time.time() - debut:.0f} s")  # fmt: skip


def livrer(decoupes=("V", "V2", "test")) -> None:
    cols = colonnes()
    modele = xgb.Booster()
    modele.load_model(str(dossier() / f"{NOM}.json"))
    modele.set_param({"nthread": FILS})
    meilleur = int(modele.attributes().get("best_iteration", modele.num_boosted_rounds() - 1))
    racine = cache.dossier_derive("mac_ethan").parent
    for d in decoupes:
        parts = []
        for chemin in table.lots(d, TABLE_NOTES):
            lot = pl.read_parquet(chemin, columns=[*cols, "playlist_idx", "track_idx"])
            x = lot.select([pl.col(c).cast(pl.Float32) for c in cols]).to_numpy()
            s = modele.inplace_predict(x, iteration_range=(0, meilleur + 1))
            parts.append(
                lot.select("playlist_idx", "track_idx").with_columns(
                    pl.Series("score", s.astype(np.float32))
                )
            )
        tout = pl.concat(parts)
        tout.write_parquet(dossier() / f"scores_{d}.parquet", compression="zstd")
        e = candidats.entree(d)
        tab = candidats.normaliser(
            tout["playlist_idx"], tout["track_idx"], tout["score"], e.visibles, n_max=200
        )
        export = tab.select("playlist_idx", "track_idx", "score")
        sortie = racine / "depot" / d / f"mac_ethan-{d}-reclasseur_{NOM}.parquet"
        sortie.parent.mkdir(parents=True, exist_ok=True)
        export.write_parquet(sortie, compression="zstd")
        dire(f"{d} : {len(export)} lignes, {export['playlist_idx'].n_unique()} playlists, hors vue "
             f"{candidats.hors_vue(export, candidats.vue(d).comptes())}, NaN {int(export['score'].is_nan().sum())}, "
             f"{sortie.stat().st_size} octets -> {sortie}")  # fmt: skip
        if d == "test":
            continue
        pred = reclasseur.propositions(
            tab, e, secours=[candidats.lire("voisins", d)], repli=candidats.vue(d).populaires()
        )
        n = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        pair = np.arange(len(e)) % 2 == 0

        def sc(m, n=n):
            return comparer.Notes(n.ndcg[m], n.recall[m]).score()["score"]

        dire(f"{d} entier {n.score()['score']:.4f} (NDCG {n.score()['ndcg']:.4f}, Recall "
             f"{n.score()['recall']:.4f}) ; pairs {sc(pair):.4f}, impairs {sc(~pair):.4f}")  # fmt: skip


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "apprendre":
        apprendre(int(reste[0]) if reste else 3000)
    elif etape == "livrer":
        livrer(reste or ("V", "V2", "test"))
