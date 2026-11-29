"""Deux essais sur « titre seul » et « titre + 1 » (découpe V), contre `titre` et `titre_passe2`.

1. Titres mal orthographiés (« bab bunny », « spongbob »). Un titre rare ou orphelin (famille
   de moins de `SEUIL_RARE` playlists dans la vue) est rattaché par correspondance approchée
   (rapidfuzz) aux étiquettes fréquentes de la vue et aux noms d'artistes et d'albums du
   catalogue. Étiquette trouvée : on prend les candidats de cette étiquette. Artiste (ou album)
   trouvé à plus de `SEUIL_FLOU` : son catalogue (morceaux vus au moins une fois dans la vue),
   du plus au moins présent, passe devant ou se mêle par rangs réciproques.
2. Titre conditionné par le nombre d'albums. Dans la famille du titre, chaque playlist pèse
   exp(-beta |log K_train - log K_estime|) : K_train = `nb_distinct_albums` de la playlist de
   la vue, K_estime = `albums_estimes` de la playlist à compléter (lu dans le rang du fichier,
   `titres/types.py`). Une playlist à 2 albums n'est plus complétée par les compilations.

    OPENBLAS_NUM_THREADS=2 OMP_NUM_THREADS=2 uv run --no-sync python -X utf8 \
        -m banc.titres.fautes_albums                    # l'essai (T-etiquettes § 19)
    ... -m banc.titres.fautes_albums ecrire V V2 B test  # la source `titre_fautes`

Retenu : la piste 1 seule, en « titre seul » (source `titre_fautes`) ; la piste 2 est arrêtée.

Le modèle est « léger » : les comptages ne sont faits que pour les familles et les voisines
dont les playlists mesurées ont besoin (moins de 1,5 Go). Avec beta = 0 et sans
rattachement, il refait exactement la source `titre` sur ces playlists (contrôle imprimé).
"""

import sys
import time
from dataclasses import dataclass, field

import numpy as np
import polars as pl
from scipy import sparse

from banc import cache, candidats, comparer, journal, ressources
from banc.titres import entites, familles, mesurer, normaliser, source
from banc.titres import marche as ma
from banc.titres import types as types_playlist

SESSION = "titres"
SCENARIOS = ("titre_seul", "titre_1")
SEUIL_RARE = 5  # famille de moins de 5 playlists non vides : titre rare ou orphelin
SEUIL_FREQUENT = 20  # étiquettes cibles du rattachement : famille d'au moins 20 playlists
SEUIL_FLOU = 85
K = source.K_CANDIDATS


def _rangees(indptr, indices, lignes):
    """Morceaux des lignes demandées d'une matrice CSR, mis bout à bout, et leurs longueurs."""
    debuts = np.asarray(indptr[lignes], dtype=np.int64)
    longueurs = np.asarray(indptr[lignes + 1], dtype=np.int64) - debuts
    total = int(longueurs.sum())
    if total == 0:
        return np.empty(0, dtype=np.int32), longueurs
    decalage = np.repeat(debuts - np.concatenate([[0], np.cumsum(longueurs)[:-1]]), longueurs)
    return indices[decalage + np.arange(total)], longueurs


