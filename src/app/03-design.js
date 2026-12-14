// src/app/03-design.js: The design on screen (design), the project of several cabinets (proj), undo / redo (snapshot,
// commit), curved boards (arcs) and path names.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- design + history
const DEFAULT_DRIVER = LIBMAP.has('WinISD:B&C 15BG100') ? 'WinISD:B&C 15BG100' : LIB[0] && LIB[0].k;
let design;
const undo = [],
  redo = [];
function snapshot(d = design) {
  // (the design on screen, and where every other cabinet stands: a move of several, a fall, undoes as one step)
  let sys = false;
  try {
    sys = appMode() !== 'cabinet';
  } catch (e) {} // (start-up: before the modes' part has run)
  return JSON.stringify({
    __step: 1,
    design: d,
    sys, // (a System mode step: the other cabinets' places come back with it)
    others: (typeof proj !== 'undefined' ? proj.cabs : []).map((c) =>
      !c || c === design ? null : { places: c.places, off: c.off, tilt: c.tilt, hidden: c.hidden },
    ),
    room: roomNow(), // (the mic, its room, the acoustic panels and the NPCs: a move of any of them undoes too)
  });
}
/** the room as an undo step keeps it: the mic and the room's settings, the acoustic panels, the NPCs */
function roomNow() {
  return typeof proj === 'undefined' ? null : { mic: proj.mic, npcs: proj.npcs || [] };
}
// A change to the room that no undo step was made for (a panel's field, the mic's sliders, an NPC dragged) gets one
// when it is saved: the room as it was before it. A run of them close together (a slider dragged) is one step.
var roomBase = null, // the room (JSON) as the last step or check left it; null: take it as it is now (a project loaded)
  roomCommitted = false, // (an undo step was made since: it holds the room as it was, so no other is needed)
  roomStepAt = 0; // (when the last of these steps was made)
