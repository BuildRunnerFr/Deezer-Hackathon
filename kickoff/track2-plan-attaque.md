# Track 2 : plan d'attaque

Écrit le 28 nov. 2026, à partir de 14 rapports de recherche (`reports/track2/A` à `N`) et du fichier de test réel. Les gains cités viennent de concours et d'articles passés : des repères, pas des mesures chez nous. Rien n'est entraîné avant la validation de ce plan par Adem.

## Le problème
Pour 7 000 playlists dont on voit le début, proposer 50 morceaux. On est noté sur les morceaux cachés, par la moyenne harmonique du rappel (combien on en retrouve) et du NDCG (retrouvés en haut de liste). Le classement final porte sur une partie du test qu'on ne voit jamais. En tête aujourd'hui : 0,180 et 0,172.

On ne sait pas encore où se perdent les points. Tant qu'on ne le sait pas, tout chantier est un pari. La première heure sert donc à mesurer, pas à construire.

## Les six questions qui décident de la stratégie
| N° | Question | L'expérience la moins chère | Ce que ça décide |
|---|---|---|---|
| 1 | **Comment le test a-t-il été fabriqué ?** Longueur des playlists, nombre de morceaux cachés, tri des lignes, playlists jumelles avec l'entraînement | Comparer le fichier de test aux playlists d'entraînement ; entraîner un petit classifieur à les distinguer | La fidélité de notre banc. Si elle est mauvaise, toutes nos décisions sont fausses. Le tri des lignes, s'il s'explique, devient une information gratuite |
| 2 | **Notre score local prédit-il le score public ?** | Trois dépôts de modèles très différents, comparés à leur score local | Si oui, on décide en local et on économise les dépôts. Si non, on revient à la question 1 |
| 3 | **Où est le plafond ?** Parmi les morceaux cachés, combien sont atteignables par chaque source de candidats | Pour chaque source, le rappel sur 300 candidats, par scénario | Si le plafond est bas, on investit dans de nouvelles sources. S'il est haut et le score bas, on investit dans le classement |
| 4 | **L'ordre des morceaux compte-t-il ?** | Mélanger l'ordre des morceaux visibles en validation, relancer le même modèle | Si le score ne bouge pas, pas de modèle de séquence, et la nuit de carte graphique sert à autre chose |
| 5 | **Que vaut le titre ?** Part des titres du test qui ont un jumeau exact dans l'entraînement | Un comptage | Au-dessus de 80 %, compter suffit. En dessous de 50 %, il faut du sens : encodeur, puis essaim LLM |
| 6 | **Les vecteurs de Deezer savent-ils quelque chose que nos playlists ne disent pas ?** Et flattent-ils notre score local ? | Leur rappel seul, puis ajouté à la cooccurrence ; un dépôt dédié | Leur place : source de candidats, simple variable, ou base du transformer |

## La méthode
Une boucle, toujours la même :
1. **Mesurer** où on perd : par scénario, par longueur, entre morceaux connus et rares.
2. **Nommer le plus gros trou** et la cause la plus probable.
3. **Construire seulement ce qui le bouche**, avec le résultat attendu écrit avant.
4. **Vérifier** sur le banc. Gardé si +0,002 sur deux moitiés de validation, sans perte sur « titre + 10 ». Sinon annulé, et on note pourquoi.

Chaque essai laisse une ligne au journal. Une prédiction ratée vaut autant qu'une réussie : elle dit que notre modèle du problème est faux.

## Ce qu'on sait déjà
- Un point de rappel vaut le double d'un point de NDCG dans notre score. Trouver un morceau de plus rapporte plus que mieux ordonner.
- La moitié du test est un seul scénario : « titre + 10 premiers morceaux ».
- 80 % des playlists du test ont un titre ; les titres sont courts, en minuscules, sur trois marchés (français, brésilien, hispanique).
- L'ordre des lignes du fichier de test n'est pas aléatoire (mesuré).
- Le schéma qui gagne ces défis, y compris en 2026 : plusieurs sources de candidats, un mélange par scénario, un reclassement appris. Les techniques récentes y entrent comme sources de plus.

## Les phases
| Phase | Contenu | Fin |
|---|---|---|
| **A. Diagnostic** | Questions 1, 4, 5 sur les vraies données ; cache ; banc recalé sur le vrai test | Point de décision n°1 avec Adem |
| **B. Instruments** | Deux sources sûres dans tous les cas (morceaux souvent réunis, playlists voisines), qui servent aussi d'appareils de mesure ; trois dépôts de calage | Questions 2 et 3 tranchées ; point de décision n°2 |
| **C. Combler les trous** | La boucle ci-dessus, chantier par chantier, dans l'ordre que les mesures imposent : titre, vecteurs Deezer, mélange, reclassement | Dépôt reclassé samedi soir |
| **D. Nuit** | Les paris longs qui ont passé leur porte d'entrée ; essais automatiques | Dimanche 8h30 |
| **E. Fin** | Modèles recalculés sur toutes les données, dépôt sûr à 9h, dépôt final, rien après 11h05 | Dimanche 11h05 |

Portes d'entrée des paris coûteux :
- **Transformer de Deezer** : seulement si l'ordre compte (question 4), et si une époque sur 200 000 playlists bat la moyenne des vecteurs Deezer.
- **Essaim LLM sur les titres** : seulement si la question 5 montre un manque, et si 600 playlists de validation gagnent 0,010.
- **Données externes** (autorisées par Adem) : en dernier. Le jeu public de Spotify est américain et date de 2017.

## Organisation
Cette session décide, dépose au classement et tient Adem informé. Le travail part dans des sessions orchestratrices, lancées quand leur phase commence et pas avant :
- `t2-socle` (lancée) : phase A.
- `t2-candidats` : phase B, puis les sources classiques.
- `t2-titre`, `t2-vecteurs`, `t2-melange` : phase C, dans l'ordre décidé au point n°2.

Règles communes : le cache est construit une fois (`C:\Users\Adem\deezer-cache\`) ; chaque source écrit ses candidats au même format ; deux calculs lourds au plus, un seul sur la carte graphique ; aucune session ne dépose.

## Les risques
1. Notre banc ne ressemble pas au vrai test (question 1).
2. Les vecteurs Deezer flattent le score local (question 6).
3. Mémoire de 15,7 Go : tout calcul se fait par morceaux.
4. Quota de l'abonnement épuisé en pleine nuit par trop d'agents : consommation vérifiée après chaque vague.
5. Choisir d'après le classement public : 0,004 à 0,017 de gain illusoire. Leçon de l'EAC (+35 % annoncés, +6 % réels).

## Ce qu'on ne fait pas
Réseaux de graphes, BERT4Rec, modèles génératifs à identifiants appris, LLM comme reclasseur final, audio seul, calcul sur un service en ligne : écartés par les rapports, sources à l'appui.
