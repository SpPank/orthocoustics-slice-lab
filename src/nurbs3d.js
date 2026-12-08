/* Orthocoustics Slice Lab — the 3-D views' boards as NURBS surfaces drawn on the GPU (Horn3D.Nurbs).
 *
 * A board in 3-D is its side-view outline run across the width, cut to what the Front and Top views show of it
 * (21-viewports-3d.js solid3d): the meeting of three extrusions. Here that is drawn exactly: every face of each
 * extrusion is one rational biquadratic patch (a flat face, a round's NURBS arc run along a straight edge), its points
 * and normals worked out on the GPU for each pixel's worth of the surface (finer the closer it is seen), and each
 * fragment kept only where it lies inside the other extrusions (their outlines, lines and NURBS arcs, tested exactly
 * in the fragment shader). So rounds meet rounds and faces where they truly cross: no steps, no slivers, no facets.
 *
 * A part (Nurbs.part) is one such solid: its outline (pieces, HornGeom.nurbs.segs) in its own level frame, the
 * width z0..z1 it runs, the views' cuts on it (cons: an outline in (z, a), a along x (k 0) or y (k 1), with an end
 * relaxed), cuts in the model's frame (mtr: the Top view's outline for a board turned to a slope), and the matrices
 * level -> model (L2M) and model -> world (M, moved by Nurbs.xform as the meshes are). A part of kind 'skin' is a
 * list of patches drawn as they are (a rounded corner's sphere, torus or round). The cabinet's rounded corners
 * (zones, 21-viewports-3d.js roundCorners3) cut every part near them in the fragment shader as well.
 *
 * Coordinates: [X across the width, x, y] (the side view's x and y), as Horn3D's meshes.
 */
