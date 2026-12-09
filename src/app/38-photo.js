// src/app/38-photo.js: the Photo display of a 3-D view in System mode: the scene path traced on the GPU (WebGPU
// compute), on a plain white background over a white floor that only shows the shadows, lit as a white studio (studio():
// overhead and key softboxes, so round-overs shade). Each solid (view3d.js's objects) gets its own BVH, in its own frame, kept while its triangles are the same;
// a BVH over the solids places them (their o.model: the physics moves the cabinets without rebuilding them). The
// picture refines, one sample per pixel a frame, until PH_MAX, and starts again when the camera or the scene changes.
// Shown on a canvas over the viewport's own (the pointer goes through to it, so orbiting works as ever).

var PHD = null, // the GPU device and pipelines (false: no WebGPU)
  phAsk = null,
  phRaf = 0,
  phBlasMemo = new WeakMap(); // a solid's triangles → its BVH
const PH_MAX = 1024;
// what everything is made of: [linear albedo, roughness, metal, kind (1 birch: its plies on the edges, a grain on the
// faces; 2 MDF: its edges darker and rougher)]; a painted board is its paint's colour, satin
const PH_MAT = {
  birch: [[0.72, 0.56, 0.34], 0.55, 0, 1], // (sanded Baltic birch, #dcc39a)
  mdf: [[0.42, 0.27, 0.15], 0.6, 0, 2], // (bare MDF, #ad8c6a)
  frame: [[0.03, 0.03, 0.032], 0.35, 0], // (a black powder-coated basket and magnet)
  cone: [[0.02, 0.02, 0.022], 0.75, 0], // (paper)
  horn: [[0.03, 0.03, 0.033], 0.45, 0], // (moulded plastic)
  metal: [[0.62, 0.63, 0.65], 0.3, 1], // (an aluminium phase plug)
};

function photoOn(v) {
  return appMode() === 'system' && !!(UI.photo3d || {})[v.id] && shownVps().includes(v.id) && is3d(v) && !!v.v3;
}
function togglePhoto(id) {
  UI.photo3d = { ...(UI.photo3d || {}), [id]: !(UI.photo3d || {})[id] };
  saveUI();
  photoKick();
}
function photoKick() {
  if (!phRaf) phRaf = requestAnimationFrame(photoTick);
}
function photoTick() {
  phRaf = 0;
  let any = false;
  for (const v of ALL_VPS) {
    const on = photoOn(v) && PHD !== false;
    if (v.ph) v.ph.cv.hidden = !on;
    if (!on) continue;
    any = true;
    if (!PHD) phDevice();
    else
      try {
        phFrame(v);
      } catch (e) {
        console.warn('photo view', e);
      }
  }
  if (any) phRaf = requestAnimationFrame(photoTick);
}
function phDevice() {
  if (phAsk) return;
  phAsk = (async () => {
    try {
      if (!navigator.gpu) throw new Error('no WebGPU');
      const ad = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' });
      if (!ad) throw new Error('no GPU adapter');
      const dev = await ad.requestDevice({
        requiredLimits: {
          maxStorageBufferBindingSize: ad.limits.maxStorageBufferBindingSize,
          maxBufferSize: ad.limits.maxBufferSize,
        },
      });
      dev.lost.then(() => {
        PHD = null;
        phAsk = null;
      });
      const fmt = navigator.gpu.getPreferredCanvasFormat(),
        trace = dev.createComputePipeline({
          layout: 'auto',
          compute: { module: dev.createShaderModule({ code: PH_WGSL }), entryPoint: 'main' },
        }),
        sm = dev.createShaderModule({ code: PH_SHOW }),
        show = dev.createRenderPipeline({
          layout: 'auto',
          vertex: { module: sm, entryPoint: 'vs' },
          fragment: { module: sm, entryPoint: 'fs', targets: [{ format: fmt }] },
          primitive: { topology: 'triangle-list' },
        });
      PHD = { dev, fmt, trace, show };
    } catch (e) {
      console.warn('photo view', e);
      PHD = false;
      flash('Photo needs WebGPU (Chrome or Edge).');
    }
  })();
}

/** a bounding volume hierarchy over n boxes (bmin, bmax: 3 per box), binned SAH, leaves of up to leafMax:
 *  { F: 8 floats a node (min xyz, a, max xyz, n; a and n as u32: a leaf's first item and count, else n 0 and a its
 *  first child, the second next to it), order: the items in leaf order, count: nodes } */
