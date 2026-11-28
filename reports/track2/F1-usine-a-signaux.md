# F1 · Usine à signaux : existe-t-il une information par couple qui débloque le tri ?

28 nov. 2026, 21 h 45. Décision débloquée : quel signal nouveau coder dans le reclasseur pour remonter les cachés que g12 classe juste après nos 50. Lecture seule du dépôt et du cache ; scripts et sorties dans `E:\Hack Deezer\data\_scratch\f1\`. Mots : **couple** = (playlist, morceau candidat) ; **positifs** = cachés classés 51 à 200 par `arbitre-g12` ; **négatifs** = non cachés qu'il met dans ses 50 ; **AUC** = chance qu'un positif ait une valeur plus haute qu'un négatif (0,50 = la variable n'apprend rien ; sous 0,50 elle marche à l'envers, on lit 1 − AUC) ; **AUC dans les tranches** = même calcul, mais seulement entre morceaux de la même playlist et de la même tranche de rang de g12 (1-10, 11-25, 26-50, 51-100, 101-200), pour neutraliser ce que g12 sait déjà : c'est le chiffre à comparer au barème de RC1 ; **ρ** = corrélation de rang avec le score de g12.

## Réponse : aucun signal ne passe
Version simple : j'ai posé 69 questions nouvelles à chaque couple (61 calculées ici, 8 lues dans 4 sources de candidats absentes de g12), dans toutes les données qu'on a (textes, écoutes, paroles, sons, catalogue, API Deezer, titres des autres playlists, micro-genres, playlists publiques extérieures). Dès qu'on compare des morceaux que g12 classe au même niveau, aucune ne distingue le bon du mauvais mieux qu'une pièce truquée à 52 %. Le tri ne manque pas d'une variable qu'on aurait oubliée : l'information n'est pas dans les données par couple.
- Seul signal au-dessus de 0,53 : `tx_epoque_titre`, AUC dans les tranches 0,462 (lu 0,538), mais il ne concerne que 3 % des couples (titres qui écrivent une année ou une décennie). Règle de RC1 : +0,00003. **Vérifié : −0,0002 [−0,0004 ; 0,0000].**
- Les deux suivants, sur presque toutes les lignes : `co_rang_voisin` 0,483 (lu 0,517), règle +0,0002, **vérifié +0,0001 [−0,0002 ; +0,0005]** ; `tg_cos_titre` 0,515 (avec `tv_part_titre`), règle +0,0001, **vérifié +0,0002 [−0,0002 ; +0,0005]**.
- Les 27 signaux nouveaux ensemble : **+0,0004 [0,0000 ; +0,0008]**. Les sources absentes de g12, vues comme un signal sur nos 200 : `voisins_1000` (0,520) −0,0001 [−0,0004 ; +0,0003], `hf_copie` + `hf_cooc` (playlists Deezer publiques, rapport E2) −0,0001 [−0,0005 ; +0,0002].
- Les deux pistes demandées par Adem : les **étiquettes** (profil des mots des titres des playlists d'un morceau) font 0,499 contre les visibles et 0,515 contre notre titre ; les **micro-genres** (communautés du graphe de cooccurrence) 0,496. Ils suivent le score de g12 (ρ +0,24 à +0,31) : ce qu'ils savent, g12 le sait déjà.
- **La méthode sait voir un vrai signal** : le témoin de RC1 (variable fictive d'AUC 0,55, indépendante de g12) donne ici +0,0022 [+0,0018 ; +0,0027] (RC1 : +0,0019).
- Règle de conversion vérifiée : gain ≈ 0,06·δ² avec δ = √2·Φ⁻¹(AUC) (Φ⁻¹ = inverse de la loi normale) ; elle redonne les trois témoins de RC1 (0,0019 ; 0,0077 ; 0,0330). Pour viser +0,002, il faut 0,55 sur toutes les lignes ; notre meilleur fait 0,517.
- Recommandation : arrêter la chasse aux variables pour le tri. Ce qui reste mesuré positif est connu : tout B, la moyenne de modèles, et `voisins_1000` comme SOURCE de candidats (mesure du Mac d'Ethan ; ici je ne mesure que sa valeur pour réordonner nos 200).

## Les signaux (moitié impaire de V : 1,4 M couples, 66 482 positifs, 285 683 négatifs)
`*` = hors des réponses évidentes. Tous les autres sont listés en bas du tableau.

| Famille | Signal | Ce qu'il mesure | AUC brute | AUC tranches | ρ | renseigné |
|---|---|---|---|---|---|---|
| textes | `tx_epoque_titre`* | années entre l'année estimée du candidat et l'année ou la décennie écrite dans le titre | 0,424 | **0,462** | −0,18 | 0,03 |
| sources | `src_voisins_1000_score` | score du couple dans `voisins_1000` (absente de g12) | 0,268 | 0,520 | +0,54 | 1,00 |
| vecteurs | `co_rang_voisin`* | log2(1 + meilleur rang du candidat dans nos 200, vu depuis un visible, cosinus collaboratif) | 0,553 | 0,483 | −0,11 | 0,81 |
| étiquettes | `tg_cos_titre`* | profil des titres de ses playlists (TF-IDF) contre les mots de notre titre | 0,542 | 0,515 | +0,14 | 0,69 |
| étiquettes | `tv_part_titre`* | part de ses playlists dont le titre partage un mot avec le nôtre | 0,557 | 0,513 | +0,14 | 0,75 |
| API | `api_fans_ecart` | log des fans de l'artiste − moyenne des visibles | 0,494 | 0,507 | −0,01 | 0,52 |
| sources | `src_cooc_pleine_score` | score dans `cooc_pleine` (absente de g12) | 0,344 | 0,506 | +0,42 | 0,99 |
| vecteurs | `au_rang_voisin`* | comme `co_rang_voisin`, cosinus audio | 0,519 | 0,494 | −0,06 | 0,89 |
| catalogue | `ca_artiste_part_freq`* | ses playlists / celles de tout son artiste (tube ou face B) | 0,449 | 0,495 | +0,10 | 1,00 |
| sources | `src_hf_copie_score`* | score dans `hf_copie` (playlists publiques extérieures) | 0,422 | 0,505 | +0,26 | 0,69 |
| catalogue | `ca_oeuvre_avant`* | versions de la même œuvre mieux classées dans nos 200 | 0,526 | 0,495 | −0,11 | 1,00 |
| catalogue | `ca_artiste_nb_cat` | log du nombre de morceaux de l'artiste au catalogue | 0,489 | 0,505 | +0,03 | 1,00 |
| vecteurs | `co_dernier3_max` | cosinus collaboratif maximal aux 3 derniers visibles | 0,486 | 0,504 | +0,16 | 0,81 |
| sources | `src_hf_cooc_score`* | score dans `hf_cooc` | 0,437 | 0,504 | +0,26 | 0,84 |
| écoutes | `po_resid`* | percentile d'écoutes Deezer − médiane à nombre de playlists égal (écouté plus que playlisté) | 0,483 | 0,504 | −0,01 | 1,00 |
| micro-genres | `mg_part_visibles`* | part des visibles dans sa communauté (9 662 communautés, 383 434 morceaux) | 0,459 | 0,496 | +0,24 | 0,76 |
| catalogue | `ca_annee_z` | écart d'année à la médiane des visibles, réduit par leur dispersion | 0,528 | 0,503 | −0,11 | 0,57 |
| écoutes | `po_pct_rang_liste` | percentile d'écoutes à l'intérieur de nos 200 | 0,444 | 0,503 | +0,07 | 1,00 |
| vecteurs | `au_dernier` | cosinus audio au DERNIER visible | 0,495 | 0,503 | +0,09 | 0,87 |
| vecteurs | `au_maha`* | distance au nuage audio des visibles (8 premiers axes, réduite par leur dispersion) | 0,526 | 0,497 | −0,06 | 0,78 |
| textes | `tx_album_mots_visibles`* | part maximale des visibles dont l'album partage un mot avec le sien | 0,464 | 0,503 | +0,05 | 0,90 |
| catalogue | `ca_rang_album_freq`* | son rang dans son album, par nombre de playlists | 0,518 | 0,503 | −0,09 | 1,00 |
| API | `api_reedition`* | année de sortie − année de l'œuvre (réédition, compilation) | 0,492 | 0,498 | −0,02 | 0,60 |
| étiquettes | `tg_cos_top10`* | son profil contre celui des 10 premiers de g12 | 0,451 | 0,502 | +0,31 | 0,94 |
| vecteurs | `mix_audio_moins_collab`* | cosinus audio − cosinus collaboratif aux visibles (sonne pareil sans être écouté ensemble) | 0,488 | 0,498 | −0,06 | 0,81 |
| étiquettes | `tg_cos_visibles`* | son profil contre le profil moyen des visibles | 0,485 | 0,499 | +0,31 | 0,82 |
| paroles | `pa_paroles_accord`* | part des visibles qui, comme lui, ont ou n'ont pas de paroles (instrumental) | 0,506 | 0,501 | +0,06 | 0,90 |
| paroles | `pa_langue_accord` | part des visibles chantés dans la même langue (mots outils de l'extrait) | 0,496 | 0,499 | +0,05 | 0,52 |
| paroles | `pa_mots_visibles`* | vocabulaire des paroles partagé avec les visibles, pondéré par la rareté | 0,482 | 0,500 | +0,03 | 0,53 |
| API | `api_genre_accord` | part des visibles du même genre Deezer | 0,506 | 0,500 | +0,07 | 0,53 |
| textes | `tx_classe_accord`* | même sorte de version que les visibles (remix, live, acoustique, instrumental, BO, ralenti) | 0,502 | 0,500 | +0,02 | 0,90 |
| textes | `tx_lien_artiste`* | il nomme un artiste visible (« feat. ») ou un visible nomme le sien | 0,500 | 0,500 | +0,01 | 0,90 |
| textes | `tx_single_accord`* | single (titre = album) comme les visibles | 0,487 | 0,502 | −0,03 | 0,90 |

Entre 0,498 et 0,502 aussi : `po_resid_ecart`, `po_pct_ecart`, `po_pct_max_ecart`, `po_resid_rang_liste` (écoutes) ; `ca_rang_album_pop`, `ca_rang_album_pop_rel`, `ca_album_taille`, `api_type_accord`, `api_annee_ecart` (catalogue) ; `au_moy`, `au_max`, `au_z_nuage`, `au2_moy`, `co_z_nuage`, `co_norme`, `co_norme_ecart` (vecteurs) ; `mg_part_top10`, `mg_taille` ; `pa_a_paroles`, `pa_mots_titre`, `pa_longueur_ecart` ; `tx_titre_pl_mots`, `tx_album_pl_mots`, `tx_artiste_pl_mots`, `tx_mots_visibles`, `tx_langue_accord`, `tx_langue_titre_pl`, `tx_feat_accord`, `tx_compil_accord`, `tx_ecriture_accord`, `tx_longueur_ecart`, `tx_maj_ecart`. Le détail par tranche est dans `crible.txt`.

## Formules des trois meilleurs (aucun ne vaut d'être codé)
- `tx_epoque_titre` = max(0, a − année_fin, année_début − a), a = `annee_validation` du candidat ; [début, fin] = [Y, Y] pour une année 1950-2029 écrite dans le titre, [D, D+9] pour « 80s », « années 80 », « 2000s » ; NaN sinon.
- `co_rang_voisin` = log2(1 + min sur les visibles v de rang_v(c)), rang_v(c) = place de c parmi nos 200 triés par cosinus collaboratif à v.
- `tg_cos_titre` = Σ_w p_c(w)·idf(w) / ‖idf du titre‖, p_c = 20 premiers mots (normés) de Σ idf(w) sur les titres visibles de ses playlists de la vue, au plus 1 000 playlists.

## Pièges et limites
- Mesure limitée aux 200 premiers de g12, comme RC1 : les cachés classés après 200 ne peuvent pas remonter ici.
- L'extrait de paroles a une longueur presque fixe et les vecteurs collaboratifs sont déjà normés (norme moyenne 1,000) : `pa_longueur_ecart` et `co_norme` ne portent presque rien par construction. L'API Deezer ne couvre que la moitié des couples.
- L'AUC dans les tranches garde un peu du score à l'intérieur d'une tranche (ρ du tableau) ; c'est l'empilement vérifié qui tranche, et il confirme le crible.
- **Mémoire au-dessus de la consigne** sur 4 scripts (lancés seulement avec plus de 1,5 Go libres) : textes 2,0 Go (ensembles de mots Python), catalogue 1,7 Go (rangs dans les albums sur 8,3 M lignes), vecteurs 1,6 Go (pages projetées de `audio64`), sources 1,8 Go (`voisins_1000`). Les autres sous 1 Go.
- Rejouer, depuis `track2` : `f1_base.py` (table), `f2_textes.py` à `f8_sources.py` (une famille chacun, `sig_*.parquet`), `f9_crible.py` (`crible.txt`), `f10_verif.py nom=signal1,signal2` (`verif.txt`), `f11_regle.py`.
