"""Table des œuvres : quels `song_id` sont le même morceau ? (règles du rapport X6)

Un même morceau existe sous plusieurs identifiants (album, single, compilation, pays). Cette
table dit, pour chaque entier de morceau du socle, à quelle ŒUVRE il appartient. Deux morceaux
sont réunis s'ils ont le même titre nettoyé et le même nom d'artiste, ou s'ils portent exactement
le même vecteur collaboratif Deezer (à condition que le titre ou l'artiste concorde). Concerts,
remix, versions acoustiques restent des œuvres à part : leur titre nettoyé garde ces mentions.

    from banc import cache
    o = cache.charger().oeuvres      # polars, ligne i = morceau i
    o["oeuvre"]           # int32 : numéro d'œuvre (0 = l'œuvre du morceau le plus fréquent)
    o["principale"]       # bool : version la plus fréquente de son œuvre (sur tout le train)
    o["nb_versions"]      # int32 : nombre de morceaux de l'œuvre
    o["part_test"]        # float32 : part de la version dans son œuvre, sur tout le train
    o["part_validation"]  # float32 : la même part, sur la vue des générateurs (sans fuite)
    o["enr"]              # int32 : même enregistrement (même vecteur, à défaut même texte)

La part est une probabilité utilisable telle quelle (mesuré par X6 : 0,25 annoncé, 0,25 observé).
Construire : `uv run python -X utf8 -m banc.oeuvres` (2 à 3 minutes, 2,5 Go, sous verrou).
"""

import re
import time
import unicodedata
from pathlib import Path

import numpy as np

SEG = re.compile(r"\(([^()]*)\)|\[([^\[\]]*)\]|\s[-–—]\s(.+)$")
FEAT_NU = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s+.+$")
CREDIT = re.compile(
    r"^(?:feat\.?|ft\.?|featuring|with|avec|part\.? especial|participacao especial|duet with"
    r"|duo avec|en duo avec)\b"
)
BO = re.compile(
    r"^(?:from\b|de la pelicula|du film|bande originale|b\.?o\.?f?\b|extrait d|trilha sonora"
    r"|tema d|musique du film|theme from)"
)
NUM = re.compile(
    r"^(?:(?:pt|part|parte|partie|vol|volume|chapter|chapitre|capitulo|act|acte|no|op|episode"
    r"|episodio)\b\.?\s*(?:\d+|[ivx]+)|[ivx]+|\d{1,3})$"
)
ANNEE = re.compile(r"^(?:19|20)\d\d$")
REENR = re.compile(
    r"\b(?:taylor'?s version|re-?recorded|re-?recording|regravacao|nueva version|nouvelle version"
    r"|new version|(?:19|20)\d\d version|version (?:19|20)\d\d)\b"
)
MIXN = re.compile(r"^(?:original|radio|album|single|main|lp)\s+mix$")
NEUTRES = set(
    "remaster remastered remasterise remasterisee remasterizado remasterizada remasterizacion "
    "remasterizacao remasterisation remastering remasterizzato digital digitally version versao "
    "versione edition edicao edicion original originale album single radio edit mono stereo "
    "explicit clean bonus track titre faixa deluxe anniversary aniversario anniversaire expanded "
    "special standard lp main".split()
)
LIANTS = set("en em in de du da do the a of".split())
CLASSES = {
    "live": r"live|ao vivo|en vivo|en directo|en concert|en public|concert|unplugged|mtv|sessions?"
    r"|sesiones|a colors show",
    "acoustique": r"acoustic|acoustique|acustic[oa]|piano version|version piano|stripped",
    "remix": r"remix|rmx|remixed|mix|dub|vip|bootleg|rework|refix|edit|extended|club|mashup",
    "instrumental": r"instrumental|karaoke|playback|backing|a cappella|acapella|acappella",
    "reprise": r"cover|tribute|originally performed|in the style of|made famous|homenagem|hommage",
    "altere": r"sped up|speed up|slowed|reverb|nightcore|8d|lofi|lo-fi",
    "demo": r"demo|rough|outtake|alternate|alternative|take",
}
CLASSES = {nom: re.compile(rf"\b(?:{motif})\b") for nom, motif in CLASSES.items()}
PONCT = re.compile(r"[^\w\s]")
ESP = re.compile(r"\s+")
CHIFFRES = re.compile(r"\d+")
# Garde-fou : une composante qui mêle plus de 5 titres ET plus de 5 artistes est un emballement
# (standards de Noël recopiés de compilation en compilation) ; elle revient aux clés de texte.
MAX_TITRES = MAX_ARTISTES = 5


