"""Format commun des candidats : ce que chaque source propose pour chaque playlist à compléter.

Un fichier par source et par découpe : `RACINE/candidats/<decoupe>/<source>.parquet`, colonnes
`playlist_idx` (int32), `track_idx` (int32), `score` (float32), `rang` (int16) ; lignes triées
par playlist puis par rang ; 300 candidats au plus par playlist ; morceaux visibles exclus.
Description complète : `reports/track2/FORMAT-candidats.md`.

    from banc import candidats
    e = candidats.entree("V")                    # les playlists à compléter (visibles, titres...)
    candidats.ecrire("voisins", "V", playlists, morceaux, scores)    # écrit et contrôle
    table = candidats.lire("voisins", "V")       # table polars
    m = candidats.mesurer([table], e)            # score officiel et plafonds, par scénario
    print(candidats.afficher(m))
"""

import json
import os
import time
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, comparer

N_MAX = 300  # candidats au plus par playlist et par source
PALIERS = (50, 100, 300)
DECOUPES = ("V", "V2", "B", "test", "controles", "B2a", "B2b", "B2c", "B2d")  # + plis B2
SCHEMA = {
    "playlist_idx": pl.Int32,
    "track_idx": pl.Int32,
    "score": pl.Float32,
    "rang": pl.Int16,
}
HASARD = "titre_25_hasard"  # seul scénario où les morceaux visibles ne sont pas un début


def dossier() -> Path:
    """Dossier des candidats : `RACINE/candidats` (`banc.cache.RACINE`, disque rapide), ou
    `data/_candidats` quand la variable `BANC_DATA` impose un dossier de données (tests)."""
    return cache.dossier_derive("candidats")


def racine() -> Path:
    """Le dossier qui contient `candidats/` (gardé pour les appels existants)."""
    return dossier().parent


def chemin(source: str, decoupe: str, dossier_candidats: Path | None = None) -> Path:
    if decoupe not in DECOUPES:
        raise ValueError(f"Découpe inconnue : {decoupe!r} (attendu : {DECOUPES})")
    base = Path(dossier_candidats) if dossier_candidats else dossier()
    return base / decoupe / f"{source}.parquet"


# --------------------------------------------------------------------------------------
# Les playlists à compléter et ce que les sources ont le droit de voir
# --------------------------------------------------------------------------------------


@dataclass
class Entree:
    """Les playlists à compléter d'une découpe. `playlist_idx` = numéro de ligne ici.

    `lignes[i]` : ligne de la playlist dans la matrice des sources (`vue`), ou -1 si elle n'y
    est pas ; `titres[i]` : None quand le scénario ne donne pas de titre ; `masques_*` : la
    vérité (None pour le test et les contrôles).
    """

    nom: str
    playlist_id: np.ndarray
    scenario: np.ndarray
    titres: np.ndarray
    lignes: np.ndarray
    visibles_indptr: np.ndarray
    visibles_indices: np.ndarray
    masques_indptr: np.ndarray | None = None
    masques_indices: np.ndarray | None = None

    def __len__(self) -> int:
        return len(self.visibles_indptr) - 1

    @property
    def visibles(self):
        return self.visibles_indptr, self.visibles_indices

    @property
    def ordonnee(self) -> np.ndarray:
        """Vrai quand les morceaux visibles sont le début de la playlist (l'ordre a un sens)."""
        return self.scenario != HASARD


@dataclass
class Vue:
    """Ce que les sources voient, sans fuite : playlists × morceaux en CSR, et leurs titres.

    Validation (V, V2, B) : A entier + parties visibles de B, V et V2. Test et contrôles :
    tout l'entraînement + parties visibles des 7 000 playlists du test (ajoutées à la fin).
    `titres[i]` vaut None quand le titre de la playlist `i` est caché par son scénario.
    """

    indptr: np.ndarray
    indices: np.ndarray
    titres: np.ndarray
    n_morceaux: int

    def comptes(self) -> np.ndarray:
        """Nombre de playlists de la vue qui contiennent chaque morceau."""
        return np.bincount(self.indices, minlength=self.n_morceaux)

    def populaires(self, n: int = 400) -> np.ndarray:
        """Les `n` morceaux présents dans le plus de playlists de la vue (repli des listes)."""
        compte = np.bincount(self.indices, minlength=self.n_morceaux)
        tete = np.argpartition(-compte, min(n, len(compte) - 1))[:n]
        return tete[np.lexsort((tete, -compte[tete]))].astype(np.int32)