function roomCheck() {
  if (typeof proj === 'undefined' || !design) return;
  const now = JSON.stringify(roomNow());
  if (roomBase == null || now === roomBase || roomCommitted) {
    roomBase = now;
    roomCommitted = false;
    return;
  }
  const t = performance.now();
  if (t - roomStepAt > 800) {
    const s = JSON.parse(snapshot());
    s.room = JSON.parse(roomBase);
    undo.push(JSON.stringify(s));
    if (undo.length > 120) undo.shift();
    redo.length = 0;
  }
  roomStepAt = t;
  roomBase = now;
}
/** an undo step back: the design on screen, and every other cabinet where it stood (an older step: the design alone) */
function restoreStep(txt) {
  const o = JSON.parse(txt);
  if (typeof phys !== 'undefined' && phys) {
    // (a fall still playing: stopped where it was, not written over what comes back)
    cancelAnimationFrame(phys.raf);
    phys = null;
    for (const v of VPS) if (v.v3 && v.v3.setModels) v.v3.setModels(null);
  }
  if (!o || !o.__step) {
    design = o;
    proj.cabs[proj.active] = design;
    return;
  }
  design = o.design;
  proj.cabs[proj.active] = design;
  if (o.room && o.room.mic) {
    // (the room as it was: the mic, the panels, the NPCs)
    proj.mic = o.room.mic;
    proj.npcs = o.room.npcs || [];
    if (typeof activePan !== 'undefined' && activePan != null && !(proj.mic.panels || [])[activePan]) activePan = null;
    if (typeof activeNpc !== 'undefined' && activeNpc != null && !proj.npcs[activeNpc]) activeNpc = null;
    roomBase = JSON.stringify(roomNow());
    roomCommitted = false;
    try {
      roomUpdate();
      renderCabTabs();
    } catch (e) {}
  }
  (o.sys ? o.others || [] : []).forEach((p, i) => {
    const c = proj.cabs[i];
    if (!p || !c || i === proj.active) return;
    for (const k of ['places', 'off', 'tilt', 'hidden']) {
      if (p[k] === undefined) delete c[k];
      else c[k] = p[k];
    }
  });
  if (typeof physSettled !== 'undefined' && physSettled) physSettled.clear();
}
// ---- a project holds several cabinets (a sub and a top, say), each a full design with its own width, drivers and DSP.
// `design` is always the one on screen; the others wait in proj.cabs. Each keeps its own undo history.
const proj = {
  cabs: [],
  active: 0,
  hist: [],
  stack: true,
  mic: micDefaults(),
};
/** a new project's room and mic: floor, back wall, ceiling and side walls, no panels */
function micDefaults() {
  return {
    auto: true,
    on: true,
    floor: true,
    wall: true,
    gap: 0,
    ceil: true,
    ceilH: 3657.6,
    sides: true,
    roomW: 4876.8,
    z: 0,
    mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' },
    panels: [],
  };
}
// (the status line's sizes and the 2-D views' overall dimensions: outside, or inside after a double-click on them; never
// saved, so a start, a preset or a new project is back to outside)
var dimsIn = false;
/** a fresh project holding only design d: no other cabinets, room panels, NPC mics or measurements (New, presets) */
function freshProject(d) {
  dimsIn = false;
  proj.cabs = [d];
  proj.active = 0;
  proj.hist = [];
  proj.stack = true;
  proj.mic = micDefaults();
  proj.npcs = [];
  proj.meas = [];
  activeNpc = null;
  activePan = null;
  design = d;
  roomBase = null; // (a new room: no step back to the old one)
}
let scrub = null; // a number being dragged (TouchDesigner style); commit() keeps a whole drag as one undo step
function commit() {
  if (scrub) {
    if (scrub.committed) return;
    scrub.committed = true;
  }
  undo.push(snapshot(VIEW ? VIEW.model : design)); // (in a flat view: the model, not the view's boards)
  if (undo.length > 120) undo.shift();
  redo.length = 0;
  roomCommitted = true;
}
function doUndo() {
  if (!undo.length) return;
  if (cmd) endCmd();
  redo.push(snapshot());
  restoreStep(undo.pop());
  sel = [];
  changed();
  renderSnap();
}
function doRedo() {
  if (!redo.length) return;
  if (cmd) endCmd();
  undo.push(snapshot());
  restoreStep(redo.pop());
  sel = [];
  changed();
  renderSnap();
}
const nid = () => (design.seq = (design.seq || 0) + 1);
// ---------------------------------------------------------------- curved boards (bent-ply arcs)
// design.arcs = [{ id, a, m, b }]: a and b are the ends of the board's centre-line, m a point it passes through.
// Each arc is turned into short straight segments (design.panels with p.arc = arc id), about one every 7.5 degrees,
// so the air paths, chambers, collisions and the simulation treat it like any other board.
function circle3(a, m, b) {
  const d = 2 * (a.x * (m.y - b.y) + m.x * (b.y - a.y) + b.x * (a.y - m.y));
  if (Math.abs(d) < 1e-6) return null;
  const a2 = a.x * a.x + a.y * a.y,
    m2 = m.x * m.x + m.y * m.y,
    b2 = b.x * b.x + b.y * b.y;
  const x = (a2 * (m.y - b.y) + m2 * (b.y - a.y) + b2 * (a.y - m.y)) / d,
    y = (a2 * (b.x - m.x) + m2 * (a.x - b.x) + b2 * (m.x - a.x)) / d;
  const r = Math.hypot(a.x - x, a.y - y);
  return r > 1e5 ? null : { x, y, r };
}
function arcGeom(arc) {
  const c = circle3(arc.a, arc.m, arc.b);
  if (!c) return { c: null, t0: 0, sweep: 0, len: Math.hypot(arc.b.x - arc.a.x, arc.b.y - arc.a.y) };
  const norm = (v) => {
    while (v <= -Math.PI) v += 2 * Math.PI;
    while (v > Math.PI) v -= 2 * Math.PI;
    return v;
  };
  const t0 = Math.atan2(arc.a.y - c.y, arc.a.x - c.x);
  let sw = norm(Math.atan2(arc.b.y - c.y, arc.b.x - c.x) - t0);
  const sm = norm(Math.atan2(arc.m.y - c.y, arc.m.x - c.x) - t0);
  if (!(Math.sign(sm) === Math.sign(sw) && Math.abs(sm) < Math.abs(sw)))
    sw = sw > 0 ? sw - 2 * Math.PI : sw + 2 * Math.PI; // the way round that passes m
  return { c, t0, sweep: sw, len: Math.abs(sw) * c.r };
}
function arcPts(arc) {
  const g = arcGeom(arc);
  if (!g.c) return [{ ...arc.a }, { ...arc.b }];
  const n = Math.max(2, Math.min(48, Math.ceil(Math.abs(g.sweep) / ((7.5 * Math.PI) / 180))));
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = g.t0 + (g.sweep * i) / n;
    out.push({ x: g.c.x + g.c.r * Math.cos(t), y: g.c.y + g.c.r * Math.sin(t) });
  }
  out[0] = { ...arc.a };
  out[n] = { ...arc.b };
  return out;
}
/** the point halfway round an arc (where its bend handle sits) */
function arcMid(arc) {
  const g = arcGeom(arc);
  if (!g.c) return { x: (arc.a.x + arc.b.x) / 2, y: (arc.a.y + arc.b.y) / 2 };
  const t = g.t0 + g.sweep / 2;
  return { x: g.c.x + g.c.r * Math.cos(t), y: g.c.y + g.c.r * Math.sin(t) };
}
const rr2 = (v) => Math.round(v * 100) / 100;
function syncArcsIn(d) {
  const arcs = d.arcs || [],
    live = new Set(arcs.map((a) => a.id));
  if (d.panels.some((q) => q.arc && !live.has(q.arc))) d.panels = d.panels.filter((q) => !q.arc || live.has(q.arc));
  for (const arc of arcs) {
    const pts = arcPts(arc);
    let segs = d.panels.filter((q) => q.arc === arc.id).sort((u, v) => u.seg - v.seg);
    if (segs.length !== pts.length - 1) {
      d.panels = d.panels.filter((q) => q.arc !== arc.id);
      segs = [];
      for (let i = 0; i < pts.length - 1; i++) {
        const q = { id: (d.seq = (d.seq || 0) + 1), arc: arc.id, seg: i };
        segs.push(q);
        d.panels.push(q);
      }
    }
    segs.forEach((q, i) => {
      q.x1 = rr2(pts[i].x);
      q.y1 = rr2(pts[i].y);
      q.x2 = rr2(pts[i + 1].x);
      q.y2 = rr2(pts[i + 1].y);
      q.t = arc.t || undefined;
      q.role = arc.role || undefined;
    });
  }
}
const ARC = (d, ax, ay, mx, my, bx, by) => {
  (d.arcs = d.arcs || []).push({ id: ++d.seq, a: { x: ax, y: ay }, m: { x: mx, y: my }, b: { x: bx, y: by } });
};
function nextPathName() {
  const used = new Set(design.paths.map((p) => p.name));
  for (let i = 0; i < 26; i++) {
    const n = String.fromCharCode(65 + i);
    if (!used.has(n)) return n;
  }
  return 'P' + nid();
}
