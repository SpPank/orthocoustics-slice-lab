// src/app/06-simulation.js: analyse(): design -> HornGeom network (A) -> HornCore solve -> results (R). DSP filters,
// drive level, port noise limits, the power and port status lines, quantizing to buildable sizes.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- analysis + simulation
let A = null,
  R = null,
  T = null,
  gen = 0,
  pins = [];
// The response before the current run of cabinet-width changes, drawn dashed behind the live curve: width moves the
// curve by a dB or two, which is easy to miss without something to compare against. Any other edit drops it.
let ghost = null;
const sigNoW = () =>
  JSON.stringify({
    ...design,
    W: 0,
    ui: 0,
    seq: 0,
    target: 0,
    fRange: 0,
    paths: design.autoPaths ? 0 : design.paths,
  }); // everything that shapes the response, except the width
/** a copy of the response's curves (the width's "before" curve, a pinned curve) */
function rCurves() {
  return { f: R.f, spl: R.spl.slice(), ze: R.ze.slice(), x: R.x.slice(), gd: R.gd.slice(), max: R.maxSpl.slice() };
}
function ghostSnap() {
  if (ghost || !R) return;
  ghost = { W: design.W, sig: sigNoW(), name: `Before: ${fmtL(design.W)} wide`, ...rCurves() };
}
const ghostOn = () => (ghost && R && ghost.W !== design.W ? ghost : null);
/** pinned curves plus the width "before" curve, each with its colour */
const overlays = () => {
  const g = ghostOn(),
    o = pins.map((q, i) => ({ ...q, col: pinCol(i) }));
  if (g) o.push({ ...g, col: C.muted, dash: [6, 4] });
  return o;
};
/** biggest SPL difference from the "before" curve, 20-200 Hz */
function ghostDelta() {
  const g = ghostOn();
  if (!g) return null;
  let best = null;
  R.f.forEach((f, i) => {
    if (f < 20 || f > 200) return;
    const d = R.spl[i] - g.spl[i];
    if (!best || Math.abs(d) > Math.abs(best.d)) best = { f, d };
  });
  return best && { ...best, W: g.W };
}
const libFn = (key, d) => hrOf(key, d && d.cdk); // (d: the placed driver: a coaxial woofer's screwed-on compression driver)
libFn.horn = hornFor; // the geometry asks which horn a compression driver is on
libFn.setback = (d) => driverSetback(d); // and how far behind the baffle face a cone sounds from
libFn.gap = (d, des) => coneGap(d, des); // and the air between its cone and a surface close in front (39-feet.js)
function analyse() {
  try {
    A = HG.analyse(design, libFn);
  } catch (e) {
    console.error(e);
    A = {
      warnings: ['Geometry error: ' + e.message],
      quads: design.panels.map((p) => HG.panelQuad(p, design.t)),
      paths: [],
      regions: [],
    };
  }
  regionImg = null;
  if (ghost && ghost.sig !== sigNoW()) ghost = null; // something other than the width changed
  simulate();
}
const FREQS = HC.logFreqs(10, 20000, 600); // 10 Hz - 20 kHz, about 55 points an octave
function dspOf(d) {
  if (!d.dsp) {
    const xo = d.xover || {};
    d.dsp = {
      hp: { on: !!(xo.on && xo.hp > 0), type: 'LR', order: 4, f: xo.hp || 25 },
      lp: { on: !!(xo.on && xo.lp > 0), type: 'LR', order: 4, f: xo.lp || 100 },
      peq: [],
      gain: 0,
      v: 2,
    };
    delete d.xover;
  }
  if (!d.dsp.v) {
    d.dsp.peq = (d.dsp.peq || []).filter((b) => b.g);
    d.dsp.v = 2;
  } // PEQs are added as needed: drop the empty slots
  return d.dsp;
}
const dspActive = () => {
  const d = dspOf(design);
  return d.hp.on || d.lp.on || d.peq.some((b) => b.on && b.g) || !!d.gain || !!d.inv || d.delay > 0;
};
function xoverH(f) {
  return HC.dspH(dspOf(design), f);
}
/** re-apply the DSP chain to the stored raw response (no acoustic re-solve) */
function applyDsp() {
  if (!R || !R.Hraw) return;
  ghost = null;
  const F = R.f.map((f) => xoverH(f));
  R.H = R.Hraw.map((h, i) => HC.mul(h, F[i]));
  if (R.HptsRaw) R.Hpts = R.HptsRaw.map((a, i) => mulF(a, F[i])); // the volume's points through the new filters too (the stack averages them)
  if (R.HmicRaw) R.Hmic = R.HmicRaw.map((h, i) => HC.mul(h, F[i])); // and what the mic hears
  R.spl = R.H.map((h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20));
  R.x = R.xRaw.map((v, i) => v * HC.abs(F[i]));
  R.vel = R.velRaw.map((a, i) => a.map((v) => v * HC.abs(F[i])));
  R.gd = groupDelay(R.f, R.H);
  gen++;
  T = null;
  if (['step', 'decay'].includes(tab)) scheduleTransient(); // cancel any time-response job using the old filters
}
/** nominal impedance the amp sees for a cabinet's first driver group: the datasheet's, else the standard value that fits Re
 *  (Re ≈ 0.6–0.95 × nominal), times the wiring */
function nominalZ(d, drv0) {
  const dd = (drv0 && d.drivers.find((q) => q.id === drv0.id)) || d.drivers[0];
  if (!dd) return 0;
  const s0 = specOf(dd.key);
  if (!s0 || !(s0.Re > 0)) return 0;
  const z1 =
    s0.Z > 0
      ? s0.Z
      : [2, 4, 8, 16].reduce(
          (b, N) => (Math.abs(Math.log(s0.Re / N / 0.75)) < Math.abs(Math.log(s0.Re / b / 0.75)) ? N : b),
          4,
        );
  const nn = Math.max(1, (drv0 ? drv0.n : dd.n) | 0),
    ser = (drv0 ? drv0.wiring : dd.wiring) === 'series',
    zg = ser ? z1 * nn : z1 / nn; // this spot's drivers
  // several drivers of the same model in the cabinet: wired as the cabinet says (series adds, parallel divides)
  const same = !drv0 && d.drivers.length > 1 && d.drivers.every((q) => q.key === dd.key);
  if (!same) return +zg.toPrecision(3);
  const zs = d.drivers.map((q) => (q.wiring === 'series' ? z1 * Math.max(1, q.n | 0) : z1 / Math.max(1, q.n | 0)));
  return +(d.wiring === 'series' ? zs.reduce((a, v) => a + v, 0) : 1 / zs.reduce((a, v) => a + 1 / v, 0)).toPrecision(
    3,
  );
}
/** simulate once, soon: the room's answers for several cabinets often come in together, and each would otherwise
 *  re-solve and redraw everything on its own, one after another */
