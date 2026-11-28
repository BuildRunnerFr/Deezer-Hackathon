"""La chaîne entière sur un faux `data/` : candidats de V et du test, mesures, fichiers de dépôt."""

import contextlib

import polars as pl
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
    dossier = faux_data / "_soumissions"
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


def test_un_pli_b2_lit_sa_propre_vue(faux_data, monkeypatch):
    """`candidats.vue` passe la découpe à `cache.charger_generateurs` : un pli B2 reçoit sa vue,
    B, V, V2 la vue commune (inchangée)."""
    from banc import cache

    appels = []
    vraie = cache.charger_generateurs

    def espion(*args, decoupe=None, **kwargs):
        appels.append(decoupe)
        return vraie(*args, **kwargs)  # le faux data/ n'a pas de pli : vue commune

    monkeypatch.setattr(cache, "charger_generateurs", espion)
    commune = candidats.vue("V")
    candidats.vue("B2a")
    assert appels == ["V", "B2a"]
    monkeypatch.setattr(cache, "charger_generateurs", vraie)
    assert (candidats.vue("V").indices == commune.indices).all()


def test_liste_longue_des_voisins(faux_data):
    """`voisins_<n>` va au-delà de 300 et ses 300 premiers sont ceux de `voisins`."""
    etapes.produire(["V"], ("voisins",))
    etapes.produire_long(["V"], n=400)
    court, long = candidats.lire("voisins", "V"), candidats.lire("voisins_400", "V")
    assert long["rang"].max() > 300 and long["rang"].max() <= 400
    assert candidats.hors_vue(long, candidats.vue("V").comptes()) == 0
    # Mêmes scores rang par rang ; à score égal, la coupe à 300 ou à 400 peut garder d'autres
    # morceaux ex æquo, donc on compare les morceaux seulement au-dessus du dernier score gardé.
    tete = long.filter(long["rang"] <= 300)
    assert tete.select("playlist_idx", "rang").equals(court.select("playlist_idx", "rang"))
    assert tete["score"].to_numpy() == pytest.approx(court["score"].to_numpy(), rel=1e-6)
    seuil = court.group_by("playlist_idx").agg(pl.col("score").min().alias("plancher"))
    au_dessus = [
        t.join(seuil, on="playlist_idx").filter(pl.col("score") > pl.col("plancher") * 1.000001)
        for t in (tete, court)
    ]
    assert (
        au_dessus[0]
        .select("playlist_idx", "track_idx")
        .sort(["playlist_idx", "track_idx"])
        .equals(
            au_dessus[1].select("playlist_idx", "track_idx").sort(["playlist_idx", "track_idx"])
        )
    )


def test_liste_longue_ecrite_au_fil_de_l_eau(faux_data, monkeypatch):
    """Un seul réglage : écriture lot par lot, même contenu qu'une écriture d'un bloc."""
    monkeypatch.setattr(etapes, "REGLAGES_VOISINS", {"defaut": RV(k=50, poids_titre=0.5)})
    etapes.produire_long(["V"], n=400, nom="par_lots")
    par_lots = candidats.lire("par_lots", "V")
    e, v = candidats.entree("V"), candidats.vue("V")
    modele = etapes.Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
    r = etapes.REGLAGES_VOISINS["defaut"]
    p, t, s = modele.candidats(*e.visibles, r, e.lignes, e.titres, e.ordonnee, n_candidats=400)
    bloc = candidats.normaliser(p, t, s, e.visibles, n_max=400)
    assert par_lots.equals(bloc)
    assert candidats.hors_vue(par_lots, v.comptes()) == 0


def test_cooc_pleine_ecrite_sans_hors_vue(faux_data):
    etapes.produire_cooc_pleine(["V"])
    table = candidats.lire("cooc_pleine", "V")
    assert len(table) and table["rang"].max() <= 300
    assert candidats.hors_vue(table, candidats.vue("V").comptes()) == 0
