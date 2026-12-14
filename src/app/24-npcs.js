// src/app/24-npcs.js: NPC mics (dancers and sitters: clips, poses, seats, couches) and acoustic panels (absorbers),
// removing cabinets.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- NPC mics: dancers in the room (proj.npcs)
// Each is { name, clip, d: out from the back wall, z: sideways from the sub's middle (mm), face: degrees (0 = facing the
// speakers, + turned toward the right-hand wall), hidden }. The clip is joint paths exported from Blender (30 fps, mm,
// x the dancer's right, y forward, z up, from the dancer's root); it plays in a loop in the drawing and in 3-D.
const NPC_CLIPS = window.NPC_CLIPS || {};
const NPC_EDGES = [
  ['hips', 'chest'],
  ['chest', 'neck'],
  ['neck', 'head'],
  ['head', 'crown'],
  ['neck', 'clav'],
  ['clav', 'lSho'],
  ['clav', 'rSho'],
  ['lSho', 'lElb'],
  ['lElb', 'lWri'],
  ['rSho', 'rElb'],
  ['rElb', 'rWri'],
  ['hips', 'lHip'],
  ['hips', 'rHip'],
  ['lHip', 'lKnee'],
  ['lKnee', 'lAnk'],
  ['lAnk', 'lToe'],
  ['rHip', 'rKnee'],
  ['rKnee', 'rAnk'],
  ['rAnk', 'rToe'],
];
var DANCE_OFF = false; // (true: the NPC pickup and its people taken out, the code kept)
const NPC_MAX = 2; // NPC Mics in a project, for now
const NPC_COLS = ['#b48cf0', '#3fbf9f', '#f0a04b', '#e0607e']; // each NPC's own colour: its figure, ear arrows, tab and ear curves
const npcCol = (n) => NPC_COLS[Math.max(0, (proj.npcs || []).indexOf(n)) % NPC_COLS.length];
const NPC_LEGS = new Set(['lHip', 'lKnee', 'lAnk', 'lToe', 'rHip', 'rKnee', 'rAnk', 'rToe']);
const NPC_KINDS = {
  dance: { clips: ['dance01f03', 'dance01f01'], label: 'Dancing', what: 'Astral Lounge Dance 01' },
  sit: { clips: ['couchM01', 'couchM02'], label: 'Sitting', what: 'Couch (M)' },
};
/** a clip of this kind that no other NPC is using (each NPC moves its own way) */
function npcFreeClip(kind, n) {
  const used = new Set((proj.npcs || []).filter((q) => q !== n).map((q) => q.clip)),
    L = NPC_KINDS[kind].clips;
  return L.find((c) => !used.has(c) && NPC_CLIPS[c]) || L[0];
}
/** switch an NPC between dancing (free to place) and sitting (on the couch, beside any other sitter) */
function setNpcKind(n, kind) {
  if (!n || (n.kind || 'dance') === kind) return;
  if (kind === 'sit' && !couchSeat()) {
    flash('Add a couch (+ Panel) for it to sit on.');
    return;
  }
  if (kind === 'sit')
    n.danceAt = { d: n.d, z: n.z, face: n.face }; // remember where it was dancing
  else if (n.danceAt) {
    Object.assign(n, n.danceAt);
    delete n.danceAt;
  } // back to that spot
  else if (n.kind === 'sit' && room) {
    const seat = couchSeat();
    if (seat) {
      const sp = seatSpot(n, seat);
      n.d = sp.d;
      n.z = sp.z;
      n.face = Math.round(sp.face);
    }
  } // never danced: stands up where it sat
  n.kind = kind;
  n.clip = npcFreeClip(kind, n);
  n.lift = 0;
  npcT0 = performance.now();
  sig3 = '';
  saveProject();
  renderCabTabs();
  refreshLegend();
  draw();
  npcKick();
  npcMoved();
}
/** the fingers: from the wrist to each knuckle, then its three bones to the tip (thinner than the limbs) */
const NPC_FINGERS = ['l', 'r'].flatMap((sd) =>
  ['Th', 'In', 'Mi', 'Ri', 'Pi'].flatMap((f) => [
    [sd + 'Wri', sd + f + '0'],
    [sd + f + '0', sd + f + '1'],
    [sd + f + '1', sd + f + '2'],
    [sd + f + '2', sd + f + '3'],
  ]),
);
/** the bones a clip has: the body, plus the fingers when the clip carries them (older ones end at a hand point) */
const npcEdges = (c) =>
  c && c.ix && c.ix.lTh0 != null
    ? NPC_EDGES
    : NPC_EDGES.concat([
        ['lWri', 'lHand'],
        ['rWri', 'rHand'],
      ]);
let activeNpc = null,
  npcPlay = true,
  npcT0 = performance.now(),
  npcHeld = 0,
  npcRaf = 0,
  npcLastF = -1;
