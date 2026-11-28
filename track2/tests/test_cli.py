import csv

from banc import donnees
from banc.cli import main


def test_lecture_des_partitions_en_chaines(dossier_data):
    train = donnees.lire_entrainement(dossier_data)
    test = donnees.lire_test(dossier_data)
    assert len(train) == 500  # les deux partitions
    assert all(isinstance(p.playlist_id, str) for p in train)
    assert len(test) == 12
    assert test[0].titre is None and test[0].morceaux == []
    assert test[1].titre is not None and len(test[1].morceaux) == 2


def test_evaluer(dossier_data, capsys):
    code = main(
        [
            "evaluer",
            "--data",
            str(dossier_data),
            "--modele",
            "cooccurrence",
            "--n-validation",
            "100",
        ]
    )
    sortie = capsys.readouterr().out
    assert code == 0
    assert "Score global" in sortie
    assert "titre_25_hasard" in sortie


def test_soumettre(dossier_data, tmp_path, capsys):
    sortie = tmp_path / "submissions" / "test.csv"
    code = main(
        [
            "soumettre",
            "--data",
            str(dossier_data),
            "--modele",
            "cooccurrence",
            "--sortie",
            str(sortie),
        ]
    )
    assert code == 0
    with sortie.open(encoding="utf-8", newline="") as f:
        lignes = list(csv.reader(f))
    assert lignes[0] == ["playlist_id", "rank", "track_id"]
    assert len(lignes) == 1 + 12 * 50


def test_donnees_absentes(tmp_path, capsys):
    assert main(["evaluer", "--data", str(tmp_path), "--modele", "populaires"]) == 1
    assert "Erreur" in capsys.readouterr().out
