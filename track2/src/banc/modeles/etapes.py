"""Les étapes de la session « Candidats », lancées par `python -m banc.modeles.lancer <étape>`.

Les réglages retenus après mesure sur V sont écrits ici (REGLAGES_*), avec la mesure qui les
justifie dans `reports/track2/S-sources-classiques.md`.
"""

import numpy as np

from banc import candidats, comparer
from banc.modeles import lancer
from banc.modeles.cooccurrence import Cooccurrence
from banc.modeles.cooccurrence import Reglages as RC
from banc.modeles.groupes import Reglages as RG
from banc.modeles.jumeaux import Reglages as RJ
from banc.modeles.lancer import dire, essayer, varier
from banc.modeles.suites import Reglages as RS
from banc.modeles.voisins_playlists import Reglages as RV
from banc.modeles.voisins_playlists import Voisinage

# Réglages retenus (clé « defaut » + exceptions par scénario). Mis à jour après chaque grille.
REGLAGES_VOISINS: dict = {"defaut": RV(k=500, poids_titre=0.3)}
# Cooccurrence : b = 0,2 adopté le 28 nov. (+0,0049 sur V, deux moitiés, titre_10 +0,0062) ;
# « 25 au hasard » garde b = 0,4 (0,2501 contre 0,2359).
REGLAGES_COOC: dict = {
    "defaut": RC(gamma=0.5, a=0.5, b=0.2),
    "titre_25_hasard": RC(gamma=0.5, a=0.5, b=0.4),
}
# Paires ordonnées : 0,0775 (réglages de départ) -> 0,1228 sur V ; fenêtre 60 adoptée (+0,0022).
REGLAGES_SUITES = RS(fenetre=60, delta=0.5, b=0.0, derniers=10, decroissance=0.8)
REGLAGES_JUMEAUX = RJ()
# Artiste : 0,0734 -> 0,0873 avec les artistes voisins (beta 0,3) ; album : 0,0651 -> 0,1241 avec
# les albums voisins ; popularité Deezer en appoint (+0,002 artiste, +0,006 album), sur V.
REGLAGES_ARTISTE = RG(beta=0.3, poids_externe=1.0)
REGLAGES_ALBUM = RG(beta=0.3, poids_externe=1.0)
TOUTES = ("voisins", "cooc", "suites", "jumeaux", "artiste", "album")


def preparer(decoupe: str):
    e = candidats.entree(decoupe)
    v = candidats.vue(decoupe)
    return e, v, v.populaires()


def meilleurs_par_scenario(mesures: dict, base: str) -> dict:
    """Pour chaque scénario, le nom de l'essai au meilleur score (`base` si rien ne le bat)."""
    choix = {}
    for scenario in lancer.SCENARIOS:
        notes = {nom: m["par_scenario"][scenario]["score"] for nom, m in mesures.items()}
        meilleur = max(notes, key=notes.get)
        choix[scenario] = meilleur if notes[meilleur] > notes[base] else base
    return choix


def explorer(prefixe, base, grille, attendus, calculer, e, repli, decoupe):
    """Un réglage changé à la fois autour de `base`. Renvoie ({nom: réglage}, {nom: mesure})."""
    reglages = {"base": base}
    for cle, valeurs in grille.items():
        for valeur in valeurs:
            reglages[f"{cle}={valeur}"] = varier(base, **{cle: valeur})
    mesures = {}
    for nom, r in reglages.items():
        attendu = attendus.get(nom.split("=")[0], "inconnu")
        _, mesures[nom] = essayer(
            f"{prefixe}:{nom}",
            r.en_dict(),
            attendu,
            lambda r=r: calculer(e, r),
            e,
            repli,
            decoupe,
        )
        if nom != "base":
            dire("    " + lancer.adopte(mesures[nom], mesures["base"])[1])
    return reglages, mesures


def grille_voisins(
    decoupe: str = "V", grille: dict | None = None, base: RV | None = None, prefixe="voisins"
):
    e, v, repli = preparer(decoupe)
    with lancer.reserver("grille playlists jumelles", 2.2):
        modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
        dire(f"voisinage prêt : {modele.x.shape[0]} playlists, {len(modele.vocab)} jetons de titre")
        base = base or REGLAGES_VOISINS["defaut"]
        grille = grille or {
            "k": [250, 1000, 2000],
            "rho": [0.3, 0.45],
            "puissance": [1.5, 2.5],
            "exp_longueur": [0.3, 0.4],
            "lissage": [50.0],
            "poids_titre": [0.0, 0.1, 0.6],
            "lambda_position": [0.5, 1.0, 2.0],
            "ponderation": ["idf"],
        }
        # Attentes écrites d'après une découpe jetable de 2 000 playlists (bruit de ±0,003).
        attendus = {
            "base": "rapport A + mots du titre : 0,160 à 0,172 (0,1675 sur la découpe jetable)",
            "k": "plat entre 500 et 1 000 (écart < 0,001) ; 250 et 2 000 un peu en dessous",
            "rho": "0,38 est l'optimum ; 0,3 et 0,45 perdent 0,001 à 0,002",
            "puissance": "2 est l'optimum ; 1,5 et 2,5 perdent 0,001 à 0,003",
            "exp_longueur": "0,3 gagne +0,001 (voisines longues favorisées), surtout 5_morceaux",
            "lissage": "50 gagne +0,001, dans le bruit",
            "poids_titre": "0 perd 0,008 (titre_seul retombe à 0,01) ; 0,1 et 0,6 proches de 0,3",
            "lambda_position": "aucun gain (+0,000 à 0,5, −0,001 à 2) : l'ordre ne sert pas ici",
            "ponderation": "idf (KAENEN) perd 0,005",
            "exp_cible": "0,1 neutre, au-delà ça perd",
        }
        reglages, mesures = explorer(
            prefixe, base, grille, attendus, lambda e, r: lancer.voisins(modele, e, r), e, repli,
            decoupe,
        )  # fmt: skip
        choix = meilleurs_par_scenario(mesures, "base")
        dire(f"meilleur essai par scénario : {choix}")
        return reglages, mesures, choix


def grille_cooc(decoupe: str = "V", grille: dict | None = None, base: RC | None = None):
    e, v, repli = preparer(decoupe)
    with lancer.reserver("grille cooccurrence", 2.5):
        modele = Cooccurrence(v.indptr, v.indices, v.n_morceaux)
        base = base or RC(gamma=0.5, a=0.5, b=0.4)
        grille = grille or {
            "gamma": [0.0, 1.0],
            "b": [0.2, 0.6],
            "a": [0.3, 0.7],
            "puissance": [0.6],
            "idf": [True],
            "lambda_position": [0.5, 1.0, 2.0],
        }
        attendus = {
            "base": "noyau RP3beta adouci : 0,13 à 0,15, sous les playlists jumelles",
            "gamma": "gamma 0,5 bat 0 (cosinus) de 0,01 ; gamma 1 un peu trop fort",
            "b": "optimum vers 0,4 ; 0,2 favorise trop les tubes",
            "a": "peu d'effet (simple pondération des morceaux visibles)",
            "puissance": "0,6 (Creamy) : effet faible, signe inconnu",
            "idf": "petit gain, comme chez KAENEN",
            "lambda_position": "gain faible (+0,001 à +0,002), nul sur titre_25_hasard",
            "k_voisins": "plus de voisins par morceau = un peu plus de rappel@300",
        }
        utiles = np.unique(e.visibles_indices)
        noyaux = {}

        def calculer(e, r: RC):
            cle = (r.gamma, r.b, r.k_voisins)
            if cle not in noyaux:
                noyaux.clear()  # un seul noyau en mémoire à la fois
                noyaux[cle] = modele.noyau(utiles, r)
            return lancer.cooc(modele, e, r, noyau=(utiles, noyaux[cle]))

        reglages, mesures = explorer("cooc", base, grille, attendus, calculer, e, repli, decoupe)
        choix = meilleurs_par_scenario(mesures, "base")
        dire(f"meilleur essai par scénario : {choix}")
        return reglages, mesures, choix


