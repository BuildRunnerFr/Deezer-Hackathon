# J. Communautés et GitHub : ce que la recherche « officielle » ne cite pas

Décision débloquée : quelles idées et quels dépôts, hors articles, méritent un essai ce soir.
Recherche du 28 nov. 2026 : API GitHub (étoiles et dates relevées ce jour), AIcrowd, blogs coréens, russes et chinois. `[?]` = non vérifié ou estimation. `[bloqué]` = site muet après un contournement. Ne répète pas `terrain-4-track2-etat-de-lart.md`.

## 0. Version simple

Les gagnants de 2018 ont construit une usine. Les étudiants et les praticiens montrent qu'un bon disquaire de quartier fait déjà près de 90 % du score : l'équipe HAIR (6e) obtient 0,1972 de R-precision avec ses seuls voisins, contre 0,2241 pour le vainqueur (https://dl.acm.org/doi/pdf/10.1145/3267471.3267481). Ce disquaire regarde les playlists qui ressemblent à la vôtre, finit l'album ou l'artiste commencé, lit le titre au pied de la lettre et vérifie que son banc d'essai ressemble au vrai test.

Mots utilisés : **kNN** (k plus proches voisins : on recommande ce que contiennent les k playlists les plus ressemblantes) ; **cooccurrence** (nombre de playlists où deux morceaux apparaissent ensemble) ; **R-precision, NDCG, clics** (les trois mesures de 2018 : part des morceaux cachés retrouvés, qualité de l'ordre, nombre de pages de 10 avant le premier bon morceau) ; **reclassement** (un second modèle réordonne une courte liste de candidats) ; **embedding** (vecteur de nombres qui résume un morceau).

## 1. GitHub : les 15 dépôts les plus utiles (2018 sert de repère, le reste date de 2022-2026)

Les scores 2018 portent sur 500 morceaux et des découpages maison : seuls les écarts entre méthodes d'un même dépôt comptent.

| Dépôt | ★ | Dernier commit | Méthode | Score annoncé | À reprendre en une heure |
|---|---|---|---|---|---|
| https://github.com/logancostello/SpotifyMillionPlaylistDatasetChallenge | 0 | 2026-06-08 | une personne, deux étages : factorisation + arbres, titre par Sentence-BERT | 0,2173 / 0,3426 / 2,51 (hors ligne) | son mélange de candidats : 1 000 par factorisation, 250 des artistes déjà présents, 5 à 10 cooccurrents par morceau fourni |
| https://github.com/Morn-Thuta/mixtape | 0 | 2026-11-20 | cooccurrence cosinus + SASRec + titre, sur portable 4 Go | Recall@50 0,158, NDCG@50 0,208 ; mélange 0,169 / 0,225 (5 morceaux fournis) | mêmes mesures que nous ; pondération du titre par softmax (§5) |
| https://github.com/xoel-maestu/spotify-million-playlist-challenge | 0 | 2026-11-19 | kNN playlists, kNN morceaux, PureSVD, SLIM | kNN playlists k=500 : 0,1596 / 0,3460 / 4,49 en 6 min | calcul des voisins par blocs, top 500 stocké, k réglé après coup |
| https://github.com/nicolasallerponte/spotify-recsys | 0 | 2026-05-10 | même cours, mêmes modèles | NDCG 0,322 (k=100) puis 0,345 (k=500) ; PureSVD 0,288 | la courbe en k : viser k ≈ 500 |
| https://github.com/hsilvosa/SR_Spotify | 0 | 2026-07-05 | idem | kNN playlists 0,1558 / 0,3083 ; kNN morceaux 0,1481 / 0,3150 ; SVD 0,1195 / 0,2777 | confirme l'ordre des méthodes |
| https://github.com/anaezquerro/recsys-smpd | 1 | 2023-11-02 | idem + track2vec | kNN playlists 0,14 / 0,27 ; track2vec seul 0,02 / 0,07 | ne pas miser sur word2vec seul |
| https://github.com/jamesponwith/spotify-recsys-ecosystem | 0 | 2026-10-06 | cinq projets avec journal d'erreurs | mélanger l'ordre des morceaux fournis coûte 10 % de R-precision à 25 morceaux | le test « on mélange l'ordre » ; le verdict sur l'audio (§5) |
| https://github.com/keshtib07-ghost/ES-335-BeatX-Automatic-Playlist-Continuation | 0 | 2026-11-17 | filtrage collaboratif + classifieurs de titre | NDCG@20 0,2497 sans titre, 0,2513 avec (3 morceaux fournis) | le titre ajoute peu dès qu'il y a des morceaux |
| https://github.com/Taejas/mpd-playlist-gen | 3 | 2025-01-30 | cooccurrence, soumis à AIcrowd | 0,167 / 0,306 / 3,33 | repère : la cooccurrence nue fait 75 % du vainqueur |
| https://github.com/JunsolKim/kakao-arena-melon-ysocio13 | 12 | 2022-11-22 | 2e du défi Melon : voisins + repondération par SVM + mots du titre comme morceaux | NDCG morceaux 0,3212 | numpy et scikit-learn seulement ; l'astuce des mots du titre (§5) |
| https://github.com/jehunyoo/Melon-Playlist-Continuation | 2 | 2023-07-25 | voisins de Zhu, réglés α = 0,65 à 0,7 et β = 0 | NDCG morceaux 0,3025, 10e public | les deux exposants, déjà réglés sur un autre catalogue |
| https://github.com/jjun0127/MelonRec | 7 | 2020-07-28 | auto-encodeur + word2vec du titre, puis kNN de playlists | 5e au classement public | correction « même artiste » sur les scores |
| https://github.com/LauraBowenHe/Recsys-Spotify-2018-challenge | 9 | 2018-07-23 | HAIR, 6e en 2018 | 0,1972, puis 0,2112 repondéré, puis 0,2167 reclassé | variables « titre proche du nom d'artiste ou d'album » |
| https://github.com/proto-n/recsys-challenge-2018 | 3 | 2018-08-23 | Definitive Turtles, 9e [?] | calcul en moins d'une heure sur 16 Go | la recette kNN de §5 |
| https://github.com/vincentvdo6/music-recommendation-system | 0 | 2026-09-18 | item2vec + LightGBM LambdaRank, 597 000 morceaux | NDCG@10 0,156 | variables audio et humeur sans effet sur le classement |

Liste de lecture annexe (articles et codes 2018-2020) : https://github.com/jihoo-kim/RecSys-for-Playlist-Continuation (97 ★). Le lien entre proto-n et l'équipe Definitive Turtles est déduit de la date et du titre du dépôt [?].

## 2. Carnets et projets d'étudiants

- **Université de La Corogne** (quatre dépôts du même cours, lignes 3 à 6 du tableau) : tous trouvent kNN de playlists > kNN de morceaux > PureSVD (factorisation par décomposition en valeurs singulières), par exemple NDCG 0,346 / 0,329 / 0,288 (https://github.com/xoel-maestu/spotify-million-playlist-challenge). Notre modèle de départ est un kNN de morceaux : le kNN de playlists manque.
- **SLIM** (une matrice morceau-morceau apprise) n'y est testé que sur 29 playlists, dont 20 sans morceau : son NDCG de 0,403 ne se compare pas au reste, l'auteur le dit lui-même (https://github.com/xoel-maestu/spotify-million-playlist-challenge).
- **Stanford CS224W** (réseaux de graphes) : les projets gardent 9 296 playlists et 5 696 morceaux après filtrage, et mesurent un Recall@300 (https://medium.com/@benalex/implement-your-own-music-recommender-with-graph-neural-networks-lightgcn-f59e3bf5f8f5). Un autre garde 22 563 playlists (https://medium.com/stanford-cs224w/spotify-track-neural-recommender-system-51d266e31e16). Aucun ne se compare à un kNN sur le jeu entier : rien à reprendre.
- **IIT Gandhinagar ES-335** : de 1 à 20 morceaux fournis, le NDCG@20 passe de 0,143 à 0,323 (https://github.com/keshtib07-ghost/ES-335-BeatX-Automatic-Playlist-Continuation). Nos scénarios courts plafonneront bas, c'est attendu.
- **Hanyang (Corée, jeu Melon)** : LightFM avec l'artiste comme seule métadonnée fait NDCG@100 0,1656, contre 0,1149 pour ALS et 0,1201 avec le genre ; fastText bat word2vec sur les titres (https://jiisonline.org/files/DLA/20230929192237_08.%EC%9D%B4%ED%98%84%ED%83%9C.pdf). L'artiste est la métadonnée qui paie.
- **PUC Chili IIC3633** : mesure HitRate@10 en retirant le dernier morceau (https://github.com/larryuc/Proyecto-RecSys-APC-Final), protocole trop éloigné du nôtre.

## 3. AIcrowd « Spotify Million Playlist Dataset Challenge »

- Tête du classement : 0,220 / 0,3858 / 1,932, puis 0,217 et 0,214 (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge/leaderboards). Personne n'a dépassé le vainqueur de 2018 (0,2241 / 0,3946) en six ans de classement ouvert : aucune méthode récente à copier là.
- Les premiers ex æquo s'appellent « md_sadakat_hussain_fahad » et « Bendateam » (même source). Leur NDCG de 0,3858 est celui de la soumission « creative » de Creamy Fireflies (https://ar5iv.labs.arxiv.org/html/2010.06233) : probablement le code public de 2018 relancé [?]. « Bendateam » évoque Walid Bendada, auteur Deezer de l'article de 2023 [?].
- L'évaluateur est retiré : une soumission du 8 sept. 2026 échoue avec ce message (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge/submissions). Le jeu n'est plus téléchargeable sur le site (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge).
- Forum presque vide : un fil sur un classement inversé en 2022 (https://discourse.aicrowd.com/t/is-the-leaderboard-in-reverse/8285), un autre sur l'accès au jeu en 2025 (https://discourse.aicrowd.com/t/spotify-million-playlist-dataset-challenge-access/17398). Aucune solution partagée.

## 4. Ce que disent les praticiens

- **Avito (3e en 2018, Habr, en russe)** : dans leur reclassement, la variable « cooccurrence normalisée moyenne » pèse 1 049 de gain contre 101 pour la suivante, et elle remplaçait LightFM pour choisir les candidats sans perte (https://habr.com/ru/companies/avito/articles/439206/). Leur code demande plus de 200 Go de mémoire et deux jours (même source) : on reprend l'idée, pas le code.
- **Avito encore** : leur modèle de titre a fait passer les clics de 2,2 à 1,78, grâce aux playlists où rien n'était trouvé (même source). Chez nous, le titre seul pèse 10 % du test : un zéro sur ces playlists coûte cher.
- **Deezer** : avant 2022, la production utilisait une moyenne d'embeddings de factorisation, avec des règles sur la fréquence des artistes et des albums (https://arxiv.org/abs/2304.09061). Sur le MPD, cette moyenne est la plus faible du tableau (NDCG 24,46 % contre 27,66 % pour un kNN de session), et pour 2 morceaux fournis ou moins les kNN battent les transformers (même source).
- **Deezer, RecSys 2023** : la moyenne d'embeddings de morceaux ressemble mal aux morceaux moyennés, avec une cohérence d'au plus 14 % sur leurs embeddings publics et 6 % sur ceux de production ; centrer les vecteurs aide un peu (https://dl.acm.org/doi/fullHtml/10.1145/3604915.3608837). Ces embeddings sont une factorisation des cooccurrences en playlists (même source), ce qui ressemble à notre colonne `collaborative_embedding` [?].
- **Kakao / Melon** : en filtrage collaboratif, les modèles peu profonds gardent l'avantage ; leur auto-encodeur apprend en cachant la moitié de la playlist (https://brunch.co.kr/@kakao-it/342). C'est le masquage de notre banc de test.
- **Yandex Music** : un album sans aucune écoute hérite de ce qu'on sait de son artiste (https://i-m-i.ru/post/how-does-yandex-music-work). Même repli pour nos morceaux absents des playlists d'entraînement.
- **Spotify Research (2025)** : leur encodeur collaboratif apprend les morceaux à partir des cooccurrences en playlists, en 80 dimensions (https://research.atspotify.com/2025/9/generalized-user-representations-for-large-scale-recommendations). Le signal de base est le même partout.
- **Tencent Cloud (en chinois)** : un finaliste décrit le même schéma, filtrage collaboratif pour le tri grossier puis arbres avec les noms de morceaux et de playlists (https://cloud.tencent.com/developer/article/1416400).
- Reddit, Hacker News, Qiita, Zenn : aucun fil exploitable trouvé. Reddit `[bloqué]` (l'archive Arctic Shift ne renvoie rien pour r/recommendersystems, la recherche web non plus) ; Hacker News interrogé par son API : zéro résultat pertinent.

## 5. Astuces de connaissance du domaine

- **Finir l'album.** Creamy Fireflies : si les deux derniers morceaux fournis sont du même album, on remonte tout l'album ; gain +0,0011 de NDCG et −0,023 clic (https://ar5iv.labs.arxiv.org/html/2010.06233). Une autre équipe recommande d'abord le reste de l'album quand le ratio morceaux / albums dépasse un seuil, et atteint 0,2037 / 0,3612 avec quatre filtres collaboratifs simples (https://arxiv.org/abs/1808.04288).
- **Playlist d'un seul artiste.** Les morceaux de cet artiste passent devant, triés par popularité avec une décroissance (https://web-ainf.aau.at/pub/jannach/files/Conference_RecSys2015_2.pdf). Le dépôt de logancostello illustre le cas : un morceau de Bolt Thrower fourni, cinq morceaux de Bolt Thrower en tête (https://github.com/logancostello/SpotifyMillionPlaylistDatasetChallenge).
- **Les derniers morceaux fournis pèsent plus.** Le « Tail Boost » donne +0,0015 de NDCG (https://ar5iv.labs.arxiv.org/html/2010.06233). Definitive Turtles pondère chaque morceau fourni selon sa position (https://eprints.sztaki.hu/9560/1/Kelen_1_30347064_ny.pdf).
- **Hétérogénéité d'artistes** : log2(morceaux / artistes) ; des poids de mélange par tranche de cette valeur donnent +0,0058 de NDCG (https://ar5iv.labs.arxiv.org/html/2010.06233). C'est aussi une variable gratuite pour le reclassement.
- **Titre = nom d'artiste ou d'album.** Chez HAIR, la ressemblance entre le titre de la playlist et le nom de l'artiste du candidat est la 2e variable la plus utilisée de leur LightGBM (https://dl.acm.org/doi/pdf/10.1145/3267471.3267481).
- **Titre normalisé, correspondance exacte.** Minuscules, caractères spéciaux retirés, émojis triés : 92 941 titres deviennent 16 752, et 6 playlists du test seulement restent sans jumeau (https://eprints.sztaki.hu/9560/1/Kelen_1_30347064_ny.pdf). Les mêmes auteurs jugent les métadonnées utiles seulement pour « titre seul » et « titre + 1 morceau » (même source).
- **Pondérer les titres voisins par softmax** (une pondération qui écrase les voisins moyens au profit des plus proches) : Recall@50 de 0,093 contre 0,066 en pondération linéaire, car « k pop » n'est plus noyé sous les « pop » (https://github.com/Morn-Thuta/mixtape).
- **Mots du titre comme faux morceaux.** Le 2e du défi Melon ajoute à chaque playlist les mots de son titre vus au moins 5 fois, traités comme des morceaux (https://github.com/JunsolKim/kakao-arena-melon-ysocio13). Un seul kNN sert alors les scénarios avec et sans morceaux.
- **Recette kNN légère** (9e en 2018) : morceaux rares surpondérés par ((f − 1)^ρ + 1)^−1, où f est le nombre de playlists du morceau ; similarités ramenées entre 0 et 1 puis élevées à une puissance ; réglages séparés par scénario (https://eprints.sztaki.hu/9560/1/Kelen_1_30347064_ny.pdf).
- **Doublons d'enregistrement.** Remasters, éditions régionales et rééditions reçoivent de nouveaux codes (https://help.soundcharts.com/en/articles/10757483-why-would-a-single-song-have-multiple-isrcs). Un billet de 2026 cite une enquête britannique : 4,5 à 23 % de codes d'enregistrement en double selon les jeux de données des plateformes (https://unidark.substack.com/p/why-does-spotify-have-so-much-duplicate), source de seconde main [?]. Aucun participant de 2018 n'en parle dans les sources lues : effet sur notre score inconnu [?].
- **Audio pour les morceaux rares.** Un projet 2026 s'est arrêté à son propre seuil : les descripteurs audio retrouvent 13,2 % de ce que donne l'historique, et une régression audio vers embedding collaboratif ne place aucun bon morceau sur 1 718 requêtes (https://github.com/jamesponwith/spotify-recsys-ecosystem).
- **Noël.** Sur le MPD, les playlists de Noël forment une communauté à part dans le graphe des morceaux (https://github.com/Morn-Thuta/mixtape), et « tis the season » suffit à un modèle de titre pour sortir Mariah Carey (https://github.com/logancostello/SpotifyMillionPlaylistDatasetChallenge). Que `popularity_rank` soit gonflé par la saison fin novembre est une hypothèse [?], à contrôler en dix minutes.
- **Date de sortie.** Sur Melon, on retire les morceaux sortis après la dernière mise à jour de la playlist (https://github.com/jjun0127/MelonRec). Nous n'avons aucune date : astuce inapplicable.

## 6. Jeux de données voisins : utiles malgré l'anonymisation ?

Nos identifiants sont anonymisés, mais `artist_name`, `song_title` et `album_title` sont en clair : seule une jointure par nom est possible. **Le règlement ne tranche pas l'usage de données externes : à faire valider par un mentor avant tout usage.**

| Jeu | Contenu | Noms en clair | Accès aujourd'hui | Apport possible |
|---|---|---|---|---|
| Spotify MPD | 1 M de playlists américaines, 2010-2017 | oui | retiré d'AIcrowd (https://www.aicrowd.com/challenges/spotify-million-playlist-dataset-challenge) ; copie Kaggle citée par un cours (https://github.com/giammabria/spotify-million-playlist-dataset-challenge) [?] | lien titre de playlist vers artistes, cooccurrences d'artistes ; catalogue ancien et américain |
| Melon | 148 826 playlists, 649 091 morceaux | oui, surtout coréens | plateforme fermée depuis février 2024, sur demande (https://mtg.github.io/melon-playlist-dataset/) | quasi nul pour un catalogue Deezer |
| AotM-2011 | 101 343 playlists, 1998-2011 | oui, via le Million Song Dataset | libre (https://brianmcfee.net/data/aotm2011.html) | trop ancien |
| 8tracks | playlists de passionnés | oui | jeu privé (https://link.springer.com/article/10.1007/s13735-019-00169-8) | aucun |
| LFM-2b (Last.fm) | 2 milliards d'écoutes | oui | retiré pour raison de licence (https://www.cp.jku.at/datasets/LFM-2b/) | aucun |
| Deezer Research | 700 à 900 M d'écoutes, 50 000 morceaux, embeddings | non, anonymisés | Zenodo (https://zenodo.org/records/13890194 ; https://zenodo.org/records/17154089 ; https://zenodo.org/records/5121674) | aucun sans table de correspondance |
| Reddit2Deezer | 190 000 conversations liées à des identifiants Deezer réels | oui | Hugging Face (https://arxiv.org/abs/2605.09120) | marginal : pas de playlists |

- Précédent : en 2018, la piste où les données externes étaient permises a fait légèrement moins bien que la piste fermée (https://arxiv.org/abs/1810.01520).
- Avis : n'y passer du temps que si un mentor dit oui et que le titre seul reste notre scénario le plus faible. Le seul apport crédible est un a priori « mot du titre vers artiste » tiré du MPD, borné aux artistes d'avant 2018 [?].
- ListenBrainz et Music4All n'ont pas été vérifiés faute de temps [?].

## 7. Défis Deezer précédents

- **Data Science Game 2017 (Kaggle, données Deezer)** : prédire si l'utilisateur écoute plus de 30 s le premier morceau proposé par Flow ; mesure AUC ; 47 jours (https://github.com/floridene/deezer_report). Tâche différente, leçons de méthode utiles :
  - Le test ne suivait pas la distribution de l'entraînement. Une équipe finaliste a rééchantillonné l'entraînement pour lui ressembler et gagné une vingtaine de places ; son auteur conseille aujourd'hui la **validation adverse**, un petit classifieur qui essaie de distinguer entraînement et test (https://maxhalford.github.io/blog/subsampling-1/).
  - Une équipe a mesuré 0,86 en validation au hasard et 0,64 au classement ; elle regrette de ne pas avoir validé comme le test était construit (http://lgmoneda.github.io/resources/presentations/DSG17%20Presentation.pdf).
  - Le classement privé a bougé : une équipe 5e en public a fini 14e (même source). Elle tirait des variables des mots « Remastered », « Live », « Remix », « Deluxe » dans les titres (même source).
- **HAMR à ISMIR 2018, dans les locaux de Deezer** : hackathon de recherche de deux jours, 50 personnes, prix au vote, sans classement chiffré (https://deezer.io/hamr-ismir2018-deezer-hq-598203e42982).
- **Hackathons internes de Deezer** : deux par an, jury de managers (https://deezer.io/hack-as-you-are-story-of-a-hackathon-at-deezer-10ae0b6199ae).
- Le hackathon en cours n'apparaît que comme annonce (https://francehackathons.com/en/events/deezer-hackathon). Aucun retour d'un défi Deezer à classement sur des playlists n'a été trouvé.

## Les 10 idées à essayer que les autres rapports n'auront pas

Classées par gain attendu / temps. Les durées et les gains sont des estimations [?] ; chaque idée se juge sur le banc local, par scénario.

1. **Validation adverse du banc (30 min).** Entraîner un classifieur à séparer nos playlists masquées du vrai `test-input` (nombre de morceaux, popularité des morceaux fournis, longueur du titre, part de morceaux inconnus de l'entraînement). S'il les distingue bien, rééchantillonner la validation. Tout le reste repose sur ce banc (https://maxhalford.github.io/blog/subsampling-1/).
2. **Titre pris au pied de la lettre (1 h, scénarios titre seul et titre + 1 morceau, 20 % du test).** Correspondance exacte sur titre normalisé, puis voisins de titre pondérés par softmax (https://github.com/Morn-Thuta/mixtape) ; si le titre est un nom d'artiste ou d'album du catalogue, ses morceaux les plus fréquents en tête (https://dl.acm.org/doi/pdf/10.1145/3267471.3267481).
3. **Règle album / artiste (45 min, scénarios à morceaux ordonnés).** Mesurer d'abord dans l'entraînement la part des playlists à un seul artiste ou un seul album, grâce aux colonnes `nb_distinct_artists` et `nb_distinct_albums`. Puis remonter le reste de l'album ou de l'artiste quand les derniers morceaux fournis en viennent (https://arxiv.org/abs/1808.04288).
4. **kNN de playlists à la Definitive Turtles (1 h).** Il manque à côté de notre kNN de morceaux ; reprendre le poids des morceaux rares, la puissance sur les similarités, le poids par position et des réglages par scénario (https://eprints.sztaki.hu/9560/1/Kelen_1_30347064_ny.pdf). Exposants de départ : α = 0,65 à 0,7 et β = 0 (https://github.com/jehunyoo/Melon-Playlist-Continuation).
5. **Mots du titre comme faux morceaux dans ce kNN (30 min après l'idée 4).** Un seul modèle pour les six scénarios (https://github.com/JunsolKim/kakao-arena-melon-ysocio13).
6. **Embeddings fournis : voisins par morceau, pas de moyenne (30 min).** Chercher les voisins de chaque morceau fourni puis additionner les scores, sur vecteurs centrés ; l'utiliser comme source de candidats pour les morceaux rares et comme variable du reclassement (https://dl.acm.org/doi/fullHtml/10.1145/3604915.3608837).
7. **Variables de reclassement tirées des praticiens (45 min).** Minimum, maximum, moyenne et médiane de la cooccurrence normalisée entre le candidat et les morceaux fournis (https://habr.com/ru/companies/avito/articles/439206/) ; même artiste ou même album que le dernier morceau fourni (https://github.com/logancostello/SpotifyMillionPlaylistDatasetChallenge) ; hétérogénéité d'artistes (https://ar5iv.labs.arxiv.org/html/2010.06233) ; `nb_favorites` des playlists voisines, sans source [?].
8. **Regrouper les doublons (45 min).** Clé = `artist_id` + titre nettoyé de « remaster », « version », « edit », « feat. ». Mesurer d'abord combien de morceaux cachés sont une variante d'un morceau fourni ; ensuite cumuler les cooccurrences par groupe et ne proposer qu'un identifiant par groupe, le plus fréquent [?].
9. **Ajouter les morceaux visibles du test à la matrice d'entraînement (10 min).** Avito calculait ses cooccurrences sur les parties visibles (https://habr.com/ru/companies/avito/articles/439206/). Gain faible attendu, coût nul, aucune fuite : ce sont des données d'entrée.
10. **Contrôle Noël et repli (10 min).** Regarder les 50 premiers morceaux par `popularity_rank`. S'ils sont saisonniers, remplir les listes incomplètes par fréquence en playlists d'entraînement, et vérifier que les titres « noël », « christmas », « xmas » sortent bien des morceaux de Noël [?].

Option écartée : les données externes par nom (§6), tant qu'un mentor n'a pas dit oui.

## Pièges

- **Entraîner un modèle de séquence à prédire « le morceau suivant ».** Le projet Segue a perdu contre le modèle sans ordre dès 2 morceaux fournis, parce que la note porte sur tous les morceaux cachés (https://github.com/jamesponwith/spotify-recsys-ecosystem). Cible à viser : l'ensemble des morceaux cachés.
- **SASRec sur portable.** 10,8 h d'entraînement sur une carte 4 Go, pour un Recall@50 de 0,125 contre 0,158 à la cooccurrence ; le mélange gagne 7 % (https://github.com/Morn-Thuta/mixtape). Hors budget tant que les idées 1 à 7 ne sont pas faites.
- **Le même dépôt a rendu « les k plus petits identifiants » à la place des « k premiers morceaux »**, parce qu'une matrice creuse range ses colonnes par identifiant (https://github.com/jamesponwith/spotify-recsys-ecosystem). Vérifier que notre banc garde l'ordre de la playlist.
- **Croire qu'un gain d'ordre se verra.** Mieux lire l'ordre remonte de bons morceaux sans en ajouter : R-precision et NDCG bougent peu, les clics beaucoup (même source). Notre NDCG@50 y sera un peu plus sensible, notre Recall@50 presque pas [?].
- **Surinvestir le titre quand 10 morceaux sont fournis** (50 % du test) : +0,0016 de NDCG@20 dans la seule mesure trouvée (https://github.com/keshtib07-ghost/ES-335-BeatX-Automatic-Playlist-Continuation).
- **Moyenner les embeddings fournis** pour représenter la playlist (§4).
- **Lire les scores étudiants comme des scores de défi.** logancostello ne retrouve pas la référence « populaires » officielle (0,0422 contre 0,0458) et le signale (https://github.com/logancostello/SpotifyMillionPlaylistDatasetChallenge).
- **Se fier au classement public.** Il porte sur une partie du test ; en 2017, une équipe 5e en public a fini 14e (http://lgmoneda.github.io/resources/presentations/DSG17%20Presentation.pdf).
- **Vérifier une idée sur AIcrowd** : l'évaluateur est retiré (§3).
- **Copier un gagnant de 2018 tel quel** : Avito demande plus de 200 Go de mémoire (https://habr.com/ru/companies/avito/articles/439206/).
