// src/app/14-charts-measurements.js: Chart tabs and painting (SPL, impedance, excursion, group delay, step, decay
// ...), REW measurement import, alignment and smoothing, the series each chart draws.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- charts
const TABS = [
  { id: 'spl', name: 'SPL' },
  { id: 'imp', name: 'Impedance' },
  { id: 'exc', name: 'Excursion' },
  { id: 'load', name: 'Cone load' },
  { id: 'gd', name: 'Group delay' },
  { id: 'step', name: 'Step / impulse' },
  { id: 'decay', name: 'Decay' },
  { id: 'vel', name: 'Air velocity' },
  { id: 'max', name: 'Max SPL' },
  { id: 'area', name: 'Flare' },
];
let tab =
    (LS.get('shl.tab') !== 'props' && LS.get('shl.tab')) || // (a tab that no longer exists falls back)
    (window.DEFAULT_PROJECT && window.DEFAULT_PROJECT.ui && window.DEFAULT_PROJECT.ui.tab) ||
    'spl',
  chartCfg = null,
  chartHover = null;
// the old 20 Hz - 2 kHz view is now 20 Hz - 20 kHz (a range saved before the two-handled slider, without its third
// entry, that ends at 2 kHz); a horn top (a compression driver in it) starts on the whole range
const fRange = () => {
  const r = design.fRange || ((design.drivers || []).some((q) => isCD(specOf(q.key))) ? [20, 20000] : [20, 1000]),
    lo = Math.max(F_MIN, Math.min(F_MAX, +r[0] || F_MIN)),
    hi = Math.max(F_MIN, Math.min(F_MAX, r[1] === 2000 && !r[2] ? 20000 : +r[1] || F_MAX));
  return hi > lo ? [lo, hi] : [F_MIN, F_MAX];
};
const F_MIN = 20,
  F_MAX = 20000,
  DB_MIN = 20,
  DB_MAX = 160;