def melanger_visibles(e: candidats.Entree, graine: int = 0) -> candidats.Entree:
    """La même entrée, avec les morceaux visibles de chaque playlist dans un ordre aléatoire."""
    rng = np.random.default_rng(graine)
    indices = np.asarray(e.visibles_indices).copy()
    bornes = np.asarray(e.visibles_indptr)
    for i in range(len(e)):
        rng.shuffle(indices[bornes[i] : bornes[i + 1]])
    return candidats.Entree(
        e.nom, e.playlist_id, e.scenario, e.titres, e.lignes, bornes, indices,
        e.masques_indptr, e.masques_indices,
    )  # fmt: skip


def ordre(decoupe: str = "V", lam: float = 1.0):
    """Question 4 du plan : l'ordre des morceaux visibles compte-t-il ?

    Quatre passes de la source « playlists jumelles » : ordre réel ou mélangé, avec ou sans
    poids de position. Sans poids de position, la source ignore l'ordre : l'écart doit être nul
    (contrôle). Avec, l'écart « réel − mélangé » mesure ce que l'ordre apporte.
    """
    e, v, repli = preparer(decoupe)
    melange = melanger_visibles(e)
    with lancer.reserver("question de l'ordre", 2.2):
        modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
        base = REGLAGES_VOISINS["defaut"]
        notes = {}
        for nom, entree, r, attendu in (
            ("ordre-reel-sans-poids", e, varier(base, lambda_position=0.0), "référence"),
            ("ordre-melange-sans-poids", melange, varier(base, lambda_position=0.0),
             "identique à la référence (la source ignore l'ordre)"),
            ("ordre-reel-avec-poids", e, varier(base, lambda_position=lam),
             "au-dessus de la référence de 0,001 à 0,003"),
            ("ordre-melange-avec-poids", melange, varier(base, lambda_position=lam),
             "sous la référence : des poids posés au hasard font du bruit"),
        ):  # fmt: skip
            _, m = essayer(
                f"voisins:{nom}",
                r.en_dict(),
                attendu,
                lambda entree=entree, r=r: lancer.voisins(modele, entree, r),
                entree,
                repli,
                decoupe,
            )
            notes[nom] = m["notes"]
    for a, b in (
        ("ordre-reel-sans-poids", "ordre-melange-sans-poids"),
        ("ordre-melange-avec-poids", "ordre-reel-avec-poids"),
        ("ordre-reel-sans-poids", "ordre-reel-avec-poids"),
    ):
        dire(f"A = {a} ; B = {b}")
        print(comparer.afficher(comparer.comparer(notes[a], notes[b], scenarios=e.scenario)))
    return notes


# Chaque source : une fonction qui reçoit la vue et rend (calculer(entrée) -> triplets, réglages).


def _source_voisins(v: candidats.Vue):
    modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)

    def calculer(e):
        return lancer.par_scenario(
            e, REGLAGES_VOISINS, lambda sous, r: lancer.voisins(modele, sous, r)
        )

    return calculer, {s: r.en_dict() for s, r in REGLAGES_VOISINS.items()}


def _source_cooc(v: candidats.Vue):
    modele = Cooccurrence(v.indptr, v.indices, v.n_morceaux)

    def calculer(e):
        return lancer.par_scenario(
            e, REGLAGES_COOC, lambda sous, r: lancer.cooc_par_tranches(modele, sous, r)
        )

    return calculer, {s: r.en_dict() for s, r in REGLAGES_COOC.items()}


def _source_suites(v: candidats.Vue):
    from banc.modeles.suites import Suites

    modele = Suites(v.indptr, v.indices, v.n_morceaux)

    def calculer(e):
        morceaux = []
        for debut in range(0, len(e), 15_000):  # par tranches : le noyau reste petit
            choix = np.arange(debut, min(len(e), debut + 15_000))
            sous = lancer.sous_entree(e, choix)
            p, t, s = modele.candidats(*sous.visibles, REGLAGES_SUITES, ordonnee=sous.ordonnee)
            morceaux.append((choix[p], t, s))
        return tuple(np.concatenate([m[i] for m in morceaux]) for i in range(3))

    return calculer, REGLAGES_SUITES.en_dict()


def _source_jumeaux(v: candidats.Vue):
    from banc.modeles import jumeaux

    def calculer(e):
        return jumeaux.candidats(
            v.indptr, v.indices, *e.visibles, REGLAGES_JUMEAUX, e.lignes, e.ordonnee
        )

    return calculer, REGLAGES_JUMEAUX.en_dict()


def _source_groupes(sorte: str, reglages):
    def fabrique(v: candidats.Vue):
        modele = modele_groupes(v, sorte)

        def calculer(e):
            return modele.candidats(*e.visibles, reglages, ordonnee=e.ordonnee)

        return calculer, reglages.en_dict()

    return fabrique


def modele_groupes(v: candidats.Vue, sorte: str):
    """Modèle artiste ou album : groupes et popularité Deezer lus dans le socle."""
    from banc import cache
    from banc.modeles.groupes import Groupes

    morceaux = cache.charger().morceaux
    groupe = morceaux[sorte].to_numpy()
    externe = morceaux["popularity_rank"].to_numpy() / 1e6
    return Groupes(v.indptr, v.indices, v.n_morceaux, groupe, externe)


def sources_connues() -> dict:
    return {
        "voisins": _source_voisins,
        "cooc": _source_cooc,
        "suites": _source_suites,
        "jumeaux": _source_jumeaux,
        "artiste": _source_groupes("artiste", REGLAGES_ARTISTE),
        "album": _source_groupes("album", REGLAGES_ALBUM),
    }


def produire(decoupes: list[str], sources: tuple[str, ...] = ("voisins", "cooc")):
    """Écrit les candidats des sources demandées au format commun pour chaque découpe.

    V, V2 et B partagent la même vue (A + parties visibles) ; test et contrôles partagent
    l'autre (tout l'entraînement + parties visibles du test). Un modèle en mémoire à la fois.
    """
    connues = sources_connues()
    for groupe in candidats.groupes_par_vue(decoupes):  # un pli B2 = sa propre vue
        if not groupe:
            continue
        v = candidats.vue(groupe[0])
        comptes = v.comptes()
        with lancer.reserver(f"candidats {'+'.join(groupe)}", 2.5):
            for source in sources:
                calculer, parametres = connues[source](v)
                for decoupe in groupe:
                    e = candidats.entree(decoupe)
                    chemin = candidats.ecrire(
                        source, decoupe, *calculer(e), e.visibles, parametres, compte_vue=comptes
                    )
                    dire(f"écrit {chemin}")
                del calculer


def mesurer(decoupe: str = "V", sources: tuple[str, ...] = ("voisins", "cooc")):
    """Tableaux des sources écrites et de leur union : score, plafonds, et gain marginal de
    chaque source (ce que le plafond de l'union perd quand on la retire)."""
    e = candidats.entree(decoupe)
    repli = candidats.vue(decoupe).populaires()
    tables = {s: candidats.lire(s, decoupe) for s in sources}
    mesures = {}
    for nom, table in tables.items():
        mesures[nom] = candidats.mesurer(table, e, repli)
        lancer.noter_mesure(f"final:{nom}", {}, decoupe, mesures[nom], 0.0)
        print()
        print(candidats.afficher(mesures[nom], f"== {nom} sur {decoupe} =="))
    if len(tables) > 1:
        nom = "union:" + "+".join(tables)
        mesures[nom] = candidats.mesurer(list(tables.values()), e, repli)
        fusion = {"fusion": "rangs réciproques"}
        lancer.noter_mesure(f"final:{nom}", fusion, decoupe, mesures[nom], 0)
        print()
        print(candidats.afficher(mesures[nom], f"== {nom} sur {decoupe} =="))
        complet = mesures[nom]["plafonds"]
        print()
        print("Gain marginal de chaque source dans l'union (rappel des 300 premiers de chacune) :")
        print(f"{'source retirée':<16}" + "".join(f"{c[:9]:>10}" for c in complet))
        for retiree in tables:
            reste = [t for s, t in tables.items() if s != retiree]
            sans = candidats.plafonds(reste, e)
            ecarts = [complet[c][300]["rappel"] - sans[c][300]["rappel"] for c in complet]
            print(f"{retiree:<16}" + "".join(f"{x:>+10.4f}" for x in ecarts))
            mesures[nom].setdefault("gains", {})[retiree] = dict(zip(complet, ecarts, strict=True))
    return mesures


