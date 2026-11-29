"""ORDRE 20.1 du ticket 21 : source externe `ext_spotify` (jeu « Spotify Playlists » de Zenodo,
CC BY 4.0, environ 240 000 playlists d'utilisateurs, avant 2016).

Accord : décision d'adembnn du 28 nov. 18 h 15 (`docs/decisions.md`) et accord d'Ethan pour ce
Mac. Le jeu est une donnée non fiable, rangée hors du dépôt (`RACINE/externe/spotify/`), lue
comme du texte, jamais exécutée ; ce script vit dans le dépôt, à part.

    .venv/bin/python -I -X utf8 scripts/mac_ethan_spotify.py rattacher
    .venv/bin/python -I -X utf8 scripts/mac_ethan_spotify.py produire V [B V2 test]
    .venv/bin/python -I -X utf8 scripts/mac_ethan_spotify.py mesurer

Rattachement : artiste + titre normalisés (minuscules, sans accents ni ponctuation, « feat. »
retiré), version la plus fréquente de l'œuvre dans la vue. Source : morceaux qui cooccurrent avec
les visibles dans ces playlists (somme sur les playlists externes qui contiennent un visible, poids
1 / longueur), 300 au plus, seulement des morceaux de compte >= 1 dans la vue (règle anti-fuite).
"""

import re
import sys
import time
import unicodedata

import numpy as np
import polars as pl
from scipy import sparse

from banc import cache, candidats, journal
from banc.mac_ethan import pic_memoire_mo

SOURCE = "ext_spotify"
NOTRES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "deuxtours",
          "vecteurs_propages"]  # fmt: skip
FEAT = re.compile(r"[\(\[]?\s*\b(feat|ft|featuring)\b\.?.*$")
PONCT = re.compile(r"[^0-9a-z ]+")
ESPACES = re.compile(r"\s+")
MOTS_FR = re.compile(
    r"\b(soiree|chanson|chansons|musique|francais|francaise|variete|ete|annee|annees|fete|"
    r"voiture|detente|reveil|nostalgie|rap fr|pour|mes|ma|mon|les|des|du|de la|amour)\b"
)


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def dossier():
    return cache.dossier_derive("externe") / "spotify"


def normaliser(texte: str | None, artiste: bool = False) -> str:
    if not texte:
        return ""
    t = unicodedata.normalize("NFKD", texte.lower())
    t = "".join(c for c in t if not unicodedata.combining(c))
    t = FEAT.sub("", t)
    if not artiste:
        t = re.sub(r"[\(\[].*?[\)\]]", " ", t)  # (remastered), [live]…
    t = PONCT.sub(" ", t)
    return ESPACES.sub(" ", t).strip()


def normaliser_serie(s: pl.Series, artiste: bool) -> pl.Series:
    distincts = s.unique().drop_nulls()
    table = {v: normaliser(v, artiste) for v in distincts.to_list()}
    return s.replace_strict(table, default="", return_dtype=pl.Utf8)


def lire_csv(chemin) -> pl.DataFrame:
    """Lecture tolérante (module csv, échappement par barre oblique inverse comme le dit le
    README) ; les lignes mal formées sont ignorées."""
    import csv

    colonnes = ([], [], [], [])
    rejets = 0
    with open(chemin, encoding="utf-8", errors="replace", newline="") as f:
        lecteur = csv.reader(
            f, delimiter=",", quotechar='"', escapechar="\\", skipinitialspace=True
        )
        next(lecteur)
        for ligne in lecteur:
            if len(ligne) != 4:
                rejets += 1
                continue
            for k in range(4):
                colonnes[k].append(ligne[k])
    dire(f"CSV : {len(colonnes[0])} lignes lues, {rejets} rejetées")
    noms = ["user_id", "artistname", "trackname", "playlistname"]
    return pl.DataFrame(dict(zip(noms, colonnes, strict=True))).filter(
        (pl.col("artistname") != "") & (pl.col("trackname") != "")
    )


def rattacher() -> None:
    """Lit le CSV, rattache chaque ligne à un entier de morceau (par vue), écrit les playlists."""
    with journal.Chrono() as c:
        brut = lire_csv(dossier() / "brut" / "spotify_dataset.csv")
        dire(f"lu : {len(brut)} lignes, {c.duree_s if hasattr(c, 'duree_s') else 0:.0f} s")
        cle_ext = (
            normaliser_serie(brut["artistname"], True)
            + "|"
            + normaliser_serie(brut["trackname"], False)
        )
        brut = brut.with_columns(cle_ext.alias("cle"))
        s = cache.charger()
        textes = s.textes.select("song_title", "artist_name")
        cle_nous = (
            normaliser_serie(textes["artist_name"], True)
            + "|"
            + normaliser_serie(textes["song_title"], False)
        )
        for vue in ("V", "test"):
            v = candidats.vue(vue)
            compte = np.bincount(v.indices, minlength=v.n_morceaux)
            nous = pl.DataFrame(
                {
                    "cle": cle_nous,
                    "track_idx": np.arange(len(cle_nous), dtype=np.int32),
                    "compte": compte[: len(cle_nous)],
                }  # fmt: skip
            ).filter((pl.col("compte") > 0) & (pl.col("cle") != "|"))
            # version la plus fréquente de l'œuvre dans la vue
            meilleur = nous.sort(["cle", "compte"], descending=[False, True]).unique(
                "cle", keep="first"
            )
            lignes = brut.join(meilleur.select("cle", "track_idx"), on="cle", how="left")
            trouve = lignes["track_idx"].is_not_null().mean()
            lignes = (
                lignes.drop_nulls("track_idx")
                .select(
                    (pl.col("user_id") + "\u0001" + pl.col("playlistname").fill_null("")).alias(
                        "pl"
                    ),
                    "track_idx",
                )
                .unique()
            )
            lignes.write_parquet(dossier() / f"lignes_{vue}.parquet")
            dire(
                f"vue {vue} : {trouve:.1%} des lignes rattachées ; {len(lignes)} couples, "
                f"{lignes['pl'].n_unique()} playlists, {lignes['track_idx'].n_unique()} morceaux"
            )
    dire(f"rattachement : {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo")