let simSoonT = 0;
function simulateSoon() {
  if (!simSoonT)
    simSoonT = setTimeout(() => {
      simSoonT = 0;
      simulate();
    }, 0);
}
function simulate() {
  gen++;
  T = null;
  if (!A || !A.net || !A.net.drivers.length) {
    R = null;
    if (proj.cabs.length > 1) micUpdate();
    refreshSide();
    return;
  } // no driver here: the room (and an absorber in it) still counts for the others
  const net = A.net;
  if (!net.radiators.length && !net.drivers.some((d) => d.front === 'air' || d.rear === 'air')) {
    R = null;
    refreshSide();
    return;
  }
  let Pp;
  try {
    Pp = HC.prepare(net);
  } catch (e) {
    R = null;
    A.warnings.push('Network error: ' + e.message);
    refreshSide();
    return;
  }
  const out = {
    f: FREQS,
    Hpts: null,
    spl: [],
    splRaw: [],
    H: [],
    Hraw: [],
    velRaw: [],
    ze: [],
    zePh: [],
    x: [],
    xRaw: [],
    vel: [],
    ra: [],
    xa: [],
    W: [],
    sheetDb: [], // what the spec sheets' curves add (solveCab), for the T/S-only curve
  };
  // (the reference driver: the first the amp drives, not a passive radiator)
  const drv0 = net.drivers.find((q) => !q.pr) || net.drivers[0],
    k0 = net.drivers.indexOf(drv0),
    prK = net.drivers.map((q, k) => (q.pr ? k : -1)).filter((k) => k >= 0);
  const hr0 = HC.compositeDriver(drv0.d, drv0.n || 1, drv0.wiring);
  micUpdate();
  curGeo = micOn() ? radGeo(design, A, Pp) : null;
  if (curGeo && room) {
    if (gpuStarting()) return;
    const myGen = gen;
    if (
      gpuRoom(curGeo, FREQS, () => {
        if (myGen === gen) simulateSoon();
      }) === 'pending'
    )
      return;
  }
  // the network at every frequency on the GPU (36-gpu-acoustics.js): its answer in, or simulate runs again when it is
  if (gaPrep(Pp, design, FREQS) === 'pending') return;
  const nCop = solveCopies(design), // (Cabinet mode: one copy; System mode: every copy)
    vpts = curGeo && room ? micPts() : null;
  curP = Pp; // (its passive crossover's parts show in the DSP bar)
  for (const f of FREQS) {
    const s = solveCab(Pp, f, design);
    out.sheetDb.push(20 * Math.log10((HC.abs(s.pff) + 1e-30) / (HC.abs(s.pff0 || s.pff) + 1e-30)));
    // only the mics hear the room: the cabinet's own curve is the one with the mic off (1 m, its copies in phase);
    // what the mic hears (or the volume's / the ears' points) is kept beside it for the mic curves
    let ps = null,
      pm = null;
    if (curGeo && vpts) {
      ps = micPAll(s, curGeo, f, vpts);
      pm = rmsF(ps);
    } // averaged over the mic volume
    else if (curGeo) pm = micP(s, curGeo, f); // what the mic hears
    if (nCop > 1) s.pff = HC.scl(s.pff, nCop); // the copies add in phase at one point
    const F = xoverH(f),
      aF = HC.abs(F);
    const p = HC.mul(s.pff, F);
    out.H.push(p);
    out.Hraw.push(s.pff);
    if (pm) {
      (out.HmicRaw || (out.HmicRaw = [])).push(pm);
      (out.Hmic || (out.Hmic = [])).push(HC.mul(pm, F));
    }
    if (ps) {
      (out.HptsRaw || (out.HptsRaw = [])).push(ps);
      (out.Hpts || (out.Hpts = [])).push(mulF(ps, F));
    } // the volume's points, before and after the DSP
    out.splRaw.push(20 * Math.log10(HC.abs(s.pff) / 2e-5 + 1e-20));
    if (s.ways) {
      // (bi-amp: each way's own SPL, through the input's DSP too)
      const w = (q) => 20 * Math.log10((HC.abs(q) * nCop * aF) / 2e-5 + 1e-20);
      (out.splLf || (out.splLf = [])).push(w(s.ways.lf));
      (out.splHf || (out.splHf = [])).push(w(s.ways.hf));
      // (and each driver unfiltered: no DSP at all, the input's or its way's)
      const wr = (q) => 20 * Math.log10((HC.abs(q) * nCop) / 2e-5 + 1e-20);
      (out.splLfRaw || (out.splLfRaw = [])).push(wr(s.waysRaw.lf));
      (out.splHfRaw || (out.splHfRaw = [])).push(wr(s.waysRaw.hf));
    }
    out.spl.push(20 * Math.log10(HC.abs(p) / 2e-5 + 1e-20));
    out.ze.push(HC.abs(s.Zin));
    out.zePh.push((HC.arg(s.Zin) * 180) / Math.PI);
    // (the drivers' cone excursion; the passive radiators' apart: xPr, and how near their Xmax: xPrK, 1 = at it)
    const xr = Math.max(0, ...s.drv.filter((d, k) => !prK.includes(k)).map((d) => HC.abs(d.x))) * 1000 * Math.SQRT2;
    out.xRaw.push(xr);
    out.x.push(xr * aF);
    if (prK.length) {
      const xp = prK.map((k) => HC.abs(s.drv[k].x) * 1000 * Math.SQRT2),
        xk = prK.map((k, j) => xp[j] / Math.max(1e-9, net.drivers[k].d.Xmax || Infinity));
      (out.xPrRaw || (out.xPrRaw = [])).push(Math.max(...xp));
      (out.xPr || (out.xPr = [])).push(Math.max(...xp) * aF);
      (out.xPrK || (out.xPrK = [])).push(Math.max(...xk));
    }
    const vr = s.rad.map((r) => (HC.abs(r.U) / r.S) * Math.SQRT2);
    out.velRaw.push(vr);
    out.vel.push(vr.map((v) => v * aF));
    const d0 = s.drv[k0];
    const Zf = HC.div(d0.pf, HC.scl(d0.u, hr0.Sd));
    const zn = HC.scl(Zf, hr0.Sd / (HC.AIR.rho * HC.AIR.c));
    out.ra.push(zn.r);
    out.xa.push(zn.i);
  }

  out.radLabels = Pp.radiators.map((r) => r.label);
  out.ports = portInfo(Pp.radiators);
  out.ports.forEach((p, k) => {
    if (p && p.k !== 1) {
      out.velRaw.forEach((a) => {
        a[k] *= p.k;
      });
      out.vel.forEach((a) => {
        a[k] *= p.k;
      });
    }
  });
  // group delay
  out.gd = groupDelay(out.f, out.H);
  // max SPL
  // (the cone driver's limits: the first driver with an Xmax, not a compression driver listed first)
  const dX =
      design.drivers.find((d) => !isPR(specOf(d.key)) && (specOf(d.key) || {}).Xmax > 0) ||
      design.drivers.find((d) => !isPR(specOf(d.key))) ||
      design.drivers[0],
    spec = specOf(dX && dX.key) || {};
  // (how many of that driver: not the cabinet's other drivers, a horn beside a woofer, say)
  const n =
    design.drivers.filter((d) => dX && d.key === dX.key).reduce((a, d) => a + (d.n || 1) * (d.iso ? 2 : 1), 0) || 1;
  const Pe = (spec.Pe || 0) * n,
    Xmax = spec.Xmax || 0,
    eg = net.eg || design.eg || 2.83; // the voltage this solve ran at
  const Rec = hr0.Re;
  out.maxTh = [];
  out.maxX = [];
  out.maxPort = [];
  out.maxSpl = [];
  const hasPort = out.ports.some(Boolean);
  const zTh = pwrRef === 're' ? Rec : nominalZ(design, drv0) || Rec;
  for (let i = 0; i < FREQS.length; i++) {
    const vTh = Pe > 0 ? Math.sqrt(Pe * zTh) : Infinity; // the rating in the same watts as the Power slider
    let vX = Xmax > 0 ? (eg * Xmax) / Math.max(1e-9, out.xRaw[i]) : Infinity;
    // (a passive radiator reaching its own Xmax first limits it too)
    if (out.xPrK && out.xPrK[i] > 0) vX = Math.min(vX, eg / out.xPrK[i]);
    let vP = Infinity; // drive voltage at which the first port reaches its noise limit
    out.ports.forEach((p, k) => {
      if (p) vP = Math.min(vP, (eg * portLimit(p, FREQS[i])) / Math.max(1e-9, out.velRaw[i][k]));
    });
    const base = out.splRaw[i] - 20 * Math.log10(eg);
    out.maxTh.push(isFinite(vTh) ? base + 20 * Math.log10(vTh) : NaN);
    out.maxX.push(isFinite(vX) ? base + 20 * Math.log10(vX) : NaN);
    out.maxPort.push(hasPort && isFinite(vP) ? base + 20 * Math.log10(vP) : NaN);
    out.maxSpl.push(base + 20 * Math.log10(Math.min(vTh, vX, vP)));
  }
  out.Pe = Pe;
  out.Xmax = Xmax;
  out.n = n;
  out.Re = Rec;
  out.eg = eg;
  out.Xlim = spec.Xlim > Xmax ? spec.Xlim : 0;
  out.XlimK = spec.XlimK || 'Xlim';
  // nominal impedance of what the amp sees: the datasheet's, else the standard value that fits Re (Re ≈ 0.6–0.95 × nominal)
  out.Znom = nominalZ(design, drv0) || Rec;
  // (bi-amp: each amp into its own way, woofer and horn: their impedances, for the labels)
  try {
    const BW = biamp(design) && !net.series ? pxoWays(net.drivers, design) : null;
    out.bz = BW ? biampZ(Pp, design, BW) : null;
    if (out.bz && out.bz.ref === 1 && out.bz.lf === 1) out.bz = null;
  } catch (e) {
    out.bz = null;
  }
  R = out;
  const e1 = +Math.sqrt(Rec).toFixed(4); // reference drive: 1 W into Re
  if (!design.ref1W) {
    shiftTarget(20 * Math.log10(e1 / eg));
    design.ref1W = true;
  } // older designs kept the target at their own voltage
  if (e1 !== eg) {
    scaleR(e1 / eg);
    design.eg = e1;
  }
  refreshSide();
  if (['step', 'decay'].includes(tab)) scheduleTransient();
}
// ---- drive level: the model is linear, so a new power just rescales every response (no re-solve)
const fmtW = (w) =>
  w >= 1000
    ? +(w / 1000).toPrecision(w >= 10000 ? 3 : 2) + ' kW'
    : w >= 10
      ? Math.round(w) + ' W'
      : +w.toPrecision(2) + ' W';
