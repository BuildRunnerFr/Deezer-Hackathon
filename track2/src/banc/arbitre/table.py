"""Table d'apprentissage du reclasseur, écrite en Parquet par lots de playlists.

Une ligne par couple (playlist, candidat) : `playlist_idx`, `track_idx`, `etiquette` (1 si le
morceau est caché ; absente pour le test), puis les variables de `banc.arbitre.variables`.
Rien n'est jamais chargé en entier : un lot = quelques centaines de playlists.

    table.ecrire("B", ["voisins", "titre"], playlists=np.arange(15000), nom="b15k")
    for lot in table.lots("B", "b15k"): ...          # chemins des fichiers, dans l'ordre
"""

import time
from pathlib import Path

import numpy as np
import polars as pl

from banc import candidats
from banc.arbitre import suivi, union, variables

CLES = ("playlist_idx", "track_idx", "etiquette")


def dossier_table(decoupe: str, nom: str) -> Path:
    return suivi.dossier() / "table" / decoupe / nom


def lots(decoupe: str, nom: str) -> list[Path]:
    return sorted(dossier_table(decoupe, nom).glob("lot-*.parquet"))


def garder_tete(u: pl.DataFrame, n_garde: int | None) -> pl.DataFrame:
    """Ne garde que les `n_garde` meilleurs candidats de chaque playlist au sens des rangs
    réciproques (somme de 1 / (60 + rang) sur les sources). `None` : tout garder."""
    if n_garde is None:
        return u
    rrf = pl.sum_horizontal(
        [
            (1.0 / (60.0 + pl.col(f"r_{x}").cast(pl.Float64))).fill_null(0.0)
            for x in union.sources_de(u)
        ]
    )
    u = u.with_columns(rrf.alias("_rrf"))
    u = u.with_columns(
        pl.col("_rrf").rank("ordinal", descending=True).over("playlist_idx").alias("_place")
    )
    return u.filter(pl.col("_place") <= n_garde).drop("_rrf", "_place")


def construire_lot(tables: dict, e, sit, ctx, playlists, n_garde=None, familles=None):
    """Table polars d'un lot de playlists : clés, étiquette (si la vérité existe), variables."""
    u = garder_tete(union.unir(tables, playlists), n_garde)
    if e.masques_indptr is not None:
        u = union.etiqueter(u, e)
    v = variables.calculer(u, sit, ctx, familles or variables.FAMILLES)
    cles = [c for c in CLES if c in u.columns]
    return u.select(cles).with_columns([pl.Series(nom, valeurs) for nom, valeurs in v.items()])


def ecrire(
    decoupe: str,
    sources: list[str],
    playlists=None,
    nom: str = "tout",
    taille_lot: int = 500,
    n_garde: int | None = None,
    familles=None,
    dire=print,
    plafonds: dict | None = None,
) -> dict:
    """Écrit la table par lots dans `RACINE/arbitre/table/<decoupe>/<nom>/lot-XXXX.parquet`.

    `playlists` : numéros de playlists de la découpe (toutes par défaut). Renvoie un résumé
    (lignes, positifs, durée, pic de mémoire), aussi écrit dans `resume.json`.
    """
    from banc import journal

    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    tables = union.lire_sources(sources, decoupe, plafonds=plafonds)
    playlists = np.arange(len(e)) if playlists is None else np.sort(np.asarray(playlists))
    sortie = dossier_table(decoupe, nom)
    sortie.mkdir(parents=True, exist_ok=True)
    for ancien in sortie.glob("lot-*.parquet"):
        ancien.unlink()
    lignes = positifs = 0
    debut = time.perf_counter()
    colonnes = []
    for numero, depart in enumerate(range(0, len(playlists), taille_lot)):
        lot = construire_lot(
            tables, e, sit, ctx, playlists[depart : depart + taille_lot], n_garde, familles
        )
        lot.write_parquet(sortie / f"lot-{numero:04d}.parquet", compression="zstd")
        lignes += len(lot)
        if "etiquette" in lot.columns:
            positifs += int(lot["etiquette"].sum())
        colonnes = lot.columns
        if numero % 5 == 0:
            dire(
                f"  {decoupe}/{nom} lot {numero} : {lignes} lignes, "
                f"{time.perf_counter() - debut:.0f} s, pic {journal.memoire_max_mo():.0f} Mo"
            )
    resume = {
        "decoupe": decoupe,
        "nom": nom,
        "sources": list(tables),
        "playlists": int(len(playlists)),
        "lignes": lignes,
        "positifs": positifs,
        "n_garde": n_garde,
        "plafonds": plafonds or {},
        "colonnes": colonnes,
        "duree_s": round(time.perf_counter() - debut, 1),
        "memoire_max_mo": round(journal.memoire_max_mo()),
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
    }
    suivi.ecrire_json(sortie / "resume.json", resume)
    return resume


def noms_variables(decoupe: str, nom: str) -> list[str]:
    """Colonnes de variables de la table (tout sauf les clés et l'étiquette)."""
    premier = lots(decoupe, nom)[0]
    return [c for c in pl.read_parquet_schema(premier) if c not in CLES]


def completer(decoupe: str, nom: str, calcul, dire=print) -> list[str]:
    """Ajoute des variables à une table déjà écrite, lot par lot, sans la reconstruire.

    `calcul(playlist_idx, track_idx)` rend `{nom: tableau}` pour les lignes d'un lot (triées
    par playlist). Une variable de même nom est remplacée. Renvoie les noms ajoutés."""
    ajoutes: list[str] = []
    debut = time.perf_counter()
    for numero, chemin in enumerate(lots(decoupe, nom)):
        lot = pl.read_parquet(chemin)
        nouvelles = calcul(lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy())
        ajoutes = list(nouvelles)
        lot = lot.drop([c for c in ajoutes if c in lot.columns]).with_columns(
            [pl.Series(n, v) for n, v in nouvelles.items()]
        )
        provisoire = chemin.with_suffix(".tmp")
        lot.write_parquet(provisoire, compression="zstd")
        provisoire.replace(chemin)
        if numero % 5 == 0:
            dire(f"  {decoupe}/{nom} lot {numero} complété, {time.perf_counter() - debut:.0f} s")
    return ajoutes


def ajouter_paires(decoupe: str, nom: str, n_fils: int = 8, dire=print) -> list[str]:
    """Ajoute la famille `paires` (candidat face à chaque morceau visible) à une table."""
    from banc.arbitre import paires

    e = candidats.entree(decoupe)
    vue = candidats.vue(decoupe)
    genre = "test" if decoupe in ("test", "controles") else "validation"
    inverse = paires.index_inverse(
        vue.indptr, vue.indices, vue.n_morceaux, suivi.dossier() / f"inverse_{genre}"
    )

    def calcul(p, t):
        return paires.calculer(
            p, t, e.visibles_indptr, e.visibles_indices, vue.indptr, vue.indices, inverse, n_fils
        )

    return completer(decoupe, nom, calcul, dire)
