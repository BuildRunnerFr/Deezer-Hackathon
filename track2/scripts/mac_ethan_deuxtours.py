"""ORDRE 4 du ticket 21 : modèle à deux tours (rapport X5), sur la carte Apple.

    uv run python -X utf8 scripts/mac_ethan_deuxtours.py porte [SECONDES]     # 900 s puis mesure V
    uv run python -X utf8 scripts/mac_ethan_deuxtours.py entrainer V|test [SECONDES]
    uv run python -X utf8 scripts/mac_ethan_deuxtours.py produire V|test BETA [DECOUPES...]

Validation (« V ») : vue `candidats.vue("V")`, exemples tirés des seules playlists de A (rôle
0) : ni B, ni V, ni V2. Test (« test ») : tout l'entraînement. Modèles (hors git) dans
`RACINE/mac_ethan/deuxtours_<vue>.pt`.
"""

import sys
import time

import numpy as np

from banc import cache, candidats, journal
from banc.mac_ethan import deuxtours, pic_memoire_mo, recherche

K = 330
SOURCE = "deuxtours"


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def preparer(vue: str, r: deuxtours.Reglages):
    import torch

    dev = recherche.appareil()
    torch.manual_seed(r.graine)
    s = cache.charger()
    v = candidats.vue(vue)
    frequence = np.bincount(v.indices, minlength=v.n_morceaux)
    vecteurs = np.load(cache.dossier_derive("mac_ethan") / f"vecteurs_{vue}.npy", mmap_mode="r")
    gele = torch.empty(vecteurs.shape, dtype=torch.float16, device=dev)
    pas = 1_000_000
    norme = np.zeros(len(vecteurs), dtype=np.float32)
    for a in range(0, len(vecteurs), pas):
        b = np.asarray(vecteurs[a : a + pas])
        gele[a : a + pas] = torch.from_numpy(b).to(dev)
        norme[a : a + pas] = np.linalg.norm(b.astype(np.float32), axis=1)
    catalogue = np.flatnonzero(norme > 0.5)
    frequents = np.flatnonzero(frequence > deuxtours.MIN_RESIDU)
    residu_de = np.zeros(len(frequence), dtype=np.int64)
    residu_de[frequents] = np.arange(1, len(frequents) + 1)
    modele = deuxtours.construire(gele, torch.from_numpy(residu_de).to(dev), len(frequents), r, dev)
    p = frequence / frequence.sum()
    q = r.lot * r.positifs * p + r.n_uniformes / len(catalogue)
    log_q = torch.from_numpy(np.log(np.maximum(q, 1e-12)).astype(np.float32)).to(dev)
    # exemples
    if vue == "V":
        g = cache.charger_generateurs()
        indptr, indices = np.asarray(g.indptr), np.asarray(g.indices)
        lignes = np.flatnonzero(np.asarray(g.role) == 0)
        titres = np.where(np.asarray(g.titre_visible), s.playlists["title"].to_numpy(), None)
    else:
        indptr, indices = np.asarray(s.train_indptr), np.asarray(s.train_indices)
        lignes = np.arange(len(indptr) - 1)
        titres = s.playlists["title"].to_numpy()
    tri, ent = deuxtours.coder_titres(titres)
    tirage = deuxtours.Tirage(indptr, indices, lignes, tri, ent, r.graine)
    dire(
        f"prêt ({vue}) : {len(catalogue)} morceaux au catalogue, {len(frequents)} résidus, "
        f"{len(tirage.lignes)} playlists d'entraînement ; pic {pic_memoire_mo():.0f} Mo"
    )
    return dev, modele, tirage, catalogue, frequence, log_q


def chemin_modele(vue: str):
    return cache.dossier_derive("mac_ethan") / f"deuxtours_{vue}.pt"


def entrainer(vue: str, duree_s: float, r: deuxtours.Reglages | None = None):
    import torch

    r = r or deuxtours.Reglages()
    dev, modele, tirage, catalogue, frequence, log_q = preparer(vue, r)
    debut = time.time()

    def rapport(pas, moyenne, ecoule):
        dire(
            f"pas {pas}/{r.pas_total} perte {moyenne:.4f} {ecoule:.0f} s "
            f"({ecoule / pas:.3f} s/pas) ; carte {torch.mps.driver_allocated_memory() / 2**30:.1f} Go"
            f" ; pic processus {pic_memoire_mo():.0f} Mo"
        )

    pas, _ = deuxtours.entrainer(modele, tirage, catalogue, log_q, r, duree_s, rapport, dev)
    duree = time.time() - debut
    sortie = chemin_modele(vue)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    torch.save({"etat": modele.state_dict(), "reglages": r.en_dict(), "pas": pas}, sortie)
    dire(f"entraînement {vue} : {pas} pas en {duree:.0f} s -> {sortie}")
    return dev, modele, catalogue, frequence, pas, duree


def mesurer_v(dev, modele, catalogue, frequence, pas, duree, betas=(0.0, 0.02, 0.05)):
    """Mesures sur V : score seul, rappel sur 300, union avec `voisins`, cachés en plus."""
    sys.path.insert(0, str(__import__("pathlib").Path(__file__).parent))
    from mac_ethan_vecteurs import nouveaux

    e = candidats.entree("V")
    repli = candidats.vue("V").populaires()
    voisins = candidats.lire("voisins", "V")
    c = deuxtours.vecteurs_catalogue(modele, catalogue, dev)
    cat = recherche.Catalogue.depuis_tenseur(c, catalogue, frequence)
    u = deuxtours.vecteurs_playlists(modele, *e.visibles, e.titres, dev)
    resultats = {}
    for beta in betas:
        with journal.Chrono() as ch:
            sc, mo = cat.chercher(u, K, beta)
            table = candidats.normaliser(*recherche.triplets(sc, mo), e.visibles)
        m = candidats.mesurer(table, e, repli)
        seul = m["plafonds"]["global"][300]["rappel"]
        union = candidats.plafonds([voisins, table], e)["global"][300]["rappel"]
        plus = nouveaux(table, voisins, e)
        a, b = m["moities"]
        note = (
            f"{pas} pas, {duree:.0f} s d'entraînement ; r@300 seul {seul:.4f} ; union avec voisins "
            f"r@300 {union:.4f} ; moitiés {a:.4f}/{b:.4f} ; cachés en plus de voisins "
            f"{plus['en_plus']} sur {plus['caches']} ({plus['en_plus_part_des_caches']:.4f})"
        )
        journal.journaliser(
            session="mac_ethan",
            modele=f"{SOURCE}",
            parametres={"beta": beta, "pas": pas},
            decoupe="V",
            score=m["score"],
            par_scenario=m["par_scenario"],
            duree_s=duree + ch.duree_s,
            memoire_max_mo=pic_memoire_mo(),
            note=note,
        )
        detail = " ".join(f"{k}={x['score']:.4f}" for k, x in m["par_scenario"].items())
        dire(f"beta={beta} score {m['score']['score']:.4f} | {note} | {detail}")
        resultats[beta] = (m, table)
    return resultats


if __name__ == "__main__":
    etape, *reste = sys.argv[1:] or ["porte"]
    if etape == "porte":
        duree = float(reste[0]) if reste else 900.0
        mesurer_v(*entrainer("V", duree))
    elif etape == "entrainer":
        vue = reste[0]
        duree = float(reste[1]) if len(reste) > 1 else 1e9
        resultat = entrainer(vue, duree)
        if vue == "V":
            mesurer_v(*resultat)
    else:
        print(__doc__)
        sys.exit(1)
