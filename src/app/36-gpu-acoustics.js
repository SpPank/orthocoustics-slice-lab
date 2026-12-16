// src/app/36-gpu-acoustics.js: the cabinet's acoustic network solved on the GPU (WebGPU compute), every frequency at
// once. The CPU builds each frequency's system without its ducts (chambers, openings, links, drivers: cheap; the
// radiation impedance stays on the CPU, its series needs more than the GPU's 32-bit numbers hold); the GPU chains
// every duct's pieces into its two-port (the costly part), adds them, and solves the system; the CPU then works the
// results out of the pressures (HornCore.solveAt with P.solved). A solve takes a moment to come back: simulate() waits
// for it as it does for the room (simulate runs again when the answer is in), keyed by what went in, so the same
// network is never solved twice. Without WebGPU, or for a network too big for it, the CPU solves as before.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: simulate() runs at start-up, before this part has run. So no starting values
// here: set here, they would wipe what a solve begun before this part ran had already set up)
var GA, // { dev, pipe, bgl } once ready; false: no WebGPU (the CPU solves); undefined: not tried yet
  gaStarting, // (true while the GPU is being set up)
  gaCache, // input key -> { bySig: Map(drive signature -> { NS, data }), fIndex }
  gaPending; // input keys being solved
var GA_MAX = 32; // (the largest system the GPU solves: nodes plus the series loop's current)

