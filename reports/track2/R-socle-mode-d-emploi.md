# R · Le socle partagé : mode d'emploi (track 2)

Écrit par la session « Socle et radiographie » le 28 nov. 2026. Tout ce qu'on dérive des données vit sur `C:` (disque rapide), sous `banc.cache.RACINE` = `C:\Users\Adem\deezer-cache` (variable d'environnement `DEEZER_CACHE` pour changer) : `cache\` (socle), `decoupe\v1\` (numéro en vigueur dans `decoupe\VERSION.txt`), `journal\`, `verrous\`, `candidats\`, `soumissions\`. Seul l'audio rangé (8,5 Go) reste sur `E:` (`data\_cache\emb_audio*.npy`). **À lire, ne pas recalculer.** Les tableaux sont « mappés » (le fichier reste sur le disque, Windows ne charge que les pages lues) : ouvrir le socle est instantané et ne coûte presque pas de mémoire.

## Lire
```python
from banc import cache
s = cache.charger()
s.train_indptr, s.train_indices     # playlists d'entraînement en CSR int32 (ordre des morceaux conservé)
s.morceaux_de(12)                   # les morceaux (entiers) de la playlist n° 12
s.matrice()                         # scipy.sparse playlists × morceaux (ATTENTION : fuite si on valide avec)
s.morceaux                          # polars, ligne i = morceau i : song_id, nb_playlists, artiste, album,
                                    #   popularity_rank, a_metadonnees, a_embedding, a_audio
s.textes                            # polars, ligne i = morceau i : song_title, artist_name, album_title
s.oeuvres                           # polars, ligne i = morceau i : oeuvre (int32, même morceau sous plusieurs
                                    #   song_id), enr (même enregistrement), principale, nb_versions,
                                    #   part_test et part_validation (part de la version dans son œuvre)
s.playlists                         # polars, ligne i = playlist i : playlist_id, title, nb_tracks, nb_favorites...
s.test, s.test_indptr, s.test_indices   # les 7 000 playlists à compléter, dans l'ORDRE du fichier
s.embeddings, s.echelles            # int8 (n_morceaux × 128) et float32 ; s.vecteurs(idx) = entiers × échelle
s.vecteurs_audio([3, 8])            # vrais vecteurs audio (float32, 1 024 dimensions), nuls si absents
s.audio, s.audio_ligne              # matrice int8 dans l'ORDRE DES FICHIERS d'origine (pas des morceaux) ;
                                    #   s.audio_ligne[morceau] = sa ligne dans s.audio, -1 = pas d'audio
s.ids_de([0, 5])                    # retour aux song_id Deezer, pour écrire le CSV
s.entiers_de(["uuid..."])           # song_id -> entier (-1 si inconnu)
s.controles                         # playlists de contrôle des organisateurs (hors score, hors entraînement)
s.infos                             # tailles, dimensions, durée et mémoire de construction

v = cache.charger_decoupe("V")      # « B » (reclasseur), « V » (réglages), « V2 » (contrôle final)
v.lignes, v.scenario, v.titre       # entier de playlist, nom du scénario, titre (None s'il est caché)
v.visibles(i), v.masques(i)         # morceaux fournis / à retrouver de la i-ième playlist
v.visibles_indptr, v.masques_indptr # les mêmes en CSR, pour noter d'un seul coup

