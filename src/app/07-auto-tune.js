// src/app/07-auto-tune.js: Target curve and auto-tune (moves boards toward a target), group delay, FFT, and the
// transient / decay (CSD) solves (T).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ======================= virtual tuning: target curve + auto-tune re-design =======================
// design.target = { pts: [[f, dB], ...], keepSize: bool, level: bool }  (dB values are absolute SPL @ 2.83 V)
function targetAt(f) {
  const P = design.target && design.target.pts;
  if (!P || P.length < 2) return NaN;
  const q = P.slice().sort((a, b) => a[0] - b[0]);
  if (f <= q[0][0]) return q[0][1];
  if (f >= q[q.length - 1][0]) return q[q.length - 1][1];
  for (let i = 1; i < q.length; i++)
    if (f <= q[i][0]) {
      const t = Math.log(f / q[i - 1][0]) / Math.log(q[i][0] / q[i - 1][0]);
      return q[i - 1][1] + t * (q[i][1] - q[i - 1][1]);
    }
  return NaN;
}
/** Shape-only mode: the target is drawn shifted onto the response (best-fit level), so shapes compare directly. */
function targetOffset() {
  if (!design.target || design.target.level || !R) return 0;
  const [lo, hi] = targetBand();
  let s2 = 0,
    n = 0;
  R.f.forEach((x, i) => {
    if (x >= lo && x <= hi) {
      s2 += R.splRaw[i] - targetAt(x);
      n++;
    }
  });
  return n ? s2 / n : 0;
}
function targetBand() {
  const q = design.target.pts.map((p) => p[0]);
  return [Math.min(...q), Math.max(...q)];
}
function targetFromCurrent() {
  if (!R) return;
  const lv = (f) => {
    const i = R.f.findIndex((x) => x >= f);
    const a = Math.max(0, i - 3),
      b = Math.min(R.f.length - 1, i + 3);
    let s2 = 0;
    for (let j = a; j <= b; j++) s2 += R.splRaw[j];
    return s2 / (b - a + 1);
  };
  design.target = Object.assign({ keepSize: true, level: false }, design.target || {}, {
    pts: [25, 32, 40, 50, 63, 80, 100, 125].map((f) => [f, +lv(f).toFixed(1)]),
  });
}
function targetFlat() {
  if (!R) return;
  const band = R.f
    .map((v, i) => [v, R.splRaw[i]])
    .filter(([v]) => v >= 40 && v <= 120)
    .map((b) => b[1])
    .sort((a, b) => a - b);
  const ref = +band[Math.floor(band.length / 2)].toFixed(1);
  design.target = Object.assign({ keepSize: true, level: false }, design.target || {}, {
    pts: [
      [30, ref],
      [40, ref],
      [60, ref],
      [80, ref],
      [100, ref],
    ],
  });
}
/** RMS dB miss between a response and the target over the target's band (shape only: the level offset is free). */
function targetError(f, spl) {
  const [lo, hi] = targetBand();
  const e = [];
  f.forEach((x, i) => {
    if (x >= lo && x <= hi) e.push(spl[i] - targetAt(x));
  });
  if (!e.length) return NaN;
  const off = design.target.level ? 0 : e.reduce((a, b) => a + b, 0) / e.length;
  return Math.sqrt(e.reduce((a, b) => a + (b - off) * (b - off), 0) / e.length);
}
// --- pure edits on a design copy (same rules as the editor: joints stay joined, drivers ride on their baffle)
function slideBoardIn(d, pid, dist) {
  if (!dist) return;
  const P = d.panels.find((q) => q.id === pid);
  if (!P) return;
  const L = hyp(P.x2 - P.x1, P.y2 - P.y1) || 1,
    ux = (P.x2 - P.x1) / L,
    uy = (P.y2 - P.y1) / L,
    nx = -uy,
    ny = ux,
    tP = P.t || d.t,
    tol = 3;
  const moves = [];
  for (const Q of d.panels) {
    if (Q === P) continue;
    for (const end of [1, 2]) {
      const ex = end === 1 ? Q.x1 : Q.x2,
        ey = end === 1 ? Q.y1 : Q.y2,
        ox = end === 1 ? Q.x2 : Q.x1,
        oy = end === 1 ? Q.y2 : Q.y1;
      const along = (ex - P.x1) * ux + (ey - P.y1) * uy,
        across = (ex - P.x1) * nx + (ey - P.y1) * ny,
        tQ = Q.t || d.t;
      if (along < -tQ / 2 - tol || along > L + tQ / 2 + tol || Math.abs(across) > tP / 2 + tol) continue;
      const ql = hyp(ex - ox, ey - oy) || 1,
        qx = (ex - ox) / ql,
        qy = (ey - oy) / ql,
        dot = qx * nx + qy * ny;
      moves.push([
        Q,
        end,
        Math.abs(dot) < 0.15 ? nx * dist : (qx * dist) / dot,
        Math.abs(dot) < 0.15 ? ny * dist : (qy * dist) / dot,
      ]);
    }
  }
  // own ends that butt into other boards slide along them
  const endFix = [];
  for (const end of [1, 2]) {
    const ex = end === 1 ? P.x1 : P.x2,
      ey = end === 1 ? P.y1 : P.y2;
    for (const B of d.panels) {
      if (B === P) continue;
      const Bl = hyp(B.x2 - B.x1, B.y2 - B.y1) || 1,
        bux = (B.x2 - B.x1) / Bl,
        buy = (B.y2 - B.y1) / Bl,
        bnx = -buy,
        bny = bux;
      const al = (ex - B.x1) * bux + (ey - B.y1) * buy,
        ac = (ex - B.x1) * bnx + (ey - B.y1) * bny;
      if (al < -tol || al > Bl + tol || Math.abs(ac) > (B.t || d.t) / 2 + tol) continue;
      if (Math.abs(ux * bnx + uy * bny) < 0.15) continue;
      endFix.push({ end, bx: B.x1, by: B.y1, bnx, bny, off: ac });
      break;
    }
  }
  const bx0 = P.x1 + nx * dist,
    by0 = P.y1 + ny * dist;
  const endPt = (end) => {
    const e = endFix.find((q) => q.end === end);
    if (!e) return end === 1 ? [P.x1 + nx * dist, P.y1 + ny * dist] : [P.x2 + nx * dist, P.y2 + ny * dist];
    const t = (e.off - ((bx0 - e.bx) * e.bnx + (by0 - e.by) * e.bny)) / (ux * e.bnx + uy * e.bny);
    return [bx0 + ux * t, by0 + uy * t];
  };
  const [a1, b1] = endPt(1),
    [a2, b2] = endPt(2);
  for (const [Q, end, mx, my] of moves) {
    if (end === 1) {
      Q.x1 += mx;
      Q.y1 += my;
    } else {
      Q.x2 += mx;
      Q.y2 += my;
    }
  }
  P.x1 = a1;
  P.y1 = b1;
  P.x2 = a2;
  P.y2 = b2;
}
function syncDriversIn(d) {
  for (const q of d.drivers) {
    if (!q.mount) continue;
    const p = d.panels.find((r) => r.id === q.mount.pid);
    if (!p) continue;
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      nx = -(p.y2 - p.y1) / L,
      ny = (p.x2 - p.x1) / L;
    q.x = p.x1 + (p.x2 - p.x1) * q.mount.f;
    q.y = p.y1 + (p.y2 - p.y1) * q.mount.f;
    q.nx = nx * q.mount.side;
    q.ny = ny * q.mount.side;
  }
}
function regenPathsIn(d) {
  if (!d.autoPaths) return;
  const manual = d.paths.filter((q) => !q.auto);
  d.paths = [
    ...manual,
    ...HG.autoPaths(d).map((a, i) => ({
      id: 9000 + i,
      name: String.fromCharCode(65 + manual.length + i),
      pts: a.pts,
      loss: 1,
      auto: true,
    })),
  ];
}
let tuneJob = null;
var tdrag = null;
function autoTune() {
  if (tuneJob) return;
  if (!design.target || design.target.pts.length < 2) {
    flash('Set a target curve first (From current or Flat), then drag its handles.');
    return;
  }
  if (!design.drivers.length) {
    flash('Mount a driver first.');
    return;
  }
  design.drivers.forEach((q) => {
    if (q.mount === undefined) mountDriver(q);
  });
  const keepSize = design.target.keepSize !== false;
  const shell = new Set(['top', 'bottom', 'back', 'front']);
  const base = JSON.parse(JSON.stringify(design));
  const params = [];
  for (const p of design.panels)
    if (!p.arc && !(keepSize && shell.has(roleOf(p))))
      params.push({ kind: 'slide', id: p.id, v: 0, step: 24, lo: -260, hi: 260 });
  for (const q of design.drivers)
    if (q.mount) params.push({ kind: 'drv', id: q.id, v: q.mount.f, step: 0.08, lo: 0.08, hi: 0.92 });
  if (!keepSize) params.push({ kind: 'scale', v: 0, step: 0.05, lo: -0.35, hi: 0.45 });
  const [lo, hi] = targetBand();
  const fr = HC.logFreqs(lo, hi, 34);
  const build = (x) => {
    const d = JSON.parse(JSON.stringify(base));
    const sc = x.find((q) => q.kind === 'scale');
    if (sc && sc.v) {
      const k = Math.exp(sc.v);
      let x0 = Infinity,
        y0 = Infinity;
      d.panels.forEach((p) => {
        x0 = Math.min(x0, p.x1, p.x2);
        y0 = Math.min(y0, p.y1, p.y2);
      });
      d.panels.forEach((p) => {
        p.x1 = x0 + (p.x1 - x0) * k;
        p.x2 = x0 + (p.x2 - x0) * k;
        p.y1 = y0 + (p.y1 - y0) * k;
        p.y2 = y0 + (p.y2 - y0) * k;
      });
      (d.arcs || []).forEach((g) => {
        for (const kk of ['a', 'm', 'b']) g[kk] = { x: x0 + (g[kk].x - x0) * k, y: y0 + (g[kk].y - y0) * k };
      });
      d.boundaries.forEach((p) => {
        p.x1 = x0 + (p.x1 - x0) * k;
        p.x2 = x0 + (p.x2 - x0) * k;
        p.y1 = y0 + (p.y1 - y0) * k;
        p.y2 = y0 + (p.y2 - y0) * k;
      });
      d.paths.forEach((pa) => {
        pa.pts = pa.pts.map((v) => ({ x: x0 + (v.x - x0) * k, y: y0 + (v.y - y0) * k }));
      });
    }
    for (const q of x) if (q.kind === 'slide') slideBoardIn(d, q.id, q.v);
    for (const q of x)
      if (q.kind === 'drv') {
        const dr = d.drivers.find((r) => r.id === q.id);
        if (dr && dr.mount) dr.mount.f = q.v;
      }
    syncDriversIn(d);
    regenPathsIn(d);
    return d;
  };
  const cost = (d) => {
    let pen = 0;
    for (const p of d.panels) if (hyp(p.x2 - p.x1, p.y2 - p.y1) < 2 * (p.t || d.t)) pen += 20;
    let AA;
    try {
      AA = HG.analyse(d, libFn);
    } catch (e) {
      return { c: 1e9 };
    }
    if (!AA.net || !AA.net.drivers.length) return { c: 1e9 };
    pen += 4 * AA.warnings.length;
    if (d.autoPaths && base.paths.length && !AA.paths.length) pen += 60;
    for (const q of d.drivers) if (driverHits(q, d.panels, d.drivers)) pen += 15;
    const Pp = HC.prepare(AA.net);
    const spl = fr.map((f) => 20 * Math.log10(HC.abs(HC.solveAt(Pp, f).pff) / 2e-5 + 1e-20));
    const err = targetError(fr, spl);
    return { c: err + pen, err, pen };
  };
  commit();
  const x = params.map((q) => ({ ...q }));
  let cur = cost(build(x));
  const start = cur;
  tuneJob = { stop: false, evals: 1, best: cur, start, x };
  let order = [],
    oi = 0,
    improved = false,
    shown = 0;
  const MAX = 420,
    t0 = performance.now();
  const status = () => {
    const el = $('tuneStatus');
    if (el)
      el.textContent = `Trying designs… ${tuneJob.evals} tried · target miss ${isFinite(start.err) ? start.err.toFixed(2) : '–'} → ${isFinite(cur.err) ? cur.err.toFixed(2) : '–'} dB${cur.pen ? ' (+penalties)' : ''}`;
  };
  const show = () => {
    const d = build(x);
    design.panels = d.panels;
    design.arcs = d.arcs || [];
    design.boundaries = d.boundaries;
    design.paths = d.paths;
    design.drivers = d.drivers;
    changed();
    shown = tuneJob.evals;
  };
  const finish = (why) => {
    HG.computeJoints(design);
    show();
    const msg = `Auto-tune ${why}: target miss ${start.err.toFixed(2)} → ${cur.err.toFixed(2)} dB RMS after ${tuneJob.evals} designs (${((performance.now() - t0) / 1000).toFixed(0)} s). Undo reverts it.`;
    tuneJob = null;
    refreshLegend();
    flash(msg);
    const el = $('tuneStatus');
    if (el) el.textContent = msg;
  };
  const step = () => {
    if (!tuneJob) return;
    if (tuneJob.stop) return finish('stopped');
    const tEnd = performance.now() + 60;
    while (performance.now() < tEnd) {
      if (oi >= order.length) {
        // new pass: random order; shrink steps after a pass with no gain
        if (order.length && !improved) {
          let any = false;
          x.forEach((q) => {
            q.step /= 2;
            if ((q.kind === 'slide' && q.step >= 2) || (q.kind !== 'slide' && q.step >= 0.006)) any = true;
          });
          if (!any) return finish('converged');
        }
        order = x.map((_, i) => i).sort(() => Math.random() - 0.5);
        oi = 0;
        improved = false;
      }
      const q = x[order[oi++]];
      for (const sg of [1, -1]) {
        const old = q.v,
          nv = clamp(old + sg * q.step, q.lo, q.hi);
        if (nv === old) continue;
        q.v = nv;
        const c2 = cost(build(x));
        tuneJob.evals++;
        if (c2.c < cur.c - 1e-3) {
          cur = c2;
          improved = true;
          break;
        }
        q.v = old;
      }
      if (tuneJob.evals >= MAX) return finish('finished');
    }
    status();
    if (tuneJob.evals - shown > 30) show();
    setTimeout(step, 0);
  };
  refreshLegend();
  status();
  setTimeout(step, 30);
}
function groupDelay(f, H, tauMs) {
  // take the DSP delay out before unwrapping (a long delay wraps the phase faster than the frequency grid) and add it back
  // (tauMs: the delay to take out, for a sum of cabinets; else this cabinet's own)
  const tau = (tauMs != null ? tauMs : dspOf(design).delay || 0) / 1000;
  const ph = H.map((h, i) => Math.atan2(h.i, h.r) + 2 * Math.PI * f[i] * tau);
  for (let i = 1; i < ph.length; i++) {
    let d = ph[i] - ph[i - 1];
    while (d > Math.PI) {
      ph[i] -= 2 * Math.PI;
      d -= 2 * Math.PI;
    }
    while (d < -Math.PI) {
      ph[i] += 2 * Math.PI;
      d += 2 * Math.PI;
    }
  }
  return f.map((_, i) => {
    const a = Math.max(0, i - 1),
      b = Math.min(f.length - 1, i + 1);
    return (-(ph[b] - ph[a]) / (2 * Math.PI * (f[b] - f[a]))) * 1000 + tau * 1000;
  });
}

