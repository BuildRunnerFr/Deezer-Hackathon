"""ORDRE 30 (Mac de Titouan) : item2vec ordonné, colonnes de cosinus sur les couples de l'union.

word2vec skip-gram (gensim) sur les playlists de la vue, dans l'ordre des morceaux. Deux
entraînements : `candidats.vue("V")` (vue commune : aucun morceau caché de V, B, V2) sert à V, B
et V2 ; `candidats.vue("test")` (entraînement + graines du test) sert au test. gensim n'a pas de
roue pour Python 3.14 : la commande `w2v` tourne dans l'environnement à part (Python 3.12, hors
git) et n'importe que numpy et gensim ; les autres commandes importent `banc` (.venv).

    P=.venv/bin/python ; G=$DEEZER_CACHE/mac_titouan/venv_gensim/bin/python
    $P -X utf8 scripts/mac_titouan_i2v.py ordre                 # vérifie l'ordre des visibles
    $P -X utf8 scripts/mac_titouan_i2v.py corpus V              # puis corpus test
    $G -X utf8 scripts/mac_titouan_i2v.py w2v V                 # puis w2v test
    $P -X utf8 scripts/mac_titouan_i2v.py colonnes V,test       # fichiers, sans PRET
    $P -X utf8 scripts/mac_titouan_i2v.py controles             # CONTROLES.txt puis PRET V, test
    $P -X utf8 scripts/mac_titouan_i2v.py colonnes V2,B --pret  # PRET au fil de l'eau

Tout sous `$DEEZER_CACHE/mac_titouan/i2v/` (hors git) ; suivi dans `i2v/progres.log`.
Colonnes et conventions : `banc.mac_titouan.i2v`. Le score de V2 n'est jamais calculé.
"""

import json
import os
import resource
import subprocess
import sys
import threading
import time
from pathlib import Path

SESSION = "mac_titouan"
DOSSIER = Path(os.environ.get("DEEZER_CACHE", Path.home() / "deezer-cache")) / "mac_titouan" / "i2v"
ECHANGES = DOSSIER.parent.parent / "echanges"
REGLAGES = {
    "sg": 1,
    "window": 5,
    "vector_size": 128,
    "min_count": 5,
    "epochs": 5,
    "sample": 1e-4,
    "negative": 10,
    "workers": os.cpu_count() or 10,
    "seed": 1,
}
TRANCHE = 2000  # playlists par tranche écrite
N_JOBS = 8
N_ADVERSE = {"brut": 200_000, "equilibre_par_scenario": 40_000}  # couples par découpe (par scénario)
BASE = {"V": "V", "V2": "V", "B": "V", "test": "test"}
T0 = time.time()
_dernier = [0.0]


def swap() -> str:
    r = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True)
    return r.stdout.strip()


def pic_go() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9  # octets sur macOS