def deposer(sources: tuple[str, ...] = ("voisins", "cooc")):
    """Écrit les CSV du test (et la variante avec contrôles) pour chaque source et leur union."""
    repli = candidats.vue("test").populaires()
    tables = {s: {d: candidats.lire(s, d) for d in ("test", "controles")} for s in sources}
    if len(sources) > 1:
        tables["union-" + "-".join(sources)] = {
            d: candidats.fusionner([tables[s][d] for s in sources]) for d in ("test", "controles")
        }
    for nom, paire in tables.items():
        for chemin in lancer.ecrire_depot(nom, paire, repli):
            dire(f"dépôt écrit et contrôlé : {chemin}")


def essai_jumeaux(decoupe: str = "V", reglages=None, nom: str = "jumeaux", ecrire: bool = False):
    """Source « même début » : calcul léger (moins de 1 Go), sans verrou lourd."""
    from banc.modeles import jumeaux

    e, v, repli = preparer(decoupe)
    r = reglages or jumeaux.Reglages()
    attendu = (
        "seule : 0,03 à 0,06 (3 % de jumelles exactes à 10 graines, Recall 0,55 sur elles) ; "
        "nulle sur titre_seul et 25 au hasard ; utile surtout dans l'union"
    )

    def fabrique():
        return jumeaux.candidats(
            v.indptr, v.indices, *e.visibles, r, lignes=e.lignes, ordonnee=e.ordonnee
        )

    table, mesure = essayer(nom, r.en_dict(), attendu, fabrique, e, repli, decoupe)
    print(candidats.afficher(mesure, f"== {nom} sur {decoupe} =="))
    if ecrire:
        p, t, s = (table[c].to_numpy() for c in ("playlist_idx", "track_idx", "score"))
        dire(f"écrit {candidats.ecrire(nom, decoupe, p, t, s, e.visibles, r.en_dict())}")
    return table, mesure


def essai_suites(decoupe: str = "V", grille: dict | None = None, base=None, prefixe="suites"):
    """Source « paires ordonnées » : ce qui vient après les derniers morceaux visibles."""
    from banc.modeles.suites import Reglages as RS
    from banc.modeles.suites import Suites

    e, v, repli = preparer(decoupe)
    with lancer.reserver("paires ordonnées", 2.0):
        modele = Suites(v.indptr, v.indices, v.n_morceaux)
        base = base or RS()
        grille = (
            grille
            if grille is not None
            else {
                "fenetre": [3, 30],
                "derniers": [1, 10],
                "decroissance": [0.8],
                "b": [0.0, 0.5],
                "delta": [0.5],
            }
        )
        attendus = {
            "base": "seule : 0,08 à 0,12 sur les scénarios ordonnés (« même début » fait 0,062), "
            "nulle sur titre_seul et 25 au hasard",
            "fenetre": "3 = précis mais court en rappel ; 30 = plus de rappel, moins de NDCG",
            "derniers": "1 seul dernier morceau perd ; 10 gagne un peu sur 10 graines",
            "decroissance": "0,8 (les anciens comptent plus) : effet faible",
            "b": "0 favorise les tubes (perte) ; 0,5 pénalise trop (perte légère)",
            "delta": "0,5 (distance moins pénalisée) : effet faible",
            "k_voisins": "600 voisins par morceau : un peu plus de rappel@300, score inchangé",
            "a": "simple pondération entre morceaux visibles : effet sous 0,002",
        }
        noyaux = {}

        def calculer(e, r):
            derniers = np.unique(_derniers_visibles(e, r.derniers))
            cle = (r.fenetre, r.delta, r.b, r.k_voisins, r.derniers)
            if cle not in noyaux:
                noyaux.clear()
                noyaux[cle] = (derniers, modele.noyau(derniers, r))
            return modele.candidats(*e.visibles, r, ordonnee=e.ordonnee, noyau=noyaux[cle])

        reglages, mesures = explorer(prefixe, base, grille, attendus, calculer, e, repli, decoupe)
        choix = meilleurs_par_scenario(mesures, "base")
        dire(f"meilleur essai par scénario : {choix}")
        return reglages, mesures, choix


def _derniers_visibles(e: candidats.Entree, derniers: int) -> np.ndarray:
    """Les `derniers` derniers morceaux visibles des playlists ordonnées (tableau à plat)."""
    indptr = np.asarray(e.visibles_indptr, dtype=np.int64)
    pris = np.where(e.ordonnee, np.minimum(np.diff(indptr), derniers), 0)
    playlist = np.repeat(np.arange(len(e)), pris)
    recul = np.arange(pris.sum()) - np.repeat(np.cumsum(pris) - pris, pris)
    return np.asarray(e.visibles_indices)[indptr[playlist + 1] - 1 - recul]


def serie3():
    """Production sous un seul verrou : candidats de toutes les sources pour V et le test,
    mélange par scénario et son dépôt, puis candidats pour V2 et B."""
    with lancer.reserver("candidats de toutes les sources", 2.5):
        produire(["V", "test"], TOUTES)
        mesurer("V", TOUTES)
        regler_melange("V", (*TOUTES, "titre"))
        deposer_melange()
        produire(["V2", "B"], TOUTES)


def serie2(decoupe: str = "V"):
    """Deuxième passe sous un seul verrou : combinaisons des meilleurs réglages (jumelles, paires
    ordonnées), puis sources artiste et album."""
    with lancer.reserver("série 2 : combinaisons, artiste, album", 2.5):
        grille_voisins(
            decoupe,
            {"exp_longueur": [0.4, 0.3], "lissage": [100.0, 20.0], "k": [1000]},
            varier(REGLAGES_VOISINS["defaut"], lissage=50.0),
            "voisins2",
        )
        essai_suites(
            decoupe,
            {"fenetre": [60], "k_voisins": [600], "a": [0.3, 0.7], "decroissance": [1.0]},
            REGLAGES_SUITES,
            "suites2",
        )
        essai_groupes(decoupe, "artiste")
        essai_groupes(decoupe, "album")


def serie(decoupe: str = "V"):
    """Cooccurrence puis question de l'ordre, sous un seul verrou."""
    with lancer.reserver("série cooccurrence + ordre", 2.5):
        grille_cooc(decoupe)
        ordre(decoupe)