def entree(decoupe: str) -> Entree:
    """Charge les playlists à compléter : « V », « V2 », « B », « test » ou « controles »."""
    socle = cache.charger()
    if decoupe == "test":
        table = socle.test
        n_train = socle.n_playlists
        return Entree(
            decoupe,
            table["playlist_id"].to_numpy(),
            table["scenario"].to_numpy(),
            table["title"].to_numpy(),
            n_train + np.arange(len(table), dtype=np.int64),
            np.asarray(socle.test_indptr),
            np.asarray(socle.test_indices),
        )
    if decoupe == "controles":
        c = socle.controles
        n = len(c["test_ids"])
        return Entree(
            decoupe,
            c["test_ids"],
            np.full(n, "controle", dtype=object),
            np.full(n, None, dtype=object),
            np.full(n, -1, dtype=np.int64),
            c["test_indptr"],
            c["test_indices"],
        )
    d = cache.charger_decoupe(decoupe)
    return Entree(
        decoupe,
        d.playlist_id,
        d.scenario,
        d.titre,
        np.asarray(d.lignes, dtype=np.int64),
        np.asarray(d.visibles_indptr),
        np.asarray(d.visibles_indices),
        np.asarray(d.masques_indptr),
        np.asarray(d.masques_indices),
    )


def cle_de_vue(decoupe: str) -> str:
    """Les découpes qui partagent une même vue : « validation » (B, V, V2), « test » (test,
    controles), et chaque pli B2 pour lui seul."""
    if decoupe in ("test", "controles"):
        return "test"
    if decoupe.startswith("B2"):
        return decoupe
    return "validation"


def groupes_par_vue(decoupes) -> list[list[str]]:
    """Range les découpes demandées par vue partagée, dans l'ordre de première apparition
    (« test » entraîne « controles » avec lui)."""
    demandees = list(dict.fromkeys(decoupes))
    if "test" in demandees and "controles" not in demandees:
        demandees.append("controles")
    groupes: dict[str, list[str]] = {}
    for d in demandees:
        groupes.setdefault(cle_de_vue(d), []).append(d)
    return list(groupes.values())


def vue(decoupe: str) -> Vue:
    """La matrice que les sources peuvent lire pour cette découpe (voir `Vue`)."""
    socle = cache.charger()
    titres = socle.playlists["title"].to_numpy()
    if decoupe in ("test", "controles"):
        decalage = np.asarray(socle.test_indptr[1:], dtype=np.int64) + socle.train_indptr[-1]
        indptr = np.concatenate([np.asarray(socle.train_indptr, dtype=np.int64), decalage])
        indices = np.concatenate([socle.train_indices, socle.test_indices]).astype(np.int32)
        titres = np.concatenate([titres, socle.test["title"].to_numpy()])
        return Vue(indptr, indices, titres, socle.n_morceaux)
    # Un pli B2 a SA vue (tout l'entraînement moins ses seuls cachés) ; B, V, V2 : vue commune.
    g = cache.charger_generateurs(decoupe=decoupe)
    titres = np.where(np.asarray(g.titre_visible), titres, None)
    return Vue(np.asarray(g.indptr), np.asarray(g.indices), titres, g.n_morceaux)


# --------------------------------------------------------------------------------------
# Écrire et relire
# --------------------------------------------------------------------------------------


