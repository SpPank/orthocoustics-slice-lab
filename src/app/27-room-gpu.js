// src/app/27-room-gpu.js: The room on the GPU (WebGPU kernels: trace, sum) and its caches; the Mic bar; respOf(),
// stackSeries(), micSeries(): the curves the charts draw.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- the room on the GPU
// The room's transfer for each radiator (every path to the mic: delay, 1/r, bounces, panels, absorbers in the way,
// directivity, scattering) doesn't depend on the drive or the DSP. It's worked out once per room / mic / geometry, for a
// whole frequency list at once, on the GPU (WebGPU) when there is one, in two passes:
//   trace: one thread per image source (each radiator copy x each mirror image): where the path goes, how many times it
//          bounces off each surface and at what angle, which panels its bounces land on, which absorbers it crosses;
//   sum:   64 threads per radiator and frequency share that radiator's paths: surface reflections, panel reflections,
//          absorber transmission (Miki, limp frame), directivity, scattering, delay and 1/r, then add up.
// The CPU only describes the room, the panels, the absorber boxes and the sources, plus a few numbers per frequency
// (each surface's impedance, the scattering, the panels' reflections). Without WebGPU (or with it switched off) the same
// sums run on the CPU (micImgs / micP), per frequency.
const GPU = { ok: null, dev: null, trace: null, sum: null, bgl: null, last: '' };
const GPU_RS = 56,
  GPU_MAXPH = 16,
  GPU_MAXB = 12; // words per traced path; panels and absorbers kept per path