// transient (linear grid + IFFT), computed in slices so the UI stays live
function fft(re, im, invFlag) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((2 * Math.PI) / len) * (invFlag ? 1 : -1),
      wr = Math.cos(ang),
      wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k,
          b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci,
          ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr;
        im[b] = im[a] - ti;
        re[a] += tr;
        im[a] += ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
  if (invFlag)
    for (let i = 0; i < n; i++) {
      re[i] /= n;
      im[i] /= n;
    }
}
let tTimer = null;
function scheduleTransient() {
  clearTimeout(tTimer);
  if (!A || !A.net || !A.net.drivers.length) return;
  const myGen = gen;
  tTimer = setTimeout(() => {
    // as far up as the SPL graph's range (and a quarter past it, faded out): 0.5 Hz steps up to 1 kHz, 1 Hz beyond
    const fEnd = Math.min(20000, fRange()[1]),
      fTop = Math.min(24000, fEnd * 1.25);
    let fs = 4096;
    while (fs < 2.2 * fTop) fs *= 2;
    const N = fEnd <= 1000 ? 2 * fs : fs,
      df = fs / N,
      half = N / 2,
      fFade = fEnd <= 1000 ? Math.min(800, fEnd) : fEnd;
    const Pp = HC.prepare(A.net);
    const Hre = new Float64Array(N),
      Him = new Float64Array(N);
    // the Decay tab: every cabinet together at the mic (each with its own DSP and amp, in the room with its panels)
    const others =
      micOn() && proj.cabs.length > 1
        ? proj.cabs
            .filter((d, i) => i !== proj.active && d && !d.hidden)
            .map((d) => ({ d, c: cabSetup(d) }))
            .filter((o) => o.c)
        : [];
    const all = others.length > 0,
      ka = all ? kAmp() : 1,
      mainOn = !design.hidden;
    const Sre = all ? new Float64Array(N) : null,
      Sim = all ? new Float64Array(N) : null;
    const irOf = (Re, Im) => {
      for (let i = 1; i < half; i++) {
        Re[N - i] = Re[i];
        Im[N - i] = -Im[i];
      }
      const re = Float64Array.from(Re),
        im = Float64Array.from(Im);
      fft(re, im, true);
      return Array.from(re);
    };
    let k = 1;
    const step = () => {
      if (myGen !== gen) return;
      const end = Math.min(half, k + 300);
      for (; k < end; k++) {
        const f = k * df;
        if (f > fTop) break;
        const s = solveCab(Pp, f, design);
        let p = HC.mul(curGeo ? micP(s, curGeo, f) : HC.scl(s.pff, solveCopies(design)), xoverH(f));
        const taper = f > fFade ? 0.5 * (1 + Math.cos((Math.PI * (f - fFade)) / (fTop - fFade))) : 1;
        Hre[k] = p.r * taper;
        Him[k] = p.i * taper;
        if (all) {
          let sr = mainOn ? p.r * ka : 0,
            si = mainOn ? p.i * ka : 0;
          for (const { d, c } of others) {
            const s2 = solveCab(c.P2, f, d),
              q = HC.scl(HC.mul(c.geo ? micP(s2, c.geo, f) : HC.scl(s2.pff, copiesOf(d)), HC.dspH(c.dsp, f)), c.k);
            sr += q.r;
            si += q.i;
          }
          Sre[k] = sr * taper;
          Sim[k] = si * taper;
        }
      }
      if (k < half && k * df <= fTop) {
        setTimeout(step, 0);
        return;
      }
      const ir = irOf(Hre, Him);
      const stp = [];
      let acc = 0;
      for (const v of ir) {
        acc += v;
        stp.push(acc);
      }
      T = { fs, N, ir, step: stp, all: all ? others.length + (mainOn ? 1 : 0) : 0 };
      T.decayIr = all ? irOf(Sre, Sim) : ir;
      T.csd = computeCSD(T.decayIr, fs, decayMs());
      drawChart();
      refreshLegend();
    };
    if (room && (curGeo || others.some((o) => o.c.geo))) {
      if (gpuStarting()) return;
      const fl = [];
      for (let kk = 1; kk < half && kk * df <= fTop; kk++) fl.push(kk * df);
      let wait = 0;
      const again = () => {
        if (myGen === gen && --wait === 0) step();
      };
      for (const g of [curGeo, ...others.map((o) => o.c.geo)])
        if (g && gpuRoom(g, fl, again, [null]) === 'pending') wait++;
      if (wait) return;
    }
    step();
  }, 120);
}
const decayMs = () => Math.max(20, Math.min(1000, +UI.decayMs || 120)); // the Decay tab's time range
function computeCSD(ir, fs, rangeMs = decayMs()) {
  const win = Math.round(0.4 * fs);
  let NF = 8192;
  while (NF < win) NF *= 2; // a 0.4 s window, whatever the sample rate
  const slices = [],
    nSl = 60,
    tStep = rangeMs / 1000 / (nSl - 1); // 60 slices over the range
  let ref = 0;
  for (let s = 0; s < nSl; s++) {
    const t0 = Math.round(s * tStep * fs);
    const re = new Float64Array(NF),
      im = new Float64Array(NF);
    for (let i = 0; i < win && t0 + i < ir.length; i++) {
      const w = i > win * 0.7 ? 0.5 * (1 + Math.cos((Math.PI * (i - win * 0.7)) / (win * 0.3))) : 1;
      re[i] = ir[t0 + i] * w;
    }
    fft(re, im, false);
    const mag = new Float64Array(NF / 2);
    for (let i = 0; i < NF / 2; i++) mag[i] = Math.hypot(re[i], im[i]);
    if (s === 0) ref = Math.max(...mag.slice(1, Math.round(400 / (fs / NF))));
    slices.push(mag);
  }
  return { slices, ref, df: fs / NF, tStep, fMax: fs / 2.2 };
}