var GA_WGSL = `
struct Prm { nF: u32, nV: u32, nD: u32, nCh: u32, nR: u32, nL: u32, nDv: u32, N: u32,
  c: f32, rho: f32, mu: f32, gam: f32, Pr: f32, rg: f32, eg: f32, pad: f32 };
@group(0) @binding(0) var<uniform> P: Prm;
@group(0) @binding(1) var<storage, read> freqs: array<f32>;
@group(0) @binding(2) var<storage, read> vinf: array<f32>;      // each drive set: series?, then each driver's drive
@group(0) @binding(3) var<storage, read> stat: array<f32>;      // chambers (node, V, fill share, wt, s, Qa), openings'
                                                                 // nodes, links' ends, drivers (front, rear, Rms, Mmd, Cms, Ams, Bl, Sd)
@group(0) @binding(4) var<storage, read> perF: array<vec2<f32>>; // each frequency: openings' 1/Z, links' Y, coils' Z, coax filters
@group(0) @binding(5) var<storage, read> ducts: array<f32>;     // a, b, loss, fill at a, fill at b, first piece, pieces, 0
@group(0) @binding(6) var<storage, read> pcs: array<f32>;       // type, S1, S2, L, P1, P2, lining Pl, d, sigma
@group(0) @binding(7) var<storage, read_write> outp: array<vec2<f32>>;
const PI = 3.14159265358979;
fn cm(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { return vec2<f32>(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn cd(a: vec2<f32>, b: vec2<f32>) -> vec2<f32> { let d = dot(b, b); return vec2<f32>(a.x * b.x + a.y * b.y, a.y * b.x - a.x * b.y) / d; }
fn cexp(a: vec2<f32>) -> vec2<f32> { let e = exp(a.x); return vec2<f32>(e * cos(a.y), e * sin(a.y)); }
fn ccos(a: vec2<f32>) -> vec2<f32> { return vec2<f32>(cos(a.x) * cosh(a.y), -sin(a.x) * sinh(a.y)); }
fn csin(a: vec2<f32>) -> vec2<f32> { return vec2<f32>(sin(a.x) * cosh(a.y), cos(a.x) * sinh(a.y)); }
fn csqrt(a: vec2<f32>) -> vec2<f32> {
  let m = length(a); if (m == 0.0) { return vec2<f32>(0.0, 0.0); }
  var sg = 1.0; if (a.y < 0.0) { sg = -1.0; }
  return vec2<f32>(sqrt((m + a.x) / 2.0), sg * sqrt(max(0.0, (m - a.x) / 2.0)));
}
const J = vec2<f32>(0.0, 1.0);
struct M2 { a: vec2<f32>, b: vec2<f32>, c: vec2<f32>, d: vec2<f32> };
fn mm(X: M2, Y: M2) -> M2 {
  return M2(cm(X.a, Y.a) + cm(X.b, Y.c), cm(X.a, Y.b) + cm(X.b, Y.d), cm(X.c, Y.a) + cm(X.d, Y.c), cm(X.c, Y.b) + cm(X.d, Y.d));
}
fn minv(X: M2) -> M2 {
  let det = cm(X.a, X.d) - cm(X.b, X.c);
  return M2(cd(X.d, det), cd(-X.b, det), cd(-X.c, det), cd(X.a, det));
}
fn ident() -> M2 { return M2(vec2<f32>(1.0, 0.0), vec2<f32>(0.0, 0.0), vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0)); }
fn wallAlpha(w: f32, S: f32, Pm: f32) -> f32 {
  if (Pm <= 0.0 || S <= 0.0) { return 0.0; }
  let nu = P.mu / P.rho;
  return Pm / (2.0 * S) * sqrt(w * nu / 2.0) / P.c * (1.0 + (P.gam - 1.0) / sqrt(P.Pr));
}
fn linerBeta(w: f32, d: f32, sigma: f32) -> vec2<f32> {
  let f = w / (2.0 * PI); let X = max(1e-5, f / sigma);
  let a = pow(X, -0.632); let b = pow(X, -0.618); let rc = P.rho * P.c;
  let Zm = vec2<f32>(rc * (1.0 + 0.07 * a), -rc * 0.107 * a);
  let km = vec2<f32>(w / P.c * (1.0 + 0.109 * b), -w / P.c * 0.16 * b);
  let kd = km * d; let ct = cd(ccos(kd), csin(kd));
  let Zs = cm(vec2<f32>(0.0, -1.0), cm(Zm, ct));
  return cd(vec2<f32>(rc, 0.0), Zs);
}
// one piece's two-port: as core.js segABCD
fn seg(o: u32, w: f32, lossMul: f32) -> M2 {
  let typ = pcs[o]; let S1 = pcs[o + 1u]; let S2 = pcs[o + 2u]; let L = pcs[o + 3u];
  if (L <= 0.0) { return ident(); }
  let k0 = w / P.c; let Sm = 0.5 * (S1 + S2);
  var alpha = 0.0;
  if (lossMul > 0.0) {
    var Pm = 0.5 * (pcs[o + 4u] + pcs[o + 5u]); if (Pm == 0.0) { Pm = 2.0 * sqrt(PI * Sm); }
    alpha = lossMul * wallAlpha(w, Sm, Pm);
  }
  alpha = alpha + 1e-7 * k0;
  var k = vec2<f32>(k0 + alpha, -alpha - pcs[o + 9u]);
  let kr = k / k0;
  let rhoE = cm(kr, kr) * P.rho;
  let jwr = cm(vec2<f32>(0.0, w), rhoE);
  if (pcs[o + 6u] > 0.0 && pcs[o + 7u] > 0.0) {
    var sg = pcs[o + 8u]; if (sg <= 0.0) { sg = 9000.0; }
    let beta = linerBeta(w, pcs[o + 7u], sg);
    k = csqrt(cm(k, k) - cm(vec2<f32>(0.0, k0 * pcs[o + 6u] / Sm), beta));
    if (k.y > 0.0) { k = -k; }
  }
  var t = typ;
  if (t != 2.0 && abs(S2 / S1 - 1.0) < 1e-6) { t = 0.0; }
  if (t == 2.0 && abs(log(S2 / S1)) < 1e-9) { t = 0.0; }
  if (t == 0.0) {
    let kL = k * L; let Zc = cd(rhoE * w, k * S1);
    let c = ccos(kL); let s = csin(kL);
    return M2(c, cm(J, cm(Zc, s)), cd(cm(J, s), Zc), c);
  }
  var A0: M2; var AL: M2;
  if (t == 1.0) {
    let r1 = sqrt(S1); let r2 = sqrt(S2); let x0 = L * r1 / (r2 - r1);
    for (var q = 0u; q < 2u; q = q + 1u) {
      let xl = select(0.0, L, q == 1u); let x = x0 + xl; let S = S1 * (x / x0) * (x / x0);
      let e1 = cexp(cm(-J, k * xl)); let e2 = cexp(cm(J, k * xl));
      let f1 = e1 / x; let f2 = e2 / x;
      let d1 = cm(f1, cm(-J, k) - vec2<f32>(1.0 / x, 0.0));
      let d2 = cm(f2, cm(J, k) - vec2<f32>(1.0 / x, 0.0));
      let g = cd(vec2<f32>(-S, 0.0), jwr);
      let Mx = M2(f1, f2, cm(g, d1), cm(g, d2));
      if (q == 0u) { A0 = Mx; } else { AL = Mx; }
    }
  } else {
    let m = log(S2 / S1) / L;
    var beta = csqrt(cm(k, k) - vec2<f32>(m * m / 4.0, 0.0));
    if (length(beta) < 1e-9) { beta = vec2<f32>(1e-9, 0.0); }
    let g1 = vec2<f32>(-m / 2.0, 0.0) - cm(J, beta); let g2 = vec2<f32>(-m / 2.0, 0.0) + cm(J, beta);
    for (var q = 0u; q < 2u; q = q + 1u) {
      let xl = select(0.0, L, q == 1u); let S = S1 * exp(m * xl);
      let f1 = cexp(g1 * xl); let f2 = cexp(g2 * xl); let g = cd(vec2<f32>(-S, 0.0), jwr);
      let Mx = M2(f1, f2, cm(g, cm(g1, f1)), cm(g, cm(g2, f2)));
      if (q == 0u) { A0 = Mx; } else { AL = Mx; }
    }
  }
  return mm(A0, minv(AL));
}
@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) gid: vec3<u32>) {
  let id = gid.x; if (id >= P.nF * P.nV) { return; }
  let v = id / P.nF; let fi = id % P.nF;
  let vo = v * (P.nDv + 1u); let ser = vinf[vo] > 0.5; let N = P.N; let NS = select(N, N + 1u, ser);
  let w = 2.0 * PI * freqs[fi];
  var A: array<vec2<f32>, 1024>; var b: array<vec2<f32>, 32>;
  let Z0 = vec2<f32>(0.0, 0.0);
  for (var r = 0u; r < NS; r = r + 1u) { for (var c = 0u; c < NS; c = c + 1u) { A[r * 32u + c] = Z0; } b[r] = Z0; }
  // chambers: compliance (fibre fill: isothermal below wt; absorption Qa), as core.js
  let oR = 6u * P.nCh; let oL = oR + P.nR; let oD = oL + 2u * P.nL;
  for (var i = 0u; i < P.nCh; i = i + 1u) {
    let q = i * 6u; let ni = u32(stat[q]); let Ca = stat[q + 1u] / (P.rho * P.c * P.c);
    var y = vec2<f32>(0.0, w * Ca);
    let ph = min(1.0, stat[q + 2u]);
    if (ph > 0.0) {
      let F = vec2<f32>(1.4, 0.0) - cd(vec2<f32>(1.0, 0.0), vec2<f32>(1.0, -stat[q + 3u] / w)) * 0.4;
      y = cm(vec2<f32>(0.0, w * Ca), vec2<f32>(1.0 - ph, 0.0) + F * ph) * (1.0 - stat[q + 4u]);
    }
    if (stat[q + 5u] > 0.0) { y = y + vec2<f32>(w * Ca / stat[q + 5u], 0.0); }
    A[ni * 32u + ni] = A[ni * 32u + ni] + y;
  }
  let K = P.nR + P.nL + 2u * P.nDv; let pb = fi * K;
  for (var i = 0u; i < P.nR; i = i + 1u) { let ni = u32(stat[oR + i]); A[ni * 32u + ni] = A[ni * 32u + ni] + perF[pb + i]; }
  for (var i = 0u; i < P.nL; i = i + 1u) {
    let ai = u32(stat[oL + 2u * i]); let bf = stat[oL + 2u * i + 1u]; let y = perF[pb + P.nR + i];
    A[ai * 32u + ai] = A[ai * 32u + ai] + y;
    if (bf >= 0.0) {
      let bi = u32(bf);
      A[bi * 32u + bi] = A[bi * 32u + bi] + y; A[ai * 32u + bi] = A[ai * 32u + bi] - y; A[bi * 32u + ai] = A[bi * 32u + ai] - y;
    }
  }
  if (ser) { A[N * 32u + N] = vec2<f32>(P.rg, 0.0); b[N] = vec2<f32>(P.eg, 0.0); }
  // drivers: as core.js (parallel: a Norton source between its sides; series: the loop current an unknown)
  for (var i = 0u; i < P.nDv; i = i + 1u) {
    let q = oD + i * 8u; let fi2 = u32(stat[q]); let ri = u32(stat[q + 1u]);
    let Rms = stat[q + 2u]; let Mmd = stat[q + 3u]; let Cms = stat[q + 4u]; let Ams = stat[q + 5u]; let Bl = stat[q + 6u]; let Sd = stat[q + 7u];
    let drive = vinf[vo + 1u + i];
    var Zm = vec2<f32>(Rms, w * Mmd - 1.0 / (w * Cms));
    if (Ams > 0.0) { Zm = Zm + vec2<f32>(1.0 / (w * Ams), 0.0); }
    let Zc = perF[pb + P.nR + P.nL + i]; let xoH = perF[pb + P.nR + P.nL + P.nDv + i];
    if (ser && drive != 0.0) {
      let Yd = cd(vec2<f32>(Sd * Sd, 0.0), Zm); let k = cd(vec2<f32>(Sd * Bl, 0.0), Zm);
      A[fi2 * 32u + fi2] = A[fi2 * 32u + fi2] + Yd; A[ri * 32u + ri] = A[ri * 32u + ri] + Yd;
      A[fi2 * 32u + ri] = A[fi2 * 32u + ri] - Yd; A[ri * 32u + fi2] = A[ri * 32u + fi2] - Yd;
      A[fi2 * 32u + N] = A[fi2 * 32u + N] - k; A[ri * 32u + N] = A[ri * 32u + N] + k;
      A[N * 32u + N] = A[N * 32u + N] + Zc + cd(vec2<f32>(Bl * Bl, 0.0), Zm);
      A[N * 32u + fi2] = A[N * 32u + fi2] - k; A[N * 32u + ri] = A[N * 32u + ri] + k;
    } else {
      let Ze = vec2<f32>(P.rg, 0.0) + Zc;
      let Zmt = Zm + cd(vec2<f32>(Bl * Bl, 0.0), Ze);
      let eg1 = xoH * (P.eg * drive);
      let Is = cd(eg1 * (Sd * Bl), cm(Ze, Zmt));
      let Yd = cd(vec2<f32>(Sd * Sd, 0.0), Zmt);
      A[fi2 * 32u + fi2] = A[fi2 * 32u + fi2] + Yd; A[ri * 32u + ri] = A[ri * 32u + ri] + Yd;
      A[fi2 * 32u + ri] = A[fi2 * 32u + ri] - Yd; A[ri * 32u + fi2] = A[ri * 32u + fi2] - Yd;
      b[fi2] = b[fi2] + Is; b[ri] = b[ri] - Is;
    }
  }
  // every duct: its pieces chained, through the fill of a stuffed chamber it leaves, as admittances between its ends
  for (var di = 0u; di < P.nD; di = di + 1u) {
    let q = di * 8u; let ai = u32(ducts[q]); let bi = u32(ducts[q + 1u]);
    var T = ident();
    let p0 = u32(ducts[q + 5u]); let np = u32(ducts[q + 6u]);
    for (var k = 0u; k < np; k = k + 1u) { T = mm(T, seg((p0 + k) * 10u, w, ducts[q + 2u])); }
    if (ducts[q + 3u] > 0.0) { T = mm(M2(vec2<f32>(1.0, 0.0), vec2<f32>(ducts[q + 3u], 0.0), vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0)), T); }
    if (ducts[q + 4u] > 0.0) { T = mm(T, M2(vec2<f32>(1.0, 0.0), vec2<f32>(ducts[q + 4u], 0.0), vec2<f32>(0.0, 0.0), vec2<f32>(1.0, 0.0))); }
    let y11 = cd(T.d, T.b); let y12 = -cd(vec2<f32>(1.0, 0.0), T.b); let y22 = cd(T.a, T.b);
    A[ai * 32u + ai] = A[ai * 32u + ai] + y11; A[ai * 32u + bi] = A[ai * 32u + bi] + y12;
    A[bi * 32u + ai] = A[bi * 32u + ai] + y12; A[bi * 32u + bi] = A[bi * 32u + bi] + y22;
  }
  // Gaussian elimination with partial pivoting, as core.js solveLinear
  for (var c = 0u; c < NS; c = c + 1u) {
    var p = c; var best = length(A[c * 32u + c]);
    for (var r = c + 1u; r < NS; r = r + 1u) { let vv = length(A[r * 32u + c]); if (vv > best) { best = vv; p = r; } }
    if (best == 0.0) { A[c * 32u + c] = vec2<f32>(1e-30, 0.0); }
    if (p != c) {
      for (var k = 0u; k < NS; k = k + 1u) { let t = A[p * 32u + k]; A[p * 32u + k] = A[c * 32u + k]; A[c * 32u + k] = t; }
      let tb = b[p]; b[p] = b[c]; b[c] = tb;
    }
    let piv = A[c * 32u + c];
    for (var r = c + 1u; r < NS; r = r + 1u) {
      let f = cd(A[r * 32u + c], piv);
      if (f.x == 0.0 && f.y == 0.0) { continue; }
      for (var k = c; k < NS; k = k + 1u) { A[r * 32u + k] = A[r * 32u + k] - cm(f, A[c * 32u + k]); }
      b[r] = b[r] - cm(f, b[c]);
    }
  }
  var x: array<vec2<f32>, 32>;
  for (var ri = 0u; ri < NS; ri = ri + 1u) {
    let r = NS - 1u - ri; var s = b[r];
    for (var k = r + 1u; k < NS; k = k + 1u) { s = s - cm(A[r * 32u + k], x[k]); }
    x[r] = cd(s, A[r * 32u + r]);
  }
  for (var r = 0u; r < NS; r = r + 1u) { outp[id * 32u + r] = x[r]; }
}`;

