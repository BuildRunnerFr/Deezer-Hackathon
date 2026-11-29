// Scène 3D du récap en WebGL2 natif (aucune dépendance) : le sol est la vraie galaxie de pochettes (même positions que
// la carte 2D), vue par une caméra en perspective libre ; le lointain s'assombrit et se floute (brouillard + mipmaps),
// mes artistes sont des pochettes debout face caméra, avec une ombre au sol, un halo et un reflet discret.
// Repère : la carte (x, y) devient le sol (X, Z), Y vers le haut. Les textes du récap sont dessinés en canvas 2D par-dessus.

const VS_GROUND = `#version 300 es
in vec2 a; uniform mat4 uVP; uniform vec4 uRect; uniform vec3 uCurve; out vec2 vUv; out vec3 vW;
// uCurve = (centre x, centre z, k) : sol courbé en calotte, y = −k·d²/2 autour du centre (k = 0 : sol plat)
void main() { vec2 p = mix(uRect.xy, uRect.zw, a); vec2 dd = p - uCurve.xy; vUv = a; vW = vec3(p.x, -0.5 * uCurve.z * dot(dd, dd), p.y); gl_Position = uVP * vec4(vW, 1.0); }`;
const FS_GROUND = `#version 300 es
precision highp float;
in vec2 vUv; in vec3 vW; out vec4 o;
uniform sampler2D uTex; uniform vec3 uEye, uBg; uniform float uFog, uBase, uBlur;
uniform vec4 uSpot[4]; uniform vec3 uSpotCol[4];
uniform vec4 uReveal; // (centre x, centre z, rayon, actif) : la galaxie s'allume en anneau depuis le centre
uniform vec3 uDisk;   // (centre x, centre z, rayon) : bord rond du sol, rayon 0 = sans bord
void main() {
  float d = distance(vW, uEye);
  vec3 c = texture(uTex, vUv, clamp(d * uBlur - 1.0, 0.0, 4.0)).rgb;
  float lit = uBase; vec3 add = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 q = (vW.xz - uSpot[i].xy) / max(uSpot[i].z, 1e-3);
    float g = exp(-dot(q, q)) * uSpot[i].w;
    lit += g * (1.0 - uBase); add += uSpotCol[i] * g * 0.16;
  }
  c = c * lit + add;
  if (uReveal.w > 0.0) { float r = distance(vW.xz, uReveal.xy); c = mix(c, uBg, uReveal.w * smoothstep(uReveal.z - 140.0, uReveal.z, r)); c += vec3(0.64, 0.22, 1.0) * 0.35 * uReveal.w * smoothstep(0.0, 120.0, uReveal.z) * exp(-pow((r - uReveal.z) / 30.0, 2.0)); }
  if (uDisk.z > 0.0) c = mix(c, uBg, smoothstep(uDisk.z * 0.82, uDisk.z, distance(vW.xz, uDisk.xy)));
  float f = 1.0 - exp(-pow(d * uFog, 2.0));
  o = vec4(mix(c, uBg, clamp(f, 0.0, 1.0)), 1.0);
}`;
// --- ouverture « globe » : la carte est collée sur le haut d'une sphère (projection équidistante autour du pôle) ---
// a = (anneau 0..1, tour 0..1) ; uGlobe = (pôle x, pôle z, rayon, angle maximal couvert)
const VS_GLOBE = `#version 300 es
in vec2 a; uniform mat4 uVP; uniform vec4 uGlobe; out vec2 vP; out vec3 vW; out vec3 vN;
void main() {
  float th = a.x * uGlobe.w, ph = a.y * 6.2831853, s = sin(th), h = sin(th * 0.5);
  vec2 dir = vec2(cos(ph), sin(ph));
  vP = uGlobe.xy + dir * th * uGlobe.z;
  vN = vec3(dir.x * s, cos(th), dir.y * s);
  vW = vec3(uGlobe.x + dir.x * s * uGlobe.z, -2.0 * uGlobe.z * h * h, uGlobe.y + dir.y * s * uGlobe.z);
  gl_Position = uVP * vec4(vW, 1.0);
}`;
const FS_GLOBE = `#version 300 es
precision highp float;
in vec2 vP; in vec3 vW; in vec3 vN; out vec4 o;
uniform sampler2D uTex, uFar; uniform vec3 uEye, uBg, uLight; uniform vec4 uRect; uniform float uFog, uBase, uBlur, uOn;
uniform float uLook, uFarMix; // ?rendu= : 0 le rendu d'origine, 1 continents aux couleurs des genres, 2 lueur violette
uniform vec4 uSpot[4]; uniform vec3 uSpotCol[4];
void main() {
  vec3 n = normalize(vN), v = normalize(uEye - vW);
  float nv = dot(n, v);
  if (nv < 0.0) discard; // face cachée de la sphère
  float d = distance(vW, uEye);
  vec2 uv = (vP - uRect.xy) / (uRect.zw - uRect.xy);
  vec3 c = texture(uTex, uv, clamp(d * uBlur - 1.0, 0.0, 4.0)).rgb;
  c = mix(uBg, c, step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0));
  float lit = uBase; vec3 add = vec3(0.0);
  for (int i = 0; i < 4; i++) {
    vec2 q = (vP - uSpot[i].xy) / max(uSpot[i].z, 1e-3);
    float g = exp(-dot(q, q)) * uSpot[i].w;
    lit += g * (1.0 - uBase); add += uSpotCol[i] * g * 0.16;
  }
  c = c * lit + add;
  if (uLook > 0.5) {
    // planète soignée : un océan sombre sous la carte, les continents teintés vus de loin (uFar, une tache de couleur
    // par artiste), un terminateur doux, un reflet sur l'océan, et une brume d'atmosphère qui noie le bord
    float inMap = step(0.0, uv.x) * step(uv.x, 1.0) * step(0.0, uv.y) * step(uv.y, 1.0);
    vec3 far = texture(uFar, uv).rgb * inMap;
    if (uLook > 1.5) far = vec3(0.66, 0.34, 1.0) * dot(far, vec3(0.45));
    float land = clamp(dot(far, vec3(0.7)), 0.0, 1.0);
    float day = mix(1.0, smoothstep(-0.5, 0.5, dot(n, uLight)), uOn);
    float spec = pow(max(dot(n, normalize(uLight + v)), 0.0), 26.0) * 0.2 * day * (1.0 - land) * uOn;
    vec3 ocean = vec3(0.075, 0.05, 0.15) * (0.2 + day) * uOn;
    c = c * mix(1.0, 0.4 + 0.75 * day, uOn) * (1.0 - 0.4 * uFarMix * land) + far * uFarMix * (0.95 - 0.3 * day) + ocean * (1.0 - land) + vec3(0.8, 0.7, 1.0) * spec;
    vec3 atm = mix(vec3(0.36, 0.13, 0.78), vec3(0.84, 0.5, 1.0), day);
    c = mix(c, atm, clamp(pow(1.0 - nv, 2.4) * 0.9, 0.0, 1.0) * uOn);
  } else {
  // volume : une lumière de côté (elle vaut 1 quand le sol est redevenu plat), et un liseré violet au bord
  float sh = clamp(0.3 + 0.7 * dot(n, uLight) / max(uLight.y, 0.05), 0.1, 1.25);
  c *= mix(1.0, sh, uOn);
  c += vec3(0.64, 0.22, 1.0) * pow(1.0 - nv, 3.0) * 0.6 * uOn;
  }
  float f = 1.0 - exp(-pow(d * uFog, 2.0));
  o = vec4(mix(c, uBg, clamp(f, 0.0, 1.0)), 1.0);
}`;
// ciel derrière le globe : halo d'atmosphère autour du disque et quelques étoiles fixes
const VS_SKY = `#version 300 es
in vec2 a; out vec2 vQ; void main() { vQ = a * 2.0 - 1.0; gl_Position = vec4(vQ, 0.0, 1.0); }`;
const FS_SKY = `#version 300 es
precision highp float; in vec2 vQ; out vec4 o;
uniform vec3 uEye, uFwd, uRight, uUp, uC, uBg, uLight; uniform vec2 uTan; uniform float uR, uOn, uStars, uLook;
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
void main() {
  vec3 rd = normalize(uFwd + uRight * vQ.x * uTan.x + uUp * vQ.y * uTan.y);
  vec3 oc = uC - uEye; float tca = dot(oc, rd);
  float d = sqrt(max(dot(oc, oc) - tca * tca, 0.0));
  float h = max(d - uR, 0.0) / uR;
  float glow = step(0.0, tca) * (0.5 * exp(-h * 40.0) + 0.2 * exp(-h * 7.0));
  vec2 sp = vec2(atan(rd.x, rd.z), asin(clamp(rd.y, -1.0, 1.0))) * 80.0;
  vec2 cell = floor(sp), fp = fract(sp) - 0.5;
  vec2 off = (vec2(hash(cell + 3.1), hash(cell + 7.7)) - 0.5) * 0.7;
  float star = step(0.94, hash(cell)) * smoothstep(0.11, 0.0, length(fp - off)) * (0.3 + 0.7 * hash(cell + 1.3));
  if (uLook > 0.5) {
    // ciel soigné : halo plus vif du côté éclairé, une seconde couche d'étoiles fines, une brume violette très basse
    float side = 0.3 + smoothstep(-0.5, 0.6, dot(normalize(uEye + rd * tca - uC), uLight));
    glow = step(0.0, tca) * (0.8 * exp(-h * 60.0) + 0.3 * exp(-h * 9.0)) * side;
    vec2 s2 = sp * 2.6, c2 = floor(s2), f2 = fract(s2) - 0.5;
    star += step(0.9, hash(c2 + 11.0)) * smoothstep(0.09, 0.0, length(f2 - (vec2(hash(c2 + 5.3), hash(c2 + 9.1)) - 0.5) * 0.7)) * 0.45 * hash(c2 + 2.2);
    vec2 nb = sp * 0.035; float neb = sin(nb.x * 3.1 + sin(nb.y * 2.3) * 1.7) * sin(nb.y * 2.7 + sin(nb.x * 1.9) * 1.3);
    vec3 tint = mix(vec3(0.85, 0.8, 1.0), vec3(1.0, 0.86, 0.72), hash(cell + 4.4));
    o = vec4(uBg + uOn * (vec3(0.7, 0.3, 1.0) * glow + tint * star * uStars * 1.5 + vec3(0.2, 0.06, 0.36) * 0.16 * max(neb, 0.0)), 1.0);
    return;
  }
  o = vec4(uBg + uOn * (vec3(0.64, 0.22, 1.0) * glow + vec3(0.85, 0.8, 1.0) * star * uStars), 1.0);
}`;
const VS_BLOB = `#version 300 es
in vec2 a; uniform mat4 uVP; uniform vec3 uC, uU, uV, uN; uniform vec2 uR; out vec2 vQ;
// uU, uV, uN : axes du sol sous la tache (sol plat : x, z, y ; sol courbé : plan tangent et normale)
void main() { vQ = a * 2.0 - 1.0; gl_Position = uVP * vec4(uC + uU * (vQ.x * uR.x) + uN * 0.05 + uV * (vQ.y * uR.y), 1.0); }`;
const FS_BLOB = `#version 300 es
precision highp float; in vec2 vQ; out vec4 o; uniform vec4 uCol;
void main() { float r = dot(vQ, vQ); float g = exp(-r * 2.6) * (1.0 - smoothstep(0.75, 1.0, r)) * uCol.a; o = vec4(uCol.rgb * g, g); }`;
const VS_CARD = `#version 300 es
in vec2 a; uniform mat4 uVP; uniform vec3 uC, uRight, uToCam, uN; uniform float uSize, uRise, uMirror, uLift;
out vec2 vUv; out vec3 vW; out float vV;
void main() {
  float th = (1.0 - uRise) * 1.5708;
  vec3 up = uN * cos(th) + uToCam * sin(th); // uN : la verticale du lieu (0, 1, 0 sur sol plat)
  vec3 p = uC + uRight * (a.x - 0.5) * uSize + up * (a.y * uSize) * uMirror + uN * (uLift * uMirror);
  vUv = vec2(a.x, 1.0 - a.y); vW = p; vV = a.y; gl_Position = uVP * vec4(p, 1.0);
}`;
const FS_CARD = `#version 300 es
precision highp float; in vec2 vUv; in vec3 vW; in float vV; out vec4 o;
uniform sampler2D uTex; uniform vec3 uEye, uBg, uEdge; uniform float uFog, uAlpha, uMirror;
void main() {
  vec2 q = abs(vUv - 0.5) - (0.5 - 0.035);
  float rd = length(max(q, 0.0)) - 0.035;
  float aa = max(fwidth(rd) * 1.2, 1e-4);
  float inside = 1.0 - smoothstep(-aa, aa, rd);
  vec3 c = texture(uTex, vUv).rgb;
  float edge = smoothstep(-0.014 - aa, -0.014, rd);
  c = mix(c, uEdge, edge * 0.55);
  c *= 0.86 + 0.22 * vV;
  float a = inside * uAlpha;
  if (uMirror < 0.0) a *= 0.2 * pow(1.0 - vV, 2.5);
  float d = distance(vW, uEye);
  float f = 1.0 - exp(-pow(d * uFog, 2.0));
  c = mix(c, uBg, clamp(f, 0.0, 1.0));
  o = vec4(c * a, a);
}`;
// faisceau (?top5=faisceaux) : colonne de lumière plantée en uC, large de 2 × uR.x, haute de uR.y, face caméra
const VS_BEAM = `#version 300 es
in vec2 a; uniform mat4 uVP; uniform vec3 uC, uRight, uN; uniform vec2 uR; out vec2 vQ;
void main() { vQ = vec2(a.x * 2.0 - 1.0, a.y); gl_Position = uVP * vec4(uC + uRight * (vQ.x * uR.x) + uN * (a.y * uR.y), 1.0); }`;
const FS_BEAM = `#version 300 es
precision highp float; in vec2 vQ; out vec4 o; uniform vec4 uCol;
void main() {
  float x = vQ.x * vQ.x, fade = pow(1.0 - vQ.y, 1.7) * smoothstep(0.0, 0.02, vQ.y);
  vec3 c = uCol.rgb * exp(-x * 9.0) * 0.6 + vec3(1.0, 1.0, 0.92) * exp(-x * 90.0);
  o = vec4(c * fade * uCol.a * (1.0 - smoothstep(0.7, 1.0, abs(vQ.x))), 0.0);
}`;

