"""Un modèle = `entrainer(playlists_train) -> recommander`, avec
`recommander(playlists_visibles) -> {playlist_id: [50 song_id classés]}`."""

from banc.modeles import cooccurrence, populaires

MODELES = {
    "populaires": populaires.entrainer,
    "cooccurrence": cooccurrence.entrainer,
}
