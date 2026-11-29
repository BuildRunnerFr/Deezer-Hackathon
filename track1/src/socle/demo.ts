// Drapeau de la version de démo du pitch, commun à tous les lots.
// DEMO_PITCH=1 dans l'environnement du serveur l'active ; absent ou toute autre valeur, rien ne change.
// Côté page, le socle l'expose en booléen dz.demo (et dz.demoReady), lu sur GET /socle/demo.json.
export const isDemo = (env?: Record<string, string | undefined> | null): boolean => env?.DEMO_PITCH === '1';
