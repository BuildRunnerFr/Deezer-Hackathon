# R · Contrôle des données (sortie brute)

Écrit le 28/11/2026 à 14:35 par la session « Socle et radiographie ». Sorties brutes de `track2/scripts/controle.py` (train, métadonnées, audio) et de `track2/scripts/radio_test.py` (test), relancées sur les fichiers complets ; les requêtes sont dans ces deux scripts, sous le même titre. Fichiers complets : `data/_radio/`.

## Fichiers présents
```
== FICHIERS ==
playlists/train: 8 fichiers, 2.25 Go
         0.0 Mo  playlists_train-controls-v1.parquet
       381.9 Mo  playlists_train-part-0001.parquet
       257.0 Mo  playlists_train-part-0002.parquet
       384.6 Mo  playlists_train-part-0003.parquet
       256.9 Mo  playlists_train-part-0004.parquet
       384.2 Mo  playlists_train-part-0005.parquet
       257.3 Mo  playlists_train-part-0006.parquet
       384.6 Mo  playlists_train-part-0007.parquet
playlists/test-input: 2 fichiers, 0.00 Go
         1.4 Mo  playlists_test_input-000000000000.parquet
         0.0 Mo  playlists_test_input-controls-v1.parquet
tracks: 6 fichiers, 1.90 Go
       329.8 Mo  tracks_metadata-part-0001.parquet
       310.3 Mo  tracks_metadata-part-0002.parquet
       330.7 Mo  tracks_metadata-part-0003.parquet
       329.7 Mo  tracks_metadata-part-0004.parquet
       310.8 Mo  tracks_metadata-part-0005.parquet
       330.0 Mo  tracks_metadata-part-0006.parquet
embeddings-audio: 18 fichiers, 5.77 Go
       330.6 Mo  tracks_audio_embeddings-part-0001.parquet
       325.6 Mo  tracks_audio_embeddings-part-0002.parquet
       329.6 Mo  tracks_audio_embeddings-part-0003.parquet
       325.5 Mo  tracks_audio_embeddings-part-0004.parquet
       326.2 Mo  tracks_audio_embeddings-part-0005.parquet
       331.4 Mo  tracks_audio_embeddings-part-0006.parquet
       329.9 Mo  tracks_audio_embeddings-part-0007.parquet
       324.6 Mo  tracks_audio_embeddings-part-0008.parquet
       329.9 Mo  tracks_audio_embeddings-part-0009.parquet
       324.7 Mo  tracks_audio_embeddings-part-0010.parquet
       330.4 Mo  tracks_audio_embeddings-part-0011.parquet
       330.0 Mo  tracks_audio_embeddings-part-0012.parquet
       325.3 Mo  tracks_audio_embeddings-part-0013.parquet
       329.8 Mo  tracks_audio_embeddings-part-0014.parquet
       324.6 Mo  tracks_audio_embeddings-part-0015.parquet
       331.0 Mo  tracks_audio_embeddings-part-0016.parquet
       324.2 Mo  tracks_audio_embeddings-part-0017.parquet
       330.5 Mo  tracks_audio_embeddings-part-0018.parquet
```