def essai_groupes(decoupe: str = "V", sorte: str = "artiste", grille: dict | None = None):
    """Source artiste ou album : autres morceaux des groupes visibles, par popularité."""
    e, v, repli = preparer(decoupe)
    with lancer.reserver(f"source {sorte}", 2.2):
        modele = modele_groupes(v, sorte)
        base = RG()
        grille = (
            grille
            if grille is not None
            else {
                "eta": [0.5, 2.0],
                "top": [30, 300],
                "poids_externe": [1.0, 10.0],
                "lambda_position": [1.0],
                "beta": [0.3, 1.0],
            }
        )
        attendus = {
            "base": f"{sorte} seul : 0,03 à 0,07 ; nul sur titre_seul ; vaut par ce qu'il ajoute "
            "au plafond de l'union (morceaux rares ou jamais vus)",
            "eta": "0,5 étale dans l'artiste (plus de rappel@300), 2 concentre sur ses tubes",
            "top": "30 suffit pour le score à 50 ; 300 sert le rappel@300",
            "poids_externe": "la popularité Deezer fait entrer des morceaux jamais vus : "
            "+0,001 à +0,005 de rappel@300, score à 50 inchangé",
            "lambda_position": "effet faible",
            "beta": "les groupes voisins élargissent : rappel@300 en hausse, score à 50 en baisse",
        }
        reglages, mesures = explorer(
            sorte,
            base,
            grille,
            attendus,
            lambda e, r: modele.candidats(*e.visibles, r, ordonnee=e.ordonnee),
            e,
            repli,
            decoupe,
        )
        choix = meilleurs_par_scenario(mesures, "base")
        dire(f"meilleur essai par scénario : {choix}")
        return reglages, mesures, choix


def _rappels_par_lots(lots, e: candidats.Entree, paliers) -> dict:
    """Rappel à plusieurs profondeurs d'une liste longue lue lot par lot (rien n'est gardé).

    `lots` : itérable de (playlist_idx, track_idx, score) triés par playlist puis score.
    Renvoie {scénario ou "global": {palier: part des morceaux cachés dans les `palier` premiers}}.
    """
    n = len(e)
    nb_masques = np.diff(e.masques_indptr).astype(np.int64)
    base = np.int64(candidats.vue(e.nom).n_morceaux + 1)
    cles_masques = np.repeat(np.arange(n, dtype=np.int64), nb_masques) * base + e.masques_indices
    trouves = {k: np.zeros(n, dtype=np.int64) for k in paliers}
    for p, t, _ in lots:
        p = p.astype(np.int64)
        debuts = np.searchsorted(p, np.arange(n))
        rang = np.arange(len(p)) - debuts[p]
        bon = np.isin(p * base + t, cles_masques)
        for k in paliers:
            trouves[k] += np.bincount(p[bon & (rang < k)], minlength=n)
    groupes = {"global": np.ones(n, dtype=bool)}
    groupes |= {s: e.scenario == s for s in lancer.SCENARIOS}
    return {
        nom: {k: float((trouves[k] / nb_masques)[choix].mean()) for k in paliers}
        for nom, choix in groupes.items()
    }


def profondeur(decoupe: str = "V", sources=("voisins", "cooc"), paliers=(300, 1000, 3000)):
    """Que gagne-t-on à descendre plus bas dans la liste ? Rappel à 300, 1 000 et 3 000 des
    playlists jumelles (k = 500 puis 2 000 voisines) et de la cooccurrence (500 puis 2 000
    voisins par morceau), sans rien écrire. Le format commun reste à 300 ; une liste longue
    s'obtient par `Voisinage.par_lots(..., n_candidats=3000)`."""
    e, v, _ = preparer(decoupe)
    n = max(paliers)
    resultats = {}

    def noter(nom, parametres, attendu, lots):
        import time

        from banc import journal

        journal.journaliser(session=lancer.SESSION, modele=nom, parametres=parametres,
                            decoupe=decoupe, score=None, note="ATTENDU : " + attendu)  # fmt: skip
        debut = time.perf_counter()
        r = _rappels_par_lots(lots, e, paliers)
        duree = time.perf_counter() - debut
        texte = " ; ".join(f"rappel@{k} {r['global'][k]:.4f}" for k in paliers)
        journal.journaliser(session=lancer.SESSION, modele=nom, parametres=parametres,
                            decoupe=decoupe, score=None, duree_s=duree,
                            note=f"{texte} ; attendu : {attendu}")  # fmt: skip
        dire(f"{nom:<24} {texte} | {duree:4.0f} s")
        for scenario in lancer.SCENARIOS:
            dire(f"    {scenario:<17}" + "".join(f"{r[scenario][k]:>9.4f}" for k in paliers))
        resultats[nom] = r

    with lancer.reserver("profondeur des listes", 2.5):
        if "voisins" in sources:
            modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
            base = REGLAGES_VOISINS["defaut"]
            for k, attendu in (
                (500, "0,314 à 300 (déjà mesuré) ; 0,40 à 1 000 ; guère plus à 3 000 (500 "
                      "voisines n'ont pas 3 000 morceaux utiles)"),
                (2000, "0,317 à 300 ; 0,44 à 1 000 et 0,55 à 3 000 (mesures de la session "
                       "principale : 0,443 et 0,546)"),
            ):  # fmt: skip
                r = varier(base, k=k)
                lots = modele.par_lots(*e.visibles, r, e.lignes, e.titres, e.ordonnee, n)
                noter(f"profondeur:voisins-k{k}", r.en_dict(), attendu, lots)
            del modele
        if "cooc" in sources:
            modele = Cooccurrence(v.indptr, v.indices, v.n_morceaux)
            for k, attendu in (
                (500, "0,28 à 300 (déjà mesuré) ; 0,37 à 1 000 ; 0,44 à 3 000"),
                (2000, "même rappel à 300 ; +0,01 à +0,03 à 3 000"),
            ):
                r = varier(REGLAGES_COOC["defaut"], k_voisins=k)

                def tranches(r=r):
                    for debut in range(0, len(e), 2000):
                        choix = np.arange(debut, min(len(e), debut + 2000))
                        p, t, s = lancer.cooc(modele, lancer.sous_entree(e, choix), r, n=n)
                        yield choix[p].astype(np.int32), t, s

                noter(f"profondeur:cooc-k{k}", r.en_dict(), attendu, tranches())
    return resultats


def votes_artistes(decoupes=("V", "V2", "B", "test"), n_artistes: int = 300):
    """Écrit `candidats/<decoupe>/votes_artistes.parquet` : pour chaque playlist, les artistes
    les plus votés par ses playlists voisines (vote = poids de la voisine × nombre de morceaux
    de l'artiste dans la voisine). Colonnes : `playlist_idx` (int32), `artiste` (int32, entier
    d'artiste du socle), `vote` (float32), `rang` (int16, 1 = le plus voté). Ce n'est PAS une
    source de candidats : c'est une table de variables pour le reclasseur."""
    import polars as pl

    from banc import cache

    artiste = cache.charger().morceaux["artiste"].to_numpy()
    r = REGLAGES_VOISINS["defaut"]
    for groupe in candidats.groupes_par_vue([d for d in decoupes if d != "controles"]):
        groupe = [d for d in groupe if d != "controles"]
        if not groupe:
            continue
        v = candidats.vue(groupe[0])
        with lancer.reserver(f"votes d'artistes {'+'.join(groupe)}", 2.5):
            modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
            for decoupe in groupe:
                e = candidats.entree(decoupe)
                p, g, vote = modele.votes_groupes(
                    *e.visibles, artiste, r, e.lignes, e.titres, e.ordonnee, n_artistes
                )
                debuts = np.searchsorted(p, np.arange(len(e)))
                rang = (np.arange(len(p)) - debuts[p] + 1).astype(np.int16)
                table = pl.DataFrame({"playlist_idx": p, "artiste": g, "vote": vote, "rang": rang})
                sortie = candidats.dossier() / decoupe / "votes_artistes.parquet"
                sortie.parent.mkdir(parents=True, exist_ok=True)
                table.write_parquet(sortie.with_suffix(".tmp"), compression="zstd")
                sortie.with_suffix(".tmp").replace(sortie)
                dire(f"écrit {sortie} ({len(table)} lignes)")
                if e.masques_indptr is not None and decoupe == "V":
                    _controle_votes(e, artiste, p, g, rang)
            del modele


