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

## Fusion avec ACRCloud (`src/hum/routes.ts`, `blendHum2song`)
1. ACRCloud sûr : il reste premier ; hum2song renforce seulement les titres sur lesquels il est d'accord.
2. Sinon, un titre cité par les deux voit ses confiances réunies : 1 − (1 − a)(1 − b).
3. Sinon, hum2song dit « trouvé » seul à partir d'un score `H2S_SURE` avec `H2S_MARGIN` d'avance sur le suivant ;
   en dessous, ses titres ne sont que des suggestions.
4. Le 1er titre d'ACRCloud reste toujours dans les trois affichés.

Côté serveur, la requête est comparée en entier et par morceaux de 5 et 7 s (`query_windows` dans `h2s.py`).

## Calibrage (28 nov., index de 266 titres sur 320)
Seuil 0,55 avec 0,12 d'avance. Sur 10 vrais essais et 39 fredonnements de synthèse, les deux faux « trouvé » restants
viennent d'ACRCloud. Une avance de 0,11 à 0,13 donne les mêmes résultats.

## Jamais de réponse vide
Quand rien n'est sûr, la route complète la liste à trois « peut-être » (ACRCloud et hum2song, jamais le moteur local) et
la voix demande « C'est l'un de ceux-là ? Sinon, chante-moi quelques mots ou dis-moi l'artiste. » La page `/hum/` garde
les cartes à l'écran pendant qu'elle écoute la réponse. Au bouton agent, `public/hum/socle.js` prend la main sur
l'événement `agent:hum` du lot voix et ouvre la fiche « son trouvé » avec l'en-tête « Peut-être l'un de ceux-là ? ».

## Banc sur de vrais essais
Serveur lancé, depuis `track1/` : `node scripts/hum/h2s-essais.ts` (ACRCloud est relu dans les `.json`, jamais rappelé).
