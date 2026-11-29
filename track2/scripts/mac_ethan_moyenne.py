"""Notation d'un modèle externe (CatBoost, ORDRE 53 bis) et moyennes avec `b240c` et `b240pile`.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_moyenne.py noter cat_yetirank
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_moyenne.py exporter cat_yetirank b240cat

`noter` : score de V entier, V pair, V impair et V2, seul puis en moyenne (scores centrés-réduits
par playlist, comme `reclasseur.predire`) avec `b240c` (modèle `mac_vol_B2pcap.txt`, noté ici sur
toute l'union des tables `mac_volp`) et avec `b240pile` (Mac mini : seulement ses 200 premiers ;
un candidat absent de ses 200 reçoit le plus bas score centré de la playlist moins 1).
"""

import sys
import time
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

from banc import cache, candidats, comparer
from banc.arbitre import reclasseur, suivi, table

NOM_TABLE = "mac_volp"
reclasseur.FILS = 8  # consigne de la nuit : 8 fils au plus sur ce Mac


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def dossier_cat():
    return cache.dossier_derive("mac_ethan") / "catboost"


def centrer(t: pl.DataFrame, nom: str) -> pl.DataFrame:
    s = pl.col("score")
    return t.select(
        "playlist_idx",
        "track_idx",
        ((s - s.mean().over("playlist_idx")) / (s.std().over("playlist_idx") + 1e-9)).alias(nom),
    )


def scores_b240c(d: str) -> pl.DataFrame:
    chemin = cache.dossier_derive("mac_ethan") / "catboost" / f"scores_b240c_{d}.parquet"
    if chemin.exists():
        return pl.read_parquet(chemin)
    booster = lgb.Booster(model_file=str(suivi.dossier() / "mac_vol_B2pcap.txt"))
    c = reclasseur.predire(booster, table.lots(d, NOM_TABLE), booster.feature_name())
    c = c.select("playlist_idx", "track_idx", "score")
    c.write_parquet(chemin)
    return c


def scores_pile(d: str) -> pl.DataFrame | None:
    chemin = cache.dossier_derive("telechargements") / f"mac_mini-{d}-reclasseur_b240pile.parquet"
    return (
        pl.read_parquet(chemin).select("playlist_idx", "track_idx", "score")
        if chemin.exists()
        else None
    )


def noter_table(t: pl.DataFrame, d: str) -> dict:
    e = candidats.entree(d)
    tab = candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], e.visibles, n_max=200)
    pred = reclasseur.propositions(
        tab, e, secours=[candidats.lire("voisins", d)], repli=candidats.vue(d).populaires()
    )
    n = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    sc = lambda m: comparer.Notes(n.ndcg[m], n.recall[m]).score()["score"]  # noqa: E731
    return {"tout": n.score()["score"], "pair": sc(pair), "impair": sc(~pair), "notes": n}


def moyenne(a: pl.DataFrame, b: pl.DataFrame) -> pl.DataFrame:
    ca, cb = centrer(a, "a"), centrer(b, "b")
    j = ca.join(cb, on=["playlist_idx", "track_idx"], how="left")
    # absent des 200 premiers de b (`plancher`) : sous le plus bas de la playlist
    j = j.with_columns(pl.col("b").fill_null(pl.col("b").min().over("playlist_idx") - 1.0))
    return j.select("playlist_idx", "track_idx", ((pl.col("a") + pl.col("b")) / 2).alias("score"))


def noter(nom: str) -> None:
    for d in ("V", "V2"):
        cat = pl.read_parquet(dossier_cat() / f"scores_{nom}_{d}.parquet")
        b240c = scores_b240c(d)
        pile = scores_pile(d)
        essais = {"cat": cat, "b240c": b240c, "b240c+cat": moyenne(b240c, cat)}
        if pile is not None:
            essais["b240pile (200 premiers)"] = pile
            essais["b240pile+cat"] = moyenne(cat, pile)
        notes = {}
        for k, t in essais.items():
            r = noter_table(t, d)
            notes[k] = r["notes"]
            dire(
                f"{d} {k:<24} entier {r['tout']:.4f} ; pairs {r['pair']:.4f} ; impairs {r['impair']:.4f}"
            )
        e = candidats.entree(d)
        for a, b in (("b240c", "b240c+cat"), ("b240c", "cat")) + (
            (("b240pile (200 premiers)", "b240pile+cat"),) if pile is not None else ()
        ):
            c = comparer.comparer(notes[a], notes[b], scenarios=e.scenario)
            print(f"  {d} : {a} (A) contre {b} (B)", flush=True)
            print("\n".join(comparer.afficher(c).splitlines()[:3]), flush=True)


