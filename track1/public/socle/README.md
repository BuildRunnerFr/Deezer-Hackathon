# La coque de l'appli : une réplique de la web app Deezer

Lot socle (#10). La démo du track 1 se joue **dans une réplique de la web app Deezer connectée** : barre latérale, recherche, lecteur du bas, accueil, playlist, artiste, file d'attente, Explorer, Blind Test. Nos fonctions y entrent comme si Deezer les avait livrées.

Ouvrir : `npm start` dans `track1/`, puis **http://localhost:3000/socle/**.

Une fois, à la racine du dépôt, pour fabriquer les données de l'accueil et de la bibliothèque (API publique Deezer, sans clé, rangées dans `data/socle/`, jamais dans git) :

```sh
python3 -I track1/scripts/socle/construire-donnees.py
```

Références visuelles : les 13 captures du vrai Deezer connecté dans `brand/deezer-web/` (accueil, Flow, coups de cœur, bibliothèque, playlist, artiste, recherche, lecteur en grand et file d'attente, menu « … », Explorer, Blind Test).

## Où vivent nos fonctions

| Page | Adresse | Entrée dans l'appli | Module chargé | Lot |
|---|---|---|---|---|
| Galaxie | `#/galaxie` | « Ma galaxie » dans la navigation de gauche (ouvre `#/galaxie?moi=1`, la galaxie personnelle du lot carte), tuile violette « Galaxie » d'Explorer, bouton « Voir sur la galaxie » d'une playlist créée | `/map/socle.js` | carte #6 |
| Voyage | `#/voyage` | « Créer une playlist » > « Nouvelle playlist » (Bibliothèque > Playlists, ou le « + » de la section Playlists de la barre latérale) | `/agent/socle.js` | trajet #11 |
| Soirée | `#/soiree` | « Créer une playlist » > « Playlist collaborative » | `/room/socle.js` | collectif #7 |
| Pourquoi ce son ? | `#/jeu` | tuile de la page Blind Test | `/game/socle.js` | jeu #8 |
| Tout autre lot | `#/lot/<dossier>` | lien ou entrée de menu | `/<dossier>/socle.js` | — |

**Le contrat** : dans SON dossier public (`track1/public/<dossier>/`), le lot ajoute `socle.js`, un module qui exporte

```js
export function mount(root, dz) {
  // root : le conteneur #lot-root de la page, vide, sous la barre du haut et au-dessus du lecteur
  // dz : l'API de l'appli (ci-dessous)
  root.innerHTML = '<div class="ma-page">…</div>';
  return () => { /* facultatif : démontage quand on quitte la page */ };
}
```

Aucun fichier du socle à modifier : la réplique charge le module à l'ouverture de la page.

Un lot présent sur toutes les pages (micro, fredonnement) exporte en plus `setup(dz)`, idempotent : le socle l'appelle au démarrage pour `/voice/socle.js` et `/hum/socle.js`. Pour en ajouter un, commentaire sur #10. Tant qu'il n'existe pas, la page affiche ce qu'elle attend. Les styles du lot vont dans ses propres fichiers (pas de `<style>` ni de `<script>` en ligne : la CSP du kit les refuse).

## L'agent Deezer : le bouton en bas à droite

Une pastille violette avec le cœur du logo, dont les barres s'allument une à une (« lueur », aucune ne bouge). À l'appui, la carte d'écoute s'ouvre dans le coin bas droit (variante 1, « la carte sobre ») : cadre gris, point violet et « À l'écoute », l'onde en barres blanches, la transcription en direct (mots confirmés en blanc, mot en cours en gris) et le bouton « Terminer ». C'est l'entrée unique des tâches vocales : le fredonnement d'abord (étape 1), puis le voyage et « C'est qui ? ».

Icône de rechange, le **mémo vocal** (une onde d'ovales qui respire) : `http://localhost:3000/socle/?agent-icon=memo`, ou `dz.agent.icon('memo')`.

```js
dz.agent.on('open', () => { /* l'utilisateur a appuyé : écoute le micro */ });
dz.agent.state('parle', 'Deezer, c’est quoi cette musique déjà ?');   // ecoute, parle, fredonne, cherche, candidats, trouve
dz.agent.state('repond', 'Je ne trouve pas cet artiste.');             // la réponse de l'agent : libellé « Je réponds », pas « À l'écoute »
dz.agent.level(0.6);                 // niveau du micro à chaque image (sinon l'onde est simulée)
dz.agent.found([t1, t2, t3]);        // la fiche « son trouvé » : t1 joue, t2 et t3 en « Ou peut-être »
dz.agent.found(track);               // un seul titre (track.confidence, 0 à 1, donne « 93 % de ressemblance »)
dz.agent.choose(1);                  // joue un autre candidat de la fiche (index ou titre)
dz.agent.on('choose', (track) => {});            // titre joué dans la fiche (le premier, puis chaque pastille)
dz.agent.on('refine', async (track, cands) => {  // micro « Préciser » : écoute, puis rappelle dz.agent.found(nouvelle liste)
});
dz.agent.on('reject', (track) => {});            // « Pas ça »
dz.agent.lastFound();                // le dernier son joué dans une fiche (même fermée, même par dz.fx.found), ou null
dz.agent.close();
```

Le rideau a une hauteur fixe : d'un état à l'autre, seuls la vague et la phrase bougent. La phrase entre par le bas avec une légère déformation (motion de la marque) ; si elle prolonge la précédente (transcription mot à mot), seuls les mots ajoutés entrent. `cherche` a sa propre animation (une bande claire balaie la vague, la lueur du cœur de l'en-tête accélère). En mode `candidats`, la vague devient le « beat » (un ovale par colonne, comme un égaliseur).

### La fiche « son trouvé » (variante 1, « la fiche calme »)

`dz.agent.found(tracks)` ouvre la fiche au centre de la page (module `js/found.js`, styles `found.css`). L'apparition est un seul mouvement d'environ 1,4 s :

1. carte d'écoute ouverte, la vague se resserre vers le centre et se condense en un carré (0,4 s) ; carte fermée (fredonnement sur sa page, `dz.fx.reveal`), le carré éclot sur place ;
2. le carré glisse jusqu'à la place de la pochette pendant que la carte d'écoute s'efface sous le voile ;
3. la vraie pochette se révèle dans le carré, et la musique monte en fondu (0,9 s) ; ce qui jouait avant s'arrête ;
4. la fiche se déplie autour de la pochette : titre depuis la gauche, actions, en-tête et pied, puis la lueur de la pochette.

Avec `prefers-reduced-motion`, la fiche apparaît en fondu de 0,2 s et la musique part tout de suite. Le fondu du son passe par `dz.audio.volume` et s'arrête dès qu'un autre lot change le volume. La fiche fait 820 px de large, sur la surface de l'appli (`--n190`), sans liseré violet :

- en-tête : micro, « Trouvé en fredonnant », une petite onde grise qui suit le son tant que l'extrait joue (`meter.js`), la croix ;
- le titre, l'artiste, la confiance en pastille (« Pile dessus », « Très proche »… si `track.confidence` est fourni) ;
- une rangée d'actions : « Voir sur la galaxie » (seul bouton plein, `data-act="galaxy"`), coup de cœur (`dz.like`), file d'attente (`dz.addToQueue` + `dz.fx.queued`), re-fredonner (événement `refine`) ;
- la pochette à droite, avec une lueur douce tirée d'elle en haut à droite ;
- sous un filet, « Ou peut-être » (les candidats 2 et 3 en pastilles : un clic le joue et met la fiche à jour) et « Pas ça » (le candidat suivant prend la place ; plus aucun : la fiche se ferme).

Rappeler `dz.agent.found()` pendant que la fiche est ouverte la met à jour sur place (après « Préciser », par exemple). `dz.agent.found` renvoie une promesse de la fiche : `{ update(tracks), choose(i), close(), done }`, où `done` se résout à la fermeture avec `'close'`, `'reject'` ou `'galaxy'`.

### Passation vers la galaxie (contrat avec le lot carte)

« Voir sur la galaxie » ne fait pas le vol : le lot carte (`lot/carte-arrivee`) s'en charge. Le socle s'arrête ici :

1. la fiche se replie, la pochette reste en place sous forme de clone fixe (`img.trg-disc`, `position: fixed`, z-index 80, coins de 8 px) ;
2. l'écran passe au noir et `#/galaxie` s'ouvre ;
3. dès que `window.map.flyTo` existe (2 s au plus), le socle envoie sur `window` :
   ```js
   new CustomEvent('dz:agent-found', { detail: { track, cover, from: { x, y, width, height }, handoff: clone } })
   ```
   `cover` est l'URL de la pochette, `from` le rectangle du clone à l'écran, `handoff` le clone lui-même ;
4. puis `await map.ready; map.flyTo(artistId, { duration: 1600 })` si la carte et `track.artist.id` existent ;
5. le noir s'efface. **Si la carte n'a pas posé `handoff.dataset.taken = '1'` dans les 300 ms qui suivent l'événement, le clone s'efface tout seul.** Une carte qui le prend en a la charge (le déplacer, le retirer).

Tant qu'aucun lot n'écoute `open`, l'appui joue une démo figée (phrase, fredonnement, recherche, trois titres du chart).

## Sur téléphone (moins de 760 px de large)

Secours de la démo : la réplique s'ouvre dans le navigateur d'un téléphone. Tout est dans `mobile.css`, sous
`@media (max-width: 760px)` ; l'affichage ordinateur n'en lit rien.

- La barre latérale devient une barre d'onglets en bas (Accueil, Explorer, Ma galaxie, Favoris, Playlists), le lecteur
  un mini-lecteur de 56 px posé dessus (toucher le titre ouvre le lecteur en grand), les pages passent en une colonne.
- Variables : `--sidebar-w: 0px`, `--topbar-h: 60px`, `--page-x: 16px`, et `--player-h` vaut « mini-lecteur + onglets »
  (112 px + zone sûre iOS). Un lot qui se cale sur `var(--player-h)` reste juste ; un `81px` écrit en dur est faux.
- `.view` : marges `0 16px 96px`. `#/galaxie` garde les marges ordinateur (la carte les annule elle-même), `#/voyage`
  a `0 8px`.
- Le menu « … » et « Créer une playlist » s'ouvrent en feuille basse, la fiche du son trouvé en feuille pleine largeur.
- **Sans micro** (`http://<machine>:3200` n'est pas un contexte sécurisé, `navigator.mediaDevices` n'existe pas) : le
  bouton de l'agent ouvre la carte en mode saisie. La phrase écrite part au voyage (`window.agentVoyage.send`, ou
  `#/voyage?q=` depuis une autre page), « Fredonner un air (démo) » ouvre `#/lot/hum?demo`. Les lots ne reçoivent pas
  `open`. Ce mode n'existe que sous 760 px.
- Un lot règle sa propre page dans ses fichiers, sous le même `@media (max-width: 760px)`.

## `window.dz` : l'API de l'appli

```js
dz.play(track, list?, index?, { startMs }?)   // joue un titre ; `list` devient la file d'attente ; startMs : départ à cette position
dz.seek(ms)                     // va à `ms` millisecondes dans le titre en cours
dz.position()                   // position du titre en cours, en ms (SDK ou extrait)
dz.duck(on, level = 0.25, who = 'socle')  // baisse (true) ou remet (false) la musique pendant une voix, SDK ou extrait ; chaque `who` tient sa demande, le volume ne remonte que quand plus personne ne tient
dz.source()                     // { full, connected, canLogin, reason } : morceau complet ou extrait (événement « source »)
dz.queue(tracks, {play, startIndex}?)  // remplace la file ; sans argument, la renvoie
dz.addToQueue(tracks) · dz.playNext(tracks)
dz.pause() · dz.resume() · dz.toggle() · dz.next() · dz.prev()
dz.current() · dz.isPlaying() · dz.like(track, value?) · dz.isLiked(track)
dz.openQueue() · dz.closeQueue()   // le lecteur en grand, pochette à gauche, file à droite
dz.navigate('#/galaxie')
dz.on(event, fn)   // track, play, pause, time, ended, queue, like, mode, error, source ; renvoie le désabonnement
dz.menu.add({ id, label, icon, onClick(track) })   // entrée en tête du menu « … » de chaque titre
dz.data   // getHome(), getPlaylist(id), getArtist(id), search(q), api(chemin), img(url)
dz.audio  // l'élément <audio> des extraits de 30 s ; son volume, sa coupure et `loop` valent aussi pour le SDK
dz.agent  // le bouton agent (ci-dessus)
dz.fx     // les petites animations (ci-dessous)
dz.playlists  // les playlists créées dans la réplique (ci-dessous)
```

`dz.queue`, `dz.addToQueue` et `dz.playNext` acceptent en plus `{ fx: element | true }` : les pochettes volent vers l'icône de la file (`dz.fx.queued`). Sans cette option, rien ne change pour les lots existants. Les entrées « Écouter juste après » et « Ajouter à la file d'attente » du menu « … » le font déjà.

Un titre a la forme `{ id, title, artist: { id, name }, preview, album: { id, title, md5 }, duration }`. `dz.data.getArtist(id)` ou `dz.data.api('track/<id>')` le fabriquent depuis un identifiant Deezer.

### Morceaux complets (SDK Deezer) ou extraits

**Par défaut, la réplique joue les extraits de 30 s, même connecté** (décision du 29 nov. : la lecture complète n'est pas fiable pour la démo). Ouvrir une fois `…/socle/?complet=1` active les morceaux complets pour ce navigateur, `?complet=0` les retire. Ce qui suit vaut quand l'option est active.

Quand l'utilisateur est connecté à Deezer (OAuth du kit, compte Premium) et que le SDK est installé (`npm run sdk:install`), **tout titre lancé** par `dz.play`, `dz.queue({ play: true })`, la file, suivant/précédent, pause/reprise et la barre de progression est joué **en entier** par le lecteur du SDK (`js/sdk.js`, même branchement que `public/app.js`). Sinon, ou si le SDK refuse un titre, c'est l'extrait de 30 s dans `dz.audio`, comme avant. Les signatures et les événements ne changent pas : `time` donne la position et la durée du morceau complet.

- Le lecteur du bas affiche « Morceau complet » ou « Extrait » (survol : la raison), et « Se connecter à Deezer » quand on n'est pas connecté. Après la connexion, le kit revient sur `http://localhost:3000/` : rouvrir `/socle/`.
- `startMs` et `dz.seek(ms)` servent au morceau complet (par exemple démarrer au passage fredonné). Un extrait part du début.
- Baisser la musique : `dz.duck(true)` puis `dz.duck(false)`. Changer `dz.audio.volume` marche encore : le volume est recopié sur le SDK. En revanche `dz.audio.paused` reste vrai quand le SDK joue : tester `dz.isPlaying()`.
- Le beat de `dz.fx` est simulé pendant un morceau complet (l'analyseur n'entend que l'`<audio>` des extraits).
- Le SDK se prépare au premier clic sur la page ; un titre sans identifiant Deezer numérique joue en extrait.

Événements de fenêtre : `dz:ready` (appli démarrée), `dz:route` (`detail.route`, `detail.path`).

Version de démo du pitch, **par adresse** : lancer le serveur avec `DEMO_PITCH=1`, puis ouvrir `/socIe/` (un i majuscule à la place du l). `/socle/` reste la vraie appli, toujours. C'est la même page : `app.ts` sert `/socIe/` depuis `public/socle/`, charge ses fichiers depuis `/socle/` et marque ses requêtes `x-pitch: 1`. L'adresse dit le mode, rien n'est gardé dans l'onglet ; les raccourcis `/socle/?pitch` et `/socIe/?pitch=0` mènent de l'une à l'autre. `dz.demo` vaut `true` seulement à `/socIe/` et si le serveur a la variable. Il est connu avant le montage des pages de lots et des `setup(dz)` ; un module qui démarre plus tôt attend `await dz.demoReady` (résolue avec le booléen final, `false` en cas d'échec). Rien ne s'affiche : c'est à chaque lot de figer ses étapes. En démo, les `fetch` de l'onglet vers le serveur portent l'en-tête `X-Pitch: 1` ; une requête hors `fetch` (audio, `EventSource`, WebSocket) ajoute `pitch=1` à son adresse si `dz.demo` est vrai. Côté serveur : `isDemoRequest(process.env, req)` de `track1/src/socle/demo.ts` (variable ET en-tête ou paramètre ; marche avec l'`IncomingMessage` de Node comme avec une `Request`).

Exemples :

```js
// trajet : la playlist du voyage remplit la vraie file d'attente, et le lecteur en grand s'ouvre
dz.queue(voyage.tracks, { play: true }); dz.openQueue();

// voix : « c'est qui ? » depuis le menu de n'importe quel titre
dz.menu.add({ id: 'cest-qui', label: "C'est qui ?", icon: 'mix', onClick: (t) => openFiche(t.artist.id) });

// baisser la musique pendant que la voix parle
dz.duck(true); /* … */ dz.duck(false);

// fredonnement : le morceau trouvé démarre au passage fredonné
dz.play(track, null, null, { startMs: 61500 });
```

## Les playlists créées : `dz.playlists`

Le voyage (trajet) et la soirée (collectif) rendent une **vraie page playlist** de la réplique, rangée dans la barre latérale et dans Bibliothèque > Playlists (en tête de la grille). Module `js/playlists.js`, logique pure dans `js/playlist-store.js` (testée dans `tests/socle.test.ts`).

```js
const { id } = dz.playlists.create({
  title: 'Paris → Rio',            // obligatoire en pratique (sinon « Nouvelle playlist »)
  tracks: voyage.tracks,           // titres de la forme habituelle ; omis lors d'une mise à jour, les anciens restent
  sub: 'De la Seine à Copacabana', // facultatif : ligne sous le titre de la page
  cover: url,                      // facultatif : pochette imposée (sinon mosaïque des 4 premières pochettes)
  kind: 'voyage',                  // 'voyage' | 'soiree' | autre chaîne ; défaut 'playlist'
  collaborative: true,             // facultatif : pastille « Collaborative » et « avec Thiago, Inès et Sam »
  members: ['Thiago', 'Inès', 'Sam'], // facultatif (ce trio par défaut si collaborative)
});                                // → { id: 'local-1' }
dz.playlists.open(id);             // va sur #/playlist/local-1
dz.playlists.list();               // [{ id, title, sub, cover, kind, collaborative, members, tracks, created, updated }], la plus récente d'abord
dz.playlists.get(id);              // une playlist ou null
dz.playlists.remove(id);           // true si elle existait
dz.playlists.on('create', (p) => {});   // aussi 'update' et 'remove' ; renvoie le désabonnement
```

- **Pas de doublon** : un `create` avec le même `kind` et le même titre (casse et espaces ignorés) met la playlist à jour, garde son id et émet `update`. Sans `kind`, la playlist rejoint celle du même titre, quel que soit son kind.
- La playlist est gardée en mémoire et dans `localStorage` (clé `dz.playlists.v1`) : elle survit au rechargement. Si le stockage est interdit, elle vit jusqu'au rechargement.
- La page `#/playlist/local-<n>` a le gabarit des playlists Deezer de la réplique : mosaïque, titre, « par toi » (ou les membres), nombre de titres et durée, Écouter, liste des titres avec le menu « … ». En plus, un lien « ‹ Playlists » vers `#/bibliotheque/playlists` et un bouton « Voir sur la galaxie ».
- Les pages qui affichent une playlist locale (la page elle-même, Bibliothèque > Playlists) se redessinent à chaque `create`, `update` ou `remove`.

### Enrichir une playlist à plusieurs : « Inviter des amis »

La page de toute playlist porte le bouton « Inviter des amis », juste avant la recherche, qui ouvre `#/soiree?playlist=<id>` : une playlist créée ici (`local-<n>`), une playlist Deezer ouverte depuis l'accueil, la barre latérale, la bibliothèque ou la recherche (id numérique : la soirée la charge par `dz.data.api('playlist/<id>')` et en fait une copie collaborative à l'enregistrement), et « Coups de cœur » (`favorites`). Pas les pages album ni artiste. Pour une playlist créée ici : Le lot collectif (#7) y part des titres de cette playlist (`dz.playlists.get(id)`), laisse chacun ajouter ses sons, puis enregistre dans la MÊME playlist :

```js
dz.playlists.update(id, { tracks, collaborative: true, members: ['Thiago', 'Inès', 'Sam'] }); // null si l'id est inconnu
```

La playlist garde son id, son titre et sa place ; elle gagne la pastille « Collaborative » et ses membres. `update` accepte aussi `title`, `sub` et `cover`.

### Couture avec le lot carte : `dz:playlist-on-map`

« Voir sur la galaxie » ouvre `#/galaxie`, attend que `mount()` de `/map/socle.js` soit résolu, puis envoie sur `window` :

```js
new CustomEvent('dz:playlist-on-map', { detail: { id, title, tracks } })
// id : 'local-<n>' ; tracks : les titres de la playlist ({ id, title, artist: { id, name }, album: { id, title, md5 }, duration, preview })
```

Si la galaxie est déjà ouverte, l'événement part tout de suite. Une carte qui s'abonne plus tard (données encore en chargement) relit le dernier envoi avec `dz.playlists.lastOnMap()` (le `detail`, ou `null`).

## Un aperçu de playlist prêt à poser : `dz.ui.playlistPreview` et `dz.ui.trackList`

Pour montrer des titres dans une colonne (aperçu d'une playlist, résultat d'un mélange), un lot ne dessine pas ses propres lignes : il pose celles du socle.

```js
const liste = dz.ui.trackList(tracks, { badge: (t, i) => (i === 0 ? 'Départ' : ''), numbered: true });
colonne.replaceChildren(liste);
```

`dz.ui.playlistPreview({ title, tracks, sub?, cover?, badge?, numbered? })` rend la même liste sous un petit en-tête de page playlist (mosaïque, titre, nombre de titres et durée, bouton de lecture) ; la liste y défile seule, il suffit que le conteneur du lot ait une hauteur.

Ce sont les lignes du tableau d'une playlist en version étroite : pochette, titre, artiste dessous, cœur et « … » au survol, durée. Un clic joue le titre et la liste devient la file ; le titre en cours est marqué. `badge` rend un texte court (une pastille après le titre). Le lot gère le défilement de sa colonne (`overflow-y: auto` et une hauteur bornée).

## Petites animations : `dz.fx`

Pour que chaque résultat se ressente. Module `js/fx.js`, styles `fx.css` (aucun style en ligne), Web Animations API, `prefers-reduced-motion` respecté (les vols deviennent des fondus courts). Toutes les fonctions renvoient une promesse résolue quand l'animation est finie. Les titres ont la forme habituelle (`{ id, title, artist, album: { md5 } | coverUrl }`).

```js
// Son trouvé : la fiche E décrite plus haut (même composant que dz.agent.found, sans le rideau).
// Renvoie une promesse résolue à la fermeture : 'close' | 'reject' | 'galaxy'.
await dz.fx.reveal([t1, t2, t3], {
  kicker: 'Trouvé en fredonnant',   // ligne d'en-tête
  play: true,                       // dz.play(t1) à l'apparition ; false si tu joues toi-même
  onChoose, onRefine, onReject, onClose,
});

// Playlist créée : les pochettes tombent en cascade et se rangent en mosaïque, le bandeau « Playlist créée » monte,
// puis la mosaïque rejoint son entrée dans la liste « Playlists » de la barre latérale. Cette entrée est celle de
// dz.playlists : la playlist `id`, sinon celle du même titre, sinon une nouvelle (créée comme par dz.playlists.create,
// mêmes options kind, collaborative, members). Un clic sur l'entrée ouvre la page playlist.
const { id } = dz.playlists.create({ title: 'Paris → Rio', tracks: voyage.tracks, kind: 'voyage' });
dz.fx.playlistCreated({ id, title: 'Paris → Rio', tracks: voyage.tracks });       // trajet, étape 2
dz.fx.playlistCreated({ title: 'Soirée creuset', tracks: commune, from: bouton, kind: 'soiree', collaborative: true }); // soirée, étape 4

// Titres dans la file : les pochettes volent vers l'icône file d'attente du lecteur, qui réagit avec un « +N ».
dz.fx.queued(tracks, carteOuLigne);    // ou dz.addToQueue(tracks, { fx: carteOuLigne })

// Un son trouvé ailleurs que par l'agent (jeu, carte) : une carte « Son trouvé » jaillit près de l'élément,
// puis rejoint la pochette du lecteur si ce son est celui qui joue.
dz.fx.found(track, etoileOuCarte);

// Briques : bandeau de confirmation façon deezer.com, gerbe d'ovales, secousse, vol d'un élément à un autre.
dz.fx.banner('Souvenir ajouté', { sub: 'Playlist de la soirée', cover: url, action: { label: 'Écouter', onClick } });
dz.fx.burst(element);                  // gerbe d'ovales de la marque (points gagnés au jeu, étape 5)
dz.fx.pulse(element);
dz.fx.fly(depart, arrivee, { src: urlPochette, size: 48 });

// Le niveau de la musique, pour faire danser un visuel de lot sur l'extrait (réel une fois l'analyse branchée).
dz.fx.level();      // 0 à 1
dz.fx.bands(16);    // 16 bandes, des graves aux aigus
```

Le beat suit vraiment l'extrait : au premier appui sur le bouton agent (ou au premier `reveal`), `dz.audio` passe par un `AnalyserNode` (Web Audio). Le volume de `dz.audio` continue de s'appliquer (baisse de la musique pendant la voix). Sans contexte audio autorisé par le navigateur, rien n'est branché et le beat est simulé.

Le visuel de « Son trouvé » vit en entier dans le bloc « Son trouvé » de `fx.css` (classes `.fx-reveal*`, variable `--cover` pour la taille, `--lvl` reçu par la pochette à chaque image) : on peut le refaire d'après une capture sans toucher au JS.

## Côté serveur (`track1/src/socle/routes.ts`)

- `GET /socle/api/<chemin>` : relais en lecture de l'API publique `https://api.deezer.com` (catalogue seulement : search, artist, album, track, playlist, chart, genre, radio). Par exemple `/socle/api/search?q=aya`.
- `GET /socle/img?u=<url>` : relais d'image du CDN Deezer, car la CSP du kit n'accepte que les images de localhost.
- `GET /socle/data/<nom>.json` : les données préparées, lues dans `data/socle/`.
- `GET /socle/preview/<id>.mp3` : l'extrait de 30 s gardé sur le disque dans `data/map/previews/` (le magasin du lot carte), téléchargé une fois s'il manque.

**Avant le pitch (quota de l'API partagé dans la salle)** : serveur lancé, `node track1/scripts/socle/chauffe.mjs` une fois, en ligne, avant d’entrer en salle.
Le relais garde alors sur le disque (`data/socle/cache/` et `data/map/previews/`, hors git) chaque réponse et chaque MP3 du fil (liste : `data/socle/fil-requetes.json`) ; il les ressert si l'API refuse, rend l'erreur de quota ou tarde plus de 1,5 s.
Un lien d'extrait expiré n'est jamais resservi : il est remplacé par le MP3 gardé, ou vidé ; « 0 en échec » à la fin de la commande, sinon la relancer.

## Limites connues

- Lecture complète seulement avec un compte Deezer connecté et le SDK installé ; sinon extraits de 30 s.
- Les pictos des humeurs de Flow et les visuels des tuiles sont redessinés, pas copiés.
- `http://localhost:3000/` reste la page du kit ; la démo s'ouvre sur `/socle/`.
