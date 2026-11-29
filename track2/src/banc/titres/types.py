"""Le type de chaque playlist à compléter (typologie du rapport H1), pour le reclassement.

    uv run python -X utf8 -m banc.titres.types V test B V2

Écrit `RACINE/cache/types_playlist_<decoupe>.parquet`, une ligne par playlist (ligne i =
playlist i de `candidats.entree(decoupe)`). Le type vient du titre ET des morceaux visibles ;
aucune règle de complétion n'est appliquée ici : le reclasseur apprend quoi en faire.

Colonnes
- `type_playlist` : un_artiste, albums_recopies, genre_scene, usage, humeur, soiree_evenement,
  calendrier, decennie, periode_de_vie, fourre_tout, univers_bo, religieux, liste_machine,
  copie_editoriale, autre (titre personnel ou rare), sans_titre.
- `type_titre` : ce que dit le titre seul (mêmes noms, sans un_artiste / albums_recopies décidés
  par les morceaux ; « artiste » si le titre nomme un artiste dont la famille est dominée par
  peu d'artistes).
- variables brutes : `nb_visibles`, `nb_artistes_visibles`, `nb_albums_visibles`,
  `part_artiste_principal` (part des visibles du premier artiste), `suite_album` (plus longue
  suite de morceaux visibles du même album, dans l'ordre), `annee_titre` (-1 si aucune),
  `decennie_titre` (60, 70... 2010, -1 si aucune), `titre_nomme_artiste` (entier d'artiste, -1),
  `titre_nomme_album` (entier d'album, -1), `artiste_visible_nomme` (le titre nomme l'artiste
  d'un morceau visible), `albums_estimes` (nombre d'albums de la playlist entière, lu dans le
  rang du fichier), `marche` (déduit des visibles, sinon celui de la famille du titre),
  `forme_famille`, `nb_famille`.
"""

import re
import sys

import numpy as np
import polars as pl

from banc import cache, candidats
from banc.titres import entites, normaliser
from banc.titres import table as table_etiquettes

TYPES = (
    "un_artiste", "albums_recopies", "genre_scene", "usage", "humeur", "soiree_evenement",
    "calendrier", "decennie", "periode_de_vie", "fourre_tout", "univers_bo", "religieux",
    "liste_machine", "copie_editoriale", "autre", "sans_titre",
)  # fmt: skip


def _mots(bloc: str) -> frozenset[str]:
    """Liste séparée par des barres -> ensemble de formes canoniques (mots ou expressions)."""
    return frozenset(
        c for c in (normaliser.canonique(m) for m in bloc.replace("\n", "|").split("|")) if c
    )