@dataclass
class ModeleConditionne(source.ModeleTitre):
    """La source titre, où chaque playlist de la famille pèse selon son nombre d'albums.

    `contexte` (passé par `candidats(..., contextes=...)`) : nombre d'albums estimé de la
    playlist à compléter ; None = source d'origine.
    """

    vue_indptr: np.ndarray = field(default=None, repr=False)
    vue_indices: np.ndarray = field(default=None, repr=False)
    log_albums: np.ndarray = field(default=None, repr=False)  # log K_train par ligne de la vue
    marche_vue: np.ndarray = field(default=None, repr=False)  # marché sûr par ligne, -1 sinon
    ordre: np.ndarray = field(default=None, repr=False)  # lignes non vides triées par famille
    bornes: np.ndarray = field(default=None, repr=False)
    beta: float = 1.0

    def _somme(self, lignes, poids):
        colonnes, longueurs = _rangees(self.vue_indptr, self.vue_indices, lignes)
        morceaux, inverse = np.unique(colonnes, return_inverse=True)
        comptes = np.bincount(inverse, weights=np.repeat(poids, longueurs),
                              minlength=len(morceaux))  # fmt: skip
        return morceaux.astype(np.int32), comptes.astype(np.float32)

    def _comptes_famille(self, f, n, marche, contexte=None):
        if contexte is None or self.beta == 0:
            return super()._comptes_famille(f, n, marche, contexte)
        lignes = self.ordre[self.bornes[f] : self.bornes[f + 1]]
        poids = np.exp(-self.beta * np.abs(self.log_albums[lignes] - np.log(contexte)))
        morceaux, comptes = self._somme(lignes, poids)
        n_poids = float(poids.sum())
        if marche >= 0 and self.nb_marche is not None:
            n_marche = int(self.nb_marche[f, marche])
            if self.seuil_marche <= n_marche < n:
                dans = self.marche_vue[lignes] == marche
                morceaux_m, comptes_m = self._somme(lignes[dans], poids[dans])
                comptes = comptes * (self.kappa_marche / n_poids)
                comptes[np.searchsorted(morceaux, morceaux_m)] += comptes_m
                n_poids = float(poids[dans].sum()) + self.kappa_marche
        return morceaux, comptes, n_poids


# --------------------------------------------------------------------------------------
# Préparation : grille sans comptages, marché de la vue, modèle léger
# --------------------------------------------------------------------------------------


def grille_nue(vue, fusions):
    """Grille des étiquettes (familles, tailles) sans la matrice des comptages."""
    codes, noms = familles.coder_titres(vue.titres)
    non_vides = (np.diff(vue.indptr) > 0) & (codes >= 0)
    nb = np.bincount(codes[non_vides], minlength=len(noms)).astype(np.int32)
    index = {nom: i for i, nom in enumerate(noms)}
    vide = sparse.csr_matrix((len(noms), vue.n_morceaux), dtype=np.float32)
    g = familles.Grille(noms, index, codes, nb, vide, np.arange(len(noms), dtype=np.int32))
    return familles.appliquer_fusions(g, source.traduire_fusions(g, fusions))


def marches_vue(decoupe, vue, grille):
    """(parts de marché des morceaux, marché sûr de chaque playlist de la vue), en cache."""
    chemin = familles.dossier_titres() / f"marche_vue_{decoupe}.npz"
    if chemin.exists():
        f = np.load(chemin)
        return f["parts_morceaux"], f["marche_vue"]
    parts_morceaux, parts_playlists = ma.propager(vue, ma.marche_des_graines(grille), 2)
    sur = parts_playlists.max(axis=1) >= 0.5
    marche_vue = np.where(sur, parts_playlists.argmax(axis=1), -1).astype(np.int8)
    del parts_playlists
    parts_morceaux = parts_morceaux.astype(np.float16)
    np.savez(chemin, parts_morceaux=parts_morceaux, marche_vue=marche_vue)
    return parts_morceaux, marche_vue


