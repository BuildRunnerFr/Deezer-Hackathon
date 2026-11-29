"""ORDRE 41 du ticket 21 : la capacité du reclasseur (arbres, taux, feuilles, min_data_in_leaf).

    UV_NO_SYNC=1 MAC_ETHAN_TABLE=mac_volp uv run python -X utf8 scripts/mac_ethan_capacite.py temoin
    UV_NO_SYNC=1 MAC_ETHAN_TABLE=mac_volp uv run python -X utf8 scripts/mac_ethan_capacite.py essai NOM TAUX FEUILLES MIN_DATA MAX_ARBRES [B2a ...]

Apprentissage sur les plis (ou B), arrêt anticipé sur V PAIR (métrique NDCG de LightGBM,
patience 100), notation sur V IMPAIR (score officiel) ; chaque essai est comparé au réglage
actuel (`ref` : 0,08 / 127 / 100 / 300 arbres sans arrêt) sur les mêmes playlists.
"""

import os
import sys
import time

import numpy as np

from banc import candidats, comparer, journal
from banc.arbitre import reclasseur, suivi, table
from banc.mac_ethan import pic_memoire_mo

NOM = os.environ.get("MAC_ETHAN_TABLE", "mac_volp")


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def temoin() -> None:
    """Tables de V pair et V impair (mêmes variables que la table de V)."""
    sys.path.insert(0, os.path.dirname(__file__))
    import mac_ethan_volume as vol

    e = candidats.entree("V")
    tout = np.arange(len(e))
    for m, nom in ((0, f"{NOM}_pair"), (1, f"{NOM}_impair")):
        r = table.ecrire("V", vol.SOURCES, tout[tout % 2 == m], nom, dire=lambda _: None,
                         avant_tirage=vol.familles_g("V"))  # fmt: skip
        dire(f"table {nom} : {r['lignes']} lignes")


def colonnes() -> list[str]:
    return [
        c
        for c in table.noms_variables("V", f"{NOM}_pair")
        if not c.startswith("m_") and c != "s_dur"
    ]


def essai(nom: str, taux: float, feuilles: int, min_data: int, max_arbres: int, plis: list[str]):
    cols = colonnes()
    params = dict(reclasseur.PARAMETRES) | {
        "lambdarank_truncation_level": 300,
        "learning_rate": taux,
        "num_leaves": feuilles,
        "min_data_in_leaf": min_data,
    }
    lots = [c for d in plis for c in table.lots(d, NOM)]
    temoins = table.lots("V", f"{NOM}_pair") if nom != "ref" else None
    with journal.Chrono() as c:
        booster = reclasseur.entrainer(
            lots, cols, params, max_arbres, chemins_temoin=temoins, arret=100, poids=True
        )
    booster.save_model(str(suivi.dossier() / f"mac_cap_{nom}.txt"))
    meilleur = booster.best_iteration or booster.num_trees()
    classement = reclasseur.predire(
        booster, table.lots("V", f"{NOM}_impair"), cols, n_tours=meilleur
    )
    e = candidats.entree("V")
    pred = reclasseur.propositions(
        classement,
        e,
        secours=[candidats.lire("voisins", "V")],
        repli=candidats.vue("V").populaires(),
    )
    impair = np.arange(len(e)) % 2 == 1
    np.save(suivi.dossier() / f"pred_Vimpair_mac_cap_{nom}.npy", pred[impair])
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    ni = comparer.Notes(notes.ndcg[impair], notes.recall[impair])
    dire(f"essai {nom} (taux {taux}, feuilles {feuilles}, min_data {min_data}, max {max_arbres}) : "
         f"{meilleur} arbres retenus, V impair {ni.score()['score']:.4f}, {c.duree_s:.0f} s, "
         f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    if nom != "ref":
        ref = np.load(suivi.dossier() / "pred_Vimpair_mac_cap_ref.npy")
        ip = np.asarray(e.masques_indptr)
        idx = np.flatnonzero(impair)
        bornes = np.concatenate([[0], np.cumsum(np.diff(ip)[idx])])
        masques = np.concatenate([e.masques_indices[ip[i] : ip[i + 1]] for i in idx])
        na = comparer.noter(ref, bornes, masques)
        nb = comparer.noter(pred[impair], bornes, masques)
        print(
            comparer.afficher(comparer.comparer(na, nb, scenarios=e.scenario[impair])), flush=True
        )
    journal.journaliser(session="mac_ethan", modele=f"capacite:{nom}", decoupe="V",
                        score=ni.score(), parametres={"taux": taux, "feuilles": feuilles,
                        "min_data": min_data, "max_arbres": max_arbres, "arbres": meilleur,
                        "plis": plis, "table": NOM}, note="noté sur V impair")  # fmt: skip


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "temoin":
        temoin()
    else:
        nom, taux, feuilles, md, ma, *plis = reste
        essai(
            nom, float(taux), int(feuilles), int(md), int(ma), plis or ["B2a", "B2b", "B2c", "B2d"]
        )
