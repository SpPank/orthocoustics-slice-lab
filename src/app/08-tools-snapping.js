// src/app/08-tools-snapping.js: Tool and interaction state (tool, sel, hover, drag, draft), the help panel, snapping,
// hit testing, path centring.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- tools / interaction state
// the toolbar's tools; key: its shortcut, 1 to 7 down the toolbar (8, 9, 0 and - are the buttons below them)
const TOOLS = [
  {
    id: 'select',
    key: '1',
    name: 'Select & move',
    icon: '<path d="M5 3l12 8-5 1 3 6-2 1-3-6-4 4z" fill="currentColor"/>',
  },
  {
    id: 'panel',
    key: '2',
    name: 'Panel (3/4" board)',
    icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'box',
    key: '3',
    name: 'Box shell',
    icon: '<rect x="4" y="4" width="16" height="16" fill="none" stroke="currentColor" stroke-width="3"/>',
  },
  {
    id: 'fabric',
    key: '4',
    name: 'Acoustically transparent wall: a speaker grille or fabric face that sound passes through (line it with the Fiberglass tool)',
    icon: '<rect x="3" y="9" width="18" height="6" rx="1" fill="none" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/><path d="M6 12h2M11 12h2M16 12h2" stroke="currentColor" stroke-width="1.4"/>',
  },
  {
    id: 'arc',
    key: '5',
    name: 'Curved board (bent ply)',
    icon: '<path d="M4 19 C5 9, 11 5, 20 5" fill="none" stroke="currentColor" stroke-width="3"/>',
  },
  {
    id: 'path',
    key: '6',
    name: 'Air path',
    icon: '<path d="M4 18 C4 6, 12 6, 12 12 S 20 18, 20 6" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M17 7l3-2 1 4" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'fiber',
    key: '7',
    name: 'Fiberglass: click inside a chamber to fill it, or on a board face to line it',
    icon: '<path d="M3 8c2-3 4 3 6 0s4 3 6 0 4 3 6 0M3 14c2-3 4 3 6 0s4 3 6 0 4 3 6 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
  },
  {
    id: 'tube',
    key: '8',
    name: 'Round port: click a board to put a port tube through it',
    icon: '<rect x="3" y="8" width="18" height="8" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><ellipse cx="20" cy="12" rx="1.6" ry="4" fill="none" stroke="currentColor" stroke-width="1.6"/>',
  },
  {
    id: 'hole',
    key: '',
    name: 'Weight-saving hole: click a board to cut a 3" hole through it',
    icon: '<rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="8" y="8" width="8" height="8" rx="4" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
  {
    id: 'mouth',
    key: '',
    name: 'Mouth: an opening cut through the side panel (40-mouths.js)',
    icon: '<rect x="3" y="3" width="18" height="18" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M21 9a12 12 0 0 0-12 12" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M9 21h12V9" fill="none" stroke="currentColor" stroke-width="2"/>',
  },
];
// The toolbar's eleven buttons, top to bottom: the tools above, then fit, automatic air paths, centre paths and the
// 3-D view. KEY_DEFAULTS gives their default order and keys. The user can drag the buttons into another order
// (shl.order) and change the keys (shl.keys), both in Edit -> Preferences (31-menus.js). A key belongs to its place
// on the toolbar, not to a button: whatever is dragged there answers to it. The divider stays after the seventh.
const KEY_DEFAULTS = {
  select: '1',
  panel: '2',
  box: '3',
  fabric: '4',
  arc: '5',
  path: '6',
  fiber: '7',
  tube: '8',
  hole: '9',
  fit: 'h',
  autopath: 'j',
  center: 'k',
  align: 'l',
  feet: '', // (no key of its own until one is set in Preferences)
  mouth: '',
};
const SLOT_DEFAULTS = Object.values(KEY_DEFAULTS);
let ORDER = [], // the buttons, top to bottom
  KEYS = [...SLOT_DEFAULTS]; // the key of each place
/** the key of the place a toolbar button is in, as shown (upper case) */
const keyOf = (id) => String(KEYS[ORDER.indexOf(id)] || '').toUpperCase();
function applyKeys() {
  for (const t of TOOLS) t.key = keyOf(t.id);
}
function loadOrder(json) {
  let own = [];
  try {
    own = JSON.parse(json || '[]');
  } catch (e) {}
  const all = Object.keys(KEY_DEFAULTS);
  ORDER = [...new Set((Array.isArray(own) ? own : []).filter((id) => all.includes(id)))];
  if (ORDER.length && !ORDER.includes('tube') && ORDER.includes('fiber'))
    ORDER.splice(ORDER.indexOf('fiber') + 1, 0, 'tube'); // (an order saved before the round port: after Fiberglass)
  if (ORDER.length && !ORDER.includes('hole') && ORDER.includes('tube'))
    ORDER.splice(ORDER.indexOf('tube') + 1, 0, 'hole'); // (and before the hole tool: after the round port)
  ORDER.push(...all.filter((id) => !ORDER.includes(id)));
  applyKeys();
}
function loadKeys(json) {
  let own = null;
  try {
    own = JSON.parse(json || 'null');
  } catch (e) {}
  // (saved as {v: 2, keys}: keys saved before, in arrays laid out for other buttons, are dropped for the defaults)
  own = own && own.v === 2 && Array.isArray(own.keys) ? own.keys : null;
  // (keys saved before a button was added: theirs for the places they had, the new places' defaults after them)
  KEYS =
    Array.isArray(own) && own.length <= SLOT_DEFAULTS.length
      ? [...own.map(String), ...SLOT_DEFAULTS.slice(own.length)]
      : [...SLOT_DEFAULTS];
  applyKeys();
}
loadOrder(LS.get('shl.order'));
loadKeys(LS.get('shl.keys'));

/** the board end's handle: a ring this many screen pixels in radius, and the same circle to grab it by */
var END_R = 10;

let tool = 'select',
  sel = [],
  hover = null,
  holeHot = null, // (a selected hole's corner curve under the pointer or being dragged: {id, i}, drawn red)
  drag = null,
  draft = null,
  mouse = { x: 0, y: 0, wx: 0, wy: 0 },
  snapInfo = null,
  align = 'center',
  spaceDown = false;
const HINTS = {
  select:
    'Drag a board end and the ends joined to it follow (Shift: that end only) · middle = move · between = slide sideways · right-click a corner (joint) or a driver (mounting) · Shift-drag box-selects · Del deletes',
  panel:
    'Click-drag (or click, click) to draw a board · snaps to corners, faces and grid · X switches which face you draw · Shift frees the angle',
  arc: 'Click the start of the curved board, click its end, then move to bend it and click · drag its ends or the round middle handle later · Esc cancels',
  box: 'Drag the outside corners of the cabinet · or drag out from a board, square to it, to build a box on it',
  path: 'Click through the middle of the air channel from the throat/closed end to the mouth · Enter or double-click to finish · Esc cancels',
  driver:
    'Click on a board to mount a driver there · it faces the way the View switch says (Left or Right) · F flips it',
  boundary: 'Draw a line that seals off a chamber without adding wood (e.g. to split one volume into two)',
  mouth:
    'Click the corners of an opening through the side panel · click the first again or double-click to close · Esc cancels',
  tube: 'Press on a board and drag: along the board sets the diameter, away from it the length · a click puts a 4" × 8" port · drag a port to move it, its inner end or a wall to size it, a corner of its bore to flare that end (double-click: round / straight)',
};
// Rhino mode: prompts are on the command line, so the chip over the drawing stays empty (hidden) while selecting
const HINTS_RH = { select: '' };
const hintOf = (t) => (RH() && HINTS_RH[t] != null ? HINTS_RH[t] : HINTS[t]);
// Rhino mode: the toolbar starts the matching command (Line and Rectangle ask for points; the others use the tool)
const TOOLCMD = {
  panel: 'Line',
  arc: 'Arc',
  box: 'Rectangle',
  path: 'AirPath',
  driver: 'Driver',
  boundary: 'Divider',
};
const CMDTOOL = { Line: 'panel', Polyline: 'panel', Rectangle: 'box' };
function pickTool(id) {
  if (!RH()) {
    setTool(id);
    return;
  }
  if (id === 'select') {
    cmdCancel(true);
    setTool('select');
  } else runCmd(TOOLCMD[id]);
}
function markTool() {
  const on = (cmd && CMDTOOL[cmd.name]) || tool;
  document.querySelectorAll('#tools [data-tool]').forEach((b) => b.classList.toggle('on', b.dataset.tool === on));
}
function setTool(t) {
  // a tool that draws the side section only, picked while the view is a flat one (Top, Bottom, Front, Back): the
  // view turns to the side view, ready to draw (in a try: during start-up the viewports' code hasn't run yet). A box
  // is drawn in any view
  if (['arc', 'path'].includes(t))
    try {
      const flat = (id) => ['Top', 'Bottom', 'Front', 'Back'].includes(viewOf(id)),
        id = flat(activeVp) ? activeVp : flat('2d') && !is3d(vpRec(activeVp)) ? '2d' : null;
      if (id) showView(design.mirror ? 'Right' : 'Left', id);
    } catch (e) {}
  tool = t;
  draft = null;
  renderTools();
  $('hint').textContent = hintOf(t);
  draw();
}
function renderTools() {
  const el = $('tools');
  const html = {
    fit: `<button data-act="fit" title="Zoom to fit (${keyOf('fit')})" aria-label="Zoom to fit"><svg viewBox="0 0 24 24"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5" fill="none" stroke="currentColor" stroke-width="2"/></svg></button>`,
    autopath: `<button data-act="autopath" class="${design && design.autoPaths ? 'on' : ''}" title="Find air paths automatically (${design && design.autoPaths ? 'on' : 'off'}) (${keyOf('autopath')})" aria-label="Automatic air paths"><svg viewBox="0 0 24 24"><path d="M4 19c3-9 6-12 16-14" fill="none" stroke="currentColor" stroke-width="2" stroke-dasharray="3 2"/><path d="M15 15l2 2 4-5" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="4" cy="19" r="2" fill="currentColor"/></svg></button>`,
    center: `<button data-act="center" title="Centre the air paths: found paths laid down afresh, drawn ones centred in their channels (${keyOf('center')})" aria-label="Centre paths"><svg viewBox="0 0 24 24"><path d="M3 5h18M3 19h18M6 12h12" stroke="currentColor" stroke-width="2"/></svg></button>`,
    feet: `<button data-act="feet" class="${design && design.feet ? 'on' : ''}" title="Feet: four round feet under the cabinet, sized from its volume (${design && design.feet ? 'on' : 'off'})${keyOf('feet') ? ` (${keyOf('feet')})` : ''}" aria-label="Feet" aria-pressed="${!!(design && design.feet)}"><svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="12" rx="1" fill="none" stroke="currentColor" stroke-width="2"/><rect x="5.5" y="16" width="3.5" height="4" fill="currentColor"/><rect x="15" y="16" width="3.5" height="4" fill="currentColor"/></svg></button>`,
    align: `<button data-act="align" class="${UI.alignEnds !== false ? 'on' : ''}" title="Align: a board's end lines up with the faces of the other boards (inside or outside of the baffle, say), with a dashed guide (${keyOf('align')})" aria-label="Align ends" aria-pressed="${UI.alignEnds !== false}"><svg viewBox="0 0 24 24"><path d="M6 3v18" stroke="currentColor" stroke-width="1.6" stroke-dasharray="2.5 2"/><rect x="6" y="6" width="13" height="4" fill="currentColor"/><rect x="6" y="14" width="8" height="4" fill="currentColor"/></svg></button>`,
  };
  for (const t of TOOLS)
    html[t.id] =
      `<button class="${tool === t.id ? 'on' : ''}" data-tool="${t.id}" title="${esc(t.name)}${RH() ? ` (${TOOLCMD[t.id] || 'Esc'})` : t.key ? ` (${t.key})` : ''}" aria-label="${esc(t.name)}"><svg viewBox="0 0 24 24">${t.icon}</svg></button>`;
  const rows = ORDER.map((id) => html[id]).filter(Boolean);
  rows.splice(TOOLS.length, 0, '<hr>'); // (the divider under the drawing tools)
  el.innerHTML =
    rows.join('') +
    `<button data-act="help" class="helpbtn ${helpOpen ? 'on' : ''}" title="How to use it (?)" aria-label="Help" aria-expanded="${helpOpen}"><svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9.5" fill="none" stroke="currentColor" stroke-width="2"/><path d="M9.2 9.3a2.9 2.9 0 1 1 4.3 2.5c-.9.5-1.5 1.1-1.5 2.2" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="12" cy="17.3" r="1.3" fill="currentColor"/></svg></button>`;
  el.querySelectorAll('button:not([data-act=help])').forEach(
    (b) => (b.dataset.key = keyOf(b.dataset.tool || b.dataset.act)),
  );
  el.querySelectorAll('[data-tool]').forEach((b) => (b.onclick = () => pickTool(b.dataset.tool)));
  markTool();
  el.querySelector('[data-act=fit]').onclick = () => fitActive();
  el.querySelector('[data-act=autopath]').onclick = () => {
    commit();
    design.autoPaths = !design.autoPaths;
    design.autoMute = [];
    renderTools();
    changed();
    flash(
      design.autoPaths
        ? 'Air paths are found automatically from the boards.'
        : `Automatic air paths off — draw paths with the path tool (${keyOf('path')}).`,
    );
  };
  el.querySelector('[data-act=center]').onclick = () => {
    // the found paths are laid down again from scratch (centred, from the chamber's opening to the mouth), and the
    // bends of the paths drawn by hand are centred in their channels
    commit();
    if (design.autoPaths) design.paths = design.paths.filter((p) => !p.auto);
    design.paths.forEach(centerPath);
    changed();
  };
  el.querySelector('[data-act=help]').onclick = () => setHelp(!helpOpen);
  el.querySelector('[data-act=feet]').onclick = () => toggleFeet();
  el.querySelector('[data-act=align]').onclick = () => {
    UI.alignEnds = UI.alignEnds === false;
    saveUI();
    renderTools();
    flash(UI.alignEnds ? 'Align on: board ends line up with the other boards’ faces.' : 'Align off.');
  };
}
// ---- help panel (slides out over the left of the drawing)
let helpOpen = false;
function setHelp(on) {
  helpOpen = !!on;
  $('helpPanel').hidden = !helpOpen;
  LS.set('shl.helpSeen', '1');
  const b = document.querySelector('#tools [data-act=help]');
  if (b) {
    b.classList.toggle('on', helpOpen);
    b.setAttribute('aria-expanded', String(helpOpen));
  }
  if (helpOpen) $('helpPanel').querySelector('.helpbody').scrollTop = 0;
}

// ---------------------------------------------------------------- snapping
function quadsOf(exclude) {
  return design.panels.filter((p) => !exclude || !exclude.has(p.id)).map((p) => ({ p, q: HG.panelQuad(p, design.t) }));
}
function nearestOnSeg(px, py, a, b) {
  const ex = b.x - a.x,
    ey = b.y - a.y,
    L2 = ex * ex + ey * ey;
  let u = L2 ? ((px - a.x) * ex + (py - a.y) * ey) / L2 : 0;
  u = clamp(u, 0, 1);
  return { x: a.x + ex * u, y: a.y + ey * u, u };
}
function lineIntersect(p, d, a, b) {
  // line p + t d with segment a-b
  const ex = b.x - a.x,
    ey = b.y - a.y,
    den = d.x * ey - d.y * ex;
  if (Math.abs(den) < 1e-9) return null;
  const wx = a.x - p.x,
    wy = a.y - p.y,
    u = (wx * d.y - wy * d.x) / den;
  if (u < -1e-6 || u > 1 + 1e-6) return null;
  return { x: a.x + ex * u, y: a.y + ey * u };
}
// the object snaps: board ends and corners, the nearest point on a face, middles (the others are there for later)
const OS_DEFAULT = { end: true, near: true, mid: true, cen: false, int: false, perp: false, off: false };
/** where segments a-b and c-d cross, or null */
function segSegPoint(a, b, c, d) {
  const r = { x: b.x - a.x, y: b.y - a.y },
    s = { x: d.x - c.x, y: d.y - c.y },
    den = r.x * s.y - r.y * s.x;
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c.x - a.x) * s.y - (c.y - a.y) * s.x) / den,
    u = ((c.x - a.x) * r.y - (c.y - a.y) * r.x) / den;
  return t >= 0 && t <= 1 && u >= 0 && u <= 1 ? { x: a.x + r.x * t, y: a.y + r.y * t } : null;
}
/** Where the pointer lands. Classic: the 0/45/90° "magnet" unless opt.free. Rhino mode: Osnap, Grid Snap and Ortho come
 *  from the status bar (Shift flips Ortho), and a typed distance or angle constrains the point relative to opt.from. */
