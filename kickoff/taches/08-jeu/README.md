# 08 · Le jeu du « pourquoi ce son ? »

**Rôle** : bonus, pour la finale de 6 min · **Qui** : Nicolas · **Ticket** : #8 · **Dossiers** : `track1/src/game/`, `track1/public/game/` · **Durée estimée** : 4 h, après `collectif`

## Ce que ça fait marcher

Dans la salle de la playlist entre amis, chacun justifie son choix. L'animateur donne la main à quelqu'un, qui choisit un titre. Les autres devinent pourquoi (un souvenir, une personne, un moment), le choisisseur répond à la voix, les points tombent, et le titre entre dans la playlist avec sa note vocale. L'animateur passe ensuite la parole à celui qui a le moins parlé.

## Coutures

- Se branche sur la salle de `collectif` : `game:turn { who }`, `game:guess { choice }`, `game:reveal { answer, points }`.
- `voice.say()` pour l'animateur (tâche `voix`), MediaRecorder pour la réponse du choisisseur.

## Ce que l'équipe a déjà

- Maquette 7 (jeu de groupe sur quatre téléphones) : fiche [`kickoff/maquettes.md`](../../maquettes.md), vidéo `07-jeu-groupe.mp4` dans la release `maquettes-video`, code dans `kickoff/maquettes/remotion/src/demos/Demo7.tsx` (écrans des téléphones, animateur, points).
- Maquette 5 (notes vocales entre les titres) : la réponse enregistrée devient une note qui passe avant le titre.

## Open source et documentation

- Même pile que `collectif` : [ws](https://github.com/websockets/ws), [node-qrcode](https://github.com/soldair/node-qrcode).
- Voix de l'animateur : Gradium, ou [Piper](https://github.com/OHF-Voice/piper1-gpl) en local si les crédits manquent.
- Le temps de parole de chacun peut venir de la transcription (durée des segments par personne).

## Plan d'attaque

1. Une banque de 5 consignes (« Le bac », « Une personne », « Un été »…).
2. Un tour de jeu complet avec joueurs simulés sur l'écran de démo, réponses figées (le jury n'agit pas).
3. Voix de l'animateur et note vocale.
4. Seulement si les tâches cœur sont vertes samedi 22 h.
