"""Rejoue le meilleur dépôt validé du track 2 : `2128-arbitre-final+f12.csv` (21h53, 0,206 au public).

    # Léger (moins d'une minute, moins de 1 Go) : refait le CSV à partir de ce qui est gardé
    # dans `RACINE/arbitre`, le compare octet par octet au fichier déposé, puis le passe à
    # `predictions()` du script officiel `data/_officiel/evaluate.py`.
    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --verifier-seulement

    # Complet : rejoue la chaîne du reclasseur depuis les fichiers de candidats (plusieurs heures,
    # jusqu'à 8 Go de mémoire), dans une racine à part, puis la même vérification.
    uv run --no-sync python -X utf8 scripts/reproduire_depot.py --tout --sortie E:/repro [--montrer]

Ce que le dépôt contient : le reclasseur `arbitre-final` (LightGBM lambdarank, 300 arbres, 109
variables, 12 sources de candidats) appris sur B entier + V, puis, dans chaque playlist, la
moyenne de ses scores centrés-réduits avec ceux du reclasseur `arbitre-f12` (200 premiers de
chacun), listes courtes complétées par `voisins`.

Vérification légère, trois niveaux :
1. `pred_test_arbitre-final+f12.npy` (entiers internes) -> CSV : identique au dépôt ?
2. moyenne refaite depuis `classement_test_arbitre-final.parquet` et `..._arbitre-f12.parquet`
   -> mêmes prédictions et même CSV ?
3. le CSV passe `predictions()` du script officiel (7 000 playlists, 50 morceaux distincts).

Chaîne complète (`--tout`), dans cet ordre, chaque étape est un script de `scripts/` :
  f12  : `arbitre_chaine.py`, 12 sources avec `deuxtours`, B une playlist sur 2, 25 % des négatifs
  g12  : `arbitre_chaine.py`, `deuxtours_b2` au lieu de `deuxtours`, plus le second passage
  g12b : `arbitre_chaine.py`, mêmes tables V, V2, test que g12, B entier à 10 % des négatifs
  final: `arbitre_final.py`, appris sur B entier + V, contrôlé une fois sur V2, moyenne avec f12
Prérequis, déjà présents sur le PC d'Adem : socle (`python -m banc.cache`), découpe
(`python -m banc.masquage`), œuvres (`python -m banc.oeuvres`), signaux (`python -m banc.signaux`)
et les fichiers `RACINE/candidats/<V|V2|B|test>/<source>.parquet` des 13 sources (leur `.json`
dit qui les a faits et avec quels réglages ; `vecteurs_propages` et `deuxtours*` viennent du Mac
d'Ethan). La chaîne écrit dans `--sortie` : les dossiers de `RACINE` y sont reliés (jonctions),
sauf `arbitre`, `soumissions` et `journal`, neufs, pour ne jamais écraser les originaux.

Code : les tables f12 et g12 ont été faites entre 19h30 et 21h15 avec du code alors non commité,
rassemblé dans `6e55574` (21h16) ; le commit le plus proche du dépôt (21h28) est `41ac9dd`
(21h32), qui ne change que `arbitre_moyenne.py`. Depuis, `paires` a gagné des variables : pour
rejouer à l'identique, extraire ce commit (`git worktree add <dossier> 41ac9dd`) et passer
`--code <dossier>/track2`. Le script s'arrête si les variables du nouveau modèle diffèrent de
celles du dépôt. LightGBM a sa graine et ses fils fixés (12) : même code, mêmes tables, mêmes
arbres attendus ; c'est une attente, pas encore une mesure.
"""

import argparse
import hashlib
import importlib.util
import json
import os
import subprocess
import sys
import tempfile
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats
from banc.arbitre import depot, reclasseur, suivi

NOM = "arbitre-final+f12"
CSV_DEPOSE = "2128-arbitre-final+f12.csv"
EMPREINTE = "c98ca35a4183e89658a08936d1f9774abf06ee9c24465efc4e55cc9f6419fef3"  # sha256
OFFICIEL = Path(__file__).resolve().parents[2] / "data" / "_officiel" / "evaluate.py"

BASE = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album", "vecteurs_propages"]
FIN = ["artiste_vote", "titre_passe2", "voisins_oeuvre"]
SOURCES_F12 = [*BASE, "deuxtours", *FIN]
SOURCES_G12 = [*BASE, "deuxtours_b2", *FIN]
COMMUNS = ["--troncature", "300", "--poids-idcg", "--paires", "--oeuvres", "--signaux",
           "--contexte", "--classements", "--depot"]  # fmt: skip
