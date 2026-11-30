// Vidéo de présentation de « Parle à Deezer » : 32 s, 1920 × 1080, sans son.
// Les scènes 3 et 4 rejouent de vraies images de l'appli (public/seq/, filmées par un navigateur automatique) ;
// les autres sont dessinées ici, avec les captures réelles de public/cap/.
import React from 'react';
import {
  AbsoluteFill, Img, Sequence, continueRender, delayRender, interpolate, random, spring, staticFile,
  useCurrentFrame, useVideoConfig, Easing,
} from 'remotion';

const VIOLET = '#A238FF';
const FOND = '#0b0a10';
const TEXTE = '#ffffff';
const DOUX = '#b9b3c9';
const TITRE = "'Space Grotesk', sans-serif";
const CORPS = "'Poppins', sans-serif";

// ---- polices (fichiers locaux, licence OFL) ----
const attente = delayRender('polices');
Promise.all([
  ['Space Grotesk', 'fonts/space-grotesk.woff2', '300 700'],
  ['Poppins', 'fonts/poppins-400.woff2', '400'],
  ['Poppins', 'fonts/poppins-500.woff2', '500'],
  ['Poppins', 'fonts/poppins-600.woff2', '600'],
].map(([famille, fichier, weight]) => new FontFace(famille, `url(${staticFile(fichier)}) format('woff2')`, { weight }).load().then((f) => document.fonts.add(f))))
  .then(() => continueRender(attente), () => continueRender(attente));

// ---- durées des scènes, en images (30 par seconde) ----
const S = { intro: 105, fredonner: 150, naissance: 165, voyage: 240, trio: 180, fin: 120 };
const DEBUT = {};
let curseur = 0;
for (const [nom, n] of Object.entries(S)) { DEBUT[nom] = curseur; curseur += n; }
export const DUREE = curseur;

const clamp = { extrapolateLeft: 'clamp', extrapolateRight: 'clamp' };
const doux = Easing.bezier(0.22, 1, 0.36, 1);

/** Fondu d'entrée et de sortie d'une scène. */
const Scene = ({ duree, children }) => {
  const f = useCurrentFrame();
  const opacity = interpolate(f, [0, 14, duree - 12, duree], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ opacity }}>{children}</AbsoluteFill>;
};

/** Ciel d'étoiles discret, le même d'un bout à l'autre. */
const Ciel = ({ force = 1 }) => {
  const f = useCurrentFrame();
  const etoiles = React.useMemo(() => Array.from({ length: 150 }, (_, i) => ({
    x: random(`x${i}`) * 1920, y: random(`y${i}`) * 1080, r: 0.6 + random(`r${i}`) * 1.6, p: random(`p${i}`) * 6.28, v: 0.02 + random(`v${i}`) * 0.05,
  })), []);
  return (
    <AbsoluteFill style={{ background: `radial-gradient(1200px 800px at 50% 42%, #1a1030 0%, ${FOND} 62%)` }}>
      <svg width="1920" height="1080">
        {etoiles.map((e, i) => (
          <circle key={i} cx={e.x} cy={e.y - f * e.v * 4} r={e.r} fill="#fff" opacity={force * (0.18 + 0.32 * (0.5 + 0.5 * Math.sin(e.p + f * 0.06)))} />
        ))}
      </svg>
    </AbsoluteFill>
  );
};

/** Le bouton de l'agent : un rond violet, des barres qui battent, des ondes qui partent. */
const Bouton = ({ taille = 220, battement = 1 }) => {
  const f = useCurrentFrame();
  const barres = [0.42, 0.72, 1, 0.72, 0.42];
  return (
    <div style={{ position: 'relative', width: taille, height: taille }}>
      {[0, 1, 2].map((k) => {
        const t = ((f + k * 22) % 66) / 66;
        return <div key={k} style={{ position: 'absolute', inset: 0, borderRadius: '50%', border: `2px solid ${VIOLET}`, transform: `scale(${1 + t * 0.9})`, opacity: (1 - t) * 0.55 }} />;
      })}
      <div style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: `radial-gradient(circle at 35% 30%, #c77dff, ${VIOLET} 55%, #7a1fd1)`, boxShadow: `0 0 90px ${VIOLET}88, 0 20px 60px #0009`, display: 'flex', alignItems: 'center', justifyContent: 'center', gap: taille * 0.045 }}>
        {barres.map((b, i) => {
          const h = taille * 0.42 * b * (0.62 + 0.38 * battement * Math.abs(Math.sin(f * 0.19 + i * 0.9)));
          return <div key={i} style={{ width: taille * 0.07, height: h, borderRadius: taille, background: '#fff' }} />;
        })}
      </div>
    </div>
  );
};

