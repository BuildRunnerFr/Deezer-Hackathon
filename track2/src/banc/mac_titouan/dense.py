"""Colonnes denses (ORDRE 28) : score EASE continu et colonnes iALS sur des couples donnés.

Un « couple » = (playlist_idx, track_idx) proposé par l'union des sources ; l'arbitre (le
modèle qui reclasse) lit une valeur par couple. Toutes les colonnes sont DENSES : aucune
valeur manquante, 0 par convention quand l'information n'existe pas (voir chaque fonction).

Colonnes iALS (facteurs u_p de la playlist, v_c du morceau, 128 nombres chacun) :
- `als_dot` = ⟨u_p, v_c⟩ ; `als_cos` = als_dot / (‖u_p‖·‖v_c‖ + 1e-8) ;
- `als_rang_liste` = rang de als_dot parmi les couples de la playlist (1 = meilleur, égalités
  départagées par l'ordre du fichier) ;
- `als_max_vis` = max_k ⟨v_k, v_c⟩ sur les visibles k qui ont un facteur ;
- `als_fin_vis` = Σ_k w_k ⟨v_k, v_c⟩ / Σ_k w_k, w_k = 0,8^(L−k), k = position du visible
  (1 à L, L = nombre de visibles), somme sur les visibles qui ont un facteur.
Un candidat sans facteur reçoit 0 partout (sauf le rang) ; un visible sans facteur est ignoré ;
une playlist sans visible factorisé reçoit 0 dans les deux colonnes `_vis`.

Score EASE : score(j) = -(Σ_{i visibles de tête} P[i, j]) / P[j, j] (voir `ease.py`),
P = (G + λI)⁻¹ ; 0 pour un candidat hors tête ou une playlist sans visible de tête.
"""

import numpy as np

from banc.mac_titouan import ease

DECROISSANCE = 0.8
COLONNES_ALS = ("als_dot", "als_cos", "als_rang_liste", "als_max_vis", "als_fin_vis")


def bornes(playlist_idx: np.ndarray) -> np.ndarray:
    """Débuts des groupes d'une colonne triée (dernier élément = longueur)."""
    p = np.asarray(playlist_idx)
    if len(p) and np.any(np.diff(p) < 0):
        raise ValueError("couples non triés par playlist")
    coupures = np.flatnonzero(np.diff(p)) + 1
    return np.concatenate([[0], coupures, [len(p)]]).astype(np.int64)


def rang_dans_groupe(playlist_idx: np.ndarray, valeur: np.ndarray) -> np.ndarray:
    """Rang (1 = plus grande valeur) dans chaque playlist ; égalité -> ordre du fichier."""
    p = np.asarray(playlist_idx, dtype=np.int64)
    ordre = np.lexsort((np.arange(len(p)), -np.asarray(valeur, dtype=np.float64), p))
    debut_groupe = np.searchsorted(p[ordre], p[ordre], side="left")
    rang = np.empty(len(p), dtype=np.int32)
    rang[ordre] = np.arange(len(p)) - debut_groupe + 1
    return rang


