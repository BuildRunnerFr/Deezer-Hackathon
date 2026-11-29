"""Source « cohorte » : les morceaux les plus fréquents parmi les playlists de la vue qui ont
le même marché, la même époque et le même type que la playlist à compléter.

Définition (paramétrable par `Reglages`) :
- une **cellule** = (marché, type du titre, année entière de l'époque médiane) ; chaque playlist
  non vide de la vue tombe dans une cellule ;
- la **cohorte** d'une playlist à compléter = les cellules de son marché, de son type et des
  années [époque cible − d ; époque cible + d] (d = 3 par défaut) ;
- score d'un morceau = part des playlists de la cohorte qui le contiennent ; jamais un visible,
  jamais un morceau de compte 0 dans la vue (les comptes viennent de la vue elle-même) ;
- **replis** quand la cohorte a moins de `min_playlists` playlists : on relâche l'époque, puis
  le type, puis le marché (`Reglages.niveaux`) ; un marché, un type ou une époque inconnus de
  la playlist cible sont des jokers ;
- `completer` : si le premier niveau donne moins de `n_max` morceaux, les niveaux suivants
  complètent, toujours classés après (score = niveaux restants + part) ;
- « moins ceux déjà proposés » : `exclure` = couples (playlist, morceau) des sources données.

D'où viennent les trois clés (tout est calculé sur la vue de la découpe, rien d'autre) :
- marché : `banc.titres.marche` (graines de titres, puis propagation sur la vue) ; cible = moyenne
  des parts des visibles (confiance ≥ 0,5, comme `banc.titres.variables`), sinon marché
  majoritaire des playlists de la vue au même titre canonique ;
- type : `banc.titres.types.type_du_titre` sur le titre canonique, des deux côtés ;
- époque d'un morceau : fournie par l'appelant (colonne officielle `epoque_*` ou `par_vue`, ou
  `epoque_simple`, calculée ici sur la vue) ; époque d'une playlist = médiane de ses morceaux ;
  cible sans visible : date du titre, sinon médiane des playlists de la vue au même titre.
"""

from dataclasses import dataclass, field

import numpy as np
from scipy import sparse

from banc.titres import familles, normaliser, types
from banc.titres import marche as ma

TYPES = types.TYPES
JOKER = -1
AN_MIN, AN_MAX = 1950, 2026
N_ANS = AN_MAX - AN_MIN + 2  # une case par année + la case « inconnue » (la dernière)
LOT = 100_000  # playlists traitées à la fois (mémoire bornée)


@dataclass
class Reglages:
    demi_fenetre: float = 3.0  # époque cible ± d ans
    min_playlists: int = 30  # taille minimale d'une cohorte avant de relâcher
    # Chaque niveau : (garder le marché, garder le type, demi-fenêtre d'époque ou None = toutes).
    niveaux: tuple = ((True, True, 3.0), (True, True, None), (True, False, None),
                      (False, False, None))  # fmt: skip
    completer: bool = True  # compléter avec les niveaux suivants jusqu'à n_max
    n_max: int = 300
    reserve: int = 1500  # morceaux gardés par cohorte avant de retirer visibles et exclus
    confiance_marche: float = 0.5  # part minimale du marché majoritaire
    min_meme_titre: int = 5  # playlists de même titre pour en déduire marché ou époque
    types_jokers: tuple = ("sans_titre",)  # types cibles qui ne contraignent pas la cohorte

    def en_dict(self) -> dict:
        return {k: (list(map(list, v)) if k == "niveaux" else v) for k, v in vars(self).items()}


# --------------------------------------------------------------------------------------
# Époque
# --------------------------------------------------------------------------------------


