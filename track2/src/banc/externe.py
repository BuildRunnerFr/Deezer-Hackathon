"""Variables par couple (playlist, candidat) tirées des données externes (rapport E1).

Version simple : on colle sur chaque artiste du catalogue ses genres Spotify (« french hip
hop », « sertanejo ») et ses années de présence dans les classements SNEP, par le nom. Pour
chaque couple :
- `genre_cos` : cosinus entre les genres de l'artiste du candidat et le profil de genres de la
  playlist (moyenne des profils des artistes de ses morceaux visibles). NaN si l'artiste du
  candidat ou ceux des visibles n'ont aucun genre rattaché.
- `snep_meme_annee` : 1 si l'artiste du candidat figure dans le Top Singles ou le Top Radio du
  SNEP de l'année médiane des visibles (époque des graines, `epoque_visibles_<jeu>.parquet`),
  0 sinon ; NaN si cette année est inconnue ou hors des classements (avant 2014).

Rattachement par le nom normalisé : minuscules, sans accents ni ponctuation, « the » de tête
retiré. Homonymes Spotify : on garde celui qui a le plus d'abonnés. Crédits SNEP multiples
(« A feat. B », « A & B ») : chaque artiste compte, et le nom entier aussi.

    python -X utf8 -m banc.externe [V V2 B test]

Écrit `cache\\externe_couples_<jeu>.parquet` (playlist_idx, track_idx, genre_cos,
snep_meme_annee) pour l'union des sources de `candidats\\<jeu>\\`, bloc de playlists par bloc
(moins de 1,5 Go). Données sources : `data/externe/spotify-600k-kaggle/archive.zip` et
`data/externe/snep-opensnep/*.json` (hors git).
"""

from __future__ import annotations

import json
import re
import sys
import unicodedata
from pathlib import Path

import numpy as np

EXTERNE = Path(__file__).resolve().parents[3] / "data" / "externe"
ANNEE_SNEP_MIN, ANNEE_SNEP_MAX = 2014, 2026
SEPARATEURS = re.compile(
    r"\s*(?:,|&|\bfeat\.?|\bft\.?|\bfeaturing\b|\bx\b|\bet\b|\bavec\b|\bvs\.?|\bwith\b)\s*",
    re.IGNORECASE,
)


def normaliser(nom: str | None) -> str:
    """« The Beatles » → « beatles » ; « Beyoncé » → « beyonce » ; « AC/DC » → « ac dc »."""
    if not nom:
        return ""
    t = unicodedata.normalize("NFKD", nom)
    t = "".join(c for c in t if not unicodedata.combining(c)).lower()
    t = re.sub(r"[^\w]+", " ", t).strip()
    t = re.sub(r"^the\s+", "", t)
    return re.sub(r"\s+", " ", t)


def noms_des_artistes(socle) -> list[str]:
    """Nom normalisé de chaque entier d'artiste (vide si inconnu)."""
    import polars as pl

    t = pl.DataFrame(
        {"artiste": socle.morceaux["artiste"], "nom": socle.textes["artist_name"]}
    ).filter(pl.col("artiste") >= 0)
    premier = t.group_by("artiste").agg(pl.col("nom").drop_nulls().first())
    noms = [""] * (int(t["artiste"].max()) + 1)
    for a, n in zip(premier["artiste"].to_list(), premier["nom"].to_list(), strict=True):
        noms[a] = normaliser(n)
    return noms


def genres_spotify(zip_spotify: Path | None = None) -> dict[str, list[str]]:
    """{nom normalisé: genres fins} depuis `artists.csv` (homonymes : le plus suivi)."""
    import io
    import zipfile

    import polars as pl

    chemin = zip_spotify or EXTERNE / "spotify-600k-kaggle" / "archive.zip"
    with zipfile.ZipFile(chemin) as z, z.open("artists.csv") as f:
        t = pl.read_csv(io.BytesIO(f.read()), columns=["followers", "genres", "name"])
    t = t.filter(pl.col("genres") != "[]").sort("followers", descending=True, nulls_last=True)
    resultat: dict[str, list[str]] = {}
    for nom, genres in zip(t["name"].to_list(), t["genres"].to_list(), strict=True):
        cle = normaliser(nom)
        if cle and cle not in resultat:
            resultat[cle] = [a or b for a, b in re.findall(r"'([^']+)'|\"([^\"]+)\"", genres)]
    return {k: v for k, v in resultat.items() if v}


