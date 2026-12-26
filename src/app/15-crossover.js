// src/app/15-crossover.js: Passive crossover for two-driver cabinets: ladder networks and their fitting
// (Nelder-Mead), Zobel, trap, L-pad; solveCab() solves any cabinet, each driver through its spec sheet's response above
// 200 Hz; the DSP bar; the chart legend.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- passive crossover (a cabinet with two different drivers)
// design.pxo = { on, f, type: 'LR'|'BW', order, hfDb, hfInv }: one amp input feeding real coils and capacitors. Each way
// gets a ladder of `order` parts (series part first) whose values are fitted so its response into that way's actual
// impedance (from the solve) matches the chosen filter; the HF level is an L-pad in front of the HF driver. Each way is
// solved on its own (the other one's coil shorted) and the two are added through their networks (the model is linear).
// Ported from the 3-D Modeler's crossover.
const PXO_DEF = () => ({
  on: false,
  f: 1600,
  type: 'LR',
  order: 4,
  hfDb: 0,
  hfInv: false,
  zobel: false,
  trap: false,
});
// ---- bi-amp (design.pxo.mode 'biamp'): no passive network; each way on its own amp channel through its own DSP chain,
// design.ways = { lf, hf }, each a chain like design.dsp (hp, lp, peq, gain, delay, inv). design.dsp stays the input:
// it feeds both ways (applied to their sum, as before).
const biamp = (d) => !!(d && d.pxo && d.pxo.mode === 'biamp');
/** way k's ('lf' or 'hf') DSP chain, made on first use: the woofer low-passed and the HF high-passed at the crossover */
function wayDsp(d, k) {
  d.ways = d.ways || {};
  if (!d.ways[k]) {
    const x = Object.assign(PXO_DEF(), d.pxo || {}),
      fl = (on) => ({ on, type: x.type, order: x.order, f: x.f });
    d.ways[k] = {
      hp: k === 'hf' ? fl(true) : { on: false, type: 'LR', order: 4, f: 25 },
      lp: k === 'lf' ? fl(true) : { on: false, type: 'LR', order: 4, f: 20000 },
      peq: [],
      gain: k === 'hf' ? +x.hfDb || 0 : 0,
      inv: k === 'hf' && !!x.hfInv,
      v: 2,
    };
  }
  return d.ways[k];
}
/** the chain the DSP card edits: in bi-amp, the way picked on the crossover card (dspWay); else, and for Input, the
 *  cabinet's own */
let dspWay = 'in';
function dspEdit() {
  return biamp(design) && (dspWay === 'lf' || dspWay === 'hf') ? wayDsp(design, dspWay) : dspOf(design);
}
/** is a chain doing anything */
const chainActive = (d) =>
  !!(d && (d.hp.on || d.lp.on || d.peq.some((b) => b.on && b.g) || !!d.gain || !!d.inv || d.delay > 0));
/** the two ways of a list of net drivers: indices of the low (woofer) way and the high way, and their names; null unless
 *  there are exactly two different drivers (the high one: a compression driver, else the one with the higher Fs) */
function pxoWays(raws, des) {
  const g = new Map(),
    keyOf = (o) => {
      if (o.key) return o.key; // (a coaxial cone's compression driver: its own key, the cone's id)
      const dd = ((des && des.drivers) || []).find((q) => q.id === o.id);
      return dd ? dd.key : null;
    };
  (raws || []).forEach((o, k) => {
    const key = o && keyOf(o);
    if (!key || (o.d && o.d.pr)) return; // (a passive radiator: no way, never driven)
    if (!g.has(key)) g.set(key, { key, s: specOf(key) || {}, cd: !!(o.d && o.d.cd), idx: [] });
    g.get(key).idx.push(k);
  });
  if (g.size !== 2) return null;
  let [a, b] = [...g.values()];
  const hi = (q) => (q.cd || isCD(q.s) ? 1e9 : +q.s.Fs || 0);
  if (hi(a) > hi(b)) [a, b] = [b, a];
  // (a compression driver's key names its horn too, "driver + horn": the driver alone)
  const nm = (q) =>
    String(q.key)
      .replace(/^[^:]*:/, '')
      .split(' + ')[0];
  return { lf: a.idx, hf: b.idx, lfName: nm(a), hfName: nm(b) };
}
/** one way alone at f: the other way's drivers not driven (their coils shorted by the amp) */
function pxoSolveWay(P, f, idx, o) {
  const keep = P.drivers.map((o) => o.raw.drive);
  P.drivers.forEach((o, k) => {
    o.raw.drive = idx.includes(k) ? 1 : 0;
  });
  try {
    return HC.solveAt(P, f, o);
  } finally {
    P.drivers.forEach((o, k) => {
      o.raw.drive = keep[k];
    });
  }
}
const pxoZ = (s, idx, eg) => {
  let I = HC.cx(0);
  for (const k of idx) I = HC.add(I, s.drv[k].i);
  return HC.div(HC.cx(eg), I);
}; // that way's impedance
const pxoPar = (a, b) => HC.div(HC.mul(a, b), HC.add(a, b));
/** a ladder of parts into the load ZL: { H: Vload / Vin, Z: its input impedance } */
function pxoLadder(kind, vals, w, ZL) {
  const n = vals.length,
    series = (k) => k % 2 === 0,
    Zof = (k) => {
      const v = vals[k],
        isL = (kind === 'lp') === series(k);
      return isL ? HC.cx(0, w * v) : HC.cx(0, -1 / (w * v));
    };
  const Zn = new Array(n + 1);
  Zn[n] = ZL;
  for (let k = n - 1; k >= 0; k--) {
    const z = Zof(k);
    Zn[k] = series(k) ? HC.add(Zn[k + 1], z) : pxoPar(Zn[k + 1], z);
  }
  let H = HC.cx(1);
  for (let k = 0; k < n; k++) if (series(k)) H = HC.mul(H, HC.div(Zn[k + 1], Zn[k]));
  return { H, Z: Zn[0] };
}
function pxoNelder(fn, x0, iters) {
  const n = x0.length,
    pts = [x0.slice()].concat(x0.map((_, i) => x0.map((v, j) => v + (i === j ? 0.25 : 0)))),
    val = pts.map(fn);
  for (let it = 0; it < iters; it++) {
    const ord = val.map((v, i) => i).sort((a, b) => val[a] - val[b]),
      b = ord[0],
      wI = ord[n],
      sw = ord[n - 1];
    const c = x0.map((_, j) => ord.slice(0, n).reduce((s, i) => s + pts[i][j], 0) / n),
      at = (t) => c.map((v, j) => v + t * (pts[wI][j] - v));
    const r = at(-1),
      fr = fn(r);
    if (fr < val[b]) {
      const e = at(-2),
        fe = fn(e);
      if (fe < fr) {
        pts[wI] = e;
        val[wI] = fe;
      } else {
        pts[wI] = r;
        val[wI] = fr;
      }
    } else if (fr < val[sw]) {
      pts[wI] = r;
      val[wI] = fr;
    } else {
      const k = at(0.5),
        fk = fn(k);
      if (fk < val[wI]) {
        pts[wI] = k;
        val[wI] = fk;
      } else
        for (const i of ord.slice(1)) {
          pts[i] = pts[i].map((v, j) => pts[b][j] + 0.5 * (v - pts[b][j]));
          val[i] = fn(pts[i]);
        }
    }
  }
  let bi = 0;
  val.forEach((v, i) => {
    if (v < val[bi]) bi = i;
  });
  return { x: pts[bi], v: val[bi] };
}
/** a Zobel across the woofer: series R + C that cancels its coil's rising impedance, fitted to the way's impedance Z[i]
 *  at FIT[i] (from Rz = Re, Cz = Le / Re^2) so the pair looks like a plain resistor of Re from fc/2 up */
function pxoZobel(FIT, Z, fc) {
  const Re = Math.min(...FIT.map((f, i) => (f >= fc / 8 ? HC.abs(Z[i]) : Infinity))),
    iT = FIT.length - 1,
    Le = Math.max(1e-6, Z[iT].i / (2 * Math.PI * FIT[iT]));
  const l0 = [Math.log(Re), Math.log(Le / (Re * Re))];
  const cost = (lx) => {
    const R = Math.exp(lx[0]),
      C = Math.exp(lx[1]);
    let e = 0;
    FIT.forEach((f, i) => {
      if (f < fc / 2) return;
      const d = HC.sub(HC.scl(pxoComp({ R, C }, Z[i], 2 * Math.PI * f), 1 / Re), HC.cx(1));
      e += d.r * d.r + d.i * d.i;
    });
    lx.forEach((v, j) => {
      const o = Math.abs(v - l0[j]) - 3;
      if (o > 0) e += 10 * o * o;
    });
    return e;
  };
  let b = pxoNelder(cost, l0, 300);
  b = pxoNelder(cost, b.x, 300);
  return { R: Math.exp(b.x[0]), C: Math.exp(b.x[1]) };
}
/** a resonance trap across the HF driver: series R + L + C tuned to its impedance peak (a compression driver's resonance,
 *  below about 2 fc), fitted so the peak flattens to the driver's Re over 1.5 octaves either side; null with no peak */
