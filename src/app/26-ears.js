// src/app/26-ears.js: Directivity and ear models: rigid-sphere head and pinna, piston and box directivity, horn
// coverage; reflection images (micImgs), blocking, panel hits; micP() = pressure at one point.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---- the NPCs' ears: a rigid sphere head (Duda & Martens, J. Acoust. Soc. Am. 104(5), 1998; plane wave). |H| is the
//      pressure at a point on the sphere against free field, for sound arriving at angle theta from that point's
//      outward direction: 1 in the bass, up to 2 facing it and shadowed behind at high frequency. Tabulated over
//      mu = k a (0 to 32 in 1/8 steps) and cos theta (-1 to 1 in 1/32 steps), plus its diffuse-field power by mu.
const HEAD_A = 0.0875,
  HEAD_NM = 257,
  HEAD_NC = 65,
  HEAD_DMU = 0.125;
const HEAD = (() => {
  const mag = new Float64Array(HEAD_NM * HEAD_NC),
    dif = new Float64Array(HEAD_NM);
  const IP = [
    { r: 1, i: 0 },
    { r: 0, i: -1 },
    { r: -1, i: 0 },
    { r: 0, i: 1 },
  ]; // (-i)^n
  for (let im = 0; im < HEAD_NM; im++) {
    const mu = Math.max(1e-3, im * HEAD_DMU),
      M = Math.ceil(mu + 25);
    const h = [
      { r: Math.sin(mu) / mu, i: -Math.cos(mu) / mu },
      { r: Math.sin(mu) / (mu * mu) - Math.cos(mu) / mu, i: -Math.cos(mu) / (mu * mu) - Math.sin(mu) / mu },
    ]; // spherical Hankel, first kind
    for (let m = 1; m < M + 1; m++) h.push(HC.sub(HC.scl(h[m], (2 * m + 1) / mu), h[m - 1]));
    const dh = [];
    for (let m = 0; m <= M; m++) dh.push(m === 0 ? HC.scl(h[1], -1) : HC.sub(h[m - 1], HC.scl(h[m], (m + 1) / mu)));
    let e = 0;
    for (let ic = 0; ic < HEAD_NC; ic++) {
      const u = -1 + (2 * ic) / (HEAD_NC - 1);
      let P0 = 1,
        P1 = u,
        s = HC.cx(0);
      for (let m = 0; m <= M; m++) {
        const Pm = m === 0 ? 1 : m === 1 ? u : ((2 * m - 1) * u * P1 - (m - 1) * P0) / m;
        if (m >= 2) {
          P0 = P1;
          P1 = Pm;
        }
        s = HC.add(s, HC.div(HC.scl(IP[(((m - 1) % 4) + 4) % 4], (2 * m + 1) * Pm), dh[m]));
      }
      const v = im === 0 ? 1 : HC.abs(s) / (mu * mu);
      mag[im * HEAD_NC + ic] = v;
      e += v * v * (ic === 0 || ic === HEAD_NC - 1 ? 0.5 : 1); // over cos theta: the diffuse field (every direction alike)
    }
    dif[im] = e / (HEAD_NC - 1);
  }
  return { mag, dif };
})();
/** the head at frequency f: an ear's level for a path arriving at cos theta to its outward direction, and its diffuse power */
function headMag(f, cs) {
  const x = Math.min(HEAD_NM - 1.001, (2 * Math.PI * f * HEAD_A) / HC.AIR.c / HEAD_DMU),
    y = ((Math.max(-1, Math.min(1, cs)) + 1) / 2) * (HEAD_NC - 1);
  const i = Math.floor(x),
    j = Math.min(HEAD_NC - 2, Math.floor(y)),
    a = x - i,
    b = y - j,
    M = HEAD.mag,
    at = (p, q) => M[p * HEAD_NC + q];
  return (1 - a) * ((1 - b) * at(i, j) + b * at(i, j + 1)) + a * ((1 - b) * at(i + 1, j) + b * at(i + 1, j + 1));
}
function headDif(f) {
  const x = Math.min(HEAD_NM - 1.001, (2 * Math.PI * f * HEAD_A) / HC.AIR.c / HEAD_DMU),
    i = Math.floor(x),
    a = x - i;
  return (1 - a) * HEAD.dif[i] + a * HEAD.dif[i + 1];
}
// The outer ear on top of the sphere: what the sphere head misses next to the MIT KEMAR measurements (Gardner & Martin,
// MIT Media Lab report 280, 1994: 710 directions, left ear and its mirror), third-octave smoothed and with the part
// common to every direction taken out (diffuse-field level 0 dB). Fitted per 344.5 Hz from 344.5 Hz to 16.5 kHz, in dB:
// c0 + c1 fw + c2 cs + c3 up + c4 fw^2 + c5 cs fw + c6 up^2, where cs, fw and up are the cosines of the arrival
// direction to the ear, the nose and the crown. Faded in from 1 to 2 kHz (below that the ear flap does little).
const PINNA = {
  df: 344.5313,
  n: 48,
  co: [
    0.28, 0.68, 1.1, 1.23, -0.52, 0.44, -1.22, 0.2, 1.08, 2.15, -0.02, 0.42, 0.07, -3.61, -1.3, 1.06, 2.58, -1.18, 1.16,
    0.05, 1.92, -1.71, 1.39, 2.36, -0.36, 1.64, 0.14, 2.74, -1.37, 1.52, 2.07, 0.06, 1.71, 0.01, 0.88, -1.83, 1.98,
    2.13, 0.51, 1.98, -0.52, 1.65, -2.05, 2.18, 1.67, -1.16, 2.43, -0.15, 2.4, -2.46, 2.33, 1.34, -1.73, 2.44, 0.41,
    4.14, -2.33, 2.85, 1.26, -0.45, 3.08, 0.77, 1.81, -2.33, 3.03, 1.25, -0.1, 3.22, 1.09, 1.54, -2.49, 3.36, 1.23,
    0.44, 3.48, 1.5, 1.17, -2.93, 3.64, 1.3, 0.21, 3.6, 2.04, 2.72, -3.17, 3.81, 1.42, -0.2, 3.39, 2.47, 4.04, -3.27,
    3.79, 1.61, -0.28, 3.12, 3, 4.75, -3.11, 3.67, 1.9, 0.32, 2.72, 3.42, 4.31, -2.85, 3.45, 2.41, 1.24, 2.03, 3.68,
    3.4, -2.56, 2.89, 3.14, 2.71, 0.19, 3.55, 2.58, -2.26, 2.5, 3.67, 4.22, -1.1, 3.17, 1.41, -2.16, 2.48, 3.59, 4.09,
    -1.68, 2.68, 2.15, -2.29, 2.33, 3.64, 4.11, -2.66, 2.14, 3.56, -2.41, 2.3, 3.52, 3.7, -3.35, 1.75, 5.28, -2.33,
    2.47, 3.21, 3.01, -3.84, 1.78, 6.58, -2.35, 2.62, 2.97, 1.82, -4.57, 1.87, 8.34, -2.32, 2.69, 2.79, 0.94, -5, 2.25,
    9.29, -1.77, 2.46, 2.68, -0.27, -5.17, 3.23, 8.81, -1.48, 2.44, 2.71, -0.76, -5.05, 3.69, 7.72, -1.26, 2.34, 2.84,
    -0.99, -4.74, 3.86, 6.1, -0.95, 2.33, 2.97, -0.92, -4.35, 3.61, 4.5, -0.73, 2.09, 3.22, -0.72, -3.88, 3.5, 2.15,
    -0.54, 1.83, 3.53, -0.35, -3.37, 3.34, -0.6, -0.35, 1.71, 3.89, 0.14, -2.81, 2.83, -3.63, -0.23, 1.9, 4.11, 0.41,
    -2.04, 1.81, -6.32, -0.21, 2.52, 4.14, 0.33, -1.03, 0.02, -8.68, -0.35, 2.95, 4.22, 0.49, -0.46, -0.84, -10.24,
    -0.58, 3.33, 4.29, 0.56, 0, -1.51, -11.16, -0.85, 3.62, 4.3, 0.49, 0.32, -1.98, -11.28, -0.9, 3.77, 4.27, 0.24,
    0.33, -1.97, -10.79, -1.15, 4.05, 4.26, -0.1, 0.41, -2.24, -9.91, -1.38, 4.33, 4.17, -0.58, 0.33, -2.45, -8.64,
    -1.51, 4.65, 4.02, -0.97, 0.11, -2.52, -7.37, -1.33, 5.23, 3.87, -1.1, -0.16, -2.38, -6.32, -1.31, 5.56, 3.81,
    -1.31, -0.27, -2.31, -5.79, -1.33, 5.84, 3.77, -1.64, -0.41, -2.25, -5.3, -1.41, 6.09, 3.72, -2.02, -0.56, -2.17,
    -4.74, -1.54, 6.38, 3.66, -2.44, -0.73, -2.09, -4.07, -1.59, 6.49, 3.57, -2.65, -0.78, -2.13, -3.84, -1.78, 6.83,
    3.47, -3.04, -0.95, -2.03, -3.04, -1.99, 7.11, 3.37, -3.28, -1.03, -1.93, -2.37,
  ],
};
const PIN_N = [1022, 126, 126]; // the steps the GPU carries cs, fw and up in (all three packed into one number)
const pinQ = (v, n) => Math.round(((Math.max(-1, Math.min(1, v)) + 1) / 2) * n),
  pinDeq = (q, n) => (q / n) * 2 - 1;