/** the SPL graph's bottom and top (dB SPL, 20-160, any value): fixed, so the graph holds still while curves move */
const dbLimits = () => {
  const lo = Math.max(DB_MIN, Math.min(DB_MAX - 5, isFinite(+UI.dbLo) ? +UI.dbLo : 60)),
    hi = Math.max(lo + 5, Math.min(DB_MAX, isFinite(+UI.dbHi) ? +UI.dbHi : 130));
  return [lo, hi];
};
/** show tab t (a graph, or Properties) */
function setTab(t) {
  tab = t;
  LS.set('shl.tab', tab);
  renderTabs();
  if (['step', 'decay'].includes(tab) && !T) scheduleTransient();
  drawChart();
  refreshLegend();
}
function renderTabs() {
  $('tabs').innerHTML = TABS.map(
    (t) => `<button class="${t.id === tab ? 'on' : ''}" data-tab="${t.id}">${t.name}</button>`,
  ).join('');
  $('tabs')
    .querySelectorAll('button')
    .forEach(
      (b) =>
        (b.onclick = () => {
          setTab(b.dataset.tab);
        }),
    );
}
// ---------------------------------------------------------------- measurements (REW exports) and smoothing
// proj.meas: [{name, f[], db[], on, off (dB added)}]
const MEAS_COL = () => ['#e86fae', '#4fc3b8', '#c9a227', '#b48cff']; // not the stack's colour
/** fractional-octave smoothing: the power average over 1/N octave around each point (as REW does) */
function smoothDb(x, y, N) {
  if (!N) return y;
  const half = Math.pow(2, 1 / (2 * N)),
    out = new Array(y.length),
    ok = y.map((v) => isFinite(v)),
    p = y.map((v) => (isFinite(v) ? Math.pow(10, v / 10) : 0));
  let lo = 0,
    hi = 0,
    acc = 0,
    cnt = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i] / half,
      b = x[i] * half;
    while (hi < x.length && x[hi] <= b) {
      if (ok[hi]) {
        acc += p[hi];
        cnt++;
      }
      hi++;
    }
    while (lo < hi && x[lo] < a) {
      if (ok[lo]) {
        acc -= p[lo];
        cnt--;
      }
      lo++;
    }
    out[i] = ok[i] && cnt ? 10 * Math.log10(Math.max(acc / cnt, 1e-30)) : y[i];
  }
  return out;
}
/** a REW text / .frd / CSV export: frequency and dB from the first two numbers on each line ('*' and text lines skipped) */
function parseMeas(text) {
  let pts = [];
  for (const line of String(text).split(/\r?\n/)) {
    if (!line.trim() || /^\s*[*#;"A-Za-z]/.test(line)) continue;
    const v = line
      .trim()
      .split(/[\s,;]+/)
      .map(Number);
    if (v.length < 2 || !(v[0] > 0) || !isFinite(v[1])) continue;
    pts.push([v[0], v[1]]);
  }
  pts.sort((a, b) => a[0] - b[0]);
  if (pts.length > 1500) {
    // keep it light: 1/96-octave bins, power averaged
    const bins = new Map();
    for (const [f, d] of pts) {
      const k = Math.round(Math.log2(f) * 96),
        q = bins.get(k) || [0, 0, 0];
      q[0] += Math.log(f);
      q[1] += Math.pow(10, d / 10);
      q[2]++;
      bins.set(k, q);
    }
    pts = [...bins.values()]
      .map((q) => [Math.exp(q[0] / q[2]), 10 * Math.log10(q[1] / q[2])])
      .sort((a, b) => a[0] - b[0]);
  }
  return { f: pts.map((p) => +p[0].toPrecision(6)), db: pts.map((p) => +p[1].toFixed(2)) };
}
/** the sim curve a measurement is compared with: the mic's (a measurement is taken in the room), else the stack's sum
 *  when it's shown, else this cabinet */
function simCurve() {
  const mc = micSeries().find((q) => !q.band && /^Mic/.test(q.label || ''));
  if (mc) return mc;
  const st = proj.cabs.length > 1 ? stackSeries() : [],
    sum = st.find((q) => /^Stack/.test(q.label || ''));
  if (sum) return sum;
  if (R) {
    const dB = pdB();
    return { x: R.f, y: R.spl.map((v) => v + dB) };
  }
  return st[0] || null;
}
/** the level offset that lines a measurement up with the sim: the median difference over the shown band, both 1/6 octave smoothed */
function measAlign(m) {
  const sc = simCurve();
  if (!sc) return 0;
  const [f0, f1] = fRange(),
    ys = smoothDb(sc.x, sc.y, 6),
    md = smoothDb(m.f, m.db, 6),
    diffs = [];
  const at = (x) => {
    if (x < m.f[0] || x > m.f[m.f.length - 1]) return NaN;
    let i = 1;
    while (i < m.f.length - 1 && m.f[i] < x) i++;
    const t = Math.log(x / m.f[i - 1]) / Math.log(m.f[i] / m.f[i - 1]);
    return md[i - 1] + (md[i] - md[i - 1]) * Math.min(1, Math.max(0, t));
  };
  sc.x.forEach((x, i) => {
    if (x < f0 || x > f1 || !isFinite(ys[i])) return;
    const v = at(x);
    if (isFinite(v)) diffs.push(ys[i] - v);
  });
  if (!diffs.length) return 0;
  diffs.sort((a, b) => a - b);
  return +diffs[diffs.length >> 1].toFixed(1);
}
function measSeries() {
  const col = MEAS_COL();
  return (proj.meas || [])
    .map((m, i) =>
      m.on === false
        ? null
        : {
            x: m.f,
            y: m.db.map((v) => v + (m.off || 0)),
            color: col[i % col.length],
            width: 1.6,
            label: `Measured: ${m.name}${m.off ? ` (${m.off > 0 ? '+' : ''}${m.off} dB)` : ''}`,
          },
    )
    .filter(Boolean);
}
/** a stored manufacturer curve ([k0, values] at 1/ppo octave from 1000 * 2^(k0/ppo) Hz) as {f, v} */
function sheetCurve(c, ppo) {
  const [k0, v] = c;
  return { f: v.map((_, i) => +(1000 * Math.pow(2, (k0 + i) / ppo)).toPrecision(5)), v };
}
/** the drivers in this design with a published response curve, each once */
function sheetKeys() {
  return [...new Set(design.drivers.map((d) => d.key))].filter((k) => (specOf(k) || {}).fr);
}
function measDialog() {
  proj.meas = proj.meas || [];
  const rows = () =>
    proj.meas
      .map(
        (m, i) => `<div class="row measrow">
        <input type="checkbox" data-mon="${i}" ${m.on !== false ? 'checked' : ''} title="Show it on the graph"><span class="sw" style="display:inline-block;width:14px;height:3px;background:${MEAS_COL()[i % 4]}"></span>
        <input type="text" data-mname="${i}" value="${esc(m.name)}" style="width:12em" aria-label="Name">
        <span class="note">${m.f.length} points, ${Math.round(m.f[0])}–${Math.round(m.f[m.f.length - 1])} Hz</span>
        <span>level</span><input class="num" type="text" inputmode="decimal" data-moff="${i}" value="${+(m.off || 0).toFixed(1)}" style="width:4em"><span class="u">dB</span>
        <button data-malign="${i}" title="Shift it so its level matches the sim (median difference over the shown range)">Align to the sim</button>
        <button class="x" data-mdel="${i}" title="Remove it" aria-label="Remove ${esc(m.name)}">×</button></div>`,
      )
      .join('') || '<div class="note">No measurements yet.</div>';
  modal(
    `<h3 style="margin:0">Measurements</h3>
      <div class="note">Import a measurement taken where the sim's mic is, to compare. From REW: File → Export → Export measurement as text (or as .frd). Any text or CSV with frequency and dB columns works. It is lined up with the sim's level when imported; the smoothing on the graph's toolbar applies to the sim and the measurements alike.</div>
      <div id="measList">${rows()}</div>
      <div class="row"><button id="measImp" class="primary">Import a measurement…</button><input type="file" id="measFile" accept=".txt,.frd,.csv,.tsv,text/plain" multiple hidden>${sheetKeys()
        .map(
          (k) =>
            `<button data-msheet="${esc(k)}" title="The manufacturer's published response (${esc(specOf(k).frRef || 'as printed')}), lined up with the sim">Sheet: ${esc(specOf(k).m)}</button>`,
        )
        .join('')}</div>`,
    (md) => {
      const after = () => {
        saveProject();
        drawChart();
        refreshLegend();
        md.querySelector('#measList').innerHTML = rows();
        wire();
      };
      const wire = () => {
        md.querySelectorAll('[data-mon]').forEach((el) => {
          el.onchange = () => {
            proj.meas[+el.dataset.mon].on = el.checked;
            after();
          };
        });
        md.querySelectorAll('[data-mname]').forEach((el) => {
          el.onchange = () => {
            proj.meas[+el.dataset.mname].name = el.value.trim() || 'Measurement';
            after();
          };
        });
        md.querySelectorAll('[data-moff]').forEach((el) => {
          el.onchange = () => {
            const v = parseFloat(el.value);
            if (isFinite(v)) proj.meas[+el.dataset.moff].off = +v.toFixed(1);
            after();
          };
        });
        md.querySelectorAll('[data-malign]').forEach((el) => {
          el.onclick = () => {
            const m = proj.meas[+el.dataset.malign];
            m.off = measAlign(m);
            after();
          };
        });
        md.querySelectorAll('[data-mdel]').forEach((el) => {
          el.onclick = () => {
            proj.meas.splice(+el.dataset.mdel, 1);
            after();
          };
        });
      };
      wire();
      md.querySelector('#measImp').onclick = () => md.querySelector('#measFile').click();
      md.querySelectorAll('[data-msheet]').forEach((el) => {
        el.onclick = () => {
          const s = specOf(el.dataset.msheet),
            c = sheetCurve(s.fr, 24),
            m = { name: `${s.m} (sheet)`, f: c.f, db: c.v, on: true, off: 0 };
          m.off = measAlign(m);
          proj.meas.push(m);
          after();
        };
      });
      md.querySelector('#measFile').onchange = async (e) => {
        for (const file of e.target.files) {
          const p = parseMeas(await file.text());
          if (p.f.length < 5) {
            flash(`${file.name}: no frequency / dB columns found.`);
            continue;
          }
          const m = { name: file.name.replace(/\.[^.]+$/, ''), f: p.f, db: p.db, on: true, off: 0 };
          m.off = measAlign(m);
          proj.meas.push(m);
        }
        e.target.value = '';
        after();
      };
    },
  );
}
/** a curve's lasting name for the legend's tick boxes: its label without the changing part in brackets (the power) */
const lgKey = (q) => q.key || String(q.label || '').replace(/\s*\([^)]*\)\s*$/, '');
const lgHid = (k) => !!(UI.hideLg && UI.hideLg[tab + ':' + k]);
/** System mode with more than one cabinet: the SPL and Group delay graphs are the system's, whichever cabinet is
 *  picked */
const sysGraph = () => appMode() !== 'cabinet' && proj.cabs.length > 1;
/** the system's graph: every cabinet that isn't hidden, each in its own colour by its place in the project (the
 *  one picked no different: picking another changes nothing here), the stack summed, the mics and measurements;
 *  each cabinet at its own power, through its own crossover, EQ and delay. null with nothing to show */
function systemSeries() {
  const [f0, f1] = fRange(),
    fx = R ? R.f : FREQS,
    ka = kAmp(),
    dB = (h) => 20 * Math.log10(HC.abs(h) / 2e-5 + 1e-20),
    sum = fx.map(() => HC.cx(0)),
    cabs = [];
  proj.cabs.forEach((c, i) => {
    const d = i === proj.active ? design : c;
    if (!d || d.hidden) return;
    // (each from its own solve, the one picked too: the same numbers whichever it is)
    let H, P, gd;
    const r = respOf(d);
    if (r) [H, P] = [r.H, r.P];
    else if (i === proj.active && R && R.H) [H, P, gd] = [R.H.map((h) => HC.scl(h, ka)), pw(), R.gd];
    else return;
    if (proj.stack) H.forEach((h, j) => (sum[j] = HC.add(sum[j], h)));
    cabs.push({ d, i, H, P, gd, col: STACK_COL[i % STACK_COL.length] });
  });
  if (!cabs.length) return null;
  const name = (q) => q.d.name || 'Cabinet ' + (q.i + 1),
    both = proj.stack && cabs.length > 1;
  const cfg = { xlog: true, xmin: f0, xmax: f1, series: [] };
  if (tab === 'gd') {
    const cyc = !!UI.gdCyc,
      cv = (y) => (cyc ? y.map((v, i) => (v * fx[i]) / 1000) : y),
      ds = cabs.map((q) => dspOf(q.d).delay || 0);
    cfg.yLabel = cyc ? 'cycles late' : 'ms';
    for (const q of cabs)
      cfg.series.push({
        x: fx,
        y: cv(q.gd || groupDelay(fx, q.H, dspOf(q.d).delay || 0)),
        color: q.col,
        width: 1.6,
        label: name(q),
        key: 'cab:' + name(q),
      });
    if (both)
      cfg.series.push({
        x: fx,
        y: cv(groupDelay(fx, sum, Math.min(...ds))),
        color: C.ink || C.text || '#888',
        width: 2.6,
        label: 'System: all cabinets together',
      });
    // (group delay: fitted to the curves)
    const vals = cfg.series.flatMap((q) =>
      q.y.filter((v, i) => fx[i] >= Math.max(f0, 15) && fx[i] <= f1 && isFinite(v)),
    );
    if (vals.length) {
      const lo = Math.min(...vals),
        hi = Math.max(...vals),
        pad = (hi - lo) * 0.06 || 1;
      cfg.ymin = lo - pad;
      cfg.ymax = hi + pad;
    }
    return cfg;
  }
  cfg.yLabel = `dB SPL @ 1 m${micOn() ? `; ${volOn() ? `mic averaged over its volume (${(micPts() || []).nP} points)` : danceOn() ? `the NPCs' ears (sphere head, ${(micPts() || []).nP} spots through their clips)` : 'the mic'} in the room` + (micOrders().length > 1 ? ` (${micOrders().length} bounce counts averaged)` : '') : ''}, each cabinet at its own power`;
  for (const q of cabs)
    cfg.series.push({
      x: fx,
      y: q.H.map(dB),
      color: q.col,
      width: 1.8,
      label: `${name(q)} (${fmtW(q.P)})`,
      key: 'cab:' + name(q), // (its own tick box, the same whichever cabinet is picked)
    });
  // System Sum: every cabinet added at the sweet spot, the direct sound only (an omni mic in free air): whatever the
  // mic, its place or the room
  const sw = cabs.length > 1 ? systemSum() : null;
  if (sw)
    cfg.series.push({
      x: FREQS,
      y: sw.map(dB),
      color: C.ink || C.text || '#888',
      width: 2.6,
      label: 'System Sum',
      key: 'syssum',
    });
  cfg.series.push(...biampOthers(true)); // (each bi-amp cabinet's woofer and horn, each its own, dashed)
  cfg.series.push(...measSeries(), ...micSeries(), ...liveSeries());
  if (UI.smooth) {
    cfg.series.forEach((q) => smoothSeries(q, UI.smooth));
    cfg.yLabel += `, 1/${UI.smooth} octave smoothed`;
  }
  [cfg.ymin, cfg.ymax] = dbLimits(); // (the Range slider's bottom and top, as in Cabinet mode: a filtered cabinet's tail doesn't stretch it)
  return cfg;
}
/** System Sum: every cabinet that isn't hidden, added at the sweet spot (sweetSpot), the direct sound only; null when
 *  any cabinet's isn't worked out yet, or there's no sweet spot */
function systemSum() {
  if (!sweetSpot()) return null;
  let sum = null;
  for (const [i, c] of proj.cabs.entries()) {
    const d = i === proj.active ? design : c;
    if (!d || d.hidden) continue;
    const r = respOf(d);
    if (!r || !r.Hsw) return null;
    sum = sum ? sum.map((h, j) => HC.add(h, r.Hsw[j])) : r.Hsw.slice();
  }
  return sum;
}
function seriesFor() {
  // (System mode: the system's own SPL and group delay, the same whichever cabinet is picked)
  if (sysGraph() && (tab === 'spl' || tab === 'gd')) {
    const sc = systemSeries();
    if (sc) return sc;
  }
  if (!R) {
    // this cabinet has no driver (an absorber, say): show the others as the mic hears them
    if (tab !== 'spl' || proj.cabs.length < 2) return null;
    const st = [...stackSeries(), ...micSeries()],
      [f0, f1] = fRange();
    if (!st.length) return null;
    const all = [...st, ...measSeries()];
    if (UI.smooth) all.forEach((q) => smoothSeries(q, UI.smooth));
    return {
      xlog: true,
      xmin: f0,
      xmax: f1,
      series: all,
      yLabel: `dB SPL at the mic: the other cabinets (this one has no driver)${UI.smooth ? `, 1/${UI.smooth} octave smoothed` : ''}`,
    };
  }
  const f = R.f,
    [f0, f1] = fRange();
  const base = { xlog: true, xmin: f0, xmax: f1, series: [] };
  if (tab === 'spl') {
    const dB = pdB(),
      ov = overRatio(kAmp()),
      up = (a) => a.map((v) => v + dB);
    base.yLabel = `dB SPL @ 1 m${micOn() ? `; ${volOn() ? `mic averaged over its volume (${(micPts() || []).nP} points)` : danceOn() ? `the NPCs' ears (sphere head, ${(micPts() || []).nP} spots through their clips)` : 'the mic'} in the room` + (micOrders().length > 1 ? ` (${micOrders().length} bounce counts averaged)` : '') : ''}, ${driveLabel(pw())}`;
    base.series.push({ x: f, y: up(R.spl), color: C.accent, width: 2.2, label: 'This design', over: ov });
    if (ov) base.bands = overBands(f, ov);
    base.limHeat = overHeat(f, ov); // (shaded from Xmax to Xlim, and the horn below its lowest crossover)
    if (base.limHeat.length && !base.bands) base.bands = [];
    // bi-amp: the woofer and the horn, each on its own amp, as their own curves
    const BWN = R.splLf && R.splHf ? biampNames() : null;
    if (BWN)
      base.series.push(
        { x: f, y: up(R.splLf), color: BIAMP_C.lf, width: 1.4, label: BWN.lf },
        { x: f, y: up(R.splHf), color: BIAMP_C.hf, width: 1.4, label: BWN.hf },
      );
    // the spec sheets' curves shape it above 200 Hz (solveCab): the model alone, dotted, where that shows
    if (R.sheetDb.some((v, i) => Math.abs(v) > 0.25 && f[i] >= f0 && f[i] <= f1))
      base.series.push({
        x: f,
        y: up(R.spl.map((v, i) => v - R.sheetDb[i])),
        color: C.accent,
        width: 1,
        dash: [2, 3],
        label: 'T/S only',
      });
    // unfiltered: no DSP. Bi-amp: each driver on its own amp (the cabinet's sum would still hold the ways' filters)
    if (BWN && R.splLfRaw && R.splHfRaw)
      base.series.push(
        { x: f, y: up(R.splLfRaw), color: BIAMP_C.lf, width: 1, dash: [4, 3], label: `${BWN.lf} unfiltered` },
        { x: f, y: up(R.splHfRaw), color: BIAMP_C.hf, width: 1, dash: [4, 3], label: `${BWN.hf} unfiltered` },
      );
    else if (dspActive())
      base.series.push({ x: f, y: up(R.splRaw), color: C.accent, width: 1, dash: [4, 3], label: 'Unfiltered' });
    const pc = portComp(); // the ports' flow loss at this power: drawn once it passes half a dB
    if (pc && pc.worst.dB < -0.5)
      base.series.push({
        x: f,
        y: R.spl.map((v, i) => v + dB + pc.loss[i]),
        color: C.bad,
        width: 1.4,
        dash: [6, 3],
        label: `Compressed (${fmtW(pw())})`,
      });
    const stk = stackSeries();
    if (stk.length) {
      base.series[0].label = `${design.name || 'This cabinet'} (${fmtW(pw())})`;
      base.series.push(...stk);
    }
    base.series.push(...biampOthers()); // (System mode: the other bi-amp cabinets' woofer and horn, each its own)
    overlays().forEach((p) =>
      base.series.unshift({ x: p.f, y: up(p.spl), color: p.col, dash: p.dash, width: 1.4, label: p.name }),
    );
    base.series.push(...measSeries());
    base.series.push(...micSeries()); // the mics: the only curves that hear the room
    base.series.push(...liveSeries()); // live audio playing through a curve: its spectrum in and out
    if (UI.smooth) {
      base.series.forEach((q) => smoothSeries(q, UI.smooth));
      base.yLabel += `, 1/${UI.smooth} octave smoothed`;
    }
    if (design.target && design.target.pts.length >= 2) {
      const [tl, th] = targetBand(),
        tf = HC.logFreqs(tl, th, 60);
      const toff = tdrag ? tdrag.off : targetOffset() + dB;
      base.series.push({
        x: tf,
        y: tf.map((x) => targetAt(x) + toff),
        color: C.warn,
        width: 2,
        dash: [7, 4],
        label: design.target.level ? 'Target' : 'Target (shape)',
      });
      base.handles = design.target.pts.map((p) => ({ f: p[0], db: p[1] + toff }));
    }
    const m = Math.max(
      ...R.spl.filter((_, i) => f[i] >= f0 && f[i] <= f1).map((v) => v + dB),
      ...stk
        .filter((sr) => !/\(now\)$/.test(sr.label || ''))
        .map((sr) => Math.max(...sr.y.filter((v, i) => f[i] >= f0 && f[i] <= f1 && isFinite(v)))),
      ...(design.target ? design.target.pts.map((p) => p[1] + dB) : []),
    );
    [base.ymin, base.ymax] = dbLimits();
    void m; // the Range slider's bottom and top
    const axis2 = {
      unit: ' dB',
      min: -40,
      max: 10,
      ticks: [-40, -30, -20, -10, 0, 10],
      width: 1.6,
      dash: [],
      zero: true,
    };
    if (BWN && showDspCurve) {
      // (bi-amp: each way's whole chain, the input's and its own, at its amp level: two curves on the right axis)
      const xs = HC.logFreqs(Math.max(5, f0), f1, 240),
        inp = dspOf(design),
        line = (k) => {
          const ch = wayDsp(design, k),
            pad = Math.pow(10, Math.min(0, +(((design.pxo || {}).ampDb || {})[k] || 0)) / 20);
          return {
            y: xs.map((x) => 20 * Math.log10(HC.abs(HC.mul(HC.dspH(inp, x), HC.dspH(ch, x))) * pad + 1e-12)),
            color: BIAMP_C[k],
            label: `${BWN[k]} DSP`,
            legend: `${BWN[k]} DSP (right axis)`,
            dash: [5, 3],
          };
        },
        L = [line('lf'), line('hf')];
      base.series2 = { ...axis2, x: xs, ...L[0], dash: [], lines: L };
    } else if (chainActive(dspEdit()) && showDspCurve) {
      // (the chain the DSP card is editing: the input, or in bi-amp one way's own)
      const xs = HC.logFreqs(Math.max(5, f0), f1, 240),
        ch = dspEdit();
      base.series2 = {
        ...axis2,
        x: xs,
        y: xs.map((x) => 20 * Math.log10(HC.abs(HC.dspH(ch, x)) + 1e-12)),
        color: C.ok,
        label: 'DSP filter',
        legend: 'DSP filter (right axis)',
      };
    }
  } else if (tab === 'imp') {
    base.yLabel = 'Ω';
    base.series.push({ x: f, y: R.ze, color: C.accent, width: 2, label: '|Ze|' });
    base.series2 = { x: f, y: R.zePh, color: C.muted, label: 'phase (°)', min: -90, max: 90 };
    overlays().forEach((p) =>
      base.series.unshift({ x: p.f, y: p.ze, color: p.col, dash: p.dash, width: 1.2, label: p.name }),
    );
    base.ymin = 0;
  } else if (tab === 'exc') {
    const kx = kAmp(),
      ov = overRatio(kx);
    base.yLabel = `mm peak @ ${driveLabel(pw())}`;
    base.series.push({
      x: f,
      y: R.x.map((v) => v * kx),
      color: C.accent,
      width: 2,
      label: 'Cone excursion',
      over: ov,
    });
    if (ov) base.bands = overBands(f, ov);
    base.limHeat = overHeat(f, ov, true);
    if (R.Xmax) base.hlines = [{ y: R.Xmax, color: C.bad, label: `Xmax ${R.Xmax} mm (end of the linear range)` }];
    if (R.Xlim)
      base.hlines.push({
        y: R.Xlim,
        color: C.ink,
        label: `${R.XlimK} ${R.Xlim} mm (${R.XlimK === 'Xdamage' ? 'damage' : 'mechanical limit'})`,
      });
    // the passive radiators' own: their excursion, and their Xmax (the smallest, when they differ)
    if (R.xPr) {
      const xm = Math.min(
        ...design.drivers
          .map((d) => specOf(d.key))
          .filter((q) => isPR(q) && q.Xmax > 0)
          .map((q) => q.Xmax),
      );
      base.series.push({ x: f, y: R.xPr.map((v) => v * kx), color: C.driver, width: 2, label: 'PR excursion' });
      if (isFinite(xm))
        (base.hlines = base.hlines || []).push({ y: xm, color: C.warn, dash: [5, 3], label: `PR Xmax ${xm} mm` });
    }
    overlays().forEach((p) =>
      base.series.unshift({
        x: p.f,
        y: p.x.map((v) => v * kx),
        color: p.col,
        dash: p.dash,
        width: 1.2,
        label: p.name,
      }),
    );
    base.ymin = 0;
  } else if (tab === 'load') {
    base.yLabel = 'normalised to ρc/Sd';
    base.series.push(
      { x: f, y: R.ra, color: C.accent, width: 2, label: 'Resistance Ra' },
      { x: f, y: R.xa, color: C.driver, width: 1.5, label: 'Reactance Xa' },
    );
  } else if (tab === 'gd') {
    // in ms, or in cycles (UI.gdCyc): the delay times the frequency, how many of its own periods each one is late
    const cyc = !!UI.gdCyc,
      cv = (x, y) => (cyc ? y.map((v, i) => (v * x[i]) / 1000) : y);
    base.yLabel = cyc ? 'cycles late' : 'ms';
    const gd = cv(f, R.gd);
    base.series.push({ x: f, y: gd, color: C.accent, width: 2, label: 'Group delay' });
    // a stack (System): each other cabinet's, and the system's as a whole
    const stk = stackGdSeries().map((q) => ({ ...q, y: cv(q.x, q.y) }));
    if (stk.length) {
      base.series[0].label = design.name || 'This cabinet';
      base.series.push(...stk);
    }
    overlays().forEach(
      (p) =>
        p.gd &&
        base.series.unshift({ x: p.f, y: cv(p.f, p.gd), color: p.col, dash: p.dash, width: 1.2, label: p.name }),
    );
    // (fitted to the curves shown, over the frequencies shown: a hidden curve's spikes don't stretch it)
    const shown = base.series.filter((q) => q.mic || !lgHid(lgKey(q))),
      vals = shown.flatMap((q) => q.y.filter((v, i) => q.x[i] >= Math.max(f0, 15) && q.x[i] <= f1 && isFinite(v)));
    if (vals.length) {
      let lo = Math.min(...vals),
        hi = Math.max(...vals);
      const span = cyc ? 0.2 : 2; // (at least this tall: a flat curve isn't blown up into noise)
      if (hi - lo < span) [lo, hi] = [(lo + hi) / 2 - span / 2, (lo + hi) / 2 + span / 2];
      const pad = (hi - lo) * 0.06;
      base.ymin = lo - pad;
      base.ymax = hi + pad;
    } else [base.ymin, base.ymax] = [0, cyc ? 1 : 10];
  } else if (tab === 'vel') {
    base.yLabel = `m/s peak @ ${driveLabel(pw())}`;
    const kv = kAmp();
    let anyOver = [];
    R.radLabels.forEach((lb, k) => {
      const p = R.ports[k],
        pi = p ? (A.paths || []).findIndex((q) => q.src.id === p.pid) : -1;
      const col = pi >= 0 ? pathColor(pi) : k ? C.driver : C.accent;
      const nm =
        p && p.name
          ? p.name
          : p && p.port && !p.tube
            ? `${prettyRad(lb).replace(/ (mouth|start)$/, '')} port`
            : prettyRad(lb);
      if (p)
        base.series.push({
          x: f,
          y: f.map((fq) => portLimit(p, fq)),
          color: col,
          width: 1,
          dash: [5, 4],
          label: `${nm} limit (${portEdge(p.pid).name})`,
        });
      const ov = p ? portRatio(k, kv) : null;
      if (ov) anyOver = anyOver.length ? anyOver.map((v, i) => Math.max(v, ov[i])) : ov;
      base.series.push({
        x: f,
        y: R.vel.map((v) => v[k] * kv),
        color: col,
        width: 2,
        label: p && p.port ? `${nm} (narrowest)` : nm,
        over: ov,
      });
    });
    if (anyOver.some((v) => v > 1)) base.bands = overBands(f, anyOver);
    base.ymin = 0;
    const top = Math.max(
      ...R.vel.flatMap((v, i) => (f[i] >= fRange()[0] && f[i] <= fRange()[1] ? v.map((x) => x * kv) : [0])),
    );
    base.ymax = Math.max(20, Math.ceil((top * 1.25) / 5) * 5);
  } else if (tab === 'max') {
    base.yLabel = 'dB SPL @ 1 m';
    base.series.push({ x: f, y: R.maxSpl, color: C.accent, width: 2.4, label: 'Max SPL' });
    if (R.Pe)
      base.series.push({ x: f, y: R.maxTh, color: C.warn, width: 1, dash: [4, 3], label: `Thermal (${R.Pe} W)` });
    if (R.Xmax)
      base.series.push({ x: f, y: R.maxX, color: C.bad, width: 1, dash: [4, 3], label: `Xmax (${R.Xmax} mm)` });
    if (R.maxPort.some(isFinite))
      base.series.push({ x: f, y: R.maxPort, color: C.driver, width: 1, dash: [2, 3], label: 'Port noise' });
    overlays().forEach(
      (p) => p.max && base.series.unshift({ x: p.f, y: p.max, color: p.col, dash: p.dash, width: 1.2, label: p.name }),
    );
    const m = Math.max(...R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= f0 && f[i] <= f1));
    base.ymax = Math.ceil((m + 4) / 5) * 5;
    base.ymin = base.ymax - 40;
    if (!R.Pe && !R.Xmax) base.note = 'Set Pe and Xmax for the driver to see limits.';
  } else if (tab === 'area') {
    base.xlog = false;
    base.xLabel = 'distance along path (cm)';
    base.yLabel = 'cross-section (cm²)';
    base.xmin = 0;
    base.ymin = 0;
    let xmax = 10;
    (A.paths || []).forEach((P, i) => {
      const xs = P.m.samples.map((s) => s.s / 10),
        ys = P.m.samples.map((s) => (s.h * design.W) / 100);
      xmax = Math.max(xmax, ...xs);
      base.series.push({ x: xs, y: ys, color: pathColor(i), width: 2, label: `Path ${P.src.name}` });
    });
    base.xmax = xmax;
    base.vlines = [];
    (A.driverInfo || []).forEach((di) => {
      for (const [sd, w] of [
        [di.front, 'front'],
        [di.rear, 'rear'],
      ])
        if (sd.kind === 'path') base.vlines.push({ x: sd.s / 10, color: C.driver, label: `${w}` });
    });
  } else if (tab === 'step') {
    if (!T) return { pending: true };
    base.xlog = false;
    base.xLabel = 'ms';
    base.xmin = 0;
    base.xmax = design.tMax || 100;
    base.yLabel = 'normalised';
    const n = Math.round((base.xmax / 1000) * T.fs),
      t = [],
      st = [],
      ir = [];
    const ms = Math.max(...T.step.slice(0, n).map(Math.abs)) || 1,
      mi = Math.max(...T.ir.slice(0, n).map(Math.abs)) || 1;
    for (let i = 0; i < n; i++) {
      t.push((i / T.fs) * 1000);
      st.push(T.step[i] / ms);
      ir.push(T.ir[i] / mi);
    }
    base.series.push(
      { x: t, y: ir, color: C.muted, width: 1, label: 'Impulse' },
      { x: t, y: st, color: C.accent, width: 2.2, label: 'Step' },
    );
    base.ymin = -1.1;
    base.ymax = 1.1;
  } else if (tab === 'decay') {
    if (!T) return { pending: true };
    return { heat: true };
  }
  return base;
}
const prettyRad = (lb) => {
  const mt = /tube (\w+) (start|end)/.exec(lb || '');
  if (mt) return portName(mt[1]);
  const m = /path (\d+) (start|end)/.exec(lb || '');
  if (m) {
    const p = design.paths.find((q) => q.id === +m[1]);
    return `Path ${p ? p.name : '?'} ${m[2] === 'end' ? 'mouth' : 'start'}`;
  }
  return lb === 'driver front'
    ? 'Cone (front)'
    : lb === 'driver rear'
      ? 'Cone (rear)'
      : lb === 'horn mouth'
        ? 'Horn mouth'
        : lb === 'driver exit'
          ? 'Driver exit'
          : lb;
};
const pinCol = (i) => ['#8a96a0', '#b08a5a', '#8a72b5', '#5f9e8a', '#b56f80'][i % 5];