const WGSL = `
struct Params {
  nRad: u32, nF: u32, nSrc: u32, nPanel: u32, nBlock: u32, panOff: u32, blkOff: u32, radOff: u32,
  nRec: u32, N: u32, order: u32, flags: u32, nMic: u32, q1: u32, q2: u32, q3: u32,
  xw: f32, side: f32, yf: f32, yc: f32, H: f32, Wr: f32, mx: f32, my: f32, mz: f32, r0: f32, c: f32, kfree: f32,
  ax: f32, ay: f32, az: f32, card: f32,   // a cardioid's aim; card 1: cardioid, 0: omni
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> fq: array<f32>;          // per frequency: f, scatter, z floor/ceiling/back/sides, -, -
@group(0) @binding(2) var<storage, read> srcs: array<f32>;        // per source (radiator copy): 16 words
@group(0) @binding(3) var<storage, read> scene: array<f32>;       // radiators, panels, absorber boxes
@group(0) @binding(4) var<storage, read> cplx: array<vec2<f32>>;  // per frequency: each panel's reflection
@group(0) @binding(5) var<storage, read> pist: array<f32>;        // 2 J1(x) / x
@group(0) @binding(6) var<storage, read_write> recs: array<u32>;  // traced paths
@group(0) @binding(7) var<storage, read_write> outv: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read> mics: array<vec4<f32>>;   // the mic points (x, y, z)
const RNB: u32 = ${RNB}u; const RS: u32 = ${GPU_RS}u; const MAXPH: u32 = ${GPU_MAXPH}u; const MAXB: u32 = ${GPU_MAXB}u;
const TAU: f32 = 6.28318530718; const RHO: f32 = 1.205;

fn cmul(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { return vec2<f32>(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn cinv(a: vec2<f32>) -> vec2<f32> { let m = dot(a, a); return vec2<f32>(a.x / m, -a.y / m); }
fn cdiv(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { return cmul(a, cinv(b)); }
fn csqrt(a: vec2<f32>) -> vec2<f32> {
  let m = length(a); if (m == 0.0) { return vec2<f32>(0.0, 0.0); }
  var s = 1.0; if (a.y < 0.0) { s = -1.0; }
  return vec2<f32>(sqrt((m + a.x) * 0.5), s * sqrt(max(0.0, (m - a.x) * 0.5)));
}
fn ccos(a: vec2<f32>) -> vec2<f32> { let b = clamp(a.y, -80.0, 80.0); return vec2<f32>(cos(a.x) * cosh(b), -sin(a.x) * sinh(b)); }
fn csin(a: vec2<f32>) -> vec2<f32> { let b = clamp(a.y, -80.0, 80.0); return vec2<f32>(sin(a.x) * cosh(b), cos(a.x) * sinh(b)); }

// ---- trace
fn chainItem(i: u32, u: f32, L: f32, has0: bool, has1: bool, N: u32) -> vec3<f32> {   // (position, hits on wall 0, on wall 1)
  if (i == 0u) { return vec3<f32>(u, 0.0, 0.0); }
  if (has0 && has1) {
    let Ni = i32(N); let ii = i32(i);
    if (ii <= 2 * Ni) { let j = ii - 1; var n = j - Ni; if (j >= Ni) { n = j - Ni + 1; } let m = f32(abs(n)); return vec3<f32>(2.0 * f32(n) * L + u, m, m); }
    if (ii <= 3 * Ni) { let n = ii - 2 * Ni; return vec3<f32>(2.0 * f32(n) * L - u, f32(n - 1), f32(n)); }
    let n = (ii - 3 * Ni - 1) - Ni; let m = f32(abs(n)); return vec3<f32>(2.0 * f32(n) * L - u, m + 1.0, m);
  }
  if (has0) { return vec3<f32>(-u, 1.0, 0.0); }
  return vec3<f32>(2.0 * L - u, 0.0, 1.0);
}
fn fold(v: f32, base: f32, L: f32) -> f32 { let r = (v - base) - floor((v - base) / (2.0 * L)) * 2.0 * L; if (r > L) { return base + 2.0 * L - r; } return base + r; }
fn panelOn(sf: u32, p: vec3<f32>) -> i32 {   // the first flat panel on surface sf covering p (floor 0, ceiling 1, back 2, left 3, right 4)
  let outd = abs(p.x - P.xw); let up = p.y - P.yf;
  var u = outd; if (sf <= 2u) { u = p.z; }
  var v = up; if (sf <= 1u) { v = outd; }
  for (var q = 0u; q < P.nPanel; q = q + 1u) {
    let o = P.panOff + q * 8u;
    if (scene[o + 5u] < 0.5 || u32(scene[o] + 0.5) != sf) { continue; }
    if (abs(u - scene[o + 1u]) <= scene[o + 3u] * 0.5 && abs(v - scene[o + 2u]) <= scene[o + 4u] * 0.5) { return i32(q); }
  }
  return -1;
}
fn roomExit(A: vec3<f32>, B: vec3<f32>) -> vec3<f32> {
  var t = 1.0; let D = B - A;
  if ((P.flags & 1u) != 0u && abs(D.x) > 1e-6) { let u = (P.xw - A.x) / D.x; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 2u) != 0u && abs(D.y) > 1e-6) { let u = (P.yf - A.y) / D.y; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 4u) != 0u && abs(D.y) > 1e-6) { let u = (P.yc - A.y) / D.y; if (u > 1e-6 && u < t) { t = u; } }
  if ((P.flags & 8u) != 0u && abs(D.z) > 1e-6) {
    let u1 = (-0.5 * P.Wr - A.z) / D.z; if (u1 > 1e-6 && u1 < t) { t = u1; }
    let u2 = (0.5 * P.Wr - A.z) / D.z; if (u2 > 1e-6 && u2 < t) { t = u2; }
  }
  return A + t * D;
}
fn segInBox(A: vec3<f32>, B: vec3<f32>, lo: vec3<f32>, hi: vec3<f32>) -> f32 {
  var t0 = 0.0; var t1 = 1.0; let D = B - A;
  for (var k = 0; k < 3; k = k + 1) {
    if (abs(D[k]) < 1e-6) { if (A[k] < lo[k] || A[k] > hi[k]) { return 0.0; } continue; }
    var ta = (lo[k] - A[k]) / D[k]; var tb = (hi[k] - A[k]) / D[k]; if (ta > tb) { let s = ta; ta = tb; tb = s; }
    t0 = max(t0, ta); t1 = min(t1, tb); if (t0 >= t1) { return 0.0; }
  }
  return (t1 - t0) * length(D);
}
fn boxLoc(bo: u32, p: vec3<f32>) -> vec3<f32> {   // into the box's own (unrotated) frame
  let c = vec3<f32>(scene[bo + 6u], scene[bo + 7u], scene[bo + 8u]); let d = p - c;
  return c + vec3<f32>(scene[bo + 9u] * d.x + scene[bo + 10u] * d.y + scene[bo + 11u] * d.z,
                       scene[bo + 12u] * d.x + scene[bo + 13u] * d.y + scene[bo + 14u] * d.z,
                       scene[bo + 15u] * d.x + scene[bo + 16u] * d.y + scene[bo + 17u] * d.z);
}
@compute @workgroup_size(64) fn trace(@builtin(global_invocation_id) gid: vec3<u32>) {
  let s = gid.y; if (s >= P.nSrc) { return; }
  let mi = gid.z; if (mi >= P.nMic) { return; }
  let Mv = mics[2u * mi]; let Mf = mics[2u * mi + 1u];   // the point (an ear: its packed direction in w), then an ear's nose direction and side
  let so = s * 16u;
  let nxI = bitcast<u32>(srcs[so + 8u]); let nyI = bitcast<u32>(srcs[so + 9u]); let nzI = bitcast<u32>(srcs[so + 10u]);
  let idx = gid.x; if (idx >= nxI * nyI * nzI) { return; }
  let o = (mi * P.nRec + bitcast<u32>(srcs[so + 7u]) + idx) * RS;
  let S = vec3<f32>(srcs[so], srcs[so + 1u], srcs[so + 2u]); let nrm = vec3<f32>(srcs[so + 3u], srcs[so + 4u], srcs[so + 5u]);
  let ix = idx / (nyI * nzI); let rem = idx % (nyI * nzI); let iy = rem / nzI; let iz = rem % nzI;
  let a0 = -0.5 * P.Wr;
  var x = S.x; var nw = 0u; if (ix == 1u) { x = 2.0 * P.xw - S.x; nw = 1u; }
  let cy = chainItem(iy, S.y - P.yf, P.H, (P.flags & 2u) != 0u, (P.flags & 4u) != 0u, P.N);
  var cz = vec3<f32>(S.z - a0, 0.0, 0.0); if ((P.flags & 8u) != 0u) { cz = chainItem(iz, S.z - a0, P.Wr, true, true, P.N); }
  let nf = u32(cy.y + 0.5); let nc = u32(cy.z + 0.5); let nl = u32(cz.y + 0.5); let nr = u32(cz.z + 0.5);
  let tot = nw + nf + nc + nl + nr;
  if (tot > P.order) { recs[o + 13u] = 0u; return; }   // more bounces than asked for
  let ex = Mv.x - x; let ey = Mv.y - P.yf - cy.x; let ez = a0 + cz.x - Mv.z;
  var D = sqrt(ex * ex + ey * ey + ez * ez); if (D == 0.0) { D = 1.0; }
  var cax = P.ax; var cay = P.ay; var caz = P.az; var cc = P.card;
  if (Mv.w > 5.0) { let v = Mv.w - 10.0; let qa = floor(v / 2049.0); let an = qa / 4096.0 * TAU; let el = (v - qa * 2049.0) / 2048.0 * 3.14159265359 - 1.57079632679; cax = cos(el) * cos(an); cay = sin(el); caz = cos(el) * sin(an); cc = 1.0; }   // an ear's outward direction (packed: 4096 steps round x 2049 up)   // this mic point's own cardioid (an ear)
  var mg = 1.0; if (cc > 0.5) { mg = 0.5 * (1.0 + (-ex * cax - ey * cay + ez * caz) / D); }   // cardioid: (1 + cos) / 2
  if (Mv.w > 5.0) {   // an ear on a head: the cos of the angle it arrives at to the ear, the nose and the crown, packed in steps of 1/511, 1/63 and 1/63 as 3 + qc + 1023 qf + 1023 * 127 qu (clear of a cardioid's 0 to 1); the head's and outer ear's levels are looked up per frequency
    let av = vec3<f32>(-ex, -ey, ez) / D; let e = vec3<f32>(cax, cay, caz); let fw = Mf.xyz;
    let rr = Mf.w * (e - ${EAR_C} * fw) / ${EAR_S}; let up = cross(fw, rr);
    let qc = round((clamp(dot(av, e), -1.0, 1.0) + 1.0) * 511.0); let qf = round((clamp(dot(av, fw), -1.0, 1.0) + 1.0) * 63.0); let qu = round((clamp(dot(av, up), -1.0, 1.0) + 1.0) * 63.0);
    mg = 3.0 + qc + 1023.0 * qf + 129921.0 * qu;
    if (Mf.w == 0.0) { mg = -11.0 - clamp(dot(av, e), -1.0, 1.0); }   // an ear with no head frame: the sphere alone, -12 to -10
  }
  recs[o + 54u] = bitcast<u32>(mg);
  var sx = 1.0; if ((nw % 2u) == 1u) { sx = -1.0; }
  var sy = 1.0; if (((nf + nc) % 2u) == 1u) { sy = -1.0; }
  var sz = 1.0; if (((nl + nr) % 2u) == 1u) { sz = -1.0; }
  recs[o] = bitcast<u32>(max(0.05, D / 1000.0));
  recs[o + 1u] = bitcast<u32>((sx * nrm.x * ex + sy * nrm.y * ey - sz * nrm.z * ez) / D);
  recs[o + 55u] = bitcast<u32>((sx * srcs[so + 11u] * ex + sy * srcs[so + 12u] * ey - sz * srcs[so + 13u] * ez) / D);   // a horn: the share along its narrow axis
  recs[o + 2u] = min(RNB - 1u, u32(floor(abs(ey) / D * f32(RNB))));
  recs[o + 3u] = min(RNB - 1u, u32(floor(abs(ex) / D * f32(RNB))));
  recs[o + 4u] = min(RNB - 1u, u32(floor(abs(ez) / D * f32(RNB))));
  var nn = array<u32, 5>(nf, nc, nw, nl, nr);
  var ph: array<u32, ${16}>; var nph = 0u;
  let I = vec3<f32>(x, P.yf + cy.x, a0 + cz.x); let M = vec3<f32>(Mv.x, Mv.y, Mv.z); let dd = M - I;
  if (P.nPanel > 0u && tot > 0u) {   // every bounce: where it lands (the line through the mirrored rooms, folded back), and the panel there
    for (var ev = 0u; ev < 3u; ev = ev + 1u) {
      var lo = 0; var hi = -1; var base = 0.0; var L = 1.0; var k = 0;
      if (ev == 0u) {
        if ((P.flags & 1u) == 0u || (I.x - P.xw) * (M.x - P.xw) >= 0.0) { continue; }
        lo = 0; hi = 0;
      } else if (ev == 1u) {
        k = 1; base = P.yf; L = P.H; if (abs(dd.y) < 1e-6) { continue; }
        let a = (I.y - base) / L; let b = (M.y - base) / L;
        lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5));
      } else {
        if ((P.flags & 8u) == 0u) { continue; }
        k = 2; base = a0; L = P.Wr; if (abs(dd.z) < 1e-6) { continue; }
        let a = (I.z - base) / L; let b = (M.z - base) / L;
        lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5));
      }
      for (var m = lo; m <= hi; m = m + 1) {
        var t = 0.0; var sf = 2u;
        if (ev == 0u) { t = (P.xw - I.x) / dd.x; }
        else {
          let a = (I[k] - base) / L; let b = (M[k] - base) / L;
          if (abs(f32(m) - a) < 1e-5 || abs(f32(m) - b) < 1e-5) { continue; }
          t = (base + f32(m) * L - I[k]) / dd[k];
          let even = ((m % 2) + 2) % 2 == 0;
          if (ev == 1u) { sf = select(1u, 0u, even); } else { sf = select(4u, 3u, even); }
        }
        if (!(t > 0.0 && t < 1.0)) { continue; }
        var p = I + t * dd;
        if ((P.flags & 1u) != 0u && (p.x - P.xw) * (M.x - P.xw) < 0.0) { p.x = 2.0 * P.xw - p.x; }
        p.y = fold(p.y, P.yf, P.H); if ((P.flags & 8u) != 0u) { p.z = fold(p.z, a0, P.Wr); }
        let pi = panelOn(sf, p);
        if (pi >= 0 && nn[sf] > 0u && nph < MAXPH) { ph[nph] = u32(pi); nph = nph + 1u; nn[sf] = nn[sf] - 1u; }
      }
    }
  }
  for (var q = 0u; q < 5u; q = q + 1u) { recs[o + 5u + q] = nn[q]; }
  recs[o + 10u] = tot; recs[o + 11u] = nph;
  for (var q = 0u; q < nph; q = q + 1u) { recs[o + 14u + q] = ph[q]; }
  var nb = 0u;
  if (P.nBlock > 0u) {   // absorbers in the way: the first leg (from the source) and the last (to the mic)
    var A1 = S; var B1 = M; var A2 = S; var B2 = S; var two = false;
    if (tot > 0u) {
      A1 = M; B1 = roomExit(M, I);
      var Mi = vec3<f32>(0.0);
      Mi.x = select(M.x - I.x + S.x, I.x + S.x - M.x, (nw % 2u) == 1u);
      Mi.y = select(M.y - I.y + S.y, I.y + S.y - M.y, ((nf + nc) % 2u) == 1u);
      Mi.z = select(M.z - I.z + S.z, I.z + S.z - M.z, ((nl + nr) % 2u) == 1u);
      A2 = S; B2 = roomExit(S, Mi); two = true;
    }
    for (var j = 0u; j < P.nBlock; j = j + 1u) {
      var skip = false;
      for (var q = 0u; q < nph; q = q + 1u) { if (i32(scene[P.panOff + ph[q] * 8u + 6u]) == i32(j)) { skip = true; } }
      if (skip) { continue; }
      let bo = P.blkOff + j * 24u;
      let lo3 = vec3<f32>(scene[bo], scene[bo + 2u], scene[bo + 4u]); let hi3 = vec3<f32>(scene[bo + 1u], scene[bo + 3u], scene[bo + 5u]);
      var Lt = segInBox(boxLoc(bo, A1), boxLoc(bo, B1), lo3, hi3);
      if (two) { Lt = Lt + segInBox(boxLoc(bo, A2), boxLoc(bo, B2), lo3, hi3); }
      if (Lt > 1.0 && nb < MAXB) { recs[o + 14u + MAXPH + nb] = j; recs[o + 14u + MAXPH + MAXB + nb] = bitcast<u32>(Lt * scene[bo + 18u]); nb = nb + 1u; }
    }
  }
  recs[o + 12u] = nb; recs[o + 13u] = 1u;
}

// ---- sum
fn hornHalf(k: f32, D: f32, th: f32) -> f32 {   // a horn's -6 dB half-angle in one plane (see hornHalf in the app)
  let x = k * D; var a = 1.5707963 * 3.79 / max(x, 1e-6); if (x >= 3.79) { a = asin(3.79 / x); }
  return max(th, a);
}
fn hornDir(cf: f32, cv: f32, hN: f32, hW: f32) -> f32 {   // its pattern: each plane's angle against its half-angle
  let sn = min(1.0, abs(cv)); let sw = sqrt(max(0.0, 1.0 - cf * cf - sn * sn));
  let an = atan2(sn, cf) / hN; let aw = atan2(sw, cf) / hW;
  return max(0.0316, pow(0.5, an * an + aw * aw));
}
// the NPCs' ears: the rigid-sphere head's level (table after the piston's in pist), by frequency and the arrival angle's cos
const HOFF: u32 = ${PIST.length}u; const HNM: u32 = ${HEAD_NM}u; const HNC: u32 = ${HEAD_NC}u;
fn headX(f: f32) -> f32 { return min(f32(HNM) - 1.001, TAU * f * ${HEAD_A} / P.c / ${HEAD_DMU}); }
fn headMag(f: f32, cs: f32) -> f32 {
  let x = headX(f); let y = (clamp(cs, -1.0, 1.0) + 1.0) * 0.5 * f32(HNC - 1u);
  let i = u32(floor(x)); let j = min(HNC - 2u, u32(floor(y))); let a = x - f32(i); let b = y - f32(j);
  let p = HOFF + i * HNC + j; let q = p + HNC;
  return (1.0 - a) * ((1.0 - b) * pist[p] + b * pist[p + 1u]) + a * ((1.0 - b) * pist[q] + b * pist[q + 1u]);
}
const POFF: u32 = ${PIST.length + HEAD_NM * HEAD_NC + HEAD_NM}u; const PNN: u32 = ${PINNA.n}u;   // the outer ear's table, after the head's
fn pinna(f: f32, cs: f32, fw: f32, up: f32) -> f32 {   // see pinnaDb in the app
  if (f <= 1000.0) { return 1.0; }
  let x = clamp(f / ${PINNA.df} - 1.0, 0.0, f32(PNN - 1u)); let i = min(PNN - 2u, u32(floor(x))); let a = x - f32(i);
  var b = array<f32, 7>(1.0, fw, cs, up, fw * fw, cs * fw, up * up); var s0 = 0.0; var s1 = 0.0;
  for (var k = 0u; k < 7u; k = k + 1u) { s0 = s0 + pist[POFF + i * 7u + k] * b[k]; s1 = s1 + pist[POFF + (i + 1u) * 7u + k] * b[k]; }
  var w = 1.0; if (f < 2000.0) { w = log2(f / 1000.0); }
  return pow(10.0, w * ((1.0 - a) * s0 + a * s1) / 20.0);
}
fn headDif(f: f32) -> f32 { let x = headX(f); let i = u32(floor(x)); let a = x - f32(i); let p = HOFF + HNM * HNC + i; return (1.0 - a) * pist[p] + a * pist[p + 1u]; }
fn sphMu(mu: f32, cs: f32) -> f32 {   // the sphere table at mu = k R (see sphMu in the app)
  let x = min(f32(HNM) - 1.001, mu / ${HEAD_DMU}); let y = (clamp(cs, -1.0, 1.0) + 1.0) * 0.5 * f32(HNC - 1u);
  let i = u32(floor(x)); let j = min(HNC - 2u, u32(floor(y))); let a = x - f32(i); let b = y - f32(j);
  let p = HOFF + i * HNC + j; let q = p + HNC;
  return (1.0 - a) * ((1.0 - b) * pist[p] + b * pist[p + 1u]) + a * ((1.0 - b) * pist[q] + b * pist[q + 1u]);
}
fn dirOf(ka: f32, ct: f32, kR: f32) -> f32 {   // a piston times the box (a sphere of radius R) it sits in; see dirOf in the app
  if (ct > 1.5) { return 1.0; }
  let sn = sqrt(max(0.0, 1.0 - ct * ct));
  if (kR > 0.0) { var d = 1.0; if (ka > 0.05) { var x = ka; if (ct >= 0.0) { x = ka * sn; } d = pist[u32(floor(min(40.0, x) * 100.0 + 0.5))]; } return d * sphMu(kR, ct) / sphMu(kR, 1.0); }
  if (ka <= 0.05) { return 1.0; }
  var x = ka; if (ct >= 0.0) { x = ka * sn; }
  x = min(40.0, x);
  let d = pist[u32(floor(x * 100.0 + 0.5))];
  if (ct >= 0.0) { return d; }
  let w = ka * ka / (1.0 + ka * ka); return d * (1.0 + ct * w);
}
fn surfR(z: f32, b: u32) -> f32 { let cs = (f32(b) + 0.5) / f32(RNB); return (z * cs - 1.0) / (z * cs + 1.0); }
fn powi(R: f32, n: u32) -> f32 { if (n == 0u) { return 1.0; } let m = pow(abs(R), f32(n)); if (R < 0.0 && (n & 1u) == 1u) { return -m; } return m; }
fn layerT(w: f32, d: f32, sigma: f32, bulk: f32) -> vec2<f32> {   // a free-standing fibrous slab (Miki, limp frame), relative to plain air
  if (!(d > 0.0)) { return vec2<f32>(1.0, 0.0); }
  let c = P.c; let rc = RHO * c;
  let f = w / TAU; let X = max(1e-5, f / sigma); let a = pow(X, -0.632); let b = pow(X, -0.618);
  let Z0 = vec2<f32>(rc * (1.0 + 0.070 * a), -rc * 0.107 * a);
  let k0m = vec2<f32>(w / c * (1.0 + 0.109 * b), -w / c * 0.160 * b);
  let re = cmul(Z0, k0m) / w; let K = cdiv(Z0, k0m) * w; let rb = bulk + RHO;
  let rl = cdiv(re * rb - vec2<f32>(RHO * RHO, 0.0), re + vec2<f32>(rb - 2.0 * RHO, 0.0));
  let Zm = csqrt(cmul(rl, K)); let km = csqrt(cdiv(rl, K)) * w;
  let kd = km * d; let z = Zm / rc;
  let den = ccos(kd) + cmul(vec2<f32>(0.0, 0.5), cmul(z + cinv(z), csin(kd)));
  return cmul(cinv(den), vec2<f32>(cos(w / c * d), sin(w / c * d)));
}
fn blockT(j: u32, L: f32, f: f32) -> vec2<f32> {
  let bo = P.blkOff + j * 24u; let kind = u32(scene[bo + 19u] + 0.5);
  var T = vec2<f32>(0.2, 0.0);
  if (kind == 1u) { T = vec2<f32>(1.0 - 0.9 * clamp(scene[bo + 20u], 0.0, 1.0), 0.0); }
  else if (kind == 0u) { T = layerT(TAU * f, floor(L / 5.0 + 0.5) * 0.005, scene[bo + 22u], scene[bo + 23u]); }
  let x = scene[bo + 21u] / 1000.0 * f / P.c; let sh = x * x / (1.0 + x * x);
  return vec2<f32>(1.0 + (T.x - 1.0) * sh, T.y * sh);
}
fn ordK(k: u32) -> u32 { let w = select(P.q2, P.q1, k < 4u); return (w >> ((k % 4u) * 8u)) & 255u; }   // the k-th bounce count (q1, q2: 4 per word, ascending)
var<workgroup> red: array<vec4<f32>, 512>;
@compute @workgroup_size(64) fn sumMain(@builtin(workgroup_id) wg: vec3<u32>, @builtin(local_invocation_index) li: u32) {
  let idx = wg.x + wg.y * 65535u; let valid = idx < P.nMic * P.nRad * P.nF;
  let nO = clamp(P.q3, 1u, 8u);
  var acc: array<vec4<f32>, 8>;
  for (var k = 0u; k < 8u; k = k + 1u) { acc[k] = vec4<f32>(0.0); }
  let per = P.nRad * P.nF; let mi = idx / per; let rest = idx % per;
  let ri = rest / P.nF; let fi = rest % P.nF;
  if (valid) {
    let ro = P.radOff + ri * 8u; let start = bitcast<u32>(scene[ro]); let count = bitcast<u32>(scene[ro + 1u]);
    let isHorn = scene[ro + 3u] > 0.5; let k0 = TAU * fq[fi * 8u] / P.c;
    let hN = hornHalf(k0, scene[ro + 4u], scene[ro + 6u]); let hW = hornHalf(k0, scene[ro + 5u], scene[ro + 7u]);
    let fo = fi * 8u; let f = fq[fo]; let sc = fq[fo + 1u];
    let ka = TAU * f / P.c * scene[ro + 2u];
    let kR = select(TAU * f / P.c * scene[ro + 4u], 0.0, isHorn);   // a cone or port: its box's sphere radius in word 4
    for (var j = li; j < count; j = j + 64u) {
      let o = (mi * P.nRec + start + j) * RS;
      if (recs[o + 13u] == 0u) { continue; }
      let d = bitcast<f32>(recs[o]); let ct = bitcast<f32>(recs[o + 1u]);
      let b0 = recs[o + 2u]; let b1 = recs[o + 3u]; let b2 = recs[o + 4u];
      var G = vec2<f32>(powi(surfR(fq[fo + 2u], b0), recs[o + 5u]) * powi(surfR(fq[fo + 3u], b0), recs[o + 6u])
        * powi(surfR(fq[fo + 4u], b1), recs[o + 7u]) * powi(surfR(fq[fo + 5u], b2), recs[o + 8u] + recs[o + 9u]), 0.0);
      let nph = recs[o + 11u]; let nbk = recs[o + 12u];
      for (var q = 0u; q < nph; q = q + 1u) { G = cmul(G, cplx[fi * P.nPanel + recs[o + 14u + q]]); }
      for (var q = 0u; q < nbk; q = q + 1u) { G = cmul(G, blockT(recs[o + 14u + MAXPH + q], bitcast<f32>(recs[o + 14u + MAXPH + MAXB + q]), f)); }
      let nb = recs[o + 10u];
      var Dr = dirOf(ka, ct, kR); if (isHorn) { Dr = hornDir(ct, bitcast<f32>(recs[o + 55u]), hN, hW); }
      let g54 = bitcast<f32>(recs[o + 54u]); var gm = g54;
      if (g54 > 2.5) {   // an ear: the sphere head's level, times the outer ear's
        let v = u32(g54 - 3.0 + 0.5); let ecs = f32(v % 1023u) / 511.0 - 1.0; let efw = f32((v / 1023u) % 127u) / 63.0 - 1.0; let eup = f32(v / 129921u) / 63.0 - 1.0;
        gm = headMag(f, ecs) * pinna(f, ecs, efw, eup);
      } else if (g54 < -5.0) { gm = headMag(f, -g54 - 11.0); }   // an ear with no head frame
      let ks = pow(max(1.0 - sc, 1e-6), f32(nb)); let a = Dr * sqrt(ks) / d * gm;
      let ph = -TAU * fract(f * (d - P.r0) / P.c); let cs = cos(ph); let sn = sin(ph);
      var cv = vec4<f32>((G.x * cs - G.y * sn) * a, (G.x * sn + G.y * cs) * a, 0.0, 0.0);
      if (nb > 0u && sc > 0.0) { cv.z = dot(G, G) * Dr * Dr * (1.0 - ks) / (d * d) * select(select(1.0, 1.0 / 3.0, P.card > 0.5), headDif(f), mics[2u * mi].w > 5.0); }   // diffuse share: an ear the head's, a cardioid a third
      for (var k = 0u; k < nO; k = k + 1u) { if (nb <= ordK(k)) { acc[k] = acc[k] + cv; } }   // into every bounce count it's within
    }
  }
  for (var k = 0u; k < nO; k = k + 1u) { red[k * 64u + li] = acc[k]; }
  workgroupBarrier();
  for (var s = 32u; s > 0u; s = s >> 1u) {
    if (li < s) { for (var k = 0u; k < nO; k = k + 1u) { red[k * 64u + li] = red[k * 64u + li] + red[k * 64u + li + s]; } }
    workgroupBarrier();
  }
  if (li == 0u && valid) {   // laid out per (mic point, bounce count), then radiator, then frequency
    let kf = P.kfree;
    for (var k = 0u; k < nO; k = k + 1u) { let r = red[k * 64u]; outv[((mi * nO + k) * P.nRad + ri) * P.nF + fi] = vec4<f32>(r.x * kf, r.y * kf, r.z * kf * kf, 0.0); }
  }
}`;
async function gpuInit() {
  if (GPU.ok !== null) return GPU.ok;
  GPU.ok = false;
  GPU.busy = true; // starting: the room waits for it rather than summing on the CPU meanwhile
  try {
    if (!navigator.gpu) throw new Error('no WebGPU');
    const ad = await navigator.gpu.requestAdapter();
    if (!ad) throw new Error('no adapter');
    const dev = (GPU.dev = await ad.requestDevice());
    dev.lost.then(() => {
      GPU.ok = false;
    });
    const mod = dev.createShaderModule({ code: WGSL });
    const info = mod.getCompilationInfo ? await mod.getCompilationInfo() : null;
    const errs = info ? info.messages.filter((m) => m.type === 'error') : [];
    if (errs.length) throw new Error('WGSL: ' + errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; '));
    const st = (type) => ({ visibility: GPUShaderStage.COMPUTE, buffer: { type } });
    GPU.bgl = dev.createBindGroupLayout({
      entries: [
        st('uniform'),
        st('read-only-storage'),
        st('read-only-storage'),
        st('read-only-storage'),
        st('read-only-storage'),
        st('read-only-storage'),
        st('storage'),
        st('storage'),
        st('read-only-storage'),
      ].map((e, i) => ({ binding: i, ...e })),
    });
    const layout = dev.createPipelineLayout({ bindGroupLayouts: [GPU.bgl] });
    [GPU.trace, GPU.sum] = await Promise.all([
      dev.createComputePipelineAsync({ layout, compute: { module: mod, entryPoint: 'trace' } }),
      dev.createComputePipelineAsync({ layout, compute: { module: mod, entryPoint: 'sumMain' } }),
    ]);
    GPU.ok = true;
  } catch (e) {
    GPU.ok = false;
    GPU.err = String((e && e.message) || e);
    console.warn('GPU room off:', GPU.err);
  }
  GPU.busy = false;
  simulate();
  refreshLegend();
  return GPU.ok;
}
const gpuWanted = () => GPU.ok === true && UI.gpu !== false;
const gpuStarting = () => !!GPU.busy && UI.gpu !== false; // the GPU is still starting up (the room waits for it)
/** a content key for a cabinet's sources in the current room and mic setup (cached on the geo object) */
function tKey(geo) {
  if (geo._tk) return geo._tk;
  const mc = proj.mic;
  return (geo._tk = JSON.stringify([
    geo.map((g) => g && [g.x, g.y, g.nx, g.ny, g.S, g.cp, g.cn, g.hz, g.va, g.cva, g.br]),
    geo.copies,
    geo.zc,
    geo.free,
    geo.noScat ? 1 : 0,
    mc.x,
    mc.y,
    mc.ax,
    mc.ay,
    mc.z,
    micZAbs(),
    room,
    mc.scat,
    mc.vol && mc.vol.on ? mc.vol : 0,
    micAim(),
    TEST.scat0,
  ])); // not the bounce counts: they're in each sample's key
}
const TCACHE = new Map(),
  TPEND = new Map();
/** the GPU's answer for this geo at f, if it has one: { d: Float32Array, i: offset of radiator 0, nF } */
function roomCached(geo, f, pt) {
  const L = TCACHE.get(tKey(geo));
  if (!L) return null;
  const pk = ptKey(pt);
  for (const e of L) {
    const fi = e.fIndex.get(f),
      mi = e.pIndex.get(pk);
    if (fi != null && mi != null) return { d: e.data, fi, nF: e.nF, base: mi * e.nR * e.nF * 4 };
  }
  return null;
}
/** per surface at f: its reflection at each angle bin (cos), to each power (bounces) */
function surfTabs(rm, f) {
  return ['floor', 'ceil', 'wall', 'sides'].map((sf) => {
    const z = zOf(surfAlpha(rm, sf, f)),
      t = new Float64Array(RNB * RNP);
    for (let b = 0; b < RNB; b++) {
      const cs = (b + 0.5) / RNB,
        R = (z * cs - 1) / (z * cs + 1);
      let p = 1;
      for (let n = 0; n < RNP; n++) {
        t[b * RNP + n] = p;
        p *= R;
      }
    }
    return t;
  });
}
const panelRs = (rm, f) =>
  rm.panels.map((q) =>
    q.kind === 'shelf' ? shelfR(q, f) : q.kind === 'couch' ? couchR(q, f) : panelR(q, 2 * Math.PI * f),
  );
/** an absorber box's transmission for a path crossing Lb x 5 mm of it, at f: a fibrous slab (shelves and couches: mostly
 *  stopped), blended toward 1 as the box gets small next to the wavelength (sound bends around it) */
function blockT(rm, j, Lb, f) {
  const bx = rm.blocks[j],
    w = 2 * Math.PI * f;
  let T =
    bx.kind === 'shelf'
      ? { r: 1 - 0.9 * Math.max(0, Math.min(1, bx.full != null ? bx.full : 0.9)), i: 0 }
      : bx.kind === 'couch' || bx.kind === 'person'
        ? { r: 0.2, i: 0 }
        : HC.layerT(w, Lb * 0.005, HG.fiberProps(bx.dens || 48).sigma, HC.AIR, bx.dens || 48);
  const x = (((bx.face || 600) / 1000) * f) / HC.AIR.c,
    sh = (x * x) / (1 + x * x);
  return { r: 1 + (T.r - 1) * sh, i: T.i * sh };
}
/** start (or join) the GPU job for this geo over freqs; 'ready' when it's cached, 'pending' while it runs (cb runs after),
 *  'cpu' when there's no GPU to use */
function gpuRoom(geo, freqs, cb, ptsIn) {
  if (!gpuWanted() || !room) return 'cpu';
  const pts = ptsIn || micPts() || [null],
    pks = pts.map(ptKey),
    key = tKey(geo),
    L = TCACHE.get(key);
  if (L && L.some((e) => freqs.every((f) => e.fIndex.has(f)) && pks.every((k) => e.pIndex.has(k)))) return 'ready';
  const ordsAll = [...new Set(pts.map((p) => (p && p.o) || maxOrder()))].sort((a, b) => a - b);
  if (ordsAll.length > 8) {
    // one GPU job sums up to 8 bounce counts: more go as several jobs
    const parts = [];
    for (let q = 0; q < ordsAll.length; q += 8) {
      const S = new Set(ordsAll.slice(q, q + 8));
      parts.push(pts.filter((p) => S.has((p && p.o) || maxOrder())));
    }
    let left = parts.length;
    const done = () => {
      if (--left === 0) cb();
    };
    parts.forEach((ps) => {
      if (gpuRoom(geo, freqs, done, ps) !== 'pending') done();
    });
    return 'pending';
  }
  const jk =
    key + '|' + freqs.length + ':' + freqs[0] + ':' + freqs[freqs.length - 1] + '|' + pks.length + ':' + pks[0];
  if (TPEND.has(jk)) {
    TPEND.get(jk).push(cb);
    return 'pending';
  }
  TPEND.set(jk, [cb]);
  const t0 = performance.now();
  gpuRun(geo, freqs, pts).then((res) => {
    const data = res && res.data;
    if (data) {
      if (TCACHE.size > 12) TCACHE.delete(TCACHE.keys().next().value);
      const bytes = () => [...TCACHE.values()].reduce((a, L) => a + L.reduce((u, e) => u + e.data.byteLength, 0), 0);
      while (TCACHE.size && bytes() + data.byteLength > 3e8) TCACHE.delete(TCACHE.keys().next().value); // keep under ~300 MB
      const arr = TCACHE.get(key) || [];
      arr.push({
        data,
        nF: freqs.length,
        nR: geo.length,
        fIndex: new Map(freqs.map((f, i) => [f, i])),
        pIndex: new Map(res.keys.map((k, i) => [k, i])),
      });
      TCACHE.set(key, arr);
      GPU.last = `${freqs.length} frequencies${res.nP > 1 ? ` × ${res.nP} mic points` : ''}${res.nO > 1 ? ` × ${res.nO} bounce counts` : ''} in ${(performance.now() - t0).toFixed(0)} ms`;
    } else GPU.ok = false;
    const cbs = TPEND.get(jk) || [];
    TPEND.delete(jk);
    cbs.forEach((f) => {
      try {
        f();
      } catch (e) {
        console.warn(e);
      }
    });
  });
  return 'pending';
}
/** the GPU job's per-frequency tables: fq (8 words per frequency: f, the scattering, each surface's impedance) and
 *  cplx (each panel's reflection, re / im). They depend only on the room and the frequencies, so the last few are
 *  kept: a Room playback rebuild runs eight jobs over the same 27,000 frequencies, and the room seldom changes. */
const FQ_MEMO = new Map();
function freqTables(rm, freqs, noScat) {
  const nF = freqs.length,
    panels = rm.panels || [],
    nPanel = panels.length;
  const key = [
    nF,
    freqs[0],
    freqs[nF >> 1],
    freqs[nF - 1],
    noScat,
    TEST.scat0,
    proj.mic && proj.mic.scat,
    JSON.stringify([rm.mat, rm.ppl, rm.S, panels]),
  ].join('|');
  const hit = FQ_MEMO.get(key);
  if (hit) return hit;
  const fq = new Float32Array(nF * 8),
    cplx = new Float32Array(Math.max(2, nF * nPanel * 2));
  freqs.forEach((f, fi) => {
    const o = fi * 8;
    fq[o] = f;
    fq[o + 1] = noScat ? 0 : scatOf(f); // noScat: a room playback's second pass, every path kept specular
    ['floor', 'ceil', 'wall', 'sides'].forEach((sf, s) => {
      fq[o + 2 + s] = zOf(surfAlpha(rm, sf, f));
    });
    if (nPanel)
      panelRs(rm, f).forEach((z, q) => {
        cplx[(fi * nPanel + q) * 2] = z.r;
        cplx[(fi * nPanel + q) * 2 + 1] = z.i;
      });
  });
  const out = { fq, cplx };
  FQ_MEMO.set(key, out);
  if (FQ_MEMO.size > 6) FQ_MEMO.delete(FQ_MEMO.keys().next().value);
  return out;
}
/** the room for each radiator at each sample in ptsIn (null: the mic itself at the highest bounce count), on the GPU:
 *  { data, keys }. Each mic point is traced once up to the highest bounce count, and summed for every count at once.
 *  data: per (point, count), then radiator, then frequency: [re, im, scattered energy, -]; keys: each one's sample key */
async function gpuRun(geo, freqs, ptsIn) {
  try {
    const smp = ptsIn || [null],
      ords = [...new Set(smp.map((p) => (p && p.o) || maxOrder()))].sort((a, b) => a - b),
      nO = ords.length;
    const seen = new Set(),
      upts = [];
    smp.forEach((p) => {
      const k = p ? sKey(p) : 'c';
      if (!seen.has(k)) {
        seen.add(k);
        upts.push(p);
      }
    });
    const keys = upts.flatMap((p) => ords.map((o) => (p ? sKey(p) + '|' + o : 'c' + o)));
    const mcp = proj.mic,
      mics = upts.map((p) => p || { x: mcp.x, y: mcp.y, z: micZAbs() });
    const rm = room,
      mc = proj.mic,
      c = HC.AIR.c,
      nF = freqs.length,
      nR = geo.length;
    const order = ords[nO - 1],
      N = Math.ceil(order / 2),
      aim = micAim();
    const oq = [0, 0];
    ords.forEach((o, k) => {
      oq[k >> 2] |= o << ((k & 3) * 8);
    }); // the counts, 4 to a word
    const r0 = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000;
    // sources: every copy of every radiator; each traces nx x ny x nz mirror images (the same set micImgs walks)
    const nyI = rm.floor && rm.ceil ? 4 * N + 2 : rm.floor || rm.ceil ? 2 : 1,
      nzI = rm.sides ? 4 * N + 2 : 1,
      nxI = rm.wall ? 2 : 1,
      per = nxI * nyI * nzI;
    const cps = (geo.copies || [0]).map((v) => v + (geo.zc || 0)),
      srcL = [],
      radL = [];
    let nRec = 0;
    for (let i = 0; i < nR; i++) {
      const g = geo[i],
        start = nRec;
      if (g)
        cps.forEach((zc, k) => {
          const q = g.cp ? g.cp[k] : { x: g.x, y: g.y, z: 0 },
            nn = g.cn ? g.cn[k] : { x: g.nx || 0, y: g.ny || 0, z: 0 },
            va = (g.cva ? g.cva[k] : g.va) || { x: 0, y: 0, z: 0 };
          srcL.push([
            q.x,
            q.y,
            zc + (q.z || 0),
            nn.x || 0,
            nn.y || 0,
            nn.z || 0,
            i,
            nRec,
            va.x || 0,
            va.y || 0,
            va.z || 0,
          ]);
          nRec += per;
        });
      radL.push([start, nRec - start, g && g.S ? Math.sqrt(g.S / Math.PI) : 0, g && g.hz, g && g.br]);
    }
    if (!nRec) return null;
    const nSrc = srcL.length,
      sb = new ArrayBuffer(nSrc * 64),
      sF = new Float32Array(sb),
      sU = new Uint32Array(sb);
    srcL.forEach((v, s) => {
      const o = s * 16;
      for (let k = 0; k < 6; k++) sF[o + k] = v[k];
      sU[o + 6] = v[6];
      sU[o + 7] = v[7];
      sU[o + 8] = nxI;
      sU[o + 9] = nyI;
      sU[o + 10] = nzI;
      sF[o + 11] = v[8];
      sF[o + 12] = v[9];
      sF[o + 13] = v[10];
    }); // 11-13: a horn's narrow axis
    // the scene: radiators, flat panels, absorber boxes (each with its own frame)
    const panels = rm.panels || [],
      blocks = rm.blocks || [],
      SC = { floor: 0, ceil: 1, back: 2, left: 3, right: 4 };
    const radOff = 0,
      panOff = nR * 8,
      blkOff = panOff + panels.length * 8,
      scene = new ArrayBuffer(Math.max(16, (blkOff + blocks.length * 24) * 4)),
      eF = new Float32Array(scene),
      eU = new Uint32Array(scene);
    radL.forEach(([st, cn, a, hz, br], i) => {
      // 8 words each: start, count, radius, then a horn's mouth across its narrow / wide axis (m) and half-coverages (rad); anything else: its box's sphere radius (m) in word 4
      const o = radOff + i * 8;
      eU[o] = st;
      eU[o + 1] = cn;
      eF[o + 2] = a;
      if (!hz && br) eF[o + 4] = br;
      if (hz) {
        eF[o + 3] = 1;
        eF[o + 4] = hz.dn;
        eF[o + 5] = hz.dw;
        eF[o + 6] = hz.tn;
        eF[o + 7] = hz.tw;
      }
    });
    panels.forEach((q, i) => {
      const o = panOff + i * 8;
      eF[o] = SC[q.surf] != null ? SC[q.surf] : 9;
      eF[o + 1] = q.u;
      eF[o + 2] = q.v;
      eF[o + 3] = q.w;
      eF[o + 4] = q.h;
      eF[o + 5] = !q.pan && !q.tilt && !q.nolayer ? 1 : 0;
      eF[o + 6] = q.blk != null ? q.blk : -1;
    });
    blocks.forEach((bx, j) => {
      const o = blkOff + j * 24;
      [bx.x0, bx.x1, bx.y0, bx.y1, bx.z0, bx.z1].forEach((v, k) => {
        eF[o + k] = v;
      });
      let cc = [0, 0, 0],
        L = [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ];
      if (bx.M) {
        cc = bx.c;
        L = [0, 1, 2].map((r) => [0, 1, 2].map((k) => bx.M[k][r]));
      } // the inverse turn: M transposed
      else if (bx.rot) {
        const R = bx.rot;
        cc = [R.px, R.py, bx.zc];
        const m = R.m || rotM(R);
        L = [
          [m[0], m[3], m[6]],
          [m[1], m[4], m[7]],
          [m[2], m[5], m[8]],
        ];
      } // unrotPt as a matrix
      eF[o + 6] = cc[0];
      eF[o + 7] = cc[1];
      eF[o + 8] = cc[2];
      L.forEach((row, r) =>
        row.forEach((v, k) => {
          eF[o + 9 + r * 3 + k] = v;
        }),
      );
      eF[o + 18] = bx.frac != null ? bx.frac : 1;
      eF[o + 19] = bx.kind === 'shelf' ? 1 : bx.kind === 'couch' || bx.kind === 'person' ? 2 : 0;
      eF[o + 20] = bx.full != null ? bx.full : 0.9;
      eF[o + 21] = bx.face || 600;
      eF[o + 22] = HG.fiberProps(bx.dens || 48).sigma;
      eF[o + 23] = bx.dens || 48;
    });
    const nPanel = panels.length,
      { fq, cplx } = freqTables(rm, freqs, !!geo.noScat);
    const dev = GPU.dev,
      U = GPUBufferUsage;
    const buf = (arr, usage = U.STORAGE) => {
      const b = dev.createBuffer({
        size: Math.max(16, Math.ceil(arr.byteLength / 16) * 16),
        usage: usage | U.COPY_DST,
      });
      dev.queue.writeBuffer(b, 0, arr);
      return b;
    };
    const common = [
      buf(fq),
      buf(sb),
      buf(scene),
      buf(cplx),
      buf(PIST32 || (PIST32 = Float32Array.from([...PIST, ...HEAD.mag, ...HEAD.dif, ...PINNA.co]))),
    ]; // the piston's pattern, then the head's and outer ear's tables
    // as many mic points per pass as the traced paths fit in (about 100 MB of them)
    const perMic = nRec * GPU_RS * 4,
      perOut = nO * nR * nF * 16,
      step = Math.max(1, Math.min(mics.length, Math.floor(1e8 / perMic), Math.floor(1e8 / perOut))),
      data = new Float32Array(mics.length * nO * nR * nF * 4);
    for (let m0 = 0; m0 < mics.length; m0 += step) {
      const ms = mics.slice(m0, m0 + step),
        nM = ms.length;
      const par = new ArrayBuffer(128),
        pU = new Uint32Array(par),
        pF = new Float32Array(par);
      [
        nR,
        nF,
        nSrc,
        nPanel,
        blocks.length,
        panOff,
        blkOff,
        radOff,
        nRec,
        N,
        order,
        (rm.wall ? 1 : 0) | (rm.floor ? 2 : 0) | (rm.ceil ? 4 : 0) | (rm.sides ? 8 : 0),
        nM,
        oq[0],
        oq[1],
        nO,
      ].forEach((v, k) => {
        pU[k] = v;
      });
      [
        rm.xw,
        rm.side || 1,
        rm.yf,
        rm.yc,
        rm.H,
        rm.Wr,
        ms[0].x,
        ms[0].y,
        ms[0].z,
        r0,
        c,
        geo.free,
        ...(aim || [0, 0, 0]),
        aim ? 1 : 0,
      ].forEach((v, k) => {
        pF[16 + k] = v;
      });
      const mA = new Float32Array(nM * 8);
      ms.forEach((p, i) => {
        const o = i * 8;
        mA[o] = p.x;
        mA[o + 1] = p.y;
        mA[o + 2] = p.z;
        mA[o + 3] = p.an != null ? earQuant(p.an, p.el || 0).code : 0;
        if (p.an != null && p.fw) {
          mA[o + 4] = p.fw[0];
          mA[o + 5] = p.fw[1];
          mA[o + 6] = p.fw[2];
          mA[o + 7] = p.sg;
        }
      }); // 2 x 4 each: the point and its packed ear direction, then the nose and side
      const outSize = nM * nO * nR * nF * 16;
      const recs = dev.createBuffer({ size: nM * perMic, usage: U.STORAGE });
      const out = dev.createBuffer({ size: outSize, usage: U.STORAGE | U.COPY_SRC }),
        read = dev.createBuffer({ size: outSize, usage: U.MAP_READ | U.COPY_DST });
      const own = [buf(par, U.UNIFORM), recs, out, buf(mA)];
      const bufs = [own[0], ...common, recs, out, own[3]];
      const bg = dev.createBindGroup({
        layout: GPU.bgl,
        entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })),
      });
      const enc = dev.createCommandEncoder();
      let pass = enc.beginComputePass();
      pass.setPipeline(GPU.trace);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.ceil(per / 64), nSrc, nM);
      pass.end();
      const nWG = nM * nR * nF;
      pass = enc.beginComputePass();
      pass.setPipeline(GPU.sum);
      pass.setBindGroup(0, bg);
      pass.dispatchWorkgroups(Math.min(nWG, 65535), Math.ceil(nWG / 65535));
      pass.end();
      enc.copyBufferToBuffer(out, 0, read, 0, outSize);
      dev.queue.submit([enc.finish()]);
      await read.mapAsync(GPUMapMode.READ);
      data.set(new Float32Array(read.getMappedRange().slice(0)), m0 * nO * nR * nF * 4);
      read.unmap();
      own.forEach((b) => b.destroy());
      read.destroy();
    }
    common.forEach((b) => b.destroy());
    return { data, keys, nP: upts.length, nO };
  } catch (e) {
    console.warn('GPU room', e);
    GPU.err = String((e && e.message) || e);
    return null;
  }
}
let PIST32 = null;
let curGeo = null; // radiator positions of the cabinet on screen, for the transient solve
let curP = null; // the cabinet on screen's prepared network, from its last solve
let micMoved = 0,
  roomHold = false; // roomHold: a room slider is being dragged
