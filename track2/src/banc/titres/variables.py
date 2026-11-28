"""Variables « titre » pour le reclassement (session Arbitre).

    uv run python -X utf8 -m banc.titres.variables V V2 B test

Écrit, pour chaque découpe, dans `RACINE/cache/` :

1. `variables_titre_<decoupe>.parquet` : UNE LIGNE PAR PLAYLIST (ligne i = playlist i de
   `candidats.entree(decoupe)`), colonnes :
   - `playlist_idx`, `a_titre` ;
   - `etage` : 3 = famille de 20 playlists ou plus, 2 = petite famille, 1 = étiquettes voisines
     seules, 0 = popularité, -1 = pas de titre ;
   - `nb_etiquette`, `nb_famille` : playlists de même étiquette / de même famille (fusions) ;
   - `part_top50` : part des occurrences de la famille portée par ses 50 premiers morceaux
     (proche de 1 = famille serrée) ; `entropie_relative` (1 = aussi éparpillée que possible) ;
   - `forme` : petite (moins de 5), moyenne (5 à 19), puis serree / eparpillee / sans_signal lus
     dans la table des étiquettes pour les familles de 20 playlists ou plus ;
   - `marche_famille`, `part_marche_famille` : marché dominant de la famille et sa part ;
   - `marche_visible`, `confiance_marche` : marché déduit des morceaux visibles (-1 sans morceau) ;
   - `nb_famille_marche` : playlists de la famille dans le marché de la playlist (0 si inconnu).
   Tout est calculé sur ce que la découpe a le droit de voir, sauf `forme` au-delà de 20
   playlists (table calculée sur tout l'entraînement : l'effet d'une playlist y est négligeable).

2. `variables_titre_paires_<decoupe>.parquet` : une ligne par candidat de `titre.parquet`,
   colonnes `playlist_idx`, `track_idx`, puis celles de `variables_paires`.

Pour d'AUTRES paires (les candidats d'une autre source) :
    modele = mesurer.modele_retenu("V")
    table = variables_paires(modele, candidats.entree("V"), playlist_idx, track_idx)
"""

import sys
import time

import numpy as np
import polars as pl

from banc import cache, candidats, journal, ressources
from banc.titres import marche as ma
from banc.titres import mesurer, normaliser, source


def _contexte(modele: source.ModeleTitre, e):
    """Par playlist : étiquette, famille, taille, marché visible et sa confiance."""
    g = modele.grille
    n = len(e)
    etiquette = np.full(n, -1, dtype=np.int32)
    memoire: dict[str, int] = {}
    for i, titre in enumerate(e.titres):
        if titre:
            if titre not in memoire:
                memoire[titre] = g.index.get(normaliser.canonique(titre), -1)
            etiquette[i] = memoire[titre]
    famille = np.where(etiquette >= 0, g.famille[np.maximum(etiquette, 0)], -1).astype(np.int32)
    marche = np.full(n, -1, dtype=np.int8)
    confiance = np.zeros(n, dtype=np.float32)
    if modele.parts_morceaux is not None:
        for i in range(n):
            vus = e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]
            if len(vus):
                parts = modele.parts_morceaux[vus].astype(np.float32).mean(axis=0)
                confiance[i] = parts.max() / max(float(parts.sum()), 1e-9)
                if confiance[i] >= modele.confiance_marche:
                    marche[i] = parts.argmax()
    return etiquette, famille, marche, confiance


