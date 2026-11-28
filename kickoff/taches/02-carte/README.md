# 02 · La carte musicale

**Rôle** : cœur · **Étapes** : 1, 2, 5 · **Qui** : Nicolas · **Ticket** : #6 · **Dossiers** : `track1/public/map/`, `track1/src/map/`, `track1/scripts/map/`, `track1/src/app.ts` · **Durée estimée** : 6 h

## Ce que ça fait marcher

Une carte où chaque artiste est un point, groupé par genre en continents. On glisse, on zoome, on survole un artiste pour entendre son titre phare, on clique pour le jouer. Quand un titre est trouvé (fredonnement) ou un trajet calculé, la caméra vole jusqu'à lui et le trajet se dessine.

## Coutures

- `map.flyTo(artistId)` : vol de caméra (dézoom, vol, zoom).
- `map.showRoute(artistIds, { ghost })` : dessine un trajet, l'ancien en pointillés.
- `map.setMine(artistIds)` : la constellation des artistes de l'utilisateur.
- L'événement `map:select` avec `{ artistId, trackId }`.
- `map.snapshot({ width, height })` → `ImageBitmap`, pour la tâche `story`.

## Ce que l'équipe a déjà

- Fiche : [`kickoff/maquettes.md`](../../maquettes.md), sections « Le graphe et la carte » et « Le dessin de la carte ». Vidéos 1, 2, 4 et 8 de la release `maquettes-video`.
- Code de référence dans `kickoff/maquettes/remotion/` :
  - `scripts/fetch-graph.mjs`, `layout.mjs`, `fetch-tops.mjs`, `prepare-map.mjs` : la chaîne qui produit la carte (3 902 artistes, 13 073 liens).
  - `src/map/draw.ts` : le dessin en Canvas 2D, sans état. `src/map/camera.ts` : caméra, vols de van Wijk, zoom sous le curseur.
  - `scripts/geo.mjs` : point dans un polygone (lasso), distance à une polyligne.
- Mesure : 189 ms par image à l'échelle d'un quartier (747 pochettes). Il faut plafonner les pochettes vers 150 et les préparer une fois, déjà arrondies et ombrées.
- À ajouter aux graines pour le pitch : drill UK (Central Cee, Skepta, Stormzy, Headie One, Digga D), samba (Seu Jorge, Zeca Pagodinho, Alcione, Jorge Ben Jor), rap parisien et pop française (Aya Nakamura, Stromae, Orelsan).
- La carte est une donnée Deezer : elle se génère dans `data/`, jamais dans git.

## Open source et documentation

- [d3-force](https://github.com/d3/d3-force) : la mise en page (déjà utilisée). [d3-quadtree](https://github.com/d3/d3-quadtree) : trouver le point sous la souris en temps constant. [d3-zoom](https://github.com/d3/d3-zoom) : glisser, molette et pincement, prêts à l'emploi.
- [graphology](https://github.com/graphology/graphology) : structure de graphe, avec ForceAtlas2 et la détection de communautés (Louvain) si on veut des continents calculés plutôt que tirés des radios.
- [sigma.js](https://github.com/jacomyal/sigma.js) : rendu WebGL de graphes au-dessus de graphology. Une option si le Canvas reste trop lent, au prix des pochettes et des halos à refaire.
- Les cartes de musique existantes (Every Noise at Once, Music-Map) sont analysées dans `reports/terrain-3-communautes.md`.

## Plan d'attaque

1. Régénérer la carte dans `data/` avec les nouvelles graines (environ 15 min d'API la première fois, puis cache).
2. Porter `draw.ts` et `camera.ts` sans Remotion, à la taille de la fenêtre, avec la densité de pixels.
3. Brancher d3-zoom et le survol par quadtree. Plafonner les pochettes.
4. Coutures `flyTo`, `showRoute`, `snapshot`. Son au survol par le lecteur commun.
