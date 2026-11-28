"""Famille `pile` (variables `h_*`) : les petits signaux empilés de la chaîne h12.

Principe (critique externe relayée par la session principale) : en arbres boostés, quinze
signaux de +0,001 s'empilent ; on ne les juge plus un par un. Toutes les variables sont
calculées ligne par ligne (candidat face à SA playlist), donc après le tirage des négatifs.

1. Albums (`types_playlist_<jeu>` de la session Titres) : `h_albums_estimes`,
   `h_nb_albums_vis`, `h_budget_albums` = max(0, estimés − visibles), `h_ratio_albums` =
   visibles / estimés, `h_album_budget` = `part_album` / (1 + budget) ; `h_log_rang` =
   log(`rang_relatif`) (finesse au début du fichier, que 255 classes uniformes écrasent).
2. Époque (`annee.parquet` : `epoque_validation` ou `epoque_test` ; `epoque_visibles_<jeu>`) :
   `h_ep_ecart` = |époque du candidat − médiane des visibles|, `h_ep_z` = (époque − médiane)
   / (écart-type + 2).
3. Vecteurs Deezer : `h_cos_top3` (moyenne des 3 meilleurs cosinus aux visibles), `h_cos_std`,
   `h_cos_fin` (poids 0,8^(L − 1 − k), la fin de la liste compte plus), `h_echelle` (échelle du
   vecteur du candidat) ; audio réduit (`audio64.npy`) : `h_aud_max`, `h_aud_top3`.
4. Paires : `h_co_derive` = `co_3_derniers` / (`co_3_premiers` + 1e-4).
5. `h_rang_artiste` : rang du candidat parmi les morceaux de son artiste, par fréquence dans la
   vue (1 = le plus fréquent) ; `h_nb_artiste` : nombre de morceaux vus de cet artiste (log).
Jeux permis : B, V, V2, test (pas les plis B2 : époque et types sont sur la vue commune).
"""

import warnings

import numpy as np
import polars as pl

from banc.arbitre import variables

NOMS = (
    "h_albums_estimes", "h_nb_albums_vis", "h_budget_albums", "h_ratio_albums", "h_album_budget",
    "h_log_rang", "h_ep_ecart", "h_ep_z", "h_cos_top3", "h_cos_std", "h_cos_fin", "h_echelle",
    "h_aud_max", "h_aud_top3", "h_co_derive", "h_rang_artiste", "h_nb_artiste",
)  # fmt: skip


def rangs_dans_artiste(freq: np.ndarray, artiste: np.ndarray):
    """Pour chaque morceau : son rang dans son artiste par fréquence décroissante (1 = le plus
    fréquent), et log(1 + nombre de morceaux vus de l'artiste). NaN sans artiste ou non vu."""
    t = (
        pl.DataFrame({"f": freq, "a": artiste.astype(np.int64)})
        .with_row_index("i")
        .with_columns(
            pl.when((pl.col("a") >= 0) & (pl.col("f") > 0)).then(pl.col("a")).otherwise(None)
        )
    )
    vus = t.filter(pl.col("a").is_not_null()).with_columns(
        pl.col("f").rank("ordinal", descending=True).over("a").cast(pl.Float32).alias("r"),
        pl.len().over("a").cast(pl.Float32).log1p().alias("n"),
    )
    rang = np.full(len(freq), np.nan, dtype=np.float32)
    nb = np.full(len(freq), np.nan, dtype=np.float32)
    i = vus["i"].to_numpy()
    rang[i], nb[i] = vus["r"].to_numpy(), vus["n"].to_numpy()
    return rang, nb


def _unitaires(m: np.ndarray) -> np.ndarray:
    m = np.asarray(m, dtype=np.float32)
    n = np.linalg.norm(m, axis=1, keepdims=True)
    return np.where(n > 0, m / np.maximum(n, 1e-12), 0.0)


def _cosinus(X, V, a_x, a_v, sortie, d, f, prefixe, fin=False):
    """Cosinus candidats × visibles d'une playlist ; remplit top3, max, std (et fin)."""
    if not a_v.any():
        return
    S = X @ V[a_v].T
    k = S.shape[1]
    tri = -np.sort(-S, axis=1)
    top3 = tri[:, : min(3, k)].mean(axis=1)
    if prefixe == "h_cos":
        sortie["h_cos_top3"][d:f] = np.where(a_x, top3, np.nan)
        sortie["h_cos_std"][d:f] = np.where(a_x, S.std(axis=1), np.nan)
        if fin:
            poids = 0.8 ** (k - 1 - np.arange(k, dtype=np.float32))
            sortie["h_cos_fin"][d:f] = np.where(a_x, S @ poids / poids.sum(), np.nan)
    else:
        sortie["h_aud_max"][d:f] = np.where(a_x, tri[:, 0], np.nan)
        sortie["h_aud_top3"][d:f] = np.where(a_x, top3, np.nan)


