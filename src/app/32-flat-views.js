// src/app/32-flat-views.js: The drawing pane's flat views: Top, Bottom, Front and Back. The side view is the model;
// these look at it from another side, drawn flat (every board runs across the cabinet's width, with a side panel at each
// edge). Editable here: the width and the side panels' angles (drag a side panel or its end), where the boards sit and
// how they turn across the width (drag an upright board or its end in Top / Bottom, a level one in Front / Back).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: the drawing can be painted at start-up, before this part has run)
/** the flat view the drawing pane shows, or null for the side view (Left / Right) */
function flatView() {
  const v = PANE ? PANE.flat : UI.view2d; // (a 2-D pane of the 4-view layout shows its own)
  return ['Top', 'Bottom', 'Front', 'Back'].includes(v) ? v : null;
}
/** Show a flat view ('' for the side view) in the drawing pane, framed. */
function setView2d(name) {
  UI.view2d = ['Top', 'Bottom', 'Front', 'Back'].includes(name) ? name : '';
  saveUI();
  flatDrag = null;
  fit();
  draw();
  markVps();
}
// ---- the plane each view draws on: (u across the screen, v up it) from the model's (x, y) and width position z
function plane(fv) {
  // uv: the model's (x along the depth, y up, z across the width) to the screen's (u across, v up); inv: a move on
  // screen back to the model. From above the baffle (the front, -x) faces down the screen, from below it faces up.
  return {
    Top: { uv: (x, y, z) => [z, x], inv: (du, dv) => ({ x: dv, y: 0, z: du }), cross: 'x' },
    Bottom: { uv: (x, y, z) => [-z, -x], inv: (du, dv) => ({ x: -dv, y: 0, z: -du }), cross: 'x' },
    Front: { uv: (x, y, z) => [z, y], inv: (du, dv) => ({ x: 0, y: dv, z: du }), cross: 'y' }, // width across, height up
    Back: { uv: (x, y, z) => [-z, y], inv: (du, dv) => ({ x: 0, y: dv, z: -du }), cross: 'y' },
  }[fv];
}
/** the cabinet's outline in the side view (x0..x1, y0..y1), or null */
function cabBounds() {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of design.panels)
    for (const v of HG.panelQuad(p, design.t)) {
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
  return isFinite(x0) ? { x0, x1, y0, y1 } : null;
}
// ---- the model in 3-D. The side view is the slice through the middle of the width. A board can also turn across the
// width (p.tw: how far it moves along its normal per mm across, from the middle; seen in the view it crosses) and the
// side panels can angle (design.taper, HG.sideZ). warp3() takes a point of the straight model (x, y and zn, 0..W
// between the side panels' faces) to where it is: z between the angled side panels, x and y moved with its board's
// turn, a board's ends sliding along it to stay on a turned board they are joined to.
/** where board p runs across the width, in the straight model: [z0, z1] (p.zr: a board stopped short of a side panel;
 *  else the whole width) */
function zRange(p) {
  return p.zr ? [clamp(p.zr[0], 0, design.W), clamp(p.zr[1], 0, design.W)] : [0, design.W];
}
/** is the model more than the side view run straight across */
function shaped3d() {
  const T = design.taper;
  return !!(T && T.s && T.s.some((g) => g && (g[0] || g[1]))) || design.panels.some((p) => !p.arc && p.tw);
}
/** a point's z, from its place across the straight model (zn 0..W between the faces; the side panels beyond) */
function taperZ(x, y, zn) {
  const W = design.W,
    a = HG.sideZ(design, 0, x, y),
    b = HG.sideZ(design, 1, x, y);
  return zn < 0 ? a + zn : zn > W ? b + zn - W : a + (zn / W) * (b - a);
}
/** the inverse */
function untaperZ(x, y, z) {
  const W = design.W,
    a = HG.sideZ(design, 0, x, y),
    b = HG.sideZ(design, 1, x, y);
  return z < a ? z - a : z > b ? W + z - b : ((z - a) / (b - a || 1)) * W;
}
/** board p's frame: along it (ux, uy), its normal (nx, ny), and zc, the z its turn is about (where its place in the
 *  side view is): the middle of the width at its middle, or of its own span for a board stopped short of a side
 *  panel (a corner board then stays in its corner) */
function bFrame(p) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    mx = (p.x1 + p.x2) / 2,
    my = (p.y1 + p.y2) / 2,
    a = HG.sideZ(design, 0, mx, my),
    b = HG.sideZ(design, 1, mx, my),
    W = design.W,
    part = p.zr && (p.zr[0] > 0.5 || p.zr[1] < W - 0.5);
  return { L, ux, uy, nx: -uy, ny: ux, zc: part ? a + (((p.zr[0] + p.zr[1]) / 2) * (b - a)) / (W || 1) : (a + b) / 2 };
}
/** each board's move across the width: id -> {p, f (bFrame), tw, c: [end 1, end 2] -> [a, b] (its slide along it at z:
 *  a + b z, to stay on the turned board joined there)} */
var tiltMemo = null;
function tiltField() {
  const key = JSON.stringify([design.panels, design.taper, design.W, design.t, design.joints, design.sideExt]);
  if (tiltMemo && tiltMemo.key === key) return tiltMemo.F;
  const F = new Map();
  tiltMemo = { key, F };
  for (const p of design.panels) if (!p.arc) F.set(p.id, { p, f: bFrame(p), tw: p.tw || 0, c: [null, null] });
  let J = [];
  try {
    J = HG.computeJoints(design);
  } catch (e) {}
  // (B's end on A: along B so far that it stays on A's plane, which has moved dA(z) along A's normal while B moved dB)
  const slide = (B, e, A) => {
    if (!B || !A || e < 1 || (!A.tw && !B.tw)) return;
    const un = B.f.ux * A.f.nx + B.f.uy * A.f.ny;
    if (Math.abs(un) < 0.2) return;
    const nn = B.f.nx * A.f.nx + B.f.ny * A.f.ny;
    // dA(z) - dB(z) nn, over un: linear in z
    B.c[e - 1] = [(-A.tw * A.f.zc + B.tw * B.f.zc * nn) / un, (A.tw - B.tw * nn) / un];
  };
  for (const j of J) {
    // (a board's end on another's face near that one's end: the corner of the box, that end follows too)
    let be = j.b.end;
    const B = F.get(j.b.id);
    if (j.tee && B) {
      const p = B.p,
        d1 = hyp(j.x - p.x1, j.y - p.y1),
        d2 = hyp(j.x - p.x2, j.y - p.y2),
        r = p.t || design.t; // (within a board's thickness: the box's corner; a shelf near it is just a shelf)
      be = d1 < r && d1 <= d2 ? 1 : d2 < r ? 2 : 0;
    }
    slide(F.get(j.a.id), j.a.end, B);
    slide(B, be, F.get(j.a.id));
  }
  return F;
}
/** board id's move at side-view point (x, y), z across: [dx, dy] (T: tiltField()) */
function tiltAt(T, id, x, y, z) {
  const B = T.get(id);
  if (!B) return [0, 0];
  const f = B.f,
    s = clamp(((x - B.p.x1) * f.ux + (y - B.p.y1) * f.uy) / f.L, 0, 1),
    d = B.tw * (z - f.zc),
    e = (k) => (B.c[k] ? B.c[k][0] + B.c[k][1] * z : 0),
    c = (1 - s) * e(0) + s * e(1);
  return [f.nx * d + f.ux * c, f.ny * d + f.uy * c];
}
/** a point of the straight model (on board id, or none) where it is: [x, y, z] */
function warp3(T, x, y, zn, id) {
  const z = taperZ(x, y, zn),
    [dx, dy] = id == null ? [0, 0] : tiltAt(T, id, x, y, z);
  return [x + dx, y + dy, z];
}
/** the parts that keep their shape when the cabinet bends, each copy across the width: {key, pid, x, y, zc, r (its
 *  reach on its board: the hole and rebate it sits in)} */
function rigidCopies() {
  const out = [];
  for (const d of design.drivers) {
    if (!d.mount) continue;
    let r;
    try {
      r = driverDims(d.key).outer / 2 + 1;
      const h = hornFor(d); // (a compression driver on its horn: the horn's flange, corner to corner)
      if (h) r = Math.max(r, Math.hypot(h.flangeW || 0, h.flangeH || 0) / 2 + 1);
    } catch (e) {
      continue;
    }
    for (const zc of driverAcross(d)) out.push({ key: 'driver:' + d.id, pid: d.mount.pid, x: d.x, y: d.y, zc, r });
  }
  for (const tb of design.tubes || [])
    if (tb.mount)
      for (const zc of tubeAcross(tb))
        out.push({ key: 'tube:' + tb.id, pid: tb.mount.pid, x: tb.x, y: tb.y, zc, r: tubeOD(tb) / 2 + 1 });
  return out;
}
/** a point (x, y, zn of the straight model) of rigid copy c where it is: c's centre placed as warp3 places it, the
 *  offset from it turned with its board, never stretched */
function warpRigid(T, c, x, y, zn) {
  const C = warp3(T, c.x, c.y, c.zc, c.pid),
    B = T.get(c.pid),
    ax = x - c.x,
    ay = y - c.y,
    az = zn - c.zc;
  if (!B || !B.tw) return [C[0] + ax, C[1] + ay, C[2] + az];
  const f = B.f,
    an = ax * f.nx + ay * f.ny,
    h = Math.hypot(1, B.tw),
    an2 = (an + az * B.tw) / h,
    az2 = (az - an * B.tw) / h;
  return [C[0] + ax + (an2 - an) * f.nx, C[1] + ay + (an2 - an) * f.ny, C[2] + az2];
}
/** the board nearest side-view point (x, y), for the side panels' outline: its id (the one whose corner it is, else
 *  the one whose centre-line is nearest) */
function boardNear(x, y) {
  let best = null,
    bd = Infinity;
  for (const p of design.panels) {
    if (p.arc) continue;
    for (const v of HG.panelOutline(p, design.t)) {
      const d = hyp(v.x - x, v.y - y);
      if (d < bd) {
        bd = d;
        best = p.id;
      }
    }
  }
  if (bd < 2) return best;
  bd = Infinity;
  for (const p of design.panels) {
    if (p.arc) continue;
    const d = HG.project(
      [
        { x: p.x1, y: p.y1 },
        { x: p.x2, y: p.y2 },
      ],
      x,
      y,
    ).d;
    if (d < bd) {
      bd = d;
      best = p.id;
    }
  }
  return best;
}
/** the 3-D scene's meshes (objs of scene3d) bent to the model's shape: each part with the board it is, or is on */
function warpScene(objs, offs) {
  if (!shaped3d()) return;
  const T = tiltField(),
    W = design.W,
    pidOf = (key) => {
      const [k, v] = key.split(':'),
        o =
          k === 'driver'
            ? design.drivers.find((d) => String(d.id) === v)
            : k === 'tube'
              ? (design.tubes || []).find((d) => String(d.id) === v)
              : null;
      if (k === 'lining') {
        // (an acoustic panel goes with its board; a side panel's, with the side panel)
        const ln = (design.linings || []).find((q) => String(q.id) === v);
        return ln && ln.pid > 0 ? ln.pid : null;
      }
      return k === 'panel' ? +v : o && o.mount ? o.mount.pid : null;
    };
  const rig = rigidCopies();
  for (const ob of objs) {
    if (!/^(panel|arc|side|driver|tube|slat|lining):/.test(ob.key)) continue;
    // (bent point by point: its exact surfaces can't follow, so its triangles are drawn)
    ob.mesh.parts = null;
    const side = ob.key.startsWith('side:'),
      id = side ? null : pidOf(ob.key),
      // (a driver or a port moves whole, never stretched; so does the hole it sits in on its board)
      own = rig.filter((c) => c.key === ob.key),
      holes = ob.key.startsWith('panel:') ? rig.filter((c) => c.pid === id && T.get(id)) : [],
      near = new Map(),
      f = (arr, stride) => {
        for (let i = 0; i < arr.length; i += stride) {
          const X = arr[i],
            o = offs.reduce((b, c) => (Math.abs(X - c - W / 2) < Math.abs(X - b - W / 2) ? c : b), offs[0]),
            x = arr[i + 1],
            y = arr[i + 2],
            zn = X - o;
          let b = id;
          if (side) {
            const k = Math.round(x) + ',' + Math.round(y);
            if (!near.has(k)) near.set(k, boardNear(x, y));
            b = near.get(k);
          }
          let c = own.length ? own.reduce((a, e) => (Math.abs(e.zc - zn) < Math.abs(a.zc - zn) ? e : a)) : null;
          if (!c && holes.length) {
            const g = T.get(id).f;
            c = holes.find((e) => hyp((x - e.x) * g.ux + (y - e.y) * g.uy, zn - e.zc) <= e.r) || null;
          }
          const q = c ? warpRigid(T, c, x, y, zn) : warp3(T, x, y, zn, b);
          arr[i] = q[2] + o;
          arr[i + 1] = q[0];
          arr[i + 2] = q[1];
        }
      };
    f(ob.mesh.t, 6);
    f(ob.mesh.l, 3);
    // the triangles' normals again
    const t = ob.mesh.t;
    for (let i = 0; i + 17 < t.length; i += 18) {
      const a = [t[i], t[i + 1], t[i + 2]],
        u = [t[i + 6] - a[0], t[i + 7] - a[1], t[i + 8] - a[2]],
        v = [t[i + 12] - a[0], t[i + 13] - a[1], t[i + 14] - a[2]],
        n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
        l = Math.hypot(...n) || 1;
      for (let k = 0; k < 3; k++) for (let j = 0; j < 3; j++) t[i + 6 * k + 3 + j] = n[j] / l;
    }
  }
}
/** where the side panels angle about (the faces W apart there): the biggest driver's place on its board, so W is the
 *  width it sits in and the rest can narrow past its size; with none, the cabinet's middle */
function taperPivot() {
  let best = null,
    bs = 0;
  for (const d of design.drivers || []) {
    if (!d.mount) continue;
    let s = 0;
    try {
      s = driverDims(d.key).outer || 0;
    } catch (e) {}
    if (s > bs) {
      bs = s;
      best = d;
    }
  }
  if (best) return { x: r1(best.x), y: r1(best.y) };
  const cb = cabBounds();
  return { x: cb ? r1((cb.x0 + cb.x1) / 2) : 0, y: cb ? r1((cb.y0 + cb.y1) / 2) : 0 };
}
/** the side panels' angles moved to pivot about taperPivot(), the cabinet the same shape and place (W and taper.z
 *  taken up). A cabinet stands centred on W / 2 (its place across), so both faces keep where they are against that:
 *  taper.z takes the faces' mean move, W their difference */
function repivotTaper() {
  const T = design.taper;
  if (!T || !T.s || T.x == null) return;
  const P = taperPivot(),
    dx = P.x - T.x,
    dy = P.y - T.y;
  if (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) return;
  const g0 = T.s[0] || [0, 0],
    g1 = T.s[1] || [0, 0],
    z0 = (g0[0] || 0) * dx + (g0[1] || 0) * dy,
    z1 = (g1[0] || 0) * dx + (g1[1] || 0) * dy;
  T.z = (T.z || 0) + (z0 + z1) / 2;
  design.W += z1 - z0;
  design.taperC = 1; // (centred by this rule: not one for centreTaper)
  T.x = P.x;
  T.y = P.y;
}
/** once per cabinet: angled side panels moved to a new pivot before that kept the cabinet centred (taper.z took
 *  one face's move, not the mean), which slid the whole cabinet off its place across by taper.z. Put back centred on
 *  its place at the pivot, its driver (d.taperC marks it done) */
function centreTaper(d) {
  if (!d || d.taperC) return;
  d.taperC = 1;
  if (d.taper && d.taper.z) d.taper.z = 0;
}
/** once per cabinet: side panel ends pulled past the boards by less than a board's thickness, left by angling a side
 *  panel before that stopped counting as a pull, taken back to the boards (d.sideExtV marks it done) */
