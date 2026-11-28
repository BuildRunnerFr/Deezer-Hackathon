"""Socle partagé du track 2 : toutes les données en entiers, dans `data/_cache/` (hors git).

À LIRE, ne pas recalculer. Les tableaux sont « mappés » : le fichier reste sur le disque et
Windows n'en charge que les pages lues, donc `charger()` est instantané et ne coûte presque
pas de mémoire.

    from banc import cache
    s = cache.charger()
    s.train_indptr, s.train_indices   # playlists d'entraînement, format CSR (voir plus bas)
    s.morceaux_de(12)                 # les morceaux (entiers) de la playlist n° 12, dans l'ordre
    s.matrice()                       # scipy.sparse playlists × morceaux, sans copie
    s.morceaux                        # table polars : ligne i = morceau d'entier i
    s.playlists                       # table polars : une ligne par playlist (titre, nb_tracks...)
    s.test, s.test_indptr, s.test_indices   # les 7 000 playlists à compléter, même format
    s.embeddings, s.echelles          # matrice int8 (n_morceaux × dimension) et ses échelles
    s.vecteurs([3, 8])                # vrais vecteurs (float32) = entiers × échelle
    s.song_ids[idx]                   # retour aux identifiants Deezer pour écrire le CSV
    v = cache.charger_decoupe("V")    # validation figée : parties visibles et masquées
    g = cache.charger_generateurs()   # ce que les générateurs ont le droit de voir en validation

Conventions
- Entier de morceau : 0 = le morceau présent dans le plus de playlists d'entraînement. Les
  `infos["n_morceaux_train"]` premiers entiers sont les morceaux vus à l'entraînement ; viennent
  ensuite les morceaux connus seulement par le test ou les métadonnées (jamais vus en playlist).
- Entier de playlist : l'ordre de lecture des fichiers d'entraînement (fichier, puis ligne).
- CSR : les morceaux de la playlist `i` sont `indices[indptr[i]:indptr[i + 1]]`, dans l'ordre de
  la playlist ; un morceau répété n'est gardé qu'à sa première position.
- -1 = valeur absente (artiste, album) ; `popularity_rank` 0 = sans classement (convention Deezer).

Construire (une seule session le fait) : `uv run python -m banc.cache` depuis `track2/`.
"""

import json
import os
import time
from dataclasses import dataclass
from functools import cached_property
from pathlib import Path

import numpy as np

from banc import donnees

VERSION = 1
NOMS_DECOUPES = ("B", "V", "V2")
ROLES = {"A": 0, "B": 1, "V": 2, "V2": 3, "pli": 4, "ecartee": -1}
LOT_PLAYLISTS = 50_000  # playlists lues à la fois (borne la mémoire de la construction)


# Tout ce qu'on dérive des données vit sur C: (disque rapide), pas sur E: (USB lent, 68 Mo/s) :
# cache, decoupe/v<N>, journal, verrous, candidats, soumissions. Toutes les sessions passent par
# cette constante. La variable d'environnement DEEZER_CACHE la remplace si elle existe.
RACINE = Path(os.environ.get("DEEZER_CACHE") or r"C:\Users\Adem\deezer-cache")


def _data_impose(data: Path | None = None) -> Path | None:
    """Un `data/` imposé : l'argument, sinon la variable `BANC_DATA` (tests, autre jeu de données).
    Dans ce cas tout ce qu'on dérive reste sous ce dossier ; sinon tout va dans `RACINE`."""
    if data:
        return Path(data)
    return Path(os.environ["BANC_DATA"]) if os.environ.get("BANC_DATA") else None


def dossier_cache(data: Path | None = None) -> Path:
    """`RACINE/cache`. Avec un `data/` imposé (argument ou `BANC_DATA`) : `data/_cache`."""
    impose = _data_impose(data)
    return impose / "_cache" if impose else RACINE / "cache"


def version_decoupe() -> int:
    """Numéro de la découpe en vigueur, lu dans `RACINE/decoupe/VERSION.txt`.

    Sur un cache neuf le fichier n'existe pas encore : il est créé à 1.
    """
    fichier = RACINE / "decoupe" / "VERSION.txt"
    if not fichier.exists():
        fichier.parent.mkdir(parents=True, exist_ok=True)
        fichier.write_text("1\n", encoding="utf-8")
    return int(fichier.read_text(encoding="utf-8").split()[0])


def dossier_decoupe(data: Path | None = None, version: int | None = None) -> Path:
    """`RACINE/decoupe/v<N>` (N lu dans `VERSION.txt`). `data/` imposé : `data/_cache/decoupe`."""
    impose = _data_impose(data)
    if impose:
        return impose / "_cache" / "decoupe"
    return RACINE / "decoupe" / f"v{version or version_decoupe()}"


def dossier_audio(data: Path | None = None) -> Path:
    """Les embeddings audio rangés pèsent 8,5 Go : ils restent à côté des données brutes (E:)."""
    return (_data_impose(data) or donnees.dossier_data()) / "_cache"


def dossier_derive(nom: str) -> Path:
    """Dossier `journal`, `verrous`, `candidats` ou `soumissions` : `RACINE/<nom>`, ou
    `data/_<nom>` quand un `data/` est imposé par `BANC_DATA`."""
    impose = _data_impose()
    return impose / f"_{nom}" if impose else RACINE / nom


def _mappe(chemin: Path) -> np.ndarray:
    return np.load(chemin, mmap_mode="r")


# --------------------------------------------------------------------------------------
# Lecture
# --------------------------------------------------------------------------------------


