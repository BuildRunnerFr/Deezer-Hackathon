"""Anatomie des morceaux cachés : PAR OÙ retrouve-t-on un morceau caché ? Depuis track2/ :

    uv run python -X utf8 scripts/anatomie.py            # 5 000 playlists
    uv run python -X utf8 scripts/anatomie.py 500        # essai rapide

On prend des playlists d'entraînement d'au moins 26 morceaux, on les coupe selon trois scénarios
(10 premiers visibles ; 1 premier ; 25 au hasard), et on range CHAQUE morceau caché dans la
première case qui s'applique :
 1. même album qu'un morceau visible ;
 2. même artiste qu'un morceau visible ;
 3. artiste absent des visibles, mais parmi les 20 artistes les plus souvent réunis avec l'un
    des artistes visibles dans les autres playlists (cosinus, au moins 3 playlists communes) ;
 4. présent dans les 100 playlists les plus proches (somme des IDF des morceaux visibles communs) ;
 5. parmi les 200 morceaux les plus fréquents des autres playlists de même titre exact ;
 6. parmi les 1 000 morceaux les plus fréquents du corpus ;
 7. vu dans moins de 5 autres playlists (pratiquement introuvable par cooccurrence) ;
 8. reste.
La playlist elle-même est retirée de tous les comptes (voisines, titres, artistes réunis).
« Plafond » d'une case : part des cachés couverts si l'on prenait TOUS les morceaux de la case
comme candidats, et combien de candidats cela fait par playlist. Aucun modèle n'est entraîné.
"""

import atexit
import sys
import time

import numpy as np
from scipy import sparse

from banc import cache, ressources
from banc.masquage import SCENARIOS, masquer

N_PLAYLISTS = int(sys.argv[1]) if len(sys.argv) > 1 else 5000
K_VOISINES, K_ARTISTES, K_TITRE, K_CORPUS, RARE = 100, 20, 200, 1000, 5
debut = time.perf_counter()
# Travail lourd en mémoire (2 Go) : on prend une place, rendue à la fin du script.
_place = ressources.reserver(
    "lourd", 2.0, "anatomie des morceaux cachés", "socle", attendre_s=5400, marge_go=0.4
)
_place.__enter__()
atexit.register(_place.__exit__, None, None, None)
s = cache.charger()
ind, ptr = np.asarray(s.train_indices), np.asarray(s.train_indptr)
lg = np.diff(ptr)
N, n_morceaux = s.n_playlists, s.n_morceaux
freq = np.bincount(ind, minlength=n_morceaux)
album = s.morceaux["album"].to_numpy()
artiste = s.morceaux["artiste"].to_numpy()
n_artistes = int(artiste.max()) + 1
rng = np.random.default_rng(5)
lot = np.sort(rng.choice(np.flatnonzero(lg >= 26), N_PLAYLISTS, replace=False))
PAR_NOM = {sc.nom: sc for sc in SCENARIOS}
CAS = {
    "10 premiers (titre + 10)": PAR_NOM["titre_10"],
    "1 premier (titre + 1)": PAR_NOM["titre_1"],
    "25 au hasard (titre + 25)": PAR_NOM["titre_25_hasard"],
}


def dire(message):
    print(f"[{time.perf_counter() - debut:5.0f} s] {message}", flush=True)


def index_par(etiquettes: np.ndarray):
    """Pour chaque étiquette (album, artiste), les morceaux qui la portent : (ordre, bornes)."""
    ordre = np.argsort(etiquettes, kind="stable").astype(np.int32)
    bornes = np.searchsorted(etiquettes[ordre], np.arange(int(etiquettes.max()) + 2))
    return ordre, bornes


dire("index albums et artistes")
ordre_album, bornes_album = index_par(album)
ordre_artiste, bornes_artiste = index_par(artiste)
taille_artiste = np.diff(bornes_artiste)

dire("matrices playlists × morceaux et playlists × artistes")
x = sparse.csr_matrix((np.ones(len(ind), dtype=np.int8), ind, ptr), shape=(N, n_morceaux))
xt = x.T.tocsr()  # morceaux × playlists
colonnes = np.where(artiste[ind] >= 0, artiste[ind], n_artistes).astype(np.int32)
a = sparse.csr_matrix(
    (np.ones(len(ind), dtype=np.int8), colonnes, ptr.copy()), shape=(N, n_artistes + 1)
)
a.sum_duplicates()
a.data[:] = 1
a = a[:, :n_artistes].tocsr().astype(np.int32)
at = a.T.tocsr()  # artistes × playlists
nb_playlists_artiste = np.diff(at.indptr)
idf = np.log(N / np.maximum(freq, 1)).astype(np.float32)

dire("playlists de même titre")
codes_titre = s.playlists["title"].cast(str).rank("dense").to_numpy().astype(np.int64) - 1
ordre_titre = np.argsort(codes_titre, kind="stable")
bornes_titre = np.searchsorted(codes_titre[ordre_titre], np.arange(codes_titre.max() + 2))
compte_titre = {}  # code de titre -> (morceaux, nombre de playlists de ce titre qui les contiennent)