// Power is per cabinet (design.power, W): each cabinet in a project has its own amp. Every stored result is at 1 W into Re.
const pw = () => (design && design.power > 0 ? design.power : 1);
/** the on-screen cabinet's name, for labelling its own controls; '' when the project has only one cabinet */
const cabName = () => (proj.cabs.length > 1 ? design.name || 'Cabinet ' + (proj.active + 1) : '');
// Watts on the Power slider mean V² / Z. Amplifiers are rated into the nominal load (4 or 8 Ω), so that is the
// default; 'Re' is Hornresp's convention (more watts for the same volts, since Re is below nominal).
let pwrRef = LS.get('shl.pwrRef') === 're' ? 're' : 'nom';
const zPwr = () => (R && R.Re ? (pwrRef === 're' ? R.Re : R.Znom || R.Re) : 8);
const zLabel = () =>
  R && R.Re
    ? R.bz
      ? `${zWays()} Ω ${pwrRef === 're' ? '(Re)' : 'nominal'}`
      : pwrRef === 're'
        ? `${R.Re.toFixed(2)} Ω (Re)`
        : `${R.Znom} Ω nominal`
    : '';
/** bi-amp: the woofer's and the horn's impedance, "8/16" */
const zWays = () => {
  const f = (v) => +v.toPrecision(pwrRef === 're' ? 3 : 2);
  return `${f(R.bz.lf)}/${f(R.bz.hf)}`;
};
/** the drive's volts at W watts: one, or bi-amp each amp's ("2.8/4.0") */
const vAt = (W, dp = 1) =>
  R && R.bz ? `${Math.sqrt(W * R.bz.lf).toFixed(dp)}/${Math.sqrt(W * R.bz.hf).toFixed(dp)}` : egAt(W).toFixed(dp);
