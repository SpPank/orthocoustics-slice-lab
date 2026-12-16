// src/app/34-system-flat.js: the Top, Bottom, Front and Back views in System mode: every cabinet (and its
// copies) as the 3-D view has it, drawn flat from that side, far parts first. Nothing of a cabinet is edited here
// (that is Cabinet mode); a cabinet is dragged to where it stands: across the room (its off centre) and, from above
// or below, deeper or shallower, from the front or back, up or down.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: the drawing can be painted at start-up, before this part has run)
var sysFlatMemos = null, // (each view's own: Top and Front panes drawn one after the other don't throw each other's away)
  sysObjsMemo = null; // (the 3-D scene they are all drawn from: built once for every view)
/** the view System mode draws from the 3-D scene: Top, Bottom, Front or Back, else the side view ('Side') */
function sysFv() {
  return flatView() || 'Side';
}
/** what changes the picture: every cabinet, where it stands, and the side it is seen from */
function sysSceneKey() {
  const cab = (d) =>
    d && [d.panels, d.drivers, d.tubes, d.W, d.t, placeKey(d), d.hidden, d.views, d.material, d.sidePaint];
  return JSON.stringify([proj.active, cab(design), proj.cabs.map(cab), room && room.side, sysMicKey(), sysHeadKey()]);
}
/** the Binaural Mic's head standing still (drawn in the flat views; a dancer moves, so it isn't) */
function sysHeadKey() {
  try {
    const n = danceOn() ? micNpc() : null;
    return n && n.kind === 'static' ? [n.kind, micMode()] : null;
  } catch (e) {
    return null;
  }
}
/** a side seen from: each of across (U), up (V) and toward the viewer (D) as factors on a 3-D mesh point (across the
 *  width, deep, up). The side view: the drawing's own x and y, the mirror for the right side being the view's */
function sysAxes(fv) {
  return {
    Top: { U: [1, 0, 0], V: [0, 1, 0], D: [0, 0, 1] },
    Bottom: { U: [-1, 0, 0], V: [0, -1, 0], D: [0, 0, -1] },
    Front: { U: [1, 0, 0], V: [0, 0, 1], D: [0, -1, 0] },
    Back: { U: [-1, 0, 0], V: [0, 0, 1], D: [0, 1, 0] },
    Side: { U: [0, 1, 0], V: [0, 0, 1], D: [MX() > 0 ? -1 : 1, 0, 0] },
  }[fv];
}
/** the scene from one side: {objs (the 3-D scene's), ax, hulls: [{cab, place, poly, near}] (each copy's outline from
 *  this side, and how near the viewer it comes), box, dr (near and far)} */
