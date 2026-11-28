"""Mac de Titouan, ordre 2 : table des œuvres corrigée, puis la source `voisins_oeuvre` sur V.

Étapes (`--etapes`, par défaut « oeuvres,reference,essais ») :
- oeuvres : recalcule `oeuvre_idx` avec le garde-fou corrigé (composante géante recoupée par
  artiste + titre, puis par vecteur), le resauve sous $DEEZER_CACHE/mac_titouan avec la part
  de chaque version comptée sur la vue V, et mesure la couverture.
- reference : la source `voisins` de référence sur V (un seul réglage, `REGLAGES`), relue si
  `candidats/V/voisins_ref_mac.parquet` existe, sinon calculée et écrite sous ce nom.
- essais : `voisins_oeuvre` en mode « produit » pour chaque réglage de voisinage de
  `ESSAIS` et chaque `max_versions` de `MAX_VERSIONS` (un seul calcul de voisinage par
  réglage : la coupe par nombre de versions se fait ensuite). Pour chaque essai : score seul
  (global, scénarios, moitiés), r@50/100/300, cachés trouvés dans ses 300 et absents des 300
  de la référence, et mesure de l'union référence + essai. Chaque essai est journalisé
  (session « mac_titouan »). Résultats : $DEEZER_CACHE/mac_titouan/ordre2.json.
- ecrire : écrit `voisins_oeuvre` pour V, B, V2 et test avec le réglage `--reglage`
  (nom d'un essai) et `--max-versions`. V, B, V2 partagent la vue de validation (un seul
  modèle) ; test a sa propre vue (tout l'entraînement + visibles du test), parts recomptées
  sur cette vue. Aucun score n'est calculé sur V2.

Anti-fuite : les sources ne lisent que `candidats.vue` et `candidats.entree(...).visibles` ;
la vérité (`e.masques_*`) ne sert qu'à noter sur V.

    uv run python -X utf8 scripts/mac_titouan_ordre2.py
    uv run python -X utf8 scripts/mac_titouan_ordre2.py --etapes ecrire --reglage k500_l50 \
        --max-versions 2
"""

import argparse
import json
from dataclasses import replace

import numpy as np
import polars as pl

from banc import cache, candidats, journal
from banc.mac_titouan import oeuvres, voisins_oeuvre
from banc.mac_titouan.suivi import Etape, dire
from banc.modeles.voisins_playlists import Reglages, Voisinage

SESSION = "mac_titouan"
REFERENCE = "voisins_ref_mac"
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
ESSAIS = {
    "k500_l50": REGLAGES,
    "k1000_l50": replace(REGLAGES, k=1000),
    "k500_l0": replace(REGLAGES, lissage=0.0),
}
MAX_VERSIONS = (1, 2, 3, 5)
SORTIE = "ordre2.json"


def _lire_resultats() -> dict:
    chemin = oeuvres.dossier() / SORTIE
    return json.loads(chemin.read_text(encoding="utf-8")) if chemin.exists() else {}


def _ecrire_resultats(resultats: dict) -> None:
    chemin = oeuvres.dossier() / SORTIE
    chemin.write_text(json.dumps(resultats, ensure_ascii=False, indent=1), encoding="utf-8")
    dire(f"écrit : {chemin}")


# --------------------------------------------------------------------------------------
# Étape « oeuvres »
# --------------------------------------------------------------------------------------


