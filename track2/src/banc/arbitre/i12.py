"""Famille `i12` (variables `i_*`) : greffe sur des tables déjà écrites (`table.completer_lot`).

Toutes les variables sont soit propres à la ligne, soit propres à la playlist : elles ne
dépendent pas des autres candidats de la table, donc elles restent justes après le tirage des
négatifs de B (au contraire d'un rang dans la liste, qui serait écrasé).

Pour x dans `SOURCES` (lues dans le fichier de la source, pas dans la table) :
- `i_ratio50_<x>` = score du candidat ÷ score du 50e candidat de la source (le dernier si la
  liste est plus courte) ; vide si x ne propose pas le candidat ;
- `i_pente_<x>` = 1 − score du 50e ÷ score du 1er (la liste de x est-elle « nette » ?) ;
- `i_q_m_<x>` = quantile, DANS le jeu et par scénario, du meilleur score de la liste de x
  (remplace le `m_<x>` brut, dont l'échelle change entre jeux).
Profondeur : `i_r_v1000`, `i_n_v1000` = rang et score ÷ meilleur de `voisins_1000` (rangs 1 à
1 000), joints sur les couples existants. `i_rrf_pondere` = Σ_x w_x / (10 + rang_x), w_x = score
officiel de la source x seule sur V (constantes fixées d'avance, `POIDS`).
"""

import numpy as np
import polars as pl

from banc import candidats

SOURCES = ("voisins", "deuxtours_b2", "cooc", "suites", "album", "titre")
POIDS = {  # score officiel de chaque source seule sur V (mesures des sessions, 28 nov.)
    "voisins": 0.1702, "cooc": 0.1515, "deuxtours_b2": 0.1306, "artiste_vote": 0.1428,
    "suites": 0.1228, "album": 0.1241, "artiste": 0.0872, "vecteurs_propages": 0.0814,
    "titre": 0.0726, "jumeaux": 0.0623, "titre_passe2": 0.0726, "voisins_oeuvre": 0.10,
    "hf_copie": 0.064, "hf_cooc": 0.062,
}  # fmt: skip


def _par_playlist(decoupe: str, source: str, scenario: np.ndarray) -> pl.DataFrame:
    """Par playlist : score au rang 1, score au rang 50 (ou dernier), quantile du meilleur."""
    t = pl.scan_parquet(candidats.chemin(source, decoupe)).select("playlist_idx", "rang", "score")
    g = (
        t.group_by("playlist_idx")
        .agg(
            pl.col("score").filter(pl.col("rang") == 1).first().alias("s1"),
            pl.col("score").filter(pl.col("rang") <= 50).last().alias("s50"),
        )
        .collect()
        .sort("playlist_idx")
    )
    g = g.with_columns(
        pl.Series("sc", scenario[g["playlist_idx"].to_numpy()]),
        pl.col("s1").cast(pl.Float64).log1p().alias("m"),
    )
    q = (pl.col("m").rank("average").over("sc") - 0.5) / pl.len().over("sc")
    return g.select("playlist_idx", "s1", "s50", q.cast(pl.Float32).alias("q"))


def calculateur(decoupe: str):
    e = candidats.entree(decoupe)
    resumes = {x: _par_playlist(decoupe, x, np.asarray(e.scenario)) for x in SOURCES}
    chemin_v1000 = candidats.chemin("voisins_1000", decoupe)

    def calcul(lot: pl.DataFrame) -> dict:
        cles = lot.select("playlist_idx", "track_idx").with_row_index("_o")
        pmin, pmax = int(lot["playlist_idx"].min()), int(lot["playlist_idx"].max())
        sortie = {}
        for x in SOURCES:
            s = (
                pl.scan_parquet(candidats.chemin(x, decoupe))
                .filter(pl.col("playlist_idx").is_between(pmin, pmax))
                .select("playlist_idx", "track_idx", "score")
                .collect()
            )
            j = (
                cles.join(s, on=["playlist_idx", "track_idx"], how="left")
                .join(resumes[x], on="playlist_idx", how="left")
                .sort("_o")
            )
            sortie[f"i_ratio50_{x}"] = (
                (j["score"] / j["s50"]).cast(pl.Float32).fill_null(np.nan).to_numpy()
            )
            sortie[f"i_pente_{x}"] = (
                (1 - j["s50"] / j["s1"]).cast(pl.Float32).fill_null(np.nan).to_numpy()
            )
            sortie[f"i_q_m_{x}"] = j["q"].fill_null(np.nan).to_numpy()
        v = (
            pl.scan_parquet(chemin_v1000)
            .filter(pl.col("playlist_idx").is_between(pmin, pmax))
            .select(
                "playlist_idx",
                "track_idx",
                pl.col("rang").cast(pl.Float32).alias("r"),
                (pl.col("score") / pl.col("score").max().over("playlist_idx")).alias("n"),
            )
            .collect()
        )
        j = cles.join(v, on=["playlist_idx", "track_idx"], how="left").sort("_o")
        sortie["i_r_v1000"] = j["r"].fill_null(np.nan).to_numpy()
        sortie["i_n_v1000"] = j["n"].cast(pl.Float32).fill_null(np.nan).to_numpy()
        rrf = np.zeros(len(lot), dtype=np.float64)
        for x, w in POIDS.items():
            if f"r_{x}" in lot.columns:
                r = lot[f"r_{x}"].cast(pl.Float64).fill_nan(None).fill_null(np.inf).to_numpy()
                rrf += w / (10.0 + r)
        sortie["i_rrf_pondere"] = rrf.astype(np.float32)
        return sortie

    return calcul


def ajouter(decoupe: str, nom: str, dire=print) -> list[str]:
    from banc.arbitre import table

    return table.completer_lot(decoupe, nom, calculateur(decoupe), dire)
