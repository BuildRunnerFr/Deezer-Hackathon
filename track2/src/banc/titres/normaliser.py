"""Forme canonique d'un titre de playlist et clés de rapprochement entre étiquettes.

Deux niveaux, pour ne jamais confondre deux familles sans preuve :

1. `canonique(titre)` : des règles SÛRES, appliquées à tous les titres (écriture Unicode,
   accents des lettres latines, ponctuation, emojis collés à du texte, lettres étirées,
   « c h i l l »). Les lettres non latines (arabe, cyrillique, coréen...) sont gardées telles
   quelles. Un titre fait seulement d'emojis ou de signes garde ses signes, sans répétition.
   `canonique_detail` rend aussi le nom des règles qui ont changé le titre (pour les mesurer).

2. Les CLÉS (`CLES`) : des rapprochements plus risqués (espaces retirés, pluriel, ordre des
   mots, mots vides, décennies). Deux étiquettes de même clé sont seulement CANDIDATES à la
   fusion : `banc.titres.familles` compare les morceaux de leurs playlists avant de fusionner.

    canonique("  Rock'n'Roll 🔥🔥 ")   -> "rock n roll"
    canonique("Soirées !!!")           -> "soirees"
    cle_sans_espace("hip hop")         -> "hiphop"
    cle_pluriel("cumbias")             -> "cumbia"
"""

import re
import unicodedata

# Invisibles : sélecteurs de variante, liant sans chasse, marques de sens, teintes de peau.
# fmt: off
_INVISIBLES = re.compile("[\U0000fe00-\U0000fe0f\U0000200b-\U0000200f\U00002060\U0000feff\U0001f3fb-\U0001f3ff]")  # noqa: E501
# fmt: on
_LETTRES_SPECIALES = str.maketrans(
    {"œ": "oe", "æ": "ae", "ø": "o", "ł": "l", "đ": "d", "ı": "i", "ð": "d", "þ": "th"}
)
_APOSTROPHES = "'’‘`´ʼ"
_POSSESSIF = re.compile(rf"(\d)[{_APOSTROPHES}]s\b")  # 80's -> 80s
_ETIRE = re.compile(r"([^\W\d_])\1{2,}")  # coool -> cool (trois lettres ou plus -> deux)
_DOLLAR = re.compile(r"\$(?=[^\W\d_])|(?<=[^\W\d_])\$")  # $uicideboy$ -> suicideboys
_SUITE = re.compile(r"(.)\1+")
_ESPACES = re.compile(r"\s+")
_COEUR = re.compile(r"<3+")  # <3 -> ❤ (sinon il ne resterait que « 3 »)
_LETTRE_CHIFFRE = re.compile(r"(?<=[^\W\d_])(?=\d)|(?<=\d)(?=[^\W\d_])")


def _est_mot(car: str) -> bool:
    """Lettre ou chiffre de n'importe quelle écriture (marques de voyelles comprises)."""
    return unicodedata.category(car)[0] in "LNM"


def _est_latin(car: str) -> bool:
    return "LATIN" in unicodedata.name(car, "")


def _sans_accents_latins(texte: str) -> str:
    """Retire les accents des seules lettres latines : « forró » -> « forro », « привет » intact."""
    sortie = []
    for car in texte:
        if ord(car) < 128:
            sortie.append(car)
            continue
        decompose = unicodedata.normalize("NFD", car)
        if len(decompose) > 1 and _est_latin(decompose[0]):
            sortie.append("".join(c for c in decompose if unicodedata.category(c) != "Mn"))
        else:
            sortie.append(car)
    return "".join(sortie).translate(_LETTRES_SPECIALES)


def canonique_detail(titre: str | None) -> tuple[str, tuple[str, ...]]:
    """Forme canonique et nom des règles qui ont modifié le titre, dans l'ordre d'application.

    Règles : `unicode` (écriture NFKC, minuscules, invisibles), `accents`, `ponctuation`,
    `emojis` (retirés s'il reste du texte), `etirement` (lettre répétée 3 fois ou plus),
    `epele` (« c h i l l »), `coeur` (« <3 » -> « ❤ »), `signes` (titre sans lettre ni
    chiffre : signes gardés, répétitions retirées).
    """
    if titre is None:
        return "", ()
    regles: list[str] = []

    def etape(nom: str, avant: str, apres: str) -> str:
        if apres != avant:
            regles.append(nom)
        return apres

    brut = _ESPACES.sub(" ", titre).strip()
    texte = unicodedata.normalize("NFKC", brut).casefold()
    texte = _ESPACES.sub(" ", _INVISIBLES.sub("", texte)).strip()
    etape("unicode", brut, texte)

    texte = etape("accents", texte, _sans_accents_latins(texte))
    texte = etape("coeur", texte, _COEUR.sub("❤", texte))

    if not any(_est_mot(c) for c in texte):
        # Rien à lire : on garde les signes eux-mêmes (« ❤️ », « .. », « :) »), sans répétition.
        signes = _SUITE.sub(r"\1", texte.replace(" ", ""))
        etape("signes", texte, signes)
        return signes, tuple(regles)

    sans_possessif = _DOLLAR.sub("s", _POSSESSIF.sub(r"\1s", texte))
    ponctue = "".join(
        c if _est_mot(c) or c == "&" or unicodedata.category(c)[0] == "S" else " "
        for c in sans_possessif
    )
    texte = etape("ponctuation", texte, _ESPACES.sub(" ", ponctue).strip())

    sans_emoji = "".join(c if _est_mot(c) or c in " &" else " " for c in texte)
    texte = etape("emojis", texte, _ESPACES.sub(" ", sans_emoji).strip())

    texte = etape("etirement", texte, _ETIRE.sub(r"\1\1", texte))

    mots = texte.split(" ")
    if len(mots) >= 3 and all(len(m) == 1 and m != "&" for m in mots):
        texte = etape("epele", texte, "".join(mots))

    return texte, tuple(regles)