def normaliser(playlist_idx, track_idx, score, visibles=None, n_max: int | None = N_MAX):
    """Met des triplets au format commun : doublons fusionnés (meilleur score), morceaux
    visibles retirés, tri par playlist puis score décroissant, rang à partir de 1, coupe à
    `n_max`. `visibles` : `(indptr, indices)` des morceaux fournis, aligné sur `playlist_idx`.
    """
    score = np.asarray(score, dtype=np.float32)
    if not np.isfinite(score).all():
        raise ValueError("Scores non finis (NaN ou infini) dans les candidats.")
    table = pl.DataFrame(
        {
            "playlist_idx": np.asarray(playlist_idx, dtype=np.int32),
            "track_idx": np.asarray(track_idx, dtype=np.int32),
            "score": score,
        }
    )
    if len(table) and (table["playlist_idx"].min() < 0 or table["track_idx"].min() < 0):
        raise ValueError("Indices négatifs dans les candidats.")
    table = table.group_by(["playlist_idx", "track_idx"]).agg(pl.col("score").max())
    if visibles is not None:
        indptr, indices = visibles
        fournis = pl.DataFrame(
            {
                "playlist_idx": np.repeat(
                    np.arange(len(indptr) - 1, dtype=np.int32), np.diff(indptr)
                ),
                "track_idx": np.asarray(indices, dtype=np.int32),
            }
        )
        table = table.join(fournis, on=["playlist_idx", "track_idx"], how="anti")
    table = table.sort(["playlist_idx", "score", "track_idx"], descending=[False, True, False])
    table = table.with_columns(pl.int_range(1, pl.len() + 1).over("playlist_idx").alias("rang"))
    if n_max is not None:
        table = table.filter(pl.col("rang") <= n_max)
    return table.cast(SCHEMA)