def _controle_votes(e, artiste, p, g, rang) -> None:
    """Part des morceaux cachés dont l'artiste est parmi les 10, 100, 300 artistes les plus
    votés, et part dont l'artiste est déjà visible (repère : 57,7 % à 100, 16,2 % visibles)."""
    n = len(e)
    base = np.int64(int(artiste.max()) + 2)
    lignes = np.repeat(np.arange(n, dtype=np.int64), np.diff(e.masques_indptr))
    art = artiste[e.masques_indices].astype(np.int64)
    cles = lignes * base + art
    connu = art >= 0
    votes = p.astype(np.int64) * base + g
    texte = []
    for k in (10, 100, 300):
        texte.append(f"dans les {k} : {np.isin(cles, votes[rang <= k])[connu].mean():.3f}")
    vis = np.repeat(np.arange(n, dtype=np.int64), np.diff(e.visibles_indptr)) * base + artiste[
        e.visibles_indices
    ].astype(np.int64)
    texte.append(f"artiste déjà visible : {np.isin(cles, vis)[connu].mean():.3f}")
    dire("contrôle sur V, artiste d'un morceau caché " + " ; ".join(texte))


def essai_passage(decoupe: str = "V", grille: dict | None = None, ecrire: bool = False):
    """Source « vote par passage » (X1, recette 3) : les voisines votent plus fort pour les
    morceaux rangés près de ceux qu'elles partagent avec nous."""
    from banc.modeles import voisins_pos

    e, v, repli = preparer(decoupe)
    with lancer.reserver("vote par passage", 2.5):
        modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
        base = voisins_pos.Reglages(voisins=REGLAGES_VOISINS["defaut"])
        grille = (
            grille
            if grille is not None
            else {
                "sigma": [5.0, 40.0],
                "epsilon": [0.1, 0.6],
                "arriere": [0.5, 0.0],
            }
        )
        attendus = {
            "base": "au-dessus de `voisins` (0,1702) de +0,003 à +0,010 sur les scénarios ordonnés "
            "(la source d'ordre seule y fait 0,15) ; égal sur titre seul",
            "sigma": "5 trop étroit (moins de rappel), 40 proche du vote en bloc",
            "epsilon": "0,1 pousse la proximité : gain en NDCG, perte de rappel@300",
            "arriere": "compter moins ce qui précède les morceaux communs aide les scénarios "
            "ordonnés (+0,002) et gêne 25 au hasard",
        }

        def calculer(e, r):
            return voisins_pos.candidats(
                modele, v.indptr, v.indices, *e.visibles, r, e.lignes, e.titres, e.ordonnee
            )

        reglages, mesures = explorer("passage", base, grille, attendus, calculer, e, repli, decoupe)
        choix = meilleurs_par_scenario(mesures, "base")
        dire(f"meilleur essai par scénario : {choix}")
        return reglages, mesures, choix


NON_SOURCES = ("melange", "melange_vt", "votes_artistes")


def controle_vue(decoupes=("V", "V2", "B", "test")) -> dict:
    """Pour chaque fichier de candidats : nombre de candidats absents de la vue (fuite en
    validation) et, sur V, la part de ces candidats qui sont des morceaux cachés."""
    import polars as pl

    resultat = {}
    vues = {}
    for decoupe in decoupes:
        cle = candidats.cle_de_vue(decoupe)
        if cle not in vues:
            vues.clear()
            vues[cle] = candidats.vue(decoupe).comptes()
        comptes = vues[cle]
        e = candidats.entree(decoupe)
        for chemin in sorted((candidats.dossier() / decoupe).glob("*.parquet")):
            source = chemin.stem
            if source in NON_SOURCES:
                continue
            table = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx", "rang"])
            pistes = table["track_idx"].to_numpy()
            hors = (pistes >= len(comptes)) | (comptes[np.minimum(pistes, len(comptes) - 1)] == 0)
            ligne = {"lignes": len(table), "hors_vue": int(hors.sum())}
            if e.masques_indptr is not None and hors.any():
                base = np.int64(len(comptes) + 1)
                lignes = table["playlist_idx"].to_numpy().astype(np.int64)
                cles = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr))
                caches = cles * base + e.masques_indices
                ligne["dont_caches"] = float(
                    np.isin(lignes[hors] * base + pistes[hors], caches).mean()
                )
            resultat[(decoupe, source)] = ligne
            texte = f"{decoupe:<9} {source:<20} {ligne['lignes']:>10} lignes"
            texte += f", hors vue {ligne['hors_vue']:>8}"
            if "dont_caches" in ligne:
                texte += f" (dont cachés : {ligne['dont_caches']:.1%})"
            dire(texte)
    return resultat


def couverture_union(e: candidats.Entree, comptes, exclure=(), k: int = 300):
    """Clés (playlist × base + morceau) des cachés, et booléen « dans les `k` premiers d'au
    moins une source écrite » (sources hors vue filtrées : mesure honnête)."""
    import polars as pl

    base = np.int64(len(comptes) + 1)
    nb = np.diff(e.masques_indptr).astype(np.int64)
    cles = np.repeat(np.arange(len(e), dtype=np.int64), nb) * base + e.masques_indices
    ordre = np.argsort(cles)
    cles = cles[ordre]
    couvert = np.zeros(len(cles), dtype=bool)
    noms = []
    for chemin in sorted((candidats.dossier() / e.nom).glob("*.parquet")):
        if chemin.stem in NON_SOURCES or chemin.stem in exclure:
            continue
        t = pl.read_parquet(chemin, columns=["playlist_idx", "track_idx", "rang"])
        t = t.filter(pl.col("rang") <= k)
        pistes = t["track_idx"].to_numpy()
        vues = comptes[np.minimum(pistes, len(comptes) - 1)] > 0
        sk = t["playlist_idx"].to_numpy()[vues].astype(np.int64) * base + pistes[vues]
        couvert |= np.isin(cles, sk)
        noms.append(chemin.stem)
    lignes = cles // base
    return cles, lignes, couvert, noms


def marches(e: candidats.Entree) -> dict:
    """{marché: masque des playlists} lu dans `cache/types_playlist_<decoupe>.parquet`
    (vide si le fichier manque)."""
    import polars as pl

    from banc import cache

    chemin = cache.RACINE / "cache" / f"types_playlist_{e.nom}.parquet"
    if not chemin.exists():
        return {}
    t = pl.read_parquet(chemin, columns=["playlist_idx", "marche"]).sort("playlist_idx")
    marche = np.full(len(e), "inconnu", dtype=object)
    marche[t["playlist_idx"].to_numpy()] = t["marche"].to_numpy()
    return {f"marché {m}": marche == m for m in dict.fromkeys(marche.tolist())}


def _par_playlist(lignes, drapeau, e, extra=None):
    """Moyenne par playlist de (cachés marqués / cachés), globale, par scénario et par les
    groupes de `extra` ({nom: masque des playlists})."""
    nb = np.diff(e.masques_indptr)
    part = np.bincount(lignes[drapeau], minlength=len(e)) / nb
    groupes = {"global": np.ones(len(e), dtype=bool)}
    groupes |= {sc: e.scenario == sc for sc in lancer.SCENARIOS}
    groupes |= extra or {}
    return {nom: float(part[choix].mean()) for nom, choix in groupes.items()}