/** Texte qui monte en fondu. */
const Monte = ({ depuis = 0, children, style }) => {
  const f = useCurrentFrame();
  const t = interpolate(f, [depuis, depuis + 22], [0, 1], { ...clamp, easing: doux });
  return <div style={{ opacity: t, transform: `translateY(${(1 - t) * 34}px)`, ...style }}>{children}</div>;
};

const Etape = ({ n, titre }) => (
  <Monte depuis={4} style={{ position: 'absolute', left: 90, top: 56, display: 'flex', alignItems: 'center', gap: 18 }}>
    <div style={{ width: 54, height: 54, borderRadius: '50%', background: VIOLET, color: '#fff', fontFamily: TITRE, fontWeight: 700, fontSize: 28, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{n}</div>
    <div style={{ fontFamily: TITRE, fontWeight: 600, fontSize: 40, color: TEXTE, letterSpacing: -0.5 }}>{titre}</div>
  </Monte>
);

const Legende = ({ depuis = 10, children }) => (
  <Monte depuis={depuis} style={{ position: 'absolute', left: 0, right: 0, bottom: 46, display: 'flex', justifyContent: 'center' }}>
    <div style={{ fontFamily: CORPS, fontWeight: 500, fontSize: 34, color: TEXTE, background: '#15121fee', border: '1px solid #ffffff22', borderRadius: 999, padding: '18px 38px', boxShadow: '0 18px 50px #000a' }}>{children}</div>
  </Monte>
);

// ---------------------------------------------------------------- 1. Ouverture
const Intro = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pose = spring({ frame: f - 4, fps, config: { damping: 14, mass: 0.9 } });
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
      <div style={{ transform: `scale(${0.4 + 0.6 * pose})`, opacity: pose }}><Bouton /></div>
      <Monte depuis={18} style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 132, color: TEXTE, letterSpacing: -4, marginTop: 54 }}>Parle à Deezer</Monte>
      <Monte depuis={30} style={{ fontFamily: CORPS, fontSize: 40, color: DOUX, marginTop: 10, textAlign: 'center', lineHeight: 1.35 }}>
        Un agent dans l’appli : on lui parle, on lui fredonne un air, il agit.
      </Monte>
      <Monte depuis={44} style={{ fontFamily: CORPS, fontWeight: 500, fontSize: 24, color: VIOLET, marginTop: 38, letterSpacing: 3, textTransform: 'uppercase' }}>
        Hackathon Deezer × Unaite · novembre 2026
      </Monte>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 2. Fredonner
