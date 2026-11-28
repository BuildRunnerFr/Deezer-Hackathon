# A2 · Liens entre artistes tirés des métadonnées : ils ne trouvent pas les artistes qui nous manquent

Mesures du 28 nov. 2026 (19 h à 20 h). Décision débloquée : construire ou non un graphe artiste → artistes à partir des titres, des albums et des noms (sans les playlists), pour mieux nommer les 5 artistes de la suite cachée.

**Verdict : aucun graphe, ni leur somme, n'approche le seuil de +0,15 artiste sur 5 en fusion avec `votes_artistes` (meilleur : +0,003). La table `liens_artistes_meta.parquet` n'a pas été écrite.**

| Hypothèse (liens construits sur les 8,3 M morceaux) | Bons artistes sur 5, graphe seul | En plus des 5 de votes | Gain en fusion avec votes [IC 95 %] | Couverture |
|---|---|---|---|---|
| H1 · collaborations : 551 552 liens, 169 238 artistes | 0,137 | 0,068 | +0,000 [−0,002 ; +0,003] | 0,845 |
| H2 · compilations : 96 198 albums à 3 artistes ou plus, poids 1/n | 0,320 | 0,147 | +0,002 [−0,001 ; +0,005] | 0,857 |
| H2 × popularité de l'artiste proposé (vue sans fuite) | 0,362 | 0,160 | +0,003 [−0,000 ; +0,006] | 0,857 |
| H3 · variantes de nom : 263 852 liens | 0,007 | 0,003 | +0,000 [−0,001 ; +0,001] | 0,777 |
| H4a · albums à 2 artistes (split, duo) | 0,202 | 0,088 | −0,002 [−0,004 ; +0,001] | 0,814 |
| H4b · un nom contient l'autre | 0,013 | 0,007 | +0,000 [−0,001 ; +0,001] | 0,856 |
| Somme H1 + H2 + H3 + H4 (scores ramenés au premier) | 0,279 | 0,124 | +0,001 [−0,002 ; +0,004] | 0,893 |

Repère : `votes_artistes` seul trouve **1,300** des 5 vrais artistes sur ces 7 000 playlists (impaires de V, titre seul compris). La couverture plafonne à 0,90, car les 703 playlists « titre seul » n'ont aucun visible.

## Version simple
Les métadonnées disent bien qui a chanté avec qui, et qui figure sur les mêmes compilations. Mais pour deviner la suite d'une playlist, « ils sont sur le même disque » est un indice trois fois plus faible que « ils sont dans les mêmes playlists » : le premier artiste nouveau que propose le meilleur graphe est bon 5,6 fois sur 100, alors que le 5e artiste de `votes_artistes` l'est 17,6 fois sur 100. Le graphe ne peut donc prendre la place d'aucun des 5 premiers sans faire baisser le compte.

## Définitions
- **Vrais artistes** : les 5 artistes qui ont le plus de morceaux cachés, visibles compris, égalités tranchées comme dans R1. **Score d'un artiste** pour un graphe : somme des poids de ses liens avec les artistes visibles, chaque visible compté autant de fois qu'il a de morceaux visibles. Pas de lien d'un artiste vers lui-même.
- **En plus** : vrais artistes dans les 5 premiers du graphe et absents des 5 premiers de votes. **Couverture** : part des playlists où le graphe propose au moins un artiste.
- **Fusion par rangs réciproques** : chaque artiste reçoit 1/(k + rang chez votes) + w/(k + rang dans le graphe), on garde les 5 premiers. k (1 à 60) et w (0,1 à 2,5) choisis sur les 7 000 playlists paires, puis mesurés sur les impaires. Le réglage choisi est toujours le plus petit poids (w = 0,1), où le graphe ne change presque rien. À poids égal (k = 60, w = 1), la fusion perd de 0,43 à 0,51 artiste.
- **Poids** : H1 = ln(1 + nombre de titres distincts qui citent le lien) ; H2 = somme de 1/(nombre d'artistes de l'album) ; H3 = 1 ; H4a = ln(1 + nombre d'albums partagés) ; H4b = 1/(nombre d'artistes dont le nom contient le nom court), lien abandonné au-delà de 200. Ramener les poids au nombre de liens de chaque artiste fait pire (H2 : 0,146 seul) : les artistes très reliés sont aussi ceux qu'on retrouve dans les playlists.

## Comment les liens ont été lus
- H1 : « (feat. X) », « ft. », « featuring », « (with X) », « (prod. X) », « (X Remix) », « - X Remix » dans les titres (330 692 titres candidats), et les noms composés « A & B », « A x B », « A feat. B » (53 941 artistes reliés à leurs membres). Chaque nom est cherché après nettoyage (casse, accents, « The », ponctuation).
- H3 : même nom nettoyé (34 590 groupes, par exemple quatre identifiants « Booba », « Bill Haley & His Comets » et « Bill Halley and His Comets ») ou une lettre d'écart pour les noms d'au moins 8 caractères. L'écart d'une lettre relie aussi de faux couples (« Jack Gray » et « Zack Gray »).
- H4b : « Kendji Girac » → « Kendji », « Macklemore & Ryan Lewis » → « Macklemore » et « Ryan Lewis ».

