// src/app/25-microphone.js: The mic and the room: radiator geometry per cabinet (cabGeo), the room (room), absorption
// and people, mic aim and pickup pattern, mic points (volume grid), NPC ear curves.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- microphone
// One mic for the whole project, in the shared side-view space (on the cabinets' middle plane). Every mouth, port and
// open cone is a source at its real position: its 1 m pressure (same weighting as Hornresp's power response) is scaled
// by 1/r and delayed by r/c. Time zero is sound leaving the anchor (by default the sub's front port), so a mic 1 m out
// from it reads like the usual 1 m response. Directivity and the floor are not modelled beyond the radiation space.
// (the room and its mic are System mode's: with Cabinet picked, they are left out of the drawing and the sound)
const micOn = () => !!(proj.mic && proj.mic.on !== false && isFinite(proj.mic.x)) && UI.mode !== 'cabinet';
/** the radius (m) of the sphere that stands in for a cabinet when working out how sound bends round it: the sphere of
 *  the box's outside volume, 5% bigger (fitted to a boundary-element solve of a 330 x 330 x 270 mm box, see README) */
const boxR = (d) => {
  const b = boxOf(d);
  if (!b) return 0;
  const V = ((b.x1 - b.x0) * (b.y1 - b.y0) * ((d.W || 500) + 2 * (d.t || 18))) / 1e9;
  return 1.05 * Math.cbrt((3 * V) / (4 * Math.PI));
};
/** where each radiator of a cabinet sits: {x, y, nx, ny} (mm, outward normal), in the solver's radiator order */
function radGeo(d, A2, Pp, raw) {
  // raw: without the cabinet's rotation (where the mic's default spot is measured from)
  const out = Pp.radiators.map((r) => {
    if (r.mouth) {
      // a mouth through a side panel (40-mouths.js): its middle on the panel's outside face, facing out of it
      const nz = r.mouth.side ? 1 : -1;
      return {
        x: r.mouth.x,
        y: r.mouth.y,
        z: nz * ((d.W || 500) / 2 + (d.t || 18)),
        nx: 0,
        ny: 0,
        nz,
        S: r.S,
        kind: 'opening',
        port: false,
      };
    }
    const m = /path (\d+) (start|end)/.exec(r.label || '');
    if (m) {
      const P = (A2.paths || []).find((q) => q.src.id === +m[1]);
      if (!P || !P.m.samples.length) return null;
      const end = m[2] === 'end',
        s0 = end ? P.sB : P.sA;
      let q = P.m.samples[0];
      for (const v of P.m.samples) if (Math.abs(v.s - s0) < Math.abs(q.s - s0)) q = v;
      const L = Math.hypot(q.tx, q.ty) || 1;
      return {
        x: q.x,
        y: q.y,
        nx: ((end ? 1 : -1) * q.tx) / L,
        ny: ((end ? 1 : -1) * q.ty) / L,
        S: r.S,
        kind: 'opening',
        port: (P.ends || []).some((e) => e.endCorr) || P.sB - P.sA <= 500,
      };
    }
    if (r.did != null) {
      // an open cone face: the driver's own position
      const dd = (d.drivers || []).find((q) => q.id === r.did);
      if (!dd) return null;
      const L = Math.hypot(dd.nx, dd.ny) || 1,
        nx = dd.nx / L,
        ny = dd.ny / L,
        sg = r.label === 'driver rear' ? -1 : 1;
      if (r.horn) {
        // a horn's mouth on the board's front face; va: the axis its narrow coverage is along (up and down unless turned)
        const o = (d.t || 18) / 2 + 6,
          va = r.horn.rot ? { x: 0, y: 0, z: 1 } : { x: -ny, y: nx, z: 0 };
        return {
          x: dd.x + nx * o,
          y: dd.y + ny * o,
          nx,
          ny,
          S: r.S,
          kind: 'horn',
          va,
          hz: {
            dn: r.horn.h / 1000,
            dw: r.horn.w / 1000,
            /* the mouth across its narrow and wide coverage (turning it only turns va) */ tn:
              (r.horn.cV * Math.PI) / 360,
            tw: (r.horn.cH * Math.PI) / 360,
            S: r.S,
            m: d.space || 1,
            pr: d.splMode === 'pressure',
          },
        };
      }
      const off = sg > 0 ? (d.t || 18) / 2 : -(driverDims(dd.key).depth || 100);
      return { x: dd.x + nx * off, y: dd.y + ny * off, nx: nx * sg, ny: ny * sg, S: r.S, kind: 'cone' };
    }
    return null;
  });
  if (!raw) {
    // each copy tilted and panned about its own centre, and moved: its own source position (g.cp[k])
    const Rs = copyOffsets(d).map((_, k) => cabRot(d, k)),
      Sh = copyOffsets(d).map((_, k) => copyShift(d, k));
    if (Rs.some(Boolean) || Sh.some((q) => q.x || q.y))
      out.forEach((g) => {
        if (!g) return;
        g.cp = Rs.map((R, k) => {
          const q = R ? rotPt(R, g.x, g.y, g.z || 0) : { x: g.x, y: g.y, z: g.z || 0 };
          return { ...q, x: q.x + Sh[k].x, y: q.y + Sh[k].y };
        });
        g.cn = Rs.map((R) =>
          R ? rotPt({ ...R, px: 0, py: 0 }, g.nx, g.ny, g.nz || 0) : { x: g.nx, y: g.ny, z: g.nz || 0 },
        );
        if (g.va) g.cva = Rs.map((R) => (R ? rotPt({ ...R, px: 0, py: 0 }, g.va.x, g.va.y, g.va.z) : g.va));
      }); // and a horn's narrow axis
  }
  // (a side panel's mouth sits off the middle plane and faces across: given per copy even when nothing turns)
  out.forEach((g) => {
    if (!g || g.nz == null || g.cp) return;
    g.cp = copyOffsets(d).map(() => ({ x: g.x, y: g.y, z: g.z }));
    g.cn = copyOffsets(d).map(() => ({ x: 0, y: 0, z: g.nz }));
  });
  const bR = boxR(d);
  out.forEach((g) => {
    if (g && !g.hz) g.br = bR;
  }); // the box a cone or port sits in, for how sound gets round it
  out.free = 1 / (2 * (d.space || 1));
  out.copies = copyOffsets(d); // sideways offsets of the copies (mm)
  out.zc = cabZ(d); // the cabinet's own sideways spot in the room   // its pressure in free space (4pi): the floor and wall come back as image sources
  return out;
}
let designLive = null; // set while another cabinet's design is swapped in to be solved
/** fn's answer with d as the design on screen (driver lookups, custom drivers and part names read it), then the
 *  design put back */