# Lexiques par type : mots ou expressions du titre, en français, portugais, espagnol, anglais,
# allemand. Partis des 300 titres classés à la main (T-etiquettes § 2), puis étendus.
LEXIQUES = {
    "liste_machine": _mots(
        """daily|daily mix|discover weekly|release radar|on repeat|flow|repeat rewind|wrapped
        time capsule|my deezer year|year in review|your top songs|mes titres shazam|shazam
        radar de novidades|descobertas da semana|descubrimiento semanal|decouvertes de la semaine"""
    ),
    "copie_editoriale": _mots(
        """top 50|top 100|top 40|hot 100|hits du moment|les titres du moment|titres du moment|viral
        charts|billboard|nrj|skyrock|fun radio|hit parade|top france|top brasil|top global
        top mundial|top mexico|novidades da semana|exitos del momento|hits do momento|top hits
        hot hits|today s top hits|playlist officielle|officiel|oficial|official"""
    ),
    "univers_bo": _mots(
        """disney|anime|film|films|movie|movies|cinema|bo|ost|soundtrack|soundtracks
        bande originale|trilha|trilha sonora|banda sonora|serie|series|netflix|jeu video
        jeux video|games|game|enfants|enfant|kids|infantil|infantis|ninos|criancas|comptines
        comedie musicale|musical|musicals|broadway|marvel|harry potter|star wars|naruto|pokemon
        glee|pixar|ghibli|dessin anime|dessins animes|peliculas|filmes|novela|novelas|bebe
        berceuse|berceuses|canciones infantiles|opening|openings|generique|generiques"""
    ),
    "religieux": _mots(
        """gospel|louvor|louvores|adoracao|worship|cristiana|cristianas|cristiano|cristianos
        catolica|catolicas|alabanza|alabanzas|deus|dios|dieu|jesus|church|igreja|iglesia|eglise
        christian|chretien|chretienne|evangelico|evangelica|hinos|hymns|praise|santo|missa|messe
        louange|louanges|religioso|religiosa|nasheed|anasheed|quran|coran|adoracion|adoration
        adventista|catolico|gospel music|musica gospel|musica cristiana|harpa|corinhos"""
    ),
    "calendrier": _mots(
        """noel|christmas|navidad|natal|weihnachten|xmas|halloween|carnaval|carnival|paques
        saint valentin|valentine|valentines|nouvel an|new year|reveillon|ete|summer|verao|verano
        hiver|winter|inverno|invierno|printemps|spring|primavera|automne|autumn|outono|otono
        vacances|ferias|vacaciones|holidays|sao joao|festa junina|fete de la musique|ramadan"""
    ),
    "decennie": _mots(
        """oldies|old school|oldschool|retro|vintage|antigas|viejitas|flashback|flash back
        throwback|throwbacks|nostalgie|nostalgia|classics|classicos|clasicos|a l ancienne
        souvenirs|recuerdos|del recuerdo|das antigas|golden|sixties|seventies|eighties|nineties
        anciennes|anciens|velhas|viejas|saudade|saudades|jeunesse|enfance|infancia|old|oldie"""
    ),
    "soiree_evenement": _mots(
        """soiree|soirees|party|fiesta|fiestas|festa|festas|fete|fetes|mariage|wedding|casamento
        boda|anniversaire|anniv|birthday|cumpleanos|cumple|aniversario|apero|aperitivo|barbecue
        bbq|churrasco|dancefloor|dance floor|club|clubbing|boite|bal|danse|danser|before|after
        previa|balada|festival|karaoke|blind test|cocktail|repas|diner|dinner|evg|evjf|baile
        bailar|bailable|dancar|pre|parrillada|asado|pool party|fete de famille|cousinade
        ambiance|ambianceur|farra|pari|pachanga|rave|teuf|bringue|vin d honneur"""
    ),
    "usage": _mots(
        """sport|gym|workout|work out|running|run|course|courir|muscu|musculation|treino|academia
        corrida|training|fitness|crossfit|yoga|zumba|velo|voiture|car|carro|auto|route|road
        roadtrip|road trip|on the road|trip|viagem|viaje|voyage|estrada|carretera|sleep|dodo
        dormir|sommeil|sono|travail|work|study|studying|estudo|estudar|estudiar|etudier
        revision|revisions|focus|concentration|bureau|cuisine|cooking|menage|limpieza|faxina
        douche|ducha|banho|shower|meditation|meditacao|meditacion|massage|lecture|reading|ski
        gaming|trabalho|trabajo|limpiar|pilates|spinning|cardio|boxe|footing|jogging|moto
        camion|caminhao|bus|train|avion|plage|playa|praia|piscine|sieste|reveil|matin|morning"""
    ),
    "humeur": _mots(
        """chill|chillout|chill out|love|amour|amor|sad|triste|tristes|tristesse|relax|relaxing
        calme|calm|zen|mood|moods|vibes|vibe|happy|feliz|joie|bonne humeur|good vibes|good mood
        feel good|feelgood|motivation|motivacao|motivacion|melancolie|melancolia|sofrencia
        romantic|romantica|romanticas|romantico|romanticos|romantique|love songs|sad songs
        slow|slows|douceur|doux|douce|soft|tranquille|tranquilo|paz|peace|energy|energie|rage
        colere|depression|depressed|heartbreak|deprime|bad mood|cool|detente|relaxante|relajante
        relaxar|sentimental|emotions|emotion|feelings|coeur brise|desamor|despecho|dor de cotovelo
        apaixonado|enamorado|amoureux|lovely|smile|bonheur|alegria|energia|bad|sadness|lofi"""
    ),
    "genre_scene": _mots(
        """rock|rap|funk|reggae|pop|electro|salsa|dance|classique|jazz|hip hop|hiphop|pagode
        country|banda|mpb|house|reggaeton|regueton|latino|latina|latin|trap|techno|forro|zouk
        blues|disco|soul|bachata|metal|corridos|cumbia|cumbias|samba|vallenato|vallenatos|rnb
        r&b|dancehall|eletronica|indie|electronica|merengue|baladas|brega|phonk|trance|rai
        afro|folk|kpop|k pop|dub|kizomba|schlager|boleros|bolero|ska|punk|edm|axe|dubstep
        alternative|alternativo|drill|rumba|champeta|nortenas|norteno|hardcore|hardstyle|shatta
        piano|instrumental|acoustic|acoustique|guitare|guitar|lounge|variete|chanson francaise
        chansons francaises|sertanejo|modao|piseiro|arrocha|bossa nova|deep house|hard rock
        classic rock|rancheras|ranchera|regional mexicano|grupera|gruperas|tango|flamenco|opera
        classical|clasica|classica|orchestre|celtique|deutschrap|afrobeat|afrobeats|amapiano
        kompa|soca|bouyon|ragga|grunge|emo|synthwave|ambient|new wave|mariachi|coupe decale
        ndombolo|mbalax|gnawa|chaabi|arabic|arabe|oriental|bollywood|punjabi|turkish|italiana
        italiano|italian|corse|breton|bretagne|irish|celtic|francais|francaise|french|espanol
        internacional|internacionais|nacional|nacionais|us|usa|brasil|brazil|deutsch|ingles
        english|anglais|portugal|portugues|afrikaans|africa|afrique|rap fr|rap us|rap francais
        tecno|tekno|tek|minimal|drum and bass|dnb|garage|reggaeton viejo|perreo|dembow|urbano
        tropical|caribe|antilles|creole|maloya|sega|pop rock|rock nacional|rock en espanol
        musique classique|musica clasica|electronic|electronique|eletro|electronica|bass|hard
        jazzy|funky|soulful|psytrance|goa|hard tech|frenchcore|uptempo|rawstyle|gabber"""
    ),
    "fourre_tout": _mots(
        """divers|mix|playlist|ma playlist|my playlist|minha playlist|mi playlist|musique|music
        musica|musicas|musik|ma musique|my music|favoris|favorites|favoritas|favoritos|favs|fav
        coups de coeur|coup de coeur|liked|best|best of|top|hits|melhores|as melhores|mejores
        variadas|variado|varios|varias|vrac|aleatoire|random|tout|all|new|nouveautes|news|novas
        nuevas|nueva|nova|nouvelle playlist|nouveau|songs|chansons|canciones|sons|son|titres
        lol|test|autre|autres|otros|outras|misc|mixed|various|de tout|un peu de tout|melange
        mes sons|mes musiques|minhas musicas|mis canciones|a ecouter|to listen|ouvir|escuchar
        en cours|current|actuel|moment|du moment|now|atual|actual|preferees|preferidas|prefere"""
    ),
}
_ANNEE = re.compile(r"(?<!\d)(19[5-9]\d|20[0-2]\d)(?!\d)")
_MOIS = _mots(
    """janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre
    janeiro|fevereiro|marco|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro
    enero|febrero|marzo|mayo|junio|julio|septiembre|octubre|noviembre|diciembre
    january|february|march|april|june|july|august|september|october|november|december"""
)
_ARTISTE = _mots(
    """best of|this is|le meilleur de|o melhor de|lo mejor de|exitos de|essentials|essentiel
    essentiels|discography|discographie|discografia|100|integrale|les meilleurs titres
    as melhores de"""
)