def empreinte(decoupe: str = "V"):
    """Mesure de l'empreinte d'auteur (message de la session principale, 18h) :
    (a) part des playlists avec au moins 1 (ou 2) morceaux visibles vus dans 2 à 5 playlists ;
    (b) part des cachés présents dans les playlists sœurs (toutes, puis 300 premiers) ;
    (c) part des cachés trouvés par les sœurs et ABSENTS de l'union des sources actuelles ;
    (d) les mêmes avec 2 morceaux rares partagés."""
    from banc import journal
    from banc.modeles.soeurs import Reglages as RSo
    from banc.modeles.soeurs import Soeurs

    e = candidats.entree(decoupe)
    v = candidats.vue(decoupe)
    comptes = v.comptes()
    attendu = (
        "(a) 50 à 70 % des playlists à 10 graines ont un morceau rare ; (b) 8 à 15 % des "
        "cachés dans les sœurs ; (c) 1 à 2 % des cachés hors union ; (d) moitié moins"
    )
    journal.journaliser(session=lancer.SESSION, modele="empreinte", parametres={},
                        decoupe=decoupe, score=None, note="ATTENDU : " + attendu)  # fmt: skip
    pop = comptes[e.visibles_indices]
    rare = (pop >= 2) & (pop <= 5)
    lignes_vis = np.repeat(np.arange(len(e)), np.diff(e.visibles_indptr))
    n_rares = np.bincount(lignes_vis[rare], minlength=len(e))
    par_marche = marches(e)
    for seuil in (1, 2):
        texte = " ".join(
            f"{sc} {(n_rares[e.scenario == sc] >= seuil).mean():.3f}" for sc in lancer.SCENARIOS
        )
        texte += " · " + " ".join(
            f"{m} {(n_rares[choix] >= seuil).mean():.3f}" for m, choix in par_marche.items()
        )
        dire(f"(a) playlists avec au moins {seuil} morceau(x) visible(s) rare(s) : "
             f"global {(n_rares >= seuil).mean():.3f} · {texte}")  # fmt: skip
    cles, lignes, couvert, noms = couverture_union(e, comptes, exclure=("soeurs",))
    dire(f"union actuelle ({len(noms)} sources : {', '.join(noms)}) : rappel@300 "
         f"{_par_playlist(lignes, couvert, e)['global']:.4f}")  # fmt: skip
    resultats = {}
    with lancer.reserver("empreinte d'auteur", 2.0):
        modele = Soeurs(v.indptr, v.indices, v.n_morceaux)
        base = np.int64(len(comptes) + 1)
        for nom, r in (("1 partage", RSo()), ("2 partages", RSo(min_partages=2))):
            tout = np.zeros(len(cles), dtype=bool)
            tete = np.zeros(len(cles), dtype=bool)
            taille = 0
            for p, t, _ in modele.par_lots(*e.visibles, r, e.lignes, n_candidats=100_000):
                sk = p.astype(np.int64) * base + t
                tout |= np.isin(cles, sk)
                debuts = np.searchsorted(p, np.arange(len(e)))
                rang = np.arange(len(p)) - debuts[p]
                tete |= np.isin(cles, sk[rang < 300])
                taille += len(p)
            resultats[nom] = {
                "b_tout": _par_playlist(lignes, tout, e, par_marche),
                "b_300": _par_playlist(lignes, tete, e, par_marche),
                "c_tout": _par_playlist(lignes, tout & ~couvert, e, par_marche),
                "c_300": _par_playlist(lignes, tete & ~couvert, e, par_marche),
            }
            x = resultats[nom]
            texte = (f"(b) dans les sœurs {x['b_tout']['global']:.4f} (300 premiers "
                     f"{x['b_300']['global']:.4f}) ; (c) hors union {x['c_tout']['global']:.4f} "
                     f"(300 premiers {x['c_300']['global']:.4f}) ; {taille / len(e):.0f} "
                     f"morceaux de sœurs par playlist")  # fmt: skip
            dire(f"{nom} : {texte}")
            for sc in (*lancer.SCENARIOS, *par_marche):
                dire(f"    {sc:<17} dans {x['b_tout'][sc]:.4f}  hors union {x['c_tout'][sc]:.4f}"
                     f"  hors union@300 {x['c_300'][sc]:.4f}")  # fmt: skip
            journal.journaliser(session=lancer.SESSION, modele=f"empreinte:{nom}",
                                parametres=r.en_dict(), decoupe=decoupe, score=None,
                                note=texte + " ; attendu : " + attendu)  # fmt: skip
    return resultats


def poids_votes(e: candidats.Entree, artiste, n_artistes: int = 20, hors_visibles=True):
    """Matrice playlists × artistes : vote des voisines (`votes_artistes`) ramené au premier,
    pour les `n_artistes` premiers, sans les artistes des morceaux visibles si demandé."""
    import polars as pl
    from scipy import sparse

    votes = pl.read_parquet(candidats.dossier() / e.nom / "votes_artistes.parquet")
    if hors_visibles:
        vis = pl.DataFrame(
            {
                "playlist_idx": np.repeat(
                    np.arange(len(e), dtype=np.int32), np.diff(e.visibles_indptr)
                ),
                "artiste": artiste[e.visibles_indices].astype(np.int32),
            }
        ).unique()
        votes = votes.join(vis, on=["playlist_idx", "artiste"], how="anti")
    votes = votes.sort(["playlist_idx", "vote"], descending=[False, True])
    votes = votes.with_columns(pl.int_range(1, pl.len() + 1).over("playlist_idx").alias("r"))
    votes = votes.filter(pl.col("r") <= n_artistes)
    votes = votes.with_columns(
        (pl.col("vote") / pl.col("vote").max().over("playlist_idx")).alias("v")
    )
    return sparse.csr_matrix(
        (
            votes["v"].to_numpy().astype(np.float32),
            (votes["playlist_idx"].to_numpy(), votes["artiste"].to_numpy()),
        ),
        shape=(len(e), int(artiste.max()) + 1),
    )


def essai_artistes_votes(decoupe: str = "V", grille=((20, 30, True), (20, 100, True),
                         (50, 30, True), (100, 30, True), (20, 30, False))):  # fmt: skip
    """Source « artistes votés » jugée sur les cachés qu'elle ajoute à l'union (hors union)."""
    from banc import cache, journal

    e = candidats.entree(decoupe)
    v = candidats.vue(decoupe)
    comptes = v.comptes()
    artiste = cache.charger().morceaux["artiste"].to_numpy()
    cles, lignes, couvert, noms = couverture_union(e, comptes)
    dire(f"union actuelle ({len(noms)} sources) : rappel@300 "
         f"{_par_playlist(lignes, couvert, e)['global']:.4f}")  # fmt: skip
    base_cle = np.int64(len(comptes) + 1)
    repli = v.populaires()
    with lancer.reserver("source artistes votés", 2.0):
        modele = modele_groupes(v, "artiste")
        for n_art, top, hors in grille:
            attendu = (
                f"{n_art} artistes, {top} morceaux chacun, hors visibles={hors} : score seul "
                "0,05 à 0,09 ; +0,5 à +1,5 point de rappel@300 hors union"
            )
            nom = f"artistes_votes:{n_art}x{top}{'' if hors else '+visibles'}"
            journal.journaliser(session=lancer.SESSION, modele=nom, parametres={}, decoupe=decoupe,
                                score=None, note="ATTENDU : " + attendu)  # fmt: skip
            poids = poids_votes(e, artiste, n_art, hors)
            p, t, sc = modele.depuis_poids(poids, *e.visibles, RG(top=top))
            table = candidats.normaliser(p, t, sc, e.visibles)
            m = candidats.mesurer(table, e, repli)
            sk = (
                table["playlist_idx"].to_numpy().astype(np.int64) * base_cle
                + table["track_idx"].to_numpy()
            )
            trouve = np.isin(cles, sk)
            ajout = _par_playlist(lignes, trouve & ~couvert, e)
            texte = (f"score {m['score']['score']:.4f} ; rappel@300 "
                     f"{m['plafonds']['global'][300]['rappel']:.4f} ; hors union "
                     f"{ajout['global']:.4f} (titre+10 {ajout['titre_10']:.4f}, 25 au hasard "
                     f"{ajout['titre_25_hasard']:.4f})")  # fmt: skip
            dire(f"{nom:<32} {texte}")
            journal.journaliser(session=lancer.SESSION, modele=nom, parametres={"n_artistes": n_art,
                                "top": top, "hors_visibles": hors}, decoupe=decoupe,
                                score=m["score"], par_scenario=m["par_scenario"],
                                note=texte + " ; attendu : " + attendu)  # fmt: skip