function dropSlipPulls(d) {
  if (d.sideExtV) return;
  d.sideExtV = 1;
  const X = d.sideExt;
  if (!X) return;
  const t = d.t || 18;
  for (const k of Object.keys(X)) if ((X[k] || []).every((v) => Math.abs(+v || 0) < t)) delete X[k];
  if (!Object.keys(X).length) delete d.sideExt;
}
/** a side panel's angle (k 0 or 1; ax 'x': seen from above, 'y': from the front), as the slope of its face */
function setSideSlope(k, ax, g) {
  design.taperC = 1; // (angled now: centred by repivotTaper's rule, not one for centreTaper)
  const T = design.taper || {};
  if (T.x == null) {
    // (about the biggest driver as it first angles, where the faces stay W apart)
    const P = taperPivot();
    T.x = P.x;
    T.y = P.y;
    T.s = [
      [0, 0],
      [0, 0],
    ];
  }
  T.s[k][ax === 'x' ? 0 : 1] = clamp(g, -1, 1);
  design.taper = T.s.some((q) => q[0] || q[1]) ? T : undefined;
}
/** the flat rectangle (u0..u1, v0..v1) of a box in the model: x0..x1, y0..y1 across z0..z1 */
function flatRect(fv, x0, x1, y0, y1, z0, z1) {
  const P = plane(fv).uv,
    a = P(x0, y0, z0),
    b = P(x1, y1, z1);
  return { u0: Math.min(a[0], b[0]), u1: Math.max(a[0], b[0]), v0: Math.min(a[1], b[1]), v1: Math.max(a[1], b[1]) };
}
/** every board's flat rectangle, back to front (the nearest one drawn last), and the two side panels */
function flatParts(fv) {
  const W = design.W,
    t = design.t,
    out = [],
    P = plane(fv).uv,
    T = shaped3d() ? tiltField() : new Map(),
    // (the outline, in the view, of side-view quads run across zs: hull of the corners where they are)
    shape = (qs, zs) => {
      const pts = qs.flatMap(([q, id]) => q.flatMap((v) => zs.map((z) => P(...warp3(T, v.x, v.y, z, id))))),
        poly = window.Horn3D.hull(pts),
        us = poly.map((v) => v[0]),
        vs = poly.map((v) => v[1]);
      return { poly, u0: Math.min(...us), u1: Math.max(...us), v0: Math.min(...vs), v1: Math.max(...vs) };
    };
  const quads = [];
  for (const p of design.panels) {
    if (p.arc) continue;
    const q = HG.panelQuad(p, t),
      xs = q.map((v) => v.x),
      ys = q.map((v) => v.y);
    quads.push([q, p.id]);
    // how near the viewer each board is: the highest seen from the top, the lowest from below, the front-most from
    // the front (the front is -x), the back-most from the back
    const near =
      fv === 'Top'
        ? Math.max(...ys)
        : fv === 'Bottom'
          ? -Math.min(...ys)
          : fv === 'Front'
            ? -Math.min(...xs)
            : Math.max(...xs);
    out.push({ p, near, ...shape([[q, p.id]], zRange(p)) });
  }
  out.sort((a, b) => a.near - b.near);
  const quadsAll = quads;
  // (each side panel's outline, carried on past the boards where its ends were pulled: design.sideExt; from the boards
  // that reach it: one stopped short of it, a corner board on the far side say, isn't there to turn into its place)
  const grownQuads = (id) => {
    const X = design.sideExt || {},
      ex = X['x' + id] || [0, 0],
      ey = X['y' + id] || [0, 0],
      quads = quadsAll.filter(([, pid]) => {
        const p = design.panels.find((r) => r.id === pid),
          zr = p && zRange(p);
        return !zr || (id === -1 ? zr[0] < 0.5 : zr[1] > W - 0.5);
      });
    if (!ex[0] && !ex[1] && !ey[0] && !ey[1]) return quads;
    const all = quads.flatMap(([q]) => q),
      xs = all.map((v) => v.x),
      ys = all.map((v) => v.y),
      [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    return [
      ...quads,
      [
        [
          { x: x0 - ex[0], y: y0 - ey[0] },
          { x: x1 + ex[1], y: y0 - ey[0] },
          { x: x1 + ex[1], y: y1 + ey[1] },
          { x: x0 - ex[0], y: y1 + ey[1] },
        ],
        null,
      ],
    ];
  };
  const sides = quads.length
    ? [
        { side: 0, ...shape(grownQuads(-1), [-t, 0]) },
        { side: 1, ...shape(grownQuads(-2), [W, W + t]) },
      ]
    : [];
  return { boards: out, sides };
}
/** frame the flat view's drawing */
function flatFit() {
  if (appMode() !== 'cabinet') return sysFlatFit(); // (System and Room: every cabinet, 34-system-flat.js)
  const { boards, sides } = flatParts(flatView()),
    all = boards.concat(sides);
  if (!all.length) return fitBox(-300, 300, -300, 300);
  fitBox(
    Math.min(...all.map((r) => r.u0)),
    Math.max(...all.map((r) => r.u1)),
    Math.min(...all.map((r) => r.v0)),
    Math.max(...all.map((r) => r.v1)),
  );
}
// ---- drawing
function drawFlat() {
  const fv = flatView(),
    { boards, sides } = flatParts(fv);
  gapTags = [];
  const rect = (r, fill, stroke, lw = 1) => {
    if (r.poly) {
      // (a board or strip seen at an angle: its outline)
      ctx.beginPath();
      r.poly.forEach(([u, v], k) => (k ? ctx.lineTo(...w2s(u, v)) : ctx.moveTo(...w2s(u, v))));
      ctx.closePath();
      if (fill) {
        ctx.fillStyle = fill;
        ctx.fill();
      }
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = lw;
        ctx.stroke();
      }
      return;
    }
    const [a, b] = w2s(r.u0, r.v1),
      [c, d] = w2s(r.u1, r.v0),
      x = Math.min(a, c),
      y = Math.min(b, d),
      w = Math.abs(c - a),
      h = Math.abs(d - b);
    if (fill) {
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    }
    if (stroke) {
      ctx.strokeStyle = stroke;
      ctx.lineWidth = lw;
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    }
  };
  // the boards you look straight at are left out, as the side view leaves out its side panels (from the front: the
  // baffle and the back; from above: the top, the bottom, the shelves); a sloped one shows as a wireframe, seen at an angle
  const across = plane(fv).cross === 'x' ? 'Front' : 'Top';
  for (const b of boards)
    if ((!viewCrossing(fv, b.p) && !viewCrossing(across, b.p)) || (viewCrossing(fv, b.p) && !atSlice(b.p))) {
      // (and those across the view the slice misses: wireframes; what lies within the slice's thickness: drawSlab)
      rect(b, null, boardC(b.p).e);
    }
  drawSlats();
  drawMouths(); // (the gaps the side panels' mouths cut: 40-mouths.js)
  drawFeet(); // (under the bottom: 39-feet.js)
  // the air, as the side view colours it, over the boards seen flat (as the side view's air shows through its side
  // panels): each strip of its grid along the view's axis (columns from
  // above or below, rows from the front or back) in the colour of the air the slice cuts there, across the inside width
  if (A && A.g) {
    const g = A.g,
      fib = new Set((design.fills || []).map((fl) => regionAtPt(fl.x, fl.y))), // (the fiberglass-filled ones)
      col = regionColors(),
      cols = plane(fv).cross === 'x',
      n = cols ? g.nx : g.ny,
      m = cols ? g.ny : g.nx,
      at = (k) => (cols ? g.x0 : g.y0) + k * g.c,
      // the grid's row (from above or below) or column (from the front or back) at the slice
      jS = clamp(Math.floor((viewHid(plane(fv).cross) - (cols ? g.y0 : g.x0)) / g.c), 0, m - 1);
    // (and fiberglass dots, as the side view's, where a strip goes through a filled region)
    let k0 = 0,
      c0 = null,
      f0 = false;
    for (let k = 0; k <= n; k++) {
      let c = null,
        f = false;
      // (the air the slice cuts: the side view's cell at the slice's height, or depth, in this strip)
      if (k < n) {
        const l = g.lab[cols ? jS * g.nx + k : k * g.nx + jS];
        c = col.get(l) || null;
        f = fib.has(l);
      }
      if (c === c0 && f === f0) continue;
      // (between the side panels, angled or not)
      const pa = (a, k) =>
          plane(fv).uv(...(cols ? [a, 0] : [0, a]), HG.sideZ(design, k, ...viewXY(cols ? 'x' : 'y', a))),
        poly = [pa(at(k0), 0), pa(at(k), 0), pa(at(k), 1), pa(at(k0), 1)],
        r = {
          poly,
          u0: Math.min(...poly.map((q) => q[0])),
          u1: Math.max(...poly.map((q) => q[0])),
          v0: Math.min(...poly.map((q) => q[1])),
          v1: Math.max(...poly.map((q) => q[1])),
        };
      if (c0) rect(r, `rgba(${c0[0]},${c0[1]},${c0[2]},${c0[3] / 255})`);
      if (f0) {
        const sp = 14 / view.k;
        // (only inside the strip: between angled side panels it is no rectangle)
        ctx.save();
        ctx.beginPath();
        poly.forEach((q, i) => {
          const [px, py] = w2s(...q);
          i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
        });
        ctx.closePath();
        ctx.clip();
        ctx.fillStyle = rgba('#e0a85a', 0.55);
        for (let u = r.u0 + sp / 2; u < r.u1; u += sp)
          for (let v = r.v0 + sp / 2; v < r.v1; v += sp) {
            const [px, py] = w2s(u, v);
            ctx.fillRect(px - 1, py - 1, 2, 2);
          }
        ctx.restore();
      }
      k0 = k;
      c0 = c;
      f0 = f;
    }
  }
  // the side panels and the boards seen edge-on, and the drivers, ports and walls in the view's plane: drawn and
  // edited by the side view's own code, on the view's boards
  const vd = (viewGest && viewGest.fv === fv && viewGest.vd) || viewDesign(fv),
    inVd = (list, o) => list.some((q) => q.id === o.id);
  {
    const keep = design;
    // (which drivers hit something, by the side view's check on the whole model: a flat view's own boards don't know
    // their holes, so a magnet through a brace's window would show red)
    HG.computeJoints(design);
    flatHitIds = new Set(design.drivers.filter((d) => driverHits(d)).map((d) => d.id));
    design = vd;
    HG.computeJoints(design);
    try {
      drawBoards();
      drawBoundaries();
      drawFiber();
      drawParts();
      // the true section, on the model (its own plane), then back on the view's boards for the handles
      design = keep;
      try {
        drawSlab();
        drawSection();
        drawFlatHoles(fv); // (over the section, to grab)
        drawSlats(true);
      } finally {
        design = vd;
        HG.computeJoints(design);
      }
      drawDriverLabels(); // (the names over it)
      flatHitIds = null;
      // a driver being dragged onto one of them: where its hole would sit; a selected board's lengths, to type into
      if (dropGhost && dropGhost.where === whereKey()) drawHoleGaps(dropGhost);
      for (const s of sel) {
        const p = s.t === 'panel' && design.panels.find((q) => q.id === s.id);
        if (p && !p.arc) drawPanelLengths(p);
      }
      drawBoardHandles();
      drawSnap();
    } finally {
      design = keep;
      HG.computeJoints(design);
    }
  }
  // the other drivers are seen end-on: their cones where they face you, the outline dashed where they face away
  for (const d of design.drivers) {
    const spec = specOf(d.key);
    if (!spec || isCD(spec) || inVd(vd.drivers, d)) continue;
    if (flatSideOn(fv, d)) {
      // (on a sloped board, firing across the screen: its outline side-on)
      ctx.strokeStyle = rgba(C.ink, 0.6);
      ctx.lineWidth = 1.2;
      strokeFlatDriver(fv, d);
      continue;
    }
    const loc = driverLocal(d),
      R = loc.R,
      facing = (fv === 'Front' ? -d.nx : fv === 'Back' ? d.nx : fv === 'Top' ? d.ny : -d.ny) > 0;
    // its cutout's edge, with the flare (or rebate) of the face toward you
    const cw = cutWall(d, (design.panels.find((q) => d.mount && q.id === d.mount.pid) || {}).t || design.t),
      hole = Math.min(...cw.map((w) => w[0])),
      open = cw[facing ? cw.length - 1 : 0][0];
    for (const z of driverAcross(d)) {
      const [cx, cy] = w2s(...flatPt(fv, d, d.x, d.y, z)); // (the frame's rings, at the face it is mounted on)
      ctx.strokeStyle = rgba(C.ink, 0.5);
      ctx.lineWidth = 1;
      for (const r of open > hole + 0.5 ? [hole, open] : [hole]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * view.k, 0, 7);
        ctx.stroke();
      }
      ctx.setLineDash(facing ? [] : [5, 4]);
      ctx.strokeStyle = facing ? rgba(C.ink, 0.8) : rgba(C.ink, 0.4);
      ctx.lineWidth = 1.2;
      for (const r of facing ? [R, ...loc.cc.rings] : [R]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * view.k, 0, 7);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }
  // a driver being dragged in, over a face: faded where it would go
  if (dropFace && dropFace.where === whereKey()) {
    const p = dropFace.p,
      R = driverDims(design.driverKey).outer / 2,
      px = p.x1 + (p.x2 - p.x1) * dropFace.f,
      py = p.y1 + (p.y2 - p.y1) * dropFace.f,
      [cx, cy] = w2s(...plane(fv).uv(px, py, taperZ(px, py, dropFace.z))); // (z across the straight model: where it is)
    ctx.fillStyle = rgba(C.driver, 0.18);
    ctx.strokeStyle = rgba(C.driver, 0.8);
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(cx, cy, R * view.k, 0, 7);
    ctx.fill();
    ctx.stroke();
  }
  // the round ports: a circle where you look into one, its walls side-on where it runs across the view
  for (const tb of design.tubes || []) if (!inVd(vd.tubes, tb)) drawFlatTube(fv, tb);
  // a selected driver: outlined, with the distances from its cutout to the side panels (and, from the front or back,
  // to its board's ends), to type into as in the side view
  for (const d of design.drivers) if (isSel('driver', d.id)) drawFlatDriverDims(fv, d);
  // overall size, 25 px off the outline: across and up
  const all = boards.concat(sides);
  if (all.length && !UI.hideDims) {
    const tin = dimsIn ? design.t : 0, // (inside: a board's thickness in each way)
      u0 = Math.min(...all.map((r) => r.u0)) + tin,
      u1 = Math.max(...all.map((r) => r.u1)) - tin,
      v0 = Math.min(...all.map((r) => r.v0)) + tin,
      v1 = Math.max(...all.map((r) => r.v1)) - tin;
    const [a, top] = w2s(u0, v1),
      [b, bot] = w2s(u1, v0),
      left = Math.min(a, b),
      right = Math.max(a, b);
    ctx.save();
    ctx.strokeStyle = C.muted;
    ctx.lineWidth = 1;
    const off = tin * view.k, // (inside: the lines stay as far off the outside of the box)
      yd = top - off - 25,
      xd = left - off - 25;
    ctx.beginPath();
    ctx.moveTo(left, top - 3);
    ctx.lineTo(left, yd - 4);
    ctx.moveTo(right, top - 3);
    ctx.lineTo(right, yd - 4);
    ctx.moveTo(left, yd);
    ctx.lineTo(right, yd);
    ctx.moveTo(left - 3, top);
    ctx.lineTo(xd - 4, top);
    ctx.moveTo(left - 3, bot);
    ctx.lineTo(xd - 4, bot);
    ctx.moveTo(xd, top);
    ctx.lineTo(xd, bot);
    ctx.stroke();
    dimLabel(fmtL(u1 - u0), (left + right) / 2, yd, false);
    dimLabel(fmtL(v1 - v0), xd, (top + bot) / 2, true);
    ctx.restore();
  }
}
/** is driver d seen side-on in this view (firing across the screen: on one of its boards, or a sloped one), not
 *  end-on */
function flatSideOn(fv, d) {
  return Math.abs(plane(fv).cross === 'x' ? d.nx : d.ny) >= 0.5 * (hyp(d.nx, d.ny) || 1);
}
/** a point of part o (on its board) in a flat view: (x, y) and zn across the straight model, where it is */
function flatPt(fv, o, x, y, zn) {
  return plane(fv).uv(...warp3(shaped3d() ? tiltField() : new Map(), x, y, zn, o.mount ? o.mount.pid : null));
}
/** how driver d shows in a flat view, one per copy across the width: end-on a circle {c: [u, v], R}, side-on the
 *  box from its front to the back of its magnet {r: [u0, v0, u1, v1]} */
function flatDriverShapes(fv, d) {
  const P = (x, y, z) => flatPt(fv, d, x, y, z),
    loc = driverLocal(d),
    R = loc.R,
    nl = hyp(d.nx, d.ny) || 1,
    side = flatSideOn(fv, d);
  return driverAcross(d).map((z) => {
    if (!side) return { c: P(d.x, d.y, z), R };
    // (moved whole with its board, never stretched across the width)
    const T = shaped3d() ? tiltField() : new Map(),
      c = { pid: d.mount ? d.mount.pid : null, x: d.x, y: d.y, zc: z },
      q = [loc.front, loc.back].flatMap((w) =>
        [z - R, z + R].map((zz) => plane(fv).uv(...warpRigid(T, c, d.x + (d.nx / nl) * w, d.y + (d.ny / nl) * w, zz))),
      );
    return { r: [0, 1, 0, 1].map((k, i) => (i < 2 ? Math.min : Math.max)(...q.map((p) => p[k]))) };
  });
}
/** stroke those shapes in the style set */
function strokeFlatDriver(fv, d) {
  for (const s of flatDriverShapes(fv, d)) {
    ctx.beginPath();
    // (seen side-on, no box round it: the section shows the driver itself)
    if (!s.c) continue;
    ctx.arc(...w2s(...s.c), s.R * view.k, 0, 7);
    ctx.stroke();
  }
}
function drawFlatDriverDims(fv, d) {
  const spec = specOf(d.key);
  if (!spec || isCD(spec) || !d.mount) return;
  const P = plane(fv).uv,
    loc = driverLocal(d),
    R = loc.R,
    r = driverDims(d.key).cutout / 2,
    zs = driverAcross(d),
    W = design.W,
    nl = hyp(d.nx, d.ny) || 1,
    ax = plane(fv).cross, // (the way up the screen: y from the front or back, x from above or below)
    side = flatSideOn(fv, d),
    // the line the dimensions run on: in front of a driver seen side-on, beyond one seen end-on
    off = 40 / view.k,
    vline = side ? d[ax] + ((ax === 'x' ? d.nx : d.ny) / nl) * (loc.front + off) : d[ax] + R + off;
  ctx.save();
  // its outline, in the selection colour (one on the view's own boards: the side view's code outlines it, as there)
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 2;
  if (!viewHolds(fv, d)) strokeFlatDriver(fv, d);
  ctx.lineWidth = 1;
  const at = (z, w) => w2s(...(plane(fv).cross === 'y' ? P(0, w, z) : P(w, 0, z))),
    dim = (z0, z1, kind, end) => {
      const [a, b] = at(z0, vline),
        [c, e] = at(z1, vline);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, e);
      for (const [x, y] of [
        [a, b],
        [c, e],
      ]) {
        ctx.moveTo(x, y - 5);
        ctx.lineTo(x, y + 5);
      }
      ctx.stroke();
      const text = fmtL(Math.abs(z1 - z0));
      ctx.font = `600 11px ${C.font}`;
      const box = tag(text, (a + c) / 2, (b + e) / 2, C.accent, true);
      gapTags.push({ ...box, kind, id: d.id, end, text, flat: true }); // (flat: typed on the model)
    };
  // across the width: from each side panel's inside face to the nearer cutout's edge
  dim(0, Math.min(...zs) - r, 'zgap', 0);
  dim(Math.max(...zs) + r, W, 'zgap', 1);
  // seen end-on: up and down its board too, from each end to the cutout's edge, as in the side view
  const p = design.panels.find((q) => q.id === d.mount.pid);
  if (!side && p) {
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ua = (p[ax + 2] - p[ax + 1]) / L,
      s = (d.x - p.x1) * ((p.x2 - p.x1) / L) + (d.y - p.y1) * ((p.y2 - p.y1) / L),
      zl = Math.max(...zs) + R + off;
    for (const [k, [s0, s1]] of [
      [0, s - r],
      [s + r, L],
    ].entries()) {
      const [a, b] = at(zl, p[ax + 1] + ua * s0),
        [c, e] = at(zl, p[ax + 1] + ua * s1);
      ctx.beginPath();
      ctx.moveTo(a, b);
      ctx.lineTo(c, e);
      ctx.moveTo(a - 5, b);
      ctx.lineTo(a + 5, b);
      ctx.moveTo(c - 5, e);
      ctx.lineTo(c + 5, e);
      ctx.stroke();
      const text = fmtL(s1 - s0);
      ctx.font = `600 11px ${C.font}`;
      const box = tag(text, (a + c) / 2, (b + e) / 2, C.accent, true);
      gapTags.push({ ...box, id: d.id, end: k, text, flat: true }); // (typed as in the side view)
    }
  }
  ctx.restore();
}
/** type a driver's distance from a side panel (g.end 0: the z = 0 side, 1: the far side) to its cutout's edge */
function setZGap(g, v) {
  const d = design.drivers.find((q) => q.id === g.id);
  if (!d) return;
  const r = driverDims(d.key).cutout / 2,
    zs = driverAcross(d),
    shift = g.end === 0 ? v + r - Math.min(...zs) : design.W - r - v - Math.max(...zs),
    R = driverDims(d.key).outer / 2,
    n = driverAcross({ ...d, zo: 0 }),
    half = Math.max(0, design.W / 2 - R - (Math.max(...n) - Math.min(...n)) / 2);
  commit();
  d.zo = Math.max(-half, Math.min(half, (d.zo || 0) + shift));
  changed();
}
/** the drivers' positions across the width (several side by side when they fit, else one in the middle) */
function driverAcross(d) {
  const W = design.W,
    n = d.n || 1,
    m = n * driverDims(d.key).outer <= W + 0.5 ? n : 1;
  return Array.from({ length: m }, (_, i) => (W * (i + 0.5)) / m + (d.zo || 0)); // (zo: moved across the width)
}
// ---- picking and dragging
var flatDrag = null;
/** what only the flat views handle under screen point (sx, sy): a round port (or a selected one's handle) or a
 *  driver; the boards are edited by the side view's own code (the view's boards, below) */
