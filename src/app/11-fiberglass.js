// src/app/11-fiberglass.js: Fiberglass stuffing regions; deleting and duplicating the selection.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- fiberglass
// design.fills: [{id, x, y, amt (0..1), dens (kg/m3)}]: a seed point inside the chamber it fills.
// design.linings: [{id, pid, side (+1/-1), d (mm), dens (kg/m3)}]: a layer on one face of a board.
/** the region (chamber or air path) at a point, -1 if none */
function regionAtPt(x, y) {
  const g = A && A.g;
  if (!g) return -1;
  const i = Math.floor((x - g.x0) / g.c),
    j = Math.floor((y - g.y0) / g.c);
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : g.lab[j * g.nx + i];
}
/** the board face under a point: {p, side} when within the board or a few px outside it (not faceAt: that name is
 *  the flat views' board seen face-on) */
function boardFaceAt(x, y) {
  let best = null,
    bd = Infinity;
  for (const p of design.panels) {
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L;
    const u = (x - p.x1) * ux + (y - p.y1) * uy;
    if (u < 0 || u > L) continue;
    const v = (x - p.x1) * -uy + (y - p.y1) * ux; // across the board, + on the left of p1 -> p2
    const dd = Math.abs(v);
    if (dd < t / 2 + 14 / view.k && dd < bd) {
      bd = dd;
      best = { p, side: v >= 0 ? 1 : -1 };
    }
  }
  return best;
}
function placeFiber(x, y) {
  design.fills = design.fills || [];
  design.linings = design.linings || [];
  const f = boardFaceAt(x, y);
  if (f) {
    // a board face: line it (or pick the lining already there). The face with air behind it wins; the click side only when both have air
    const p = f.p,
      t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L;
    const u = clamp((x - p.x1) * ux + (y - p.y1) * uy, 0, L),
      air = (sd) => {
        const o = sd * (t / 2 + 6),
          r = A && A.regions && A.regions[regionAtPt(p.x1 + ux * u - uy * o, p.y1 + uy * u + ux * o)];
        return !!(r && (r.kind === 'chamber' || r.kind === 'path'));
      };
    const a1 = air(1),
      a2 = air(-1);
    if (a1 !== a2) f.side = a1 ? 1 : -1;
    if (p.fabric) {
      const b = boxOf(design);
      if (b) {
        const cx = (b.x0 + b.x1) / 2 - (p.x1 + p.x2) / 2,
          cy = (b.y0 + b.y1) / 2 - (p.y1 + p.y2) / 2;
        f.side = cx * -uy + cy * ux >= 0 ? 1 : -1;
      }
    } // fabric: line its inside
    const on = design.linings.filter((q) => q.pid === f.p.id && q.side === f.side),
      ex = on.find((q) => {
        const [a0, a1] = linSpan(q, p);
        return u >= a0 && u <= a1;
      });
    if (ex) {
      sel = [{ t: 'lining', id: ex.id }];
      refreshSide();
      draw();
      return;
    }
    // (a face partly lined already: the new one fills the free stretch round the click; it stops LIN_GAP short of
    // each board it meets in a corner, and of the side panels)
    const onFab = !!f.p.fabric,
      run = onFab ? { lo: 0, hi: L, c0: false, c1: false } : faceRun(p, f.side, u);
    let g0 = run.lo,
      g1 = run.hi,
      c0 = run.c0,
      c1 = run.c1;
    for (const q of on) {
      const [a0, a1] = linSpan(q, p);
      if (a1 <= u && a1 > g0) [g0, c0] = [a1, false];
      if (a0 >= u && a0 < g1) [g1, c1] = [a0, false];
    }
    if (g1 - g0 - (c0 ? LIN_GAP : 0) - (c1 ? LIN_GAP : 0) >= 20) {
      if (c0) g0 += LIN_GAP;
      if (c1) g1 -= LIN_GAP;
    }
    const zs = onFab ? null : linZGap(p),
      ln = {
        id: nid(),
        pid: f.p.id,
        side: f.side,
        d: onFab ? 50.8 : 25.4,
        dens: onFab ? 48 : 16,
        ...(g0 > 0.05 || g1 < L - 0.05 ? { a0: r1(g0), a1: r1(g1) } : {}),
        ...(zs ? { z0: zs[0], z1: zs[1] } : {}),
      };
    commit();
    design.linings.push(ln);
    sel = [{ t: 'lining', id: ln.id }];
    changed();
    flash(
      onFab
        ? 'Lined the fabric with 2" of 48 kg/m³ fiberglass. In a cabinet with no driver against a wall, the rest of its depth is an air gap behind it.'
        : 'Lined that face with 1" of 16 kg/m³ fiberglass: set its thickness and density on the right.',
    );
    return;
  }
  const l = regionAtPt(x, y),
    r = A && A.regions && A.regions[l];
  if (!design.drivers.length) {
    // no driver: an absorber (e.g. an acoustic panel): fill its outline
    const b = boxOf(design);
    if (!b || x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) {
      flash('Click inside the cabinet to fill it.');
      return;
    }
    const ex = (design.fills || [])[0];
    if (ex) {
      sel = [{ t: 'fill', id: ex.id }];
      refreshSide();
      draw();
      return;
    }
    commit();
    const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 48 };
    design.fills.push(fl);
    sel = [{ t: 'fill', id: fl.id }];
    changed();
    flash(
      'Filled with 48 kg/m³ fiberglass (rigid board). Against a wall, the floor or the ceiling it now absorbs in the room: see the Mic bar.',
    );
    return;
  }
  if (!r) {
    flash('Click inside a chamber to fill it, or on a board face to line it.');
    return;
  }
  if (r.kind !== 'chamber') {
    flash('That is an air path: line its walls instead (click on a board face).');
    return;
  }
  const ex = design.fills.find((q) => regionAtPt(q.x, q.y) === l);
  if (ex) {
    sel = [{ t: 'fill', id: ex.id }];
    refreshSide();
    draw();
    return;
  }
  commit();
  const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 16 };
  design.fills.push(fl);
  sel = [{ t: 'fill', id: fl.id }];
  changed();
  flash('Filled that chamber with 16 kg/m³ fiberglass: set the amount and density on the right.');
}
/** the fiberglass under a point of the side view, for the Select tool: a lining (its band on the board face) or the
 *  fill of the chamber there: {t: 'lining' | 'fill', id}, or null */