function pinnaDb(f, cs, fw, up) {
  if (!(f > 1000)) return 0;
  const x = Math.min(PINNA.n - 1, Math.max(0, f / PINNA.df - 1)),
    i = Math.min(PINNA.n - 2, Math.floor(x)),
    a = x - i,
    C = PINNA.co,
    b = [1, fw, cs, up, fw * fw, cs * fw, up * up];
  let s0 = 0,
    s1 = 0;
  for (let k = 0; k < 7; k++) {
    s0 += C[i * 7 + k] * b[k];
    s1 += C[(i + 1) * 7 + k] * b[k];
  }
  return (f >= 2000 ? 1 : Math.log2(f / 1000)) * ((1 - a) * s0 + a * s1);
}
const pinna = (f, cs, fw, up) => Math.pow(10, pinnaDb(f, cs, fw, up) / 20);
/** an ear's head frame: its outward direction e (100 degrees round from the nose f, toward side sg: 1 right, -1 left)
 *  gives the head's right r = sg (e - cos100 f) / sin100, and the crown f x r (same sums on the GPU) */
const EAR_C = Math.cos((100 * Math.PI) / 180),
  EAR_S = Math.sin((100 * Math.PI) / 180);
function earUp(e, f, sg) {
  const r = [0, 1, 2].map((k) => (sg * (e[k] - EAR_C * f[k])) / EAR_S);
  return [f[1] * r[2] - f[2] * r[1], f[2] * r[0] - f[0] * r[2], f[0] * r[1] - f[1] * r[0]];
}
/** the sphere table at mu = k R (any sphere radius R), level toward cos theta from the point on it */
function sphMu(mu, cs) {
  const x = Math.min(HEAD_NM - 1.001, mu / HEAD_DMU),
    y = ((Math.max(-1, Math.min(1, cs)) + 1) / 2) * (HEAD_NC - 1);
  const i = Math.floor(x),
    j = Math.min(HEAD_NC - 2, Math.floor(y)),
    a = x - i,
    b = y - j,
    M = HEAD.mag,
    at = (p, q) => M[p * HEAD_NC + q];
  return (1 - a) * ((1 - b) * at(i, j) + b * at(i, j + 1)) + a * ((1 - b) * at(i + 1, j) + b * at(i + 1, j + 1));
}
/** how a radiator of radius a (m) sends sound off at angle theta (cos ct) to where it faces, at ka: a piston in front
 *  (its pattern frozen past 90 degrees), times how the cabinet bends sound round it: a point on a rigid sphere of
 *  radius R (kR), against its own on-axis level. kR 0 (no box known): the old rule, the 90-degree level fading
 *  toward the back as the wavelength gets small next to the radiator. */
