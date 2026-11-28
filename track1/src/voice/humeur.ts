// Humeurs, émotions, activités et moments de la journée → zones de la carte (lot voix, ticket #15).
// La carte ne connaît que des genres, des quartiers et des artistes : « j'ai le moral à zéro » n'y est nulle part.
// Cette table range chaque humeur dans une famille et donne, pour chaque famille, les zones de la carte qui lui vont.
// Dans une famille, on prend la zone la plus proche des goûts de l'auditeur : deux personnes tristes n'écoutent pas la même chose.
// Elle sert trois fois : dans la consigne du modèle, pour corriger sa réponse, et seule quand aucun modèle ne répond.

export type Mood = {key: string; label: string; words: string[]; zones: string[]};

export const MOODS: Mood[] = [
  {
    key: 'triste', label: 'triste, moral à zéro, mélancolie, coup de mou',
    words: ['triste', 'tristesse', 'badant', 'badante', 'bad', 'bader', 'bade', 'deprime', 'deprimant', 'deprimee', 'moral a zero', 'moral dans les chaussettes', 'pas le moral', 'cafard', 'coup de mou', 'melancolie', 'melancolique', 'chagrin', 'pleurer', 'sombre', 'spleen', 'coeur brise', 'rupture', 'solitude',
      // « seul » tout court est trop courant (« le seul artiste », « seul à écouter ça ») : on ne garde que le sentiment.
      'me sens seul', 'me sens seule', 'seul au monde', 'seule au monde',
      // Oral et fautes de transcription.
      'badent', 'seum', 'le seum', 'au bout de ma vie', 'va pas fort', 'va pas du tout', 'au fond du trou', 'chialer', 'vais pas bien', 'va pas bien', 'dans le mal', 'en pls',
      'me sens mal', 'mal dans ma peau', 'degoute', 'degoutee', 'envie de pleurer', 'larmes', 'cafardeux'],
    zones: ['Blues', 'Soul', 'Pause acoustique', 'Néo-classique', 'Chanson française', 'Jazz vocal', 'R&B'],
  },
  {
    key: 'calme', label: 'calme, détente, se poser',
    words: ['calme', 'calmer', 'tranquille', 'detente', 'detendre', 'relax', 'relaxer', 'relaxant', 'chill', 'poser', 'pose', 'posee', 'apaise', 'apaisant', 'apaiser', 'doux', 'douce', 'zen', 'repos', 'reposant', 'reposer', 'souffler', 'serein', 'sereine',
      // « douceur » retiré : « passe en douceur du rock au jazz » décrit la transition, pas l'humeur.
      'tchill', 'vider la tete', 'decompresser', 'stress', 'stresse', 'stressee', 'angoisse', 'angoissee', 'anxieux', 'anxieuse',
      'fatigue', 'fatiguee', 'creve', 'crevee', 'epuise', 'epuisee', 'au calme', 'lacher prise', 'mediter', 'meditation', 'yoga', 'cocooning'],
    zones: ['Pause acoustique', 'Bossa Nova', 'Jazz', 'Soul', 'Ambient', 'Néo-classique', 'Folk'],
  },
  {
    key: 'concentration', label: 'concentration, travail, révisions',
    words: ['concentration', 'concentrer', 'concentre', 'travail', 'travailler', 'bosser', 'bosse', 'reviser', 'revision', 'revisions', 'etudier', 'focus', 'coder',
      // « lire », « lecture », « bureau » seuls : « lance la lecture », « lire la fiche », « je pars du bureau ».
      'pour lire', 'en lisant', 'au bureau', 'pour le bureau',
      'taffer', 'pour le taf', 'pour le boulot', 'partiels', 'exams', 'examens', 'devoirs', 'teletravail'],
    zones: ['Néo-classique', 'Jazz', 'Ambient', 'Minimal', 'Classique', 'Bossa Nova'],
  },
  {
    key: 'tonique', label: 'tonique, énergie, motivation, sport',
    words: ['tonique', 'tonic', 'energie', 'energique', 'motive', 'motivee', 'motiver', 'motivation', 'motivant', 'booste', 'booster', 'dynamique', 'sport', 'courir', 'footing', 'running', 'muscu', 'entrainement', 'reveille', 'reveiller', 'puissant', 'intense', 'punchy', 'peps', 'nerveux', 'bouger',
      // Seuls, « pêche » (aussi « péché »), « patate », « course(s) », « séance » (de cinéma) et « bouge » (« ça bouge pas ») trompent.
      'la peche', 'la patate', 'course a pied', 'seance de sport', 'ma seance', 'qui bouge',
      'pour la salle', 'a la salle', 'salle de sport', 'salle de muscu', 'gym', 'cardio', 'crossfit', 'jogging'],
    zones: ['Dance', 'Funk', 'Rap français', 'Rap US', 'EDM', 'Electronic', 'Funk brésilien', 'Hard Rock', 'Drill UK', 'Techno'],
  },
  {
    key: 'fete', label: 'fête, soirée, danser',
    words: ['fete', 'faire la fete', 'soiree', 'teuf', 'danser', 'danse', 'ambiance', 'ambiancer', 'apero', 'festif', 'festive',
      // « club » et « boîte » seuls : « le club des cinq », « je bosse dans une boîte ».
      'en club', 'ambiance club', 'boite de nuit', 'en boite de nuit', 'en boite', 'anniversaire', 'anniv'],
    zones: ['Disco', 'Funk', 'Dance', 'Reggaeton', 'Hits', 'Afro', 'Funk brésilien', 'Deep House'],
  },
  {
    key: 'joyeux', label: 'joyeux, bonne humeur, remonter le moral',
    words: ['joyeux', 'joyeuse', 'joie', 'heureux', 'heureuse', 'content', 'contente', 'bonne humeur', 'sourire', 'soleil', 'ensoleille', 'feel good', 'positif', 'positive', 'remonte le moral', 'remonter le moral', 'remonte moi le moral', 'leger', 'legere', 'gai', 'gaie', 'aller mieux',
      // « va mieux » retiré : « je vais bien, tout va mieux » n'est pas une demande.
      'good vibes', 'happy'],
    zones: ['Funk', 'Motown', 'Disco', 'Soul', 'Pop', 'Afro', 'Samba', 'Reggae'],
  },
  {
    key: 'amour', label: 'amoureux, romantique, tendre',
    words: ['amour', 'amoureux', 'amoureuse', 'romantique', 'romance', 'calin', 'sensuel', 'sensuelle', 'tendre', 'tendresse', 'crush', 'rencard',
      'un date', 'premier date', 'rendez vous galant', 'en amoureux', 'saint valentin'],
    zones: ['R&B', 'Soul', 'Bossa Nova', 'Jazz vocal', 'Chanson française', 'R&B Old School'],
  },
  {
    key: 'colere', label: 'en colère, énervé, envie de se défouler',
    words: ['colere', 'enerve', 'enervee', 'rage', 'furieux', 'furieuse', 'defouler', 'defoule', 'venere', 'nerfs', 'agressif', 'hargne',
      'vener', 'enerver', 'rager', 'me saoule', 'me soule', 'me gave', 'a cran', 'en ai marre', 'la haine'],
    zones: ['Metal', 'Hard Rock', 'Drill UK', 'Rap US', 'Rap français', 'Techno'],
  },
  {
    key: 'nostalgie', label: 'nostalgie, souvenirs, à l\'ancienne',
    words: ['nostalgie', 'nostalgique', 'souvenir', 'souvenirs', 'enfance', 'jeunesse', 'vieux sons', 'a l ancienne', 'old school', 'retro',
      'quand j etais petit', 'quand j etais petite', 'mon adolescence'],
    zones: ['Années 80', 'Années 70', 'Motown', 'Classiques du rock', 'Hip-Hop Old School', 'R&B Old School', 'Variété française'],
  },
  {
    key: 'matin', label: 'le matin, au réveil',
    // Un moment ne compte que s'il est le sujet (« pour ce matin », « dimanche matin ») : « ce matin je pars de Paris » ou
    // « je prends un café » sont des phrases de voyage.
    words: ['du matin', 'le matin', 'pour ce matin', 'dimanche matin', 'samedi matin', 'grasse matinee', 'reveil', 'au reveil', 'petit dejeuner', 'petit dej',
      'avec mon cafe', 'pour le cafe', 'au lever', 'en me levant'],
    zones: ['Pause acoustique', 'Soul', 'Bossa Nova', 'Pop', 'Indie', 'Jazz'],
  },
  {
    key: 'soir', label: 'le soir, fin de journée',
    words: ['pour ce soir', 'pour le soir', 'du soir', 'fin de journee', 'coucher de soleil', 'diner', 'apres le travail', 'apres le boulot', 'apres le taf'],
    zones: ['Jazz', 'Soul', 'R&B', 'Deep House', 'Bossa Nova', 'Jazz vocal'],
  },
  {
    key: 'nuit', label: 'la nuit, tard',
    // « tard » seul : « plus tard » ; « cette nuit », « la nuit à Berlin » ouvrent souvent une phrase de voyage.
    words: ['de nuit', 'pour la nuit', 'en pleine nuit', 'nuit blanche', 'il est tard', 'si tard', 'tard le soir', 'tard la nuit', 'minuit', 'insomnie', 'nocturne'],
    zones: ['Deep House', 'R&B', 'Minimal', 'Ambient', 'Jazz', 'Techno'],
  },
  {
    key: 'sommeil', label: 's\'endormir',
    words: ['dormir', 'endormir', 'sommeil', 'dodo', 'sieste', 'berceuse', 'au lit', 'me coucher'],
    zones: ['Ambient', 'Néo-classique', 'Pause acoustique', 'Classique', 'Jazz'],
  },
  {
    key: 'route', label: 'sur la route, en voiture',
    words: ['pour la voiture', 'dans la voiture', 'au volant', 'conduire', 'road trip', 'roadtrip', 'rouler', 'autoroute', 'pour la route', 'bagnole'],
    zones: ['Classiques du rock', 'Pop Rock', 'Hits', 'Rap US', 'Rock', 'Années 80'],
  },
];