const egAt = (W) => Math.sqrt(W * zPwr());
/** voltage factor from the stored results (1 W into Re) to the slider's power */
const kAmp = () => (R && R.Re ? Math.sqrt((pw() * zPwr()) / R.Re) : Math.sqrt(pw()));
const driveLabel = (W) => (R && R.Re ? `${fmtW(W)} (${vAt(W, 2)} V)` : `${design.eg} V`);
const pdB = () => (tab === 'spl' ? 20 * Math.log10(kAmp()) : 0);
function shiftTarget(dB) {
  if (design.target && dB) design.target.pts = design.target.pts.map((q) => [q[0], +(q[1] + dB).toFixed(2)]);
}
/** the model is linear: a new drive voltage just rescales every response */
function scaleR(k) {
  const dB = 20 * Math.log10(k);
  R.spl = R.spl.map((v) => v + dB);
  R.splRaw = R.splRaw.map((v) => v + dB);
  for (const k2 of ['splLf', 'splHf', 'splLfRaw', 'splHfRaw']) if (R[k2]) R[k2] = R[k2].map((v) => v + dB); // (bi-amp)
  R.H = R.H.map((h) => HC.scl(h, k));
  if (R.Hraw) R.Hraw = R.Hraw.map((h) => HC.scl(h, k));
  if (R.velRaw) R.velRaw = R.velRaw.map((a) => a.map((v) => v * k));
  R.x = R.x.map((v) => v * k);
  R.xRaw = R.xRaw.map((v) => v * k);
  for (const k2 of ['xPr', 'xPrRaw', 'xPrK']) if (R[k2]) R[k2] = R[k2].map((v) => v * k); // (passive radiators)
  R.vel = R.vel.map((a) => a.map((v) => v * k));
  R.eg *= k;
  if (R.Hpts) R.Hpts = R.Hpts.map((a) => a.map((v) => v * k));
  if (R.HptsRaw) R.HptsRaw = R.HptsRaw.map((a) => a.map((v) => v * k)); // and the volume's points
  if (R.Hmic) R.Hmic = R.Hmic.map((h) => HC.scl(h, k));
  if (R.HmicRaw) R.HmicRaw = R.HmicRaw.map((h) => HC.scl(h, k)); // and the mic's
}
// ---- port noise ("chuffing") limit, one per port.
// Air peels off a port's edges once its stroke per cycle (v / ω) gets long compared with the port's size
// (a Strouhal criterion, St = ωL / v; Peters, Roozen et al.). So the speed a port can take before it chuffs
// rises with the frequency it works at and with its narrow dimension h:  v_lim = ω · c · h, capped.
// c is calibrated so a 50 mm square-cut slot at 40 Hz gives Young's 10 m/s for straight ports; rounded ends
// give the usual 17 m/s guide there, and a proper flare about 10 dB more than straight (Bezzola et al. 2019
// found 10–16 dB). A rule of thumb for where noise starts, not a flow simulation.
// K is the edge's flow-loss coefficient for the compression estimate (below): what one pass of air through the port
// loses, in velocity heads ½ρv² at its narrowest point. Each half cycle one end is an inlet and the other an exit, so
// K = inlet + exit, from the steady-flow minor-loss tables (Idelchik, Handbook of Hydraulic Resistance; Crane TP-410;
// Munson, Fluid Mechanics, fig. 8.22): a sharp square-edged inlet 0.5, a well-rounded one (r ≥ 0.15–0.2 × size) about
// 0.04, and an exit 1.0 of the head at the exit. Square-cut: 0.5 + 1.0 = 1.5. Rounded: 0.04 + about 0.55 (a roundover
// widens the exit a little). Flared: 0.04 + 0.25 (a flare that doubles the area at the exit, (½)² of the head).
const EDGES = {
  square: { c: 0.8, cap: 30, K: 1.5, name: 'Square-cut', tip: 'plain board edges at both ends' },
  round: { c: 1.35, cap: 40, K: 0.6, name: 'Rounded', tip: 'about a ¾" (19 mm) roundover on both ends' },
  flare: {
    c: 2.5,
    cap: 60,
    K: 0.3,
    name: 'Flared',
    tip: 'a smooth flare at both ends, radius about the slot height or more',
  },
};
/** How a port's ends are finished, read from the boards: the bevelled corners (right-click a free board corner) at
 *  its openings. Each corner at an opening counts by how big its bevel is against the slot's height (a rounded one
 *  fully, a straight chamfer at 60 %); an opening's ends are averaged, and the worse of the two openings sets the
 *  port. 0 is square-cut (Young's 10 m/s for a 50 mm slot at 40 Hz), a 19 mm roundover on a 50 mm slot comes out near
 *  the common rounded figure, and a bevel as big as the slot is a full flare. {c, cap, x: 0..1, name} */