document.addEventListener('pointerup', () => {
  if (roomHold) {
    roomHold = false;
    refreshLegend();
  }
});
function micLive() {
  draw();
  if (micMoved) return;
  micMoved = requestAnimationFrame(() => {
    micMoved = 0;
    simulate();
    draw();
  });
}
/** a room-sized length as it reads in the room's sliders: feet and inches in imperial (13'6", the inches 0 to 11),
 *  metres to a tenth in metric (4.1) */
function roomLen(mm) {
  if (!isIn()) return (mm / 1000).toFixed(1);
  const totalIn = Math.round(mm / 25.4),
    ft = Math.floor(Math.abs(totalIn) / 12),
    inch = Math.abs(totalIn) - ft * 12;
  return (totalIn < 0 ? '-' : '') + `${ft}'${inch}"`;
}
/** a typed room length in mm: 13'6", 13' 6, 13.6 (13 ft 6 in), 13 (feet) in imperial; 4.1 (metres) in metric; any
 *  length with its own unit (162", 4100 mm, 4.1 m) */
function parseRoomLen(str) {
  const s = String(str).trim().toLowerCase();
  let m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:'|ft|feet)\s*(?:(\d+(?:\.\d+)?)\s*(?:"|in)?)?$/);
  if (m) return Math.sign(+m[1] || 1) * (Math.abs(+m[1]) * 304.8 + (m[2] ? +m[2] * 25.4 : 0));
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    if (!isIn()) return +s * 1000;
    m = s.match(/^(-?\d+)(?:\.(\d{1,2}))?$/); // feet, and after the point inches (0 to 11)
    if (m && (!m[2] || +m[2] <= 11))
      return Math.sign(+m[1] || 1) * (Math.abs(+m[1]) * 304.8 + (m[2] ? +m[2] * 25.4 : 0));
    return +s * 304.8;
  }
  return parseL(s);
}
function micBarHtml() {
  const mc = proj.mic || {},
    on = micOn(),
    dist = on ? Math.hypot(mc.x - mc.ax, mc.y - mc.ay, mc.z || 0) / 1000 : 0;
  return `<div class="tunebar" data-bar="mic"><span class="tunettl">Mic</span>
      <label class="row" title="On: SPL is what one microphone hears, every mouth, port and open cone at its real distance and arrival time (shared by all cabinets). Off: Hornresp's 1 m power response, everything summed at one point."><input type="checkbox" id="micOn" ${on || mc.on !== false ? 'checked' : ''}> SPL at the mic</label>
      ${
        on
          ? `${danceOn() ? '<span class="note">NPC pickup: the ears of the NPCs are the mics (the fixed mic is put away).</span>' : `<span class="note">${mc.auto && !mc.z ? `1 m out from <b>${esc(mc.cab || 'the sub')}</b>'s ${mc.what || 'port'} (follows it)` : `<b>${dist.toFixed(2)} m</b> from ${mc.auto ? `${esc(mc.cab || 'the sub')}'s ${mc.what || 'port'}` : 'the reference point'}`}. Drag the purple mic in the drawing to move it.</span>`}
      ${(mc.auto && !mc.z) || danceOn() ? '' : '<button id="micReset" title="Put it back 1 m out from the sub\'s front port, and keep it there as you edit">Back to 1 m from the sub</button>'}
      <span class="surf"><label class="row" title="The floor under the lowest cabinet: every source gets a mirror image below it; the menu sets what it's made of"><input type="checkbox" id="micFloor" ${mc.floor ? 'checked' : ''}> Floor</label><select class="matsel" data-mat="floor" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(
        MATERIALS,
      )
        .map(
          ([k, M]) =>
            `<option value="${k}" ${((mc.mat || {}).floor || 'hardwood') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`,
        )
        .join('')}</select></span>
      <span class="surf"><label class="row" title="A wall behind the cabinets (the side away from the mic; the menu sets what it's made of), at this gap from the back of the furthest-back cabinet. You can also drag the wall in the drawing."><input type="checkbox" id="micWall" ${mc.wall ? 'checked' : ''}> Back wall, <input type="text" id="micGap" data-len="1" class="num" style="width:4.5em" value="${toU(room && room.wall ? room.gap : mc.gap || 0)}" ${mc.wall ? '' : 'disabled'}> ${USUF[unit()].trim()} behind ${esc(room && room.bottom ? room.bottom : 'the bottom cabinet')}</label><select class="matsel" data-mat="wall" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(
        MATERIALS,
      )
        .map(
          ([k, M]) =>
            `<option value="${k}" ${((mc.mat || {}).wall || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`,
        )
        .join('')}</select></span>
      ${room && room.wall && room.held ? '<span class="note warn">A cabinet above sticks out further back, so the wall can\'t come closer.</span>' : ''}
      <span class="surf"><label class="row" title="A ceiling this high above the floor; the menu sets what it's made of. You can also drag the ceiling in the drawing. With the floor it makes a chain of reflections; the floor-to-ceiling mode is at 172 / height in m (Hz)."><input type="checkbox" id="micCeil" ${mc.ceil ? 'checked' : ''}> Ceiling <input type="text" id="micCeilH" data-len="1" class="num" style="width:4.5em" value="${toU(mc.ceilH || 3657.6)}" ${mc.ceil ? '' : 'disabled'}> ${USUF[unit()].trim()} up</label><select class="matsel" data-mat="ceil" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(
        MATERIALS,
      )
        .map(
          ([k, M]) =>
            `<option value="${k}" ${((mc.mat || {}).ceil || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`,
        )
        .join('')}</select></span>
      <span class="surf"><span>Pickup</span><span class="micseg">${(() => {
        const m = micMode(),
          volOk = room && room.wall && room.floor;
        return MIC_MODES.map(
          ([k, v, tip]) =>
            `<button class="${m === k ? 'on' : ''}" data-mode="${k}" title="${tip}${k === 'volume' && !volOk ? ' (turn on the floor and back wall first)' : ''}" ${k === 'volume' && !volOk ? 'disabled' : ''} aria-label="${v}">${k === 'dance' ? '<canvas class="npcfig"></canvas>' : v}</button>`,
        ).join('');
      })()}</span>${micMode() === 'dance' ? (danceOn() ? `<span class="note">At the NPCs' ears: ${(micPts() || []).nP} ear spots through their clips, averaged.</span>` : `<span class="note">No NPC: listens like omni.</span>${npcAddDel()}`) : ''}</span>
      <div class="roomsl" title="(Every pickup.) The most reflections any one path to the mic takes (each off a wall, the floor, the ceiling or a panel); 0 is the direct sound only. More is more complete and slower (Dancing sim: about 0.7 s a cabinet at 10, 2 s at 20). In a closed-in room the bass is still settling: two more bounces change 20-100 Hz by about 1.6 dB at 10, 0.9 dB at 14 and 0.4 dB at 20; above 500 Hz it has settled by 10."><div class="sl volmult"><label for="micBnc">Bounces</label><div class="rw"><input type="range" id="micBnc" min="0" max="${BNC_MAX}" step="1" value="${micBounces()}"></div><span class="note" id="micBncV">${micBounces()}</span></div></div>
      ${
        micMode() === 'cardioid'
          ? `<div class="roomsl" title="Turns the cardioid about the vertical: 0 points it level at the speakers (the reference point), + toward the right-hand wall as you face the speakers, ±180 straight away from them.">${(() => {
              const pn = Math.max(-180, Math.min(180, Math.round(+proj.mic.pan || 0)));
              return `<div class="sl volmult"><label for="micPan">Mic pan</label><div class="rw"><input type="range" id="micPan" min="-180" max="180" step="1" value="${pn}"></div><span class="note" id="micPanV">${pn > 0 ? '+' : ''}${pn}°</span></div>`;
            })()}</div>`
          : ''
      }
      ${
        danceOn()
          ? micNpcHtml()
          : volOn()
            ? (() => {
                const v = mc.vol,
                  sz = cabZ(subCab()),
                  zlo = room.sides ? -sz - room.Wr / 2 + 50 : -5000,
                  zhi = room.sides ? -sz + room.Wr / 2 - 50 : 5000,
                  dhi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(v.d[1])),
                  hhi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(v.h[1]));
                return `<div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle: from, to (+ toward the right-hand wall as you face the speakers from the mic).">${rangeRow('volZ', 'Mic off centre', v.z[0], v.z[1], Math.ceil(zlo), Math.floor(zhi), snapMode().step)}</div>
          <div class="roomsl" title="Out from the back wall toward the listening side: from, to.">${rangeRow('volD', 'Mic from back wall', v.d[0], v.d[1], 0, dhi, snapMode().step)}</div>
          <div class="roomsl" title="Above the floor: from, to (seated ears are about 3.5–4 ft, standing about 5–5.5 ft).">${rangeRow('volH', 'Mic height', v.h[0], v.h[1], 0, hhi, snapMode().step)}</div>
          <div class="roomsl" title="How many mic points the average is taken over: a multiplier on 9 across x 9 deep x 3 high (243), keeping that shape. More points: a smoother, more representative average, and more work for the GPU (the time shows next to the GPU switch). The CPU always uses 2 x 2 x 2.">${(() => {
            const mi = Math.max(0, VOL_MULTS.indexOf(+v.mult || 1)),
              g = volGrid(VOL_MULTS[mi]),
              lbl = (m) => (m < 1 ? '×1/' + 1 / m : '×' + m);
            return `<div class="sl volmult"><label for="volMult">Sample density</label><div class="rw"><input type="range" id="volMult" min="0" max="${VOL_MULTS.length - 1}" step="1" value="${mi}"></div><span class="note" id="volMultV">${lbl(VOL_MULTS[mi])} · ${g[0] * g[1] * g[2]} points (${g.join(' × ')})</span></div>`;
          })()}</div>`;
              })()
            : `      <div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle (the cabinet the mic is in front of): + toward the right-hand wall as you face the speakers from the mic.">${(() => {
                const sz = cabZ(subCab()),
                  lo = room && room.sides ? -sz - room.Wr / 2 + 50 : -5000,
                  hi = room && room.sides ? -sz + room.Wr / 2 - 50 : 5000,
                  z = Math.max(lo, Math.min(hi, mc.z || 0));
                return sliderRow('micZ', 'Mic off centre', z, Math.ceil(lo), Math.floor(hi), snapMode().step);
              })()}</div>
      ${
        room && room.wall
          ? (() => {
              const into = -(room.side || 1),
                dv = Math.max(0, into * (mc.x - room.xw)),
                hi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(dv));
              return `<div class="roomsl" title="Out from the back wall toward the listening side (the same as dragging the mic left or right in the drawing).">${sliderRow('micD', 'Mic from back wall', dv, 0, hi, snapMode().step)}</div>`;
            })()
          : ''
      }
      ${
        room && room.floor
          ? (() => {
              const hv = Math.max(0, mc.y - room.yf),
                hi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(hv));
              // (NPC: their standing ears, 5 to 7 ft; the NPCs scaled to it)
              return micMode() === 'dance'
                ? `<div class="roomsl" title="The NPCs' ears, standing: 5 to 7 ft. The NPCs are scaled to it (a sitter's ears come down with the seat).">${sliderRow('micH', 'Mic height', clamp(hv, NPC_EAR[0], NPC_EAR[1]), NPC_EAR[0], NPC_EAR[1], snapMode().step)}</div>`
                : `<div class="roomsl" title="Above the floor: seated ears are about 3.5–4 ft, standing about 5–5.5 ft (the same as dragging the mic up or down).">${sliderRow('micH', 'Mic height', Math.min(hv, hi), 0, hi, snapMode().step)}</div>`;
            })()
          : ''
      }
`
      }

      <span class="surf"><label class="row" title="${GPU.ok ? 'Sum the room on the graphics card (WebGPU): every path at every frequency at once' : 'No WebGPU in this browser' + (GPU.err ? ' (' + esc(GPU.err) + ')' : '') + ': the room is summed on the CPU'}"><input type="checkbox" id="micGpu" ${UI.gpu !== false ? 'checked' : ''} ${GPU.ok ? '' : 'disabled'}> GPU</label><span class="note">${GPU.ok ? (UI.gpu !== false ? `on the GPU${GPU.last ? ': ' + GPU.last : ''}` : 'on the CPU') : GPU.ok === false ? 'CPU (no WebGPU here)' : ''}</span></span>
      <span class="surf"><label class="row" title="How much the room's surfaces scatter sound instead of mirroring it (furniture, trim, uneven walls): each bounce sends that share off in all directions, more at higher frequencies, and it comes back as a smooth background that fills the deepest dips. Bare walls 0.1, furnished 0.3, cluttered 0.5 at the top.">Scattering <select id="micScat">${Object.entries(
        SCATTER,
      )
        .map(
          ([k2, S]) => `<option value="${k2}" ${(mc.scat || 'furnished') === k2 ? 'selected' : ''}>${S.name}</option>`,
        )
        .join('')}</select></label></span>
      <span class="surf"><label class="row" title="The room's two side walls, across the cabinets (into the screen); the menu sets what they're made of"><input type="checkbox" id="micSides" ${mc.sides ? 'checked' : ''}> Side walls</label><select class="matsel" data-mat="sides" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(
        MATERIALS,
      )
        .map(
          ([k, M]) =>
            `<option value="${k}" ${((mc.mat || {}).sides || 'sheetrock') === k ? 'selected' : ''} title="${M.tip}">${M.name}</option>`,
        )
        .join('')}</select></span>
      ${mc.sides && room ? `<div class="roomsl">${sliderRow('micRW', 'Room width', room.Wr, Math.ceil(room.cabW + 50), 15000, snapMode().step)}</div>` : ''}
      ${mc.ceil ? `<div class="roomsl">${sliderRow('micRH', 'Room height', mc.ceilH || 3657.6, 1800, 9000, snapMode().step)}</div>` : ''}
      ${(() => {
        const want = mc.floor && mc.wall ? 2 : mc.floor || mc.wall ? 1 : 0.5,
          sp = design.space || 1;
        return sp !== want
          ? `<span class="note warn" title="Design → Radiation space sets how the room loads the driver (its radiation impedance); the mic adds the reflections themselves.">Radiation space is ${{ 0.5: '4π', 1: '2π', 2: '1π', 4: '½π' }[sp] || sp}: ${{ 0.5: '4π free space', 1: '2π on the floor', 2: '1π floor + wall' }[want]} matches this room's loading.</span>`
          : '';
      })()}`
          : ''
      }</div>`;
}
const SURF = {
  back: ['Back wall', 'across', 'up'],
  left: ['Left wall', 'from back wall', 'up'],
  right: ['Right wall', 'from back wall', 'up'],
  ceil: ['Ceiling', 'across', 'from back wall'],
  floor: ['Floor', 'across', 'from back wall'],
};
function bindMicBar() {
  if ($('micOn'))
    $('micOn').onchange = (e) => {
      proj.mic.on = e.target.checked;
      if (proj.mic.on && !isFinite(proj.mic.x)) proj.mic.auto = true;
      simulate();
      saveProject();
      draw();
    };
  if ($('micReset'))
    $('micReset').onclick = () => {
      proj.mic.auto = true;
      proj.mic.z = 0;
      simulate();
      saveProject();
      draw();
    };
  if ($('micFloor'))
    $('micFloor').onchange = (e) => {
      proj.mic.floor = e.target.checked;
      simulate();
      saveProject();
      draw();
    };
  if ($('micWall'))
    $('micWall').onchange = (e) => {
      proj.mic.wall = e.target.checked;
      simulate();
      saveProject();
      draw();
    };
  document.querySelectorAll('#sideScroll select.matsel').forEach((el) => {
    el.onchange = () => {
      proj.mic.mat = Object.assign(
        { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' },
        proj.mic.mat || {},
        { [el.dataset.mat]: el.value },
      );
      simulate();
      saveProject();
      draw();
    };
  });
  if ($('micPan')) {
    // the cardioid's pan: re-solves as it's dragged
    const r = $('micPan'),
      show = () => {
        const v = +r.value;
        $('micPanV').textContent = `${v > 0 ? '+' : ''}${v}°`;
      };
    r.onpointerdown = () => {
      roomHold = true;
    };
    r.oninput = () => {
      proj.mic.pan = +r.value;
      show();
      micLive();
    };
    r.onchange = () => {
      roomHold = false;
      proj.mic.pan = +r.value;
      show();
      simulate();
      saveProject();
    };
  }
  if ($('micBnc')) {
    // the bounces: show the number while dragging, work it out on release
    const r = $('micBnc');
    r.onpointerdown = () => {
      roomHold = true;
    };
    r.oninput = () => {
      $('micBncV').textContent = r.value;
    };
    r.onchange = () => {
      roomHold = false;
      proj.mic.bounces = +r.value;
      simulate();
      saveProject();
      draw();
    };
  }
  if ($('micGpu'))
    $('micGpu').onchange = (e) => {
      UI.gpu = e.target.checked;
      saveUI();
      simulate();
      refreshLegend();
    };
  if ($('micScat'))
    $('micScat').onchange = (e) => {
      proj.mic.scat = e.target.value;
      simulate();
      saveProject();
      draw();
    };
  if ($('micSides'))
    $('micSides').onchange = (e) => {
      proj.mic.sides = e.target.checked;
      simulate();
      saveProject();
      draw();
    };
  for (const [id, key] of [
    ['micRW', 'roomW'],
    ['micRH', 'ceilH'],
    ['micZ', 'z'],
    ['micD', 'dist'],
    ['micH', 'h'],
  ]) {
    // room sliders: re-solve the mic only (no cabinet edit, no undo step)
    const r = $(id),
      t = $(id + '_t');
    if (!r) continue;
    const setv = (v) => {
      if (key === 'dist' && room) {
        proj.mic.x = room.xw - (room.side || 1) * Math.max(0, v);
        proj.mic.auto = false;
      } // out from the back wall
      else if (key === 'h' && room) {
        proj.mic.y = room.yf + Math.max(0, v);
        proj.mic.auto = false;
        npcEarClamp();
      } // above the floor
      else if (key === 'off') design.off = v;
      else proj.mic[key] = v; // the off-centre slider belongs to the cabinet on screen
      roomUpdate();
      if (key === 'roomW' && $('posOff')) {
        const [lo, hi] = cabZRange(design, room.Wr);
        $('posOff').min = Math.ceil(lo - offBase(design));
        $('posOff').max = Math.floor(hi - offBase(design));
        posNote();
      }
    };
    r.onpointerdown = () => {
      roomHold = true;
    };
    // room sizes read in feet and inches (13'6") or in metres to a tenth (4.1 m)
    if (t) {
      t.value = roomLen(+r.value);
      const u = t.parentElement.querySelector('.u');
      if (u) u.textContent = isIn() ? '' : 'm';
    }
    r.oninput = () => {
      setv(+r.value);
      if (t) t.value = roomLen(+r.value);
      if (key === 'ceilH' && $('micCeilH')) $('micCeilH').value = toU(+r.value);
      micLive();
    };
    r.onchange = () => {
      roomHold = false;
      simulate();
      if (key === 'off') LS.set('shl.design', JSON.stringify(design));
      saveProject();
    };
    if (t)
      t.onchange = () => {
        const v = parseRoomLen(t.value);
        if (isFinite(v)) setv(v);
        simulate();
        if (key === 'off') LS.set('shl.design', JSON.stringify(design));
        saveProject();
        draw();
      };
  }
  document.querySelectorAll('#sideScroll .micseg button[data-mode]').forEach((b) => {
    b.onclick = () => {
      if (b.dataset.mode !== micMode()) setMicMode(b.dataset.mode);
    };
  });
  if ($('mnpcAdd')) $('mnpcAdd').onclick = micAddNpc;
  npcFigKick();
  if ($('mnpcDel'))
    $('mnpcDel').onclick = async () => {
      const n = micNpc(),
        i = (proj.npcs || []).indexOf(n);
      if (i < 0 || !(await askOk(`Remove “${n.name || 'Mic'}”?`))) return;
      proj.npcs.splice(i, 1);
      activeNpc = null;
      micNpcI = 0;
      saveProject();
      renderCabTabs();
      refreshLegend();
      draw();
      npcMoved();
    };
  if ($('volMult')) {
    // the number of points: show the count while dragging, work it out on release
    const r = $('volMult'),
      lbl = (m) => (m < 1 ? '×1/' + 1 / m : '×' + m);
    const show = () => {
      const m = VOL_MULTS[+r.value],
        g = volGrid(m);
      $('volMultV').textContent = `${lbl(m)} · ${g[0] * g[1] * g[2]} points (${g.join(' × ')})`;
    };
    r.onpointerdown = () => {
      roomHold = true;
    };
    r.oninput = show;
    r.onchange = () => {
      roomHold = false;
      proj.mic.vol.mult = VOL_MULTS[+r.value];
      show();
      simulate();
      saveProject();
      draw();
    };
  }
  for (const [id, key] of [
    ['volZ', 'z'],
    ['volD', 'd'],
    ['volH', 'h'],
  ]) {
    // from-to: the volume's ranges
    const A = $(id + 'A'),
      B = $(id + 'B'),
      At = $(id + 'A_t'),
      Bt = $(id + 'B_t');
    if (!A || !B) continue;
    const min = +A.min,
      max = +A.max,
      fill = A.parentElement.querySelector('.fill');
    const paint = () => {
      const pc = (v) => (100 * (v - min)) / (max - min || 1);
      fill.style.left = pc(+A.value) + '%';
      fill.style.width = Math.max(0, pc(+B.value) - pc(+A.value)) + '%';
    };
    const set = (lo, hi) => {
      lo = Math.max(min, Math.min(max, lo));
      hi = Math.max(min, Math.min(max, hi));
      if (lo > hi) [lo, hi] = [hi, lo];
      proj.mic.vol[key] = [lo, hi];
      volCentre();
      roomUpdate();
      A.value = lo;
      B.value = hi;
      if (At) At.value = toU(lo);
      if (Bt) Bt.value = toU(hi);
      paint();
    };
    for (const r of [A, B])
      r.onpointerdown = () => {
        roomHold = true;
      };
    A.oninput = () => {
      set(Math.min(+A.value, +B.value), +B.value);
      micLive();
    };
    B.oninput = () => {
      set(+A.value, Math.max(+A.value, +B.value));
      micLive();
    };
    A.onchange = B.onchange = () => {
      roomHold = false;
      simulate();
      saveProject();
    };
    if (At)
      At.onchange = () => {
        const v = parseL(At.value);
        if (isFinite(v)) set(v, +B.value);
        simulate();
        saveProject();
        draw();
      };
    if (Bt)
      Bt.onchange = () => {
        const v = parseL(Bt.value);
        if (isFinite(v)) set(+A.value, v);
        simulate();
        saveProject();
        draw();
      };
  }
  if ($('micCeil'))
    $('micCeil').onchange = (e) => {
      proj.mic.ceil = e.target.checked;
      simulate();
      saveProject();
      draw();
    };
  if ($('micCeilH'))
    $('micCeilH').onchange = (e) => {
      const v = parseL(e.target.value);
      if (isFinite(v) && v >= 300) proj.mic.ceilH = v;
      simulate();
      saveProject();
      draw();
    };
  if ($('micGap'))
    $('micGap').onchange = (e) => {
      const v = parseL(e.target.value);
      if (isFinite(v) && v >= 0) proj.mic.gap = v;
      simulate();
      saveProject();
      draw();
    };
}
/** another cabinet's pressure response (with its own DSP and drive), on the same frequencies as R. Cached. */
const cabResp = new Map(),
  lastResp = new WeakMap();
/** another cabinet, ready to solve at the mic: its network, DSP, amp scale and radiator positions (null: nothing to hear) */
function cabSetup(d) {
  const keep = design;
  try {
    designLive = keep;
    design = d; // driver lookups (custom drivers) read the design on screen
    const A2 = HG.analyse(d, libFn);
    if (!A2.net || !A2.net.drivers.length) return null;
    const P2 = HC.prepare(A2.net),
      dsp = dspOf(d),
      d0 = A2.net.drivers[0];
    const Re2 = HC.compositeDriver(d0.d, d0.n || 1, d0.wiring).Re,
      Z2 = pwrRef === 're' ? Re2 : nominalZ(d, d0) || Re2;
    const P = d.power > 0 ? d.power : 1,
      k = Math.sqrt(P * Z2) / (A2.net.eg || 2.83); // its own amp: P watts into Z2
    return { P2, dsp, k, P, geo: micOn() ? radGeo(d, A2, P2) : null };
  } catch (e) {
    console.warn('cabinet', d.name, e);
    return null;
  } finally {
    design = keep;
    designLive = null;
  }
}
/** a cabinet's acoustic solve at every frequency, kept by what it is made of (not where it stands, nor its copies):
 *  {A2, P2, dsp, k, P, S: [solveCab at each of FREQS]}, or null without a driver. Run with d as `design`. */
var cabSolves = new Map();
function cabSolved(d) {
  const strip = { ...d };
  for (const f of [
    'places',
    'pendingPlace',
    'off',
    'copies',
    'copyGap',
    'pans',
    'turn',
    'tilt',
    'hidden',
    'name',
    'cam',
  ])
    delete strip[f];
  const key = JSON.stringify(strip) + pwrRef;
  if (cabSolves.has(key)) return cabSolves.get(key);
  let out = null;
  const A2 = HG.analyse(d, libFn);
  if (A2.net && A2.net.drivers.length) {
    const P2 = HC.prepare(A2.net),
      dsp = dspOf(d),
      d0 = A2.net.drivers[0];
    const Re2 = HC.compositeDriver(d0.d, d0.n || 1, d0.wiring).Re,
      Z2 = pwrRef === 're' ? Re2 : nominalZ(d, d0) || Re2;
    const P = d.power > 0 ? d.power : 1,
      k = Math.sqrt(P * Z2) / (A2.net.eg || 2.83); // its own amp: P watts into Z2
    out = { A2, P2, dsp, k, P, S: FREQS.map((f) => solveCab(P2, f, d)) };
  }
  if (cabSolves.size > 20) cabSolves.clear();
  cabSolves.set(key, out);
  return out;
}
function respOf(d) {
  const key =
    JSON.stringify(d) +
    pwrRef +
    (micOn()
      ? JSON.stringify([proj.mic, room, micZAbs(), (micPts() || []).length, danceOn() ? proj.npcs : 0])
      : ''); /* every mic and room setting: a change to any of them re-solves the other cabinets */
  if (cabResp.has(key)) return cabResp.get(key);
  const keep = design;
  let out = null;
  try {
    designLive = keep;
    design = d; // driver lookups (custom drivers) read the design on screen
    // the cabinet's own solve (its boards, drivers, DSP, power), kept apart from where it stands: moving it, or its
    // copies, only re-places its sound in the room
    const SV = cabSolved(d);
    if (SV) {
      const { A2, P2, dsp, k, P, S } = SV;
      const geo = micOn() ? radGeo(d, A2, P2) : null;
      if (geo && room && gpuStarting()) return lastResp.get(d) || null; // the GPU is starting: it'll re-solve
      if (
        geo &&
        room &&
        gpuRoom(geo, FREQS, () => {
          cabResp.delete(key);
          simulate();
        }) === 'pending'
      )
        return lastResp.get(d) || null; // not cached: the GPU calls back
      // H: the cabinet on its own, as with the mic off; Hmic: what the mic hears (the volume's average); Hpts: each mic point
      const vpts = geo && room ? micPts() : null,
        nc = copiesOf(d),
        H = [],
        Hmic = geo ? [] : null,
        Hpts = vpts ? [] : null;
      for (const [fi, f] of FREQS.entries()) {
        const s2 = S[fi],
          Dk = HC.scl(HC.dspH(dsp, f), k);
        H.push(HC.mul(HC.scl(s2.pff, nc), Dk));
        if (vpts) {
          const a = mulF(micPAll(s2, geo, f, vpts), Dk);
          Hpts.push(a);
          Hmic.push(rmsF(a));
        } else if (geo) Hmic.push(HC.mul(micP(s2, geo, f), Dk));
      }
      out = { H, Hmic, Hpts, P };
    }
  } catch (e) {
    console.warn('cabinet', d.name, e);
    out = null;
  } finally {
    design = keep;
    designLive = null;
  }
  if (cabResp.size > 20) cabResp.clear();
  if (out) lastResp.set(d, out);
  cabResp.set(key, out);
  return out;
}
const STACK_COL = ['#c2620a', '#1f8a4c', '#8a72b5', '#b56f80', '#5f9e8a'];
/** series for the SPL graph: every other cabinet, and the sum of all of them (pressures added: same spot, no delay).
 *  Like everything on the graph but the mic curves, these are the cabinets on their own: as with the mic off, no room. */
function stackSeries() {
  const S = stackSum();
  if (!S) return [];
  const out = S.parts.map(({ d, i, r, col }) => ({
    x: S.fx,
    y: r.H.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20)),
    color: col,
    width: 1.6,
    label: `${d.name || 'Cabinet ' + (i + 1)} (${fmtW(r.P)})`,
    key: 'cab:' + (d.name || i), // (its own tick box: not shared with another curve of the same name)
  }));
  if (out.length > (R ? 0 : 1))
    out.push({
      x: S.fx,
      y: S.sum.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20)),
      color: C.ink || C.text || '#888',
      width: 2.6,
      label: 'Stack: all cabinets together',
    });
  return out;
}
/** the stack's pressures added up (each cabinet at its own power, through its own crossover, EQ and delay): {fx, sum,
 *  parts: every other cabinet {d, i, r (its response), col}}, or null when there is no stack to show */