def ecrire(
    source: str,
    decoupe: str,
    playlist_idx,
    track_idx,
    score,
    visibles=None,
    parametres: dict | None = None,
    dossier: Path | None = None,
    n_max: int = N_MAX,
    compte_vue: np.ndarray | None = None,
) -> Path:
    """Écrit les candidats d'une source au format commun et renvoie le chemin du fichier.

    `visibles` : `(indptr, indices)` des morceaux fournis ; par défaut ceux de la découpe.
    `compte_vue` : comptes de la vue (`Vue.comptes()`) ; s'il est donné, l'écriture est
    refusée (`HorsVue`) quand un candidat est absent de la vue.
    `n_max` : 300 pour une source du format commun ; une liste longue s'écrit sous un autre nom
    de source (`voisins_1000`) avec `n_max=1000`.
    À côté du parquet, un `<source>.json` garde les réglages, l'heure et les tailles.
    """
    if visibles is None:
        visibles = entree(decoupe).visibles
    table = normaliser(playlist_idx, track_idx, score, visibles, n_max)
    if compte_vue is not None:
        controler_vue(table, compte_vue, f"{source}/{decoupe}")
    n_playlists = len(visibles[0]) - 1
    if len(table) and table["playlist_idx"].max() >= n_playlists:
        raise ValueError(f"playlist_idx hors de la découpe {decoupe} ({n_playlists} playlists).")
    sortie = chemin(source, decoupe, dossier)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    provisoire = sortie.with_suffix(".tmp")
    table.write_parquet(provisoire, compression="zstd")
    os.replace(provisoire, sortie)
    infos = {
        "source": source,
        "decoupe": decoupe,
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "lignes": len(table),
        "playlists_servies": table["playlist_idx"].n_unique(),
        "playlists": n_playlists,
        "parametres": parametres or {},
    }
    sortie.with_suffix(".json").write_text(
        json.dumps(infos, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    return sortie


def ecrire_par_lots(
    source: str,
    decoupe: str,
    lots,
    visibles,
    parametres: dict | None = None,
    dossier: Path | None = None,
    n_max: int = N_MAX,
    compte_vue: np.ndarray | None = None,
) -> Path:
    """Comme `ecrire`, mais sans jamais tenir tous les candidats en mémoire : `lots` rend des
    triplets (playlist_idx, track_idx, score) par blocs de playlists DISJOINTS et croissants
    (ce que rendent les `par_lots` des sources). Chaque bloc est normalisé, contrôlé (hors vue)
    et ajouté au fichier ; le fichier final n'apparaît qu'une fois tout écrit."""
    import pyarrow.parquet as pq

    n_playlists = len(visibles[0]) - 1
    sortie = chemin(source, decoupe, dossier)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    provisoire = sortie.with_suffix(".tmp")
    ecrivain = None
    lignes = servies = 0
    dernier = -1
    try:
        for p, t, s in lots:
            if len(p) == 0:
                continue
            table = normaliser(p, t, s, visibles, n_max)
            if compte_vue is not None:
                controler_vue(table, compte_vue, f"{source}/{decoupe}")
            debut, fin = int(table["playlist_idx"].min()), int(table["playlist_idx"].max())
            if debut <= dernier or fin >= n_playlists:
                raise ValueError(f"{source}/{decoupe} : blocs de playlists non disjoints ou hors "
                                 f"découpe ({debut}..{fin}, précédent {dernier}).")  # fmt: skip
            dernier = fin
            arrow = table.to_arrow()
            if ecrivain is None:
                ecrivain = pq.ParquetWriter(provisoire, arrow.schema, compression="zstd")
            ecrivain.write_table(arrow)
            lignes += len(table)
            servies += table["playlist_idx"].n_unique()
        if ecrivain is None:
            normaliser([], [], []).write_parquet(provisoire, compression="zstd")
    finally:
        if ecrivain is not None:
            ecrivain.close()
    os.replace(provisoire, sortie)
    infos = {
        "source": source,
        "decoupe": decoupe,
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "lignes": lignes,
        "playlists_servies": servies,
        "playlists": n_playlists,
        "parametres": parametres or {},
    }
    sortie.with_suffix(".json").write_text(
        json.dumps(infos, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    return sortie


class HorsVue(ValueError):
    """Une source propose des morceaux que la vue ne contient pas : fuite en validation."""


def hors_vue(table: pl.DataFrame, compte_vue: np.ndarray) -> int:
    """Nombre de candidats dont le morceau n'apparaît dans aucune playlist de la vue.

    `compte_vue[t]` = nombre de playlists de la vue qui contiennent t (`Vue.comptes()`).
    En validation, un morceau de compte 0 n'existe que parce qu'il est caché dans une
    playlist masquée : le proposer est une fuite.
    """
    pistes = table["track_idx"].to_numpy()
    if len(pistes) == 0:
        return 0
    trop_loin = pistes >= len(compte_vue)
    return int(trop_loin.sum() + (compte_vue[pistes[~trop_loin]] == 0).sum())


def controler_vue(table: pl.DataFrame, compte_vue: np.ndarray, nom: str = "") -> None:
    """Lève `HorsVue` si la table propose un morceau absent de la vue."""
    n = hors_vue(table, compte_vue)
    if n:
        raise HorsVue(f"{nom} : {n} candidats hors de la vue (morceaux de compte 0).")


def lire(source: str, decoupe: str, dossier: Path | None = None) -> pl.DataFrame:
    """Relit les candidats d'une source (table polars au format commun, déjà triée)."""
    table = pl.read_parquet(chemin(source, decoupe, dossier))
    if dict(table.schema) != SCHEMA:
        raise ValueError(f"{source}/{decoupe} : colonnes {dict(table.schema)}, attendu {SCHEMA}")
    return table


# --------------------------------------------------------------------------------------
# Passer aux 50 propositions, mélanger, mesurer
# --------------------------------------------------------------------------------------


def predictions(table: pl.DataFrame, n_playlists: int, repli=None, visibles=None, k: int = 50):
    """Tableau `(n_playlists, k)` des `k` premiers candidats (-1 = case vide).

    `repli` : morceaux populaires (du plus au moins fréquent) qui complètent les listes trop
    courtes, sans reprendre un morceau visible ni un morceau déjà proposé.
    """
    resultat = np.full((n_playlists, k), -1, dtype=np.int32)
    tete = table.filter(pl.col("rang") <= k)
    lignes = tete["playlist_idx"].to_numpy()
    resultat[lignes, tete["rang"].to_numpy().astype(np.int64) - 1] = tete["track_idx"].to_numpy()
    if repli is None:
        return resultat
    for i in np.flatnonzero((resultat < 0).any(axis=1)):
        pris = resultat[i][resultat[i] >= 0]
        interdits = set(pris.tolist())
        if visibles is not None:
            interdits |= set(visibles[1][visibles[0][i] : visibles[0][i + 1]].tolist())
        ajout = [int(t) for t in repli if int(t) not in interdits][: k - len(pris)]
        resultat[i, : len(pris)] = pris
        resultat[i, len(pris) : len(pris) + len(ajout)] = ajout
    return resultat


def _classer(union: pl.DataFrame) -> pl.DataFrame:
    union = union.sort(["playlist_idx", "score", "track_idx"], descending=[False, True, False])
    union = union.with_columns(pl.int_range(1, pl.len() + 1).over("playlist_idx").alias("rang"))
    return union.with_columns(
        pl.col("score").cast(pl.Float32), pl.col("rang").clip(upper_bound=32767).cast(pl.Int16)
    )


def fusionner_scores(tables: list[pl.DataFrame], poids: list[float], puissance: float = 1.0):
    """Union classée par somme pondérée de scores normalisés : dans chaque playlist, le score
    de chaque source est divisé par son maximum (puis élevé à `puissance`) avant la somme."""
    parts = [
        t.select(
            "playlist_idx",
            "track_idx",
            (
                p
                * (pl.col("score") / pl.col("score").max().over("playlist_idx")).cast(pl.Float64)
                ** puissance
            ).alias("score"),
        )
        for t, p in zip(tables, poids, strict=True)
        if p > 0
    ]
    union = pl.concat(parts).group_by(["playlist_idx", "track_idx"]).agg(pl.col("score").sum())
    return _classer(union)


def fusionner_par_scenario(tables: dict, e: Entree, poids: dict, puissance: float = 1.0):
    """`fusionner_scores` avec des poids par scénario : `poids[scénario][source]` (clé
    « defaut » pour les scénarios non cités ; une source absente pèse 0)."""
    numeros = pl.DataFrame(
        {"playlist_idx": np.arange(len(e), dtype=np.int32), "scenario": e.scenario.tolist()}
    )
    morceaux = []
    for scenario in dict.fromkeys(e.scenario.tolist()):
        p = poids.get(scenario, poids["defaut"])
        choisies = numeros.filter(pl.col("scenario") == scenario).select("playlist_idx")
        parts = [t.join(choisies, on="playlist_idx", how="semi") for t in tables.values()]
        morceaux.append(fusionner_scores(parts, [p.get(s, 0.0) for s in tables], puissance))
    return pl.concat(morceaux).sort(["playlist_idx", "rang"])


def fusionner(tables: list[pl.DataFrame], poids: list[float] | None = None, k_rrf: float = 60.0):
    """Union de plusieurs sources, classée par rangs réciproques : chaque source donne
    `poids / (k_rrf + rang)` à un morceau et on additionne. Repère sans réglage (rapport E).
    """
    poids = poids or [1.0] * len(tables)
    parts = [
        t.select(
            "playlist_idx",
            "track_idx",
            (p / (k_rrf + pl.col("rang").cast(pl.Float64))).alias("score"),
        )
        for t, p in zip(tables, poids, strict=True)
    ]
    union = pl.concat(parts).group_by(["playlist_idx", "track_idx"]).agg(pl.col("score").sum())
    union = union.sort(["playlist_idx", "score", "track_idx"], descending=[False, True, False])
    union = union.with_columns(pl.int_range(1, pl.len() + 1).over("playlist_idx").alias("rang"))
    return union.with_columns(
        pl.col("score").cast(pl.Float32), pl.col("rang").clip(upper_bound=32767).cast(pl.Int16)
    )


def plafonds(tables: list[pl.DataFrame], e: Entree, paliers=PALIERS) -> dict:
    """Part des morceaux cachés présents dans les `k` premiers candidats, moyenne par playlist.

    Pour plusieurs sources : union des `k` premiers de chacune. `rappel` = trouvés / cachés ;
    `plafond` = min(50, trouvés) / cachés, le Recall@50 qu'un classement parfait de ces
    candidats obtiendrait. Renvoie `{scénario ou "global": {k: {"rappel", "plafond"}}}`.
    """
    n = len(e)
    nb_masques = np.diff(e.masques_indptr).astype(np.int64)
    base = np.int64(int(e.masques_indices.max()) + 2)
    for t in tables:
        if len(t):
            base = max(base, np.int64(int(t["track_idx"].max()) + 2))
    cles_masques = np.repeat(np.arange(n, dtype=np.int64), nb_masques) * base + e.masques_indices
    groupes = {"global": np.ones(n, dtype=bool)}
    groupes |= {str(s): e.scenario == s for s in dict.fromkeys(e.scenario.tolist())}
    resultat = {nom: {} for nom in groupes}
    for k in paliers:
        tete = pl.concat(
            [t.filter(pl.col("rang") <= k).select("playlist_idx", "track_idx") for t in tables]
        ).unique()
        lignes = tete["playlist_idx"].to_numpy().astype(np.int64)
        trouve = np.isin(lignes * base + tete["track_idx"].to_numpy(), cles_masques)
        compte = np.bincount(lignes[trouve], minlength=n)
        rappel, plafond = compte / nb_masques, np.minimum(compte, 50) / nb_masques
        for nom, choix in groupes.items():
            resultat[nom][k] = {
                "rappel": float(rappel[choix].mean()),
                "plafond": float(plafond[choix].mean()),
            }
    return resultat


def mesurer(tables, e: Entree, repli=None, poids: list[float] | None = None) -> dict:
    """Score officiel (global, par scénario, par moitié) et plafonds d'une source ou d'une union.

    `tables` : une table ou une liste de tables au format commun. Pour une union, le
    classement est celui de `fusionner`. Les moitiés (lignes paires / impaires) servent à la
    règle d'adoption : un gain doit aller dans le même sens sur les deux.
    """
    if isinstance(tables, pl.DataFrame):
        tables = [tables]
    fusion = tables[0] if len(tables) == 1 else fusionner(tables, poids)
    pred = predictions(fusion, len(e), repli, e.visibles)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    return {
        "score": notes.score(),
        "par_scenario": notes.par_scenario(e.scenario),
        "moities": [
            comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"] if m.any() else 0.0
            for m in (pair, ~pair)
        ],
        "plafonds": plafonds(tables, e),
        "notes": notes,
        "predictions": pred,
    }


def mesurer_sources(sources: list[str], decoupe: str = "V", repli=None, poids=None) -> dict:
    """`mesurer` à partir des fichiers de candidats déjà écrits."""
    return mesurer([lire(s, decoupe) for s in sources], entree(decoupe), repli, poids)


def afficher(mesure: dict, titre: str = "") -> str:
    """Tableau lisible d'une mesure : score, NDCG, Recall et plafonds par scénario."""
    lignes = [titre] if titre else []
    entete = f"{'scénario':<17}{'score':>8}{'NDCG':>8}{'Recall':>8}"
    entete += "".join(f"{'r@' + str(k):>8}" for k in PALIERS)
    entete += "".join(f"{'pl@' + str(k):>8}" for k in PALIERS)
    lignes.append(entete)
    rangees = {"global": mesure["score"]} | mesure["par_scenario"]
    for nom, s in rangees.items():
        p = mesure["plafonds"][nom]
        ligne = f"{nom:<17}{s['score']:>8.4f}{s['ndcg']:>8.4f}{s['recall']:>8.4f}"
        ligne += "".join(f"{p[k]['rappel']:>8.4f}" for k in PALIERS)
        ligne += "".join(f"{p[k]['plafond']:>8.4f}" for k in PALIERS)
        lignes.append(ligne)
    a, b = mesure["moities"]
    lignes.append(f"moitiés de la découpe : {a:.4f} et {b:.4f}")
    return "\n".join(lignes)
