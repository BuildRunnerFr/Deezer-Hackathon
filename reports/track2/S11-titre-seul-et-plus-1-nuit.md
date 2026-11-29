# S11 · « Titre seul » et « titre + 1 » : autopsie de h12 et essais de reclassement (nuit du 28 au 29 nov.)

Décision débloquée : faut-il retoucher le classement final sur nos deux pires scénarios (20 % du test) avant le gel ? **Réponse : non.** Aucun des quelque 70 essais (32 mélanges simples, 22 trieurs, 18 réglages choisis sur les paires) ne gagne sur les playlists impaires de V avec un intervalle à 95 % au-dessus de 0. Rien n'est à brancher dans la chaîne.

## Les mots utilisés
- **h12** : le classement `arbitre-h12` (le reclasseur, un modèle qui trie les candidats de toutes nos sources). On part de ses 200 premiers morceaux par playlist.
- **Caché** : un morceau de la playlist que l'on doit retrouver. **Score** : moyenne harmonique du NDCG@50 (les bons morceaux comptent plus en haut de liste) et du Recall@50 (part des cachés retrouvés dans nos 50).
- **Famille** : les playlists d'entraînement qui portent le même titre une fois nettoyé. **Graine** : le seul morceau visible en « titre + 1 ».
- **Paires / impaires** : playlists de V de numéro de ligne pair ou impair. On règle sur les paires et on juge sur les impaires. **Intervalle à 95 %** : fourchette de l'écart obtenue en retirant les playlists au hasard (`banc.comparer`). Un essai est retenu seulement si toute la fourchette est au-dessus de 0.
- **Sans fuite** : les familles et les playlists de la graine sont lues dans l'entraînement, **moins toutes les playlists de B, V et V2**, dont les parties cachées sont la vérité. C'est plus strict que la vue des sources, qui garde leurs parties visibles (8 % de membres en moins).

## 1. Autopsie de h12 (V entier)
Script : `autopsie.py`, sortie `autopsie.txt`, 20 s, 0,31 Go.

| | Titre seul (1 404) | Titre + 1 (1 364) |
|---|---|---|
| Score h12 (NDCG / Recall) | **0,1054** (0,135 / 0,086) | **0,1738** (0,224 / 0,142) |
| Cachés dans nos 50 | 8,6 % | 14,2 % |
| Cachés aux rangs 51 à 200 de h12 | 9,0 % | 12,9 % |
| Cachés vus dans l'entraînement mais absents des 200 | **75,5 %** | **66,1 %** |
| Cachés jamais vus dans l'entraînement | 6,8 % | 6,7 % |

(Parts en « rappel pondéré » : chaque caché compte 1/m, m = nombre de cachés de sa playlist.)

- **Le classement n'est pas le goulot.** Les trois quarts des cachés ne sont même pas dans les 200 candidats. Réordonner les 200 ne peut jouer que sur 9 à 13 % des cachés, et h12 les trie déjà assez bien.
- **Titres connus ou inconnus.** En titre seul, 3,8 % des titres n'ont aucune famille et font 0,039. Les petites familles (1 à 19 playlists) sont les meilleures (0,137 à 0,152). Les grandes (200 et plus, la moitié des cas) tombent à 0,08-0,09. Les titres « sans signal » (15 %, « musique », « ❤ ») font 0,030, et les familles « éparpillées » (45 %) 0,080. En titre + 1, l'effet du titre s'efface : 0,16 à 0,21 quelle que soit la famille.
- **Popularité.** Médiane de présence (nombre de playlists qui contiennent le morceau) en titre seul : 2 013 pour nos 50, 1 175 pour les cachés retrouvés, **124 pour les cachés ratés**. En titre + 1 : 798, 629 et 101. Ce qu'on rate est de la traîne. Pousser les morceaux moins connus dans nos 50 ne paie pas (voir § 3, `pop`).
- **Marché.** La France fait 44 % des titres seuls, à 0,081 (Brésil 0,124, hispanique 0,157). En titre + 1 : France 0,144, Brésil 0,214. Même constat que W1.
- **Époque.** Les cachés retrouvés et ratés ont la même époque (médiane 2014,7 contre 2015,1 en titre seul ; 2015,7 contre 2014,7 en titre + 1). L'époque ne départage rien ici.
- **Longueur.** La place dans le fichier suit le nombre de cachés (corrélation de rangs 0,85 et 0,84). Les playlists courtes (35 à 49 cachés) font 0,114 et 0,207. Les longues (130 et plus) font 0,078 et 0,106, avec un NDCG élevé mais un Recall plafonné à 50/m.