const npcSel = () => (activeNpc != null && proj.npcs && proj.npcs[activeNpc]) || null;
const npcShown = () => micOn() && micMode() === 'dance'; // the NPCs are drawn (and heard) only with Pickup → NPC
/** the clip, with its joint lookup and its average spot (so the dancer stays centred on where it's placed) */
function npcClip(n) {
  const c = NPC_CLIPS[n.clip];
  if (!c) return null;
  if (!c.ix) {
    c.ix = {};
    c.joints.forEach((j, i) => {
      c.ix[j] = i;
    });
    const h = c.ix.hips;
    let sx = 0,
      sy = 0,
      sz = 0;
    c.frames.forEach((f) => {
      sx += f[3 * h];
      sy += f[3 * h + 1];
      sz += f[3 * h + 2];
    });
    c.cx = sx / c.frames.length;
    c.cy = sy / c.frames.length;
    c.hz = sz / c.frames.length; // where it is on average, and its hips' height
  }
  return c;
}
const npcTime = () => (npcPlay ? (performance.now() - npcT0) / 1000 : npcHeld);
/** frames in one loop: the clip's last frame repeats its first, so it's left out */
const npcLoopLen = (c) => {
  if (c.loopN == null) {
    const a = c.frames[0],
      b = c.frames[c.frames.length - 1];
    c.loopN = c.frames.length - (a.every((v, i) => Math.abs(v - b[i]) <= 2) ? 1 : 0);
  }
  return c.loopN;
};
const npcFrameOf = (c) => Math.floor(npcTime() * c.fps) % npcLoopLen(c);
/** NPC pickup: the mic's height is the NPCs' ears (standing), 5 to 7 ft; the NPCs are scaled to it */
const NPC_EAR = [1524, 2133.6];
function npcEarClamp() {
  const mc = proj.mic;
  if (mc && room && micMode() === 'dance') mc.y = room.yf + clamp(mc.y - room.yf, NPC_EAR[0], NPC_EAR[1]);
}
/** how much the NPCs are scaled: the first dance clip's ears (its head's middle, on average) at the mic's height */
function npcScale() {
  const c = npcClip({ clip: NPC_KINDS.dance.clips[0] }),
    mc = proj.mic;
  if (!c || !mc || !room) return 1;
  if (c.earH == null) {
    const h = c.ix.head,
      k = c.ix.crown;
    c.earH = c.frames.reduce((a, f) => a + (f[3 * h + 2] + f[3 * k + 2]) / 2, 0) / c.frames.length;
  }
  return c.earH > 0 ? clamp(mc.y - room.yf, NPC_EAR[0], NPC_EAR[1]) / c.earH : 1;
}
/** where the dancer's joints are at frame fi (now, by default), in the room: { joint: [x, y up, z across] } */
function npcPose(n, fi) {
  const c = npcClip(n);
  if (!c || !room) return null;
  if (n.kind === 'sit') {
    const seat = couchSeat();
    if (seat) n = Object.assign({}, n, seatSpot(n, seat));
  } // a sitter stays on the couch
  const f = c.frames[fi == null ? npcFrameOf(c) : fi],
    sd = room.side || 1,
    ph = ((+n.face || 0) * Math.PI) / 180,
    cs = Math.cos(ph),
    sn = Math.sin(ph);
  const F = [sd * cs, sn],
    Rt = [-sd * sn, cs]; // forward and the dancer's right, as (x, z): facing the speakers at 0
  const ox = room.xw - sd * (+n.d || 0),
    oy = room.yf,
    oz = cabZ(subCab()) + (+n.z || 0),
    P = {};
  // (scaled to the mic's height: a taller or shorter person; a sitter's hips stay on the seat)
  const s = npcScale(),
    hz = c.hz * s,
    lift = n.kind === 'sit' || n.lift ? c.hz + (+n.lift || 0) - hz : 0, // (a sitter's hips where the clip has them, on the seat)
    legK = hz > 0 ? (hz + lift) / hz : 1; // sitting: hips raised (or lowered) onto the seat, legs scaled to reach the floor
  c.joints.forEach((j, i) => {
    const lx = (f[3 * i] - c.cx) * s,
      ly = (f[3 * i + 1] - c.cy) * s,
      z = f[3 * i + 2] * s,
      up = lift ? (NPC_LEGS.has(j) ? z * legK : z + lift) : z;
    P[j] = [ox + lx * Rt[0] + ly * F[0], oy + up, oz + lx * Rt[1] + ly * F[1]];
  });
  return P;
}
/** the first couch in the room: where a sitter's hips go (its seat, a third of the way out from the back, along its
 *  middle) and which way it faces (out from the back), in the room; null when there's no couch */