function stackSum() {
  // (the stack, and the other cabinets on their own, are System mode's: Cabinet mode shows the cabinet being worked on)
  if (proj.cabs.length < 2 || (R && !proj.stack) || appMode() === 'cabinet') return null;
  const ka = kAmp(),
    fx = R ? R.f : FREQS,
    sum = R && R.H && !design.hidden ? R.H.map((h) => HC.scl(h, ka)) : FREQS.map(() => ({ r: 0, i: 0 })),
    parts = [];
  proj.cabs.forEach((d, i) => {
    if (i === proj.active || !d || d.hidden) return;
    const r = respOf(d);
    if (!r) return;
    r.H.forEach((h, j) => {
      sum[j] = HC.add(sum[j], h);
    });
    parts.push({ d, i, r, col: STACK_COL[parts.length % STACK_COL.length] });
  });
  return { fx, sum, parts };
}
/** the Group delay graph's stack: every other cabinet's own, and the system's as a whole (from the phase of the
 *  cabinets' pressures added up, as the SPL graph's stack is) */
function stackGdSeries() {
  const S = stackSum();
  if (!S || !S.parts.length) return [];
  // (the delay all of them share comes out before the phase is unwrapped, and goes back after)
  const ds = [...S.parts.map((q) => q.d), ...(R && !design.hidden ? [design] : [])].map((d) => dspOf(d).delay || 0),
    out = S.parts.map(({ d, i, r, col }) => ({
      x: S.fx,
      y: r.gd || groupDelay(S.fx, r.H, dspOf(d).delay || 0),
      color: col,
      width: 1.4,
      label: d.name || 'Cabinet ' + (i + 1),
    }));
  out.push({
    x: S.fx,
    y: groupDelay(S.fx, S.sum, Math.min(...ds)),
    color: C.ink || C.text || '#888',
    width: 2.6,
    label: 'System: all cabinets together',
  });
  return out;
}
/** the mics' curves, the only ones that hear the room: the fixed mic (omni or cardioid), the mic volume's average and
 *  spread, or each NPC's ears. Every cabinet that isn't hidden plays into them, each at its own power. */
