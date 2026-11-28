"""ORDRE 18 : source `paroles` (vecteurs de paroles, encodés en local).

Chaque morceau qui a un extrait de paroles (`lyrics_extract`, 500 caractères au plus) reçoit un
vecteur de phrase (« embedding » : une liste de 384 nombres qui résume le sens du texte), calculé
sur la machine par un petit modèle multilingue. Deux paroles proches en sens ont des vecteurs
proches (cosinus élevé).

Source : pour une playlist, le « profil » est la moyenne normalisée des vecteurs de ses morceaux
visibles qui ont des paroles ; les candidats sont les 300 morceaux autorisés dont le vecteur est
le plus proche du profil (cosinus), jamais un visible. Sans visible à paroles : aucun candidat.

Les fonctions ne dépendent pas du modèle : `encodeur` est n'importe quelle fonction
`list[str] -> np.ndarray` (les tests passent un encodeur factice).
"""

from pathlib import Path

import numpy as np


def selection(entiers: np.ndarray, textes, comptes: np.ndarray, seuil: int):
    """Morceaux à encoder : entier connu, texte non vide, compte de la vue >= `seuil`.

    Rend `(morceaux, textes)` triés par entier croissant (un morceau une seule fois)."""
    entiers = np.asarray(entiers, dtype=np.int64)
    textes = np.asarray(textes, dtype=object)
    garde = (entiers >= 0) & (entiers < len(comptes))
    garde &= np.array([isinstance(t, str) and len(t.strip()) > 0 for t in textes], dtype=bool)
    garde[garde] &= np.asarray(comptes)[entiers[garde]] >= seuil
    m, t = entiers[garde], textes[garde]
    m, premiers = np.unique(m, return_index=True)
    return m, list(t[premiers])


def normaliser_lignes(x: np.ndarray) -> np.ndarray:
    x = np.asarray(x, dtype=np.float32)
    n = np.linalg.norm(x, axis=1, keepdims=True)
    return x / np.maximum(n, 1e-12)


def encoder_par_tranches(
    textes, encodeur, dossier: Path, tranche: int = 50_000, journal=None, apres=None
):
    """Encode `textes` par tranches de `tranche`, chaque tranche sauvée dans
    `dossier/tranche_XXXX.npy` (float16, lignes normalisées). Une tranche déjà sur le disque, de
    la bonne longueur, n'est pas recalculée (reprise après arrêt). Rend la matrice complète.
    `apres(fin, tranches)` est appelé après chaque tranche (calculée ou relue) avec la liste
    des tranches prêtes (`fin` vecteurs) : on y glisse une mesure intermédiaire."""
    dossier = Path(dossier)
    dossier.mkdir(parents=True, exist_ok=True)
    morceaux = []
    for k, debut in enumerate(range(0, len(textes), tranche)):
        fin = min(len(textes), debut + tranche)
        chemin = dossier / f"tranche_{k:04d}.npy"
        if chemin.exists():
            v = np.load(chemin)
            if len(v) == fin - debut:
                morceaux.append(v)
                if apres:
                    apres(fin, morceaux)
                continue
        v = normaliser_lignes(encodeur(list(textes[debut:fin]))).astype(np.float16)
        provisoire = chemin.with_suffix(".tmp.npy")
        np.save(provisoire, v)
        provisoire.replace(chemin)
        morceaux.append(v)
        if journal:
            journal(f"tranche {k} écrite : {fin}/{len(textes)} textes")
        if apres:
            apres(fin, morceaux)
    if not morceaux:
        return np.zeros((0, 0), dtype=np.float16)
    return np.concatenate(morceaux)


def position(morceaux: np.ndarray, n_morceaux: int) -> np.ndarray:
    """`pos[morceau]` = sa ligne dans la matrice des vecteurs, -1 s'il n'est pas encodé."""
    pos = np.full(n_morceaux, -1, dtype=np.int64)
    pos[np.asarray(morceaux, dtype=np.int64)] = np.arange(len(morceaux))
    return pos


def profils(vis_indptr, vis_indices, pos: np.ndarray, vecteurs: np.ndarray):
    """Profil de chaque playlist = moyenne normalisée des vecteurs de ses visibles encodés.

    Rend `(profils float32 (n, d), a_profil bool (n,))` ; ligne nulle sans visible encodé."""
    vis_indptr = np.asarray(vis_indptr, dtype=np.int64)
    n = len(vis_indptr) - 1
    lig = np.repeat(np.arange(n), np.diff(vis_indptr))
    p = pos[np.asarray(vis_indices, dtype=np.int64)]
    garde = p >= 0
    somme = np.zeros((n, vecteurs.shape[1]), dtype=np.float32)
    np.add.at(somme, lig[garde], vecteurs[p[garde]].astype(np.float32))
    a_profil = np.bincount(lig[garde], minlength=n) > 0
    return normaliser_lignes(somme) * a_profil[:, None], a_profil


