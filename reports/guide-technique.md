# Guide technique Deezer du hackathon : ce qu'il faut retenir

Lu le 28 nov. 2026 sur https://unaite.deezer.events/docs, `/reference/graphql-api`, `/reference/sdk-for-music-streaming`, et sur les deux kits publics (https://github.com/PaulCailly/unaite-deezer-sample-typescript et `…-sample-python`, licence MIT, version 1.1.1). Décision débloquée : la pile technique de `track1/` et ce que la démo peut montrer.
Trois passages de la page `/docs` n'ont pas pu être lus (l'outil de lecture les a masqués) : l'URL d'autorisation OAuth, la fin de l'exemple de première requête, le corps du renouvellement de session. Le code des kits les contient.

## Les accès, dans l'ordre
1. Un seul responsable par équipe tape `/acces creer nom:<équipe>` dans `#général` (bot « Unaite × Deezer — Accès »). La réponse n'est visible que par lui : un code d'équipe et le mot de passe des ressources. `/acces retrouver` les redonne.
2. Chaque membre ouvre « Mes accès équipe » (https://unaite.deezer.events/redeem) avec ce mot de passe et ce code. On y trouve : le client OAuth de l'équipe (`unaite-group-acNN`, son `client_id`), l'`app_id` du SDK, le jeton JFrog (lecture seule, expire le 30 nov. à 17h06), le compte Deezer Premium, et un fichier `.env` prêt à télécharger.
3. Le data challenge a ses propres identifiants (`/datachallenge auth` sur Discord), pour https://hackdeezer.unaite.fr.
4. Chaque participant signe un document papier à l'accueil.

## Ce que ça impose à la démo
- **L'application tourne sur `http://localhost:3000`, et nulle part ailleurs.** Le retour de connexion enregistré est exactement `http://localhost:3000/callback`. Une adresse IP, un tunnel ou un domaine tiers sont refusés. Aucun hébergement public n'est autorisé à ce stade : la démo se joue sur un portable.
- **Un seul compte Premium par équipe.** Les favoris lisibles par l'API sont ceux de ce compte, donc presque vides : le goût d'un auditeur ne viendra pas de son historique Deezer réel. Il faut le construire (questions d'entrée, écoute en direct, ou playlists du dataset).
- **Lecture de titres complets** par le lecteur du SDK, avec le compte Premium, après un clic de l'utilisateur. Les droits du titre et du territoire s'appliquent.
- **La vitesse de lecture ne se change pas** pour la musique (interdit par le SDK).
- **Le navigateur n'appelle pas Deezer en direct** (blocage CORS, une règle de sécurité des navigateurs) : tout passe par un petit serveur local, déjà écrit dans les kits (`POST /api/pipe`, `POST /api/media`).
- **Traitement volumineux sur l'API** : se coordonner avec le staff avant.
- **Les mutations GraphQL modifient le compte connecté** (favoris, playlists) : prudence en démo.

## Les kits de démarrage
Deux kits au même parcours (connexion, recherche, lecteur, pause et reprise, renouvellement de session) : TypeScript (Node.js 22.18 ou plus, interface sans framework) ou Python (3.10 ou plus, Flask). Un seul à la fois, les deux prennent le port 3000.
- Variables : `DEEZER_CLIENT_ID`, `DEEZER_APP_ID` dans `.env`. Pas de `client_secret`.
- SDK privé : `JFROG_TOKEN` dans le terminal, puis `npm run sdk:install` (installe `@deezer/sdk-player@8.8.6` et `@deezer/sdk-auth@3.0.2`). Après un `npm ci`, relancer cette commande.
- TypeScript : mettre `skipLibCheck: true`, les types publiés du lecteur sont incomplets.
- Un bac à sable GraphQL est fourni : `localhost:3000/playground`, une fois connecté.
- Kits mobiles Android (Kotlin) et iOS (Swift) disponibles dans l'espace protégé.

## Connexion (OAuth avec PKCE, sans secret)
Client `acNN`, `scope=all`. Échange et renouvellement : `POST https://oauth.deezer.com/token`. Les jetons de renouvellement restent côté serveur. Un jeton « client credentials » ne marche ni pour l'API GraphQL ni pour le lecteur ; il sert seulement à la « Simple API » du catalogue.

## L'API GraphQL (« Pipe »)
`POST https://pipe.deezer.com/api`, en-tête `Authorization: Bearer <jeton utilisateur>`. Une erreur peut arriver avec un code HTTP 200 : lire le champ `errors`.
- **Track** : `title`, `duration`, `bpm`, `gain`, `popularity`, `releaseDate`, `isExplicit`, `album`, `contributors`, **`relatedTracks`**, **`recommendedTracks`**, `isFavorite`, `isBannedFromRecommendation`.
- **Artist** : `name`, `fansCount`, `bio { summary }`, `picture`, **`relatedArtist`**, `topTracks`, `albums`, `hasSmartRadio`, `isBannedFromRecommendation`.
- **Album** : `displayTitle`, `type`, `cover`, `label`, `releaseDate`, `tracks`, `fansCount`.
- **Playlist** : `title`, `description`, `owner`, `tracks`, `fansCount`, `isCollaborative`, `creationDate`.
- **me.favorites** : albums, artistes, playlists, titres favoris du compte connecté.
- `search(query: …)` : recherche d'artistes et de titres.

## Le lecteur web (SDK)
- File d'attente : `setQueue` (liste d'identifiants de titres, ou file infinie « Flow »), `add` à un index, `removeAt`, `getAllMedia`, `getCurrentIndex`, `canEdit` (la file Flow n'est pas modifiable).
- Lecture : `play`, `pause`, `next`, `previous`, `seek(secondes)`, `goTo(index, secondes)`, `volume` de 0 à 1.
- Événements : changement d'état, progression, changement de titre, erreurs, limitations.
- Réglages : mélange, répétition, qualité audio, normalisation du volume.

## À vérifier dès qu'on a les accès
1. Les `song_id` du dataset sont « anonymisés » : correspondent-ils aux identifiants de titres de l'API ? Sinon il faut passer par titre + artiste (`search`) pour relier le modèle du track 2 au lecteur. Question à poser à un mentor.
2. Le parcours « valider votre poste » du guide : installer le SDK, se connecter, une requête GraphQL sans erreur, lire un titre complet, pause et reprise, renouvellement, le tout sur le Wi-Fi invité.
3. La latence réelle de la voix Gradium sur ce Wi-Fi.