function portEdge(pid) {
  if (typeof pid === 'string' && pid.startsWith('gap:')) return { ...EDGES.square, x: 0, name: 'gap' }; // (a cone's gap)
  const sq = EDGES.square,
    fl = EDGES.flare,
    P = A && (A.paths || []).find((q) => q.src.id === pid);
  if (typeof pid === 'string' && pid.startsWith('tube:')) {
    // a round port: each end counts by its flare against the bore (a round one fully, a straight one at 60 %, as a
    // board's bevel against a slot), and the worse end sets the port
    const tb = (design.tubes || []).find((q) => 'tube:' + q.id === pid);
    const xe = (end) => {
        const f = tb ? tubeFlare(tb, end) : { mm: 0, shape: 0 };
        return Math.min(1, (f.mm / ((tb && tb.d) || 100)) * (1 - 0.4 * f.shape));
      },
      x = tb ? Math.min(xe('o'), xe('i')) : 0;
    return {
      c: sq.c + (fl.c - sq.c) * x,
      cap: sq.cap + (fl.cap - sq.cap) * x,
      K: sq.K + (fl.K - sq.K) * x,
      x,
      name: x < 0.03 ? 'square-cut' : x > 0.97 ? 'flared' : `flared ${Math.round(x * 100)} %`,
    };
  }
  if (!P || !P.endInfo) return { ...sq, x: 0, name: 'square-cut' };
  const keys = ['1+', '2+', '2-', '1-'];
  const xs = [];
  for (const e of P.endInfo) {
    if (!e || e.closed) continue;
    const q = e.at || e.smp;
    if (!q || !isFinite(q.dL0) || !isFinite(q.dR0)) continue;
    const h = q.dL0 + q.dR0,
      sides = [
        { x: q.x + q.nx * q.dL0, y: q.y + q.ny * q.dL0 },
        { x: q.x - q.nx * q.dR0, y: q.y - q.ny * q.dR0 },
      ];
    const got = [],
      seen = [];
    for (const p of design.panels) {
      const corners = HG.panelQuad(p, design.t),
        reach = 0.75 * (p.t || design.t) + 4;
      corners.forEach((c, i) => {
        // a bevelled corner is found by its cut (a bevel moves the opening's edge in, away from the square corner),
        // a square one by its point
        const cut = HG.cornerCut(p, design.t, i, corners),
          dist = (s) =>
            cut
              ? Math.min(
                  ...cut.map((v, k) =>
                    k ? hyp(...((n) => [n.x - s.x, n.y - s.y])(nearestOnSeg(s.x, s.y, cut[k - 1], v))) : Infinity,
                  ),
                )
              : hyp(c.x - s.x, c.y - s.y);
        if (!sides.some((s) => dist(s) < reach)) return;
        if (seen.some((q) => hyp(q.x - c.x, q.y - c.y) < 1)) return; // (a mitre's corner: on both boards, counted once)
        seen.push(c);
        const b = p.bev && p.bev[keys[i]];
        if (!cut || !b || !(b.mm > 0)) return void got.push(0);
        const shape = b.shape == null ? 1 : b.shape;
        got.push(Math.min(1, (b.mm / h) * (1 - 0.4 * shape)));
      });
    }
    const xTB = got.length ? got.reduce((a, v) => a + v, 0) / got.length : 0;
    // an opening on the cabinet's outside: its two short ends are the side panels' inside corners there (rounded over
    // in the Top / Front views, design.sideBev), counted by their share of the opening's edge (h each against W)
    const cb = cabBounds(),
      tol = 2 * design.t,
      end = !cb
        ? null
        : Math.abs(q.x - cb.x0) < tol
          ? 'x0'
          : Math.abs(q.x - cb.x1) < tol
            ? 'x1'
            : Math.abs(q.y - cb.y0) < tol
              ? 'y0'
              : Math.abs(q.y - cb.y1) < tol
                ? 'y1'
                : null;
    if (end) {
      const xS =
          [0, 1]
            .map((sd) => sideBev(`${sd}${end}i`))
            .reduce((a, b) => a + Math.min(1, (b.mm / h) * (1 - 0.4 * b.shape)), 0) / 2,
        W = design.W;
      xs.push((xTB * W + xS * h) / (W + h));
    } else xs.push(xTB);
  }
  const x = xs.length ? Math.min(...xs) : 0;
  return {
    c: sq.c + (fl.c - sq.c) * x,
    cap: sq.cap + (fl.cap - sq.cap) * x,
    K: sq.K + (fl.K - sq.K) * x,
    x,
    name: x < 0.03 ? 'square-cut' : x > 0.97 ? 'flared' : `bevelled ${Math.round(x * 100)} %`,
  };
}
const portLimit = (p, f) => {
  const E = portEdge(p.pid);
  return Math.min(E.cap, 2 * Math.PI * f * E.c * p.h);
};
/** per radiator: the path it belongs to, where its speed is measured and the size that sets its limit (null for cones) */
function portInfo(rads) {
  const W = design.W;
  return rads.map((r) => {
    // a cone close to a surface: the ring its air leaves through (39-feet.js), judged as a square-cut port by the gap
    if (r.gapA > 0 && r.gap)
      return {
        pid: 'gap:' + r.did,
        gap: r.did,
        port: true,
        name: r.gap.name,
        k: r.S / r.gapA,
        h: r.gap.h / 1000,
        hMm: r.gap.h,
      };
    // a round port: the same air all along, judged by its diameter
    const mt = /tube (\d+) (start|end)/.exec(r.label || '');
    if (mt) {
      const tb = (design.tubes || []).find((q) => q.id === +mt[1]);
      if (!tb) return null;
      const d = tb.d || 100;
      return { pid: 'tube:' + tb.id, tube: tb.id, port: true, k: 1, h: d / 1000, hMm: d };
    }
    const m = /path (\d+) (start|end)/.exec(r.label || '');
    if (!m) return null;
    const P = (A.paths || []).find((q) => q.src.id === +m[1]);
    if (!P) return null;
    const len = P.sB - P.sA || P.m.L;
    // a short path or a vent into a chamber carries the same air all along, so it is fastest at its narrowest
    // point; a long horn path is judged at its mouth
    const port = len <= 500 || (P.ends || []).some((e) => e.endCorr);
    const inside = P.m.samples.filter((q) => q.s >= P.sA - 1 && q.s <= P.sB + 1 && q.h > 0);
    const hMin = inside.length ? Math.min(...inside.map((q) => q.h)) : (r.S * 1e6) / W;
    const hAt = port ? hMin : (r.S * 1e6) / W;
    return {
      pid: P.src.id,
      port,
      k: port ? clamp(r.S / ((hAt * W) / 1e6), 1, 50) : 1,
      h: Math.min(hAt, W) / 1000,
      hMm: hAt,
    };
  });
}
/** speed / limit per radiator at each frequency, at the current power */
const portRatio = (k, kv) => R.f.map((f, i) => (R.vel[i][k] * kv) / portLimit(R.ports[k], f));
// ---- port compression: the output a port loses at high drive to its flow loss (a model, not a measurement).
// Air through a port loses Δp = ½ρK·v|v| at its ends (jet / orifice loss, K from the edges: EDGES above). For a sine
// flow of peak speed V the fundamental of that is a resistance R = (4/3π)·ρ·K·V / S (acoustic ohms; the describing
// function of v|v|, 8/3π of the quasi-steady ½ρKV), S and V at the port's narrowest point. It goes in series with the
// port's radiation (HC.solveAt opts.rx). V depends on R, so each frequency is solved a few times: start from the
// linear speed, then step to the geometric mean of the speed assumed and the speed that comes out, until it settles.
// The loss is the SPL against the linear solve at the same drive. Only this cabinet, free field; the linear results
// (R, the tests) are untouched.
const COMP_RHO = 1.205;
let compC = null;
/** {loss: dB per frequency (≤ 0), worst: {f, dB}} at the slider's power, or null without ports; cached per solve and power */
function portComp() {
  if (!R || !R.ports || !R.ports.some((p) => p && p.port) || !curP) return null;
  const key = `${gen}|${pw()}|${pwrRef}`;
  if (compC && compC.key === key) return compC.v;
  const P = curP,
    rads = P.radiators,
    egS = P.net.eg != null ? P.net.eg : 2.83,
    kv0 = (kAmp() * Math.sqrt(R.Re)) / egS, // the slider's volts over the volts each solve runs at
    ports = R.ports
      .map((p, k) => (p && p.port ? { k, K: portEdge(p.pid).K, Sn: rads[k].S / p.k, kn: p.k } : null))
      .filter(Boolean);
  // peak speed at the narrowest point of each port, at the real drive
  const speeds = (s, kv) => ports.map((q) => ((HC.abs(s.rad[q.k].U) * Math.SQRT2) / rads[q.k].S) * q.kn * kv);
  const loss = [];
  let worst = { f: R.f[0], dB: 0 };
  const [f0, f1] = fRange();
  R.f.forEach((f, i) => {
    const kv = kv0 * HC.abs(xoverH(f)),
      s0 = solveCab(P, f, design);
    let V = speeds(s0, kv);
    if (Math.max(...V) < 0.05) return void loss.push(0); // under 0.05 m/s the loss is a few thousandths of a dB
    let s = s0;
    for (let it = 0; it < 12; it++) {
      const rx = rads.map(() => 0);
      ports.forEach((q, j) => {
        rx[q.k] = ((4 / (3 * Math.PI)) * COMP_RHO * q.K * V[j]) / q.Sn;
      });
      s = solveCab(P, f, design, { rx });
      const Vs = speeds(s, kv),
        Vn = V.map((v, j) => Math.sqrt(v * Vs[j]));
      const d = Math.max(...Vn.map((v, j) => Math.abs(v / V[j] - 1)));
      V = Vn;
      if (d < 1e-3) break;
    }
    const dB = 20 * Math.log10(HC.abs(s.pff) / (HC.abs(s0.pff) + 1e-30) + 1e-30);
    loss.push(dB);
    if (f >= f0 && f <= f1 && dB < worst.dB) worst = { f, dB };
  });
  compC = { key, v: { loss, worst } };
  return compC.v;
}
/** peak excursion as a fraction of Xmax (null without Xmax) */
const overRatio = (k) => (R && R.Xmax ? R.x.map((v) => (v * k) / R.Xmax) : null);
/** frequency runs where the cone passes Xmax, edges interpolated on the log axis */
function overBands(f, r) {
  const out = [];
  let start = null;
  const cross = (i) => {
    const t = (1 - r[i - 1]) / (r[i] - r[i - 1] || 1e-9);
    return f[i - 1] * Math.pow(f[i] / f[i - 1], clamp(t, 0, 1));
  };
  for (let i = 0; i < f.length; i++) {
    const o = r[i] > 1;
    if (o && start == null) start = i ? cross(i) : f[0];
    if (!o && start != null) {
      out.push([start, cross(i)]);
      start = null;
    }
  }
  if (start != null) out.push([start, f[f.length - 1]]);
  return out;
}
function powerStatus() {
  if (!R) return '';
  const W = pw(),
    bits = [`${vAt(W)} V into ${zLabel()}`];
  const r = overRatio(kAmp());
  if (!r) bits.push(`<span style="color:${C.warn}">set the driver's Xmax to see over-excursion</span>`);
  else {
    const [f0, f1] = fRange(),
      runs = overBands(R.f, r).filter(([a, b]) => b >= f0 && a <= f1);
    const pk = Math.max(...r.filter((_, i) => R.f[i] >= f0 && R.f[i] <= f1));
    const hz = (v) => (v < 100 ? v.toFixed(0) : (+v.toPrecision(2)).toFixed(0));
    bits.push(
      runs.length
        ? `<span style="color:${C.bad}">over Xmax ${runs.map(([a, b]) => `${hz(Math.max(a, f0))}–${hz(Math.min(b, f1))}`).join(', ')} Hz · peak ${(pk * R.Xmax).toFixed(1)} mm (${pk.toFixed(1)}× Xmax)</span>`
        : `<span style="color:${C.ok || C.accent}">within Xmax · peak ${(pk * R.Xmax).toFixed(1)} of ${R.Xmax} mm</span>`,
    );
    if (R.Xlim && pk * R.Xmax > R.Xlim)
      bits.push(
        `<b style="color:${C.bad}">past ${R.XlimK} ${R.Xlim} mm: ${R.XlimK === 'Xdamage' ? 'damage' : 'mechanical'} risk</b>`,
      );
    else if (R.Xlim && runs.length) bits.push(`<span>${R.XlimK} ${R.Xlim} mm not reached</span>`);
  }
  if (R.Pe && W > R.Pe * 1.0001) bits.push(`<span style="color:${C.warn}">above the ${fmtW(R.Pe)} rating</span>`);
  // (a compression driver against its spec sheet: its watts against its AES rating, its high-pass against its lowest
  // crossover)
  for (const c of cdChecks()) {
    if (c.hot) bits.push(`<b style="color:${C.bad}">${esc(c.name)} ${fmtW(c.w)}, over its ${fmtW(c.Pe)} AES</b>`);
    if (c.low)
      bits.push(
        `<b style="color:${C.bad}">${esc(c.name)} ${c.hp ? `high-pass ${c.hp} Hz` : 'no high-pass'}, below its ${c.xo} Hz lowest crossover</b>`,
      );
  }
  return bits.join(' · ');
}
/** Air velocity tab: each port's peak speed against its own limit at the current power */
function portStatus() {
  if (!R || !R.ports || !R.ports.some(Boolean)) return `${vAt(pw())} V into ${zLabel()} · no ports or mouths to check`;
  const kv = kAmp(),
    [f0, f1] = fRange(),
    hz = (v) => (v < 100 ? v.toFixed(0) : (+v.toPrecision(2)).toFixed(0));
  const bits = [`${vAt(pw())} V into ${zLabel()}`];
  R.ports.forEach((p, k) => {
    if (!p) return;
    const ov = portRatio(k, kv),
      name = p.name
        ? esc(p.name)
        : p.tube
          ? esc(portName(p.tube))
          : `Path ${esc(nameOf(p.pid))} ${p.port ? 'port' : 'mouth'}`;
    let bi = -1;
    R.f.forEach((f, i) => {
      if (f >= f0 && f <= f1 && (bi < 0 || R.vel[i][k] > R.vel[bi][k])) bi = i;
    });
    if (bi < 0) return;
    const pk = R.vel[bi][k] * kv,
      lim = portLimit(p, R.f[bi]);
    const runs = overBands(R.f, ov).filter(([a, b]) => b >= f0 && a <= f1);
    bits.push(
      runs.length
        ? `<span style="color:${C.bad}">${name} chuffs ${runs.map(([a, b]) => `${hz(Math.max(a, f0))}–${hz(Math.min(b, f1))}`).join(', ')} Hz · peak ${pk.toFixed(1)} m/s at ${hz(R.f[bi])} Hz, limit there ${lim.toFixed(0)}</span>`
        : `<span style="color:${C.ok || C.accent}">${name} OK · peak ${pk.toFixed(1)} m/s at ${hz(R.f[bi])} Hz, limit there ${lim.toFixed(0)}</span>`,
    );
  });
  const pc = portComp();
  if (pc) {
    const w = pc.worst;
    bits.push(
      `<span${w.dB < -0.5 ? ` style="color:${w.dB < -3 ? C.bad : C.warn}"` : ''}>compression ${(-w.dB).toFixed(1)} dB${w.dB < -0.05 ? ` at ${hz(w.f)} Hz` : ''}</span>`,
    );
  }
  return bits.join(' · ');
}
/** The low response hump: first local maximum above 20 Hz that is within 6 dB of the top of the curve (< 150 Hz). */
function humpOf(f, spl) {
  const top = Math.max(...spl.filter((_, i) => f[i] > 20 && f[i] < 100)); // bass region only (upper horn peaks ignored)
  for (let i = 2; i < f.length - 2; i++)
    if (f[i] > 20 && f[i] < 150 && spl[i] > spl[i - 1] && spl[i] >= spl[i + 1] && spl[i] > top - 8)
      return { f: f[i], db: spl[i] };
  return null;
}
const TUNE_F = HC.logFreqs(15, 160, 160);
/** The response peak nearest (on a log scale) to a predicted frequency, so tuning follows the same hump. */
function peakNear(f, spl, fn) {
  let best = null;
  for (let i = 1; i < f.length - 1; i++) {
    if (f[i] < 16 || !(spl[i] > spl[i - 1] && spl[i] >= spl[i + 1])) continue;
    const d = Math.abs(Math.log(f[i] / fn));
    if (d < Math.log(1.7) && (!best || d < best.d)) best = { f: f[i], db: spl[i], d };
  }
  return best;
}
function humpFor(d, near) {
  try {
    const AA = HG.analyse(d, libFn);
    if (!AA.net || !AA.net.drivers.length) return null;
    const Pp = HC.prepare(AA.net),
      spl = TUNE_F.map((f) => 20 * Math.log10(HC.abs(HC.solveAt(Pp, f).pff) / 2e-5 + 1e-20));
    return near ? peakNear(TUNE_F, spl, near) : humpOf(TUNE_F, spl);
  } catch (e) {
    return null;
  }
}
/** Quantize a design in place: every board angle to a multiple of `deg`, every end to the `mm` grid,
 *  keeping joints joined. One weighted least-squares solve (angles, corner joints and T-joints are stiff
 *  constraints, original positions are soft), then rounding. Returns { moved, angErr, boards }. */
