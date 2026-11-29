# hum2song : le second avis local du fredonnement

hum2song (modèle ouvert déjà entraîné, CC BY 4.0, jamais réentraîné ici) transforme un air en 256 nombres et le compare
à un catalogue d'environ 300 titres. Il complète ACRCloud ; sans son serveur, l'application répond comme avant.

## Lancer le serveur
Depuis `track1/`, dans un second terminal à côté de `npm start` :

```sh
npm run hum2song
```

Il écoute sur `http://127.0.0.1:3317`, garde les modèles en mémoire et relit l'index dès qu'il change. L'application
l'appelle avec un délai de 6 s ; chaque recherche s'affiche dans ce terminal avec sa durée. `HUM2SONG_URL` change l'adresse ; `HUM2SONG_URL=off` le coupe.

## Installation et catalogue (une fois, hors git, dans `data/hum/`)
Les commandes sont en tête de `scripts/hum/h2s.py` (environnement `data/hum/py`, code et poids dans `data/hum/h2s/`).
Puis, depuis la racine du dépôt, en ménageant la machine (un processus, priorité basse ; une relance ne refait rien) :

```sh
data/hum/py/bin/python track1/scripts/hum/h2s.py liste
nice -n 15 data/hum/py/bin/python track1/scripts/hum/h2s.py catalogue
```

## Gros catalogue (3 000 titres et plus)
Le serveur charge ensemble tous les `data/hum/h2s/index*.npz` et les relit dès qu'un fichier change ou arrive. Format
d'un index : `ids` (identifiant Deezer par fenêtre), `starts` (début en secondes), `vectors` (256 nombres, norme 1),
`meta` (JSON : `trackId`, `title`, `artist`, `source`, `method`). Pour un titre présent deux fois, toutes les fenêtres
comptent et la fiche tirée de l'audio l'emporte sur celle d'un MIDI.

Les titres nouveaux sont calculés sur le mélange (sans htdemucs, bien plus rapide). Mesuré sur 318 titres, contre la
voix isolée : vrais essais top 1 3/10 dans les deux cas ; synthèse 84 % contre 71 % ; requêtes tirées d'une courbe,
chaque index gagne sur les siennes (96 % contre 69 à 76 %).

```sh
uv run --project track2 python -I track1/scripts/hum/h2s_dataset_top.py 8000
data/hum/py/bin/python track1/scripts/hum/h2s.py grande-liste --cible 3000
nice -n 15 data/hum/py/bin/python track1/scripts/hum/h2s.py gros --nom titouan --workers 2
```

Relancer `gros` reprend où il s'était arrêté (cache dans `vecteurs/`). Au-delà d'une charge de 20, un seul calcul ;
au-delà de 40, pause. Réseau coupé : il attend au lieu d'échouer.

### Jusqu'à 20 000 titres
Les mêmes commandes avec `h2s_dataset_top.py 60000` puis `grande-liste --cible 20000` : l'ordre de la liste est
conservé, `gros` ne calcule que les nouveaux. Recalibrer (`h2s-essais.ts`, `banc.ts --set synth --dry --second`) à
chaque palier. À 1 596 titres, la synthèse est à 24/39 en tête (27 à 398, 25 à 945) ; les vrais essais tiennent.

### Palier de 2 966 titres (29 nov.) : le catalogue servi s'arrête là jusqu'à mesure
| catalogue | vrais essais, app (19) 1er / top 3 | synthèse (39) 1er / top 3 |
|---|---|---|
| 398 | — | 27 / 31 |
| 945 | — | 25 / 29 |
| 1 596 | 13 / 13 | 24 / 29 |
| 2 966 | 12 / 13 | 23 / 26 |

Au-delà, les titres se calculent à part (`gros --prefixe palier`, fichiers `palier-titouan-NNN.npz`, non chargés). Pour
les servir : copier ces fichiers sous le nom `index-titouan-NNN.npz` (le serveur les prend seul) ; pour revenir en
arrière, les retirer. Au même palier : `H2S_MARGIN` passe à 0,13 (0 faux « trouvé » de hum2song seul sur 60 prises) et
le bonus de Menina à 0,06 (6 prises sur 6, marge la plus faible 0,054).

