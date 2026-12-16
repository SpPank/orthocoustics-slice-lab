/* Orthocoustics Slice Lab — 3-D viewports in plain WebGL (no libraries).
   World axes follow Rhino: X = across the cabinet width, Y = the side view's horizontal axis, Z = up.
   So the side-view drawing is Rhino's Right view, and the cabinet's mouth (drawn on the left) faces Front. */
(function (root) {
  'use strict';
  const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const norm = (a) => {
    const l = Math.hypot(a[0], a[1], a[2]) || 1;
    return [a[0] / l, a[1] / l, a[2] / l];
  };

  // ---------------------------------------------------------------- meshes
  // t = triangles (x y z nx ny nz per vertex, flat-shaded), l = edge lines (x y z per vertex)
  function Mesh() {
    this.t = [];
    this.l = [];
  }
  Mesh.prototype.tri = function (a, b, c) {
    const n = norm(cross(sub(b, a), sub(c, a)));
    for (const p of [a, b, c]) this.t.push(p[0], p[1], p[2], n[0], n[1], n[2]);
  };
  Mesh.prototype.quad = function (a, b, c, d) {
    this.tri(a, b, c);
    this.tri(a, c, d);
  };
  Mesh.prototype.line = function (a, b) {
    this.l.push(a[0], a[1], a[2], b[0], b[1], b[2]);
  };
  Mesh.prototype.add = function (m) {
    for (const v of m.t) this.t.push(v);
    for (const v of m.l) this.l.push(v);
    // (its exact surfaces, drawn on the GPU in place of the triangles: nurbs3d.js)
    if (m.parts && m.parts.length) (this.parts = this.parts || []).push(...m.parts);
    return this;
  };

  /** poly = [[x, y], ...] in side-view coordinates (convex), extruded across the width from X = x0 to x1 */
  function prism(poly, x0, x1) {
    const m = new Mesh(),
      n = poly.length,
      A = poly.map((p) => [x0, p[0], p[1]]),
      B = poly.map((p) => [x1, p[0], p[1]]);
    for (let i = 1; i < n - 1; i++) {
      m.tri(A[0], A[i], A[i + 1]);
      m.tri(B[0], B[i], B[i + 1]);
    }
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      m.quad(A[i], A[j], B[j], B[i]);
      m.line(A[i], A[j]);
      m.line(B[i], B[j]);
      m.line(A[i], B[i]);
    }
    return m;
  }

  /** a hole's edge at angle a from its centre: a circle of radius r, or (rect) a rectangle rs along the board by rx across */
  const holeR = (h, a) => {
    if (h.pr) {
      // (radii in even steps round it)
      const n = h.pr.length,
        x = ((((a / (2 * Math.PI)) % 1) + 1) % 1) * n,
        i = Math.floor(x) % n;
      return h.pr[i] + (h.pr[(i + 1) % n] - h.pr[i]) * (x - Math.floor(x));
    }
    if (!h.rect) return h.r;
    const c = Math.abs(Math.cos(a)),
      s = Math.abs(Math.sin(a));
    const t = Math.min(c > 1e-9 ? h.rs / c : Infinity, s > 1e-9 ? h.rx / s : Infinity),
      rr = Math.min(h.rr || 0, h.rs, h.rx);
    if (!(rr > 0) || t * c <= h.rs - rr || t * s <= h.rx - rr) return t;
    // (h.rr: rounded corners) the ray meets the corner's arc, centred rr in from both sides
    const ox = h.rs - rr,
      oy = h.rx - rr,
      b = c * ox + s * oy;
    return b + Math.sqrt(Math.max(0, b * b - (ox * ox + oy * oy - rr * rr)));
  };
  const ext = (h, k) => (h.pr ? (k === 's' ? h.es : h.ex) : h.rect ? (k === 's' ? h.rs : h.rx) : h.r); // its half-size along the board (s) or across (x)
  /** the angles round a hole: N even steps, plus a rectangle's corners (rounded ones: 12 steps along each corner's arc,
   *  so it stays a smooth curve) */
  const holeAngs = (h, N) => {
    const a = [];
    for (let i = 0; i < N; i++) a.push((i / N) * 2 * Math.PI);
    const rr = h.rect ? Math.min(h.rr || 0, h.rs, h.rx) : 0;
    if (rr > 0)
      for (const [cs, sn] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ])
        for (let k = 0; k <= 12; k++) {
          const t = (k / 12) * (Math.PI / 2);
          let q = Math.atan2(sn * (h.rx - rr + rr * Math.sin(t)), cs * (h.rs - rr + rr * Math.cos(t)));
          if (q < 0) q += 2 * Math.PI;
          a.push(q);
        }
    if (h.rect && !(h.rr > 0))
      for (const [cs, sn] of [
        [1, 1],
        [-1, 1],
        [-1, -1],
        [1, -1],
      ]) {
        let q = Math.atan2(sn * h.rx, cs * h.rs);
        if (q < 0) q += 2 * Math.PI;
        a.push(q);
      }
    return a.sort((p, q) => p - q).filter((q, i, s) => !i || q - s[i - 1] > 1e-6);
  };
  /** triangles [[a, b, c], ...] (2-D points) filling polygon outer (any shape, either winding) less the holes inside it:
   *  each hole bridged into the outline (nearest vertex it sees), then ear clipping; wound counter-clockwise */
  function triHoles(outer, holeList) {
    const area = (pl) =>
        pl.reduce((A, p, i) => A + p[0] * pl[(i + 1) % pl.length][1] - pl[(i + 1) % pl.length][0] * p[1], 0) / 2,
      cross2 = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
      hits = (a, b, c, d) => {
        const d1 = cross2(a, b, c),
          d2 = cross2(a, b, d),
          d3 = cross2(c, d, a),
          d4 = cross2(c, d, b);
        return (
          ((d1 > 1e-9 && d2 < -1e-9) || (d1 < -1e-9 && d2 > 1e-9)) &&
          ((d3 > 1e-9 && d4 < -1e-9) || (d3 < -1e-9 && d4 > 1e-9))
        );
      };
    // (points repeated one after another, as where a fully rounded hole's corner arcs meet, would stall the clipping)
    const clean = (pl) =>
      pl.filter((p, i) => {
        const q = pl[(i + pl.length - 1) % pl.length];
        return Math.hypot(p[0] - q[0], p[1] - q[1]) > 1e-6;
      });
    outer = clean(outer);
    let poly = area(outer) < 0 ? outer.slice().reverse() : outer.slice();
    const holes = holeList.map(clean).map((pl) => (area(pl) > 0 ? pl.slice().reverse() : pl.slice()));
    holes.sort((a, b) => Math.max(...b.map((p) => p[0])) - Math.max(...a.map((p) => p[0])));
    holes.forEach((H, hi) => {
      const mi = H.reduce((k, p, i) => (p[0] > H[k][0] ? i : k), 0),
        M = H[mi],
        rest = holes.slice(hi + 1),
        edges = (pl) => pl.map((p, i) => [p, pl[(i + 1) % pl.length]]),
        all = [...edges(poly), ...rest.flatMap(edges), ...edges(H)];
      let best = -1,
        bd = Infinity;
      poly.forEach((V, i) => {
        const d = Math.hypot(V[0] - M[0], V[1] - M[1]);
        if (d >= bd) return;
        if (all.some(([a, b]) => a !== V && b !== V && a !== M && b !== M && hits(M, V, a, b))) return;
        bd = d;
        best = i;
      });
      if (best < 0) best = 0;
      const ring = [...H.slice(mi), ...H.slice(0, mi + 1)];
      poly = [...poly.slice(0, best + 1), ...ring, poly[best], ...poly.slice(best + 1)];
    });
    const out = [],
      idx = poly.map((_, i) => i),
      inTri = (p, a, b, c) => cross2(a, b, p) >= -1e-9 && cross2(b, c, p) >= -1e-9 && cross2(c, a, p) >= -1e-9;
    let guard = 0;
    while (idx.length > 3 && guard++ < 40000) {
      let cut = false;
      for (let i = 0; i < idx.length; i++) {
        const ia = idx[(i + idx.length - 1) % idx.length],
          ib = idx[i],
          ic = idx[(i + 1) % idx.length],
          a = poly[ia],
          b = poly[ib],
          c = poly[ic];
        if (cross2(a, b, c) <= 1e-9) continue;
        if (
          idx.some((k) => {
            const p = poly[k];
            return k !== ia && k !== ib && k !== ic && p !== a && p !== b && p !== c && inTri(p, a, b, c);
          })
        )
          continue;
        out.push([a, b, c]);
        idx.splice(i, 1);
        cut = true;
        break;
      }
      if (!cut) idx.splice(0, 1);
    }
    if (idx.length === 3) out.push(idx.map((k) => poly[k]));
    return out;
  }
  /** a face s0..s1 by x0..x1 round several holes (triHoles), the triangles wound as the plain face's quad */
  function facePoly(m, P, s0, s1, x0, x1, hs) {
    const rect = [
        [s0, x0],
        [s1, x0],
        [s1, x1],
        [s0, x1],
      ],
      holes = hs.map((h) =>
        holeAngs(h, 48).map((a) => {
          const r = holeR(h, a);
          return [h.s + r * Math.cos(a), h.x + r * Math.sin(a)];
        }),
      );
    // (two holes that overlap on this face, as a flush horn's rebate and a woofer's flare can: one opening, the hull of
    // both; the clipping can't take holes that cross)
    const inPoly = (pl, [x, y]) => {
      let c = false;
      for (let i = 0, j = pl.length - 1; i < pl.length; j = i++) {
        const [xi, yi] = pl[i],
          [xj, yj] = pl[j];
        if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
      }
      return c;
    };
    for (let merged = true; merged;) {
      merged = false;
      for (let i = 0; i < holes.length && !merged; i++)
        for (let j = i + 1; j < holes.length && !merged; j++)
          if (holes[i].some((q) => inPoly(holes[j], q)) || holes[j].some((q) => inPoly(holes[i], q))) {
            const h = hull(holes[i].concat(holes[j]));
            holes.splice(j, 1);
            holes[i] = h;
            merged = true;
          }
    }
    for (const [a, b, c] of triHoles(rect, holes)) m.tri(P(...a), P(...b), P(...c));
  }
  /** a board whose outline has more than four corners (a rabbet's step at an end, where the board it holds sits) with
   *  holes through it: the stretch the holes are in, where it is its full thickness, as a plain board with them cut;
   *  each end as it is, solid. Where the pieces meet nothing is drawn (they are one board). An outline that isn't its
   *  full thickness there (a step under a hole): solid, as before */
  function steppedBoard(q, x0, x1, holes) {
    // the board's frame: along its longest edge (u), across it (n); its full faces at the least and most n
    let best = 0,
      u = [1, 0];
    q.forEach((a, i) => {
      const b = q[(i + 1) % q.length],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l > best) [best, u] = [l, [(b[0] - a[0]) / l, (b[1] - a[1]) / l]];
    });
    const n = [-u[1], u[0]],
      S = (p) => p[0] * u[0] + p[1] * u[1],
      T = (p) => p[0] * n[0] + p[1] * n[1],
      at = (s, t) => [u[0] * s + n[0] * t, u[1] * s + n[1] * t],
      ss = q.map(S),
      ts = q.map(T),
      tLo = Math.min(...ts),
      tHi = Math.max(...ts);
    // (where the holes reach along it, and a little more)
    let sa = Infinity,
      sb = -Infinity;
    for (const h of holes) {
      const c = S([h.x, h.y]),
        r = (h.wall ? Math.max(h.r || 0, ...h.wall.map((w) => w[0])) : Math.max(h.r || 0, h.rs || 0, h.es || 0)) + 3;
      sa = Math.min(sa, c - r);
      sb = Math.max(sb, c + r);
    }
    sa = Math.max(sa, Math.min(...ss));
    sb = Math.min(sb, Math.max(...ss));
    const full = q.every(
      (p, i) =>
        !(ss[i] > sa + 1e-6 && ss[i] < sb - 1e-6) || Math.abs(ts[i] - tLo) < 0.01 || Math.abs(ts[i] - tHi) < 0.01,
    );
    if (!(sb - sa > 1) || !full) return slab(q, [], x0, x1);
    // (the middle, its corners in a board's order: its first face on +n, as panelQuad's)
    const mid = board([at(sa, tHi), at(sb, tHi), at(sb, tLo), at(sa, tLo)], x0, x1, holes);
    // the ends: the outline cut at sa and sb (Sutherland-Hodgman, one half-plane each)
    const clip = (poly, keep) => {
      const out = [];
      poly.forEach((a, i) => {
        const b = poly[(i + 1) % poly.length],
          ka = keep(S(a)),
          kb = keep(S(b));
        if (ka >= 0) out.push(a);
        if (ka >= 0 !== kb >= 0) {
          const f = ka / (ka - kb);
          out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
        }
      });
      return out;
    };
    const m = new Mesh().add(mid);
    for (const piece of [clip(q, (s) => sa - s), clip(q, (s) => s - sb)])
      if (piece.length >= 3 && Math.abs(Math.max(...piece.map(S)) - Math.min(...piece.map(S))) > 0.01)
        m.add(slab(piece, [], x0, x1));
    // (no lines where the pieces meet: they are one board)
    const cut = (sv) => Math.abs(sv - sa) < 0.01 || Math.abs(sv - sb) < 0.01;
    const l = [];
    for (let i = 0; i < m.l.length; i += 6) {
      const s0 = m.l[i + 1] * u[0] + m.l[i + 2] * u[1],
        s1 = m.l[i + 4] * u[0] + m.l[i + 5] * u[1];
      if (cut(s0) && cut(s1) && Math.abs(s0 - s1) < 0.02) continue;
      for (let k = 0; k < 6; k++) l.push(m.l[i + k]);
    }
    m.l = l;
    return m;
  }
  /** a flat board of any outline (outer: [[u, v], ...] in the side view's plane, any shape) with holes through it
   *  (polygons), from X = x0 to x1 across the width: the board parallel to the side panels */
  function slab(outer, holes, x0, x1) {
    const m = new Mesh(),
      at = (x) => (p) => [x, p[0], p[1]];
    for (const [a, b, c] of triHoles(outer, holes || [])) {
      m.tri(at(x0)(a), at(x0)(b), at(x0)(c));
      m.tri(at(x1)(a), at(x1)(c), at(x1)(b));
    }
    for (const pl of [outer, ...(holes || [])])
      pl.forEach((p, i) => {
        const q = pl[(i + 1) % pl.length];
        m.quad(at(x0)(p), at(x0)(q), at(x1)(q), at(x1)(p));
        m.line(at(x0)(p), at(x0)(q));
        m.line(at(x1)(p), at(x1)(q));
      });
    // (the outline's corners across the width, not the holes' many sides)
    outer.forEach((p, i) => {
      const a = outer[(i + outer.length - 1) % outer.length],
        b = outer[(i + 1) % outer.length],
        tu = Math.atan2(p[1] - a[1], p[0] - a[0]),
        tv = Math.atan2(b[1] - p[1], b[0] - p[0]);
      let d = Math.abs(tv - tu);
      if (d > Math.PI) d = 2 * Math.PI - d;
      if (d > 0.2) m.line(at(x0)(p), at(x1)(p));
    });
    return m;
  }
  /** A rectangle (s0..s1 along the board, x0..x1 across the width) with holes (round, or rect), as triangles. P(s, x) -> world point. */
  function rectWithHoles(m, P, s0, s1, x0, x1, hs) {
    const plain = () => m.quad(P(s0, x0), P(s1, x0), P(s1, x1), P(s0, x1));
    if (!hs.length) {
      plain();
      return;
    }
    if (hs.length > 1) {
      // split between two holes, along the board or across it, until each piece has one hole
      for (const k of ['s', 'x']) {
        const srt = hs.slice().sort((a, b) => a[k] - b[k]);
        for (let i = 0; i < srt.length - 1; i++) {
          const lo = Math.max(...srt.slice(0, i + 1).map((h) => h[k] + ext(h, k))),
            hi = Math.min(...srt.slice(i + 1).map((h) => h[k] - ext(h, k)));
          if (hi <= lo) continue;
          const cut = (lo + hi) / 2,
            a = srt.slice(0, i + 1),
            b = srt.slice(i + 1);
          if (k === 's') {
            rectWithHoles(m, P, s0, cut, x0, x1, a);
            rectWithHoles(m, P, cut, s1, x0, x1, b);
          } else {
            rectWithHoles(m, P, s0, s1, x0, cut, a);
            rectWithHoles(m, P, s0, s1, cut, x1, b);
          }
          return;
        }
      }
      // (no clean split: holes that overlap each other's reach both ways) the face round all of them at once
      facePoly(m, P, s0, s1, x0, x1, hs);
      return;
    }
    const h = hs[0],
      N = 48,
      angs = holeAngs(h, N);
    for (const [cs, cx] of [
      [s0, x0],
      [s1, x0],
      [s1, x1],
      [s0, x1],
    ]) {
      let a = Math.atan2(cx - h.x, cs - h.s);
      if (a < 0) a += 2 * Math.PI;
      angs.push(a);
    }
    angs.sort((a, b) => a - b);
    const edge = (a) => {
      const c = Math.cos(a),
        s = Math.sin(a);
      let t = Infinity;
      if (c > 1e-9) t = Math.min(t, (s1 - h.s) / c);
      if (c < -1e-9) t = Math.min(t, (s0 - h.s) / c);
      if (s > 1e-9) t = Math.min(t, (x1 - h.x) / s);
      if (s < -1e-9) t = Math.min(t, (x0 - h.x) / s);
      return P(h.s + c * t, h.x + s * t);
    };
    const circ = (a) => {
      const r = holeR(h, a);
      return P(h.s + r * Math.cos(a), h.x + r * Math.sin(a));
    };
    for (let i = 0; i < angs.length; i++) {
      const a0 = angs[i],
        a1 = angs[(i + 1) % angs.length];
      if (Math.abs(a1 - a0) < 1e-9) continue;
      m.quad(circ(a0), circ(a1), edge(a1), edge(a0));
    }
  }

  /** A board: q = its four corners in the side view (q0 -> q1 and q3 -> q2 are the two faces), extruded from x0 to x1.
   *  holes = [{ x, y, cx, r }]: driver cutouts, centred at (x, y) in the side view and cx across the width; a round one
   *  may have its wall's profile (wall: [[radius, v], ...] from one face to the other, v along wn, the side-view
   *  direction it runs in): flares, a flush mount's rebate. */
  function board(q, x0, x1, holes) {
    if (!holes || !holes.length) return prism(q, x0, x1);
    if (q.length > 4) return steppedBoard(q, x0, x1, holes);
    const L = Math.hypot(q[1][0] - q[0][0], q[1][1] - q[0][1]) || 1,
      ux = (q[1][0] - q[0][0]) / L,
      uy = (q[1][1] - q[0][1]) / L;
    const faces = [
      [q[0], q[1]],
      [q[3], q[2]],
    ].map(([a, b]) => ({ a, len: Math.hypot(b[0] - a[0], b[1] - a[1]) }));
    const P = (f, s, x) => [x, f.a[0] + ux * s, f.a[1] + uy * s];
    const hs = [],
      pad = 2,
      // the board's two big faces: 0 on its +normal side (q0-q1), 1 the other
      nx = -uy,
      ny = ux;
    for (const h of holes) {
      const s = faces.map((f) => (h.x - f.a[0]) * ux + (h.y - f.a[1]) * uy);
      const hh = {
        r: h.r,
        rect: !!h.rect,
        rs: h.rs || h.r,
        rx: h.rx || h.r,
        rr: h.rr || 0,
        pr: h.pr,
        es: h.es,
        ex: h.ex,
      };
      const fits = (es, ex) =>
        s.every((v, i) => v - es > pad && v + es < faces[i].len - pad) && h.cx - ex > x0 + pad && h.cx + ex < x1 - pad;
      // (h.lim: its reach each way from its middle, [s-, s+, x-, x+], where it isn't the same both ways)
      const fitsLim = (L) =>
        s.every((v, i) => v + L[0] > pad && v + L[1] < faces[i].len - pad) &&
        h.cx + L[2] > x0 + pad &&
        h.cx + L[3] < x1 - pad;
      if (!(h.lim ? fitsLim(h.lim) : fits(ext(hh, 's'), ext(hh, 'x')))) continue;
      // the wall's profile, where it fits: which face its last point is on, and the opening on each face
      const big = h.wall && !hh.rect && Math.max(...h.wall.map((w) => w[0]));
      if (big && fits(big, big)) {
        const up = h.wn[0] * nx + h.wn[1] * ny > 0 ? 0 : 1, // (the face the profile ends on)
          ends = [h.wall[0][0], h.wall[h.wall.length - 1][0]];
        hh.wall = { pts: h.wall, up, open: up === 0 ? [ends[1], ends[0]] : ends };
      }
      hs.push({ s, cx: h.cx, ...hh });
    }
    if (!hs.length) return prism(q, x0, x1);
    const m = new Mesh();
    faces.forEach((f, fi) =>
      rectWithHoles(
        m,
        (s, x) => P(f, s, x),
        0,
        f.len,
        x0,
        x1,
        hs.map((h) => ({
          s: h.s[fi],
          x: h.cx,
          r: h.wall ? h.wall.open[fi] : h.r, // (its opening on that face)
          rect: h.rect,
          rs: h.rs,
          rx: h.rx,
          rr: h.rr,
          pr: h.pr,
          es: h.es,
          ex: h.ex,
        })),
      ),
    );
    for (const h of hs) {
      const A = holeAngs(h, 48);
      if (h.wall) {
        // the wall turned round the hole's axis: each step of its profile a ring between the two faces
        const W = h.wall,
          v0 = W.pts[0][1],
          v1 = W.pts[W.pts.length - 1][1],
          on = (fi, a, r) => P(faces[fi], h.s[fi] + r * Math.cos(a), h.cx + r * Math.sin(a)),
          at = (a, [r, v]) => {
            const p0 = on(1 - W.up, a, r),
              p1 = on(W.up, a, r),
              f = (v - v0) / (v1 - v0 || 1);
            return p0.map((c, k) => c + (p1[k] - c) * f);
          };
        for (let i = 0; i < A.length; i++) {
          const a0 = A[i],
            a1 = A[(i + 1) % A.length];
          for (let k = 0; k < W.pts.length - 1; k++)
            m.quad(at(a0, W.pts[k]), at(a1, W.pts[k]), at(a1, W.pts[k + 1]), at(a0, W.pts[k + 1]));
          for (const w of W.pts) m.line(at(a0, w), at(a1, w));
        }
        continue;
      }
      for (let i = 0; i < A.length; i++) {
        // the cutout's wall and its two rims
        const a0 = A[i],
          a1 = A[(i + 1) % A.length];
        if (Math.abs(a1 - a0) < 1e-9) continue;
        const at = (fi, a) => {
          const r = holeR(h, a);
          return P(faces[fi], h.s[fi] + r * Math.cos(a), h.cx + r * Math.sin(a));
        };
        const pa0 = at(0, a0),
          pa1 = at(0, a1),
          pb0 = at(1, a0),
          pb1 = at(1, a1);
        m.quad(pa0, pa1, pb1, pb0);
        m.line(pa0, pa1);
        m.line(pb0, pb1);
      }
    }
    const A = q.map((p) => [x0, p[0], p[1]]),
      B = q.map((p) => [x1, p[0], p[1]]);
    m.quad(A[0], A[3], B[3], B[0]);
    m.quad(A[1], A[2], B[2], B[1]);
    m.quad(A[0], A[1], A[2], A[3]);
    m.quad(B[0], B[1], B[2], B[3]);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      m.line(A[i], A[j]);
      m.line(B[i], B[j]);
      m.line(A[i], B[i]);
    }
    return m;
  }

  /** Surface of revolution (a driver). prof = [[r, v], ...]: radius and distance along the axis; c = [x, y] is the axis
   *  origin in the side view, n = [nx, ny] its direction there, cx its position across the width. */
  function revolve(prof, c, n, cx, segs) {
    const m = new Mesh(),
      S = segs || 40,
      nl = Math.hypot(n[0], n[1]) || 1,
      nx = n[0] / nl,
      ny = n[1] / nl,
      ux = ny,
      uy = -nx;
    const P = (r, v, a) => {
      const cr = r * Math.cos(a),
        sr = r * Math.sin(a);
      return [cx + sr, c[0] + ux * cr + nx * v, c[1] + uy * cr + ny * v];
    };
    for (let k = 0; k < prof.length - 1; k++) {
      const r0 = prof[k][0],
        v0 = prof[k][1],
        r1 = prof[k + 1][0],
        v1 = prof[k + 1][1];
      if (r0 < 1e-6 && r1 < 1e-6) continue;
      for (let i = 0; i < S; i++) {
        const a0 = (i / S) * 2 * Math.PI,
          a1 = ((i + 1) / S) * 2 * Math.PI;
        if (r0 < 1e-6) m.tri(P(0, v0, 0), P(r1, v1, a0), P(r1, v1, a1));
        else if (r1 < 1e-6) m.tri(P(r0, v0, a0), P(r0, v0, a1), P(0, v1, 0));
        else m.quad(P(r0, v0, a0), P(r0, v0, a1), P(r1, v1, a1), P(r1, v1, a0));
      }
    }
    for (let k = 0; k < prof.length; k++) {
      // rim circles at both ends and wherever the outline turns sharply
      const r = prof[k][0],
        v = prof[k][1];
      if (r < 1e-6) continue;
      let sharp = k === 0 || k === prof.length - 1;
      if (!sharp) {
        const a = Math.atan2(prof[k][1] - prof[k - 1][1], prof[k][0] - prof[k - 1][0]),
          b = Math.atan2(prof[k + 1][1] - prof[k][1], prof[k + 1][0] - prof[k][0]);
        let d = Math.abs(a - b);
        if (d > Math.PI) d = 2 * Math.PI - d;
        sharp = d > 0.6;
      }
      if (sharp)
        for (let i = 0; i < S; i++) m.line(P(r, v, (i / S) * 2 * Math.PI), P(r, v, ((i + 1) / S) * 2 * Math.PI));
    }
    return m;
  }

  /** convex hull of [[x, y], ...] (the side panels' outline) */
  function hull(pts) {
    const p = pts.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    if (p.length < 3) return p;
    const cr = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    const lo = [],
      up = [];
    for (const q of p) {
      while (lo.length >= 2 && cr(lo[lo.length - 2], lo[lo.length - 1], q) <= 1e-6) lo.pop();
      lo.push(q);
    }
    for (let i = p.length - 1; i >= 0; i--) {
      const q = p[i];
      while (up.length >= 2 && cr(up[up.length - 2], up[up.length - 1], q) <= 1e-6) up.pop();
      up.push(q);
    }
    lo.pop();
    up.pop();
    return lo.concat(up);
  }

  // ---------------------------------------------------------------- 4 x 4 matrices (column-major)
  function mul(a, b) {
    const o = new Float32Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  function invert(a) {
    const a00 = a[0],
      a01 = a[1],
      a02 = a[2],
      a03 = a[3],
      a10 = a[4],
      a11 = a[5],
      a12 = a[6],
      a13 = a[7],
      a20 = a[8],
      a21 = a[9],
      a22 = a[10],
      a23 = a[11],
      a30 = a[12],
      a31 = a[13],
      a32 = a[14],
      a33 = a[15];
    const b00 = a00 * a11 - a01 * a10,
      b01 = a00 * a12 - a02 * a10,
      b02 = a00 * a13 - a03 * a10,
      b03 = a01 * a12 - a02 * a11,
      b04 = a01 * a13 - a03 * a11,
      b05 = a02 * a13 - a03 * a12;
    const b06 = a20 * a31 - a21 * a30,
      b07 = a20 * a32 - a22 * a30,
      b08 = a20 * a33 - a23 * a30,
      b09 = a21 * a32 - a22 * a31,
      b10 = a21 * a33 - a23 * a31,
      b11 = a22 * a33 - a23 * a32;
    let det = b00 * b11 - b01 * b10 + b02 * b09 + b03 * b08 - b04 * b07 + b05 * b06;
    if (!det) return null;
    det = 1 / det;
    const o = new Float32Array(16);
    o[0] = (a11 * b11 - a12 * b10 + a13 * b09) * det;
    o[1] = (a02 * b10 - a01 * b11 - a03 * b09) * det;
    o[2] = (a31 * b05 - a32 * b04 + a33 * b03) * det;
    o[3] = (a22 * b04 - a21 * b05 - a23 * b03) * det;
    o[4] = (a12 * b08 - a10 * b11 - a13 * b07) * det;
    o[5] = (a00 * b11 - a02 * b08 + a03 * b07) * det;
    o[6] = (a32 * b02 - a30 * b05 - a33 * b01) * det;
    o[7] = (a20 * b05 - a22 * b02 + a23 * b01) * det;
    o[8] = (a10 * b10 - a11 * b08 + a13 * b06) * det;
    o[9] = (a01 * b08 - a00 * b10 - a03 * b06) * det;
    o[10] = (a30 * b04 - a31 * b02 + a33 * b00) * det;
    o[11] = (a21 * b02 - a20 * b04 - a23 * b00) * det;
    o[12] = (a11 * b07 - a10 * b09 - a12 * b06) * det;
    o[13] = (a00 * b09 - a01 * b07 + a02 * b06) * det;
    o[14] = (a31 * b01 - a30 * b03 - a32 * b00) * det;
    o[15] = (a20 * b03 - a21 * b01 + a22 * b00) * det;
    return o;
  }
  function xf(m, x, y, z) {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15] || 1;
    return [
      (m[0] * x + m[4] * y + m[8] * z + m[12]) / w,
      (m[1] * x + m[5] * y + m[9] * z + m[13]) / w,
      (m[2] * x + m[6] * y + m[10] * z + m[14]) / w,
    ];
  }

  // ---------------------------------------------------------------- viewport
  // (vZ: how far in front of the camera; faces nearer than uCut are left out, their edges stay: the cut-away)
  const VS =
    'attribute vec3 aPos; attribute vec3 aNor; uniform mat4 uMVP; uniform mat4 uView; varying vec3 vN; varying float vZ; void main() { vN = mat3(uView) * aNor; vZ = -(uView * vec4(aPos, 1.0)).z; gl_Position = uMVP * vec4(aPos, 1.0); }';
  const FS =
    'precision highp float; varying vec3 vN; varying float vZ; uniform vec4 uCol; uniform float uLit; uniform float uCut; uniform float uFar; void main() { if (vZ < uCut || vZ > uFar) discard; float d = abs(normalize(vN).z); gl_FragColor = vec4(uCol.rgb * mix(1.0, 0.45 + 0.55 * d, uLit), uCol.a); }';
  // the floor's shade (theme.floorFade): one rectangle on the floor, each pixel shaded by its distance from the room's
  // outline (four corners, convex): full inside, falling off exponentially outside to nothing at uF (the corners round,
  // as the distance does), its alpha dithered about one screen step so an 8-bit screen shows grain, not bands
  const FVS =
    'attribute vec2 aP; uniform mat4 uMVP; uniform float uZ; varying vec2 vW; void main() { vW = aP; gl_Position = uMVP * vec4(aP, uZ, 1.0); }';
  const FFS =
    'precision highp float; varying vec2 vW; uniform vec2 uC0; uniform vec2 uC1; uniform vec2 uC2; uniform vec2 uC3; uniform float uF; uniform float uA; uniform vec3 uCol; ' +
    'float seg(vec2 p, vec2 a, vec2 b) { vec2 ab = b - a; float t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0); return length(p - a - ab * t); } ' +
    'float side(vec2 p, vec2 a, vec2 b) { vec2 ab = b - a; return ab.x * (p.y - a.y) - ab.y * (p.x - a.x); } ' +
    'void main() { vec2 p = vW; ' +
    'float s0 = side(p, uC0, uC1); float s1 = side(p, uC1, uC2); float s2 = side(p, uC2, uC3); float s3 = side(p, uC3, uC0); ' +
    'bool inside = (s0 >= 0.0 && s1 >= 0.0 && s2 >= 0.0 && s3 >= 0.0) || (s0 <= 0.0 && s1 <= 0.0 && s2 <= 0.0 && s3 <= 0.0); ' +
    'float d = inside ? 0.0 : min(min(seg(p, uC0, uC1), seg(p, uC1, uC2)), min(seg(p, uC2, uC3), seg(p, uC3, uC0))); ' +
    'if (d >= uF) discard; ' +
    'float a = uA * exp(-4.0 * d / uF); ' +
    'float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))); ' +
    'gl_FragColor = vec4(uCol, clamp(a + (n - 0.5) * 0.024 * step(0.0005, a), 0.0, 1.0)); }';
  const VIEWS = {
    Perspective: [-0.96, 0.44, false],
    Top: [-Math.PI / 2, Math.PI / 2, true],
    Bottom: [-Math.PI / 2, -Math.PI / 2, true],
    Front: [-Math.PI / 2, 0, true],
    Back: [Math.PI / 2, 0, true],
    Right: [0, 0, true],
    Left: [Math.PI, 0, true],
    Orthographic: [-0.96, 0.44, true], // the perspective view's angle without perspective
  };
  const FOV = (32 * Math.PI) / 180;

  function create(canvas) {
    let gl = null;
    try {
      gl =
        canvas.getContext('webgl', { antialias: true, alpha: false }) ||
        canvas.getContext('experimental-webgl', { antialias: true, alpha: false });
    } catch (e) {
      gl = null;
    }
    if (!gl) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    const aPos = gl.getAttribLocation(prog, 'aPos'),
      aNor = gl.getAttribLocation(prog, 'aNor');
    const uMVP = gl.getUniformLocation(prog, 'uMVP'),
      uView = gl.getUniformLocation(prog, 'uView'),
      uCol = gl.getUniformLocation(prog, 'uCol'),
      uLit = gl.getUniformLocation(prog, 'uLit'),
      uCut = gl.getUniformLocation(prog, 'uCut'),
      uFar = gl.getUniformLocation(prog, 'uFar');
    // the boards' exact surfaces (nurbs3d.js), where the GPU can draw them; else their triangles
    let ng = null;
    try {
      ng = root.Horn3D && root.Horn3D.Nurbs ? root.Horn3D.Nurbs.gpu(gl) : null;
    } catch (e) {
      console.warn('NURBS on the GPU', e);
    }
    let lastV = null; // (this frame's matrices, for the passes after the picture)
    // (an object moved as a whole without being rebuilt, o.model: a 4 x 4 matrix, column-major, before the camera's;
    // System mode's physics moves the cabinets so, frame by frame)
    const mOf = (M, o) => (o && o.model ? { ...M, mvp: mul(M.mvp, o.model), view: mul(M.view, o.model) } : M);
    function withModel(o, fn) {
      if (!o || !o.model || !lastV) return fn();
      const Mo = mOf(lastV, o);
      gl.uniformMatrix4fv(uMVP, false, Mo.mvp);
      gl.uniformMatrix4fv(uView, false, Mo.view);
      try {
        return fn();
      } finally {
        gl.uniformMatrix4fv(uMVP, false, lastV.mvp);
        gl.uniformMatrix4fv(uView, false, lastV.view);
      }
    }

    const cam = {
      t: [0, 0, 0],
      yaw: VIEWS.Perspective[0],
      pitch: VIEWS.Perspective[1],
      dist: 3000,
      ortho: false,
      scale: 1000,
      name: 'Perspective',
      cut: 0, // the cut-away: 0 every face drawn, 1 only the edges (faces nearer the camera than that share of the model's depth go)
      cutW: 0, // its thickness: the same share of the way from the cut toward the camera and away from it, shown ghosted
    };
    let cutAt = -1e9, // (this frame's: the distance in front of the camera)
      cutNear = -1e9, // (and the near and far edges of its thickness: ghosted between, solid beyond)
      cutFar = -1e9;
    let objs = [],
      box = null,
      mode = 'shaded';
    let theme = { bg: [0.93, 0.93, 0.92], grid: [0.8, 0.82, 0.8], sel: [0.17, 0.34, 0.79], gridStep: 100 };
    const gridBuf = gl.createBuffer(),
      axisBuf = gl.createBuffer();
    let gridN = 0;

    const css = () => [Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight)];
    function resize() {
      const dpr = window.devicePixelRatio || 1,
        w = Math.round(canvas.clientWidth * dpr),
        h = Math.round(canvas.clientHeight * dpr);
      if (w && h && (canvas.width !== w || canvas.height !== h)) {
        canvas.width = w;
        canvas.height = h;
      }
    }
    function bounds(keys) {
      let b = null;
      for (const o of objs) {
        if (keys ? !keys.has(o.key) : o.nofit) continue; // nofit: drawn, but the camera frames the rest
        for (let i = 0; i < o.t.length; i += 6) {
          if (!b) b = [o.t[i], o.t[i + 1], o.t[i + 2], o.t[i], o.t[i + 1], o.t[i + 2]];
          for (let k = 0; k < 3; k++) {
            if (o.t[i + k] < b[k]) b[k] = o.t[i + k];
            if (o.t[i + k] > b[k + 3]) b[k + 3] = o.t[i + k];
          }
        }
      }
      return b;
    }
    const radius = () =>
      box ? Math.max(100, Math.hypot(box[3] - box[0], box[4] - box[1], box[5] - box[2]) / 2) : 1000;

    /** smooth shading: each corner of a triangle lit with the normals of the faces meeting there that turn less than
     *  a crease (~35 degrees) from its own, averaged, so a round (a bevel, a cone, a NURBS patch) shades as one curve
     *  and a box's edge stays sharp */
    function smoothNormals(src) {
      const t = new Float32Array(src),
        n = t.length / 6,
        at = new Map(),
        key = (i) => Math.round(t[i] * 20) + ',' + Math.round(t[i + 1] * 20) + ',' + Math.round(t[i + 2] * 20);
      for (let v = 0; v < n; v++) {
        const k = key(v * 6);
        let a = at.get(k);
        if (!a) at.set(k, (a = []));
        a.push(v);
      }
      const COS = 0.82,
        out = new Float32Array(t);
      for (const a of at.values()) {
        if (a.length < 2) continue;
        for (const v of a) {
          const i = v * 6,
            nx = t[i + 3],
            ny = t[i + 4],
            nz = t[i + 5];
          let sx = 0,
            sy = 0,
            sz = 0;
          for (const u of a) {
            const j = u * 6,
              d = nx * t[j + 3] + ny * t[j + 4] + nz * t[j + 5];
            if (d >= COS) {
              sx += t[j + 3];
              sy += t[j + 4];
              sz += t[j + 5];
            }
          }
          const l = Math.hypot(sx, sy, sz) || 1;
          out[i + 3] = sx / l;
          out[i + 4] = sy / l;
          out[i + 5] = sz / l;
        }
      }
      return out;
    }
    function mk(o) {
      const t = o.mesh.flat ? new Float32Array(o.mesh.t) : smoothNormals(o.mesh.t),
        l = new Float32Array(o.mesh.l),
        tb = gl.createBuffer(),
        lb = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, tb);
      gl.bufferData(gl.ARRAY_BUFFER, t, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, lb);
      gl.bufferData(gl.ARRAY_BUFFER, l, gl.STATIC_DRAW);
      let gp = null;
      if (ng && o.mesh.parts && o.mesh.parts.length)
        try {
          gp = ng.upload(o.mesh.parts, o.mesh.zones);
        } catch (e) {
          console.warn('NURBS upload', e);
        }
      return {
        gp, // (its exact surfaces on the GPU: drawn in place of t, its edges found on the screen in place of l)
        key: o.key,
        color: o.color,
        edge: o.edge,
        alpha: o.alpha == null ? 1 : o.alpha,
        sel: !!o.sel,
        hl: !!o.hl, // (outlined in the selection colour, its faces as they are)
        place: o.place || 0, // (which copy of its cabinet)
        nopick: !!o.nopick,
        nofit: !!o.nofit,
        mat: o.mat || '', // (what it's made of, for the photo view: 'birch', 'mdf', 'paint', 'metal', 'cone', 'horn')
        t,
        l,
        tb,
        lb,
      };
    }
    /** swap the objects with this key for new ones (something that moves every frame), leaving the rest of the scene */
    function setLive(key, list) {
      objs = objs.filter((o) => {
        if (o.key !== key) return true;
        gl.deleteBuffer(o.tb);
        gl.deleteBuffer(o.lb);
        if (o.gp) ng.free(o.gp);
        return false;
      });
      for (const o of list) objs.push(mk(o));
    }
    function setScene(list, th) {
      if (th) theme = Object.assign({}, theme, th);
      for (const o of objs) {
        gl.deleteBuffer(o.tb);
        gl.deleteBuffer(o.lb);
        if (o.gp) ng.free(o.gp);
      }
      objs = list.map(mk);
      box = bounds();
      // construction-plane grid on Z = 0, over the area holding the objects (every one but the room's walls and floor:
      // the mic too) and half as big again (a quarter more each way), with the X (red) and Y (green) axes from the origin
      let ob = null;
      for (const o of objs) {
        if (/^room/.test(o.key)) continue;
        for (let i = 0; i < o.t.length; i += 6) {
          if (!ob) ob = [o.t[i], o.t[i + 1], o.t[i + 2], o.t[i], o.t[i + 1], o.t[i + 2]];
          for (let k = 0; k < 3; k++) {
            if (o.t[i + k] < ob[k]) ob[k] = o.t[i + k];
            if (o.t[i + k] > ob[k + 3]) ob[k + 3] = o.t[i + k];
          }
        }
      }
      const b = ob || box || [0, 0, 0, 1000, 1000, 1000],
        st = theme.gridStep || 100,
        px = Math.max(st, 0.25 * (b[3] - b[0])),
        py = Math.max(st, 0.25 * (b[4] - b[1]));
      // (a side with a wall on it: the grid runs exactly to the wall, nearer or further than the margin)
      const gw = theme.gridWalls || {},
        at = (v, d) => (v != null && isFinite(v) ? v : d);
      const gx0 = at(gw.x0, Math.floor((b[0] - px) / st) * st),
        gx1 = at(gw.x1, Math.ceil((b[3] + px) / st) * st),
        gy0 = at(gw.y0, Math.floor((b[1] - py) / st) * st),
        gy1 = at(gw.y1, Math.ceil((b[4] + py) / st) * st);
      const g = [],
        // (the lines on the grid's own steps, and its edges)
        steps = (a0, a1) => {
          const L = [a0];
          for (let v = Math.ceil(a0 / st + 1e-6) * st; v < a1 - 1e-6; v += st) L.push(v);
          if (a1 > a0) L.push(a1);
          return L;
        };
      // (turned walls: each line cut off where it leaves the room, gw.cuts: keep n . (p - a) <= 0)
      const line = (x0, y0, x1, y1) => {
        let t0 = 0,
          t1 = 1;
        for (const c of gw.cuts || []) {
          const d0 = c.n[0] * (x0 - c.a[0]) + c.n[1] * (y0 - c.a[1]),
            d1 = c.n[0] * (x1 - c.a[0]) + c.n[1] * (y1 - c.a[1]);
          if (d0 > 0 && d1 > 0) return;
          if (d0 > 0) t0 = Math.max(t0, d0 / (d0 - d1));
          else if (d1 > 0) t1 = Math.min(t1, d0 / (d0 - d1));
        }
        if (t1 - t0 < 1e-6) return;
        g.push(x0 + (x1 - x0) * t0, y0 + (y1 - y0) * t0, 0, x0 + (x1 - x0) * t1, y0 + (y1 - y0) * t1, 0);
      };
      for (const x of steps(gx0, gx1)) line(x, gy0, x, gy1);
      for (const y of steps(gy0, gy1)) line(gx0, y, gx1, y);
      gridN = g.length / 3;
      gl.bindBuffer(gl.ARRAY_BUFFER, gridBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(g), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, axisBuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 0, gx1, 0, 0, 0, 0, 0, 0, gy1, 0]), gl.STATIC_DRAW);
    }

    function basis() {
      const cp = Math.cos(cam.pitch),
        sp = Math.sin(cam.pitch),
        cy = Math.cos(cam.yaw),
        sy = Math.sin(cam.yaw);
      const d = [cp * cy, cp * sy, sp],
        r = [-sy, cy, 0];
      return { d, r, u: cross(d, r) };
    }
    function mats() {
      const { d, r, u } = basis(),
        [cw, ch] = css(),
        asp = cw / ch,
        R = radius();
      const back = cam.ortho
        ? R * 4 +
          Math.hypot(
            ...sub(cam.t, box ? [(box[0] + box[3]) / 2, (box[1] + box[4]) / 2, (box[2] + box[5]) / 2] : [0, 0, 0]),
          )
        : cam.dist;
      const eye = [cam.t[0] + d[0] * back, cam.t[1] + d[1] * back, cam.t[2] + d[2] * back];
      const view = new Float32Array([
        r[0],
        u[0],
        d[0],
        0,
        r[1],
        u[1],
        d[1],
        0,
        r[2],
        u[2],
        d[2],
        0,
        -dot(r, eye),
        -dot(u, eye),
        -dot(d, eye),
        1,
      ]);
      let proj, nf;
      if (cam.ortho) {
        const n = 1,
          f = back * 2,
          s = cam.scale;
        nf = [n, f, 1];
        proj = new Float32Array([
          1 / (s * asp),
          0,
          0,
          0,
          0,
          1 / s,
          0,
          0,
          0,
          0,
          -2 / (f - n),
          0,
          0,
          0,
          -(f + n) / (f - n),
          1,
        ]);
      } else {
        const n = Math.max(1, cam.dist * 0.02),
          f = cam.dist + R * 6,
          k = 1 / Math.tan(FOV / 2);
        nf = [n, f, 0];
        proj = new Float32Array([
          k / asp,
          0,
          0,
          0,
          0,
          k,
          0,
          0,
          0,
          0,
          (f + n) / (n - f),
          -1,
          0,
          0,
          (2 * f * n) / (n - f),
          0,
        ]);
      }
      return { view, mvp: mul(proj, view), eye, ortho: cam.ortho, nf };
    }
    /** pixels per mm at box b ([x0, y0, z0, x1, y1, z1]) seen from the camera: how finely its curves are drawn */
    function ppmAt(M, b) {
      const h = canvas.height || 1;
      if (M.ortho) return h / (2 * cam.scale);
      const c = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2],
        r = Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2,
        d = Math.max(1, Math.hypot(c[0] - M.eye[0], c[1] - M.eye[1], c[2] - M.eye[2]) - r);
      return h / (2 * d * Math.tan(FOV / 2));
    }
    /** an object's exact surfaces (o.gp) drawn as tris draws its triangles */
    function gdraw(o, a, lo, hi, M) {
      M = mOf(M || lastV, o);
      const c = o.sel ? [0, 1, 2].map((i) => o.color[i] * 0.4 + theme.sel[i] * 0.6) : o.color;
      ng.draw(
        o.gp,
        { mvp: M.mvp, view: M.view, ppm: o.gp.box ? ppmAt(M, o.gp.box) : 1 },
        {
          col: c,
          a,
          lit: 1,
          cut: o.nofit ? -1e9 : (lo ?? cutFar),
          far: o.nofit ? 1e9 : (hi ?? 1e9),
        },
      );
      gl.useProgram(prog);
    }
    /** the exact surfaces' edges: their normals and which object drawn off screen (the other solids too, so they hide
     *  what is behind them), then a line wherever the surface turns sharply or one object meets another */
    function gedges(w, h, M, aOf, edgeCol) {
      const solids = objs.filter((o) => aOf(o) >= 1),
        withGp = solids.filter((o) => o.gp);
      if (!withGp.length) return;
      ng.edgesBegin(w, h);
      const cols = [];
      let id = 0;
      for (const o of withGp) {
        id = Math.min(254, id + 1);
        cols[id] = edgeCol(o);
        const Mo = mOf(M, o);
        ng.draw(
          o.gp,
          { mvp: Mo.mvp, view: Mo.view, ppm: o.gp.box ? ppmAt(M, o.gp.box) : 1 },
          { col: [0, 0, 0], a: 1, cut: o.nofit ? -1e9 : cutFar, mode: 1, id },
        );
      }
      gl.useProgram(prog);
      gl.uniformMatrix4fv(uMVP, false, M.mvp);
      gl.uniformMatrix4fv(uView, false, M.view);
      for (const o of solids) {
        if (o.gp || !o.t.length) continue;
        gl.bindBuffer(gl.ARRAY_BUFFER, o.tb);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(aNor);
        gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
        gl.uniform1f(uLit, 0);
        gl.uniform1f(uCut, o.nofit ? -1e9 : cutFar);
        gl.uniform1f(uFar, 1e9);
        gl.uniform4f(uCol, 0.5, 0.5, 1, 1); // (id 255: something else)
        withModel(o, () => gl.drawArrays(gl.TRIANGLES, 0, o.t.length / 6));
      }
      ng.edgesEnd(w, h, cols, Math.max(1, Math.round((w / Math.max(1, css()[0])) * 0.75)), M.nf);
      gl.useProgram(prog);
      gl.viewport(0, 0, w, h);
      gl.enable(gl.DEPTH_TEST);
    }
    const upp = () => (cam.ortho ? 2 * cam.scale : 2 * cam.dist * Math.tan(FOV / 2)) / css()[1]; // world units per CSS pixel at the target

    function lines(buf, n, col, a) {
      if (!n) return;
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 12, 0);
      gl.disableVertexAttribArray(aNor);
      gl.vertexAttrib3f(aNor, 0, 0, 1);
      gl.uniform1f(uLit, 0);
      gl.uniform1f(uCut, -1e9);
      gl.uniform1f(uFar, 1e9);
      gl.uniform4f(uCol, col[0], col[1], col[2], a);
      gl.drawArrays(gl.LINES, 0, n);
    }
    /** (lo..hi: the depth range drawn, default from the cut-away on) */
    function tris(o, a, lo, hi) {
      if (!o.t.length) return;
      const c = o.sel ? [0, 1, 2].map((i) => o.color[i] * 0.4 + theme.sel[i] * 0.6) : o.color;
      gl.bindBuffer(gl.ARRAY_BUFFER, o.tb);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
      gl.enableVertexAttribArray(aNor);
      gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
      gl.uniform1f(uLit, 1);
      gl.uniform1f(uCut, o.nofit ? -1e9 : (lo ?? cutFar)); // (the room isn't cut away)
      gl.uniform1f(uFar, o.nofit ? 1e9 : (hi ?? 1e9));
      gl.uniform4f(uCol, c[0], c[1], c[2], a);
      withModel(o, () => gl.drawArrays(gl.TRIANGLES, 0, o.t.length / 6));
    }
    let fprog = null,
      fbuf = null,
      fu = null;
    /** the floor's shade (theme.floorFade: { pts: four corners [x, y], z, F, a, col }) */
    function floorFade(M) {
      const f = theme.floorFade;
      if (!f || !f.pts || f.pts.length !== 4) return;
      if (!fprog) {
        fprog = gl.createProgram();
        gl.attachShader(fprog, sh(gl.VERTEX_SHADER, FVS));
        gl.attachShader(fprog, sh(gl.FRAGMENT_SHADER, FFS));
        gl.linkProgram(fprog);
        if (!gl.getProgramParameter(fprog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(fprog));
        fbuf = gl.createBuffer();
        fu = {};
        for (const k of ['uMVP', 'uZ', 'uC0', 'uC1', 'uC2', 'uC3', 'uF', 'uA', 'uCol'])
          fu[k] = gl.getUniformLocation(fprog, k);
        fu.aP = gl.getAttribLocation(fprog, 'aP');
      }
      // (the rectangle: the outline's extent and as far again as the fade reaches)
      const X = f.pts.map((p) => p[0]),
        Y = f.pts.map((p) => p[1]),
        x0 = Math.min(...X) - f.F,
        x1 = Math.max(...X) + f.F,
        y0 = Math.min(...Y) - f.F,
        y1 = Math.max(...Y) + f.F;
      gl.useProgram(fprog);
      gl.disableVertexAttribArray(aNor); // (only its corners go in: no other attribute left reading)
      gl.bindBuffer(gl.ARRAY_BUFFER, fbuf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([x0, y0, x1, y0, x0, y1, x1, y1]), gl.DYNAMIC_DRAW);
      gl.enableVertexAttribArray(fu.aP);
      gl.vertexAttribPointer(fu.aP, 2, gl.FLOAT, false, 8, 0);
      gl.uniformMatrix4fv(fu.uMVP, false, M.mvp);
      gl.uniform1f(fu.uZ, f.z);
      f.pts.forEach((p, i) => gl.uniform2f(fu['uC' + i], p[0], p[1]));
      gl.uniform1f(fu.uF, Math.max(1, f.F));
      gl.uniform1f(fu.uA, f.a);
      gl.uniform3f(fu.uCol, f.col[0], f.col[1], f.col[2]);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(fu.aP);
      gl.useProgram(prog);
    }
    function render() {
      resize();
      const w = canvas.width,
        h = canvas.height;
      if (!w || !h) return;
      gl.viewport(0, 0, w, h);
      gl.clearColor(theme.bg[0], theme.bg[1], theme.bg[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      const M = mats();
      lastV = M;
      // the cut-away: from the model's nearest corner to the camera (0) to its furthest (1)
      cutAt = cutNear = cutFar = -1e9;
      if ((cam.cut > 0 || cam.cutW > 0) && box) {
        const zs = [];
        for (const x of [box[0], box[3]])
          for (const y of [box[1], box[4]])
            for (const z of [box[2], box[5]]) zs.push(-(M.view[2] * x + M.view[6] * y + M.view[10] * z + M.view[14]));
        const n = Math.min(...zs),
          f = Math.max(...zs);
        cutAt = cam.cut >= 1 ? f + 1 : n + (f - n) * cam.cut;
        const w = cam.cutW || 0;
        cutNear = cutAt - w * (Math.min(cutAt, f) - n);
        cutFar = cutAt + w * Math.max(0, f + 1 - cutAt);
      }
      gl.useProgram(prog);
      gl.uniformMatrix4fv(uMVP, false, M.mvp);
      gl.uniformMatrix4fv(uView, false, M.view);
      gl.enable(gl.DEPTH_TEST);
      gl.depthFunc(gl.LEQUAL);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      lines(gridBuf, gridN, theme.grid, 1);
      gl.bindBuffer(gl.ARRAY_BUFFER, axisBuf);
      gl.enableVertexAttribArray(aPos);
      gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 12, 0);
      gl.disableVertexAttribArray(aNor);
      gl.vertexAttrib3f(aNor, 0, 0, 1);
      gl.uniform1f(uLit, 0);
      gl.uniform1f(uCut, -1e9);
      gl.uniform1f(uFar, 1e9);
      gl.uniform4f(uCol, 0.78, 0.25, 0.22, 1);
      gl.drawArrays(gl.LINES, 0, 2);
      gl.uniform4f(uCol, 0.2, 0.6, 0.28, 1);
      gl.drawArrays(gl.LINES, 2, 2);
      const solid = mode !== 'wireframe',
        aOf = (o) => (mode === 'ghosted' ? Math.min(o.alpha, 0.3) : o.alpha);
      const edgeCol = (o) => (o.sel ? theme.sel : o.edge);
      if (solid) {
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(1, 1);
        for (const o of objs) if (aOf(o) >= 1) o.gp ? gdraw(o, 1) : tris(o, 1);
        gl.disable(gl.POLYGON_OFFSET_FILL);
      }
      for (const o of objs)
        if ((!solid || aOf(o) >= 1) && !(solid && o.gp)) withModel(o, () => lines(o.lb, o.l.length / 3, edgeCol(o), 1));
      if (solid && ng) gedges(w, h, M, aOf, edgeCol);
      if (solid) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        floorFade(M);
        for (const o of objs) {
          const a = aOf(o);
          if (a < 1) tris(o, a);
          // (the cut-away's thickness, either side of the cut: its faces ghosted, over what would be solid)
          else if (cutNear > -1e8 && cutNear < cutFar && !o.nofit)
            o.gp ? gdraw(o, 0.3, cutNear, cutFar) : tris(o, 0.3, cutNear, cutFar);
        }
        for (const o of objs) {
          const a = aOf(o);
          if (a < 1) withModel(o, () => lines(o.lb, o.l.length / 3, edgeCol(o), Math.min(1, a + 0.4)));
        }
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }
      if (objs.some((o) => o.hl)) outline(w, h);
    }
    // ---- the picked cabinet's outline (o.hl): its silhouette drawn into a mask off screen, then a line round the mask's
    // edge drawn over the picture by a full-screen pass (the perimeter only, a few pixels wide, in the selection colour)
    let ofb = null,
      otex = null,
      odep = null,
      ow = 0,
      oh = 0,
      ohd = null, // (the picked cabinet's depth)
      osfb = null, // (the whole scene's depth: its target and texture)
      osd = null,
      oprog = null,
      oq = null;
    const OVS =
        'attribute vec2 aP; varying vec2 vUv; void main() { vUv = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }',
      OFS =
        'precision highp float; varying vec2 vUv; uniform sampler2D uMask; uniform sampler2D uHd; uniform sampler2D uSd; ' +
        'uniform float uDep; uniform vec2 uPx; uniform float uR; uniform vec4 uCol; ' +
        'void main() { if (texture2D(uMask, vUv).a > 0.5) discard; float hit = 0.0; float hd = 1.0; ' +
        'for (int i = 0; i < 16; i++) { float a = float(i) * 0.3927; vec2 d = vec2(cos(a), sin(a)) * uPx; ' +
        'for (int k = 0; k < 2; k++) { vec2 q = vUv + d * uR * (k == 0 ? 1.0 : 0.5); ' +
        'if (texture2D(uMask, q).a > 0.5) { hit = 1.0; hd = min(hd, texture2D(uHd, q).r); } } } ' +
        'if (hit < 0.5) discard; ' +
        // (where something nearer than the picked cabinet's edge covers this point, its outline is hidden there)
        'if (uDep > 0.5 && texture2D(uSd, vUv).r < hd - 0.00002) discard; ' +
        'gl_FragColor = uCol; }';
    function outline(w, h) {
      if (!oprog) {
        oprog = gl.createProgram();
        gl.attachShader(oprog, sh(gl.VERTEX_SHADER, OVS));
        gl.attachShader(oprog, sh(gl.FRAGMENT_SHADER, OFS));
        gl.linkProgram(oprog);
        oq = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, oq);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      }
      const dext = gl.getExtension('WEBGL_depth_texture'),
        depthTex = () => {
          const t = gl.createTexture();
          gl.bindTexture(gl.TEXTURE_2D, t);
          gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
          for (const [k, v] of [
            [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
            [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
            [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
            [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
          ])
            gl.texParameteri(gl.TEXTURE_2D, k, v);
          return t;
        };
      if (!ofb || ow !== w || oh !== h) {
        if (ofb) {
          gl.deleteFramebuffer(ofb);
          gl.deleteTexture(otex);
          if (odep) gl.deleteRenderbuffer(odep);
          if (ohd) gl.deleteTexture(ohd);
          if (osfb) {
            gl.deleteFramebuffer(osfb);
            gl.deleteTexture(osd);
          }
          odep = ohd = osfb = osd = null;
        }
        ow = w;
        oh = h;
        otex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, otex);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
          [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        ofb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, ofb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, otex, 0);
        if (dext) {
          // (the picked cabinet's depth, and the whole scene's, to hide its outline behind what stands in front)
          ohd = depthTex();
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, ohd, 0);
          osd = depthTex();
          osfb = gl.createFramebuffer();
          gl.bindFramebuffer(gl.FRAMEBUFFER, osfb);
          gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, osd, 0);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            // (a depth-only target refused: a colour one beside it)
            const ct = gl.createTexture();
            gl.bindTexture(gl.TEXTURE_2D, ct);
            gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
            gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ct, 0);
          }
        } else {
          odep = gl.createRenderbuffer();
          gl.bindRenderbuffer(gl.RENDERBUFFER, odep);
          gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, w, h);
          gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, odep);
        }
      }
      // the mask: the picked cabinet's faces, plain white
      gl.bindFramebuffer(gl.FRAMEBUFFER, ofb);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
      for (const o of objs) {
        if (!o.hl || !o.t.length) continue;
        if (o.gp && lastV) {
          const Mo = mOf(lastV, o);
          ng.draw(o.gp, { mvp: Mo.mvp, view: Mo.view, ppm: 1 }, { col: [1, 1, 1], a: 1, lit: 0 });
          gl.useProgram(prog);
          continue;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, o.tb);
        gl.enableVertexAttribArray(aPos);
        gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
        gl.enableVertexAttribArray(aNor);
        gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
        gl.uniform1f(uLit, 0);
        gl.uniform1f(uCut, -1e9);
        gl.uniform1f(uFar, 1e9);
        gl.uniform4f(uCol, 1, 1, 1, 1);
        withModel(o, () => gl.drawArrays(gl.TRIANGLES, 0, o.t.length / 6));
      }
      // the whole scene's depth (its solid faces): what stands in front of the picked cabinet
      if (osfb) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, osfb);
        gl.viewport(0, 0, w, h);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.colorMask(false, false, false, false);
        for (const o of objs) {
          if (!o.t.length || (o.alpha != null && o.alpha < 1) || o.nofit) continue;
          if (o.gp && lastV) {
            const Mo = mOf(lastV, o);
            ng.draw(o.gp, { mvp: Mo.mvp, view: Mo.view, ppm: 1 }, { col: [1, 1, 1], a: 1, lit: 0 });
            gl.useProgram(prog);
            continue;
          }
          gl.bindBuffer(gl.ARRAY_BUFFER, o.tb);
          gl.enableVertexAttribArray(aPos);
          gl.vertexAttribPointer(aPos, 3, gl.FLOAT, false, 24, 0);
          gl.enableVertexAttribArray(aNor);
          gl.vertexAttribPointer(aNor, 3, gl.FLOAT, false, 24, 12);
          gl.uniform1f(uLit, 0);
          gl.uniform1f(uCut, -1e9);
          gl.uniform1f(uFar, 1e9);
          withModel(o, () => gl.drawArrays(gl.TRIANGLES, 0, o.t.length / 6));
        }
        gl.colorMask(true, true, true, true);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      // its edge, over the picture
      gl.viewport(0, 0, w, h);
      gl.useProgram(oprog);
      gl.disable(gl.DEPTH_TEST);
      const aP = gl.getAttribLocation(oprog, 'aP');
      gl.disableVertexAttribArray(aNor);
      gl.bindBuffer(gl.ARRAY_BUFFER, oq);
      gl.enableVertexAttribArray(aP);
      gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 8, 0);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, otex);
      gl.uniform1i(gl.getUniformLocation(oprog, 'uMask'), 0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, ohd || otex);
      gl.uniform1i(gl.getUniformLocation(oprog, 'uHd'), 1);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, osd || otex);
      gl.uniform1i(gl.getUniformLocation(oprog, 'uSd'), 2);
      gl.activeTexture(gl.TEXTURE0);
      gl.uniform1f(gl.getUniformLocation(oprog, 'uDep'), osfb ? 1 : 0);
      gl.uniform2f(gl.getUniformLocation(oprog, 'uPx'), 1 / w, 1 / h);
      gl.uniform1f(gl.getUniformLocation(oprog, 'uR'), 2.5 * (w / Math.max(1, css()[0])));
      gl.uniform4f(gl.getUniformLocation(oprog, 'uCol'), theme.sel[0], theme.sel[1], theme.sel[2], 1);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(aP);
      gl.useProgram(prog);
      gl.enable(gl.DEPTH_TEST);
    }

    /** frame everything, or only the objects whose keys are in the set */
    function fit(keys) {
      const b = (keys && keys.size ? bounds(keys) : null) || box;
      if (!b) return;
      const R = Math.max(60, Math.hypot(b[3] - b[0], b[4] - b[1], b[5] - b[2]) / 2),
        [cw, ch] = css(),
        asp = Math.min(1, cw / ch);
      cam.t = [(b[0] + b[3]) / 2, (b[1] + b[4]) / 2, (b[2] + b[5]) / 2];
      cam.dist = (R / Math.sin(FOV / 2) / asp) * 1.08;
      cam.scale = (R / asp) * 1.1;
      cam.auto = !(keys && keys.size); // framed on everything: the app re-fits on a resize until the user pans or zooms
    }
    function setView(name) {
      const v = VIEWS[name];
      if (!v) return false;
      cam.yaw = v[0];
      cam.pitch = v[1];
      cam.ortho = v[2];
      cam.name = name;
      fit();
      return true;
    }
    function orbit(dx, dy) {
      cam.yaw -= dx * 0.008;
      cam.pitch = Math.max(-Math.PI / 2, Math.min(Math.PI / 2, cam.pitch + dy * 0.008));
    }
    function pan(dx, dy) {
      const { r, u } = basis(),
        k = upp();
      cam.auto = false;
      for (let i = 0; i < 3; i++) cam.t[i] += (-r[i] * dx + u[i] * dy) * k;
    }
    /** f < 1 zooms in; (px, py) = the point (CSS px in the canvas) that stays put */
    function zoom(f, px, py) {
      const { r, u } = basis(),
        [cw, ch] = css(),
        k = upp(),
        ox = (px == null ? 0 : px - cw / 2) * k,
        oy = (py == null ? 0 : ch / 2 - py) * k;
      cam.auto = false;
      if (cam.ortho) cam.scale = Math.max(5, Math.min(1e6, cam.scale * f));
      else cam.dist = Math.max(20, Math.min(1e6, cam.dist * f));
      for (let i = 0; i < 3; i++) cam.t[i] += (r[i] * ox + u[i] * oy) * (1 - f);
    }
    /** key of the nearest pickable object under the pixel, or null */
    let pickedCopy = 0; // (the copy the last pick hit)
    function pick(px, py) {
      pickedCopy = 0;
      const [cw, ch] = css(),
        inv = invert(mats().mvp);
      if (!inv) return null;
      const nx = (2 * px) / cw - 1,
        ny = 1 - (2 * py) / ch,
        o0 = xf(inv, nx, ny, -1),
        d = sub(xf(inv, nx, ny, 1), o0);
      let best = null,
        bt = Infinity;
      for (const o of objs) {
        if (o.nopick) continue;
        const t = o.t;
        for (let i = 0; i < t.length; i += 18) {
          const a = [t[i], t[i + 1], t[i + 2]],
            e1 = [t[i + 6] - a[0], t[i + 7] - a[1], t[i + 8] - a[2]],
            e2 = [t[i + 12] - a[0], t[i + 13] - a[1], t[i + 14] - a[2]];
          const p = cross(d, e2),
            det = dot(e1, p);
          if (Math.abs(det) < 1e-12) continue;
          const s = sub(o0, a),
            u = dot(s, p) / det;
          if (u < 0 || u > 1) continue;
          const q = cross(s, e1),
            v = dot(d, q) / det;
          if (v < 0 || u + v > 1) continue;
          const tt = dot(e2, q) / det;
          if (tt > 0 && tt < bt) {
            bt = tt;
            best = o.key;
            pickedCopy = o.place;
          }
        }
      }
      return best;
    }
    /** a selection box on screen (CSS pixels, x0 < x1, y0 < y1): for each object {key, place, all: every point of it
     *  inside the box, any: some point of it inside} */
    function boxPick(x0, y0, x1, y1) {
      const [cw, ch] = css(),
        M = mats().mvp,
        out = [];
      for (const o of objs) {
        const t = o.t;
        let all = true,
          any = false;
        for (let i = 0; i < t.length; i += 6) {
          const w = M[3] * t[i] + M[7] * t[i + 1] + M[11] * t[i + 2] + M[15];
          if (!(w > 0)) {
            all = false; // (behind the camera)
            continue;
          }
          const p = xf(M, t[i], t[i + 1], t[i + 2]),
            sx = ((p[0] + 1) / 2) * cw,
            sy = ((1 - p[1]) / 2) * ch;
          if (sx >= x0 && sx <= x1 && sy >= y0 && sy <= y1) any = true;
          else all = false;
        }
        if (t.length) out.push({ key: o.key, place: o.place || 0, all, any });
      }
      return out;
    }
    return {
      cam,
      boxPick,
      pickedCopy: () => pickedCopy,
      // (each object's own movement, fn(key, copy) -> a 4 x 4 matrix or null: drawn so without being rebuilt)
      setModels: (fn) => {
        for (const o of objs) o.model = fn ? fn(o.key, o.place) || null : null;
      },
      setScene,
      setLive,
      render,
      /** what the photo view (src/app/38-photo.js) needs: the solids and the camera as last drawn */
      snap() {
        const M = mats(),
          [cw, ch] = css();
        return { objs, view: M.view, eye: M.eye, ortho: cam.ortho, scale: cam.scale, fov: FOV, asp: cw / ch };
      },
      resize,
      fit,
      setView,
      orbit,
      pan,
      zoom,
      pick,
      get mode() {
        return mode;
      },
      set mode(v) {
        mode = v;
      },
      get count() {
        return objs.length;
      },
    };
  }

  /** the lines a solid's triangles t (Mesh.t) show: each edge where the faces on it meet at more than ~35°, the smooth shading's crease (a flat
   *  face's diagonals and seams stay hidden) */
  function featureEdges(t) {
    // (each corner point numbered once, by where it is to the micrometre; an edge keyed by its two numbers: the same
    // edges found, in the same order, as keying them by text, without the text for every edge)
    const q = (v) => Math.round(v * 1000),
      ids = new Map(),
      idOf = (x, y, z) => {
        const k = q(x) + ',' + q(y) + ',' + q(z);
        let id = ids.get(k);
        if (id === undefined) ids.set(k, (id = ids.size));
        return id;
      },
      E = new Map();
    for (let i = 0; i < t.length; i += 18) {
      const P = [0, 6, 12].map((o) => [t[i + o], t[i + o + 1], t[i + o + 2]]),
        c = cross(sub(P[1], P[0]), sub(P[2], P[0])),
        long = Math.max(...[0, 1, 2].map((k) => Math.hypot(...sub(P[(k + 1) % 3], P[k])))),
        n = norm(c);
      // (a sliver: a step's shoulder across the width, thinner than a thousandth of its length; its normal is noise)
      if (!(Math.abs(n[0]) + Math.abs(n[1]) + Math.abs(n[2]) > 0.5) || Math.hypot(...c) < 1e-3 * long * long) continue;
      const I = P.map((p) => idOf(p[0], p[1], p[2]));
      for (let k = 0; k < 3; k++) {
        const ia = I[k],
          ib = I[(k + 1) % 3];
        if (ia === ib) continue;
        const kk = ia < ib ? ia * 67108864 + ib : ib * 67108864 + ia;
        let e = E.get(kk);
        if (!e) E.set(kk, (e = { a: P[k], b: P[(k + 1) % 3], n: [] }));
        e.n.push(n);
      }
    }
    const l = [];
    for (const e of E.values()) {
      let crease = false;
      for (let i = 0; i < e.n.length && !crease; i++)
        for (let j = i + 1; j < e.n.length; j++)
          if (Math.abs(dot(e.n[i], e.n[j])) < 0.82) {
            crease = true;
            break;
          }
      if (crease) l.push(...e.a, ...e.b);
    }
    return l;
  }
  root.Horn3D = { create, Mesh, prism, board, slab, revolve, hull, triHoles, featureEdges, VIEWS: Object.keys(VIEWS) };
})(typeof window !== 'undefined' ? window : globalThis);