function couchSeat() {
  if (!room || !room.panels) return null;
  const st = room.panels.find((q) => q.part === 'seat' && q.kind === 'couch' && q._box);
  if (!st) return null;
  const bk = room.panels.find((q) => q.grp === st.grp && q.part === 'back' && q._box),
    b = st._box,
    bb = bk ? bk._box : null;
  const sc = [(b.x0 + b.x1) / 2, b.y1, (b.z0 + b.z1) / 2],
    bc = bb ? [(bb.x0 + bb.x1) / 2, b.y1, (bb.z0 + bb.z1) / 2] : sc;
  const bs = Math.hypot(sc[0] - bc[0], sc[2] - bc[2]) || 1,
    into = bb ? (COUCH_BACK / 2 + 130) / bs : 0; // the hips: 130 mm in front of the back cushion
  let hip = [0, 1, 2].map((k) => bc[k] + (sc[k] - bc[k]) * into),
    fw = [sc[0] - bc[0], 0, sc[2] - bc[2]];
  if (st._rot && b.M) {
    const M = b.M,
      c = b.c,
      mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
    const d = mv([hip[0] - c[0], hip[1] - c[1], hip[2] - c[2]]);
    hip = [c[0] + d[0], c[1] + d[1], c[2] + d[2]];
    fw = mv(fw);
  }
  const L = Math.hypot(fw[0], fw[2]) || 1,
    len = (st.wall === 'back' ? st.w : st.h) || 1500; // its length along the wall
  return {
    name: st.name || 'the couch',
    hip,
    fw: [fw[0] / L, fw[2] / L],
    al: [-fw[2] / L, fw[0] / L],
    len,
    top: b.y1 - room.yf,
  };
}
function addNpc() {
  if ((proj.npcs || []).length >= NPC_MAX) {
    flash('Two mics at most for now.');
    return;
  }
  // (no questions: a dancing mic where the mic is; the pickup stays as it was, omni by default, and Sitting or another
  // clip is picked in its bar under the graph)
  placeNpc('dance');
}
/** how many places a couch has: one per 700 mm of its length */
const couchSeats = (seat) => Math.max(1, Math.floor(seat.len / 700));
/** which place an NPC sits in: its chosen one, or (none chosen) spread out with the other sitters, nearest place */
function seatOf(n, seat) {
  const N = couchSeats(seat);
  if (n.seat != null) return Math.max(0, Math.min(N - 1, Math.round(n.seat)));
  const sit = (proj.npcs || []).filter((q) => q.kind === 'sit'),
    k = Math.max(0, sit.indexOf(n)),
    m = sit.length;
  return Math.max(0, Math.min(N - 1, Math.round(((k + 0.5) / m) * N - 0.5)));
}
/** a sitter's spot on the couch: out from the back wall, off centre, facing, and how far its hips are raised */
function seatSpot(n, seat) {
  const sd = room.side || 1,
    N = couchSeats(seat);
  const off = ((seatOf(n, seat) - (N - 1) / 2) * seat.len) / N,
    hx = seat.hip[0] + seat.al[0] * off,
    hz = seat.hip[2] + seat.al[1] * off; // the middle of its place along the couch
  return {
    d: (room.xw - hx) / sd,
    z: hz - cabZ(subCab()),
    face: (Math.atan2(seat.fw[1], sd * seat.fw[0]) * 180) / Math.PI,
    lift: 0,
  }; // the NPC as the clip has it (feet on the floor); the couch's seat is set to fit it
}
function placeNpc(kind, seat) {
  const mc = proj.mic || {},
    sd = room ? room.side || 1 : 1,
    k = (proj.npcs || []).length,
    K = NPC_KINDS[kind];
  const n = {
    name: k ? `Mic ${k + 1}` : 'Mic',
    kind,
    clip: npcFreeClip(kind, null),
    d: room && isFinite(mc.x) ? Math.max(300, -sd * (mc.x - room.xw)) : 2500,
    z: +mc.z || 0,
    face: 0,
  };
  if (kind === 'sit' && seat && room) Object.assign(n, seatSpot(n, seat)); // on the seat, facing out of the couch (and it follows the couch)
  (proj.npcs || (proj.npcs = [])).push(n);
  activeNpc = proj.npcs.length - 1;
  activePan = null;
  npcT0 = performance.now();
  saveProject();
  renderCabTabs();
  refreshLegend();
  sig3 = '';
  draw();
  npcKick();
  npcMoved();
  flash(
    `Added “${n.name}”: ${(NPC_CLIPS[n.clip] || {}).name || K.what}${kind === 'sit' && seat ? ` on “${seat.name}”` : ''}. Its position and facing are under the graph.`,
  );
}
/** a dancer moved, turned, came or went: Dancing sim listens again */
function npcMoved() {
  if (micMode() === 'dance') {
    simulate();
    refreshLegend();
  }
}
function selectNpc(i) {
  activeNpc = i;
  activePan = null;
  renderCabTabs();
  refreshLegend();
  draw();
}
/** the NPC pickup's button: a little stick figure dancing the first dance clip, seen from the front, in the button's
 *  own text colour (it runs while such a button is on the page) */