function niceTicks(a, b, n) {
  const span = b - a,
    step0 = span / n,
    mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const st = [1, 2, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || mag * 10;
  const out = [];
  for (let v = Math.ceil(a / st) * st; v <= b + 1e-9; v += st) out.push(+v.toFixed(10));
  return out;
}

/** Log-frequency axis labels: decade lines show their full value (10, 100, 1k), every other gridline just its
 *  leading digit 2–9. Placed by priority (decades, 5, 2, 3, then the rest); a label that would touch one already
 *  placed is dropped, so narrow charts show fewer digits and wide ones show them all. */
function drawLogLabels(c, f0, f1, X, y) {
  const items = [];
  for (let d = Math.pow(10, Math.floor(Math.log10(f0))); d <= f1; d *= 10)
    for (let m = 1; m <= 9; m++) {
      const v = d * m;
      if (v < f0 * 0.999 || v > f1 * 1.001) continue;
      const decade = m === 1;
      const txt = decade ? (v >= 1000 ? v / 1000 + 'k' : String(v)) : String(m);
      items.push({ v, txt, decade, pri: decade ? 0 : m === 5 ? 1 : m === 2 ? 2 : m === 3 ? 3 : 4 + m });
    }
  items.sort((a, b) => a.pri - b.pri || a.v - b.v);
  const placed = [],
    pad = 4;
  c.textAlign = 'center';
  c.textBaseline = 'alphabetic';
  for (const it of items) {
    c.font = `${it.decade ? '600 ' : ''}10.5px ${C.mono}`;
    const w = c.measureText(it.txt).width,
      x = X(it.v),
      a = x - w / 2 - pad,
      b = x + w / 2 + pad;
    if (placed.some((q) => a < q.b && b > q.a)) continue;
    placed.push({ a, b });
    c.fillStyle = it.decade ? C.ink : C.muted;
    c.fillText(it.txt, x, y);
  }
  c.font = `10.5px ${C.mono}`;
  c.fillStyle = C.muted;
}
function drawChart() {
  const W = chartCv.width / view.dpr,
    H = chartCv.height / view.dpr;
  if (!W) return;
  const c = cctx;
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  c.fillStyle = C.raised;
  c.fillRect(0, 0, W, H);
  const cfg = seriesFor();
  chartCfg = cfg;
  if (cfg && cfg.series) {
    // curves unticked in the legend: kept for the legend, not drawn, not in the scale or the hover
    cfg.all = cfg.series;
    cfg.series = cfg.series.filter((q) => q.mic || !lgHid(lgKey(q))); // (the mic's: shown while the mic is on)
    cfg.series2All = cfg.series2;
    if (cfg.series2 && cfg.series2.lines) {
      const Ls = cfg.series2.lines.filter((l) => !lgHid('dsp:' + l.legend));
      cfg.series2 = Ls.length ? { ...cfg.series2, ...Ls[0], lines: Ls } : null;
    } else if (cfg.series2 && lgHid('dsp:' + (cfg.series2.legend || cfg.series2.label))) cfg.series2 = null;
    cfg.bandsAll = cfg.bands;
    cfg.limHeatAll = cfg.limHeat;
    if (cfg.bands && lgHid('bands')) {
      cfg.bands = null;
      cfg.limHeat = null;
      cfg.series = cfg.series.map((q) => (q.over ? { ...q, over: null } : q));
    }
  }
  if (NZ && (NZ.on || $('noiseSel'))) queueMicrotask(noiseSync); // the pink noise follows its curve
  c.font = `12px ${C.font}`;
  c.fillStyle = C.muted;
  c.textAlign = 'center';
  if (!cfg) {
    const msg = !design.drivers.length
      ? 'Drag the driver button in the search box onto a board to see the response.'
      : (A && A.warnings && A.warnings.find((w) => /Nothing radiates|blocked/.test(w))) ||
        'Draw boards, an air path and a driver to see the response.';
    c.fillText(msg, W / 2, H / 2);
    return;
  }
  if (cfg.pending) {
    c.fillText('Computing time response…', W / 2, H / 2);
    return;
  }
  if (cfg.heat) {
    drawDecay(c, W, H);
    return;
  }
  const L = 46,
    Rr = cfg.series2 ? 40 : 14,
    Tp = 12,
    B = 30,
    pw = W - L - Rr,
    ph = H - Tp - B;
  let ymin = cfg.ymin,
    ymax = cfg.ymax;
  if (ymin == null || ymax == null) {
    let lo = Infinity,
      hi = -Infinity;
    for (const s of cfg.series)
      s.x.forEach((x, i) => {
        if (x >= cfg.xmin && x <= cfg.xmax && isFinite(s.y[i])) {
          lo = Math.min(lo, s.band ? s.lo[i] : s.y[i]);
          hi = Math.max(hi, s.band ? s.hi[i] : s.y[i]);
        }
      });
    (cfg.hlines || []).forEach((h) => {
      hi = Math.max(hi, h.y * 1.1);
    });
    if (!isFinite(lo)) {
      lo = 0;
      hi = 1;
    }
    if (ymin == null) ymin = lo - (hi - lo) * 0.05;
    if (ymax == null) ymax = hi + (hi - lo) * 0.08 + 1e-9;
  }
  const X = (x) =>
    L +
    (cfg.xlog ? Math.log(x / cfg.xmin) / Math.log(cfg.xmax / cfg.xmin) : (x - cfg.xmin) / (cfg.xmax - cfg.xmin)) * pw;
  const Y = (y) => Tp + (1 - (y - ymin) / (ymax - ymin)) * ph;
  cfg.X = X;
  cfg.Y = Y;
  cfg.L = L;
  cfg.pw = pw;
  cfg.Tp = Tp;
  cfg.ph = ph;
  cfg.ymin = ymin;
  cfg.ymax = ymax;
  // grid
  c.strokeStyle = C.line;
  c.lineWidth = 1;
  c.fillStyle = C.muted;
  c.font = `10.5px ${C.mono}`;
  const xt = cfg.xlog
    ? [10, 100, 1000, 10000].filter((v) => v >= cfg.xmin && v <= cfg.xmax)
    : niceTicks(cfg.xmin, cfg.xmax, 8);
  if (cfg.xlog) {
    c.beginPath();
    for (let d = 10; d <= cfg.xmax; d *= 10)
      for (let m = 1; m < 10; m++) {
        const v = d * m;
        if (v < cfg.xmin || v > cfg.xmax) continue;
        c.moveTo(X(v) + 0.5, Tp);
        c.lineTo(X(v) + 0.5, Tp + ph);
      }
    c.globalAlpha = 0.45;
    c.stroke();
    c.globalAlpha = 1;
  }
  c.beginPath();
  xt.forEach((v) => {
    c.moveTo(Math.round(X(v)) + 0.5, Tp);
    c.lineTo(Math.round(X(v)) + 0.5, Tp + ph);
  });
  c.stroke();
  if (cfg.xlog) drawLogLabels(c, cfg.xmin, cfg.xmax, X, H - B + 14);
  else {
    c.textAlign = 'center';
    xt.forEach((v) => c.fillText(String(v), X(v), H - B + 14));
  }
  const yt = niceTicks(ymin, ymax, 6);
  c.beginPath();
  yt.forEach((v) => {
    c.moveTo(L, Math.round(Y(v)) + 0.5);
    c.lineTo(L + pw, Math.round(Y(v)) + 0.5);
  });
  c.stroke();
  c.textAlign = 'right';
  yt.forEach((v) => c.fillText(Math.abs(v) >= 100 ? v.toFixed(0) : +v.toFixed(2), L - 5, Y(v) + 3.5));
  c.textAlign = 'left';
  c.font = `11px ${C.font}`;
  c.fillText(cfg.yLabel || '', L + 4, Tp + 12);
  c.textAlign = 'right';
  c.fillText(cfg.xLabel || 'Hz', L + pw - 4, H - B + 26 > H ? H - 2 : H - B + 26);
  c.save();
  c.beginPath();
  c.rect(L, Tp, pw, ph);
  c.clip();
  (cfg.hlines || []).forEach((h) => {
    c.strokeStyle = h.color;
    c.setLineDash([5, 4]);
    c.lineWidth = 1.2;
    c.beginPath();
    c.moveTo(L, Y(h.y));
    c.lineTo(L + pw, Y(h.y));
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = h.color;
    c.textAlign = 'right';
    c.fillText(h.label, L + pw - 4, Y(h.y) - 4);
  });
  (cfg.vlines || []).forEach((h) => {
    c.strokeStyle = h.color;
    c.setLineDash([3, 3]);
    c.beginPath();
    c.moveTo(X(h.x), Tp);
    c.lineTo(X(h.x), Tp + ph);
    c.stroke();
    c.setLineDash([]);
    c.fillStyle = h.color;
    c.textAlign = 'left';
    c.fillText(h.label, X(h.x) + 3, Tp + 24);
  });
  if (cfg.limHeat && cfg.limHeat.length)
    // (graded: a faint orange-red just past Xmax, deepening to solid red at Xlim; the horn's the same below its
    // lowest crossover)
    for (const h of cfg.limHeat)
      h.t.forEach((t, i) => {
        if (!(t >= 0)) return;
        const fl = i ? Math.sqrt(h.f[i - 1] * h.f[i]) : h.f[i],
          fr = i < h.f.length - 1 ? Math.sqrt(h.f[i] * h.f[i + 1]) : h.f[i],
          x0 = X(Math.max(fl, cfg.xmin)),
          x1 = X(Math.min(fr, cfg.xmax));
        if (x1 <= x0) return;
        const k = Math.min(1, t);
        c.fillStyle = HEAT_LO;
        c.globalAlpha = 0.12 * (1 - k);
        c.fillRect(x0, Tp, x1 - x0 + 0.5, ph);
        c.fillStyle = C.bad;
        c.globalAlpha = 0.06 + 0.5 * k;
        c.fillRect(x0, Tp, x1 - x0 + 0.5, ph);
        c.globalAlpha = 1;
      });
  else
    (cfg.bands || []).forEach(([a, b]) => {
      const x0 = X(Math.max(a, cfg.xmin)),
        x1 = X(Math.min(b, cfg.xmax));
      if (x1 <= x0) return;
      c.fillStyle = C.bad;
      c.globalAlpha = 0.1;
      c.fillRect(x0, Tp, x1 - x0, ph);
      c.globalAlpha = 1;
    });
  if (cfg.series2) {
    const s2 = cfg.series2,
      Y2 = (y) => Tp + (1 - (y - s2.min) / (s2.max - s2.min)) * ph;
    if (s2.zero) {
      c.strokeStyle = s2.color;
      c.globalAlpha = 0.35;
      c.setLineDash([2, 4]);
      c.lineWidth = 1;
      c.beginPath();
      c.moveTo(L, Y2(0));
      c.lineTo(L + pw, Y2(0));
      c.stroke();
      c.globalAlpha = 1;
    }
    for (const ln of s2.lines || [s2]) {
      c.strokeStyle = ln.color;
      c.lineWidth = ln.width || s2.width || 1;
      c.setLineDash(ln.dash || s2.dash || [2, 3]);
      c.beginPath();
      let st = false;
      s2.x.forEach((x, i) => {
        if (x < cfg.xmin || x > cfg.xmax) return;
        const px = X(x),
          py = Y2(ln.y[i]);
        st ? c.lineTo(px, py) : c.moveTo(px, py);
        st = true;
      });
      c.stroke();
    }
    c.setLineDash([]);
  }
  for (const s of cfg.series)
    if (s.band) {
      // a spread: shaded between its low and high edges
      const idx = s.x
        .map((x, i) => i)
        .filter(
          (i) => s.x[i] >= cfg.xmin * 0.98 && s.x[i] <= cfg.xmax * 1.02 && isFinite(s.lo[i]) && isFinite(s.hi[i]),
        );
      if (idx.length < 2) continue;
      c.beginPath();
      idx.forEach((i, k) => (k ? c.lineTo(X(s.x[i]), Y(s.hi[i])) : c.moveTo(X(s.x[i]), Y(s.hi[i]))));
      idx
        .slice()
        .reverse()
        .forEach((i) => c.lineTo(X(s.x[i]), Y(s.lo[i])));
      c.closePath();
      c.fillStyle = rgba(s.color, 0.16);
      c.fill();
    }
  for (const s of cfg.series) {
    if (s.band) continue;
    c.strokeStyle = s.color;
    c.lineWidth = s.width || 1.5;
    c.setLineDash(s.dash || []);
    c.beginPath();
    let st = false;
    s.x.forEach((x, i) => {
      const y = s.y[i];
      if (x < cfg.xmin * 0.98 || x > cfg.xmax * 1.02 || !isFinite(y)) {
        st = false;
        return;
      }
      const px = X(x),
        py = Y(y);
      st ? c.lineTo(px, py) : c.moveTo(px, py);
      st = true;
    });
    c.stroke();
    c.setLineDash([]);
    if (s.over) {
      // red wherever the cone is past Xmax (crossings interpolated)
      c.strokeStyle = C.bad;
      c.lineWidth = (s.width || 1.5) + 0.8;
      c.beginPath();
      for (let i = 1; i < s.x.length; i++) {
        const r0 = s.over[i - 1],
          r1 = s.over[i];
        if ((r0 <= 1 && r1 <= 1) || !isFinite(s.y[i]) || !isFinite(s.y[i - 1])) continue;
        const tc = (1 - r0) / (r1 - r0 || 1e-9),
          t0 = r0 > 1 ? 0 : tc,
          t1 = r1 > 1 ? 1 : tc;
        const ax = X(s.x[i - 1]),
          bx = X(s.x[i]),
          ay = Y(s.y[i - 1]),
          by = Y(s.y[i]);
        c.moveTo(ax + (bx - ax) * t0, ay + (by - ay) * t0);
        c.lineTo(ax + (bx - ax) * t1, ay + (by - ay) * t1);
      }
      c.stroke();
    }
  }
  if (cfg.handles)
    for (const h of cfg.handles) {
      // EQ-style target handles
      const px = X(h.f),
        py = Y(h.db);
      c.fillStyle = C.raised;
      c.strokeStyle = C.warn;
      c.lineWidth = 2;
      c.beginPath();
      c.arc(px, py, 6, 0, 7);
      c.fill();
      c.stroke();
    }
  c.restore();
  if (cfg.series2) {
    const s2 = cfg.series2;
    c.fillStyle = s2.unit ? s2.color : C.muted;
    c.textAlign = 'left';
    c.font = `10.5px ${C.mono}`;
    (s2.ticks || [-90, -45, 0, 45, 90]).forEach((v) =>
      c.fillText(v + (s2.unit ? '' : '°'), L + pw + 4, Tp + (1 - (v - s2.min) / (s2.max - s2.min)) * ph + 3.5),
    );
    if (s2.unit) c.fillText('dB', L + pw + 4, Tp + ph + 16);
  }
  if (cfg.note) {
    c.fillStyle = C.muted;
    c.textAlign = 'center';
    c.font = `12px ${C.font}`;
    c.fillText(cfg.note, L + pw / 2, Tp + ph / 2);
  }
  if (chartHover && chartHover.x >= L && chartHover.x <= L + pw) {
    const px = chartHover.x;
    c.strokeStyle = C.muted;
    c.lineWidth = 1;
    c.beginPath();
    c.moveTo(px + 0.5, Tp);
    c.lineTo(px + 0.5, Tp + ph);
    c.stroke();
    const xv = cfg.xlog
      ? cfg.xmin * Math.pow(cfg.xmax / cfg.xmin, (px - L) / pw)
      : cfg.xmin + ((px - L) / pw) * (cfg.xmax - cfg.xmin);
    const lines = [`${cfg.xlog ? xv.toFixed(xv < 100 ? 1 : 0) + ' Hz' : xv.toFixed(1) + ' ' + (cfg.xLabel || '')}`];
    for (const s of cfg.series.slice().reverse()) {
      let bi = 0,
        bd = Infinity;
      s.x.forEach((x, i) => {
        const d = Math.abs(x - xv);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      const v = s.y[bi];
      if (s.band) {
        if (isFinite(s.sd[bi])) lines.push(`Spread over the volume: ±${s.sd[bi].toFixed(1)} dB`);
        continue;
      }
      if (isFinite(v)) {
        lines.push(
          `${s.label}: ${Math.abs(v) >= 100 ? v.toFixed(1) : v.toFixed(2)}${s.over && tab === 'spl' ? ` · ${(s.over[bi] * R.Xmax).toFixed(1)} mm${s.over[bi] > 1 ? ' OVER' : ''}` : ''}`,
        );
        const py = Y(v);
        if (py >= Tp && py <= Tp + ph) {
          c.fillStyle = s.color;
          c.beginPath();
          c.arc(px, py, 3, 0, 7);
          c.fill();
        }
      }
    }
    if (cfg.series2 && cfg.series2.unit) {
      const s2 = cfg.series2;
      let bi = 0,
        bd = Infinity;
      s2.x.forEach((x, i) => {
        const d = Math.abs(Math.log(x / xv));
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      for (const ln of s2.lines || [s2]) {
        const v = ln.y[bi];
        lines.push(`${ln.label}: ${v >= 0 ? '+' : ''}${v.toFixed(1)}${s2.unit}`);
        const py = Tp + (1 - (v - s2.min) / (s2.max - s2.min)) * ph;
        if (py >= Tp && py <= Tp + ph) {
          c.fillStyle = ln.color;
          c.beginPath();
          c.arc(px, py, 3, 0, 7);
          c.fill();
        }
      }
    }
    c.font = `11px ${C.mono}`;
    const w = Math.max(...lines.map((l) => c.measureText(l).width)) + 12,
      h = lines.length * 15 + 6;
    const bx = px + 10 + w > L + pw ? px - 10 - w : px + 10;
    c.fillStyle = rgba(C.panel, 0.95);
    c.strokeStyle = C.line;
    c.fillRect(bx, Tp + 4, w, h);
    c.strokeRect(bx + 0.5, Tp + 4.5, w, h);
    c.fillStyle = C.ink;
    c.textAlign = 'left';
    lines.forEach((l, i) => c.fillText(l, bx + 6, Tp + 18 + i * 15));
  }
}
function drawDecay(c, W, H) {
  const csd = T.csd,
    L = 46,
    Rr = 14,
    Tp = 12,
    B = 30,
    pw = W - L - Rr,
    ph = H - Tp - B;
  const f0 = Math.max(10, fRange()[0]),
    f1 = Math.min(fRange()[1], csd.fMax || 1e9); // the SPL graph's range (as far as the time response reaches)
  const nT = csd.slices.length,
    img = c.createImageData(Math.max(1, Math.floor(pw * view.dpr)), Math.max(1, Math.floor(ph * view.dpr)));
  const ramp = (v) => {
    // v 0..1 -> perceptual-ish blue-teal-yellow
    const stops = [
      [16, 24, 48],
      [33, 84, 160],
      [31, 143, 134],
      [214, 196, 72],
      [252, 245, 210],
    ];
    const x = clamp(v, 0, 1) * (stops.length - 1),
      i = Math.min(stops.length - 2, Math.floor(x)),
      t = x - i;
    return stops[i].map((a, k) => a + (stops[i + 1][k] - a) * t);
  };
  const floor = 40;
  for (let py = 0; py < img.height; py++) {
    const ts = (py / img.height) * (nT - 1),
      si = Math.floor(ts);
    const sl = csd.slices[si];
    for (let px = 0; px < img.width; px++) {
      const f = f0 * Math.pow(f1 / f0, px / img.width),
        bi = Math.round(f / csd.df);
      const db = 20 * Math.log10((sl[bi] || 1e-12) / csd.ref);
      const col = ramp((db + floor) / floor),
        o = (py * img.width + px) * 4;
      img.data[o] = col[0];
      img.data[o + 1] = col[1];
      img.data[o + 2] = col[2];
      img.data[o + 3] = 255;
    }
  }
  c.putImageData(img, Math.round(L * view.dpr), Math.round(Tp * view.dpr));
  c.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  c.fillStyle = C.muted;
  c.font = `10.5px ${C.mono}`;
  c.textAlign = 'center';
  drawLogLabels(c, f0, f1, (v) => L + (Math.log(v / f0) / Math.log(f1 / f0)) * pw, H - B + 14);
  c.textAlign = 'right';
  const tMax = (nT - 1) * csd.tStep * 1000;
  const tSt = [1, 2, 5, 10, 20, 25, 50, 100, 200, 250, 500].find((v) => tMax / v <= 7) || 500; // about 6 labels
  for (let t = 0; t <= tMax + 1e-6; t += tSt) c.fillText(+t.toFixed(1) + ' ms', L - 4, Tp + (t / tMax) * ph + 3.5);
  c.textAlign = 'right';
  c.font = `11px ${C.font}`;
  c.fillText('Hz · colour = level re. first slice (0 to −40 dB)', L + pw, H - 4);
}
const chartInv = (px, py) => {
  const c = chartCfg;
  return [c.xmin * Math.pow(c.xmax / c.xmin, (px - c.L) / c.pw), c.ymin + (1 - (py - c.Tp) / c.ph) * (c.ymax - c.ymin)];
};
const nearHandle = (px, py) => {
  const c = chartCfg;
  if (!c || !c.handles) return -1;
  let bi = -1,
    bd = 12;
  c.handles.forEach((h, i) => {
    const d = hyp(c.X(h.f) - px, c.Y(h.db) - py);
    if (d < bd) {
      bd = d;
      bi = i;
    }
  });
  return bi;
};
chartCv.addEventListener('pointerdown', (e) => {
  if (tab !== 'spl' || !design.target || tuneJob) return;
  const r = chartCv.getBoundingClientRect(),
    i = nearHandle(e.clientX - r.left, e.clientY - r.top);
  if (i < 0) return;
  try {
    chartCv.setPointerCapture(e.pointerId);
  } catch (err) {}
  commit();
  tdrag = { i, off: targetOffset() + pdB() };
  e.preventDefault();
});
chartCv.addEventListener('pointerup', () => {
  if (tdrag) {
    tdrag = null;
    LS.set('shl.design', JSON.stringify(design));
    refreshLegend();
    stats();
  }
});
chartCv.addEventListener('dblclick', (e) => {
  if (tab !== 'spl' || !design.target || !chartCfg || tuneJob) return;
  const r = chartCv.getBoundingClientRect(),
    px = e.clientX - r.left,
    py = e.clientY - r.top,
    i = nearHandle(px, py);
  commit();
  if (i >= 0) {
    if (design.target.pts.length > 2) design.target.pts.splice(i, 1);
  } else if (px > chartCfg.L && px < chartCfg.L + chartCfg.pw) {
    const [f, db] = chartInv(px, py);
    design.target.pts.push([+f.toFixed(1), +(db - targetOffset() - pdB()).toFixed(1)]);
    design.target.pts.sort((a, b) => a[0] - b[0]);
  }
  drawChart();
  stats();
});
chartCv.addEventListener('pointermove', (e) => {
  const r = chartCv.getBoundingClientRect(),
    px = e.clientX - r.left,
    py = e.clientY - r.top;
  if (tdrag && chartCfg) {
    const P = design.target.pts,
      [f, db] = chartInv(px, py),
      i = tdrag.i;
    const fl = i > 0 ? P[i - 1][0] * 1.04 : chartCfg.xmin,
      fh = i < P.length - 1 ? P[i + 1][0] / 1.04 : chartCfg.xmax;
    P[i] = [+clamp(f, fl, fh).toFixed(1), +(db - tdrag.off).toFixed(1)];
    chartHover = { x: chartCfg.X(P[i][0]), y: py };
    drawChart();
    return; // keep the readout on the dragged handle
  }
  chartCv.style.cursor = tab === 'spl' && nearHandle(px, py) >= 0 ? 'grab' : 'default';
  chartHover = { x: px, y: py };
  drawChart();
});
chartCv.addEventListener('pointerleave', () => {
  chartHover = null;
  drawChart();
});

// ---- bi-amp's two ways on the graph: the woofer's colour and the horn's, their names
var BIAMP_C = { lf: '#4cc9f0', hf: '#f15bb5' };
function biampNames() {
  const W = A && A.net ? pxoWays(A.net.drivers, design) : null;
  return W ? { lf: W.lfName, hf: W.hfName } : { lf: 'Woofer', hf: 'HF' };
}
/** System mode: every other cabinet that is bi-amped, its woofer and its horn as their own curves (each at its own
 *  amp's power, through its chain and the input's, its copies together), dashed, beside the cabinet being worked on */
var biampMemo = new WeakMap(); // a cabinet's solve -> its two curves
function biampOthers(withActive) {
  if (appMode() === 'cabinet') return [];
  const out = [];
  proj.cabs.forEach((d, i) => {
    // (the cabinet picked, on the system's graph: its own two curves from its solve, at its power)
    if (i === proj.active && withActive) {
      if (!design.hidden && R && R.splLf && R.splHf) {
        const nm = design.name || 'Cabinet ' + (i + 1),
          N = biampNames(),
          dB = pdB();
        for (const k of ['lf', 'hf'])
          out.push({
            x: R.f,
            y: R[k === 'lf' ? 'splLf' : 'splHf'].map((v) => v + dB),
            color: BIAMP_C[k],
            width: 1.4,
            dash: [6, 3],
            label: `${nm}: ${N[k]}`,
            key: `bw:${nm}:${k}`,
          });
      }
      return;
    }
    if (i === proj.active || !d || d.hidden || !biamp(d)) return;
    const SV = otherSolved(d);
    if (!SV || !SV.S.length || !SV.S[0].ways) return;
    let c = biampMemo.get(SV);
    if (!c) {
      const nc = copiesOf(d),
        dB = (q, f) => 20 * Math.log10((HC.abs(q) * nc * HC.abs(HC.dspH(SV.dsp, f)) * SV.k) / 2e-5 + 1e-20),
        W = pxoWays(
          SV.P2.drivers.map((q) => q.raw),
          d,
        ) || { lfName: 'Woofer', hfName: 'HF' };
      c = {
        lf: SV.S.map((s, j) => dB(s.ways.lf, FREQS[j])),
        hf: SV.S.map((s, j) => dB(s.ways.hf, FREQS[j])),
        W,
      };
      biampMemo.set(SV, c);
    }
    const nm = d.name || 'Cabinet ' + (i + 1);
    for (const k of ['lf', 'hf'])
      out.push({
        x: FREQS,
        y: c[k],
        color: BIAMP_C[k],
        width: 1.4,
        dash: [6, 3],
        label: `${nm}: ${c.W[k + 'Name']}`,
        key: `bw:${nm}:${k}`,
      });
  });
  return out;
}

// ---- how far past its limits a driver is driven, frequency by frequency, for the graph's shading: [{ f, t }] with t
// below 0 where it is within its limits, 0 just past them and 1 (and on) well past. The cone: 0 at Xmax, 1 at its
// Xlim / Xdamage (twice Xmax when the sheet gives none). The horn (a compression driver, no Xmax on its sheet): against
// its sheet's own power test, pink noise at its AES watts through a 12 dB/oct high-pass at its lowest crossover. At
// each frequency, what it gets here (the Power setting through its amp level and filters) over what that test gave it
// there: 0 at the same, 1 at four times (6 dB more).
var HEAT_LO = '#ff6a3d';
function overHeat(f, ov, coneOnly) {
  const out = [];
  if (ov && R.Xmax) {
    const lim = R.Xlim > R.Xmax ? R.Xlim / R.Xmax : 2;
    out.push({ f, t: ov.map((r) => (r > 1 ? (r - 1) / (lim - 1) : -1)) });
  }
  if (coneOnly) return out;
  const F = FREQS.filter((v) => v >= 20 && v <= 20000),
    mean = (fn) => F.reduce((a, v) => a + fn(v), 0) / Math.max(1, F.length);
  for (const c of cdChecks()) {
    if (!c.xo || !(c.Pe > 0)) continue;
    const ref = { hp: { on: true, type: 'BW', order: 2, f: c.xo } },
      refAt = (v) => HC.abs(HC.dspH(ref, v)) ** 2,
      chAt = (v) => c.chains.reduce((a, ch) => a * HC.abs(HC.dspH(ch, v)) ** 2, 1),
      test = c.Pe / mean(refAt), // (the test's pink noise, before its high-pass)
      here = c.w / Math.max(1e-12, mean(chAt)), // (ours, before its filters)
      t = f.map((v) => {
        const r = (here * chAt(v)) / (test * refAt(v) + 1e-30),
          k = (10 * Math.log10(r + 1e-30)) / 6;
        return k >= 0 ? k : -1;
      });
    if (t.some((v) => v >= 0)) out.push({ f, t, cd: true });
  }
  return out;
}