def _sans_accent(texte: str) -> str:
    return "".join(c for c in unicodedata.normalize("NFKD", texte) if not unicodedata.combining(c))


def _coeur(texte: str) -> str:
    return ESP.sub(" ", PONCT.sub(" ", texte)).strip()


def classer(segment: str) -> str:
    """Nature d'un segment entre parenthèses, crochets ou après un tiret."""
    if CREDIT.match(segment):
        return "credit"
    if REENR.search(segment):
        return "reenregistre"
    if BO.match(segment) or ANNEE.match(segment) or MIXN.match(segment):
        return "neutre"
    if NUM.match(segment):
        return "numero"
    mots = _coeur(CHIFFRES.sub(" ", segment)).split()
    if mots and all(m in NEUTRES or m in LIANTS for m in mots) and any(m in NEUTRES for m in mots):
        return "neutre"
    for nom, motif in CLASSES.items():
        if motif.search(segment):
            return nom
    return "autre"


def normaliser(titre: str) -> str:
    """Titre nettoyé : minuscules, sans accents ni ponctuation, sans crédits (« feat. ») ni
    emballage (« remaster », « radio edit », « album version », année seule). Les mentions qui
    changent l'enregistrement (live, remix, acoustique, « Pt. 2 ») sont gardées."""
    texte = _sans_accent(titre.lower())
    gardes = []
    for trouve in SEG.finditer(texte):
        segment = (trouve.group(1) or trouve.group(2) or trouve.group(3) or "").strip()
        if segment and classer(segment) not in ("neutre", "credit"):
            gardes.append(segment)
    base = _coeur(FEAT_NU.sub("", SEG.sub(" ", texte))) or _coeur(texte)
    return base + "".join(" |" + _coeur(segment) for segment in gardes)


def empreintes_vecteurs(vecteurs: np.ndarray) -> np.ndarray:
    """Empreinte 64 bits de chaque vecteur int8 (128 octets) : même vecteur, même empreinte."""
    octets = np.ascontiguousarray(vecteurs)
    n, d = octets.shape
    if d % 8:
        octets = np.concatenate([octets, np.zeros((n, 8 - d % 8), dtype=octets.dtype)], axis=1)
    mots = octets.view(np.uint64).reshape(n, -1)
    facteurs = np.random.default_rng(7).integers(1, 2**63, mots.shape[1], dtype=np.uint64)
    with np.errstate(over="ignore"):
        return (mots * (facteurs | np.uint64(1))).sum(axis=1, dtype=np.uint64)