var npcFigRaf = 0;
function npcFigKick() {
  if (!npcFigRaf) npcFigRaf = requestAnimationFrame(npcFigTick);
}
function npcFigTick() {
  npcFigRaf = 0;
  const cvs = document.querySelectorAll('canvas.npcfig'),
    c = npcClip({ clip: NPC_KINDS.dance.clips[0] });
  if (!cvs.length || !c) return;
  const f = c.frames[Math.floor((performance.now() / 1000) * c.fps) % npcLoopLen(c)],
    J = (j) => {
      const i = c.ix[j];
      return i == null ? null : [f[3 * i] - c.cx, f[3 * i + 2]];
    };
  for (const cv of cvs) {
    const dpr = window.devicePixelRatio || 1,
      w = cv.clientWidth,
      h = cv.clientHeight;
    if (!w || !h) continue;
    if (cv.width !== Math.round(w * dpr)) cv.width = Math.round(w * dpr);
    if (cv.height !== Math.round(h * dpr)) cv.height = Math.round(h * dpr);
    const g = cv.getContext('2d'),
      k = (h * dpr) / 2000, // (2 m tall fits)
      X = (p) => (w * dpr) / 2 - p[0] * k,
      Y = (p) => h * dpr - 40 * k - p[1] * k;
    g.clearRect(0, 0, cv.width, cv.height);
    g.strokeStyle = g.fillStyle = getComputedStyle(cv).color;
    g.lineWidth = 1.3 * dpr;
    g.lineCap = g.lineJoin = 'round';
    g.beginPath();
    for (const [a, b] of npcEdges(c)) {
      const p = J(a),
        q = J(b);
      if (!p || !q || a === 'head') continue;
      g.moveTo(X(p), Y(p));
      g.lineTo(X(q), Y(q));
    }
    g.stroke();
    const hd = J('head'),
      cr = J('crown');
    if (hd && cr) {
      g.beginPath();
      g.arc((X(hd) + X(cr)) / 2, (Y(hd) + Y(cr)) / 2, 110 * k, 0, 7);
      g.fill();
    }
  }
  npcFigKick();
}
/** the dance plays: redraw when the frame changes (30 a second), only while a dancer is shown */
function npcKick() {
  if (!npcRaf) npcRaf = requestAnimationFrame(npcTick);
}
function npcTick() {
  npcRaf = 0;
  const live = (proj.npcs || []).filter((n) => !n.hidden && npcClip(n));
  if (!live.length || !npcPlay || !room || !npcShown()) return;
  const f = npcFrameOf(npcClip(live[0]));
  if (f !== npcLastF) {
    npcLastF = f;
    draw();
    if (tab === 'spl' && danceOn()) drawChart();
  } // the ears' curves follow the frame
  npcKick();
}
/** the dancers in 3-D at their current frame: a stick figure of thin tubes with a round head (zx: room across -> 3-D) */
function npcObjs(zx) {
  const H3 = window.Horn3D,
    out = [];
  if (!zx || !H3 || !npcShown()) return out;
  for (const n of proj.npcs || []) {
    if (n.hidden) continue;
    const P = npcPose(n);
    if (!P) continue;
    const m = new H3.Mesh(),
      WM = (p) => [zx(p[2]), p[0], p[1]],
      col = col01(npcCol(n));
    const nv = (a) => {
        const l = Math.hypot(...a) || 1;
        return a.map((q) => q / l);
      },
      cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const bones = npcEdges(npcClip(n))
      .map((e) => [e, 9, 6])
      .concat(P.lTh0 ? NPC_FINGERS.map((e) => [e, 3.5, 4]) : []);
    for (const [[a, b], r, N] of bones) {
      // each bone a tube: limbs 18 mm across (6 sides), fingers 7 mm (4 sides)
      if (!P[a] || !P[b]) continue;
      const A = WM(P[a]),
        B = WM(P[b]),
        dv = nv([B[0] - A[0], B[1] - A[1], B[2] - A[2]]),
        e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
        e2 = cr(dv, e1);
      const ring = (c) =>
        Array.from({ length: N }, (_, i) => {
          const t = (i / N) * 2 * Math.PI;
          return [0, 1, 2].map((k2) => c[k2] + r * (Math.cos(t) * e1[k2] + Math.sin(t) * e2[k2]));
        });
      const ra = ring(A),
        rb = ring(B);
      for (let i = 0; i < N; i++) m.quad(ra[i], ra[(i + 1) % N], rb[(i + 1) % N], rb[i]);
    }
    const hc = WM(P.head.map((v, i) => (v + P.crown[i]) / 2)),
      R = 95,
      NA = 14,
      NB = 8,
      S = (i, k2) => {
        const th = (i / NA) * 2 * Math.PI,
          ph = (k2 / NB) * Math.PI;
        return [
          hc[0] + R * Math.sin(ph) * Math.cos(th),
          hc[1] + R * Math.sin(ph) * Math.sin(th),
          hc[2] + R * Math.cos(ph),
        ];
      };
    for (let k2 = 0; k2 < NB; k2++)
      for (let i = 0; i < NA; i++) {
        const a = S(i, k2),
          b = S(i + 1, k2),
          d = S(i, k2 + 1),
          e = S(i + 1, k2 + 1);
        if (k2) m.tri(a, d, b);
        if (k2 < NB - 1) m.tri(b, d, e);
      }
    for (const e of npcEars(P)) {
      // the ear mics: an arrow out of each side of the head (shaft, then head)
      const a = earDir(e.an, e.el || 0),
        at = (t) => WM([e.x + t * a[0], e.y + t * a[1], e.z + t * a[2]]);
      const p0 = at(0),
        p1 = at(90),
        p2 = at(170),
        dv = nv([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]),
        e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
        e2 = cr(dv, e1),
        N = 12;
      const ring = (c, r) =>
        Array.from({ length: N }, (_, i) => {
          const t = (i / N) * 2 * Math.PI;
          return [0, 1, 2].map((k2) => c[k2] + r * (Math.cos(t) * e1[k2] + Math.sin(t) * e2[k2]));
        });
      const s0 = ring(p0, 9),
        s1 = ring(p1, 9),
        h1 = ring(p1, 30);
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        m.quad(s0[i], s0[j], s1[j], s1[i]);
        m.tri(p2, h1[i], h1[j]);
        m.tri(p1, h1[j], h1[i]);
      }
    }
    out.push({ key: 'npc', mesh: m, color: col, edge: col, nopick: true, nofit: true });
  }
  return out;
}
let npcZX = null; // the 3-D view's room-across -> 3-D mapping, kept from its last build
let activePan = null; // the acoustic panel selected (its chip), else null: the cabinet on screen
const panSel = () => (activePan != null && proj.mic && proj.mic.panels && proj.mic.panels[activePan]) || null;
function selectPanel(i) {
  activePan = i;
  activeNpc = null;
  renderCabTabs();
  refreshLegend();
}
function panelsChanged() {
  roomUpdate();
  simulate();
  saveProject();
  draw();
  renderCabTabs();
}
/** a sensible spot on a surface for a w x h panel: where the mic's first reflections land, roughly */
function panelSpot(sf, w, h, shelf) {
  const rm = room,
    mc = proj.mic || {},
    z = micZAbs(),
    out = rm && isFinite(mc.x) ? Math.abs(rm.xw - mc.x) / 2 : 1000,
    my = rm && isFinite(mc.y) ? mc.y - rm.yf : 600;
  if (sf === 'back' && shelf) {
    const sub = subCab(),
      sw = (sub.W || 500) + 2 * (sub.t || 18),
      row = Math.max(...copyOffsets(sub));
    return { u: Math.round(cabZ(sub) + row + sw / 2 + 152.4 + w / 2), v: Math.round(h / 2) };
  } // beside the sub, 6" off it
  if (sf === 'back') return { u: Math.round(z), v: Math.round(h / 2) };
  if (sf === 'left' || sf === 'right')
    return { u: Math.round(Math.max(w / 2, out)), v: Math.round(Math.max(h / 2, my)) };
  return { u: Math.round(z), v: Math.round(Math.max(h / 2, out)) };
}
// room treatments: fiberglass panels, bookshelves / record shelves, couches. Floor-bound kinds stand on the floor
// against a wall (limits in inches: [min, max, default]).
const SHELF = { w: [9, 96, 24], h: [36, 144, 96], d: [9, 18, 12] };
const COUCH = { w: [48, 120, 84], h: [24, 48, 34], d: [20, 48, 38], seat: [10, 30, 18] }; // inches: [least, most, to start]; depth includes the 10" back
const COUCH_BACK = 254,
  COUCH_SEAT = 457.2; // a couch is two thick slabs in an L: a 10" back against the wall, an 18" seat on the floor