def ecrire_artistes_votes(decoupes=("V", "V2", "B", "test"), n_artistes=20, top=30):
    """Source `artistes_votes` : les `top` morceaux les plus fréquents des `n_artistes` artistes
    les plus votés par les voisines (`votes_artistes`), hors artistes déjà visibles."""
    from banc import cache

    artiste = cache.charger().morceaux["artiste"].to_numpy()
    parametres = {"n_artistes": n_artistes, "top": top, "hors_visibles": True}
    for groupe in candidats.groupes_par_vue(decoupes):
        groupe = [d for d in groupe if d != "controles"]  # pas de table de votes
        if not groupe:
            continue
        v = candidats.vue(groupe[0])
        comptes = v.comptes()
        with lancer.reserver(f"artistes votés {'+'.join(groupe)}", 2.0):
            modele = modele_groupes(v, "artiste")
            for decoupe in groupe:
                e = candidats.entree(decoupe)
                poids = poids_votes(e, artiste, n_artistes, True)
                triplets = modele.depuis_poids(poids, *e.visibles, RG(top=top))
                chemin = candidats.ecrire(
                    "artistes_votes", decoupe, *triplets, e.visibles, parametres,
                    compte_vue=comptes,
                )  # fmt: skip
                dire(f"écrit {chemin}")


def produire_long(decoupes, n: int = 1000, nom: str | None = None):
    """Liste longue de la source « playlists jumelles » : `voisins_<n>`, rangs 1 à `n`, mêmes
    réglages que `voisins` (dont elle reprend les 300 premiers à l'identique).

    Mesure sur V impair (28 nov., 19:54) : les rangs 301 à 1 000 ajoutent +3,49 points de
    cachés HORS de l'union des 14 sources (titre seul +2,70 ; 25 au hasard +4,08). Ce n'est pas
    le format commun (300 au plus) : un nom de source à part, pour le tri en deux étages.
    Mémoire : avec un seul réglage (le cas réel), écriture au fil de l'eau par
    `candidats.ecrire_par_lots` : le modèle plus un lot de playlists, quelle que soit la
    découpe. Avec des réglages par scénario : tout en mémoire (12 octets × n × playlists).
    Les découpes partent une à une ; une vue est reconstruite pour chaque pli B2.
    """
    from banc.journal import memoire_max_mo

    nom = nom or f"voisins_{n}"
    parametres = {sc: rs.en_dict() for sc, rs in REGLAGES_VOISINS.items()} | {"n": n}
    for groupe in candidats.groupes_par_vue(decoupes):
        v = candidats.vue(groupe[0])
        comptes = v.comptes()
        with lancer.reserver(f"liste longue {nom} {'+'.join(groupe)}", 1.5):
            modele = Voisinage(v.indptr, v.indices, v.n_morceaux, v.titres)
            for decoupe in groupe:
                e = candidats.entree(decoupe)
                if len(REGLAGES_VOISINS) == 1:
                    lots = modele.par_lots(
                        *e.visibles, REGLAGES_VOISINS["defaut"], e.lignes, e.titres,
                        e.ordonnee, n_candidats=n,
                    )  # fmt: skip
                    chemin = candidats.ecrire_par_lots(
                        nom, decoupe, lots, e.visibles, parametres, n_max=n, compte_vue=comptes
                    )
                else:
                    p, t, s = lancer.par_scenario(  # mêmes réglages par scénario que `voisins`
                        e,
                        REGLAGES_VOISINS,
                        lambda sous, rs, m=modele: lancer.voisins(m, sous, rs, n=n),
                    )
                    chemin = candidats.ecrire(
                        nom, decoupe, p, t, s, e.visibles, parametres, n_max=n,
                        compte_vue=comptes,
                    )  # fmt: skip
                dire(f"écrit {chemin} (pic mémoire du processus {memoire_max_mo():.0f} Mo)")
            del modele


def produire_cooc_pleine(decoupes, n: int = 300):
    """Source `cooc_pleine` (rapport W2) : cooccurrence sans élagage sur les morceaux de compte
    ≥ 50, b 0,4 ; les 10 premiers de `titre` jouent les visibles pour « titre seul » (et
    s'ajoutent à poids 0,5 pour « titre + 1 »). Écriture au fil de l'eau, zéro hors vue."""
    from banc.journal import memoire_max_mo
    from banc.modeles.cooc_pleine import CoocPleine, Reglages, pseudo_titre

    r = Reglages()
    for groupe in candidats.groupes_par_vue(decoupes):
        groupe = [d for d in groupe if d != "controles" or "controles" in decoupes]
        v = candidats.vue(groupe[0])
        comptes = v.comptes()
        with lancer.reserver(f"cooc_pleine {'+'.join(groupe)}", 1.8):
            modele = CoocPleine(v.indptr, v.indices, v.n_morceaux, r)
            for decoupe in groupe:
                e = candidats.entree(decoupe)
                titre = candidats.chemin("titre", decoupe)
                pseudo = pseudo_titre(titre, e.scenario) if titre.exists() else {}
                lots = modele.par_lots(*e.visibles, pseudo=pseudo, n_candidats=n)
                chemin = candidats.ecrire_par_lots(
                    "cooc_pleine", decoupe, lots, e.visibles,
                    r.en_dict() | {"pseudo_titre": bool(pseudo)}, n_max=n, compte_vue=comptes,
                )  # fmt: skip
                dire(f"écrit {chemin} (pic mémoire du processus {memoire_max_mo():.0f} Mo)")
            del modele


def froid(decoupe: str = "V") -> dict:
    """Question 3 du plan, côté données : parmi les morceaux cachés, combien sont atteignables ?

    Pour chaque morceau caché, on compte les playlists de la vue qui le contiennent : 0 = aucun
    modèle fondé sur les playlists ne peut le proposer (il faut les métadonnées ou les vecteurs).
    Renvoie {scénario ou "global": parts des morceaux cachés par tranche de fréquence}.
    """
    e = candidats.entree(decoupe)
    v = candidats.vue(decoupe)
    pop = np.bincount(v.indices, minlength=v.n_morceaux)[e.masques_indices]
    lignes = np.repeat(np.arange(len(e)), np.diff(e.masques_indptr))
    tranches = {"0": pop == 0, "1": pop == 1, "2-4": (pop >= 2) & (pop <= 4)}
    tranches |= {"5-19": (pop >= 5) & (pop <= 19), "20+": pop >= 20}
    resultat = {}
    groupes = {"global": np.ones(len(e), dtype=bool)}
    groupes |= {s: e.scenario == s for s in lancer.SCENARIOS}
    print(f"{'scénario':<17}" + "".join(f"{t:>8}" for t in tranches))
    for nom, choix in groupes.items():
        dans = choix[lignes]
        resultat[nom] = {t: float(m[dans].mean()) for t, m in tranches.items()}
        print(f"{nom:<17}" + "".join(f"{x:>8.3f}" for x in resultat[nom].values()))
    return resultat


VALEURS_MELANGE = (0.0, 0.05, 0.1, 0.2, 0.35, 0.5, 0.75, 1.0)


