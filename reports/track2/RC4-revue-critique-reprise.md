# RC4 : revue critique du track 2 et plan de reprise

28 nov., vers 22h30. Relecture par la session principale, à la main, sans agent. Chaque constat porte sa preuve (commande lancée ou fichier lu). Ce qui n'a pas été vérifié est dit à la fin.

## En une image
On a construit une très grosse machine (14 sources de candidats, dont un seul modèle appris, plus de 100 variables, un reclasseur) et on la règle au millième depuis cinq heures. Elle est à égalité en tête du classement, mais elle a cessé d'avancer. Le travail récent ajoute des pièces de plus en plus petites à la même machine. Il ne change pas de machine.

## Ce qui tient (vérifié)
1. **Le fichier déposé à 21h53 est valide.** `2128-arbitre-final+f12.csv` passe la fonction `predictions()` du script officiel `data/_officiel/evaluate.py` : 7 000 playlists, 350 000 lignes (commande relancée ce soir).
2. **Le test ressemble à nos données.** On retrouve les 6 scénarios avec les effectifs du règlement (702 / 682 / 710 / 722 / 3 500 / 684), recomptés ce soir sur `playlists_test_input`. Le train compte 1 000 000 de playlists, de 67 titres en moyenne (médiane 51).
3. **La validation locale prédit le public à moins de 0,005 près.** Repères : 0,2017 en local pour 0,199 au public (16h53) ; 0,2009 pour 0,204 (19h45) ; 0,2026 pour 0,206 (21h53) (`docs/decisions.md`). Le rapport RC2 a relu le masquage sur sept points et ne trouve aucune fuite de plus de 0,001. Je l'ai lu, je ne l'ai pas rejoué.

## Ce qui ne va pas (du plus grave au moins grave)

### 1. Le track 2 n'existe pas sur `main`
`git rev-list --count main..lot/track2` = 48 commits jamais fusionnés, plus 18 fichiers non commités (`git status`). Le jury lit le dépôt : aujourd'hui, il n'y voit rien du track 2. C'est contraire à notre propre règle 7 (« on rejoint `main` par `tools/fusionner.mjs` »). Coût pour réparer : faible. Risque si on ne le fait pas : total.

### 2. Personne ne peut refaire le dépôt d'une commande
Le meilleur fichier sort d'une chaîne d'environ 35 scripts (`track2/scripts/`, dont 15 `arbitre_*`). Les candidats ont été produits sur trois machines et échangés par une publication GitHub privée. Les tables ont été refaites plusieurs fois après des corrections. Rien n'enchaîne le tout d'un bout à l'autre. Conséquence : le jour du dépôt final, on ne sait pas reproduire à coup sûr ce qui a fait 0,206, ni le refaire si un fichier se perd.

### 3. Les fuites ont été trouvées tard, une par une
Dans la journée, on a trouvé une fuite par `album` et `artiste` (des morceaux cachés entraient dans la vue), une récence calculée différemment entre V et le test (le classifieur adverse séparait les deux à 0,766), une époque par défaut fausse en 1978 pour 425 181 morceaux, et une fuite par les ex æquo (`etat/candidats.md`, `etat/arbitre.md`, `etat/socle.md`, RC2). Chacune a été corrigée, mais leur nombre montre que la chaîne est fragile. Toute nouvelle variable risque d'en ramener une.

### 4. On s'acharne sur un plateau
- Au public : 0,199 à 16h53, 0,206 à 21h53, soit +0,007 en cinq heures.
- Sur V, les quatre dernières heures ont rendu de +0,0003 à +0,0018 par ajout (`etat/arbitre.md`, « un plateau vers 0,201 »).
- Pistes fermées ce soir pour moins de +0,002 chacune : vagues (+0,11 point hors union), `cooc_pleine` (+0,16), tubes de l'époque (+0,23), lecteurs LLM (+0,0000), 69 signaux (F1, rien), géométrie des vecteurs (E3, rien), taux de réussite (X8, rien).
- Une soixantaine de rapports dans `reports/track2/`. Le ratio effort / gain est le pire de la journée.

