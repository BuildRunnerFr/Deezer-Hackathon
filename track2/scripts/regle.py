"""Quelle règle de longueur a servi à fabriquer le test ? (étape 4). Depuis track2/ :

    uv run python -X utf8 scripts/regle.py

Indice : le fichier de test est trié. On vérifie que la clé de tri est le nombre d'albums
distincts de la playlist entière (colonne `nb_distinct_albums` du train, absente du test), puis
on cherche la règle de longueur qui, appliquée au train puis triée par cette clé, reproduit ce
qu'on observe le long du fichier de test : la place de chaque scénario et le nombre d'albums
distincts parmi les graines. Aucun modèle n'est entraîné.
"""

import sys

import numpy as np

from banc import cache
from banc.masquage import SCENARIOS, masquer

s = cache.charger()
ind, ptr = np.asarray(s.train_indices), np.asarray(s.train_indptr)
lg = np.diff(ptr)
album = s.morceaux["album"].to_numpy()
artiste = s.morceaux["artiste"].to_numpy()
nb_albums = s.playlists["nb_distinct_albums"].to_numpy()
nb_artistes = s.playlists["nb_distinct_artists"].to_numpy()
ti, tp = np.asarray(s.test_indices), np.asarray(s.test_indptr)
t_sc = s.test["scenario"].to_numpy()
NOMS = [sc.nom for sc in SCENARIOS]
N_TEST = len(t_sc)
rng = np.random.default_rng(3)
DIXIEMES = 10


def distincts(valeurs: np.ndarray) -> int:
    return len(np.unique(valeurs[valeurs >= 0]))


# ---------------------------------------------------------------------------------------
print("=" * 100, "\n## 1. La clé de tri est-elle le nombre d'albums distincts ?")
alb_t = np.array([distincts(album[ti[tp[i] : tp[i + 1]]]) for i in range(N_TEST)])
art_t = np.array([distincts(artiste[ti[tp[i] : tp[i + 1]]]) for i in range(N_TEST)])
nb_t = np.diff(tp)
print(
    "Si le fichier est trié par nombre d'albums croissant, le nombre d'albums distincts parmi les"
)
print(
    "graines d'une ligne ne peut pas dépasser la clé de cette ligne : le maximum par tranche de lignes"
)
print("doit monter par paliers, sans jamais redescendre nettement.")
print("lignes        max albums (graines)  max artistes (graines)  moy. albums sur 10 graines")
bornes = [
    0,
    25,
    50,
    100,
    150,
    200,
    300,
    400,
    500,
    600,
    700,
    800,
    1000,
    1200,
    1500,
    2000,
    3000,
    5000,
    7000,
]
for a, b in zip(bornes[:-1], bornes[1:], strict=True):
    dix = nb_t[a:b] == 10
    moyenne = alb_t[a:b][dix].mean() if dix.any() else float("nan")
    print(
        f"  {a:>4}-{b - 1:<5}        {alb_t[a:b].max():>3}                  {art_t[a:b].max():>3}"
        f"                    {moyenne:5.2f}"
    )
depasse_alb = int((alb_t[1:] < np.maximum.accumulate(alb_t)[:-1] - 30).sum())
print(
    "le maximum courant des albums parmi les graines (borne basse de la clé), par centile de ligne :"
)
courant = np.maximum.accumulate(alb_t)
print(
    "  ",
    {
        f"{c} %": int(courant[int(N_TEST * c / 100) - 1])
        for c in (1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 100)
    },
)
courant_art = np.maximum.accumulate(art_t)
print("idem pour les artistes :")
print(
    "  ",
    {
        f"{c} %": int(courant_art[int(N_TEST * c / 100) - 1])
        for c in (1, 2, 3, 5, 8, 10, 15, 20, 30, 50, 100)
    },
)
del depasse_alb


