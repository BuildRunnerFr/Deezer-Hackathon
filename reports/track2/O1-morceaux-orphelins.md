# O1 · Les 5 181 « morceaux orphelins » : d'où viennent-ils, peut-on les placer ?

Session « recherche », 28 nov. 2026 au soir. Lecture seule du cache (`C:\Users\Adem\deezer-cache`), scripts hors dépôt (dossier temporaire : `o1_profil.py`, `o1_jumeau.py`, `o1_placer.py`, `o1_cos.py`, `o1_marche.py`), moins de 1,5 Go chacun. Aucun dépôt, aucun service extérieur.

## Verdict
1. **Non : les orphelins ne sont pas des morceaux cachés du test** (certitude forte). Preuve : un vrai morceau caché partage son album avec une graine du test dans 8 à 9 % des cas (mesuré sur notre validation, où l'on connaît la vérité) ; les orphelins, dans 0,87 % des cas (45 sur 5 181), moins encore que des morceaux d'entraînement tirés au hasard à popularité égale (1,4 %). Au pire, 14 % d'entre eux seraient des cachés ; le chiffre le plus probable est zéro.
2. **Plaçables : aucun utilement.** Si l'hypothèse était vraie, environ 1 100 seraient bien placés ; avec une probabilité d'être caché de 14 % au plus, seule la règle « même album, une seule playlist » atteint tout juste la précision d'un 50ᵉ rang (environ 40 cas).
3. **Valeur : environ 0 point.** Même dans le cas vrai, le plafond serait de +0,002 de Recall@50 (+0,001 de score) ; en réalité, rien. Conséquence utile : la correction de 17h12 (retirer les candidats « jamais vus ») est juste aussi pour le test.

Vocabulaire. *Graine* : morceau visible d'une playlist du test. *Caché* : morceau masqué, à retrouver. *Orphelin* : morceau qui n'existe que dans la table de métadonnées (aucune playlist, ni graine, ni contrôle). *Vecteur collaboratif* : les 128 nombres que Deezer calcule pour chaque morceau d'après les playlists et les écoutes. *Jumeau V* : dans notre découpe de validation V (14 000 playlists), les morceaux cachés qu'aucune playlist visible ne contient ; c'est l'équivalent exact des orphelins si l'hypothèse est vraie, et là on sait à quelle playlist ils appartiennent.

## 1. Qui sont-ils ? (o1_profil, o1_marche)
| Groupe | n | Avec vecteur collab. | Avec audio | Popularité = 1 | Popularité médiane | Album présent ailleurs à l'entraînement |
|---|---|---|---|---|---|---|
| Orphelins | 5 181 | **80,6 %** | 95,0 % | **5,1 %** | **119 496** | 47,9 % |
| Graines inédites du test (avec métadonnées) | 3 584 | 45,0 % | 76,3 % | 56,2 % | 1 | 56,6 % |
| Morceaux vus une seule fois à l'entraînement | 197 239 | 43,7 % | 75,4 % | 50,8 % | 1 | 71,4 % |
| Jumeau V : vrais cachés jamais vus | 72 047 | 44,0 % | 75,5 % | 49,4 % | 1 | — |
| Entraînement au hasard | 198 477 | 59,4 % | 84,4 % | 44,9 % | 2 189 | 74,5 % |

- **Les graines inédites ressemblent trait pour trait aux cachés jamais vus du jumeau V et aux morceaux vus une fois. Les orphelins, non** : deux fois plus souvent un vecteur, presque jamais au plus bas rang de popularité, popularité médiane 119 496 contre 1.
- Artistes : 8,0 % des orphelins ont un artiste absent de l'entraînement (10,7 % des graines inédites) ; leur artiste pèse 109 occurrences au milieu (107 pour les vus une fois). Albums : 4 641 albums pour 5 181 orphelins (1,1 par album), dont 2 531 (55 %) sans aucun morceau à l'entraînement.
- Marché (caractères des titres et artistes, 5 181 orphelins contre 20 000 témoins) : non ASCII 14,8 % contre 16,9 à 17,9 %, autres écritures (cyrillique, arabe, asiatique) 1,3 % contre 1,0 à 1,5 %, accents portugais 1,2 % contre 1,4 à 1,9 % : même mélange de marchés que le reste.
- Année de l'album (connue pour 118 orphelins seulement) : 17 % à partir de 2025, contre 3 % pour les témoins (1 509 et 6 330 connus). Avec la popularité forte sans aucune playlist (la définition de « sortie récente » de `banc.signaux`), cela désigne plutôt **des sorties récentes ou des morceaux d'un échantillon plus large du catalogue**.

## 2. Le nombre attendu (o1_jumeau)
- Jumeau V : 72 344 couples (playlist, caché jamais vu) sur 1 004 509 cachés, soit **7,2 % des cachés, 5,17 par playlist** (de 4,8 à 5,6 selon le scénario). Ramené aux 7 000 playlists du test : **36 172 orphelins attendus** si tous les cachés avaient une ligne de métadonnées.
- Les graines inédites tombent juste : 3 764 attendues (0,538 par playlist sur V), **3 650 observées**. Et 98,2 % des graines inédites ont des métadonnées : la table a bien été faite pour les morceaux qu'on nous montre. Si elle couvrait aussi les cachés, on verrait environ 35 000 orphelins (98 % de 36 172), pas 5 181.
- Filtres testés sur les cachés jamais vus du jumeau (attendu pour le test) : avec vecteur 15 858 ; avec audio 27 196 ; popularité > 1 : 17 756 ; vecteur et popularité > 1 : 9 002 ; popularité ≥ 50 000 : **7 671** (profil : vecteur 77 %, audio 94 %, popularité médiane 106 816, proche des orphelins). Un filtre « popularité ≥ 60 000 environ » pourrait donc reproduire à la fois le nombre et le profil : c'est le seul scénario qui sauve l'hypothèse. La mesure 5 l'écarte.

## 3. L'expérience jumelle : peut-on placer un caché jamais vu ? (o1_placer, 72 344 couples sur V)
« Placés justes » = part des orphelins dont la bonne playlist est dans les k premières proposées ; « précision » = part des placements qui sont justes. 10,4 % des couples sont dans une playlist « titre seul », sans graine : aucune règle ne les atteint.

| Règle | Avec candidat | Rang 1 : justes / précision | Rang 5 | Rang 20 |
|---|---|---|---|---|
| Même album qu'une graine (playlists triées par nombre de graines de l'album) | 9,9 % | 8,1 % / **82,5 %** | 8,2 % / 77,2 % | 8,2 % / 76,6 % |
| Même artiste qu'une graine | 40,7 % | 14,6 % / 35,9 % | 16,8 % / 15,7 % | 17,3 % / 8,7 % |
| Artiste dans le top 300 des votes de la playlist | 70,9 % | 14,4 % / 20,3 % | 23,4 % / 8,0 % | 29,5 % / 3,3 % |
| Même artiste, départagé par le vecteur (31 911 à vecteur) | 52,5 % | 12,6 % / 24,1 % | 15,9 % / 9,9 % | 16,8 % / 5,1 % |
| Centre des vecteurs des graines le plus proche (31 911 à vecteur) | 100 % | 15,2 % / 15,2 % | 30,3 % / 6,1 % | 44,7 % / 2,2 % |

