"""Mac de Titouan, ordre 1 : mesures sur la découpe V, sans nouvelle source.

(a) part des morceaux cachés trouvés tels quels dans les 300 candidats de `voisins`, et part
    des cachés NON trouvés tels quels dont l'ŒUVRE est dans les 300 sous un autre identifiant :
    (a1) œuvre = clé texte « artiste + titre nettoyés » (`oeuvres.cles`) ;
    (a2) œuvre = `oeuvres.numeroter` (union vecteur collaboratif + texte).
    Table des œuvres sauvée sous $DEEZER_CACHE/mac_titouan (jamais dans git), couverture.
(b) part des cachés dont l'artiste est parmi les 100 artistes les plus votés par les voisines :
    (b1) vote d'artiste = Σ sur les k voisines de sim · (nombre de morceaux de l'artiste dans la
         voisine), c.-à-d. les votes de morceaux COMPLETS (avant toute coupe, visibles compris)
         sommés par artiste ;
    (b2) somme des scores des 3 000 premiers candidats (visibles exclus) par artiste.
(c) rappel de `voisins` à 300, 1 000 et 3 000 candidats.
Toutes les parts : moyenne par playlist (comme r@k de `candidats.plafonds`) et part globale
des cachés (« micro »), en global, par scénario et par moitié (lignes paires / impaires).

Anti-fuite : seuls `candidats.vue("V")` (la matrice des sources) et les métadonnées du socle
(textes, vecteurs, artiste) sont lus ; la vérité (`e.masques_*`) ne sert qu'à noter.

    uv run python -X utf8 scripts/mac_titouan_mesures_ordre1.py
"""

import json
import threading
import time

import numpy as np
import polars as pl
import psutil
from scipy import sparse

from banc import cache, candidats
from banc.mac_titouan import oeuvres
from banc.modeles import creux
from banc.modeles.voisins_playlists import Reglages, Voisinage

REGLAGES = Reglages(
    k=500,
    ponderation="rarete",
    rho=0.38,
    exp_longueur=0.5,
    lissage=50.0,
    puissance=2.0,
    exp_cible=0.0,
    lambda_position=0.0,
    poids_titre=0.3,
)
N_LONG = 3000
PALIERS = (300, 1000, 3000)
TOP_ARTISTES = 100


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


class Etape:
    """Durée et pic de mémoire vive (RSS échantillonnée toutes les 0,1 s) d'une étape."""

    journal: dict = {}

    def __init__(self, nom: str):
        self.nom = nom

    def _surveiller(self):
        p = psutil.Process()
        while not self._fin.is_set():
            self.pic = max(self.pic, p.memory_info().rss)
            self._fin.wait(0.1)

    def __enter__(self):
        self.pic = psutil.Process().memory_info().rss
        self._fin = threading.Event()
        self._fil = threading.Thread(target=self._surveiller, daemon=True)
        self._fil.start()
        self._debut = time.perf_counter()
        dire(f"début : {self.nom}")
        return self

    def __exit__(self, *_):
        duree = time.perf_counter() - self._debut
        self._fin.set()
        self._fil.join()
        self.pic = max(self.pic, psutil.Process().memory_info().rss)
        Etape.journal[self.nom] = {
            "duree_s": round(duree, 1),
            "pic_rss_mo": round(self.pic / 2**20),
        }
        dire(f"fin : {self.nom} ({duree:.1f} s, pic {self.pic / 2**20:.0f} Mo)")


# --------------------------------------------------------------------------------------
# Parts par groupe de playlists
# --------------------------------------------------------------------------------------


def groupes_de(e) -> dict:
    n = len(e)
    pair = np.arange(n) % 2 == 0
    g = {"global": np.ones(n, dtype=bool)}
    g |= {str(s): e.scenario == s for s in dict.fromkeys(e.scenario.tolist())}
    g |= {"moitie_paire": pair, "moitie_impaire": ~pair}
    return g


def parts(drapeau: np.ndarray, ligne_cache: np.ndarray, nb_masques: np.ndarray, groupes: dict):
    """`drapeau[j]` : vrai pour le j-ième caché. Moyenne par playlist et part micro."""
    compte = np.bincount(ligne_cache[drapeau], minlength=len(nb_masques))
    par_pl = compte / np.maximum(nb_masques, 1)
    return {
        nom: {
            "moyenne_par_playlist": round(float(par_pl[c].mean()), 4),
            "micro": round(float(compte[c].sum() / max(nb_masques[c].sum(), 1)), 4),
        }
        for nom, c in groupes.items()
    }