def frequents_du_titre(ligne: int, propres: np.ndarray) -> np.ndarray:
    """Les K_TITRE morceaux les plus fréquents des AUTRES playlists de même titre exact."""
    code = codes_titre[ligne]
    if code not in compte_titre:
        memes = ordre_titre[bornes_titre[code] : bornes_titre[code + 1]]
        morceaux = np.concatenate([ind[ptr[i] : ptr[i + 1]] for i in memes])
        uniques, comptes = np.unique(morceaux, return_counts=True)
        garde = np.argsort(-comptes, kind="stable")[: K_TITRE + 300]
        compte_titre[code] = (uniques[garde], comptes[garde])
    morceaux, comptes = compte_titre[code]
    comptes = comptes - np.isin(morceaux, propres)  # on retire la playlist elle-même
    ordre = np.argsort(-comptes, kind="stable")[:K_TITRE]
    return morceaux[ordre][comptes[ordre] > 0]


voisins_artiste = {}  # artiste -> ses K_ARTISTES artistes les plus souvent réunis avec lui


def preparer_artistes(artistes: np.ndarray) -> None:
    """Artistes les plus souvent réunis (cosinus sur les playlists, la paire elle-même retirée)."""
    a_faire = np.array(
        [u for u in np.unique(artistes) if u >= 0 and u not in voisins_artiste], dtype=np.int64
    )
    if len(a_faire) == 0:
        return
    a_faire = a_faire[np.argsort(nb_playlists_artiste[a_faire])]
    i = 0
    while i < len(a_faire):  # paquets bornés par le nombre de playlists à parcourir
        j, charge = i, 0
        while j < len(a_faire) and (j == i or charge + nb_playlists_artiste[a_faire[j]] < 400_000):
            charge += nb_playlists_artiste[a_faire[j]]
            j += 1
        communs = (at[a_faire[i:j]] @ a).tocsr()  # artistes × artistes : playlists communes
        for k, u in enumerate(a_faire[i:j]):
            cols = communs.indices[communs.indptr[k] : communs.indptr[k + 1]]
            vals = communs.data[communs.indptr[k] : communs.indptr[k + 1]]
            ok = (vals >= 3) & (cols != u)
            cols, vals = cols[ok], vals[ok]
            produit = float(nb_playlists_artiste[u]) * nb_playlists_artiste[cols].astype(np.float64)
            cosinus = (vals - 1) / np.sqrt(produit)
            voisins_artiste[int(u)] = cols[np.argsort(-cosinus, kind="stable")[:K_ARTISTES]]
        i = j


def voisines(visibles_par_playlist: list[np.ndarray], lignes: np.ndarray) -> list[np.ndarray]:
    """Pour chaque playlist, les morceaux de ses K_VOISINES playlists les plus proches."""
    resultat = []
    for depart in range(0, len(lignes), 200):
        bloc = visibles_par_playlist[depart : depart + 200]
        tailles = np.array([len(v) for v in bloc])
        cols = np.concatenate(bloc) if tailles.sum() else np.zeros(0, dtype=np.int32)
        q = sparse.csr_matrix(
            (idf[cols], cols, np.concatenate([[0], np.cumsum(tailles)])),
            shape=(len(bloc), n_morceaux),
        )
        scores = (q @ xt).tocsr()  # playlists de l'échantillon × playlists du train
        for k in range(len(bloc)):
            proches = scores.indices[scores.indptr[k] : scores.indptr[k + 1]]
            valeurs = scores.data[scores.indptr[k] : scores.indptr[k + 1]]
            autre = proches != lignes[depart + k]
            proches, valeurs = proches[autre], valeurs[autre]
            if len(proches) > K_VOISINES:
                proches = proches[np.argpartition(-valeurs, K_VOISINES)[:K_VOISINES]]
            morceaux = [ind[ptr[p] : ptr[p + 1]] for p in proches]
            resultat.append(
                np.unique(np.concatenate(morceaux)) if morceaux else np.zeros(0, dtype=np.int32)
            )
    return resultat


