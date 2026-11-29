# 01 · Socle : la coque de l'application

**Rôle** : socle, à faire en premier · **Étapes** : 1 à 6 · **Dossier de code** : `track1/public/`, `track1/src/app.ts` · **Durée estimée** : 2 h

## Ce que ça fait marcher

L'application ouvre sur un écran unique aux couleurs de Deezer : la carte en plein écran, un panneau de playlist sur le côté, la barre de voix en bas, et un lecteur commun que toutes les autres tâches appellent. Le beat bouge dès qu'un son joue.

## Coutures (interfaces avec les autres tâches)

- `player.play(trackId)`, `player.pause()`, `player.duck(on)` (baisser la musique pendant qu'on parle).
- L'événement `track:change` avec `{ id, title, artist, cover }`.
- Trois zones dans la page : `#map`, `#playlist`, `#voice`.

## Ce que l'équipe a déjà

- [`brand/kit/`](../../../brand/kit/) : `deezer.css` (jetons et composants `dz-`), `beat.js` (beat animé), `tokens.js` (valeurs pour le Canvas). Page de référence : `brand/kit/index.html`.
- `track1/` : connexion Deezer (OAuth), recherche, lecteur du SDK, relais GraphQL. Le serveur ne sert que les fichiers listés dans `src/app.ts` : il faut y ajouter `/brand/` (kit, polices, logos).
- Les composants des maquettes (`kickoff/maquettes/remotion/src/ui/`) : module titre, playlist, barre de voix, réponse de l'appli. Le kit en reprend le rendu en CSS.

## Open source et documentation

- Le SDK Deezer ne donne pas accès aux échantillons audio : le beat tourne sur `levelsFake()` pendant sa lecture (voir `brand/kit/README.md`).
- [MDN, Web Audio API](https://developer.mozilla.org/docs/Web/API/Web_Audio_API) : pour le ducking des extraits et des voix.

## Plan d'attaque

1. Faire servir `brand/` par le serveur de `track1/`.
2. Poser la mise en page avec les classes `dz-` et charger `deezer.css`.
3. Envelopper le lecteur du SDK dans un petit module `player` avec les coutures ci-dessus.
4. Vérifier la page à 1440 px (écran projeté) et à 390 px (téléphone, pour la tâche `collectif`).