let stackMemo = null; // the volume's point-by-point sum (its average and spread), kept until an input changes
function micSeries() {
  if (!micOn()) return [];
  const ka = kAmp(),
    out = [],
    fx = R ? R.f : FREQS,
    resps = [],
    dbOf = (h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20);
  proj.cabs.forEach((d, i) => {
    if (i === proj.active || !d || d.hidden) return;
    const r = respOf(d);
    if (r) resps.push(r);
  });
  if (!micPts()) {
    // the fixed mic
    const sum = fx.map(() => ({ r: 0, i: 0 }));
    let any = false;
    if (R && R.Hmic && !design.hidden) {
      R.Hmic.forEach((h, j) => {
        sum[j] = HC.add(sum[j], HC.scl(h, ka));
      });
      any = true;
    }
    resps.forEach((r) => {
      if (r.Hmic) {
        r.Hmic.forEach((h, j) => {
          sum[j] = HC.add(sum[j], h);
        });
        any = true;
      }
    });
    if (any)
      out.push({
        x: fx,
        y: sum.map(dbOf),
        color: MICC,
        width: 2.4,
        label: `Mic (${micMode() === 'cardioid' ? 'cardioid' : 'omni'})`,
      });
    return out;
  }
  // a mic volume or the ears: add the cabinets at each point, then average over the points (and their spread)
  let vol = null;
  if (R ? R.Hpts : true) {
    const main = R && R.Hpts && !design.hidden ? R.Hpts : null;
    const same =
      stackMemo &&
      stackMemo.main === main &&
      stackMemo.ka === ka &&
      stackMemo.rs.length === resps.length &&
      stackMemo.rs.every((r, i) => r === resps[i]);
    if (same) vol = stackMemo.vol;
    else {
      let PT = null,
        bad = false;
      const add = (Hp, sc) => {
        if (!Hp) {
          bad = true;
          return;
        }
        if (!PT) PT = Hp.map((a) => new Float64Array(a.length));
        if (PT[0].length !== Hp[0].length) {
          bad = true;
          return;
        }
        for (let j = 0; j < Hp.length; j++) {
          const a = Hp[j],
            t = PT[j];
          for (let q = 0; q < a.length; q++) t[q] += a[q] * sc;
        }
      };
      if (main) add(main, ka);
      resps.forEach((r) => add(r.Hpts, 1));
      vol = PT && !bad ? { avg: PT.map(rmsF), sd: PT.map(sdF), PT } : null;
      stackMemo = { main, ka, rs: resps.slice(), vol };
    }
  }
  if (!vol) return out;
  if (volOn()) {
    const y = vol.avg.map(dbOf);
    out.push(
      { x: fx, y, color: MICC, width: 2.4, label: `Mic: volume average (${(micPts() || []).nP} points)` },
      volSpread(null, fx, y, MICC, vol.sd),
    );
  } // and how much it varies over the volume
  if (vol.PT && danceOn()) out.push(...earSeries(vol.PT, fx, 0)); // each ear of each NPC: every cabinet where it is this frame
  return out;
}