def variables_playlists(modele: source.ModeleTitre, e, etages=None) -> pl.DataFrame:
    """Une ligne par playlist de la découpe (voir le module)."""
    g = modele.grille
    n = len(e)
    etiquette, famille, marche, confiance = _contexte(modele, e)
    connue = famille >= 0
    f = np.maximum(famille, 0)
    nb_famille = np.where(connue, g.nb_familles[f], 0).astype(np.int32)
    nb_etiquette = np.where(etiquette >= 0, g.nb[np.maximum(etiquette, 0)], 0).astype(np.int32)
    part_top50 = np.zeros(n, dtype=np.float32)
    entropie = np.zeros(n, dtype=np.float32)
    calcul: dict[int, tuple[float, float]] = {}
    for i in np.flatnonzero(connue & (nb_famille > 0)):
        fam = int(famille[i])
        if fam not in calcul:
            d = g.comptes_familles.data[
                g.comptes_familles.indptr[fam] : g.comptes_familles.indptr[fam + 1]
            ]
            tete = np.partition(d, len(d) - 50)[len(d) - 50 :] if len(d) > 50 else d
            p = d / d.sum()
            relative = float(-(p * np.log(p)).sum() / np.log(max(d.sum(), 2.0)))
            calcul[fam] = (float(tete.sum() / d.sum()), relative)
        part_top50[i], entropie[i] = calcul[fam]

    marche_famille = np.full(n, -1, dtype=np.int8)
    part_marche_famille = np.zeros(n, dtype=np.float32)
    nb_famille_marche = np.zeros(n, dtype=np.int32)
    if modele.nb_marche is not None:
        compte = modele.nb_marche[f].astype(np.float64)
        total = compte.sum(axis=1)
        avec = connue & (total > 0)
        marche_famille[avec] = compte[avec].argmax(axis=1)
        part_marche_famille[avec] = compte[avec].max(axis=1) / total[avec]
        sait = connue & (marche >= 0)
        nb_famille_marche[sait] = modele.nb_marche[f[sait], marche[sait]]

    forme = np.where(nb_famille < 5, "petite", "moyenne").astype(object)
    forme[~connue | (nb_famille == 0)] = "inconnue"
    from banc.titres import table as table_etiquettes

    chemin_table = table_etiquettes.chemin_table(getattr(e, "nom", None))
    if chemin_table.exists():
        table = pl.read_parquet(chemin_table, columns=["etiquette", "forme"])
        par_nom = dict(zip(table["etiquette"].to_list(), table["forme"].to_list(), strict=True))
        for i in np.flatnonzero(connue & (nb_famille >= 20)):
            forme[i] = par_nom.get(g.noms[int(famille[i])], "moyenne")
            if forme[i] == "petite":
                forme[i] = "moyenne"

    if etages is None:
        etages = np.where(
            ~np.array([bool(t) for t in e.titres]), -1,
            np.where(nb_famille >= source.SEUIL_FAMILLE, 3, np.where(nb_famille > 0, 2, 1)),
        )  # fmt: skip
    noms_marches = np.array(list(ma.MARCHES) + ["inconnu"], dtype=object)
    return pl.DataFrame(
        {
            "playlist_idx": np.arange(n, dtype=np.int32),
            "a_titre": np.array([bool(t) for t in e.titres]),
            "etage": np.asarray(etages, dtype=np.int8),
            "nb_etiquette": nb_etiquette,
            "nb_famille": nb_famille,
            "part_top50": np.round(part_top50, 4),
            "entropie_relative": np.round(entropie, 4),
            "forme": forme.astype(str),
            "marche_famille": noms_marches[marche_famille].astype(str),
            "part_marche_famille": np.round(part_marche_famille, 3),
            "marche_visible": noms_marches[marche].astype(str),
            "confiance_marche": np.round(confiance, 3),
            "nb_famille_marche": nb_famille_marche,
        }
    )


def _chercher(matrice, ligne: int, morceaux: np.ndarray) -> np.ndarray:
    """Valeurs de `matrice[ligne, morceaux]` (0 si absent) ; colonnes de la ligne triées."""
    d, f = matrice.indptr[ligne], matrice.indptr[ligne + 1]
    colonnes = matrice.indices[d:f]
    if f == d:
        return np.zeros(len(morceaux), dtype=np.float32)
    place = np.minimum(np.searchsorted(colonnes, morceaux), len(colonnes) - 1)
    return np.where(colonnes[place] == morceaux, matrice.data[d:f][place], 0).astype(np.float32)


