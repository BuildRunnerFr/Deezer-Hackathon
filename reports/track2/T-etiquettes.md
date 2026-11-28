# T · La carte des étiquettes (titres de playlists)

Session « Étiquettes et familles », 28 nov. 2026. Tous les chiffres sont mesurés sur les 7 partitions d'entraînement (1 000 000 playlists) et le fichier de test, sauf mention contraire. Code : `track2/src/banc/titres/`. Détail des essais : `data/_journal/experiences.jsonl` (session `titres`).

## En une image
Un titre de playlist est une étiquette collée sur une boîte. 96 % des boîtes du test portent une étiquette qu'on a déjà vue sur d'autres boîtes : on ouvre celles-là et on propose ce qu'elles ont en commun. Le travail consiste à (1) reconnaître que « Soirée !!! », « soiree » et « soirées » sont la même étiquette, sans confondre « eletro » (brésilien) et « electro » (français) ; (2) savoir quoi faire quand l'étiquette est rare ou inconnue.

Mots utilisés : **étiquette** = un titre après nettoyage ; **famille** = des étiquettes fusionnées parce que leurs playlists contiennent les mêmes morceaux ; **jumeau** = une playlist d'entraînement qui porte la même étiquette ; **V** = les 14 000 playlists de validation de `t2-socle`, masquées comme le test.

## 1. Les titres en chiffres

| Mesure | Valeur |
|---|---|
| Playlists d'entraînement | 1 000 000 (toutes titrées, toutes en minuscules) |
| Titres distincts, bruts | 100 242 |
| Étiquettes après nettoyage | 95 056 |
| Titres d'un mot / deux mots / trois / quatre et plus | 59,4 % / 31,0 % / 7,7 % / 1,9 % |
| Longueur : médiane, 9ᵉ décile, maximum | 8, 15, 52 caractères |
| Écriture (part des playlists) | latine 96,05 % ; chiffres seuls 1,87 % ; signes ou emojis seuls 1,70 % ; cyrillique 0,23 % ; arabe 0,14 % ; autres 0,02 % |

Peu de titres couvrent beaucoup de playlists :

| Les N titres les plus fréquents | 10 | 50 | 100 | 300 | 1 000 | 3 000 | 10 000 | 20 000 | 50 000 |
|---|---|---|---|---|---|---|---|---|---|
| Part des playlists (titres bruts) | 6,9 % | 16,4 % | 22,4 % | 33,6 % | 47,2 % | 60,2 % | 75,4 % | 84,0 % | 94,1 % |
| Part des playlists (étiquettes nettoyées) | 7,1 % | n. m. | 23,4 % | 35,1 % | 48,7 % | 61,8 % | 76,8 % | 85,2 % | 94,9 % |

La traîne est longue : 41 606 titres n'apparaissent qu'une fois (4,2 % des playlists), 32 629 de 2 à 4 fois (8,7 %), 19 521 de 5 à 19 fois (17,3 %), 5 323 de 20 à 99 fois (21,0 %), 1 068 de 100 à 999 fois (27,0 %), 95 plus de 1 000 fois (21,9 %).

### Les titres du test ont-ils un jumeau ?
5 568 playlists du test ont un titre (3 474 titres distincts).

| Scénario | Playlists | Jumeau exact | 3 jumeaux ou plus | 10 ou plus | Après nettoyage : 1 ou plus | 3 ou plus | 10 ou plus | 100 ou plus |
|---|---|---|---|---|---|---|---|---|
| Titre seul | 702 | 96,7 % | 87,9 % | 76,8 % | 97,0 % | 89,0 % | 78,5 % | 48,4 % |
| Titre + 1 morceau | 682 | 95,6 % | 89,4 % | 76,2 % | 95,9 % | 90,0 % | 77,7 % | 53,7 % |
| Titre + 10 morceaux | 3 500 | 95,9 % | 90,1 % | 77,4 % | 95,9 % | 90,7 % | 78,6 % | 50,5 % |
| Titre + 25 au hasard | 684 | 96,9 % | 92,5 % | 80,6 % | 97,2 % | 92,7 % | 81,6 % | 54,1 % |
| Ensemble | 5 568 | 96,1 % | 90,1 % | 77,6 % | 96,2 % | 90,7 % | 78,9 % | 51,0 % |

