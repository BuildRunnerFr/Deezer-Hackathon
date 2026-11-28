"""ORDRE 4 du ticket 21 : modèle à deux tours (rapport X5), sur la carte Apple.

    uv run python -X utf8 scripts/mac_ethan_deuxtours.py porte [SECONDES]     # 900 s puis mesure V
    uv run python -X utf8 scripts/mac_ethan_deuxtours.py entrainer V|test [SECONDES]
    uv run python -X utf8 scripts/mac_ethan_deuxtours.py produire V|test BETA [DECOUPES...]
    uv run python -X utf8 scripts/mac_ethan_deuxtours.py paires V DECOUPE TABLE...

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
SOURCE = __import__("os").environ.get("MAC_ETHAN_SOURCE", "deuxtours")


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def preparer(vue: str, r: deuxtours.Reglages):
    import torch

    dev = recherche.appareil()
    torch.manual_seed(r.graine)
    s = cache.charger()
    if vue == "B2tous":  # ORDRE 23 : aucun caché des quatre plis B2
        from banc.mac_ethan import vue_b2

        b2 = vue_b2.construire()
        frequence = np.bincount(b2[1], minlength=s.n_morceaux)
    else:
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
    if vue == "B2tous":
        indptr, indices, lignes, titres = b2
    elif vue == "V":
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


VARIANTE = __import__("os").environ.get("MAC_ETHAN_VARIANTE", "")  # ex. « fin »


def chemin_modele(vue: str):
    suffixe = f"_{VARIANTE}" if VARIANTE else ""
    return cache.dossier_derive("mac_ethan") / f"deuxtours_{vue}{suffixe}.pt"


def entrainer(vue: str, duree_s: float, r: deuxtours.Reglages | None = None):
    import torch

    r = r or deuxtours.Reglages(poids_fin=2.0 if VARIANTE == "fin" else 1.0)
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


def charger_modele(vue: str):
    import torch

    etat = torch.load(chemin_modele(vue), map_location="cpu")
    r = deuxtours.Reglages(**etat["reglages"])
    dev, modele, _, catalogue, frequence, _ = preparer(vue, r)
    modele.load_state_dict(etat["etat"], strict=False)  # anciens modèles : sans `biais_fin`
    modele.eval()
    dire(f"modèle {vue} relu : {etat['pas']} pas")
    return dev, modele, catalogue, frequence


def produire(vue: str, beta: float, decoupes: list[str]) -> None:
    """Fichiers de candidats `deuxtours` (300 par playlist) pour les découpes de cette vue."""
    dev, modele, catalogue, frequence = charger_modele(vue)
    c = deuxtours.vecteurs_catalogue(modele, catalogue, dev)
    cat = recherche.Catalogue.depuis_tenseur(c, catalogue, frequence)
    for d in decoupes:
        e = candidats.entree(d)
        if vue == "B2tous" and not d.startswith("B2"):
            # modèle B2tous appliqué à V, V2, test : filtre anti-fuite par la vue de CETTE découpe
            comptes = candidats.vue("test" if d in ("test", "controles") else d).comptes()
            cat = recherche.Catalogue.depuis_tenseur(c, catalogue, comptes)
        with journal.Chrono() as ch:
            u = deuxtours.vecteurs_playlists(modele, *e.visibles, e.titres, dev)
            sc, mo = cat.chercher(u, K, beta)
            chemin = candidats.ecrire(
                SOURCE, d, *recherche.triplets(sc, mo), e.visibles,
                {"beta": beta, "k": K, "vue": vue, "lot": "mac_ethan"},
            )  # fmt: skip
        dire(f"écrit {chemin} ({ch.duree_s:.0f} s, pic {pic_memoire_mo():.0f} Mo)")


def paires(vue: str, decoupe: str, noms: list[str]) -> None:
    """Ajoute `deuxtours_cos` (produit des deux tours) à chaque couple des tables du
    reclasseur `RACINE/arbitre/table/<decoupe>/<nom>` (union de toutes les sources)."""
    import torch

    from banc.arbitre import table

    dev, modele, catalogue, frequence = charger_modele(vue)
    e = candidats.entree(decoupe)
    u = torch.from_numpy(deuxtours.vecteurs_playlists(modele, *e.visibles, e.titres, dev)).to(dev)

    def calcul(p, t):
        sortie = np.empty(len(p), dtype=np.float32)
        with torch.no_grad():
            for a in range(0, len(p), 1_000_000):
                pp = torch.from_numpy(np.asarray(p[a : a + 1_000_000], np.int64)).to(dev)
                tt = torch.from_numpy(np.asarray(t[a : a + 1_000_000], np.int64)).to(dev)
                sortie[a : a + len(pp)] = (u[pp] * modele.morceaux(tt)).sum(1).cpu().numpy()
        return {"deuxtours_cos": sortie}

    for nom in noms:
        with journal.Chrono() as ch:
            table.completer(decoupe, nom, calcul, dire=lambda _: None)
        dire(f"deuxtours_cos ajouté à {decoupe}/{nom} ({ch.duree_s:.0f} s)")


def stats(decoupes: list[str]) -> None:
    """Ajoute au .json de `deuxtours` la moyenne et l'écart-type du score aux rangs 1, 50, 300."""
    import json

    import polars as pl

    for d in decoupes:
        t = candidats.lire(SOURCE, d)
        res = {}
        for r in (1, 50, 300):
            x = t.filter(pl.col("rang") == r)["score"]
            res[str(r)] = {
                "moyenne": round(float(x.mean()), 4),
                "ecart_type": round(float(x.std()), 4),
            }
        chemin = candidats.chemin(SOURCE, d).with_suffix(".json")
        infos = json.loads(chemin.read_text(encoding="utf-8"))
        infos["score_par_rang"] = res
        chemin.write_text(json.dumps(infos, indent=1, ensure_ascii=False), encoding="utf-8")
        dire(f"{d} : {res}")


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
    elif etape == "produire":
        produire(reste[0], float(reste[1]), reste[2:])
    elif etape == "stats":
        stats(reste)
    elif etape == "paires":
        paires(reste[0], reste[1], reste[2:])
    else:
        print(__doc__)
        sys.exit(1)
