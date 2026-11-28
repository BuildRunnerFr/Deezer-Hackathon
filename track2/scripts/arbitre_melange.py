"""Mélange par scénario : poids réglés sur une moitié de V, vérifiés sur l'autre.

    uv run python -X utf8 scripts/arbitre_melange.py voisins jumeaux titre [--nom melange]

Écrit `RACINE/arbitre/melange_poids.json` (poids réglés sur tout V), la source `melange` pour V
et `RACINE/arbitre/pred_V_melange_croise.npy` (prédictions « croisées » : chaque moitié est
classée avec les poids réglés sur l'autre).
"""

import sys

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import melange, suivi, union

REFERENCE = "voisins"


def main(sources: list[str], sortie: str = "melange") -> None:
    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    tables = union.lire_sources(sources, "V")
    pred_ref = candidats.predictions(tables[REFERENCE], len(e), repli, e.visibles)
    notes_ref = comparer.noter(pred_ref, e.masques_indptr, e.masques_indices)
    base = notes_ref.score()
    a, b = melange.coefficients(base["ndcg"], base["recall"])
    print(f"référence {REFERENCE} : {base} ; objectif = {a:.3f} × NDCG + {b:.3f} × Recall")
    suivi.attendu(
        "melange_par_scenario",
        "+0,002 à +0,004 sur la meilleure source seule (0,1702) ; la somme simple a rendu "
        "+0,0017 ; gain surtout sur titre_seul et titre_1",
    )
    poids_finaux, parts_croise, parts_final = {}, [], []
    with journal.Chrono() as chrono:
        for scenario in dict.fromkeys(e.scenario.tolist()):
            playlists = np.flatnonzero(e.scenario == scenario)
            u = union.etiqueter(union.unir(tables, playlists), e)
            bloc = melange.Bloc.depuis(u, playlists, e.masques_indptr)
            pair = bloc.playlists % 2 == 0
            seules = {
                s: bloc.noter(melange.trait(u, s, "rr")).score()["score"]
                for s in union.sources_de(u)
            }
            p0, f0, _ = melange.regler(bloc, u, a, b, pair)
            p1, f1, _ = melange.regler(bloc, u, a, b, ~pair)
            pt, ft, _ = melange.regler(bloc, u, a, b)
            poids_finaux[scenario] = {"forme": ft, "poids": pt}
            # Croisé : la moitié paire reçoit les poids réglés sur l'impaire, et inversement.
            s0, s1 = melange.melanger(u, p0, f0), melange.melanger(u, p1, f1)
            ligne_paire = u["playlist_idx"].to_numpy() % 2 == 0
            croise = np.where(ligne_paire, s1, s0)
            n_c = bloc.noter(croise)
            print(
                f"\n{scenario} ({len(playlists)} playlists, {len(u)} lignes, "
                f"{len(u) / len(playlists):.0f} candidats par playlist)"
            )
            print("  sources seules (sans repli) :", {s: round(v, 4) for s, v in seules.items()})
            print(f"  réglé sur pairs   : {f0} {p0}")
            print(f"  réglé sur impairs : {f1} {p1}")
            print(f"  réglé sur tout    : {ft} {pt}")
            print(
                f"  croisé : {n_c.score()['score']:.4f} ; moitié paire "
                f"{comparer.Notes(n_c.ndcg[pair], n_c.recall[pair]).score()['score']:.4f}, "
                f"impaire {comparer.Notes(n_c.ndcg[~pair], n_c.recall[~pair]).score()['score']:.4f}"
            )
            cles = u.select("playlist_idx", "track_idx")
            parts_croise.append(cles.with_columns(pl.Series("score", croise)))
            parts_final.append(cles.with_columns(pl.Series("score", melange.melanger(u, pt, ft))))
            del u, bloc

    def classer(parts):
        t = pl.concat(parts)
        return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)

    croise = classer(parts_croise)
    pred = candidats.predictions(croise, len(e), repli, e.visibles)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    print("\n=== MÉLANGE PAR SCÉNARIO, croisé (B) contre", REFERENCE, "seul (A) ===")
    print(comparer.afficher(comparer.comparer(notes_ref, notes, scenarios=e.scenario)))
    pair = np.arange(len(e)) % 2 == 0
    for nom, m in (("paire", pair), ("impaire", ~pair)):
        sa = comparer.Notes(notes_ref.ndcg[m], notes_ref.recall[m]).score()["score"]
        sb = comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"]
        print(f"  moitié {nom} : {sa:.4f} -> {sb:.4f} ({sb - sa:+.4f})")
    print("\npar scénario (score) : référence -> mélange")
    pa, pb = notes_ref.par_scenario(e.scenario), notes.par_scenario(e.scenario)
    for nom in pa:
        print(f"  {nom:<16} {pa[nom]['score']:.4f} -> {pb[nom]['score']:.4f}")
    d = suivi.dossier()
    np.save(d / f"pred_V_{sortie}_croise.npy", pred)
    np.save(d / f"pred_V_{REFERENCE}.npy", pred_ref)
    suivi.ecrire_json(
        d / f"{sortie}_poids.json", {"sources": sources, "a": a, "b": b, "poids": poids_finaux}
    )
    final = classer(parts_final)
    candidats.ecrire(
        sortie,
        "V",
        final["playlist_idx"],
        final["track_idx"],
        final["score"],
        visibles=e.visibles,
        parametres={"sources": sources, "poids": poids_finaux},
    )
    suivi.resultat(
        "melange_par_scenario",
        {"sources": sources, "poids": poids_finaux, "mode": "croisé pair/impair"},
        "V",
        notes,
        e.scenario,
        chrono,
        note="poids réglés sur une moitié de V, notés sur l'autre",
    )


if __name__ == "__main__":
    with suivi.reserver("mélange par scénario sur V", memoire_go=1.2):
        arguments = sys.argv[1:]
        nom_sortie = "melange"
        if "--nom" in arguments:
            nom_sortie = arguments.pop(arguments.index("--nom") + 1)
            arguments.remove("--nom")
        main(arguments or ["voisins", "jumeaux", "titre"], nom_sortie)
