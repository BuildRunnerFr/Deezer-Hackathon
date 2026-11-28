"""Deux signaux par morceau, hors cooccurrence : l'époque (« récence ») et le son (audio réduit).

RÉCENCE. Nous n'avons aucune date, mais deux mesures indépendantes : `popularity_rank` (l'écoute
du moment) et le nombre de playlists qui contiennent le morceau. Un morceau très écouté
aujourd'hui mais peu présent dans les playlists est une sortie récente ; l'inverse, un vieux
succès. `recence` = place du `popularity_rank` d'un morceau parmi les morceaux aussi présents
que lui dans les playlists (tranches de fréquence qui doublent) : 0 = vieux succès, 1 = récent.

    from banc import cache
    r = cache.charger().recence          # polars, ligne i = morceau i
    r["recence_validation"]              # fréquences de la vue des générateurs (sans fuite)
    r["recence_test"]                    # fréquences comptées sur tout le train (pour le dépôt)
    # NaN : morceau sans métadonnées, ou jamais vu dans une playlist de la vue.

ANNÉE ESTIMÉE (rapport H1). 33 341 playlists portent une année dans leur titre : un morceau vu
dans au moins 3 d'entre elles reçoit le dixième centile de ces années ; les autres prennent
l'année médiane de leur album.

    a = cache.charger().annee            # polars, ligne i = morceau i
    a["annee_validation"], a["annee_test"]       # int16, -1 = inconnue
    a["directe_validation"], a["directe_test"]   # faux = année héritée de l'album

SON. L'audio d'origine fait 1 024 nombres par morceau et 8,5 Go sur E: : trop lourd pour comparer
des millions de couples. `audio_reduit` le ramène à 64 nombres par ACP (analyse en composantes
principales : les 64 directions qui portent le plus de variation), rangés dans le cache, alignés
sur les entiers de morceaux.

    from banc import signaux
    c = signaux.cos_audio("V", playlist_idx, track_idx)   # un cosinus par couple, NaN sans audio
    t = signaux.table_audio("V")      # par playlist : homogénéité, nombre de visibles avec audio

Construire : `python -X utf8 -m banc.signaux recence`, `... annee`, puis `... audio` (une passe
sur le gros fichier, 8 min), puis `... tables` (centres par playlist de V, B, V2 et du test).
"""

import re
import sys
import time
from pathlib import Path

import numpy as np

DIMENSIONS = 64


# --------------------------------------------------------------------------------------
# Récence
# --------------------------------------------------------------------------------------


def recence(popularity_rank: np.ndarray, frequence: np.ndarray) -> np.ndarray:
    """Place (0 à 1) du `popularity_rank` de chaque morceau parmi ceux de même tranche de
    fréquence (1, 2-3, 4-7, 8-15...). NaN si le rang est nul (pas de métadonnées) ou si le
    morceau n'est dans aucune playlist."""
    from scipy.stats import rankdata

    resultat = np.full(len(popularity_rank), np.nan, dtype=np.float32)
    connus = np.flatnonzero((popularity_rank > 0) & (frequence > 0))
    tranche = np.floor(np.log2(frequence[connus])).astype(np.int64)
    for valeur in np.unique(tranche):
        dans = connus[tranche == valeur]
        resultat[dans] = (rankdata(popularity_rank[dans]) - 0.5) / len(dans)
    return resultat


