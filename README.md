# Parle à Deezer

Projet de l'équipe d'Adem, Titouan, Ethan et Nicolas pour le hackathon Deezer × Unaite (28-29 novembre 2026), track 1.

Un agent vit dans l'appli Deezer, derrière un bouton en bas à droite. On lui parle ou on lui fredonne un air, et il agit sur la page où l'on est : il retrouve un titre, compose une playlist, présente un artiste, mélange les goûts d'un groupe. Les titres sont placés sur une carte, la galaxie, où deux morceaux qui se ressemblent à l'écoute sont voisins.

Ce fichier explique comment installer et lancer l'application.

## 1. Ce qu'il faut

| Outil | Version | Pour quoi |
|---|---|---|
| [Node.js](https://nodejs.org) | 22.18 ou plus (testé avec 24) | le serveur, qui exécute le TypeScript directement |
| git et [`gh`](https://cli.github.com) | récents | cloner le dépôt et télécharger les données |
| [uv](https://docs.astral.sh/uv/) | récent, facultatif | le fredonnement (uv installe lui-même son Python) |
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

## 5. Installer les données

La galaxie, ses pochettes et les données de l'accueil ne sont pas dans git. Elles sont dans une archive jointe à la release `donnees-demo` du dépôt. Depuis la racine du dépôt :

```sh
gh release download donnees-demo -p 'donnees-demo.tar.gz*'
shasum -a 256 -c donnees-demo.tar.gz.sha256
tar -xzf donnees-demo.tar.gz
```

L'archive crée le dossier `data/`, que git ignore : `git status --short` ne doit rien montrer. Ces données viennent du dataset et des API de Deezer, réservés au hackathon : ne pas les rediffuser.

La galaxie peut aussi être reconstruite depuis l'API, en 15 minutes environ : `npm run map:build` depuis `track1/`.

## 6. Lancer l'application

```sh
cd track1
npm start
```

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

Le détail du serveur et du lecteur est dans [`track1/README.md`](track1/README.md). Le dossier [`track2/`](track2/) contient le travail de l'équipe sur le track 2, avec sa propre notice.

Le dossier `track1/` part du kit de démarrage officiel du hackathon (`PaulCailly/unaite-deezer-sample-typescript`, licence MIT, voir [`track1/LICENSE`](track1/LICENSE)). Le SDK et les services Deezer restent soumis à leurs propres conditions.
