# 07 · La story Instagram

**Rôle** : cœur · **Étape** : 5 · **Dossier de code** : `track1/public/story/` · **Durée estimée** : 3 h

## Ce que ça fait marcher

Un bouton « Partager en story » fabrique une image 1080 × 1920 : la carte perso, le trajet ou le mix, le titre en grand, le beat et le logo Deezer. Sur téléphone, le partage natif l'envoie à Instagram.

## Coutures

- `renderStory({ route, title, subtitle })` → `Blob` PNG, dessiné dans un Canvas.
- Elle consomme `map.snapshot()` (tâche `carte`).

## Ce que l'équipe a déjà

- `brand/kit/tokens.js` : `story` (1080 × 1920, 250 px réservés en haut, 340 px en bas), couleurs, polices, `fontsReady()` à attendre avant de dessiner du texte.
- `brand/kit/beat.js` : `drawBeat()` pour le Canvas, `beatSvg()` pour un séparateur.
- La maquette de story est dans `brand/kit/index.html` (section « Story Instagram »).
- Règle de marque : sur une carte ou une photo, le logo blanc, jamais le cœur coloré.

## Open source et documentation

- [Web Share API](https://developer.mozilla.org/docs/Web/API/Web_Share_API) et le guide [partager des fichiers](https://web.dev/patterns/files/share-files) : `navigator.canShare({ files })` puis `navigator.share({ files })`, déclenché par un clic, en HTTPS. Si l'API manque, télécharger l'image.
- Le passage direct au compositeur de stories n'est pas garanti depuis le web : à tester sur un iPhone et un Android avant de le promettre sur scène.
- [html-to-image](https://github.com/bubkoo/html-to-image) si l'on préfère composer la story en HTML avec le kit puis la convertir en image.

## Plan d'attaque

1. `renderStory()` avec un trajet figé, vérifié en image.
2. Bouton de partage, repli en téléchargement.
3. Test réel sur deux téléphones.
