"""Fabrique un jeu de validation « visible / masqué » qui imite les six scénarios du test."""

from dataclasses import dataclass
from typing import NamedTuple

import numpy as np

from banc.donnees import Playlist


class Scenario(NamedTuple):
    nom: str
    poids: int  # nombre de playlists dans le test (7 000 au total)
    avec_titre: bool
    nb_visibles: int
    hasard: bool = False  # morceaux visibles tirés au hasard (ordre conservé) au lieu des premiers


SCENARIOS = (
    Scenario("titre_seul", 702, True, 0),
    Scenario("titre_1", 682, True, 1),
    Scenario("5_morceaux", 710, False, 5),
    Scenario("10_morceaux", 722, False, 10),
    Scenario("titre_10", 3500, True, 10),
    Scenario("titre_25_hasard", 684, True, 25, hasard=True),
)

# Règle de longueur : 25 visibles au maximum + 10 masqués au minimum, soit 35 titres distincts.
# Toute playlist retenue peut donc tomber dans n'importe quel scénario avec au moins 10 masqués.
LONGUEUR_MIN = 35


@dataclass
class Validation:
    visibles: list[Playlist]
    masques: dict[str, list[str]]
    scenarios: dict[str, str]  # playlist_id -> nom du scénario
    entrainement: list[Playlist]  # les playlists de validation en sont retirées


def repartir(total: int) -> list[int]:
    """Répartit `total` playlists entre les scénarios au prorata du test (plus fort reste)."""
    poids_total = sum(s.poids for s in SCENARIOS)
    exact = [total * s.poids / poids_total for s in SCENARIOS]
    nombres = [int(e) for e in exact]
    restes = sorted(range(len(exact)), key=lambda i: exact[i] - nombres[i], reverse=True)
    for i in restes[: total - sum(nombres)]:
        nombres[i] += 1
    return nombres


def _decouper(playlist: Playlist, scenario: Scenario, rng: np.random.Generator):
    morceaux = playlist.morceaux
    if scenario.hasard:
        choisis = np.sort(rng.choice(len(morceaux), scenario.nb_visibles, replace=False))
        visibles = [morceaux[i] for i in choisis]
    else:
        visibles = morceaux[: scenario.nb_visibles]
    fournis = set(visibles)
    masques = [m for m in morceaux if m not in fournis]
    titre = playlist.titre if scenario.avec_titre else None
    return Playlist(playlist.playlist_id, titre, visibles), masques


def creer_validation(
    playlists: list[Playlist],
    n_validation: int,
    graine: int = 42,
    longueur_min: int = LONGUEUR_MIN,
) -> Validation:
    rng = np.random.default_rng(graine)
    # Doublons retirés (ordre conservé) : un titre n'est jamais à la fois visible et masqué.
    uniques = [Playlist(p.playlist_id, p.titre, list(dict.fromkeys(p.morceaux))) for p in playlists]
    eligibles = [i for i, p in enumerate(uniques) if len(p.morceaux) >= longueur_min]
    if len(eligibles) < n_validation:
        raise ValueError(
            f"{len(eligibles)} playlists d'au moins {longueur_min} titres, "
            f"{n_validation} demandées pour la validation."
        )
    choisis = rng.permutation(eligibles)[:n_validation]
    noms = [s for s, n in zip(SCENARIOS, repartir(n_validation), strict=True) for _ in range(n)]
    noms = [noms[i] for i in rng.permutation(len(noms))]

    visibles, masques, scenarios = [], {}, {}
    for i, scenario in zip(choisis, noms, strict=True):
        visible, masque = _decouper(uniques[i], scenario, rng)
        visibles.append(visible)
        masques[visible.playlist_id] = masque
        scenarios[visible.playlist_id] = scenario.nom
    entrainement = [p for p in playlists if p.playlist_id not in masques]
    return Validation(visibles, masques, scenarios, entrainement)


# --------------------------------------------------------------------------------------
# Découpe figée sur les vraies données (entiers du socle `banc.cache`)
# --------------------------------------------------------------------------------------

GRAINE_DECOUPE = 20261128
TAILLES_DECOUPE = {"B": 60_000, "V": 14_000, "V2": 7_000}