function quantizeIn(d, mm = 1, deg = 5) {
  (d.arcs || []).forEach((g) => {
    for (const k of ['a', 'm', 'b']) g[k] = { x: Math.round(g[k].x / mm) * mm, y: Math.round(g[k].y / mm) * mm };
  }); // curved boards: ends and bend on the grid
  const segs = [...d.panels.filter((q) => !q.arc), ...(d.boundaries || [])];
  const N = segs.length * 2,
    n = 2 * N;
  if (!segs.length) return { moved: 0, angErr: 0, boards: 0 };
  const P0 = [];
  segs.forEach((q) => P0.push([q.x1, q.y1], [q.x2, q.y2]));
  const M = Array.from({ length: n }, () => new Float64Array(n)),
    r = new Float64Array(n);
  const eq = (terms, b, w) => {
    for (const [i, a] of terms) {
      r[i] += w * a * b;
      for (const [j, c] of terms) M[i][j] += w * a * c;
    }
  };
  const STIFF = 1e4,
    tol = 0.75 * (d.t || 18) + 2;
  const th = segs.map((q) => {
    const a = (Math.atan2(q.y2 - q.y1, q.x2 - q.x1) * 180) / Math.PI;
    return (Math.round(a / deg) * deg * Math.PI) / 180;
  });
  const nrm = (k) => [-Math.sin(th[k]), Math.cos(th[k])];
  P0.forEach(([x, y], k) => {
    eq([[2 * k, 1]], x, 1);
    eq([[2 * k + 1, 1]], y, 1);
  }); // stay close to where it was
  segs.forEach((q, k) => {
    // board direction = snapped angle
    if (hyp(q.x2 - q.x1, q.y2 - q.y1) < 5) return;
    const [nx, ny] = nrm(k),
      a = 4 * k,
      b = 4 * k + 2;
    eq(
      [
        [b, nx],
        [b + 1, ny],
        [a, -nx],
        [a + 1, -ny],
      ],
      0,
      STIFF,
    );
  });
  for (let i = 0; i < N; i++)
    for (let j = i + 1; j < N; j++) {
      // corner joints stay joined
      if (i >> 1 === j >> 1) continue;
      const dx = P0[i][0] - P0[j][0],
        dy = P0[i][1] - P0[j][1];
      if (hyp(dx, dy) > tol) continue;
      const tiny = hyp(dx, dy) < 0.6;
      eq(
        [
          [2 * i, 1],
          [2 * j, -1],
        ],
        tiny ? 0 : dx,
        STIFF,
      );
      eq(
        [
          [2 * i + 1, 1],
          [2 * j + 1, -1],
        ],
        tiny ? 0 : dy,
        STIFF,
      );
    }
  for (let i = 0; i < N; i++)
    segs.forEach((q, k) => {
      // T-joints stay on their board
      if (i >> 1 === k) return;
      const [px, py] = P0[i],
        vx = q.x2 - q.x1,
        vy = q.y2 - q.y1,
        L2 = vx * vx + vy * vy;
      if (L2 < 25) return;
      const u = ((px - q.x1) * vx + (py - q.y1) * vy) / L2;
      if (u < 0.02 || u > 0.98) return;
      if (hyp(px - q.x1, py - q.y1) <= tol || hyp(px - q.x2, py - q.y2) <= tol) return;
      const [nx, ny] = nrm(k),
        off = nx * (px - q.x1) + ny * (py - q.y1);
      if (Math.abs(off) > tol) return;
      eq(
        [
          [2 * i, nx],
          [2 * i + 1, ny],
          [4 * k, -nx],
          [4 * k + 1, -ny],
        ],
        off,
        STIFF,
      );
    });
  // Gaussian elimination with partial pivoting
  for (let c = 0; c < n; c++) {
    let pv = c;
    for (let i = c + 1; i < n; i++) if (Math.abs(M[i][c]) > Math.abs(M[pv][c])) pv = i;
    if (pv !== c) {
      [M[c], M[pv]] = [M[pv], M[c]];
      [r[c], r[pv]] = [r[pv], r[c]];
    }
    const piv = M[c][c] || 1e-12;
    for (let i = c + 1; i < n; i++) {
      const f = M[i][c] / piv;
      if (!f) continue;
      for (let j = c; j < n; j++) M[i][j] -= f * M[c][j];
      r[i] -= f * r[c];
    }
  }
  const X = new Float64Array(n);
  for (let i = n - 1; i >= 0; i--) {
    let v = r[i];
    for (let j = i + 1; j < n; j++) v -= M[i][j] * X[j];
    X[i] = v / (M[i][i] || 1e-12);
  }
  const q = (v) => +(Math.round(v / mm) * mm).toFixed(3);
  let moved = 0,
    angErr = 0;
  segs.forEach((g, k) => {
    const x1 = q(X[4 * k]),
      y1 = q(X[4 * k + 1]),
      x2 = q(X[4 * k + 2]),
      y2 = q(X[4 * k + 3]);
    moved = Math.max(moved, hyp(x1 - g.x1, y1 - g.y1), hyp(x2 - g.x2, y2 - g.y2));
    Object.assign(g, { x1, y1, x2, y2 });
    if (hyp(x2 - x1, y2 - y1) >= 5) {
      let e = (Math.abs(Math.atan2(y2 - y1, x2 - x1) - th[k]) * 180) / Math.PI;
      e = Math.min(e, Math.abs(360 - e));
      angErr = Math.max(angErr, e);
    }
  });
  // polish: nudge each joint corner (all ends sitting on it move together) by at most one step to land angles closer
  const errOf = (k) => {
    const g = segs[k];
    if (hyp(g.x2 - g.x1, g.y2 - g.y1) < 5) return 0;
    let e = (Math.abs(Math.atan2(g.y2 - g.y1, g.x2 - g.x1) - th[k]) * 180) / Math.PI;
    return Math.min(e, Math.abs(360 - e));
  };
  const groups = new Map();
  segs.forEach((g, k) => {
    for (const e of [1, 2]) {
      const key = g['x' + e] + ',' + g['y' + e];
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push([g, e, k]);
    }
  });
  for (const list of groups.values()) list.base = [list[0][0]['x' + list[0][1]], list[0][0]['y' + list[0][1]]];
  for (let pass = 0; pass < 4; pass++)
    for (const list of groups.values()) {
      const ks = [...new Set(list.map((z) => z[2]))],
        cost = () => ks.reduce((a, k) => a + errOf(k) ** 2, 0);
      const set = (x, y) =>
        list.forEach(([g, e]) => {
          g['x' + e] = x;
          g['y' + e] = y;
        });
      const [bx, by] = list.base,
        cx0 = list[0][0]['x' + list[0][1]],
        cy0 = list[0][0]['y' + list[0][1]];
      let best = [cx0, cy0],
        bc = cost() - 1e-9;
      for (const dx of [-mm, 0, mm])
        for (const dy of [-mm, 0, mm]) {
          const x = q(bx + dx),
            y = q(by + dy);
          set(x, y);
          const c = cost();
          if (c < bc) {
            bc = c;
            best = [x, y];
          }
        }
      set(best[0], best[1]);
    }
  angErr = 0;
  segs.forEach((g, k) => {
    angErr = Math.max(angErr, errOf(k));
  });
  for (const pth of d.paths || []) if (!pth.auto) pth.pts = pth.pts.map((v) => ({ x: q(v.x), y: q(v.y) }));
  return { moved, angErr, boards: segs.length };
}
function quantizeBuild(mm, deg) {
  commit();
  const res = quantizeIn(design, mm, deg);
  changed();
  flash(
    `Quantized ${res.boards} boards to ${mm} mm / ${deg}°: biggest move ${res.moved.toFixed(1)} mm, angles within ${res.angErr.toFixed(2)}° of the ${deg}° steps (mm rounding). Ctrl+Z undoes it.`,
  );
  return res;
}
function scaledCopy(k) {
  const d = JSON.parse(JSON.stringify(design));
  let x0 = Infinity,
    y0 = Infinity;
  for (const p of d.panels) {
    x0 = Math.min(x0, p.x1, p.x2);
    y0 = Math.min(y0, p.y1, p.y2);
  }
  const S = (x, y) => [x0 + (x - x0) * k, y0 + (y - y0) * k];
  for (const p of d.panels) {
    [p.x1, p.y1] = S(p.x1, p.y1);
    [p.x2, p.y2] = S(p.x2, p.y2);
  }
  for (const b of d.boundaries) {
    [b.x1, b.y1] = S(b.x1, b.y1);
    [b.x2, b.y2] = S(b.x2, b.y2);
  }
  for (const m of d.mouths || [])
    m.pts = m.pts.map((q) => {
      const [x, y] = S(q.x, q.y);
      return { x, y };
    });
  for (const g of d.arcs || [])
    for (const k of ['a', 'm', 'b']) {
      const [x, y] = S(g[k].x, g[k].y);
      g[k] = { x, y };
    }
  for (const q of d.drivers) {
    [q.x, q.y] = S(q.x, q.y);
  }
  for (const pa of d.paths)
    pa.pts = pa.pts.map((v) => {
      const [x, y] = S(v.x, v.y);
      return { x, y };
    });
  if (d.autoPaths) {
    const found = HG.autoPaths(d);
    const manual = d.paths.filter((q) => !q.auto);
    d.paths = [
      ...manual,
      ...found.map((a, i) => ({ id: 9000 + i, name: String.fromCharCode(65 + i), pts: a.pts, loss: 1, auto: true })),
    ];
  }
  return d;
}
/** Resize the whole side view (boards, drivers, paths; board thickness and width unchanged) until the hump
 *  lands on the target. Longer folds = lower hump. */
