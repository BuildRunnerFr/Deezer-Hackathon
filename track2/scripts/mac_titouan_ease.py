"""ORDRE 15 : source `ease` (autoencodeur linéaire, voir `banc.mac_titouan.ease`).

    uv run python -X utf8 scripts/mac_titouan_ease.py V [--n 40000] [--lambdas 100,300,1000]
        mesure la part des cachés dans la tête, règle λ sur V pair, écrit `ease` pour V,
        puis les deux chiffres décisifs sur V impair (-> PREMIERS_CHIFFRES.txt)
    uv run python -X utf8 scripts/mac_titouan_ease.py suite --lam 1000 [--n 40000]
        écrit `ease` pour V2, B (vue commune), test (vue test), B2a, B2b (vue de chaque pli)

Sorties de suivi : `$DEEZER_CACHE/mac_titouan/ease/progres.log` (une ligne horodatée par étape,
`PRET <decoupe> <chemin>` par découpe écrite). Un seul gros calcul à la fois.
"""

import gc
import json
import os
import resource
import subprocess
import sys
import time

import numpy as np
import polars as pl

from banc import cache, candidats, journal
from banc.mac_titouan import ease

DOSSIER = cache.dossier_derive("mac_titouan") / "ease"
AUTRES = (
    "voisins",
    "jumeaux",
    "titre",
    "cooc",
    "suites",
    "artiste",
    "album",
    "vecteurs_propages",
    "artiste_vote",
)
T0 = time.time()


def swap() -> str:
    sortie = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True)
    return sortie.stdout.strip()


def pic_go() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9  # octets sur macOS


def log(msg: str) -> None:
    ligne = f"{time.strftime('%H:%M:%S')} [{time.time() - T0:7.0f} s, pic {pic_go():.1f} Go] {msg}"
    print(ligne, flush=True)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    with open(DOSSIER / "progres.log", "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


def vue_de(decoupe: str):
    """(clé de la vue, indptr, indices, n_morceaux) : vue commune pour V/V2/B, vue test, et la
    vue PROPRE de chaque pli B2x (jamais `candidats.vue(pli)`, qui rendrait la vue commune)."""
    if decoupe in ("V", "V2", "B"):
        v = candidats.vue("V")
        return "commune", np.asarray(v.indptr), np.asarray(v.indices), v.n_morceaux
    if decoupe == "test":
        v = candidats.vue("test")
        return "test", np.asarray(v.indptr), np.asarray(v.indices), v.n_morceaux
    g = cache.charger_generateurs(decoupe=decoupe)
    return decoupe, np.asarray(g.indptr), np.asarray(g.indices), g.n_morceaux


def controle_pli(decoupe, indptr, indices, e) -> None:
    """Les lignes du pli dans sa vue ne contiennent QUE les visibles (sinon fuite)."""
    hasard = np.random.default_rng(0).choice(len(e), size=min(200, len(e)), replace=False)
    for i in hasard:
        r = int(e.lignes[i])
        dans_vue = set(indices[indptr[r] : indptr[r + 1]].tolist())
        vis = set(e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]].tolist())
        if dans_vue != vis:
            raise RuntimeError(f"FUITE : ligne {r} du pli {decoupe} ≠ ses visibles")
    log(f"contrôle vue {decoupe} : 200 lignes du pli = leurs visibles, OK")


def preparer_gram(cle, indptr, indices, n_morceaux, n):
    comptes = np.bincount(indices, minlength=n_morceaux)
    tete = ease.tete(comptes, n)
    chemin_g = DOSSIER / f"G_{cle}_n{n}.npy"
    chemin_t = DOSSIER / f"tete_{cle}_n{n}.npy"
    if not chemin_g.exists():
        log(f"gram {cle} n={n} : début ({swap()})")
        x = ease.restreindre(indptr, indices, ease.position(tete, n_morceaux), n)
        log(f"X tête {x.shape} nnz={x.nnz}")
        g = ease.gram(x, journal=lambda m: None)
        del x
        gc.collect()
        np.save(chemin_g, g)
        np.save(chemin_t, tete)
        del g
        gc.collect()
        log(f"gram {cle} écrit ({swap()})")
    return comptes, tete, chemin_g


def inverse(chemin_g, lam):
    g = np.load(chemin_g)
    t = time.time()
    p = ease.inverser_en_place(g, lam)
    duree = time.time() - t
    gm = np.load(chemin_g, mmap_mode="r")
    rng = np.random.default_rng(1)
    lignes = np.sort(rng.choice(p.shape[0], 16, replace=False))
    colonnes = np.concatenate([lignes[:8], rng.choice(p.shape[0], 8, replace=False)])
    gl = np.array(gm[lignes], dtype=np.float64)
    gl[np.arange(len(lignes)), lignes] += lam
    res = ease.residu(gl, p, lignes, colonnes)
    del gm
    log(f"inversion λ={lam} : {duree:.0f} s, résidu max {res:.2e} ({swap()})")
    return p, duree, res


