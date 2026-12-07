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
// ---- copies: a cabinet repeated side by side across its width (3-D X), centred on its own middle plane
function copiesOf(d) {
  return Math.max(1, Math.min(16, Math.round((d && d.copies) || 1)));
}
/** centre-to-centre spacing: the cabinet's outside width plus the gap between neighbours */
function copyPitch(d) {
  return ((d && d.W) || 500) + 2 * ((d && d.t) || 18) + Math.max(0, (d && d.copyGap) || 0);
}
/** the width a cabinet's row of copies takes up */
function groupW(d) {
  return (copiesOf(d) - 1) * copyPitch(d) + ((d && d.W) || 500) + 2 * ((d && d.t) || 18);
}
/** a cabinet's sideways position from the room's centre (+ toward the right-hand wall facing the speakers from the mic),
 *  kept clear of the side walls when they're on */
function cabZ(d) {
  const o = (d && d.off) || 0;
  if (typeof room === 'undefined' || !room || !room.sides) return o;
  const [lo, hi] = cabZRange(d, room.Wr);
  return Math.max(lo, Math.min(hi, o));
}
/** the original stays where it is; the other copies follow it toward + (the right-hand wall as you face the speakers from the mic) */
/** a cabinet's rotation: pivot = its box centre in the side view; tilt + raises the front (the side facing the mic),
 *  turn + swings the front toward the right-hand wall (as you face the speakers from the mic). th: in-plane angle
 *  (CCW in the side view), ph: angle in the plan (x, z) plane. */
/** a copy's pan (degrees): its own entry, else the old single turn */
function panOf(d, k) {
  const p = d && d.pans && d.pans[k];
  return p != null && isFinite(p) ? +p : +((d && d.turn) || 0);
}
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
function copyOffsets(d) {
  const n = copiesOf(d),
    p = copyPitch(d);
  return Array.from({ length: n }, (_, k) => k * p);
}
/** copy offsets in 3-D across-width terms (the room's + side maps to +X or -X depending on which side the mic is) */
function copyOffsets3(d) {
  const sd = (typeof room !== 'undefined' && room && room.side) || 1;
  return copyOffsets(d).map((o) => o * sd);
}
/** the range a cabinet's own spot can take so its whole row of copies stays between the side walls */
function cabZRange(d, Wr) {
  const half = ((d && d.W) || 500) / 2 + ((d && d.t) || 18),
    tail = (copiesOf(d) - 1) * copyPitch(d),
    lo = -Wr / 2 + half,
    hi = Wr / 2 - half - tail;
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