const Fredonner = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const trouve = spring({ frame: f - 78, fps, config: { damping: 16 } });
  const points = 46;
  return (
    <AbsoluteFill>
      <Img src={staticFile('cap/accueil.jpg')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', filter: 'blur(10px) brightness(0.32)', transform: 'scale(1.06)' }} />
      <Etape n="1" titre="Fredonner un air" />
      <AbsoluteFill style={{ flexDirection: 'row', alignItems: 'center', padding: '0 130px', gap: 90 }}>
        <div style={{ flex: 1 }}>
          <Monte depuis={10} style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 86, color: TEXTE, letterSpacing: -2.5, lineHeight: 1.05 }}>« C’est quoi<br />cette musique<br />déjà ? »</Monte>
          <Monte depuis={24} style={{ fontFamily: CORPS, fontSize: 34, color: DOUX, marginTop: 34, lineHeight: 1.45 }}>On fredonne quelques secondes.<br />L’agent retrouve le titre.</Monte>
        </div>
        <div style={{ width: 760, position: 'relative', height: 520 }}>
          {/* la carte d'écoute */}
          <div style={{ position: 'absolute', inset: '70px 0 auto 0', background: '#17141f', border: '1px solid #ffffff26', borderRadius: 28, padding: '34px 40px 40px', boxShadow: '0 40px 90px #000c', opacity: 1 - trouve, transform: `scale(${1 - 0.06 * trouve})` }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, fontFamily: CORPS, fontWeight: 500, fontSize: 30, color: TEXTE }}>
              <div style={{ width: 14, height: 14, borderRadius: '50%', background: VIOLET, opacity: 0.5 + 0.5 * Math.sin(f * 0.3) }} /> À l’écoute
            </div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, height: 170, marginTop: 26 }}>
              {Array.from({ length: points }, (_, i) => {
                const onde = Math.abs(Math.sin(f * 0.21 + i * 0.55)) * (0.35 + 0.65 * Math.abs(Math.sin(f * 0.05 + i * 0.17)));
                const h = 12 + 140 * onde * interpolate(f, [6, 26], [0, 1], clamp);
                return <div key={i} style={{ flex: 1, height: h, borderRadius: 99, background: i % 5 === 0 ? VIOLET : '#fff' }} />;
              })}
            </div>
            <div style={{ fontFamily: CORPS, fontSize: 26, color: DOUX, marginTop: 20 }}>la la la, la-la la…</div>
          </div>
          {/* la fiche du son trouvé */}
          <div style={{ position: 'absolute', inset: '40px 0 auto 0', background: '#17141f', border: `1px solid ${VIOLET}88`, borderRadius: 28, padding: 40, boxShadow: `0 40px 90px #000c, 0 0 80px ${VIOLET}33`, opacity: trouve, transform: `translateY(${(1 - trouve) * 40}px)` }}>
            <div style={{ fontFamily: CORPS, fontWeight: 600, fontSize: 22, color: VIOLET, letterSpacing: 3, textTransform: 'uppercase' }}>Trouvé en fredonnant</div>
            <div style={{ display: 'flex', gap: 30, marginTop: 26, alignItems: 'center' }}>
              <div style={{ width: 170, height: 170, borderRadius: 18, background: 'linear-gradient(135deg, #ffd23f, #ff7a59 55%, #a238ff)', display: 'flex', alignItems: 'center', justifyContent: 'center', fontSize: 84 }}>♪</div>
              <div>
                <div style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 52, color: TEXTE, letterSpacing: -1.2 }}>Menina de Vermelho</div>
                <div style={{ fontFamily: CORPS, fontSize: 32, color: DOUX, marginTop: 6 }}>MC Menor JP</div>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 16, marginTop: 34 }}>
              <div style={{ fontFamily: CORPS, fontWeight: 600, fontSize: 26, color: '#fff', background: VIOLET, borderRadius: 999, padding: '16px 30px' }}>Voir sur la galaxie</div>
              <div style={{ fontFamily: CORPS, fontWeight: 500, fontSize: 26, color: TEXTE, border: '1px solid #ffffff44', borderRadius: 999, padding: '16px 30px' }}>Pas ça</div>
            </div>
          </div>
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  );
};

