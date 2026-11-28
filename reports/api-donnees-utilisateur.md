# Ce que l'API GraphQL de Deezer dit des goûts d'un auditeur

Relevé le 28 nov. 2026 par introspection du schéma de `https://pipe.deezer.com/api` : la description des types se lit sans connexion. Les champs existent tous. Testé ensuite avec le compte de l'équipe, connecté par le kit (28 nov., 15h30) : voir « Testé avec le compte de l'équipe » plus bas.

Limite connue : un seul compte Premium par équipe, neuf, donc à l'historique presque vide (`reports/guide-technique.md`). Pour un vrai goût, il faut écouter avec ce compte pendant le hackathon, ou lire le profil public d'un autre compte (`user(id)`).

## Le compte connecté : `me` (type `PrivateUser`)

| Champ | Ce qu'il donne | Étape possible |
|---|---|---|
| `charts { tracks, artists, albums, playlists, flowConfigs }` | Les titres, artistes et albums les plus écoutés | goût de départ du trajet (2), étoiles perso (`map.setMine`) |
| `recentlyPlayed`, `listeningHistoryRawTracks` | L'historique d'écoute | goût de départ |
| `userFavorites { tracks, artists, albums, playlists }` (et `favorites` côté `user`) | Les coups de cœur | étoiles perso |
| `recommendations { artists, playlists, newReleases, hotTracks, favoriteTracksFromUser(userId) }` | Les recommandations de Deezer pour ce compte, et les favoris d'un autre utilisateur proposés au compte | trajet, soirée |
| `flow`, `flowConfigs`, `flowTuner`, `madeForMe` | Flow, ses humeurs, les mixes faits pour l'auditeur | trajet |
| `personalStats(campaignTitle) { cards }` | Le récap de l'année (« Deezer Wrapped ») | story (6) |
| `songCatcherHistory` | Les sons retrouvés par SongCatcher | fredonnement (1) |
| `bannedFromRecommendation` | Ce que l'auditeur a refusé | trajet (à éviter) |

## Un autre auditeur : `user(id)` (type `User`)

`publicPlaylists`, `favorites`, `favoriteTracksPlaylist`, `charts`, `artistsWithFavoritedContent`, et surtout **`compatibilityScore`** (score de compatibilité de goûts avec le compte connecté) et `compatibilityStory`. Si chaque pote donne son identifiant de profil Deezer, la soirée (4) peut partir de vrais goûts, à vérifier selon ce que la confidentialité de chaque profil laisse lire.

## Les mixes de Deezer

- **`trackMix(trackIds, limit, startWithInputTrack)`** : un mix calculé par Deezer à partir de **plusieurs titres de départ**. C'est exactement l'entrée de la soirée (un son par pote), et une source de « ponts » entre goûts éloignés.
- `artistMix(artistIds, limit)` : la même chose à partir d'artistes.
- `Track.recommendedTracks`, `Track.relatedTracks`, `Artist.relatedArtist` : déjà notés dans le guide technique.

## Music Together : la playlist de groupe de Deezer

`musicTogetherGroup(id) { members, curatedTracklist, suggestedTracklist(mood), affinitiesStory }`, `musicTogetherAffinity(groupId, memberId) { compatibilityScore, discoveryTracks, discoveryArtists }`, et les mutations `musicTogetherCreateGroup`, `musicTogetherJoinGroup`, `musicTogetherRefreshSuggestedTracklist`. C'est la fonction de Deezer la plus proche de notre étape 4. Il faut plusieurs vrais comptes pour la remplir, donc elle sert surtout de référence (et de point à citer au pitch : on va plus loin en traversant la galaxie).

## Le blind test de Deezer

`blindTest(id, type)`, `blindTestsByType`, mutations `blindTestStartSession` et `blindTestMakeAGuess`. Proche de l'étape 5 (jeu). À regarder avant de réinventer les manches.

## Testé avec le compte de l'équipe (28 nov., 15h30)

- `me.charts` et `me.recentlyPlayed` : vides, le compte n'a encore rien écouté.
- `me.userFavorites` : 4 titres et 10 artistes (Soprano, Keen' V, Souf…), ajoutés par quelqu'un de l'équipe ou par l'IT.
- `me.recommendations` : répond déjà (artistes : Sexion D'Assaut, Carla, Zbig… ; `hotTracks` : Ninho, Souf, Médine…), tiré de ces favoris.
- `me.flow` : erreur. `me.personalStats` : répond, avec une campagne nommée « playground », sans contenu utile.
- **`trackMix` marche, et fait de vrais ponts.** Avec Daft Punk « One More Time » (3135553), Fela Kuti « Water No Get Enemy » (72367278) et Nina Simone « Feeling Good » (62375102), il rend les trois titres puis 40 titres funk, soul et afrobeat qui les relient : Manu Dibango, Ebo Taylor, Cymande, Tony Allen, Gil Scott-Heron, Mulatu Astatke, Miriam Makeba, Betty Davis… Le mix penche vers Fela Kuti ; pour équilibrer, alterner les sources ou appeler `trackMix` par paires.

## Prudence

Les mutations (`addTrackToFavorite`, `createPlaylist`, `musicTogetherCreateGroup`…) modifient le compte de l'équipe : jamais en boucle, jamais sans le vouloir pendant la démo.