// Un état subi qu'on veut quitter : la playlist part de là et arrive à ce qui fait du bien.
const LEAVING: Record<string, string> = {triste: 'joyeux', colere: 'calme'};

export const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9&]+/g, ' ').trim();
const byKey = (key: string) => MOODS.find(m => m.key === key)!;
const PATTERNS = MOODS.map(mood => ({mood, re: new RegExp(`\\b(?:${[...mood.words].sort((a, b) => b.length - a.length).join('|')})\\b`, 'g')}));

// Expressions où un mot de la table ne dit pas d'humeur : des noms d'artistes ou de zones (« Bad Bunny », « R&B Old School »)
// et des tournures courantes (« je me pose une question », « je bosse dans une boîte »). Elles sont effacées avant la recherche.
const NOT_MOODS = new RegExp(`\\b(?:${[
  'bad bunny', 'bad boys?', 'bad girls?', 'bad gyal', 'bad religion',
  'r&b old school', 'hip hop old school',
  'pose[rsez]? (?:une|la|des|cette|ces|ma|ta|sa|mes|tes|ses|plein de|trop de) questions?',
  'bosse dans',
].join('|')})\\b`, 'g');

/** Les humeurs dites dans une phrase, dans l'ordre où elles arrivent, sans répéter deux fois de suite la même. */
export function findMoods(text: string): Mood[] {
  const norm = fold(text).replace(NOT_MOODS, found => ' '.repeat(found.length)), hits: {mood: Mood; at: number; end: number}[] = [];
  for (const {mood, re} of PATTERNS) for (const m of norm.matchAll(re)) hits.push({mood, at: m.index, end: m.index + m[0].length});
  // Une expression l'emporte sur les mots qu'elle contient : « boîte de nuit » est la fête, pas la nuit.
  hits.sort((a, b) => a.at - b.at || b.end - a.end);
  const out: Mood[] = [];
  let reached = -1;
  for (const hit of hits) {
    if (hit.at < reached) continue;
    reached = hit.end;
    if (out.at(-1) !== hit.mood) out.push(hit.mood);
  }
  return out;
}