function snap(wx, wy, opt = {}) {
  if (!RH()) return snap0(wx, wy, opt, snapStep(), null);
  const o = { ...opt, free: true, noObjects: opt.noObjects || !UI.osnap };
  let axis = null;
  if (o.from) {
    const dx = wx - o.from.x,
      dy = wy - o.from.y;
    if (rh.ang != null) {
      const ux = Math.cos(rh.ang) * MX(),
        uy = Math.sin(rh.ang),
        sg = Math.sign(dx * ux + dy * uy) || 1;
      axis = { x: ux * sg, y: uy * sg };
    } else if (UI.ortho !== mods.shift)
      axis = Math.abs(dx) >= Math.abs(dy) ? { x: Math.sign(dx) || 1, y: 0 } : { x: 0, y: Math.sign(dy) || 1 };
    else if (!mods.alt) axis = squareLock(dx, dy); // Ortho off: still lock when within 2 degrees of square (Alt frees it)
  }
  if (axis) {
    const L = (wx - o.from.x) * axis.x + (wy - o.from.y) * axis.y;
    wx = o.from.x + axis.x * L;
    wy = o.from.y + axis.y * L;
  } // object snaps are looked for along the locked line
  let s = snap0(wx, wy, o, snapStep(), axis);
  if (o.from && rh.ang != null) {
    const L = (s.x - o.from.x) * axis.x + (s.y - o.from.y) * axis.y;
    s = { x: o.from.x + axis.x * L, y: o.from.y + axis.y * L, kind: s.kind };
  }
  if (o.from && rh.dist != null) {
    let dx = s.x - o.from.x,
      dy = s.y - o.from.y,
      L = hyp(dx, dy);
    if (L < 1e-6) {
      dx = wx - o.from.x;
      dy = wy - o.from.y;
      L = hyp(dx, dy) || 1;
    }
    s = { x: o.from.x + (dx / L) * rh.dist, y: o.from.y + (dy / L) * rh.dist, kind: 'dist' };
  }
  return s;
}
/** A direction within 2 degrees of horizontal or vertical (so 88 to 92 degrees, or -2 to 2) snaps to exactly square:
 *  returns that unit direction, or null. Holding the key that frees the angle (Shift while drawing, Alt on an end) skips it. */
