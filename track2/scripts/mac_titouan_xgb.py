"""ORDRES 35 bis et 37 : reclasseur XGBoost `rank:ndcg`, profondeur 8, sur les tables à 105
variables du tirage 10 (plis B2a à B2d), arrêt anticipé sur V pair seulement.

Dépend du code de `lot/mac-mini` (colonnes, tables) : le lancer avec `PYTHONPATH` sur son
`track2/src` et `track2/scripts`, `MAC_MINI_GRAINE=10 MAC_MINI_PILE=1`.

    python mac_titouan_xgb.py entrainer   # modèle sauvé tous les 50 arbres
    python mac_titouan_xgb.py livrer      # note V et V2, exporte V, V2, test

`XGB_HEURE_LIMITE=10:20` : au-delà, l'apprentissage s'arrête et garde le meilleur tour (pour
livrer avant 11 h).
"""

# ruff: noqa: I001  (banc.mac_ethan et mac_mini_m2 viennent d'autres branches : l'ordre attendu change)
import json
import os
import sys
import time

import mac_mini_m2 as m2
import numpy as np
import polars as pl
import xgboost as xgb
from banc.mac_ethan import pic_memoire_mo

from banc import candidats, comparer, mac_mini
from banc.arbitre import pile, reclasseur, suivi, table

NOM = "b240xgbn"
PARAMETRES = {
    "objective": "rank:ndcg",
    "max_depth": 8,
    "tree_method": "hist",
    "eta": 0.1,
    "subsample": 0.7,
    "seed": 10,
    "eval_metric": "ndcg@50",
    "max_bin": 128,
    "nthread": 10,
}
ARBRES_MAX = 3000
PATIENCE = 100  # en tours ; le témoin est noté tous les PAS tours
PAS = 10
GRAINE_TEMOIN = 2026  # tirage fixe du quart de V pair


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def matrice_lot(chemin, cols) -> np.ndarray:
    lot = pl.read_parquet(chemin, columns=cols).select([pl.col(c).cast(pl.Float32) for c in cols])
    return np.ascontiguousarray(lot.to_numpy(), dtype=np.float32)


def variables_communes() -> list[str]:
    """Les 105 variables de `b240pile`. La table de V construite sur ce Mac en a trois de plus
    (`oeuvre_visible`, `version_nb`, `version_part` : il a une table des œuvres), absentes des
    plis : on ne garde que ce que toutes les tables ont."""
    cols = [
        c
        for c in table.noms_variables("V", m2.TABLE_NOTES)
        if not c.startswith(("m_", "dot_")) and c != "s_dur"
    ]
    cols += [c for c in (*m2.PAIRES_EN_PLUS, *pile.NOMS) if c not in cols]
    tables = [(d, m2.TABLE) for d in m2.PLIS]
    tables += [(d, m2.TABLE_NOTES) for d in ("V", "V2", "test")]
    tables.append(("V", f"{m2.TABLE_NOTES}_pair"))
    for d, nom in tables:
        presentes = set(table.noms_variables(d, nom))
        cols = [c for c in cols if c in presentes]
    if len(cols) != 105:
        raise SystemExit(f"{len(cols)} variables au lieu de 105.")
    return cols