function sysFlatScene(fv) {
  const sk = sysSceneKey(),
    key = fv + '|' + (fv === 'Side' ? MX() : '') + '|' + sk,
    m = (sysFlatMemos = sysFlatMemos || new Map()).get(fv);
  if (m && m.key === key) return m;
  let objs = [];
  if (sysObjsMemo && sysObjsMemo.key === sk) objs = sysObjsMemo.objs;
  else {
    try {
      const head = !!sysHeadKey(); // (the head standing still is drawn; a dancer or sitter isn't)
      objs = scene3d().filter((o) => o.key !== 'npc' || head);
    } catch (e) {
      console.warn('system flat view', e);
    }
    sysObjsMemo = { key: sk, objs };
  }
  // (the room's walls and the mic: from above, below, the front or the back as the 3-D scene has them; the side view
  // draws its own)
  const all = objs; // (the acoustic panels found from these, even where they aren't drawn)
  if (fv === 'Side')
    objs = objs.filter((o) => !/^room/.test(o.key) && o.key !== 'mic' && o.key !== 'npc'); // (the side view draws its own)
  else {
    // (a wall wholly nearer than every cabinet, the ceiling from above, the floor from below, the back wall from
    // behind, is left out: it would only veil them)
    const Dv = sysAxes(fv).D,
      dOf = (o) => {
        let lo = Infinity,
          hi = -Infinity;
        const t = o.mesh.t;
        for (let i = 0; i < t.length; i += 6) {
          const d = Dv[0] * t[i] + Dv[1] * t[i + 1] + Dv[2] * t[i + 2];
          if (d < lo) lo = d;
          if (d > hi) hi = d;
        }
        return [lo, hi];
      },
      near = Math.max(-Infinity, ...objs.filter((o) => !o.nofit).map((o) => dOf(o)[1]));
    objs = objs.filter((o) => !/^room/.test(o.key) || dOf(o)[0] < near);
  }
  const ax = sysAxes(fv),
    [U, V, D] = [ax.U, ax.V, ax.D],
    cabOf = (k) =>
      k.startsWith('other:')
        ? +k.slice(6)
        : /^(panel|arc|side|driver|tube|slat|lining|foot):/.test(k)
          ? proj.active
          : null,
    // (each copy's outline from this side: only each column's lowest and highest point and each row's leftmost and
    // rightmost go to the hull, so it is made from a few hundred points, not every one)
    N = 256,
    groups = new Map();
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity,
    d0 = Infinity,
    d1 = -Infinity;
  // (first the extent of everything, and each copy's own)
  for (const o of objs) {
    const t = o.mesh.t,
      cab = cabOf(o.key),
      g =
        cab == null || o.pending
          ? null
          : groups.get(cab + ':' + (o.place || 0)) ||
            groups
              .set(cab + ':' + (o.place || 0), {
                cab,
                place: o.place || 0,
                objs: [],
                b: [Infinity, -Infinity, Infinity, -Infinity],
                near: -Infinity,
              })
              .get(cab + ':' + (o.place || 0));
    if (g) g.objs.push(o);
    for (let i = 0; i < t.length; i += 6) {
      const u = U[0] * t[i] + U[1] * t[i + 1] + U[2] * t[i + 2],
        v = V[0] * t[i] + V[1] * t[i + 1] + V[2] * t[i + 2],
        d = D[0] * t[i] + D[1] * t[i + 1] + D[2] * t[i + 2];
      if (d < d0) d0 = d;
      if (d > d1) d1 = d;
      if (o.nofit) continue; // (the room and the mic: drawn, not framed)
      if (u < u0) u0 = u;
      if (u > u1) u1 = u;
      if (v < v0) v0 = v;
      if (v > v1) v1 = v;
      if (g) {
        const b = g.b;
        if (u < b[0]) b[0] = u;
        if (u > b[1]) b[1] = u;
        if (v < b[2]) b[2] = v;
        if (v > b[3]) b[3] = v;
        if (d > g.near) g.near = d;
      }
    }
  }
  const hulls = [];
  for (const g of groups.values()) {
    const [a, b, c, e] = g.b,
      su = (b - a) / N || 1,
      sv = (e - c) / N || 1,
      lo = new Float64Array(N + 1).fill(Infinity),
      hi = new Float64Array(N + 1).fill(-Infinity),
      le = new Float64Array(N + 1).fill(Infinity),
      ri = new Float64Array(N + 1).fill(-Infinity),
      loU = new Float64Array(N + 1),
      hiU = new Float64Array(N + 1),
      leV = new Float64Array(N + 1),
      riV = new Float64Array(N + 1);
    for (const o of g.objs) {
      const t = o.mesh.t;
      for (let i = 0; i < t.length; i += 6) {
        const u = U[0] * t[i] + U[1] * t[i + 1] + U[2] * t[i + 2],
          v = V[0] * t[i] + V[1] * t[i + 1] + V[2] * t[i + 2],
          iu = ((u - a) / su) | 0,
          iv = ((v - c) / sv) | 0;
        if (v < lo[iu]) ((lo[iu] = v), (loU[iu] = u));
        if (v > hi[iu]) ((hi[iu] = v), (hiU[iu] = u));
        if (u < le[iv]) ((le[iv] = u), (leV[iv] = v));
        if (u > ri[iv]) ((ri[iv] = u), (riV[iv] = v));
      }
    }
    const pts = [];
    for (let k = 0; k <= N; k++) {
      if (isFinite(lo[k])) pts.push([loU[k], lo[k]], [hiU[k], hi[k]]);
      if (isFinite(le[k])) pts.push([le[k], leV[k]], [ri[k], riV[k]]);
    }
    hulls.push({ cab: g.cab, place: g.place, near: g.near, poly: pts.length >= 3 ? window.Horn3D.hull(pts) : [] });
  }
  // (each acoustic panel's box from this side, and how near the viewer it comes: picked with a click)
  const pans = [];
  for (const o of all) {
    if (!/^roompan:/.test(o.key)) continue;
    const t = o.mesh.t,
      p = { pi: +o.key.slice(8), u0: Infinity, u1: -Infinity, v0: Infinity, v1: -Infinity, near: -Infinity };
    for (let i = 0; i < t.length; i += 6) {
      const u = U[0] * t[i] + U[1] * t[i + 1] + U[2] * t[i + 2],
        v = V[0] * t[i] + V[1] * t[i + 1] + V[2] * t[i + 2],
        d = D[0] * t[i] + D[1] * t[i + 1] + D[2] * t[i + 2];
      p.u0 = Math.min(p.u0, u);
      p.u1 = Math.max(p.u1, u);
      p.v0 = Math.min(p.v0, v);
      p.v1 = Math.max(p.v1, v);
      p.near = Math.max(p.near, d);
    }
    if (isFinite(p.u0)) pans.push(p);
  }
  const out = {
    key,
    objs,
    ax,
    hulls,
    pans,
    box: isFinite(u0) ? { u0, u1, v0, v1 } : null,
    dr: isFinite(d0) ? [d0 - 1, d1 + 1] : [0, 1],
  };
  sysFlatMemos.set(fv, out);
  return out;
}
/** the scene drawn flat from this side by the GPU (35-gpu-flat.js): the side view's side panels ghosted so what is
 *  inside shows; a cabinet being dragged moved by the drag, nothing rebuilt; the picked cabinet outlined in blue */