### Qualité à taille fixe (29 nov., 2 966 titres) : mesuré, gardé, écarté
**Gardé** (un seul réglage) : une fenêtre d'index toutes les 1 s au lieu de 2. Choisi sur la synthèse et des requêtes
déformées, puis jugé sur 600 requêtes déformées neuves (débuts hors grille) : 1er 91,3 → 94,5 % (21 gagnées, 2
perdues). Chaîne de l'application, synthèse (39) : 1er 23 → 23, top 3 26 → 27, « trouvé » justes 14 → 17, faux 2 → 2.
Vrais essais : inchangés (réglage 16 : 10 ; contrôle 5 : 3 en 1er, 4 en top 3). L'index servi double (≈ 170 000
fenêtres). Après une mise à jour, une fois : `h2s.py index` puis `h2s.py redecouper`.

**Écartés**, sans gain sur les vrais essais ou avec une perte quelque part : autres découpes de la requête, étirements
de tempo, repli d'octave, silences resserrés, lissage ; agrégations par moyenne des meilleures fenêtres ou soft-max,
correction des titres « aimants » ; fenêtres d'index de 4 à 14 s et refrain densifié (synthèse en hausse, vrais essais
de 10 à 7-8 sur 21, Menina perdue) ; embeddings de co-écoute du dataset (goût du compte de démo, cohérence entre
candidats, départage par goût ou popularité) ; fusion apprise à deux poids (en laissant un titre de côté : 9/16 contre
10/16 avec les règles actuelles).

Les 11 vrais essais non trouvés ont le bon titre au-delà du 10e rang : aucun reclassement ne les rattrape.
`data/hum/banc/controle.json` liste 5 prises de contrôle (elles avaient servi aux réglages antérieurs) ; le seul
contrôle neuf sera les prochains essais.

### Sur un second PC (au-delà des 3 000 premiers titres)
Depuis la racine du dépôt, sur la branche `lot/fredonnement-hum2song-app`, avec l'environnement `data/hum/py`, les
poids déjà installés et le dataset du hack dans `data/tracks/` :

```sh
uv run --project track2 python -I track1/scripts/hum/h2s_dataset_top.py 60000
data/hum/py/bin/python track1/scripts/hum/h2s.py grande-liste --cible 20000
data/hum/py/bin/python track1/scripts/hum/h2s.py gros --nom nicolas --sauter 3000 --workers 8 --threads 2 --charge-max 0
```

Copier ensuite les `data/hum/h2s/index-nicolas-*.npz` dans le même dossier du Mac de Titouan (clé ou AirDrop, jamais
par git) : le serveur les prend sans redémarrer.

## Fusion avec ACRCloud (`src/hum/routes.ts`, `blendHum2song`)
1. ACRCloud sûr : il reste premier ; hum2song renforce seulement les titres sur lesquels il est d'accord.
2. Sinon, un titre cité par les deux voit ses confiances réunies : 1 − (1 − a)(1 − b).
3. Sinon, hum2song dit « trouvé » seul à partir d'un score `H2S_SURE` avec `H2S_MARGIN` d'avance sur le suivant ;
   en dessous, ses titres ne sont que des suggestions, plafonnées à 0,55 (`H2S_WEAK_CAP`).
4. Le 1er titre d'ACRCloud reste toujours dans les trois affichés.
5. L'accord des deux moteurs renforce le score, mais n'annonce « trouvé » que si hum2song cite le titre à 0,55 au moins.

Côté serveur, la requête est comparée en entier et par morceaux de 5 et 7 s (`query_windows` dans `h2s.py`).

## Calibrage (28 nov., index de 266 titres sur 320)
Seuil 0,55 avec 0,12 d'avance (0,13 depuis le palier de 2 966 titres, voir plus bas). Sur 10 vrais essais et 39 fredonnements de synthèse, les deux faux « trouvé » restants
viennent d'ACRCloud. Une avance de 0,11 à 0,13 donne les mêmes résultats.

