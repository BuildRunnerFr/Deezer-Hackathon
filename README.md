# Hackathon Deezer × Unaite (28-29 novembre 2026)

Dépôt de l'équipe Double track : Titouan Destors (ESSEC), Nicolas Grimaldi (HEC Paris · ENSAE), Ethan Blombou (IMT Atlantique), Adem Banni (ESSEC).

## Track 1 : « Parle à Deezer »
Tu as un air en tête, sans les paroles : tu appuies sur le bouton de l'agent, tu le fredonnes, et il le retrouve. Puis tu lui demandes une playlist pour ton voyage : il trace un chemin d'un genre à l'autre sur une galaxie d'artistes, passe par un artiste peu connu qu'il te présente à voix haute, et la playlist peut se partager en soirée. Tout se passe dans une réplique de l'application web de Deezer.

- **Fredonner** : trois moteurs en parallèle (hum2song sur un index de 2 966 titres, ACRCloud, un index des paroles), puis fusion et seuil. Sur un banc de 39 airs : 59 % en 1re place, 69 % dans les 3 premiers, 5 % de faux positifs.
- **Voyager et suivre son humeur** : Gemini comprend la phrase, un sélecteur déterministe choisit les titres sur la galaxie ou sur une courbe d'humeur et d'énergie (238 000 titres notés à partir de 95 929 playlists).
- **Découvrir** : chaque artiste peu connu est vérifié comme existant (Wikidata, MusicBrainz), et la voix Gradium lit sa fiche.

**➡️ Installer et lancer la vraie application : [`INSTALLATION.md`](INSTALLATION.md).** Le déroulé de la démo est dans [`demo/SCRIPT.md`](demo/SCRIPT.md). Le track 2 a son propre dépôt pour le jury : [`adembnn/Deezer-T2`](https://github.com/adembnn/Deezer-T2).

## Le dépôt
On a travaillé sur les deux tracks du hackathon, dans un seul dépôt.

| | Track 1 : Hyper-personnalisation | Track 2 : Data catalogue |
|---|---|---|
| Le sujet | Une expérience d'écoute qui s'adapte aux goûts, aux envies ou aux personnes avec qui on écoute | Deviner la suite d'une playlist à partir de son début |
| Le dossier | [`track1/`](track1/) | [`track2/`](track2/) |
| La technique | Serveur TypeScript et page web, lecteur Deezer, API du catalogue, voix Gradium | Python, modèles de recommandation, banc de test local |
| Ce qui compte | Une démo qui tourne en direct, comprise en 4 minutes | Le score au classement : moyenne harmonique du NDCG@50 et du Recall@50 |

## Démarrer

Il faut Node.js 22.18 ou plus, [uv](https://docs.astral.sh/uv/) pour Python, git et `gh` (l'outil en ligne de commande de GitHub).

```sh
git clone https://github.com/BuildRunnerFr/Deezer-Hackathon.git
cd Deezer-Hackathon
node tools/preparer.mjs
```

Cette commande branche les crochets git, crée les fichiers `.env` vides et installe les dépendances.

### Track 1

```sh
cd track1
npm start
```

Ouvrir `http://localhost:3000` (cette adresse exactement : la connexion Deezer refuse toute autre). Les identifiants de l'équipe vont dans `track1/.env` ; le lecteur demande en plus `npm run sdk:install`. Détail : [`track1/README.md`](track1/README.md).

### Track 2

```sh
cd track2
uv run python -m banc evaluer --data ../data --modele cooccurrence
```

Le banc cache une partie des playlists comme le fait le test officiel et calcule le même score. Les données se placent dans `data/` à la racine. Détail : [`track2/README.md`](track2/README.md).

### Tout vérifier

```sh
node tools/verif.mjs
```

## Ce qu'il y a dans le dépôt

| Dossier | Contenu |
|---|---|
| `track1/` | L'application du track 1 |
| `track2/` | Le modèle et le banc de test du track 2 |
| `data/` | Les données du hackathon, sur chaque machine seulement (jamais dans git) |
| `kickoff/` | Le cadrage : brief officiel, terrain, idées, concept, démo, pitch |
| `demo/` | Le script de démo, étape par étape |
| `brand/` | Le kit de marque Deezer (couleurs, typographie, logos) |
| `reports/` | Les rapports de recherche, chacun avec la décision qu'il éclaire |
| `docs/` | Les décisions datées et le mode d'emploi de l'équipe |
| `tools/`, `.claude/`, `.githooks/` | L'outillage : vérification, fusion, garde-fous |

## Travailler à quatre

Un morceau de travail s'appelle un lot : un ticket GitHub, une branche `lot/<nom>`, ses dossiers, sa vérification. Personne ne code sur `main` ; on y arrive par `node tools/fusionner.mjs`, qui refuse une vérification rouge. Mode d'emploi en trois minutes : [`docs/equipe.md`](docs/equipe.md). Règles complètes : [`CLAUDE.md`](CLAUDE.md).

## Données et secrets

Le dataset, les API et le SDK de Deezer sont réservés au hackathon. Ce dépôt est public : aucune donnée, aucun identifiant, aucun fichier de soumission n'y entre. Le crochet de commit les refuse, ainsi que tout fichier de plus de 2 Mo. Les clés vivent dans des fichiers `.env`, jamais commités.

## Licences

Le dossier `track1/` part du kit de démarrage officiel du hackathon (`PaulCailly/unaite-deezer-sample-typescript`, licence MIT, voir [`track1/LICENSE`](track1/LICENSE)). Le SDK et les services Deezer restent soumis à leurs propres conditions ; ils ne sont pas redistribués ici.
