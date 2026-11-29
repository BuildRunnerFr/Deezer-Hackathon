"""Expérience : un reclasseur par grande catégorie de playlists vaut-il mieux qu'un seul ?

Quatre montages, tous appris sur les 15 000 playlists de B de la table propre de l'arbitre
(`B/c8_pas4`) et notés sur V (`V/c8_pair` + `V/c8_impair`), jamais sur V2 :

(a) référence : le modèle `arbitre-c8` déjà appris (71 variables, 300 arbres) ;
(b) un seul modèle, 300 arbres, avec en plus le type de playlist, le marché et les variables
    brutes de `banc.titres.types` ;
(c) un modèle de 300 arbres PAR GROUPE (mêmes variables que b), groupes = cinq catégories de
    types, puis variante par marché ;
(d) le modèle (b), poursuivi par 75 arbres de plus appris sur les seules playlists du groupe.

Garde-fou contre le sur-apprentissage : nombres d'arbres fixés d'avance (300, 300, 300, 300 + 75),
réglages de l'arbitre inchangés (`reclasseur.PARAMETRES`), rien n'est réglé sur V.

    uv run python -X utf8 -m banc.titres.separes

Le code de l'arbitre (`banc.arbitre`) est importé en lecture seule ; ses tables ne sont pas
modifiées : les variables de type sont ajoutées en mémoire, lot par lot.
"""

import json
import sys
import time
from collections import OrderedDict
from pathlib import Path

import lightgbm as lgb
import numpy as np
import polars as pl

from banc import cache, candidats, comparer, journal, ressources
from banc.arbitre import reclasseur, suivi, table
from banc.titres import types

SESSION = "titres"
TABLE_B, TABLES_V = "c8_pas4", ("c8_pair", "c8_impair")
N_ARBRES, N_POURSUITE = 300, 75
GROUPES = {
    "rangees": ("un_artiste", "albums_recopies", "univers_bo", "liste_machine", "copie_editoriale"),
    "genre": ("genre_scene", "religieux", "decennie", "calendrier"),
    "ambiance": ("humeur", "usage", "soiree_evenement"),
    "personnel": ("fourre_tout", "periode_de_vie", "autre"),
    "sans_titre": ("sans_titre",),
}
MARCHES = {"fr": ("fr",), "br": ("br",), "es": ("es",), "en": ("en",), "reste": ("de", "inconnu")}
FORMES = ("serree", "eparpillee", "sans_signal", "moyenne", "petite", "inconnue")
CODES_MARCHE = ("fr", "en", "br", "es", "de", "inconnu")
EN_PLUS = (
    "x_type", "x_type_titre", "x_marche", "x_forme", "x_nb_artistes_visibles",
    "x_nb_albums_visibles", "x_part_artiste_principal", "x_suite_album", "x_annee_titre",
    "x_decennie_titre", "x_artiste_visible_nomme", "x_albums_estimes", "x_nb_famille",
    "x_candidat_artiste_du_titre",
)  # fmt: skip
CATEGORIQUES = ("x_type", "x_type_titre", "x_marche", "x_forme")


