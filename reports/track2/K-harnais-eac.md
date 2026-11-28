# K · Ce qu'on reprend du harnais EAC pour le track 2

Décision débloquée : quels fichiers du hackathon EAC (21-22 nov. 2026) copier dans `E:\Hack Deezer` pour piloter le défi de complétion de playlist. Inventaire en lecture seule, fait le 28 nov. 2026. `[?]` = non vérifié.

## 1. L'EAC en trois lignes
- European AI Championship, Paris, équipe MasterChickenHack (Adem, Titouan, Yassir). Trois défis à classement, tous obligatoires : T1 localiser un filigrane dans une image, T2 dire quelles API servent le même modèle, T3 faire oublier 3 500 images à un modèle.
- Classement public le 22/11 vers 11 h : 3e, score global 0,96 ; T1 0,8252 (1er), T2 1,00, T3 0,4227 (`E:\EAC\README.md`). Classement final sur les 70 % cachés : [?].
- Moyens : 6 à 10 cartes H200 louées et le cluster Jülich, pilotés par SSH depuis le PC ; une vingtaine de sessions Claude en parallèle sur une nuit.

## 2. Architecture du harnais EAC
Image simple : un cahier de règles, un tableau d'affichage par défi, un guichet unique pour envoyer, et un contrôleur qui refait les calculs avant chaque envoi. Presque tout tient dans des règles écrites et des scripts d'un soir ; il n'y a ni hook, ni agent, ni skill dans le dépôt (`E:\EAC\.claude` ne contient que `scheduled_tasks.lock`).

