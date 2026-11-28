# Fiche terrain (étape 1 du kickoff)

Synthèse du 28 nov. 2026. Détail et sources complètes : `reports/terrain-1-officiel.md`, `reports/terrain-2-cas-reels.md`, `reports/terrain-3-communautes.md`. `[?]` = non vérifié sur la page d'origine. Reddit n'a pas pu être lu (bloqué).

## Track 1 : la douleur
L'auditeur subit sa recommandation au lieu de la conduire. Chez Deezer même, la plainte « chaque jour, j'ai le même ordre et les mêmes chansons » date de 2020 (44 commentaires) et revient en 2026 dans le fil « Regression flow », après un correctif annoncé en février 2025 (https://fr.deezercommunity.com/discussions-sur-les-fonctionnalites-32/regression-flow-48807). Côté découverte, 23 % seulement des sondés disent découvrir de la musique par les recommandations de leur service de streaming (Deloitte 2024, https://www.deloitte.com/us/en/insights/industry/technology/digital-media-trends-consumption-habits-survey/2024/ugc-videos-music-discovery.html).

## Les 5 enjeux
1. **La boucle.** Les mêmes titres reviennent, dans le même ordre. Plus de 10 fils sur Deezer, Spotify et Yandex entre 2018 et 2026 ; Spotify a livré « Fewer Repeats » en novembre 2025.
2. **L'écoute parasite.** Une soirée, la musique des enfants ou une playlist de sommeil dérèglent le profil pendant des mois. Une directrice de Spotify dit avoir lu « thousands of messages » là-dessus ; Spotify a livré trois remèdes (2023, 2025, septembre 2026).
3. **Le signal mal compris.** Un skip veut parfois dire « pas maintenant ». Un « je n'aime pas » est ignoré (« ça doit faire 100 fois que je clique », Deezer 2020 ; 96 réponses sur un fil V2EX). Un engouement de deux jours écrase le reste.
4. **Le contexte absent.** Chez Deezer, l'humeur se choisit à la main parmi 6 (Flow Moods) ; rien ne suit l'heure, la tâche ou le lieu [?]. Yandex a retiré des réglages de contexte en mai 2026 et s'est fait critiquer (16 000 lectures sur l'article T-J).
5. **À plusieurs.** Peu de plaintes écrites, mais un usage massif : Spotify Jam compte 100 millions d'heures d'écoute par mois (août 2025). Les outils de soirée tiers (Jukebox, Fissa, iQuQ, Rankd) règlent le tour de parole, pas le goût commun.

## Ce que l'existant couvre déjà (à ne pas refaire)
- **Deezer** : Flow, Flow Moods (6 humeurs), Flow Tuner (genres activables, file visible, février 2026), playlist à partir d'un texte (bêta depuis juillet 2024, 20 % des abonnés payants en octobre 2024), Shaker (playlist de groupe jusqu'à 70 titres, avec des amis d'autres services), bilans mensuels et annuels, SongCatcher, Remix Lab, filtre contre la musique 100 % générée par IA.
- **Recherche Deezer** : JAM (recommandation en langage naturel, RecSys 2025), Text2Playlist (ECIR 2025), Flow Moods (RecSys 2022).
- **Ailleurs** : DJ vocal (Spotify), playlist qui change dans la journée (daylist), file partagée en direct (Jam), fusion de goûts (Blend), playlist par prompt (Spotify, Amazon, YouTube), transitions calées sur le tempo (Apple AutoMix), flux à réglages (Yandex), paysages sonores selon le contexte (Endel), exclusion d'une écoute du profil (Spotify).
- **Trous chez Deezer**, d'après la recherche (absence non prouvée) : aucune voix ni conversation ; aucune prise en compte du moment ; aucune explication du « pourquoi ce titre » ; aucune écoute synchronisée à plusieurs.