@dataclass
class Socle:
    """Les données du défi en entiers. Voir la documentation du module."""

    dossier: Path
    infos: dict  # contenu de socle.json : tailles, dimension, durée et mémoire de construction
    dossier_audio: Path  # embeddings audio (trop gros pour C:), à côté des données brutes
    train_indptr: np.ndarray
    train_indices: np.ndarray
    test_indptr: np.ndarray
    test_indices: np.ndarray

    @property
    def n_playlists(self) -> int:
        return len(self.train_indptr) - 1

    @property
    def n_morceaux(self) -> int:
        return self.infos["n_morceaux"]

    @property
    def n_morceaux_train(self) -> int:
        return self.infos["n_morceaux_train"]

    def morceaux_de(self, playlist: int) -> np.ndarray:
        return self.train_indices[self.train_indptr[playlist] : self.train_indptr[playlist + 1]]

    def matrice(self, indptr: np.ndarray | None = None, indices: np.ndarray | None = None):
        """Matrice creuse playlists × morceaux (1 si présent). Par défaut : l'entraînement entier.

        ATTENTION aux fuites : pour valider, passer par `charger_generateurs().matrice()`.
        """
        from scipy import sparse

        indptr = self.train_indptr if indptr is None else indptr
        indices = self.train_indices if indices is None else indices
        valeurs = np.ones(len(indices), dtype=np.float32)
        return sparse.csr_matrix(
            (valeurs, indices, indptr), shape=(len(indptr) - 1, self.n_morceaux), copy=False
        )

    @cached_property
    def morceaux(self):
        """Table polars, ligne i = morceau i : song_id, nb_playlists, artiste, album,
        popularity_rank, a_embedding, a_audio, a_metadonnees."""
        import polars as pl

        return pl.read_parquet(self.dossier / "morceaux.parquet")

    @cached_property
    def textes(self):
        """Table polars, ligne i = morceau i : song_title, artist_name, album_title."""
        import polars as pl

        return pl.read_parquet(self.dossier / "morceaux_textes.parquet")

    @cached_property
    def oeuvres(self):
        """Table polars, ligne i = morceau i : oeuvre (int32), enr (même enregistrement),
        principale (version la plus fréquente de l'œuvre), nb_versions, part_test (part de la
        version dans son œuvre, sur tout le train), part_validation (sur la vue des générateurs).
        Voir `banc.oeuvres`."""
        import polars as pl

        return pl.read_parquet(self.dossier / "oeuvres.parquet")

    @cached_property
    def annee(self):
        """Table polars, ligne i = morceau i : epoque_validation, epoque_test (float32, année
        décimale estimée pour tout le catalogue : celle à utiliser), et l'estimation simple
        annee_validation, annee_test (int16, -1 = inconnue) avec directe_validation,
        directe_test (faux = héritée de l'album). Voir `banc.signaux`."""
        import polars as pl

        return pl.read_parquet(self.dossier / "annee.parquet")

    @cached_property
    def recence(self):
        """Table polars, ligne i = morceau i : recence_validation, recence_test (0 = vieux
        succès, 1 = sortie récente très écoutée, NaN = inconnu). Voir `banc.signaux`."""
        import polars as pl

        return pl.read_parquet(self.dossier / "recence.parquet")

    @cached_property
    def playlists(self):
        """Table polars, ligne i = playlist d'entraînement i : playlist_id, title, nb_tracks,
        nb_distinct_artists, nb_distinct_albums, nb_favorites, longueur (morceaux distincts)."""
        import polars as pl

        return pl.read_parquet(self.dossier / "playlists_train.parquet")

    @cached_property
    def test(self):
        """Table polars, ligne i = playlist de test i : playlist_id, title, scenario, nb_fournis."""
        import polars as pl

        return pl.read_parquet(self.dossier / "test.parquet")

    @cached_property
    def song_ids(self) -> np.ndarray:
        """Identifiant Deezer de chaque entier de morceau (tableau de chaînes Python).

        Coûte environ 100 octets par morceau en mémoire : pour quelques morceaux, préférer
        `ids_de`.
        """
        return self.morceaux["song_id"].to_numpy()

    def ids_de(self, entiers) -> list[str]:
        """Identifiants Deezer des entiers donnés (pour écrire le CSV de soumission)."""
        return self.morceaux["song_id"].gather(np.asarray(entiers).ravel()).to_list()

    def entiers_de(self, song_ids) -> np.ndarray:
        """Entiers des identifiants Deezer donnés (-1 si inconnu)."""
        import pyarrow as pa
        import pyarrow.compute as pc

        connus = self.morceaux["song_id"].to_arrow()
        codes = pc.index_in(pa.array(list(song_ids), type=connus.type), value_set=connus)
        return pc.fill_null(codes, -1).to_numpy().astype(np.int32)

    @cached_property
    def controles(self) -> dict:
        """Playlists de contrôle des organisateurs, hors score et hors entraînement :
        `train_ids`, `train_indptr`, `train_indices` (512 playlists de 3 morceaux) et
        `test_ids`, `test_indptr`, `test_indices` (128 playlists d'un morceau)."""
        with np.load(self.dossier / "controles.npz") as fichier:
            return dict(fichier)

    @cached_property
    def embeddings(self) -> np.ndarray:
        """Embeddings collaboratifs, int8, `(n_morceaux, dimension)` ; ligne nulle = absent."""
        return _mappe(self.dossier / "emb_collab.npy")

    @cached_property
    def echelles(self) -> np.ndarray:
        """Échelle de chaque embedding collaboratif (float32) ; 0 = pas d'embedding."""
        return _mappe(self.dossier / "emb_collab_echelle.npy")

    def vecteurs(self, morceaux) -> np.ndarray:
        """Vrais vecteurs collaboratifs (float32) des morceaux demandés : entiers × échelle."""
        morceaux = np.asarray(morceaux)
        return self.embeddings[morceaux].astype(np.float32) * self.echelles[morceaux][:, None]

    @cached_property
    def audio(self) -> np.ndarray | None:
        """Embeddings audio int8, `(n_lignes, 1024)`, dans l'ordre des fichiers d'origine (PAS
        aligné sur les morceaux : passer par `audio_ligne` ou `vecteurs_audio`). None si absent."""
        chemin = self.dossier_audio / "emb_audio.npy"
        return _mappe(chemin) if chemin.exists() else None

    @cached_property
    def audio_echelles(self) -> np.ndarray | None:
        """Échelle de chaque ligne de `audio` (float32)."""
        chemin = self.dossier_audio / "emb_audio_echelle.npy"
        return _mappe(chemin) if chemin.exists() else None

    @cached_property
    def audio_ligne(self) -> np.ndarray | None:
        """Pour chaque entier de morceau, sa ligne dans `audio` (-1 = pas d'audio)."""
        chemin = self.dossier_audio / "emb_audio_ligne.npy"
        return _mappe(chemin) if chemin.exists() else None

    def vecteurs_audio(self, morceaux) -> np.ndarray:
        """Vrais vecteurs audio (float32) des morceaux demandés ; ligne nulle si pas d'audio."""
        lignes = np.asarray(self.audio_ligne)[np.asarray(morceaux)]
        resultat = np.zeros((len(lignes), self.audio.shape[1]), dtype=np.float32)
        presents = np.flatnonzero(lignes >= 0)
        ordre = presents[np.argsort(lignes[presents])]  # lecture dans l'ordre du fichier
        for i in ordre:
            resultat[i] = self.audio[lignes[i]] * self.audio_echelles[lignes[i]]
        return resultat