def construire_recence(data: Path | None = None) -> dict:
    """Écrit `recence.parquet` dans le cache (ligne i = morceau i)."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    pop = socle.morceaux["popularity_rank"].to_numpy()
    complet = socle.morceaux["nb_playlists"].to_numpy()
    vue = cache.charger_generateurs(data).nb_playlists_par_morceau()
    table = pl.DataFrame(
        {
            "recence_validation": recence(pop, vue),
            "recence_test": recence(pop, complet),
        }
    )
    table.write_parquet(socle.dossier / "recence.parquet", compression="zstd")
    definie = np.isfinite(table["recence_test"].to_numpy())
    return {"morceaux": table.height, "part_definie": round(float(definie.mean()), 4)}


# --------------------------------------------------------------------------------------
# Année estimée (méthode du rapport H1 : les playlists qui portent une année dans leur titre)
# --------------------------------------------------------------------------------------

ANNEE = re.compile(r"(?<!\d)(19[6-9]\d|20[0-2]\d)(?!\d)")
ANNEE_MAX = 2026
MIN_PLAYLISTS_DATEES = 3


def annee_du_titre(titre: str | None) -> int:
    """L'année écrite dans un titre de playlist (« été 2021 » -> 2021), 0 s'il n'y en a pas
    exactement une ou si elle dépasse 2026."""
    trouvees = ANNEE.findall(titre or "")
    if len(trouvees) != 1 or int(trouvees[0]) > ANNEE_MAX:
        return 0
    return int(trouvees[0])


def annee_estimee(indptr, indices, annee_playlist, album, n_morceaux: int):
    """Année estimée de chaque morceau : (année int16, -1 si inconnue ; vrai si datée directement).

    Un morceau présent dans au moins 3 playlists à année reçoit le dixième centile de ces années
    (la plus petite année où il apparaît nettement : une playlist « 2021 » contient aussi des
    morceaux plus anciens, presque jamais de plus récents). Un morceau non daté prend l'année
    médiane des morceaux datés de son album.
    """
    datees = np.flatnonzero(annee_playlist > 0)
    if len(datees) == 0:  # aucune playlist à année : rien n'est daté
        return np.full(n_morceaux, -1, dtype=np.int16), np.zeros(n_morceaux, dtype=bool)
    longueurs = np.diff(indptr)[datees]
    morceaux = np.concatenate([indices[indptr[i] : indptr[i + 1]] for i in datees]).astype(np.int64)
    annees = np.repeat(annee_playlist[datees].astype(np.int16), longueurs)
    ordre = np.lexsort((annees, morceaux))
    morceaux, annees = morceaux[ordre], annees[ordre]
    uniques, debut, compte = np.unique(morceaux, return_index=True, return_counts=True)
    dixieme = annees[debut + np.floor(0.10 * (compte - 1)).astype(np.int64)]
    annee = np.full(n_morceaux, -1, dtype=np.int16)
    assez = compte >= MIN_PLAYLISTS_DATEES
    annee[uniques[assez]] = dixieme[assez]
    directe = annee > 0
    # Extension par l'album : médiane des années des morceaux datés du même album.
    dates = np.flatnonzero(directe & (album >= 0))
    ordre = np.lexsort((annee[dates], album[dates]))
    albums_tries, annees_triees = album[dates][ordre], annee[dates][ordre]
    albums, debut, compte = np.unique(albums_tries, return_index=True, return_counts=True)
    mediane = annees_triees[debut + (compte - 1) // 2]
    annee_de_l_album = np.full(int(album.max()) + 2, -1, dtype=np.int16)
    annee_de_l_album[albums] = mediane
    a_etendre = ~directe & (album >= 0)
    annee[a_etendre] = annee_de_l_album[album[a_etendre]]
    return annee, directe


def construire_annee(data: Path | None = None) -> dict:
    """Écrit `annee.parquet` dans le cache : `annee_validation`, `annee_test` (int16, -1 =
    inconnue) et `directe_validation`, `directe_test` (faux = année héritée de l'album)."""
    import polars as pl

    from banc import cache

    socle = cache.charger(data)
    album = socle.morceaux["album"].to_numpy()
    annee_titre = np.array(
        [annee_du_titre(t) for t in socle.playlists["title"].to_list()], dtype=np.int16
    )
    vue = cache.charger_generateurs(data)
    # Validation : un titre caché par le scénario ne date rien (il serait une fuite).
    annee_vue = np.where(np.asarray(vue.titre_visible), annee_titre, 0).astype(np.int16)
    a_val, d_val = annee_estimee(
        np.asarray(vue.indptr), np.asarray(vue.indices), annee_vue, album, socle.n_morceaux
    )
    a_test, d_test = annee_estimee(
        np.asarray(socle.train_indptr),
        np.asarray(socle.train_indices),
        annee_titre,
        album,
        socle.n_morceaux,
    )
    pl.DataFrame(
        {
            "annee_validation": a_val,
            "annee_test": a_test,
            "directe_validation": d_val,
            "directe_test": d_test,
        }
    ).write_parquet(socle.dossier / "annee.parquet", compression="zstd")
    occurrences = socle.morceaux["nb_playlists"].to_numpy().astype(np.int64)
    return {
        "playlists_a_annee": int((annee_titre > 0).sum()),
        "morceaux_dates_directement": int(d_test.sum()),
        "morceaux_dates_avec_l_album": int((a_test > 0).sum()),
        "part_des_occurrences_datees_directement": round(
            float(occurrences[d_test].sum() / occurrences.sum()), 4
        ),
        "part_des_occurrences_datees": round(
            float(occurrences[a_test > 0].sum() / occurrences.sum()), 4
        ),
    }


# --------------------------------------------------------------------------------------
# Son : audio réduit à 64 dimensions
# --------------------------------------------------------------------------------------


def _unitaires(matrice: np.ndarray) -> np.ndarray:
    m = np.asarray(matrice, dtype=np.float32)
    normes = np.linalg.norm(m, axis=1, keepdims=True)
    return np.divide(m, normes, out=np.zeros_like(m), where=normes > 0)


def ajuster_acp(vecteurs: np.ndarray, dimensions: int = DIMENSIONS):
    """ACP sur des vecteurs unitaires : renvoie (moyenne, axes `(dimensions, d)`)."""
    x = _unitaires(vecteurs)
    moyenne = x.mean(axis=0)
    x -= moyenne
    covariance = (x.T @ x) / len(x)
    valeurs, axes = np.linalg.eigh(covariance.astype(np.float64))
    ordre = np.argsort(valeurs)[::-1][:dimensions]
    part = float(valeurs[ordre].sum() / valeurs.sum())
    return moyenne.astype(np.float32), axes[:, ordre].T.astype(np.float32), part


def projeter(vecteurs: np.ndarray, moyenne: np.ndarray, axes: np.ndarray) -> np.ndarray:
    """Vecteurs réduits, float16. Une ligne nulle en entrée reste nulle en sortie."""
    x = _unitaires(vecteurs)
    presents = np.abs(x).sum(axis=1) > 0
    reduit = (x - moyenne) @ axes.T
    reduit[~presents] = 0
    return reduit.astype(np.float16)


def construire_audio(data: Path | None = None, dire=print, lot: int = 100_000) -> dict:
    """Écrit `audio64.npy` (n_morceaux × 64, float16, aligné sur les entiers) dans le cache.

    Lecture séquentielle du gros fichier audio (une seule passe), moins de 1,5 Go de mémoire.
    """
    from banc import cache

    debut = time.perf_counter()
    socle = cache.charger(data)
    audio, ligne = socle.audio, np.asarray(socle.audio_ligne)
    if audio is None:
        raise FileNotFoundError("Embeddings audio absents : `python -m banc.cache --audio-seul`.")
    n_lignes = int(ligne.max()) + 1
    # ACP sur un échantillon de 100 000 morceaux, pris dans les plus fréquents (ceux qui comptent).
    avec = np.flatnonzero(ligne >= 0)
    rng = np.random.default_rng(3)
    echantillon = np.sort(
        ligne[rng.choice(avec[:2_000_000], min(100_000, len(avec)), replace=False)]
    )
    moyenne, axes, part = ajuster_acp(audio[echantillon])
    dire(
        f"[{time.perf_counter() - debut:5.0f} s] ACP ajustée : {DIMENSIONS} axes portent "
        f"{100 * part:.1f} % de la variation"
    )
    morceau_de_la_ligne = np.full(n_lignes, -1, dtype=np.int64)
    morceau_de_la_ligne[ligne[avec]] = avec
    reduit = np.zeros((socle.n_morceaux, DIMENSIONS), dtype=np.float16)
    for depart in range(0, n_lignes, lot):  # dans l'ordre du fichier : le disque ne revient pas
        cibles = morceau_de_la_ligne[depart : depart + lot]
        bloc = projeter(audio[depart : depart + len(cibles)], moyenne, axes)
        reduit[cibles[cibles >= 0]] = bloc[cibles >= 0]
    np.save(socle.dossier / "audio64.npy", reduit)
    np.savez(socle.dossier / "audio64_acp.npz", moyenne=moyenne, axes=axes)
    return {
        "morceaux_avec_audio": int(len(avec)),
        "part_de_variation": round(part, 4),
        "duree_s": round(time.perf_counter() - debut, 1),
    }


def audio_reduit(data: Path | None = None) -> np.ndarray:
    """Matrice `(n_morceaux, 64)` float16 mappée ; ligne nulle = pas d'audio."""
    from banc import cache

    return np.load(cache.dossier_cache(data) / "audio64.npy", mmap_mode="r")


def _entree(nom_decoupe: str, data: Path | None = None):
    """(visibles_indptr, visibles_indices) d'une découpe, ou du test."""
    from banc import cache

    if nom_decoupe == "test":
        socle = cache.charger(data)
        return np.asarray(socle.test_indptr), np.asarray(socle.test_indices)
    decoupe = cache.charger_decoupe(nom_decoupe, data)
    return np.asarray(decoupe.visibles_indptr), np.asarray(decoupe.visibles_indices)


def centres_audio(nom_decoupe: str, data: Path | None = None):
    """Par playlist : centre (unitaire) des vecteurs audio réduits de ses morceaux visibles,
    homogénéité (norme de la moyenne des vecteurs unitaires : 1 = tous pareils) et nombre de
    visibles qui ont un vecteur audio. Centre nul si aucun visible n'a d'audio."""
    reduit = audio_reduit(data)
    indptr, indices = _entree(nom_decoupe, data)
    n = len(indptr) - 1
    centres = np.zeros((n, reduit.shape[1]), dtype=np.float32)
    homogeneite = np.full(n, np.nan, dtype=np.float32)
    avec_audio = np.zeros(n, dtype=np.int16)
    for i in range(n):
        v = _unitaires(reduit[np.sort(indices[indptr[i] : indptr[i + 1]])])
        v = v[np.abs(v).sum(axis=1) > 0]
        avec_audio[i] = len(v)
        if len(v):
            moyenne = v.mean(axis=0)
            norme = float(np.linalg.norm(moyenne))
            homogeneite[i] = norme
            centres[i] = moyenne / max(norme, 1e-9)
    return centres, homogeneite, avec_audio


def cos_audio(nom_decoupe: str, playlist_idx, track_idx, data: Path | None = None) -> np.ndarray:
    """Cosinus entre le centre audio des visibles de chaque playlist et chaque morceau candidat.

    `playlist_idx` : ligne dans la découpe (ou dans le test) ; `track_idx` : entier de morceau.
    Un tableau float32 par couple ; NaN si le morceau ou la playlist n'a pas d'audio.
    Les centres d'une découpe sont calculés une fois puis gardés en mémoire.
    """
    cle = (nom_decoupe, str(data))
    if cle not in _CENTRES:
        _CENTRES[cle] = centres_audio(nom_decoupe, data)[0]
    centres = _CENTRES[cle]
    reduit = audio_reduit(data)
    playlist_idx, track_idx = np.asarray(playlist_idx), np.asarray(track_idx)
    resultat = np.full(len(track_idx), np.nan, dtype=np.float32)
    for depart in range(0, len(track_idx), 500_000):  # par lots : mémoire bornée
        tranche = slice(depart, depart + 500_000)
        morceaux = _unitaires(reduit[track_idx[tranche]])
        centre = centres[playlist_idx[tranche]]
        valeur = (morceaux * centre).sum(axis=1)
        absent = (np.abs(morceaux).sum(axis=1) == 0) | (np.abs(centre).sum(axis=1) == 0)
        valeur[absent] = np.nan
        resultat[tranche] = valeur
    return resultat


_CENTRES: dict = {}


def table_audio(nom_decoupe: str, data: Path | None = None):
    """Table polars par playlist : `playlist_idx`, `audio_homogeneite`, `audio_nb_visibles`."""
    import polars as pl

    _, homogeneite, avec_audio = centres_audio(nom_decoupe, data)
    return pl.DataFrame(
        {
            "playlist_idx": np.arange(len(homogeneite), dtype=np.int32),
            "audio_homogeneite": homogeneite,
            "audio_nb_visibles": avec_audio,
        }
    )


def ecrire_tables_audio(decoupes=("V", "B", "V2", "test"), data: Path | None = None) -> dict:
    """Écrit `audio_playlists_<decoupe>.parquet` dans le cache : une ligne par playlist, avec
    `playlist_idx`, `audio_homogeneite`, `audio_nb_visibles` et le centre audio `c00` à `c63`."""
    import polars as pl

    from banc import cache

    tailles = {}
    for nom in decoupes:
        centres, homogeneite, avec_audio = centres_audio(nom, data)
        colonnes = {
            "playlist_idx": np.arange(len(centres), dtype=np.int32),
            "audio_homogeneite": homogeneite,
            "audio_nb_visibles": avec_audio,
        }
        colonnes |= {f"c{j:02d}": centres[:, j] for j in range(centres.shape[1])}
        chemin = cache.dossier_cache(data) / f"audio_playlists_{nom}.parquet"
        pl.DataFrame(colonnes).write_parquet(chemin, compression="zstd")
        tailles[nom] = len(centres)
    return tailles


if __name__ == "__main__":
    quoi = sys.argv[1] if len(sys.argv) > 1 else ""
    if quoi == "recence":
        print(construire_recence())
    elif quoi == "audio":
        from banc import ressources

        with ressources.reserver(
            "lourd", 1.8, "audio réduit à 64 dimensions", "socle", attendre_s=3600, marge_go=0.4
        ):
            print(construire_audio())
    elif quoi == "annee":
        print(construire_annee())
    elif quoi == "tables":
        print(ecrire_tables_audio())
    else:
        print(__doc__)