def modele_leger(vue, g0, fusions, requetes, parts_morceaux, marche_vue, k_train, **reglages):
    """`ModeleConditionne` dont les comptages ne couvrent que les familles des `requetes`
    (étiquettes canoniques) et leurs voisines ; les tailles de famille restent complètes."""
    noms, codes = g0.noms, g0.codes
    index_voisines = source.IndexVoisines.construire(noms)
    canons = sorted({c for c in requetes if c})
    trouvees = index_voisines.chercher(canons, 30, 0.35)
    utiles = np.zeros(len(noms), dtype=bool)
    familles_utiles = np.unique([g0.famille[g0.index[c]] for c in canons if c in g0.index])
    utiles[np.isin(g0.famille, familles_utiles)] = True
    for etiquettes, _ in trouvees:
        utiles[etiquettes] = True
    codes_legers = np.where((codes >= 0) & utiles[np.maximum(codes, 0)], codes, -1)
    comptes = familles.compter(vue, codes_legers.astype(np.int32), len(noms))
    g = familles.Grille(noms, g0.index, codes, g0.nb, comptes, np.arange(len(noms), dtype=np.int32))
    g = familles.appliquer_fusions(g, source.traduire_fusions(g, fusions))
    non_vides = np.diff(vue.indptr) > 0
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux).astype(np.float32)
    # Lignes non vides et titrées de la vue, triées par famille (pour les pondérations).
    famille_ligne = np.where((codes >= 0) & non_vides, g.famille[np.maximum(codes, 0)], -1)
    ordre = np.flatnonzero(famille_ligne >= 0)
    ordre = ordre[np.argsort(famille_ligne[ordre], kind="stable")]
    bornes = np.searchsorted(famille_ligne[ordre], np.arange(len(noms) + 1))
    modele = ModeleConditionne(
        g, frequence, int(non_vides.sum()), index_voisines, **reglages,
        vue_indptr=vue.indptr, vue_indices=vue.indices,
        log_albums=np.log(np.maximum(np.nan_to_num(k_train, nan=1.0), 1)).astype(np.float32),
        marche_vue=marche_vue, ordre=ordre.astype(np.int32), bornes=bornes,
    )  # fmt: skip
    # Marché, comme `source.ajouter_marche`, comptages réduits aux familles utiles.
    k = len(ma.MARCHES)
    sur = (marche_vue >= 0) & (famille_ligne >= 0)
    codes_marche = np.where(sur, famille_ligne.astype(np.int64) * k + marche_vue, -1)
    modele.nb_marche = (
        np.bincount(codes_marche[sur], minlength=len(noms) * k).reshape(len(noms), k)
    ).astype(np.int32)
    codes_marche = np.where(sur & np.isin(famille_ligne, familles_utiles), codes_marche, -1)
    modele.comptes_marche = familles.compter(vue, codes_marche.astype(np.int32), len(noms) * k)
    modele.parts_morceaux = parts_morceaux
    return modele


# --------------------------------------------------------------------------------------
# Rattachement approché des titres rares
# --------------------------------------------------------------------------------------


def noms_du_catalogue(socle, vue):
    """({nom canonique: artiste}, {nom canonique: album}) des artistes et albums assez vus."""
    album_de = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["album"])["album"]
    artistes, _ = entites.dictionnaire_artistes(socle, vue)
    albums = types_playlist._dictionnaire_albums(socle, vue, album_de.to_numpy())
    return artistes, albums


def taille_famille(grille, canon: str) -> int:
    """Nombre de playlists non vides de la famille de l'étiquette (0 si inconnue)."""
    e = grille.index.get(canon, -1)
    return 0 if e < 0 else int(grille.nb_familles[grille.famille[e]])


def rattacher(canons, g0, artistes, albums, seuil: float = SEUIL_FLOU, scorer=None):
    """Pour chaque titre rare : {"etiquette", "artiste", "album"} trouvés (absent = rien)."""
    from rapidfuzz import fuzz, process

    scorer = scorer or fuzz.ratio
    frequentes = [
        nom for e, nom in enumerate(g0.noms) if g0.nb_familles[g0.famille[e]] >= SEUIL_FREQUENT
    ]
    noms_artistes, noms_albums = list(artistes), list(albums)
    sortie = {}
    for canon in canons:
        trouve = {}
        for cle, liste in (("etiquette", frequentes), ("artiste", noms_artistes),
                           ("album", noms_albums)):  # fmt: skip
            r = process.extractOne(canon, liste, scorer=scorer, score_cutoff=seuil,
                                   processor=None)  # fmt: skip
            if r is not None:  # (une étiquette rare n'est jamais parmi les fréquentes)
                trouve[cle] = (r[0], float(r[1]))
        sortie[canon] = trouve
    return sortie


def catalogue(entite_de: np.ndarray, frequence: np.ndarray, entite: int, k: int = K):
    """Morceaux de l'entité vus au moins une fois, du plus au moins présent."""
    morceaux = np.flatnonzero((entite_de == entite) & (frequence >= 1))
    return morceaux[np.argsort(-frequence[morceaux], kind="stable")][:k].astype(np.int32)


def melanger(liste_titre, liste_entite, vus, mode: str, k: int = K):
    """Liste finale : `tete` = l'entité devant puis le titre ; `rangs` = rangs réciproques."""
    liste_entite = liste_entite[~np.isin(liste_entite, vus)]
    liste_titre = liste_titre[liste_titre >= 0]
    if mode == "tete":
        tout = np.concatenate([liste_entite, liste_titre[~np.isin(liste_titre, liste_entite)]])
        return tout[:k]
    score: dict[int, float] = {}
    for liste in (liste_titre, liste_entite):
        for r, t in enumerate(liste.tolist()):
            score[t] = score.get(t, 0.0) + 1.0 / (60 + r + 1)
    return np.array(sorted(score, key=lambda t: -score[t])[:k], dtype=np.int32)