function withDesign(d, fn) {
  const keep = design;
  try {
    design = d;
    return fn();
  } finally {
    design = keep;
  }
}
/** another cabinet's solve (cabSolved), with it swapped in as the design on screen meanwhile; null if it fails */
function otherSolved(d) {
  const keep = design;
  try {
    designLive = keep;
    design = d; // (the solve reads drivers through the design on screen)
    return cabSolved(d);
  } catch (e) {
    return null;
  } finally {
    design = keep;
    designLive = null;
  }
}
const geoCache = new Map();
/** a cabinet's analysis, solver network and radiator positions (the one on screen uses the live analysis) */
function cabGeo(d) {
  if (d === design) {
    if (!A || !A.net || !A.net.drivers.length) return null;
    try {
      const Pp = HC.prepare(A.net);
      return { A, Pp, geo: radGeo(d, A, Pp, true) };
    } catch (e) {
      return null;
    }
  }
  const key = JSON.stringify([d.panels, d.paths, d.drivers, d.W, d.t, d.boundaries, d.arcs]);
  const c = geoCache.get(d);
  if (c && c.key === key) return c.v;
  const keep = design;
  let v = null;
  try {
    designLive = keep;
    design = d;
    const A2 = HG.analyse(d, libFn);
    if (A2.net && A2.net.drivers.length) {
      const Pp = HC.prepare(A2.net);
      v = { A: A2, Pp, geo: radGeo(d, A2, Pp, true) };
    }
  } catch (e) {
    v = null;
  } finally {
    design = keep;
    designLive = null;
    try {
      HG.computeJoints(design);
    } catch (e) {}
  }
  geoCache.set(d, { key, v });
  return v;
}
/** the sub: the cabinet with the most cone area (one cabinet: that one) */
function subCab() {
  let best = design,
    bs = -1;
  const cur = designLive || design; // while another cabinet is swapped in to be solved, the real one on screen
  let list = proj.cabs.length ? proj.cabs.map((d, i) => (i === proj.active ? cur : d)) : [cur]; // the one on screen may be newer than proj.cabs
  list = list.filter((d) => d && !d.hidden);
  if (!list.length) list = [cur]; // hidden cabinets aren't heard
  for (const d of list) {
    let sd = 0;
    withDesign(d, () => {
      for (const dd of d.drivers || []) {
        const sp = specOf(dd.key);
        if (sp && sp.Sd) sd += sp.Sd * (dd.n || 1);
      }
    });
    if (sd > bs) {
      bs = sd;
      best = d;
    }
  }
  return best;
}
/** default mic: 1 m out from the sub's front opening (its biggest mouth or port facing sideways), else its cone */
function micDefault() {
  const d = subCab(),
    g = cabGeo(d);
  if (!g) return null;
  const ops = g.geo.filter((q) => q && q.kind === 'opening'),
    side = ops.filter((q) => Math.abs(q.nx) >= Math.abs(q.ny));
  const pick = (arr) => arr.reduce((a, q) => (!a || q.S > a.S ? q : a), null);
  const o = pick(side) || pick(ops) || pick(g.geo.filter((q) => q && (q.kind === 'cone' || q.kind === 'horn')));
  if (!o) return null;
  return {
    x: o.x + o.nx * 1000,
    y: o.y + o.ny * 1000,
    ...(o.nz ? { dz: o.z + o.nz * 1000 } : {}), // (a side panel's mouth: across, from the cabinet's middle)
    ax: o.x,
    ay: o.y,
    cab: d.name || 'the sub',
    what: o.kind === 'cone' ? 'cone' : o.kind === 'horn' ? 'horn mouth' : o.port ? 'port' : 'mouth',
  };
}
/** follow the default while the mic hasn't been moved by hand */
function micUpdate() {
  if (proj.mic && proj.mic.off != null) {
    // older projects: one "speakers off centre" for all becomes each cabinet's own
    for (const d of proj.cabs.length ? proj.cabs.map((c, i) => (i === proj.active ? design : c)) : [design])
      if (d && d.off == null) d.off = proj.mic.off;
    delete proj.mic.off;
  }
  micZFix();
  if (proj.mic && proj.mic.auto) {
    const m = micDefault();
    if (m) {
      Object.assign(proj.mic, m, { z: cabZ(subCab()) + (m.dz || 0) }); // (in front of the sub, across too)
      delete proj.mic.dz;
      proj.mic.side = m.x < m.ax ? 1 : -1;
    }
  }
  roomUpdate();
}
/** the floor (the bottom of the lowest cabinet) and the back wall (behind the cabinets, on the side away from the mic) */
let room = null;
function roomUpdate() {
  const mc = proj.mic;
  room = null;
  if (mc) {
    mc.floor = true; // (there is always a floor)
    // (the side walls were one switch, and one material: each its own now)
    if (mc.left == null && mc.right == null) mc.left = mc.right = !!mc.sides;
    if (mc.mat && mc.mat.sides && !mc.mat.left) mc.mat.left = mc.mat.right = mc.mat.sides;
    mc.sides = !!(mc.left || mc.right); // (either side wall: kept for the old checks)
  }
  if (proj.npcs && proj.npcs.length > NPC_MAX) proj.npcs.length = NPC_MAX; // (one Binaural Mic: an older project's first)
  if (!mc || !(mc.floor || mc.wall || mc.ceil || mc.sides || mc.front)) return;
  let list = proj.cabs.length ? proj.cabs.map((d, i) => (i === proj.active ? design : d)) : [design];
  list = list.filter((d) => d && !d.hidden);
  if (!list.length) list = [design]; // hidden cabinets don't shape the room
  fitCopiesToRoom(list); // (copies wider apart than the room, side walls on: closed up to fit)
  let y0 = Infinity,
    x0 = Infinity,
    x1 = -Infinity,
    bot = null,
    botB = null;
  for (const d of list) {
    const b = boxOf(d);
    if (b) {
      if (b.y0 - feetH(d) < y0) {
        y0 = b.y0 - feetH(d); // (a cabinet on feet: the floor under them)
        bot = d;
        botB = b;
      }
      x0 = Math.min(x0, b.x0);
      x1 = Math.max(x1, b.x1);
    }
  }
  if (!isFinite(y0)) return;
  mc.floor = true; // (there is always a floor: sound needs air, and the air sits on something)
  const side = mc.side || (isFinite(mc.x) && mc.x > (x0 + x1) / 2 ? -1 : 1),
    gap = Math.max(0, mc.gap || 0);
  // the gap is from the back of the cabinet closest to the wall (the furthest back of them all)
  const back = side > 0 ? x1 : x0,
    far = back,
    held = false;
  const xw = back + side * gap;
  const H = Math.max(300, mc.ceilH || 3657.6); // ceiling height above the floor
  // side walls: the room's width runs across the cabinets (into the screen); the cabinets' middle plane sits `off` from the room's centre
  const cabW = Math.max(
      ...list.map((d) => {
        const zs = copyOffsets(d);
        return Math.max(...zs) - Math.min(...zs) + (d.W || 500) + 2 * (d.t || 18);
      }),
    ),
    Wr = Math.max(cabW + 50, mc.roomW || 4876.8);
  const mat = Object.assign(
    {
      floor: 'hardwood',
      ceil: 'sheetrock',
      wall: 'sheetrock',
      left: 'sheetrock',
      right: 'sheetrock',
      front: 'sheetrock',
    },
    mc.mat || {},
  );
  const absorb = absorberPanels(list, { xw, side, yf: y0, yc: y0 + H, Wr: Math.max(cabW + 50, mc.roomW || 4876.8) });
  const own = (mc.panels || [])
      .map((q, pi) => ({ ...q, pi })) // (pi: which of the project's panels it is, for a click in the views)
      .filter((q) => !q.hidden)
      .flatMap((q) =>
        Array.from({ length: Math.max(1, Math.round(q.copies || 1)) }, (_, k) => ({
          ...q,
          u: q.u + k * (q.w + (q.copyGap || 0)),
          pan: q.kind === 'couch' ? 0 : +((q.pans || [])[k] || 0),
        })),
      )
      .flatMap((q) => (q.kind === 'couch' ? couchParts(q, Wr) : [q])),
    PR = { xw, side, yf: y0, yc: y0 + H, Wr };
  const boxes = own.map((q) => panelBox(q, PR)),
    groups = new Map();
  own.forEach((q, i) => {
    if (q.grp && q.crot) {
      if (!groups.has(q.grp)) groups.set(q.grp, []);
      groups.get(q.grp).push(i);
    }
  });
  for (const idx of groups.values()) {
    // a turned couch: both slabs about the couch's own centre, then back out of its wall
    const q0 = own[idx[0]],
      bs = idx.map((i) => boxes[i]),
      mn = (k) => Math.min(...bs.map((b) => b[k])),
      mxx = (k) => Math.max(...bs.map((b) => b[k]));
    const c = [(mn('x0') + mxx('x1')) / 2, (mn('y0') + mxx('y1')) / 2, (mn('z0') + mxx('z1')) / 2],
      fdir = isFinite(mc.x) ? (mc.x < c[0] ? -1 : 1) : -1,
      ph = (fdir * q0.crot * Math.PI) / 180;
    const M = [
        [Math.cos(ph), 0, -Math.sin(ph)],
        [0, 1, 0],
        [Math.sin(ph), 0, Math.cos(ph)],
      ],
      gp = q0.gap || 0;
    const plane =
        q0.wall === 'back'
          ? [0, xw - side * gp, -side]
          : q0.wall === 'left'
            ? [2, -Wr / 2 + gp, 1]
            : [2, Wr / 2 - gp, -1],
      [ax, pl, into] = plane;
    let pen = 0;
    for (const b of bs)
      for (const x of [b.x0, b.x1])
        for (const y of [b.y0, b.y1])
          for (const z of [b.z0, b.z1]) {
            const d = [x - c[0], y - c[1], z - c[2]],
              P = [0, 1, 2].map((k) => c[k] + M[k][0] * d[0] + M[k][1] * d[1] + M[k][2] * d[2]);
            pen = Math.max(pen, into * (pl - P[ax]));
          }
    const shv = into * pen,
      lo = ['x0', 'y0', 'z0'][ax],
      hi = ['x1', 'y1', 'z1'][ax];
    idx.forEach((i) => {
      const b = boxes[i];
      b[lo] += shv;
      b[hi] += shv;
      b.c = c.slice();
      b.c[ax] += shv;
      b.M = M;
      own[i]._rot = true;
      own[i].nolayer = true;
    });
  }
  own.forEach((q, i) => {
    const b = boxes[i];
    if (q.pan || q.tilt) {
      // tilted (about its width, + top / far edge out into the room), then turned about the vertical through its centre
      const c = [(b.x0 + b.x1) / 2, (b.y0 + b.y1) / 2, (b.z0 + b.z1) / 2],
        fdir = isFinite(mc.x) ? (mc.x < c[0] ? -1 : 1) : -1,
        ph = (fdir * (q.pan || 0) * Math.PI) / 180,
        t = ((q.tilt || 0) * Math.PI) / 180;
      const mm = (A, B) => A.map((r) => [0, 1, 2].map((j) => r[0] * B[0][j] + r[1] * B[1][j] + r[2] * B[2][j]));
      const rxy = (a) => [
          [Math.cos(a), -Math.sin(a), 0],
          [Math.sin(a), Math.cos(a), 0],
          [0, 0, 1],
        ],
        ryz = (a) => [
          [1, 0, 0],
          [0, Math.cos(a), -Math.sin(a)],
          [0, Math.sin(a), Math.cos(a)],
        ];
      const T =
        q.surf === 'back'
          ? rxy(side * t)
          : q.surf === 'floor'
            ? rxy(-side * t)
            : q.surf === 'ceil'
              ? rxy(side * t)
              : ryz(q.surf === 'left' ? t : -t);
      const Pn = [
        [Math.cos(ph), 0, -Math.sin(ph)],
        [0, 1, 0],
        [Math.sin(ph), 0, Math.cos(ph)],
      ];
      b.M = mm(Pn, T);
      b.c = c;
      q._rot = true;
      // keep it out of its surface: after the turn, push it back into the room until no corner goes through (it pivots on the edge against the wall)
      const gp = q.gap || 0,
        cn = [];
      for (const x of [b.x0, b.x1])
        for (const y of [b.y0, b.y1])
          for (const z of [b.z0, b.z1]) {
            const d = [x - c[0], y - c[1], z - c[2]];
            cn.push([0, 1, 2].map((k) => c[k] + b.M[k][0] * d[0] + b.M[k][1] * d[1] + b.M[k][2] * d[2]));
          }
      const plane =
        q.surf === 'back'
          ? [0, xw - side * gp, -side]
          : q.surf === 'floor'
            ? [1, y0 + gp, 1]
            : q.surf === 'ceil'
              ? [1, y0 + H - gp, -1]
              : q.surf === 'left'
                ? [2, -Wr / 2 + gp, 1]
                : [2, Wr / 2 - gp, -1];
      const [ax, pl, into] = plane,
        pen = Math.max(0, ...cn.map((P) => into * (pl - P[ax]))); // into: the room side of the plane
      if (pen > 0) {
        const sh = into * pen,
          lo = ['x0', 'y0', 'z0'][ax],
          hi = ['x1', 'y1', 'z1'][ax];
        b[lo] += sh;
        b[hi] += sh;
        c[ax] += sh;
      }
    }
    q._box = b;
    absorb.blocks.push(b);
    q.blk = absorb.blocks.length - 1;
  });
  const into = -side,
    cornersOf = (b) => {
      const out = [];
      for (const x of [b.x0, b.x1])
        for (const y of [b.y0, b.y1])
          for (const z of [b.z0, b.z1]) {
            if (!b.M) {
              out.push(x);
              continue;
            }
            const d = [x - b.c[0], y - b.c[1], z - b.c[2]];
            out.push(b.c[0] + b.M[0][0] * d[0] + b.M[0][1] * d[1] + b.M[0][2] * d[2]);
          }
      return out;
    };
  let deep = Math.max(0, into * (x0 - xw), into * (x1 - xw), isFinite(mc.x) ? into * (mc.x - xw) : 0);
  for (const b of absorb.blocks) for (const x of cornersOf(b)) deep = Math.max(deep, into * (x - xw));
  if (mc.vol && mc.vol.on) deep = Math.max(deep, mc.vol.d[1] || 0);
  const ppl = npcShown() ? (proj.npcs || []).filter((n) => !n.hidden && npcClip(n)) : [];
  for (const n of ppl) if (n.kind !== 'sit' && !npcAtMic(n)) deep = Math.max(deep, (+n.d || 0) + 600); // a dancer stands inside the room (at the mic: the mic's in already)
  // the front wall: the room's length from the back wall (as far out as the furthest object, at the least)
  const front = !!mc.front,
    Lr = Math.max(deep + 100, mc.roomL || 6096);
  room = {
    xf: xw + into * Lr, // (the room's length, with or without the front wall)
    L: Lr,
    Lr,
    deep, // (the furthest object out from the back wall: the front wall is never nearer)
    // each surface's turn (degrees; the floor never turns): the back and front walls about their middles, the side walls
    // about their back corners, the ceiling along its back edge (26-ears.js: roomPlanes)
    rot: ((r) => ({
      ceil: +r.ceil || 0,
      wall: +r.wall || 0,
      left: +r.left || 0,
      right: +r.right || 0,
      front: +r.front || 0,
    }))(mc.rot || {}),
    front,
    left: !!mc.left,
    right: !!mc.right,
    absorbers: absorb.info,
    blocks: absorb.blocks,
    panels: own.concat(absorb.panels),
    mat,
    sides: !!mc.sides,
    Wr,
    cabW,
    floor: !!mc.floor,
    wall: !!mc.wall,
    ceil: !!mc.ceil,
    H,
    yc: y0 + H,
    yf: y0,
    xw,
    side,
    x0,
    x1,
    back,
    held,
    bottom: bot && (bot.name || 'the bottom cabinet'),
    gap: side * (xw - back),
  };
  room.rotated = ['ceil', 'wall', 'left', 'right', 'front'].some((k) => room[k] && Math.abs(room.rot[k]) > 0.01);
  sealBlocks(room);
  if (ppl.length) peopleIn(room, ppl, mc);
}
/** how big each fiberglass box (a panel, an absorber cabinet) is to the sound that would bend round it, its face (the
 *  narrower of its two long sides; 27-room-gpu.js: blockT fades it out below the frequency whose wavelength that is).
 *  An end of a side that meets a room surface (within 3") has no way round it: with one end against a surface the side
 *  counts double (it and its mirror image), with both (floor to ceiling, wall to wall, a corner closed off) the sound
 *  can't get round that way at all. Both sides closed: no fade. */
