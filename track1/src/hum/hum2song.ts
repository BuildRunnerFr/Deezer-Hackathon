// hum2song : second avis local du fredonnement. Le serveur Python (scripts/hum/h2s.py serveur, `npm run hum2song`)
// garde les modèles en mémoire et compare l'air à l'index de mélodies. Serveur absent, lent ou en erreur : liste vide,
// et la route répond comme sans lui. Réglage : HUM2SONG_URL (défaut http://127.0.0.1:3317 ; « off » le coupe).
export const HUM2SONG_URL = 'http://127.0.0.1:3317';
// 6 s : une recherche prend 0,3 à 2 s ; à 3 s, un Mac chargé faisait perdre le second avis. ACRCloud, en parallèle, a 10 s.
export const HUM2SONG_TIMEOUT_MS = 6000;

// score : similarité cosinus entre le vecteur du fredonnement et la meilleure fenêtre du titre (1 = identique).
// boost : bonus de classement d'un titre de la démo (index-demo.npz) ; score reste le score mesuré.
export type Hum2songMatch = {trackId: number; title: string; artist: string; score: number; boost?: number};

export async function identifyWithHum2song(
  wav: Buffer, env: Record<string, string | undefined> = process.env, fetcher: typeof fetch = fetch, timeoutMs = HUM2SONG_TIMEOUT_MS,
): Promise<Hum2songMatch[]> {
  const base = (env.HUM2SONG_URL ?? '').trim() || HUM2SONG_URL;
  if (base === 'off') return [];
  try {
    const response = await fetcher(`${base.replace(/\/+$/, '')}/chercher`, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(timeoutMs),
      headers: {'Content-Type': 'audio/wav'}, body: new Uint8Array(wav),
    });
    if (!response.ok) return [];
    const data = await response.json() as {candidates?: any[]};
    return (Array.isArray(data?.candidates) ? data.candidates : [])
      .map(c => ({trackId: Number(c?.trackId), title: String(c?.title || ''), artist: String(c?.artist || ''), score: Number(c?.score),
        ...(Number(c?.boost) > 0 ? {boost: Math.min(Number(c.boost), 0.1)} : {})}))
      .filter(c => Number.isSafeInteger(c.trackId) && c.trackId > 0 && Number.isFinite(c.score))
      .sort((a, b) => b.score + (b.boost ?? 0) - a.score - (a.boost ?? 0)).slice(0, 5);
  } catch (error) { // serveur non lancé : silencieux ; serveur trop lent : dit dans le terminal de l'application
    if ((error as Error)?.name === 'TimeoutError') console.warn(`hum2song : pas de réponse en ${timeoutMs} ms`);
    return [];
  }
}