function fiberAt(x, y) {
  const near = 6 / view.k;
  for (const ln of design.linings || []) {
    const p = ln.pid > 0 || flatView() ? design.panels.find((q) => q.id === ln.pid) : null;
    if (!p) continue;
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L,
      u = (x - p.x1) * ux + (y - p.y1) * uy,
      v = ((x - p.x1) * -uy + (y - p.y1) * ux) * ln.side, // (out from the lined face)
      [a0, a1] = linSpan(ln, p);
    // (its ends: within 12 px or an eighth of its length, whichever is more, as a board's end handles)
    const ez = Math.min((a1 - a0) / 3, Math.max(12 / view.k, (a1 - a0) / 8));
    if (u >= a0 - near && u <= a1 + near && v >= t / 2 - 1 && v <= t / 2 + ln.d + near)
      return { t: 'lining', id: ln.id, end: u - a0 < ez ? 0 : a1 - u < ez ? 1 : null };
  }
  if (flatView()) return null; // (the flat views show a chamber's fill only as dots in the section)
  const l = regionAtPt(x, y),
    f = l >= 0 && (design.fills || []).find((q) => regionAtPt(q.x, q.y) === l);
  if (f) return { t: 'fill', id: f.id };
  // a side panel's lining (its outline over the section): by its edge, or anywhere inside where nothing else is
  for (const ln of design.linings || []) {
    const r = ln.pid < 0 && linRect(ln);
    if (!r || x < r.x0 - near || x > r.x1 + near || y < r.y0 - near || y > r.y1 + near) continue;
    const e = {
      l: Math.abs(x - r.x0) < near,
      r: Math.abs(x - r.x1) < near,
      b: Math.abs(y - r.y0) < near,
      t: Math.abs(y - r.y1) < near,
    };
    return { t: 'lining', id: ln.id, edges: e.l || e.r || e.b || e.t ? e : null };
  }
  return null;
}
/** how far a new acoustic panel (a lining) stays off each inside corner: 1" */
const LIN_GAP = 25.4;
/** the free run of board p's face (side +1 / -1) round the point u along it (mm from p1): {lo, hi, c0, c1}, c0 / c1
 *  true where the run ends against another board (a corner), false at the board's own end */