## Pourquoi ça ne paie pas (6 297 playlists impaires hors titre seul)
- Précision de votes par rang : 1er 0,429 ; 5e 0,176 ; 6e 0,148 ; 10e 0,095 ; rangs 11 à 50 : 0,033. Le premier artiste nouveau du graphe (hors 5 de votes, hors visibles) : H2 0,056 ; H4a 0,033 ; H1 0,024 ; H3 et H4b 0,003 ou moins.
- 34 % des vrais artistes (1,69 par playlist) sont absents des 50 premiers de votes. H2 en met 7,8 % dans ses 50 premiers, H1 3,6 %, H4a 3,0 %, H3 0,1 %.
- Comme indice de reclassement, le lien aide un peu : un artiste de votes aux rangs 6 à 10 qui est relié aux visibles par une compilation est bon 13,9 fois sur 100, contre 9,9 sinon (collaboration : 14,6 contre 11,1). La fusion, qui peut déjà échanger ces rangs, n'en tire que +0,003.
- Par scénario et par marché, aucun gain n'est hors du bruit. H2 × popularité : de +0,001 (5 morceaux) à +0,007 (10 morceaux) ; marchés de −0,004 (br) à +0,010 (inconnu) ; fr +0,004 [−0,000 ; +0,009].

## Trois liens réels trouvés (artiste absent des 5 de votes, vraiment caché)
1. Français, « zouk » (titre + 10) : Kaysha est visible. Le graphe des collaborations propose Elizio (2 morceaux cachés, 10e chez votes) grâce au titre « Love de toi - Kaysha ». Autre exemple : dans « 100% stromae », le titre « Ma Meilleure Ennemie ft. Coldplay » amène Coldplay (1 caché, 37e chez votes).
2. Compilation, « shantys » : Sean Dagher est visible. H2 propose Charlotte Cumberbirch (4 cachés, 6e chez votes) : ils partagent 4 compilations, dont la bande originale « Assassin's Creed 4: Black Flag (Sea Shanty Edition) » (6 artistes).
3. Même personne sous deux identifiants, « squid game » : Park Minjoo est visible, Park Min Joo a 9 morceaux cachés (6e chez votes), trouvé par la bande originale commune (3 artistes) et par la clé de nom.
Le gain le plus net reste rare : une playlist de chansons d'enfants en hébreu (Matan Ariel visible) retrouve Tom Rahav, 10 cachés, absent des 50 de votes.

## Ce qu'on en fait
1. Ne pas ajouter ces graphes aux artistes prédits, ni au portefeuille de R1. Le seuil de R1 (2,5 bons artistes sur 5) reste hors de portée par cette voie.
2. Si le reclasseur est réentraîné de toute façon, on peut lui donner deux variables par candidat : score de compilation (H2 × popularité) et score de collaboration (H1) de son artiste vers les visibles. Attendu : du même ordre que le bruit de graine.
3. Les fichiers restent dans le dossier de brouillons (graphes `graphe_H1`, `graphe_H3`, `graphe_H4a`, `graphe_H4b`, `h2_incidence`), hors du socle.

## Limites
Une seule moitié de V (V sert déjà aux réglages), rien sur V2. Les 100 premiers artistes de chaque graphe seulement. Les égalités entre vrais artistes favorisent les artistes populaires (comme R1). `marche` = fr compte des playlists non françaises (exemple en hébreu). Pic de mémoire : 1,32 Go pendant quelques secondes (`a2_noms.py`, recherche des noms à une lettre près, sans réservation), moins de 1 Go partout ailleurs. Chaque script dure moins de 1 min, sauf `a2_eval.py` (35 s par graphe).

## Rejouer
Dossier `C:\Users\Adem\deezer-cache\artistes_liens\a2\`, lancer depuis ce dossier avec `E:\Hack Deezer\track2\.venv\Scripts\python.exe -X utf8` : `a2_prep.py` (base de mesure), `a2_h1_collab.py`, `a2_albums.py` (H2, H4a), `a2_noms.py` (H3, H4b), `a2_scores.py H1 H2 H2p H3 H4a H4b H4`, `a2_eval.py <graphes>` (et `somme:H1,H2,H3,H4`), `a2_diag.py H1 H2 H3 H4a H4b`, `a2_exemples.py` (avec `PYTHONPATH=E:\Hack Deezer\track2\src`). Sorties : `eval1.txt` à `eval4.txt`, `diag1.txt`, `exemples.txt`.
