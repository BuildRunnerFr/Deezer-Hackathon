# Les maquettes vidéo : ce qu'elles montrent et comment elles sont faites

Huit maquettes vidéo explorent les idées du track 1. Chacune montre un geste de l'utilisateur et sa conséquence, en 20 à 54 s, à 1920×1080 et 30 images/s, avec le son des extraits Deezer. Elles sont rendues avec Remotion, une bibliothèque qui fabrique des vidéos à partir de composants React.

Les vidéos et leurs images sont attachées à la release [`maquettes-video`](https://github.com/BuildRunnerFr/Deezer-Hackathon/releases/tag/maquettes-video) du dépôt, hors de l'historique git (elles dépassent la limite de 2 Mo du crochet de commit). Elles contiennent des extraits et des pochettes Deezer : elles ne se partagent pas hors du dépôt. Pour les récupérer : `gh release download maquettes-video -D maquettes-video`.

Cette fiche sert aux agents qui construisent `track1/` : elle décrit ce que chaque maquette montre et les techniques qui l'ont rendue possible, pour qu'on les réécrive dans l'application. Le code du projet de maquettes est dans [`kickoff/maquettes/remotion/`](maquettes/remotion/) : `scripts/` prépare les données (graphe, carte, extraits, énergie, CLAP, trajets), `src/map/` dessine la carte, `src/ui/` porte les composants, `src/demos/` contient une composition par maquette (`Demo1.tsx` à `Demo7.tsx`, `Final.tsx`). Les données qu'il produit (`public/`, `cache/`) restent hors du dépôt.

## Ce qui sert à toutes les maquettes

### Les données, préparées une fois
Toutes les maquettes partent de l'API publique Deezer (`api.deezer.com`), interrogée par des scripts Node avant le rendu.

- Un client unique espace les appels de 115 ms (environ 9 requêtes/s), sous la limite mesurée d'environ 50 requêtes par 5 s. Il relance après 5 s sur l'erreur de quota (code 4), et garde chaque réponse sur disque pour ne jamais redemander la même chose.
- Les URL d'extrait sont signées et expirent au bout de 15 min. Il faut télécharger l'extrait juste après `/track/{id}`.
- `bpm` vaut 0 sur la plupart des titres, et l'API n'a aucun champ d'énergie. L'énergie se mesure sur l'extrait (voir la maquette 3).
- `/genre/{id}/artists` et `/chart/{id}/artists` renvoient le même top France pour tous les genres. Ils ne servent à rien pour placer des artistes par genre.
- `api.deezer.com` n'envoie pas d'en-tête CORS : un navigateur ne peut pas l'appeler directement. Il faut passer par le serveur, ou par le mode JSONP de l'API (`output=jsonp`). Le CDN des extraits envoie `Access-Control-Allow-Origin: *`.
- `https://api.deezer.com/album/{id}/image?size=medium` redirige vers la pochette, ce qui suffit pour une balise image ou un Canvas.

### Le graphe et la carte
La carte place 3 902 artistes reliés par 13 073 liens « artistes similaires ».

1. **Les graines** : les artistes les plus présents dans 38 radios de genre (`/radio/{id}/tracks?limit=100`, 28 artistes par radio), plus 19 artistes cherchés à la main pour l'afro, le néo-classique et la k-pop. Cela donne 989 graines, chacune étiquetée par sa radio (genre et quartier).
2. **Les voisins** : `/artist/{id}/related?limit=20` pour chaque graine. On garde les graines et les artistes qui ont au moins deux liens.
3. **Les genres** : chaque artiste sans étiquette prend le genre majoritaire de ses voisins, en 12 passes (les graines comptent double).
4. **La mise en page** avec d3-force, en deux temps. Une petite simulation place d'abord les 21 genres, attirés par le nombre de liens entre eux : le jazz finit près de la soul, le metal près du rock. Une seconde simulation place les artistes, tirés par leurs liens et retenus près de l'ancre de leur genre. La graine aléatoire est fixe, donc la carte sort identique à chaque fois.
5. **Le titre phare** de chaque artiste (`/artist/{id}/top?limit=3`) et sa pochette.

Il manque des artistes importants pour le pitch : aucun artiste de drill UK (Central Cee, Skepta, Stormzy), deux seulement en samba, et pas Aya Nakamura, Stromae, Orelsan, Arctic Monkeys, Air, Tame Impala ni Frank Ocean. Il faut les ajouter comme graines.

### Le dessin de la carte
Une seule fonction dessine toute la carte dans un Canvas 2D à partir d'une caméra `{x, y, z}` (centre et pixels par unité). Elle ne garde aucun état. Les couches, dans l'ordre :

1. Fond et poussière en parallaxe lente.
2. Terrain : un halo coloré par artiste (couleur de son genre), flouté, calculé une seule fois dans une image hors écran. C'est lui qui fait apparaître les continents.
3. Liens, dont l'opacité dépend du zoom.
4. Points, dont la taille suit la popularité (log du nombre de fans).
5. Constellation « mes artistes », reliés en jaune acide et scintillants.
6. Pochettes : la taille voulue vaut zoom × popularité. On place d'abord les plus populaires, les autres rétrécissent pour ne pas les chevaucher, puis disparaissent.
7. Étiquettes : les noms de continents s'effacent quand on zoome, ceux des quartiers apparaissent.
8. Gestes : lasso, cercle de destination, ancien trajet en pointillés, trajet, étapes, marqueur.
9. Titre en lecture : un anneau qui pulse et des barres beat. Si l'artiste sort du cadre, une étiquette s'épingle au bord de l'écran avec une flèche vers lui.

Les vols de caméra suivent la courbe de van Wijk (`interpolateZoom` de d3-interpolate) : dézoom, vol, puis zoom. Le zoom à la molette garde le point sous le curseur.

Une mesure dans Chromium sans GPU donne 12 ms par image en vue globale, 26 ms en zoom fort, mais **189 ms à l'échelle d'un quartier** (747 pochettes, chacune avec ombre floue et masque arrondi). Pour une carte interactive, il faut plafonner les pochettes vers 150 par image et préparer chaque pochette une fois, déjà arrondie et ombrée.

### La voix
Les voix des maquettes viennent de Piper, une synthèse vocale qui tourne en local (voix françaises génériques `fr_FR-tom-medium` et `fr_FR-siwis-medium`), normalisées à −16 LUFS avec ffmpeg. Aucune voix d'artiste, aucun clone. Dans l'application, ce sera Gradium.

Pendant que quelqu'un parle, la musique baisse (ducking) puis remonte. La phrase dite s'affiche en grand, mot par mot, le mot en cours en violet clair.

## 1. La carte navigable

**Ce qu'on voit.** Les artistes de l'utilisateur brillent en constellation. Il zoome à la molette vers la soul et entend Marvin Gaye à l'approche. Il survole Stevie Wonder, dont la pochette grossit. Il entoure une zone au lasso (8 titres de soul et de Motown), puis trace une route à main levée vers le jazz vocal (7 titres) et enregistre la playlist.

**Comment c'est fait.**
- La constellation relie les artistes de l'utilisateur dans l'ordre du plus proche voisin.
- Le lasso est lissé en Catmull-Rom. Un test point-dans-polygone donne les artistes à l'intérieur, triés par nombre de fans, un titre par artiste (sans doublon, sans chant de Noël).
- La route ramasse les artistes à moins de 14 unités de la polyligne, rangés selon leur position le long du tracé (distance à la polyligne et abscisse curviligne).
- Le son à l'approche monte quand la caméra s'approche de l'artiste.

## 2. La carte pilotée à la voix

**Ce qu'on voit.** L'utilisateur écoute du rap français (Maes, puis Niska, Koba LaD, Kaaris…). Il dit « Emmène-moi vers quelque chose de plus calme, sans quitter le français ». La musique baisse sous sa voix, deux intentions s'affichent en puces, un marqueur vole du rap vers la chanson française, et la file se remplace titre par titre (Feu! Chatterton, Ben Mazué, Grand Corps Malade, Cœur de pirate…) sans couper le son.

**Comment c'est fait.** La phrase devient des contraintes : une zone de la carte (chanson française), une énergie (plus calme), une langue (déduite du genre, l'API ne la donne pas). Le marqueur suit une courbe lissée entre les deux zones. La file se remplace une ligne après l'autre, avec un léger décalage.

