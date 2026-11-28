"""Modèle à deux tours du rapport X5 (§5), sur la carte Apple (`mps`).

Tour morceau : normalise(W × vecteur Deezer gelé + résidu libre). Le vecteur gelé est celui de
`propagation` (connu ou propagé) ; le résidu n'existe que pour les morceaux vus plus de
`MIN_RESIDU` fois dans la vue (les autres vivent du seul vecteur : amorçage à froid).
Tour playlist : sac des vecteurs (tour morceau) des morceaux visibles, résumé par moyenne et par
une attention apprise, plus un jeton titre (trigrammes de caractères hachés + titre entier
haché), puis un petit réseau et une normalisation.
Perte : InfoNCE découplée (chaque positif face aux seuls négatifs), négatifs = positifs des
autres playlists du lot + `n_uniformes` tirés dans le catalogue, correction logQ.

Les exemples sont tirés à chaque pas dans les playlists d'entraînement, coupées selon les six
scénarios du test (10/10/10/10/50/10) et la règle 20 / 35 du banc.
"""

from __future__ import annotations

import math
import time
import zlib
from dataclasses import asdict, dataclass

import numpy as np

SCENARIOS = ("titre_seul", "titre_1", "5_morceaux", "10_morceaux", "titre_10", "titre_25_hasard")
PARTS = (0.1, 0.1, 0.1, 0.1, 0.5, 0.1)
NB_VISIBLES = (0, 1, 5, 10, 10, 25)
AVEC_TITRE = (True, True, False, False, True, True)
MAX_VISIBLES = 25
MAX_TRIGRAMMES = 32
CASES_TRIGRAMMES = 262_144
CASES_TITRES = 131_072
MIN_RESIDU = 5


@dataclass
class Reglages:
    lot: int = 2048
    positifs: int = 8
    n_uniformes: int = 16_384
    temperature: float = 0.05
    lr: float = 1e-3
    lr_tables: float = 1e-2
    montee: int = 500
    pas_total: int = 13_500
    dimension: int = 128
    cachee: int = 512
    dropout: float = 0.1
    graine: int = 0
    poids_fin: float = 1.0  # > 1 : les 3 derniers morceaux visibles pèsent plus (ORDRE 29)

    def en_dict(self) -> dict:
        return asdict(self)


# --------------------------------------------------------------------------------------
# Titres : trigrammes de caractères hachés
# --------------------------------------------------------------------------------------


def _h(texte: str, cases: int) -> int:
    return 1 + zlib.crc32(texte.encode("utf-8")) % (cases - 1)  # 0 = case vide


def coder_titres(titres) -> tuple[np.ndarray, np.ndarray]:
    """(trigrammes (n, 32) int32, titre entier (n,) int32), 0 = absent. Titre None ou vide :
    tout à 0."""
    titres = list(titres)
    distincts = {t for t in titres if t}
    table = {}
    for t in distincts:
        m = f"#{t.strip().lower()}#"
        tri = sorted({_h(m[i : i + 3], CASES_TRIGRAMMES) for i in range(max(1, len(m) - 2))})
        tri = (tri + [0] * MAX_TRIGRAMMES)[:MAX_TRIGRAMMES]
        table[t] = (np.array(tri, dtype=np.int32), _h(t.strip().lower(), CASES_TITRES))
    tri = np.zeros((len(titres), MAX_TRIGRAMMES), dtype=np.int32)
    ent = np.zeros(len(titres), dtype=np.int32)
    for i, t in enumerate(titres):
        if t:
            tri[i], ent[i] = table[t]
    return tri, ent


# --------------------------------------------------------------------------------------
# Tirage des exemples
# --------------------------------------------------------------------------------------