function dirOf(ka, ct, kR) {
  if (ct == null) return 1;
  const sn = Math.sqrt(Math.max(0, 1 - ct * ct));
  if (kR > 0) {
    const d = ka > 0.05 ? PIST[Math.round(Math.min(40, ka * (ct >= 0 ? sn : 1)) * 100)] : 1;
    return (d * sphMu(kR, ct)) / sphMu(kR, 1);
  }
  if (!(ka > 0.05)) return 1;
  const x = Math.min(40, ka * (ct >= 0 ? sn : 1)),
    d = PIST[Math.round(x * 100)];
  if (ct >= 0) return d;
  const w = (ka * ka) / (1 + ka * ka);
  return d * (1 + ct * w);
}
/** a horn's -6 dB half-angle in one plane at wavenumber k: the larger of its rated half-coverage th and what its mouth
 *  (D across in that plane) can hold on its own, a line source's sin(a) = 3.79 / kD (Keele's pattern-control rule);
 *  below kD = 3.79 the angle keeps widening, so a small mouth ends up radiating every way */
const hornHalf = (k, D, th) => {
  const x = k * D;
  return Math.max(th, x >= 3.79 ? Math.asin(3.79 / x) : ((Math.PI / 2) * 3.79) / Math.max(x, 1e-6));
};
/** a horn's far-field pattern (amplitude, 1 on axis) toward cf = cos of the angle off its axis, cv = the direction's
 *  share along its narrow-coverage axis: each plane's angle against its half-angle, 0.5^((a/h)^2) (-6 dB at the edge of
 *  coverage, -24 dB at twice it), kept above -30 dB (sound getting round the cabinet) */
function hornDir(hz, k, cf, cv) {
  const sn = Math.min(1, Math.abs(cv)),
    sw = Math.sqrt(Math.max(0, 1 - cf * cf - sn * sn));
  const an = Math.atan2(sn, cf),
    aw = Math.atan2(sw, cf),
    hn = hornHalf(k, hz.dn, hz.tn),
    hw = hornHalf(k, hz.dw, hz.tw);
  return Math.max(0.0316, Math.pow(0.5, (an / hn) * (an / hn) + (aw / hw) * (aw / hw)));
}
/** the directions hornQ sums over (72 x 48 over the sphere): each one's angle off the horn's narrow and wide axes (as
 *  hornDir works them out) and its weight sin(theta). They are the same for every horn and frequency: made once. */
let HQ_GRID = null;
function hornQGrid() {
  if (HQ_GRID) return HQ_GRID;
  const NT = 72,
    NP = 48,
    an = new Float64Array(NT * NP),
    aw = new Float64Array(NT * NP),
    wt = new Float64Array(NT * NP);
  for (let i = 0; i < NT; i++) {
    const th = ((i + 0.5) * Math.PI) / NT,
      cf = Math.cos(th),
      st = Math.sin(th);
    for (let j = 0; j < NP; j++) {
      const cv = st * Math.cos(((j + 0.5) * 2 * Math.PI) / NP),
        sn = Math.min(1, Math.abs(cv)),
        sw = Math.sqrt(Math.max(0, 1 - cf * cf - sn * sn)),
        o = i * NP + j;
      an[o] = Math.atan2(sn, cf);
      aw[o] = Math.atan2(sw, cf);
      wt[o] = st;
    }
  }
  return (HQ_GRID = { NT, NP, an, aw, wt });
}
/** a horn's directivity factor Q at wavenumber k: 4 pi over the pattern's power summed over the sphere (hornDir's
 *  pattern, with the directions' angles from hornQGrid and the half-angles worked out once per k) */
