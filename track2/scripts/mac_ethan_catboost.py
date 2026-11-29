"""ORDRE 53 bis du ticket 21 : reclasseur CatBoost (réglage de C. Deotte, OTTO), mêmes 85
variables que `b240c`, sur les tables `mac_volp` (paires + contexte + deux_passes).

Script AUTONOME (n'importe pas `banc`) : CatBoost n'a pas de roue pour Python 3.15, il tourne
dans un environnement séparé en 3.13 (`RACINE/venv-cat`). Il ne fait qu'apprendre et prédire ;
la notation et l'export se font ensuite avec le banc (`mac_ethan_volume.py noter_externe`).

    nice -n 10 ~/deezer-cache/venv-cat/bin/python -I scripts/mac_ethan_catboost.py vitesse
    nice -n 10 ~/deezer-cache/venv-cat/bin/python -I scripts/mac_ethan_catboost.py apprendre PERTE ITER B2a B2b
    nice -n 10 ~/deezer-cache/venv-cat/bin/python -I scripts/mac_ethan_catboost.py predire NOM V V2 test
"""

import json
import os
import resource
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl

RACINE = Path(os.environ.get("DEEZER_CACHE", Path.home() / "deezer-cache"))
TABLES = RACINE / "arbitre" / "table"
NOM_TABLE = "mac_volp"
SORTIE = RACINE / "mac_ethan" / "catboost"
FILS = 8


def dire(message: str) -> None:
    pic = resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 2**20
    print(f"[{time.strftime('%H:%M:%S')}] {message} (pic {pic:.0f} Mo)", flush=True)


def colonnes() -> list[str]:
    return json.loads((RACINE / "mac_ethan" / "colonnes_b240c.json").read_text())


def lots(decoupe: str, nom: str = NOM_TABLE) -> list[Path]:
    return sorted((TABLES / decoupe / nom).glob("lot-*.parquet"))


def charger(chemins, cols, parite=None):
    """(X float32, y, groupes) ; `parite` 0/1 : seulement les playlists paires / impaires."""
    xs, ys, ps, ts = [], [], [], []
    for c in chemins:
        lot = pl.read_parquet(c, columns=[*cols, "playlist_idx", "track_idx", "etiquette"]
                              if "etiquette" in pl.read_parquet_schema(c) else [*cols, "playlist_idx", "track_idx"])  # fmt: skip
        if parite is not None:
            lot = lot.filter(pl.col("playlist_idx") % 2 == parite)
        if not len(lot):
            continue
        xs.append(lot.select([pl.col(k).cast(pl.Float32) for k in cols]).to_numpy())
        ys.append(
            lot["etiquette"].to_numpy().astype(np.float32) if "etiquette" in lot.columns else None
        )
        ps.append(lot["playlist_idx"].to_numpy())
        ts.append(lot["track_idx"].to_numpy())
    x = np.concatenate(xs)
    y = np.concatenate(ys) if ys[0] is not None else None
    return x, y, np.concatenate(ps), np.concatenate(ts)


def pool(x, y, p, decalage: int = 0):
    from catboost import Pool

    return Pool(x, label=y, group_id=(p.astype(np.int64) + decalage))


def apprendre(perte: str, iterations: int, plis: list[str], nom: str | None = None) -> None:
    from catboost import CatBoostRanker

    cols = colonnes()
    xs, ys, gs = [], [], []
    for k, pli in enumerate(plis):
        x, y, p, _ = charger(lots(pli), cols)
        xs.append(x)
        ys.append(y)
        gs.append(p.astype(np.int64) + k * 1_000_000)  # groupes distincts d'un pli à l'autre
        dire(f"{pli} : {len(x)} lignes")
    from catboost import Pool

    x, y, g = np.concatenate(xs), np.concatenate(ys), np.concatenate(gs)
    del xs, ys, gs
    entrainement = Pool(x, label=y, group_id=g)
    del x
    dire(f"apprentissage : {entrainement.num_row()} lignes, {len(cols)} variables")
    xv, yv, pv, _ = charger(lots("V"), cols, parite=0)  # V pair : arrêt anticipé seulement
    temoin = Pool(xv, label=yv, group_id=pv.astype(np.int64))
    del xv
    dire(f"témoin V pair : {temoin.num_row()} lignes")
    modele = CatBoostRanker(
        loss_function=perte,
        eval_metric="NDCG:top=50;type=Base",
        depth=4,
        learning_rate=0.1,
        iterations=iterations,
        thread_count=FILS,
        use_best_model=True,
        od_type="Iter",
        od_wait=150,
        metric_period=50,
        random_seed=0,
        verbose=50,
    )
    debut = time.time()
    modele.fit(entrainement, eval_set=temoin)
    nom = nom or f"cat_{perte.lower()}"
    SORTIE.mkdir(parents=True, exist_ok=True)
    modele.save_model(str(SORTIE / f"{nom}.cbm"))
    dire(f"{nom} : {modele.get_best_iteration()} itérations retenues sur {modele.tree_count_}, "
         f"{time.time() - debut:.0f} s")  # fmt: skip


def predire(nom: str, decoupes: list[str]) -> None:
    from catboost import CatBoostRanker

    modele = CatBoostRanker()
    modele.load_model(str(SORTIE / f"{nom}.cbm"))
    cols = colonnes()
    for d in decoupes:
        parts = []
        for c in lots(d):
            x, _, p, t = charger([c], cols)
            s = modele.predict(x, thread_count=FILS)
            parts.append(pl.DataFrame({"playlist_idx": p.astype(np.int32), "track_idx": t.astype(np.int32),
                                       "score": s.astype(np.float32)}))  # fmt: skip
        tab = pl.concat(parts)
        tab.write_parquet(SORTIE / f"scores_{nom}_{d}.parquet", compression="zstd")
        dire(f"{d} : {len(tab)} couples notés")


def vitesse() -> None:
    """Quelques itérations de chaque perte sur B2a, pour estimer la durée."""
    from catboost import CatBoostRanker

    cols = colonnes()
    x, y, p, _ = charger(lots("B2a"), cols)
    entrainement = pool(x, y, p)
    del x
    pertes = sys.argv[2:] or ["PairLogitPairwise", "YetiRank"]
    for perte in pertes:
        modele = CatBoostRanker(loss_function=perte, depth=4, learning_rate=0.1, iterations=20,
                                thread_count=FILS, verbose=0, random_seed=0)  # fmt: skip
        debut = time.time()
        modele.fit(entrainement)
        dire(
            f"{perte} : 20 itérations sur B2a ({entrainement.num_row()} lignes) en {time.time() - debut:.1f} s"
        )


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "vitesse":
        vitesse()
    elif etape == "apprendre":
        apprendre(reste[0], int(reste[1]), reste[2:] or ["B2a", "B2b"])
    elif etape == "predire":
        predire(reste[0], reste[1:])