def log(msg: str, force: bool = True) -> None:
    if not force and time.time() - _dernier[0] < 60:
        return
    _dernier[0] = time.time()
    ligne = f"{time.strftime('%H:%M:%S')} [{time.time() - T0:6.0f} s, pic {pic_go():.1f} Go] {msg}"
    print(ligne, flush=True)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    with open(DOSSIER / "progres.log", "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


# --------------------------------------------------------------------------------------
# word2vec (environnement gensim : numpy + gensim seulement)
# --------------------------------------------------------------------------------------


def w2v(base: str) -> None:
    import logging

    import numpy as np
    from gensim.models import Word2Vec
    from gensim.models.callbacks import CallbackAny2Vec

    corpus = DOSSIER / f"corpus_{base}.txt"
    logging.basicConfig(
        filename=str(DOSSIER / f"gensim_{base}.log"),
        format="%(asctime)s %(message)s",
        level=logging.INFO,
    )
    fini = threading.Event()

    def battement():
        while not fini.wait(60):
            log(f"w2v {base} : en cours ({swap()})")

    threading.Thread(target=battement, daemon=True).start()

    class Epoque(CallbackAny2Vec):
        def __init__(self):
            self.n = 0

        def on_epoch_end(self, modele):
            self.n += 1
            log(f"w2v {base} : époque {self.n}/{REGLAGES['epochs']} finie ({swap()})")

    log(f"w2v {base} : début, {REGLAGES}, corpus {corpus} ({swap()})")
    debut = time.time()
    m = Word2Vec(corpus_file=str(corpus), callbacks=[Epoque()], **REGLAGES)
    duree = time.time() - debut
    fini.set()
    mots = np.array([int(k) for k in m.wv.index_to_key], dtype=np.int32)
    np.save(DOSSIER / f"vecteurs_{base}.npy", m.wv.vectors.astype(np.float32))
    np.save(DOSSIER / f"mots_{base}.npy", mots)
    autres = {
        k: getattr(m, k)
        for k in ("alpha", "min_alpha", "hs", "ns_exponent", "cbow_mean", "shrink_windows",
                  "max_final_vocab", "sorted_vocab", "batch_words")  # fmt: skip
        if hasattr(m, k)
    }
    import gensim

    infos = {
        "base": base,
        "reglages": REGLAGES,
        "autres_reglages_par_defaut": {k: (v if not isinstance(v, float) else float(v))
                                       for k, v in autres.items()},  # fmt: skip
        "gensim": gensim.__version__,
        "duree_s": round(duree),
        "pic_rss_go": round(pic_go(), 2),
        "vocabulaire": len(mots),
        "mots_corpus": int(m.corpus_total_words),
    }
    (DOSSIER / f"w2v_{base}.json").write_text(json.dumps(infos, indent=1, default=str))
    log(f"w2v {base} : fini {infos}")


# --------------------------------------------------------------------------------------
# Côté banc (.venv)
# --------------------------------------------------------------------------------------


def ordre() -> None:
    """Vérifie que la vue garde les visibles de V, B, V2 (et du test) dans l'ordre de la
    playlist : ligne de la vue = visibles de l'entrée, et visibles = sous-suite croissante de la
    playlist d'origine (début exact hors scénario `titre_25_hasard`)."""
    import numpy as np

    from banc import cache, candidats

    socle = cache.charger()
    ti, tx = np.asarray(socle.train_indptr), socle.train_indices
    rapport = {}
    v = candidats.vue("V")
    for d in ("V", "B", "V2"):
        e = candidats.entree(d)
        egal = croissant = debut = 0
        hasard_croissant = hasard = 0
        for i in range(len(e)):
            r = int(e.lignes[i])
            vis = np.asarray(e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]])
            ligne_vue = np.asarray(v.indices[v.indptr[r] : v.indptr[r + 1]])
            egal += bool(np.array_equal(ligne_vue, vis))
            orig = np.asarray(tx[ti[r] : ti[r + 1]])
            ou = {int(x): k for k, x in enumerate(orig)}
            pos = np.array([ou.get(int(x), -1) for x in vis])
            ok = bool((pos >= 0).all() and np.all(np.diff(pos) > 0))
            if e.scenario[i] == candidats.HASARD:
                hasard += 1
                hasard_croissant += ok
            else:
                croissant += ok
                debut += bool(ok and np.array_equal(pos, np.arange(len(vis))))
        n_h = len(e) - hasard
        rapport[d] = {"playlists": len(e), "ligne_vue_egale_visibles": egal,
                      "ordonnes_croissants": croissant, "ordonnes_debut_exact": debut,
                      "non_hasard": n_h, "hasard": hasard,
                      "hasard_croissants": hasard_croissant}  # fmt: skip
        log(f"ordre {d} : {rapport[d]}")
    del v
    vt = candidats.vue("test")
    e = candidats.entree("test")
    egal = sum(
        np.array_equal(
            vt.indices[vt.indptr[int(e.lignes[i])] : vt.indptr[int(e.lignes[i]) + 1]],
            e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]],
        )
        for i in range(len(e))
    )
    rapport["test"] = {"playlists": len(e), "ligne_vue_egale_visibles": int(egal),
                       "note": "ordre = celui du fichier de test (pas de vérité à comparer)"}  # fmt: skip
    log(f"ordre test : {rapport['test']}")
    (DOSSIER / "ordre.json").write_text(json.dumps(rapport, indent=1, ensure_ascii=False))