function hornQ(hz, k) {
  const { NT, NP, an, aw, wt } = hornQGrid(),
    hn = hornHalf(k, hz.dn, hz.tn),
    hw = hornHalf(k, hz.dw, hz.tw);
  let s = 0;
  for (let o = 0; o < an.length; o++) {
    const D = Math.max(0.0316, Math.pow(0.5, (an[o] / hn) * (an[o] / hn) + (aw[o] / hw) * (aw[o] / hw)));
    s += D * D * wt[o];
  }
  return (4 * Math.PI) / (s * (Math.PI / NT) * ((2 * Math.PI) / NP));
}
/** what a horn mouth's pressure at the mic is multiplied by so its ON-AXIS level is right. The solver's pressure (p1)
 *  is the power response into its space (as Hornresp shows it): no forward gain. On axis a radiator of power W and
 *  directivity Q gives p^2 = rho c W Q / (4 pi r^2) -- at low frequency (Q 1, the mouth small) that is the monopole
 *  rho w U / (4 pi r), which is what the room's images start from. Without a room the horn is in the box's own
 *  space (2 pi by default), with Q counted over that space. Cached per horn and frequency. */
const hgCache = new Map(),
  hzKeys = new WeakMap(); // each horn's cache key, made once (radGeo builds a fresh hz for every solve and never changes it)
function hornGain(hz, f, room4pi) {
  let hk = hzKeys.get(hz);
  if (hk == null) hzKeys.set(hz, (hk = JSON.stringify(hz)));
  const key = hk + '|' + f + '|' + (room4pi ? 1 : 0);
  let g = hgCache.get(key);
  if (g != null) return g;
  const w = 2 * Math.PI * f,
    c = HC.AIR.c,
    rho = HC.AIR.rho,
    k = w / c,
    Q = hornQ(hz, k),
    m = hz.m || 1;
  const rr = (mm) => HC.zRad(hz.S, w, mm).r / ((rho * w * w) / (((2 * Math.PI) / mm) * c)); // radiation resistance over its low-frequency value
  const p1 = hz.pr ? 1 : Math.sqrt(rr(m)); // what p1 already carries over the monopole (power response)
  g = room4pi ? Math.sqrt(Q * rr(0.5)) / p1 : Math.sqrt(Math.max(1, Q / (2 * m)) * rr(m)) / p1; // its space is 2 pi / m steradians: Q / 2m of the sphere's
  if (hgCache.size > 20000) hgCache.clear();
  hgCache.set(key, g);
  return g;
}
/** room surfaces' scattering: the share of each bounce's energy sent off in all directions instead of the mirror one,
 *  rising with frequency (s_max (f/500)^2 / (1 + (f/500)^2)); bare walls 0.1, a furnished room 0.3, cluttered 0.5 */
const SCATTER = {
  bare: { name: 'Bare walls', s: 0.1 },
  furnished: { name: 'Furnished room', s: 0.3 },
  cluttered: { name: 'Cluttered room', s: 0.5 },
};
const TEST = { scat0: false }; // test switches (test/room_checks.js): scat0 = no scattering, for exact image-source checks
const scatOf = (f) => {
  if (TEST.scat0) return 0;
  const S = SCATTER[(proj.mic && proj.mic.scat) || 'furnished'] || SCATTER.furnished,
    x = f / 500;
  return (S.s * x * x) / (1 + x * x);
}; // reflection tables: cos(theta) bins, powers (bounces)
/** images between two parallel surfaces at 0 and L (has0 / has1: is that surface there) of a source at u:
 *  [position, bounces off the 0 surface, bounces off the L surface], up to N round trips */
function chain(u, L, has0, has1, N) {
  const out = [[u, 0, 0]];
  if (has0 && has1) {
    for (let n = -N; n <= N; n++) {
      const m = Math.abs(n);
      if (n) out.push([2 * n * L + u, m, m]);
      out.push(n >= 1 ? [2 * n * L - u, n - 1, n] : [2 * n * L - u, m + 1, m]);
    }
  } else if (has0) out.push([-u, 1, 0]);
  else if (has1) out.push([2 * L - u, 0, 1]);
  return out;
}
/** per radiator: every path to the mic as its distance (m) and how many times it bounces off each surface
 *  (floor, ceiling, back wall, left wall, right wall), worked out once per mic / room / geometry change */
