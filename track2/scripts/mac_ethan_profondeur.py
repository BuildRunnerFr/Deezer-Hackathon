"""ORDRE 8 du ticket 21, mesure 1 : la profondeur. `voisins` et `cooc` (réglages de la
session candidats, par scénario) poussés à 3 000 candidats par playlist sur V ; part des cachés
dans les k premiers (`r@k`) et Recall@50 d'un tri parfait (`pl@k`) pour k = 300, 1 000, 3 000,
pour chaque source et pour leur union.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_profondeur.py [N]

Les listes profondes sont gardées hors git dans `RACINE/mac_ethan/profond/V_<source>.parquet`
(format commun, sans plafond de 300) : elles servent à l'étage 1 de la cascade.
"""

import sys
import time

from banc import cache, candidats, journal
from banc.mac_ethan import pic_memoire_mo
from banc.modeles import etapes, lancer
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.voisins_playlists import Voisinage

PALIERS = (50, 300, 1000, 3000)


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def profond(nom: str, v, e, n: int):
    if nom == "voisins":
        modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
        triplets = lancer.par_scenario(
            e, etapes.REGLAGES_VOISINS, lambda s, r: lancer.voisins(modele, s, r, n)
        )
    else:
        modele = Cooccurrence(v.indptr, v.indices, v.n_morceaux)
        triplets = lancer.par_scenario(
            e, etapes.REGLAGES_COOC, lambda s, r: lancer.cooc_par_tranches(modele, s, r, n=n)
        )
    return candidats.normaliser(*triplets, e.visibles, n_max=n)


def main(n: int = 3000) -> None:
    e = candidats.entree("V")
    v = candidats.vue("V")
    dossier = cache.dossier_derive("mac_ethan") / "profond"
    dossier.mkdir(parents=True, exist_ok=True)
    tables = {}
    for nom in ("voisins", "cooc"):
        with journal.Chrono() as c:
            tables[nom] = profond(nom, v, e, n)
        tables[nom].write_parquet(dossier / f"V_{nom}.parquet", compression="zstd")
        dire(f"{nom} : {len(tables[nom])} lignes, {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo")
    for libelle, liste in (
        ("voisins", [tables["voisins"]]),
        ("cooc", [tables["cooc"]]),
        ("union", list(tables.values())),
    ):
        p = candidats.plafonds(liste, e, paliers=PALIERS)
        ligne = " ; ".join(
            f"r@{k} {p['global'][k]['rappel']:.4f} pl@{k} {p['global'][k]['plafond']:.4f}"
            for k in PALIERS
        )
        dire(f"{libelle:<8} {ligne}")
        for s in dict.fromkeys(e.scenario.tolist()):
            dire(
                f"   {s:<16} pl@1000 {p[s][1000]['plafond']:.4f} pl@3000 {p[s][3000]['plafond']:.4f}"
            )
        journal.journaliser(
            session="mac_ethan",
            modele=f"profondeur:{libelle}",
            parametres={
                "n": n,
                "sources": [k for k in tables] if libelle == "union" else [libelle],
            },
            decoupe="V",
            score=None,
            memoire_max_mo=pic_memoire_mo(),
            note=ligne,
        )


if __name__ == "__main__":
    main(int(sys.argv[1]) if len(sys.argv) > 1 else 3000)