def variables_paires(modele: source.ModeleTitre, e, playlist_idx, track_idx) -> pl.DataFrame:
    """Variables par (playlist, morceau), dans l'ordre des paires données :

    - `compte_famille` : nombre de playlists de la famille du titre qui contiennent le morceau ;
    - `part_famille` : ce nombre divisé par la taille de la famille (0 à 1) ;
    - `compte_famille_marche`, `part_famille_marche` : les mêmes, dans les seules playlists de
      la famille qui sont du marché de la playlist (0 si le marché est inconnu) ;
    - `accord_marche` : part du marché de la playlist dans la répartition des marchés du
      morceau (0 à 1 ; -1 si la playlist n'a pas de marché déduit) ;
    - `frequence_generale` : part des playlists de la vue qui contiennent le morceau.
    """
    g = modele.grille
    playlist_idx = np.asarray(playlist_idx, dtype=np.int64)
    track_idx = np.asarray(track_idx, dtype=np.int64)
    _, famille, marche, _ = _contexte(modele, e)
    m = len(playlist_idx)
    compte = np.zeros(m, dtype=np.float32)
    compte_m = np.zeros(m, dtype=np.float32)
    ordre = np.argsort(playlist_idx, kind="stable")
    bornes = np.flatnonzero(np.diff(playlist_idx[ordre], prepend=-1, append=-2))
    k = 0 if modele.nb_marche is None else modele.nb_marche.shape[1]
    for debut, fin in zip(bornes[:-1], bornes[1:], strict=True):
        lot = ordre[debut:fin]
        p = int(playlist_idx[lot[0]])
        fam = int(famille[p])
        if fam < 0:
            continue
        compte[lot] = _chercher(g.comptes_familles, fam, track_idx[lot])
        if k and marche[p] >= 0:
            ligne = fam * k + int(marche[p])
            compte_m[lot] = _chercher(modele.comptes_marche, ligne, track_idx[lot])
    f_paire = np.maximum(famille[playlist_idx], 0)
    connue = famille[playlist_idx] >= 0
    nb_famille = np.where(connue, g.nb_familles[f_paire], 0).astype(np.float32)
    marche_paire = marche[playlist_idx]
    accord = np.full(m, -1.0, dtype=np.float32)
    nb_marche = np.zeros(m, dtype=np.float32)
    if modele.parts_morceaux is not None:
        sait = marche_paire >= 0
        parts = modele.parts_morceaux[track_idx[sait]].astype(np.float32)
        choisi = parts[np.arange(sait.sum()), marche_paire[sait]]
        accord[sait] = choisi / np.maximum(parts.sum(axis=1), 1e-9)
        deux = sait & connue
        nb_marche[deux] = modele.nb_marche[f_paire[deux], marche_paire[deux]]
    return pl.DataFrame(
        {
            "compte_famille": compte,
            "part_famille": np.where(nb_famille > 0, compte / np.maximum(nb_famille, 1), 0),
            "compte_famille_marche": compte_m,
            "part_famille_marche": np.where(nb_marche > 0, compte_m / np.maximum(nb_marche, 1), 0),
            "accord_marche": np.round(accord, 4),
            "frequence_generale": modele.frequence[track_idx] / modele.n_playlists,
        }
    ).cast({pl.Float64: pl.Float32})


def chemins(decoupe: str):
    dossier = cache.dossier_cache()
    return (
        dossier / f"variables_titre_{decoupe}.parquet",
        dossier / f"variables_titre_paires_{decoupe}.parquet",
    )


def main(arguments: list[str]) -> None:
    for decoupe in arguments or ["V"]:
        debut = time.perf_counter()
        travail = f"variables titre ({decoupe})"
        with ressources.reserver(
            "lourd", memoire_go=2.7, travail=travail, session=mesurer.SESSION,
            attendre_s=1800, marge_go=0.3,
        ):  # fmt: skip
            modele = mesurer.modele_retenu(decoupe)
            e = candidats.entree(decoupe)
            par_playlist, par_paire = chemins(decoupe)
            variables_playlists(modele, e).write_parquet(par_playlist)
            print(f"{par_playlist} écrit, {time.perf_counter() - debut:.0f} s", flush=True)
            titre = candidats.lire("titre", decoupe)
            paires = variables_paires(modele, e, titre["playlist_idx"], titre["track_idx"])
            pl.concat(
                [titre.select("playlist_idx", "track_idx"), paires], how="horizontal"
            ).write_parquet(par_paire, compression="zstd")
            print(f"{par_paire} écrit ({len(paires)} lignes), {time.perf_counter() - debut:.0f} s,"
                  f" pic {journal.memoire_max_mo():.0f} Mo", flush=True)  # fmt: skip
            del modele


if __name__ == "__main__":
    main(sys.argv[1:])