class Tirage:
    """Tire des lots (visibles, titre, positifs) dans des playlists CSR."""

    def __init__(self, indptr, indices, lignes, tri, ent, graine=0):
        self.indptr = np.asarray(indptr, dtype=np.int64)
        self.indices = np.asarray(indices, dtype=np.int32)
        longueurs = np.diff(self.indptr)
        lignes = np.asarray(lignes)
        self.lignes = lignes[longueurs[lignes] >= 20]
        self.longues = longueurs[self.lignes] >= 35
        self.tri, self.ent = tri, ent
        self.rng = np.random.default_rng(graine)

    def lot(self, n: int, positifs: int):
        rng = self.rng
        choix = rng.integers(0, len(self.lignes), n)
        p = self.lignes[choix]
        scen = rng.choice(len(SCENARIOS), n, p=PARTS)
        scen = np.where((scen == 5) & ~self.longues[choix], 4, scen)  # 25 au hasard : >= 35
        debut = self.indptr[p]
        long = self.indptr[p + 1] - debut
        nvis = np.array(NB_VISIBLES)[scen]
        vis = np.full((n, MAX_VISIBLES), -1, dtype=np.int64)
        pos = np.empty((n, positifs), dtype=np.int64)
        # scénarios « début de playlist »
        prefixe = scen != 5
        col = np.arange(MAX_VISIBLES)
        m = prefixe[:, None] & (col[None, :] < nvis[:, None])
        vis[m] = self.indices[(debut[:, None] + col[None, :])[m]]
        reste = long - nvis
        tir = nvis[:, None] + (rng.random((n, positifs)) * reste[:, None]).astype(np.int64)
        pos[prefixe] = self.indices[(debut[:, None] + tir)[prefixe]]
        # « 25 au hasard » : 25 positions tirées (dans l'ordre), positifs parmi les autres
        for i in np.flatnonzero(~prefixe):
            ordre = rng.permutation(long[i])
            vis[i] = self.indices[debut[i] + np.sort(ordre[:25])]
            pos[i] = self.indices[debut[i] + ordre[25:][rng.integers(0, long[i] - 25, positifs)]]
        titre = np.array(AVEC_TITRE)[scen]
        tri = np.where(titre[:, None], self.tri[p], 0)
        ent = np.where(titre, self.ent[p], 0)
        return vis, tri, ent, pos, scen


# --------------------------------------------------------------------------------------
# Modèle
# --------------------------------------------------------------------------------------


def construire(gele, residu_de, n_residus: int, r: Reglages, dev):
    """Le modèle (torch.nn.Module). `gele` : tenseur (n_morceaux, 128) float16 sur `dev` ;
    `residu_de` : tenseur (n_morceaux,) int64, 0 = pas de résidu."""
    import torch
    from torch import nn
    from torch.nn import functional as F

    class DeuxTours(nn.Module):
        def __init__(self):
            super().__init__()
            d = r.dimension
            self.register_buffer("gele", gele, persistent=False)
            self.register_buffer("residu_de", residu_de, persistent=False)
            self.w = nn.Linear(128, d, bias=False)
            with torch.no_grad():
                self.w.weight.copy_(torch.eye(d, 128))
            self.residu = nn.Embedding(n_residus + 1, d, padding_idx=0)
            self.trigrammes = nn.Embedding(CASES_TRIGRAMMES, d, padding_idx=0)
            self.titres = nn.Embedding(CASES_TITRES, d, padding_idx=0)
            for e in (self.residu, self.trigrammes, self.titres):
                nn.init.zeros_(e.weight)
            self.attention = nn.Linear(d, 1)
            self.mlp = nn.Sequential(
                nn.Linear(3 * d + 1, r.cachee),
                nn.GELU(),
                nn.Dropout(r.dropout),
                nn.Linear(r.cachee, d),
            )
            self.nb_vis = nn.Embedding(MAX_VISIBLES + 1, d)
            self.biais_fin = nn.Parameter(torch.zeros(1))  # attention : bonus appris des 3 derniers
            nn.init.zeros_(self.nb_vis.weight)

        def morceaux(self, j):
            x = self.w(self.gele[j].float()) + self.residu(self.residu_de[j])
            return F.normalize(x, dim=-1)

        def tables_creuses(self):
            return [self.residu.weight, self.trigrammes.weight, self.titres.weight]

        def playlists(self, vis, tri, ent):
            masque = vis >= 0
            h = self.morceaux(vis.clamp(min=0)) * masque[..., None]
            n = masque.sum(1, keepdim=True)
            if r.poids_fin != 1.0:
                rang = torch.arange(vis.shape[1], device=vis.device)[None, :]
                fin = masque & (rang >= n - 3)  # les 3 derniers visibles (préfixe rempli à gauche)
                poids = 1.0 + (r.poids_fin - 1.0) * fin.float()
                moyenne = (h * poids[..., None]).sum(1) / (poids * masque).sum(
                    1, keepdim=True
                ).clamp(min=1)
                a = self.attention(h).squeeze(-1) + self.biais_fin * fin.float()
                a = a.masked_fill(~masque, -1e4)
            else:
                moyenne = h.sum(1) / n.clamp(min=1)
                a = self.attention(h).squeeze(-1).masked_fill(~masque, -1e4)
            w = torch.softmax(a, dim=1) * masque
            attn = (w[..., None] * h).sum(1)
            t = self.trigrammes(tri).sum(1)
            nt = (tri > 0).sum(1, keepdim=True).clamp(min=1)
            t = t / nt.sqrt() + self.titres(ent)
            a_titre = (ent > 0).float()[:, None]
            x = torch.cat([moyenne, attn, t, a_titre], dim=1)
            u = moyenne + t + self.mlp(x) + self.nb_vis(n.squeeze(1))
            return F.normalize(u, dim=-1)

    return DeuxTours().to(dev)