function sealBlocks(rm) {
  const TOL = 76.2,
    R = rm.rot || {},
    flat = (k) => !(Math.abs(R[k] || 0) > 0.01),
    planes = []; // [axis, where, the room side's sign]
  if (rm.wall && flat('wall')) planes.push([0, rm.xw, -rm.side]);
  if (rm.front && flat('front')) planes.push([0, rm.xw - rm.side * rm.Lr, rm.side]);
  if (rm.floor) planes.push([1, rm.yf, 1]);
  if (rm.ceil && flat('ceil')) planes.push([1, rm.yc, -1]);
  if (rm.left && flat('left')) planes.push([2, -rm.Wr / 2, 1]);
  if (rm.right && flat('right')) planes.push([2, rm.Wr / 2, -1]);
  for (const b of rm.blocks) {
    if (b.kind || !planes.length) continue;
    const world = (p) => {
      if (b.M) {
        const d = [p[0] - b.c[0], p[1] - b.c[1], p[2] - b.c[2]];
        return [0, 1, 2].map((k) => b.c[k] + b.M[k][0] * d[0] + b.M[k][1] * d[1] + b.M[k][2] * d[2]);
      }
      if (b.rot) {
        const q = rotPt(b.rot, p[0], p[1], p[2] - b.zc);
        return [q.x, q.y, q.z + b.zc];
      }
      return p;
    }; // (out of the box's own frame)
    const lo = [b.x0, b.y0, b.z0],
      hi = [b.x1, b.y1, b.z1],
      len = [0, 1, 2].map((k) => hi[k] - lo[k]),
      thin = len.indexOf(Math.min(...len));
    let face = Infinity;
    for (let k = 0; k < 3; k++) {
      if (k === thin) continue;
      let shut = 0;
      for (const at of [lo[k], hi[k]]) {
        // this end: its four corners; shut when two of them (an edge) touch one surface
        const cn = [];
        const [i, j] = [0, 1, 2].filter((a) => a !== k);
        for (const u of [lo[i], hi[i]])
          for (const v of [lo[j], hi[j]]) {
            const p = [0, 0, 0];
            p[k] = at;
            p[i] = u;
            p[j] = v;
            cn.push(world(p));
          }
        if (planes.some(([ax, w, s]) => cn.filter((P) => s * (P[ax] - w) <= TOL).length >= 2)) shut++;
      }
      face = Math.min(face, shut === 2 ? Infinity : len[k] * (shut ? 2 : 1));
    }
    b.face = isFinite(face) ? face : 1e9;
  }
}
/** each person's equivalent absorption (m² sabins), by octave band (125 Hz - 4 kHz); below 125 Hz it keeps falling at
 *  the same rate per octave (a body is small next to the wavelength), to 0.02 at the least */
const PERSON_A = { f: [125, 250, 500, 1000, 2000, 4000], a: [0.29, 0.43, 0.51, 0.68, 0.71, 0.73] };
function personA(f) {
  const F = PERSON_A.f,
    A = PERSON_A.a,
    o = Math.log2(f / F[0]);
  if (o <= 0) return Math.max(0.02, A[0] + (A[1] - A[0]) * o);
  if (f >= F[5]) return A[5];
  const i = Math.min(4, Math.floor(o));
  return A[i] + (A[i + 1] - A[i]) * (o - i);
}
/** the NPCs in the room: their absorption spread over the room's surfaces (so the room decays faster, as an audience
 *  does), and each body (torso and legs, or a sitter's torso) as a box that shadows the paths crossing it */