def canonique(titre: str | None) -> str:
    """Forme canonique d'un titre (chaîne vide si le titre est absent ou vide)."""
    return canonique_detail(titre)[0]


# --------------------------------------------------------------------------------------
# Clés de rapprochement : même clé = candidates à la fusion, à vérifier sur les morceaux
# --------------------------------------------------------------------------------------

# Mots qui ne disent rien du contenu quand ils accompagnent un autre mot (« ma playlist rock »).
MOTS_VIDES = frozenset(
    """playlist playlists ma mon mes my minha minhas meu meus mi mis mis le la les l el los las
    o os a as de du des da do das dos del d the of e y et and & musique musiques music musica
    musicas musik songs song chansons chanson canciones cancion""".split()
)

_DECENNIES_MOTS = {
    "sixties": "60", "seventies": "70", "eighties": "80", "nineties": "90",
    "sesenta": "60", "setenta": "70", "ochenta": "80", "oitenta": "80", "noventa": "90",
    "ochentas": "80", "noventas": "90", "setentas": "70", "sesentas": "60",
}  # fmt: skip
_MOTS_ANNEES = frozenset("annee annees anos ano 's s year years jahre anni".split())
_DECENNIE = re.compile(r"^(?:19|20)?(\d0)s?$")


def cle_sans_espace(canon: str) -> str:
    """« hip hop », « hiphop », « hip-hop » (déjà « hip hop ») -> « hiphop »."""
    return canon.replace(" ", "")


def _singulier(mot: str) -> str:
    if len(mot) > 3 and mot[-1] in "sx" and mot[-2] != "s" and not mot[-2].isdigit():
        return mot[:-1]
    return mot


def cle_repetitions(canon: str) -> str:
    """Lettres doublées réduites à une : « loove » -> « love » (« cool » -> « col » !)."""
    return re.sub(r"([^\W\d_])\1+", r"\1", canon)


def cle_pluriel(canon: str) -> str:
    """Pluriel simple retiré mot par mot : « cumbias » -> « cumbia », « soirees » -> « soiree »."""
    return " ".join(_singulier(m) for m in canon.split(" "))


def cle_lettres_chiffres(canon: str) -> str:
    """Lettres et chiffres séparés : « rap2024 » -> « rap 2024 » ; « 80s » reste « 80s »."""
    if _DECENNIE.match(canon.replace(" ", "")):
        return canon
    return _ESPACES.sub(" ", _LETTRE_CHIFFRE.sub(" ", canon)).strip()


def cle_ordre(canon: str) -> str:
    """Mêmes mots, ordre différent : « rock pop » et « pop rock »."""
    return " ".join(sorted(canon.split(" ")))


def cle_mots_vides(canon: str) -> str:
    """Mots vides retirés s'il reste autre chose : « ma playlist rock » -> « rock »."""
    restants = [m for m in canon.split(" ") if m not in MOTS_VIDES]
    return " ".join(restants) if restants else canon


def cle_decennie(canon: str) -> str:
    """Décennies : « annees 80 », « 80s », « 80 », « eighties », « anos 80 » -> « dec80 »."""
    mots = [m for m in canon.split(" ") if m not in _MOTS_ANNEES and m not in MOTS_VIDES]
    if len(mots) != 1:
        return canon
    mot = _DECENNIES_MOTS.get(mots[0], mots[0])
    trouve = _DECENNIE.match(mot)
    return f"dec{trouve.group(1)}" if trouve else canon


CLES = {
    "sans_espace": cle_sans_espace,
    "repetitions": cle_repetitions,
    "pluriel": cle_pluriel,
    "lettres_chiffres": cle_lettres_chiffres,
    "ordre": cle_ordre,
    "mots_vides": cle_mots_vides,
    "decennie": cle_decennie,
}


def suppressions(canon: str) -> set[str]:
    """Le mot et ses versions privées d'une lettre : deux étiquettes qui partagent une de ces
    formes sont à une faute de frappe l'une de l'autre (lettre en trop, en moins, changée ou
    deux lettres inversées donnent une distance d'au plus 2 suppressions)."""
    return {canon} | {canon[:i] + canon[i + 1 :] for i in range(len(canon))}


def ecriture(canon: str) -> str:
    """Écriture dominante du titre : latin, cyrillique, arabe, cjk, autre, ou signes."""
    compte: dict[str, int] = {}
    for car in canon:
        if not car.isalpha():
            continue
        nom = unicodedata.name(car, "")
        for cle, etiquette in (
            ("LATIN", "latin"), ("CYRILLIC", "cyrillique"), ("ARABIC", "arabe"),
            ("CJK", "cjk"), ("HANGUL", "cjk"), ("HIRAGANA", "cjk"), ("KATAKANA", "cjk"),
        ):  # fmt: skip
            if cle in nom:
                compte[etiquette] = compte.get(etiquette, 0) + 1
                break
        else:
            compte["autre"] = compte.get("autre", 0) + 1
    if not compte:
        return "chiffres" if any(c.isdigit() for c in canon) else "signes"
    return max(compte, key=compte.get)
