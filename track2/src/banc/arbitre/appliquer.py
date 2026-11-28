"""Point d'entrée stable du reclasseur : des candidats en entrée, un classement en sortie.

Pour une chaîne extérieure (cascade 3 000 → 500 → 50 du Mac d'Ethan) qui veut reclasser ses
propres candidats sans passer par les tables sur disque :

    from banc.arbitre import appliquer
    classement = appliquer.scorer("V", {"voisins": t1, "cooc": t2, ...}, "arbitre-d12")

- `tables` : `{source: table polars au format commun}` (`banc.candidats`), avec AU MOINS les
  sources que le modèle a vues à l'apprentissage (liste dans `modeles/<nom>.json`) ; une source
  en plus est ignorée, une source manquante est traitée comme « jamais proposé ».
- Renvoie une table au format commun (`playlist_idx`, `track_idx`, `score`, `rang`), triée,
  sans limite de longueur : `candidats.predictions(classement, n)` en tire les 50.
- Même chemin que l'apprentissage : candidats « jamais vus » retirés, mêmes variables (familles
  sources, playlist, morceau, artiste, vecteurs, paires, signaux, œuvres, titres selon le
  modèle), mêmes types. Mémoire bornée par `taille_lot` playlists à la fois.
"""

import json

import numpy as np
import polars as pl

from banc import candidats
from banc.arbitre import (
    contexte,
    deux_passes,
    pile,
    reclasseur,
    signaux_table,
    suivi,
    table,
    variables,
)


def scorer(decoupe: str, tables: dict, modele: str, playlists=None, taille_lot: int = 500):
    dossier = suivi.dossier() / "modeles"
    infos = json.loads((dossier / f"{modele}.json").read_text(encoding="utf-8"))
    booster, colonnes = reclasseur.charger_modele(modele, dossier)
    sources = infos["sources"]  # écrit par scripts/arbitre_chaine.py
    vides = {
        s: pl.DataFrame(schema=candidats.SCHEMA) for s in sources if s not in tables
    }  # source absente : jamais proposée
    tables = {s: tables[s] for s in sources if s in tables} | vides
    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    tables = table.retirer_jamais_vus(tables, ctx.freq)
    familles = {variables.famille_de(c) for c in colonnes}
    calc_paires = table.calculateur_paires(decoupe) if "paires" in familles else None
    calc_signaux = signaux_table.calculateur(decoupe) if "signaux" in familles else None
    calc_deux = deux_passes.calculateur(decoupe) if "deux_passes" in familles else None
    calc_pile = pile.calculateur(decoupe) if "pile" in familles else None
    playlists = np.arange(len(e)) if playlists is None else np.sort(np.asarray(playlists))
    parts = []
    for depart in range(0, len(playlists), taille_lot):
        lot = table.construire_lot(tables, e, sit, ctx, playlists[depart : depart + taille_lot])
        if not len(lot):
            continue
        p, t = lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy()
        for calcul in (calc_paires, calc_signaux):
            if calcul is not None:
                lot = lot.with_columns([pl.Series(n, v) for n, v in calcul(p, t).items()])
        if "deux_passes" in familles:  # après les sources : lit `rrf`
            lot = lot.with_columns([pl.Series(n, v) for n, v in calc_deux(lot).items()])
        if "titres" in familles or "oeuvres" in familles:
            raise ValueError("Familles titres / oeuvres : passer par les tables (chaîne).")
        if "pile" in familles:  # après les paires : lit `co_3_*`, `part_album`
            lot = lot.with_columns([pl.Series(n, v) for n, v in calc_pile(lot).items()])
        if "contexte" in familles:  # après les paires : elle lit `co_moy`, `co_cond_moy`
            lot = lot.with_columns(
                [pl.Series(n, v) for n, v in contexte.calculer(lot, ctx.artiste, ctx.album).items()]
            )
        manquantes = [c for c in colonnes if c not in lot.columns]
        if manquantes:
            raise ValueError(f"Variables du modèle impossibles à calculer ici : {manquantes}")
        x = lot.select([pl.col(c).cast(pl.Float32) for c in colonnes]).to_numpy()
        score = booster.predict(x, num_threads=reclasseur.FILS).astype(np.float32)
        parts.append(
            lot.select("playlist_idx", "track_idx").with_columns(pl.Series("score", score))
        )
    if not parts:
        return pl.DataFrame(schema=candidats.SCHEMA)
    t = pl.concat(parts)
    return candidats.normaliser(t["playlist_idx"], t["track_idx"], t["score"], n_max=None)
