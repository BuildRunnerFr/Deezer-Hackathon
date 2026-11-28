# E2 · Playlists Deezer de Hugging Face (`LeData/media-metadata-deezer-playlists`)

Écrit le 28 nov. 2026 (session recherche, Opus). Décision à débloquer : ce jeu peut-il nourrir nos comptages « qui va avec qui » (cooccurrences, surtout pour la France) ?

## 1. Contrôle d'intégrité : seuil dépassé, arrêt, décision au propriétaire
**Verdict : 472 playlists de test sur 7 000 ont dans le jeu une playlist qui contient TOUS leurs morceaux visibles, dont 104 avec au moins 5 visibles et 57 avec au moins 10.** C'est plus que « quelques dizaines » : conformément à la consigne, je n'ai construit aucune source et je n'ai pas fait la mesure d'apport sur V (étape 6).

Ce que disent les chiffres, à lire avant de trancher :
- **Le test n'est pas plus « contenu » que notre propre entraînement.** Même calcul sur V (14 000 playlists tirées de l'entraînement, témoin) : les taux sont identiques, scénario par scénario.

| Morceaux visibles | Test : contenues / playlists | V (témoin) : contenues / playlists |
|---|---|---|
| 1 (titre + 1 morceau) | 368 / 682 (54,0 %) | 751 / 1 364 (55,1 %) |
| 5 | 47 / 710 (6,6 %) | 92 / 1 420 (6,5 %) |
| 10 | 56 / 4 222 (1,3 %) | 112 / 8 444 (1,3 %) |
| 25 (au hasard) | 1 / 684 | 1 / 1 368 |

  Avec un seul morceau visible, « contenue » ne veut rien dire (un tube figure dans des centaines de playlists). Le chiffre utile est celui des playlists d'au moins 5 visibles : 104 en test contre 205 en V, soit le même taux (1,5 %).
- **Les visibles sont exactement le début de la playlist du jeu** pour 6 playlists de test et 13 de V (même taux), et dans le même ordre pour 22 et 40.
- **Ce que le jeu « sait » des morceaux cachés** : sur les 205 playlists de V contenues (au moins 5 visibles), la meilleure playlist du jeu contient en moyenne 35 % (5 visibles) à 42 % (10 visibles) des morceaux cachés, et 74 % quand les visibles en sont le début. Par symétrie, c'est ce qu'il apporterait à environ 100 playlists de test (1,5 % du test).
- **Jumelles dans l'entraînement** (même titre normalisé et au moins 80 % des morceaux en commun des deux côtés) : 305 playlists du jeu (sur 16 439) ont une jumelle, soit 396 playlists d'entraînement sur 999 999. Avec le critère souple (80 % de la plus petite) : 570 playlists du jeu, 1 077 paires. Toutes les playlists du jeu ont été prises (il y en a moins que les 20 000 de l'échantillon prévu).

Lecture : le jeu ne contient pas une copie du test. Il contient des playlists publiques de Deezer (éditeurs, curateurs) que certaines playlists du défi recopient, dans l'entraînement comme dans le test. Cela contredit en partie l'idée que les playlists du défi sont absentes des jeux publics : environ 0,04 % de l'entraînement et 1,5 % du test recoupent une playlist publique. Comme V et le test se comportent pareil, un gain mesuré sur V serait une estimation honnête du gain sur le test.

**Décision au propriétaire :** (a) utiliser le jeu en connaissance de cause (environ 100 playlists de test touchées, gain mesurable sur V) ; (b) l'utiliser en retirant les playlists du jeu qui contiennent au moins 5 visibles d'une playlist à compléter (on ne garde que les comptages généraux) ; (c) ne pas l'utiliser. Recommandation : (b) si le règlement ou le staff laisse un doute, (a) sinon. Choix par défaut sans réponse : (c), rien n'est construit.

## 2. Le jeu
- Licence **CC0-1.0**, aucun compte exigé (`gated: false`). Mis en ligne le 27 juin 2026, modifié le 3 juil. 2026. Produit par le collecteur `metadatarr` (projet TigreGotico) à partir des pages publiques de Deezer. La provenance n'est décrite que par une ligne de la fiche.
- 2 fichiers parquet, 672 Mo en tout (empreintes SHA-256 conformes), téléchargés dans `data/externe/deezer_playlists_hf/` (ignoré par git).
- **16 732 lignes, 16 439 playlists distinctes** (293 doublons de `deezer_id`), **3 444 235 occurrences** de morceaux, 1 436 606 morceaux distincts (artiste, titre), 239 527 artistes, 833 721 albums. Une playlist compte 100 morceaux en médiane (206 en moyenne, 5 000 au plus). La liste est complète (11 listes tronquées seulement).
- Colonnes : `deezer_id` et `url` (vrais identifiants de playlist), `title`, `description`, `creator_name`, `creator_id`, `nb_tracks`, `duration_seconds`, `fans` (médiane 4), `creation_date`, `is_editorial` (toujours 0, inutilisable), `source_genre` (souvent « search:<mot> », la recherche qui a trouvé la playlist), `genres`, `source`, et `tracks`.
- Chaque morceau est une chaîne au format dictionnaire Python (décodée par `ast.literal_eval`, qui lit sans exécuter) : position, titre, artiste, `artist_id` et `album_id` (vrais identifiants Deezer), album, durée, `rank` (popularité Deezer). **Pas d'identifiant de morceau** : le rattachement passe donc par le texte.
- Dates de création : 2013 à 2026, dont 36 % en 2025-2026. Créateurs : 10 022 distincts. Les playlists d'éditeurs Deezer sont environ 1 600 (« … - Deezer … Editor »), et 1 844 sont « anonymous ». Les plus fréquents ensuite : Filtr France, Digster France.
- Marchés : pas de colonne. Estimation par notre classeur de marché (`marche_morceaux_V`, moyenne sur les morceaux rattachés, playlists d'au moins 5 rattachés) : en 7 114, fr 6 906, es 1 102, br 978, de 319. Cette estimation est grossière et penche sans doute vers fr, mais la part française est réelle (Filtr France, Digster France, éditeurs français).

## 3. Recouvrement avec nos morceaux
Clé : artiste + titre, en minuscules, sans accents ni ponctuation. Deuxième essai avec le titre sans parenthèses ni suffixe « - … ». Si plusieurs de nos morceaux ont la même clé (43 % des clés), on prend le plus fréquent.
- **Occurrences du jeu rattachées : 70,7 % en clé exacte, 79,4 % avec le titre court.** Morceaux distincts : 52,9 % et 62,4 %.
- Nos morceaux touchés : 814 722 sur 8 315 750 (9,8 %), mais ils portent **52,0 % de nos 66,9 M occurrences d'entraînement**. Seuls 834 sont absents de l'entraînement.
- Une playlist du jeu garde 84 morceaux rattachés en médiane.

## 4. Non fait, et suite si le propriétaire dit oui
- Étape 6 (apport des cooccurrences sur 2 000 playlists de V, part des cachés trouvés hors de `voisins`, global et France) : non lancée, à cause de l'arrêt. Elle prendrait environ 5 min et moins de 1 Go : index inverse morceau → playlists du jeu, 300 candidats limités aux morceaux de compte ≥ 1 dans `charger_generateurs()`, marché lu dans `types_playlist_V.parquet`.
- Pics mémoire mesurés : 1 043 Mo (décodage), 720 Mo (rattachement), 642 Mo (contrôle). Aucune réservation `lourd` n'a été nécessaire. Scripts et tables intermédiaires (tables de rattachement, fichiers de contenance) restent hors du dépôt, dans le dossier temporaire de la session.
