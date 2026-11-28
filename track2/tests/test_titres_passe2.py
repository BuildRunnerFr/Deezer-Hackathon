"""Second passage : les propositions du titre servent de graines faibles au voisinage."""

from types import SimpleNamespace

import numpy as np
import polars as pl

from banc import candidats
from banc.titres import passe2


class Entree(SimpleNamespace):
    def __len__(self):
        return len(self.titres)

    @property
    def visibles(self):
        return self.visibles_indptr, self.visibles_indices


def _monde():
    """Morceaux 0-19 : famille A ; 20-39 : famille B. 60 playlists de 8 morceaux par famille."""
    rng = np.random.default_rng(0)
    listes = [rng.choice(20, 8, replace=False) + (20 if i >= 60 else 0) for i in range(120)]
    indptr = np.concatenate([[0], np.cumsum([len(x) for x in listes])])
    indices = np.concatenate(listes).astype(np.int32)
    titres = np.array(["a"] * 60 + ["b"] * 60, dtype=object)
    vue = candidats.Vue(indptr, indices, titres, 40)
    e = Entree(
        titres=np.array(["b", "b"], dtype=object),
        scenario=np.array(["titre_seul", "titre_1"], dtype=object),
        lignes=np.array([-1, -1]),
        visibles_indptr=np.array([0, 0, 1]),
        visibles_indices=np.array([25], dtype=np.int32),
    )
    # La source titre propose trois morceaux de la famille B à chaque playlist.
    titre = candidats.normaliser([0, 0, 0, 1, 1, 1], [21, 22, 23, 21, 22, 23],
                                 [0.9, 0.6, 0.3, 0.9, 0.6, 0.3])  # fmt: skip
    return vue, e, titre


def test_requetes_visibles_forts_graines_faibles():
    _, e, titre = _monde()
    r = passe2.Reglages(n_graines=2, poids=0.5, forme="score", gamma=1.0)
    indptr, indices, poids = passe2.requetes(e, np.array([0, 1]), titre, r)
    assert indptr.tolist() == [0, 2, 5]
    assert indices.tolist() == [21, 22, 25, 21, 22]
    assert np.allclose(poids, [0.5, 0.5 * 0.6 / 0.9, 1.0, 0.5, 0.5 * 0.6 / 0.9])


def test_second_passage_trouve_la_famille_sans_proposer_le_visible():
    vue, e, titre = _monde()
    for moteur in ("voisins", "cooc"):
        r = passe2.Reglages(n_graines=3, moteur=moteur, k=30, poids_titre=0.0)
        table = passe2.calculer(e, [0, 1], titre, passe2.construire_moteur(vue, moteur), r)
        assert set(table["playlist_idx"].to_list()) == {0, 1}
        tete = table.filter(pl.col("rang") <= 10)
        assert (tete["track_idx"] >= 20).all()  # la famille B, jamais la A
        assert 25 not in table.filter(pl.col("playlist_idx") == 1)["track_idx"].to_list()
        assert table["score"].max() <= 1.0 + 1e-6


def test_part_du_score_titre_remonte_ses_propositions():
    vue, e, titre = _monde()
    modele = passe2.construire_moteur(vue, "voisins")
    r = passe2.Reglages(n_graines=3, k=30, poids_titre=0.0, part_titre=5.0)
    table = passe2.calculer(e, [0], titre, modele, r)
    assert table.filter(pl.col("rang") == 1)["track_idx"].to_list() == [21]