def charger(data: Path | None = None) -> Socle:
    """Ouvre le socle (instantané : rien n'est copié en mémoire)."""
    dossier = dossier_cache(data)
    if not (dossier / "socle.json").exists():
        raise FileNotFoundError(
            f"Socle absent de {dossier} : lancer `uv run python -m banc.cache` depuis track2/."
        )
    infos = json.loads((dossier / "socle.json").read_text(encoding="utf-8"))
    return Socle(
        dossier,
        infos,
        dossier_audio(data),
        _mappe(dossier / "train_indptr.npy"),
        _mappe(dossier / "train_indices.npy"),
        _mappe(dossier / "test_indptr.npy"),
        _mappe(dossier / "test_indices.npy"),
    )


@dataclass
class Decoupe:
    """Un jeu de validation figé (B, V ou V2). Ligne i = une playlist masquée.

    `lignes[i]` : son entier de playlist d'entraînement ; `scenario[i]` : nom du scénario ;
    `titre[i]` : son titre, ou None si le scénario n'en donne pas ; visibles et masqués en CSR.
    Les lignes sont triées comme le fichier de test : par nombre d'albums distincts croissant.
    """

    nom: str
    lignes: np.ndarray
    playlist_id: np.ndarray
    scenario: np.ndarray
    titre: np.ndarray
    visibles_indptr: np.ndarray
    visibles_indices: np.ndarray
    masques_indptr: np.ndarray
    masques_indices: np.ndarray

    def __len__(self) -> int:
        return len(self.lignes)

    @property
    def rang_relatif(self) -> np.ndarray:
        """Place de chaque ligne dans le jeu, entre 0 et 1. Les lignes sont triées comme le
        fichier de test (nombre d'albums distincts croissant) : pour le test, la même valeur
        se calcule par `(numéro de ligne + 0,5) / 7 000`."""
        return (np.arange(len(self.lignes)) + 0.5) / len(self.lignes)

    def visibles(self, i: int) -> np.ndarray:
        return self.visibles_indices[self.visibles_indptr[i] : self.visibles_indptr[i + 1]]

    def masques(self, i: int) -> np.ndarray:
        return self.masques_indices[self.masques_indptr[i] : self.masques_indptr[i + 1]]


def charger_decoupe(nom: str, data: Path | None = None, version: int | None = None) -> Decoupe:
    """Charge B (reclasseur), V (réglages), V2 (contrôle final, à ne regarder qu'à la fin) ou
    un pli supplémentaire du reclasseur (« B2a », « B2b »... : voir `masquage.figer_plis`)."""
    import polars as pl

    dossier = dossier_decoupe(data, version)
    if nom not in NOMS_DECOUPES and not (dossier / f"{nom}.parquet").exists():
        raise ValueError(
            f"Découpe inconnue : {nom!r} (attendu : {NOMS_DECOUPES}, ou un pli écrit par "
            "`python -m banc.masquage --decoupe B2`)"
        )
    table = pl.read_parquet(dossier / f"{nom}.parquet")
    return Decoupe(
        nom,
        table["ligne"].to_numpy(),
        table["playlist_id"].to_numpy(),
        table["scenario"].to_numpy(),
        table["titre"].to_numpy(),
        _mappe(dossier / f"{nom}_visibles_indptr.npy"),
        _mappe(dossier / f"{nom}_visibles_indices.npy"),
        _mappe(dossier / f"{nom}_masques_indptr.npy"),
        _mappe(dossier / f"{nom}_masques_indices.npy"),
    )


@dataclass
class Generateurs:
    """Ce que les générateurs peuvent voir pendant la validation, sans fuite.

    Même nombre de lignes que l'entraînement : les playlists de A sont entières, celles de B, V
    et V2 sont réduites à leur partie visible, les playlists écartées sont vides.
    `role[i]` : 0 = A, 1 = B, 2 = V, 3 = V2, -1 = écartée (voir `cache.ROLES`).
    `titre_visible[i]` : faux quand le titre est caché par le scénario (ne pas l'apprendre).
    """

    indptr: np.ndarray
    indices: np.ndarray
    role: np.ndarray
    titre_visible: np.ndarray
    n_morceaux: int

    def matrice(self):
        from scipy import sparse

        valeurs = np.ones(len(self.indices), dtype=np.float32)
        forme = (len(self.indptr) - 1, self.n_morceaux)
        return sparse.csr_matrix((valeurs, self.indices, self.indptr), shape=forme, copy=False)

    def nb_playlists_par_morceau(self) -> np.ndarray:
        """Fréquence de chaque morceau dans ce que les générateurs voient."""
        return np.bincount(self.indices, minlength=self.n_morceaux)


def charger_generateurs(
    data: Path | None = None, version: int | None = None, decoupe: str | None = None
) -> Generateurs:
    """Ce que les sources ont le droit de lire pour une découpe de validation.

    `decoupe` absent, « B », « V » ou « V2 » : la vue commune (A entier + parties visibles de B,
    V, V2). Un pli (« B2a »...) : SA vue, tout l'entraînement moins les seuls morceaux cachés de
    ce pli, construite à la demande (2 à 5 s) puis gardée en mémoire. Les lignes du pli y ont le
    rôle `ROLES["pli"]`, toutes les autres le rôle 0 (entières).
    """
    if decoupe is not None and decoupe not in NOMS_DECOUPES:
        return _vue_d_un_pli(decoupe, data, version)
    dossier = dossier_decoupe(data, version)
    infos = json.loads((dossier_cache(data) / "socle.json").read_text(encoding="utf-8"))
    return Generateurs(
        _mappe(dossier / "generateurs_indptr.npy"),
        _mappe(dossier / "generateurs_indices.npy"),
        _mappe(dossier / "role.npy"),
        _mappe(dossier / "titre_visible.npy"),
        infos["n_morceaux"],
    )


_VUES_DES_PLIS: dict = {}


