"""Sources de candidats en entiers : playlists jumelles et morceaux souvent réunis."""

import numpy as np
import pytest
from scipy import sparse

from banc.modeles import creux, mots_titre
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.cooccurrence import Reglages as ReglagesCooc
from banc.modeles.voisins_playlists import Reglages, Voisinage, poids_position


def csr(listes):
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])]).astype(np.int64)
    return indptr, np.array([t for x in listes for t in x], dtype=np.int32)


def par_playlist(p, t, s, n):
    return [(t[p == i].tolist(), s[p == i].tolist()) for i in range(n)]


# ------------------------------------------------------------------ outils creux


def test_garder_top_et_retirer_cases():
    m = sparse.csr_matrix(np.array([[5, 1, 3, 2], [0, 7, 0, 0], [1, 2, 3, 4]], dtype=np.float32))
    top = creux.garder_top(m, 2)
    assert top.toarray().tolist() == [[5, 0, 3, 0], [0, 7, 0, 0], [0, 0, 3, 4]]
    assert creux.max_par_ligne(top).tolist() == [5, 7, 4]
    indptr, indices = csr([[9], [0, 2], [1], [3]])
    reste = creux.retirer_cases(top.copy(), indptr, indices, decalage=1)
    assert reste.toarray().tolist() == [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 3, 0]]
    lignes, colonnes, valeurs = creux.triplets_tries(top)
    assert list(zip(lignes, colonnes, valeurs, strict=True)) == [
        (0, 0, 5),
        (0, 2, 3),
        (1, 1, 7),
        (2, 3, 4),
        (2, 2, 3),
    ]


def test_poids_position():
    indptr = np.array([0, 3, 4, 6])
    assert poids_position(indptr, 0.0).tolist() == [1] * 6
    assert poids_position(indptr, 1.0).tolist() == [1, 1.5, 2, 1, 1, 2]
    # La deuxième playlist ordonnée garde ses poids, la première (au hasard) reste à 1.
    assert poids_position(indptr, 1.0, [False, True, True]).tolist() == [1, 1, 1, 1, 1, 2]


# ------------------------------------------------------------------ mots du titre


def test_jetons_et_collage():
    assert mots_titre.jetons("Noël  2024 !") == ["noel", "2024", "=noel 2024 !"]
    assert mots_titre.jetons(None) == [] and mots_titre.jetons("  ") == []
    vocab = mots_titre.vocabulaire(["rock fr", "Rock", None, "pop"], min_playlists=2)
    assert vocab == {"rock": 0}
    mots = mots_titre.encoder(["rock fr", None, "ROCK"], vocab)
    indptr, indices = mots_titre.coller(*csr([[4, 2], [1], []]), *mots, n_morceaux=10)
    assert indptr.tolist() == [0, 3, 4, 5]
    assert indices.tolist() == [4, 2, 10, 1, 10]


# ------------------------------------------------------------------ playlists jumelles


def test_voisins_votent_et_le_morceau_rare_pese_plus():
    # La requête contient 0 (tube, 4 playlists) et 1 (rare, 1 playlist).
    # La playlist qui partage le morceau rare ressemble plus : son morceau 5 passe devant.
    train = [[0, 2], [0, 2], [0, 3], [0, 4], [1, 5]]
    modele = Voisinage(*csr(train), n_morceaux=6)
    p, t, s = modele.candidats(*csr([[0, 1]]), Reglages(k=5, rho=1.0, puissance=1.0))
    morceaux, scores = par_playlist(p, t, s, 1)[0]
    assert morceaux[0] == 5 and set(morceaux) == {2, 3, 4, 5}
    assert scores == sorted(scores, reverse=True)
    assert not {0, 1} & set(morceaux)  # jamais un morceau visible


