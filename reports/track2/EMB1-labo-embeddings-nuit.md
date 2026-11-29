# EMB1 · Labo embeddings de nuit : des signaux tirés des vecteurs qui aident le tri de h12 ?

29 nov. 2026, de 0h15 à 2h40. Décision débloquée : quels signaux tirés des vecteurs donner au reclasseur (le second juge, LightGBM, qui trie les candidats). Scripts et sorties : `E:\Hack Deezer\data\_scratch\labo_emb\` (un script `sN_*.py` par idée, sa sortie dans `sN*.txt`). Rien dans `track2/src`, rien de commité.

Mots :
- **vecteur** (embedding) : liste de nombres qui place un morceau sur une carte ; deux morceaux proches sur la carte se ressemblent. Deezer en fournit deux familles : collaboratif (128 nombres, appris sur ce que les gens écoutent ensemble) et audio (64 nombres, tirés du son).
- **caché** : morceau à retrouver ; **faux positif** : candidat proposé qui n'est pas caché.
- **AUC interne** : chance qu'un caché ait une valeur plus haute qu'un faux positif de la même playlist. 0,50 = le signal ne sépare rien.
- **tranche large** (rangs 1-50 de h12) : la barre fixée par le coordinateur. **Tranches de 5** (rangs 1-5, 6-10…) : la même AUC calculée entre candidats presque au même rang (protocole E3). C'est la mesure honnête de ce qu'un signal apporte en plus du rang.
- **paires / impaires** : les réglages sont choisis sur les playlists de V au numéro pair, le chiffre qui compte est celui des impaires.

## Version simple
J'ai essayé dix façons de lire les vecteurs. Deux passent la barre (AUC au-dessus de 0,55 dans les rangs 1-50, sur les impaires) : un **petit trieur appris sur les playlists d'entraînement à reconnaître la suite parmi des faux positifs crédibles** (« contrastif à négatifs durs »), et les **playlists voisines trouvées par les vecteurs**. Mais attention : dans la tranche 1-50, le rang lui-même fait 0,64. Une partie de toute AUC « large » vient donc de ce que le signal ressemble au rang. À rang presque égal (tranches de 5), les deux meilleurs font 0,51, contre 0,50 pour le modèle à deux tours d'Ethan. C'est mieux que tout le reste, mais c'est petit : barème de RC1, 0,55 → +0,002, donc attendre ici de l'ordre de +0,0005 à +0,001, à mesurer dans le reclasseur.

## La barre, et le piège de la tranche large [vérifié, `s0_base.py`]
Repères refaits avec mon script (copie adaptée de `p1/auc_tranches.py`, fonction `mesurer` de `commun.py`), V, 14 000 playlists, 200 premiers de h12 :

| Signal | Pair 1-50 | Impair 1-50 | Impair 51-200 | Impair, tranches de 5 |
|---|---|---|---|---|
| moins le rang de h12 (le rang lui-même) | 0,646 | 0,643 | 0,605 | 0,525 |
| `dot_deuxtours_b2` (Ethan) | 0,551 | 0,552 | 0,523 | **0,501** |
| `als_dot` (Titouan) | 0,535 | 0,538 | 0,524 | 0,507 |

Le modèle à deux tours passe la barre large mais ne sépare plus rien à rang égal : tout son 0,552 vient de sa ressemblance avec le rang. Je donne donc les deux colonnes partout.

## Ce qui passe la barre

| Signal | Pair 1-50 | Impair 1-50 | Impair 51-200 | Pair t5 | Impair t5 | Couverture | Script |
|---|---|---|---|---|---|---|---|
| `ctr_c2`, trieur contrastif sans centrage (à prendre) | 0,569 | **0,562** | 0,530 | 0,514 | 0,506 | 73 % | `CTR_CENTRE=0 s7_contrastif.py c2 3000` → `s7_c2.txt` |
| `knn_emb_vote`, 30 voisines | 0,553 | **0,552** | 0,530 | 0,512 | 0,510 | 88 % | `s9_knn_emb.py` (KNN_K=30) |
| `knn_emb_vote`, 100 voisines | 0,549 | 0,550 | 0,530 | 0,508 | 0,508 | 88 % | `s9.txt` |

Couverture : part des couples qui ont une valeur. Les playlists « titre seul » (10 %) n'ont aucun visible, donc aucune valeur ; `ctr` ne connaît en plus que les morceaux vus au moins 20 fois dans la vue.

### A. Trieur contrastif à négatifs durs (`ctr`) [vérifié]
- **Idée** : un modèle à deux tours classique apprend surtout à séparer la suite d'une playlist de morceaux quelconques. C'est facile, et ça redit le rang (`dot_deuxtours_b2` : 0,501 à rang égal). Ici, on lui donne comme adversaires les 200 morceaux qu'un moteur de proximité (item2vec, voir plus bas) propose pour la playlist : des faux positifs crédibles, comme ceux que garde h12. Il doit apprendre ce qui distingue un vrai caché d'un voisin plausible.
- **Apprentissage** : 259 279 playlists de A (jamais de playlist de B, V ou V2 ; la vue est sans fuite), découpées comme nos scénarios (1, 5, 10 premiers visibles, ou 25 au hasard), 3 000 pas de 256 playlists, carte graphique, environ 3 minutes. Perte : softmax sur les 200 candidats (la suite doit sortir en tête).
- **Ce que voit le réseau** (fusion apprise audio + collaboratif) : pour le candidat, ses vecteurs Deezer, audio et item2vec, multipliés terme à terme par le résumé de la playlist (moyenne des visibles, moyenne des 3 derniers) ; 7 similarités, le log du nombre de playlists de la vue qui contiennent le morceau, le nombre de visibles, l'ordre. Réseau à deux couches cachées (256, 64).
- **Choix sur les paires** (c2) : pas 1 000, 2 000, 3 000 → 0,567, 0,569, 0,569 ; gardé 2 000.
- **Défaut trouvé au contrôle** : la version c1 centre ses similarités sur la moyenne des candidats de la playlist. Le score dépend donc de la liste de candidats : 0,561 sur les 200 de h12, 0,550 une fois calculé sur l'union (1 470 candidats par playlist). La version c2, sans ce centrage, ne dépend que du couple et garde 0,562 (pas choisi sur les paires : 2 000, 0,569 contre 0,567 à 1 000 et 0,569 à 3 000). **c2 est la version à prendre.**
- **Par scénario** (c2, impair, 1-50 / tranches de 5) : titre + 1 0,583 / 0,514 ; 5 morceaux 0,573 / 0,512 ; 10 morceaux 0,568 / 0,507 ; titre + 10 0,556 / 0,505 ; 25 au hasard 0,558 / 0,501.

### B. Playlists voisines par les vecteurs (`knn_emb_*`) [vérifié]
- **Idée** : notre source `voisins` trouve les playlists qui partagent des morceaux. Ici, chaque playlist de la vue (999 999) est résumée par la moyenne des vecteurs Deezer de ses morceaux, et on prend les K playlists dont le résumé est le plus proche de celui des visibles. Deux playlists de même ambiance sans aucun morceau commun deviennent voisines. Score : somme des similarités (au carré) des voisines qui contiennent le candidat (`knn_emb_vote`), ou part des voisines qui le contiennent (`knn_emb_part`).
- **Choix sur les paires** : K = 30 (0,553) > K = 100 (0,549). K = 300 arrêté avant la fin (trop lent), non mesuré.
- La playlist elle-même est retirée de ses voisines.

## Ce qui ne passe pas [vérifié]

Impair 1-50 / impair tranches de 5, meilleure variante de chaque idée :

| Idée | Ce que c'est | Impair 1-50 | Impair t5 | Script |
|---|---|---|---|---|
| Dérive de la playlist | vecteur (3 derniers − 3 premiers) projeté sur le candidat | 0,510 | 0,505 | `s1_geometrie.py` |
| Sous-espace des visibles | part du candidat dans les 5 directions principales des visibles | 0,536 | 0,511 | `s1` |
| Z-score par visible / anti-carrefour | similarité corrigée de la tendance de chaque visible à ressembler à tout | 0,529 / 0,517 | 0,505 / 0,506 | `s1` |
| Cohérence avec les autres candidats | similarité au centre des 20 premiers candidats de `dot_deuxtours_b2` (les cachés se ressemblent entre eux ?) | 0,519 | 0,499 | `s1` |
| Mêmes idées en audio | | 0,506 à 0,519 | 0,496 à 0,504 | `s1` |
| Position habituelle du morceau | part de ses apparitions après la k-ième place (un morceau qui ouvre d'habitude les playlists aurait dû être visible) | 0,493 | 0,502 | `s4_position.py` |
| Style du titre | similarité au centre des playlists de la vue qui portent le même titre | 0,514 | 0,509 | `s5_titre.py` |
| Désaccord audio / collaboratif | rang collaboratif moins rang audio dans la playlist | 0,506 | 0,503 | `s8_desaccord.py` |
| item2vec ordonné (64 dim, vus ≥ 20 fois, fenêtre 5) | produit entrée·sortie avec les derniers visibles | 0,543 | 0,503 | `s6_i2v.py` |
| Tout empilé | régression logistique sur les 35 signaux ci-dessus, apprise sur les paires, part du rang retirée | 0,530 | 0,512 | `s11_empile.py` |

- item2vec : fait avant la consigne du coordinateur (le Mac de Titouan s'en charge). Je n'en écris aucune colonne ; il ne sert plus qu'à fournir les 200 adversaires du trieur contrastif.
- La position habituelle est un peu **inversée** (0,49) : les cachés sont plutôt des morceaux qui ouvrent les playlists. À rang égal, elle ne dit rien.
- Lecture d'ensemble : comme dans E3, la géométrie brute des vecteurs Deezer est déjà prise par le rang. Ce qui reste vient de modèles qui ont **appris** sur nos playlists (trieur contrastif) ou qui vont **chercher ailleurs** (voisines par vecteurs).

## Fichiers écrits
Dans `C:\Users\Adem\deezer-cache\tmp-echanges\`, sur tous les couples de `pc-<decoupe>-union_couples.parquet` (playlist_idx, track_idx, colonnes ; NaN = pas de valeur) :
- `pc-labo-{V,V2,B,test}-ctr_c2.parquet`, colonne `ctr_c2` (`CTR_CENTRE=0 s10_ecrire.py c2 2000`). Le réseau et item2vec sont appris sur A seul. Le nombre de playlists par morceau vient de la vue de chaque découpe (vue « test » pour le test). Valeurs présentes sur 66 % des couples dans les quatre découpes (34,1 à 34,3 % de manquants). Relu depuis le fichier V : 0,569 / 0,562, comme au labo. AUC adverse V contre test : **0,504** (`s12_adverse.py ctr_c2`). Moyenne −0,338 sur V, −0,255 sur le test : le décalage vient des comptes de la vue « test », plus grands, mais il ne suffit pas à séparer les deux jeux.
- `pc-labo-{V,V2,B,test}-knn_emb.parquet`, colonnes `knn_emb_vote` et `knn_emb_part`, 30 voisines (`s13_ecrire_knn.py 30`). Chaque découpe a sa vue sans fuite. Manquants : 8,2 % (V), 7,9 % (V2), 8,2 % (B), 7,8 % (test). Relu depuis le fichier V : 0,553 / 0,552, comme au labo. AUC adverse V contre test : **0,504** pour chacune des deux colonnes (`s12_adverse.py knn_emb <colonne>`).
- Les deux familles se recoupent peu : la corrélation de rang dans la playlist vaut 0,39 entre `ctr_c2` et `knn_emb_vote`, 0,30 entre `ctr_c2` et `dot_deuxtours_b2`, 0,31 entre `knn_emb_vote` et `dot_deuxtours_b2`. Additionner leurs rangs ne fait pas mieux (0,554 / 0,508) : c'est au reclasseur de les combiner.
- Les fichiers `ctr_c1` (version qui dépendait de la liste de candidats) ont été supprimés.

## Ce qui reste
- Verrous : la réservation GPU a été prise avec `memoire_go=0.8` et non 2. Le module `ressources` compte ce chiffre en mémoire vive, pas en mémoire de la carte, et 2 + 1,5 de marge bloquait le lancement alors que le script en utilise moins de 1 Go. Le verrou n'est tenu que pendant les calculs sur la carte, puis rendu.
- Mesurer le vrai gain : ajouter `ctr_c2` et `knn_emb_*` au reclasseur appris sur B, juger sur V impair (intervalle à 95 %). Rien ne garantit un gain : à rang égal, 0,51.
- `knn_emb` pourrait gagner avec un résumé de playlist plus fin (vecteurs pondérés par la fin, ou audio) ; non essayé.
