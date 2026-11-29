"""ORDRE 11 du ticket 21 : la cascade (candidats profonds, étage 1 léger, étage 2 = reclasseur).

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_cascade.py profond B|test
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_cascade.py profond_dt V|B|test
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_cascade.py plafond
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_cascade.py etage1 [V B test]
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_cascade.py etage2 [N_B]

B : une playlist sur 4 (15 000) pour l'étage 1 et l'étage 2. V : entière, notée en sortie.
Validation : vue `candidats.vue("V")`, modèle à deux tours appris sur A ; test : vue test et
modèle appris sur tout le train. Tout est écrit hors git sous `RACINE/mac_ethan/`.
"""

import sys
import time

import numpy as np
import polars as pl

sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))

from banc import candidats, comparer, journal  # noqa: E402
from banc.arbitre import reclasseur, suivi, table, union, variables  # noqa: E402
from banc.mac_ethan import cascade, deuxtours, pic_memoire_mo, recherche  # noqa: E402
from banc.modeles import etapes, lancer  # noqa: E402

PAS_B = 4
PALIERS_K = (300, 600, 1000, 1500, 2000)
K2 = int(__import__("os").environ.get("MAC_ETHAN_K2", "2000"))  # survivants gardés à l'étage 2
LOT = 500


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def lignes_de(decoupe: str, n: int) -> np.ndarray:
    return np.arange(0, n, PAS_B) if decoupe == "B" else np.arange(n)


def vue_de(decoupe: str) -> str:
    return "test" if decoupe == "test" else "V"


# --------------------------------------------------------------------------------------
# Candidats profonds
# --------------------------------------------------------------------------------------


def profond(decoupe: str) -> None:
    from banc.modeles.cooccurrence import Cooccurrence
    from banc.modeles.voisins_playlists import Voisinage

    e = candidats.entree(decoupe)
    choix = lignes_de(decoupe, len(e))
    sous = lancer.sous_entree(e, choix)
    v = candidats.vue(vue_de(decoupe) if decoupe == "test" else "V")
    for nom in ("voisins", "cooc"):
        n = cascade.PROFONDES[nom]
        with journal.Chrono() as c:
            if nom == "voisins":
                m = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
                p, t, s = lancer.par_scenario(
                    sous, etapes.REGLAGES_VOISINS, lambda x, r, m=m, n=n: lancer.voisins(m, x, r, n)
                )
            else:
                m = Cooccurrence(v.indptr, v.indices, v.n_morceaux)
                p, t, s = lancer.par_scenario(
                    sous,
                    etapes.REGLAGES_COOC,
                    lambda x, r, m=m, n=n: lancer.cooc_par_tranches(m, x, r, n=n),
                )
            tab = candidats.normaliser(p, t, s, sous.visibles, n_max=n)
            tab = tab.with_columns(
                pl.Series("playlist_idx", choix[tab["playlist_idx"].to_numpy()].astype(np.int32))
            )
        chemin = cascade.chemin_profond(decoupe, nom)
        chemin.parent.mkdir(parents=True, exist_ok=True)
        tab.write_parquet(chemin, compression="zstd")
        dire(
            f"{decoupe}/{nom} profond : {len(tab)} lignes, {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo"
        )


def modele_deuxtours(decoupe: str):
    import mac_ethan_deuxtours as d2

    return d2.charger_modele(vue_de(decoupe))


def profond_dt(decoupe: str, k: int = 1000) -> None:
    dev, modele, catalogue, frequence = modele_deuxtours(decoupe)
    c = deuxtours.vecteurs_catalogue(modele, catalogue, dev)
    cat = recherche.Catalogue.depuis_tenseur(c, catalogue, frequence)
    e = candidats.entree(decoupe)
    choix = lignes_de(decoupe, len(e))
    sous = lancer.sous_entree(e, choix)
    with journal.Chrono() as ch:
        u = deuxtours.vecteurs_playlists(modele, *sous.visibles, sous.titres, dev)
        sc, mo = cat.chercher(u, k + 30, 0.0)
        tab = candidats.normaliser(*recherche.triplets(sc, mo), sous.visibles, n_max=k)
        tab = tab.with_columns(
            pl.Series("playlist_idx", choix[tab["playlist_idx"].to_numpy()].astype(np.int32))
        )
    tab.write_parquet(cascade.chemin_profond(decoupe, "deuxtours"), compression="zstd")
    dire(f"{decoupe}/deuxtours profond : {len(tab)} lignes, {ch.duree_s:.0f} s")


