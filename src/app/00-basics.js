// src/app/00-basics.js: Shared handles (HornCore as HC, HornGeom as HG, $, the two canvases, LS for localStorage) and
// cabinet copies: how a cabinet repeats side by side, where it sits across the room, and its tilt / pan rotation.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

const HC = window.HornCore,
  HG = window.HornGeom;
const $ = (id) => document.getElementById(id);
// the drawing canvas and its context: `let`, as a 2-D pane of the 4-view layout swaps its own in while it draws or
// handles an event (21-viewports-3d.js, withPane); cvMain is always the main one
const cvMain = $('cv');
let cv = cvMain,
  ctx = cv.getContext('2d');
const chartCv = $('chart'),
  cctx = chartCv.getContext('2d');
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const hyp = Math.hypot;
// ---- copies: the cabinet placed more than once (System mode), each copy where it is: d.places = [{x, y, z, pan}],
// x and y moving it in the side view (deeper, up), z across the width (3-D X), pan turning it; all from the cabinet's
// own place. Older projects: d.copies side by side, d.copyGap apart, d.pans (read as places, centred).
function placesOf(d) {
  if (d && Array.isArray(d.places) && d.places.length) return d.places;
  const n = Math.max(1, Math.min(16, Math.round((d && d.copies) || 1))),
    p = ((d && d.W) || 500) + 2 * ((d && d.t) || 18) + Math.max(0, (d && d.copyGap) || 0),
    pan = (k) => {
      const v = d && d.pans && d.pans[k];
      return v != null && isFinite(v) ? +v : +((d && d.turn) || 0);
    };
  return Array.from({ length: n }, (_, k) => ({ x: 0, y: 0, z: (k - (n - 1) / 2) * p, pan: pan(k) }));
}
/** a cabinet's places made its own (to be edited): the old copies turned into places */
function ownPlaces(d) {
  if (!Array.isArray(d.places) || !d.places.length) d.places = placesOf(d).map((q) => ({ ...q }));
  delete d.copies;
  delete d.copyGap;
  delete d.pans;
  delete d.turn;
  return d.places;
}
function copiesOf(d) {
  return placesOf(d).length;
}
/** what the views show of a cabinet's copies while a new one waits for OK (d.pendingPlace): the row as it will be,
 *  side by side and centred, the existing copies moved over to the left and the new one (pending: true) on the right */
function placesShown(d) {
  const P = placesOf(d),
    pend = d && d.pendingPlace;
  if (!pend) return P;
  const n = P.length,
    q0 = P[0] || {},
    p = (+pend.pitch || copyPitch(d)) + Math.max(0, +pend.gap || 0); // (pitch: one for every cabinet, System tab)
  return Array.from({ length: n + 1 }, (_, k) => ({
    x: +q0.x || 0,
    y: +q0.y || 0,
    z: (k - n / 2) * p,
    pan: +q0.pan || 0,
    ...(k === n ? { pending: true } : {}),
  }));
}
/** copy k's move in the side view: {x, y} */
function copyShift(d, k) {
  const q = placesOf(d)[k] || {};
  return { x: +q.x || 0, y: +q.y || 0 };
}
/** the cabinet's outside width: the step between two copies side by side */
function copyPitch(d) {
  return ((d && d.W) || 500) + 2 * ((d && d.t) || 18);
}
/** a cabinet's sideways position from the room's centre (+ toward the right-hand wall facing the speakers from the mic),
 *  kept clear of the side walls when they're on */
function cabZ(d) {
  const o = (d && d.off) || 0;
  if (typeof room === 'undefined' || !room || !room.sides) return o;
  const [lo, hi] = cabZRange(d, room.Wr);
  return Math.max(lo, Math.min(hi, o));
}
/** a copy's pan (degrees): its own entry, else the old single turn */
function panOf(d, k) {
  const q = placesOf(d)[k];
  return q && isFinite(q.pan) ? +q.pan : 0;
}
/** a cabinet's rotation: pivot = its box centre in the side view; tilt + raises the front (the side facing the mic),
 *  turn + swings the front toward the right-hand wall (as you face the speakers from the mic). th: in-plane angle
 *  (CCW in the side view), ph: angle in the plan (x, z) plane. */
