"""ORDRE 31 du ticket 21 : deux tours affiné sur NÉGATIFS DIFFICILES (variable `s_dur`).

    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_dur.py unions B2a B2b B2c B2d V B
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_dur.py affiner [EPOQUES]
    UV_NO_SYNC=1 uv run python -X utf8 scripts/mac_ethan_dur.py mesurer

Départ : le modèle B2tous (aucun caché des plis B2, de B, V, V2). Affinage sur les 4 plis :
pour chaque playlist, les candidats de l'union de nos 9 sources (300 premiers de chacune) ;
positifs = ses cachés parmi eux, négatifs = tous les autres candidats (ceux que nos sources
classent haut, donc difficiles). Perte : softmax découplée sur le groupe de candidats (chaque
positif contre les seuls négatifs de sa playlist). Puis `s_dur` = produit des deux tours pour
chaque couple de l'union de V (et B) ; mesures sur V : union triée par `s_dur`, et `s_dur`
ajoutée au reclasseur (A) de l'ORDRE 30.
"""

import sys
import time
from pathlib import Path

import numpy as np
import polars as pl

sys.path.insert(0, str(Path(__file__).parent))

from banc import cache, candidats, comparer, journal  # noqa: E402
from banc.mac_ethan import deuxtours, pic_memoire_mo  # noqa: E402

SOURCES = ["voisins", "cooc", "suites", "jumeaux", "artiste", "album", "titre",
           "vecteurs_propages", "deuxtours_b2"]  # fmt: skip
MAX_CAND = 1500
LOT = 96


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def dossier() -> Path:
    d = cache.dossier_derive("mac_ethan") / "dur"
    d.mkdir(parents=True, exist_ok=True)
    return d


def unions(decoupes: list[str]) -> None:
    """Union des 9 sources (300 premiers de chacune) en CSR : indptr, morceaux, étiquette."""
    for d in decoupes:
        e = candidats.entree(d)
        parts = [candidats.lire(s, d).select("playlist_idx", "track_idx") for s in SOURCES]
        u = pl.concat(parts).unique().sort(["playlist_idx", "track_idx"])
        del parts
        nb = np.diff(e.masques_indptr)
        caches = pl.DataFrame({
            "playlist_idx": np.repeat(np.arange(len(e), dtype=np.int32), nb),
            "track_idx": np.asarray(e.masques_indices, dtype=np.int32),
            "y": np.ones(int(nb.sum()), dtype=np.int8),
        })  # fmt: skip
        u = (
            u.join(caches, on=["playlist_idx", "track_idx"], how="left")
            .with_columns(pl.col("y").fill_null(0))
            .sort(["playlist_idx", "track_idx"])
        )
        p = u["playlist_idx"].to_numpy()
        indptr = np.searchsorted(p, np.arange(len(e) + 1)).astype(np.int64)
        np.save(dossier() / f"{d}_indptr.npy", indptr)
        np.save(dossier() / f"{d}_morceaux.npy", u["track_idx"].to_numpy().astype(np.int32))
        np.save(dossier() / f"{d}_y.npy", u["y"].to_numpy().astype(np.int8))
        dire(f"union {d} : {len(u)} couples, {int(u['y'].sum())} cachés, "
             f"{np.diff(indptr).mean():.0f} candidats par playlist, pic {pic_memoire_mo():.0f} Mo")  # fmt: skip


def lire_union(d: str):
    return tuple(np.load(dossier() / f"{d}_{k}.npy") for k in ("indptr", "morceaux", "y"))


