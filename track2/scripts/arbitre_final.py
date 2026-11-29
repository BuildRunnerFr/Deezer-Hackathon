"""Modèle du dépôt final : appris sur B + V (V ne sert plus à noter), contrôlé une fois sur V2.

    uv run python -X utf8 scripts/arbitre_final.py --modele arbitre-g12b --train B:g12_pas1_n10 \
        --plus-v V:g12_pair V:g12_impair --part-negatifs-v 0.1 --nom arbitre-final \
        --v2 V2:g12 --test test:g12 [--moyenne-avec arbitre-f12]

Mêmes variables et mêmes réglages que `--modele` (lus dans `modeles/<modele>.json`), nombre
d'arbres FIXÉ d'avance (`--tours`, 300) : plus aucun jeu ne sert à l'arrêt anticipé. Les tables
de V (complètes) sont recopiées avec la même part de négatifs que B, tous les positifs gardés ;
les variables de liste (familles contexte, deux passes) y sont déjà calculées sur la liste
entière, comme pour B. Écrit le modèle, les classements de V2 et du test, la note V2 (une
seule fois), et le fichier de dépôt validé (avec, si demandé, la moyenne des scores d'un autre
modèle). Rien n'est envoyé.
"""

import argparse
import json
import shutil
import sys
from pathlib import Path

import numpy as np
import polars as pl

from banc import candidats, comparer
from banc.arbitre import depot, reclasseur, suivi, table


