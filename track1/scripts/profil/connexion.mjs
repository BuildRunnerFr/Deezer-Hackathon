// Connexion headless au compte Premium de l'équipe à travers le kit (track1 lancé sur http://localhost:3000, seul retour
// OAuth accepté par l'application). Les identifiants viennent de process.env (DEEZER_PREMIUM_EMAIL, DEEZER_PREMIUM_PASSWORD),
// passés par `node --env-file=…` : rien n'est lu dans un fichier, rien n'est imprimé. Le jeton reste en mémoire du processus.
import { chromium } from 'playwright';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

const KIT = 'http://localhost:3000';

/**
 * Ouvre une session OAuth sur le kit et renvoie `jeton()` (un jeton d'accès frais, demandé à /api/token, que le kit
 * rafraîchit lui-même près de l'expiration) et `fermer()`. `captures` : dossier des captures d'écran en cas d'échec.
 */
export async function ouvrirSession({ captures }) {
  const email = process.env.DEEZER_PREMIUM_EMAIL, motDePasse = process.env.DEEZER_PREMIUM_PASSWORD;
  if (!email || !motDePasse) throw new Error('DEEZER_PREMIUM_EMAIL et DEEZER_PREMIUM_PASSWORD absents : lancer avec node --env-file=<.env du kit>');
  mkdirSync(captures, { recursive: true });
  const navigateur = await chromium.launch({ executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined });
  const ctx = await navigateur.newContext({
    viewport: { width: 1280, height: 860 }, locale: 'fr-FR',
    userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
  });
  const p = await ctx.newPage();
  const capture = (nom) => p.screenshot({ path: join(captures, `${nom}.png`) }).catch(() => {});
  const fermer = () => navigateur.close().catch(() => {});
  try {
    await p.goto(`${KIT}/`, { waitUntil: 'domcontentloaded' });
    await p.waitForTimeout(1500);
    const bouton = p.getByRole('button', { name: /connect|log ?in|sign ?in/i }).or(p.getByRole('link', { name: /connect|log ?in|sign ?in/i }));
    if (!(await bouton.count())) throw new Error('bouton de connexion du kit introuvable');
    await bouton.first().click();
    await p.waitForLoadState('domcontentloaded');
    await p.waitForTimeout(4000);
    for (const t of ['Refuser', 'Tout refuser', 'Reject all', 'Accepter']) {
      const c = p.getByRole('button', { name: t, exact: true });
      if (await c.count()) { await c.first().click().catch(() => {}); await p.waitForTimeout(1000); break; }
    }
    const champ = p.locator('input[type=email], input[name=email], input[name=login], #login_mail');
    if (await champ.count()) {
      await champ.first().fill(email);
      if (!(await p.locator('input[type=password]').count())) { await p.keyboard.press('Enter'); await p.waitForTimeout(3000); }
      await p.locator('input[type=password]').first().fill(motDePasse);
      const fini = () => !p.url().includes('account.deezer.com') || !p.url().includes('/login');
      // Deezer affiche une vérification anti-robot (environ 30 s), puis il faut recliquer « Se connecter ».
      for (let i = 0; i < 3 && !fini(); i++) {
        await p.getByRole('button', { name: /^(se connecter|log in)$/i }).first().click().catch(() => {});
        await p.waitForTimeout(3000);
        await p.getByText(/Vérification de sécurité en cours/i).waitFor({ state: 'hidden', timeout: 90_000 }).catch(() => {});
        await p.waitForTimeout(5000);
      }
      const ok = p.getByRole('button', { name: /accepter|autoriser|accept|allow|continuer|continue/i });
      if (!p.url().startsWith(KIT) && (await ok.count())) { await ok.first().click(); await p.waitForTimeout(5000); }
    }
    if (!p.url().startsWith(KIT)) await p.waitForURL((u) => u.href.startsWith(KIT), { timeout: 30_000 }).catch(() => {});
    const session = await p.evaluate(() => fetch('/api/session').then((r) => r.json()));
    if (!session.authenticated) { await capture('echec-connexion'); throw new Error('connexion OAuth non aboutie (capture dans data/profil/connexion/)'); }
    const jeton = async () => {
      const r = await p.evaluate(async () => {
        const s = await fetch('/api/session').then((x) => x.json());
        const x = await fetch('/api/token', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: '{}' });
        return x.ok ? (await x.json()).access_token : null;
      });
      if (!r) throw new Error('le kit ne rend plus de jeton (session expirée ?)');
      return r;
    };
    // Requête GraphQL (API pipe de Deezer) relayée par le kit : le jeton ne quitte pas le serveur du kit.
    const pipe = async (query, variables) => p.evaluate(async ({ query, variables }) => {
      const s = await fetch('/api/session').then((x) => x.json());
      const x = await fetch('/api/pipe', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-CSRF-Token': s.csrf }, body: JSON.stringify({ query, ...(variables ? { variables } : {}) }) });
      return { status: x.status, ...(await x.json().catch(() => ({}))) };
    }, { query, variables });
    return { jeton, pipe, fermer };
  } catch (e) {
    await capture('echec');
    await fermer();
    throw e;
  }
}