class Lots(xgb.DataIter):
    """Les lots Parquet d'une table, une playlist par groupe. Les playlists sans caché parmi
    leurs candidats sont retirées (aucune paire) ; poids de groupe = IDCG(min(m, 50)), comme
    pour le LightGBM de l'arbitre."""

    def __init__(self, chemins, cols, playlists=None):
        self.chemins, self.cols, self.i = list(chemins), cols, 0
        self.playlists = playlists  # None : toutes
        self.lignes = self.groupes = 0
        super().__init__()

    def reset(self):
        self.i = 0

    def next(self, input_data):
        if self.i == len(self.chemins):
            return False
        chemin = self.chemins[self.i]
        cles = pl.read_parquet(chemin, columns=["playlist_idx", "etiquette"])
        p = cles["playlist_idx"].to_numpy()
        y = cles["etiquette"].to_numpy().astype(np.float32)
        debuts = np.concatenate([[0], np.flatnonzero(np.diff(p)) + 1])
        tailles = np.diff(np.concatenate([debuts, [len(p)]]))
        caches = np.add.reduceat(y, debuts)
        choix = caches > 0
        if self.playlists is not None:
            choix &= np.isin(p[debuts], self.playlists)
        garde = np.repeat(choix, tailles)
        idcg = np.concatenate([[0.0], np.cumsum(1.0 / np.log2(np.arange(2, 52)))])
        poids = idcg[np.minimum(caches[choix].astype(np.int64), 50)].astype(np.float32)
        qid = (self.i * 1_000_000 + np.repeat(np.arange(len(tailles)), tailles))[garde]
        input_data(
            data=matrice_lot(chemin, self.cols)[garde],
            label=y[garde],
            qid=qid.astype(np.int64),
            weight=poids,
        )
        self.i += 1
        return True