## 3. Le Flow avec son arc d'énergie

**Ce qu'on voit.** La session a une courbe d'énergie prévue sur 40 minutes, qui monte. L'utilisateur dit « Atterris en douceur dans vingt minutes ». La courbe se redessine vers le bas, l'ancienne reste en pointillés, la file change et le titre en cours continue. Il demande « Pourquoi ce titre ? » et la réponse s'appuie sur des faits vrais : voisin direct de Daft Punk, énergie 0,72.

**Comment c'est fait.**
- **L'énergie** de chaque extrait de 30 s se mesure avec ffmpeg : sonie intégrée (filtre `ebur128`, en LUFS), brillance (centroïde spectral, filtre `aspectralstats`) et plage dynamique (LRA). Chaque mesure est ramenée entre 0 et 1, puis énergie = 0,55 × sonie + 0,30 × brillance + 0,15 × (1 − plage dynamique).
- **Le vivier** : les voisins à deux sauts de Daft Punk sur le graphe.
- **Le planificateur** avance dans le temps. À chaque place, il prend le titre dont l'énergie est la plus proche de la courbe cible 100 s plus loin, avec un bonus si l'artiste est voisin du précédent. La nouvelle courbe descend en cosinus de l'énergie actuelle jusqu'à 0,4 en 20 minutes.
- **Le « pourquoi »** se construit à partir des faits du graphe et de l'historique (« X est un voisin direct de Y, que tu as écouté il y a 7 min. Son énergie (0,72) commence la descente. »). Le LLM peut reformuler, il n'invente pas.