// --- matrices 4 × 4 en colonnes ---
function perspective(fovY, aspect, near, far) {
  const f = 1 / Math.tan(fovY / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
function lookAt(eye, target) {
  const z = norm(sub(eye, target)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1]);
}
function mul(a, b) {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k]; o[c * 4 + r] = s;
  }
  return o;
}
const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]; };

/**
 * Caméra en orbite : cible au sol (x, z), distance, élévation (radians au-dessus du sol), cap (radians).
 * Renvoie la matrice vue-projection, l'œil et project(x, y, z) → [px, py, profondeur] en pixels du cadre.
 */
export function orbitCamera({ x, z, dist, pitch, yaw, fov = 0.66, lookUp = 0 }, W, H) {
  const target = [x, lookUp, z];
  const eye = [x + dist * Math.cos(pitch) * Math.sin(yaw), dist * Math.sin(pitch), z + dist * Math.cos(pitch) * Math.cos(yaw)];
  const VP = mul(perspective(fov, W / H, Math.max(1, dist * 0.05), dist * 12), lookAt(eye, target));
  const project = (px, py, pz) => {
    const v = [px, py, pz, 1], o = [0, 0, 0, 0];
    for (let r = 0; r < 4; r++) o[r] = VP[r] * v[0] + VP[4 + r] * v[1] + VP[8 + r] * v[2] + VP[12 + r];
    return [(o[0] / o[3] * 0.5 + 0.5) * W, (1 - (o[1] / o[3] * 0.5 + 0.5)) * H, o[3]];
  };
  const fwd = norm(sub(target, eye)), right = norm(cross(fwd, [0, 1, 0])), up = cross(right, fwd), tanY = Math.tan(fov / 2);
  return { VP, eye, project, fwd, right, up, tan: [tanY * (W / H), tanY] };
}