function faceRun(p, side, u, panels = design.panels) {
  const t = p.t || design.t,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    o = side * (t / 2 + 0.5), // (just off the face, in the air)
    Ox = p.x1 - uy * o,
    Oy = p.y1 + ux * o;
  let lo = 0,
    hi = L,
    c0 = false,
    c1 = false;
  for (const q of panels) {
    if (q === p || q.id === p.id || q.arc || q.fabric) continue;
    // where the face's line runs through q (convex: clipped edge by edge)
    const Q = HG.panelQuad(q, design.t),
      mx = Q.reduce((a, v) => a + v.x, 0) / Q.length,
      my = Q.reduce((a, v) => a + v.y, 0) / Q.length;
    let s0 = -Infinity,
      s1 = Infinity;
    for (let i = 0; i < Q.length && s0 <= s1; i++) {
      const A = Q[i],
        B = Q[(i + 1) % Q.length];
      let nx = B.y - A.y,
        ny = -(B.x - A.x);
      if (nx * (mx - A.x) + ny * (my - A.y) > 0) [nx, ny] = [-nx, -ny]; // (out of q)
      const num = nx * (Ox - A.x) + ny * (Oy - A.y),
        den = nx * ux + ny * uy;
      if (Math.abs(den) < 1e-12) {
        if (num > 0) s1 = -Infinity;
      } else if (den > 0) s1 = Math.min(s1, -num / den);
      else s0 = Math.max(s0, -num / den);
    }
    // (a board the face only meets at its end, butted to it, makes a corner there too)
    if (!(s0 < s1) || s1 < -0.5 || s0 > L + 0.5) continue;
    if (s1 <= u && s1 >= lo - 0.5) [lo, c0] = [Math.max(0, s1), true];
    else if (s0 >= u && s0 <= hi + 0.5) [hi, c1] = [Math.min(L, s0), true];
  }
  return { lo, hi, c0, c1 };
}
/** a new lining's span across the width (z0, z1 of the straight model): LIN_GAP in from each side panel its board
 *  reaches; null where that leaves too little */
function linZGap(p) {
  const W = design.W,
    [z0, z1] = p.zr || [0, W],
    a = z0 <= 0.5 ? LIN_GAP : z0,
    b = z1 >= W - 0.5 ? W - LIN_GAP : z1;
  return b - a >= 20 ? [r1(a), r1(b)] : null;
}
/** a lining's run along its board (mm from p1): [a0, a1], the whole board when unset */
function linSpan(ln, p) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    a0 = clamp(ln.a0 != null ? ln.a0 : 0, 0, L),
    a1 = clamp(ln.a1 != null ? ln.a1 : L, 0, L);
  return a0 <= a1 ? [a0, a1] : [a1, a0];
}
/** a side panel's lining (pid -1: the z = 0 side, -2: the far one): its rectangle on the panel, in the side view's
 *  x and y (unset: the whole inside of the cabinet) */
function linRect(ln) {
  if (ln.pid > 0) return null;
  const b = boxOf(design),
    t = design.t;
  if (!b) return null;
  const x0 = ln.x0 != null ? ln.x0 : b.x0 + t,
    x1 = ln.x1 != null ? ln.x1 : b.x1 - t,
    y0 = ln.y0 != null ? ln.y0 : b.y0 + t,
    y1 = ln.y1 != null ? ln.y1 : b.y1 - t;
  return { x0: Math.min(x0, x1), x1: Math.max(x0, x1), y0: Math.min(y0, y1), y1: Math.max(y0, y1) };
}
/** an acoustic panel (a lining) dragged (g: the drag, from 09-pointer.js): along its board like a board, onto another
 *  board's face when pulled off it, or by one end (g.end); a side panel's, its outline moved or an edge pulled */
