"""Second passage pour les playlists pauvres en morceaux : « titre seul » et « titre + 1 ».

Image : le titre donne une première liste. On fait comme si ses meilleurs morceaux étaient
déjà dans la playlist (graines FAIBLES, de poids décroissant), et on demande aux playlists
voisines (`banc.modeles.voisins_playlists`) ou aux morceaux souvent réunis
(`banc.modeles.cooccurrence`) ce qui va avec. Le morceau réellement visible garde un poids 1.

    uv run python -X utf8 -m banc.titres.passe2 essais          # réglages sur V, journalisés
    uv run python -X utf8 -m banc.titres.passe2 V B V2 test     # écrit titre_passe2.parquet

Les modèles de la session candidats sont utilisés en lecture seule : ce module refait leur
vote avec ses propres poids de requête, sans rien modifier chez eux.
"""

import sys
import time
from dataclasses import asdict, dataclass

import numpy as np
import polars as pl
from scipy import sparse

from banc import candidats, comparer, journal, ressources
from banc.modeles import creux, mots_titre
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.cooccurrence import Reglages as ReglagesCooc
from banc.modeles.voisins_playlists import Reglages as ReglagesVoisins
from banc.modeles.voisins_playlists import Voisinage

SESSION = "titres"
SOURCE = "titre_passe2"
SCENARIOS = ("titre_seul", "titre_1")


@dataclass(frozen=True)
class Reglages:
    n_graines: int = 25  # nombre de propositions du titre données comme graines
    poids: float = 0.3  # poids de la meilleure graine (un morceau réellement visible pèse 1)
    forme: str = "score"  # « score » : (score / meilleur score)^gamma ; « rang » : rang^-gamma
    gamma: float = 1.0
    moteur: str = "voisins"  # « voisins » (playlists jumelles) ou « cooc » (morceaux réunis)
    k: int = 500  # playlists voisines qui votent (moteur « voisins »)
    poids_titre: float = 0.3  # mots du titre dans le voisinage (comme la source `voisins`)
    part_titre: float = 0.0  # part du score de la source titre d'origine dans le score final

    def en_dict(self) -> dict:
        return asdict(self)


def requetes(e, lignes: np.ndarray, titre: pl.DataFrame, r: Reglages):
    """Requêtes du second passage pour les playlists `lignes` de la découpe.

    Rend `(indptr, indices, poids)` : pour chaque playlist, ses morceaux visibles (poids 1)
    puis les `n_graines` premières propositions de la source titre (poids décroissant).
    """
    tete = titre.filter(pl.col("rang") <= r.n_graines)
    position = np.full(len(e), -1, dtype=np.int64)
    position[lignes] = np.arange(len(lignes))
    garde = position[tete["playlist_idx"].to_numpy()] >= 0
    p = position[tete["playlist_idx"].to_numpy()[garde]]
    t = tete["track_idx"].to_numpy()[garde]
    s = tete["score"].to_numpy()[garde].astype(np.float64)
    rang = tete["rang"].to_numpy()[garde].astype(np.float64)
    ordre = np.lexsort((rang, p))
    p, t, s, rang = p[ordre], t[ordre], s[ordre], rang[ordre]
    if r.forme == "score":
        meilleur = np.zeros(len(lignes))
        np.maximum.at(meilleur, p, s)
        poids_graines = (s / np.maximum(meilleur[p], 1e-12)) ** r.gamma
    else:
        poids_graines = rang**-r.gamma
    poids_graines = r.poids * poids_graines
    nb_visibles = np.diff(e.visibles_indptr)[lignes]
    nb_graines = np.bincount(p, minlength=len(lignes))
    indptr = np.concatenate([[0], np.cumsum(nb_visibles + nb_graines)]).astype(np.int64)
    indices = np.empty(indptr[-1], dtype=np.int32)
    poids = np.empty(indptr[-1], dtype=np.float32)
    debut_graines = indptr[:-1] + nb_visibles
    for i, ligne in enumerate(lignes):
        vus = e.visibles_indices[e.visibles_indptr[ligne] : e.visibles_indptr[ligne + 1]]
        indices[indptr[i] : debut_graines[i]] = vus
        poids[indptr[i] : debut_graines[i]] = 1.0
    bornes = np.searchsorted(p, np.arange(len(lignes) + 1))
    for i in range(len(lignes)):
        a, b = bornes[i], bornes[i + 1]
        indices[debut_graines[i] : indptr[i + 1]] = t[a:b]
        poids[debut_graines[i] : indptr[i + 1]] = poids_graines[a:b]
    return indptr, indices, poids


