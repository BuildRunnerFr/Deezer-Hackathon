"""Greffe de colonnes calculées ailleurs (Mac d'Ethan, Mac de Titouan) sur les tables écrites.

Les Mac reçoivent les couples de l'union (`tmp-echanges/pc-<jeu>-union_couples.parquet`, la
liste ENTIÈRE avant tout tirage de négatifs) et rendent un fichier par jeu avec
`playlist_idx`, `track_idx` et leurs colonnes. On les joint par couple, lot par lot, sans
reconstruire. Les variables de liste (un rang dans la playlist) restent justes sur B : elles ont
été calculées sur la liste entière.

    from banc.arbitre import greffe
    g = greffe.Livraison("dot", r"...\\mac_ethan-{decoupe}-dot_deuxtours_b2.parquet",
                         ["dot_deuxtours_b2", "dot_deuxtours_b2_rang"])
    greffe.controler(g, "V", "h12_pair")     # couverture des couples de la table
    greffe.ajouter(g, "V", "h12_pair")       # colonnes `x_<colonne>`

Garde-fous : (1) couverture — part des lignes de la table retrouvées dans le fichier (au
moins 0,99 par lot ; un couple absent reste vide) ; (2) décalage — AUC adverse V contre test
colonne par colonne (`adverse_colonnes`), au-delà de 0,55 la colonne passe en z-score dans la
playlist (`z`).
"""

from dataclasses import dataclass, field

import numpy as np
import polars as pl


@dataclass
class Livraison:
    nom: str
    motif: str  # chemin avec {decoupe}
    colonnes: list[str]
    z: set = field(default_factory=set)  # colonnes à centrer-réduire dans la playlist

    def chemin(self, decoupe: str) -> str:
        return self.motif.format(decoupe=decoupe)


def nom_colonne(colonne: str) -> str:
    return f"x_{colonne}"


def joindre(lot: pl.DataFrame, fichier: pl.LazyFrame, liv: Livraison) -> tuple[dict, float]:
    """Colonnes `x_*` alignées sur les lignes du lot, et la part des lignes retrouvées."""
    pmin, pmax = int(lot["playlist_idx"].min()), int(lot["playlist_idx"].max())
    ext = (
        fichier.filter(pl.col("playlist_idx").is_between(pmin, pmax))
        .select("playlist_idx", "track_idx", *liv.colonnes)
        .collect()
        .with_columns(pl.lit(True).alias("_vu"))
    )
    for c in liv.z:
        x = pl.col(c).cast(pl.Float64)
        ext = ext.with_columns(
            ((x - x.mean().over("playlist_idx")) / x.std().over("playlist_idx")).alias(c)
        )
    j = (
        lot.select("playlist_idx", "track_idx")
        .with_row_index("_o")
        .join(ext, on=["playlist_idx", "track_idx"], how="left")
        .sort("_o")
    )
    if len(j) != len(lot):
        raise ValueError(f"{liv.nom} : couples en double dans le fichier livré.")
    sortie = {
        nom_colonne(c): j[c].cast(pl.Float32).fill_null(np.nan).fill_nan(np.nan).to_numpy()
        for c in liv.colonnes
    }
    return sortie, float(j["_vu"].is_not_null().mean())


def controler(liv: Livraison, decoupe: str, nom: str, un_lot_sur: int = 10) -> float:
    """Part des lignes de la table retrouvées dans le fichier (sur un lot sur `un_lot_sur`)."""
    from banc.arbitre import table

    fichier = pl.scan_parquet(liv.chemin(decoupe))
    parts = []
    for chemin in table.lots(decoupe, nom)[::un_lot_sur]:
        lot = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx"])
        parts.append(joindre(lot, fichier, liv)[1])
    return float(np.mean(parts))


def ajouter(liv: Livraison, decoupe: str, nom: str, dire=print) -> list[str]:
    from banc.arbitre import table

    fichier = pl.scan_parquet(liv.chemin(decoupe))
    couverture = []

    def calcul(lot):
        colonnes, part = joindre(lot, fichier, liv)
        couverture.append(part)
        return colonnes

    noms = table.completer_lot(decoupe, nom, calcul, dire)
    if min(couverture) < 0.99:
        raise ValueError(
            f"{liv.nom} sur {decoupe}/{nom} : couverture {min(couverture):.4f} "
            "(attendu au moins 0,99)"
        )
    return noms


def adverse_colonnes(liv: Livraison, lots_v, lots_test, n: int = 100000) -> dict:
    """AUC adverse V contre test de chaque colonne prise seule (0,5 = indiscernable)."""

    def lire(lots):  # noqa: E306
        cols = [nom_colonne(c) for c in liv.colonnes]
        t = pl.concat([pl.read_parquet(c, columns=cols) for c in lots[::3]])
        return t.sample(min(n, len(t)), seed=0)

    a, b = lire(lots_v), lire(lots_test)
    resultat = {}
    for c in a.columns:
        x = np.concatenate([a[c].to_numpy(), b[c].to_numpy()]).astype(np.float64)
        y = np.concatenate([np.zeros(len(a)), np.ones(len(b))])
        m = np.isfinite(x)
        r = pl.Series(x[m]).rank("average").to_numpy()
        npos, nneg = y[m].sum(), (1 - y[m]).sum()
        auc = (r[y[m] == 1].sum() - npos * (npos + 1) / 2) / (npos * nneg)
        resultat[c] = float(max(auc, 1 - auc))
    return resultat


LIVRAISONS = {
    "dot": Livraison(
        "dot",
        r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_ethan-{decoupe}-dot_deuxtours_b2.parquet",
        ["dot_deuxtours_b2", "dot_deuxtours_b2_rang"],
    ),
    "als": Livraison(
        "als",
        r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_titouan-{decoupe}-als_dense.parquet",
        ["als_dot", "als_cos", "als_rang_liste", "als_max_vis", "als_fin_vis"],
    ),
    "ease": Livraison(
        "ease",
        r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_titouan-{decoupe}-ease.parquet",
        ["ease_score", "ease_rang"],
    ),
    "i2v": Livraison(
        "i2v",
        r"C:\Users\Adem\deezer-cache\tmp-echanges\mac_titouan-{decoupe}-i2v.parquet",
        ["i2v_cos_dernier", "i2v_cos_3derniers", "i2v_cos_max", "i2v_cos_moy"],
    ),
}


def livraison(nom: str) -> Livraison:
    """Livraison connue (`LIVRAISONS`), ou fichier d'un agent du PC : `labo:<nom>` pour
    `tmp-echanges/pc-labo-<jeu>-<nom>.parquet`, `ext:<nom>` pour `pc-ext-<jeu>-<nom>.parquet`.
    Les colonnes sont toutes celles du fichier de V hors des clés."""
    if nom in LIVRAISONS:
        return LIVRAISONS[nom]
    genre, _, court = nom.partition(":")
    if genre not in ("labo", "ext") or not court:
        raise ValueError(f"Livraison inconnue : {nom!r}")
    motif = rf"C:\Users\Adem\deezer-cache\tmp-echanges\pc-{genre}-{{decoupe}}-{court}.parquet"
    colonnes = [
        c
        for c in pl.read_parquet_schema(motif.format(decoupe="V"))
        if c not in ("playlist_idx", "track_idx")
    ]
    return Livraison(nom, motif, colonnes)
