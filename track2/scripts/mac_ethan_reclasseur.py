"""ORDRE 6 point 3 du ticket 21 : le reclasseur de la session arbitre (importé sans
modification) en deux moitiés croisées sur V, à 7 sources puis avec nos sources en plus.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_reclasseur.py s7 s8
    (s7 = voisins jumeaux titre cooc suites artiste album ; s8 = s7 + vecteurs_propages ;
     s9 = s8 + deuxtours)

Chaque essai : tables `RACINE/arbitre/table/V/<prefixe>_{pair,impair}`, un modèle par moitié
qui classe l'autre, score officiel, comparaison au premier essai avec intervalle à 95 %,
importances (gain) du modèle appris sur la moitié paire. Rien n'est déposé.
"""

import sys
import time

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import reclasseur, table
from banc.mac_ethan import pic_memoire_mo

S7 = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album"]
ESSAIS = {
    "s7": S7,
    "s8": S7 + ["vecteurs_propages"],
    "s9": S7 + ["vecteurs_propages", "deuxtours"],
    "s8d": S7 + ["deuxtours"],
    # versions filtrées (compte >= 1 dans la vue, `scripts/mac_ethan_filtrer.py`)
    "f7": [f"f_{x}" for x in S7],
    "f8": [f"f_{x}" for x in S7 + ["vecteurs_propages"]],
    "f8d": [f"f_{x}" for x in S7 + ["deuxtours"]],
    "f8c": [f"f_{x}" for x in S7] + ["deuxtours_c"],  # deux tours complet (13 500 pas)
}
TOURS = 300


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def croise(prefixe: str, sources: list[str], e, refaire: bool = False):
    noms = [f"mac_{prefixe}_pair", f"mac_{prefixe}_impair"]
    tout = np.arange(len(e))
    for m in (0, 1):
        if refaire or not table.lots("V", noms[m]):
            r = table.ecrire("V", sources, tout[tout % 2 == m], noms[m], dire=lambda _: None)
            dire(
                f"table {noms[m]} : {r['lignes']} lignes, {r['duree_s']} s, pic {r['memoire_max_mo']} Mo"
            )
    colonnes = table.noms_variables("V", noms[0])
    params = dict(reclasseur.PARAMETRES)
    parts, importances = [], None
    with journal.Chrono() as c:
        for m in (0, 1):
            booster = reclasseur.entrainer(table.lots("V", noms[m]), colonnes, params, TOURS)
            if m == 0:
                importances = reclasseur.importances(booster)
            parts.append(reclasseur.predire(booster, table.lots("V", noms[1 - m]), colonnes))
    classement = pl.concat(parts).sort(["playlist_idx", "rang"])
    repli = candidats.vue("V").populaires()
    ref = candidats.lire("voisins", "V")
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    return notes, colonnes, importances, c.duree_s


def main(essais: list[str]) -> None:
    e = candidats.entree("V")
    pair = np.arange(len(e)) % 2 == 0
    premier = None
    for nom in essais:
        notes, colonnes, imp, duree = croise(nom, ESSAIS[nom], e)
        s = notes.score()
        moities = [
            comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"] for m in (pair, ~pair)
        ]
        dire(
            f"{nom} ({len(ESSAIS[nom])} sources, {len(colonnes)} variables) : score {s['score']:.4f} "
            f"NDCG {s['ndcg']:.4f} Recall {s['recall']:.4f} ; moitiés {moities[0]:.4f}/{moities[1]:.4f}"
            f" ; {duree:.0f} s, pic {pic_memoire_mo():.0f} Mo"
        )
        detail = notes.par_scenario(e.scenario)
        dire("  par scénario : " + " ".join(f"{k}={v['score']:.4f}" for k, v in detail.items()))
        dire("  importance (gain %) : " + ", ".join(f"{n} {g:.1f}" for n, g in imp[:20]))
        propres = [(n, g) for n, g in imp if "vecteurs" in n or "deuxtours" in n]
        if propres:
            dire("  nos variables : " + ", ".join(f"{n} {g:.2f}" for n, g in propres))
        journal.journaliser(
            session="mac_ethan",
            modele=f"reclasseur_croise_{nom}",
            parametres={"sources": ESSAIS[nom], "tours": TOURS, "variables": len(colonnes)},
            decoupe="V",
            score=s,
            par_scenario=detail,
            duree_s=duree,
            memoire_max_mo=pic_memoire_mo(),
            note=f"moitiés {moities[0]:.4f}/{moities[1]:.4f} ; deux moitiés croisées de V",
        )
        if premier is None:
            premier = (nom, notes)
        else:
            dire(f"  {premier[0]} (A) contre {nom} (B) :")
            print(
                comparer.afficher(comparer.comparer(premier[1], notes, scenarios=e.scenario)),
                flush=True,
            )


if __name__ == "__main__":
    main(sys.argv[1:] or ["s7", "s8"])
