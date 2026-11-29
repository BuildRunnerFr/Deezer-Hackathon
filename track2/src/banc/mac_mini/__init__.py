"""Lot « mac-mini » (ticket 29) : reclasseurs appris sur les plis B2, sur le Mac mini d'Ethan.

Les tables de V, V2 et test viennent du Mac d'Ethan (lots Parquet de `banc.arbitre.table`).
Celles des plis sont reconstruites ici avec un autre tirage des négatifs (`ecrire_table_tiree`).
"""

import numpy as np
import polars as pl


def moities(notes, choix: np.ndarray) -> dict:
    """Score officiel sur les playlists `choix` (masque booléen) : entier, numéros pairs,
    numéros impairs. `notes` : `banc.comparer.Notes` de toute la découpe."""
    from banc.comparer import Notes

    numeros = np.arange(len(choix))
    resultat = {}
    for nom, masque in (
        ("entier", choix),
        ("pair", choix & (numeros % 2 == 0)),
        ("impair", choix & (numeros % 2 == 1)),
    ):
        resultat[nom] = Notes(notes.ndcg[masque], notes.recall[masque]).score()
    return resultat


def tirer(etiquettes: np.ndarray, part_negatifs: float, graine: int, numero: int) -> np.ndarray:
    """Masque des lignes gardées d'un lot : tous les positifs (étiquette 1) et une part
    `part_negatifs` des négatifs, tirée au hasard. Le tirage ne dépend que de `graine` et du
    numéro du lot : deux graines donnent deux tirages indépendants des mêmes négatifs."""
    hasard = np.random.default_rng([graine, numero]).random(len(etiquettes))
    return (np.asarray(etiquettes) == 1) | (hasard < part_negatifs)


def ecrire_table_tiree(
    decoupe: str,
    sources: list[str],
    nom: str,
    part_negatifs: float,
    graine: int,
    avant_tirage=(),
    taille_lot: int = 500,
    dire=print,
) -> dict:
    """La table d'un pli, comme `banc.arbitre.table.ecrire` (mêmes sources, mêmes variables,
    mêmes lots de 500 playlists), mais avec SA graine de tirage des négatifs (`tirer`).
    `table.ecrire` fixe la sienne (20261128 + numéro du lot) : d'où cette copie de sa boucle.
    Écrit `RACINE/arbitre/table/<decoupe>/<nom>/lot-XXXX.parquet` et `resume.json`."""
    import time

    from banc import candidats
    from banc.arbitre import suivi, table, union, variables
    from banc.mac_ethan import pic_memoire_mo

    e = candidats.entree(decoupe)
    if e.masques_indptr is None:
        raise ValueError(f"{decoupe} n'a pas de vérité : rien à tirer.")
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    tables = table.retirer_jamais_vus(union.lire_sources(sources, decoupe), ctx.freq)
    playlists = np.arange(len(e))
    sortie = table.dossier_table(decoupe, nom)
    sortie.mkdir(parents=True, exist_ok=True)
    for ancien in sortie.glob("lot-*.parquet"):
        ancien.unlink()
    lignes = positifs = 0
    debut = time.perf_counter()
    colonnes: list[str] = []
    for numero, depart in enumerate(range(0, len(playlists), taille_lot)):
        lot = table.construire_lot(tables, e, sit, ctx, playlists[depart : depart + taille_lot])
        for calcul in avant_tirage:  # sur la liste ENTIÈRE, avant le tirage
            lot = lot.with_columns([pl.Series(n, v) for n, v in calcul(lot).items()])
        garde = tirer(lot["etiquette"].to_numpy(), part_negatifs, graine, numero)
        lot = lot.filter(pl.Series(garde))
        lot.write_parquet(sortie / f"lot-{numero:04d}.parquet", compression="zstd")
        lignes += len(lot)
        positifs += int(lot["etiquette"].sum())
        colonnes = lot.columns
        if numero % 10 == 0:
            dire(
                f"  {decoupe}/{nom} lot {numero} : {lignes} lignes, "
                f"{time.perf_counter() - debut:.0f} s, pic {pic_memoire_mo():.0f} Mo"
            )
    resume = {
        "decoupe": decoupe,
        "nom": nom,
        "sources": list(tables),
        "playlists": int(len(playlists)),
        "lignes": lignes,
        "positifs": positifs,
        "part_negatifs": part_negatifs,
        "graine": graine,
        "colonnes": colonnes,
        "duree_s": round(time.perf_counter() - debut, 1),
        "memoire_max_mo": round(pic_memoire_mo()),
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    suivi.ecrire_json(sortie / "resume.json", resume)
    return resume


def ecrire_table_parite(lots, sortie, parite: int = 0) -> dict:
    """Recopie les `lots` dans `sortie` en ne gardant que les playlists de numéro pair
    (`parite` 0) ou impair (1), dans le même ordre. Sert de témoin à l'arrêt anticipé : on
    choisit le nombre d'arbres sur V pair, V impair et V2 restent des notes honnêtes."""
    sortie.mkdir(parents=True, exist_ok=True)
    for ancien in sortie.glob("lot-*.parquet"):
        ancien.unlink()
    lignes = playlists = 0
    for chemin in lots:
        lot = pl.read_parquet(chemin).filter(pl.col("playlist_idx") % 2 == parite)
        lot.write_parquet(sortie / chemin.name, compression="zstd")
        lignes += len(lot)
        playlists += lot["playlist_idx"].n_unique()
    return {"lignes": lignes, "playlists": playlists}


def surveiller_memoire(plafond_go: float, dire=print, periode_s: float = 5.0) -> None:
    """Lance un fil qui arrête le processus (code 3) si sa mémoire résidente dépasse
    `plafond_go` : la règle du ticket est 80 % de la machine, jamais plus."""
    import os
    import threading
    import time

    import psutil

    moi = psutil.Process()

    def boucle():
        while True:
            go = moi.memory_info().rss / 2**30
            if go > plafond_go:
                dire(f"ARRÊT : mémoire {go:.1f} Go au-dessus du plafond de {plafond_go:.1f} Go.")
                os._exit(3)
            time.sleep(periode_s)

    threading.Thread(target=boucle, daemon=True).start()
