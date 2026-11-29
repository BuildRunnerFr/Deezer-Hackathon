"""Variables du reclasseur : une ligne par couple (playlist, morceau candidat).

RÈGLE ANTI-FUITE : ce module ne reçoit jamais les morceaux cachés. Une `Situation` ne contient
que ce qui existe aussi pour le vrai test : morceaux visibles, scénario, présence d'un titre,
place de la playlist dans le fichier. Aucune variable ne dépend de la longueur totale de la
playlist ni du nombre de morceaux cachés (testé dans `tests/test_arbitre_variables.py`).

Familles (noms entre parenthèses, pour mesurer le gain de chacune) :
- `sources`   : pour chaque source `x`, `n_x` (score / meilleur score de la liste), `r_x` (rang),
                `a_x` (absent), `m_x` (log du meilleur score de la liste), `c_x` (taille de la
                liste) ; `nb_sources`, `rrf` (somme des rangs réciproques) ;
- `playlist`  : `scenario`, `nb_visibles`, `titre_present`, `rang_relatif` ;
- `morceau`   : `freq` (log de 1 + nombre de playlists de la vue qui le contiennent), `pop`
                (`popularity_rank`), `a_vecteur`, `freq_ecart` (écart à la moyenne des visibles) ;
- `artiste`   : `part_artiste`, `part_album` (part des visibles du même artiste / album),
                `artiste_dernier`, `album_dernier`, `conc_artistes`, `conc_albums` ;
- `vecteurs`  : `cos_moy`, `cos_max`, `cos_dernier` (vecteur collaboratif Deezer du candidat
                contre ceux des morceaux visibles) ;
- `oeuvres`   : `version_part` (part de cette version dans son œuvre, comptée sur la vue sans
                fuite), `version_nb` (log du nombre de versions), `oeuvre_visible` (une version
                de la même œuvre est déjà visible), dès que `cache/oeuvres.parquet` existe.
"""

from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache
from banc.arbitre import union

SCENARIOS = ("titre_seul", "titre_1", "5_morceaux", "10_morceaux", "titre_10", "titre_25_hasard")
FAMILLES = ("sources", "playlist", "morceau", "artiste", "vecteurs", "oeuvres")
LARGEUR_VISIBLES = 25  # jamais plus de 25 morceaux fournis


class _SansDoublon(dict):
    """Dictionnaire qui refuse d'écraser une variable déjà calculée (deux variables de même
    nom : l'une disparaîtrait en silence)."""

    def __setitem__(self, cle, valeur):
        if cle in self:
            raise KeyError(f"Variable calculée deux fois : {cle!r}")
        super().__setitem__(cle, valeur)


@dataclass
class Situation:
    """Ce qu'on sait d'un jeu de playlists à compléter, vérité exclue."""

    nom: str
    visibles_indptr: np.ndarray
    visibles_indices: np.ndarray
    scenario: np.ndarray
    a_titre: np.ndarray
    rang_relatif: np.ndarray

    def __len__(self) -> int:
        return len(self.visibles_indptr) - 1


def situation(e) -> Situation:
    """Tire une `Situation` d'une `candidats.Entree` en laissant la vérité de côté."""
    n = len(e)
    a_titre = np.array([t is not None and str(t).strip() != "" for t in e.titres], dtype=bool)
    return Situation(
        e.nom,
        np.asarray(e.visibles_indptr),
        np.asarray(e.visibles_indices),
        np.asarray(e.scenario),
        a_titre,
        ((np.arange(n) + 0.5) / n).astype(np.float32),
    )


@dataclass
class Contexte:
    """Ce qu'on sait de chaque morceau, vu sans fuite (fréquences comptées sur la vue)."""

    freq: np.ndarray  # float32, log1p(occurrences pour 100 millions)
    artiste: np.ndarray
    album: np.ndarray
    pop: np.ndarray
    a_vecteur: np.ndarray
    vecteurs: np.ndarray | None  # int8 (n_morceaux, 128), mappé
    echelles: np.ndarray | None
    oeuvre: np.ndarray | None = None  # entier d'œuvre par morceau (-1 = inconnue)
    part_version: np.ndarray | None = None  # part de la version dans son œuvre (sur la vue)
    nb_versions: np.ndarray | None = None  # log1p du nombre de versions de l'œuvre


