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
  return sphMu((2 * Math.PI * f * HEAD_A) / HC.AIR.c, cs);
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
/** where an ear listens best, in degrees round from the nose toward its side (level with the head): the head and the
 *  outer ear's level averaged (power) over 2 to 8 kHz in third octaves, at its peak. The ear sits at 100 degrees, but
 *  the outer ear opens forward, so it hears best about 50 degrees round (Shaw 1974: more gain at 60 than at 0 or 90).
 *  Only the ear arrows show it: the sums use the full head and outer ear for every direction. */
let earAxisMemo = null;
function earAxisDeg() {
  if (earAxisMemo != null) return earAxisMemo;
  const fl = [];
  for (let f = 2000; f <= 8001; f *= Math.pow(2, 1 / 3)) fl.push(f);
  let best = -1e9;
  earAxisMemo = 100;
  for (let az = 0; az <= 180; az++) {
    const a = (az * Math.PI) / 180,
      cs = Math.cos(a) * EAR_C + Math.sin(a) * EAR_S,
      fw = Math.cos(a);
    const p = fl.reduce((s, f) => s + Math.pow(headMag(f, cs) * pinna(f, cs, fw, 0), 2), 0);
    if (p > best) {
      best = p;
      earAxisMemo = az;
    }
  }
  return earAxisMemo;
}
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
 *  radius R (kR). In a room (free: its sources in free air) against free air, so the box's forward gain comes in, 1 in
 *  the bass up to 2 (+6 dB) facing it once the box is big next to the wavelength (the baffle step); without one against
 *  its own on-axis level, as the 1 m response already has it. kR 0 (no box known): the old rule, the 90-degree level
 *  fading toward the back as the wavelength gets small next to the radiator. */