ETAPES = [
    ("f12", "arbitre_chaine.py", ["--sources", *SOURCES_F12, "--prefixe", "f12",
     "--nom", "arbitre-f12", "--train-b", "2", "--part-negatifs", "0.25", *COMMUNS]),
    ("g12", "arbitre_chaine.py", ["--sources", *SOURCES_G12, "--prefixe", "g12",
     "--nom", "arbitre-g12", "--train-b", "2", "--part-negatifs", "0.25", "--deux-passes",
     *COMMUNS]),
    ("g12b", "arbitre_chaine.py", ["--sources", *SOURCES_G12, "--prefixe", "g12",
     "--nom", "arbitre-g12b", "--train-b", "1", "--part-negatifs", "0.1", "--deux-passes",
     *COMMUNS]),
    ("final", "arbitre_final.py", ["--modele", "arbitre-g12b", "--train", "B:g12_pas1_n10",
     "--plus-v", "V:g12_pair", "V:g12_impair", "--part-negatifs-v", "0.1",
     "--nom", "arbitre-final", "--v2", "V2:g12", "--test", "test:g12",
     "--moyenne-avec", "arbitre-f12"]),
]  # fmt: skip
VARIABLES_ATTENDUES = {"f12": "arbitre-f12", "g12b": "arbitre-final"}  # modèle d'origine


def sha256(chemin: Path) -> str:
    h = hashlib.sha256()
    with Path(chemin).open("rb") as f:
        for bloc in iter(lambda: f.read(1 << 20), b""):
            h.update(bloc)
    return h.hexdigest()


def comparer_csv(nouveau: Path, depose: Path, libelle: str) -> bool:
    a, b = sha256(nouveau), sha256(depose)
    ok = a == b and Path(nouveau).read_bytes() == Path(depose).read_bytes()
    print(f"  {libelle} : {'IDENTIQUE' if ok else 'DIFFÉRENT'} octet par octet (sha256 {a[:16]}…)")
    return ok


def predictions_moyenne(dossier: Path) -> np.ndarray:
    """Refait l'étape finale d'`arbitre_final.py` pour le test, depuis les classements gardés."""
    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from arbitre_moyenne import moyenne  # même dossier de scripts

    final = pl.read_parquet(dossier / "classement_test_arbitre-final.parquet")
    f12 = pl.read_parquet(dossier / "classement_test_arbitre-f12.parquet")
    c = moyenne({"arbitre-final": final.filter(pl.col("rang") <= 200), "arbitre-f12": f12})
    e = candidats.entree("test")
    secours = [candidats.lire("voisins", "test")]
    pred = reclasseur.propositions(c, e, secours=secours)
    if (pred < 0).any():  # repli des morceaux fréquents, seulement s'il sert (vue lourde)
        repli = candidats.vue("test").populaires()
        pred = reclasseur.propositions(c, e, secours=secours, repli=repli)
    return pred


def controle_officiel(chemin: Path, officiel: Path) -> int:
    """Passe le CSV à `predictions()` du script officiel ; rend le nombre de playlists."""
    from banc.depot_final import _graines_en_texte

    spec = importlib.util.spec_from_file_location("evaluate_officiel", officiel)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    socle = cache.charger()
    ids = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["song_id"])["song_id"]
    test, _ = _graines_en_texte(socle, ids)
    lignes = module.predictions(Path(chemin), {pid: (graines,) for pid, graines in test.items()})
    assert all(len(r) == 50 for r in lignes.values()) and len(lignes) == len(test) == 7000
    return len(lignes)


def verifier(racine: Path, depose: Path, officiel: Path) -> bool:
    dossier = racine / "arbitre"
    print(f"Fichier déposé : {depose}")
    ok = sha256(depose) == EMPREINTE
    print(f"  empreinte du dépôt de 21h53 : {'retrouvée' if ok else 'DIFFÉRENTE'}")
    with tempfile.TemporaryDirectory() as tmp:
        print("1. prédictions gardées -> CSV")
        pred = np.load(dossier / f"pred_test_{NOM}.npy")
        csv1 = depot.ecrire(pred, NOM, sortie=Path(tmp) / "depuis_npy.csv")
        ok &= comparer_csv(csv1, depose, "CSV refait")
        print("2. moyenne refaite depuis les classements gardés")
        pred2 = predictions_moyenne(dossier)
        cases = int((pred2 != pred).sum())
        print(f"  prédictions : {cases} case(s) sur {pred.size} différentes")
        csv2 = depot.ecrire(pred2, NOM, sortie=Path(tmp) / "depuis_classements.csv")
        ok &= cases == 0 and comparer_csv(csv2, depose, "CSV refait")
    print("3. script officiel")
    if officiel.exists():
        n = controle_officiel(depose, officiel)
        print(f"  predictions() accepte le fichier : {n} playlists, 50 morceaux distincts chacune")
    else:
        ok = False
        print(f"  script officiel absent : {officiel}")
    print("VÉRIFICATION :", "VERTE" if ok else "ROUGE")
    return ok


