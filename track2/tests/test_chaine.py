"""La chaîne entière sur un faux `data/` : candidats de V et du test, mesures, fichiers de dépôt."""

import contextlib

import pytest
from test_cache import data_complet  # noqa: F401  (fixture réutilisée)

from banc import candidats, masquage, soumission
from banc.donnees import Playlist
from banc.modeles import etapes, lancer
from banc.modeles.cooccurrence import Reglages as RC
from banc.modeles.voisins_playlists import Reglages as RV


@pytest.fixture
def faux_data(data_complet, monkeypatch):  # noqa: F811
    data, _ = data_complet
    regle = masquage.regle_uniforme("essai", 35)
    masquage.figer_decoupe(data, regle, {"B": 60, "V": 30, "V2": 20}, graine=7)
    monkeypatch.setenv("BANC_DATA", str(data))
    monkeypatch.setattr(candidats, "racine", lambda: data / "_cache")
    monkeypatch.setattr(lancer, "reserver", lambda *a, **k: contextlib.nullcontext())
    voisins = {"defaut": RV(k=50, poids_titre=0.5), "titre_1": RV(k=20, poids_titre=1.0)}
    monkeypatch.setattr(etapes, "REGLAGES_VOISINS", voisins)
    monkeypatch.setattr(etapes, "REGLAGES_COOC", {"defaut": RC(k_voisins=100)})
    return data


def test_candidats_mesures_et_depots(faux_data):
    etapes.produire(["V", "test"])
    for decoupe in ("V", "test", "controles"):
        e = candidats.entree(decoupe)
        for source in ("voisins", "cooc"):
            table = candidats.lire(source, decoupe)
            assert table["rang"].max() <= 300 and table["playlist_idx"].max() < len(e)
    # Les sources ne voient jamais un morceau masqué de V dans la matrice.
    e, v = candidats.entree("V"), candidats.vue("V")
    for i in range(len(e)):
        ligne = v.indices[v.indptr[e.lignes[i]] : v.indptr[e.lignes[i] + 1]]
        masques = e.masques_indices[e.masques_indptr[i] : e.masques_indptr[i + 1]]
        assert not set(ligne.tolist()) & set(masques.tolist())

    mesures = etapes.mesurer("V")
    populaires = candidats.mesurer(candidats.lire("voisins", "V").head(0), e, v.populaires())
    for nom in ("voisins", "cooc", "union:voisins+cooc"):
        assert mesures[nom]["score"]["score"] > 2 * populaires["score"]["score"]
    union = mesures["union:voisins+cooc"]["plafonds"]["global"][300]["rappel"]
    assert union >= mesures["voisins"]["plafonds"]["global"][300]["rappel"] - 1e-9
    # Le titre sert quand aucun morceau n'est visible.
    assert mesures["voisins"]["par_scenario"]["titre_seul"]["recall"] > 0.3

    etapes.deposer()
    dossier = faux_data / "soumissions"
    fichiers = sorted(f.name[5:] for f in dossier.glob("*.csv"))
    assert fichiers == sorted(
        f"{nom}{suffixe}.csv"
        for nom in ("voisins", "cooc", "union-voisins-cooc")
        for suffixe in ("", "-avec-controles")
    )
    test = [Playlist("t0", None, []), Playlist("t1", None, []), Playlist("t2", None, [])]
    soumission.valider(next(dossier.glob("*-voisins.csv")), test)
    soumission.valider(
        next(dossier.glob("*-voisins-avec-controles.csv")), [*test, Playlist("c0", None, [])]
    )