function peopleIn(rm, ppl, mc) {
  const W = rm.Wr / 1000,
    L = Math.max(0.5, rm.L / 1000),
    Hm = rm.H / 1000;
  rm.ppl = ppl.length;
  rm.S = Math.max(
    1,
    (mc.floor ? W * L : 0) +
      (mc.ceil ? W * L : 0) +
      ((mc.wall ? 1 : 0) + (mc.front ? 1 : 0)) * W * Hm +
      ((mc.left ? 1 : 0) + (mc.right ? 1 : 0)) * L * Hm,
  ); // m², the surfaces that are there
  for (const n of ppl) {
    if (n.kind === 'static') continue; // (just a head: no body in the way)
    const c = npcClip(n),
      step = Math.max(1, Math.round(c.fps / 2));
    let hx = 0,
      hz = 0,
      hy = 0,
      ny = 0,
      k = 0;
    for (let fi = 0; fi < (n.kind === 'static' ? 1 : npcLoopLen(c)); fi += step) {
      // (standing still: one pose)
      const P = npcPose(n, fi);
      if (!P) continue;
      hx += P.hips[0];
      hz += P.hips[2];
      hy += P.hips[1];
      ny += P.neck[1];
      k++;
    }
    if (!k) continue;
    hx /= k;
    hz /= k;
    hy /= k;
    ny /= k;
    const y0 = n.kind === 'sit' ? hy - 120 : rm.yf,
      half = 175; // a person: about 350 mm across, from the floor (or the seat) to the neck
    rm.blocks.push({
      x0: hx - half,
      x1: hx + half,
      y0,
      y1: ny,
      z0: hz - half,
      z1: hz + half,
      dens: 48,
      frac: 1,
      face: 400,
      zc: 0,
      rot: null,
      kind: 'person',
      name: n.name,
    });
  }
}
/** a room surface's absorption at f, with the people in the room added (their sabins over the surfaces' area) */
function surfAlpha(rm, sf, f) {
  const a = alphaOf(rm.mat[sf], f);
  return rm.ppl ? Math.min(0.95, a + (rm.ppl * personA(f)) / rm.S) : a;
}
/** absorber cabinets (no driver, filled with fiberglass) standing against a room surface (within 3"): each copy becomes
 *  a panel on that surface, as thick as the cabinet is deep off it, with the fill's density */
function absorberPanels(list, R) {
  const panels = [],
    info = [],
    blocks = [];
  for (const d of list) {
    if (!d || (d.drivers || []).length || !((d.fills || []).length || (d.linings || []).length)) continue;
    const b0 = boxOf(d);
    if (!b0) continue;
    // filled: the whole depth is fiberglass. Lined only (fabric face with fiberglass behind it): the thickest lining,
    // with the rest of the depth as an air gap between it and the surface
    const fill = (d.fills || [])[0],
      lin = (d.linings || []).reduce((a, q) => (!a || q.d > a.d ? q : a), null);
    const dens = fill ? fill.dens || 48 : lin.dens || 48,
      half = (d.W || 500) / 2 + (d.t || 18);
    let best = null;
    copyOffsets(d).forEach((o, k) => {
      const z = cabZ(d) + o,
        sh = copyShift(d, k),
        b = { x0: b0.x0 + sh.x, x1: b0.x1 + sh.x, y0: b0.y0 + sh.y, y1: b0.y1 + sh.y }, // (this copy's box)
        cx = (b.x0 + b.x1) / 2,
        cy = (b.y0 + b.y1) / 2,
        back = R.side > 0 ? R.xw - b.x1 : b.x0 - R.xw;
      const gaps = {
        back,
        floor: b.y0 - R.yf,
        ceil: R.yc - b.y1,
        left: z - half + R.Wr / 2,
        right: R.Wr / 2 - (z + half),
      };
      // the surfaces it's within 3" of; of those, the one it lies flat against (shallowest off it); else the nearest, for the message
      const depth = { back: b.x1 - b.x0, floor: b.y1 - b.y0, ceil: b.y1 - b.y0, left: 2 * half, right: 2 * half };
      const near = Object.keys(gaps).filter((k) => gaps[k] <= 76.2);
      const sf = near.length
        ? near.reduce((a, k) => (depth[k] < depth[a] ? k : a), near[0])
        : Object.keys(gaps).reduce((a, k) => (gaps[k] < gaps[a] ? k : a), 'back');
      best = { sf, gap: gaps[sf] };
      // the box itself: what passes through it is soaked (fill: all of the path inside; lined only: the lining's share)
      const thin = Math.min(b.x1 - b.x0, b.y1 - b.y0, 2 * half);
      const dims = [b.x1 - b.x0, b.y1 - b.y0, 2 * half].sort((p, q) => p - q);
      blocks.push({
        x0: b.x0,
        x1: b.x1,
        y0: b.y0,
        y1: b.y1,
        z0: z - half,
        z1: z + half,
        dens,
        face: dims[1],
        zc: z,
        rot: cabRot(d, k),
        frac: fill ? Math.min(1, fill.amt != null ? fill.amt : 1) : Math.min(1, lin.d / thin),
      });
      const bi = blocks.length - 1;
      if (gaps[sf] > 76.2) return;
      const out = Math.abs(cx - R.xw);
      const full = depth[sf] + Math.max(0, gaps[sf]),
        th = fill ? depth[sf] : Math.min(lin.d, depth[sf]),
        gap = fill ? 0 : Math.max(0, full - th);
      panels.push(
        sf === 'back'
          ? {
              surf: 'back',
              u: z,
              v: cy - R.yf,
              w: 2 * half,
              h: b.y1 - b.y0,
              d: th,
              gap,
              dens,
              derived: d.name,
              blk: bi,
            }
          : sf === 'floor' || sf === 'ceil'
            ? { surf: sf, u: z, v: out, w: 2 * half, h: b.x1 - b.x0, d: th, gap, dens, derived: d.name, blk: bi }
            : {
                surf: sf,
                u: out,
                v: cy - R.yf,
                w: b.x1 - b.x0,
                h: b.y1 - b.y0,
                d: th,
                gap,
                dens,
                derived: d.name,
                blk: bi,
              },
      );
    });
    const pl = panels.filter((q) => q.derived === d.name).slice(-1)[0];
    info.push({
      name: d.name || 'Cabinet',
      sf: best && best.sf,
      ok: !!best && best.gap <= 76.2,
      gap: best && best.gap,
      d: pl && pl.d,
      ag: pl && pl.gap,
      dens,
      thick: Math.min(b0.x1 - b0.x0, b0.y1 - b0.y0, 2 * half),
    });
  }
  return { panels, info, blocks };
}
// ---- the mic volume (Average over a volume). proj.mic.vol: { on, z: [lo, hi] sideways from the sub's middle,
//      d: [lo, hi] out from the back wall, h: [lo, hi] above the floor } (mm). The response is averaged over a grid of
//      mic points in that box: the energy mean at each frequency, after the cabinets are added point by point.
const volOn = () => !!(proj.mic && proj.mic.vol && proj.mic.vol.on && room && room.floor); // (no back wall needed: its depth is from the front of the cabinets)
// ---- how the mic listens (Mic bar switch). proj.mic.mode: 'omni' | 'cardioid' | 'volume' (Spatial average: the mic
//      volume above) | 'dance' (Dancing sim: to come; listens like omni for now). Older projects: from the volume tick.
const MIC_MODES = [
  ['omni', 'Omni', 'Hears every path at full strength from every direction, like a measurement mic'],
  [
    'cardioid',
    'Cardioid',
    'Aimed straight at the back wall, square to it wherever the mic is (then turned by Mic pan): a path arriving at angle θ off the aim is weighted (1 + cos θ) / 2, so sound from behind is nulled; the scattered (diffuse) energy counts a third, as it does for a real cardioid',
  ],
  [
    'volume',
    'Spatial average',
    'Averages over a box of mic positions (a seat, a listening area): the energy mean over 9 across x 9 deep x 3 high points x the density (on the CPU, as many as fit about 10 s, 8 to 50, spread evenly through the box), with the cabinets added at each point first. The three sliders become from-to ranges; drag the mic to move the whole box.',
  ],
  [
    'dance',
    'Binaural Mic',
    'Listens at the ears of the NPCs (one is added when picked; standing still, sitting or dancing, set in this panel): each ear hears as a point on a rigid sphere head (8.75 cm, ears 10 degrees behind square): as an open mic in the bass, the far ear shadowed by the head higher up. Every frame of the clip; the response is the energy mean over all of them, and each ear has its own curve. Without a dancer it listens like omni.',
  ],
].filter(([k]) => k !== 'dance' || !DANCE_OFF);
const micMode = () => {
  const mc = proj.mic || {};
  return MIC_MODES.some(([k]) => k === mc.mode) ? mc.mode : mc.vol && mc.vol.on ? 'volume' : 'omni';
};
/** the cardioid's aim (unit vector, level, straight at the back wall, then panned), or null when it isn't cardioid */
function micAim() {
  return micMode() === 'cardioid' ? micAimVec() : null;
}
/** the way the mic faces whatever its type (the cardioid's aim, the Binaural Mic's head): level, straight at the back
 *  wall, square to it wherever the mic is, then turned by Mic pan (+ toward the right-hand wall as you face it) */
