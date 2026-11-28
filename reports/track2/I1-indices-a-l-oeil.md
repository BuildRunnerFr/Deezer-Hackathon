# I1 · Quatre indices vus à l'œil, mesurés en grand sur la validation

Mesures du 28 nov. 2026, lecture seule. Décision débloquée : faut-il coder une variable ou une source pour chacun des quatre indices repérés en relisant 12 playlists ratées (`data/_radio/playlists-ratees.md`) ? Modèle de référence : `arbitre-c8s_hybride`, **0,1970** sur V (14 000 playlists).

| Indice | Playlists concernées | Plafond | Estimation réaliste | Verdict |
|---|---|---|---|---|
| 1. Le visible isolé qui tire tout | 11 % des playlists à 5 visibles ou plus (cohérence < 0,35) ; 0,5 % de nos 50 en dépendent | ≈ +0,0003 à +0,0008 | **−0,0002 à −0,0012** si on retire, ≈ 0 si on rétrograde | mort |
| 2. Les sorties récentes | 5,8 % de V (813 playlists « récentes ») ; « rare ET très écouté » : 0,05 % de leurs cachés | +1,4 point de cachés présents dans 300 candidats, sur ces 5,8 % | **−0,0001 à −0,0003** dès qu'on les met dans les 50 | mort |
| 3. La compilation et la version | 56 % des playlists ont un caché sur un album visible (5,5 % des cachés) | ≈ +0,001 | **−0,0042** pour la règle « version de l'album visible » | mort |
| 4. L'orthographe et la langue du titre | 4,0 % des « titre seul », 3,6 % des « titre + 1 » ; genre étranger écrit en français : 0,3 % | +0,0007 (marché des cachés connu d'avance, triche) | **+0,00003** | mort |

## 0. Version simple
Imagine un libraire qui voit un livre de cuisine au milieu de vingt polars. À l'œil, il pense : « erreur de rangement, ignorons-le ». En grand, ces intrus annoncent souvent une vraie partie de la suite, et notre modèle a déjà appris à leur donner leur juste poids. Même chose pour les trois autres indices : ils sont vrais sur les exemples choisis, mais soit rares, soit déjà captés par le modèle, soit hors d'atteinte de toute source honnête. Aucun ne vaut des points ; deux exemples s'expliquent par autre chose (versions et morceaux jamais vus).

## Repères
- **Vue** : ce que les sources ont le droit de lire en validation (entraînement entier + parties visibles). **Compte** d'un morceau = nombre de playlists de la vue qui le contiennent.
- **Cosinus Deezer** : ressemblance de -1 à 1 entre deux vecteurs fournis (`s.vecteurs`). **Cohérence** d'un visible = cosinus entre lui et le centre (moyenne) des autres visibles.
- **Justesse** : part des propositions qui sont vraiment cachées. **Écart V** : variation du score officiel sur V (moyenne harmonique du NDCG@50 et du Recall@50). « Extrapolé » : l'écart mesuré sur l'échantillon, rapporté à toutes les playlists de V concernées.
- **Union des sources** : les 300 premiers candidats de `voisins`, `cooc`, `artiste`, `album`, `deuxtours`, `artiste_vote`, `jumeaux`, `titre`.

