import pytest

from banc import soumission
from banc.donnees import Playlist

TEST = [Playlist("a", "A", ["fourni-1", "fourni-2"]), Playlist("b", None, [])]


def predictions_valides():
    return {p.playlist_id: [f"{p.playlist_id}-{i}" for i in range(50)] for p in TEST}


def ecrire_lignes(chemin, lignes, entete="playlist_id,rank,track_id"):
    chemin.write_text("\n".join([entete, *lignes]) + "\n", encoding="utf-8")


def lignes_valides(sauf=None, ajout=()):
    lignes = [f"{pid},{i + 1},{pid}-{i}" for pid in ("a", "b") for i in range(50)]
    return [ligne for ligne in lignes if ligne != sauf] + list(ajout)


def test_csv_valide_ecrit_et_relu(tmp_path):
    chemin = tmp_path / "sous" / "soumission.csv"
    soumission.ecrire(predictions_valides(), TEST, chemin)
    lignes = chemin.read_text(encoding="utf-8").splitlines()
    assert lignes[0] == "playlist_id,rank,track_id"
    assert lignes[1] == "a,1,a-0"
    assert len(lignes) == 1 + 100


def test_ecrire_refuse_un_morceau_fourni(tmp_path):
    predictions = predictions_valides()
    predictions["a"][10] = "fourni-2"
    with pytest.raises(ValueError, match="déjà fourni"):
        soumission.ecrire(predictions, TEST, tmp_path / "s.csv")


def test_ecrire_refuse_un_doublon(tmp_path):
    predictions = predictions_valides()
    predictions["b"][5] = predictions["b"][4]
    with pytest.raises(ValueError, match="en double"):
        soumission.ecrire(predictions, TEST, tmp_path / "s.csv")


def test_ecrire_refuse_49_titres(tmp_path):
    predictions = predictions_valides()
    predictions["b"] = predictions["b"][:49]
    with pytest.raises(ValueError, match="50 lignes"):
        soumission.ecrire(predictions, TEST, tmp_path / "s.csv")


def test_ecrire_refuse_une_playlist_absente(tmp_path):
    predictions = predictions_valides()
    del predictions["b"]
    with pytest.raises(ValueError, match="playlist b absente"):
        soumission.ecrire(predictions, TEST, tmp_path / "s.csv")


def test_valider_refuse_une_mauvaise_entete(tmp_path):
    chemin = tmp_path / "s.csv"
    ecrire_lignes(chemin, lignes_valides(), entete="id,rang,titre")
    with pytest.raises(ValueError, match="en-tête"):
        soumission.valider(chemin, TEST)


def test_valider_refuse_des_rangs_dans_le_desordre(tmp_path):
    chemin = tmp_path / "s.csv"
    lignes = lignes_valides()
    lignes[0], lignes[1] = lignes[1], lignes[0]
    ecrire_lignes(chemin, lignes)
    with pytest.raises(ValueError, match="rangs 1 à 50"):
        soumission.valider(chemin, TEST)


def test_valider_refuse_une_playlist_inconnue(tmp_path):
    chemin = tmp_path / "s.csv"
    ecrire_lignes(chemin, lignes_valides(ajout=["zzz,1,x"]))
    with pytest.raises(ValueError, match="inconnue du test"):
        soumission.valider(chemin, TEST)


def test_valider_accepte_un_csv_correct(tmp_path):
    chemin = tmp_path / "s.csv"
    ecrire_lignes(chemin, lignes_valides())
    soumission.valider(chemin, TEST)
