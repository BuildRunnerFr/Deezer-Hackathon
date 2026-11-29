import numpy as np

from banc.mac_titouan import paroles


def encodeur_factice(textes):
    """Vecteur déterministe par texte (aucun modèle) : un texte donné, un vecteur donné."""
    sortie = []
    for t in textes:
        rng = np.random.default_rng(sum(map(ord, t)))
        sortie.append(rng.normal(size=8))
    return np.array(sortie)


def test_selection_garde_texte_connu_et_seuil():
    entiers = np.array([3, -1, 1, 2, 3, 0])
    textes = np.array(["a", "b", "c", "  ", "a bis", None], dtype=object)
    comptes = np.array([5, 4, 9, 2])
    m, t = paroles.selection(entiers, textes, comptes, seuil=3)
    assert m.tolist() == [1]  # 3 : compte 2 < 3 ; 2 : texte vide ; 0 : pas de texte
    assert t == ["c"]


def test_encoder_par_tranches_reprend(tmp_path):
    textes = [f"texte {i}" for i in range(23)]
    appels = []

    def compteur(lot):
        appels.append(len(lot))
        return encodeur_factice(lot)

    v = paroles.encoder_par_tranches(textes, compteur, tmp_path, tranche=10)
    assert v.shape == (23, 8) and v.dtype == np.float16
    assert np.allclose(np.linalg.norm(v.astype(np.float32), axis=1), 1, atol=1e-2)
    assert appels == [10, 10, 3]
    (tmp_path / "tranche_0001.npy").unlink()
    v2 = paroles.encoder_par_tranches(textes, compteur, tmp_path, tranche=10)
    assert appels == [10, 10, 3, 10]  # seule la tranche effacée est recalculée
    assert np.array_equal(v, v2)


def test_profils_et_voisins_exacts_sans_visible():
    rng = np.random.default_rng(0)
    morceaux = np.array([0, 2, 3, 5, 6, 7, 9])
    vecteurs = paroles.normaliser_lignes(rng.normal(size=(len(morceaux), 4))).astype(np.float16)
    pos = paroles.position(morceaux, 10)
    vis_indptr = np.array([0, 2, 3, 4])
    vis_indices = np.array([0, 2, 1, 4])  # playlist 1 : morceau 1 non encodé ; 2 : 4 non encodé
    prof, a = paroles.profils(vis_indptr, vis_indices, pos, vecteurs)
    assert a.tolist() == [True, False, False]
    attendu = vecteurs[[0, 1]].astype(np.float32).sum(0)
    assert np.allclose(prof[0], attendu / np.linalg.norm(attendu), atol=1e-5)
    autorise = morceaux != 9  # 9 interdit (compte 0 dans la vue)
    pi, ti, sc = paroles.voisins(
        prof, a, vecteurs, morceaux, autorise, vis_indptr, vis_indices, pos, k=3, lot=1
    )
    assert set(pi.tolist()) == {0}
    assert not ({0, 2, 9} & set(ti.tolist()))
    restants = [j for j, mo in enumerate(morceaux) if mo not in (0, 2, 9)]
    s = vecteurs[restants].astype(np.float32) @ prof[0]
    meilleurs = morceaux[np.array(restants)[np.argsort(-s)[:3]]]
    assert sorted(ti.tolist()) == sorted(meilleurs.tolist())


def test_ventiler_hors_union_par_groupe():
    m_indptr = np.array([0, 2, 4, 5])
    m_indices = np.array([1, 2, 3, 4, 5])
    source = np.array([True, True, False, True, False])
    union = np.array([True, False, False, False, True])
    r = paroles.ventiler(m_indptr, m_indices, source, union, ["fr", "br", "fr"], [0, 1, 2])
    assert r["TOUT"]["hors_union"] == 2 and r["TOUT"]["caches"] == 5
    assert r["fr"]["hors_union"] == 1 and r["fr"]["caches"] == 3
    assert abs(r["fr"]["points"] - 100 / 3) < 1e-9
    assert abs(r["br"]["rappel"] - 0.5) < 1e-9
    assert abs(r["TOUT"]["rappel_union_plus"] - (1 + 0.5 + 1) / 3) < 1e-9


def test_encoder_par_tranches_appelle_apres_chaque_tranche(tmp_path):
    vus = []
    textes = [f"t{i}" for i in range(25)]
    paroles.encoder_par_tranches(
        textes, encodeur_factice, tmp_path, tranche=10,
        apres=lambda fin, tr: vus.append((fin, sum(len(x) for x in tr))),
    )  # fmt: skip
    assert vus == [(10, 10), (20, 20), (25, 25)]