## 4. Le trajet avec escale

**Ce qu'on voit.** L'utilisateur choisit Metallica comme départ et Fela Kuti comme arrivée. Le trajet traverse la carte par la soul (12 titres). Il glisse une escale sur Herbie Hancock, et le trajet se redessine par le jazz, l'ancien restant en pointillés.

**Comment c'est fait.** Plus court chemin (Dijkstra) dans le graphe des artistes similaires. Un saut coûte sa distance sur la carte plus une pénalité fixe `H`. Avec `H = 6`, le trajet colle à la géographie ; avec `H = 200`, il prend le moins d'étapes possible. Une escale coupe le calcul en deux morceaux. Un ensemble d'artistes à éviter écarte ceux sans extrait. C'est instantané sur 3 902 artistes. Édith Piaf n'a de chemin vers aucun de ces artistes : certains artistes sont isolés dans le graphe.

## 5. Les notes vocales de pochette

**Ce qu'on voit.** L'utilisateur ajoute « La grenade » à sa mixtape « Pour Léa » et maintient un bouton pour dire en 5 s pourquoi il l'a choisie. Il relance la playlist, et sa voix passe entre les morceaux, avec la pochette du titre suivant à l'écran.

**Comment c'est fait.** Dans l'application, ce serait un enregistrement MediaRecorder de 5 s rangé avec l'identifiant du titre, un lecteur qui intercale les notes entre les titres avec un fondu, et une transcription pour les sous-titres. Le micro du navigateur exige HTTPS (ou `localhost`).

## 6. L'alchimie de morceaux

