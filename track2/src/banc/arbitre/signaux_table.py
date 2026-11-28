"""Famille `signaux` (variables `g_*`) : ce que les autres sessions ont livré pour l'arbitre.

- récence et année estimée du morceau (session Socle : `cache/recence.parquet`, `annee.parquet`) ;
- cosinus audio au centre des morceaux visibles (Socle : `banc.signaux.cos_audio`) ;
- votes d'artistes des playlists voisines (Candidats : `candidats/<jeu>/votes_artistes.parquet`) ;
- artiste nommé par le titre et type de playlist (Titres : `variables_titre_artiste_<jeu>`,
  `types_playlist_<jeu>`).

Tout est lu dans la version « validation » ou « test » selon le jeu, jamais l'autre.

    from banc.arbitre import signaux_table
    signaux_table.ajouter("V", "c8_pair")       # ajoute les colonnes g_* à une table écrite

Variables : `g_rec`, `g_rec_ecart` (récence du candidat, écart absolu à la médiane des
visibles) ; `g_annee_ecart` (année du candidat − année la plus récente des visibles) ;
`g_cos_audio`, `g_audio_homog` ; `g_vote`, `g_vote_rang` (vote de l'artiste du candidat rapporté
au meilleur vote de la playlist, et son rang) ; `g_artiste_titre` (l'artiste du candidat est
celui que nomme le titre) ; `g_type` (type de playlist, code).
"""

import warnings

import numpy as np
import polars as pl

from banc import candidats
from banc.arbitre import table, variables

TYPES_PLAYLIST = (
    "genre_scene",
    "autre",
    "sans_titre",
    "un_artiste",
    "fourre_tout",
    "albums_recopies",
    "humeur",
    "usage",
    "soiree_evenement",
    "decennie",
    "periode_de_vie",
    "religieux",
    "calendrier",
    "liste_machine",
    "univers_bo",
    "copie_editoriale",
)


def par_morceau(rec, annee, vis, p_local, t) -> dict:
    """Récence et année : le candidat face aux morceaux visibles (`vis` : `(n, 25)`, -1 = vide)."""
    plein = vis >= 0
    sur = np.where(plein, vis, 0)
    with warnings.catch_warnings():  # playlists sans morceau visible : lignes vides
        warnings.simplefilter("ignore", category=RuntimeWarning)
        mediane = np.nanmedian(np.where(plein, rec[sur], np.nan), axis=1)
        recente = np.nanmax(np.where(plein, annee[sur], np.nan), axis=1)
    return {
        "g_rec": rec[t].astype(np.float32),
        "g_rec_ecart": np.abs(rec[t] - mediane[p_local]).astype(np.float32),
        "g_annee_ecart": (annee[t] - recente[p_local]).astype(np.float32),
    }


def par_artiste(p, artiste_du_candidat, votes: pl.DataFrame, par_playlist: pl.DataFrame) -> dict:
    """Votes d'artistes, artiste nommé par le titre, et colonnes par playlist."""
    cles = pl.DataFrame(
        {
            "playlist_idx": np.asarray(p, dtype=np.int32),
            "artiste": np.asarray(artiste_du_candidat, dtype=np.int32),
        }
    ).with_row_index("_ordre")
    joint = (
        cles.join(votes, on=["playlist_idx", "artiste"], how="left")
        .join(par_playlist, on="playlist_idx", how="left")
        .sort("_ordre")
    )
    if len(joint) != len(cles):
        raise ValueError("Votes d'artistes en double pour un même couple.")
    nomme = (pl.col("artiste") >= 0) & (
        (pl.col("artiste") == pl.col("artiste_titre_egal"))
        | (pl.col("artiste") == pl.col("artiste_titre_contient"))
    )
    joint = joint.with_columns(nomme.fill_null(False).cast(pl.Int8).alias("g_artiste_titre"))
    sortie = {
        c: joint[c].cast(pl.Float32).fill_null(np.nan).to_numpy()
        for c in ("g_vote", "g_vote_rang", "g_audio_homog")
    }
    sortie["g_artiste_titre"] = joint["g_artiste_titre"].to_numpy()
    sortie["g_type"] = joint["g_type"].fill_null(len(TYPES_PLAYLIST)).cast(pl.Int8).to_numpy()
    return sortie


def ajouter(decoupe: str, nom: str, dire=print) -> list[str]:
    """Ajoute la famille `signaux` à une table déjà écrite (voir le haut du module)."""
    return table.completer(decoupe, nom, calculateur(decoupe), dire)


def calculateur(decoupe: str):
    """Fonction `(playlist_idx, track_idx) -> {nom: tableau}` de la famille `signaux`."""
    from banc import cache, signaux

    d = cache.charger().dossier
    vue = variables.nom_de_vue(decoupe)
    if vue not in ("test", "validation"):
        raise ValueError(
            f"Famille signaux indisponible pour le pli {decoupe} : année, votes d'artistes et "
            "types de playlist sont calculés sur la vue commune (fuite) ; ne pas demander la "
            "famille (pas de --signaux)."
        )
    # Récence : `recence_commune` (session Socle, une seule colonne calculée sans aucun caché
    # de B, V, V2 ni des plis) pour TOUS les jeux. Une même fonction des deux côtés évite le
    # décalage : avec `recence_test` pour le test, la validation adverse distinguait les
    # tables à AUC 0,766, dont 76 % par cette seule variable (28 nov., 18h33).
    rec = pl.read_parquet(d / "recence.parquet", columns=["recence_commune"]).to_series()
    rec = rec.to_numpy().astype(np.float32)
    annee = pl.read_parquet(d / "annee.parquet", columns=[f"annee_{vue}"]).to_series()
    annee = annee.to_numpy().astype(np.float32)
    annee[annee < 0] = np.nan
    artiste = pl.read_parquet(d / "morceaux.parquet", columns=["artiste"]).to_series().to_numpy()
    sit = variables.situation(candidats.entree(decoupe))
    votes = pl.read_parquet(candidats.chemin("votes_artistes", decoupe)).select(
        "playlist_idx",
        "artiste",
        (pl.col("vote") / pl.col("vote").max().over("playlist_idx")).alias("g_vote"),
        pl.col("rang").cast(pl.Float32).alias("g_vote_rang"),
    )
    types = pl.read_parquet(d / f"types_playlist_{decoupe}.parquet").select(
        "playlist_idx", table._code("type_playlist", TYPES_PLAYLIST).alias("g_type")
    )
    audio = pl.read_parquet(d / f"audio_playlists_{decoupe}.parquet").select(
        "playlist_idx", pl.col("audio_homogeneite").alias("g_audio_homog")
    )
    par_playlist = (
        pl.read_parquet(d / f"variables_titre_artiste_{decoupe}.parquet")
        .select("playlist_idx", "artiste_titre_egal", "artiste_titre_contient")
        .join(types, on="playlist_idx", how="left")
        .join(audio, on="playlist_idx", how="left")
    )

    def calcul(p, t):
        playlists, p_local = np.unique(p, return_inverse=True)
        vis, _ = variables._visibles_denses(sit, playlists.astype(np.int64))
        sortie = par_morceau(rec, annee, vis, p_local, t)
        sortie["g_cos_audio"] = signaux.cos_audio(decoupe, p, t)
        sortie |= par_artiste(p, artiste[t], votes, par_playlist)
        return sortie

    return calcul