def lot_tenseurs(e, union, lignes, dev):
    """Visibles, titres et candidats (rembourrés à MAX_CAND, -1 = vide) d'un lot de playlists."""
    import torch

    indptr, morceaux, y = union
    sous_ip = np.asarray(e.visibles_indptr)
    vis = np.full((len(lignes), deuxtours.MAX_VISIBLES), -1, dtype=np.int64)
    cand = np.full((len(lignes), MAX_CAND), -1, dtype=np.int64)
    lab = np.zeros((len(lignes), MAX_CAND), dtype=np.float32)
    for k, i in enumerate(lignes):
        v = np.asarray(e.visibles_indices[sous_ip[i] : sous_ip[i + 1]])[: deuxtours.MAX_VISIBLES]
        vis[k, : len(v)] = v
        c = morceaux[indptr[i] : indptr[i + 1]][:MAX_CAND]
        cand[k, : len(c)] = c
        lab[k, : len(c)] = y[indptr[i] : indptr[i + 1]][:MAX_CAND]
    tri, ent = deuxtours.coder_titres(e.titres[lignes])
    f = lambda a: torch.from_numpy(a).to(dev)  # noqa: E731
    return f(vis), f(tri.astype(np.int64)), f(ent.astype(np.int64)), f(cand), f(lab)


def scores_groupe(modele, vis, tri, ent, cand, temperature: float):
    import torch

    u = modele.playlists(vis, tri, ent)  # (L, d)
    masque = cand >= 0
    v = modele.morceaux(cand.clamp(min=0).reshape(-1)).reshape(*cand.shape, -1)
    s = torch.einsum("ld,lcd->lc", u, v) / temperature
    return s.masked_fill(~masque, -1e4), masque


def affiner(epoques: int = 2) -> None:
    import mac_ethan_deuxtours as d2
    import torch

    dev, modele, _, _ = d2.charger_modele("B2tous")
    r = deuxtours.Reglages()
    creuses = {id(p) for p in modele.tables_creuses()}
    denses = [p for p in modele.parameters() if id(p) not in creuses]
    opts = (torch.optim.AdamW(denses, lr=2e-4, weight_decay=0.01, fused=True),
            torch.optim.Adam(modele.tables_creuses(), lr=2e-3, fused=True))  # fmt: skip
    plis = cache.plis("B2")
    donnees = [(candidats.entree(p), lire_union(p)) for p in plis]
    rng = np.random.default_rng(0)
    modele.train()
    debut, pas, moyenne = time.time(), 0, None
    for ep in range(epoques):
        ordre = [(k, i) for k, (e, _) in enumerate(donnees) for i in range(len(e))]
        ordre = [ordre[j] for j in rng.permutation(len(ordre))]
        for a in range(0, len(ordre), LOT):
            groupe = ordre[a : a + LOT]
            pertes = []
            for k in {g[0] for g in groupe}:
                lignes = np.array([i for kk, i in groupe if kk == k])
                e, union = donnees[k]
                vis, tri, ent, cand, lab = lot_tenseurs(e, union, lignes, dev)
                s, masque = scores_groupe(modele, vis, tri, ent, cand, r.temperature)
                pos = lab > 0
                lse_neg = torch.logsumexp(s.masked_fill(pos | ~masque, -1e4), dim=1, keepdim=True)
                l = (-s + torch.logaddexp(s, lse_neg))[pos]  # noqa: E741
                if l.numel():
                    pertes.append(l)
            if not pertes:
                continue
            perte = torch.cat(pertes).mean()
            for o in opts:
                o.zero_grad(set_to_none=True)
            perte.backward()
            for o in opts:
                o.step()
            pas += 1
            if pas % 50 == 0:
                x = float(perte.detach())
                moyenne = x if moyenne is None else 0.9 * moyenne + 0.1 * x
            if pas % 500 == 0:
                dire(f"époque {ep + 1}, pas {pas}, perte {moyenne:.4f}, {time.time() - debut:.0f} s, "
                     f"pic {pic_memoire_mo():.0f} Mo")  # fmt: skip
    torch.save({"etat": modele.state_dict(), "reglages": r.en_dict(), "pas": pas},
               cache.dossier_derive("mac_ethan") / "deuxtours_dur.pt")  # fmt: skip
    dire(f"affinage : {pas} pas en {time.time() - debut:.0f} s")


