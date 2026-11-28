"""Point zéro (étape 6) : les 50 morceaux les plus fréquents, notés sur une découpe figée.

    uv run python -X utf8 scripts/point_zero.py V

Simple comptage, aucun entraînement. La fréquence est comptée sur ce que les générateurs ont
le droit de voir (A entier + parties visibles de B, V, V2). Le résultat est journalisé.
"""

import sys

import numpy as np

from banc import cache, comparer, journal
from banc.masquage import SCENARIOS

nom_decoupe = sys.argv[1] if len(sys.argv) > 1 else "V"
with journal.Chrono() as chrono:
    generateurs = cache.charger_generateurs()
    decoupe = cache.charger_decoupe(nom_decoupe)
    compte = generateurs.nb_playlists_par_morceau()
    plus_frequents = np.argsort(-compte, kind="stable")[:100]
    predictions = np.empty((len(decoupe), 50), dtype=np.int32)
    for i in range(len(decoupe)):
        libres = plus_frequents[~np.isin(plus_frequents, decoupe.visibles(i))]
        predictions[i] = libres[:50]
    notes = comparer.noter(predictions, decoupe.masques_indptr, decoupe.masques_indices)
    total, detail = notes.score(), notes.par_scenario(decoupe.scenario)

print(f"Point zéro « plus fréquents » sur {nom_decoupe} : {len(decoupe)} playlists")
print(f"score {total['score']:.4f}  NDCG@50 {total['ndcg']:.4f}  Recall@50 {total['recall']:.4f}")
print(
    f"{'scénario':<18}{'playlists':>10}{'NDCG@50':>10}{'Recall@50':>11}{'score':>9}{'cachés (méd.)':>15}"
)
nb_masques = np.diff(decoupe.masques_indptr)
for scenario in SCENARIOS:
    d = detail[scenario.nom]
    choix = decoupe.scenario == scenario.nom
    print(
        f"{scenario.nom:<18}{int(choix.sum()):>10}{d['ndcg']:>10.4f}{d['recall']:>11.4f}"
        f"{d['score']:>9.4f}{int(np.median(nb_masques[choix])):>15}"
    )
ligne = journal.journaliser(
    session="socle",
    modele="plus_frequents",
    parametres={"comptage": "generateurs (A + visibles de B, V, V2)", "k": 50},
    decoupe=nom_decoupe,
    score=total,
    par_scenario=detail,
    duree_s=chrono.duree_s,
    memoire_max_mo=chrono.memoire_max_mo,
    note="point zéro, simple comptage",
)
print("journalisé :", journal.chemin_journal(), "|", ligne["heure"])
