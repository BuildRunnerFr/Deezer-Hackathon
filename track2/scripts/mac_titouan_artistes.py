"""Mac de Titouan : table `votes_artistes` et source `artiste_vote` (banc.mac_titouan.artistes).

    uv run python -X utf8 scripts/mac_titouan_artistes.py essais          # V : table + variantes
    uv run python -X utf8 scripts/mac_titouan_artistes.py union           # V : gain sur l'union
    uv run python -X utf8 scripts/mac_titouan_artistes.py produire B V2 test [--source]

`essais` écrit `votes_artistes` pour V et garde les 1 000 meilleurs candidats de chaque
variante sous $DEEZER_CACHE/mac_titouan/artiste_vote_V/ (jamais dans git). `union` attend les
fichiers des sources produites par `banc.modeles.lancer produire V`, mesure les cachés trouvés
par `artiste_vote` hors de leur union, choisit la meilleure variante et écrit
`artiste_vote` pour V. `produire` écrit `votes_artistes` (et `artiste_vote` avec `--source`)
pour les autres découpes. Anti-fuite : seuls `candidats.vue(decoupe)` et la colonne artiste du
socle sont lus ; la vérité ne sert qu'à noter. Le score de V2 n'est jamais calculé.
"""

import json
import sys
import threading
import time
from pathlib import Path

import numpy as np
import polars as pl
import psutil

from banc import cache, candidats, journal, ressources
from banc.mac_titouan import artistes as ar
from banc.modeles.voisins_playlists import Voisinage

SESSION = "mac_titouan"
N_LONG = 1000
VARIANTES = [
    ar.Variante(n_artistes=50),
    ar.Variante(n_artistes=100),
    ar.Variante(n_artistes=300),
    ar.Variante(n_artistes=100, exposant=0.5),
    ar.Variante(n_artistes=100, exposant=0.5, melange=0.5),
    ar.Variante(n_artistes=300, exposant=0.5),
]
UNION_ATTENDUE = (
    "voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "vecteurs_propages"
)  # fmt: skip
SEUIL = 0.01  # signal d'arrêt : gain de r@300 de l'union


def dire(message: str) -> None:
    print(f"[{time.strftime('%H:%M:%S')}] {message}", flush=True)


def dossier() -> Path:
    d = cache.dossier_derive("mac_titouan") / "artiste_vote_V"
    d.mkdir(parents=True, exist_ok=True)
    return d


class Chrono:
    """Durée et pic de mémoire vive (RSS échantillonnée toutes les 0,1 s)."""

    def __enter__(self):
        self.pic = psutil.Process().memory_info().rss
        self._fin = threading.Event()
        self._fil = threading.Thread(target=self._surveiller, daemon=True)
        self._fil.start()
        self._debut = time.perf_counter()
        return self

    def _surveiller(self):
        p = psutil.Process()
        while not self._fin.is_set():
            self.pic = max(self.pic, p.memory_info().rss)
            self._fin.wait(0.1)

    def __exit__(self, *_):
        self.duree_s = time.perf_counter() - self._debut
        self._fin.set()
        self._fil.join()
        self.pic_mo = max(self.pic, psutil.Process().memory_info().rss) / 2**20


# --------------------------------------------------------------------------------------
# Calcul
# --------------------------------------------------------------------------------------