# ---------------------------------------------------------------------------------------
def simuler(bornes_par_scenario: dict, cle: np.ndarray, facteur: int = 8):
    """Tire `facteur` × 7 000 playlists du train selon la règle, les trie par la clé.

    Renvoie (dixième de fichier, numéro de scénario, albums distincts parmi les graines, clé).
    """
    lignes, numeros = [], []
    for numero, sc in enumerate(SCENARIOS):
        bas, haut = bornes_par_scenario[sc.nom]
        ok = np.flatnonzero((lg > sc.nb_visibles) & (lg >= bas) & (lg <= haut))
        lignes.append(rng.choice(ok, sc.poids * facteur, replace=len(ok) < sc.poids * facteur))
        numeros.append(np.full(sc.poids * facteur, numero))
    lignes, numeros = np.concatenate(lignes), np.concatenate(numeros)
    rang = np.argsort(np.argsort(cle[lignes] + rng.random(len(lignes)) * 0.5))
    albums_graines = np.zeros(len(lignes), dtype=np.int64)
    for j, (i, numero) in enumerate(zip(lignes, numeros, strict=True)):
        sc = SCENARIOS[numero]
        if sc.nb_visibles:
            vus = masquer(ind[ptr[i] : ptr[i + 1]], sc, rng)[0]
            albums_graines[j] = distincts(album[vus])
    return rang * DIXIEMES // len(lignes), numeros, albums_graines, cle[lignes][np.argsort(rang)]


def regle(commun: int, hasard: int, maximum: int = 10**9) -> dict:
    """Même longueur minimale pour les cinq scénarios à 10 graines au plus, une autre pour le sixième."""
    bornes = {sc.nom: (commun, maximum) for sc in SCENARIOS}
    bornes["titre_25_hasard"] = (hasard, maximum)
    return bornes


def cachees_au_moins(h: int) -> dict:
    """Longueur ≥ graines + h : au moins h morceaux cachés dans chaque scénario."""
    return {sc.nom: (sc.nb_visibles + h, 10**9) for sc in SCENARIOS}