function micAimVec() {
  if (!room || !proj.mic) return null;
  const pan = ((+proj.mic.pan || 0) * Math.PI) / 180;
  return [(room.side || 1) * Math.cos(pan), 0, Math.sin(pan)];
}
/** the sweet spot: where it makes an equilateral triangle with the two cabinets (or copies) nearest the back wall's
 *  corners (the two furthest apart when there's no room), out into the room, at the height of their middles; and
 *  the pan that faces the middle between them. null when there aren't two. { x, y, z (room), pan } */
function sweetSpot() {
  const sd = (room && room.side) || 1,
    into = -sd,
    pts = []; // (each copy's front face, its middle across, its middle up: [deep, across, up])
  const list = (proj.cabs.length ? proj.cabs.map((d, i) => (i === proj.active ? design : d)) : [design]).filter(
    (d) => d && !d.hidden,
  );
  for (const d of list) {
    const b = boxOf(d);
    if (b)
      for (const q of placesOf(d))
        pts.push([(sd > 0 ? b.x0 : b.x1) + (+q.x || 0), cabZ(d) + (+q.z || 0), (b.y0 + b.y1) / 2 + (+q.y || 0)]);
  }
  if (pts.length < 2) return null;
  const back = room ? room.xw : sd > 0 ? Math.max(...pts.map((p) => p[0])) : Math.min(...pts.map((p) => p[0])),
    W2 = room ? room.Wr / 2 : 1e6,
    dist = (p, z) => Math.hypot(p[0] - back, p[1] - z),
    nearest = (z, not) => pts.filter((p) => p !== not).sort((p, q) => dist(p, z) - dist(q, z))[0];
  const A = nearest(-W2),
    B = A && nearest(W2, A);
  if (!A || !B) return null;
  const L = Math.hypot(B[0] - A[0], B[1] - A[1]);
  if (L < 1) return null;
  let n = [-(B[1] - A[1]) / L, (B[0] - A[0]) / L];
  if (n[0] * into < 0) n = [-n[0], -n[1]]; // (out into the room)
  const M = [(A[0] + B[0]) / 2, (A[1] + B[1]) / 2],
    h = (L * Math.sqrt(3)) / 2,
    x = M[0] + n[0] * h,
    z = M[1] + n[1] * h;
  return {
    x,
    y: (A[2] + B[2]) / 2,
    z,
    pan: Math.round(((Math.atan2(M[1] - z, sd * (M[0] - x)) * 180) / Math.PI) * 10) / 10,
  };
}
/** Sweet-Spot (the button): the mic to the sweet spot, facing the middle between the two; its height kept */
function micSweetSpot() {
  const mc = proj.mic,
    sp = room && mc ? sweetSpot() : null;
  if (!sp) return false;
  mc.x = sp.x;
  mc.z = sp.z;
  mc.zRoom = 1;
  mc.auto = false;
  mc.pan = sp.pan;
  return true;
}
/** the cardioid drawn around the mic (offsets in mm, room axes x y z): its pickup, (1 + cos) / 2 x R, in the upright plane
 *  through the aim (vert) and in the level plane (flat), and the aim arrow's tip */
function cardioidShape(aim, R) {
  const N = 72,
    up = [0, 1, 0],
    d = aim[1],
    e2 = [up[0] - aim[0] * d, up[1] - aim[1] * d, up[2] - aim[2] * d],
    l2 = Math.hypot(...e2) || 1;
  const ev = e2.map((q) => q / l2),
    hl = Math.hypot(aim[0], aim[2]) || 1,
    ah = [aim[0] / hl, 0, aim[2] / hl],
    eh = [-ah[2], 0, ah[0]];
  const loop = (a, b) =>
    Array.from({ length: N + 1 }, (_, i) => {
      const t = (i / N) * 2 * Math.PI,
        r = (R * (1 + Math.cos(t))) / 2;
      return [0, 1, 2].map((k) => r * (Math.cos(t) * a[k] + Math.sin(t) * b[k]));
    });
  return { vert: loop(aim, ev), flat: loop(ah, eh), tip: aim.map((q) => q * R * 1.25) };
}
function setMicMode(m) {
  const mc = proj.mic,
    was = micMode();
  // (the mic keeps its place whatever its type: Spatial average centres it in its box while it's on, and puts it back after)
  if (m === 'volume' && was !== 'volume') mc.fixedAt = { x: mc.x, y: mc.y, z: micZAbs() };
  else if (m !== 'volume' && was === 'volume' && mc.fixedAt) {
    Object.assign(mc, mc.fixedAt);
    delete mc.fixedAt;
  }
  mc.mode = m;
  npcEarClamp();
  if (m === 'dance' && !(proj.npcs || []).length && !DANCE_OFF) micAddNpc(); // (NPC: someone to listen with)
  if (m === 'volume' && room && room.floor) {
    // the box to start with: across, the middle two thirds of the room's width; deep, as far again, from 1 m out from
    // the front of the closest cabinet; 2 ft high around the mic's height
    if (!mc.vol || !mc.vol.v2) {
      const W = room.Wr,
        d0 = micWallLw() + 1000,
        hv = Math.max(0, mc.y - room.yf),
        Hh = room.ceil ? room.H : 1e9,
        r2 = (v) => Math.round(v * 10) / 10;
      mc.vol = {
        ...(mc.vol || {}),
        v2: 1,
        z: [r2(-W / 3), r2(W / 3)],
        d: [r2(d0), r2(d0 + (2 * W) / 3)],
        h: [r2(Math.max(0, hv - 304.8)), r2(Math.min(Hh, hv + 304.8))],
      };
    }
    mc.vol.on = true;
    volCentre();
  } else if (mc.vol) mc.vol.on = false;
  roomUpdate();
  simulate();
  saveProject();
  refreshLegend(); // (the Mic Type picked shows as picked)
  draw();
  npcKick(); // the NPCs show (and dance) only with Dancing sim
}
const BNC_MAX = 20; // the Bounces slider's top (the per-surface hit tables, RNP, hold up to 23)
/** Bounces (Mic bar slider, 0 to 10; 0: the direct sound only): an older project's 1-16 setting carries over, up to 10 */
const micBounces = () => {
  const mc = proj.mic || {},
    b = mc.bounces != null ? +mc.bounces : mc.order != null ? +mc.order : 10;
  return Math.max(0, Math.min(BNC_MAX, Math.round(isFinite(b) ? b : 10)));
};
/** the bounce counts the response is averaged over (proj.mic.orders; all of them when unset): the room is summed with
 *  every path of up to that many reflections, once per count, and those responses are averaged (the energy mean, each
 *  counting the same). Where the sum is cut off moves with the count, so the average smooths that out. */
const micOrders = () => [Math.min(micBounces(), room && room.rotated ? rotMaxB() : BNC_MAX)]; // the bounce counts summed (the code can average several; the Mic bar sets one); a room with turned walls, up to rotMaxB()
/** a room with a turned wall is traced exactly, wall by wall, up to this many bounces (26-ears.js: rotPaths) */
// (a room with turned walls is traced exactly on the CPU, a mic point at a time, about 2.7 times longer for each bounce:
// 8 bounces with the GPU summing the paths, 4 with the CPU doing both)
const rotMaxB = () => (gpuWanted() ? 8 : 4);
const maxOrder = () => {
  const o = micOrders();
  return o[o.length - 1];
};
let micPtsMemo = null;
/** the mic samples to average: each point (the volume's, evenly spread end to end: on the GPU 9 across the room x 9
 *  out from the back wall x 3 up the room's height x the density, on the CPU cpuVolN() points spread evenly through
 *  it; 1 where a range is a single value; or the mic itself) at each ticked bounce count, point by point with the counts inside. pts.nP: points,
 *  pts.nO: bounce counts. null for one point at one bounce count. */
