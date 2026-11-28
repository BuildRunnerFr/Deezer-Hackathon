# E2 · Playlists Deezer de Hugging Face (`LeData/media-metadata-deezer-playlists`)

Écrit le 28 nov. 2026 (session recherche, Opus), mis à jour après la décision d'Adem : **option (a), on utilise le jeu tel quel et on le dit au jury.** Deux sources de candidats en sortent, `hf_copie` et `hf_cooc`, écrites pour V, B, V2 et test.

## 1. Ce que les deux sources apportent sur V (14 000 playlists)
« Hors union » = part des morceaux cachés qu'une source trouve dans ses 300 candidats et qu'AUCUNE de nos 11 sources ne trouve dans les siennes (`voisins`, `jumeaux`, `titre`, `cooc`, `suites`, `artiste`, `album`, `deuxtours`, `vecteurs_propages`, `artiste_vote`, `titre_passe2`). Moyenne par playlist, comme `candidats.plafonds`.

| Groupe | Source | Score seule | Rappel à 300 | Cachés hors union | Union seule → union + source (rappel à 300) |
|---|---|---|---|---|---|
| Global (14 000) | hf_copie | 0,0639 | 0,1208 | **0,54 %** | 46,17 % → 46,70 % |
| | hf_cooc | 0,0622 | 0,1273 | **0,57 %** | 46,17 % → 46,74 % |
| | les deux | 0,0700 (fusion par rangs) | 0,1512 | **0,87 %** | 46,17 % → 47,04 % |
| France (5 587) | hf_copie | 0,0575 | 0,1078 | 0,51 % | 41,21 % → 41,72 % |
| | hf_cooc | 0,0552 | 0,1109 | 0,50 % | 41,21 % → 41,71 % |
| | les deux | 0,0621 | 0,1344 | **0,82 %** | 41,21 % → 42,03 % |
| Contenues (580) | hf_copie | 0,1922 | 0,3354 | 1,10 % | 61,51 % → 62,61 % |
| | hf_cooc | 0,1856 | 0,3327 | 1,02 % | 61,51 % → 62,53 % |
| | les deux | 0,2013 | 0,3688 | **1,44 %** | 61,51 % → 62,95 % |

- Repères : notre reclasseur fait 0,197 sur V, et les plus populaires 0,011. Chaque source seule reste loin derrière nos sources, mais elle ajoute 9 428 cachés nouveaux sur 1 004 509. Hors union par scénario (les deux sources) : 0,7 % (titre_1) à 1,1 % (10_morceaux), et 0,2 % pour titre_seul.
- La France n'en profite pas plus que le reste (0,82 % contre 0,87 %), alors qu'environ 40 % des playlists du jeu y sont classées françaises : le jeu ne comble pas notre point faible.
- « Contenues » : playlists d'au moins 5 visibles dont tous les visibles sont dans une même playlist du jeu. Une fois les versions homonymes regroupées, il y en a 580 sur 14 000 (4,1 %). Elles concentrent le gain, mais nos sources trouvent déjà 61,5 % de leurs cachés.
- Réglages choisis sur 3 000 playlists de V (score seule, rappel à 300) : `hf_cooc` = somme sur les visibles des cooccurrences, divisée par √(fréquence du candidat dans le jeu) et par √(longueur de la playlist du jeu) (0,0621 ; 0,1268). Diviser par la fréquence entière effondre la source (0,0119), et ne pas normaliser donne 0,0599. `hf_copie` : portée de position D = 20 (0,0645, contre 0,0635 à D = 5 et 0,0629 à D = 100).
- Moitiés de V : 0,0654 / 0,0624 (hf_copie), 0,0624 / 0,0619 (hf_cooc). Le résultat est stable.