def test_voisins_k_limite_et_la_playlist_ne_vote_pas_pour_elle_meme():
    train = [[0, 1], [0, 2], [0, 1, 3]]
    modele = Voisinage(*csr(train), n_morceaux=4)
    # Requête = la ligne 0 elle-même : sans `lignes`, elle serait sa propre meilleure voisine.
    p, t, _ = modele.candidats(*csr([[0, 1]]), Reglages(k=1), lignes=[0])
    assert t.tolist() == [3]  # seule la ligne 2 vote (la plus proche après elle-même)
    p, t, _ = modele.candidats(*csr([[0, 1]]), Reglages(k=2), lignes=[0])
    assert sorted(t.tolist()) == [2, 3]


def test_voisins_mots_du_titre_servent_sans_morceau_visible():
    train = [[0, 1], [0, 1], [2, 3], [2, 3]]
    titres = ["rock", "rock", "jazz", "jazz"]
    modele = Voisinage(*csr(train), n_morceaux=4, titres=titres, min_mots=2)
    reglages = Reglages(k=2, poids_titre=1.0)
    p, t, _ = modele.candidats(*csr([[], [], []]), reglages, titres=["Jazz", None, "inconnu"])
    assert p.tolist() == [0, 0] and sorted(t.tolist()) == [2, 3]  # titres absents : rien
    assert t.max() < 4  # aucun mot ne sort comme candidat
    sans = modele.candidats(*csr([[]]), Reglages(k=2), titres=["jazz"])
    assert len(sans[0]) == 0  # poids_titre = 0 : le titre est ignoré


def test_voisins_ponderation_idf_et_lots():
    rng = np.random.default_rng(0)
    train = [rng.choice(40, 8, replace=False).tolist() for _ in range(60)]
    requetes = [rng.choice(40, 5, replace=False).tolist() for _ in range(7)]
    modele = Voisinage(*csr(train), n_morceaux=40)
    r = Reglages(k=10, ponderation="idf", lissage=5.0, exp_cible=0.3, lambda_position=0.5)
    entier = modele.candidats(*csr(requetes), r, n_candidats=12)
    par_lots = modele.candidats(*csr(requetes), r, n_candidats=12, lot=2)
    for a, b in zip(entier, par_lots, strict=True):
        assert a.tolist() == pytest.approx(b.tolist())
    assert np.bincount(entier[0]).max() <= 12
    for i, requete in enumerate(requetes):
        assert not set(requete) & set(entier[1][entier[0] == i].tolist())
    with pytest.raises(ValueError, match="Pondération inconnue"):
        modele.candidats(*csr(requetes), Reglages(ponderation="x"))


# ------------------------------------------------------------------ morceaux souvent réunis


def dense(train, n):
    x = np.zeros((len(train), n))
    for i, morceaux in enumerate(train):
        x[i, morceaux] = 1
    return x


def test_noyau_egal_a_la_formule_dense():
    rng = np.random.default_rng(1)
    train = [rng.choice(30, int(rng.integers(3, 12)), replace=False).tolist() for _ in range(80)]
    x = dense(train, 30)
    modele = Cooccurrence(*csr(train), n_morceaux=30)
    r = ReglagesCooc(gamma=0.7, a=0.4, b=0.6, k_voisins=None)
    pop, longueur = x.sum(axis=0), x.sum(axis=1)
    attendu = (x.T * longueur**-0.7) @ x / pop[None, :] ** 0.6
    np.fill_diagonal(attendu, 0)
    lignes = np.array([0, 3, 17])
    # Un budget minuscule force un lot par ligne : même résultat.
    for budget in (3e7, 1.0):
        obtenu = modele.noyau(lignes, r, budget=budget).toarray()
        assert obtenu == pytest.approx(attendu[lignes], rel=1e-5)
    # Score d'une requête : somme pondérée des lignes, n_i^-a côté requête.
    p, t, s = modele.candidats(*csr([[3, 17]]), r, n_candidats=30)
    score = (pop[[3, 17]] ** -0.4) @ attendu[[3, 17]]
    score[[3, 17]] = 0
    ordre = [j for j in np.lexsort((np.arange(30), -score)) if score[j] > 0]
    assert t.tolist() == ordre
    assert s.tolist() == pytest.approx(score[ordre].tolist(), rel=1e-5)


