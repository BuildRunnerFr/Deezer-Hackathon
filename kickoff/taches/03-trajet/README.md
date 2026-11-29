# 03 · Le planificateur de trajet

**Rôle** : cœur · **Étapes** : 2, 3 · **Dossier de code** : `track1/src/plan/` · **Durée estimée** : 5 h

## Ce que ça fait marcher

On donne un départ, des escales et une arrivée, en genres (« Paris », « drill UK », « samba ») ou en artistes. Le planificateur renvoie une playlist qui traverse la carte, glisse un artiste peu connu, et dit pourquoi chaque titre est là avec des faits vrais.

## Coutures

- `plan({ from, via: [], to, minutes?, avoid?: [] })` → `{ tracks: [{ id, artistId, title, why }], artistIds: [] }`.
- `from`, `via` et `to` acceptent un identifiant d'artiste ou le nom d'une zone. Une zone se résout en un artiste représentatif (centre du quartier sur la carte, ou le plus suivi).
- `why(trackId)` → une phrase construite sur des faits : lien du graphe, nombre de fans, proximité d'embeddings.

## Ce que l'équipe a déjà

- Fiche : [`kickoff/maquettes.md`](../../maquettes.md), maquettes 3 (Flow et « pourquoi »), 4 (trajet avec escale) et 8 (démo finale).
- `kickoff/maquettes/remotion/scripts/path.mjs` : Dijkstra, coût = distance sur la carte + pénalité `H` par saut, artistes à éviter. `H = 200` évite les détours par la pop des années 80.
- `scripts/plan-final.mjs` : recherche d'escales qui maximise un score (ici « cuivres » par CLAP) sans couper le titre en cours. `scripts/plan-demo3.mjs` : suivre une courbe d'énergie.
- **L'artiste underground** : la carte garde le nombre de fans de chaque artiste. Remplacer une étape par un voisin direct peu suivi (par exemple moins de 50 000 fans), voisin de deux étapes du trajet.
- **Le « pourquoi »** : « X est un voisin direct de Y, que tu as écouté il y a 7 min » marche bien. Le LLM reformule, il n'invente jamais un fait.

## Open source et documentation

- [graphology-shortest-path](https://github.com/graphology/graphology) (Dijkstra, A*) ou [ngraph.path](https://github.com/anvaka/ngraph.path) (A* rapide), si on ne garde pas `path.mjs`.
- Le dataset du hackathon a des embeddings de titres : ils peuvent départager les titres d'un artiste ou pondérer les étapes (voir `track2/` et `GLOSSARY.md`).
- L'API GraphQL Deezer pour le titre phare et les métadonnées (bac à sable dans `track1/`).
- Papiers Deezer Research : Text2Playlist (arXiv 2501.05894) cite la version conversationnelle comme travail futur, Reddit2Deezer (arXiv 2605.09120) fait de la recommandation conversationnelle.

## Plan d'attaque

1. Charger la carte de `data/` côté serveur, construire le graphe.
2. `plan()` avec escales, réponses figées pour le trajet du pitch d'abord.
3. Choix du titre par artiste (titre phare, puis embeddings).
4. L'artiste peu connu et la phrase « pourquoi ».