function cabRot(d, k = 0) {
  const tilt = +((d && d.tilt) || 0),
    turn = panOf(d, k);
  if (!tilt && !turn) return null;
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of (d && d.panels) || []) {
    x0 = Math.min(x0, p.x1, p.x2);
    x1 = Math.max(x1, p.x1, p.x2);
    y0 = Math.min(y0, p.y1, p.y2);
    y1 = Math.max(y1, p.y1, p.y2);
  }
  if (!isFinite(x0)) return null;
  const px = (x0 + x1) / 2,
    py = (y0 + y1) / 2,
    mc = typeof proj !== 'undefined' && proj.mic,
    fdir = mc && isFinite(mc.x) ? (mc.x < px ? -1 : 1) : -1;
  const th = ((tilt * Math.PI) / 180) * (fdir > 0 ? 1 : -1),
    ph = (fdir * turn * Math.PI) / 180;
  return { px, py, ct: Math.cos(th), st: Math.sin(th), cp: Math.cos(ph), sp: Math.sin(ph) };
}
/** undo rotPt: a room point (z: sideways from the copy's centre) back into the cabinet's own upright frame */
function unrotPt(R, X, Y, Z = 0) {
  const dX = X - R.px,
    x1 = dX * R.cp + Z * R.sp,
    z = -dX * R.sp + Z * R.cp,
    y1 = Y - R.py;
  return { x: R.px + x1 * R.ct + y1 * R.st, y: R.py - x1 * R.st + y1 * R.ct, z };
}
/** rotate a side-view point (and its sideways offset z) of a cabinet: {x, y, z} */
function rotPt(R, x, y, z = 0) {
  const dx = x - R.px,
    dy = y - R.py,
    x1 = dx * R.ct - dy * R.st,
    y1 = dx * R.st + dy * R.ct;
  return { x: R.px + x1 * R.cp - z * R.sp, y: R.py + y1, z: x1 * R.sp + z * R.cp };
}
/** the copies side by side, the row centred on the cabinet's own spot (the first toward -, the right-hand wall + as you
 *  face the speakers from the mic) */
function copyOffsets(d) {
  return placesOf(d).map((q) => +q.z || 0);
}
var ONE_COPY = false;
/** copy offsets in 3-D across-width terms (the room's + side maps to +X or -X depending on which side the mic is) */
function copyOffsets3(d) {
  // (the 2-D drawings' section of the model: the cabinet alone, not its row of copies)
  if (typeof SLICE_OFF !== 'undefined' && SLICE_OFF) return [0];
  // (the 3-D scene builds each cabinet once and places its copies after: 21-viewports-3d.js)
  if (ONE_COPY) return [0];
  // (Cabinet mode: the cabinet alone, its copies are the system's)
  if (typeof appMode === 'function' && appMode() === 'cabinet') return [0];
  const sd = (typeof room !== 'undefined' && room && room.side) || 1;
  return copyOffsets(d).map((o) => o * sd);
}
/** the range a cabinet's own spot can take so its whole row of copies stays between the side walls */
function cabZRange(d, Wr) {
  const half = ((d && d.W) || 500) / 2 + ((d && d.t) || 18),
    zs = copyOffsets(d),
    lo = -Wr / 2 + half - Math.min(...zs),
    hi = Wr / 2 - half - Math.max(...zs);
  return hi >= lo ? [lo, hi] : [lo, lo];
}
const LS = {
  get(k) {
    try {
      return localStorage.getItem(k);
    } catch (e) {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, v);
    } catch (e) {}
  },
};
