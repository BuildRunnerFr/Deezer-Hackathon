// Le « cerveau » : un modèle de langage (Gemini) lit la phrase dictée et choisit l'outil (lot « voix », ticket #15).
// Il rend une intention au format de l'agent du lot trajet (public/agent/agent.js : parse → handle → run),
// pour remplacer son `parse` simulé sans toucher au reste :
//   { intent: 'plan', from, via, to, avoid, minutes? } | { intent: 'fiche' } | { intent: 'why' }
//   (une phrase d'humeur donne aussi un 'plan', avec mood: true : from et to viennent de la table de humeur.ts)
//   | { intent: 'hum' } | { intent: 'question', artistId, artist, answer } | { intent: 'ouvrir', page } | { intent: 'inconnu' }
// Une question libre sur un artiste est traitée ici de bout en bout : le modèle demande la fiche,
// le serveur la lui donne (faits vérifiés), et il répond à partir de ces faits seulement.
// La clé reste sur le serveur. Sans clé, ou si aucun modèle ne répond, l'appelant garde son `parse` local.
import type {Fiche, Catalog} from '../fiche/fiche.ts';
import {moodsGuide, moodPlan, translate, findMoods, momentOf, fold} from './humeur.ts';

const API = 'https://generativelanguage.googleapis.com/v1beta/models/';
/** Du plus rapide au plus capable : la voix ne doit pas attendre, et un modèle saturé (503) passe la main au suivant. */
export const DEFAULT_MODELS = ['gemini-3.5-flash-lite', 'gemini-4-hydrogen'];
export const LIMITS = {textLength: 600, tastes: 40, tasteLength: 80, rounds: 3, sayLength: 700};

export type Tastes = {artists?: string[]; genres?: string[]};
export type Context = {current?: {title?: string; artist?: string; artistId?: number | string}};
export type Intent =
  | {intent: 'plan'; from: string | null; via: string[]; to: string | null; avoid: string[]; minutes?: number; mood?: true} // mood : la phrase parlait d'humeur, from/to viennent de la table (humeur.ts)
  | {intent: 'fiche'}
  | {intent: 'why'}
  | {intent: 'hum'}
  | {intent: 'ouvrir'; page: Page}
  | {intent: 'question'; artistId: string | null; artist: string | null; answer: string; verified?: boolean} // verified false : réponse tirée du seul catalogue, sans biographie
  | {intent: 'inconnu'};
export const PAGES = ['galaxie', 'voyage', 'soiree', 'jeu', 'accueil'] as const;
export type Page = (typeof PAGES)[number];
export type Understanding = {intent: Intent; say: string; model: string};

export type BrainOptions = {
  apiKey: string;
  models?: string[];
  fetcher?: typeof fetch;
  timeoutMs?: number;
  /** Cherche un artiste par son nom et rend sa fiche (faits vérifiés), ou `null`. */
  lookupArtist?: (name: string) => Promise<Fiche | Catalog | null>;
  /** Fiche d'un artiste par identifiant Deezer (l'artiste en cours d'écoute). */
  ficheById?: (artistId: string) => Promise<Fiche | Catalog | null>;
  /** Table lieu → styles emblématiques (data/styles/styles-par-pays.json), ajoutée à la consigne quand elle existe. */
  places?: Place[];
  /** Les zones que la carte de ce poste connaît (genres et quartiers) : la table des humeurs ne propose que celles-là. */
  zones?: string[];
  /** La zone de la carte où se trouve un artiste (son quartier), ou null : sert à déduire les styles aimés des artistes favoris. */
  zoneOfArtist?: (name: string) => string | null;
  now?: () => Date;
  log?: (message: string, error?: unknown) => void;
};

export type Place = {city?: string; country?: string; styles?: {name?: string; confirmedBy?: string[]}[]};