## Train, métadonnées, audio
**TRAIN : schéma physique (colonnes de la première partition) et types par partition**
```
┌─────────────────────┬────────────┬────────────────┬──────────────┬────────────┐
│        name         │    type    │ converted_type │ logical_type │ partitions │
│       varchar       │  varchar   │    varchar     │   varchar    │   int64    │
├─────────────────────┼────────────┼────────────────┼──────────────┼────────────┤
│ playlist_id         │ BYTE_ARRAY │ UTF8           │ StringType() │          7 │
│ title               │ BYTE_ARRAY │ UTF8           │ StringType() │          7 │
│ nb_distinct_albums  │ INT64      │ NULL           │ NULL         │          7 │
│ nb_distinct_artists │ INT64      │ NULL           │ NULL         │          7 │
│ nb_tracks           │ INT64      │ NULL           │ NULL         │          7 │
│ nb_favorites        │ INT64      │ NULL           │ NULL         │          7 │
│ tracks              │ NULL       │ LIST           │ ListType()   │          7 │
│ element             │ BYTE_ARRAY │ UTF8           │ StringType() │          7 │
└─────────────────────┴────────────┴────────────────┴──────────────┴────────────┘
(0.0 s)
```
**TRAIN : lignes et groupes de lignes par partition**
```
┌───────────────────────────────────┬─────────┬────────┐
│              fichier              │ groupes │ lignes │
│              varchar              │  int64  │ int128 │
├───────────────────────────────────┼─────────┼────────┤
│ playlists_train-part-0001.parquet │       1 │ 166063 │
│ playlists_train-part-0002.parquet │       1 │ 112619 │
│ playlists_train-part-0003.parquet │       1 │ 166403 │
│ playlists_train-part-0004.parquet │       1 │ 111398 │
│ playlists_train-part-0005.parquet │       1 │ 166169 │
│ playlists_train-part-0006.parquet │       1 │ 110827 │
│ playlists_train-part-0007.parquet │       1 │ 166521 │
└───────────────────────────────────┴─────────┴────────┘
(0.0 s)
```
**TRAIN : lignes, identifiants vides, doublons d'identifiant (l'ancien export en avait)**
```
┌─────────┬──────────────┬─────────┬───────────────┬─────────────┬─────────────┐
│ lignes  │ id_renseigne │ id_vide │ ids_distincts │ long_id_min │ long_id_max │
│  int64  │    int64     │  int64  │     int64     │    int64    │    int64    │
├─────────┼──────────────┼─────────┼───────────────┼─────────────┼─────────────┤
│ 1000000 │      1000000 │       0 │       1000000 │          36 │          36 │
└─────────┴──────────────┴─────────┴───────────────┴─────────────┴─────────────┘
(0.1 s)
```
**TRAIN : identifiants en double, détail (mêmes listes ou non ?)**
```
┌───────────────┬───────────────────┬────────────┬───────────────────┬────────────────────────────┐
│ ids_en_double │ lignes_concernees │ copies_max │ copies_identiques │ a_cheval_sur_deux_fichiers │
│     int64     │      int128       │   int64    │       int64       │           int64            │
├───────────────┼───────────────────┼────────────┼───────────────────┼────────────────────────────┤
│             0 │              NULL │       NULL │                 0 │                          0 │
└───────────────┴───────────────────┴────────────┴───────────────────┴────────────────────────────┘
(24.5 s)
```
**TRAIN : listes vides ou nulles, morceau nul, nb_tracks contre longueur réelle, répétitions**
```
┌─────────────┬────────────┬─────────────┬───────────────────┬──────────────────────┬─────────────────┬───────┬───────┬─────────────┐
│ liste_nulle │ liste_vide │ morceau_nul │ nb_tracks_differe │ nb_tracks_plus_grand │ avec_repetition │ mini  │ maxi  │ occurrences │
│    int64    │   int64    │    int64    │       int64       │        int64         │      int64      │ int64 │ int64 │   int128    │
├─────────────┼────────────┼─────────────┼───────────────────┼──────────────────────┼─────────────────┼───────┼───────┼─────────────┤
│           0 │          1 │           0 │              1953 │                  162 │               0 │     0 │   359 │    66935312 │
└─────────────┴────────────┴─────────────┴───────────────────┴──────────────────────┴─────────────────┴───────┴───────┴─────────────┘
(30.7 s)
```
**TRAIN : titres (nuls, vides, majuscules, espaces, non ASCII, encodage cassé, forme Unicode)**
```
┌─────────┬───────────┬────────────┬────────────────┬─────────────────┬───────────┬────────────────┬─────────┬──────────────────┬──────────┐
│ lignes  │ titre_nul │ titre_vide │ avec_majuscule │ espaces_au_bord │ non_ascii │ encodage_casse │ non_nfc │ titres_distincts │ long_max │
│  int64  │   int64   │   int64    │     int64      │      int64      │   int64   │     int64      │  int64  │      int64       │  int64   │
├─────────┼───────────┼────────────┼────────────────┼─────────────────┼───────────┼────────────────┼─────────┼──────────────────┼──────────┤
│ 1000000 │         0 │          0 │              0 │               0 │    122356 │              0 │       3 │           100242 │       52 │
└─────────┴───────────┴────────────┴────────────────┴─────────────────┴───────────┴────────────────┴─────────┴──────────────────┴──────────┘
(0.6 s)
```
**TRAIN : colonnes numériques (bornes)**
```
┌────────────────┬────────────────┬──────────────────────────┬──────────────────────────┬─────────────────────────┬─────────────────────────┬───────────────────┬───────────────────┬─────────
│ min(nb_tracks) │ max(nb_tracks) │ min(nb_distinct_artists) │ max(nb_distinct_artists) │ min(nb_distinct_albums) │ max(nb_distinct_albums) │ min(nb_favorites) │ max(nb_favorites) │ zero_fav
│     int64      │     int64      │          int64           │          int64           │          int64          │          int64          │       int64       │       int64       │    int64
├────────────────┼────────────────┼──────────────────────────┼──────────────────────────┼─────────────────────────┼─────────────────────────┼───────────────────┼───────────────────┼─────────
│              5 │            250 │                        3 │                      245 │                       2 │                     250 │                 1 │            920722 │         
└────────────────┴────────────────┴──────────────────────────┴──────────────────────────┴─────────────────────────┴─────────────────────────┴───────────────────┴───────────────────┴─────────
(0.1 s)
```
**TRAIN : trois lignes**
```
┌──────────────────────────────────────┬──────────────┬────────────────────┬─────────────────────┬───────────┬──────────────┬─────────────────┬──────────────────────────────────────┬────────
│             playlist_id              │    title     │ nb_distinct_albums │ nb_distinct_artists │ nb_tracks │ nb_favorites │ file_row_number │               filename               │        
│               varchar                │   varchar    │       int64        │        int64        │   int64   │    int64     │      int64      │               varchar                │        
├──────────────────────────────────────┼──────────────┼────────────────────┼─────────────────────┼───────────┼──────────────┼─────────────────┼──────────────────────────────────────┼────────
│ f49d5668-3112-4276-9b82-725b21f6bb68 │ hip hop bass │                 84 │                  60 │        96 │            2 │          112897 │ ../data/playlists/train/playlists_tr │ [cc0013
│                                      │              │                    │                     │           │              │                 │ ain-part-0001.parquet                │ fb, 056
│                                      │              │                    │                     │           │              │                 │                                      │ 35664] 
├──────────────────────────────────────┼──────────────┼────────────────────┼─────────────────────┼───────────┼──────────────┼─────────────────┼──────────────────────────────────────┼────────
│ 805fbfe5-0675-4bc8-8c44-d45af823899e │ ragga        │                 85 │                  68 │        98 │            1 │          112898 │ ../data/playlists/train/playlists_tr │ [fc099c
│                                      │              │                    │                     │           │              │                 │ ain-part-0001.parquet                │ 9a, 1be
│                                      │              │                    │                     │           │              │                 │                                      │ e0226] 
├──────────────────────────────────────┼──────────────┼────────────────────┼─────────────────────┼───────────┼──────────────┼─────────────────┼──────────────────────────────────────┼────────
│ 02bd436b-59b5-45b2-b85c-56a4b94b2114 │ rock brasil  │                 14 │                   9 │        16 │            2 │          112899 │ ../data/playlists/train/playlists_tr │ [ce3325
│                                      │              │                    │                     │           │              │                 │ ain-part-0001.parquet                │ 60, 1df
│                                      │              │                    │                     │           │              │                 │                                      │ 07ad5] 
└──────────────────────────────────────┴──────────────┴────────────────────┴─────────────────────┴───────────┴──────────────┴─────────────────┴──────────────────────────────────────┴────────
(6.5 s)
```
**TEST : identifiants du test présents dans le train (0 attendu)**
```
┌───────────────────────────┐
│ ids_du_test_dans_le_train │
│           int64           │
├───────────────────────────┤
│                         0 │
└───────────────────────────┘
(1.9 s)
```
**META : schéma physique (colonnes de la première partition) et types par partition**
```
┌───────────────────────────────┬────────────┬────────────────┬──────────────────────────────────┬────────────┐
│             name              │    type    │ converted_type │           logical_type           │ partitions │
│            varchar            │  varchar   │    varchar     │             varchar              │   int64    │
├───────────────────────────────┼────────────┼────────────────┼──────────────────────────────────┼────────────┤
│ song_id                       │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ album_id                      │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ artist_id                     │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ album_title                   │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ artist_name                   │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ song_title                    │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ lyrics_id                     │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ popularity_rank               │ INT64      │ NULL           │ NULL                             │          6 │
│ collaborative_embedding       │ NULL       │ LIST           │ ListType()                       │          6 │
│ element                       │ INT32      │ INT_8          │ IntType(bitWidth=\b, isSigned=1) │          6 │
│ lyrics_extract                │ BYTE_ARRAY │ UTF8           │ StringType()                     │          6 │
│ collaborative_embedding_scale │ FLOAT      │ NULL           │ NULL                             │          6 │
└───────────────────────────────┴────────────┴────────────────┴──────────────────────────────────┴────────────┘
(0.0 s)
```
**META : lignes et groupes de lignes par partition**
```
┌───────────────────────────────────┬─────────┬─────────┐
│              fichier              │ groupes │ lignes  │
│              varchar              │  int64  │ int128  │
├───────────────────────────────────┼─────────┼─────────┤
│ tracks_metadata-part-0001.parquet │       1 │ 1401945 │
│ tracks_metadata-part-0002.parquet │       1 │ 1319206 │
│ tracks_metadata-part-0003.parquet │       1 │ 1404891 │
│ tracks_metadata-part-0004.parquet │       1 │ 1401505 │
│ tracks_metadata-part-0005.parquet │       1 │ 1320766 │
│ tracks_metadata-part-0006.parquet │       1 │ 1400818 │
└───────────────────────────────────┴─────────┴─────────┘
(0.0 s)
```
**META : lignes, identifiants distincts, manquants, dimension et échelle de l'embedding**
```
┌─────────┬─────────┬────────┬──────────────┬────────────┬────────────┬──────────────┬─────────────┬──────────┬──────────┬──────────┬─────────────────┬─────────┬─────────┬─────────────┬─────
│ lignes  │   ids   │ id_nul │ sans_artiste │ sans_album │ sans_titre │ sans_paroles │ sans_collab │ rang_nul │ rang_min │ rang_max │ rangs_distincts │ dim_min │ dim_max │ echelle_min │ eche
│  int64  │  int64  │ int64  │    int64     │   int64    │   int64    │    int64     │    int64    │  int64   │  int64   │  int64   │      int64      │  int64  │  int64  │    float    │    f
├─────────┼─────────┼────────┼──────────────┼────────────┼────────────┼──────────────┼─────────────┼──────────┼──────────┼──────────┼─────────────────┼─────────┼─────────┼─────────────┼─────
│ 8249131 │ 8249131 │      0 │           27 │          0 │          0 │      6256056 │           0 │        0 │        1 │  1000000 │          549049 │       0 │     128 │         0.0 │ 0.00
└─────────┴─────────┴────────┴──────────────┴────────────┴────────────┴──────────────┴─────────────┴──────────┴──────────┴──────────┴─────────────────┴─────────┴─────────┴─────────────┴─────
(94.8 s)
```
**META : trois lignes**
```
┌───────────────────────────────────┬──────────────────────┬──────────────────────┬──────────────────────┬───┬──────────────────────┬─────────────────┬──────────────────────┬────────────────
│              song_id              │       album_id       │      artist_id       │     album_title      │ … │      lyrics_id       │ popularity_rank │ collaborative_embed… │    lyrics_extra
│              varchar              │       varchar        │       varchar        │       varchar        │ … │       varchar        │      int64      │        int8[]        │       varchar  
├───────────────────────────────────┼──────────────────────┼──────────────────────┼──────────────────────┼───┼──────────────────────┼─────────────────┼──────────────────────┼────────────────
│ 0000738c-06f2-4469-8b38-bc55a09c… │ 53b3da4e-d491-4073-… │ f56d9a61-14a9-4277-… │ Charo Life           │ … │ 47cb1fd7-cc17-47d4-… │          395539 │ [-31, 50, 11, -28, … │ Tony Montana, T
│ 0000d289-e7ec-4e99-86bd-ff33e0d1… │ 8c2f65dc-44c3-41de-… │ 1e28c093-0fe0-40d3-… │ Boleros              │ … │ NULL                 │               1 │ [24, 6, 63, -32, 16… │ NULL           
│ 000182b0-ddcc-4275-9a31-22e46408… │ abf2919b-ec8f-4fbc-… │ dac87aca-77d3-4e48-… │ THE REST OF THE SON… │ … │ 3de761c4-2e90-496b-… │               1 │ []                   │ อยากรู้ที่ผ่านม
└───────────────────────────────────┴──────────────────────┴──────────────────────┴──────────────────────┴───┴──────────────────────┴─────────────────┴──────────────────────┴────────────────
(3.8 s)
```
**META : valeurs extrêmes des embeddings collaboratifs (échantillon de 200 000 lignes)**
```
┌──────┬──────┬────────────────────┐
│ mini │ maxi │      moyenne       │
│ int8 │ int8 │       double       │
├──────┼──────┼────────────────────┤
│ -127 │  127 │ 0.5946289226710947 │
└──────┴──────┴────────────────────┘
(0.9 s)
```
**AUDIO : schéma physique (colonnes de la première partition) et types par partition**
```
┌───────────────────────┬────────────┬────────────────┬──────────────────────────────────┬────────────┐
│         name          │    type    │ converted_type │           logical_type           │ partitions │
│        varchar        │  varchar   │    varchar     │             varchar              │   int64    │
├───────────────────────┼────────────┼────────────────┼──────────────────────────────────┼────────────┤
│ song_id               │ BYTE_ARRAY │ UTF8           │ StringType()                     │         18 │
│ audio_embedding       │ NULL       │ LIST           │ ListType()                       │         18 │
│ element               │ INT32      │ INT_8          │ IntType(bitWidth=\b, isSigned=1) │         18 │
│ audio_embedding_scale │ FLOAT      │ NULL           │ NULL                             │         18 │
└───────────────────────┴────────────┴────────────────┴──────────────────────────────────┴────────────┘
(0.5 s)
```
**AUDIO : lignes et groupes de lignes par partition**
```
┌───────────────────────────────────────────┬─────────┬────────┐
│                  fichier                  │ groupes │ lignes │
│                  varchar                  │  int64  │ int128 │
├───────────────────────────────────────────┼─────────┼────────┤
│ tracks_audio_embeddings-part-0001.parquet │       1 │ 461726 │
│ tracks_audio_embeddings-part-0002.parquet │       1 │ 455072 │
│ tracks_audio_embeddings-part-0003.parquet │       1 │ 460986 │
│ tracks_audio_embeddings-part-0004.parquet │       1 │ 454333 │
│ tracks_audio_embeddings-part-0005.parquet │       1 │ 455539 │
│ tracks_audio_embeddings-part-0006.parquet │       1 │ 463025 │
│ tracks_audio_embeddings-part-0007.parquet │       1 │ 460912 │
│ tracks_audio_embeddings-part-0008.parquet │       1 │ 453630 │
│ tracks_audio_embeddings-part-0009.parquet │       1 │ 460997 │
│ tracks_audio_embeddings-part-0010.parquet │       1 │ 453712 │
│ tracks_audio_embeddings-part-0011.parquet │       1 │ 461668 │
│ tracks_audio_embeddings-part-0012.parquet │       1 │ 461134 │
│ tracks_audio_embeddings-part-0013.parquet │       1 │ 454522 │
│ tracks_audio_embeddings-part-0014.parquet │       1 │ 460953 │
│ tracks_audio_embeddings-part-0015.parquet │       1 │ 453861 │
│ tracks_audio_embeddings-part-0016.parquet │       1 │ 462335 │
│ tracks_audio_embeddings-part-0017.parquet │       1 │ 453270 │
│ tracks_audio_embeddings-part-0018.parquet │       1 │ 461456 │
└───────────────────────────────────────────┴─────────┴────────┘
(0.1 s)
```
**AUDIO : lignes, identifiants, dimension, échelle, valeurs extrêmes (échantillon)**
```
┌─────────┬─────────┬─────────┬─────────┬─────────────┬─────────────┬──────┬──────┐
│ lignes  │   ids   │ dim_min │ dim_max │ echelle_min │ echelle_max │ mini │ maxi │
│  int64  │  int64  │  int64  │  int64  │    float    │    float    │ int8 │ int8 │
├─────────┼─────────┼─────────┼─────────┼─────────────┼─────────────┼──────┼──────┤
│ 8249131 │ 8249131 │       0 │    1024 │        -0.0 │ 0.016453722 │  -36 │  127 │
└─────────┴─────────┴─────────┴─────────┴─────────────┴─────────────┴──────┴──────┘
(12.2 s)
```
**AUDIO : deux lignes**
```
┌──────────────────────────────────────┬───────────────────────────┬───────────────────────┐
│               song_id                │   audio_embedding[1:6]    │ audio_embedding_scale │
│               varchar                │          int8[]           │         float         │
├──────────────────────────────────────┼───────────────────────────┼───────────────────────┤
│ 002ac71f-2983-4b00-b235-c909b494bd59 │ [0, -2, 50, 37, -26, -9]  │           0.006355263 │
│ 00348b2e-9a80-408d-92b3-18feeccfedec │ [13, -1, 81, 24, -24, 17] │          0.0064305034 │
└──────────────────────────────────────┴───────────────────────────┴───────────────────────┘
(0.1 s)
```

