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


def retirer_jamais_vus(tables: dict, freq: np.ndarray) -> dict:
    """Retire de chaque source les candidats que la vue des sources ne contient JAMAIS
    (`freq` nulle), puis renumérote les rangs.

    Pourquoi : en validation, un morceau du catalogue absent de la vue n'existe que parce qu'il
    est caché dans une playlist masquée de B, V ou V2. Les sources qui passent par les
    métadonnées (album, artiste) ou par les vecteurs le proposent quand même, et 41 à 55 % de
    ces candidats sont alors des morceaux cachés : c'est une fuite, absente du vrai test (où
    un morceau jamais vu n'est pas dans le catalogue). Mesuré le 28 nov. à 17:12."""
    propres = {}
    for nom, t in tables.items():
        vu = freq[t["track_idx"].to_numpy()] > 0
        if vu.all():
            propres[nom] = t
            continue
        t = t.filter(pl.Series(vu)).sort(["playlist_idx", "rang"])
        propres[nom] = t.with_columns(
            pl.int_range(1, pl.len() + 1).over("playlist_idx").cast(pl.Int16).alias("rang")
        )
    return propres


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
    part_negatifs: float = 1.0,
    avant_tirage=(),
    graine: int = 20261128,
) -> dict:
    """Écrit la table par lots dans `RACINE/arbitre/table/<decoupe>/<nom>/lot-XXXX.parquet`.

    `playlists` : numéros de playlists de la découpe (toutes par défaut). Renvoie un résumé
    (lignes, positifs, durée, pic de mémoire), aussi écrit dans `resume.json`.
    `avant_tirage` : fonctions `lot -> {nom: tableau}` appliquées, dans l'ordre, au lot ENTIER
    avant le tirage des négatifs (obligatoire pour les variables qui dépendent de toute la
    liste des candidats, comme la famille `contexte`).
    """
    from banc import journal

    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    tables = retirer_jamais_vus(union.lire_sources(sources, decoupe, plafonds=plafonds), ctx.freq)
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
        for calcul in avant_tirage:
            lot = lot.with_columns([pl.Series(n, v) for n, v in calcul(lot).items()])
        if part_negatifs < 1.0 and "etiquette" in lot.columns:
            # Tous les positifs, une part des négatifs, tirée au hasard (graine fixe par lot).
            tirage = np.random.default_rng(graine + numero).random(len(lot)) < part_negatifs
            lot = lot.filter(pl.Series((lot["etiquette"].to_numpy() == 1) | tirage))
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
        "part_negatifs": part_negatifs,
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
    return completer_lot(
        decoupe,
        nom,
        lambda lot: calcul(lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy()),
        dire,
    )


def completer_lot(decoupe: str, nom: str, calcul, dire=print) -> list[str]:
    """Comme `completer`, mais `calcul(lot)` reçoit le lot entier (table polars)."""
    ajoutes: list[str] = []
    debut = time.perf_counter()
    for numero, chemin in enumerate(lots(decoupe, nom)):
        lot = pl.read_parquet(chemin)
        nouvelles = calcul(lot)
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
    return completer(decoupe, nom, calculateur_paires(decoupe, n_fils), dire)


def calculateur_paires(decoupe: str, n_fils: int = 8):
    """Fonction `(playlist_idx, track_idx) -> {nom: tableau}` de la famille `paires`."""
    from banc.arbitre import paires

    e = candidats.entree(decoupe)
    vue = candidats.vue(decoupe)
    genre = variables.nom_de_vue(decoupe)  # un pli : son propre index
    inverse = paires.index_inverse(
        vue.indptr, vue.indices, vue.n_morceaux, suivi.dossier() / f"inverse_{genre}"
    )

    def calcul(p, t):
        return paires.calculer(
            p, t, e.visibles_indptr, e.visibles_indices, vue.indptr, vue.indices, inverse, n_fils
        )

    return calcul


