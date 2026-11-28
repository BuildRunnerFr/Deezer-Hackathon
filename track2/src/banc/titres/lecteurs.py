# ruff: noqa: E501  (messages de mesure longs, gardés lisibles sur une ligne)
"""Mesure du pilote de l'essaim de lecteurs : des agents lisent une playlist comme un humain
(titre + morceaux visibles) et parient sur des artistes et des morceaux.

    uv run python -X utf8 -m banc.titres.lecteurs mesurer [dossier des sorties]
    uv run python -X utf8 -m banc.titres.lecteurs preparer-test      # lots du test, à la demande

Entrées : `RACINE/lecteurs/pilote/cle.json` (lot, playlist = ligne de V, scénario) et les
`sortie_XX.jsonl` des agents, une ligne par playlist :
{"playlist", "marche", "genre", "epoque", "artistes": [noms], "morceaux": ["artiste — titre"]}.

Étapes de la mesure :
(a) rattachement : nom d'artiste -> entier d'artiste (nom normalisé ; à nom égal, l'artiste le
    plus fréquent dans la vue) ; « artiste — titre » -> entier de morceau (parmi les morceaux de
    l'artiste, titre normalisé sans parenthèses ni suffixe « - remastered » ; à titre égal, la
    version la plus fréquente). Seuls les morceaux vus au moins une fois dans la vue comptent.
(b) couverture des artistes : part des morceaux cachés dont l'artiste est dans les k premiers
    artistes du lecteur, de `votes_artistes`, et de l'union des deux (k = 10, 20, 40).
(c) source `lecteur` : morceaux précis, puis morceaux des artistes pariés (rang de l'artiste ×
    fréquence du morceau), 300 par playlist ; rappel, et cachés trouvés HORS de l'union des
    sources actuelles.
(d) mélange sans réapprentissage avec les 50 du reclasseur (`arbitre-c8s`) : poids réglé sur
    la moitié paire des playlists du pilote, noté sur la moitié impaire.
"""

import json
import re
import sys
import time
import unicodedata
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats, comparer, journal, ressources

SESSION = "titres"
SOURCES_ACTUELLES = (
    "voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "deuxtours",
    "vecteurs_propages", "artiste_vote", "titre_passe2",
)  # fmt: skip
PALIERS_ARTISTES = (10, 20, 40)
K_SOURCE = 300
# Le meilleur reclasseur disponible d'abord (`arbitre-d12` : 0,2009 sur V à 18:38).
PREDICTIONS_RECLASSEUR = ("pred_V_arbitre-d12.npy", "pred_V_arbitre-c8s_hybride.npy")
POIDS = (0.0, 0.1, 0.2, 0.3, 0.5, 0.75, 1.0, 1.5, 2.0, 3.0)


def dossier_lecteurs() -> Path:
    return cache.dossier_derive("lecteurs")


# --------------------------------------------------------------------------------------
# Normalisation et rattachement
# --------------------------------------------------------------------------------------

_SEPARATEURS_ARTISTES = re.compile(
    r"\s+(?:feat\.?|ft\.?|featuring|with|x|vs\.?|e|y|and|et)\s+|\s*[,&/;+]\s*", re.IGNORECASE
)
_FEAT = re.compile(r"\s+(?:feat\.?|ft\.?|featuring)\s.*$", re.IGNORECASE)
_ENTRE_PARENTHESES = re.compile(r"\s*[\(\[\{][^\)\]\}]*[\)\]\}]")
_SUFFIXE = re.compile(r"\s+[-–—]\s+.*$")
_NON_MOT = re.compile(r"[^\w]+")


def normal(texte: str | None) -> str:
    """Minuscules, sans accents ni ponctuation, espaces resserrés, « the » de tête retiré."""
    if not texte:
        return ""
    decompose = unicodedata.normalize("NFKD", str(texte).casefold())
    sans_accents = "".join(c for c in decompose if not unicodedata.combining(c))
    propre = " ".join(_NON_MOT.sub(" ", sans_accents.replace("_", " ")).split())
    return propre[4:] if propre.startswith("the ") and len(propre) > 4 else propre


def cle_artiste(nom: str | None) -> str:
    """Nom d'artiste normalisé, invités retirés (« feat. »)."""
    return normal(_FEAT.sub("", nom or ""))


def parties_artiste(nom: str | None) -> list[str]:
    """Le nom entier, puis chaque artiste d'un nom composé (« A & B », « A feat. B »)."""
    entier = cle_artiste(nom)
    morceaux = [cle_artiste(p) for p in _SEPARATEURS_ARTISTES.split(nom or "")]
    return list(dict.fromkeys([entier] + [m for m in morceaux if m]))