def annees_snep(dossier: Path | None = None) -> dict[str, int]:
    """{nom normalisé: masque des années présentes, bit 0 = 2014} (singles et radio)."""
    dossier = dossier or EXTERNE / "snep-opensnep"
    masques: dict[str, int] = {}
    for f in sorted(dossier.glob("*.json")):
        for ligne in json.loads(f.read_text(encoding="utf-8")):
            annee = int(ligne["year"])
            if not ANNEE_SNEP_MIN <= annee <= ANNEE_SNEP_MAX:
                continue
            brut = ligne.get("artist") or ""
            noms = {normaliser(brut)} | {normaliser(x) for x in SEPARATEURS.split(brut)}
            for nom in noms - {""}:
                masques[nom] = masques.get(nom, 0) | (1 << (annee - ANNEE_SNEP_MIN))
    return masques


def tables_artistes(socle, genres=None, snep=None):
    """(profils de genres `(n_artistes, n_genres)` CSR à lignes unitaires, masque SNEP par
    artiste int32, bilan de rattachement)."""
    from scipy import sparse

    genres = genres_spotify() if genres is None else genres
    snep = annees_snep() if snep is None else snep
    noms = noms_des_artistes(socle)
    vocab: dict[str, int] = {}
    lignes, colonnes = [], []
    masque = np.zeros(len(noms), dtype=np.int32)
    for a, nom in enumerate(noms):
        for g in genres.get(nom, ()):
            lignes.append(a)
            colonnes.append(vocab.setdefault(g, len(vocab)))
        masque[a] = snep.get(nom, 0)
    lignes, colonnes = np.asarray(lignes, np.int64), np.asarray(colonnes, np.int64)
    nb = np.bincount(lignes, minlength=len(noms)).astype(np.float32)
    valeurs = 1.0 / np.sqrt(nb[lignes])
    profils = sparse.csr_matrix(
        (valeurs.astype(np.float32), (lignes, colonnes)), shape=(len(noms), max(len(vocab), 1))
    )
    profils.sum_duplicates()
    bilan = {
        "artistes": len(noms),
        "artistes_avec_genre": int((nb > 0).sum()),
        "genres": len(vocab),
        "artistes_au_snep": int((masque > 0).sum()),
    }
    return profils, masque, bilan


def colonnes_des_couples(
    playlist, morceau, profils_playlists, annee_playlist, profils, masque, artiste_du_morceau
):
    """`genre_cos` et `snep_meme_annee` pour des couples (indices de ligne dans le bloc)."""
    art = artiste_du_morceau[morceau]
    connu = art >= 0
    art_c = np.where(connu, art, 0)
    debut, fin = profils.indptr[art_c], profils.indptr[art_c + 1]
    n_g = np.where(connu, fin - debut, 0)
    couple = np.repeat(np.arange(len(morceau)), n_g)
    position = np.repeat(debut - np.concatenate([[0], np.cumsum(n_g)[:-1]]), n_g) + np.arange(
        n_g.sum()
    )
    produit = (
        profils.data[position] * profils_playlists[playlist[couple], profils.indices[position]]
    )
    cos = np.bincount(couple, weights=produit, minlength=len(morceau))
    norme_p = np.linalg.norm(profils_playlists, axis=1)
    ok = (n_g > 0) & (norme_p[playlist] > 0)
    genre_cos = np.where(ok, cos / np.where(ok, norme_p[playlist], 1), np.nan).astype(np.float32)
    annee = annee_playlist[playlist]
    dans = np.isfinite(annee) & (annee >= ANNEE_SNEP_MIN) & (annee <= ANNEE_SNEP_MAX)
    bit = np.where(dans, np.nan_to_num(annee) - ANNEE_SNEP_MIN, 0).astype(np.int64)
    present = (masque[art_c] >> bit) & 1
    snep = np.where(dans, np.where(connu, present, 0), np.nan).astype(np.float32)
    return genre_cos, snep


def profils_des_playlists(v_ptr, v_ind, artiste_du_morceau, profils):
    """Moyenne des profils (unitaires) des artistes des morceaux visibles, dense `(n, genres)`."""
    from scipy import sparse

    art = artiste_du_morceau[v_ind]
    garde = art >= 0
    ligne = np.repeat(np.arange(len(v_ptr) - 1), np.diff(v_ptr))[garde]
    presence = sparse.csr_matrix(
        (np.ones(len(ligne), np.float32), (ligne, art[garde])),
        shape=(len(v_ptr) - 1, profils.shape[0]),
    )
    somme = np.asarray((presence @ profils).todense(), dtype=np.float32)
    avec = np.asarray(presence @ (profils.getnnz(axis=1) > 0).astype(np.float32))
    return somme / np.maximum(avec.ravel(), 1)[:, None]