const KINDS = {
  fiber: {
    name: 'Fiberglass panel (absorber)',
    label: 'Panel',
    col: '#e0a85a',
    dims: { w: 609.6, h: 1219.2, d: 101.6 },
  },
  shelf: {
    name: 'Bookshelf / record shelf (diffuser + absorber)',
    label: 'Shelf',
    col: '#9a6a3c',
    floor: true,
    lim: SHELF,
    dLabel: 'Depth',
  },
  couch: {
    name: 'Couch (absorber)',
    label: 'Couch',
    col: '#7d90a8',
    floor: true,
    lim: COUCH,
    dLabel: 'Depth',
    hLabel: 'Back height',
  },
};
const kindOf = (q) => (q && KINDS[q.kind] ? q.kind : 'fiber');
const KIND = (q) => KINDS[kindOf(q)];
const KIND_TXT = {
  fiber:
    'A slab of fiberglass flat on a wall, the floor or the ceiling. It soaks the first reflection that lands on it, and the sound that passes through it.',
  shelf:
    'A shelf of books or records standing on the floor against a wall: the uneven spines scatter (diffuse) what reaches them and soak up a modest part (about 30–40 % full, from 125 Hz up; RoomTreat). Fuller shelves do more.',
  couch:
    'A couch on the floor against a wall, one L-shaped upholstered solid: a 10" thick back up to its back height, and a seat (18" high to start; 10–30") out to its depth. Each soaks what lands on it (upholstered seating: about 20 % at 125 Hz to 65 % at 1 kHz) and blocks what passes through. Pull it off the wall with the air gap.',
};
/** set a treatment to a kind: its default size, a surface it can go on, a spot, and the fields it uses */
function applyKind(q, k) {
  const K = KINDS[k],
    fl = !!K.floor;
  const [w, h, d] = fl ? [K.lim.w[2], K.lim.h[2], K.lim.d[2]].map((v) => v * 25.4) : [K.dims.w, K.dims.h, K.dims.d];
  Object.assign(q, { w, h, d });
  if (k === 'fiber') {
    delete q.kind;
    q.dens = q.dens || 48;
  } else {
    q.kind = k;
    delete q.dens;
  }
  if (k === 'shelf') q.full = q.full != null ? q.full : 0.9;
  else delete q.full;
  if (k === 'couch') delete q.pans;
  if (k !== 'fiber') delete q.tilt;
  if (k !== 'couch') {
    delete q.crot;
    delete q.seat;
  } else q.seat = q.seat || COUCH.seat[2] * 25.4;
  if (fl && !/^(back|left|right)$/.test(q.surf)) q.surf = 'back';
  Object.assign(q, panelSpot(q.surf, q.w, q.h, fl));
  if (fl) q.v = q.h / 2;
  if (/^(Panel|Shelf|Couch) \d+$/.test(q.name || '')) q.name = K.label + ' ' + q.name.split(' ')[1];
  return q;
}
/** what's wrong with a treatment's sizes, or null */
function kindErr(q) {
  const K = KIND(q),
    inR = (x, [a, b]) => x >= a * 25.4 - 0.5 && x <= b * 25.4 + 0.5;
  if (K.floor) {
    const L = K.lim;
    if (!inR(q.w, L.w) || !inR(q.h, L.h) || !inR(q.d, L.d))
      return `${K.label}: width ${L.w[0]}–${L.w[1]}", ${(K.hLabel || 'height').toLowerCase()} ${L.h[0]}–${L.h[1]}", depth ${L.d[0]}–${L.d[1]}".`;
    if (q.full != null && !(q.full >= 0 && q.full <= 1)) return 'Fullness: 0 to 100 %.';
    if (q.kind === 'couch' && q.seat != null && (!inR(q.seat, COUCH.seat) || q.seat > q.h - 50.8))
      return `Seat height: ${COUCH.seat[0]}–${COUCH.seat[1]}", and at least 2" below the back.`;
  } else {
    if (!(q.w > 0 && q.h > 0 && q.d > 0)) return 'Width, height and thickness need sizes above zero.';
    if (!(q.dens >= 2 && q.dens <= 300))
      return imperial() ? 'Density: between 0.12 and 18.7 lb/ft³.' : 'Density: between 2 and 300 kg/m³.';
  }
  if (!isFinite(q.u) || !isFinite(q.v)) return 'Set where it goes.';
  return null;
}
const kindOpts = (k) =>
  Object.entries(KINDS)
    .map(([key, K]) => `<option value="${key}" ${key === k ? 'selected' : ''}>${K.name}</option>`)
    .join('');