def cles(t: pl.DataFrame) -> np.ndarray:
    return t["playlist_idx"].to_numpy().astype(np.int64) * 20_000_000 + t["track_idx"].to_numpy()


def ecrire_pli(source, decoupe, pi, ti, sc, e, compte, parametres):
    """`candidats.ecrire` refuse les plis (DECOUPES) : même format, même contrôle, à la main."""
    table = candidats.normaliser(pi, ti, sc, e.visibles)
    candidats.controler_vue(table, compte, f"{source}/{decoupe}")
    sortie = candidats.dossier() / decoupe / f"{source}.parquet"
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
        "playlists": len(e),
        "parametres": parametres,
    }
    sortie.with_suffix(".json").write_text(json.dumps(infos, indent=1, ensure_ascii=False))
    return sortie


def ecrire(decoupe, pi, ti, sc, e, compte, parametres):
    if decoupe in candidats.DECOUPES:
        chemin = candidats.ecrire(
            "ease", decoupe, pi, ti, sc, parametres=parametres, compte_vue=compte
        )
    else:
        chemin = ecrire_pli("ease", decoupe, pi, ti, sc, e, compte, parametres)
    t = pl.read_parquet(chemin)
    hors = candidats.hors_vue(t, compte)
    log(
        f"PRET {decoupe} {chemin} ({len(t)} lignes, {t['playlist_idx'].n_unique()}/{len(e)} "
        f"playlists, {chemin.stat().st_size / 1e6:.1f} Mo, hors vue = {hors})"
    )
    return t


def journaliser(decoupe, parametres, r300, duree, note):
    journal.journaliser(
        session="mac_titouan",
        modele="ease",
        parametres=parametres,
        decoupe=decoupe,
        score={"score": float(r300), "ndcg": 0.0, "recall": float(r300)},
        duree_s=float(duree),
        memoire_max_mo=float(pic_go() * 1000),
        note=note,
    )