def masque_propres(negatifs, propres):
    """Masque (n, len(negatifs)) : vrai quand le négatif j est un des morceaux `propres[b]`
    (positifs et visibles de la playlist b, -1 = case vide). Par tri et recherche dichotomique :
    seules les égalités réelles sont matérialisées."""
    import torch

    n = propres.shape[0]
    trie, ordre = torch.sort(negatifs)
    plat = propres.reshape(-1)
    lignes = torch.arange(n, device=propres.device).repeat_interleave(propres.shape[1])
    bas = torch.searchsorted(trie, plat, right=False)
    haut = torch.searchsorted(trie, plat, right=True)
    nombre = (haut - bas) * (plat >= 0)
    total = int(nombre.sum())
    masque = torch.zeros((n, len(negatifs)), dtype=torch.bool, device=propres.device)
    if total:
        rep_lignes = torch.repeat_interleave(lignes, nombre)
        rep_bas = torch.repeat_interleave(bas, nombre)
        debut = torch.cumsum(nombre, 0) - nombre
        decalage = torch.arange(total, device=propres.device) - torch.repeat_interleave(
            debut, nombre
        )
        masque[rep_lignes, ordre[rep_bas + decalage]] = True
    return masque


def perte(modele, vis, tri, ent, pos, uniformes, log_q, r: Reglages):
    """InfoNCE découplée avec correction logQ. `log_q[j]` = log de la chance de tirer j."""
    import torch

    n, k = pos.shape
    u = modele.playlists(vis, tri, ent)  # (n, d)
    negatifs = torch.cat([pos.reshape(-1), uniformes])  # positifs du lot + uniformes
    v = modele.morceaux(negatifs)  # (n*k + U, d)
    logits = (u @ v.T) / r.temperature - log_q[negatifs][None, :]
    # retirer des négatifs les morceaux de la playlist elle-même (positifs et visibles)
    egal = masque_propres(negatifs, torch.cat([pos, vis], dim=1))
    lse_neg = torch.logsumexp(logits.masked_fill(egal, -1e9), dim=1)  # (n,)
    s_pos = torch.gather(
        logits[:, : n * k],
        1,
        (torch.arange(n, device=u.device)[:, None] * k + torch.arange(k, device=u.device)[None, :]),
    )
    pertes = -s_pos + torch.logaddexp(s_pos, lse_neg[:, None])
    return pertes.mean()


def calendrier(pas: int, r: Reglages) -> float:
    if pas < r.montee:
        return (pas + 1) / r.montee
    t = (pas - r.montee) / max(1, r.pas_total - r.montee)
    return 0.5 * (1 + math.cos(math.pi * min(1.0, t)))


