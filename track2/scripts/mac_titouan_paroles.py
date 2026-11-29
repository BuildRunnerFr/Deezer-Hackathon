"""ORDRE 18 : source `paroles` (voir `banc.mac_titouan.paroles`), découpe V SEULEMENT.

    .venv/bin/python -X utf8 scripts/mac_titouan_paroles.py V [--seuil 5] [--inter 20] [--lot 128]

1. lit `lyrics_extract` des métadonnées (jointure song_id -> entier), garde les morceaux de
   compte >= seuil dans la vue commune de V ;
2. essai de débit sur 5 000 textes (GPU « mps », float16), durée estimée dans progres.log ;
3. encode par tranches, dans l'ordre de compte DÉCROISSANT (reprise possible : une tranche
   sauvée n'est jamais réencodée) ; dès que les morceaux de compte >= `--inter` sont encodés,
   mesure INTERMÉDIAIRE entre deux tranches (-> PREMIERS_CHIFFRES.txt), puis on continue ;
4. profil par playlist, 300 plus proches voisins (recherche exacte), écrit `paroles` pour V ;
5. mesures sur V impair : couverture, rappel à 300, cachés hors de l'union des 12 sources,
   par marché et par scénario -> PREMIERS_CHIFFRES.txt.

Les paroles ne quittent jamais la machine (HF_HUB_OFFLINE=1) et ne sont jamais écrites dans un
journal. Sorties : `$DEEZER_CACHE/mac_titouan/paroles/`.
"""

import gc
import glob
import json
import os
import resource
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import polars as pl

from banc import cache, candidats, journal
from banc.mac_titouan import cohorte as co
from banc.mac_titouan import paroles
from banc.titres import marche as ma

DOSSIER = cache.dossier_derive("mac_titouan") / "paroles"
MODELE = "sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2"
UNION = (
    "voisins",
    "jumeaux",
    "titre",
    "cooc",
    "suites",
    "artiste",
    "album",
    "vecteurs_propages",
    "artiste_vote",
    "voisins_oeuvre",
)
ECHANGES = ("mac_ethan-V-deuxtours", "mac_ethan-V-deuxtours_b2")
T0 = time.time()
PIC_SWAP = [0.0]


def swap() -> str:
    s = subprocess.run(["sysctl", "-n", "vm.swapusage"], capture_output=True, text=True).stdout
    try:
        used = float(s.split("used = ")[1].split("M")[0]) / 1024
        PIC_SWAP[0] = max(PIC_SWAP[0], used)
    except (IndexError, ValueError):
        pass
    return s.strip()


def pic_go() -> float:
    return resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / 1e9  # octets sur macOS


def log(msg: str) -> None:
    ligne = f"{time.strftime('%H:%M:%S')} [{time.time() - T0:7.0f} s, pic {pic_go():.1f} Go] {msg}"
    print(ligne, flush=True)
    DOSSIER.mkdir(parents=True, exist_ok=True)
    with open(DOSSIER / "progres.log", "a", encoding="utf-8") as f:
        f.write(ligne + "\n")


def lire_paroles(socle):
    """(entiers, textes) des morceaux qui ont un extrait de paroles non vide."""
    racine = Path(__file__).resolve().parents[2] / "data" / "tracks"
    fichiers = sorted(glob.glob(str(racine / "tracks_metadata-*.parquet")))
    t = (
        pl.scan_parquet(fichiers)
        .select("song_id", "lyrics_extract")
        .filter(pl.col("lyrics_extract").str.strip_chars().str.len_chars() > 0)
        .collect()
    )
    entiers = socle.entiers_de(t["song_id"].to_list())
    return entiers, t["lyrics_extract"].to_numpy()


