// Tests du lot « profil » (ticket #25) : logique pure du remplissage du compte de démo, sans réseau.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  normaliser, cle, titrePropre, lireProfil, requetes, urlRecherche, noter, statut, choisir, delai, finDeLot,
  aLiker, aSuivre, titresNegatifs, choisirPlaylist, confirmerParContributeurs,
} from '../scripts/profil/logique.mjs';

const fichier = JSON.parse(readFileSync(new URL('../scripts/profil/deezer_seed_dataset.json', import.meta.url), 'utf8'));

function mini() {
  return {
    implementation_guidelines: { anti_ban_and_rate_limiting: { delay_between_requests_sec: [1.5, 3.0], batch_size: 60, pause_between_batches_sec: 120 } },
    positive_tracks: {
      rap_fr: [
        { artist: 'Damso', title: 'Macarena', follow_artist: true },
        { artist: 'Booba', title: 'DKR', follow_artist: false },
        { artist: 'damso', title: 'MACARENA', follow_artist: false }, // doublon
      ],
      rap_us: [{ artist: 'Drake', title: "God's Plan", follow_artist: true }],
      intrus: [{ artist: 'Johnny Cash', title: 'Hurt', follow_artist: true }], // aussi négatif
    },
    contextual_playlists: [{ playlist_name: 'AI_TEST', target_track_count: 2, source_genres: ['rap_fr', 'rap_us'], featured_artists: ['Drake'] }],
    negative_signals: { playlist_name: 'AI_NEGATIVE_EXCLUDE', tracks: [{ artist: 'Johnny Cash', title: 'Hurt', genre: 'country' }, { artist: 'Slayer', title: 'Raining Blood', genre: 'metal' }] },
  };
}

const res = (id, statutR = 'trouve', artisteId = id * 10, note = { artiste: 2, titre: 3, version: 0 }) => ({ id, statut: statutR, artisteId, note });

test('le fichier de Titouan : 260 positifs, 45 négatifs, 4 playlists, rythme 1,5-3 s et 2 min / 60', () => {
  const p = lireProfil(fichier);
  assert.equal(p.positifs.length, 260);
  assert.equal(p.negatifs.length, 45);
  assert.equal(p.playlists.length, 4);
  assert.equal(p.playlistNegative, 'AI_NEGATIVE_EXCLUDE');
  assert.deepEqual(p.rythme, { delaiMinMs: 1500, delaiMaxMs: 3000, lot: 60, pauseMs: 120000 });
  const negatives = new Set(p.negatifs.map((n) => n.cle));
  assert.ok(p.positifs.every((x) => !negatives.has(x.cle)), 'aucun positif ne recoupe un négatif');
});

test('lecture : doublons fusionnés (suivi conservé), positifs aussi négatifs exclus, fichier invalide refusé', () => {
  const p = lireProfil(mini());
  assert.deepEqual(p.positifs.map((x) => x.cle), ['damso|macarena', 'booba|dkr', "drake|god s plan"]);
  assert.equal(p.positifs[0].follow, true);
  assert.deepEqual(p.exclus.map((x) => x.title), ['Hurt']);
  assert.throws(() => lireProfil({}), /positive_tracks/);
  assert.throws(() => lireProfil({ positive_tracks: { a: [{ artist: 'x' }] }, negative_signals: { tracks: [] } }), /illisible/);
  assert.throws(() => lireProfil({ positive_tracks: {} }), /negative_signals/);
});

test('normalisation et titre nettoyé', () => {
  assert.equal(normaliser('Édith Piaf'), 'edith piaf');
  assert.equal(normaliser('A$AP Rocky'), 'asap rocky');
  assert.equal(normaliser('Earth, Wind & Fire'), 'earth wind and fire');
  assert.equal(cle('Tyler, The Creator', 'EARFQUAKE'), 'tyler the creator|earfquake');
  assert.equal(titrePropre('Θ. Macarena'), 'Macarena');
  assert.equal(titrePropre('Superhero (Heroes & Villains)'), 'Superhero');
  assert.equal(titrePropre("F**kin' Problems"), 'Problems');
});

test('requêtes : stricte, stricte nettoyée, puis libre ; guillemets retirés ; URL encodée', () => {
  assert.deepEqual(requetes('Booba', 'DKR'), ['artist:"Booba" track:"DKR"', 'Booba DKR', 'track:"DKR"']);
  assert.deepEqual(requetes('Metro Boomin', 'Superhero (Heroes & Villains)'), [
    'artist:"Metro Boomin" track:"Superhero (Heroes & Villains)"', 'artist:"Metro Boomin" track:"Superhero"',
    'Metro Boomin Superhero (Heroes & Villains)', 'Metro Boomin Superhero', 'track:"Superhero (Heroes & Villains)"',
  ]);
  assert.equal(requetes('A "B"', 'x')[0], 'artist:"A  B" track:"x"');
  const u = new URL(urlRecherche('artist:"Ninho" track:"Jefe"'));
  assert.equal(u.origin + u.pathname, 'https://api.deezer.com/search');
  assert.equal(u.searchParams.get('q'), 'artist:"Ninho" track:"Jefe"');
});