def etape_v(n, lambdas):
    e = candidats.entree("V")
    cle, indptr, indices, n_morceaux = vue_de("V")
    comptes, tete, chemin_g = preparer_gram(cle, indptr, indices, n_morceaux, n)
    del indptr, indices
    gc.collect()
    pos = ease.position(tete, n_morceaux)
    m_pos = pos[e.masques_indices]
    part_tete = float((m_pos >= 0).mean())
    vis_tete = np.bincount(
        np.repeat(np.arange(len(e)), np.diff(e.visibles_indptr)),
        weights=(pos[e.visibles_indices] >= 0),
        minlength=len(e),
    )
    sans = int((vis_tete == 0).sum())
    log(
        f"MESURE part des cachés de V dans la tête n={n} : {part_tete:.4f} ; "
        f"playlists sans visible de tête : {sans}/{len(e)}"
    )
    pair = np.arange(0, len(e), 2)
    impair = np.arange(1, len(e), 2)
    courbe, gardes = {}, {}
    lambdas = list(lambdas)
    i = 0
    while i < len(lambdas):
        lam = lambdas[i]
        p, duree, res = inverse(chemin_g, lam)
        pi, ti, sc = ease.scorer(p, e.visibles_indptr, e.visibles_indices, pos, tete)
        del p
        gc.collect()
        r = ease.rappel(pi, ti, e.masques_indptr, e.masques_indices, pair)
        courbe[lam] = r
        gardes[lam] = (pi, ti, sc, duree, res)
        log(f"λ={lam} : rappel@300 V pair = {r:.4f}")
        journaliser(
            "V",
            {"n": n, "lambda": lam, "moitie": "pair"},
            r,
            duree,
            "ease r@300 V pair (réglage de λ)",
        )
        meilleur = max(courbe, key=courbe.get)
        if i == len(lambdas) - 1:
            ordonnes = sorted(courbe)
            if meilleur == ordonnes[-1]:
                lambdas.append(meilleur * 3)
            elif meilleur == ordonnes[0] and meilleur / 3 >= 10:
                lambdas.append(meilleur / 3)
        for autre in list(gardes):
            if autre != meilleur and autre != lam:
                del gardes[autre]
        i += 1
    meilleur = max(courbe, key=courbe.get)
    pi, ti, sc, duree, res = gardes[meilleur]
    parametres = {"n": n, "lambda": meilleur, "vue": cle, "courbe_pair": courbe}
    t = ecrire("V", pi, ti, sc, e, comptes, parametres)
    # Les deux chiffres décisifs, sur V impair.
    r_seule = ease.rappel(
        t["playlist_idx"], t["track_idx"], e.masques_indptr, e.masques_indices, impair
    )
    lig = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr))
    caches = lig * 20_000_000 + e.masques_indices.astype(np.int64)
    impairs = (lig % 2) == 1
    utilisees, dates = [], {}
    morceaux_union = []
    for s in AUTRES:
        chemin = candidats.chemin(s, "V")
        if not chemin.exists():
            continue
        u = candidats.lire(s, "V")
        u = u.filter(pl.Series(comptes[u["track_idx"].to_numpy()] >= 1))
        morceaux_union.append(cles(u))
        utilisees.append(s)
        dates[s] = time.strftime("%H:%M", time.localtime(chemin.stat().st_mtime))
    union = np.unique(np.concatenate(morceaux_union))
    dans_u = np.isin(caches, union)
    dans_e = np.isin(caches, np.unique(cles(t)))
    nouv = dans_e & ~dans_u & impairs
    n_caches_imp = int(impairs.sum())
    taille = np.maximum(np.diff(e.masques_indptr), 1)
    moy = lambda m: float((np.bincount(lig[m], minlength=len(e)) / taille)[impair].mean())  # noqa: E731
    r_union = moy(dans_u & impairs)
    r_union_e = moy((dans_u | dans_e) & impairs)
    journaliser(
        "V",
        {"n": n, "lambda": meilleur, "moitie": "impair"},
        r_seule,
        duree,
        f"ease r@300 V impair ; hors union {int(nouv.sum())} cachés",
    )
    texte = (
        f"EASE (ORDRE 15), {time.strftime('%Y-%m-%d %H:%M')}\n"
        f"n = {n} morceaux de tête (vue commune de V), λ = {meilleur} "
        f"(réglé sur V pair, courbe r@300 : "
        + ", ".join(f"λ={k}: {v:.4f}" for k, v in sorted(courbe.items()))
        + ")\n"
        f"part des cachés de V dans la tête : {part_tete:.4f} ; playlists sans visible de tête "
        f"(aucun candidat) : {sans}/{len(e)}\n"
        f"CHIFFRE 1, rappel@300 de ease seule, V impair : {r_seule:.4f}\n"
        f"CHIFFRE 2, cachés de V impair trouvés par ease HORS de l'union des autres sources : "
        f"{int(nouv.sum())} sur {n_caches_imp} cachés, soit {nouv.sum() / n_caches_imp:.4f} "
        f"(part des cachés)\n"
        f"union seule r@300 (V impair) : {r_union:.4f} -> union + ease : {r_union_e:.4f} "
        f"(+{r_union_e - r_union:.4f})\n"
        f"union = {', '.join(utilisees)} (parquet de $DEEZER_CACHE/candidats/V/, filtrés "
        f"compte vue >= 1 ; heures de fichier : {dates})\n"
        f"inversion : {duree:.0f} s par λ, résidu max {res:.1e} ; temps total {time.time() - T0:.0f} s ; "
        f"pic mémoire du processus {pic_go():.1f} Go ; swap : {swap()}\n"
    )
    (DOSSIER / "PREMIERS_CHIFFRES.txt").write_text(texte, encoding="utf-8")
    log("PREMIERS_CHIFFRES écrits :\n" + texte)
    return meilleur


def etape_suite(n, lam, decoupes):
    groupes = {}
    for d in decoupes:
        groupes.setdefault("commune" if d in ("V", "V2", "B") else d, []).append(d)
    for ds in groupes.values():
        cle_v, indptr, indices, n_morceaux = vue_de(ds[0])
        entrees = {d: candidats.entree(d) for d in ds}
        for d in ds:
            if d not in candidats.DECOUPES:
                controle_pli(d, indptr, indices, entrees[d])
        comptes, tete, chemin_g = preparer_gram(cle_v, indptr, indices, n_morceaux, n)
        del indptr, indices
        gc.collect()
        p, duree, res = inverse(chemin_g, lam)
        pos = ease.position(tete, n_morceaux)
        for d in ds:
            e = entrees[d]
            pi, ti, sc = ease.scorer(p, e.visibles_indptr, e.visibles_indices, pos, tete)
            ecrire(d, pi, ti, sc, e, comptes, {"n": n, "lambda": lam, "vue": cle_v, "residu": res})
        del p
        gc.collect()
        if cle_v != "commune":
            chemin_g.unlink(missing_ok=True)
            log(f"gram {cle_v} effacé du disque")


ECHANGES = ("mac_ethan-V-deuxtours", "mac_ethan-V-deuxtours_b2")