def regrouper(cle_titre, cle_artiste, sans_texte, empreinte, a_vecteur, nb_playlists):
    """Numéro d'œuvre et d'enregistrement de chaque morceau (tableaux alignés sur les morceaux).

    `cle_titre`, `cle_artiste` : empreintes 64 bits du titre nettoyé et du nom d'artiste ;
    `sans_texte` : vrai si titre ou artiste manque ; `empreinte` : celle du vecteur collaboratif.
    Renvoie une table polars : oeuvre, enr, principale, nb_versions (ligne i = morceau i).
    """
    import polars as pl
    from scipy.sparse import coo_matrix
    from scipy.sparse.csgraph import connected_components

    n = len(cle_titre)
    with np.errstate(over="ignore"):
        cle = cle_titre * np.uint64(0x9E3779B97F4A7C15) + cle_artiste
    table = pl.DataFrame(
        {
            "t": np.arange(n, dtype=np.uint32),
            "hg": cle_titre,
            "ha": cle_artiste,
            "cle": cle,
            "sans": sans_texte,
            "h": empreinte,
            "vec": a_vecteur,
            "n": nb_playlists.astype(np.int64),
        }
    ).with_columns(
        pl.when(pl.col("sans")).then(None).otherwise(pl.col("cle")).alias("cle"),
        pl.when(pl.col("vec")).then(pl.col("h")).otherwise(None).alias("h"),
    )
    # Liens : même texte ; même vecteur si le titre ou l'artiste concorde avec le morceau de tête.
    texte = (
        table.filter(pl.col("cle").is_not_null())
        .with_columns(pl.col("t").min().over("cle").alias("r"))
        .filter(pl.col("t") != pl.col("r"))
        .select("t", "r")
    )
    vecteur = (
        table.filter(pl.col("h").is_not_null() & ~pl.col("sans"))
        .with_columns(
            pl.col("t").min().over("h").alias("r"),
            pl.col("hg").first().over("h").alias("hg_r"),
            pl.col("ha").first().over("h").alias("ha_r"),
        )
        .filter(pl.col("t") != pl.col("r"))
        .filter((pl.col("hg") == pl.col("hg_r")) | (pl.col("ha") == pl.col("ha_r")))
        .select("t", "r")
    )
    liens = pl.concat([texte, vecteur])
    graphe = coo_matrix(
        (np.ones(liens.height, dtype=np.int8), (liens["t"].to_numpy(), liens["r"].to_numpy())),
        shape=(n, n),
    )
    _, composante = connected_components(graphe, directed=False)
    table = table.with_columns(pl.Series("u", composante.astype(np.int64)))
    emballees = (
        table.group_by("u")
        .agg(pl.col("hg").n_unique().alias("titres"), pl.col("ha").n_unique().alias("artistes"))
        .filter((pl.col("titres") > MAX_TITRES) & (pl.col("artistes") > MAX_ARTISTES))
        .select("u", pl.lit(True).alias("dissoute"))
    )
    seul = pl.col("t").cast(pl.UInt64) + (1 << 40)  # morceau sans texte : œuvre à lui seul
    table = table.join(emballees, on="u", how="left", maintain_order="left").with_columns(
        pl.when(pl.col("dissoute").is_null())
        .then(pl.col("u").cast(pl.UInt64) + (1 << 41))
        .when(pl.col("cle").is_not_null())
        .then(pl.col("cle"))
        .otherwise(seul)
        .alias("groupe")
    )
    # Enregistrement : le vecteur ; sans vecteur, celui de la version à vecteur la plus fréquente
    # de même texte (les morceaux sont triés par fréquence : c'est la première) ; sinon le texte.
    table = table.with_columns(
        pl.coalesce(
            pl.col("h"),
            pl.when(pl.col("cle").is_not_null()).then(pl.col("h").drop_nulls().first().over("cle")),
            pl.col("cle"),
            seul,
        ).alias("enr_cle")
    )
    table = table.with_columns(
        (pl.col("t").min().over("groupe").rank("dense") - 1).cast(pl.Int32).alias("oeuvre"),
        (pl.col("t").min().over("enr_cle").rank("dense") - 1).cast(pl.Int32).alias("enr"),
        pl.len().over("groupe").cast(pl.Int32).alias("nb_versions"),
        # La plus fréquente du groupe ; à égalité, le plus petit entier (tri par fréquence).
        (
            pl.col("t")
            == pl.col("t").sort_by(["n", "t"], descending=[True, False]).first().over("groupe")
        ).alias("principale"),
    )
    return table.sort("t").select("oeuvre", "enr", "principale", "nb_versions")


def parts(oeuvre: np.ndarray, comptes: np.ndarray) -> np.ndarray:
    """Part de chaque morceau dans son œuvre ; œuvre jamais vue : parts égales."""
    total = np.bincount(oeuvre, weights=comptes.astype(np.float64))
    taille = np.bincount(oeuvre)
    vues = total[oeuvre] > 0
    resultat = np.where(vues, comptes / np.where(vues, total[oeuvre], 1), 1 / taille[oeuvre])
    return resultat.astype(np.float32)


