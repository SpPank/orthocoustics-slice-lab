// src/app/05-view-theme-units.js: The drawing viewport (w2s / s2w world-to-screen, fit, resize), theme colours read
// from the CSS (C), and mm / inch formatting and parsing.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- view
const view = { k: 0.5, tx: 0, ty: 0, w: 1, h: 1, dpr: 1 };
// MX = -1 shows the cabinet from the other side (mirror left/right); the design itself is unchanged
const MX = () => (design && design.mirror ? -1 : 1);
function w2s(x, y) {
  return [MX() * x * view.k + view.tx, -y * view.k + view.ty];
}
function s2w(sx, sy) {
  return [(MX() * (sx - view.tx)) / view.k, -(sy - view.ty) / view.k];
}
function fit() {
  if (typeof design !== 'undefined' && design && flatView()) return flatFit(); // a flat view frames its own drawing
  // (System mode: every cabinet, as the 3-D scene has them)
  // (start-up: not before the 3-D part has run; the side view's own framing then)
  if (
    typeof design !== 'undefined' &&
    design &&
    appMode() !== 'cabinet' &&
    typeof otherMeshes !== 'undefined' &&
    otherMeshes
  )
    return sysFlatFit();
  const xs = [],
    ys = [];
  for (const p of design.panels) {
    xs.push(p.x1, p.x2);
    ys.push(p.y1, p.y2);
  }
  for (const p of design.paths)
    for (const q of p.pts) {
      xs.push(q.x);
      ys.push(q.y);
    }
  for (const o of typeof proj !== 'undefined' ? otherCabs() : [])
    for (const q of o.quads)
      for (const v of q) {
        xs.push(v.x);
        ys.push(v.y);
      }
  if (xs.length && typeof proj !== 'undefined' && proj.mic && proj.mic.on !== false && isFinite(proj.mic.x)) {
    xs.push(proj.mic.x - 80, proj.mic.x + 80);
    ys.push(proj.mic.y - 60, proj.mic.y + 60);
  } // keep the mic in view
  if (!xs.length) {
    xs.push(-200, 1000);
    ys.push(-200, 800);
  }
  fitBox(Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys));
  view.auto = true; // still framed as fitted: a resize re-fits until the user pans or zooms
}
function fitBox(x0, x1, y0, y1) {
  // leave room for the overall dimension lines (left and above, 10 % out) and the hint bar along the top
  // (less of it in a small viewport, where fixed margins would leave no room for the drawing)
  const bw = Math.max(100, x1 - x0),
    bh = Math.max(100, y1 - y0),
    padX = Math.min(160, 0.3 * view.w),
    padY = Math.min(150, 0.3 * view.h);
  view.auto = false;
  view.k = Math.max(0.03, Math.min((view.w - padX) / (1.14 * bw), (view.h - padY) / (1.14 * bh)));
  view.tx = view.w / 2 + 0.06 * bw * view.k - ((MX() * (x0 + x1)) / 2) * view.k;
  // (up and down: the drawing and its dimension lines above it centred between the view's name at the top (28 px) and
  // the sizes line and scale bar along the bottom (70 px))
  view.ty = view.h / 2 - 21 + 0.05 * bh * view.k + ((y0 + y1) / 2) * view.k;
}
let fitted = false; // the first fit waits until the drawing viewport has a real size (it can start hidden or collapsed)
const fitOk = () => view.w > 60 && view.h > 180;
function resize() {
  const r = cv.getBoundingClientRect();
  view.dpr = window.devicePixelRatio || 1;
  view.w = r.width;
  view.h = r.height;
  cv.width = Math.round(r.width * view.dpr);
  cv.height = Math.round(r.height * view.dpr);
  if (fitOk() && (!fitted || view.auto)) {
    fit();
    fitted = true;
  }
  const cr = chartCv.getBoundingClientRect();
  chartCv.width = Math.round(cr.width * view.dpr);
  chartCv.height = Math.round(cr.height * view.dpr);
  draw();
  drawChart();
}