def regler_melange(decoupe: str = "V", sources: tuple[str, ...] = ("voisins", "cooc"), passes=2):
    """Poids du mélange par scénario, réglés sur la découpe par essais successifs (un poids à
    la fois, on garde ce qui améliore). Calcul léger. Écrit `candidats/melange.json`.

    Mélange = somme pondérée des scores de chaque source, divisés par leur maximum dans la
    playlist (`candidats.fusionner_scores`). Renvoie (poids, mesure du mélange sur la découpe).
    """
    import json

    import polars as pl

    e = candidats.entree(decoupe)
    repli = candidats.vue(decoupe).populaires()
    tables = {s: candidats.lire(s, decoupe) for s in sources}
    numeros = pl.DataFrame(
        {"playlist_idx": np.arange(len(e), dtype=np.int32), "scenario": e.scenario.tolist()}
    )
    poids = {}
    for scenario in lancer.SCENARIOS:
        choix = e.scenario == scenario
        garde = numeros.filter(pl.col("scenario") == scenario).select("playlist_idx")
        parts = {s: t.join(garde, on="playlist_idx", how="semi") for s, t in tables.items()}

        def noter(p, parts=parts, choix=choix):
            if not any(p.get(s, 0) > 0 and len(parts[s]) for s in parts):
                return 0.0
            fusion = candidats.fusionner_scores(
                list(parts.values()), [p.get(s, 0.0) for s in parts]
            )
            pred = candidats.predictions(fusion, len(e))
            notes = comparer.noter(pred, e.masques_indptr, e.masques_indices)
            return comparer.harmonique(notes.ndcg[choix].mean(), notes.recall[choix].mean())

        seuls = {s: noter({s: 1.0}) for s in sources}
        depart = max(seuls, key=seuls.get)
        actuel, meilleur = {depart: 1.0}, seuls[depart]
        for _ in range(passes):
            for source in sources:
                for valeur in VALEURS_MELANGE:
                    essai = actuel | {source: valeur}
                    note = noter(essai)
                    if note > meilleur + 1e-5:
                        actuel, meilleur = essai, note
        poids[scenario] = {s: v for s, v in actuel.items() if v > 0}
        dire(f"mélange {scenario:<16} {meilleur:.4f} (meilleure source seule : {depart} "
             f"{seuls[depart]:.4f}) poids {poids[scenario]}")  # fmt: skip
    poids["defaut"] = poids["titre_10"]
    chemin = candidats.dossier() / "melange.json"
    contenu = {"sources": list(sources), "regle_sur": decoupe, "poids": poids}
    chemin.write_text(json.dumps(contenu, indent=1, ensure_ascii=False), encoding="utf-8")
    fusion = candidats.fusionner_par_scenario(tables, e, poids)
    mesure = candidats.mesurer(fusion, e, repli)
    lancer.noter_mesure("final:melange", {"poids": poids}, decoupe, mesure, 0.0)
    print(candidats.afficher(mesure, f"== mélange par scénario de {'+'.join(sources)} =="))
    return poids, mesure


def deposer_melange(nom: str = "melange"):
    """Fichiers de dépôt du mélange par scénario (poids lus dans `candidats/melange.json`)."""
    import json

    chemin = candidats.dossier() / "melange.json"
    contenu = json.loads(chemin.read_text(encoding="utf-8"))
    repli = candidats.vue("test").populaires()
    tables = {}
    for decoupe in ("test", "controles"):
        e = candidats.entree(decoupe)
        sources = {}
        for source in contenu["sources"]:
            try:
                sources[source] = candidats.lire(source, decoupe)
            except FileNotFoundError:  # une source d'une autre session, non écrite ici
                dire(f"source {source} absente pour {decoupe} : ignorée")
        poids = contenu["poids"]
        if decoupe == "controles":  # un seul morceau, pas de titre : comme « titre + 1 » sans titre
            poids = {"defaut": poids["titre_1"]}
        tables[decoupe] = candidats.fusionner_par_scenario(sources, e, poids)
    for sortie in lancer.ecrire_depot(nom, tables, repli):
        dire(f"dépôt écrit et contrôlé : {sortie}")


def tableau(decoupe: str = "V", prefixe: str = "") -> str:
    """Tableau markdown des essais mesurés (`mesures.jsonl`), dernier essai de chaque nom."""
    import json

    chemin = candidats.dossier() / "mesures.jsonl"
    derniers = {}
    for brut in chemin.read_text(encoding="utf-8").splitlines():
        ligne = json.loads(brut)
        if ligne["decoupe"] == decoupe and ligne["nom"].startswith(prefixe):
            derniers[ligne["nom"]] = ligne
    courts = ["titre", "t+1", "5", "10", "t+10", "25h"]
    entete = ["essai", "score", *courts, "r@50", "r@100", "r@300", "pl@300", "moitiés", "s"]
    lignes = ["| " + " | ".join(entete) + " |", "|" + "---|" * len(entete)]
    for nom, m in derniers.items():
        p = m["plafonds"]["global"]
        cases = [nom, f"{m['score']['score']:.4f}"]
        cases += [f"{m['par_scenario'][s]['score']:.3f}" for s in lancer.SCENARIOS]
        cases += [f"{p[str(k)]['rappel']:.3f}" for k in (50, 100, 300)]
        cases += [f"{p['300']['plafond']:.3f}"]
        cases += [f"{m['moities'][0]:.4f} / {m['moities'][1]:.4f}", f"{m['duree_s']:.0f}"]
        lignes.append("| " + " | ".join(cases).replace(".", ",") + " |")
    texte = chr(10).join(lignes)
    print(texte)
    return texte


def premier_depot(sources: tuple[str, ...] = ("voisins",)):
    """Candidats de V, du test et des contrôles, puis fichiers de dépôt, sous un seul verrou."""
    with lancer.reserver("candidats et dépôt " + "+".join(sources), 2.5):
        produire(["V", "test"], sources)
        mesurer("V", sources)
        deposer(sources)


def main(arguments: list[str]) -> int:
    etape, *reste = arguments or ["aide"]
    sources = ("voisins", "cooc")
    for argument in list(reste):
        if argument.startswith("--sources="):
            sources = tuple(argument.split("=", 1)[1].split(","))
            reste.remove(argument)
    if etape == "grille-voisins":
        grille_voisins(*reste[:1])
    elif etape == "grille-cooc":
        grille_cooc(*reste[:1])
    elif etape == "ordre":
        ordre(*reste[:1])
    elif etape == "produire":
        produire(reste or ["V"], sources)
    elif etape == "mesurer":
        mesurer(*reste[:1], sources=sources)
    elif etape == "deposer":
        deposer(sources)
    elif etape == "premier-depot":
        premier_depot(sources)
    elif etape == "froid":
        froid(*reste[:1])
    elif etape == "produire-long":
        produire_long(reste or ["V"])
    elif etape == "cooc-pleine":
        produire_cooc_pleine(reste or ["V"])
    elif etape == "ecrire-artistes-votes":
        ecrire_artistes_votes(tuple(reste) or ("V", "V2", "B", "test"))
    elif etape == "artistes-votes":
        essai_artistes_votes(*reste[:1])
    elif etape == "empreinte":
        empreinte(*reste[:1])
    elif etape == "controle-vue":
        controle_vue(tuple(reste) or ("V", "V2", "B", "test"))
    elif etape == "passage":
        essai_passage(*reste[:1])
    elif etape == "profondeur":
        profondeur(reste[0] if reste else "V", sources)
    elif etape == "votes-artistes":
        votes_artistes(tuple(reste) or ("V", "V2", "B", "test"))
    elif etape == "jumeaux":
        essai_jumeaux(*reste[:1])
    elif etape == "suites":
        essai_suites(*reste[:1])
    elif etape == "groupes":
        essai_groupes(*reste[:2])
    elif etape == "tableau":
        tableau(*reste[:2])
    elif etape == "melange":
        regler_melange(reste[0] if reste else "V", sources)
    elif etape == "deposer-melange":
        deposer_melange(*reste[:1])
    elif etape == "serie":
        serie(*reste[:1])
    elif etape == "serie2":
        serie2(*reste[:1])
    elif etape == "serie3":
        serie3()
    else:
        print(__doc__)
        print(
            "Étapes : grille-voisins, grille-cooc, ordre, produire, mesurer, deposer, "
            "premier-depot, froid, jumeaux, suites, serie. Option : --sources=voisins,cooc"
        )
        return 1
    return 0