FORMES_TITRE = ("serree", "eparpillee", "sans_signal", "moyenne", "petite", "inconnue")
MARCHES = ("fr", "en", "br", "es", "de", "inconnu")


def _code(colonne: str, valeurs: tuple) -> pl.Expr:
    """Texte -> petit entier stable (le même pour toutes les découpes) ; inconnu = dernier."""
    return (
        pl.col(colonne)
        .replace_strict(dict(zip(valeurs, range(len(valeurs)), strict=True)), default=len(valeurs))
        .cast(pl.Int8)
    )


def variables_titre(dossier: Path, decoupe: str):
    """Variables de la session Titres pour une découpe, renommées `t_*` : `(par playlist, par
    couple playlist-morceau)`. Les comptes passent au logarithme (leur échelle suit la taille du
    corpus). Lève `FileNotFoundError` si les fichiers n'existent pas encore."""
    par_playlist = pl.read_parquet(dossier / f"variables_titre_{decoupe}.parquet").select(
        "playlist_idx",
        pl.col("etage").cast(pl.Int8).alias("t_etage"),
        pl.col("nb_etiquette").log1p().cast(pl.Float32).alias("t_nb_etiquette"),
        pl.col("nb_famille").log1p().cast(pl.Float32).alias("t_nb_famille"),
        pl.col("part_top50").alias("t_part_top50"),
        pl.col("entropie_relative").alias("t_entropie"),
        _code("forme", FORMES_TITRE).alias("t_forme"),
        _code("marche_famille", MARCHES).alias("t_marche_famille"),
        pl.col("part_marche_famille").alias("t_part_marche_famille"),
        _code("marche_visible", MARCHES).alias("t_marche_visible"),
        pl.col("confiance_marche").alias("t_confiance_marche"),
        pl.col("nb_famille_marche").log1p().cast(pl.Float32).alias("t_nb_famille_marche"),
    )
    par_couple = pl.read_parquet(dossier / f"variables_titre_paires_{decoupe}.parquet").select(
        "playlist_idx",
        "track_idx",
        pl.col("compte_famille").log1p().cast(pl.Float32).alias("t_compte_famille"),
        pl.col("part_famille").alias("t_part_famille"),
        pl.col("compte_famille_marche").log1p().cast(pl.Float32).alias("t_compte_marche"),
        pl.col("part_famille_marche").alias("t_part_marche"),
        pl.col("accord_marche").alias("t_accord_marche"),
    )
    return par_playlist, par_couple


def ajouter_titres(decoupe: str, nom: str, dire=print) -> list[str]:
    """Ajoute la famille `titres` (variables calculées par la session Titres) à une table.
    Un candidat que la source titre ne propose pas garde des variables de couple vides."""
    from banc import cache

    par_playlist, par_couple = variables_titre(cache.dossier_cache(), decoupe)

    def calcul(p, t):
        cles = pl.DataFrame({"playlist_idx": p, "track_idx": t}).with_row_index("_ordre")
        joint = (
            cles.join(par_playlist, on="playlist_idx", how="left")
            .join(par_couple, on=["playlist_idx", "track_idx"], how="left")
            .sort("_ordre")
        )
        if len(joint) != len(cles):
            raise ValueError("Variables de titre en double pour un même couple.")
        return {c: joint[c].to_numpy() for c in joint.columns if c.startswith("t_")}

    return completer(decoupe, nom, calcul, dire)


def ajouter_oeuvres(decoupe: str, nom: str, dire=print) -> list[str]:
    """Ajoute la famille `oeuvres` à une table (il faut `cache/oeuvres.parquet`)."""
    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    if ctx.oeuvre is None:
        raise FileNotFoundError("Table des œuvres absente ou incomplète (cache/oeuvres.parquet).")

    def calcul(p, t):
        u = pl.DataFrame({"playlist_idx": p, "track_idx": t})
        return dict(variables.calculer(u, sit, ctx, familles=("oeuvres",)))

    return completer(decoupe, nom, calcul, dire)