g = cache.charger_generateurs()     # CE QUE LES GÉNÉRATEURS ONT LE DROIT DE VOIR en validation
g.indptr, g.indices                 # même nombre de lignes que le train : A entier, B/V/V2 réduits au visible
g.role                              # 0 = A, 1 = B, 2 = V, 3 = V2
g.titre_visible                     # faux quand le scénario cache le titre : ne pas apprendre ce titre
g.matrice(), g.nb_playlists_par_morceau()
```

## Conventions
- **Entier de morceau** : 0 = le morceau présent dans le plus de playlists du train. Les `s.n_morceaux_train` premiers entiers sont les morceaux vus à l'entraînement ; les suivants ne sont connus que du test, des contrôles ou des métadonnées (jamais vus dans une playlist).
- **Entier de playlist** : l'ordre de lecture des fichiers (fichier, puis ligne). L'ordre du test est conservé lui aussi, car il porte une information (voir `R-radiographie.md`).
- **-1** = artiste ou album absent. `popularity_rank` va de 1 (le moins populaire) à 1 000 000 ; 0 = morceau sans métadonnées.
- **Sans embedding** : ligne nulle dans `s.embeddings` et échelle 0 (`s.morceaux["a_embedding"]` est faux).
- Une playlist à liste vide a été écartée : 999 999 playlists, pas 1 000 000.

## Noter, comparer, journaliser
```python
from banc import comparer, journal, ressources
notes = comparer.noter(pred, v.masques_indptr, v.masques_indices)   # pred : (n, 50) entiers, -1 = vide
notes.score(), notes.par_scenario(v.scenario)                       # même formule que banc.score (testé)
print(comparer.afficher(comparer.comparer(notes_a, notes_b, scenarios=v.scenario)))  # écart + IC 95 %
comparer.comparer_fichiers("a.npy", "b.npy", "V")                   # idem depuis deux fichiers
with journal.Chrono() as c: ...                                     # durée et pic de mémoire
journal.journaliser(session="...", modele="...", parametres={...}, decoupe="V", score=notes.score(),
                    par_scenario=notes.par_scenario(v.scenario), duree_s=c.duree_s,
                    memoire_max_mo=c.memoire_max_mo)                # -> RACINE/journal/experiences.jsonl
with ressources.reserver("lourd", memoire_go=2.5, travail="...", session="...", attendre_s=600): ...
with ressources.reserver("gpu", memoire_go=1, travail="...", session="..."): ...   # un seul à la fois
```
`ressources` refuse un travail si la mémoire libre mesurée ne couvre pas la demande plus 1,5 Go de marge (réglable par `marge_go`), ou si les places sont prises (1 GPU, 2 travaux lourds). Un verrou dont le processus est mort se libère tout seul.

## Règles pour ne pas fuir
1. En validation, un générateur ne lit que `charger_generateurs()`, jamais `s.train_*` ni `s.matrice()`.
2. Les playlists de B, V, V2 dont `titre_visible` est faux ne doivent pas nourrir un modèle de titres.
3. V sert aux réglages ; V2 n'est regardé qu'au contrôle final ; B entraîne le futur reclasseur.
4. Pour la soumission : mêmes générateurs, relancés sur `s.train_*` entier + les graines du test.

## Reconstruire (une seule session le fait)
`uv run python -X utf8 -m banc.cache` (tout), `--sans-audio`, `--audio-seul` (ajoute l'audio sans rien recalculer), puis `uv run python -X utf8 -m banc.masquage` (découpe). Un fichier inchangé n'est pas réécrit : on peut reconstruire pendant que d'autres sessions lisent. Une nouvelle découpe s'écrit dans `decoupe\v2\` (`masquage.figer_decoupe(version=2)`), puis on change `VERSION.txt` ; `cache.charger_decoupe("V", version=1)` relit l'ancienne.

## Œuvres (un même morceau sous plusieurs identifiants)
`s.oeuvres` vient de `banc.oeuvres` (règles du rapport `X6-versions-et-doublons.md`) : deux morceaux sont la même œuvre s'ils ont le même titre nettoyé et le même nom d'artiste, ou exactement le même vecteur collaboratif avec un titre ou un artiste qui concorde ; une composante qui mêle plus de 5 titres et plus de 5 artistes est dissoute. Concerts, remix et versions acoustiques restent à part. Pour compter au niveau de l'œuvre : `o = s.oeuvres["oeuvre"].to_numpy(); o[indices]`. Pour choisir la version : multiplier le score de l'œuvre par `part_validation` (en validation) ou `part_test` (pour le dépôt). Reconstruire : `uv run python -X utf8 -m banc.oeuvres` (après la découpe).

## Tests et autres jeux de données
Avec la variable `BANC_DATA=<dossier>` (ou l'argument `data=`), tout se lit et s'écrit sous ce dossier (`_cache`, `_journal`, `_verrous`) au lieu de `RACINE` : c'est ce que font les tests sur données de synthèse.
