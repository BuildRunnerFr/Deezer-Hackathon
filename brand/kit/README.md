# Kit Deezer de l'équipe

Ce kit sert à ce que chaque étape de la démo ait la même tête, quel que soit le coéquipier (ou l'agent) qui la construit. Il traduit `brand/RESUME.md` (le guide relevé sur deezerbrand.com) en fichiers prêts à charger. Il n'a aucune dépendance et aucune étape de build.

Pour voir le kit, lancer depuis la racine du dépôt :

```sh
npx http-server -p 8080 .
```

puis ouvrir `http://localhost:8080/brand/kit/`. Les polices ne se chargent pas en ouvrant le fichier directement (`file://`).

## Les fichiers

| Fichier | Rôle |
|---|---|
| `deezer.css` | Le point d'entrée. Il importe les trois suivants. |
| `fonts.css` | Les `@font-face` de Deezer Condensed, Deezer Normal, Deezer Narrow et NaN Metrify, servies depuis `brand/polices/`. |
| `tokens.css` | Les variables CSS (préfixe `--dz-`) : couleurs, polices, tailles, rayons, espacements, durées. |
| `components.css` | Les classes (préfixe `dz-`) : titres, boutons, puces, carte, pochette, module titre, ligne de playlist, beat, barre de voix, réponse de l'appli, transcription, entrées animées. |
| `tokens.js` | Les mêmes valeurs en JavaScript, pour le Canvas (carte, image de story), plus le format story et `fontsReady()`. |
| `beat.js` | Le beat animé : `mountBeat`, des niveaux réels (`levelsFromMedia`, `levelsFromStream` pour le micro) ou simulés (`levelsFake`), `drawBeat` pour le Canvas, `beatSvg` pour un séparateur. |
| `index.html` | La page de référence : chaque composant en situation. |

## Brancher le kit dans `track1/`

Le serveur de `track1/` ne sert que les fichiers listés dans `src/app.ts`. Le lot qui pose l'interface doit lui faire servir `brand/kit/`, `brand/polices/` et les logos de `brand/` (par exemple sous `/brand/`). Ensuite :

```html
<link rel="stylesheet" href="/brand/kit/deezer.css">
<body class="dz-app">
  <div class="dz-module">
    <button class="dz-play" aria-label="Lecture">…</button>
    <img class="dz-cover" src="…" alt="">
    <div class="dz-module__text"><span class="dz-module__title">Titre</span><span class="dz-module__artist">Artiste</span></div>
  </div>
</body>
<script type="module">
  import { mountBeat, levelsFake } from '/brand/kit/beat.js';
  mountBeat(document.querySelector('.dz-play'), { bars: 4 }).follow(levelsFake());
</script>
```

Le lecteur du SDK Deezer ne donne pas accès à ses échantillons audio. Pendant sa lecture, le beat tourne donc sur `levelsFake()`. Pour une voix Gradium ou le micro, les niveaux sont réels.

## Les règles

### Couleurs
- Le violet `#A238FF`, le noir et le blanc font l'essentiel de l'écran.
- L'orange `#FF673D`, le turquoise `#96F9F3` et l'acide `#FCFF60` relèvent un détail. Ensemble, ils ne dépassent jamais 30 % de la surface.
- Aucune couleur hors des jetons. Un violet « à peu près » se voit tout de suite à côté du logo.

### Typographie
- Titres : Deezer Condensed 800 (`.dz-hero`, `.dz-h1`, `.dz-h2`).
- Interface et texte courant : Deezer Normal 500, et 700 pour ce qui doit ressortir.
- Légendes, durées, petits boutons : NaN Metrify (`.dz-caption`, `.dz-eyebrow`).

### Logo
- Fichiers prêts dans `brand/` : `logo-coeur-violet.png`, `logo-horizontal-violet-blanc.png` (fond sombre), et leurs versions blanches et noires.
- Sur une photo, une carte ou une couleur secondaire, prendre le logo blanc ou noir, jamais le cœur coloré.
- Le cœur ne se redessine pas et ne se déforme pas.

### Formes
- Le beat, des ovales verticaux de hauteurs différentes, est le motif de la marque. Il bouge avec la musique.
- Les pochettes sont des carrés aux coins légèrement courbés (`.dz-cover`).
- Les modules qui jouent sont des capsules noires avec un bouton lecture violet rond (`.dz-module`).

### Mouvement
- Le texte entre vite et se pose avec une légère déformation (`.dz-enter-up`, `.dz-enter-down`).
- Un texte centré n'entre que par le haut ou par le bas.
- `prefers-reduced-motion` coupe les animations, c'est déjà dans `components.css`.

### Ton
Le guide demande un ton audacieux, frais et un peu décalé. En pratique : une idée par phrase, la voix active, des phrases courtes surtout à l'écran, et le mot juste plutôt que le premier venu.

### Les pièges du pitch
- **Trop de visuel** : une seule chose à regarder par écran. Le jury doit comprendre en 4 minutes.
- **Oublier l'instant musique** : un son joue à chaque étape, et le beat le montre.
- **Le partage** : tout écran qui se partage tient en story 1080 × 1920. Rien d'important dans les 250 px du haut ni dans les 340 px du bas (`story` dans `tokens.js`).
- **Le kit de marque** : ce dossier.
