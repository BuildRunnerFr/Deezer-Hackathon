"""Mac de Titouan, ORDRE 5 : `artiste_vote` profond et choix du morceau dans li'artiste.

    uv run python -X utf8 scripts/mac_titouan_ordre5.py mesure          # V : (1) et (2)
    uv run python -X utf8 scripts/mac_titouan_ordre5.py produire V test B4

`mesure` parcourt V deux fois (votes des voisines recalculés à chaque passage) :
  passage 1 : lignes candidates (300 artistes votés × morceaux votés + 150 plus fréquents),
              `artiste_vote` à 3 000 candidats (vote(a) × part^0,5), rangs des cachés dans leur
              artiste pour les classements (a)(b)(c)(d), échantillon d'entraînement ;
  LightGBM entraîné sur la moitié paire (noté sur li'impaire) et inversement ;
  passage 2 : source reclassée par le modèle, rangs dans li'artiste du modèle.
Puis le hors-union profond (voisins et cooc à 3 000 de li'autre Mac + sources courtes à 300).
Règle anti-fuite : la vue seule nourrit les candidats ; tout morceau de compte nul dans la vue
est retiré de TOUTES les listes (les nôtres et celles de li'union) avant mesure. V2 jamais lu.
`produire` écrit les listes profondes (1 000 par playlist) sous
$DEEZER_CACHE/mac_titouan/profond/<decoupe>_artiste_vote.parquet (B4 = playlists de B dont
playlist_idx % 4 == 0, numérotées comme dans B).
"""

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats, journal, ressources
from banc.mac_titouan import artistes as ar
from banc.mac_titouan import choix_morceau as cm
from banc.mac_titouan import suivi
from banc.modeles import creux
from banc.modeles.voisins_playlists import Voisinage

SESSION = "mac_titouan"
N_ARTISTES = 300
N_REPLI = 150
N_PROFOND = 3000
LOT = 150
TAUX_NEGATIFS = 0.015
COURTES = ("jumeaux", "titre", "suites", "artiste", "album", "vecteurs_propages")
PROFONDES = ("voisins", "cooc")
PARAMS_LGB = {
    "objective": "binary", "learning_rate": 0.08, "num_leaves": 31, "min_data_in_leaf": 200,
    "feature_fraction": 0.9, "bagging_fraction": 0.8, "bagging_freq": 1, "lambda_l2": 1.0,
    "num_threads": 8, "verbose": -1, "seed": 7,
}  # fmt: skip
N_ARBRES = 150
dire = suivi.dire
ESSAI = bool(os.environ.get("ORDRE5_N"))  # essai rapide : ni journal ni fichiers définitifs


def dossier(nom: str) -> Path:
    d = cache.dossier_derive("mac_titouan") / nom
    d.mkdir(parents=True, exist_ok=True)
    return d


def lgb():
    import lightgbm  # lib_lightgbm.dylib : rpath ajouté vers torch/lib/libomp.dylib (.venv)

    return lightgbm


# --------------------------------------------------------------------------------------
# Préparation
# --------------------------------------------------------------------------------------


def normes(socle) -> np.ndarray:
    f = dossier("ordre5") / "normes_vecteurs.npy"
    if f.exists():
        return np.load(f)
    n = cm.normes_vecteurs(socle.embeddings)
    np.save(f, n)
    return n


def repli_centres(decoupe: str, choix: np.ndarray):
    """CSR des 20 premiers candidats de `voisins` (repli du centre sans visible), pour les
    playlists `choix` de la découpe (renumérotées 0..len(choix)-1)."""
    n = len(choix)
    nouveau = np.full(int(choix.max(initial=0)) + 1, -1, dtype=np.int64)
    nouveau[choix] = np.arange(n)
    for source in ("voisins", "voisins_oeuvre"):
        if candidats.chemin(source, decoupe).exists():
            t = candidats.lire(source, decoupe).filter(
                (pl.col("rang") <= 20) & (pl.col("playlist_idx") <= int(choix.max(initial=0)))
            )
            li = nouveau[t["playlist_idx"].to_numpy().astype(np.int64)]
            t = t.filter(li >= 0)
            li = li[li >= 0]
            indptr = np.searchsorted(li, np.arange(n + 1))
            return indptr, t["track_idx"].to_numpy(), source
    return None, None, "aucun"


