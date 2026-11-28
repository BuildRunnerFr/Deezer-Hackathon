"""Deux signaux jamais utilisés : le son (vecteur audio) et l'époque (« récence »). Depuis track2/ :

    python -X utf8 scripts/signaux_audio_recence.py [nombre de playlists, 1000 par défaut]

Sur des playlists de V, dans l'union des candidats des sept sources de l'arbitre, on demande :
un seul nombre suffit-il à séparer les morceaux cachés des autres candidats ?
- son : cosinus entre le candidat et le centre audio des morceaux visibles, ou le visible le
  plus proche ; même mesure avec le vecteur collaboratif, pour comparer ;
- époque : `recence` = place du `popularity_rank` d'un morceau parmi les morceaux aussi présents
  que lui dans les playlists (0 = vieux succès, 1 = sortie récente très écoutée) ; écart entre
  la récence du candidat et la récence médiane des visibles.
AUC : 0,5 = le nombre ne sépare rien, 1 = il sépare tout. « Dans la playlist » = AUC calculée
playlist par playlist puis moyennée (c'est ce qui compte pour classer 50 morceaux).
Lecture seule, aucun modèle entraîné, moins de 2 Go.
"""

import sys
import time

import numpy as np
import polars as pl
from scipy.stats import rankdata, spearmanr

from banc import cache
from banc.depot_final import auc

N = int(sys.argv[1]) if len(sys.argv) > 1 else 1000
SOURCES = ["voisins", "jumeaux", "titre", "cooc", "suites", "artiste", "album"]
debut = time.perf_counter()


def dire(message):
    print(f"[{time.perf_counter() - debut:5.0f} s] {message}", flush=True)


s = cache.charger()
v = cache.charger_decoupe("V")
g = cache.charger_generateurs()
rng = np.random.default_rng(17)
nb_visibles = np.diff(v.visibles_indptr)
lot = np.sort(rng.choice(np.flatnonzero(nb_visibles > 0), N, replace=False))

# --- Union des candidats des sept sources pour ces playlists
tables = []
for source in SOURCES:
    chemin = cache.RACINE / "candidats" / "V" / f"{source}.parquet"
    tables.append(
        pl.read_parquet(chemin, columns=["playlist_idx", "track_idx"]).filter(
            pl.col("playlist_idx").is_in(lot.tolist())
        )
    )
union = pl.concat(tables).unique().sort(["playlist_idx", "track_idx"])
del tables
p_union = union["playlist_idx"].to_numpy().astype(np.int64)
t_union = union["track_idx"].to_numpy().astype(np.int64)
bornes = np.searchsorted(p_union, np.r_[lot, lot[-1] + 1])
cache_ = np.zeros(len(t_union), dtype=bool)
for k, i in enumerate(lot):
    cache_[bornes[k] : bornes[k + 1]] = np.isin(t_union[bornes[k] : bornes[k + 1]], v.masques(i))
dire(
    f"{N} playlists, {len(t_union)} couples (playlist, candidat), {int(cache_.sum())} cachés "
    f"({100 * cache_.mean():.2f} %), {len(t_union) / N:.0f} candidats par playlist"
)

# --- Vecteurs des morceaux utiles (candidats + visibles), lus dans l'ordre du fichier
visibles_tous = np.concatenate([v.visibles(i) for i in lot])
utiles = np.unique(np.r_[t_union, visibles_tous])
place = np.full(s.n_morceaux, -1, dtype=np.int64)
place[utiles] = np.arange(len(utiles))


def unitaires(matrice: np.ndarray) -> np.ndarray:
    m = matrice.astype(np.float32)
    normes = np.linalg.norm(m, axis=1, keepdims=True)
    return np.where(normes > 0, m / np.where(normes > 0, normes, 1), 0.0).astype(np.float32)


collab = np.asarray(s.embeddings[utiles])  # int8, ligne nulle = pas de vecteur
a_collab = np.asarray(s.echelles[utiles]) != 0
ligne_audio = np.asarray(s.audio_ligne)[utiles]
a_audio = ligne_audio >= 0
audio = np.zeros((len(utiles), s.audio.shape[1]), dtype=np.int8)
ordre = np.argsort(ligne_audio[a_audio])
cibles = np.flatnonzero(a_audio)[ordre]
for depart in range(0, len(cibles), 20_000):  # lecture triée : le disque avance sans revenir
    bloc = cibles[depart : depart + 20_000]
    audio[bloc] = s.audio[ligne_audio[bloc]]
dire(
    f"{len(utiles)} morceaux utiles ; avec vecteur audio {100 * a_audio.mean():.1f} %, "
    f"collaboratif {100 * a_collab.mean():.1f} %"
)