const imgCache = new WeakMap();
function micImgs(geo, pt) {
  const mc0 = proj.mic,
    mc = pt ? { x: pt.x, y: pt.y } : mc0,
    rm = room,
    mz = pt ? pt.z : micZAbs(),
    order = (pt && pt.o) || maxOrder(),
    ear = !!(pt && pt.an != null),
    aim = ear ? earDir(pt.an, pt.el || 0) : micAim(),
    key = JSON.stringify([mc.x, mc.y, mz, rm, geo.zc, order, aim, ear && pt.fw, ear && pt.sg]);
  const efw = ear && pt.fw,
    eup = efw ? earUp(aim, efw, pt.sg) : null; // an ear with its head's frame: the outer ear too
  let cm = imgCache.get(geo);
  if (!cm) imgCache.set(geo, (cm = new Map()));
  if (cm.has(key)) return cm.get(key);
  // drop paths that lose 98 % even off the most reflective surface each could be
  const list = geo.map((g) => {
    if (!g) return null;
    const cps = (geo.copies || [0]).map((c) => c + (geo.zc || 0)); // every copy, at its spot in the room
    const at = (k) => (g.cp ? g.cp[k] : { x: g.x, y: g.y, z: 0 }); // this copy's (rotated) position of the radiator
    const nrm = (k) => (g.cn ? g.cn[k] : { x: g.nx || 0, y: g.ny || 0, z: 0 }); // where this copy's radiator faces
    const vax = (k) => (g.cva ? g.cva[k] : g.va); // a horn's narrow-coverage axis, this copy
    if (!rm)
      return cps.map((zc, k) => {
        const q = at(k),
          nn = nrm(k),
          va = vax(k),
          ex = mc.x - q.x,
          ey = mc.y - q.y,
          ez = mz - (zc + q.z),
          D = Math.hypot(ex, ey, ez) || 1;
        return {
          d: Math.max(0.05, D / 1000),
          n: [0, 0, 0, 0, 0],
          ct: (nn.x * ex + nn.y * ey + nn.z * ez) / D,
          cv: va ? (va.x * ex + va.y * ey + va.z * ez) / D : 0,
        };
      });
    const out = [];
    const a0 = -rm.Wr / 2; // left side wall (the room's centre is z = 0)
    for (let k = 0; k < cps.length; k++) {
      // every copy of the cabinet, at its own sideways position and pan
      const zc = cps[k],
        q = at(k);
      const xs = [[q.x, 0]];
      if (rm.wall) xs.push([2 * rm.xw - q.x, 1]);
      const NC = Math.ceil(order / 2); // enough round trips for the chosen number of bounces
      const ys = chain(q.y - rm.yf, rm.H, rm.floor, rm.ceil, NC);
      const zs = rm.sides ? chain(zc + q.z - a0, rm.Wr, true, true, NC) : [[zc + q.z - a0, 0, 0]];
      for (const [x, nw] of xs)
        for (const [y, nf, nc] of ys)
          for (const [z, nl, nr] of zs) {
            if (nw + nf + nc + nl + nr > order) continue; // more bounces than asked for
            const ex = mc.x - x,
              ey = mc.y - rm.yf - y,
              ez = a0 + z - mz,
              D = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1,
              bin = (v) => Math.min(RNB - 1, Math.floor((Math.abs(v) / D) * RNB));
            const nn = nrm(k),
              mx = nw % 2 ? -1 : 1,
              my = (nf + nc) % 2 ? -1 : 1,
              mzz = (nl + nr) % 2 ? -1 : 1; // the image faces the mirrored way
            const path = {
              d: Math.max(0.05, D / 1000),
              n: [nf, nc, nw, nl, nr],
              cb: [bin(ey), bin(ex), bin(ez)],
              ct: (mx * nn.x * ex + my * nn.y * ey - mzz * nn.z * ez) / D,
            }; // cos of the angle to the floor/ceiling, back wall, side walls
            const va = vax(k);
            if (va) path.cv = (mx * va.x * ex + my * va.y * ey - mzz * va.z * ez) / D; // a horn: the share along its narrow axis
            if (aim) {
              const cs = (-ex * aim[0] - ey * aim[1] + ez * aim[2]) / D;
              if (ear) path.hc = cs;
              else path.mg = 0.5 * (1 + cs);
            }
            if (efw) {
              const N = PIN_N;
              path.hc = pinDeq(pinQ(path.hc, N[0]), N[0]);
              path.hf = pinDeq(pinQ((-ex * efw[0] - ey * efw[1] + ez * efw[2]) / D, N[1]), N[1]);
              path.hu = pinDeq(pinQ((-ex * eup[0] - ey * eup[1] + ez * eup[2]) / D, N[2]), N[2]);
            } // and to the nose and crown, in the GPU's steps   // an ear: the angle it arrives at, for the head's level at each frequency; a cardioid: (1 + cos) / 2
            if (rm.panels.length && nf + nc + nw + nl + nr) {
              // every bounce that lands on a panel takes the panel's reflection
              const bh = bounceHits(rm, [x, rm.yf + y, a0 + z], [mc.x, mc.y, mz], path.n);
              if (bh.ph.length) {
                path.ph = bh.ph;
                path.n = bh.n;
              }
            }
            if ((rm.blocks || []).length) {
              // free-standing (or any) absorbers in the way
              const skip = (path.ph || []).map((pi) => rm.panels[pi].blk).filter((b) => b != null),
                bl = pathBlocks(
                  rm,
                  [q.x, q.y, zc + q.z],
                  [mc.x, mc.y, mz],
                  [x, rm.yf + y, a0 + z],
                  [nf, nc, nw, nl, nr],
                  skip,
                );
              if (bl) path.blk = bl;
            }
            out.push(path);
          }
    }
    return out;
  });
  if (cm.size > 40) cm.clear();
  cm.set(key, list);
  return list;
}
/** length (mm) of the segment A -> B inside box bx (axis-aligned, x/y/z bounds) */
function segInBox(A, B, bx) {
  let t0 = 0,
    t1 = 1;
  const lo = [bx.x0, bx.y0, bx.z0],
    hi = [bx.x1, bx.y1, bx.z1];
  for (let k = 0; k < 3; k++) {
    const D = B[k] - A[k];
    if (Math.abs(D) < 1e-9) {
      if (A[k] < lo[k] || A[k] > hi[k]) return 0;
      continue;
    }
    let ta = (lo[k] - A[k]) / D,
      tb = (hi[k] - A[k]) / D;
    if (ta > tb) [ta, tb] = [tb, ta];
    t0 = Math.max(t0, ta);
    t1 = Math.min(t1, tb);
    if (t0 >= t1) return 0;
  }
  return (t1 - t0) * Math.hypot(B[0] - A[0], B[1] - A[1], B[2] - A[2]);
}
/** where the line from A toward B first leaves the room (through a surface that's on): the point */
function roomExit(rm, A, B) {
  let t = 1;
  const D = [B[0] - A[0], B[1] - A[1], B[2] - A[2]];
  const hit = (k, plane) => {
    if (Math.abs(D[k]) < 1e-9) return;
    const u = (plane - A[k]) / D[k];
    if (u > 1e-9 && u < t) t = u;
  };
  if (rm.wall) hit(0, rm.xw);
  if (rm.floor) hit(1, rm.yf);
  if (rm.ceil) hit(1, rm.yc);
  if (rm.sides) {
    hit(2, -rm.Wr / 2);
    hit(2, rm.Wr / 2);
  }
  return [A[0] + t * D[0], A[1] + t * D[1], A[2] + t * D[2]];
}
/** the absorber boxes a path crosses on its way from the source S to the mic M (image I; bounces n): [{j, L (mm)}].
 *  The first leg (from the source) and the last leg (to the mic) are followed; legs between two walls aren't. */