COMMUNE = ("B", "V", "V2")  # jeux qui lisent la vue commune (A + parties visibles)


def nom_de_vue(decoupe: str) -> str:
    """Nom de la vue que lisent les sources d'un jeu : « test » (tout l'entraînement + visibles
    du test), « validation » (vue commune de B, V, V2), ou le nom du pli (« B2a »…), qui a SA
    vue (tout l'entraînement moins ses seuls cachés). Sert aussi de nom aux fichiers gardés
    (index inversé, fréquences) : un pli ne doit jamais relire ceux de la vue commune, qui
    contient ses playlists en entier, cachés compris."""
    if decoupe in ("test", "controles"):
        return "test"
    return "validation" if decoupe in COMMUNE else decoupe


def _frequences(decoupe: str, socle) -> np.ndarray:
    """log(1 + nombre de playlists de la vue qui contiennent le morceau), pour ce jeu."""
    if decoupe in ("test", "controles"):
        compte = np.bincount(socle.train_indices, minlength=socle.n_morceaux)
        compte += np.bincount(socle.test_indices, minlength=socle.n_morceaux)
    else:
        vue = None if decoupe in COMMUNE else decoupe  # un pli : sa propre vue
        compte = cache.charger_generateurs(decoupe=vue).nb_playlists_par_morceau()
    # log1p du compte BRUT : même grille de valeurs en validation et au test. Rapporter le compte
    # au total (ancienne version) décalait toutes les valeurs d'un jeu à l'autre, et un
    # classifieur distinguait les deux tables par `freq` seule (validation adverse, 28 nov.).
    return np.log1p(compte.astype(np.float64)).astype(np.float32)


def contexte(decoupe: str, dossier_memo: Path | None = None) -> Contexte:
    """Charge le contexte d'un jeu (« V », « B », « V2 », « test »). Les fréquences sont
    gardées dans `dossier_memo` pour ne les compter qu'une fois."""
    socle = cache.charger()
    vue = nom_de_vue(decoupe)
    memo = Path(dossier_memo) / f"freq_brute_{vue}.npy" if dossier_memo else None
    if memo is not None and memo.exists():
        freq = np.load(memo)
    else:
        freq = _frequences(decoupe, socle)
        if memo is not None:
            np.save(memo, freq)
    m = pl.read_parquet(
        socle.dossier / "morceaux.parquet",
        columns=["artiste", "album", "popularity_rank", "a_embedding"],
    )
    ctx = Contexte(
        freq,
        m["artiste"].to_numpy().astype(np.int32),
        m["album"].to_numpy().astype(np.int32),
        m["popularity_rank"].to_numpy().astype(np.float32),
        m["a_embedding"].to_numpy().astype(bool),
        socle.embeddings,
        socle.echelles,
    )
    chemin_oeuvres = socle.dossier / "oeuvres.parquet"
    if chemin_oeuvres.exists():
        o = pl.read_parquet(chemin_oeuvres)
        part = "part_test" if vue == "test" else "part_validation"  # jamais la part du test
        # `part_validation` est comptée sur la vue commune : elle fuit pour un pli.
        if vue in ("test", "validation") and {"oeuvre", part, "nb_versions"} <= set(o.columns) \
                and len(o) == len(freq):  # fmt: skip
            ctx.oeuvre = o["oeuvre"].to_numpy().astype(np.int32)
            ctx.part_version = o[part].to_numpy().astype(np.float32)
            ctx.nb_versions = np.log1p(o["nb_versions"].to_numpy()).astype(np.float32)
    return ctx


def _visibles_denses(sit: Situation, playlists: np.ndarray):
    """Morceaux visibles des playlists demandées en tableau `(n, 25)` (-1 = vide)."""
    debut = sit.visibles_indptr[playlists].astype(np.int64)
    nb = (sit.visibles_indptr[playlists + 1] - debut).astype(np.int64)
    if len(nb) and nb.max() > LARGEUR_VISIBLES:
        raise ValueError("Plus de 25 morceaux visibles : cas non prévu.")
    dense = np.full((len(playlists), LARGEUR_VISIBLES), -1, dtype=np.int64)
    colonnes = np.arange(LARGEUR_VISIBLES)[None, :]
    plein = colonnes < nb[:, None]
    dense[plein] = sit.visibles_indices[(debut[:, None] + colonnes)[plein]]
    return dense, nb