def test_noyau_tronque_position_et_noyau_fourni():
    rng = np.random.default_rng(2)
    train = [rng.choice(30, 8, replace=False).tolist() for _ in range(80)]
    modele = Cooccurrence(*csr(train), n_morceaux=30)
    r = ReglagesCooc(k_voisins=5, lambda_position=1.0, idf=True, puissance=0.5)
    requetes = csr([[1, 2, 3], [4, 5, 6]])
    utiles = np.unique(requetes[1])
    noyau = modele.noyau(utiles, r)
    assert np.diff(noyau.indptr).max() <= 5
    direct = modele.candidats(*requetes, r, ordonnee=[True, False])
    fourni = modele.candidats(*requetes, r, ordonnee=[True, False], noyau=(utiles, noyau))
    for a, b in zip(direct, fourni, strict=True):
        assert a.tolist() == b.tolist()
    sans_position = modele.candidats(*requetes, ReglagesCooc(k_voisins=5, idf=True, puissance=0.5))
    # La playlist 1 est « au hasard » : le poids de position ne la change pas.
    assert direct[2][direct[0] == 1].tolist() == sans_position[2][sans_position[0] == 1].tolist()
    assert direct[2][direct[0] == 0].tolist() != sans_position[2][sans_position[0] == 0].tolist()
    with pytest.raises(ValueError, match="ne couvre pas"):
        modele.candidats(*csr([[9]]), r, noyau=(utiles, noyau))


# ------------------------------------------------------------------ chaîne (lancer)


def test_sous_entree_et_reglages_par_scenario():
    from banc import candidats
    from banc.modeles import lancer

    vis = csr([[1, 2], [3], [4, 5, 6]])
    mas = csr([[7], [8, 9], [0]])
    e = candidats.Entree(
        "V",
        np.array(["a", "b", "c"]),
        np.array(["titre_10", "titre_1", "titre_10"], dtype=object),
        np.array(["x", None, "z"], dtype=object),
        np.array([10, 11, 12]),
        *vis,
        *mas,
    )
    sous = lancer.sous_entree(e, np.array([2, 0]))
    assert sous.playlist_id.tolist() == ["c", "a"] and sous.lignes.tolist() == [12, 10]
    assert sous.visibles_indptr.tolist() == [0, 3, 5]
    assert sous.visibles_indices.tolist() == [4, 5, 6, 1, 2]
    assert sous.masques_indices.tolist() == [0, 7]

    # Chaque scénario reçoit son réglage ; les triplets reviennent dans la numérotation complète.
    def calculer(sous, reglage):
        n = len(sous)
        return np.arange(n), np.full(n, reglage), np.ones(n, dtype=np.float32)

    p, t, _ = lancer.par_scenario(e, {"defaut": 100, "titre_1": 200}, calculer)
    assert dict(zip(p.tolist(), t.tolist(), strict=True)) == {0: 100, 2: 100, 1: 200}


def test_regle_d_adoption():
    from banc.modeles import lancer

    def mesure(score, moities, t10):
        return {
            "score": {"score": score},
            "moities": moities,
            "par_scenario": {"titre_10": {"score": t10}},
        }

    reference = mesure(0.150, [0.151, 0.149], 0.160)
    assert lancer.adopte(mesure(0.153, [0.153, 0.153], 0.161), reference)[0]
    assert not lancer.adopte(mesure(0.151, [0.152, 0.150], 0.161), reference)[0]  # gain < 0,002
    assert not lancer.adopte(mesure(0.153, [0.158, 0.148], 0.161), reference)[0]  # une moitié perd
    assert not lancer.adopte(mesure(0.153, [0.153, 0.153], 0.159), reference)[0]  # titre_10 perd