function flatHit(sx, sy) {
  const fv = flatView();
  if (!fv) return null;
  const [u, v] = s2w(sx, sy),
    tol = 4 / view.k;
  const mine = (o) => !viewHolds(fv, o); // (the rest are on the view's boards: the side view's code takes them)
  for (const tb of design.tubes || [])
    if (isSel('tube', tb.id) && mine(tb))
      for (const H of flatTubeHandles(fv, tb)) if (hyp(u - H.uv[0], v - H.uv[1]) < 10 / view.k) return { tubeH: H, tb };
  for (const tb of design.tubes || []) if (mine(tb) && flatTubeHit(fv, tb, u, v)) return { tubeSel: tb };
  // a weight-saving hole on a board seen face-on (or a selected one's corner)
  {
    const hh = holeAt(fv, u, v);
    if (hh) return { hole: hh };
    const sl = slatAt(u, v);
    if (sl) return { slat: sl };
  }
  // a driver: dragged along its board and across the width, as in the side view (a compression driver on its horn
  // always here: the view's own boards leave it out, its horn being another shape from above than from the side)
  for (const d of design.drivers) {
    const spec = specOf(d.key);
    if (!spec || !d.mount || (!isCD(spec) && !mine(d))) continue;
    for (const s of flatDriverShapes(fv, d))
      if (
        s.c
          ? hyp(u - s.c[0], v - s.c[1]) <= s.R
          : u >= s.r[0] - tol && u <= s.r[2] + tol && v >= s.r[1] - tol && v <= s.r[3] + tol
      )
        return { drv: d };
  }
  return null;
}
// (a curved board and an air path bend or run in the side view's plane only: the cabinet is its side view run across
// the width. A box drawn here is its boards as this view sees them: those across the width boards of the model, those
// along the view's axis boards parallel to the side panels)
const SIDE_ONLY = ['arc', 'path'];
/** right-click a driver or port seen end-on: its menu, as in the side view (false: nothing there) */
function flatMenu(sx, sy) {
  const h = flatHit(sx, sy),
    tb = h && (h.tubeSel || h.tb);
  if (h && h.slat) return slatMenu(h.slat, sx, sy);
  return !!h && (h.drv ? partMenu('driver', h.drv, sx, sy) : !!tb && partMenu('tube', tb, sx, sy));
}
function flatDown(e, sx, sy) {
  const h = flatHit(sx, sy),
    [u, v] = s2w(sx, sy),
    fv = flatView();
  // Ctrl-click: in or out of the selection, the rest kept
  if (h && !RH() && (e.ctrlKey || e.metaKey) && tool === 'select') {
    const it = h.slat
      ? { t: 'slat', id: h.slat.id }
      : h.hole
        ? { t: 'hole', id: h.hole.h.id }
        : h.drv
          ? { t: 'driver', id: h.drv.id }
          : h.tubeSel || h.tb
            ? { t: 'tube', id: (h.tubeSel || h.tb).id }
            : null;
    if (it) return toggleSel(it);
  }
  // (the fiberglass tool fills where it is clicked, over a driver or a port drawn there too, as in the side view)
  if (tool === 'fiber') return flatFiber(fv, u, v);
  if (!h) {
    const F = faceAt(fv, u, v);
    if ((tool === 'driver' || tool === 'tube') && F) placeOnFace(tool, fv, F);
    else if (tool === 'hole' && F) addHole(F.p, F.f * hyp(F.p.x2 - F.p.x1, F.p.y2 - F.p.y1), F.z);
    else if (tool === 'hole') flash('Click a board seen face-on here, or in the side view.');
    else if (SIDE_ONLY.includes(tool)) flash('Side view only: the cabinet is its side view run across the width.');
    return;
  }
  flatDrag = { hit: h, u, v, moved: false };
  if (h.tubeSel) {
    // a round port seen end-on: picked, and dragged along its board and across the width
    sel = [{ t: 'tube', id: h.tubeSel.id }];
    flatDrag.zo = h.tubeSel.zo || 0;
    flatDrag.x0 = h.tubeSel.x;
    flatDrag.y0 = h.tubeSel.y;
    refreshSide();
  }
  if (h.slat) {
    sel = [{ t: 'slat', id: h.slat.id }];
    flatDrag.o = slatSnap(h.slat);
    refreshSide();
  }
  if (h.hole) {
    sel = [{ t: 'hole', id: h.hole.h.id }];
    flatDrag.pts0 = h.hole.h.pts.map((q) => [...q]);
    flatDrag.q0 = holeFace(fv, h.hole.p, u, v);
    refreshSide();
  }
  if (h.drv) {
    flatDrag.zo = h.drv.zo || 0;
    flatDrag.x0 = h.drv.x;
    flatDrag.y0 = h.drv.y;
    sel = [{ t: 'driver', id: h.drv.id }];
    refreshSide();
  }
  draw();
}
function flatMove(sx, sy) {
  if (!flatDrag) {
    const h = flatHit(sx, sy);
    holeHot = h && h.hole && h.hole.arc != null ? { id: h.hole.h.id, i: h.hole.arc } : null;
    cv.style.cursor = !h
      ? ''
      : h.tubeH
        ? flatTubeCursor(flatView(), h.tb, h.tubeH)
        : h.tubeSel
          ? 'move'
          : h.hole && (h.hole.k != null || h.hole.arc != null)
            ? 'crosshair'
            : 'move';
    draw();
    return;
  }
  const fv = flatView(),
    [u, v] = s2w(sx, sy),
    du = u - flatDrag.u,
    dv = v - flatDrag.v;
  if (!flatDrag.moved) {
    if (hyp(du, dv) * view.k < 3) return;
    flatDrag.moved = true;
    commit();
  }
  const h = flatDrag.hit,
    M = plane(fv).inv(du, dv); // the move in the model
  if (h.tubeH) flatTubeDrag(h.tb, h.tubeH, u, v);
  else if (h.tubeSel) {
    const tb = h.tubeSel,
      zo = tubeZClamp(tb, Math.round((flatDrag.zo + M.z) / snapStep()) * snapStep());
    if (zo) tb.zo = zo;
    else delete tb.zo;
    if (M.x || M.y) moveDriverTo(tb, flatDrag.x0 + M.x, flatDrag.y0 + M.y, true);
  } else if (h.hole) dragHole(h.hole, flatDrag, holeFace(fv, h.hole.p, u, v));
  else if (h.slat) moveSlat(h.slat, flatDrag.o, M.x, M.y, M.z);
  else if (h.drv) {
    // across the width (its offset from the middle, kept on the board), and along its board as in the side view
    const d = h.drv,
      R = driverDims(d.key).outer / 2,
      n = driverAcross({ ...d, zo: 0 }),
      half = Math.max(0, design.W / 2 - R - (Math.max(...n) - Math.min(...n)) / 2);
    d.zo = Math.max(-half, Math.min(half, roundStep(flatDrag.zo + M.z)));
    if (M.x || M.y) moveDriverTo(d, flatDrag.x0 + M.x, flatDrag.y0 + M.y, true);
  }
  liveChanged();
}
function flatUp() {
  const was = flatDrag;
  flatDrag = null;
  if (was && was.moved) changed();
  else draw();
}

// ---- the boards in a flat view. Every board runs the full width, so a view sees edge-on only the two side panels and
// the boards crossing it (upright ones from above or below, level ones from the front or back). Those are laid out as
// boards in the view's own plane (u across the screen, v up it), and the side view's own code edits them: an event in
// a flat view runs with `design` switched to them (VIEW), and what it did is written back to the model afterwards: a
// crossing board's move (along the view's axis), the side panels' (the width), and each view's round-overs and joint
// styles (design.views[x | y]: Top and Bottom share theirs, as do Front and Back). Saving, undo, redraws and the side
// panel wait until the model is back.
/** while a flat view draws: the drivers that hit something in the whole model (driverHits), by id */
var flatHitIds = null;
var VIEW = null; // while an event runs on the view's boards: {fv, model, vd, base, start, want}
var viewGest = null; // the boards and their starting state for the gesture under way
/** the plane the view's boards are laid out in: Back shares Front's, seen mirrored, so a corner's + / - side stays the
 *  same physical side (Top and Bottom are a half turn apart: the same sides already) */
// (function declarations, not consts: a 4-view layout restored at start draws its panes before this file has run)
function viewFrame(fv) {
  return plane(fv === 'Back' ? 'Front' : fv).uv;
}
/** is model board p seen edge-on in this view (it crosses it) */
function viewCrossing(fv, p) {
  return trueTo(p, plane(fv).cross);
}
/** is a driver or round port drawn on the view's own boards: its axis in the view's plane, on a board the view crosses
 *  (the others are seen end-on, or at an angle) */
function viewHolds(fv, o) {
  const p = o.mount && design.panels.find((q) => q.id === o.mount.pid);
  return (
    !!p && viewCrossing(fv, p) && Math.abs(plane(fv).cross === 'x' ? o.nx : o.ny) >= 0.5 * (Math.hypot(o.nx, o.ny) || 1)
  );
}
/** the middle of the cabinet the way view axis ax can't see (y from above, x from the front): where its flat view
 *  slices the angled side panels */
function viewHid(ax) {
  const s = sliceSet(ax),
    cb = cabBounds();
  return s != null ? s : cb ? (ax === 'x' ? (cb.y0 + cb.y1) / 2 : (cb.x0 + cb.x1) / 2) : 0;
}
// ---- the slice: where each 2-D view cuts the cabinet along the axis it looks down (the side view across the width,
// Top / Bottom up the height, Front / Back along the depth), set by the slider over its Slice button. Per viewport and
// view, not saved: unset, the middle, with every board shown.
var SLICE = {},
  SLICEDEF = {}, // (each drawing's default slice, set from its slider's right-click menu; none: the middle)
  SLICEW = {}, // (the slice's thickness: the share, 0..1, of the way from it to each end of the cabinet that it takes in;
  // what is within shows ghosted, drivers solid)
  SLICE_OFF = false; // (while the 3-D view reads the flat views: they are the middle)
/** the slice set for the drawing being drawn (its view's axis ax, when given, must be this view's), or null */
function sliceSet(ax) {
  if (SLICE_OFF) return null;
  const fv = flatView();
  if (ax && (!fv || plane(fv).cross !== ax)) return null;
  // (the drawing can be painted at start-up, before this part has run)
  const k = whereKey(),
    v = (SLICE || {})[k] ?? (SLICEDEF || {})[k];
  return v == null ? null : v;
}
/** the slider's range for the drawing being drawn: {lo, hi, mid} along its axis (mm; the side view's is across the
 *  straight model's width) */
function sliceRange() {
  const fv = flatView(),
    cb = cabBounds();
  if (!fv) return { lo: 0, hi: design.W, mid: design.W / 2 };
  if (!cb) return null;
  const k = plane(fv).cross === 'x' ? 'y' : 'x';
  return { lo: cb[k + '0'], hi: cb[k + '1'], mid: (cb[k + '0'] + cb[k + '1']) / 2 };
}
/** the slice's thickness for the drawing being drawn: {s, a0, a1} along its axis, the same share of the way from the
 *  slice to the near and the far end of the cabinet; or null */
function sliceBand() {
  if (SLICE_OFF) return null;
  const f = (SLICEW || {})[whereKey()] || 0;
  if (!(f > 0)) return null;
  const fv = flatView(),
    r = sliceRange(),
    s0 = sliceSet(fv ? plane(fv).cross : null);
  if (!r) return null;
  const s = s0 ?? r.mid;
  return { s, a0: s - f * (s - r.lo), a1: s + f * (r.hi - s) };
}
/** does this view's slice (with its thickness) take in lo..hi along its axis */
function inSlice(lo, hi) {
  const fv = flatView(),
    b = sliceBand(),
    s = sliceSet(fv ? plane(fv).cross : null) ?? (sliceRange() || {}).mid;
  return b ? hi >= b.a0 && lo <= b.a1 : s >= lo && s <= hi;
}
/** can board p be picked in the side view: only what the slice (with its thickness) takes in. (Flat views pick
 *  through their own code.) */
function pickable(p) {
  if (flatView() || p.arc) return true;
  if (cornerLike(p)) return false; // (no one place in the side view: picked in Front, Top or the Outliner)
  const [z0, z1] = zRange(p);
  return inSlice(z0, z1);
}
/** is board p turned across the width (p.tw) and stopped short of a side panel: a corner port's board, a slanted
 *  brace. It has no one place in the side view (its line there is where it would be at the middle of its own span):
 *  the side view shows only where the slice cuts it (the true section), not that line */
function cornerLike(p) {
  const [z0, z1] = zRange(p);
  return !p.arc && !!p.tw && (z0 > 0.5 || z1 < design.W - 0.5);
}
/** can round port tb be picked in the side view: one of its tubes across the width is in the slice */
function tubePickable(tb) {
  if (flatView()) return true;
  const R = tubeGeom(tb).R;
  return tubeAcross(tb).some((c) => inSlice(c - R, c + R));
}
/** can slat s be picked in the side view: where the slice (with its thickness) takes it in */
function slatPickable(s) {
  const T = (s.t || design.t) / 2;
  return !!flatView() || inSlice(s.z - T, s.z + T);
}
/** is board p cut by this view's slice (always, with none set): a flat view's crossing board where its height or depth
 *  takes in the slice; in the side view, a board across the width there (p.zr) */
function atSlice(p) {
  const fv = flatView(),
    s = sliceSet(fv ? plane(fv).cross : null);
  if (s == null) return true;
  if (!fv) {
    const [z0, z1] = zRange(p);
    return s >= z0 - 0.5 && s <= z1 + 0.5;
  }
  const h = plane(fv).cross === 'x' ? 'y' : 'x',
    t = (p.t || design.t) / 2 + 0.5;
  return s >= Math.min(p[h + 1], p[h + 2]) - t && s <= Math.max(p[h + 1], p[h + 2]) + t;
}
/** side-view point a along view axis ax, at the view's slice */
function viewXY(ax, a) {
  return ax === 'x' ? [a, viewHid(ax)] : [viewHid(ax), a];
}
/** a crossing board's place along view axis ax at z across (turned: p.tw) */
function crossA(p, ax, z) {
  if (!p.tw) return p[ax + 1];
  const f = bFrame(p);
  return p[ax + 1] + (ax === 'x' ? f.nx : f.ny) * p.tw * (z - f.zc);
}
/** a point of a flat view's board id ({a, z}, as it is) in the straight model (z 0..W, a as if not turned) */
function viewStraight(fv, id, m) {
  const ax = plane(fv).cross,
    p = id > 0 && design.panels.find((q) => q.id === id),
    a = p && p.tw ? m.a - (crossA(p, ax, m.z) - p[ax + 1]) : m.a;
  return { a, z: untaperZ(...viewXY(ax, m.a), m.z) };
}
/** the view's boards: the side panels (ids -1 and -2) and the crossing boards (their model ids), centre-lines to the
 *  side panels' centre-lines, as a design the side view's code can run on */
