// Remplit le compte Deezer Premium de l'équipe avec le profil de démo de Titouan (ticket #25).
//
//   node scripts/profil/remplir.mjs --dry-run            recherches seulement (API publique, sans jeton), puis rapport
//   node scripts/profil/remplir.mjs --dry-run --rechercher-douteux   refait les recherches non abouties
//   node --env-file=<.env du kit> scripts/profil/remplir.mjs --compte=unaite-06 [--avec-douteux]
//                                                        recherches manquantes, puis likes, suivis et playlists,
//                                                        seulement si le compte connecté porte ce nom
//
// Le kit doit tourner sur http://localhost:3000 pour l'écriture (connexion OAuth headless, voir connexion.mjs).
// Rythme du fichier : 1,5 à 3 s entre deux requêtes, pause de 2 min toutes les 60 écritures.
// Reprenable : l'état vit dans data/profil/etat.json (data/ est ignoré par git) ; une relance saute ce qui est fait.
// Les titres de negative_signals ne sont jamais likés : ils vont seulement dans la playlist AI_NEGATIVE_EXCLUDE.
import { readFileSync, writeFileSync, renameSync, mkdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import {
  lireProfil, requetes, confirmerParContributeurs, urlRecherche, choisir, delai, finDeLot, aLiker, aSuivre, titresNegatifs, choisirPlaylist,
} from './logique.mjs';

const ici = fileURLToPath(new URL('.', import.meta.url));
const DATA = join(ici, '..', '..', '..', 'data', 'profil');
const ETAT = join(DATA, 'etat.json');
const args = new Set(process.argv.slice(2));
const essai = args.has('--dry-run');
const avecDouteux = args.has('--avec-douteux');

const profil = lireProfil(JSON.parse(readFileSync(join(ici, 'deezer_seed_dataset.json'), 'utf8')));
const { rythme } = profil;
mkdirSync(DATA, { recursive: true });
const etat = existsSync(ETAT) ? JSON.parse(readFileSync(ETAT, 'utf8')) : {};
etat.recherches ||= {}; etat.likes ||= {}; etat.suivis ||= {}; etat.playlists ||= {}; etat.erreurs ||= [];
const sauver = () => { writeFileSync(ETAT + '.tmp', JSON.stringify(etat, null, 1)); renameSync(ETAT + '.tmp', ETAT); };

const dormir = (ms) => new Promise((r) => setTimeout(r, ms));
let derniere = 0;
async function attendreTour() {
  const reste = derniere + delai(rythme) - Date.now();
  if (reste > 0) await dormir(reste);
  derniere = Date.now();
}

// ---------- recherches (API publique) ----------

async function rechercher(q) {
  for (let essaiN = 0; essaiN < 4; essaiN++) {
    await attendreTour();
    const r = await fetch(urlRecherche(q), { signal: AbortSignal.timeout(15_000) }).then((x) => x.json()).catch((e) => ({ error: { message: String(e) } }));
    if (!r.error) return r.data || [];
    if (r.error.code === 4) { console.log('  quota de recherche atteint, pause de 10 s'); await dormir(10_000); continue; }
    if (essaiN === 3) throw new Error(`recherche impossible : ${r.error.message || r.error.type}`);
    await dormir(3000);
  }
  return [];
}

async function resoudre(t) {
  let meilleur = null;
  for (const q of requetes(t.artist, t.title)) {
    let r = choisir(await rechercher(q), t);
    if (r?.statut === 'douteux' && r.note.artiste === 0 && r.note.titre >= 2) {
      await attendreTour();
      const detail = await fetch(`https://api.deezer.com/track/${r.id}`, { signal: AbortSignal.timeout(15_000) }).then((x) => x.json()).catch(() => null);
      r = confirmerParContributeurs(r, detail?.contributors, t);
    }
    const rangs = { trouve: 2, douteux: 1, introuvable: 0 };
    if (r && (!meilleur || rangs[r.statut] > rangs[meilleur.statut])) meilleur = { ...r, requete: q };
    if (meilleur?.statut === 'trouve') break;
  }
  return meilleur || { statut: 'introuvable', requete: requetes(t.artist, t.title).at(-1) };
}

async function toutRechercher() {
  const tous = [...profil.positifs.map((p) => ({ ...p, sens: 'positif' })), ...profil.negatifs.map((n) => ({ ...n, sens: 'negatif' }))];
  // --rechercher-douteux : refait les recherches qui n'ont pas abouti à « trouve » (après une amélioration des requêtes).
  const manquants = tous.filter((t) => !etat.recherches[t.cle] || (args.has('--rechercher-douteux') && etat.recherches[t.cle].statut !== 'trouve'));
  console.log(`Recherches : ${tous.length - manquants.length} déjà faites, ${manquants.length} à faire.`);
  for (const [i, t] of manquants.entries()) {
    const r = await resoudre(t);
    etat.recherches[t.cle] = r;
    sauver();
    const marque = { trouve: '✓', douteux: '?', introuvable: '✗' }[r.statut];
    console.log(`  ${String(i + 1).padStart(3)}/${manquants.length} ${marque} ${t.artist} — ${t.title}${r.statut !== 'trouve' && r.id ? `  →  ${r.artiste} — ${r.titre}` : ''}`);
  }
}

// ---------- rapport ----------

function rapport() {
  const ligne = (t) => {
    const r = etat.recherches[t.cle] || {};
    return { genre: t.genre, artiste: t.artist, titre: t.title, statut: r.statut || 'non cherché', trouve: r.id ? { id: r.id, artiste: r.artiste, titre: r.titre, album: r.album, note: r.note } : null };
  };
  const pos = profil.positifs.map(ligne), neg = profil.negatifs.map(ligne);
  const compte = (l, s) => l.filter((x) => x.statut === s).length;
  const resume = {
    positifs: { total: pos.length, trouves: compte(pos, 'trouve'), douteux: compte(pos, 'douteux'), introuvables: compte(pos, 'introuvable') },
    negatifs: { total: neg.length, trouves: compte(neg, 'trouve'), douteux: compte(neg, 'douteux'), introuvables: compte(neg, 'introuvable') },
    exclus_car_negatifs: profil.exclus.length,
    likes_faits: Object.keys(etat.likes).length, suivis_faits: Object.keys(etat.suivis).length,
    playlists: Object.fromEntries(Object.entries(etat.playlists).map(([n, p]) => [n, { id: p.id, titres: (p.ajoutes || []).length }])),
    erreurs: etat.erreurs.length,
  };
  writeFileSync(join(DATA, 'rapport.json'), JSON.stringify({ resume, positifs: pos, negatifs: neg, exclus: profil.exclus, erreurs: etat.erreurs }, null, 1));
  const md = ['# Rapport du remplissage du profil de démo (ticket #25)', '', '```json', JSON.stringify(resume, null, 2), '```', ''];
  for (const [titre, liste] of [['Positifs douteux', pos.filter((x) => x.statut === 'douteux')], ['Positifs introuvables', pos.filter((x) => x.statut === 'introuvable')],
    ['Négatifs douteux', neg.filter((x) => x.statut === 'douteux')], ['Négatifs introuvables', neg.filter((x) => x.statut === 'introuvable')]]) {
    md.push(`## ${titre} (${liste.length})`, '');
    for (const x of liste) md.push(`- ${x.artiste} — ${x.titre} (${x.genre})${x.trouve ? ` → ${x.trouve.artiste} — ${x.trouve.titre} [${x.trouve.album}] (artiste ${x.trouve.note.artiste}/2, titre ${x.trouve.note.titre}/3${x.trouve.note.version ? ', autre version' : ''})` : ''}`);
    md.push('');
  }
  writeFileSync(join(DATA, 'rapport.md'), md.join('\n'));
  return resume;
}

// ---------- écritures (API GraphQL « pipe » de Deezer, relayée par le kit avec la session OAuth du compte) ----------
// Le jeton OAuth du kit n'est pas accepté par l'ancienne API REST (api.deezer.com répond « Invalid OAuth access token ») :
// tout passe par les mutations addTrackToFavorite, addArtistToFavorite, createPlaylist et addTracksToPlaylist.

let ecritures = 0;
async function gql(session, query, variables, ecriture = false) {
  for (let n = 0; n < 4; n++) {
    await attendreTour();
    const r = await session.pipe(query, variables).catch((e) => ({ status: 0, errors: [{ message: String(e) }] }));
    const message = (r.errors || []).map((e) => e.message).join(' ; ') || (r.status !== 200 ? `HTTP ${r.status} ${r.error || ''}` : '');
    if (message && (r.status === 502 || r.status === 429 || r.status === 0 || /rate|quota|too many/i.test(message)) && n < 3) {
      console.log(`  réponse ${r.status} (${message}), pause de 30 s`); await dormir(30_000); continue;
    }
    if (ecriture) {
      ecritures++;
      if (finDeLot(ecritures, rythme)) { console.log(`  ${ecritures} écritures : pause de ${rythme.pauseMs / 1000} s`); await dormir(rythme.pauseMs); }
    }
    return message && !r.data ? { erreur: { message } } : { data: r.data, erreur: message ? { message } : null };
  }
  return { erreur: { message: 'quota toujours atteint après 4 essais' } };
}

const noter = (quoi, erreur) => { etat.erreurs.push({ quoi, erreur, quand: new Date().toISOString() }); sauver(); console.log(`  ✗ ${quoi} : ${erreur.message}`); };
// Deezer répond par une erreur quand l'élément est déjà là : on la compte comme faite.
const dejaFait = (e) => /already|déjà|exist|duplicate/i.test(e?.message || '');

async function ecrire() {
  const compteAttendu = [...args].find((a) => a.startsWith('--compte='))?.slice(9);
  if (!compteAttendu) throw new Error('préciser le compte attendu, par exemple --compte=unaite-06 : rien n\'est écrit sans lui');
  const { ouvrirSession } = await import('./connexion.mjs');
  console.log('Connexion au compte de l\'équipe par le kit (http://localhost:3000)…');
  const session = await ouvrirSession({ captures: join(DATA, 'connexion') });
  try {
    const moi = await gql(session, 'query { me { id user { name } playlists(first: 100) { edges { node { id title } } } } }');
    const me = moi.data?.me;
    if (!me?.id) throw new Error(`lecture du compte impossible : ${moi.erreur?.message}`);
    console.log(`Compte connecté : id ${me.id}, nom « ${me.user?.name} »`);
    if (me.user?.name !== compteAttendu) throw new Error(`le compte connecté n'est pas « ${compteAttendu} » : arrêt avant toute écriture`);
    if (etat.compte && etat.compte !== me.id) throw new Error(`l'état local appartient au compte ${etat.compte} : arrêt`);
    etat.compte = me.id; sauver();

    const likes = aLiker(profil, etat.recherches, avecDouteux);
    const aFaire = likes.filter((id) => !etat.likes[id]);
    console.log(`Likes : ${likes.length - aFaire.length} déjà faits, ${aFaire.length} à faire.`);
    for (const [i, id] of aFaire.entries()) {
      const r = await gql(session, 'mutation($id: String!) { addTrackToFavorite(trackId: $id) { favoritedAt } }', { id: String(id) }, true);
      if (r.erreur && !dejaFait(r.erreur)) { noter(`like ${id}`, r.erreur); continue; }
      etat.likes[id] = true; sauver();
      if ((i + 1) % 20 === 0) console.log(`  ${i + 1}/${aFaire.length} likes`);
    }

    const suivis = aSuivre(profil, etat.recherches, avecDouteux).filter((id) => !etat.suivis[id]);
    console.log(`Suivis : ${suivis.length} à faire.`);
    for (const id of suivis) {
      const r = await gql(session, 'mutation($id: String!) { addArtistToFavorite(artistId: $id) { favoritedAt } }', { id: String(id) }, true);
      if (r.erreur && !dejaFait(r.erreur)) { noter(`suivi ${id}`, r.erreur); continue; }
      etat.suivis[id] = true; sauver();
    }

    const parNom = new Map((me.playlists?.edges || []).map((e) => [e.node.title, e.node.id]));
    const likees = likes.filter((id) => etat.likes[id]);
    const descriptions = Object.fromEntries(profil.playlists.map((d) => [d.nom, d.description]));
    const plan = [
      ...profil.playlists.map((def) => ({ nom: def.nom, titres: choisirPlaylist(def, profil, etat.recherches, likees) })),
      { nom: profil.playlistNegative, titres: titresNegatifs(profil, etat.recherches) },
    ];
    for (const { nom, titres } of plan) {
      const p = (etat.playlists[nom] ||= { id: null, ajoutes: [] });
      if (!p.id && parNom.has(nom)) { p.id = parNom.get(nom); sauver(); }
      if (!p.id) {
        // Privée : la playlist reste dans le compte de l'équipe, rien n'est publié.
        const input = { title: nom, description: descriptions[nom] || 'Signaux négatifs du profil de démo : à ne jamais recommander.', isPrivate: true, isCollaborative: false };
        const r = await gql(session, 'mutation($input: PlaylistCreateMutationInput!) { createPlaylist(input: $input) { playlist { id } } }', { input }, true);
        const id = r.data?.createPlaylist?.playlist?.id;
        if (!id) { noter(`playlist ${nom}`, r.erreur || { message: 'pas d\'id' }); continue; }
        p.id = id; sauver();
      }
      const manquants = titres.filter((id) => !p.ajoutes.includes(id));
      for (let i = 0; i < manquants.length; i += 25) {
        const paquet = manquants.slice(i, i + 25);
        const r = await gql(session, `mutation($input: PlaylistAddTracksMutationInput!) { addTracksToPlaylist(input: $input) {
          ... on PlaylistAddTracksOutput { addedTrackIds duplicatedTrackIds beyondLimitTrackIds } ... on PlaylistAddTracksError { isNotAllowed } } }`,
        { input: { playlistId: String(p.id), trackIds: paquet.map(String) } }, true);
        const out = r.data?.addTracksToPlaylist;
        if (!out || out.isNotAllowed || r.erreur) { noter(`playlist ${nom} (+${paquet.length})`, r.erreur || { message: out?.isNotAllowed ? 'ajout refusé (isNotAllowed)' : 'réponse vide' }); continue; }
        const faits = new Set([...out.addedTrackIds, ...out.duplicatedTrackIds].map(String));
        p.ajoutes.push(...paquet.filter((id) => faits.has(String(id))));
        if (out.beyondLimitTrackIds?.length) noter(`playlist ${nom}`, { message: `${out.beyondLimitTrackIds.length} titres au-delà de la limite` });
        sauver();
      }
      console.log(`Playlist ${nom} : ${p.ajoutes.length}/${titres.length} titres (id ${p.id}).`);
    }
  } finally {
    await session.fermer();
  }
}

await toutRechercher();
let resume = rapport();
console.log(JSON.stringify(resume, null, 2));
if (essai) {
  console.log(`Essai (--dry-run) : aucune écriture. Rapport dans ${join(DATA, 'rapport.md')}.`);
  console.log(`Seraient likés : ${aLiker(profil, etat.recherches, avecDouteux).length} titres ; suivis : ${aSuivre(profil, etat.recherches, avecDouteux).length} artistes.`);
} else {
  await ecrire();
  resume = rapport();
  console.log(JSON.stringify(resume, null, 2));
}