def _vue_d_un_pli(nom: str, data: Path | None = None, version: int | None = None) -> Generateurs:
    cle = (
        str(_data_impose(data)),
        version or (None if _data_impose(data) else version_decoupe()),
        nom,
    )
    if cle in _VUES_DES_PLIS:
        return _VUES_DES_PLIS[cle]
    socle = charger(data)
    pli = charger_decoupe(nom, data, version)
    indptr = np.asarray(socle.train_indptr)
    indices = np.asarray(socle.train_indices)
    visibles_indptr, visibles = np.asarray(pli.visibles_indptr), np.asarray(pli.visibles_indices)
    garde = np.ones(len(indices), dtype=bool)
    for k, ligne in enumerate(np.asarray(pli.lignes)):
        debut, fin = int(indptr[ligne]), int(indptr[ligne + 1])
        # Morceaux distincts dans une playlist : garder ceux qui sont visibles, dans leur ordre.
        garde[debut:fin] = np.isin(
            indices[debut:fin], visibles[visibles_indptr[k] : visibles_indptr[k + 1]]
        )
    longueurs = np.diff(indptr).copy()
    longueurs[pli.lignes] = np.diff(visibles_indptr)
    nouvel_indptr = np.concatenate([[0], np.cumsum(longueurs)]).astype(indptr.dtype)
    role = np.zeros(len(longueurs), dtype=np.int8)
    role[pli.lignes] = ROLES["pli"]
    titre_visible = np.ones(len(longueurs), dtype=bool)
    titre_visible[pli.lignes] = np.array([t is not None for t in pli.titre])
    vue = Generateurs(nouvel_indptr, indices[garde], role, titre_visible, socle.n_morceaux)
    _VUES_DES_PLIS.clear()  # une vue à la fois en mémoire (250 Mo)
    _VUES_DES_PLIS[cle] = vue
    return vue


def plis(prefixe: str = "B2", data: Path | None = None, version: int | None = None) -> list[str]:
    """Noms des plis écrits sous ce préfixe (lus dans `<prefixe>.json`), [] s'il n'y en a pas."""
    chemin = dossier_decoupe(data, version) / f"{prefixe}.json"
    if not chemin.exists():
        return []
    return json.loads(chemin.read_text(encoding="utf-8"))["plis"]


# --------------------------------------------------------------------------------------
# Construction
# --------------------------------------------------------------------------------------


def _connexion(dossier: Path, memoire_go: float = 2.0):
    """Base DuckDB de travail sur disque (supprimée à la fin) : les jointures ne saturent pas."""
    import duckdb

    temporaire = dossier / "_tmp"
    temporaire.mkdir(parents=True, exist_ok=True)
    for reste in temporaire.glob("travail.duckdb*"):
        reste.unlink()
    con = duckdb.connect((temporaire / "travail.duckdb").as_posix())
    con.execute(f"SET memory_limit='{memoire_go}GB'").fetchall()
    con.execute(f"SET temp_directory='{temporaire.as_posix()}'").fetchall()
    con.execute("SET threads=4").fetchall()
    return con


def _liste_sql(chemins: list[str]) -> str:
    return "[" + ", ".join("'" + c.replace("'", "''") + "'" for c in chemins) + "]"


def _dedoublonner(lignes: np.ndarray, morceaux: np.ndarray, n_morceaux: int):
    """Garde la première position de chaque morceau dans chaque playlist (ordre conservé)."""
    cles = lignes.astype(np.int64) * n_morceaux + morceaux
    _, premiers = np.unique(cles, return_index=True)
    if len(premiers) == len(cles):
        return lignes, morceaux
    premiers.sort()
    return lignes[premiers], morceaux[premiers]


def _encoder_playlists(chemins, gardees_par_fichier, tous_les_ids, total_lignes):
    """Lit la colonne `tracks` par lots et la convertit en entiers provisoires (ordre des ids).

    Renvoie (longueurs par playlist gardée, entiers concaténés, nombre de répétitions retirées).
    """
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    n_ids = len(tous_les_ids)
    indices = np.empty(total_lignes, dtype=np.int32)
    longueurs = []
    ecrit = 0
    for chemin in chemins:
        gardees = gardees_par_fichier[chemin]  # booléen par ligne du fichier
        debut = 0
        fichier = pq.ParquetFile(chemin)
        for lot in fichier.iter_batches(batch_size=LOT_PLAYLISTS, columns=["tracks"]):
            masque = gardees[debut : debut + lot.num_rows]
            debut += lot.num_rows
            listes = lot.column(0).filter(pa.array(masque))
            if len(listes) == 0:
                continue
            tailles = pc.fill_null(pc.list_value_length(listes), 0).to_numpy().astype(np.int64)
            codes = pc.index_in(listes.flatten(), value_set=tous_les_ids)
            morceaux = codes.to_numpy(zero_copy_only=False).astype(np.int32)
            lignes = np.repeat(np.arange(len(tailles), dtype=np.int64), tailles)
            lignes, morceaux = _dedoublonner(lignes, morceaux, n_ids)
            longueurs.append(np.bincount(lignes, minlength=len(tailles)))
            indices[ecrit : ecrit + len(morceaux)] = morceaux
            ecrit += len(morceaux)
    longueurs = np.concatenate(longueurs) if longueurs else np.zeros(0, dtype=np.int64)
    return longueurs, indices[:ecrit], total_lignes - ecrit


def _sauver(chemin: Path, tableau: np.ndarray) -> None:
    """Écrit un tableau, sauf si le fichier contient déjà exactement la même chose.

    Sous Windows on ne peut pas remplacer un fichier qu'une autre session a ouvert en mappé :
    ne pas toucher aux fichiers inchangés permet de reconstruire le socle sans gêner personne.
    """
    if chemin.exists():
        ancien = np.load(chemin, mmap_mode="r")
        if ancien.shape == tableau.shape and ancien.dtype == tableau.dtype:
            if np.array_equal(ancien, tableau):
                return
        del ancien
    np.save(chemin, tableau)


def _vers_indptr(longueurs: np.ndarray) -> np.ndarray:
    indptr = np.zeros(len(longueurs) + 1, dtype=np.int64)
    np.cumsum(longueurs, out=indptr[1:])
    return indptr.astype(np.int32) if indptr[-1] < 2**31 else indptr


def _gros_lots(fichier, colonnes: list[str], taille: int):
    """Regroupe les groupes de lignes d'un fichier Parquet en lots d'environ `taille` lignes."""
    import pyarrow as pa

    attente, lignes = [], 0
    for groupe in range(fichier.num_row_groups):
        table = fichier.read_row_group(groupe, columns=colonnes)
        attente.append(table)
        lignes += len(table)
        if lignes >= taille:
            yield from pa.concat_tables(attente).combine_chunks().to_batches()
            attente, lignes = [], 0
    if attente:
        yield from pa.concat_tables(attente).combine_chunks().to_batches()