def plafond() -> None:
    e = candidats.entree("V")
    v = candidats.vue("V")
    compte = np.bincount(v.indices, minlength=v.n_morceaux)
    tables = {
        k: t.filter(pl.Series(compte[t["track_idx"].to_numpy()] > 0))
        for k, t in cascade.lire_tables("V").items()
    }  # règle anti-fuite
    p = candidats.plafonds(list(tables.values()), e, paliers=(300, 3000))
    p_profonds = candidats.plafonds([tables[s] for s in cascade.PROFONDES], e, paliers=(3000,))
    courtes = candidats.plafonds(
        [tables[s] for s in cascade.COURTES]
        + [tables["voisins"], tables["cooc"], tables["deuxtours"]],
        e,
        paliers=(300,),
    )
    dire(
        f"plafond de l'union complète (profondes à 3 000/1 000, autres à 300) : "
        f"r {p['global'][3000]['rappel']:.4f} pl {p['global'][3000]['plafond']:.4f} ; "
        f"9 sources à 300 : pl {courtes['global'][300]['plafond']:.4f} ; "
        f"3 profondes seules : pl {p_profonds['global'][3000]['plafond']:.4f}"
    )
    for s in dict.fromkeys(e.scenario.tolist()):
        dire(
            f"   {s:<16} pl {p[s][3000]['plafond']:.4f} (9 à 300 : {courtes[s][300]['plafond']:.4f})"
        )


# --------------------------------------------------------------------------------------
# Étage 1
# --------------------------------------------------------------------------------------


def cos_paires(modele, dev, u_play, p_local, t):
    import torch

    sortie = np.empty(len(t), dtype=np.float32)
    with torch.no_grad():
        for a in range(0, len(t), 1_000_000):
            pp = torch.from_numpy(np.asarray(p_local[a : a + 1_000_000], np.int64)).to(dev)
            tt = torch.from_numpy(np.asarray(t[a : a + 1_000_000], np.int64)).to(dev)
            sortie[a : a + len(pp)] = (u_play[pp] * modele.morceaux(tt)).sum(1).cpu().numpy()
    return sortie


def lots_etage1(decoupe: str, modele, dev):
    """Union profonde + variables de l'étage 1, lot par lot (générateur de tables polars)."""
    import torch

    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    tables = cascade.lire_tables(decoupe)
    v = candidats.vue(vue_de(decoupe))
    compte = np.bincount(v.indices, minlength=v.n_morceaux)
    del v
    choix = lignes_de(decoupe, len(e))
    for a in range(0, len(choix), LOT):
        lot = choix[a : a + LOT]
        u = cascade.unir(tables, lot, ctx.freq)
        if e.masques_indptr is not None:
            u = union.etiqueter(u, e)
        sous = lancer.sous_entree(e, lot)
        u_play = torch.from_numpy(
            deuxtours.vecteurs_playlists(modele, *sous.visibles, sous.titres, dev)
        ).to(dev)
        p_local = np.searchsorted(lot, u["playlist_idx"].to_numpy())
        cos = cos_paires(modele, dev, u_play, p_local, u["track_idx"].to_numpy())
        u = cascade.variables_etage1(u, ctx.freq, sit, cos)
        u = cascade.parts_visibles(u, sit, ctx)
        yield u.with_columns(pl.Series("_rare", compte[u["track_idx"].to_numpy()] < 50))