function phBvh(n, bmin, bmax, leafMax) {
  const order = new Uint32Array(n),
    cen = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    order[i] = i;
    for (let k = 0; k < 3; k++) cen[i * 3 + k] = (bmin[i * 3 + k] + bmax[i * 3 + k]) / 2;
  }
  const F = new Float32Array(Math.max(1, 2 * n) * 8),
    U = new Uint32Array(F.buffer),
    NB = 12,
    bc = new Uint32Array(NB),
    bb = new Float32Array(NB * 6),
    area = (b, o) => {
      const x = b[o + 3] - b[o],
        y = b[o + 4] - b[o + 1],
        z = b[o + 5] - b[o + 2];
      return x < 0 ? 0 : x * y + y * z + z * x;
    },
    grow = (b, o, i) => {
      for (let k = 0; k < 3; k++) {
        if (bmin[i * 3 + k] < b[o + k]) b[o + k] = bmin[i * 3 + k];
        if (bmax[i * 3 + k] > b[o + 3 + k]) b[o + 3 + k] = bmax[i * 3 + k];
      }
    },
    acc = new Float32Array(6);
  let used = 1;
  const stack = [[0, 0, n]];
  while (stack.length) {
    const [ni, s, c] = stack.pop(),
      nb = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30],
      cb = [1e30, 1e30, 1e30, -1e30, -1e30, -1e30];
    for (let j = s; j < s + c; j++) {
      const i = order[j];
      grow(nb, 0, i);
      for (let k = 0; k < 3; k++) {
        const v = cen[i * 3 + k];
        if (v < cb[k]) cb[k] = v;
        if (v > cb[3 + k]) cb[3 + k] = v;
      }
    }
    for (let k = 0; k < 3; k++) {
      F[ni * 8 + k] = nb[k];
      F[ni * 8 + 4 + k] = nb[3 + k];
    }
    const leaf = () => {
      U[ni * 8 + 3] = s;
      U[ni * 8 + 7] = c;
    };
    if (c <= leafMax) {
      leaf();
      continue;
    }
    // the cheapest split: over each axis, NB bins of the centres, a cut between two bins
    let best = Infinity,
      bAx = -1,
      bCut = 0;
    for (let ax = 0; ax < 3; ax++) {
      const lo = cb[ax],
        ext = cb[3 + ax] - lo;
      if (ext < 1e-9) continue;
      bc.fill(0);
      for (let b = 0; b < NB; b++) bb.set([1e30, 1e30, 1e30, -1e30, -1e30, -1e30], b * 6);
      for (let j = s; j < s + c; j++) {
        const i = order[j],
          b = Math.min(NB - 1, ((cen[i * 3 + ax] - lo) / ext) * NB) | 0;
        bc[b]++;
        grow(bb, b * 6, i);
      }
      const rA = new Float32Array(NB),
        rN = new Uint32Array(NB);
      acc.set([1e30, 1e30, 1e30, -1e30, -1e30, -1e30]);
      let cnt = 0;
      for (let b = NB - 1; b > 0; b--) {
        cnt += bc[b];
        for (let k = 0; k < 3; k++) {
          acc[k] = Math.min(acc[k], bb[b * 6 + k]);
          acc[3 + k] = Math.max(acc[3 + k], bb[b * 6 + 3 + k]);
        }
        rA[b] = area(acc, 0);
        rN[b] = cnt;
      }
      acc.set([1e30, 1e30, 1e30, -1e30, -1e30, -1e30]);
      cnt = 0;
      for (let b = 0; b < NB - 1; b++) {
        cnt += bc[b];
        for (let k = 0; k < 3; k++) {
          acc[k] = Math.min(acc[k], bb[b * 6 + k]);
          acc[3 + k] = Math.max(acc[3 + k], bb[b * 6 + 3 + k]);
        }
        const cost = cnt * area(acc, 0) + rN[b + 1] * rA[b + 1];
        if (cnt && rN[b + 1] && cost < best) {
          best = cost;
          bAx = ax;
          bCut = b;
        }
      }
    }
    if (bAx < 0 || (best >= c * area(nb, 0) && c <= 16)) {
      leaf();
      continue;
    }
    const lo = cb[bAx],
      ext = cb[3 + bAx] - lo;
    let m = s;
    for (let j = s; j < s + c; j++) {
      const i = order[j];
      if ((Math.min(NB - 1, ((cen[i * 3 + bAx] - lo) / ext) * NB) | 0) <= bCut) {
        order[j] = order[m];
        order[m++] = i;
      }
    }
    const l = used;
    used += 2;
    U[ni * 8 + 3] = l;
    U[ni * 8 + 7] = 0;
    stack.push([l + 1, m, s + c - m], [l, s, m - s]);
  }
  return { F: F.subarray(0, used * 8), order, count: used };
}
/** a solid's triangles (view3d's t: 6 floats a corner, its place and normal) in BVH order, in its own frame:
 *  { tri: v0, e1, e2 (4 floats each), nor: the corners' normals, F, count } */
