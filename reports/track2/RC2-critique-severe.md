# RC2 : critique sévère de la chaîne du track 2 (validation contre vrai test)

Relecture indépendante, 28 nov. 19:20-19:50. Lecture seule sur le code. Scripts et sorties : `data/_scratch/rc2/s1` à `s8` (`*_sortie.txt`). Modèle relu : `arbitre-d12` (record 0,2009 sur V), fichier `1838-arbitre-d12r.csv`.

**Verdict en une phrase : je n'ai trouvé aucun écart qui coûte plus de 0,001.** Le masquage imite le test sur les sept points mesurés, le score local est le score officiel à 8 décimales, le fichier passe le validateur officiel. Un seul défaut réel, petit : une fuite par les ex æquo.

## Défauts trouvés, classés par points en jeu

### 1. Fuite par les ex æquo : V surestime d'environ 0,0003 (mesuré)
Image : quand deux candidats ont exactement le même score, on les départage par leur numéro interne. Or ce numéro (`track_idx`) est le rang de fréquence dans le train COMPLET, cachés de B, V et V2 compris (`cache.py:860`). En validation, un morceau caché de la playlist a donc un numéro plus petit que ses ex æquo, et passe devant. Au test, ce numéro ne dit rien des cachés.
- Où : `candidats.normaliser` (`candidats.py:232`, tri `score` puis `track_idx`), `creux.triplets_tries` (`creux.py:67`), `groupes._tete` (`groupes.py:75`, coupe des 100 morceaux par groupe), `candidats._classer` et `fusionner` (l. 350, 406), `table.garder_tete` (`table.py:44`, rang « ordinal »).
- Preuve (`s3_egalites.py`, 12 sources de V) : 6 à 91 % des lignes sont dans un groupe d'ex æquo (`vecteurs_propages` 0,908, `deuxtours` 0,729, `jumeaux` 0,472). Dans ces groupes, un candidat dont le compte est le même dans le train complet et dans la vue (aucune occurrence cachée retirée) n'est **jamais** caché : 0,0000 pour les 12 sources, contre 1,8 à 14,7 % sinon. Le premier d'un groupe est caché 1,3 à 2,7 fois plus souvent que les suivants (`album` 0,032 contre 0,015 ; `cooc` 0,053 contre 0,024).
- Effet sur le record (`s4_rangs_justes.py`) : même modèle d12, mêmes candidats, rangs des ex æquo redistribués comme au test (fréquence dans la vue, puis hasard) : **−0,0005 [−0,0009 ; −0,0002]** sur les 1 500 premières playlists du fichier (les plus courtes), **−0,0001 [−0,0001 ; 0,0000]** sur 1 500 du milieu et de la fin. Soit environ −0,0003 sur tout V. Source seule : −0,0008 au plus (`cooc`).
- Non mesuré : l'effet sur les coupes (300 par source, 100 par groupe), qui choisissent aussi par le numéro. Probablement du même ordre.
- Correction proposée : départager par (score, compte dans la vue, empreinte fixe du morceau) au lieu de `track_idx`. **À ne pas faire avant le dépôt final** : il faudrait réécrire toutes les sources et les tables pour gagner au plus +0,0005 au test. À retenir : retirer 0,0003 aux gains locaux, surtout pour les sources pleines d'ex æquo (`deuxtours`, `vecteurs_propages`).

### 2. Hypothèse fausse : « la vue plus petite de B et V décale `freq` et coûte au test »
- Fait : la vue commune a 61,1 M d'occurrences, le train complet 66,9 M (−8,7 %) ; `freq` moyenne des candidats en général plus haute au test, de +0,03 à +0,18 selon la source et le scénario (`s8`).
- Mesure (`s4f_freq.py`) : on donne à V les comptes qu'aurait le test (train complet moins la seule playlist) ; le modèle d12 fait **+0,0003 [+0,0001 ; +0,0006]**, pas moins. Le décalage de `freq` ne coûte rien.
- Conséquence : les plis B2 (vue de pli) ne servent pas à corriger ce décalage ; leur seule valeur est d'apporter plus de playlists d'apprentissage (doubler B a rapporté +0,0011, état Arbitre). Les variables de cooccurrence (`co_*`) n'ont pas été testées ainsi.