**Ce qu'on voit.** L'utilisateur glisse Daft Punk et Stevie Wonder dans un creuset, et une liste de 6 titres apparaît. Il retire Moby et la liste devient french touch et disco (Supermen Lovers, L'Impératrice). Il ajoute le mot « cuivres » et la liste se recompose (Ray Parker Jr., Kool & The Gang, Booker T.).

**Comment c'est fait.**
- Des embeddings audio CLAP (modèle ouvert `laion/clap-htsat-unfused`, avec transformers et torch sur CPU) calculés sur chaque extrait : trois fenêtres de 10 s à 48 kHz, moyennées. Environ 0,25 à 0,3 s par extrait sur un processeur de bureau.
- Les embeddings sont centrés sur la moyenne du vivier, pour que les écarts entre titres ressortent.
- Le mot passe par l'encodeur de texte du même modèle. Son cosinus avec chaque titre est ramené en score z sur le vivier.
- Score = moyenne des cosinus avec les titres ajoutés − 0,7 × cosinus avec le titre retiré + 0,12 × score z du mot. Un seul titre par artiste dans le résultat.
- CLAP comprend bien « cuivres », mal « piano ballad » (qui remonte Whitney Houston). Il faut tester les mots avant de les montrer.
- Le dataset du hackathon fournit ses propres embeddings de titres, qui peuvent remplacer CLAP.

## 7. Le jeu de groupe

**Ce qu'on voit.** Quatre amis, chacun avec son téléphone. L'animateur donne la main à Inès, qui choisit un titre pendant que les autres attendent. Les trois autres devinent pourquoi, Inès répond à la voix, les points tombent. Le titre entre dans la playlist du groupe avec sa note vocale, et l'animateur passe la parole à Sam, qui a le moins parlé.

**Comment c'est fait.** Dans l'application, ce serait une salle temps réel (WebSocket) avec un état par téléphone, une banque de consignes, la voix de l'animateur par Gradium et un compteur de temps de parole tiré de la transcription. Un seul haut-parleur joue la musique, les téléphones ne lisent rien en même temps.

## 8. La démo finale (54 s)

**Ce qu'on voit.** Une seule séquence, pilotée à la voix du début à la fin.

1. « Emmène-moi de Daft Punk à Fela Kuti, en passant par le jazz. » Trois puces s'affichent, le trajet se dessine : 13 titres, 63 min. L'arc d'énergie du trajet se remplit en bas de l'écran pendant que le marqueur avance.
2. « Plus de cuivres. » L'ancien trajet passe en pointillés. Le nouveau garde le début jusqu'à Nina Simone (le titre en cours continue) puis passe par Louis Armstrong, Lionel Hampton, Coleman Hawkins, Dizzy Gillespie et Clifford Brown : 16 titres, 73 min. L'arc se redessine.
3. « Pourquoi ce titre ? » La réponse : « Clifford Brown est un voisin direct de Dizzy Gillespie sur la carte Deezer, et ses cuivres sont dans le top 1 % des extraits autour. »
4. « Garde ce trajet pour Léa. » La caméra dézoome sur tout le trajet, la playlist est enregistrée.

**Comment c'est fait.**
- Premier trajet : Dijkstra avec `H = 200`, sinon le chemin entre Daft Punk et Fela Kuti passe par la pop des années 80.
- « Plus de cuivres » : un vivier de 396 titres à deux sauts du trajet, embeddings CLAP, score z du mot « brass ». Une Dijkstra pondérée par CLAP change à peine le trajet, parce que le graphe a des goulots. La bonne méthode : chercher des paires d'escales parmi les artistes les plus cuivrés (score z > 1,5), garder les trajets de 9 étapes au plus qui quittent l'ancien trajet tout de suite après le titre en cours, et prendre celui dont le score moyen est le plus haut.
- Le « pourquoi » combine deux faits vérifiables : un lien du graphe et un rang CLAP.
- La caméra mélange une vue qui cadre tout le trajet et une vue qui suit le marqueur.

## Ce qu'on retient pour `track1/`

- La carte, le trajet avec escales et le « pourquoi » fondé sur des faits portent les étapes 1 à 3 du pitch.
- Le jeu et les notes vocales demandent plusieurs personnes sur scène ou un enregistrement : ils coûtent cher pour 4 minutes.
- Chaque étape garde un son qui joue, sinon la démo perd « l'instant musique ».
- L'interface suit `brand/kit/` (couleurs, polices, module titre, beat, barre de voix).
