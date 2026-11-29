"""Source « cohorte » (Mac de Titouan) : produire les candidats et les mesurer.

Depuis `track2/`, avec `P="uv run python"` (UV_NO_SYNC=1, DEEZER_CACHE défini) :

    $P -X utf8 scripts/mac_titouan_cohorte.py produire V                  # une découpe
    $P -X utf8 scripts/mac_titouan_cohorte.py produire V B V2 test B2a B2b
    $P -X utf8 scripts/mac_titouan_cohorte.py produire V --exclure voisins,cooc --fenetre 3 --min 30
    $P -X utf8 scripts/mac_titouan_cohorte.py mesurer [--sources voisins,cooc,...]   # sur V

Options de `produire` : `--epoque auto|officielle|simple` (auto : colonne officielle
`annee.epoque_*` ou `par_vue/<pli>.epoque` si elle existe, sinon `epoque_simple` calculée sur la
vue) ; `--exclure a,b` (« moins ceux déjà proposés » : morceaux déjà dans ces sources, même
découpe) ; `--fenetre d` ; `--min n` (taille minimale de cohorte) ; `--sans-completer` ;
`--nom cohorte_x` (nom de la source écrite).

Anti-fuite : V, B, V2 lisent `candidats.vue("V")` (vue commune), le test `candidats.vue("test")`,
un pli (B2a, B2b) SA vue `cache.charger_generateurs(decoupe=pli)` ; époque, marché, type et
comptes sont recalculés sur cette vue ; écriture refusée si un candidat a un compte 0.
`mesurer` : rappel à 300 sur V, et part des cachés trouvés par la cohorte et par AUCUNE des
autres sources de `candidats/V/` (« hors union »), global et par scénario.
"""

import json
import os
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats, journal, ressources
from banc.mac_titouan import cohorte as co

SESSION = "mac_titouan"
COMMUNE = ("V", "B", "V2")


def dire(*morceaux) -> None:
    print(time.strftime("%H:%M:%S"), *morceaux, flush=True)


def vue_de(decoupe: str) -> candidats.Vue:
    if decoupe in candidats.DECOUPES:
        return candidats.vue(decoupe)
    g = cache.charger_generateurs(decoupe=decoupe)  # vue du pli : ni ses cachés ni la vue commune
    titres = cache.charger().playlists["title"].to_numpy()
    titres = np.where(np.asarray(g.titre_visible), titres, None)
    return candidats.Vue(np.asarray(g.indptr), np.asarray(g.indices), titres, g.n_morceaux)


def epoque_de(decoupe: str, v: candidats.Vue, mode: str) -> tuple[np.ndarray, str]:
    socle = cache.charger()
    if decoupe in candidats.DECOUPES:
        chemin = cache.dossier_cache() / "annee.parquet"
        colonne = "epoque_test" if decoupe in ("test", "controles") else "epoque_validation"
    else:
        chemin = cache.dossier_cache() / "par_vue" / f"{decoupe}.parquet"
        colonne = "epoque"
    if mode in ("auto", "officielle") and chemin.exists():
        return pl.read_parquet(chemin, columns=[colonne])[
            colonne
        ].to_numpy(), f"{chemin.name}:{colonne}"
    if mode == "officielle":
        raise FileNotFoundError(f"{chemin} absent (époque officielle demandée)")
    m = socle.morceaux
    e = co.epoque_simple(v.indptr, v.indices, v.titres, m["album"].to_numpy(),
                         m["artiste"].to_numpy(), v.n_morceaux)  # fmt: skip
    return e, "epoque_simple"


def chemin_source(source: str, decoupe: str) -> Path:
    return candidats.dossier() / decoupe / f"{source}.parquet"


def exclusions(sources: list[str], decoupe: str) -> dict | None:
    if not sources:
        return None
    tables = [pl.read_parquet(chemin_source(s, decoupe), columns=["playlist_idx", "track_idx"])
              for s in sources]  # fmt: skip
    union = pl.concat(tables).unique()
    sortie: dict = {}
    for (p,), groupe in union.group_by(["playlist_idx"]):
        sortie[int(p)] = set(groupe["track_idx"].to_list())
    return sortie


def ecrire(source, decoupe, p, t, s, e, compte, parametres) -> Path:
    if decoupe in candidats.DECOUPES:
        return candidats.ecrire(source, decoupe, p, t, s, visibles=e.visibles,
                                parametres=parametres, compte_vue=compte)  # fmt: skip
    # Pli : `candidats.chemin` ne connaît pas encore B2a.. ; même format, même contrôle.
    table = candidats.normaliser(p, t, s, e.visibles, candidats.N_MAX)
    candidats.controler_vue(table, compte, f"{source}/{decoupe}")
    sortie = chemin_source(source, decoupe)
    sortie.parent.mkdir(parents=True, exist_ok=True)
    table.write_parquet(sortie.with_suffix(".tmp"), compression="zstd")
    os.replace(sortie.with_suffix(".tmp"), sortie)
    infos = {"source": source, "decoupe": decoupe, "ecrit_le": time.strftime("%Y-%m-%d %H:%M:%S"),
             "lignes": len(table), "playlists_servies": table["playlist_idx"].n_unique(),
             "playlists": len(e), "parametres": parametres}  # fmt: skip
    sortie.with_suffix(".json").write_text(json.dumps(infos, indent=1, ensure_ascii=False),
                                           encoding="utf-8")  # fmt: skip
    return sortie