def preparer(decoupe_vue: str, e, choix):
    socle = cache.charger()
    m = socle.morceaux
    artiste = m["artiste"].to_numpy().astype(np.int64)
    v = candidats.vue(decoupe_vue)
    comptes = np.bincount(v.indices, minlength=v.n_morceaux)
    catalogue = ar.Catalogue(artiste, comptes, int(artiste.max()) + 1, n_max=N_REPLI)
    nm = normes(socle)
    ri, rx, source_repli = repli_centres(e.nom, choix)
    centres = cm.centres(e.visibles_indptr, e.visibles_indices, socle.embeddings, nm, ri, rx)
    titre_vis = np.array([x is not None for x in e.titres])
    ctx = cm.Contexte(artiste, m["album"].to_numpy(), comptes, catalogue.part,
                      m["popularity_rank"].to_numpy(), socle.embeddings, nm, centres,
                      e.visibles_indptr, e.visibles_indices, titre_vis)  # fmt: skip
    modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
    pa = ar.matrice_artistes(artiste, modele.n_colonnes, int(artiste.max()) + 1)
    return modele, catalogue, ctx, pa, comptes, source_repli


def parcourir(modele, e, ctx, catalogue, pa):
    for debut, votes in ar.votes_par_lot(modele, e, ar.REGLAGES_REFERENCE, LOT):
        n_l = votes.shape[0]
        art_l, art_a, art_v = ar.top_artistes(votes @ pa, N_ARTISTES)
        rg = ar.rangs(art_l)
        max_vote = creux.max_par_ligne(votes).astype(np.float64)
        li, t, pos, direct = cm.lignes_artistes(
            creux.lignes_de(votes), votes.indices, votes.data, art_l, art_a, ctx.artiste,
            catalogue, N_REPLI,
        )  # fmt: skip
        del votes
        _, li, t, a, va, part_a, f, rangs, groupe = cm.caracteristiques(
            li, t, pos, direct, art_l, art_a, art_v, rg, max_vote, debut, ctx
        )
        yield debut, n_l, art_l, art_a, li, t, a, va, part_a, f, rangs


def top_n(li, t, s, n):
    """Triplets (ligne, morceau, score) des `n` meilleurs de chaque ligne, triés."""
    ordre = np.lexsort((t, -s, li))
    li, t, s = li[ordre], t[ordre], s[ordre]
    rg = ar.rangs(li)
    g = rg <= n
    return li[g], t[g], s[g].astype(np.float32)


# --------------------------------------------------------------------------------------
# Mesures
# --------------------------------------------------------------------------------------