function viewDesign(fv) {
  const F = viewFrame(fv),
    ax = plane(fv).cross,
    cb = cabBounds(),
    t = design.t,
    W = design.W,
    st = (design.views || {})[ax] || {},
    bev = st.bev || {},
    pt = (a, z) => (ax === 'x' ? F(a, 0, z) : F(0, a, z)),
    // an end with a round-over runs on to the outside face (the joint then butts the other board onto it): r0, r1 how
    // far, along the board, past end 1 and end 2
    board = (id, a0, z0, a1, z1, th, name, r0 = 0, r1 = 0) => {
      const b = bev[id] || {},
        on = (e) => !!((b[e + '+'] && b[e + '+'].mm) || (b[e + '-'] && b[e + '-'].mm)),
        L = Math.hypot(a1 - a0, z1 - z0) || 1,
        da = (a1 - a0) / L,
        dz = (z1 - z0) / L,
        e0 = on(1) ? r0 : 0,
        e1 = on(2) ? r1 : 0;
      [a0, z0, a1, z1] = [a0 - da * e0, z0 - dz * e0, a1 + da * e1, z1 + dz * e1];
      const A = pt(a0, z0),
        B = pt(a1, z1);
      return {
        id,
        x1: A[0],
        y1: A[1],
        x2: B[0],
        y2: B[1],
        t: th,
        ...(name ? { name } : {}),
        ...(bev[id] ? { bev: JSON.parse(JSON.stringify(bev[id])) } : {}),
      };
    },
    panels = [];
  if (cb) {
    // the side panels end on the centre-lines of the outermost crossing boards (so they meet them in a joint), or
    // half a board in from the outline where there is none
    const crossing = design.panels.filter((p) => viewCrossing(fv, p)),
      cross = crossing.map((p) => p[ax + 1]),
      e0 = (ax === 'x' ? cb.x0 : cb.y0) + t / 2,
      e1 = (ax === 'x' ? cb.x1 : cb.y1) - t / 2,
      lo = Math.min(...cross),
      hi = Math.max(...cross),
      pLo = crossing.find((p) => p[ax + 1] === lo),
      pHi = crossing.find((p) => p[ax + 1] === hi),
      on0 = cross.length && lo - e0 < 2 * t,
      on1 = cross.length && e1 - hi < 2 * t,
      a0 = on0 ? lo : e0,
      a1 = on1 ? hi : e1,
      half = (a) => (crossing.find((p) => p[ax + 1] === a) || {}).t / 2 || t / 2, // (that board's half thickness)
      r0 = on0 ? half(lo) : 0,
      r1 = on1 ? half(hi) : 0;
    // (each along its angle, its ends where the outermost boards are at its z)
    const zS = (k, a) => HG.sideZ(design, k, ...viewXY(ax, a)) + (k ? t / 2 : -t / 2),
      endA = (k, a, p) => (p ? crossA(p, ax, zS(k, crossA(p, ax, zS(k, a)))) : a),
      side = (k, id, name) => {
        // (each end carried on past the boards as far as it was pulled: design.sideExt[ax + id] = [low end, high end])
        const E = ((design.sideExt || {})[ax + id] || [0, 0]).map((v) => +v || 0),
          b0 = endA(k, a0, on0 && pLo) - E[0],
          b1 = endA(k, a1, on1 && pHi) + E[1];
        return board(id, b0, zS(k, b0), b1, zS(k, b1), t, name, r0, r1);
      };
    panels.push(side(0, -1, 'Side 1'), side(1, -2, 'Side 2'));
    // (_h0.._h1: where each runs the way the view can't see, so a driver at another height or depth doesn't collide)
    const hid = ax === 'x' ? 'y' : 'x';
    // (only those the slice cuts: the others are drawn faintly, as seen beyond it)
    for (const p of crossing.filter(atSlice)) {
      // (from side panel to side panel, turned when it is)
      // (an end stopped short of its side panel ends where it does: p.zr)
      const [n0, n1] = zRange(p),
        xy = viewXY(ax, p[ax + 1]),
        f0 = n0 < 0.5,
        f1 = n1 > W - 0.5,
        z0 = f0 ? HG.sideZ(design, 0, ...xy) - t / 2 : taperZ(...xy, n0),
        z1 = f1 ? HG.sideZ(design, 1, ...xy) + t / 2 : taperZ(...xy, n1);
      panels.push({
        ...board(p.id, crossA(p, ax, z0), z0, crossA(p, ax, z1), z1, p.t || t, p.name, f0 ? t / 2 : 0, f1 ? t / 2 : 0),
        ...(p.fabric ? { fabric: true } : {}),
        ...(p.dbl != null ? { dbl: p.dbl } : {}), // (a double baffle: its glue line drawn here too)
        _h0: Math.min(p[hid + 1], p[hid + 2]),
        _h1: Math.max(p[hid + 1], p[hid + 2]),
      });
    }
    // sloped boards the slice crosses: where they cross it, as thick as the cut through them is there, so they take a
    // joint like any other (_sloped: moved or turned here they don't follow; only their joints are this view's)
    {
      const sv = (flatView() === fv ? sliceSet(ax) : null) ?? (cb[hid + '0'] + cb[hid + '1']) / 2; // (else the middle)
      for (const p of design.panels) {
        if (p.arc || viewCrossing(fv, p) || p.fabric || sv == null) continue;
        const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
          dh = (p[hid + 2] - p[hid + 1]) / L,
          da = (p[ax + 2] - p[ax + 1]) / L;
        // (steep enough to stand across the view: more up than along, and the slice within its run)
        if (Math.abs(dh) < 0.7 || Math.abs(da) < 1e-3) continue;
        const lo = Math.min(p[hid + 1], p[hid + 2]),
          hi = Math.max(p[hid + 1], p[hid + 2]);
        if (sv < lo || sv > hi) continue;
        const a = p[ax + 1] + ((sv - p[hid + 1]) / (p[hid + 2] - p[hid + 1])) * (p[ax + 2] - p[ax + 1]),
          [n0, n1] = zRange(p),
          xy = viewXY(ax, a),
          f0 = n0 < 0.5,
          f1 = n1 > W - 0.5,
          z0 = f0 ? HG.sideZ(design, 0, ...xy) - t / 2 : taperZ(...xy, n0),
          z1 = f1 ? HG.sideZ(design, 1, ...xy) + t / 2 : taperZ(...xy, n1);
        panels.push({
          ...board(p.id, a, z0, a, z1, (p.t || t) / Math.abs(dh), p.name, f0 ? t / 2 : 0, f1 ? t / 2 : 0),
          _sloped: true,
          _h0: lo,
          _h1: hi,
        });
      }
    }
  }
  // the drivers and round ports whose axis lies in this view's plane, on boards it has (one per copy across the
  // width), the see-through walls across it and the boards' linings: in the view's plane, for the side view's own
  // drawing (their holes, flares and rebates are cut by it too)
  // (each copy across the width is one of its own: the first keeps the model's id, copy k has id + k/100; its mount is
  // on the view's board, as the side view's code expects)
  const T = shaped3d() ? tiltField() : new Map(),
    place = (o, zs) =>
      zs.map((z, k) => {
        const [x, y] = F(...warp3(T, o.x, o.y, z, o.mount.pid)),
          q = panels.find((r) => r.id === o.mount.pid),
          // (its axis square to the board as the view draws it, when that is turned)
          qL = hyp(q.x2 - q.x1, q.y2 - q.y1) || 1,
          nF = F(o.nx, o.ny, 0),
          tw = (design.panels.find((r) => r.id === o.mount.pid) || {}).tw,
          sq = Math.sign(-(q.y2 - q.y1) * nF[0] + (q.x2 - q.x1) * nF[1]) || 1,
          [nx, ny] = tw ? [(-(q.y2 - q.y1) / qL) * sq, ((q.x2 - q.x1) / qL) * sq] : nF,
          L2 = (q.x2 - q.x1) ** 2 + (q.y2 - q.y1) ** 2 || 1,
          f = clamp(((x - q.x1) * (q.x2 - q.x1) + (y - q.y1) * (q.y2 - q.y1)) / L2, 0, 1),
          side = Math.sign(-(q.y2 - q.y1) * nx + (q.x2 - q.x1) * ny) || 1;
        return {
          ...JSON.parse(JSON.stringify(o)),
          id: k ? o.id + k / 100 : o.id,
          x,
          y,
          nx,
          ny,
          n: 1,
          zo: 0,
          mount: { pid: q.id, f, side },
          _h: ax === 'x' ? o.y : o.x, // (where it is the way the view can't see, and its reach that way)
          _hr: (o.key ? driverDims(o.key).outer : (o.d || 100) + 2 * TUBE_WALL) / 2,
        };
      }),
    aDir = F(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, 0);
  return {
    ...design,
    mirror: fv === 'Back' ? !design.mirror : design.mirror,
    panels,
    joints: JSON.parse(JSON.stringify(st.joints || {})),
    arcs: [],
    paths: [],
    drivers: design.drivers
      .filter((d) => !isCD(specOf(d.key)) && viewHolds(fv, d) && panels.some((q) => q.id === d.mount.pid))
      .flatMap((d) => place(d, driverAcross(d))),
    tubes: (design.tubes || [])
      .filter((tb) => viewHolds(fv, tb) && panels.some((q) => q.id === tb.mount.pid))
      .flatMap((tb) => place(tb, tubeAcross(tb))),
    boundaries: design.boundaries
      .filter((b) => Math.abs(b[ax + 1] - b[ax + 2]) < 0.5)
      .map((b) => {
        const A = pt(b[ax + 1], HG.sideZ(design, 0, ...viewXY(ax, b[ax + 1]))),
          B = pt(b[ax + 1], HG.sideZ(design, 1, ...viewXY(ax, b[ax + 1])));
        return { ...b, x1: A[0], y1: A[1], x2: B[0], y2: B[1] };
      }),
    fills: [],
    linings: (design.linings || []).flatMap((ln) => {
      // (its run along the view's board, a0..a1 from that board's first end, where the view's slice cuts it)
      const q = panels.find((r) => r.id === ln.pid);
      if (!q) return [];
      const qL = hyp(q.x2 - q.x1, q.y2 - q.y1) || 1,
        along = (P) => ((P[0] - q.x1) * (q.x2 - q.x1) + (P[1] - q.y1) * (q.y2 - q.y1)) / qL,
        sv = viewHid(ax),
        span = (u0, u1) => (u0 <= u1 ? [u0, u1] : [u1, u0]);
      if (ln.pid < 0) {
        // a side panel's: its rectangle's run along the view's axis, where the slice crosses it, on the inside face
        const r = linRect(ln),
          k = ln.pid === -1 ? 0 : 1;
        if (!r) return [];
        const [h0, h1] = ax === 'x' ? [r.y0, r.y1] : [r.x0, r.x1],
          [c0, c1] = ax === 'x' ? [r.x0, r.x1] : [r.y0, r.y1];
        if (sv < h0 - 0.5 || sv > h1 + 0.5) return [];
        const at = (a) => along(pt(a, HG.sideZ(design, k, ...viewXY(ax, a)))),
          n = [-(q.y2 - q.y1), q.x2 - q.x1],
          inward = F(0, 0, k ? -1 : 1),
          [a0, a1] = span(at(c0), at(c1));
        return [{ ...ln, a0, a1, side: Math.sign(n[0] * inward[0] + n[1] * inward[1]) || 1 }];
      }
      // a board's: the same face (its side flips where the view's board runs the other way round), across the
      // width as far as it reaches (z0..z1 of the straight model), if the slice cuts it along its own board
      const p = design.panels.find((r) => r.id === ln.pid);
      if (!p) return [];
      const xy = viewXY(ax, p[ax + 1]),
        pL = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        sAt = ((xy[0] - p.x1) * (p.x2 - p.x1) + (xy[1] - p.y1) * (p.y2 - p.y1)) / pL,
        [s0, s1] = linSpan(ln, p);
      if (sAt < s0 - 0.5 || sAt > s1 + 0.5) return [];
      const zA = taperZ(...xy, ln.z0 != null ? ln.z0 : 0),
        zB = taperZ(...xy, ln.z1 != null ? ln.z1 : W),
        [a0, a1] = span(along(pt(crossA(p, ax, zA), zA)), along(pt(crossA(p, ax, zB), zB))),
        nA = ax === 'x' ? -(p.y2 - p.y1) : p.x2 - p.x1,
        qA = -(q.y2 - q.y1) * aDir[0] + (q.x2 - q.x1) * aDir[1];
      return [{ ...ln, a0, a1, side: ln.side * Math.sign(nA * qA || 1) }];
    }),
    autoPaths: false,
  };
}
/** the acoustic panels (linings) moved, pulled or carried to another board in a flat view, written back to the
 *  model: on a board, across the width (z0..z1 of the straight model); on a side panel, its rectangle along the
 *  view's axis. Only those the gesture changed */
function viewLiningsBack(g, ax) {
  const W = design.W;
  for (const ql of g.vd.linings || []) {
    const ln = (design.linings || []).find((q) => q.id === ql.id),
      o = g.lin0 && g.lin0.get(ql.id);
    if (!ln || !o) continue;
    if (o.pid === ql.pid && o.side === ql.side && Math.abs(o.a0 - ql.a0) < 0.01 && Math.abs(o.a1 - ql.a1) < 0.01)
      continue;
    const q = g.vd.panels.find((r) => r.id === ql.pid);
    if (!q) continue;
    const qL = hyp(q.x2 - q.x1, q.y2 - q.y1) || 1,
      at = (a) => viewInv(g.fv, q.x1 + ((q.x2 - q.x1) * a) / qL, q.y1 + ((q.y2 - q.y1) * a) / qL),
      m0 = at(Math.min(ql.a0, ql.a1)),
      m1 = at(Math.max(ql.a0, ql.a1)),
      moved = o.pid !== ql.pid;
    if (ql.pid < 0) {
      // on a side panel: its run along the view's axis
      if (moved) for (const k of ['a0', 'a1', 'z0', 'z1']) delete ln[k];
      ln.pid = ql.pid;
      ln.side = 1;
      const [lo, hi] = [Math.min(m0.a, m1.a), Math.max(m0.a, m1.a)].map(r1);
      if (ax === 'x') Object.assign(ln, { x0: lo, x1: hi });
      else Object.assign(ln, { y0: lo, y1: hi });
      continue;
    }
    const p = design.panels.find((r) => r.id === ql.pid);
    if (!p) continue;
    if (moved) for (const k of ['a0', 'a1', 'x0', 'x1', 'y0', 'y1']) delete ln[k];
    // (the same face: the view's board may run the other way round)
    const nA = ax === 'x' ? -(p.y2 - p.y1) : p.x2 - p.x1,
      aDir = viewFrame(g.fv)(ax === 'x' ? 1 : 0, ax === 'y' ? 1 : 0, 0),
      qA = -(q.y2 - q.y1) * aDir[0] + (q.x2 - q.x1) * aDir[1];
    ln.pid = ql.pid;
    ln.side = ql.side * Math.sign(nA * qA || 1);
    const z = [m0, m1].map((m) => clamp(untaperZ(...viewXY(ax, m.a), m.z), 0, W)).sort((a, b) => a - b);
    if (z[0] < 0.5 && z[1] > W - 0.5) {
      delete ln.z0;
      delete ln.z1;
    } else Object.assign(ln, { z0: r1(z[0]), z1: r1(z[1]) });
  }
}
/** a point of the view's plane back in the model: a along the view's axis, z across the width */
function viewInv(fv, u, v) {
  return fv === 'Bottom' ? { a: -v, z: -u } : { a: v, z: u };
}
/** the same for a point of the flat view as drawn outside its boards (plane(fv): the Back view runs -z across) */
function flatInv(fv, u, v) {
  return fv === 'Back' ? { a: v, z: -u } : viewInv(fv, u, v);
}
/** a gesture's starting state: the view's boards, the model's width, each crossing board's position and the model
 *  board ends joined to it (they follow its move, as the side view's joints do) */
