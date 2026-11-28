from banc import journal
from banc.score import Score


def test_une_ligne_par_experience(tmp_path):
    chemin = tmp_path / "j" / "experiences.jsonl"
    for modele, valeur in (("populaires", 0.03), ("voisins", 0.15), ("voisins", 0.12)):
        ligne = journal.journaliser(
            session="test",
            modele=modele,
            parametres={"k": 50, "titre": "été"},
            decoupe="V",
            score=Score(ndcg=valeur * 1.2, recall=valeur * 0.8, score=valeur),
            par_scenario={"titre_seul": Score(0.1, 0.05, 0.0667)},
            duree_s=1.234,
            memoire_max_mo=512.4,
            chemin=chemin,
        )
    assert ligne["score"] == 0.12 and ligne["duree_s"] == 1.23 and ligne["memoire_max_mo"] == 512
    lues = journal.lire(chemin)
    assert [li["modele"] for li in lues] == ["populaires", "voisins", "voisins"]
    assert lues[0]["parametres"]["titre"] == "été"
    assert lues[0]["par_scenario"]["titre_seul"]["recall"] == 0.05
    assert set(lues[0]) >= {"heure", "session", "modele", "decoupe", "score", "ndcg", "recall"}
    assert not chemin.with_suffix(".jsonl.verrou").exists()


def test_meilleurs_garde_le_meilleur_par_modele(tmp_path):
    chemin = tmp_path / "experiences.jsonl"
    essais = (("a", "V", 0.1), ("a", "V", 0.3), ("b", "V", 0.2), ("b", "V2", 0.9))
    for modele, decoupe, valeur in essais:
        journal.journaliser(
            session="t",
            modele=modele,
            parametres={},
            decoupe=decoupe,
            score={"score": valeur, "ndcg": valeur, "recall": valeur},
            chemin=chemin,
        )
    assert [(li["modele"], li["score"]) for li in journal.meilleurs("V", chemin)] == [
        ("a", 0.3),
        ("b", 0.2),
    ]


def test_ligne_abimee_ignoree(tmp_path):
    chemin = tmp_path / "experiences.jsonl"
    chemin.write_text('{"modele": "a"}\n{coupé\n', encoding="utf-8")
    assert journal.lire(chemin) == [{"modele": "a"}]
    assert journal.lire(tmp_path / "absent.jsonl") == []


def test_chrono_mesure_duree_et_memoire():
    with journal.Chrono() as chrono:
        sum(range(1000))
    assert chrono.duree_s >= 0 and chrono.memoire_max_mo > 1