def _ecrire_embeddings(chemins, colonne, colonne_echelle, tous_les_ids, rang, sortie, sortie_ech):
    """Range des embeddings (listes d'entiers) dans une matrice int8 alignée sur les morceaux.

    `rang[code provisoire]` = entier final du morceau. Les morceaux absents de `tous_les_ids`
    sont ignorés. Renvoie (dimension, nombre de vecteurs écrits).
    """
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    matrice = echelles = None
    nombre = 0
    for chemin in chemins:
        fichier = pq.ParquetFile(chemin)
        colonnes = ["song_id", colonne, colonne_echelle]
        # Par gros lots : chaque appel à `index_in` reconstruit sa table de recherche (8 M
        # d'identifiants, 2 à 3 s), il faut donc peu d'appels.
        for lot in _gros_lots(fichier, colonnes, 400_000):
            codes = pc.index_in(lot.column("song_id"), value_set=tous_les_ids)
            # Sans embedding = liste vide (ou nulle) : ces lignes sont écartées.
            tailles = pc.fill_null(pc.list_value_length(lot.column(colonne)), 0)
            garde = pc.and_(pc.is_valid(codes), pc.greater(tailles, 0))
            lot, codes = lot.filter(garde), codes.filter(garde)
            if lot.num_rows == 0:
                continue
            valeurs = lot.column(colonne).flatten().to_numpy(zero_copy_only=False)
            dimension = len(valeurs) // lot.num_rows
            if matrice is None:
                matrice = np.lib.format.open_memmap(
                    sortie, mode="w+", dtype=np.int8, shape=(len(rang), dimension)
                )
                echelles = np.zeros(len(rang), dtype=np.float32)
            if len(valeurs) != lot.num_rows * matrice.shape[1]:
                raise ValueError(f"Embeddings de dimension variable dans {chemin}")
            if valeurs.min() < -128 or valeurs.max() > 127:
                raise ValueError(f"Embedding hors de l'intervalle int8 dans {chemin}")
            cibles = rang[codes.to_numpy(zero_copy_only=False)]
            matrice[cibles] = valeurs.reshape(lot.num_rows, dimension).astype(np.int8)
            echelle = lot.column(colonne_echelle).to_numpy(zero_copy_only=False)
            echelles[cibles] = np.nan_to_num(echelle.astype(np.float32))
            nombre += lot.num_rows
    if matrice is None:
        return 0, 0
    matrice.flush()
    dimension = matrice.shape[1]
    del matrice
    np.save(sortie_ech, echelles)
    return dimension, nombre


def _fusionner_ids(connus, nouveaux):
    """Ajoute des `song_id` (tableau Arrow) à l'ensemble des identifiants déjà connus."""
    import pyarrow as pa
    import pyarrow.compute as pc

    return pc.unique(pa.concat_arrays([connus, pc.unique(nouveaux.drop_null())]))


def _lire_petit(chemins, tous_les_ids, rang):
    """Lit un petit fichier de playlists : (identifiants, titres, longueurs, entiers)."""
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    table = pa.concat_tables(
        [pq.read_table(c, columns=["playlist_id", "title", "tracks"]) for c in chemins]
    )
    listes = table["tracks"].combine_chunks()
    longueurs = pc.fill_null(pc.list_value_length(listes), 0).to_numpy().astype(np.int64)
    codes = pc.index_in(listes.flatten(), value_set=tous_les_ids).to_numpy(zero_copy_only=False)
    return table["playlist_id"].to_pylist(), table["title"].to_pylist(), longueurs, rang[codes]


def _ecrire_audio(chemins, ids_connus, rang, dossier: Path):
    """Range les embeddings audio dans l'ordre de leurs fichiers (écriture séquentielle).

    La matrice fait 1 024 colonnes : alignée sur les 8,3 M de morceaux, il faudrait écrire
    8,5 Go dans le désordre. On écrit donc `emb_audio.npy` ligne après ligne, et
    `emb_audio_ligne.npy` dit, pour chaque entier de morceau, sa ligne dans cette matrice
    (-1 = pas d'audio). `rang[code dans ids_connus]` = entier du morceau.
    Renvoie (dimension, nombre de vecteurs, lignes par morceau).
    """
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    # 1re passe, légère : l'entier de morceau de chaque ligne (un seul `index_in` par fichier).
    cibles, total = [], 0
    for chemin in chemins:
        codes = pc.index_in(
            pq.read_table(chemin, columns=["song_id"])["song_id"], value_set=ids_connus
        )
        codes = pc.fill_null(codes, -1).to_numpy()
        cibles.append(np.where(codes >= 0, rang[np.maximum(codes, 0)], -1).astype(np.int32))
        total += len(codes)
    # 2e passe : les vecteurs, groupe de lignes par groupe de lignes, dans l'ordre.
    ligne_par_morceau = np.full(len(rang), -1, dtype=np.int32)
    echelles = np.zeros(total, dtype=np.float32)
    matrice = None
    ligne = nombre = 0
    for chemin, cibles_fichier in zip(chemins, cibles, strict=True):
        fichier = pq.ParquetFile(chemin)
        debut = 0
        for groupe in range(fichier.num_row_groups):
            lot = fichier.read_row_group(
                groupe, columns=["audio_embedding", "audio_embedding_scale"]
            )
            vecteurs = lot["audio_embedding"].combine_chunks()
            tailles = pc.fill_null(pc.list_value_length(vecteurs), 0).to_numpy()
            morceaux = cibles_fichier[debut : debut + len(tailles)]
            debut += len(tailles)
            garde = (tailles > 0) & (morceaux >= 0)
            if garde.any():
                dimension = int(tailles[garde][0])
                if matrice is None:
                    matrice = np.lib.format.open_memmap(
                        dossier / "emb_audio.npy",
                        mode="w+",
                        dtype=np.int8,
                        shape=(total, dimension),
                    )
                if not (tailles[garde] == matrice.shape[1]).all():
                    raise ValueError(f"Embeddings audio de dimension variable dans {chemin}")
                valeurs = vecteurs.flatten().to_numpy(zero_copy_only=False)
                if valeurs.min() < -128 or valeurs.max() > 127:
                    raise ValueError(f"Embedding audio hors de l'intervalle int8 dans {chemin}")
                pleines = np.flatnonzero(tailles > 0)  # lignes du lot qui portent un vecteur
                bloc = valeurs.reshape(len(pleines), matrice.shape[1]).astype(np.int8)
                utiles = garde[pleines]
                n = int(utiles.sum())
                matrice[ligne : ligne + n] = bloc[utiles]
                echelle = lot["audio_embedding_scale"].to_numpy(zero_copy_only=False)
                echelles[ligne : ligne + n] = np.nan_to_num(echelle[garde].astype(np.float32))
                ligne_par_morceau[morceaux[garde]] = np.arange(ligne, ligne + n, dtype=np.int32)
                ligne += n
                nombre += n
    if matrice is None:
        return 0, 0, ligne_par_morceau
    matrice.flush()
    dimension = matrice.shape[1]
    del matrice
    np.save(dossier / "emb_audio_echelle.npy", echelles)
    np.save(dossier / "emb_audio_ligne.npy", ligne_par_morceau)
    return dimension, nombre, ligne_par_morceau


