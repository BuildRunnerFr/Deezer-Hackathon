"""Table de B identique à `h12_pas1_n10` (mêmes sources, familles et greffes que h12ct), mais
avec un AUTRE tirage des 10 % de négatifs (graine décalée de `--graine`).

    uv run python -X utf8 scripts/arbitre_tirage.py --graine 7

Écrit `B/h12_pas1_n10_g<k>` et vérifie que chaque lot a toutes les colonnes du modèle h12ct.
Sert à moyenner des modèles appris sur des tirages de négatifs différents (rapport ML1).
"""

import argparse
import json
import sys
import time
from pathlib import Path
from types import SimpleNamespace

import polars as pl

from banc.arbitre import suivi, table

sys.path.insert(0, str(Path(__file__).resolve().parent))
from arbitre_chaine import preparer  # noqa: E402

SOURCES = (
    "voisins jumeaux titre cooc suites artiste album vecteurs_propages deuxtours_b2 "
    "artiste_vote titre_passe2 voisins_oeuvre hf_copie hf_cooc"
).split()
MAC = ["labo:seq4", "als", "ease", "labo:ctr_c2", "labo:knn_emb"]


def main() -> None:
    p = argparse.ArgumentParser()
    p.add_argument("--graine", type=int, required=True)
    g = p.parse_args().graine
    nom = f"h12_pas1_n10_g{g}"
    a = SimpleNamespace(
        sources=SOURCES,
        plafonds=[],
        paires=True,
        signaux=True,
        contexte=True,
        deux_passes=True,
        vote=False,
        titres=True,
        pile=True,
        oeuvres=False,
        i12=False,
        mac=MAC,
        refaire=False,
        part_negatifs=0.1,
        graine_negatifs=20261128 + 1000 * g,
    )
    debut = time.perf_counter()
    preparer("B", nom, a)
    print(f"table B/{nom} prête en {time.perf_counter() - debut:.0f} s", flush=True)
    # Colonnes du modèle h12ct (les `i_` et `x_dot_*` de l'ancienne table ne servent pas).
    infos = suivi.dossier() / "modeles" / "arbitre-h12ct.json"
    voulues = set(json.loads(infos.read_text(encoding="utf-8"))["colonnes"])
    manque = set()
    for chemin in table.lots("B", nom):
        manque |= voulues - set(pl.read_parquet_schema(chemin))
    if manque:
        raise SystemExit(f"colonnes de h12ct manquantes : {sorted(manque)}")
    print(f"{len(table.lots('B', nom))} lots, toutes les colonnes de h12ct présentes")


if __name__ == "__main__":
    main()