// ---------------------------------------------------------------- 3 et 4. Les vraies images de l'appli
/** Rejoue une suite d'images filmées (une toutes les 16,7 ms) dans un cadre, de `deMs` à `aMs`. */
const Film = ({ nom, total, deMs, aMs, duree, zoom = [1, 1.05], origine = '50% 50%' }) => {
  const f = useCurrentFrame();
  const ms = interpolate(f, [0, duree - 1], [deMs, aMs], clamp);
  const i = Math.max(0, Math.min(total - 1, Math.round(ms / (1000 / 60))));
  const z = interpolate(f, [0, duree], zoom, { ...clamp, easing: Easing.inOut(Easing.cubic) });
  const entree = interpolate(f, [0, 20], [0, 1], { ...clamp, easing: doux });
  return (
    <div style={{ position: 'absolute', left: 240, top: 138, width: 1440, height: 900, borderRadius: 22, overflow: 'hidden', border: '1px solid #ffffff2e', boxShadow: `0 50px 120px #000d, 0 0 120px ${VIOLET}22`, transform: `translateY(${(1 - entree) * 30}px) scale(${0.97 + 0.03 * entree})`, background: '#000' }}>
      <Img src={staticFile(`seq/${nom}/${String(i).padStart(4, '0')}.jpg`)} style={{ width: '100%', height: '100%', transform: `scale(${z})`, transformOrigin: origine }} />
    </div>
  );
};

const Naissance = () => (
  <AbsoluteFill>
    <Etape n="2" titre="Le son naît sur la galaxie" />
    <Film nom="naissance" total={706} deMs={250} aMs={5600} duree={S.naissance} zoom={[1.0, 1.12]} origine="57% 48%" />
    <Legende depuis={70}>Une carte où deux titres qui se ressemblent à l’écoute sont voisins</Legende>
  </AbsoluteFill>
);

const Voyage = () => (
  <AbsoluteFill>
    <Etape n="3" titre="Demander un voyage" />
    <Film nom="voyage" total={594} deMs={700} aMs={9883} duree={S.voyage} zoom={[1.0, 1.04]} origine="52% 46%" />
    <Legende depuis={14}>« Je pars de Paris, je rejoins mes potes à São Paulo. »</Legende>
  </AbsoluteFill>
);

// ---------------------------------------------------------------- 5. Et aussi
const Carte = ({ k, image, taille, pos, titre, texte }) => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const t = spring({ frame: f - 10 - k * 9, fps, config: { damping: 15 } });
  return (
    <div style={{ width: 560, opacity: t, transform: `translateY(${(1 - t) * 70}px)` }}>
      <div style={{ width: 560, height: 420, borderRadius: 22, border: '1px solid #ffffff2e', boxShadow: '0 30px 80px #000c', backgroundImage: `url(${staticFile(image)})`, backgroundSize: taille, backgroundPosition: pos, backgroundRepeat: 'no-repeat', backgroundColor: '#000' }} />
      <div style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 40, color: TEXTE, marginTop: 28, letterSpacing: -0.8 }}>{titre}</div>
      <div style={{ fontFamily: CORPS, fontSize: 27, color: DOUX, marginTop: 8, lineHeight: 1.4 }}>{texte}</div>
    </div>
  );
};

const Trio = () => (
  <AbsoluteFill>
    <Etape n="4" titre="Et aussi" />
    <AbsoluteFill style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 50, paddingTop: 60 }}>
      <Carte k={0} image="cap/fiche.jpg" taille="1600px auto" pos="-200px -430px" titre="« C’est qui ? »" texte="La fiche de l’artiste, vérifiée et lue à voix haute." />
      <Carte k={1} image="cap/soiree.jpg" taille="814px auto" pos="-204px -56px" titre="Soirée" texte="Chacun pose un son : un mix qui plaît à tout le groupe." />
      <Carte k={2} image="cap/galaxie.jpg" taille="1120px auto" pos="-364px -91px" titre="Ma galaxie" texte="La carte de ses écoutes, et son récap de l’année." />
    </AbsoluteFill>
  </AbsoluteFill>
);

