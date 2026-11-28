"""ORDRE 3 du ticket 21 : la source `vecteurs_propages` (centre de la playlist, puis ses 300
plus proches morceaux sur tout le catalogue à vecteur, vecteurs propagés compris).

    uv run python -X utf8 scripts/mac_ethan_vecteurs.py essais           # variantes, sur V
    uv run python -X utf8 scripts/mac_ethan_vecteurs.py produire MODE BETA V B V2 test

Prérequis : `scripts/mac_ethan_propagation.py ecrire V test` (vecteurs propagés) et les
candidats `voisins` de V (`banc.modeles.lancer produire V --sources=voisins`) pour compter ce
que cette source trouve en plus. En validation tout se lit dans `candidats.vue("V")`.
"""

import sys
import time

import numpy as np
import polars as pl

from banc import cache, candidats, journal
from banc.mac_ethan import pic_memoire_mo, recherche

K = 330  # 300 candidats + 25 visibles au plus, plus une marge
SOURCE = "vecteurs_propages"


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def charger(vue: str, beta: float):
    v = candidats.vue(vue)
    frequence = np.bincount(v.indices, minlength=v.n_morceaux)
    vecteurs = np.load(cache.dossier_derive("mac_ethan") / f"vecteurs_{vue}.npy", mmap_mode="r")
    cat = recherche.Catalogue(vecteurs, frequence, beta)
    return v, frequence, vecteurs, cat


def calculer(e, vecteurs, frequence, cat, mode: str, beta: float):
    """Triplets (playlist_idx, track_idx, score) pour les playlists de l'entrée `e`."""
    indptr, indices = e.visibles
    if mode == "kmoyennes":
        c1, c2, a_deux = recherche.deux_centres(vecteurs, indptr, indices)
        garder = np.linalg.norm(c1, axis=1) > 0
        s1, m1 = cat.chercher(c1, K, beta)
        parts = [recherche.triplets(s1, m1, garder)]
        if a_deux.any():
            s2, m2 = cat.chercher(c2[a_deux], K, beta)
            p, t, s = recherche.triplets(s2, m2)
            parts.append((np.flatnonzero(a_deux)[p].astype(np.int32), t, s))
        dire(f"    k-moyennes : {int(a_deux.sum())} playlists à deux styles sur {len(e)}")
        return tuple(np.concatenate([x[i] for x in parts]) for i in range(3))
    if mode.startswith("k3"):
        # centre simple (ou pondéré par la position, « k3fin ») + 3 centres de k-moyennes pour
        # les playlists de 10 morceaux et plus ; listes fusionnées par rangs réciproques, chaque
        # liste de k-moyennes pesant la part de morceaux de son groupe
        base = "fin" if mode == "k3fin" else "moyenne"
        c = recherche.centres(vecteurs, indptr, indices, frequence, base)
        garder = np.linalg.norm(c, axis=1) > 0
        s0, m0 = cat.chercher(c, K, beta)
        rangs = 1.0 / (60.0 + np.arange(1, K + 1, dtype=np.float32))
        parts = [recherche.triplets(np.broadcast_to(rangs, s0.shape), m0, garder)]
        ck, poids = recherche.k_centres(vecteurs, indptr, indices)
        for g in range(len(ck)):
            choix = np.flatnonzero(poids[g] > 0)
            if not len(choix):
                continue
            sg, mg = cat.chercher(ck[g][choix], K, beta)
            p, t, sc = recherche.triplets(poids[g][choix][:, None] * rangs[None, :], mg)
            parts.append((choix[p].astype(np.int32), t, sc))
        dire(f"    k-moyennes : {int((poids[0] > 0).sum())} playlists à plusieurs centres")
        p, t, sc = (np.concatenate([x[i] for x in parts]) for i in range(3))
        # somme des rangs réciproques par (playlist, morceau)
        table = (
            pl.DataFrame({"p": p, "t": t, "s": sc.astype(np.float32)})
            .group_by(["p", "t"])
            .agg(pl.col("s").sum())
        )
        return table["p"].to_numpy(), table["t"].to_numpy(), table["s"].to_numpy()
    c = recherche.centres(vecteurs, indptr, indices, frequence, mode)
    garder = np.linalg.norm(c, axis=1) > 0
    s, m = cat.chercher(c, K, beta)
    return recherche.triplets(s, m, garder)