function micPts() {
  if (!room) return null;
  const ords = micOrders(),
    vol = volOn();
  const dance = danceOn();
  if (!vol && !dance && ords.length < 2) return null;
  const mc = proj.mic,
    v = mc.vol,
    g = gpuWanted() && !room.rotated, // (a turned room's points are traced one by one on the CPU: its small grid)
    into = -(room.side || 1),
    sz = cabZ(subCab());
  const mk = JSON.stringify([
    vol && [v.z, v.d, v.h, v.mult],
    vol && !g && cpuVolN(ords), // (the CPU's point count)
    dance && proj.npcs,
    dance && (proj.npcs || []).some((q) => q.kind === 'sit') && couchSeat(),
    g,
    ords,
    mc.x,
    mc.y,
    micZAbs(),
    room.xw,
    room.side,
    room.yf,
    sz,
    room.rotated, // (the dance sampled more coarsely)
    dance && mc.pan, // (the Binaural Mic faces the cardioid's way)
  ]);
  if (micPtsMemo && micPtsMemo.mk === mk) return micPtsMemo.pts;
  let base = [{ x: mc.x, y: mc.y, z: micZAbs() }],
    mid = null; // (the point whose phase the average carries: the middle one)
  if (vol) {
    const ax = (r, n) =>
      Math.abs(r[1] - r[0]) < 1
        ? [(r[0] + r[1]) / 2]
        : Array.from({ length: n }, (_, i) => r[0] + ((r[1] - r[0]) * i) / (n - 1));
    const at = (zz, dd, hh) => ({ x: room.xw + into * dd, y: room.yf + hh, z: zz }); // (from the room's centre)
    base = [];
    if (g) {
      const [nz, nd, nh] = volGrid(v.mult);
      for (const zz of ax(v.z, nz))
        for (const dd of ax(v.d, nd)) for (const hh of ax(v.h, nh)) base.push(at(zz, dd, hh));
    } else {
      // the CPU: as many points as fit about 10 s, the box's middle first, then spread evenly through it (a Halton
      // sequence: no two on the same plane, so a room mode's peaks and nulls don't line up with them as a grid's do)
      const n = cpuVolN(ords),
        hal = (i, b) => {
          let f = 1,
            r = 0;
          for (; i > 0; i = Math.floor(i / b)) r += (f /= b) * (i % b);
          return r;
        },
        lerp = (r, u) => r[0] + (r[1] - r[0]) * u;
      base.push(at(lerp(v.z, 0.5), lerp(v.d, 0.5), lerp(v.h, 0.5)));
      for (let i = 1; i < n; i++) base.push(at(lerp(v.z, hal(i, 2)), lerp(v.d, hal(i, 3)), lerp(v.h, hal(i, 5))));
      mid = 0;
    }
  }
  const pts = [];
  if (dance) base = danceEars(); // Dancing sim: a cardioid at each ear of each dancer, through the dance
  for (const p of base) {
    const pk = sKey(p);
    for (const o of ords)
      pts.push({
        x: p.x,
        y: p.y,
        z: p.z,
        an: p.an,
        el: p.el,
        fw: p.fw,
        sg: p.sg,
        who: p.who,
        side: p.side,
        o,
        k: pk + '|' + o,
      });
  }
  pts.nP = base.length;
  pts.nO = ords.length;
  pts.mid = mid != null ? mid : base.length >> 1;
  if (dance) {
    // Dancing sim: which samples are each NPC's left and right ear (each one a mic that moves with the dance)
    const g = new Map();
    pts.forEach((q, i) => {
      const key = q.who + q.side;
      if (!g.has(key)) g.set(key, { who: q.who, side: q.side, idx: [] });
      g.get(key).idx.push(i);
    }); // idx: that ear's samples in clip order
    pts.ears = [...g.values()].sort((a, b) => a.who - b.who || (a.side === 'L' ? -1 : 1));
  }
  micPtsMemo = { mk, pts };
  return pts;
}
/** how many points the CPU averages a Spatial average over: as many as fit about 10 s of work, 8 to 50. The work is
 *  the paths (each source's mirror images within the bounce count, as micImgs lays them out) x the frequencies, about
 *  0.2 us each here, for every cabinet; a turned room with the GPU summing costs the CPU only its tracing (about 85 ms
 *  a point at 8 bounces, 2.7 times that for each bounce more, for 8 sources) */
function cpuVolN(ords) {
  const o = Math.max(...ords),
    rm = room,
    geo = curGeo,
    nSrc = geo ? geo.filter(Boolean).length * (geo.copies || [0]).length : 8,
    nCab = Math.max(1, (proj.cabs || []).filter((d) => d && !d.hidden).length);
  let msPt;
  if (rm.rotated && gpuWanted()) msPt = 85 * Math.pow(2.7, o - 8) * (nSrc / 8) * nCab;
  else {
    // images per source: per axis, a pair of walls has one image with no bounce and two for each count after
    const ax = (a, b) => (a && b ? (k) => (k ? 2 : 1) : a || b ? (k) => (k <= 1 ? 1 : 0) : (k) => (k ? 0 : 1));
    const X = ax(rm.wall, rm.front),
      Y = ax(rm.floor, rm.ceil),
      Z = ax(rm.left, rm.right);
    let im = 0;
    for (let a = 0; a <= o; a++)
      for (let b = 0; a + b <= o; b++) for (let c = 0; a + b + c <= o; c++) im += X(a) * Y(b) * Z(c);
    msPt = im * nSrc * nCab * FREQS.length * 2e-4;
  }
  return Math.max(8, Math.min(50, Math.floor(10000 / msPt)));
}
/** the current samples, when packed per-sample pressures of n samples belong to them */
const volOf = (n) => (micPtsMemo && micPtsMemo.pts.length === n ? micPtsMemo.pts : null);
/** the GPU grid for a density multiplier on the number of points (x1 = 9 x 9 x 3 = 243): the same shape, scaled */
const VOL_MULTS = [0.125, 0.25, 0.5, 1, 2, 4, 8];
function volGrid(mult) {
  const k = Math.cbrt(+mult || 1);
  return [Math.max(2, Math.round(9 * k)), Math.max(2, Math.round(9 * k)), Math.max(1, Math.round(3 * k))];
}
/** the mic itself (its distance and time reference) sits at the middle of its volume */
function volCentre() {
  const v = proj.mic.vol,
    mc = proj.mic;
  if (!v || !room) return;
  mc.x = room.xw - ((room.side || 1) * (v.d[0] + v.d[1])) / 2;
  mc.y = room.yf + (v.h[0] + v.h[1]) / 2;
  mc.z = (v.z[0] + v.z[1]) / 2;
  mc.auto = false;
}
const posKey = (p) => `${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)}`;
const sKey = (p) =>
  posKey(p) +
  (p.an != null
    ? '@' + p.an.toFixed(4) + ',' + (p.el || 0).toFixed(4) + (p.fw ? '>' + p.fw.join(',') + ',' + p.sg : '')
    : ''); // a mic point, with its own cardioid's aim (an ear)
/** Dancing sim: there's a dancer to listen with */
const danceOn = () => micMode() === 'dance' && !!room && (proj.npcs || []).some((n) => !n.hidden && npcClip(n));
/** an NPC's two ears at pose P: on its head, a sphere of radius HEAD_A at the middle of the head, 100 degrees round from
 *  the nose to each side (10 behind square, where ears are), turning, nodding and tilting with the head (its frame from
 *  the eyes and the crown). an, el: the ear's outward direction as an angle round the level plane (x toward z) and up
 *  from it, rounded to the steps the GPU carries (earQuant); each hears as a point on a rigid sphere (headMag). */
function npcEars(P) {
  const hc = [0, 1, 2].map((k) => (P.head[k] + P.crown[k]) / 2),
    sub = (a, b) => a.map((v, k) => v - b[k]),
    nrm = (a) => {
      const l = Math.hypot(...a) || 1;
      return a.map((v) => v / l);
    },
    dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const r = nrm(sub(P.rEye, P.lEye)); // the head's right
  let f = sub(
    P.lEye.map((v, k) => (v + P.rEye[k]) / 2),
    hc,
  );
  f = nrm(f.map((v, k) => v - dot(f, r) * r[k])); // where the nose points, square to the right
  const c = Math.cos((100 * Math.PI) / 180),
    s = Math.sin((100 * Math.PI) / 180),
    R = HEAD_A * 1000,
    axA = (earAxisDeg() * Math.PI) / 180;
  return [1, -1].map((sg) => {
    const e = nrm([0, 1, 2].map((k) => c * f[k] + sg * s * r[k])),
      q = earQuant(Math.atan2(e[2], e[0]), Math.asin(Math.max(-1, Math.min(1, e[1]))));
    return {
      x: hc[0] + R * e[0],
      y: hc[1] + R * e[1],
      z: hc[2] + R * e[2],
      an: q.an,
      el: q.el,
      side: sg > 0 ? 'R' : 'L',
      fw: f.map((v) => Math.round(v * 1e4) / 1e4),
      sg,
      ax: nrm([0, 1, 2].map((k) => Math.cos(axA) * f[k] + sg * Math.sin(axA) * r[k])), // (where it hears best: its arrow)
    }; // fw: where the nose points (the outer ear's frame)
  });
}
/** an ear's direction, rounded to what the GPU carries in one number: 4096 steps round, 2048 up (about 0.09 degrees) */
function earQuant(an, el) {
  const qa = ((Math.round((an / (2 * Math.PI)) * 4096) % 4096) + 4096) % 4096,
    qe = Math.round(((el + Math.PI / 2) / Math.PI) * 2048);
  return { an: (qa / 4096) * 2 * Math.PI, el: (qe / 2048) * Math.PI - Math.PI / 2, code: 10 + qa * 2049 + qe };
}
const earDir = (an, el) => [Math.cos(el) * Math.cos(an), Math.sin(el), Math.cos(el) * Math.sin(an)];
/** how many frames apart the ears are sampled: every frame on the GPU, every half second on the CPU */
// (on the GPU every frame; on the CPU two a second; turned walls, traced exactly on the CPU, eight poses through the clip)
const npcStep = (c) =>
  room && room.rotated
    ? Math.max(1, Math.round(c.fps / 2), Math.ceil(npcLoopLen(c) / 8))
    : gpuWanted()
      ? 1
      : Math.max(1, Math.round(c.fps / 2));