function phBlas(t) {
  let b = phBlasMemo.get(t);
  if (b) return b;
  const n = (t.length / 18) | 0,
    bmin = new Float32Array(n * 3),
    bmax = new Float32Array(n * 3);
  for (let i = 0; i < n; i++)
    for (let k = 0; k < 3; k++) {
      const a = t[i * 18 + k],
        p = t[i * 18 + 6 + k],
        q = t[i * 18 + 12 + k];
      bmin[i * 3 + k] = Math.min(a, p, q);
      bmax[i * 3 + k] = Math.max(a, p, q);
    }
  const h = phBvh(n, bmin, bmax, 4),
    tri = new Float32Array(n * 12),
    nor = new Float32Array(n * 12);
  for (let j = 0; j < n; j++) {
    const o = h.order[j] * 18;
    for (let k = 0; k < 3; k++) {
      tri[j * 12 + k] = t[o + k];
      tri[j * 12 + 4 + k] = t[o + 6 + k] - t[o + k];
      tri[j * 12 + 8 + k] = t[o + 12 + k] - t[o + k];
      nor[j * 12 + k] = t[o + 3 + k];
      nor[j * 12 + 4 + k] = t[o + 9 + k];
      nor[j * 12 + 8 + k] = t[o + 15 + k];
    }
  }
  b = { tri, nor, F: h.F, count: h.count, n };
  phBlasMemo.set(t, b);
  return b;
}
/** a board's layers, from its solid's triangles t: dir (the way through it: its broadest faces' normal), d0 (one face,
 *  along dir), ply (a ply's thickness; 0 for a thick block or a curved board, where none are drawn) */