def _sources(u: pl.DataFrame, sortie: dict) -> None:
    noms = union.sources_de(u)
    nb = np.zeros(len(u), dtype=np.int8)
    rrf = np.zeros(len(u), dtype=np.float32)
    for x in noms:
        rang = u[f"r_{x}"].cast(pl.Float32).to_numpy()  # NaN = absent
        absent = np.isnan(rang)
        sortie[f"n_{x}"] = u[f"n_{x}"].cast(pl.Float32).to_numpy()
        sortie[f"r_{x}"] = rang
        sortie[f"a_{x}"] = absent.astype(np.int8)
        par_playlist = u.select(
            pl.col(f"s_{x}").max().over("playlist_idx").log1p().cast(pl.Float32).alias("m"),
            pl.col(f"s_{x}").count().over("playlist_idx").cast(pl.Float32).alias("c"),
        )
        sortie[f"m_{x}"] = par_playlist["m"].to_numpy()
        sortie[f"c_{x}"] = par_playlist["c"].to_numpy()
        nb += ~absent
        rrf += np.where(absent, 0.0, 1.0 / (60.0 + np.nan_to_num(rang, nan=1e9))).astype(np.float32)
    sortie["nb_sources"] = nb
    sortie["rrf"] = rrf


def _vecteurs(ctx: Contexte, p_local, t, vis, nb_vis, sortie: dict) -> None:
    """Cosinus du candidat avec les morceaux visibles : moyenne, maximum, dernier."""
    n = len(t)
    moy = np.full(n, np.nan, dtype=np.float32)
    maxi = np.full(n, np.nan, dtype=np.float32)
    dernier = np.full(n, np.nan, dtype=np.float32)
    sortie["cos_moy"], sortie["cos_max"], sortie["cos_dernier"] = moy, maxi, dernier
    if ctx.vecteurs is None or n == 0:
        return
    # Tous les morceaux utiles du lot, lus une seule fois, dans l'ordre du fichier.
    utiles, place = np.unique(np.concatenate([t, vis[vis >= 0]]), return_inverse=True)
    brut = np.asarray(ctx.vecteurs[utiles], dtype=np.float32)
    brut *= np.asarray(ctx.echelles[utiles], dtype=np.float32)[:, None]
    a_vec = np.asarray(ctx.echelles[utiles]) > 0
    place_t = place[:n]
    place_vis = np.full(vis.shape, -1, dtype=np.int64)
    place_vis[vis >= 0] = place[n:]
    bornes = np.concatenate([[0], np.cumsum(np.bincount(p_local, minlength=len(nb_vis)))])
    for i in range(len(nb_vis)):
        d, f = bornes[i], bornes[i + 1]
        if d == f or nb_vis[i] == 0:
            continue
        pv = place_vis[i, : nb_vis[i]]
        avec = a_vec[pv]
        if not avec.any():
            continue
        cand = brut[place_t[d:f]]
        sims = cand @ brut[pv[avec]].T
        sans = ~a_vec[place_t[d:f]]
        m, x = sims.mean(axis=1), sims.max(axis=1)
        m[sans], x[sans] = np.nan, np.nan
        moy[d:f], maxi[d:f] = m, x
        if avec[-1]:
            der = sims[:, -1].copy()
            der[sans] = np.nan
            dernier[d:f] = der