def calculateur(decoupe: str):
    """Fonction `lot -> {nom: tableau}` (lot = table écrite, playlists entières)."""
    from banc import cache, candidats, signaux
    from banc.arbitre import suivi

    vue = variables.nom_de_vue(decoupe)
    if vue not in ("test", "validation"):
        raise ValueError(f"Famille pile indisponible pour le pli {decoupe} (vue commune).")
    socle = cache.charger()
    d = socle.dossier
    sit = variables.situation(candidats.entree(decoupe))
    ctx = variables.contexte(decoupe, suivi.dossier())
    colonne = "epoque_test" if vue == "test" else "epoque_validation"
    epoque = pl.read_parquet(d / "annee.parquet", columns=[colonne]).to_series().to_numpy()
    epoque = epoque.astype(np.float32)
    par_playlist = (
        pl.read_parquet(
            d / f"types_playlist_{decoupe}.parquet",
            columns=["playlist_idx", "albums_estimes", "nb_albums_visibles"],
        )
        .join(
            pl.read_parquet(d / f"epoque_visibles_{decoupe}.parquet").select(
                "playlist_idx", "ep_med", "ep_std"
            ),
            on="playlist_idx",
            how="left",
        )
        .sort("playlist_idx")
    )
    n = len(sit)

    def colonne_de(nom):  # noqa: E306
        x = np.full(n, np.nan, dtype=np.float32)
        x[par_playlist["playlist_idx"].to_numpy()] = (
            par_playlist[nom].cast(pl.Float32).fill_null(np.nan).to_numpy()
        )
        return x

    alb_est, alb_vis = colonne_de("albums_estimes"), colonne_de("nb_albums_visibles")
    ep_med, ep_std = colonne_de("ep_med"), colonne_de("ep_std")
    rang_art, nb_art = rangs_dans_artiste(ctx.freq, ctx.artiste)
    audio = signaux.audio_reduit()

    def calcul(lot: pl.DataFrame) -> dict:
        p = lot["playlist_idx"].to_numpy().astype(np.int64)
        t = lot["track_idx"].to_numpy().astype(np.int64)
        sortie = {nom: np.full(len(t), np.nan, dtype=np.float32) for nom in NOMS}
        budget = np.maximum(0.0, alb_est[p] - alb_vis[p])
        sortie["h_albums_estimes"] = alb_est[p]
        sortie["h_nb_albums_vis"] = alb_vis[p]
        sortie["h_budget_albums"] = budget.astype(np.float32)
        with np.errstate(all="ignore"):
            sortie["h_ratio_albums"] = (alb_vis[p] / alb_est[p]).astype(np.float32)
            part = lot["part_album"].cast(pl.Float32).to_numpy()
            sortie["h_album_budget"] = (part / (1.0 + budget)).astype(np.float32)
            rr = lot["rang_relatif"].cast(pl.Float32).to_numpy()
            sortie["h_log_rang"] = np.log(rr).astype(np.float32)
            ec = epoque[t] - ep_med[p]
            sortie["h_ep_ecart"] = np.abs(ec).astype(np.float32)
            sortie["h_ep_z"] = (ec / (ep_std[p] + 2.0)).astype(np.float32)
            if "co_3_derniers" in lot.columns:
                fin = lot["co_3_derniers"].cast(pl.Float32).to_numpy()
                debut = lot["co_3_premiers"].cast(pl.Float32).to_numpy()
                sortie["h_co_derive"] = (fin / (debut + 1e-4)).astype(np.float32)
        sortie["h_rang_artiste"], sortie["h_nb_artiste"] = rang_art[t], nb_art[t]
        sortie["h_echelle"] = np.asarray(ctx.echelles[t], dtype=np.float32)
        # Vecteurs et audio, playlist par playlist (lectures groupées par lot).
        playlists, p_local = np.unique(p, return_inverse=True)
        vis, nb_vis = variables._visibles_denses(sit, playlists)
        utiles, place = np.unique(np.concatenate([t, vis[vis >= 0]]), return_inverse=True)
        ech = np.asarray(ctx.echelles[utiles], dtype=np.float32)
        vec = np.asarray(ctx.vecteurs[utiles], dtype=np.float32) * ech[:, None]
        aud = _unitaires(audio[utiles])
        a_vec, a_aud = ech > 0, np.abs(aud).sum(axis=1) > 0
        place_t = place[: len(t)]
        place_vis = np.full(vis.shape, -1, dtype=np.int64)
        place_vis[vis >= 0] = place[len(t) :]
        bornes = np.concatenate([[0], np.cumsum(np.bincount(p_local, minlength=len(playlists)))])
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            for i in range(len(playlists)):
                d0, f0 = bornes[i], bornes[i + 1]
                if d0 == f0 or nb_vis[i] == 0:
                    continue
                pv, pc = place_vis[i, : nb_vis[i]], place_t[d0:f0]
                _cosinus(vec[pc], vec[pv], a_vec[pc], a_vec[pv], sortie, d0, f0, "h_cos", True)
                _cosinus(aud[pc], aud[pv], a_aud[pc], a_aud[pv], sortie, d0, f0, "h_aud")
        return sortie

    return calcul


def ajouter(decoupe: str, nom: str, dire=print) -> list[str]:
    """Ajoute la famille `pile` à une table déjà écrite."""
    from banc.arbitre import table

    return table.completer_lot(decoupe, nom, calculateur(decoupe), dire)