/** Le moment de la journée d'après l'heure locale : matin, après-midi, soir ou nuit. */
export function momentOf(hour: number): {key: string; label: string} {
  if (hour >= 5 && hour < 12) return {key: 'matin', label: 'le matin'};
  if (hour >= 12 && hour < 18) return {key: 'tonique', label: "l'après-midi"};
  if (hour >= 18 && hour < 23) return {key: 'soir', label: 'le soir'};
  return {key: 'nuit', label: 'la nuit'};
}

const stems = (s: string) => fold(s).split(' ').filter(w => w.length >= 3).map(w => w.slice(0, 4));
/** À quel point une zone ressemble aux goûts : 3 si elle y figure telle quelle, sinon le nombre de mots partagés. */
function closeness(zone: string, tastes: string[]): number {
  let best = 0;
  for (const taste of tastes) {
    if (fold(taste) === fold(zone)) return 3;
    const mine = stems(zone), theirs = new Set(stems(taste));
    best = Math.max(best, mine.filter(w => theirs.has(w)).length);
  }
  return best;
}

/**
 * La zone de la carte pour une humeur : dans sa famille, la plus proche des goûts ; sans goûts, la première.
 * `known` : les noms de zones de la carte de ce poste (on écarte celles qui n'y sont pas) ; `not` : une zone à éviter.
 */
export function zoneFor(mood: Mood, tastes: string[] = [], known: string[] = [], not = ''): string {
  const here = new Set(known.map(fold));
  let zones = here.size ? mood.zones.filter(z => here.has(fold(z))) : mood.zones;
  if (!zones.length) zones = mood.zones;
  const free = zones.filter(z => fold(z) !== fold(not));
  if (free.length) zones = free;
  return zones.map((zone, i) => ({zone, score: closeness(zone, tastes) - i / 100})).sort((a, b) => b.score - a.score)[0].zone;
}

