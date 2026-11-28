# A4 · Liens entre artistes tirés des données externes

Écrit le 28 nov. 2026 (session recherche, Opus). Décision à débloquer : brancher un graphe d'artistes externe à côté de `votes_artistes` pour mieux nommer les artistes de la suite cachée.

**Verdict : aucun graphe, ni leur somme, n'approche le seuil de +0,15 artiste sur 5. Le meilleur fait +0,003 ± 0,006. Le fichier `liens_artistes_externes.parquet` n'a donc pas été écrit.**

## Version simple
Chaque graphe relie des artistes « qui vont ensemble » selon une autre collection que la nôtre. Les liens sont sensés : chez Deezer HF, Jul est relié à Ninho, PLK, Heuss L'enfoiré, Naps. Mais `votes_artistes`, qui lit nos 999 999 playlists, sait déjà tout cela. Quand un graphe propose un artiste que `votes_artistes` n'a pas mis dans ses 5 premiers, il a raison 6 fois sur 100 au mieux. Le 5ᵉ artiste de `votes_artistes` a raison 17 fois sur 100. Pour gagner, un graphe externe devrait battre ce 5ᵉ choix, et aucun n'y arrive.

## Méthode
- **Rattachement** : nom d'artiste normalisé (minuscules, sans accents ni ponctuation, « the » retiré, espaces supprimés) vers nos entiers d'artiste. À clé égale, on garde notre artiste le plus fréquent. Pour Deezer HF, l'`artist_id` du jeu est rattaché à l'artiste majoritaire parmi ses morceaux déjà rattachés par E2 (151 056 artistes), et sinon par le nom (38 097).
- **Poids d'un lien** : cooccurrence dans les documents, divisée par la racine du produit des effectifs (cosinus). Les documents sont des playlists pour 1 et 2, des genres pondérés par leur rareté (TF-IDF, rareté au carré) pour 3, des classements « source × pays × année » pondérés par log(1 + jours classés) pour 4. On garde les 150 meilleurs liens de chaque artiste.
- **4 bis, featurings** (ajouté, gratuit) : deux artistes crédités sur le même morceau (classements + `tracks.csv` du 600k).
- **Score d'un artiste** pour une playlist = somme des poids de ses liens avec les artistes visibles, chacun pondéré par son nombre de morceaux visibles. La vérité est formée des 5 artistes qui ont le plus de morceaux cachés, artistes visibles compris.
- **Fusion par rangs réciproques** : chaque liste donne à un artiste 1/(k + rang) points, multipliés par λ pour le graphe ; on additionne. k et λ sont réglés sur la moitié PAIRE de V. Toutes les mesures portent sur la moitié IMPAIRE (7 000 playlists, dont 2 780 françaises). ± = intervalle de confiance à 95 %.

## Résultats (moitié impaire de V)
`votes_artistes` seul trouve **1,30** des 5 bons artistes (France : 1,08).

| Graphe | Couverture (global / FR) | Seul : bons sur 5 (global / FR) | Gain en fusion, global | Gain en fusion, France | Bons neufs dans la fusion |
|---|---|---|---|---|---|
| 1. Spotify Playlists Zenodo (227 077 playlists) | 74 % / 76 % | 0,23 / 0,18 | +0,000 ± 0,002 | −0,001 ± 0,002 | 0,003 |
| 2. Deezer publiques HF (16 409 playlists) | 95 % / 95 % | 0,40 / 0,35 | +0,000 ± 0,003 | −0,002 ± 0,005 | 0,012 |
| 3. Genres fins Spotify 600k (5 324 genres) | 92 % / 89 % | 0,53 / 0,45 | +0,000 ± 0,006 | −0,001 ± 0,009 | 0,037 |
| 4. Classements partagés (892 classements SNEP, Spotify Charts, Top 50) | 80 % / 79 % | 0,10 / 0,09 | −0,001 ± 0,003 | −0,004 ± 0,005 | 0,014 |
| 4 bis. Featurings (127 518 morceaux) | 74 % / 74 % | 0,10 / 0,07 | 0,000 | 0,000 | 0,000 |
| 5. Somme des cinq | — | — | +0,003 ± 0,006 | +0,001 ± 0,009 | 0,040 |
| Témoin : nos propres playlists (227 077 tirées de A) | 99 % / 99 % | 0,63 / 0,51 | +0,001 ± 0,005 | −0,004 ± 0,009 | 0,031 |

Couverture = part des 5 principaux artistes cachés présents dans la source. Bons neufs = bons artistes du top 5 de la fusion absents du top 5 de `votes_artistes`, comptés avant de retirer ceux que la fusion fait perdre. La sélection gloutonne sur la moitié paire n'a retenu aucun graphe ; la ligne 5 force la somme.