## 2. Les pistes (au moins 5, dont plusieurs hors des évidences)
| # | Piste | Idée | Testée ? |
|---|---|---|---|
| 1 | Famille pondérée par la longueur probable | Les membres de la famille comptent d'autant plus que leur nombre d'albums ressemble à celui estimé pour la cible (lu dans la place du fichier, `albums_estimes`). Une playlist de 2 albums ne se remplit pas comme une de 40. | oui (`f_len`, au morceau, à l'album, à l'artiste) |
| 2 | Jumelles pondérées par leur typicité | Un membre « central » de la famille (ses morceaux sont fréquents dans la famille) pèse plus qu'un membre fourre-tout. | oui (`f_typ`) |
| 3 | Ce qui suit la graine | Dans les playlists qui contiennent la graine, les morceaux placés 1 à 10 rangs après elle, avec un poids 5 fois plus fort quand la voisine porte le même titre. | oui (`g_suite`, `g_suite_meme`) |
| 4 | La graine en tête chez la voisine | Ne garder que les voisines où la graine est aussi parmi les 3 premiers morceaux, et leurs 25 premiers morceaux. Notre graine est le 1er morceau. | oui (`g_tete`) |
| 5 | Voisines de la graine de même titre | La part des playlists « graine + même titre » qui contiennent le candidat (l'intersection de RC3, ici en variable). | oui (`g_meme`) |
| 6 | Source graine × titre de RC3 | Le rang dans la liste RC3 (0,1544 seule), et ses 100 premiers ajoutés aux candidats. | oui (`rang_rc3`) |
| 7 | Répétition d'artiste | Le k-ième morceau d'un même artiste dans la liste de h12 est rétrogradé. | oui (`rep_artiste`) |
| 8 | Un trieur propre à chaque scénario | h12 est appris sur tous les scénarios. Un petit trieur appris sur ces seules playlists, en partant de h12 (« résiduel ») et avec toutes les variables ci-dessus. | oui |
| 9 | Nombre de morceaux à prendre par famille | Quota entre la famille et la popularité du marché, selon l'entropie de la famille. | non : couvert par le trieur (n_fam, forme) |
| 10 | Transduction sur le test | Les playlists du test « titre + 10 » de même titre qu'une « titre seul » donnent leurs morceaux visibles comme famille. | non : déjà dans la vue du test, donc dans `titre` |

## 3. Mesures (jugées sur les impaires)
Scripts : `traits.py` (variables, 288 s et 644 s, 0,57 et 0,83 Go au plus), `modele.py` (sorties `modele_titre_seul.txt`, `modele_titre_1.txt`), `choix_titre1.txt` (sortie de `choix_titre1.py`). Base h12 sur les impaires : **0,1059** en titre seul (703 playlists), **0,1731** en titre + 1 (684).

**Mélanges simples** (score = z de h12 + λ × la variable centrée-réduite dans la playlist, λ choisi sur les paires) :

| Variable | Titre seul : écart sur les impaires [95 %] | Titre + 1 |
|---|---|---|
| f_fam (famille, compte simple) | +0,0005 [−0,0007 ; +0,0018] | −0,0003 [−0,0009 ; +0,0002] |
| f_len (longueur probable) | +0,0002 [−0,0011 ; +0,0015] | +0,0003 [−0,0011 ; +0,0017] |
| f_typ (typicité) | +0,0003 [−0,0010 ; +0,0018] | −0,0006 [−0,0014 ; +0,0002] |
| f_fam_alb (album de la famille) | −0,0004 | **−0,0016** [−0,0029 ; −0,0004] |
| rang_rc3 | −0,0003 | +0,0005 [−0,0009 ; +0,0019] |
| pop | −0,0003 | aucun λ ne gagne sur les paires |
| g_meme | — | +0,0007 [−0,0000 ; +0,0015] |
| g_tete | — | +0,0003 [−0,0005 ; +0,0010] |
| g_suite, g_suite_meme | — | −0,0007 [−0,0013 ; −0,0001] |
| rep_artiste | −0,0001 | −0,0000 |

**Petit trieur LightGBM** (lambdarank, appris sur les paires, moyenne de 3 tirages) :

| Essai | Titre seul | Titre + 1 |
|---|---|---|
| Contrôle : z et rang de h12 seuls | −0,0056 [−0,0070 ; −0,0041] | −0,0052 [−0,0070 ; −0,0034] |
| Toutes les variables | −0,0060 | −0,0008 [−0,0032 ; +0,0015] |
| Résiduel (part de h12), toutes, 300 arbres | −0,0035 | +0,0002 [−0,0018 ; +0,0022] |
| Résiduel, sans RC3, 300 arbres | −0,0032 | +0,0004 [−0,0016 ; +0,0024] |
| Contre-épreuve : appris sur les impaires, noté sur les paires, résiduel toutes | −0,0010 [−0,0025 ; +0,0006] | +0,0019 [+0,0007 ; +0,0031] |

**Titre + 1, réglage choisi sans voir les impaires** (`choix_titre1.py`). Les paires sont coupées en deux, chaque réglage est appris sur une moitié et noté sur l'autre. Sur 18 réglages, le meilleur est « résiduel réduit, 600 arbres » (+0,0031 en moyenne sur les paires). **Jugement unique sur les impaires : −0,0005 [−0,0028 ; +0,0018].** Estimation croisée sur les 1 364 playlists (chaque playlist notée par un modèle qui ne l'a pas vue) : +0,0004 [−0,0010 ; +0,0018].

