"""Table des œuvres : un numéro d'œuvre par morceau, et la part de chaque version dans son œuvre.

Image : « Wonderwall », « Wonderwall - Remastered », « Wonderwall (Radio Edit) » sont trois
identifiants Deezer pour une seule chanson ; on les range dans la même œuvre. « Wonderwall
(Live) », « Wonderwall (Acoustic) » ou un remix restent des œuvres à part : un auditeur qui
met la version en public dans sa playlist ne veut pas forcément la version studio.

Règle (mesurée sur le train par la session principale) : deux morceaux sont dans la même œuvre
s'ils sont reliés par « même vecteur collaboratif » (deux identifiants du même enregistrement
portent exactement les mêmes 128 entiers ; un vecteur absent ne regroupe jamais) ou par « même
titre normalisé + même NOM d'artiste normalisé » (composantes connexes de l'union). Une
composante de plus de `TAILLE_MAX` morceaux est recoupée par la clé « artiste + titre
normalisés » (les membres sans clé, par vecteur), et un sous-groupe encore trop gros par
vecteur (même enregistrement ; sans vecteur : seul). Normaliser, ici :
- écriture Unicode décomposée (NFKD), accents retirés, minuscules, « œ » -> « oe », tirets
  longs -> « - » ;
- retrait de l'invité : « (feat. X) », « [ft. X] », « (featuring X) », « (with X) », et
  « feat. X » sans parenthèses (dans le titre et dans l'artiste, on garde l'artiste principal) ;
- retrait de l'emballage : remasterisation (« Remastered 2011 », « 2009 Digital Remaster »),
  « Radio Edit », « Single Version », « Album Version », « Bonus Track » partout ; « Mono »,
  « Stereo », « Explicit », « Clean », « Original Mix » seulement quand ils forment à eux
  seuls une parenthèse ou un suffixe « - ... » (« Stereo Love » garde son titre) ;
- ponctuation remplacée par des espaces, espaces regroupés.
Tout le reste (live, remix, acoustic, acoustique, cover, reprise, instrumental, unplugged,
demo, extended mix...) reste dans la clé, donc sépare les œuvres.

Un morceau sans vecteur et sans titre ou nom d'artiste exploitable forme sa propre œuvre.

    from banc.mac_titouan import oeuvres
    oeuvre_idx = oeuvres.numeroter(s.textes, s.embeddings, s.echelles, s.n_morceaux)
    part = oeuvres.parts_de_version(oeuvre_idx, g.nb_playlists_par_morceau())
    oeuvres.sauver(oeuvre_idx, {"V": part})        # sous RACINE/mac_titouan/, jamais dans git

Tout est vectorisé (expressions régulières de polars) : 8,3 millions de morceaux passent en
quelques secondes et quelques centaines de Mo.
"""

import os
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache

# --------------------------------------------------------------------------------------
# Expressions régulières (moteur de polars : pas de « regarder devant », d'où leur forme)
# --------------------------------------------------------------------------------------

# Emballage qu'on retire partout dans le titre : ces mots ne font jamais partie d'un vrai titre.
_SUR = (
    r"(?:(?:\d{4}\s+)?(?:digital(?:ly)?\s+|new\s+)?remaster(?:ed|ise|isee|izado|izada)?"
    r"(?:\s+in)?(?:\s+\d{4})?(?:\s+(?:version|edition))?"
    r"|radio\s+edit|(?:single|album)\s+(?:version|edit)|bonus\s+track)"
)
# Emballage qu'on retire seulement s'il occupe toute une parenthèse ou tout un suffixe « - ».
_CONTEXTE = (
    r"(?:(?:mono|stereo)(?:\s+(?:version|mix))?|explicit(?:\s+version)?|clean(?:\s+version)?"
    r"|original(?:\s+(?:version|mix))?|radio\s+version)"
)
_JETON = rf"(?:{_SUR}|{_CONTEXTE})"
_LISTE = rf"{_JETON}(?:\s*[/;,&+\-]\s*{_JETON})*"
_PARENTHESE_EMBALLAGE = rf"[\(\[]\s*{_LISTE}\s*[\)\]]"
_SUFFIXE_EMBALLAGE = rf"\s+-\s+{_LISTE}\s*$"
_EMBALLAGE_PARTOUT = rf"\b{_SUR}\b"
_INVITE = r"(?:feat\.?|ft\.?|featuring)"
_PARENTHESE_INVITE = rf"[\(\[]\s*(?:{_INVITE}|with)\s[^\)\]]*[\)\]]"
# « feat. X » sans parenthèses : jusqu'à une parenthèse ou un « - » isolé (« Jay-Z » passe).
_INVITE_LIBRE_TITRE = rf"\s+{_INVITE}\s(?:[^\(\[\-]|-\S)*"
_INVITE_LIBRE_ARTISTE = rf"\s+{_INVITE}\s.*$"
_PONCTUATION = r"[^\p{L}\p{N}]+"