function pathBlocks(rm, S, M, I, n, skip) {
  const segs = [];
  if (!n.some(Boolean)) segs.push([S, M]);
  else {
    segs.push([M, roomExit(rm, M, I)]);
    const par = [n[2], n[0] + n[1], n[3] + n[4]].map((v) => v % 2); // per axis: an odd number of bounces mirrors it
    const Mi = [0, 1, 2].map((k) => (par[k] ? I[k] + S[k] - M[k] : M[k] - I[k] + S[k])); // the mic seen from the source's side
    segs.push([S, roomExit(rm, S, Mi)]);
  }
  const out = [];
  rm.blocks.forEach((bx, j) => {
    if (skip.includes(j)) return;
    const loc = (P) => {
      if (bx.M) {
        const d = [P[0] - bx.c[0], P[1] - bx.c[1], P[2] - bx.c[2]],
          M = bx.M;
        return [0, 1, 2].map((k) => bx.c[k] + M[0][k] * d[0] + M[1][k] * d[1] + M[2][k] * d[2]);
      }
      if (!bx.rot) return P;
      const q = unrotPt(bx.rot, P[0], P[1], P[2] - bx.zc);
      return [q.x, q.y, q.z + bx.zc];
    }; // into the box's own (unrotated) frame
    let L = 0;
    for (const [a, b] of segs) L += segInBox(loc(a), loc(b), bx);
    if (L > 1) out.push({ j, L: L * bx.frac });
  });
  return out.length ? out : null;
}
/** the panel (index) covering point P on surface sf, if any (flat layers only: not turned, tilted or standing off) */
function panelOn(rm, sf, P) {
  const out = Math.abs(P[0] - rm.xw),
    up = P[1] - rm.yf;
  const u = sf === 'back' || sf === 'floor' || sf === 'ceil' ? P[2] : out,
    v = sf === 'floor' || sf === 'ceil' ? out : up;
  const i = rm.panels.findIndex(
    (q) =>
      !q.pan && !q.tilt && !q.nolayer && q.surf === sf && Math.abs(u - q.u) <= q.w / 2 && Math.abs(v - q.v) <= q.h / 2,
  );
  return i >= 0 ? i : null;
}
/** every bounce on the way from image I to the mic M: the straight line through the mirrored rooms crosses a wall plane
 *  at each bounce; folded back into the real room, that crossing is where the bounce lands. Returns the panels hit
 *  (indices) and how many bounces each bare surface keeps [floor, ceiling, back, left, right]. */