function panelDialog(i) {
  const ps = (proj.mic.panels = proj.mic.panels || []),
    old = ps[i],
    isNew = !old;
  let q = old ? { ...old } : applyKind({ surf: 'back', name: 'Panel ' + (ps.length + 1) }, 'fiber');
  const U = USUF[unit()].trim(),
    dU = imperial() ? 'lb/ft³' : 'kg/m³',
    dv = (kg) => +(imperial() ? kg / LBFT3 : kg).toFixed(imperial() ? 2 : 1);
  const cap = (t) => t[0].toUpperCase() + t.slice(1);
  const f = (id, v, len = true) =>
    `<input class="num" id="${id}" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} value="${v}" style="width:6em">`;
  modal(
    `<h3 style="margin:0" id="pnTitle"></h3>
      <div class="note" id="pnWhat"></div>
      <div class="grid2">
        <label>Name <input type="text" id="pnName" value="${esc(q.name || '')}"></label>
        <label>Type <select id="pnKind">${kindOpts(kindOf(q))}</select></label>
        <label>Goes on <select id="pnSurf">${Object.entries(SURF)
          .map(([k, v]) => `<option value="${k}" ${k === q.surf ? 'selected' : ''}>${v[0]}</option>`)
          .join('')}</select></label>
        <label>Width (${U}) ${f('pnW', toU(q.w))}</label>
        <label><span id="pnHl">Height</span> (${U}) ${f('pnH', toU(q.h))}</label>
        <label><span id="pnDl">Thickness</span> (${U}) ${f('pnD', toU(q.d))}</label>
        <label id="pnKrow">Density (${dU}) ${f('pnK', dv(q.dens || 48), false)}</label>
        <label id="pnFrow">Fullness (%) ${f('pnF', Math.round((q.full != null ? q.full : 0.9) * 100), false)}</label>
        <label><span id="pnUl"></span> (${U}) ${f('pnU', toU(q.u))}</label>
        <label id="pnVrow"><span id="pnVl"></span> (${U}) ${f('pnV', toU(q.v))}</label>
      </div>
      <div class="note" id="pnNote"></div>
      <div class="row">${isNew ? '' : '<button id="pnDel">Remove</button><span class="grow" style="flex:1"></span>'}<button id="pnOk" class="primary">${isNew ? 'Add' : 'Save'}</button></div>`,
    (m, close) => {
      const g = (id) => m.querySelector('#' + id);
      const show = () => {
        // the fields this kind uses
        const k = g('pnKind').value,
          K = KINDS[k],
          fl = !!K.floor;
        [...g('pnSurf').options].forEach((o) => {
          o.disabled = fl && !/^(back|left|right)$/.test(o.value);
        });
        const T = SURF[g('pnSurf').value];
        g('pnUl').textContent = cap(T[1]);
        g('pnVl').textContent = cap(T[2]);
        g('pnKrow').style.display = k === 'fiber' ? '' : 'none';
        g('pnFrow').style.display = k === 'shelf' ? '' : 'none';
        g('pnVrow').style.display = fl ? 'none' : '';
        g('pnDl').textContent = K.dLabel || 'Thickness';
        g('pnHl').textContent = K.hLabel || 'Height';
        g('pnTitle').textContent =
          (isNew ? 'Add ' : '') +
          (k === 'fiber'
            ? isNew
              ? 'an acoustic panel'
              : 'Acoustic panel'
            : isNew
              ? 'a ' + K.label.toLowerCase()
              : K.label);
        g('pnWhat').textContent = KIND_TXT[k];
        const sf = g('pnSurf').value;
        g('pnNote').textContent =
          (fl
            ? (sf === 'back'
                ? `Across: from the room’s centre line to its middle (+ toward the right-hand wall as you face the speakers from the mic).`
                : 'From back wall: to its middle.') +
              ` Width ${K.lim.w[0]}–${K.lim.w[1]}", ${(K.hLabel || 'height').toLowerCase()} ${K.lim.h[0]}–${K.lim.h[1]}", depth ${K.lim.d[0]}–${K.lim.d[1]}".`
            : sf === 'back'
              ? 'Across: from the room’s centre line (+ toward the right-hand wall as you face the speakers from the mic). Up: to the panel’s middle, from the floor.'
              : sf === 'left' || sf === 'right'
                ? 'From back wall: to the panel’s middle. Up: to its middle, from the floor.'
                : 'Across: from the room’s centre line. From back wall: to the panel’s middle.') +
          (room ? '' : ' Turn on the room surfaces in the Mic bar for it to count.');
      };
      const fill = () => {
        g('pnName').value = q.name || '';
        g('pnSurf').value = q.surf;
        g('pnW').value = toU(q.w);
        g('pnH').value = toU(q.h);
        g('pnD').value = toU(q.d);
        g('pnU').value = toU(q.u);
        g('pnV').value = toU(q.v);
      };
      show();
      g('pnKind').onchange = () => {
        q.name = g('pnName').value.trim();
        q.surf = g('pnSurf').value;
        applyKind(q, g('pnKind').value);
        fill();
        show();
      };
      g('pnSurf').onchange = () => {
        const w = parseL(g('pnW').value) || q.w,
          h = parseL(g('pnH').value) || q.h,
          p = panelSpot(g('pnSurf').value, w, h, !!KINDS[g('pnKind').value].floor);
        g('pnU').value = toU(p.u);
        g('pnV').value = toU(p.v);
        show();
      };
      g('pnOk').onclick = () => {
        const k = g('pnKind').value,
          K = KINDS[k],
          n = {
            ...q,
            name: g('pnName').value.trim() || undefined,
            surf: g('pnSurf').value,
            w: parseL(g('pnW').value),
            h: parseL(g('pnH').value),
            d: parseL(g('pnD').value),
            u: parseL(g('pnU').value),
            v: parseL(g('pnV').value),
          };
        if (k === 'fiber') {
          delete n.kind;
          delete n.full;
          let dk = parseFloat(g('pnK').value);
          if (imperial()) dk *= LBFT3;
          n.dens = +dk.toFixed(2);
        } else {
          n.kind = k;
          delete n.dens;
          if (k === 'shelf') n.full = parseFloat(g('pnF').value) / 100;
          else delete n.full;
        }
        if (K.floor) n.v = n.h / 2; // stands on the floor
        const err = kindErr(n);
        if (err) {
          flash(err);
          return;
        }
        if (isNew) ps.push(n);
        else ps[i] = n;
        close();
        panelsChanged();
      };
      if (g('pnDel'))
        g('pnDel').onclick = () => {
          ps.splice(i, 1);
          if (activePan === i) activePan = null;
          close();
          panelsChanged();
          refreshLegend();
        };
    },
  );
}
/** a shelf of books / records: octave absorption (125 Hz - 2 kHz) full (RoomTreat ~0.30-0.40) vs an empty wooden shelf,
 *  and how much of what it doesn't absorb is scattered off the mirror direction (assumed: rises as the wavelength
 *  nears the spines' unevenness). The mirror (specular) reflection keeps (1 - a)(1 - s) of the energy. */
