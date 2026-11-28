"""Le marché d'une playlist (France, Brésil, monde hispanique, Allemagne, anglophone), déduit
de ses morceaux.

Méthode, la plus simple qui marche : on part de titres dont la langue ne fait aucun doute
(« soirée », « sertanejo », « corridos », « schlager », « country »), on note pour chaque
morceau dans quelles playlists-graines il apparaît, puis chaque playlist prend le marché
majoritaire de ses morceaux. Un second tour repart de toutes les playlists ainsi classées.

    parts_morceaux, parts_playlists = propager(vue, grille)
    marche = parts_playlists.argmax(axis=1)        # indice dans MARCHES ; voir aussi `confiance`

Aucun besoin des métadonnées : seuls les titres de playlists et les morceaux servent.
"""

import numpy as np
from scipy import sparse

from banc.titres.familles import Grille, Vue

MARCHES = ("fr", "br", "es", "de", "en")

# Étiquettes canoniques (sans accents) dont la langue désigne le marché sans ambiguïté.
GRAINES = {
    "fr": """soiree|rap fr|rap francais|chanson francaise|variete francaise|annee 80|annees 80|ete
        voiture|mariage|anniversaire|noel|dodo|calme|zouk|rai|shatta|enfants|detente|apero
        vacances|francais|douche|musique|divers|nouvelle playlist|ambiance|classique|nouvel an
        danse|tranquille|course|fete|soirees|muscu|vrac|a l ancienne|guitare|ma playlist
        ma musique|musique de film|corse|chansons francaises|musique classique|anniv""",
    "br": """sertanejo|pagode|mpb|forro|louvores|antigas|samba|internacional|as melhores|eletronica
        treino|viagem|brega|modao|rock nacional|rap nacional|adoracao|axe|louvor|internacionais
        nacionais|melhores|brasil|forro das antigas|festa|sertanejo raiz|sertanejo universitario
        samba e pagode|casamento|brega funk|pagodin|novas|carro|deus|piseiro|arrocha""",
    "es": """salsa|banda|reggaeton|corridos|cumbias|cumbia|vallenato|bachata|rock en espanol
        rancheras|espanol|fiesta|baladas|regueton|vallenatos|merengue|cristianas|cristiana
        nortenas|alabanzas|viejitas|navidad|champeta|perreo|rock espanol|boleros|bandas
        electronica|ingles|varios""",
    "de": """schlager|deutschrap|weihnachten|deutsch|musik|deutsch rap|deutsche musik|kinder
        kinderlieder|autofahren|hochzeit|apres ski|karneval|malle""",
    "en": """country|christmas|worship|oldies|workout|running|summer|sleep|love songs|sad songs
        my playlist|my music|songs|road trip|feel good|throwback|throwbacks|wedding|study
        christian|country music|classic rock|gospel music|car""",
}


def graines() -> dict[str, int]:
    """{étiquette canonique: indice du marché}."""
    sortie = {}
    for marche, bloc in GRAINES.items():
        for nom in bloc.replace("\n", "|").split("|"):
            nom = " ".join(nom.split())
            if nom:
                sortie[nom] = MARCHES.index(marche)
    return sortie


def marche_des_graines(grille: Grille, choisies: dict[str, int] | None = None) -> np.ndarray:
    """Marché de chaque playlist d'après son titre : indice dans MARCHES, -1 si pas une graine."""
    choisies = graines() if choisies is None else choisies
    par_etiquette = np.full(len(grille.noms) + 1, -1, dtype=np.int8)
    for nom, marche in choisies.items():
        e = grille.index.get(nom, -1)
        if e >= 0:
            par_etiquette[e] = marche
    return par_etiquette[grille.codes]  # code -1 -> dernière case, qui vaut -1


def _matrice(vue: Vue) -> sparse.csr_matrix:
    n = len(vue.indptr) - 1
    uns = np.ones(len(vue.indices), dtype=np.float32)
    return sparse.csr_matrix((uns, vue.indices, vue.indptr), shape=(n, vue.n_morceaux), copy=False)


def propager(vue: Vue, depart: np.ndarray, tours: int = 2, lissage: float = 0.5):
    """Propage le marché des playlists-graines vers les morceaux, puis vers toutes les playlists.

    `depart[p]` : marché connu de la playlist p (-1 = inconnu). Rend
    `(parts_morceaux, parts_playlists)` : pour chaque morceau et chaque playlist, la part de
    chaque marché (lignes de somme 1 ; un morceau jamais vu dans une playlist classée reçoit la
    répartition générale).
    """
    k = len(MARCHES)
    matrice = _matrice(vue)
    transposee = matrice.T  # vue en colonnes, sans copie : 500 Mo de moins sur la vue complète
    connus = depart >= 0
    poids = np.zeros((len(depart), k), dtype=np.float32)
    poids[np.flatnonzero(connus), depart[connus]] = 1
    longueurs = np.maximum(np.diff(vue.indptr), 1).astype(np.float32)
    parts_morceaux = parts_playlists = None
    for _ in range(tours):
        # Chaque marché pèse pareil au départ, sinon le plus gros attire tout.
        equilibre = poids / np.maximum(poids.sum(axis=0, keepdims=True), 1)
        comptes = transposee @ equilibre
        fond = np.full(k, 1.0 / k, dtype=np.float32)
        echelle = comptes.sum(axis=1, keepdims=True)
        typique = np.median(echelle[echelle > 0]) if (echelle > 0).any() else 1.0
        parts_morceaux = (comptes + lissage * typique * fond) / (echelle + lissage * typique)
        parts_playlists = (matrice @ parts_morceaux) / longueurs[:, None]
        parts_playlists /= np.maximum(parts_playlists.sum(axis=1, keepdims=True), 1e-9)
        # Tour suivant : chaque playlist non vide vote pour son marché majoritaire.
        poids = np.zeros_like(poids)
        poids[np.arange(len(poids)), parts_playlists.argmax(axis=1)] = 1
        poids[np.diff(vue.indptr) == 0] = 0
    return parts_morceaux.astype(np.float32), parts_playlists.astype(np.float32)


def marche_d_une_selection(parts_morceaux: np.ndarray, morceaux: np.ndarray):
    """Marché d'un petit groupe de morceaux (les morceaux visibles d'une playlist à compléter) :
    `(indice du marché, confiance)` ; (-1, 0) s'il n'y a aucun morceau."""
    if len(morceaux) == 0:
        return -1, 0.0
    parts = parts_morceaux[morceaux].mean(axis=0)
    parts = parts / max(float(parts.sum()), 1e-9)
    return int(parts.argmax()), float(parts.max())
