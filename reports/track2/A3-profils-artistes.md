# A3 · Relier les artistes par leur profil : aucun gain, table non écrite

**Verdict (28 nov. 2026, 19 h 30 à 20 h 40) : aucun profil n'atteint +0,15 artiste sur 5 en fusion. Le meilleur fait +0,002 [−0,001 ; +0,006]. `profils_artistes.parquet` n'est donc pas écrit.** Décision débloquée : brancher ou non un lien « même profil » entre artistes pour deviner les artistes cachés (le verrou de R1 : 1,84 bons artistes sur 5). Réponse : non.

## Version simple
On voulait rapprocher deux artistes qui se ressemblent sans se croiser dans les mêmes playlists, comme on rapproche deux livres rangés au même rayon. Mais les « rayons » ainsi construits sont faits des mêmes voisins que le comptage des playlists communes : autour de Creed, les profils proposent 3 Doors Down, Audioslave, Nickelback et Pearl Jam, ceux que R1 accusait déjà. Le profil réordonne surtout des artistes déjà visibles, et il trouve les artistes manquants plus mal que `votes_artistes`.

## Résultat (moitié impaire de V, 7 000 playlists ; réglages pris sur la moitié paire)
| Profil | Artistes trouvés sur 5, seul | dont hors des 5 de votes | Fusion avec votes_artistes | Gain en fusion [IC 95 %] | Trouvés en plus des 5 de votes |
|---|---|---|---|---|---|
| votes_artistes seul (référence) | 1,300 | – | – | – | – |
| 1. Titres (TF-IDF des mots des titres) | 0,738 | 0,193 | 1,303 | +0,002 [−0,001 ; +0,006] | 0,014 |
| 1b. Titre de la playlist contre ces profils | 0,017 | 0,009 | 1,300 | −0,000 [−0,001 ; +0,000] | 0,000 |
| 1 + 1b (titre pesé 0,25) | 0,695 | 0,192 | 1,301 | +0,001 [−0,003 ; +0,004] | 0,012 |
| 2. Son (audio 64) | 0,390 | 0,077 | 1,299 | −0,001 [−0,005 ; +0,003] | 0,016 |
| 3. Collaboratif (vecteurs Deezer 128) | 0,465 | 0,106 | 1,301 | +0,001 [−0,003 ; +0,004] | 0,011 |
| 4. Époque, public, langue | 0,204 | 0,049 | 1,297 | −0,003 [−0,006 ; +0,000] | 0,008 |
| 5. Combinaison (poids réglés sur les paires) | 0,699 | 0,194 | 1,300 | −0,000 [−0,003 ; +0,003] | 0,012 |

Sur les seuls artistes **non visibles** (le vrai test du « lien entre scènes ») : votes 0,892 bon sur 5 ; titres seuls 0,389, collaboratif 0,186, son 0,098 ; fusion −0,005 à +0,000.

**Par scénario et par marché**, aucune case ne dépasse ±0,013 : 5 morceaux +0,010 (titres) et +0,011 (combinaison) ; titre seul 0,000 partout (aucun artiste visible, et le titre seul ne trouve rien) ; marchés fr +0,003, br +0,002, en +0,001, es +0,004, de +0,003 (titres) ; la plus grosse case, de × son (+0,013), tient sur 311 playlists et s'inverse avec le collaboratif (−0,013).

## Repères
- **Bons artistes** : les 5 artistes qui ont le plus de morceaux cachés (visibles compris, ex æquo départagés par popularité comme R1) ; 4,93 en moyenne. **Score d'un artiste** : cosinus (ressemblance de deux vecteurs, 1 = même direction) entre son profil et le profil moyen des artistes visibles, pesés par leurs morceaux visibles ; rangs exacts jusqu'à 5 000, sur les 233 394 artistes présents dans au moins 5 playlists de la vue.
- **Fusion par rangs réciproques** : note = w/(k + rang dans votes) + (1 − w)/(k + rang du profil). w et k choisis sur les paires parmi 25 couples ; tous les profils choisissent w = 0,9, le bord de la grille : la fusion préfère presque ignorer le profil. Sur les paires, les fusions font 1,295 à 1,300 contre 1,295 pour votes seul.
- **TF-IDF** : poids d'un mot = nombre de playlists de l'artiste dont le titre le contient × rareté du mot (log du nombre de playlists titrées ÷ celles qui le contiennent) ; mots et paires de mots vus dans 20 titres au moins (10 515), 64 mots gardés par artiste. Son et collaboratif : moyenne des morceaux pesés par racine de leur fréquence, centrée. Profil 4 : époque médiane, popularité, fréquence médiane des morceaux, langue des titres de morceaux (mots outils fr, en, es, pt, de, it, écritures arabe, cyrillique, asiatiques) et marché des titres de playlists.
- Tout vient de `charger_generateurs()` (vue sans fuite), titres cachés exclus.

