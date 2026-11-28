# Terrain 1 : l'officiel (Deezer, Gradium, API, Unaite)

Date de relevé : 28 nov. 2026. Débloque : écarter les idées « déjà faites par Deezer », choisir les briques à exploiter.
Légende : `[?]` non vérifié ou source indirecte ; `[bloqué]` site refusé après un essai.

## 0. L'événement lui-même
- Page de l'événement Deezer × Unaite × Gradium introuvable (Luma, recherche web) [?]. GraphQL, dataset et règles du jury sont donc à lire dans le brief reçu, pas ici.

## 1. Ce que Deezer propose déjà en personnalisation
| Fonction | Ce que ça fait | Date | Chiffres | Source |
|---|---|---|---|---|
| Flow | Mix sans fin : favoris, genres, nouveautés ; 16 titres/artistes aimés requis ; réglage du niveau de découverte ; onglet Paramètres pour choisir les titres qui influencent ; import des favoris d'autres services | Flow existe depuis 2014 | aucun | https://www.deezer.com/explore/features/flow/ ; https://newsroom-deezer.com/2026/02/deezer-launches-flow-tuner-personalized-recommendations/ |
| Flow Moods | Roue de 6 moods : Focus, Love, Motivation, Party, Chill, Melancholy ; roue de genres en balayant | sortie 2021 [?] (RecSys 2022 pour l'article) | 1 M d'auditeurs le 1er mois ; 90 M de titres étiquetés par émotion ; +35 % de temps d'écoute vs non-utilisateurs de Flow (page client UserTesting, non datée) | https://www.musicbusinessworldwide.com/deezer-launches-flow-tuner-to-give-users-more-control-over-algorithmic-playlists ; https://www.usertesting.com/resources/customers/deezer |
| Flow Tuner | Active/désactive des genres et sous-genres dans Flow, en ajoute ; file d'attente visible et modifiable ; aucun titre généré par IA dans Flow ; Marin Lorant (Head of Product) : pas de « black box » | 12-13 fév. 2026 | aucun | https://newsroom-deezer.com/2026/02/deezer-launches-flow-tuner-personalized-recommendations/ ; https://newsroom-deezer.com/?p=16714 |
| Personnalisation de l'algorithme + interface | Contrôle des recommandations ; favoris réorganisables ; photos, formes, autocollants sur pochettes de playlists | algo avril 2025, interface mai 2025 | aucun | https://newsroom-deezer.com/2025/04/deezer-unveils-new-features-to-offer-music-fans-an-even-more-personalized-experience/ |
| My Deezer Month / My Deezer Year | Stats mensuelles (titres, artistes, genres) ; bilan annuel, élargi à l'année entière pour 2025 | mai 2025 ; déc. 2025 - janv. 2026 | aucun trouvé | même communiqué avril 2025 ; https://newsroom-deezer.com/2026/01/deezer-expands-my-deezer-year-2025-with-personal-streaming-insights-for-the-full-year/ ; https://techcrunch.com/2025/12/01/deezer-rolls-out-my-deezer-year-2025-its-spotify-wrapped-clone/ |
| Playlist with AI (texte vers playlist) | Playlist à partir d'un prompt (humeur, genre, décennie, activité) ; bêta 5 % des abonnés payants en juil. 2024, 20 % dès oct. 2024 | 15 juil. 2024 | 5 % puis 20 % des premium (ECIR 2025) ; statut actuel non trouvé [?] | https://newsroom-deezer.com/2024/07/global-beta-launch-ai-playlists/ ; https://research.deezer.com/publication/2025/04/10/ecir-mdelcluze.html |
| Shaker | Playlist de groupe jusqu'à 70 titres, avec des amis sur d'autres services | date exacte non trouvée [?] (repris dans le communiqué d'avril 2025) | « fonction la plus innovante en 10 ans » (dirigeant, cité par TechRadar) | https://techradar.com/audio/audio-streaming/deezers-big-redesign-has-a-feature-to-make-playlists-with-friends-on-spotify-and-apple-music-and-i-love-it (corps de page non lu, repris des extraits de recherche) [?] |
| Partage universel | Lien qui ouvre un titre sur Spotify, Apple Music, YouTube Music ; partage de playlists multi-plateformes ; partenariat TikTok (partage + stats) | fin avril 2025 ; oct. 2025 | aucun | https://newsroom-deezer.com/2025/10/deezer-partners-with-tiktok-for-effortless-sharing-of-your-favorite-music/ ; https://alternativeto.net/news/2025/10/deezer-launches-cross-platform-playlist-sharing-with-automatic-song-matching |
| SongCatcher | Reconnaissance de titre (extrait, fredonner, siffler) ; moteur ACRCloud au départ | déc. 2017 (Android), iOS juil. 2019 | « 53 M de titres reconnus » (TechRadar) | https://newsroom-deezer.com/2019/07/deezers-song-recognition-feature-now-available-on-ios/ ; https://techradar.com/news/deezers-shazam-like-songcatcher-heads-to-android-recognizes-53-million-songs |
| Deezer Club (France, puis Brésil) | Abonnement-expériences : places de concert, rencontres, écoutes d'albums, concours de remix ; réservé aux abonnés payants | « Purple Club » 15 mai 2024 ; Brésil 26 août 2026 | 275 concours en France en 2025 ; onglet : 4,9 M de visiteurs uniques/mois | https://newsroom-deezer.com/2024/05/deezer-launches-purple-club-in-france-and-invites-fans-to-live-the-music-through-unforgettable-moments/ ; https://www.cbnews.fr/node/102721 |
| Remix Lab | Remix dans l'app (accélération, reverb, changement de style), accord de l'artiste, sans IA générative, écoutes créditées à l'original | 24 juin 2026, France | aucun ; « 30 % des morceaux partagés sur TikTok sont déjà modifiés » | https://newsroom-deezer.com/2026/06/remix-lab-deezer-fan-remix-feature/ |
| Android TV refondue | Flow, mixes, playlists 100 % artiste, paroles mot à mot, HiFi | 15 janv. 2026 | aucun | https://newsroom-deezer.com/2026/01/deezer-delivers-reimagined-music-experience-on-android-tv/ |
| Étiquetage IA | Détection et étiquette des titres 100 % IA, retrait des recommandations | juin 2025 | 10 % des dépôts quotidiens (janv. 2025) à 28 % (sept. 2025), 39 % (janv. 2026), 44 % (avril 2026), ~90 000/jour, >50 % en pointe (annonce oct. 2026) ; 1 à 3 % des écoutes ; jusqu'à 85 % frauduleuses | https://techcrunch.com/2025/06/20/deezer-starts-labeling-ai-generated-music-to-tackle-streaming-fraud ; https://newsroom-deezer.com/2025/09/28-fully-ai-generated-music/ ; https://newsroom-deezer.com/2026/10/deezer-ai-music-toggle/ |
| Filtre IA (interrupteur dans la recherche) | Exclut des résultats de recherche les titres, albums, artistes 100 % IA | annoncé 13 oct. 2026, déploiement mondial avant fin 2026 | 42 M de titres exclus (janv. 2025 - août 2026) ; Deezer/Ipsos nov. 2025 : 45 % veulent filtrer, 97 % ne distinguent pas l'IA à l'aveugle | https://newsroom-deezer.com/2026/10/deezer-ai-music-toggle/ |

## 2. Annonces et stratégie 2025-2026
- Résultats 2025 : premier résultat net positif de l'histoire ; 8,5 M€ de bénéfice net, 534 M€ de chiffre d'affaires ; 9,1 M d'abonnés au 31 déc. 2025. https://deezer-investors.com/ ; https://fr.billboard.com/?p=6531
- T3 2026 (27 oct. 2026) : 133,8 M€ de chiffre d'affaires (+1,8 %), segment Direct +7 % ; abonnés totaux 8,7 M ; abonnés via partenaires -17 % ; perspectives 2026 relevées. https://www.optionfinance.fr/info-financiere-en-continu/d/2026-10-27-deezer-monte-le-son-apres-un-troisieme-trimestre-en-croissance.html ; https://www.musicbusinessworldwide.com/deezer-raises-2026-outlook-as-q3-revenues-grow-1-8-yoy-to-149-5m-but-total-subscribers-fall-to-8-7m/ (chiffres croisés, communiqué officiel non lu [?])
- Quatre piliers déclarés : grands marchés payants, croissance par partenariats (France, Brésil), différenciation par l'innovation (étiquetage IA), excellence opérationnelle. https://deezer-investors.com/
- Alexis Lanternier (PDG) : quatre leviers (algorithme, appli, design, musique) ; la personnalisation algorithmique est « bien travaillée », la suite est la customisation ; cible Gen Z (40 % des utilisateurs du streaming selon lui). https://fr.billboard.com/alexis-lanternier-payer-ce-prix-pour-acceder-a-toute-la-musique-du-monde-revient-a-la-sous-estimer/ (via résumé de recherche, article non lu en entier [?])
- Ligne éditoriale visible : contrôle utilisateur (Flow Tuner, filtre IA), anti-IA générative, expériences artistes (Club, Remix Lab). Voir newsroom : https://newsroom-deezer.com/2025
- Deezer for Business : regroupe B2B et distribution en 2026, vend sa détection d'IA aux acteurs de l'industrie. https://www.musicinafrica.net/node/385981

## 3. Deezer Research (RecSys, ISMIR et autres)
Liste complète : https://research.deezer.com/domains/RECSYS.html (aucune publication 2026 listée). Idées déduites des titres sauf mention.
- JAM, Just Ask for Music, RecSys 2025 : recommandation en langage naturel, requêtes comme translations vectorielles (type TransE), multimodal, léger (sans LLM lourd) ; dataset JAMSessions, >100 000 triplets utilisateur-requête-titre. https://arxiv.org/abs/2507.15826
- Biases in LLM-Generated Musical Taste Profiles, RecSys 2025. https://research.deezer.com/publication/2025/09/07/recsys-sguerra.html
- Beyond the past : audio + modèle de mémoire humaine pour la recommandation séquentielle, RecSys 2025. https://research.deezer.com/publication/2025/09/07/recsys-tran.html
- Text2Playlist, ECIR 2025 (industry) : LLM + extraction de requête + métadonnées + recommandeur Deezer. https://research.deezer.com/publication/2025/04/10/ecir-mdelcluze.html
- Familiarizing with Music : schémas de découverte selon le besoin, UMAP 2025. https://research.deezer.com/publication/2025/06/16/umap-moscati.html
- Genre trajectories (pathlets), UMAP 2025 ; incertitude des retours implicites, UMAP 2025. https://research.deezer.com/publication/2025/06/16/umap-marey.html
- Transformers Meet ACT-R : sessions d'écoute avec répétitions, RecSys 2024. https://research.deezer.com/publication/2024/11/08/recsys-tran.html
- Modeling Activity-Driven Music Listening with PACE, CHIIR 2024 ; Let's Get It Started : nouveautés, ECIR 2024. https://research.deezer.com/publication/2024/03/10/CHIIR-marey.html
- Flow Moods: Recommending Music by Moods on Deezer, RecSys 2022. https://research.deezer.com/publication/2022/07/01/recsys-gsalhagalvan.html
- Reddit2Deezer, jeu de données de recommandation conversationnelle (190 000 paires fil-commentaire liées à l'API Deezer) [?]. https://www.themoonlight.io/fr/review/reddit2deezer-a-scalable-dataset-for-real-world-grounded-conversational-music-recommendation
- ISMIR 2025 : Double Entendre, détection audio de paroles générées par IA. https://research.deezer.com/members/eepure.html

## 4. Gradium
- Société parisienne, issue de Kyutai (fondateurs dont Neil Zeghidour, Alexandre Défossez, Laurent Mazaré, Olivier Teboul), fondée sept. 2025, levée de 70 M$ (60 M€) en déc. 2025 (Eurazeo, FirstMark ; Niel, Schmidt). https://www.maddyness.com/2025/12/02/gradium-premier-spin-off-de-kyutai-leve-60-millions-deuros-pour-devenir-une-reference-mondiale-de-lia-vocale/ ; https://firstmark.com/story/ai-voice-startup-gradium-nabs-70m-seed/
- Produits : TTS en streaming (horodatage par mot, clonage), STT en streaming sur WebSocket (fin de tour sémantique, mots-clés), traduction en direct, clonage ~10 s, Voice Design (voix depuis une description), Phonon (TTS open-weight sur appareil), Gradbot (framework d'agent vocal, Rust). https://gradium.ai/llm-info
- Langues TTS : anglais, français, allemand, espagnol, portugais ; STT : auto-détection avec `any`. https://docs.gradium.ai/guides/introduction
- Latence : ~50 ms au premier son (donnée Gradium, 1er oct. 2026), P50 53 ms (classement Coval) ; la doc parle de <300 ms au premier jeton. Écart à vérifier au premier appel. https://gradium.ai/llm-info ; https://docs.gradium.ai/guides/introduction
- >1 400 voix, 28 accents. https://gradium.ai/llm-info
- Tarifs : Free 0 $ (20k crédits/mois, TTS+STT+Voice Design) ; XS 8 $/mois annuel (180k) ; S 33 $ (1 M) ; TTS 1 crédit/caractère (~45 000 caractères ≈ 1 h) ; STT 2 crédits/s ; Free = 2 requêtes TTS et 3 STT simultanées. https://gradium.ai/pricing
- Code : `pip install gradium` (Python 3.10+) ; `GradiumClient(api_key=...)` puis `client.tts(setup={"voice_id":..., "output_format":"wav"}, text=...)` ; clé aussi via `GRADIUM_API_KEY`. https://docs.gradium.ai/guides/installation.md
- Transports : WebSocket (latence minimale, multiplexage) ou REST POST (conseillé pour débuter) ; formats de sortie PCM, WAV, Opus, ulaw/alaw ; navigateur : jetons courts, pas la clé. Authentification HTTP et URL des endpoints non lues [?]. https://docs.gradium.ai/guides/text-to-speech-overview.md ; https://docs.gradium.ai/guides/browser-websockets.md
- Intégrations : Pipecat, LiveKit, Vapi. Index doc : https://docs.gradium.ai/llms.txt
- Hackathon voix précédent avec Gradium : « Iterate Voice AI Paris Hack » (Unaite parmi les organisateurs), 3 000 $ de prix principal, 14 déc. (année non indiquée, probablement 2025 [?]). https://luma.com/yy7wj9k4

## 5. API publique et SDK Deezer
- developers.deezer.com : les pages `/api`, `/sdk` ne rendent que la navigation sans le texte (rendu JavaScript) [bloqué]. Faits ci-dessous venus des « guidelines » et d'un appel réel.
- Accès aux données complet ; audio : « no audio streaming available except 30s extracts » pour l'API seule. https://developers.deezer.com/guidelines
- Titre complet illimité seulement pour abonnés Premium/HiFi/Family via API et plugins ; non connecté ou gratuit : extrait de 30 s. Mixes : 30 s via l'API pour tous, titre complet dans les plugins. https://developers.deezer.com/guidelines
- Plugins web et SDK JavaScript pour le web ; SDK natifs iOS et Android pour les apps mobiles. https://developers.deezer.com/guidelines
- Interdits : exposer les URL de titres complets à l'utilisateur, stocker de l'audio hors ligne. https://developers.deezer.com/guidelines
- Appel vérifié `GET https://api.deezer.com/track/3135556` (sans authentification) : champs `preview` (MP3 de 30 s, URL signée), `duration`, `rank`, `bpm` (0 = absent), `gain`, `isrc`, `album`, `contributors`, `available_countries`. https://api.deezer.com/track/3135556
- Limite de débit : 50 requêtes / 5 s selon des bibliothèques tierces, non officielle [?]. https://zaosoula.github.io/deezer-public-api/getting-started/quality-assurance
- OAuth (permissions utilisateur) : non lu [bloqué] ; FAQ développeurs derrière une redirection de connexion [bloqué]. https://developers.deezer.com/api/oauth
- GraphQL : aucune API GraphQL publique documentée trouvée ; un client Python non officiel vise l'API interne « Pipe ». À demander aux organisateurs. https://pypi.org/project/deezer-python-gql/
- Datasets publics de Deezer Research (Zenodo) : écoute et musique locale https://zenodo.org/records/13309698 ; JAMSessions (voir §3).

## 6. Unaite
- « Première et unique fédération d'IA en France » : clubs IA de Polytechnique, CentraleSupélec, Télécom Paris, Ponts, Dauphine-PSL, ESSEC ; sommets, hackathons, forums ; conférence inaugurale un 2 déc. (année non indiquée). https://luma.com/rje0m487
- Hackathons connus : Hack Voodoo × Unaite × Anthropic (25-26 avril 2026, Paris, 3 par équipe, jeu jouable dans le navigateur, 4 500 € de prix, critères non publiés) https://luma.com/p6ee72sy ; Agents Hackathon avec Hugging Face et Anthropic (15 juin, 8 h) https://luma.com/qpimrbx3 ; Paris Builds (36 h, YC) https://luma.com/8ucy347o ; Robotics avec GOSIM, Station F, 48 h https://luma.com/11cjioey.
- Projets gagnants : aucun nom publié sur ces pages ; critères détaillés introuvables [?]. À chercher sur LinkedIn et X d'Unaite.

## Ce que Deezer couvre déjà
- Mix infini personnalisé (Flow), filtré par 6 moods et par genres, avec réglage de la découverte et contrôle fin des genres (Flow Tuner).
- Playlist par texte libre (Playlist with AI, bêta depuis 2024) et recherche en langage naturel étudiée en recherche (JAM).
- Écoute à plusieurs : Shaker (playlist de groupe jusqu'à 70 titres, multi-plateformes), partage universel, TikTok.
- Statistiques perso mensuelles et annuelles ; personnalisation visuelle des playlists ; import depuis d'autres services.
- Identification de titres (fredonner, siffler) ; SongCatcher.
- Découverte guidée par le fan : concours, Club, Remix Lab (France).
- Étiquetage, exclusion des recommandations et filtre de recherche pour la musique 100 % IA.

## Trous visibles
- Aucune voix : pas d'assistant vocal ni de conversation trouvés chez Deezer en 2025-2026 ; Gradium couvre ce vide. Recherches web limitées, absence non prouvée [?].
- Aucune fonction de « moment de la journée » ou de contexte (heure, lieu, activité) trouvée ; les moods sont choisis à la main.
- Le Flow n'explique pas pourquoi un titre est proposé hors du commentaire « pas de black box » ; pas d'explication par titre trouvée [?].
- L'écoute à plusieurs se fait en construisant une playlist (Shaker) ; pas de lecture synchronisée ni de mix en direct entre personnes trouvé [?].
- Remix Lab et Club limités à la France et aux abonnés payants ; Playlist with AI en bêta partielle.
- Pas de chiffres d'usage publiés sur Flow Tuner, Shaker, Remix Lab, Playlist with AI.
- Lecture de titres complets via l'API impossible hors Premium connecté : une démo repose sur des extraits de 30 s pour la plupart des juges.