def type_du_titre(canon: str) -> tuple[str, int, int]:
    """(type d'après les mots du titre, année dans le titre ou -1, décennie ou -1)."""
    if not canon:
        return "sans_titre", -1, -1
    mots = canon.split(" ")
    formes = set(mots) | {" ".join(mots[i : i + n]) for n in (2, 3) for i in range(len(mots))}
    formes.add(canon)
    annees = [int(a) for a in _ANNEE.findall(canon)]
    decennie = normaliser.cle_decennie(canon)
    dec = int(decennie[3:]) if re.fullmatch(r"dec\d+", decennie) else -1
    if 0 <= dec <= 20:
        # « 2000 », « années 2010 » sont des décennies ; « 10 », « 2010 », « 2020 » seuls non.
        dec = -1 if canon in ("00", "10", "20", "2010", "2020") else dec + 2000
    annee = -1
    if annees:
        a = annees[-1]
        # 1960, 1980, 2000 seuls sont des décennies ; 2010 et 2020 sont lus comme des années.
        if a % 10 == 0 and a <= 2000 and dec < 0:
            dec = a % 100 if a < 2000 else 2000
        elif not (a % 10 == 0 and a <= 2000):
            annee = a
    for genre in ("liste_machine", "copie_editoriale"):
        if formes & LEXIQUES[genre]:
            return genre, annee, dec
    if annee >= 0 and ("top" in mots or "bilan" in mots or "retrospective" in mots):
        return "liste_machine", annee, dec  # « top 2021 » : bilan annuel fabriqué par l'appli
    for genre in ("univers_bo", "religieux"):
        if formes & LEXIQUES[genre]:
            return genre, annee, dec
    if annee >= 0 or formes & _MOIS:
        return "periode_de_vie", annee, dec
    if formes & LEXIQUES["calendrier"]:
        return "calendrier", annee, dec
    if dec >= 0 or formes & LEXIQUES["decennie"]:
        return "decennie", annee, dec
    for genre in ("soiree_evenement", "usage", "humeur", "genre_scene", "fourre_tout"):
        if formes & LEXIQUES[genre]:
            return genre, annee, dec
    if normaliser.ecriture(canon) in ("signes", "chiffres") or len(canon) <= 2:
        return "fourre_tout", annee, dec
    return "autre", annee, dec