class Verite:
    BASE = np.int64(10**8)

    def __init__(self, e):
        self.n = len(e)
        self.indptr = np.asarray(e.masques_indptr, dtype=np.int64)
        self.nb = np.diff(self.indptr)
        self.ligne = np.repeat(np.arange(self.n, dtype=np.int64), self.nb)
        self.morceau = np.asarray(e.masques_indices, dtype=np.int64)
        cles = self.ligne * self.BASE + self.morceau
        self.ordre = np.argsort(cles)
        self.cles = cles[self.ordre]
        pair = np.arange(self.n) % 2 == 0
        g = {"global": np.ones(self.n, dtype=bool)}
        g |= {str(s): e.scenario == s for s in dict.fromkeys(e.scenario.tolist())}
        self.groupes = g | {"moitie_paire": pair, "moitie_impaire": ~pair}

    def etiquettes(self, lignes, morceaux) -> np.ndarray:
        """Vrai si (ligne, morceau) est un caché."""
        c = np.asarray(lignes, np.int64) * self.BASE + np.asarray(morceaux, np.int64)
        p = np.minimum(np.searchsorted(self.cles, c), len(self.cles) - 1)
        return self.cles[p] == c

    def trouves(self, lignes, morceaux, drapeau=None) -> np.ndarray:
        """Drapeau par caché (ordre de `masques`) : présent parmi les (lignes, morceaux)."""
        drapeau = np.zeros(len(self.cles), bool) if drapeau is None else drapeau
        c = np.asarray(lignes, np.int64) * self.BASE + np.asarray(morceaux, np.int64)
        p = np.minimum(np.searchsorted(self.cles, c), len(self.cles) - 1)
        ok = self.cles[p] == c
        drapeau[self.ordre[p[ok]]] = True
        return drapeau

    def parts(self, drapeau, plafond=False) -> dict:
        compte = np.bincount(self.ligne[drapeau], minlength=self.n)
        if plafond:
            compte = np.minimum(compte, 50)
        par_pl = compte / np.maximum(self.nb, 1)
        return {nom: round(float(par_pl[c].mean()), 4) for nom, c in self.groupes.items()}


def union_profonde(verite, comptes, filtre: bool):
    """Drapeau par caché : trouvé par li'union profonde (voisins, cooc à 3 000 + courtes à 300)."""
    drapeau = np.zeros(len(verite.cles), bool)
    base = cache.dossier_derive("mac_ethan") / "profond"
    tables = [(s, pl.read_parquet(base / f"V_{s}.parquet", columns=["playlist_idx", "track_idx",
               "rang"]).filter(pl.col("rang") <= N_PROFOND)) for s in PROFONDES]  # fmt: skip
    tables += [(s, candidats.lire(s, "V").filter(pl.col("rang") <= 300)) for s in COURTES]
    for _s, t in tables:
        lg, tr = t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy()
        if filtre:
            g = comptes[tr] > 0
            lg, tr = lg[g], tr[g]
        verite.trouves(lg, tr, drapeau)
    return drapeau


def mesurer_liste(nom, lignes, morceaux, scores, verite, union, e, repli, chrono):
    rg = ar.rangs(lignes)
    res = {}
    for k in (300, 1000, 3000):
        g = rg <= k
        tr = verite.trouves(lignes[g], morceaux[g])
        hors = tr & ~union
        res[f"r@{k}"] = verite.parts(tr)
        res[f"hors_union_{k}"] = {
            "nombre": int(hors.sum()),
            "part_micro": round(float(hors.mean()), 4),
            "moyenne_par_playlist": verite.parts(hors),
            "union_rappel_avec": verite.parts(union | tr)["global"],
            "union_plafond_avec": verite.parts(union | tr, plafond=True)["global"],
        }
    t300 = pl.DataFrame(
        {
            "playlist_idx": lignes[rg <= 300],
            "track_idx": morceaux[rg <= 300],
            "score": scores[rg <= 300],
            "rang": rg[rg <= 300],
        }
    ).cast(candidats.SCHEMA)
    m = candidats.mesurer([t300], e, repli)
    res["score_seule_300"] = round(m["score"]["score"], 4)
    if not ESSAI:
        journal.journaliser(
        session=SESSION, modele=nom, parametres={"n_artistes": N_ARTISTES, "n_repli": N_REPLI,
        "voisins": ar.REGLAGES_REFERENCE.en_dict(), "filtre_comptes_nuls": True},
        decoupe="V", score=m["score"], par_scenario=m["par_scenario"], duree_s=chrono.duree_s,
        memoire_max_mo=chrono.pic_mo,
        note=(f"r@1000 {res['r@1000']['global']} r@3000 {res['r@3000']['global']} ; hors union "
              f"profonde @1000 {res['hors_union_1000']['part_micro']} @3000 "
              f"{res['hors_union_3000']['part_micro']}"),
    )  # fmt: skip
    return res