- Cas sûrs : album qui ne désigne qu'une playlist, 6 740 couples, **85,2 % justes** ; artiste qui ne désigne qu'une playlist, 12 683 couples, 54,1 % justes. Le seuil de similarité du centre change peu (cosinus ≥ 0,9 : 22 937 placements, 17,0 % justes).
- Tous les orphelins du jumeau, bien placés, vaudraient 0,073 de Recall@50 moyen (le plafond).

## 4. Le gain possible sur le test
- **Si l'hypothèse était vraie** : plafond 0,073 × 5 181 / 36 172 = 0,0105 de Recall@50 ; en cascade (album unique, puis artiste, puis centre), environ 20 % des orphelins bien placés, soit environ 1 100 bonnes réponses, **+0,002 de Recall brut, +0,0015 net** des morceaux délogés (11 % de précision aux rangs 40 à 50), **environ +0,001 de score**.
- **En réalité** : la probabilité qu'un orphelin soit caché est au plus 14 % (mesure 5). La précision réelle d'une règle vaut alors au plus 0,14 × sa précision sur V : 0,14 × 0,85 = 0,12 pour l'album unique, à peine au-dessus des 11 % du 50ᵉ rang ; toutes les autres règles tombent sous 0,08. Il n'y a que 45 orphelins dont l'album touche une graine : gain attendu de l'ordre de 0,00001, invisible.

