"""Mélange de reclasseurs déjà appris, avec des poids réglés par scénario (léger, < 1,5 Go).

    uv run --no-sync python -X utf8 scripts/melange_scenarios.py arbitre-h12 arbitre-f12 arbitre-g12b b240p

Image : chaque reclasseur donne une note à chaque candidat ; on centre-réduit ces notes dans
chaque playlist, puis on les additionne avec des poids. Les poids sont cherchés sur les
playlists PAIRES de V seulement (montée par coordonnées sur une petite grille), puis jugés
sur les IMPAIRES, qu'ils n'ont jamais vues. Deux versions sont comparées sur les impaires :
mêmes poids pour tous les scénarios, ou poids propres à chaque scénario. V2 n'est pas lu.

Seuls des reclasseurs appris SANS V peuvent entrer (sinon leur note sur V est truquée).
"""

import json
import sys
import time

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import reclasseur, suivi

sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
from arbitre_moyenne import centrer, lire_classement  # noqa: E402

GRILLE = (0.0, 0.25, 0.5, 1.0, 1.5, 2.0)
PASSES = 2


def table_z(cl: dict) -> pl.DataFrame:
    noms = list(cl)
    u = None
    for nom, t in cl.items():
        z = centrer(t, nom)
        u = (
            z
            if u is None
            else u.join(z, on=["playlist_idx", "track_idx"], how="full", coalesce=True)
        )
    return u.with_columns([pl.col(n).fill_null(pl.col(n).min().over("playlist_idx")) for n in noms])


def main(modeles: list[str]) -> None:
    t0 = time.time()
    d = suivi.dossier()
    e = candidats.entree("V")
    ref = candidats.lire("voisins", "V")
    repli = candidats.vue("V").populaires()
    u = table_z({m: lire_classement(d, "V", m) for m in modeles})
    p_idx = u["playlist_idx"].to_numpy()
    t_idx = u["track_idx"].to_numpy()
    Z = np.column_stack([u[m].to_numpy().astype(np.float32) for m in modeles])
    del u
    scen_pl = e.scenario
    scenarios = list(dict.fromkeys(scen_pl.tolist()))
    code = {s: i for i, s in enumerate(scenarios)}
    code_pl = np.array([code[s] for s in scen_pl])
    code_ligne = code_pl[p_idx]
    pair = np.arange(len(e)) % 2 == 0
    print(f"table : {len(p_idx)} couples, {len(modeles)} modèles, {time.time() - t0:.0f} s")

    def noter(W: np.ndarray):
        """W : (scénarios, modèles). Renvoie les notes par playlist."""
        s = np.einsum("ij,ij->i", Z, W[code_ligne])
        t = candidats.normaliser(p_idx, t_idx, s, n_max=None)
        pred = reclasseur.propositions(t, e, secours=[ref], repli=repli)
        return comparer.noter(pred, e.masques_indptr, e.masques_indices)

    def score(notes, masque):
        return comparer.Notes(notes.ndcg[masque], notes.recall[masque]).score()["score"]

    def chercher(par_scenario: bool) -> np.ndarray:
        W = np.zeros((len(scenarios), len(modeles)), dtype=np.float32)
        W[:, 0] = 1.0
        groupes = [(code_pl == k) & pair for k in range(len(scenarios))] if par_scenario else [pair]
        meilleur = [score(noter(W), g) for g in groupes]
        for _ in range(PASSES):
            for j in range(len(modeles)):
                for v in GRILLE:
                    if j == 0 and v == 0.0:
                        continue
                    W2 = W.copy()
                    W2[:, j] = v
                    notes = noter(W2)
                    for k, g in enumerate(groupes):
                        s = score(notes, g)
                        if s > meilleur[k] + 1e-6:
                            meilleur[k] = s
                            if par_scenario:
                                W[k, j] = v
                            else:
                                W[:, j] = v
        return W

    base = noter(np.eye(1, len(modeles), dtype=np.float32).repeat(len(scenarios), 0))
    resultats = {}
    for nom, par_s in (("commun", False), ("par_scenario", True)):
        W = chercher(par_s)
        notes = noter(W)
        c = comparer.comparer(base, notes, scenarios=e.scenario)
        imp_b, imp_n = score(base, ~pair), score(notes, ~pair)
        resultats[nom] = {
            "poids": {
                s: dict(zip(modeles, map(float, W[k]), strict=True))
                for k, s in enumerate(scenarios)
            },
            "V": notes.score()["score"],
            "V_impair": imp_n,
            "gain_impair": imp_n - imp_b,
        }
        print(
            f"{nom:13s} V {notes.score()['score']:.4f} | impaires {imp_n:.4f} (base {imp_b:.4f}, "
            f"{imp_n - imp_b:+.4f}) | écart V entier {c['ecart']['score'][0]:+.4f}"
        )
        for k, s in enumerate(scenarios):
            m = (code_pl == k) & ~pair
            print(
                f"   {s:16s} impaires {score(notes, m):.4f} (base {score(base, m):.4f})  poids "
                + " ".join(f"{x:.2f}" for x in W[k])
            )
    sortie = d / "melange_scenarios.json"
    sortie.write_text(
        json.dumps({"modeles": modeles, **resultats}, indent=1, ensure_ascii=False),
        encoding="utf-8",
    )
    print(f"écrit : {sortie} ({time.time() - t0:.0f} s)")


if __name__ == "__main__":
    main(sys.argv[1:])