## Pourquoi ça ne paie pas
- Précision de `votes_artistes` par rang : 0,41 au 1ᵉʳ, 0,17 au 5ᵉ, 0,09 au 10ᵉ. Précision du premier artiste « neuf » de chaque graphe (hors top 5 de votes) : HF 0,063, genres 0,061, Zenodo 0,034, classements 0,017, featurings 0,010.
- **Le témoin tranche** : la même construction, appliquée à nos propres playlists et à taille égale, fait +0,001. La limite vient du principe « artistes liés aux visibles », que `votes_artistes` exploite déjà, pas de la qualité des données externes.
- Sur les 4,93 vrais artistes d'une playlist, 0,91 sont visibles. `votes_artistes` en trouve 0,65, plus 0,65 parmi les 4 autres. Ce qui manque, ce sont des artistes que rien dans les visibles n'annonce.

## Variantes essayées (toutes nulles, à ± 0,006 près)
β (exposant de l'effectif de l'artiste lié) à 0,3 et 0,7 au lieu de 0,5, avec poids des documents uniformes ou en 1/log(taille) ; genres avec un facteur de popularité à la puissance 0, 0,5 ou 1 (0,5 est le meilleur seul) ; réglage par scénario et par marché (meilleur : genres sur le marché « en », +0,019 ± 0,015, du bruit) ; graphe réduit à réordonner les 30 premiers de votes, sans artiste neuf (−0,008 à +0,002).

## Trois exemples réels (choisis parmi les playlists où HF ou genres apporte un bon artiste neuf : cas favorables)
1. **France, rock et variété.** Visibles : Prince, The Specials, The Clash, Frank Sinatra, Van Halen. Vrais cachés : Serge Gainsbourg, David Bowie, Queen, Téléphone, Supertramp. Votes : The Specials, Prince, Madness, The Clash, The Rolling Stones (0 bon). HF : David Bowie, Blondie, Queen, Soft Cell, The Police (2 bons). Dans 647 playlists françaises sur 2 780 (au moins 3 artistes visibles), HF ou les genres placent ainsi un bon artiste neuf dans leurs 5 premiers, mais la fusion perd ailleurs autant qu'elle gagne ici.
2. **France, dance des années 2010.** Visibles : LMFAO, Maroon 5, Flo Rida, Bob Sinclar, Diddy. Vrais : Showtek, Calvin Harris, will.i.am, Nightcrawlers, Far East Movement. Votes, HF et Zenodo proposent tous David Guetta, Rihanna, Pitbull, Black Eyed Peas (0 bon) ; seul le graphe des genres trouve Calvin Harris. Les graphes redisent ce que votes dit déjà.
3. **Brésil, funk.** Visibles : MC Kapela, Mc PP da VS, Mc Lipi, MC Neguinho do Kaxeta, Mc Lele JP. Votes : 2 bons (Mc Hariel, MC Paulin da Capital). Genres : 2 bons aussi (Mc Davi, Mc Hariel), mais pas les mêmes. HF : 0.
- Voisins de Jul : chez HF, Ninho, PLK, Heuss L'enfoiré, Naps ; dans les genres, Soprano, Naps, SCH, Alonzo ; chez Zenodo (avant 2016), L'entourage, Falcko, Mister V. Angèle et Hatik n'existent pas dans Zenodo.

## Ce qu'il faut en retenir
1. Ne pas brancher de graphe d'artistes externe sur `votes_artistes` : le gain mesuré est nul, global comme en France.
2. Le verrou « 1,84 artiste sur 5 » de R1 ne se lève pas par des liens entre artistes, d'où qu'ils viennent. Ce qui reste à trouver ne se déduit pas des artistes visibles.
3. Les genres fins restent la source externe la plus riche (0,53 seul, 92 % de couverture). Leur dernier usage possible est une variable « genre partagé » dans le reclasseur, au niveau du morceau, qui n'a pas été testée ici.

## Limites
- Rattachement par le nom : les homonymes sont fusionnés, les variantes d'écriture perdues. Zenodo date d'avant 2016.
- Deezer HF recopie environ 1,5 % des playlists du défi (E2, choix (a) d'Adem). Ce biais est le même en V et au test.
- Mémoire : deux lectures ont dépassé la limite de 1,2 Go sans réservation, sans incident. Pic de 2,0 Go pour la lecture en flux des 3,5 Go de Spotify Charts, 1,5 Go pour Zenodo. Le reste est resté sous 0,9 Go.
- Scripts : `C:\Users\Adem\deezer-cache\artistes_liens\a4\scripts\` (`a4_nos`, `a4_src_*`, `a4_graphe`, `a4_eval`, `a4_scen`, `a4_diag2`, `a4_exemples`). Incidences, graphes et résultats JSON sont dans `a4\`, hors du dépôt. Relance : `.venv\Scripts\python.exe -I -X utf8 <script>` depuis `track2`.