function dragLining(g, wx, wy) {
  const ln = g.ln,
    st = snapStep(),
    sn = (v) => Math.round(v / st) * st,
    dx = wx - g.wx,
    dy = wy - g.wy,
    min = 10;
  if (g.rect) {
    const r = g.rect,
      e = g.edges;
    let { x0, x1, y0, y1 } = r;
    if (e) {
      if (e.l) x0 = Math.min(sn(r.x0 + dx), x1 - min);
      if (e.r) x1 = Math.max(sn(r.x1 + dx), x0 + min);
      if (e.b) y0 = Math.min(sn(r.y0 + dy), y1 - min);
      if (e.t) y1 = Math.max(sn(r.y1 + dy), y0 + min);
    } else {
      x0 = sn(r.x0 + dx);
      x1 = x0 + (r.x1 - r.x0);
      y0 = sn(r.y0 + dy);
      y1 = y0 + (r.y1 - r.y0);
    }
    Object.assign(ln, { x0: r1(x0), x1: r1(x1), y0: r1(y0), y1: r1(y1) });
    return;
  }
  let p = design.panels.find((q) => q.id === ln.pid);
  if (!p) return;
  const frame = (b) => {
    const L = hyp(b.x2 - b.x1, b.y2 - b.y1) || 1;
    return { L, ux: (b.x2 - b.x1) / L, uy: (b.y2 - b.y1) / L, t: b.t || design.t };
  };
  let F = frame(p);
  const [s0, s1] = g.span,
    len = s1 - s0;
  if (g.end == null) {
    // pulled well off its board onto another board's face: it goes there, as long as it was, centred on the pointer
    const v = (wx - p.x1) * -F.uy + (wy - p.y1) * F.ux,
      f = Math.abs(v) > F.t / 2 + ln.d + 20 / view.k && boardFaceAt(wx, wy);
    if (f && (f.p.id !== ln.pid || f.side !== ln.side)) {
      p = f.p;
      F = frame(p);
      const u = (wx - p.x1) * F.ux + (wy - p.y1) * F.uy,
        l2 = Math.min(len, F.L),
        a0 = clamp(sn(u - l2 / 2), 0, F.L - l2);
      Object.assign(ln, { pid: p.id, side: f.side, a0: r1(a0), a1: r1(a0 + l2) });
      Object.assign(g, { span: [a0, a0 + l2], wx, wy });
      return;
    }
  }
  const du = dx * F.ux + dy * F.uy;
  let a0 = s0,
    a1 = s1;
  if (g.end === 0) a0 = clamp(sn(s0 + du), 0, s1 - min);
  else if (g.end === 1) a1 = clamp(sn(s1 + du), s0 + min, F.L);
  else {
    a0 = clamp(sn(s0 + du), 0, F.L - len);
    a1 = a0 + len;
  }
  // (the whole board: no ends kept, so it follows the board's length)
  if (a0 <= 0.05 && a1 >= F.L - 0.05) {
    delete ln.a0;
    delete ln.a1;
  } else Object.assign(ln, { a0: r1(a0), a1: r1(a1) });
}
/** line side panel k (0 or 1) with fiberglass: its whole inside face (drag its edges to make it smaller) */
function placeSideLining(k) {
  design.linings = design.linings || [];
  const pid = k ? -2 : -1,
    ex = design.linings.find((q) => q.pid === pid);
  if (ex) {
    sel = [{ t: 'lining', id: ex.id }];
    refreshSide();
    draw();
    return;
  }
  commit();
  const ln = { id: nid(), pid, side: 1, d: 25.4, dens: 48 },
    b = boxOf(design),
    t = design.t;
  // (LIN_GAP in from the boards round it)
  if (b && b.x1 - b.x0 - 2 * t > 2 * LIN_GAP + 20 && b.y1 - b.y0 - 2 * t > 2 * LIN_GAP + 20)
    Object.assign(ln, {
      x0: r1(b.x0 + t + LIN_GAP),
      x1: r1(b.x1 - t - LIN_GAP),
      y0: r1(b.y0 + t + LIN_GAP),
      y1: r1(b.y1 - t - LIN_GAP),
    });
  design.linings.push(ln);
  sel = [{ t: 'lining', id: ln.id }];
  changed();
  flash('Lined that side panel with 1" of 48 kg/m³ fiberglass board: drag its ends to size it.');
}
/** A fill is a seed point in its chamber (the side view), not tied to any board: when the boards round it all move by
 *  the same amount (the cabinet dragged, nudged, moved by command or in a flat view), the seed goes with them. Checked
 *  on every change against the boards and fills as they were at the last one; a fill that moved itself (undo, typed)
 *  stays where it is. */