Lecture :
- **Titre seul : aucun signal.** Tous les mélanges restent à ±0,0005 dans le bruit, et tout trieur appris perd. Même le contrôle perd 0,0056 : 700 playlists ne suffisent pas pour réapprendre l'ordre de h12. RC3 concluait déjà au plafond, c'est confirmé avec des variables nouvelles (longueur probable, typicité).
- **Titre + 1 : au plus +0,001, non prouvé.** Les gains vus sur les paires (+0,002 à +0,005) ne se retrouvent pas sur les impaires. La contre-épreuve à +0,0019 et l'estimation croisée à +0,0004 vont dans le même sens : un effet réel, s'il existe, est sous +0,001 sur le scénario, soit moins de +0,0001 au global. Les variables les plus utilisées après h12 sont `g_meme` (3,9 % du gain), la place dans le fichier et `f_len_alb`.
- **Pourquoi.** h12 a déjà, sous d'autres noms, le titre (`titre`, `titre_passe2`), la graine (`voisins`, `cooc`, `suites`), l'album et l'artiste. Et 66 à 75 % des cachés ne sont pas dans les 200 : réordonner ne peut pas les faire apparaître.

## 4. Ce qu'on fait
1. **Rien à brancher** pour ces deux scénarios dans le dépôt final. h12 reste tel quel.
2. Si du temps se libère, le seul levier mesurable est **la profondeur des candidats**, pas le tri : 75 % (titre seul) et 66 % (titre + 1) des cachés sont hors des 200. C'est l'expérience 1 de RN1 (sources à 1 000 candidats, puis un pré-classeur).
3. Fermé par ces mesures : poids des familles par longueur probable ou par typicité, suites de la graine, graine en tête, répétition d'artiste, recalibrage de la popularité, trieur propre au scénario.

## Limites
- Une seule découpe (V), environ 700 playlists jugées par scénario : le bruit est de ±0,001 à ±0,002 sur un écart.
- Familles et voisines lues sans les playlists de B, V et V2 (8 % de membres en moins). C'est plus strict que la vue des sources et peut affaiblir un peu `f_*` et `g_*`.
- Les familles de plus de 6 000 playlists et les graines présentes dans plus de 2 000 playlists sont tirées au hasard à ces plafonds (graine 0).
- Aucun regard sur V2 ni sur le test. Aucun appel à un LLM ni à une API payante.

## Rejouer
Depuis `E:\Hack Deezer\track2`, avec `uv run --no-sync python -X utf8 ..\data\_scratch\froid\<script>`, dans cet ordre : `autopsie.py`, `traits.py titre_seul`, `traits.py titre_1`, `modele.py titre_seul`, `modele.py titre_1`, `choix_titre1.py`. Outils communs : `commun.py`. Les comptes de la vue (`comptes_vue.npy`) sont recalculés à partir de l'entraînement, moins les parties cachées de B, V et V2. Pic mémoire 0,83 Go : aucun verrou pris, l'autre session tenait la place « lourde » et la mémoire libre n'en permettait pas une seconde.
