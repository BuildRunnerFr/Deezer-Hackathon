// Fiches préparées et relues à la main pour les artistes de la démo (étape 3 de demo/SCRIPT.md).
// Clé : identifiant Deezer de l'artiste. Une fiche ici passe avant Wikidata et marche sans réseau.
// Chaque phrase doit être vraie et sourcée : on indique les pages d'où elle vient.
import type {Fiche} from './fiche.ts';

export const PREPARED: Record<string, Fiche> = {
  // L'artiste underground du trajet du pitch (entre Elizeth Cardoso et Cartola), étape 3 de la démo.
  '121890': {
    artistId: '121890',
    name: 'Eduardo Gudin',
    country: 'Brésil',
    bio20s: 'Eduardo Gudin, né à São Paulo le 14 octobre 1950, est un compositeur, guitariste, arrangeur, producteur de musique et professeur brésilien. Il a composé plus de trois cents chansons, enregistrées par plusieurs interprètes.',
    human: true,
    sources: ['https://www.wikidata.org/wiki/Q10270691', 'https://fr.wikipedia.org/wiki/Eduardo_Gudin'],
  },
};