NOMS_CASES = [
    "1 même album",
    "2 même artiste",
    "3 artiste souvent réuni",
    "4 dans les 100 voisines",
    "5 top 200 du titre",
    "6 top 1 000 du corpus",
    "7 vu < 5 fois ailleurs",
    "8 reste",
]
for nom_cas, sc in CAS.items():
    dire(f"scénario {nom_cas}")
    coupe = np.random.default_rng(11)
    visibles, caches = [], []
    for i in lot:
        v, c = masquer(ind[ptr[i] : ptr[i + 1]], sc, coupe)
        visibles.append(v)
        caches.append(c)
    preparer_artistes(np.concatenate([artiste[v] for v in visibles]))
    dire("  artistes réunis calculés ; playlists voisines")
    morceaux_voisines = voisines(visibles, lot)
    dire("  classement des morceaux cachés")
    parts = np.zeros((len(lot), 8))  # part de chaque case, par playlist
    totaux = np.zeros(8)
    couverts = np.zeros((len(lot), 7))  # plafond des cases 1 à 6 + union, par playlist
    couverts_total = np.zeros(7)
    candidats = np.zeros((len(lot), 7))
    artiste_deja = np.zeros(len(lot))
    n_caches = 0
    for k, (i, v, c) in enumerate(zip(lot, visibles, caches, strict=True)):
        albums_v = np.unique(album[v][album[v] >= 0])
        artistes_v = np.unique(artiste[v][artiste[v] >= 0])
        reunis = [voisins_artiste[int(u)] for u in artistes_v]
        reunis = (
            np.setdiff1d(np.concatenate(reunis), artistes_v)
            if reunis
            else np.zeros(0, dtype=np.int64)
        )
        du_titre = frequents_du_titre(i, ind[ptr[i] : ptr[i + 1]])
        dans = np.stack(
            [
                np.isin(album[c], albums_v),
                np.isin(artiste[c], artistes_v),
                np.isin(artiste[c], reunis),
                np.isin(c, morceaux_voisines[k]),
                np.isin(c, du_titre),
                c < K_CORPUS,
                freq[c] - 1 < RARE,
            ]
        )
        reste = np.ones(len(c), dtype=bool)
        for case in range(7):
            pris = dans[case] & reste
            parts[k, case] = pris.mean()
            totaux[case] += pris.sum()
            reste &= ~pris
        parts[k, 7] = reste.mean()
        totaux[7] += reste.sum()
        union = dans[:6].any(axis=0)
        couverts[k] = [*dans[:6].mean(axis=1), union.mean()]
        couverts_total += [*dans[:6].sum(axis=1), union.sum()]
        tailles = [
            sum(bornes_album[b + 1] - bornes_album[b] for b in albums_v),
            int(taille_artiste[artistes_v].sum()),
            int(taille_artiste[reunis].sum()) if len(reunis) else 0,
            len(morceaux_voisines[k]),
            len(du_titre),
            K_CORPUS,
        ]
        candidats[k] = [*tailles, sum(tailles)]
        artiste_deja[k] = dans[1].mean()
        n_caches += len(c)
    nb_caches = np.array([len(c) for c in caches])
    print(
        f"\n=== {nom_cas} : {len(lot)} playlists d'au moins 26 morceaux, {n_caches} morceaux cachés, "
        f"médiane {int(np.median(nb_caches))} cachés par playlist (moyenne {nb_caches.mean():.1f})"
    )
    print("Première case qui s'applique              part des morceaux   part moyenne par playlist")
    for case in range(8):
        print(
            f"  {NOMS_CASES[case]:<28} {100 * totaux[case] / n_caches:16.1f} % {100 * parts[:, case].mean():21.1f} %"
        )
    print(
        "Plafond si l'on prend TOUS les morceaux de la case comme candidats (cases non exclusives)"
    )
    print(
        "  case                          cachés couverts   par playlist   candidats : médiane   moyenne"
    )
    for case in range(7):
        nom = NOMS_CASES[case] if case < 6 else "union des cases 1 à 6"
        print(
            f"  {nom:<28} {100 * couverts_total[case] / n_caches:14.1f} % {100 * couverts[:, case].mean():12.1f} %"
            f" {int(np.median(candidats[:, case])):>18} {candidats[:, case].mean():>10.0f}"
        )
    print(
        f"Cachés dont l'artiste a déjà un morceau visible : {100 * couverts_total[1] / n_caches:.1f} % des morceaux, "
        f"{100 * artiste_deja.mean():.1f} % en moyenne par playlist"
    )

# Part des cachés dont l'artiste est déjà visible, selon le nombre de morceaux visibles.
print(
    "\n=== Cachés dont l'artiste a déjà un morceau visible, selon le nombre de visibles (premiers morceaux)"
)
for k_vis in (1, 5, 10, 25):
    deja = total = 0
    moyennes = []
    for i in lot:
        m = ind[ptr[i] : ptr[i + 1]]
        if len(m) <= k_vis:
            continue
        ok = np.isin(artiste[m[k_vis:]], artiste[m[:k_vis]])
        deja += ok.sum()
        total += len(ok)
        moyennes.append(ok.mean())
    print(
        f"  {k_vis:>2} premiers visibles : {100 * deja / total:5.1f} % des morceaux, {100 * np.mean(moyennes):5.1f} % par playlist"
    )

# Titres du test : combien ont au moins 20 playlists d'entraînement de même titre exact ?
comptes = dict(s.playlists["title"].value_counts().iter_rows())
titres_test = [t for t in s.test["title"].to_list() if t is not None]
vus = np.array([comptes.get(t, 0) for t in titres_test])
print("\n=== Titres du test : playlists d'entraînement de même titre exact")
for seuil in (1, 5, 20, 100):
    print(
        f"  au moins {seuil:>3} : {100 * (vus >= seuil).mean():.1f} % des {len(vus)} playlists titrées du test"
    )
dire("fin")