### 5. Les modèles appris ne rapportent presque rien comme sources de candidats
Correction après relecture des tickets #20 et #21 : la première version de cette revue disait qu'aucun modèle appris n'était en production. C'est faux. `deuxtours` est un modèle à deux tours appris sur le Mac d'Ethan (ticket #21, « produit scalaire exact du deux tours ») ; `etat/candidats.md`, qui l'appelle « voisinage à deux sauts », se trompe. C'est la source qui rapporte le plus : +0,0018 (`etat/arbitre.md`).
- Le diagnostic chiffré : **57 % des cachés ne sont dans aucune des 14 listes de 300**, et 94 % de ceux-là n'ont ni leur artiste ni leur album parmi les visibles (`etat/candidats.md`, « où se perdent les points »).
- Trois factorisations mesurées comme sources, toutes sous la porte de +2 points hors union :
  - iALS du Mac de Titouan, 128 facteurs : rappel à 300 de 0,219, **+0,59 point** (800 playlists de V impair, ticket #20, ÉTAT 28) ;
  - ALS du PC, 64 facteurs, pondération BM25, morceaux vus au moins 5 fois (R2, essai 1, `scripts/als_mesure.py`) : 0,075 au score seule, rappel à 300 de 16,5 %, **+0,35 point** (+0,34 et +0,36 sur les moitiés impaire et paire ; +0,21 avec `voisins_1000` dans l'union).
- Lecture : les cachés que les comptages ratent, un vecteur de goût les rate aussi. Le manque n'est plus dans les candidats.
- Reste à mesurer : ces modèles comme **variables du reclasseur** (score du couple playlist-morceau), ce qui répond au manque relevé par Y2 (« information par couple »). Les colonnes `als_*` (Mac de Titouan) et `dot_deuxtours_b2` (Mac d'Ethan) sont commandées sur l'union de l'arbitre.

### 6. Le reclasseur apprend sur 3 à 6 % des données
Il est entraîné sur 30 000 à 60 000 playlists de B, alors que le train en compte 1 000 000. Chaque doublement de B a rapporté +0,0011 (`etat/arbitre.md`). Les plis B2 (240 000 playlists) sont prêts pour une partie des sources, mais pas encore branchés.

### 7. La moitié du test est un seul scénario
« Titre + 10 morceaux » fait 3 500 playlists sur 7 000, à 0,204 sur V. Un point gagné là vaut le double d'un point gagné ailleurs. Le travail de la journée a été réparti sur les six scénarios, sans priorité.

## Ce que je n'ai pas vérifié
- Les scores publics (je ne vois pas le classement) et les scores sur V des modèles cités : repris de `docs/decisions.md` et des fichiers d'état, pas recalculés. Le PC n'a que 2,5 Go de mémoire vive libre, et un `SELECT` sur le train à 1 Go de limite tombe en panne de mémoire.
- Les mesures de RC2 : lues, pas rejouées.
- Que le code des Mac (Titouan, Ethan) soit bien dans `lot/track2` en entier.

## Plan de reprise (à choisir)
- **R1. Mettre l'acquis à l'abri** (obligatoire, petit) : commit du travail en cours, `node tools/verif.mjs` au vert, fusion sur `main`, une commande unique qui refait le dépôt à partir des candidats.
- **R2. Modèle appris** (ALS) : comme source, fermé (+0,35 et +0,59 point, porte +2). Comme variable du reclasseur : en cours sur les Mac (`als_*`, `dot_deuxtours_b2`), porte +0,003 au score sur V.
- **R3. Modèle de séquence** (rapport G) pour « titre + 10 » : les 10 premiers dans l'ordre, prédire la suite. Plus lourd, carte graphique.
- **R4. Reclasseur sur 240 000 playlists** (plis B2) : gain attendu d'environ +0,003, sûr mais petit.
- **R5. Un reclasseur dédié à « titre + 10 »**, entraîné et réglé sur ce seul scénario.
- **R6. S'arrêter à 0,206** et mettre l'effort sur la présentation du track 2 au jury (utilité, originalité, pitch), puisque le classement est à égalité.