test('notation et choix du résultat : bon artiste et bon titre, pas de reprise ni de live', () => {
  const voulu = { artist: 'Michael Jackson', title: 'Billie Jean' };
  const liste = [
    { id: 1, type: 'track', title: 'Billie Jean', artist: { id: 9, name: 'Tribute Band' }, album: { title: 'Hits' }, rank: 900000 },
    { id: 2, type: 'track', title: 'Billie Jean (Live)', title_short: 'Billie Jean', artist: { id: 5, name: 'Michael Jackson' }, album: { title: 'Live' }, rank: 800000 },
    { id: 3, type: 'track', title: 'Billie Jean', artist: { id: 5, name: 'Michael Jackson' }, album: { title: 'Thriller' }, rank: 700000 },
  ];
  const r = choisir(liste, voulu);
  assert.equal(r.id, 3);
  assert.equal(r.statut, 'trouve');
  assert.equal(r.artisteId, 5);
  assert.equal(choisir([], voulu), null);
  assert.equal(statut(noter(liste[0], voulu)), 'douteux'); // bon titre, autre artiste
  assert.equal(statut(noter(liste[1], voulu)), 'douteux'); // version live
  assert.equal(statut(noter({ title: 'Thriller', artist: { name: 'Michael Jackson' } }, voulu)), 'introuvable');
  assert.equal(statut(noter({ title: 'sentaDONA (Remix) s2', artist: { name: 'Luísa Sonza' } }, { artist: 'Luísa Sonza', title: 'sentaDONA (Remix)' })), 'douteux');
});

test('les signaux négatifs ne sont jamais likés, même quand un positif tombe sur le même titre Deezer', () => {
  const p = lireProfil(mini());
  const resolus = {
    'damso|macarena': res(1), 'booba|dkr': res(2, 'douteux'), 'drake|god s plan': res(66),
    'johnny cash|hurt': res(66), 'slayer|raining blood': res(77, 'douteux'),
  };
  assert.deepEqual(aLiker(p, resolus), [1]);
  assert.deepEqual(aLiker(p, resolus, true), [1, 2]);
  const titreVoisin = { ...resolus, 'booba|dkr': res(2, 'douteux', 20, { artiste: 2, titre: 1, version: 0 }) };
  assert.deepEqual(aLiker(p, titreVoisin, true), [1], 'un titre seulement voisin n’est jamais liké');
  assert.deepEqual(titresNegatifs(p, resolus), [66, 77]);
  assert.deepEqual(aSuivre(p, resolus), [10, 660]);
  const mauvaisArtiste = { ...resolus, 'damso|macarena': res(1, 'trouve', 10, { artiste: 0, titre: 3, version: 0 }) };
  assert.deepEqual(aSuivre(p, mauvaisArtiste), [660]);
});

test('playlist de contexte : vedettes d’abord, titres likés seulement, taille respectée', () => {
  const p = lireProfil(mini());
  const resolus = { 'damso|macarena': res(1), 'booba|dkr': res(2), 'drake|god s plan': res(3) };
  assert.deepEqual(choisirPlaylist(p.playlists[0], p, resolus, [1, 2, 3]), [3, 1]);
  assert.deepEqual(choisirPlaylist(p.playlists[0], p, resolus, [2]), [2]);
});

test('rythme : délai entre 1,5 et 3 s, grande pause toutes les 60 écritures', () => {
  const r = lireProfil(mini()).rythme;
  assert.equal(delai(r, () => 0), 1500);
  assert.equal(delai(r, () => 0.999999), 3000);
  assert.equal(finDeLot(59, r), false);
  assert.equal(finDeLot(60, r), true);
  assert.equal(finDeLot(0, r), false);
});

test('featuring : confirmé par les contributeurs, l\'artiste suivi est l\'invité ; un homonyme reste douteux', () => {
  const voulu = { artist: 'Tyler, The Creator', title: 'After The Storm' };
  const r = choisir([{ id: 7, type: 'track', title: 'After The Storm', artist: { id: 1, name: 'Kali Uchis' } }], voulu);
  assert.equal(r.statut, 'douteux');
  const ok = confirmerParContributeurs(r, [{ id: 1, name: 'Kali Uchis' }, { id: 2, name: 'Tyler, The Creator' }], voulu);
  assert.equal(ok.statut, 'trouve');
  assert.equal(ok.artisteId, 2);
  assert.equal(confirmerParContributeurs(r, [{ id: 3, name: 'Code Red' }], voulu).statut, 'douteux');
  const album = { id: 8, type: 'track', title: "F**kin' Problems (feat. Drake)", title_short: "F**kin' Problems", artist: { name: 'A$AP Rocky' }, album: { title: 'LONG.LIVE.A$AP' } };
  assert.equal(choisir([album], { artist: 'A$AP Rocky', title: "F**kin' Problems" }).statut, 'trouve', 'le nom de l\'album ne fait pas un live');
});

test('choix : un bon titre chez un autre artiste passe avant un autre titre du bon artiste', () => {
  const voulu = { artist: 'MC Ryan SP', title: 'Tubarão Te Amo' };
  const r = choisir([
    { id: 1, type: 'track', title: 'Revoada do Tubarão 3', artist: { name: 'MC Ryan SP' } },
    { id: 2, type: 'track', title: 'Tubarão Te Amo', artist: { name: 'Dj LK da Escócia' } },
  ], voulu);
  assert.equal(r.id, 2);
  assert.equal(r.statut, 'douteux');
});