# --------------------------------------------------------------------------------------
# Mesure
# --------------------------------------------------------------------------------------


def table_variante(base: pl.DataFrame, choisies, listes, e) -> pl.DataFrame:
    """La table `base` dont les playlists `choisies` prennent les `listes` (rang = ordre)."""
    p, t, s = [], [], []
    for i, liste in zip(choisies, listes, strict=True):
        liste = liste[liste >= 0]
        p.append(np.full(len(liste), i, dtype=np.int32))
        t.append(liste.astype(np.int32))
        s.append((len(liste) - np.arange(len(liste))).astype(np.float32))
    neuve = candidats.normaliser(np.concatenate(p), np.concatenate(t), np.concatenate(s),
                                 e.visibles)  # fmt: skip
    reste = base.filter(~pl.col("playlist_idx").is_in(np.asarray(choisies, dtype=np.int32)))
    return pl.concat([reste, neuve]).sort(["playlist_idx", "rang"])


def noter(table, e, repli) -> dict:
    m = candidats.mesurer(table, e, repli=repli)
    sortie = {"notes": m["notes"]}
    for s in SCENARIOS:
        ps = m["par_scenario"][s]
        sortie[s] = (ps["score"], ps["recall"], m["plafonds"][s][300]["rappel"])
    return sortie


def ecart(a: dict, b: dict, e, scenario: str) -> str:
    c = e.scenario == scenario
    pair = np.arange(len(e)) % 2 == 0
    r = comparer.comparer(comparer.Notes(a["notes"].ndcg[c], a["notes"].recall[c]),
                          comparer.Notes(b["notes"].ndcg[c], b["notes"].recall[c]))  # fmt: skip
    moities = []
    for m in (pair, ~pair):
        x = [comparer.Notes(n["notes"].ndcg[c & m], n["notes"].recall[c & m]).score()["score"]
             for n in (a, b)]  # fmt: skip
        moities.append(x[1] - x[0])
    d, bas, haut = r["ecart"]["score"]
    return f"{d:+.4f} [{bas:+.4f} ; {haut:+.4f}] moitiés {moities[0]:+.4f}/{moities[1]:+.4f}"


def ligne(nom, notes, reference=None, e=None) -> str:
    texte = f"{nom:<30}" + "".join(
        f" | {s[6:]:>5} {notes[s][0]:.4f} r50 {notes[s][1]:.4f} r300 {notes[s][2]:.4f}"
        for s in SCENARIOS
    )
    if reference is not None:
        texte += "\n" + " " * 30 + "".join(
            f" | écart {s[6:]} {ecart(reference, notes, e, s)}" for s in SCENARIOS
        )
    return texte