function drawSystemFlat() {
  const fv = sysFv(),
    S = sysFlatScene(fv),
    D = drag && drag.kind === 'sysmove' && (drag.ax || drag.ay) ? drag : null,
    cabOf = (k) =>
      k.startsWith('other:')
        ? +k.slice(6)
        : /^(panel|arc|side|driver|tube|slat|lining|foot):/.test(k)
          ? proj.active
          : null,
    moving = (cab, place) =>
      D && (D.list || [{ i: D.i, place: D.place }]).some((q) => cab === q.i && (q.place == null || place === q.place)),
    items = S.objs.map((o) => {
      const cab = cabOf(o.key),
        place = o.place || 0;
      return {
        mesh: o.mesh,
        color: o.color || [0.7, 0.6, 0.4],
        edge: o.edge || o.color || [0.5, 0.5, 0.5],
        alpha: fv === 'Side' && (o.side || /^side:/.test(o.key)) ? 0.06 : o.alpha != null ? o.alpha : 1,
        off: moving(cab, place)
          ? [D.ax, D.ay]
          : o.key === 'mic' && drag && drag.kind === 'sysmic'
            ? [drag.du, drag.dv] // (the mic being dragged: its picture moved, placed when let go)
            : null,
        model: cab == null ? null : physModel(cab, place), // (falling: where the physics has it this frame)
      };
    });
  // the floor (seen from the front, back or side): shaded below height 0, a line along it; nothing goes under it
  if (sysHasFloor(fv)) {
    const y = w2s(0, 0)[1];
    ctx.save();
    ctx.fillStyle = C.grid2 || 'rgba(128,128,128,0.25)';
    ctx.globalAlpha = 0.6;
    ctx.fillRect(0, y, view.w, Math.max(0, view.h - y));
    ctx.globalAlpha = 1;
    ctx.strokeStyle = C.muted || '#888';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(view.w, y);
    ctx.stroke();
    ctx.restore();
  }
  if (!gfDraw(items, S.ax, S.dr)) return;
  // the mic being dragged: a dot where it will go (the side view draws its own mic, where it was)
  if (drag && drag.kind === 'sysmic') {
    const m = sysMicUV(fv),
      [x, y] = w2s(m[0] + drag.du, m[1] + drag.dv);
    ctx.save();
    ctx.fillStyle = typeof MICC !== 'undefined' ? MICC : '#c58cf0';
    ctx.beginPath();
    ctx.arc(x, y, 6, 0, 7);
    ctx.fill();
    ctx.restore();
  }
  // the picked cabinet: a blue line round each copy's outline (its perimeter, not its edges)
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.globalAlpha = 1;
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 2;
  for (const h of S.hulls) {
    if (h.poly.length < 3 || !sysIsPicked(h.cab, h.place)) continue; // (every one picked)
    if (physModel(h.cab, h.place)) continue; // (falling: its outline there once it has landed)
    const off = moving(h.cab, h.place) ? [D.ax, D.ay] : [0, 0];
    ctx.beginPath();
    h.poly.forEach(([u, v], k) => (k ? ctx.lineTo : ctx.moveTo).apply(ctx, w2s(u + off[0], v + off[1])));
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
  // a selection box being dragged (the right button): solid left to right (a window), dashed right to left (crossing)
  if (drag && drag.kind === 'sysbox') {
    const [a, b] = w2s(drag.wx, drag.wy),
      [c, d] = w2s(drag.x2, drag.y2),
      crossing = c < a;
    ctx.save();
    ctx.fillStyle = rgba(C.accent, crossing ? 0.1 : 0.05);
    ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    ctx.setLineDash(crossing ? [4, 3] : []);
    ctx.strokeStyle = C.accent;
    ctx.lineWidth = 1;
    ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
    ctx.restore();
  }
}
/** the cabinets (each copy) a selection box takes in: left to right those wholly inside it, right to left those it
 *  touches. Picked in their place (the first the panel's), added with Shift, taken away with Ctrl; a box over
 *  nothing lets everything go */
function sysBoxPick(w) {
  const x0 = Math.min(w.wx, w.x2),
    x1 = Math.max(w.wx, w.x2),
    y0 = Math.min(w.wy, w.y2),
    y1 = Math.max(w.wy, w.y2),
    crossing = w.x2 < w.wx,
    inBox = ([u, v]) => u >= x0 && u <= x1 && v >= y0 && v <= y1,
    inPolyUV = (P, u, v) => {
      let c = false;
      for (let i = 0, j = P.length - 1; i < P.length; j = i++)
        if (P[i][1] > v !== P[j][1] > v && u < ((P[j][0] - P[i][0]) * (v - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
          c = !c;
      return c;
    },
    // (two segments crossing: an edge of the outline across an edge of the box)
    cross = (a, b, c, d) => {
      const o = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
      return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b);
    },
    box = [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ],
    takes = (P) =>
      crossing
        ? P.some(inBox) ||
          box.some(([u, v]) => inPolyUV(P, u, v)) ||
          P.some((a, i) => box.some((c, k) => cross(a, P[(i + 1) % P.length], c, box[(k + 1) % 4])))
        : P.every(inBox);
  const got = [];
  for (const h of sysFlatScene(sysFv()).hulls) {
    if (h.poly.length < 3 || !takes(h.poly)) continue;
    const d = h.cab === proj.active ? design : proj.cabs[h.cab];
    if (!d || d.hidden) continue;
    const place = copiesOf(d) > 1 ? h.place : null;
    if (!got.some((q) => q.cab === h.cab && q.place === place)) got.push({ cab: h.cab, place });
  }
  sysApplyPicks(got, w.add, w.sub);
}
/** cabinets (copies) taken in by a selection box, in a 2-D or a 3-D view: picked in their place (the first the
 *  panel's), added (add), or taken away (sub); none taken in, everything let go */
function sysApplyPicks(got, add, sub) {
  if (sub) {
    for (const q of got) if (sysIsPicked(q.cab, q.place == null ? 0 : q.place)) sysToggle(q.cab, q.place);
    return;
  }
  if (add) {
    for (const q of got) if (!sysIsPicked(q.cab, q.place == null ? 0 : q.place)) sysToggle(q.cab, q.place);
    return;
  }
  if (!got.length) return sysDeselect();
  // (the first the panel's: the Cabinet tab shows it; the rest picked with it)
  const [first, ...rest] = got;
  sysNoPick = false;
  activePan = null;
  activeNpc = null;
  if (first.cab !== proj.active) switchCab(first.cab);
  design.selPlace = first.place;
  sysPicks = rest;
  renderCabTabs();
  sysPicksChanged();
}
function sysFlatFit() {
  const b = sysFlatScene(sysFv()).box;
  if (!b) return fitBox(-300, 300, -300, 300);
  fitBox(b.u0, b.u1, b.v0, b.v1);
}
/** the mic, as the scene draws it (null: none; start-up: before its part has run) */
function sysMicKey() {
  try {
    return micOn() ? proj.mic : null;
  } catch (e) {
    return null;
  }
}
/** the mic in this view: [u, v] (the scene's frame: across = side x the room's across, deep, up) */
function sysMicUV(fv) {
  const mc = proj.mic,
    A = sysAxes(fv),
    m = [((room && room.side) || 1) * micZAbs(), mc.x, mc.y];
  return [pdot(A.U, m), pdot(A.V, m)];
}
/** the mic moved by (du, dv) in this view: deeper, up and across, as the view sees them (the volume it averages over
 *  with it) */
function sysMicMove(fv, du, dv) {
  const mc = proj.mic,
    A = sysAxes(fv),
    sd = (room && room.side) || 1,
    dm = [0, 1, 2].map((i) => A.U[i] * du + A.V[i] * dv),
    dz = dm[0] / sd,
    dx = dm[1],
    dy = dm[2];
  if (volOn()) {
    const v = mc.vol,
      into = -sd;
    v.d = [v.d[0] + into * dx, v.d[1] + into * dx];
    v.h = [v.h[0] + dy, v.h[1] + dy];
    v.z = [v.z[0] + dz, v.z[1] + dz];
    volCentre();
  } else {
    mc.x += dx;
    mc.y = Math.max(room ? room.yf : 0, mc.y + dy);
    npcEarClamp();
    mc.z = (mc.z || 0) + dz;
    if (room && room.Wr) {
      const lim = room.Wr / 2 - 10; // (from the room's centre: inside each side wall that's on)
      mc.z = Math.max(room.left ? -lim : -Infinity, Math.min(room.right ? lim : Infinity, mc.z));
    }
  }
  mc.auto = false;
}
/** a view that shows the floor (height 0): from the front, the back or the side, not from above or below */
function sysHasFloor(fv) {
  return fv === 'Front' || fv === 'Back' || fv === 'Side';
}
/** how far the picks in list ([{ i, place }], place null: every copy) can go down before the lowest of them, tilted as
 *  it stands, reaches the floor (0 when one is on it already; Infinity: none drawn) */
function sysRoomBelow(list) {
  return Math.max(0, sysLowest(list));
}
/** the lowest point of the picks in list, as they stand (tilted and turned), seen from the front (Infinity: none) */
function sysLowest(list) {
  let low = Infinity;
  for (const h of sysFlatScene('Front').hulls)
    if (list.some((q) => q.i === h.cab && (q.place == null || q.place === h.place)))
      for (const p of h.poly) low = Math.min(low, p[1]);
  return low;
}
/** the cabinet under view point (u, v): the nearest of those whose outline from this side holds it (its index in
 *  proj.cabs), or null; which of its copies in sysHitPlace */
function sysFlatHit(u, v) {
  let best = null;
  for (const h of sysFlatScene(sysFv()).hulls) {
    const P = h.poly;
    if (P.length < 3 || (best && h.near <= best.near)) continue;
    let inside = false;
    for (let i = 0, j = P.length - 1; i < P.length; j = i++)
      if (P[i][1] > v !== P[j][1] > v && u < ((P[j][0] - P[i][0]) * (v - P[i][1])) / (P[j][1] - P[i][1]) + P[i][0])
        inside = !inside;
    if (inside) best = h;
  }
  if (!best) return null;
  sysHitPlace = best.place;
  return best.cab;
}
var sysHitPlace = 0;
/** a cabinet dragged in a flat view by (du, dv) on screen since the last step: across the room, and deeper / up */
function sysFlatMove(i, du, dv, place) {
  const fv = sysFv(),
    d = i === proj.active ? design : proj.cabs[i];
  if (!d) return;
  // (dragged: the move goes beside the starting place, as the physics' result does (shown in red under the fields),
  // the starting place staying as set; Set makes it the start, Reset drops it)
  const sg = fv === 'Bottom' || fv === 'Back' ? -1 : 1,
    sd = (room && room.side) || 1,
    r2 = (v) => Math.round(v * 100) / 100,
    P = ownPlaces(d),
    at = (q) => {
      const s = simOf(d, q);
      return s ? { ...s } : { x: +q.x || 0, y: +q.y || 0, z: +q.z || 0, tilt: q.tilt, pan: +q.pan || 0, roll: q.roll };
    },
    put = (q, s) => {
      for (const k of ['x', 'y', 'z']) s[k] = r2(s[k]);
      q.sim = { ...s, of: placeSig(d, q) };
    };
  // (across: one copy of several by its own Across; the whole cabinet kept between the side walls)
  let dz = sg * sd * du;
  if (place == null && fv !== 'Side' && dz) {
    const [lo, hi] = cabZRange(d, (room && room.Wr) || 4876.8),
      off = +d.off || 0,
      sh = (+at(P[0]).z || 0) - (+P[0].z || 0);
    dz = Math.max(lo - off, Math.min(hi - off, sh + dz)) - sh;
  }
  for (const [k, q] of P.entries()) {
    if (place != null && k !== place) continue;
    const s = at(q);
    if (fv === 'Side') {
      // (the side view: deeper and up, in the drawing's own x and y)
      s.x += du;
      s.y += dv;
    } else {
      s.z += dz;
      if (fv === 'Top') s.x += dv;
      else if (fv === 'Bottom') s.x -= dv;
      else s.y += dv;
    }
    put(q, s);
  }
}
// ---- several cabinets picked at once (Shift or Ctrl + click in a view or the Outliner): the one the panel shows (proj.active,
// and its copy, design.selPlace) and these others with it. They are outlined and dragged together.
var sysPicks = []; // [{ cab, place }] besides the panel's (place null: the whole cabinet, every copy)
/** is copy `place` of cabinet `cab` picked (the panel's, or one of the others)? */
function sysIsPicked(cab, place) {
  if (sysNoPick) return false;
  if (cab === proj.active) {
    const pk = pickedPlace(design);
    if (pk == null || pk === place) return true;
  }
  return (sysPicks || []).some((q) => q.cab === cab && (q.place == null || q.place === place));
}
/** every pick, the panel's first: [{ cab, place }], each once: a pick of a copy that's gone (or of a cabinet that's
 *  gone) left out, a copy of a cabinet picked whole left out */
function sysAllPicks() {
  if (sysNoPick) return [];
  const all = [{ cab: proj.active, place: pickedPlace(design) }, ...(sysPicks || [])]
      .map((q) => {
        const d = q.cab === proj.active ? design : proj.cabs[q.cab],
          n = d ? copiesOf(d) : 0;
        return d && { cab: q.cab, place: n > 1 && q.place != null && q.place < n ? q.place : null };
      })
      .filter(Boolean),
    whole = new Set(all.filter((q) => q.place == null).map((q) => q.cab)),
    seen = new Set();
  return all.filter((q) => {
    const k = q.cab + ':' + q.place;
    if ((q.place != null && whole.has(q.cab)) || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}
/** Ctrl + click on copy `place` of cabinet `cab` (place null: a cabinet without copies, or its whole row): picked
 *  if it wasn't, else let go (the panel's own let go: the next pick becomes the panel's) */
function sysToggle(cab, place) {
  const d = cab === proj.active ? design : proj.cabs[cab];
  if (!d) return;
  if (sysNoPick) {
    // (nothing picked: this one, on its own)
    sysNoPick = false;
    sysPicks = [];
    if (cab !== proj.active) switchCab(cab);
    design.selPlace = copiesOf(design) > 1 ? place : null;
    return sysPicksChanged();
  }
  if (copiesOf(d) < 2) place = null;
  const i = sysPicks.findIndex((q) => q.cab === cab && (q.place == null || place == null || q.place === place));
  if (i >= 0) sysPicks.splice(i, 1);
  else if (cab === proj.active && (pickedPlace(design) == null || pickedPlace(design) === place)) {
    if (!sysPicks.length) return; // (one stays picked)
    const nx = sysPicks.shift();
    if (nx.cab !== proj.active) switchCab(nx.cab);
    design.selPlace = nx.place;
  } else sysPicks.push({ cab, place });
  sysPicksChanged();
}
/** nothing picked (a click on empty space in a view): no cabinet, copy, panel or NPC; the Cabinet tab still shows the
 *  last cabinet */
var sysNoPick = false;
function sysDeselect() {
  if (sysNoPick && !sysPicks.length && !panSel() && !npcSel()) return;
  sysNoPick = true;
  sysPicks = [];
  activePan = null;
  activeNpc = null;
  if (design) design.selPlace = null;
  renderCabTabs();
  refreshLegend();
  sysPicksChanged();
}
/** an acoustic panel picked with a click in a view: its properties shown, it outlined */
function pickPanel(i) {
  sysPicks = [];
  sysNoPick = false;
  selectPanel(i);
  if (typeof openTab === 'function') openTab('props');
  sysPicksChanged();
}
/** the acoustic panel under view point (u, v) (its index in proj.mic.panels), or null */
function sysPanHit(u, v) {
  let best = null;
  for (const p of sysFlatScene(sysFv()).pans || [])
    if (u >= p.u0 && u <= p.u1 && v >= p.v0 && v <= p.v1 && (!best || p.near > best.near)) best = p;
  return best ? best.pi : null;
}
/** the picks shown again everywhere: outlines, the Outliner, the panel */
function sysPicksChanged() {
  refreshSide();
  renderOutliner();
  sync3d(true);
  draw();
}
