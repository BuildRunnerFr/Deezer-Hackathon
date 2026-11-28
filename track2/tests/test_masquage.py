from collections import Counter

from banc.donnees import Playlist
from banc.masquage import LONGUEUR_MIN, SCENARIOS, creer_validation, repartir

PAR_NOM = {s.nom: s for s in SCENARIOS}


def test_proportions_du_test_a_7000():
    assert repartir(7000) == [702, 682, 710, 722, 3500, 684]


def test_repartition_somme_toujours_au_total():
    for total in (1, 7, 100, 333, 700, 6999):
        assert sum(repartir(total)) == total


def test_proportions_de_la_validation(playlists):
    validation = creer_validation(playlists, 100)
    comptes = Counter(validation.scenarios.values())
    assert [comptes[s.nom] for s in SCENARIOS] == repartir(100)
    assert len(validation.visibles) == 100


def test_proportions_sur_7000_playlists():
    longues = [Playlist(f"p{i}", "t", [f"s{j}" for j in range(LONGUEUR_MIN)]) for i in range(7000)]
    comptes = Counter(creer_validation(longues, 7000).scenarios.values())
    assert [comptes[s.nom] for s in SCENARIOS] == [702, 682, 710, 722, 3500, 684]


def test_rien_de_masque_ne_fuit_dans_le_visible(playlists):
    validation = creer_validation(playlists, 150)
    originales = {p.playlist_id: p for p in playlists}
    for visible in validation.visibles:
        masque = validation.masques[visible.playlist_id]
        scenario = PAR_NOM[validation.scenarios[visible.playlist_id]]
        complete = originales[visible.playlist_id].morceaux
        assert not set(visible.morceaux) & set(masque)
        assert set(visible.morceaux) | set(masque) == set(complete)
        assert len(masque) >= 10
        assert len(visible.morceaux) == scenario.nb_visibles
        assert (visible.titre is not None) == scenario.avec_titre
        if scenario.hasard:  # ordre conservé : le visible est une sous-suite de la playlist
            positions = [complete.index(m) for m in visible.morceaux]
            assert positions == sorted(positions)
        else:  # les premiers morceaux, dans l'ordre
            assert visible.morceaux == complete[: scenario.nb_visibles]


def test_validation_retiree_de_l_entrainement(playlists):
    validation = creer_validation(playlists, 100)
    ids_validation = {p.playlist_id for p in validation.visibles}
    ids_train = {p.playlist_id for p in validation.entrainement}
    assert not ids_validation & ids_train
    assert len(ids_train) == len(playlists) - 100


def test_graine_reproductible(playlists):
    a = creer_validation(playlists, 100, graine=7)
    b = creer_validation(playlists, 100, graine=7)
    c = creer_validation(playlists, 100, graine=8)
    assert (a.visibles, a.masques, a.scenarios) == (b.visibles, b.masques, b.scenarios)
    assert a.visibles != c.visibles


def test_playlists_trop_courtes_ecartees():
    courtes = [Playlist(f"c{i}", "t", [f"s{j}" for j in range(LONGUEUR_MIN - 1)]) for i in range(5)]
    longues = [Playlist(f"l{i}", "t", [f"s{j}" for j in range(LONGUEUR_MIN)]) for i in range(5)]
    validation = creer_validation(courtes + longues, 5)
    assert {p.playlist_id for p in validation.visibles} == {f"l{i}" for i in range(5)}