def calculer(u: pl.DataFrame, sit: Situation, ctx: Contexte, familles=FAMILLES) -> dict:
    """Variables de chaque ligne de l'union `u` (triée par playlist). Renvoie `{nom: tableau}`
    en types compacts (float32, int8, int16) ; NaN = « sans objet » (LightGBM sait le lire)."""
    p = u["playlist_idx"].to_numpy().astype(np.int64)
    t = u["track_idx"].to_numpy().astype(np.int64)
    sortie: dict = _SansDoublon()
    if "sources" in familles:
        _sources(u, sortie)
    playlists, p_local = np.unique(p, return_inverse=True)
    vis, nb_vis = _visibles_denses(sit, playlists)
    nb_ligne = nb_vis[p_local]
    plein = vis >= 0
    if "playlist" in familles:
        code = {nom: i for i, nom in enumerate(SCENARIOS)}
        codes = np.array([code[s] for s in sit.scenario[playlists]], dtype=np.int8)
        sortie["scenario"] = codes[p_local]
        sortie["nb_visibles"] = nb_ligne.astype(np.int8)
        sortie["titre_present"] = sit.a_titre[p].astype(np.int8)
        sortie["rang_relatif"] = sit.rang_relatif[p].astype(np.float32)
    if "morceau" in familles:
        sortie["freq"] = ctx.freq[t]
        sortie["pop"] = ctx.pop[t]
        sortie["a_vecteur"] = ctx.a_vecteur[t].astype(np.int8)
        freq_vis = np.where(plein, ctx.freq[np.where(plein, vis, 0)], 0.0)
        moyenne = np.where(nb_vis > 0, freq_vis.sum(axis=1) / np.maximum(nb_vis, 1), np.nan)
        sortie["freq_ecart"] = (ctx.freq[t] - moyenne[p_local]).astype(np.float32)
    if "artiste" in familles:
        for nom, colonne in (("artiste", ctx.artiste), ("album", ctx.album)):
            des_vis = np.where(plein, colonne[np.where(plein, vis, 0)], -2)
            du_cand = colonne[t].astype(np.int64)
            du_cand = np.where(du_cand < 0, -3, du_cand)  # inconnu : ne ressemble à personne
            egal = des_vis[p_local] == du_cand[:, None]
            part = egal.sum(axis=1) / np.maximum(nb_ligne, 1)
            sortie[f"part_{nom}"] = np.where(nb_ligne > 0, part, np.nan).astype(np.float32)
            dernier = des_vis[np.arange(len(playlists)), np.maximum(nb_vis - 1, 0)]
            meme = (dernier[p_local] == du_cand).astype(np.float32)
            sortie[f"{nom}_dernier"] = np.where(nb_ligne > 0, meme, np.nan).astype(np.float32)
            tri = np.sort(des_vis, axis=1)
            distincts = ((tri[:, 1:] != tri[:, :-1]) & (tri[:, 1:] >= 0)).sum(axis=1) + (
                tri[:, 0] >= 0
            )
            conc = np.where(nb_vis > 0, distincts / np.maximum(nb_vis, 1), np.nan)
            sortie[f"conc_{nom}s"] = conc[p_local].astype(np.float32)
    if "vecteurs" in familles:
        _vecteurs(ctx, p_local, t, vis, nb_vis, sortie)
    if "oeuvres" in familles and ctx.oeuvre is not None:
        oeuvre = ctx.oeuvre[t].astype(np.int64)
        oeuvre = np.where(oeuvre < 0, -3, oeuvre)
        des_vis = np.where(plein, ctx.oeuvre[np.where(plein, vis, 0)], -2)
        sortie["version_part"] = ctx.part_version[t]
        sortie["version_nb"] = ctx.nb_versions[t]
        sortie["oeuvre_visible"] = (des_vis[p_local] == oeuvre[:, None]).any(axis=1).astype(np.int8)
    return sortie


def famille_de(colonne: str) -> str:
    """Famille d'une variable d'après son nom (pour ajouter ou retirer une famille entière)."""
    if colonne in ("scenario", "nb_visibles", "titre_present", "rang_relatif"):
        return "playlist"
    if colonne in ("freq", "pop", "a_vecteur", "freq_ecart"):
        return "morceau"
    if (
        colonne.startswith(("part_", "conc_"))
        or colonne.endswith("_dernier")
        and (colonne.startswith(("artiste", "album")))
    ):
        return "artiste"
    if colonne.startswith("cos_"):
        return "vecteurs"
    if colonne.startswith(("co_", "suite_")):
        return "paires"
    if colonne.startswith("t_"):
        return "titres"
    if colonne.startswith("g_"):
        return "signaux"
    if colonne.startswith("l_"):
        return "contexte"
    if colonne.startswith("vd_"):
        return "vote"
    if colonne.startswith(("k2_", "cos2_")):
        return "deux_passes"
    if colonne.startswith("h_"):
        return "pile"
    if colonne.startswith("i_"):
        return "i12"
    if colonne.startswith("x_"):
        return "mac"
    if colonne in ("version_part", "version_nb", "oeuvre_visible"):
        return "oeuvres"
    return "sources"