class Contexte:
    """Variables de type d'une découpe, prêtes à être collées aux lignes d'un lot."""

    def __init__(self, decoupe: str, artiste_de: np.ndarray):
        t = pl.read_parquet(types.chemin(decoupe))
        code_type = {nom: i for i, nom in enumerate(types.TYPES + ("artiste",))}
        self.type_playlist = t["type_playlist"].to_numpy()
        self.marche = t["marche"].to_numpy()
        self.artiste_titre = t["titre_nomme_artiste"].to_numpy()
        self.artiste_de = artiste_de
        self.par_playlist = np.column_stack([
            [code_type[x] for x in t["type_playlist"].to_list()],
            [code_type[x] for x in t["type_titre"].to_list()],
            [CODES_MARCHE.index(x) for x in t["marche"].to_list()],
            [FORMES.index(x) for x in t["forme_famille"].to_list()],
            t["nb_artistes_visibles"].to_numpy(),
            t["nb_albums_visibles"].to_numpy(),
            t["part_artiste_principal"].to_numpy(),
            t["suite_album"].to_numpy(),
            t["annee_titre"].to_numpy(),
            t["decennie_titre"].to_numpy(),
            t["artiste_visible_nomme"].to_numpy().astype(np.float32),
            t["albums_estimes"].to_numpy(),
            t["nb_famille"].to_numpy(),
        ]).astype(np.float32)  # fmt: skip

    def groupe(self, definition: dict, colonne: str) -> np.ndarray:
        """Nom du groupe de chaque playlist (`colonne` : « type » ou « marche »)."""
        valeurs = self.type_playlist if colonne == "type" else self.marche
        de = {v: nom for nom, membres in definition.items() for v in membres}
        return np.array([de[v] for v in valeurs], dtype=object)

    def en_plus(self, playlists: np.ndarray, morceaux: np.ndarray) -> np.ndarray:
        du_titre = self.artiste_titre[playlists]
        candidat = ((du_titre >= 0) & (self.artiste_de[morceaux] == du_titre)).astype(np.float32)
        return np.column_stack([self.par_playlist[playlists], candidat])


_MEMO: OrderedDict = OrderedDict()


def lire_lot(chemin: Path, colonnes: tuple, contexte: Contexte | None) -> np.ndarray:
    """Variables d'un lot (float32), celles de l'arbitre puis les nôtres ; petit cache."""
    cle = (str(chemin), colonnes, contexte is not None)
    if cle in _MEMO:
        _MEMO.move_to_end(cle)
        return _MEMO[cle]
    lot = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx", *colonnes])
    x = lot.select([pl.col(c).cast(pl.Float32) for c in colonnes]).to_numpy()
    if contexte is not None:
        plus = contexte.en_plus(lot["playlist_idx"].to_numpy(), lot["track_idx"].to_numpy())
        x = np.hstack([x, plus])
    x = np.ascontiguousarray(x, dtype=np.float32)
    _MEMO[cle] = x
    while len(_MEMO) > 2:
        _MEMO.popitem(last=False)
    return x


class Lot(lgb.Sequence):
    def __init__(self, chemin, colonnes, contexte, batch_size: int = 100_000):
        self.chemin, self.colonnes, self.contexte = Path(chemin), tuple(colonnes), contexte
        self.batch_size = batch_size
        self._n = pl.scan_parquet(self.chemin).select(pl.len()).collect().item()

    def __len__(self) -> int:
        return self._n

    def __getitem__(self, idx):
        return lire_lot(self.chemin, self.colonnes, self.contexte)[idx].astype(np.float64)


def jeu_complet(chemins, colonnes, contexte: Contexte) -> tuple[lgb.Dataset, np.ndarray]:
    """Jeu LightGBM de toutes les playlists de la table, et la playlist de chaque ligne."""
    etiquettes, groupes = reclasseur.etiquettes_et_groupes(chemins)
    playlists = np.concatenate(
        [pl.read_parquet(c, columns=["playlist_idx"])["playlist_idx"].to_numpy() for c in chemins]
    )
    noms = list(colonnes) + list(EN_PLUS)
    categories = [c for c in reclasseur.CATEGORIES if c in colonnes] + list(CATEGORIQUES)
    parametres = reclasseur.PARAMETRES
    donnees = lgb.Dataset(
        [Lot(c, colonnes, contexte) for c in chemins],
        label=etiquettes, group=groupes, feature_name=noms, categorical_feature=categories,
        params={k: parametres[k] for k in ("max_bin", "min_data_in_leaf")}, free_raw_data=True,
    )  # fmt: skip
    donnees.construct()
    return donnees, playlists


def scores(booster, chemins, colonnes, contexte, masque=None) -> np.ndarray:
    """Score brut du modèle pour chaque ligne des lots, dans l'ordre. Avec `masque` (une case
    par ligne), seules les lignes choisies sont calculées ; les autres valent 0."""
    parts, debut = [], 0
    for c in chemins:
        x = lire_lot(Path(c), tuple(colonnes), contexte)
        sortie = np.zeros(len(x))
        choix = slice(None) if masque is None else masque[debut : debut + len(x)]
        if masque is None or choix.any():
            sortie[choix] = booster.predict(
                x[choix], num_threads=reclasseur.FILS, raw_score=True
            )
        parts.append(sortie)
        debut += len(x)
    return np.concatenate(parts)