def entrainer(
    modele,
    tirage: Tirage,
    catalogue_ids,
    log_q,
    r: Reglages,
    duree_max_s: float,
    rapport=None,
    dev=None,
    pas_depart: int = 0,
    optimiseurs=None,
):
    """Entraîne jusqu’à `r.pas_total` pas ou `duree_max_s` secondes.
    Rend (pas faits, optimiseurs)."""
    import torch

    creuses = {id(p) for p in modele.tables_creuses()}
    denses = [p for p in modele.parameters() if id(p) not in creuses]
    if optimiseurs is None:
        optimiseurs = (
            torch.optim.AdamW(denses, lr=r.lr, weight_decay=0.01, fused=True),
            torch.optim.Adam(modele.tables_creuses(), lr=r.lr_tables, fused=True),
        )
    cat = torch.from_numpy(np.asarray(catalogue_ids, dtype=np.int64)).to(dev)
    g = torch.Generator(device="cpu").manual_seed(r.graine)
    debut = time.time()
    pas = pas_depart
    moyenne = None
    modele.train()
    while pas < r.pas_total and time.time() - debut < duree_max_s:
        vis, tri, ent, pos, _ = tirage.lot(r.lot, r.positifs)
        vis = torch.from_numpy(vis).to(dev)
        tri = torch.from_numpy(tri.astype(np.int64)).to(dev)
        ent = torch.from_numpy(ent.astype(np.int64)).to(dev)
        pos = torch.from_numpy(pos).to(dev)
        unif = cat[torch.randint(0, len(cat), (r.n_uniformes,), generator=g).to(dev)]
        for o, base in zip(optimiseurs, (r.lr, r.lr_tables), strict=True):
            for groupe in o.param_groups:
                groupe["lr"] = base * calendrier(pas, r)
        valeur_perte = perte(modele, vis, tri, ent, pos, unif, log_q, r)
        for o in optimiseurs:
            o.zero_grad(set_to_none=True)
        valeur_perte.backward()
        for o in optimiseurs:
            o.step()
        pas += 1
        valeur = float(valeur_perte.detach()) if pas % 20 == 0 else None
        if valeur is not None:
            moyenne = valeur if moyenne is None else 0.9 * moyenne + 0.1 * valeur
        if rapport and pas % 100 == 0:
            rapport(pas, moyenne, time.time() - debut)
    return pas, optimiseurs


def vecteurs_catalogue(modele, catalogue_ids, dev, pas: int = 262_144):
    """Tour morceau sur tout le catalogue, float16 sur la carte."""
    import torch

    modele.eval()
    ids = torch.from_numpy(np.asarray(catalogue_ids, dtype=np.int64)).to(dev)
    sortie = torch.empty((len(ids), modele.w.out_features), dtype=torch.float16, device=dev)
    with torch.no_grad():
        for a in range(0, len(ids), pas):
            sortie[a : a + pas] = modele.morceaux(ids[a : a + pas]).half()
    return sortie


def vecteurs_playlists(modele, indptr, indices, titres, dev, lot: int = 2048):
    """Tour playlist pour des playlists à compléter (les 25 premiers visibles au plus, comme à
    l'entraînement). Rend un tableau numpy float32 (n, d)."""
    import torch

    modele.eval()
    tri, ent = coder_titres(titres)
    n = len(indptr) - 1
    vis = np.full((n, MAX_VISIBLES), -1, dtype=np.int64)
    for i in range(n):
        m = np.asarray(indices[indptr[i] : indptr[i + 1]])[:MAX_VISIBLES]
        vis[i, : len(m)] = m
    sortie = np.empty((n, modele.w.out_features), dtype=np.float32)
    with torch.no_grad():
        for a in range(0, n, lot):
            u = modele.playlists(
                torch.from_numpy(vis[a : a + lot]).to(dev),
                torch.from_numpy(tri[a : a + lot].astype(np.int64)).to(dev),
                torch.from_numpy(ent[a : a + lot].astype(np.int64)).to(dev),
            )
            sortie[a : a + lot] = u.float().cpu().numpy()
    return sortie
