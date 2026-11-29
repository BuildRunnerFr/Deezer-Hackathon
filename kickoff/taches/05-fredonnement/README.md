# 05 · Retrouver un son fredonné

**Rôle** : cœur · **Étape** : 1 · **Dossier de code** : `track1/src/hum/` · **Durée estimée** : 3 h avec une API, 6 h avec le modèle ouvert

## Ce que ça fait marcher

« Ah, c'est quoi ce son déjà ? » On fredonne 8 à 10 s, l'application trouve le titre, le joue, et la carte vole jusqu'à l'artiste.

## Coutures

- `identify(audioBlob)` → `{ trackId, title, artist, confidence }` ou `null`.
- Ensuite `player.play(trackId)` et `map.flyTo(artistId)`.

## Trois pistes, de la plus sûre à la plus originale

### A. ACRCloud (API, recommandée pour la scène)
- [Humming Recognition](https://acrcloud.com/humming-recognition/) : base de plus d'un million de titres fredonnables, dont du français, de l'espagnol et du portugais.
- Le fredonnement passe par l'Identification API ([référence](https://docs.acrcloud.com/reference/identification-api), [tutoriel](https://docs.acrcloud.com/tutorials/recognize-music)). SDK : [acrcloud_sdk_python](https://github.com/acrcloud/acrcloud_sdk_python), paquet npm `acrcloud`.
- Essai gratuit de 14 jours, sans carte bancaire. Il faut un compte : quelqu'un de l'équipe le crée.
- La réponse donne souvent des identifiants externes (ISRC, Deezer selon les options). Sinon, rechercher titre et artiste dans le catalogue Deezer (GraphQL).

### B. AudD (API, en test)
- [AudD](https://docs.audd.io/) reconnaît le fredonnement par la méthode `recognizeWithOffset` sur `https://api.audd.io/`, avec un drapeau `humming: true` dans la réponse. La fonction est marquée « test » dans le [SDK Go](https://github.com/AudDMusic/audd-go) et absente de la doc principale.
- Le jeton public `test` est limité à 10 requêtes par jour : assez pour essayer, pas pour la scène.

### C. hum2song (modèle ouvert, l'angle « notre modèle »)
- [hum2song](https://huggingface.co/luigir5/hum2song) ([code](https://github.com/luiginotmario/hum2song)) : un encodeur qui transforme une ligne mélodique (F0 toutes les 10 ms, normalisée en tonalité) en un vecteur de 256 nombres. On compare le fredonnement et les mélodies des titres par cosinus. Poids sous licence CC BY 4.0.
- Résultats annoncés : top-1 de 0,996 sur HumTrans (fredonnements), 0,949 sur MIR-QBSH. Le papier n'est pas encore publié et le banc sur les sifflements ne compte que 8 titres. Le modèle ne lit que la mélodie : un titre sans ligne de chant claire se reconnaît mal.
- Pour indexer un titre, il faut sa mélodie de chant :
  1. séparer la voix de l'extrait avec [Demucs](https://github.com/adefossez/demucs) ;
  2. extraire la F0 avec [RMVPE](https://github.com/Dream-High/RMVPE) (celui qu'utilise hum2song) ou [torchcrepe](https://github.com/maxrmorrison/torchcrepe) ;
  3. encoder avec hum2song.
- Sur un catalogue réduit (les 100 à 200 titres du pitch), c'est faisable en précalcul sur un processeur. Côté navigateur, la F0 du fredonnement peut venir de [CREPE](https://github.com/marl/crepe) via [ml5.js](https://github.com/ml5js/ml5-next-gen) ou de [Basic Pitch](https://github.com/spotify/basic-pitch-ts) (Spotify, conversion audio vers MIDI).
- Pour le jury, cette piste montre un vrai modèle et colle au critère « réalisation ».

### Autres projets repérés
- [QTune](https://github.com/alinamuliak/QTune) : un petit système de recherche par fredonnement, utile pour la structure.
- Google « Hum to Search » n'a pas d'API publique. Son [billet de recherche](https://research.google/blog/the-machine-learning-behind-hum-to-search/) explique l'approche (mélodie vers vecteur) et note que le chant marche mieux que le fredonnement.

## Ce que l'équipe a déjà

- Le micro dans le navigateur et l'affichage du beat sur la voix : `levelsFromStream()` dans `brand/kit/beat.js`.
- L'enregistrement court (MediaRecorder) est décrit dans la maquette 5 (`kickoff/maquettes.md`).

## Plan d'attaque

1. Créer le compte ACRCloud, envoyer un fredonnement enregistré, lire la réponse.
2. Bouton « fredonne » : 8 s de MediaRecorder, envoi au serveur, `identify()`.
3. Secours de scène : si la confiance est basse, un titre fixe préparé, et on le dit.
4. En option, la piste C sur les titres du pitch, montrée comme « notre modèle ».

## Risques

- Le bruit de la salle : tester avec un micro-casque.
- Fredonner juste devant un jury stresse : répéter le titre choisi, prendre un refrain très connu.