def _suite(valeurs: np.ndarray) -> int:
    """Plus longue suite de valeurs égales consécutives (valeurs négatives ignorées)."""
    meilleure = courante = 0
    precedente = None
    for v in valeurs:
        courante = courante + 1 if (v == precedente and v >= 0) else (1 if v >= 0 else 0)
        meilleure = max(meilleure, courante)
        precedente = v
    return meilleure


def construire(decoupe: str) -> pl.DataFrame:
    socle = cache.charger()
    e = candidats.entree(decoupe)
    vue = candidats.vue(decoupe)
    n = len(e)
    colonnes = pl.read_parquet(socle.dossier / "morceaux.parquet", columns=["artiste", "album"])
    artiste_de, album_de = colonnes["artiste"].to_numpy(), colonnes["album"].to_numpy()
    artistes, _ = entites.dictionnaire_artistes(socle, vue)
    albums = _dictionnaire_albums(socle, vue, album_de)

    # Famille du titre : forme, taille, marché (variables déjà écrites), et concentration
    # d'artistes de l'étiquette (table des étiquettes).
    dossier = cache.dossier_cache()
    v = pl.read_parquet(dossier / f"variables_titre_{decoupe}.parquet")
    table = pl.read_parquet(
        table_etiquettes.chemin_table(decoupe), columns=["etiquette", "part_top5_artistes"]
    )
    concentration = dict(zip(table["etiquette"].to_list(),
                             table["part_top5_artistes"].to_list(), strict=True))  # fmt: skip
    marche_visible = v["marche_visible"].to_list()
    marche_famille = v["marche_famille"].to_list()

    # Nombre d'albums de la playlist entière, lu dans le rang (le fichier est trié par ce nombre).
    b = cache.charger_decoupe("B")
    albums_b = np.sort(socle.playlists["nb_distinct_albums"].to_numpy()[b.lignes])
    if decoupe == "test":
        rang = (np.arange(n) + 0.5) / n
    else:
        rang = np.asarray(cache.charger_decoupe(decoupe).rang_relatif)
    albums_estimes = albums_b[np.minimum((rang * len(albums_b)).astype(int), len(albums_b) - 1)]

    lignes = []
    for i in range(n):
        vus = e.visibles_indices[e.visibles_indptr[i] : e.visibles_indptr[i + 1]]
        art, alb = artiste_de[vus], album_de[vus]
        art_connus, alb_connus = art[art >= 0], alb[alb >= 0]
        nb_art = len(np.unique(art_connus))
        nb_alb = len(np.unique(alb_connus))
        principal = 0.0
        if len(art_connus):
            principal = float(np.bincount(np.unique(art_connus, return_inverse=True)[1]).max()
                              / len(vus))  # fmt: skip
        ordonnee = e.scenario[i] != candidats.HASARD
        suite = _suite(alb) if ordonnee else 0
        titre = e.titres[i]
        canon = normaliser.canonique(titre) if titre else ""
        type_titre, annee, dec = type_du_titre(canon)
        egal, contient = entites.artiste_du_titre(titre, artistes)
        album_nomme = albums.get(canon, -1) if canon else -1
        nomme_visible = bool(contient >= 0 and (art == contient).any())
        # Le titre nomme un artiste « pour de vrai » : expression « best of », ou famille du
        # titre dominée par peu d'artistes, ou titre rare qui n'est dans aucun lexique.
        titre_artiste = False
        if contient >= 0 and type_titre in ("autre", "fourre_tout", "genre_scene"):
            mots = set(canon.split(" "))
            expression = bool(_ARTISTE & (mots | {canon})) or any(x in canon for x in _ARTISTE)
            dominee = (concentration.get(canon) or 0.0) >= 0.5
            titre_artiste = expression or dominee or (type_titre == "autre" and egal >= 0)
        if type_titre in ("autre", "fourre_tout") and titre_artiste:
            type_titre = "artiste"

        if len(vus) >= 5 and nb_alb <= len(vus) / 5:
            genre = "albums_recopies"
        elif len(vus) >= 5 and principal >= 0.8:
            genre = "un_artiste"
        elif nomme_visible and (len(vus) <= 1 or principal >= 0.5):
            genre = "un_artiste"
        elif titre_artiste and len(vus) == 0:
            genre = "un_artiste"
        elif type_titre == "artiste":
            genre = "autre"  # le titre nomme un artiste que les morceaux visibles démentent
        elif (type_titre in ("autre", "fourre_tout", "sans_titre") and len(vus) >= 10
              and nb_art == len(vus)
              and min(abs(albums_estimes[i] - c) for c in (30, 40, 50, 100)) <= 1):  # fmt: skip
            genre = "liste_machine"
        else:
            genre = type_titre
        marche = marche_visible[i] if marche_visible[i] != "inconnu" else marche_famille[i]
        lignes.append((i, genre, type_titre, len(vus), nb_art, nb_alb, round(principal, 3), suite,
                       annee, dec, contient, album_nomme, nomme_visible,
                       int(albums_estimes[i]), marche))  # fmt: skip
    noms = ["playlist_idx", "type_playlist", "type_titre", "nb_visibles", "nb_artistes_visibles",
            "nb_albums_visibles", "part_artiste_principal", "suite_album", "annee_titre",
            "decennie_titre", "titre_nomme_artiste", "titre_nomme_album", "artiste_visible_nomme",
            "albums_estimes", "marche"]  # fmt: skip
    sortie = pl.DataFrame(lignes, schema=noms, orient="row")
    return sortie.with_columns(
        pl.col("playlist_idx").cast(pl.Int32),
        v["forme"].alias("forme_famille"),
        v["nb_famille"],
    )


