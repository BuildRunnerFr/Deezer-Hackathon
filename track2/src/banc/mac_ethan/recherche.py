"""Source `vecteurs_propages` : centre(s) de la playlist, puis ses plus proches morceaux sur
tout le catalogue à vecteur (connus + propagés, `propagation`), recherche exacte.

Score d'un candidat = cosinus(centre, morceau) + beta × log(1 + fréquence dans la vue). La
recherche tourne sur la carte Apple (`mps`) en 16 bits, par tranches de 65 536 morceaux :
`topk` sur une ligne de 8 M valeurs y coûte trop de mémoire, on garde donc les k meilleurs de
chaque tranche puis les k meilleurs de leur réunion (même résultat qu'en une fois).
"""

from __future__ import annotations

import numpy as np

TRANCHE = 65_536


def appareil():
    import torch

    return torch.device("mps" if torch.backends.mps.is_available() else "cpu")


class Catalogue:
    """Les morceaux à vecteur d'une vue, posés sur la carte (16 bits, norme 1)."""

    def __init__(self, vecteurs: np.ndarray, frequence: np.ndarray, beta: float = 0.0):
        import torch

        self.dev = appareil()
        norme = np.zeros(len(vecteurs), dtype=np.float32)
        pas = 1_000_000
        for d in range(0, len(vecteurs), pas):
            norme[d : d + pas] = np.linalg.norm(
                np.asarray(vecteurs[d : d + pas], np.float32), axis=1
            )
        # Règle anti-fuite (alerte du 28 nov., 17 h 17) : seuls les morceaux présents dans la vue
        # (compte >= 1) sont proposables ; un morceau absent de la vue de validation n'existe
        # que parce qu'il est caché dans une playlist masquée.
        self.ids = np.flatnonzero((norme > 0.5) & (frequence > 0)).astype(np.int64)
        self.vecteurs = vecteurs  # (n_morceaux, 128) float16, mappé
        self.c = torch.empty(
            (len(self.ids), vecteurs.shape[1]), dtype=torch.float16, device=self.dev
        )
        for d in range(0, len(self.ids), pas):
            bloc = np.asarray(vecteurs[self.ids[d : d + pas]], dtype=np.float16)
            self.c[d : d + pas] = torch.from_numpy(bloc).to(self.dev)
        self.log_freq = torch.from_numpy(np.log1p(frequence[self.ids]).astype(np.float32)).to(
            self.dev
        )
        self.beta = beta

    @classmethod
    def depuis_tenseur(cls, c, ids: np.ndarray, frequence: np.ndarray, beta: float = 0.0):
        """Catalogue déjà calculé sur la carte (`c` : (len(ids), d) float16)."""
        import torch

        self = cls.__new__(cls)
        garde = frequence[ids] > 0  # même règle anti-fuite que `__init__`
        if not garde.all():
            c = c[torch.from_numpy(garde).to(c.device)]
            ids = ids[garde]
        self.dev, self.c, self.ids, self.vecteurs, self.beta = c.device, c, ids, None, beta
        self.log_freq = torch.from_numpy(np.log1p(frequence[ids]).astype(np.float32)).to(c.device)
        return self

    def chercher(self, requetes: np.ndarray, k: int, beta: float | None = None, lot: int = 256):
        """Les `k` meilleurs morceaux de chaque requête : (scores float32, entiers de morceau)."""
        import torch

        beta = self.beta if beta is None else beta
        biais = (beta * self.log_freq).to(torch.float16) if beta else None
        n = len(requetes)
        scores = np.empty((n, k), dtype=np.float32)
        morceaux = np.empty((n, k), dtype=np.int64)
        for a in range(0, n, lot):
            q = torch.from_numpy(np.asarray(requetes[a : a + lot], np.float16)).to(self.dev)
            vs, js = [], []
            for d in range(0, self.c.shape[0], TRANCHE):
                s = q @ self.c[d : d + TRANCHE].T
                if biais is not None:
                    s += biais[d : d + TRANCHE]
                v, j = torch.topk(s, min(k, s.shape[1]), dim=1)
                vs.append(v)
                js.append(j + d)
            v = torch.cat(vs, 1).float()
            j = torch.cat(js, 1)
            v, pos = torch.topk(v, k, dim=1)
            j = torch.gather(j, 1, pos)
            scores[a : a + lot] = v.cpu().numpy()
            morceaux[a : a + lot] = self.ids[j.cpu().numpy()]
        return scores, morceaux


def vecteurs_unitaires(vecteurs, morceaux) -> np.ndarray:
    v = np.asarray(vecteurs[np.asarray(morceaux)], dtype=np.float32)
    return v