function pxoTrap(FIT, Z, fc) {
  const m = FIT.map((f, i) => HC.abs(Z[i])),
    Re = Math.min(...m);
  let ip = -1;
  FIT.forEach((f, i) => {
    if (f <= 2 * fc && (ip < 0 || m[i] > m[ip])) ip = i;
  });
  if (ip < 0 || m[ip] < 1.5 * Re) return null;
  const w0 = 2 * Math.PI * FIT[ip],
    l0 = [Math.log(Re), Math.log(Re / w0), Math.log(1 / (Re * w0))]; // R = Re, Q 1
  const cost = (lx) => {
    const [R, L, C] = lx.map(Math.exp);
    let e = 0;
    FIT.forEach((f, i) => {
      if (f < FIT[ip] / 2.83 || f > FIT[ip] * 2.83) return;
      const v = Math.log(HC.abs(pxoComp({ R, L, C }, Z[i], 2 * Math.PI * f)) / Re);
      e += v * v;
    });
    lx.forEach((v, j) => {
      const o = Math.abs(v - l0[j]) - 3;
      if (o > 0) e += 10 * o * o;
    });
    return e;
  };
  let b = pxoNelder(cost, l0, 400);
  b = pxoNelder(cost, b.x, 400);
  const [R, L, C] = b.x.map(Math.exp);
  return { R, L, C, f0: FIT[ip] };
}
/** a driver's impedance Z with a Zobel or trap q ({ R, C } or { R, L, C }) across it, at w */
function pxoComp(q, Z, w) {
  if (!q) return Z;
  const Zq = HC.cx(q.R, (q.L ? w * q.L : 0) - 1 / (w * q.C));
  return pxoPar(Z, Zq);
}
const PXO_CACHE = new WeakMap();
/** a ladder of n parts for a low- ('lp') or high-pass ('hp') of this type at fc into the load Zload(i) at FIT[i]:
 *  its values (H, F, series part first), fitted from a Butterworth ladder for an assumed load of R0 */
function pxoFitLadder(kind, type, n, fc, FIT, Zload, R0) {
  const w0 = 2 * Math.PI * fc,
    tgt = (f) =>
      HC.dspH(
        kind === 'lp' ? { lp: { on: true, type, order: n, f: fc } } : { hp: { on: true, type, order: n, f: fc } },
        f,
      );
  const g0 = Array.from({ length: n }, (_, k) => 2 * Math.sin(((2 * k + 1) * Math.PI) / (2 * n))); // a Butterworth ladder to start from
  const v0 = g0.map((gk, k) => {
    const isL = (kind === 'lp') === (k % 2 === 0);
    return kind === 'lp' ? (isL ? (gk * R0) / w0 : gk / (R0 * w0)) : isL ? R0 / (gk * w0) : 1 / (gk * R0 * w0);
  });
  const l0 = v0.map(Math.log); // each part kept within a factor of about 20 of its Butterworth start (no part running off to nothing)
  const cost = (lx) => {
    const vals = lx.map(Math.exp);
    let e = 0;
    FIT.forEach((f, i) => {
      const h = pxoLadder(kind, vals, 2 * Math.PI * f, Zload(i)).H,
        t = tgt(f),
        dd = HC.sub(h, t),
        wt = HC.abs(t) > 0.05 ? 1 : 0.3;
      e += wt * (dd.r * dd.r + dd.i * dd.i);
    });
    lx.forEach((v, j) => {
      const o = Math.abs(v - l0[j]) - 3;
      if (o > 0) e += 10 * o * o;
    });
    return e;
  };
  let best = pxoNelder(cost, l0, 400);
  best = pxoNelder(cost, best.x, 400);
  return best.x.map(Math.exp);
}
/** the fitted networks for cabinet d's crossover on its prepared net P (cached per net): null when it's off or the
 *  cabinet hasn't two different drivers */
function pxoNet(P, d) {
  const x = d && d.pxo;
  if (!x || !x.on || !P || !P.drivers) return null;
  const W = pxoWays(
    P.drivers.map((o) => o.raw),
    d,
  );
  if (!W) return null;
  const sig = JSON.stringify(x),
    hit = PXO_CACHE.get(P);
  if (hit && hit.sig === sig) return hit.net;
  const fc = Math.max(50, +x.f || 1600),
    n = Math.max(1, Math.min(8, Math.round(+x.order || 4))),
    eg = P.net.eg != null ? P.net.eg : 2.83;
  const FIT = Array.from({ length: 48 }, (_, k) => fc * Math.pow(2, -3 + (6 * k) / 47));
  const Zl0 = FIT.map((f) => pxoZ(pxoSolveWay(P, f, W.lf), W.lf, eg)),
    Zh0 = FIT.map((f) => pxoZ(pxoSolveWay(P, f, W.hf), W.hf, eg));
  const zob = x.zobel ? pxoZobel(FIT, Zl0, fc) : null,
    trap = x.trap ? pxoTrap(FIT, Zh0, fc) : null; // what the networks see: each driver with its Zobel / trap across it
  const Zl = FIT.map((f, i) => pxoComp(zob, Zl0[i], 2 * Math.PI * f)),
    Zh = FIT.map((f, i) => pxoComp(trap, Zh0[i], 2 * Math.PI * f));
  const med = (Z, a, b) => {
    const v = FIT.map((f, i) => (f >= a && f <= b ? HC.abs(Z[i]) : null))
      .filter((q) => q != null)
      .sort((p, q) => p - q);
    return v.length ? v[v.length >> 1] : 8;
  };
  const att = Math.max(0, -(+x.hfDb || 0)),
    Rh = med(Zh, fc * 1.5, fc * 6),
    gg = Math.pow(10, -att / 20),
    Rs = att > 0.01 ? Rh * (1 - gg) : 0,
    Rp = att > 0.01 ? (Rh * gg) / (1 - gg) : Infinity;
  const net = {
    W,
    Rs,
    Rp,
    eg,
    inv: !!x.hfInv,
    hfLimited: (+x.hfDb || 0) > 0.01,
    zob,
    trap,
    trapNone: !!x.trap && !trap,
  };
  net.lf = pxoFitLadder('lp', x.type, n, fc, FIT, (i) => Zl[i], med(Zl, fc / 4, fc));
  net.hf = pxoFitLadder('hp', x.type, n, fc, FIT, (i) => pxoHfLoad(net, Zh[i]), Rh);
  PXO_CACHE.set(P, { sig, net });
  return net;
}
/** what the HF ladder drives: the L-pad and the HF driver; and the L-pad's own transfer */
function pxoHfLoad(N, Zd) {
  return isFinite(N.Rp) ? HC.add(HC.cx(N.Rs), pxoPar(Zd, HC.cx(N.Rp))) : Zd;
}
function pxoLpad(N, Zd) {
  if (!isFinite(N.Rp)) return HC.cx(1);
  const Zp = pxoPar(Zd, HC.cx(N.Rp));
  return HC.div(Zp, HC.add(HC.cx(N.Rs), Zp));
}
// ---- the spec sheets' response above the piston band. The model's cone is a rigid piston; a real one breaks up, and its
// voice coil is more than one Le. A driver with the maker's curve (spec.fr: on axis at 1 m, on a baffle) gets the
// difference between that curve and the same model on an infinite baffle, on axis, as a gain on everything it
// radiates. It is lined up over 200-400 Hz, where the two agree to a dB or two (below that the sheet shows the maker's
// test baffle or box, which this cabinet replaces), faded in across that octave and held past the sheet's last point,
// and it carries the minimum phase of that gain (Bode), so group delay, step and decay follow it. Compression drivers
// are left out (their sheets are on a horn).
const SHEET_F = [200, 400];
const sheetCache = new WeakMap(); // a driver's model (hrOf's object, one per spec) -> its correction
/** a driver's correction, {u0, du, A, ph}: ln of the gain and its phase on a grid of ln Hz; null without a sheet */
function sheetTable(spec, hr) {
  if (!spec || !spec.fr || !hr || isCD(spec)) return null;
  if (!sheetCache.has(hr)) {
    let t = null;
    try {
      t = sheetBuild(spec, hr);
    } catch (e) {
      console.warn('sheet curve:', e.message);
    }
    sheetCache.set(hr, t);
  }
  return sheetCache.get(hr);
}
function sheetBuild(spec, hr) {
  const [k0, v] = spec.fr,
    du = Math.LN2 / 24,
    P = HC.prepare({
      space: 1,
      eg: 2.83,
      nodes: [],
      ducts: [],
      chambers: [],
      radiators: [],
      drivers: [{ front: 'air', rear: 'air', d: hr, n: 1 }],
      splMode: 'pressure',
    }),
    // (a gap in a traced curve, where it left the graph, is skipped)
    pts = v.map((db, i) => [1000 * Math.pow(2, (k0 + i) / 24), db]).filter((q) => q[1] != null && isFinite(q[1])),
    f = pts.map((q) => q[0]),
    dif = smoothDb(
      f,
      pts.map(([x, db]) => db - 20 * Math.log10(HC.abs(HC.solveAt(P, x).rad[0].p1) / 2e-5 + 1e-30)),
      8,
    ),
    [fa, fb] = SHEET_F,
    band = dif.filter((_, i) => f[i] >= fa && f[i] <= fb).sort((a, b) => a - b);
  if (band.length < 3) return null;
  const off = band[band.length >> 1],
    fade = (x) => (x <= fa ? 0 : x >= fb ? 1 : 0.5 - 0.5 * Math.cos((Math.PI * Math.log(x / fa)) / Math.log(fb / fa))),
    u0 = Math.log(f[0]),
    n = Math.ceil(Math.log(40000 / f[0]) / du) + 1,
    A = new Float64Array(n),
    ph = new Float64Array(n);
  for (let i = 0, j = 0; i < n; i++) {
    const x = Math.exp(u0 + i * du);
    while (j < f.length - 2 && f[j + 1] < x) j++;
    const t = clamp(Math.log(x / f[j]) / Math.log(f[j + 1] / f[j]), 0, 1);
    A[i] = ((dif[j] + (dif[j + 1] - dif[j]) * t - off) * fade(x) * Math.LN10) / 20;
  }
  // minimum phase: ph(u) = 1/pi x the integral of dA/du' ln coth(|u' - u| / 2) du' (its log singularity taken whole)
  const s = A.map((_, j) => (j > 0 && j < n - 1 ? (A[j + 1] - A[j - 1]) / (2 * du) : 0)),
    self = du * (1 + Math.log(4 / du));
  for (let i = 0; i < n; i++) {
    let acc = 0;
    for (let j = 1; j < n - 1; j++) {
      if (!s[j]) continue;
      const e = Math.exp(-Math.abs(j - i) * du);
      acc += s[j] * (j === i ? self : du * Math.log((1 + e) / (1 - e)));
    }
    ph[i] = acc / Math.PI;
  }
  return { u0, du, A, ph };
}
/** a correction's complex gain at f */
function sheetGain(t, f) {
  const x = clamp((Math.log(f) - t.u0) / t.du, 0, t.A.length - 1),
    i = Math.min(t.A.length - 2, Math.floor(x)),
    w = x - i,
    m = Math.exp(t.A[i] + (t.A[i + 1] - t.A[i]) * w),
    p = t.ph[i] + (t.ph[i + 1] - t.ph[i]) * w;
  return HC.cx(m * Math.cos(p), m * Math.sin(p));
}
/** a prepared cabinet's drivers by model, each with its correction: [{idx: net driver indices, t}] (kept on P) */
function sheetGroups(P, d) {
  if (P.sheetD === d) return P.sheetG;
  const g = new Map();
  P.drivers.forEach((o, k) => {
    const dd = (d.drivers || []).find((q) => q.id === o.raw.id),
      key = dd ? dd.key : '#' + k;
    if (!g.has(key))
      g.set(key, { idx: [], t: dd ? sheetTable((d.custom && d.custom[key]) || specOf(key), o.raw.d) : null });
    g.get(key).idx.push(k);
  });
  P.sheetD = d;
  return (P.sheetG = [...g.values()]);
}
/** a solve's output through a correction: the pressure at 1 m and each radiator's share (pff0: the plain model's) */
function sheetOn(s, t, f) {
  s.pff0 = s.pff;
  if (!t) return s;
  const G = sheetGain(t, f);
  s.pff = HC.mul(s.pff, G);
  for (const r of s.rad) r.p1 = HC.mul(r.p1, G);
  return s;
}
/** two ways' solves a and b summed through their filters (mix): each driver's figures and each opening's */
function pxoMixDrv(a, b, mix) {
  return {
    drv: a.drv.map((q, k) => {
      const r = b.drv[k];
      return { u: mix(q.u, r.u), i: mix(q.i, r.i), x: mix(q.x, r.x), pf: mix(q.pf, r.pf), pr: mix(q.pr, r.pr) };
    }),
    rad: a.rad.map((q, i) => {
      const r = b.rad[i],
        U = mix(q.U, r.U),
        ra = HC.abs(q.U) > 0 ? q.W / HC.abs(q.U) ** 2 : HC.abs(r.U) > 0 ? r.W / HC.abs(r.U) ** 2 : 0;
      return Object.assign({}, q, { U, p1: mix(q.p1, r.p1), W: HC.abs(U) ** 2 * ra });
    }),
  };
}
/** bi-amp: what each amp drives (nominal impedance, or Re with Power "into Re"): { lf, hf, ref (the first driver's: what
 *  the Power setting's volts are worked from) } */