def charger_modele():
    import torch
    from sentence_transformers import SentenceTransformer

    if os.environ.get("HF_HUB_OFFLINE") != "1":
        raise RuntimeError("HF_HUB_OFFLINE=1 obligatoire (aucun téléchargement).")
    device = "mps" if torch.backends.mps.is_available() else "cpu"
    modele = SentenceTransformer(MODELE, device=device)
    if device == "mps":
        modele = modele.half()  # float16 sur le GPU : +20 % de débit, cosinus ~1,000 au float32
    return modele, device


def encodeur_de(modele, lot: int):
    def encoder(textes):
        return modele.encode(
            textes,
            batch_size=lot,
            convert_to_numpy=True,
            normalize_embeddings=True,
            show_progress_bar=False,
        )

    return encoder


def marches_v(e, vue):
    """Marché de chaque playlist de V (visibles, sinon titre), comme la source cohorte."""
    codes, noms = co.codes_titres(vue.titres)
    parts, marche_vue = co.marches_de_la_vue(vue.indptr, vue.indices, codes, noms, vue.n_morceaux)
    m_t = co.par_titre(codes, marche_vue, len(noms), 5, "marche")
    par_titre = {noms[c]: int(m_t[c]) for c in np.flatnonzero(m_t >= 0)}
    cles_c = co.cles_cibles(
        e.visibles_indptr,
        e.visibles_indices,
        e.titres,
        parts,
        np.full(vue.n_morceaux, np.nan, dtype=np.float32),
        par_titre,
        {},
        co.Reglages(),
    )
    noms_m = np.array([*ma.MARCHES, "inconnu"], dtype=object)
    return noms_m[np.where(cles_c.marche >= 0, cles_c.marche, len(ma.MARCHES))]


def tableau(titre, d) -> str:
    lignes = [
        f"{titre}",
        "  groupe        playlists  cachés  couv.paroles  r@300  hors_union  points  union->union+paroles",
    ]
    for g, x in d.items():
        lignes.append(
            f"  {g:<13} {x['playlists']:>9} {x['caches']:>7} {x['couverture']:>12.3f} "
            f"{x['rappel']:>6.4f} {x['hors_union']:>11} {x['points']:>7.2f}  "
            f"{x['rappel_union']:.4f} -> {x['rappel_union_plus']:.4f}"
        )
    return "\n".join(lignes)


