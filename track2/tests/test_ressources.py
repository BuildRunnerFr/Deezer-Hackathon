import json
import os

import psutil
import pytest

from banc import ressources

MORT = {
    "genre": "gpu",
    "pid": 2**22 + 12345,
    "pid_cree": 0.0,
    "session": "x",
    "travail": "planté",
    "memoire_go": 4.0,
    "debut": "2026-11-28T10:00:00",
}


def test_un_seul_travail_gpu(tmp_path):
    with ressources.reserver("gpu", 0.01, "essai", "s1", dossier=tmp_path, marge_go=0):
        assert [v["genre"] for v in ressources.etat(tmp_path)] == ["gpu"]
        with pytest.raises(ressources.RessourceRefusee, match="place"):
            ressources.prendre("gpu", 0.01, "second", "s2", dossier=tmp_path, marge_go=0)
    assert ressources.etat(tmp_path) == []


def test_deux_travaux_lourds_au_plus(tmp_path):
    a = ressources.prendre("lourd", 0.01, "a", "s1", dossier=tmp_path, marge_go=0)
    b = ressources.prendre("lourd", 0.01, "b", "s2", dossier=tmp_path, marge_go=0)
    with pytest.raises(ressources.RessourceRefusee):
        ressources.prendre("lourd", 0.01, "c", "s3", dossier=tmp_path, marge_go=0)
    ressources.rendre(a)
    c = ressources.prendre("lourd", 0.01, "c", "s3", dossier=tmp_path, marge_go=0)
    verrou = json.loads(c.read_text(encoding="utf-8"))
    assert verrou["pid"] == os.getpid() and verrou["memoire_go"] == 0.01
    ressources.rendre(b)
    ressources.rendre(c)


def test_verrou_mort_supprime(tmp_path):
    (tmp_path / "gpu-0.json").write_text(json.dumps(MORT), encoding="utf-8")
    assert ressources.etat(tmp_path) == []
    # PID vivant mais réutilisé par un autre processus (heure de création différente) : mort aussi.
    reutilise = MORT | {"pid": os.getpid()}
    (tmp_path / "gpu-0.json").write_text(json.dumps(reutilise), encoding="utf-8")
    with ressources.reserver("gpu", 0.01, "vivant", "s", dossier=tmp_path, marge_go=0) as fichier:
        assert json.loads(fichier.read_text(encoding="utf-8"))["travail"] == "vivant"


def test_refus_si_memoire_insuffisante(tmp_path):
    total_go = psutil.virtual_memory().total / 2**30
    with pytest.raises(ressources.RessourceRefusee, match="Mémoire insuffisante"):
        ressources.prendre("lourd", total_go * 2, "trop gros", "s", dossier=tmp_path)
    assert list(tmp_path.glob("*.json")) == []


def test_memoire_reservee_par_un_autre_est_decomptee(tmp_path):
    libre = ressources.memoire_disponible_go(tmp_path)
    autre = psutil.Process(os.getppid())  # un processus vivant qui n'est pas le nôtre
    verrou = MORT | {"genre": "lourd", "pid": autre.pid, "pid_cree": autre.create_time()}
    verrou["memoire_go"] = 100.0
    (tmp_path / "lourd-0.json").write_text(json.dumps(verrou), encoding="utf-8")
    assert ressources.memoire_disponible_go(tmp_path) < libre - 50


def test_genre_inconnu(tmp_path):
    with pytest.raises(ValueError):
        ressources.prendre("disque", 1, "x", "s", dossier=tmp_path)
