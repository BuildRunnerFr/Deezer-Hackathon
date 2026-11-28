# X8 · Réseaux sociaux et autres équipes

28 nov. 2026, vers 21 h 30. Décision débloquée : existe-t-il une méthode que d'autres utilisent et que nous n'avons pas essayée ; où en sont les autres équipes. Lecture seule : rien publié, rien aimé, aucun message ; un onglet Chrome ouvert puis refermé. [vérifié] = lu moi-même ; [?] = non vérifié ou supposé.

## Réponse courte
- **Rien de neuf sur les réseaux.** À 21 h, aucun participant n'a raconté sa méthode sur X ou LinkedIn ; seules les annonces de l'événement circulent. Une seule équipe rivale du track 2 a un dépôt public, et son code est en retard sur le nôtre.
- **Une piste testable, jamais mesurée chez nous : le « taux de réussite du candidat ».** C'est un encodage par la cible : on remplace l'identité d'un morceau par un chiffre appris, la part des fois où, proposé par nos sources dans une playlist de B, il était vraiment caché. Les praticiens en tirent leur plus gros gain de variable (tableau). Elle vise pile le défaut de RC1 : des tubes proposés partout, rarement justes. X4 l'avait proposée ; elle est absente du code (`grep` sur `track2/src`, aucune trace) [vérifié]. Coût : 45 à 90 min avec le banc d'empilement de RC1. Gain inconnu, de 0 à +0,002 [?].
- Deux petites pistes derrière : des poids de la moyenne `g12` + `f12` réglés par scénario (15 min, au plus +0,0003 [?]) ; une similarité word2vec apprise sur nos playlists, en variable (1 à 2 h, gain probablement faible [?]).

## Les autres équipes [vérifié, classement lu vers 21 h 20 sur hackdeezer.unaite.fr, page réservée aux participants]
| Rang | Équipe | Dernier dépôt | Public | NDCG@50 | Recall@50 |
|---|---|---|---|---|---|
| 1 | 12 | 21:15 | 0,206 | 0,248 | 0,175 |
| 2 | Double track (nous) | 19:45 | 0,204 | 0,246 | 0,174 |
| 3 | theodoraTEAM | 20:44 | 0,199 | 0,240 | 0,169 |
| 4 | Deezcovery | 19:06 | 0,198 | 0,241 | 0,168 |
| 5 | chopin42 | 20:02 | 0,196 | 0,237 | 0,167 |
| 6 | ABAPE_RECO | 21:11 | 0,195 | 0,236 | 0,166 |
| 7 | Kira | 20:15 | 0,194 | 0,234 | 0,166 |
| 8 | 7okkathon | 21:11 | 0,191 | 0,230 | 0,163 |
- Huit équipes classées au track 2, aucun score privé affiché. Du 1er au 8e : 0,015. Le 1er nous devance de 0,002, sans doute dans le bruit d'une partie du test [?]. Toutes les équipes ont le même rapport NDCG / Recall (≈ 1,42) : sans doute les mêmes familles de méthodes [?].
- **theodoraTEAM (3e)** = dépôt https://github.com/Kaox260/deezer-data-challenge (créé à 14 h 13, dernier envoi 17 h 45) [vérifié, code lu]. Contenu : une factorisation ALS (`implicit`, 64 facteurs) ; des voisins sur les vecteurs audio (index FAISS) ; pour chaque scénario, le meilleur des deux selon leur validation ; un juge LLM local (llama3.2 par Ollama) qui note de 1 à 10 l'accord avec le titre. Aucun reclasseur dans le code public : leur 0,199 vient de code non poussé [?]. Rien à leur prendre.
- Autres dépôts du week-end : `comersy`, `mohazed`, `mathiaschebbah`, `CodeurFort`, tous track 1 (blind test vocal, coach de course, profils d'écoute, appli mobile) [vérifié, listes de fichiers]. Aucun dépôt trouvé pour 12, Deezcovery, chopin42, ABAPE_RECO, Kira, 7okkathon (recherche GitHub par nom d'équipe et de membres) [vérifié].

