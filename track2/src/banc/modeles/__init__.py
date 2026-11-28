"""Un modèle = `entrainer(playlists_train) -> recommander`, avec
`recommander(playlists_visibles) -> {playlist_id: [50 song_id classés]}`.

Sur les vraies données, on n'utilise pas cette interface en chaînes : les sources de candidats
travaillent en entiers (`cooccurrence.Cooccurrence`, `voisins_playlists.Voisinage`) et écrivent
au format commun de `banc.candidats`.
"""

from banc.modeles import cooccurrence, populaires, voisins_playlists

MODELES = {
    "populaires": populaires.entrainer,
    "cooccurrence": cooccurrence.entrainer,
    "voisins": voisins_playlists.entrainer,
}