## 1. Le visible isolé
Échantillon : 3 000 playlists tirées parmi les 11 232 de V à 5 visibles ou plus ; 2 883 ont au moins 4 visibles avec vecteur (29 697 visibles). Cohérence médiane 0,91 ; 5 % des visibles sont sous 0,51, 1 % sous 0,29.
- **(a) Les cachés ressemblent moins aux visibles isolés, mais l'isolé reste un bon indicateur de sa part.** Cosinus moyen des cachés avec un visible de cohérence ≤ 0,35 (486 visibles) : 0,17 à 0,26 ; avec un visible de cohérence > 0,8 (21 736) : 0,78. Pourtant, l'isolé est le visible le plus proche d'un caché presque aussi souvent que les autres : 0,89 fois sa part équitable, contre 1,02. Il annonce donc un morceau de la suite, pas du bruit. Cachés du même artiste par visible : 1,3 à 1,7 % (isolé) contre 8,0 % (cohérent) ; à artiste unique parmi les visibles : 0,7 % contre 1,6 %.
- **(b) Nos 50 suivent peu les isolés, et ces propositions ne sont guère plus fausses.** Seuil cohérence < 0,35 : 322 playlists sur 2 883 (11,2 %), 676 propositions rattachées (même artiste, même album, ou plus proches de l'isolé que du centre des autres) = 0,47 % des 50, justes à **11,7 %** contre 14,1 % pour les autres propositions des mêmes playlists (19,2 % sur tout l'échantillon). Seuil relatif « médiane − 0,3 » : 25,8 % des playlists, 1,24 % des 50, justes à **18,3 % contre 16,2 %** (plus justes que le reste).
- **(c) Retirer ou rétrograder fait perdre.** Retirer et remplacer par la suite du classement (rangs 51 à 200) : −0,0002 (seuil 0,35, intervalle à 95 % entièrement négatif) à −0,0012 (seuil 0,5 ou relatif). Rétrograder en fin de liste : −0,00002 à −0,0001. Les remplaçants du rang 51 sont moins justes que les rattachés.
- **Titre + 1 visible** (1 206 playlists, cohérence = cosinus entre le visible et le centre des 50 premiers candidats de `titre`) : quand le visible est loin du titre (< 0,3, 96 playlists), **76 % des cachés sont plus proches du visible que du titre**, et nos propositions rattachées au visible sont justes à 11,9 % contre 3,9 %. Les retirer : −0,0007 (< 0,3) à −0,0021 (< 0,7).
- Exemples. « jazz » (ligne 4940, 25 au hasard) : Christian Garros (Bach à la batterie) a une cohérence de 0,77 pour une médiane de 0,95 ; le vecteur Deezer le range dans le jazz, aucun seuil ne l'isole. « love songs » (ligne 9659, Alice) : cohérence 0,41, 90 % de nos 50 rattachés à Alice alors que 21 % seulement des cachés lui ressemblent plus qu'au titre ; c'est l'exception, pas la règle.
- **Verdict : mort.** Aucune variable à coder ; le reclasseur a déjà le cosinus au centre (`Y1` § 4).