var phGrainMemo = new WeakMap();
function phGrain(t) {
  let g = phGrainMemo.get(t);
  if (g) return g;
  const n = (t.length / 18) | 0,
    tri = (i) => [0, 6, 12].map((j) => [t[i * 18 + j], t[i * 18 + j + 1], t[i * 18 + j + 2]]);
  let best = null,
    bestA = 0;
  const acc = [0, 0, 0];
  // (the normals, each weighted by its triangle's area, all turned to the side of the largest)
  const nrm = [];
  for (let i = 0; i < n; i++) {
    const [a, b, c] = tri(i),
      u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]],
      v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]],
      x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]],
      A = Math.hypot(...x);
    if (A < 1e-9) continue;
    nrm.push([x[0] / A, x[1] / A, x[2] / A, A]);
    if (A > bestA) ((bestA = A), (best = nrm[nrm.length - 1]));
  }
  if (best)
    for (const q of nrm) {
      const d = q[0] * best[0] + q[1] * best[1] + q[2] * best[2];
      if (Math.abs(d) < 0.9) continue; // (only the faces parallel to the broadest)
      const s = d < 0 ? -q[3] : q[3];
      acc[0] += q[0] * s;
      acc[1] += q[1] * s;
      acc[2] += q[2] * s;
    }
  const L = Math.hypot(...acc) || 1,
    dir = best ? acc.map((v) => v / L) : [0, 0, 1];
  let lo = Infinity,
    hi = -Infinity;
  for (let i = 0; i < t.length; i += 6) {
    const p = t[i] * dir[0] + t[i + 1] * dir[1] + t[i + 2] * dir[2];
    lo = Math.min(lo, p);
    hi = Math.max(hi, p);
  }
  const T = hi - lo,
    plies = Math.max(3, 2 * Math.round((T / 1.4 - 1) / 2) + 1); // (an odd count, about 1.4 mm each: 18 mm is 13)
  g = { dir, d0: lo, ply: T > 0.5 && T < 40 ? T / plies : 0 };
  phGrainMemo.set(t, g);
  return g;
}
const PH_GPU = () => GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST;
function phBuf(P, name, data) {
  const dev = P.dev,
    size = Math.max(64, Math.ceil(data.byteLength / 16) * 16);
  if (!P[name] || P[name].size !== size) {
    if (P[name]) P[name].destroy();
    P[name] = dev.createBuffer({ size, usage: PH_GPU() });
    P.bg = null;
  }
  dev.queue.writeBuffer(P[name], 0, data);
}
/** the viewer's objects → the solids on the GPU (what the photo shows: no room, mic, dancers or ghosts) */
function phList(objs) {
  return objs.filter(
    (o) => o.alpha >= 1 && !o.nofit && !o.pending && o.t.length >= 18 && !/^(room|mic|npc)/.test(o.key),
  );
}
function phScene(P, objs) {
  P.objs = objs;
  const list = phList(objs);
  const bl = list.map((o) => phBlas(o.t)),
    nt = bl.reduce((a, b) => a + b.n, 0),
    nn = bl.reduce((a, b) => a + b.count, 0),
    tri = new Float32Array(Math.max(1, nt) * 12),
    nor = new Float32Array(Math.max(1, nt) * 12),
    F = new Float32Array(Math.max(1, nn) * 8),
    U = new Uint32Array(F.buffer),
    mats = new Float32Array(Math.max(1, list.length) * 12);
  let tb = 0,
    nb = 0;
  P.list = list.map((o, i) => {
    const b = bl[i];
    tri.set(b.tri, tb * 12);
    nor.set(b.nor, tb * 12);
    F.set(b.F, nb * 8);
    for (let k = 0; k < b.count; k++) {
      const q = (nb + k) * 8;
      U[q + 3] += U[q + 7] ? tb : nb;
    }
    const pm = PH_MAT[o.mat],
      alb = pm ? pm[0] : o.color.slice(0, 3).map((c) => Math.pow(c, 2.2)),
      kind = (pm && pm[3]) || 0,
      g = kind ? phGrain(o.t) : null;
    mats.set(
      [
        ...alb,
        pm ? pm[1] : o.mat === 'paint' ? 0.4 : 0.5,
        pm ? pm[2] : 0,
        kind,
        g ? g.ply : 0,
        g ? g.d0 : 0,
        ...(g ? g.dir : [0, 0, 1]),
        i * 7.31, // (each board's grain its own)
      ],
      i * 12,
    );
    const s = { o, root: nb, box: Array.from(b.F.subarray(0, 8)) };
    tb += b.n;
    nb += b.count;
    return s;
  });
  phBuf(P, 'bTri', tri);
  phBuf(P, 'bNor', nor);
  phBuf(P, 'bNode', F);
  phBuf(P, 'bMat', mats);
  phInst(P);
}
/** the solids placed: each one's matrix (and its inverse, for the rays) and a BVH over where they stand */
function phInst(P) {
  const L = P.list,
    n = L.length,
    bmin = new Float32Array(n * 3),
    bmax = new Float32Array(n * 3),
    I4 = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    Ms = L.map((s) => (s.o.model ? Array.from(s.o.model) : I4));
  let zmin = Infinity;
  L.forEach((s, i) => {
    const M = Ms[i],
      b = s.box,
      lo = [1e30, 1e30, 1e30],
      hi = [-1e30, -1e30, -1e30];
    for (const x of [b[0], b[4]])
      for (const y of [b[1], b[5]])
        for (const z of [b[2], b[6]])
          for (let k = 0; k < 3; k++) {
            const v = M[k] * x + M[4 + k] * y + M[8 + k] * z + M[12 + k];
            lo[k] = Math.min(lo[k], v);
            hi[k] = Math.max(hi[k], v);
          }
    bmin.set(lo, i * 3);
    bmax.set(hi, i * 3);
    zmin = Math.min(zmin, lo[2]);
  });
  P.floor = isFinite(zmin) ? zmin : 0;
  P.nInst = n;
  const h = phBvh(n, bmin, bmax, 1),
    inst = new Float32Array(Math.max(1, n) * 36),
    IU = new Uint32Array(inst.buffer);
  for (let j = 0; j < n; j++) {
    const i = h.order[j],
      M = Ms[i];
    inst.set(phInv(M), j * 36);
    inst.set(M, j * 36 + 16);
    IU[j * 36 + 32] = L[i].root;
    IU[j * 36 + 33] = i; // (its material: one a solid)
  }
  phBuf(P, 'bInst', inst);
  phBuf(P, 'bTop', h.F.length ? h.F : new Float32Array(8));
}
/** a rigid 4 x 4 (column-major) turned back: its turn transposed, its move undone */
function phInv(M) {
  const R = [M[0], M[4], M[8], 0, M[1], M[5], M[9], 0, M[2], M[6], M[10], 0, 0, 0, 0, 1];
  for (let k = 0; k < 3; k++) R[12 + k] = -(R[k] * M[12] + R[4 + k] * M[13] + R[8 + k] * M[14]);
  return R;
}
function phFrame(v) {
  const { dev, fmt } = PHD;
  let P = v.ph;
  if (!P || P.dev !== dev) {
    if (!P) {
      const cv = document.createElement('canvas');
      cv.className = 'ph3';
      v.c3.after(cv);
      P = v.ph = { cv };
    }
    const ctx = P.cv.getContext('webgpu');
    ctx.configure({ device: dev, format: fmt, alphaMode: 'opaque' });
    for (const k of ['bTri', 'bNor', 'bNode', 'bMat', 'bInst', 'bTop', 'acc']) P[k] = null;
    Object.assign(P, {
      dev,
      ctx,
      uni: dev.createBuffer({ size: 96, usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST }),
      W: 0,
      H: 0,
      objs: null,
      msig: '',
      csig: '',
      n: 0,
      frame: 0,
      busy: false,
      bg: null,
    });
  }
  if (P.busy) return;
  const dpr = Math.min(2, window.devicePixelRatio || 1),
    W = Math.max(1, Math.round(P.cv.clientWidth * dpr)),
    H = Math.max(1, Math.round(P.cv.clientHeight * dpr));
  if (P.cv.width !== W || P.cv.height !== H) {
    P.cv.width = W;
    P.cv.height = H;
  }
  if (P.W !== W || P.H !== H) {
    if (P.acc) P.acc.destroy();
    P.acc = dev.createBuffer({ size: W * H * 16, usage: PH_GPU() });
    Object.assign(P, { W, H, n: 0, bg: null });
  }
  const S = v.v3.snap();
  if (S.objs !== P.objs) {
    // (the dancers, the mic: swapped every frame, not in the photo. The solids the same: the picture goes on)
    const list = phList(S.objs);
    if (
      P.list &&
      list.length === P.list.length &&
      list.every(
        (o, i) => o.t === P.list[i].o.t && o.mat === P.list[i].o.mat && String(o.color) === String(P.list[i].o.color),
      )
    ) {
      list.forEach((o, i) => (P.list[i].o = o));
      P.objs = S.objs;
    } else {
      phScene(P, S.objs);
      P.msig = '';
    }
  }
  const ms = P.list.map((s) => (s.o.model ? s.o.model.join() : '')).join('|');
  if (ms !== P.msig) {
    if (P.msig) phInst(P);
    P.msig = ms;
    P.n = 0;
  }
  const cs = [...S.view, S.ortho, S.scale, S.asp].join();
  if (cs !== P.csig) {
    P.csig = cs;
    P.n = 0;
  }
  if (P.n >= PH_MAX) return;
  if (!P.bg) {
    const ent = (bufs) => bufs.map((b, i) => ({ binding: i, resource: { buffer: b } }));
    P.bg = dev.createBindGroup({
      layout: PHD.trace.getBindGroupLayout(0),
      entries: ent([P.uni, P.bTri, P.bNor, P.bNode, P.bInst, P.bTop, P.bMat, P.acc]),
    });
    P.bgShow = dev.createBindGroup({ layout: PHD.show.getBindGroupLayout(0), entries: ent([P.uni, P.acc]) });
  }
  const V = S.view,
    th = Math.tan(S.fov / 2);
  dev.queue.writeBuffer(
    P.uni,
    0,
    new Float32Array([
      ...S.eye,
      P.nInst,
      V[0],
      V[4],
      V[8],
      0,
      V[1],
      V[5],
      V[9],
      0,
      -V[2],
      -V[6],
      -V[10],
      0,
      W,
      H,
      P.frame++ % 16777216,
      S.ortho ? 1 : 0,
      th,
      S.asp,
      S.scale,
      P.floor,
    ]),
  );
  const enc = dev.createCommandEncoder();
  if (P.n === 0) enc.clearBuffer(P.acc);
  const cp = enc.beginComputePass();
  cp.setPipeline(PHD.trace);
  cp.setBindGroup(0, P.bg);
  cp.dispatchWorkgroups(Math.ceil(W / 8), Math.ceil(H / 8));
  cp.end();
  const rp = enc.beginRenderPass({
    colorAttachments: [
      { view: P.ctx.getCurrentTexture().createView(), loadOp: 'clear', storeOp: 'store', clearValue: [1, 1, 1, 1] },
    ],
  });
  rp.setPipeline(PHD.show);
  rp.setBindGroup(0, P.bgShow);
  rp.draw(3);
  rp.end();
  dev.queue.submit([enc.finish()]);
  P.n++;
  P.busy = true;
  dev.queue.onSubmittedWorkDone().then(
    () => (P.busy = false),
    () => (P.busy = false),
  );
}