def etage1(decoupes: list[str]) -> None:
    import lightgbm as lgb

    # apprentissage sur B (une playlist sur 4), négatifs sous-échantillonnés
    chemins_plis = [cascade.dossier() / f"etage1_pli{k}.txt" for k in (0, 1)]
    if not all(c.exists() for c in chemins_plis):
        dev, modele, *_ = modele_deuxtours("B")
        rng = np.random.default_rng(0)
        parts, colonnes, positifs, total = [], None, 0, 0
        with journal.Chrono() as c:
            for u in lots_etage1("B", modele, dev):
                colonnes = cascade.colonnes_etage1(u)
                y = u["etiquette"].to_numpy()
                positifs += int(y.sum())
                total += len(u)
                garde = (y == 1) | (rng.random(len(u)) < 0.10)
                parts.append(
                    u.filter(pl.Series(garde)).select(["playlist_idx", *colonnes, "etiquette"])
                )
        tab = pl.concat(parts, how="diagonal")
        dire(
            f"étage 1, table B : {total} couples, {positifs} cachés, {len(tab)} gardés, {c.duree_s:.0f} s"
        )
        # objectif de rappel (ORDRE 14) : lambdarank tronqué au nombre de survivants
        params = {"objective": "lambdarank", "lambdarank_truncation_level": cascade.K1 // 10,
                  "learning_rate": 0.1, "num_leaves": 63, "min_data_in_leaf": 200,
                  "feature_fraction": 0.8, "verbosity": -1, "num_threads": 12, "seed": 0}  # fmt: skip
        pli_de = (tab["playlist_idx"].to_numpy() // PAS_B) % 2
        for k in (0, 1):  # le modèle du pli k est appris sur l'AUTRE pli
            sous = tab.filter(pl.Series(pli_de != k))
            groupes = sous.group_by("playlist_idx", maintain_order=True).len()["len"].to_numpy()
            jeu = lgb.Dataset(
                sous.select(colonnes).to_numpy().astype(np.float32),
                sous["etiquette"].to_numpy(),
                group=groupes,
                feature_name=colonnes,
            )
            booster = lgb.train(params, jeu, 300)
            booster.save_model(str(chemins_plis[k]))
        imp = booster.feature_importance("gain")
        ordre = np.argsort(-imp)[:12]
        dire(
            "étage 1, importance : "
            + ", ".join(f"{colonnes[i]} {100 * imp[i] / imp.sum():.1f}" for i in ordre)
        )
        del modele
    plis = [lgb.Booster(model_file=str(c)) for c in chemins_plis]
    colonnes = plis[0].feature_name()
    for d in decoupes:
        dev, modele, *_ = modele_deuxtours(d)
        parts = []
        caches_union = caches_gardes = rares_union = 0
        par_k = dict.fromkeys(PALIERS_K, 0)
        par_k_rares = dict.fromkeys(PALIERS_K, 0)
        with journal.Chrono() as c:
            for u in lots_etage1(d, modele, dev):
                for col in colonnes:
                    if col not in u.columns:
                        u = u.with_columns(pl.lit(None, dtype=pl.Float32).alias(col))
                x = u.select(colonnes).to_numpy().astype(np.float32)
                if d == "B":  # hors pli : chaque playlist de B notée par le modèle de l'autre pli
                    pli = (u["playlist_idx"].to_numpy() // PAS_B) % 2
                    score = np.where(pli == 0, plis[0].predict(x), plis[1].predict(x))
                else:
                    score = 0.5 * (plis[0].predict(x) + plis[1].predict(x))
                g = cascade.garder(u, score)
                if "etiquette" in u.columns:
                    caches_union += int(u["etiquette"].sum())
                    caches_gardes += int(g["etiquette"].sum())
                    rang = g.select(
                        pl.col("etage1").rank("ordinal", descending=True).over("playlist_idx")
                    )["etage1"].to_numpy()
                    y = g["etiquette"].to_numpy()
                    rare = g["_rare"].to_numpy()
                    rares_union += int((u["etiquette"].to_numpy() * u["_rare"].to_numpy()).sum())
                    for k in PALIERS_K:
                        par_k[k] += int(y[rang <= k].sum())
                        par_k_rares[k] += int((y * rare)[rang <= k].sum())
                parts.append(g)
        surv = pl.concat(parts, how="diagonal")
        surv.write_parquet(cascade.dossier() / f"{d}_survivants.parquet", compression="zstd")
        perte = 1 - caches_gardes / max(caches_union, 1)
        dire(
            f"étage 1 sur {d} : {len(surv)} survivants ({cascade.K1} par playlist), cachés gardés "
            f"{caches_gardes} sur {caches_union} présents (perte {perte:.2%}), {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo"
        )
        if caches_union:
            dire(
                "  cachés gardés par palier : "
                + ", ".join(f"{k}: {1 - par_k[k] / caches_union:.1%} perdus" for k in PALIERS_K)
            )
            dire(
                f"  cachés rares (vus < 50 fois, {rares_union} présents) : "
                + ", ".join(
                    f"{k}: {1 - par_k_rares[k] / max(rares_union, 1):.1%} perdus" for k in PALIERS_K
                )
            )
        if d == "V":
            e = candidats.entree("V")
            t = surv.select("playlist_idx", "track_idx", pl.col("etage1").alias("score"))
            t = candidats.normaliser(
                t["playlist_idx"], t["track_idx"], t["score"], e.visibles, n_max=None
            )
            p = candidats.plafonds([t], e, paliers=(50, 300, cascade.K1))
            m = candidats.mesurer(
                t.filter(pl.col("rang") <= 300), e, candidats.vue("V").populaires()
            )
            dire(
                f"étage 1 seul sur V : score {m['score']['score']:.4f} ; pl@{cascade.K1} "
                f"{p['global'][cascade.K1]['plafond']:.4f} r@{cascade.K1} {p['global'][cascade.K1]['rappel']:.4f}"
            )
        del modele


# --------------------------------------------------------------------------------------
# Étage 2
# --------------------------------------------------------------------------------------

A_RETIRER = ("freq", "pop", "freq_ecart")


def table_etage2(decoupe: str, nom: str = "mac_cascade", a300: bool = False) -> list[str]:
    """Écrit les lots de l'étage 2 (variables du reclasseur arbitre sur les survivants)."""
    e = candidats.entree(decoupe)
    sit = variables.situation(e)
    ctx = variables.contexte(decoupe, suivi.dossier())
    surv = pl.read_parquet(cascade.dossier() / f"{decoupe}_survivants.parquet")
    if a300:  # comparaison (i) : les seuls candidats à 300 par source, mêmes variables
        rangs = [c for c in surv.columns if c.startswith("r_")]
        surv = surv.filter(pl.min_horizontal([pl.col(c).fill_null(10**6) for c in rangs]) <= 300)
    else:
        surv = cascade.garder(surv.drop("etage1"), surv["etage1"].to_numpy(), K2)
    sortie = table.dossier_table(decoupe, nom)
    sortie.mkdir(parents=True, exist_ok=True)
    for ancien in sortie.glob("lot-*.parquet"):
        ancien.unlink()
    playlists = np.unique(surv["playlist_idx"].to_numpy())
    base = [c for c in surv.columns if c[:2] in ("s_", "r_", "n_")]
    colonnes = None
    for numero, a in enumerate(range(0, len(playlists), LOT)):
        lot = surv.filter(pl.col("playlist_idx").is_in(playlists[a : a + LOT])).sort(
            ["playlist_idx", "track_idx"]
        )
        u = lot.select(["playlist_idx", "track_idx", *base])
        v = variables.calculer(u, sit, ctx)
        cles = ["playlist_idx", "track_idx"] + (["etiquette"] if "etiquette" in lot.columns else [])
        out = lot.select(cles).with_columns(
            [pl.Series(k, x) for k, x in v.items() if not k.startswith("m_") and k not in A_RETIRER]
        )
        t = lot["track_idx"].to_numpy()
        out = out.with_columns(lot["etage1"], lot["deuxtours_cos"], lot["freq_q"])
        out = cascade.quantile_par_playlist(out, ctx.pop[t], "pop_q")
        out = cascade.quantile_par_playlist(out, lot["etage1"].to_numpy(), "etage1_q")
        out.write_parquet(sortie / f"lot-{numero:04d}.parquet", compression="zstd")
        colonnes = [c for c in out.columns if c not in table.CLES]
    return colonnes


def etage2(n_tours: int = 300, a300: bool = False) -> None:
    nom = "mac_cascade300" if a300 else "mac_cascade"
    with journal.Chrono() as c:
        colonnes = table_etage2("B", nom, a300)
        table_etage2("V", nom, a300)
    dire(
        f"tables de l'étage 2 : {len(colonnes)} variables, {c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo"
    )
    params = dict(reclasseur.PARAMETRES) | {"lambdarank_truncation_level": K2}
    with journal.Chrono() as c:
        booster = reclasseur.entrainer(table.lots("B", nom), colonnes, params, n_tours)
        booster.save_model(str(cascade.dossier() / f"{nom.replace('mac_cascade', 'etage2')}.txt"))
        classement = reclasseur.predire(booster, table.lots("V", nom), colonnes)
    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    ref = candidats.lire("voisins", "V")
    pred = reclasseur.propositions(classement, e, secours=[ref], repli=repli)
    np.save(cascade.dossier() / f"pred_V_{nom}.npy", pred)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    s = notes.score()
    pair = np.arange(len(e)) % 2 == 0
    moit = [comparer.Notes(notes.ndcg[m], notes.recall[m]).score()["score"] for m in (pair, ~pair)]
    detail = notes.par_scenario(e.scenario)
    hors = e.scenario != "titre_seul"
    s_hors = comparer.Notes(notes.ndcg[hors], notes.recall[hors]).score()["score"]
    dire(
        f"{nom.upper()} sur V (étage 2 appris sur B/{PAS_B}) : score {s['score']:.4f} NDCG {s['ndcg']:.4f} "
        f"Recall {s['recall']:.4f} ; moitiés {moit[0]:.4f}/{moit[1]:.4f} ; hors titre seul {s_hors:.4f} ; {c.duree_s:.0f} s"
    )
    dire("  par scénario : " + " ".join(f"{k}={x['score']:.4f}" for k, x in detail.items()))
    dire(
        "  importance : "
        + ", ".join(f"{n} {g:.1f}" for n, g in reclasseur.importances(booster)[:20])
    )
    journal.journaliser(
        session="mac_ethan", modele=nom, parametres={"K1": cascade.K1, "B": f"1/{PAS_B}", "tours": n_tours},
        decoupe="V", score=s, par_scenario=detail, duree_s=c.duree_s, memoire_max_mo=pic_memoire_mo(),
        note=f"moitiés {moit[0]:.4f}/{moit[1]:.4f}",
    )  # fmt: skip


def predire(decoupe: str, nom: str = "cascade") -> None:
    """Étage 2 appris (etage2.txt) appliqué à une découpe dont les survivants existent :
    50 propositions par playlist, écrites en parquet d'entiers internes (`playlist_idx`,
    `track_idx`, `rang`) ; notées si la vérité existe (V2 : contrôle final seulement)."""
    import lightgbm as lgb

    booster = lgb.Booster(model_file=str(cascade.dossier() / "etage2.txt"))
    colonnes = booster.feature_name()
    with journal.Chrono() as c:
        table_etage2(decoupe)
        classement = reclasseur.predire(booster, table.lots(decoupe, "mac_cascade"), colonnes)
    e = candidats.entree(decoupe)
    repli = candidats.vue(vue_de(decoupe)).populaires()
    pred = reclasseur.propositions(
        classement, e, secours=[candidats.lire("voisins", decoupe)], repli=repli
    )
    if (pred < 0).any():
        raise ValueError("des listes ont moins de 50 propositions")
    n = len(e)
    sortie = cascade.dossier() / f"{decoupe}-predictions-{nom}.parquet"
    pl.DataFrame(
        {
            "playlist_idx": np.repeat(np.arange(n, dtype=np.int32), 50),
            "track_idx": pred.ravel().astype(np.int32),
            "rang": np.tile(np.arange(1, 51, dtype=np.int16), n),
        }
    ).write_parquet(sortie, compression="zstd")
    dire(f"{decoupe} : prédictions écrites -> {sortie} ({c.duree_s:.0f} s)")
    if e.masques_indptr is not None:
        notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
        detail = notes.par_scenario(e.scenario)
        dire(
            f"{decoupe} : score {notes.score()['score']:.4f} | "
            + " ".join(f"{k}={x['score']:.4f}" for k, x in detail.items())
        )
        journal.journaliser(
            session="mac_ethan", modele="cascade", parametres={"K1": cascade.K1}, decoupe=decoupe,
            score=notes.score(), par_scenario=detail, duree_s=c.duree_s, memoire_max_mo=pic_memoire_mo(),
        )  # fmt: skip


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "profond":
        for d in reste:
            profond(d)
    elif etape == "profond_dt":
        for d in reste:
            profond_dt(d)
    elif etape == "plafond":
        plafond()
    elif etape == "etage1":
        etage1(reste or ["V", "B"])
    elif etape == "etage2":
        etage2(a300=bool(reste and reste[0] == "300"))
    elif etape == "predire":
        for d in reste:
            predire(d)
    else:
        print(__doc__)
        sys.exit(1)