function dirOf(ka, ct, kR, free) {
  if (ct == null) return 1;
  const sn = Math.sqrt(Math.max(0, 1 - ct * ct));
  if (kR > 0) {
    const d = ka > 0.05 ? PIST[Math.round(Math.min(40, ka * (ct >= 0 ? sn : 1)) * 100)] : 1;
    return free ? d * sphMu(kR, ct) : (d * sphMu(kR, ct)) / sphMu(kR, 1);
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
// Air absorption (ISO 9613-1), at 20 °C, 50 % relative humidity and sea-level pressure: the oxygen and nitrogen
// relaxations plus the classical loss. AIRK.a, b, c and the two relaxation frequencies give the amplitude loss in
// nepers per metre: f^2 (a + b / (fO + f^2 / fO) + c / (fN + f^2 / fN)); 20 log10(e) = 8.686 times that is dB/m
// (about 0.005 dB/m at 1 kHz, 0.03 at 4 kHz, 0.1 at 10 kHz). Every path loses it over its whole length, so a long,
// many-bounce path keeps far less treble than the direct sound. The GPU's sum uses the same numbers (AIRK in its code).
const AIRK = (() => {
  const T = 293.15,
    T0 = 293.15,
    T01 = 273.16,
    RH = 50,
    h = RH * Math.pow(10, -6.8346 * Math.pow(T01 / T, 1.261) + 4.6151), // molar water vapour, % (pressure at reference)
    t = T / T0;
  return {
    fO: 24 + (4.04e4 * h * (0.02 + h)) / (0.391 + h),
    fN: Math.pow(t, -0.5) * (9 + 280 * h * Math.exp(-4.17 * (Math.pow(t, -1 / 3) - 1))),
    a: 1.84e-11 * Math.sqrt(t),
    b: Math.pow(t, -2.5) * 0.01275 * Math.exp(-2239.1 / T),
    c: Math.pow(t, -2.5) * 0.1068 * Math.exp(-3352 / T),
  };
})();
/** air absorption at f: nepers per metre (amplitude) */
const airNp = (f) => {
  const K = AIRK,
    f2 = f * f;
  return f2 * (K.a + K.b / (K.fO + f2 / K.fO) + K.c / (K.fN + f2 / K.fN));
};
/** the room's scattering at the top (0 to 1, the Room panel's Scattering slider); projects saved with the old menu
 *  (bare / furnished / cluttered) read as its value */
function scatTop() {
  const v = proj.mic && proj.mic.scat;
  if (typeof v === 'number' && isFinite(v)) return Math.max(0, Math.min(1, v));
  return (SCATTER[v || 'furnished'] || SCATTER.furnished).s;
}
const TEST = { scat0: false }; // test switches (test/room_checks.js): scat0 = no scattering, for exact image-source checks
const scatOf = (f) => {
  if (TEST.scat0) return 0;
  const x = f / 500;
  return (scatTop() * x * x) / (1 + x * x);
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
// ---- a room with turned walls: each surface a plane of its own, the paths traced exactly (images of images, each
//      checked to land on its wall inside the room), up to rotMaxB() bounces
const SURF_IX = { floor: 0, ceil: 1, wall: 2, left: 3, right: 4, front: 5 }; // (the order of a path's bounce counts, n)
/** the room's surfaces that are on, as planes: { sf, ix (its place in n), p (a point on it), n (its outward normal),
 *  turned }. The back and front walls turn about their middles (+: the right-hand end, as you face the speakers from
 *  the mic, away from the room), the side walls about their back corners and the ceiling along its back edge (+: the
 *  room opens out toward the front) */
function roomPlanes(rm) {
  const sd = rm.side || 1,
    into = -sd,
    r = rm.rot || {},
    rad = (a) => ((+a || 0) * Math.PI) / 180,
    out = [];
  const add = (sf, p, n, a) => out.push({ sf, ix: SURF_IX[sf], p, n, turned: Math.abs(a || 0) > 0.01 });
  if (rm.floor) add('floor', [0, rm.yf, 0], [0, -1, 0], 0);
  if (rm.ceil) {
    const a = rad(r.ceil);
    add('ceil', [rm.xw, rm.yc, 0], [-into * Math.sin(a), Math.cos(a), 0], r.ceil);
  }
  if (rm.wall) {
    const a = rad(r.wall);
    add('wall', [rm.xw, 0, 0], [sd * Math.cos(a), 0, -Math.sin(a)], r.wall);
  }
  if (rm.front) {
    const a = rad(r.front);
    add('front', [rm.xw + into * rm.Lr, 0, 0], [into * Math.cos(a), 0, -Math.sin(a)], r.front);
  }
  if (rm.left) {
    const a = rad(r.left);
    add('left', [rm.xw, 0, -rm.Wr / 2], [-into * Math.sin(a), 0, -Math.cos(a)], r.left);
  }
  if (rm.right) {
    const a = rad(r.right);
    add('right', [rm.xw, 0, rm.Wr / 2], [-into * Math.sin(a), 0, Math.cos(a)], r.right);
  }
  return out;
}
const v3sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
  v3dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
/** every path from S to M off the planes PL, up to order bounces: [{ D (mm), seq (plane indices, from the source), R
 *  (the reflection points, from the source), cs (the cos of each one's angle to its wall) }] */
function rotPaths(S, M, PL, order) {
  const out = [],
    eps = 0.5; // mm
  const inside = (P, skip) => PL.every((pl, j) => j === skip || v3dot(v3sub(P, pl.p), pl.n) <= eps);
  const walk = (imgs, seq) => {
    // (back from the mic: each leg must cross its wall between its two ends, and land inside the room)
    const R = [],
      cs = [];
    let P = M;
    for (let k = seq.length - 1; k >= 0; k--) {
      const pl = PL[seq[k]],
        I = imgs[k + 1],
        d = v3sub(I, P),
        den = v3dot(d, pl.n);
      if (Math.abs(den) < 1e-9) return null;
      const t = v3dot(v3sub(pl.p, P), pl.n) / den;
      if (!(t > 1e-6 && t < 1 - 1e-6)) return null;
      const Q = [P[0] + t * d[0], P[1] + t * d[1], P[2] + t * d[2]];
      if (!inside(Q, seq[k])) return null;
      R.unshift(Q);
      cs.unshift(Math.abs(den) / Math.hypot(...d));
      P = Q;
    }
    const D = Math.hypot(...v3sub(M, imgs[seq.length]));
    return { D, seq: seq.slice(), R, cs };
  };
  const rec = (imgs, seq) => {
    const p = walk(imgs, seq);
    if (p) out.push(p);
    if (seq.length >= order) return;
    const I = imgs[imgs.length - 1];
    PL.forEach((pl, j) => {
      if (j === seq[seq.length - 1]) return;
      const h = v3dot(v3sub(I, pl.p), pl.n);
      if (h >= 0) return; // (only what's on the room's side of a wall reflects in it)
      const I2 = [I[0] - 2 * h * pl.n[0], I[1] - 2 * h * pl.n[1], I[2] - 2 * h * pl.n[2]];
      imgs.push(I2);
      seq.push(j);
      rec(imgs, seq);
      imgs.pop();
      seq.pop();
    });
  };
  rec([S], []);
  return out;
}
/** micImgs for a room with turned walls: the same path records, each bounce's own angle kept (bb: [surface, angle bin]) */
function rotImgs(rm, cps, at, nrm, vax, mc, mz, order, aim, ear, efw, eup) {
  const PL = roomPlanes(rm),
    M = [mc.x, mc.y, mz],
    SN = { floor: 'floor', ceil: 'ceil', wall: 'back', left: 'left', right: 'right' }; // (the panels' names for them)
  const out = [];
  for (let k = 0; k < cps.length; k++) {
    const zc = cps[k],
      q = at(k),
      S = [q.x, q.y, zc + q.z],
      nn = nrm(k),
      va = vax(k);
    for (const P of rotPaths(S, M, PL, order)) {
      const n = [0, 0, 0, 0, 0, 0],
        bb = [];
      P.seq.forEach((j, i) => {
        n[PL[j].ix]++;
        bb.push([PL[j].ix, Math.min(RNB - 1, Math.floor(P.cs[i] * RNB)), PL[j], P.R[i]]);
      });
      const first = P.R.length ? P.R[0] : M,
        last = P.R.length ? P.R[P.R.length - 1] : S,
        o = v3sub(first, S),
        Lo = Math.hypot(...o) || 1,
        u = v3sub(last, M),
        Lu = Math.hypot(...u) || 1; // (the way it leaves the radiator; where it comes to the mic from)
      const path = {
        d: Math.max(0.05, P.D / 1000),
        n,
        ct: (nn.x * o[0] + nn.y * o[1] + nn.z * o[2]) / Lo,
      };
      if (va) path.cv = (va.x * o[0] + va.y * o[1] + va.z * o[2]) / Lo;
      if (aim) {
        const cs = (u[0] * aim[0] + u[1] * aim[1] + u[2] * aim[2]) / Lu;
        if (ear) path.hc = cs;
        else path.mg = 0.5 * (1 + cs);
      }
      if (efw) {
        const N = PIN_N;
        path.hc = pinDeq(pinQ(path.hc, N[0]), N[0]);
        path.hf = pinDeq(pinQ((u[0] * efw[0] + u[1] * efw[1] + u[2] * efw[2]) / Lu, N[1]), N[1]);
        path.hu = pinDeq(pinQ((u[0] * eup[0] + u[1] * eup[1] + u[2] * eup[2]) / Lu, N[2]), N[2]);
      }
      // a bounce on a panel (on a wall that isn't turned) takes the panel's reflection in place of the wall's
      if (rm.panels.length)
        for (let i = bb.length - 1; i >= 0; i--) {
          const [ix, , pl, R] = bb[i],
            sf = SN[pl.sf];
          if (!sf || pl.turned) continue;
          const pi = panelOn(rm, sf, R);
          if (pi != null) {
            (path.ph || (path.ph = [])).push(pi);
            n[ix]--;
            bb.splice(i, 1);
          }
        }
      path.bb = bb.map(([ix, b]) => [ix, b]);
      if ((rm.blocks || []).length) {
        const skip = (path.ph || []).map((pi) => rm.panels[pi].blk).filter((b) => b != null),
          bl = blocksOn(
            rm,
            [S, ...P.R, M].slice(1).map((B, i, a) => [i ? a[i - 1] : S, B]),
            skip,
          ); // (every leg)
        if (bl) path.blk = bl;
      }
      out.push(path);
    }
  }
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
          n: [0, 0, 0, 0, 0, 0],
          ct: (nn.x * ex + nn.y * ey + nn.z * ez) / D,
          cv: va ? (va.x * ex + va.y * ey + va.z * ez) / D : 0,
        };
      });
    if (rm.rotated) return rotImgs(rm, cps, at, nrm, vax, mc, mz, order, aim, ear, efw, eup); // (turned walls)
    const out = [];
    const a0 = -rm.Wr / 2; // left side wall (the room's centre is z = 0)
    for (let k = 0; k < cps.length; k++) {
      // every copy of the cabinet, at its own sideways position and pan
      const zc = cps[k],
        q = at(k);
      const NC = Math.ceil(order / 2); // enough round trips for the chosen number of bounces
      // (out from the back wall into the room: the back wall at 0, the front wall at the room's length)
      const into = -(rm.side || 1),
        xs = chain(into * (q.x - rm.xw), rm.Lr, rm.wall, rm.front, NC).map(([s, n0, n1]) => [rm.xw + into * s, n0, n1]);
      const ys = chain(q.y - rm.yf, rm.H, rm.floor, rm.ceil, NC);
      const zs = chain(zc + q.z - a0, rm.Wr, rm.left, rm.right, NC);
      for (const [x, nw, nfr] of xs)
        for (const [y, nf, nc] of ys)
          for (const [z, nl, nr] of zs) {
            if (nw + nfr + nf + nc + nl + nr > order) continue; // more bounces than asked for
            const ex = mc.x - x,
              ey = mc.y - rm.yf - y,
              ez = a0 + z - mz,
              D = Math.sqrt(ex * ex + ey * ey + ez * ez) || 1,
              bin = (v) => Math.min(RNB - 1, Math.floor((Math.abs(v) / D) * RNB));
            const nn = nrm(k),
              mx = (nw + nfr) % 2 ? -1 : 1,
              my = (nf + nc) % 2 ? -1 : 1,
              mzz = (nl + nr) % 2 ? -1 : 1; // the image faces the mirrored way
            const path = {
              d: Math.max(0.05, D / 1000),
              n: [nf, nc, nw, nl, nr, nfr],
              cb: [bin(ey), bin(ex), bin(ez)],
              ct: (mx * nn.x * ex + my * nn.y * ey - mzz * nn.z * ez) / D,
            }; // bounces off the floor, ceiling, back, left, right and front walls; cos of the angle to the floor/ceiling, back/front walls, side walls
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
            const nbn = nf + nc + nw + nl + nr + nfr,
              Ii = [x, rm.yf + y, a0 + z],
              Mi = [mc.x, mc.y, mz],
              wc = nbn && (rm.panels.length || (rm.blocks || []).length) ? wallCross(rm, Ii, Mi) : null; // where each bounce lands
            if (rm.panels.length && nbn) {
              // every bounce that lands on a panel takes the panel's reflection
              const bh = bounceHits(rm, wc, path.n);
              if (bh.ph.length) {
                path.ph = bh.ph;
                path.n = bh.n;
              }
            }
            if ((rm.blocks || []).length) {
              // free-standing (or any) absorbers in the way
              const skip = (path.ph || []).map((pi) => rm.panels[pi].blk).filter((b) => b != null),
                bl = pathBlocks(rm, [q.x, q.y, zc + q.z], Mi, wc, skip);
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
/** the absorber boxes a path crosses on its way from the source S to the mic M: [{j, L (mm)}]. Every leg is followed,
 *  wall to wall as well (wc: wallCross's bounces; none: the direct sound), so a trap in a corner soaks every path that
 *  passes through that corner, however many bounces in. */
function pathBlocks(rm, S, M, wc, skip) {
  const pts = [S];
  if (wc)
    wc.filter((e) => e[0] > 0 && e[0] < 1)
      .sort((a, b) => a[0] - b[0])
      .forEach((e) => pts.push(e[2]));
  pts.push(M);
  const segs = [];
  for (let i = 1; i < pts.length; i++) segs.push([pts[i - 1], pts[i]]);
  return blocksOn(rm, segs, skip);
}
/** the absorber boxes these legs ([[A, B], ...]) cross: [{j, L (mm)}], or null */
function blocksOn(rm, segs, skip) {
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
 *  at each bounce; folded back into the real room, that crossing is where the bounce lands. Returns [t along I -> M,
 *  surface, the point in the real room] for each (in no set order). */
function wallCross(rm, I, M) {
  const d = [M[0] - I[0], M[1] - I[1], M[2] - I[2]],
    a0 = -rm.Wr / 2,
    ev = [],
    md = (a, m) => ((a % m) + m) % m;
  const into = -(rm.side || 1),
    sOf = (x) => into * (x - rm.xw), // (out from the back wall: the front wall at the room's length)
    xOf = (s) => rm.xw + into * s;
  const planes = (i, base, L, s0, s1) => {
    if (Math.abs(d[i]) < 1e-9) return;
    const a = (I[i] - base) / L,
      b = (M[i] - base) / L;
    for (let m = Math.ceil(Math.min(a, b) - 1e-9); m <= Math.floor(Math.max(a, b) + 1e-9); m++) {
      if (Math.abs(m - a) < 1e-9 || Math.abs(m - b) < 1e-9) continue;
      ev.push([(base + m * L - I[i]) / d[i], md(m, 2) === 0 ? s0 : s1]);
    }
  };
  // (one wall of a pair: crossing it once; both: every plane between, alternately)
  const pair = (i, base, L, has0, has1, s0, s1) => {
    if (has0 && has1) return planes(i, base, L, s0, s1);
    const at = has0 ? base : base + L;
    if ((has0 || has1) && (I[i] - at) * (M[i] - at) < 0) ev.push([(at - I[i]) / d[i], has0 ? s0 : s1]);
  };
  if (rm.wall || rm.front) {
    // the back and front walls, out from the back wall (the x axis may run either way)
    const sI = sOf(I[0]),
      sM = sOf(M[0]),
      ds = sM - sI,
      L = rm.Lr;
    if (rm.wall && rm.front) {
      if (Math.abs(ds) > 1e-9)
        for (let m = Math.ceil(Math.min(sI, sM) / L - 1e-9); m <= Math.floor(Math.max(sI, sM) / L + 1e-9); m++) {
          if (Math.abs(m - sI / L) < 1e-9 || Math.abs(m - sM / L) < 1e-9) continue;
          ev.push([(m * L - sI) / ds, md(m, 2) === 0 ? 'back' : 'front']);
        }
    } else {
      const at = rm.wall ? 0 : L;
      if ((sI - at) * (sM - at) < 0) ev.push([(at - sI) / ds, rm.wall ? 'back' : 'front']);
    }
  }
  planes(1, rm.yf, rm.H, 'floor', 'ceil');
  pair(2, a0, rm.Wr, rm.left, rm.right, 'left', 'right');
  const fold = (v, base, L) => {
    const r = md(v - base, 2 * L);
    return base + (r > L ? 2 * L - r : r);
  };
  // (back into the real room: a pair folds, one wall mirrors what's past it)
  const back = (v, m, base, L, has0, has1) => {
    if (has0 && has1) return fold(v, base, L);
    const at = has0 ? base : base + L;
    return (has0 || has1) && (v - at) * (m - at) < 0 ? 2 * at - v : v;
  };
  for (const e of ev) {
    const t = e[0],
      P = [I[0] + t * d[0], I[1] + t * d[1], I[2] + t * d[2]];
    P[0] = xOf(back(sOf(P[0]), sOf(M[0]), 0, rm.Lr, rm.wall, rm.front));
    P[1] = fold(P[1], rm.yf, rm.H);
    P[2] = back(P[2], M[2], a0, rm.Wr, rm.left, rm.right);
    e.push(P);
  }
  return ev;
}
/** the panels a path's bounces (wallCross) land on (indices), and how many bounces each bare surface keeps [floor,
 *  ceiling, back, left, right, front] */
function bounceHits(rm, wc, n) {
  const nn = n.slice(),
    ph = [],
    IX = { floor: 0, ceil: 1, back: 2, left: 3, right: 4, front: 5 };
  for (const [t, sf, P] of wc) {
    if (!(t > 0 && t < 1)) continue;
    const pi = panelOn(rm, sf, P);
    if (pi != null && nn[IX[sf]] > 0) {
      ph.push(pi);
      nn[IX[sf]]--;
    }
  }
  return { ph, n: nn };
}
/** a panel's pressure reflection at normal incidence: a fibrous layer d thick on the hard surface, (1 - beta) / (1 + beta) */
function panelR(q, w) {
  // (Zs - rho c) / (Zs + rho c), the layer over its air gap (if any) on the hard surface
  const Zs = HC.layerZs(w, q.d / 1000, HG.fiberProps(q.dens || 48).sigma, (q.gap || 0) / 1000),
    rc = HC.AIR.rho * HC.AIR.c;
  return HC.div(HC.sub(Zs, { r: rc, i: 0 }), HC.add(Zs, { r: rc, i: 0 }));
}
/** the room's transfer from each radiator to one mic point at f, every bounce count in ords at once: per radiator,
 *  null (it reaches the mic only directly) or [re, im, scattered energy] for each bounce count, the free-air factor in.
 *  use(i): which radiators (all when left out); noHg: leave a horn's forward gain out (the cache adds it when read). */
function roomT(geo, f, pt, ords, use, noHg) {
  const mc = proj.mic,
    w = 2 * Math.PI * f,
    c = HC.AIR.c,
    rm = room;
  const r0x = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, micZRel()) / 1000, // time zero: sound leaving the anchor
    r0 = isFinite(r0x) ? r0x : 0; // (no mic placed yet: System Sum still has its own point)
  const k = rm ? geo.free : 1;
  const imgs = micImgs(geo, pt);
  const rt = rm ? surfTabs(rm, f) : null; // per surface: its reflection at each angle, to each power
  const airA = TEST.scat0 ? 0 : airNp(f); // the air's loss per metre (off for the exact image-source checks)
  // (a path's only bounce: [surface, angle bin], or null)
  const oneBounce = (im) => {
    if (im.bb) return im.bb.length === 1 ? im.bb[0] : null;
    const n = im.n,
      b = im.cb;
    if (!b || n[0] + n[1] + n[2] + n[3] + n[4] + (n[5] || 0) !== 1) return null;
    const ix = n.findIndex((v) => v === 1);
    return [ix, b[[0, 0, 1, 2, 2, 1][ix]]];
  };
  const gainOf = (im) => {
    const n = im.n,
      b = im.cb;
    if (rt && im.bb) {
      // (a room with turned walls: each bounce at its own angle)
      let g = 1;
      for (const [ix, bin] of im.bb) g *= rt[ix][bin * RNP + 1];
      return g;
    }
    if (!rt || !b) return 1;
    return (
      rt[0][b[0] * RNP + n[0]] *
      rt[1][b[0] * RNP + n[1]] *
      rt[2][b[1] * RNP + n[2]] *
      rt[3][b[2] * RNP + n[3]] *
      rt[4][b[2] * RNP + n[4]] *
      rt[5][b[1] * RNP + (n[5] || 0)]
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
    T = [];
  const tr = new Float64Array(nO),
    ti = new Float64Array(nO),
    e = new Float64Array(nO);
  geo.forEach((_, i) => {
    const L = imgs[i];
    if (!L || (use && !use(i))) {
      T[i] = null;
      return;
    }
    const g = geo[i],
      ka = g && g.S ? (w / c) * Math.sqrt(g.S / Math.PI) : 0; // the radiator's size next to the wavelength
    const hz = g && g.hz,
      hg = hz && !noHg ? hornGain(hz, f, !!rm) : 1; // a horn: its own pattern, and its forward gain
    tr.fill(0);
    ti.fill(0);
    e.fill(0); // the room's transfer for this radiator (coherent), and its diffuse (scattered) energy
    for (let j = 0; j < L.length; j++) {
      const im = L[j],
        n = im.n,
        ph = (-w * (im.d - r0)) / c,
        cs = Math.cos(ph),
        sn = Math.sin(ph),
        D = hz ? hg * hornDir(hz, w / c, im.ct, im.cv || 0) : dirOf(ka, im.ct, g && g.br ? (w / c) * g.br : 0, !!rm);
      // the bare surfaces it bounced off; one bounce, off a bare surface: as a spherical wave (bounceQ, 25)
      const one = rt && !(im.ph && im.ph.length) ? oneBounce(im) : null;
      let G = one ? bounceQ(rt.z[one[0]], one[1], w / c, im.d) : { r: gainOf(im), i: 0 };
      if (im.ph && pR) for (const p of im.ph) G = HC.mul(G, pR[p]); // and the panels it landed on
      if (im.blk) for (const b of im.blk) G = HC.mul(G, tOf(b)); // through an absorber
      const nb = n[0] + n[1] + n[2] + n[3] + n[4] + (n[5] || 0) + (im.ph ? im.ph.length : 0),
        ks = keepS[Math.min(nb, keepS.length - 1)],
        aw = Math.exp(-airA * im.d), // (what the air soaks up over the path's length)
        a =
          ((D * Math.sqrt(ks) * aw) / im.d) *
          (im.hc != null
            ? headMag(f, im.hc) * (im.hf != null ? pinna(f, im.hc, im.hf, im.hu) : 1)
            : im.mg != null
              ? im.mg
              : 1);
      const cr = (G.r * cs - G.i * sn) * a,
        ci = (G.r * sn + G.i * cs) * a,
        ce = nb && sc ? (((G.r * G.r + G.i * G.i) * D * D * aw * aw * (1 - ks)) / (im.d * im.d)) * dfac : 0; // and what scattered off this path still arrives, as energy
      for (let q = 0; q < nO; q++)
        if (nb <= OR[q]) {
          tr[q] += cr;
          ti[q] += ci;
          e[q] += ce;
        } // into every bounce count it's within
    }
    const t = new Float64Array(3 * nO);
    for (let q = 0; q < nO; q++) {
      t[3 * q] = tr[q] * k;
      t[3 * q + 1] = ti[q] * k;
      t[3 * q + 2] = e[q] * k * k;
    }
    T[i] = t;
  });
  return { nO, T };
}
/** pressure at the mic from one solve of a cabinet: every radiator over every path, 1/r, r/c delay and the
 *  reflection of each surface it bounced off, at this frequency. ords (CPU only): the bounce counts to sum up to, all
 *  in one pass over the paths (pt.o, the highest of them, sets which paths there are): returns one pressure for each. */
let MICP_PARTS = false; // micP: return the coherent sum and the scattered energy apart ({ r, i, Ed }), for the room's impulse response
function micP(s, geo, f, pt, ords) {
  const rm = room;
  const TC = rm && !ords ? roomCached(geo, f, pt) : null; // (summed already, on the GPU or by the CPU's room job)
  if (TC) {
    // the room already summed for each radiator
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
  const R = roomT(geo, f, pt, ords, (i) => !!(s.rad[i] && s.rad[i].p1)),
    nO = R.nO,
    pr = new Float64Array(nO),
    pi = new Float64Array(nO),
    Ed = new Float64Array(nO);
  s.rad.forEach((r, i) => {
    if (!r.p1) return;
    const t = R.T[i];
    if (!t) {
      for (let q = 0; q < nO; q++) {
        pr[q] += r.p1.r;
        pi[q] += r.p1.i;
      }
      return;
    }
    const p1 = r.p1,
      m1 = p1.r * p1.r + p1.i * p1.i;
    for (let q = 0; q < nO; q++) {
      const a = t[3 * q],
        b = t[3 * q + 1];
      pr[q] += p1.r * a - p1.i * b;
      pi[q] += p1.r * b + p1.i * a;
      Ed[q] += m1 * t[3 * q + 2];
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