/** the GPU's device and its pipeline, made once (its own: the room's may be off) */
async function gaInit() {
  if (GA != null || gaStarting) return;
  gaStarting = true;
  try {
    if (!navigator.gpu) throw new Error('no WebGPU');
    const ad = await navigator.gpu.requestAdapter();
    if (!ad) throw new Error('no adapter');
    const dev = await ad.requestDevice(),
      mod = dev.createShaderModule({ code: GA_WGSL }),
      info = mod.getCompilationInfo ? await mod.getCompilationInfo() : null,
      errs = info ? info.messages.filter((m) => m.type === 'error') : [];
    if (errs.length) throw new Error('WGSL: ' + errs.map((m) => `${m.lineNum}:${m.linePos} ${m.message}`).join('; '));
    const st = (type) => ({ visibility: GPUShaderStage.COMPUTE, buffer: { type } }),
      bgl = dev.createBindGroupLayout({
        entries: [
          st('uniform'),
          st('read-only-storage'),
          st('read-only-storage'),
          st('read-only-storage'),
          st('read-only-storage'),
          st('read-only-storage'),
          st('read-only-storage'),
          st('storage'),
        ].map((e, i) => ({ binding: i, ...e })),
      }),
      pipe = await dev.createComputePipelineAsync({
        layout: dev.createPipelineLayout({ bindGroupLayouts: [bgl] }),
        compute: { module: mod, entryPoint: 'main' },
      });
    dev.lost.then(() => (GA = false));
    GA = { dev, pipe, bgl };
  } catch (e) {
    GA = false;
    console.warn('GPU acoustics off (the CPU solves):', (e && e.message) || e);
  }
  gaStarting = false;
}
/** a drive signature: which of the network's drivers the amp drives (as pxoSolveWay sets them) */
function gaSig(P) {
  return P.drivers.map((o) => (o.raw.drive != null ? o.raw.drive : 1)).join(',');
}
/** a quick content hash of the inputs (the same network solved once) */
function gaHash(arrs) {
  let h = 2166136261 >>> 0;
  for (const a of arrs) {
    const u = new Uint32Array(a.buffer, a.byteOffset, a.byteLength >> 2);
    for (let i = 0; i < u.length; i++) h = Math.imul(h ^ u[i], 16777619) >>> 0;
    h = Math.imul(h ^ u.length, 16777619) >>> 0;
  }
  return h.toString(36);
}
/** P's network solved by the GPU at every frequency of freqs, for each drive set its solves will use (sigs: the ones
 *  seen when the CPU solved one frequency): 'ready' (P.solved set: HornCore.solveAt uses it), 'pending' (asked; simulate()
 *  runs again when it is in) or 'cpu' (no GPU here, or too big: the CPU solves) */