def options(arguments: list[str]) -> tuple[list[str], dict]:
    vus, opts, i = [], {}, 0
    while i < len(arguments):
        a = arguments[i]
        if a == "--sans-completer":
            opts["sans-completer"] = True
        elif a.startswith("--"):
            opts[a[2:]] = arguments[i + 1]
            i += 1
        else:
            vus.append(a)
        i += 1
    return vus, opts


def reglages_de(opts: dict) -> co.Reglages:
    d = float(opts.get("fenetre", 3.0))
    return co.Reglages(
        demi_fenetre=d,
        min_playlists=int(opts.get("min", 30)),
        niveaux=((True, True, d), (True, True, None), (True, False, None), (False, False, None)),
        completer="sans-completer" not in opts,
    )


def produire(decoupes: list[str], opts: dict) -> None:
    r = reglages_de(opts)
    nom = opts.get("nom", "cohorte")
    exclure = [s for s in opts.get("exclure", "").split(",") if s]
    # Une vue par groupe : V, B, V2 partagent la vue commune ; test et chaque pli ont la leur.
    groupes: dict[str, list[str]] = {}
    for d in decoupes:
        groupes.setdefault("V" if d in COMMUNE else d, []).append(d)
    for cle, membres in groupes.items():
        with ressources.reserver("lourd", memoire_go=4, travail=f"cohorte {cle}", session=SESSION,
                                 attendre_s=600), journal.Chrono() as c:  # fmt: skip
            v = vue_de(cle)
            epoque, origine = epoque_de(cle, v, opts.get("epoque", "auto"))
            dire(f"vue {cle} : {len(v.indptr) - 1} playlists ; époque : {origine}")
            modele = co.construire(v.indptr, v.indices, v.titres, epoque, v.n_morceaux, r, dire)
            compte = v.comptes()
            for d in membres:
                e = candidats.entree(d)
                p, t, s, niveau, cles = co.proposer(modele, e.visibles_indptr,
                                                    e.visibles_indices, e.titres, r,
                                                    exclusions(exclure, d))  # fmt: skip
                parametres = r.en_dict() | {
                    "epoque": origine, "exclure": exclure, "vue": cle, "bilan": modele.bilan,
                    "niveaux_retenus": {str(k): int((niveau == k).sum())
                                        for k in range(-1, len(r.niveaux))},
                    "origine_marche": dict(zip(*np.unique(cles.origine_marche.astype(str),
                                                          return_counts=True), strict=True)),
                    "origine_epoque": dict(zip(*np.unique(cles.origine_epoque.astype(str),
                                                          return_counts=True), strict=True)),
                }  # fmt: skip
                parametres = json.loads(json.dumps(parametres, default=int))
                chemin = ecrire(nom, d, p, t, s, e, compte, parametres)
                dire(f"{d} : écrit {chemin} ({len(p)} lignes avant coupe) ; niveaux "
                     f"{parametres['niveaux_retenus']}")  # fmt: skip
        dire(f"groupe {cle} : {c.duree_s:.0f} s, pic {c.memoire_max_mo:.0f} Mo")


def mesurer(opts: dict) -> None:
    nom = opts.get("nom", "cohorte")
    e = candidats.entree("V")
    table = candidats.lire(nom, "V")
    repli = candidats.vue("V").populaires()
    print(candidats.afficher(candidats.mesurer([table], e, repli=repli), f"{nom} sur V"))
    if "sources" in opts:
        autres = [s for s in opts["sources"].split(",") if s]
    else:
        autres = sorted(f.stem for f in (candidats.dossier() / "V").glob("*.parquet")
                        if f.stem != nom and not f.stem.endswith("_variables"))  # fmt: skip
    caches = pl.DataFrame({
        "playlist_idx": np.repeat(np.arange(len(e), dtype=np.int32), np.diff(e.masques_indptr)),
        "track_idx": np.asarray(e.masques_indices, dtype=np.int32),
    })  # fmt: skip
    union = pl.concat([pl.read_parquet(chemin_source(s, "V"), columns=["playlist_idx",
                                                                       "track_idx"])
                       for s in autres]).unique() if autres else caches.clear()  # fmt: skip
    trouves = caches.join(table.select("playlist_idx", "track_idx"),
                          on=["playlist_idx", "track_idx"], how="semi")  # fmt: skip
    hors = trouves.join(union, on=["playlist_idx", "track_idx"], how="anti")
    sc = pl.DataFrame({"playlist_idx": np.arange(len(e), dtype=np.int32),
                       "scenario": e.scenario.astype(str)})  # fmt: skip
    n = len(caches)
    print(f"sources de l'union ({len(autres)}) : {', '.join(autres)}")
    print(
        f"cachés : {n} ; rappel@300 cohorte {len(trouves) / n:.4f} ; "
        f"hors union {len(hors) / n:.4f} ({len(hors)} cachés)"
    )
    par = (caches.join(sc, on="playlist_idx").group_by("scenario").len().rename({"len": "n"})
           .join(hors.join(sc, on="playlist_idx").group_by("scenario").len()
                 .rename({"len": "hors"}), on="scenario", how="left")
           .fill_null(0).with_columns((pl.col("hors") / pl.col("n")).round(4).alias("part"))
           .sort("scenario"))  # fmt: skip
    print(par)


def main(arguments: list[str]) -> None:
    if not arguments or arguments[0] not in ("produire", "mesurer"):
        print(__doc__)
        return
    vus, opts = options(arguments[1:])
    if arguments[0] == "produire":
        produire(vus or ["V", "B", "V2", "test", "B2a", "B2b"], opts)
    else:
        mesurer(opts)


if __name__ == "__main__":
    main(sys.argv[1:])