def cle_titre(titre: str | None) -> str:
    """Titre sans parenthèses ni crochets, sans suffixe « - remastered 2011 », normalisé."""
    sans = _ENTRE_PARENTHESES.sub("", titre or "")
    sans = _SUFFIXE.sub("", sans)
    return normal(_FEAT.sub("", sans)) or normal(titre)


def couper_morceau(texte) -> tuple[str, str]:
    """« artiste — titre » (ou dictionnaire {"a", "t"}) -> (artiste, titre)."""
    if isinstance(texte, dict):
        return str(texte.get("a") or texte.get("artiste") or ""), str(
            texte.get("t") or texte.get("titre") or ""
        )
    texte = str(texte)
    for separateur in (" — ", " – ", " - ", "—", " : "):
        if separateur in texte:
            artiste, _, titre = texte.partition(separateur)
            return artiste.strip(), titre.strip()
    return "", texte.strip()


class Catalogue:
    """Ce qu'il faut pour rattacher des noms à nos entiers, sur ce que la vue a le droit de voir.

    `frequence[m]` : playlists de la vue qui contiennent le morceau m ; `artiste_de[m]` ;
    `par_nom[nom normalisé]` : entiers d'artiste de ce nom, du plus au moins fréquent.
    """

    def __init__(self, frequence: np.ndarray, artiste_de: np.ndarray, noms_artistes, titres_de):
        self.frequence = np.asarray(frequence)
        self.artiste_de = np.asarray(artiste_de)
        self.titres_de = titres_de  # fonction : tableau d'entiers de morceaux -> titres
        vus = self.frequence > 0
        connus = vus & (self.artiste_de >= 0)
        self.poids_artiste = np.bincount(
            self.artiste_de[connus], weights=self.frequence[connus], minlength=len(noms_artistes)
        )
        par_nom: dict[str, list[int]] = {}
        for i in np.flatnonzero(self.poids_artiste > 0):
            cle = cle_artiste(noms_artistes[i])
            if cle:
                par_nom.setdefault(cle, []).append(int(i))
        self.par_nom = {
            k: sorted(v, key=lambda a: -self.poids_artiste[a]) for k, v in par_nom.items()
        }
        ordre = np.flatnonzero(connus)
        ordre = ordre[np.argsort(self.artiste_de[ordre], kind="stable")]
        self._morceaux_tries = ordre
        self._debuts = np.searchsorted(self.artiste_de[ordre], np.arange(len(noms_artistes) + 1))
        self._titres: dict[int, dict[str, int]] = {}

    def artistes(self, nom: str) -> list[int]:
        """Entiers d'artiste d'un nom : le nom entier d'abord, sinon ses parties."""
        for i, partie in enumerate(parties_artiste(nom)):
            trouves = self.par_nom.get(partie)
            if trouves:
                return trouves if i == 0 else trouves[:1]
        return []

    def artiste(self, nom: str) -> int:
        trouves = self.artistes(nom)
        return trouves[0] if trouves else -1

    def morceaux_de(self, artiste: int) -> np.ndarray:
        """Morceaux vus de l'artiste, du plus au moins fréquent."""
        m = self._morceaux_tries[self._debuts[artiste] : self._debuts[artiste + 1]]
        return m[np.argsort(-self.frequence[m], kind="stable")]

    def precharger(self, artistes) -> None:
        """Lit en une fois les titres des morceaux de ces artistes (au lieu d'un passage du
        fichier des textes par artiste)."""
        a_faire = [a for a in dict.fromkeys(artistes) if a >= 0 and a not in self._titres]
        if not a_faire:
            return
        listes = [self.morceaux_de(a) for a in a_faire]
        tous = np.concatenate(listes) if listes else np.empty(0, dtype=np.int64)
        titres = dict(zip(tous.tolist(), self.titres_de(tous), strict=True))
        for a, morceaux in zip(a_faire, listes, strict=True):
            index: dict[str, int] = {}
            for m in morceaux.tolist():
                for cle in (cle_titre(titres[m]), normal(titres[m])):
                    if cle and cle not in index:
                        index[cle] = int(m)
            self._titres[a] = index

    def _index_titres(self, artiste: int) -> dict[str, int]:
        if artiste not in self._titres:
            morceaux = self.morceaux_de(artiste)
            index: dict[str, int] = {}
            for m, titre in zip(morceaux, self.titres_de(morceaux), strict=True):
                for cle in (cle_titre(titre), normal(titre)):
                    if cle and cle not in index:  # le plus fréquent d'abord : il l'emporte
                        index[cle] = int(m)
            self._titres[artiste] = index
        return self._titres[artiste]

    def morceau(self, artiste: str, titre: str) -> int:
        """Entier du morceau « artiste — titre » (version la plus fréquente), ou -1."""
        cles = (cle_titre(titre), normal(titre))
        meilleur, frequence = -1, 0
        for a in self.artistes(artiste)[:3]:
            index = self._index_titres(a)
            for cle in cles:
                m = index.get(cle, -1)
                if m >= 0 and self.frequence[m] > frequence:
                    meilleur, frequence = m, self.frequence[m]
        return meilleur