const SHELF_A = {
  full: [0.3, 0.4, 0.4, 0.3, 0.3],
  empty: [0.15, 0.11, 0.1, 0.07, 0.06],
  scat: [0.1, 0.25, 0.45, 0.6, 0.7],
};
/** a couch: upholstered seating (unoccupied, typical published values 125 Hz - 2 kHz) and a little scattering */
const COUCH_A = { a: [0.19, 0.37, 0.56, 0.67, 0.61], scat: [0.05, 0.1, 0.15, 0.2, 0.25] };
function bandAt(a, f) {
  if (f <= BANDS[0]) return a[0];
  if (f >= BANDS[4]) return a[4];
  let i = 0;
  while (f > BANDS[i + 1]) i++;
  const t = Math.log(f / BANDS[i]) / Math.log(BANDS[i + 1] / BANDS[i]);
  return a[i] + (a[i + 1] - a[i]) * t;
}
function shelfR(q, f) {
  const fu = Math.max(0, Math.min(1, q.full != null ? q.full : 0.9));
  const al = bandAt(SHELF_A.empty, f) + (bandAt(SHELF_A.full, f) - bandAt(SHELF_A.empty, f)) * fu,
    sc = bandAt(SHELF_A.scat, f) * (0.3 + 0.7 * fu);
  return { r: Math.sqrt(Math.max(0, (1 - al) * (1 - sc))), i: 0 };
}
function couchR(q, f) {
  const al = bandAt(COUCH_A.a, f),
    sc = bandAt(COUCH_A.scat, f);
  return { r: Math.sqrt(Math.max(0, (1 - al) * (1 - sc))), i: 0 };
}
/** a couch's L outline (profile across its wall, and y) from its back and seat slabs, inner corner first.
 *  Returns { ax: 0 (x) or 2 (z), poly: [[p, y], ...] } */
function couchL(b, s, wall, side) {
  const ax = wall === 'back' ? 0 : 2,
    lo = ['x0', 'y0', 'z0'][ax],
    hi = ['x1', 'y1', 'z1'][ax];
  const out = wall === 'back' ? -side : wall === 'left' ? 1 : -1; // the direction into the room
  const bw = out > 0 ? b[lo] : b[hi],
    bf = out > 0 ? b[hi] : b[lo],
    sf = out > 0 ? s[hi] : s[lo];
  let poly = [
    [bf, s.y1],
    [sf, s.y1],
    [sf, b.y0],
    [bw, b.y0],
    [bw, b.y1],
    [bf, b.y1],
  ];
  let A = 0;
  for (let i = 0; i < poly.length; i++) {
    const [x1, y1] = poly[i],
      [x2, y2] = poly[(i + 1) % poly.length];
    A += x1 * y2 - x2 * y1;
  }
  if (A < 0) poly = [poly[0], ...poly.slice(1).reverse()]; // counter-clockwise, still from the inner corner
  return { ax, poly };
}
/** a couch is two slabs: its back on the wall it stands against, its seat on the floor in front of that */
function couchParts(q, Wr) {
  const gp = q.gap || 0,
    sd = Math.max(50, q.d - COUCH_BACK),
    grp = {},
    crot = +q.crot || 0;
  q = { ...q, grp, crot, wall: q.surf };
  const back = { ...q, v: q.h / 2, d: COUCH_BACK, part: 'back', pan: 0, nolayer: gp > 76.2 };
  const seat =
    q.surf === 'back'
      ? {
          ...q,
          surf: 'floor',
          u: q.u,
          v: gp + COUCH_BACK + sd / 2,
          w: q.w,
          h: sd,
          d: q.seat || COUCH_SEAT,
          gap: 0,
          part: 'seat',
          pan: 0,
        }
      : {
          ...q,
          surf: 'floor',
          u: q.surf === 'left' ? -Wr / 2 + gp + COUCH_BACK + sd / 2 : Wr / 2 - gp - COUCH_BACK - sd / 2,
          v: q.u,
          w: sd,
          h: q.w,
          d: q.seat || COUCH_SEAT,
          gap: 0,
          part: 'seat',
          pan: 0,
        };
  return [back, seat];
}
/** a panel's box in the room (x as in the side view, y up, z across from the room's centre) */
function panelBox(q, R) {
  const sd = R.side || 1,
    ox = (o) => R.xw - sd * o,
    gp = q.gap || 0,
    lo = (a, b) => Math.min(a, b),
    hi = (a, b) => Math.max(a, b);
  let b;
  if (q.surf === 'back') {
    const a = R.xw - sd * gp,
      c = R.xw - sd * (gp + q.d);
    b = {
      x0: lo(a, c),
      x1: hi(a, c),
      y0: R.yf + q.v - q.h / 2,
      y1: R.yf + q.v + q.h / 2,
      z0: q.u - q.w / 2,
      z1: q.u + q.w / 2,
    };
  } else if (q.surf === 'floor' || q.surf === 'ceil') {
    const a = ox(q.v - q.h / 2),
      c = ox(q.v + q.h / 2),
      y0 = q.surf === 'floor' ? R.yf + gp : R.yc - gp - q.d;
    b = { x0: lo(a, c), x1: hi(a, c), y0, y1: y0 + q.d, z0: q.u - q.w / 2, z1: q.u + q.w / 2 };
  } else {
    const a = ox(q.u - q.w / 2),
      c = ox(q.u + q.w / 2),
      z0 = q.surf === 'left' ? -R.Wr / 2 + gp : R.Wr / 2 - gp - q.d;
    b = { x0: lo(a, c), x1: hi(a, c), y0: R.yf + q.v - q.h / 2, y1: R.yf + q.v + q.h / 2, z0, z1: z0 + q.d };
  }
  return Object.assign(b, {
    dens: q.dens || 48,
    frac: 1,
    face: Math.min(q.w, q.h),
    zc: 0,
    rot: null,
    kind: q.kind,
    full: q.full,
  });
}
async function delCab(i) {
  if (proj.cabs.length < 2) return;
  if (
    !(await askOk(
      `Remove “${proj.cabs[i].name}” from this project? Download the project first if you want to keep it.`,
    ))
  )
    return;
  proj.cabs[proj.active] = design;
  if (i === proj.active) {
    proj.cabs.splice(i, 1);
    proj.hist.splice(i, 1);
    proj.active = Math.min(i, proj.cabs.length - 1);
    design = proj.cabs[proj.active];
    undo.length = 0;
    redo.length = 0;
    takeHist();
    showCab();
    return;
  }
  proj.cabs.splice(i, 1);
  proj.hist.splice(i, 1);
  if (i < proj.active) proj.active--;
  saveProject();
  renderCabTabs();
  drawChart();
  refreshLegend();
}
/** Delete / Backspace in System mode: the picked copies out of the room. A cabinet's last copy, or a whole cabinet
 *  picked: hidden, as its eye does (it stays in the project, and in Cabinet mode). One undo step (Ctrl+Z) */