function viewStart(fv) {
  repivotTaper(); // (an older cabinet's angles about its middle: about its driver now, the shape unchanged)
  const vd = viewDesign(fv),
    ax = plane(fv).cross,
    base = new Map(vd.panels.map((q) => [q.id, { ...q }])),
    pos = new Map(),
    follow = new Map(),
    other = ax === 'x' ? 'y' : 'x';
  for (const p of design.panels) {
    if (!viewCrossing(fv, p)) continue;
    pos.set(p.id, [p[ax + 1], p[ax + 2]]);
    const span = [Math.min(p[other + 1], p[other + 2]), Math.max(p[other + 1], p[other + 2])],
      reach = (p.t || design.t) / 2 + design.t + 1,
      ends = [];
    for (const o of design.panels) {
      if (o === p || o.arc) continue;
      for (const e2 of [1, 2])
        if (
          Math.abs(o[ax + e2] - p[ax + 1]) <= reach &&
          o[other + e2] >= span[0] - design.t - 1 &&
          o[other + e2] <= span[1] + design.t + 1
        )
          ends.push([o.id, ax + e2, o[ax + e2]]);
    }
    follow.set(p.id, ends);
  }
  const snap = (arr) => new Map((arr || []).map((q) => [q.id, JSON.parse(JSON.stringify(q))]));
  return {
    fv,
    vd,
    base,
    W: design.W,
    pos,
    follow,
    d0: snap(vd.drivers),
    t0: snap(vd.tubes),
    b0: snap(vd.boundaries),
    m0: { drivers: snap(design.drivers), tubes: snap(design.tubes) }, // (the model's own, as the gesture began)
    tp0: design.taper ? JSON.parse(JSON.stringify(design.taper)) : null, // (the side panels' angles)
    ext0: JSON.parse(JSON.stringify(design.sideExt || {})), // (how far the side panels' ends run past the boards)
    tw0: new Map(design.panels.map((p) => [p.id, p.tw || 0])), // (the boards' turns)
    lin0: new Map((vd.linings || []).map((q) => [q.id, { ...q }])), // (the acoustic panels as the view showed them)
    made: new Map(), // (what this gesture has already added to the model: written back once)
  };
}
/** the view's boards written back to the model (`design`): moves, the width, round-overs and joint styles */
function viewWriteBack(g) {
  const ax = plane(g.fv).cross,
    st = { bev: {}, joints: JSON.parse(JSON.stringify(g.vd.joints || {})) },
    mid = (r) => viewInv(g.fv, (r.x1 + r.x2) / 2, (r.y1 + r.y2) / 2);
  // a board's line in the view: {m: its a per mm of z, at(z): its a there}
  const line = (r) => {
      const A = viewInv(g.fv, r.x1, r.y1),
        B = viewInv(g.fv, r.x2, r.y2),
        dz = B.z - A.z;
      return Math.abs(dz) > 1e-6
        ? { m: (B.a - A.a) / dz, at: (z) => A.a + ((B.a - A.a) * (z - A.z)) / dz }
        : { m: 0, at: () => (A.a + B.a) / 2 };
    },
    // the same for a side panel: z per mm of a, and z at a
    sline = (r) => {
      const A = viewInv(g.fv, r.x1, r.y1),
        B = viewInv(g.fv, r.x2, r.y2),
        da = B.a - A.a || 1e-9;
      return { m: (B.z - A.z) / da, at: (a) => A.z + ((B.z - A.z) * (a - A.a)) / da };
    },
    tp = g.tp0 || {},
    piv = tp.x != null ? tp[ax] : taperPivot()[ax];
  let dW = 0;
  design.taper = g.tp0 ? JSON.parse(JSON.stringify(g.tp0)) : undefined;
  // (the side panels' pulls as the gesture began: set again below only by a pull)
  if (Object.keys(g.ext0 || {}).length) design.sideExt = JSON.parse(JSON.stringify(g.ext0));
  else delete design.sideExt;
  // (how far the boards reach along the side panels, before and now: a side panel's end that only moved with a board
  // it is joined to, a front or back board dragged, is not pulled past the boards)
  const aSpan = (list) => {
      let lo = Infinity,
        hi = -Infinity;
      for (const b of list)
        for (const [x, y] of [
          [b.x1, b.y1],
          [b.x2, b.y2],
        ]) {
          const a = viewInv(g.fv, x, y).a;
          lo = Math.min(lo, a);
          hi = Math.max(hi, a);
        }
      return lo <= hi ? [lo, hi] : null;
    },
    bWas = aSpan([...g.base.values()].filter((q) => q.id > 0)),
    bNow = aSpan(g.vd.panels.filter((q) => q.id > 0 && g.base.has(q.id))),
    bMove = bWas && bNow ? [bWas[0] - bNow[0], bNow[1] - bWas[1]] : [0, 0];
  for (const q of g.vd.panels) {
    if (q.bev && Object.keys(q.bev).length) st.bev[q.id] = JSON.parse(JSON.stringify(q.bev));
    const o = g.base.get(q.id);
    if (!o) continue;
    if (q.id < 0) {
      // a side panel moved: the width (each side panel carries its own share of the change), and turned: its angle
      const k = q.id === -2 ? 1 : 0,
        L1 = sline(q),
        L0 = sline(o);
      dW += (L1.at(piv) - L0.at(piv)) * (k ? 1 : -1);
      // an end pulled along the side panel: it runs that much further past the boards (or less, back to them). Not
      // while it is being angled: its ends slide along it then, and that isn't a pull
      if (Math.abs(L1.m - L0.m) <= 1e-3) {
        const ends = (b) => [viewInv(g.fv, b.x1, b.y1).a, viewInv(g.fv, b.x2, b.y2).a],
          across = (b) => [viewInv(g.fv, b.x1, b.y1).z, viewInv(g.fv, b.x2, b.y2).z],
          n = ends(q),
          m = ends(o),
          dLo = Math.min(...m) - Math.min(...n) - bMove[0],
          dHi = Math.max(...n) - Math.max(...m) - bMove[1],
          // (only a pull mostly along the panel, of a grid step or more: an end dragged sideways to angle the panel
          // drifts a little along it too, and that isn't a pull)
          dz = Math.max(...across(q).map((z, i) => Math.abs(z - across(o)[i]))),
          step = Math.max(1, gridStep() * 0.9);
        if ((Math.abs(dLo) >= step || Math.abs(dHi) >= step) && Math.max(Math.abs(dLo), Math.abs(dHi)) > dz) {
          const key = ax + q.id,
            E0 = (g.ext0 || {})[key] || [0, 0],
            E = [Math.max(0, r1(E0[0] + dLo)), Math.max(0, r1(E0[1] + dHi))];
          design.sideExt = { ...(design.sideExt || {}) };
          design.sideExtV = 1; // (a pull made on purpose: dropSlipPulls leaves it)
          if (E[0] || E[1]) design.sideExt[key] = E;
          else delete design.sideExt[key];
          if (!Object.keys(design.sideExt).length) delete design.sideExt;
        }
      }
      if (Math.abs(L1.m - L0.m) > 1e-3) {
        const g0 = ((g.tp0 && g.tp0.s && g.tp0.s[k]) || [0, 0])[ax === 'x' ? 0 : 1];
        setSideSlope(k, ax, g0 + L1.m - L0.m);
      }
    } else {
      // a crossing board moved along the view's axis (where it crosses the middle), and the model board ends joined
      // to it with it; turned across the width: its tw
      const p = design.panels.find((r) => r.id === q.id),
        s = g.pos.get(q.id);
      if (p && q._sloped) {
        // a sloped board, seen where it crosses the slice: moved along the view's axis, the whole board moves that
        // far (its slope kept)
        const mid = (b) => viewInv(g.fv, (b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2).a,
          da = r1(mid(q) - mid(o));
        if (Math.abs(da) > 0.01) {
          p[ax + 1] = r1(p[ax + 1] + da);
          p[ax + 2] = r1(p[ax + 2] + da);
        }
        continue;
      }
      if (!p || !s) continue;
      const f = bFrame(p),
        L1 = line(q),
        L0 = line(o),
        da = L1.at(f.zc) - L0.at(f.zc),
        nA = ax === 'x' ? f.nx : f.ny;
      if (Math.abs(L1.m - L0.m) > 1e-3 && Math.abs(nA) > 0.5) {
        const tw = clamp((g.tw0.get(p.id) || 0) + (L1.m - L0.m) / nA, -1, 1);
        if (Math.abs(tw) < 0.0087)
          delete p.tw; // (under half a degree: square, as a nudge of the hand leaves it)
        else p.tw = tw;
      } else if (g.tw0.get(p.id)) p.tw = g.tw0.get(p.id);
      else delete p.tw;
      p[ax + 1] = s[0] + da;
      p[ax + 2] = s[1] + da;
      for (const [id, k, v0] of g.follow.get(q.id) || []) {
        const o2 = design.panels.find((r) => r.id === id);
        if (o2) o2[k] = v0 + da;
      }
    }
  }
  {
    const r = widthRange();
    if (Math.abs(dW) > 0.01) design.W = clamp(g.W + dW, r.min, r.max);
  }
  // how far across each crossing board runs (with the width as it now is): an end pulled in from its side panel stops
  // there (p.zr); one at a side panel (within half a board of its view board) runs to it
  for (const q of g.vd.panels) {
    const p = q.id > 0 && !q._sloped && g.base.has(q.id) && design.panels.find((r) => r.id === q.id);
    if (!p) continue;
    const sides = [-1, -2]
        .map((id) => g.vd.panels.find((r) => r.id === id))
        .filter(Boolean)
        .map(sline),
      ends = [viewInv(g.fv, q.x1, q.y1), viewInv(g.fv, q.x2, q.y2)],
      W = design.W,
      zn = ends.map((m, i) =>
        sides.some((L) => Math.abs(m.z - L.at(m.a)) <= design.t / 2 + 1)
          ? m.z < ends[1 - i].z
            ? 0
            : W
          : untaperZ(...viewXY(ax, m.a), m.z),
      ),
      z0 = Math.min(...zn),
      z1 = Math.max(...zn),
      a0 = z0 < 1 ? 0 : clamp(r1(z0), 0, W),
      a1 = z1 > W - 1 ? W : clamp(r1(z1), 0, W);
    if (a0 <= 0 && a1 >= W) delete p.zr;
    else if (a1 - a0 >= 1) p.zr = [a0, a1];
  }
  viewLiningsBack(g, ax);
  design.views = { ...(design.views || {}), [ax]: st };
  // a crossing board deleted here goes from the model too (the side panels stay)
  const gone = [...g.base.keys()].filter((id) => id > 0 && !g.vd.panels.some((q) => q.id === id));
  if (gone.length) design.panels = design.panels.filter((p) => !gone.includes(p.id));
  // see-through walls across the view: moved along its axis, or deleted
  for (const [id, b0] of g.b0) {
    const b = g.vd.boundaries.find((q) => q.id === id),
      mb = design.boundaries.find((q) => q.id === id);
    if (!mb) continue;
    if (!b) design.boundaries = design.boundaries.filter((q) => q !== mb);
    else {
      const da = mid(b).a - mid(b0).a;
      if (Math.abs(da) > 0.01) {
        mb[ax + 1] += da;
        mb[ax + 2] += da;
      }
    }
  }
  viewPartsBack(g, ax);
  // a board drawn here (Board or See-through wall tool), or duplicated: across the width it is a board of the model
  // there (a shelf from the front, an upright from above), reaching across the inside the way this view can't see;
  // any other way it can't be one. Where one is already, it goes 50 mm further along.
  // (a box drawn where there is no cabinet yet: the whole cabinet)
  if (g.box && !g.made.has('box') && !cabBounds()) viewFirstBox(g, ax);
  for (const q of g.vd.panels) {
    if (q.id < 0 || g.base.has(q.id) || g.made.has('panel' + q.id)) continue;
    let A = viewInv(g.fv, q.x1, q.y1),
      B = viewInv(g.fv, q.x2, q.y2);
    if (Math.abs(B.a - A.a) > Math.abs(B.z - A.z)) {
      // along the view's axis: a slat, parallel to the side panels (once)
      if (!g.made.has('slat' + q.id)) g.made.set('slat' + q.id, addSlat(ax, A, B).id);
      continue;
    }
    const other = ax === 'x' ? 'y' : 'x',
      t = design.t,
      first = !cabBounds(),
      drawn = hyp(B.a - A.a, B.z - A.z);
    if (first) {
      // the cabinet's first board: the cabinet is as wide as it was drawn (its width starts where the board does)
      const z0 = Math.min(A.z, B.z);
      design.W = Math.max(r1(Math.abs(B.z - A.z)), 2 * t);
      A = { a: A.a, z: A.z - z0 };
      B = { a: B.a, z: B.z - z0 };
      viewShift(g.fv, -z0);
      fitOthers();
    }
    // (its place is where the drawn line crosses the middle of the width, as a turned board's is: a short brace
    // drawn near a side panel, turned, would otherwise land its turn's distance off)
    // (the middle of the width, or for a board stopped short of a side panel the middle of its own span: bFrame)
    const Wd = design.W,
      zLo = Math.min(A.z, B.z) < 1 ? 0 : clamp(Math.min(A.z, B.z), 0, Wd),
      zHi = Math.max(A.z, B.z) > Wd - 1 ? Wd : clamp(Math.max(A.z, B.z), 0, Wd),
      zMid = (zLo + zHi) / 2,
      mDrawn = (B.a - A.a) / (B.z - A.z || 1e-9);
    let a = r1(Math.abs(mDrawn) > 0.005 ? A.a + mDrawn * (zMid - A.z) : (A.a + B.a) / 2);
    while (design.panels.some((p) => viewCrossing(g.fv, p) && Math.abs(p[ax + 1] - a) < t)) a = r1(a + 50);
    // the boards it meets: those across the other way whose span takes in a; else the cabinet's inside
    const at = design.panels
        .filter(
          (p) =>
            viewCrossing(ax === 'x' ? 'Front' : 'Top', p) &&
            Math.min(p[ax + 1], p[ax + 2]) - t / 2 <= a &&
            Math.max(p[ax + 1], p[ax + 2]) + t / 2 >= a,
        )
        .map((p) => p[other + 1]),
      // (no cabinet yet: as far the way this view can't see as it is long; no boards the other way: as far as the
      // boards that are here reach)
      cb = cabBounds() || unseenSpan(other, drawn),
      open = !design.panels.some((p) => viewCrossing(ax === 'x' ? 'Front' : 'Top', p)),
      lo = at.length > 1 ? Math.min(...at) : cb[other + '0'] + (open ? 0 : t / 2),
      hi = at.length > 1 ? Math.max(...at) : cb[other + '1'] - (open ? 0 : t / 2),
      np = {
        id: nid(),
        [ax + 1]: a,
        [ax + 2]: a,
        [other + 1]: r1(lo),
        [other + 2]: r1(hi),
        ...(q.fabric ? { fabric: true } : {}),
      };
    if (hi - lo < t) continue;
    {
      // (turned as drawn)
      const f = bFrame(np),
        m = (B.a - A.a) / (B.z - A.z || 1e-9),
        nA = ax === 'x' ? f.nx : f.ny;
      if (Math.abs(m) > 0.005) np.tw = clamp(m / nA, -1, 1);
    }
    {
      // (as wide as drawn: an end short of its side panel stops there, p.zr)
      const W = design.W,
        zn = [A, B].map((m) => untaperZ(...viewXY(ax, m.a), m.z)),
        z0 = Math.min(...zn),
        z1 = Math.max(...zn);
      if (z0 >= 1 || z1 <= W - 1) np.zr = [z0 < 1 ? 0 : clamp(r1(z0), 0, W), z1 > W - 1 ? W : clamp(r1(z1), 0, W)];
    }
    design.panels.push(np);
    g.made.set('panel' + q.id, np.id);
    sel = [{ t: 'panel', id: np.id }];
  }
}
/** how far a first board or box runs the way a flat view can't see, when no cabinet says: as far as it is long there
 *  (len), up from the floor or about the middle of the depth: {x0, x1} or {y0, y1} */
function unseenSpan(other, len) {
  return other === 'y' ? { y0: 0, y1: r1(len) } : { x0: r1(-len / 2), x1: r1(len / 2) };
}
/** keep what was drawn in a flat view under the pointer when the model moves dz across the width (from below and
 *  from the back the width runs the other way across the screen) */
function viewShift(fv, dz) {
  view.tx -= MX() * (fv === 'Bottom' || fv === 'Back' ? -1 : 1) * dz * view.k;
}
/** a cabinet's first boards, drawn in one view: the other views frame them (once this event is over) */
function fitOthers() {
  const here = PANE || VP_MAIN;
  setTimeout(() => {
    for (const v of ALL_VPS) {
      if (v === here || !v.el.classList.contains('show')) continue;
      if (is3d(v)) v.fresh = true;
      else if (v === VP_MAIN) fit();
      else withPane(v, () => fit());
    }
    draw();
  }, 0);
}
/** the first box of an empty cabinet, drawn in a flat view (g.box: its outline on the view's boards): the whole
 *  cabinet. The outline is its outside across the width and along the view's axis; the way this view can't see it
 *  is as long as along the axis (square from the side: sized in another view, or by Outside height / depth) */
function viewFirstBox(g, ax) {
  const b = g.box,
    t = design.t,
    h = t / 2,
    A = viewInv(g.fv, b.x0, b.y0),
    B = viewInv(g.fv, b.x1, b.y1),
    a0 = r1(Math.min(A.a, B.a)),
    a1 = r1(Math.max(A.a, B.a)),
    z0 = Math.min(A.z, B.z),
    z1 = Math.max(A.z, B.z),
    u = unseenSpan(ax === 'x' ? 'y' : 'x', a1 - a0),
    [x0, y0, x1, y1] = ax === 'x' ? [a0, u.y0, a1, u.y1] : [u.x0, a0, u.x1, a1];
  g.made.set('box', 1);
  for (const id of b.ids) {
    g.made.set('panel' + id, 0); // (the view's four boards: the cabinet's own below, not boards and slats)
    g.made.set('slat' + id, 0);
  }
  design.W = r1(z1 - z0 - 2 * t);
  delete design.taper;
  delete design.sideExt;
  design.views = {}; // (the view's own boards' joints: the box's below)
  const ids = [
    [x0, y0 + h, x1, y0 + h],
    [x0, y1 - h, x1, y1 - h],
    [x0 + h, y0 + t, x0 + h, y1 - t],
    [x1 - h, y0 + t, x1 - h, y1 - t],
  ].map(([c, d, e, f]) => {
    const id = nid();
    design.panels.push({ id, x1: c, y1: d, x2: e, y2: f });
    return id;
  });
  boxRabbets(ids);
  sel = [];
  viewShift(g.fv, -t - z0);
  fitOthers();
}
/** the drivers and round ports on the view's boards, what the side view's code did to them, back on the model's: one
 *  placed here goes on that board at the middle of its unseen side, where it is across the width; one moved along its
 *  board moves across the width (a port's copies stay spread evenly); moved to another board, turned over, re-mounted,
 *  flared, resized, doubled (isobarik or one more across) or deleted (one copy at a time), the same on the model's.
 *  (Written back after every event of a gesture: always from the model as the gesture began, each new one added once.) */
function viewPartsBack(g, ax) {
  const W = design.W,
    nA = (p) => {
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
      return ax === 'x' ? -(p.y2 - p.y1) / L : (p.x2 - p.x1) / L; // (a model board's normal along the view's axis)
    },
    zClamp = (m, zo) => {
      if (!m.key) return tubeZClamp(m, Math.round(zo / snapStep()) * snapStep()); // (a round port's row of tubes)
      const R = driverDims(m.key).outer / 2,
        zs = driverAcross({ ...m, zo: 0 }),
        half = Math.max(0, W / 2 - R - (Math.max(...zs) - Math.min(...zs)) / 2);
      return Math.max(-half, Math.min(half, roundStep(zo)));
    },
    same = (a, b) => JSON.stringify(a) === JSON.stringify(b),
    onBoard = (m, p, side) => {
      const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
      m.nx = (-(p.y2 - p.y1) / L) * side;
      m.ny = ((p.x2 - p.x1) / L) * side;
    };
  for (const kind of ['drivers', 'tubes']) {
    if (!design[kind]) design[kind] = [];
    const before = kind === 'drivers' ? g.d0 : g.t0,
      after = g.vd[kind] || [],
      start = g.m0[kind],
      copies = new Map(); // model id -> {b: its copies as the gesture began, a: those still here}
    for (const [id, q0] of before) {
      const k = Math.floor(id);
      if (!copies.has(k)) copies.set(k, { b: [], a: [] });
      copies.get(k).b.push(q0);
    }
    for (const q of after) if (before.has(q.id)) copies.get(Math.floor(q.id)).a.push(q);
    for (const [id, { b, a }] of copies) {
      const m = design[kind].find((q) => q.id === id),
        m0 = start.get(id);
      if (!m || !m0) continue;
      if (!a.length) {
        design[kind] = design[kind].filter((q) => q !== m); // (its last copy deleted)
        continue;
      }
      let n = (m0.n || 1) - (b.length - a.length);
      for (const q of a) {
        const q0 = before.get(q.id);
        if (q0.iso && !q.iso)
          n -= 1; // (an isobarik pair lost one)
        else n += (q.n || 1) - (q0.n || 1); // (doubled)
      }
      m.n = Math.max(1, n);
      // the copy that was worked on (else the first): its place, board, side and settings
      const q = a.find((c) => !same({ ...c, n: 0 }, { ...before.get(c.id), n: 0 })) || a[0],
        q0 = before.get(q.id),
        p = q.mount && design.panels.find((r) => r.id === q.mount.pid);
      {
        // (moved across the width: the whole row, a driver's or a port's)
        const dz = viewInv(g.fv, q.x, q.y).z - viewInv(g.fv, q0.x, q0.y).z;
        m.zo = Math.abs(dz) > 0.01 ? zClamp(m, (m0.zo || 0) + dz) : m0.zo;
        if (!m.zo) delete m.zo;
      }
      if (p) {
        const side = Math.sign(viewInv(g.fv, q.nx, q.ny).a * nA(p)) || 1,
          same0 = m0.mount && m0.mount.pid === p.id; // (another board: its own ends, not the old one's)
        m.mount = same0 ? { ...m0.mount, side } : { pid: p.id, f: (m0.mount && m0.mount.f) ?? 0.5, side };
        onBoard(m, p, side);
      }
      for (const k of ['mountStyle', 'cutFlare', 'iso', 'd', 'L', 'flare', 'hrot', 'horn']) {
        const v = same(q[k], q0[k]) ? m0[k] : q[k];
        if (v === undefined) delete m[k];
        else m[k] = JSON.parse(JSON.stringify(v));
      }
    }
    // placed here (once)
    for (const q of after) {
      if (before.has(q.id) || g.made.has(kind + q.id)) continue;
      const p = q.mount && design.panels.find((r) => r.id === q.mount.pid);
      if (!p) continue;
      const side = Math.sign(viewInv(g.fv, q.nx, q.ny).a * nA(p)) || 1,
        m = { ...JSON.parse(JSON.stringify(q)), id: nid(), n: 1, x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 };
      m.mount = { pid: p.id, f: 0.5, side };
      delete m._h; // (the view's own bookkeeping)
      delete m._hr;
      onBoard(m, p, side);
      if (kind === 'drivers') m.zo = zClamp(m, viewInv(g.fv, q.x, q.y).z - W / 2);
      else delete m.zo;
      design[kind].push(m);
      g.made.set(kind + q.id, m.id);
    }
  }
  sel = sel.map((s) =>
    s.t === 'driver' || s.t === 'tube'
      ? { ...s, id: g.made.get((s.t === 'driver' ? 'drivers' : 'tubes') + s.id) || Math.floor(s.id) }
      : s,
  );
}
/** switch `design` to a gesture's boards, and back: writing what was done to the model, then catching up on what was
 *  asked for meanwhile (a save, a redraw, the side panel) */
function viewBegin(g) {
  VIEW = { model: design, want: {}, g };
  design = g.vd;
  g.vd._joints = HG.computeJoints(g.vd); // (the corner cuts are kept per design: these boards' while they are in use)
}
function viewEnd() {
  const V = VIEW;
  if (!V) return;
  VIEW = null;
  design = V.model;
  HG.computeJoints(design);
  viewWriteBack(V.g);
  // a menu opened on the view's boards (a corner's joint, say): its choices run on them too
  if (ctxEl && !ctxEl._view) {
    ctxEl._view = true;
    for (const b of ctxEl.querySelectorAll('button')) {
      const f = b.onclick;
      if (f)
        b.onclick = (ev) => {
          viewBegin(V.g);
          try {
            f.call(b, ev);
          } finally {
            viewEnd();
          }
        };
    }
  }
  if (V.want.changed) changed();
  else if (V.want.live) liveChanged();
  if (V.want.side) refreshSide();
  draw();
  if (!drag) viewGest = null;
}
// the side view's own handlers (09-pointer.js) run on the view's boards: switched in before them (capture), back after
// them. A driver, a round port, the flat view's own drag or a drawing tool keep the event to the code above.
{
  const own = (e) => {
    if (draft) return false; // (a board being drawn: the side view's Board tool, on the view's boards)
    if (flatDrag) return true;
    if ((drag && drag.kind === 'slice') || (e.type === 'pointerdown' && e.button === 1)) return true; // (the slice: on the model)
    const [sx, sy] = pt(e),
      gt = e.type === 'pointerdown' && e.button === 0 && gapAt(sx, sy);
    // (a right-click ends a pan: on a driver or port seen end-on, its menu)
    if (drag)
      return (
        (drag.kind === 'pan' || drag.kind === 'marquee') &&
        drag.button === 2 &&
        drag.click &&
        e.type === 'pointerup' &&
        !!flatHit(sx, sy)
      );
    if (gt) return !!gt.flat; // (a distance label: the flat view's own are typed on the model, the rest on its boards)
    if (flatHit(sx, sy)) return true; // (a driver or port seen end-on)
    if (e.type !== 'pointerdown' || e.button !== 0) return false;
    if (SIDE_ONLY.includes(tool) || tool === 'fiber') return true;
    const fv = flatView(),
      [u, v] = s2w(sx, sy);
    return tool === 'hole' || ((tool === 'driver' || tool === 'tube') && !!faceAt(fv, u, v));
  };
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'dblclick']) {
    cv.addEventListener(
      type,
      (e) => {
        // (System mode: nothing is edited on the view's boards; a click picks or moves a whole cabinet)
        if (!flatView() || VIEW || appMode() !== 'cabinet' || own(e)) return;
        if (!drag || !viewGest || viewGest.fv !== flatView()) viewGest = viewStart(flatView());
        viewBegin(viewGest);
      },
      true,
    );
    cv.addEventListener(type, viewEnd);
  }
}
/** Fiberglass in a flat view: the click is taken back to the side section at the view's slice. On a board seen edge-on
 *  here, that board's face nearer the click is lined; inside, the chamber the slice cuts there is filled. */
