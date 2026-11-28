"""Notre validation imite-t-elle le test ? (étape 4). Depuis track2/ :

    uv run --with scikit-learn python -X utf8 scripts/fidelite.py

1. Calcule, sur la seule partie VISIBLE, les mêmes traits pour le test et pour des playlists du
   train coupées selon chaque scénario (fréquences et titres comptés SANS la playlist elle-même).
2. Estime la répartition des longueurs des playlists du test, scénario par scénario : un
   classifieur apprend « tranche de longueur d'après la partie visible » sur le train, puis un
   rééquilibrage (EM de Saerens) retrouve les proportions de tranches qui expliquent le test.
   La méthode est d'abord vérifiée sur des mélanges du train dont on connaît la réponse.
3. Mesure, pour chaque règle candidate, si un classifieur distingue la validation du test (AUC :
   0,5 = indiscernable, 1 = séparation parfaite).
Aucun modèle de recommandation n'est entraîné : ces classifieurs ne servent qu'au diagnostic.
"""

import sys

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.metrics import roc_auc_score
from sklearn.model_selection import cross_val_predict

from banc import cache
from banc.masquage import SCENARIOS, masquer

s = cache.charger()
indptr, indices = np.asarray(s.train_indptr), np.asarray(s.train_indices)
longueurs = np.diff(indptr)
N = s.n_playlists
freq = np.bincount(indices, minlength=s.n_morceaux)
artiste = s.morceaux["artiste"].to_numpy()
album = s.morceaux["album"].to_numpy()
popularite = s.morceaux["popularity_rank"].to_numpy()
titres_train = s.playlists["title"].to_numpy()
compte_titre = dict(s.playlists["title"].value_counts().iter_rows())
t_indptr, t_indices = np.asarray(s.test_indptr), np.asarray(s.test_indices)
t_scenario = s.test["scenario"].to_numpy()
t_titres = s.test["title"].to_numpy()
rng = np.random.default_rng(1)
TRANCHES = np.array([0, 15, 20, 25, 30, 35, 40, 50, 60, 75, 100, 125, 150, 200, 400])
ECHANTILLON = int(sys.argv[1]) if len(sys.argv) > 1 else 60_000


def nb_distincts(tableau: np.ndarray) -> np.ndarray:
    trie = np.sort(tableau, axis=1)
    return 1 + (trie[:, 1:] != trie[:, :-1]).sum(axis=1)


def traits(
    graines: np.ndarray, titres, a_retirer: int, avec_titre: bool
) -> tuple[np.ndarray, list]:
    """Traits de la partie visible. `graines` : (n, k) entiers ; `a_retirer` = 1 pour le train
    (on retire la playlist elle-même des comptes), 0 pour le test."""
    n, k = graines.shape
    colonnes, noms = [], []
    if k:
        f = np.log1p(np.maximum(freq[graines] - a_retirer, 0))
        pop = popularite[graines]
        colonnes += [
            f.mean(axis=1),
            f.min(axis=1),
            f.max(axis=1),
            (f == 0).mean(axis=1),
            np.log1p(pop).mean(axis=1),
            (pop == 0).mean(axis=1),
            f[:, 0],
            f[:, -1],
        ]
        noms += [
            "logf_moy",
            "logf_min",
            "logf_max",
            "absentes",
            "logpop_moy",
            "pop_nulle",
            "logf_premiere",
            "logf_derniere",
        ]
    if k > 1:
        a, b = artiste[graines], album[graines]
        colonnes += [
            f.std(axis=1),
            nb_distincts(a),
            nb_distincts(b),
            (a[:, 1:] == a[:, :-1]).mean(axis=1),
            (b[:, 1:] == b[:, :-1]).mean(axis=1),
        ]
        noms += ["logf_ecart", "artistes", "albums", "meme_artiste_voisin", "meme_album_voisin"]
    if avec_titre:
        vus = np.array([compte_titre.get(t, 0) for t in titres]) - a_retirer
        colonnes += [np.log1p(np.maximum(vus, 0)), np.array([len(t) for t in titres])]
        noms += ["titre_vu", "titre_longueur"]
    return np.column_stack(colonnes).astype(np.float32), noms


def echantillon_train(sc, trie=True):
    """Playlists du train coupées selon le scénario : (traits, longueurs d'origine, noms)."""
    lot = rng.choice(np.flatnonzero(longueurs > sc.nb_visibles), ECHANTILLON, replace=False)
    graines = np.empty((len(lot), sc.nb_visibles), dtype=np.int64)
    for j, i in enumerate(lot):
        graines[j] = masquer(indices[indptr[i] : indptr[i + 1]], sc, rng, trie)[0]
    x, noms = traits(graines, titres_train[lot], 1, sc.avec_titre)
    return x, longueurs[lot], noms


def traits_test(sc):
    lignes = np.flatnonzero(t_scenario == sc.nom)
    graines = np.array([t_indices[t_indptr[i] : t_indptr[i + 1]] for i in lignes], dtype=np.int64)
    graines = graines.reshape(len(lignes), sc.nb_visibles)
    return traits(graines, t_titres[lignes], 0, sc.avec_titre)[0]


def em_proportions(proba_test: np.ndarray, a_priori: np.ndarray, tours: int = 300) -> np.ndarray:
    """EM de Saerens : proportions de classes qui expliquent le mieux `proba_test`."""
    estime = a_priori.copy()
    for _ in range(tours):
        poids = proba_test * (estime / a_priori)
        poids /= poids.sum(axis=1, keepdims=True)
        estime = poids.mean(axis=0)
    return estime