function bounceHits(rm, I, M, n) {
  const d = [M[0] - I[0], M[1] - I[1], M[2] - I[2]],
    a0 = -rm.Wr / 2,
    ev = [],
    md = (a, m) => ((a % m) + m) % m;
  if (rm.wall && (I[0] - rm.xw) * (M[0] - rm.xw) < 0) ev.push([(rm.xw - I[0]) / d[0], 'back']);
  const planes = (i, base, L, s0, s1) => {
    if (Math.abs(d[i]) < 1e-9) return;
    const a = (I[i] - base) / L,
      b = (M[i] - base) / L;
    for (let m = Math.ceil(Math.min(a, b) - 1e-9); m <= Math.floor(Math.max(a, b) + 1e-9); m++) {
      if (Math.abs(m - a) < 1e-9 || Math.abs(m - b) < 1e-9) continue;
      ev.push([(base + m * L - I[i]) / d[i], md(m, 2) === 0 ? s0 : s1]);
    }
  };
  planes(1, rm.yf, rm.H, 'floor', 'ceil');
  if (rm.sides) planes(2, a0, rm.Wr, 'left', 'right');
  const fold = (v, base, L) => {
    const r = md(v - base, 2 * L);
    return base + (r > L ? 2 * L - r : r);
  };
  const nn = n.slice(),
    ph = [],
    IX = { floor: 0, ceil: 1, back: 2, left: 3, right: 4 };
  for (const [t, sf] of ev) {
    if (!(t > 0 && t < 1)) continue;
    const P = [I[0] + t * d[0], I[1] + t * d[1], I[2] + t * d[2]];
    if (rm.wall && (P[0] - rm.xw) * (M[0] - rm.xw) < 0) P[0] = 2 * rm.xw - P[0];
    P[1] = fold(P[1], rm.yf, rm.H);
    if (rm.sides) P[2] = fold(P[2], a0, rm.Wr);
    const pi = panelOn(rm, sf, P);
    if (pi != null && nn[IX[sf]] > 0) {
      ph.push(pi);
      nn[IX[sf]]--;
    }
  }
  return { ph, n: nn };
}
/** a first reflection off surface sf, from the mic M to image I: the panel (index) it lands on, if any.
 *  Panel coordinates: back wall u = across (room z), v = up; side walls u = out from the back wall, v = up;
 *  ceiling / floor u = across, v = out from the back wall. */
function panelHit(rm, M, I, sf) {
  const ax = sf === 'back' ? 0 : sf === 'floor' || sf === 'ceil' ? 1 : 2;
  const plane =
    sf === 'back' ? rm.xw : sf === 'floor' ? rm.yf : sf === 'ceil' ? rm.yc : sf === 'left' ? -rm.Wr / 2 : rm.Wr / 2;
  const den = I[ax] - M[ax];
  if (Math.abs(den) < 1e-9) return null;
  const t = (plane - M[ax]) / den,
    P = [0, 1, 2].map((k) => M[k] + t * (I[k] - M[k]));
  const out = Math.abs(P[0] - rm.xw),
    up = P[1] - rm.yf;
  const u = sf === 'back' || sf === 'floor' || sf === 'ceil' ? P[2] : out,
    v = sf === 'floor' || sf === 'ceil' ? out : up;
  const i = rm.panels.findIndex(
    (q) =>
      !q.pan && !q.tilt && !q.nolayer && q.surf === sf && Math.abs(u - q.u) <= q.w / 2 && Math.abs(v - q.v) <= q.h / 2,
  );
  return i >= 0 ? i : null;
}
/** a panel's pressure reflection at normal incidence: a fibrous layer d thick on the hard surface, (1 - beta) / (1 + beta) */
function panelR(q, w) {
  // (Zs - rho c) / (Zs + rho c), the layer over its air gap (if any) on the hard surface
  const Zs = HC.layerZs(w, q.d / 1000, HG.fiberProps(q.dens || 48).sigma, (q.gap || 0) / 1000),
    rc = HC.AIR.rho * HC.AIR.c;
  return HC.div(HC.sub(Zs, { r: rc, i: 0 }), HC.add(Zs, { r: rc, i: 0 }));
}
/** pressure at the mic from one solve of a cabinet: every radiator over every path, 1/r, r/c delay and the
 *  reflection of each surface it bounced off, at this frequency. ords (CPU only): the bounce counts to sum up to, all
 *  in one pass over the paths (pt.o, the highest of them, sets which paths there are): returns one pressure for each. */