def ecrire_votes(table: pl.DataFrame, decoupe: str, parametres: dict) -> Path:
    sortie = candidats.chemin("votes_artistes", decoupe)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    provisoire = sortie.with_suffix(".tmp")
    table.write_parquet(provisoire, compression="zstd")
    provisoire.replace(sortie)
    infos = {
        "table": "votes_artistes",
        "decoupe": decoupe,
        "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
        "lignes": len(table),
        "playlists_servies": table["playlist_idx"].n_unique(),
        "colonnes": {k: str(v) for k, v in ar.SCHEMA_VOTES.items()},
        "parametres": parametres,
    }
    sortie.with_suffix(".json").write_text(
        json.dumps(infos, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    return sortie


def preparer(decoupe: str):
    """Modèle de voisins et catalogue d'artistes sur la vue de la découpe."""
    socle = cache.charger()
    artiste = socle.morceaux["artiste"].to_numpy().astype(np.int64)
    v = candidats.vue(decoupe)
    comptes = np.bincount(v.indices, minlength=v.n_morceaux)
    catalogue = ar.Catalogue(artiste, comptes, int(artiste.max()) + 1)
    modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
    return modele, catalogue, artiste


def parametres_de(variante=None) -> dict:
    p = {"voisins": ar.REGLAGES_REFERENCE.en_dict(), "n_artistes_table": ar.N_ARTISTES_TABLE}
    if variante is not None:
        p["variante"] = variante.en_dict()
    return p


# --------------------------------------------------------------------------------------
# Mesures
# --------------------------------------------------------------------------------------


def groupes_de(e) -> dict:
    pair = np.arange(len(e)) % 2 == 0
    g = {"global": np.ones(len(e), dtype=bool)}
    g |= {str(s): e.scenario == s for s in dict.fromkeys(e.scenario.tolist())}
    return g | {"moitie_paire": pair, "moitie_impaire": ~pair}


class Verite:
    def __init__(self, e):
        self.n = len(e)
        self.nb = np.diff(e.masques_indptr).astype(np.int64)
        self.ligne = np.repeat(np.arange(self.n, dtype=np.int64), self.nb)
        self.base = np.int64(10**8)
        self.cles = self.ligne * self.base + np.asarray(e.masques_indices, dtype=np.int64)
        self.groupes = groupes_de(e)

    def trouves(self, lignes, morceaux) -> np.ndarray:
        """Drapeau par caché : présent parmi les (lignes, morceaux) donnés."""
        return np.isin(self.cles, np.asarray(lignes, np.int64) * self.base + morceaux)

    def parts(self, drapeau) -> dict:
        compte = np.bincount(self.ligne[drapeau], minlength=self.n)
        par_pl = compte / np.maximum(self.nb, 1)
        return {nom: round(float(par_pl[c].mean()), 4) for nom, c in self.groupes.items()}


def table_de(lignes, morceaux, scores, n=300) -> pl.DataFrame:
    rg = ar.rangs(lignes)
    garde = rg <= n
    return pl.DataFrame(
        {"playlist_idx": lignes[garde], "track_idx": morceaux[garde],
         "score": scores[garde], "rang": rg[garde]}
    ).cast(candidats.SCHEMA)  # fmt: skip


def lire_variante(nom: str):
    t = pl.read_parquet(dossier() / f"{nom}.parquet")
    return (t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy(), t["score"].to_numpy())


# --------------------------------------------------------------------------------------
# Étapes
# --------------------------------------------------------------------------------------


def essais():
    e = candidats.entree("V")
    verite = Verite(e)
    repli = candidats.vue("V").populaires()
    with Chrono() as c_prep:
        modele, catalogue, artiste = preparer("V")
    dire(f"préparation : {c_prep.duree_s:.0f} s, pic {c_prep.pic_mo:.0f} Mo")
    with Chrono() as c:
        table, sorties = ar.calculer(modele, e, artiste, catalogue, VARIANTES, n_long=N_LONG,
                                     dire=dire)  # fmt: skip
    dire(
        f"calcul V (table + {len(VARIANTES)} variantes) : {c.duree_s:.0f} s, pic {c.pic_mo:.0f} Mo"
    )
    del modele
    chemin = ecrire_votes(table, "V", parametres_de())
    dire(f"écrit {chemin} ({chemin.stat().st_size / 2**20:.1f} Mo, {len(table)} lignes)")

    # mesure du vote d'artiste : caché dont l'artiste est parmi les 100 / 300 premiers
    art_c = artiste[np.asarray(e.masques_indices)]
    res = {"calcul_V": {"duree_s": round(c.duree_s), "pic_mo": round(c.pic_mo)},
           "preparation": {"duree_s": round(c_prep.duree_s), "pic_mo": round(c_prep.pic_mo)},
           "artiste_du_cache": {}, "variantes": {}}  # fmt: skip
    for n in (100, 300):
        t = table.filter(pl.col("rang") <= n)
        cles_t = t["playlist_idx"].to_numpy().astype(np.int64) * 10**7 + t["artiste"].to_numpy()
        drap = (art_c >= 0) & np.isin(verite.ligne * 10**7 + np.maximum(art_c, 0), cles_t)
        res["artiste_du_cache"][f"top{n}"] = verite.parts(drap)
    dire(f"artiste du caché parmi les votes : {res['artiste_du_cache']}")

    for v in VARIANTES:
        lignes, morceaux, scores = sorties[v.nom()]
        pl.DataFrame({"playlist_idx": lignes.astype(np.int32), "track_idx": morceaux.astype(
            np.int32), "score": scores.astype(np.float32)}).write_parquet(
            dossier() / f"{v.nom()}.parquet", compression="zstd")  # fmt: skip
        rg = ar.rangs(lignes)
        r300 = verite.parts(verite.trouves(lignes[rg <= 300], morceaux[rg <= 300]))
        r1000 = verite.parts(verite.trouves(lignes, morceaux))
        m = candidats.mesurer(table_de(lignes, morceaux, scores), e, repli)
        ligne = {
            "r@300": r300,
            "r@1000": r1000,
            "score": round(m["score"]["score"], 4),
            "par_scenario": {k: round(s["score"], 4) for k, s in m["par_scenario"].items()},
            "moities": [round(x, 4) for x in m["moities"]],
            "candidats_par_playlist": round(len(lignes) / len(e), 1),
        }
        res["variantes"][v.nom()] = ligne
        dire(f"{v.nom()} : r@300 {r300['global']:.4f}, r@1000 {r1000['global']:.4f}, "
             f"score {ligne['score']:.4f}, moitiés {ligne['moities']}")  # fmt: skip
        journal.journaliser(
            session=SESSION, modele="artiste_vote", parametres=parametres_de(v), decoupe="V",
            score=m["score"], par_scenario=m["par_scenario"], duree_s=c.duree_s / len(VARIANTES),
            memoire_max_mo=c.pic_mo,
            note=f"seule ; r@300 {r300['global']:.4f} r@1000 {r1000['global']:.4f}",
        )  # fmt: skip
    (dossier() / "essais.json").write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print(json.dumps(res, ensure_ascii=False, indent=1))


def sources_union(attendre: bool = True) -> list[str]:
    base = candidats.chemin("x", "V").parent
    while True:
        presentes = sorted(s for s in UNION_ATTENDUE if (base / f"{s}.parquet").exists())
        manque = [s for s in UNION_ATTENDUE if s not in presentes]
        if not manque or not attendre:
            return presentes
        dire(f"sources présentes : {presentes} ; j'attends : {manque}")
        time.sleep(120)


def union(partiel: bool = False):
    sources = sources_union(attendre=not partiel)
    dire(f"union : {sources} ({len(sources)} sources)")
    e = candidats.entree("V")
    verite = Verite(e)
    repli = candidats.vue("V").populaires()
    tables = [candidats.lire(s, "V") for s in sources]
    tete = pl.concat([t.filter(pl.col("rang") <= 300).select("playlist_idx", "track_idx")
                      for t in tables]).unique()  # fmt: skip
    dans_union = verite.trouves(tete["playlist_idx"].to_numpy(), tete["track_idx"].to_numpy())
    with Chrono() as c:
        sans = candidats.mesurer(tables, e, repli)
    r_sans = sans["plafonds"]["global"][300]["rappel"]
    dire(f"union sans artiste_vote : r@300 {r_sans:.4f}, score {sans['score']['score']:.4f}")
    res = {"sources": sources, "union_sans": {
        "r@300": round(r_sans, 4), "score": round(sans["score"]["score"], 4),
        "moities": [round(x, 4) for x in sans["moities"]],
        "r@300_par_scenario": {k: round(v[300]["rappel"], 4)
                               for k, v in sans["plafonds"].items()}}, "variantes": {}}  # fmt: skip
    for v in VARIANTES:
        lignes, morceaux, scores = lire_variante(v.nom())
        t300 = table_de(lignes, morceaux, scores)
        trouve = verite.trouves(t300["playlist_idx"].to_numpy(), t300["track_idx"].to_numpy())
        hors = trouve & ~dans_union
        with Chrono() as c:
            avec = candidats.mesurer(tables + [t300], e, repli)
        r_avec = avec["plafonds"]["global"][300]["rappel"]
        ligne = {
            "caches_hors_union_nombre": int(hors.sum()),
            "caches_hors_union_part_micro": round(float(hors.mean()), 4),
            "caches_hors_union_moyenne_par_playlist": verite.parts(hors),
            "r@300_union_avec": round(r_avec, 4),
            "gain_r@300_union": round(r_avec - r_sans, 4),
            "r@300_union_avec_par_scenario": {
                k: round(x[300]["rappel"], 4) for k, x in avec["plafonds"].items()
            },
            "score_union_avec": round(avec["score"]["score"], 4),
            "moities_union_avec": [round(x, 4) for x in avec["moities"]],
        }
        res["variantes"][v.nom()] = ligne
        dire(f"{v.nom()} : hors union {ligne['caches_hors_union_nombre']} "
             f"({ligne['caches_hors_union_part_micro']:.4f}), union r@300 {r_sans:.4f} -> "
             f"{r_avec:.4f}, score union {avec['score']['score']:.4f}")  # fmt: skip
        journal.journaliser(
            session=SESSION, modele="union+artiste_vote", parametres=parametres_de(v)
            | {"union": sources}, decoupe="V", score=avec["score"],
            par_scenario=avec["par_scenario"], duree_s=c.duree_s, memoire_max_mo=c.pic_mo,
            note=f"union r@300 {r_sans:.4f} -> {r_avec:.4f} ; hors union {int(hors.sum())}",
        )  # fmt: skip
    meilleure = max(VARIANTES, key=lambda v: res["variantes"][v.nom()]["r@300_union_avec"])
    gain = res["variantes"][meilleure.nom()]["gain_r@300_union"]
    res["meilleure"] = meilleure.nom()
    res["decision"] = "toutes_decoupes" if gain >= SEUIL else "V_seulement"
    lignes, morceaux, scores = lire_variante(meilleure.nom())
    chemin = candidats.ecrire("artiste_vote", "V", lignes, morceaux, scores, e.visibles,
                              parametres_de(meilleure))  # fmt: skip
    dire(f"écrit {chemin} ({chemin.stat().st_size / 2**20:.1f} Mo) ; décision {res['decision']}")
    res["partiel"] = partiel
    nom_json = "union_partiel.json" if partiel else "union.json"
    (dossier() / nom_json).write_text(json.dumps(res, ensure_ascii=False, indent=1))
    print(json.dumps(res, ensure_ascii=False, indent=1))


def produire(decoupes: list[str], avec_source: bool):
    variante = None
    if avec_source:
        choix = json.loads((dossier() / "union.json").read_text())["meilleure"]
        variante = next(v for v in VARIANTES if v.nom() == choix)
    groupes = [[d for d in decoupes if d != "test"], [d for d in decoupes if d == "test"]]
    for groupe in groupes:
        if not groupe:
            continue
        with Chrono() as c_prep:
            modele, catalogue, artiste = preparer(groupe[0])
        dire(f"préparation ({groupe[0]}) : {c_prep.duree_s:.0f} s, pic {c_prep.pic_mo:.0f} Mo")
        for decoupe in groupe:
            e = candidats.entree(decoupe)
            with Chrono() as c:
                table, sorties = ar.calculer(modele, e, artiste, catalogue,
                                             [variante] if variante else [], dire=dire)  # fmt: skip
            chemin = ecrire_votes(table, decoupe, parametres_de())
            dire(f"{decoupe} : {c.duree_s:.0f} s, pic {c.pic_mo:.0f} Mo ; écrit {chemin} "
                 f"({chemin.stat().st_size / 2**20:.1f} Mo, {len(table)} lignes)")  # fmt: skip
            if variante:
                chemin = candidats.ecrire("artiste_vote", decoupe, *sorties[variante.nom()],
                                          e.visibles, parametres_de(variante))  # fmt: skip
                dire(f"écrit {chemin} ({chemin.stat().st_size / 2**20:.1f} Mo)")
        del modele


def main(arguments: list[str]):
    etape, reste = arguments[0], [a for a in arguments[1:] if not a.startswith("--")]
    with ressources.reserver("lourd", 4.0, f"artistes {etape}", SESSION, attendre_s=1800,
                             marge_go=1.0):  # fmt: skip
        if etape == "essais":
            essais()
        elif etape == "union":
            union("--partiel" in arguments)
        elif etape == "produire":
            produire(reste, "--source" in arguments)
        else:
            raise SystemExit(f"Étape inconnue : {etape}")


if __name__ == "__main__":
    main(sys.argv[1:])