@dataclass(frozen=True)
class Regle:
    """Quelles playlists peuvent jouer quel scénario.

    `bornes[scénario] = (min, max)` sur la longueur de la playlist (morceaux distincts) ;
    `titre_requis` : un scénario avec titre ne prend que des playlists qui en ont un ;
    `hasard_trie` : les 25 morceaux « au hasard » sont livrés dans l'ordre de la playlist.
    """

    nom: str
    bornes: dict[str, tuple[int, int]]
    titre_requis: bool = True
    hasard_trie: bool = True


def regle_uniforme(nom: str, minimum: int, maximum: int = 10**9) -> Regle:
    return Regle(nom, {s.nom: (minimum, maximum) for s in SCENARIOS})


def masquer(morceaux: np.ndarray, scenario: Scenario, rng: np.random.Generator, trie=True):
    """Coupe une playlist (entiers distincts, dans l'ordre) en (visibles, masqués)."""
    if scenario.hasard:
        choisis = rng.choice(len(morceaux), scenario.nb_visibles, replace=False)
        visibles = morceaux[np.sort(choisis) if trie else choisis]
        garde = np.ones(len(morceaux), dtype=bool)
        garde[choisis] = False
        return visibles, morceaux[garde]
    return morceaux[: scenario.nb_visibles], morceaux[scenario.nb_visibles :]


def tirer_decoupe(
    longueurs: np.ndarray,
    a_un_titre: np.ndarray,
    regle: Regle,
    tailles: dict[str, int] | None = None,
    graine: int = GRAINE_DECOUPE,
    poids: np.ndarray | dict | None = None,
) -> dict[str, tuple[np.ndarray, np.ndarray]]:
    """Choisit les playlists de chaque jeu et leur scénario, sans jamais en réutiliser une.

    Renvoie `{jeu: (lignes, numéros de scénario)}`, mélangés. `poids` (facultatif) : tirage
    non uniforme, pour imiter un test qui ne serait pas un tirage uniforme du train ; un
    tableau (un poids par playlist) ou un dictionnaire `{scénario: tableau}`.
    Les scénarios aux playlists éligibles les plus rares sont servis en premier.
    """
    tailles = tailles or TAILLES_DECOUPE
    rng = np.random.default_rng(graine)
    libre = np.ones(len(longueurs), dtype=bool)
    eligibles = []
    for scenario in SCENARIOS:
        minimum, maximum = regle.bornes[scenario.nom]
        minimum = max(minimum, scenario.nb_visibles + 1)  # au moins un morceau masqué
        ok = (longueurs >= minimum) & (longueurs <= maximum)
        if scenario.avec_titre and regle.titre_requis:
            ok &= a_un_titre
        eligibles.append(ok)
    ordre_scenarios = np.argsort([int(e.sum()) for e in eligibles], kind="stable")
    choix = {jeu: ([], []) for jeu in tailles}
    for numero in ordre_scenarios:
        for jeu, taille in tailles.items():
            besoin = repartir(taille)[numero]
            candidats = np.flatnonzero(eligibles[numero] & libre)
            if len(candidats) < besoin:
                raise ValueError(
                    f"{len(candidats)} playlists éligibles pour le scénario "
                    f"{SCENARIOS[numero].nom}, {besoin} demandées pour {jeu}."
                )
            p = None
            if poids is not None:
                du_scenario = poids[SCENARIOS[numero].nom] if isinstance(poids, dict) else poids
                p = du_scenario[candidats] / du_scenario[candidats].sum()
            pris = rng.choice(candidats, besoin, replace=False, p=p)
            libre[pris] = False
            choix[jeu][0].append(pris)
            choix[jeu][1].append(np.full(besoin, numero, dtype=np.int8))
    resultat = {}
    for jeu, (lignes, numeros) in choix.items():
        lignes, numeros = np.concatenate(lignes), np.concatenate(numeros)
        melange = rng.permutation(len(lignes))
        resultat[jeu] = (lignes[melange], numeros[melange])
    return resultat