function squareLock(dx, dy) {
  if (!dx && !dy) return null;
  const ang = Math.atan2(dy, dx),
    q = Math.round(ang / (Math.PI / 2)) * (Math.PI / 2);
  return Math.abs(ang - q) <= (2 * Math.PI) / 180 ? { x: Math.round(Math.cos(q)), y: Math.round(Math.sin(q)) } : null;
}
function snap0(wx, wy, opt, g, axis) {
  const tol = 11 / view.k;
  const quads = quadsOf(opt.exclude);
  let best = null;
  const consider = (x, y, kind, pri) => {
    const d = hyp(x - wx, y - wy);
    if (d < tol && (!best || pri < best.pri || (pri === best.pri && d < best.d))) best = { x, y, kind, pri, d };
  };
  const os = OS_DEFAULT,
    objects = !opt.noObjects && !os.off; // the toolbar's Osnap checkboxes (Disable: none of them)
  if (objects) {
    for (const { p, q } of quads) {
      if (os.end) {
        for (const c of q) consider(c.x, c.y, 'corner', 0);
        consider(p.x1, p.y1, 'end', 0);
        consider(p.x2, p.y2, 'end', 0);
      }
      if (os.mid) {
        consider((p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2, 'mid', 1);
        for (const [a, b] of HG.quadEdges(q)) consider((a.x + b.x) / 2, (a.y + b.y) / 2, 'mid', 1);
      }
    }
    if (os.end)
      for (const b of design.boundaries) {
        consider(b.x1, b.y1, 'end', 0);
        consider(b.x2, b.y2, 'end', 0);
      }
    if (os.cen) {
      for (const g of design.arcs || []) {
        const c = circle3(g.a, g.m, g.b);
        if (c) consider(c.x, c.y, 'cen', 1);
      }
      for (const d of design.drivers) consider(d.x, d.y, 'cen', 1);
    }
    if (os.int) {
      // where the faces of two boards cross
      const edges = quads.flatMap(({ q }, i) => HG.quadEdges(q).map((e) => [e, i]));
      for (let i = 0; i < edges.length; i++)
        for (let j = i + 1; j < edges.length; j++) {
          if (edges[i][1] === edges[j][1]) continue;
          const [a, b] = edges[i][0],
            [c, d] = edges[j][0];
          const ip = segSegPoint(a, b, c, d);
          if (ip && hyp(ip.x - wx, ip.y - wy) < tol) consider(ip.x, ip.y, 'int', 0);
        }
    }
    if (os.perp && opt.from)
      for (const { q } of quads)
        for (const [a, b] of HG.quadEdges(q)) {
          // the foot of the square from the start point onto this face
          const ex = b.x - a.x,
            ey = b.y - a.y,
            L2 = ex * ex + ey * ey;
          if (!L2) continue;
          const u = ((opt.from.x - a.x) * ex + (opt.from.y - a.y) * ey) / L2;
          if (u > 0 && u < 1) consider(a.x + ex * u, a.y + ey * u, 'perp', 1);
        }
  }
  if (best) return best;
  // orthogonal lock from an anchor
  let ortho = axis;
  if (!ortho && opt.from && !opt.free) {
    // a narrow magnetic band, not a wide cone: the cursor has to sit within ~5 screen px of the straight (0/45/90 deg)
    // line AND within 2.5 deg of it, so a long board leaves the lock with a small sideways nudge (Alt turns it off)
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y,
      ang = Math.atan2(dy, dx),
      st = Math.PI / 4;
    const a2 = Math.round(ang / st) * st,
      ux = Math.cos(a2),
      uy = Math.sin(a2);
    const off = Math.abs(dx * uy - dy * ux) * view.k;
    const sq = squareLock(dx, dy); // within 2 degrees of square (88 to 92 degrees): always lock to it
    if (sq) ortho = sq;
    else if (off < 5 && Math.abs(ang - a2) < (2.5 * Math.PI) / 180) ortho = { x: ux, y: uy };
  }
  if (objects && os.near) {
    for (const { q } of quads)
      for (const [a, b] of HG.quadEdges(q)) {
        if (ortho) {
          const ip = lineIntersect(opt.from, ortho, a, b);
          if (ip) consider(ip.x, ip.y, 'face', 2);
        }
        if (!axis) {
          const n = nearestOnSeg(wx, wy, a, b);
          consider(n.x, n.y, 'face', 3);
        } // a hard lock only takes faces where they cross the locked line
      }
  }
  if (best) return best;
  if (ortho) {
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y;
    let L = dx * ortho.x + dy * ortho.y;
    L = Math.round(L / g) * g;
    return { x: opt.from.x + ortho.x * L, y: opt.from.y + ortho.y * L, kind: 'ortho' };
  }
  if (opt.from && !opt.noRound) {
    const dx = wx - opt.from.x,
      dy = wy - opt.from.y,
      L0 = hyp(dx, dy) || 1,
      L = Math.max(g, Math.round(L0 / g) * g);
    return { x: opt.from.x + (dx / L0) * L, y: opt.from.y + (dy / L0) * L, kind: 'length' };
  }
  return { x: Math.round(wx / g) * g, y: Math.round(wy / g) * g, kind: 'grid' };
}

// ---------------------------------------------------------------- hit testing
function hit(wx, wy) {
  const tol = 8 / view.k;
  // a driver's cutout corner, along its flare (any driver's): drag it into the board to flare that face of the hole
  {
    const f = cutFlareAt(wx, wy);
    if (f) return { t: 'cutflare', id: f.d.id, face: f.c.face, sg: f.c.sg };
  }
  // handles of selected things first
  for (const s of sel)
    if (s.t === 'tube') {
      const tb = (design.tubes || []).find((q) => q.id === s.id);
      if (!tb) continue;
      const G = tubeGeom(tb),
        rel = { x: wx - tb.x, y: wy - tb.y },
        v = rel.x * G.nx + rel.y * G.ny,
        uS = rel.x * G.ux + rel.y * G.uy,
        u = Math.abs(uS),
        tl = 6 / view.k;
      // a corner of the bore at either end (or the flare there): the flare
      for (const [end, vEnd, f, dirV] of [
        ['o', G.vo, G.ro, -1],
        ['i', G.vi, G.ri, 1],
      ])
        if (u > G.r - tl && u < G.r + f + 2 * tl && (v - vEnd) * dirV > -tl && (v - vEnd) * dirV < f + 2 * tl)
          return { t: 'tubeflare', id: tb.id, end, sg: Math.sign(uS) || 1 };
      // its inner end, anywhere across it: the length; either wall along its straight part: the diameter
      if (Math.abs(v - G.vi) < tl && u <= G.R + tl) return { t: 'tubelen', id: tb.id };
      if (Math.abs(u - (G.r + G.R) / 2) < (G.R - G.r) / 2 + tl && v < G.vo - G.ro - tl && v > G.vi + G.ri + tl)
        return { t: 'tubedia', id: tb.id };
    }
  for (const s of sel) {
    if (s.t === 'arc') {
      const g = (design.arcs || []).find((q) => q.id === s.id);
      if (g) {
        const mm = arcMid(g);
        for (const [k, v] of [
          ['a', g.a],
          ['b', g.b],
          ['m', mm],
        ])
          if (hyp(v.x - wx, v.y - wy) < tol * 1.3) return { t: 'arcpt', id: g.id, k };
      }
    }
    if (s.t === 'panel') {
      const p = design.panels.find((q) => q.id === s.id);
      if (!p || !pickable(p)) continue;
      if (hyp(p.x1 - wx, p.y1 - wy) < END_R / view.k) return { t: 'pend', id: p.id, end: 1 };
      if (hyp(p.x2 - wx, p.y2 - wy) < END_R / view.k) return { t: 'pend', id: p.id, end: 2 };
    }
    if (s.t === 'boundary') {
      const p = design.boundaries.find((q) => q.id === s.id);
      if (!p) continue;
      if (hyp(p.x1 - wx, p.y1 - wy) < tol) return { t: 'bend', id: p.id, end: 1 };
      if (hyp(p.x2 - wx, p.y2 - wy) < tol) return { t: 'bend', id: p.id, end: 2 };
    }
  }
  for (const p of design.paths)
    for (let i = 0; i < p.pts.length; i++)
      if (hyp(p.pts[i].x - wx, p.pts[i].y - wy) < tol) return { t: 'vert', id: p.id, i };
  {
    // board / divider ends anywhere near the pointer (nearest wins, so the right end of a corner gets picked)
    let best = null;
    for (const g of design.arcs || [])
      for (const k of ['a', 'b']) {
        const d = hyp(g[k].x - wx, g[k].y - wy);
        if (d < tol && (!best || d < best.d)) best = { t: 'arcpt', id: g.id, k, d };
      }
    for (const [t, list] of [
      ['pend', design.panels.filter((q) => !q.arc && pickable(q))],
      ['bend', design.boundaries],
    ])
      for (const p of list)
        for (const end of [1, 2]) {
          const d = hyp((end === 1 ? p.x1 : p.x2) - wx, (end === 1 ? p.y1 : p.y2) - wy);
          if (d < tol && (!best || d < best.d)) best = { t, id: p.id, end, zone: 'end', d };
        }
    if (best) {
      delete best.d;
      return best;
    }
  }
  // the wood itself always grabs the board (so a baffle can be moved even where its woofer is drawn);
  // a driver is grabbed by its cone, basket or magnet, off the board
  // a round port: anywhere on its tube
  for (const tb of design.tubes || [])
    if (tubePickable(tb) && inPoly(tubeGeom(tb).body, wx, wy)) return { t: 'tube', id: tb.id };
  const onWood = design.panels.some(
    (p) => pickable(p) && HG.pointInQuad(HG.panelQuad({ ...p, t: (p.t || design.t) + 2 / view.k }, design.t), wx, wy),
  );
  if (!onWood)
    for (const d0 of design.drivers)
      for (const d of d0.iso ? [d0, isoTwin(d0)] : [d0]) {
        // (an isobarik pair's second driver, on the board's other side, grabs the pair)
        const it = d === d0 ? { t: 'driver', id: d0.id } : { t: 'driver', id: d0.id, twin: true };
        if (hyp(d.x - wx, d.y - wy) < Math.max(tol * 2, 30)) return it;
        // anywhere on the drawn driver body (cone, basket, magnet) grabs it too
        const loc = driverLocal(d);
        if (
          loc.outline
            ? inPoly(driverWorld(d, loc.outline), wx, wy)
            : [loc.flange, loc.basket, loc.magnet, loc.cone].some((a) => HG.pointInQuad(driverWorld(d, a), wx, wy))
        )
          return it;
      }
  for (const p of design.paths)
    for (let i = 1; i < p.pts.length; i++) {
      const n = nearestOnSeg(wx, wy, p.pts[i - 1], p.pts[i]);
      if (hyp(n.x - wx, n.y - wy) < tol * 0.8) return { t: 'path', id: p.id, seg: i };
    }
  for (const b of design.boundaries) {
    const n = nearestOnSeg(wx, wy, { x: b.x1, y: b.y1 }, { x: b.x2, y: b.y2 });
    if (hyp(n.x - wx, n.y - wy) < tol) return { t: 'boundary', id: b.id };
  }
  // a board's end point: the blue ring's circle grabs that end, over everything drawn on the board (bevels included)
  for (let i = design.panels.length - 1; i >= 0; i--) {
    const p = design.panels[i];
    if (p.arc || !pickable(p)) continue;
    if (hyp(p.x1 - wx, p.y1 - wy) < END_R / view.k) return { t: 'pend', id: p.id, end: 1, zone: 'end' };
    if (hyp(p.x2 - wx, p.y2 - wy) < END_R / view.k) return { t: 'pend', id: p.id, end: 2, zone: 'end' };
  }
  for (let i = design.panels.length - 1; i >= 0; i--) {
    const p = design.panels[i];
    if (!pickable(p)) continue;
    const q = HG.panelQuad({ ...p, t: (p.t || design.t) + 6 / view.k }, design.t);
    if (!HG.pointInQuad(q, wx, wy)) continue;
    if (p.arc) return { t: 'arc', id: p.arc };
    // zones along the board: ends (free end move), centre 35–65 % (free move), the rest (slide perpendicular)
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      u = ((wx - p.x1) * (p.x2 - p.x1) + (wy - p.y1) * (p.y2 - p.y1)) / (L * L);
    const Lpx = L * view.k,
      endPx = Math.min(Lpx * 0.15, 40);
    if (u * Lpx <= Math.max(endPx, 8)) return { t: 'pend', id: p.id, end: 1, zone: 'end' };
    if ((1 - u) * Lpx <= Math.max(endPx, 8)) return { t: 'pend', id: p.id, end: 2, zone: 'end' };
    if (Lpx < 60 || (u >= 0.35 && u <= 0.65)) return { t: 'panel', id: p.id, zone: 'center' };
    return { t: 'panel', id: p.id, zone: 'perp', u };
  }
  return null;
}
const isSel = (t, id) => sel.some((s) => s.t === t && s.id === id);
/** one driver of the drawing selected: d itself, or (twin) the second of its isobarik pair */
const isSelDrv = (id, twin) => sel.some((s) => s.t === 'driver' && s.id === id && !!s.twin === !!twin);
/** a driver's title: its model, without the maker's name */
function drvModel(key) {
  const s = specOf(key) || {};
  return s.m || String(key || 'Driver').replace(/^[A-Z]+:/, '');
}
/** the drivers in the drawing, counted one by one (an isobarik pair is two): [{d, twin, no}] */
function drawnDrivers() {
  const out = [];
  for (const d of design.drivers) {
    out.push({ d, twin: false, no: out.length + 1 });
    if (d.iso) out.push({ d, twin: true, no: out.length + 1 });
  }
  return out;
}
/** which one it is: "1", "2"… (empty when there is only the one) */
function drvWhich(id, twin) {
  const all = drawnDrivers(),
    me = all.find((q) => q.d.id === id && q.twin === !!twin);
  return me && all.length > 1 ? String(me.no) : '';
}

// ---------------------------------------------------------------- path centring
/** Centre a drawn path's bends in their channels. The path's two ends stay where they are (one sits out in a chamber,
 *  where "the middle across" is the far side of the box, the other at the mouth), and a path the app found by itself is
 *  left alone: it is laid down centred already and is found again whenever the boards change. */
function centerPath(p) {
  if (p.auto) return;
  const quads = design.panels.map((q) => HG.panelQuad(q, design.t));
  const walls = [];
  quads.forEach((q) => walls.push(...HG.quadEdges(q)));
  for (let it = 0; it < 3; it++) {
    for (let i = 0; i < p.pts.length; i++) {
      const a = p.pts[Math.max(0, i - 1)],
        b = p.pts[i],
        c = p.pts[Math.min(p.pts.length - 1, i + 1)];
      let tx, ty;
      if (i === 0) {
        tx = c.x - b.x;
        ty = c.y - b.y;
      } else if (i === p.pts.length - 1) {
        tx = b.x - a.x;
        ty = b.y - a.y;
      } else {
        const l1 = hyp(b.x - a.x, b.y - a.y) || 1,
          l2 = hyp(c.x - b.x, c.y - b.y) || 1;
        tx = (b.x - a.x) / l1 + (c.x - b.x) / l2;
        ty = (b.y - a.y) / l1 + (c.y - b.y) / l2;
      }
      const tl = hyp(tx, ty) || 1;
      tx /= tl;
      ty /= tl;
      const nx = -ty,
        ny = tx;
      if (i === 0 || i === p.pts.length - 1) continue; // the ends stay put
      if (quads.some((q) => HG.pointInQuad(q, b.x, b.y))) continue;
      const dl = HG.castRay(walls, b.x, b.y, nx, ny),
        dr = HG.castRay(walls, b.x, b.y, -nx, -ny);
      if (isFinite(dl) && isFinite(dr) && dl < 4000 && dr < 4000) {
        const sh = (dl - dr) / 2;
        b.x += nx * sh;
        b.y += ny * sh;
        b.x = Math.round(b.x * 10) / 10;
        b.y = Math.round(b.y * 10) / 10;
      }
    }
  }
}

/** Align, for the point a new board starts from: it lines up, across and up, with the faces of the other boards (the x
 *  and the y of their corners) when within 10 px of the pointer, so the new board's end is flush with theirs. An end or
 *  corner it snapped to already is left as it is. */
function alignStart(s, raw) {
  if (UI.alignEnds === false || s.kind === 'end' || s.kind === 'corner') return s;
  const tol = 10 / view.k;
  let bx = null,
    by = null,
    guide = null;
  for (const p of design.panels)
    for (const v of HG.panelQuad(p, design.t)) {
      if (Math.abs(v.x - raw.x) < tol && (bx == null || Math.abs(v.x - raw.x) < Math.abs(bx - raw.x))) {
        bx = v.x;
        guide = v;
      }
      if (Math.abs(v.y - raw.y) < tol && (by == null || Math.abs(v.y - raw.y) < Math.abs(by - raw.y))) {
        by = v.y;
        guide = guide || v;
      }
    }
  if (bx == null && by == null) return s;
  return { ...s, x: bx != null ? bx : s.x, y: by != null ? by : s.y, kind: 'align', guide };
}
/** Align (the toolbar's Align button): an end moving away from `from` lines up with the faces of the other boards. Every
 *  corner of every other board (its front and back faces' ends: never its centre-line) is projected onto the line from
 *  `from`; the nearest one within 10 px pulls the end to it. Returns s, moved and with .guide (the corner it lined up with), or s unchanged. */
function alignEnd(s, from, excl, raw) {
  if (UI.alignEnds === false || !from) return s;
  const L0 = hyp(s.x - from.x, s.y - from.y);
  if (L0 < 1) return s;
  const ux = (s.x - from.x) / L0,
    uy = (s.y - from.y) / L0,
    // measured from where the pointer really is (not where it snapped), so either face of a board can be picked
    L = raw ? (raw.x - from.x) * ux + (raw.y - from.y) * uy : L0,
    tol = 10 / view.k;
  let best = null;
  for (const p of design.panels) {
    if (excl && excl.has(p.id)) continue;
    for (const v of HG.panelQuad(p, design.t)) {
      const a = (v.x - from.x) * ux + (v.y - from.y) * uy,
        d = Math.abs(a - L);
      if (a > 0 && d < tol && (!best || d < best.d)) best = { a, d, v };
    }
  }
  if (!best) return s;
  return { x: from.x + ux * best.a, y: from.y + uy * best.a, kind: 'align', guide: best.v };
}