def catalogue_de(decoupe: str) -> Catalogue:
    socle = cache.charger()
    vue = candidats.vue(decoupe)
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux)
    artiste_de = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["artiste"])[
        "artiste"
    ].to_numpy()
    noms = pl.read_parquet(socle.dossier / "artistes.parquet")["artist_name"].to_list()
    textes = pl.scan_parquet(socle.dossier / "morceaux_textes.parquet").select("song_title")

    def titres_de(morceaux: np.ndarray) -> list[str]:
        if len(morceaux) == 0:
            return []
        lignes = pl.DataFrame({"i": np.asarray(morceaux, dtype=np.uint32)})
        trouves = (
            textes.with_row_index("i").join(lignes.lazy(), on="i", how="inner").collect()
        )
        par_ligne = dict(zip(trouves["i"].to_list(), trouves["song_title"].to_list(), strict=True))
        return [par_ligne.get(int(m)) or "" for m in morceaux]

    return Catalogue(frequence, artiste_de, noms, titres_de)


# --------------------------------------------------------------------------------------
# Lecture des sorties des agents
# --------------------------------------------------------------------------------------


def lire_sorties(dossier: Path) -> tuple[dict[int, dict], int]:
    """{playlist (ligne de V): réponse} et le nombre de lignes illisibles."""
    reponses, illisibles = {}, 0
    for fichier in sorted(Path(dossier).glob("sortie_*.jsonl")):
        for brut in fichier.read_text(encoding="utf-8").splitlines():
            if not brut.strip():
                continue
            try:
                r = json.loads(brut)
                playlist = int(r["playlist"])
            except (json.JSONDecodeError, KeyError, TypeError, ValueError):
                illisibles += 1
                continue
            reponses.setdefault(playlist, r)
    return reponses, illisibles


def rattacher(reponses: dict[int, dict], catalogue: Catalogue) -> tuple[dict, dict]:
    """Par playlist : artistes (entiers, ordre du lecteur, sans doublon) et morceaux (entiers).
    Rend aussi les taux de rattachement."""
    besoin = []
    for r in reponses.values():
        for texte in r.get("morceaux") or []:
            besoin += catalogue.artistes(couper_morceau(texte)[0])[:3]
    catalogue.precharger(besoin)
    sortie = {}
    compte = {"artistes_nommes": 0, "artistes_rattaches": 0, "morceaux_nommes": 0,
              "morceaux_rattaches": 0, "morceaux_artiste_rattache": 0}  # fmt: skip
    for playlist, r in reponses.items():
        artistes = []
        for nom in r.get("artistes") or []:
            compte["artistes_nommes"] += 1
            a = catalogue.artiste(str(nom))
            if a >= 0:
                compte["artistes_rattaches"] += 1
                if a not in artistes:
                    artistes.append(a)
        morceaux = []
        for texte in r.get("morceaux") or []:
            compte["morceaux_nommes"] += 1
            artiste, titre = couper_morceau(texte)
            if catalogue.artiste(artiste) >= 0:
                compte["morceaux_artiste_rattache"] += 1
            m = catalogue.morceau(artiste, titre)
            if m >= 0:
                compte["morceaux_rattaches"] += 1
                if m not in morceaux:
                    morceaux.append(m)
        sortie[playlist] = {"artistes": artistes, "morceaux": morceaux}
    taux = {
        "artistes": compte["artistes_rattaches"] / max(compte["artistes_nommes"], 1),
        "morceaux": compte["morceaux_rattaches"] / max(compte["morceaux_nommes"], 1),
        "artiste_du_morceau": compte["morceaux_artiste_rattache"] / max(compte["morceaux_nommes"], 1),
    }  # fmt: skip
    return sortie, compte | {"taux": taux}


# --------------------------------------------------------------------------------------
# Source « lecteur »
# --------------------------------------------------------------------------------------