def couverture(oeuvre_idx: np.ndarray, comptes: np.ndarray, indices_vue, textes) -> dict:
    o = oeuvre_idx.astype(np.int64)
    taille = np.bincount(o)
    vus = comptes > 0
    taille_vue = np.bincount(o, weights=vus.astype(np.float64))
    occ = o[np.asarray(indices_vue)]
    gros = []
    for g in np.argsort(-taille)[:5]:
        membres = np.flatnonzero(o == g)
        ex = textes[membres.tolist()]
        artistes = ex.group_by("artist_name").len().sort("len", descending=True)
        gros.append(
            {
                "taille": int(taille[g]),
                "dans_la_vue": int(taille_vue[g]),
                "titre_exemple": ex["song_title"][0],
                "artistes": [f"{a} ({n})" for a, n in artistes.head(5).iter_rows()],
                "nb_artistes": len(artistes),
            }
        )
    return {
        "n_oeuvres": int(len(taille)),
        "morceaux_dans_oeuvre_2plus": round(float((taille[o] >= 2).mean()), 4),
        "occurrences_vue_dans_oeuvre_2plus_catalogue": round(float((taille[occ] >= 2).mean()), 4),
        "occurrences_vue_dans_oeuvre_2plus_vues": round(float((taille_vue[occ] >= 2).mean()), 4),
        "oeuvres_plus_de_64": int((taille > 64).sum()),
        "oeuvres_plus_de_32": int((taille > 32).sum()),
        "plus_grosses": gros,
    }


def etape_oeuvres(resultats: dict) -> None:
    socle = cache.charger()
    n = socle.n_morceaux
    with Etape("oeuvres : numeroter (garde-fou corrigé)"):
        oeuvre_idx = oeuvres.numeroter(socle.textes, socle.embeddings, socle.echelles, n)
    vue = candidats.vue("V")
    with Etape("oeuvres : parts (vue V) + sauver + couverture"):
        comptes = np.bincount(vue.indices, minlength=n)
        part = oeuvres.parts_de_version(oeuvre_idx, comptes)
        ou = oeuvres.sauver(oeuvre_idx, {"V": part})
        resultats["couverture"] = couverture(oeuvre_idx, comptes, vue.indices, socle.textes)
    resultats["table_sauvee"] = str(ou)
    dire("couverture : " + json.dumps(resultats["couverture"], ensure_ascii=False, indent=1))


# --------------------------------------------------------------------------------------
# Mesures
# --------------------------------------------------------------------------------------


def cles(lignes, morceaux, base: int) -> np.ndarray:
    return np.asarray(lignes, dtype=np.int64) * base + np.asarray(morceaux, dtype=np.int64)


def caches_trouves(table: pl.DataFrame, e, base: int, k: int = 300) -> np.ndarray:
    """Clés (playlist, morceau) des cachés présents dans les `k` premiers candidats."""
    tete = table.filter(pl.col("rang") <= k)
    c = cles(tete["playlist_idx"].to_numpy(), tete["track_idx"].to_numpy(), base)
    nb = np.diff(e.masques_indptr)
    verite = cles(np.repeat(np.arange(len(e)), nb), e.masques_indices, base)
    return np.intersect1d(c, verite)


def resume(m: dict) -> dict:
    s = m["score"]
    return {
        "score": round(float(s["score"]), 5),
        "ndcg": round(float(s["ndcg"]), 5),
        "recall": round(float(s["recall"]), 5),
        "moities": [round(float(x), 5) for x in m["moities"]],
        "par_scenario": {k: round(float(v["score"]), 5) for k, v in m["par_scenario"].items()},
        "r@k": {str(k): round(m["plafonds"]["global"][k]["rappel"], 5) for k in (50, 100, 300)},
        "pl@300": round(m["plafonds"]["global"][300]["plafond"], 5),
    }


def journaliser(modele: str, parametres: dict, m: dict, etape: Etape, note: str = "") -> None:
    journal.journaliser(
        session=SESSION,
        modele=modele,
        parametres=parametres,
        decoupe="V",
        score=m["score"],
        par_scenario=m["par_scenario"],
        duree_s=round(etape.duree_s, 1),
        memoire_max_mo=round(etape.pic_mo),
        note=note,
    )


# --------------------------------------------------------------------------------------
# Étape « reference »
# --------------------------------------------------------------------------------------


def reference(e, vue) -> pl.DataFrame:
    chemin = candidats.chemin(REFERENCE, "V")
    if chemin.exists():
        dire(f"référence relue : {chemin}")
        return candidats.lire(REFERENCE, "V")
    with Etape("référence : voisins sur V"):
        modele = Voisinage(vue.indptr, vue.indices, vue.n_morceaux, vue.titres)
        p, t, s = modele.candidats(
            *e.visibles, REGLAGES, lignes=e.lignes, titres=e.titres, ordonnee=e.ordonnee
        )
        del modele
        candidats.ecrire(REFERENCE, "V", p, t, s, e.visibles, REGLAGES.en_dict())
    dire(f"référence écrite : {chemin}")
    return candidats.lire(REFERENCE, "V")