const PH_STRUCTS = `
struct U { eye: vec4f, r: vec4f, u: vec4f, f: vec4f, p: vec4f, q: vec4f };
`;
const PH_WGSL =
  PH_STRUCTS +
  `
struct Node { mn: vec3f, a: u32, mx: vec3f, n: u32 };
struct Tri { v0: vec4f, e1: vec4f, e2: vec4f };
struct Inst { inv: mat4x4f, mdl: mat4x4f, root: u32, mi: u32, p0: u32, p1: u32 };
struct Mat { c: vec4f, k: vec4f, g: vec4f };
struct Hit { t: f32, tri: u32, inst: i32, b: vec2f };
@group(0) @binding(0) var<uniform> uu: U;
@group(0) @binding(1) var<storage, read> tris: array<Tri>;
@group(0) @binding(2) var<storage, read> nors: array<Tri>;
@group(0) @binding(3) var<storage, read> bn: array<Node>;
@group(0) @binding(4) var<storage, read> insts: array<Inst>;
@group(0) @binding(5) var<storage, read> tn: array<Node>;
@group(0) @binding(6) var<storage, read> mats: array<Mat>;
@group(0) @binding(7) var<storage, read_write> acc: array<vec4f>;

var<private> seed: u32;
fn hash(x: u32) -> u32 {
  var v = x * 747796405u + 2891336453u;
  v = ((v >> ((v >> 28u) + 4u)) ^ v) * 277803737u;
  return (v >> 22u) ^ v;
}
fn h2(p: vec2f) -> f32 {
  return f32(hash(u32(i32(p.x) + 4096) * 1973u + u32(i32(p.y) + 4096) * 9277u)) / 4294967295.0;
}
// (value noise: smooth, 0 to 1)
fn vn(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(h2(i), h2(i + vec2f(1.0, 0.0)), u.x), mix(h2(i + vec2f(0.0, 1.0)), h2(i + vec2f(1.0, 1.0)), u.x), u.y);
}
// A white studio's light. An even white all round would light every face alike, whichever way it faced: a round-over
// would show no shading at all. So, as a photographer's white cyclorama: dimmer low down, a broad softbox overhead, and
// a broad key behind the camera, up and to its left (it turns with the view), each white and soft (broad lights: little
// noise)
fn studio(d: vec3f) -> f32 {
  let amb = mix(0.3, 0.75, smoothstep(-0.3, 0.8, d.z));
  let top = 0.6 * smoothstep(0.5, 0.95, d.z);
  let k = normalize(-uu.f.xyz - 0.8 * uu.r.xyz + 0.9 * uu.u.xyz);
  let key = 0.9 * smoothstep(0.6, 0.95, dot(d, k));
  return amb + top + key;
}
fn rnd() -> f32 {
  seed = hash(seed);
  return f32(seed >> 8u) / 16777216.0;
}
fn safe(d: vec3f) -> vec3f {
  return select(d, vec3f(1e-9), abs(d) < vec3f(1e-9));
}
fn boxT(mn: vec3f, mx: vec3f, ro: vec3f, id: vec3f, tmax: f32) -> f32 {
  let t0 = (mn - ro) * id;
  let t1 = (mx - ro) * id;
  let a = min(t0, t1);
  let b = max(t0, t1);
  let tn0 = max(max(a.x, a.y), max(a.z, 0.0));
  let tf = min(min(b.x, b.y), min(b.z, tmax));
  return select(1e30, tn0, tn0 <= tf);
}
fn blas(root: u32, ro: vec3f, rd: vec3f, h: ptr<function, Hit>, ii: i32) {
  let id = 1.0 / rd;
  var st: array<u32, 32>;
  var sp = 0u;
  var ni = root;
  if (boxT(bn[root].mn, bn[root].mx, ro, id, (*h).t) >= 1e29) { return; }
  loop {
    let nd = bn[ni];
    if (nd.n > 0u) {
      for (var k = 0u; k < nd.n; k++) {
        let ti = nd.a + k;
        let tr = tris[ti];
        let p = cross(rd, tr.e2.xyz);
        let det = dot(tr.e1.xyz, p);
        if (abs(det) > 1e-14) {
          let inv = 1.0 / det;
          let s = ro - tr.v0.xyz;
          let u = dot(s, p) * inv;
          if (u >= 0.0 && u <= 1.0) {
            let q = cross(s, tr.e1.xyz);
            let v = dot(rd, q) * inv;
            if (v >= 0.0 && u + v <= 1.0) {
              let t = dot(tr.e2.xyz, q) * inv;
              if (t > 1e-4 && t < (*h).t) {
                (*h).t = t;
                (*h).tri = ti;
                (*h).inst = ii;
                (*h).b = vec2f(u, v);
              }
            }
          }
        }
      }
      if (sp == 0u) { break; }
      sp--;
      ni = st[sp];
      continue;
    }
    let l = nd.a;
    let r = nd.a + 1u;
    let tl = boxT(bn[l].mn, bn[l].mx, ro, id, (*h).t);
    let tr2 = boxT(bn[r].mn, bn[r].mx, ro, id, (*h).t);
    if (tl < 1e29 && tr2 < 1e29) {
      if (tl <= tr2) { ni = l; st[sp] = r; } else { ni = r; st[sp] = l; }
      sp = min(sp + 1u, 31u);
    } else if (tl < 1e29) {
      ni = l;
    } else if (tr2 < 1e29) {
      ni = r;
    } else {
      if (sp == 0u) { break; }
      sp--;
      ni = st[sp];
    }
  }
}
fn trace(ro: vec3f, rd: vec3f) -> Hit {
  var h: Hit;
  h.t = 1e30;
  h.inst = -1;
  if (uu.eye.w < 0.5) { return h; }
  let id = 1.0 / rd;
  var st: array<u32, 32>;
  var sp = 0u;
  var ni = 0u;
  loop {
    let nd = tn[ni];
    var down = false;
    if (boxT(nd.mn, nd.mx, ro, id, h.t) < 1e29) {
      if (nd.n > 0u) {
        for (var k = 0u; k < nd.n; k++) {
          let ii = nd.a + k;
          let I = insts[ii];
          blas(I.root, (I.inv * vec4f(ro, 1.0)).xyz, safe((I.inv * vec4f(rd, 0.0)).xyz), &h, i32(ii));
        }
      } else {
        st[sp] = nd.a + 1u;
        sp = min(sp + 1u, 31u);
        ni = nd.a;
        down = true;
      }
    }
    if (!down) {
      if (sp == 0u) { break; }
      sp--;
      ni = st[sp];
    }
  }
  return h;
}
fn onb(n: vec3f) -> mat3x3f {
  let s = select(-1.0, 1.0, n.z >= 0.0);
  let a = -1.0 / (s + n.z);
  let b = n.x * n.y * a;
  return mat3x3f(vec3f(1.0 + s * n.x * n.x * a, s * b, -s * n.x), vec3f(b, s + n.y * n.y * a, -n.y), n);
}
fn g1(x: f32, a: f32) -> f32 {
  return 2.0 * x / (x + sqrt(a * a + (1.0 - a * a) * x * x));
}
fn lum(c: vec3f) -> f32 {
  return dot(c, vec3f(0.2126, 0.7152, 0.0722));
}
@compute @workgroup_size(8, 8)
fn main(@builtin(global_invocation_id) gid: vec3u) {
  let W = u32(uu.p.x);
  let H = u32(uu.p.y);
  if (gid.x >= W || gid.y >= H) { return; }
  let pix = gid.y * W + gid.x;
  seed = hash(pix ^ hash(u32(uu.p.z) + 0x9e3779b9u));
  let sx = (f32(gid.x) + rnd()) / f32(W) * 2.0 - 1.0;
  let sy = 1.0 - (f32(gid.y) + rnd()) / f32(H) * 2.0;
  let th = uu.q.x;
  let asp = uu.q.y;
  var ro = uu.eye.xyz;
  var rd = normalize(uu.f.xyz + uu.r.xyz * (sx * th * asp) + uu.u.xyz * (sy * th));
  if (uu.p.w > 0.5) {
    ro = uu.eye.xyz + uu.r.xyz * (sx * uu.q.z * asp) + uu.u.xyz * (sy * uu.q.z);
    rd = uu.f.xyz;
  }
  rd = safe(rd);
  var thr = vec3f(1.0);
  var col = vec3f(0.0);
  for (var bounce = 0; bounce < 8; bounce++) {
    let h = trace(ro, rd);
    // the floor: white, so that where nothing shades it, it is the sky's white
    var tf = 1e30;
    if (rd.z < 0.0) { tf = (uu.q.w - ro.z) / rd.z; }
    if (tf > 1e-4 && tf < h.t) {
      let p = ro + rd * tf;
      ro = p + vec3f(0.0, 0.0, 0.02);
      let u1 = rnd();
      let u2 = rnd();
      let r = sqrt(u1);
      rd = safe(onb(vec3f(0.0, 0.0, 1.0)) * vec3f(r * cos(6.2831853 * u2), r * sin(6.2831853 * u2), sqrt(1.0 - u1)));
      continue;
    }
    if (h.inst < 0) {
      // (the background seen straight on: plain white; the light it gives: a white studio's, studio())
      col += thr * select(1.0, studio(rd), bounce > 0);
      break;
    }
    let I = insts[u32(h.inst)];
    let tr = tris[h.tri];
    let nn = nors[h.tri];
    let w = 1.0 - h.b.x - h.b.y;
    let R3 = mat3x3f(I.mdl[0].xyz, I.mdl[1].xyz, I.mdl[2].xyz);
    var ng = normalize(R3 * cross(tr.e1.xyz, tr.e2.xyz));
    let nsO = nn.v0.xyz * w + nn.e1.xyz * h.b.x + nn.e2.xyz * h.b.y; // (nors: the corners' normals, in the same layout)
    var ns = ng;
    if (length(nsO) > 0.5) { ns = normalize(R3 * nsO); }
    if (dot(ng, rd) > 0.0) { ng = -ng; }
    if (dot(ns, ng) < 0.0) { ns = -ns; }
    let m = mats[I.mi];
    var alb = m.c.rgb;
    var rgh = m.c.w;
    if (m.k.y > 0.5) {
      // bare wood: where on the board (its own frame), how deep into it from one face (s), its face or an edge
      let po = (I.inv * vec4f(ro + rd * h.t, 1.0)).xyz;
      let td = m.g.xyz;
      let edge = abs(dot(normalize(cross(tr.e1.xyz, tr.e2.xyz)), td)) < 0.5;
      if (m.k.y < 1.5) {
        if (edge && m.k.z > 0.0) {
          // birch plywood's edge: its plies, a thin dark glue line between, every other one end grain (darker)
          let f = (dot(po, td) - m.k.w) / m.k.z;
          let fr = fract(f);
          alb *= select(1.0, 0.8, (i32(floor(f)) & 1) == 1);
          alb *= select(1.0, 0.5, fr < 0.07 || fr > 0.93);
          rgh = 0.8;
        } else if (!edge) {
          // its face veneer: a soft grain along the board
          var gd = cross(td, vec3f(1.0, 0.0, 0.0));
          if (length(gd) < 0.3) { gd = cross(td, vec3f(0.0, 0.0, 1.0)); }
          gd = normalize(gd);
          let u = dot(po, gd) + m.g.w * 53.0;
          let v = dot(po, cross(td, gd)) + m.g.w * 17.0;
          let n = vn(vec2f(u * 0.004, v * 0.09)) * 0.6 + vn(vec2f(u * 0.012, v * 0.45)) * 0.4;
          alb *= 0.9 + 0.2 * n;
          alb *= mix(1.0, 0.9, smoothstep(0.62, 0.85, vn(vec2f(u * 0.002, v * 0.03 + 9.0))));
        }
      } else if (edge) {
        // MDF's edge: its fibres open, darker and rougher than the pressed faces
        alb *= 0.8;
        rgh = 0.85;
      }
    }
    let a = max(rgh * rgh, 0.002);
    let metal = m.k.x;
    let V = -rd;
    let nv = max(dot(ns, V), 1e-4);
    let F0 = mix(vec3f(0.04), alb, metal);
    let Fv = F0 + (1.0 - F0) * pow(1.0 - nv, 5.0);
    // (the glossy bounce picked as often as it carries light against the diffuse one: on black paint, nearly always)
    let fl = lum(Fv);
    let dl = lum(alb) * (1.0 - fl);
    let ps = select(clamp(fl / (fl + dl + 1e-4), 0.04, 0.96), 1.0, metal > 0.5);
    let B = onb(ns);
    var L: vec3f;
    if (rnd() < ps) {
      // a glossy bounce: a microfacet picked from GGX, the ray mirrored in it
      let u1 = rnd();
      let u2 = rnd();
      let ct = sqrt((1.0 - u2) / (1.0 + (a * a - 1.0) * u2));
      let stt = sqrt(max(0.0, 1.0 - ct * ct));
      let Hh = B * vec3f(stt * cos(6.2831853 * u1), stt * sin(6.2831853 * u1), ct);
      L = reflect(-V, Hh);
      let nl = dot(ns, L);
      if (nl <= 0.0 || dot(ng, L) <= 0.0) { break; }
      let vh = max(dot(V, Hh), 1e-4);
      let nh = max(dot(ns, Hh), 1e-4);
      let F = F0 + (1.0 - F0) * pow(1.0 - vh, 5.0);
      thr *= F * g1(nv, a) * g1(nl, a) * vh / (nh * nv) / ps;
    } else {
      let u1 = rnd();
      let u2 = rnd();
      let r = sqrt(u1);
      L = B * vec3f(r * cos(6.2831853 * u2), r * sin(6.2831853 * u2), sqrt(1.0 - u1));
      if (dot(ng, L) <= 0.0) { break; }
      thr *= alb * (1.0 - metal) * (1.0 - Fv) / (1.0 - ps);
    }
    ro = ro + rd * h.t + ng * 0.02;
    rd = safe(normalize(L));
    if (bounce >= 3) {
      let pr = clamp(max(thr.x, max(thr.y, thr.z)), 0.05, 1.0);
      if (rnd() > pr) { break; }
      thr /= pr;
    }
  }
  acc[pix] += vec4f(col, 1.0);
}
`;
const PH_SHOW =
  PH_STRUCTS +
  `
@group(0) @binding(0) var<uniform> uu: U;
@group(0) @binding(1) var<storage, read> acc: array<vec4f>;
@vertex
fn vs(@builtin(vertex_index) i: u32) -> @builtin(position) vec4f {
  var p = array<vec2f, 3>(vec2f(-1.0, -1.0), vec2f(3.0, -1.0), vec2f(-1.0, 3.0));
  return vec4f(p[i], 0.0, 1.0);
}
@fragment
fn fs(@builtin(position) fp: vec4f) -> @location(0) vec4f {
  let a = acc[u32(fp.y) * u32(uu.p.x) + u32(fp.x)];
  let c = clamp(a.rgb / max(a.w, 1.0), vec3f(0.0), vec3f(1.0));
  let s = select(1.055 * pow(c, vec3f(1.0 / 2.4)) - 0.055, 12.92 * c, c <= vec3f(0.0031308));
  return vec4f(s, 1.0);
}
`;