def source_lecteur(paris: dict, catalogue: Catalogue, visibles: dict[int, np.ndarray],
                   k: int = K_SOURCE, par_artiste: int = 300) -> pl.DataFrame:  # fmt: skip
    """Candidats au format commun (playlist_idx = ligne de V) : morceaux précis d'abord, puis
    les morceaux des artistes pariés, score = fréquence relative du morceau / (rang + 1)."""
    lignes_p, lignes_t, lignes_s = [], [], []
    for playlist, pari in paris.items():
        interdits = set(visibles.get(playlist, np.empty(0, int)).tolist())
        scores: dict[int, float] = {}
        for i, m in enumerate(pari["morceaux"]):
            if m not in interdits and m not in scores:
                scores[m] = 3.0 - i / 100
        for r, a in enumerate(pari["artistes"]):
            morceaux = catalogue.morceaux_de(a)[:par_artiste]
            if len(morceaux) == 0:
                continue
            relatif = catalogue.frequence[morceaux] / catalogue.frequence[morceaux[0]]
            for m, f in zip(morceaux.tolist(), relatif.tolist(), strict=True):
                if m not in interdits:
                    s = f / (r + 1)
                    if s > scores.get(m, 0.0):
                        scores[m] = s
        meilleurs = sorted(scores.items(), key=lambda x: (-x[1], x[0]))[:k]
        lignes_p += [playlist] * len(meilleurs)
        lignes_t += [m for m, _ in meilleurs]
        lignes_s += [s for _, s in meilleurs]
    return candidats.normaliser(
        np.array(lignes_p, dtype=np.int32), np.array(lignes_t, dtype=np.int32),
        np.array(lignes_s, dtype=np.float32), n_max=k,
    )  # fmt: skip


# --------------------------------------------------------------------------------------
# Mesures
# --------------------------------------------------------------------------------------


def couverture_artistes(listes: dict[int, list[int]], caches: dict[int, np.ndarray],
                        artiste_de: np.ndarray, k: int) -> np.ndarray:  # fmt: skip
    """Part des cachés de chaque playlist dont l'artiste est dans les k premiers de la liste."""
    sortie = []
    for playlist, morceaux in caches.items():
        tete = set(listes.get(playlist, [])[:k])
        artistes = artiste_de[morceaux]
        sortie.append(float(np.isin(artistes, list(tete)).mean()) if len(morceaux) else 0.0)
    return np.array(sortie)


def rappel(table: pl.DataFrame, caches: dict[int, np.ndarray], k: int) -> np.ndarray:
    tete = table.filter(pl.col("rang") <= k)
    par_playlist = dict(tete.group_by("playlist_idx").agg("track_idx").iter_rows())
    return np.array([
        float(np.isin(m, par_playlist.get(p, [])).mean()) if len(m) else 0.0
        for p, m in caches.items()
    ])  # fmt: skip


def hors_union(table: pl.DataFrame, union: dict[int, set], caches: dict[int, np.ndarray],
               k: int = K_SOURCE) -> np.ndarray:  # fmt: skip
    """Part des cachés trouvés par la table (k premiers) et absents de l'union des sources."""
    tete = table.filter(pl.col("rang") <= k)
    par_playlist = dict(tete.group_by("playlist_idx").agg("track_idx").iter_rows())
    sortie = []
    for p, m in caches.items():
        trouves = set(par_playlist.get(p, [])) & set(m.tolist())
        sortie.append(len(trouves - union.get(p, set())) / max(len(m), 1))
    return np.array(sortie)


def fusion(base: dict[int, np.ndarray], ajout: dict[int, list[int]], poids: float,
           k_rrf: float = 60.0, k: int = 50) -> dict[int, list[int]]:  # fmt: skip
    """Rangs réciproques : 1 / (k_rrf + rang dans la base) + poids / (k_rrf + rang dans l'ajout)."""
    sortie = {}
    for p, liste in base.items():
        scores: dict[int, float] = {}
        for r, m in enumerate(liste.tolist(), start=1):
            if m >= 0:
                scores[m] = 1.0 / (k_rrf + r)
        if poids > 0:
            for r, m in enumerate(ajout.get(p, []), start=1):
                scores[m] = scores.get(m, 0.0) + poids / (k_rrf + r)
        sortie[p] = [m for m, _ in sorted(scores.items(), key=lambda x: (-x[1], x[0]))[:k]]
    return sortie