def nouveaux(table: pl.DataFrame, reference: pl.DataFrame, e, k: int = 300) -> dict:
    """Morceaux cachés trouvés par `table` (k premiers) et absents des k premiers de `reference`."""
    cles = lambda t: (  # noqa: E731
        t.filter(pl.col("rang") <= k)["playlist_idx"].to_numpy().astype(np.int64) * 10**8
        + t.filter(pl.col("rang") <= k)["track_idx"].to_numpy()
    )
    n = len(e)
    nb = np.diff(e.masques_indptr)
    caches = np.repeat(np.arange(n, dtype=np.int64), nb) * 10**8 + e.masques_indices
    a, b = cles(table), cles(reference)
    trouves_a = np.intersect1d(a, caches)
    trouves_b = np.intersect1d(b, caches)
    en_plus = np.setdiff1d(trouves_a, trouves_b)
    par_playlist = np.bincount(en_plus // 10**8, minlength=n)
    return {
        "caches": int(nb.sum()),
        "trouves": int(len(trouves_a)),
        "trouves_voisins": int(len(trouves_b)),
        "en_plus": int(len(en_plus)),
        "en_plus_part_des_caches": float((par_playlist / nb).mean()),
    }


def essais(grille=None, references=("voisins", "titre", "jumeaux")) -> None:
    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    voisins = candidats.lire("voisins", "V")
    refs = [candidats.lire(r, "V") for r in references]
    union_refs = candidats.plafonds(refs, e)["global"][300]["rappel"]
    dire(f"union {'+'.join(references)} seule : r@300 {union_refs:.4f}")
    v, frequence, vecteurs, cat = charger("V", 0.0)
    dire(f"catalogue : {len(cat.ids)} morceaux à vecteur ; pic {pic_memoire_mo():.0f} Mo")
    grille = grille or [
        ("moyenne", 0.0),
        ("moyenne", 0.02),
        ("moyenne", 0.05),
        ("moyenne", 0.1),
        ("rarete", 0.05),
        ("fin", 0.05),
        ("kmoyennes", 0.05),
    ]
    for mode, beta in grille:
        with journal.Chrono() as c:
            table = candidats.normaliser(
                *calculer(e, vecteurs, frequence, cat, mode, beta), e.visibles
            )
        m = candidats.mesurer(table, e, repli)
        union = candidats.plafonds([voisins, table], e)["global"][300]["rappel"]
        union3 = candidats.plafonds([*refs, table], e)["global"][300]["rappel"]
        seul = m["plafonds"]["global"][300]["rappel"]
        plus = nouveaux(table, voisins, e)
        a, b = m["moities"]
        note = (
            f"r@300 seul {seul:.4f} ; union avec voisins r@300 {union:.4f} ; union avec "
            f"{'+'.join(references)} r@300 {union3:.4f} (sans : {union_refs:.4f}) ; "
            f"moitiés {a:.4f}/{b:.4f}"
            f" ; cachés trouvés en plus de voisins {plus['en_plus']} sur {plus['caches']}"
            f" ({plus['en_plus_part_des_caches']:.4f} par playlist)"
        )
        journal.journaliser(
            session="mac_ethan",
            modele=f"{SOURCE}:{mode}",
            parametres={"mode": mode, "beta": beta, "k": K},
            decoupe="V",
            score=m["score"],
            par_scenario=m["par_scenario"],
            duree_s=c.duree_s,
            memoire_max_mo=pic_memoire_mo(),
            note=note,
        )
        dire(
            f"{mode:<10} beta={beta:<5} score {m['score']['score']:.4f} | {note} | {c.duree_s:.0f} s"
        )


def produire(mode: str, beta: float, decoupes: list[str]) -> None:
    groupes = [
        [d for d in decoupes if d != "test" and not d.startswith("B2")],
        [d for d in decoupes if d == "test"],
    ] + [[d] for d in decoupes if d.startswith("B2")]  # un pli B2 : sa propre vue
    for groupe in groupes:
        if not groupe:
            continue
        vue = groupe[0] if groupe[0] in ("test",) or groupe[0].startswith("B2") else "V"
        v, frequence, vecteurs, cat = charger(vue, beta)
        for d in groupe:
            e = candidats.entree(d)
            with journal.Chrono() as c:
                triplets = calculer(e, vecteurs, frequence, cat, mode, beta)
                chemin = candidats.ecrire(
                    SOURCE, d, *triplets, e.visibles,
                    {"mode": mode, "beta": beta, "k": K, "vue": vue, "lot": "mac_ethan"},
                )  # fmt: skip
            dire(f"écrit {chemin} ({c.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo)")
            if d in ("V", "B"):  # V2 ne se regarde pas
                table = candidats.lire(SOURCE, d)
                m = candidats.mesurer(table, e, candidats.vue("V").populaires())
                dire(candidats.afficher(m, f"== {SOURCE} sur {d} =="))
        del cat


if __name__ == "__main__":
    etape, *reste = sys.argv[1:] or ["essais"]
    if etape == "essais":
        essais()
    elif etape == "essais2":  # ORDRE 5 : simple, position, 3 centres ; union avec 3 sources
        essais([("moyenne", 0.05), ("fin", 0.05), ("rarete", 0.05), ("k3", 0.05), ("k3fin", 0.05)])
    elif etape == "produire":
        produire(reste[0], float(reste[1]), reste[2:] or ["V"])
    else:
        print(__doc__)
        sys.exit(1)