## Ce qui a été fouillé
- **X**, dans le Chrome d'Adem en lecture seule : « deezer hackathon », « unaitefr », « hack deezer », `from:DeezerDevs`, `from:DeezerResearch`, « playlist continuation », « lambdarank recsys ». Seulement les annonces (DeezerDevs le 19 nov., Gradium le 23 nov.) [vérifié]. Miroirs : xcancel répond 451 et nitter a fermé après une mise en demeure de X [vérifié].
- **LinkedIn**, recherche de posts triés par date : annonces d'Unaite (18 et 23 nov. : 6 000 € de prix, accès rapide aux recrutements) et de Gradium ; aucun récit de participant [vérifié].
- **GitHub** : dépôts créés depuis le 25 nov. (« deezer », « unaite », « playlist », « recsys », « lambdarank », « data challenge ») ; la recherche de code ne répond pas (l'index n'a pas encore les dépôts neufs) [vérifié]. Parallel, Exa et la recherche web : pages d'annonce seulement.

## Techniques trouvées, les nouvelles d'abord
| Technique | Source | Chiffre annoncé | Chez nous |
|---|---|---|---|
| Taux de réussite par élément (encodage par la cible) | HSE-26 RecSys, 12e sur 231, dépôt `stepanpankratov/hse-recsys-ndcg` (mai 2026) : le « CTR d'impression » (part des fois où un article montré est choisi) est leur plus gros gain de variable [vérifié] ; OTTO, 1er (mrkmakr, févr. 2023) : sans les variables d'article, −0,0035 [vérifié] | pas de gain isolé chez HSE | **Nouveau, testable en moins de 2 h** (recette ci-dessous) |
| Poids d'ensemble par groupe | FlightRank 2025, 2e (Kaggle, 22 août 2025) : un jeu de poids par taille de groupe [vérifié] | 0,5381 → 0,5418 sur le meilleur modèle seul ; +0,008 sur la moyenne simple | Nouveau : notre moyenne `g12` + `f12` est uniforme. 15 min, régler sur V, confirmer sur V2 ; gain faible [?] |
| Similarité word2vec entre le dernier élément et le candidat | OTTO, 17e (chimuichimu, févr. 2023) [vérifié] | +0,003, plus +0,001 en réglant word2vec (sur 0,60) | Absent du code [vérifié]. 1 à 2 h, réglages Deezer dans G1. RC1 : cooccurrence et cosinus ne séparent pas ratés et faux positifs, donc gain probablement faible [?]. Couper le vocabulaire (`min_count`) pour la mémoire |
| Fusion RRF pondérée, puis LambdaMART avec les variables de chaque source | RecSys Challenge 2026 (musique conversationnelle), les 3 premiers (bilan officiel, arXiv 2609.33045, sept. 2026) [vérifié] | — | Déjà fait (12 sources, `rrf` en variable) |
| Moyenne de 5 reclasseurs appris sur 5 plis | Polimi RecSys Challenge 2025/26, 1er (`dvd32`, févr. 2026) [vérifié] | corrélation entre plis 0,998 | Déjà fait (`g12` + `f12`) |
| Apprendre aussi sur ce qui n'est pas évalué | RecSys Challenge 2025, 1er (Recruit, blog du 31 oct. 2025) [vérifié] | 2,398 → 2,436 sur trois tâches | Déjà prévu : tout B (+0,0015 mesuré sur le Mac d'Ethan) |
| Distribution des similarités (max, moyenne, écart-type, 3 meilleurs), rang dans la liste | HSE-26 [vérifié] | — | Déjà fait en grande partie (familles R, S, L de RC1) |
| Apprendre le reclasseur sur les entrées du test | vainqueur du RecSys Challenge 2026, que les organisateurs signalent comme une « exposition aux données d'évaluation » [vérifié] | 0,618 contre 0,493 pour le 2e | **Déconseillé** : risque devant le jury, et la validation adverse à 0,54 dit qu'il reste peu de décalage à rattraper [?] |

## Recette de la piste 1 (si on la prend)
- Couper B en deux moitiés. Pour un morceau m, compter sur l'autre moitié : r(m) = (fois caché + k·p̄) / (fois proposé + k), où p̄ = taux moyen sur tous les candidats et k ≈ 50 [?]. Même calcul par artiste. Variables : r(m), r(artiste), log(fois proposé).
- V et V2 : r calculé sur tout B. Test : sur B + V. Mesure avec `r3_empile.py`, puis écart apparié sur `g12` ; seuil habituel +0,0005.
- Piège : ne jamais compter la playlist notée elle-même. Ce serait une fuite du même type que les « jamais vus » de 17 h 12.