def bonus_artistes(base: dict[int, np.ndarray], paris: dict, artiste_de: np.ndarray,
                   poids: float, k_rrf: float = 60.0) -> dict[int, list[int]]:  # fmt: skip
    """Réordonne les 50 de la base : bonus poids / (k_rrf + rang de l'artiste chez le lecteur)."""
    sortie = {}
    for p, liste in base.items():
        rang_artiste = {a: r for r, a in enumerate(paris.get(p, {}).get("artistes", []), 1)}
        scores = {}
        for r, m in enumerate(liste.tolist(), start=1):
            if m < 0:
                continue
            bonus = rang_artiste.get(int(artiste_de[m]))
            scores[m] = 1.0 / (k_rrf + r) + (poids / (k_rrf + bonus) if bonus else 0.0)
        sortie[p] = [m for m, _ in sorted(scores.items(), key=lambda x: (-x[1], x[0]))]
    return sortie


def noter(predictions: dict[int, list[int]], caches: dict[int, np.ndarray]) -> comparer.Notes:
    lignes = list(caches)
    pred = np.full((len(lignes), 50), -1, dtype=np.int64)
    for i, p in enumerate(lignes):
        liste = predictions.get(p, [])[:50]
        pred[i, : len(liste)] = liste
    indptr = np.concatenate([[0], np.cumsum([len(caches[p]) for p in lignes])])
    indices = np.concatenate([caches[p] for p in lignes])
    return comparer.noter(pred, indptr, indices)


def _sous(notes: comparer.Notes, masque: np.ndarray) -> comparer.Notes:
    return comparer.Notes(notes.ndcg[masque], notes.recall[masque])


