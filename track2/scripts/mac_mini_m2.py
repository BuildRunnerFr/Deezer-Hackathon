"""ORDRE 4 du ticket 29 : `reclasseur_b240c` réappris avec un autre tirage des négatifs.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m2.py tables
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m2.py entrainer
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m2.py noter
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_mini_m2.py exporter

Même modèle que `reclasseur_b240c` du Mac d'Ethan : 9 sources, 85 variables (familles de base,
`paires`, `contexte`, `deux_passes`, sans le produit dense), plis B2a à B2d (240 000
playlists), 10 % des négatifs, LightGBM lambdarank, poids IDCG, troncature 300, 511 feuilles,
`min_data_in_leaf` 500, 500 arbres, taux 0,08. Seule différence : la graine du tirage des
négatifs (`MAC_MINI_GRAINE`, 7 par défaut), pour un deuxième modèle à moyenner avec le premier.
Les tables des plis sont reconstruites ici (`mac_mini_s<graine>`) ; V, V2 et test se lisent
dans les tables venues du Mac d'Ethan (`MAC_MINI_TABLE_NOTES`, toute l'union, sans tirage).
Aucun apprentissage sur V ni V2. Mémoire : arrêt du processus au-dessus de `MAC_MINI_PLAFOND_GO`.
"""

import os
import sys
import time

import numpy as np
import polars as pl

os.environ["MAC_ETHAN_FAMILLES_G"] = "1"  # familles `contexte` et `deux_passes`
os.environ["MAC_ETHAN_PAIRES"] = "1"  # famille `paires`
os.environ.pop("MAC_ETHAN_DOT", None)  # pas de produit dense (il n'apporte rien, ÉTAT 90 de #21)
sys.path.insert(0, os.path.dirname(__file__))

import mac_ethan_volume as vol  # noqa: E402

from banc import candidats, comparer, journal, mac_mini  # noqa: E402
from banc.arbitre import reclasseur, suivi, table  # noqa: E402
from banc.mac_ethan import pic_memoire_mo  # noqa: E402

GRAINE = int(os.environ.get("MAC_MINI_GRAINE", "7"))
PART_NEGATIFS = float(os.environ.get("MAC_MINI_PART", "0.10"))
TABLE = f"mac_mini_s{GRAINE}"
TABLE_NOTES = os.environ.get("MAC_MINI_TABLE_NOTES", "mac_volp")
PLIS = ["B2a", "B2b", "B2c", "B2d"]
NOM = os.environ.get("MAC_MINI_NOM", f"b240s{GRAINE}")
MODELE = f"mac_mini_{NOM}.txt"
MODELE_REFERENCE = "mac_vol_B2pcap.txt"  # `reclasseur_b240c` du Mac d'Ethan
PLAFOND_GO = float(os.environ.get("MAC_MINI_PLAFOND_GO", "12.8"))  # 80 % de 16 Go


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def tables(plis: list[str]) -> None:
    for d in plis:
        with journal.Chrono() as c:
            r = mac_mini.ecrire_table_tiree(
                d, vol.SOURCES, TABLE, PART_NEGATIFS, GRAINE, avant_tirage=vol.familles_g(d),
                dire=dire,
            )  # fmt: skip
        dire(f"table {d}/{TABLE} : {r['playlists']} playlists, {r['lignes']} lignes, "
             f"{r['positifs']} cachés, {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo")  # fmt: skip


def colonnes() -> list[str]:
    """Les variables de `b240c`, dans son ordre : lues dans le modèle du Mac d'Ethan
    (`mac_vol_B2pcap.txt`) s'il est là. Sinon celles de la table de V, sans `m_*` (décalage
    V / test), `s_dur` ni le produit dense. La table des plis reconstruite ici en a trois de
    plus (`co_idf_moy`, `co_3_premiers`, `co_3_derniers`, ajoutées depuis à la famille
    `paires`) : elles ne sont pas dans `b240c`, donc pas ici non plus."""
    reference = suivi.dossier() / MODELE_REFERENCE
    if reference.exists():
        import lightgbm as lgb

        cols = lgb.Booster(model_file=str(reference)).feature_name()
    else:
        cols = [
            c
            for c in table.noms_variables("V", TABLE_NOTES)
            if not c.startswith(("m_", "dot_")) and c != "s_dur"
        ]
    absentes = set(cols) - set(table.noms_variables(PLIS[0], TABLE))
    if absentes:
        raise SystemExit(f"Variables absentes de {PLIS[0]}/{TABLE} : {sorted(absentes)}")
    return cols


