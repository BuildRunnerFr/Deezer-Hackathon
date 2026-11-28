// Fausse API /api/plan et /api/why pour la page de dev, activée par ?faux=1.
// Sert à jouer l'étape 2 sans le planificateur ; titres et artistes inventés.

function hash(value) {
  let h = 2166136261;
  for (const c of String(value)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return (h >>> 0) / 4294967295;
}

const TITLES = ['Nuit claire', 'Quai 9', 'Ligne 2', 'Pluie fine', 'Brise', 'Contre-jour', 'Saudade', 'Asphalte', 'Néons', 'Marée'];

export function fakePlan(params) {
  const queries = [
    { role: 'from', query: params.get('from') },
    ...params.getAll('via').map((query) => ({ role: 'via', query })),
    { role: 'to', query: params.get('to') },
  ];
  const unknown = queries.find((q) => !q.query || /inconnu/i.test(q.query));
  if (unknown) return { status: 400, body: { error: 'zone_inconnue', query: unknown?.query ?? '' } };
  const anchors = queries.map((q, i) => ({ x: 0.1 + (0.8 * i) / (queries.length - 1), y: 0.2 + hash(q.query) * 0.6 }));
  const stops = [];
  const tracks = [];
  let artistId = 1000;
  queries.forEach((q, i) => {
    const label = q.query.replace(/^\p{Ll}/u, (c) => c.toUpperCase());
    stops.push({ role: q.role, query: q.query, label, artistId: artistId + 1 });
    const count = i === queries.length - 1 ? 1 : 4;
    for (let k = 0; k < count; k++) {
      artistId++;
      const a = anchors[i];
      const b = anchors[Math.min(i + 1, anchors.length - 1)];
      const f = k / 4;
      tracks.push({
        id: artistId * 10,
        artistId,
        title: TITLES[(artistId + k) % TITLES.length],
        artist: `Artiste ${label} ${k + 1}`,
        why: k === 0 ? `Le cœur de la zone « ${label} ».` : `Fait le pont entre ${label} et la suite du trajet.`,
        ...(k === 0 ? { stop: label } : {}),
        ...(k === 2 && i === 1 ? { underground: true } : {}),
        x: a.x + (b.x - a.x) * f + (hash(`${artistId}j`) - 0.5) * 0.05,
        y: a.y + (b.y - a.y) * f + (hash(`${artistId}k`) - 0.5) * 0.08,
      });
    }
  });
  return { status: 200, body: { tracks, artistIds: tracks.map((t) => t.artistId), stops, minutes: Number(params.get('minutes')) || tracks.length * 3 } };
}

export function installFakeApi() {
  const real = window.fetch.bind(window);
  window.fetch = async (input, init) => {
    const url = new URL(typeof input === 'string' ? input : input.url, location.href);
    if (url.pathname === '/api/plan') {
      const { status, body } = fakePlan(url.searchParams);
      return new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
    }
    if (url.pathname === '/api/why') {
      return new Response(JSON.stringify({ id: url.searchParams.get('id'), why: 'Ce titre relie les deux étapes voisines du trajet (réponse factice).' }), { headers: { 'content-type': 'application/json' } });
    }
    return real(input, init);
  };
}