| Fichier | Taille, date | Ce qu'il fait |
|---|---|---|
| `E:\EAC\CLAUDE.md` | 15 987 o, 22/11 | Mission, protocole du bus (GitHub Issues), boucle « mesurer, critiquer, corriger », règles de calcul, 24 décisions datées |
| `E:\EAC\AGENTS.md` | 204 o, 21/11 | Renvoie Codex et Cursor vers `CLAUDE.md` |
| `E:\EAC\docs\decisions.md` | 1 888 o, 22/11 | Journal daté, une ligne par décision |
| `E:\EAC\docs\BRIEF-T3.md`, `BRIEF-T1.md` | 6 820 et 10 012 o, 21/11 | Contexte commun donné à chaque sous-session d'un défi : tâche, formule du score, déjà mesuré, calcul, interdits, livrables |
| `E:\EAC\tracks\t3-unlearning\CONTEXTE.md` (un par défi) | 738 o, 21/11 | État du défi : méthode, score local, score public, qui. Resté vide sur T3 |
| `E:\EAC\equipe\adem.md` | 10 546 o, 22/11 | Fiche par personne, devenue la passation de l'orchestrateur (scores, sessions, règles) |
| `E:\EAC\reports\t3-tableau.md`, `t1-tableau.md` | 20 583 et 7 719 o, 22/11 | Tableau des candidats : mesures locales, sha256, score réel |
| `E:\EAC\tracks\t3-unlearning\t3-sondes\journal.md` | 2 745 o, 22/11 | Journal des envois : prédiction écrite avant, score reçu après, conclusion |
| `E:\EAC\reports\critique\` | 114 fichiers | Un rapport par tour de critique (`<défi>-tour<N>.md`) et ses scripts rejouables |
| `E:\EAC\reports\critique\t1-verification.md` | 59 208 o, 22/11 | Rapport du vérificateur indépendant : scores recalculés, fuites trouvées, feu vert ou refus |
| `E:\EAC\tracks\t1-watermark\serveur\t1-verificateur\verif.py` | 16 618 o, 21/11 | Score officiel réécrit sans le code des auteurs ; `boot` et `boot_diff` (l. 35 et 42) : intervalle à 95 % d'un écart apparié ; réserve `index % 5 == 0` |
| `E:\EAC\tracks\t2-model-equality\serveur\soumissions\verif_csv.py` | 1 766 o, 22/11 | Compare un CSV candidat au dernier CSV accepté : format, puis « exactement le changement annoncé » |
| `E:\EAC\tracks\t3-unlearning\serveur\orchestrateur\sub.sh`, `file.sh`, `relais_file.sh` | 456, 127, 296 o | Envoi par `curl` avec attente sur refus 429, clé masquée dans la sortie ; file d'envoi en chaîne |
| `E:\EAC\tracks\t2-model-equality\serveur\soumissions\arme_0529.sh` | 214 o, 22/11 | Envoi armé pour une heure précise, fichier modifiable jusqu'au dernier moment |
| `E:\EAC\tracks\t3-unlearning\serveur\t3-simulateur\queue.sh` | 1 289 o, 21/11 | File d'attente GPU : lance chaque ligne de `queue.txt` quand la carte a la place, sous un plafond de mémoire |
| `E:\EAC\tracks\t3-unlearning\serveur\t3-methodes\code\finish.sh` | 672 o, 22/11 | Attend la fin d'un entraînement, écrit le candidat, le mesure, le valide, note sha256 et taille dans une ligne de tableau |
| `E:\EAC\tools\validators\validate_t1.py`, `validate_t2.py`, `validate_t3.py` | 3 à 4 ko, 21/11 | Contrôle du format avant envoi, en Python standard |
| `E:\EAC\reports\titouan\submissions-ops.md` | 35 493 o, 21/11 | Fiabilité des envois : liste de contrôle par envoi (§3), risques (§10), liste finale de la dernière heure (§11), tours de garde de nuit (§9) |
| `E:\EAC-lab\remote\` | 150 scripts + `msg\` (28 messages) | Scripts jetables `s1.sh` à `s84.sh`, `vague2.sh` à `vague12f.sh`, envoyés par SSH ; brouillons des messages postés sur les issues |
| `E:\EAC-lab\sauvegarde-t1\`, `sauvegarde-t3\` | 5 fichiers de 16,7 Mo ; 19 de 343 Mo | Copie sur le PC de chaque fichier envoyé |

- **`E:\EAC-budget`** : une seconde copie de travail (worktree git) du même dépôt, sur la branche `t2/budget-cycle3`, figée le 22/11 à 4 h 38. « Budget » désigne les 100 questions autorisées par API du défi T2. Aucun suivi de dépense de calcul ou de jetons n'y figure, ni ailleurs dans l'EAC.
- **`E:\EAC-lab`** : l'atelier hors dépôt (données, environnements, poids : environ 25 Go). `wt-t2-adem` est une troisième copie de travail (`t2/adem-pipeline-v4`).
- Organisation par défi : `E:\EAC\tracks\<défi>\` avec un sous-dossier par session (`t3-methodes`, `t3-verificateur`…) et `serveur\` (code rapatrié des machines louées). Branches `<défi>/<sujet>`, 40 branches, 265 commits.

## 3. Ce qui sert à un défi à classement
- **Boucle d'expériences** : `E:\EAC\CLAUDE.md` l. 38-44. Chaque idée devient une mesure courte, postée avec la sortie de commande ; un agent critique séparé propose au plus 5 expériences ; une piste hors des réponses évidentes par tour.
- **Journal et tableau** : tenus à la main par chaque session, en Markdown. Aucun journal écrit par la machine.
- **Envois** : une seule session émettrice par défi ; les autres déposent chemin, sha256, mesures et ce qui change ; annonce avant et après. La session qui a produit un fichier ne l'envoie jamais.
- **Règle d'envoi** (décisions du 21/11 19:46 et du 22/11 04:17) : un candidat part si son écart apparié contre le fichier en ligne a un intervalle à 95 % qui exclut 0 et si le vérificateur a écrit son feu vert.
- **Validation locale** : une réserve fixe, jamais utilisée pour régler. Sur T1 elle a prédit le score public à ± 0,005, cinq fois de suite (`E:\EAC\equipe\adem.md`).
- **Fuites** : le vérificateur relit le code et refuse de choisir une source sur des images qu'elle a apprises (candidat 3 refusé : annoncé gagnant, recalculé perdant de 0,02 à 0,05) ; recherche de doublons entre réserve, train et test (`dups.py`).
- **Reprise après plantage** : points de contrôle fréquents, fichiers rapatriés sur le PC, passation écrite pour qu'une session neuve reprenne. Aucun outil générique de reprise.
- **Nuit** : `queue.sh` remplit la carte sans dépasser un plafond ; `finish.sh` enchaîne mesure et validation sans personne ; `arme_*.sh` envoie à l'heure dite.
- **Surveillance** : rien d'automatique. États relevés par scripts jetables (`etat4.sh`), messages rédigés puis postés sur les issues GitHub. Des tâches planifiées ont existé (`scheduled_tasks.lock`), contenu [?].
- **Répartition** : une mission unique par session et une machine attitrée (tableau « Sessions gardées » de `E:\EAC\equipe\adem.md`) ; un vérificateur et un critique par défi, qui ne produisent pas de candidat.
- **Plafonds de dépense** : aucun fichier. Seules traces : la règle « un seul GPU » sur Jülich et le passage des sessions en « Opus 5.5 Medium » le 22/11 à 7 h 40.

## 4. Leçons écrites
Aucune rétro EAC n'existe : `C:\Users\Adem\claude-config\hackathons\` ne contient que `2026-10-accel-paris.md`. Les leçons ci-dessous viennent des décisions datées et des rapports de critique.

Ce qui a coûté :
1. Des envois non annoncés ont repoussé les meilleurs fichiers, le délai étant partagé (décision du 22/11 01:00).
2. L'orchestratrice s'est engorgée : elle attendait chaque créneau d'envoi en bloquant, sa boîte de réception s'empilait (22/11 03:13). L'envoi a dû passer à une session relais.
3. Une méthode T2 valait 0,842 sur des mondes simulés et 0,111 dans un cas réaliste ; « rien n'a touché le réel » pendant des heures. Premier score T2 à 22 h 39 seulement.
4. Un score local construit avec les mêmes modèles que le candidat le flatte : + 35 % annoncé, + 6 % au serveur (`E:\EAC\reports\critique\t3-tour-plateau.md`).
5. Calcul : 4 jobs lancés et 3 en file sur Jülich alors que la règle était un nœud par équipe (risque d'exclusion) ; cinq machines louées tombées d'un coup à 5 h 15.
6. État dispersé : `CONTEXTE.md` jamais rempli sur T3, la passation est devenue un tableau à cellules géantes, 150 scripts numérotés sans index.
7. Un `pkill -f` dont le motif figure dans sa propre commande tue la session qui le lance.

Ce qui a marché : la réserve fixe ; le vérificateur séparé ; la prédiction écrite avant chaque envoi ; les sondes qui ne changent qu'une chose ; n'envoyer que des fichiers qu'on accepterait comme fichier final, le public ne couvrant qu'une partie du test.
Correctifs prévus : aucun n'est écrit.

## 5. Différences avec `E:\Hack Deezer`
| Sujet | EAC | Hack Deezer | Verdict |
|---|---|---|---|
| Bus entre agents | Issues GitHub #2 à #5 | Tickets de lot, `tools\lot.mjs`, `tools\etat-build.mjs` | Doublon, garder Deezer |
| Messages au propriétaire | À la main | `tools\journal-push.mjs` (Discord, 60 s) et « État du build » toutes les 10 min | Deezer en avance ; il y manque la ligne du score track 2 |
| Fusion et preuve | Règle écrite | `tools\verif.mjs`, `tools\fusionner.mjs`, garde-fou, hook de fin de réponse (`.claude\` illisible pour moi [?]) | Deezer en avance |
| Données hors git | `.gitignore` | `.gitignore` + `.githooks\pre-commit` (données, plus de 2 Mo) | Deezer en avance |
| Score local | Réécrit par défi | `E:\Hack Deezer\track2\src\banc\` : `evaluer` par scénario, `soumettre` avec contrôle du CSV | Doublon, garder Deezer |
| Décisions | `docs\decisions.md` | `docs\decisions.md` | Doublon |
| Journal d'expériences, tableau des scores | Markdown à la main | Absent | **Manque** |
| Journal des envois (prédiction, sha256, score public) | `journal.md` | Absent | **Manque** |
| Comparaison de deux modèles avec intervalle | `verif.py` | Absent : `evaluer` donne un seul chiffre | **Manque** |
| Émetteur unique, vérificateur séparé, critique par tour | `CLAUDE.md` | Absent | **Manque** |
| File d'attente GPU avec plafond | `queue.sh` | Absent | **Manque** (une seule carte de 8 Go) |
| Brief commun des sous-sessions | `BRIEF-T3.md` | `kickoff\track2-attendus.md` couvre la tâche, pas les règles de travail | Manque en partie |
| Liste de contrôle de la dernière heure | `submissions-ops.md` §11 | Absent | **Manque** |

Point de friction : la règle 1 de Deezer (un lot = un ticket) est trop lente pour une expérience de dix minutes. À l'EAC, une issue par défi recevait un commentaire de 3 lignes par résultat. Proposition : un ticket par piste de modèle, les expériences en commentaires.

## 6. Recommandation : quoi copier, dans l'ordre
On reprend surtout des règles et trois petits mécanismes, à réécrire en Python dans `banc` plutôt qu'à copier en bash. Total estimé : 3 h à un seul, 1 h en parallèle (estimation).

| # | Source → cible | À changer | Temps |
|---|---|---|---|
| 1 | `E:\EAC\CLAUDE.md` l. 38-44 et décisions 01:00, 19:05, 04:17 → nouvelle section « Track 2 : boucle de classement » de `E:\Hack Deezer\CLAUDE.md` | Délai 10 min → 1 h (une vingtaine de créneaux en tout) ; numéros d'issues ; retirer Jülich, H200, budget T2 ; ajouter « un ticket par piste » | 15 min |
| 2 | `E:\EAC\tracks\t3-unlearning\serveur\t3-methodes\code\finish.sh` (idée) → `E:\Hack Deezer\track2\src\banc\cli.py` : `evaluer` ajoute une ligne dans `E:\Hack Deezer\data\experiences\journal.jsonl` | Tout réécrire : modèle, réglages, graine, score par scénario, durée, commit. Fichier hors git (donnée générée) | 30 min |
| 3 | `E:\EAC\tracks\t1-watermark\serveur\t1-verificateur\verif.py` (`boot_diff`, réserve) → `E:\Hack Deezer\track2\src\banc\comparer.py` | Le score est une moyenne harmonique de deux moyennes : retirer les playlists au hasard puis recalculer NDCG, Recall et leur moyenne harmonique, par scénario. Réserve fixe de playlists jamais utilisée pour régler | 45 min |
| 4 | `E:\EAC\tracks\t3-unlearning\t3-sondes\journal.md` (colonnes) → `E:\Hack Deezer\reports\track2\envois.md` | Colonnes : heure, fichier, sha256, ce qui change, score local, prédiction, score public, conclusion. Tenir l'écart local / public | 10 min |
| 5 | `E:\EAC\tracks\t2-model-equality\serveur\soumissions\verif_csv.py` → `E:\Hack Deezer\track2\src\banc\soumission.py` | Garder l'idée « comparer au dernier CSV accepté » : part des playlists changées, recouvrement des 50 titres. Le contrôle de format existe déjà | 20 min |
| 6 | `E:\EAC\tracks\t3-unlearning\serveur\t3-simulateur\queue.sh` → `E:\Hack Deezer\tools\file-calcul.mjs` | Réécrire pour Windows (le script lit `/proc`) ; plafond 20 000 Mo → environ 7 000 Mo ; ajouter un plafond de mémoire vive (15,7 Go) ; chemins `~/eac/t3` | 45 min |
| 7 | `E:\EAC\docs\BRIEF-T3.md` (7 rubriques) → `E:\Hack Deezer\docs\BRIEF-TRACK2.md` | Tout le contenu ; renvoyer à `kickoff\track2-attendus.md` ; garder « aucun envoi, ne lis pas `.env`, chaque chiffre collé d'une sortie » | 20 min |
| 8 | `E:\EAC\reports\titouan\submissions-ops.md` §3, §10, §11 → `E:\Hack Deezer\docs\track2-envois.md` | Garder : sha256 annoncé, « délai dépassé : regarder le classement avant de renvoyer », dernier envoi bien avant midi. Retirer T1, T2, T3, Jülich | 15 min |
| 9 | `E:\Hack Deezer\tools\etat-build.mjs` (existant) : y lire le journal du n° 2 | Une ligne « track 2 : meilleur local, meilleur public, calculs en cours » dans le message Discord | 20 min |
| 10 | `E:\EAC\tracks\t2-model-equality\serveur\soumissions\arme_0529.sh` et `sub_t2r.sh` → `E:\Hack Deezer\tools\` | Seulement si le site accepte un envoi par commande [?] ; sinon l'envoi reste manuel sur « Mes soumissions » | 20 min |

À ne pas reprendre :
- `E:\EAC-lab\remote\` en entier (scripts jetables, hôtes et chemins codés en dur) et tout `serveur\`.
- Jülich et H200 : `j.sh`, `teammate.sh`, `*.sbatch`, `h200_setup.sh`, `E:\EAC\reports\notes\connexion-cluster.md`.
- `E:\EAC\tools\sim-t2`, `sim-t3`, `validators` : propres aux trois défis ; `banc` valide déjà le CSV.
- `E:\EAC-budget` : une copie de branche, pas un outil de budget.
- Le bus par issues #2 et la passation en tableau de `E:\EAC\equipe\adem.md` : doublons de ce que Deezer fait mieux.
- Le tableau des scores tenu à la main : il doit sortir du journal écrit par `banc`.

Trois risques propres à Deezer que l'EAC éclaire (mon analyse, à vérifier) :
- Les embeddings collaboratifs fournis ont peut-être été appris sur des playlists qui incluent nos playlists de validation : le score local serait flatté. D'où le suivi de l'écart local / public dès le premier envoi.
- Des playlists presque identiques dans le train fausseraient la réserve : chercher les doublons avant de s'y fier.
- Le classement final porte sur la partie du test que le score public ne voit pas : n'envoyer que des fichiers qu'on garderait.