# ------------------------------------------------------------------ artistes et albums


def test_groupes_autres_morceaux_de_l_artiste_par_popularite():
    from banc.modeles.groupes import Groupes
    from banc.modeles.groupes import Reglages as RG

    # Artiste 0 : morceaux 0, 1, 2, 3 ; artiste 1 : 4, 5 ; artiste 2 : 6 ; le 7 est sans artiste.
    groupe = np.array([0, 0, 0, 0, 1, 1, 2, -1])
    train = [[0, 1, 4], [0, 1, 5], [0, 2, 4], [1, 4], [6, 7], [6, 7]]
    modele = Groupes(*csr(train), n_morceaux=8, groupe=groupe)
    # Requête : morceau 2 (artiste 0). Ses autres morceaux vus, du plus au moins fréquent : 0, 1.
    # Le 3 n'est dans aucune playlist : il ne sort jamais, même porté par une popularité externe
    # (en validation, un morceau absent de la vue est un morceau caché : ce serait une fuite).
    p, t, s = modele.candidats(*csr([[2]]), RG())
    assert t.tolist() == [0, 1] and s.tolist() == pytest.approx([1.0, 1.0])
    externe = np.array([0, 0, 0, 1.0, 0.5, 0, 0, 0])
    modele = Groupes(*csr(train), n_morceaux=8, groupe=groupe, externe=externe)
    p, t, s = modele.candidats(*csr([[2]]), RG(poids_externe=0.5))
    assert t.tolist() == [0, 1]
    # La popularité externe départage des morceaux vus : 0 et 1 sont chacun dans 3 playlists.
    externe = np.array([0, 1.0, 0, 0, 0, 0, 0, 0])
    modele = Groupes(*csr(train), n_morceaux=8, groupe=groupe, externe=externe)
    assert modele.candidats(*csr([[2]]), RG(poids_externe=0.5))[1].tolist() == [1, 0]
    # top = 1 : un seul morceau par artiste (le plus fréquent), le visible reste exclu.
    assert modele.candidats(*csr([[1]]), RG(top=1))[1].tolist() == [0]


def test_groupes_artistes_qui_vont_avec():
    from banc.modeles.groupes import Groupes
    from banc.modeles.groupes import Reglages as RG

    groupe = np.array([0, 0, 1, 1, 2, 2])
    # L'artiste 0 est toujours avec l'artiste 1, jamais avec l'artiste 2.
    train = [[0, 2], [1, 3], [0, 3], [4, 5], [4, 5]]
    modele = Groupes(*csr(train), n_morceaux=6, groupe=groupe)
    seuls = modele.candidats(*csr([[0]]), RG())[1].tolist()
    assert seuls == [1]
    p, t, s = modele.candidats(*csr([[0]]), RG(beta=0.5, k_voisins=5))
    assert t.tolist()[0] == 1 and set(t.tolist()) == {1, 2, 3}  # l'artiste lui-même d'abord
    assert not {4, 5} & set(t.tolist())


# ------------------------------------------------------------------ même début