def exporter(nom: str, nom_sortie: str) -> None:
    racine = cache.dossier_derive("mac_ethan").parent
    for d in ("V", "V2", "test"):
        t = pl.read_parquet(dossier_cat() / f"scores_{nom}_{d}.parquet")
        e = candidats.entree(d)
        tab = candidats.normaliser(
            t["playlist_idx"], t["track_idx"], t["score"], e.visibles, n_max=200
        )
        tab = tab.select("playlist_idx", "track_idx", "score")
        chemin = racine / "depot" / d / f"mac_ethan-{d}-reclasseur_{nom_sortie}.parquet"
        tab.write_parquet(chemin, compression="zstd")
        dire(f"{d} : {len(tab)} lignes, {tab['playlist_idx'].n_unique()} playlists, hors vue "
             f"{candidats.hors_vue(tab, candidats.vue(d).comptes())} -> {chemin}")  # fmt: skip


def moyenne_exports(chemins_par_decoupe: dict) -> None:
    """Moyenne de modèles livrés en 200 premiers (scores centrés-réduits par playlist ; un
    candidat absent des 200 d'un modèle reçoit le plus bas score de ce modèle moins 1)."""
    for d, chemins in chemins_par_decoupe.items():
        tables = [pl.read_parquet(c).select("playlist_idx", "track_idx", "score") for c in chemins]
        notes = []
        for t in tables:
            notes.append(noter_table(t, d))
        cs = [centrer(t, f"m{k}") for k, t in enumerate(tables)]
        u = pl.concat([c.select("playlist_idx", "track_idx") for c in cs]).unique()
        for k, c in enumerate(cs):
            u = u.join(c, on=["playlist_idx", "track_idx"], how="left").with_columns(
                pl.col(f"m{k}").fill_null(pl.col(f"m{k}").min().over("playlist_idx") - 1.0)
            )
        u = u.select(
            "playlist_idx", "track_idx",
            (pl.sum_horizontal([f"m{k}" for k in range(len(cs))]) / len(cs)).alias("score"),
        )  # fmt: skip
        r = noter_table(u, d)
        env = __import__("os").environ
        if env.get("MAC_ETHAN_SORTIE_MOY"):  # écrit la moyenne (200 premiers) sous son nom final
            e0 = candidats.entree(d)
            tab = candidats.normaliser(
                u["playlist_idx"], u["track_idx"], u["score"], e0.visibles, n_max=200
            )
            tab = tab.select("playlist_idx", "track_idx", "score")
            racine = cache.dossier_derive("mac_ethan").parent
            chemin = (
                racine
                / "depot"
                / d
                / f"mac_ethan-{d}-reclasseur_{env['MAC_ETHAN_SORTIE_MOY']}.parquet"
            )
            tab.write_parquet(chemin, compression="zstd")
            dire(f"{d} : moyenne écrite, {len(tab)} lignes, hors vue "
                 f"{candidats.hors_vue(tab, candidats.vue(d).comptes())}, NaN {int(tab['score'].is_nan().sum())} -> {chemin}")  # fmt: skip
        ref = env.get(f"MAC_ETHAN_REF_{d}")
        if ref:  # comparaison à un fichier de référence (ex. la moyenne à deux du Mac mini)
            nr = noter_table(pl.read_parquet(ref).select("playlist_idx", "track_idx", "score"), d)
            dire(
                f"{d} référence {Path(ref).name} entier {nr['tout']:.4f} ; pairs {nr['pair']:.4f} ; impairs {nr['impair']:.4f}"
            )
            e1 = candidats.entree(d)
            cmp = comparer.comparer(nr["notes"], r["notes"], scenarios=e1.scenario)
            print(f"  {d} : référence (A) contre la moyenne (B)", flush=True)
            print("\n".join(comparer.afficher(cmp).splitlines()[:2]), flush=True)
        for c, n in zip(chemins, notes, strict=True):
            dire(
                f"{d} {Path(c).name:<48} entier {n['tout']:.4f} ; pairs {n['pair']:.4f} ; impairs {n['impair']:.4f}"
            )
        dire(
            f"{d} MOYENNE de {len(chemins)}{'':<36} entier {r['tout']:.4f} ; pairs {r['pair']:.4f} ; impairs {r['impair']:.4f}"
        )
        e = candidats.entree(d)
        for c, n in zip(chemins, notes, strict=True):
            cmp = comparer.comparer(n["notes"], r["notes"], scenarios=e.scenario)
            print(f"  {d} : {Path(c).name} (A) contre la moyenne (B)", flush=True)
            print("\n".join(comparer.afficher(cmp).splitlines()[:2]), flush=True)


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "noter":
        noter(reste[0])
    elif etape == "exporter":
        exporter(reste[0], reste[1])
    elif etape == "moyenne_exports":  # moyenne_exports V:a.parquet,b.parquet V2:c,d
        moyenne_exports({x.split(":")[0]: x.split(":")[1].split(",") for x in reste})