def corpus(base: str) -> None:
    from banc import candidats
    from banc.mac_titouan import i2v

    v = candidats.vue(base)
    chemin = DOSSIER / f"corpus_{base}.txt"
    prov = chemin.with_suffix(".tmp")
    n = i2v.ecrire_corpus(v.indptr, v.indices, prov)
    prov.replace(chemin)
    log(f"corpus {base} : {n} lignes, {len(v.indices)} mots, "
        f"{chemin.stat().st_size / 2**20:.0f} Mo -> {chemin}")  # fmt: skip


def charger_vecteurs(base: str, n_morceaux: int):
    import numpy as np

    from banc.mac_titouan import i2v

    unit = i2v.normer(np.load(DOSSIER / f"vecteurs_{base}.npy"))
    ligne = i2v.table_inverse(np.load(DOSSIER / f"mots_{base}.npy"), n_morceaux)
    return unit, ligne


def colonnes(decoupes: list[str], pret: bool) -> None:
    import gc

    import numpy as np
    import polars as pl
    import pyarrow as pa
    import pyarrow.parquet as pq

    from banc import candidats
    from banc.mac_titouan import i2v

    charge = None
    for d in decoupes:
        base = BASE[d]
        e = candidats.entree(d)
        if charge is None or charge[0] != base:
            charge = None
            gc.collect()
            charge = (base, *charger_vecteurs(base, 0))
            log(f"vecteurs {base} chargés {charge[1].shape} ({swap()})")
        _, unit, ligne = charge
        t = pl.read_parquet(ECHANGES / f"pc-{d}-union_couples.parquet",
                            columns=["playlist_idx", "track_idx"])  # fmt: skip
        p_all = t["playlist_idx"].to_numpy()
        i2v.bornes(p_all)
        sortie = DOSSIER / f"mac_titouan-{d}-i2v.parquet"
        prov = sortie.with_suffix(".tmp")
        n_pl = int(p_all.max()) + 1 if len(p_all) else 0
        writer, nan, lignes = None, dict.fromkeys(i2v.COLONNES, 0), 0
        debut_t = time.time()
        for debut in range(0, n_pl, TRANCHE):
            a, z = np.searchsorted(p_all, [debut, debut + TRANCHE])
            tr = t.slice(int(a), int(z - a))
            c = i2v.colonnes(tr["playlist_idx"].to_numpy(), tr["track_idx"].to_numpy(), unit,
                             ligne, e.visibles_indptr, e.visibles_indices)  # fmt: skip
            for k in i2v.COLONNES:
                nan[k] += int(np.isnan(c[k]).sum())
            tab = pa.table({"playlist_idx": tr["playlist_idx"].to_arrow(),
                            "track_idx": tr["track_idx"].to_arrow(),
                            **{k: pa.array(c[k]) for k in i2v.COLONNES}})  # fmt: skip
            if writer is None:
                writer = pq.ParquetWriter(prov, tab.schema, compression="zstd")
            writer.write_table(tab)
            lignes += len(tr)
            log(f"colonnes {d} : {min(debut + TRANCHE, n_pl)}/{n_pl} playlists, {lignes} couples "
                f"({swap()})", force=False)  # fmt: skip
        writer.close()
        assert lignes == len(t)
        prov.replace(sortie)
        lg = np.full(len(t), -1, dtype=np.int64)
        tt = t["track_idx"].to_numpy().astype(np.int64)
        lg[tt < len(ligne)] = ligne[tt[tt < len(ligne)]]
        w2 = json.loads((DOSSIER / f"w2v_{base}.json").read_text())
        infos = {
            "ordre": 30,
            "decoupe": d,
            "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
            "lignes": lignes,
            "source_couples": f"pc-{d}-union_couples.parquet (mêmes lignes, même ordre)",
            "modele": f"word2vec skip-gram ordonné sur candidats.vue({base!r})",
            "entrainement": w2,
            "parts_nan": {k: round(v / max(lignes, 1), 4) for k, v in nan.items()},
            "part_candidat_sans_vecteur": round(float((lg < 0).mean()), 4),
            "conventions": i2v.__doc__.split("Conventions : ")[1].strip(),
            "duree_s": round(time.time() - debut_t),
        }
        sortie.with_suffix(".json").write_text(json.dumps(infos, indent=1, ensure_ascii=False))
        msg = f"{sortie} {sortie.with_suffix('.json')}"
        log(f"colonnes {d} écrites : {lignes} lignes, NaN {infos['parts_nan']} ({swap()})")
        if pret:
            log(f"PRET {msg}")
        del t, p_all, lg, tt
        gc.collect()