/** Une ligne par lieu, styles confirmés d'abord, quatre au plus : assez pour guider le modèle sans noyer la consigne. */
export function placesGuide(places: Place[] = []): string {
  const lines: string[] = [];
  for (const place of places.slice(0, 80)) {
    const label = [clean(place.city, 40), clean(place.country, 40)].filter(Boolean).join(', ');
    const styles = (Array.isArray(place.styles) ? place.styles : [])
      .filter(s => clean(s?.name, 40))
      .sort((a, b) => Number((b.confirmedBy || []).some(c => c !== 'hypothèse')) - Number((a.confirmedBy || []).some(c => c !== 'hypothèse')))
      .slice(0, 4).map(s => clean(s.name, 40));
    if (label && styles.length) lines.push(`${label} : ${styles.join(', ')}`);
  }
  return lines.length ? `\n\nStyles emblématiques par lieu (table de l'équipe, à préférer à tes propres idées) :\n${lines.join('\n')}` : '';
}

const SYSTEM = `Tu es la voix d'une application d'écoute musicale Deezer : une galaxie d'artistes sur laquelle on voyage.
L'utilisateur parle en français, sa phrase vient d'une transcription vocale (elle peut contenir des fautes).
Choisis UN outil quand la demande s'y prête. Sinon réponds en une phrase.

Règles :
- "trajet" : dès qu'il veut une playlist, un voyage, aller d'un endroit ou d'un style à un autre. Traduis chaque LIEU en STYLE MUSICAL emblématique de ce lieu, en t'appuyant sur ses goûts quand ils sont donnés (ex. Paris + goûts rap → "rap parisien" ; Londres → "drill UK" ; Rio, São Paulo ou Brésil → "samba" ; Lagos → "afrobeats" ; Kingston → "reggae"). Garde un style ou un artiste tel quel s'il en nomme un. Vocabulaire que la carte connaît bien : rap parisien, rap français, drill UK, grime, samba, bossa nova, années 80, deep house. Ne mets jamais un nom de ville dans from, via ou to.
- Une humeur, une émotion, une activité ou un moment de la journée (« j'ai le moral à zéro », « un truc pour courir », « pour ce soir ») est aussi un "trajet" : traduis-la en zone de la carte avec la table des humeurs plus bas.
- "fiche_courante" : il demande seulement QUI est l'artiste qu'il écoute ou qu'il vient de choisir, sans le nommer ni poser de question précise (« c'est qui ? », « c'est qui lui ? », et même mal transcrit : « c'est quoi cet article »).
- "question_artiste" : il pose une question sur un artiste NOMMÉ, ou une question PRÉCISE sur l'artiste en cours (d'où il vient, son style, ses titres, à qui il ressemble, depuis quand il chante) : pour l'artiste en cours, laisse "artiste" vide. Tu recevras ses faits, puis tu répondras.
- "pourquoi_ce_titre" : il demande pourquoi ce titre ou cet artiste est dans sa playlist (« pourquoi tu m'as mis ça ? »).
- "ouvrir" : il veut seulement VOIR une page de l'appli, sans donner de départ ni d'arrivée : la galaxie des artistes (« montre-moi la galaxie », « emmène-moi dans la galaxie »), le voyage, la soirée entre potes, le jeu, l'accueil. Dès qu'il donne un lieu, un style ou un artiste de départ ou d'arrivée, c'est "trajet".
- "fredonner" : il cherche un son dont il a oublié le nom, veut le fredonner ou le chanter, ou demande quelle est cette musique qu'il a en tête. Exemples : « Deezer, c'est quoi cette musique déjà ? », « j'ai un air dans la tête », « c'est quoi ce son, ça fait na na na ». C'est aussi "fredonner" quand rien n'est en cours d'écoute et qu'il demande « c'est quoi cette musique ? ».
- Ne confonds pas : "pourquoi_ce_titre" répond seulement à POURQUOI un titre est là ; « c'est quoi ce titre / cette musique ? » n'est jamais "pourquoi_ce_titre", et « c'est quel style ça ? » est une "question_artiste" sur l'artiste en cours.

Dans "question_artiste", recopie le nom EXACTEMENT comme il a été dit, mot pour mot, même s'il te semble bizarre ou mal transcrit (« ma deux x » reste « ma deux x ») : ne le corrige pas et ne le remplace jamais par un artiste plus connu. C'est la recherche du catalogue qui retrouve le bon artiste.

Quand tu réponds après "question_artiste" : deux phrases au plus, à dire à voix haute, uniquement à partir des faits reçus. Si les faits ne répondent pas à la question, dis-le simplement. N'invente jamais un fait, un chiffre ou une date.
Ton : direct, chaleureux, tutoiement, sans emoji ni liste.`;

