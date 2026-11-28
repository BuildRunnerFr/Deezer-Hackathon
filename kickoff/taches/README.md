# Les tâches du track 1

> **Ce découpage est repris par `docs/plan-track1.md` (28 nov., 14h), qui fait foi** : répartition des lots, tickets, coutures et décisions. Le jury n'agit pas pendant la démo : l'équipe mène tout, les amis et les joueurs sont simulés.

Le pitch de l'équipe (fredonnement, carte, découverte, playlist entre amis, jeu, story Instagram) découpé en tâches qu'un coéquipier peut s'approprier. Chaque dossier rassemble ce que l'équipe a déjà (maquettes, kit de marque, code de référence) et les dépôts open source ou API utiles. Chaque tâche deviendra un ticket « Lot » (voir `docs/equipe.md`).

## Le pitch en 4 minutes

Le pitch dure 4 min (6 min seulement en finale). Le schéma de l'équipe faisait 6 min : voici la version courte. Le jeu revient dans la version finale.

| Étape | Temps | Ce que le jury voit | Tâches |
|---|---|---|---|
| 1 | 0:00–0:30 | « Ah, c'est quoi ce son déjà ? » On fredonne, le titre est trouvé, il joue et la carte vole jusqu'à lui. | `fredonnement`, `carte` |
| 2 | 0:30–1:30 | « Une playlist qui démarre à Paris, passe par la drill UK et finit par de la samba. » Le trajet se dessine, la musique continue. | `voix`, `trajet`, `carte` |
| 3 | 1:30–2:00 | Un artiste peu connu entre dans le trajet, la voix dit pourquoi : « On t'a mis cet artiste parce que tu aimes… ». | `trajet`, `voix` |
| 4 | 2:00–3:00 | Trois amis simulés ajoutent chacun un son (une étoile chacun), la playlist se recompose pour plaire à tous. L'équipe mène, le jury n'agit pas. | `collectif` |
| 5 | 3:00–3:30 | La carte perso devient une story Instagram. | `story` |
| 6 | 3:30–4:00 | Ce qui vient de Deezer et la suite (le jeu). | `pitch` |

## Les tâches

| Dossier | Rôle | Étapes | Qui |
|---|---|---|---|
| [`01-socle-ui/`](01-socle-ui/) | Socle : la coque de l'application, le kit de marque branché, le lecteur commun | 1 à 6 | Tous (#10) |
| [`02-carte/`](02-carte/) | Cœur : la carte musicale interactive | 1, 2, 5 | Nicolas (#6) |
| [`03-trajet/`](03-trajet/) | Cœur : le planificateur (départ, escales, arrivée, « pourquoi ») | 2, 3 | Nicolas (#11, avec le cerveau de l’agent) |
| [`04-voix/`](04-voix/) | Cœur : parler à l'application (Gradium et un LLM) | 2, 3 | Ethan (#15, Gradium + fiche artiste) |
| [`05-fredonnement/`](05-fredonnement/) | Cœur : retrouver un son fredonné | 1 | Titouan (#13) |
| [`06-collectif/`](06-collectif/) | Cœur : la playlist entre amis et son mix | 4 | Nicolas |
| [`07-story/`](07-story/) | Cœur : la story Instagram | 5 | ensemble, à la fin |
| [`08-jeu/`](08-jeu/) | Bonus : le jeu du « pourquoi ce son ? » | finale | Nicolas |
| [`09-pitch/`](09-pitch/) | Fil rouge : script, mode démo hors ligne, vidéo de secours | toutes | l’équipe, hors lots |

`socle-ui` débloque les autres : à faire en premier. Les tâches bonus se coupent en premier si le temps manque.

## Les jalons

- **Samedi 17 h** : `socle-ui` fusionné. Chaque tâche montre son étape de bout en bout, avec des réponses figées.
- **Samedi 22 h** : script de démo gelé. Les tâches cœur marchent en vrai. On décide du sort du jeu.
- **Dimanche 9 h** : plus de nouvelle fonction. Mode démo hors ligne prêt.
- **Dimanche 11 h** : vidéo de secours enregistrée, trois répétitions chronométrées.
- **Dimanche 12 h** : projet figé. Rendu sur Discord avant 13 h, pitch à 14 h.

## Ressources communes

- [`kickoff/maquettes.md`](../maquettes.md) : les huit maquettes vidéo et la technique derrière chacune. Code dans [`kickoff/maquettes/remotion/`](../maquettes/remotion/), vidéos dans la release `maquettes-video`.
- [`brand/kit/`](../../brand/kit/) : couleurs, polices, composants (module titre, beat, barre de voix), format story. Toute interface le charge.
- `track1/` : le kit officiel (connexion Deezer, recherche, lecteur SDK, bac à sable GraphQL).

## À trancher en équipe

- Qui crée le compte d'essai pour le fredonnement (ACRCloud, 14 jours gratuits) ?
- Quel LLM pour comprendre les phrases, avec quelle clé ?
- Qui reste sur le track 2, et à quel temps ?