var fillMemo = new WeakMap(); // (var: read by draw(), which can run before this part has) design -> {panels: id -> [x1, y1, x2, y2], fills: id -> [x, y]}
function carryFills() {
  const d = design;
  if (!d || !d.panels) return;
  const prev = fillMemo.get(d),
    now = {
      panels: new Map(d.panels.map((p) => [p.id, [p.x1, p.y1, p.x2, p.y2]])),
      fills: new Map((d.fills || []).map((f) => [f.id, [f.x, f.y]])),
    };
  if (prev && (d.fills || []).length) {
    // the boards' outlines as they were, for a ray from the seed each way
    const old = d.panels
      .filter((p) => !p.arc && prev.panels.has(p.id))
      .map((p) => {
        const [x1, y1, x2, y2] = prev.panels.get(p.id);
        return { id: p.id, q: HG.panelQuad({ ...p, x1, y1, x2, y2 }, d.t) };
      });
    const hit = (x, y, dx, dy) => {
      let best = null;
      for (const o of old)
        o.q.forEach((a, i) => {
          const b = o.q[(i + 1) % o.q.length],
            ex = b.x - a.x,
            ey = b.y - a.y,
            den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-12) return;
          const t = ((a.x - x) * ey - (a.y - y) * ex) / den,
            u = ((a.x - x) * dy - (a.y - y) * dx) / den;
          if (t > 0 && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, id: o.id };
        });
      return best && best.id;
    };
    for (const f of d.fills) {
      const was = prev.fills.get(f.id);
      if (!was || was[0] !== f.x || was[1] !== f.y) continue; // (it moved itself)
      const ids = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([dx, dy]) => hit(f.x, f.y, dx, dy))
        .filter((id) => id != null);
      if (ids.length < 3) continue; // (not closed in: nothing to follow)
      const mv = ids.map((id) => {
        const a = prev.panels.get(id),
          b = now.panels.get(id);
        return b ? [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]] : null;
      });
      if (mv.some((m) => !m || Math.abs(m[0] - m[2]) > 0.01 || Math.abs(m[1] - m[3]) > 0.01)) continue; // (reshaped)
      const [dx, dy] = mv[0];
      if (
        (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) ||
        mv.some((m) => Math.abs(m[0] - dx) > 0.01 || Math.abs(m[1] - dy) > 0.01)
      )
        continue; // (still, or not all the same way: a change in shape, not a move)
      f.x = +(f.x + dx).toFixed(1);
      f.y = +(f.y + dy).toFixed(1);
      now.fills.set(f.id, [f.x, f.y]);
    }
  }
  fillMemo.set(d, now);
}
/** Acoustic panels (linings) sized to a box go with it when it is resized (a board's length, the width, the height or
 *  depth): along their board, across the width and on a side panel. An edge within 2" of the end of the run it is on
 *  (a corner, a side panel) keeps its distance from it; an edge further in moves in proportion. Checked on every
 *  change against the boards, the width and the linings as they were at the last one; a lining that changed itself
 *  (dragged, typed, undo) stays as it is. */
var linMemo = new WeakMap(); // design -> {panels: copies, W, lins: id -> its sizes}
const LIN_KEYS = ['pid', 'side', 'a0', 'a1', 'z0', 'z1', 'x0', 'x1', 'y0', 'y1'],
  linSig = (ln) => LIN_KEYS.map((k) => ln[k]).join(',');