## Pourquoi ça ne marche pas
1. **Le profil range les manquants plus loin que votes.** Pour les bons artistes absents des 5 premiers de votes (20 106 cas), rang médian : votes 29, titres 143, collaboratif 611, époque/public 1 381, son 3 793 ; part dans les 20 premiers : votes 40 %, titres 21 %, collaboratif 11 %, son 6 %, époque 5 %.
2. **Les voisins de profil sont les voisins de cooccurrence.** Creed : plus proches par les titres 3 Doors Down, Audioslave, Nickelback, Pearl Jam, Guns N' Roses ; par le collaboratif 3 Doors Down, Audioslave, Nickelback, Chad Kroeger ; System of a Down n'arrive qu'au rang 44 (titres), 220 (collaboratif), 794 (son).
3. **Les rares trouvailles sont des artistes déjà visibles** que votes classait 6e ou plus bas : le profil met l'artiste visible en tête, puisqu'il ressemble à lui-même.
4. **Le titre seul ne vaut rien** (0,017) : un titre « rock » ressemble le plus aux petits artistes vus dans cinq playlists « rock », pas aux grands. Ajouter la popularité à la combinaison n'aide pas (λ = 0 retenu).

## Trois exemples réels (moitié impaire)
- **Rap français** (n° 12387, 10 morceaux, sans titre). Visibles : Orelsan ×3, Lorenzo ×2, Hatik ×2, 47ter ×2, Ninho ×1. Cachés : Chilla ×18, 47ter ×12, Nekfeu ×10, Keny Arkana ×10, Ninho ×8. Votes trouve Nekfeu et 47ter ; la fusion titres ajoute Ninho (visible, rang 1 du profil) à la place de Lorenzo. Chilla et Keny Arkana restent introuvables par les deux.
- **Le cas Creed de R1** (7 Creed visibles, 9 System of a Down cachés) : depuis le profil de Creed, les plus proches sont Nickelback, Pearl Jam, Audioslave, comme dans les votes ; System of a Down n'est que 44e au mieux.
- **Crooners néerlandais** (n° 751) : Engelbert Humperdinck ×10 visibles ; cachés Humperdinck ×14, Gerard Joling ×14, Rene Froger ×14, The Cats ×9. Le profil titres propose Neil Sedaka, Bobby Vinton, Paul Anka, Neil Diamond : même époque, même son, mauvais public. Les cachés partagent un pays, que ni le son ni l'époque ne voient.

## Ce que cela dit de l'hypothèse
Le profil d'un artiste se construit bien (tags lisibles : Calema « kizomba, portugal, latino » ; Legião Urbana « rock nacional, mpb, anos 80 »), mais il recopie la cooccurrence au lieu de la compléter. Les artistes cachés manquants ne sont pas « du même profil, ailleurs » : ce sont des artistes du même cercle local (Chilla et Keny Arkana autour d'Orelsan, la scène néerlandaise autour de Humperdinck) que rien ne rapproche dans les vecteurs. Piste suivante possible, non mesurée ici : un lien artiste → artiste appris sur les seules suites cachées de B (qui ajoute qui après qui).

## Limites
- Une seule découpe (V), une graine ; V2 non regardé. Les dérivés (1 + 1b, combinaison) sont classés parmi les candidats (votes 300 ∪ 100 premiers de chaque profil), pas parmi tous les artistes.
- Les artistes de moins de 5 playlists n'ont pas de profil (1,4 % des bons artistes). Marché des playlists lu dans `etiquettes.parquet`, calculé par une autre session.

## Mémoire et rejouer
Pic par script 0,8 à 0,95 Go de mémoire résidente. Le calcul `p3` a fini avant l'alerte ; la mémoire « privée » gonflée vient des 20 fils d'OpenBLAS, qui engagent 0,5 Go dès l'import de numpy : `OPENBLAS_NUM_THREADS=4` la ramène à 0,1 Go (utile à toutes les sessions). Scripts et sorties dans `C:\Users\Adem\deezer-cache\artistes_liens\a3\` : `p1_base.py` (76 s), `p2a_titres.py`, `p2b_son_collab.py`, `p2c_langue.py`, `p3_scores.py <parité> tout` (4 min par moitié), `p4_eval.py` (réglages, `reglages.json`), `p4b_mesure.py` (`eval_impaires.txt`), `p4c_non_visibles.py`, `p5_exemples.py`. Lancement : `track2\.venv\Scripts\python.exe -X utf8 <script>` depuis `E:\Hack Deezer\track2`.