def chiffres_complets():
    """ORDRE 17 : hors union de TOUTES les sources disponibles (voisins_ref_mac exclu), sur V
    impair, d'après le parquet `ease` de V déjà écrit. Réécrit PREMIERS_CHIFFRES.txt."""
    e = candidats.entree("V")
    comptes = candidats.vue("V").comptes()
    t = candidats.lire("ease", "V")
    infos = json.loads(candidats.chemin("ease", "V").with_suffix(".json").read_text())
    impair = np.arange(1, len(e), 2)
    lig = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr))
    caches = lig * 20_000_000 + e.masques_indices.astype(np.int64)
    impairs = (lig % 2) == 1
    taille = np.maximum(np.diff(e.masques_indptr), 1)

    def moy(m):
        return float((np.bincount(lig[m], minlength=len(e)) / taille)[impair].mean())

    chemins = {s: candidats.chemin(s, "V") for s in (*AUTRES, "voisins_oeuvre")}
    chemins |= {s: DOSSIER.parent.parent / "echanges" / f"{s}.parquet" for s in ECHANGES}
    utilisees, manquantes, cles_u, details = [], [], [], {}
    dans_e = np.isin(caches, np.unique(cles(t)))
    for s, chemin in chemins.items():
        if not chemin.exists():
            manquantes.append(s)
            continue
        u = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx", "rang"])
        u = u.filter(pl.col("rang") <= 300)
        u = u.filter(pl.Series(comptes[u["track_idx"].to_numpy()] >= 1))
        k = cles(u)
        cles_u.append(k)
        utilisees.append(s)
        details[s] = time.strftime("%H:%M", time.localtime(chemin.stat().st_mtime))
    union = np.unique(np.concatenate(cles_u))
    dans_u = np.isin(caches, union)
    nouv = dans_e & ~dans_u & impairs
    n_imp = int(impairs.sum())
    r_seule = moy(dans_e & impairs)
    r_u, r_ue = moy(dans_u & impairs), moy((dans_u | dans_e) & impairs)
    part = nouv.sum() / n_imp
    p = infos["parametres"]
    texte = (
        f"EASE (ORDRE 15/17), {time.strftime('%Y-%m-%d %H:%M')}\n"
        f"n = {p['n']} morceaux de tête (vue commune de V), λ = {p['lambda']} (réglé sur V pair ; "
        f"courbe r@300 V pair : {p['courbe_pair']})\n"
        f"CHIFFRE 1, rappel@300 de ease seule, V impair : {r_seule:.4f}\n"
        f"CHIFFRE 2, cachés de V impair trouvés par ease HORS union : {int(nouv.sum())} sur "
        f"{n_imp}, soit {part:.4f} de part des cachés ({100 * part:.2f} points)\n"
        f"union seule r@300 (V impair) : {r_u:.4f} -> union + ease : {r_ue:.4f} "
        f"(+{r_ue - r_u:.4f})\n"
        f"SEUIL ORDRE 17 (+0,030 en part des cachés) : "
        f"{'ATTEINT' if part >= 0.03 else 'NON ATTEINT -> arrêt après V'}\n"
        f"union = {len(utilisees)} sources : {', '.join(utilisees)} (300 premiers rangs, filtrées "
        f"compte vue >= 1 ; heures de fichier {details}) ; exclues : voisins_ref_mac, "
        f"votes_artistes (NON_SOURCES) ; manquantes : {manquantes or 'aucune trouvée ici'} ; "
        f"la liste exacte des « 14 sources » n'est écrite nulle part sur lot/track2 : si l'union "
        f"de référence en compte d'autres, ce chiffre 2 est un MAXIMUM\n"
    )
    premiers = DOSSIER / "PREMIERS_CHIFFRES.txt"
    ancien = premiers.read_text(encoding="utf-8") if premiers.exists() else ""
    if "ORDRE 15/17" not in ancien and ancien:
        texte += "\n--- première mesure (9 sources seulement), pour mémoire ---\n" + ancien
    premiers.write_text(texte, encoding="utf-8")
    log("CHIFFRES COMPLETS :\n" + texte)
    return part


def main(arguments):
    n = int(arguments[arguments.index("--n") + 1]) if "--n" in arguments else 40_000
    if arguments[0] == "chiffres":
        chiffres_complets()
    if arguments[0] == "V":
        lambdas = [100, 300, 1000]
        if "--lambdas" in arguments:
            lambdas = [float(x) for x in arguments[arguments.index("--lambdas") + 1].split(",")]
        etape_v(n, lambdas)
    elif arguments[0] == "suite":
        lam = float(arguments[arguments.index("--lam") + 1])
        decoupes = ["V2", "B", "test", "B2a", "B2b"]
        if "--decoupes" in arguments:
            decoupes = arguments[arguments.index("--decoupes") + 1].split(",")
        etape_suite(n, lam, decoupes)


if __name__ == "__main__":
    main(sys.argv[1:])
