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
/** a copy's starting place as set (Up, Back, Across, Tilt, Pan and the cabinet's off centre and tilt): what a physics
 *  result (q.sim) was worked out from; edited, the result no longer applies */
function placeSig(d, q) {
  return JSON.stringify([+q.x || 0, +q.y || 0, +q.z || 0, q.tilt, +q.pan || 0, q.roll, +d.off || 0, +d.tilt || 0]);
}
/** everything that sets where a cabinet's copies stand (a part of the caches' keys) */
function placeKey(d) {
  return [d.places, d.pendingPlace, d.copies, d.copyGap, d.pans, d.turn, d.off, d.tilt];
}
/** copy q's physics result while it still applies (its starting place as it was), else null */
function simOf(d, q) {
  return q.sim && q.sim.of === placeSig(d, q) ? q.sim : null;
}
/** a cabinet's places as they stand: each copy where the physics left it (q.sim, while its start is as it was), else as
 *  set. raw: as set (the starting places the System panel shows and edits) */
function placesOf(d, raw) {
  if (d && Array.isArray(d.places) && d.places.length) {
    if (raw || !d.places.some((q) => q.sim)) return d.places;
    return d.places.map((q) => {
      const s = simOf(d, q);
      if (!s) return q;
      const o = { ...q, ...s };
      delete o.of;
      delete o.sim;
      return o;
    });
  }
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
/** how many copies a cabinet's own curve adds up (in phase, at one point): Cabinet mode, the cabinet alone; System
 *  mode, every copy */
function solveCopies(d) {
  return typeof appMode === 'function' && appMode() === 'cabinet' ? 1 : copiesOf(d);
}
/** what the views show of a cabinet's copies while a new one waits for OK (d.pendingPlace): the row as it will be,
 *  side by side and centred, the existing copies moved over to the left and the new one (pending: true) on the right */
function placesShown(d) {
  const P = placesOf(d),
    pend = d && d.pendingPlace;
  if (!pend) return P;
  // (several copies picked: one new copy of each, in a row past the last one)
  if (pend.multi) {
    const add = multiNew(d, pend),
      sh = multiShift(P, add); // (the row kept centred where it was: every one moved over by as much)
    return [
      ...P.map((q) => ({ ...q, z: (+q.z || 0) + sh })),
      ...add.map((q) => ({ ...q, z: q.z + sh, pending: true })),
    ];
  }
  // (a mirrored second copy: the first where it is, the new one across the room from it)
  if (pend.mirror)
    return [...P, { x: +pend.x || 0, y: +pend.y || 0, z: +pend.z || 0, pan: +pend.pan || 0, pending: true }];
  const n = P.length,
    q0 = placesOf(d, true)[0] || {},
    pans = Array.from({ length: n + 1 }, (_, k) => (k === n ? -(+q0.pan || 0) : +q0.pan || 0)),
    zs = rowZs(d, pans, +pend.gap || 0, +pend.pitch || 0); // (pitch: one for every cabinet, System tab)
  return Array.from({ length: n + 1 }, (_, k) => ({
    x: +q0.x || 0,
    y: +q0.y || 0,
    z: zs[k],
    // (the new one turned the other way: its pan the opposite of the others', until OK)
    pan: k === n ? -(+q0.pan || 0) : +q0.pan || 0,
    ...(k === n ? { pending: true } : {}),
  }));
}
/** the new copies + Copy makes of several copies picked (d.pendingPlace.multi): each the copy it was made from (its
 *  height, depth, pan and tilt), in a row past the cabinet's last copy, the gap apart */
function multiNew(d, pend) {
  const P = placesOf(d, true),
    gap = Math.max(0, +pend.gap || 0);
  let z = Math.max(...P.map((q) => +q.z || 0)),
    h = copyHalf(d, +(P.reduce((a, q) => ((+q.z || 0) >= (+a.z || 0) ? q : a), P[0]) || {}).pan || 0);
  return pend.multi.map((q) => {
    const h2 = copyHalf(d, +q.pan || 0);
    z += h + h2 + gap;
    h = h2;
    const o = { ...q, z: Math.round(z * 100) / 100 };
    delete o.sim;
    delete o.home; // (a new copy: no Set of its own yet)
    return o;
  });
}
/** how far a row with these copies added moves over so its middle stays where the row's was */
function multiShift(P, add) {
  const mid = (L) => L.reduce((a, q) => a + (+q.z || 0), 0) / Math.max(1, L.length);
  return Math.round((mid(P) - mid([...P, ...add])) * 100) / 100;
}
/** copy k's move in the side view: {x, y} */
function copyShift(d, k) {
  const q = placesOf(d)[k] || {};
  return { x: +q.x || 0, y: +q.y || 0 };
}
/** the copy of a cabinet picked on its own (System mode: clicked in a view or the Outliner; its place is what the
 *  System panel shows and sets), or null: the whole cabinet, every copy */
function pickedPlace(d) {
  const n = placesOf(d).length,
    k = d && d.selPlace;
  return n > 1 && k != null && k >= 0 && k < n ? +k : null;
}
/** the cabinet's outside width: the step between two copies side by side */
function copyPitch(d) {
  return ((d && d.W) || 500) + 2 * ((d && d.t) || 18);
}
/** half a copy's width across the row when turned pan° (its plan outline's: turned, its depth swings into the row) */
function copyHalf(d, pan) {
  const b = boardsBox(d),
    D = b ? b.x1 - b.x0 + ((d && d.t) || 18) : 0,
    a = (Math.abs(+pan || 0) * Math.PI) / 180;
  return (copyPitch(d) * Math.abs(Math.cos(a)) + D * Math.abs(Math.sin(a))) / 2;
}
/** where copies with these pans sit across the row, side by side and centred, gap apart: turned ones as far apart as
 *  they need so they never overlap (pitch: a smallest step, one for every cabinet in the System tab) */
function rowZs(d, pans, gap, pitch) {
  const h = pans.map((p) => copyHalf(d, p)),
    z = [0];
  for (let k = 1; k < pans.length; k++)
    z.push(z[k - 1] + Math.max(pitch || 0, h[k - 1] + h[k]) + Math.max(0, gap || 0));
  const c = (z[0] + z[z.length - 1]) / 2;
  return z.map((v) => Math.round((v - c) * 100) / 100);
}
/** a cabinet's sideways position from the room's centre (+ toward the right-hand wall facing the speakers from the mic),
 *  kept clear of the side walls when they're on */
function cabZ(d) {
  const o = (d && d.off) || 0;
  if (typeof room === 'undefined' || !room || !(room.left || room.right)) return o;
  const [lo, hi] = cabZRange(d, room.Wr);
  return Math.max(room.left ? lo : -Infinity, Math.min(room.right ? hi : Infinity, o)); // (each wall that's on)
}
/** a copy's pan (degrees): its own entry, else the old single turn */
function panOf(d, k) {
  const q = placesOf(d)[k];
  return q && isFinite(q.pan) ? +q.pan : 0;
}
/** copy k's tilt: its own once it has one (each copy's own after + Copy's OK), else the cabinet's */
function tiltOf(d, k = 0, raw) {
  const q = placesOf(d, raw)[k];
  return q && q.tilt != null && isFinite(q.tilt) ? +q.tilt : +((d && d.tilt) || 0);
}
/** copy k's roll: about its depth (front to back), as the physics can leave it (rolled onto a side) */
function rollOf(d, k = 0) {
  const q = placesOf(d)[k];
  return q && q.roll != null && isFinite(q.roll) ? +q.roll : 0;
}
/** a rotation's matrix, row by row: a cabinet point (depth from the pivot, height from it, across) to the room's;
 *  rolled first (about the depth), then tilted (in the side view), then panned (about the vertical) */
function rotM(R) {
  const M0 = [R.ct * R.cp, -R.st * R.cp, -R.sp, R.st, R.ct, 0, R.ct * R.sp, -R.st * R.sp, R.cp],
    cr = R.cr == null ? 1 : R.cr,
    sr = R.sr || 0,
    m = [];
  for (let i = 0; i < 3; i++)
    m.push(M0[3 * i], M0[3 * i + 1] * cr + M0[3 * i + 2] * sr, -M0[3 * i + 1] * sr + M0[3 * i + 2] * cr);
  return m;
}
/** the side-view box round a cabinet's boards' end points: {x0, x1, y0, y1}, or null with no boards */
function boardsBox(d) {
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
  return isFinite(x0) ? { x0, x1, y0, y1 } : null;
}
/** what a cabinet's copies turn about, the middle of its boards' box (px, py), and which way its front faces (fdir: +1
 *  when the mic is toward +x, else -1); null with no boards */
function cabPivot(d) {
  const b = boardsBox(d);
  if (!b) return null;
  const px = (b.x0 + b.x1) / 2,
    mc = typeof proj !== 'undefined' && proj.mic;
  return { px, py: (b.y0 + b.y1) / 2, fdir: mc && isFinite(mc.x) ? (mc.x < px ? -1 : 1) : -1 };
}
/** a cabinet's side-view outline points: every board's four corners, [x, y] (t0: the thickness of a board without
 *  its own) */
function cabOutline(d, t0 = d.t) {
  const pts = [];
  for (const p of d.panels || []) for (const v of HG.panelQuad(p, t0)) pts.push([v.x, v.y]);
  return pts;
}
/** a cabinet's rotation: pivot = its box centre in the side view; tilt + raises the front (the side facing the mic),
 *  turn + swings the front toward the right-hand wall (as you face the speakers from the mic). th: in-plane angle
 *  (CCW in the side view), ph: angle in the plan (x, z) plane. */
function cabRot(d, k = 0) {
  const tilt = tiltOf(d, k),
    turn = panOf(d, k),
    roll = rollOf(d, k);
  if (!tilt && !turn && !roll) return null;
  const pc = cabPivot(d);
  if (!pc) return null;
  const { px, py, fdir } = pc;
  const th = ((tilt * Math.PI) / 180) * (fdir > 0 ? 1 : -1),
    ph = (fdir * turn * Math.PI) / 180,
    rr = (roll * Math.PI) / 180,
    R = {
      px,
      py,
      ct: Math.cos(th),
      st: Math.sin(th),
      cp: Math.cos(ph),
      sp: Math.sin(ph),
      cr: Math.cos(rr),
      sr: Math.sin(rr),
      fdir,
    };
  R.m = rotM(R);
  return R;
}
/** undo rotPt: a room point (z: sideways from the copy's centre) back into the cabinet's own upright frame */
function unrotPt(R, X, Y, Z = 0) {
  const m = R.m || rotM(R),
    dX = X - R.px,
    dY = Y - R.py;
  return {
    x: R.px + m[0] * dX + m[3] * dY + m[6] * Z,
    y: R.py + m[1] * dX + m[4] * dY + m[7] * Z,
    z: m[2] * dX + m[5] * dY + m[8] * Z,
  };
}
/** rotate a side-view point (and its sideways offset z) of a cabinet: {x, y, z} */
function rotPt(R, x, y, z = 0) {
  const m = R.m || rotM(R),
    dx = x - R.px,
    dy = y - R.py;
  return {
    x: R.px + m[0] * dx + m[1] * dy + m[2] * z,
    y: R.py + m[3] * dx + m[4] * dy + m[5] * z,
    z: m[6] * dx + m[7] * dy + m[8] * z,
  };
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