function delPickedCabs() {
  if (panSel() || npcSel()) return;
  const dOf = (i) => (i === proj.active ? design : proj.cabs[i]),
    picks = sysAllPicks().filter((q) => dOf(q.cab));
  if (!picks.length) return;
  commit();
  proj.cabs[proj.active] = design;
  const byCab = new Map();
  for (const q of picks) {
    if (!byCab.has(q.cab)) byCab.set(q.cab, new Set());
    byCab.get(q.cab).add(q.place == null ? null : +q.place);
  }
  let hid = 0,
    cut = 0;
  for (const [i, pl] of byCab) {
    const d = dOf(i),
      n = copiesOf(d),
      ks = [...pl].filter((k) => k != null && k >= 0 && k < n);
    if (pl.has(null) || n < 2 || ks.length >= n) {
      d.hidden = true;
      hid++;
      continue;
    }
    const P = ownPlaces(d);
    for (const k of ks.sort((a, b) => b - a)) P.splice(k, 1);
    delete d.selPlace;
    cut += ks.length;
  }
  sysPicks = [];
  sysNoPick = true;
  flash(
    [cut ? `${cut} cop${cut > 1 ? 'ies' : 'y'} removed` : '', hid ? `${hid} hidden (its eye shows it)` : '']
      .filter(Boolean)
      .join(', ') + '. Ctrl+Z undoes.',
  );
  saveProject();
  renderCabTabs();
  changed();
  sysPicksChanged();
}
/** the other cabinets' boards as outlines, for drawing them around the one being edited. They share its space. */
const otherQ = new Map();
function otherCabs() {
  const out = [];
  if (appMode() === 'cabinet') return out; // (Cabinet mode: this cabinet alone)
  proj.cabs.forEach((d, i) => {
    if (i === proj.active || !d || !d.panels || d.hidden) return;
    const key = JSON.stringify([d.panels, d.t, d.arcs]);
    let q = otherQ.get(i);
    if (!q || q.key !== key) {
      let quads = [];
      try {
        HG.computeJoints(d);
        quads = d.panels.map((p) => HG.panelQuad(p, d.t));
      } catch (e) {
        quads = [];
      }
      q = { key, quads };
      otherQ.set(i, q);
    }
    out.push({ d, i, quads: q.quads });
  });
  if (out.length)
    try {
      HG.computeJoints(design);
    } catch (e) {} // the joints are kept per call: put this cabinet's back
  return out;
}
/** move a whole cabinet in the side view (boards, curved boards, dividers, air paths, drivers) */
function shiftDesign(d, dx, dy) {
  const r = (v) => Math.round(v * 100) / 100;
  for (const p of d.panels || []) {
    p.x1 = r(p.x1 + dx);
    p.y1 = r(p.y1 + dy);
    p.x2 = r(p.x2 + dx);
    p.y2 = r(p.y2 + dy);
  }
  for (const p of d.boundaries || []) {
    p.x1 = r(p.x1 + dx);
    p.y1 = r(p.y1 + dy);
    p.x2 = r(p.x2 + dx);
    p.y2 = r(p.y2 + dy);
  }
  for (const g of d.arcs || [])
    for (const k of ['a', 'm', 'b']) if (g[k]) g[k] = { x: r(g[k].x + dx), y: r(g[k].y + dy) };
  for (const p of d.paths || []) p.pts = (p.pts || []).map((q) => ({ ...q, x: r(q.x + dx), y: r(q.y + dy) }));
  for (const p of d.paths || [])
    if (p.opening) p.opening = { ...p.opening, x: r(p.opening.x + dx), y: r(p.opening.y + dy) };
  for (const v of [...(d.drivers || []), ...(d.tubes || [])]) {
    v.x = r(v.x + dx);
    v.y = r(v.y + dy);
    // (where its board was when it was put on: moved with it, so it isn't taken for a board that moved)
    if (v.mount && Array.isArray(v.mount.was)) v.mount.was = v.mount.was.map((q, k) => r(q + (k % 2 ? dy : dx)));
  }
  for (const sl of d.slats || []) {
    if (sl.x0 != null) ((sl.x0 = r(sl.x0 + dx)), (sl.x1 = r(sl.x1 + dx)));
    if (sl.y0 != null) ((sl.y0 = r(sl.y0 + dy)), (sl.y1 = r(sl.y1 + dy)));
    // (a shaped one's outline, and the holes in it, with it: both in the side view's own x and y)
    if (Array.isArray(sl.poly)) sl.poly = sl.poly.map(([x, y]) => [r(x + dx), r(y + dy)]);
  }
  for (const h of d.holes || [])
    if (h.sid != null && Array.isArray(h.pts)) h.pts = h.pts.map(([x, y]) => [r(x + dx), r(y + dy)]);
  for (const q of d.autoMute || []) ((q.x = r(q.x + dx)), (q.y = r(q.y + dy))); // (openings closed by hand)
  if (d.taper && d.taper.x != null) d.taper = { ...d.taper, x: r(d.taper.x + dx), y: r(d.taper.y + dy) };
  for (const f of d.fills || []) {
    f.x = r(f.x + dx);
    f.y = r(f.y + dy);
  } // fiberglass fills follow their chamber
  if (d.target && d.target.pts) {
    /* frequencies, not positions */
  }
}
const boxOf = (d) => {
  let x0 = Infinity,
    x1 = -Infinity,
    y0 = Infinity,
    y1 = -Infinity;
  for (const p of d.panels || []) {
    const h = (p.t || d.t || 18) / 2;
    x0 = Math.min(x0, p.x1 - h, p.x2 - h);
    x1 = Math.max(x1, p.x1 + h, p.x2 + h);
    y0 = Math.min(y0, p.y1 - h, p.y2 - h);
    y1 = Math.max(y1, p.y1 + h, p.y2 + h);
  }
  return isFinite(x0) ? { x0, x1, y0, y1 } : null;
};