def _dictionnaire_albums(socle, vue, album_de, minimum: int = 20) -> dict[str, int]:
    noms = pl.read_parquet(socle.dossier / "albums.parquet")["album_title"].to_list()
    frequence = np.bincount(vue.indices, minlength=vue.n_morceaux)
    connus = album_de >= 0
    poids = np.bincount(album_de[connus], weights=frequence[connus], minlength=len(noms))
    sortie: dict[str, int] = {}
    for i in np.flatnonzero(poids >= minimum):
        if not noms[i]:
            continue
        canon = normaliser.canonique(noms[i])
        if len(canon) >= 3 and (canon not in sortie or poids[i] > poids[sortie[canon]]):
            sortie[canon] = int(i)
    return sortie


def chemin(decoupe: str):
    return cache.dossier_cache() / f"types_playlist_{decoupe}.parquet"


def main(arguments: list[str]) -> None:
    for decoupe in arguments or ["V"]:
        table = construire(decoupe)
        table.write_parquet(chemin(decoupe))
        parts = table.group_by("type_playlist").len().sort("len", descending=True)
        resume = ", ".join(f"{t} {n / table.height:.1%}" for t, n in parts.iter_rows())
        print(f"{chemin(decoupe)} : {table.height} playlists ; {resume}", flush=True)


if __name__ == "__main__":
    main(sys.argv[1:])