def nom_scenario(avec_titre: bool, nb_fournis: int) -> str:
    """Nom du scénario d'une playlist de test d'après ce qu'elle fournit."""
    from banc.masquage import SCENARIOS

    for scenario in SCENARIOS:
        if scenario.avec_titre == avec_titre and scenario.nb_visibles == nb_fournis:
            return scenario.nom
    return "inconnu"


def _fichiers_ou_rien(motif: str, data: Path) -> list[str]:
    try:
        return donnees.fichiers(motif, data)
    except FileNotFoundError:
        return []


def _ecrire_table(con, requete: str, chemin: Path, n_attendu: int | None = None) -> int:
    """Écrit le résultat d'une requête triée sur `idx` ; vérifie que la ligne i porte idx = i."""
    import pyarrow.parquet as pq

    table = con.sql(requete).to_arrow_table()
    idx = table["idx"].to_numpy()
    if n_attendu is not None and len(idx) != n_attendu:
        raise ValueError(f"{chemin.name} : {len(idx)} lignes au lieu de {n_attendu}")
    if not (idx == np.arange(len(idx))).all():
        raise ValueError(f"{chemin.name} : lignes mal alignées sur les entiers")
    pq.write_table(table.drop_columns(["idx"]), chemin, compression="zstd")
    return len(idx)