function gaSolve(P, freqs, sigs) {
  if (GA === false || (typeof UI !== 'undefined' && UI.gpuAcoustics === false)) return 'cpu';
  if (GA == null) {
    // (still starting up: the CPU solves meanwhile, so the app never waits for it)
    gaInit();
    return 'cpu';
  }
  if (!P.ducts.length) return 'cpu'; // (no duct to chain: nothing the GPU saves)
  if (P.ducts.some((d) => d.pieces.some((s) => s.fill || s.lins))) return 'cpu'; // (a fibre-filled or lined chamber's air line: the CPU)
  if (P.modal && P.modal.length) return 'cpu'; // (a chamber's cross modes: the CPU)
  gaCache = gaCache || new Map();
  gaPending = gaPending || new Set();
  // the inputs (the CPU's part: per frequency only what needs more than 32 bits or is given as a function): each
  // opening's 1/Z (its radiation, through a stuffed chamber's fill), each link's admittance, each coil's impedance and
  // a coaxial's own filter; the rest of the network as it stands
  const net = P.net,
    nF = freqs.length,
    nV = sigs.length,
    m = net.space || 1,
    fill = (i) => (P.fillR && P.fillR.get(i)) || 0,
    N = P.N,
    ser = (dv) =>
      !!net.series && !P.drivers.some((o) => o.raw.xo) && P.drivers.filter((o, k) => dv[k] !== 0).length > 1;
  if (N + 1 > GA_MAX) return 'cpu';
  const nR = P.radiators.length,
    nL = P.lumped.length,
    nDv = P.drivers.length,
    K = nR + nL + 2 * nDv,
    perF = new Float32Array(nF * K * 2),
    radZf = new Map();
  freqs.forEach((f, fi) => {
    const w = 2 * Math.PI * f,
      rz = P.radiators.map((r) => HC.zRad(r.S, w, m));
    radZf.set(f, rz);
    let o = fi * K * 2;
    const put = (z) => {
      perF[o++] = z.r;
      perF[o++] = z.i;
    };
    P.radiators.forEach((r, i) => {
      const R = fill(r.ni),
        gM = r.gapM || 0; // (a cone close to a surface: its gap's air, as core.js has it)
      put(HC.inv(R > 0 || gM > 0 ? HC.add(rz[i], HC.cx(R, w * gM)) : rz[i]));
    });
    for (const l of P.lumped) {
      const fr = l.bi >= 0 ? fill(l.ai) + fill(l.bi) : 0;
      put(HC.inv(fr > 0 ? HC.add(l.Z(w), HC.cx(fr)) : l.Z(w)));
    }
    for (const o2 of P.drivers) put(HC.voiceCoilZ(o2.c, w));
    for (const o2 of P.drivers) put(o2.raw.xo ? HC.coaxH(o2.raw.xo, o2.raw.unit, f) : HC.cx(1));
  });
  const stat = [];
  for (const c of P.chambers)
    stat.push(c.ni, c.V, (c.fill && c.fill.phi) || 0, (c.fill && c.fill.wt) || 0, (c.fill && c.fill.s) || 0, c.Qa || 0);
  for (const r of P.radiators) stat.push(r.ni);
  for (const l of P.lumped) stat.push(l.ai, l.bi);
  for (const o2 of P.drivers) {
    const c = o2.c;
    stat.push(o2.fi, o2.ri, c.Rms, c.Mmd, c.Cms, (c.fdd && c.fdd.Ams) || 0, c.Bl, c.Sd);
  }
  const vinf = new Float32Array(nV * (nDv + 1)),
    vNS = new Uint32Array(nV);
  sigs.forEach((sg, v) => {
    const dv = sg.split(',').map(Number),
      sr = ser(dv);
    vinf[v * (nDv + 1)] = sr ? 1 : 0;
    dv.forEach((x, k) => (vinf[v * (nDv + 1) + 1 + k] = x));
    vNS[v] = N + (sr ? 1 : 0);
  });
  const ST = new Float32Array(stat.length ? stat : [0]),
    hdr = new Float32Array([
      nF,
      nV,
      P.ducts.length,
      P.chambers.length,
      nR,
      nL,
      nDv,
      N,
      net.rg || 0,
      net.eg != null ? net.eg : 2.83,
    ]);
  const pcs = [],
    dts = [];
  for (const d of P.ducts) {
    dts.push(
      d.ai,
      d.bi,
      d.loss || 0,
      (P.fillR && P.fillR.get(d.ai)) || 0,
      (P.fillR && P.fillR.get(d.bi)) || 0,
      pcs.length / 10,
      d.pieces.length,
      0,
    );
    for (const s of d.pieces)
      pcs.push(
        { cyl: 0, con: 1, exp: 2 }[s.type] ?? 0,
        s.S1,
        s.S2,
        s.L,
        s.P1 || 0,
        s.P2 || 0,
        (s.lin && s.lin.Pl) || 0,
        (s.lin && s.lin.d) || 0,
        (s.lin && s.lin.sigma) || 0,
        s.ax || 0, // (a chamber's air line: its walls' absorption, Np/m)
      );
  }
  const F = new Float32Array(freqs),
    D = new Float32Array(dts),
    PC = new Float32Array(pcs.length ? pcs : [0, 0, 0, 0, 0, 0, 0, 0, 0, 0]),
    key = gaHash([hdr, F, vinf, ST, perF, D, PC]) + '|' + sigs.join(';'),
    hit = gaCache.get(key);
  if (hit) {
    if (hit.cpu) return 'cpu'; // (too stiff for the GPU's 32 bits: the CPU solves this one)
    gaUse(P, freqs, hit, radZf);
    return 'ready';
  }
  if (!gaPending.has(key)) {
    gaPending.add(key);
    gaRun(key, { F, vNS, vinf, ST, perF, D, PC, nF, nV, sigs, P }).then(
      (res) => {
        gaPending.delete(key);
        {
          gaCache.set(key, res || { cpu: true });
          if (gaCache.size > 24) gaCache.delete(gaCache.keys().next().value); // (the oldest go)
        }
        simulate();
      },
      (e) => {
        gaPending.delete(key);
        console.warn('GPU acoustics', e);
        GA = false; // (the CPU from now on)
        simulate();
      },
    );
  }
  return 'pending';
}
/** before a sweep: P's drive sets found by solving one frequency on the CPU (each solve's drives noted), then the
 *  whole sweep asked of the GPU (gaSolve) */