def appartient(lignes_a, valeurs_a, lignes_b, valeurs_b) -> np.ndarray:
    """Pour chaque (ligne_a, valeur_a) : le couple est-il dans {(ligne_b, valeur_b)} ?"""
    base = np.int64(max(int(valeurs_a.max(initial=0)), int(valeurs_b.max(initial=0))) + 2)
    a = lignes_a.astype(np.int64) * base + valeurs_a.astype(np.int64)
    b = np.unique(lignes_b.astype(np.int64) * base + valeurs_b.astype(np.int64))
    return np.isin(a, b, assume_unique=False)


# --------------------------------------------------------------------------------------
# Voisins : candidats longs ET votes d'artistes, à partir des mêmes voisines
# --------------------------------------------------------------------------------------


def voisins_et_artistes(modele: Voisinage, e, r: Reglages, artiste: np.ndarray, n_art: int):
    """Même boucle que `Voisinage.candidats` (k voisines, votes = sim @ X), mais on garde
    aussi, par playlist, les `TOP_ARTISTES` artistes au plus grand vote complet."""
    n = len(e)
    vi_indptr, vi_indices = e.visibles
    soi = np.asarray(e.lignes)
    requete, inverse, cible = modele._poids(r)
    q = modele._requetes(vi_indptr, vi_indices, r, requete, e.titres, e.ordonnee)
    # morceaux (et colonnes de mots) -> artistes ; mots et artiste -1 : ligne vide
    art_col = np.full(modele.n_colonnes, -1, dtype=np.int64)
    art_col[: len(artiste)] = artiste
    garde = art_col >= 0
    pa = sparse.csr_matrix(
        (np.ones(int(garde.sum()), dtype=np.float32), (np.flatnonzero(garde), art_col[garde])),
        shape=(modele.n_colonnes, n_art),
    )
    lot = max(50, min(300, 400_000 // max(r.k, 1)))
    marge = int(np.diff(vi_indptr).max()) if n else 0
    sorties, art_sorties = [], []
    for debut in range(0, n, lot):
        fin = min(n, debut + lot)
        sim = (q[debut:fin] @ modele.xt).tocsr()
        sim.data *= inverse[sim.indices]
        sim = creux.garder_top(sim, r.k + 1)
        sim.data[sim.indices == soi[debut:fin][creux.lignes_de(sim)]] = 0
        sim = creux.garder_top(creux.sans_zeros(sim), r.k)
        maxi = creux.max_par_ligne(sim)
        sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(r.puissance)
        votes = (sim @ modele.x).tocsr()
        if modele.n_colonnes > modele.n_morceaux:
            votes.data[votes.indices >= modele.n_morceaux] = 0
        if cible is not None:
            votes.data *= cible[votes.indices]
        art = creux.garder_top(creux.sans_zeros((votes @ pa).tocsr()), TOP_ARTISTES)
        pa_l, pa_a, _ = creux.triplets_tries(art)
        art_sorties.append((pa_l + debut, pa_a))
        votes = creux.garder_top(votes, N_LONG + marge)
        votes = creux.retirer_cases(votes, vi_indptr, vi_indices, debut)
        votes = creux.garder_top(votes, N_LONG)
        p, t, s = creux.triplets_tries(votes)
        sorties.append((p + debut, t, s))
        if (debut // lot) % 10 == 0:
            dire(f"voisins : {fin}/{n} playlists")
    cand = tuple(np.concatenate([x[i] for x in sorties]) for i in range(3))
    arts = tuple(np.concatenate([x[i] for x in art_sorties]) for i in range(2))
    return cand, arts


# --------------------------------------------------------------------------------------
# Programme
# --------------------------------------------------------------------------------------


def main():
    resultats: dict = {"reglages": REGLAGES.en_dict(), "n_long": N_LONG}
    socle = cache.charger()
    n_m = socle.n_morceaux
    e = candidats.entree("V")
    groupes = groupes_de(e)
    nb_masques = np.diff(e.masques_indptr).astype(np.int64)
    ligne_cache = np.repeat(np.arange(len(e)), nb_masques)
    caches = np.asarray(e.masques_indices, dtype=np.int64)
    resultats["n_playlists"] = len(e)
    resultats["n_caches"] = int(len(caches))
    resultats["playlists_par_scenario"] = {k: int(v.sum()) for k, v in groupes.items()}

    # ---------- Œuvres ----------
    with Etape("textes : lecture"):
        textes = socle.textes
    with Etape("a1 : oeuvres.cles (clé texte)"):
        cle = oeuvres.cles(textes)
    with Etape("a1 : numéro de clé texte"):
        n_txt = len(cle)
        rang = (cle.rank("dense") - 1).to_numpy()  # nul -> NaN/None
        cle_idx = np.arange(n_m, dtype=np.int64) + 10**9  # sans clé : seul
        valide = ~cle.is_null().to_numpy()
        cle_idx[:n_txt][valide] = rang[valide].astype(np.int64)
        resultats["a1_cles_nulles"] = int((~valide).sum() + (n_m - n_txt))
    del cle, rang
    with Etape("a2 : empreinte des vecteurs (contrôle des collisions)"):
        empreinte = oeuvres.cles_vecteur(socle.embeddings, socle.echelles, n_m)
    with Etape("a2 : oeuvres.numeroter (8,3 M morceaux)"):
        oeuvre_idx = oeuvres.numeroter(textes, socle.embeddings, socle.echelles, n_m)
    del textes
    g_vue = candidats.vue("V")
    with Etape("a2 : parts de version (comptes de la vue V) + sauver"):
        comptes = np.bincount(g_vue.indices, minlength=n_m)
        part = oeuvres.parts_de_version(oeuvre_idx, comptes)
        ou = oeuvres.sauver(oeuvre_idx, {"V": part})
    indices_vue = g_vue.indices
    resultats["table_sauvee"] = str(ou)

    # ---------- Couverture et anomalies ----------
    def couverture(groupe: np.ndarray, nom: str) -> dict:
        _, inv, taille = np.unique(groupe, return_inverse=True, return_counts=True)
        taille_m = taille[inv]
        vus = comptes > 0
        nb_vus = np.bincount(inv, weights=vus.astype(np.float64))[inv]
        occ = taille_m[indices_vue]
        occ_vus = nb_vus[indices_vue]
        ordre = np.argsort(-taille)[:5]
        gros = []
        for o in ordre:
            membres = np.flatnonzero(inv == o)
            ex = socle.textes[membres[:4].tolist()] if len(membres) else None
            gros.append(
                {
                    "taille": int(taille[o]),
                    "dans_la_vue": int(vus[membres].sum()),
                    "exemples": [
                        f"{a} — {t}"
                        for a, t in zip(
                            ex["artist_name"].to_list(), ex["song_title"].to_list(), strict=True
                        )
                    ]
                    if ex is not None
                    else [],
                }
            )
        res = {
            "n_groupes": int(len(taille)),
            "morceaux_dans_groupe_2plus": round(float((taille_m >= 2).mean()), 4),
            "occurrences_vue_dans_groupe_2plus_catalogue": round(float((occ >= 2).mean()), 4),
            "occurrences_vue_dans_groupe_2plus_vus": round(float((occ_vus >= 2).mean()), 4),
            "groupes_plus_de_64": int((taille > 64).sum()),
            "groupes_plus_de_1000": int((taille > 1000).sum()),
            "plus_gros": gros,
        }
        dire(f"couverture {nom} : {json.dumps(res, ensure_ascii=False)}")
        return res

    with Etape("couverture"):
        resultats["couverture_a1"] = couverture(cle_idx, "a1")
        resultats["couverture_a2"] = couverture(oeuvre_idx, "a2")
        emp = np.where(empreinte >= 0, empreinte, -np.arange(1, n_m + 1, dtype=np.int64))
        resultats["couverture_vecteur_seul"] = couverture(emp, "vecteur seul")
        resultats["vecteurs_absents"] = int((empreinte < 0).sum())
    del emp, empreinte

    # ---------- Voisins : 3 000 candidats + artistes votés ----------
    artiste = socle.morceaux["artiste"].to_numpy().astype(np.int64)
    n_art = int(artiste.max()) + 1
    with Etape("voisinage : construction"):
        modele = Voisinage(g_vue.indptr, g_vue.indices, g_vue.n_morceaux, g_vue.titres)
    del g_vue
    with Etape("voisins : 3 000 candidats + votes d'artistes"):
        (p, t, s), (art_l, art_a) = voisins_et_artistes(modele, e, REGLAGES, artiste, n_art)
    del modele
    with Etape("mesures"):
        # rang dans la playlist (triplets triés par playlist puis score décroissant)
        debut_pl = np.searchsorted(p, np.arange(len(e) + 1))
        rang_c = np.arange(len(p)) - debut_pl[p] + 1
        # contrôle : score officiel des 300 premiers (doit redonner 0,1720)
        table300 = pl.DataFrame(
            {"playlist_idx": p[rang_c <= 300], "track_idx": t[rang_c <= 300],
             "score": s[rang_c <= 300], "rang": rang_c[rang_c <= 300]}
        ).cast(candidats.SCHEMA)  # fmt: skip
        m = candidats.mesurer(table300, e, candidats.vue("V").populaires())
        resultats["controle_score_300"] = {
            "score": m["score"],
            "r@300": m["plafonds"]["global"][300]["rappel"],
            "par_scenario": {k: v["score"] for k, v in m["par_scenario"].items()},
            "moities": m["moities"],
        }
        dire(f"contrôle : score {m['score']['score']:.4f}, r@300 "
             f"{m['plafonds']['global'][300]['rappel']:.4f}")  # fmt: skip

        # (c) rappel à 300 / 1 000 / 3 000
        trouve = {}
        resultats["c_rappel"] = {}
        for k in PALIERS:
            sel = rang_c <= k
            trouve[k] = appartient(ligne_cache, caches, p[sel], t[sel])
            resultats["c_rappel"][str(k)] = parts(trouve[k], ligne_cache, nb_masques, groupes)

        # (a) œuvre présente sous un autre identifiant
        visibles_l = np.repeat(np.arange(len(e)), np.diff(e.visibles_indptr))
        visibles_t = np.asarray(e.visibles_indices, dtype=np.int64)
        for nom, grp in (("a1", cle_idx), ("a2", oeuvre_idx.astype(np.int64))):
            resultats[nom] = {}
            for k in PALIERS:
                sel = rang_c <= k
                oeuvre_la = appartient(ligne_cache, grp[caches], p[sel], grp[t[sel]])
                autre = oeuvre_la & ~trouve[k]
                resultats[nom][str(k)] = {
                    "tel_quel": parts(trouve[k], ligne_cache, nb_masques, groupes),
                    "autre_version_seulement": parts(autre, ligne_cache, nb_masques, groupes),
                    "tel_quel_ou_autre_version": parts(
                        trouve[k] | autre, ligne_cache, nb_masques, groupes
                    ),
                }
            # autre version parmi les VISIBLES (exclue des candidats par construction)
            dans_vis = appartient(ligne_cache, grp[caches], visibles_l, grp[visibles_t])
            resultats[nom]["oeuvre_parmi_les_visibles"] = parts(
                dans_vis, ligne_cache, nb_masques, groupes
            )

        # (b) artiste parmi les 100 plus votés
        art_c = artiste[caches]
        a_connu = art_c >= 0
        resultats["b_artiste_absent_part_des_caches"] = round(float((~a_connu).mean()), 4)
        b1 = a_connu & appartient(ligne_cache, np.maximum(art_c, 0), art_l, art_a)
        resultats["b1_vote_complet_top100"] = parts(b1, ligne_cache, nb_masques, groupes)
        # b2 : somme des scores des 3 000 candidats par artiste, top 100
        art_t = artiste[t]
        tb = (
            pl.DataFrame({"p": p, "a": art_t, "s": s})
            .filter(pl.col("a") >= 0)
            .group_by("p", "a")
            .agg(pl.col("s").sum())
            .sort(["p", "s", "a"], descending=[False, True, False])
            .with_columns(pl.int_range(1, pl.len() + 1).over("p").alias("r"))
            .filter(pl.col("r") <= TOP_ARTISTES)
        )
        b2 = a_connu & appartient(
            ligne_cache, np.maximum(art_c, 0), tb["p"].to_numpy(), tb["a"].to_numpy()
        )
        resultats["b2_scores_3000_top100"] = parts(b2, ligne_cache, nb_masques, groupes)
        # artiste du caché présent parmi les visibles (référence)
        art_vis = artiste[visibles_t]
        okv = art_vis >= 0
        bv = a_connu & appartient(ligne_cache, np.maximum(art_c, 0), visibles_l[okv], art_vis[okv])
        resultats["b_ref_artiste_parmi_les_visibles"] = parts(bv, ligne_cache, nb_masques, groupes)
        resultats["b_nb_artistes_votes_moyen"] = round(len(art_l) / len(e), 1)

    resultats["etapes"] = Etape.journal
    sortie = oeuvres.dossier() / "ordre1.json"
    sortie.parent.mkdir(parents=True, exist_ok=True)
    sortie.write_text(json.dumps(resultats, ensure_ascii=False, indent=1), encoding="utf-8")
    dire(f"écrit : {sortie}")
    print(json.dumps(resultats, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
