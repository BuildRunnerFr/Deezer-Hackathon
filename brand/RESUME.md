# Kit de marque Deezer, relevé sur deezerbrand.com le 25/11/2026

Source unique : https://deezerbrand.com (Frontify, ouvert sans connexion).
Pages du guide relevées : Overview, Logo, Colours, Typography, Photography,
Illustrations, Motion, Shapes, Tone of voice. Les fichiers ne servent qu'aux
rendus privés des micro-démos.

## Couleurs (hex lus sur la page Colours)

Primaires, pour la majorité des communications :

| Nom | Hex |
|---|---|
| Deezer Purple | `#A238FF` |
| Black | `#000000` |
| White | `#FFFFFF` |

Secondaires, « zesty, slightly clashing », jamais plus de 30 % de la surface :

| Nom | Hex |
|---|---|
| Orange | `#FF673D` |
| Teal | `#96F9F3` |
| Acid | `#FCFF60` |

Tertiaires, réservées au produit et à l'éditorial (playlists). Du plus clair
au plus foncé :

| Teinte | Nuances |
|---|---|
| Purple | `#F9E8FF` `#EAD1FF` `#D09AFF` `#A238FF` `#6E14BD` `#4E0193` |
| Pink | `#FDDDFF` `#FBBBFF` `#F673FF` `#C01FC3` `#770079` |
| Red | `#FFC3C3` `#FF9999` `#FF3D3D` `#D71F14` `#950800` |
| Orange | `#FFDAC6` `#FFBB95` `#FF673D` `#DB452C` `#9B4A00` |
| Acid | `#FBFFB7` `#FDFF95` `#FCFF60` `#90931E` `#4D4F05` |
| Teal | `#ECFFFE` `#C7FBF8` `#96F9F3` `#2F7C90` `#175E71` |
| Blue | `#E4E7FF` `#AAB2FF` `#3448FC` `#2836B5` `#0A1578` |
| Grey | `#FFFFFF` `#BFBFBF` `#808080` `#404040` `#000000` |

Le fond sombre du site est `#111110`. Les teintes `#F9E8FF` (survol de menu)
et `#C7C5CB` (traits des schémas) servent dans l'interface du guide.

## Polices

Le site sert les fichiers. Toutes les graisses sont dans `polices/deezer/`.

- **Deezer Sans** est la police maison, variable. Le site la livre en trois
  largeurs statiques : **Deezer Condensed**, **Deezer Narrow**, **Deezer
  Normal**, chacune en 300, 400, 500, 700 et 800, droites et italiques.
- Titres et marketing : Deezer Condensed Extrabold (800), serrée, c'est celle
  des titres du guide (« Overview », « Music is the beating heart of life. »).
- **NaN Metrify A Narrow** (Light, Medium, Bold, ExtraBold) : textes longs et
  petits boutons. Fichiers `polices/NaNMetrifyANarrow-Med.ttf` et
  `polices/font-file-50xx.woff`.
- « Deezer Sans Alternative » est réservée aux sous-marques internes (Deezer
  Next). Non utilisée ici.

Pour les démos : Deezer Condensed 800 pour les grands titres, Deezer Normal
500/700 pour l'interface, NaN Metrify Narrow pour les légendes.

## Logo

Fichiers prêts à l'emploi à la racine de `marque/` (originaux dans `logos/`) :

- `logo-coeur-violet.png`, `logo-coeur-blanc.png`, `logo-coeur-noir.png`
- `logo-horizontal-violet-blanc.png` (cœur violet, mot blanc, pour fond noir)
- `logo-horizontal-violet-noir.png`, `logo-horizontal-blanc.png`,
  `logo-horizontal-noir.png`, `logo-vertical-violet-blanc.png`

Règles qui comptent :

- Trois assemblages : vertical (par défaut), horizontal (place restreinte),
  logotype seul (quand le logo doit peser).
- Zone de protection autour du logo, définie par les ovales du cœur.
- Si le violet est absent de la composition, prendre un logo qui le contient.
  Sur fond violet : logo noir ou blanc. Sur couleur secondaire : noir ou blanc,
  jamais le cœur coloré.
- Sur photo : la version qui contraste le plus (blanc sur image sombre, noir
  sur image claire), jamais le logo coloré.
- Le cœur ne se redessine pas, ne se déforme pas.

## Langage graphique (pages Shapes et Motion)

- Le « beat » : des ovales verticaux de hauteurs différentes, comme un
  égaliseur. Il forme le cœur, les motifs, les séparateurs, les masques.
- Les motifs « animent comme un égaliseur, au rythme de la musique ».
- Modules d'interface : capsules noires aux bords ondulés faits de beats, avec
  bouton lecture violet rond, titre blanc gras et artiste dessous (module
  « expressif », qui réagit à la musique). Le module « core » a des bords plus
  sobres.
- Pochettes en carré aux coins légèrement courbés, inspirés des beats.
- Le texte entre vite et se pose avec une légère déformation. Texte centré :
  entrée par le haut ou le bas seulement.
- Logo animé de deux façons : « Human-inspired » (pulsation de cœur) et
  « Sound-inspired » (rythme).

## Ce qui est dans le dossier

```
captures/   une capture pleine hauteur par page du guide + texte brut,
            colours-tertiary-*.png (une capture par teinte tertiaire)
logos/      les vignettes de la bibliothèque de logos, en 1600 px
polices/    tout ce que le site sert, deezer/ = Deezer Sans en 3 largeurs
svg/        schémas de la page Logo (assemblages, zone de protection)
images/     illustrations, photos et GIF des pages du guide
css/        feuilles de style du guide
index-fichiers.json   d'où vient chaque fichier
```