function biampZ(P, d, BW) {
  const one = (o) => (pwrRef === 're' ? HC.compositeDriver(o.d, o.n || 1, o.wiring).Re : nominalZ(d, o)) || 0,
    way = (idx) => {
      const z = idx.map((k) => one(P.drivers[k].raw)).filter((v) => v > 0);
      return z.length ? 1 / z.reduce((a, v) => a + 1 / v, 0) : 0; // (several entries: in parallel)
    },
    ref = one(P.drivers[0].raw),
    lf = way(BW.lf),
    hf = way(BW.hf);
  return ref > 0 && lf > 0 && hf > 0 ? { lf, hf, ref } : { lf: 1, hf: 1, ref: 1 };
}
/** cabinet d at f, through its passive crossover when it has one on (else the plain solve), each driver's output through
 *  its spec sheet's correction */
function solveCab(P, f, d, o) {
  const N = biamp(d) ? null : pxoNet(P, d),
    G = sheetGroups(P, d);
  const BW =
    !N &&
    biamp(d) &&
    !P.net.series &&
    pxoWays(
      P.drivers.map((q) => q.raw),
      d,
    );
  if (BW) {
    // bi-amp: each way on its own, through its own chain, added (the model is linear)
    const tOf = (idx) => (G.find((g) => g.idx.includes(idx[0])) || {}).t,
      a = sheetOn(pxoSolveWay(P, f, BW.lf, o), tOf(BW.lf), f),
      b = sheetOn(pxoSolveWay(P, f, BW.hf, o), tOf(BW.hf), f),
      // (each way on its own amp channel, its level design.pxo.ampDb {lf, hf}: 0 dB or less)
      pad = (k) => Math.pow(10, Math.min(0, +((d.pxo.ampDb || {})[k] || 0)) / 20),
      // (each amp gives the Power setting's watts into its own way: 8 Ω woofer, 16 Ω horn, so each its own volts,
      // against the one the solve is scaled by, the first driver's)
      Zw = biampZ(P, d, BW),
      Ha = HC.mul(HC.dspH(wayDsp(d, 'lf'), f), HC.cx(pad('lf') * Math.sqrt(Zw.lf / Zw.ref))),
      Hb = HC.mul(HC.dspH(wayDsp(d, 'hf'), f), HC.cx(pad('hf') * Math.sqrt(Zw.hf / Zw.ref))),
      eg = P.net.eg != null ? P.net.eg : 2.83,
      mix = (p, q) => HC.add(HC.mul(p, Ha), HC.mul(q, Hb)),
      Zin = pxoZ(a, BW.lf, eg); // (what the woofer's amp sees; the HF amp sees ZinHF)
    return {
      f,
      p: a.p.map((v, i) => mix(v, b.p[i])),
      Utot: mix(a.Utot, b.Utot),
      pff: mix(a.pff, b.pff),
      pff0: mix(a.pff0 || a.pff, b.pff0 || b.pff),
      Zin,
      ZinHF: pxoZ(b, BW.hf, eg),
      Itot: HC.div(HC.cx(eg), Zin),
      ...pxoMixDrv(a, b, mix),
      biamp: { Ha, Hb },
      // (each way on its own, through its own amp and chain: the woofer's and the horn's own curves)
      ways: { lf: HC.mul(a.pff, Ha), hf: HC.mul(b.pff, Hb) },
      // (and unfiltered: each on its own amp, the Power setting's watts into its own impedance, no DSP or amp level)
      waysRaw: { lf: HC.scl(a.pff, Math.sqrt(Zw.lf / Zw.ref)), hf: HC.scl(b.pff, Math.sqrt(Zw.hf / Zw.ref)) },
    };
  }
  if (!N) {
    if (G.length < 2 || !G.some((g) => g.t) || P.net.series)
      return sheetOn(HC.solveAt(P, f, o), G.length === 1 ? G[0].t : null, f);
    // different drivers and no crossover: each one's share through its own sheet (the network is linear)
    const s = HC.solveAt(P, f, o),
      ws = G.map((g) => sheetOn(pxoSolveWay(P, f, g.idx, o), g.t, f)),
      sum = (fn) => ws.reduce((a, q) => HC.add(a, fn(q)), HC.cx(0));
    s.pff0 = s.pff;
    s.pff = sum((q) => q.pff);
    s.rad.forEach((r, i) => {
      r.p1 = sum((q) => q.rad[i].p1);
    });
    return s;
  }
  const w = 2 * Math.PI * f,
    tOf = (idx) => (G.find((g) => g.idx.includes(idx[0])) || {}).t,
    a = sheetOn(pxoSolveWay(P, f, N.W.lf, o), tOf(N.W.lf), f),
    b = sheetOn(pxoSolveWay(P, f, N.W.hf, o), tOf(N.W.hf), f);
  const Zl = pxoComp(N.zob, pxoZ(a, N.W.lf, N.eg), w),
    Zh = pxoComp(N.trap, pxoZ(b, N.W.hf, N.eg), w),
    la = pxoLadder('lp', N.lf, w, Zl),
    lb = pxoLadder('hp', N.hf, w, pxoHfLoad(N, Zh));
  const Ha = la.H,
    Hb = HC.scl(HC.mul(lb.H, pxoLpad(N, Zh)), N.inv ? -1 : 1),
    mix = (p, q) => HC.add(HC.mul(p, Ha), HC.mul(q, Hb));
  const Zin = pxoPar(la.Z, lb.Z);
  return {
    f,
    p: a.p.map((v, i) => mix(v, b.p[i])),
    Utot: mix(a.Utot, b.Utot),
    pff: mix(a.pff, b.pff),
    pff0: mix(a.pff0, b.pff0),
    Zin,
    Itot: HC.div(HC.cx(N.eg), Zin),
    ...pxoMixDrv(a, b, mix),
    pxo: { Ha, Hb },
  };
}
/** the parts list of the fitted networks: [{ what: L|C, where: series|shunt, value, unit }] for each way */
function pxoParts(N) {
  const one = (kind, vals) =>
    vals.map((v, k) => {
      const series = k % 2 === 0,
        isL = (kind === 'lp') === series;
      return {
        what: isL ? 'L' : 'C',
        where: series ? 'series' : 'shunt',
        value: isL ? v * 1000 : v * 1e6,
        unit: isL ? 'mH' : 'µF',
      };
    });
  return { lf: one('lp', N.lf), hf: one('hp', N.hf) };
}
let showDspCurve = LS.get('shl.dspCurve') !== '0';
const DSP_TYPES = [
  ['BW', 'Butterworth'],
  ['LR', 'Linkwitz-Riley'],
  ['BS', 'Bessel'],
];
const DSP_PEQ = [
  ['pk', 'Peak'],
  ['ls', 'Low shelf'],
  ['hs', 'High shelf'],
];
/** Each chamber's standing waves, from its inside size: f = c/2 · sqrt((p/L)² + (q/H)² + (r/W)²) for whole numbers
 *  p, q, r (not all 0): axial (one of them), tangential (two) and oblique (three) modes, the lowest eight up to 1 kHz.
 *  L and H are the chamber's own length and height in the side view (along and across its longest side), W the
 *  cabinet width. Those below the low-pass (all of them with no low-pass) are in the band the box plays: red. */
