"""Assemble `reports/track2/R-controle-des-donnees.md` à partir des sorties brutes de
`scripts/controle.py` et `scripts/radio_test.py` (dans `data/_radio/`). Depuis track2/ :

    uv run python -X utf8 scripts/rapport_controle.py
"""

import re
import time
from pathlib import Path

RADIO = Path("../data/_radio")
SORTIE = Path("../reports/track2/R-controle-des-donnees.md")
LARGEUR = 190


def blocs(texte: str) -> list[tuple[str, str]]:
    """Découpe une sortie brute en (titre, résultat sans la requête)."""
    resultat = []
    for morceau in re.split(r"\n(?=-- )", texte):
        if not morceau.startswith("-- "):
            continue
        lignes = morceau.splitlines()
        titre = lignes[0][3:].strip()
        garde = [li[:LARGEUR] for li in lignes[1:] if li[:1] in "┌│├└(E" and li.strip()]
        resultat.append((titre, "\n".join(garde)))
    return resultat


def fichiers(texte: str) -> str:
    debut = texte.index("== FICHIERS ==")
    fin = texte.index("\n-- ", debut)
    return texte[debut:fin].strip()


# Le train et les métadonnées ont été contrôlés avant la fin du téléchargement de l'audio :
# on prend chaque bloc dans la dernière sortie où il a tourné sans erreur.
sources = [
    RADIO / "controle_1_train.txt",
    RADIO / "controle_2_complet.txt",
    RADIO / "controle_3_audio.txt",
]
retenus: dict[str, str] = {}
for source in sources:
    if source.exists():
        for titre, resultat in blocs(source.read_text(encoding="utf-8")):
            if "ERREUR" not in resultat:
                retenus[titre] = resultat
complet = sources[-1].read_text(encoding="utf-8")
test = (RADIO / "test.txt").read_text(encoding="utf-8")
lignes = [
    "# R · Contrôle des données (sortie brute)",
    "",
    f"Écrit le {time.strftime('%d/%m/%Y à %H:%M')} par la session « Socle et radiographie ». "
    "Sorties brutes de `track2/scripts/controle.py` (train, métadonnées, audio) et de "
    "`track2/scripts/radio_test.py` (test), relancées sur les fichiers complets ; les requêtes "
    "sont dans ces deux scripts, sous le même titre. Fichiers complets : `data/_radio/`.",
    "",
    "## Fichiers présents",
    "```",
    fichiers(complet),
    "```",
    "",
    "## Train, métadonnées, audio",
]
for titre, resultat in retenus.items():
    lignes += [f"**{titre}**", "```", resultat, "```"]
lignes += ["", "## Fichier de test et contrôles"]
for titre, resultat in blocs(test):
    lignes += [f"**{titre}**", "```", resultat, "```"]
SORTIE.write_text("\n".join(lignes) + "\n", encoding="utf-8")
print(SORTIE, len(lignes), "lignes")