## Fichier de test et contrôles
**lignes, ids distincts, ids vides, titres nuls/vides**
```
┌───────┬───────┬───────────┬───────────┬────────────┐
│   n   │  ids  │ ids_vides │ titre_nul │ titre_vide │
│ int64 │ int64 │  int128   │  int128   │   int128   │
├───────┼───────┼───────────┼───────────┼────────────┤
│  7000 │  7000 │         0 │      1432 │          0 │
└───────┴───────┴───────────┴───────────┴────────────┘
```
**scénarios reconstitués (titre présent x nb de morceaux fournis)**
```
┌─────────┬───────┬───────┐
│  titre  │  nb   │   n   │
│ boolean │ int64 │ int64 │
├─────────┼───────┼───────┤
│ false   │     5 │   710 │
│ false   │    10 │   722 │
│ true    │     0 │   702 │
│ true    │     1 │   682 │
│ true    │    10 │  3500 │
│ true    │    25 │   684 │
└─────────┴───────┴───────┘
```
**doublons de morceaux à l'intérieur d'une playlist de test**
```
┌────────────────────────┐
│ playlists_avec_doublon │
│         int128         │
├────────────────────────┤
│                      0 │
└────────────────────────┘
```
**morceaux fournis : occurrences et distincts**
```
┌───────┬───────────┐
│  occ  │ distincts │
│ int64 │   int64   │
├───────┼───────────┤
│ 63552 │     50675 │
└───────┴───────────┘
```
**titres : minuscules ? longueur, distincts**
```
┌───────┬────────────┬───────────┬───────┬────────┬───────┬───────────────┬───────────┐
│   n   │ minuscules │ distincts │ lmin  │  lmed  │ lmax  │ espaces_bords │ non_ascii │
│ int64 │   int128   │   int64   │ int64 │ double │ int64 │    int128     │  int128   │
├───────┼────────────┼───────────┼───────┼────────┼───────┼───────────────┼───────────┤
│  5568 │       5568 │      3474 │     1 │    8.0 │    39 │             0 │       745 │
└───────┴────────────┴───────────┴───────┴────────┴───────┴───────────────┴───────────┘
```
**top 30 des titres du test**
```
┌─────────────┬───────┐
│    title    │   n   │
│   varchar   │ int64 │
├─────────────┼───────┤
│ rock        │    70 │
│ rap         │    58 │
│ funk        │    51 │
│ reggae      │    40 │
│ chill       │    37 │
│ sertanejo   │    27 │
│ electro     │    26 │
│ gospel      │    24 │
│ soirée      │    23 │
│ pop         │    22 │
│  ·          │     · │
│  ·          │     · │
│  ·          │     · │
│ trap        │    16 │
│ hip hop     │    15 │
│ house       │    15 │
│ mix         │    15 │
│ rap us      │    15 │
│ disney      │    14 │
│ electrónica │    14 │
│ jazz        │    14 │
│ kpop        │    14 │
│ mpb         │    14 │
└─────────────┴───────┘
```
**format des playlist_id (longueur, tirets)**
```
┌───────┬─────────┬───────┐
│   l   │ tirets  │   n   │
│ int64 │ boolean │ int64 │
├───────┼─────────┼───────┤
│    36 │ true    │  7000 │
└───────┴─────────┴───────┘
```
**CONTRÔLES : lignes, titres, nb morceaux, format id**
```
┌───────┬───────┬────────────┬────────┬────────┬─────────┬─────────┬─────────────┬────────────────────┐
│   n   │  ids  │ avec_titre │ nb_min │ nb_max │ lid_min │ lid_max │ avec_tirets │ morceaux_distincts │
│ int64 │ int64 │   int128   │ int64  │ int64  │  int64  │  int64  │   int128    │       int64        │
├───────┼───────┼────────────┼────────┼────────┼─────────┼─────────┼─────────────┼────────────────────┤
│   128 │   128 │          0 │      1 │      1 │      32 │      32 │           0 │                128 │
└───────┴───────┴────────────┴────────┴────────┴─────────┴─────────┴─────────────┴────────────────────┘
```
**CONTRÔLES : ids ou morceaux présents dans le test principal**
```
┌─────────────┬────────────────────┐
│ ids_communs │ morceaux_dans_test │
│    int64    │       int64        │
├─────────────┼────────────────────┤
│           0 │                  0 │
└─────────────┴────────────────────┘
```
**colonnes**
```
┌─────────────┬─────────────┬─────────┬─────────┬─────────┬─────────┐
│ column_name │ column_type │  null   │   key   │ default │  extra  │
│   varchar   │   varchar   │ varchar │ varchar │ varchar │ varchar │
├─────────────┼─────────────┼─────────┼─────────┼─────────┼─────────┤
│ playlist_id │ VARCHAR     │ YES     │ NULL    │ NULL    │ NULL    │
│ title       │ VARCHAR     │ YES     │ NULL    │ NULL    │ NULL    │
│ tracks      │ VARCHAR[]   │ YES     │ NULL    │ NULL    │ NULL    │
└─────────────┴─────────────┴─────────┴─────────┴─────────┴─────────┘
```