def construire(data: Path | None = None, dire=print, lot: int = 400_000) -> dict:
    """Écrit `oeuvres.parquet` dans le cache. Demande le socle complet et la découpe."""
    import polars as pl

    from banc import cache

    debut = time.perf_counter()
    dossier = cache.dossier_cache(data)
    morceaux = pl.read_parquet(
        dossier / "morceaux.parquet", columns=["nb_playlists", "a_embedding"]
    )
    n = morceaux.height
    vecteurs = np.load(dossier / "emb_collab.npy", mmap_mode="r")
    cle_titre, cle_artiste = np.zeros(n, dtype=np.uint64), np.zeros(n, dtype=np.uint64)
    sans_texte, empreinte = np.zeros(n, dtype=bool), np.zeros(n, dtype=np.uint64)
    for depart in range(0, n, lot):  # par tranches : 8 M de titres en Python d'un coup coûtent trop
        textes = (
            pl.scan_parquet(dossier / "morceaux_textes.parquet")
            .select("song_title", "artist_name")
            .slice(depart, lot)
            .collect()
        )
        tranche = pl.DataFrame(
            {
                "g": [normaliser(t) for t in textes["song_title"].fill_null("").to_list()],
                "a": textes["artist_name"].fill_null("").str.to_lowercase(),
            }
        )
        fin = depart + tranche.height
        cle_titre[depart:fin] = tranche["g"].hash(seed=1).to_numpy()
        cle_artiste[depart:fin] = tranche["a"].hash(seed=2).to_numpy()
        sans_texte[depart:fin] = ((tranche["g"] == "") | (tranche["a"] == "")).to_numpy()
        empreinte[depart:fin] = empreintes_vecteurs(vecteurs[depart:fin])
    dire(f"[{time.perf_counter() - debut:5.0f} s] clés de {n} morceaux calculées")
    nb_playlists = morceaux["nb_playlists"].to_numpy()
    table = regrouper(
        cle_titre,
        cle_artiste,
        sans_texte,
        empreinte,
        morceaux["a_embedding"].to_numpy(),
        nb_playlists,
    )
    oeuvre = table["oeuvre"].to_numpy()
    vus = cache.charger_generateurs(data).nb_playlists_par_morceau()
    table = table.with_columns(
        pl.Series("part_test", parts(oeuvre, nb_playlists)),
        pl.Series("part_validation", parts(oeuvre, vus)),
    )
    table.write_parquet(dossier / "oeuvres.parquet", compression="zstd")
    occurrences = nb_playlists.astype(np.int64)
    multiples = table["nb_versions"].to_numpy() > 1
    resume = {
        "morceaux": n,
        "oeuvres": int(oeuvre.max()) + 1,
        "oeuvres_a_plusieurs_versions": int(len(np.unique(oeuvre[multiples]))),
        "part_des_morceaux_concernes": round(float(multiples.mean()), 4),
        "part_des_occurrences_concernees": round(
            float(occurrences[multiples].sum() / occurrences.sum()), 4
        ),
        "part_des_occurrences_hors_version_principale": round(
            float(occurrences[~table["principale"].to_numpy()].sum() / occurrences.sum()), 4
        ),
        "plus_grosse_oeuvre": int(table["nb_versions"].max()),
        "enregistrements": int(table["enr"].max()) + 1,
        "duree_s": round(time.perf_counter() - debut, 1),
    }
    dire(f"[{time.perf_counter() - debut:5.0f} s] {dossier / 'oeuvres.parquet'} écrit")
    return resume


if __name__ == "__main__":
    import json

    from banc import ressources
    from banc.journal import memoire_max_mo

    with ressources.reserver(
        "lourd", 2.5, "table des œuvres", "socle", attendre_s=3600, marge_go=0.4
    ):
        bilan = construire()
    bilan["memoire_max_mo"] = round(memoire_max_mo())
    print(json.dumps(bilan, indent=1, ensure_ascii=False))