def centres(vecteurs, indptr, indices, frequence=None, mode: str = "moyenne") -> np.ndarray:
    """Un centre par playlist (norme 1, ligne nulle si aucun morceau visible n'a de vecteur).

    `moyenne` : moyenne des vecteurs visibles ; `rarete` : poids 1 / log(2 + fréquence), les
    graines rares pèsent plus ; `fin` : poids croissant avec la position (les derniers morceaux
    fournis comptent double)."""
    v = vecteurs_unitaires(vecteurs, indices)
    if mode == "moyenne":
        w = np.ones(len(indices), dtype=np.float32)
    elif mode == "rarete":
        w = (1.0 / np.log(2.0 + frequence[np.asarray(indices)])).astype(np.float32)
    elif mode == "fin":
        tailles = np.diff(indptr)
        rang = np.arange(len(indices)) - np.repeat(np.asarray(indptr[:-1]), tailles)
        w = (1.0 + rang / np.maximum(np.repeat(tailles, tailles) - 1, 1)).astype(np.float32)
    else:
        raise ValueError(mode)
    lignes = np.repeat(np.arange(len(indptr) - 1), np.diff(indptr))
    c = np.zeros((len(indptr) - 1, v.shape[1]), dtype=np.float32)
    np.add.at(c, lignes, v * w[:, None])
    c /= np.maximum(np.linalg.norm(c, axis=1), 1e-12)[:, None]
    return c


def deux_centres(
    vecteurs,
    indptr,
    indices,
    min_visibles: int = 8,
    iterations: int = 10,
    seuil: float = 0.85,
    graine: int = 0,
):
    """K-moyennes sphériques à deux centres pour les playlists d'au moins `min_visibles`
    morceaux à vecteur. Renvoie (centre1, centre2, a_deux) ; `a_deux` faux quand les deux
    centres sont proches (cosinus > `seuil`) : la playlist n'a qu'un style."""
    c1 = centres(vecteurs, indptr, indices)
    c2 = c1.copy()
    a_deux = np.zeros(len(indptr) - 1, dtype=bool)
    rng = np.random.default_rng(graine)
    for i in range(len(indptr) - 1):
        m = np.asarray(indices[indptr[i] : indptr[i + 1]])
        v = vecteurs_unitaires(vecteurs, m)
        v = v[np.linalg.norm(v, axis=1) > 0.5]
        if len(v) < min_visibles:
            continue
        # départ : un point au hasard et le plus éloigné de lui
        a = v[rng.integers(len(v))]
        b = v[np.argmin(v @ a)]
        centre = np.stack([a, b])
        for _ in range(iterations):
            groupe = np.argmax(v @ centre.T, axis=1)
            if groupe.min() == groupe.max():
                break
            for g in (0, 1):
                s = v[groupe == g].sum(axis=0)
                centre[g] = s / max(np.linalg.norm(s), 1e-12)
        if groupe.min() == groupe.max() or float(centre[0] @ centre[1]) > seuil:
            continue
        # chaque style doit peser au moins un quart de la playlist
        if min((groupe == 0).mean(), (groupe == 1).mean()) < 0.25:
            continue
        c1[i], c2[i] = centre
        a_deux[i] = True
    return c1, c2, a_deux


def k_centres(
    vecteurs,
    indptr,
    indices,
    k: int = 3,
    min_visibles: int = 10,
    part_min: float = 0.15,
    iterations: int = 10,
    graine: int = 0,
):
    """K-moyennes sphériques à `k` centres pour les playlists d'au moins `min_visibles`
    morceaux à vecteur. Rend (centres (k, n, 128), parts (k, n)) ; part 0 = centre absent
    (playlist trop courte, ou groupe de moins de `part_min` des morceaux)."""
    n = len(indptr) - 1
    sortie = np.zeros((k, n, 128), dtype=np.float32)
    parts = np.zeros((k, n), dtype=np.float32)
    rng = np.random.default_rng(graine)
    for i in range(n):
        m = np.asarray(indices[indptr[i] : indptr[i + 1]])
        v = vecteurs_unitaires(vecteurs, m)
        v = v[np.linalg.norm(v, axis=1) > 0.5]
        if len(v) < min_visibles:
            continue
        centre = [v[rng.integers(len(v))]]
        while len(centre) < k:  # le plus éloigné des centres déjà pris
            centre.append(v[np.argmin((v @ np.stack(centre).T).max(axis=1))])
        centre = np.stack(centre)
        for _ in range(iterations):
            groupe = np.argmax(v @ centre.T, axis=1)
            for g in range(k):
                s = v[groupe == g].sum(axis=0)
                if np.linalg.norm(s) > 0:
                    centre[g] = s / np.linalg.norm(s)
        part = np.bincount(groupe, minlength=k) / len(v)
        garder = part >= part_min
        sortie[garder, i] = centre[garder]
        parts[garder, i] = part[garder]
    return sortie, parts


def triplets(scores, morceaux, garder=None):
    """(playlist_idx, track_idx, score) à plat ; `garder` : masque des playlists servies."""
    n, k = scores.shape
    p = np.repeat(np.arange(n, dtype=np.int32), k)
    s = scores.ravel()
    t = morceaux.ravel()
    if garder is not None:
        choix = np.repeat(garder, k)
        p, t, s = p[choix], t[choix], s[choix]
    return p, t, s