_LETTRES = {
    "œ": "oe",
    "æ": "ae",
    "ø": "o",
    "ß": "ss",
    "ł": "l",
    "đ": "d",
    "ð": "d",
    "þ": "th",
    "ı": "i",
    "–": "-",
    "—": "-",
    "‐": "-",
    "‑": "-",
    "−": "-",
    "’": "'",
    "‘": "'",
    "´": "'",
    "`": "'",
}
SEPARATEUR = "\x1f"  # entre artiste et titre dans la clé (n'apparaît dans aucun texte)


def _base(expr: pl.Expr) -> pl.Expr:
    """Décomposition Unicode, accents retirés, minuscules, lettres spéciales remplacées."""
    return (
        expr.str.normalize("NFKD")
        .str.replace_all(r"\p{M}", "")
        .str.to_lowercase()
        .str.replace_many(list(_LETTRES), list(_LETTRES.values()))
        .str.strip_chars()
    )


def _finir(expr: pl.Expr) -> pl.Expr:
    """Ponctuation -> espaces, espaces regroupés ; une chaîne vide devient nulle."""
    propre = expr.str.replace_all(_PONCTUATION, " ").str.strip_chars()
    return pl.when(propre.str.len_chars() > 0).then(propre).otherwise(None)


def normaliser_titre(expr: pl.Expr) -> pl.Expr:
    """Titre de morceau normalisé (expression polars ; nulle si rien ne reste)."""
    t = _base(expr)
    t = t.str.replace_all(_PARENTHESE_INVITE, " ")
    for _ in range(2):  # « (Remastered) [Mono] », « - Live - Remastered 2011 »
        t = t.str.replace_all(_PARENTHESE_EMBALLAGE, " ")
        t = t.str.strip_chars().str.replace_all(_SUFFIXE_EMBALLAGE, "")
    t = t.str.replace_all(_INVITE_LIBRE_TITRE, " ")
    t = t.str.replace_all(_SUFFIXE_EMBALLAGE, "")
    t = t.str.replace_all(_EMBALLAGE_PARTOUT, " ")
    return _finir(t)


def normaliser_artiste(expr: pl.Expr) -> pl.Expr:
    """Artiste principal normalisé : l'invité (« feat. X ») est retiré. « & », « , » et « x »
    ne sont PAS coupés (« Simon & Garfunkel », « Tyler, The Creator » sont un seul artiste)."""
    a = _base(expr)
    a = a.str.replace_all(_PARENTHESE_INVITE, " ")
    a = a.str.replace_all(_INVITE_LIBRE_ARTISTE, "")
    return _finir(a)


# --------------------------------------------------------------------------------------
# Numéroter les œuvres : union de « même vecteur » et « même titre + même nom d'artiste »
# --------------------------------------------------------------------------------------

TAILLE_MAX = 64  # au-delà, une composante est recoupée (garde-fou, voir `numeroter`)


def textes_normalises(textes: pl.DataFrame) -> pl.DataFrame:
    """Colonnes `titre`, `artiste` (normalisés, nuls si vides) et `cle` = artiste + titre
    (nulle si l'un manque). Le NOM d'artiste seul compte, jamais le numéro d'artiste."""
    return (
        textes.lazy()
        .select(
            normaliser_titre(pl.col("song_title")).alias("titre"),
            normaliser_artiste(pl.col("artist_name")).alias("artiste"),
        )
        .with_columns((pl.col("artiste") + SEPARATEUR + pl.col("titre")).alias("cle"))
        .collect()
    )


def cles(textes: pl.DataFrame) -> pl.Series:
    """Clé texte de chaque morceau (nulle = pas de regroupement par le texte)."""
    return textes_normalises(textes)["cle"]