## 2. Les sorties récentes
Playlists dont l'époque médiane des visibles (`epoque_validation`) est 2022 ou plus : **813** sur 12 596 qui ont des visibles (60 117 cachés). Comparaison : 3 000 autres tirées au hasard (209 492 cachés). « Très écouté » = `popularity_rank` dans les 10 % les plus hauts des occurrences de la vue (≥ 805 611).
- **Rare ET très écouté : presque vide.** 0,05 % des cachés des playlists récentes (29 morceaux), 0,00 % ailleurs. Au catalogue, seuls 385 morceaux sont à la fois très écoutés, de compte 1 à 20 et datés de 2019 ou après. Parmi les 29 : 96,6 % absents de nos 50, 82,8 % absents de l'union.
- **Les exemples sont des versions, pas des raretés.** Lady Gaga « Abracadabra » : version principale dans 1 199 playlists de la vue (`popularity_rank` 936 006), plus des versions à 120, 33 et 16. JADE « Angel Of My Dreams » : version principale dans 61 playlists, sept autres identifiants à 1 ou 2.
- **Le vrai phénomène : récent ET rare (sans condition d'écoute).** 17,6 % des cachés des playlists récentes sont datés de 2023 ou après et vus dans 20 playlists au plus (1,3 % ailleurs). Sur ces 10 567 cachés : 14,4 % dans nos 50, 41,4 % dans l'union des sources. L'écoute du moment les distingue bien : `popularity_rank` médian 251 881, contre 67 915 pour les 1 151 799 morceaux récents et rares du catalogue.
- **Notre modèle les favorise déjà** : 12,6 % de nos 50 dans ces playlists sont récents et rares, justes à **29,9 %** contre 22,6 % pour les autres.
- **Source « nouveautés du genre »** (morceaux de 2022 ou après, compte 1 à 20, époque ≥ médiane des visibles − 0,5, classés par cosinus au centre des visibles, +1 si même artiste qu'un visible ; trois seuils d'écoute) : 10 premiers justes à 5,1 à 6,3 %, 300 premiers à 1,0 à 1,4 % ; cachés nouveaux hors union : +1,3 à +1,4 point (790 à 844 sur 60 117). Mettre ses 1 ou 3 premiers à la place des derniers de nos 50 : −0,0001 et −0,0003 sur V.
- **Verdict : mort.** Rien à coder ; au mieux 844 cachés de plus dans un réservoir où la justesse tombe à 1 %.

## 3. La compilation et la version
Échantillon : 3 000 playlists de V avec visibles (211 065 cachés).
- **(a)** 5,5 % des cachés sont sur un album dont un morceau est visible ; 56,4 % des playlists en ont au moins un. Par type : `univers_bo` 18,0 % (25 playlists), `albums_recopies` 12,9 % (176), `un_artiste` 9,1 % (272), `religieux` 8,7 % (50), `autre` 6,1 % (591), `humeur` 3,1 %, `sans_titre` 3,0 %, `soiree_evenement` 1,9 %. Par scénario : 25 au hasard 19,7 %, 10 premiers 3,9 à 4,5 %, titre + 1 2,3 %.
- **(b)** 3 773 fois, nous proposons la bonne œuvre (même morceau sous un autre identifiant) dans la mauvaise version. La bonne version est sur un album visible dans **6,4 %** des cas seulement ; la version que nous proposons l'est deux fois plus souvent (13,3 %).
- **(c)** Règle « à œuvre égale, prendre la version d'un album visible » : 3 745 remplacements dans 1 364 playlists ; la nouvelle version est juste à 4,2 %, l'ancienne l'était à 20,1 %. Écart sur l'échantillon −0,0047 (intervalle −0,0055 à −0,0039), **−0,0042 extrapolé à V** (le même chiffre que `Y1` § 6 sur l'ancien mélange).
- **Les albums commencés sont déjà servis** : dans 919 playlists sur 3 000 (un album avec 3 visibles ou plus), 70,5 % des cachés de ces albums sont dans nos 50, et nos propositions issues de ces albums sont justes à 42,4 %.
- Exemple « rockabilly » (ligne 119) : 7 des 23 cachés sont sur l'album visible « Rock by Bill Halley and His Comets » ; **tous les 7 ont un compte de 0** dans la vue (on ne les voit dans aucune autre playlist). Aucune source honnête ne peut les proposer en validation, d'où le filtre « compte ≥ 1 ».
- **Verdict : mort.** Garder la consigne de `Y1` : jamais de substitution de version par règle fixe.

## 4. L'orthographe et la langue du titre
Toutes les playlists « titre seul » (1 404) et « titre + 1 » (1 364) de V. Marché des cachés = marché majoritaire de leurs morceaux (`titres/marche_morceaux_V.npy`). Marché de l'étiquette exacte = celui des playlists d'entraînement entières au même titre canonique (3 au moins), lu dans `titres/marche_playlists_V.npy`. Contrôle : mon marché de famille recalculé égale celui de la session titres dans 93,4 % des cas.
- Les cachés suivent le marché de la famille du titre dans 71,4 % (titre seul) et 73,4 % (titre + 1) des cas, celui de l'étiquette exacte dans 75,4 % (1 257 playlists) et 77,2 % (1 235), celui du visible dans 84,1 % (titre + 1, 1 176).
- **Concernées** (l'étiquette exacte donne un autre marché que sa famille) : 56 « titre seul » (4,0 %) et 49 « titre + 1 » (3,6 %). L'étiquette y a raison 60,7 % contre 28,6 % (titre seul) et 53,1 % contre 36,7 % (titre + 1). Exemples : « pop rock » (étiquette française, famille anglophone, cachés français), « funki » (étiquette française, famille « funk » brésilienne, 97 % de cachés français), « calm » (anglophone, famille « calme » française), « música » (hispanique, famille « musicas » brésilienne).
- **Genre étranger écrit en français** (« latino », « rap us », « reggaeton » et ses fautes, « salsa », « kpop »…) : 103 playlists (3,7 %) ; 1 seule a une étiquette de marché français, 8 (0,3 %) ont des cachés surtout français.
- Exemple « reggeatton » : famille « reggaeton » (5 916 playlists, hispanique) ; l'étiquette exacte (12 playlists) est hispanique elle aussi, alors que 53 % des cachés sont français. L'orthographe ne porte pas le marché.
- **Gain simulé** (liste des morceaux les plus fréquents de la famille, filtrée par marché) : remplacer nos 50 par la liste au marché de l'étiquette sur les 56 « titre seul » concernées : **+0,00003** sur V. Connaître d'avance le marché des cachés pour les 1 404 « titre seul » : +0,0007 (plafond). Sur les 49 « titre + 1 » concernées, nos 50 (0,152) battent toutes les listes simulées (0,047 à 0,076).
- **Verdict : mort.**

## Ce qu'il faut retenir pour la suite
- Aucun des quatre indices n'est à coder. Les exemples ratés relèvent de causes déjà connues : versions (`Y1` § 6, `X6`), morceaux jamais vus (rockabilly), et le hasard personnel de `H2` § 3 (la suite d'une playlist ne se lit pas dans ses premiers morceaux).
- Le modèle c8s gère déjà les deux signaux humains les plus forts : il suit le visible même isolé quand il le faut, et il favorise les morceaux récents et rares dans les playlists récentes.

## Limites
- Échantillons de 3 000 playlists au plus (813 pour l'indice 2, toutes les « titre seul » et « titre + 1 » pour l'indice 4) ; les écarts extrapolés sont des ordres de grandeur. Les plafonds des indices 1 et 3 sont des calculs à la main (remplaçants de justesse moyenne ; erreurs de version corrigées sans faute), pas des scores.
- Les vecteurs Deezer ont peut-être été appris sur nos playlists de validation (`R-radiographie.md` § 8) : les cohérences peuvent être flattées.
- `marche_morceaux_V.npy` et `marche_playlists_V.npy` viennent de la session titres ; aucun code du dépôt ne les écrit, je les ai pris tels quels (le marché de V vide en « titre seul » confirme qu'ils sont tirés de la vue).
- « Très écouté » est défini sur les occurrences de la vue (seuil 805 611) ; sur le catalogue entier le seuil serait 204 379 et concernerait la moitié des cachés, sans pouvoir de tri.
- L'indice 2 suppose `epoque_validation` juste (année estimée, pas une date de sortie).

## Rejouer
Scripts et sorties brutes dans `C:\Users\Adem\AppData\Local\Temp\claude\d030aea2cca265ad\63240507-8ff2-41e0-ae12-b31b223b758e\scratchpad\i1` (dossier temporaire, effacé au redémarrage) : `commun.py`, `i1.py` et `i1b.py` (indice 1), `i2.py` et `i2b.py` (indice 2), `i3.py` et `i3b.py` (indice 3), `i4.py` et `i4b.py` (indice 4), sorties `*.txt` à côté. Lancement : `track2\.venv\Scripts\python.exe -u -X utf8 <script>` depuis `E:\Hack Deezer\track2`. Chacun tient sous 3 minutes ; pic mémoire 1,4 Go (`i2b.py`), les autres sous 1,25 Go.
