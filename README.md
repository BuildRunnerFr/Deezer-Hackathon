# Parle à Deezer

Projet de l'équipe Double track pour le hackathon Deezer × Unaite (28-29 novembre 2026), track 1 : Titouan Destors (ESSEC), Nicolas Grimaldi (HEC Paris · ENSAE), Ethan Blombou (IMT Atlantique), Adem Banni (ESSEC).

Un agent vit dans l'appli Deezer, derrière un bouton en bas à droite. On lui parle ou on lui fredonne un air, et il agit sur la page où l'on est : il retrouve un titre, compose une playlist, présente un artiste, mélange les goûts d'un groupe. Les titres sont placés sur une carte, la galaxie, où deux morceaux qui se ressemblent à l'écoute sont voisins.

Ce fichier explique comment installer et lancer l'application.

## 1. Ce qu'il faut

| Outil | Version | Pour quoi |
|---|---|---|
| [Node.js](https://nodejs.org) | 22.18 ou plus (testé avec 24) | le serveur, qui exécute le TypeScript directement |
| git | récent | cloner le dépôt |
| [uv](https://docs.astral.sh/uv/) | récent | les scripts Python des données et du fredonnement (uv installe lui-même son Python) |
| Chrome | récent | ouvrir l'application |

## 2. Cloner le dépôt

```sh
git clone https://github.com/BuildRunnerFr/Deezer-Hackathon.git
cd Deezer-Hackathon
```

## 3. Renseigner les clés

```sh
cp track1/.env.example track1/.env
chmod 600 track1/.env
```

Ouvrir `track1/.env` dans un éditeur et remplir les valeurs. Ce fichier reste sur la machine : il n'entre jamais dans git.

| Nom | Rôle | Sans lui |
|---|---|---|
| `DEEZER_CLIENT_ID` | connexion à un compte Deezer | pas de connexion |
| `DEEZER_APP_ID` | lecteur Deezer | extraits de 30 secondes seulement |
| `GRADIUM_API_KEY` | voix de l'agent et transcription de ce qu'on dit | l'agent ne parle pas et n'entend pas |
| `GEMINI_API_KEY` | compréhension des demandes, précision du fredonnement | analyse locale, plus limitée |
| `ACRCLOUD_HOST`, `ACRCLOUD_ACCESS_KEY`, `ACRCLOUD_ACCESS_SECRET` | reconnaissance d'un air fredonné | moteur local, moins fiable |

Les deux premières valeurs se téléchargent sur la page « Mes accès équipe » du hackathon.

## 4. Installer les dépendances

```sh
cd track1
npm ci
cd ..
```

Pour écouter les titres en entier, il faut en plus le lecteur Deezer, installé depuis le registre privé du hackathon avec le jeton JFrog remis par le staff. Le jeton se saisit dans le terminal et n'est écrit dans aucun fichier :

```sh
cd track1
read -rs JFROG_TOKEN; export JFROG_TOKEN
npm run sdk:install
unset JFROG_TOKEN
cd ..
```

`npm ci` efface ce lecteur : après un nouveau `npm ci`, relancer `npm run sdk:install`.

## 5. Préparer les données

Les données ne sont pas dans git : le dataset du hackathon et tout ce qui en est tiré sont réservés au hackathon. Elles se reconstruisent dans le dossier `data/`, à la racine du dépôt, que git ignore. Compter 30 à 45 minutes la première fois.

1. Placer dans `data/` les fichiers du dataset fournis par Deezer (playlists, titres, embeddings).
2. Construire l'accueil et la bibliothèque (API publique, sans clé) :
   ```sh
   python3 -I track1/scripts/socle/construire-donnees.py
   ```
3. Construire la galaxie (environ 15 minutes d'appels à l'API la première fois, puis tout vient du cache) :
   ```sh
   cd track1 && npm run map:build && cd ..
   ```
4. Calculer les notes d'humeur et d'énergie des titres :
   ```sh
   uv run track1/scripts/mood/build.py --data "$PWD/data"
   ```
5. Construire l'index des paroles :
   ```sh
   uv run --project track2 python -I track1/scripts/hum/paroles_index.py
   ```

Le fredonnement complet s'appuie en plus sur le modèle ouvert hum2song et sur un index de titres. Son installation, plus longue, est décrite pas à pas dans [`INSTALLATION.md`](INSTALLATION.md), étape 4. Sans lui, l'application démarre et le fredonnement passe par ACRCloud.

## 6. Lancer l'application

```sh
cd track1
npm start
```

Si hum2song est installé, le lancer d'abord dans un second terminal : `cd track1 && npm run hum2song`.

Ouvrir dans Chrome, à cette adresse exactement :

```
http://localhost:3000/socle/
```

Le serveur refuse tout autre hôte (`127.0.0.1`, une adresse du réseau, un autre port), et la connexion Deezer ne revient que sur `http://localhost:3000/callback`. Chrome demande l'accès au micro à la première utilisation de l'agent : l'accepter.

## 7. Ce qu'on peut essayer

- **Fredonner** : bouton de l'agent en bas à droite, puis fredonner quelques secondes. L'agent propose le titre reconnu et d'autres pistes.
- **Demander une playlist** : « Fais-moi une playlist pour aller de Paris à São Paulo ». L'agent trace un chemin sur la galaxie et en fait une playlist.
- **Demander qui chante** : lancer un titre, puis « C'est qui ? ». L'agent présente l'artiste, avec ses sources.
- **Écouter à plusieurs** : sur la page d'une playlist, « Inviter des amis ». Chacun glisse un titre ou ajoute un mot, et le mix se recompose.
- **Ma galaxie** : dans le menu de gauche, la carte de ses écoutes, puis « Mon récap 2026 » pour la story de l'année.

## 8. Vérifier l'installation

```sh
cd track1
npm run typecheck
npm test
```

## En cas de problème

| Ce qu'on voit | Ce qu'il faut faire |
|---|---|
| Le port 3000 est pris | Trouver le processus avec `lsof -nP -iTCP:3000 -sTCP:LISTEN` et l'arrêter. |
| La page refuse de s'ouvrir | Vérifier l'adresse : `http://localhost:3000/socle/`, et rien d'autre. |
| La galaxie reste vide | Le dossier `data/` manque : reprendre l'étape 5. |
| `npm E401` pendant `sdk:install` | Vérifier le jeton JFrog, sa date d'expiration et ses droits `web-sdk`. |
| Seulement des extraits de 30 secondes | Le lecteur n'est pas installé ou le compte n'est pas connecté : refaire `npm run sdk:install`, puis « Se connecter à Deezer ». |
| L'agent n'entend rien | Autoriser le micro pour `localhost:3000` dans Chrome et vérifier `GRADIUM_API_KEY`. |

## Le reste du dépôt

Le détail du serveur et du lecteur est dans [`track1/README.md`](track1/README.md), et le guide d'installation complet, avec hum2song, dans [`INSTALLATION.md`](INSTALLATION.md). Le dossier [`track2/`](track2/) contient le travail de l'équipe sur le track 2, qui a aussi son propre dépôt pour le jury : [`adembnn/Deezer-T2`](https://github.com/adembnn/Deezer-T2).

Le dossier `track1/` part du kit de démarrage officiel du hackathon (`PaulCailly/unaite-deezer-sample-typescript`, licence MIT, voir [`track1/LICENSE`](track1/LICENSE)). Le SDK et les services Deezer restent soumis à leurs propres conditions.