def quart_du_temoin(chemins) -> np.ndarray:
    """Un quart des playlists du témoin, tirées par playlist avec une graine fixe."""
    toutes = np.unique(
        np.concatenate(
            [pl.read_parquet(c, columns=["playlist_idx"])["playlist_idx"].unique() for c in chemins]
        )
    )
    return np.sort(
        np.random.default_rng(GRAINE_TEMOIN).choice(toutes, len(toutes) // 4, replace=False)
    )


def entrainer() -> None:
    dossier = suivi.dossier()
    cols = variables_communes()
    # XGB_PLIS : sous-ensemble des plis quand la mémoire ne tient pas les quatre (swap de 15,7 Go
    # le 29 nov. à 08 h 04 sur un Mac de 24 Go).
    plis = os.environ.get("XGB_PLIS", ",".join(m2.PLIS)).split(",")
    lots = [c for d in plis for c in table.lots(d, m2.TABLE)]
    temoin = table.lots("V", f"{m2.TABLE_NOTES}_pair")
    if not temoin:
        raise SystemExit("Table V pair absente : lance `mac_mini_m2.py temoin`.")
    limite = os.environ.get("XGB_HEURE_LIMITE")
    dire(f"plis {plis} : {len(lots)} lots, {len(cols)} variables ; réglages {PARAMETRES}")
    debut = time.time()
    dtrain = xgb.QuantileDMatrix(Lots(lots, cols), max_bin=PARAMETRES["max_bin"])
    dire(f"jeu d'apprentissage : {dtrain.num_row()} lignes, {time.time() - debut:.0f} s, "
         f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    choix = quart_du_temoin(temoin)
    dval = xgb.QuantileDMatrix(Lots(temoin, cols, choix), ref=dtrain, max_bin=PARAMETRES["max_bin"])
    dire(f"témoin : un quart de V pair, {len(choix)} playlists, {dval.num_row()} lignes")
    booster = xgb.Booster(PARAMETRES, cache=[dtrain, dval])
    meilleur, tour_meilleur, depart = -1.0, 0, time.time()

    def infos(arbres: int) -> dict:
        return {
            "colonnes": cols,
            "plis": plis,
            "meilleur_tour": tour_meilleur,
            "arbres": arbres,
            "ndcg50_quart_v_pair": meilleur,
            "parametres": PARAMETRES,
            "duree_s": round(time.time() - debut),
        }

    n = 0
    for tour in range(ARBRES_MAX):
        booster.update(dtrain, tour)
        n = tour + 1
        if n % PAS == 0:
            v = float(booster.eval_set([(dval, "q")], tour).split("ndcg@50:")[1])
            if v > meilleur:
                meilleur, tour_meilleur = v, tour
            dire(f"arbre {n} : ndcg@50 quart de V pair {v:.6f} (meilleur {meilleur:.6f} au "
                 f"{tour_meilleur + 1}), {(time.time() - depart) / n:.2f} s/arbre, "
                 f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
            if tour - tour_meilleur >= PATIENCE:
                dire(f"arrêt anticipé au tour {n} (patience {PATIENCE})")
                break
        if n % 50 == 0:
            booster.save_model(dossier / f"mac_titouan_{NOM}_reprise.ubj")
            (dossier / f"mac_titouan_{NOM}_reprise.json").write_text(json.dumps(infos(n)))
        if limite and time.strftime("%H:%M") >= limite:
            if n % PAS:
                v = float(booster.eval_set([(dval, "q")], tour).split("ndcg@50:")[1])
                if v > meilleur:
                    meilleur, tour_meilleur = v, tour
            dire(f"heure limite {limite} atteinte au tour {n}")
            break
    booster.save_model(dossier / f"mac_titouan_{NOM}.ubj")
    resume = infos(n)
    (dossier / f"mac_titouan_{NOM}.json").write_text(json.dumps(resume, indent=1))
    dire(f"modèle : {n} arbres, meilleur tour {tour_meilleur + 1}, {resume['duree_s']} s, "
         f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip


def livrer() -> None:
    dossier = suivi.dossier()
    suffixe = "" if (dossier / f"mac_titouan_{NOM}.ubj").exists() else "_reprise"
    booster = xgb.Booster(model_file=dossier / f"mac_titouan_{NOM}{suffixe}.ubj")
    infos = json.loads((dossier / f"mac_titouan_{NOM}{suffixe}.json").read_text())
    cols = infos.get("colonnes") or variables_communes()
    tours = infos["meilleur_tour"] + 1
    dire(f"modèle{suffixe} : prédiction avec les {tours} premiers arbres")
    sortie = dossier / "export"
    sortie.mkdir(exist_ok=True)
    for d in ("V", "V2", "test"):
        parts = []
        for chemin in table.lots(d, m2.TABLE_NOTES):
            cles = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx"])
            score = booster.inplace_predict(
                matrice_lot(chemin, cols), iteration_range=(0, tours), predict_type="margin"
            )
            parts.append(cles.with_columns(pl.Series("score", score.astype(np.float32))))
        t = pl.concat(parts)
        classement = candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)
        export = classement.filter(pl.col("rang") <= 200).select(
            "playlist_idx", "track_idx", "score"
        )
        chemin = sortie / f"mac_titouan-{d}-reclasseur_{NOM}.parquet"
        export.write_parquet(chemin, compression="zstd")
        dire(f"{d} : {len(export)} lignes, {export['playlist_idx'].n_unique()} playlists, "
             f"{int(export['score'].is_nan().sum())} NaN -> {chemin}")  # fmt: skip
        if d == "test":
            continue
        e = candidats.entree(d)
        pred = reclasseur.propositions(
            classement,
            e,
            secours=[candidats.lire("voisins", d)],
            repli=candidats.vue(d).populaires(),
        )
        np.save(dossier / f"pred_{d}_mac_titouan_{NOM}.npy", pred)
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        m = mac_mini.moities(notes, np.ones(len(e), dtype=bool))
        detail = notes.par_scenario(e.scenario)
        dire(f"{d} entier {m['entier']['score']:.4f} (NDCG {m['entier']['ndcg']:.4f}, "
             f"Recall {m['entier']['recall']:.4f}) ; pairs {m['pair']['score']:.4f}, "
             f"impairs {m['impair']['score']:.4f}")  # fmt: skip
        dire("  par scénario : " + " ".join(f"{k}={x['score']:.4f}" for k, x in detail.items()))
    dire("LIVRE")


if __name__ == "__main__":
    mac_mini.surveiller_memoire(m2.PLAFOND_GO, dire)
    {"entrainer": entrainer, "livrer": livrer}[sys.argv[1]]()
