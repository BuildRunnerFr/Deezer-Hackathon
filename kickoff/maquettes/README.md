# Maquettes vidéo : mode d'emploi pour les agents

Ce dossier rassemble huit maquettes vidéo des idées du track 1, et le projet Remotion qui les a rendues. Remotion fabrique des vidéos à partir de composants React. Ce dossier sert de référence : l'application se construit dans `track1/`, pas ici.

## Où trouver quoi

| Je cherche | Où |
|---|---|
| Ce que montre chaque vidéo, et la technique derrière | [`../maquettes.md`](../maquettes.md), à lire en premier |
| Les vidéos et leur image clé | La release [`maquettes-video`](https://github.com/BuildRunnerFr/Deezer-Hackathon/releases/tag/maquettes-video) : `gh release download maquettes-video -D maquettes-video` |
| Le code | [`remotion/`](remotion/) |
| Les couleurs, polices et composants à utiliser dans l'application | [`brand/kit/`](../../brand/kit/) |

Les vidéos contiennent des extraits et des pochettes Deezer. Elles ne sortent pas du dépôt.

## Le code, dossier par dossier

```
remotion/
  scripts/            Préparation des données, en Node (et un script Python pour CLAP)
    dz.mjs              Client de l'API Deezer : 9 requêtes/s, relance sur quota, cache disque
    fetch-graph.mjs     Graines (radios de genre) puis artistes similaires (/related)
    layout.mjs          Genres par propagation, positions d3-force en deux temps
    fetch-tops.mjs      Titre phare et pochette de chaque artiste
    prepare-map.mjs     Écrit public/data/map.json, la carte compacte
    tracks.mjs          Détail d'un titre et téléchargement immédiat de l'extrait (URL valable 15 min)
    energy.mjs          Énergie d'un extrait mesurée par ffmpeg (sonie, brillance, plage dynamique)
    path.mjs            Plus court chemin (Dijkstra) avec pénalité par saut et artistes à éviter
    geo.mjs             Lissage des tracés, point dans un polygone, distance à une polyligne
    alchemy.mjs         Score de l'alchimie à partir des embeddings CLAP
    clap_embed.py       Embeddings CLAP des extraits et des mots (laion/clap-htsat-unfused)
    plan-demo3.mjs      Planificateur qui suit une courbe d'énergie
    plan-final.mjs      Trajet de la démo finale et recherche d'escales « plus de cuivres »
    prepare-demoN.mjs   Les données propres à chaque maquette
    brand-*.mjs         Le relevé du guide de marque sur deezerbrand.com (Playwright)
  src/
    map/                La carte : données, caméra, dessin Canvas 2D (draw.ts)
    ui/                 Composants : module titre, beat, barre de voix, playlist, curseur
    lib/                Couleurs, animation, audio, titres
    demos/              Une composition par vidéo : Demo1.tsx à Demo7.tsx, Final.tsx
    Root.tsx            La liste des compositions
```

## Ce qui se réutilise dans `track1/`

- `src/map/draw.ts` et `src/map/camera.ts` : le dessin de la carte ne garde aucun état et ne dépend que du Canvas. Il faut retirer les liens à Remotion (`staticFile`, `delayRender`, `interpolate`), suivre la taille de la fenêtre et plafonner les pochettes (189 ms par image à l'échelle d'un quartier, voir la fiche).
- `scripts/path.mjs`, `scripts/geo.mjs`, `scripts/energy.mjs` : du JavaScript pur, sans dépendance.
- La chaîne `fetch-graph` → `layout` → `fetch-tops` → `prepare-map` produit la carte. Il faut y ajouter les graines qui manquent au pitch (drill UK, samba, rap parisien).
- Les compositions de `src/demos/` sont écrites image par image : elles montrent le rendu voulu, pas l'interaction. Dans l'application, chaque geste est à coder.

## Relancer le projet

Il faut Node 22, ffmpeg, et pour CLAP un environnement Python avec `torch`, `transformers`, `librosa` et `soundfile`.

```sh
cd kickoff/maquettes/remotion
npm install
node scripts/fetch-graph.mjs && node scripts/layout.mjs && node scripts/fetch-tops.mjs && node scripts/prepare-map.mjs
node scripts/prepare-demo1.mjs           # puis les autres prepare-demoN selon la vidéo voulue
npx remotion studio src/index.ts          # aperçu dans le navigateur
npx remotion render src/index.ts Demo1 out/01-carte.mp4 --timeout=240000
```

Les scripts écrivent dans `public/` (carte, extraits, pochettes) et `cache/` (réponses de l'API). Ces dossiers ne sont jamais commités : ce sont des données Deezer, et le crochet de commit refuse un dossier `data/`.

Trois choses ne sont pas régénérées par les scripts :

- `public/fonts/` : copier les fichiers de `brand/polices/deezer/` et `brand/polices/NaNMetrifyANarrow-Med.ttf` listés dans `src/fonts.ts`.
- `public/brand/` : copier les `logo-*.png` de `brand/`.
- `public/voice/` et `public/sfx/` : les voix viennent de Piper, une synthèse vocale locale (voix `fr_FR-tom-medium` et `fr_FR-siwis-medium`), normalisées avec ffmpeg (`loudnorm=I=-16`). Les phrases sont écrites dans `Demo5.tsx`, `Demo7.tsx` et `Final.tsx`. `sfx/static.mp3` est un court bruit de fond.

Le premier lancement complet interroge l'API pendant une quinzaine de minutes (environ 6 000 requêtes à 9 par seconde), puis tout vient du cache.
