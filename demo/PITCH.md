# Version de démo du pitch (référence pour toutes les sessions)

Demande de Nicolas, 29 nov. à 9 h 05 : « on va commencer à hardcoder les étapes de notre démo pour que ça se passe bien ». La version de démo est connue des agents, mais elle ne change rien à l'interface : aucun badge, aucun texte, rien dans l'adresse. Les autres onglets restent la vraie appli, pour les manipulations réelles et le public.
Sources : commentaires de NgrimaldiN sur le ticket #10 (9 h 05, convention corrigée à 9 h 20). Le déroulé à jouer est dans `demo/SCRIPT.md`, ce fichier dit ce qui est vrai et ce qui est préparé. On le met à jour dans la minute qui suit chaque décision ou chaque fusion.

## La convention (9 h 20)

- **Un seul serveur** : `DEMO_PITCH=1 npm start` dans `track1/`, sur `http://localhost:3000`. Plus de second serveur ni de port 3001.
- **L'onglet du pitch** s'ouvre à `http://localhost:3000/socIe/` (un i majuscule à la place du l : à l'écran, la même adresse). **La vraie appli** reste à `http://localhost:3000/socle/`. L'adresse dit le mode : un onglet rechargé ou dupliqué garde le sien. L'ancien `/socle/?pitch` mène à `/socIe/`.
- **Page** : `dz.demo` est vrai seulement dans l'onglet du pitch. Rien ne s'affiche.
- **Serveur** : `isDemoRequest(env, req)` dans `track1/src/socle/demo.ts`, vrai si `DEMO_PITCH=1` **et** si la requête vient de l'onglet du pitch (en-tête `x-pitch: 1` posé par le socle sur les `fetch`, ou paramètre `pitch=1` pour ce qui ne passe pas par `fetch`). Ne jamais lire `env.DEMO_PITCH` seul : la vraie appli des autres onglets serait figée aussi.
- **Seul le fredonnement dépend du drapeau.** La fiche personnalisée, le trajet figé et le mix figé sont du contenu préparé pour des entrées précises : ils sont servis dans les deux modes, sans drapeau.
- Le socle fusionne cette convention vers 9 h 40 (`dz.demo` est déjà dans `main` depuis `88750fd`).

## Le fil, étape par étape

État : **fait** (dans `main`), **en cours** (un lot y travaille, pas encore fusionné), **à décider par Nicolas**.

| N | Étape | Ce qui est vrai | Ce qui est préparé | Drapeau | Lot | État |
|---|---|---|---|---|---|---|
| 1 | Fredonnement au vrai micro | Le micro écoute pour de vrai, la carte d'écoute et la fiche du son sont les vraies. | Dans l'onglet du pitch, le son rendu est toujours Menina de Vermelho (MC Menor JP), présenté comme trouvé (« Trouvé en fredonnant »), jamais « Peut-être », quel que soit l'air capté. | **oui**, le seul | fredonnement #13 (Titouan) | en cours |
| 2 | Phrase du voyage | La phrase est écoutée et comprise pour de vrai, la voix répond de façon cohérente. Le tracé sur la galaxie est le vrai. | La playlist de la phrase de São Paulo : `data/trajet-demo.json`, 31 titres de Koba LaD à Menina de Vermelho, Gina García au titre 27. Une autre playlist, proposée par Ethan, est en balance. | non | trajet #11 (Nicolas) | playlist figée : fait ; playlist d'Ethan : **à décider par Nicolas** (avec Ethan) |
| 3 | L'artiste underground | On clique sa ligne dans l'aperçu (son titre joue) et on demande à l'agent qui c'est ; la question est vraiment comprise et la voix Gradium lit la fiche. | La phrase de la fiche sur la place de l'artiste dans ce voyage, lue dans le trajet en place, moins de 12 s de lecture. | non | voix #15 (Ethan) | phrase personnalisée : en cours ; l'artiste : Gina García dans les deux trajets, **à confirmer par Nicolas** (Abou Tall n'est plus nécessaire si la playlist d'Ethan est retenue) |
| 4 | Playlist collaborative | Le bouton « Inviter des amis », la soirée, les ajouts et la recomposition du mix sont les vrais. | Menina de Vermelho est déjà là à l'ouverture. Pour les sons ajoutés et le mot exacts de la démo, le mix est figé, pour que son premier titre ait du sens à chaque fois. | non | collectif #7 (Nicolas) | les sons ajoutés : **à décider par Nicolas** ; le mot (sans doute « piano ») : **à décider par Nicolas** ; mix figé : en cours |
| 5 | Ma galaxie | Tout : la carte aux goûts, les onglets « Tout · Pépites · Mes artistes ». | Rien. Passe de propreté seulement. | non | carte #6 (Nicolas) | fait |
| 6 | Le récap pour finir | Tout : la carte devient une planète, puis le récap se joue en pleine page avec le son. « Partager en story » ouvre le cadre de téléphone. | Rien. Les détails techniques (SDK, GraphQL, dataset, voix Gradium) se disent à l'oral juste avant. | non | story (Nicolas) | fait (récap par défaut depuis `8983dbc`) |

## Calendrier

Dernière fusion voix 11 h 15, dernier rejeu 11 h 30, plus aucune fusion après 11 h 45. Projets figés à 12 h.

## Le filet et le rejeu

`demo/parcours.json` (onze étapes vertes) joue la vraie appli et ne change pas pour l'instant. La vitrine du K8 passera en `DEMO_PITCH=1` : les onze étapes actuelles s'y jouent sans `?pitch`, les étapes de démo s'y joueront dans un onglet ouvert par `/socle/?pitch`. Elles seront ajoutées au signal de la session principale, une fois les modes démo fusionnés :
- fredonnement : un air rend « Trouvé en fredonnant » et Menina de Vermelho, jamais « Peut-être » ;
- voyage : 31 titres de Koba LaD à Menina, et une réponse dite ;
- artiste : clic sur sa ligne, puis « C'est qui ? » ouvre la fiche avec une phrase du texte préparé ;
- mix : Menina présente à l'ouverture, ajouts et mot choisis, premier titre attendu ;
- discrétion : aucun texte « démo » à l'écran, et un onglet à `/socle/` garde le vrai fredonnement.