def _visibles(e, lignes):
    """CSR des morceaux réellement visibles des playlists choisies (à ne jamais proposer)."""
    tailles = np.diff(e.visibles_indptr)[lignes]
    indptr = np.concatenate([[0], np.cumsum(tailles)]).astype(np.int64)
    morceaux = [e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]] for i in lignes]
    indices = np.concatenate(morceaux + [np.empty(0, np.int32)]).astype(np.int32)
    return indptr, indices


def voter_voisins(modele: Voisinage, q_indptr, q_indices, q_poids, soi, visibles, titres,
                  rv: ReglagesVoisins, n_candidats: int = 300):  # fmt: skip
    """Le vote de `Voisinage.candidats`, avec un poids libre par morceau de la requête."""
    requete, inverse, cible = modele._poids(rv)
    n = len(q_indptr) - 1
    if rv.poids_titre > 0 and modele.vocab and titres is not None:
        mots_indptr, mots_indices = mots_titre.encoder(titres, modele.vocab)
        large_indptr, large = mots_titre.coller(
            q_indptr, q_indices, mots_indptr, mots_indices, modele.n_morceaux
        )
        valeurs = requete[large]
        est_mot = large >= modele.n_morceaux
        valeurs[~est_mot] *= q_poids
        valeurs[est_mot] *= rv.poids_titre
        q = creux.matrice(large_indptr, large, modele.n_colonnes, valeurs)
    else:
        q = creux.matrice(q_indptr, q_indices, modele.n_colonnes, requete[q_indices] * q_poids)
    lot = max(50, min(300, 400_000 // max(rv.k, 1)))
    marge = int(np.diff(visibles[0]).max()) if n else 0
    sorties = []
    for debut in range(0, n, lot):
        fin = min(n, debut + lot)
        sim = (q[debut:fin] @ modele.xt).tocsr()
        sim.data *= inverse[sim.indices]
        sim = creux.garder_top(sim, rv.k + 1)
        sim.data[sim.indices == soi[debut:fin][creux.lignes_de(sim)]] = 0
        sim = creux.garder_top(creux.sans_zeros(sim), rv.k)
        maxi = creux.max_par_ligne(sim)
        sim.data = (sim.data / maxi[creux.lignes_de(sim)]) ** np.float32(rv.puissance)
        votes = (sim @ modele.x).tocsr()
        if modele.n_colonnes > modele.n_morceaux:
            votes.data[votes.indices >= modele.n_morceaux] = 0
        if cible is not None:
            votes.data *= cible[votes.indices]
        votes = creux.garder_top(creux.sans_zeros(votes), n_candidats + marge)
        votes = creux.retirer_cases(votes, visibles[0], visibles[1], debut)
        votes = creux.garder_top(votes, n_candidats)
        p, t, s = creux.triplets_tries(votes)
        sorties.append((p + debut, t, s))
    return _coller(sorties)


def voter_cooc(modele: Cooccurrence, q_indptr, q_indices, q_poids, visibles,
               rc: ReglagesCooc, n_candidats: int = 300, lot: int = 500):  # fmt: skip
    """Le vote de `Cooccurrence.candidats`, avec un poids libre par morceau de la requête."""
    n = len(q_indptr) - 1
    utiles = np.unique(q_indices)
    noyau = modele.noyau(utiles, rc)
    poids = modele.pop[q_indices] ** -rc.a * q_poids
    q = sparse.csr_matrix(
        (poids.astype(np.float32), np.searchsorted(utiles, q_indices), q_indptr),
        shape=(n, len(utiles)),
    )
    marge = int(np.diff(visibles[0]).max()) if n else 0
    sorties = []
    for debut in range(0, n, lot):
        votes = (q[debut : debut + lot] @ noyau).tocsr()
        votes = creux.garder_top(votes, n_candidats + marge)
        votes = creux.retirer_cases(votes, visibles[0], visibles[1], debut)
        votes = creux.garder_top(votes, n_candidats)
        p, t, s = creux.triplets_tries(votes)
        sorties.append((p + debut, t, s))
    return _coller(sorties)


def _coller(sorties):
    if not sorties:
        vide = np.zeros(0, dtype=np.int32)
        return vide, vide, np.zeros(0, dtype=np.float32)
    return (
        np.concatenate([x[0] for x in sorties]).astype(np.int32),
        np.concatenate([x[1] for x in sorties]).astype(np.int32),
        np.concatenate([x[2] for x in sorties]).astype(np.float32),
    )


def calculer(e, lignes, titre: pl.DataFrame, modele, r: Reglages) -> pl.DataFrame:
    """Candidats du second passage (format commun, `playlist_idx` de la découpe)."""
    lignes = np.asarray(lignes, dtype=np.int64)
    q_indptr, q_indices, q_poids = requetes(e, lignes, titre, r)
    visibles = _visibles(e, lignes)
    if r.moteur == "voisins":
        rv = ReglagesVoisins(k=r.k, poids_titre=r.poids_titre)
        p, t, s = voter_voisins(modele, q_indptr, q_indices, q_poids, e.lignes[lignes], visibles,
                                list(e.titres[lignes]), rv)  # fmt: skip
    else:
        p, t, s = voter_cooc(modele, q_indptr, q_indices, q_poids, visibles,
                             ReglagesCooc(gamma=0.5, a=0.5, b=0.2))  # fmt: skip
    table = pl.DataFrame({"playlist_idx": lignes[p].astype(np.int32), "track_idx": t, "score": s})
    table = table.with_columns(
        (pl.col("score") / pl.col("score").max().over("playlist_idx")).alias("score")
    )
    if r.part_titre > 0:
        origine = titre.filter(pl.col("playlist_idx").is_in(lignes)).select(
            "playlist_idx", "track_idx",
            (pl.col("score") / pl.col("score").max().over("playlist_idx") * r.part_titre)
            .alias("t"),
        )  # fmt: skip
        table = table.join(origine, on=["playlist_idx", "track_idx"], how="full", coalesce=True)
        table = table.select(
            "playlist_idx", "track_idx",
            (pl.col("score").fill_null(0.0) + pl.col("t").fill_null(0.0)).alias("score"),
        )  # fmt: skip
    return candidats.normaliser(
        table["playlist_idx"].to_numpy(), table["track_idx"].to_numpy(),
        table["score"].to_numpy(), e.visibles,
    )  # fmt: skip


def construire_moteur(vue, moteur: str):
    if moteur == "voisins":
        return Voisinage(vue.indptr, vue.indices, vue.n_morceaux, vue.titres)
    return Cooccurrence(vue.indptr, vue.indices, vue.n_morceaux)


# --------------------------------------------------------------------------------------
# Mesure et réglages sur V
# --------------------------------------------------------------------------------------


def mesurer(table: pl.DataFrame, e, repli, titre: pl.DataFrame, scenarios=SCENARIOS) -> dict:
    """Par scénario : score (et moitiés), rappel sur 300, et morceaux cachés trouvés dans les 50
    et les 300 premiers que la source titre ne trouvait pas (moyenne par playlist)."""
    pred = candidats.predictions(table, len(e), repli, e.visibles)
    notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
    pair = np.arange(len(e)) % 2 == 0
    base = np.int64(max(int(e.masques_indices.max()), int(table["track_idx"].max())) + 2)
    nb = np.diff(e.masques_indptr)
    cles_masques = np.repeat(np.arange(len(e), dtype=np.int64), nb) * base + e.masques_indices

    def trouves(t: pl.DataFrame, k: int) -> np.ndarray:
        tete = t.filter(pl.col("rang") <= k)
        playlists = tete["playlist_idx"].to_numpy().astype(np.int64)
        cles = playlists * base + tete["track_idx"].to_numpy()
        return cles[np.isin(cles, cles_masques)]

    sortie = {}
    for s in scenarios:
        c = e.scenario == s
        moities = [comparer.Notes(notes.ndcg[c & m], notes.recall[c & m]).score()["score"]
                   for m in (pair, ~pair)]  # fmt: skip
        detail = {"score": comparer.Notes(notes.ndcg[c], notes.recall[c]).score()["score"],
                  "moities": moities}  # fmt: skip
        for k in (50, 300):
            ici, avant = trouves(table, k), trouves(titre, k)
            compte = np.bincount((ici // base).astype(np.int64), minlength=len(e))
            detail[f"rappel{k}"] = float((compte[c] / nb[c]).mean())
            nouveaux = np.setdiff1d(ici, avant)
            detail[f"nouveaux{k}"] = float(c[(nouveaux // base).astype(np.int64)].sum() / c.sum())
        sortie[s] = detail
    return sortie


def ligne(nom: str, mesure: dict) -> str:
    return nom.ljust(26) + " | ".join(
        f"{s[6:]:>5} {m['score']:.4f} ({m['moities'][0]:.4f}/{m['moities'][1]:.4f}) "
        f"r300 {m['rappel300']:.3f} nouv50 {m['nouveaux50']:.2f} nouv300 {m['nouveaux300']:.1f}"
        for s, m in mesure.items()
    )


ESSAIS = {
    # nom: (attendu écrit avant, réglages)
    "base": ("titre_seul +0,003 à +0,010 sur 0,1004 ; titre_1 entre 0,13 et 0,16", Reglages()),
    "n10": ("moins de graines : un peu moins bien (−0,002)", Reglages(n_graines=10)),
    "n50": ("plus de graines : égal ou +0,001", Reglages(n_graines=50)),
    "gamma2": ("graines plus concentrées sur la tête : ±0,002", Reglages(gamma=2.0)),
    "gamma0.5": ("graines plus plates : ±0,002", Reglages(gamma=0.5)),
    "rang": ("poids selon le rang : proche de « score »", Reglages(forme="rang", gamma=0.5)),
    "sans_mots": ("sans les mots du titre dans le voisinage : −0,003", Reglages(poids_titre=0.0)),
    "poids1": (
        "graines aussi fortes qu'un morceau visible : titre_1 baisse",
        Reglages(poids=1.0),
    ),  # fmt: skip
    "poids0.1": (
        "graines très faibles : titre_1 monte vers voisins (0,148)",
        Reglages(poids=0.1),
    ),  # fmt: skip
    "part0.5": (
        "score titre gardé pour moitié : le meilleur des deux, +0,002",
        Reglages(part_titre=0.5),
    ),  # fmt: skip
    "part1": ("score titre à égalité : +0,002", Reglages(part_titre=1.0)),
    "cooc": (
        "morceaux souvent réunis à la place du voisinage : un peu moins bien",
        Reglages(moteur="cooc"),
    ),  # fmt: skip
    "p01_part03": (
        "graines très faibles + un peu du score titre : titre_1 0,152 à 0,156",
        Reglages(poids=0.1, part_titre=0.3),
    ),  # fmt: skip
}


def essais(noms: list[str]) -> None:
    debut = time.perf_counter()
    with ressources.reserver("lourd", memoire_go=2.5, travail="second passage du titre (V)",
                             session=SESSION, attendre_s=1800, marge_go=0.3):  # fmt: skip
        e = candidats.entree("V")
        vue = candidats.vue("V")
        repli = vue.populaires()
        titre = candidats.lire("titre", "V")
        lignes = np.flatnonzero(np.isin(e.scenario, SCENARIOS))
        moteurs: dict = {}
        print(ligne("titre (référence)", mesurer(titre, e, repli, titre)), flush=True)
        for nom in noms or list(ESSAIS):
            attendu, r = ESSAIS[nom]
            if r.moteur not in moteurs:
                moteurs.clear()  # un seul moteur en mémoire à la fois
                moteurs[r.moteur] = construire_moteur(vue, r.moteur)
                print(f"moteur {r.moteur} prêt, {time.perf_counter() - debut:.0f} s", flush=True)
            t1 = time.perf_counter()
            table = calculer(e, lignes, titre, moteurs[r.moteur], r)
            m = mesurer(table, e, repli, titre)
            journal.journaliser(
                session=SESSION, modele=f"{SOURCE}_{nom}", parametres=r.en_dict(), decoupe="V",
                score={"score": m["titre_seul"]["score"]},
                par_scenario={s: {"score": d["score"]} for s, d in m.items()},
                duree_s=time.perf_counter() - t1, memoire_max_mo=journal.memoire_max_mo(),
                note=f"attendu : {attendu} | score = titre_seul ; rappel300 "
                     f"{m['titre_seul']['rappel300']:.3f} / {m['titre_1']['rappel300']:.3f}",
            )  # fmt: skip
            print(ligne(nom, m), f"| {time.perf_counter() - t1:.0f} s", flush=True)
    print(f"{time.perf_counter() - debut:.0f} s, pic {journal.memoire_max_mo():.0f} Mo")


# Réglages retenus sur V, par scénario (voir reports/track2/etat/titres.md). Le second passage
# n'est mesuré, donc écrit, que pour « titre seul » et « titre + 1 ».
# Décision de la session principale (16:12) : la source nourrit le reclasseur, on garde donc le
# réglage qui met le plus de morceaux cachés NOUVEAUX dans les 300 premiers, pas le meilleur
# score seul : titre seul = graines pleines (2,7 nouveaux par playlist, score 0,0994) ;
# titre + 1 = graines très faibles (7,7 nouveaux, score 0,1508).
RETENUS = {
    "titre_seul": Reglages(poids=1.0),
    "titre_1": Reglages(poids=0.1),
}


def produire(decoupes: list[str], retenus: dict | None = None) -> None:
    """Écrit `titre_passe2.parquet` pour les playlists « titre seul » et « titre + 1 »."""
    retenus = RETENUS if retenus is None else retenus
    for decoupe in decoupes:
        debut = time.perf_counter()
        with ressources.reserver("lourd", memoire_go=2.1, travail=f"second passage ({decoupe})",
                                 session=SESSION, attendre_s=1800, marge_go=0.3):  # fmt: skip
            e = candidats.entree(decoupe)
            vue = candidats.vue(decoupe)
            titre = candidats.lire("titre", decoupe)
            moteur = construire_moteur(vue, "voisins")
            tables = []
            for scenario, r in retenus.items():
                lignes = np.flatnonzero(e.scenario == scenario)
                if len(lignes):
                    tables.append(calculer(e, lignes, titre, moteur, r))
            table = pl.concat(tables)
            candidats.ecrire(
                SOURCE, decoupe, table["playlist_idx"].to_numpy(), table["track_idx"].to_numpy(),
                table["score"].to_numpy(), e.visibles,
                parametres={s: r.en_dict() for s, r in retenus.items()},
                compte_vue=vue.comptes(),
            )  # fmt: skip
            print(f"{decoupe} : {len(table)} candidats, {table['playlist_idx'].n_unique()} "
                  f"playlists, {time.perf_counter() - debut:.0f} s, "
                  f"pic {journal.memoire_max_mo():.0f} Mo", flush=True)  # fmt: skip
            if e.masques_indptr is not None:
                relu = candidats.lire(SOURCE, decoupe)
                print(ligne(SOURCE, mesurer(relu, e, vue.populaires(), titre)), flush=True)
            del moteur


if __name__ == "__main__":
    if sys.argv[1:2] == ["essais"]:
        essais(sys.argv[2:])
    else:
        produire(sys.argv[1:])