def ecrire_liste(chemin: Path, lignes, morceaux, scores, parametres: dict):
    rg = ar.rangs(lignes)
    t = pl.DataFrame({"playlist_idx": lignes, "track_idx": morceaux, "score": scores,
                      "rang": rg}).cast(candidats.SCHEMA)  # fmt: skip
    t.write_parquet(chemin, compression="zstd")
    chemin.with_suffix(".json").write_text(json.dumps({
        "source": "artiste_vote", "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "lignes": len(t), "playlists_servies": int(t["playlist_idx"].n_unique()),
        "rang_max": int(rg.max(initial=0)), "parametres": parametres,
    }, indent=1, ensure_ascii=False))  # fmt: skip
    return chemin


# --------------------------------------------------------------------------------------
# Étape « mesure » (V)
# --------------------------------------------------------------------------------------


def mesure():
    e = candidats.entree("V")
    choix = np.arange(len(e))
    if os.environ.get("ORDRE5_N"):  # essai rapide sur les premières playlists
        choix = np.arange(int(os.environ["ORDRE5_N"]))
        e = sous_entree(e, choix)
    verite = Verite(e)
    repli = candidats.vue("V").populaires()
    with suivi.Etape("préparation V"):
        modele, catalogue, ctx, pa, comptes, source_repli = preparer("V", e, choix)
    dire(f"repli du centre (titre seul) : {source_repli}")
    rng = np.random.default_rng(7)
    n = len(e)
    succes = {c: {5: np.zeros(n), 20: np.zeros(n)} for c in cm.CLASSEMENTS + ("e_modele",)}
    denom = np.zeros(n)
    dans_lignes = np.zeros(n)
    base_l, base_t, base_s, ech_x, ech_y, ech_l = [], [], [], [], [], []
    with suivi.Etape("passage 1 (V)") as c1:
        for debut, n_l, art_l, art_a, li, t, _a, va, part_a, f, rangs in parcourir(
            modele, e, ctx, catalogue, pa
        ):
            lg = debut + li
            y = verite.etiquettes(lg, t)
            # dénominateur : cachés dont li'artiste est parmi les 300 votés
            h0, h1 = verite.indptr[debut], verite.indptr[debut + n_l]
            hl = verite.ligne[h0:h1] - debut
            ha = ctx.artiste[verite.morceau[h0:h1]]
            NART = np.int64(ctx.artiste.max() + 2)
            dedans = (ha >= 0) & np.isin(hl * NART + ha, art_l * NART + art_a)
            denom[debut : debut + n_l] = np.bincount(hl[dedans], minlength=n_l)
            dans_lignes[debut : debut + n_l] = np.bincount(li[y], minlength=n_l)
            for c, r in rangs.items():
                for k in (5, 20):
                    succes[c][k][debut : debut + n_l] = np.bincount(li[y & (r <= k)], minlength=n_l)
            s = va * part_a**0.5
            bl, bt, bs = top_n(li, t, s, N_PROFOND)
            base_l.append(bl + debut), base_t.append(bt), base_s.append(bs)
            g = y | (rng.random(len(y)) < TAUX_NEGATIFS)
            ech_x.append(cm.matrice({k: v[g] for k, v in f.items()}))
            ech_y.append(y[g]), ech_l.append(lg[g])
            if (debut // LOT) % 10 == 0:
                dire(f"passage 1 : {debut + n_l}/{n} playlists, {len(t) / n_l:.0f} lignes/pl")
    base_l, base_t, base_s = (np.concatenate(x) for x in (base_l, base_t, base_s))
    ech_x, ech_y, ech_l = np.concatenate(ech_x), np.concatenate(ech_y), np.concatenate(ech_l)
    d = dossier("ordre5_essai" if ESSAI else "ordre5")
    ecrire_liste(d / "V_artiste_vote_base_3000.parquet", base_l, base_t, base_s,
                 {"classement": "vote(a) x part^0,5", "n_artistes": N_ARTISTES,
                  "n_repli": N_REPLI})  # fmt: skip
    dire(f"échantillon : {len(ech_y)} lignes, {int(ech_y.sum())} cachés")

    # LightGBM : moitié paire -> note li'impaire, et inversement ; puis tout V (pour produire)
    L = lgb()
    modeles = {}
    with suivi.Etape("entraînement LightGBM"):
        for nom, choix in (("pair", ech_l % 2 == 0), ("impair", ech_l % 2 == 1),
                           ("tout", np.ones(len(ech_l), bool))):  # fmt: skip
            ds = L.Dataset(ech_x[choix], ech_y[choix].astype(np.float32),
                           feature_name=list(cm.NOMS), free_raw_data=True)  # fmt: skip
            modeles[nom] = L.train(PARAMS_LGB, ds, num_boost_round=N_ARBRES)
            modeles[nom].save_model(str(d / f"lgb_{nom}.txt"))
    importance = dict(zip(cm.NOMS, modeles["tout"].feature_importance("gain").round(0).tolist(),
                          strict=True))  # fmt: skip
    del ech_x, ech_y, ech_l

    mod_l, mod_t, mod_s = [], [], []
    with suivi.Etape("passage 2 (V)") as c2:
        for debut, n_l, _al, _aa, li, t, a, _va, _pa, f, _r in parcourir(
            modele, e, ctx, catalogue, pa
        ):
            lg = debut + li
            y = verite.etiquettes(lg, t)
            x = cm.matrice(f)
            p = np.empty(len(t))
            pair = lg % 2 == 0
            if pair.any():
                p[pair] = modeles["impair"].predict(x[pair], num_threads=8)
            if (~pair).any():
                p[~pair] = modeles["pair"].predict(x[~pair], num_threads=8)
            NART = np.int64(ctx.artiste.max() + 2)
            r = cm.rangs_groupes(li * NART + a, p, np.zeros(len(t)), t)
            for k in (5, 20):
                succes["e_modele"][k][debut : debut + n_l] = np.bincount(
                    li[y & (r <= k)], minlength=n_l
                )
            ml, mt, ms = top_n(li, t, p + 1e-9, N_PROFOND)
            mod_l.append(ml + debut), mod_t.append(mt), mod_s.append(ms)
            if (debut // LOT) % 10 == 0:
                dire(f"passage 2 : {debut + n_l}/{n} playlists")
    del modele
    mod_l, mod_t, mod_s = (np.concatenate(x) for x in (mod_l, mod_t, mod_s))
    ecrire_liste(d / "V_artiste_vote_lgb_3000.parquet", mod_l, mod_t, mod_s,
                 {"classement": "LightGBM (moitié croisée)", "n_artistes": N_ARTISTES,
                  "n_repli": N_REPLI})  # fmt: skip

    # (2) part des cachés dans les 5 / 20 premiers de leur artiste
    res = {"temps": dict(suivi.Etape.journal), "source_repli_centre": source_repli,
           "importance_gain": importance, "choix_morceau": {}}  # fmt: skip
    groupes = verite.groupes
    for c, sk in succes.items():
        ligne = {}
        for k in (5, 20):
            ligne[f"@{k}"] = {g: round(float(sk[k][m].sum() / max(denom[m].sum(), 1)), 4)
                              for g, m in groupes.items()}  # fmt: skip
        res["choix_morceau"][c] = ligne
    res["choix_morceau"]["plafond_lignes"] = {
        g: round(float(dans_lignes[m].sum() / max(denom[m].sum(), 1)), 4)
        for g, m in groupes.items()
    }
    res["caches_artiste_top300"] = {
        "nombre": int(denom.sum()),
        "part_des_caches": round(float(denom.sum() / len(verite.cles)), 4),
    }
    dire(json.dumps(res["choix_morceau"], ensure_ascii=False))
    for c in succes if not ESSAI else []:
        journal.journaliser(
            session=SESSION, modele=f"choix_morceau_{c}", parametres={"n_artistes": N_ARTISTES,
            "n_repli": N_REPLI, "filtre_comptes_nuls": True}, decoupe="V",
            score={"score": res["choix_morceau"][c]["@20"]["global"]},
            duree_s=c1.duree_s, memoire_max_mo=max(c1.pic_mo, c2.pic_mo),
            note=(f"part des cachés dans les 5/20 premiers de leur artiste : "
                  f"{res['choix_morceau'][c]['@5']['global']} / "
                  f"{res['choix_morceau'][c]['@20']['global']} (score = @20)"),
        )  # fmt: skip

    fin_mesure(res, e, verite, comptes, repli, d, {
        "artiste_vote_base": ((base_l, base_t, base_s), c1),
        "artiste_vote_lgb": ((mod_l, mod_t, mod_s), c2)})  # fmt: skip


def fin_mesure(res, e, verite, comptes, repli, d, listes):
    """(1) : union profonde, puis r@k et hors-union de chaque liste ; écrit mesure.json."""
    with suivi.Etape("union profonde"):
        union = union_profonde(verite, comptes, filtre=True)
        union_brute = union_profonde(verite, comptes, filtre=False)
    res["union_profonde"] = {
        "filtre": {"rappel": verite.parts(union)["global"],
                   "plafond": verite.parts(union, plafond=True)["global"]},
        "sans_filtre": {"rappel": verite.parts(union_brute)["global"],
                        "plafond": verite.parts(union_brute, plafond=True)["global"]},
    }  # fmt: skip
    del union_brute
    dire(f"union profonde : {res['union_profonde']}")
    res["sources"] = {}
    for nom, ((lg, tr, sc), c) in listes.items():
        res["sources"][nom] = mesurer_liste(nom, lg, tr, sc, verite, union, e, repli, c)
        dire(
            f"{nom} : {json.dumps({k: v for k, v in res['sources'][nom].items()}, ensure_ascii=False)}"
        )
    res["temps"] = dict(suivi.Etape.journal)
    (d / "mesure.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print(json.dumps(res, ensure_ascii=False, indent=1))


# --------------------------------------------------------------------------------------
# Étape « produire »
# --------------------------------------------------------------------------------------


def sous_entree(e, choix: np.ndarray):
    """Entrée réduite aux playlists `choix` (numéros d'origine rendus à part)."""

    def csr(ip, ix):
        if ip is None:
            return None, None
        ip = np.asarray(ip, dtype=np.int64)
        morceaux = [np.asarray(ix[ip[i] : ip[i + 1]]) for i in choix]
        tailles = np.array([len(m) for m in morceaux])
        return (np.concatenate([[0], np.cumsum(tailles)]).astype(np.int64),
                np.concatenate(morceaux).astype(np.int32))  # fmt: skip

    return candidats.Entree(
        e.nom, e.playlist_id[choix], e.scenario[choix], e.titres[choix], e.lignes[choix],
        *csr(e.visibles_indptr, e.visibles_indices), *csr(e.masques_indptr, e.masques_indices),
    )  # fmt: skip


def produire(decoupes: list[str], classement: str):
    L = lgb() if classement == "lgb" else None
    modele_lgb = L.Booster(model_file=str(dossier("ordre5") / "lgb_tout.txt")) if L else None
    sortie = dossier("profond")
    for nom in decoupes:
        decoupe = "B" if nom == "B4" else nom
        e = candidats.entree(decoupe)
        choix = np.arange(len(e))
        if nom == "B4":
            choix = np.flatnonzero(np.arange(len(e)) % 4 == 0)
            e = sous_entree(e, choix)
        with suivi.Etape(f"produire {nom}") as c:
            modele, catalogue, ctx, pa, comptes, source_repli = preparer(decoupe, e, choix)
            ls, ts, ss = [], [], []
            for debut, _n, _al, _aa, li, t, _a, va, part_a, f, _r in parcourir(
                modele, e, ctx, catalogue, pa
            ):
                s = modele_lgb.predict(cm.matrice(f), num_threads=8) + 1e-9 if L else (
                    va * part_a**0.5)  # fmt: skip
                bl, bt, bs = top_n(li, t, s, 1000)
                ls.append(choix[bl + debut]), ts.append(bt), ss.append(bs)
            del modele
        chemin = ecrire_liste(sortie / f"{decoupe}_artiste_vote.parquet" if nom != "B4" else
                              sortie / "B_artiste_vote.parquet", np.concatenate(ls),
                              np.concatenate(ts), np.concatenate(ss),
                              {"classement": classement, "n_artistes": N_ARTISTES,
                               "n_repli": N_REPLI, "n_par_playlist": 1000,
                               "playlists": "B : playlist_idx % 4 == 0" if nom == "B4" else "toutes",
                               "repli_centre": source_repli, "filtre_comptes_nuls": True,
                               "duree_s": round(c.duree_s), "pic_mo": round(c.pic_mo)})  # fmt: skip
        dire(f"écrit {chemin} ({chemin.stat().st_size / 2**20:.1f} Mo)")


def suite():
    """Reprise après une erreur de fin de `mesure` : relit les deux listes de 3 000 écrites et
    les résultats (2) déjà affichés dans le journal texte, puis termine (journal et (1))."""
    from types import SimpleNamespace

    d = dossier("ordre5")
    log = (cache.dossier_derive("mac_titouan") / "ordre5_mesure.log").read_text()
    ligne = next(x for x in log.splitlines() if '"a_part_voisines"' in x)
    choix = json.loads(ligne.split("] ", 1)[1])
    durees = {"passage 1": (2100.9, 6565), "passage 2": (2012.2, 6555)}  # relevés du journal
    c1, c2 = (SimpleNamespace(duree_s=a, pic_mo=b) for a, b in durees.values())
    res = {"choix_morceau": choix, "reprise": "suite", "temps_mesure": durees}
    for c in [k for k in choix if k != "plafond_lignes"]:
        journal.journaliser(
            session=SESSION, modele=f"choix_morceau_{c}", parametres={"n_artistes": N_ARTISTES,
            "n_repli": N_REPLI, "filtre_comptes_nuls": True}, decoupe="V",
            score={"score": choix[c]["@20"]["global"]}, duree_s=c1.duree_s,
            memoire_max_mo=max(c1.pic_mo, c2.pic_mo),
            note=(f"part des cachés dans les 5/20 premiers de leur artiste : "
                  f"{choix[c]['@5']['global']} / {choix[c]['@20']['global']} (score = @20)"),
        )  # fmt: skip
    e = candidats.entree("V")
    v = candidats.vue("V")
    comptes = np.bincount(v.indices, minlength=v.n_morceaux)
    repli = v.populaires()
    del v
    listes = {}
    for nom, fichier, c in (("artiste_vote_base", "V_artiste_vote_base_3000.parquet", c1),
                            ("artiste_vote_lgb", "V_artiste_vote_lgb_3000.parquet", c2)):  # fmt: skip
        t = pl.read_parquet(d / fichier)
        listes[nom] = ((t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy(),
                        t["score"].to_numpy()), c)  # fmt: skip
    fin_mesure(res, e, Verite(e), comptes, repli, d, listes)


def main(arguments: list[str]):
    etape = arguments[0]
    os.environ.setdefault("OMP_NUM_THREADS", "4")
    with ressources.reserver("lourd", 6.0, f"ordre5 {etape}", SESSION, attendre_s=1800,
                             marge_go=1.0):  # fmt: skip
        if etape == "mesure":
            mesure()
        elif etape == "suite":
            suite()
        elif etape == "produire":
            classement = next((a.split("=")[1] for a in arguments if a.startswith("--classement=")),
                              "lgb")  # fmt: skip
            produire([a for a in arguments[1:] if not a.startswith("--")], classement)
        else:
            raise SystemExit(f"Étape inconnue : {etape}")


if __name__ == "__main__":
    main(sys.argv[1:])