/** every NPC's ears through its clip (the mic points Dancing sim averages over, and the live curves step through) */
function danceEars() {
  const out = [];
  for (const n of proj.npcs || []) {
    if (n.hidden) continue;
    const c = npcClip(n);
    if (!c) continue;
    const step = npcStep(c);
    const who = proj.npcs.indexOf(n);
    for (let fi = 0; fi < (n.kind === 'static' ? 1 : npcLoopLen(c)); fi += step) {
      // (standing still: one pose)
      const P = npcPose(n, fi);
      if (P) out.push(...npcEars(P).map((e) => Object.assign(e, { who })));
    }
  }
  return out;
}
/** a sample's key in the GPU's results: its spot and bounce count (the mic itself at the highest count: 'c') */
const ptKey = (pt) => (pt ? pt.k || posKey(pt) + '|' + (pt.o || maxOrder()) : 'c' + maxOrder());
// Per-sample pressures are kept packed, one Float64Array per frequency: [re0, im0, re1, im1, ...]
/** the energy mean over the samples, carrying the phase of the middle point at the highest bounce count */
function rmsF(a) {
  const n = a.length >> 1,
    P = volOf(n);
  let e = 0;
  for (let i = 0; i < a.length; i++) e += a[i] * a[i];
  const m = Math.sqrt(e / n),
    c = P ? P.mid * P.nO + P.nO - 1 : n >> 1,
    cr = a[2 * c],
    ci = a[2 * c + 1],
    cm = Math.hypot(cr, ci);
  return cm > 0 ? { r: (cr / cm) * m, i: (ci / cm) * m } : { r: m, i: 0 };
}
/** Dancing sim: each NPC's ears as moving mics, from packed per-sample pressures P (per frequency): one curve per ear,
 *  the response where that ear is at the clip's current frame (dB SPL), plus dB added to every value */
function earSeries(P, x, dB) {
  const pts = micPts();
  if (!pts || !pts.ears || !P || !P.length || P[0].length !== 2 * pts.length) return [];
  return pts.ears.map((g) => {
    const n = proj.npcs[g.who] || {},
      col = NPC_COLS[g.who % NPC_COLS.length],
      c = npcClip(n);
    const k = c ? Math.floor(npcFrameOf(c) / npcStep(c)) % g.idx.length : 0,
      i = g.idx[k];
    const y = P.map(
      (a) => 10 * Math.log10((a[2 * i] * a[2 * i] + a[2 * i + 1] * a[2 * i + 1]) / 4e-10 + 1e-20) + (dB || 0),
    );
    return {
      x,
      y,
      color: col,
      width: 1.3,
      dash: g.side === 'L' ? [5, 3] : [],
      label: `${n.name || 'Mic'} · ${g.side === 'L' ? 'left' : 'right'} ear (now)`,
    };
  });
}
/** every point times the complex number z */
function mulF(a, z) {
  const o = new Float64Array(a.length);
  for (let i = 0; i < a.length; i += 2) {
    o[i] = a[i] * z.r - a[i + 1] * z.i;
    o[i + 1] = a[i] * z.i + a[i + 1] * z.r;
  }
  return o;
}
/** the standard deviation (dB) of the points' levels (each point's level: its energy mean over the bounce counts) */
function sdF(a) {
  const n = a.length >> 1,
    P = volOf(n),
    nO = P ? P.nO : 1,
    nP = n / nO;
  let m = 0,
    m2 = 0;
  for (let p = 0; p < nP; p++) {
    let e = 0;
    for (let k = 0; k < nO; k++) {
      const i = 2 * (p * nO + k);
      e += a[i] * a[i] + a[i + 1] * a[i + 1];
    }
    const L = 10 * Math.log10(e / nO + 1e-30);
    m += L;
    m2 += L * L;
  }
  m /= nP;
  return Math.sqrt(Math.max(0, m2 / nP - m * m));
}
/** how much the level varies over the volume's points: per frequency, the standard deviation of their levels (dB),
 *  drawn as a band of +-1 sigma around the averaged curve y. sd: worked out already, or from the packed points P */
function volSpread(P, x, y, color, sdIn) {
  const sd = sdIn || P.map(sdF);
  return {
    x,
    y: y.slice(),
    sd: sd.slice(),
    lo: y.map((v, i) => v - sd[i]),
    hi: y.map((v, i) => v + sd[i]),
    band: true,
    color,
    label: 'Spread over the volume (±1 std dev)',
    key: 'volspread',
  };
}
/** the GPU's results for this geo at f that hold all these samples: where each one is (looked up once per sample list) */
function roomEntry(geo, f, pts) {
  const L = TCACHE.get(tKey(geo));
  if (!L) return null;
  for (const e of L) {
    const fi = e.fIndex.get(f);
    if (fi == null) continue;
    if (!e.ix || e.ix.pts !== pts) {
      let ix = new Int32Array(pts.length);
      for (let q = 0; q < pts.length; q++) {
        const m = e.pIndex.get(ptKey(pts[q]));
        if (m == null) {
          ix = null;
          break;
        }
        ix[q] = m;
      }
      e.ix = { pts, ix };
    }
    if (!e.ix.ix) continue;
    return { d: e.data, fi, nF: e.nF, nR: e.nR, ix: e.ix.ix };
  }
  return null;
}
/** every volume point's pressure at f in one pass (from the GPU's results when they're there), packed */
function micPAll(s, geo, f, pts) {
  const n = pts.length,
    out = new Float64Array(2 * n),
    e = room ? roomEntry(geo, f, pts) : null; // (summed already, on the GPU or by the CPU's room job)
  if (!e) {
    // on the CPU: each point once, every bounce count of it in the same pass over its paths
    for (let q = 0; q < n;) {
      let q2 = q + 1;
      const pk = sKey(pts[q]);
      while (q2 < n && sKey(pts[q2]) === pk) q2++;
      const ords = pts.slice(q, q2).map((p) => p.o || maxOrder()),
        top = Math.max(...ords);
      const ps = micP(
        s,
        geo,
        f,
        { x: pts[q].x, y: pts[q].y, z: pts[q].z, an: pts[q].an, el: pts[q].el, o: top, k: pk + '|' + top },
        ords,
      );
      ps.forEach((p, j) => {
        out[2 * (q + j)] = p.r;
        out[2 * (q + j) + 1] = p.i;
      });
      q = q2;
    }
    return out;
  }
  const d = e.d,
    nR = e.nR,
    nF = e.nF,
    fi = e.fi,
    rad = s.rad,
    hgs = rad.map((r, i) => (geo[i] && geo[i].hz ? hornGain(geo[i].hz, f, true) : 1)); // a horn's forward gain, the same at every point
  for (let q = 0; q < n; q++) {
    let pr = 0,
      pi = 0,
      Ed = 0;
    const base = e.ix[q] * nR * nF * 4;
    for (let i = 0; i < rad.length; i++) {
      const r = rad[i];
      if (!r.p1) continue;
      if (!geo[i]) {
        pr += r.p1.r;
        pi += r.p1.i;
        continue;
      }
      const hg = hgs[i];
      const o = base + (i * nF + fi) * 4,
        tr = d[o] * hg,
        ti = d[o + 1] * hg;
      pr += r.p1.r * tr - r.p1.i * ti;
      pi += r.p1.r * ti + r.p1.i * tr;
      Ed += (r.p1.r * r.p1.r + r.p1.i * r.p1.i) * d[o + 2] * hg * hg;
    }
    if (Ed > 0) {
      const m2 = pr * pr + pi * pi,
        k2 = m2 > 0 ? Math.sqrt((m2 + Ed) / m2) : 0;
      if (m2 > 0) {
        pr *= k2;
        pi *= k2;
      } else pr = Math.sqrt(Ed);
    }
    out[2 * q] = pr;
    out[2 * q + 1] = pi;
  }
  return out;
}
/** a plain moving average over 1/N octave (for a spread that's smoothed along with its curve) */
function smoothLin(x, v, N) {
  if (!N) return v;
  const half = Math.pow(2, 1 / (2 * N)),
    out = new Array(v.length);
  let lo = 0,
    hi = 0,
    acc = 0,
    cnt = 0;
  for (let i = 0; i < x.length; i++) {
    const a = x[i] / half,
      b = x[i] * half;
    while (hi < x.length && x[hi] <= b) {
      acc += v[hi];
      cnt++;
      hi++;
    }
    while (lo < hi && x[lo] < a) {
      acc -= v[lo];
      cnt--;
      lo++;
    }
    out[i] = cnt ? acc / cnt : v[i];
  }
  return out;
}
const smoothSeries = (q, N) => {
  q.y = smoothDb(q.x, q.y, N);
  if (q.band) {
    q.sd = smoothLin(q.x, q.sd, N);
    q.lo = q.y.map((v, i) => v - q.sd[i]);
    q.hi = q.y.map((v, i) => v + q.sd[i]);
  }
};
/** the mic's sideways position in the room, from its centre (proj.mic.z, and its volume's vol.z: from the room's
 *  centre, so the mic stays put when a cabinet moves; projects saved before kept it from the sub's middle: moved over
 *  once, zRoom marks it done) */