## 2. Comment les sources sont faites
- **Rattachement** : artiste + titre en minuscules, sans accents ni ponctuation, puis titre sans parenthèses en second essai. On obtient 829 186 groupes d'homonymes, et 79,3 % des positions du jeu sont rattachées. La version proposée dans un groupe est la plus fréquente **dans la vue de la découpe** (pas dans tout l'entraînement), donc sans fuite en validation. Seuls des morceaux de compte ≥ 1 dans la vue sont proposés, ce que contrôle `controler_vue` à l'écriture.
- **hf_copie** : playlists du jeu qui partagent au moins 3 visibles (ou 60 % des visibles s'il y en a moins de 5) ; 200 au plus, les plus recouvrantes d'abord. Quand les visibles forment le début de la playlist du jeu (dernier visible au plus 2 places après le nombre de visibles), les morceaux qui suivent passent en tête (+1 000), avec le score recouvrement × 1/(1 + écart/20). Les autres morceaux ont le score recouvrement × 1/(1 + distance au visible le plus proche/20). Scénario titre_seul : playlists du jeu au titre normalisé identique.
- **hf_cooc** : index inverse morceau → playlists du jeu (16 439 playlists dédoublonnées, 2,61 M occurrences).
- Fichiers (`C:\Users\Adem\deezer-cache\candidats\<découpe>\hf_copie|hf_cooc.parquet` et leur `.json` de réglages). Lignes et playlists servies (copie / cooc) : V 2 811 459 / 3 466 095 (9 784 et 11 739 servies sur 14 000) ; test 1 420 343 / 1 739 162 (4 940 et 5 889 sur 7 000) ; B 12 136 600 / 14 833 965 (42 175 et 50 147 sur 60 000) ; V2 1 425 083 / 1 733 807 (4 934 et 5 867 sur 7 000).

## 3. Contrôle d'intégrité (fait avant la décision)
- 472 playlists de test sur 7 000 ont une playlist du jeu qui contient tous leurs visibles : 104 avec au moins 5 visibles, 57 avec au moins 10. **Le taux est le même sur V**, tirée de notre entraînement (5 visibles : 6,6 % contre 6,5 % ; 10 : 1,3 % contre 1,3 %). Le jeu ne contient donc pas une copie du test, mais des playlists publiques que certaines playlists du défi recopient, dans l'entraînement comme dans le test. Un gain mesuré sur V est donc une estimation honnête du gain sur le test.
- Jumelles (même titre et au moins 80 % de morceaux en commun des deux côtés) : 305 playlists du jeu ont une jumelle, soit 396 playlists d'entraînement sur 999 999.
- À dire au jury : nous utilisons un jeu public CC0 de playlists Deezer collecté en 2026, qui recoupe environ 1,5 % des playlists du test.

## 4. Le jeu
- Licence CC0-1.0, sans compte. Mis en ligne le 27 juin 2026 par le collecteur `metadatarr` (TigreGotico), depuis les pages publiques de Deezer. Deux parquet, 672 Mo, dans `data/externe/deezer_playlists_hf/` (ignoré par git).
- 16 439 playlists distinctes (16 732 lignes), 3,44 M occurrences, 1,44 M morceaux, 239 527 artistes ; 100 morceaux par playlist en médiane. Les playlists ont été créées de 2013 à 2026, dont 36 % en 2025-2026. Environ 1 600 viennent d'éditeurs Deezer, et on y trouve aussi Filtr France et Digster France.
- Colonnes : `deezer_id`, `title`, `description`, `creator_name`, `fans`, `nb_tracks`, `creation_date`, `source_genre` (« search:<mot> »), `genres`, `tracks`. Un morceau = titre, artiste, `artist_id`, album, `album_id`, durée, `rank`, mais **aucun identifiant de morceau**.
- Recouvrement : 79,4 % des occurrences du jeu se rattachent à nos morceaux, qui portent 52,0 % de nos occurrences d'entraînement.

## 5. Exécution
- Contrôle des 8 fichiers par `candidats.lire` : types conformes, tri par playlist puis rang, rang ≤ 300, 0 doublon, 0 visible, scores finis, nombre de lignes égal au `.json`. Le contrôle « compte ≥ 1 dans la vue » est fait à l'écriture (`controler_vue`).
- Durées : V et test 7,5 min ; B (par blocs de 10 000, chaque bloc ajouté au parquet aussitôt) et V2 24 min, sur une machine partagée.
- **Pics mémoire, à signaler** : le comptage de la vue du test (1 223 Mo) et la mesure sur V (1 370 Mo) ont dépassé 1,2 Go sans réservation, à cause des fichiers projetés en mémoire. Corrigé pour B et V2 par une lecture en morceaux (pic 882 Mo). En revanche, la vérification finale de B a monté à 3,5 Go (contrôle des doublons sur 15 M lignes d'un coup) : à faire par blocs la prochaine fois. Les deux places `lourd` étaient prises par d'autres sessions. Les scripts restent hors du dépôt, dans le dossier temporaire de la session.
- Prochaine étape possible, non faite : ajouter `hf_copie` et `hf_cooc` aux sources du reclasseur et mesurer le gain sur V. Le plafond est de +0,9 point de rappel à 300.
