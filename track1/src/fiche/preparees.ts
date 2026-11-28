// Fiches préparées et relues à la main pour les artistes de la démo (étape 3 de demo/SCRIPT.md).
// Clé : identifiant Deezer de l'artiste. Une fiche ici passe avant Wikidata et marche sans réseau.
// Chaque phrase doit être vraie et sourcée : on indique les pages d'où elle vient.
import type {Fiche} from './fiche.ts';

export const PREPARED: Record<string, Fiche> = {};