def noter(cles: pl.DataFrame, score: np.ndarray, e, secours, repli) -> comparer.Notes:
    classement = candidats.normaliser(
        cles["playlist_idx"], cles["track_idx"], score.astype(np.float32), n_max=None
    )
    pred = reclasseur.propositions(classement, e, secours=secours, repli=repli)
    return comparer.noter(pred, e.masques_indptr, e.masques_indices)


def ligne_ecart(nom: str, a: comparer.Notes, b: comparer.Notes, masque=None) -> dict:
    """Écart apparié b − a (score) avec intervalle à 95 %, sur les playlists du masque."""
    if masque is not None:
        a = comparer.Notes(a.ndcg[masque], a.recall[masque])
        b = comparer.Notes(b.ndcg[masque], b.recall[masque])
    r = comparer.comparer(a, b)
    ecart, bas, haut = r["ecart"]["score"]
    return {"nom": nom, "n": len(a.ndcg), "a": r["a"]["score"], "b": r["b"]["score"],
            "ecart": ecart, "bas": bas, "haut": haut}  # fmt: skip


def main(essai: bool = False) -> None:
    """`essai` : deux lots et cinq arbres, pour vérifier la chaîne en une minute."""
    debut = time.perf_counter()
    n_arbres, n_poursuite = (5, 3) if essai else (N_ARBRES, N_POURSUITE)

    def dire(texte: str) -> None:
        print(f"[{time.perf_counter() - debut:5.0f} s] {texte}", flush=True)

    with ressources.reserver("lourd", memoire_go=3.5, travail="reclasseurs séparés par catégorie",
                             session=SESSION, attendre_s=3600, marge_go=0.3):  # fmt: skip
        socle = cache.charger()
        artiste_de = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["artiste"])[
            "artiste"
        ].to_numpy()
        ctx_b, ctx_v = Contexte("B", artiste_de), Contexte("V", artiste_de)
        lots_b = table.lots("B", TABLE_B)
        lots_v = [c for nom in TABLES_V for c in table.lots("V", nom)]
        if essai:
            lots_b, lots_v = lots_b[:2], lots_v[:2]
        modele_a = lgb.Booster(model_file=str(suivi.dossier() / "modeles" / "arbitre-c8.txt"))
        colonnes = modele_a.feature_name()
        e = candidats.entree("V")
        repli = candidats.vue("V").populaires()
        secours = [candidats.lire("voisins", "V")]
        cles_v = pl.concat([pl.read_parquet(c, columns=["playlist_idx", "track_idx"])
                            for c in lots_v])  # fmt: skip
        playlists_v = cles_v["playlist_idx"].to_numpy()
        notes = {}
        notes["a"] = noter(cles_v, scores(modele_a, lots_v, colonnes, None), e, secours, repli)
        dire(f"(a) arbitre-c8 sur V : {notes['a'].score()['score']:.4f}")

        donnees, playlists_b = jeu_complet(lots_b, colonnes, ctx_b)
        dire(f"jeu B construit : {donnees.num_data()} lignes, {donnees.num_feature()} variables, "
             f"pic {journal.memoire_max_mo():.0f} Mo")  # fmt: skip
        parametres = dict(reclasseur.PARAMETRES)
        modele_b = lgb.train(parametres, donnees, num_boost_round=n_arbres)
        score_b = scores(modele_b, lots_v, colonnes, ctx_v)
        notes["b"] = noter(cles_v, score_b, e, secours, repli)
        dire(f"(b) un modèle + types : {notes['b'].score()['score']:.4f}")
        paires = zip(modele_b.feature_name(), modele_b.feature_importance("gain"), strict=True)
        gains = sorted(paires, key=lambda x: -x[1])
        total = sum(g for _, g in gains)
        dire("part du gain des variables de type : " + ", ".join(
            f"{n} {100 * g / total:.2f} %" for n, g in gains if n.startswith("x_")))  # fmt: skip

        # Score brut de (b) sur les lignes de B : point de départ de la poursuite (d).
        depart_b = scores(modele_b, lots_b, colonnes, ctx_b)
        for nom_decoupe, definition, colonne in (("categorie", GROUPES, "type"),
                                                 ("marche", MARCHES, "marche")):  # fmt: skip
            groupe_b = ctx_b.groupe(definition, colonne)[playlists_b]
            groupe_v = ctx_v.groupe(definition, colonne)[playlists_v]
            score_c = np.zeros(len(cles_v))
            score_d = score_b.copy()
            for g in definition:
                lignes = np.flatnonzero(groupe_b == g)
                sous = donnees.subset(lignes)
                modele_c = lgb.train(parametres, sous, num_boost_round=n_arbres)
                ici = groupe_v == g
                score_c[ici] = scores(modele_c, lots_v, colonnes, ctx_v, ici)[ici]
                if nom_decoupe == "categorie":
                    suite = donnees.subset(lignes)
                    suite.set_init_score(depart_b[lignes])
                    modele_d = lgb.train(parametres, suite, num_boost_round=n_poursuite)
                    score_d[ici] += scores(modele_d, lots_v, colonnes, ctx_v, ici)[ici]
                dire(f"  groupe {g} ({nom_decoupe}) : {len(np.unique(playlists_b[lignes]))} "
                     f"playlists de B, pic {journal.memoire_max_mo():.0f} Mo")  # fmt: skip
            notes[f"c_{nom_decoupe}"] = noter(cles_v, score_c, e, secours, repli)
            score_global = notes[f"c_{nom_decoupe}"].score()["score"]
            dire(f"(c) séparés par {nom_decoupe} : {score_global:.4f}")
            if nom_decoupe == "categorie":
                notes["d"] = noter(cles_v, score_d, e, secours, repli)
                dire(f"(d) global poursuivi par groupe : {notes['d'].score()['score']:.4f}")

        # Tableau : montage × catégorie, écart apparié avec (a), intervalle à 95 %, moitiés.
        pair = np.arange(len(e)) % 2 == 0
        categorie_v = ctx_v.groupe(GROUPES, "type")
        marche_v = ctx_v.groupe(MARCHES, "marche")
        resultats = []
        reference = notes["a"].score()["score"]
        for montage in ("b", "c_categorie", "c_marche", "d"):
            for nom, masque in (
                [("tout V", None), ("moitié paire", pair), ("moitié impaire", ~pair)]
                + [(f"catégorie {g}", categorie_v == g) for g in GROUPES]
                + [(f"marché {g}", marche_v == g) for g in MARCHES]
            ):
                r = ligne_ecart(nom, notes["a"], notes[montage], masque)
                resultats.append({"montage": montage} | r)
                intervalle = f"[{r['bas']:+.4f} ; {r['haut']:+.4f}]"
                print(f"{montage:<12} {nom:<22} n={r['n']:>5}  (a) {r['a']:.4f}  {r['b']:.4f}  "
                      f"écart {r['ecart']:+.4f} {intervalle}", flush=True)  # fmt: skip
            journal.journaliser(
                session=SESSION, modele=f"reclasseur_{montage}", decoupe="V",
                parametres={"arbres": N_ARBRES, "poursuite": N_POURSUITE, "table": TABLE_B},
                score=notes[montage].score(),
                note="attendu : (b) +0,000 à +0,002 ; séparés : perte sur les petits groupes, "
                     f"gain possible sur « rangées » | référence c8 {reference:.4f}",
            )  # fmt: skip
        nom_sortie = "separes_essai.json" if essai else "separes_resultats.json"
        sortie = suivi.dossier().parent / "titres" / nom_sortie
        sortie.write_text(json.dumps(resultats, ensure_ascii=False, indent=1), encoding="utf-8")
        dire(f"résultats écrits dans {sortie} ; pic {journal.memoire_max_mo():.0f} Mo")


if __name__ == "__main__":
    main(essai="essai" in sys.argv[1:])