(function (root) {
  'use strict';
  const I4 = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
  function mul4(a, b) {
    const o = new Float64Array(16);
    for (let c = 0; c < 4; c++)
      for (let r = 0; r < 4; r++) {
        let s = 0;
        for (let k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
        o[c * 4 + r] = s;
      }
    return o;
  }
  /** the inverse of an affine 4 x 4 (column-major) */
  function inv4(m) {
    const a = [m[0], m[1], m[2], m[4], m[5], m[6], m[8], m[9], m[10]],
      det =
        a[0] * (a[4] * a[8] - a[7] * a[5]) - a[3] * (a[1] * a[8] - a[7] * a[2]) + a[6] * (a[1] * a[5] - a[4] * a[2]),
      d = 1 / (det || 1e-300),
      r = [
        (a[4] * a[8] - a[5] * a[7]) * d,
        (a[2] * a[7] - a[1] * a[8]) * d,
        (a[1] * a[5] - a[2] * a[4]) * d,
        (a[5] * a[6] - a[3] * a[8]) * d,
        (a[0] * a[8] - a[2] * a[6]) * d,
        (a[2] * a[3] - a[0] * a[5]) * d,
        (a[3] * a[7] - a[4] * a[6]) * d,
        (a[1] * a[6] - a[0] * a[7]) * d,
        (a[0] * a[4] - a[1] * a[3]) * d,
      ],
      o = new Float64Array(16);
    o[0] = r[0];
    o[1] = r[1];
    o[2] = r[2];
    o[4] = r[3];
    o[5] = r[4];
    o[6] = r[5];
    o[8] = r[6];
    o[9] = r[7];
    o[10] = r[8];
    o[12] = -(r[0] * m[12] + r[3] * m[13] + r[6] * m[14]);
    o[13] = -(r[1] * m[12] + r[4] * m[13] + r[7] * m[14]);
    o[14] = -(r[2] * m[12] + r[5] * m[13] + r[8] * m[14]);
    o[15] = 1;
    return o;
  }
  const ap = (m, p) => [
    m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
    m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
  ];
  /** the affine matrix of a point map f ([X, x, y] -> [X, x, y]), from where it takes four points (null if it is not
   *  affine there: checked at a fifth) */
  function affineOf(f, at) {
    const c = at || [0, 0, 0],
      s = 100,
      o = f(c.slice()),
      e = [0, 1, 2].map((k) => {
        const p = c.slice();
        p[k] += s;
        const q = f(p);
        return [(q[0] - o[0]) / s, (q[1] - o[1]) / s, (q[2] - o[2]) / s];
      }),
      m = new Float64Array([
        e[0][0],
        e[0][1],
        e[0][2],
        0,
        e[1][0],
        e[1][1],
        e[1][2],
        0,
        e[2][0],
        e[2][1],
        e[2][2],
        0,
        o[0] - (e[0][0] * c[0] + e[1][0] * c[1] + e[2][0] * c[2]),
        o[1] - (e[0][1] * c[0] + e[1][1] * c[1] + e[2][1] * c[2]),
        o[2] - (e[0][2] * c[0] + e[1][2] * c[1] + e[2][2] * c[2]),
        1,
      ]),
      t = [c[0] + 37, c[1] - 53, c[2] + 71],
      ft = f(t.slice()),
      mt = ap(m, t);
    return Math.hypot(ft[0] - mt[0], ft[1] - mt[1], ft[2] - mt[2]) < 1e-6 * (1 + Math.hypot(...t)) ? m : null;
  }

  // ---------------------------------------------------------------- patches (CPU)
  // a patch: 9 homogeneous control points (x w, y w, z w, w), C[i + 3 j], i along u, j along v; g: 0 flat (1 x 1
  // steps), 1 curved along u (n x 1), 2 curved both ways; len: its curved way's control polygon length (mm); own: which of
  // its part's tests it is the face of (left out of its own fragments)
  const OWN = { base: 0, cap: 1, cons: 2, mtr: 10, skin: 20 };
  /** a row of 3 homogeneous points from an outline piece (HornGeom.nurbs.segs) with p -> [X, x, y] */
  function row(seg, f) {
    const P = seg.k ? seg.P : [seg.P[0], [(seg.P[0][0] + seg.P[1][0]) / 2, (seg.P[0][1] + seg.P[1][1]) / 2], seg.P[1]],
      w = seg.k ? seg.w : 1;
    return P.map((p, i) => {
      const q = f(p),
        ww = i === 1 ? w : 1;
      return [q[0] * ww, q[1] * ww, q[2] * ww, ww];
    });
  }
  /** a ruled patch between rows A (v 0) and B (v 1), same weights: exact */
  function ruled(A, B, g, own, len) {
    const C = new Float32Array(36);
    for (let i = 0; i < 3; i++)
      for (let k = 0; k < 4; k++) {
        C[i * 4 + k] = A[i][k];
        C[(i + 3) * 4 + k] = (A[i][k] + B[i][k]) / 2;
        C[(i + 6) * 4 + k] = B[i][k];
      }
    return { C, g, own, len };
  }
  const plen = (R) => {
    let s = 0;
    for (let i = 0; i < 2; i++)
      s += Math.hypot(
        R[i + 1][0] / R[i + 1][3] - R[i][0] / R[i][3],
        R[i + 1][1] / R[i + 1][3] - R[i][1] / R[i][3],
        R[i + 1][2] / R[i + 1][3] - R[i][2] / R[i][3],
      );
    return s;
  };
  const bbox2 = (segs) => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const s of segs)
      for (const p of s.P) {
        b[0] = Math.min(b[0], p[0]);
        b[1] = Math.min(b[1], p[1]);
        b[2] = Math.max(b[2], p[0]);
        b[3] = Math.max(b[3], p[1]);
      }
    return b;
  };
  /** an outline's pieces' signed area's sign (by their ends; enough to tell the outside of each piece) */
  const orient = (segs) => {
    let a = 0;
    for (const s of segs) {
      const p = s.P[0],
        q = s.P[s.P.length - 1];
      a += p[0] * q[1] - q[0] * p[1];
    }
    return a >= 0 ? 1 : -1;
  };
  /** a part: {base, z0, z1, cons: [{k, segs, relax}], mtr: [{k, segs}], L2M, innerY: [y where its outline was cut into
   *  bands (those edges are inside the solid: no face)]} -> its patches, matrices and tests */
  function part(spec) {
    const P = {
      kind: 'solid',
      base: spec.base,
      z0: spec.z0,
      z1: spec.z1,
      cons: (spec.cons || []).slice(0, 4),
      mtr: (spec.mtr || []).slice(0, 2),
      L2M: spec.L2M || I4(),
      M: I4(),
      patches: [],
    };
    const pad = 0.5,
      b = bbox2(P.base),
      z0 = P.z0,
      z1 = P.z1,
      inner = (s) =>
        !s.k && (spec.innerY || []).some((y) => Math.abs(s.P[0][1] - y) < 1e-6 && Math.abs(s.P[1][1] - y) < 1e-6);
    // the outline run across the width
    for (const s of P.base) {
      if (inner(s)) continue;
      const A = row(s, (p) => [z0, p[0], p[1]]),
        B = row(s, (p) => [z1, p[0], p[1]]);
      P.patches.push(ruled(A, B, s.k ? 1 : 0, OWN.base, s.k ? plen(A) : 0));
    }
    // its two ends: the outline's box, cut to the outline in the fragment shader
    for (const z of [z0, z1]) {
      const A = row(
          {
            k: 0,
            P: [
              [b[0] - pad, b[1] - pad],
              [b[2] + pad, b[1] - pad],
            ],
          },
          (p) => [z, p[0], p[1]],
        ),
        B = row(
          {
            k: 0,
            P: [
              [b[0] - pad, b[3] + pad],
              [b[2] + pad, b[3] + pad],
            ],
          },
          (p) => [z, p[0], p[1]],
        );
      P.patches.push(ruled(A, B, 0, OWN.cap, 0));
    }
    // each view's cut: its outline in (z, a) run along the other way, as far as the board reaches that way (a Top
    // view's cut leaning with the faces it follows: lean)
    P.cons.forEach((c, ci) => {
      const o0 = (c.k === 1 ? b[0] : b[1]) - pad,
        o1 = (c.k === 1 ? b[2] : b[3]) + pad,
        sg = orient(c.segs),
        at = (o) => (p) => (c.k === 1 ? [p[0], o, p[1]] : [p[0], p[1], o]);
      for (const s of c.segs) {
        // (a relaxed end of the cut: no face there, the side view's outline is the board's edge)
        const q = s.P[s.P.length - 1],
          d = [q[0] - s.P[0][0], q[1] - s.P[0][1]],
          l = Math.hypot(d[0], d[1]) || 1,
          na = (sg * -d[0]) / l; // (the piece's outward normal, its a part)
        if (c.relax && ((c.relax[0] && na < -0.3) || (c.relax[1] && na > 0.3))) continue;
        const sh = c.k === 0 ? leaner(c) : null,
          A = row(sh ? sh(s, o0) : s, at(o0)),
          B = row(sh ? sh(s, o1) : s, at(o1));
        P.patches.push(ruled(A, B, s.k ? 1 : 0, OWN.cons + ci, s.k ? plen(A) : 0));
      }
    });
    // the model frame's cuts (the Top view's outline on a board turned to its slope), run up and down as far as it reaches
    if (P.mtr.length) {
      const ys = [
        [b[0], b[1]],
        [b[2], b[1]],
        [b[2], b[3]],
        [b[0], b[3]],
      ].map(([x, y]) => ap(P.L2M, [z0, x, y])[2]);
      const y0 = Math.min(...ys) - pad,
        y1 = Math.max(...ys) + pad;
      P.mtr.forEach((c, ci) => {
        const sh = leaner(c);
        for (const s of c.segs) {
          const A = row(sh ? sh(s, y0) : s, (p) => [p[0], p[1], y0]),
            B = row(sh ? sh(s, y1) : s, (p) => [p[0], p[1], y1]);
          const pt = ruled(A, B, s.k ? 1 : 0, OWN.mtr + ci, s.k ? plen(A) : 0);
          pt.model = true;
          P.patches.push(pt);
        }
      });
    }
    return P;
  }
  /** a Top view's cut that leans with the faces it follows (c.lean = [s_lo, y_lo, s_hi, y_hi]: its low bound moved by
   *  s_lo (y - y_lo) at height y, its high one by s_hi (y - y_hi)) -> (piece, y) -> the piece moved so at y; or null.
   *  A piece on one side moves whole (an arc stays an arc); a straight one across both sides (an end) by each end */
  function leaner(c) {
    const L = c.lean;
    if (!L || (!L[0] && !L[2])) return null;
    let alo = Infinity,
      ahi = -Infinity;
    for (const s of c.segs)
      for (const p of s.P) {
        alo = Math.min(alo, p[1]);
        ahi = Math.max(ahi, p[1]);
      }
    const mid = (alo + ahi) / 2,
      by = (a, y) => (a < mid ? L[0] * (y - L[1]) : L[2] * (y - L[3]));
    return (s, y) => {
      if (s.k) {
        const m = by((s.P[0][1] + s.P[2][1]) / 2, y);
        return { ...s, P: s.P.map((p) => [p[0], p[1] + m]) };
      }
      return { ...s, P: s.P.map((p) => [p[0], p[1] + by(p[1], y)]) };
    };
  }
  /** a part of patches drawn as they are (model frame): [{C: 9 x [x, y, z, w] (cartesian, with weights), g}] */
  function skin(list) {
    return {
      kind: 'skin',
      base: [],
      cons: [],
      mtr: [],
      L2M: I4(),
      M: I4(),
      patches: list.map((p) => {
        const C = new Float32Array(36);
        p.C.forEach((q, i) => {
          C[i * 4] = q[0] * q[3];
          C[i * 4 + 1] = q[1] * q[3];
          C[i * 4 + 2] = q[2] * q[3];
          C[i * 4 + 3] = q[3];
        });
        const cart = p.C.map((q) => [q[0], q[1], q[2]]),
          L = (a, b) => Math.hypot(cart[a][0] - cart[b][0], cart[a][1] - cart[b][1], cart[a][2] - cart[b][2]);
        return {
          C,
          g: p.g == null ? 2 : p.g,
          own: OWN.skin,
          len: Math.max(L(0, 1) + L(1, 2), L(0, 3) + L(3, 6), L(6, 7) + L(7, 8), L(2, 5) + L(5, 8)),
          model: true,
        };
      }),
    };
  }
  /** a copy of a part, for a mesh copied before it is moved */
  const copy = (p) => ({ ...p, M: new Float64Array(p.M) });
  /** move a mesh's parts as its points were moved by f (an affine map, [X, x, y] -> [X, x, y]); false when f is not
   *  affine (the parts are then dropped: the mesh's triangles are drawn instead) */
  function xform(mesh, f, at) {
    if (!mesh.parts || !mesh.parts.length) return true;
    const A = affineOf(f, at);
    if (!A) {
      mesh.parts = null;
      return false;
    }
    mesh.parts = mesh.parts.map((p) => ({ ...p, M: mul4(A, p.M) }));
    return true;
  }

  // ---------------------------------------------------------------- GPU
  const MAXSEG = 96; // (pieces per outline the shader walks; more and the part is drawn as triangles)
  const VS = `
precision highp float;
attribute vec2 aUV;
attribute vec4 aC0; attribute vec4 aC1; attribute vec4 aC2; attribute vec4 aC3; attribute vec4 aC4;
attribute vec4 aC5; attribute vec4 aC6; attribute vec4 aC7; attribute vec4 aC8; attribute vec4 aMeta;
uniform mat4 uMVP; uniform mat4 uView; uniform mat4 uM; uniform mat4 uL2M; uniform mat4 uM2L;
varying vec3 vL; varying vec3 vMd; varying vec3 vN; varying float vZ; varying float vOwn;
vec3 Bz(float t) { float s = 1.0 - t; return vec3(s * s, 2.0 * s * t, t * t); }
vec3 dBz(float t) { return vec3(-2.0 * (1.0 - t), 2.0 - 4.0 * t, 2.0 * t); }
void ev(vec2 uv, out vec3 P, out vec3 N) {
  vec3 bu = Bz(uv.x); vec3 bv = Bz(uv.y); vec3 du = dBz(uv.x); vec3 dv = dBz(uv.y);
  vec4 r0 = bu.x * aC0 + bu.y * aC1 + bu.z * aC2; vec4 r1 = bu.x * aC3 + bu.y * aC4 + bu.z * aC5; vec4 r2 = bu.x * aC6 + bu.y * aC7 + bu.z * aC8;
  vec4 d0 = du.x * aC0 + du.y * aC1 + du.z * aC2; vec4 d1 = du.x * aC3 + du.y * aC4 + du.z * aC5; vec4 d2 = du.x * aC6 + du.y * aC7 + du.z * aC8;
  vec4 H = bv.x * r0 + bv.y * r1 + bv.z * r2;
  vec4 Hu = bv.x * d0 + bv.y * d1 + bv.z * d2;
  vec4 Hv = dv.x * r0 + dv.y * r1 + dv.z * r2;
  P = H.xyz / H.w;
  vec3 Su = (Hu.xyz - P * Hu.w) / H.w; vec3 Sv = (Hv.xyz - P * Hv.w) / H.w;
  N = cross(Su, Sv);
}
void main() {
  vec3 P; vec3 N; ev(aUV, P, N);
  if (dot(N, N) < 1e-14 * (1.0 + dot(P, P))) { vec3 P2; ev(mix(aUV, vec2(0.5), 0.003), P2, N); }
  vec3 Pm; vec3 Pl; vec3 Nm;
  if (aMeta.x < 0.5) { Pl = P; Pm = (uL2M * vec4(P, 1.0)).xyz; Nm = mat3(uL2M) * N; }
  else { Pm = P; Pl = (uM2L * vec4(P, 1.0)).xyz; Nm = N; }
  vec4 W = uM * vec4(Pm, 1.0);
  vL = Pl; vMd = Pm; vOwn = aMeta.y;
  vN = normalize(mat3(uView) * (mat3(uM) * Nm) + vec3(1e-20));
  vZ = -(uView * W).z;
  gl_Position = uMVP * W;
}`;
  const FS = `
precision highp float;
uniform sampler2D uSeg; uniform vec2 uSegSz;
uniform vec4 uBase; uniform vec4 uCons[4]; uniform vec4 uMtr[2]; uniform vec4 uConsL[4]; uniform vec4 uMtrL[2];
uniform vec4 uZone[32]; uniform float uNZ;
uniform vec4 uCol; uniform float uLit; uniform float uCut; uniform float uFar; uniform float uMode; uniform float uId;
varying vec3 vL; varying vec3 vMd; varying vec3 vN; varying float vZ; varying float vOwn;
const float EPS = 0.02;
vec4 tex(float j) { return texture2D(uSeg, vec2((mod(j, uSegSz.x) + 0.5) / uSegSz.x, (floor(j / uSegSz.x) + 0.5) / uSegSz.y)); }
// a NURBS arc's point at t (P0, P1 weighted w, P2)
vec2 arcAt(vec2 P0, vec2 P1, vec2 P2, float w, float t) {
  float s = 1.0 - t; vec3 b = vec3(s * s, 2.0 * s * t * w, t * t);
  return (b.x * P0 + b.y * P1 + b.z * P2) / (b.x + b.y + b.z);
}
// is p inside the outline (pieces st .. st + n): crossings of the ray to +x, each arc split where it turns back in y
bool inside(float st, float n, vec2 p) {
  bool c = false;
  for (int i = 0; i < ${MAXSEG}; i++) {
    if (float(i) >= n) break;
    vec4 a = tex(2.0 * (st + float(i))); vec4 b = tex(2.0 * (st + float(i)) + 1.0);
    vec2 P0 = a.xy; vec2 P1 = a.zw; vec2 P2 = b.xy; float w = b.z;
    if (b.w < 0.5) {
      if ((P0.y > p.y) != (P2.y > p.y)) { float x = P0.x + (p.y - P0.y) * (P2.x - P0.x) / (P2.y - P0.y); if (x > p.x) c = !c; }
    } else {
      float a0 = P0.y - p.y; float a1 = w * (P1.y - p.y); float a2 = P2.y - p.y;
      float A = a0 - 2.0 * a1 + a2; float B = 2.0 * (a1 - a0);
      float tm = abs(A) > 1e-12 ? clamp(-B / (2.0 * A), 0.0, 1.0) : 1.0;
      for (int h = 0; h < 2; h++) {
        float ta = h == 0 ? 0.0 : tm; float tb = h == 0 ? tm : 1.0;
        if (tb - ta < 1e-7) continue;
        float ya = arcAt(P0, P1, P2, w, ta).y; float yb = arcAt(P0, P1, P2, w, tb).y;
        if ((ya > p.y) == (yb > p.y)) continue;
        float lo = ta; float hi = tb; bool up = yb > ya;
        for (int k = 0; k < 26; k++) { float m = 0.5 * (lo + hi); float ym = arcAt(P0, P1, P2, w, m).y; if ((ym > p.y) == up) hi = m; else lo = m; }
        if (arcAt(P0, P1, P2, w, 0.5 * (lo + hi)).x > p.x) c = !c;
      }
    }
  }
  return c;
}
// the outline (pieces in (z, a)) across z: its lowest and highest a there (as the board builder's sliceAt)
vec2 slice(float st, float n, float z) {
  float lo = 1e9; float hi = -1e9;
  for (int i = 0; i < ${MAXSEG}; i++) {
    if (float(i) >= n) break;
    vec4 a = tex(2.0 * (st + float(i))); vec4 b = tex(2.0 * (st + float(i)) + 1.0);
    vec2 P0 = a.xy; vec2 P1 = a.zw; vec2 P2 = b.xy; float w = b.z;
    if (b.w < 0.5) {
      if (z < min(P0.x, P2.x) - 1e-4 || z > max(P0.x, P2.x) + 1e-4) continue;
      if (abs(P2.x - P0.x) < 1e-9) { lo = min(lo, min(P0.y, P2.y)); hi = max(hi, max(P0.y, P2.y)); }
      else { float y = P0.y + (P2.y - P0.y) * (z - P0.x) / (P2.x - P0.x); lo = min(lo, y); hi = max(hi, y); }
    } else {
      float a0 = P0.x - z; float a1 = w * (P1.x - z); float a2 = P2.x - z;
      float A = a0 - 2.0 * a1 + a2; float B = 2.0 * (a1 - a0);
      float tm = abs(A) > 1e-12 ? clamp(-B / (2.0 * A), 0.0, 1.0) : 1.0;
      for (int h = 0; h < 2; h++) {
        float ta = h == 0 ? 0.0 : tm; float tb = h == 0 ? tm : 1.0;
        if (tb - ta < 1e-7) continue;
        vec2 qa = arcAt(P0, P1, P2, w, ta); vec2 qb = arcAt(P0, P1, P2, w, tb);
        if (z < min(qa.x, qb.x) - 1e-4 || z > max(qa.x, qb.x) + 1e-4) continue;
        float l = ta; float r = tb; bool up = qb.x > qa.x;
        for (int k = 0; k < 26; k++) { float m = 0.5 * (l + r); float xm = arcAt(P0, P1, P2, w, m).x; if ((xm > z) == up) r = m; else l = m; }
        float y = arcAt(P0, P1, P2, w, 0.5 * (l + r)).y; lo = min(lo, y); hi = max(hi, y);
      }
    }
  }
  return vec2(lo, hi);
}
float shrinkF(float q, float p) { return q <= 0.0 ? 0.0 : (q >= p ? p : p - sqrt(p * p - q * q)); }
void main() {
  if (vZ < uCut || vZ > uFar) discard;
  float own = vOwn;
  if (own < 19.5) {
    // the outline across the width
    if (abs(own - 1.0) > 0.5 && (vL.x < uBase.z - EPS || vL.x > uBase.w + EPS)) discard;
    if (abs(own) > 0.5 && uBase.y > 0.5 && !inside(uBase.x, uBase.y, vL.yz)) discard;
    // the views' cuts
    for (int i = 0; i < 4; i++) {
      vec4 c = uCons[i];
      if (c.y < 0.5) continue;
      if (abs(own - (2.0 + float(i))) < 0.5) continue;
      vec2 r = slice(c.x, c.y, vL.x);
      float a = c.z < 0.5 ? vL.y : vL.z;
      bool rl = mod(c.w, 2.0) > 0.5; bool rh = c.w > 1.5;
      if (r.x > r.y) discard;
      // (a Top view's cut leaning with its faces: each bound moved for the height)
      vec4 ln = uConsL[i];
      if (c.z < 0.5) r += vec2(ln.x * (vL.z - ln.y), ln.z * (vL.z - ln.w));
      if (!rl && a < r.x - EPS) discard;
      if (!rh && a > r.y + EPS) discard;
    }
    for (int i = 0; i < 2; i++) {
      vec4 c = uMtr[i];
      if (c.y < 0.5) continue;
      if (abs(own - (10.0 + float(i))) < 0.5) continue;
      vec2 r = slice(c.x, c.y, vMd.x);
      float a = c.z < 0.5 ? vMd.y : vMd.z;
      if (r.x > r.y) discard;
      vec4 ln = uMtrL[i];
      if (c.z < 0.5) r += vec2(ln.x * (vMd.z - ln.y), ln.z * (vMd.z - ln.w));
      if (a < r.x - EPS || a > r.y + EPS) discard;
    }
    // the cabinet's rounded corners: outside the round-over's shape near them, nothing
    for (int i = 0; i < 8; i++) {
      if (float(i) >= uNZ) break;
      vec4 z0 = uZone[i * 4]; vec4 z1 = uZone[i * 4 + 1]; vec4 z2 = uZone[i * 4 + 2]; vec4 z3 = uZone[i * 4 + 3];
      // z0: C.xy, r, p; z1: n1, n2; z2: u1, u2; z3: nz, Xe, L
      float q = (vMd.x - z3.y) * z3.x;
      vec2 w = vMd.yz - z0.xy;
      if (q <= 1e-4 || dot(w, z2.xy) <= -z3.z || -dot(w, z2.zw) <= -z3.z) continue;
      float m = min(z0.z - dot(w, z1.xy), z0.z - dot(w, z1.zw));
      if (dot(w, z2.xy) >= 0.0 && -dot(w, z2.zw) >= 0.0) m = min(m, z0.z - length(w));
      if (m - shrinkF(q, z0.w) < -EPS) discard;
    }
  }
  vec3 n = normalize(vN);
  if (abs(uMode - 1.0) < 0.5) {
    // (the edges' pass: the normal facing the camera, and which object)
    if (n.z < 0.0) n = -n;
    gl_FragColor = vec4(n * 0.5 + 0.5, uId / 255.0);
    return;
  }
  float d = abs(n.z);
  vec3 col = uCol.rgb;
  if (uMode > 1.5) {
    // (debugging: each kind of face its own colour: the outline's grey, its ends blue, the views' cuts green, the
    // model's cuts yellow, a corner's skin red)
    col = own < 0.5 ? vec3(0.7) : own < 1.5 ? vec3(0.3, 0.5, 1.0) : own < 9.5 ? vec3(0.3, 0.9, 0.3) : own < 19.5 ? vec3(1.0, 0.9, 0.2) : vec3(1.0, 0.3, 0.3);
  }
  gl_FragColor = vec4(col * mix(1.0, 0.45 + 0.55 * d, uLit), uCol.a);
}`;
  // the edges: a line where the surface turns sharply (the normals either side more than ~35 degrees apart: a crease,
  // drawn once, on its left / lower side), where it is in front of something further off (its outline against what
  // is behind it), and against the background; not where two boards meet in one smooth surface. In each object's
  // edge colour
  const EVS =
      'attribute vec2 aP; varying vec2 vUv; void main() { vUv = aP * 0.5 + 0.5; gl_Position = vec4(aP, 0.0, 1.0); }',
    EFS = `
precision highp float;
varying vec2 vUv; uniform sampler2D uNI; uniform sampler2D uDp; uniform sampler2D uEC; uniform vec2 uPx; uniform vec3 uNF;
float lin(float d) {
  float n = uNF.x; float f = uNF.y; float z = d * 2.0 - 1.0;
  return uNF.z > 0.5 ? 0.5 * (z * (f - n) + f + n) : 2.0 * n * f / (f + n - z * (f - n));
}
void main() {
  vec4 c = texture2D(uNI, vUv);
  float id = floor(c.a * 255.0 + 0.5);
  if (id < 0.5 || id > 254.5) discard;
  vec3 n = c.rgb * 2.0 - 1.0;
  float zc = lin(texture2D(uDp, vUv).r);
  float e = 0.0;
  for (int i = 0; i < 4; i++) {
    vec2 o = i == 0 ? vec2(1.0, 0.0) : i == 1 ? vec2(-1.0, 0.0) : i == 2 ? vec2(0.0, 1.0) : vec2(0.0, -1.0);
    vec4 q = texture2D(uNI, vUv + o * uPx);
    float qi = floor(q.a * 255.0 + 0.5);
    if (qi < 0.5) { e = 1.0; continue; }
    float zq = lin(texture2D(uDp, vUv + o * uPx).r);
    if (zq > zc * 1.006 + 0.3) { e = 1.0; continue; }
    if (i != 0 && i != 2) continue;
    if (abs(zq - zc) < zc * 0.006 + 0.3 && dot(n, q.rgb * 2.0 - 1.0) < 0.82) e = 1.0;
  }
  if (e < 0.5) discard;
  gl_FragColor = vec4(texture2D(uEC, vec2((id + 0.5) / 256.0, 0.5)).rgb, 1.0);
}`;

  function gpu(gl) {
    const inst = gl.getExtension('ANGLE_instanced_arrays'),
      ftex = gl.getExtension('OES_texture_float'),
      dtex = gl.getExtension('WEBGL_depth_texture');
    if (!inst || !ftex || !dtex || gl.getParameter(gl.MAX_VERTEX_ATTRIBS) < 11) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const link = (vs, fs) => {
      const p = gl.createProgram();
      gl.attachShader(p, sh(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, sh(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
      return p;
    };
    let prog, eprog;
    try {
      prog = link(VS, FS);
      eprog = link(EVS, EFS);
    } catch (e) {
      console.warn('NURBS shaders', e);
      return null;
    }
    const A = {};
    for (const n of ['aUV', 'aC0', 'aC1', 'aC2', 'aC3', 'aC4', 'aC5', 'aC6', 'aC7', 'aC8', 'aMeta'])
      A[n] = gl.getAttribLocation(prog, n);
    const U = {};
    for (const n of [
      'uMVP',
      'uView',
      'uM',
      'uL2M',
      'uM2L',
      'uSeg',
      'uSegSz',
      'uBase',
      'uCons',
      'uMtr',
      'uConsL',
      'uMtrL',
      'uZone',
      'uNZ',
      'uCol',
      'uLit',
      'uCut',
      'uFar',
      'uMode',
      'uId',
    ])
      U[n] = gl.getUniformLocation(prog, n);
    // the (u, v) grids, n x m steps, kept per size
    const grids = new Map();
    const grid = (n, m) => {
      const k = n + 'x' + m;
      let g = grids.get(k);
      if (g) return g;
      const uv = [],
        ix = [];
      for (let j = 0; j <= m; j++) for (let i = 0; i <= n; i++) uv.push(i / n, j / m);
      for (let j = 0; j < m; j++)
        for (let i = 0; i < n; i++) {
          const a = j * (n + 1) + i,
            b = a + 1,
            c = a + n + 2,
            d = a + n + 1;
          ix.push(a, b, c, a, c, d);
        }
      g = { vb: gl.createBuffer(), ib: gl.createBuffer(), n: ix.length };
      gl.bindBuffer(gl.ARRAY_BUFFER, g.vb);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(uv), gl.STATIC_DRAW);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(ix), gl.STATIC_DRAW);
      grids.set(k, g);
      return g;
    };
    const f32 = (m) => new Float32Array(m);
    /** an object's parts onto the GPU: {parts: [{u: uniforms, groups: [{buf, count, g, len}]}], tex, box} or null (more
     *  than the shader takes: drawn as triangles) */
    function upload(parts, zones) {
      const texels = [],
        up = [];
      const put = (segs) => {
        const st = texels.length / 8;
        for (const s of segs) {
          const P = s.k ? s.P : [s.P[0], s.P[0], s.P[1]];
          texels.push(P[0][0], P[0][1], P[1][0], P[1][1], P[2][0], P[2][1], s.k ? s.w : 1, s.k ? 1 : 0);
        }
        return [st, segs.length];
      };
      let box = null;
      for (const p of parts) {
        if (
          p.base.length > MAXSEG ||
          p.cons.some((c) => c.segs.length > MAXSEG) ||
          p.mtr.some((c) => c.segs.length > MAXSEG)
        )
          return null;
        const b = put(p.base),
          cons = new Float32Array(16),
          mtr = new Float32Array(8),
          consL = new Float32Array(16),
          mtrL = new Float32Array(8);
        p.cons.forEach((c, i) => {
          const [st, n] = put(c.segs);
          cons.set([st, n, c.k, (c.relax && c.relax[0] ? 1 : 0) + (c.relax && c.relax[1] ? 2 : 0)], i * 4);
          if (c.lean) consL.set(c.lean, i * 4);
        });
        p.mtr.forEach((c, i) => {
          const [st, n] = put(c.segs);
          mtr.set([st, n, c.k, 0], i * 4);
          if (c.lean) mtrL.set(c.lean, i * 4);
        });
        const groups = [];
        for (const g of [0, 1, 2]) {
          const list = p.patches.filter((q) => q.g === g);
          if (!list.length) continue;
          const data = new Float32Array(list.length * 40);
          list.forEach((q, i) => {
            data.set(q.C, i * 40);
            data.set([q.model ? 1 : 0, q.own, 0, 0], i * 40 + 36);
          });
          const buf = gl.createBuffer();
          gl.bindBuffer(gl.ARRAY_BUFFER, buf);
          gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
          groups.push({ buf, count: list.length, g, len: Math.max(0, ...list.map((q) => q.len || 0)) });
        }
        // (its box in the world, from its control points: the surface lies inside them)
        const M = p.M,
          L2M = p.L2M;
        for (const q of p.patches)
          for (let i = 0; i < 9; i++) {
            const w = q.C[i * 4 + 3] || 1;
            let v = [q.C[i * 4] / w, q.C[i * 4 + 1] / w, q.C[i * 4 + 2] / w];
            v = ap(M, q.model ? v : ap(L2M, v));
            if (!box) box = [...v, ...v];
            for (let k = 0; k < 3; k++) {
              box[k] = Math.min(box[k], v[k]);
              box[k + 3] = Math.max(box[k + 3], v[k]);
            }
          }
        up.push({
          base: [b[0], b[1], p.z0 == null ? -1e9 : p.z0, p.z1 == null ? 1e9 : p.z1],
          cons,
          mtr,
          consL,
          mtrL,
          M: f32(M),
          L2M: f32(L2M),
          M2L: f32(inv4(L2M)),
          groups,
          skin: p.kind === 'skin',
        });
      }
      // the pieces as a float texture, two texels each
      const W = 512,
        nt = Math.max(1, texels.length / 4),
        H = Math.max(1, Math.ceil(nt / W)),
        data = new Float32Array(W * H * 4);
      data.set(texels);
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, W, H, 0, gl.RGBA, gl.FLOAT, data);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      const zs = new Float32Array(128);
      (zones || [])
        .slice(0, 8)
        .forEach((K, i) =>
          zs.set(
            [
              K.C[0],
              K.C[1],
              K.r,
              K.p,
              K.n1[0],
              K.n1[1],
              K.n2[0],
              K.n2[1],
              K.u1[0],
              K.u1[1],
              K.u2[0],
              K.u2[1],
              K.nz,
              K.Xe,
              K.L,
              0,
            ],
            i * 16,
          ),
        );
      return { parts: up, tex, size: [W, H], zones: zs, nz: Math.min(8, (zones || []).length), box };
    }
    function free(o) {
      if (!o) return;
      gl.deleteTexture(o.tex);
      for (const p of o.parts) for (const g of p.groups) gl.deleteBuffer(g.buf);
    }
    const CN = ['aC0', 'aC1', 'aC2', 'aC3', 'aC4', 'aC5', 'aC6', 'aC7', 'aC8', 'aMeta'];
    /** draw an object's parts. v: {mvp, view, ppm (pixels per mm where it is)}, s: {col [r, g, b], a, lit, cut, far,
     *  mode (0 shaded, 1 the edges' normals and id), id} */
    function draw(o, v, s) {
      gl.useProgram(prog);
      gl.uniformMatrix4fv(U.uMVP, false, v.mvp);
      gl.uniformMatrix4fv(U.uView, false, v.view);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, o.tex);
      gl.uniform1i(U.uSeg, 0);
      gl.uniform2f(U.uSegSz, o.size[0], o.size[1]);
      gl.uniform4fv(U.uZone, o.zones);
      gl.uniform1f(U.uNZ, o.nz);
      gl.uniform4f(U.uCol, s.col[0], s.col[1], s.col[2], s.a);
      gl.uniform1f(U.uLit, s.lit == null ? 1 : s.lit);
      gl.uniform1f(U.uCut, s.cut == null ? -1e9 : s.cut);
      gl.uniform1f(U.uFar, s.far == null ? 1e9 : s.far);
      gl.uniform1f(U.uMode, s.mode || (root.__nurbsDebug ? 2 : 0)); // (window.__nurbsDebug: faces by kind)
      gl.uniform1f(U.uId, s.id || 0);
      for (const p of o.parts) {
        gl.uniformMatrix4fv(U.uM, false, p.M);
        gl.uniformMatrix4fv(U.uL2M, false, p.L2M);
        gl.uniformMatrix4fv(U.uM2L, false, p.M2L);
        gl.uniform4fv(U.uBase, p.skin ? [0, 0, -1e9, 1e9] : p.base);
        gl.uniform4fv(U.uCons, p.cons);
        gl.uniform4fv(U.uMtr, p.mtr);
        gl.uniform4fv(U.uConsL, p.consL);
        gl.uniform4fv(U.uMtrL, p.mtrL);
        for (const g of p.groups) {
          // (steps along a curve: about one per 3 pixels it spans, in powers of two, 2 to 64)
          const n = g.g
              ? Math.min(64, Math.max(2, 1 << Math.ceil(Math.log2(Math.max(1, (g.len * (v.ppm || 1)) / 3)))))
              : 1,
            G = grid(n, g.g === 2 ? n : 1);
          gl.bindBuffer(gl.ARRAY_BUFFER, G.vb);
          gl.enableVertexAttribArray(A.aUV);
          gl.vertexAttribPointer(A.aUV, 2, gl.FLOAT, false, 8, 0);
          inst.vertexAttribDivisorANGLE(A.aUV, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, g.buf);
          CN.forEach((nm, i) => {
            gl.enableVertexAttribArray(A[nm]);
            gl.vertexAttribPointer(A[nm], 4, gl.FLOAT, false, 160, i * 16);
            inst.vertexAttribDivisorANGLE(A[nm], 1);
          });
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, G.ib);
          inst.drawElementsInstancedANGLE(gl.TRIANGLES, G.n, gl.UNSIGNED_SHORT, 0, g.count);
        }
      }
      // (the other program's attributes as it left them: not per instance, not on)
      for (const nm of CN) {
        inst.vertexAttribDivisorANGLE(A[nm], 0);
        gl.disableVertexAttribArray(A[nm]);
      }
      gl.disableVertexAttribArray(A.aUV);
    }
    // ---- the edges' pass: the parts' normals and ids drawn off screen, then a line where they change
    let fb = null,
      ftx = null,
      fdp = null,
      fw = 0,
      fh = 0,
      quad = null,
      ectex = null;
    function edgesBegin(w, h) {
      if (!fb || fw !== w || fh !== h) {
        if (fb) {
          gl.deleteFramebuffer(fb);
          gl.deleteTexture(ftx);
          gl.deleteTexture(fdp);
        }
        fw = w;
        fh = h;
        ftx = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, ftx);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
          [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        // (the depth as a texture too: where one surface is in front of another)
        fdp = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, fdp);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT, w, h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
        for (const [k, v] of [
          [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
          [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
          [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
          [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
        ])
          gl.texParameteri(gl.TEXTURE_2D, k, v);
        fb = gl.createFramebuffer();
        gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, ftx, 0);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, fdp, 0);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
      gl.viewport(0, 0, w, h);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.disable(gl.BLEND);
    }
    /** the lines over the picture: cols[id] = [r, g, b] (ids 1..254); nf: [near, far, ortho] of the projection */
    function edgesEnd(w, h, cols, px, nf) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.viewport(0, 0, w, h);
      if (!quad) {
        quad = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, quad);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
        ectex = gl.createTexture();
      }
      const ec = new Uint8Array(256 * 4);
      cols.forEach((c, i) => c && ec.set([c[0] * 255, c[1] * 255, c[2] * 255, 255], i * 4));
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, ectex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, ec);
      for (const [k, v] of [
        [gl.TEXTURE_MIN_FILTER, gl.NEAREST],
        [gl.TEXTURE_MAG_FILTER, gl.NEAREST],
        [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE],
        [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE],
      ])
        gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, fdp);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, ftx);
      gl.useProgram(eprog);
      const aP = gl.getAttribLocation(eprog, 'aP');
      gl.bindBuffer(gl.ARRAY_BUFFER, quad);
      gl.enableVertexAttribArray(aP);
      gl.vertexAttribPointer(aP, 2, gl.FLOAT, false, 8, 0);
      gl.uniform1i(gl.getUniformLocation(eprog, 'uNI'), 0);
      gl.uniform1i(gl.getUniformLocation(eprog, 'uEC'), 1);
      gl.uniform1i(gl.getUniformLocation(eprog, 'uDp'), 2);
      gl.uniform2f(gl.getUniformLocation(eprog, 'uPx'), (px || 1) / w, (px || 1) / h);
      gl.uniform3f(gl.getUniformLocation(eprog, 'uNF'), nf ? nf[0] : 1, nf ? nf[1] : 1e5, nf && nf[2] ? 1 : 0);
      gl.disable(gl.DEPTH_TEST);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      gl.disableVertexAttribArray(aP);
      gl.enable(gl.DEPTH_TEST);
      // (the depth texture off its unit: the pass that draws into it next must not read it)
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_2D, null);
      gl.activeTexture(gl.TEXTURE0);
    }
    return { upload, free, draw, edgesBegin, edgesEnd };
  }

  root.Horn3D = root.Horn3D || {};
  root.Horn3D.Nurbs = { part, skin, copy, xform, affineOf, gpu, mul4, inv4, I4, apply: ap, MAXSEG };
})(typeof window !== 'undefined' ? window : globalThis);