observe = np.zeros((len(SCENARIOS), DIXIEMES))
for numero, nom in enumerate(NOMS):
    l_sc = np.flatnonzero(t_sc == nom)
    observe[numero] = np.bincount(l_sc * DIXIEMES // N_TEST, minlength=DIXIEMES)
dix_test = np.arange(N_TEST) * DIXIEMES // N_TEST
profil_obs = np.array(
    [alb_t[(dix_test == d) & (t_sc == "titre_10")].mean() for d in range(DIXIEMES)]
)
profil_obs_25 = np.array(
    [alb_t[(dix_test == d) & (t_sc == "titre_25_hasard")].mean() for d in range(DIXIEMES)]
)

REGLES = {
    "naturelle (graines + 1)": cachees_au_moins(1),
    "au moins 5 cachés": cachees_au_moins(5),
    "au moins 10 cachés": cachees_au_moins(10),
    "au moins 15 cachés": cachees_au_moins(15),
    "au moins 20 cachés": cachees_au_moins(20),
    "au moins 25 cachés": cachees_au_moins(25),
    "commun 11, hasard 26": regle(11, 26),
    "commun 15, hasard 30": regle(15, 30),
    "commun 20, hasard 35": regle(20, 35),
    "commun 20, hasard 40": regle(20, 40),
    "commun 20, hasard 50": regle(20, 50),
    "commun 25, hasard 50": regle(25, 50),
    "commun 30, hasard 50": regle(30, 50),
    "commun 30, hasard 60": regle(30, 60),
    "commun 35, hasard 35 (actuelle)": regle(35, 35),
    "commun 35, hasard 60": regle(35, 60),
    "commun 40, hasard 75": regle(40, 75),
    "commun 50, hasard 100": regle(50, 100),
    "façon 2018": {
        "titre_seul": (10, 50),
        "titre_1": (10, 78),
        "5_morceaux": (10, 100),
        "10_morceaux": (40, 100),
        "titre_10": (40, 100),
        "titre_25_hasard": (101, 250),
    },
}

if "fin" in sys.argv:  # grille fine autour de la règle retenue (20 / 35)
    REGLES = {
        f"commun {c}, hasard {h}": regle(c, h)
        for c in (14, 16, 18, 20, 22, 25)
        for h in (28, 31, 33, 35, 37, 40, 45)
    }
    REGLES["naturelle (graines + 1)"] = cachees_au_moins(1)

print("\n" + "=" * 100, "\n## 2. Quelle règle reproduit le fichier de test ?")
print(
    "Pour chaque règle : (a) vraisemblance de la place des scénarios le long du fichier (plus haut = mieux),"
)
print(
    "(b) écart moyen du nombre d'albums distincts parmi les 10 graines de « titre_10 », par dixième de"
)
print("fichier, (c) idem pour les 25 graines au hasard. Clé simulée : nb_distinct_albums.")
print("OBSERVÉ (b) :", profil_obs.round(2).tolist())
print("OBSERVÉ (c) :", profil_obs_25.round(2).tolist())
print(
    "OBSERVÉ, part du premier dixième par scénario :",
    {n: round(float(observe[k, 0] / observe[k].sum()), 3) for k, n in enumerate(NOMS)},
)
resultats = []
for nom_regle, bornes_regle in REGLES.items():
    dixieme, numeros, albums_graines, _ = simuler(bornes_regle, nb_albums)
    logv = 0.0
    parts_premier = {}
    for numero, nom in enumerate(NOMS):
        p = np.bincount(dixieme[numeros == numero], minlength=DIXIEMES) + 0.5
        p = p / p.sum()
        logv += float((observe[numero] * np.log(p)).sum())
        parts_premier[nom] = round(float(p[0]), 3)
    c10, c25 = numeros == NOMS.index("titre_10"), numeros == NOMS.index("titre_25_hasard")
    profil = np.array([albums_graines[c10 & (dixieme == d)].mean() for d in range(DIXIEMES)])
    profil_25 = np.array(
        [
            albums_graines[c25 & (dixieme == d)].mean() if (c25 & (dixieme == d)).any() else np.nan
            for d in range(DIXIEMES)
        ]
    )
    ecart, ecart_25 = (
        float(np.abs(profil - profil_obs).mean()),
        float(np.nanmean(np.abs(profil_25 - profil_obs_25))),
    )
    resultats.append((logv, nom_regle, ecart, ecart_25))
    print(f"\n{nom_regle:<34} (a) {logv:9.1f}   (b) {ecart:.3f}   (c) {ecart_25:.3f}")
    print("     (b) simulé :", profil.round(2).tolist())
    print("     premier dixième par scénario :", parts_premier)
print("\nClassement par vraisemblance (a), écart à la meilleure :")
meilleure = max(r[0] for r in resultats)
for logv, nom_regle, ecart, ecart_25 in sorted(resultats, reverse=True):
    print(f"  {nom_regle:<34} {logv - meilleure:8.1f}   (b) {ecart:.3f}   (c) {ecart_25:.3f}")

# ---------------------------------------------------------------------------------------
print(
    "\n" + "=" * 100,
    "\n## 3. Même exercice avec le nombre d'ARTISTES distincts comme clé (contrôle)",
)
CONTROLE = ("naturelle (graines + 1)", "commun 20, hasard 35", "commun 35, hasard 35 (actuelle)")
for nom_regle in [n for n in CONTROLE if n in REGLES]:
    dixieme, numeros, albums_graines, _ = simuler(REGLES[nom_regle], nb_artistes)
    logv = 0.0
    for numero in range(len(NOMS)):
        p = np.bincount(dixieme[numeros == numero], minlength=DIXIEMES) + 0.5
        logv += float((observe[numero] * np.log(p / p.sum())).sum())
    c10 = numeros == NOMS.index("titre_10")
    profil = np.array([albums_graines[c10 & (dixieme == d)].mean() for d in range(DIXIEMES)])
    print(
        f"{nom_regle:<34} (a) {logv - meilleure:8.1f}   (b) {float(np.abs(profil - profil_obs).mean()):.3f}"
        f"   simulé : {profil.round(2).tolist()}"
    )