def construire(
    data: Path | None = None,
    avec_audio: bool = True,
    avec_metadonnees: bool = True,
    dire=print,
) -> dict:
    """Construit tout le socle dans `data/_cache/`. Reste sous 10 Go de mémoire vive.

    Étapes : inventaire des playlists valides, liste de tous les morceaux, conversion des
    playlists en entiers, classement des morceaux par fréquence, embeddings, tables, test.
    Les métadonnées et l'audio sont facultatifs : sans eux, le socle ne contient que les
    playlists (les entiers des morceaux vus à l'entraînement ne changent pas quand on
    reconstruit ensuite avec les métadonnées).
    """
    import polars as pl
    import pyarrow as pa
    import pyarrow.compute as pc
    import pyarrow.parquet as pq

    from banc.journal import memoire_max_mo

    debut = time.perf_counter()
    dossier = dossier_cache(data)
    audio_ici = dossier_audio(data)
    data = Path(data) if data else donnees.dossier_data()
    dossier.mkdir(parents=True, exist_ok=True)
    train = donnees.fichiers(donnees.MOTIF_TRAIN, data)
    test = donnees.fichiers(donnees.MOTIF_TEST, data)
    meta = _fichiers_ou_rien(donnees.MOTIF_METADONNEES, data) if avec_metadonnees else []
    audio = _fichiers_ou_rien(donnees.MOTIF_AUDIO, data) if avec_audio else []
    for chemin in [*train, *test, *meta, *audio]:
        pq.ParquetFile(chemin)  # un fichier en cours de téléchargement fait échouer ici, tôt

    def etape(message):
        dire(f"[{time.perf_counter() - debut:6.0f} s, pic {memoire_max_mo():5.0f} Mo] {message}")

    # 1. Une seule lecture du train : table des playlists (sans les morceaux) et tous les
    #    song_id. On écarte les identifiants vides, les doublons d'identifiant (on garde la
    #    première ligne lue) et les listes vides.
    etape("inventaire des playlists et liste de tous les morceaux")
    tous_les_ids = pa.array([], type=pa.string())
    morceaux_lus = []
    for chemin in train:
        ligne = 0
        # Par petits lots : un fichier entier (11 M d'identifiants) coûterait 2 Go d'un coup.
        nouveaux = []  # identifiants distincts de chaque lot ; fusion une fois par fichier
        for lot in pq.ParquetFile(chemin).iter_batches(batch_size=40_000):
            listes = lot.column("tracks")
            nouveaux.append(pc.unique(listes.flatten()))
            morceau = pl.from_arrow(lot.drop_columns(["tracks"])).with_columns(
                pl.Series("nb_lignes", pc.fill_null(pc.list_value_length(listes), 0).to_numpy()),
                pl.lit(chemin).alias("fichier"),
                pl.arange(ligne, ligne + lot.num_rows, eager=True).alias("ligne_fichier"),
            )
            morceaux_lus.append(morceau)
            ligne += lot.num_rows
            del lot, listes
        tous_les_ids = _fusionner_ids(tous_les_ids, pa.concat_arrays(nouveaux))
        del nouveaux
        pa.default_memory_pool().release_unused()
    inventaire = pl.concat(morceaux_lus)
    del morceaux_lus
    valide = (
        pl.col("playlist_id").is_not_null()
        & (pl.col("playlist_id") != "")
        & pl.col("playlist_id").is_first_distinct()
        & (pl.col("nb_lignes") > 0)
    )
    inventaire = inventaire.with_columns(valide.alias("gardee"))
    gardees_par_fichier = {
        chemin: inventaire.filter(pl.col("fichier") == chemin)["gardee"].to_numpy()
        for chemin in train
    }
    playlists = inventaire.filter("gardee").drop("gardee")
    n_lues, n_playlists = len(inventaire), len(playlists)
    total_lignes = int(playlists["nb_lignes"].sum())
    del inventaire

    # 2. Morceaux connus seulement du test, des contrôles ou des métadonnées ; popularité.
    controles = {
        "train": _fichiers_ou_rien(donnees.MOTIF_CONTROLES_TRAIN, data),
        "test": _fichiers_ou_rien(donnees.MOTIF_CONTROLES, data),
    }
    ids_petits = []  # morceaux du test et des contrôles
    for chemin in [*test, *controles["train"], *controles["test"]]:
        listes = pq.read_table(chemin, columns=["tracks"])["tracks"].combine_chunks()
        ids_petits.append(pc.unique(listes.flatten()))
        tous_les_ids = _fusionner_ids(tous_les_ids, listes.flatten())
    rangs_lus = []  # (identifiants, popularity_rank) des métadonnées, fichier par fichier
    for chemin in meta:
        table = pq.read_table(chemin, columns=["song_id", "popularity_rank"])
        table = table.filter(pc.is_valid(table["song_id"]))
        identifiants = table["song_id"].combine_chunks()
        tous_les_ids = _fusionner_ids(tous_les_ids, identifiants)
        rangs = pc.fill_null(table["popularity_rank"], 0).to_numpy().astype(np.int32)
        rangs_lus.append((identifiants, rangs))
        del table
    tous_les_ids = tous_les_ids.take(pc.sort_indices(tous_les_ids))
    n_morceaux = len(tous_les_ids)
    popularite = np.zeros(n_morceaux, dtype=np.int64)
    for identifiants, rangs in rangs_lus:
        codes = pc.index_in(identifiants, value_set=tous_les_ids).to_numpy()
        np.maximum.at(popularite, codes, rangs)
    del rangs_lus

    # 3. Playlists en entiers provisoires, puis classement des morceaux.
    etape(f"{n_playlists} playlists gardées sur {n_lues}, {n_morceaux} morceaux ; conversion")
    longueurs, indices, repetitions = _encoder_playlists(
        train, gardees_par_fichier, tous_les_ids, total_lignes
    )
    nb_playlists = np.bincount(indices, minlength=n_morceaux)
    # Ordre final, en trois rangs : (0) morceaux vus à l'entraînement, par fréquence décroissante
    # puis identifiant ; (1) morceaux du test ou des contrôles jamais vus à l'entraînement, par
    # identifiant ; (2) morceaux connus des seules métadonnées, par popularité décroissante.
    # Les rangs 0 et 1 ne dépendent pas des métadonnées : leurs entiers sont définitifs.
    etage = np.full(n_morceaux, 2, dtype=np.int8)
    etage[pc.index_in(pa.concat_arrays(ids_petits), value_set=tous_les_ids).to_numpy()] = 1
    etage[nb_playlists > 0] = 0
    hors_train = np.where(etage == 2, -popularite, 0)
    ordre = np.lexsort((np.arange(n_morceaux), hors_train, etage, -nb_playlists))
    rang = np.empty(n_morceaux, dtype=np.int32)
    rang[ordre] = np.arange(n_morceaux, dtype=np.int32)
    n_morceaux_train = int((nb_playlists > 0).sum())
    _sauver(dossier / "train_indices.npy", rang[indices])
    _sauver(dossier / "train_indptr.npy", _vers_indptr(longueurs))
    del indices, popularite, hors_train

    # 4. Embeddings collaboratifs (et audio) en matrices int8 alignées sur les entiers de morceaux.
    dimension = n_embeddings = dimension_audio = n_audio = 0
    a_audio = np.zeros(n_morceaux, dtype=bool)
    if meta:
        etape("embeddings collaboratifs")
        dimension, n_embeddings = _ecrire_embeddings(
            meta,
            "collaborative_embedding",
            "collaborative_embedding_scale",
            tous_les_ids,
            rang,
            dossier / "emb_collab.npy",
            dossier / "emb_collab_echelle.npy",
        )
    if audio:
        etape("embeddings audio")
        dimension_audio, n_audio, lignes_audio = _ecrire_audio(audio, tous_les_ids, rang, audio_ici)
        a_audio = lignes_audio >= 0

    # 5. Tables des morceaux, artistes, albums : jointures faites par DuckDB, sur disque.
    etape("tables des morceaux, des artistes et des albums")
    ids = pa.table(  # noqa: F841 : lue par DuckDB sous le nom « ids »
        {
            "song_id": tous_les_ids.take(pa.array(ordre)),
            "idx": np.arange(n_morceaux, dtype=np.int32),
            "nb_playlists": nb_playlists[ordre].astype(np.int32),
            "a_audio": a_audio,
        }
    )
    con = _connexion(dossier)
    con.register("ids", ids)
    colonnes_m = """i.idx, i.nb_playlists, x.artist_id, x.album_id, x.song_title, x.artist_name,
                    x.album_title, coalesce(x.popularity_rank, 0) AS popularity_rank,
                    (coalesce(len(x.collaborative_embedding), 0) > 0) AS a_embedding"""
    if meta:
        con.execute(
            f"""CREATE TABLE m AS SELECT {colonnes_m}
                FROM read_parquet({_liste_sql(meta)}) x JOIN ids i USING (song_id)"""
        ).fetchall()
    else:
        con.execute(
            """CREATE TABLE m (idx INT, nb_playlists INT, artist_id VARCHAR, album_id VARCHAR,
                   song_title VARCHAR, artist_name VARCHAR, album_title VARCHAR,
                   popularity_rank BIGINT, a_embedding BOOLEAN)"""
        ).fetchall()
    copies_meta = con.sql("SELECT count(*) - count(DISTINCT idx) FROM m").fetchall()[0][0]
    if copies_meta:  # un même song_id sur plusieurs lignes des métadonnées : on en garde une
        con.execute("CREATE TABLE m1 AS SELECT DISTINCT ON (idx) * FROM m").fetchall()
        con.execute("DROP TABLE m").fetchall()
        con.execute("ALTER TABLE m1 RENAME TO m").fetchall()
    # Entiers d'artiste et d'album : 0 = celui dont les morceaux sont dans le plus de playlists.
    for cle, table, libelle in (
        ("artist_id", "artistes", "artist_name"),
        ("album_id", "albums", "album_title"),
    ):
        con.execute(
            f"""CREATE TABLE {table} AS
                SELECT (row_number() OVER (ORDER BY nb_occurrences DESC, {cle}) - 1)::INT AS idx, *
                FROM (SELECT {cle}, any_value({libelle}) AS {libelle},
                             sum(nb_playlists)::BIGINT AS nb_occurrences,
                             count(*)::INT AS nb_morceaux
                      FROM m WHERE {cle} IS NOT NULL GROUP BY {cle})"""
        ).fetchall()
        _ecrire_table(con, f"SELECT * FROM {table} ORDER BY idx", dossier / f"{table}.parquet")
    _ecrire_table(
        con,
        """SELECT i.idx, i.song_id, i.nb_playlists,
                  coalesce(a.idx, -1)::INT AS artiste, coalesce(b.idx, -1)::INT AS album,
                  coalesce(m.popularity_rank, 0)::INT AS popularity_rank,
                  (m.idx IS NOT NULL) AS a_metadonnees,
                  coalesce(m.a_embedding, false) AS a_embedding, i.a_audio
           FROM ids i LEFT JOIN m ON m.idx = i.idx
                LEFT JOIN artistes a ON a.artist_id = m.artist_id
                LEFT JOIN albums b ON b.album_id = m.album_id
           ORDER BY i.idx""",
        dossier / "morceaux.parquet",
        n_morceaux,
    )
    _ecrire_table(
        con,
        """SELECT i.idx, m.song_title, m.artist_name, m.album_title
           FROM ids i LEFT JOIN m ON m.idx = i.idx ORDER BY i.idx""",
        dossier / "morceaux_textes.parquet",
        n_morceaux,
    )
    del ids

    # 6. Table des playlists (alignée sur les lignes du CSR) et test en entiers.
    etape("table des playlists et test")
    playlists = playlists.with_columns(pl.Series("longueur", longueurs.astype(np.int32)))
    playlists.drop("fichier", "ligne_fichier", "nb_lignes").write_parquet(
        dossier / "playlists_train.parquet"
    )
    ids_test, titres, nb_fournis, entiers = _lire_petit(test, tous_les_ids, rang)
    _sauver(dossier / "test_indices.npy", entiers)
    _sauver(dossier / "test_indptr.npy", _vers_indptr(nb_fournis))
    scenarios = [
        nom_scenario(t is not None, int(n)) for t, n in zip(titres, nb_fournis, strict=True)
    ]
    pl.DataFrame(
        {
            "playlist_id": ids_test,
            "title": titres,
            "scenario": scenarios,
            "nb_fournis": nb_fournis.astype(np.int32),
        },
        schema_overrides={"title": pl.String},
    ).write_parquet(dossier / "test.parquet")
    # Playlists de contrôle des organisateurs (hors score, hors entraînement) : rangées à part.
    a_part = {}
    for nom, chemins in controles.items():
        if chemins:
            ids_c, _, tailles_c, entiers_c = _lire_petit(chemins, tous_les_ids, rang)
            a_part[f"{nom}_ids"] = np.array(ids_c)
            a_part[f"{nom}_indptr"] = _vers_indptr(tailles_c)
            a_part[f"{nom}_indices"] = entiers_c
    np.savez(dossier / "controles.npz", **a_part)

    infos = {
        "version": VERSION,
        "construit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "fichiers": {
            "train": len(train),
            "test": len(test),
            "meta": len(meta),
            "audio": len(audio),
        },
        "n_playlists_lues": n_lues,
        "n_playlists": n_playlists,
        "n_morceaux": n_morceaux,
        "n_morceaux_train": n_morceaux_train,
        "n_occurrences": int(longueurs.sum()),
        "repetitions_retirees": int(repetitions),
        "copies_dans_les_metadonnees": int(copies_meta),
        "n_test": len(nb_fournis),
        "dimension_collab": int(dimension),
        "n_embeddings_collab": int(n_embeddings),
        "dimension_audio": int(dimension_audio),
        "n_embeddings_audio": int(n_audio),
        "duree_construction_s": round(time.perf_counter() - debut, 1),
        "memoire_max_mo": round(memoire_max_mo()),
    }
    con.close()
    for reste in (dossier / "_tmp").glob("travail.duckdb*"):
        reste.unlink(missing_ok=True)
    (dossier / "socle.json").write_text(json.dumps(infos, indent=1), encoding="utf-8")
    etape("socle écrit")
    return infos