def cles_vecteur(embeddings, echelles, n: int | None = None, lot: int = 200_000) -> np.ndarray:
    """Empreinte 64 bits du vecteur collaboratif de chaque morceau (-1 = pas de vecteur).

    Deux identifiants du même enregistrement portent exactement le même vecteur (128 int8 et
    même échelle) : même empreinte. Empreinte = produit par 128 poids tirés au hasard (calcul
    modulo 2^64), mélangé avec l'échelle. Ligne nulle ou échelle 0 : -1, jamais regroupé.
    Lit la matrice par lots (elle peut rester « mappée » sur le disque).
    """
    n = len(echelles) if n is None else n
    dimension = embeddings.shape[1]
    poids = np.random.default_rng(20261128).integers(1, 2**62, dimension, dtype=np.int64) | 1
    sortie = np.full(n, -1, dtype=np.int64)
    fin_connue = min(n, len(echelles), len(embeddings))
    with np.errstate(over="ignore"):
        for a in range(0, fin_connue, lot):
            b = min(fin_connue, a + lot)
            e = np.asarray(embeddings[a:b], dtype=np.int64)
            ech = np.asarray(echelles[a:b], dtype=np.float32)
            h = e @ poids
            h ^= ech.view(np.int32).astype(np.int64) * np.int64(0x9E3779B97F4A7C15 - 2**64)
            h &= np.int64(2**63 - 1)  # positive : -1 reste réservé à « pas de vecteur »
            absent = (ech == 0) | ~np.isfinite(ech) | ~e.any(axis=1)
            h[absent] = -1
            sortie[a:b] = h
    return sortie


def _representants(cle: pl.Series) -> np.ndarray:
    """Pour chaque morceau, le plus petit morceau de même clé (lui-même si la clé est nulle)."""
    table = pl.DataFrame({"t": np.arange(len(cle), dtype=np.int64), "cle": cle})
    return (
        table.select(
            pl.when(pl.col("cle").is_null())
            .then(pl.col("t"))
            .otherwise(pl.col("t").min().over("cle"))
        )
        .to_series()
        .to_numpy()
    )


def numeroter(
    textes: pl.DataFrame,
    embeddings=None,
    echelles=None,
    n_morceaux: int | None = None,
    taille_max: int = TAILLE_MAX,
) -> np.ndarray:
    """`oeuvre_idx` (int32, un par morceau, de 0 à n_oeuvres - 1).

    Deux morceaux sont dans la même œuvre s'ils sont reliés par une chaîne de « même vecteur
    collaboratif » ou « même titre nettoyé et même nom d'artiste nettoyé » (composantes
    connexes). Garde-fou contre les chaînes qui relient plusieurs artistes (« White
    Christmas » : Crosby, Sinatra, Bublé reliés par des compilations) : une composante de
    plus de `taille_max` morceaux est recoupée par la clé « artiste + titre nettoyés » ; ses
    membres sans clé sont regroupés par vecteur (seuls sans vecteur) ; un sous-groupe qui
    dépasse encore `taille_max` est recoupé par vecteur (même enregistrement ; seul sans
    vecteur). Les œuvres sont numérotées dans l'ordre de leur plus petit morceau (l'œuvre 0
    contient le morceau 0). Morceaux sans ligne de texte ni vecteur : seuls.
    """
    from scipy import sparse
    from scipy.sparse.csgraph import connected_components

    n = n_morceaux if n_morceaux is not None else len(textes)
    normes = textes_normalises(textes)
    if len(normes) < n:
        vide = pl.DataFrame(
            {c: pl.Series([None] * (n - len(normes)), dtype=pl.String) for c in normes.columns}
        )
        normes = pl.concat([normes, vide])
    normes = normes.head(n)
    t = np.arange(n, dtype=np.int64)
    aretes = [_representants(normes["cle"])]
    empreinte = np.full(n, -1, dtype=np.int64)
    if embeddings is not None:
        empreinte = cles_vecteur(embeddings, echelles, n)
        cle_vecteur = pl.Series("cle", empreinte).set(pl.Series(empreinte < 0), None)
        aretes.append(_representants(cle_vecteur))
    vers = np.concatenate(aretes)
    depuis = np.tile(t, len(aretes))
    utiles = vers != depuis
    graphe = sparse.coo_matrix(
        (np.ones(int(utiles.sum()), dtype=np.int8), (depuis[utiles], vers[utiles])),
        shape=(n, n),
    )
    _, composante = connected_components(graphe, directed=False)
    representant = _representants(pl.Series("cle", composante))
    taille = np.bincount(composante)[composante]
    geants = taille > taille_max
    if geants.any():
        prefixe = pl.Series(composante.astype(np.int64)).cast(pl.String) + SEPARATEUR
        par_vecteur = (prefixe + "v" + pl.Series(empreinte).cast(pl.String)).set(
            pl.Series(empreinte < 0), None
        )
        par_texte = pl.Series(prefixe + "t" + normes["cle"])
        par_texte = par_texte.fill_null(par_vecteur).set(pl.Series(~geants), None)
        sous = _representants(par_texte)
        trop = geants & (np.bincount(sous, minlength=n)[sous] > taille_max)
        if trop.any():
            sous = np.where(trop, _representants(par_vecteur.set(pl.Series(~trop), None)), sous)
        representant = np.where(geants, sous, representant)
    rang = pl.Series(representant).rank("dense") - 1
    return rang.cast(pl.Int32).to_numpy().astype(np.int32)


