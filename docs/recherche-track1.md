# Recherche track 1 : ce qu'on sait (28 nov., midi)

Synthèse de 4 recherches web. « Vérifié » = testé en appelant l'adresse. Le reste vient des docs et reste à confirmer en codant.

## 1. Retrouver un son fredonné

- **Principal : ACRCloud**, le moteur derrière SongCatcher de Deezer. Moteur « Cover Song (humming) Identification », source « Recorded Audio », intégration des identifiants tiers activée : la réponse donne jusqu'à 5 candidats avec un score et `external_metadata.deezer.track.id`.
- Appel : `POST https://<host>/v1/identify` en multipart, signé HMAC-SHA1. Exemples officiels : https://github.com/acrcloud/webapi_example
- Essai 14 jours, sans carte bancaire. Index humming : environ 1 million de titres. Aucune précision publiée : **à tester avec de vrais fredonnements dès le début.**
- **Secours automatique si score < 0,7** : l'utilisateur chante des paroles → transcription (Gradium STT) → l'IA devine titre et artiste → `https://api.deezer.com/search?q=artist:"X" track:"Y"` (sans clé).
- Sur scène : 3-4 sons très connus testés avant, 10-12 s, micro proche, afficher les 3 meilleurs candidats, enregistrement et réponse en cache.
- Sources : https://www.acrcloud.com/music-dsps-apps/ , https://docs.acrcloud.com/reference/identification-api/metadata/humming

## 2. Playlist du voyage

> Décision du 28 nov., 14h : pas de carte du monde, le voyage se trace sur la galaxie d'artistes (`docs/plan-track1.md`). Les sections pays survolés et carte MapLibre ci-dessous sont gardées pour mémoire ; les tops par pays, l'origine des artistes et le filtre underground restent utiles.

- **Pays survolés** : Turf `greatCircle(paris, saoPaulo)` puis `booleanIntersects` avec les pays de Natural Earth (vérifié) : https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_admin_0_countries.geojson
  - Attention : la route directe Paris → São Paulo ne survole sans doute que France, Espagne, (Portugal), océan, Brésil. Pour passer par le Maroc ou l'Afrique de l'Ouest, élargir la ligne de 300 à 500 km (`turf.buffer`). Non vérifié.
- **Sons par pays (vérifié)** : playlists officielles « Top <pays> » du compte Deezer Charts (`https://api.deezer.com/user/637006841/playlists?limit=100`).

  | Pays | ID playlist |
  |---|---|
  | France | 1109890291 |
  | Espagne | 1116190041 |
  | Portugal | 1362519755 |
  | Maroc | 1362512715 |
  | Sénégal | 1362523075 |
  | Côte d'Ivoire | 1362497945 |
  | Nigeria | 1362516565 |
  | Brésil | 1111141961 |

  Radios (vérifié, `/radio/{id}/tracks`) : Samba 39061, Bossa Nova 39101, Axé/Forró 39081, Sertanejo 35285, Nouvelle scène FR 38405, Chanson française 38395.
- **Pays d'un artiste** : Wikidata par identifiant Deezer (propriété P2722, vérifié avec Daft Punk). Secours : MusicBrainz par nom ou par ISRC (1 requête/s, User-Agent obligatoire, mettre en cache).
- **Underground** : `nb_fan` de l'artiste et `rank` du titre (vérifiés). Seuils proposés, non testés : moins de 20 000 fans ou rank < 200 000. Trouver des locaux peu connus : `/artist/{id}/related` sur un artiste du top, filtré par fans.
- **Carte** : MapLibre GL + fond CARTO Dark Matter, sans clé (vérifié) : `https://tiles.basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json`, recoloré en violet avec `setPaintProperty`, route animée, épingles HTML, `flyTo`.

- **Que des artistes humains** : aucune API ne dit si un son est généré par IA (vérifié : ni la Simple API `/track` et `/artist`, ni la doc GraphQL, qui expose `fansCount` et `isExplicit`). Règle retenue : piocher dans les sources Deezer (tops par pays, radios, `related`), que Deezer exclut déjà des sons IA dans ses recommandations, et ne garder un artiste underground que s'il a une fiche Wikidata ou MusicBrainz (identité vérifiable). C'est aussi ce qui fournit sa bio.

## 3. « C'est qui ? » : la voix Gradium

- Gradium (Paris, ex-Kyutai) : TTS et STT en français, REST et WebSocket. Clé dans l'en-tête `x-api-key`, **côté serveur uniquement**.
- TTS : `POST https://api.gradium.ai/api/speech/tts` avec `{"text", "voice_id", "output_format":"wav", "only_audio":true}`. Environ 50 ms avant le premier son.
- STT : `POST https://api.gradium.ai/api/speech/asr?json_config={"language":"fr"}` ; recette micro du navigateur : https://docs.gradium.ai/guides/recipes/browser-microphone-stt.md
- Voix françaises du catalogue (à confirmer via `GET /api/voices/?include_catalog=true&locale=fr-fr`) : Tiphaine, Armand, Manon, Olivier. Clonage de voix possible à partir d'environ 10 s d'audio.
- SDK officiel Python seulement (`pip install gradium`) ; en TypeScript, appeler l'API REST avec `fetch`.
- Gratuit : 20 000 crédits/mois, 1 crédit par caractère en TTS (une bio de 20 s ≈ 350 crédits), 1 500 caractères max par session. Crédits du hackathon : demander aux organisateurs.
- **Bio** : résumé Wikipédia FR sans clé (vérifié) : `https://fr.wikipedia.org/api/rest_v1/page/summary/<Titre>` ; le titre exact vient de Wikidata. L'IA le réécrit en 20 s parlées.
- Sources : https://docs.gradium.ai/llms.txt , https://gradium.ai/pricing

## 4. Ce qui existe déjà (pour le pitch)

- **Déjà chez Deezer** : fredonner (SongCatcher, 2022), playlist par prompt (Playlist with AI, 2024), fusion des goûts d'un groupe (Shaker, 2023, % de compatibilité), récap annuel (My Deezer Year ; édition 2026 attendue début décembre), artistes émergents (Deezer Next), étiquetage et exclusion de la musique IA.
- **Chez les concurrents** : DJ vocal et playlists par prompt (Spotify, YouTube Music, Amazon), Wrapped Party multijoueur (Spotify, déc. 2025).
- **Rien trouvé nulle part** : playlist qui suit un trajet sur une carte ; jeu « où as-tu découvert ce son ? » (sur les souvenirs, pas les stats) ; bio parlée à la demande d'un artiste underground ; tout enchaîné en un seul voyage.
- **À dire au pitch** : les briques existantes sont des briques Deezer que le voyage relie, pas des inventions. Héros : la carte. Différences : la voix pour les vrais artistes humains (cohérent avec la lutte de Deezer contre la musique IA) et le jeu.

## 5. Partage Instagram

Image 1080×1920 dessinée dans le navigateur, puis `navigator.share({files})` sur téléphone (feuille de partage → Instagram), sinon téléchargement. L'ouverture directe des Stories demande une app native.