def ajouter_audio(data: Path | None = None, dire=print) -> dict:
    """Ajoute les embeddings audio à un socle déjà construit (sans rien recalculer d'autre)."""
    import polars as pl

    from banc.journal import memoire_max_mo

    debut = time.perf_counter()
    dossier = dossier_cache(data)
    audio_ici = dossier_audio(data)
    data = Path(data) if data else donnees.dossier_data()
    infos = json.loads((dossier / "socle.json").read_text(encoding="utf-8"))
    audio = donnees.fichiers(donnees.MOTIF_AUDIO, data)
    morceaux = pl.read_parquet(dossier / "morceaux.parquet")
    ids = morceaux["song_id"].to_arrow().cast("string")
    identite = np.arange(len(ids), dtype=np.int32)  # ici le code d'un morceau est déjà son entier
    dimension, nombre, lignes_audio = _ecrire_audio(audio, ids, identite, audio_ici)
    a_audio = lignes_audio >= 0
    morceaux.with_columns(pl.Series("a_audio", a_audio)).write_parquet(
        dossier / "morceaux.parquet", compression="zstd"
    )
    infos["fichiers"]["audio"] = len(audio)
    infos["dimension_audio"], infos["n_embeddings_audio"] = int(dimension), int(nombre)
    infos["duree_audio_s"] = round(time.perf_counter() - debut, 1)
    infos["memoire_max_audio_mo"] = round(memoire_max_mo())
    (dossier / "socle.json").write_text(json.dumps(infos, indent=1), encoding="utf-8")
    dire(f"audio : {nombre} vecteurs de dimension {dimension} en {infos['duree_audio_s']} s")
    return infos


def tailles(data: Path | None = None) -> list[tuple[str, float]]:
    """Fichiers dérivés et leur taille en Mo (toute la `RACINE`, ou `data/_cache`)."""
    dossier = dossier_cache(data) if data else RACINE
    fichiers = sorted(f for f in dossier.rglob("*") if f.is_file() and "_tmp" not in f.parts)
    return [(f.relative_to(dossier).as_posix(), f.stat().st_size / 2**20) for f in fichiers]


if __name__ == "__main__":
    import sys

    from banc import ressources

    options = {
        "avec_metadonnees": "--sans-metadonnees" not in sys.argv,
        "avec_audio": "--sans-audio" not in sys.argv,
    }
    with ressources.reserver(
        "lourd", 2.2, "construction du socle", "socle", marge_go=0.5, attendre_s=300
    ):
        resultat = ajouter_audio() if "--audio-seul" in sys.argv else construire(**options)
    print(json.dumps(resultat, indent=1, ensure_ascii=False))
    for nom, taille in tailles():
        print(f"{taille:10.1f} Mo  {nom}")
