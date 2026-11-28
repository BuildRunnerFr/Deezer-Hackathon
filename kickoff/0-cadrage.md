# Cadrage (étape 0 du kickoff)

Sources : https://unaite.deezer.events/ (mis à jour le 23 nov.), https://hackdeezer.unaite.fr/info, Discord « Hack Deezer X Unaite », lus le 28 nov. à 11h15. Le guide technique (`/docs`, SDK, API GraphQL) est derrière le mot de passe de l'événement : non lu.

## Le brief, mot pour mot
- **Track 1, Hyper-personnalisation** (GenAI, applicatif, format libre) : « On peut écouter un titre en boucle et vouloir tout autre chose le lendemain. Imaginez une expérience qui s'adapte à nos goûts, à nos envies ou aux personnes avec qui on écoute. Appli, extension, assistant vocal : à vous de choisir. » Pistes : l'humeur et le moment de la journée ; l'écoute à plusieurs ; la découverte de nouveaux artistes ; la voix et la conversation.
- **Track 2, Data catalogue** (machine learning, challenge compétitif) : « On vous donne le début d'une playlist, à vous de deviner la suite. » Corpus de playlists Deezer, métadonnées (dont popularité), embeddings collaboratifs et audio. Pistes : les titres les plus populaires ; les titres souvent réunis ; la similarité entre titres ; l'ordre des morceaux.
- **Règlement** : « Chaque équipe travaille sur l'un des 2 tracks. » Équipes de 4. Code écrit pendant le hackathon. Dataset, SDK et API réservés au hackathon, sans redistribution.

## Track 2 en chiffres
- Test : 7 000 playlists, six scénarios (702 titre seul ; 682 titre + 1 morceau ; 710 cinq morceaux sans titre ; 722 dix morceaux sans titre ; 3 500 titre + dix morceaux ; 684 titre + 25 morceaux au hasard).
- Rendu : 50 morceaux distincts classés par playlist, hors morceaux fournis, soit 350 000 lignes CSV (`playlist_id,rank,track_id`). Une soumission valide par heure. Classement public sur une partie du test, classement final sur le reste.
- Score : moyenne harmonique du NDCG@50 (bonnes réponses en haut de liste) et du Recall@50 (part des titres masqués retrouvés). Référence à battre : 0,036 (NDCG 0,048, Recall 0,029). Aucune équipe classée à 11h15.
- Fournis : script d'évaluation Python, notebook de départ XGBoost, DuckDB conseillé pour lire les Parquet.

## Jury et rendu
- Critères : **utilité** (« un vrai besoin d'écoute ou d'exploration du catalogue »), **originalité** (« quelque chose de nouveau »), **réalisation** (« fonctionne et tire parti des outils fournis »), **pitch** (« on comprend le projet en 4 minutes »).
- Mentors Deezer : Victoire Westendorp (produit), Clémence Vast (machine learning), Sylvain Retel et Paul Cailly (software engineering). Composition du jury : non publiée [?].
- Dimanche 12h00 fin du build ; 13h00 lien + quelques lignes sur Discord ; 14h00 pitch 4 min + 2 min ; 16h00 finale, 3 équipes par track, 6 min + 3 min. « Montrez le projet qui tourne. »
- Prix par track : 1 000 € / 500 € / 250 €, plus un an de Deezer Premium.
- Fermé : l'API Songcatcher (reconnaissance de titres) n'est pas accessible (mentor, 28 nov. 11h10).

## L'équipe
Adem, Titouan, Ethan, un quatrième [?]. Quatre profils tech et créatifs. Niveau d'ambition et avantage propre à l'équipe : à dire par Adem.

## Carte de rejet (ce qui tue une idée ici)
1. Hors du track : une idée du track 1 qui ne s'adapte à rien (ni goûts, ni envie, ni entourage).
2. Déjà chez Deezer ou Spotify : Flow, Flow Moods, Shaker (écoute à plusieurs), Daylist, AI DJ, Blend, Jam. À vérifier à l'étape terrain avant toute idée.
3. Ne tourne pas dimanche à 14h : le jury veut voir le projet marcher, pas des slides.
4. N'utilise pas les outils fournis (SDK, GraphQL, dataset, Gradium) : le critère réalisation le demande.
5. Incompréhensible en 4 minutes par quelqu'un qui n'a pas suivi.
6. IA décorative : si on retire le modèle et que ça marche encore, c'est perdu.
7. Dépend de Songcatcher ou d'une donnée qu'on n'a pas (historique d'écoute réel d'un utilisateur : à vérifier dans le guide technique).
8. Interdits d'office : chatbot musical, dashboard d'écoute, « plateforme qui aide à découvrir », extension qui alerte.