function flatFiber(fv, u, v) {
  const ax = plane(fv).cross,
    ax2 = ax === 'x' ? 'y' : 'x',
    { a, z } = flatInv(fv, u, v),
    s = viewHid(ax),
    t = design.t,
    at = (along, hid) => (ax === 'x' ? { x: along, y: hid } : { x: hid, y: along }),
    P0 = at(a, s),
    zn = untaperZ(P0.x, P0.y, z); // (across the straight model: between the side panels, angled or not)
  const W = design.W,
    near = 14 / view.k,
    nearS = Math.min(near, W / 4); // (a side panel's face: as near as a board's, a narrow cabinet's middle left)
  if (zn < -t - near || zn > W + t + near)
    return void flash('Click inside the cabinet, on a board or on a side panel.');
  // a board crossing the view under the click: a point just off its face, at the slice (or the nearest part of it)
  const p = design.panels
    .filter((q) => !q.arc && viewCrossing(fv, q))
    .map((q) => ({ q, d: Math.abs((q[ax + 1] + q[ax + 2]) / 2 - a) }))
    .filter((o) => o.d < (o.q.t || t) / 2 + near)
    .sort((m, n) => m.d - n.d)[0];
  // on a side panel, or just inside its face (as a board's face is lined): line it. Not on a board itself
  if ((zn < nearS || zn > W - nearS) && !(p && p.d <= (p.q.t || t) / 2 && zn >= 0 && zn <= W))
    return placeSideLining(zn > W / 2 ? 1 : 0);
  if (p) {
    const q = p.q,
      lo = Math.min(q[ax2 + 1], q[ax2 + 2]),
      hi = Math.max(q[ax2 + 1], q[ax2 + 2]),
      M = at(a, clamp(s, lo + 1, hi - 1));
    return placeFiber(M.x, M.y);
  }
  const M = at(a, s);
  placeFiber(M.x, M.y);
}
/** the board seen face-on under a point of a flat view, nearest the viewer: {p, f (along it), z (across the width)},
 *  or null; a point on (or near) one of the view's own boards is theirs (placed in the view's plane) */
function faceAt(fv, u, v) {
  if (!fv) return null;
  const ax = plane(fv).cross,
    ax2 = ax === 'x' ? 'y' : 'x',
    across = ax === 'x' ? 'Front' : 'Top',
    { a, z } = flatInv(fv, u, v),
    t = design.t;
  if (design.panels.some((p) => viewCrossing(fv, p) && Math.abs(p[ax + 1] - a) < (p.t || t) / 2 + 6 / view.k))
    return null;
  const near = (p) => (fv === 'Front' || fv === 'Bottom' ? -1 : 1) * p[ax2 + 1], // (the viewer's side first)
    p = design.panels
      .filter(
        (p) => viewCrossing(across, p) && Math.min(p[ax + 1], p[ax + 2]) <= a && Math.max(p[ax + 1], p[ax + 2]) >= a,
      )
      .sort((p, q) => near(q) - near(p))[0];
  if (!p) return null;
  const f = clamp((a - p[ax + 1]) / (p[ax + 2] - p[ax + 1] || 1), 0, 1),
    // (across the straight model, where the point is on that board: between the side panels, angled or not)
    zn = untaperZ(p.x1 + (p.x2 - p.x1) * f, p.y1 + (p.y2 - p.y1) * f, z);
  if (zn < 0 || zn > design.W) return null;
  return { p, f, z: zn };
}
/** a driver (the one picked) or a round port (4" by 8") on a face seen in a flat view, facing the viewer, where the
 *  pointer is across the width (a port's copies spread evenly) */
function placeOnFace(kind, fv, F) {
  const p = F.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    bn = [-(p.y2 - p.y1) / L, (p.x2 - p.x1) / L],
    to = { Front: [-1, 0], Back: [1, 0], Top: [0, 1], Bottom: [0, -1] }[fv],
    side = Math.sign(bn[0] * to[0] + bn[1] * to[1]) || 1,
    at = { x: p.x1 + (p.x2 - p.x1) * F.f, y: p.y1 + (p.y2 - p.y1) * F.f, nx: bn[0] * side, ny: bn[1] * side };
  if (kind === 'driver' && !specOf(design.driverKey)) return void flash('Pick a driver first.');
  commit();
  const o = { id: nid(), ...at, n: 1, mount: { pid: p.id, f: F.f, side } };
  if (kind === 'driver') {
    Object.assign(o, { key: design.driverKey, wiring: 'parallel' });
    const R = driverDims(o.key).outer / 2;
    o.zo = clamp(roundStep(F.z - design.W / 2), -Math.max(0, design.W / 2 - R), Math.max(0, design.W / 2 - R));
    design.drivers.push(o);
  } else {
    Object.assign(o, { d: 101.6, L: 203.2 });
    (design.tubes || (design.tubes = [])).push(o);
  }
  sel = [{ t: kind === 'driver' ? 'driver' : 'tube', id: o.id }];
  changed();
}
/** which drawing an event is in: the viewport and its view (a driver being dragged in shows only there) */
function whereKey() {
  return (PANE ? PANE.id : '2d') + '|' + (flatView() || '');
}
/** a key's edit (Delete, F, arrows, Ctrl+D) on the active viewport's drawing: in a flat view on its own boards (and on
 *  the model for what they don't hold: drivers and ports seen end-on, for which fn gets true) */
function inActiveView(fn) {
  const v = vpRec(activeVp),
    go = () => {
      const fv = flatView();
      if (!fv) return fn();
      const g = viewStart(fv),
        ofView = (s) =>
          (s.t === 'panel'
            ? g.vd.panels
            : s.t === 'driver'
              ? g.vd.drivers
              : s.t === 'tube'
                ? g.vd.tubes || []
                : s.t === 'boundary'
                  ? g.vd.boundaries
                  : []
          ).some((q) => q.id === s.id),
        a = sel.filter(ofView),
        b = sel.filter((s) => !ofView(s) && s.id > 0);
      let selA = [];
      if (a.length) {
        sel = a;
        viewBegin(g);
        try {
          fn();
        } finally {
          viewEnd();
        }
        selA = sel;
      }
      if (b.length) {
        sel = b;
        fn(true);
      }
      sel = [...selA, ...(b.length ? sel : [])];
    };
  return v && v.id !== '2d' && !is3d(v) ? withPane(v, go) : go();
}
/** a side panel's corner round-over, as the views set it (design.views): key `${side}${ax}${end}${face}` (side 0 at
 *  z = 0, 1 at z = W; ax x or y; end 0 front / bottom, 1 back / top; face i inside, o outside), for the port edges */
function sideBev(key) {
  const side = +key[0],
    st = ((design.views || {})[key[1]] || {}).bev || {},
    b = (st[side ? -2 : -1] || {})[(key[2] === '0' ? '1' : '2') + ((key[3] === 'i') === !!side ? '+' : '-')];
  return { mm: Math.max(0, (b && b.mm) || 0), shape: b && b.shape != null ? b.shape : 1 };
}

// ---- round ports in the flat views
/** how a round port shows in this view: 'side' when its axis runs across the view (its walls side-on), 'end' when
 *  it points at or away from you (circles); and the point on the screen for an axis position v and width position z */