def mesurer(dossier_sorties: Path | None = None) -> dict:
    debut = time.perf_counter()
    pilote = dossier_lecteurs() / "pilote"
    dossier_sorties = Path(dossier_sorties) if dossier_sorties else pilote
    cle = json.loads((pilote / "cle.json").read_text(encoding="utf-8"))
    reponses, illisibles = lire_sorties(dossier_sorties)
    playlists = [c["playlist"] for c in cle if c["playlist"] in reponses]
    scenario = {c["playlist"]: c["scenario"] for c in cle}
    print(f"{len(reponses)} réponses lues ({illisibles} lignes illisibles) ; "
          f"{len(playlists)} des {len(cle)} playlists de la clé ont une réponse", flush=True)  # fmt: skip
    if not playlists:
        raise SystemExit("Aucune sortie exploitable.")
    with ressources.reserver("lourd", memoire_go=2.5, travail="mesure du pilote des lecteurs",
                             session=SESSION, attendre_s=1800, marge_go=0.3):  # fmt: skip
        d = cache.charger_decoupe("V")
        catalogue = catalogue_de("V")
        print(f"catalogue prêt : {len(catalogue.par_nom)} noms d'artistes, "
              f"{time.perf_counter() - debut:.0f} s", flush=True)  # fmt: skip
        paris, compte = rattacher({p: reponses[p] for p in playlists}, catalogue)
        caches = {p: np.asarray(d.masques(p)) for p in playlists}
        visibles = {p: np.asarray(d.visibles(p)) for p in playlists}
        artiste_de = catalogue.artiste_de

        # (b) couverture des artistes
        votes = (
            pl.scan_parquet(cache.dossier_cache() / "votes_artistes_V.parquet")
            .filter(pl.col("playlist_idx").is_in(playlists) & (pl.col("rang") <= 40))
            .sort(["playlist_idx", "rang"]).collect()
        )  # fmt: skip
        listes_votes = dict(votes.group_by("playlist_idx", maintain_order=True).agg("artiste")
                            .iter_rows())  # fmt: skip
        listes_lecteur = {p: paris[p]["artistes"] for p in playlists}
        couverture = {}
        for k in PALIERS_ARTISTES:
            union_k = {p: list(dict.fromkeys(listes_lecteur[p][:k] + list(listes_votes.get(p, []))[:k]))
                       for p in playlists}  # fmt: skip
            couverture[k] = {
                "lecteur": couverture_artistes(listes_lecteur, caches, artiste_de, k),
                "votes": couverture_artistes(listes_votes, caches, artiste_de, k),
                "union": couverture_artistes(union_k, caches, artiste_de, 2 * k),
            }

        # (c) source lecteur, union des sources actuelles
        source = source_lecteur(paris, catalogue, visibles)
        source.write_parquet(dossier_sorties / "lecteur_V.parquet")  # à côté des sorties lues
        union: dict[int, set] = {p: set() for p in playlists}
        presentes = []
        for nom in SOURCES_ACTUELLES:
            chemin = candidats.chemin(nom, "V")
            if not chemin.exists():
                print(f"  source {nom} absente pour V : ignorée", flush=True)
                continue
            presentes.append(nom)
            t = (pl.scan_parquet(chemin)
                 .filter(pl.col("playlist_idx").is_in(playlists) & (pl.col("rang") <= K_SOURCE))
                 .select("playlist_idx", "track_idx").collect())  # fmt: skip
            for p, morceaux in t.group_by("playlist_idx").agg("track_idx").iter_rows():
                union[p].update(morceaux)
        table_union = candidats.normaliser(
            np.array([p for p in playlists for _ in union[p]], dtype=np.int32),
            np.array([m for p in playlists for m in union[p]], dtype=np.int32),
            np.ones(sum(len(union[p]) for p in playlists), dtype=np.float32), n_max=None,
        )  # fmt: skip
        rappel_union = np.array([
            len(set(caches[p].tolist()) & union[p]) / max(len(caches[p]), 1) for p in playlists
        ])  # fmt: skip
        mesures_source = {
            "rappel50": rappel(source, caches, 50),
            "rappel300": rappel(source, caches, 300),
            "hors_union300": hors_union(source, union, caches),
            "rappel_union": rappel_union,
        }
        del table_union

        # (d) mélanges avec les 50 du reclasseur
        dossier_arbitre = dossier_lecteurs().parent / "arbitre"
        nom_pred = next(n for n in PREDICTIONS_RECLASSEUR if (dossier_arbitre / n).exists())
        pred = np.load(dossier_arbitre / nom_pred)
        base = {p: pred[p] for p in playlists}
        liste_source = dict(source.sort(["playlist_idx", "rang"])
                            .group_by("playlist_idx", maintain_order=True).agg("track_idx")
                            .iter_rows())  # fmt: skip
        notes_base = noter({p: base[p].tolist() for p in playlists}, caches)
        position = np.arange(len(playlists))
        pair, impair = position % 2 == 0, position % 2 == 1
        melanges = {}
        for nom, fabrique in (
            ("rrf_source", lambda w: fusion(base, liste_source, w)),
            ("bonus_artistes", lambda w: bonus_artistes(base, paris, artiste_de, w)),
        ):  # fmt: skip
            grille = {w: noter(fabrique(w), caches) for w in POIDS}
            meilleur = max(POIDS, key=lambda w: _sous(grille[w], pair).score()["score"])
            r = comparer.comparer(_sous(notes_base, impair), _sous(grille[meilleur], impair))
            melanges[nom] = {"poids": meilleur, "notes": grille[meilleur], "impair": r,
                             "grille_pair": {w: _sous(n, pair).score()["score"]
                                             for w, n in grille.items()}}  # fmt: skip

    marche = pl.read_parquet(cache.dossier_cache() / "types_playlist_V.parquet",
                             columns=["marche"])["marche"].to_numpy()  # fmt: skip
    # Les 5 artistes qui ont le plus de cachés : combien sont parmi les 5 premiers pariés ?
    principaux = {}
    for p in playlists:
        a = artiste_de[caches[p]]
        valeurs, nombres = np.unique(a[a >= 0], return_counts=True)
        principaux[p] = set(valeurs[np.argsort(-nombres, kind="stable")][:5].tolist())
    top5 = {
        "lecteur": np.array([len(principaux[p] & set(listes_lecteur[p][:5])) for p in playlists]),
        "votes": np.array([len(principaux[p] & set(list(listes_votes.get(p, []))[:5]))
                           for p in playlists]),
        "union": np.array([len(principaux[p] & (set(listes_lecteur[p][:5])
                                                 | set(list(listes_votes.get(p, []))[:5])))
                           for p in playlists]),
    }  # fmt: skip
    (dossier_sorties / "paris_V.json").write_text(
        json.dumps({str(p): paris[p] for p in playlists}), encoding="utf-8"
    )
    resultat = {
        "top5": top5, "reclasseur": nom_pred,
        "playlists": len(playlists), "illisibles": illisibles, "rattachement": compte,
        "sources_union": presentes, "couverture": couverture, "source": mesures_source,
        "melanges": melanges, "notes_base": notes_base, "scenario": [scenario[p] for p in playlists],
        "marche": [str(marche[p]) for p in playlists], "playlists_liste": playlists,
        "paris": paris, "caches": caches, "duree_s": time.perf_counter() - debut,
    }  # fmt: skip
    return resultat