class Mesureur:
    """Ce qui ne dépend pas des vecteurs (union, marchés, couverture), calculé une fois."""

    def __init__(self, e, vue, comptes, a_paroles):
        self.e, self.vue, self.comptes, self.a_paroles = e, vue, comptes, a_paroles
        self.impair = np.arange(1, len(e), 2)
        self.lig = np.repeat(np.arange(len(e), dtype=np.int64), np.diff(e.masques_indptr))
        self.caches = paroles.cles(self.lig, e.masques_indices)
        self.imp_c = (self.lig % 2) == 1
        self.pret = False

    def preparer(self):
        if self.pret:
            return
        e, comptes = self.e, self.comptes
        cles_u, self.utilisees, self.manquantes = [], [], []
        chemins = {s: candidats.chemin(s, "V") for s in UNION}
        chemins |= {s: DOSSIER.parent.parent / "echanges" / f"{s}.parquet" for s in ECHANGES}
        for s, c in chemins.items():
            if not c.exists():
                self.manquantes.append(s)
                continue
            u = pl.read_parquet(c, columns=["playlist_idx", "track_idx", "rang"])
            u = u.filter(pl.col("rang") <= 300)
            u = u.filter(pl.Series(comptes[u["track_idx"].to_numpy()] >= 1))
            cles_u.append(paroles.cles(u["playlist_idx"], u["track_idx"]))
            self.utilisees.append(s)
        self.dans_u = np.isin(self.caches, np.unique(np.concatenate(cles_u)))
        del cles_u
        gc.collect()
        log("marchés des playlists de V (méthode de la source cohorte)")
        self.marche = marches_v(e, self.vue)
        self.pret = True

    def source(self, morceaux, vecteurs):
        e = self.e
        pos = paroles.position(morceaux, len(self.comptes))
        prof, a_profil = paroles.profils(e.visibles_indptr, e.visibles_indices, pos, vecteurs)
        autorise = self.comptes[morceaux] >= 1
        log(f"profils : {int(a_profil.sum())}/{len(e)} playlists ont un visible à paroles")
        pi, ti, sc = paroles.voisins(
            prof, a_profil, vecteurs, morceaux, autorise, e.visibles_indptr, e.visibles_indices,
            pos, k=300, lot=128, journal=log,
        )  # fmt: skip
        return pos, a_profil, pi, ti, sc

    def chiffres(self, etiquette, seuil, morceaux, pos, a_profil, pi, ti, extra=""):
        self.preparer()
        e, comptes, imp_c, lig = self.e, self.comptes, self.imp_c, self.lig
        dans_s = np.isin(self.caches, np.unique(paroles.cles(pi, ti)))
        encode = pos[e.masques_indices] >= 0
        couv_tout = self.a_paroles[e.masques_indices]
        couv_c3 = couv_tout & (comptes[e.masques_indices] >= 3)
        resultats = {}
        for nom, groupes in (("marché", self.marche), ("scénario", e.scenario)):
            d = paroles.ventiler(
                e.masques_indptr, e.masques_indices, dans_s, self.dans_u, groupes, self.impair
            )
            g_c = np.asarray(groupes, dtype=object).astype(str)[lig]
            for g, x in d.items():
                sel = imp_c & ((g_c == g) if g != "TOUT" else True)
                x["couverture"] = float(encode[sel].mean()) if sel.any() else 0.0
            resultats[nom] = d
        tout = resultats["marché"]["TOUT"]
        texte = (
            f"PAROLES (ORDRE 18) — {etiquette} — {time.strftime('%Y-%m-%d %H:%M')} — source "
            f"sur V, mesure sur V IMPAIR\n"
            f"modèle {MODELE} (local, GPU mps, float16), {len(morceaux)} morceaux encodés "
            f"(compte vue >= {seuil}, paroles non vides), vecteurs 384 dim normalisés float16\n"
            f"COUVERTURE (part des cachés de V impair) : paroles quelconques "
            f"{couv_tout[imp_c].mean():.4f} ; paroles et compte >= 3 {couv_c3[imp_c].mean():.4f} ; "
            f"encodés ici (compte >= {seuil}) {encode[imp_c].mean():.4f}\n"
            f"playlists de V avec un profil (visible à paroles encodé) : "
            f"{int(a_profil.sum())}/{len(e)}\n"
            f"RAPPEL@300 paroles seule, V impair : {tout['rappel']:.4f}\n"
            f"HORS UNION : {tout['hors_union']} cachés sur {tout['caches']}, soit "
            f"{tout['points']:.2f} points ; union r@300 {tout['rappel_union']:.4f} -> union + "
            f"paroles {tout['rappel_union_plus']:.4f} "
            f"(+{tout['rappel_union_plus'] - tout['rappel_union']:.4f})\n"
            f"SEUIL ORDRE 18 (+3 points hors union) : "
            f"{'ATTEINT' if tout['points'] >= 3.0 else 'NON ATTEINT'}\n\n"
            + tableau(
                "PAR MARCHÉ (visibles, sinon titre ; « inconnu » = ni l'un ni l'autre)",
                resultats["marché"],
            )
            + "\n\n"
            + tableau("PAR SCÉNARIO", resultats["scénario"])
            + "\n\n"
            f"union = {len(self.utilisees)} sources : {', '.join(self.utilisees)} (300 premiers "
            f"rangs, compte vue >= 1) ; manquantes : {self.manquantes or 'aucune'} ; la liste "
            f"« des 14 » est introuvable : le hors union est un MAXIMUM\n"
            f"{extra}pic mémoire du processus {pic_go():.1f} Go ; pic swap observé "
            f"{PIC_SWAP[0]:.2f} Go ; swap : {swap()}\n"
        )
        return texte, resultats, tout