def entrainer(plis: list[str]) -> None:
    env = os.environ
    params = dict(reclasseur.PARAMETRES) | {
        "lambdarank_truncation_level": 300,
        "learning_rate": float(env.get("MAC_MINI_TAUX", "0.08")),
        "num_leaves": int(env.get("MAC_MINI_FEUILLES", "511")),
        "min_data_in_leaf": int(env.get("MAC_MINI_MINDATA", "500")),
        "num_threads": int(env.get("MAC_MINI_FILS", "10")),
    }
    tours = int(env.get("MAC_MINI_ARBRES", "500"))
    cols = colonnes()
    lots = [chemin for d in plis for chemin in table.lots(d, TABLE)]
    dire(f"entraînement sur {'+'.join(plis)} : {len(lots)} lots, {len(cols)} variables, "
         f"{tours} arbres, réglages {params}")  # fmt: skip
    with journal.Chrono() as c:
        booster = reclasseur.entrainer(lots, cols, params, tours, poids=True, dire=dire)
    booster.save_model(str(suivi.dossier() / MODELE))
    dire(f"modèle {MODELE} : {booster.num_trees()} arbres, {c.duree_s:.0f} s, "
         f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    dire(
        "  importance : "
        + ", ".join(f"{n} {g:.1f}" for n, g in reclasseur.importances(booster)[:12])
    )


def _classement(decoupe: str) -> pl.DataFrame:
    import lightgbm as lgb

    booster = lgb.Booster(model_file=str(suivi.dossier() / MODELE))
    return reclasseur.predire(booster, table.lots(decoupe, TABLE_NOTES), booster.feature_name())


def noter(decoupes: list[str]) -> None:
    for d in decoupes:
        e = candidats.entree(d)
        pred = reclasseur.propositions(
            _classement(d),
            e,
            secours=[candidats.lire("voisins", d)],
            repli=candidats.vue(d).populaires(),
        )
        np.save(suivi.dossier() / f"pred_{d}_mac_mini_{NOM}.npy", pred)
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        m = mac_mini.moities(notes, np.ones(len(e), dtype=bool))
        detail = notes.par_scenario(e.scenario)
        dire(f"{d} entier {m['entier']['score']:.4f} (NDCG {m['entier']['ndcg']:.4f}, "
             f"Recall {m['entier']['recall']:.4f}) ; pairs {m['pair']['score']:.4f}, "
             f"impairs {m['impair']['score']:.4f}")  # fmt: skip
        dire("  par scénario : " + " ".join(f"{k}={x['score']:.4f}" for k, x in detail.items()))
        journal.journaliser(session="mac_mini", modele=f"m2:{NOM}", decoupe=d, score=m["entier"],
                            parametres={"table": TABLE, "plis": PLIS, "graine": GRAINE,
                                        "part_negatifs": PART_NEGATIFS},
                            par_scenario=detail, memoire_max_mo=pic_memoire_mo())  # fmt: skip


def exporter(decoupes: list[str]) -> None:
    """200 premiers candidats par playlist (playlist_idx, track_idx, score) dans
    `RACINE/arbitre/export/mac_mini-<decoupe>-reclasseur_<nom>.parquet`."""
    sortie = suivi.dossier() / "export"
    sortie.mkdir(exist_ok=True)
    for d in decoupes:
        c = _classement(d)
        c = c.filter(pl.col("rang") <= 200).select("playlist_idx", "track_idx", "score")
        chemin = sortie / f"mac_mini-{d}-reclasseur_{NOM}.parquet"
        c.write_parquet(chemin, compression="zstd")
        nan = int(c["score"].is_nan().sum())
        dire(f"{d} : {len(c)} lignes, {c['playlist_idx'].n_unique()} playlists, {nan} NaN "
             f"-> {chemin}")  # fmt: skip


if __name__ == "__main__":
    mac_mini.surveiller_memoire(PLAFOND_GO, dire)
    etape, *reste = sys.argv[1:]
    if etape == "tables":
        tables(reste or PLIS)
    elif etape == "entrainer":
        entrainer(reste or PLIS)
    elif etape == "noter":
        noter(reste or ["V", "V2"])
    elif etape == "exporter":
        exporter(reste or ["V", "V2", "test"])
    else:
        raise SystemExit(f"étape inconnue : {etape}")