function micZFix() {
  const mc = proj.mic;
  if (!mc || mc.zRoom) return;
  const sz = cabZ(subCab());
  mc.z = sz + (+mc.z || 0);
  if (mc.vol && Array.isArray(mc.vol.z)) mc.vol.z = mc.vol.z.map((v) => v + sz);
  mc.zRoom = 1;
}
function micZAbs() {
  micZFix();
  return (proj.mic && +proj.mic.z) || 0;
}
/** the mic's sideways distance from the sub's middle (its distance and time reference) */
function micZRel() {
  return micZAbs() - cabZ(subCab());
}
// Surface materials. Gypsum board on studs follows Bradley's measurements (NRC; J. Audio Eng. Soc. 45(4), 1997): a wall
// absorbs most (0.44) at its mass-air-mass resonance f0, falling as (f0/f)^2 above it, plus a small residual from the
// surface (0.045 one layer, 0.06 two layers or an insulated cavity), less 0.0036 per octave above 100 Hz when painted.
// Below f0 (not measured) it's taken to fall the same way. Other surfaces: Everest's octave values (125 Hz - 2 kHz); a
// wood floor on joists also gets an estimated panel resonance that carries it below 125 Hz.
const MATERIALS = {
  sheetrock: {
    name: 'Sheetrock',
    tip: '1 layer of 1/2" gypsum board each side of 3.5" studs, empty cavity, painted: resonance about 90 Hz (Bradley, NRC 1997)',
    f0: 90,
    hf: 0.045,
    painted: true,
  },
  sheetrockIns: {
    name: 'Sheetrock, insulated',
    tip: '1 layer of 1/2" gypsum each side of 3.5" studs, glass fiber in the cavity, painted: resonance about 64 Hz (Bradley, NRC 1997)',
    f0: 64,
    hf: 0.06,
    painted: true,
  },
  sheetrock2: {
    name: 'Sheetrock, 2 layers',
    tip: '2 layers of 1/2" gypsum each side of 3.5" studs, empty cavity, painted: resonance about 63 Hz (Bradley, NRC 1997)',
    f0: 63,
    hf: 0.06,
    painted: true,
  },
  hardwood: {
    name: 'Hardwood',
    tip: 'wood floor on joists (Everest), with an estimated panel resonance about 55 Hz below 125 Hz',
    a: [0.15, 0.11, 0.1, 0.07, 0.06],
    f0: 55,
  },
  concrete: { name: 'Concrete', tip: 'poured concrete, sealed or painted', a: [0.01, 0.01, 0.015, 0.02, 0.02] },
};
const BANDS = [125, 250, 500, 1000, 2000],
  MAM_PEAK = 0.44;
const mamPart = (M, f) => (M.f0 ? MAM_PEAK * (f >= M.f0 ? (M.f0 / f) ** 2 : (f / M.f0) ** 2) : 0);
/** a room surface's random-incidence absorption at f */
function alphaOf(m, f) {
  const M = MATERIALS[m] || MATERIALS.sheetrock;
  let hf;
  if (M.a) {
    if (!M.res) M.res = BANDS.map((b, i) => Math.max(0, M.a[i] - mamPart(M, b))); // the published values with the resonance taken out
    const a = M.res;
    if (f <= BANDS[0]) hf = a[0];
    else if (f >= BANDS[4]) hf = a[4];
    else {
      let i = 0;
      while (f > BANDS[i + 1]) i++;
      const t = Math.log(f / BANDS[i]) / Math.log(BANDS[i + 1] / BANDS[i]);
      hf = a[i] + (a[i + 1] - a[i]) * t;
    }
  } else hf = Math.max(0.005, M.hf - (M.painted && f > 100 ? 0.0036 * Math.log2(f / 100) : 0));
  return Math.min(0.95, Math.max(0, mamPart(M, f) + hf));
}
/** the real, locally reacting impedance z (in rho c) whose random-incidence absorption is alpha (Paris' integral; the
 *  hard branch, z above 1.6). A reflection arriving at cos(theta) to the surface's normal then keeps (z cos - 1)/(z cos + 1):
 *  near-normal bounces lose the most, grazing ones the least. */
const Z_TAB = (() => {
  const zs = [],
    as = [],
    n = 200;
  for (let i = 0; i <= 400; i++) {
    const z = 1.6 * Math.pow(2000 / 1.6, i / 400);
    let a = 0;
    for (let k = 0; k < n; k++) {
      const th = (((k + 0.5) / n) * Math.PI) / 2,
        c = Math.cos(th),
        R = (z * c - 1) / (z * c + 1);
      a += (1 - R * R) * Math.sin(2 * th);
    }
    zs.push(z);
    as.push((a * Math.PI) / 2 / n);
  }
  return { zs, as };
})();
function zOf(alpha) {
  const { zs, as } = Z_TAB;
  if (alpha >= as[0]) return zs[0];
  if (alpha <= as[as.length - 1]) return zs[zs.length - 1];
  let lo = 0,
    hi = as.length - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (as[mid] > alpha) lo = mid;
    else hi = mid;
  }
  return zs[lo] + ((zs[hi] - zs[lo]) * (alpha - as[lo])) / (as[hi] - as[lo]);
}
const RNB = 192,
  RNP = 24; // reflection-angle bins (0.03 dB from the exact angle), and hit counts per surface tabulated
// ---- one bounce off a surface as a spherical wave (Weyl - van der Pol): Q = R + (1 - R) F(w), R the plane-wave
// reflection (z cos - 1) / (z cos + 1) and w = (cos + 1/z) sqrt(i k d / 2) the numerical distance (d the image path,
// k the wavenumber). Near grazing R goes to -1, and the plane-wave image would cancel the direct sound; F keeps a nearly
// rigid surface doubling it, as measured over ground (Embleton, Piercy & Olson, JASA 59, 1976). z is real here, so
// w = s (1 + i), s = (cos + 1/z) sqrt(k d) / 2, and F is one table over s: F = 1 + i sqrt(pi) w W(w), W the Faddeeva
// function, by its power series up to |w| = 4 and Laplace's continued fraction past it.
const GW_DS = 0.01,
  GW_N = 2001; // (s from 0 to 20; past it the asymptotic series)
const GW = (() => {
  const t = new Float64Array(2 * GW_N),
    SP = Math.sqrt(Math.PI);
  for (let k = 0; k < GW_N; k++) {
    const s = k * GW_DS,
      z = { r: s, i: s };
    let W;
    if (Math.hypot(z.r, z.i) <= 4) {
      // sum over n of (i z)^n / Gamma(n / 2 + 1), the even and odd terms each by the last of theirs
      const iz = { r: -z.i, i: z.r },
        iz2 = HC.mul(iz, iz);
      let te = { r: 1, i: 0 },
        to = HC.scl(iz, 2 / SP);
      W = HC.add(te, to);
      for (let n = 2; n < 400; n++) {
        if (n % 2 === 0) {
          te = HC.scl(HC.mul(te, iz2), 2 / n);
          W = HC.add(W, te);
        } else {
          to = HC.scl(HC.mul(to, iz2), 2 / n);
          W = HC.add(W, to);
        }
        if (n > 2 * (z.r * z.r + z.i * z.i) + 10 && HC.abs(te) + HC.abs(to) < 1e-16 * HC.abs(W)) break;
      }
    } else {
      // i / sqrt(pi) / (z - (1/2) / (z - (2/2) / (z - (3/2) / ...)))
      let d = z;
      for (let m = 80; m >= 1; m--) d = HC.sub(z, HC.scl(HC.div({ r: 1, i: 0 }, d), m / 2));
      W = HC.div({ r: 0, i: 1 / SP }, d);
    }
    const F = HC.add({ r: 1, i: 0 }, HC.mul({ r: 0, i: SP }, HC.mul(z, W)));
    t[2 * k] = F.r;
    t[2 * k + 1] = F.i;
  }
  return t;
})();
/** the ground wave's F at s (see GW) */
function gwF(s) {
  if (!(s < GW_DS * (GW_N - 1))) {
    const s2 = s * s;
    return { r: 3 / (16 * s2 * s2), i: 1 / (4 * s2) };
  }
  const x = s / GW_DS,
    i = Math.min(GW_N - 2, Math.floor(x)),
    a = x - i;
  return { r: GW[2 * i] * (1 - a) + GW[2 * i + 2] * a, i: GW[2 * i + 1] * (1 - a) + GW[2 * i + 3] * a };
}
/** one bounce off a surface of impedance z (in rho c) at angle bin b, wavenumber k, image path d (m): Q (complex) */
function bounceQ(z, b, k, d) {
  const cs = (b + 0.5) / RNB,
    R = (z * cs - 1) / (z * cs + 1),
    F = gwF(((cs + 1 / z) * Math.sqrt(k * d)) / 2);
  return { r: R + (1 - R) * F.r, i: (1 - R) * F.i };
}
/** a flat piston's far-field pattern 2 J1(x) / x, x = ka sin(theta), tabulated */
const PIST = (() => {
  const t = new Float64Array(4001);
  for (let i = 0; i <= 4000; i++) {
    const x = i / 100;
    t[i] = x < 1e-6 ? 1 : (2 * HC.besselJ1(x)) / x;
  }
  return t;
})();