const TOOLS = [{
  functionDeclarations: [
    {
      name: 'trajet',
      description: "Construit une playlist qui voyage d'un style musical à un autre en traversant la galaxie d'artistes.",
      parameters: {
        type: 'object',
        properties: {
          from: {type: 'string', description: 'Style musical ou artiste de départ (jamais une ville)'},
          via: {type: 'array', items: {type: 'string'}, description: "Styles ou artistes d'escale, dans l'ordre"},
          to: {type: 'string', description: "Style musical ou artiste d'arrivée (jamais une ville)"},
          avoid: {type: 'array', items: {type: 'string'}, description: 'Styles ou artistes à éviter'},
          minutes: {type: 'integer', description: 'Durée voulue en minutes, si elle est dite'},
        },
        required: ['from', 'to'],
      },
    },
    {name: 'fiche_courante', description: "Présente l'artiste en cours d'écoute ou sélectionné sur la carte (qui c'est), quand aucune question précise n'est posée.", parameters: {type: 'object', properties: {}}},
    {
      name: 'question_artiste',
      description: "Récupère les faits vérifiés sur un artiste (bio, pays, genres, fans, titres phares, artistes proches) pour répondre à une question.",
      parameters: {type: 'object', properties: {artiste: {type: 'string', description: "Nom de l'artiste recopié mot pour mot tel qu'il a été dit, ou vide pour l'artiste en cours"}}},
    },
    {name: 'pourquoi_ce_titre', description: 'Explique pourquoi le titre en cours est dans la playlist.', parameters: {type: 'object', properties: {}}},
    {name: 'ouvrir', description: "Ouvre une page de l'application, sans rien calculer.", parameters: {type: 'object', properties: {page: {type: 'string', enum: ['galaxie', 'voyage', 'soiree', 'jeu', 'accueil']}}, required: ['page']}},
    {name: 'fredonner', description: "Lance la recherche d'un son en le fredonnant.", parameters: {type: 'object', properties: {}}},
  ],
}];

const clean = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const list = (value: unknown, max = 6) => (Array.isArray(value) ? value.map(v => clean(v, 80)).filter(Boolean).slice(0, max) : []);

/** Ce qu'on dit au modèle des goûts et du contexte : court, borné, sans rien d'identifiant. */
export function describe(text: string, tastes?: Tastes, context?: Context): string {
  const lines = [`Phrase de l'utilisateur : « ${clean(text, LIMITS.textLength)} »`];
  const artists = list(tastes?.artists, LIMITS.tastes), genres = list(tastes?.genres, 12);
  if (artists.length) lines.push(`Ses artistes préférés : ${artists.join(', ')}.`);
  if (genres.length) lines.push(`Ses styles préférés : ${genres.join(', ')}.`);
  if (!artists.length && !genres.length) lines.push('Ses goûts ne sont pas connus : choisis les styles les plus emblématiques.');
  const artist = clean(context?.current?.artist, 80), title = clean(context?.current?.title, 120);
  if (artist) lines.push(`En cours d'écoute : ${title ? `« ${title} » de ` : ''}${artist}.`);
  return lines.join('\n');
}

