"""Époque des morceaux absents de la vue (0 playlist) : valeur par défaut du modèle ?

Signalé par Adem : des morceaux récents (« White Claw Addict », « Party like its 2008 »,
« bow&curtsy ») affichés en 1978-1989. Mesure, pour la vue commune (V, B, V2) et pour
l'entraînement entier (test) : la distribution de `epoque_*` par nombre d'occurrences dans la
vue, l'écart avec la date de l'album (autres morceaux), et la part des graines et des cachés
concernés. Lecture seule.

    python -X utf8 scripts/epoque_sans_voisin.py
"""

import os

os.environ.setdefault("OPENBLAS_NUM_THREADS", "4")
os.environ.setdefault("OMP_NUM_THREADS", "4")

import numpy as np  # noqa: E402

from banc import cache, signaux  # noqa: E402


def resume(x):
    x = x[np.isfinite(x)]
    if not len(x):
        return "—"
    valeurs, nb = np.unique(np.round(x), return_counts=True)
    mode = valeurs[nb.argmax()]
    return (
        f"méd {np.median(x):7.1f} ± {x.std():4.1f}, mode {mode:.0f} "
        f"({100 * nb.max() / len(x):.0f} %)"
    )


def main():
    s = cache.charger()
    dates = np.array([signaux.date_du_titre(t) for t in s.playlists["title"].to_list()])
    album = s.morceaux["album"].to_numpy()
    artiste = s.morceaux["artiste"].to_numpy()
    titres = s.textes["song_title"].to_list()
    vue = cache.charger_generateurs()
    for nom, indptr, indices, d in (
        ("validation", vue.indptr, vue.indices, np.where(np.asarray(vue.titre_visible), dates, 0)),
        ("test", s.train_indptr, s.train_indices, dates),
    ):
        indptr, indices = np.asarray(indptr), np.asarray(indices)
        e = s.annee[f"epoque_{nom}"].to_numpy().astype(np.float64)
        e1, c = signaux.indice_brut(indptr, indices, d, s.n_morceaux)
        occ = np.bincount(indices, minlength=s.n_morceaux)
        alb = signaux._secours_par_groupe(album, e1, c.astype(np.int64))
        art = signaux._secours_par_groupe(artiste, e1, c.astype(np.int64))
        repli = np.where(np.isfinite(alb), alb, art)
        print(f"\n=== vue « {nom} » ({s.n_morceaux} morceaux) ===")
        for etiquette, masque in (
            ("0 occurrence", occ == 0),
            ("1 occurrence", occ == 1),
            ("2 à 4", (occ >= 2) & (occ <= 4)),
            ("5 et plus, c = 0", (occ >= 5) & (c == 0)),
            ("c ≥ 5 (appris)", c >= 5),
        ):
            n = int(masque.sum())
            ok = masque & np.isfinite(repli)
            ecart = np.median(np.abs(e[ok] - repli[ok])) if ok.any() else np.nan
            print(
                f"{etiquette:18s} {n:9d} morceaux | époque {resume(e[masque])} | "
                f"repli album/artiste dispo {100 * ok.sum() / max(n, 1):5.1f} %, "
                f"{resume(repli[masque])}, |époque − repli| méd {ecart:.1f} an"
            )
        for cible in ("White Claw Addict", "Party like its 2008", "bow&curtsy"):
            for k in [i for i, t in enumerate(titres) if t and t.lower() == cible.lower()][:3]:
                print(
                    f"  « {cible} » : occ {occ[k]}, époque {e[k]:.1f}, album {alb[k]:.1f}, "
                    f"artiste {art[k]:.1f}"
                )
        # Graines et cachés touchés (absents de la vue, hors leur propre playlist)
        jeux = ("V", "B") if nom == "validation" else ("test",)
        for jeu in jeux:
            if jeu == "test":
                gi = np.asarray(s.test_indices)
                graines = gi
                ailleurs = occ[graines]
                caches = None
            else:
                dec = cache.charger_decoupe(jeu)
                graines = np.concatenate([np.asarray(dec.visibles(i)) for i in range(len(dec))])
                ailleurs = occ[graines] - 1
                caches = np.concatenate([np.asarray(dec.masques(i)) for i in range(len(dec))])
            seul = ailleurs == 0
            print(
                f"  {jeu} : graines vues nulle part ailleurs {100 * seul.mean():.1f} % "
                f"(époque {resume(e[graines[seul]])} ; sans repli album/artiste "
                f"{100 * (~np.isfinite(repli[graines[seul]])).mean():.1f} % d'entre elles)"
            )
            if caches is not None:
                absent = occ[caches] == 0
                print(
                    f"  {jeu} : cachés absents de la vue {100 * absent.mean():.1f} % "
                    f"(époque {resume(e[caches[absent]])})"
                )


if __name__ == "__main__":
    main()