def controles() -> None:
    import lightgbm as lgb
    import numpy as np
    import polars as pl
    from sklearn.metrics import roc_auc_score
    from sklearn.model_selection import GroupKFold

    from banc import candidats, journal
    from banc.mac_titouan import i2v

    texte = [f"ORDRE 30, contrôles item2vec ordonné ({time.strftime('%Y-%m-%d %H:%M:%S')})", ""]
    cols = list(i2v.COLONNES)
    # (1) AUC interne sur V
    e = candidats.entree("V")
    t = pl.read_parquet(DOSSIER / "mac_titouan-V-i2v.parquet")
    p = t["playlist_idx"].to_numpy().astype(np.int64)
    tr = t["track_idx"].to_numpy().astype(np.int64)
    base = np.int64(10**9)
    cles = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr)) * base
    cles += np.asarray(e.masques_indices, dtype=np.int64)
    y = np.isin(p * base + tr, cles)
    texte.append(f"(1) AUC interne sur V : {len(t)} couples, {y.mean():.4f} cachés ; caché contre "
                 "non caché dans la même playlist, moyenne sur les playlists qui ont les deux.")  # fmt: skip
    texte.append("    definis = NaN retirés avant le calcul ; nan_bas = NaN rangés sous toute valeur.")
    internes = {}
    for c in cols:
        v = t[c].to_numpy()
        a = i2v.auc_par_playlist(p, v, y)
        nan_pos, nan_neg = float(np.isnan(v[y]).mean()), float(np.isnan(v[~y]).mean())
        internes[c] = a | {"nan_caches": round(nan_pos, 4), "nan_non_caches": round(nan_neg, 4)}
        texte.append(f"    {c:<18} definis {a['definis']:.4f} ({a['definis_playlists']} pl.)  "
                     f"nan_bas {a['nan_bas']:.4f} ({a['nan_bas_playlists']} pl.)  "
                     f"NaN : cachés {nan_pos:.4f}, non cachés {nan_neg:.4f}")  # fmt: skip
        log(f"contrôle interne {c} : {internes[c]}")
    sc_v = e.scenario
    del t, p, tr, y
    # (2) AUC adverse V contre test
    et = candidats.entree("test")
    sc_t = et.scenario
    rng = np.random.default_rng(30)
    tabs = {}
    for d, sc in (("V", sc_v), ("test", sc_t)):
        x = pl.read_parquet(DOSSIER / f"mac_titouan-{d}-i2v.parquet")
        x = x.with_columns(pl.Series("scenario", np.asarray(sc, dtype=str)[x["playlist_idx"].to_numpy()]))
        tabs[d] = x
    texte.append("")
    texte.append("(2) AUC adverse V contre test : LightGBM (200 arbres, 31 feuilles) sur les 4 "
                 "colonnes (NaN laissés à LightGBM), validation croisée 5 plis groupés par playlist.")  # fmt: skip
    parts_sc = {d: tabs[d].group_by("scenario").len().sort("scenario") for d in tabs}
    texte.append(f"    couples par scénario V : {dict(parts_sc['V'].iter_rows())}")
    texte.append(f"    couples par scénario test : {dict(parts_sc['test'].iter_rows())}")

    def echantillon(par_scenario: bool, n: int):
        morceaux = []
        for k, d in enumerate(("V", "test")):
            x = tabs[d]
            if par_scenario:
                sous = []
                for s in sorted(set(sc_v.tolist()) & set(sc_t.tolist())):
                    xs = x.filter(pl.col("scenario") == s)
                    sous.append(xs[rng.choice(len(xs), min(n, len(xs)), replace=False)])
                x = pl.concat(sous)
            else:
                x = x[rng.choice(len(x), n, replace=False)]
            morceaux.append(x.with_columns(pl.lit(k).alias("y"),
                                           (pl.col("playlist_idx") + k * 10**7).alias("g")))  # fmt: skip
        return pl.concat(morceaux)

    def auc_cv(x, feats):
        X = x.select(feats).to_numpy().astype(np.float32)
        yy, g = x["y"].to_numpy(), x["g"].to_numpy()
        pred = np.zeros(len(yy))
        for a, b in GroupKFold(5).split(X, yy, g):
            m = lgb.LGBMClassifier(n_estimators=200, num_leaves=31, learning_rate=0.05,
                                   subsample=0.8, subsample_freq=1, colsample_bytree=1.0,
                                   verbose=-1, n_jobs=N_JOBS)  # fmt: skip
            m.fit(X[a], yy[a])
            pred[b] = m.predict_proba(X[b])[:, 1]
        return float(roc_auc_score(yy, pred))

    adverse = {}
    for nom, par_sc in (("brut", False), ("equilibre_par_scenario", True)):
        n = N_ADVERSE[nom]
        x = echantillon(par_sc, n)
        r = {"couples": len(x), "toutes": round(auc_cv(x, cols), 4)}
        for c in cols:
            r[c] = round(auc_cv(x, [c]), 4)
        # la seule présence d'un NaN (couverture) comme variable
        r["indicateur_nan"] = round(auc_cv(x.with_columns(
            pl.col("i2v_cos_max").is_nan().cast(pl.Float32).alias("nan")), ["nan"]), 4)  # fmt: skip
        adverse[nom] = r
        texte.append(f"    {nom} ({len(x)} couples, moitié V moitié test) : {r}")
        log(f"contrôle adverse {nom} : {r}")
    # parts de NaN par scénario et découpe
    for d in tabs:
        g = tabs[d].group_by("scenario").agg(pl.col("i2v_cos_max").is_nan().mean()).sort("scenario")
        texte.append(f"    part NaN (i2v_cos_max) par scénario, {d} : "
                     f"{ {s: round(v, 4) for s, v in g.iter_rows()} }")  # fmt: skip
    seuil = adverse["brut"]["toutes"] <= 0.55 and adverse["equilibre_par_scenario"]["toutes"] <= 0.55
    texte.append("")
    texte.append(f"    VERDICT adverse (seuil 0,55) : {'SOUS LE SEUIL' if seuil else 'AU-DESSUS DU SEUIL'}")
    (DOSSIER / "CONTROLES.txt").write_text("\n".join(texte) + "\n", encoding="utf-8")
    log(f"CONTROLES écrits : {DOSSIER / 'CONTROLES.txt'}")
    meilleur = max(internes, key=lambda c: internes[c]["definis"])
    w2 = json.loads((DOSSIER / "w2v_V.json").read_text())
    journal.journaliser(
        session=SESSION,
        modele="i2v_ordonne",
        parametres=REGLAGES | {"vue": "V (V, B, V2) et test (test)"},
        decoupe="V",
        score={"score": internes[meilleur]["definis"], "ndcg": 0.0, "recall": 0.0},
        duree_s=float(w2["duree_s"]),
        memoire_max_mo=float(max(w2["pic_rss_go"], pic_go()) * 1000),
        note=f"ORDRE 30 colonnes i2v sur couples de l'union ; score = AUC interne (definis) de "
        f"{meilleur} sur V (pas un score officiel) ; internes {json.dumps(internes)} ; "
        f"adverse {json.dumps(adverse)}",
    )
    if seuil:
        for d in ("V", "test"):
            s = DOSSIER / f"mac_titouan-{d}-i2v.parquet"
            log(f"PRET {s} {s.with_suffix('.json')}")
    else:
        log("AUC adverse au-dessus de 0,55 : V et test NON déclarés PRET (voir CONTROLES.txt)")
        sys.exit(3)


def main(args):
    DOSSIER.mkdir(parents=True, exist_ok=True)
    c = args[0]
    if c == "w2v":
        w2v(args[1])
    elif c == "ordre":
        ordre()
    elif c == "corpus":
        corpus(args[1])
    elif c == "colonnes":
        colonnes(args[1].split(","), "--pret" in args)
    elif c == "controles":
        controles()
    else:
        raise SystemExit(__doc__)


if __name__ == "__main__":
    main(sys.argv[1:])