def test_jumeaux_recopient_la_suite_dans_l_ordre():
    from banc import candidats
    from banc.modeles import jumeaux

    train = [
        [1, 2, 3, 10, 11, 12],  # même début que la requête 0 (trois morceaux, même ordre)
        [3, 2, 1, 20, 21],  # mêmes morceaux, autre ordre : pas une jumelle
        [1, 2, 9, 30],  # même début sur deux morceaux seulement
        [1, 2, 3],  # ligne de la requête elle-même (partie visible) : aucune suite
        [5, 40, 41],
    ]
    requetes = csr([[1, 2, 3], [5], [1, 2, 3]])
    r = jumeaux.Reglages(niveaux={0: 100.0, 2: 1.0})
    p, t, s = jumeaux.candidats(
        *csr(train), *requetes, r, lignes=[3, -1, -1], ordonnee=[True, True, False]
    )
    table = candidats.normaliser(p, t, s, requetes)
    par = {i: table.filter(table["playlist_idx"] == i)["track_idx"].to_list() for i in range(3)}
    # Requête 0 : la suite de la jumelle exacte d'abord, dans l'ordre, puis le niveau 2.
    assert par[0][:3] == [10, 11, 12] and set(par[0]) == {10, 11, 12, 9, 30}
    assert par[1] == [40, 41]  # un seul morceau visible : jumelle sur ce morceau
    assert par[2] == []  # morceaux tirés au hasard : la source se tait
    # Sans `lignes`, la ligne 3 ne peut donner que le morceau 3, déjà visible.
    sans = jumeaux.candidats(*csr(train), *requetes, r)
    assert sorted(set(sans[1][sans[0] == 0].tolist()) - {3}) == sorted(par[0])


# ------------------------------------------------------------------ paires ordonnées


def test_suites_propose_ce_qui_vient_apres():
    from banc.modeles.suites import Reglages as RS
    from banc.modeles.suites import Suites

    # Après le 1 viennent 2 (trois fois, juste après) puis 3 ; le 0 vient toujours AVANT le 1.
    train = [[0, 1, 2, 3], [0, 1, 2], [1, 2, 4], [], [5, 0, 1]]
    modele = Suites(*csr(train), n_morceaux=6)
    r = RS(fenetre=2, delta=1.0, a=0.0, b=0.0, derniers=1)
    noyau = modele.noyau([1], r).toarray()[0]
    assert noyau.tolist() == pytest.approx([0, 0, 3.0, 0.5, 0.5, 0])  # 2 : 3×1 ; 3 et 4 : 1/2
    p, t, s = modele.candidats(*csr([[0, 1], [0, 1], []]), r, ordonnee=[True, False, True])
    assert p.tolist() == [0, 0, 0] and t.tolist() == [2, 3, 4]  # la 2e est « au hasard » : rien
    # Fenêtre 1 : seulement le successeur immédiat ; lots d'une occurrence : même résultat.
    r1 = RS(fenetre=1, a=0.0, b=0.0, derniers=1)
    assert modele.noyau([1], r1, budget=1).toarray()[0].tolist() == [0, 0, 3.0, 0, 0, 0]
    # Deux derniers morceaux : le successeur du dernier pèse plus que celui de l'avant-dernier.
    r2 = RS(fenetre=1, a=0.0, b=0.0, derniers=2, decroissance=0.5)
    p, t, s = modele.candidats(*csr([[5, 2]]), r2)
    assert t.tolist() == [3, 4, 0] and s.tolist() == pytest.approx([1.0, 1.0, 0.5])


# ------------------------------------------------------------------ listes longues, votes


def test_voisins_par_lots_et_liste_longue():
    rng = np.random.default_rng(3)
    train = [rng.choice(200, 30, replace=False).tolist() for _ in range(120)]
    requetes = csr([rng.choice(200, 6, replace=False).tolist() for _ in range(9)])
    modele = Voisinage(*csr(train), n_morceaux=200)
    r = Reglages(k=40)
    court = modele.candidats(*requetes, r, n_candidats=20)
    long = modele.candidats(*requetes, r, n_candidats=150)
    assert np.bincount(long[0]).max() > 100  # la liste longue va au-delà de 100 candidats
    for i in range(9):  # la liste courte est le début de la liste longue
        assert court[1][court[0] == i].tolist() == long[1][long[0] == i][:20].tolist()
    lots = list(modele.par_lots(*requetes, r, n_candidats=150, lot=4))
    assert len(lots) == 3 and lots[0][0].dtype == np.int32
    assert np.concatenate([x[1] for x in lots]).tolist() == long[1].tolist()


