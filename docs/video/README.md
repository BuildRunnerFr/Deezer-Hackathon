# La vidéo de présentation

- `parle-a-deezer.mp4` : la vidéo, 32 secondes, 1280 × 720, sans son.
- La vidéo affichée en haut de la page d'accueil du dépôt est la version 1080p, déposée dans l'éditeur de GitHub (adresse `github.com/user-attachments/…` du `README.md`).
- `../images/video-affiche.jpg` : une image tirée de la vidéo (composition `Affiche` du montage).
- `src/` : le montage, écrit avec [Remotion](https://www.remotion.dev) (une vidéo décrite en React).
- `public/cap/` : des captures réelles de l'appli. `public/fonts/` : Space Grotesk et Poppins, licence OFL.

Les scènes « Le son naît sur la galaxie » et « Demander un voyage » rejouent de vraies images de l'appli, filmées une à une par un navigateur automatique pendant que l'appli tournait. Ces images (300 Mo) ne sont pas dans git : elles vont dans `public/seq/naissance/` et `public/seq/voyage/`, numérotées `0000.jpg`, `0001.jpg`…, à 60 images par seconde. La fiche du son trouvé de la scène « Fredonner un air » est dessinée pour la vidéo.

## Refaire le rendu

```sh
cd docs/video
npm install
npm run rendu        # écrit out/parle-a-deezer-1080.mp4
npm run studio       # pour modifier le montage en le voyant
```

La version de ce dossier est une réduction en 720p de ce rendu, pour rester sous les 2 Mo acceptés par le dépôt.
