# Ce que Refero a sur Deezer

Relevé le 28/11/2026 sans compte Refero (navigateur non connecté), en lecture seule. Les captures sont dans `brand/refero/captures/` (exclues de git par `.git/info/exclude`).

## En bref

- **Refero ne montre presque rien de l'application Deezer.** Il n'y a **aucune fiche Deezer dans « iOS apps »** : la recherche ne propose qu'une recherche sémantique, qui renvoie d'autres applis (YouTube Music, Airbuds…) où Deezer apparaît dans une liste de services. Pas d'Android sur Refero.
- **« Web apps » a une fiche Deezer, mais c'est le site vitrine deezer.com** (pages d'offres, promo, fonctionnalités), pas le lecteur web. Six écrans sont visibles sans compte ; le reste (y compris les « Flows ») demande une connexion. Source : https://refero.design/search?site_id[id][]=853
- **Le lien « Deezer design system » du coéquipier est celui-ci : https://styles.refero.design/style/502af24a-b765-44b2-828f-dd610f27a125** (« Festival poster meets dark arena »). C'est un DESIGN.md **généré automatiquement par Refero à partir du site deezer.com** (la page l'indique : mesures normalisées, rôles interprétés, exemples HTML reconstitués). **Ce n'est pas le design system interne de Deezer, et il ne décrit pas l'appli mobile.**

Conséquence : pour coller au vrai produit, Refero ne sert qu'en complément de `brand/RESUME.md` (deezerbrand.com). Les seules images de l'appli réelle sont des maquettes de téléphone, petites, intégrées aux pages marketing (voir plus bas).

## 1. Couleurs (styles.refero.design, mesurées sur deezer.com)

| Nom Refero | Hex | Rôle selon Refero |
|---|---|---|
| Signal Violet | `#A238FF` | Seule couleur vive : boutons pleins, badges en pilule, logo, bannière |
| Lilac Wash | `#D09AFF` | Teinte douce : fond de la bannière promo, surfaces de mise en avant |
| Paper White | `#FDFCFE` | Fond clair du haut de page, cartes posées sur les sections sombres |
| Pure Black | `#000000` | Titres sur fond clair, icônes |
| Carbon Black | `#0F0D13` | Fond des sections sombres, barre de navigation |
| Ink Black | `#191922` | Texte des boutons clairs, texte discret sur carte |
| Graphite | `#555257` | Texte secondaire, bordures 1 px sur fond sombre |
| Steel Gray | `#6F6D71` | Sous-titres atténués |
| Fog Gray | `#A9A6AA` | Texte d'aide, chevrons |
| Pearl Gray | `#D1D1D7` | Filets et séparateurs sur fond clair |

- **Contradiction dans la page Refero** : la description dit que le violet sert aux boutons pleins, mais le tableau dit de ne pas en faire la couleur du bouton principal. Les captures du site montrent des boutons « Sign up / Try for free » **violets pleins** : on suit les captures.
- **États (survol, appui, désactivé, erreur, succès)** : rien chez Refero.
- **Mode sombre de l'appli** : rien de mesuré. Les maquettes de téléphone montrent des écrans noirs, d'autres blancs (« Home » en clair), et des écrans plein-couleur (violet, rouge-rose, bleu).
- Les captures montrent aussi des **cartes pastel** (lilas, turquoise, rose) pour « Identify songs », « Have fun with… », « Sing your heart… » (capture 06) : les secondaires de la marque y sont utilisés en aplats clairs.

## 2. Typographie, espacements, rayons

- **Titres** : police d'affichage condensée maison, appelée « Deezer Brand » par Refero, graisses 700 et 800, interlignage très serré (0,71 à 1,20), interlettrage légèrement positif (+0,10 px à 24 px, +0,48 px à 120 px). Tailles relevées : 24, 35, 46, 56, 120, 140 px. 800 pour les plus grands titres, 700 pour sous-titres et badges.
- **Texte et interface** : Refero indique **Inter** 400/500/600/700, en 12, 14, 16, 20 px. C'est probablement la police de repli détectée, pas la police de la marque : `brand/RESUME.md` et le kit utilisent Deezer Normal.
- **Échelle** (taille / interligne) : caption 12/18, body-sm 14/21, body 16/24, subheading 20/27, heading-sm 24/29, heading 35/32, heading-lg 56/67, display 120/108, display-xl 140/99.
- **Espacements** : 4, 7, 8, 9, 10, 14, 15, 16, 20, 24, 25, 28, 32, 56, 112, 140 px. Largeur max 1200 px, écart entre sections 96 px, marge interne des cartes 32 px, écart entre éléments 14 px.
- **Rayons** : cartes 8 px, boutons 12 px, badges 12 px, images 12 px (jetons CSS : 3, 8, 12 px).
- **Ombres** : aucune. Pas de dégradé dans les composants. La profondeur vient du contraste carte claire / fond sombre.

## 3. Composants vus

Sur le site (via le DESIGN.md Refero) :
- Bouton principal violet plein, texte clair 16 px graisse 500, rayon 12, marge 14 × 28 px. Bouton secondaire clair sur fond sombre (« Discover all our plans », « Explore our catalog »). Bouton contour 1 px graphite.
- Badge « PREMIUM » : pilule violette, titre condensé 700 en 18 px.
- Carte d'offre claire (rayon 8, marge 32, ~420 px de large) avec liste de coches violettes.
- Bannière promo lilas pleine largeur avec bouton noir en pilule (« Live the music with Deezer / Try for free »).
- Barre de navigation sombre collante, ~64 px, logo cœur + DEEZER, liens Plans / Features / Music, « Log in » contour, « Sign up » violet.
- Le **beat** en anneaux concentriques violets derrière le titre « Looking for a song? » (capture 06).
- Bas de page ondulé (vague violette) sur la page « Get 1 month of Premium free ».