def test_votes_de_groupes():
    # Voisines de la requête [0] : lignes 0 et 1 (elles contiennent le morceau 0).
    train = [[0, 1, 2], [0, 3], [4, 5]]
    groupe = np.array([7, 7, 2, 2, 9, -1])  # groupe 7 : morceaux 0 et 1 ; groupe 2 : 2 et 3
    modele = Voisinage(*csr(train), n_morceaux=6)
    p, g, v = modele.votes_groupes(*csr([[0]]), groupe, Reglages(k=5, puissance=1.0))
    votes = dict(zip(g.tolist(), v.tolist(), strict=True))
    assert set(votes) == {7, 2}  # le groupe 9 n'est dans aucune voisine
    # Ressemblance : 1/racine(3) pour la ligne 0, 1/racine(2) pour la ligne 1 (la plus proche).
    a, b = (1 / 3**0.5) / (1 / 2**0.5), 1.0
    assert votes[7] == pytest.approx(2 * a + 1 * b)  # deux morceaux du groupe 7 dans la ligne 0
    assert votes[2] == pytest.approx(1 * a + 1 * b)
    assert g.tolist()[0] == 7  # trié par vote décroissant
    seul = modele.votes_groupes(*csr([[0]]), groupe, Reglages(k=5), n_groupes=1)
    assert seul[1].tolist() == [7]


# ------------------------------------------------------------------ vote par passage


def test_vote_par_passage():
    from banc.modeles import voisins_pos

    # La voisine partage le morceau 0 ; le 1 est juste après lui, le 9 est loin derrière.
    train = [[0, 1, 2, 3, 4, 5, 6, 7, 8, 9], [0, 9], [20, 21]]
    vue = csr(train)
    modele = Voisinage(*vue, n_morceaux=30)
    requetes = csr([[0]])
    base = Reglages(k=5, puissance=1.0)
    # epsilon = 1 : exactement la source « voisins » (vote en bloc).
    bloc = voisins_pos.Reglages(epsilon=1.0, voisins=base)
    p, t, s = voisins_pos.candidats(modele, *vue, *requetes, bloc)
    reference = modele.candidats(*requetes, base)
    assert t.tolist() == reference[1].tolist()
    assert s.tolist() == pytest.approx(reference[2].tolist())
    assert t.tolist()[0] == 9  # en bloc, le 9 gagne : deux voisines le contiennent
    # epsilon = 0, sigma court : le morceau rangé juste après le morceau commun passe devant
    # dans la longue voisine ; le 9 garde le vote de la courte, où il suit aussi le 0.
    pres = voisins_pos.Reglages(sigma=1.0, epsilon=0.0, voisins=base)
    p, t, s = voisins_pos.candidats(modele, *vue, *requetes, pres)
    votes = dict(zip(t.tolist(), s.tolist(), strict=True))
    assert votes[1] > votes[2] > votes[3]  # le vote décroît avec la distance
    assert 0 not in votes  # jamais un morceau visible
    # `arriere` : ce qui précède le morceau commun compte moins.
    apres = voisins_pos.candidats(
        modele, *vue, *csr([[5]]), voisins_pos.Reglages(sigma=2.0, epsilon=0.0, voisins=base)
    )
    egal = dict(zip(apres[1].tolist(), apres[2].tolist(), strict=True))
    assert egal[4] == pytest.approx(egal[6])
    moins = voisins_pos.candidats(
        modele,
        *vue,
        *csr([[5]]),
        voisins_pos.Reglages(sigma=2.0, epsilon=0.0, arriere=0.5, voisins=base),
    )
    inegal = dict(zip(moins[1].tolist(), moins[2].tolist(), strict=True))
    assert inegal[4] == pytest.approx(0.5 * inegal[6])