def noter_union(modele, dev, d: str) -> np.ndarray:
    """`s_dur` pour chaque couple de l'union de la découpe (ordre du CSR)."""
    import torch

    e = candidats.entree(d)
    union = lire_union(d)
    sortie = np.full(len(union[1]), np.nan, dtype=np.float32)
    indptr = union[0]
    modele.eval()
    with torch.no_grad():
        for a in range(0, len(e), 256):
            lignes = np.arange(a, min(len(e), a + 256))
            vis, tri, ent, cand, _ = lot_tenseurs(e, union, lignes, dev)
            s, masque = scores_groupe(modele, vis, tri, ent, cand, 1.0)
            s = s.float().cpu().numpy()
            for k, i in enumerate(lignes):
                n = min(int(indptr[i + 1] - indptr[i]), MAX_CAND)
                sortie[indptr[i] : indptr[i] + n] = s[k, :n]
    np.save(dossier() / f"{d}_s_dur.npy", sortie)
    return sortie


def mesurer() -> None:
    import mac_ethan_deuxtours as d2
    import mac_ethan_volume as vol
    import torch

    from banc.arbitre import table

    dev, modele, _, _ = d2.charger_modele("B2tous")
    etat = torch.load(cache.dossier_derive("mac_ethan") / "deuxtours_dur.pt", map_location="cpu")
    modele.load_state_dict(etat["etat"], strict=False)
    e = candidats.entree("V")
    for d in ("V", "B"):
        noter_union(modele, dev, d)
    # (1) l'union de V triée par s_dur seule
    ip, mo, _ = lire_union("V")
    s = np.load(dossier() / "V_s_dur.npy")
    p = np.repeat(np.arange(len(e), dtype=np.int32), np.diff(ip))
    garde = np.isfinite(s)
    tab = candidats.normaliser(p[garde], mo[garde], s[garde], e.visibles, n_max=300)
    m = candidats.mesurer(tab, e, candidats.vue("V").populaires())
    impair = np.arange(len(e)) % 2 == 1
    ni = comparer.Notes(m["notes"].ndcg[impair], m["notes"].recall[impair]).score()["score"]
    dire(f"(1) union de V triée par s_dur seule : V {m['score']['score']:.4f}, V impair {ni:.4f}")

    # (2) s_dur ajoutée aux tables du reclasseur (A) : B (apprentissage) et V (notation)
    def calcul_pour(d):
        ipd, mod, _ = lire_union(d)
        sd = np.load(dossier() / f"{d}_s_dur.npy")
        pd_ = np.repeat(np.arange(len(ipd) - 1, dtype=np.int64), np.diff(ipd))
        cles = pd_ * 10**8 + mod
        ordre = np.argsort(cles)
        cles, sd = cles[ordre], sd[ordre]

        def calcul(pl_idx, tr_idx):
            k = np.asarray(pl_idx, np.int64) * 10**8 + np.asarray(tr_idx, np.int64)
            pos = np.clip(np.searchsorted(cles, k), 0, len(cles) - 1)
            return {"s_dur": np.where(cles[pos] == k, sd[pos], np.nan).astype(np.float32)}

        return calcul

    for d in ("B", "V"):
        table.completer(d, vol.NOM, calcul_pour(d), dire=lambda _: None)
    vol.essai("A_dur", ["B"])
    vol.comparer_essais("A", "A_dur")
    journal.journaliser(session="mac_ethan", modele="s_dur", parametres={"pas": etat["pas"]},
                        decoupe="V", score=m["score"], note=f"(1) union triée par s_dur ; impair {ni:.4f}")  # fmt: skip


if __name__ == "__main__":
    etape, *reste = sys.argv[1:]
    if etape == "unions":
        unions(reste)
    elif etape == "affiner":
        affiner(int(reste[0]) if reste else 2)
    elif etape == "mesurer":
        mesurer()