def colonnes_als(
    playlist_idx,
    track_idx,
    U: np.ndarray,
    V: np.ndarray,
    position: np.ndarray,
    vis_indptr,
    vis_indices,
    journal=None,
    tous_les: int = 1000,
) -> dict:
    """Les 5 colonnes iALS pour des couples triés par playlist.

    `U[i]` facteur de la playlist i (ligne nulle = inconnue), `V[position[t]]` facteur du
    morceau t (`position[t] = -1` ou t hors de `position` : sans facteur). Calcul en float32,
    une playlist à la fois (mémoire ~ candidats × visibles)."""
    p = np.asarray(playlist_idx, dtype=np.int64)
    t = np.asarray(track_idx, dtype=np.int64)
    vis_indptr = np.asarray(vis_indptr, dtype=np.int64)
    vis_indices = np.asarray(vis_indices, dtype=np.int64)
    n = len(p)
    pos_c = np.full(n, -1, dtype=np.int64)
    dedans = t < len(position)
    pos_c[dedans] = position[t[dedans]]
    dot = np.zeros(n, np.float32)
    cos = np.zeros(n, np.float32)
    mx = np.zeros(n, np.float32)
    fin = np.zeros(n, np.float32)
    b = bornes(p)
    for g in range(len(b) - 1):
        a, z = b[g], b[g + 1]
        pl_ = int(p[a])
        ok = pos_c[a:z] >= 0
        if not ok.any():
            continue
        idx = np.flatnonzero(ok) + a
        vc = np.asarray(V[pos_c[idx]], dtype=np.float32)
        u = np.asarray(U[pl_], dtype=np.float32)
        d = vc @ u
        dot[idx] = d
        cos[idx] = d / (np.linalg.norm(vc, axis=1) * np.linalg.norm(u) + 1e-8)
        vis = vis_indices[vis_indptr[pl_] : vis_indptr[pl_ + 1]]
        L = len(vis)
        if L:
            pv = np.full(L, -1, dtype=np.int64)
            dv = vis < len(position)
            pv[dv] = position[vis[dv]]
            garde = pv >= 0
            if garde.any():
                k = np.flatnonzero(garde) + 1  # positions 1..L des visibles factorisés
                w = DECROISSANCE ** (L - k).astype(np.float64)
                vv = np.asarray(V[pv[garde]], dtype=np.float32)
                s = vc @ vv.T  # candidats × visibles
                mx[idx] = s.max(axis=1)
                fin[idx] = (s.astype(np.float64) @ w / w.sum()).astype(np.float32)
        if journal and (g + 1) % tous_les == 0:
            journal(f"als : {g + 1}/{len(b) - 1} playlists")
    return {
        "als_dot": dot,
        "als_cos": cos,
        "als_rang_liste": rang_dans_groupe(p, dot),
        "als_max_vis": mx,
        "als_fin_vis": fin,
    }


def score_ease_couples(
    P: np.ndarray,
    playlist_idx,
    track_idx,
    vis_indptr,
    vis_indices,
    pos: np.ndarray,
    paquet: int = 500,
    journal=None,
) -> np.ndarray:
    """Score EASE continu pour chaque couple (0 hors tête ou sans visible de tête).

    Couples triés par playlist. Un candidat qui est aussi visible reçoit la valeur des poids B
    (diagonale nulle), c'est-à-dire la formule + 1. Mémoire : paquet × n float32."""
    n = P.shape[0]
    p = np.asarray(playlist_idx, dtype=np.int64)
    t = np.asarray(track_idx, dtype=np.int64)
    moins_inv_diag = (-1.0 / np.diag(P)).astype(np.float32)
    x = ease.restreindre(vis_indptr, vis_indices, pos, n)
    pc = np.full(len(t), -1, dtype=np.int64)
    dedans = t < len(pos)
    pc[dedans] = pos[t[dedans]]
    sortie = np.zeros(len(p), np.float32)
    n_pl = x.shape[0]
    for debut in range(0, n_pl, paquet):
        fin = min(n_pl, debut + paquet)
        a, z = np.searchsorted(p, [debut, fin])
        if a == z:
            continue
        xb = x[debut:fin]
        s = np.asarray(xb @ P, dtype=np.float32)
        s *= moins_inv_diag
        lp, lc = p[a:z] - debut, pc[a:z]
        garde = lc >= 0
        val = np.zeros(z - a, np.float32)
        val[garde] = s[lp[garde], lc[garde]]
        # candidat visible : retirer le terme i = j (P[j,j] / -P[j,j] = -1)
        vis_b = np.asarray(xb[lp[garde], lc[garde]]).ravel() > 0
        sel = np.flatnonzero(garde)[vis_b]
        val[sel] += 1.0
        # playlist sans visible de tête : 0 (la ligne de s est déjà nulle)
        sortie[a:z] = val
        if journal:
            journal(f"ease couples : playlists {fin}/{n_pl}")
    return sortie