function gaPrep(P, d, freqs) {
  if (GA === false) return 'cpu';
  const seen = new Set();
  P.solved = (Q) => (seen.add(gaSig(Q)), null);
  try {
    solveCab(P, freqs[Math.floor(freqs.length / 2)], d);
  } finally {
    delete P.solved;
  }
  if (!seen.size) return 'cpu';
  return gaSolve(P, freqs, [...seen]);
}
/** P's solves from the GPU's answer: HornCore.solveAt asks P.solved(P, f) for the pressures at f with P's drives */
function gaUse(P, freqs, res, radZf) {
  const fIndex = new Map(freqs.map((f, i) => [f, i]));
  P.radZf = radZf; // (each frequency's radiation impedances, worked out already: solveAt's results use them)
  P.solved = (Q, f) => {
    const e = res.bySig.get(gaSig(Q)),
      fi = fIndex.get(f);
    if (!e || fi == null) return null;
    const o = (e.v * res.nF + fi) * 32 * 2,
      x = new Array(e.NS);
    for (let r = 0; r < e.NS; r++) x[r] = { r: res.data[o + 2 * r], i: res.data[o + 2 * r + 1] };
    return x;
  };
}
/** one solve on the GPU: the inputs up, every (drive set, frequency) at once, the pressures back */
async function gaRun(key, I) {
  const dev = GA.dev,
    mk = (arr, usage) => {
      const b = dev.createBuffer({ size: Math.max(16, (arr.byteLength + 3) & ~3), usage });
      dev.queue.writeBuffer(b, 0, arr);
      return b;
    },
    S = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
    prm = new ArrayBuffer(64),
    pu = new Uint32Array(prm),
    pf = new Float32Array(prm),
    air = HC.AIR,
    Q = I.P,
    net = Q.net;
  pu[0] = I.nF;
  pu[1] = I.nV;
  pu[2] = I.D.length / 8;
  pu[3] = Q.chambers.length;
  pu[4] = Q.radiators.length;
  pu[5] = Q.lumped.length;
  pu[6] = Q.drivers.length;
  pu[7] = Q.N;
  pf[8] = air.c;
  pf[9] = air.rho;
  pf[10] = air.mu;
  pf[11] = air.gamma;
  pf[12] = air.Pr;
  pf[13] = net.rg || 0;
  pf[14] = net.eg != null ? net.eg : 2.83;
  const outSize = I.nV * I.nF * 32 * 8,
    bufs = [
      mk(new Uint8Array(prm), GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST),
      mk(I.F, S),
      mk(I.vinf, S),
      mk(I.ST, S),
      mk(I.perF.length ? I.perF : new Float32Array(2), S),
      mk(I.D.length ? I.D : new Float32Array(8), S),
      mk(I.PC, S),
    ],
    out = dev.createBuffer({ size: outSize, usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_SRC }),
    rd = dev.createBuffer({ size: outSize, usage: GPUBufferUsage.MAP_READ | GPUBufferUsage.COPY_DST }),
    bg = dev.createBindGroup({
      layout: GA.bgl,
      entries: [...bufs, out].map((buffer, binding) => ({ binding, resource: { buffer } })),
    }),
    enc = dev.createCommandEncoder(),
    pass = enc.beginComputePass();
  pass.setPipeline(GA.pipe);
  pass.setBindGroup(0, bg);
  pass.dispatchWorkgroups(Math.ceil((I.nF * I.nV) / 64));
  pass.end();
  enc.copyBufferToBuffer(out, 0, rd, 0, outSize);
  dev.queue.submit([enc.finish()]);
  await rd.mapAsync(GPUMapMode.READ);
  const data = new Float32Array(rd.getMappedRange().slice(0));
  rd.unmap();
  for (const b of [...bufs, out, rd]) b.destroy();
  // (a result that isn't a number anywhere: the system was too stiff for 32 bits; the CPU solves it)
  for (let i = 0; i < data.length; i++) if (!isFinite(data[i])) return null;
  return {
    nF: I.nF,
    data,
    bySig: new Map(I.sigs.map((s, v) => [s, { v, NS: I.vNS[v] }])),
  };
}