Dans les maquettes d'appli (captures 02 et 03, page Features et page Flow de deezer.com) :
- **Lecteur plein écran** : fond violet plein, pochette carrée grande au centre, nom de l'artiste en haut avec petite pastille, bouton « Lyrics » en surimpression.
- **Paroles** : écran plein-couleur (magenta) avec titre/artiste en haut, icône micro dans un cercle, texte en gros caractères centrés (« Didn't mean to make you cry »).
- **Home** en clair : titre « Home » en gras, rangée « Continue streaming » de pochettes carrées et rondes (artiste), cloche en haut à droite.
- **Genres** : écran sombre avec cercles concentriques rouges, icônes de genre (Pop, Rap…).
- **SongCatcher** : écran **bleu plein**, titre « SongCatcher », sous-titre « Identifying the music around you… », grands cercles concentriques (onde) au centre.
- **Flow / Discover** : carte « FLOW » carrée en dégradé violet-rose, à côté de cartes photo ; sur le site, roue d'ambiances en disques superposés (« You & Me », « Motivation », « Rap ») violet → rouge.

Non trouvés chez Refero : mini-lecteur détaillé, ligne de titre, en-tête de playlist, puces/filtres, recherche, barre d'onglets, toasts, états vides, onboarding de l'appli, écrans IA/voix, partage en story, « My Deezer Year ».

## 4. Parcours utiles à la démo

| Parcours | Chez Refero ? |
|---|---|
| Recherche | Non (seulement le slogan « Looking for a song? » du site) |
| Reconnaissance (SongCatcher) | Une maquette : écran bleu plein, cercles concentriques, « Identifying the music around you… » |
| Création de playlist | Non |
| Partage (cartes story) | Non |
| Récap « My Deezer Year » | Non |
| Flow | Une maquette Discover + la roue d'ambiances du site |

Les « Flows » Refero de Deezer sont réservés aux comptes connectés : rien vu.

## 5. Comparaison avec le kit (`brand/kit/`)

Ce qui concorde :
- Violet `#A238FF` comme couleur principale, noir et blanc pour le reste : identique.
- Lilas `#D09AFF` : présent dans le kit sous `--dz-purple-300`.
- Titres en condensé très gras (800), interface en sans-serif : même logique.
- Le beat en ovales/anneaux comme motif : confirmé par le site.
- Pas d'ombres décoratives côté Refero : le kit n'en met que sur `--dz-glow` / `--dz-shadow`, à garder rares.

Écarts à connaître (le kit n'a pas été modifié) :
- **Fond sombre** : kit `#0A090D`, Refero mesure `#0F0D13` (Carbon Black) sur deezer.com. Proches, mais pas identiques.
- **Gris de texte** : le kit n'a que `rgba(255,255,255,0.60)`. Refero relève des gris opaques (`#A9A6AA`, `#6F6D71`, `#555257`) et un filet clair `#D1D1D7`.
- **Blanc** : le site utilise `#FDFCFE` pour ses surfaces claires, le kit `#FFFFFF`.
- **Rayons** : kit carte 22 px et boutons en pilule (999 px) ; site 8 px pour les cartes et 12 px pour boutons et badges. Le kit est plus arrondi que le site vitrine. Les maquettes d'appli montrent toutefois des capsules : pour un écran d'appli, le kit reste défendable, pour un écran « site » il faut 8/12.
- **Échelle de texte** : le kit vise un écran projeté (body 18 px) ; le site utilise 16 px pour le corps, 12 px pour les légendes.
- **Espacements** : le kit a 4 à 48 px ; il manque les grands écarts du site (56, 96, 112 px) si on fait une page de type vitrine.
- **Écrans plein-couleur** : l'appli réelle (Paroles en magenta, SongCatcher en bleu, Genres en rouge) utilise des aplats vifs **hors de la palette du kit**. Les hex exacts ne sont pas donnés par Refero. Le kit interdit toute couleur hors jetons : pour un écran SongCatcher fidèle, il faudrait relever ces couleurs dans l'appli elle-même.
- **Police d'interface** : Refero dit Inter ; le kit dit Deezer Normal. On garde le kit (source deezerbrand.com), Inter n'est qu'un repli.
- **États** : ni le kit ni Refero ne définissent survol/appui/désactivé/erreur.

## Sources

- Fiche style : https://styles.refero.design/style/502af24a-b765-44b2-828f-dd610f27a125
- Écrans web Deezer (site vitrine) : https://refero.design/search?site_id[id][]=853
- Recherche iOS (aucune fiche Deezer) : https://refero.design/apps/search?query=Deezer
- Catalogue Styles : https://styles.refero.design/

## Captures (`brand/refero/captures/`)

1. `01-refero-web-deezer-6-ecrans.jpg` : les 6 écrans du site visibles sans compte.
2. `02-features-maquettes-appli-songcatcher.png` : page Features, maquettes Paroles, Home, lecteur, Genres, SongCatcher.
3. `03-flow-maquette-discover.png` : page Flow, carte FLOW et roue d'ambiances.
4. `04-styles-deezer-design-md.jpg` : fiche Refero Styles, début du DESIGN.md.
5. `05-styles-offre-premium-typo.jpg` : carte d'offre Premium et jetons typo.
6. `06-styles-beat-cartes-couleur.jpg` : beat en anneaux, bannière lilas, cartes pastel.
