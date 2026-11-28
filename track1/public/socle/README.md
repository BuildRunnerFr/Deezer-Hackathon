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
| Galaxie | `#/galaxie` | tuile violette « Galaxie » d'Explorer | `/map/socle.js` | carte #6 |
| Voyage | `#/voyage` | (au choix du lot) | `/agent/socle.js` | trajet #11 |
| Soirée | `#/soiree` | (au choix du lot) | `/room/socle.js` | collectif #7 |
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

Une pastille violette avec le cœur du logo, dont les barres s'allument une à une (« lueur », aucune ne bouge). À l'appui, un rideau d'ellipses monte du bas et suit la voix. C'est l'entrée unique des tâches vocales : le fredonnement d'abord (étape 1), puis le voyage et « C'est qui ? ».

Icône de rechange, le **mémo vocal** (une onde d'ovales qui respire) : `http://localhost:3000/socle/?agent-icon=memo`, ou `dz.agent.icon('memo')`.

```js
dz.agent.on('open', () => { /* l'utilisateur a appuyé : écoute le micro */ });
dz.agent.state('parle', 'Deezer, c’est quoi cette musique déjà ?');   // ecoute, parle, fredonne, cherche, candidats, trouve
dz.agent.level(0.6);                 // niveau du micro à chaque image (sinon l'onde est simulée)
dz.agent.found([t1, t2, t3]);        // trois candidats ; un clic ou dz.agent.choose(1) choisit
dz.agent.found(track);               // révélation directe
dz.agent.on('choose', (track) => {}); dz.agent.close();
```

Le rideau a une hauteur fixe : d'un état à l'autre, seuls la vague et la phrase bougent. La phrase entre par le bas avec une légère déformation (motion de la marque) ; si elle prolonge la précédente (transcription mot à mot), seuls les mots ajoutés entrent. `cherche` a sa propre animation (une bande claire balaie la vague, la lueur du cœur de l'en-tête accélère). En mode `candidats`, la vague devient le « beat » (un ovale par colonne, comme un égaliseur).

Quand un titre est choisi : les deux autres cartes s'effacent, l'élue grandit, sa pochette vole au centre de l'écran et devient la révélation « Ah oui, c'est ce son ! » (le composant `dz.fx.reveal`, ci-dessous) pendant que le titre joue. Le rideau descend sous le voile. Puis la pochette rétrécit, s'arrondit et se pose au centre de `#/galaxie`, où elle devient une étoile qui brille. Juste avant ce vol, le socle envoie `dz:agent-found` (`detail.track`) sur `window` et ouvre `#/galaxie` ; à l'atterrissage, il appelle `map.flyTo(artistId)` (réessayé 6 s, rien ne casse si `window.map` manque) : au lot carte de faire naître son étoile au même endroit. Un titre sans `artist.id` se pose sur la pochette du lecteur.

Tant qu'aucun lot n'écoute `open`, l'appui joue une démo figée (phrase, fredonnement, recherche, trois titres du chart).

## `window.dz` : l'API de l'appli

```js
dz.play(track, list?, index?, { startMs }?)   // joue un titre ; `list` devient la file d'attente ; startMs : départ à cette position
dz.seek(ms)                     // va à `ms` millisecondes dans le titre en cours
dz.duck(on, level = 0.25)       // baisse (true) ou remet (false) la musique pendant une voix, SDK ou extrait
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
```

`dz.queue`, `dz.addToQueue` et `dz.playNext` acceptent en plus `{ fx: element | true }` : les pochettes volent vers l'icône de la file (`dz.fx.queued`). Sans cette option, rien ne change pour les lots existants. Les entrées « Écouter juste après » et « Ajouter à la file d'attente » du menu « … » le font déjà.

Un titre a la forme `{ id, title, artist: { id, name }, preview, album: { id, title, md5 }, duration }`. `dz.data.getArtist(id)` ou `dz.data.api('track/<id>')` le fabriquent depuis un identifiant Deezer.

### Morceaux complets (SDK Deezer) ou extraits

Quand l'utilisateur est connecté à Deezer (OAuth du kit, compte Premium) et que le SDK est installé (`npm run sdk:install`), **tout titre lancé** par `dz.play`, `dz.queue({ play: true })`, la file, suivant/précédent, pause/reprise et la barre de progression est joué **en entier** par le lecteur du SDK (`js/sdk.js`, même branchement que `public/app.js`). Sinon, ou si le SDK refuse un titre, c'est l'extrait de 30 s dans `dz.audio`, comme avant. Les signatures et les événements ne changent pas : `time` donne la position et la durée du morceau complet.

- Le lecteur du bas affiche « Morceau complet » ou « Extrait » (survol : la raison), et « Se connecter à Deezer » quand on n'est pas connecté. Après la connexion, le kit revient sur `http://localhost:3000/` : rouvrir `/socle/`.
- `startMs` et `dz.seek(ms)` servent au morceau complet (par exemple démarrer au passage fredonné). Un extrait part du début.
- Baisser la musique : `dz.duck(true)` puis `dz.duck(false)`. Changer `dz.audio.volume` marche encore : le volume est recopié sur le SDK. En revanche `dz.audio.paused` reste vrai quand le SDK joue : tester `dz.isPlaying()`.
- Le beat de `dz.fx` est simulé pendant un morceau complet (l'analyseur n'entend que l'`<audio>` des extraits).
- Le SDK se prépare au premier clic sur la page ; un titre sans identifiant Deezer numérique joue en extrait.

Événements de fenêtre : `dz:ready` (appli démarrée), `dz:route` (`detail.route`, `detail.path`).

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

## Petites animations : `dz.fx`

Pour que chaque résultat se ressente. Module `js/fx.js`, styles `fx.css` (aucun style en ligne), Web Animations API, `prefers-reduced-motion` respecté (les vols deviennent des fondus courts). Toutes les fonctions renvoient une promesse résolue quand l'animation est finie. Les titres ont la forme habituelle (`{ id, title, artist, album: { md5 } | coverUrl }`).

```js
// Son trouvé : pochette au centre de l'écran, titre, artiste, « En lecture » et le beat qui suit l'extrait.
// C'est le moment de l'étape 1, utilisé par l'agent. Un clic ou Échap l'abrège.
await dz.fx.reveal(track, {
  from: imgElement,          // facultatif : la pochette part de là (une carte candidate), sinon elle éclot au centre
  phrase: 'Ah oui, c’est ce son !',
  play: true,                // dz.play(track) ; false si tu joues toi-même
  hold: 3200,                // ms à l'écran
  land: 'player',            // 'player' (pochette du lecteur), 'star' (étoile au centre de #lot-root), un élément, ou false
  beforeLand: async () => {} // juste avant le vol : naviguer, prévenir un lot
});

// Playlist créée : les pochettes tombent en cascade et se rangent en mosaïque, le bandeau « Playlist créée » monte,
// puis la mosaïque rejoint la liste « Playlists » de la barre latérale (nouvelle entrée ; un clic la joue).
dz.fx.playlistCreated({ title: 'Paris → Rio', tracks: voyage.tracks });            // trajet, étape 2
dz.fx.playlistCreated({ title: 'Soirée creuset', tracks: commune, from: bouton });  // soirée, étape 4 ; cover: url facultatif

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

## Limites connues

- Lecture complète seulement avec un compte Deezer connecté et le SDK installé ; sinon extraits de 30 s.
- Les pictos des humeurs de Flow et les visuels des tuiles sont redessinés, pas copiés.
- `http://localhost:3000/` reste la page du kit ; la démo s'ouvre sur `/socle/`.