/** Le style de départ quand il n'en dit aucun : son premier goût (dans les mots de la carte s'il y est), sinon la pop. */
function homeZone(tastes: string[], known: string[]): string {
  for (const taste of tastes) { const zone = known.find(z => fold(z) === fold(taste)); if (zone) return zone; }
  return tastes[0] || 'Pop';
}

const VAGUE = /\b(?:sentiment|sentiments|emotion|emotions|humeur|quelque chose|mood|vibe|truc)\b/;
const FILLER = new Set(['quelque', 'chose', 'de', 'd', 'du', 'des', 'un', 'une', 'le', 'la', 'les', 'l', 'truc', 'trucs', 'peu', 'plus', 'tres', 'trop', 'bien', 'assez', 'plutot', 'vraiment', 'musique', 'son', 'sons', 'ambiance', 'playlist', 'pour', 'me', 'moi', 'qui', 'a', 'au', 'en', 'et', 'mon', 'ma', 'ce', 'cette']);
/** Vrai si, une fois retirés les mots d'humeur et les mots creux, il ne reste rien dans le terme. */
export function isOnlyMood(term: string): boolean {
  let norm = fold(term).replace(NOT_MOODS, ' ');
  for (const {re} of PATTERNS) norm = norm.replace(re, ' ');
  return norm.split(' ').filter(word => word && !FILLER.has(word)).length === 0;
}
/** Remplace un terme qui est une humeur (« quelque chose de badant ») par sa zone ; rend le terme tel quel sinon. */
export function translate(term: string | null, tastes: string[] = [], known: string[] = [], not = ''): {zone: string | null; changed: boolean} {
  if (!term) return {zone: term, changed: false};
  if (known.some(z => fold(z) === fold(term))) return {zone: term, changed: false}; // « Dance », « Soul » : déjà une zone
  // Un terme n'est une humeur que s'il ne dit rien d'autre : « quelque chose de badant », « un truc tonique ».
  // « Rage Against the Machine » ou « Calme Bloc » sont des noms : on n'y touche pas.
  const mood = findMoods(term)[0];
  if (mood && isOnlyMood(term)) return {zone: zoneFor(mood, tastes, known, not), changed: true};
  if (mood) return {zone: term, changed: false};
  // « ce sentiment », « quelque chose » : ni un style ni une humeur précise. On rend vide, l'appelant relit la phrase entière.
  return VAGUE.test(fold(term)) ? {zone: null, changed: true} : {zone: term, changed: false};
}

/**
 * Le voyage d'une phrase qui ne parle que d'humeur, sans modèle : « du moral à zéro à quelque chose de tonique ».
 * Deux humeurs : de la première à la dernière. Une seule : on part de l'état à quitter, ou on arrive à l'envie donnée.
 * Rend `null` si la phrase ne contient aucune humeur.
 */
export function moodPlan(text: string, tastes: string[] = [], known: string[] = []): {from: string; to: string} | null {
  const moods = findMoods(text);
  if (!moods.length) return null;
  if (moods.length === 1) {
    const only = moods[0];
    if (LEAVING[only.key]) { const from = zoneFor(only, tastes, known); return {from, to: zoneFor(byKey(LEAVING[only.key]), tastes, known, from)}; }
    const from = homeZone(tastes, known);
    return {from, to: zoneFor(only, tastes, known, from)};
  }
  const from = zoneFor(moods[0], tastes, known);
  return {from, to: zoneFor(moods.at(-1)!, tastes, known, from)};
}

/** La table, telle qu'on la donne au modèle. */
export function moodsGuide(known: string[] = []): string {
  const here = new Set(known.map(fold));
  const lines = MOODS.map(mood => {
    const zones = here.size ? mood.zones.filter(z => here.has(fold(z))) : mood.zones;
    return `- ${mood.label} : ${(zones.length ? zones : mood.zones).join(', ')}`;
  });
  return `\n\nHumeurs, activités et moments de la journée (table de l'équipe). Une humeur, une émotion, une activité ou un moment N'EST PAS un style : traduis-la en UNE zone de sa ligne, celle qui est la plus proche de ses goûts (sans goûts : la première). N'écris jamais une humeur, « ce sentiment » ou « quelque chose de… » dans from, via ou to.
${lines.join('\n')}
S'il décrit seulement l'état qu'il veut quitter (« j'ai le moral à zéro »), pars de cet état et arrive à ce qui fait du bien (joyeux ; calme s'il est en colère). S'il donne seulement l'envie d'arrivée (« un truc pour me motiver »), pars de son style préféré. S'il dit « pour maintenant » ou « pour ce moment », sers-toi de l'heure donnée.`;
}