def matrice(vue: str, n_morceaux: int):
    lignes = pl.read_parquet(dossier() / f"lignes_{vue}.parquet")
    code = lignes["pl"].cast(pl.Categorical).to_physical().to_numpy()
    t = lignes["track_idx"].to_numpy()
    longueur = np.bincount(code)
    poids = (1.0 / longueur[code]).astype(np.float32)
    x = sparse.csr_matrix((poids, (code, t)), shape=(int(code.max()) + 1, n_morceaux))
    xt = sparse.csr_matrix((np.ones(len(t), np.float32), (t, code)), shape=(n_morceaux, x.shape[0]))
    return x, xt


def produire(decoupes: list[str]) -> None:
    for d in decoupes:
        vue = "test" if d == "test" else "V"
        v = candidats.vue(vue)
        compte = np.bincount(v.indices, minlength=v.n_morceaux)
        x, xt = matrice(vue, v.n_morceaux)
        e = candidats.entree(d)
        n = len(e)
        ps, ts, ss = [], [], []
        with journal.Chrono() as c:
            for a in range(0, n, 500):
                b = min(n, a + 500)
                ip = np.asarray(e.visibles_indptr[a : b + 1]) - e.visibles_indptr[a]
                ind = np.asarray(e.visibles_indices[e.visibles_indptr[a] : e.visibles_indptr[b]])
                q = sparse.csr_matrix(
                    (np.ones(len(ind), np.float32), ind, ip), shape=(b - a, v.n_morceaux)
                )
                score = (q @ xt) @ x  # (lot, morceaux)
                score = score.tocsr()
                for i in range(b - a):
                    deb, fin = score.indptr[i], score.indptr[i + 1]
                    cols, vals = score.indices[deb:fin], score.data[deb:fin]
                    garde = compte[cols] > 0  # règle anti-fuite
                    cols, vals = cols[garde], vals[garde]
                    if len(cols) > 330:
                        top = np.argpartition(-vals, 330)[:330]
                        cols, vals = cols[top], vals[top]
                    ps.append(np.full(len(cols), a + i, np.int32))
                    ts.append(cols.astype(np.int32))
                    ss.append(vals.astype(np.float32))
        chemin = candidats.ecrire(
            SOURCE, d, np.concatenate(ps), np.concatenate(ts), np.concatenate(ss), e.visibles,
            {"jeu": "Spotify Playlists (Zenodo 2594557, CC BY 4.0)", "vue": vue, "lot": "mac_ethan"},
        )  # fmt: skip
        dire(f"écrit {chemin} ({c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo)")


def mesurer() -> None:
    e = candidats.entree("V")
    nous = [candidats.lire(s, "V") for s in NOTRES]
    ext = candidats.lire(SOURCE, "V")
    m = candidats.mesurer(ext, e, candidats.vue("V").populaires())
    seul = m["plafonds"]["global"][300]["rappel"]
    avant = candidats.plafonds(nous, e)
    apres = candidats.plafonds(nous + [ext], e)
    titres = np.array([normaliser(t) if t else "" for t in e.titres], dtype=object)
    fr = np.array([bool(MOTS_FR.search(t)) for t in titres])
    nb = np.diff(e.masques_indptr)
    # part des cachés trouvés par ext_spotify (300) et absents de l'union de nos 9 sources (300)
    base = 10**8

    def cles(t):
        tete = t.filter(pl.col("rang") <= 300)
        return (
            tete["playlist_idx"].to_numpy().astype(np.int64) * base + tete["track_idx"].to_numpy()
        )

    caches = np.repeat(np.arange(len(e), dtype=np.int64), nb) * base + e.masques_indices
    union = np.unique(np.concatenate([cles(t) for t in nous]))
    plus = np.setdiff1d(np.intersect1d(cles(ext), caches), union)
    part = np.bincount(plus // base, minlength=len(e)) / nb
    dire(
        f"ext_spotify seule sur V : score {m['score']['score']:.4f}, r@300 {seul:.4f} ; union des 9 "
        f"r@300 {avant['global'][300]['rappel']:.4f} -> {apres['global'][300]['rappel']:.4f} ; "
        f"cachés hors union trouvés : {len(plus)} ({part.mean():.4f} par playlist, soit "
        f"{100 * part.mean():.2f} point)"
    )
    dire(
        f"playlists « françaises » (titre à mots français, {int(fr.sum())} sur {len(e)}) : "
        f"hors union {100 * part[fr].mean():.2f} point ; autres {100 * part[~fr].mean():.2f} point"
    )
    for s in dict.fromkeys(e.scenario.tolist()):
        k = e.scenario == s
        dire(f"   {s:<16} hors union {100 * part[k].mean():.2f} point")
    journal.journaliser(
        session="mac_ethan", modele=SOURCE, parametres={"jeu": "zenodo 2594557"}, decoupe="V",
        score=m["score"], par_scenario=m["par_scenario"], memoire_max_mo=pic_memoire_mo(),
        note=f"r@300 seul {seul:.4f} ; hors union {100 * part.mean():.2f} point",
    )  # fmt: skip


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    {"rattacher": lambda: rattacher(), "produire": lambda: produire(reste or ["V"]),
     "mesurer": lambda: mesurer()}[etape]()  # fmt: skip