NEUFS = ("arbitre", "soumissions", "journal")  # écrits par la chaîne : jamais ceux d'origine


def preparer_racine(source: Path, sortie: Path) -> None:
    """Relie (jonctions Windows, liens ailleurs) chaque dossier de `source` dans `sortie`,
    sauf ceux de `NEUFS`, créés vides : la chaîne n'écrase rien de l'original. `verrous` reste
    relié, pour que le rejeu respecte les réservations de mémoire des autres sessions."""
    sortie.mkdir(parents=True, exist_ok=True)
    for d in sorted(p for p in source.iterdir() if p.is_dir()):
        cible = sortie / d.name
        if d.name in NEUFS:
            cible.mkdir(exist_ok=True)
        elif not cible.exists():
            if os.name == "nt":
                subprocess.run(["cmd", "/c", "mklink", "/J", str(cible), str(d)], check=True,
                               capture_output=True)  # fmt: skip
            else:
                cible.symlink_to(d, target_is_directory=True)


def colonnes_du_modele(racine: Path, modele: str) -> list[str]:
    chemin = racine / "arbitre" / "modeles" / f"{modele}.json"
    return json.loads(chemin.read_text(encoding="utf-8"))["colonnes"]


def variables_identiques(sortie: Path, racine: Path, nouveau: str, origine: str) -> bool:
    a, b = colonnes_du_modele(sortie, nouveau), colonnes_du_modele(racine, origine)
    if a != b:
        print(f"Variables de {nouveau} différentes du dépôt : en plus {sorted(set(a) - set(b))},"
              f" en moins {sorted(set(b) - set(a))}. Rejouer avec --code (commit 41ac9dd).")  # fmt: skip
    return a == b


def tout(racine: Path, sortie: Path, code: Path, montrer: bool, depose: Path, officiel: Path):
    env = os.environ | {"DEEZER_CACHE": str(sortie), "PYTHONPATH": str(code / "src"),
                        "OPENBLAS_NUM_THREADS": "2", "OMP_NUM_THREADS": "2"}  # fmt: skip
    if not montrer:
        preparer_racine(racine, sortie)
    for nom, script, args in ETAPES:
        commande = [sys.executable, "-X", "utf8", str(code / "scripts" / script), *args]
        print(f"\n### étape {nom} :", " ".join(commande[3:]), flush=True)
        if montrer:
            continue
        subprocess.run(commande, check=True, env=env, cwd=code)
        modele = {"f12": "arbitre-f12", "g12b": "arbitre-g12b"}.get(nom)
        if modele and not variables_identiques(sortie, racine, modele, VARIABLES_ATTENDUES[nom]):
            return False
    if montrer:
        return True
    produits = sorted((sortie / "soumissions").glob(f"*-{NOM}.csv"))
    print("\n### nouveau fichier :", produits[-1])
    ok = comparer_csv(produits[-1], depose, "contre le dépôt de 21h53")
    return verifier(sortie, depose, officiel) and ok


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    mode = p.add_mutually_exclusive_group(required=True)
    mode.add_argument("--verifier-seulement", action="store_true")
    mode.add_argument("--tout", action="store_true")
    p.add_argument("--racine", type=Path, default=cache.RACINE, help="cache d'origine")
    p.add_argument("--sortie", type=Path, help="racine neuve de la chaîne complète")
    p.add_argument("--code", type=Path, default=Path(__file__).resolve().parents[1])
    p.add_argument("--montrer", action="store_true", help="afficher les commandes sans lancer")
    p.add_argument("--officiel", type=Path, default=OFFICIEL)
    a = p.parse_args()
    depose = a.racine / "soumissions" / CSV_DEPOSE
    if a.verifier_seulement:
        assert suivi.dossier() == a.racine / "arbitre", "DEEZER_CACHE et --racine diffèrent"
        return 0 if verifier(a.racine, depose, a.officiel) else 1
    if not a.sortie and not a.montrer:
        p.error("--tout demande --sortie (racine neuve, jamais celle d'origine)")
    if a.sortie and a.sortie.resolve() == a.racine.resolve():
        p.error("--sortie doit différer de --racine : les originaux seraient écrasés")
    sortie = a.sortie or a.racine.with_name("deezer-cache-repro")
    return 0 if tout(a.racine, sortie, a.code.resolve(), a.montrer, depose, a.officiel) else 1


if __name__ == "__main__":
    sys.exit(main())
