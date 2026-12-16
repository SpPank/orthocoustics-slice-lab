// src/app/37-physics.js: System mode's physics. Each copy of each cabinet is a rigid box (its outline's eight-cornered
// bounding box, lying along its bottom board) on the floor and on the cabinets below it. A cabinet falls when it is
// left floating, when its centre of mass is past the edge of what it stands on, or when its bottom isn't flat to the
// ground; it and every cabinet stacked on it then move, the floor and the cabinets under them staying put. The motion is
// played as it happens (the meshes moved, not rebuilt: 35-gpu-flat.js and view3d's model matrices) and, once all is
// still, written into the copies' places (Up, Back, Across, Tilt, Pan, Roll), one Undo away. No settings: it simply
// does what boxes do (on the CPU: a few boxes step far faster there than a round trip to the GPU).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// (function declarations and var only: the drawing can be painted at start-up, before this part has run)
var phys = null, // the running simulation: { bodies, dyn, t, still, raf }
  physSettled = null, // 'cab:copy' -> its place as the last simulation left it (not set off again until it is moved)
  physTimer = 0;

// ---- small 3-D maths (vectors [x, y, z]; 3 x 3 matrices as 9 numbers, row by row; quaternions [w, x, y, z])
function pv(a, b, s = 1) {
  return [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
}
function pdot(a, b) {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}
function pcross(a, b) {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}
function pmv(M, v) {
  return [
    M[0] * v[0] + M[1] * v[1] + M[2] * v[2],
    M[3] * v[0] + M[4] * v[1] + M[5] * v[2],
    M[6] * v[0] + M[7] * v[1] + M[8] * v[2],
  ];
}
function pmtv(M, v) {
  return [
    M[0] * v[0] + M[3] * v[1] + M[6] * v[2],
    M[1] * v[0] + M[4] * v[1] + M[7] * v[2],
    M[2] * v[0] + M[5] * v[1] + M[8] * v[2],
  ];
}
function pmm(A, B) {
  const o = [];
  for (let r = 0; r < 3; r++)
    for (let c = 0; c < 3; c++) o.push(A[3 * r] * B[c] + A[3 * r + 1] * B[3 + c] + A[3 * r + 2] * B[6 + c]);
  return o;
}
function pmT(A) {
  return [A[0], A[3], A[6], A[1], A[4], A[7], A[2], A[5], A[8]];
}
function pqMat(q) {
  const [w, x, y, z] = q;
  return [
    1 - 2 * (y * y + z * z),
    2 * (x * y - w * z),
    2 * (x * z + w * y),
    2 * (x * y + w * z),
    1 - 2 * (x * x + z * z),
    2 * (y * z - w * x),
    2 * (x * z - w * y),
    2 * (y * z + w * x),
    1 - 2 * (x * x + y * y),
  ];
}
function pmatQ(m) {
  const t = m[0] + m[4] + m[8];
  let q;
  if (t > 0) {
    const s = Math.sqrt(t + 1) * 2;
    q = [s / 4, (m[7] - m[5]) / s, (m[2] - m[6]) / s, (m[3] - m[1]) / s];
  } else if (m[0] > m[4] && m[0] > m[8]) {
    const s = Math.sqrt(1 + m[0] - m[4] - m[8]) * 2;
    q = [(m[7] - m[5]) / s, s / 4, (m[1] + m[3]) / s, (m[2] + m[6]) / s];
  } else if (m[4] > m[8]) {
    const s = Math.sqrt(1 + m[4] - m[0] - m[8]) * 2;
    q = [(m[2] - m[6]) / s, (m[1] + m[3]) / s, s / 4, (m[5] + m[7]) / s];
  } else {
    const s = Math.sqrt(1 + m[8] - m[0] - m[4]) * 2;
    q = [(m[3] - m[1]) / s, (m[2] + m[6]) / s, (m[5] + m[7]) / s, s / 4];
  }
  const l = Math.hypot(...q);
  return q.map((v) => v / l);
}

/** every copy of every cabinet shown, as a box: { cab, place, d, piv, cl, B, h (half sizes, mm), p (centre, mm), Q
 *  (its axes in the room: x deep, y up, z across) }. The cabinet's own frame: x deep, y up, z across from the copy's
 *  middle; the box lies along the bottom board (B: that board's slope), so a sloped bottom stands as it would */
function physBodies() {
  const out = [];
  proj.cabs.forEach((c, i) => {
    const d = i === proj.active ? design : c;
    if (!d || !d.panels || !d.panels.length || d.hidden) return;
    const pts = cabOutline(d).concat(feetPts(d)); // (standing on its feet, when it has them)
    if (pts.length < 3) return;
    const lv = d.panels.filter((p) => !p.arc && Math.abs(p.x2 - p.x1) > Math.abs(p.y2 - p.y1)),
      bot = lv.reduce((a, p) => (!a || p.y1 + p.y2 < a.y1 + a.y2 ? p : a), null);
    let al = bot ? Math.atan2(bot.y2 - bot.y1, bot.x2 - bot.x1) : 0;
    if (al > Math.PI / 2) al -= Math.PI;
    if (al < -Math.PI / 2) al += Math.PI;
    if (Math.abs(al) < 1e-4) al = 0;
    const ca = Math.cos(al),
      sa = Math.sin(al);
    let u0 = Infinity,
      u1 = -Infinity,
      w0 = Infinity,
      w1 = -Infinity;
    for (const [x, y] of pts) {
      const u = ca * x + sa * y,
        w = -sa * x + ca * y;
      u0 = Math.min(u0, u);
      u1 = Math.max(u1, u);
      w0 = Math.min(w0, w);
      w1 = Math.max(w1, w);
    }
    // (the pivot copies turn about, as cabRot has it)
    const { px, py, fdir } = cabPivot(d),
      uc = (u0 + u1) / 2,
      wc = (w0 + w1) / 2,
      cl = [ca * uc - sa * wc, sa * uc + ca * wc, 0],
      B = [ca, -sa, 0, sa, ca, 0, 0, 0, 1],
      h = [(u1 - u0) / 2, (w1 - w0) / 2, (d.W || 0) / 2 + (d.t || 18)],
      piv = [px, py, 0],
      // (its weight and where it sits, as Results estimates it: boards, drivers, horns; off the box's middle, in the
      // box's own frame)
      M = cabMass(d),
      off = M.com ? pmtv(B, pv(M.com, cl, -1)) : [0, 0, 0];
    placesOf(d).forEach((q, k) => {
      const R = cabRot(d, k),
        Rot = R ? R.m : [1, 0, 0, 0, 1, 0, 0, 0, 1],
        t = [+q.x || 0, +q.y || 0, (+q.z || 0) + cabZ(d)],
        p = pv(pv(pmv(Rot, pv(cl, piv, -1)), piv), t);
      out.push({ cab: i, place: k, d, piv, cl, B, h, p, Q: pmm(Rot, B), fdir, m: M.kg, off });
    });
  });
  return out;
}
/** a box's eight corners, its lowest and highest point, and its outline from above ([x, z] round it) */
function physShape(b) {
  const V = [];
  for (const sx of [-1, 1])
    for (const sy of [-1, 1])
      for (const sz of [-1, 1]) V.push(pv(b.p, pmv(b.Q, [sx * b.h[0], sy * b.h[1], sz * b.h[2]])));
  b.V = V;
  b.bottom = Math.min(...V.map((v) => v[1]));
  b.top = Math.max(...V.map((v) => v[1]));
  b.plan = window.Horn3D.hull(V.map((v) => [v[0], v[2]]));
  b.com = pv(b.p, pmv(b.Q, b.off || [0, 0, 0])); // (its centre of mass, where its weight sits)
  return b;
}
/** do two outlines from above overlap (more than touching)? */
function physOverlap(A, B) {
  for (const P of [A, B])
    for (let i = 0; i < P.length; i++) {
      const a = P[i],
        c = P[(i + 1) % P.length],
        n = [c[1] - a[1], a[0] - c[0]],
        l = Math.hypot(n[0], n[1]) || 1,
        pr = (Q) => Q.map((q) => (q[0] * n[0] + q[1] * n[1]) / l),
        ra = pr(A),
        rb = pr(B);
      if (Math.max(...ra) <= Math.min(...rb) + 1 || Math.max(...rb) <= Math.min(...ra) + 1) return false;
    }
  return true;
}
function physInside(pt, P) {
  let s = 0;
  for (let i = 0; i < P.length; i++) {
    const a = P[i],
      c = P[(i + 1) % P.length],
      x = (c[0] - a[0]) * (pt[1] - a[1]) - (c[1] - a[1]) * (pt[0] - a[0]);
    if (Math.abs(x) < 1e-9) continue;
    if (s === 0) s = Math.sign(x);
    else if (Math.sign(x) !== s) return false;
  }
  return true;
}
/** is box b in the floor or in another box (more than a millimetre)? */
function physSunk(b, bodies) {
  if (b.bottom < -1) return true;
  const inside = (v, o) => {
    const u = pmtv(o.Q, pv(v, o.p, -1));
    return [0, 1, 2].every((i) => Math.abs(u[i]) < o.h[i] - 1);
  };
  return bodies.some((o) => o !== b && (b.V.some((v) => inside(v, o)) || o.V.some((v) => inside(v, b))));
}
/** which boxes move: those set off (floating, their centre of mass past what holds them up, their bottom not flat)
 *  and every box stacked on one of them; the rest, and the floor, stay put */
function physWhich(bodies, force) {
  const tol = 3, // (mm)
    flat = Math.cos((0.5 * Math.PI) / 180),
    key = (b) => b.cab + ':' + b.place,
    D = new Set();
  bodies.forEach(physShape);
  for (const b of bodies) {
    const d = b.d,
      q = placesOf(d)[b.place];
    if (d.install === 'fly') {
      // (flown: it hangs where it is put, no gravity; only pushed out of what it sits inside, the floor or a cabinet)
      if (physSunk(b, bodies)) {
        b.fly = true;
        D.add(b);
      }
      continue;
    }
    // (left as the last simulation put it: not set off by itself)
    if (physSettled && physSettled.get(key(b)) === JSON.stringify(q)) continue;
    const below = bodies.filter((o) => o !== b && o.top <= b.bottom + tol && physOverlap(b.plan, o.plan)),
      S = Math.max(0, ...below.map((o) => o.top)),
      floating = b.bottom > S + tol,
      level = [0, 1, 2].some((i) => Math.abs(b.Q[3 + i]) >= flat);
    let over = false;
    if (!floating && S > tol) {
      const sup = below.filter((o) => o.top >= S - tol),
        hullOf = window.Horn3D.hull(sup.flatMap((o) => o.plan));
      over = hullOf.length >= 3 && !physInside([b.com[0], b.com[2]], hullOf);
    }
    // (or just dragged and let go: it settles where it was put, whatever holds it)
    const forced = force && force.some((f) => f.i === b.cab && (f.place == null || f.place === b.place));
    if (floating || !level || over || forced) D.add(b);
  }
  // (and every box stacked on a moving one)
  let grew = D.size > 0;
  while (grew) {
    grew = false;
    for (const o of bodies)
      if (
        !D.has(o) &&
        o.d.install !== 'fly' &&
        [...D].some((m) => !m.fly && o.bottom >= m.bottom + tol && physOverlap(o.plan, m.plan))
      ) {
        D.add(o);
        grew = true;
      }
  }
  return D;
}

// ---- the simulation (SI units inside: metres, kilograms, seconds)
var PHYS = {
  g: 9.81,
  rho: 600,
  mu: 3, // (cabinet on cabinet, gripping hard: one stacked on one being moved rides along)
  muFloor: 0.4, // (a cabinet on the floor slides more easily)
  bounce: 0.12, // (a landing a little bouncy: faster than bounceMin m/s, it comes back up at this share of its speed)
  bounceMin: 0.3,
  dt: 1 / 240,
  steps: 4,
  iters: 14,
  beta: 0.2,
  slop: 0.0005,
  tmax: 8,
  push: 0.3,
};
function physStart(bodies, D, noCommit) {
  if (!noCommit) commit(); // (one Undo puts everything back as it was; a drag has its own step already)
  // (a moving box that starts sunk into what is under it, tilted down into it, say: lifted clear first, lowest first,
  // so the fall starts from touching, not from a shove out)
  const tol = 3;
  for (const b of [...D].sort((a, c) => a.bottom - c.bottom)) {
    const below = bodies.filter(
        (o) => o !== b && (!D.has(o) || o.bottom < b.bottom) && o.top <= b.top && physOverlap(b.plan, o.plan),
      ),
      S = Math.max(0, ...below.filter((o) => o.top <= b.bottom + Math.max(tol, b.top - b.bottom)).map((o) => o.top));
    if (b.bottom < S) {
      b.lift = (b.lift || 0) + S - b.bottom; // (mm: a move too, though it comes before the run starts)
      b.p = pv(b.p, [0, S - b.bottom, 0]);
      physShape(b);
    }
  }
  const dyn = [];
  for (const b of bodies) {
    const h = b.h.map((v) => v / 1000);
    // (the body moves about its centre of mass, offm from the box's middle)
    b.offm = (b.off || [0, 0, 0]).map((v) => v / 1000);
    b.x = pv(b.p, pmv(b.Q, b.off || [0, 0, 0])).map((v) => v / 1000);
    b.q = pmatQ(b.Q);
    b.x0 = b.x.slice();
    b.Q0 = b.Q.slice();
    b.hm = h;
    b.dyn = D.has(b);
    if (b.dyn) {
      // (its estimated weight; a box of plain wood when it has none)
      const m = b.m > 0 ? b.m : PHYS.rho * 8 * h[0] * h[1] * h[2],
        o = b.offm,
        // (the box's inertia about its middle, moved to the centre of mass)
        I = [0, 1, 2].map((i) => {
          const j = (i + 1) % 3,
            k = (i + 2) % 3;
          return (m * (h[j] ** 2 + h[k] ** 2)) / 3 + m * (o[j] ** 2 + o[k] ** 2);
        });
      b.im = 1 / m;
      // (a flown one doesn't turn: only pushed clear)
      b.iI = b.fly ? [0, 0, 0] : I.map((v) => 1 / v);
      b.v = [0, 0, 0];
      b.w = [0, 0, 0];
      dyn.push(b);
    } else b.im = 0;
  }
  phys = { bodies, dyn, t: 0, still: 0 };
  phys.raf = requestAnimationFrame(physFrame);
}
/** a body's inverse inertia in the room (its axes turned) times v */
function physIw(b, v) {
  if (!b.im || (b.kin && !b.gr)) return [0, 0, 0];
  const l = pmtv(b.R, v);
  return pmv(b.R, [l[0] * b.iI[0], l[1] * b.iI[1], l[2] * b.iI[2]]);
}
function physVelAt(b, r) {
  return b.im ? pv(b.v, pcross(b.w, r)) : [0, 0, 0];
}
/** the contacts: each box's corners in the floor or in another box (the nearest face pushes it out), both ways */
function physContacts(P) {
  const C = [],
    corners = (b) => {
      const V = [];
      for (const sx of [-1, 1])
        for (const sy of [-1, 1])
          for (const sz of [-1, 1])
            V.push(pv(b.x, pmv(b.R, [sx * b.hm[0] - b.offm[0], sy * b.hm[1] - b.offm[1], sz * b.hm[2] - b.offm[2]])));
      return V;
    },
    // (points along each of its twelve edges too, every 4 cm or so: an edge lying across another box's face, a
    // cabinet set over the edge of the one below, is held there, not only its corners)
    edgePts = (b) => {
      const P = [];
      for (let ax = 0; ax < 3; ax++) {
        const L = 2 * b.hm[ax],
          n = Math.min(16, Math.max(1, Math.floor(L / 0.04)));
        for (const s1 of [-1, 1])
          for (const s2 of [-1, 1])
            for (let k = 1; k < n; k++) {
              const l = [0, 0, 0],
                i = (ax + 1) % 3,
                j = (ax + 2) % 3;
              l[ax] = -b.hm[ax] + (L * k) / n;
              l[i] = s1 * b.hm[i];
              l[j] = s2 * b.hm[j];
              P.push(pv(b.x, pmv(b.R, pv(l, b.offm, -1))));
            }
      }
      return P;
    },
    inBox = (v, o) => {
      const u = pmtv(o.R, pv(pv(v, o.x, -1), pmv(o.R, o.offm))); // (from the box's middle: the centre of mass less offm)
      let best = Infinity,
        ax = -1;
      for (let i = 0; i < 3; i++) {
        const dd = o.hm[i] - Math.abs(u[i]);
        if (dd <= 0) return null;
        if (dd < best) ((best = dd), (ax = i));
      }
      const n = [o.R[ax], o.R[3 + ax], o.R[6 + ax]].map((c) => c * Math.sign(u[ax] || 1));
      return { n, d: best };
    };
  for (const b of P.bodies) b.R = pqMat(b.q);
  for (const b of P.bodies) {
    b.C = corners(b);
    b.CE = b.C.concat(edgePts(b));
  }
  for (const a of P.dyn) {
    for (const v of a.C) if (v[1] < 0) C.push({ a, b: null, p: v, n: [0, 1, 0], d: -v[1] });
    for (const o of P.bodies) {
      if (o === a || (o.dyn && o.cab * 1000 + o.place < a.cab * 1000 + a.place)) continue; // (each moving pair once)
      for (const v of a.CE) {
        const k = inBox(v, o);
        if (k) C.push({ a, b: o, p: v, n: k.n, d: k.d });
      }
      for (const v of o.CE) {
        const k = inBox(v, a);
        if (k) C.push({ a, b: o, p: v, n: k.n.map((c) => -c), d: k.d });
      }
    }
  }
  return C;
}
function physStep(P, dt) {
  for (const b of P.dyn) if (!b.fly) b.v[1] -= PHYS.g * dt; // (one held too: it hangs from where it is held)
  // (a box held by the pointer moves as the pointer does, every step. What it runs into and it share the push by
  // weight, as two things meeting do: a 16 kg top pushed into a 52 kg sub moves on at 16/68 of the pointer's speed and
  // takes the sub with it at that speed; the sub held, it moves on at 52/68 and the top goes ahead of it. A box being
  // pushed doesn't keep the speed from the last step (it is pushed, not thrown), and slides on what it stands on
  // while pushed. It doesn't turn; nothing goes through anything)
  for (const b of P.dyn) {
    if (b.kin && b.vd) {
      // (the point it was picked up by moves with the pointer, pulled there by the hand; the rest of it, with its own
      // weight and inertia, swings about that point: as the pointer speeds up, slows or turns, as it is knocked, and
      // under its weight (it hangs from where it is held), the swing dying out as a held thing's does)
      b.R = pqMat(b.q);
      const r = pmv(b.R, b.gr || [0, 0, 0]),
        dl = pv(b.vd, pv(b.v, pcross(b.w, r)), -1),
        // (what an impulse at that point does to its speed there, along each axis: the columns of K)
        K = [0, 1, 2].map((i) => {
          const e = [0, 0, 0];
          e[i] = 1;
          return pv(
            e.map((x) => x * b.im),
            pcross(physIw(b, pcross(r, e)), r),
          );
        }),
        J = physSolve3(K, dl);
      b.v = pv(b.v, J, b.im);
      b.w = pv(b.w, physIw(b, pcross(r, J)));
    } else if (b.pushN) {
      const k = pdot(b.v, b.pushN);
      if (k > 0) b.v = pv(b.v, b.pushN, -k);
    }
    b.pushN = null;
  }
  if (P.vibe) physShake(P, dt); // (sound playing: the cones push their cabinets)
  // (a contact between two things that can't move does nothing)
  const imOf = (b) => (b && b.im ? b.im : 0),
    C = physContacts(P).filter((c) => imOf(c.a) || imOf(c.b));
  // (how deep a flown one still is in something: it is done once clear)
  P.flyPen = Math.max(0, ...C.filter((c) => c.a.fly).map((c) => c.d));
  // (what the held box runs into side-on is being pushed, away from it; one standing on it, or under it, isn't: that
  // one is carried, or carries it, by friction)
  const pushed = new Set();
  for (const c of C) {
    const o = c.a.kin ? c.b : c.b && c.b.kin ? c.a : null;
    if (!o || o.kin || !o.im || Math.abs(c.n[1]) >= 0.5) continue;
    pushed.add(o);
    o.pushN = pv(o.pushN || [0, 0, 0], c.n, o === c.a ? 1 : -1);
  }
  for (const o of pushed) {
    const l = Math.hypot(...o.pushN);
    o.pushN = l > 1e-9 ? o.pushN.map((v) => v / l) : null;
  }
  for (const c of C) {
    c.a.touch = true;
    if (c.b) c.b.touch = true;
    c.ra = pv(c.p, c.a.x, -1);
    c.rb = c.b ? pv(c.p, c.b.x, -1) : null;
    const n = c.n,
      t1 = Math.abs(n[0]) < 0.9 ? pcross(n, [1, 0, 0]) : pcross(n, [0, 1, 0]),
      l1 = Math.hypot(...t1);
    c.t = [t1.map((v) => v / l1)];
    c.t.push(pcross(n, c.t[0]));
    // (the held box and what it pushes: moved, not turned, by the push, so the two share it by weight alone)
    c.hard = !!(c.a.kin || (c.b && c.b.kin));
    // (the held one does turn: about where it was picked up, as it is knocked)
    const turn = (b, r, dir) => (c.hard && !b.kin ? 0 : pdot(dir, pcross(physIw(b, pcross(r, dir)), r))),
      km = (dir) => imOf(c.a) + turn(c.a, c.ra, dir) + (imOf(c.b) ? imOf(c.b) + turn(c.b, c.rb, dir) : 0);
    c.kn = km(n);
    c.kt = c.t.map(km);
    // (one held by the pointer and pressed into something: out again at once, not eased out)
    c.bias = Math.min(c.hard ? 4 : PHYS.push, ((c.hard ? 0.8 : PHYS.beta) / dt) * Math.max(0, c.d - PHYS.slop));
    c.jn = 0;
    c.jt = [0, 0];
    // (a pushed box slides on what it stands on: the push, not the floor's grip, says how far it goes)
    c.slide = (pushed.has(c.a) && c.n[1] > 0.5) || (c.b && pushed.has(c.b) && c.n[1] < -0.5);
    const vn0 = pdot(pv(physVelAt(c.a, c.ra), c.b ? physVelAt(c.b, c.rb) : [0, 0, 0], -1), c.n);
    c.bounce = vn0 < -PHYS.bounceMin ? -PHYS.bounce * vn0 : 0;
  }
  const push = (c, J) => {
    if (imOf(c.a)) {
      c.a.v = pv(c.a.v, J, c.a.im);
      if (!c.hard || c.a.kin) c.a.w = pv(c.a.w, physIw(c.a, pcross(c.ra, J)));
    }
    if (imOf(c.b)) {
      c.b.v = pv(c.b.v, J, -c.b.im);
      if (!c.hard || c.b.kin) c.b.w = pv(c.b.w, physIw(c.b, pcross(c.rb, J)), -1);
    }
  };
  for (let it = 0; it < PHYS.iters; it++)
    for (const c of C) {
      const rel = () => pv(physVelAt(c.a, c.ra), c.b ? physVelAt(c.b, c.rb) : [0, 0, 0], -1);
      let vr = rel(),
        dj = (-pdot(vr, c.n) + Math.max(c.bias, c.bounce)) / c.kn;
      const jn = Math.max(0, c.jn + dj);
      dj = jn - c.jn;
      c.jn = jn;
      if (dj)
        push(
          c,
          c.n.map((v) => v * dj),
        );
      vr = rel();
      for (let k = 0; k < 2; k++) {
        let dt2 = -pdot(vr, c.t[k]) / c.kt[k];
        const lim = c.slide ? 0 : (c.b ? PHYS.mu : PHYS.muFloor) * c.jn, // (no other body: the floor)
          jt = Math.max(-lim, Math.min(lim, c.jt[k] + dt2));
        dt2 = jt - c.jt[k];
        c.jt[k] = jt;
        if (dt2)
          push(
            c,
            c.t[k].map((v) => v * dt2),
          );
      }
    }
  for (const b of P.dyn) {
    b.x = pv(b.x, b.v, dt);
    if (b.kin && !b.gr) continue;
    const [w, x, y, z] = b.q,
      [p, q, r] = b.w;
    b.q = [
      w + 0.5 * dt * (-p * x - q * y - r * z),
      x + 0.5 * dt * (p * w + q * z - r * y),
      y + 0.5 * dt * (q * w + r * x - p * z),
      z + 0.5 * dt * (r * w + p * y - q * x),
    ];
    const l = Math.hypot(...b.q);
    b.q = b.q.map((v) => v / l);
    // (touching something, a box rocks and slides less: wood on wood isn't springy)
    const touch = b.touch;
    const kd = dt * 240; // (the same per second however finely time is cut)
    b.v = b.v.map((v) => v * Math.pow(touch ? 0.992 : 0.999, kd));
    // (held: the hand steadies it, its swing dies out soon once nothing knocks it)
    b.w = b.w.map((v) => v * Math.pow(b.kin ? 0.98 : touch ? 0.96 : 0.995, kd));
    b.touch = false;
    if (b.fly) {
      b.v = [0, 0, 0];
      b.w = [0, 0, 0];
    } // (pushed, it stops: it hangs, it doesn't drift)
  }
}
function physFrame() {
  const P = phys;
  if (!P) return;
  // (left System mode, or another project opened: dropped where it is, nothing written)
  if (appMode() === 'cabinet' || P.bodies.some((b) => b.d !== design && !proj.cabs.includes(b.d))) {
    phys = null;
    physUnshow();
    return draw();
  }
  // (the boxes held by the pointer: moving this frame to where it has taken them)
  if (P.grab && !P.grab.done) {
    const d = physGrabDelta(P.grab);
    const fdt = PHYS.steps * PHYS.dt;
    for (const b of P.dyn)
      if (b.kin) {
        // (it moves as the pointer moved, this frame: what stands on it is carried by friction, and slides when
        // the hand is quicker than friction can follow; what is in the way and it share the push, by weight)
        b.vd = pv(d, P.grab.d0 || [0, 0, 0], -1).map((v) => v / fdt);
      }
    P.grab.d0 = d;
  }
  // (shaking: time cut finely enough to follow it, sixteen steps a cycle or so)
  if (P.vibe && !(typeof NZ !== 'undefined' && NZ && NZ.on)) P.vibe = null; // (the sound stopped: it settles)
  const T = PHYS.steps * PHYS.dt,
    n = P.vibe ? Math.min(64, Math.max(PHYS.steps, Math.ceil(T * 16 * P.vibe.fm))) : PHYS.steps;
  for (let s = 0; s < n; s++) physStep(P, T / n);
  P.t += T;
  const slow = P.dyn.every((b) => Math.hypot(...b.v) < 0.004 && Math.hypot(...b.w) < 0.02);
  P.still = slow && !(P.flyPen > 0.0015) ? P.still + 1 : 0;
  // (drawn only once something has moved enough to see, or is coming back: shaking alone is far under a pixel)
  const seen = P.dyn.some((b) => Math.hypot(...pv(b.x, b.x0, -1)) > 1e-4 || physTurned(b) > 2e-4);
  if (seen || P.shown || !P.vibe) physShow();
  P.shown = seen;
  const held = (P.grab && !P.grab.done) || !!P.vibe;
  if (held) P.t = 0; // (no time limit while held)
  if (!held && ((P.still > 24 && P.t > 0.3) || P.t > PHYS.tmax)) return physEnd();
  P.raf = requestAnimationFrame(physFrame);
}
/** a moving box's movement from where it started, in the 3-D scene's frame (across, deep, up; mm): a 4 x 4 matrix,
 *  column by column (null: it hasn't moved) */
function physModel(cab, place) {
  const P = phys;
  if (!P) return null;
  const b = P.dyn.find((o) => o.cab === cab && o.place === (place || 0));
  if (!b) return null;
  const sd = (room && room.side) || 1,
    Rd = pmm(pqMat(b.q), pmT(b.Q0)),
    // (the scene's frame from the room's: across = sd z, deep = x, up = y)
    A = [0, 0, sd, 1, 0, 0, 0, 1, 0],
    L = pmm(pmm(A, Rd), pmT(A)),
    T = pv(
      pmv(
        A,
        b.x.map((v) => v * 1000),
      ),
      pmv(
        L,
        pmv(
          A,
          b.x0.map((v) => v * 1000),
        ),
      ),
      -1,
    );
  return new Float32Array([L[0], L[3], L[6], 0, L[1], L[4], L[7], 0, L[2], L[5], L[8], 0, T[0], T[1], T[2], 1]);
}
/** the frame drawn: every 3-D view's meshes moved, the flat views redrawn (they ask physModel themselves) */
function physShow() {
  const cabOf = (k) =>
    k.startsWith('other:')
      ? +k.slice(6)
      : /^(panel|arc|side|driver|tube|slat|lining|foot):/.test(k)
        ? proj.active
        : null;
  for (const v of VPS)
    if (is3d(v) && v.v3 && v.v3.setModels) {
      v.v3.setModels((key, place) => {
        const c = key ? cabOf(key) : null;
        return c == null ? null : physModel(c, place);
      });
      v.v3.render();
    }
  draw();
}
/** all still (or out of time): each moved box's place written (Up, Back, Across, Tilt, Pan, Roll) */
function physEnd() {
  const P = phys;
  if (!P) return;
  cancelAnimationFrame(P.raf);
  phys = null;
  // (a drag's own move first: the held cabinets start from where they were let go, the physics' result beside that)
  if (P.grab && (P.grab.du || P.grab.dv)) for (const q of P.grab.list) sysFlatMove(q.i, P.grab.du, P.grab.dv, q.place);
  physSettled = physSettled || new Map();
  // (shaken while sound played: only what moved enough to matter is written, one Undo step for it)
  const moved = P.dyn.filter(
    (b) =>
      // (after shaking: only a walk you could measure, half a millimetre across the floor or a twentieth of a
      // degree, not its settling into what holds it)
      (P.vibeSession
        ? Math.hypot(b.x[0] - b.x0[0], b.x[2] - b.x0[2]) > 5e-4 || physTurned(b) > 8.7e-4
        : Math.hypot(...pv(b.x, b.x0, -1)) > 5e-5 || physTurned(b) > 1.7e-4) ||
      // (one dragged: written where it ended up, not where the pointer let go, if something was in the way)
      (P.grab && P.grab.list.some((f) => f.i === b.cab && (f.place == null || f.place === b.place))) ||
      // (lifted clear before the run, and nothing more: that lift is written, or it starts sunk again and again)
      b.lift > 0.05,
  );
  if (P.vibeSession && moved.length) commit();
  for (const b of P.dyn) {
    if (!moved.includes(b)) {
      physSettled.set(b.cab + ':' + b.place, JSON.stringify(placesOf(b.d)[b.place]));
      continue;
    }
    const Qn = pqMat(b.q),
      Rot = pmm(Qn, pmT(b.B)),
      pmm2 = pv(b.x, pmv(Qn, b.offm), -1).map((v) => v * 1000), // (the box's middle)
      t = pv(pv(pmm2, b.piv, -1), pmv(Rot, pv(b.cl, b.piv, -1)), -1),
      // (the turn as roll, then tilt, then pan, as cabRot builds it)
      th = Math.asin(Math.max(-1, Math.min(1, Rot[3]))),
      ph = Math.atan2(Rot[6], Rot[0]),
      R0 = rotM({ ct: Math.cos(th), st: Math.sin(th), cp: Math.cos(ph), sp: Math.sin(ph) }),
      Rr = pmm(pmT(R0), Rot),
      rr = Math.atan2(Rr[7], Rr[4]),
      deg = (a) => Math.round(((a * 180) / Math.PI) * 100) / 100,
      q0 = ownPlaces(b.d)[b.place];
    // (kept beside the starting place, not over it: the System panel keeps showing the start; edited, this goes)
    q0.sim = {
      x: Math.round(t[0] * 100) / 100,
      y: Math.round(t[1] * 100) / 100,
      z: Math.round((t[2] - cabZ(b.d)) * 100) / 100,
      tilt: deg(th) * (b.fdir > 0 ? 1 : -1),
      pan: deg(ph) * b.fdir,
      roll: deg(rr),
      of: placeSig(b.d, q0),
    };
    physSettled.set(b.cab + ':' + b.place, JSON.stringify(placesOf(b.d)[b.place]));
  }
  // (resting a hair into what holds it, as contacts do: set exactly on it)
  try {
    const all = physBodies().map(physShape);
    for (const b of all) {
      if (!moved.some((o) => o.cab === b.cab && o.place === b.place)) continue;
      const below = all.filter((o) => o !== b && o.top <= b.bottom + 3 && physOverlap(b.plan, o.plan)),
        S = Math.max(0, ...below.map((o) => o.top)),
        lift = S - b.bottom;
      const q = ownPlaces(b.d)[b.place].sim;
      if (!q) continue;
      if (lift > 0 && lift < 3) q.y = Math.round(((+q.y || 0) + lift) * 100) / 100;
      // (landed square on one cabinet and within an inch of its middle: set on its middle, front to back and across)
      const sup = below.filter((o) => o.top >= S - 3),
        flat = Math.cos((0.5 * Math.PI) / 180);
      if (S > 3 && sup.length === 1 && Math.abs(b.Q[4]) >= flat) {
        const o = sup[0],
          dx = o.p[0] - b.p[0],
          dz = o.p[2] - b.p[2];
        if (Math.hypot(dx, dz) < 25.4) {
          q.x = Math.round(((+q.x || 0) + dx) * 100) / 100;
          q.z = Math.round(((+q.z || 0) + dz) * 100) / 100;
        }
      }
      physSettled.set(b.cab + ':' + b.place, JSON.stringify(placesOf(b.d)[b.place]));
    }
  } catch (e) {}
  physUnshow();
  saveProject();
  changed();
}
/** a drag in a 2-D view as the physics' hand: the cabinets dragged (list: [{ i, place }]) move with the pointer, nothing
 *  pushing them; what stands on them moves as it would, carried by friction or not. false: nothing to hold (flown) */
function physGrab(list, fv, at) {
  if (appMode() === 'cabinet') return false;
  if (phys) physEnd();
  const bodies = physBodies(),
    held = bodies.filter(
      (b) => b.d.install !== 'fly' && list.some((f) => f.i === b.cab && (f.place == null || f.place === b.place)),
    );
  if (!held.length) return false;
  const D = physWhich(bodies, list);
  for (const b of bodies) if (b.d.install !== 'fly') D.add(b); // (anything it runs into is shoved, not gone through)
  for (const b of held) {
    D.add(b);
    b.kin = true;
  }
  physStart(bodies, D, true);
  for (const b of held) {
    b.k0 = b.x.slice();
    b.w = [0, 0, 0];
    b.gr = [0, 0, 0]; // (where it is held, from its centre of mass, in its own frame: its middle, unless picked up there)
  }
  // (the one clicked: held by the point under the pointer, at its own depth, so a knock turns it about that point)
  if (at && isFinite(at.u) && isFinite(at.v)) {
    const A = sysAxes(fv),
      sd = (room && room.side) || 1,
      mesh = (x) => [sd * x[2] * 1000, x[0] * 1000, x[1] * 1000],
      mine = held.filter((b) => b.cab === at.i && (at.place == null || b.place === at.place)),
      dist = (b) => {
        const P = mesh(b.x);
        return Math.hypot(pdot(A.U, P) - at.u, pdot(A.V, P) - at.v);
      },
      b = mine.sort((p, q) => dist(p) - dist(q))[0];
    if (b) {
      const P = mesh(b.x),
        du = at.u - pdot(A.U, P),
        dv = at.v - pdot(A.V, P),
        g = pv(pv(P, A.U, du), A.V, dv);
      b.gr = pmtv(pqMat(b.q), pv([g[1] / 1000, g[2] / 1000, g[0] / sd / 1000], b.x, -1));
    }
  }
  phys.grab = { fv, list, du: 0, dv: 0, done: false };
  if (physVibeWanted()) physVibeOn(phys);
  return true;
}
/** the pointer's move so far (view units) as a move in the room (metres: deep, up, across) */
function physGrabDelta(g) {
  const A = sysAxes(g.fv),
    sd = (room && room.side) || 1,
    dm = [0, 1, 2].map((i) => A.U[i] * g.du + A.V[i] * g.dv);
  return [dm[1] / 1000, dm[2] / 1000, dm[0] / sd / 1000];
}
/** let go: the held cabinets fall, settle or slide on from where they are, with the speed they had */
function physRelease(du, dv) {
  const P = phys;
  if (!P || !P.grab) return;
  P.grab.du = du;
  P.grab.dv = dv;
  P.grab.done = true;
  for (const b of P.dyn)
    if (b.kin) {
      b.kin = false;
      b.vd = null;
      b.gr = null;
      b.v = b.v.map((v) => v * 0.3); // (put down, not thrown)
      b.w = b.w.map((v) => v * 0.3);
    }
}
/** System mode, after anything moved: anything to set off? (soon: once the change has settled in) */
var physForce = null; // (cabinets just dragged: they settle where they were let go)
function physSoon(force) {
  if (phys && phys.vibeSession && !phys.grab && appMode() !== 'cabinet') physDrop(); // (shaking: from the edit on)
  if (appMode() === 'cabinet' || phys) return;
  if (force) physForce = [...(physForce || []), ...force];
  clearTimeout(physTimer);
  physTimer = setTimeout(() => {
    if (appMode() === 'cabinet' || phys) return;
    const f = physForce;
    physForce = null;
    try {
      const bodies = physBodies(),
        D = physWhich(bodies, f);
      if (D.size) physStart(bodies, D);
      physVibeSync(); // (and shaking while sound plays)
    } catch (e) {
      console.warn('physics', e);
    }
  }, 60);
}

/** how far a box has turned since it started (radians) */
function physTurned(b) {
  const Rd = pmm(pqMat(b.q), pmT(b.Q0));
  return Math.acos(Math.max(-1, Math.min(1, (Rd[0] + Rd[4] + Rd[8] - 1) / 2)));
}
/** the 3-D views back to the cabinets' own places (the simulation's boxes no longer shown) */
function physUnshow() {
  for (const v of VPS) if (is3d(v) && v.v3 && v.v3.setModels) v.v3.setModels(null);
}
/** the running simulation stopped where it is, nothing written */
function physDrop() {
  if (!phys) return;
  cancelAnimationFrame(phys.raf);
  phys = null;
  physUnshow();
}

// ---- shaking. While sound plays in System mode, every cone pushes its cabinet back as it moves: the reaction to its
// moving mass, Mmd ω² x, along the driver's axis, at the driver. x is the cone's excursion from the acoustic solve
// at the cabinet's Power (its DSP included), at the frequency in 20-200 Hz where the drivers together push hardest (a
// steady sine there: the worst case). The box's weight and inertia (Results' estimate) set how far it moves; friction
// and what stands on it do the rest. Opposed drivers cancel, as they do.
var physVibes = new Map(); // a cabinet's solve -> its shake: { f (Hz), F: [{ p (mm), n, re, im (N) }] }
function physVibeOf(d) {
  const SV = otherSolved(d);
  if (!SV) return null;
  if (physVibes.has(SV)) return physVibes.get(SV);
  let best = null;
  FREQS.forEach((f, i) => {
    if (f < 20 || f > 200) return;
    const s = SV.S[i],
      w = 2 * Math.PI * f,
      H = HC.scl(HC.dspH(SV.dsp, f), SV.k * Math.SQRT2), // (its amp at Power, through its DSP; peak, not RMS)
      F = [];
    SV.P2.drivers.forEach((o, k) => {
      const q = (d.drivers || []).find((v) => v.id === (o.raw || {}).id),
        L = q ? Math.hypot(q.nx || 0, q.ny || 0) : 0;
      if (!L || !s.drv || !s.drv[k] || !s.drv[k].x || !(o.c && o.c.Mmd > 0)) return;
      const X = HC.mul(s.drv[k].x, H),
        m = o.c.Mmd * w * w;
      F.push({ p: [+q.x || 0, +q.y || 0], n: [(q.nx || 0) / L, (q.ny || 0) / L], re: X.r * m, im: X.i * m });
    });
    const sum = (j, c) => F.reduce((a, v) => a + v.n[j] * v[c], 0),
      mag = Math.sqrt(sum(0, 're') ** 2 + sum(0, 'im') ** 2 + sum(1, 're') ** 2 + sum(1, 'im') ** 2);
    if (F.length && (!best || mag > best.mag)) best = { f, F, mag };
  });
  if (physVibes.size > 20) physVibes.clear();
  physVibes.set(SV, best);
  return best;
}
/** sound playing in System mode? */
function physVibeWanted() {
  return typeof NZ !== 'undefined' && !!NZ && !!NZ.on && appMode() !== 'cabinet';
}
/** each moving box's shake, in its own frame (from its centre of mass, metres) */
function physVibeOn(P) {
  let fm = 0;
  for (const b of P.dyn) {
    b.vib = null;
    if (b.fly) continue;
    const V = physVibeOf(b.d);
    if (!V) continue;
    const Bt = pmT(b.B);
    b.vib = {
      w: 2 * Math.PI * V.f,
      F: V.F.map((F) => ({
        n: pmv(Bt, [F.n[0], F.n[1], 0]),
        r: pv(
          pmv(Bt, pv([F.p[0], F.p[1], 0], b.cl, -1)).map((v) => v / 1000),
          b.offm,
          -1,
        ),
        re: F.re,
        im: F.im,
      })),
    };
    fm = Math.max(fm, V.f);
  }
  P.vibe = fm ? { fm, t: 0 } : null;
}
/** one step's push from the cones, at the drivers, the way each box now faces */
function physShake(P, dt) {
  const t = P.vibe.t;
  P.vibe.t += dt;
  for (const b of P.dyn) {
    if (!b.vib || b.kin || b.fly) continue;
    const R = (b.R = pqMat(b.q)),
      c = Math.cos(b.vib.w * t),
      s = Math.sin(b.vib.w * t);
    for (const F of b.vib.F) {
      const a = (F.re * c - F.im * s) * dt,
        J = pmv(R, F.n).map((v) => v * a);
      b.v = pv(b.v, J, b.im);
      b.w = pv(b.w, physIw(b, pcross(pmv(R, F.r), J)));
    }
  }
}
/** sound started or stopped: shaking on (every cabinet standing on the ground moves) or off (it settles, then is
 *  written) */
function physVibeSync() {
  if (!physVibeWanted()) {
    if (phys && phys.vibe) phys.vibe = null;
    return;
  }
  if (phys) {
    if (!phys.vibe) physVibeOn(phys);
    return;
  }
  try {
    const bodies = physBodies(),
      D = physWhich(bodies);
    for (const b of bodies) if (b.d.install !== 'fly') D.add(b);
    if (!D.size) return;
    physStart(bodies, D, true);
    phys.vibeSession = true;
    physVibeOn(phys);
  } catch (e) {
    console.warn('physics', e);
  }
}

/** x with K x = y (K: three columns) */
function physSolve3(K, y) {
  const [a, b, c] = K,
    det = (u, v, w) => pdot(u, pcross(v, w)),
    D = det(a, b, c);
  if (Math.abs(D) < 1e-12) return [0, 0, 0];
  return [det(y, b, c) / D, det(a, y, c) / D, det(a, b, y) / D];
}