## 5. Le test sans dépôt (o1_placer, o1_cos)
| Groupe | n | Artiste partagé avec une graine du test | Album partagé avec une graine du test |
|---|---|---|---|
| Orphelins | 5 181 | 23,7 % (1 226) | **0,87 % (45)** |
| Témoin : vus 1 fois, même popularité que les orphelins | 50 000 | 27,1 % | 1,42 % |
| Témoin : vus 1 fois avec vecteur, même popularité | 50 000 | 32,5 % | 1,62 % |
| Témoin : tout l'entraînement, même popularité | 50 000 | 36,0 % | 5,32 % |
| Jumeau V, vrais cachés jamais vus (graines de 7 000 playlists de V) | 36 626 | 35,9 % | **9,35 %** |
| Idem, popularité ≥ 20 000 | 11 352 | 37,6 % | 8,13 % |
| Témoin V : vus 1 fois dans la vue | 300 000 | 23,9 % | 1,18 % |

- **45 albums et 1 226 artistes communs, c'est moins que le hasard**, pas plus. Sous l'hypothèse, on attendrait au moins 8,1 % × 5 181 = 420 albums communs ; on en voit 45 (borne haute à 95 % : 58, soit 1,13 %). Même avec un taux de base nul pour les non-cachés, la part de cachés parmi les orphelins est au plus 1,13 / 8,13 = **14 %** ; avec le taux de base des témoins (1,4 %), elle est nulle.
- Vecteurs : cosinus maximal vers les centres des 7 000 playlists du test, médiane 0,858 pour les 4 176 orphelins à vecteur, contre 0,911 et 0,932 pour 4 000 témoins de même popularité. Les orphelins sont **plus loin** des playlists du test que des morceaux quelconques.

## La règle d'attribution à coder
Aucune. Formule de décision, si on veut quand même la garder : insérer l'orphelin o dans la playlist P seulement si `π × p_V(règle) > p_50(P)`, avec π = 0,14 (borne haute, probablement 0), `p_V` = 0,85 pour « l'album de o est celui d'une graine de P, et d'aucune autre playlist du test », 0 sinon, et `p_50(P)` la précision estimée du 50ᵉ candidat de P (environ 0,11). En pratique : ne rien insérer, et **continuer de retirer tous les morceaux de compte nul des candidats du test** (`banc.arbitre.table.retirer_jamais_vus`).

## Ce qui pourrait me donner tort
- Si les cachés du test étaient tirés très loin des graines (fin de playlist, ajouts récents), leur taux d'album commun serait plus bas que celui de V. Mais notre découpe reproduit la construction du test (tri, effectifs, graines inédites 3 764 attendues pour 3 650 vues), et même à popularité forte le jumeau garde 8,1 %.
- Des orphelins pourraient être cachés dans des playlists « titre seul » (10 % du test, sans graine) : le test par album ne les voit pas. Cela ferait au plus quelques centaines de morceaux, sans règle pour les placer.
- Les parties cachées des 128 playlists de contrôle pourraient expliquer une poignée d'orphelins ; elles sont hors score.
- L'année d'album ne repose que sur 118 orphelins : l'explication « sorties récentes » est plausible, pas prouvée. Seule la réfutation de l'hypothèse est solide.