### 3. Signal faible écarté : la longueur minimale de 20 est la bonne
Le premier dixième du test (scénarios à 10 graines) semblait plus varié que V (4,19 albums distincts contre 3,99). Mesuré à structure égale (`s7_regle.py`, playlists à 10 graines seules) : test 3,96 (erreur type 0,13) ; B avec L ≥ 20 : 3,87 ; L ≥ 25 : 3,78 ; L ≥ 35 : 3,64. La règle actuelle est la plus proche. Rien à changer.

## Ce que j'ai vérifié et trouvé juste (mesures)
- **Score** (`s1_score.py`) : prédictions V de d12 notées par `evaluate.py` officiel, `banc.score` et `comparer.noter` : 0,20087739 partout (NDCG 0,2455667, Recall 0,16994927). Aucune case vide, aucun doublon, aucun visible.
- **Fichier de dépôt** (`s5_depot.py`) : `1838-arbitre-d12r.csv` passe la fonction `predictions()` du script officiel (7 000 playlists, 50 morceaux distincts, aucune graine) ; identique aux entiers `pred_test_arbitre-d12r` (1 000 playlists contrôlées).
- **Scénarios du test** : 702 / 682 / 710 / 722 / 3 500 / 684, identiques au règlement ; aucune liste de graines avec doublon.
- **« Premiers morceaux » = premiers dans l'ordre** (`s2_masque.py`) : graines consécutives du même album 0,172 à 0,180 au test, 0,173 à 0,180 sur V ; popularité des graines selon la position (positions 1, 2, 5, 10) : test 4,93 / 4,84 / 4,71 / 4,56, V 4,95 / 4,92 / 4,74 / 4,59.
- **« 25 au hasard » livrés dans l'ordre de la playlist** : même album entre graines voisines 0,112 au test, 0,109 sur V trié, 0,028 sur V mélangé. `hasard_trie=True` est juste ; les cachés sont tout le reste (`masquage.py:121-129`).
- **Qui est éligible** : quantiles de la place dans le fichier par scénario proches (ex. 25 au hasard, médiane 0,589 test contre 0,592 V) ; diversité des graines par dixième proche pour les quatre scénarios à graines (ex. 25 au hasard, dernier dixième 24,26 contre 24,14).
- **Graines vues dans aucune autre playlist** : 5,2 à 6,7 % au test, 5,1 à 6,6 % sur V et B. Même population.
- **Titres** : déjà en minuscules partout (0 % de majuscules au test comme dans le train) ; titre présent ailleurs dans le train 0,961 au test contre 0,965 sur V ; caractères non ASCII 0,134 contre 0,130. Aucune normalisation cachée.
- **Versions d'une même œuvre dans les 50** : 3,61 % des places au test, 3,62 % sur V ; sur V ces places touchent un caché 12,1 % du temps (moyenne 18,5 %) : elles valent mieux que les remplaçantes, ce qui confirme le −0,0014 mesuré par l'Arbitre en les retirant.
- **Sources produites pareil pour V et le test** (`s8`) : par scénario, même part de playlists servies, même longueur de liste, même part commune avec `voisins` (ex. `deuxtours` 0,42 / 0,43 en titre + 10) pour les 14 sources.
- **Aucune source calculée sur une vue qui contient les cachés** (`s6`) : aucun candidat de compte 0, et la part de cachés monte avec le compte pour toutes les sources (compte 1 : 0,2 à 2,9 % ; compte > 20 : 4,2 à 7,0 %).
- **Récence** : la correction `recence_commune` (une seule colonne pour tous les jeux) est juste, voir l'état Socle.

## Ce que je n'ai pas pu vérifier
- Que les cachés du test soient tout le reste de la playlist (invisible de notre côté). Tous les indices indirects collent.
- L'effet des ex æquo sur les coupes à 300 et à 100 par groupe, et le décalage des variables `co_*` entre vue commune et train complet.

## Recommandation
Arrêter de chercher des fuites dans la validation : il reste moins de 0,001 à y prendre. Le temps restant vaut plus sur ce qui a déjà payé, à savoir plus de playlists d'apprentissage (+0,0011 par doublement de B) et l'ajout de V au dernier entraînement.