# --- Récence : place du popularity_rank parmi les morceaux de même fréquence (vue des générateurs)
frequence = g.nb_playlists_par_morceau()
pop = s.morceaux["popularity_rank"].to_numpy()
recence = np.full(s.n_morceaux, np.nan, dtype=np.float32)
connus = (pop > 0) & (frequence > 0)
tranche = np.floor(np.log2(frequence[connus])).astype(np.int64)
indices_connus = np.flatnonzero(connus)
for b in np.unique(tranche):
    dans = indices_connus[tranche == b]
    recence[dans] = (rankdata(pop[dans]) - 0.5) / len(dans)
corr = spearmanr(np.log(frequence[connus]), pop[connus]).statistic
dire(
    f"récence définie pour {100 * connus.mean():.1f} % des morceaux ; corrélation de rangs "
    f"popularity_rank / fréquence = {corr:.3f} ; récence / fréquence = "
    f"{spearmanr(np.log(frequence[connus]), recence[connus]).statistic:.3f}"
)

# --- Les nombres candidats, playlist par playlist
noms = [
    "audio_centre",
    "audio_plus_proche",
    "collab_centre",
    "collab_plus_proche",
    "recence_ecart",
    "frequence",
]
valeurs = {n: np.full(len(t_union), np.nan, dtype=np.float32) for n in noms}
homogeneite = np.full(N, np.nan)
med_vis, med_cache, medf_vis, medf_cache = (np.full(N, np.nan) for _ in range(4))
for k, i in enumerate(lot):
    cand = t_union[bornes[k] : bornes[k + 1]]
    vis = v.visibles(i)
    pc, pv = place[cand], place[vis]
    for nom, matrice, present in (("audio", audio, a_audio), ("collab", collab, a_collab)):
        vv = unitaires(matrice[pv[present[pv]]])
        if len(vv) == 0:
            continue
        ok = present[pc]
        cc = unitaires(matrice[pc[ok]])
        centre = vv.mean(axis=0)
        norme = np.linalg.norm(centre)
        if nom == "audio":
            homogeneite[k] = norme  # 1 = visibles identiques à l'oreille, plus bas = variés
        proches = cc @ vv.T
        tmp = np.full(len(cand), np.nan, dtype=np.float32)
        tmp[ok] = cc @ (centre / max(norme, 1e-9))
        valeurs[f"{nom}_centre"][bornes[k] : bornes[k + 1]] = tmp
        tmp = np.full(len(cand), np.nan, dtype=np.float32)
        tmp[ok] = proches.max(axis=1)
        valeurs[f"{nom}_plus_proche"][bornes[k] : bornes[k + 1]] = tmp
    r_vis = recence[vis]
    if np.isfinite(r_vis).any():
        med_vis[k] = np.nanmedian(r_vis)
        valeurs["recence_ecart"][bornes[k] : bornes[k + 1]] = -np.abs(recence[cand] - med_vis[k])
    r_cache = recence[v.masques(i)]
    if np.isfinite(r_cache).any():
        med_cache[k] = np.nanmedian(r_cache)
    medf_vis[k] = np.median(np.log1p(frequence[vis]))
    medf_cache[k] = np.median(np.log1p(frequence[v.masques(i)]))
    valeurs["frequence"][bornes[k] : bornes[k + 1]] = np.log1p(frequence[cand])
dire("nombres calculés")


def auc_dans_les_playlists(nombre, choix_playlists):
    """Moyenne des AUC calculées playlist par playlist (au moins un caché et un non-caché)."""
    resultats = []
    for k in np.flatnonzero(choix_playlists):
        x = nombre[bornes[k] : bornes[k + 1]]
        y = cache_[bornes[k] : bornes[k + 1]]
        ok = np.isfinite(x)
        if y[ok].any() and (~y[ok]).any():
            resultats.append(auc(x[ok], y[ok]))
    return float(np.mean(resultats)) if resultats else float("nan"), len(resultats)


scenarios = v.scenario[lot]
k_de_la_ligne = np.repeat(np.arange(N), np.diff(bornes))
LIBELLES = {
    "audio_centre": "son : cosinus au centre des visibles",
    "audio_plus_proche": "son : cosinus au visible le plus proche",
    "collab_centre": "collaboratif : cosinus au centre",
    "collab_plus_proche": "collaboratif : visible le plus proche",
    "recence_ecart": "époque : -|récence - médiane des visibles|",
    "frequence": "repère : log de la fréquence du candidat",
}
print("\n=== AUC de chaque nombre seul pour séparer cachés et autres candidats de l'union")
print(f"{'scénario':<17}{'playlists':>10}  " + "  ".join(f"{n[:22]:>22}" for n in noms))
print(f"{'':<27}  " + "  ".join(f"{'globale / par playlist':>22}" for _ in noms))
for nom_sc in [*dict.fromkeys(scenarios.tolist()), "TOUS"]:
    choix_pl = np.ones(N, dtype=bool) if nom_sc == "TOUS" else scenarios == nom_sc
    choix = choix_pl[k_de_la_ligne]
    cases = []
    for n in noms:
        x = valeurs[n][choix]
        ok = np.isfinite(x)
        globale = auc(x[ok], cache_[choix][ok]) if ok.any() else float("nan")
        locale, _ = auc_dans_les_playlists(valeurs[n], choix_pl)
        cases.append(f"{globale:>10.3f} / {locale:<9.3f}")
    print(f"{nom_sc:<17}{int(choix_pl.sum()):>10}  " + "  ".join(f"{c:>22}" for c in cases))