def afficher(r: dict) -> str:
    """Texte du résultat (agrégats et quelques exemples courts)."""
    lignes = []
    c = r["rattachement"]
    t = c["taux"]
    lignes.append(f"{r['playlists']} playlists mesurées ; rattachement : artistes {t['artistes']:.1%} "
                  f"({c['artistes_rattaches']}/{c['artistes_nommes']}), morceaux {t['morceaux']:.1%} "
                  f"({c['morceaux_rattaches']}/{c['morceaux_nommes']}, artiste du morceau reconnu "
                  f"{t['artiste_du_morceau']:.1%})")  # fmt: skip
    scenarios = np.array(r["scenario"])
    marches = np.array(r["marche"])
    lignes.append("COUVERTURE DES ARTISTES (part des cachés dont l'artiste est dans les k premiers) :")
    for k, d in r["couverture"].items():
        lignes.append(f"  k={k:<3} lecteur {d['lecteur'].mean():.3f} | votes_artistes "
                      f"{d['votes'].mean():.3f} | union (2k) {d['union'].mean():.3f}")  # fmt: skip
    for s in sorted(set(scenarios.tolist())):
        m = scenarios == s
        d = r["couverture"][20]
        lignes.append(f"    k=20 {s:<16} lecteur {d['lecteur'][m].mean():.3f} | votes "
                      f"{d['votes'][m].mean():.3f} | union {d['union'][m].mean():.3f} (n={m.sum()})")  # fmt: skip
    t5 = r["top5"]
    lignes.append(f"ARTISTES CACHÉS PRINCIPAUX (les 5 qui ont le plus de cachés) parmi les 5 premiers "
                  f"pariés, en moyenne : lecteur {t5['lecteur'].mean():.2f} | votes_artistes "
                  f"{t5['votes'].mean():.2f} | union (jusqu'à 10 artistes) {t5['union'].mean():.2f}")
    for sc in sorted(set(scenarios.tolist())):
        m = scenarios == sc
        lignes.append(f"    {sc:<16} lecteur {t5['lecteur'][m].mean():.2f} | votes "
                      f"{t5['votes'][m].mean():.2f} | union {t5['union'][m].mean():.2f}")
    s = r["source"]
    lignes.append(f"SOURCE lecteur : rappel à 50 {s['rappel50'].mean():.3f}, à 300 "
                  f"{s['rappel300'].mean():.3f} ; union des {len(r['sources_union'])} sources "
                  f"actuelles (300 premiers chacune) : {s['rappel_union'].mean():.3f} ; "
                  f"cachés trouvés HORS union : {s['hors_union300'].mean():.4f} "
                  f"(soit {100 * s['hors_union300'].mean():.2f} points)")  # fmt: skip
    for sc in sorted(set(scenarios.tolist())):
        m = scenarios == sc
        lignes.append(f"    {sc:<16} rappel300 {s['rappel300'][m].mean():.3f} | union "
                      f"{s['rappel_union'][m].mean():.3f} | hors union "
                      f"{100 * s['hors_union300'][m].mean():.2f} points")  # fmt: skip
    base = r["notes_base"]
    lignes.append(f"RECLASSEUR (50 de {r['reclasseur']}) sur ces playlists : {base.score()['score']:.4f}")
    impair = np.arange(r["playlists"]) % 2 == 1
    for nom, d in r["melanges"].items():
        ecart, bas, haut = d["impair"]["ecart"]["score"]
        grille = ", ".join(f"{w:g}:{v:.4f}" for w, v in d["grille_pair"].items())
        lignes.append(f"MÉLANGE {nom} : poids {d['poids']:g} choisi sur la moitié paire "
                      f"({grille}) ; moitié impaire : écart {ecart:+.4f} [{bas:+.4f} ; {haut:+.4f}]")  # fmt: skip
        for groupe, valeurs in (("scénario", scenarios), ("marché", marches)):
            morceaux = []
            for g in sorted(set(valeurs.tolist())):
                m = impair & (valeurs == g)
                if m.sum() >= 5:
                    a = _sous(base, m).score()["score"]
                    b = _sous(d["notes"], m).score()["score"]
                    morceaux.append(f"{g} {b - a:+.4f} (n={m.sum()})")
            lignes.append(f"    par {groupe} (moitié impaire) : " + " ; ".join(morceaux))
    return "\n".join(lignes)


