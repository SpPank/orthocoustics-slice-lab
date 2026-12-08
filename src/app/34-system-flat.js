// src/app/34-system-flat.js: the Top, Bottom, Front and Back views in System mode: every cabinet (and its
// copies) as the 3-D view has it, drawn flat from that side, far parts first. Nothing of a cabinet is edited here
// (that is Cabinet mode); a cabinet is dragged to where it stands: across the room (its off centre) and, from above
// or below, deeper or shallower, from the front or back, up or down.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: the drawing can be painted at start-up, before this part has run)
var sysFlatMemo = null, // (each view's own: Top and Front panes drawn one after the other don't throw each other's away)
  sysFlatMemos = null, // (made on first use: the drawing can be painted at start-up, before this part has run)
  sysObjsMemo = null; // (the 3-D scene they are all drawn from: built once for every view)
/** what changes the picture: every cabinet, where it stands, and the side it is seen from */
/** the view System mode draws from the 3-D scene: Top, Bottom, Front or Back, else the side view ('Side') */
function sysFv() {
  return flatView() || 'Side';
}
function sysFlatKey(fv) {
  return fv + '|' + sysSceneKey();
}
function sysSceneKey() {
  const cab = (d) =>
    d && [
      d.panels,
      d.drivers,
      d.tubes,
      d.W,
      d.t,
      d.off,
      d.places,
      d.pendingPlace,
      d.copies,
      d.copyGap,
      d.pans,
      d.turn,
      d.tilt,
      d.hidden,
      d.views,
    ];
  return JSON.stringify([proj.active, cab(design), proj.cabs.map(cab), room && room.side]);
}
/** the scene flat: {tris: [{p: [[u, v] x3], z (depth, far first), fill, alpha, cab}], lines: [{a, b, col, alpha}], box} */
function sysFlatScene(fv) {
  const sk = sysSceneKey(),
    key = fv + '|' + (fv === 'Side' ? MX() : '') + '|' + sk,
    m = (sysFlatMemos = sysFlatMemos || new Map()).get(fv);
  if (m && m.key === key) return (sysFlatMemo = m);
  let objs = [];
  if (sysObjsMemo && sysObjsMemo.key === sk) objs = sysObjsMemo.objs;
  else {
    try {
      objs = scene3d().filter((o) => o.key !== 'room' && o.key !== 'mic' && o.key !== 'npc');
    } catch (e) {
      console.warn('system flat view', e);
    }
    sysObjsMemo = { key: sk, objs };
  }
  // (the side view: the drawing's own x and y, the mirror for the right side is the view's; nearer the viewer: the left
  // side panel's way from the left, the right's from the right)
  const P = fv === 'Side' ? (x, y) => [x, y] : plane(fv).uv,
    depth = {
      Top: (v) => v[2],
      Bottom: (v) => -v[2],
      Front: (v) => -v[1],
      Back: (v) => v[1],
      Side: (v) => (MX() > 0 ? -v[0] : v[0]),
    }[fv],
    // (the side view: the side panels ghosted, so what is inside shows)
    ghost = (o) => fv === 'Side' && (o.side || /^side:/.test(o.key)),
    cabOf = (k) =>
      k.startsWith('other:') ? +k.slice(6) : /^(panel|arc|side|driver|tube|slat):/.test(k) ? proj.active : null,
    css = (c) => `rgb(${c.map((q) => Math.round(q * 255)).join(',')})`,
    tris = [],
    lines = [];
  let u0 = Infinity,
    u1 = -Infinity,
    v0 = Infinity,
    v1 = -Infinity;
  for (const o of objs) {
    const t = o.mesh.t,
      fill = css(o.color || [0.7, 0.6, 0.4]),
      alpha = ghost(o) ? 0.06 : o.alpha != null ? o.alpha : 1,
      cab = cabOf(o.key),
      place = o.place || 0,
      pending = !!o.pending;
    for (let i = 0; i + 17 < t.length; i += 18) {
      const V = [0, 6, 12].map((j) => [t[i + j], t[i + j + 1], t[i + j + 2]]),
        p = V.map((v) => P(v[1], v[2], v[0]));
      for (const [u, v] of p) {
        u0 = Math.min(u0, u);
        u1 = Math.max(u1, u);
        v0 = Math.min(v0, v);
        v1 = Math.max(v1, v);
      }
      tris.push({ p, z: (depth(V[0]) + depth(V[1]) + depth(V[2])) / 3, fill, alpha, cab, place, pending });
    }
    const l = o.mesh.l || [],
      ec = css(o.edge || o.color || [0.5, 0.5, 0.5]);
    for (let i = 0; i + 5 < l.length; i += 6)
      lines.push({ a: P(l[i + 1], l[i + 2], l[i]), b: P(l[i + 4], l[i + 5], l[i + 3]), col: ec, alpha, cab, place });
  }
  tris.sort((a, b) => a.z - b.z);
  // each copy's outline from this side (the hull of its corners), for the picked cabinet's blue perimeter
  const pts = new Map();
  for (const q of tris) {
    if (q.cab == null || q.pending) continue;
    const k = q.cab + ':' + q.place;
    if (!pts.has(k)) pts.set(k, []);
    pts.get(k).push(...q.p);
  }
  const hulls = [...pts].map(([k, ps]) => {
    const [cab, place] = k.split(':').map(Number);
    return { cab, place, poly: window.Horn3D.hull(ps) };
  });
  sysFlatMemo = { key, tris, lines, hulls, box: isFinite(u0) ? { u0, u1, v0, v1 } : null };
  sysFlatMemos.set(fv, sysFlatMemo);
  return sysFlatMemo;
}
function drawSystemFlat() {
  const S = sysFlatScene(sysFv()),
    // (a cabinet being dragged: its picture moved by the drag, nothing rebuilt)
    D = drag && drag.kind === 'sysmove' && (drag.ax || drag.ay) ? drag : null,
    // (a single copy dragged: that one moves; else the whole cabinet)
    moving = (q) => D && q.cab === D.i && (D.place == null || q.place === D.place),
    at = (q, u, v) => (moving(q) ? w2s(u + D.ax, v + D.ay) : w2s(u, v));
  ctx.save();
  ctx.lineJoin = 'round';
  // (one fill per triangle: measured faster than joining runs of them into one path, which the canvas fills slowly)
  for (const q of S.tris) {
    // (a ghosted part, a side panel from the side, or a copy not yet added: as faint as it says)
    ctx.globalAlpha = q.alpha < 0.1 ? q.alpha : Math.min(1, 0.25 + q.alpha * 0.75);
    ctx.beginPath();
    q.p.forEach(([u, v], k) => (k ? ctx.lineTo(...at(q, u, v)) : ctx.moveTo(...at(q, u, v))));
    ctx.closePath();
    ctx.fillStyle = q.fill;
    ctx.strokeStyle = q.fill;
    ctx.lineWidth = 0.6;
    ctx.fill();
    if (q.alpha >= 0.1) ctx.stroke(); // (no hairline seams between the triangles; a ghosted one's would show)
  }
  ctx.lineWidth = 1;
  let lr = null;
  const lflush = () => {
    if (!lr) return;
    ctx.globalAlpha = Math.min(1, 0.3 + lr.alpha * 0.6);
    ctx.strokeStyle = lr.col;
    ctx.stroke();
    lr = null;
  };
  for (const L of S.lines) {
    const col = L.col;
    if (!lr || lr.col !== col || lr.alpha !== L.alpha) {
      lflush();
      lr = { col, alpha: L.alpha };
      ctx.beginPath();
    }
    ctx.moveTo(...at(L, ...L.a));
    ctx.lineTo(...at(L, ...L.b));
  }
  lflush();
  // the picked cabinet: a blue line round each copy's outline (its perimeter, not its edges)
  ctx.globalAlpha = 1;
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 2;
  for (const h of S.hulls || []) {
    if (h.cab !== proj.active || h.poly.length < 3) continue;
    const q = { cab: h.cab, place: h.place };
    ctx.beginPath();
    h.poly.forEach(([u, v], k) => (k ? ctx.lineTo(...at(q, u, v)) : ctx.moveTo(...at(q, u, v))));
    ctx.closePath();
    ctx.stroke();
  }
  ctx.restore();
}
function sysFlatFit() {
  const b = sysFlatScene(sysFv()).box;
  if (!b) return fitBox(-300, 300, -300, 300);
  fitBox(b.u0, b.u1, b.v0, b.v1);
}
/** the cabinet under view point (u, v): the nearest one drawn there (its index in proj.cabs), or null */
function sysFlatHit(u, v) {
  const S = sysFlatScene(sysFv());
  for (let i = S.tris.length - 1; i >= 0; i--) {
    const q = S.tris[i];
    if (q.cab == null || q.pending) continue;
    const [a, b, c] = q.p,
      s = (p, r, w) => (r[0] - p[0]) * (w[1] - p[1]) - (r[1] - p[1]) * (w[0] - p[0]);
    if (Math.abs(s(a, b, c)) < 1e-6) continue; // (seen edge-on: no area to be in)
    const d1 = s(a, b, [u, v]),
      d2 = s(b, c, [u, v]),
      d3 = s(c, a, [u, v]);
    if (!((d1 < 0 || d2 < 0 || d3 < 0) && (d1 > 0 || d2 > 0 || d3 > 0))) {
      sysHitPlace = q.place; // (which of its copies)
      return q.cab;
    }
  }
  return null;
}
var sysHitPlace = 0;
/** a cabinet dragged in a flat view by (du, dv) on screen since the last step: across the room, and deeper / up */
function sysFlatMove(i, du, dv, place) {
  const fv = sysFv(),
    d = i === proj.active ? design : proj.cabs[i];
  if (!d) return;
  const sg = fv === 'Bottom' || fv === 'Back' ? -1 : 1,
    sd = (room && room.side) || 1,
    r2 = (v) => Math.round(v * 100) / 100;
  if (place != null) {
    // one copy of several: only it moves (its place: across, deeper from above or below, up from the front or back)
    const q = ownPlaces(d)[place];
    if (!q) return;
    if (fv === 'Side') {
      q.x = r2((+q.x || 0) + du);
      q.y = r2((+q.y || 0) + dv);
      return;
    }
    if (du) q.z = r2((+q.z || 0) + sg * sd * du);
    if (dv) {
      if (fv === 'Top') q.x = r2((+q.x || 0) + dv);
      else if (fv === 'Bottom') q.x = r2((+q.x || 0) - dv);
      else q.y = r2((+q.y || 0) + dv);
    }
    return;
  }
  if (fv === 'Side') {
    // (the side view: deeper and up, in the drawing's own x and y)
    shiftDesign(d, du, dv);
    return;
  }
  if (du) d.off = Math.round(((d.off || 0) + sg * sd * du) * 100) / 100;
  if (dv) {
    if (fv === 'Top') shiftDesign(d, dv, 0);
    else if (fv === 'Bottom') shiftDesign(d, -dv, 0);
    else shiftDesign(d, 0, dv);
  }
}
