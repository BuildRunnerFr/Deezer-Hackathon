<div align="center">

# Parle à Deezer

**Un agent dans l'appli Deezer : on lui parle, on lui fredonne un air, et il agit sur la page où l'on est.**

Hackathon Deezer × Unaite · 28-29 novembre 2026 · équipe Double track

https://github.com/user-attachments/assets/e6750b73-f5d1-44bd-ac33-b4b7dbedf1d1

[Installer et lancer](INSTALLATION.md) · [Le track 2](track2/README.md)

</div>

## En deux mots

Derrière un bouton rond, en bas à droite de l'appli, vit un agent vocal. Il comprend ce qu'on lui dit, répond à voix haute et pilote l'appli : il retrouve un titre fredonné, compose une playlist, présente un artiste, mélange les goûts d'un groupe.

Tout se passe sur une carte, **la galaxie** : chaque pochette est un artiste, et deux artistes qui se ressemblent à l'écoute sont voisins. Un son trouvé y naît comme une étoile ; une playlist y devient un chemin.

## Ce qu'on peut faire

<table>
  <tr>
    <td width="50%" valign="top">
      <img src="docs/images/agent.jpg" alt="La carte d'écoute de l'agent, ouverte en bas à droite de l'accueil">
      <b>Fredonner un air</b><br>
      « C'est quoi cette musique déjà ? » On fredonne quelques secondes, l'agent propose le titre reconnu et d'autres pistes.
    </td>
    <td width="50%" valign="top">
      <img src="docs/images/voyage.jpg" alt="Un voyage de Paris à São Paulo tracé sur la galaxie, avec sa playlist">
      <b>Demander un voyage</b><br>
      « Je pars de Paris, je rejoins mes potes à São Paulo. » L'agent trace un chemin sur la galaxie, de proche en proche, et en fait une playlist.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/fiche.jpg" alt="La fiche d'un artiste, avec ses sources">
      <b>Demander « C'est qui ? »</b><br>
      La fiche de l'artiste qui joue, lue à voix haute, avec ses sources (Wikidata, Wikipédia, MusicBrainz) et la raison de sa présence dans le voyage.
    </td>
    <td valign="top">
      <img src="docs/images/soiree.jpg" alt="La soirée : trois sons posés, un mix calculé pour tout le groupe">
      <b>Écouter à plusieurs</b><br>
      Chacun pose un son ou ajoute un mot (« piano », « cuivres ») : le mix se recompose pour plaire à tout le monde, et dit à qui chaque titre doit le plus.
    </td>
  </tr>
  <tr>
    <td valign="top">
      <img src="docs/images/galaxie.jpg" alt="Ma galaxie : la carte des artistes, rangés par genres">
      <b>Explorer sa galaxie</b><br>
      La carte de ses écoutes, ses pépites peu connues, et « Mon récap 2026 », une story de 30 secondes.
    </td>
    <td valign="top">
      <b>Et aussi</b><br><br>
      • Une playlist qui suit une humeur : « pas trop dans le mood, mais dans une heure à fond pour le sport ».<br><br>
      • Un jeu entre amis, « Pourquoi ce son ? ».<br><br>
      • Des extraits de 30 secondes. Les titres en entier sont une option : compte Deezer Premium, lecteur Deezer installé et adresse <code>/socle/?complet=1</code>.
    </td>
  </tr>
</table>

## Comment ça marche

```mermaid
flowchart LR
  micro(["Micro"]) --> ecoute["Transcription<br>Gradium"]
  ecoute --> cerveau{"Comprendre<br>la demande"}
  cerveau -->|"un air"| hum["Fredonnement<br>ACRCloud, hum2song, paroles"]
  cerveau -->|"un voyage"| plan["Planificateur<br>chemin sur la galaxie"]
  cerveau -->|"qui chante ?"| fiche["Fiche artiste<br>Deezer, Wikidata, Wikipédia"]
  cerveau -->|"à plusieurs"| mix["Mix du groupe<br>ressemblance à l'écoute"]
  hum --> appli["Réplique de l'appli Deezer<br>galaxie, lecteur, playlists"]
  plan --> appli
  fiche --> appli
  mix --> appli
  appli --> voix(["Voix Gradium"])
```