def parts_de_version(oeuvre_idx, comptes) -> np.ndarray:
    """Part de chaque version dans son œuvre (float32, somme 1 par œuvre).

    `comptes[t]` : nombre de playlists qui contiennent le morceau t, mesuré sur ce que les
    sources ont le droit de voir (`charger_generateurs().nb_playlists_par_morceau()` en
    validation, sinon fuite). Œuvre jamais vue : parts égales entre ses versions.
    """
    o = np.asarray(oeuvre_idx, dtype=np.int64)
    c = np.zeros(len(o), dtype=np.float64)
    brut = np.asarray(comptes, dtype=np.float64)[: len(o)]
    c[: len(brut)] = brut
    n_oeuvres = int(o.max()) + 1 if len(o) else 0
    total = np.bincount(o, weights=c, minlength=n_oeuvres)[o]
    taille = np.bincount(o, minlength=n_oeuvres)[o].astype(np.float64)
    part = np.where(total > 0, c / np.where(total > 0, total, 1.0), 1.0 / taille)
    return part.astype(np.float32)


def version_principale(oeuvre_idx, part) -> np.ndarray:
    """Pour chaque œuvre, son morceau de plus grande part (à égalité, le plus petit entier)."""
    o = np.asarray(oeuvre_idx, dtype=np.int64)
    t = np.arange(len(o), dtype=np.int64)
    ordre = np.lexsort((t, -np.asarray(part, dtype=np.float64), o))
    premiers = np.flatnonzero(np.r_[True, np.diff(o[ordre]) != 0])
    return ordre[premiers].astype(np.int32)


@dataclass
class TableOeuvres:
    oeuvre_idx: np.ndarray  # int32, un par morceau
    part: np.ndarray  # float32, part de la version dans son œuvre

    @property
    def n_oeuvres(self) -> int:
        return int(self.oeuvre_idx.max()) + 1 if len(self.oeuvre_idx) else 0


# --------------------------------------------------------------------------------------
# Sauver et relire (hors de git : RACINE/mac_titouan, ou data/_mac_titouan avec BANC_DATA)
# --------------------------------------------------------------------------------------


def dossier() -> Path:
    """`$DEEZER_CACHE/mac_titouan` (`banc.cache.RACINE`), ou `data/_mac_titouan` sous
    `BANC_DATA` (tests). Jamais dans le dépôt."""
    return cache.dossier_derive("mac_titouan")


def _ecrire_npy(chemin: Path, tableau: np.ndarray) -> None:
    chemin.parent.mkdir(parents=True, exist_ok=True)
    provisoire = chemin.with_suffix(".tmp")
    with open(provisoire, "wb") as f:
        np.save(f, tableau)
    os.replace(provisoire, chemin)


def sauver(oeuvre_idx, parts: dict | None = None, ici: Path | None = None) -> Path:
    """Écrit `oeuvre_idx.npy` et un `part_<nom>.npy` par entrée de `parts` (nom = découpe des
    comptes : « V », « test »...). Renvoie le dossier."""
    base = Path(ici) if ici else dossier()
    _ecrire_npy(base / "oeuvre_idx.npy", np.asarray(oeuvre_idx, dtype=np.int32))
    for nom, part in (parts or {}).items():
        _ecrire_npy(base / f"part_{nom}.npy", np.asarray(part, dtype=np.float32))
    return base


def charger_oeuvres(ici: Path | None = None) -> np.ndarray | None:
    chemin = (Path(ici) if ici else dossier()) / "oeuvre_idx.npy"
    return np.load(chemin) if chemin.exists() else None


def charger_part(nom: str, ici: Path | None = None) -> np.ndarray | None:
    chemin = (Path(ici) if ici else dossier()) / f"part_{nom}.npy"
    return np.load(chemin) if chemin.exists() else None


def table(decoupe: str, comptes, recalculer: bool = False) -> TableOeuvres:
    """Table des œuvres du socle (relue si déjà écrite) et parts calculées sur `comptes`,
    sauvées sous le nom de la découpe. `comptes` : fréquences vues par les sources de cette
    découpe (par exemple `np.bincount(candidats.vue(decoupe).indices)`)."""
    socle = cache.charger()
    n = socle.n_morceaux
    oeuvre_idx = None if recalculer else charger_oeuvres()
    if oeuvre_idx is None or len(oeuvre_idx) != n:
        oeuvre_idx = numeroter(socle.textes, socle.embeddings, socle.echelles, n)
    part = parts_de_version(oeuvre_idx, comptes)
    sauver(oeuvre_idx, {decoupe: part})
    return TableOeuvres(oeuvre_idx, part)
