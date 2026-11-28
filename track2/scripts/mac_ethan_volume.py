"""ORDRE 30 du ticket 21 : le gain du volume d'entraînement pour le reclasseur de l'arbitre.

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_volume.py tables
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_volume.py essai A          # B/2
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_volume.py essai B B2a B2b  # plis
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_volume.py comparer A B

Mêmes réglages que d12 autant que ce Mac le permet : LightGBM lambdarank, poids IDCG,
troncature 300, négatifs échantillonnés (même part pour tous les jeux d'entraînement), sans les
`m_<source>`. 9 sources : voisins, cooc, suites, jumeaux, artiste, album, titre,
vecteurs_propages, deuxtours_b2 (famille B2tous, sans fuite sur les plis). Familles de variables :
celles de `banc.arbitre.variables` calculables ici (pas de table des œuvres sur ce Mac).
Notation sur V entier (score officiel), prédictions gardées sous `RACINE/arbitre/`.
"""

import sys
import time

import numpy as np
import polars as pl

from banc import candidats, comparer, journal
from banc.arbitre import reclasseur, suivi, table
from banc.mac_ethan import pic_memoire_mo

SOURCES = [__import__("os").environ.get("MAC_ETHAN_VOISINS", "voisins"), "cooc", "suites", "jumeaux", "artiste", "album", "titre",
           "vecteurs_propages", "deuxtours_b2"]  # fmt: skip
PART_NEGATIFS = 0.10
NOM = __import__("os").environ.get("MAC_ETHAN_TABLE", "mac_vol")
TOURS = 300


N_MAX_UNION = int(__import__("os").environ.get("MAC_ETHAN_NMAX", "300"))
if N_MAX_UNION != 300:
    # Liste longue (`voisins_1000`) : `banc.arbitre.union.unir` coupe chaque source à 300 par
    # défaut ; on relève ce plafond dans CE processus seulement, sans modifier le module.
    import functools

    from banc.arbitre import union as _union

    _union.unir = functools.partial(_union.unir, n_max=N_MAX_UNION)


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def familles_g(d: str) -> list:
    """ORDRE 37 : familles `contexte` (l_*) et `deux_passes` (k2_*, cos2_*) de l'arbitre,
    calculées sur la liste ENTIÈRE avant le tirage des négatifs (MAC_ETHAN_FAMILLES_G=1)."""
    if __import__("os").environ.get("MAC_ETHAN_FAMILLES_G") != "1":
        return []
    from banc import cache
    from banc.arbitre import contexte, deux_passes

    m = pl.read_parquet(cache.charger().dossier / "morceaux.parquet", columns=["artiste", "album"])
    artiste, album = m["artiste"].to_numpy(), m["album"].to_numpy()

    def calcul_contexte(lot):
        cols = [
            "playlist_idx",
            "track_idx",
            "rrf",
            *[c for c in contexte.RANGS if c in lot.columns],
        ]
        return contexte.calculer(lot.select(cols), artiste, album)

    calculs = [calcul_contexte, deux_passes.calculateur(d)]
    if __import__("os").environ.get("MAC_ETHAN_PAIRES") == "1":  # ORDRE 42 : famille `paires`
        paires = table.calculateur_paires(d)

        def calcul_paires(lot):
            return paires(lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy())

        calculs = [calcul_paires, *calculs]  # avant `contexte`, qui classe sur co_moy
    if __import__("os").environ.get("MAC_ETHAN_DOT") == "1":  # ORDRE 46 : deux tours dense
        calculs.append(calcul_dot(d))
    return calculs


def calcul_dot(d: str):
    """`dot_deuxtours_b2` (produit scalaire exact du deux tours B2tous, pour 100 % des couples)
    et `dot_deuxtours_b2_rang` (son rang dans la liste de la playlist, 1 = meilleur)."""
    from banc import cache

    dossier = cache.dossier_derive("mac_ethan") / "export_vecteurs"
    morceaux = np.load(dossier / "mac_ethan-vecteurs_morceaux.npy", mmap_mode="r")
    playlists = np.load(dossier / f"mac_ethan-vecteurs_playlists_{d}.npy").astype(np.float32)

    def calcul(lot):
        p = lot["playlist_idx"].to_numpy()
        t = lot["track_idx"].to_numpy()
        dot = np.empty(len(p), dtype=np.float32)
        for a in range(0, len(p), 500_000):
            vt = np.asarray(morceaux[t[a : a + 500_000]], dtype=np.float32)
            dot[a : a + 500_000] = (playlists[p[a : a + 500_000]] * vt).sum(axis=1)
        rang = (
            pl.DataFrame({"p": p, "s": dot})
            .select(pl.col("s").rank("ordinal", descending=True).over("p"))["s"]
            .to_numpy()
            .astype(np.float32)
        )
        return {"dot_deuxtours_b2": dot, "dot_deuxtours_b2_rang": rang}

    return calcul