let MICP_PARTS = false; // micP: return the coherent sum and the scattered energy apart ({ r, i, Ed }), for the room's impulse response
function micP(s, geo, f, pt, ords) {
  const mc = proj.mic,
    w = 2 * Math.PI * f,
    c = HC.AIR.c,
    rm = room;
  const r0 = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000; // time zero: sound leaving the anchor
  const k = rm ? geo.free : 1;
  const TC = rm && !ords && gpuWanted() ? roomCached(geo, f, pt) : null;
  if (TC) {
    // the GPU already summed the room for each radiator
    let pr = 0,
      pi = 0,
      Ed = 0;
    s.rad.forEach((r, i) => {
      if (!r.p1) return;
      if (!geo[i]) {
        pr += r.p1.r;
        pi += r.p1.i;
        return;
      }
      const hg = geo[i].hz ? hornGain(geo[i].hz, f, true) : 1; // a horn's forward gain (its pattern is in the GPU's sum)
      const o = TC.base + (i * TC.nF + TC.fi) * 4,
        tr = TC.d[o] * hg,
        ti = TC.d[o + 1] * hg;
      pr += r.p1.r * tr - r.p1.i * ti;
      pi += r.p1.r * ti + r.p1.i * tr;
      Ed += (r.p1.r * r.p1.r + r.p1.i * r.p1.i) * TC.d[o + 2] * hg * hg;
    });
    if (MICP_PARTS) return { r: pr, i: pi, Ed }; // the room's impulse response wants them apart: the coherent paths, and the scattered energy
    if (Ed > 0) {
      const m2 = pr * pr + pi * pi,
        s2 = m2 > 0 ? Math.sqrt((m2 + Ed) / m2) : 0;
      if (m2 > 0) {
        pr *= s2;
        pi *= s2;
      } else pr = Math.sqrt(Ed);
    }
    return { r: pr, i: pi };
  }
  const imgs = micImgs(geo, pt);
  const rt = rm ? surfTabs(rm, f) : null; // per surface: its reflection at each angle, to each power
  const gainOf = (im) => {
    const n = im.n,
      b = im.cb;
    if (!rt || !b) return 1;
    return (
      rt[0][b[0] * RNP + n[0]] * rt[1][b[0] * RNP + n[1]] * rt[2][b[1] * RNP + n[2]] * rt[3][b[2] * RNP + n[3] + n[4]]
    );
  };
  const pR = rm && rm.panels.length ? panelRs(rm, f) : null; // each panel's reflection at this frequency
  const tC = new Map(),
    tOf = (b) => {
      const Lb = Math.round(b.L / 5),
        key = b.j + ':' + Lb;
      let T = tC.get(key);
      if (!T) {
        T = blockT(rm, b.j, Lb, f);
        tC.set(key, T);
      }
      return T;
    };
  const sc = rm ? scatOf(f) : 0,
    keepS = [];
  for (let n = 0; n <= 3 * RNP; n++) keepS.push(Math.pow(1 - sc, n)); // specular energy kept after n bounces
  const ear = !!(pt && pt.an != null),
    dfac = ear ? headDif(f) : micAim() ? 1 / 3 : 1; // diffuse (scattered) energy: an ear on a head takes the head's diffuse-field share, a cardioid a third
  const OR = ords || [Infinity],
    nO = OR.length,
    pr = new Float64Array(nO),
    pi = new Float64Array(nO),
    Ed = new Float64Array(nO);
  const tr = new Float64Array(nO),
    ti = new Float64Array(nO),
    e = new Float64Array(nO);
  s.rad.forEach((r, i) => {
    if (!r.p1) return;
    const L = imgs[i];
    if (!L) {
      for (let q = 0; q < nO; q++) {
        pr[q] += r.p1.r;
        pi[q] += r.p1.i;
      }
      return;
    }
    const g = geo[i],
      ka = g && g.S ? (w / c) * Math.sqrt(g.S / Math.PI) : 0; // the radiator's size next to the wavelength
    const hz = g && g.hz,
      hg = hz ? hornGain(hz, f, !!rm) : 1; // a horn: its own pattern, and its forward gain
    tr.fill(0);
    ti.fill(0);
    e.fill(0); // the room's transfer for this radiator (coherent), and its diffuse (scattered) energy
    for (let j = 0; j < L.length; j++) {
      const im = L[j],
        n = im.n,
        ph = (-w * (im.d - r0)) / c,
        cs = Math.cos(ph),
        sn = Math.sin(ph),
        D = hz ? hg * hornDir(hz, w / c, im.ct, im.cv || 0) : dirOf(ka, im.ct, g && g.br ? (w / c) * g.br : 0);
      let G = { r: gainOf(im), i: 0 }; // the bare surfaces it bounced off
      if (im.ph && pR) for (const p of im.ph) G = HC.mul(G, pR[p]); // and the panels it landed on
      if (im.blk) for (const b of im.blk) G = HC.mul(G, tOf(b)); // through an absorber
      const nb = n[0] + n[1] + n[2] + n[3] + n[4] + (im.ph ? im.ph.length : 0),
        ks = keepS[Math.min(nb, keepS.length - 1)],
        a =
          ((D * Math.sqrt(ks)) / im.d) *
          (im.hc != null
            ? headMag(f, im.hc) * (im.hf != null ? pinna(f, im.hc, im.hf, im.hu) : 1)
            : im.mg != null
              ? im.mg
              : 1);
      const cr = (G.r * cs - G.i * sn) * a,
        ci = (G.r * sn + G.i * cs) * a,
        ce = nb && sc ? (((G.r * G.r + G.i * G.i) * D * D * (1 - ks)) / (im.d * im.d)) * dfac : 0; // and what scattered off this path still arrives, as energy
      for (let q = 0; q < nO; q++)
        if (nb <= OR[q]) {
          tr[q] += cr;
          ti[q] += ci;
          e[q] += ce;
        } // into every bounce count it's within
    }
    const p1 = r.p1,
      m1 = p1.r * p1.r + p1.i * p1.i;
    for (let q = 0; q < nO; q++) {
      const a = tr[q] * k,
        b = ti[q] * k;
      pr[q] += p1.r * a - p1.i * b;
      pi[q] += p1.r * b + p1.i * a;
      Ed[q] += m1 * e[q] * k * k;
    }
  });
  const out = [];
  for (let q = 0; q < nO; q++) {
    let a = pr[q],
      b = pi[q];
    if (Ed[q] > 0) {
      // the scattered energy adds to the level without a phase of its own: it fills the dips
      const m2 = a * a + b * b,
        sc2 = m2 > 0 ? Math.sqrt((m2 + Ed[q]) / m2) : 0;
      if (m2 > 0) {
        a *= sc2;
        b *= sc2;
      } else a = Math.sqrt(Ed[q]);
    }
    out.push({ r: a, i: b });
  }
  return ords ? out : out[0];
}
