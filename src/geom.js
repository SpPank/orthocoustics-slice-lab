/* HornSim geometry — turns a 2-D side view made of panels into an acoustic network.
 *
 *  design = {
 *    W: internal width (mm), t: panel thickness (mm),
 *    panels:     [{id, x1,y1,x2,y2, t?}]          board centre-lines (mm, y up)
 *    boundaries: [{id, x1,y1,x2,y2}]               virtual air dividers (no thickness)
 *    paths:      [{id, pts:[{x,y}], loss, ecStart, ecEnd}]   air paths (centre-lines)
 *    drivers:    [{id, x,y, nx,ny, key, n, wiring, disp}]   driver on a baffle, facing (nx,ny)
 *    space, eg, losses ...
 *  }
 *  analyse(design, lib) -> { net, regions, paths, driverInfo, warnings, ... }
 */
(function (root) {
  'use strict';
  const SAMPLE = 8; // mm between area samples along a path
  const FAN = [-60, -45, -30, -15, 0, 15, 30, 45, 60].map((d) => (d * Math.PI) / 180);
  const MAXRAY = 6000;

  const len = (x, y) => Math.hypot(x, y);

  // ---------------- corner joints ----------------
  // CUTS: board id -> {1: line, 2: line}; a line {x, y, dx, dy} is where that end of the board is cut.
  let CUTS = new Map();
  /** the corner blocks the last computeJoints made: {key, ids: [through board, other], pts: the triangle} */
  let BLOCKS = [];
  /** the rabbets' strips the last computeJoints made: {key, id: the board the rabbet is cut in, other, pts} (that board
   *  stops at the other's inside face; its outer half runs on to the other's outside face as this strip) */
  let PIECES = [];
  function lineHit(ax, ay, adx, ady, l) {
    // line a + s*(adx,ady) with cut line l
    const den = adx * l.dy - ady * l.dx;
    if (Math.abs(den) < 1e-9) return null;
    const s = ((l.x - ax) * l.dy - (l.y - ay) * l.dx) / den;
    return { x: ax + adx * s, y: ay + ady * s };
  }
  function panelQuad(p, tDef) {
    const t = (p.t || tDef) / 2;
    const dx = p.x2 - p.x1,
      dy = p.y2 - p.y1,
      L = len(dx, dy) || 1;
    const ux = dx / L,
      uy = dy / L,
      nx = -uy * t,
      ny = ux * t;
    const q = [
      { x: p.x1 + nx, y: p.y1 + ny },
      { x: p.x2 + nx, y: p.y2 + ny },
      { x: p.x2 - nx, y: p.y2 - ny },
      { x: p.x1 - nx, y: p.y1 - ny },
    ];
    const cut = p.id != null && CUTS.get(p.id);
    if (cut) {
      const lim = Math.max(6 * t, 40, 0.5 * L); // (a shallow mitre's points sit well back along the board)
      for (const [end, iA, iB, ex, ey] of [
        [1, 0, 3, p.x1, p.y1],
        [2, 1, 2, p.x2, p.y2],
      ]) {
        const l = cut[end];
        if (!l) continue;
        const a = lineHit(ex + nx, ey + ny, ux, uy, l),
          b = lineHit(ex - nx, ey - ny, ux, uy, l);
        if (a && b && len(a.x - ex, a.y - ey) < lim && len(b.x - ex, b.y - ey) < lim) {
          q[iA] = a;
          q[iB] = b;
        }
      }
      // a short board cut at both ends whose cuts cross inside it: that face would fold back on itself (a bow-tie with
      // a stray triangle), so it ends where the two cut lines meet
      if (cut[1] && cut[2]) {
        const X = lineHit(cut[1].x, cut[1].y, cut[1].dx, cut[1].dy, cut[2]);
        if (X)
          for (const [a0, a1] of [
            [0, 1],
            [3, 2],
          ])
            if ((q[a1].x - q[a0].x) * ux + (q[a1].y - q[a0].y) * uy < 0) {
              q[a0] = { ...X };
              q[a1] = { ...X };
            }
      }
    }
    return q;
  }
  /** A board's outline with its bevelled corners (p.bev, set from a corner's right-click menu): panelQuad's four
   *  corners, each bevelled one replaced by its cut. p.bev['1+'] is the corner at end 1 on the +normal face ('1-', '2+',
   *  '2-' the others): {mm: how far the cut reaches along the board's end from the corner;
   *  ang: the cut's angle to the board's long face, 15 to 75 degrees; shape: 0 round to 1 straight}. Convex, so
   *  pointInQuad and quadEdges take it as they take a quad. */
  function panelOutline(p, tDef) {
    const q = panelQuad(p, tDef);
    if (!p.bev) return q;
    const out = [];
    q.forEach((c, i) => {
      // (cornerCut leaves an end cut to fit a joint alone, but for a mitre's outer corner)
      const cut = cornerCut(p, tDef, i, q);
      if (cut) out.push(...cut);
      else out.push(c);
    });
    return out;
  }
  /** Corner i's frame and its bevel's two ends: {c: the square corner, ex: along the board into it, ey: across it,
   *  into it, a: how far the cut reaches along the end, b: along the long face, T, L, fwd: the cut runs A -> B in the
   *  outline}. a and b are 0 when the corner is square. */
  function cornerFrame(p, tDef, i, q) {
    q = q || panelQuad(p, tDef);
    const key = ['1+', '2+', '2-', '1-'][i],
      b0 = (p.bev && p.bev[key]) || null,
      T = p.t || tDef,
      L = len(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L,
      nx = -uy,
      ny = ux,
      C = [
        [[ux, uy], [-nx, -ny], true],
        [[-ux, -uy], [-nx, -ny], false],
        [[-ux, -uy], [nx, ny], true],
        [[ux, uy], [nx, ny], false],
      ],
      [ex, ey, fwd] = C[i];
    // an end cut to fit a joint: only a mitre's outer corner (the one the cut leans out to) can be bevelled, as one
    // corner shared by both boards; the other board's face runs off it mirrored in the mitre line
    const plain = p.id != null ? panelQuad({ ...p, id: null }, tDef) : q,
      pair = [3, 2, 1, 0][i],
      cutEnd = [i, pair].some((k) => len(q[k].x - plain[k].x, q[k].y - plain[k].y) > 0.01),
      jc = p.id != null && CUTS.get(p.id),
      jl = jc && jc[i === 0 || i === 3 ? 1 : 2];
    if (cutEnd && jl && jl.through && (i === 0 || i === 1 ? 1 : -1) !== jl.inner) {
      // a through board's outside corner: its end runs along the other board's outside face, so the bevel's end side
      // follows that (slanted) end, at most its whole length
      const I = q[pair],
        el = len(I.x - q[i].x, I.y - q[i].y) || 1,
        e = [(I.x - q[i].x) / el, (I.y - q[i].y) / el];
      let a = 0,
        b = 0;
      if (b0 && b0.mm > 0) {
        const th = (Math.max(15, Math.min(75, b0.ang || 45)) * Math.PI) / 180;
        a = b0.mm;
        b = a / Math.tan(th);
        const sc = Math.min(1, el / a, (0.45 * L) / b);
        a *= sc;
        b *= sc;
      }
      return { key, bev: b0, c: q[i], ex, ey: e, a, b, T: el, L, fwd };
    }
    if (cutEnd) {
      if (!(jl && jl.miter)) return { key, bev: b0, c: q[i], ex, ey, a: 0, b: 0, T, L, fwd, blocked: true }; // butt
      const I = q[pair],
        vx = I.x - q[i].x,
        vy = I.y - q[i].y,
        along = vx * ex[0] + vy * ex[1];
      if (!(along > 0.5)) return { key, bev: b0, c: q[i], ex, ey, a: 0, b: 0, T, L, fwd, blocked: true };
      const ml = len(vx, vy) || 1,
        m = [vx / ml, vy / ml],
        dm = ex[0] * m[0] + ex[1] * m[1],
        exB = [2 * dm * m[0] - ex[0], 2 * dm * m[1] - ex[1]], // the other board's face, from the corner
        bis = [ex[0] + exB[0], ex[1] + exB[1]],
        bl = len(bis[0], bis[1]) || 1,
        cosHalf = Math.max(0.2, (ex[0] * bis[0] + ex[1] * bis[1]) / bl);
      // (no limit but the board's own length)
      const most = 0.45 * L;
      let a = b0 && b0.mm > 0 ? Math.min(b0.mm, 0.45 * L, most) : 0;
      return {
        key,
        bev: b0,
        c: q[i],
        ex,
        ey: [bis[0] / bl, bis[1] / bl], // inward along the joint's bisector (the size is dragged along it)
        a,
        b: a,
        T,
        L,
        fwd,
        mitre: { exB, m, k: 1 / cosHalf, most }, // k: a leg's length per unit along the bisector; most: the largest
      };
    }
    let a = 0,
      b = 0;
    if (b0 && b0.mm > 0) {
      const th = (Math.max(15, Math.min(75, b0.ang || 45)) * Math.PI) / 180;
      a = b0.mm;
      b = a / Math.tan(th);
      const sc = Math.min(1, T / a, (0.45 * L) / b);
      a *= sc;
      b *= sc;
    }
    return { key, bev: b0, c: q[i], ex, ey, a, b, T, L, fwd };
  }
  /** The points of corner i's bevel (0: end 1 +normal face, 1: end 2 +normal, 2: end 2 -normal, 3: end 1 -normal), in
   *  the outline's order, or null when that corner is square. */
  function cornerCut(p, tDef, i, q) {
    const F = cornerFrame(p, tDef, i, q);
    if (F.blocked || !F.bev || !(F.a > 0)) return null;
    if (F.mitre) return mitreCut(F);
    const { c, ex, ey, a, b, fwd } = F,
      b0 = F.bev;
    const s = b0.shape == null ? 1 : Math.max(0, Math.min(1, b0.shape)),
      A = { x: c.x + ey[0] * a, y: c.y + ey[1] * a }, // (on the end, a from the corner)
      B = { x: c.x + ex[0] * b, y: c.y + ex[1] * b }; // (on the long face, b from it)
    // round (s 0): a NURBS arc with the corner its middle point, weighted sin(half the corner's angle): tangent to the
    // end and the face, and where it reaches as far along each (ang 45) a true circle, whatever the angle between them
    // (a board cut to a slant at a joint too); toward straight (s 1) the middle point goes to the chord's middle and its
    // weight to 1, the line from A to B (as bevelCurve's)
    const w0 = Math.sqrt(Math.max(0, (1 - (ex[0] * ey[0] + ex[1] * ey[1])) / 2)),
      pts =
        s >= 1
          ? [A, B]
          : nurbs.arc(
              A,
              { x: c.x + ((A.x + B.x) / 2 - c.x) * s, y: c.y + ((A.y + B.y) / 2 - c.y) * s },
              B,
              w0 + (1 - w0) * s,
            );
    return fwd ? pts : pts.reverse();
  }
  /** A mitre's outer corner bevelled: a chamfer (or round) from this board's face to the other's, each a from the
   *  corner, kept on this board's side of the mitre line; the points run from the mitre line to this board's face,
   *  in the outline's order. */
  function mitreCut(F) {
    const { c, ex, a, fwd } = F,
      { exB, m } = F.mitre,
      s = F.bev.shape == null ? 1 : Math.max(0, Math.min(1, F.bev.shape)),
      P1 = { x: c.x + ex[0] * a, y: c.y + ex[1] * a },
      side = (v) => (v.x - c.x) * m[1] - (v.y - c.y) * m[0],
      mine = Math.sign(side(P1)) || 1,
      pts = [];
    for (const v of bevelCurve(c, ex, exB, a, s)) {
      if (Math.sign(side(v)) === mine || side(v) === 0) pts.push(v);
      else {
        // where it crosses the mitre line
        const u = pts[pts.length - 1],
          su = side(u),
          sv = side(v),
          f = su / (su - sv);
        pts.push({ x: u.x + (v.x - u.x) * f, y: u.y + (v.y - u.y) * f });
        break;
      }
    }
    // pts run from this board's face to the mitre line: the outline wants end -> long face when fwd
    const uniq = pts.filter((v, k) => !k || len(v.x - pts[k - 1].x, v.y - pts[k - 1].y) > 1e-6);
    return fwd ? uniq.reverse() : uniq;
  }
  const JOINT_TYPES = ['auto', 'miter', 'square']; // plus 'through:<board id>' and 'butt:<board id>'
  /** Find board ends that meet at a corner and work out how they are cut.
   *  auto: the board closest to the grid direction runs through to the outside corner; the other butts into
   *  its face, its end cut parallel to that face. Two square boards: the horizontal one runs through. */
  function computeJoints(design) {
    CUTS = new Map();
    BLOCKS = [];
    PIECES = [];
    const tDef = design.t,
      out = [],
      overrides = design.joints || {};
    const tol = 0.75 * tDef + 2;
    const fr = (p) => {
      const L = len(p.x2 - p.x1, p.y2 - p.y1) || 1;
      return { L, ux: (p.x2 - p.x1) / L, uy: (p.y2 - p.y1) / L, t: p.t || tDef };
    };
    const ends = [];
    for (const p of design.panels)
      for (const e of [1, 2])
        ends.push({
          p,
          e,
          x: e === 1 ? p.x1 : p.x2,
          y: e === 1 ? p.y1 : p.y2,
          fx: e === 1 ? p.x2 : p.x1,
          fy: e === 1 ? p.y2 : p.y1,
        });
    const used = new Set();
    const setCut = (id, end, line) => {
      if (!CUTS.has(id)) CUTS.set(id, {});
      CUTS.get(id)[end] = line;
    };
    const face = (P, f, side) => ({
      x: P.x1 - (f.uy * side * f.t) / 2,
      y: P.y1 + (f.ux * side * f.t) / 2,
      dx: f.ux,
      dy: f.uy,
    });
    const sideOf = (P, f, x, y) => Math.sign(f.ux * (y - P.y1) - f.uy * (x - P.x1)) || 1;
    const gridDev = (f) => Math.min(Math.abs(f.ux), Math.abs(f.uy)); // 0 = horizontal or vertical
    for (let i = 0; i < ends.length; i++)
      for (let j = i + 1; j < ends.length; j++) {
        const A = ends[i],
          B = ends[j];
        if (A.p.id === B.p.id || used.has(A.p.id + ':' + A.e) || used.has(B.p.id + ':' + B.e)) continue;
        if (len(A.x - B.x, A.y - B.y) > tol) continue;
        const fa = fr(A.p),
          fb = fr(B.p);
        if (Math.abs(fa.ux * fb.uy - fa.uy * fb.ux) < 0.15) continue; // (nearly) in line: not a corner
        const ka = A.p.id + ':' + A.e,
          kb = B.p.id + ':' + B.e,
          key = ka < kb ? ka + '|' + kb : kb + '|' + ka;
        used.add(ka);
        used.add(kb);
        const type = overrides[key] || 'auto';
        let resolved = type;
        // (a corner block: the boards meet as auto has them, with a block glued in the inside corner)
        if (type === 'auto' || type === 'block') {
          const da = gridDev(fa),
            db = gridDev(fb);
          let throughA;
          if (Math.abs(da - db) < 0.02)
            throughA = Math.abs(fa.uy) <= Math.abs(fb.uy); // both equally square: horizontal runs through
          else throughA = da < db;
          resolved = 'through:' + (throughA ? A.p.id : B.p.id);
          // a bevelled end keeps its shape: that board runs through and keeps its own end, the other butts onto it
          const bevelled = (E) => !!(E.p.bev && (E.p.bev[E.e + '+'] || E.p.bev[E.e + '-']));
          if (bevelled(A) !== bevelled(B)) resolved = 'butt:' + (bevelled(A) ? A.p.id : B.p.id);
        }
        const j0 = {
          key,
          type,
          resolved,
          x: (A.x + B.x) / 2,
          y: (A.y + B.y) / 2,
          a: { id: A.p.id, end: A.e },
          b: { id: B.p.id, end: B.e },
        };
        out.push(j0);
        // which face of each board looks toward the other board's body
        const sA = sideOf(A.p, fa, B.fx, B.fy),
          sB = sideOf(B.p, fb, A.fx, A.fy);
        if (type === 'block' || (design.blocks && design.blocks[key])) {
          // a corner block, whatever the joint: a triangle in the inside corner, its legs twice a board's thickness
          // along each inside face; ids[0] the board it is drawn (and run across the width) with: the one that runs
          // through, else the first
          const fA = face(A.p, fa, sA),
            I = lineHit(fA.x, fA.y, fA.dx, fA.dy, face(B.p, fb, sB));
          if (I) {
            const leg = (E, f) => {
                const l = (Math.sign((E.fx - E.x) * f.ux + (E.fy - E.y) * f.uy) || 1) * 2 * tDef;
                return { x: I.x + f.ux * l, y: I.y + f.uy * l };
              },
              tid = /^(through|butt|rabbet):/.test(resolved) ? +resolved.split(':')[1] : A.p.id,
              pts = [I, leg(A, fa), leg(B, fb)];
            BLOCKS.push({ key, ids: tid === B.p.id ? [B.p.id, A.p.id] : [A.p.id, B.p.id], pts });
            j0.block = pts;
          }
        }
        if (resolved === 'square') continue;
        if (resolved === 'miter') {
          const inner = lineHit(face(A.p, fa, sA).x, face(A.p, fa, sA).y, fa.ux, fa.uy, face(B.p, fb, sB));
          const outer = lineHit(face(A.p, fa, -sA).x, face(A.p, fa, -sA).y, fa.ux, fa.uy, face(B.p, fb, -sB));
          if (!inner || !outer) continue;
          const L = len(outer.x - inner.x, outer.y - inner.y) || 1;
          const line = {
            x: inner.x,
            y: inner.y,
            dx: (outer.x - inner.x) / L,
            dy: (outer.y - inner.y) / L,
            miter: true, // (its outer corner can be bevelled across both boards)
          };
          setCut(A.p.id, A.e, line);
          setCut(B.p.id, B.e, line);
        } else {
          const tid = +resolved.split(':')[1];
          const T = tid === A.p.id ? A : B,
            U = T === A ? B : A,
            ft = T === A ? fa : fb,
            fu = T === A ? fb : fa;
          const sT = T === A ? sA : sB,
            sU = T === A ? sB : sA;
          // the butting board stops flush against the through board's face; in a rabbet, halfway into it (it is
          // drawn over the through board, so that one shows the step)
          if (resolved.startsWith('rabbet:')) setCut(U.p.id, U.e, { ...face(T.p, ft, 0), butt: true, rabbet: true });
          else setCut(U.p.id, U.e, { ...face(T.p, ft, sT), butt: true });
          // through: runs on to the butting board's outside face (its corner on side sT, inside the joint, is covered;
          // the other, outside, can be bevelled); butt: keeps its own square end
          if (resolved.startsWith('rabbet:')) {
            // a rabbet: T stops at U's inside face, and its outer half runs on to U's outside face as a strip (no two
            // boards share any of the space, so no faces lie on each other)
            setCut(T.p.id, T.e, { ...face(U.p, fu, sU), butt: true });
            const L1 = face(T.p, ft, 0),
              L2 = face(T.p, ft, -sT),
              M1 = face(U.p, fu, sU),
              M2 = face(U.p, fu, -sU),
              hit = (L, M) => lineHit(L.x, L.y, L.dx, L.dy, M),
              pts = [hit(L1, M1), hit(L1, M2), hit(L2, M2), hit(L2, M1)];
            if (pts.every(Boolean)) {
              const pc = { key, id: T.p.id, other: U.p.id, pts };
              // its outside corner bevelled (overrides[key + '~bev']): one cut across the strip and the other board
              pc.cut = rabbetCut(pts, overrides[key + '~bev'], ft.t, fu.t, ft.L, fu.L);
              PIECES.push(pc);
            }
          } else if (!resolved.startsWith('butt:'))
            setCut(T.p.id, T.e, { ...face(U.p, fu, -sU), through: true, inner: sT });
        }
      }
    // consecutive pieces of one curved board (p.arc): mitre them on the bisector so the bend is one continuous band
    {
      const byArc = new Map();
      for (const p of design.panels)
        if (p.arc != null) {
          if (!byArc.has(p.arc)) byArc.set(p.arc, []);
          byArc.get(p.arc).push(p);
        }
      for (const segs of byArc.values()) {
        segs.sort((u, v) => u.seg - v.seg);
        for (let i = 0; i + 1 < segs.length; i++) {
          const p1 = segs[i],
            p2 = segs[i + 1],
            k1 = p1.id + ':2',
            k2 = p2.id + ':1';
          if (used.has(k1) || used.has(k2)) continue;
          const f1 = fr(p1),
            f2 = fr(p2),
            mx = f1.ux + f2.ux,
            my = f1.uy + f2.uy,
            L = len(mx, my) || 1;
          const line = { x: p1.x2, y: p1.y2, dx: -my / L, dy: mx / L };
          setCut(p1.id, 2, line);
          setCut(p2.id, 1, line);
          used.add(k1);
          used.add(k2);
        }
      }
    }
    // T-joints: a board end that lands on the face of another board (away from that board's ends) is cut at the
    // angle of that face, so an angled board sits flush (e.g. a 45° corner deflector between the top and the back)
    for (const U of ends) {
      const ku = U.p.id + ':' + U.e;
      if (used.has(ku)) continue;
      const fu = fr(U.p);
      let best = null;
      for (const T of design.panels) {
        if (T.id === U.p.id) continue;
        const ft = fr(T);
        if (Math.abs(fu.ux * ft.uy - fu.uy * ft.ux) < 0.15) continue; // running alongside: no T
        const along = (U.x - T.x1) * ft.ux + (U.y - T.y1) * ft.uy;
        const across = (U.x - T.x1) * -ft.uy + (U.y - T.y1) * ft.ux;
        if (along < -1 || along > ft.L + 1) continue;
        if (Math.abs(across) > ft.t / 2 + 0.6 * fu.t + 1) continue;
        if (!best || Math.abs(across) < best.d) best = { T, ft, d: Math.abs(across) };
      }
      if (!best) continue;
      const key = 'T|' + ku,
        type = overrides[key] || 'auto';
      used.add(ku);
      out.push({
        key,
        type,
        resolved: type === 'square' || type === 'dado' ? type : 'flush',
        tee: true,
        x: U.x,
        y: U.y,
        a: { id: U.p.id, end: U.e },
        b: { id: best.T.id, end: 0 },
      });
      if (type === 'square') continue;
      const sT = sideOf(best.T, best.ft, U.fx, U.fy); // the face of T that looks at U's body
      // flush to its face, or in a dado: halfway into the board (drawn over it, so that one shows the groove)
      if (type === 'dado') setCut(U.p.id, U.e, { ...face(best.T, best.ft, 0), butt: true, rabbet: true });
      else setCut(U.p.id, U.e, { ...face(best.T, best.ft, sT), butt: true });
    }
    return out;
  }
  function quadEdges(q) {
    return q.map((a, i) => [a, q[(i + 1) % q.length]]); // any convex outline (a quad, or one with bevelled corners)
  }
  function pointInQuad(q, x, y) {
    let sgn = 0;
    for (let i = 0; i < q.length; i++) {
      const a = q[i],
        b = q[(i + 1) % q.length];
      const c = (b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x);
      if (c !== 0) {
        const s = c > 0 ? 1 : -1;
        if (sgn === 0) sgn = s;
        else if (s !== sgn) return false;
      }
    }
    return true;
  }
  function raySeg(ox, oy, rx, ry, a, b) {
    const ex = b.x - a.x,
      ey = b.y - a.y;
    const den = rx * ey - ry * ex;
    if (Math.abs(den) < 1e-12) return Infinity;
    const wx = a.x - ox,
      wy = a.y - oy;
    const t = (wx * ey - wy * ex) / den;
    const u = (wx * ry - wy * rx) / den;
    return t > 1e-6 && u >= -1e-9 && u <= 1 + 1e-9 ? t : Infinity;
  }
  /** castRay, also giving the wall segment hit */
  function castHit(walls, ox, oy, rx, ry) {
    let t = Infinity,
      seg = null;
    for (const w of walls) {
      const v = raySeg(ox, oy, rx, ry, w[0], w[1]);
      if (v < t) {
        t = v;
        seg = w;
      }
    }
    return { t, seg };
  }
  function castRay(walls, ox, oy, rx, ry) {
    let best = Infinity;
    for (const w of walls) {
      // cheap bbox reject
      const t = raySeg(ox, oy, rx, ry, w[0], w[1]);
      if (t < best) best = t;
    }
    return best;
  }

  /** polyline helpers */
  function polyLength(pts) {
    let L = 0;
    for (let i = 1; i < pts.length; i++) L += len(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
    return L;
  }
  function pointAt(pts, s) {
    let acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        L = len(b.x - a.x, b.y - a.y);
      if (s <= acc + L || i === pts.length - 1) {
        const u = L > 0 ? Math.min(1, Math.max(0, (s - acc) / L)) : 0;
        return {
          x: a.x + (b.x - a.x) * u,
          y: a.y + (b.y - a.y) * u,
          tx: (b.x - a.x) / (L || 1),
          ty: (b.y - a.y) / (L || 1),
          seg: i - 1,
        };
      }
      acc += L;
    }
    return { x: pts[0].x, y: pts[0].y, tx: 1, ty: 0, seg: 0 };
  }
  function project(pts, x, y) {
    let best = { d: Infinity, s: 0 },
      acc = 0;
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1],
        b = pts[i],
        ex = b.x - a.x,
        ey = b.y - a.y,
        L2 = ex * ex + ey * ey,
        L = Math.sqrt(L2);
      let u = L2 > 0 ? ((x - a.x) * ex + (y - a.y) * ey) / L2 : 0;
      u = Math.max(0, Math.min(1, u));
      const px = a.x + ex * u,
        py = a.y + ey * u,
        d = len(x - px, y - py);
      if (d < best.d) best = { d, s: acc + u * L, x: px, y: py };
      acc += L;
    }
    return best;
  }

  /** Measure cross-section height along a path by fanned ray casts to the walls. */
  function measurePath(path, walls, quads) {
    const pts = path.pts,
      Ltot = polyLength(pts);
    const out = { L: Ltot, samples: [], bad: [] };
    if (pts.length < 2 || Ltot < 1) return out;
    // sample positions: uniform + vertices
    const ss = new Set();
    const n = Math.max(2, Math.ceil(Ltot / SAMPLE));
    for (let i = 0; i <= n; i++) ss.add(+((Ltot * i) / n).toFixed(3));
    let acc = 0;
    for (let i = 1; i < pts.length - 1; i++) {
      acc += len(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      ss.add(+acc.toFixed(3));
    }
    const sList = [...ss].sort((a, b) => a - b);
    acc = 0;
    const vertS = [0];
    for (let i = 1; i < pts.length; i++) {
      acc += len(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
      vertS.push(acc);
    }
    for (const s of sList) {
      const P = pointAt(pts, s);
      let tx = P.tx,
        ty = P.ty;
      // at a vertex use the bisector direction
      const vi = vertS.findIndex((v) => Math.abs(v - s) < 1e-3);
      if (vi > 0 && vi < pts.length - 1) {
        const a = pts[vi - 1],
          b = pts[vi],
          c = pts[vi + 1];
        const l1 = len(b.x - a.x, b.y - a.y) || 1,
          l2 = len(c.x - b.x, c.y - b.y) || 1;
        let bx = (b.x - a.x) / l1 + (c.x - b.x) / l2,
          by = (b.y - a.y) / l1 + (c.y - b.y) / l2;
        const bl = len(bx, by);
        if (bl > 1e-6) {
          tx = bx / bl;
          ty = by / bl;
        }
      }
      const nLx = -ty,
        nLy = tx;
      const inside = quads.some((q) => pointInQuad(q, P.x, P.y));
      const side = (nx, ny) => {
        let best = Infinity;
        for (const f of FAN) {
          const c = Math.cos(f),
            sn = Math.sin(f);
          const rx = nx * c - ny * sn,
            ry = nx * sn + ny * c;
          const d = castRay(walls, P.x, P.y, rx, ry);
          if (d < best) best = d;
        }
        return best;
      };
      const dL = side(nLx, nLy),
        dR = side(-nLx, -nLy);
      // straight-normal hits for drawing / barrier lines
      const dL0 = castRay(walls, P.x, P.y, nLx, nLy),
        dR0 = castRay(walls, P.x, P.y, -nLx, -nLy);
      out.samples.push({ s, x: P.x, y: P.y, tx, ty, nx: nLx, ny: nLy, dL, dR, dL0, dR0, inside });
      if (inside) out.bad.push(s);
    }
    // repair open sides (no wall within reach) from neighbours
    const S = out.samples;
    const okv = (v) => isFinite(v) && v < MAXRAY;
    for (const key of ['dL', 'dR']) {
      for (let i = 0; i < S.length; i++) {
        if (!okv(S[i][key])) {
          let j = i - 1;
          while (j >= 0 && !okv(S[j][key])) j--;
          let k = i + 1;
          while (k < S.length && !okv(S[k][key])) k++;
          S[i][key] = j >= 0 ? S[j][key] : k < S.length ? S[k][key] : 50;
          S[i].open = true;
        }
      }
    }
    for (const smp of S) {
      smp.h = smp.inside ? 1 : Math.max(1, smp.dL + smp.dR);
    }
    return out;
  }

  // ---------------- raster region labelling ----------------
  function makeGrid(design, extraLines, cellOverride) {
    const xs = [],
      ys = [];
    for (const p of design.panels) {
      xs.push(p.x1, p.x2);
      ys.push(p.y1, p.y2);
    }
    for (const b of design.boundaries || []) {
      xs.push(b.x1, b.x2);
      ys.push(b.y1, b.y2);
    }
    for (const p of design.paths || [])
      for (const q of p.pts) {
        xs.push(q.x);
        ys.push(q.y);
      }
    if (!xs.length) return null;
    const pad = 80;
    const x0 = Math.min(...xs) - pad,
      x1 = Math.max(...xs) + pad,
      y0 = Math.min(...ys) - pad,
      y1 = Math.max(...ys) + pad;
    const span = Math.max(x1 - x0, y1 - y0);
    const c = cellOverride || Math.max(2, Math.min(8, span / 700));
    const nx = Math.ceil((x1 - x0) / c),
      ny = Math.ceil((y1 - y0) / c);
    const g = { x0, y0, c, nx, ny, lab: new Int32Array(nx * ny) };
    const tDef = design.t;
    // panels (conservative: expanded by half a cell)
    for (const p of design.panels) {
      const t = (p.t || tDef) + c;
      const dx = p.x2 - p.x1,
        dy = p.y2 - p.y1,
        L = len(dx, dy) || 1,
        ux = dx / L,
        uy = dy / L;
      const e = c * 0.5;
      const q = panelOutline(
        { id: p.id, bev: p.bev, x1: p.x1 - ux * e, y1: p.y1 - uy * e, x2: p.x2 + ux * e, y2: p.y2 + uy * e, t },
        t,
      );
      fillQuad(g, q);
    }
    for (const b of [...BLOCKS, ...PIECES]) fillQuad(g, b.pts); // (corner blocks and rabbets' strips are wood)
    // a weight-saving hole the middle of the width passes through opens its board there, as the drawing shows it: the
    // air either side is one space
    for (const h of design.holes || []) {
      const p = h.pid != null && design.panels.find((q) => q.id === h.pid && q.arc == null);
      if (!p) continue;
      const L = len(p.x2 - p.x1, p.y2 - p.y1) || 1,
        ux = (p.x2 - p.x1) / L,
        uy = (p.y2 - p.y1) / L,
        v = (p.t || tDef) / 2 + c,
        at = (a, w) => ({ x: p.x1 + ux * a - uy * w, y: p.y1 + uy * a + ux * w });
      for (const [a, b] of holeGaps(design, h)) fillQuad(g, [at(a, -v), at(b, -v), at(b, v), at(a, v)], 0);
    }
    const lines = [...(design.boundaries || []), ...(extraLines || [])];
    for (const b of lines) {
      const dx = b.x2 - b.x1,
        dy = b.y2 - b.y1,
        L = len(dx, dy) || 1,
        ux = dx / L,
        uy = dy / L,
        e = c;
      fillQuad(g, panelQuad({ x1: b.x1 - ux * e, y1: b.y1 - uy * e, x2: b.x2 + ux * e, y2: b.y2 + uy * e }, c * 1.6));
    }
    return g;
  }
  /** where the middle of the width crosses hole h: its spans along the board [[s0, s1], ...] */
  function holeGaps(design, h) {
    const zs = design.W / 2,
      O = holeOutline(h),
      xs = [];
    O.forEach((A, i) => {
      const B = O[(i + 1) % O.length];
      if (A[1] > zs !== B[1] > zs) xs.push(A[0] + ((zs - A[1]) * (B[0] - A[0])) / (B[1] - A[1]));
    });
    xs.sort((a, b) => a - b);
    const out = [];
    for (let i = 0; i + 1 < xs.length; i += 2) out.push([xs[i], xs[i + 1]]);
    return out;
  }
  function fillQuad(g, q, val = -1) {
    const minx = Math.min(...q.map((p) => p.x)),
      maxx = Math.max(...q.map((p) => p.x));
    const miny = Math.min(...q.map((p) => p.y)),
      maxy = Math.max(...q.map((p) => p.y));
    const i0 = Math.max(0, Math.floor((minx - g.x0) / g.c)),
      i1 = Math.min(g.nx - 1, Math.ceil((maxx - g.x0) / g.c));
    const j0 = Math.max(0, Math.floor((miny - g.y0) / g.c)),
      j1 = Math.min(g.ny - 1, Math.ceil((maxy - g.y0) / g.c));
    for (let j = j0; j <= j1; j++)
      for (let i = i0; i <= i1; i++) {
        const x = g.x0 + (i + 0.5) * g.c,
          y = g.y0 + (j + 0.5) * g.c;
        if (pointInQuad(q, x, y)) g.lab[j * g.nx + i] = val;
      }
  }
  // Fiberglass from its bulk density (kg/m3), glass 2500 kg/m3, fibres 6 um across:
  //  wt    = thermal relaxation of the air in it, 8 alpha / L'^2 with L' = r (1 - s) / s (Champoux-Allard; s = solid share)
  //  sigma = flow resistivity (Pa s/m2), Bies & Hansen: 27.3 (rho / rho_f)^1.53 eta / d^2
  function fiberProps(kg) {
    const rho = typeof kg === 'number' && kg > 0 ? kg : { light: 8, std: 16, dense: 32 }[kg] || 16;
    const s = Math.min(0.2, rho / 2500),
      r = 3e-6,
      Lt = (r * (1 - s)) / s;
    return { kg: rho, wt: (8 * 2.16e-5) / (Lt * Lt), sigma: (27.3 * Math.pow(s, 1.53) * 1.81e-5) / (6e-6 * 6e-6) };
  }
  /** a side panel's lining (pid -1 / -2): its rectangle on the panel in the side view's x and y (unset: the cabinet's
   *  whole inside, its boards' outline less a board's thickness) */
  function linRectOf(design, ln) {
    if (!(ln.pid < 0)) return null;
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const p of design.panels || [])
      for (const v of panelOutline(p, design.t)) {
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
    if (!isFinite(x0)) return null;
    const t = design.t,
      a = ln.x0 != null ? ln.x0 : x0 + t,
      b = ln.x1 != null ? ln.x1 : x1 - t,
      c = ln.y0 != null ? ln.y0 : y0 + t,
      d = ln.y1 != null ? ln.y1 : y1 - t;
    return { x0: Math.min(a, b), x1: Math.max(a, b), y0: Math.min(c, d), y1: Math.max(c, d) };
  }
  /** lining thickness (mm, 0 = none) on the board face that a wall point (x, y) lies on, with its density */
  function liningAt(design, x, y) {
    for (const ln of design.linings || []) {
      const p = ln.pid > 0 && design.panels.find((q) => q.id === ln.pid);
      if (!p) continue;
      const t = p.t || design.t,
        L = Math.hypot(p.x2 - p.x1, p.y2 - p.y1) || 1,
        ux = (p.x2 - p.x1) / L,
        uy = (p.y2 - p.y1) / L,
        nx = -uy,
        ny = ux,
        o = (ln.side * t) / 2;
      const ax = p.x1 + nx * o,
        ay = p.y1 + ny * o,
        u = (x - ax) * ux + (y - ay) * uy,
        // (as far along its board as it runs)
        a0 = ln.a0 != null ? ln.a0 : 0,
        a1 = ln.a1 != null ? ln.a1 : L;
      if (u < Math.min(a0, a1) - 2 || u > Math.max(a0, a1) + 2) continue;
      if (Math.abs((x - ax) * nx + (y - ay) * ny) < 4) return ln;
    }
    return null;
  }
  /** A path's sample at s: the sample itself where there is one, otherwise interpolated between its neighbours. */
  function sampleAt(S, s) {
    let i = 0;
    while (i < S.length - 1 && S[i].s < s - 1e-6) i++;
    const b = S[i],
      a = S[i - 1];
    if (!a || Math.abs(b.s - s) <= 1e-6 || b.s <= a.s) return b;
    const u = (s - a.s) / (b.s - a.s),
      mix = (k) => (isFinite(a[k]) && isFinite(b[k]) ? a[k] + (b[k] - a[k]) * u : a[k]);
    return {
      ...a,
      s,
      x: mix('x'),
      y: mix('y'),
      h: mix('h'),
      dL: mix('dL'),
      dR: mix('dR'),
      dL0: mix('dL0'),
      dR0: mix('dR0'),
      inside: a.inside && b.inside,
    };
  }

  /** The air inside the raster's wall cells, per region (mm²). The raster draws boards half a cell fat so regions stay
   *  sealed; each wall cell next to a region is sampled 4 x 4 against the boards' true outlines, and each air sample
   *  goes to the nearest region cell beside it. Barrier lines have no thickness, so the air under one is split
   *  between its two sides. */
  function regionEdgeAir(g, quads, nLabels) {
    const out = new Float64Array(nLabels),
      c = g.c,
      SUB = 4,
      dA = (c * c) / (SUB * SUB);
    const boxes = quads.map((q) => {
      const xs = q.map((p) => p.x),
        ys = q.map((p) => p.y);
      return [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    });
    const near = [];
    for (let k = 0; k < g.lab.length; k++) {
      if (g.lab[k] !== -1) continue;
      const i = k % g.nx,
        j = (k - i) / g.nx;
      near.length = 0;
      for (let dj = -1; dj <= 1; dj++)
        for (let di = -1; di <= 1; di++) {
          const ii = i + di,
            jj = j + dj;
          if ((di || dj) && ii >= 0 && jj >= 0 && ii < g.nx && jj < g.ny && g.lab[jj * g.nx + ii] >= 1)
            near.push(ii, jj, g.lab[jj * g.nx + ii]);
        }
      if (!near.some((v, n) => n % 3 === 2 && v >= 2)) continue;
      const x0 = g.x0 + i * c,
        y0 = g.y0 + j * c,
        cand = [];
      quads.forEach((q, n) => {
        const b = boxes[n];
        if (b[0] <= x0 + c && b[1] >= x0 && b[2] <= y0 + c && b[3] >= y0) cand.push(q);
      });
      for (let sj = 0; sj < SUB; sj++)
        for (let si = 0; si < SUB; si++) {
          const x = x0 + ((si + 0.5) * c) / SUB,
            y = y0 + ((sj + 0.5) * c) / SUB;
          if (cand.some((q) => pointInQuad(q, x, y))) continue;
          let best = Infinity,
            lab = 0;
          for (let n = 0; n < near.length; n += 3) {
            const d = (g.x0 + (near[n] + 0.5) * c - x) ** 2 + (g.y0 + (near[n + 1] + 0.5) * c - y) ** 2;
            if (d < best) {
              best = d;
              lab = near[n + 2];
            }
          }
          if (lab >= 2) out[lab] += dA;
        }
    }
    return out;
  }
  function cellOf(g, x, y) {
    const i = Math.floor((x - g.x0) / g.c),
      j = Math.floor((y - g.y0) / g.c);
    if (i < 0 || j < 0 || i >= g.nx || j >= g.ny) return -2;
    return j * g.nx + i;
  }
  function flood(g, start, label) {
    if (start < 0 || g.lab[start] !== 0) return 0;
    const st = [start];
    g.lab[start] = label;
    let n = 0;
    while (st.length) {
      const k = st.pop();
      n++;
      const i = k % g.nx,
        j = (k - i) / g.nx;
      if (i > 0 && g.lab[k - 1] === 0) {
        g.lab[k - 1] = label;
        st.push(k - 1);
      }
      if (i < g.nx - 1 && g.lab[k + 1] === 0) {
        g.lab[k + 1] = label;
        st.push(k + 1);
      }
      if (j > 0 && g.lab[k - g.nx] === 0) {
        g.lab[k - g.nx] = label;
        st.push(k - g.nx);
      }
      if (j < g.ny - 1 && g.lab[k + g.nx] === 0) {
        g.lab[k + g.nx] = label;
        st.push(k + g.nx);
      }
    }
    return n;
  }
  function labelAt(g, x, y) {
    const k = cellOf(g, x, y);
    return k < 0 ? 1 : g.lab[k];
  }

  /** Find the nearest labelled air cell to (x,y) along direction (dx,dy), up to maxd mm. */
  function probe(g, x, y, dx, dy, startd, maxd) {
    for (let d = startd; d <= maxd; d += g.c * 0.5) {
      const l = labelAt(g, x + dx * d, y + dy * d);
      if (l !== -1) return { label: l, x: x + dx * d, y: y + dy * d };
    }
    return { label: -1 };
  }

  /** Map a point inside a path's channel to its position s along the path: pick the sample whose
   *  measured cross-section line passes through the point (handles folded legs lying side by side). */
  function projectToChannel(P, x, y) {
    let best = null;
    for (const q of P.m.samples) {
      const rx = x - q.x,
        ry = y - q.y;
      const u = rx * q.tx + ry * q.ty,
        v = rx * q.nx + ry * q.ny;
      const inside = v <= q.dL + 6 && v >= -q.dR - 6;
      const score = Math.abs(u) + (inside ? 0 : 1e6 + Math.abs(v));
      if (!best || score < best.score) best = { score, q, u };
    }
    if (!best) return project(P.src.pts, x, y);
    // the nearest sample, moved along the path by the point's offset from it (samples are ~8 mm apart)
    const { q, u } = best,
      s = Math.max(0, Math.min(P.m.L, q.s + u)),
      du = s - q.s;
    return { score: best.score, s, x: q.x + du * q.tx, y: q.y + du * q.ty };
  }

  // ---------------- part roles ----------------
  const ROLES = [
    'baffle',
    'top',
    'bottom',
    'back',
    'front',
    'horn wall',
    'fold divider',
    'throat wall',
    'mouth lip',
    'port wall',
    'chamber divider',
    'brace',
    'deflector',
    'cleat / mount',
    'other',
  ];
  /** Deduce what each board does from what touches its two faces. Human labels override (handled by the UI). */
  function inferParts(design, ctx) {
    const { g, regions, paths, driverInfo, quads } = ctx;
    const t = design.t;
    // cabinet bounding box + which way is "front" (where sound leaves)
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const q of quads)
      for (const v of q) {
        x0 = Math.min(x0, v.x);
        x1 = Math.max(x1, v.x);
        y0 = Math.min(y0, v.y);
        y1 = Math.max(y1, v.y);
      }
    const cx = (x0 + x1) / 2,
      cy = (y0 + y1) / 2;
    let fx = 0,
      fy = 0;
    for (const P of paths)
      (P.ends || []).forEach((e) => {
        if (e.kind === 'open') {
          fx += e.x - cx;
          fy += e.y - cy;
        }
      });
    for (const di of driverInfo) {
      if (di.front.kind === 'air') {
        fx += di.nx * 100;
        fy += di.ny * 100;
      }
      if (di.rear.kind === 'air') {
        fx -= di.nx * 100;
        fy -= di.ny * 100;
      }
    }
    const frontRight = fx >= 0;
    const portPaths = new Set(paths.filter((P) => (P.ends || []).some((e) => e.endCorr)).map((P) => P.src.id));
    const frontChambers = new Set(
      driverInfo.filter((di) => di.front.kind === 'chamber').map((di) => 'ch' + di.front.label),
    );
    const pathByLabel = new Map(paths.filter((P) => P.label).map((P) => [P.label, P]));
    return design.panels.map((p, idx) => {
      const tp = p.t || t;
      const dx = p.x2 - p.x1,
        dy = p.y2 - p.y1,
        L = len(dx, dy) || 1,
        ux = dx / L,
        uy = dy / L,
        nx = -uy,
        ny = ux;
      const sides = [[], []];
      const pathS = []; // {P, s}
      for (const f of [0.08, 0.25, 0.5, 0.75, 0.92]) {
        const bx = p.x1 + dx * f,
          by = p.y1 + dy * f;
        [1, -1].forEach((sg, si) => {
          for (const off of [tp / 2 + g.c * 1.5, tp / 2 + g.c * 4, tp / 2 + g.c * 8]) {
            const x = bx + nx * sg * off,
              y = by + ny * sg * off,
              l = labelAt(g, x, y);
            if (l === -1) continue;
            if (l === OUT) sides[si].push('out');
            else if (regions[l] && regions[l].kind === 'chamber') sides[si].push('ch' + l);
            else if (pathByLabel.has(l)) {
              const P = pathByLabel.get(l);
              sides[si].push('p' + P.src.id);
              pathS.push({ P, s: projectToChannel(P, x, y).s });
            }
            break;
          }
        });
      }
      const has = (si, pre) => sides[si].some((v) => v.startsWith(pre));
      const any = (pre) => has(0, pre) || has(1, pre);
      const outN = sides[0].filter((v) => v === 'out').length + sides[1].filter((v) => v === 'out').length;
      const horiz = Math.abs(uy) < 0.17,
        vert = Math.abs(ux) < 0.17;
      const mx = (p.x1 + p.x2) / 2,
        my = (p.y1 + p.y2) / 2;
      let role = 'other',
        why = '';
      const mounted = driverInfo.some((di) => {
        const pr = project(
          [
            { x: p.x1, y: p.y1 },
            { x: p.x2, y: p.y2 },
          ],
          di.d.x,
          di.d.y,
        );
        return pr.d < tp * 0.75;
      });
      const touchesPort = [...portPaths].some((id) => any('p' + id));
      const pathsTouched = new Set(pathS.map((q) => q.P.src.id));
      if (mounted) {
        role = 'baffle';
        why = 'a driver is mounted on it';
      } else if (outN >= 3 && (horiz || vert)) {
        if (horiz) {
          role = my > cy ? 'top' : 'bottom';
          why = 'outside skin, ' + (my > cy ? 'upper' : 'lower') + ' edge';
        } else {
          const right = mx > cx;
          role = right === frontRight ? 'front' : 'back';
          why = `outside skin, ${right === frontRight ? 'the side sound leaves from' : 'away from the mouth'}`;
        }
      } else if (touchesPort) {
        role = 'port wall';
        why = 'it lines a vent';
      } else if (pathS.length) {
        const P = pathS[0].P,
          smin = Math.min(...pathS.map((q) => q.s)),
          smax = Math.max(...pathS.map((q) => q.s));
        const Ltot = P.sB - P.sA || P.m.L;
        const bothPath = has(0, 'p') && has(1, 'p');
        const endOpen = P.ends && P.ends[1] && P.ends[1].kind === 'open';
        if (bothPath && pathsTouched.size === 1) {
          role = 'fold divider';
          why = `path ${P.src.name} runs on both sides (a fold)`;
        } else if (endOpen && smax > P.sA + 0.88 * Ltot && smin > P.sA + 0.6 * Ltot) {
          role = 'mouth lip';
          why = `forms the mouth of path ${P.src.name}`;
        } else if (smin < P.sA + 0.15 * Ltot && smax < P.sA + 0.45 * Ltot) {
          role = 'throat wall';
          why = `lines the first part of path ${P.src.name}`;
        } else {
          role = 'horn wall';
          why = `lines path ${P.src.name}`;
        }
      } else if (any('ch') && frontChambers.size && [...sides[0], ...sides[1]].some((v) => frontChambers.has(v))) {
        role = 'throat wall';
        why = 'it encloses the chamber in front of the driver';
      } else if (any('ch')) {
        const chs = new Set([...sides[0], ...sides[1]].filter((v) => v.startsWith('ch')));
        if (chs.size >= 2) {
          role = 'chamber divider';
          why = 'separates two chambers';
        } else if (has(0, 'ch') && has(1, 'ch')) {
          role = 'brace';
          why = 'stands inside one chamber';
        } else if (outN) {
          role = horiz ? (my > cy ? 'top' : 'bottom') : vert ? (mx > cx === frontRight ? 'front' : 'back') : 'other';
          why = 'outside skin of a chamber';
        } else {
          role = 'other';
          why = 'touches one chamber';
        }
      } else if (outN) {
        role = 'deflector';
        why = 'only open air touches it';
      }
      return { id: p.id, auto: role, why, sides };
    });
  }

  // ---------------- automatic air paths ----------------
  function convexHull(pts) {
    const P = pts.slice().sort((a, b) => a.x - b.x || a.y - b.y);
    if (P.length < 3) return P;
    const cr = (o, a, b) => (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
    const lo = [],
      up = [];
    for (const q of P) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 0) lo.pop();
      lo.push(q);
    }
    for (let i = P.length - 1; i >= 0; i--) {
      const q = P[i];
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 0) up.pop();
      up.push(q);
    }
    up.pop();
    lo.pop();
    return lo.concat(up);
  }
  function rdp(pts, eps) {
    if (pts.length < 3) return pts;
    const a = pts[0],
      b = pts[pts.length - 1];
    let idx = -1,
      dmax = 0;
    const L = len(b.x - a.x, b.y - a.y) || 1;
    for (let i = 1; i < pts.length - 1; i++) {
      const d = Math.abs((b.x - a.x) * (a.y - pts[i].y) - (a.x - pts[i].x) * (b.y - a.y)) / L;
      if (d > dmax) {
        dmax = d;
        idx = i;
      }
    }
    if (dmax <= eps) return [a, b];
    return rdp(pts.slice(0, idx + 1), eps)
      .slice(0, -1)
      .concat(rdp(pts.slice(idx), eps));
  }
  // ---------------- mouths through a side panel ----------------
  // design.mouths: openings cut through a side panel, {id, side (0: the panel at z = 0, 1: at z = W), pts: [{x, y},
  // ...] (the outline in the side view)}. The air under one goes out through it, so an air path that ends there is
  // open, its area the mouth's (over the air its channel has there), facing out of the side panel.
  const mouthsOf = (design) => (design.mouths || []).filter((m) => m.pts && m.pts.length >= 3);
  function inPoly(pts, x, y) {
    let c = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const a = pts[i],
        b = pts[j];
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
    }
    return c;
  }
  const mouthAt = (design, x, y) => mouthsOf(design).find((m) => inPoly(m.pts, x, y)) || null;
  /** a mouth's area (mm²) and middle */
  function mouthMid(m) {
    let A = 0,
      cx = 0,
      cy = 0;
    m.pts.forEach((a, i) => {
      const b = m.pts[(i + 1) % m.pts.length],
        k = a.x * b.y - b.x * a.y;
      A += k;
      cx += (a.x + b.x) * k;
      cy += (a.y + b.y) * k;
    });
    return A ? { A: Math.abs(A) / 2, x: cx / (3 * A), y: cy / (3 * A) } : { A: 0, x: m.pts[0].x, y: m.pts[0].y };
  }
  /** Find the air paths from the boards alone: every opening in the cabinet outline is a mouth/vent;
   *  the path follows the middle of the channel (max clearance) inward to the farthest dead end,
   *  and stops where the channel suddenly widens into a chamber (that makes it a port). */
  function autoPaths(design) {
    // an absorber (no driver; fabric or fiberglass): nothing drives an air path through it
    if (
      !(design.drivers || []).length &&
      ((design.fills || []).length || (design.linings || []).length || (design.panels || []).some((p) => p.fabric))
    )
      return [];
    if ((design.panels || []).some((p) => p.fabric || partWidth(design, p)))
      design = { ...design, panels: design.panels.filter((p) => !p.fabric && !partWidth(design, p)) }; // fabric lets sound through, and the air runs round a part-width board
    if (!design.panels.length) return [];
    computeJoints(design); // corner cuts must belong to this design
    const quads = design.panels.map((p) => panelOutline(p, design.t));
    const corners = [];
    quads.forEach((q) => corners.push(...q));
    const hull = convexHull(corners);
    let x0 = Infinity,
      x1 = -Infinity,
      y0 = Infinity,
      y1 = -Infinity;
    for (const v of corners) {
      x0 = Math.min(x0, v.x);
      x1 = Math.max(x1, v.x);
      y0 = Math.min(y0, v.y);
      y1 = Math.max(y1, v.y);
    }
    const span = Math.max(x1 - x0, y1 - y0);
    const g = makeGrid({ ...design, paths: [] }, [], Math.max(3, span / 360));
    const N = g.nx * g.ny,
      c = g.c;
    // inside the cabinet outline?
    const inside = new Uint8Array(N);
    const H = hull.length;
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const x = g.x0 + (i + 0.5) * c,
          y = g.y0 + (j + 0.5) * c;
        let ok = true;
        for (let k = 0; k < H && ok; k++) {
          const a = hull[k],
            b = hull[(k + 1) % H];
          if ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x) < -c * 0.25) ok = false;
        }
        inside[j * g.nx + i] = ok ? 1 : 0;
      }
    const air = (k) => g.lab[k] === 0 && inside[k];
    // clearance = distance to the nearest board (chamfer transform), in mm
    const clr = new Float32Array(N);
    for (let k = 0; k < N; k++) clr[k] = g.lab[k] === -1 ? 0 : 1e9;
    const D1 = c,
      D2 = c * Math.SQRT2;
    for (let j = 0; j < g.ny; j++)
      for (let i = 0; i < g.nx; i++) {
        const k = j * g.nx + i;
        let v = clr[k];
        if (i > 0) v = Math.min(v, clr[k - 1] + D1);
        if (j > 0) {
          v = Math.min(v, clr[k - g.nx] + D1);
          if (i > 0) v = Math.min(v, clr[k - g.nx - 1] + D2);
          if (i < g.nx - 1) v = Math.min(v, clr[k - g.nx + 1] + D2);
        }
        clr[k] = v;
      }
    for (let j = g.ny - 1; j >= 0; j--)
      for (let i = g.nx - 1; i >= 0; i--) {
        const k = j * g.nx + i;
        let v = clr[k];
        if (i < g.nx - 1) v = Math.min(v, clr[k + 1] + D1);
        if (j < g.ny - 1) {
          v = Math.min(v, clr[k + g.nx] + D1);
          if (i < g.nx - 1) v = Math.min(v, clr[k + g.nx + 1] + D2);
          if (i > 0) v = Math.min(v, clr[k + g.nx - 1] + D2);
        }
        clr[k] = v;
      }
    // openings: inside air touching outside air
    const isOpen = new Uint8Array(N);
    for (let j = 1; j < g.ny - 1; j++)
      for (let i = 1; i < g.nx - 1; i++) {
        const k = j * g.nx + i;
        if (!air(k)) continue;
        for (const n of [k - 1, k + 1, k - g.nx, k + g.nx])
          if (g.lab[n] === 0 && !inside[n]) {
            isOpen[k] = 1;
            break;
          }
      }
    // and the air under a mouth in a side panel (mouthCell: which one, from 1)
    const ms = mouthsOf(design),
      mouthCell = new Int32Array(N);
    if (ms.length)
      for (let j = 1; j < g.ny - 1; j++)
        for (let i = 1; i < g.nx - 1; i++) {
          const k = j * g.nx + i;
          if (!air(k)) continue;
          const mi = ms.findIndex((m) => inPoly(m.pts, g.x0 + (i + 0.5) * c, g.y0 + (j + 0.5) * c));
          if (mi >= 0) {
            mouthCell[k] = mi + 1;
            isOpen[k] = 1;
          }
        }
    const clusters = [],
      seen = new Uint8Array(N);
    for (let k = 0; k < N; k++) {
      if (!isOpen[k] || seen[k]) continue;
      const cl = [],
        st = [k];
      seen[k] = 1;
      while (st.length) {
        const q = st.pop();
        cl.push(q);
        const i = q % g.nx;
        for (const n of [q - 1, q + 1, q - g.nx, q + g.nx, q - g.nx - 1, q - g.nx + 1, q + g.nx - 1, q + g.nx + 1]) {
          if (n < 0 || n >= N || seen[n] || !isOpen[n]) continue;
          const ni = n % g.nx;
          if (Math.abs(ni - i) > 1) continue;
          seen[n] = 1;
          st.push(n);
        }
      }
      if (cl.length * c >= 25) clusters.push(cl);
    }
    const nb = [
      [-1, 0, D1],
      [1, 0, D1],
      [0, -1, D1],
      [0, 1, D1],
      [-1, -1, D2],
      [1, -1, D2],
      [-1, 1, D2],
      [1, 1, D2],
    ];
    const cellXY = (k) => [g.x0 + ((k % g.nx) + 0.5) * c, g.y0 + (Math.floor(k / g.nx) + 0.5) * c],
      cellAt = (x, y) => {
        const i = Math.floor((x - g.x0) / c),
          j = Math.floor((y - g.y0) / c);
        return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : j * g.nx + i;
      };
    /** Dijkstra from the seed cells through the air; stepping costs more near boards, so routes keep to the middle.
     *  order: the cells as they were settled */
    function dijkstra(seeds) {
      const cost = new Float64Array(N).fill(Infinity),
        plen = new Float32Array(N),
        par = new Int32Array(N).fill(-1),
        order = [];
      const heap = [];
      const push = (k, v) => {
        heap.push([v, k]);
        let i = heap.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heap[p][0] <= heap[i][0]) break;
          [heap[p], heap[i]] = [heap[i], heap[p]];
          i = p;
        }
      };
      const pop = () => {
        const top = heap[0],
          last = heap.pop();
        if (heap.length) {
          heap[0] = last;
          let i = 0;
          for (;;) {
            const l = 2 * i + 1,
              r = l + 1;
            let m = i;
            if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
            if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
            if (m === i) break;
            [heap[m], heap[i]] = [heap[i], heap[m]];
            i = m;
          }
        }
        return top;
      };
      for (const k of seeds) {
        cost[k] = 0;
        push(k, 0);
      }
      while (heap.length) {
        const [v, k] = pop();
        if (v > cost[k]) continue;
        order.push(k);
        const i = k % g.nx,
          j = (k - i) / g.nx;
        for (const [di, dj, dl] of nb) {
          const ii = i + di,
            jj = j + dj;
          if (ii < 0 || jj < 0 || ii >= g.nx || jj >= g.ny) continue;
          const n = jj * g.nx + ii;
          if (!air(n)) continue;
          const w = dl * Math.pow(c / Math.max(c * 0.5, clr[n]), 2);
          if (v + w < cost[n]) {
            cost[n] = v + w;
            plen[n] = plen[k] + dl;
            par[n] = k;
            push(n, cost[n]);
          }
        }
      }
      return { cost, plen, par, order };
    }
    /** on the channel's centre ridge (no neighbour further from the boards), clear of them */
    const ridge = (k) => {
      if (clr[k] < 2 * c) return false;
      const i = k % g.nx;
      for (const [di, dj] of nb) {
        const n = k + di + dj * g.nx,
          ni = i + di;
        if (ni < 0 || ni >= g.nx || n < 0 || n >= N) continue;
        if (clr[n] > clr[k] + 0.01) return false;
      }
      return true;
    };
    /** where a chain of cells (start -> its far end) leaves a duct for a chamber, walking in from the far end: the
     *  index it is cut at (0: none) */
    const chamberCut = (chain) => {
      // chain runs start -> opening. Walk from the opening inward; if the channel gets 2.5x wider than its
      // narrowest point over the last 150 mm, we have left a duct and entered a chamber: the duct is a port.
      const cl2 = chain.map((k) => clr[k]);
      const cum = new Float64Array(chain.length);
      for (let i = chain.length - 2; i >= 0; i--) {
        const a = chain[i],
          b = chain[i + 1];
        const ai = a % g.nx,
          bi = b % g.nx;
        cum[i] = cum[i + 1] + c * Math.hypot(ai - bi, (a - ai) / g.nx - (b - bi) / g.nx);
      }
      // (also against the narrowest point anywhere from the opening in: a port that widens gradually, along a slanted
      // wall, still ends where it opens into the chamber)
      let cut = 0,
        runMin = Infinity;
      for (let i = chain.length - 1; i >= 0; i--) {
        let m = Infinity,
          n = 0;
        for (let j = i + 1; j < chain.length && cum[i] - cum[j] <= 150; j++) {
          m = Math.min(m, cl2[j]);
          n++;
        }
        if (i < chain.length - 1) runMin = Math.min(runMin, cl2[i + 1]);
        if (n >= 4 && cl2[i] > 2.5 * runMin) m = Math.min(m, runMin);
        if (n >= 4 && cl2[i] > 2.5 * m) {
          let j = i;
          while (j < chain.length - 1 && cl2[j] > 1.08 * m + 0.5 * c) j++;
          cut = j;
          break;
        }
      }
      return cut;
    };
    const out = [];
    for (const cl of clusters) {
      // (under a mouth in a side panel: from the middle of the air there, where on average it leaves)
      const mc = cl.filter((k) => mouthCell[k]),
        mouth = mc.length ? ms[mouthCell[mc[0]] - 1] : null;
      let seeds = cl;
      if (mouth) {
        const mid = mc.reduce((a, k) => [a[0] + cellXY(k)[0] / mc.length, a[1] + cellXY(k)[1] / mc.length], [0, 0]),
          dd = (k) => Math.hypot(cellXY(k)[0] - mid[0], cellXY(k)[1] - mid[1]);
        seeds = [mc.reduce((a, k) => (dd(k) < dd(a) ? k : a))];
      }
      const { cost, plen, par } = dijkstra(seeds);
      // start: the farthest point along the channel that sits on the centre ridge
      let best = -1,
        bl = -1;
      for (let k = 0; k < N; k++)
        if (isFinite(cost[k]) && plen[k] > bl && ridge(k)) {
          bl = plen[k];
          best = k;
        }
      if (best < 0) continue;
      const chain = [];
      for (let k = best; k >= 0; k = par[k]) chain.push(k);
      // (where it leaves a duct for a chamber, walking in from the opening: the duct is a port)
      const cut = chamberCut(chain);
      const kept = chain.slice(cut);
      if (kept.length < 3) continue;
      let pts = kept.map((k) => {
        const i = k % g.nx,
          j = (k - i) / g.nx;
        return { x: g.x0 + (i + 0.5) * c, y: g.y0 + (j + 0.5) * c };
      });
      pts = rdp(pts, Math.max(2 * c, 10));
      // run the end a little past the opening so the mouth plane is found (not under a side panel's mouth: it ends
      // in the middle of it)
      const a = pts[pts.length - 2],
        b = pts[pts.length - 1],
        L = len(b.x - a.x, b.y - a.y) || 1;
      if (!mouth)
        pts[pts.length - 1] = { x: b.x + ((b.x - a.x) / L) * (2 * c + 6), y: b.y + ((b.y - a.y) / L) * (2 * c + 6) };
      pts = pts.map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
      const ok = cl.reduce(
        (acc, k) => {
          const i = k % g.nx,
            j = (k - i) / g.nx;
          acc.x += g.x0 + (i + 0.5) * c;
          acc.y += g.y0 + (j + 0.5) * c;
          return acc;
        },
        { x: 0, y: 0 },
      );
      out.push({
        pts,
        opening: { x: ok.x / cl.length, y: ok.y / cl.length },
        port: cut > 0,
        ...(mouth ? { mouth: mouth.id } : {}),
      });
    }
    out.sort((a, b) => a.opening.x - b.opening.x || b.opening.y - a.opening.y);
    return branchPaths(design, out, { g, c, N, air, clr, isOpen, cellXY, cellAt, dijkstra, ridge, chamberCut });
  }
  /** Auto paths that run down the same channel (two mouths fed from one throat, two drivers into one trunk) split
   *  where they meet and where they part: the shared stretch one path, each branch its own, every junction at the
   *  paths' ends (analyse joins paths whose ends meet there). Then a driver whose front opens into a side duct no path
   *  runs down (its own throat into the trunk) gets a path from that duct's dead end to where it joins, the path it
   *  joins split there. Paths that share nothing come back as they were. */
  function branchPaths(design, found, G) {
    const { c, N, air, clr, isOpen, cellXY, cellAt, dijkstra, ridge, chamberCut } = G,
      MIN = Math.max(60, 6 * c), // (a stretch shorter than this is no path of its own)
      clrAt = (x, y) => {
        const k = cellAt(x, y);
        return k >= 0 ? clr[k] : 0;
      },
      sub = (pts, s0, s1) => {
        const out = [pointAt(pts, s0)];
        let acc = 0;
        for (let i = 1; i < pts.length; i++) {
          acc += len(pts[i].x - pts[i - 1].x, pts[i].y - pts[i - 1].y);
          if (acc > s0 + 1e-6 && acc < s1 - 1e-6) out.push(pts[i]);
        }
        out.push(pointAt(pts, s1));
        return out.map((q) => ({ x: q.x, y: q.y }));
      },
      // the longest stretch of chain q (from its start) that runs down the middle of seg s's channel, the same way
      overlap = (q, s) => {
        const L = polyLength(q),
          step = Math.max(c, 4),
          n = Math.ceil(L / step);
        let best = null,
          run = null;
        for (let i = 0; i <= n; i++) {
          const sq = Math.min(L, i * step),
            p = pointAt(q, sq),
            pr = project(s.pts, p.x, p.y),
            inn = pr.d <= Math.max(3 * c, 0.35 * clrAt(p.x, p.y));
          if (inn) {
            if (!run) run = { a: sq, sa: pr.s };
            run.b = sq;
            run.sb = pr.s;
          }
          if (!inn || i === n) {
            if (run && run.b - run.a >= MIN && run.sb - run.sa >= MIN / 2 && (!best || run.b - run.a > best.b - best.a))
              best = run;
            run = null;
          }
        }
        return best;
      };
    const segs = []; // {pts (start -> end), m: what its end is: {opening, port, mouth}}
    const add = (q, m) => {
      if (polyLength(q) < MIN) return;
      for (let si = 0; si < segs.length; si++) {
        const s = segs[si],
          o = overlap(q, s);
        if (!o) continue;
        const Ls = polyLength(s.pts),
          Lq = polyLength(q),
          sX = o.sa < MIN ? 0 : o.sa,
          sJ = Ls - o.sb < MIN ? Ls : o.sb,
          X = pointAt(s.pts, sX),
          J = pointAt(s.pts, sJ);
        // the seg in up to three: before the shared stretch, the stretch, after it
        const parts = [];
        if (sX > 0) parts.push({ pts: sub(s.pts, 0, sX), m: {} });
        parts.push({ pts: sub(s.pts, sX, sJ), m: sJ >= Ls ? s.m : {} });
        if (sJ < Ls) parts.push({ pts: sub(s.pts, sJ, Ls), m: s.m });
        segs.splice(si, 1, ...parts);
        // and the chain's own before and after it, from and to the stretch's ends
        if (o.a >= MIN) {
          const pre = sub(q, 0, o.a);
          pre[pre.length - 1] = { x: X.x, y: X.y };
          add(pre, {});
        }
        if (Lq - o.b >= MIN) {
          const post = sub(q, o.b, Lq);
          post[0] = { x: J.x, y: J.y };
          add(post, m);
        }
        return;
      }
      segs.push({ pts: q, m });
    };
    for (const f of found) add(f.pts, { opening: f.opening, port: f.port, mouth: f.mouth });
    // a driver firing into a side duct no path runs down
    for (const d of segs.length ? design.drivers || [] : []) {
      const L = Math.hypot(d.nx, d.ny) || 1,
        nx = d.nx / L,
        ny = d.ny / L,
        t = design.t || 18;
      let k = -1;
      for (const o of [t / 2 + 15, t / 2 + 40, t / 2 + 80]) {
        const kk = cellAt(d.x + nx * o, d.y + ny * o);
        if (kk >= 0 && air(kk)) {
          k = kk;
          break;
        }
      }
      if (k < 0) continue;
      const [fx, fy] = cellXY(k);
      if (segs.some((s) => project(s.pts, fx, fy).d <= Math.max(150, 2 * clr[k]))) continue;
      // from every path's cells: the way in to the driver, and on past it to the duct's dead end
      const seeds = new Set();
      for (const s of segs)
        for (let u = 0, Ls = polyLength(s.pts); u <= Ls; u += c / 2) {
          const p = pointAt(s.pts, u),
            kk = cellAt(p.x, p.y);
          if (kk >= 0 && air(kk)) seeds.add(kk);
        }
      if (!seeds.size) continue;
      const D = dijkstra([...seeds]);
      if (!isFinite(D.cost[k])) continue;
      const r0 = Math.max(4 * c, 2.5 * clr[k]), // (across the duct the driver fires into)
        past = new Uint8Array(N); // (reached through the driver's front)
      for (const q of D.order) {
        const [qx, qy] = cellXY(q);
        past[q] = Math.hypot(qx - fx, qy - fy) <= r0 || (D.par[q] >= 0 && past[D.par[q]]) ? 1 : 0;
      }
      // (a driver firing into open air, a mouth's or the room's, has no duct of its own)
      if (D.order.some((q) => past[q] && isOpen[q])) continue;
      let best = k,
        bl = -1;
      for (const q of D.order)
        if (past[q] && D.plen[q] > bl && ridge(q)) {
          bl = D.plen[q];
          best = q;
        }
      const chain = [];
      for (let q = best; q >= 0; q = D.par[q]) chain.push(q);
      if (chain.length < 3 || chamberCut(chain) > 0) continue; // (it opens into a chamber, not a duct: no path)
      const pts = rdp(
        chain.map((q) => {
          const [x, y] = cellXY(q);
          return { x, y };
        }),
        Math.max(2 * c, 10),
      );
      // its end on the path it joins, that path split there
      const e = pts[pts.length - 1];
      let bs = null,
        bi = -1;
      segs.forEach((s, i) => {
        const pr = project(s.pts, e.x, e.y);
        if (!bs || pr.d < bs.d) ((bs = pr), (bi = i));
      });
      const s = segs[bi],
        Ls = polyLength(s.pts),
        sj = bs.s < MIN ? 0 : Ls - bs.s < MIN ? Ls : bs.s,
        J = pointAt(s.pts, sj);
      if (s.m.opening && Ls - sj < Math.max(MIN, 0.25 * Ls)) continue; // (into a path at its mouth: not a throat)
      pts[pts.length - 1] = { x: J.x, y: J.y };
      if (polyLength(pts) < MIN) continue;
      if (sj > 0 && sj < Ls) segs.splice(bi, 1, { pts: sub(s.pts, 0, sj), m: {} }, { pts: sub(s.pts, sj, Ls), m: s.m });
      segs.push({ pts, m: {} });
    }
    const r = (v) => Math.round(v * 10) / 10,
      res = segs.map((s) => ({
        pts: s.pts.map((q) => ({ x: r(q.x), y: r(q.y) })),
        ...(s.m.opening ? { opening: s.m.opening, port: s.m.port } : {}),
        ...(s.m.mouth != null ? { mouth: s.m.mouth } : {}),
      }));
    // (to an opening first, in the order they always came; then the rest, from the front)
    const op = res.filter((q) => q.opening).sort((a, b) => a.opening.x - b.opening.x || b.opening.y - a.opening.y),
      rest = res.filter((q) => !q.opening).sort((a, b) => a.pts[0].x - b.pts[0].x || b.pts[0].y - a.pts[0].y);
    return [...op, ...rest];
  }

  // ---------------- a chamber's cross modes ----------------
  // The 1-D air line along a chamber's long axis gives its modes along that axis. Across it (the side view's other
  // axis and the width, between the side panels as they are, angled or not) the cross-section has modes of its own:
  // found here on a grid over that section (its Neumann Laplacian's eigenpairs), then combined with the line's
  // axis (k^2 = (l pi / L)^2 + kappa^2) and coupled to whatever opens into the chamber by each mode's shape there.
  /** eigenpairs of the symmetric n x n matrix a (row-major Float64Array, destroyed): Householder to tridiagonal, then
   *  implicit QL (Numerical Recipes tred2 / tqli). Returns {d: eigenvalues, v: eigenvectors as columns (row-major)} */
  function symEig(a, n) {
    const d = new Float64Array(n),
      e = new Float64Array(n),
      A = (i, j) => a[i * n + j];
    for (let i = n - 1; i > 0; i--) {
      const l = i - 1;
      let h = 0,
        scale = 0;
      if (l > 0) {
        for (let k = 0; k <= l; k++) scale += Math.abs(A(i, k));
        if (scale === 0) e[i] = A(i, l);
        else {
          for (let k = 0; k <= l; k++) {
            a[i * n + k] /= scale;
            h += A(i, k) * A(i, k);
          }
          let f = A(i, l);
          const g0 = f >= 0 ? -Math.sqrt(h) : Math.sqrt(h);
          e[i] = scale * g0;
          h -= f * g0;
          a[i * n + l] = f - g0;
          f = 0;
          for (let j = 0; j <= l; j++) {
            a[j * n + i] = A(i, j) / h;
            let g = 0;
            for (let k = 0; k <= j; k++) g += A(j, k) * A(i, k);
            for (let k = j + 1; k <= l; k++) g += A(k, j) * A(i, k);
            e[j] = g / h;
            f += e[j] * A(i, j);
          }
          const hh = f / (h + h);
          for (let j = 0; j <= l; j++) {
            const fj = A(i, j),
              gj = (e[j] = e[j] - hh * fj);
            for (let k = 0; k <= j; k++) a[j * n + k] -= fj * e[k] + gj * A(i, k);
          }
        }
      } else e[i] = A(i, l);
      d[i] = h;
    }
    d[0] = 0;
    e[0] = 0;
    for (let i = 0; i < n; i++) {
      const l = i - 1;
      if (d[i]) {
        for (let j = 0; j <= l; j++) {
          let g = 0;
          for (let k = 0; k <= l; k++) g += A(i, k) * A(k, j);
          for (let k = 0; k <= l; k++) a[k * n + j] -= g * A(k, i);
        }
      }
      d[i] = A(i, i);
      a[i * n + i] = 1;
      for (let j = 0; j <= l; j++) a[j * n + i] = a[i * n + j] = 0;
    }
    for (let i = 1; i < n; i++) e[i - 1] = e[i];
    e[n - 1] = 0;
    for (let l = 0; l < n; l++) {
      let iter = 0,
        m;
      do {
        for (m = l; m < n - 1; m++) {
          const dd = Math.abs(d[m]) + Math.abs(d[m + 1]);
          if (Math.abs(e[m]) <= 1e-14 * dd) break;
        }
        if (m !== l) {
          if (iter++ === 60) break;
          let g = (d[l + 1] - d[l]) / (2 * e[l]),
            r = Math.hypot(g, 1);
          g = d[m] - d[l] + e[l] / (g + (g >= 0 ? Math.abs(r) : -Math.abs(r)));
          let s = 1,
            c = 1,
            p = 0,
            i;
          for (i = m - 1; i >= l; i--) {
            let f = s * e[i];
            const b = c * e[i];
            e[i + 1] = r = Math.hypot(f, g);
            if (r === 0) {
              d[i + 1] -= p;
              e[m] = 0;
              break;
            }
            s = f / r;
            c = g / r;
            g = d[i + 1] - p;
            r = (d[i] - g) * s + 2 * c * b;
            d[i + 1] = g + (p = s * r);
            g = c * r - b;
            for (let k = 0; k < n; k++) {
              f = a[k * n + i + 1];
              a[k * n + i + 1] = s * a[k * n + i] + c * f;
              a[k * n + i] = c * a[k * n + i] - s * f;
            }
          }
          if (r === 0 && i >= l) continue;
          d[l] -= p;
          e[l] = g;
          e[m] = 0;
        }
      } while (m !== l);
    }
    return { d, v: a };
  }
  var crossKept = new Map(); // (a section -> its modes: the same box dragged elsewhere needs no new solve)
  /** Gauss-Legendre nodes and weights on [0, 1] */
  function gaussLeg(n) {
    const x = new Float64Array(n),
      w = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5)),
        dp = 1;
      for (let it = 0; it < 100; it++) {
        let p1 = 1,
          p2 = 0;
        for (let j = 1; j <= n; j++) {
          const p3 = p2;
          p2 = p1;
          p1 = ((2 * j - 1) * z * p2 - (j - 1) * p3) / j;
        }
        dp = (n * (z * p1 - p2)) / (z * z - 1);
        const dz = p1 / dp;
        z -= dz;
        if (Math.abs(dz) < 1e-15) break;
      }
      x[i] = (1 - z) / 2;
      w[i] = 1 / ((1 - z * z) * dp * dp);
    }
    return { x, w };
  }
  /** The cross modes of a section given as rows (t, mm, across the side view, at the cells' centres) each open from z
   *  a to b (mm: the side panels' faces there, angled or not). Rayleigh-Ritz: the section mapped to the unit square
   *  (xi along t, eta = (z - a(t)) / w(t)), trial functions cos(p pi xi) cos(q pi eta), stiffness and mass by
   *  Gauss-Legendre quadrature with the map's Jacobian, K v = lambda M v (the walls' Neumann condition is natural:
   *  nothing of the basis). Checked against a converged reference for Cabinet 2's trapezoid. Returns {modes: [{k2
   *  (1/m^2), v}], phi(mode, t, z): its shape there, mean square 1 over the section}, up to fmax */
  function sectionModes(rows, t0, T, fmax, c) {
    const on = rows.filter((q) => q.on);
    if (on.length < 2) return null;
    // (the grid's cells next to a board count as board: the air reaches about a cell and a half past the outermost
    // cells' centres)
    const hc = T / rows.length,
      tA = on[0].t - 1.5 * hc,
      D = on[on.length - 1].t + 1.5 * hc - tA,
      // a(t), w(t): straight between the rows' centres, carried on straight past the end ones
      seg = (t) => {
        let i = 0;
        while (i < on.length - 2 && t > on[i + 1].t) i++;
        const p = on[i],
          q = on[i + 1],
          f = (t - p.t) / (q.t - p.t || 1);
        return {
          a: p.a + f * (q.a - p.a),
          w: p.b - p.a + f * (q.b - q.a - (p.b - p.a)),
          da: (q.a - p.a) / (q.t - p.t || 1),
          dw: (q.b - q.a - (p.b - p.a)) / (q.t - p.t || 1),
        };
      },
      Wmax = Math.max(...on.map((q) => q.b - q.a));
    if (!(D > 1 && Wmax > 1)) return null;
    // enough terms for the modes up to fmax (their half-waves each way, and some over)
    const halfW = (L) => (2 * L * fmax) / (c * 1000),
      Pt = Math.min(12, Math.ceil(halfW(D)) + 4),
      Pz = Math.min(12, Math.ceil(halfW(Wmax)) + 4),
      key = [Pt, Pz, fmax, ...on.map((q) => [q.t, q.a, q.b].map((v) => v.toFixed(1)).join(','))].join('|');
    let E = crossKept.get(key);
    if (!E) {
      const n = (Pt + 1) * (Pz + 1),
        G1 = gaussLeg(Math.max(24, 2 * Pt + 10)),
        G2 = gaussLeg(Math.max(24, 2 * Pz + 10)),
        K = new Float64Array(n * n),
        M = new Float64Array(n * n),
        F = new Float64Array(n),
        Ft = new Float64Array(n),
        Fz = new Float64Array(n);
      let area = 0;
      for (let i = 0; i < G1.x.length; i++) {
        const xi = G1.x[i],
          s = seg(tA + xi * D),
          w = s.w;
        for (let j = 0; j < G2.x.length; j++) {
          const eta = G2.x[j],
            wq = G1.w[i] * G2.w[j] * D * w; // (dt dz = D w dxi deta)
          area += wq;
          let k = 0;
          for (let p = 0; p <= Pt; p++) {
            const cx = Math.cos(p * Math.PI * xi),
              sx = Math.sin(p * Math.PI * xi);
            for (let q = 0; q <= Pz; q++, k++) {
              const ce = Math.cos(q * Math.PI * eta),
                se = Math.sin(q * Math.PI * eta),
                dxi = -p * Math.PI * sx * ce,
                deta = -q * Math.PI * cx * se;
              F[k] = cx * ce;
              // d/dt = (1/D) d/dxi - (a' + eta w') / w d/deta ; d/dz = (1/w) d/deta
              Ft[k] = dxi / D - ((s.da + eta * s.dw) / w) * deta;
              Fz[k] = deta / w;
            }
          }
          for (let r = 0; r < n; r++) {
            const fr = F[r] * wq,
              gr = Ft[r] * wq,
              hr = Fz[r] * wq;
            for (let col = r; col < n; col++) {
              M[r * n + col] += fr * F[col];
              K[r * n + col] += gr * Ft[col] + hr * Fz[col];
            }
          }
        }
      }
      for (let r = 0; r < n; r++)
        for (let col = 0; col < r; col++) {
          M[r * n + col] = M[col * n + r];
          K[r * n + col] = K[col * n + r];
        }
      // K v = l M v: M = L L^T, C = L^-1 K L^-T, C y = l y, v = L^-T y (v^T M v = 1)
      const Lc = new Float64Array(n * n);
      for (let r = 0; r < n; r++)
        for (let col = 0; col <= r; col++) {
          let s = M[r * n + col];
          for (let k = 0; k < col; k++) s -= Lc[r * n + k] * Lc[col * n + k];
          Lc[r * n + col] = r === col ? Math.sqrt(Math.max(s, 1e-300)) : s / Lc[col * n + col];
        }
      const X = new Float64Array(n * n); // L^-1 K
      for (let col = 0; col < n; col++)
        for (let r = 0; r < n; r++) {
          let s = K[r * n + col];
          for (let k = 0; k < r; k++) s -= Lc[r * n + k] * X[k * n + col];
          X[r * n + col] = s / Lc[r * n + r];
        }
      const C = new Float64Array(n * n); // (L^-1 K) L^-T
      for (let r = 0; r < n; r++)
        for (let col = 0; col < n; col++) {
          let s = X[r * n + col];
          for (let k = 0; k < col; k++) s -= C[r * n + k] * Lc[col * n + k];
          C[r * n + col] = s / Lc[col * n + col];
        }
      for (let r = 0; r < n; r++)
        for (let col = 0; col < r; col++) C[r * n + col] = C[col * n + r] = (C[r * n + col] + C[col * n + r]) / 2;
      const { d, v: Y } = symEig(C, n),
        kmax = Math.pow((2 * Math.PI * fmax) / c, 2) / 1e6, // (1/mm^2)
        order = Array.from(d.keys()).sort((p, q) => d[p] - d[q]),
        modes = [],
        nrm = Math.sqrt(area); // (int phi^2 = 1 -> mean square 1)
      for (const k of order.slice(1)) {
        if (d[k] > kmax || modes.length >= 24) break;
        const v = new Float64Array(n);
        for (let r = n - 1; r >= 0; r--) {
          let s = Y[r * n + k];
          for (let q = r + 1; q < n; q++) s -= Lc[q * n + r] * v[q];
          v[r] = s / Lc[r * n + r];
        }
        for (let r = 0; r < n; r++) v[r] *= nrm;
        modes.push({ k2: Math.max(0, d[k]) * 1e6, v });
      }
      E = { modes };
      crossKept.set(key, E);
      if (crossKept.size > 40) crossKept.delete(crossKept.keys().next().value);
    }
    const phi = (md, t, z) => {
      const xi = Math.max(0, Math.min(1, (t - tA) / D)),
        s = seg(tA + xi * D),
        eta = Math.max(0, Math.min(1, (z - s.a) / (s.w || 1)));
      let k = 0,
        sum = 0;
      for (let p = 0; p <= Pt; p++) {
        const cx = Math.cos(p * Math.PI * xi);
        for (let q = 0; q <= Pz; q++, k++) sum += md.v[k] * cx * Math.cos(q * Math.PI * eta);
      }
      return sum;
    };
    return { modes: E.modes, phi };
  }

  // ---------------- the width: the side panels' inside faces, angled ----------------
  /** side panel k's inside face (0: the z = 0 side, 1: the far one) at (x, y): design.taper {x, y, s: [[gx, gy], [gx,
   *  gy]], z} angles each about the point (x, y), where the faces are z and z + W apart (z: 0 unless the point moved) */
  function sideZ(design, k, x, y) {
    const T = design.taper,
      g = T && T.s && T.s[k];
    return (k ? design.W : 0) + (g ? (T.z || 0) + (g[0] || 0) * (x - T.x) + (g[1] || 0) * (y - T.y) : 0);
  }
  /** a rabbet's outside corner, bevelled: {C: the corner (the strip's outer corner), e1: along the holder's outside face
   *  into it, e2: along the other board's outside face into it, a, bisector, k (a per unit along it), most (the largest
   *  a), bev, curve: [{x, y}] from the holder's face to the other's (round at shape 0, straight at 1)}; the frame alone
   *  (curve null) when it is square. tT, tU: the two boards' thicknesses; LT, LU: their lengths */
  function rabbetCut(pts, bev, tT, tU, LT, LU) {
    const C = pts[2],
      unit = (a, b) => {
        const l = len(b.x - a.x, b.y - a.y) || 1;
        return [(b.x - a.x) / l, (b.y - a.y) / l];
      },
      e1 = unit(C, pts[3]),
      e2 = unit(C, pts[1]),
      bl = len(e1[0] + e2[0], e1[1] + e2[1]) || 1,
      bis = [(e1[0] + e2[0]) / bl, (e1[1] + e2[1]) / bl],
      cosHalf = Math.max(0.2, e1[0] * bis[0] + e1[1] * bis[1]),
      most = Math.max(1, Math.min(tT, tU, 0.45 * LT, 0.45 * LU)); // (within both boards' inside faces)
    const out = { C, e1, e2, bis, k: 1 / cosHalf, most, a: 0, bev: bev || null, curve: null };
    if (!(bev && bev.mm > 0)) return out;
    out.a = Math.min(bev.mm, most);
    out.curve = bevelCurve(C, e1, e2, out.a, bev.shape == null ? 1 : Math.max(0, Math.min(1, bev.shape)));
    return out;
  }
  /** a bevel across corner c: from a along face e1 to a along face e2, a quadratic whose control point is at the
   *  corner for a round (tangent to both faces, s 0) and halfway between the ends for a straight cut (s 1); n + 1 points */
  function bevelCurve(c, e1, e2, a, s, n = 24) {
    // a NURBS arc (rational quadratic): at shape 0 the corner point weighted sin(corner angle / 2), an exact circle
    // tangent to both faces; toward 1 the weight goes to 1 and the middle point to the chord, a straight chamfer
    const P1 = { x: c.x + e1[0] * a, y: c.y + e1[1] * a },
      P2 = { x: c.x + e2[0] * a, y: c.y + e2[1] * a },
      Q = { x: c.x + ((P1.x + P2.x) / 2 - c.x) * s, y: c.y + ((P1.y + P2.y) / 2 - c.y) * s },
      cosPhi = Math.max(-1, Math.min(1, e1[0] * e2[0] + e1[1] * e2[1])),
      w0 = Math.sqrt((1 - cosPhi) / 2), // (sin of half the corner's angle)
      w = w0 + (1 - w0) * s;
    return nurbs.arc(P1, Q, P2, w, n);
  }
  // ---------------- NURBS: rational curves and surfaces (exact arcs, corner patches), evaluated and tessellated ------
  const nurbs = {
    /** a rational quadratic Bézier (one NURBS span) from P0 to P2, P1 weighted w: n + 1 points, each tagged with the
     *  arc itself (p.nu = {A: {P: [[x, y] x 3], w}, t}), so the 3-D views can draw the curve exact (nurbs.segs) */
    arc(P0, P1, P2, w, n = 24) {
      const out = [],
        A = {
          P: [
            [P0.x, P0.y],
            [P1.x, P1.y],
            [P2.x, P2.y],
          ],
          w,
        };
      for (let k = 0; k <= n; k++) {
        const t = k / n,
          b0 = (1 - t) * (1 - t),
          b1 = 2 * (1 - t) * t * w,
          b2 = t * t,
          d = b0 + b1 + b2;
        out.push({
          x: (b0 * P0.x + b1 * P1.x + b2 * P2.x) / d,
          y: (b0 * P0.y + b1 * P1.y + b2 * P2.y) / d,
          nu: { A, t },
        });
      }
      return out;
    },
    /** arc A's point at t: [x, y] */
    at(A, t) {
      const b0 = (1 - t) * (1 - t),
        b1 = 2 * (1 - t) * t * A.w,
        b2 = t * t,
        d = b0 + b1 + b2;
      return [0, 1].map((k) => (b0 * A.P[0][k] + b1 * A.P[1][k] + b2 * A.P[2][k]) / d);
    },
    /** the part of arc A from t0 to t1 (either way round) as an arc of its own: exact (its blossom), end weights 1 */
    sub(A, t0, t1) {
      const H = [
          [A.P[0][0], A.P[0][1], 1],
          [A.P[1][0] * A.w, A.P[1][1] * A.w, A.w],
          [A.P[2][0], A.P[2][1], 1],
        ],
        bl = (a, b) => {
          const c0 = (1 - a) * (1 - b),
            c1 = (1 - a) * b + a * (1 - b),
            c2 = a * b;
          return [0, 1, 2].map((k) => c0 * H[0][k] + c1 * H[1][k] + c2 * H[2][k]);
        },
        Q = [bl(t0, t0), bl(t0, t1), bl(t1, t1)];
      return {
        P: Q.map((q) => [q[0] / q[2], q[1] / q[2]]),
        w: Q[1][2] / Math.sqrt(Math.max(1e-300, Q[0][2] * Q[2][2])),
      };
    },
    /** points ([[x, y]] or [{x, y}]) mapped by f ([x, y] -> [x, y]) into [[x, y]], each one's arc tag mapped with it
     *  (exact for an affine f; for any other, segs finds the points off their arcs and takes them as straight) */
    mapPts(pts, f) {
      const seen = new Map();
      return pts.map((p) => {
        const q = f(Array.isArray(p) ? p : [p.x, p.y]);
        if (p.nu) {
          let A = seen.get(p.nu.A);
          if (!A) seen.set(p.nu.A, (A = { P: p.nu.A.P.map((c) => f(c)), w: p.nu.A.w }));
          q.nu = { A, t: p.nu.t };
        }
        return q;
      });
    },
    /** a closed outline (points as mapPts takes them) as its pieces: {k: 0, P: [a, b]} straight, {k: 1, P: [P0, P1,
     *  P2], w} a NURBS arc; each run of points on one arc (each checked to lie where its tag says) one piece, from the
     *  run's first point to its last */
    segs(pts) {
      const P = pts.map((p) => (Array.isArray(p) ? p : Object.assign([p.x, p.y], p.nu ? { nu: p.nu } : {}))),
        n = P.length,
        on = (p) => {
          if (!p.nu) return false;
          const q = nurbs.at(p.nu.A, p.nu.t);
          return Math.hypot(q[0] - p[0], q[1] - p[1]) < 1e-4 * (1 + Math.hypot(p[0], p[1]) / 1000);
        },
        same = (a, b) => a.nu && b.nu && a.nu.A === b.nu.A && on(a) && on(b),
        out = [];
      if (n < 2) return out;
      // (start where a run starts, so none is split across the outline's end)
      let s = 0;
      for (let i = 0; i < n; i++)
        if (!same(P[(i + n - 1) % n], P[i])) {
          s = i;
          break;
        }
      let run = null;
      const flush = () => {
        if (run && Math.abs(run.t1 - run.t0) > 1e-9) out.push({ k: 1, ...nurbs.sub(run.A, run.t0, run.t1) });
        run = null;
      };
      for (let k = 0; k < n; k++) {
        const a = P[(s + k) % n],
          b = P[(s + k + 1) % n];
        if (same(a, b)) {
          if (!run) run = { A: a.nu.A, t0: a.nu.t, t1: b.nu.t };
          else run.t1 = b.nu.t;
          continue;
        }
        flush();
        if (Math.hypot(b[0] - a[0], b[1] - a[1]) > 1e-9) out.push({ k: 0, P: [a.slice(0, 2), b.slice(0, 2)] });
      }
      flush();
      return out;
    },
    /** the basis functions of degree p at u (knots U): [N_i..N_i+p], i (Piegl & Tiller A2.2) */
    basis(U, p, u) {
      let i = p;
      const n = U.length - p - 2;
      if (u >= U[n + 1]) i = n;
      else while (i < n && !(u >= U[i] && u < U[i + 1])) i++;
      const N = [1],
        L = [],
        R = [];
      for (let j = 1; j <= p; j++) {
        L[j] = u - U[i + 1 - j];
        R[j] = U[i + j] - u;
        let saved = 0;
        for (let r = 0; r < j; r++) {
          const tmp = N[r] / (R[r + 1] + L[j - r] || 1e-300);
          N[r] = saved + R[r + 1] * tmp;
          saved = L[j - r] * tmp;
        }
        N[j] = saved;
      }
      return { N, i };
    },
    /** a NURBS curve's point at u: ctrl [[x, y, z]], weights, degree p, knots U */
    curve(ctrl, W, p, U, u) {
      const { N, i } = nurbs.basis(U, p, u),
        out = [0, 0, 0];
      let d = 0;
      for (let j = 0; j <= p; j++) {
        const k = i - p + j,
          b = N[j] * W[k];
        for (let c = 0; c < 3; c++) out[c] += b * (ctrl[k][c] || 0);
        d += b;
      }
      return out.map((v) => v / d);
    },
    /** a NURBS surface's point at (u, v): ctrl[i][j] = [x, y, z], W[i][j], degrees p, q, knots U, V */
    surface(S, u, v) {
      const a = nurbs.basis(S.U, S.p, u),
        b = nurbs.basis(S.V, S.q, v),
        out = [0, 0, 0];
      let d = 0;
      for (let j = 0; j <= S.p; j++)
        for (let k = 0; k <= S.q; k++) {
          const ii = a.i - S.p + j,
            jj = b.i - S.q + k,
            w = a.N[j] * b.N[k] * S.W[ii][jj];
          for (let c = 0; c < 3; c++) out[c] += w * S.ctrl[ii][jj][c];
          d += w;
        }
      return out.map((x) => x / d);
    },
    /** the surface as triangles: nu x nv steps, each vertex with the surface's own normal (smooth) ->
     *  [[p, n], [p, n], [p, n]] per triangle */
    tessellate(S, nu = 16, nv = 16, flip = false) {
      const u0 = S.U[S.p],
        u1 = S.U[S.U.length - S.p - 1],
        v0 = S.V[S.q],
        v1 = S.V[S.V.length - S.q - 1],
        P = (u, v) => nurbs.surface(S, u, v),
        h = 1e-5,
        nor = (u, v) => {
          // (from the partial derivatives; at a pole one of them vanishes: a step in the other way's direction)
          const du = (u1 - u0) * h,
            dv = (v1 - v0) * h,
            uu = Math.min(u1 - du, Math.max(u0 + du, u)),
            vv = Math.min(v1 - dv, Math.max(v0 + dv, v)),
            a = P(uu + du, vv),
            b = P(uu - du, vv),
            c = P(uu, vv + dv),
            d = P(uu, vv - dv),
            tu = [a[0] - b[0], a[1] - b[1], a[2] - b[2]],
            tv = [c[0] - d[0], c[1] - d[1], c[2] - d[2]];
          let n = [tu[1] * tv[2] - tu[2] * tv[1], tu[2] * tv[0] - tu[0] * tv[2], tu[0] * tv[1] - tu[1] * tv[0]];
          const l = Math.hypot(...n) || 1;
          n = n.map((x) => (flip ? -x : x) / l);
          return n;
        },
        grid = [];
      for (let i = 0; i <= nu; i++) {
        const row = [];
        for (let j = 0; j <= nv; j++) {
          const u = u0 + ((u1 - u0) * i) / nu,
            v = v0 + ((v1 - v0) * j) / nv;
          row.push([P(u, v), nor(u, v)]);
        }
        grid.push(row);
      }
      const tris = [];
      for (let i = 0; i < nu; i++)
        for (let j = 0; j < nv; j++) {
          const a = grid[i][j],
            b = grid[i + 1][j],
            c = grid[i + 1][j + 1],
            d = grid[i][j + 1];
          if (flip) tris.push([a, c, b], [a, d, c]);
          else tris.push([a, b, c], [a, c, d]);
        }
      return tris;
    },
    /** the patch rounding a box corner where three rounded edges meet: an eighth of a sphere, radius r, centred at
     *  c, between the unit directions ex, ey, ez (each the way out of one face) — a rational biquadratic NURBS
     *  surface (exact: every point r from c) */
    sphereCorner(c, ex, ey, ez, r) {
      const w = Math.SQRT1_2,
        add = (...vs) => [0, 1, 2].map((i) => c[i] + r * vs.reduce((s, v) => s + v[i], 0));
      // (rows from the ex-ey quarter circle at the equator to the pole at ez: each row a quarter circle)
      const ctrl = [
        [add(ex), add(ex, ey), add(ey)],
        [add(ex, ez), add(ex, ey, ez), add(ey, ez)],
        [add(ez), add(ez), add(ez)],
      ];
      return {
        p: 2,
        q: 2,
        U: [0, 0, 0, 1, 1, 1],
        V: [0, 0, 0, 1, 1, 1],
        ctrl,
        W: [
          [1, w, 1],
          [w, w * w, w],
          [1, w, 1],
        ],
      };
    },
  };
  /** outline P ([{x, y}], simple) less a bevel's corner (rabbetCut's): the points between the corner and the curve
   *  taken out, the curve's stretch across P put in where they were */
  function bevelCut(P, cut) {
    const { C, e1, e2, curve } = cut,
      det = e1[0] * e2[1] - e1[1] * e2[0];
    if (!curve || Math.abs(det) < 1e-9) return P;
    const R = [C, ...curve],
      inPoly = (x, y) => {
        let c = false;
        for (let i = 0, j = R.length - 1; i < R.length; j = i++) {
          const a = R[i],
            b = R[j];
          if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) c = !c;
        }
        return c;
      },
      // (u, v): along e1 and e2 from the corner
      uv = (p) => {
        const dx = p.x - C.x,
          dy = p.y - C.y;
        return [(dx * e2[1] - dy * e2[0]) / det, (e1[0] * dy - e1[1] * dx) / det];
      },
      a = cut.a,
      gone = (p) => {
        const [u, v] = uv(p);
        if (u < -1e-6 || v < -1e-6 || u > a - 1e-6 || v > a - 1e-6) return false; // (a curve's end itself stays)
        if (Math.abs(u) < 1e-6 || Math.abs(v) < 1e-6) return true; // on a face, between the corner and the curve
        return inPoly(p.x, p.y);
      };
    const n = P.length,
      out = P.map(gone);
    if (!out.some(Boolean) || out.every(Boolean)) return P;
    // the run taken out (one, at the corner): from the first gone point after a kept one
    let i0 = out.findIndex((g, i) => g && !out[(i + n - 1) % n]);
    let i1 = i0;
    while (out[(i1 + 1) % n]) i1 = (i1 + 1) % n;
    // where the edges into and out of it cross the curve (as curve parameters), else the nearer curve end
    const cross = (A, B) => {
      let best = null;
      for (let k = 0; k < curve.length - 1; k++) {
        const c0 = curve[k],
          c1 = curve[k + 1],
          rx = B.x - A.x,
          ry = B.y - A.y,
          sx = c1.x - c0.x,
          sy = c1.y - c0.y,
          dn = rx * sy - ry * sx;
        if (Math.abs(dn) < 1e-12) continue;
        const t = ((c0.x - A.x) * sy - (c0.y - A.y) * sx) / dn,
          f = ((c0.x - A.x) * ry - (c0.y - A.y) * rx) / dn;
        if (t >= -1e-6 && t <= 1 + 1e-6 && f >= -1e-6 && f <= 1 + 1e-6 && (!best || t < best.t))
          best = { t, s: k + Math.max(0, Math.min(1, f)) };
      }
      if (best) return best.s;
      // (no crossing: the edge runs into the curve's end, where it meets the face)
      const dEnd = (c) => {
        const ex = B.x - A.x,
          ey = B.y - A.y,
          l2 = ex * ex + ey * ey || 1,
          t = Math.max(0, Math.min(1, ((c.x - A.x) * ex + (c.y - A.y) * ey) / l2));
        return len(A.x + ex * t - c.x, A.y + ey * t - c.y);
      };
      return dEnd(curve[0]) <= dEnd(curve[curve.length - 1]) ? 0 : curve.length - 1;
    };
    const at = (s) => {
        const k = Math.min(curve.length - 2, Math.floor(s)),
          f = s - k;
        return { x: curve[k].x + (curve[k + 1].x - curve[k].x) * f, y: curve[k].y + (curve[k + 1].y - curve[k].y) * f };
      },
      sIn = cross(P[(i0 + n - 1) % n], P[i0]),
      sOut = cross(P[(i1 + 1) % n], P[i1]),
      mid = [];
    if (sIn <= sOut) for (let k = Math.floor(sIn) + 1; k < sOut; k++) mid.push(curve[k]);
    else for (let k = Math.ceil(sIn) - 1; k > sOut; k--) mid.push(curve[k]);
    const ins = [at(sIn), ...mid, at(sOut)],
      kept = [];
    // P with the run replaced, starting just after it
    for (let k = (i1 + 1) % n; k !== i0; k = (k + 1) % n) kept.push(P[k]);
    const res = [...kept, ...ins];
    return res.filter(
      (v, k) =>
        len(v.x - res[(k + res.length - 1) % res.length].x, v.y - res[(k + res.length - 1) % res.length].y) > 1e-6,
    );
  }
  /** board id's outline q ([{x, y}], from panelOutline) with the strips past its rabbets joined on: one L-shaped
   *  outline, the step in it (the last computeJoints's PIECES), and any bevelled rabbet corner cut from it */
  function withRabbets(id, q) {
    let P = q.map((v) => ({ ...v })); // (as they are, arc tags too)
    for (const pc of PIECES) {
      if (pc.id !== id) continue;
      const [p0, p1, p2, p3] = pc.pts,
        n = P.length,
        k = P.findIndex((v) => len(v.x - p3.x, v.y - p3.y) < 0.5);
      if (k < 0) continue;
      // (the strip's corners in the outline's order: toward the step's inner corner p0 next, or before)
      const nx = P[(k + 1) % n],
        pv = P[(k + n - 1) % n],
        ins = len(nx.x - p0.x, nx.y - p0.y) < len(pv.x - p0.x, pv.y - p0.y) ? [p2, p1, p0] : [p0, p1, p2];
      P = [...P.slice(0, k), ...ins.map((v) => ({ x: v.x, y: v.y })), ...P.slice(k + 1)];
    }
    // a bevelled rabbet's corner: cut from the strip and, past it, from the other board's end
    for (const pc of PIECES) if (pc.cut && pc.cut.curve && (pc.id === id || pc.other === id)) P = bevelCut(P, pc.cut);
    return P;
  }
  /** a weight-saving hole's outline in its board's face, [[s, z], ...]: h.pts its four corners (s along the board from
   *  its first end, z across the width), each rounded to h.rc[i] (else h.r) as far as the corner allows (a quarter circle
   *  in n steps) */
  function holeOutline(h, n = 8) {
    // (kept per hole while its corners and rounding stay the same: the sim asks for it at every grid cell)
    const sig = JSON.stringify([h.pts, h.r, h.rc, n]);
    let c = OUTLINES.get(h);
    if (!c || c.sig !== sig) OUTLINES.set(h, (c = { sig, O: holeCorners(h, n).flatMap((q) => q.arc) }));
    return c.O;
  }
  const OUTLINES = new WeakMap();
  /** each corner of a hole: {B: the corner point, bis: the unit way into the hole from it, k: 1 / sin(half the
   *  angle) (the fillet's middle is (k - 1) r in along bis), arc: its rounded outline} */
  function holeCorners(h, n = 8) {
    const P = h.pts || [];
    return P.map((B, i) => {
      const A = P[(i + P.length - 1) % P.length],
        Cc = P[(i + 1) % P.length],
        la = len(A[0] - B[0], A[1] - B[1]) || 1e-9,
        lc = len(Cc[0] - B[0], Cc[1] - B[1]) || 1e-9,
        u = [(A[0] - B[0]) / la, (A[1] - B[1]) / la],
        v = [(Cc[0] - B[0]) / lc, (Cc[1] - B[1]) / lc],
        th = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1]))),
        bl = len(u[0] + v[0], u[1] + v[1]) || 1,
        bis = [(u[0] + v[0]) / bl, (u[1] + v[1]) / bl],
        k = 1 / Math.max(1e-6, Math.sin(th / 2)),
        rr = h.rc && h.rc[i] != null ? h.rc[i] : h.r,
        flat = { B, bis, k, arc: [[B[0], B[1]]], rmax: (Math.min(la, lc) / 2) * Math.tan(th / 2) };
      if (!(rr > 0) || th < 1e-3 || th > Math.PI - 1e-3) return flat;
      // (the fillet: tangent d along each edge, at most half the shorter edge)
      const d = Math.min(rr / Math.tan(th / 2), la / 2, lc / 2),
        r = d * Math.tan(th / 2),
        c = [B[0] + bis[0] * r * k, B[1] + bis[1] * r * k],
        t1 = [B[0] + u[0] * d, B[1] + u[1] * d],
        t2 = [B[0] + v[0] * d, B[1] + v[1] * d];
      let a1 = Math.atan2(t1[1] - c[1], t1[0] - c[0]),
        da = Math.atan2(t2[1] - c[1], t2[0] - c[0]) - a1;
      while (da > Math.PI) da -= 2 * Math.PI;
      while (da < -Math.PI) da += 2 * Math.PI;
      const arc = [];
      for (let j = 0; j <= n; j++)
        arc.push([c[0] + r * Math.cos(a1 + (da * j) / n), c[1] + r * Math.sin(a1 + (da * j) / n)]);
      return { ...flat, arc, r };
    });
  }
  /** its area (mm²) and middle */
  function holeArea(h) {
    const P = holeOutline(h);
    let A = 0,
      cs = 0,
      cz = 0;
    P.forEach((p, i) => {
      const q = P[(i + 1) % P.length],
        x = p[0] * q[1] - q[0] * p[1];
      A += x;
      cs += (p[0] + q[0]) * x;
      cz += (p[1] + q[1]) * x;
    });
    return { A: Math.abs(A) / 2, s: A ? cs / (3 * A) : 0, z: A ? cz / (3 * A) : 0 };
  }
  /** is board p stopped short of a side panel (p.zr: a brace, a part shelf): in the side view's slice the air runs round
   *  it */
  function partWidth(design, p) {
    return !!p.zr && (p.zr[0] > 0.5 || p.zr[1] < design.W - 0.5);
  }
  /** the cabinet's inside width at side-view point (x, y): between the side panels, less the slats standing there
   *  (boards parallel to them, design.slats {z, t, x0, x1, y0, y1}) where no hole of theirs opens */
  function widthAt(design, x, y) {
    let w = sideZ(design, 1, x, y) - sideZ(design, 0, x, y);
    for (const s of design.slats || []) if (onSlat(s, x, y) && !slatHoleAt(design, s, x, y)) w -= s.t || design.t;
    return Math.max(1, w);
  }
  /** is side-view point (x, y) on slat s: in its box, and in its outline when it is shaped (s.poly) */
  function onSlat(s, x, y) {
    if (!(x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1)) return false;
    if (!s.poly) return true;
    let inside = false;
    s.poly.forEach((A, i) => {
      const B = s.poly[(i + 1) % s.poly.length];
      if (A[1] > y !== B[1] > y && x < A[0] + ((y - A[1]) * (B[0] - A[0])) / (B[1] - A[1])) inside = !inside;
    });
    return inside;
  }
  /** is (x, y) inside one of slat s's holes */
  function slatHoleAt(design, s, x, y) {
    // (the holes by slat, kept while the list holds the same holes: the sim asks at every grid cell)
    const all = design.holes || [];
    let ix = SLAT_HOLES.get(all);
    if (!ix || ix.n !== all.length || all.some((h, k) => ix.ids[k] !== h)) {
      ix = { n: all.length, ids: all.slice(), by: new Map() };
      for (const h of all) if (h.sid != null) (ix.by.get(h.sid) || ix.by.set(h.sid, []).get(h.sid)).push(h);
      SLAT_HOLES.set(all, ix);
    }
    for (const h of ix.by.get(s.id) || []) {
      const P = h.pts || [];
      let x0 = Infinity,
        x1 = -Infinity,
        y0 = Infinity,
        y1 = -Infinity;
      for (const q of P) {
        if (q[0] < x0) x0 = q[0];
        if (q[0] > x1) x1 = q[0];
        if (q[1] < y0) y0 = q[1];
        if (q[1] > y1) y1 = q[1];
      }
      if (x < x0 || x > x1 || y < y0 || y > y1) continue; // (outside its box)
      const O = holeOutline(h, 4);
      let inside = false;
      for (let k = 0, m = O.length - 1; k < O.length; m = k++) {
        const A = O[m],
          B = O[k];
        if (A[1] > y !== B[1] > y && x < A[0] + ((y - A[1]) * (B[0] - A[0])) / (B[1] - A[1])) inside = !inside;
      }
      if (inside) return true;
    }
    return false;
  }
  const SLAT_HOLES = new WeakMap();

  /** Corner ports: a board turned across the width (p.tw) and stopped short of one side panel (p.zr), running along
   *  the cabinet, closes off a triangle against that side panel and a board parallel to it (the floor or the top):
   *  a port along it, its mouth where one end reaches the cabinet's outside. Each as a round port of the same area and
   *  length (the model's way with a port it can't see in the side view's slice), centred on the triangle:
   *  {id: 'c' + board id, x, y (on the outside wall's centre-line), nx, ny (out), d, L, n: 1, wallA (the board's own
   *  section in the corner, mm2: out of the chamber with the port), corner: board id, S (mm2)} */
  function cornerPorts(design) {
    const W = design.W,
      tD = design.t,
      all = (design.panels || []).filter((q) => !q.arc && !q.fabric),
      pts = all.flatMap((q) => panelOutline(q, tD)),
      out = [];
    for (const p of all) {
      if (!p.tw || !partWidth(design, p)) continue;
      const t = p.t || tD,
        L = len(p.x2 - p.x1, p.y2 - p.y1) || 1,
        ux = (p.x2 - p.x1) / L,
        uy = (p.y2 - p.y1) / L,
        nx = -uy,
        ny = ux,
        sl = p.tw, // (across the board's normal, per mm across the width)
        side0 = p.zr[0] < 0.5,
        side1 = p.zr[1] > W - 0.5;
      if (side0 === side1) continue;
      const zc = (p.zr[0] + p.zr[1]) / 2, // (its turn is about the middle of its own span)
        zS = side0 ? 0 : W,
        dir = side0 ? 1 : -1, // (away from that side panel)
        dS = sl * (zS - zc), // its plane at the side panel, along its normal from its side-view line
        uP = (x, y) => (x - p.x1) * ux + (y - p.y1) * uy;
      let best = null;
      for (const q of all) {
        if (q === p || partWidth(design, q)) continue;
        const Lq = len(q.x2 - q.x1, q.y2 - q.y1) || 1;
        if (Math.abs(ux * (q.y2 - q.y1) - uy * (q.x2 - q.x1)) / Lq > 0.05) continue; // (parallel to it only)
        const q0 = uP(q.x1, q.y1),
          q1 = uP(q.x2, q.y2);
        if (Math.max(q0, q1) < L / 2 || Math.min(q0, q1) > L / 2) continue; // (along its middle)
        const dq = (q.x1 - p.x1) * nx + (q.y1 - p.y1) * ny,
          sg = Math.sign(dq - dS) || 1,
          vf = dq - (sg * (q.t || tD)) / 2, // that board's face toward it
          vp = dS + (sg * t * Math.sqrt(1 + sl * sl)) / 2, // its own face toward that board, at the side panel
          h0 = sg * (vf - vp);
        if (!(h0 > 1) || Math.sign(sl * dir) !== sg) continue; // (it has to close in on that board away from the side)
        const wz = h0 / Math.abs(sl);
        if (wz > p.zr[1] - p.zr[0] + 2 * t) continue; // (it stops before it gets there: no closed corner)
        if (!best || h0 < best.h0) best = { sg, vf, h0, wz };
      }
      if (!best) continue;
      // the mouth: the end of it nearer the cabinet's outside, along it
      const us = pts.map((v) => uP(v.x, v.y)),
        d1 = -Math.min(...us),
        d2 = Math.max(...us) - L,
        m1 = d1 <= d2,
        dist = Math.max(0, m1 ? d1 : d2);
      if (dist > 3 * t) continue;
      const S = (best.h0 * best.wz) / 2,
        vc = best.vf - (best.sg * best.h0) / 3, // (the triangle's middle, across)
        uc = m1 ? -dist / 2 : L + dist / 2; // (the outside wall's middle, along)
      out.push({
        id: 'c' + p.id,
        x: p.x1 + ux * uc + nx * vc,
        y: p.y1 + uy * uc + ny * vc,
        nx: m1 ? -ux : ux,
        ny: m1 ? -uy : uy,
        d: 2 * Math.sqrt(S / Math.PI),
        L: L + dist,
        n: 1,
        wallA: t * Math.hypot(best.h0, best.wz),
        corner: p.id,
        S,
      });
    }
    return out;
  }
  // ---------------- main analysis ----------------
  const OUT = 1;
  function analyse(design, lib) {
    // (corner ports, from the part-width boards that make them, before those are taken out)
    const corners = cornerPorts(design);
    if ((design.panels || []).some((p) => p.fabric || partWidth(design, p)))
      design = { ...design, panels: design.panels.filter((p) => !p.fabric && !partWidth(design, p)) }; // fabric lets sound through, and the air runs round a part-width board
    // a weight-saving hole lets the air through its board: a round port of the same area, the board's thickness long
    {
      const ht = [];
      for (const h of design.holes || []) {
        const p = design.panels.find((q) => q.id === h.pid);
        // (h.mouth: the opening of a corner port, which carries its air: not a port of its own)
        if (!p || p.arc || h.mouth || holeGaps(design, h).length) continue; // (one the middle passes through opens the board: makeGrid)
        const L = len(p.x2 - p.x1, p.y2 - p.y1) || 1,
          ux = (p.x2 - p.x1) / L,
          uy = (p.y2 - p.y1) / L,
          a = holeArea(h);
        if (!(a.A > 1)) continue;
        ht.push({
          id: 'h' + h.id,
          x: p.x1 + ux * a.s,
          y: p.y1 + uy * a.s,
          nx: -uy,
          ny: ux,
          d: 2 * Math.sqrt(a.A / Math.PI),
          L: p.t || design.t,
          n: 1,
          mount: { pid: p.id },
        });
      }
      ht.push(...corners);
      if (ht.length) design = { ...design, tubes: [...(design.tubes || []), ...ht] };
    }
    const warnings = [];
    // (Wa: the width at a point; areas and volumes take it where they are, exact for flat angled side panels)
    const Wa = (x, y) => widthAt(design, x, y),
      tDef = design.t;
    const joints = computeJoints(design);
    const quads = design.panels.map((p) => panelOutline(p, tDef));
    const walls = [];
    quads.forEach((q) => walls.push(...quadEdges(q)));
    // measure paths
    const paths = (design.paths || [])
      .filter((p) => p.pts && p.pts.length >= 2)
      .map((p) => ({ src: p, m: measurePath(p, walls, quads) }));
    // barrier lines at path ends (cross-sections)
    const barriers = [];
    const pname = (P) => P.src.name || P.src.id;
    // the duct's width straight across at a sample: blind to a board ahead, unlike the fanned h
    const across = (q) => (q.dL0 < MAXRAY && q.dR0 < MAXRAY ? q.dL0 + q.dR0 : q.h);
    const acrossAt = (x, y, nx, ny) => {
      const a = castRay(walls, x, y, nx, ny),
        b = castRay(walls, x, y, -nx, -ny);
      return a < MAXRAY && b < MAXRAY ? a + b : Infinity;
    };
    // ends that meet (within 12 mm) are a junction. The path whose end there is the odd one out (the trunk two
    // branches leave, or the one two ducts run into; of two, the one starting there) owns the air there, its end left
    // open to it; the others join it there, each with its end plane in its own channel
    {
      const ends = [];
      for (const P of paths)
        if (P.m.samples.length) {
          const q = P.src.pts;
          ends.push({ P, k: 0, x: q[0].x, y: q[0].y }, { P, k: 1, x: q[q.length - 1].x, y: q[q.length - 1].y });
        }
      const done = new Set();
      for (const a of ends) {
        if (done.has(a)) continue;
        const grp = [a, ...ends.filter((b) => b.P !== a.P && !done.has(b) && len(b.x - a.x, b.y - a.y) <= 12)];
        if (grp.length < 2) continue;
        grp.forEach((b) => done.add(b));
        const ns = grp.filter((b) => b.k === 0).length,
          ne = grp.length - ns,
          own =
            ne === 1 && ns > 1
              ? grp.find((b) => b.k === 1)
              : grp.find((b) => b.k === 0 && (ns === 1 || ne < 2)) || grp[0];
        for (const b of grp) (b.P.junc || (b.P.junc = []))[b.k] = b === own ? { own: true } : { to: own.P, k: own.k };
      }
    }
    for (const P of paths) {
      const S = P.m.samples;
      if (!S.length) continue;
      P.endInfo = [];
      for (const k of [0, 1]) {
        const smp = k === 0 ? S[0] : S[S.length - 1];
        const dx = k === 0 ? -smp.tx : smp.tx,
          dy = k === 0 ? -smp.ty : smp.ty;
        const step = k === 0 ? 1 : -1;
        // (the trunk's end at a junction: open to the air there, where the others join it)
        const jn = P.junc && P.junc[k];
        if (jn && jn.own) {
          P.endInfo.push({ closed: true, smp, stub: 0, junction: true });
          continue;
        }
        // (an end under a mouth in a side panel: open there, through the panel; its channel runs on, no plane across)
        const um = mouthAt(design, smp.x, smp.y);
        if (um) {
          P.endInfo.push({ closed: true, smp, stub: 0, mouth: um });
          continue;
        }
        const fwd = castRay(walls, smp.x, smp.y, dx, dy);
        // the duct's own width near this end (a path may start inside the chamber it leaves)
        let duct = Infinity;
        for (const q of S) if (Math.abs(q.s - smp.s) <= 120 && !q.inside) duct = Math.min(duct, across(q));
        // the space between the end and the board ahead: wider than the duct, it is a chamber (the one in front of
        // a horn's driver, say), not the duct running on to a closed end
        const pocket = acrossAt(smp.x + dx * fwd * 0.5, smp.y + dy * fwd * 0.5, smp.nx, smp.ny);
        const toChamber = isFinite(pocket) && pocket > 1.5 * duct;
        if (!jn && fwd < Math.max(0.6 * smp.h, 25) && !toChamber) {
          // a closed end: the duct runs on to the board. Within ~0.45 of its width of that board the fanned side
          // rays hit the end board instead of the sides, so those samples take the area of the first one clear of
          // it; the gap between the path's end and the board becomes a stub of the end's area (P.endInfo.stub)
          let j = k === 0 ? 0 : S.length - 1;
          const gap = (q) => fwd + Math.abs(q.s - smp.s);
          while (S[j + step] && gap(S[j]) < 0.45 * across(S[j]) && Math.abs(S[j].s - smp.s) < P.m.L / 2) j += step;
          for (let i = k === 0 ? 0 : S.length - 1; i !== j; i += step) S[i].h = S[j].h;
          P.endInfo.push({ closed: true, smp, stub: fwd });
          continue;
        }
        // otherwise the end plane is the last sample (walking inwards) that still has boards on both sides
        let j = k === 0 ? 0 : S.length - 1;
        const ok = (q) => isFinite(q.dL0) && q.dL0 < MAXRAY && isFinite(q.dR0) && q.dR0 < MAXRAY && !q.inside;
        // the end plane must also sit inside the duct: no sudden jump in height compared with ~40 mm further in
        const look = Math.max(3, Math.round(40 / SAMPLE));
        const settled = (jj) => {
          const q = S[jj + step * look];
          if (!q || !ok(q)) return true;
          return S[jj].dL0 + S[jj].dR0 <= 1.6 * (q.dL0 + q.dR0);
        };
        while (j >= 0 && j < S.length && !(ok(S[j]) && settled(j))) j += step;
        // (joining another path at a junction: on in until its own channel, no wider than 1.25 x its narrowest over
        // the next 200 mm; right at the junction the open air there reads as the channel)
        if (jn) {
          const narrow = (jj) => {
            let m = Infinity;
            for (let i = jj; i >= 0 && i < S.length && Math.abs(S[i].s - S[jj].s) <= 200; i += step)
              if (ok(S[i])) m = Math.min(m, across(S[i]));
            return m;
          };
          while (
            j >= 0 &&
            j < S.length &&
            Math.abs(S[j].s - smp.s) < P.m.L / 2 &&
            !(ok(S[j]) && across(S[j]) <= 1.25 * narrow(j))
          )
            j += step;
          if (j < 0 || j >= S.length) j = k === 0 ? 0 : S.length - 1;
        }
        if (j < 0 || j >= S.length) j = k === 0 ? 0 : S.length - 1;
        const e = S[j];
        let dl = ok(e) ? e.dL0 : e.dL,
          dr = ok(e) ? e.dR0 : e.dR,
          at = e,
          ext = 0;
        let w = 0,
          bar = null;
        if (ok(e)) {
          // the end plane goes where the duct ends (it opens into a chamber or the room, or meets another channel),
          // found in 1 mm steps on from the last sample; the bit of duct between them becomes a stub
          // (P.endInfo.stub). Each side's wall is followed, casting square to it, to its end (the ray lost, or a
          // quarter further away), and that end point is taken along the path. The plane goes halfway between the
          // two walls' ends, or at the end of the one that stops if the other runs on (a chamber's wall), across from
          // wall to wall: halfway, as one flared wall and one flat leave the mouth slanting across the path.
          // A path starting inside the chamber it leaves can be further from its duct's end.
          const lim = Math.min(toChamber ? 200 : Math.max(2 * SAMPLE, across(e)), castRay(walls, e.x, e.y, dx, dy));
          const side = (nx, ny) => {
            const h0 = castHit(walls, e.x, e.y, nx, ny);
            if (!h0.seg) return null;
            const sx = h0.seg[1].x - h0.seg[0].x,
              sy = h0.seg[1].y - h0.seg[0].y,
              sl = Math.hypot(sx, sy) || 1;
            let mx = -sy / sl,
              my = sx / sl;
            if (mx * nx + my * ny < 0) {
              mx = -mx;
              my = -my;
            }
            const d0 = h0.t * (mx * nx + my * ny);
            let end = { x: e.x + nx * h0.t, y: e.y + ny * h0.t },
              stops = false;
            for (let k = 1; k < lim; k++) {
              const px = e.x + dx * k,
                py = e.y + dy * k,
                hk = castHit(walls, px, py, mx, my),
                v = hk.t;
              // the same wall: hit, not much further, and a face within 25° of the first (a flare's next board is,
              // the face round a corner is not)
              const same =
                v < MAXRAY &&
                v <= 1.25 * d0 + 1 &&
                Math.abs((hk.seg[1].x - hk.seg[0].x) * sx + (hk.seg[1].y - hk.seg[0].y) * sy) >=
                  0.906 * Math.hypot(hk.seg[1].x - hk.seg[0].x, hk.seg[1].y - hk.seg[0].y) * sl;
              if (!same) {
                stops = true;
                break;
              }
              end = { x: px + mx * v, y: py + my * v };
            }
            return { end, stops, along: (end.x - e.x) * dx + (end.y - e.y) * dy, mx, my };
          };
          const L = side(e.nx, e.ny),
            R = side(-e.nx, -e.ny);
          // (a wall that already stopped behind the sample: the duct ended there, the plane stays at the sample)
          if (L && R && (L.stops || R.stops) && !(L.stops && L.along < 0.5) && !(R.stops && R.along < 0.5)) {
            ext = Math.max(0, L.stops && R.stops ? (L.along + R.along) / 2 : L.stops ? L.along : R.along);
            at = { x: e.x + dx * ext, y: e.y + dy * ext };
            // across the end plane: a wall that stops at its end, one that runs on where the plane meets it
            const across1 = (S) => {
              if (S.stops) return S.end;
              const t = castRay(walls, at.x, at.y, S.mx, S.my);
              return t < MAXRAY ? { x: at.x + S.mx * t, y: at.y + S.my * t } : S.end;
            };
            const a = across1(L),
              b = across1(R);
            w = Math.hypot(a.x - b.x, a.y - b.y);
            at.a = a; // (the opening's two sides, for its size drawn across it)
            at.b = b;
            bar = { x1: a.x + L.mx * 3, y1: a.y + L.my * 3, x2: b.x + R.mx * 3, y2: b.y + R.my * 3 };
          }
          // (a junction's: square across its own channel at the sample; followed out into the open junction a wall
          // can carry the plane anywhere)
          if (!(ext >= 0.5) || jn) {
            ext = 0;
            at = e;
            w = 0;
            bar = null;
          }
        }
        barriers.push({
          ...(bar || {
            x1: at.x + e.nx * (dl + 3),
            y1: at.y + e.ny * (dl + 3),
            x2: at.x - e.nx * (dr + 3),
            y2: at.y - e.ny * (dr + 3),
          }),
          path: P.src.id,
        });
        P.endInfo.push({ closed: false, smp: e, dx, dy, stub: ext, at, wr: w ? w / across(e) : 1 });
      }
      P.sA = P.endInfo[0].closed ? 0 : P.endInfo[0].smp.s;
      P.sB = P.endInfo[1].closed ? P.m.L : P.endInfo[1].smp.s;
      if (P.sB - P.sA < 5) {
        P.sA = 0;
        P.sB = P.m.L;
      }
      if (P.m.bad.length) warnings.push(`Path ${pname(P)} passes through a board — move it into the air channel.`);
    }
    const g = makeGrid(design, barriers);
    const regions = [];
    if (!g) return { empty: true, warnings, quads, paths, barriers };
    // outside
    for (let i = 0; i < g.nx; i++) {
      flood(g, i, OUT);
      flood(g, (g.ny - 1) * g.nx + i, OUT);
    }
    for (let j = 0; j < g.ny; j++) {
      flood(g, j * g.nx, OUT);
      flood(g, j * g.nx + g.nx - 1, OUT);
    }
    // path interiors
    let next = 2;
    for (const P of paths) {
      P.label = 0;
      const S = P.m.samples;
      for (let k = 1; k < S.length - 1; k++) {
        if (S[k].s < P.sA - 1 || S[k].s > P.sB + 1) continue; // the bit of path beyond a mouth plane is outside by design
        const l = labelAt(g, S[k].x, S[k].y);
        if (l === 0) {
          if (!P.label) P.label = next++;
          flood(g, cellOf(g, S[k].x, S[k].y), P.label);
        } else if (l === OUT && !P.leakOut) {
          P.leakOut = true;
        }
      }
      if (P.label) regions[P.label] = { kind: 'path', path: P.src.id, cells: 0 };
    }
    // remaining enclosed regions -> chambers
    for (let k = 0; k < g.lab.length; k++) {
      if (g.lab[k] === 0) {
        const lab = next++;
        const n = flood(g, k, lab);
        regions[lab] = { kind: 'chamber', cells: n };
      }
    }
    // region stats
    const sx = new Float64Array(next),
      sy = new Float64Array(next),
      cnt = new Float64Array(next),
      sw = new Float64Array(next), // (the width summed over its cells)
      edge = regionEdgeAir(g, quads, next);
    for (let k = 0; k < g.lab.length; k++) {
      const l = g.lab[k];
      if (l < 2) continue;
      const i = k % g.nx,
        j = (k - i) / g.nx;
      sx[l] += g.x0 + (i + 0.5) * g.c;
      sy[l] += g.y0 + (j + 0.5) * g.c;
      sw[l] += Wa(g.x0 + (i + 0.5) * g.c, g.y0 + (j + 0.5) * g.c);
      cnt[l]++;
    }
    regions.forEach((r, l) => {
      if (!r) return;
      // the whole air cells, plus the air the raster's half-cell-fat boards cover along the region's edge
      r.cells = cnt[l];
      r.area = cnt[l] * g.c * g.c + edge[l];
      r.cx = sx[l] / (cnt[l] || 1);
      r.cy = sy[l] / (cnt[l] || 1);
      r.W = cnt[l] ? sw[l] / cnt[l] : Wa(r.cx, r.cy); // its mean width
      r.V = (r.area * r.W) / 1e6; // litres
      r.label = l;
    });
    for (const P of paths) {
      if (P.leakOut)
        warnings.push(
          `Path ${pname(P)}: part of the channel is open to the outside — close the gap or end the path at the opening.`,
        );
      const expected = P.m.samples.reduce(
        (a, s, i, arr) => a + (i ? ((s.s - arr[i - 1].s) * (s.h + arr[i - 1].h)) / 2 : 0),
        0,
      );
      if (P.label && regions[P.label] && regions[P.label].area > expected * 2.2 + 5000)
        warnings.push(
          `Path ${pname(P)}: its air region is much larger than the measured channel (leaks into a chamber?).`,
        );
    }

    // ---------- drivers ----------
    // (what a probe from a driver or a port found: open air, a chamber, a point along a path, or a board)
    const side = (pr) => {
      if (pr.label === -1) return { kind: 'blocked' };
      if (pr.label === OUT) return { kind: 'air' };
      const reg = regions[pr.label];
      if (!reg) return { kind: 'blocked' };
      if (reg.kind === 'chamber') return { kind: 'chamber', label: pr.label, x: pr.x, y: pr.y };
      const P = paths.find((q) => q.label === pr.label);
      const pj = projectToChannel(P, pr.x, pr.y);
      return { kind: 'path', path: P.src.id, s: pj.s, x: pj.x, y: pj.y };
    };
    const driverInfo = (design.drivers || []).map((d) => {
      const spec = lib(d.key, d);
      const nl = len(d.nx, d.ny) || 1,
        nx = d.nx / nl,
        ny = d.ny / nl;
      const t = tDef;
      const f = probe(g, d.x, d.y, nx, ny, t / 2 + g.c, t / 2 + 200);
      const r = probe(g, d.x, d.y, -nx, -ny, t / 2 + g.c, t / 2 + 200);
      const info = {
        d,
        spec,
        front: side(f),
        rear: side(r),
        nx,
        ny,
        horn: spec && spec.cd && lib.horn ? lib.horn(d) : null,
      };
      if (!spec) warnings.push(`Driver ${d.id}: no driver selected.`);
      if (info.front.kind === 'blocked' || (info.rear.kind === 'blocked' && !(spec && spec.cd)))
        warnings.push(`Driver ${d.id}: ${spec && spec.cd ? 'its horn mouth' : 'one side'} is blocked by a panel.`); // a compression driver's back is sealed
      return info;
    });

    // ---------- round ports (design.tubes) ----------
    // a tube through a board: its open outer end flush with the face it points out of (nx, ny), its body L long back
    // into whatever is behind the board; n of them side by side across the width, d their inside diameter
    const tubeInfo = (design.tubes || []).map((tb) => {
      const nl = len(tb.nx, tb.ny) || 1,
        nx = tb.nx / nl,
        ny = tb.ny / nl,
        mp = tb.mount && design.panels.find((q) => q.id === tb.mount.pid),
        Tb = (mp && mp.t) || tDef, // the board it goes through: its shortest length
        L = Math.max(tb.L || 0, Tb),
        back = L - Tb / 2; // centre-line of the board to the inner end
      const info = {
        tb,
        nx,
        ny,
        L,
        d: Math.max(5, tb.d || 100),
        n: Math.max(1, Math.round(tb.n || 1)),
        Tb,
        outer: side(probe(g, tb.x, tb.y, nx, ny, Tb / 2 + g.c, Tb / 2 + 200)),
        inner: side(probe(g, tb.x, tb.y, -nx, -ny, Math.max(Tb / 2 + g.c, back), back + 200)),
        ix: tb.x - nx * back,
        iy: tb.y - ny * back,
      };
      if (info.outer.kind === 'blocked' || info.inner.kind === 'blocked')
        warnings.push(
          `${String(tb.id)[0] === 'h' ? 'Hole ' + String(tb.id).slice(1) : 'Round port ' + tb.id}: one side is blocked by a board.`,
        );
      return info;
    });

    // ---------- path ends ----------
    for (const P of paths) {
      const ends = [];
      for (const which of ['start', 'end']) {
        const ei = P.endInfo[which === 'start' ? 0 : 1];
        const smp = ei.smp;
        const dx = which === 'start' ? -smp.tx : smp.tx,
          dy = which === 'start' ? -smp.ty : smp.ty;
        const o = ei.at || smp;
        const pr = ei.closed ? { label: -1 } : probe(g, o.x, o.y, dx, dy, g.c * 2.5, g.c * 2.5 + 40);
        let e;
        if (pr.label === -1) e = { kind: 'closed' };
        else if (pr.label === OUT) e = { kind: 'open' };
        else {
          const reg = regions[pr.label];
          if (!reg || pr.label === P.label) e = { kind: 'closed' };
          else if (reg.kind === 'chamber') e = { kind: 'chamber', label: pr.label };
          else {
            const Q = paths.find((q) => q.label === pr.label);
            const pj = projectToChannel(Q, pr.x, pr.y);
            e = { kind: 'path', path: Q.src.id, s: pj.s };
          }
        }
        const ov = which === 'start' ? P.src.startMode : P.src.endMode;
        if (P.junc && P.junc[which === 'start' ? 0 : 1] && P.junc[which === 'start' ? 0 : 1].to) {
          const jn = P.junc[which === 'start' ? 0 : 1];
          e = { kind: 'path', path: jn.to.src.id, s: jn.k === 0 ? jn.to.sA : jn.to.sB };
        }
        if (ei.mouth && ov !== 'closed') e = { kind: 'open', mouth: ei.mouth };
        if (ov === 'closed') e = { kind: 'closed' };
        e.h = smp.h * (ei.wr || 1); // at the end plane
        e.W = Wa(o.x, o.y);
        e.S = (e.h * e.W) / 1e6;
        e.x = o.x;
        e.y = o.y;
        if (e.mouth) {
          // the mouth's area over this channel's air (the boards under it left out), and its middle there
          let n = 0,
            sx = 0,
            sy = 0;
          for (let j = 0; j < g.ny; j++)
            for (let i = 0; i < g.nx; i++) {
              const x = g.x0 + (i + 0.5) * g.c,
                y = g.y0 + (j + 0.5) * g.c;
              if (g.lab[j * g.nx + i] !== P.label || !inPoly(e.mouth.pts, x, y)) continue;
              n++;
              sx += x;
              sy += y;
            }
          const mm = mouthMid(e.mouth);
          e.S = (n ? n * g.c * g.c : mm.A) / 1e6;
          e.mx = n ? sx / n : mm.x;
          e.my = n ? sy / n : mm.y;
        }
        ends.push(e);
      }
      P.ends = ends;
    }

    // ---------- network ----------
    const nodes = new Map(); // id -> parent (union-find)
    const find = (a) => {
      while (nodes.get(a) !== a) {
        nodes.set(a, nodes.get(nodes.get(a)));
        a = nodes.get(a);
      }
      return a;
    };
    const mk = (a) => {
      if (!nodes.has(a)) nodes.set(a, a);
      return a;
    };
    const unite = (a, b) => {
      mk(a);
      mk(b);
      const ra = find(a),
        rb = find(b);
      if (ra !== rb) nodes.set(ra, rb);
    };
    const splits = new Map(); // path id -> sorted s list
    const byId = new Map(paths.map((P) => [P.src.id, P]));
    const addSplit = (pid, s) => {
      const P = byId.get(pid);
      if (P) s = Math.min(P.sB, Math.max(P.sA, s));
      if (!splits.has(pid)) splits.set(pid, []);
      splits.get(pid).push(s);
    };
    for (const P of paths) {
      addSplit(P.src.id, P.sA);
      addSplit(P.src.id, P.sB);
    }
    for (const di of driverInfo) for (const sd of [di.front, di.rear]) if (sd.kind === 'path') addSplit(sd.path, sd.s);
    for (const ti of tubeInfo) for (const sd of [ti.outer, ti.inner]) if (sd.kind === 'path') addSplit(sd.path, sd.s);
    for (const P of paths) for (const e of P.ends) if (e.kind === 'path') addSplit(e.path, e.s);
    for (const [pid, list] of splits) {
      list.sort((a, b) => a - b);
      const u = [];
      for (const s of list)
        if (!u.length || s - u[u.length - 1] > 1.5) u.push(s);
        else u[u.length - 1] = u[u.length - 1];
      splits.set(pid, u);
    }
    const nodeAt = (pid, s) => {
      const list = splits.get(pid);
      let bi = 0,
        bd = Infinity;
      list.forEach((v, i) => {
        const d = Math.abs(v - s);
        if (d < bd) {
          bd = d;
          bi = i;
        }
      });
      return mk(`P${pid}:${bi}`);
    };
    // Box standing waves (design.chamberModes): a chamber without fiberglass is carried as a 1-D air line along its
    // longest dimension, closed at both ends, its cross-section the volume over that length; whatever opens into it
    // (a driver's side, a port's inner end) joins the line where it sits. Its first modes (c / 2L, ...) then show in
    // the response, and where the driver and the port sit along the box matters. Otherwise a chamber is one lumped
    // volume, as in Hornresp.
    const modal = new Map(); // label -> {cx, cy, ux, uy, s0, s1, at: [{node, s}]}
    // (the sound absorption of a cabinet's bare inside walls, wood panels at 100-1000 Hz: they flex and take in a
    // little; with none the modes would ring on forever)
    const BOX_ALPHA = 0.08;
    // every chamber's inside size along its own two axes (r.dims: L the longer, H across it), for its standing waves
    regions.forEach((r, l) => {
      if (!r || r.kind !== 'chamber') return;
      let n = 0,
        sx = 0,
        sy = 0,
        sxx = 0,
        syy = 0,
        sxy = 0;
      for (let k = 0; k < g.lab.length; k++)
        if (g.lab[k] === l) {
          const i = k % g.nx,
            x = g.x0 + (i + 0.5) * g.c,
            y = g.y0 + ((k - i) / g.nx + 0.5) * g.c;
          n++;
          sx += x;
          sy += y;
          sxx += x * x;
          syy += y * y;
          sxy += x * y;
        }
      if (n < 8) return;
      const cx = sx / n,
        cy = sy / n,
        a = sxx / n - cx * cx,
        b = sxy / n - cx * cy,
        d = syy / n - cy * cy,
        th = 0.5 * Math.atan2(2 * b, a - d), // the principal axis
        ux = Math.cos(th),
        uy = Math.sin(th);
      let s0 = Infinity,
        s1 = -Infinity,
        t0 = Infinity,
        t1 = -Infinity;
      for (let k = 0; k < g.lab.length; k++)
        if (g.lab[k] === l) {
          const i = k % g.nx,
            x = g.x0 + (i + 0.5) * g.c - cx,
            y = g.y0 + ((k - i) / g.nx + 0.5) * g.c - cy,
            s = x * ux + y * uy,
            t = -x * uy + y * ux;
          s0 = Math.min(s0, s);
          s1 = Math.max(s1, s);
          t0 = Math.min(t0, t);
          t1 = Math.max(t1, t);
        }
      r.dims = { L: s1 - s0 + g.c, H: t1 - t0 + g.c, ux, uy };
      if (!design.chamberModes) return;
      // (a fibre fill or lining keeps the modes: the line is filled, or its walls take in more, damping them as much as
      // the fiberglass does)
      // (its ends: about a cell and a half past the outermost cells' centres, as the cells by a board count as board)
      modal.set(l, { cx, cy, ux, uy, s0: s0 - 1.5 * g.c, s1: s1 + 1.5 * g.c, at: [] });
    });
    // (smp: the opening's points [x, y, zf] (zf 0..1 across the width), A its area (m^2): the cross modes' coupling to
    // it, the average of each mode's shape over it. It joins the line through them: its own node, ext)
    const chamberNode = (label, x, y, smp, A) => {
      const M = modal.get(label);
      if (!M || !isFinite(x)) return mk(`C${label}`);
      const k = M.at.length,
        node = mk(`C${label}#${k}`),
        ext = mk(`C${label}@${k}`),
        s = Math.max(M.s0, Math.min(M.s1, (x - M.cx) * M.ux + (y - M.cy) * M.uy));
      M.at.push({ node, s, ext, smp: smp && smp.length ? smp : [[x, y, 0.5]], A: A > 0 ? A : 0.01 });
      return ext;
    };

    const net = {
      space: design.space || 1,
      eg: design.eg != null ? design.eg : 2.83,
      rg: design.rg || 0,
      dist: 1,
      nodes: [],
      ducts: [],
      chambers: [],
      radiators: [],
      drivers: [],
      lumped: [],
      modal: [], // (a chamber's cross modes, between its air line and what opens into it: HornCore)
      splMode: design.splMode,
    };
    const used = new Set();
    const lossMul = design.losses ? 1 : 0;
    // first / last: this stretch reaches the path's start / end, where a stub may carry the duct on to the end plane
    const pathPieces = (P, sA, sB, first, last) => {
      // the samples between sA and sB, with ones made at sA and sB themselves: a split (a driver, a junction) can
      // fall between two samples, and the duct must still run to it
      const S = P.m.samples.filter((q) => q.s > sA + 1e-6 && q.s < sB - 1e-6);
      S.unshift(sampleAt(P.m.samples, sA));
      S.push(sampleAt(P.m.samples, sB));
      const pieces = [];
      // decimate: keep points every ~30 mm or where area bends
      const keep = [S[0]];
      for (let i = 1; i < S.length - 1; i++) {
        const last = keep[keep.length - 1];
        if (S[i].s - last.s >= 30 || Math.abs(S[i + 1].h - 2 * S[i].h + S[i - 1].h) > 0.04 * S[i].h) keep.push(S[i]);
      }
      if (S.length > 1) keep.push(S[S.length - 1]);
      // lining on the walls each side of a sample (found where its straight side rays hit)
      const lin = (q) => {
        if (!q._lin) {
          q._lin = [
            liningAt(design, q.x + q.nx * q.dL0, q.y + q.ny * q.dL0),
            liningAt(design, q.x - q.nx * q.dR0, q.y - q.ny * q.dR0),
          ];
        }
        return q._lin;
      };
      const openH = (q) => {
        const l = lin(q);
        return Math.max(0.3 * q.h, q.h - (l[0] ? l[0].d : 0) - (l[1] ? l[1].d : 0));
      };
      for (let i = 1; i < keep.length; i++) {
        const a = keep[i - 1],
          b = keep[i];
        const L = (b.s - a.s) / 1000;
        if (L <= 0) continue;
        const ha = openH(a),
          hb = openH(b),
          wa = Wa(a.x, a.y),
          wb = Wa(b.x, b.y),
          piece = {
            type: 'con',
            S1: (ha * wa) / 1e6,
            S2: (hb * wb) / 1e6,
            L,
            P1: (2 * (ha + wa)) / 1000,
            P2: (2 * (hb + wb)) / 1000,
          };
        const ls = [...lin(a), ...lin(b)].filter(Boolean);
        if (ls.length)
          piece.lin = {
            Pl: (((wa + wb) / 2000) * ls.length) / 2,
            d: ls.reduce((s, q) => s + q.d, 0) / ls.length / 1000,
            sigma: ls.reduce((s, q) => s + fiberProps(q.dens).sigma, 0) / ls.length,
          };
        pieces.push(piece);
      }
      // the duct carried on from its last sample to the end plane (P.endInfo.stub): to the board of a closed end, or
      // to where it opens into a chamber or the room, its width there ei.wr times the sample's
      const stub = (ei, q, beside, atStart) => {
        if (!ei || !q || !(ei.stub > 0.5)) return null;
        const hq = openH(q),
          he = hq * (ei.wr || 1),
          [h1, h2] = atStart ? [he, hq] : [hq, he],
          wq = Wa(q.x, q.y),
          p = { type: 'con', S1: (h1 * wq) / 1e6, S2: (h2 * wq) / 1e6, L: ei.stub / 1000 };
        p.P1 = (2 * (h1 + wq)) / 1000;
        p.P2 = (2 * (h2 + wq)) / 1000;
        if (beside && beside.lin) p.lin = beside.lin;
        return p;
      };
      const pa = first && stub(P.endInfo[0], keep[0], pieces[0], true),
        pb = last && stub(P.endInfo[1], keep[keep.length - 1], pieces[pieces.length - 1], false);
      if (pa) pieces.unshift(pa);
      if (pb) pieces.push(pb);
      return pieces;
    };
    for (const P of paths) {
      const list = splits.get(P.src.id);
      for (let i = 1; i < list.length; i++) {
        const a = mk(`P${P.src.id}:${i - 1}`),
          b = mk(`P${P.src.id}:${i}`);
        const pieces = pathPieces(P, list[i - 1], list[i], i === 1, i === list.length - 1);
        if (pieces.length)
          net.ducts.push({ a, b, pieces, loss: lossMul * (P.src.loss != null ? P.src.loss : 1), path: P.src.id });
        else unite(a, b);
      }
    }
    // path ends
    const chamberPorts = new Map(); // label -> [{S, Leff}]
    for (const P of paths) {
      const list = splits.get(P.src.id);
      P.ends.forEach((e, k) => {
        const nid = mk(`P${P.src.id}:${k === 0 ? 0 : list.length - 1}`);
        e.node = nid;
        if (e.kind === 'open') {
          // (out through a side panel: the air turns and crosses the cabinet to it, on average half the width, through
          // the mouth's own area: a duct that long before it radiates)
          let rn = nid;
          if (e.mouth) {
            rn = mk(`${nid}:turn`);
            const Lt = e.W / 2000;
            net.ducts.push({ a: nid, b: rn, pieces: [{ L: Lt, S1: e.S, S2: e.S }], loss: lossMul, mouthTurn: true });
          }
          net.radiators.push({
            node: rn,
            S: e.S,
            label: `path ${P.src.id} ${k ? 'end' : 'start'}`,
            // (out through a side panel: its middle, and which side)
            ...(e.mouth ? { mouth: { x: e.mx, y: e.my, side: e.mouth.side ? 1 : 0 } } : {}),
          });
          used.add(nid);
        } else if (e.kind === 'chamber') {
          const reg = regions[e.label];
          const mode = k === 0 ? P.src.ecStart : P.src.ecEnd; // 'auto' | 'on' | 'off'
          const auto = e.h * e.W < 0.5 * Math.pow(reg.area * reg.W, 2 / 3); // narrow duct into big volume
          const on = mode === 'on' || ((!mode || mode === 'auto') && auto);
          e.endCorr = on;
          // (an air path runs the whole width: its opening there, across it)
          const cn = chamberNode(
            e.label,
            e.x,
            e.y,
            Array.from({ length: 6 }, (_, i) => [e.x, e.y, (i + 0.5) / 6]),
            e.S,
          );
          if (on) {
            const a = Math.sqrt(e.S / Math.PI),
              dl = 0.64 * a;
            const S0 = e.S;
            const rho = (root.HornCore || {}).AIR ? root.HornCore.AIR.rho : 1.205;
            net.lumped.push({ a: cn, b: nid, Z: (w) => ({ r: 0, i: (w * rho * dl) / S0 }) });
            if (!chamberPorts.has(e.label)) chamberPorts.set(e.label, []);
            // acoustic mass / rho of the whole port, from its measured profile (a tapered slot tunes lower
            // than one the size of its inner end): integral ds/S + inner end correction + the far end's
            const smp = P.m.samples.filter((q) => q.s >= P.sA - 1e-6 && q.s <= P.sB + 1e-6 && q.h > 0);
            let m = 0;
            for (let j = 1; j < smp.length; j++)
              m +=
                (((smp[j].s - smp[j - 1].s) / 1000) * 2) / (((smp[j].h + smp[j - 1].h) * Wa(smp[j].x, smp[j].y)) / 1e6);
            if (!(m > 0)) m = (P.sB - P.sA) / 1000 / S0;
            const far = P.ends[1 - k],
              Sf = far && far.S > 0 ? far.S : S0;
            m += dl / S0 + (0.8488 * Math.sqrt(Sf / Math.PI)) / Sf;
            chamberPorts.get(e.label).push({ S: e.S, Leff: e.S * m, path: P.src.id });
          } else unite(nid, cn);
        } else if (e.kind === 'path') unite(nid, nodeAt(e.path, e.s));
      });
    }
    // drivers
    const air = (root.HornCore && root.HornCore.AIR) || { c: 344, rho: 1.205 };
    const dispByChamber = new Map();
    driverInfo.forEach((di) => {
      if (!di.spec) return;
      // (its cone, each copy across the width: points over it, for the cross modes)
      const cone = () => {
        const Sd = (di.spec && di.spec.Sd) || 500, // cm^2
          a = Math.sqrt((Sd * 100) / Math.PI), // mm
          n = di.d.n || 1,
          W = design.W || 1,
          m = n * 2 * a <= W + 0.5 ? n : 1,
          nl = len(di.d.nx, di.d.ny) || 1,
          ux = -di.d.ny / nl,
          uy = di.d.nx / nl,
          out = [];
        for (let i = 0; i < m; i++) {
          const zc = (W * (i + 0.5)) / m + (di.d.zo || 0);
          for (const [du, dz] of [
            [0, 0],
            [0.6, 0],
            [-0.6, 0],
            [0, 0.6],
            [0, -0.6],
          ])
            out.push([di.d.x + ux * du * a, di.d.y + uy * du * a, (zc + dz * a) / W]);
        }
        return { pts: out, A: (Sd / 1e4) * n };
      };
      const side = (sd) =>
        sd.kind === 'air'
          ? 'air'
          : sd.kind === 'chamber'
            ? chamberNode(sd.label, di.d.x, di.d.y, cone().pts, cone().A)
            : sd.kind === 'path'
              ? nodeAt(sd.path, sd.s)
              : null;
      if (di.spec.cd) {
        // a compression driver: diaphragm -> front chamber -> its exit -> the horn -> the mouth on the board's front face
        const cd = di.spec.cd,
          hn = di.horn,
          id = di.d.id,
          St = Math.PI * Math.pow(cd.exit / 2000, 2);
        const F = mk(`D${id}f`),
          T = mk(`D${id}t`),
          M = mk(`D${id}m`),
          Rn = mk(`D${id}r`);
        if (cd.Vtc > 0) net.chambers.push({ node: F, V: cd.Vtc * 1e-6 });
        // its exit: a straight bore, or (cd.exitIn: its diameter where the phase plug ends) a cone out to the exit
        const Si = cd.exitIn > 0 ? Math.PI * Math.pow(cd.exitIn / 2000, 2) : St;
        if (cd.exitL > 0)
          net.ducts.push({
            a: F,
            b: T,
            pieces: [
              {
                type: cd.exitIn > 0 ? 'con' : 'cyl',
                S1: Si,
                S2: St,
                L: cd.exitL / 1000,
                P1: (Math.PI * (cd.exitIn || cd.exit)) / 1000,
                P2: (Math.PI * cd.exit) / 1000,
              },
            ],
            loss: lossMul,
          });
        else unite(F, T);
        let Sm = St;
        if (hn) {
          Sm = (hn.mouthW * hn.mouthH) / 1e6;
          net.ducts.push({ a: T, b: M, pieces: hornPieces(hn), loss: lossMul, horn: id });
        } else unite(T, M);
        net.lumped.push({ a: Rn, b: 'gnd', Z: () => ({ r: 1e-3, i: 0 }) }); // its back is sealed in its own cover (part of Cms): no load
        if (di.front.kind === 'air')
          net.radiators.push({
            node: M,
            S: Sm,
            label: hn ? 'horn mouth' : 'driver exit',
            did: id,
            horn: hn ? { w: hn.mouthW, h: hn.mouthH, cH: hn.covH, cV: hn.covV, rot: !!di.d.hrot } : null,
          });
        else {
          const fN = side(di.front);
          if (fN) unite(M, fN);
        }
        net.drivers.push({
          front: F,
          rear: Rn,
          d: di.spec,
          n: di.d.n || 1,
          iso: !!di.d.iso,
          wiring: di.d.iso ? design.wiring || 'parallel' : di.d.wiring || 'parallel',
          id,
        });
        if (di.spec.hf) {
          // a coaxial: its high-frequency unit, a second diaphragm with its own front chamber and channel into the same
          // exit (T); each unit gets the amp through its side of the driver's crossover (the placed driver's own
          // settings over the spec's)
          const hf = di.spec.hf,
            hc = hf.cd || {},
            xo = Object.assign({}, di.spec.xo || {}, di.d.xo || {});
          const F2 = mk(`D${id}hf`),
            R2 = mk(`D${id}hr`);
          if (hc.Vtc > 0) net.chambers.push({ node: F2, V: hc.Vtc * 1e-6 });
          const Si2 = hc.exitIn > 0 ? Math.PI * Math.pow(hc.exitIn / 2000, 2) : St;
          net.ducts.push({
            a: F2,
            b: T,
            pieces: [
              {
                type: hc.exitIn > 0 ? 'con' : 'cyl',
                S1: Si2,
                S2: St,
                L: Math.max(1, hc.exitL || 0) / 1000,
                P1: (Math.PI * (hc.exitIn || cd.exit)) / 1000,
                P2: (Math.PI * cd.exit) / 1000,
              },
            ],
            loss: lossMul,
          });
          net.lumped.push({ a: R2, b: 'gnd', Z: () => ({ r: 1e-3, i: 0 }) });
          const mfDrv = net.drivers[net.drivers.length - 1];
          mfDrv.unit = 'mf';
          mfDrv.xo = xo;
          net.drivers.push({ ...mfDrv, front: F2, rear: R2, d: hf, unit: 'hf' });
        }
        const disp = di.d.disp != null ? di.d.disp : (hn ? hn.disp || 0 : 0) + (cd.disp || 0);
        if (di.rear.kind === 'chamber' && disp)
          dispByChamber.set(di.rear.label, (dispByChamber.get(di.rear.label) || 0) + disp * (di.d.n || 1));
        return;
      }
      const fN = side(di.front),
        rN = side(di.rear);
      if (!fN || !rN) return;
      const pr = !!(di.spec && di.spec.pr);
      net.drivers.push({
        front: fN,
        rear: rN,
        // (a passive radiator: the mass glued to its cone, d.addM grams, on its moving mass)
        d: pr && di.d.addM > 0 ? { ...di.spec, Mmd: di.spec.Mmd + +di.d.addM } : di.spec,
        ...(pr ? { drive: 0, pr: true } : {}), // (no motor: the amp never drives it)
        n: di.d.n || 1,
        iso: !!di.d.iso, // (an isobarik pair: one cone's area, the two moving together; wired as the cabinet says)
        wiring: di.d.iso ? design.wiring || 'parallel' : di.d.wiring || 'parallel',
        id: di.d.id,
        // how far behind the board's face its cone sounds from (mm, the app's lib.setback: from the cone's shape and
        // how it is mounted): its sound into the room leaves that much later
        setback: fN === 'air' && lib && lib.setback ? +lib.setback(di.d) || 0 : 0,
        // the air between its cone and a surface close in front of it (the app's lib.gap): an acoustic mass in series
        // with its radiation, and the ring its air leaves through (core.js; the app checks its speed as a port's)
        ...(fN === 'air' && lib && lib.gap
          ? ((g) => (g ? { gapM: g.M, gapA: g.A, gap: g } : {}))(lib.gap(di.d, design))
          : {}),
      });
      if (di.spec.emb && !pr) {
        // a coaxial or triaxial cone: the compression driver behind its motor fires through the pole into the cone,
        // which is its waveguide (a cone from the driver's exit out to the cone's area, as deep as the cone is, about
        // 0.6 of its radius); its sound leaves where the cone's does. It shares the cone's id and has its own key (the
        // crossover tells the two ways apart by it)
        const e = di.spec.emb,
          cd = e.cd || {},
          id = di.d.id,
          St = Math.PI * Math.pow((cd.exit || 25) / 2000, 2),
          Sc = ((di.spec.Sd || 500) / 1e4) * (di.d.n || 1),
          Lc = 0.6 * Math.sqrt(Sc / Math.PI);
        const F = mk(`D${id}xf`),
          T = mk(`D${id}xt`),
          M = mk(`D${id}xm`),
          Rn = mk(`D${id}xr`);
        if (cd.Vtc > 0) net.chambers.push({ node: F, V: cd.Vtc * 1e-6 });
        const Si = cd.exitIn > 0 ? Math.PI * Math.pow(cd.exitIn / 2000, 2) : St;
        if (cd.exitL > 0)
          net.ducts.push({
            a: F,
            b: T,
            pieces: [
              {
                type: cd.exitIn > 0 ? 'con' : 'cyl',
                S1: Si,
                S2: St,
                L: cd.exitL / 1000,
                P1: (Math.PI * (cd.exitIn || cd.exit || 25)) / 1000,
                P2: (Math.PI * (cd.exit || 25)) / 1000,
              },
            ],
            loss: lossMul,
          });
        else unite(F, T);
        net.ducts.push({
          a: T,
          b: M,
          pieces: [
            {
              type: 'con',
              S1: St,
              S2: Sc,
              L: Lc,
              P1: (Math.PI * (cd.exit || 25)) / 1000,
              P2: 2 * Math.sqrt(Math.PI * Sc),
            },
          ],
          loss: lossMul,
        });
        net.lumped.push({ a: Rn, b: 'gnd', Z: () => ({ r: 1e-3, i: 0 }) }); // (its back sealed in its own cover)
        // (heard as a horn the cone's size with the coaxial's published coverage: it beams as the cone lets it)
        const cov = di.spec.embCov || [90, 90],
          dm = 2000 * Math.sqrt(Sc / Math.PI);
        if (fN === 'air')
          net.radiators.push({
            node: M,
            S: Sc,
            label: 'coax exit',
            did: id,
            horn: { w: dm, h: dm, cH: cov[0], cV: cov[1], rot: false },
          });
        else unite(M, fN);
        const wire = di.d.iso ? design.wiring || 'parallel' : di.d.wiring || 'parallel';
        net.drivers.push({ front: F, rear: Rn, d: e, n: di.d.n || 1, wiring: wire, id, key: di.spec.embKey });
        if (e.hf) {
          // (its own two rings, as a coaxial compression driver on a horn: each through its side of its crossover)
          const hc = e.hf.cd || {},
            F2 = mk(`D${id}xhf`),
            R2 = mk(`D${id}xhr`);
          if (hc.Vtc > 0) net.chambers.push({ node: F2, V: hc.Vtc * 1e-6 });
          const Si2 = hc.exitIn > 0 ? Math.PI * Math.pow(hc.exitIn / 2000, 2) : St;
          net.ducts.push({
            a: F2,
            b: T,
            pieces: [
              {
                type: hc.exitIn > 0 ? 'con' : 'cyl',
                S1: Si2,
                S2: St,
                L: Math.max(1, hc.exitL || 0) / 1000,
                P1: (Math.PI * (hc.exitIn || cd.exit || 25)) / 1000,
                P2: (Math.PI * (cd.exit || 25)) / 1000,
              },
            ],
            loss: lossMul,
          });
          net.lumped.push({ a: R2, b: 'gnd', Z: () => ({ r: 1e-3, i: 0 }) });
          const mf = net.drivers[net.drivers.length - 1];
          mf.unit = 'mf';
          mf.xo = Object.assign({}, e.xo || {}, di.d.xo || {});
          net.drivers.push({ ...mf, front: F2, rear: R2, d: e.hf, unit: 'hf' });
        }
      }
      const disp = di.d.disp != null ? di.d.disp : (di.spec && di.spec.disp) || 0; // (typed, else the spec sheet's)
      if (di.rear.kind === 'chamber' && disp)
        dispByChamber.set(di.rear.label, (dispByChamber.get(di.rear.label) || 0) + disp * (di.d.n || 1));
    });
    // round ports: a round duct from its inner end to its outer end; an end in a chamber gets the inner end correction
    // and counts toward that chamber's tuning (fb, its leak), an end in the open radiates
    tubeInfo.forEach((ti) => {
      const id = ti.tb.id,
        a1 = ti.d / 2000, // one tube's radius (m)
        S = ti.n * Math.PI * a1 * a1,
        Per = (ti.n * Math.PI * ti.d) / 1000,
        rho = air.rho,
        dl = 0.64 * a1, // an end in a chamber: Hornresp's end correction
        I = mk(`T${id}i`),
        O = mk(`T${id}o`);
      if (ti.inner.kind === 'blocked' || ti.outer.kind === 'blocked') return;
      net.ducts.push({
        a: I,
        b: O,
        pieces: [{ type: 'cyl', S1: S, S2: S, L: ti.L / 1000, P1: Per, P2: Per }],
        loss: lossMul,
        tube: id,
      });
      const far = (k) => (k === 'air' ? 0.8488 * a1 : dl); // the other end's correction, for the tuning
      [
        [ti.inner, I, ti.ix, ti.iy, 'start', ti.outer],
        [ti.outer, O, ti.tb.x, ti.tb.y, 'end', ti.inner],
      ].forEach(([sd, node, x, y, which, other]) => {
        if (sd.kind === 'air') {
          net.radiators.push({ node, S, label: `tube ${id} ${which}`, tube: id });
          used.add(node);
        } else if (sd.kind === 'chamber') {
          // (each tube across the width, where it opens: tubeAcross's places)
          const W = design.W || 1,
            n = Math.max(1, Math.round(ti.tb.n || 1)),
            zo = ti.tb.zo || 0,
            zs = Array.from({ length: n }, (_, i) =>
              ti.tb.gap > 0 && n > 1 ? W / 2 + zo + (i - (n - 1) / 2) * ti.tb.gap : (W * (i + 0.5)) / n + zo,
            ),
            cn = chamberNode(
              sd.label,
              x,
              y,
              zs.map((z) => [x, y, z / W]),
              S,
            );
          net.lumped.push({ a: cn, b: node, Z: (w) => ({ r: 0, i: (w * rho * dl) / S }) });
          if (!chamberPorts.has(sd.label)) chamberPorts.set(sd.label, []);
          chamberPorts.get(sd.label).push({ S, Leff: ti.L / 1000 + dl + far(other.kind), tube: id });
        } else if (sd.kind === 'path') unite(node, nodeAt(sd.path, sd.s));
      });
      // the tube's own volume (its outside, a 3 mm wall) comes out of the chamber it reaches back into
      if (ti.inner.kind === 'chamber') {
        const ro = ti.d / 2 + (ti.tb.corner ? 0 : 3); // (a corner port has no tube wall of its own)
        dispByChamber.set(
          ti.inner.label,
          (dispByChamber.get(ti.inner.label) || 0) +
            ((ti.n * Math.PI * ro * ro + (ti.tb.wallA || 0)) * Math.max(0, ti.L - ti.Tb)) / 1e6, // (a corner port's board too)
        );
      }
    });
    // chambers (only those referenced)
    const allRef = new Set();
    for (const [id] of nodes) allRef.add(find(id));
    regions.forEach((r, l) => {
      if (!r || r.kind !== 'chamber') return;
      const id = `C${l}`;
      if (modal.has(l) && modal.get(l).at.length) mk(id); // reached through its air line
      if (!nodes.has(id)) {
        r.unused = true;
        return;
      }
      const Vnet = Math.max(0.01, r.V - (dispByChamber.get(l) || 0));
      r.Vnet = Vnet;
      const ch = { node: id, V: Vnet / 1000 };
      const M = modal.get(l);
      if (M && M.at.length) {
        // the chamber as a closed air line: nodes at both ends and wherever something joins it, short ducts between
        const Lm = (M.s1 - M.s0) / 1000,
          S = ch.V / Lm,
          Wm = r.W / 1000,
          P = 2 * (Wm + S / Wm),
          // the walls take in some of the sound (wood panels about BOX_ALPHA): its modes decay at c a Stot / 4V
          // (Sabine), an attenuation along the line of a Stot / 8V Np/m
          Hm = S / Wm,
          Stot = 2 * (Lm * Wm + Lm * Hm + Wm * Hm),
          ax = (BOX_ALPHA * Stot) / (8 * ch.V),
          pts = [{ s: M.s0, node: mk(`C${l}#a`) }, ...M.at, { s: M.s1, node: mk(`C${l}#b`) }].sort((p, q) => p.s - q.s),
          chain = [];
        for (const q of pts)
          if (chain.length && q.s - chain[chain.length - 1].s < 5) unite(q.node, chain[chain.length - 1].node);
          else chain.push(q);
        for (let k = 1; k < chain.length; k++)
          net.ducts.push({
            a: chain[k - 1].node,
            b: chain[k].node,
            pieces: [{ type: 'cyl', S1: S, S2: S, L: (chain[k].s - chain[k - 1].s) / 1000, P1: P, P2: P, ax }],
            loss: lossMul,
            chamber: l,
          });
        // the chamber's own node (its leak to ground, its name in the results) is the point nearest its middle
        let mid = chain[0];
        for (const q of chain) if (Math.abs(q.s) < Math.abs(mid.s)) mid = q;
        unite(id, mid.node);
        r.modes = { L: Lm * 1000, f1: 344 / (2 * Lm) };
        M.ax = ax;
        M.Lm = Lm;
      }
      const ports = chamberPorts.get(l);
      if (ports && ports.length) {
        const Ca = ch.V / (air.rho * air.c * air.c);
        const sumSL = ports.reduce((a, p) => a + p.S / p.Leff, 0);
        const fb = (air.c / (2 * Math.PI)) * Math.sqrt(sumSL / ch.V);
        r.fb = fb;
        const QL = design.QL != null ? design.QL : 7;
        if (QL > 0) {
          const R = QL / (2 * Math.PI * fb * Ca);
          net.lumped.push({ a: id, b: 'gnd', Z: () => ({ r: R, i: 0 }) });
        }
      }
      if (design.fill && design.fill[l]) ch.Qa = design.fill[l];
      {
        // fiberglass: clicked fills in this chamber, plus wall linings that face into it (their volume share)
        let phi = 0,
          dens = null;
        for (const f of design.fills || [])
          if (labelAt(g, f.x, f.y) === l) {
            phi += f.amt != null ? f.amt : 1;
            dens = dens || f.dens;
          }
        const phiFill = Math.min(1, phi); // (the loose fill alone: the air has to get through it to the ports)
        // (each lining facing into it: the area of it there (m^2), for its volume share and the sound it takes in)
        const lins = [];
        for (const ln of design.linings || []) {
          let A = 0;
          if (ln.pid < 0) {
            // a side panel's: its rectangle over the chamber's cells
            const b = linRectOf(design, ln);
            if (!b) continue;
            let n = 0;
            for (let k = 0; k < g.lab.length; k++)
              if (g.lab[k] === l) {
                const i = k % g.nx,
                  x = g.x0 + (i + 0.5) * g.c,
                  y = g.y0 + ((k - i) / g.nx + 0.5) * g.c;
                if (x >= b.x0 && x <= b.x1 && y >= b.y0 && y <= b.y1) n++;
              }
            A = (n * g.c * g.c) / 1e6;
          } else {
            const p = design.panels.find((q) => q.id === ln.pid);
            if (!p) continue;
            const t = p.t || design.t,
              L = Math.hypot(p.x2 - p.x1, p.y2 - p.y1) || 1,
              ux = (p.x2 - p.x1) / L,
              uy = (p.y2 - p.y1) / L,
              o = ln.side * (t / 2 + ln.d / 2),
              a0 = Math.max(0, Math.min(L, ln.a0 != null ? ln.a0 : 0)),
              a1 = Math.max(a0, Math.min(L, ln.a1 != null ? ln.a1 : L)),
              zw = Math.max(0, Math.min(r.W, (ln.z1 != null ? ln.z1 : r.W) - (ln.z0 != null ? ln.z0 : 0)));
            let hits = 0;
            for (let k = 0; k < 10; k++) {
              const u = a0 + ((a1 - a0) * (k + 0.5)) / 10;
              if (labelAt(g, p.x1 + ux * u - uy * o, p.y1 + uy * u + ux * o) === l) hits++;
            }
            A = ((hits / 10) * (a1 - a0) * zw) / 1e6;
          }
          if (A > 0) {
            phi += (A * ln.d) / Vnet; // (m^2 x mm = L)
            dens = dens || ln.dens;
            lins.push({ A, d: ln.d / 1000, sigma: fiberProps(ln.dens || 16).sigma });
          }
        }
        if (M && M.Lm && lins.length) {
          // the lined walls take in sound by their own absorption (HornCore: from the fiberglass's thickness and flow
          // resistivity, at each frequency) instead of bare wood's
          const V8 = 8 * ch.V,
            Al = lins.reduce((s, q) => s + q.A, 0),
            lq = lins.map((q) => ({ A8: q.A / V8, d: q.d, sigma: q.sigma }));
          M.ax = Math.max(0, (M.ax || 0) - (BOX_ALPHA * Al) / V8);
          M.lins = lq;
          for (const d of net.ducts)
            if (d.chamber === l)
              for (const pc of d.pieces) {
                pc.ax = M.ax;
                pc.lins = lq;
              }
        }
        if (phi > 0) {
          const fp = fiberProps(dens),
            Vm3 = Math.max(1e-6, Vnet / 1000);
          ch.fill = {
            phi: Math.min(1, phi),
            wt: fp.wt,
            // the fibres' own volume, out of the air's
            s: Math.min(1, phi) * Math.min(0.2, fp.kg / 2500),
            // flow resistance (acoustic ohms, Pa s/m3) between the chamber and every port leaving it: the air pushed
            // round to a port goes through the fill, about half the chamber's size (V^(1/3) / 2) of it, across about
            // its section (V^(2/3)), for the share of the chamber that is filled. Linings line the walls: the air
            // runs past them, not through.
            R: phiFill > 0 ? (fp.sigma * phiFill) / (2 * Math.cbrt(Vm3)) : 0,
          };
          r.fill = ch.fill.phi;
          // a chamber carried as an air line: the fill is in the line, through its whole length (the line's density
          // carries the flow resistance between where things join it, as R does for a lumped chamber)
          if (M && M.at.length)
            for (const d of net.ducts)
              if (d.chamber === l)
                for (const pc of d.pieces)
                  pc.fill = { phi: ch.fill.phi, rphi: phiFill, sigma: fp.sigma, wt: fp.wt, s: ch.fill.s };
          if (M) M.fill = { phi: ch.fill.phi, rphi: phiFill, sigma: fp.sigma, wt: fp.wt, s: ch.fill.s };
        }
      }
      if (M && M.at.length) {
        // its cross modes: across the line's axis (the side view's other way and the width between the side panels as
        // they stand, angled or not), each also with the line's own (l pi / L), up to 2 kHz; what opens into the
        // chamber joins the line through them, by each mode's shape over its opening
        const C = air.c,
          fmax = 2000,
          kmax = Math.pow((2 * Math.PI * fmax) / C, 2),
          bins = new Map();
        for (let k = 0; k < g.lab.length; k++)
          if (g.lab[k] === l) {
            const i = k % g.nx,
              x = g.x0 + (i + 0.5) * g.c,
              y = g.y0 + ((k - i) / g.nx + 0.5) * g.c,
              t = -(x - M.cx) * M.uy + (y - M.cy) * M.ux,
              b = Math.round(t / g.c),
              q = bins.get(b) || { n: 0, a: 0, b: 0 };
            q.n++;
            q.a += sideZ(design, 0, x, y);
            q.b += sideZ(design, 1, x, y);
            bins.set(b, q);
          }
        const most = Math.max(0, ...[...bins.values()].map((q) => q.n)),
          keys = [...bins.keys()].sort((p, q) => p - q),
          rows = keys.map((b) => {
            const q = bins.get(b);
            return { t: b * g.c, on: q.n >= 0.25 * most, a: q.a / q.n, b: q.b / q.n };
          }),
          sm =
            rows.length > 1
              ? sectionModes(rows, keys[0] * g.c - g.c / 2, (keys[keys.length - 1] - keys[0] + 1) * g.c, fmax, C)
              : null,
          list = [];
        if (sm)
          for (const md of sm.modes)
            for (let q = 0; q < 12; q++) {
              const kn2 = Math.pow((q * Math.PI) / M.Lm, 2) + md.k2;
              if (kn2 > kmax || list.length >= 80) break;
              list.push({ kn2, md, q });
            }
        if (list.length) {
          // a mode's shape at a point (mm; zf 0..1 across the width there)
          const shape = (e, x, y, zf) => {
            const s = (x - M.cx) * M.ux + (y - M.cy) * M.uy,
              t = -(x - M.cx) * M.uy + (y - M.cy) * M.ux,
              a = sideZ(design, 0, x, y),
              z = a + zf * (sideZ(design, 1, x, y) - a),
              ax = e.q ? Math.SQRT2 * Math.cos((e.q * Math.PI * (s - M.s0)) / (M.s1 - M.s0)) : 1;
            return ax * sm.phi(e.md, t, z);
          };
          // (the line's own modes reach each opening at one point, where it joins the line; over a big cone they act
          // as their average over it. The difference, for each: the average's coupling in, the point's out (sg -1))
          const axial = [],
            along = (q, s) => Math.SQRT2 * Math.cos((q * Math.PI * (s - M.s0)) / (M.s1 - M.s0));
          for (let q = 1; q < 24; q++) {
            const kn2 = Math.pow((q * Math.PI) / M.Lm, 2);
            if (kn2 > kmax) break;
            axial.push({ kn2, q, sg: 1 }, { kn2, q, sg: -1 });
          }
          const psiAt = (at, e) =>
              e.md
                ? at.smp.reduce((sum, p) => sum + shape(e, ...p), 0) / at.smp.length
                : e.sg > 0
                  ? at.smp.reduce((sum, p) => sum + along(e.q, (p[0] - M.cx) * M.ux + (p[1] - M.cy) * M.uy), 0) /
                    at.smp.length
                  : along(e.q, at.s),
            all = [...list, ...axial];
          net.modal.push({
            pairs: M.at.map((q) => [q.node, q.ext]),
            V: ch.V,
            kn2: all.map((e) => e.kn2),
            sg: all.map((e) => e.sg || 1),
            psi: M.at.map((q) => all.map((e) => psiAt(q, e))),
            area: M.at.map((q) => q.A),
            ax: M.ax || 0,
            lins: M.lins || null,
            fill: M.fill || null,
            chamber: l,
          });
          // (every mode the simulation has, for the Box modes list: the line's own, then the cross modes, by frequency;
          // q: how many half-waves along the line's axis, x: across it or not)
          const hz = (k2) => (C * Math.sqrt(k2)) / (2 * Math.PI);
          r.modeList = [
            ...Array.from({ length: 12 }, (_, q) => ({
              f: hz(Math.pow(((q + 1) * Math.PI) / M.Lm, 2)),
              q: q + 1,
              x: false,
            })),
            ...list.map((e) => ({ f: hz(e.kn2), q: e.q, x: true })),
          ]
            .filter((e) => e.f <= fmax)
            .sort((a, b) => a.f - b.f);
        } else for (const q of M.at) unite(q.node, q.ext);
      } else net.chambers.push(ch); // (a chamber carried as an air line has its volume in the line)
    });
    // finalise node ids via union-find
    const rename = (a) => (a === 'air' || a === 'gnd' ? a : find(a));
    for (const d of net.ducts) {
      d.a = rename(d.a);
      d.b = rename(d.b);
    }
    for (const c of net.chambers) c.node = rename(c.node);
    for (const r of net.radiators) r.node = rename(r.node);
    for (const d of net.drivers) {
      d.front = rename(d.front);
      d.rear = rename(d.rear);
    }
    for (const l of net.lumped) {
      l.a = rename(l.a);
      l.b = rename(l.b);
    }
    for (const md of net.modal) md.pairs = md.pairs.map(([a, b]) => [rename(a), rename(b)]);
    const ids = new Set();
    for (const d of net.ducts) {
      ids.add(d.a);
      ids.add(d.b);
    }
    for (const c of net.chambers) ids.add(c.node);
    for (const r of net.radiators) ids.add(r.node);
    for (const d of net.drivers) {
      if (d.front !== 'air') ids.add(d.front);
      if (d.rear !== 'air') ids.add(d.rear);
    }
    for (const l of net.lumped) {
      ids.add(l.a);
      if (l.b !== 'gnd') ids.add(l.b);
    }
    for (const md of net.modal) for (const [a, b] of md.pairs) ids.add(a).add(b);
    net.nodes = [...ids];
    // drop self-loops
    net.ducts = net.ducts.filter((d) => d.a !== d.b);
    if (net.drivers.length && !net.radiators.length && !net.drivers.some((d) => d.front === 'air' || d.rear === 'air'))
      warnings.push('Nothing radiates: no open path end and no driver side facing outside.');

    let parts = [];
    try {
      parts = inferParts(design, { g, regions, paths, driverInfo, quads });
    } catch (e) {
      warnings.push('Part labelling failed: ' + e.message);
    }
    if (net)
      net.series = design.wiring === 'series' && (net.drivers || []).filter((d) => d.unit !== 'hf' && !d.pr).length > 1; // (the cabinet's drivers to the amp; not its passive radiators)
    return { g, regions, paths, barriers, quads, walls, driverInfo, tubeInfo, net, warnings, parts, joints };
  }

  /** a horn's inside at x mm out from its throat (0..L): half-width w, half-height h (mm) and area S (mm2).
   *  'exp': the area exponential from the round throat to the rectangular mouth, the shape going from one to the other;
   *  'os': an oblate-spheroidal waveguide in each plane, w = sqrt(r0^2 + (x tan a)^2), the angle set so it reaches the
   *  mouth's half-width at L (and the same for the height), its section going from round to rectangular */
  function hornProfile(hn, x) {
    const L = hn.L,
      r0 = hn.throat / 2,
      W = hn.mouthW / 2,
      H = hn.mouthH / 2,
      t = Math.max(0, Math.min(1, x / L));
    // a measured bore (hn.bore: [[x, half-width, half-height, sq, bevel], ...] from the throat, sq 0 round to 1 square,
    // bevel (optional) the legs of a 45 deg chamfer across each corner, mm): straight between its points
    if (hn.bore && hn.bore.length > 1) {
      const B = hn.bore,
        xx = Math.max(B[0][0], Math.min(B[B.length - 1][0], x));
      let i = 0;
      while (i < B.length - 2 && B[i + 1][0] < xx) i++;
      const a = B[i],
        b = B[i + 1],
        f = (xx - a[0]) / (b[0] - a[0] || 1),
        w = a[1] + (b[1] - a[1]) * f,
        h = a[2] + (b[2] - a[2]) * f,
        sq = (a[3] || 0) + ((b[3] || 0) - (a[3] || 0)) * f,
        c = (a[4] || 0) + ((b[4] || 0) - (a[4] || 0)) * f;
      return { w, h, sq, c, S: (Math.PI + (4 - Math.PI) * sq) * w * h - 2 * c * c * sq };
    }
    if (hn.flare === 'os') {
      const ta = Math.sqrt(Math.max(0, W * W - r0 * r0)) / L,
        tb = Math.sqrt(Math.max(0, H * H - r0 * r0)) / L;
      const w = Math.sqrt(r0 * r0 + x * x * ta * ta),
        h = Math.sqrt(r0 * r0 + x * x * tb * tb);
      return { w, h, S: (Math.PI + (4 - Math.PI) * t * t) * w * h };
    }
    const S1 = Math.PI * r0 * r0,
      S2 = 4 * W * H,
      S = S1 * Math.pow(S2 / S1, t),
      h = Math.sqrt(S * Math.pow(H / W, t)) / 2;
    return { w: S / (4 * h), h, S };
  }
  /** a horn as duct pieces from its throat to its mouth (SI): one exponential (or conical) segment, or a waveguide as
   *  short conical pieces, closer together near the throat where it bends most */
  function hornPieces(hn) {
    const per = (p) => ((Math.PI + (4 - Math.PI) * 0.5) * (p.w + p.h)) / 1000;
    if (hn.bore && hn.bore.length > 1) {
      // a measured bore: a cone between each pair of its points (halved, so a bend shows)
      const xs = [];
      hn.bore.forEach((q, i) => {
        if (i) xs.push((hn.bore[i - 1][0] + q[0]) / 2);
        xs.push(q[0]);
      });
      const out = [];
      for (let i = 0; i < xs.length - 1; i++) {
        if (!(xs[i + 1] > xs[i])) continue;
        const a = hornProfile(hn, xs[i]),
          b = hornProfile(hn, xs[i + 1]);
        out.push({ type: 'con', S1: a.S / 1e6, S2: b.S / 1e6, L: (xs[i + 1] - xs[i]) / 1000, P1: per(a), P2: per(b) });
      }
      return out;
    }
    if (hn.flare !== 'os')
      return [
        {
          type: hn.flare === 'con' ? 'con' : 'exp',
          S1: Math.PI * Math.pow(hn.throat / 2000, 2),
          S2: (hn.mouthW * hn.mouthH) / 1e6,
          L: hn.L / 1000,
          P1: (Math.PI * hn.throat) / 1000,
          P2: (2 * (hn.mouthW + hn.mouthH)) / 1000,
        },
      ];
    const N = 16,
      xs = Array.from({ length: N + 1 }, (_, i) => hn.L * Math.pow(i / N, 1.5)),
      out = [];
    for (let i = 0; i < N; i++) {
      const a = hornProfile(hn, xs[i]),
        b = hornProfile(hn, xs[i + 1]);
      out.push({ type: 'con', S1: a.S / 1e6, S2: b.S / 1e6, L: (xs[i + 1] - xs[i]) / 1000, P1: per(a), P2: per(b) });
    }
    return out;
  }

  /** Simple numbers for the info panel */
  function summary(design, A) {
    const xs = [],
      ys = [];
    for (const q of A.quads || [])
      for (const p of q) {
        xs.push(p.x);
        ys.push(p.y);
      }
    const o = {};
    if (xs.length) {
      o.H = Math.max(...ys) - Math.min(...ys);
      o.D = Math.max(...xs) - Math.min(...xs);
      o.Wout = design.W + 2 * design.t;
      o.Vext = (o.H * o.D * o.Wout) / 1e6;
    }
    o.panels = design.panels.map((p) => ({ id: p.id, L: len(p.x2 - p.x1, p.y2 - p.y1) }));
    return o;
  }

  root.HornGeom = {
    nurbs,
    hornProfile,
    hornPieces,
    fiberProps,
    liningAt,
    ROLES,
    JOINT_TYPES,
    computeJoints,
    onSlat,
    jointBlocks: () => BLOCKS,
    jointPieces: () => PIECES,
    withRabbets,
    cornerPorts,
    /** a board's end cuts from the last computeJoints: {1, 2} (a rabbet's or dado's: .rabbet) */
    cutOf: (id) => CUTS.get(id),
    holeOutline,
    holeCorners,
    holeArea,
    mouthsOf,
    mouthAt,
    mouthMid,
    sideZ,
    widthAt,
    analyse,
    autoPaths,
    summary,
    panelQuad,
    panelOutline,
    cornerCut,
    cornerFrame,
    polyLength,
    pointAt,
    project,
    pointInQuad,
    castRay,
    quadEdges,
    labelAt,
  };
})(
  typeof module !== 'undefined' && module.exports
    ? module.exports
    : typeof window !== 'undefined'
      ? window
      : globalThis,
);