// ---------------------------------------------------------------- 6. Fin
const Fin = () => {
  const outils = ['SDK Deezer', 'API GraphQL', 'Voix Gradium', 'Gemini', 'ACRCloud', 'hum2song'];
  const f = useCurrentFrame();
  return (
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center', flexDirection: 'column' }}>
      <Bouton taille={120} battement={0.6} />
      <Monte depuis={8} style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 84, color: TEXTE, letterSpacing: -2.5, marginTop: 40 }}>Construit en un week-end</Monte>
      <div style={{ display: 'flex', gap: 16, marginTop: 40, justifyContent: 'center', whiteSpace: 'nowrap' }}>
        {outils.map((o, i) => {
          const t = interpolate(f, [20 + i * 5, 36 + i * 5], [0, 1], { ...clamp, easing: doux });
          return <div key={o} style={{ opacity: t, transform: `translateY(${(1 - t) * 20}px)`, fontFamily: CORPS, fontWeight: 500, fontSize: 30, color: TEXTE, border: '1px solid #ffffff33', background: '#ffffff0d', borderRadius: 999, padding: '14px 30px' }}>{o}</div>;
        })}
      </div>
      <Monte depuis={56} style={{ fontFamily: CORPS, fontSize: 30, color: DOUX, marginTop: 54 }}>Équipe Double track · Titouan, Nicolas, Ethan, Adem</Monte>
      <Monte depuis={66} style={{ fontFamily: CORPS, fontWeight: 600, fontSize: 32, color: VIOLET, marginTop: 16 }}>github.com/BuildRunnerFr/Deezer-Hackathon</Monte>
    </AbsoluteFill>
  );
};

/** L'affiche de la vidéo pour la page d'accueil du dépôt : une image du voyage, un bouton de lecture. */
export const Affiche = () => (
  <AbsoluteFill style={{ background: FOND }}>
    <Img src={staticFile('seq/voyage/0560.jpg')} style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover', objectPosition: '50% 30%' }} />
    <AbsoluteFill style={{ background: 'linear-gradient(180deg, #0b0a1000 30%, #0b0a10d9 100%), radial-gradient(900px 520px at 50% 50%, #0b0a1099, #0b0a1000)' }} />
    <AbsoluteFill style={{ alignItems: 'center', justifyContent: 'center' }}>
      <div style={{ width: 190, height: 190, borderRadius: '50%', background: `radial-gradient(circle at 35% 30%, #c77dff, ${VIOLET} 55%, #7a1fd1)`, boxShadow: `0 0 0 14px #ffffff26, 0 0 120px ${VIOLET}aa, 0 30px 80px #000c`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
        <svg width="78" height="78" viewBox="0 0 24 24"><path d="M8 5.5v13a1 1 0 0 0 1.5.86l11-6.5a1 1 0 0 0 0-1.72l-11-6.5A1 1 0 0 0 8 5.5z" fill="#fff" /></svg>
      </div>
    </AbsoluteFill>
    <div style={{ position: 'absolute', left: 70, right: 70, bottom: 58, display: 'flex', alignItems: 'baseline', justifyContent: 'space-between' }}>
      <div style={{ fontFamily: TITRE, fontWeight: 700, fontSize: 76, color: TEXTE, letterSpacing: -2 }}>Parle à Deezer</div>
      <div style={{ fontFamily: CORPS, fontWeight: 500, fontSize: 34, color: TEXTE, background: '#15121fee', border: '1px solid #ffffff33', borderRadius: 999, padding: '12px 28px' }}>▶ La vidéo · 32 s</div>
    </div>
  </AbsoluteFill>
);

export const Presentation = () => (
  <AbsoluteFill style={{ background: FOND }}>
    <Ciel />
    <Sequence from={DEBUT.intro} durationInFrames={S.intro}><Scene duree={S.intro}><Intro /></Scene></Sequence>
    <Sequence from={DEBUT.fredonner} durationInFrames={S.fredonner}><Scene duree={S.fredonner}><Fredonner /></Scene></Sequence>
    <Sequence from={DEBUT.naissance} durationInFrames={S.naissance}><Scene duree={S.naissance}><Naissance /></Scene></Sequence>
    <Sequence from={DEBUT.voyage} durationInFrames={S.voyage}><Scene duree={S.voyage}><Voyage /></Scene></Sequence>
    <Sequence from={DEBUT.trio} durationInFrames={S.trio}><Scene duree={S.trio}><Trio /></Scene></Sequence>
    <Sequence from={DEBUT.fin} durationInFrames={S.fin}><Scene duree={S.fin}><Fin /></Scene></Sequence>
  </AbsoluteFill>
);