def test_groupes_ne_proposent_jamais_un_morceau_absent_de_la_vue():
    from banc.modeles.groupes import Groupes
    from banc.modeles.groupes import Reglages as RG

    # Le morceau 3 (artiste 0) n'est dans aucune playlist : même porté par une forte
    # popularité externe, il ne doit jamais sortir (en validation, ce serait un caché).
    groupe = np.array([0, 0, 0, 0, 1, 1])
    externe = np.array([0, 0, 0, 1.0, 0, 0])
    train = [[0, 1, 4], [0, 2], [4, 5]]
    modele = Groupes(*csr(train), n_morceaux=6, groupe=groupe, externe=externe)
    for r in (RG(poids_externe=10.0), RG(poids_externe=10.0, beta=0.5, k_voisins=5)):
        p, t, s = modele.candidats(*csr([[0], [4]]), r)
        assert 3 not in t.tolist()
        assert set(t.tolist()) <= {0, 1, 2, 4, 5}


# ------------------------------------------------------------------ playlists sœurs


def test_soeurs_partagent_un_morceau_rare():
    from banc.modeles.soeurs import Reglages as RS
    from banc.modeles.soeurs import Soeurs

    # Le morceau 9 est rare (3 playlists : la requête, ligne 0, et les lignes 1 et 2) ;
    # le 0 est un tube (dans toutes) : il ne désigne aucune sœur.
    train = [[0, 9], [0, 9, 20, 21], [0, 9, 22], [0, 30], [0, 31], [0, 32]]
    modele = Soeurs(*csr(train), n_morceaux=40)
    requetes = csr([[0, 9]])
    p, t, s = modele.candidats(*requetes, RS(pop_max=5), lignes=[0])
    votes = dict(zip(t.tolist(), s.tolist(), strict=True))
    assert set(votes) == {20, 21, 22}  # rien des playlists qui ne partagent que le tube
    assert votes[20] == pytest.approx(1 / 2)  # 1 / (pop − 1), pop = 3
    # Deux morceaux rares partagés exigés : aucune sœur ne partage 2 morceaux rares.
    assert len(modele.candidats(*requetes, RS(min_partages=2), lignes=[0])[0]) == 0
    # pop_max = 2 : le 9 (pop 3) n'est plus assez rare.
    assert len(modele.candidats(*requetes, RS(pop_max=2), lignes=[0])[0]) == 0
    q, soeur, poids, partages = modele.soeurs(*requetes, RS(), lignes=[0])
    assert sorted(soeur.tolist()) == [1, 2] and partages.tolist() == [1, 1]
    # Sans `lignes`, la ligne 0 (elle-même) compte comme sœur mais n'apporte rien de neuf.
    assert set(modele.candidats(*requetes, RS())[1].tolist()) == {20, 21, 22}
    # exp_longueur : la sœur courte (ligne 2) pèse plus que la longue (ligne 1).
    p, t, s = modele.candidats(*requetes, RS(exp_longueur=1.0), lignes=[0])
    votes = dict(zip(t.tolist(), s.tolist(), strict=True))
    assert votes[22] > votes[20]


def test_groupes_depuis_un_vote_externe():
    from banc.modeles.groupes import Groupes
    from banc.modeles.groupes import Reglages as RG

    groupe = np.array([0, 0, 1, 1, 2, 2])
    train = [[0, 1, 2], [0, 2, 3], [4], [1, 5]]
    modele = Groupes(*csr(train), n_morceaux=6, groupe=groupe)
    # Vote externe : la playlist 0 vote pour le groupe 1 (2,0) et le groupe 2 (1,0).
    poids = sparse.csr_matrix(np.array([[0.0, 2.0, 1.0]], dtype=np.float32))
    p, t, s = modele.depuis_poids(poids, *csr([[3]]), RG(eta=1.0))
    # Groupe 1 : le 2 (2 playlists) vaut 2,0 ; le 3 est visible. Groupe 2 : 4 et 5 (1 playlist).
    assert t.tolist() == [2, 4, 5] and s.tolist() == pytest.approx([2.0, 1.0, 1.0])


# ------------------------------------------------------------------ cooccurrence pleine