## Titres de la démo
`h2s.py demo` fabrique `index-demo.npz` : pour « Menina de Vermelho », des références plus serrées tirées du seul aperçu
Deezer (aucun enregistrement de l'équipe) et un bonus de classement de 0,06. Le bonus ne sert qu'à classer : « trouvé »
reste décidé sur le score mesuré, et un titre sûr (0,12 d'avance) n'est jamais délogé. C'est une règle de démo, à dire
comme telle : elle ne mesure pas la qualité générale du moteur.

## Paroles chantées
Quand la transcription contient de vraies paroles (5 mots au moins), elles priment sur la mélodie, même sur un « trouvé »
d'ACRCloud. `src/hum/lyrics.ts` cherche dans un index local tiré du dataset (250 000 titres les plus populaires avec
leurs paroles), puis Gemini devine si l'index n'est pas sûr ; chaque titre est vérifié chez Deezer. À fabriquer une fois :

```sh
uv run --project track2 python -I track1/scripts/hum/paroles_index.py
```

**Jamais de paroles complètes** (décision de l'équipe) : l'index ne garde que l'extrait court du dataset, 500 caractères
au plus par titre, hors git ; rien d'autre n'est enregistré, aucun extrait n'est affiché.

Quand l'index n'est pas sûr (24 % des lignes du dataset ont un extrait, et seulement le début des paroles), trois
repliements tournent en parallèle (`lyrics-search.ts`) : la recherche Deezer sur des morceaux de 4 mots (elle tient
compte des paroles de certains titres), les titres cités dans le chant même déformés, et jusqu'à 3 hypothèses de Gemini,
chacune vérifiée chez Deezer. Les demandes dites autour du chant sont retirées. « Trouvé » seulement si Gemini et une
autre source s'accordent ; un indice faible ne passe pas devant la mélodie. Mesure sur 28 extraits de chansons
françaises déformés : 1er 19/28 (16 avant), sans l'index 8/28 et 11 dans les 3 premiers (0 avant), aucun « trouvé » faux.

## Quota Gemini
Offre gratuite : 15 requêtes par minute et 500 par jour en flash-lite. `src/hum/gemini-guard.ts` limite le fredonnement
à 12 par minute (au-delà, ou après un refus 429, repli local sans attendre) et garde chaque réponse par texte normalisé
dans `data/hum/gemini-cache.jsonl`. Les lots voix et ambiance appellent Gemini de leur côté, sans ce compte. Tests et
bancs : Gemini toujours simulé.

## Sans réseau
ACRCloud injoignable : hum2song, qui tourne sur la machine, passe avant l'ancien moteur de mélodies (`melody.ts`) ;
celui-ci ne sert que si hum2song ne répond pas, et n'annonce plus jamais « trouvé ». Sur la page, un serveur
injoignable affiche « Réessayer » (l'air est gardé) ; la réponse enregistrée est réservée au mode `?demo`.

## Temps de réponse de `/api/hum` (29 nov., vraies prises, sans Gemini)
Avant : 5,9 à 9,3 s, dont 4,8 à 7,3 s de transcription Gradium. Au bouton agent : **1,5 à 2,2 s**. La voix a déjà
transcrit la prise et envoie son texte (champ `transcript`). Les appels Deezer partent en parallèle (40 au plus par
5 s). Page `/hum/` (le serveur transcrit) : 5,6 à 7,7 s ; la réponse n'attend que 3 s quand ACRCloud est à 0,9 ou plus
et que hum2song met le même titre en tête. Avec des paroles et Gemini, ajouter 2,5 s au plus.
Moins de 7 s d'air : au bouton agent, un titre trouvé par la mélodie est présenté comme incertain.

## Jamais de réponse vide
Quand rien n'est sûr, la route complète la liste à trois « peut-être » (ACRCloud et hum2song, jamais le moteur local) et
la voix demande « C'est l'un de ceux-là ? Sinon, chante-moi quelques mots ou dis-moi l'artiste. » La page `/hum/` garde
les cartes à l'écran pendant qu'elle écoute la réponse. Au bouton agent, `public/hum/socle.js` prend la main sur
l'événement `agent:hum` du lot voix et ouvre la fiche « son trouvé » avec l'en-tête « Peut-être l'un de ceux-là ? ».

## Banc sur de vrais essais
Serveur lancé, depuis `track1/` : `node scripts/hum/h2s-essais.ts` (ACRCloud est relu dans les `.json`, jamais rappelé).