for n in noms:
    print(f"  {n:<20} = {LIBELLES[n]}")

print("\n=== Couverture : part des couples où le nombre existe (cachés / autres candidats)")
for n in noms:
    ok = np.isfinite(valeurs[n])
    print(f"  {n:<20} {100 * ok[cache_].mean():5.1f} % / {100 * ok[~cache_].mean():5.1f} %")

print(
    "\n=== Le son aide-t-il plus quand les visibles se ressemblent ? (AUC par playlist, tiers d'homogénéité)"
)
definis = np.isfinite(homogeneite)
seuils = np.nanpercentile(homogeneite, [33.3, 66.7])
print(
    f"homogénéité audio des visibles (norme du centre des vecteurs unitaires) : déciles 10/50/90 = "
    f"{np.nanpercentile(homogeneite, [10, 50, 90]).round(3).tolist()}"
)
for libelle, choix_pl in (
    ("tiers le plus varié", definis & (homogeneite <= seuils[0])),
    ("tiers du milieu", definis & (homogeneite > seuils[0]) & (homogeneite <= seuils[1])),
    ("tiers le plus homogène", definis & (homogeneite > seuils[1])),
):
    a1, n1 = auc_dans_les_playlists(valeurs["audio_centre"], choix_pl)
    a2, _ = auc_dans_les_playlists(valeurs["collab_centre"], choix_pl)
    print(f"  {libelle:<24} {n1:>4} playlists  son {a1:.3f}  collaboratif {a2:.3f}")

print("\n=== Le son ajoute-t-il quelque chose au collaboratif ? (couples où les deux existent)")
deux = np.isfinite(valeurs["audio_centre"]) & np.isfinite(valeurs["collab_centre"])
xa, xc, y = valeurs["audio_centre"][deux], valeurs["collab_centre"][deux], cache_[deux]
print(f"corrélation de rangs son / collaboratif : {spearmanr(xa, xc).statistic:.3f}")
for poids in (0.0, 0.1, 0.2, 0.3, 0.5, 1.0):
    melange = (1 - poids) * rankdata(xc) + poids * rankdata(xa)
    print(f"  mélange des rangs, poids du son {poids:.1f} : AUC globale {auc(melange, y):.4f}")
sans_collab = np.isfinite(valeurs["audio_centre"]) & ~np.isfinite(valeurs["collab_centre"])
if sans_collab.any() and cache_[sans_collab].any():
    print(
        f"couples SANS vecteur collaboratif mais avec audio : {int(sans_collab.sum())} "
        f"({100 * sans_collab.mean():.1f} %), dont {int(cache_[sans_collab].sum())} cachés ; "
        f"AUC du son seul sur eux : {auc(valeurs['audio_centre'][sans_collab], cache_[sans_collab]):.3f}"
    )

print("\n=== Époque : la récence médiane des visibles annonce-t-elle celle des cachés ?")
ok = np.isfinite(med_vis) & np.isfinite(med_cache)
print(
    f"récence : corrélation de Pearson {np.corrcoef(med_vis[ok], med_cache[ok])[0, 1]:.3f}, de rangs "
    f"{spearmanr(med_vis[ok], med_cache[ok]).statistic:.3f} ({int(ok.sum())} playlists)"
)
print(
    f"fréquence (repère) : Pearson {np.corrcoef(medf_vis, medf_cache)[0, 1]:.3f}, de rangs "
    f"{spearmanr(medf_vis, medf_cache).statistic:.3f}"
)
for nom_sc in dict.fromkeys(scenarios.tolist()):
    c = ok & (scenarios == nom_sc)
    print(
        f"  {nom_sc:<17} récence : rangs {spearmanr(med_vis[c], med_cache[c]).statistic:.3f} ; "
        f"fréquence : rangs {spearmanr(medf_vis[scenarios == nom_sc], medf_cache[scenarios == nom_sc]).statistic:.3f}"
    )
dire("fin")