def tables(decoupes: list[str]) -> None:
    for d in decoupes:
        e = candidats.entree(d)
        if d in ("V", "V2", "test"):  # jeux notés ou prédits : toute l'union
            playlists, part = None, 1.0
        elif d == "B":
            playlists, part = np.arange(0, len(e), 2), PART_NEGATIFS  # 30 000 playlists
        else:
            playlists, part = None, PART_NEGATIFS
        with journal.Chrono() as c:
            r = table.ecrire(d, SOURCES, playlists, NOM, part_negatifs=part, dire=lambda _: None,
                             avant_tirage=familles_g(d))  # fmt: skip
        dire(f"table {d} : {r['playlists']} playlists, {r['lignes']} lignes, {r['positifs']} cachés, "
             f"{c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo")  # fmt: skip


def colonnes() -> list[str]:
    # sans `m_*` (décalage V / test) ni `s_dur` (ajoutée à part aux tables de V et B, ORDRE 31)
    return [c for c in table.noms_variables("V", NOM) if not c.startswith("m_") and c != "s_dur"]


def essai(nom: str, decoupes: list[str]) -> None:
    tronc = int(__import__("os").environ.get("MAC_ETHAN_TRONC", "300"))
    params = dict(reclasseur.PARAMETRES) | {"lambdarank_truncation_level": tronc}
    env = __import__("os").environ
    params["num_leaves"] = int(env.get("MAC_ETHAN_FEUILLES", params["num_leaves"]))
    params["min_data_in_leaf"] = int(env.get("MAC_ETHAN_MINDATA", params["min_data_in_leaf"]))
    tours = int(env.get("MAC_ETHAN_ARBRES", TOURS))
    cols = colonnes()
    lots = [chemin for d in decoupes for chemin in table.lots(d, NOM)]
    with journal.Chrono() as c:
        booster = reclasseur.entrainer(lots, cols, params, tours, poids=True)
    booster.save_model(str(suivi.dossier() / f"mac_vol_{nom}.txt"))
    classement = reclasseur.predire(booster, table.lots("V", NOM), cols)
    e = candidats.entree("V")
    pred = reclasseur.propositions(
        classement,
        e,
        secours=[candidats.lire("voisins", "V")],
        repli=candidats.vue("V").populaires(),
    )
    np.save(suivi.dossier() / f"pred_V_mac_vol_{nom}.npy", pred)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    s = notes.score()
    detail = notes.par_scenario(e.scenario)
    dire(f"essai {nom} (appris sur {'+'.join(decoupes)}, {len(cols)} variables) : V {s['score']:.4f} "
         f"(NDCG {s['ndcg']:.4f}, Recall {s['recall']:.4f}) ; entraînement {c.duree_s:.0f} s, "
         f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    dire("  par scénario : " + " ".join(f"{k}={x['score']:.4f}" for k, x in detail.items()))
    dire(
        "  importance : "
        + ", ".join(f"{n} {g:.1f}" for n, g in reclasseur.importances(booster)[:15])
    )
    journal.journaliser(session="mac_ethan", modele=f"volume:{nom}", decoupe="V", score=s,
                        parametres={"appris_sur": decoupes, "part_negatifs": PART_NEGATIFS,
                                    "sources": SOURCES, "tours": TOURS},
                        par_scenario=detail, duree_s=c.duree_s, memoire_max_mo=pic_memoire_mo())  # fmt: skip


def comparer_essais(a: str, b: str) -> None:
    e = candidats.entree("V")
    na = comparer.noter(
        np.load(suivi.dossier() / f"pred_V_mac_vol_{a}.npy"), e.masques_indptr, e.masques_indices
    )
    nb = comparer.noter(
        np.load(suivi.dossier() / f"pred_V_mac_vol_{b}.npy"), e.masques_indptr, e.masques_indices
    )
    print(comparer.afficher(comparer.comparer(na, nb, scenarios=e.scenario)), flush=True)


def exporter(nom: str, decoupes: list[str]) -> None:
    """Scores du modèle `nom` : 200 premiers candidats par playlist (playlist_idx, track_idx,
    score) dans `RACINE/arbitre/export/mac_ethan-<decoupe>-reclasseur_<nom>.parquet`."""
    import lightgbm as lgb

    booster = lgb.Booster(model_file=str(suivi.dossier() / f"mac_vol_{nom}.txt"))
    cols = booster.feature_name()
    sortie = suivi.dossier() / "export"
    sortie.mkdir(exist_ok=True)
    for d in decoupes:
        c = reclasseur.predire(booster, table.lots(d, NOM), cols)
        c = c.filter(pl.col("rang") <= 200).select("playlist_idx", "track_idx", "score")
        chemin = sortie / f"mac_ethan-{d}-reclasseur_{nom.lower()}.parquet"
        c.write_parquet(chemin, compression="zstd")
        dire(f"{d} : {len(c)} lignes, {c['playlist_idx'].n_unique()} playlists -> {chemin}")


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "tables":
        tables(reste or ["V", "B", "B2a", "B2b", "B2c", "B2d"])
    elif etape == "essai":
        essai(reste[0], reste[1:] or ["B"])
    elif etape == "exporter":
        exporter(reste[0], reste[1:])
    elif etape == "comparer":
        comparer_essais(reste[0], reste[1])
