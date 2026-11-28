import pytest

from banc.donnees import Playlist
from banc.masquage import creer_validation
from banc.modeles import MODELES
from banc.modeles import cooccurrence as cooc
from banc.score import calculer_score


@pytest.fixture(scope="module")
def validation(playlists):
    return creer_validation(playlists, 100)


@pytest.mark.parametrize("nom", sorted(MODELES))
def test_cinquante_titres_distincts_sans_titre_fourni(nom, validation):
    predictions = MODELES[nom](validation.entrainement)(validation.visibles)
    assert set(predictions) == {p.playlist_id for p in validation.visibles}
    for visible in validation.visibles:
        titres = predictions[visible.playlist_id]
        assert len(titres) == 50
        assert len(set(titres)) == 50
        assert not set(titres) & set(visible.morceaux)


@pytest.mark.parametrize("nom", sorted(MODELES))
def test_playlist_vide_et_titre_inconnu(nom, validation):
    inconnue = Playlist("x", None, ["jamais-vu"])
    predictions = MODELES[nom](validation.entrainement)([Playlist("v", None, []), inconnue])
    assert len(set(predictions["v"])) == 50
    assert len(set(predictions["x"])) == 50
    assert "jamais-vu" not in predictions["x"]


def test_cooccurrence_bat_les_populaires(validation):
    # Les tubes sont dans toutes les playlists : les populaires ne devinent presque rien ;
    # la cooccurrence retrouve le groupe du titre fourni.
    scores = {}
    for nom in ("populaires", "cooccurrence"):
        predictions = MODELES[nom](validation.entrainement)(validation.visibles)
        scores[nom] = calculer_score(predictions, validation.masques).score
    assert scores["cooccurrence"] > 2 * scores["populaires"]


def test_cooccurrence_repli_sur_les_populaires_quand_peu_de_candidats():
    # Le seul voisin de « a » est « b » : les 49 autres places viennent du classement populaire.
    entrainement = [Playlist(f"p{i}", None, ["a", "b"]) for i in range(2)]
    entrainement += [Playlist(f"q{i}", None, [f"z{j}" for j in range(60)]) for i in range(3)]
    titres = cooc.entrainer(entrainement)([Playlist("v", None, ["a"])])["v"]
    assert titres[0] == "b"
    assert len(set(titres)) == 50 and "a" not in titres


def test_penalite_de_popularite():
    # « a » est avec « t » dans 4 playlists et avec « n » dans 3 ; « t » est dans 100 playlists
    # (très populaire), « n » dans 3 seulement. S[a, j] = C[a, j] / (n_a^alpha * n_j^(1 - alpha)).
    # alpha = 1 : t = 4/4 = 1 contre n = 3/4 -> t devant (aucune pénalité sur le candidat).
    # alpha = 0 : t = 4/100 = 0,04 contre n = 3/3 = 1 -> n devant (popularité pénalisée à fond).
    entrainement = [Playlist(f"p{i}", None, ["a", "t", "n"]) for i in range(3)]
    entrainement += [Playlist("p3", None, ["a", "t"])]
    entrainement += [Playlist(f"q{i}", None, ["t", f"f{i}", f"f{i}b"]) for i in range(96)]
    visible = [Playlist("v", None, ["a"])]
    sans_penalite = cooc.entrainer(entrainement, alpha=1.0)(visible)["v"]
    avec_penalite = cooc.entrainer(entrainement, alpha=0.0)(visible)["v"]
    assert sans_penalite[:2] == ["t", "n"]
    assert avec_penalite[:2] == ["n", "t"]