def exemples(r: dict, n: int = 3) -> str:
    """Les n playlists où le meilleur mélange gagne le plus et perd le plus (noms d'artistes)."""
    socle = cache.charger()
    noms = pl.read_parquet(socle.dossier / "artistes.parquet")["artist_name"]
    d = cache.charger_decoupe("V")
    artiste_de = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["artiste"])[
        "artiste"
    ].to_numpy()
    nom_melange = max(r["melanges"], key=lambda x: r["melanges"][x]["notes"].score()["score"])
    notes = r["melanges"][nom_melange]["notes"]
    base = r["notes_base"]
    gain = comparer.harmonique(notes.ndcg, notes.recall) - comparer.harmonique(base.ndcg, base.recall)
    couverture = r["couverture"][20]["lecteur"]
    ordre = np.argsort(couverture)
    lignes = [f"Exemples (couverture des artistes à k=20 ; mélange {nom_melange}) :"]

    def decrire(i):
        p = r["playlists_liste"][i]
        caches = artiste_de[r["caches"][p]]
        valeurs, nombres = np.unique(caches[caches >= 0], return_counts=True)
        principaux = [noms[int(a)] for a in valeurs[np.argsort(-nombres)][:3]]
        paris = [noms[a] for a in r["paris"][p]["artistes"][:4]]
        vus = [noms[int(artiste_de[m])] for m in d.visibles(p)[:2] if artiste_de[m] >= 0]
        titre = d.titre[p] or "(sans titre)"
        return (f"  playlist {p} « {titre} » ({r['scenario'][i]}), visibles {vus} ; paris {paris} ; "
                f"artistes cachés principaux {principaux} ; couverture {couverture[i]:.2f}, "
                f"écart de score {gain[i]:+.3f}")  # fmt: skip

    lignes.append(" réussis :")
    lignes += [decrire(i) for i in ordre[::-1][:n]]
    lignes.append(" ratés :")
    lignes += [decrire(i) for i in ordre[:n]]
    return "\n".join(lignes)


# --------------------------------------------------------------------------------------
# Préparation des lots du test (à lancer seulement si le pilote passe la porte)
# --------------------------------------------------------------------------------------


def preparer_test(taille: int = 30) -> Path:
    """Écrit `RACINE/lecteurs/test/lot_XXX.md` (30 playlists par lot) et `cle.json`, au format
    exact des lots du pilote. `playlist` = ligne de `socle.test` (et `playlist_id` Deezer)."""
    socle = cache.charger()
    e = candidats.entree("test")
    sortie = dossier_lecteurs() / "test"
    sortie.mkdir(parents=True, exist_ok=True)
    tous = np.unique(np.asarray(e.visibles_indices))
    textes = (
        pl.scan_parquet(socle.dossier / "morceaux_textes.parquet").with_row_index("t")
        .filter(pl.col("t").is_in(tous.tolist()))
        .select("t", "song_title", "artist_name", "album_title").collect()
    )  # fmt: skip
    d = {ligne[0]: ligne[1:] for ligne in textes.iter_rows()}
    cle = []
    for numero, debut in enumerate(range(0, len(e), taille)):
        lignes = [f"# Lot {numero:03d} : {min(taille, len(e) - debut)} playlists à compléter\n"]
        for i in range(debut, min(debut + taille, len(e))):
            titre = e.titres[i] if e.titres[i] else "(titre caché)"
            vus = [int(t) for t in e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]]
            lignes.append(f"\n## Playlist {i}\nTitre : {titre}\n"
                          f"Morceaux visibles, dans l'ordre ({len(vus)}) :")  # fmt: skip
            if not vus:
                lignes.append("- (aucun morceau visible)")
            for t in vus:
                st, ar, al = d.get(t, ("?", "?", "?"))
                lignes.append(f"- {ar} — {st} [album : {al}]")
            cle.append({"lot": numero, "playlist": i, "playlist_id": str(e.playlist_id[i]),
                        "scenario": str(e.scenario[i])})  # fmt: skip
        (sortie / f"lot_{numero:03d}.md").write_text("\n".join(lignes), encoding="utf-8")
    (sortie / "cle.json").write_text(json.dumps(cle, ensure_ascii=False), encoding="utf-8")
    print(f"{len(cle)} playlists en {numero + 1} lots dans {sortie}")
    return sortie


def main(arguments: list[str]) -> None:
    commande = arguments[0] if arguments else "mesurer"
    if commande == "preparer-test":
        preparer_test()
        return
    resultat = mesurer(Path(arguments[1]) if len(arguments) > 1 else None)
    texte = afficher(resultat) + "\n" + exemples(resultat)
    print(texte, flush=True)
    dossier = Path(arguments[1]) if len(arguments) > 1 else dossier_lecteurs() / "pilote"
    (dossier / "mesure.txt").write_text(texte, encoding="utf-8")
    meilleur = max(resultat["melanges"].values(), key=lambda d: d["impair"]["ecart"]["score"][0])
    journal.journaliser(
        session=SESSION, modele="pilote_lecteurs", decoupe="V (pilote)",
        parametres={"playlists": resultat["playlists"], "poids": meilleur["poids"]},
        score=meilleur["notes"].score(),
        note=f"attendu : gain sous +0,005 sauf si les lecteurs trouvent des artistes hors de nos "
             f"sources | hors union {100 * resultat['source']['hors_union300'].mean():.2f} points",
    )  # fmt: skip


if __name__ == "__main__":
    main(sys.argv[1:])
