# 04 · Parler à l'application

**Rôle** : cœur · **Étapes** : 2, 3 · **Dossier de code** : `track1/src/voice/`, `track1/public/voice/` · **Durée estimée** : 5 h

## Ce que ça fait marcher

On parle, la musique baisse, la phrase s'écrit en grand, et l'application répond à voix haute avant d'agir (trajet, explication). Un bouton maintenu sert de secours dans une salle bruyante.

## Coutures

- Le serveur fabrique un jeton Gradium à usage unique pour chaque connexion du navigateur (la clé ne quitte jamais le serveur).
- `voice.listen()` → texte transcrit, mot par mot (pour l'affichage).
- `voice.say(text)` → lecture par Gradium, avec `player.duck(true)` pendant la phrase.
- Le LLM transforme la phrase en appel d'outil : `plan({ from, via, to })`, `why(trackId)`, `add_constraint(...)`.

## Ce que l'équipe a déjà

- Fiche : [`kickoff/maquettes.md`](../../maquettes.md), section « La voix » et maquettes 2, 3 et 8. La barre de voix et la transcription mot par mot sont dans `brand/kit/` (`.dz-voice`, `.dz-transcript`).
- Les voix des maquettes viennent de Piper (local), utile en secours si Gradium tombe.
- Les phrases de la démo finale et leurs réponses sont dans `kickoff/maquettes/remotion/src/demos/Final.tsx`.

## Open source et documentation

- Gradium : [WebSocket dans le navigateur](https://docs.gradium.ai/guides/browser-websockets) (jeton court, à usage unique), [micro vers STT](https://docs.gradium.ai/guides/recipes/browser-microphone-stt) (AudioWorklet, PCM 16 bits mono, morceaux de 80 à 100 ms), [cycle de vie](https://docs.gradium.ai/guides/websocket-lifecycle). STT `wss://api.gradium.ai/api/speech/asr`, TTS `wss://api.gradium.ai/api/speech/tts`. Le plan gratuit plafonne une session TTS à 1 500 caractères.
- [gradbot](https://github.com/gradium-ai/gradbot) (MIT) : la boucle vocale complète, avec interruption, outils en JSON Schema et tout LLM compatible OpenAI.
- Secours : [Kyutai STT](https://github.com/kyutai-labs/delayed-streams-modeling) et [unmute](https://github.com/kyutai-labs/unmute) (modèles ouverts), [Piper](https://github.com/OHF-Voice/piper1-gpl) pour la synthèse locale.

## Plan d'attaque

1. Route serveur qui fabrique le jeton Gradium, micro vers STT dans le navigateur.
2. TTS d'une phrase fixe avec ducking.
3. LLM avec trois outils, réponses figées pour les phrases du pitch.
4. Bouton maintenu, puis mesure de la latence dans la salle.