def auc(x_val, x_test) -> float:
    x = np.vstack([x_val, x_test])
    y = np.r_[np.zeros(len(x_val)), np.ones(len(x_test))]
    modele = HistGradientBoostingClassifier(max_depth=4, max_iter=150, learning_rate=0.08)
    proba = cross_val_predict(modele, x, y, cv=5, method="predict_proba")[:, 1]
    return roc_auc_score(y, proba)


REGLES = {
    "naturelle": {sc.nom: (0, 10**9) for sc in SCENARIOS},
    "20+": {sc.nom: (20, 10**9) for sc in SCENARIOS},
    "35+": {sc.nom: (35, 10**9) for sc in SCENARIOS},
    "retenue": {sc.nom: (35 if sc.hasard else 20, 10**9) for sc in SCENARIOS},
    "2018": {
        "titre_seul": (10, 50),
        "titre_1": (10, 78),
        "5_morceaux": (10, 100),
        "10_morceaux": (40, 100),
        "titre_10": (40, 100),
        "titre_25_hasard": (101, 250),
    },
}

for sc in SCENARIOS:
    print(f"\n{'=' * 90}\n## {sc.nom} ({sc.poids} playlists de test)")
    x_train, lg, noms = echantillon_train(sc)
    x_test = traits_test(sc)
    print("traits :", noms)
    print("moyennes test  :", np.round(x_test.mean(axis=0), 3).tolist())
    print("moyennes train :", np.round(x_train.mean(axis=0), 3).tolist(), "(règle naturelle)")
    erreur = x_test.std(axis=0) / np.sqrt(len(x_test))
    for nom_regle, bornes in REGLES.items():
        bas, haut = bornes[sc.nom]
        ok = (lg >= bas) & (lg <= haut)
        z = (x_test.mean(axis=0) - x_train[ok].mean(axis=0)) / np.where(erreur > 0, erreur, 1)
        val = x_train[ok][rng.choice(ok.sum(), min(ok.sum(), 4 * len(x_test)), replace=False)]
        print(
            f"  règle {nom_regle:<10} AUC validation contre test : {auc(val, x_test):.3f}   "
            f"écarts des moyennes (en erreurs-types) : " + " ".join(f"{v:+.1f}" for v in z)
        )
    if sc.nb_visibles == 0:
        continue
    # Répartition des longueurs : classifieur de tranche + EM, vérifié sur des mélanges connus.
    classe = np.searchsorted(TRANCHES, lg, side="right") - 1
    presentes = np.unique(classe)
    classe = np.searchsorted(presentes, classe)
    moitie = len(lg) // 2
    modele = HistGradientBoostingClassifier(max_depth=5, max_iter=200, learning_rate=0.08)
    modele.fit(x_train[:moitie], classe[:moitie])
    a_priori = np.bincount(classe[:moitie], minlength=len(presentes)) / moitie
    proba_reste = modele.predict_proba(x_train[moitie:])
    lg_reste, classe_reste = lg[moitie:], classe[moitie:]
    milieux = np.array([np.median(lg[classe == c]) for c in range(len(presentes))])
    etiquettes = [f"{TRANCHES[c]}-{TRANCHES[c + 1] - 1}" for c in presentes]
    print("  tranches de longueur :", etiquettes)
    print(
        "  justesse du classifieur de tranche (hasard = classe majoritaire "
        f"{a_priori.max():.3f}) : {(proba_reste.argmax(axis=1) == classe_reste).mean():.3f}"
    )

    def resume(nom, proportions, vraies=None, milieux=milieux):
        ligne = (
            f"  {nom:<34} médiane estimée {milieux[np.searchsorted(np.cumsum(proportions), 0.5)]:>5.0f}  "
            f"moyenne {float(proportions @ milieux):6.1f}  proportions "
            + " ".join(f"{p:.2f}" for p in proportions)
        )
        if vraies is not None:
            ligne += (
                f"   | vraie moyenne {vraies.mean():.1f}, vraie médiane {np.median(vraies):.0f}"
            )
        print(ligne)

    for nom_essai, (bas, haut) in {
        "contrôle : train naturel": (0, 10**9),
        "contrôle : train 35+": (35, 10**9),
        "contrôle : train 40-100": (40, 100),
        "contrôle : train 101-250": (101, 250),
        "contrôle : train 10-50": (10, 50),
    }.items():
        ok = (lg_reste >= bas) & (lg_reste <= haut)
        if ok.sum() > 500:
            ok = np.flatnonzero(ok)
            ok = rng.choice(ok, min(len(ok), len(x_test)), replace=False)  # même taille que le test
            resume(nom_essai, em_proportions(proba_reste[ok], a_priori), lg_reste[ok])
    estime = em_proportions(modele.predict_proba(x_test), a_priori)
    resume(">>> TEST", estime)
    amorces = []
    for _ in range(30):
        tirage = rng.integers(0, len(x_test), len(x_test))
        amorces.append(em_proportions(modele.predict_proba(x_test[tirage]), a_priori) @ milieux)
    print(
        f"  >>> TEST : moyenne estimée des longueurs, intervalle à 95 % (30 rééchantillonnages) : "
        f"[{np.percentile(amorces, 2.5):.1f} ; {np.percentile(amorces, 97.5):.1f}]"
    )
    if sc.hasard:
        x_melange, _, _ = echantillon_train(sc, trie=False)
        for nom_trait in ("meme_artiste_voisin", "meme_album_voisin"):
            c = noms.index(nom_trait)
            print(
                f"  {nom_trait} : test {x_test[:, c].mean():.4f} | train trié dans l'ordre de la playlist "
                f"{x_train[:, c].mean():.4f} | train mélangé {x_melange[:, c].mean():.4f}"
            )