- **Comprendre.** Les phrases courantes sont reconnues par une grammaire locale, sans modèle. Le reste passe par Gemini, avec un modèle de secours si Gemini ne répond pas.
- **Retrouver un air.** Trois moteurs se complètent : ACRCloud, le modèle ouvert hum2song (comparé à un index de titres) et les paroles quand on les chante. L'agent ne dit « trouvé » que si le score est net ; sinon il propose « peut-être ».
- **Tracer un voyage.** La galaxie est un graphe d'artistes reliés par ressemblance. Le planificateur y cherche un chemin entre le départ et l'arrivée, garde une place à chaque escale demandée, et glisse des artistes peu connus dont il vérifie qu'ils existent vraiment.
- **Parler.** La voix et la transcription viennent de Gradium. La musique passe par le lecteur officiel de Deezer.

Les réponses sont calculées au moment de la demande. Quelques contenus sont écrits d'avance : 101 fiches d'artistes relues à la main, des goûts d'exemple quand personne n'est connecté, et les adversaires simulés du jeu.

## Ce qu'il y a dans le dépôt

| Dossier | Contenu |
|---|---|
| [`track1/`](track1/) | L'application. Un serveur Node en TypeScript (`src/`) et les pages (`public/`). |
| `track1/src/voice` · `fiche` | La voix, la compréhension des demandes, les fiches d'artistes. |
| `track1/src/hum` | Le fredonnement. |
| `track1/src/plan` · `map` | Le planificateur de voyage et la galaxie. |
| `track1/src/room` · `mood` · `game` | La soirée à plusieurs, les playlists d'humeur, le jeu. |
| `track1/src/socle` | La réplique de l'appli Deezer où tout se branche. |
| [`track2/`](track2/) | Le second sujet du hackathon : compléter des playlists (voir plus bas). |
| [`docs/`](docs/) | La vidéo, les captures, le mode d'emploi de l'équipe. |
| [`brand/`](brand/) | Le kit d'interface : couleurs, logos et composants repris par les pages. |
| `kickoff/` · `reports/` · `demo/` | Le cadrage, les rapports de recherche et le script de démo. |
| `tools/` · `.claude/` | Le cadre de travail des agents de code : tickets, garde-fous, vérification. |

## Lancer l'appli

Il faut Node.js 22.18 ou plus, [uv](https://docs.astral.sh/uv/) et Chrome.

```sh
git clone https://github.com/BuildRunnerFr/Deezer-Hackathon.git
cd Deezer-Hackathon
node tools/preparer.mjs      # crée track1/.env (à remplir) et installe les dépendances
cd track1 && npm start       # puis ouvrir http://localhost:3000/socle/
```

L'appli a besoin de clés (Deezer, Gradium, Gemini, ACRCloud) et de données à reconstruire sur sa machine : compter 30 à 45 minutes la première fois. Tout est décrit pas à pas dans [`INSTALLATION.md`](INSTALLATION.md). Les identifiants et le lecteur Deezer, ainsi que le jeu de données, étaient réservés aux participants du hackathon (28 et 29 novembre 2026). Sans eux, la galaxie peut se reconstruire avec l'API publique de Deezer, mais pas les playlists d'humeur ni la recherche par paroles.

## Le track 2

L'équipe a aussi traité le second sujet, « Data catalogue » : proposer les 50 morceaux qui suivent le début d'une playlist. Score de **0,210** au classement public, contre 0,036 pour la référence des organisateurs. La méthode et les résultats sont dans [`track2/README.md`](track2/README.md), et le dépôt remis au jury est [`adembnn/Deezer-T2`](https://github.com/adembnn/Deezer-T2).

## L'équipe

Titouan Destors (ESSEC) · Nicolas Grimaldi (HEC Paris · ENSAE) · Ethan Blombou (IMT Atlantique) · Adem Banni (ESSEC)

## Crédits et limites

- Prototype de hackathon, construit en un week-end. Il n'est pas affilié à Deezer ; la marque et l'interface Deezer appartiennent à Deezer.
- `track1/` part du kit de démarrage officiel du hackathon (`PaulCailly/unaite-deezer-sample-typescript`, licence MIT, voir [`track1/LICENSE`](track1/LICENSE)). Le SDK et les services Deezer restent soumis à leurs propres conditions.
- Le jeu de données du hackathon n'est pas dans ce dépôt : il est réservé au hackathon.
- hum2song est un modèle ouvert de [luigir5](https://huggingface.co/luigir5/hum2song), licence CC BY 4.0.
- 16 des 17 skills de `.claude/skills/` viennent de [mattpocock/skills](https://github.com/mattpocock/skills) 1.3.1, licence MIT (voir [`LICENSE-mattpocock.txt`](.claude/skills/LICENSE-mattpocock.txt)). `creatif-anti-slop` n'en vient pas.