def main() -> None:
    debut = time.perf_counter()
    with ressources.reserver("lourd", memoire_go=1.5, travail="titres : fautes et albums (V)",
                             session=SESSION, attendre_s=3600, marge_go=0.2):  # fmt: skip
        socle = cache.charger()
        e = candidats.entree("V")
        vue = candidats.vue("V")
        repli = vue.populaires()
        choisies = np.flatnonzero(np.isin(e.scenario, SCENARIOS))
        titres = [e.titres[i] for i in choisies]
        canons = [normaliser.canonique(t) if t else "" for t in titres]
        fusions = mesurer.fusions_retenues("V")
        g0 = grille_nue(vue, fusions)
        parts_morceaux, marche_vue = marches_vue("V", vue, g0)
        print(f"grille et marché prêts, {time.perf_counter() - debut:.0f} s, "
              f"pic {journal.memoire_max_mo():.0f} Mo", flush=True)  # fmt: skip

        # Titres rares et rattachement approché.
        rares = sorted({c for c in canons if c and taille_famille(g0, c) < SEUIL_RARE})
        artistes, albums = noms_du_catalogue(socle, vue)
        trouves = rattacher(rares, g0, artistes, albums)
        nb = {k: sum(k in v for v in trouves.values()) for k in ("etiquette", "artiste", "album")}
        n_rares = sum(c in trouves for c in canons)
        print(f"{len(choisies)} playlists mesurées, {n_rares} à titre rare ({len(rares)} titres "
              f"distincts) ; rattachés : {nb}", flush=True)  # fmt: skip
        for c in rares[:: max(1, len(rares) // 8)][:8]:
            print(f"  « {c} » -> {trouves[c]}")

        # Modèle léger.
        k_train = socle.playlists["nb_distinct_albums"].to_numpy()
        requetes = canons + [v["etiquette"][0] for v in trouves.values() if "etiquette" in v]
        modele = modele_leger(vue, g0, fusions, requetes, parts_morceaux, marche_vue, k_train,
                              **mesurer.REGLAGES)  # fmt: skip
        print(f"modèle léger prêt, {time.perf_counter() - debut:.0f} s, "
              f"pic {journal.memoire_max_mo():.0f} Mo", flush=True)  # fmt: skip
        vis_ptr, vis_ind = e.visibles_indptr, e.visibles_indices
        sous_ptr = np.concatenate([[0], np.cumsum(vis_ptr[choisies + 1] - vis_ptr[choisies])])
        sous_ind = np.concatenate([vis_ind[vis_ptr[i] : vis_ptr[i + 1]] for i in choisies])

        def produire(noms_titres, contextes=None):
            m, _, _ = modele.candidats(noms_titres, sous_ptr, sous_ind, contextes=contextes)
            return list(m)

        base = candidats.lire("titre", "V")
        notes = {"titre": noter(base, e, repli),
                 "titre_passe2": noter(candidats.lire("titre_passe2", "V"), e, repli)}  # fmt: skip
        listes_base = produire(titres)
        notes["base légère (contrôle)"] = noter(table_variante(base, choisies, listes_base, e),
                                               e, repli)  # fmt: skip

        # 1. Fautes.
        album_de = pl.read_parquet(socle.dossier / "morceaux.parquet",
                                   columns=["artiste", "album"])  # fmt: skip
        artiste_de, album_de = album_de["artiste"].to_numpy(), album_de["album"].to_numpy()
        corriges = [
            trouves[c]["etiquette"][0] if c in trouves and "etiquette" in trouves[c] else t
            for c, t in zip(canons, titres, strict=True)
        ]
        listes_etiquette = produire(corriges)
        notes["1a étiquette corrigée"] = noter(
            table_variante(base, choisies, listes_etiquette, e), e, repli)  # fmt: skip
        for entite, entite_de, dico in (("artiste", artiste_de, artistes),
                                         ("album", album_de, albums)):  # fmt: skip
            for mode in ("tete", "rangs"):
                for depart_nom, depart in (("titre", listes_base),
                                           ("étiquette corrigée", listes_etiquette)):  # fmt: skip
                    listes = []
                    for j, c in enumerate(canons):
                        liste = depart[j]
                        if c in trouves and entite in trouves[c]:
                            ident = dico[trouves[c][entite][0]]
                            vus = sous_ind[sous_ptr[j] : sous_ptr[j + 1]]
                            liste = melanger(liste, catalogue(entite_de, modele.frequence, ident),
                                             vus, mode)  # fmt: skip
                        listes.append(liste)
                    nom = f"1 {entite} {mode} + {depart_nom}"
                    notes[nom] = noter(table_variante(base, choisies, listes, e), e, repli)
                    print(ligne(nom, notes[nom], notes["titre"], e), flush=True)

        # 2. Nombre d'albums.
        estimes = pl.read_parquet(types_playlist.chemin("V"), columns=["albums_estimes"])
        estimes = estimes["albums_estimes"].to_numpy()[choisies].astype(np.float64)
        for beta in (0.5, 1.0, 2.0):
            modele.beta = beta
            listes = produire(titres, contextes=estimes)
            nom = f"2 albums beta={beta}"
            notes[nom] = noter(table_variante(base, choisies, listes, e), e, repli)
            print(ligne(nom, notes[nom], notes["titre"], e), flush=True)

        print("\n=== Bilan sur V (score | rappel à 50 | rappel à 300 ; écart à `titre`, IC 95 %)")
        for nom, n in notes.items():
            print(ligne(nom, n, None if nom == "titre" else notes["titre"], e))
        print(f"durée {time.perf_counter() - debut:.0f} s, pic {journal.memoire_max_mo():.0f} Mo")


def produire_fautes(decoupes) -> None:
    """Écrit la source `titre_fautes` : « titre seul » uniquement, playlists dont le titre rare
    est rattaché à un artiste (plus de `SEUIL_FLOU`). Liste = catalogue de l'artiste devant,
    puis la liste de `titre` (variante « artiste tete + titre », +0,0017 sur V). Les autres
    playlists sont absentes du fichier (leur liste serait celle de `titre`)."""
    for d in decoupes:
        debut = time.perf_counter()
        with ressources.reserver("lourd", memoire_go=1.5, travail=f"titre_fautes ({d})",
                                 session=SESSION, attendre_s=3600, marge_go=0.5):  # fmt: skip
            socle = cache.charger()
            e = candidats.entree(d)
            vue = candidats.vue(d)
            compte = vue.comptes()
            g0 = grille_nue(vue, mesurer.fusions_retenues(d))
            choisies = np.flatnonzero(e.scenario == "titre_seul")
            canons = {int(i): normaliser.canonique(e.titres[i]) if e.titres[i] else ""
                      for i in choisies}  # fmt: skip

            rares = sorted({c for c in canons.values()
                            if c and taille_famille(g0, c) < SEUIL_RARE})  # fmt: skip
            artistes, _ = entites.dictionnaire_artistes(socle, vue)
            trouves = rattacher(rares, g0, artistes, {})
            artiste_de = pl.read_parquet(socle.dossier / "morceaux.parquet",
                                         columns=["artiste"])["artiste"].to_numpy()  # fmt: skip
            base = candidats.lire("titre", d)
            servies = [i for i, c in canons.items() if "artiste" in trouves.get(c, {})]
            lignes = dict(base.filter(pl.col("playlist_idx").is_in(servies))
                          .group_by("playlist_idx").agg(pl.col("track_idx").sort_by("rang"))
                          .iter_rows())  # fmt: skip
            p, t, s = [], [], []
            for i in servies:
                ident = artistes[trouves[canons[i]]["artiste"][0]]
                vus = e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]
                titre = np.asarray(lignes.get(i, []), dtype=np.int32)
                liste = melanger(titre, catalogue(artiste_de, compte, ident), vus, "tete")
                p.append(np.full(len(liste), i, dtype=np.int32))
                t.append(liste)
                s.append((len(liste) - np.arange(len(liste))).astype(np.float32))
            parametres = {"modele": "titre_fautes", "scenario": "titre_seul",
                          "seuil_rare": SEUIL_RARE, "seuil_flou": SEUIL_FLOU}  # fmt: skip
            chemin = candidats.ecrire("titre_fautes", d, np.concatenate(p), np.concatenate(t),
                                      np.concatenate(s), e.visibles, parametres=parametres,
                                      compte_vue=compte)  # fmt: skip
            table = candidats.lire("titre_fautes", d)
            print(f"{d} : {len(choisies)} playlists « titre seul », {len(rares)} titres rares, "
                  f"{len(servies)} servies ; {len(table)} lignes, hors vue "
                  f"{candidats.hors_vue(table, compte)} ; {time.perf_counter() - debut:.0f} s, "
                  f"pic {journal.memoire_max_mo():.0f} Mo -> {chemin}", flush=True)  # fmt: skip
            if d != "test":
                reste = base.filter(~pl.col("playlist_idx").is_in(servies))
                avec = pl.concat([reste, table]).sort(["playlist_idx", "rang"])
                repli = vue.populaires()
                a, b = noter(base, e, repli), noter(avec, e, repli)
                c = e.scenario == "titre_seul"
                r = comparer.comparer(comparer.Notes(a["notes"].ndcg[c], a["notes"].recall[c]),
                                      comparer.Notes(b["notes"].ndcg[c], b["notes"].recall[c]))
                x, bas, haut = r["ecart"]["score"]
                print(f"  {d} titre seul : titre {a['titre_seul'][0]:.4f} -> à la place de titre "
                      f"{b['titre_seul'][0]:.4f} ({x:+.4f} [{bas:+.4f} ; {haut:+.4f}])", flush=True)
            del vue, base, g0


if __name__ == "__main__":
    if sys.argv[1:2] == ["ecrire"]:
        produire_fautes(sys.argv[2:] or ["V", "V2", "B", "test"])
    else:
        main()
