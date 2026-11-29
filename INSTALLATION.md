# Installer l'application du track 1 (la vraie version)

Ce guide installe **la vraie application**, sans rien de figé : n'importe quel air fredonné, n'importe quelle playlist ou voyage, une soirée calculée en direct. C'est la version qui tourne sur `http://localhost:3001/socle/` pendant le pitch, à côté de la version de démo.

Compter **30 à 45 minutes** la première fois, surtout pour les données (étape 3).

> **Données Deezer.** Le dataset du hackathon et tout ce qui en est tiré (carte des artistes, notes d'humeur, index du fredonnement, extraits de paroles) sont réservés au hackathon : ils ne sont **pas** dans ce dépôt, et le dossier `data/` est ignoré par git. Les étapes 3 et 4 les reconstruisent sur votre machine, à partir du dataset fourni par Deezer et de l'API publique de Deezer.

## 1. Prérequis
- macOS ou Linux, **Node.js 22.18 ou plus**, git, **[uv](https://docs.astral.sh/uv/)** (Python), et environ 3 Go d'espace libre.
- Les clés de l'application : Deezer (identifiant d'application), **Gradium** (voix), **Gemini** (compréhension des phrases) et, si possible, **ACRCloud** (reconnaissance). Sans ACRCloud, le fredonnement passe par hum2song et les paroles.
- Facultatif : la CLI **Claude** connectée (`claude`, puis `/login`). Elle sert de secours si Gemini ne répond pas.

## 2. Code et clés
```sh
git clone https://github.com/BuildRunnerFr/Deezer-Hackathon.git
cd Deezer-Hackathon
node tools/preparer.mjs          # crochets git, fichiers .env vides, dépendances
```
Remplir `track1/.env` (modèle : `track1/.env.example`). Variables utiles : `DEEZER_CLIENT_ID`, `DEEZER_APP_ID`, `GRADIUM_API_KEY`, `GEMINI_API_KEY`, `ACRCLOUD_HOST`, `ACRCLOUD_ACCESS_KEY`, `ACRCLOUD_ACCESS_SECRET`. **Ne jamais commiter ce fichier.**

## 3. Les données (dans `data/`, à la racine du dépôt)
1. **Le dataset du hackathon** : placer les fichiers fournis par Deezer (playlists, titres, embeddings) dans `data/`.
2. **L'accueil de la réplique Deezer** (API publique, sans clé) :
   ```sh
   python3 -I track1/scripts/socle/construire-donnees.py
   ```
3. **La galaxie d'artistes** (environ 15 min d'appels à l'API la première fois, puis cache) :
   ```sh
   cd track1 && npm run map:build && cd ..
   ```
4. **Les notes d'humeur et d'énergie** (95 929 playlists lues, environ 238 000 titres notés) :
   ```sh
   uv run track1/scripts/mood/build.py --data "$PWD/data"
   ```
5. **L'index des paroles** (extraits de 500 caractères au plus) :
   ```sh
   uv run --project track2 python -I track1/scripts/hum/paroles_index.py
   ```

## 4. Le fredonnement complet : hum2song
hum2song est un modèle ouvert ([luigir5/hum2song](https://huggingface.co/luigir5/hum2song), licence CC BY 4.0) qui transforme un air en vecteur. On le compare à un index de titres calculé sur les aperçus de 30 s de Deezer.
```sh
uv venv data/hum/py --python 3.12
uv pip install --python data/hum/py/bin/python torch torchaudio numpy scipy soundfile soxr librosa demucs pyyaml
git clone --depth 1 https://github.com/luiginotmario/hum2song data/hum/h2s/code
mkdir -p data/hum/h2s/poids
curl -L -o data/hum/h2s/poids/e2b_best.pt https://huggingface.co/luigir5/hum2song/resolve/main/e2b/best.pt
curl -L -o data/hum/h2s/poids/rmvpe.pt https://huggingface.co/lj1995/VoiceConversionWebUI/resolve/main/rmvpe.pt
data/hum/py/bin/python track1/scripts/hum/h2s.py liste                 # la liste des titres à indexer
nice -n 15 data/hum/py/bin/python track1/scripts/hum/h2s.py catalogue  # aperçus → vecteurs → index (le plus long)
```
L'index de l'équipe compte **2 966 titres**. Sur notre banc de 39 airs, 59 % sont trouvés en 1re place, 69 % dans les 3 premiers, avec 5 % de faux positifs.

## 5. Lancer
Deux terminaux, à laisser ouverts :
```sh
# terminal 1 : le modèle hum2song (port 3317)
cd track1 && npm run hum2song

# terminal 2 : l'application
cd track1 && CLAUDE_BIN="$(command -v claude)" npm start
```
Ouvrir **`http://localhost:3000/socle/`** dans Chrome et autoriser le micro.

Au démarrage, le journal doit afficher `Open http://localhost:3000`, puis `repli Claude : connecté` (si la CLI Claude est installée). Premier fredonnement : 10 à 20 s, le temps de charger le modèle ; les suivants prennent environ 3 s.

**À côté de la version de démo** (comme au pitch) : la démo tourne sur le port 3000 avec `DEMO_PITCH=1`, et la vraie appli sur le port 3001, avec une copie de main qui ne contient aucun contenu figé :
```sh
CLAUDE_BIN="$(command -v claude)" sh track1/scripts/vraie-appli.sh     # → http://localhost:3001/socle/
```
Sur le port 3001, les titres restent en extraits de 30 s : la connexion Deezer n'est déclarée que pour le port 3000.

## 6. Essayer
1. Bouton rond violet « Parle à Deezer » en bas à droite : « c'est quoi cette musique ? », puis fredonner.
2. « Fais-moi une playlist pour mon voyage à São Paulo » : le trajet se trace sur la galaxie.
3. « C'est qui l'artiste peu connu ? » : la voix lit sa fiche.
4. « Inviter des amis » sur la playlist : chacun ajoute un son, la playlist se recompose.
5. Humeur : `http://localhost:3000/socle/#/lot/mood`, par exemple « pas trop dans le mood, mais dans une heure à fond pour le sport ».

## En cas de souci
- **Pas de son trouvé** : vérifier que hum2song tourne (`npm run hum2song`, port 3317) et que le micro est autorisé.
- **« repli Claude : NON CONNECTÉ »** : lancer `claude`, puis `/login`, et relancer le serveur.
- **Port 3000 occupé** : `PORT=3002 npm start`, mais la connexion Deezer ne marche alors pas.
- **Tout vérifier** : `node tools/verif.mjs` (typecheck, tests, ruff, pytest).