Lecture : le nettoyage ne crée presque pas de jumeau (+0,1 point), il grossit les petites familles (+1,3 point de titres à 10 jumeaux ou plus). Il reste 211 playlists du test sans aucun jumeau (3,8 %) : des noms propres (un artiste, un album, un festival), des titres composés (« nom d'artiste + best of », « rap + pays ») et des fautes. Pour celles-là, la source cherche les étiquettes à l'écriture voisine (§ 4).

Réponse à la question 5 du plan d'attaque : au-dessus de 80 %, **compter suffit**. L'encodeur de phrases et l'essaim LLM ne peuvent jouer que sur 3,8 % des playlists titrées.

## 2. Les 300 titres les plus fréquents, classés à la main
Ils couvrent 33,5 % des playlists. Classement fait à la main, titre par titre (fichier `titres/amorce_types_top300.csv` dans le cache, hors git).

| Type | Titres | Part des playlists | Exemples |
|---|---|---|---|
| Genre | 96 | 15,9 % | rock, rap, funk, sertanejo, salsa |
| Usage ou moment | 50 | 4,7 % | soirée, sport, voiture, mariage, dodo |
| Sans signal | 36 | 3,3 % | divers, mix, nouvelle playlist, ❤️, « .. » |
| Époque | 35 | 3,0 % | old school, 2020, année 80, antigas |
| Humeur | 22 | 2,4 % | chill, love, relax, sad, zen |
| Sous-genre ou scène | 29 | 1,9 % | rap us, rap fr, rock nacional, modão |
| Pays ou langue | 18 | 1,1 % | internacional, us, español, français |
| Événement | 10 | 0,9 % | christmas, noël, halloween, carnaval |
| Univers ou bande originale | 4 | 0,4 % | disney, anime, film |
| Artiste, personnel ou prénom | 0 | 0 % | absents du haut du classement : ils sont dans la traîne |

J'ai ajouté le type « pays ou langue », absent de la liste de départ : il pèse 1,1 % et se comporte comme un marché, pas comme un genre.

## 3. Le nettoyage, règle par règle
`normaliser.canonique` applique des règles sûres ; `normaliser.CLES` propose des rapprochements plus risqués, qui ne deviennent une fusion que si les données l'acceptent.

### Niveau 1 : la forme canonique (appliquée à tous les titres)
| Règle | Titres bruts touchés | Playlists | Exemples |
|---|---|---|---|
| Accents des lettres latines | 9 027 | 102 100 | soirée → soiree, forró → forro |
| Ponctuation, apostrophes, tirets | 2 911 | 18 299 | 80's → 80s, k-pop → k pop, rock. → rock |
| Écriture Unicode, caractères invisibles | 58 | 3 683 | ❤️ → ❤ (sélecteur de variante retiré) |
| Lettres étirées (3 ou plus → 2) | 139 | 1 817 | coool → cool, aaaaa → aa |
| Signes répétés (titre sans lettre) | 19 | 1 139 | « .. » → « . », ??? → ? |
| `<3` → ❤ | 1 | 975 | rejoint les 1 976 « ❤️ » |
| Titre épelé | 42 | 581 | r.a.p → rap, c h i l l → chill |
| Emoji collé à du texte | 80 | 420 | voiture 🚗 → voiture |

Bilan : 100 242 titres bruts → 95 056 étiquettes ; 5 186 titres bruts absorbés par une forme déjà existante ; 4 498 étiquettes réunissent au moins deux écritures. Les lettres non latines sont gardées telles quelles (testé : cyrillique, arabe, coréen, grec, hindi ne deviennent jamais une chaîne vide).

Trois défauts trouvés en relisant les exemples, corrigés et testés : « coool » devenait « col », « $uicideboy$ » perdait ses « s », et le tri des signes transformait le drapeau 🇺🇸 en un autre drapeau.

### Niveau 2 : les fusions, jugées sur les morceaux
Pour chaque paire candidate (petite étiquette → grande étiquette de même clé), `familles.verifier_fusions` mesure un **rapport de ressemblance** : la ressemblance entre les morceaux de la petite et ceux de la grande, divisée par la ressemblance entre un tirage de la grande (de même taille que la petite) et le reste de la grande. 1 = la petite se comporte comme un morceau de la grande ; 0 = rien à voir. Fusion si le rapport atteint 0,6.

Sur tout l'entraînement (28 977 paires, 14 s) :

| Règle | Paires proposées | Acceptées | Playlists déplacées | Rapport médian | Acceptées dès 10 playlists | Exemple accepté | Exemple refusé |
|---|---|---|---|---|---|---|---|
| Mots vides (« playlist », « musique », « my »…) | 9 294 | 5 453 | 47 383 | 0,92 | 86 à 94 % | love songs → love ; musique classique → classique | gospel music → gospel (0,47 : gospel américain contre gospel brésilien) |
| Pluriel | 4 740 | 2 635 | 38 059 | 0,98 | 88 % | cumbia ↔ cumbias ; soirees → soiree | novas → nova (0,17) ; nino → ninos (0,03) |
| Ordre des mots | 4 161 | 1 981 | 11 688 | 0,96 | 84 à 100 % | rock pop → pop rock | samba de roda → roda de samba (0,42) |
| Espaces | 2 831 | 1 470 | 14 026 | 0,92 | 87 à 97 % | hiphop → hip hop ; k pop → kpop | hard core → hardcore (0,41) |
| Lettres doublées | 1 904 | 929 | 6 474 | 0,82 | 72 à 82 % | regaeton → reggaeton | classicos → clasicos (0,33 : portugais contre espagnol) |
| Faute de frappe (une lettre) | 5 791 | 2 796 | 11 289 | 0,57 | 63 à 68 % | raggae → reggae ; reggea → reggae | eletro → electro (0,29) ; rap br → rap fr (0,00) ; antiguas → antigas (0,07) ; annee 70 → annee 80 (0,24) |
| Décennies | 252 | 150 | 7 862 | 0,72 | 79 à 82 % | annee 80, annees 80, 80 → 80s | anos 60 → 60s (0,33 : les années 60 brésiliennes ne sont pas les françaises) |
| **Témoin : paires tirées au hasard** | 1 500 | 65 (4,3 %) | | 0,00 | | | |

Ce que la mesure apprend :
- Le garde-fou fonctionne : 4 % de paires au hasard passent, contre 82 à 97 % des paires proposées par les règles sûres dès 10 playlists.
- **La langue coupe les familles.** Presque tous les refus instructifs opposent deux marchés : « eletro » (Brésil) et « electro » (France), « antiguas » (espagnol) et « antigas » (portugais), « gospel music » et « gospel ». Une règle d'écriture seule aurait fusionné à tort.
- Sous 3 playlists, la mesure est bruitée (54 à 57 % d'acceptées) : une petite étiquette refusée reste seule, et ce sont alors les étiquettes voisines de la source qui la complètent.

Chaque paire jugée est gardée (acceptée ou refusée, avec son rapport) dans `titres/fusions_V.parquet` : c'est le journal de la grille.

## 4. La source « titre » : mesures sur V
Une seule formule fait la cascade (`source.py`). Pour un titre de famille f (n playlists) :

`score(morceau) = [ compte dans la famille + kappa × attendu ] / (n + kappa)`

où « attendu » mélange les étiquettes à l'écriture voisine (bouts de 3 et 4 lettres et mots en commun, pondérés par leur rareté) et la popularité générale. Grande famille : le comptage décide. Petite famille : les voisines complètent. Titre inconnu : voisines seules. Ni famille ni voisine : morceaux populaires.

Score officiel de la source seule sur V (14 000 playlists masquées comme le test ; le repli complète à 50 avec les morceaux populaires). Entre parenthèses : les deux moitiés de V.

| Essai (journalisé, attendu écrit avant) | Titre seul (1 404) | Titre + 1 (1 364) | Titre + 10 (7 000) | Titre + 25 (1 368) | Décision |
|---|---|---|---|---|---|
| Morceaux populaires | 0,0126 | 0,0130 | 0,0109 | 0,0122 | référence |
| Base (kappa 8) | 0,0994 (0,0997 / 0,0990) | 0,0984 (0,0992 / 0,0976) | 0,0817 | 0,0851 | ×8 sur la référence |
| kappa 2 | 0,1003 (0,1002 / 0,1003) | 0,0998 (0,1013 / 0,0982) | 0,0827 | 0,0851 | gardé (+0,001, même sens partout, sous le seuil de +0,002) |
| kappa 0,5 | 0,1003 | 0,0998 | 0,0829 | 0,0853 | égal à kappa 2 |
| kappa 2 + fusions au seuil 0,6 | 0,1004 (0,0994 / 0,1014) | 0,1011 (0,1024 / 0,0998) | 0,0838 (0,0853 / 0,0824) | 0,0873 (0,0878 / 0,0868) | **gardé** : +0,001 à +0,002 dès qu'il y a des morceaux, rien en titre seul |
| Fusions au seuil 0,4 | 0,1004 | 0,1010 | 0,0839 | 0,0877 | égal : le seuil compte peu |
| Fusions au seuil 0,8 | 0,1005 | 0,1014 | 0,0838 | 0,0878 | égal |
| Pénaliser les morceaux populaires (exposant 0,1) | 0,0919 (0,0930 / 0,0908) | 0,0931 | 0,0768 | 0,0796 | **rejeté** : −0,008 |
| Pousser les morceaux populaires (exposant −0,1) | 0,1002 | 0,0996 | 0,0823 | 0,0848 | égal : le comptage brut suffit |
| Part des voisines 0,9 au lieu de 0,7 | 0,1002 | 0,0998 | 0,0827 | 0,0851 | égal |
| Sans étiquettes voisines | 0,0987 (0,0988 / 0,0985) | 0,0972 (0,0996 / 0,0947) | 0,0805 | 0,0817 | les voisines sont **adoptées** : +0,002 à +0,003 sur les deux moitiés |

Rappel sur 300 candidats de la source seule : 0,19 (titre seul), 0,20 (titre + 1), 0,18 (titre + 10 et + 25).

Ce que ces mesures disent :
- Le titre vaut 0,10 à lui seul, huit fois les morceaux populaires. Sur « titre + 1 », il fait jeu égal avec la meilleure source par morceau de `t2-candidats` à 14:20 (« même début », 0,090) : les deux sont à mélanger.
- Le rapport C conseillait de ne pas pénaliser les morceaux populaires en titre seul : confirmé chez nous (−0,008).
- Les fusions pèsent peu parce que les étiquettes voisines font déjà le même travail pour les petites familles, sans décision irréversible.

### Où la source est forte, où elle est faible (V, tous scénarios titrés, kappa 2)
| Type (300 titres classés à la main) | Playlists | Source titre | Populaires |
|---|---|---|---|
| Univers ou bande originale | 39 | 0,165 | 0,001 |
| Sous-genre ou scène | 259 | 0,109 | 0,005 |
| Événement | 116 | 0,107 | 0,024 |
| Genre | 1 810 | 0,090 | 0,007 |
| Pays ou langue | 151 | 0,082 | 0,016 |
| Époque | 387 | 0,063 | 0,017 |
| Usage ou moment | 552 | 0,060 | 0,033 |
| Humeur | 280 | 0,041 | 0,012 |
| Sans signal | 401 | 0,023 | 0,015 |
| Hors des 300 titres | 7 141 | 0,094 | 0,011 |

| Taille de la famille (entraînement entier) | Playlists | Source titre | Populaires |
|---|---|---|---|
| 1 à 2 | 721 | 0,066 | 0,009 |
| 3 à 9 | 1 376 | 0,113 | 0,009 |
| 10 à 29 | 1 510 | 0,104 | 0,011 |
| 30 à 99 | 1 723 | 0,093 | 0,011 |
| 100 à 999 | 3 076 | 0,078 | 0,013 |
| 1 000 et plus | 2 730 | 0,078 | 0,013 |

- **Les petites familles sont les plus précises** (0,10 à 0,11 entre 3 et 30 playlists) : un titre rare désigne un artiste, un album, un univers. Les grandes familles (« rock », « soirée ») plafonnent à 0,078 : leurs 50 morceaux les plus fréquents ne couvrent qu'une petite part de chaque playlist.
- **« Sans signal » ne veut pas dire « sans information »** : la famille de « divers » ou de « ❤ » fait 0,023 contre 0,015 pour la popularité générale, parce qu'un titre vide reste écrit dans une langue, donc dans un marché. Décision : pas de repli direct vers la popularité pour ces étiquettes, la famille sert de « popularité du marché ».

## 5. Le marché : une même étiquette, plusieurs catalogues
**Méthode** (`marche.py`, aucune métadonnée nécessaire) : 148 étiquettes dont la langue ne laisse aucun doute servent de graines (« soirée », « sertanejo », « corridos », « schlager », « country »…). Chaque morceau reçoit la répartition des marchés des playlists-graines qui le contiennent ; chaque playlist prend le marché majoritaire de ses morceaux ; un second tour repart de toutes les playlists ainsi classées. Cinq blocs : France, Brésil, monde hispanique, Allemagne, anglophone (ce dernier sert aussi de fourre-tout international).

**Mesure** (vue de validation) : la moitié des graines classe l'autre moitié, par étiquettes entières.

| Marché | Playlists-graines | Retrouvées (2 tours) |
|---|---|---|
| France | 55 989 | 89,9 % |
| Brésil | 35 166 | 86,5 % |
| Hispanique | 31 639 | 87,3 % |
| Allemagne | 3 829 | 74,5 % |
| Anglophone | 17 754 | 56,2 % |
| Ensemble | 144 377 | 84,0 % (83,6 % avec un seul tour) |

Avec toutes les graines : France 40 % des playlists, anglophone 28 %, Brésil 16 %, hispanique 12 %, Allemagne 4 % ; 84 % des playlists ont un marché majoritaire à plus de 50 %. Le bloc anglophone est le moins net : « workout » ou « running » se portent partout.

**Une étiquette fréquente se coupe-t-elle par marché ?** Même rapport de ressemblance qu'au § 3, entre les playlists de l'étiquette dans ses deux premiers marchés (1 = mêmes morceaux) :

| Étiquette | Marché 1 (playlists) | Marché 2 (playlists) | Ressemblance |
|---|---|---|---|
| funk | Brésil (5 763) | France (1 387) | 0,00 |
| trap | Brésil (781) | hispanique (727) | 0,01 |
| rap | France (4 546) | Brésil (2 122) | 0,02 |
| gospel | Brésil (4 038) | anglophone (1 433) | 0,04 |
| house | France (1 581) | anglophone (216) | 0,09 |
| disney | France (1 502) | anglophone (346) | 0,10 |
| reggae | France (3 616) | Brésil (1 034) | 0,12 |
| rock | anglophone (7 477) | France (1 932) | 0,28 |
| hip hop | anglophone (1 172) | France (766) | 0,30 |
| pop | France (985) | anglophone (816) | 0,38 |
| jazz | France (2 515) | anglophone (314) | 0,45 |
| chill | France (2 342) | anglophone (2 028) | 0,47 |
| love | France (891) | anglophone (747) | 0,54 |

**Décision : oui, on coupe.** Aucune des 20 étiquettes testées n'atteint le seuil de fusion de 0,6 entre ses deux marchés ; « funk » ou « rap » sont deux catalogues sans rapport. Mais on ne peut couper que si l'on connaît le marché de la playlist à compléter : il se lit dans ses morceaux visibles. La source compte donc dans les seules playlists de la famille qui sont du même marché dès qu'il y a au moins un morceau visible (la famille entière reste en complément), et garde le mélange des marchés en « titre seul ».

| Essai sur V (moitiés entre parenthèses) | Titre seul | Titre + 1 | Titre + 10 | Titre + 25 |
|---|---|---|---|---|
| Sans marché (kappa 2, fusions 0,6) | 0,1004 | 0,1011 (0,1024 / 0,0998) | 0,0838 (0,0853 / 0,0824) | 0,0873 (0,0878 / 0,0868) |
| **Avec marché** (complément de 5 playlists) | 0,1004 | 0,1026 (0,1047 / 0,1005) | **0,0881** (0,0901 / 0,0862) | **0,0918** (0,0930 / 0,0906) |
| Complément de 1 / de 20 playlists | 0,1004 | 0,1024 / 0,1034 | 0,0881 / 0,0882 | 0,0920 / 0,0915 |
| Marché accepté dès 35 % de confiance (au lieu de 50 %) | 0,1004 | 0,1013 | 0,0871 | 0,0902 |

Adopté : +0,004 sur « titre + 10 » et « titre + 25 », +0,0015 sur « titre + 1 », même sens sur les deux moitiés. Un marché mal assuré fait perdre : on garde le seuil de 50 %.

## 6. L'apport de la source titre dans l'union (V)
Sources de `t2-candidats` relues telles qu'écrites à 14:54 : `voisins` (playlists jumelles + mots du titre) et `jumeaux` (même début).

Rappel : part des morceaux cachés présents dans les k premiers candidats (union des k premiers de chaque source), à k = 50 / 100 / 300.

| Sources | Titre seul | Titre + 1 | Titre + 10 | Titre + 25 |
|---|---|---|---|---|
| voisins | 0,064 / 0,094 / 0,156 | 0,122 / 0,174 / 0,272 | 0,150 / 0,213 / 0,327 | 0,230 / 0,310 / 0,447 |
| titre | 0,082 / 0,118 / 0,192 | 0,084 / 0,122 / 0,200 | 0,074 / 0,111 / 0,185 | 0,077 / 0,114 / 0,189 |
| voisins + titre | 0,092 / 0,131 / 0,211 | 0,151 / 0,210 / 0,318 | 0,174 / 0,243 / 0,362 | 0,246 / 0,329 / 0,467 |
| voisins + jumeaux | 0,064 / 0,094 / 0,156 | 0,139 / 0,192 / 0,291 | 0,165 / 0,229 / 0,340 | 0,230 / 0,310 / 0,447 |
| voisins + jumeaux + titre | 0,092 / 0,131 / 0,211 | 0,166 / 0,225 / 0,333 | 0,188 / 0,256 / 0,373 | 0,246 / 0,329 / 0,467 |

La source titre apporte à 300 candidats +0,055 en titre seul, +0,046 en titre + 1, +0,035 en titre + 10 et +0,020 en titre + 25 : des morceaux que les voisins ne proposent pas.

Score après une fusion simple (rangs réciproques, `candidats.fusionner`) de `voisins` et `titre`, selon le poids du titre :

| Poids du titre | Titre seul | Titre + 1 | Titre + 10 | Titre + 25 | Global |
|---|---|---|---|---|---|
| 0 (voisins seuls) | 0,0780 | 0,1481 | 0,1736 | 0,2720 | 0,1702 |
| 0,1 | 0,0830 | 0,1498 | 0,1745 | 0,2695 | 0,1711 |
| 0,2 | 0,0852 | 0,1508 | 0,1748 | 0,2665 | 0,1713 |
| 0,3 | 0,0874 | **0,1518** (0,1533 / 0,1502) | 0,1743 | 0,2634 | 0,1710 |
| 0,5 | 0,0903 | 0,1511 | 0,1721 | 0,2535 | 0,1692 |
| 1 | 0,0959 | 0,1406 | 0,1496 | 0,2048 | 0,1527 |
| titre seul | **0,1004** | 0,1026 | 0,0881 | 0,0918 | |

Un mélange par scores (score des voisins ramené à 1 + w × score du titre ramené à 1) donne la même chose : 0,1514 en titre + 1 (w = 0,2), 0,1749 en titre + 10 (w = 0,1).

**Poids proposés, par scénario** (réponse au point 5 de la mission) :
- Titre seul : la source titre seule (0,100 contre 0,078, soit +0,022 sur 10 % du test).
- Titre + 1 : voisins + 0,3 × titre (+0,004, même sens sur les deux moitiés).
- Titre + 10 : 0,1 à 0,2 (+0,001, sous le seuil d'adoption) ; titre + 25 : 0.
- Dans tous les cas, donner au reclassement les colonnes « score du titre » et « rang dans la source titre » : le rappel gagné (+0,035 à 300 en titre + 10, la moitié du test) ne se transforme pas en score par une simple somme, il faut un modèle qui trie.

## 7. La forme de chaque famille : la table des étiquettes
`C:\Users\Adem\deezer-cache\cache\etiquettes.parquet` (`uv run python -X utf8 -m banc.titres.table`, 485 s, pic 3,5 Go) : 95 056 lignes, 22 colonnes, calculée sur tout l'entraînement. Par étiquette : `famille`, `nb_playlists`, `longueur_mediane`, `morceaux_distincts`, `entropie_morceaux`, `part_top50` (part des occurrences portée par les 50 morceaux les plus fréquents), `retrouve_famille` (ce qu'on retrouve d'une playlist en proposant les 50 morceaux les plus fréquents de l'AUTRE moitié de sa famille), `retrouve_populaires` (la même chose avec les 50 morceaux les plus fréquents du corpus), `part_top5_artistes`, `artistes_effectifs`, `forme`, `marche` et la part de chaque marché.

| Forme | Étiquettes | Playlists | Règle |
|---|---|---|---|
| Serrée | 5 121 | 196 185 | la famille retrouve au moins 10 % de chaque playlist |
| Éparpillée | 7 861 | 465 238 | la famille fait mieux que la popularité, mais retrouve moins de 10 % |
| Sans signal | 12 114 | 217 322 | la famille ne fait pas 1,25 fois mieux que la popularité |
| Petite | 69 960 | 121 254 | moins de 5 playlists : pas jugeable |

Exemples lus dans la table (playlists ; retrouvé par la famille ; part des 5 premiers artistes ; forme ; marché) : vallenato (1 269 ; 13,5 % ; 41 % ; serrée ; hispanique à 100 %), sertanejo (5 516 ; 12,3 % ; 31 % ; serrée ; Brésil 100 %), piseiro (360 ; 16,3 % ; 26 % ; serrée), disney (2 235 ; 18,8 % ; 10 % ; serrée), rock (12 011 ; 8,6 % ; 10 % ; éparpillée ; anglophone 70 %), blind test (410 ; 6,0 % ; 4 % ; éparpillée), apéro (934 ; 3,0 % ; 2 % ; éparpillée), divers (3 619 ; 2,5 % contre 1,2 % pour la popularité ; éparpillée ; France 96 %).

Marché dominant des étiquettes : France 451 567 playlists, anglophone 251 182, Brésil 152 995, hispanique 107 364, Allemagne 36 891.

## 8. Le pilote d'agents : arrêt à la porte d'entrée
- **Montage.** 300 étiquettes de 5 à 80 playlists, en lettres latines, restées seules après les fusions et sans voisine proche par l'écriture (`pilote.choisir`), choisies parmi celles qui ont au moins 3 playlists dans B ou V pour pouvoir noter : 1 301 playlists de mesure. Cinq sous-agents « fable », 60 étiquettes chacun, avec pour chaque étiquette ses 20 artistes les plus fréquents et la liste des 1 500 étiquettes les plus courantes. Environ 130 000 jetons et 2 à 4 minutes par lot.
- **Réponses.** 300 lignes valides sur 300. Types : personnel 62, usage 54, sous-genre 42, humeur 26, genre 23, artiste 23, pays ou langue 20, sans signal 20, événement 12, époque 10, univers 8. Marchés : France 110, anglophone 58, Brésil 47, hispanique 46, Allemagne 15, autre 24. 61 étiquettes ont reçu des synonymes (95 liens), 158 une étiquette plus large, 75 le drapeau « sans signal ». Les réponses sont sensées à la lecture (« bellakeo » → perreo / reggaeton, « piano bar » → jazz, « breizh » → bretagne / celtique, « frenchcore » → hardcore).
- **Mesure** (source titre sur les 1 301 playlists, écart avec intervalle à 95 % par rééchantillonnage apparié) :

| Variante | Score | Écart |
|---|---|---|
| Sans agents | 0,0853 | |
| Synonymes fusionnés (95 liens) | 0,0847 | −0,0006 [−0,0027 ; +0,0012] |
| Synonymes fusionnés seulement si les morceaux se ressemblent (74 liens) | 0,0848 | −0,0005 [−0,0018 ; +0,0007] |
| Étiquette plus large, prêt de 3 playlists | 0,0857 | +0,0004 [−0,0001 ; +0,0009] |
| Étiquette plus large, prêt de 10 playlists | 0,0859 | +0,0006 [0,0000 ; +0,0013] |
| Synonymes vérifiés + étiquette plus large | 0,0851 | −0,0002 [−0,0016 ; +0,0011] |

- **Verdict : on arrête.** Le meilleur gain est de +0,0006 sur les playlists du pilote, contre +0,010 demandé sur le scénario. Raison, cohérente avec le § 4 : une étiquette de 5 à 80 playlists est déjà une famille précise (0,085 ici, 0,10 à 0,11 sur V) ; lui prêter les morceaux d'une étiquette plus large, c'est remplacer du spécifique par du générique. Les agents rangent bien, mais le rangement n'était pas ce qui manquait.
- **Ce qui reste ouvert pour un LLM** : les seules playlists sans famille ni voisine (2 playlists sur 5 568 dans le test) et celles servies par les voisines seules (19). Trop peu pour bouger le classement. La généralisation aux 20 000 étiquettes aurait coûté environ 43 millions de jetons : non lancée.

## 9. Fichiers et commandes
- Candidats `titre` (format commun, 300 par playlist titrée) : `C:\Users\Adem\deezer-cache\candidats\{V,V2,B,test}\titre.parquet`, écrits par `uv run python -X utf8 -m banc.titres.mesurer V test V2 B` (V : 144 s ; test : 66 s ; V2 : 64 s ; B : 296 s ; pic 3,2 Go). Test : 5 568 playlists servies, dont 4 106 par une famille de 20 playlists ou plus, 1 441 par une petite famille complétée par ses voisines, 19 par les voisines seules, 2 par la popularité.
- Scores de la source seule : V 0,1004 / 0,1026 / 0,0881 / 0,0918 (titre seul, + 1, + 10, + 25) ; B (47 726 playlists titrées) 0,0967 / 0,0992 / 0,0915 / 0,0970 ; V2 (contrôle, regardé une fois) 0,1014 / 0,0871 / 0,0923 / 0,0885.
- Journal des fusions : `C:\Users\Adem\deezer-cache\titres\fusions_V.parquet` (28 689 paires jugées, acceptées ou non), `fusions_niveau1.parquet` (règles du nettoyage jugées sur titres bruts), `fusions_agents.parquet`.
- Pilote : `C:\Users\Adem\deezer-cache\titres\pilote\` (lots, réponses, playlists de mesure).

### Contrôle des règles du nettoyage sur les titres bruts
Même mesure qu'au § 3, entre une écriture minoritaire et l'écriture majoritaire de la même étiquette (741 paires de 10 playlists ou plus, 34 122 playlists) : 669 passent le seuil (90 %). Les refus sont presque tous des accents qui portent la langue : « românticas » (portugais, 532 playlists) contre « romanticas » (espagnol) : 0,33 ; « bebê » contre « bébé » : 0,01 ; « jésus » contre « jesus » : 0,27 ; « años 60 » contre « anos 60 » : 0,03. 27 paires sous 0,4, soit 1 120 playlists (0,1 % du corpus) : la séparation de ces variantes n'est pas faite, son effet attendu est sous 0,001. Les comptages par marché corrigent déjà ce défaut dès qu'un morceau est visible.

## 10. Ce qui n'a pas été fait ou vérifié
- Les fusions sont décidées sur la vue de validation et réutilisées telles quelles pour le test (pas recalculées sur tout l'entraînement).
- L'encodeur de phrases et la factorisation des titres (rapport C, étapes 4 et 5) ne sont pas essayés : 96 % des titres ont un jumeau et les voisines par l'écriture couvrent le reste ; le pilote montre que le sens ajoute moins de 0,001.
- Le seuil de confiance du marché à 0,7 n'est pas mesuré (0,35 perd, 0,5 est gardé).
- L'union est mesurée avec `voisins` et `jumeaux` seulement (les autres sources de `t2-candidats` n'étaient pas écrites à 15:00).
- Aucun fichier de dépôt n'est produit ici (hors mission).

## 11. Ajouts de 15:30
- **Ce que les agents savent faire quand même** (`cache\etiquettes_agents.parquet`, 300 étiquettes) : leur drapeau « sans signal » trie juste (la famille retrouve 1,0 % d'une playlist quand il est levé, 9,1 % sinon) ; leur « type » prédit la force du titre (artiste 26 %, univers 30 %, sous-genre 12 %, personnel 1 %) ; leur marché concorde à 83 % avec le marché mesuré ; 74 de leurs 95 synonymes passent le contrôle sur les morceaux.
- **Nombre d'albums lu dans le rang du fichier** (le test est trié par nombre d'albums) : compter dans les playlists de la famille au nombre d'albums comparable ne rapporte rien en titre seul (0,1007 au mieux contre 0,1004 ; 3 ou 5 tranches, deux poids). Rejeté.
- **Variables pour le reclassement** (`variables.py`) : par playlist dans `cache\variables_titre_<decoupe>.parquet`, par couple (playlist, morceau) dans `cache\variables_titre_paires_<decoupe>.parquet`, et `variables.variables_paires(modele, entree, playlist_idx, track_idx)` pour les candidats des autres sources.

## 12. Le second passage (`titre_passe2`), mesuré sur V à 16:07
**Idée** (`passe2.py`) : en « titre seul » et « titre + 1 », le voisinage de playlists n'a rien ou presque à comparer. On lui donne donc les meilleures propositions de la source titre comme graines faibles (poids proportionnel à leur score), en plus du morceau réellement visible (poids 1), et on lit ce que proposent les playlists voisines. Les modèles de `t2-candidats` sont utilisés tels quels, en lecture seule.

| Essai (journalisé, attendu écrit avant) | Titre seul : score (moitiés), rappel à 300, cachés nouveaux dans les 300 par playlist | Titre + 1 : idem |
|---|---|---|
| Source `titre` (référence) | 0,1004 (0,0994 / 0,1014), 0,192 | 0,1026 (0,1047 / 0,1005), 0,200 |
| Base : 25 graines, poids 0,3 | 0,0992, 0,195, +2,4 | 0,1261, 0,262, +6,0 |
| 10 graines | 0,0963, 0,191, +2,2 | 0,1420, 0,277, +7,1 |
| 50 graines | 0,1003, 0,195, +2,5 | 0,1179, 0,246, +5,0 |
| Graines concentrées sur la tête (exposant 2) | 0,0986, 0,192, +2,3 | 0,1362, 0,272, +6,7 |
| Graines plus plates (exposant 0,5) | 0,0997, 0,195, +2,5 | 0,1213, 0,253, +5,5 |
| Poids selon le rang | 0,0990, 0,194, +2,2 | 0,1442, 0,280, +7,2 |
| Sans les mots du titre dans le voisinage | 0,0991, 0,193, +2,7 | 0,1254, 0,260, +6,2 |
| Graines aussi fortes que le morceau visible | 0,0994, 0,194, +2,7 | 0,1056, 0,213, +3,4 |
| Graines très faibles (poids 0,1) | 0,0973, 0,187, +1,9 | **0,1508** (0,1529 / 0,1487), 0,281, +7,7 |
| Score du titre gardé pour moitié | 0,1024 (0,1027 / 0,1021), 0,200, +1,1 | 0,1204, 0,241, +3,5 |
| Score du titre gardé à parts égales | **0,1028** (0,1030 / 0,1026), 0,197, +0,5 | 0,1148, 0,224, +1,8 |

- **Titre seul : +0,0024 au mieux**, et seulement en gardant le score du titre. Le second passage seul trouve 2 à 3 morceaux cachés de plus par playlist dans ses 300 premiers, mais il classe moins bien que le comptage de la famille : le voisinage dilue une famille précise dans des playlists qui lui ressemblent de loin. Signal d'arrêt de la mission (moins de +0,005 après 12 réglages) : atteint.
- **Titre + 1 : 0,1508**, à hauteur de `voisins` seul (0,1481) et de `voisins` + 0,3 × `titre` (0,1518). Moins les graines pèsent, mieux c'est : le morceau visible en dit plus que 25 suppositions.
- Ce que ça apprend : sur ces deux scénarios, le plafond ne vient pas d'un manque de voisinage mais du titre lui-même. Une grande famille (« rock », « soirée ») ne dit pas lesquels de ses milliers de morceaux sont dans CETTE playlist, et aucune source ne peut le deviner sans autre indice.

## 13. Ajouts de 17:00
- **`titre_passe2`, version 2** (décision de la session principale : la source nourrit le reclasseur, on garde le réglage qui apporte le plus de morceaux cachés nouveaux, pas le meilleur score seul). Titre seul : 25 graines pleines, 2,7 cachés nouveaux par playlist dans les 300 premiers par rapport à `titre`, score seul 0,0994 sur V (0,0961 sur B). Titre + 1 : graines de poids 0,1, 7,7 cachés nouveaux, 0,1508 sur V (0,1428 sur B). Fichiers : `candidats\{V,test,B,V2}\titre_passe2.parquet`.
- **Le titre nomme-t-il un artiste ou un album ?** (`entites.py`, « titre seul » de V, 1 404 playlists.) 21,2 % des titres sont égaux à un nom d'artiste du catalogue et 27,1 % en contiennent un, mais c'est presque toujours un hasard de vocabulaire : l'artiste ne fait en moyenne que 7,6 % des morceaux cachés, et 30 % ou plus pour 28 playlists seulement (2,0 % ; 2,3 % avec « contient »). Albums : 43 % de titres égaux à un nom d'album, 0,2 % des cachés, aucune playlist à 30 %. La source `titre` fait déjà 0,123 sur ces playlists, et 2,8 % seulement de leurs cachés sont de l'artiste sans figurer dans ses 300 premiers. Sous le seuil de 5 % des playlists : pas de source de candidats. Reste une variable pour le reclassement, `cache\variables_titre_artiste_<decoupe>.parquet` (« le candidat est de l'artiste que le titre nomme »).

## 14. Le type de chaque playlist (`types.py`, 17:19)
La typologie du rapport H1 devient une variable : `cache\types_playlist_<decoupe>.parquet` (V, test, B, V2). Le type vient des mots du titre (lexiques en cinq langues, partis des 300 titres classés à la main) et des morceaux visibles (un seul artiste, peu d'albums). Aucune règle de complétion n'est appliquée : le reclasseur apprend les poids.

Sur V (14 000 playlists), part de chaque type et score du classement de l'arbitre (`arbitre-b8t`, 0,2017 au global), de `voisins` et de `titre` :

| Type | Part | Arbitre | voisins | titre |
|---|---|---|---|---|
| Soirée ou événement | 3,4 % | **0,151** | 0,130 | 0,081 |
| Fourre-tout de favoris | 7,1 % | **0,157** | 0,137 | 0,050 |
| Usage (sport, voiture, sommeil, travail) | 3,5 % | 0,159 | 0,139 | 0,054 |
| Humeur | 4,1 % | 0,162 | 0,139 | 0,066 |
| Autre (titre personnel ou rare) | 20,3 % | 0,181 | 0,152 | 0,074 |
| Sans titre | 15,9 % | 0,181 | 0,161 | 0,013 |
| Liste faite par une machine | 1,0 % | 0,184 | 0,168 | 0,066 |
| Période de vie (« 2019 », « été 2021 ») | 2,1 % | 0,191 | 0,166 | 0,113 |
| Genre ou scène locale | 20,7 % | 0,201 | 0,177 | 0,105 |
| Décennie | 3,3 % | 0,202 | 0,178 | 0,106 |
| Calendrier (Noël, été) | 1,4 % | 0,203 | 0,176 | 0,107 |
| Religieux | 1,7 % | 0,226 | 0,196 | 0,121 |
| Bande originale ou univers | 1,0 % | 0,259 | 0,231 | 0,152 |
| Un artiste | 9,0 % | **0,273** | 0,219 | 0,107 |
| Albums recopiés | 5,3 % | **0,356** | 0,242 | 0,079 |

| Marché | Part | Arbitre (Recall) | voisins | titre |
|---|---|---|---|---|
| France | 39,9 % | **0,179** (0,149) | 0,146 | 0,062 |
| Inconnu | 4,5 % | 0,163 (0,139) | 0,132 | 0,037 |
| Anglophone | 23,8 % | 0,198 (0,168) | 0,169 | 0,078 |
| Allemagne | 4,3 % | 0,210 (0,178) | 0,180 | 0,091 |
| Hispanique | 11,7 % | 0,238 (0,204) | 0,206 | 0,097 |
| Brésil | 15,8 % | **0,246** (0,212) | 0,216 | 0,095 |

- On est bon quand la playlist suit une règle (un artiste, des albums, un univers) et mauvais quand elle n'en a pas : soirée, fourre-tout, usage et humeur font 18 % des playlists entre 0,15 et 0,16.
- Les deux plus gros réservoirs de points : « autre » (20 % des playlists, 0,181) et la France (40 %, 0,179, contre 0,246 au Brésil). Le constat du rapport Y2 est confirmé.
- Le type « autre » reste un sac : titres personnels, noms d'œuvres rares, fautes. La colonne `forme_famille` (serrée, éparpillée, sans signal) le découpe pour le reclasseur.

## 15. Pourquoi la France est moins bien servie que le Brésil (V, 17:25)
| Mesure par marché | France | Anglophone | Allemagne | Hispanique | Brésil |
|---|---|---|---|---|---|
| Playlists de V | 5 587 | 3 332 | 595 | 1 640 | 2 218 |
| Score du classement `arbitre-b8t` | 0,179 | 0,198 | 0,210 | 0,238 | 0,246 |
| Rappel sur 50 candidats, `voisins` | 0,121 | 0,145 | 0,154 | 0,178 | 0,187 |
| Rappel sur 300 candidats, `voisins` | 0,267 | 0,309 | 0,319 | 0,384 | 0,405 |
| Rappel sur 300, union de cinq sources | 0,333 | 0,373 | 0,387 | 0,451 | 0,481 |
| Artistes différents par morceau | 0,62 | 0,59 | 0,56 | 0,44 | 0,46 |
| Cachés d'un artiste déjà visible (10 graines) | 13,9 % | 15,3 % | 18,4 % | 22,5 % | 22,1 % |
| Cachés vus moins de 5 fois | 19,1 % | 17,7 % | 28,0 % | 18,2 % | 11,6 % |
| Cachés jamais vus | 8,4 % | 6,9 % | 10,5 % | 7,0 % | 3,8 % |
| Morceaux cachés par playlist | 75,1 | 72,3 | 70,0 | 67,9 | 66,5 |
| Playlists « sans règle » | 44,8 % | 41,3 % | 45,7 % | 29,1 % | 29,9 % |
| Playlists « rangées » | 13,5 % | 13,3 % | 18,0 % | 20,4 % | 18,2 % |

Trois chiffres expliquent l'écart : le rappel des candidats (0,267 contre 0,405 à 300), l'éclectisme (13,9 % des cachés d'un artiste déjà visible contre 22,1 %), la part de playlists sans règle (44,8 % contre 29,9 %). Contre-épreuve : sur les playlists « rangées », la France fait 0,312 et le Brésil 0,293 ; sur le genre, 0,164 contre 0,247. À part de morceaux rares égale l'écart demeure (0,186 contre 0,266 dans la tranche la moins rare). La France manque de candidats, pas de tri.

## 16. Des reclasseurs séparés par catégorie ? Non (18:08)
Appris sur B (table propre `c8_pas4`), notés sur V, écart apparié avec `arbitre-c8` (0,1962). Un seul modèle avec le type et les variables brutes : +0,0003 [−0,0001 ; +0,0006], seul gain net sur les playlists « rangées » (+0,0014). Cinq modèles séparés par catégorie : −0,0038 ; par marché : −0,0037 ; modèle global poursuivi de 75 arbres sur chaque groupe : −0,0009. Aucun groupe ne gagne en séparé ; les plus petits perdent le plus (ambiance −0,008, hispanique −0,007). Le reclasseur connaissait déjà, par ses variables d'artiste et d'album, presque tout ce que dit le type. Tableau complet : `reports/track2/etat/titres.md`.

## 17. Le pilote de l'essaim de lecteurs (19:20) : arrêt
Dix agents ont lu 300 playlists de V (titre + morceaux visibles) et parié sur 40 artistes et 60 morceaux chacune. Rattachement : 99,0 % des artistes, 92,7 % des morceaux. Couverture des artistes cachés, lecteurs contre `votes_artistes` : 0,253 / 0,266 à k = 10, 0,328 / 0,361 à k = 20, 0,405 / 0,463 à k = 40. Cachés trouvés hors de l'union de nos 11 sources : 1,17 point (seuil : 3). Mélange avec le reclasseur : le meilleur poids est 0 (score +0,0000 ; seuil +0,005). La flotte sur le test ne part pas. Les lecteurs parient sur les artistes typiques du genre, que nos sources ont déjà ; ils ratent les goûts singuliers (« plop » : pop française pariée, rock caché).

## 18. Bon artiste, mauvais morceau ; trop loin quand c'est simple (V, `arbitre-d12`, 19:26)
- 35,2 % de nos propositions fausses sont d'un artiste qui a des cachés dans la playlist. Ce que nous proposons à tort : le tube ou l'album visible (rang médian 7 parmi les morceaux de l'artiste) ; ce que nous ratons : un morceau de fond d'un autre album (rang médian 20, 7 % du même album qu'un visible). Nos propositions d'artistes visibles restent plus souvent justes (25,3 % sur le même album, 19,7 % sur un autre, contre 16,9 % ailleurs) ; un morceau de fond d'un artiste visible est juste à 23,4 %, un de ses 5 tubes à 21,8 % : la variable « rang du morceau dans son artiste » est à essayer au reclasseur.
- « Trop loin quand c'est simple » est faux : nous proposons environ deux fois plus de morceaux des artistes visibles qu'il n'y en a parmi les cachés, à toutes les concentrations. Réserver aux artistes visibles la part prévue des 50 places perd −0,0084 [−0,0093 ; −0,0075] sur la moitié impaire de V.
- Pilote des lecteurs contre `arbitre-d12` : poids retenu 0, écart nul. Artistes cachés principaux parmi les 5 premiers pariés : lecteurs 1,12, `votes_artistes` 1,32, union 1,59 (seuil du remplissage par blocs : 2,5).

## 19. Titres mal orthographiés et nombre d'albums (V, « titre seul » et « titre + 1 », 22:00) : arrêt
Commande : `OPENBLAS_NUM_THREADS=2 uv run --no-sync python -X utf8 -m banc.titres.fautes_albums` (634 s). 2 768 playlists mesurées (1 404 « titre seul », 1 364 « titre + 1 »). Le modèle « léger » ne compte que les familles et voisines utiles ; contrôle : il refait `titre` à 0,0001 près. Écarts à `titre`, intervalle de confiance à 95 % (tirage apparié), et sur les deux moitiés de V. Porte : +0,005 sur un des deux scénarios.

| variante | titre seul : score, rappel@50, rappel@300 | écart | titre + 1 : score | écart |
|---|---|---|---|---|
| `titre` | 0,1004 · 0,0818 · 0,1919 | | 0,1026 | |
| `titre_passe2` | 0,0994 · 0,0809 · 0,1937 | −0,0011 | 0,1508 | (+0,048 : il lit le morceau visible) |
| étiquette corrigée (rapidfuzz ≥ 85) | 0,1001 | −0,0004 | 0,1027 | +0,0001 |
| catalogue de l'artiste devant | 0,1021 · 0,0832 · 0,1946 | **+0,0017** [+0,0003 ; +0,0033], moitiés +0,0023/+0,0011 | 0,1023 | −0,0003 |
| artiste, rangs réciproques | 0,1016 | +0,0012 | 0,1024 | −0,0002 |
| catalogue de l'album devant | 0,1003 | −0,0001 | 0,1018 | −0,0008 |
| albums, beta 0,5 | 0,1001 | −0,0003 | 0,1028 | +0,0002 |
| albums, beta 1 (consigne) | 0,1004 | −0,0001 [−0,0015 ; +0,0016] | 0,1026 | −0,0000 |
| albums, beta 2 | 0,0979 | −0,0026 | 0,1006 | −0,0020 |

- **Fautes.** Sur V, 314 playlists mesurées sur 2 768 ont un titre rare ou orphelin (famille de moins de 5 playlists). Rapidfuzz en rattache 57 à une étiquette fréquente, 82 à un artiste, 111 à un album. Corriger l'étiquette ne rapporte rien : les voisines par bouts de mots (source actuelle) rattrapaient déjà ces fautes. Le catalogue de l'artiste rapporte +0,0017 sur « titre seul », significatif et dans le même sens sur les deux moitiés, mais trois fois sous la porte. Il fait −0,0003 sur « titre + 1 ». L'album fait perdre.
- **Nombre d'albums.** La pondération ne change rien à beta 1 (rappel à 300 en baisse : 0,1919 → 0,1909) et fait perdre à beta 2. Dans une famille de titre, les playlists à peu d'albums ne se complètent pas par d'autres playlists à peu d'albums du même titre : le nombre d'albums dit la forme de la playlist, pas les morceaux qu'elle contient.
- **Verdict : arrêt des deux pistes.** Seul reste exploitable le catalogue de l'artiste pour un titre rare (+0,0017 en « titre seul »), à donner au reclasseur comme variable « l'artiste nommé par un titre rare », pas comme source.
- Mémoire : pic de 1 832 Mo, au-dessus des 1,5 Go demandés. Le premier calcul du marché de la vue est mis en cache dans `titres\marche_vue_V.npz`, et `marche.propager` ne copie plus la matrice transposée (500 Mo de moins).
- **Suite (consigne : empiler les petits gains).** Écrit quand même comme source `titre_fautes`, en « titre seul » uniquement, pour V, V2, B et test. Le gain, mis à la place de `titre` : V +0,0017, V2 +0,0007 [−0,0007 ; +0,0026], B +0,0013 [+0,0006 ; +0,0020]. Playlists servies : V 46, V2 19, B 195, test 27. Hors vue : 0.