## Les 3 réponses réelles qui ont le mieux marché
1. **Le miroir de soi qu'on partage** (Spotify Wrapped 2025) : plus de 200 millions d'utilisateurs en 24 h, plus de 500 millions de partages (https://techcrunch.com/2025/12/04/spotify-says-wrapped-2025-is-its-biggest-yet-with-200m-users-in-its-first-day).
2. **Le guide qui parle** (Spotify DJ) : 25 % du temps d'écoute les jours d'usage, plus de la moitié des nouveaux reviennent le lendemain [?] (https://newsroom.spotify.com/tag/ai-dj). Reproche récurrent : il parle trop et tourne en rond.
3. **La playlist qui suit l'heure, avec un nom drôle à partager** (daylist) : 70 % de retour chaque semaine, chiffre déclaré sans méthode (https://techcrunch.com/2024/09/04/spotify-launches-its-evolving-playlist-daylist-globally).

Ce qui a échoué : la voix imposée sans bouton d'arrêt (YouTube « Beyond the Beat », radio polonaise OFF arrêtée en 6 jours), et la dépendance à une plateforme qui ferme l'accès (API Spotify, novembre 2024 ; Udio, octobre 2025).

## Les 10 questions qu'un expert poserait
1. En quoi est-ce différent de Flow Tuner, sorti en février ?
2. D'où vient le goût de l'utilisateur dans la démo : un vrai compte, ou un profil inventé ?
3. La musique jouée est-elle complète (compte Premium) ou en extraits de 30 secondes ?
4. Si on retire le modèle, que reste-t-il ?
5. Comment sait-on que la recommandation est bonne : quel chiffre, mesuré sur quoi ?
6. Que se passe-t-il pour un auditeur sans historique ?
7. La voix : qui a envie de parler à son appli de musique, et où (voiture, cuisine, sport) ?
8. Comment un skip est-il interprété ?
9. À plusieurs : qui décide quand les goûts ne se recoupent pas ?
10. Qu'est-ce que le dataset du hackathon apporte que l'API publique n'apporte pas ?

## Faux bons sujets
- Playlist à partir d'une phrase : Deezer l'a depuis 2024, Spotify, Amazon et YouTube aussi.
- Playlist de groupe ou fusion de goûts : Shaker et Blend.
- Bilan d'écoute à partager : My Deezer Month et Year, Wrapped, stats.fm.
- Reconnaissance de titre : SongCatcher, et son API est fermée aux équipes.
- Musique générée : Deezer filtre la musique 100 % IA et en fait un argument public ; le proposer à ce jury va contre sa ligne.
- Animateur IA qui commente chaque titre : rejet documenté quand la voix est imposée.

## Track 2 : ce qui marche pour compléter une playlist
Détail : `reports/terrain-4-track2-etat-de-lart.md`. Le défi reprend presque le RecSys Challenge 2018 de Spotify (mêmes scénarios : titre seul, 1, 5, 10, 25 morceaux).
- **La recette gagnante de 2018** (équipe vl6) tient en deux temps : plusieurs modèles simples proposent des candidats, puis un modèle à arbres (XGBoost) les reclasse. Leur code demande 100 Go de mémoire et 1,5 jour : on reprend l'idée, pas le dépôt.
- **Où est le gain**, d'après leurs propres mesures (NDCG de validation) : meilleur modèle seul 0,353 ; mélange de plusieurs modèles 0,373 ; reclassement 0,385. Mélanger rapporte plus que reclasser.
- **Les voisins simples tiennent tête aux réseaux de neurones** à ce budget : « les morceaux souvent réunis dans les mêmes playlists » (item-item) égale ou bat la factorisation. Une étude Deezer de 2023 donne une avance modeste aux transformers, avec GPU et assez de morceaux visibles.
- **Le titre seul** (10 % du test) est le scénario le moins bien traité en 2018. Piste : chercher les playlists d'entraînement au titre voisin avec un encodeur de phrases multilingue. Aucune source ne la valide sur ce défi [?].
- **Les embeddings audio** n'apportaient rien de net aux gagnants : à réserver aux morceaux absents des playlists d'entraînement.
- **La moitié du score** vient d'un seul scénario : « titre + 10 premiers morceaux » (3 500 playlists sur 7 000).
- **Piège** : une soumission par heure, donc une vingtaine au total. Il faut un banc de test local qui masque les playlists comme les six scénarios, et ne soumettre que les gains nets mesurés en local.
- **Ordre d'attaque** (gains estimés, non mesurés) : 1 h, banc local + titres populaires + item-item ; 4 h, ajout de deux ou trois modèles, mélange, branche « titre » ; 10 h, reclassement LightGBM ; au-delà, réglages par scénario. À deux : l'un tient le banc et les modèles de voisinage, l'autre le titre puis le reclassement.

## Contraintes techniques connues
- Voix Gradium : synthèse et reconnaissance en temps réel, français compris, `pip install gradium`. Latence annoncée d'environ 50 ms, à mesurer au premier appel.
- API Deezer publique : métadonnées sans authentification, extrait MP3 de 30 secondes par titre ; le titre complet demande un compte Premium connecté.
- API GraphQL et SDK du hackathon : non lus (guide technique derrière le mot de passe de l'événement).