def test_cooc_pleine_egale_la_formule_dense():
    from banc.modeles.cooc_pleine import CoocPleine
    from banc.modeles.cooc_pleine import Reglages as RP

    rng = np.random.default_rng(5)
    train = [rng.choice(40, int(rng.integers(3, 15)), replace=False).tolist() for _ in range(120)]
    x = dense(train, 40)
    r = RP(seuil=5, gamma=0.5, a=0.5, b=0.4)
    modele = CoocPleine(*csr(train), n_morceaux=40, reglages=r)
    pop, longueur = x.sum(axis=0), x.sum(axis=1)
    S = (x.T * longueur**-0.5) @ x
    np.fill_diagonal(S, 0)
    courant = pop >= 5
    requetes = [[1, 2, 3], [], [4]]
    pseudo = {1: np.array([7, 8]), 2: np.array([9])}  # titre seul (1) et titre + 1 (2)
    p, t, s = modele.candidats(*csr(requetes), pseudo=pseudo, n_candidats=40, exclure=None)
    for i, (vrais, extra) in enumerate(((requetes[0], []), ([], [7, 8]), (requetes[2], [9]))):
        votants = vrais + extra
        w = np.array([1.0] * len(vrais) + [1.0 if not vrais else 0.5] * len(extra))
        score = (w * pop[votants] ** -0.5) @ S[votants] * np.where(courant, pop, 1.0) ** -0.4
        score[~courant] = 0
        score[vrais] = 0
        attendu = [j for j in np.lexsort((np.arange(40), -score)) if score[j] > 0]
        assert t[p == i].tolist() == attendu
        assert s[p == i].tolist() == pytest.approx(score[attendu].tolist(), rel=1e-4)
    # Exclusion : les morceaux de la liste interdite disparaissent, sans autre changement.
    base = 41
    interdit = np.array([0 * base + t[p == 0][0]], dtype=np.int64)
    p2, t2, _ = modele.candidats(*csr(requetes), pseudo=pseudo, n_candidats=40, exclure=interdit)
    assert t2[p2 == 0].tolist() == t[p == 0][1:].tolist()


# ------------------------------------------------------------------ graines décorrélées


def test_poids_decorreles_et_vote_pondere():
    from banc.modeles import decorr

    # Trois graines : deux identiques (même vecteur), une orthogonale, une sans vecteur.
    v = np.array([[1, 0], [1, 0], [0, 1], [0, 0]], dtype=np.float32)
    w = decorr.poids(np.array([0, 4]), np.arange(4), v, lam=1.0)
    assert w.mean() == pytest.approx(1.0)
    assert w[0] == pytest.approx(w[1]) and w[2] > w[0]  # l'isolée vote plus que chaque jumelle
    assert w[3] == pytest.approx(w[2])  # sans vecteur : traitée comme isolée
    grand = decorr.poids(np.array([0, 4]), np.arange(4), v, lam=1e6)
    assert grand.tolist() == pytest.approx([1.0] * 4, rel=1e-4)  # lam grand : poids uniformes
    # Une seule graine : poids 1.
    assert decorr.poids(np.array([0, 1]), np.arange(1), v[:1], lam=1.0).tolist() == [1.0]
    # Dans `Voisinage`, des poids de 1 redonnent exactement la source d'origine.
    train = [[0, 1, 2], [0, 3], [2, 4], [1, 5]]
    modele = Voisinage(*csr(train), n_morceaux=6)
    req = csr([[0, 2]])
    a = modele.candidats(*req, Reglages(k=5))
    b = modele.candidats(*req, Reglages(k=5), graines=np.ones(2))
    assert a[1].tolist() == b[1].tolist() and a[2].tolist() == pytest.approx(b[2].tolist())
    c = modele.candidats(*req, Reglages(k=5, puissance=1.0), graines=np.array([1.0, 0.0]))
    assert 4 not in c[1].tolist()  # la graine 2 ne vote plus : la ligne [2, 4] ne compte plus
