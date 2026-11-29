"""ORDRE 23 : factorisation iALS (`implicit`) de la vue commune, mots du titre en colonnes.

    uv run python -X utf8 scripts/mac_titouan_ials.py [--mots-min 20] [--iterations 15]

Entraîne sur `candidats.vue("V")` (morceaux de compte >= 3 + jetons de titre vus dans au moins
`--mots-min` playlists), exporte les facteurs des morceaux et des mots (float16), replie les
playlists de V, V2, B et test sur leurs visibles et leur titre, écrit la source `ials` de V,
mesure le rappel@300 et les cachés hors union sur V impair. Tout dans
`$DEEZER_CACHE/mac_titouan/ials/` ; suivi dans `progres.log`, chiffres dans PREMIERS_CHIFFRES.txt.
"""

import gc
import json
import sys
import time

import numpy as np
import polars as pl

sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
from mac_titouan_ease import ECHANGES, cles, pic_go, swap  # noqa: E402

from banc import cache, candidats, journal  # noqa: E402
from banc.mac_titouan import ials  # noqa: E402
from banc.modeles import mots_titre  # noqa: E402

DOSSIER = cache.dossier_derive("mac_titouan") / "ials"
PREFIXE = "mac_titouan-ials"
SOURCES_UNION = (
    "voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album",
    "vecteurs_propages", "artiste_vote", "voisins_oeuvre",
)  # fmt: skip
T0 = time.time()