# --------------------------------------------------------------------------------------
# Étape « essais »
# --------------------------------------------------------------------------------------


def rang_de_version(versions) -> np.ndarray:
    """Rang (0 = plus grande part) de chaque morceau parmi les versions de son œuvre."""
    indptr, ordre = versions
    rang = np.empty(len(ordre), dtype=np.int32)
    rang[ordre] = np.arange(len(ordre)) - np.repeat(indptr[:-1], np.diff(indptr))
    return rang


def modele_oeuvres(decoupe: str, vue, avec_titres: bool):
    comptes = np.bincount(vue.indices, minlength=vue.n_morceaux)
    table = oeuvres.table(decoupe, comptes)
    return voisins_oeuvre.VoisinageOeuvres(
        vue.indptr,
        vue.indices,
        vue.n_morceaux,
        table.oeuvre_idx,
        table.part,
        titres=vue.titres if avec_titres else None,
    )


def triplets(modele, e, r: Reglages, max_versions: int):
    return modele.candidats(
        *e.visibles,
        r,
        lignes=e.lignes,
        titres=e.titres if r.poids_titre > 0 else None,
        ordonnee=e.ordonnee,
        mode="produit",
        max_versions=max_versions,
    )


def etape_essais(resultats: dict) -> None:
    e = candidats.entree("V")
    vue = candidats.vue("V")
    repli = vue.populaires()
    base = max(int(vue.n_morceaux), int(e.masques_indices.max()) + 1) + 2
    n_caches = len(e.masques_indices)
    nb_masques = np.diff(e.masques_indptr)

    t_ref = reference(e, vue)
    with Etape("référence : mesure") as et:
        m_ref = candidats.mesurer(t_ref, e, repli)
    resultats["reference"] = resume(m_ref) | {"source": REFERENCE, "reglages": REGLAGES.en_dict()}
    print(candidats.afficher(m_ref, f"référence {REFERENCE}"), flush=True)
    journaliser(REFERENCE, REGLAGES.en_dict(), m_ref, et, "ordre 2 : référence voisins (V)")
    trouves_ref = caches_trouves(t_ref, e, base)

    with Etape("voisins_oeuvre : modèle (vue V)"):
        modele = modele_oeuvres("V", vue, avec_titres=True)
    rang_v = rang_de_version(modele.versions)
    resultats.setdefault("essais", {})
    for nom, r in ESSAIS.items():
        with Etape(f"voisins_oeuvre {nom} : voisinage") as et_vois:
            p, t, s = triplets(modele, e, r, max(MAX_VERSIONS))
        for mv in MAX_VERSIONS:
            cle_essai = f"{nom}_mv{mv}"
            with Etape(f"essai {cle_essai}", bavard=False) as et:
                garde = rang_v[t] < mv
                table = candidats.normaliser(p[garde], t[garde], s[garde], e.visibles)
                m = candidats.mesurer(table, e, repli)
                m_union = candidats.mesurer([t_ref, table], e, repli)
                trouves = caches_trouves(table, e, base)
                nouveaux = np.setdiff1d(trouves, trouves_ref, assume_unique=True)
                perdus = np.setdiff1d(trouves_ref, trouves, assume_unique=True)
                par_pl = np.bincount(nouveaux // base, minlength=len(e)) / np.maximum(nb_masques, 1)
            parametres = r.en_dict() | {"mode": "produit", "max_versions": mv}
            res = resume(m) | {
                "reglages": parametres,
                "caches_trouves_300": int(len(trouves)),
                "nouveaux_vs_reference": int(len(nouveaux)),
                "part_nouveaux_micro": round(len(nouveaux) / n_caches, 5),
                "part_nouveaux_par_playlist": round(float(par_pl.mean()), 5),
                "absents_vs_reference": int(len(perdus)),
                "union": resume(m_union),
                "duree_voisinage_s": round(et_vois.duree_s, 1),
                "pic_mo": round(max(et.pic_mo, et_vois.pic_mo)),
            }
            resultats["essais"][cle_essai] = res
            dire(
                f"{cle_essai} : seul {res['score']:.4f} ({res['moities'][0]:.4f} / "
                f"{res['moities'][1]:.4f}), r@300 {res['r@k']['300']:.4f}, nouveaux "
                f"{len(nouveaux)} ({res['part_nouveaux_micro']:.2%}), union "
                f"{res['union']['score']:.4f} r@300 {res['union']['r@k']['300']:.4f}"
            )
            journaliser("voisins_oeuvre", parametres, m, et, f"ordre 2 : {cle_essai} seul")
            journaliser(
                f"{REFERENCE}+voisins_oeuvre",
                parametres,
                m_union,
                et,
                f"ordre 2 : union {cle_essai}",
            )
            _ecrire_resultats(resultats)
        del p, t, s


# --------------------------------------------------------------------------------------
# Étape « ecrire »
# --------------------------------------------------------------------------------------


def etape_ecrire(resultats: dict, reglage: str, max_versions: int, decoupes) -> None:
    r = ESSAIS[reglage]
    parametres = r.en_dict() | {"mode": "produit", "max_versions": max_versions, "essai": reglage}
    ecrits = resultats.setdefault("ecrits", {})
    validation = [d for d in decoupes if d in ("V", "B", "V2")]
    if validation:
        vue = candidats.vue("V")
        with Etape("ecrire : modèle (vue de validation)"):
            modele = modele_oeuvres("V", vue, r.poids_titre > 0)
        for d in validation:
            e = candidats.entree(d)
            with Etape(f"ecrire : voisins_oeuvre {d}"):
                p, t, s = triplets(modele, e, r, max_versions)
                chemin = candidats.ecrire(voisins_oeuvre.SOURCE, d, p, t, s, e.visibles, parametres)
            ecrits[d] = {"parquet": str(chemin), "json": str(chemin.with_suffix(".json"))}
            ecrits[d] |= Etape.journal[f"ecrire : voisins_oeuvre {d}"]
            dire(f"écrit {chemin}")
            del p, t, s, e
            _ecrire_resultats(resultats)
        del modele, vue
    if "test" in decoupes:
        vue = candidats.vue("test")
        e = candidats.entree("test")
        with Etape("ecrire : modèle (vue test)"):
            modele = modele_oeuvres("test", vue, r.poids_titre > 0)
        with Etape("ecrire : voisins_oeuvre test"):
            p, t, s = triplets(modele, e, r, max_versions)
            chemin = candidats.ecrire(
                voisins_oeuvre.SOURCE, "test", p, t, s, e.visibles, parametres
            )
        ecrits["test"] = {"parquet": str(chemin), "json": str(chemin.with_suffix(".json"))}
        ecrits["test"] |= Etape.journal["ecrire : voisins_oeuvre test"]
        dire(f"écrit {chemin}")
        _ecrire_resultats(resultats)


def main():
    a = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    a.add_argument("--etapes", default="oeuvres,reference,essais")
    a.add_argument("--reglage", default="k500_l50", choices=list(ESSAIS))
    a.add_argument("--max-versions", type=int, default=2)
    a.add_argument("--decoupes", default="V,B,V2,test")
    args = a.parse_args()
    etapes = args.etapes.split(",")
    resultats = _lire_resultats()
    if "oeuvres" in etapes:
        etape_oeuvres(resultats)
        _ecrire_resultats(resultats)
    if "reference" in etapes and "essais" not in etapes:
        reference(candidats.entree("V"), candidats.vue("V"))
    if "essais" in etapes:
        etape_essais(resultats)
    if "ecrire" in etapes:
        etape_ecrire(resultats, args.reglage, args.max_versions, args.decoupes.split(","))
    resultats["etapes"] = resultats.get("etapes", {}) | Etape.journal
    _ecrire_resultats(resultats)


if __name__ == "__main__":
    main()