function carryLinings() {
  const d = design;
  if (!d || !d.panels) return;
  const prev = linMemo.get(d),
    lins = d.linings || [],
    keep = () =>
      linMemo.set(d, {
        panels: d.panels.map((p) => ({ ...p })),
        W: d.W,
        lins: new Map(lins.map((ln) => [ln.id, linSig(ln)])),
      });
  if (!prev || !lins.length) return keep();
  const same =
    prev.W === d.W &&
    prev.panels.length === d.panels.length &&
    d.panels.every((p, i) => {
      const o = prev.panels[i];
      return o.id === p.id && o.x1 === p.x1 && o.y1 === p.y1 && o.x2 === p.x2 && o.y2 === p.y2 && o.t === p.t;
    });
  if (same) return keep();
  const near = 2 * LIN_GAP,
    // a position v on a run lo0..hi0, on the run as it is now
    map = (v, lo0, hi0, lo1, hi1) => {
      if (!(hi0 - lo0 > 1)) return v;
      if (Math.abs(v - lo0) <= near) return lo1 + (v - lo0);
      if (Math.abs(hi0 - v) <= near) return hi1 - (hi0 - v);
      return lo1 + ((v - lo0) * (hi1 - lo1)) / (hi0 - lo0);
    },
    span = (a, b, lo0, hi0, lo1, hi1) => {
      let A = map(a, lo0, hi0, lo1, hi1),
        B = map(b, lo0, hi0, lo1, hi1);
      A = clamp(A, lo1, hi1);
      B = clamp(B, lo1, hi1);
      if (B - A < 10)
        [A, B] = [lo1 + ((a - lo0) * (hi1 - lo1)) / (hi0 - lo0), lo1 + ((b - lo0) * (hi1 - lo1)) / (hi0 - lo0)];
      return [r1(A), r1(B)];
    },
    inside = (panels) => {
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (const p of panels)
        if (!p.arc)
          for (const v of HG.panelQuad(p, d.t)) {
            x0 = Math.min(x0, v.x);
            x1 = Math.max(x1, v.x);
            y0 = Math.min(y0, v.y);
            y1 = Math.max(y1, v.y);
          }
      return isFinite(x0) ? { x0: x0 + d.t, x1: x1 - d.t, y0: y0 + d.t, y1: y1 - d.t } : null;
    },
    B0 = inside(prev.panels),
    B1 = inside(d.panels);
  for (const ln of lins) {
    if (prev.lins.get(ln.id) !== linSig(ln)) continue; // (changed itself)
    if (ln.pid < 0) {
      // a side panel's: its rectangle in the inside of the box
      if (!B0 || !B1) continue;
      if (ln.x0 != null && ln.x1 != null) [ln.x0, ln.x1] = span(ln.x0, ln.x1, B0.x0, B0.x1, B1.x0, B1.x1);
      if (ln.y0 != null && ln.y1 != null) [ln.y0, ln.y1] = span(ln.y0, ln.y1, B0.y0, B0.y1, B1.y0, B1.y1);
      continue;
    }
    const p = d.panels.find((q) => q.id === ln.pid),
      o = prev.panels.find((q) => q.id === ln.pid);
    if (!p || !o) continue;
    // along its board: on the free run of its face round its middle, as it was and as it is
    if (ln.a0 != null && ln.a1 != null) {
      const L0 = hyp(o.x2 - o.x1, o.y2 - o.y1) || 1,
        L1 = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        u0 = (ln.a0 + ln.a1) / 2,
        R0 = faceRun(o, ln.side, u0, prev.panels),
        R1 = faceRun(p, ln.side, (u0 * L1) / L0);
      [ln.a0, ln.a1] = span(ln.a0, ln.a1, R0.lo, R0.hi, R1.lo, R1.hi);
    }
    // across the width: between the side panels (or the ends of a board stopped short of one)
    if (ln.z0 != null || ln.z1 != null) {
      const [lo0, hi0] = o.zr || [0, prev.W],
        [lo1, hi1] = p.zr || [0, d.W];
      // (an end left unset runs to its side panel still)
      const [z0, z1] = span(ln.z0 != null ? ln.z0 : lo0, ln.z1 != null ? ln.z1 : hi0, lo0, hi0, lo1, hi1);
      if (ln.z0 != null) ln.z0 = z0;
      if (ln.z1 != null) ln.z1 = z1;
    }
  }
  keep();
}
const fiberKg = (v) => (typeof v === 'number' && v > 0 ? v : { light: 8, std: 16, dense: 32 }[v] || 16);
/** draw fills (dotted over the chamber) and linings (a band on the board face) */
function drawFiber() {
  const col = '#e0a85a',
    g = A && A.g;
  if (g && (design.fills || []).length) {
    for (const fl of design.fills) {
      if (!design.drivers.length) {
        // an absorber cabinet: dots over its whole outline
        const b = boxOf(design);
        if (!b) continue;
        const sp = 14 / view.k;
        ctx.fillStyle = rgba(col, isSel('fill', fl.id) ? 0.9 : 0.55);
        for (let yy = b.y0 + sp / 2; yy < b.y1; yy += sp)
          for (let xx = b.x0 + sp / 2; xx < b.x1; xx += sp) {
            const [px, py] = w2s(xx, yy);
            ctx.fillRect(px - 1, py - 1, 2, 2);
          }
        continue;
      }
      const l = regionAtPt(fl.x, fl.y);
      if (l < 1) continue;
      const s = isSel('fill', fl.id),
        step = Math.max(1, Math.round(10 / (g.c * view.k))) * 2,
        a = Math.min(1, fl.amt != null ? fl.amt : 1);
      ctx.fillStyle = rgba(col, s ? 0.9 : 0.55);
      for (let j = 0; j < g.ny; j += step)
        for (let i = (j / step) % 2 ? step / 2 : 0; i < g.nx; i += step) {
          if (g.lab[j * g.nx + i] !== l) continue;
          if (a < 1 && ((i * 7 + j * 13) % 100) / 100 > a) continue; // a part fill shows fewer dots
          const [px, py] = w2s(g.x0 + (i + 0.5) * g.c, g.y0 + (j + 0.5) * g.c);
          ctx.fillRect(px - 1, py - 1, 2, 2);
        }
      if (appMode() !== 'cabinet') continue; // (its marker, to drag it by: Cabinet mode's)
      const [sx, sy] = w2s(fl.x, fl.y);
      ctx.strokeStyle = col;
      ctx.lineWidth = s ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, 7);
      ctx.stroke();
    }
  }
  for (const ln of design.linings || []) {
    const s = isSel('lining', ln.id);
    if (ln.pid < 0 && !flatView()) {
      // on a side panel (the face in front of or behind the section): its outline over the section, faint
      const r = linRect(ln);
      if (!r) continue;
      const [ax, ay] = w2s(r.x0, r.y1),
        [bx, by] = w2s(r.x1, r.y0);
      ctx.fillStyle = rgba(col, s ? 0.22 : 0.1);
      ctx.fillRect(ax, ay, bx - ax, by - ay);
      ctx.strokeStyle = col;
      ctx.lineWidth = s ? 2 : 1;
      ctx.setLineDash([6, 4]);
      ctx.strokeRect(ax, ay, bx - ax, by - ay);
      ctx.setLineDash([]);
      continue;
    }
    const p = design.panels.find((q) => q.id === ln.pid);
    if (!p) continue;
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L,
      nx = -uy,
      ny = ux,
      [a0, a1] = linSpan(ln, p);
    const o0 = (ln.side * t) / 2,
      o1 = ln.side * (t / 2 + ln.d);
    const q = [
      [p.x1 + ux * a0 + nx * o0, p.y1 + uy * a0 + ny * o0],
      [p.x1 + ux * a1 + nx * o0, p.y1 + uy * a1 + ny * o0],
      [p.x1 + ux * a1 + nx * o1, p.y1 + uy * a1 + ny * o1],
      [p.x1 + ux * a0 + nx * o1, p.y1 + uy * a0 + ny * o1],
    ].map(([x, y]) => w2s(x, y));
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = rgba(col, s ? 0.6 : 0.4);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = s ? 2 : 1;
    ctx.setLineDash([3, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
    if (s) {
      // (picked: a handle on each end, to pull it longer or shorter)
      ctx.fillStyle = col;
      for (const [i, j] of [
        [0, 3],
        [1, 2],
      ]) {
        const hx = (q[i][0] + q[j][0]) / 2,
          hy = (q[i][1] + q[j][1]) / 2;
        ctx.fillRect(hx - 4, hy - 4, 8, 8);
      }
    }
  }
}
function deleteSel() {
  if (appMode() !== 'cabinet' && !sel.length) return void delPickedCabs(); // (System mode: the picked cabinets)
  if (!sel.length) return;
  commit();
  const keep = []; // (drivers still there, one fewer: they stay selected)
  for (const s of sel) {
    if (s.t === 'panel') design.panels = design.panels.filter((p) => p.id !== s.id);
    if (s.t === 'arc') {
      design.arcs = (design.arcs || []).filter((g) => g.id !== s.id);
      design.panels = design.panels.filter((p) => p.arc !== s.id);
    }
    if (s.t === 'boundary') design.boundaries = design.boundaries.filter((p) => p.id !== s.id);
    if (s.t === 'hole') design.holes = (design.holes || []).filter((h) => h.id !== s.id);
    if (s.t === 'mouth') design.mouths = (design.mouths || []).filter((m) => m.id !== s.id);
    if (s.t === 'slat') {
      design.slats = (design.slats || []).filter((q) => q.id !== s.id);
      design.holes = (design.holes || []).filter((h) => h.sid !== s.id);
    }
    if (s.t === 'path') {
      const gone = design.paths.find((p) => p.id === s.id);
      if (gone && gone.auto && gone.opening) (design.autoMute = design.autoMute || []).push(gone.opening);
      design.paths = design.paths.filter((p) => p.id !== s.id);
    }
    if (s.t === 'driver') {
      // one driver at a time: an isobarik pair loses its second one, a row along the width one of its copies
      const d = design.drivers.find((p) => p.id === s.id);
      if (d && d.iso) {
        // the pair's first one deleted: the second stays, so the driver turns round to where that one was
        if (!s.twin) {
          d.nx = -d.nx;
          d.ny = -d.ny;
          if (d.mount) d.mount.side = -d.mount.side;
        }
        delete d.iso;
        d.n = 1;
        keep.push({ t: 'driver', id: d.id });
      } else if (d && (d.n || 1) > 1) {
        d.n -= 1;
        keep.push(s);
      } else design.drivers = design.drivers.filter((p) => p.id !== s.id);
    }
    if (s.t === 'tube') design.tubes = (design.tubes || []).filter((q) => q.id !== s.id);
    if (s.t === 'fill') design.fills = (design.fills || []).filter((q) => q.id !== s.id);
    if (s.t === 'lining') design.linings = (design.linings || []).filter((q) => q.id !== s.id);
    if (s.t === 'feet') delete design.feet;
  }
  sel = keep;
  if (!design.feet) renderTools(); // (the Feet button off)
  changed();
}
function duplicate() {
  if (!sel.length) return;
  commit();
  const off = 50,
    ns = [];
  for (const s of sel) {
    if (s.t === 'panel') {
      const p = { ...design.panels.find((q) => q.id === s.id), id: nid() };
      p.x1 += off;
      p.x2 += off;
      design.panels.push(p);
      ns.push({ t: 'panel', id: p.id });
    }
    if (s.t === 'path') {
      const o = design.paths.find((q) => q.id === s.id);
      const p = { ...o, id: nid(), name: nextPathName(), pts: o.pts.map((v) => ({ x: v.x + off, y: v.y })) };
      design.paths.push(p);
      ns.push({ t: 'path', id: p.id });
    }
    if (s.t === 'driver') {
      const o = design.drivers.find((q) => q.id === s.id),
        p = { ...structuredClone(o), id: nid() }, // (its own mounting: flipping one doesn't flip both)
        b = o.mount && design.panels.find((q) => q.id === o.mount.pid);
      if (b) {
        // along its board, clear of the original (back the other way when the board ends first)
        const step = (driverDims(o.key).outer + 10) / (hyp(b.x2 - b.x1, b.y2 - b.y1) || 1),
          f = clamp(o.mount.f + (o.mount.f + step <= 1 ? step : -step), 0, 1);
        Object.assign(p, { x: b.x1 + (b.x2 - b.x1) * f, y: b.y1 + (b.y2 - b.y1) * f });
        p.mount.f = f;
      } else p.x += off;
      design.drivers.push(p);
      ns.push({ t: 'driver', id: p.id });
    }
  }
  sel = ns;
  changed();
}
