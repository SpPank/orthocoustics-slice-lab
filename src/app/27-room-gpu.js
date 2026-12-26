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
const GPU_RS = 57,
  GPU_MAXPH = 16,
  GPU_MAXB = 12; // words per traced path; panels and absorbers kept per path
const WGSL = `
struct Params {
  nRad: u32, nF: u32, nSrc: u32, nPanel: u32, nBlock: u32, panOff: u32, blkOff: u32, radOff: u32,
  nRec: u32, N: u32, order: u32, flags: u32, nMic: u32, q1: u32, q2: u32, q3: u32,
  xw: f32, side: f32, yf: f32, yc: f32, H: f32, Wr: f32, mx: f32, my: f32, mz: f32, r0: f32, c: f32, kfree: f32,
  ax: f32, ay: f32, az: f32, card: f32,   // a cardioid's aim; card 1: cardioid, 0: omni
  Lr: f32, p1: f32, p2: f32, p3: f32,      // the room's length, back wall to front wall
};
@group(0) @binding(0) var<uniform> P: Params;
@group(0) @binding(1) var<storage, read> fq: array<f32>;          // per frequency: f, scatter, z floor/ceiling/back/left/right/front
@group(0) @binding(2) var<storage, read> srcs: array<f32>;        // per source (radiator copy): 16 words
@group(0) @binding(3) var<storage, read> scene: array<f32>;       // radiators, panels, absorber boxes
@group(0) @binding(4) var<storage, read> cplx: array<vec2<f32>>;  // per frequency: each panel's reflection
@group(0) @binding(5) var<storage, read> pist: array<f32>;        // 2 J1(x) / x
@group(0) @binding(6) var<storage, read_write> recs: array<u32>;  // traced paths
@group(0) @binding(7) var<storage, read_write> outv: array<vec4<f32>>;
@group(0) @binding(8) var<storage, read> mics: array<vec4<f32>>;   // the mic points (x, y, z)
const RNB: u32 = ${RNB}u; const RS: u32 = ${GPU_RS}u; const MAXPH: u32 = ${GPU_MAXPH}u; const MAXB: u32 = ${GPU_MAXB}u;
const TAU: f32 = 6.28318530718; const RHO: f32 = 1.205;
// air absorption (ISO 9613-1, 20 °C, 50 % RH; see AIRK in the app): nepers per metre at f
const AIR_FO: f32 = ${AIRK.fO}; const AIR_FN: f32 = ${AIRK.fN}; const AIR_A: f32 = ${AIRK.a}; const AIR_B: f32 = ${AIRK.b}; const AIR_C: f32 = ${AIRK.c};
fn airNp(f: f32) -> f32 { let f2 = f * f; return f2 * (AIR_A + AIR_B / (AIR_FO + f2 / AIR_FO) + AIR_C / (AIR_FN + f2 / AIR_FN)); }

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
fn foldBack(v: f32, m: f32, base: f32, L: f32, has0: bool, has1: bool) -> f32 {   // back into the real room: a pair folds, one wall mirrors what's past it
  if (has0 && has1) { return fold(v, base, L); }
  var at = base + L; if (has0) { at = base; }
  if ((has0 || has1) && (v - at) * (m - at) < 0.0) { return 2.0 * at - v; }
  return v;
}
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
fn foldPt(q: vec3<f32>, M: vec3<f32>, hb: bool, hfr: bool, hl: bool, hr: bool) -> vec3<f32> {   // a point on the line through the mirrored rooms, folded back into the real room
  let into = -P.side; var p = q;
  p.x = P.xw + into * foldBack(into * (p.x - P.xw), into * (M.x - P.xw), 0.0, P.Lr, hb, hfr);
  p.y = fold(p.y, P.yf, P.H); p.z = foldBack(p.z, M.z, -0.5 * P.Wr, P.Wr, hl, hr);
  return p;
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
  // (the mirror images within the bounce count, after the sources in srcs: ix | iy << 10 | iz << 20; their start and count in words 8, 9)
  let cOff = bitcast<u32>(srcs[so + 8u]); let cN = bitcast<u32>(srcs[so + 9u]);
  let idx = gid.x; if (idx >= cN) { return; }
  let o = (mi * P.nRec + bitcast<u32>(srcs[so + 7u]) + idx) * RS;
  let S = vec3<f32>(srcs[so], srcs[so + 1u], srcs[so + 2u]); let nrm = vec3<f32>(srcs[so + 3u], srcs[so + 4u], srcs[so + 5u]);
  let cmb = bitcast<u32>(srcs[cOff + idx]); let ix = cmb & 1023u; let iy = (cmb >> 10u) & 1023u; let iz = cmb >> 20u;   // (only the images within the bounce count are traced and kept)
  let a0 = -0.5 * P.Wr;
  let into = -P.side;   // (out from the back wall: the front wall at the room's length)
  let hb = (P.flags & 1u) != 0u; let hfr = (P.flags & 32u) != 0u; let hl = (P.flags & 8u) != 0u; let hr = (P.flags & 16u) != 0u;
  var cx = vec3<f32>(into * (S.x - P.xw), 0.0, 0.0); if (hb || hfr) { cx = chainItem(ix, into * (S.x - P.xw), P.Lr, hb, hfr, P.N); }
  let x = P.xw + into * cx.x; let nw = u32(cx.y + 0.5); let nfr = u32(cx.z + 0.5);
  let cy = chainItem(iy, S.y - P.yf, P.H, (P.flags & 2u) != 0u, (P.flags & 4u) != 0u, P.N);
  var cz = vec3<f32>(S.z - a0, 0.0, 0.0); if (hl || hr) { cz = chainItem(iz, S.z - a0, P.Wr, hl, hr, P.N); }
  let nf = u32(cy.y + 0.5); let nc = u32(cy.z + 0.5); let nl = u32(cz.y + 0.5); let nr = u32(cz.z + 0.5);
  let tot = nw + nfr + nf + nc + nl + nr;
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
  var sx = 1.0; if (((nw + nfr) % 2u) == 1u) { sx = -1.0; }
  var sy = 1.0; if (((nf + nc) % 2u) == 1u) { sy = -1.0; }
  var sz = 1.0; if (((nl + nr) % 2u) == 1u) { sz = -1.0; }
  recs[o] = bitcast<u32>(max(0.05, D / 1000.0));
  recs[o + 1u] = bitcast<u32>((sx * nrm.x * ex + sy * nrm.y * ey - sz * nrm.z * ez) / D);
  recs[o + 55u] = bitcast<u32>((sx * srcs[so + 11u] * ex + sy * srcs[so + 12u] * ey - sz * srcs[so + 13u] * ez) / D);   // a horn: the share along its narrow axis
  recs[o + 2u] = min(RNB - 1u, u32(floor(abs(ey) / D * f32(RNB))));
  recs[o + 3u] = min(RNB - 1u, u32(floor(abs(ex) / D * f32(RNB))));
  recs[o + 4u] = min(RNB - 1u, u32(floor(abs(ez) / D * f32(RNB))));
  var nn = array<u32, 6>(nf, nc, nw, nl, nr, nfr);
  var ph: array<u32, ${16}>; var nph = 0u;
  let I = vec3<f32>(x, P.yf + cy.x, a0 + cz.x); let M = vec3<f32>(Mv.x, Mv.y, Mv.z); let dd = M - I;
  var ts: array<f32, 24>; var nt = 0u;   // where along I -> M each bounce is (for the absorbers in the way)
  if ((P.nPanel > 0u || P.nBlock > 0u) && tot > 0u) {   // every bounce: where it lands (the line through the mirrored rooms, folded back), and the panel there
    for (var ev = 0u; ev < 3u; ev = ev + 1u) {
      var lo = 0; var hi = -1; var base = 0.0; var L = 1.0; var k = 0;
      if (ev == 0u) {   // the back and front walls, out from the back wall
        if (!(hb || hfr)) { continue; }
        let sI = into * (I.x - P.xw); let sM = into * (M.x - P.xw);
        if (hb && hfr) { if (abs(sM - sI) < 1e-6) { continue; } let a = sI / P.Lr; let b = sM / P.Lr; lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5)); }
        else { var at = P.Lr; if (hb) { at = 0.0; } if ((sI - at) * (sM - at) >= 0.0) { continue; } lo = 0; hi = 0; }
      } else if (ev == 1u) {
        k = 1; base = P.yf; L = P.H; if (abs(dd.y) < 1e-6) { continue; }
        let a = (I.y - base) / L; let b = (M.y - base) / L;
        lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5));
      } else {
        if (!(hl || hr)) { continue; }
        k = 2; base = a0; L = P.Wr; if (abs(dd.z) < 1e-6) { continue; }
        if (hl && hr) { let a = (I.z - base) / L; let b = (M.z - base) / L; lo = i32(ceil(min(a, b) - 1e-5)); hi = i32(floor(max(a, b) + 1e-5)); }
        else { var at = base + L; if (hl) { at = base; } if ((I.z - at) * (M.z - at) >= 0.0) { continue; } lo = 0; hi = 0; }
      }
      for (var m = lo; m <= hi; m = m + 1) {
        var t = 0.0; var sf = 2u;
        if (ev == 0u) {
          let sI = into * (I.x - P.xw); let ds = into * dd.x;
          if (hb && hfr) {
            let a = sI / P.Lr; let b = (sI + ds) / P.Lr;
            if (abs(f32(m) - a) < 1e-5 || abs(f32(m) - b) < 1e-5) { continue; }
            t = (f32(m) * P.Lr - sI) / ds; sf = select(5u, 2u, ((m % 2) + 2) % 2 == 0);
          } else { var at = P.Lr; sf = 5u; if (hb) { at = 0.0; sf = 2u; } t = (at - sI) / ds; }
        } else if (ev == 2u && !(hl && hr)) {
          var at = base + L; sf = 4u; if (hl) { at = base; sf = 3u; } t = (at - I.z) / dd.z;
        } else {
          let a = (I[k] - base) / L; let b = (M[k] - base) / L;
          if (abs(f32(m) - a) < 1e-5 || abs(f32(m) - b) < 1e-5) { continue; }
          t = (base + f32(m) * L - I[k]) / dd[k];
          let even = ((m % 2) + 2) % 2 == 0;
          if (ev == 1u) { sf = select(1u, 0u, even); } else { sf = select(4u, 3u, even); }
        }
        if (!(t > 0.0 && t < 1.0)) { continue; }
        if (nt < 24u) { ts[nt] = t; nt = nt + 1u; }
        if (P.nPanel == 0u) { continue; }
        let p = foldPt(I + t * dd, M, hb, hfr, hl, hr);
        let pi = panelOn(sf, p);
        if (pi >= 0 && nn[sf] > 0u && nph < MAXPH) { ph[nph] = u32(pi); nph = nph + 1u; nn[sf] = nn[sf] - 1u; }
      }
    }
  }
  for (var q = 0u; q < 5u; q = q + 1u) { recs[o + 5u + q] = nn[q]; }
  recs[o + 56u] = nn[5];
  recs[o + 10u] = tot; recs[o + 11u] = nph;
  for (var q = 0u; q < nph; q = q + 1u) { recs[o + 14u + q] = ph[q]; }
  var nb = 0u;
  if (P.nBlock > 0u) {   // absorbers in the way: every leg, source to bounce to bounce to mic (a trap in a corner soaks every path through it)
    for (var i = 1u; i < nt; i = i + 1u) { let v = ts[i]; var j = i; while (j > 0u && ts[j - 1u] > v) { ts[j] = ts[j - 1u]; j = j - 1u; } ts[j] = v; }   // (in order along the path)
    for (var j = 0u; j < P.nBlock; j = j + 1u) {
      var skip = false;
      for (var q = 0u; q < nph; q = q + 1u) { if (i32(scene[P.panOff + ph[q] * 8u + 6u]) == i32(j)) { skip = true; } }
      if (skip) { continue; }
      let bo = P.blkOff + j * 24u;
      let lo3 = vec3<f32>(scene[bo], scene[bo + 2u], scene[bo + 4u]); let hi3 = vec3<f32>(scene[bo + 1u], scene[bo + 3u], scene[bo + 5u]);
      var Lt = 0.0; var A = boxLoc(bo, S);
      for (var q = 0u; q <= nt; q = q + 1u) {
        var B = M; if (q < nt) { B = foldPt(I + ts[q] * dd, M, hb, hfr, hl, hr); }
        let Bl = boxLoc(bo, B); Lt = Lt + segInBox(A, Bl, lo3, hi3); A = Bl;
      }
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
  if (kR > 0.0) { var d = 1.0; if (ka > 0.05) { var x = ka; if (ct >= 0.0) { x = ka * sn; } d = pist[u32(floor(min(40.0, x) * 100.0 + 0.5))]; } return d * sphMu(kR, ct); }   // (against free air: the box's forward gain in)
  if (ka <= 0.05) { return 1.0; }
  var x = ka; if (ct >= 0.0) { x = ka * sn; }
  x = min(40.0, x);
  let d = pist[u32(floor(x * 100.0 + 0.5))];
  if (ct >= 0.0) { return d; }
  let w = ka * ka / (1.0 + ka * ka); return d * (1.0 + ct * w);
}
fn surfR(z: f32, b: u32) -> f32 { let cs = (f32(b) + 0.5) / f32(RNB); return (z * cs - 1.0) / (z * cs + 1.0); }
// one bounce off a bare surface as a spherical wave: see bounceQ in the app (its F table after the outer ear's in pist)
const GWOFF: u32 = ${PIST.length + HEAD.mag.length + HEAD.dif.length + PINNA.co.length}u; const GWN: u32 = ${GW_N}u;
fn gwF(s: f32) -> vec2<f32> {
  if (s >= ${(GW_DS * (GW_N - 1)).toFixed(3)}) { let s2 = s * s; return vec2<f32>(3.0 / (16.0 * s2 * s2), 1.0 / (4.0 * s2)); }
  let x = s / ${GW_DS.toFixed(4)}; let i = min(GWN - 2u, u32(floor(x))); let a = x - f32(i); let p = GWOFF + 2u * i;
  return mix(vec2<f32>(pist[p], pist[p + 1u]), vec2<f32>(pist[p + 2u], pist[p + 3u]), a);
}
fn bounceQ(z: f32, b: u32, k: f32, d: f32) -> vec2<f32> {
  let cs = (f32(b) + 0.5) / f32(RNB); let R = (z * cs - 1.0) / (z * cs + 1.0);
  let F = gwF((cs + 1.0 / z) * sqrt(k * d) * 0.5);
  return vec2<f32>(R + (1.0 - R) * F.x, (1.0 - R) * F.y);
}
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
  if (abs(kd.y) > 40.0) { return vec2<f32>(0.0, 0.0); }   // (a long way through: nothing gets out, and the sums would overflow)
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
    let kR = select(TAU * f / P.c * scene[ro + 4u], 0.0, isHorn);
    let airN = select(airNp(f), 0.0, P.p1 > 0.5);   // (off for the exact image-source checks: p1 set)   // a cone or port: its box's sphere radius in word 4
    for (var j = li; j < count; j = j + 64u) {
      let o = (mi * P.nRec + start + j) * RS;
      if (recs[o + 13u] == 0u) { continue; }
      let d = bitcast<f32>(recs[o]); let ct = bitcast<f32>(recs[o + 1u]);
      var G = vec2<f32>(1.0, 0.0);
      if (recs[o + 13u] == 2u) {   // a turned room's path (traced on the CPU): each bounce off its own surface at its own angle, two to a word (surface | angle bin << 3) in words 2-9 and 56
        let nbb = recs[o + 10u] - recs[o + 11u];
        for (var q = 0u; q < nbb; q = q + 1u) {
          let wi = q >> 1u; let slot = select(2u + wi, 56u, wi == 8u);
          let h = (recs[o + slot] >> ((q & 1u) * 16u)) & 65535u;
          G.x = G.x * surfR(fq[fo + 2u + (h & 7u)], h >> 3u);
        }
        if (nbb == 1u && recs[o + 11u] == 0u) { let h = recs[o + 2u] & 65535u; G = bounceQ(fq[fo + 2u + (h & 7u)], h >> 3u, TAU * f / P.c, d); }
      } else {
        let b0 = recs[o + 2u]; let b1 = recs[o + 3u]; let b2 = recs[o + 4u];
        G.x = powi(surfR(fq[fo + 2u], b0), recs[o + 5u]) * powi(surfR(fq[fo + 3u], b0), recs[o + 6u])
          * powi(surfR(fq[fo + 4u], b1), recs[o + 7u]) * powi(surfR(fq[fo + 5u], b2), recs[o + 8u])
          * powi(surfR(fq[fo + 6u], b2), recs[o + 9u]) * powi(surfR(fq[fo + 7u], b1), recs[o + 56u]);
        if (recs[o + 10u] == 1u && recs[o + 11u] == 0u) {   // its one bounce, off a bare surface: as a spherical wave
          var cn = array<u32, 6>(recs[o + 5u], recs[o + 6u], recs[o + 7u], recs[o + 8u], recs[o + 9u], recs[o + 56u]);
          var bn = array<u32, 6>(b0, b0, b1, b2, b2, b1);
          for (var q = 0u; q < 6u; q = q + 1u) { if (cn[q] == 1u) { G = bounceQ(fq[fo + 2u + q], bn[q], TAU * f / P.c, d); } }
        }
      }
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
      let ks = pow(max(1.0 - sc, 1e-6), f32(nb)); let aw = exp(-airN * d); let a = Dr * sqrt(ks) * aw / d * gm;   // aw: what the air soaks up over the path
      let ph = -TAU * fract(f * (d - P.r0) / P.c); let cs = cos(ph); let sn = sin(ph);
      var cv = vec4<f32>((G.x * cs - G.y * sn) * a, (G.x * sn + G.y * cs) * a, 0.0, 0.0);
      if (nb > 0u && sc > 0.0) { cv.z = dot(G, G) * Dr * Dr * aw * aw * (1.0 - ks) / (d * d) * select(select(1.0, 1.0 / 3.0, P.card > 0.5), headDif(f), mics[2u * mi].w > 5.0); }   // diffuse share: an ear the head's, a cardioid a third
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
    // (the adapter's own buffer limits, not WebGPU's 128 MB default: a room with every wall on traces many paths)
    const dev = (GPU.dev = await ad.requestDevice({
      requiredLimits: {
        maxStorageBufferBindingSize: ad.limits.maxStorageBufferBindingSize,
        maxBufferSize: ad.limits.maxBufferSize,
      },
    }));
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
  const zs = [];
  const tabs = ['floor', 'ceil', 'wall', 'left', 'right', 'front'].map((sf) => {
    const z = zOf(surfAlpha(rm, sf, f)),
      t = new Float64Array(RNB * RNP);
    zs.push(z);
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
  tabs.z = zs; // (each surface's impedance, for a single bounce as a spherical wave: bounceQ)
  return tabs;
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
  if (!isFinite(T.r) || !isFinite(T.i)) T = { r: 0, i: 0 }; // (a long way through: nothing gets out, and the sums overflow)
  const x = (((bx.face || 600) / 1000) * f) / HC.AIR.c,
    sh = (x * x) / (1 + x * x);
  return { r: 1 + (T.r - 1) * sh, i: T.i * sh };
}
/** start (or join) the GPU job for this geo over freqs; 'ready' when it's cached, 'pending' while it runs (cb runs after),
 *  'cpu' when there's no GPU to use */
function gpuRoom(geo, freqs, cb, ptsIn) {
  if (!room) return 'cpu';
  if (!gpuWanted()) return cpuRoom(geo, freqs, cb, ptsIn);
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
      GPU.last = `${freqs.length} frequencies${res.nP > 1 ? ` × ${res.nP} mic points` : ''}${res.nO > 1 ? ` × ${res.nO} bounce counts` : ''} in ${res.ms.toFixed(0)} ms`;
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
/** the room on the CPU, as a job run a slice at a time between frames, so the app stays usable while it works: its
 *  answers go in the same cache as the GPU's (TCACHE), and cb runs when they're in. Its progress shows beside the
 *  processor switch once it's taken over a second. A newer request of the same kind (the main curves, or another job's
 *  frequencies) drops the older ones not yet done: they were for settings since changed. */
const CJOBS = [];
function cpuRoom(geo, freqs, cb, ptsIn) {
  const pts = ptsIn || micPts() || [null],
    key = tKey(geo),
    L = TCACHE.get(key),
    pks = pts.map(ptKey);
  if (L && L.some((e) => freqs.every((f) => e.fIndex.has(f)) && pks.every((k) => e.pIndex.has(k)))) return 'ready';
  const jk = key + '|' + freqs.length + ':' + freqs[0] + ':' + freqs[freqs.length - 1] + '|' + pks.join(';'),
    own = freqs === FREQS ? 'main' : 'other';
  let J = CJOBS.find((j) => j.jk === jk);
  if (J) {
    J.g = gen;
    if (!J.cbs.includes(cb)) J.cbs.push(cb);
    return 'pending';
  }
  for (let q = CJOBS.length - 1; q >= 0; q--) if (CJOBS[q].own === own && CJOBS[q].g < gen) CJOBS.splice(q, 1);
  // each point once, every bounce count of it in the same pass over its paths (as micPAll groups them)
  const groups = [];
  for (let q = 0; q < pts.length;) {
    let q2 = q + 1;
    const p = pts[q],
      sk = p ? sKey(p) : '';
    while (p && q2 < pts.length && pts[q2] && sKey(pts[q2]) === sk) q2++;
    groups.push([q, q2]);
    q = q2;
  }
  const nR = geo.length,
    nF = freqs.length;
  J = {
    jk,
    key,
    own,
    g: gen,
    cbs: [cb],
    geo,
    freqs,
    pts,
    pks,
    groups,
    data: new Float32Array(pts.length * nR * nF * 4),
    i: 0, // the next (frequency, point group) step
    n: nF * groups.length,
    t0: performance.now(),
  };
  CJOBS.push(J);
  cpuTick();
  return 'pending';
}
let cpuTicking = false;
function cpuTick() {
  if (cpuTicking) return;
  cpuTicking = true;
  setTimeout(() => {
    cpuTicking = false;
    if (gpuWanted()) CJOBS.length = 0; // (switched to the GPU: it does the room from here)
    const J = CJOBS[CJOBS.length - 1]; // the newest first
    if (!J) return cpuNote();
    const t = performance.now(),
      { geo, freqs, pts, groups, data } = J,
      nR = geo.length,
      nF = freqs.length;
    // (about 40 ms of work, then the browser gets its turn)
    while (J.i < J.n && performance.now() - t < 40) {
      const fi = Math.floor(J.i / groups.length),
        [q, q2] = groups[J.i % groups.length],
        f = freqs[fi],
        p = pts[q];
      const ords = pts.slice(q, q2).map((x) => (x && x.o) || maxOrder()),
        top = Math.max(...ords),
        pt = p
          ? { x: p.x, y: p.y, z: p.z, an: p.an, el: p.el, fw: p.fw, sg: p.sg, o: top, k: sKey(p) + '|' + top }
          : null,
        R = roomT(geo, f, pt, ords, null, true);
      for (let j = 0; j < ords.length; j++)
        for (let r = 0; r < nR; r++) {
          const o = (((q + j) * nR + r) * nF + fi) * 4,
            tt = R.T[r];
          if (tt) {
            data[o] = tt[3 * j];
            data[o + 1] = tt[3 * j + 1];
            data[o + 2] = tt[3 * j + 2];
          } else data[o] = 1; // (straight to the mic)
        }
      J.i++;
    }
    if (J.i >= J.n) {
      CJOBS.splice(CJOBS.indexOf(J), 1);
      if (TCACHE.size > 12) TCACHE.delete(TCACHE.keys().next().value);
      const arr = TCACHE.get(J.key) || [];
      arr.push({
        data,
        nF,
        nR,
        fIndex: new Map(freqs.map((f, i) => [f, i])),
        pIndex: new Map(J.pks.map((k, i) => [k, i])),
      });
      TCACHE.set(J.key, arr);
      if (J.own === 'main')
        GPU.cpuLast = `${nF} frequencies${pts.length > 1 ? ` × ${pts.length} mic points` : ''} in ${(performance.now() - J.t0).toFixed(0)} ms`; // (from starting to its answer, the app's turns between slices in)
      J.cbs.forEach((f) => {
        try {
          f();
        } catch (e) {
          console.warn(e);
        }
      });
    }
    cpuNote();
    if (CJOBS.length) cpuTick();
  }, 0);
}
/** the processor's note: the room job's progress once it's taken over a second, else how long the last one took */
function cpuNote() {
  const el = $('micProcNote');
  if (!el) return;
  const J = CJOBS.find((j) => j.own === 'main') || CJOBS[0];
  el.textContent =
    J && performance.now() - J.t0 > 1000
      ? `Room ${Math.floor((100 * J.i) / J.n)}%`
      : GPU.ok && UI.gpu !== false
        ? GPU.last || ''
        : GPU.cpuLast || '';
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
    ['floor', 'ceil', 'wall', 'left', 'right', 'front'].forEach((sf, s) => {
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
  const t0 = performance.now(); // (its own time: the tracing, the GPU's passes, reading the answer back)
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
    const r0 = Math.hypot(mc.x - mc.ax, mc.y - mc.ay, micZRel()) / 1000;
    // sources: every copy of every radiator; each traces nx x ny x nz mirror images (the same set micImgs walks)
    const nyI = rm.floor && rm.ceil ? 4 * N + 2 : rm.floor || rm.ceil ? 2 : 1,
      nzI = rm.left && rm.right ? 4 * N + 2 : rm.left || rm.right ? 2 : 1,
      nxI = rm.wall && rm.front ? 4 * N + 2 : rm.wall || rm.front ? 2 : 1;
    // (each chain's images' bounce counts, as chainItem in the shader lays them out; only the combinations within the
    // bounce count are traced: with every wall on, about an eighth of them)
    const counts = (n) => {
      if (n === 1) return [0];
      if (n === 2) return [0, 1];
      const out = [0];
      for (let i = 1; i < n; i++) {
        if (i <= 2 * N) {
          const j = i - 1,
            k = j >= N ? j - N + 1 : j - N;
          out.push(2 * Math.abs(k));
        } else if (i <= 3 * N) out.push(2 * (i - 2 * N) - 1);
        else out.push(2 * Math.abs(i - 3 * N - 1 - N) + 1);
      }
      return out;
    };
    const cX = counts(nxI),
      cY = counts(nyI),
      cZ = counts(nzI),
      cmb = [];
    cX.forEach((a, ix) =>
      cY.forEach((b, iy) => cZ.forEach((c, iz) => a + b + c <= order && cmb.push(ix | (iy << 10) | (iz << 20)))),
    );
    const combos = Uint32Array.from(cmb),
      per = combos.length;
    const cps = (geo.copies || [0]).map((v) => v + (geo.zc || 0)),
      srcL = [],
      radL = [];
    let nRec = 0;
    // a room with turned walls: the CPU traces the paths exactly (micImgs, once per mic point: they don't depend on
    // the frequency) and they go to the GPU as records, its trace pass skipped; the sum pass does the rest as for any room
    const rot = !!rm.rotated,
      ptOf = (p) => (p ? { x: p.x, y: p.y, z: p.z, an: p.an, el: p.el, fw: p.fw, sg: p.sg, o: order } : null),
      rotL = [];
    if (rot) {
      // (each point traced once, kept here for the records; a slice at a time, so the app stays usable)
      let t = performance.now();
      for (const p of upts) {
        rotL.push(micImgs(geo, ptOf(p)));
        if (performance.now() - t > 40) {
          await new Promise((r) => setTimeout(r, 0));
          t = performance.now();
        }
      }
    }
    const rotN = rot ? geo.map((g, i) => (g ? Math.max(1, ...rotL.map((L) => (L[i] || []).length)) : 0)) : null;
    for (let i = 0; i < nR; i++) {
      const g = geo[i],
        start = nRec;
      if (rot) {
        nRec += rotN[i];
        radL.push([start, rotN[i], g && g.S ? Math.sqrt(g.S / Math.PI) : 0, g && g.hz, g && g.br]);
        continue;
      }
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
      sb = new ArrayBuffer((nSrc * 16 + combos.length) * 4), // (the sources, then the images traced)
      sF = new Float32Array(sb),
      sU = new Uint32Array(sb);
    srcL.forEach((v, s) => {
      const o = s * 16;
      for (let k = 0; k < 6; k++) sF[o + k] = v[k];
      sU[o + 6] = v[6];
      sU[o + 7] = v[7];
      sU[o + 8] = nSrc * 16; // (where the images traced start in this buffer)
      sU[o + 9] = combos.length;
      sU[o + 10] = nzI;
      sF[o + 11] = v[8];
      sF[o + 12] = v[9];
      sF[o + 13] = v[10];
    }); // 11-13: a horn's narrow axis
    sU.set(combos, nSrc * 16);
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
      buf(PIST32 || (PIST32 = Float32Array.from([...PIST, ...HEAD.mag, ...HEAD.dif, ...PINNA.co, ...GW]))),
    ]; // the piston's pattern, then the head's and outer ear's tables
    // as many mic points per pass as the traced paths fit in (about 100 MB of them)
    const perMic = nRec * GPU_RS * 4,
      perOut = nO * nR * nF * 16,
      step = Math.max(1, Math.min(mics.length, Math.floor(1e8 / perMic), Math.floor(1e8 / perOut))),
      data = new Float32Array(mics.length * nO * nR * nF * 4);
    for (let m0 = 0; m0 < mics.length; m0 += step) {
      const ms = mics.slice(m0, m0 + step),
        nM = ms.length;
      const par = new ArrayBuffer(144),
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
        (rm.wall ? 1 : 0) |
          (rm.floor ? 2 : 0) |
          (rm.ceil ? 4 : 0) |
          (rm.left ? 8 : 0) |
          (rm.right ? 16 : 0) |
          (rm.front ? 32 : 0),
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
        rm.Lr || 6096,
        TEST.scat0 ? 1 : 0, // (p1: the exact image-source checks, no air absorption)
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
      const recs = dev.createBuffer({ size: nM * perMic, usage: U.STORAGE | U.COPY_DST });
      if (rot) dev.queue.writeBuffer(recs, 0, rotRecs(geo, rotL.slice(m0, m0 + nM), rotN, nRec));
      const out = dev.createBuffer({ size: outSize, usage: U.STORAGE | U.COPY_SRC }),
        read = dev.createBuffer({ size: outSize, usage: U.MAP_READ | U.COPY_DST });
      const own = [buf(par, U.UNIFORM), recs, out, buf(mA)];
      const bufs = [own[0], ...common, recs, out, own[3]];
      const bg = dev.createBindGroup({
        layout: GPU.bgl,
        entries: bufs.map((b, i) => ({ binding: i, resource: { buffer: b } })),
      });
      const enc = dev.createCommandEncoder();
      let pass;
      if (!rot) {
        pass = enc.beginComputePass();
        pass.setPipeline(GPU.trace);
        pass.setBindGroup(0, bg);
        pass.dispatchWorkgroups(Math.ceil(per / 64), nSrc, nM);
        pass.end();
      }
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
    return { data, keys, nP: upts.length, nO, ms: performance.now() - t0 };
  } catch (e) {
    console.warn('GPU room', e);
    GPU.err = String((e && e.message) || e);
    return null;
  }
}
/** a turned room's paths (micImgs at each mic point: Ls) as the GPU's records: per point, each radiator's paths
 *  from its start (rotN: how many places each radiator has; the rest marked empty) */
function rotRecs(geo, Ls, rotN, nRec) {
  const buf = new ArrayBuffer(Ls.length * nRec * GPU_RS * 4),
    U = new Uint32Array(buf),
    F = new Float32Array(buf),
    SLOT = [2, 3, 4, 5, 6, 7, 8, 9, 56];
  Ls.forEach((L, m) => {
    let start = 0;
    geo.forEach((g, i) => {
      (L[i] || []).forEach((im, j) => {
        const o = (m * nRec + start + j) * GPU_RS,
          bb = im.bb || [],
          ph = (im.ph || []).slice(0, GPU_MAXPH),
          blk = (im.blk || []).slice(0, GPU_MAXB);
        F[o] = im.d;
        F[o + 1] = im.ct;
        F[o + 55] = im.cv || 0;
        F[o + 54] =
          im.hc != null
            ? im.hf != null
              ? 3 + pinQ(im.hc, PIN_N[0]) + 1023 * pinQ(im.hf, PIN_N[1]) + 129921 * pinQ(im.hu, PIN_N[2])
              : -11 - im.hc
            : im.mg != null
              ? im.mg
              : 1; // (an ear: packed as the GPU's trace packs it; a cardioid: its gain; omni: 1)
        const nbb = Math.min(bb.length, 2 * SLOT.length);
        for (let q = 0; q < nbb; q++) U[o + SLOT[q >> 1]] |= (bb[q][0] | (bb[q][1] << 3)) << ((q & 1) * 16);
        U[o + 10] = nbb + ph.length;
        U[o + 11] = ph.length;
        ph.forEach((v, q) => {
          U[o + 14 + q] = v;
        });
        U[o + 12] = blk.length;
        blk.forEach((b, q) => {
          U[o + 14 + GPU_MAXPH + q] = b.j;
          F[o + 14 + GPU_MAXPH + GPU_MAXB + q] = b.L;
        });
        U[o + 13] = 2;
      });
      start += rotN[i];
    });
  });
  return buf;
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
function roomLen(mm, dp = 2) {
  if (!isIn()) return (mm / 1000).toFixed(dp);
  // (to the inch: short enough for its box)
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
  const sg = s.startsWith('-') ? -1 : 1; // (-0'6" is behind too)
  if (m) return sg * (Math.abs(+m[1]) * 304.8 + (m[2] ? +m[2] * 25.4 : 0));
  if (/^-?\d+(?:\.\d+)?$/.test(s)) {
    if (!isIn()) return +s * 1000;
    m = s.match(/^(-?\d+)(?:\.(\d{1,2}))?$/); // feet, and after the point inches (0 to 11)
    if (m && (!m[2] || +m[2] <= 11)) return sg * (Math.abs(+m[1]) * 304.8 + (m[2] ? +m[2] * 25.4 : 0));
    return +s * 304.8;
  }
  return parseL(s);
}
/** the front of the cabinet closest to the mic (the side view's x): where Z Position is 0 */
/** how far the mic (its X, Y and Z Position; Spatial average: the middle of its box, where the mic sits) is from the
 *  middle of the cabinet picked: the copy picked on its own, else the middle of its copies (mm) */
function micToSelected() {
  const mc = proj.mic,
    b = boxOf(design);
  if (!mc || !b) return 0;
  const P = placesOf(design),
    pk = pickedPlace(design),
    Q = pk != null ? [P[pk]] : P,
    avg = (k) => Q.reduce((a, q) => a + (+q[k] || 0), 0) / Math.max(1, Q.length);
  const c = [(b.x0 + b.x1) / 2 + avg('x'), (b.y0 + b.y1) / 2 + avg('y'), cabZ(design) + avg('z')];
  return Math.hypot(mc.x - c[0], mc.y - c[1], micZAbs() - c[2]);
}
function micFrontX() {
  return room ? ((room.side || 1) > 0 ? room.x0 : room.x1) : 0;
}
/** how far behind that front the back wall stands (mm, 0 without a room) */
function micWallLw() {
  return room ? Math.max(0, (room.side || 1) * (room.xw - micFrontX())) : 0;
}
function micBarHtml() {
  const mc = proj.mic || {},
    on = micOn(),
    dist = on ? micToSelected() / 1000 : 0;
  return `<div class="tunebar" data-bar="mic"><span class="tunettl">Mic</span>
      <label class="row" title="On: SPL is what one microphone hears, every mouth, port and open cone at its real distance and arrival time (shared by all cabinets). Off: Hornresp's 1 m power response, everything summed at one point."><input type="checkbox" id="micOn" ${on || mc.on !== false ? 'checked' : ''}> SPL at Mic</label>
      ${
        on
          ? `<span class="note" title="From the mic (X, Y, Z Position; Spatial average: the middle of its box) to the middle of the cabinet picked (the copy picked, else its copies together)"><b>${isIn() ? roomLen(dist * 1000) : dist.toFixed(2) + ' m'}</b> from selected</span>
      <span class="surf line"><span>Acoustics Calculation Processor</span><span class="micseg" id="micProc">${(() => {
        // (which processor sums the room: the graphics card, every path at every frequency at once, or the CPU)
        // (GPU unless picked off, or none here; while the browser is still being asked, GPU)
        const g = GPU.ok !== false && UI.gpu !== false;
        return `<button class="${g ? '' : 'on'}" data-proc="cpu" title="Sum the room on the CPU (Spatial average: as many points as fit about 10 s, 8 to 50)">CPU</button><button class="${g ? 'on' : ''}" data-proc="gpu" ${GPU.ok ? '' : 'disabled'} title="${GPU.ok ? 'Sum the room on the graphics card (WebGPU): every path at every frequency at once' : 'No WebGPU in this browser' + (GPU.err ? ' (' + esc(GPU.err) + ')' : '')}">GPU</button>`;
      })()}</span><span class="note" id="micProcNote" title="How long the processor took to work out the room for the whole curve (ms: thousandths of a second); while the CPU works, how far it's got">${GPU.ok && UI.gpu !== false ? GPU.last || '' : GPU.cpuLast || ''}</span></span>
      <span class="surf line"><span>Mic Type</span><span class="micseg">${(() => {
        const m = micMode(),
          volOk = room && room.floor;
        return MIC_MODES.map(
          ([k, v, tip]) =>
            `<button class="${m === k ? 'on' : ''}" data-mode="${k}" title="${tip}${k === 'volume' && !volOk ? ' (no room yet)' : ''}" ${k === 'volume' && !volOk ? 'disabled' : ''} aria-label="${v}">${v}</button>`,
        ).join('');
      })()}</span>${micMode() === 'dance' ? (danceOn() ? npcPoseHtml(micNpc()) : `<span class="note">No NPC: listens like omni.</span>${npcAddDel()}`) : ''}</span>
      ${
        // the mic's place and turn: the same for Omni, Cardioid and the Binaural Mic (it stands, sits or dances where the
        // mic is, facing its way), so picking another type keeps them; Spatial average has its box in their place
        volOn()
          ? (() => {
              // (sideways from the room's centre, as the volume keeps it)
              const v = mc.vol,
                sz = cabZ(subCab()),
                zlo = room.left ? -room.Wr / 2 + 50 : -5000,
                zhi = room.right ? room.Wr / 2 - 50 : 5000,
                dhi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(v.d[1])),
                hhi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(v.h[1]));
              // (Z: out from the front of the closest cabinet; the volume keeps it from the back wall, Lw further)
              const Lw = micWallLw();
              return `<div class="roomsl" title="X: sideways from the room's centre: from, to (+ toward the right-hand wall as you face the speakers from the mic).">${rangeRow('volZ', 'X Position', v.z[0], v.z[1], Math.ceil(zlo), Math.floor(zhi), snapMode().step)}</div>
          <div class="roomsl" title="Y: above the floor: from, to (seated ears are about 3.5–4 ft, standing about 5–5.5 ft).">${rangeRow('volH', 'Y Position', v.h[0], v.h[1], 0, hhi, snapMode().step)}</div>
          <div class="roomsl" title="Z: out from the front of the closest cabinet (0) toward the listening side; behind it (negative) as far as the back wall, with the back wall on: from, to.">${rangeRow('volD', 'Z Position', v.d[0] - Lw, v.d[1] - Lw, room.wall ? Math.floor(-Lw) : 0, Math.ceil(dhi - Lw), snapMode().step)}</div>
          <div class="roomsl" title="How many mic points the average is taken over: a multiplier on 9 across x 9 deep x 3 high (243), keeping that shape. More points: a smoother, more representative average, and more work for the GPU (the time shows next to the GPU switch). The CPU uses as many points as fit about 10 s of work (8 to 50), spread evenly through the box.">${(() => {
            const mi = Math.max(0, VOL_MULTS.indexOf(+v.mult || 1)),
              g = volGrid(VOL_MULTS[mi]),
              lbl = (m) => (m < 1 ? '×1/' + 1 / m : '×' + m);
            return `<div class="sl volmult"><label for="volMult">Sample density</label><div class="rw"><input type="range" id="volMult" min="0" max="${VOL_MULTS.length - 1}" step="1" value="${mi}"></div><span class="note" id="volMultV">${lbl(VOL_MULTS[mi])} · ${g[0] * g[1] * g[2]} points (${g.join(' × ')})</span></div>`;
          })()}</div>`;
            })()
          : `      <div class="roomsl" title="Sideways from the room's centre: + toward the right-hand wall as you face the speakers from the mic.">${(() => {
              // (from the room's centre)
              const sz = cabZ(subCab()),
                lo = room && room.left ? -room.Wr / 2 + 50 : -5000,
                hi = room && room.right ? room.Wr / 2 - 50 : 5000,
                z = Math.max(lo, Math.min(hi, micZAbs()));
              return sliderRow('micZ', 'X Position', z, Math.ceil(lo), Math.floor(hi), snapMode().step);
            })()}</div>
      ${
        room && room.floor
          ? (() => {
              const hv = Math.max(0, mc.y - room.yf),
                hi = room.ceil ? Math.floor(room.H) : Math.max(3048, Math.ceil(hv));
              // (NPC: their standing ears, 5 to 7 ft; the NPCs scaled to it)
              // (a dancer: its own Height in place of Y; the head standing still: Y is its ears' height)
              // (a dancer: Y is its height, 4 to 7 ft, the model scaled to it)
              return danceOn() && (micNpc() || {}).kind === 'dance'
                ? `<div class="roomsl" title="The dancer's height, 4 to 7 ft: the model is scaled to it (its ears go up and down with it)">${sliderRow('npcHt', 'Y Position', npcHeight(micNpc()), NPC_HT[0], NPC_HT[1], snapMode().step)}</div>`
                : `<div class="roomsl" title="Above the floor: seated ears are about 3.5–4 ft, standing about 5–5.5 ft (the same as dragging the mic up or down).">${npcSitting() ? sliderRow('micH', 'Y Position', clamp(hv, NPC_SIT_Y[0], NPC_SIT_Y[1]), NPC_SIT_Y[0], NPC_SIT_Y[1], snapMode().step) : sliderRow('micH', 'Y Position', Math.min(hv, hi), 0, hi, snapMode().step)}</div>`;
            })()
          : ''
      }
      ${
        room
          ? (() => {
              // Z: out from the front of the closest cabinet (0) toward the listening side; behind it (negative) only
              // with a back wall, as far as the wall
              const into = -(room.side || 1),
                front = micFrontX(),
                zv = into * (mc.x - front),
                lo = room.wall ? -micWallLw() : 0,
                hi = Math.max(6096, Math.ceil((room.L || 0) + 1524), Math.ceil(zv));
              return `<div class="roomsl" title="Z: out from the front of the closest cabinet (0) toward the listening side; behind it (negative) as far as the back wall, with the back wall on (the same as dragging the mic left or right in the drawing).">${sliderRow('micD', 'Z Position', clamp(zv, lo, hi), Math.floor(lo), hi, snapMode().step)}</div>`;
            })()
          : ''
      }
` +
            `<div class="roomsl" title="Turns the cardioid (or the Binaural Mic's head) about the vertical: 0 points it level and straight at the back wall wherever the mic is, + toward the right-hand wall as you face the speakers, ±180 straight away from it.">${(() => {
              const pn = Math.max(-180, Math.min(180, Math.round(+proj.mic.pan || 0)));
              return `<div class="sl volmult"><label for="micPan">Mic pan</label><div class="rw"><input type="range" id="micPan" min="-180" max="180" step="1" value="${pn}"></div><span style="display:inline-flex;align-items:center;gap:3px;white-space:nowrap"><input class="num" type="text" inputmode="decimal" data-deg="1" id="micPanT" value="${pn}" style="width:3.6em"><span class="u">°</span><button id="micSweet" title="Put the mic where it makes an equilateral triangle with the two cabinets nearest the back corners, facing the middle between them (its height kept)">Sweet-Spot</button></span></div>`;
            })()}</div>`
      }
      <div class="roomsl" title="(Every pickup.) The most reflections any one path to the mic takes (each off a wall, the floor, the ceiling or a panel); 0 is the direct sound only. More is more complete and slower (Dancing sim: about 0.7 s a cabinet at 10, 2 s at 20). In a closed-in room the bass is still settling: two more bounces change 20-100 Hz by about 1.6 dB at 10, 0.9 dB at 14 and 0.4 dB at 20; above 500 Hz it has settled by 10."><div class="sl volmult"><label for="micBnc">Bounces</label><div class="rw"><input type="range" id="micBnc" min="0" max="${room && room.rotated ? rotMaxB() : BNC_MAX}" step="1" value="${maxOrder()}"></div><input class="num" type="text" inputmode="numeric" data-int="1" data-min="0" data-max="${room && room.rotated ? rotMaxB() : BNC_MAX}" id="micBncT" value="${maxOrder()}" style="width:3.2em"></div></div>

`
          : ''
      }</div>`;
}
/** the Room sub-tab: the floor, back wall, ceiling and side walls, what they're made of, the room's size and its
 *  scattering (with the mic on: what it hears) */
function roomBarHtml() {
  const mc = proj.mic || {};
  if (!micOn()) return '';
  const M = mc.mat || {},
    matSel = (k, def) =>
      `<select class="matsel" data-mat="${k}" title="What this surface is made of: sets how much it absorbs at each frequency">${Object.entries(
        MATERIALS,
      )
        .map(
          ([m, X]) =>
            `<option value="${m}" ${(M[k] || def) === m ? 'selected' : ''} title="${X.tip}">${X.name}</option>`,
        )
        .join('')}</select>`,
    // the room's six surfaces: the floor always, the rest each on its own; under each, what it's made of
    S = [
      [
        'floor',
        null,
        'Floor',
        'hardwood',
        'The floor under the lowest cabinet: always there (every source gets a mirror image below it)',
      ],
      [
        'ceil',
        'micCeil',
        'Ceiling',
        'sheetrock',
        'A ceiling at the room height above the floor (you can also drag it in the drawing). With the floor it makes a chain of reflections; the floor-to-ceiling mode is at 172 / height in m (Hz).',
      ],
      [
        'wall',
        'micWall',
        'Back wall',
        'sheetrock',
        'A wall behind the cabinets (the side away from the mic), its distance behind the closest cabinet below. You can also drag it in the drawing.',
      ],
      [
        'left',
        'micLeft',
        'Left wall',
        'sheetrock',
        'The wall on the left as you face the speakers from the mic, half the room width from the room’s centre',
      ],
      [
        'right',
        'micRight',
        'Right wall',
        'sheetrock',
        'The wall on the right as you face the speakers from the mic, half the room width from the room’s centre',
      ],
      [
        'front',
        'micFront',
        'Front wall',
        'sheetrock',
        'A wall facing the back wall, behind the listener: the room length from the back wall (never nearer than the furthest object). With the back wall it makes a chain of reflections along the room.',
      ],
    ],
    on = { ceil: mc.ceil, wall: mc.wall, left: mc.left, right: mc.right, front: mc.front };
  return `<div class="tunebar" data-bar="room"><span class="tunettl">Room</span>
      <div class="roomgrid">${S.map(([k, id, name, , tip]) => `<label class="row" title="${esc(tip)}">${id ? `<input type="checkbox" id="${id}" ${on[k] ? 'checked' : ''}> ` : ''}${name}</label>`).join('')}${S.map(([k, , , def]) => matSel(k, def)).join('')}${S.map(
        ([k]) =>
          k === 'floor'
            ? '<span></span>'
            : `<label class="row" title="${
                k === 'ceil'
                  ? 'Turn: about the room’s width, along its back edge (+ rises toward the front)'
                  : k === 'left' || k === 'right'
                    ? 'Turn: about the vertical, at its corner with the back wall (+ opens the room out toward the front)'
                    : 'Turn: about the vertical, at its middle (+ the right-hand end, as you face the speakers from the mic, away from the room)'
              }. Turned walls are traced exactly (up to 8 bounces with the GPU summing, 4 on the CPU alone)"><input type="text" class="num" data-deg="1" data-rot="${k}" style="width:3.6em" value="${+(+((mc.rot || {})[k] || 0)).toFixed(1)}">°</label>`,
      ).join('')}</div>
      <div class="roomsl" title="How much the room scatters sound instead of mirroring it (furniture, doors, trim, uneven walls, people): each bounce sends that share off in all directions, more at higher frequencies (it reaches this share at the top), and it comes back as a smooth, random background that fills the deepest dips and softens the combing. Bare walls about 10 %, a furnished room 30 %, a cluttered one 50 %."><div class="sl volmult"><label for="micScatR">Scattering</label><div class="rw"><input type="range" id="micScatR" min="0" max="100" step="1" value="${Math.round(scatTop() * 100)}"></div><span style="display:flex;align-items:center;gap:4px"><input class="num" type="text" inputmode="numeric" data-int="1" data-min="0" data-max="100" id="micScatT" value="${Math.round(scatTop() * 100)}" style="width:3.2em"><span class="u">%</span></span></div></div>
      ${room ? `<div class="roomsl" title="Back wall to front wall: how long the side walls, ceiling and floor run, with or without the front wall (never shorter than the furthest object)">${sliderRow('micRL', 'Room length', room.Lr, Math.ceil((room.deep || 0) + 100), Math.max(20000, Math.ceil(room.Lr)), snapMode().step)}</div>` : ''}
      ${room ? `<div class="roomsl" title="Wall to wall across: where the side walls are when they're on, and how wide the back wall, front wall and ceiling are either way">${sliderRow('micRW', 'Room width', room.Wr, Math.ceil(room.cabW + 50), 15000, snapMode().step)}</div>` : ''}
      <div class="roomsl" title="The room's height: where the ceiling is when it's on, and how high the walls go either way">${sliderRow('micRH', 'Room height', mc.ceilH || 3657.6, 1800, 9000, snapMode().step)}</div>
