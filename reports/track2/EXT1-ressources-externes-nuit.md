# EXT1 · Ressources externes de la nuit : ce qu'elles valent sur V

Écrit le 29 nov. 2026, de 00 h 20 à 01 h 45 (session « externes », Opus). Décision à débloquer : brancher ou non une nouvelle source externe (candidats ou variable) avant le gel. Tout est mesuré sur V : réglage sur les playlists PAIRES, jugement sur les IMPAIRES. V2 et le test n'ont jamais été regardés. Scripts, journaux et fichiers intermédiaires : `E:\Hack Deezer\data\_scratch\externes\` (hors git).

## Réponse courte

**Aucune source externe ne passe la porte. Rien n'a été écrit dans `tmp-echanges`.**

| Ressource | Usage essayé | Mesure sur V impaire | Porte | Verdict |
|---|---|---|---|---|
| Embeat Track2Vec (vecteurs Spotify) | variable « cosinus au centre des visibles » sur les couples de h12 | AUC interne rangs 1-50 : **0,548** (paire 0,546) | 0,55 | juste sous la porte, voir § 3 |
| Embeat Track2Vec | source de candidats (300 plus proches du centre) | **+0,48 point** hors union large (+0,74 hors union des 14) | +1 | non |
| Spotify Playlists Zenodo (232 000 playlists, avant 2016) | source « cooccurrence externe » (recette `hf_cooc`) + nom de playlist | **+0,23** (+0,30) | +1 | non |
| Playlists éditoriales Deezer (API publique, cache D1) | même recette | **+0,13** (+0,19) | +1 | non |
| YouTube Music (3 683 playlists HF) | même recette | **+0,13** (+0,19) | +1 | non |
| ListenBrainz « morceaux similaires » (sessions d'écoute) | sonde sur 150 playlists | **+0,08 ± 0,15** | +1 | non, données trop maigres |
| Les quatre premières ensemble (1 200 candidats par playlist) | réunion | **+0,89 ± 0,05** (+1,30) | +1 | non contre l'union large |

« Point » = 1 % des morceaux cachés d'une playlist, en moyenne sur les playlists. « Union large » = les 18 sources de `candidats\V\` à 300 (les 14 de `als_mesure.py` + `als`, `cooc_pleine`, `deuxtours_b2`, `titre_fautes`) plus `voisins_1000` à 1 000 ; elle trouve déjà 47,4 % des cachés (union des 14 : 42,8 %). Entre parenthèses : contre l'union des 14 seule, la référence de `als_mesure.py`.

Version simple : les playlists publiques des autres services disent « qui va avec qui », mais nos 999 999 playlists Deezer le disent déjà, en plus grand et sur le bon public. Ce qu'une source externe trouve de neuf tient en quelques dixièmes de point. Cela confirme A4 (artistes), E2 (`hf_*`), RX1 (radio Deezer) et la fermeture des variables `genre_cos` et `snep_meme_annee` (AUC 0,50).

## 1. Inventaire : ce que chaque jeu de `data/externe/` a déjà donné

| Jeu | Exploité par | Mesure du gain | État |
|---|---|---|---|
| `deezer_playlists_hf` | `hf_copie`, `hf_cooc` (E2) | +0,87 point hors union des 11 | **en production** |
| `spotify-600k-kaggle` | genres → `genre_cos` (`banc/externe.py`) ; graphe de genres (A4) ; noms Spotify (ici) | AUC 0,502 ; +0,000 artiste | fermé |
| `snep-opensnep` | `snep_meme_annee` ; classements partagés (A4) | AUC 0,500 ; −0,001 | fermé |
| `spotify-charts-kaggle` | classements partagés, featurings (A4) ; noms Spotify (ici) | −0,001 et 0,000 | fermé |
| `spotify-top50-73pays-kaggle` | classements (A4) ; noms Spotify (ici) | inclus ci-dessus | fermé |
| `spotify-playlists-zenodo` | graphe d'artistes (A4) ; **source de morceaux (ici, nouveau)** | +0,000 ; **+0,23** | fermé |
| `spotify-1m-kaggle` | recouvrement seulement (E1, 49 %) ; **noms Spotify pour Embeat (ici)** | jamais rapproché des song_id avant cette nuit ; ses années et genres redisent 600k et D1 | sert de table de noms |
| `ytmusic-playlists-hf` | **jamais avant cette nuit** | **+0,13** | fermé |
| `embeat-track2vec-hf` | vocabulaire seul (E1) ; **vecteurs téléchargés et mesurés ici** | source +0,48 ; variable 0,548 | voir § 3 |
| `mgd-zenodo` | recouvrement (E1) ; son réseau de collaborations = les featurings de A4 | 0,000 | fermé |
| `artistes-popularite-kaggle` | pays des artistes (E1, marchés) | non mesuré en gain | réserve |
| `musicbrainz-sorties-kaggle` | années d'album (E1) | non mesuré en gain ; D1 : écart d'année AUC 0,513 à 0,525 à rang égal | fermé de fait |
| `musicbrainz-artistes-hf` | recouvrement (E1) | copie incomplète | écarté |
| `spotify-bresil-regions-kaggle` | jamais | 1,6 % des occurrences : trop petit | écarté |

Rattachement entre morceau externe et song_id, mesuré cette nuit (clé = premier artiste + titre court, normalisés ; version de plus grand compte dans la vue V, jamais un compte 0) : Zenodo **74,9 %** des lignes (33,1 % des morceaux distincts : les morceaux rares d'avant 2016 manquent chez nous), éditorial Deezer **88,2 %** (D1 : 89,0 %), YouTube Music 68,3 % des lignes dont la clé est lisible, ListenBrainz 97,6 % des similaires renvoyés, Embeat 23,7 % des vecteurs (32,5 % des identifiants Spotify ont un nom dans nos tables ; 72,7 % de ceux-là sont chez nous). Notre table de clés couvre 5 218 096 morceaux de compte ≥ 1 dans la vue V.

## 2. Nouvelles ressources cherchées

| Ressource | Lien, licence | Ce que j'en ai fait |
|---|---|---|
| Embeat Track2Vec, vecteurs | [HF GD-Studio/embeat-track2vec](https://huggingface.co/GD-Studio/embeat-track2vec/tree/main/checkpoints/Track2Vec), fiche MIT (code CC BY-NC) | 280 Mo téléchargés, empreinte SHA-256 conforme ; le vocabulaire (format pickle de gensim) est lu par un lecteur qui remplace chaque classe par un bouchon inerte : aucun code exécuté. Mesuré (§ 3). |
| Spotify Playlists | [Zenodo 2594557](https://zenodo.org/records/2594557), CC BY 4.0 | CSV aux guillemets non échappés, relu ligne par ligne ; 12,9 M lignes, 231 844 playlists. Mesuré. |
| Playlists éditoriales Deezer | API publique `api.deezer.com` (cache `connaissances\api`, D1), 1 873 playlists | Mesuré. Pas de nouvel appel : les classements par pays ne montrent que le pays de l'adresse IP (France), déjà dans le cache. |
| YouTube Music playlists | [HF LeData/media-metadata-ytmusic-playlists](https://huggingface.co/datasets/LeData/media-metadata-ytmusic-playlists), CC0 | Mesuré. |
| ListenBrainz « morceaux similaires » | `labs.api.listenbrainz.org/similar-recordings` et `/similar-artists`, sans clé, données CC0 | Sonde : la recherche MusicBrainz (seule voie vers un identifiant d'enregistrement depuis que l'API de correspondance de ListenBrainz exige un jeton) répond en 25 s par requête ; 72,9 % des visibles trouvés, mais **11 % seulement ont des similaires**. Mesuré : +0,08 ± 0,15. |
| Noms de 56 M de morceaux Spotify | [HF GildasLeDrogoff/spotify-huge-track-analysis-dataset](https://huggingface.co/datasets/GildasLeDrogoff/spotify-huge-track-analysis-dataset), CC BY-NC 4.0, 4,3 Go | Lecture à distance des trois colonnes utiles (identifiant, artiste, titre), sans tout télécharger, pour nommer les vecteurs Embeat restants. Voir § 3. |
| Spotify Public Playlists, nov. 2025 | [HF devmaxjasper/spotify_public_playlists](https://huggingface.co/datasets/devmaxjasper/spotify_public_playlists), CC BY 4.0 | **Inutilisable** : le fichier de 9 Go publié ne contient que des octets nuls après l'en-tête (vérifié à cinq positions sur le serveur). Supprimé du disque. Seul l'aperçu de 200 playlists est réel. |
| Classements Spotify par pays, 2013-2026 | [kworb.net](https://kworb.net/spotify/country/fr_weekly_totals.html), pages publiques sans licence déclarée | Non mesuré : la même idée bâtie sur nos propres playlists (« cohorte » marché × époque, +0,72 hors union des 14 ; tubes de l'époque et du marché, +0,23 contre 15 sources) est déjà sous la porte, et W2 montre que les tubes absents sont justement hors de l'époque des visibles. |
| Copies Deezer sur HF (`nmcco/october-deezer-*`, `EduDevCommons/deezer-music-catalogue`) | HF | Non ouvertes : la première vient d'un autre défi (oct. 2025) et peut recouper le test ; la seconde n'a que 14 654 morceaux de métadonnées. |
| `bigdata-pw/Spotify` | HF | Accès restreint (compte demandé) : hors jeu. |

## 3. Embeat : le seul signal qui approche une porte

- **Ce que c'est** : un vecteur de 64 nombres par morceau Spotify, appris sur 1,88 M de playlists Spotify (septembre 2026). Deux morceaux proches = souvent dans les mêmes playlists Spotify. C'est un second avis collaboratif, venu d'un autre public que le nôtre.
- **Source de candidats** (300 plus proches du centre des visibles ; titre seul : les 10 premiers de `titre` servent de faux visibles) : rappel seule à 300 de 0,137, 11 502 playlists servies sur 14 000. Hors union large : paire +0,46, impaire **+0,48** ; titre seul +0,79, titre + 1 +0,26, 5 morceaux +0,40, 10 morceaux +0,51, titre + 10 +0,48, 25 au hasard +0,43. Sous la porte de +1.
- **Variable par couple** (sur les 2,8 M couples de h12 ; renseignée pour 52,6 % d'entre eux). AUC interne : chaque playlist compare ses cachés à ses non-cachés dans la même tranche de rang de h12 ; 0,5 = rien de plus que h12.

| Variante (réglée sur PAIRE) | paire 1-50 | **impaire 1-50** | impaire 31-100 | impaire 51-200 |
|---|---|---|---|---|
| cosinus au centre des visibles | 0,546 | **0,548** | 0,516 | 0,520 |
| moyenne des cosinus aux visibles | 0,546 | 0,546 | 0,515 | 0,520 |
| cosinus maximal à un visible | 0,540 | 0,541 | 0,510 | 0,515 |
| cosinus au dernier visible | 0,535 | 0,532 | 0,507 | 0,513 |

  Repère : `dot_deuxtours_b2` du Mac d'Ethan fait 0,552 dans la même tranche et a été retenu. Embeat s'en approche sans l'atteindre, avec la moitié des couples renseignés.
- **Couverture élargie** (noms GildasLeDrogoff) : RESULTAT_GILDAS

## 4. Pourquoi l'extérieur ne paie pas
- Les 57 % de cachés hors de nos candidats sont, à 94 %, des morceaux dont ni l'artiste ni l'album n'est visible, souvent hors de l'époque et de la langue des visibles (W1, W2). Un jeu externe raisonne lui aussi à partir des visibles : il retrouve surtout ce que nos voisines Deezer retrouvent déjà, en moins bien (rappel seule 0,04 à 0,14, contre 0,32 pour `voisins`).
- Les deux corpus les plus gros sont décalés : Zenodo s'arrête avant 2016 (un tiers seulement de ses morceaux existe chez nous), Embeat est appris sur un public Spotify surtout anglophone. Les jeux proches de notre public (éditorial Deezer, playlists Deezer HF) sont petits.
- La réunion de quatre sources externes dépasse +1 point contre l'union des 14 (+1,30), pas contre l'union d'aujourd'hui (+0,89) : depuis `voisins_1000`, `cooc_pleine` et `deuxtours_b2`, les gisements « faciles » sont pris.

## 5. Ce qu'il faut faire
1. Ne brancher aucune source externe de candidats. Ne pas relancer la chasse aux playlists publiques : les candidats crédibles sont tous mesurés.
2. RECO_EMBEAT
3. Si un jour on reprend : le seul gros corpus récent repéré (Spotify Public Playlists, nov. 2025) est cassé sur le serveur ; l'auteur pourrait le republier. Rien d'autre de récent et sans compte n'a été trouvé.

## Limites
- Rattachement par le nom (artiste principal + titre court) : homonymes fusionnés, versions live ou remixées confondues ; la version proposée est la plus fréquente dans la vue, ce qui ne fuit pas mais peut rater la bonne version.
- ListenBrainz : 150 playlists seulement (intervalle large), recherche MusicBrainz lente.
- Mémoire : la mesure Zenodo a culminé à **2,6 Go** (pic de l'ensemble de travail, verrou « lourd » pris, au-dessus de la cible de 1,5 Go), Embeat à 1,7 Go, les petites sources à 0,8 Go. Deux mesures ont attendu 30 min un verrou refusé faute de mémoire libre (une relancée avec succès).
- L'AUC interne par tranche ne dit pas le gain au score : seul l'arbitre peut le dire.

## Rejouer
Depuis `E:\Hack Deezer\track2`, `uv run --no-sync python -X utf8 <script>`, dossier `E:\Hack Deezer\data\_scratch\externes\` : `e0_preparer.py V` (clés, unions), `e1_embeat_cles.py` (avec `-I`), `e2_spotify_noms.py`, `e3_zenodo_table.py`, `e5_brut_petits.py`, `e4_cooc_ext.py zenodo|edito|ytm`, `e6_embeat.py [--gildas] [--sans-source]`, `e8_listenbrainz.py`, `e9_ensemble.py`, `e10_gildas_noms.py` (avec `--with fsspec --with aiohttp`). Mesures en JSON : `mesure_*.json`.