def voisins(
    prof: np.ndarray,
    a_profil: np.ndarray,
    vecteurs: np.ndarray,
    morceaux: np.ndarray,
    autorise: np.ndarray,
    vis_indptr,
    vis_indices,
    pos: np.ndarray,
    k: int = 300,
    lot: int = 256,
    journal=None,
):
    """Recherche exacte (produit scalaire = cosinus, vecteurs normalisés) par lots de playlists.

    `autorise[j]` : la ligne j de `vecteurs` peut être proposée. Les visibles ne sont jamais
    proposés. Rend `(playlist_idx, track_idx, score)`."""
    vis_indptr = np.asarray(vis_indptr, dtype=np.int64)
    vis_indices = np.asarray(vis_indices, dtype=np.int64)
    lignes_ok = np.flatnonzero(autorise)
    v = np.ascontiguousarray(vecteurs[lignes_ok], dtype=np.float32)
    m = np.asarray(morceaux, dtype=np.int64)[lignes_ok]
    pos_ok = np.full(len(pos), -1, dtype=np.int64)
    pos_ok[m] = np.arange(len(m))
    k = min(k, len(m))
    actives = np.flatnonzero(a_profil)
    sp, st, ss = [], [], []
    for n_lot, debut in enumerate(range(0, len(actives), lot)):
        ids = actives[debut : debut + lot]
        s = prof[ids].astype(np.float32) @ v.T
        for r, i in enumerate(ids):
            q = pos_ok[vis_indices[vis_indptr[i] : vis_indptr[i + 1]]]
            s[r, q[q >= 0]] = -np.inf
        haut = (
            np.argpartition(-s, k - 1, axis=1)[:, :k]
            if k < len(m)
            else np.tile(np.arange(len(m)), (len(ids), 1))
        )
        sc = np.take_along_axis(s, haut, axis=1)
        garde = np.isfinite(sc)
        sp.append(np.repeat(ids, haut.shape[1]).reshape(haut.shape)[garde])
        st.append(m[haut[garde]])
        ss.append(sc[garde])
        if journal and n_lot % 10 == 0:
            journal(f"recherche : {min(debut + lot, len(actives))}/{len(actives)} playlists")
    if not sp:
        vide = np.zeros(0, dtype=np.int64)
        return vide, vide, np.zeros(0, dtype=np.float32)
    return (
        np.concatenate(sp).astype(np.int64),
        np.concatenate(st).astype(np.int64),
        np.concatenate(ss).astype(np.float32),
    )


CLE = 20_000_000  # playlist * CLE + morceau : une clé unique par couple


def cles(playlist_idx, track_idx) -> np.ndarray:
    return np.asarray(playlist_idx, dtype=np.int64) * CLE + np.asarray(track_idx, dtype=np.int64)


def ventiler(masques_indptr, masques_indices, trouve_source, trouve_union, groupes, lignes):
    """Chiffres par groupe de playlists (marché, scénario...), sur les playlists `lignes`.

    `trouve_source`, `trouve_union` : booléens alignés sur les cachés (`masques_indices`).
    Rend {groupe: {playlists, caches, rappel, rappel_union, rappel_union_plus, hors_union,
    points}} ; `points` = 100 × hors_union / caches du groupe ; les rappels sont des moyennes
    par playlist (une playlist sans caché compte 0)."""
    m_indptr = np.asarray(masques_indptr, dtype=np.int64)
    n = len(m_indptr) - 1
    lig = np.repeat(np.arange(n), np.diff(m_indptr))
    taille = np.maximum(np.diff(m_indptr), 1)
    groupes = np.asarray(groupes, dtype=object)
    choisies = np.zeros(n, dtype=bool)
    choisies[np.asarray(lignes, dtype=np.int64)] = True

    def part(masque):
        return np.bincount(lig[masque], minlength=n) / taille

    p_s = part(trouve_source)
    p_u = part(trouve_union)
    p_us = part(trouve_union | trouve_source)
    nouv = trouve_source & ~trouve_union
    sortie = {}
    for g in ["TOUT", *sorted({str(x) for x in groupes[choisies]})]:
        sel = choisies if g == "TOUT" else choisies & (groupes.astype(str) == g)
        sel_c = sel[lig]
        n_c = int(sel_c.sum())
        h = int((nouv & sel_c).sum())
        sortie[g] = {
            "playlists": int(sel.sum()),
            "caches": n_c,
            "rappel": float(p_s[sel].mean()) if sel.any() else 0.0,
            "rappel_union": float(p_u[sel].mean()) if sel.any() else 0.0,
            "rappel_union_plus": float(p_us[sel].mean()) if sel.any() else 0.0,
            "hors_union": h,
            "points": 100.0 * h / max(n_c, 1),
        }
    return sortie
