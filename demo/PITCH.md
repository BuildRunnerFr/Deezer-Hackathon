# Version de démo du pitch (référence pour toutes les sessions)

Demande de Nicolas, 29 nov. à 9 h 05 : « on va commencer à hardcoder les étapes de notre démo pour que ça se passe bien ». La version de démo est connue des agents, mais elle ne change rien à l'interface : aucun badge, aucun texte, et une adresse qui ne diffère de la vraie appli que d'une lettre. Les autres onglets restent la vraie appli, pour les manipulations réelles et le public.
Sources : commentaires de NgrimaldiN sur le ticket #10 (9 h 05, convention corrigée à 9 h 20, adresse propre à 10 h 12) et ticket #35 (second port de Titouan). Le déroulé à jouer est dans `demo/SCRIPT.md`, ce fichier dit ce qui est vrai et ce qui est préparé. On le met à jour dans la minute qui suit chaque décision ou chaque fusion.

## La convention

- **Serveur du pitch** : `DEMO_PITCH=1 npm start` dans `track1/`, sur `http://localhost:3000`. Il sert à la fois la démo et la vraie appli.
- **L'adresse dit le mode** (10 h 12, `20d5d90`) : la démo est à `http://localhost:3000/socIe/` (un i majuscule à la place du l : à l'écran, la même adresse), la vraie appli à `http://localhost:3000/socle/`. Rien n'est gardé dans l'onglet : un onglet rechargé ou dupliqué garde le mode de son adresse.
- **Page** : `dz.demo` est vrai seulement à `/socIe/`, et seulement si le serveur a `DEMO_PITCH=1`. Rien ne s'affiche.
- **Serveur** : `isDemoRequest(env, req)` dans `track1/src/socle/demo.ts`, vrai si `DEMO_PITCH=1` **et** si la requête vient de la page de démo (en-tête `X-Pitch: 1` posé par le socle sur ses `fetch`, ou paramètre `pitch=1` pour ce qui ne passe pas par `fetch` : audio, EventSource). Ne jamais lire `env.DEMO_PITCH` seul : la vraie appli serait figée aussi.
- **Seul le fredonnement dépend du drapeau.** La fiche personnalisée, le trajet figé et le mix figé sont du contenu préparé pour des entrées précises : le serveur du pitch les sert à `/socIe/` comme à `/socle/`.

## Les onglets sur le poste du pitch

| Adresse | Ce que c'est | Serveur |
|---|---|---|
| `http://localhost:3000/socIe/` | La démo du pitch : le fredonnement rend toujours Menina de Vermelho, le contenu préparé est servi. | `DEMO_PITCH=1 npm start` |
| `http://localhost:3000/socle/` | La vraie appli, sur le même serveur : fredonnement réel, mais le contenu préparé (trajet figé, fiche, mix figés) reste servi pour les entrées exactes de la démo. | le même |
| `http://localhost:3001/socle/` | La vraie appli sans rien de figé (#35, Titouan) : un voyage vers São Paulo y est recalculé, la soirée calculée en direct. Titres en extraits de 30 s (la connexion Deezer n'est déclarée que pour le port 3000). Micro à autoriser pour cette adresse aussi. | `sh track1/scripts/vraie-appli.sh`, second terminal : seconde copie de travail de main, `data/` sans `trajet-demo.json`, `plans-figes.json` ni `room/mix-figes.json` |

## Le fil, étape par étape

État : **fait** (dans `main`), **en cours** (un lot y travaille, pas encore fusionné), **à décider par Nicolas**.

| N | Étape | Ce qui est vrai | Ce qui est préparé | Drapeau | Lot | État |
|---|---|---|---|---|---|---|
| 1 | Fredonnement au vrai micro | Le micro écoute pour de vrai, la carte d'écoute et la fiche du son sont les vraies. | À `/socIe/`, un air d'au moins 2 s rend toujours Menina de Vermelho (MC Menor JP), présenté comme trouvé (« Trouvé en fredonnant »), jamais « Peut-être ». | **oui**, le seul | fredonnement #13 (Titouan) | fait (`d80b3a7`, règle des 2 s en `b49e378`) |
| 2 | Phrase du voyage | La phrase est écoutée et comprise pour de vrai, la voix répond de façon cohérente. Le tracé sur la galaxie est le vrai. | La playlist de la phrase de São Paulo. Aujourd'hui `data/trajet-demo.json`, 31 titres de Koba LaD à Menina de Vermelho, Gina García au titre 27 ; elle va devenir la playlist d'Ethan, peaufinée. La pochette de la playlist devient celle de Menina de Vermelho. | non | trajet #11 (Nicolas) | playlist actuelle : fait ; playlist d'Ethan peaufinée et pochette de Menina : en cours (vers 10 h 50) |
| 3 | L'artiste underground | On clique sa ligne dans l'aperçu (son titre joue) et on demande à l'agent qui c'est ; la question est vraiment comprise et la voix Gradium lit la fiche. | La phrase de la fiche sur la place de l'artiste dans ce voyage, tirée du trajet en place. Pour Gina García : « Dans ton voyage, c'est la découverte de l'escale samba, à 4 titres de l'arrivée à São Paulo. » | non | voix #15 (Ethan) | fait (`444eb04`) ; l'artiste : Gina García, présente dans les deux trajets |
| 4 | Playlist collaborative | Le bouton « Inviter des amis », la soirée, les ajouts et la recomposition du mix sont les vrais. | Menina de Vermelho est déjà posée dans le premier emplacement du mix. Pour les sons ajoutés et le mot exacts de la démo, le mix est figé (`data/room/mix-figes.json`), pour que son premier titre ait du sens à chaque fois. | non | collectif #7 (Nicolas) | mélanges figés : fait (`be33b1e`, `bcc3132`) ; Menina au premier emplacement : en cours ; les sons ajoutés et le mot (sans doute « piano ») : **à décider par Nicolas** |
| 5 | Ma galaxie | Tout : la carte aux goûts, les onglets « Tout · Pépites · Mes artistes ». | Rien. Passe de propreté seulement. | non | carte #6 (Nicolas) | fait |
| 6 | Le récap pour finir | Tout : la carte devient une planète, puis le récap se joue en pleine page avec le son. « Partager en story » ouvre le cadre de téléphone. | Rien. Les détails techniques (SDK, GraphQL, dataset, voix Gradium) se disent à l'oral juste avant. | non | story (Nicolas) | fait (récap par défaut depuis `8983dbc`) |

## Calendrier

Dernière fusion voix 11 h 15, dernier rejeu 11 h 30, plus aucune fusion après 11 h 45. Projets figés à 12 h.

## Le filet et le rejeu

`demo/parcours.json` compte quatorze étapes, jouées à chaque fusion sur la vitrine du K8 (serveur en `DEMO_PITCH=1`) :
- 1 à 11 : la vraie appli à `/socle/`, dans l'ancien ordre. C'est le filet, on n'y touche pas ;
- 12 : la page de démo à `/socIe/` (dz.demo vrai, faux à `/socle/`, aucun mot « démo » ni « pitch » à l'écran) ;
- 13 : le fredonnement de la démo (3 s d'air, Menina de Vermelho, « Trouvé en fredonnant ») ;
- 14 : la fiche de la démo (clic sur la ligne de Gina García, « C'est qui ? », la fiche contient « Dans ton voyage »).

À ajouter quand les lots auront fusionné : le voyage figé (la playlist d'Ethan peaufinée, pochette de Menina) et le mix (Menina au premier emplacement, ajouts et mot choisis, premier titre attendu).