def log(msg: str) -> None:
    ligne = f"{time.strftime('%H:%M:%S')} [{time.time() - T0:7.0f} s, pic {pic_go():.1f} Go] {msg}"
    print(ligne, flush=True)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    with open(DOSSIER / "progres.log", "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


def main(arguments):
    import implicit
    from threadpoolctl import threadpool_limits

    mots_min = (
        int(arguments[arguments.index("--mots-min") + 1]) if "--mots-min" in arguments else 20
    )
    iterations = (
        int(arguments[arguments.index("--iterations") + 1]) if "--iterations" in arguments else 15
    )
    reglages = {
        "factors": 128, "regularization": 0.01, "alpha": 40.0, "iterations": iterations,
        "seuil_compte_morceau": 3, "mots_min_playlists": mots_min, "use_cg": True,
        "random_state": 0, "implicit": implicit.__version__,
    }  # fmt: skip
    log(f"début ORDRE 23 {reglages} ({swap()})")
    v = candidats.vue("V")
    comptes = v.comptes()
    morceaux, position = ials.morceaux_gardes(comptes, 3)
    vocab = mots_titre.vocabulaire(v.titres, min_playlists=mots_min)
    m = ials.matrice(v.indptr, v.indices, v.titres, position, vocab)
    titres_vue = v.titres
    del v
    gc.collect()
    n_m = len(morceaux)
    log(
        f"matrice {m.shape} nnz={m.nnz} ({n_m} morceaux, {len(vocab)} jetons de titre, "
        f"{m[:, n_m:].nnz} cases titre) ({swap()})"
    )
    modele = implicit.cpu.als.AlternatingLeastSquares(
        factors=128, regularization=0.01, alpha=40.0, iterations=iterations, random_state=0
    )
    debut_fit = time.time()

    def rappel_iter(it, duree, _perte):
        reste = (iterations - it - 1) * (time.time() - debut_fit) / (it + 1)
        log(
            f"itération {it + 1}/{iterations} : {duree:.0f} s ; reste estimé {reste / 60:.1f} min ({swap()})"
        )

    reprise = DOSSIER / f"Y_fit_it{iterations}_m{mots_min}.npy"  # reprise après un plantage
    if reprise.exists():
        modele.item_factors = np.load(reprise)
        log(f"facteurs repris de {reprise}")
    else:
        with threadpool_limits(1, "blas"):
            modele.fit(m, show_progress=False, callback=rappel_iter)
        np.save(reprise, np.asarray(modele.item_factors, dtype=np.float32))
    duree_fit = time.time() - debut_fit
    del m
    gc.collect()
    Y = np.asarray(modele.item_factors, dtype=np.float32)
    modele.user_factors = None  # libère les facteurs des 1 M playlists de la vue
    gc.collect()
    log(f"fit terminé en {duree_fit:.0f} s ; |Y| moyen {np.linalg.norm(Y, axis=1).mean():.3f}")

    fichiers = {}

    def sauver(nom, tableau):
        chemin = DOSSIER / nom
        np.save(chemin, tableau)
        fichiers[nom] = chemin.stat().st_size
        return chemin

    sauver(f"{PREFIXE}_morceaux.npy", Y[:n_m].astype(np.float16))
    sauver(f"{PREFIXE}_morceaux_index.npy", morceaux.astype(np.int32))
    sauver(f"{PREFIXE}_mots.npy", Y[n_m:].astype(np.float16))
    jetons = [None] * len(vocab)
    for j, i in vocab.items():
        jetons[i] = j
    chemin_mots = DOSSIER / f"{PREFIXE}_mots.json"
    chemin_mots.write_text(json.dumps(jetons, ensure_ascii=False), encoding="utf-8")
    fichiers[chemin_mots.name] = chemin_mots.stat().st_size

    # Repli de chaque découpe sur ses visibles factorisés et les mots autorisés de son titre.
    servies = {}
    entrees = {}
    for d in ("V", "V2", "B", "test"):
        e = candidats.entree(d)
        entrees[d] = e
        md = ials.matrice(e.visibles_indptr, e.visibles_indices, e.titres, position, vocab)
        P = ials.replier(modele, md)
        servies[d] = int((md.getnnz(axis=1) > 0).sum())
        sauver(f"{PREFIXE}_playlists_{d}.npy", P.astype(np.float16))
        log(f"repli {d} : {P.shape}, {servies[d]}/{len(e)} lignes non nulles")
        if d != "V":
            entrees.pop(d)

    # Contrôle de qualité sur V, à partir des fichiers relus (preuve de l'alignement).
    Yr = np.load(DOSSIER / f"{PREFIXE}_morceaux.npy").astype(np.float32)
    idx = np.load(DOSSIER / f"{PREFIXE}_morceaux_index.npy").astype(np.int64)
    Pv = np.load(DOSSIER / f"{PREFIXE}_playlists_V.npy").astype(np.float32)
    e = entrees["V"]
    t_q = time.time()
    li, mo, sc = ials.meilleurs(Pv, Yr, idx, 300, e.visibles_indptr, e.visibles_indices)
    del Yr
    gc.collect()
    chemin_v = candidats.ecrire("ials", "V", li, mo, sc, parametres=reglages, compte_vue=comptes)
    t = candidats.lire("ials", "V")
    log(f"source ials V écrite ({len(t)} lignes, {time.time() - t_q:.0f} s) : {chemin_v}")

    impair = np.arange(1, len(e), 2)
    lig = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr))
    caches = lig * 20_000_000 + e.masques_indices.astype(np.int64)
    impairs = (lig % 2) == 1
    taille = np.maximum(np.diff(e.masques_indptr), 1)

    def moy(masque):
        return float((np.bincount(lig[masque], minlength=len(e)) / taille)[impair].mean())

    chemins = {s: candidats.chemin(s, "V") for s in SOURCES_UNION}
    chemins |= {s: DOSSIER.parent.parent / "echanges" / f"{s}.parquet" for s in ECHANGES}
    utilisees, manquantes, cles_u = [], [], []
    for s, chemin in chemins.items():
        if not chemin.exists():
            manquantes.append(s)
            continue
        u = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx", "rang"])
        u = u.filter(pl.col("rang") <= 300)
        u = u.filter(pl.Series(comptes[u["track_idx"].to_numpy()] >= 1))
        cles_u.append(cles(u))
        utilisees.append(s)
    dans_u = np.isin(caches, np.unique(np.concatenate(cles_u)))
    dans_i = np.isin(caches, np.unique(cles(t)))
    nouv = dans_i & ~dans_u & impairs
    n_imp = int(impairs.sum())
    r_seule, r_u, r_ui = (
        moy(dans_i & impairs),
        moy(dans_u & impairs),
        moy((dans_u | dans_i) & impairs),
    )
    part = nouv.sum() / n_imp
    for decoupe_j, r in (("V", r_seule),):
        journal.journaliser(
            session="mac_titouan", modele="ials", parametres=reglages, decoupe=decoupe_j,
            score={"score": float(r), "ndcg": 0.0, "recall": float(r)},
            duree_s=float(time.time() - T0), memoire_max_mo=float(pic_go() * 1000),
            note=f"ials r@300 V impair ; hors union {int(nouv.sum())} cachés ({part:.4f})",
        )  # fmt: skip

    mode_emploi = {
        "ordre": 23,
        "reglages": reglages,
        "alpha": "implicit 0.7 multiplie la matrice binaire par alpha : confiance c = 40 sur les "
        "cases pleines, 1 ailleurs (pas 1 + alpha)",
        "entrainement": f"vue commune candidats.vue('V'), {len(morceaux)} morceaux de compte >= 3 "
        f"+ {len(vocab)} jetons de titre (mots_titre.jetons, vus dans >= {mots_min} titres de la "
        "vue, titres cachés = None exclus)",
        "fichiers": {
            f"{PREFIXE}_morceaux.npy": f"float16 ({n_m}, 128) : facteur de chaque morceau",
            f"{PREFIXE}_morceaux_index.npy": f"int32 ({n_m},) : entier de morceau du cache de "
            "chaque ligne du précédent (trié croissant)",
            f"{PREFIXE}_mots.npy": f"float16 ({len(vocab)}, 128) : facteur de chaque jeton",
            f"{PREFIXE}_mots.json": "liste des jetons, dans l'ordre des lignes du précédent",
            **{
                f"{PREFIXE}_playlists_{d}.npy": f"float16 (len(candidats.entree('{d}')), 128) : "
                f"ligne i = playlist i de la découpe, repliée sur ses visibles factorisés et ses "
                f"jetons de titre ; ligne nulle si rien ({servies[d]} lignes non nulles)"
                for d in servies
            },
        },
        "mode_emploi": "score(playlist i, morceau t) = P[i] · Y[ligne de t], ligne de t = "
        "np.searchsorted(index, t) si index[...] == t, sinon morceau non factorisé (pas de "
        "score). Calculer en float32. Exclure les visibles.",
        "controle_V_impair": {"rappel_300": r_seule, "hors_union_part": float(part),
                              "union_r300": r_u, "union_plus_ials_r300": r_ui},
    }  # fmt: skip
    chemin_json = DOSSIER / f"{PREFIXE}.json"
    chemin_json.write_text(json.dumps(mode_emploi, indent=1, ensure_ascii=False), encoding="utf-8")
    fichiers[chemin_json.name] = chemin_json.stat().st_size

    texte = (
        f"iALS (ORDRE 23), {time.strftime('%Y-%m-%d %H:%M')}\n"
        f"réglages {reglages}\n"
        f"matrice d'entraînement : {len(titres_vue)} playlists × ({n_m} morceaux + {len(vocab)} "
        f"jetons) ; fit {duree_fit:.0f} s\n"
        f"RAPPEL@300 ials seule, V impair : {r_seule:.4f}\n"
        f"cachés de V impair trouvés par ials HORS union : {int(nouv.sum())} sur {n_imp}, soit "
        f"{part:.4f} ({100 * part:.2f} points)\n"
        f"union seule r@300 (V impair) : {r_u:.4f} -> union + ials : {r_ui:.4f} (+{r_ui - r_u:.4f})\n"
        f"union = {len(utilisees)} sources : {', '.join(utilisees)} ; manquantes : {manquantes}\n"
        f"lignes non nulles après repli : {servies}\n"
        f"temps total {time.time() - T0:.0f} s ; pic mémoire {pic_go():.1f} Go ; swap {swap()}\n"
    )
    (DOSSIER / "PREMIERS_CHIFFRES.txt").write_text(texte, encoding="utf-8")
    log("PREMIERS_CHIFFRES :\n" + texte)
    if r_seule < 0.10:
        log(f"ALERTE rappel@300 {r_seule:.4f} < 0,10 : vérifier l'alignement avant de déposer")
    liste = ", ".join(f"{k} ({v / 1e6:.1f} Mo)" for k, v in fichiers.items())
    log(f"PRET {liste}")


if __name__ == "__main__":
    main(sys.argv[1:])