</div>`;
}
/** the back wall's gap behind the closest cabinet (it places the room: System tab -> Position) */
function backGapHtml() {
  const mc = proj.mic || {};
  return `<div class="posrow"><label class="row" title="How far the back wall stands behind the furthest-back cabinet (and so where the room is): feet and inches (2'6&quot;), or metres in metric. You can also drag the wall in the drawing.">Back wall <input type="text" id="micGap" class="num" data-ftin="1" style="width:4.5em" value="${esc(roomLen(room ? room.gap : mc.gap || 0))}"> behind closest cabinet</label></div>`;
}
/** a note when Design -> Radiation space doesn't match the room's loading ('' when it does) */
function radSpaceNote() {
  const mc = proj.mic || {},
    want = mc.floor && mc.wall ? 2 : mc.floor || mc.wall ? 1 : 0.5,
    sp = design.space || 1;
  return sp !== want
    ? `<span class="note warn" title="Design → Radiation space sets how the room loads the driver (its radiation impedance); the mic adds the reflections themselves.">Radiation space is ${{ 0.5: '4π', 1: '2π', 2: '1π', 4: '½π' }[sp] || sp}: ${{ 0.5: '4π free space', 1: '2π on the floor', 2: '1π floor + wall' }[want]} matches this room's loading.</span>`
    : '';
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
      refreshLegend(); // (the graph's copy of this box follows)
      draw();
    };
  if ($('micReset'))
    $('micReset').onclick = () => {
      proj.mic.auto = true;
      proj.mic.z = cabZ(subCab()); // (in front of the sub)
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
      roomUpdate();
      simulate();
      saveProject();
      refreshLegend();
      draw();
    };
  document.querySelectorAll('#sideScroll select.matsel').forEach((el) => {
    el.onchange = () => {
      proj.mic.mat = Object.assign(
        {
          floor: 'hardwood',
          ceil: 'sheetrock',
          wall: 'sheetrock',
          left: 'sheetrock',
          right: 'sheetrock',
          front: 'sheetrock',
        },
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
      t = $('micPanT'),
      show = () => {
        if (t) t.value = +r.value;
      };
    // (typed: any angle, -180 to 180)
    if (t)
      t.onchange = () => {
        let v = parseFloat(t.value);
        if (!isFinite(v)) return show();
        v = ((((v + 180) % 360) + 360) % 360) - 180;
        proj.mic.pan = Math.round(v * 10) / 10;
        r.value = proj.mic.pan;
        simulate();
        saveProject();
        draw();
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
  if ($('micSweet'))
    $('micSweet').onclick = () => {
      if (!micSweetSpot()) return flash('Sweet-Spot needs two cabinets (or copies) to make the triangle with.');
      roomUpdate();
      simulate();
      saveProject();
      refreshLegend();
      draw();
    };
  if ($('micBnc')) {
    // the bounces: show the number while dragging, work it out on release
    const r = $('micBnc');
    r.onpointerdown = () => {
      roomHold = true;
    };
    r.oninput = () => {
      if ($('micBncT')) $('micBncT').value = r.value;
    };
    r.onchange = () => {
      roomHold = false;
      proj.mic.bounces = +r.value;
      simulate();
      saveProject();
      draw();
    };
    // (typed, or dragged a bounce at a time with the middle button: a whole number, 0 to the slider's top)
    const t = $('micBncT');
    if (t)
      t.onchange = () => {
        const v = Math.round(parseFloat(t.value));
        if (isFinite(v)) {
          proj.mic.bounces = Math.max(0, Math.min(+r.max, v));
          r.value = proj.mic.bounces;
          simulate();
          saveProject();
          draw();
        }
        t.value = r.value;
      };
  }
  document.querySelectorAll('#micProc button[data-proc]').forEach(
    (b) =>
      (b.onclick = () => {
        UI.gpu = b.dataset.proc === 'gpu';
        saveUI();
        simulate();
        refreshLegend();
      }),
  );
  // Scattering (%): the slider and its box, typed or dragged a percent at a time with the middle button
  const scR = $('micScatR'),
    scT = $('micScatT'),
    scSet = (v) => {
      const p = Math.max(0, Math.min(100, Math.round(v)));
      if (!isFinite(p)) return;
      proj.mic.scat = p / 100;
      if (scR) scR.value = p;
      if (scT) scT.value = p;
      simulate();
      saveProject();
      draw();
    };
  if (scR) {
    scR.oninput = () => {
      if (scT) scT.value = scR.value;
    };
    scR.onchange = () => scSet(+scR.value);
  }
  if (scT) scT.onchange = () => scSet(parseFloat(scT.value));
  // each surface's turn (degrees)
  document.querySelectorAll('#sideScroll [data-rot]').forEach((el) => {
    el.onchange = () => {
      const v = parseFloat(el.value);
      if (!isFinite(v) || Math.abs(v) > 45) return refreshLegend();
      proj.mic.rot = Object.assign({}, proj.mic.rot || {}, { [el.dataset.rot]: Math.round(v * 10) / 10 });
      roomUpdate();
      simulate();
      saveProject();
      refreshLegend();
      draw();
    };
  });
  // the walls, each on its own (the panel redrawn: their sizes show under the grid while they're on)
  for (const [id, key] of [
    ['micLeft', 'left'],
    ['micRight', 'right'],
    ['micFront', 'front'],
  ])
    if ($(id))
      $(id).onchange = (e) => {
        proj.mic[key] = e.target.checked;
        roomUpdate();
        simulate();
        saveProject();
        refreshLegend();
        draw();
      };
  for (const [id, key] of [
    ['micRW', 'roomW'],
    ['micRH', 'ceilH'],
    ['micRL', 'roomL'],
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
        // Z: out from the front of the closest cabinet; behind it only with a back wall, as far as the wall
        const z = Math.max(room.wall ? -micWallLw() : 0, v);
        proj.mic.x = micFrontX() - (room.side || 1) * z;
        proj.mic.auto = false;
      } else if (key === 'h' && room) {
        proj.mic.y = room.yf + Math.max(0, v);
        proj.mic.auto = false;
        npcEarClamp();
      } // above the floor
      else if (key === 'off') design.off = v;
      else proj.mic[key] = v; // the off-centre slider belongs to the cabinet on screen
      roomUpdate();
      if (key === 'roomW' && $('posOff')) {
        const [lo, hi] = cabZRange(design, room.Wr);
        const b = offBase(design) - rowMid(design); // (X All: the copies' middle)
        $('posOff').min = Math.ceil(lo - b);
        $('posOff').max = Math.floor(hi - b);
      }
    };
    r.onpointerdown = () => {
      roomHold = true;
    };
    // room sizes read in feet and inches (13'6") or in metres to a tenth (4.1 m)
    if (t) {
      delete t.dataset.len;
      t.dataset.ftin = 1; // (ft'in" or metres: the middle button moves it an inch or a centimetre at a time)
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
    // (ft'in" or metres, as the mic's own place; the middle button moves them an inch or a centimetre at a time)
    for (const t of [At, Bt])
      if (t) {
        delete t.dataset.len;
        t.dataset.ftin = 1;
        t.value = roomLen(+(t === At ? A : B).value);
      }
    const u = At && At.parentElement.querySelector('.u');
    if (u) u.textContent = isIn() ? '' : 'm';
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
      // (Z: shown from the front of the closest cabinet, kept from the back wall)
      const off = key === 'd' ? micWallLw() : 0;
      proj.mic.vol[key] = [lo + off, hi + off];
      volCentre();
      roomUpdate();
      A.value = lo;
      B.value = hi;
      if (At) At.value = roomLen(lo);
      if (Bt) Bt.value = roomLen(hi);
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
        const v = parseRoomLen(At.value);
        if (isFinite(v)) set(v, +B.value);
        simulate();
        saveProject();
        draw();
      };
    if (Bt)
      Bt.onchange = () => {
        const v = parseRoomLen(Bt.value);
        if (isFinite(v)) set(+A.value, v);
        simulate();
        saveProject();
        draw();
      };
  }
  if ($('micCeil'))
    $('micCeil').onchange = (e) => {
      proj.mic.ceil = e.target.checked;
      roomUpdate();
      simulate();
      saveProject();
      refreshLegend();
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
      const v = parseRoomLen(e.target.value); // (feet and inches, or metres)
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
  const sp = sweetSpot(); // (System Sum: every cabinet here, the direct sound only)
  const key =
    JSON.stringify(d) +
    pwrRef +
    JSON.stringify(sp) +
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
          simulateSoon();
        }) === 'pending'
      )
        return lastResp.get(d) || null; // not cached: the GPU calls back
      // H: the cabinet on its own, as with the mic off; Hmic: what the mic hears (the volume's average); Hpts: each mic point
      const vpts = geo && room ? micPts() : null,
        nc = copiesOf(d),
        H = [],
        Hmic = geo ? [] : null,
        Hpts = vpts ? [] : null,
        geoS = sp ? geo || radGeo(d, A2, P2) : null,
        Hsw = geoS ? [] : null,
        roomKeep = room;
      for (const [fi, f] of FREQS.entries()) {
        const s2 = S[fi],
          Dk = HC.scl(HC.dspH(dsp, f), k);
        H.push(HC.mul(HC.scl(s2.pff, nc), Dk));
        if (geoS) {
          // (at the sweet spot, in free air: no room, no bounces, an omni mic)
          room = null;
          try {
            Hsw.push(HC.mul(micP(s2, geoS, f, sp), Dk));
          } finally {
            room = roomKeep;
          }
        }
        if (vpts) {
          const a = mulF(micPAll(s2, geo, f, vpts), Dk);
          Hpts.push(a);
          Hmic.push(rmsF(a));
        } else if (geo) Hmic.push(HC.mul(micP(s2, geo, f), Dk));
      }
      out = { H, Hmic, Hpts, Hsw, P };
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
    dbOf = (h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20),
    // (System mode's graph: every cabinet from its own solve, the one picked too, so picking another changes nothing)
    all = typeof sysGraph === 'function' && sysGraph();
  proj.cabs.forEach((c, i) => {
    const d = i === proj.active ? design : c;
    if ((i === proj.active && !all) || !d || d.hidden) return;
    const r = respOf(d);
    if (r) resps.push(r);
  });
  if (!micPts()) {
    // the fixed mic
    const sum = fx.map(() => ({ r: 0, i: 0 }));
    let any = false;
    if (!all && R && R.Hmic && !design.hidden) {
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
        mic: true, // (shown whenever the mic is on: the legend's SPL at Mic in its place)
      });
    return out;
  }
  // a mic volume or the ears: add the cabinets at each point, then average over the points (and their spread)
  let vol = null;
  if (R ? R.Hpts : true) {
    const main = !all && R && R.Hpts && !design.hidden ? R.Hpts : null;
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
  for (const q of out) q.mic = true; // (shown whenever the mic is on: the legend's SPL at Mic in their place)
  return out;
}