function tuneHump(target) {
  const h0 = R && humpOf(R.f, R.splRaw);
  if (!h0) {
    flash('No response hump found to tune.');
    return;
  }
  // the hump frequency goes roughly as 1 / size: aim directly, then correct, always tracking the SAME peak
  let best = null,
    k = clamp(h0.f / target, 0.6, 1.6);
  for (let it = 0; it < 6; it++) {
    const h = humpFor(scaledCopy(k), h0.f / k);
    if (!h) break;
    if (!best || Math.abs(h.f - target) < Math.abs(best.h.f - target)) best = { k, h };
    if (Math.abs(h.f - target) < 0.3) break;
    k = clamp((k * h.f) / target, 0.6, 1.6);
  }
  HG.computeJoints(design); // the trial copies used the same board ids
  if (!best) {
    flash('Could not tune this design by resizing.');
    draw();
    return;
  }
  commit();
  const d = scaledCopy(best.k);
  design.panels = d.panels;
  design.arcs = d.arcs || [];
  design.boundaries = d.boundaries;
  design.paths = d.paths;
  design.drivers = d.drivers;
  design.drivers.forEach((q) => {
    if (q.mount === null) delete q.mount;
  });
  fit();
  changed();
  const sz = HG.summary(design, A);
  flash(
    `Resized ×${best.k.toFixed(3)}: hump ${h0.f.toFixed(1)} → ${best.h.f.toFixed(1)} Hz. Outside now ${fmtL(sz.D)} deep × ${fmtL(sz.H)} high (width unchanged).`,
  );
}