def annee_mediane_des_visibles(jeu: str, data: Path | None = None) -> np.ndarray:
    """Année médiane des visibles (époque des graines corrigée), arrondie ; NaN si inconnue."""
    import polars as pl

    from banc import cache

    t = pl.read_parquet(cache.dossier_cache(data) / f"epoque_visibles_{jeu}.parquet")
    return np.floor(t.sort("playlist_idx")["ep_med"].to_numpy().astype(np.float64))


def ecrire_couples(jeu: str, bloc: int = 2000, dire=print, data: Path | None = None) -> dict:
    """Union des sources de `candidats/<jeu>/`, colonnes externes, écrites bloc par bloc."""
    import polars as pl
    import pyarrow as pa
    import pyarrow.parquet as pq

    from banc import cache, candidats

    socle = cache.charger(data)
    e = candidats.entree(jeu)
    profils, masque, bilan = tables_artistes(socle)
    dire(f"{jeu} : {bilan}")
    artiste_du_morceau = socle.morceaux["artiste"].to_numpy().astype(np.int64)
    annee = annee_mediane_des_visibles(jeu, data)
    sources = [
        f
        for f in sorted((candidats.dossier() / jeu).glob("*.parquet"))
        if "track_idx" in pl.read_parquet_schema(f)
    ]
    n = len(e.scenario)
    sortie = cache.dossier_cache(data) / f"externe_couples_{jeu}.parquet"
    provisoire = sortie.with_suffix(".tmp")
    ecrivain = None
    total, renseigne_g, renseigne_s, positifs_s = 0, 0, 0, 0
    v_ptr, v_ind = np.asarray(e.visibles_indptr), np.asarray(e.visibles_indices)
    try:
        for a in range(0, n, bloc):
            b = min(n, a + bloc)
            union = (
                pl.concat(
                    [
                        pl.scan_parquet(f)
                        .filter(pl.col("playlist_idx").is_between(a, b - 1))
                        .select("playlist_idx", "track_idx")
                        for f in sources
                    ]
                )
                .unique()
                .sort("playlist_idx", "track_idx")
                .collect()
            )
            p = union["playlist_idx"].to_numpy().astype(np.int64)
            t = union["track_idx"].to_numpy().astype(np.int64)
            sous_ptr = v_ptr[a : b + 1] - v_ptr[a]
            sous_ind = v_ind[v_ptr[a] : v_ptr[b]]
            pp = profils_des_playlists(sous_ptr, sous_ind, artiste_du_morceau, profils)
            g, s = colonnes_des_couples(
                p - a, t, pp, annee[a:b], profils, masque, artiste_du_morceau
            )
            table = pa.table(
                {
                    "playlist_idx": p.astype(np.int32),
                    "track_idx": t.astype(np.int32),
                    "genre_cos": g,
                    "snep_meme_annee": s,
                }
            )
            if ecrivain is None:
                ecrivain = pq.ParquetWriter(provisoire, table.schema, compression="zstd")
            ecrivain.write_table(table)
            total += len(p)
            renseigne_g += int(np.isfinite(g).sum())
            renseigne_s += int(np.isfinite(s).sum())
            positifs_s += int((s == 1).sum())
            dire(f"{jeu} : {b}/{n} playlists, {total} couples")
    finally:
        if ecrivain is not None:
            ecrivain.close()
    provisoire.replace(sortie)
    return bilan | {
        "jeu": jeu,
        "couples": total,
        "genre_cos_renseigne": round(renseigne_g / max(total, 1), 4),
        "snep_renseigne": round(renseigne_s / max(total, 1), 4),
        "snep_a_1": round(positifs_s / max(total, 1), 4),
        "sources": len(sources),
        "sortie": str(sortie),
    }


if __name__ == "__main__":
    from banc import ressources
    from banc.journal import memoire_max_mo

    for jeu in sys.argv[1:] or ["V", "V2", "B", "test"]:
        with ressources.reserver(
            "lourd",
            1.5,
            f"variables externes par couple ({jeu})",
            "socle",
            attendre_s=3600,
            marge_go=0.5,
        ):
            print(ecrire_couples(jeu), "pic", round(memoire_max_mo()), "Mo", flush=True)