function flatTube(fv, tb) {
  const G = tubeGeom(tb),
    inPlane = plane(fv).cross === 'x' ? Math.abs(G.nx) : Math.abs(G.ny),
    T = shaped3d() ? tiltField() : new Map(),
    zcs = tubeAcross(tb),
    // (moved whole with the copy it is on, never stretched across the width)
    at = (v, z) => {
      const zc = zcs.reduce((a, e) => (Math.abs(e - z) < Math.abs(a - z) ? e : a));
      return plane(fv).uv(
        ...warpRigid(
          T,
          { pid: tb.mount ? tb.mount.pid : null, x: tb.x, y: tb.y, zc },
          tb.x + G.nx * v,
          tb.y + G.ny * v,
          z,
        ),
      );
    };
  // from the front (-x) or the top (+y) you look at the end whose direction points at you
  const toward = fv === 'Front' ? -G.nx : fv === 'Back' ? G.nx : fv === 'Top' ? G.ny : -G.ny;
  return { G, mode: inPlane >= 0.5 ? 'side' : 'end', at, facesOpen: toward > 0 };
}
function drawFlatTube(fv, tb) {
  const { G, mode, at, facesOpen } = flatTube(fv, tb),
    on = isSel('tube', tb.id),
    col = on ? C.accent : C.driver;
  for (const zc of tubeAcross(tb)) {
    if (mode === 'side') {
      for (const sg of [1, -1]) {
        const pts = [
          ...G.prof.map(([q, v]) => at(v, zc + sg * q)),
          ...G.prof
            .slice()
            .reverse()
            .map(([q, v]) => at(v, zc + sg * (q + TUBE_WALL))),
        ];
        ctx.beginPath();
        pts.forEach(([u, v], k) => {
          const [x, y] = w2s(u, v);
          k ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
        });
        ctx.closePath();
        ctx.fillStyle = rgba(col, 0.55);
        ctx.fill();
        ctx.strokeStyle = col;
        ctx.lineWidth = 1.2;
        ctx.stroke();
      }
    } else {
      const f = facesOpen ? G.ro : G.ri,
        [cx, cy] = w2s(...at(facesOpen ? G.vo : G.vi, zc));
      ctx.setLineDash(facesOpen ? [] : [5, 4]);
      ctx.strokeStyle = col;
      ctx.lineWidth = 1.2;
      for (const r of [G.r, G.R, ...(f > 0 ? [G.r + f] : [])]) {
        ctx.beginPath();
        ctx.arc(cx, cy, r * view.k, 0, 7);
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }
  }
  // (its handles are not marked: the cursor shows them)
}
/** a selected round port's handles in this view (on its first tube): length and diameter (square), its flares (round) */
function flatTubeHandles(fv, tb) {
  const { G, mode, at, facesOpen } = flatTube(fv, tb),
    zc = tubeAcross(tb)[0];
  if (mode === 'side')
    return [
      { kind: 'len', uv: at(G.vi, zc) },
      { kind: 'dia', uv: at((G.vo + G.vi) / 2, zc - G.R) },
      { kind: 'flare', end: 'o', uv: at(G.vo - G.ro, zc + G.r) },
      { kind: 'flare', end: 'i', uv: at(G.vi + G.ri, zc + G.r) },
    ];
  const c = at(facesOpen ? G.vo : G.vi, zc),
    f = facesOpen ? G.ro : G.ri,
    s = Math.SQRT1_2;
  return [
    { kind: 'dia', uv: [c[0] + G.R, c[1]], c },
    { kind: 'flare', end: facesOpen ? 'o' : 'i', uv: [c[0] + (G.r + f) * s, c[1] + (G.r + f) * s], c },
  ];
}
/** is (u, v) on a round port in this view */
function flatTubeHit(fv, tb, u, v) {
  const { G, mode, at, facesOpen } = flatTube(fv, tb);
  return tubeAcross(tb).some((zc) => {
    if (mode === 'end') {
      const c = at(facesOpen ? G.vo : G.vi, zc);
      return hyp(u - c[0], v - c[1]) <= G.Rm;
    }
    const a = at(G.vo, zc - G.Rm),
      b = at(G.vi, zc + G.Rm);
    return (
      u >= Math.min(a[0], b[0]) && u <= Math.max(a[0], b[0]) && v >= Math.min(a[1], b[1]) && v <= Math.max(a[1], b[1])
    );
  });
}
/** a round port's handle dragged to (u, v) in this view: its length, diameter or a flare, as in the side view */
function flatTubeDrag(tb, H, u, v) {
  const fv = flatView(),
    { G, mode, at } = flatTube(fv, tb),
    g = snapStep(),
    zc = tubeAcross(tb)[0];
  if (mode === 'end') {
    const dist = hyp(u - H.c[0], v - H.c[1]);
    if (H.kind === 'dia') tb.d = Math.max(g, Math.round((2 * Math.max(0, dist - TUBE_WALL)) / g) * g);
    else
      tb.flare = {
        ...(tb.flare || {}),
        [H.end]: { mm: clamp(Math.round(dist - G.r), 0, Math.floor(G.L / 2)), shape: tubeFlare(tb, H.end).shape },
      };
    return;
  }
  // along the axis: the pointer's position v (mm out of the board's face), from its projection on the axis
  const o = at(0, zc),
    a1 = at(1, zc),
    ax = [a1[0] - o[0], a1[1] - o[1]],
    aa = ax[0] * ax[0] + ax[1] * ax[1] || 1,
    vAx = ((u - o[0]) * ax[0] + (v - o[1]) * ax[1]) / aa;
  if (H.kind === 'len') tb.L = Math.max(tubeBoardT(tb), Math.round((G.vo - vAx) / g) * g);
  else if (H.kind === 'dia') {
    const zu = plane(fv).uv(0, 0, zc)[0] - plane(fv).uv(0, 0, 0)[0], // the tube's axis across the screen
      r = Math.abs(u - (plane(fv).uv(0, 0, 0)[0] + zu));
    tb.d = Math.max(g, Math.round((2 * Math.max(0, r - TUBE_WALL)) / g) * g);
  } else
    tb.flare = {
      ...(tb.flare || {}),
      [H.end]: {
        mm: clamp(Math.round(H.end === 'o' ? G.vo - vAx : vAx - G.vi), 0, Math.floor(G.L / 2)),
        shape: tubeFlare(tb, H.end).shape,
      },
    };
}

/** a round port handle's cursor in a flat view: the way it moves (along the tube, across it, or out from the middle) */
function flatTubeCursor(fv, tb, H) {
  const { mode, at } = flatTube(fv, tb),
    zc = tubeAcross(tb)[0];
  if (mode === 'end') return H.kind === 'dia' ? 'ew-resize' : 'nesw-resize';
  if (H.kind === 'dia') return 'ew-resize';
  if (H.kind === 'flare') return 'nwse-resize'; // (across the corner)
  const a = at(0, zc),
    b = at(1, zc);
  return dirCursor(b[0] - a[0], -(b[1] - a[1]));
}

// ---- the true section: every 2-D view cuts the 3-D model (21-viewports-3d.js scene3d: the boards as built, the side
// panels, the drivers and the round ports) with its slice plane and fills what it cuts, over the drawing (the
// handles, sizes and labels stay on top). The side view cuts across the width, Top / Bottom through the height,
// Front / Back through the depth.
var secMemo = { key: null, objs: null, cuts: new Map() };
/** this view's slice plane: mesh coordinate k (0 across the width, 1 the depth x, 2 the height y) at s; to(): a mesh
 *  point drawn at (u, v) */
function secPlane() {
  const fv = flatView(),
    ax = fv ? plane(fv).cross : null,
    P = fv ? plane(fv).uv : null;
  return {
    k: !fv ? 0 : ax === 'x' ? 2 : 1,
    // (a hair off the exact value: a plane through a mesh's vertices, as the middle is through a driver's axis, would
    // break its outlines)
    s: (!fv ? (sliceSet() ?? design.W / 2) : viewHid(ax)) + 0.0137,
    to: (a) => (fv ? P(a[1], a[2], a[0]) : [a[1], a[2]]),
  };
}
/** what of the model lies within the slice's thickness, seen flat: per part {key, polys: [[[u, v], ...]], part} (each
 *  of its triangles cut to the slab between s - w and s + w and laid flat); memoised with the cuts */
function sectionSlab() {
  const b = sliceBand();
  if (!b) return [];
  sectionCuts(); // (the model's meshes, up to date)
  if (!secMemo || !secMemo.objs) return [];
  const { k, s, to } = secPlane(),
    a0 = b.a0 + (s - b.s), // (with the cut plane's hair of an offset)
    a1 = b.a1 + (s - b.s),
    ck = 'slab|' + flatView() + '|' + k + '|' + a0.toFixed(3) + '|' + a1.toFixed(3);
  if (secMemo.cuts.has(ck)) return secMemo.cuts.get(ck);
  // (a polygon of mesh points clipped to one side of a plane on coordinate k: keep where sg * (p[k] - at) <= 0)
  const clip = (pts, at, sg) =>
    pts.flatMap((P, i) => {
      const Q = pts[(i + 1) % pts.length],
        dP = sg * (P[k] - at),
        dQ = sg * (Q[k] - at),
        f = dP / (dP - dQ);
      return [...(dP <= 0 ? [P] : []), ...(dP * dQ < 0 ? [P.map((c, m) => c + (Q[m] - c) * f)] : [])];
    });
  const out = [];
  for (const o of secMemo.objs) {
    const t = o.mesh.t,
      polys = [];
    for (let i = 0; i + 17 < t.length; i += 18) {
      let V = [0, 6, 12].map((j) => [t[i + j], t[i + j + 1], t[i + j + 2]]);
      if (V.every((v) => v[k] < a0) || V.every((v) => v[k] > a1)) continue;
      V = clip(clip(V, a0, -1), a1, 1);
      if (V.length > 2) polys.push(V.map(to));
    }
    // (and its cut faces at the slab's two faces: the part between is solid, not just its skin)
    for (const at of [a0, a1]) for (const L of meshCut(t, k, at, to)) if (L.closed) polys.push(L);
    if (polys.length) out.push({ key: o.key, polys, part: o.part });
  }
  secMemo.cuts.set(ck, out);
  return out;
}
/** what lies within the slice's thickness, drawn flat under the cut: boards ghosted, drivers and ports solid in their
 *  colours; not the board facing you (the side panels from the side, the top from above, the baffle from the front) */
function drawSlab() {
  const parts = sectionSlab();
  if (!parts.length) return;
  const fv = flatView(),
    // (the board facing you: from the side the side panels; from above the top, ... the board nearest the viewer)
    near = (p) => {
      const q = HG.panelQuad(p, design.t);
      return fv === 'Top'
        ? Math.max(...q.map((v) => v.y))
        : fv === 'Bottom'
          ? -Math.min(...q.map((v) => v.y))
          : fv === 'Front'
            ? -Math.min(...q.map((v) => v.x))
            : Math.max(...q.map((v) => v.x));
    },
    across = fv && (plane(fv).cross === 'x' ? 'Front' : 'Top'),
    flatOn = fv ? design.panels.filter((p) => !p.arc && viewCrossing(across, p)) : [],
    facing = flatOn.length ? flatOn.reduce((a, p) => (near(p) > near(a) ? p : a)) : null,
    skip = (key) => (!fv ? key.startsWith('side:') : !!facing && key === 'panel:' + facing.id),
    mix = (a, f) => {
      const p = rgbArr(a),
        q = rgbArr(C.bg);
      return `rgb(${p.map((v, i) => Math.round(q[i] + (v - q[i]) * f)).join(',')})`;
    };
  ctx.save();
  for (const o of parts) {
    if (skip(o.key)) continue;
    const kind = o.key.split(':')[0];
    ctx.beginPath();
    // (every piece wound the same way, so the non-zero fill takes their union: a face seen from behind would cancel
    // the one in front of it)
    for (const P of o.polys) {
      const A = P.reduce((a, p, i) => {
          const q = P[(i + 1) % P.length];
          return a + p[0] * q[1] - q[0] * p[1];
        }, 0),
        Q = A < 0 ? P.slice().reverse() : P;
      Q.forEach(([u, v], i) => (i ? ctx.lineTo(...w2s(u, v)) : ctx.moveTo(...w2s(u, v))));
      ctx.closePath();
    }
    ctx.fillStyle =
      kind === 'driver'
        ? o.part === 'cone'
          ? mix(C.driver, 0.45)
          : mix(C.ink, 0.28)
        : kind === 'tube'
          ? mix(C.driver, 0.55)
          : rgba(keyC(o.key).f, 0.3);
    ctx.fill('nonzero');
  }
  ctx.restore();
}
/** a mesh (its triangle array t) cut by the plane on coordinate k at s: the outlines, drawn at to() (closed ones: a
 *  solid's cut; open ones: a sheet's) */
function meshCut(t, k, s, to) {
  const segs = [];
  for (let i = 0; i + 17 < t.length; i += 18) {
    const V = [0, 6, 12].map((j) => [t[i + j], t[i + j + 1], t[i + j + 2]]),
      d = V.map((v) => v[k] - s),
      pts = [];
    for (let a = 0; a < 3; a++) {
      const b = (a + 1) % 3;
      if (d[a] < 0 !== d[b] < 0) {
        const f = d[a] / (d[a] - d[b]);
        pts.push(V[a].map((c, m) => c + (V[b][m] - c) * f));
      }
    }
    if (pts.length === 2) segs.push([to(pts[0]), to(pts[1])]);
  }
  if (!segs.length) return [];
  // the segments chained into closed outlines
  const id = (p) => p[0].toFixed(1) + ',' + p[1].toFixed(1), // (a tenth of a mm: a mesh's seams and its axis meet)
    at = new Map();
  segs.forEach((sg, i) =>
    sg.forEach((p) => {
      const q = id(p);
      if (!at.has(q)) at.set(q, []);
      at.get(q).push(i);
    }),
  );
  const used = new Uint8Array(segs.length),
    loops = [];
  for (let i = 0; i < segs.length; i++) {
    if (used[i]) continue;
    used[i] = 1;
    const loop = [segs[i][0], segs[i][1]];
    for (let guard = 0; guard < segs.length; guard++) {
      const end = id(loop[loop.length - 1]),
        j = (at.get(end) || []).find((n) => !used[n]);
      if (j == null) break;
      used[j] = 1;
      loop.push(id(segs[j][0]) === end ? segs[j][1] : segs[j][0]);
    }
    // (closed: a solid's cut, filled; open: a sheet's, as the basket or the surround, a line)
    if (loop.length > 2) {
      const a = loop[0],
        b = loop[loop.length - 1];
      loops.push(Object.assign(loop, { closed: hyp(a[0] - b[0], a[1] - b[1]) < 2 }));
    }
  }
  return loops;
}
/** the cut faces at this view's slice: [{key, loops: [[[u, v], ...]], kind}] (memoised on the model and the plane) */
function sectionCuts() {
  const fv = flatView(),
    key = JSON.stringify([
      appMode(), // (the model as that mode shows it)
      design.panels,
      design.drivers,
      design.tubes,
      design.W,
      design.t,
      design.taper,
      design.holes,
      design.slats,
      design.views,
      design.joints,
      design.sideExt,
      design.blocks,
      design.copies,
      design.copyGap,
      design.tilt,
      design.turn,
      design.material,
      design.sidePaint,
    ]);
  if (!secMemo || secMemo.key !== key) {
    // (the drawing can be painted at start-up, before the 3-D part is ready: then nothing, and no memo)
    let objs = null;
    try {
      SLICE_OFF = true;
      objs = scene3d().filter((o) => /^(panel|arc|side|driver|tube|slat):/.test(o.key));
    } catch (e) {
    } finally {
      SLICE_OFF = false;
    }
    if (!objs) return [];
    secMemo = { key, objs, cuts: new Map() };
  }
  const { k, s, to } = secPlane(),
    ck = fv + '|' + k + '|' + s.toFixed(3);
  if (secMemo.cuts.has(ck)) return secMemo.cuts.get(ck);
  const out = [];
  for (const o of secMemo.objs) {
    const loops = meshCut(o.mesh.t, k, s, to);
    if (loops.length) out.push({ key: o.key, loops, color: o.color, part: o.part, strip: o.strip });
  }
  secMemo.cuts.set(ck, out);
  return out;
}
/** draw the section over the drawing: wood where it cuts a board, the drivers' and ports' parts in their colours; a
 *  selected part's cut outlined */
function drawSection() {
  let cuts;
  try {
    cuts = sectionCuts();
  } catch (e) {
    return console.warn('section', e);
  }
  const woodEdges = [];
  ctx.save();
  for (const c of cuts) {
    const [kind, id] = c.key.split(':'),
      on =
        kind === 'panel'
          ? isSel('panel', +id)
          : kind === 'driver'
            ? isSel('driver', +id)
            : kind === 'tube'
              ? isSel('tube', +id)
              : kind === 'slat' && isSel('slat', +id);
    // (a driver's or port's parts are turned sheets, open where they meet the board: their cuts are closed across that
    // gap and filled, so the slice through them is solid)
    const part = kind === 'driver' || kind === 'tube',
      path = (closed) => {
        ctx.beginPath();
        for (const L of c.loops)
          if ((part || L.closed) === closed)
            L.forEach(([u, v], i) => (i ? ctx.lineTo(...w2s(u, v)) : ctx.moveTo(...w2s(u, v))));
      },
      // (a driver in the drawing's own colours, solid: its cone the driver colour, the rest grey)
      mix = (a, k) => {
        const p = rgbArr(a),
          q = rgbArr(C.bg);
        return `rgb(${p.map((v, i) => Math.round(q[i] + (v - q[i]) * k)).join(',')})`;
      },
      // (selected: the cone in the selection blue)
      col =
        kind === 'driver'
          ? c.part === 'cone'
            ? mix(on ? C.accent : C.driver, 0.45)
            : mix(C.ink, 0.28)
          : kind === 'tube'
            ? mix(C.driver, 0.55)
            : keyC(c.key).f;
    // the sheets (a basket, a surround): lines in the part's colour
    path(false);
    ctx.strokeStyle = on ? C.accent : col;
    ctx.lineWidth = on ? 2.5 : 2;
    ctx.stroke();
    // the solids: filled, edged
    path(true);
    ctx.fillStyle = col;
    ctx.fill('evenodd');
    const stroke = () => {
      path(true);
      ctx.strokeStyle = on ? C.accent : part ? (c.part === 'cone' ? C.driver : rgba(C.ink, 0.75)) : keyC(c.key).e;
      ctx.lineWidth = on ? 2 : 1;
      ctx.stroke();
    };
    // (the wood's edges after every fill: where one board runs into another, as in a rabbet or dado, its end shows)
    if (part) stroke();
    else woodEdges.push(stroke);
  }
  for (const f of woodEdges) f();
  // a rabbet's strip is the same board as the rest of it: the line where they meet is painted out in the wood
  // colour (the strip's own edge there, and the board's end over it), leaving only the real edges
  const segs = (c) => c.loops.filter((L) => L.closed).flatMap((L) => L.map((p, i) => [p, L[(i + 1) % L.length]])),
    onSeg = (p, [a, b]) => {
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        t = clamp(((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / (dx * dx + dy * dy || 1), 0, 1);
      return hyp(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy) < 0.5;
    };
  for (const c of cuts) {
    if (!c.strip) continue;
    const own = cuts.filter((q) => q.key === c.key && !q.strip).flatMap(segs);
    for (const [a, b] of segs(c)) {
      const m = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if (!own.some((q) => onSeg(m, q))) continue;
      ctx.beginPath();
      ctx.moveTo(...w2s(...a));
      ctx.lineTo(...w2s(...b));
      ctx.strokeStyle = keyC(c.key).f;
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
  }
  ctx.restore();
}

// ---- weight-saving holes (design.holes): a hole through a board, four corners rounded, {id, pid, pts: [[s, z] x 4] (s
// along the board from its first end, z across the width), r: how far each corner is rounded}. The Hole tool cuts a
// 3" round one (a square rounded all the way) where you click a board: in the side view, or seen face-on in a flat
// view, where it is drawn, picked and dragged, whole or by a corner, each corner kept 1" inside the board's edges.
// The air passes through it (geom.js: a port of its area); 3-D and the slices cut it.
const HOLE_MARGIN = 25.4,
  HOLE_R = 38.1;
function holeBoard(h) {
  return h.sid != null ? null : design.panels.find((p) => p.id === h.pid && !p.arc);
}
/** where a hole's corners may go on board p: {s0, s1, z0, z1} (on a slat, s is x and z is y: its face in the side
 *  view) */
function holeBounds(p) {
  if (p.slat) {
    const M = HOLE_MARGIN;
    return { s0: p.x0 + M, s1: Math.max(p.x0 + M, p.x1 - M), z0: p.y0 + M, z1: Math.max(p.y0 + M, p.y1 - M) };
  }
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1),
    [z0, z1] = zRange(p),
    M = HOLE_MARGIN;
  return { s0: M, s1: Math.max(M, L - M), z0: z0 + M, z1: Math.max(z0 + M, z1 - M) };
}
/** a new 3" round hole on board p, as near (s, z) as it fits */
function addHole(p, s, z) {
  // (p: a board, or {slat} for a slat, s and z then its x and y)
  const b = holeBounds(p),
    R = HOLE_R,
    mid = (a, lo, hi) => (hi - lo < 2 * R ? (lo + hi) / 2 : clamp(a, lo + R, hi - R)),
    cs = mid(s, b.s0, b.s1),
    cz = mid(z, b.z0, b.z1),
    pts = [
      [cs - R, cz - R],
      [cs + R, cz - R],
      [cs + R, cz + R],
      [cs - R, cz + R],
    ].map(([a, c]) => [r1(clamp(a, b.s0, b.s1)), r1(clamp(c, b.z0, b.z1))]);
  commit();
  const h = p.slat ? { id: nid(), sid: p.slat.id, pts, r: R } : { id: nid(), pid: p.id, pts, r: R };
  (design.holes || (design.holes = [])).push(h);
  sel = [{ t: 'hole', id: h.id }];
  setTool('select');
  changed();
}
/** a hole dragged (d: its drag, pts0 and q0 the corners and the point at its start) to face point q: one corner, or
 *  the whole hole, kept inside the margin */
function dragHole(hh, d, q) {
  if (!q || !d.q0) return;
  const b = holeBounds(hh.p),
    g = snapStep(),
    ds = Math.round((q[0] - d.q0[0]) / g) * g,
    dz = Math.round((q[1] - d.q0[1]) / g) * g;
  if (hh.arc != null) {
    // a corner's curve: its rounding from how far in along the corner's middle line the pointer is (the curve's
    // middle sits (k - 1) r in from the corner)
    const c = HG.holeCorners(hh.h)[hh.arc],
      r = ((q[0] - c.B[0]) * c.bis[0] + (q[1] - c.B[1]) * c.bis[1]) / Math.max(1e-6, c.k - 1);
    if (!hh.h.rc) hh.h.rc = hh.h.pts.map(() => hh.h.r);
    hh.h.rc[hh.arc] = r1(clamp(r, 0, c.rmax));
    return;
  }
  if (hh.k != null) {
    const p0 = d.pts0[hh.k];
    hh.h.pts[hh.k] = [r1(clamp(p0[0] + ds, b.s0, b.s1)), r1(clamp(p0[1] + dz, b.z0, b.z1))];
    return;
  }
  const S = d.pts0.map((p) => p[0]),
    Z = d.pts0.map((p) => p[1]),
    ms = clamp(ds, b.s0 - Math.min(...S), b.s1 - Math.max(...S)),
    mz = clamp(dz, b.z0 - Math.min(...Z), b.z1 - Math.max(...Z));
  hh.h.pts = d.pts0.map(([s, z]) => [r1(s + ms), r1(z + mz)]);
}
/** board p seen face-on in flat view fv (level boards from above or below, upright ones from the front or back): the
 *  point of its face (s, z) under view point (u, v), or null */
function holeFace(fv, p, u, v) {
  const ax = plane(fv).cross;
  if (!viewCrossing(ax === 'x' ? 'Front' : 'Top', p)) return null;
  const { a, z } = flatInv(fv, u, v),
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    da = (p[ax + 2] - p[ax + 1]) / L;
  return Math.abs(da) < 0.5 ? null : [(a - p[ax + 1]) / da, z];
}
/** where face point (s, z) of board p shows in flat view fv */
function holeUV(fv, p, [s, z]) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
  return plane(fv).uv(p.x1 + ((p.x2 - p.x1) / L) * s, p.y1 + ((p.y2 - p.y1) / L) * s, z);
}
/** the hole (k: a selected one's corner) under view point (u, v): {h, p, k} */
function holeAt(fv, u, v) {
  for (const h of design.holes || []) {
    const p = holeBoard(h),
      q = p && faceInSlice(fv, p) && holeFace(fv, p, u, v); // (only one the slice shows)
    if (!q) continue;
    if (isSel('hole', h.id))
      for (let k = 0; k < h.pts.length; k++) {
        const [hu, hv] = holeUV(fv, p, h.pts[k]);
        if (hyp(u - hu, v - hv) < 8 / view.k) return { h, p, k };
      }
    if (isSel('hole', h.id)) {
      const i = holeArcAt(h, (q) => holeUV(fv, p, q), u, v, 8 / view.k);
      if (i >= 0) return { h, p, k: null, arc: i };
    }
    const O = HG.holeOutline(h);
    let inside = false;
    O.forEach((A, i) => {
      const B = O[(i + 1) % O.length];
      if (A[1] > q[1] !== B[1] > q[1] && q[0] < A[0] + ((q[1] - A[1]) * (B[0] - A[0])) / (B[1] - A[1]))
        inside = !inside;
    });
    if (inside) return { h, p, k: null };
  }
  return null;
}
/** a selected hole's corner curve (its number from 0, or -1) within tol of point (u, v), its face points put in
 *  the same frame by S */
function holeArcAt(h, S, u, v, tol) {
  let best = -1,
    bd = tol;
  HG.holeCorners(h, 10).forEach((c, i) => {
    if (c.arc.length < 2) return;
    for (let j = 1; j < c.arc.length; j++) {
      const [ax, ay] = S(c.arc[j - 1]),
        [bx, by] = S(c.arc[j]),
        dx = bx - ax,
        dy = by - ay,
        t = clamp(((u - ax) * dx + (v - ay) * dy) / (dx * dx + dy * dy || 1), 0, 1),
        e = hyp(u - ax - t * dx, v - ay - t * dy);
      if (e < bd) {
        bd = e;
        best = i;
      }
    }
  });
  return best;
}
/** is board p (seen face-on in flat view fv) taken in by the slice or its thickness */
function faceInSlice(fv, p) {
  const k = plane(fv).cross === 'x' ? 'y' : 'x',
    T = (p.t || design.t) / 2;
  return inSlice(Math.min(p[k + 1], p[k + 2]) - T, Math.max(p[k + 1], p[k + 2]) + T);
}
/** the holes on boards this view sees face-on: their outlines; a selected one's in the selection colour, with its
 *  corners to drag */
function drawFlatHoles(fv) {
  for (const h of design.holes || []) {
    const p = holeBoard(h),
      ax = plane(fv).cross;
    if (!p || !viewCrossing(ax === 'x' ? 'Front' : 'Top', p)) continue;
    // (only a board the slice, or its thickness, takes in: the rest are out of sight)
    if (faceInSlice(fv, p)) drawHoleOutline(h, (q) => w2s(...holeUV(fv, p, q)));
  }
}
/** a hole's outline, its face points put on the screen by S; a selected one's in the selection colour, with its
 *  corners to drag, numbered as Properties numbers their rounding */
function drawHoleOutline(h, S) {
  const on = isSel('hole', h.id);
  ctx.beginPath();
  HG.holeOutline(h, 10).forEach((q, i) => {
    const [x, y] = S(q);
    i ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
  });
  ctx.closePath();
  ctx.strokeStyle = on ? C.accent : rgba(C.ink, 0.75);
  ctx.lineWidth = on ? 2 : 1.2;
  ctx.stroke();
  if (!on) return;
  // its corners' curves, red: the one under the pointer (or being dragged) bold, to drag its rounding
  HG.holeCorners(h, 10).forEach((c, i) => {
    if (c.arc.length < 2) return;
    const hot = holeHot && holeHot.id === h.id && holeHot.i === i;
    ctx.beginPath();
    c.arc.forEach((q, j) => {
      const [x, y] = S(q);
      j ? ctx.lineTo(x, y) : ctx.moveTo(x, y);
    });
    ctx.strokeStyle = hot ? C.bad : rgba(C.bad, 0.6);
    ctx.lineWidth = hot ? 3.5 : 2;
    ctx.stroke();
  });
  ctx.fillStyle = C.accent;
  ctx.font = `600 10px ${C.font}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const a = HG.holeArea(h),
    [mu, mv] = S([a.s, a.z]);
  h.pts.forEach((q, i) => {
    const [x, y] = S(q),
      l = hyp(x - mu, y - mv) || 1;
    ctx.fillRect(x - 4, y - 4, 8, 8);
    ctx.fillText(String(i + 1), x + ((x - mu) / l) * 12, y + ((y - mv) / l) * 12);
  });
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}
/** a hole's edge for the 3-D board builder (view3d.js), from its face points pts ([s, z]) and rounding (h): its
 *  middle (s, z), and the edge as radii round it (pr: 48 even steps, the angle from s toward z), its reach each way */
function hole3dPts(pts, h) {
  const g = { ...h, pts },
    O = HG.holeOutline(g, 6),
    a = HG.holeArea(g),
    N = 48,
    pr = [];
  for (let i = 0; i < N; i++) {
    const t = (i / N) * 2 * Math.PI,
      c = Math.cos(t),
      sn = Math.sin(t);
    let best = Infinity;
    O.forEach((A, j) => {
      const B = O[(j + 1) % O.length],
        ex = B[0] - A[0],
        ez = B[1] - A[1],
        den = c * ez - sn * ex;
      if (Math.abs(den) < 1e-12) return;
      const qa = A[0] - a.s,
        qz = A[1] - a.z,
        tt = (qa * ez - qz * ex) / den,
        w = (qa * sn - qz * c) / den;
      if (tt > 0 && w >= -1e-9 && w <= 1 + 1e-9) best = Math.min(best, tt);
    });
    pr.push(isFinite(best) ? best : 0);
  }
  return {
    s: a.s,
    z: a.z,
    r: Math.max(...pr),
    pr,
    es: Math.max(...O.map((q) => Math.abs(q[0] - a.s))),
    ex: Math.max(...O.map((q) => Math.abs(q[1] - a.z))),
    // (its reach each way from its middle: a triangle in a corner reaches further one way than the other)
    lim: [
      Math.min(...O.map((q) => q[0] - a.s)),
      Math.max(...O.map((q) => q[0] - a.s)),
      Math.min(...O.map((q) => q[1] - a.z)),
      Math.max(...O.map((q) => q[1] - a.z)),
    ],
  };
}
/** a board's hole for the 3-D view: its middle in the side view (x, y) and across (cx) */
function hole3d(h) {
  const p = holeBoard(h);
  if (!p) return null;
  const o = hole3dPts(h.pts, h),
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
  return { ...o, x: p.x1 + ((p.x2 - p.x1) / L) * o.s, y: p.y1 + ((p.y2 - p.y1) / L) * o.s, cx: o.z };
}

// ---- slats (design.slats): boards parallel to the side panels, {id, z (the middle of their thickness, across the
// straight model's width), t, x0..x1 (deep), y0..y1 (high)}, as a vent's dividers or a brace. Drawn along the view's
// axis in Front or Top (a line across a flat view is a board), their place and size typed in Properties. They take
// their thickness out of the width where they stand (geom.js widthAt), less their holes; 3-D builds them, so the
// slices cut them.
/** a new slat from a line drawn along the view's axis ax (A, B: its ends, {a along the axis, z across}), as far the
 *  other way as the cabinet's inside reaches */
function addSlat(ax, A, B) {
  const t = design.t,
    other = ax === 'x' ? 'y' : 'x',
    a0 = Math.min(A.a, B.a),
    a1 = Math.max(A.a, B.a),
    box = cabBounds(),
    // (no cabinet yet: as far the way this view can't see as it is long)
    cb = box || unseenSpan(other, a1 - a0),
    in0 = box ? t : 0,
    s = {
      id: nid(),
      z: r1(clamp((A.z + B.z) / 2, t / 2, design.W - t / 2)),
      [ax + '0']: r1(a0),
      [ax + '1']: r1(a1),
      [other + '0']: r1(cb[other + '0'] + in0),
      [other + '1']: r1(cb[other + '1'] - in0),
    };
  (design.slats || (design.slats = [])).push(s);
  sel = [{ t: 'slat', id: s.id }];
  return s;
}
/** a slat's box in flat view fv: {u0, u1, v0, v1} */
function slatRect(fv, s) {
  const T = (s.t || design.t) / 2;
  return flatRect(
    fv,
    s.x0,
    s.x1,
    s.y0,
    s.y1,
    taperZ((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z - T),
    taperZ((s.x0 + s.x1) / 2, (s.y0 + s.y1) / 2, s.z + T),
  );
}
/** the slats: from the side their outline, dashed (they stand across the view); from Top / Front edge-on. A selected
 *  one in the selection colour */
function drawSlats(onlySel) {
  const fv = flatView();
  ctx.save();
  for (const s of design.slats || []) {
    const on = isSel('slat', s.id);
    if (onlySel && !on) continue; // (again over the section, so the selection shows)
    const r = fv ? slatRect(fv, s) : { u0: s.x0, u1: s.x1, v0: s.y0, v1: s.y1 },
      [a, b] = w2s(r.u0, r.v1),
      [c, d] = w2s(r.u1, r.v0);
    ctx.setLineDash(fv || onlySel ? [] : [5, 4]);
    ctx.strokeStyle = on ? C.accent : boardC(s).e;
    ctx.lineWidth = on ? 2 : 1.2;
    if (!fv && s.poly) {
      // (a shaped one: its outline)
      ctx.beginPath();
      s.poly.forEach((q, i) => (i ? ctx.lineTo(...w2s(q[0], q[1])) : ctx.moveTo(...w2s(q[0], q[1]))));
      ctx.closePath();
      ctx.stroke();
      continue;
    }
    ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
  }
  ctx.restore();
}
/** the holes in slats, seen face-on from the side (over the section, to grab): only a slat the slice (or its
 *  thickness) takes in */
function drawSlatHoles() {
  if (!flatView()) drawSlats(true);
  if (!flatView())
    for (const h of design.holes || []) {
      const s = h.sid != null && (design.slats || []).find((q) => q.id === h.sid);
      if (s && inSlice(s.z - (s.t || design.t) / 2, s.z + (s.t || design.t) / 2))
        drawHoleOutline(h, (q) => w2s(q[0], q[1]));
    }
}
/** the slats, from the side the one nearest the view's slice first (two can stand in the same place there, one each
 *  side) */
function slatsByZ() {
  const zs = sliceSet() ?? design.W / 2;
  return (design.slats || []).slice().sort((a, b) => Math.abs(a.z - zs) - Math.abs(b.z - zs));
}
/** the slat at a drawing point (the side view: on its outline, or anywhere on its face where the slice shows it; a
 *  flat view: on its edge-on box) */
function slatAt(wx, wy) {
  const fv = flatView(),
    tol = 6 / view.k;
  for (const s of fv ? design.slats || [] : slatsByZ().filter(slatPickable)) {
    if (fv) {
      // (only one the slice crosses along the view's axis)
      const k = plane(fv).cross === 'x' ? 'y' : 'x';
      if (!inSlice(s[k + '0'], s[k + '1'])) continue;
      const r = slatRect(fv, s);
      if (wx >= r.u0 - tol && wx <= r.u1 + tol && wy >= r.v0 - tol && wy <= r.v1 + tol) return s;
      continue;
    }
    const inX = wx >= s.x0 - tol && wx <= s.x1 + tol,
      inY = wy >= s.y0 - tol && wy <= s.y1 + tol;
    // (its face, where the slice shows it, anywhere on it)
    if (
      inX &&
      inY &&
      inSlice(s.z - (s.t || design.t) / 2, s.z + (s.t || design.t) / 2) &&
      (!s.poly || HG.onSlat(s, wx, wy))
    )
      return s;
    if (s.poly) {
      // (a shaped one: near its outline)
      const P = s.poly;
      if (
        P.some((A, i) => {
          const B = P[(i + 1) % P.length],
            n = nearestOnSeg(wx, wy, { x: A[0], y: A[1] }, { x: B[0], y: B[1] });
          return hyp(n.x - wx, n.y - wy) < tol;
        })
      )
        return s;
      continue;
    }
    if (
      (inX && (Math.abs(wy - s.y0) < tol || Math.abs(wy - s.y1) < tol)) ||
      (inY && (Math.abs(wx - s.x0) < tol || Math.abs(wx - s.x1) < tol))
    )
      return s;
  }
  return null;
}
/** a slat's hole (or a selected one's corner) at a side-view point: {h, p: {slat}, k} */
function slatHoleAt(wx, wy) {
  for (const s of slatsByZ().filter(slatPickable))
    for (const h of design.holes || []) {
      if (h.sid !== s.id) continue;
      if (isSel('hole', h.id))
        for (let k = 0; k < h.pts.length; k++) {
          const [x, y] = w2s(...h.pts[k]),
            [px, py] = w2s(wx, wy);
          if (hyp(x - px, y - py) < 8) return { h, p: { slat: s, ...s }, k };
        }
      if (isSel('hole', h.id)) {
        const i = holeArcAt(h, (q) => q, wx, wy, 8 / view.k);
        if (i >= 0) return { h, p: { slat: s, ...s }, k: null, arc: i };
      }
      const O = HG.holeOutline(h).map(([x, y]) => ({ x, y }));
      if (inPoly(O, wx, wy)) return { h, p: { slat: s, ...s }, k: null };
    }
  return null;
}
/** the boards slat s's edges butt against: [{e: 'x0' | 'x1' | 'y0' | 'y1', p, T: half its thickness, on: let into
 *  it}] (an edge in a dado sits half the board's thickness into it: s.dd[e] is how far) */
function slatEnds(s) {
  const out = [];
  for (const e of ['x0', 'x1', 'y0', 'y1']) {
    const ax = e[0],
      other = ax === 'x' ? 'y' : 'x',
      sg = e[1] === '0' ? -1 : 1, // (the way out of the slat)
      dd = (s.dd && s.dd[e]) || 0,
      face = s[e] - sg * dd;
    for (const p of design.panels) {
      // (a board square to that edge: level for the bottom or top, upright for the front or back)
      if (p.arc || Math.abs(p[ax + '1'] - p[ax + '2']) > 0.5) continue;
      const [z0, z1] = zRange(p),
        T = (p.t || design.t) / 2,
        lo = Math.min(p[other + '1'], p[other + '2']),
        hi = Math.max(p[other + '1'], p[other + '2']);
      if (s.z < z0 || s.z > z1 || hi <= s[other + '0'] || lo >= s[other + '1']) continue;
      if (Math.abs(p[ax + '1'] - sg * T - face) < 0.6) {
        out.push({ e, p, T, on: dd > 0 });
        break;
      }
    }
  }
  return out;
}
/** set edge e ('x0', 'x1', 'y0', 'y1') of slat s's box to v: a shaped one's corners on that edge go with it */
function slatEdge(s, e, v) {
  const k = e[0] === 'x' ? 0 : 1,
    was = s[e];
  if (s.poly) for (const q of s.poly) if (Math.abs(q[k] - was) < 0.05) q[k] = v;
  s[e] = v;
}
/** right-click a slat: a dado for each board its edges butt against (on / off), and Delete */
function slatMenu(s, sx, sy) {
  const names = partNames(),
    items = slatEnds(s).map(({ e, p, T, on }) => [
      `${on ? '● ' : '○ '}Dado in ${names.get(p.id) || 'board'}`,
      () => {
        commit();
        const sg = e[1] === '0' ? -1 : 1;
        s.dd = { ...(s.dd || {}) };
        if (on) {
          slatEdge(s, e, r1(s[e] - sg * s.dd[e]));
          delete s.dd[e];
        } else {
          s.dd[e] = T;
          slatEdge(s, e, r1(s[e] + sg * T));
        }
        if (!Object.keys(s.dd).length) delete s.dd;
        changed();
      },
    ]);
  items.push(['Delete slat', () => deleteThis('slat', s.id)]);
  openActionMenu('Slat', items, sx, sy);
  return true;
}
/** a slat as it is, for a move: its box and its holes' corners */
function slatSnap(s) {
  return {
    ...s,
    poly: s.poly && s.poly.map((q) => [...q]),
    holes: new Map((design.holes || []).filter((h) => h.sid === s.id).map((h) => [h.id, h.pts.map((q) => [...q])])),
  };
}
/** a slat moved by (dx, dy) in the side view, or dz across */
function moveSlat(s, o, dx, dy, dz) {
  const g = snapStep(),
    r = (v) => Math.round(v / g) * g;
  s.x0 = r1(o.x0 + r(dx));
  s.x1 = r1(o.x1 + r(dx));
  s.y0 = r1(o.y0 + r(dy));
  s.y1 = r1(o.y1 + r(dy));
  s.z = r1(clamp(o.z + r(dz), (s.t || design.t) / 2, design.W - (s.t || design.t) / 2));
  if (o.poly) s.poly = o.poly.map(([x, y]) => [r1(x + r(dx)), r1(y + r(dy))]);
  for (const h of design.holes || [])
    if (h.sid === s.id && o.holes) h.pts = o.holes.get(h.id).map(([x, y]) => [r1(x + r(dx)), r1(y + r(dy))]);
}
/** a slat for the 3-D view: a board standing across the side view, laid out as view3d's board (its side-view quad
 *  in the width-height plane, run along the depth) and turned into place, with its holes */
function slat3d(s) {
  const H3 = window.Horn3D,
    T = (s.t || design.t) / 2;
  // a shaped one (s.poly, its outline from the side): built straight in the scene's axes
  if (s.poly && s.poly.length >= 3)
    return H3.slab(
      s.poly,
      (design.holes || []).filter((h) => h.sid === s.id).map((h) => HG.holeOutline(h, 8)),
      s.z - T,
      s.z + T,
    );
  const q = [
      [s.z - T, s.y0],
      [s.z - T, s.y1],
      [s.z + T, s.y1],
      [s.z + T, s.y0],
    ],
    hs = (design.holes || [])
      .filter((h) => h.sid === s.id)
      .map((h) => {
        const o = hole3dPts(
          h.pts.map(([x, y]) => [y, x]),
          h,
        );
        return o && { ...o, x: s.z, y: o.s, cx: o.z };
      })
      .filter(Boolean),
    m = hs.length ? H3.board(q, s.x0, s.x1, hs) : H3.prism(q, s.x0, s.x1);
  // (its coordinates [depth, across, up] back to the scene's [across, depth, up])
  for (const [arr, st] of [
    [m.t, 6],
    [m.l, 3],
  ])
    for (let i = 0; i < arr.length; i += st) {
      const a = arr[i];
      arr[i] = arr[i + 1];
      arr[i + 1] = a;
      if (st === 6) {
        const n = arr[i + 3];
        arr[i + 3] = arr[i + 4];
        arr[i + 4] = n;
      }
    }
  return m;
}
/** a sealed box made ported: where a side panel now runs on past a board it used to end on (the old bottom, a shelf
 *  now), that rabbet corner becomes a dado (Top and Front views), and the rabbet goes on to the board the side panel
 *  ends on now (the new bottom), held as it was. Checked when the boards have moved. */
let carrySig = '';
function carryFlatJoints() {
  if (!design.views || VIEW) return;
  const sig = JSON.stringify([design.panels.map((p) => [p.id, p.x1, p.y1, p.x2, p.y2]), design.W]);
  if (sig === carrySig) return;
  carrySig = sig;
  for (const [ax, fv] of [
    ['x', 'Top'],
    ['y', 'Front'],
  ]) {
    const st = design.views[ax];
    if (!st || !st.joints) continue;
    let vd;
    HG.computeJoints(design);
    const keepSO = SLICE_OFF; // (as it was: this can run inside a section's own build)
    SLICE_OFF = true;
    try {
      vd = viewDesign(fv);
    } finally {
      SLICE_OFF = keepSO;
    }
    const js = HG.computeJoints(vd),
      keys = new Set(js.map((j) => j.key)),
      J = { ...st.joints };
    let ch = false;
    for (const [k, v] of Object.entries(st.joints)) {
      if (k.includes('~') || keys.has(k) || typeof v !== 'string' || !v.startsWith('rabbet:')) continue;
      const ends = k.split('|').map((s) => s.split(':').map(Number)),
        side = ends.find((e) => e[0] < 0),
        brd = ends.find((e) => e[0] >= 0);
      if (!side || !brd || ends.length !== 2) continue;
      const boardHeld = +v.split(':')[1] === brd[0],
        tee = js.find((j) => j.tee && j.key === 'T|' + brd[0] + ':' + brd[1]),
        nc = js.find((j) => !j.tee && [j.a, j.b].some((e) => e.id === side[0] && e.end === side[1]));
      if (!tee || !vd.panels.some((q) => q.id === brd[0])) continue; // (only a board the side now runs past)
      if (J[tee.key] == null) J[tee.key] = 'dado';
      if (nc && J[nc.key] == null) {
        const other = nc.a.id === side[0] ? nc.b.id : nc.a.id;
        J[nc.key] = 'rabbet:' + (boardHeld ? other : side[0]);
        if (J[k + '~bev']) J[nc.key + '~bev'] = J[k + '~bev'];
      }
      delete J[k];
      delete J[k + '~bev'];
      ch = true;
    }
    if (ch) design.views = { ...design.views, [ax]: { ...st, joints: J } };
  }
  HG.computeJoints(design);
}