def _ecrire_csr(dossier, nom: str, listes: list[np.ndarray]) -> None:
    tailles = np.array([len(x) for x in listes], dtype=np.int64)
    np.save(
        dossier / f"{nom}_indptr.npy", np.concatenate([[0], np.cumsum(tailles)]).astype(np.int32)
    )
    np.save(dossier / f"{nom}_indices.npy", np.concatenate(listes).astype(np.int32))


def figer_decoupe(
    data=None,
    regle: Regle | None = None,
    tailles: dict[str, int] | None = None,
    graine: int = GRAINE_DECOUPE,
    poids: np.ndarray | dict | None = None,
    version: int | None = None,
) -> dict:
    """Écrit la découpe A / B / V / V2 dans `data/_cache/decoupe/` (voir `banc.cache`).

    A = tout le reste (générateurs) ; B, V, V2 = playlists masquées selon les six scénarios,
    aux proportions du test. Les générateurs lisent `generateurs_*` : A entier + les parties
    visibles de B, V et V2. Renvoie un résumé (aussi écrit dans `decoupe.json`).
    """
    import json

    import polars as pl

    from banc import cache

    regle = regle or REGLE_RETENUE
    socle = cache.charger(data)
    dossier = cache.dossier_decoupe(data, version)
    dossier.mkdir(parents=True, exist_ok=True)
    indptr, indices = np.asarray(socle.train_indptr), np.asarray(socle.train_indices)
    longueurs = np.diff(indptr)
    titres = socle.playlists["title"].to_numpy()
    ids = socle.playlists["playlist_id"].to_numpy()
    a_un_titre = np.array([t is not None and t.strip() != "" for t in titres])
    tirage = tirer_decoupe(longueurs, a_un_titre, regle, tailles, graine, poids)

    rng = np.random.default_rng(graine + 1)
    role = np.zeros(len(longueurs), dtype=np.int8)
    titre_visible = np.ones(len(longueurs), dtype=bool)
    nb_vus = longueurs.copy()  # ce que les générateurs voient de chaque playlist
    hasard = {}  # ligne -> morceaux visibles du scénario « 25 au hasard » (pas un préfixe)
    resume = {"regle": regle.nom, "bornes": regle.bornes, "graine": graine, "jeux": {}}
    nb_albums = socle.playlists["nb_distinct_albums"].to_numpy()
    for jeu, (lignes, numeros) in tirage.items():
        # Comme le fichier de test : lignes triées par nombre d'albums distincts de la playlist
        # entière (clé cachée du test, voir R-radiographie.md), les ex æquo au hasard.
        ordre = np.lexsort((rng.random(len(lignes)), nb_albums[lignes]))
        lignes, numeros = lignes[ordre], numeros[ordre]
        visibles, masques = [], []
        for ligne, numero in zip(lignes, numeros, strict=True):
            morceaux = indices[indptr[ligne] : indptr[ligne + 1]]
            vus, caches = masquer(morceaux, SCENARIOS[numero], rng, regle.hasard_trie)
            visibles.append(vus)
            masques.append(caches)
            nb_vus[ligne] = len(vus)
            if SCENARIOS[numero].hasard:
                hasard[int(ligne)] = vus
        role[lignes] = cache.ROLES[jeu]
        avec_titre = np.array([SCENARIOS[n].avec_titre for n in numeros])
        titre_visible[lignes] = avec_titre
        _ecrire_csr(dossier, f"{jeu}_visibles", visibles)
        _ecrire_csr(dossier, f"{jeu}_masques", masques)
        nb_masques = np.array([len(x) for x in masques])
        pl.DataFrame(
            {
                "ligne": lignes.astype(np.int32),
                "playlist_id": ids[lignes],
                "scenario": [SCENARIOS[n].nom for n in numeros],
                "titre": np.where(avec_titre, titres[lignes], None).tolist(),
                "nb_visibles": [len(x) for x in visibles],
                "nb_masques": nb_masques,
                "rang_relatif": (np.arange(len(lignes)) + 0.5) / len(lignes),
            },
            schema_overrides={"titre": pl.String},
        ).write_parquet(dossier / f"{jeu}.parquet")
        noms = np.array([SCENARIOS[n].nom for n in numeros])
        resume["jeux"][jeu] = {
            "playlists": len(lignes),
            "masques_mediane": float(np.median(nb_masques)),
            "masques_moyenne": round(float(nb_masques.mean()), 1),
            "masques_par_scenario": {
                sc.nom: {
                    "mediane": float(np.median(nb_masques[noms == sc.nom])),
                    "moyenne": round(float(nb_masques[noms == sc.nom].mean()), 1),
                    "plus_de_50": round(float((nb_masques[noms == sc.nom] > 50).mean()), 3),
                }
                for sc in SCENARIOS
                if (noms == sc.nom).any()
            },
        }

    # Entrée des générateurs : même nombre de lignes que l'entraînement, masqués retirés.
    garde = np.ones(len(indices), dtype=bool)
    for lignes, _ in tirage.values():
        for ligne in lignes:
            garde[indptr[ligne] + nb_vus[ligne] : indptr[ligne + 1]] = False
    vus = indices[garde]
    del garde
    pointeurs = np.concatenate([[0], np.cumsum(nb_vus)])
    for ligne, morceaux in hasard.items():
        vus[pointeurs[ligne] : pointeurs[ligne + 1]] = morceaux
    np.save(dossier / "generateurs_indices.npy", vus)
    np.save(dossier / "generateurs_indptr.npy", pointeurs.astype(indptr.dtype))
    np.save(dossier / "role.npy", role)
    np.save(dossier / "titre_visible.npy", titre_visible)
    resume["jeux"]["A"] = {"playlists": int((role == 0).sum())}
    resume["occurrences_generateurs"] = int(len(vus))
    (dossier / "decoupe.json").write_text(
        json.dumps(resume, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    return resume


# --------------------------------------------------------------------------------------
# Plis supplémentaires pour entraîner le reclasseur (B2a, B2b...), reproductibles partout
# --------------------------------------------------------------------------------------
# Chaque pli = 60 000 playlists de A masquées comme le test, avec SA PROPRE VUE : tout
# l'entraînement moins les seuls morceaux cachés de ce pli (6,3 % des occurrences en moins).
# Une seule vue pour 240 000 playlists en ôterait 25 % : les variables (fréquences, scores
# bruts) ne ressembleraient plus à celles de V ni du test. Le tirage ne dépend que des
# identifiants Deezer et d'un sel (hachage BLAKE2b), jamais de l'ordre des lignes ni de la
# version de numpy : un Mac qui a le même socle obtient exactement les mêmes plis.

SEL_PLIS = "B2-v1"
TAILLE_PLI = 60_000
LETTRES = "abcdefghij"


def empreintes_texte(textes, sel: str) -> np.ndarray:
    """Empreinte 64 bits de chaque texte (BLAKE2b salé) : un ordre « au hasard » reproductible."""
    import hashlib

    sel_octets = sel.encode("utf-8")
    sortie = np.empty(len(textes), dtype=np.uint64)
    for i, texte in enumerate(textes):
        condense = hashlib.blake2b(texte.encode("utf-8"), digest_size=8, key=sel_octets)
        sortie[i] = int.from_bytes(condense.digest(), "little")
    return sortie


def noms_des_plis(prefixe: str, n_plis: int) -> list[str]:
    return [f"{prefixe}{LETTRES[k]}" for k in range(n_plis)]


def tirer_plis(playlist_id, longueurs, a_un_titre, libres, regle, n_plis, taille, sel=SEL_PLIS):
    """Choisit les playlists de chaque pli et leur scénario, parmi les playlists `libres`.

    Pour chaque scénario (les plus rares d'abord) puis chaque pli, on prend les playlists
    éligibles encore libres qui ont les plus petites empreintes de CE scénario. Renvoie
    `[(lignes, numéros de scénario), ...]`, un couple par pli, lignes non triées.
    """
    identifiants = list(playlist_id)
    cle = empreintes_texte(identifiants, sel)
    # Une empreinte PAR SCÉNARIO : si tous partageaient la même, le premier scénario servi
    # (« 25 au hasard », réservé aux playlists longues) viderait les petites empreintes de leurs
    # playlists longues, et les premiers plis recevraient des playlists plus courtes.
    ordres = [
        np.argsort(empreintes_texte(identifiants, f"{sel}|{scenario.nom}"), kind="stable")
        for scenario in SCENARIOS
    ]
    libre = np.asarray(libres, dtype=bool).copy()
    eligibles = []
    for scenario in SCENARIOS:
        minimum, maximum = regle.bornes[scenario.nom]
        minimum = max(minimum, scenario.nb_visibles + 1)
        ok = (longueurs >= minimum) & (longueurs <= maximum)
        if scenario.avec_titre and regle.titre_requis:
            ok &= a_un_titre
        eligibles.append(ok)
    ordre_scenarios = np.argsort([int((e & libre).sum()) for e in eligibles], kind="stable")
    plis = [([], []) for _ in range(n_plis)]
    for numero in ordre_scenarios:
        besoin = repartir(taille)[numero]
        for k in range(n_plis):
            ordre = ordres[numero]
            rangee = ordre[(eligibles[numero] & libre)[ordre]][:besoin]
            if len(rangee) < besoin:
                raise ValueError(
                    f"{len(rangee)} playlists libres éligibles pour {SCENARIOS[numero].nom}, "
                    f"{besoin} demandées pour le pli {k}."
                )
            libre[rangee] = False
            plis[k][0].append(rangee)
            plis[k][1].append(np.full(besoin, numero, dtype=np.int8))
    return [(np.concatenate(lignes), np.concatenate(numeros)) for lignes, numeros in plis], cle


def masquer_par_empreinte(morceaux: np.ndarray, scenario: Scenario, playlist_id: str, sel: str):
    """Comme `masquer`, mais les 25 positions « au hasard » sont celles des plus petites
    empreintes de « identifiant:position » : reproductible sans générateur aléatoire."""
    if scenario.hasard:
        positions = [f"{playlist_id}:{j}" for j in range(len(morceaux))]
        choisis = np.sort(
            np.argsort(empreintes_texte(positions, sel), kind="stable")[: scenario.nb_visibles]
        )
        garde = np.ones(len(morceaux), dtype=bool)
        garde[choisis] = False
        return morceaux[choisis], morceaux[garde]
    return morceaux[: scenario.nb_visibles], morceaux[scenario.nb_visibles :]


def _empreinte_fichiers(dossier, noms: list[str]) -> str:
    """sha256 court du contenu des plis (tableaux, pas l'encodage Parquet) : même résultat
    sur toute machine qui a le même socle."""
    import hashlib

    import polars as pl

    h = hashlib.sha256()
    for nom in noms:
        table = pl.read_parquet(dossier / f"{nom}.parquet")
        h.update(nom.encode())
        h.update("\n".join(table["playlist_id"].to_list()).encode())
        h.update("\n".join(table["scenario"].to_list()).encode())
        for partie in ("visibles", "masques"):
            for tableau in ("indptr", "indices"):
                h.update(np.load(dossier / f"{nom}_{partie}_{tableau}.npy").astype("<i8").tobytes())
    return h.hexdigest()[:16]


def figer_plis(
    prefixe: str = "B2",
    n_plis: int = 4,
    taille: int = TAILLE_PLI,
    data=None,
    regle: Regle | None = None,
    sel: str = SEL_PLIS,
    version: int | None = None,
) -> dict:
    """Écrit les plis `B2a`, `B2b`... dans le dossier de la découpe en vigueur, à côté de B, V,
    V2, sans rien y changer. Les playlists sont prises dans A (rôle 0 de la vue actuelle).

    Chaque pli a le format de B (`cache.charger_decoupe("B2a")`) ; sa vue se construit à la
    demande (`cache.charger_generateurs(decoupe="B2a")`). Renvoie un résumé, aussi écrit dans
    `<prefixe>.json`, avec l'empreinte des plis.
    """
    import json

    import polars as pl

    from banc import cache

    regle = regle or REGLE_RETENUE
    socle = cache.charger(data)
    dossier = cache.dossier_decoupe(data, version)
    indptr, indices = np.asarray(socle.train_indptr), np.asarray(socle.train_indices)
    longueurs = np.diff(indptr)
    titres = socle.playlists["title"].to_numpy()
    ids = socle.playlists["playlist_id"].to_numpy()
    a_un_titre = np.array([t is not None and t.strip() != "" for t in titres])
    libres = np.asarray(cache.charger_generateurs(data, version).role) == cache.ROLES["A"]
    tirage, cle = tirer_plis(ids, longueurs, a_un_titre, libres, regle, n_plis, taille, sel)
    nb_albums = socle.playlists["nb_distinct_albums"].to_numpy()
    noms = noms_des_plis(prefixe, n_plis)
    resume = {"prefixe": prefixe, "plis": noms, "regle": regle.nom, "sel": sel, "jeux": {}}
    for nom, (lignes, numeros) in zip(noms, tirage, strict=True):
        ordre = np.lexsort((cle[lignes], nb_albums[lignes]))  # comme le test : par albums
        lignes, numeros = lignes[ordre], numeros[ordre]
        visibles, masques = [], []
        for ligne, numero in zip(lignes, numeros, strict=True):
            morceaux = indices[indptr[ligne] : indptr[ligne + 1]]
            vus, caches = masquer_par_empreinte(morceaux, SCENARIOS[numero], ids[ligne], sel)
            visibles.append(vus)
            masques.append(caches)
        _ecrire_csr(dossier, f"{nom}_visibles", visibles)
        _ecrire_csr(dossier, f"{nom}_masques", masques)
        avec_titre = np.array([SCENARIOS[n].avec_titre for n in numeros])
        nb_masques = np.array([len(x) for x in masques])
        pl.DataFrame(
            {
                "ligne": lignes.astype(np.int32),
                "playlist_id": ids[lignes],
                "scenario": [SCENARIOS[n].nom for n in numeros],
                "titre": np.where(avec_titre, titres[lignes], None).tolist(),
                "nb_visibles": [len(x) for x in visibles],
                "nb_masques": nb_masques,
                "rang_relatif": (np.arange(len(lignes)) + 0.5) / len(lignes),
            },
            schema_overrides={"titre": pl.String},
        ).write_parquet(dossier / f"{nom}.parquet")
        resume["jeux"][nom] = {
            "playlists": len(lignes),
            "masques": int(nb_masques.sum()),
            "part_des_occurrences_cachees": round(float(nb_masques.sum() / len(indices)), 4),
            "masques_mediane": float(np.median(nb_masques)),
        }
    resume["empreinte"] = _empreinte_fichiers(dossier, noms)
    (dossier / f"{prefixe}.json").write_text(
        json.dumps(resume, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    return resume


# Règle appliquée à la découpe figée : au moins 20 morceaux pour les cinq scénarios à 10 graines
# au plus (même vivier pour les cinq), au moins 35 pour « 25 au hasard ». C'est la règle qui
# reproduit le mieux le fichier de test une fois le train trié par nombre d'albums distincts
# (scripts/regle.py). Justification chiffrée : reports/track2/R-radiographie.md.
REGLE_RETENUE = Regle(
    "commun-20-hasard-35",
    {s.nom: ((35 if s.hasard else 20), 10**9) for s in SCENARIOS},
)


if __name__ == "__main__":
    import argparse
    import json

    from banc import cache

    parseur = argparse.ArgumentParser(
        prog="python -m banc.masquage",
        description="Sans option : écrit la découpe B / V / V2 et sa vue. Avec --decoupe B2 : "
        "écrit seulement les plis B2a, B2b... (B, V, V2 et la vue actuelle ne changent pas).",
    )
    parseur.add_argument("--decoupe", help="préfixe des plis à écrire, par exemple B2")
    parseur.add_argument("--plis", type=int, default=4, help="nombre de plis (4 par défaut)")
    parseur.add_argument("--taille", type=int, default=TAILLE_PLI, help="playlists par pli")
    parseur.add_argument("--sel", default=SEL_PLIS, help="sel du hachage (même sel = mêmes plis)")
    options = parseur.parse_args()
    if options.decoupe:
        bilan = figer_plis(options.decoupe, options.plis, options.taille, sel=options.sel)
    else:
        bilan = figer_decoupe()
    print(json.dumps(bilan, indent=1, ensure_ascii=False))
    for nom, taille in cache.tailles():
        if nom.startswith("decoupe/"):
            print(f"{taille:10.1f} Mo  {nom}")
