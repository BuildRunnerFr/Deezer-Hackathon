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

Quand un titre est choisi : sa pochette apparaît en grand au centre (« Ah oui, c'est ce son ! »), il joue, puis la pochette rétrécit et part vers la galaxie (`#/galaxie`). Le socle envoie `dz:agent-found` (`detail.track`) sur `window` et appelle `map.flyTo(artistId)` : au lot carte de faire naître l'étoile.

Tant qu'aucun lot n'écoute `open`, l'appui joue une démo figée (phrase, fredonnement, recherche, trois titres du chart).

## `window.dz` : l'API de l'appli

```js
dz.play(track, list?, index?)   // joue un titre ; `list` devient la file d'attente
dz.queue(tracks, {play, startIndex}?)  // remplace la file ; sans argument, la renvoie
dz.addToQueue(tracks) · dz.playNext(tracks)
dz.pause() · dz.resume() · dz.toggle() · dz.next() · dz.prev()
dz.current() · dz.isPlaying() · dz.like(track, value?) · dz.isLiked(track)
dz.openQueue() · dz.closeQueue()   // le lecteur en grand, pochette à gauche, file à droite
dz.navigate('#/galaxie')
dz.on(event, fn)   // track, play, pause, time, ended, queue, like, mode, error ; renvoie le désabonnement
dz.menu.add({ id, label, icon, onClick(track) })   // entrée en tête du menu « … » de chaque titre
dz.data   // getHome(), getPlaylist(id), getArtist(id), search(q), api(chemin), img(url)
dz.audio  // l'élément <audio> (extraits de 30 s)
dz.agent  // le bouton agent (ci-dessus)
```

Un titre a la forme `{ id, title, artist: { id, name }, preview, album: { id, title, md5 }, duration }`. `dz.data.getArtist(id)` ou `dz.data.api('track/<id>')` le fabriquent depuis un identifiant Deezer.

Événements de fenêtre : `dz:ready` (appli démarrée), `dz:route` (`detail.route`, `detail.path`).

Exemples :

```js
// trajet : la playlist du voyage remplit la vraie file d'attente, et le lecteur en grand s'ouvre
dz.queue(voyage.tracks, { play: true }); dz.openQueue();

// voix : « c'est qui ? » depuis le menu de n'importe quel titre
dz.menu.add({ id: 'cest-qui', label: "C'est qui ?", icon: 'mix', onClick: (t) => openFiche(t.artist.id) });

// baisser la musique pendant que la voix parle
dz.audio.volume = 0.25; /* … */ dz.audio.volume = 1;
```

## Côté serveur (`track1/src/socle/routes.ts`)

- `GET /socle/api/<chemin>` : relais en lecture de l'API publique `https://api.deezer.com` (catalogue seulement : search, artist, album, track, playlist, chart, genre, radio). Par exemple `/socle/api/search?q=aya`.
- `GET /socle/img?u=<url>` : relais d'image du CDN Deezer, car la CSP du kit n'accepte que les images de localhost.
- `GET /socle/data/<nom>.json` : les données préparées, lues dans `data/socle/`.

## Limites connues

- Lecture : extraits de 30 s (`dz.audio`). Le lecteur complet du SDK Deezer, avec le compte Premium, n'est pas encore branché sur `dz.play`.
- Les pictos des humeurs de Flow et les visuels des tuiles sont redessinés, pas copiés.
- `http://localhost:3000/` reste la page du kit ; la démo s'ouvre sur `/socle/`.