/** Crée la scène dans un canvas de W × H pixels (hors document). null si WebGL2 manque. */
export function createScene(W, H) {
  const canvas = document.createElement('canvas'); canvas.width = W; canvas.height = H;
  const gl = canvas.getContext('webgl2', { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const prog = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const u = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i).name.replace(/\[0\]$/, ''); u[name] = gl.getUniformLocation(p, name); }
    return { p, u };
  };
  const P = { ground: prog(VS_GROUND, FS_GROUND), globe: prog(VS_GLOBE, FS_GLOBE), sky: prog(VS_SKY, FS_SKY), blob: prog(VS_BLOB, FS_BLOB), beam: prog(VS_BEAM, FS_BEAM), card: prog(VS_CARD, FS_CARD) };
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  // grille du sol courbé (le sol plat garde son quadrilatère)
  const GN = 160, grid = gl.createBuffer(), gridIdx = gl.createBuffer();
  { const v = new Float32Array((GN + 1) * (GN + 1) * 2), ix = new Uint32Array(GN * GN * 6);
    for (let j = 0; j <= GN; j++) for (let i = 0; i <= GN; i++) v.set([i / GN, j / GN], (j * (GN + 1) + i) * 2);
    let k = 0; for (let j = 0; j < GN; j++) for (let i = 0; i < GN; i++) { const a0 = j * (GN + 1) + i, a1 = a0 + 1, b0 = a0 + GN + 1, b1 = b0 + 1; ix.set([a0, a1, b0, a1, b1, b0], k); k += 6; }
    gl.bindBuffer(gl.ARRAY_BUFFER, grid); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); }
  // maillage polaire du globe : NR anneaux du pôle vers l'antipode, NS quartiers
  const NR = 110, NS = 200, polar = gl.createBuffer(), polarIdx = gl.createBuffer();
  { const v = new Float32Array((NR + 1) * (NS + 1) * 2), ix = new Uint32Array(NR * NS * 6);
    for (let j = 0; j <= NR; j++) for (let i = 0; i <= NS; i++) v.set([j / NR, i / NS], (j * (NS + 1) + i) * 2);
    let k = 0; for (let j = 0; j < NR; j++) for (let i = 0; i < NS; i++) { const a0 = j * (NS + 1) + i, a1 = a0 + 1, b0 = a0 + NS + 1, b1 = b0 + 1; ix.set([a0, a1, b0, a1, b1, b0], k); k += 6; }
    gl.bindBuffer(gl.ARRAY_BUFFER, polar); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, polarIdx); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); }
  const aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const texture = (img) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return t;
  };
  let ground = null, far = null; // { tex, rect: [x0, z0, x1, z1] } ; far : la carte vue de loin (taches de couleur)
  const covers = new Map();

  /**
   * Une image : frame = { cam (orbitCamera), bg, fog, blur, base (lumière du sol hors projecteurs),
   * spots: [{ x, z, r, a, col }], cards: [{ id, x, z, size, rise, alpha, halo, haloCol, en option p et n }],
   * (p : le pied de la pochette sur le sol courbé, n : la verticale du lieu ; sans eux, sol plat),
   * beams: [{ x, z, p, n, h, w, a, col, flash }] (faisceaux : hauteur h, demi-largeur w, lueur au sol flash),
   * en option curve { x, z, k } (sol en calotte), reveal { x, z, r, on } (allumage en anneau), disk { x, z, r } (bord rond) ,
   * globe { x, z, R, on, stars } (la carte sur le haut d'une sphère de rayon R dont le pôle est en (x, z), ciel étoilé derrière) }.
   */
  function render(f) {
    const bg = hexRgb(f.bg);
    gl.viewport(0, 0, W, H);
    gl.clearColor(bg[0], bg[1], bg[2], 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE);
    const { VP, eye } = f.cam;
    const gb = f.globe; // { x, z, R, on (1 = globe, 0 = presque plat), stars }
    if (ground && gb) {
      gl.disable(gl.BLEND);
      const on = gb.on ?? 1, C = [gb.x, -gb.R, gb.z];
      const k = P.sky; gl.useProgram(k.p);
      gl.uniform3fv(k.u.uEye, eye); gl.uniform3fv(k.u.uFwd, f.cam.fwd); gl.uniform3fv(k.u.uRight, f.cam.right); gl.uniform3fv(k.u.uUp, f.cam.up);
      gl.uniform2fv(k.u.uTan, f.cam.tan); gl.uniform3fv(k.u.uC, C); gl.uniform3fv(k.u.uBg, bg);
      gl.uniform1f(k.u.uR, gb.R); gl.uniform1f(k.u.uOn, on); gl.uniform1f(k.u.uStars, gb.stars ?? 0.7);
      // lumière venue du haut à gauche de l'image, quel que soit le cap de la caméra
      const toCam = norm([eye[0] - gb.x, 0, eye[2] - gb.z]);
      const light = norm([-0.6 * f.cam.right[0] + 0.35 * toCam[0], 0.72, -0.6 * f.cam.right[2] + 0.35 * toCam[2]]);
      const look = far && gb.look ? gb.look : 0;
      // planète soignée : la lumière vient plus de côté, pour que le terminateur traverse la face visible
      if (look) { const l2 = norm([-0.8 * f.cam.right[0] + 0.2 * toCam[0], 0.5, -0.8 * f.cam.right[2] + 0.2 * toCam[2]]), m = on * on; light.forEach((v, i) => { light[i] = v + (l2[i] - v) * m; }); }
      gl.uniform3fv(k.u.uLight, light); gl.uniform1f(k.u.uLook, look);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      const g = P.globe; gl.useProgram(g.p);
      gl.uniformMatrix4fv(g.u.uVP, false, VP); gl.uniform4fv(g.u.uRect, ground.rect);
      gl.uniform4fv(g.u.uGlobe, [gb.x, gb.z, gb.R, Math.min(3.0, 5200 / gb.R)]);
      gl.uniform3fv(g.u.uEye, eye); gl.uniform3fv(g.u.uBg, bg);
      gl.uniform1f(g.u.uFog, f.fog); gl.uniform1f(g.u.uBase, f.base); gl.uniform1f(g.u.uBlur, f.blur); gl.uniform1f(g.u.uOn, on);
      gl.uniform3fv(g.u.uLight, light); gl.uniform1f(g.u.uLook, look); gl.uniform1f(g.u.uFarMix, gb.far ?? 0);
      if (far) { gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, far); gl.uniform1i(g.u.uFar, 1); }
      const spots = new Float32Array(16), cols = new Float32Array(12);
      (f.spots || []).slice(0, 4).forEach((s, i) => { spots.set([s.x, s.z, s.r, s.a], i * 4); cols.set(hexRgb(s.col || '#A238FF'), i * 3); });
      gl.uniform4fv(g.u.uSpot, spots); gl.uniform3fv(g.u.uSpotCol, cols);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ground.tex); gl.uniform1i(g.u.uTex, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, polar); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, polarIdx);
      gl.drawElements(gl.TRIANGLES, NR * NS * 6, gl.UNSIGNED_INT, 0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gridIdx);
      gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    } else if (ground) {
      const g = P.ground; gl.useProgram(g.p); gl.disable(gl.BLEND);
      gl.uniformMatrix4fv(g.u.uVP, false, VP); gl.uniform4fv(g.u.uRect, ground.rect);
      gl.uniform3fv(g.u.uEye, eye); gl.uniform3fv(g.u.uBg, bg);
      gl.uniform1f(g.u.uFog, f.fog); gl.uniform1f(g.u.uBase, f.base); gl.uniform1f(g.u.uBlur, f.blur);
      const spots = new Float32Array(16), cols = new Float32Array(12);
      (f.spots || []).slice(0, 4).forEach((s, i) => { spots.set([s.x, s.z, s.r, s.a], i * 4); cols.set(hexRgb(s.col || '#A238FF'), i * 3); });
      gl.uniform4fv(g.u.uSpot, spots); gl.uniform3fv(g.u.uSpotCol, cols);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, ground.tex); gl.uniform1i(g.u.uTex, 0);
      const cv = f.curve, rv = f.reveal, dk = f.disk;
      gl.uniform3fv(g.u.uCurve, cv ? [cv.x, cv.z, cv.k] : [0, 0, 0]);
      gl.uniform4fv(g.u.uReveal, rv ? [rv.x, rv.z, rv.r, rv.on] : [0, 0, 0, 0]);
      gl.uniform3fv(g.u.uDisk, dk ? [dk.x, dk.z, dk.r] : [0, 0, 0]);
      if (cv && cv.k > 0) {
        gl.bindBuffer(gl.ARRAY_BUFFER, grid); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.drawElements(gl.TRIANGLES, GN * GN * 6, gl.UNSIGNED_INT, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      } else gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    const UP = [0, 1, 0];
    // axes du sol sous un point : la verticale n, et deux axes du plan tangent (x et z sur sol plat)
    const axes = (n) => { if (n === UP) return [[1, 0, 0], [0, 0, 1]]; const u = norm([1 - n[0] * n[0], -n[0] * n[1], -n[0] * n[2]]); return [u, cross(u, n)]; };
    const cards = (f.cards || []).filter((c) => c.alpha > 0.005 && covers.has(c.id))
      .map((c) => ({ ...c, C: c.p || [c.x, 0, c.z], n: c.n || UP, d: Math.hypot(c.x - eye[0], c.z - eye[2]) })).sort((a, b) => b.d - a.d);
    gl.enable(gl.BLEND);
    // ombres puis halos au sol
    const b = P.blob; gl.useProgram(b.p); gl.uniformMatrix4fv(b.u.uVP, false, VP);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const place = (c) => { const [u, v] = axes(c.n); gl.uniform3fv(b.u.uC, c.C); gl.uniform3fv(b.u.uU, u); gl.uniform3fv(b.u.uV, v); gl.uniform3fv(b.u.uN, c.n); };
    for (const c of cards) {
      place(c); gl.uniform2fv(b.u.uR, [c.size * 0.75, c.size * 0.42]);
      gl.uniform4fv(b.u.uCol, [0, 0, 0, 0.75 * c.alpha * c.rise]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    gl.blendFunc(gl.ONE, gl.ONE);
    for (const c of cards) {
      if (!c.halo) continue;
      place(c); gl.uniform2fv(b.u.uR, [c.size * 1.5, c.size * 1.0]);
      gl.uniform4fv(b.u.uCol, [...hexRgb(c.haloCol || '#A238FF'), c.halo * c.alpha]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    // faisceaux : la lueur au sol puis la colonne, derrière les pochettes
    const beams = (f.beams || []).filter((q) => q.a > 0.005).map((q) => ({ ...q, C: q.p || [q.x, 0, q.z], n: q.n || UP }));
    for (const q of beams) {
      if (!q.flash) continue;
      place(q); gl.uniform2fv(b.u.uR, [q.flash, q.flash]);
      gl.uniform4fv(b.u.uCol, [...hexRgb(q.col || '#FCFF60'), 0.9 * q.a]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    if (beams.length) {
      const m = P.beam; gl.useProgram(m.p); gl.uniformMatrix4fv(m.u.uVP, false, VP);
      for (const q of beams) {
        const v = sub(eye, q.C), dn = dot(v, q.n), right = norm(cross(q.n, norm([v[0] - q.n[0] * dn, v[1] - q.n[1] * dn, v[2] - q.n[2] * dn])));
        gl.uniform3fv(m.u.uC, q.C); gl.uniform3fv(m.u.uRight, right); gl.uniform3fv(m.u.uN, q.n);
        gl.uniform2fv(m.u.uR, [q.w, q.h]); gl.uniform4fv(m.u.uCol, [...hexRgb(q.col || '#FCFF60'), q.a]); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    // reflets puis pochettes, du fond vers l'avant
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    const k = P.card; gl.useProgram(k.p);
    gl.uniformMatrix4fv(k.u.uVP, false, VP); gl.uniform3fv(k.u.uEye, eye); gl.uniform3fv(k.u.uBg, bg);
    gl.uniform1f(k.u.uFog, f.fog); gl.uniform3fv(k.u.uEdge, [1, 1, 1]); gl.uniform1i(k.u.uTex, 0);
    for (const mirror of [-1, 1]) {
      for (const c of cards) {
        const v = sub(eye, c.C), dn = dot(v, c.n), toCam = norm([v[0] - c.n[0] * dn, v[1] - c.n[1] * dn, v[2] - c.n[2] * dn]), right = norm(cross(c.n, toCam));
        gl.uniform3fv(k.u.uC, c.C); gl.uniform3fv(k.u.uRight, right); gl.uniform3fv(k.u.uToCam, toCam); gl.uniform3fv(k.u.uN, c.n);
        gl.uniform1f(k.u.uSize, c.size); gl.uniform1f(k.u.uRise, Math.min(1.08, c.rise)); gl.uniform1f(k.u.uLift, c.size * 0.05);
        gl.uniform1f(k.u.uMirror, mirror); gl.uniform1f(k.u.uAlpha, c.alpha * (mirror < 0 ? Math.min(1, c.rise) : 1));
        gl.bindTexture(gl.TEXTURE_2D, covers.get(c.id)); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
    }
    return canvas;
  }

  return {
    canvas, W, H,
    /** Sol : une image (canvas) qui couvre le rectangle de carte [x0, y0, x1, y1]. */
    setGround(img, rect) { ground = { tex: texture(img), rect: new Float32Array(rect) }; },
    /** La carte vue de loin (?rendu=) : une image du même rectangle, faite de taches de couleur. */
    setFar(img) { far = texture(img); },
    hasCover: (id) => covers.has(id),
    setCover(id, img) { if (!covers.has(id)) covers.set(id, texture(img)); },
    render,
  };
}
