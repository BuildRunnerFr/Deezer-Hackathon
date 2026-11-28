"""M1 du ticket 29 : le reclasseur « titre + 10 », appris sur les seules lignes de ce scénario.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m1.py tables
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m1.py entrainer
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m1.py noter
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m1.py exporter

Les tables viennent du Mac d'Ethan (`MAC_MINI_TABLE`, par défaut `mac_volh` : 9 sources,
familles `paires`, `contexte`, `deux_passes` et produit dense du deux tours, les 87 variables
de `reclasseur_b240h`, demandées par l'ORDRE 3). `tables` en écrit
une copie réduite aux playlists du scénario `titre_10` (`<table>_t10`), pour les plis B2a à
B2d, V, V2 et test. Le modèle n'apprend que sur les plis (jamais sur V ni V2) ; l'arrêt
anticipé, s'il est demandé (`MAC_MINI_ARRET`), se fait sur V pair.
Réglages par variables d'environnement : `MAC_MINI_TAUX`, `MAC_MINI_FEUILLES`,
`MAC_MINI_MINDATA`, `MAC_MINI_ARBRES`, `MAC_MINI_FILS`.
"""

import os
import sys
import time

import numpy as np
import polars as pl

from banc import candidats, comparer, journal, mac_mini
from banc.arbitre import reclasseur, suivi, table
from banc.mac_ethan import pic_memoire_mo
from banc.masquage import SCENARIOS

SCENARIO = "titre_10"
CODE = [s.nom for s in SCENARIOS].index(SCENARIO)  # code de la colonne `scenario` des tables
TABLE = os.environ.get("MAC_MINI_TABLE", "mac_volh")
CIBLE = f"{TABLE}_t10"
PLIS = ["B2a", "B2b", "B2c", "B2d"]
NOM = os.environ.get("MAC_MINI_NOM", "t10")
MODELE = f"mac_mini_{NOM}.txt"


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def du_scenario(decoupe: str) -> np.ndarray:
    """Masque booléen des playlists `titre_10` de la découpe."""
    return np.asarray(candidats.entree(decoupe).scenario) == SCENARIO


def tables(decoupes: list[str]) -> None:
    """Le scénario est lu dans la colonne `scenario` de la table elle-même : cette étape ne
    lit ni la découpe ni les candidats."""
    for d in decoupes:
        with journal.Chrono() as c:
            r = mac_mini.ecrire_table_filtree(
                table.lots(d, TABLE), table.dossier_table(d, CIBLE), CODE
            )
        dire(f"table {d}/{CIBLE} : {r['playlists']} playlists, {r['lignes']} lignes, "
             f"{r['lots']} lots, {c.duree_s:.0f} s")  # fmt: skip
        if d == "V":  # témoin de l'arrêt anticipé : les seules playlists de numéro pair
            r = mac_mini.ecrire_table_filtree(
                table.lots(d, TABLE), table.dossier_table(d, f"{CIBLE}_pair"), CODE, parite=0
            )
            dire(f"table V/{CIBLE}_pair : {r['playlists']} playlists, {r['lignes']} lignes")


def colonnes() -> list[str]:
    # sans `m_*` (décalage V / test), `s_dur` (absente des plis) ni `scenario` (constante ici)
    return [
        c
        for c in table.noms_variables(PLIS[0], CIBLE)
        if not c.startswith("m_") and c not in ("s_dur", "scenario")
    ]


def entrainer(plis: list[str]) -> None:
    env = os.environ
    params = dict(reclasseur.PARAMETRES) | {"lambdarank_truncation_level": 300}
    params["learning_rate"] = float(env.get("MAC_MINI_TAUX", params["learning_rate"]))
    params["num_leaves"] = int(env.get("MAC_MINI_FEUILLES", params["num_leaves"]))
    params["min_data_in_leaf"] = int(env.get("MAC_MINI_MINDATA", params["min_data_in_leaf"]))
    params["num_threads"] = int(env.get("MAC_MINI_FILS", "8"))
    tours = int(env.get("MAC_MINI_ARBRES", "300"))
    arret = int(env.get("MAC_MINI_ARRET", "0"))
    cols = colonnes()
    lots = [chemin for d in plis for chemin in table.lots(d, CIBLE)]
    # arrêt anticipé sur V pair (métrique NDCG de LightGBM), jamais sur V impair ni V2
    temoins = table.lots("V", f"{CIBLE}_pair") if arret else None
    with journal.Chrono() as c:
        booster = reclasseur.entrainer(
            lots, cols, params, tours, chemins_temoin=temoins, arret=arret or 40, poids=True,
            dire=dire,
        )  # fmt: skip
    booster.save_model(str(suivi.dossier() / MODELE))
    dire(f"modèle {MODELE} : appris sur {'+'.join(plis)} ({len(lots)} lots, {len(cols)} variables), "
         f"{booster.num_trees()} arbres, {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    dire(
        "  importance : "
        + ", ".join(f"{n} {g:.1f}" for n, g in reclasseur.importances(booster)[:12])
    )
    dire(f"  réglages : {params}")


def _classement(decoupe: str) -> pl.DataFrame:
    import lightgbm as lgb

    booster = lgb.Booster(model_file=str(suivi.dossier() / MODELE))
    return reclasseur.predire(booster, table.lots(decoupe, CIBLE), booster.feature_name())


def noter(decoupes: list[str]) -> None:
    for d in decoupes:
        e = candidats.entree(d)
        pred = reclasseur.propositions(
            _classement(d),
            e,
            secours=[candidats.lire("voisins", d)],
            repli=candidats.vue(d).populaires(),
        )
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        m = mac_mini.moities(notes, du_scenario(d))
        dire(f"{d}, scénario {SCENARIO} ({int(du_scenario(d).sum())} playlists) : "
             f"{m['entier']['score']:.4f} (NDCG {m['entier']['ndcg']:.4f}, "
             f"Recall {m['entier']['recall']:.4f}) ; pairs {m['pair']['score']:.4f}, "
             f"impairs {m['impair']['score']:.4f}")  # fmt: skip
        journal.journaliser(session="mac_mini", modele=f"m1:{NOM}", decoupe=d, score=m["entier"],
                            parametres={"table": CIBLE, "plis": PLIS, "scenario": SCENARIO},
                            note=f"noté sur le seul scénario {SCENARIO}")  # fmt: skip


def exporter(decoupes: list[str]) -> None:
    """200 premiers candidats par playlist `titre_10` (playlist_idx, track_idx, score) dans
    `RACINE/arbitre/export/mac_mini-<decoupe>-reclasseur_<nom>.parquet`."""
    sortie = suivi.dossier() / "export"
    sortie.mkdir(exist_ok=True)
    for d in decoupes:
        c = _classement(d)
        c = c.filter(pl.col("rang") <= 200).select("playlist_idx", "track_idx", "score")
        chemin = sortie / f"mac_mini-{d}-reclasseur_{NOM}.parquet"
        c.write_parquet(chemin, compression="zstd")
        dire(f"{d} : {len(c)} lignes, {c['playlist_idx'].n_unique()} playlists -> {chemin}")


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "tables":
        tables(reste or [*PLIS, "V", "V2", "test"])
    elif etape == "entrainer":
        entrainer(reste or PLIS)
    elif etape == "noter":
        noter(reste or ["V", "V2"])
    elif etape == "exporter":
        exporter(reste or ["V", "V2", "test"])
    else:
        raise SystemExit(f"étape inconnue : {etape}")