def copie_sous_echantillonnee(chemins, dossier, part: float, graine: int = 20261129) -> list:
    dossier.mkdir(parents=True, exist_ok=True)
    sorties = []
    for i, chemin in enumerate(chemins):
        lot = pl.read_parquet(chemin)
        tirage = np.random.default_rng(graine + i).random(len(lot)) < part
        lot = lot.filter(pl.Series((lot["etiquette"].to_numpy() == 1) | tirage))
        sortie = dossier / f"lot-{i:04d}.parquet"
        lot.write_parquet(sortie, compression="zstd")
        sorties.append(sortie)
    return sorties


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--modele", required=True)
    p.add_argument("--train", nargs="+", required=True)
    p.add_argument("--plus-v", nargs="*", default=[])
    p.add_argument("--part-negatifs-v", type=float, default=0.1)
    p.add_argument("--nom", required=True)
    p.add_argument("--v2", required=True)
    p.add_argument("--test", required=True)
    p.add_argument("--tours", type=int, default=300)
    p.add_argument("--troncature", type=int, default=300)
    p.add_argument("--feuilles", type=int, default=0, help="0 : réglage de base (127)")
    p.add_argument("--min-feuille", type=int, default=100)
    p.add_argument("--taux", type=float, default=0.0, help="0 : réglage de base (0,08)")
    p.add_argument("--moyenne-avec", default=None)
    p.add_argument("--memoire", type=float, default=3.0)
    p.add_argument("--graine", type=int, default=0, help="k : tirage de V et LightGBM décalés de k")
    p.add_argument("--comparer", nargs="*", default=["arbitre-g12"], help="modèles notés sur V2")
    a = p.parse_args()
    d = suivi.dossier()
    infos = json.loads((d / "modeles" / f"{a.modele}.json").read_text(encoding="utf-8"))
    colonnes = infos["colonnes"]
    params = dict(reclasseur.PARAMETRES) | {"lambdarank_truncation_level": a.troncature}
    if a.feuilles:  # réglages de capacité choisis sur V (scripts/arbitre_capacite.py)
        params |= {"num_leaves": a.feuilles, "min_data_in_leaf": a.min_feuille}
    if a.taux:
        params["learning_rate"] = a.taux
    params["seed"] = reclasseur.PARAMETRES["seed"] + a.graine
    tmp = d / "table" / f"_final_v{a.graine or ''}"
    suivi.attendu(
        f"reclasseur_{a.nom}",
        "V2 : +0,0003 à +0,0010 contre le même modèle appris sans V (V ajouté = 14 000 playlists"
        " de plus) ; aucun contrôle possible sur V",
        decoupe="V2",
    )
    with suivi.reserver(f"modèle final {a.nom}", a.memoire):
        lots = [c for cible in a.train for c in table.lots(*cible.split(":"))]
        lots_v = [c for cible in a.plus_v for c in table.lots(*cible.split(":"))]
        lots += copie_sous_echantillonnee(lots_v, tmp, a.part_negatifs_v, 20261129 + a.graine)
        print(f"apprentissage sur {len(lots)} lots ({len(lots_v)} de V)", flush=True)
        final = reclasseur.entrainer(
            lots, colonnes, params, a.tours, dire=lambda m: print(m, flush=True), poids=True
        )
        shutil.rmtree(tmp, ignore_errors=True)
        final.save_model(str(d / "modeles" / f"{a.nom}.txt"))
        suivi.ecrire_json(
            d / "modeles" / f"{a.nom}.json",
            infos | {"train": a.train + a.plus_v, "part_negatifs_v": a.part_negatifs_v},
        )
        sortie = {}
        for cible in (a.v2, a.test):
            decoupe, nom_table = cible.split(":")
            c = reclasseur.predire(final, table.lots(decoupe, nom_table), colonnes)
            c.filter(pl.col("rang") <= 200).write_parquet(
                d / f"classement_{decoupe}_{a.nom}.parquet", compression="zstd"
            )
            sortie[decoupe] = c
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from arbitre_moyenne import moyenne  # même dossier de scripts

    for decoupe, c in sortie.items():
        if a.moyenne_avec:
            autre = pl.read_parquet(d / f"classement_{decoupe}_{a.moyenne_avec}.parquet")
            c = moyenne({a.nom: c.filter(pl.col("rang") <= 200), a.moyenne_avec: autre})
        e = candidats.entree(decoupe)
        pred = reclasseur.propositions(
            c,
            e,
            secours=[candidats.lire("voisins", decoupe)],
            repli=candidats.vue(decoupe).populaires(),
        )
        nom = a.nom + (f"+{a.moyenne_avec.removeprefix('arbitre-')}" if a.moyenne_avec else "")
        if decoupe == "V2":
            notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
            print(f"\n##### CONTRÔLE V2 de {nom} (regardé une fois) : {notes.score()}")
            print(
                "  par scénario :",
                {s: round(x["score"], 4) for s, x in notes.par_scenario(e.scenario).items()},
            )
            bases = {m: m for m in a.comparer}
            for libelle, chemin in bases.items():
                if isinstance(chemin, str):
                    cg = pl.read_parquet(d / f"classement_V2_{chemin}.parquet")
                    secours = [candidats.lire("voisins", decoupe)]
                    repli = candidats.vue(decoupe).populaires()
                    pb = reclasseur.propositions(cg, e, secours=secours, repli=repli)
                elif chemin.exists():
                    pb = np.load(chemin)
                else:
                    continue
                nb = comparer.noter(pb, e.masques_indptr, e.masques_indices)
                r = comparer.comparer(nb, notes, scenarios=e.scenario)
                v, bas, haut = r["ecart"]["score"]
                print(
                    f"  contre {libelle} ({r['a']['score']:.4f}) : {v:+.4f} [{bas:+.4f} ; {haut:+.4f}]"
                )
            np.save(d / f"pred_V2_{nom}.npy", pred)
            suivi.resultat(
                f"reclasseur_{nom}", {"train": a.train + a.plus_v}, "V2", notes, e.scenario
            )
        else:
            chemin = depot.ecrire(pred, nom)
            np.save(d / f"pred_test_{nom}.npy", pred)
            print("FICHIER DE DÉPÔT VALIDÉ :", chemin, flush=True)


if __name__ == "__main__":
    main()