def etape_v(seuil: int, seuil_inter: int, lot: int):
    log(f"début ORDRE 18 paroles V, compte >= {seuil}, intermédiaire à >= {seuil_inter} ({swap()})")
    socle = cache.charger()
    e = candidats.entree("V")
    vue = candidats.vue("V")
    comptes = vue.comptes()
    entiers, textes = lire_paroles(socle)
    connus = (entiers >= 0) & (entiers < len(comptes))
    a_paroles = np.zeros(len(comptes), dtype=bool)
    a_paroles[entiers[connus]] = True
    log(f"métadonnées : {len(entiers)} morceaux avec paroles, {int(connus.sum())} connus du socle")
    morceaux, txt = paroles.selection(entiers, textes, comptes, seuil)
    del textes, entiers
    gc.collect()
    # Ordre de compte décroissant (à égalité, entier croissant) : les tranches du début couvrent
    # les morceaux les plus fréquents, d'où une mesure intermédiaire sans réencoder.
    ordre = np.lexsort((morceaux, -comptes[morceaux]))
    morceaux = morceaux[ordre]
    txt = [txt[i] for i in ordre]
    n_inter = int((comptes[morceaux] >= seuil_inter).sum())
    log(
        f"sélection compte >= {seuil} : {len(morceaux)} morceaux (dont {n_inter} de compte >= "
        f"{seuil_inter}), rangés par compte décroissant"
    )
    dossier_v = DOSSIER / f"c{seuil}_desc"
    dossier_v.mkdir(parents=True, exist_ok=True)
    chemin_m = dossier_v / "morceaux.npy"
    if chemin_m.exists() and not np.array_equal(np.load(chemin_m), morceaux):
        raise RuntimeError(f"{chemin_m} ne correspond pas à la sélection : tranches à effacer")
    np.save(chemin_m, morceaux)

    modele, device = charger_modele()
    encoder = encodeur_de(modele, lot)
    rng = np.random.default_rng(0)
    essai = [txt[i] for i in rng.choice(len(txt), min(5000, len(txt)), replace=False)]
    encoder(essai[:256])  # chauffe (compilation des noyaux MPS)
    t = time.time()
    encoder(essai)
    debit = len(essai) / (time.time() - t)
    log(
        f"ESSAI DE DÉBIT ({device}, float16, lots de {lot}) : {debit:.0f} textes/s ; durée "
        f"estimée : {n_inter / debit / 60:.1f} min jusqu'à l'intermédiaire, "
        f"{len(txt) / debit / 60:.1f} min pour tout ({swap()})"
    )
    mesureur = Mesureur(e, vue, comptes, a_paroles)
    t_enc = time.time()
    intermediaire = {}

    def apres(fin, tranches):
        if intermediaire or fin < n_inter or n_inter == len(morceaux):
            return
        log(f"MESURE INTERMÉDIAIRE (compte >= {seuil_inter}), entre deux tranches ({swap()})")
        v = np.concatenate(tranches)[:n_inter]
        m = morceaux[:n_inter]
        t_r = time.time()
        pos, a_profil, pi, ti, _ = mesureur.source(m, v)
        texte, res, _tout = mesureur.chiffres(
            f"INTERMÉDIAIRE compte >= {seuil_inter}", seuil_inter, m, pos, a_profil, pi, ti,
            extra=f"temps : encodage {(t_r - t_enc) / 60:.1f} min, recherche "
            f"{time.time() - t_r:.0f} s ; débit {debit:.0f} textes/s ; encodage poursuivi "
            f"jusqu'à compte >= {seuil} ({len(morceaux)} morceaux)\n",
        )  # fmt: skip
        intermediaire["texte"] = texte
        (DOSSIER / "PREMIERS_CHIFFRES.txt").write_text(texte, encoding="utf-8")
        (DOSSIER / f"chiffres_c{seuil_inter}.json").write_text(
            json.dumps(res, indent=1, ensure_ascii=False), encoding="utf-8"
        )
        log("PREMIERS_CHIFFRES (INTERMÉDIAIRES) écrits :\n" + texte)
        del v, pos, pi, ti
        gc.collect()

    def suivi(m):
        log(f"{m} ({swap()})")

    vecteurs = paroles.encoder_par_tranches(
        txt, encoder, dossier_v / "tranches", 50_000, suivi, apres
    )
    duree_enc = time.time() - t_enc
    np.save(dossier_v / "vecteurs.npy", vecteurs)
    log(f"ENCODAGE fini : {vecteurs.shape} float16 en {duree_enc / 60:.1f} min ({swap()})")
    del txt, modele, encoder
    gc.collect()

    t_r = time.time()
    pos, a_profil, pi, ti, sc = mesureur.source(morceaux, vecteurs)
    duree_r = time.time() - t_r
    parametres = {
        "modele": MODELE,
        "seuil_compte": seuil,
        "encodes": int(len(morceaux)),
        "k": 300,
        "vue": "commune",
    }
    chemin = candidats.ecrire("paroles", "V", pi, ti, sc, parametres=parametres, compte_vue=comptes)
    t = candidats.lire("paroles", "V")
    log(
        f"PRET V {chemin} ({len(t)} lignes, {t['playlist_idx'].n_unique()}/{len(e)} playlists, "
        f"hors vue = {candidats.hors_vue(t, comptes)}) ; recherche {duree_r:.0f} s"
    )
    texte, resultats, tout = mesureur.chiffres(
        f"FINAL compte >= {seuil}", seuil, morceaux, pos, a_profil,
        t["playlist_idx"].to_numpy(), t["track_idx"].to_numpy(),
        extra=f"temps : encodage {duree_enc / 60:.1f} min (reprises comprises : tranches déjà "
        f"sauvées relues), recherche {duree_r:.0f} s, total {(time.time() - T0) / 60:.1f} min ; "
        f"débit {debit:.0f} textes/s\nfichier : {chemin}\n",
    )  # fmt: skip
    if intermediaire:
        texte += "\n--- chiffres intermédiaires, pour mémoire ---\n" + intermediaire["texte"]
    else:
        ancien = DOSSIER / "PREMIERS_CHIFFRES.txt"
        if ancien.exists() and "INTERMÉDIAIRE" in (a := ancien.read_text(encoding="utf-8")):
            texte += (
                "\n--- chiffres intermédiaires, pour mémoire ---\n"
                + a.split("\n--- chiffres intermédiaires")[0]
            )
    (DOSSIER / "PREMIERS_CHIFFRES.txt").write_text(texte, encoding="utf-8")
    (DOSSIER / "chiffres.json").write_text(
        json.dumps(resultats, indent=1, ensure_ascii=False), encoding="utf-8"
    )
    log("PREMIERS_CHIFFRES (FINAUX) écrits :\n" + texte)
    journal.journaliser(
        session="mac_titouan",
        modele="paroles",
        parametres=parametres | {"moitie": "impair"},
        decoupe="V",
        score={"score": tout["rappel"], "ndcg": 0.0, "recall": tout["rappel"]},
        duree_s=float(time.time() - T0),
        memoire_max_mo=float(pic_go() * 1000),
        note=f"paroles r@300 V impair ; hors union {tout['hors_union']} cachés "
        f"({tout['points']:.2f} points)",
    )


def main(arguments):
    seuil = int(arguments[arguments.index("--seuil") + 1]) if "--seuil" in arguments else 5
    inter = int(arguments[arguments.index("--inter") + 1]) if "--inter" in arguments else 20
    lot = int(arguments[arguments.index("--lot") + 1]) if "--lot" in arguments else 128
    if arguments[0] != "V":
        raise SystemExit("ORDRE 18 : seule la découpe V est produite avant les chiffres.")
    etape_v(seuil, inter, lot)


if __name__ == "__main__":
    main(sys.argv[1:])
