# Version de démo du pitch (référence pour toutes les sessions)

Demande de Nicolas, 29 nov. à 9 h 05 : « on va commencer à hardcoder les étapes de notre démo pour que ça se passe bien ». La version de démo est connue des agents, mais elle ne change rien à l'interface : aucun badge, aucun texte, rien dans l'adresse. À côté, des onglets ouverts sur la vraie appli servent aux manipulations réelles et au public.
Source : dernier commentaire de NgrimaldiN sur le ticket #10. Le déroulé à jouer est dans `demo/SCRIPT.md`, ce fichier dit ce qui est vrai et ce qui est figé. On le met à jour dans la minute qui suit chaque décision ou chaque fusion d'un mode démo.

## La convention

- **Serveur** : `DEMO_PITCH=1` dans l'environnement active la version de démo. Variable absente : comportement actuel, strictement inchangé. Les lots serveur lisent `env.DEMO_PITCH === '1'`.
- **Page** : le socle expose `dz.demo` (vrai ou faux). Les lots de la page le lisent, rien ne s'affiche.
- **Poste du pitch** : deux serveurs. La démo sur `http://localhost:3000` avec `DEMO_PITCH=1`, la vraie appli sur `http://localhost:3001` sans la variable. Micro autorisé pour les deux adresses dans Chrome.
- **Rien n'est figé hors démo** : un lot qui fige une réponse le fait seulement sous `DEMO_PITCH=1`, et le prouve par un test qui vérifie aussi le comportement sans la variable.

## Le fil, étape par étape

État : **fait** (dans `main`), **en cours** (un lot y travaille, pas encore fusionné), **à décider par Nicolas**.

| N | Étape | Ce qui est vrai | Ce qui est figé en démo | Lot | État |
|---|---|---|---|---|---|
| 1 | Fredonnement au vrai micro | Le micro écoute pour de vrai, la carte d'écoute et la fiche du son sont les vraies. | Le son rendu est toujours Menina de Vermelho (MC Menor JP), présenté comme trouvé (« Trouvé en fredonnant »), jamais « Peut-être ». Forme proposée : un air réellement capté de quelques secondes rend ce titre quand `DEMO_PITCH=1`. | fredonnement #13 (Titouan) | en cours |
| 2 | Phrase du voyage | La phrase est écoutée et comprise pour de vrai, la voix répond de façon cohérente. Le tracé sur la galaxie est le vrai. | La playlist : `data/trajet-demo.json`, 31 titres de Koba LaD à Menina de Vermelho, Gina García au titre 27 et Abou Tall au titre 6. Nicolas peut encore la retoucher. | trajet #11 (Nicolas) | playlist figée : fait ; mode `DEMO_PITCH` : en cours |
| 3 | L'artiste underground | On clique sur l'artiste peu connu du voyage, on demande à l'agent qui c'est ; la question est vraiment comprise et la voix Gradium lit la fiche. | La fiche : une description écrite par l'équipe à partir de faits vérifiés, personnalisée par rapport à la playlist (pourquoi cet artiste est dans ce voyage). | voix #15 (Ethan) | l'artiste : **à décider par Nicolas** (Gina García, 107 fans, samba, titre 27 ; ou Abou Tall, 25 589 fans, titre 6) ; fiche figée : en cours |
| 4 | Playlist collaborative | Le bouton « Inviter des amis », la soirée, les ajouts et la recomposition du mix sont les vrais. | Menina de Vermelho est déjà là à l'ouverture. Les sons ajoutés et le mot tapé ensuite sont choisis d'avance pour que le premier titre du mix ait du sens à chaque fois. | collectif #7 (Nicolas) ; Ethan a commencé un travail sur le mix (fichiers et branche demandés sur #10) | les sons ajoutés : **à décider par Nicolas** ; le mot (sans doute « piano ») : **à décider par Nicolas** ; code : en cours |
| 5 | Ma galaxie | Tout : la carte aux goûts, les onglets « Tout · Pépites · Mes artistes ». | Rien. Passe de propreté seulement. | carte #6 (Nicolas) | fait |
| 6 | Le récap pour finir | Tout : le récap s'ouvre en pleine page dans l'appli et se joue avec le son. « Partager en story » ouvre le cadre de téléphone. | Rien. Les détails techniques (SDK, GraphQL, dataset, voix Gradium) se disent à l'oral juste avant. | story (Nicolas) | fait (récap par défaut depuis `8983dbc`) |

## Ce qui manque pour lancer les deux serveurs

Relevé dans `main` (`8983dbc`), à régler par le socle (#10) et le lot voix (#15) :
- `track1/src/server.ts` écoute toujours le port 3000 : il faut une variable de port (par exemple `PORT=3001`) pour le second serveur.
- La voix (`track1/src/voice/voice.ts`) refuse tout hôte autre que `localhost:3000`, et la connexion Deezer n'accepte que `http://localhost:3000`. Sur 3001, la vraie appli n'aura donc ni la voix ni la connexion tant que ces deux listes ne l'acceptent pas. La démo, elle, reste sur 3000 et garde tout.

## Calendrier

Dernière fusion voix 11 h 15, dernier rejeu 11 h 30, plus aucune fusion après 11 h 45. Projets figés à 12 h.

## Le filet

`demo/parcours.json` (onze étapes vertes) ne change pas tant que les lots n'ont pas fusionné leur mode démo. Il joue la vraie appli et reste notre filet si la démo figée casse.