// ---------------------------------------------------------------- theme colours
let C = {};
function readColors() {
  const cs = getComputedStyle(document.documentElement);
  for (const k of [
    'bg',
    'panel',
    'raised',
    'ink',
    'muted',
    'line',
    'grid',
    'grid2',
    'accent',
    'driver',
    'air',
    'chamber',
    'warn',
    'bad',
    'ok',
    'birch',
    'birch-edge',
    'birch-ply',
    'mdf',
    'mdf-edge',
  ])
    C[k] = cs.getPropertyValue('--' + k).trim();
  C.font = cs.getPropertyValue('--font-ui');
  C.mono = cs.getPropertyValue('--font-data');
  regionImg = null;
}
const MICC = '#9b5de5'; // the microphone (and its volume, aim and pickup), in the drawing and in 3-D
function rgba(hex, a) {
  return `rgba(${rgbArr(hex).join(',')},${a})`;
}
/** a paint's colours: { f: the faces, e: the edges, a shade darker, m: the Photo view's material } */
function paintC(hex) {
  return {
    m: 'paint',
    f: hex,
    e:
      '#' +
      rgbArr(hex)
        .map((v) =>
          Math.round(v * 0.7)
            .toString(16)
            .padStart(2, '0'),
        )
        .join(''),
  };
}
/** a cabinet's bare wood: its material's colours */
function woodOf(d = design) {
  foldPaint(d);
  return d && d.material === 'mdf'
    ? { m: 'mdf', f: C.mdf, e: C['mdf-edge'] }
    : { m: 'birch', f: C.birch, e: C['birch-edge'] };
}
/** (an older file's one cabinet colour, d.color: every board painted it) */
function foldPaint(d) {
  if (!d || !d.color) return;
  for (const p of d.panels || []) if (!p.fabric) p.paint = d.color;
  for (const s of [...(d.slats || []), ...(d.arcs || [])]) s.paint = d.color;
  d.sidePaint = [d.color, d.color];
  delete d.color;
}
/** a board's colours: its paint (p.paint), else its cabinet's wood */
function boardC(p, d = design) {
  if (p && p.arc != null) p = ((d && d.arcs) || []).find((g) => g.id === p.arc) || p; // (a curved board's: its arc's)
  return p && p.paint ? paintC(p.paint) : woodOf(d);
}
/** a side panel's (k 0 or 1: board -1 or -2) */
function sideC(k, d = design) {
  const w = woodOf(d),
    c = d && d.sidePaint && d.sidePaint[k];
  return c ? paintC(c) : w;
}
/** a 3-D part's colours by its key: 'panel:id', 'arc:id', 'side:a' / 'side:b', 'slat:id' */
function keyC(key, d = design) {
  const [k, id] = String(key).split(':');
  if (k === 'side') return sideC(id === 'b' ? 1 : 0, d);
  if (k === 'panel')
    return boardC(
      (d.panels || []).find((p) => p.id === +id),
      d,
    );
  if (k === 'arc')
    return boardC(
      (d.panels || []).find((p) => String(p.arc) === id),
      d,
    );
  if (k === 'slat')
    return boardC(
      (d.slats || []).find((s) => s.id === +id),
      d,
    );
  return woodOf(d);
}
/** the colours most of a cabinet's boards have (a whole-cabinet shape drawn in one colour) */
function mainC(d = design) {
  const w = woodOf(d),
    n = new Map();
  for (const c of [
    ...((d && d.panels) || []).filter((p) => !p.fabric).map((p) => boardC(p, d).m === 'paint' && boardC(p, d).f),
    ...((d && d.sidePaint) || [0, 0]),
  ])
    n.set(c || '', (n.get(c || '') || 0) + 1);
  let best = '',
    m = -1;
  for (const [c, k] of n) if (k > m) ((best = c), (m = k));
  return best ? paintC(best) : w;
}
/** a colour '#rgb' or '#rrggbb' as [r, g, b], 0 to 255 */
function rgbArr(hex) {
  let h = hex.replace('#', '');
  if (h.length === 3)
    h = h
      .split('')
      .map((c) => c + c)
      .join('');
  const n = parseInt(h, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

// ---------------------------------------------------------------- units
// Grid / units: 1" or 0.1" (inches), cm or mm. The grid step is also the rounding increment for lengths.
const SNAPS = {
  in1: { step: 25.4, unit: 'in', label: '1"' },
  in01: { step: 2.54, unit: 'in', label: '0.1"' },
  cm: { step: 10, unit: 'cm', label: 'cm' },
  mm: { step: 1, unit: 'mm', label: 'mm' },
};
const snapMode = () => SNAPS[design.snap] || SNAPS.in01;
const unit = () => snapMode().unit;
const gridStep = () => snapMode().step;
/** the step drags and drawn points round to: the grid, or (Snap off) a tenth of a mm */
const snapStep = () => (UI.gsnap ? gridStep() : 0.1);
const isIn = () => unit() === 'in';
/** a volume in litres, shown in ft³ while the grid is in inches (1 ft³ = 28.3168 L); d = decimals in litres */
const fmtV = (litres, d = 1) => (isIn() ? `${(litres / 28.3168).toFixed(d + 1)} ft³` : `${litres.toFixed(d)} L`);
const UDIV = { in: 25.4, cm: 10, mm: 1 },
  UDP = { in: 2, cm: 1, mm: 0 },
  USUF = { in: '"', cm: ' cm', mm: ' mm' };
function fmtL(mm, dp) {
  if (!isFinite(mm)) return '—';
  const u = unit();
  let v = (mm / UDIV[u]).toFixed(dp != null ? dp : UDP[u]);
  if (u === 'in' && dp == null) v = String(+v);
  return v + USUF[u];
}
function toU(mm) {
  const u = unit();
  return +(mm / UDIV[u]).toFixed(u === 'mm' ? 1 : 2);
}
const roundStep = (mm) => Math.round(mm / gridStep()) * gridStep();
/** A typed length in mm: a number (fractions allowed: 1 1/2) with an optional unit: " in inch inches, mm cm dm m.
 *  With no unit it is inches on an inch grid, millimetres on a metric one. NaN if it can't be read. */
function parseLen(str) {
  const m = String(str)
    .trim()
    .toLowerCase()
    .match(/^([-+]?(?:\d+\s+\d+\/\d+|\d+\/\d+|\d*\.?\d+))\s*("|''|in|inch|inches|mm|cm|dm|m)?$/);
  if (!m) return NaN;
  const v = m[1]
      .split(/\s+/)
      .reduce((a, part) => a + (part.includes('/') ? +part.split('/')[0] / +part.split('/')[1] : +part), 0),
    u = m[2] || (unit() === 'in' ? 'in' : 'mm');
  return v * ({ mm: 1, cm: 10, dm: 100, m: 1000 }[u] || 25.4);
}
function parseL(str) {
  str = String(str).trim().toLowerCase();
  const frac = (s) =>
    s.split(/\s+/).reduce((a, part) => {
      if (part.includes('/')) {
        const [n, d] = part.split('/');
        return a + +n / +d;
      }
      return a + +part;
    }, 0);
  if (/(in|")$/.test(str)) return frac(str.replace(/(in|")$/, '').trim()) * 25.4;
  if (/mm$/.test(str)) return +str.replace(/mm$/, '');
  if (/cm$/.test(str)) return +str.replace(/cm$/, '') * 10;
  const v = frac(str);
  return v * UDIV[unit()];
}