def medianes_par_ligne(indptr, indices, valeurs: np.ndarray, lot: int = LOT) -> np.ndarray:
    """Médiane de `valeurs[morceau]` sur les morceaux de chaque ligne (NaN ignorés ; NaN si la
    ligne n'a aucune valeur connue)."""
    indptr = np.asarray(indptr, dtype=np.int64)
    n = len(indptr) - 1
    sortie = np.full(n, np.nan, dtype=np.float32)
    for debut in range(0, n, lot):
        fin = min(debut + lot, n)
        a, b = int(indptr[debut]), int(indptr[fin])
        if a == b:
            continue
        v = valeurs[np.asarray(indices[a:b])].astype(np.float32)
        ligne = np.repeat(np.arange(debut, fin), np.diff(indptr[debut : fin + 1]))
        ok = np.isfinite(v)
        v, ligne = v[ok], ligne[ok]
        if not len(v):
            continue
        ordre = np.lexsort((v, ligne))
        v, ligne = v[ordre], ligne[ordre]
        lignes, depart, nombre = np.unique(ligne, return_index=True, return_counts=True)
        bas = v[depart + (nombre - 1) // 2]
        haut = v[depart + nombre // 2]
        sortie[lignes] = (bas + haut) / 2
    return sortie


def epoque_simple(indptr, indices, titres, album, artiste, n_morceaux: int) -> np.ndarray:
    """Époque de chaque morceau, calculée sur la vue seule (repli quand la colonne officielle
    `epoque_*` manque) : date moyenne des playlists datées par leur titre qui le contiennent
    (`signaux.indice_brut`), rétrécie vers la date des autres morceaux de l'album, sinon de
    l'artiste (poids 3, comme `banc.signaux`). NaN si rien ne la donne."""
    from banc import signaux

    dates = np.array([signaux.date_du_titre(t) for t in titres], dtype=np.float32)
    e1, c = signaux.indice_brut(np.asarray(indptr), np.asarray(indices), dates, n_morceaux)
    a_priori = signaux._secours_par_groupe(np.asarray(album), e1, c)
    par_artiste = signaux._secours_par_groupe(np.asarray(artiste), e1, c)
    a_priori = np.where(np.isfinite(a_priori), a_priori, par_artiste)
    poids = signaux.POIDS_A_PRIORI
    avec = c > 0
    sortie = np.where(avec, e1, a_priori).astype(np.float32)
    deux = avec & np.isfinite(a_priori)
    sortie[deux] = (c[deux] * e1[deux] + poids * a_priori[deux]) / (c[deux] + poids)
    return sortie


def case_annee(epoque: np.ndarray) -> np.ndarray:
    """Case d'année (0 = 1950 ... 76 = 2026 ; N_ANS - 1 = inconnue)."""
    epoque = np.asarray(epoque, dtype=np.float64)
    case = np.clip(np.floor(np.nan_to_num(epoque, nan=0.0)), AN_MIN, AN_MAX) - AN_MIN
    return np.where(np.isfinite(epoque), case, N_ANS - 1).astype(np.int16)


# --------------------------------------------------------------------------------------
# Marché et type des playlists de la vue
# --------------------------------------------------------------------------------------


def codes_titres(titres) -> tuple[np.ndarray, list[str]]:
    """Titre canonique de chaque playlist (code -1 = pas de titre ou titre caché)."""
    return familles.coder_titres(titres)


def types_des_codes(noms: list[str]) -> np.ndarray:
    """Indice dans TYPES du type de chaque titre canonique."""
    return np.array([TYPES.index(types.type_du_titre(n)[0]) for n in noms], dtype=np.int8)


def type_de_titre(titre: str | None) -> int:
    canon = normaliser.canonique(titre) if titre else ""
    return TYPES.index(types.type_du_titre(canon)[0])


def marches_de_la_vue(indptr, indices, codes, noms, n_morceaux: int, confiance: float = 0.5):
    """`(parts_morceaux, marche_playlist)` : parts de marché de chaque morceau (float16) et
    marché de chaque playlist de la vue (indice dans `marche.MARCHES`, -1 si incertain)."""
    g = familles.Grille(noms, {n: i for i, n in enumerate(noms)}, codes,
                        np.zeros(len(noms), np.int32), None,
                        np.arange(len(noms), dtype=np.int32))  # fmt: skip
    vue = familles.Vue(indptr, indices, np.full(len(codes), None, dtype=object), n_morceaux)
    parts_morceaux, parts_playlists = ma.propager(vue, ma.marche_des_graines(g))
    marche = parts_playlists.argmax(axis=1).astype(np.int8)
    marche[(parts_playlists.max(axis=1) < confiance) | (np.diff(indptr) == 0)] = JOKER
    return parts_morceaux.astype(np.float16), marche


def par_titre(codes: np.ndarray, valeurs: np.ndarray, n_noms: int, minimum: int, mode: str):
    """Par titre canonique : marché majoritaire (`mode="marche"`, -1 si moins de `minimum`
    playlists classées) ou époque médiane (`mode="epoque"`, NaN sous le minimum)."""
    garde = codes >= 0
    if mode == "marche":
        garde &= valeurs >= 0
        k = len(ma.MARCHES)
        cpt = np.bincount(codes[garde].astype(np.int64) * k + valeurs[garde], minlength=n_noms * k)
        cpt = cpt.reshape(n_noms, k)
        sortie = cpt.argmax(axis=1).astype(np.int8)
        sortie[cpt.sum(axis=1) < minimum] = JOKER
        return sortie
    garde &= np.isfinite(valeurs)
    sortie = np.full(n_noms, np.nan, dtype=np.float32)
    nombre = np.bincount(codes[garde], minlength=n_noms)
    if garde.any():
        c, v = codes[garde], valeurs[garde]
        ordre = np.lexsort((v, c))
        c, v = c[ordre], v[ordre]
        pos = np.concatenate([[0], np.cumsum(nombre)])
        assez = np.flatnonzero(nombre >= max(minimum, 1))
        sortie[assez] = (v[pos[assez] + (nombre[assez] - 1) // 2]
                         + v[pos[assez] + nombre[assez] // 2]) / 2  # fmt: skip
    return sortie


# --------------------------------------------------------------------------------------
# Comptes par cellule (marché, type, année)
# --------------------------------------------------------------------------------------


def n_cellules() -> int:
    return (len(ma.MARCHES) + 1) * len(TYPES) * N_ANS


def cellule(marche, type_, case) -> np.ndarray:
    """Numéro de cellule ; le marché -1 (incertain) a sa propre ligne (la première)."""
    m = np.asarray(marche, dtype=np.int64) + 1
    return (m * len(TYPES) + np.asarray(type_, dtype=np.int64)) * N_ANS + np.asarray(case)


@dataclass
class Comptes:
    """`matrice[cellule, morceau]` = playlists de la cellule qui contiennent le morceau ;
    `taille[cellule]` = playlists non vides de la cellule."""

    matrice: sparse.csr_matrix
    taille: np.ndarray
    _memoire: dict = field(default_factory=dict, repr=False)

    def cohorte(self, marche: int, type_: int, an_bas: int | None, an_haut: int | None,
                reserve: int):  # fmt: skip
        """`(morceaux, parts, taille)` : les `reserve` morceaux les plus fréquents de la
        cohorte (jokers : -1 pour le marché et le type, None pour l'époque), triés par part
        décroissante puis entier croissant."""
        cle = (marche, type_, an_bas, an_haut, reserve)
        if cle in self._memoire:
            return self._memoire[cle]
        nm, nt = len(ma.MARCHES) + 1, len(TYPES)
        ms = np.arange(nm) if marche == JOKER else np.array([marche + 1])
        ts = np.arange(nt) if type_ == JOKER else np.array([type_])
        if an_bas is None:
            cs = np.arange(N_ANS)
        else:
            cs = np.arange(max(an_bas, AN_MIN), min(an_haut, AN_MAX) + 1) - AN_MIN
        lignes = ((ms[:, None, None] * nt + ts[None, :, None]) * N_ANS
                  + cs[None, None, :]).ravel()  # fmt: skip
        taille = int(self.taille[lignes].sum())
        if taille == 0:
            resultat = (np.zeros(0, np.int32), np.zeros(0, np.float32), 0)
        else:
            sous = self.matrice[lignes]
            uniques, inverse = np.unique(sous.indices, return_inverse=True)
            somme = np.bincount(inverse, weights=sous.data)
            k = min(reserve, len(uniques))
            tete = np.argpartition(-somme, k - 1)[:k] if k < len(uniques) else np.arange(k)
            tete = tete[np.lexsort((uniques[tete], -somme[tete]))]
            resultat = (uniques[tete].astype(np.int32), (somme[tete] / taille).astype(np.float32),
                        taille)  # fmt: skip
        self._memoire[cle] = resultat
        return resultat


def compter_cellules(indptr, indices, cellules: np.ndarray, n_morceaux: int,
                     lot: int = LOT) -> Comptes:  # fmt: skip
    """Comptes par cellule ; `cellules[p]` = cellule de la playlist p de la vue (-1 = ignorée)."""
    indptr = np.asarray(indptr, dtype=np.int64)
    n, nc = len(indptr) - 1, n_cellules()
    longueurs = np.diff(indptr)
    garde_p = (cellules >= 0) & (longueurs > 0)
    taille = np.bincount(cellules[garde_p], minlength=nc).astype(np.int64)
    total = sparse.csr_matrix((nc, n_morceaux), dtype=np.float32)
    for debut in range(0, n, lot):
        fin = min(debut + lot, n)
        a, b = int(indptr[debut]), int(indptr[fin])
        if a == b:
            continue
        lignes = np.repeat(cellules[debut:fin], longueurs[debut:fin])
        colonnes = np.asarray(indices[a:b])
        ok = lignes >= 0
        if not ok.any():
            continue
        uns = np.ones(int(ok.sum()), dtype=np.float32)
        tranche = sparse.coo_matrix((uns, (lignes[ok], colonnes[ok])), shape=(nc, n_morceaux))
        total = total + tranche.tocsr()
    total.sum_duplicates()
    total.sort_indices()
    return Comptes(total, taille)


# --------------------------------------------------------------------------------------
# Clés des playlists à compléter
# --------------------------------------------------------------------------------------


@dataclass
class Cles:
    marche: np.ndarray  # int8, -1 = inconnu (joker)
    type_: np.ndarray  # int8, -1 = joker
    epoque: np.ndarray  # float32, NaN = inconnue (joker)
    origine_marche: np.ndarray  # "visibles", "titre", "aucune"
    origine_epoque: np.ndarray  # "visibles", "date_du_titre", "titre", "aucune"


def cles_cibles(visibles_indptr, visibles_indices, titres, parts_morceaux, epoque_morceau,
                marche_par_titre: dict, epoque_par_titre: dict,
                r: Reglages) -> Cles:  # fmt: skip
    """Marché, type et époque de chaque playlist à compléter, d'après ses seuls visibles et
    son titre (et les tables par titre canonique, calculées sur la vue)."""
    from banc import signaux

    n = len(visibles_indptr) - 1
    marche = np.full(n, JOKER, dtype=np.int8)
    type_ = np.full(n, JOKER, dtype=np.int8)
    epoque = np.full(n, np.nan, dtype=np.float32)
    o_m = np.full(n, "aucune", dtype=object)
    o_e = np.full(n, "aucune", dtype=object)
    epoque_vis = medianes_par_ligne(visibles_indptr, visibles_indices, epoque_morceau)
    jokers = {TYPES.index(t) for t in r.types_jokers}
    for i in range(n):
        vus = visibles_indices[visibles_indptr[i] : visibles_indptr[i + 1]]
        titre = titres[i]
        canon = normaliser.canonique(titre) if titre else ""
        if len(vus):
            parts = parts_morceaux[vus].astype(np.float32).mean(axis=0)
            if parts.max() >= r.confiance_marche * max(float(parts.sum()), 1e-9):
                marche[i], o_m[i] = int(parts.argmax()), "visibles"
        if marche[i] == JOKER and canon in marche_par_titre:
            marche[i], o_m[i] = marche_par_titre[canon], "titre"
        t = TYPES.index(types.type_du_titre(canon)[0])
        type_[i] = JOKER if t in jokers else t
        if np.isfinite(epoque_vis[i]):
            epoque[i], o_e[i] = epoque_vis[i], "visibles"
        elif titre and signaux.date_du_titre(titre) > 0:
            epoque[i], o_e[i] = signaux.date_du_titre(titre), "date_du_titre"
        elif canon in epoque_par_titre:
            epoque[i], o_e[i] = epoque_par_titre[canon], "titre"
    return Cles(marche, type_, epoque, o_m, o_e)


# --------------------------------------------------------------------------------------
# Les candidats
# --------------------------------------------------------------------------------------


def candidats_cohorte(comptes: Comptes, cles: Cles, visibles_indptr, visibles_indices,
                      r: Reglages, exclure: dict | None = None):  # fmt: skip
    """`(playlist_idx, track_idx, score, niveau)` : au plus `n_max` morceaux par playlist.

    `exclure[i]` : ensemble (ou tableau) de morceaux à ne pas proposer à la playlist i.
    `niveau[i]` (un par playlist) : indice du premier niveau de cohorte retenu, -1 si aucun.
    """
    n = len(visibles_indptr) - 1
    nb_niv = len(r.niveaux)
    sorties_p, sorties_t, sorties_s = [], [], []
    niveau_retenu = np.full(n, -1, dtype=np.int8)
    for i in range(n):
        interdits = set(visibles_indices[visibles_indptr[i] : visibles_indptr[i + 1]].tolist())
        if exclure is not None and i in exclure:
            interdits.update(np.asarray(list(exclure[i])).tolist())
        pris: list[np.ndarray] = []
        scores: list[np.ndarray] = []
        deja: set = set()
        reste = r.n_max
        commence = False
        for k, (garde_m, garde_t, demi) in enumerate(r.niveaux):
            m = int(cles.marche[i]) if garde_m else JOKER
            t = int(cles.type_[i]) if garde_t else JOKER
            e = cles.epoque[i]
            if demi is None or not np.isfinite(e):
                bas = haut = None
            else:
                bas, haut = int(np.floor(e - demi)), int(np.floor(e + demi))
            morceaux, parts, taille = comptes.cohorte(m, t, bas, haut, r.reserve)
            if taille < r.min_playlists and k < nb_niv - 1:
                continue
            if not commence:
                niveau_retenu[i] = k
                commence = True
            ok = np.array([x not in interdits and x not in deja for x in morceaux.tolist()],
                          dtype=bool)  # fmt: skip
            morceaux, parts = morceaux[ok][:reste], parts[ok][:reste]
            pris.append(morceaux)
            scores.append((nb_niv - k) + parts)  # le niveau d'abord, la part ensuite
            deja.update(morceaux.tolist())
            reste -= len(morceaux)
            if reste <= 0 or not r.completer:
                break
        if pris:
            m = np.concatenate(pris)
            sorties_p.append(np.full(len(m), i, dtype=np.int32))
            sorties_t.append(m)
            sorties_s.append(np.concatenate(scores).astype(np.float32))
    if not sorties_p:
        vide = np.zeros(0, np.int32)
        return vide, vide, np.zeros(0, np.float32), niveau_retenu
    return (np.concatenate(sorties_p), np.concatenate(sorties_t), np.concatenate(sorties_s),
            niveau_retenu)  # fmt: skip


@dataclass
class Modele:
    """Tout ce qui se calcule une fois par vue : comptes par cellule et tables par titre."""

    comptes: Comptes
    parts_morceaux: np.ndarray
    epoque_morceau: np.ndarray
    marche_par_titre: dict
    epoque_par_titre: dict
    bilan: dict


def construire(indptr, indices, titres, epoque_morceau: np.ndarray, n_morceaux: int,
               r: Reglages, dire=print) -> Modele:  # fmt: skip
    """Comptes par cellule sur une vue (`titres[p]` = None si caché)."""
    codes, noms = codes_titres(titres)
    dire(f"{len(noms)} titres canoniques")
    type_vue = np.where(codes >= 0, types_des_codes(noms)[np.maximum(codes, 0)],
                        TYPES.index("sans_titre")).astype(np.int8)  # fmt: skip
    parts_morceaux, marche_vue = marches_de_la_vue(indptr, indices, codes, noms, n_morceaux,
                                                   r.confiance_marche)  # fmt: skip
    dire("marchés propagés")
    epoque_vue = medianes_par_ligne(indptr, indices, epoque_morceau)
    cellules = cellule(marche_vue, type_vue, case_annee(epoque_vue))
    comptes = compter_cellules(indptr, indices, cellules, n_morceaux)
    dire(f"comptes : {comptes.matrice.nnz} cases non nulles")
    m_t = par_titre(codes, marche_vue, len(noms), r.min_meme_titre, "marche")
    e_t = par_titre(codes, epoque_vue, len(noms), r.min_meme_titre, "epoque")
    marche_par_titre = {noms[c]: int(m_t[c]) for c in np.flatnonzero(m_t >= 0)}
    epoque_par_titre = {noms[c]: float(e_t[c]) for c in np.flatnonzero(np.isfinite(e_t))}
    bilan = {
        "playlists_vue": int(len(indptr) - 1),
        "marche_vue": {nom: int((marche_vue == k).sum()) for k, nom in enumerate([*ma.MARCHES])}
        | {"inconnu": int((marche_vue < 0).sum())},
        "epoque_vue_connue": float(np.isfinite(epoque_vue).mean()),
        "cases": int(comptes.matrice.nnz),
    }
    return Modele(comptes, parts_morceaux, epoque_morceau, marche_par_titre, epoque_par_titre,
                  bilan)  # fmt: skip


def proposer(modele: Modele, visibles_indptr, visibles_indices, titres, r: Reglages,
             exclure: dict | None = None):  # fmt: skip
    """Les candidats de toutes les playlists d'une découpe, et leurs clés."""
    cles = cles_cibles(visibles_indptr, visibles_indices, titres, modele.parts_morceaux,
                       modele.epoque_morceau, modele.marche_par_titre, modele.epoque_par_titre,
                       r)  # fmt: skip
    p, t, s, niveau = candidats_cohorte(modele.comptes, cles, visibles_indptr, visibles_indices,
                                        r, exclure)  # fmt: skip
    return p, t, s, niveau, cles