function boxModesHtml() {
  const chs = ((A && A.regions) || []).filter((r) => r && r.kind === 'chamber' && !r.unused && r.dims);
  if (!chs.length) return '';
  const c = 344,
    lp = dspOf(design).lp,
    top = lp && lp.on ? lp.f : Infinity,
    W = design.W;
  const rows = chs.map((r, ci) => {
    const { L, H, ux, uy } = r.dims,
      along = Math.abs(uy) > Math.abs(ux) ? 'height' : 'depth',
      across = along === 'height' ? 'depth' : 'height',
      dims = [
        [L, along],
        [H, across],
        [W, 'width'],
      ],
      modes = [];
    for (let p = 0; p <= 4; p++)
      for (let q = 0; q <= 4; q++)
        for (let s = 0; s <= 4; s++) {
          const n = [p, q, s];
          if (!p && !q && !s) continue;
          const f = (c / 2) * Math.sqrt(n.reduce((a, k, i) => a + Math.pow(k / (dims[i][0] / 1000), 2), 0));
          if (f > 1000) continue;
          const used = n.map((k, i) => (k ? dims[i][1] : null)).filter(Boolean),
            kind = used.length === 1 ? 'axial' : used.length === 2 ? 'tangential' : 'oblique';
          modes.push({ f, n, used, kind });
        }
    modes.sort((a, b) => a.f - b.f);
    // (the simulation's own, when it has the cross modes too: those, from the box as it is, side panels angled or not)
    if (r.modeList && r.modeList.length) {
      modes.length = 0;
      for (const e of r.modeList)
        modes.push({
          f: e.f,
          n: [e.q, e.x ? 1 : 0],
          used: [...(e.q ? [along] : []), ...(e.x ? [across + ' / width'] : [])],
          nk: [...(e.q ? [e.q] : []), ...(e.x ? [1] : [])],
          kind: !e.x ? 'axial' : e.q ? 'oblique' : 'across',
        });
    }
    const sim = r.modeList
      ? 'all in the simulation'
      : r.modes
        ? `the ${along} modes are in the simulation; the rest are listed only`
        : 'listed only';
    return (
      `<div class="note">${chs.length > 1 ? `Chamber ${ci + 1}: ` : ''}inside ${fmtL(L)} ${along} × ${fmtL(H)} ${across} × ${fmtL(W)} width (${sim})</div>` +
      // a small table: each mode's frequency, the directions it runs in, its kind, and whether the box plays there
      `<table class="modegrid"><thead><tr><th>Hz</th><th>Direction</th><th>Kind</th><th>In band</th></tr></thead><tbody>${modes
        .slice(0, 8)
        .map(
          (m) =>
            `<tr class="${m.f <= top ? 'in' : ''}" title="${m.kind} mode (${m.n.join(', ')})"><td>${Math.round(m.f)}</td><td>${m.used
              .map((u, k) => {
                const nk = (m.nk || m.n.filter((v) => v))[k];
                return (nk > 1 ? nk + '× ' : '') + u;
              })
              .join(' + ')}</td><td>${m.kind}</td><td>${m.f <= top ? 'yes' : ''}</td></tr>`,
        )
        .join('')}</tbody></table>`
    );
  });
  return `<div class="tunebar"><span class="tunettl" title="Standing waves inside each chamber, from its inside size (c / 2d along one wall pair, and across two or three for the diagonal modes). In band: inside the band the box plays (below its low-pass; every one when there is no low-pass). Fiberglass, bracing and where the driver sits damp or shift them.">Box modes</span>${rows.join('')}</div>`;
}
function dspBarHtml() {
  const d = dspEdit(); // (in bi-amp, the way picked on the crossover card)
  const opt = (list, v) =>
    list.map(([k, l]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${l}</option>`).join('');
  const pass = (id, lab, fl) => `<div class="dspc ${fl.on ? 'on' : ''}" data-k="${id}">
        <label class="row"><input type="checkbox" data-f="on" ${fl.on ? 'checked' : ''}><b>${lab}</b></label><select data-f="type">${opt(DSP_TYPES, fl.type)}</select>
        <select data-f="order">${[1, 2, 3, 4, 6, 8]
          .filter((n) => fl.type !== 'LR' || n % 2 === 0)
          .map((n) => `<option value="${n}" ${n === fl.order ? 'selected' : ''}>${6 * n} dB/oct</option>`)
          .join('')}</select>
        <span class="dspf"><input type="text" data-f="f" value="${fl.f}">Hz</span></div>`;
  const band = (b, i) => `<div class="dspc ${b.on && b.g ? 'on' : ''}" data-k="peq" data-i="${i}">
        <label class="row"><input type="checkbox" data-f="on" ${b.on ? 'checked' : ''}><b>PEQ ${i + 1}</b></label><select data-f="type">${opt(DSP_PEQ, b.type)}</select><button class="peqdel" data-del="${i}" title="Remove this PEQ" aria-label="Remove PEQ ${i + 1}">×</button>
        <span class="dspf"><input type="text" data-f="f" value="${b.f}">Hz</span><span class="dspf"><input type="text" data-f="g" value="${b.g}">dB</span><span class="dspf">Q<input type="text" data-f="q" value="${b.q}"></span></div>`;
  const dl = d.delay > 0 ? d.delay : 0,
    cm = (dl * HC.AIR.c) / 10; // ms → cm of path
  const align = `<div class="dspc ${dl || d.inv ? 'on' : ''}" data-k="align" title="Time and polarity for this cabinet, for lining it up with the others in the stack (and with tops at a crossover). Delay this cabinet when its sound arrives earlier than the others'.">
        <b>Delay</b><span class="dspf"><input type="text" data-f="delay" value="${+dl.toFixed(2)}">ms</span><span class="note">${dl ? `= ${cm >= 100 ? (cm / 100).toFixed(2) + ' m' : cm.toFixed(1) + ' cm'} of path` : ''}</span>
        <label class="row"><input type="checkbox" data-f="inv" ${d.inv ? 'checked' : ''}><b>Invert polarity</b></label></div>`;
  return `<div class="dspbar" data-bar="dsp"><div class="dsphead"><span class="tunettl">DSP</span><button id="dspFlat" title="Set every PEQ band to 0 dB (the bands stay)">Flat EQ</button><button id="dspOff" title="Bypass every filter">Bypass all</button><label class="row note"><input type="checkbox" id="dspCurve" ${showDspCurve ? 'checked' : ''}> curve</label></div>
      <div class="dspgrid">${pxoCardHtml()}${pass('hp', 'HPF', d.hp)}${pass('lp', 'LPF', d.lp)}${align}${d.peq.map(band).join('')}${d.peq.length < 12 ? '<button class="peqadd" id="peqAdd" title="Add a parametric EQ band">+ Add PEQ</button>' : ''}</div></div>`;
}
/** bi-amp: the power way k gets, from the Power setting through its amp level and its chain (and the input's), pink
 *  noise 20 Hz-20 kHz (equal power per octave: the mean of |H|^2 over log-spaced points) */
function wayWatts(k) {
  const w = wayW(k);
  return w >= 100 ? w.toFixed(0) + ' W' : w >= 10 ? w.toFixed(1) + ' W' : w.toFixed(2) + ' W';
}
/** the watts a chain passes of the Power setting, pink noise 20 Hz-20 kHz (k: a bi-amp way, its own chain and amp
 *  level after the input's; none: the input's alone) */
function wayW(k) {
  const x = design.pxo || {},
    g = k ? Math.pow(10, Math.min(0, +((x.ampDb || {})[k] || 0)) / 10) : 1,
    F = FREQS.filter((f) => f >= 20 && f <= 20000),
    ch = k ? wayDsp(design, k) : null,
    inp = dspOf(design);
  let s = 0;
  for (const f of F) s += HC.abs(ch ? HC.mul(HC.dspH(ch, f), HC.dspH(inp, f)) : HC.dspH(inp, f)) ** 2;
  return pw() * g * (F.length ? s / F.length : 1);
}
/** each compression driver in the cabinet against its spec sheet: the watts it gets (pink noise, from the Power
 *  setting through its amp and filters) against its AES rating, and its high-pass against its lowest crossover.
 *  [{ q (the design's driver), name, w, Pe, hp (Hz, 0: none), xo, hot, low }]. Not with a passive crossover (its
 *  parts filter the horn, not the DSP) */
var cdMemo = null;
function cdChecks() {
  if (!A || !A.net || !design.drivers) return [];
  const key = JSON.stringify([
    pw(),
    design.dsp,
    design.pxo,
    design.ways,
    design.drivers.map((q) => [q.id, q.key, q.n, q.iso]),
  ]);
  if (cdMemo && cdMemo.key === key && cdMemo.A === A) return cdMemo.v;
  const W = pxoWays(A.net.drivers, design),
    bi = !!(W && biamp(design)),
    passive = !bi && W && (design.pxo || {}).on,
    cds = design.drivers.filter((q) => {
      const s = specOf(q.key);
      return s && s.type === 'cd' && (s.Pe > 0 || s.XoMin > 0);
    }),
    unitsOf = (q) => Math.max(1, q.n || 1) * (q.iso ? 2 : 1), // (an isobaric pair: two)
    units = cds.reduce((a, q) => a + unitsOf(q), 0),
    hpOf = (ch) => (ch && ch.hp && ch.hp.on ? +ch.hp.f || 0 : 0),
    v = passive
      ? []
      : cds.map((q) => {
          const s = specOf(q.key),
            hp = Math.max(hpOf(dspOf(design)), bi ? hpOf(wayDsp(design, 'hf')) : 0),
            n = unitsOf(q),
            w = ((bi ? wayW('hf') : wayW()) * n) / Math.max(1, units); // (several: the way's watts shared)
          return {
            q,
            chains: bi ? [dspOf(design), wayDsp(design, 'hf')] : [dspOf(design)], // (what filters it)
            name: String(s.m || q.key).split(' + ')[0],
            w: w / n, // (each one's)
            Pe: s.Pe || 0,
            hp,
            xo: s.XoMin || 0,
            hot: s.Pe > 0 && w / n > s.Pe * 1.0001,
            low: s.XoMin > 0 && hp < s.XoMin,
          };
        });
  cdMemo = { key, A, v };
  return v;
}
/** is driver id a compression driver over its sheet's limits (drawn red)? */
function cdOver(id) {
  return cdChecks().some((c) => c.q.id === id && (c.hot || c.low));
}
/** the passive crossover card: only for a cabinet with two different drivers */
function pxoCardHtml() {
  const W = A && A.net ? pxoWays(A.net.drivers, design) : null;
  if (!W) return '';
  const x = Object.assign(PXO_DEF(), design.pxo || {}),
    bi = x.mode === 'biamp',
    N = !bi && x.on && curP ? pxoNet(curP, design) : null,
    P = N ? pxoParts(N) : null;
  const sw = `<span class="micseg pxomode" title="Passive: one amp channel into coils and capacitors. Bi-amp: each driver on its own amp channel, with its own DSP filters, EQ, delay and polarity.">${[
    ['passive', 'Passive'],
    ['biamp', 'Bi-amp'],
  ]
    .map(
      ([k, l]) =>
        `<button type="button" class="${(bi ? 'biamp' : 'passive') === k ? 'on' : ''}" data-xm="${k}">${l}</button>`,
    )
    .join('')}</span>`;
  const best = `<button class="pxobest" data-x="best" title="Search the crossover frequency, HF level and polarity for the flattest sum on axis${bi ? ": sets the two ways' filters" : ''} (keeps the type and slope)">Find best</button>`;
  if (bi) {
    const way = (k, l) =>
      `<button type="button" class="${dspWay === k ? 'on' : ''}" data-way="${k}" title="${k === 'in' ? 'The input: EQ for both ways together' : 'Its own amp channel'}">${esc(l)}</button>`;
    return `<div class="dspc pxo on" data-k="pxo">
      <div class="pxorow">${sw}${best}</div>
      <div class="pxorow"><span class="micseg pxoway">${way('in', 'Input')}${way('lf', W.lfName)}${way('hf', W.hfName)}</span></div>
      <div class="pxorow" title="Each driver's own amp channel: its level (0 dB or less)">Amp${[
        ['lf', W.lfName],
        ['hf', W.hfName],
      ]
        .map(
          ([k, l]) =>
            `<span class="dspf">${esc(l)}<input type="text" data-amp="${k}" value="${+(+((x.ampDb || {})[k] || 0)).toFixed(2)}">dB<span class="note" title="What this driver gets from the Power setting through its level, filters and EQ (and the input's), as the average over 20 Hz-20 kHz of pink noise">≈ ${wayWatts(k)}</span></span>`,
        )
        .join('')}</div></div>`;
  }
  const pv = (q) => `${q.what} ${q.value < 10 ? q.value.toFixed(2) : q.value.toFixed(1)} ${q.unit} ${q.where}`;
  const opt = (list, v) =>
    list.map(([k, l]) => `<option value="${k}" ${String(k) === String(v) ? 'selected' : ''}>${l}</option>`).join('');
  // the parts (one line per driver, then what is across them): on hover, not in the card
  const parts = P
    ? [
        `${W.lfName}: ${P.lf.map(pv).join(' → ')}${N.zob ? ` · Zobel ${N.zob.R.toFixed(2)} Ω + ${(N.zob.C * 1e6).toFixed(2)} µF` : ''}`,
        `${W.hfName}: ${P.hf.map(pv).join(' → ')}${N.Rs ? ` → L-pad ${N.Rs.toFixed(2)} Ω series, ${N.Rp.toFixed(2)} Ω shunt` : ''}${N.inv ? ' · wired inverted' : ''}${N.trap ? ` · trap (${N.trap.f0.toFixed(0)} Hz) ${N.trap.R.toFixed(2)} Ω + ${(N.trap.L * 1000).toFixed(2)} mH + ${(N.trap.C * 1e6).toFixed(1)} µF` : ''}${N.trapNone ? ` · no impedance peak below ${(2 * x.f).toFixed(0)} Hz for a trap` : ''}`,
      ].join('\n')
    : '';
  return `<div class="dspc pxo ${x.on ? 'on' : ''}" data-k="pxo" title="A passive crossover built from real coils and capacitors: one amp input feeding both drivers, each through a network fitted to its own impedance. Off: both drivers get the whole signal.">
      <div class="pxorow">${sw}<label class="row" title="${esc(parts || 'Coils and capacitors fitted to each driver: on hover once it is on')}"><input type="checkbox" data-x="on" ${x.on ? 'checked' : ''}><b>Passive crossover</b></label>${best}</div>
      <div class="pxorow"><select data-x="type">${opt(
        [
          ['LR', 'Linkwitz-Riley'],
          ['BW', 'Butterworth'],
        ],
        x.type,
      )}</select><select data-x="order">${opt(
        [
          [2, '12 dB/oct'],
          [4, '24 dB/oct'],
          [6, '36 dB/oct'],
          [8, '48 dB/oct'],
        ],
        x.order,
      )}</select><span class="dspf"><input type="text" data-x="f" value="${x.f}">Hz</span><span class="dspf" title="The HF driver's level: an L-pad (0 dB or less; a passive network can't add level)">HF<input type="text" data-x="hfDb" value="${+(+x.hfDb).toFixed(2)}">dB</span></div>
      <div class="pxorow"><label class="row" title="Swap the HF driver's wires"><input type="checkbox" data-x="hfInv" ${x.hfInv ? 'checked' : ''}>HF inverted</label><label class="row" title="A Zobel (series resistor and capacitor) across the woofer, cancelling its voice coil's rising impedance so its low-pass sees a near-plain resistor"><input type="checkbox" data-x="zobel" ${x.zobel ? 'checked' : ''}>Zobel</label><label class="row" title="A resonance trap (series resistor, coil and capacitor) across the HF driver, flattening its impedance peak at resonance (a compression driver's, below about twice the crossover) so its high-pass sees a near-plain resistor"><input type="checkbox" data-x="trap" ${x.trap ? 'checked' : ''}>Resonance trap</label></div>
      ${x.on && !P ? '<div class="note pxoparts">Fitting…</div>' : ''}</div>`;
}
/** Find best: the flattest on-axis sum (1/6-octave smoothed, 2.5 octaves around the crossover), searching the crossover
 *  frequency (1/6 then 1/24 octave), the HF level (0 to -24 dB) and polarity, keeping the type and slope */
function pxoFindBest() {
  if (!curP) return;
  const W = pxoWays(
    curP.drivers.map((o) => o.raw),
    design,
  );
  if (!W) return;
  const x0 = Object.assign(PXO_DEF(), design.pxo || {}),
    F = FREQS.filter((f) => f >= 100 && f <= 20000);
  // (no lower than the HF driver's horn plays: its cutoff, for a compression driver)
  const hfD = design.drivers.find((q) => q.id === (curP.drivers[W.hf[0]] || {}).raw?.id),
    hn = hfD && hornFor(hfD),
    fMin = Math.max(200, (hn && hn.fLow) || 0);
  const La = F.map((f) => pxoSolveWay(curP, f, W.lf).pff),
    Hb = F.map((f) => pxoSolveWay(curP, f, W.hf).pff);
  let fx = 1600,
    bd = Infinity;
  F.forEach((f, i) => {
    if (f < 300 || f > 8000) return;
    const dd = Math.abs(20 * Math.log10(HC.abs(La[i]) / (HC.abs(Hb[i]) + 1e-20)));
    if (dd < bd) {
      bd = dd;
      fx = f;
    }
  });
  const cost = (x) => {
    const n = x.order,
      a0 = x.f / 5.66,
      a1 = Math.min(20000, x.f * 5.66),
      sg = x.hfInv ? -1 : 1,
      gl = Math.pow(10, x.hfDb / 20),
      ii = [],
      p2 = [];
    F.forEach((f, i) => {
      if (f < a0 / 1.06 || f > a1 * 1.06) return;
      // (x.tau, bi-amp: ms of delay on the woofer's channel, or on the HF's when negative)
      const tau = x.tau || 0,
        a = HC.mul(La[i], HC.dspH({ lp: { on: true, type: x.type, order: n, f: x.f }, delay: tau > 0 ? tau : 0 }, f)),
        b = HC.scl(
          HC.mul(Hb[i], HC.dspH({ hp: { on: true, type: x.type, order: n, f: x.f }, delay: tau < 0 ? -tau : 0 }, f)),
          sg * gl,
        ),
        m = HC.abs(HC.add(a, b));
      ii.push(f);
      p2.push(m * m);
    });
    const v = [];
    ii.forEach((f) => {
      if (f < a0 || f > a1) return;
      let s = 0,
        c = 0;
      ii.forEach((g, j) => {
        const r = g / f;
        if (r > 0.944 && r < 1.059) {
          s += p2[j];
          c++;
        }
      });
      v.push(10 * Math.log10(s / c / 4e-10 + 1e-20));
    });
    if (v.length < 8) return Infinity;
    const m = v.reduce((p, q) => p + q, 0) / v.length;
    return Math.sqrt(v.reduce((p, q) => p + (q - m) * (q - m), 0) / v.length);
  };
  let out = null;
  for (let k = -12; k <= 12; k++) {
    const f = Math.round(fx * Math.pow(2, k / 6));
    if (f < fMin || f > 10000) continue;
    for (const inv of [false, true])
      for (let g = -24; g <= 0; g += 1) {
        const x = Object.assign({}, x0, { f, hfDb: g, hfInv: inv }),
          c = cost(x);
        if (!out || c < out.c) out = { c, x };
      }
  }
  if (!out) {
    flash('No crossover found.');
    return;
  }
  const x1 = out.x;
  for (let k = -4; k <= 4; k++)
    for (let g = -1; g <= 1; g += 0.25) {
      const y = Object.assign({}, x1, {
          f: Math.max(fMin, Math.round(x1.f * Math.pow(2, k / 24))),
          hfDb: Math.min(0, x1.hfDb + g),
        }),
        c = cost(y);
      if (c < out.c) out = { c, x: y };
    }
  if (biamp(design)) {
    // bi-amp: a delay on one channel too, to line the two ways up in time (the HF's horn and the woofer's setback),
    // then the frequency and level again around it
    // (under half a cycle at the crossover either way: a whole cycle later only looks lined up)
    const lim = (f) => Math.min(1, 450 / f);
    let o2 = out;
    for (let tau = -lim(out.x.f); tau <= lim(out.x.f) + 1e-4; tau += 0.01)
      for (const inv of [false, true]) {
        const y = Object.assign({}, out.x, { tau: +tau.toFixed(2), hfInv: inv }),
          c = cost(y);
        if (c < o2.c) o2 = { c, x: y };
      }
    out = o2;
    for (let k = -4; k <= 4; k++)
      for (let g = -1; g <= 1; g += 0.25)
        for (let dt = -0.04; dt <= 0.0401; dt += 0.01) {
          const y = Object.assign({}, out.x, {
              f: Math.max(fMin, Math.round(out.x.f * Math.pow(2, k / 24))),
              hfDb: Math.min(0, out.x.hfDb + g),
              tau: +((out.x.tau || 0) + dt).toFixed(2),
            }),
            c = Math.abs(y.tau) > lim(y.f) ? Infinity : cost(y);
          if (c < out.c) out = { c, x: y };
        }
  }
  commit();
  if (biamp(design)) {
    // bi-amp: the woofer's low-pass and the HF's high-pass there, the HF's level and polarity on its own channel
    const x = out.x,
      fl = { on: true, type: x.type, order: x.order, f: x.f },
      lf = wayDsp(design, 'lf'),
      hf = wayDsp(design, 'hf');
    lf.lp = { ...fl };
    hf.hp = { ...fl };
    hf.gain = Math.round(x.hfDb * 4) / 4;
    hf.inv = !!x.hfInv;
    lf.delay = x.tau > 0 ? +x.tau.toFixed(2) : 0;
    hf.delay = x.tau < 0 ? +(-x.tau).toFixed(2) : 0;
    design.pxo = Object.assign(design.pxo || PXO_DEF(), { f: x.f, hfDb: hf.gain, hfInv: hf.inv });
  } else design.pxo = Object.assign(out.x, { on: true, hfDb: Math.round(out.x.hfDb * 4) / 4 });
  changed();
  flash(
    `Crossover: ${out.x.type === 'LR' ? 'Linkwitz-Riley' : 'Butterworth'} ${out.x.order * 6} dB/oct at ${out.x.f} Hz, HF ${out.x.hfDb} dB${out.x.hfInv ? ', HF inverted' : ''}${out.x.tau ? `, ${out.x.tau > 0 ? 'woofer' : 'HF'} delayed ${Math.abs(out.x.tau).toFixed(2)} ms` : ''} (flattest on axis: ${out.c.toFixed(2)} dB rms spread).`,
  );
}
function bindPxo() {
  document.querySelectorAll('.dspc.pxo [data-xm]').forEach((b) => {
    b.onclick = () => {
      commit();
      const x = design.pxo || (design.pxo = PXO_DEF());
      x.mode = b.dataset.xm;
      if (x.mode !== 'biamp') dspWay = 'in';
      changed();
    };
  });
  document.querySelectorAll('.dspc.pxo [data-amp]').forEach((el) => {
    el.onchange = () => {
      const v = parseFloat(el.value);
      if (!isFinite(v)) return refreshLegend();
      commit();
      const x = design.pxo || (design.pxo = PXO_DEF());
      x.ampDb = Object.assign({}, x.ampDb, { [el.dataset.amp]: +clamp(v, -60, 0).toFixed(2) });
      changed();
    };
  });
  document.querySelectorAll('.dspc.pxo [data-way]').forEach((b) => {
    b.onclick = () => {
      dspWay = b.dataset.way;
      refreshSide();
    };
  });
  document.querySelectorAll('.dspc.pxo [data-x]').forEach((el) => {
    const k = el.dataset.x;
    if (k === 'best') {
      el.onclick = () => pxoFindBest();
      return;
    }
    el.onchange = () => {
      commit();
      const x = design.pxo || (design.pxo = PXO_DEF());
      if (k === 'on') x.on = el.checked;
      else if (k === 'hfInv' || k === 'zobel' || k === 'trap') {
        x[k] = el.checked;
        x.on = true;
      } else if (k === 'type') {
        x.type = el.value;
        if (x.type === 'LR' && x.order % 2) x.order += 1;
        x.on = true;
      } else if (k === 'order') {
        x.order = +el.value;
        x.on = true;
      } else {
        const v = parseFloat(el.value);
        if (!isFinite(v)) {
          refreshLegend();
          return;
        }
        if (k === 'f') x.f = Math.round(clamp(v, 100, 15000));
        else x.hfDb = +clamp(v, -30, 0).toFixed(2);
        x.on = true;
      }
      changed();
    };
  });
}
function dspChanged() {
  // (a bi-amped way's own chain is inside the solve: solved again; the input is applied after it)
  if (biamp(design) && dspWay !== 'in') return changed();
  applyDsp();
  refreshSide();
  saveSoon();
  renderCabTabs();
}
function bindDspBar() {
  document.querySelectorAll('.dspc').forEach((card) =>
    card.querySelectorAll('[data-f]').forEach((el) => {
      el.onchange = () => {
        const d = dspEdit(),
          k = card.dataset.k,
          o = k === 'peq' ? d.peq[+card.dataset.i] : d[k],
          f = el.dataset.f;
        commit();
        if (k === 'align') {
          if (f === 'inv') d.inv = el.checked;
          else {
            const v = parseFloat(el.value);
            if (!isFinite(v)) {
              el.value = d.delay || 0;
              return;
            }
            d.delay = +clamp(v, 0, 1000).toFixed(3);
          }
          dspChanged();
          return;
        }
        if (f === 'on') o.on = el.checked;
        else if (f === 'type') {
          o.type = el.value;
          if (o.type === 'LR' && o.order % 2) o.order += 1;
        } else if (f === 'order') o.order = +el.value;
        else {
          const v = parseFloat(el.value);
          if (!isFinite(v)) {
            el.value = o[f];
            return;
          }
          o[f] = f === 'f' ? clamp(v, 5, 20000) : f === 'q' ? clamp(v, 0.1, 30) : clamp(v, -30, 30);
          if (!o.on && (k !== 'peq' || (f === 'g' && o.g))) o.on = true; // editing a value switches the filter on
        }
        dspChanged();
      };
      if (el.type === 'text')
        el.onkeydown = (e) => {
          // arrow keys nudge: Hz by 1/12 octave, dB by 0.5, Q by 0.1
          if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
          e.preventDefault();
          const up = e.key === 'ArrowUp',
            v = parseFloat(el.value) || 0,
            f = el.dataset.f;
          el.value =
            f === 'delay'
              ? +Math.max(0, v + (up ? 0.1 : -0.1)).toFixed(2)
              : f === 'f'
                ? +(v * Math.pow(2, (up ? 1 : -1) / 12)).toFixed(1)
                : f === 'g'
                  ? +(v + (up ? 0.5 : -0.5)).toFixed(1)
                  : +Math.max(0.1, v + (up ? 0.1 : -0.1)).toFixed(2);
          el.onchange();
          const again = document.querySelector(
            `.dspc[data-k="${card.dataset.k}"]${card.dataset.i != null ? `[data-i="${card.dataset.i}"]` : ''} [data-f="${f}"]`,
          );
          if (again) again.focus();
        };
    }),
  );
  bindPxo();
  if ($('dspCurve'))
    $('dspCurve').onchange = (e) => {
      showDspCurve = e.target.checked;
      LS.set('shl.dspCurve', showDspCurve ? '1' : '0');
      drawChart();
      refreshLegend();
    };
  if ($('peqAdd'))
    $('peqAdd').onclick = () => {
      // a new band, at a frequency no other band uses yet
      commit();
      const d = dspEdit(),
        used = new Set(d.peq.map((b) => b.f)),
        f = [50, 40, 63, 32, 80, 25, 100, 125].find((q) => !used.has(q)) || 50;
      d.peq.push({ on: true, type: 'pk', f, g: 0, q: 2 });
      dspChanged();
    };
  document.querySelectorAll('.dspc .peqdel').forEach((b) => {
    b.onclick = () => {
      commit();
      dspEdit().peq.splice(+b.dataset.del, 1);
      dspChanged();
    };
  });
  if ($('dspFlat'))
    $('dspFlat').onclick = () => {
      commit();
      dspEdit().peq.forEach((b) => {
        b.g = 0;
      });
      dspChanged();
    };
  if ($('dspOff'))
    $('dspOff').onclick = () => {
      commit();
      const d = dspEdit();
      d.hp.on = d.lp.on = false;
      d.peq.forEach((b) => {
        b.on = false;
      });
      dspChanged();
    };
}
/** a legend item: a tick box that shows or hides its curve (remembered per tab) */
const lgItem = (key, color, label) =>
  `<label class="lgk${lgHid(key) ? ' off' : ''}" title="Show or hide this curve"><input type="checkbox" data-lg="${esc(key)}" ${lgHid(key) ? '' : 'checked'}><i style="background:${color}"></i>${label}</label>`;
/** The graph's two range sliders, thin, inside its box, each with two handles: along the bottom the frequencies
 *  shown (20 Hz to 20 kHz, log, every graph), up the right edge the SPL graph's bottom and top (20 to 160 dB). Not
 *  stepped: any value (the frequencies to 3 figures, the levels to 0.1 dB), the handles kept apart */
const fmtHz = (f) => (f >= 1000 ? +(f / 1000).toPrecision(3) + ' kHz' : +f.toPrecision(3) + ' Hz');
/** a two-handled slider on bar el: u0, u1 the handles (0-1 along it), vert (up the bar), set(k, u) moves handle k
 *  (0 low, 1 high) to u; done() when the drag ends */
function twoHandles(el, u0, u1, vert, tips, set, done) {
  const pos = (u) => (vert ? `bottom:${u * 100}%` : `left:${u * 100}%`),
    span = vert ? `bottom:${u0 * 100}%;height:${(u1 - u0) * 100}%` : `left:${u0 * 100}%;width:${(u1 - u0) * 100}%`;
  el.innerHTML = `<i class="trk"></i><i class="fill" style="${span}"></i><b class="hdl" data-k="0" style="${pos(u0)}" title="${tips[0]}"></b><b class="hdl" data-k="1" style="${pos(u1)}" title="${tips[1]}"></b>`;
  el.onpointerdown = (e) => {
    e.preventDefault();
    const r = el.getBoundingClientRect(),
      at = (ev) =>
        Math.max(0, Math.min(1, vert ? (r.bottom - ev.clientY) / r.height : (ev.clientX - r.left) / r.width)),
      u = at(e),
      // (the handle grabbed, or the nearer one; between two on top of each other, the way the drag goes)
      hk = e.target.dataset && e.target.dataset.k,
      k =
        hk != null
          ? +hk
          : Math.abs(u - u0) <= Math.abs(u - u1)
            ? u < u0
              ? 0
              : u > u1
                ? 1
                : u - u0 < u1 - u
                  ? 0
                  : 1
            : 1;
    if (hk == null) set(k, u);
    const mv = (ev) => set(k, at(ev)),
      up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        done();
      };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  };
}
function renderRangeBars() {
  const fb = $('fBar'),
    db = $('dbBar');
  if (!fb) return;
  const LF = Math.log(F_MAX / F_MIN),
    fu = (f) => Math.log(f / F_MIN) / LF,
    uf = (u) => F_MIN * Math.exp(u * LF),
    [f0, f1] = fRange();
  twoHandles(
    fb,
    fu(f0),
    fu(f1),
    false,
    [`Bottom: ${fmtHz(f0)}`, `Top: ${fmtHz(f1)}`],
    (k, u) => {
      // (to 3 figures; the two at least a fifth of an octave apart)
      const f = +uf(u).toPrecision(3),
        [a, b] = fRange(),
        gap = Math.pow(2, 0.2);
      design.fRange = k
        ? [a, Math.max(Math.min(F_MAX, a * gap), Math.min(F_MAX, f)), 1]
        : [Math.min(Math.max(F_MIN, b / gap), Math.max(F_MIN, f)), b, 1];
      renderRangeBars();
      drawChart();
    },
    () => {
      LS.set('shl.design', JSON.stringify(design));
      scheduleTransient(); // the Step and Decay tabs reach as far up as this
    },
  );
  fb.title = `The graphs show ${fmtHz(f0)} to ${fmtHz(f1)}: drag either end (20 Hz to 20 kHz)`;
  if (!db) return;
  db.hidden = tab !== 'spl';
  if (db.hidden) return;
  const [lo, hi] = dbLimits(),
    du = (v) => (v - DB_MIN) / (DB_MAX - DB_MIN);
  twoHandles(
    db,
    du(lo),
    du(hi),
    true,
    [`Bottom: ${lo} dB`, `Top: ${hi} dB`],
    (k, u) => {
      // (to 0.1 dB; the two at least 5 dB apart)
      const v = Math.round((DB_MIN + u * (DB_MAX - DB_MIN)) * 10) / 10,
        [a, b] = dbLimits();
      if (k) UI.dbHi = Math.max(a + 5, Math.min(DB_MAX, v));
      else UI.dbLo = Math.min(b - 5, Math.max(DB_MIN, v));
      renderRangeBars();
      drawChart();
    },
    () => saveUI(),
  );
  db.title = `The SPL graph runs from ${lo} dB up to ${hi} dB: drag either end (20 to 160 dB)`;
}
function refreshLegend() {
  scheduleProps(); // (the Properties editor sorts the sections below into its tabs)
  const cfg = chartCfg,
    el = $('legend');
  const parts = [];
  // (the mic's curves: one box for all of them, the Microphone panel's own SPL at the mic, the same setting)
  if (proj.mic && ['spl', 'gd'].includes(tab))
    parts.push(
      `<label class="lgk${micOn() ? '' : ' off'}" title="The Mic panel's SPL at Mic: the same setting, either box"><input type="checkbox" class="micOnLg" ${micOn() ? 'checked' : ''}><i style="background:${MICC}"></i>SPL at Mic</label>`,
    );
  if (cfg && (cfg.all || cfg.series))
    (cfg.all || cfg.series)
      .slice()
      .reverse()
      .filter((s) => !s.mic)
      .forEach((s) => parts.push(lgItem(lgKey(s), s.color, esc(s.label))));
  const s2 = cfg && (cfg.series2All || cfg.series2);
  if (s2 && s2.lines) for (const l of s2.lines) parts.push(lgItem('dsp:' + l.legend, l.color, esc(l.legend)));
  else if (s2 && s2.legend) parts.push(lgItem('dsp:' + s2.legend, s2.color, s2.legend));
  if (cfg && (cfg.bandsAll || cfg.bands))
    parts.push(
      lgItem(
        'bands',
        C.bad,
        tab === 'vel' ? 'Over the chuff limit' : (cfg.limHeatAll || []).some((h) => h.cd) ? 'Over limits' : 'Over Xmax',
      ),
    );
  if (tab === 'decay')
    parts.push(
      `<span>${T && T.all > 1 ? `All ${T.all} cabinets together at the mic, in the room with its panels. ` : ''}Long bright streaks = ringing (pipe or chamber resonance).</span><label class="row decayrng" title="How much time the plot covers, from the first sound: 60 slices spread over it. Longer shows the room's and the pipes' slow decay; shorter shows the first moments in detail.">Range <input type="range" id="decayMs" min="20" max="1000" step="10" value="${decayMs()}"><input class="num" id="decayMs_t" type="text" inputmode="decimal" value="${decayMs()}" style="width:4em"><span class="u">ms</span></label>`,
    );
  if (tab === 'gd')
    parts.push(
      `<label class="row" title="ms: how late each frequency comes out. Cycles: that delay times the frequency, how many of its own periods it is late (× 360 for degrees of phase)">Show <select id="gdUnit"><option value="ms">ms</option><option value="cyc" ${UI.gdCyc ? 'selected' : ''}>cycles</option></select></label>`,
    );
  if (tab === 'step')
    parts.push(
      `<span>${dspActive() ? 'Through the DSP filters' : 'Unfiltered (DSP off)'} · time from amplifier.</span>`,
    );
  const pc = $('pwrCol'),
    showP = !!(R && R.Re),
    pwrTab = ['spl', 'exc', 'vel'].includes(tab); // always on the left; it changes SPL, excursion and air velocity
  pc.hidden = !showP;
  if (showP) {
    if (!$('pwrRange'))
      pc.innerHTML = `<span class="pttl">Power</span><span class="pcab" id="pwrCab"></span>
        <span class="pnum"><input type="text" id="pwrNum" title="Type a wattage (2.5k works)">W</span>
        <div class="ptrack"><input type="range" id="pwrRange" min="0" max="4" step="0.005" title="Amplifier power into Re, 1 W to 10 kW (log scale). Applies to SPL, Excursion and Air velocity.">
          <div class="pticks"><span>10k</span><span>1k</span><span>100</span><span>10</span><span>1</span></div></div>
        <select id="pwrRef" class="pref" aria-label="What the watts are measured into" title="Watts into the driver's nominal impedance, as amplifiers are rated (so the slider matches your amp's spec), or into Re, the voice coil's DC resistance (Hornresp's convention: the same watts mean fewer volts)."><option value="nom"></option><option value="re">into Re</option></select>`;
    $('pwrCab').textContent = cabName();
    $('pwrCab').title = cabName() ? `Power for ${cabName()} (each cabinet has its own)` : '';
    $('pwrCab').hidden = !cabName();
    const zo = $('pwrRef').options[0];
    zo.textContent = R.bz ? `into ${zWays()} Ω` : `into ${R.Znom} Ω`;
    $('pwrRef').value = pwrRef;
    $('pwrRange').value = Math.log10(pw()).toFixed(3);
    $('pwrNum').value = +pw().toPrecision(3);
    pc.classList.toggle('idle', !pwrTab);
    pc.title = pwrTab
      ? ''
      : 'Power has no effect on this tab (the model is linear); it applies to SPL, Excursion and Air velocity.';
    if (pwrTab)
      parts.push(
        `<div class="pwrstat"><span><b>${cabName() ? esc(cabName()) + ' · ' : ''}Power ${fmtW(pw())}</b> · <span id="pwrStat">${tab === 'vel' ? portStatus() : powerStatus()}</span></span>${tab === 'spl' ? '<span class="pwrslot"></span>' : ''}</div>`, // (smoothing, Measurements and Pin curve go at its end)
      );
  }
  if (tab === 'spl')
    parts.push(
      `<span style="flex:1"></span><select id="smoothSel" aria-label="Smoothing" title="Fractional-octave smoothing of the SPL curves, as in REW: the sim and any measurement alike">${[
        [0, 'No smoothing'],
        [48, '1/48 oct'],
        [24, '1/24 oct'],
        [12, '1/12 oct'],
        [6, '1/6 oct'],
        [3, '1/3 oct'],
      ]
        .map(([v, t]) => `<option value="${v}" ${+(UI.smooth || 0) === v ? 'selected' : ''}>${t}</option>`)
        .join(
          '',
        )}</select><button id="measBtn" title="Import a REW measurement to compare with the sim">Measurements${(proj.meas || []).length ? ` (${proj.meas.length})` : ''}…</button>`,
    );
  parts.push(
    `<span style="flex:1"></span><button id="pinBtn" title="Keep this curve as a grey overlay to compare against">Pin curve</button>${pins.length || ghostOn() ? `<button id="clrPins">${pins.length ? 'Clear pins' : 'Clear before'}</button>` : ''}`,
  );
  // on the SPL tab, smoothing, Measurements and Pin curve sit at the end of the Power line
  if (tab === 'spl') {
    const pi = parts.findIndex((x) => typeof x === 'string' && x.includes('class="pwrslot"'));
    if (pi >= 0) {
      const moved = [];
      for (let k = parts.length - 1; k > pi; k--)
        if (/id="smoothSel"|id="pinBtn"/.test(parts[k]))
          moved.unshift(parts.splice(k, 1)[0].replace('<span style="flex:1"></span>', ''));
      parts[pi] = parts[pi].replace('<span class="pwrslot"></span>', `<span class="pwrtools">${moved.join('')}</span>`);
    }
  }
  if (tab === 'spl' && appMode() !== 'cabinet')
    // listening (Play, the source, the curve, the volume, the output): System mode only
    parts.push(
      `<span class="row noise" title="Play through one of the curves, on your sound card. Pink noise: a flat response sounds like plain pink noise. Tab audio: share a browser tab with its sound (Chrome or Edge mute the tab itself). In: an audio input, such as a virtual cable carrying everything this computer plays. An NPC's &quot;both ears (stereo)&quot; plays its left ear in your left channel and its right ear in your right (use headphones). Only the curve's shape is applied; Volume sets the level. It follows the curve as it changes."><button id="noiseBtn" class="${NZ && NZ.on ? 'on' : ''}" aria-pressed="${!!(NZ && NZ.on)}">${NZ && NZ.on ? '■ Stop' : '▶ Play'}</button><select id="noiseSrc" aria-label="What to play">${NZ ? noiseSrcHtml() : ''}</select>${appMode() !== 'cabinet' ? `<label class="row" title="Room reverb: play through the room's own impulse response (every reflection at its own time, each ear's own arrival times, the left speakers playing the left channel, and the reverberant tail), not just the curve's tone. A curve with no room (a cabinet, the stack) plays through the system's full response, its timing included. It takes a moment to work out (the GPU does the room); the curve's plain filter plays until then."><input type="checkbox" id="noiseAcc" ${NZ && NZ.acc ? 'checked' : ''}>Room</label>` : ''}<span class="note" id="noiseStat">${NZ && NZ.stat ? NZ.stat : ''}</span><select id="noiseSel" aria-label="Curve it plays through"></select><span class="sl noisesl"><span class="rw"><input type="range" id="noiseVol" min="-48" max="${NZ && NZ.mode !== 'noise' ? 12 : 0}" step="1" value="${NZ ? (NZ.mode !== 'noise' ? NZ.lvol : NZ.vol) : -18}" aria-label="Volume (dB)"></span></span>${NZ ? noiseOutHtml() : ''}</span>`,
    );
  const dspTabs = ['spl', 'exc', 'gd', 'step', 'decay', 'vel'];
  const lower = []; // DSP bar and target live at the top of the scrolling part of the panel
  {
    // the Mic and DSP panels (each only while ticked in the View menu; each has its own tab in the Properties editor)
    const mic = UI.showMic && (R || proj.cabs.length > 1) ? micBarHtml() + roomBarHtml() : '',
      dsp = UI.showDsp && R && dspTabs.includes(tab) ? dspBarHtml() : '';
    if (mic) lower.push(mic);
    if (dsp) lower.push(dsp);
  }
  // (this cabinet's place in the stack is under System properties, on the Properties tab)
  // (Box modes: a fold-out in the Cabinet tab's Acoustics)
  // the target curve goes with the DSP (its buttons sit under Flat EQ): only while the DSP is shown
  if (tab === 'spl' && UI.showDsp && R) {
    const T = design.target,
      run = !!tuneJob;
    lower.push(`<div class="tunebar" data-bar="target"><span class="tunettl">Target</span>
        <button id="tgCur" ${run ? 'disabled' : ''} title="Put handles on the current response, then drag them">From current</button>
        <button id="tgFlat" ${run ? 'disabled' : ''}>Flat</button>
        ${
          T
            ? `<button id="tgClear" ${run ? 'disabled' : ''}>Clear</button>
        <label class="row"><input type="checkbox" id="tgKeep" ${T.keepSize !== false ? 'checked' : ''} ${run ? 'disabled' : ''}> keep outside size</label>
        <label class="row"><input type="checkbox" id="tgLevel" ${T.level ? 'checked' : ''} ${run ? 'disabled' : ''}> match level too</label>
        ${run ? '<button id="tgStop">Stop</button>' : '<button id="tgRun" class="primary" title="Redesign the cabinet to follow the target">Auto-tune re-design</button>'}`
            : ''
        }
        <span id="tuneStatus" class="note">${T && R ? `Target miss now ${targetError(R.f, R.splRaw).toFixed(2)} dB RMS` : ''}</span></div>`);
  }
  el.innerHTML = parts.join('');
  el.querySelectorAll('.micOnLg').forEach(
    (cb) =>
      (cb.onchange = () => {
        proj.mic.on = cb.checked;
        if (proj.mic.on && !isFinite(proj.mic.x)) proj.mic.auto = true;
        simulate();
        saveProject();
        refreshLegend();
        draw();
      }),
  );
  el.querySelectorAll('[data-lg]').forEach((cb) => {
    cb.onchange = () => {
      const k = tab + ':' + cb.dataset.lg;
      UI.hideLg = UI.hideLg || {};
      if (cb.checked) delete UI.hideLg[k];
      else UI.hideLg[k] = true;
      saveUI();
      cb.closest('.lgk').classList.toggle('off', !cb.checked);
      drawChart();
    };
  });
  // (a room panel or NPC picked: its own sections, marked, go to the Properties tab; the DSP and Mic stay in theirs)
  const pick = npcSel() ? [npcBarHtml()] : panSel() ? [panelPropsHtml(), posBarHtml()] : [];
  if (!roomHold) {
    // the copies of these sections shown in the Properties editor are the old ones now: they go, the new ones go there
    document.querySelectorAll('#propsEd [data-home="legend2"]').forEach((e) => e.remove());
    $('legend2').innerHTML = pick.join('');
    for (const e of $('legend2').children) e.dataset.pick = '1';
    $('legend2').insertAdjacentHTML('beforeend', lower.join(''));
  } // a room slider in the hand: leave the bar as it is
  if ($('tgCur'))
    $('tgCur').onclick = () => {
      commit();
      targetFromCurrent();
      drawChart();
      refreshLegend();
    };
  if ($('tgFlat'))
    $('tgFlat').onclick = () => {
      commit();
      targetFlat();
      drawChart();
      refreshLegend();
    };
  if ($('tgClear'))
    $('tgClear').onclick = () => {
      commit();
      design.target = null;
      drawChart();
      refreshLegend();
    };
  if ($('tgKeep'))
    $('tgKeep').onchange = (e) => {
      design.target.keepSize = e.target.checked;
    };
  if ($('tgLevel'))
    $('tgLevel').onchange = (e) => {
      design.target.level = e.target.checked;
      refreshLegend();
    };
  if ($('tgRun')) $('tgRun').onclick = () => autoTune();
  if ($('tgStop'))
    $('tgStop').onclick = () => {
      if (tuneJob) tuneJob.stop = true;
    };
  bindMicBar();
  bindPosBar();
  bindPanelProps();
  bindNpcBar(npcSel() || (danceOn() ? micNpc() : null));

  const pr = $('pwrRange');
  if (pr) {
    const setW = (W, fromSlider) => {
      design.power = +clamp(W, 1, 10000).toPrecision(3);
      saveSoon();
      $('pwrNum').value = +pw().toPrecision(3);
      if (!fromSlider) pr.value = Math.log10(pw()).toFixed(3);
      if ($('pwrStat')) $('pwrStat').innerHTML = tab === 'vel' ? portStatus() : powerStatus();
      const b = document.querySelector('.pwrstat b');
      if (b) b.textContent = (cabName() ? cabName() + ' · ' : '') + 'Power ' + fmtW(pw());
      drawChart();
      if (!fromSlider && proj.cabs.length > 1 && proj.stack) refreshLegend(); // the stack's legend names each cabinet's power
    };
    pr.onchange = () => {
      if (proj.cabs.length > 1 && proj.stack) refreshLegend();
    };
    pr.oninput = () => setW(+Math.pow(10, +pr.value).toPrecision(2), true);
    $('pwrRef').onchange = (e) => {
      pwrRef = e.target.value === 're' ? 're' : 'nom';
      LS.set('shl.pwrRef', pwrRef);
      simulate();
    }; // re-solve: the thermal limit uses the same watts
    $('pwrNum').onchange = (e) => {
      const v = parseFloat(String(e.target.value).replace(/k/i, 'e3'));
      if (v > 0) setW(v, false);
    };
  }
  bindDspBar();
  if ($('gdUnit'))
    $('gdUnit').onchange = (e) => {
      UI.gdCyc = e.target.value === 'cyc' || undefined;
      saveUI();
      drawChart();
    };
  if ($('decayMs')) {
    // the decay plot's range: re-slice the impulse response already worked out
    let raf = 0;
    const r = $('decayMs'),
      t = $('decayMs_t');
    const apply = (v, save) => {
      UI.decayMs = Math.max(20, Math.min(1000, Math.round(+v) || 120));
      r.value = UI.decayMs;
      t.value = UI.decayMs;
      if (save) saveUI();
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (T && T.ir) {
          T.csd = computeCSD(T.decayIr || T.ir, T.fs, decayMs());
          drawChart();
        }
      });
    };
    r.oninput = () => apply(r.value, false);
    r.onchange = () => apply(r.value, true);
    t.onchange = () => apply(parseFloat(t.value), true);
  }
  if ($('smoothSel'))
    $('smoothSel').onchange = (e) => {
      UI.smooth = +e.target.value || 0;
      saveUI();
      drawChart();
      refreshLegend();
    };
  if ($('measBtn')) $('measBtn').onclick = measDialog;
  renderRangeBars();
  $('pinBtn').onclick = () => {
    if (!R) return;
    pins.push({ name: `${design.name} #${pins.length + 1}`, ...rCurves() });
    if (pins.length > 5) pins.shift();
    drawChart();
    refreshLegend();
  };
  if ($('clrPins'))
    $('clrPins').onclick = () => {
      pins = [];
      ghost = null;
      drawChart();
      refreshLegend();
      widthNote();
    };
  bindNoise();
}