/** Les faits d'une fiche, tels qu'on les donne au modèle. */
export function factsOf(fiche: Fiche | Catalog): Record<string, unknown> {
  // Sans fiche vérifiée, on n'a que le catalogue : ni bio ni pays, et on le dit au modèle.
  const verified = 'bio20s' in fiche;
  return {
    nom: fiche.name, pays: verified ? fiche.country : null, bio: verified ? fiche.bio20s : null,
    ...(verified ? {} : {note: "Pas de biographie vérifiée pour cet artiste : dis ce que montre le catalogue Deezer (style, titres, fans, artistes proches), sans rien affirmer sur sa vie ni son origine."}),
    fans: fiche.facts?.fans ?? null, genres: fiche.facts?.genres ?? [],
    titres_phares: (fiche.facts?.topTracks ?? []).map(t => t.title),
    artistes_proches: (fiche.facts?.related ?? []).map(a => a.name),
    premiere_sortie: fiche.facts?.firstRelease ?? null, derniere_sortie: fiche.facts?.lastRelease ?? null,
  };
}

export function createBrain(options: BrainOptions) {
  const fetcher = options.fetcher || fetch;
  const models = options.models?.length ? options.models : DEFAULT_MODELS;
  const log = options.log || (() => {});
  const zones = options.zones || [];
  // Villes et pays de la table lieu → styles, pour reconnaître qu'une phrase nomme un lieu.
  const placeNames = (options.places || []).flatMap(p => [p.city, p.country]).map(n => fold(clean(n, 40))).filter(n => n.length >= 3);
  const namesPlace = (sentence: string) => placeNames.some(name => new RegExp(`\\b${name.replace(/[^a-z0-9 ]/g, '')}\\b`).test(sentence));
  const system = SYSTEM + placesGuide(options.places) + moodsGuide(zones);

  /** Un tour de conversation avec le premier modèle qui répond. */
  async function generate(contents: unknown[], from = 0): Promise<{content: any; model: string; index: number}> {
    let last: unknown = new Error('no_model');
    // Un passage sur chaque modèle, puis une seconde chance au premier : un délai dépassé est souvent passager.
    const order = [...models.keys()].filter(i => i >= from);
    if (order.length) order.push(order[0]);
    for (const i of order) {
      const model = models[i];
      if (!/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) continue;
      try {
        const response = await fetcher(`${API}${model}:generateContent`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(options.timeoutMs ?? 6000),
          headers: {'x-goog-api-key': options.apiKey, 'Content-Type': 'application/json'},
          body: JSON.stringify({
            systemInstruction: {parts: [{text: system}]}, contents, tools: TOOLS,
            generationConfig: {temperature: 0.3, maxOutputTokens: 400},
          }),
        });
        if (!response.ok) { last = new Error(`model_${response.status}`); continue; } // saturé, quota, modèle retiré : au suivant
        const data: any = await response.json();
        const content = data?.candidates?.[0]?.content;
        if (!content || !Array.isArray(content.parts) || !content.parts.length) { last = new Error('model_empty'); continue; }
        return {content, model, index: i};
      } catch (error) { last = error; }
    }
    throw last;
  }

  async function understand(input: {text: string; tastes?: Tastes; context?: Context}): Promise<Understanding> {
    const text = clean(input.text, LIMITS.textLength);
    if (!text) return {intent: {intent: 'inconnu'}, say: '', model: ''};
    // Un compte Deezer connecté donne des artistes favoris, pas des styles : on les déduit de la carte (le quartier de
    // chaque artiste), du plus fréquent au moins fréquent. C'est ce qui personnalise les humeurs et les voyages.
    const liked = list(input.tastes?.genres, 12);
    if (!liked.length && options.zoneOfArtist) {
      const count = new Map<string, number>();
      for (const artist of list(input.tastes?.artists, LIMITS.tastes)) { const zone = options.zoneOfArtist(artist); if (zone) count.set(zone, (count.get(zone) || 0) + 1); }
      liked.push(...[...count].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([zone]) => zone));
    }
    const tastes: Tastes | undefined = liked.length ? {...input.tastes, genres: liked} : input.tastes;
    const hour = (options.now?.() ?? new Date()).getHours();
    const contents: any[] = [{role: 'user', parts: [{text: `${describe(text, tastes, input.context)}\nHeure locale : ${hour} h, c'est ${momentOf(hour).label}.`}]}];
    const spokeOfMood = findMoods(text).length > 0;
    let asked: {artistId: string | null; artist: string | null; verified: boolean} | null = null;
    let index = 0, model = '';

    for (let round = 0; round < LIMITS.rounds; round++) {
      let reply;
      try { reply = await generate(contents, index); }
      catch (error) {
        // Aucun modèle ne répond : une phrase d'humeur se traduit quand même, avec la table seule.
        // Pas de secours pour une demande qui n'est visiblement pas une playlist (« ouvre la soirée », « c'est qui… »).
        const other = /\b(?:ouvre|ouvrir|montre|affiche|c est qui|qui est|c est quoi|pourquoi)\b/.test(fold(text));
        const plan = round === 0 && !other ? moodPlan(text, liked, zones) : null;
        if (!plan) throw error;
        log('cerveau : modèle muet, humeur traduite par la table', error);
        return {intent: {intent: 'plan', from: plan.from, via: [], to: plan.to, avoid: [], mood: true}, say: '', model: 'table'};
      }
      index = reply.index; model = reply.model;
      const call = reply.content.parts.find((p: any) => p?.functionCall)?.functionCall;
      // Le texte est dit à voix haute : on retire la mise en forme (astérisques, dièses) que le modèle ajoute parfois.
      const said = clean(reply.content.parts.map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join(' ').replace(/[*_`#]+/g, ''), LIMITS.sayLength);

      if (!call) {
        if (asked) return {intent: {intent: 'question', ...asked, answer: said}, say: said, model};
        return {intent: {intent: 'inconnu'}, say: said, model};
      }
      const args = call.args && typeof call.args === 'object' ? call.args : {};
      if (call.name === 'trajet') {
        const minutes = Number(args.minutes);
        // Le modèle laisse parfois une humeur telle quelle (« quelque chose de badant ») ou un bout vide : la table tranche.
        const start = translate(clean(args.from, 80) || null, liked, zones);
        const end = translate(clean(args.to, 80) || null, liked, zones, start.zone || '');
        const table = spokeOfMood ? moodPlan(text, liked, zones) : null;
        // Phrase qui ne parle QUE d'humeur, des deux côtés (« du moral à zéro à quelque chose de tonique ») : le modèle
        // répond parfois par les goûts de l'auditeur au lieu des humeurs. La table décide alors, mais seulement si aucun
        // des deux styles rendus n'a été prononcé et si la phrase ne nomme aucun lieu connu (une ville traduite en style,
        // « Londres » → drill UK, n'est jamais prononcée telle quelle : elle doit rester).
        const sentence = fold(text);
        const spoken = (term: string | null) => Boolean(term) && sentence.includes(fold(term!));
        const pureMood = Boolean(table) && findMoods(text).length >= 2 && !spoken(start.zone) && !spoken(end.zone) && !namesPlace(sentence);
        const fromTable = pureMood || !start.zone, toTable = pureMood || !end.zone;
        const from = (fromTable ? table?.from : null) || start.zone || null;
        let to = (toTable ? table?.to : null) || end.zone || null;
        // Départ et arrivée identiques : on garde ce que le modèle avait donné pour l'arrivée s'il diffère.
        if (from && to && fold(from) === fold(to) && end.zone && fold(end.zone) !== fold(from)) to = end.zone;
        // `mood` ne marque que les trajets où la table a vraiment servi : un mot banal (« ce soir ») ne détourne pas un voyage.
        // Est aussi une demande d'humeur la phrase qui en parle sans nommer ni style ni lieu (« un truc pour courir ») :
        // le modèle a choisi lui-même les deux styles, à partir de l'humeur.
        const moodDriven = spokeOfMood && !spoken(start.zone) && !spoken(end.zone) && !namesPlace(sentence);
        const usedTable = moodDriven || start.changed || end.changed || (fromTable && Boolean(table?.from)) || (toTable && Boolean(table?.to));
        return {
          intent: {
            intent: 'plan', from, via: list(args.via).map(v => translate(v, liked, zones).zone || v), to, avoid: list(args.avoid),
            ...(Number.isInteger(minutes) && minutes > 0 && minutes <= 600 ? {minutes} : {}), ...(usedTable ? {mood: true as const} : {}),
          },
          say: '', model,
        };
      }
      if (call.name === 'fiche_courante') return {intent: {intent: 'fiche'}, say: '', model};
      if (call.name === 'pourquoi_ce_titre') return {intent: {intent: 'why'}, say: '', model};
      if (call.name === 'fredonner') return {intent: {intent: 'hum'}, say: '', model};
      if (call.name === 'ouvrir') {
        const page = (PAGES as readonly string[]).includes(args.page) ? (args.page as Page) : null;
        return page ? {intent: {intent: 'ouvrir', page}, say: '', model} : {intent: {intent: 'inconnu'}, say: '', model};
      }
      if (call.name !== 'question_artiste' || asked) break; // outil inconnu, ou seconde demande de faits : on s'arrête là

      // Le modèle demande des faits : on les lui donne, il rédige la réponse au tour suivant.
      const name = clean(args.artiste, 80);
      const currentId = input.context?.current?.artistId;
      let fiche: Fiche | Catalog | null = null;
      try {
        if (name && options.lookupArtist) fiche = await options.lookupArtist(name);
        else if (currentId != null && options.ficheById) fiche = await options.ficheById(String(currentId));
      } catch (error) { log('cerveau : fiche indisponible', error); }
      asked = {artistId: fiche?.artistId ?? null, artist: fiche?.name ?? (name || null), verified: Boolean(fiche && 'bio20s' in fiche)};
      contents.push(reply.content); // renvoyé tel quel : il porte la signature de réflexion du modèle
      contents.push({role: 'user', parts: [{functionResponse: {name: 'question_artiste', response: fiche ? {trouve: true, faits: factsOf(fiche)} : {trouve: false, raison: "Aucune fiche vérifiable pour cet artiste : dis que tu ne peux pas le présenter, sans rien inventer."}}}]});
    }
    return {intent: {intent: 'inconnu'}, say: '', model};
  }

  /**
   * Réduit une biographie (celle de Deezer, parfois longue ou en anglais) à deux ou trois phrases en français à dire
   * à voix haute. Le modèle ne garde que ce qui est écrit dans le texte. Rend '' si aucun modèle ne répond.
   */
  async function condense(name: string, bio: string): Promise<string> {
    const text = clean(bio, 6000);
    if (!text) return '';
    const prompt = `Voici la biographie de ${clean(name, 80)} publiée par Deezer :\n\n${text}\n\nRésume-la en français, en une ou deux phrases courtes à dire à voix haute (200 caractères au plus) : qui c'est, d'où il vient, ce qui le caractérise. N'utilise QUE ce qui est écrit ci-dessus, n'ajoute aucun fait, aucun chiffre, aucune date qui n'y figure pas. Pas de liste, pas de guillemets, pas d'introduction.`;
    for (const model of models) {
      if (!/^[a-z0-9][a-z0-9.-]{2,60}$/.test(model)) continue;
      try {
        const response = await fetcher(`${API}${model}:generateContent`, {
          method: 'POST', redirect: 'error', signal: AbortSignal.timeout(options.timeoutMs ?? 8000),
          headers: {'x-goog-api-key': options.apiKey, 'Content-Type': 'application/json'},
          body: JSON.stringify({contents: [{role: 'user', parts: [{text: prompt}]}], generationConfig: {temperature: 0.2, maxOutputTokens: 300}}),
        });
        if (!response.ok) continue;
        const data: any = await response.json();
        const out = clean((data?.candidates?.[0]?.content?.parts || []).map((p: any) => (typeof p?.text === 'string' ? p.text : '')).join(' '), 600);
        if (out) return out;
      } catch { /* modèle suivant */ }
    }
    return '';
  }

  return {understand, condense};
}
