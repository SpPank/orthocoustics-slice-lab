// src/app/21-viewports-3d.js: Viewports (Right, Top, Perspective, Front): layout, docking, maximizing; building and
// syncing the 3-D scene (Horn3D) and picking in it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ================================================================ viewports and the 3-D view
// The side-view drawing is one viewport; Top, Perspective and Front are WebGL views of the same boards extruded across
// the cabinet width (window.Horn3D). Layouts: '2d' drawing only, '3d' one 3-D view, 'split' drawing + Perspective,
// 'four' Rhino's 4View (Top | Perspective over Front | drawing).
// Every viewport is the same: any of the views can be picked in it. The 2-D ones (Left, Right, Top, Bottom, Front,
// Back) are the drawing, edited by the same code as the main one (withPane swaps a viewport's canvas in); the 3-D
// ones (Perspective, Orthographic) are the WebGL scene. Each has a canvas for each (.c2, .c3).
const VPS = [
  { id: 'top', el: $('vpTop'), view: 'Top' },
  { id: 'persp', el: $('vpPersp'), view: 'Perspective' },
  { id: 'front', el: $('vpFront'), view: 'Front' },
];
const VP_MAIN = { id: '2d', el: $('vp2d'), view: 'Perspective', title: $('vpTitle2d') }, // the main drawing's viewport
  ALL_VPS = [VP_MAIN, ...VPS],
  VIEWS3 = ['Perspective', 'Orthographic'];
VPS.forEach((v) => {
  v.c2 = v.el.querySelector('canvas.c2');
  v.title = v.el.querySelector('.vptitle');
  v.status = v.el.querySelector('.status'); // (its own status line, when it shows a 2-D view)
});
ALL_VPS.forEach((v) => {
  v.c3 = v.el.querySelector('canvas.c3');
  v.v3 = null;
  v.fresh = true;
  v.stale = true;
  v.failed = false;
});
function vpRec(id) {
  return ALL_VPS.find((q) => q.id === id);
}
/** the view a viewport shows: Left / Right (the side view, as the drawing is turned), Top… or Perspective… */
function vpName(v) {
  const n = (UI.panes || {})[v.id],
    side = design && design.mirror ? 'Right' : 'Left';
  if (v.id === '2d') return VIEWS3.includes(n) ? n : UI.view2d || side;
  const name = n == null ? v.view : n;
  return !name || name === 'Left' || name === 'Right' ? side : name;
}
function is3d(v) {
  return VIEWS3.includes(vpName(v));
}
let activeVp = '2d',
  defLayout = '2d'; // defLayout: the drawing alone (the 3-D view is off until opened)
function layoutNow() {
  return UI.layout || defLayout;
}
function shownVps() {
  const l = layoutNow();
  return l === '2d'
    ? ['2d']
    : l === '3d'
      ? [UI.max3d || 'persp']
      : l === 'split'
        ? ['2d', 'persp']
        : ['top', 'persp', 'front', '2d'];
}
function setLayout(l) {
  UI.layout = l;
  saveUI();
  applyLayout();
}
function applyLayout() {
  const l = layoutNow(),
    shown = shownVps(),
    vps = $('vps');
  vps.dataset.layout = l;
  vpGrid();
  $('vp2d').classList.toggle('show', shown.includes('2d'));
  for (const v of VPS) v.el.classList.toggle('show', shown.includes(v.id));
  if (!shown.includes(activeVp)) activeVp = shown[0];
  refit3d(); // the viewports change shape, so each 3-D view re-frames the model (keeping its direction)
  markVps();
  renderTools();
  requestAnimationFrame(() => {
    resize();
    if (shown.includes('2d') && fitOk()) {
      fit();
      fitted = true;
      draw();
    }
    sync3d(true);
    placeVpSplit();
  });
}
/** the split layout's grid: side by side or stacked (as dragged into place, else stacked when the drawing area is
 *  narrow), which view first, and the sizes. Called by applyLayout and whenever the drawing area changes size. */
function vpGrid() {
  const l = layoutNow(),
    vps = $('vps'),
    sp = UI.split || {};
  const col = l === 'split' && (sp.dir ? sp.dir === 'col' : $('board').clientWidth < 640),
    pFirst = l === 'split' && sp.first === 'persp';
  if (col) vps.dataset.stack = '1';
  else delete vps.dataset.stack;
  $('vp2d').style.order = l === 'split' ? (pFirst ? 2 : 1) : '';
  $('vpPersp').style.order = l === 'split' ? (pFirst ? 1 : 2) : '';
  const sizes = vpSizes(); // the drawing's share: dragged with the handle between the views (default 60 %)
  vps.style.gridTemplateColumns = l === 'split' && !col ? sizes : '';
  vps.style.gridTemplateRows = l === 'split' && col ? sizes : '';
}
/** grid sizes for the split layout from the drawing's share of the space */
function vpSizes() {
  const f = Math.min(0.85, Math.max(0.15, UI.split2d || 0.6)),
    pFirst = (UI.split || {}).first === 'persp';
  const a = pFirst ? 1 - f : f; // share of the first pane
  return `minmax(0, ${a.toFixed(4)}fr) minmax(0, ${(1 - a).toFixed(4)}fr)`;
}
/** the handle between the drawing and the 3-D view: drag it to give one more room */
let vpSplitEl = null;
function placeVpSplit() {
  const vps = $('vps');
  if (!vps) return;
  if (!vpSplitEl) {
    vpSplitEl = document.createElement('div');
    vpSplitEl.id = 'vpSplit';
    vpSplitEl.title = 'Drag to resize the drawing and the 3-D view (double-click: back to 60 / 40)';
    vps.appendChild(vpSplitEl);
    vpSplitEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      try {
        vpSplitEl.setPointerCapture(e.pointerId);
      } catch (err) {}
      vpSplitEl.classList.add('drag');
      let raf = 0;
      const move = (ev) => {
        const r = vps.getBoundingClientRect(),
          col = !!vps.dataset.stack,
          pFirst = (UI.split || {}).first === 'persp';
        const a = col ? (ev.clientY - r.top) / r.height : (ev.clientX - r.left) / r.width; // first pane's share
        UI.split2d = Math.min(0.85, Math.max(0.15, pFirst ? 1 - a : a));
        if (col) vps.style.gridTemplateRows = vpSizes();
        else vps.style.gridTemplateColumns = vpSizes();
        placeVpSplit();
        if (!raf)
          raf = requestAnimationFrame(() => {
            raf = 0;
            resize();
            draw();
            sync3d(true);
          });
      };
      const up = () => {
        vpSplitEl.removeEventListener('pointermove', move);
        vpSplitEl.removeEventListener('pointerup', up);
        vpSplitEl.classList.remove('drag');
        saveUI();
        resize();
        draw();
        sync3d(true);
      };
      vpSplitEl.addEventListener('pointermove', move);
      vpSplitEl.addEventListener('pointerup', up);
    });
    vpSplitEl.addEventListener('dblclick', () => {
      UI.split2d = 0.6;
      saveUI();
      applyLayout();
    });
    if (window.ResizeObserver) new ResizeObserver(() => placeVpSplit()).observe(vps);
  }
  const on = layoutNow() === 'split';
  vpSplitEl.style.display = on ? '' : 'none';
  if (!on) return;
  const first = (UI.split || {}).first === 'persp' ? $('vpPersp') : $('vp2d'),
    r = vps.getBoundingClientRect(),
    f = first.getBoundingClientRect(),
    col = !!vps.dataset.stack;
  vpSplitEl.classList.toggle('col', col);
  if (col)
    Object.assign(vpSplitEl.style, {
      left: '0',
      right: '0',
      width: '',
      top: f.bottom - r.top - 4 + 'px',
      height: '10px',
      bottom: '',
    });
  else
    Object.assign(vpSplitEl.style, {
      top: '0',
      bottom: '0',
      height: '',
      left: f.right - r.left - 4 + 'px',
      width: '10px',
      right: '',
    });
}
/** Side view and Perspective (split layout): drag one by its name tab onto the other and drop it on that view's
 *  left / right / top / bottom half to put it on that side. A click without a drag still opens the view menu. */
let vpDock = null,
  vpDockClickBlock = false;
function vpDockStart(e, id) {
  if (e.button !== 0 || layoutNow() !== 'split') return;
  vpDock = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
  const move = (ev) => {
    const d = vpDock;
    if (!d) return;
    if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    d.on = true;
    ev.preventDefault();
    const other = d.id === '2d' ? $('vpPersp') : $('vp2d'),
      r = other.getBoundingClientRect();
    const inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    let ov = other.querySelector('.vpdrop');
    if (!ov) {
      ov = document.createElement('div');
      ov.className = 'vpdrop';
      other.appendChild(ov);
    }
    if (!inside) {
      d.zone = null;
      ov.dataset.zone = '';
      return;
    }
    const fx = (ev.clientX - r.left) / r.width,
      fy = (ev.clientY - r.top) / r.height;
    const dist = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy }; // the nearest edge decides
    d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'left');
    ov.dataset.zone = d.zone;
    ov.textContent = {
      left: 'Put it on the left',
      right: 'Put it on the right',
      top: 'Put it on top',
      bottom: 'Put it underneath',
    }[d.zone];
    document.body.style.cursor = 'grabbing';
  };
  const up = () => {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    document.querySelectorAll('.vpdrop').forEach((n) => n.remove());
    document.body.style.cursor = '';
    const d = vpDock;
    vpDock = null;
    if (!d || !d.on) return;
    vpDockClickBlock = true;
    setTimeout(() => {
      vpDockClickBlock = false;
    }, 0); // the drag's click doesn't open the menu
    if (!d.zone) return;
    const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === '2d' ? 'persp' : '2d';
    UI.split = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first };
    saveUI();
    applyLayout();
  };
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', up, true);
}
/** Mic and DSP panels: drag one by its name onto the other and drop it on that panel's top / bottom / left / right half */
document.addEventListener('pointerdown', (e) => {
  const t = e.target.closest && e.target.closest('#sideScroll .bartitle');
  if (!t || e.button !== 0) return;
  const me = t.closest('[data-bar]'),
    id = me && me.dataset.bar,
    other = document.querySelector(`#sideScroll [data-bar="${id === 'mic' ? 'dsp' : 'mic'}"]`);
  if (!id || !other) return;
  e.preventDefault();
  const d = { id, x: e.clientX, y: e.clientY, on: false, zone: null };
  const move = (ev) => {
    if (!d.on && Math.hypot(ev.clientX - d.x, ev.clientY - d.y) < 6) return;
    d.on = true;
    ev.preventDefault();
    document.body.style.cursor = 'grabbing';
    const r = other.getBoundingClientRect(),
      inside = ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY >= r.top && ev.clientY <= r.bottom;
    let ov = other.querySelector(':scope > .vpdrop');
    if (!ov) {
      ov = document.createElement('div');
      ov.className = 'vpdrop';
      other.appendChild(ov);
    }
    if (!inside) {
      d.zone = null;
      ov.dataset.zone = '';
      return;
    }
    // nearest edge, measured in pixels (the panels are wide and short, so fractions would always say top / bottom)
    const dist = {
      left: ev.clientX - r.left,
      right: r.right - ev.clientX,
      top: ev.clientY - r.top,
      bottom: r.bottom - ev.clientY,
    };
    dist.left *= (r.height / r.width) * 2;
    dist.right *= (r.height / r.width) * 2; // left / right only near the ends
    d.zone = Object.keys(dist).reduce((a, k) => (dist[k] < dist[a] ? k : a), 'top');
    ov.dataset.zone = d.zone;
    ov.textContent = {
      left: 'Put it on the left',
      right: 'Put it on the right',
      top: 'Put it above',
      bottom: 'Put it below',
    }[d.zone];
  };
  const up = () => {
    document.removeEventListener('pointermove', move, true);
    document.removeEventListener('pointerup', up, true);
    document.querySelectorAll('#sideScroll .vpdrop').forEach((n) => n.remove());
    document.body.style.cursor = '';
    if (!d.on || !d.zone) return;
    const first = d.zone === 'left' || d.zone === 'top' ? d.id : d.id === 'mic' ? 'dsp' : 'mic';
    UI.bars = { dir: d.zone === 'left' || d.zone === 'right' ? 'row' : 'col', first };
    saveUI();
    refreshLegend();
  };
  document.addEventListener('pointermove', move, true);
  document.addEventListener('pointerup', up, true);
});
/** Rhino: double-click a viewport title to maximise it, again to go back */
function toggleMax(id) {
  const l = layoutNow();
  if (l === '2d' || l === '3d') {
    setLayout(UI.prev && UI.prev !== l ? UI.prev : 'split');
    return;
  }
  UI.prev = l;
  if (id !== '2d') UI.max3d = id;
  setLayout(id === '2d' ? '2d' : '3d');
}
function markVps() {
  if (!design) return;
  const many = shownVps().length > 1;
  $('vp2d').classList.toggle('on', many && activeVp === '2d');
  $('vpTitle2d').textContent =
    (RH() && !is3d(VP_MAIN) && !UI.view2d ? (design.mirror ? 'Left' : 'Right') : viewOf('2d')) + ' ▾';
  for (const v of VPS) {
    v.el.classList.toggle('on', many && activeVp === v.id);
    v.title.textContent = viewOf(v.id) + ' ▾';
  }
  for (const v of ALL_VPS) v.el.classList.toggle('is3d', is3d(v));
}
function setActiveVp(id) {
  if (activeVp === id) return;
  activeVp = id;
  markVps();
  sync3d(); // (what is see-through follows the 2-D view in use)
}
function ensure3d(v) {
  if (v.v3 || v.failed) return v.v3;
  try {
    v.v3 = window.Horn3D ? window.Horn3D.create(v.c3) : null;
  } catch (e) {
    console.error(e);
    v.v3 = null;
  }
  if (!v.v3) {
    v.failed = true;
    const m = document.createElement('div');
    m.className = 'vpmsg';
    m.textContent = 'The 3-D view needs WebGL, which is switched off or unavailable in this browser.';
    v.el.appendChild(m);
    return null;
  }
  v.v3.setView(is3d(v) ? vpName(v) : v.view);
  attach3d(v);
  addCut3d(v);
  return v.v3;
}
/** a 3-D viewport's O and its slider (if up) to match its cut-away: lit when there is one; the knob at the cut, the
 *  blue band its ghosted thickness either side */
function cut3dSync(v) {
  const cam = v.v3 && v.v3.cam,
    w = v.el.querySelector('.cut3d');
  if (!cam || !w) return;
  w.querySelector('.slicebtn').classList.toggle('on', cam.cut > 0 || cam.cutW > 0);
  const s = w.querySelector('.slicer');
  if (!s) return;
  if (document.activeElement !== s) s.value = cam.cut;
  const p = cam.cut,
    f = cam.cutW || 0;
  s.style.setProperty('--sa', (f > 0 ? p * (1 - f) * 100 : 0) + '%');
  s.style.setProperty('--sb', (f > 0 ? (p + f * (1 - p)) * 100 : 0) + '%');
}
/** a 3-D viewport's O button (its bottom right corner) and the vertical slider it opens: the cut-away, from every face
 *  drawn (at the bottom) to only the edges (at the top), the faces nearest the camera going first */
function addCut3d(v) {
  const w = document.createElement('span');
  w.className = 'slicewrap cut3d';
  w.innerHTML = `<button class="chip slicebtn" title="Cut away from the camera: up for more edges, down for solid (middle-drag the view: the same; to the left, a ghosted thickness)">O</button>`;
  v.el.appendChild(w);
  const b = w.firstChild;
  b.onclick = () => {
    b.blur();
    const pop = w.querySelector('.slicepop');
    if (pop) return void pop.remove();
    const p = document.createElement('span');
    p.className = 'slicepop';
    p.innerHTML = `<input type="range" class="slicer" min="0" max="1" step="any" value="${v.v3.cam.cut || 0}" aria-label="Cut away" style="height: ${Math.round(v.el.clientHeight / 2)}px">`;
    w.appendChild(p);
    p.firstChild.oninput = (e) => {
      v.v3.cam.cut = +e.target.value;
      cut3dSync(v);
      v.v3.render();
    };
    cut3dSync(v);
    // dragged to the left as well: the ghosted thickness toward the camera (the slider's height: all of the way)
    const sl = p.firstChild;
    let x0 = null,
      w0 = 0;
    sl.addEventListener('pointerdown', (e) => {
      x0 = e.clientX;
      w0 = v.v3.cam.cutW || 0;
    });
    sl.addEventListener('pointermove', (e) => {
      if (x0 == null || !e.buttons) return;
      v.v3.cam.cutW = clamp(w0 + (x0 - e.clientX) / (sl.getBoundingClientRect().height || 1), 0, 1);
      cut3dSync(v);
      v.v3.render();
    });
    sl.addEventListener('pointerup', () => (x0 = null));
  };
  b.ondblclick = () => {
    v.v3.cam.cut = 0;
    v.v3.cam.cutW = 0;
    b.classList.remove('on');
    const pop = w.querySelector('.slicepop');
    if (pop) pop.remove();
    v.v3.render();
  };
  // (a click anywhere else puts the slider away)
  document.addEventListener(
    'pointerdown',
    (e) => {
      const pop = w.querySelector('.slicepop');
      if (pop && !w.contains(e.target)) pop.remove();
    },
    true,
  );
  // (the viewport's own mouse handling leaves it alone)
  for (const t of ['pointerdown', 'wheel', 'dblclick', 'contextmenu'])
    w.addEventListener(t, (e) => e.stopPropagation());
}
const col01 = (hex) => rgbArr(hex).map((q) => q / 255);
/** the boards' outlines as the Top and Front views lay them out (their round-overs and joint styles), back in the
 *  model: per axis (x: Top, y: Front) a Map board id (-1, -2: the side panels) -> [[z, a], ...], a along that axis */
function flatOutlines() {
  // (laid out straight, the side panels square: warpScene angles them after, every board with them, so the side
  // panels' ends stay flush with the boards they meet and the top and bottom with the side panels)
  const keepTaper = design.taper;
  design.taper = undefined;
  try {
    return flatOutlinesStraight();
  } finally {
    design.taper = keepTaper;
    if (keepTaper) HG.computeJoints(design);
  }
}
function flatOutlinesStraight() {
  const out = { x: new Map(), y: new Map(), pieces: [], dados: [] };
  for (const [ax, fv] of [
    ['x', 'Top'],
    ['y', 'Front'],
  ]) {
    HG.computeJoints(design); // (a view is laid out from the model's joints, not the last view's)
    const keepSO = SLICE_OFF; // (as it was: this can run inside a section's own build)
    SLICE_OFF = true; // (the 3-D model is the views' middle, not a slice)
    let vd;
    try {
      vd = viewDesign(fv);
    } finally {
      SLICE_OFF = keepSO;
    }
    // (a board set in a dado in a side panel: the side panel is grooved for it in 3-D)
    for (const j of HG.computeJoints(vd) || [])
      if (j.resolved === 'dado' && j.b && j.b.id < 0 && j.a && j.a.id > 0) out.dados.push({ side: j.b.id, id: j.a.id });
    // (in the straight model: warpScene bends the boards after)
    // (a sloped board is in the view only where it crosses the slice: the 3-D board keeps its own shape)
    // (the Top view's outside, when a corner of it is bevelled: the boards it doesn't show, the top and bottom, are cut
    // to it too, so a rounded corner runs through them)
    // (each point back in the model, its round's NURBS arc with it: the 3-D views draw that exact)
    const toModel = (q) =>
      HG.nurbs.mapPts(HG.withRabbets(q.id, HG.panelOutline(q, vd.t)), ([x, y]) => {
        const m = viewStraight(fv, q.id, viewInv(fv, x, y));
        return [m.z, m.a];
      });
    if (ax === 'x' && vd.panels.some((q) => q.bev && Object.values(q.bev).some((b) => b && b.mm > 0))) {
      const pts = vd.panels.filter((r) => !r._sloped).flatMap(toModel);
      if (pts.length > 2) out.plan = window.Horn3D.hull(pts);
    }
    for (const q of vd.panels.filter((r) => !r._sloped)) out[ax].set(q.id, toModel(q));
    // (a board sloped across the Front view, a bottom running down to the back: the view cuts it at a slant, thicker.
    // Its outline as it is built level at its first end's height: across the width as far as the view runs it, its
    // own thickness, the view's rounds on its corners true circles; the 3-D board is turned to its slope after, so
    // its rounds run its whole length, round in its own section like the side panels')
    if (ax === 'y')
      for (const q of vd.panels.filter((r) => r._sloped)) {
        const p = design.panels.find((r) => r.id === q.id);
        if (!p) continue;
        const m = (x, y) => {
            const r = viewStraight(fv, q.id, viewInv(fv, x, y));
            return [r.z, r.a];
          },
          L = Math.hypot(q.x2 - q.x1, q.y2 - q.y1) || 1,
          e1 = m(q.x1, q.y1),
          e2 = m(q.x2, q.y2),
          up = m(q.x1 - (q.y2 - q.y1) / L, q.y1 + (q.x2 - q.x1) / L)[1] - e1[1], // (where its + face is)
          // (the level board's own + face: up when it runs toward +z)
          same = Math.sign(up) === Math.sign(e2[0] - e1[0]),
          bev = q.bev
            ? Object.fromEntries(
                Object.entries(q.bev).map(([k, b]) => [same ? k : k[0] + (k[1] === '+' ? '-' : '+'), b]),
              )
            : null,
          lvl = { x1: e1[0], y1: p.y1, x2: e2[0], y2: p.y1, t: p.t || design.t, ...(bev ? { bev } : {}) };
        (out.yl = out.yl || new Map()).set(
          q.id,
          HG.nurbs.mapPts(HG.panelOutline(lvl, lvl.t), (v) => v),
        );
      }
  }
  HG.computeJoints(design); // (the corner cuts are kept per design: the model's again)
  return out;
}
/** the cabinet's outside corners where a side panel's rounded edges meet a corner rounded in the side view: there the
 *  boards are each rounded on their own and meet in steps. The true shape is what a round-over bit of the side's round
 *  (p) cuts running round the side view's outline: at depth q into the side's round the outline is shrunk by
 *  δ = p − √(p² − q²), its straight edges moved in by δ and its corner arc (radius r, centre C) made r − δ about the
 *  same centre. With r = p that is the ball (a sphere); a larger corner a smooth torus patch; a smaller one the arc
 *  closes and the two rounds meet in a mitre. Near each such corner everything of the boards outside that shape is
 *  cut away (triangles cut on the zone's planes, split finer where they cross the shape, what reaches out put on it),
 *  and the corner's patch is added, exact at every point. hl: the side view's outline with its rounds; plan: the Top
 *  view's (or none) */
/** roundCorners3, kept: it takes ~0.3 s and gives the same as long as the cabinet's own shape, its outline and what
 *  is drawn of it do; moving or copying the cabinet (System mode) changes none of that */
var roundKept = new Map(), // (key -> the result: one for each cabinet built, the others' too)
  rcObjCache = null; // (each board's rounded result, by its mesh: roundCorners3)
function roundCornersKept(objs, hl, W, t, plan) {
  const strip = { ...design };
  for (const f of [
    'places',
    'pendingPlace',
    'off',
    'copies',
    'copyGap',
    'pans',
    'turn',
    'tilt',
    'hidden',
    'name',
    'cam',
  ])
    delete strip[f];
  const key = JSON.stringify([
      strip,
      hl,
      W,
      t,
      plan,
      appMode(),
      SLICE_OFF,
      ONE_COPY,
      copyOffsets3(design),
      objs.map((o) => [o.key, o.color, o.edge, o.alpha, o.sel, o.mesh.t.length]),
    ]),
    n = objs.length;
  // (copies of the meshes, kept and given out: what comes after, the shaping of turned boards, changes them in place)
  const cl = (m) =>
    Object.assign(Object.create(Object.getPrototypeOf(m)), m, { t: m.t.slice(), l: m.l && m.l.slice() });
  if (!roundKept) roundKept = new Map(); // (a 3-D build can come before this file's start-up has run)
  const hit = roundKept.get(key);
  if (hit) {
    hit.meshes.forEach((m, i) => (objs[i].mesh = cl(m)));
    objs.push(...hit.added.map((o) => ({ ...o, mesh: cl(o.mesh) })));
    return;
  }
  roundCorners3(objs, hl, W, t, plan);
  // (only when it kept the objects it was given, in order, and added after them)
  if (objs.length >= n) {
    roundKept.set(key, {
      meshes: objs.slice(0, n).map((o) => cl(o.mesh)),
      added: objs.slice(n).map((o) => ({ ...o, mesh: cl(o.mesh) })),
    });
    if (roundKept.size > 8) roundKept.delete(roundKept.keys().next().value);
  }
}
/** the round-over's shape near each corner (roundCorners3's corners K) for the exact surfaces (nurbs3d.js): every
 *  board's surfaces there cut to it on the GPU (mesh.zones), and its skin added to the side panel as NURBS patches,
 *  exact: the arc swept in (a torus patch, the ball when the corner's round r is the side's p), and the two rounds
 *  along its edges up to the zone's ends (where r < p, up to the mitre where they meet once the arc has closed) */
function roundSkin(objs, corners) {
  const NB = window.Horn3D.Nurbs;
  if (!NB) return;
  const zones = corners.map((K) => ({
    C: K.C,
    r: K.r,
    p: K.p,
    n1: K.n1,
    n2: K.n2,
    u1: K.u1,
    u2: K.u2,
    nz: K.nz,
    Xe: K.Xe,
    L: K.L,
  }));
  for (const o of objs) if (/^(panel|side):/.test(o.key) && o.mesh.parts) o.mesh.zones = zones;
  // (the round's arc in (ρ, depth into the side's round) from angle a0 to a1: centre (r - p, 0), radius p)
  const parc = (K, a0, a1) => {
    const h = (a1 - a0) / 2,
      cr = K.r - K.p,
      m = K.p / Math.cos(h);
    return [
      [cr + K.p * Math.cos(a0), K.p * Math.sin(a0), 1],
      [cr + m * Math.cos(a0 + h), m * Math.sin(a0 + h), Math.cos(h)],
      [cr + K.p * Math.cos(a1), K.p * Math.sin(a1), 1],
    ];
  };
  // (a point of the model from (ρ, depth) along unit direction d in the side view, moved by o there)
  const pt = (K, q, d, o) => [K.Xe + K.nz * q[1], K.C[0] + q[0] * d[0] + o[0], K.C[1] + q[0] * d[1] + o[1]];
  for (const K of corners) {
    const o = objs.find((q) => q.key === 'side:' + K.side);
    if (!o || !o.mesh.parts) continue;
    const list = [],
      th = Math.acos(Math.max(-1, Math.min(1, K.n1[0] * K.n2[0] + K.n1[1] * K.n2[1]))),
      ct = Math.cos(th / 2),
      mid = [(K.n1[0] + K.n2[0]) / (1 + Math.cos(th)), (K.n1[1] + K.n2[1]) / (1 + Math.cos(th))],
      // (where the arc closes: ρ = 0)
      am = K.r >= K.p ? Math.PI / 2 : Math.acos(Math.max(-1, Math.min(1, (K.p - K.r) / K.p))),
      Z = [0, 0];
    // the corner: ρ times the side view's directions from n1 to n2 (a NURBS arc too), swept in
    if (am > 1e-6) {
      const A = parc(K, 0, am),
        D = [
          [K.n1, 1],
          [mid, ct],
          [K.n2, 1],
        ],
        C = [];
      for (let j = 0; j < 3; j++) for (let i = 0; i < 3; i++) C.push([...pt(K, A[j], D[i][0], Z), A[j][2] * D[i][1]]);
      list.push({ C, g: 2 });
    }
    // the rounds along the two edges, from the zone's end to the arc (or the mitre)
    const strip = (A, d, o0, endDir) => {
      const C = [];
      for (const row of [0, 1, 2])
        for (let i = 0; i < 3; i++) {
          const a = pt(K, A[i], d, o0),
            b = pt(K, A[i], endDir, Z);
          C.push(
            row === 0 ? [...a, A[i][2]] : row === 2 ? [...b, A[i][2]] : [...a.map((v, k) => (v + b[k]) / 2), A[i][2]],
          );
        }
      list.push({ C, g: 1 });
    };
    const back1 = [-K.L * K.u1[0], -K.L * K.u1[1]],
      back2 = [K.L * K.u2[0], K.L * K.u2[1]];
    if (am > 1e-6) {
      const A = parc(K, 0, am);
      strip(A, K.n1, back1, K.n1);
      strip(A, K.n2, back2, K.n2);
    }
    if (am < Math.PI / 2 - 1e-6) {
      // (past where the arc closed: each round on to the line where the two meet)
      const A = parc(K, am, Math.PI / 2);
      strip(A, K.n1, back1, mid);
      strip(A, K.n2, back2, mid);
    }
    const sk = NB.skin(list);
    o.mesh.parts = [...o.mesh.parts, sk];
  }
}
function roundCorners3(objs, hl, W, t, plan) {
  if (!plan || hl.length < 3) return;
  // the square outline: the boards with their ends as cut, no rounds
  const sq = window.Horn3D.hull(
    design.panels.filter((p) => !p.arc).flatMap((p) => HG.panelQuad(p, p.t || t).map((v) => [v.x, v.y])),
  );
  if (sq.length < 3) return;
  // (the distance from point V along unit direction b to the rounded outline's edge, or Infinity)
  const ray = (V, b) => {
    let best = Infinity;
    hl.forEach((A, i) => {
      const B = hl[(i + 1) % hl.length],
        ex = B[0] - A[0],
        ey = B[1] - A[1],
        den = b[0] * ey - b[1] * ex;
      if (Math.abs(den) < 1e-12) return;
      const s = ((A[0] - V[0]) * ey - (A[1] - V[1]) * ex) / den,
        u = ((A[0] - V[0]) * b[1] - (A[1] - V[1]) * b[0]) / den;
      if (s >= -1e-9 && u >= -1e-9 && u <= 1 + 1e-9) best = Math.min(best, s);
    });
    return best;
  };
  // (the outline's winding, for each edge's outward side)
  const area = sq.reduce((a, P, i) => {
      const Q = sq[(i + 1) % sq.length];
      return a + P[0] * Q[1] - Q[0] * P[1];
    }, 0),
    ccw = area > 0,
    xs = sq.map((P) => P[0]),
    xMid = (Math.min(...xs) + Math.max(...xs)) / 2,
    corners = [],
    // (the Top view outline across the middle: its full depth, the side's rounds measured in from it)
    mid = sliceAt(plan, W / 2) || [Math.min(...xs), Math.max(...xs)];
  sq.forEach((V, i) => {
    const Pv = sq[(i + sq.length - 1) % sq.length],
      Nx = sq[(i + 1) % sq.length],
      d1 = [V[0] - Pv[0], V[1] - Pv[1]],
      d2 = [Nx[0] - V[0], Nx[1] - V[1]],
      l1 = Math.hypot(...d1),
      l2 = Math.hypot(...d2);
    if (l1 < 1e-6 || l2 < 1e-6) return;
    const u1 = [d1[0] / l1, d1[1] / l1],
      u2 = [d2[0] / l2, d2[1] / l2],
      // (outward normals of the two edges meeting at V)
      n1 = ccw ? [u1[1], -u1[0]] : [-u1[1], u1[0]],
      n2 = ccw ? [u2[1], -u2[0]] : [-u2[1], u2[0]],
      bl = Math.hypot(n1[0] + n2[0], n1[1] + n2[1]);
    if (bl < 1e-6) return;
    const b = [-(n1[0] + n2[0]) / bl, -(n1[1] + n2[1]) / bl], // (into the box, halfway between the faces)
      sinH = Math.max(0.05, -(b[0] * n1[0] + b[1] * n1[1])), // (sin of half the corner's inside angle)
      d = ray(V, b);
    if (!isFinite(d) || d < 0.5) return; // (a sharp corner in the side view)
    const r = d / (1 / sinH - 1);
    if (!(r > 0.5) || r > 1000) return;
    const C = [V[0] + (b[0] * r) / sinH, V[1] + (b[1] * r) / sinH];
    // each side panel: its edge rounded there too (its Top view outline in from the square by the round, p)
    for (const [z0, nz] of [
      [-t, -1],
      [W + t, 1],
    ]) {
      const sl = sliceAt(plan, z0 - nz * 1e-4);
      if (!sl) continue;
      const p = Math.min(V[0] > xMid ? mid[1] - sl[1] : sl[0] - mid[0], 2 * t);
      if (!(p > 0.5)) continue;
      corners.push({ C, r, p, n1, n2, u1, u2, nz, Xe: z0 - nz * p, L: r / sinH + p + 2, side: nz < 0 ? 'a' : 'b' });
    }
  });
  if (!corners.length) return;
  roundSkin(objs, corners);
  const eps = 1e-7,
    dot2 = (a, b) => a[0] * b[0] + a[1] * b[1],
    // (depth into the side's round, and how far in the outline is there)
    depth = (v, K) => (v[0] - K.Xe) * K.nz,
    shrink = (q, K) => (q <= 0 ? 0 : q >= K.p ? K.p : K.p - Math.sqrt(K.p * K.p - q * q)),
    // (how far point v is inside the outline shrunk for its depth: below 0 outside the shape)
    margin = (v, K) => {
      // (written out: run for every point the corners test)
      const w0 = v[1] - K.C[0],
        w1 = v[2] - K.C[1],
        s = shrink(depth(v, K), K);
      let m = Math.min(K.r - (w0 * K.n1[0] + w1 * K.n1[1]), K.r - (w0 * K.n2[0] + w1 * K.n2[1]));
      if (w0 * K.u1[0] + w1 * K.u1[1] >= 0 && -(w0 * K.u2[0] + w1 * K.u2[1]) >= 0)
        m = Math.min(m, K.r - Math.sqrt(w0 * w0 + w1 * w1));
      return m - s;
    },
    // (where edge a-b crosses a plane: worked out the same whichever way round the edge is taken, so the
    // triangles on both sides of it get the very same point)
    cut = (a, b, sa, sb) => {
      let k = 0;
      while (k < 3 && a[k] === b[k]) k++;
      if (k < 3 && a[k] > b[k]) [a, b, sa, sb] = [b, a, sb, sa];
      const f = sa / (sa - sb);
      return a.map((x, j) => x + (b[j] - x) * f);
    },
    // (polygon poly split by plane s(v) = 0: [the part where s ≥ 0, the rest], either null when empty)
    split = (poly, s0) => {
      const s = poly.map(s0);
      if (s.every((x) => Math.abs(x) <= eps)) return [null, poly]; // (lying in the plane: a board's inside face)
      if (s.every((x) => x >= -eps)) return [poly, null];
      if (s.every((x) => x <= eps)) return [null, poly];
      const P = [],
        Q = [];
      poly.forEach((v, i) => {
        const j = (i + 1) % poly.length;
        if (s[i] >= -eps) P.push(v);
        if (s[i] <= eps) Q.push(v);
        if ((s[i] > eps && s[j] < -eps) || (s[i] < -eps && s[j] > eps)) {
          const x = cut(v, poly[j], s[i], s[j]);
          P.push(x);
          Q.push(x);
        }
      });
      return [P.length >= 3 ? P : null, Q.length >= 3 ? Q : null];
    },
    // (a triangle crossing into the skin: its longest edge halved until it is short, the parts reaching the skin
    // dropped, the rest kept; inside the boards, hidden by the skin)
    refine = (a, b, c, K, acc) => {
      const ma = margin(a, K),
        mb = margin(b, K),
        mc = margin(c, K);
      if (ma >= 0.3 && mb >= 0.3 && mc >= 0.3) return acc.push([a, b, c]);
      const d = (p, q) => Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]),
        e0 = d(a, b),
        e1 = d(b, c),
        e2 = d(c, a),
        k = e0 >= e1 && e0 >= e2 ? 0 : e1 >= e2 ? 1 : 2,
        ek = k === 0 ? e0 : k === 1 ? e1 : e2,
        lim = 0.3 - 2 * ek;
      if (ek <= K.h || (ma < lim && mb < lim && mc < lim)) return;
      if (k === 1) return refine(b, c, a, K, acc);
      if (k === 2) return refine(c, a, b, K, acc);
      const m = new Array(a.length);
      for (let j = 0; j < a.length; j++) m[j] = (a[j] + b[j]) / 2;
      refine(a, m, c, K, acc);
      refine(m, b, c, K, acc);
    },
    // the outline at depth q into the side's round, across the zone: [w (from C), normal (2-D)] from the zone's end
    // along edge 1, round the corner (its arc shrunk, or where the two edges meet once it has closed), to its end
    // along edge 2. nf: the arc's steps
    profile = (q, K, nf) => {
      const s = shrink(q, K),
        R = K.r - s,
        P = [];
      let T1, T2;
      if (R >= 0) ((T1 = [K.n1[0] * R, K.n1[1] * R]), (T2 = [K.n2[0] * R, K.n2[1] * R]));
      else {
        // (the two edges moved in by s meet: w·n1 = w·n2 = R)
        const det = K.n1[0] * K.n2[1] - K.n1[1] * K.n2[0];
        T1 = T2 = [(R * K.n2[1] - R * K.n1[1]) / det, (K.n1[0] * R - K.n2[0] * R) / det];
      }
      const a1 = -K.L - dot2(T1, K.u1),
        a2 = -K.L + dot2(T2, K.u2);
      P.push([[T1[0] + a1 * K.u1[0], T1[1] + a1 * K.u1[1]], K.n1]);
      P.push([T1, K.n1]);
      for (let j = 1; j < nf; j++) {
        const f = (K.sg * K.th * j) / nf,
          dy = K.n1[0] * Math.cos(f) - K.n1[1] * Math.sin(f),
          dz = K.n1[0] * Math.sin(f) + K.n1[1] * Math.cos(f);
        P.push([R >= 0 ? [dy * R, dz * R] : T1, [dy, dz]]);
      }
      P.push([T2, K.n2]);
      P.push([[T2[0] - a2 * K.u2[0], T2[1] - a2 * K.u2[1]], K.n2]);
      return P;
    };
  for (const K of corners) {
    K.h = Math.min(K.r, K.p) / 8;
    K.th = Math.acos(Math.max(-1, Math.min(1, dot2(K.n1, K.n2))));
    K.sg = K.n1[0] * K.n2[1] - K.n1[1] * K.n2[0] < 0 ? -1 : 1;
    K.nf = Math.max(2, Math.ceil((K.th / (Math.PI / 2)) * 16));
    // (the zone's three planes: the side's round begins; back along each edge as far as the zone reaches)
    K.planes = [
      (v) => depth(v, K),
      (v) => (v[1] - K.C[0]) * K.u1[0] + (v[2] - K.C[1]) * K.u1[1] + K.L,
      (v) => -((v[1] - K.C[0]) * K.u2[0] + (v[2] - K.C[1]) * K.u2[1]) + K.L,
    ];
    // (the side face's part in the zone: inside the outline shrunk by the whole round, as half-planes)
    const top = profile(K.p, K, K.nf);
    K.cap = [];
    top.slice(0, -1).forEach(([a], i) => {
      const b = top[i + 1][0],
        l = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (l < 1e-9) return;
      const n = [(b[1] - a[1]) / l, (a[0] - b[0]) / l],
        // (pointing in: the side the outline's other points are on, it being convex)
        sgn = top.reduce((s, [w]) => s + n[0] * (w[0] - a[0]) + n[1] * (w[1] - a[1]), 0) >= 0 ? 1 : -1;
      K.cap.push((v) => sgn * (n[0] * (v[1] - K.C[0] - a[0]) + n[1] * (v[2] - K.C[1] - a[1])));
    });
  }
  const changed = new Set();
  // (each board's result kept, by the corners and the board's own mesh: a driver moved on the baffle changes only the
  // baffle, so only it is worked again)
  const cKey = JSON.stringify([
      hl,
      W,
      t,
      plan,
      corners.map((K) => [K.C, K.r, K.p, K.n1, K.n2, K.nz, K.Xe, K.L, K.side]),
    ]),
    hashT = (a) => {
      let h = 2166136261 >>> 0;
      for (let i = 0; i < a.length; i++) h = Math.imul(h ^ ((a[i] * 1000) | 0), 16777619) >>> 0;
      return h.toString(36) + ':' + a.length;
    },
    done = new Set();
  rcObjCache = rcObjCache || new Map();
  for (const o of objs) {
    if (!/^(panel|side):/.test(o.key)) continue;
    o._rk = cKey + '|' + o.key + '|' + hashT(o.mesh.t);
    const hit = rcObjCache.get(o._rk);
    if (hit) {
      o.mesh.t = hit.t.slice();
      if (hit.l) o.mesh.l = hit.l.slice();
      done.add(o);
    }
  }
  for (const o of objs) {
    if (!/^(panel|side):/.test(o.key) || done.has(o)) continue;
    const src = o.mesh.t,
      acc = [];
    let any = false;
    for (let i = 0; i + 17 < src.length; i += 18) {
      const tri = [0, 6, 12].map((j) => Array.from(src.slice(i + j, i + j + 6)));
      let pcs = [{ p: tri, K: null }];
      for (const K of corners) {
        const next = [];
        for (const pc of pcs) {
          if (pc.K) {
            next.push(pc);
            continue;
          }
          let cand = [pc.p];
          for (const s0 of K.planes) {
            const c2 = [];
            for (const poly of cand) {
              const [P, Q] = split(poly, s0);
              if (Q) next.push({ p: Q, K: null });
              if (P) c2.push(P);
            }
            cand = c2;
          }
          for (const poly of cand) next.push({ p: poly, K });
        }
        pcs = next;
      }
      for (let { p, K } of pcs) {
        if (K) any = true;
        if (K && p.every((v) => Math.abs(depth(v, K) - K.p) < 1e-3)) {
          // (on the side face: cut to the outline shrunk by the round)
          for (const s0 of K.cap) p = p && split(p, s0)[0];
          if (!p) continue;
          K = null;
        }
        for (let k = 1; k + 1 < p.length; k++) {
          const f3 = [p[0], p[k], p[k + 1]];
          if (!K) {
            acc.push(...f3);
            continue;
          }
          const fine = [];
          refine(...f3, K, fine);
          for (const g of fine) acc.push(...g.map((v) => v.slice()));
        }
      }
    }
    if (!any) continue;
    const out = new Array(acc.length * 6);
    let n = 0;
    for (const v of acc) for (let j = 0; j < 6; j++) out[n++] = v[j];
    o.mesh.t = out;
    changed.add(o);
  }
  // each corner's skin, on its side panel: the outline swept in from where the side's round begins to the side face,
  // shrinking as the round goes in; each point and its normal exact
  for (const K of corners) {
    const o = objs.find((q) => q.key === 'side:' + K.side);
    if (!o || done.has(o)) continue;
    const N = 16,
      rows = [];
    for (let i = 0; i <= N; i++) {
      const ps = ((Math.PI / 2) * i) / N,
        q = K.p * Math.sin(ps),
        c = K.p * Math.cos(ps),
        X = K.Xe + K.nz * q;
      rows.push(
        profile(q, K, K.nf).map(([w, n]) => [
          X,
          K.C[0] + w[0],
          K.C[1] + w[1],
          (K.nz * q) / K.p,
          (n[0] * c) / K.p,
          (n[1] * c) / K.p,
        ]),
      );
    }
    const T = o.mesh.t,
      tri = (a, b, c) => {
        const n = [
            (b[1] - a[1]) * (c[2] - a[2]) - (b[2] - a[2]) * (c[1] - a[1]),
            (b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2]),
            (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0]),
          ],
          l = Math.hypot(...n);
        if (l < 1e-9) return;
        // (facing out, the way the shape's normal points)
        const V =
          n[0] * (a[3] + b[3] + c[3]) + n[1] * (a[4] + b[4] + c[4]) + n[2] * (a[5] + b[5] + c[5]) > 0
            ? [a, b, c]
            : [a, c, b];
        for (const v of V) T.push(...v);
      };
    for (let i = 0; i < N; i++)
      for (let j = 0; j + 1 < rows[i].length; j++) {
        tri(rows[i][j], rows[i][j + 1], rows[i + 1][j + 1]);
        tri(rows[i][j], rows[i + 1][j + 1], rows[i + 1][j]);
      }
    changed.add(o);
  }
  // (their edges again, as they now are: the steps' are gone with them)
  for (const o of changed) o.mesh.l = window.Horn3D.featureEdges(o.mesh.t);
  // (kept for next time: the result, or, untouched by any corner, that it was left as it is)
  for (const o of objs)
    if (o._rk && !done.has(o)) {
      rcObjCache.set(o._rk, { t: o.mesh.t.slice(), l: changed.has(o) ? o.mesh.l.slice() : null });
      if (rcObjCache.size > 96) rcObjCache.delete(rcObjCache.keys().next().value);
    }
}
/** a view's cut c ({F, lean}) across z at height y: sliceAt, each bound moved by the cut's lean (a Top view's cut
 *  following a leaning face: scene3dOnce's leanCab) */
function leanSlice(c, z, y) {
  const r = sliceAt(c.F, z),
    L = c.lean;
  return r && L ? [r[0] + L[0] * (y - L[1]), r[1] + L[2] * (y - L[3])] : r;
}
/** where width position z crosses outline F ([[z, a], ...], convex): [lo, hi] along a, or null */
function sliceAt(F, z) {
  let lo = Infinity,
    hi = -Infinity;
  F.forEach(([z0, a0], i) => {
    const [z1, a1] = F[(i + 1) % F.length];
    if (z < Math.min(z0, z1) - 1e-6 || z > Math.max(z0, z1) + 1e-6) return;
    const a = Math.abs(z1 - z0) < 1e-9 ? null : a0 + ((a1 - a0) * (z - z0)) / (z1 - z0);
    for (const v of a == null ? [a0, a1] : [a]) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  });
  return lo <= hi ? [lo, hi] : null;
}
/** is outline q ([[x, y], ...]) convex */
function convex(q) {
  let sg = 0;
  for (let i = 0; i < q.length; i++) {
    const a = q[i],
      b = q[(i + 1) % q.length],
      c = q[(i + 2) % q.length],
      cr = (b[0] - a[0]) * (c[1] - b[1]) - (b[1] - a[1]) * (c[0] - b[0]);
    if (Math.abs(cr) < 1e-9) continue;
    if (sg && Math.sign(cr) !== sg) return false;
    sg = Math.sign(cr);
  }
  return true;
}
/** a board or side panel in 3-D: its side-view outline `base` ([[x, y], ...]) run across the width, cut at each step to
 *  what the Top and Front views show of it there (cons: [{F, k}], k 0 the view along x, 1 along y), so their
 *  round-overs and joints show; z0..z1 where no view says. Stretches no view cuts are plain boards (with their holes). */
function solid3d(base, cons, z0, z1, hs, zlim) {
  const m = solid3dTris(base, cons, z0, z1, hs, zlim);
  // and the same solid exact, for the GPU (nurbs3d.js): the outline and the views' cuts as their lines and NURBS arcs
  // (a board with holes stays as triangles)
  if ((hs && hs.length) || !m.t.length || !window.Horn3D.Nurbs) return m;
  let a = z0,
    b = z1;
  if (cons.length) {
    a = Math.max(...cons.map((c) => Math.min(...c.F.map((v) => v[0]))));
    b = Math.min(...cons.map((c) => Math.max(...c.F.map((v) => v[0]))));
  }
  if (zlim) {
    a = Math.max(a, zlim[0]);
    b = Math.min(b, zlim[1]);
  }
  if (!(b - a >= 0.01)) return m;
  try {
    const NU = HG.nurbs,
      spec = {
        base: NU.segs(base),
        z0: a,
        z1: b,
        cons: cons.map((c) => ({ k: c.k, segs: NU.segs(c.F), relax: c.relax, lean: c.k === 0 ? c.lean : null })),
        innerY: base.innerY,
      };
    m.parts = [Object.assign(window.Horn3D.Nurbs.part(spec), { spec })];
  } catch (e) {
    console.warn('NURBS part', e);
  }
  return m;
}
/** a cut outline ([[z, a], ...]) moved across the width by o, its arcs with it */
function shiftF(F, o) {
  return o ? HG.nurbs.mapPts(F, ([z, a]) => [z + o, a]) : F;
}
function solid3dTris(base, cons, z0, z1, hs, zlim) {
  const H3 = window.Horn3D;
  if (cons.length) {
    z0 = Math.max(...cons.map((c) => Math.min(...c.F.map((v) => v[0]))));
    z1 = Math.min(...cons.map((c) => Math.max(...c.F.map((v) => v[0]))));
  }
  // (only the part of it from zlim[0] to zlim[1] across the width)
  if (zlim) {
    z0 = Math.max(z0, zlim[0]);
    z1 = Math.min(z1, zlim[1]);
    if (!(z1 - z0 >= 0.01)) return new H3.Mesh();
  }
  // (a board with a rabbet's step is L-shaped: built as a slab, which takes any outline)
  const plain0 = (a, b) =>
    hs && hs.length
      ? H3.board(base, a, b, hs)
      : base.length > 4 && !convex(base)
        ? H3.slab(base, [], a, b)
        : H3.prism(base, a, b);
  if (!cons.length || z1 - z0 < 0.01) return plain0(z0, z1);
  // (a plain stretch inside the board: its end faces where it joins the stepped part are inside the solid, so left out)
  const plain = (a, b) => {
    const p = plain0(a, b),
      m = new H3.Mesh(),
      inner = (z) => (z > z0 + 1e-6 && Math.abs(z - a) < 1e-6) || (z < z1 - 1e-6 && Math.abs(z - b) < 1e-6);
    for (let i = 0; i < p.t.length; i += 18) {
      const zs3 = [p.t[i], p.t[i + 6], p.t[i + 12]];
      if (zs3.every((z) => Math.abs(z - zs3[0]) < 1e-6) && inner(zs3[0])) continue;
      for (let k = 0; k < 18; k++) m.t.push(p.t[i + k]);
    }
    return m;
  };
  // (the steps: both ends exactly, and every outline corner between them, exact (a rounded one lands beside its corner
  // and tilts the face next to it); corners closer than 0.001 mm are one)
  const raw = cons
      .flatMap((c) => c.F.map((v) => v[0]))
      .filter((z) => z > z0 + 0.001 && z < z1 - 0.001)
      .sort((a, b) => a - b),
    zs = [z0];
  for (const z of raw) if (z - zs[zs.length - 1] > 0.001) zs.push(z);
  if (z1 - zs[zs.length - 1] > 0.001) zs.push(z1);
  else zs[zs.length - 1] = z1;
  const lo = [0, 1].map((k) => Math.min(...base.map((v) => v[k]))),
    hi = [0, 1].map((k) => Math.max(...base.map((v) => v[k])));
  /** the board's section at z as the views cut it there: {full, ring} */
  const sect = (z, zr) => {
    // (each cut's bounds at height y: a Top view's cut along x leans with the faces it follows, c.lean)
    const cuts = [[], []],
      fits = [null, null]; // (the cabinet's outside, a rounded corner of it: the board's profile scaled into it, not cut)
    let tan = 0; // (and a sloped board's points moved along its slope as they go, so its faces stay where they are)
    for (const c of cons) {
      let r = sliceAt(c.F, z) || [0, 0];
      const L = c.k === 0 ? c.lean : null;
      if (c.fit) {
        fits[c.k] = { r, L };
        if (c.k === 0 && c.tan) tan = c.tan;
        continue;
      }
      // (relax: [lo, hi], that end of the view's cut not taken here: no board sits in it at this height)
      if (c.relax) r = [c.relax[0] ? -Infinity : r[0], c.relax[1] ? Infinity : r[1]];
      cuts[c.k].push({ r, L });
    }
    const mv = (r, L, y) => (L ? [r[0] + L[0] * (y - L[1]), r[1] + L[2] * (y - L[3])] : r),
      box = (k, y) => {
        let b = [-Infinity, Infinity];
        for (const { r, L } of cuts[k]) {
          const m = mv(r, L, y);
          b = [Math.max(b[0], m[0]), Math.min(b[1], m[1])];
        }
        return b;
      },
      fit = (k, y) => {
        const F = fits[k];
        if (!F) return null;
        const m = mv(F.r, F.L, y);
        return [Math.max(lo[k], m[0]), Math.min(hi[k], m[1])];
      },
      covers = (k, y) => {
        const b = box(k, y),
          f = fit(k, y);
        return b[0] <= lo[k] + 0.01 && b[1] >= hi[k] - 0.01 && (!f || (f[0] <= lo[k] + 0.01 && f[1] >= hi[k] - 0.01));
      };
    return {
      // (a lean makes x's bounds change with height: whole at both the bottom and the top of the board)
      full: covers(0, lo[1]) && covers(0, hi[1]) && covers(1, 0),
      ring: base.map((v) => {
        const B = [box(0, v[1]), box(1, 0)],
          Fk = [fit(0, v[1]), fit(1, 0)],
          f = [0, 1].map((k) =>
            Fk[k] && hi[k] - lo[k] > 1e-6
              ? Fk[k][0] + ((v[k] - lo[k]) * (Fk[k][1] - Fk[k][0])) / (hi[k] - lo[k])
              : v[k],
          ),
          w = [f[0], Fk[1] ? f[1] : v[1] + (f[0] - v[0]) * tan];
        return [zr, ...[0, 1].map((k) => Math.min(Math.max(w[k], B[k][0]), Math.max(B[k][0], B[k][1])))];
      }),
    };
  };
  // (each step taken just before it (L) and just after it (R): a joint's step is a square shoulder, not a ramp
  // to the next step)
  const D = 2e-4,
    lvl = zs.map((z, i) => {
      const L = i > 0 ? sect(z - D, z) : null,
        R = i < zs.length - 1 ? sect(z + D, z) : null;
      return { z, L: L || R, R: R || L };
    });
  const m = new H3.Mesh(),
    // (an end face of any outline, an L's too)
    cap = (r) => {
      for (const [a, b, c] of H3.triHoles(
        r.map((p) => [p[1], p[2]]),
        [],
      ))
        m.tri([r[0][0], ...a], [r[0][0], ...b], [r[0][0], ...c]);
    };
  const band = (P, Q) =>
    P.forEach((p, i) => {
      const j = (i + 1) % P.length;
      m.quad(p, P[j], Q[j], Q[i]);
    });
  let run = null; // (the start of a plain stretch)
  for (let k = 0; k < lvl.length - 1; k++) {
    const A = lvl[k],
      B = lvl[k + 1];
    // (a step here: the shoulder between the sections either side of it)
    if (k > 0 && A.L.ring.some((p, i) => Math.hypot(p[1] - A.R.ring[i][1], p[2] - A.R.ring[i][2]) > 1e-6))
      band(A.L.ring, A.R.ring);
    if (A.R.full && B.L.full) {
      if (run == null) run = A.z;
      continue;
    }
    if (run != null) {
      m.add(plain(run, A.z));
      run = null;
    }
    if (k === 0) cap(A.R.ring);
    band(A.R.ring, B.L.ring);
    if (k === lvl.length - 2) cap(B.L.ring);
  }
  if (run != null) m.add(plain(run, lvl[lvl.length - 1].z));
  // (only the real edges: none where the board was merely stepped through, or where two stretches meet flat)
  m.l = H3.featureEdges(m.t);
  return m;
}
/** every board, the two side panels and the drivers as meshes for the 3-D views */
/** the other cabinets' meshes as last built: i -> {key (what they are built from), objs} */
var otherMeshes = new Map(),
  grid3Walls = null, // (the room's floor outline in 3-D: the floor grid fills it)
  floor3 = null, // (and the floor's shade: the 3-D view's floorFade)
  CAB_ONLY = false; // (building another cabinet's model for the scene: the cabinet alone, not placed, no room)
/** a copy of a mesh moved along the 3-D x (across) by G (new arrays: the meshes may be kept for next time) */
function meshMovedX(mesh, G) {
  const m = new window.Horn3D.Mesh();
  m.t = mesh.t.slice();
  m.l = mesh.l.slice();
  for (let i = 0; i < m.t.length; i += 6) m.t[i] += G;
  for (let i = 0; i < m.l.length; i += 3) m.l[i] += G;
  m.parts = mesh.parts;
  m.zones = mesh.zones;
  m.flat = mesh.flat;
  if (m.parts && window.Horn3D.Nurbs) window.Horn3D.Nurbs.xform(m, (p) => [p[0] + G, p[1], p[2]]);
  return m;
}
function scene3d() {
  // (each cabinet's meshes built once, ONE_COPY; its copies placed at the end)
  const keep = ONE_COPY;
  ONE_COPY = true;
  try {
    return scene3dOnce();
  } finally {
    ONE_COPY = keep;
  }
}
function scene3dOnce() {
  const H3 = window.Horn3D,
    W = design.W,
    t = design.t,
    objs = [];
  if (!CAB_ONLY) {
    grid3Walls = null; // (laid out afresh with the room, then moved with the scene at the end)
    floor3 = null;
    npcZX = null;
  }
  if (!C.birch) readColors(); // (a 3-D redraw can come before start-up has read the theme's colours)
  // (each board in its paint, or the cabinet's wood: c3(boardC(p)))
  const c3 = (m) => ({ color: col01(m.f), edge: col01(m.e), mat: m.m });
  const dark = rgbArr(C.bg).reduce((a, q) => a + q, 0) < 380;
  const drvBody = dark ? [0.46, 0.47, 0.5] : [0.3, 0.31, 0.33],
    drvCone = dark ? [0.2, 0.2, 0.22] : [0.13, 0.13, 0.14],
    drvEdge = dark ? [0.8, 0.82, 0.85] : [0.08, 0.08, 0.09];
  let flat = { x: new Map(), y: new Map() };
  try {
    flat = flatOutlines();
  } catch (e) {
    console.warn('flat views in 3-D', e);
  }
  try {
    HG.computeJoints(design);
  } catch (e) {}
  /** what the Top / Front views say of board id: [{F, k}] */
  const consOf = (id) =>
    [
      ['x', 0],
      ['y', 1],
    ]
      .filter(([ax]) => flat[ax].has(id))
      .map(([ax, k]) => {
        const F = flat[ax].get(id);
        return { F, k, ...(k === 0 ? { lean: id < 0 ? leanCab(F) : leanOwn(id, F) } : {}) };
      })
      // (a sloped board's Front-view outline as it is built level: flatOutlines' yl)
      .concat(flat.yl && flat.yl.has(id) && !flat.y.has(id) ? [{ F: flat.yl.get(id), k: 1, level: true }] : [])
      .concat(
        flat.plan && id > 0 && !flat.x.has(id)
          ? [{ F: flat.plan, k: 0, fit: true, tan: slopeOf(id), lean: leanCab(flat.plan) }]
          : [],
      );
  // The Top view is laid out at one height (the cabinet's middle): a cut it gives runs straight up and down from there.
  // A face that leans (a back board sloping back toward its foot) would leave it: the cut leans with it instead.
  // lean = [s_lo, y_lo, s_hi, y_hi]: the cut's low bound along x moved by s_lo (y - y_lo) at height y, its high one
  // by s_hi (y - y_hi) (HornGeom's slope dx/dy of the face, and the height where the face is at the view's bound)
  const hull0 = H3.hull(
      design.panels.filter((p) => !p.arc).flatMap((p) => HG.panelOutline(p, design.t).map((v) => [v.x, v.y])),
    ),
    // (the cabinet's front (sg -1) or back (+1) face: its outline's longest upright edge facing that way)
    faceOf = (sg) => {
      let best = null;
      hull0.forEach((A, i) => {
        const B = hull0[(i + 1) % hull0.length],
          dx = B[0] - A[0],
          dy = B[1] - A[1],
          L = Math.hypot(dx, dy);
        if (L < 1 || Math.abs(dy) < 2 * Math.abs(dx) || sg * dy <= 0) return; // (outward x of a CCW hull's edge: dy)
        if (!best || L > best.L) best = { A, s: dx / dy, L };
      });
      return best;
    },
    fFront = faceOf(-1),
    fBack = faceOf(1),
    leanAt = (f, P) => (!f || Math.abs(f.s) < 1e-9 ? [0, 0] : [f.s, f.A[1] + (P - f.A[0]) / f.s]),
    // (a cut across the whole cabinet, the plan or a side panel's: its front bound on the front face, its back on the back)
    leanCab = (F) => {
      const as = F.map((v) => v[1]);
      return [...leanAt(fFront, Math.min(...as)), ...leanAt(fBack, Math.max(...as))];
    },
    // (a board's own: both bounds lean with it, an upright board leaning)
    leanOwn = (id, F) => {
      const p = design.panels.find((q) => q.id === id);
      if (!p || p.arc || Math.abs(p.y2 - p.y1) < 2 * Math.abs(p.x2 - p.x1)) return null;
      const s = (p.x2 - p.x1) / (p.y2 - p.y1);
      if (Math.abs(s) < 1e-9) return null;
      const as = F.map((v) => v[1]),
        ys = p.y1 + ((Math.min(...as) + Math.max(...as)) / 2 - p.x1) / s;
      return [s, ys, s, ys];
    };
  // (a board's slope in the side view, rise over depth: the plan's fit moves its points along it, so a sloped board
  // keeps its faces where the plan's rounded corners draw its ends in)
  const slopeOf = (id) => {
    const p = design.panels.find((q) => q.id === id);
    if (!p || p.arc || Math.abs(p.x2 - p.x1) < 1e-6) return 0;
    const s = (p.y2 - p.y1) / (p.x2 - p.x1);
    return Math.abs(s) < 5 ? s : 0;
  };
  // d.n drivers sit side by side across the width when they fit, otherwise one is drawn in the middle
  const across = (d) => {
    const n = Math.max(1, Math.round(d.n || 1)),
      m = n * driverDims(d.key).outer <= W + 0.5 ? n : 1;
    return Array.from({ length: m }, (_, i) => (W * (i + 0.5)) / m + (d.zo || 0)); // (zo: moved across the width)
  };
  const holes = new Map();
  /** a driver's cutout: round, or a horn's rectangle (rs along the board, rx across) */
  const holeOf = (d, cx) => {
    const hn = hornFor(d);
    if (isCD(specOf(d.key)))
      return hn
        ? // (flush: the flange's size right through, the wood behind it put back as a frame, below)
          d.mountStyle === 'flush'
          ? {
              x: d.x,
              y: d.y,
              cx,
              r: Math.max(hn.flangeW, hn.flangeH) / 2,
              rect: true,
              rs: (d.hrot ? hn.flangeW : hn.flangeH) / 2 + 0.3,
              rx: (d.hrot ? hn.flangeH : hn.flangeW) / 2 + 0.3,
              rr: hn.flangeR ? hn.flangeR + 0.3 : 0,
            }
          : {
              x: d.x,
              y: d.y,
              cx,
              r: Math.max(hn.cutW, hn.cutH) / 2,
              rect: true,
              rs: (d.hrot ? hn.cutW : hn.cutH) / 2,
              rx: (d.hrot ? hn.cutH : hn.cutW) / 2,
              rr: hn.cutR || 0, // (rounded corners)
            }
        : { x: d.x, y: d.y, cx, r: ((specOf(d.key) || {}).Exit || 25) / 2 + 6 };
    // its wall as the drawing cuts it: the flares, a flush mount's rebate
    const p = design.panels.find((q) => q.id === d.mount.pid);
    return {
      x: d.x,
      y: d.y,
      cx,
      r: driverDims(d.key).cutout / 2,
      wall: cutWall(d, (p && p.t) || design.t),
      wn: [d.nx, d.ny],
    };
  };
  for (const d of design.drivers) {
    if (!d.mount) continue;
    for (const cx of across(d)) {
      if (!holes.has(d.mount.pid)) holes.set(d.mount.pid, []);
      holes.get(d.mount.pid).push(holeOf(d, cx));
    }
  }
  // weight-saving holes: their rounded outline, as radii round their middle
  for (const h of design.holes || []) {
    const o = hole3d(h);
    if (!o) continue;
    if (!holes.has(h.pid)) holes.set(h.pid, []);
    holes.get(h.pid).push(o);
  }
  // round ports: a hole the tube's outside size, opened out to its flare where it opens on the board's face (as in
  // the drawing)
  for (const tb of design.tubes || []) {
    if (!tb.mount) continue;
    const G = tubeGeom(tb);
    for (const cx of tubeAcross(tb)) {
      if (!holes.has(tb.mount.pid)) holes.set(tb.mount.pid, []);
      holes.get(tb.mount.pid).push({ x: tb.x, y: tb.y, cx, r: G.R + G.ro });
    }
  }
  // every board solid, whichever 2-D view was used last (the O slider cuts the model away to see in; View -> Side
  // panels -> Hidden leaves the side panels out)
  const pts = [];
  for (const p of design.panels) {
    const hs = holes.get(p.id),
      // its outline as drawn, bevelled corners and all (a board with holes too: Horn3D.board cuts them from the stretch
      // they reach along and builds its ends from the outline) (as [x, y], each round's point keeping its NURBS arc)
      q = HG.nurbs.mapPts(HG.withRabbets(p.id, HG.panelOutline(p, t)), (v) => v);
    const cons = consOf(p.id),
      // a bevelled board's bevels run between the side panels' inside faces only (a port's mouth): where it runs on
      // under or into a side panel it stays square
      bev = p.bev && Object.values(p.bev).some((b) => b && b.mm > 0),
      sq = bev && HG.nurbs.mapPts(HG.withRabbets(p.id, HG.panelOutline({ ...p, bev: null }, t)), (v) => v);
    // (the side panels cover a free end's bevel square, a port's mouth: the bevel is between them; a bevel on the box's
    // outside corner, an end joined to another board, rounds them too)
    const joined = (e) => Object.keys(design.joints || {}).some((k) => k.split('|').includes(p.id + ':' + e)),
      outer = bev && Object.keys(p.bev).every((k) => !(p.bev[k] && p.bev[k].mm > 0) || joined(k[0]));
    pts.push(...(sq && !outer ? sq : q));
    // a sloped board the Front view shows (a bottom running down to the back, say): the view has it level, at its
    // first end's height, so it is built level there (the view's profile fits it all along) and turned to its slope
    const sl = !p.arc && !(hs && hs.length) && cons.some((c) => c.k === 1) && Math.abs(p.y2 - p.y1) > 0.5,
      th = sl ? Math.atan2(p.y2 - p.y1, p.x2 - p.x1) : 0,
      turnTo = (P, a) =>
        HG.nurbs.mapPts(P, ([x, y]) => [
          p.x1 + (x - p.x1) * Math.cos(a) - (y - p.y1) * Math.sin(a),
          p.y1 + (x - p.x1) * Math.sin(a) + (y - p.y1) * Math.cos(a),
        ]),
      qL = sl ? turnTo(q, -th) : q,
      sqL = sl && sq ? turnTo(sq, -th) : sq,
      // (and then, as it stands, the plan's rounded corners: its depth at each point across fitted into the plan's
      // there, as a level board's is)
      // (the Top view's cut, a turned board's: fitted after turning; a fit to the plan if no Top view shows it)
      planF = sl && (cons.find((c) => c.fit) || cons.find((c) => c.k === 0)),
      bx0 = Math.min(...q.map((v) => v[0])),
      bx1 = Math.max(...q.map((v) => v[0])),
      turnMesh = (m, o = 0) => {
        if (!sl) return m;
        const c = Math.cos(th),
          sn = Math.sin(th);
        // (its exact surfaces: built level as its triangles were, turned by the part's own matrix, and cut to the
        // plan in the model where they stand)
        if (m.parts) {
          const L2M = new Float64Array([
              1,
              0,
              0,
              0,
              0,
              c,
              sn,
              0,
              0,
              -sn,
              c,
              0,
              0,
              p.x1 - p.x1 * c + p.y1 * sn,
              p.y1 - p.x1 * sn - p.y1 * c,
              1,
            ]),
            mtr = cons
              .filter((cc) => cc.k === 0)
              .slice(0, 2)
              .map((cc) => ({ k: 0, segs: HG.nurbs.segs(shiftF(cc.F, o)), lean: cc.lean }));
          m.parts = m.parts.map((pp) =>
            pp.spec ? Object.assign(window.Horn3D.Nurbs.part({ ...pp.spec, L2M, mtr }), { spec: pp.spec }) : pp,
          );
        }
        for (const [arr, st, nrm] of [
          [m.t, 6, true],
          [m.l, 3, false],
        ])
          for (let i = 0; i < arr.length; i += st) {
            const x = arr[i + 1] - p.x1,
              y = arr[i + 2] - p.y1;
            arr[i + 1] = p.x1 + x * c - y * sn;
            arr[i + 2] = p.y1 + x * sn + y * c;
            if (nrm) {
              const nx = arr[i + 4],
                ny = arr[i + 5];
              arr[i + 4] = nx * c - ny * sn;
              arr[i + 5] = nx * sn + ny * c;
            }
            if (planF && bx1 - bx0 > 1e-6) {
              const r = leanSlice(planF, arr[i] - o, arr[i + 2]);
              if (r) {
                const lo = Math.max(bx0, r[0]),
                  hi = Math.min(bx1, r[1]),
                  nx = lo + ((arr[i + 1] - bx0) * (hi - lo)) / (bx1 - bx0);
                // (moved along its slope, not straight back: it stays on its faces, its ends in the plan's)
                arr[i + 2] += (nx - arr[i + 1]) * (Math.abs(c) > 0.2 ? sn / c : 0);
                arr[i + 1] = nx;
              }
            }
          }
        return m;
      };
    for (const o of copyOffsets3(design)) {
      // (built level, its length is not the plan's depth: the plan's rounded corners are left to the side panels)
      // (a turned board: only the Front view's cut while it is level; the Top view's cuts after, where it stands)
      const C = cons.filter((c) => !sl || c.k === 1).map((c) => ({ ...c, F: shiftF(c.F, o) })),
        // (a board in a dado in a side panel runs into its groove, half the side panel's thickness)
        dd = (side) => ((flat.dados || []).some((q) => q.id === p.id && q.side === side) && !C.length ? t / 2 : 0),
        z0 = zRange(p)[0] + o - dd(-1), // (a board stopped short of a side panel: p.zr)
        z1 = zRange(p)[1] + o + dd(-2);
      let mesh;
      if (bev && !outer) {
        mesh = solid3d(qL, C, z0, z1, null, [o, W + o]);
        mesh.add(solid3d(sqL, C, z0, z1, null, [-Infinity, o]));
        mesh.add(solid3d(sqL, C, z0, z1, null, [W + o, Infinity]));
      } else mesh = solid3d(qL, C, z0, z1, hs && hs.map((h) => ({ ...h, cx: h.cx + o })));
      mesh = turnMesh(mesh, o);
      objs.push({
        key: p.arc ? 'arc:' + p.arc : 'panel:' + p.id,
        mesh,
        ...c3(boardC(p)),
        ...(p.fabric ? { color: col01(C.muted), mat: '' } : {}),
        ...(p.fabric ? { alpha: 0.25 } : {}),
        sel: p.arc ? isSel('arc', p.arc) : isSel('panel', p.id),
      });
    }
  }
  // corner blocks (across the width of the board that runs through)
  for (const b of HG.jointBlocks()) {
    const p = design.panels.find((q) => q.id === b.ids[0]);
    if (!p) continue;
    const cons = consOf(p.id);
    for (const o of copyOffsets3(design))
      objs.push({
        key: 'panel:' + p.id,
        mesh: solid3d(
          b.pts.map((v) => [v.x, v.y]),
          cons.map((c) => ({ ...c, F: shiftF(c.F, o) })),
          zRange(p)[0] + o,
          zRange(p)[1] + o,
        ),
        ...c3(boardC(p)),
        sel: isSel('panel', p.id),
        strip: !!b.strip,
      });
  }
  if (pts.length >= 3) {
    // side panels: the outline around all the boards
    const hl = H3.hull(pts);
    // a side panel's ends carried on past the boards (pulled in Top / Front: design.sideExt): its outline grown there
    const grown = (id) => {
      const X = design.sideExt || {},
        ex = X['x' + id] || [0, 0],
        ey = X['y' + id] || [0, 0],
        xs = hl.map((p) => p[0]),
        ys = hl.map((p) => p[1]),
        [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
      // (its rounds' arcs kept where nothing moves; a moved point is found off its arc and drawn straight)
      return HG.nurbs.mapPts(hl, ([x, y]) => [
        x <= x0 + 0.5 ? x - (ex[0] || 0) : x >= x1 - 0.5 ? x + (ex[1] || 0) : x,
        y <= y0 + 0.5 ? y - (ey[0] || 0) : y >= y1 - 0.5 ? y + (ey[1] || 0) : y,
      ]);
    };
    // a side panel in bands up its height: in each, a rabbet's notch (the Top view's cut, front or back) only where the
    // board that sits in it is (none below a baffle that stops on a shelf: the port's mouth); the bands' meeting
    // faces left out, so it is one solid
    const ext = (p) => {
        const o = HG.panelOutline(p, t),
          xs = o.map((v) => v.x),
          ys = o.map((v) => v.y);
        return { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
      },
      ups = design.panels.filter((p) => !p.arc && Math.abs(p.x2 - p.x1) < Math.abs(p.y2 - p.y1)).map(ext),
      clipY = (P, ya, yb) => {
        let out = P;
        for (const [k, s] of [
          [ya, 1],
          [yb, -1],
        ]) {
          const inn = (v) => s * (v[1] - k) >= -1e-9,
            res = [];
          out.forEach((v, i) => {
            const u = out[(i + out.length - 1) % out.length];
            if (inn(v) !== inn(u)) {
              const f = (k - u[1]) / (v[1] - u[1]);
              res.push([u[0] + (v[0] - u[0]) * f, k]);
            }
            if (inn(v)) res.push(v);
          });
          out = res;
        }
        return out;
      },
      sideSolid = (base, cons, x0, x1, zl) => {
        const xs = base.map((v) => v[0]),
          ys = base.map((v) => v[1]),
          X0 = Math.min(...xs),
          X1 = Math.max(...xs),
          Y0 = Math.min(...ys),
          Y1 = Math.max(...ys),
          lo = ups.filter((e) => e.x0 <= X0 + 2 * t),
          hi = ups.filter((e) => e.x1 >= X1 - 2 * t),
          cuts = [
            ...new Set([
              Y0,
              Y1,
              ...[...lo, ...hi].flatMap((e) => [e.y0, e.y1]).filter((y) => y > Y0 + 0.5 && y < Y1 - 0.5),
            ]),
          ].sort((a, b) => a - b),
          bands = [];
        for (let i = 0; i < cuts.length - 1; i++) {
          const m = (cuts[i] + cuts[i + 1]) / 2,
            at = (L) => L.some((e) => m >= e.y0 - 0.01 && m <= e.y1 + 0.01),
            rl = [!!lo.length && !at(lo), !!hi.length && !at(hi)],
            b = bands[bands.length - 1];
          if (b && b.rl[0] === rl[0] && b.rl[1] === rl[1]) b.y1 = cuts[i + 1];
          else bands.push({ y0: cuts[i], y1: cuts[i + 1], rl });
        }
        if (bands.length <= 1 && !(bands[0] && (bands[0].rl[0] || bands[0].rl[1])))
          return solid3d(base, cons, x0, x1, null, zl);
        const m = new H3.Mesh(),
          inner = bands.slice(1).map((b) => b.y0);
        for (const b of bands) {
          const cb = clipY(base, b.y0, b.y1);
          cb.innerY = inner; // (where two bands meet: no face, for the exact surfaces either)
          const part = solid3d(
            cb,
            cons.map((c) => (c.k === 0 ? { ...c, relax: b.rl } : c)),
            x0,
            x1,
            null,
            zl,
          );
          for (let i = 0; i < part.t.length; i += 18) {
            const y3 = [part.t[i + 2], part.t[i + 8], part.t[i + 14]];
            if (inner.some((y) => y3.every((v) => Math.abs(v - y) < 1e-6))) continue; // (where two bands meet)
            for (let k = 0; k < 18; k++) m.t.push(part.t[i + k]);
          }
          if (part.parts) (m.parts = m.parts || []).push(...part.parts);
        }
        m.l = H3.featureEdges(m.t);
        return m;
      };
    // a side panel with dados (Front / Top view joints): its outer part whole, and the layer the grooves are cut in
    // (half its thickness, as deep as the boards go) its outline less each board's, so the groove shows
    const keep = (P, a, b, r) => {
        // (the part of P on the side of line a-b away from point r)
        const sd = (v) => (b[0] - a[0]) * (v[1] - a[1]) - (b[1] - a[1]) * (v[0] - a[0]),
          sg = -Math.sign(sd(r)) || 1,
          out = [];
        P.forEach((v, i) => {
          const u = P[(i + P.length - 1) % P.length],
            iv = sg * sd(v) > 1e-9,
            iu = sg * sd(u) > 1e-9;
          if (iv !== iu) {
            const f = sd(u) / (sd(u) - sd(v));
            out.push([u[0] + (v[0] - u[0]) * f, u[1] + (v[1] - u[1]) * f]);
          }
          if (iv) out.push(v);
        });
        return out;
      },
      dadoSide = (id, base, cons, x0, x1) => {
        const ds = (flat.dados || []).filter((q) => q.side === id),
          qs = ds
            .map((q) => design.panels.find((p) => p.id === q.id))
            .filter(Boolean)
            .map((p) => HG.panelQuad(p, t).map((v) => [v.x, v.y]));
        if (!qs.length) return sideSolid(base, cons, x0, x1);
        const d = t / 2,
          inside = id === -1 ? [x1 - d, x1] : [x0, x0 + d],
          outer = id === -1 ? [x0, x1 - d] : [x0 + d, x1],
          m = sideSolid(base, cons, x0, x1, outer);
        // (the inner layer: the outline less each board's quad, in convex pieces: beyond each face and each end)
        let pieces = [base];
        for (const q of qs) {
          const next = [];
          for (const P of pieces) {
            const ins = (Q) =>
              keep(
                keep(
                  Q,
                  q[0],
                  q[1],
                  q[3].map((v, k) => 2 * q[0][k] - v),
                ),
                q[3],
                q[2],
                q[0].map((v, k) => 2 * q[3][k] - v),
              );
            next.push(keep(P, q[0], q[1], q[3]), keep(P, q[3], q[2], q[0]));
            const mid = ins(P);
            next.push(keep(mid, q[0], q[3], q[1]), keep(mid, q[1], q[2], q[0]));
          }
          pieces = next.filter((P) => P.length >= 3);
        }
        for (const P of pieces) m.add(solid3d(P, cons, inside[0], inside[1], null, inside));
        m.l = H3.featureEdges(m.t);
        return m;
      };
    // the cabinet's bottom and top boards (the lowest and highest of those running front to back): sloped or not
    const level = design.panels.filter((p) => !p.arc && Math.abs(p.x2 - p.x1) > Math.abs(p.y2 - p.y1)),
      midY = (p) => (p.y1 + p.y2) / 2,
      bot = level.reduce((a, p) => (!a || midY(p) < midY(a) ? p : a), null),
      top = level.reduce((a, p) => (!a || midY(p) > midY(a) ? p : a), null),
      slopedEnds = [!!bot && Math.abs(bot.y2 - bot.y1) > 0.5, !!top && Math.abs(top.y2 - top.y1) > 0.5];
    // a sloped bottom or top that runs through under (over) the side panel in the Front view: the side panel stops on
    // its inside face, along its slope (else it would run down past it, its square edge over the board's round)
    const ends = (id, P) => {
      const J = ((design.views || {}).y || {}).joints || {},
        through = (b) => {
          const k = Object.keys(J).find((key) => {
            const e = key.split('|');
            return e.some((s) => s.startsWith(id + ':')) && e.some((s) => s.startsWith(b.id + ':'));
          });
          return !k || J[k] === 'auto' || J[k] === 'through:' + b.id;
        };
      let out = P;
      for (const [b, up, on] of [
        [bot, 1, slopedEnds[0]],
        [top, -1, slopedEnds[1]],
      ]) {
        if (!on || !b || !through(b)) continue;
        // (its face toward the inside: of its quad's two long faces, the one up (a bottom) or down (a top))
        const q = HG.panelQuad(b, b.t || t),
          f = [
            [q[0], q[1]],
            [q[3], q[2]],
          ].sort((A, B) => up * ((B[0].y + B[1].y) / 2 - (A[0].y + A[1].y) / 2))[0],
          a = [f[0].x, f[0].y],
          d = [f[1].x - f[0].x, f[1].y - f[0].y],
          sd = (v) => up * Math.sign(d[0] || 1) * (d[0] * (v[1] - a[1]) - d[1] * (v[0] - a[0])),
          res = [];
        out.forEach((v, i) => {
          const u = out[(i + out.length - 1) % out.length],
            iv = sd(v) >= -1e-9,
            iu = sd(u) >= -1e-9;
          if (iv !== iu) {
            const s = sd(u) / (sd(u) - sd(v));
            res.push([u[0] + (v[0] - u[0]) * s, u[1] + (v[1] - u[1]) * s]);
          }
          if (iv) res.push(v);
        });
        if (res.length >= 3) out = res;
      }
      return out;
    };
    if (hl.length >= 3)
      for (const o of copyOffsets3(design))
        for (const [k, x0, x1, id] of [
          ['side:a', -t, 0, -1],
          ['side:b', W, W + t, -2],
        ])
          objs.push({
            key: k,
            // (a mouth cut through it, 13-drawing.js: a flat slab of its outline less the mouths)
            mesh: mouthsOn(id).length
              ? H3.slab(ends(id, grown(id)), mouthsOn(id), x0 + o, x1 + o)
              : dadoSide(
                  id,
                  ends(id, grown(id)),
                  consOf(id).map((c) => ({
                    ...c,
                    F: shiftF(c.F, o),
                    // (a sloped bottom or top board: the Front view has it at one height, so the side panel takes its
                    // bottom or top from the side view's outline instead, following the slope)
                    ...(c.k === 1 && (slopedEnds[0] || slopedEnds[1]) ? { relax: slopedEnds } : {}),
                  })),
                  x0 + o,
                  x1 + o,
                ),
            ...c3(sideC(id === -2 ? 1 : 0)),
            alpha: 1,
            nopick: true,
            sel: isSel('panel', id), // (selected in a flat view, where it is a board: -1 or -2)
          });
    roundCornersKept(objs, hl, W, t, flat.plan);
  }
  /** a compression driver on its horn in 3-D: the flange, the body lofted from the cutout to the collar, the flare inside
   *  lofted from the round throat to the mouth, the collar and the driver behind (sections: superellipses, round to square;
   *  a measured horn's may have bevelled corners). The horn (flange, body, collar) goes in `horn`, one material with its
   *  inside; the driver in `body` */
  const cdMesh = (d, loc, cx, body, cone, wood3, horn) => {
    const hn = loc.horn,
      L = Math.hypot(d.nx, d.ny) || 1,
      nx = d.nx / L,
      ny = d.ny / L,
      ux = ny,
      uy = -nx,
      t = mountT(d);
    const P = (a, u, v) => [cx + a, d.x + ux * u + nx * v, d.y + uy * u + ny * v]; // a across the width, u up the board, v out of its face
    const drvProf = [[0, loc.vThroat]].concat(
      loc.prof.slice(
        loc.drv0 != null ? loc.drv0 : loc.prof.findIndex((q) => q[1] <= loc.vThroat && q[0] >= loc.Rd - 1e-6),
      ),
    );
    body.add(H3.revolve(drvProf, [d.x, d.y], [d.nx, d.ny], cx)); // the driver
    if (!hn) {
      body.add(
        H3.revolve(
          [
            [loc.rc + 6, t / 2],
            [loc.rc + 6, loc.vThroat],
          ],
          [d.x, d.y],
          [d.nx, d.ny],
          cx,
        ),
      );
      return;
    }
    const sw = (q) => (d.hrot ? [q[1], q[0]] : q); // [across, up] half-sizes
    const [fa, fu] = sw([hn.flangeW / 2, hn.flangeH / 2]),
      [ma, mu] = sw([hn.mouthW / 2, hn.mouthH / 2]),
      [ca, cu] = sw([hn.cutW / 2, hn.cutH / 2]);
    const N = 32,
      ring = (a, u, p, v) =>
        Array.from({ length: N }, (_, i) => {
          const th = (i / N) * 2 * Math.PI,
            c0 = Math.cos(th),
            s0 = Math.sin(th);
          return P(
            a * Math.sign(c0) * Math.pow(Math.abs(c0), 2 / p),
            u * Math.sign(s0) * Math.pow(Math.abs(s0), 2 / p),
            v,
          );
        });
    const ringXY = (a, u, p) =>
      Array.from({ length: N }, (_, i) => {
        const th = (i / N) * 2 * Math.PI,
          c0 = Math.cos(th),
          s0 = Math.sin(th),
          x = a * Math.sign(c0) * Math.pow(Math.abs(c0), 2 / p),
          y = u * Math.sign(s0) * Math.pow(Math.abs(s0), 2 / p);
        return [0, 0, x, y];
      });
    // a section with bevelled corners (half-sizes a, u; superellipse exponent p; c the legs of a 45 deg chamfer across
    // each corner) as N points, 8 a quadrant, two of them where the bevel starts and ends so its edges stay sharp; each
    // point where a ray from the centre meets the superellipse or the bevel, whichever is nearer
    const secXY = (a, u, p, c) => {
      const cc = Math.max(0, Math.min(c || 0, 0.9 * a, 0.9 * u)),
        h2 = Math.PI / 2;
      let ps = Math.atan2(u - cc, a),
        pe = Math.atan2(u, a - cc);
      if (pe - ps < 0.02) {
        const m = (ps + pe) / 2;
        ps = m - 0.01;
        pe = m + 0.01;
      }
      const A = [0, ps / 3, (2 * ps) / 3, ps, pe, pe + (h2 - pe) / 4, pe + (h2 - pe) / 2, pe + (3 * (h2 - pe)) / 4],
        R = A.slice(1).reverse(),
        angs = [
          ...A,
          h2,
          ...R.map((x) => Math.PI - x),
          ...A.map((x) => Math.PI + x),
          3 * h2,
          ...R.map((x) => 2 * Math.PI - x),
        ];
      return angs.map((f) => {
        const cs = Math.abs(Math.cos(f)),
          sn = Math.abs(Math.sin(f)),
          X = cs / a,
          Y = sn / u,
          M = Math.max(X, Y, 1e-12),
          m = Math.min(X, Y);
        let r = 1 / (M * Math.pow(1 + Math.pow(m / M, p), 1 / p));
        if (cc > 0) r = Math.min(r, (a + u - cc) / (cs + sn));
        return [0, 0, r * Math.cos(f), r * Math.sin(f)];
      });
    };
    const bev = [...(hn.shell || []), ...(hn.bore || [])].some((q) => q[4] > 0), // (a measured horn with bevelled corners)
      ringB = (a, u, p, c, v) => secXY(a, u, p, c).map((q) => P(q[2], q[3], v));
    const loft = (m, rings, rims) => {
      for (let k = 0; k < rings.length - 1; k++)
        for (let i = 0; i < N; i++) {
          const j = (i + 1) % N;
          m.quad(rings[k][i], rings[k][j], rings[k + 1][j], rings[k + 1][i]);
        }
      for (const k of rims) for (let i = 0; i < N; i++) m.line(rings[k][i], rings[k][(i + 1) % N]);
    };
    // the mouth's shape: the flare's own last section (a measured bore's roundness and bevel, else nearly square)
    const bL = hn.bore && hn.bore[hn.bore.length - 1],
      mouthP = bL ? boreP(bL, 1) : 10,
      mXY = bev ? secXY(ma, mu, mouthP, bL[4]) : ringXY(ma, mu, mouthP);
    // flange: a frame from the board face to the mouth plane, its outline a rectangle whose rounded corners
    // (hn.flangeR) are NURBS arcs (rational quadratics weighted as exact quarter circles, 12 steps each), its opening
    // the mouth's own shape (no line where it meets the flare: one piece with it); the face between the two stitched
    // by angle round the axis, as the two have their own points
    const vfb = loc.vf != null ? loc.vf : t / 2,
      rF = Math.max(0, Math.min(hn.flangeR || 0, 0.999 * fa, 0.999 * fu)),
      oXY = [[fa, 0]];
    for (const [sa, su] of [
      [1, 1],
      [-1, 1],
      [-1, -1],
      [1, -1],
    ]) {
      const ccw = sa * su > 0, // (from the side edge to the top/bottom edge, or back)
        e1 = { x: sa * fa, y: su * (fu - rF) },
        e2 = { x: sa * (fa - rF), y: su * fu };
      if (rF > 0)
        for (const q of HG.nurbs.arc(ccw ? e1 : e2, { x: sa * fa, y: su * fu }, ccw ? e2 : e1, Math.SQRT1_2, 12))
          oXY.push([q.x, q.y]);
      else oXY.push([sa * fa, su * fu]);
    }
    const nO = oXY.length,
      ang = (x, y) => (Math.atan2(y, x) + 2 * Math.PI) % (2 * Math.PI),
      oA = oXY.map(([x, y]) => ang(x, y)),
      mA = mXY.map((q) => ang(q[2], q[3])),
      ff = oXY.map(([x, y]) => P(x, y, loc.vm)),
      fb = oXY.map(([x, y]) => P(x, y, vfb)),
      mi = mXY.map((q) => P(q[2], q[3], loc.vm));
    const cr = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (r[0] - p[0]) * (q[1] - p[1]),
      o2 = (i) => oXY[i % nO],
      m2 = (j) => [mXY[j % N][2], mXY[j % N][3]];
    for (let i = 0, j = 0; i < nO || j < N;) {
      const aO = i < nO ? (i + 1 < nO ? oA[i + 1] : 2 * Math.PI) : Infinity,
        aM = j < N ? (j + 1 < N ? mA[j + 1] : 2 * Math.PI) : Infinity;
      let byO = aO <= aM;
      if (i < nO && j < N) {
        // (the step whose triangle turns the right way, where going by angle alone would fold one over)
        const okO = cr(o2(i), o2(i + 1), m2(j)) > 1e-9,
          okM = cr(o2(i), m2(j + 1), m2(j)) > 1e-9;
        if (byO && !okO && okM) byO = false;
        else if (!byO && !okM && okO) byO = true;
      }
      if (byO) (horn.tri(ff[i % nO], ff[(i + 1) % nO], mi[j % N]), i++);
      else (horn.tri(ff[i % nO], mi[(j + 1) % N], mi[j % N]), j++);
    }
    for (let i = 0; i < nO; i++) {
      const j = (i + 1) % nO;
      horn.quad(fb[i], fb[j], ff[j], ff[i]);
      horn.line(ff[i], ff[j]);
      horn.line(fb[i], fb[j]);
    }
    // flush: the baffle's wood behind the rebate, a frame from the body's cutout out to the flange's size
    if (loc.vf != null && loc.vf < t / 2 - 1e-6) {
      const v0 = -t / 2,
        v1 = loc.vf,
        box = (a0, a1, u0, u1) => {
          const c = [
            [a0, u0],
            [a1, u0],
            [a1, u1],
            [a0, u1],
          ];
          const lo = c.map(([a, u]) => P(a, u, v0)),
            hi = c.map(([a, u]) => P(a, u, v1));
          for (let i = 0; i < 4; i++) {
            const j = (i + 1) % 4;
            wood3.quad(lo[i], lo[j], hi[j], hi[i]);
            wood3.line(hi[i], hi[j]);
          }
          wood3.quad(hi[0], hi[1], hi[2], hi[3]);
          wood3.quad(lo[3], lo[2], lo[1], lo[0]);
        };
      box(-fa, -ca, -fu, fu);
      box(ca, fa, -fu, fu);
      box(-ca, ca, -fu, -cu);
      box(-ca, ca, cu, fu);
    }
    // the body behind the board, from the cutout to the collar (or the horn's measured outside, down to its throat
    // plate, closed round the throat)
    const rc = (hn.collar || 50) / 2,
      vB = loc.vThroat + (hn.collarL || 40),
      outer = [];
    if (hn.shell && hn.shell.length > 1) {
      const xb = (loc.vf != null ? loc.vf : t / 2) - loc.vThroat;
      for (let k = hn.shell.length - 1; k >= 0; k--) {
        const [x, w, h, p, c] = hn.shell[k];
        if (x > xb + 1e-6) continue;
        const [a, u] = sw([w, h]);
        outer.push(bev ? ringB(a, u, p || 2, c, loc.vThroat + x) : ring(a, u, p || 2, loc.vThroat + x));
      }
      outer.push(bev ? ringB(loc.rc, loc.rc, 2, 0, loc.vThroat) : ring(loc.rc, loc.rc, 2, loc.vThroat));
      loft(horn, outer, [0, outer.length - 2]);
    } else {
      for (let k = 0; k <= 8; k++) {
        const a = k / 8,
          s = Math.pow(1 - a, 1.8);
        const v0 = loc.vf != null ? loc.vf : t / 2;
        outer.push(ring(rc + (ca - rc) * s, rc + (cu - rc) * s, 2 + 8 * s, v0 + (vB - v0) * a));
      }
      loft(horn, outer, [0, 8]);
    }
    if (!(hn.shell && hn.shell.length > 1))
      horn.add(
        H3.revolve(
          [
            [rc, vB],
            [rc, loc.vThroat],
            [loc.rc, loc.vThroat],
          ],
          [d.x, d.y],
          [d.nx, d.ny],
          cx,
        ),
      ); // collar
    // the flare inside: area exponential, round at the throat, the mouth's shape at the mouth
    const vF = loc.vm - hn.L,
      inner = [];
    // (a measured bore: finer, and at its own points, so its bends and steps show: the side view's flareXs)
    for (const a of flareXs(hn, hn.bore ? 32 : 12).map((x) => x / hn.L)) {
      const p = HG.hornProfile(hn, hn.L * a),
        [aa, u] = sw([p.w, p.h]);
      // (a measured bore: its own roundness (and bevel) at that point; else round at the throat to nearly square at the mouth)
      inner.push(
        bev
          ? ringB(aa, u, boreP([0, p.w, p.h, p.sq], 1), p.c, vF + hn.L * a)
          : ring(aa, u, hn.bore ? boreP(p, 0) : 2 + 8 * Math.pow(a, 0.7), vF + hn.L * a),
      );
    }
    loft(cone, inner, [0]);
  };
  /** one driver's 3-D body and cone at the given positions across the width (reads `design` for board thickness and custom drivers) */
  const drvMesh = (d, xs) => {
    const loc = driverLocal(d),
      body = new H3.Mesh(),
      cone = new H3.Mesh(),
      plug = new H3.Mesh(),
      wood3 = new H3.Mesh(), // (wood a flush horn's rebate leaves behind it)
      c = [d.x, d.y],
      n = [d.nx, d.ny];
    if (loc.prof) {
      const horn = new H3.Mesh(); // (the horn: one material with its flare inside)
      for (const cx of xs) cdMesh(d, loc, cx, body, cone, wood3, horn);
      return { body, cone, plug, wood: wood3, horn };
    }
    const cz0 = loc.cone[0][1],
      r0 = loc.cc.prof[0][0], // (the surround's outer edge: a flat lip from the cutout's edge out to it)
      rin = loc.dm.cutout / 2;
    for (const cx of xs) {
      if (loc.outline) {
        const pr = loc.outline.slice(0, loc.outline.length / 2);
        body.add(H3.revolve(pr.concat([[0, pr[pr.length - 1][1]]]), c, n, cx));
      } else {
        const f0 = loc.flange[0][1],
          f1 = loc.flange[2][1];
        body.add(
          H3.revolve(
            [
              [rin, f0],
              [loc.R, f0],
              [loc.R, f1],
              [rin, f1],
            ],
            c,
            n,
            cx,
          ),
        );
        body.add(
          H3.revolve(
            [
              [rin, loc.basket[0][1]],
              [loc.basket[2][0], loc.basket[2][1]],
            ],
            c,
            n,
            cx,
          ),
        );
        body.add(
          H3.revolve(
            [
              [0, loc.magnet[0][1]],
              [loc.rm, loc.magnet[0][1]],
              [loc.rm, loc.magnet[2][1]],
              [0, loc.magnet[2][1]],
            ],
            c,
            n,
            cx,
          ),
        );
      }
      if (rin > r0)
        body.add(
          H3.revolve(
            [
              [rin, cz0],
              [r0, cz0],
            ],
            c,
            n,
            cx,
          ),
        ); // surround
      cone.add(H3.revolve(loc.cc.prof, c, n, cx)); // cone + dust cap (or whizzer), 02-library.js coneShape
      if (loc.cc.plug) plug.add(H3.revolve(loc.cc.plug, c, n, cx)); // phase plug
    }
    return { body, cone, plug };
  };
  for (const o of CAB_ONLY ? [] : otherCabs()) {
    // the project's other cabinets, each built just as this one is (its round-overs, bevels, joints, holes, drivers,
    // slats and ports: one model for every cabinet), centred on the same middle plane; kept (otherMeshes) as long as
    // nothing of its own changes. Where it stands across the room and its copies are added after, by moving them (place)
    const strip = { ...o.d };
    for (const f of ['places', 'pendingPlace', 'off', 'pans', 'turn', 'tilt', 'hidden', 'name', 'cam', 'selPlace'])
      delete strip[f];
    const ck = JSON.stringify([strip, W, woodOf(o.d), UI.mode3d, UI.sides, C.bg, dark]),
      kept = otherMeshes.get(o.i);
    if (kept && kept.key === ck) {
      objs.push(...kept.objs.map((x) => ({ ...x })));
      continue;
    }
    const n0 = objs.length,
      off = (W - (o.d.W || W)) / 2,
      keepSel = sel;
    let sub = [];
    try {
      CAB_ONLY = true;
      sel = []; // (nothing of it shown selected: the selection is this cabinet's)
      sub = withDesign(o.d, scene3dOnce);
    } catch (e) {
      console.warn('other cabinet', e);
    } finally {
      CAB_ONLY = false;
      sel = keepSel;
      try {
        HG.computeJoints(design); // (the joints are kept per call: this cabinet's back)
      } catch (e) {}
    }
    for (const ob of sub) {
      if (!/^(panel|arc|side|driver|tube|slat|lining|foot):/.test(ob.key)) continue;
      const m = ob.mesh;
      if (off) {
        for (let i = 0; i < m.t.length; i += 6) m.t[i] += off;
        for (let i = 0; i < m.l.length; i += 3) m.l[i] += off;
        if (m.parts && H3.Nurbs) H3.Nurbs.xform(m, (p) => [p[0] + off, p[1], p[2]]);
      }
      objs.push({
        ...ob,
        key: 'other:' + o.i,
        alpha: ob.alpha == null ? 1 : ob.alpha,
        nopick: true,
        sel: false,
        ...(ob.key.startsWith('side:') ? { side: true } : {}), // (a side panel: ghosted in the System-mode side view)
      });
    }
    otherMeshes.set(o.i, { key: ck, objs: objs.slice(n0).map((x) => ({ ...x })) });
  }
  for (const d of design.drivers) {
    const {
      body,
      cone,
      plug,
      wood: rebate,
      horn,
    } = drvMesh(
      d,
      copyOffsets3(design).flatMap((o) => across(d).map((x) => x + o)),
    );
    const s = isSel('driver', d.id);
    if (rebate && rebate.t.length)
      objs.push({
        key: 'driver:' + d.id,
        mesh: rebate,
        ...c3(boardC(d.mount && design.panels.find((q) => q.id === d.mount.pid))),
        sel: s,
      });
    objs.push({ key: 'driver:' + d.id, mesh: body, color: drvBody, edge: drvEdge, sel: s, mat: 'frame' });
    // (the horn: the shade of its flare inside, of which it is one piece)
    if (horn && horn.t.length)
      objs.push({ key: 'driver:' + d.id, mesh: horn, color: drvCone, edge: drvEdge, sel: s, mat: 'horn' });
    objs.push({ key: 'driver:' + d.id, mesh: cone, color: drvCone, edge: drvEdge, sel: s, part: 'cone', mat: 'cone' });
    // (a phase plug after the cone: in a slice it sits over the cone's cut)
    if (plug.t.length)
      objs.push({
        key: 'driver:' + d.id,
        mesh: plug,
        color: drvBody,
        edge: drvEdge,
        sel: s,
        part: 'plug',
        mat: 'metal',
      });
  }
  // slats: boards parallel to the side panels (32-flat-views.js), each copy across the width
  for (const s of design.slats || [])
    for (const o of copyOffsets3(design)) {
      const mesh = slat3d(s);
      if (o)
        for (const [arr, st] of [
          [mesh.t, 6],
          [mesh.l, 3],
        ])
          for (let i = 0; i < arr.length; i += st) arr[i] += o;
      objs.push({ key: 'slat:' + s.id, mesh, ...c3(boardC(s)), sel: isSel('slat', s.id) });
    }
  // round ports: each tube a pipe, its wall turned about its axis
  for (const tb of design.tubes || []) {
    const G = tubeGeom(tb),
      mesh = new H3.Mesh(),
      prof = [
        ...G.prof,
        ...G.prof
          .slice()
          .reverse()
          .map(([q, v]) => [q + TUBE_WALL, v]),
        G.prof[0],
      ];
    for (const o of copyOffsets3(design))
      for (const cx of tubeAcross(tb)) mesh.add(H3.revolve(prof, [tb.x, tb.y], [tb.nx, tb.ny], cx + o));
    objs.push({ key: 'tube:' + tb.id, mesh, color: drvBody, edge: drvEdge, sel: isSel('tube', tb.id), mat: 'horn' });
  }
  // acoustic panels (fiberglass linings): a slab on a board's face as far as it runs, or on a side panel's inside face
  // (only in the cabinet being worked on, in Cabinet mode: in the room they are inside the boxes, out of sight)
  for (const ln of appMode() === 'cabinet' && !CAB_ONLY ? design.linings || [] : []) {
    const W = design.W;
    let poly, z0, z1;
    if (ln.pid < 0) {
      const r = linRect(ln);
      if (!r) continue;
      poly = [
        [r.x0, r.y0],
        [r.x1, r.y0],
        [r.x1, r.y1],
        [r.x0, r.y1],
      ];
      [z0, z1] = ln.pid === -1 ? [0, ln.d] : [W - ln.d, W];
    } else {
      const p = design.panels.find((q) => q.id === ln.pid);
      if (!p || p.arc) continue;
      const t = p.t || design.t,
        L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        ux = (p.x2 - p.x1) / L,
        uy = (p.y2 - p.y1) / L,
        [a0, a1] = linSpan(ln, p),
        o0 = (ln.side * t) / 2,
        o1 = ln.side * (t / 2 + ln.d);
      poly = [
        [p.x1 + ux * a0 - uy * o0, p.y1 + uy * a0 + ux * o0],
        [p.x1 + ux * a1 - uy * o0, p.y1 + uy * a1 + ux * o0],
        [p.x1 + ux * a1 - uy * o1, p.y1 + uy * a1 + ux * o1],
        [p.x1 + ux * a0 - uy * o1, p.y1 + uy * a0 + ux * o1],
      ];
      z0 = ln.z0 != null ? ln.z0 : 0;
      z1 = ln.z1 != null ? ln.z1 : W;
    }
    const mesh = new H3.Mesh();
    for (const o of copyOffsets3(design)) mesh.add(H3.prism(poly, z0 + o, z1 + o));
    objs.push({
      key: 'lining:' + ln.id,
      mesh,
      color: [0.82, 0.62, 0.32],
      edge: [0.62, 0.45, 0.2],
      sel: isSel('lining', ln.id),
      mat: 'fiber',
    });
  }
  // turned boards and angled side panels (32-flat-views.js)
  try {
    warpScene(objs, copyOffsets3(design));
  } catch (e) {
    console.warn('3-D shape', e);
  }
  feet3d(objs); // (its feet, 39-feet.js: placed across the width with the side panels' angles already)
  // rotation (roll, tilt, then turn) of each cabinet's meshes, every copy about its own centre
  {
    const sd3 = (room && room.side) || 1;
    // a mesh turned by rotation R about the cabinet's centre Xc across the width (rotPt written out, its matrix m:
    // run for every point of every copy, so no object made per point)
    const rot3 = (mesh, R, Xc) => {
      const m = R.m || (R.m = rotM(R));
      const f = (arr, stride, withN) => {
        for (let i = 0; i < arr.length; i += stride) {
          let dx = arr[i + 1] - R.px,
            dy = arr[i + 2] - R.py,
            z = (arr[i] - Xc) / sd3;
          arr[i] = Xc + sd3 * (m[6] * dx + m[7] * dy + m[8] * z);
          arr[i + 1] = R.px + m[0] * dx + m[1] * dy + m[2] * z;
          arr[i + 2] = R.py + m[3] * dx + m[4] * dy + m[5] * z;
          if (withN) {
            dx = arr[i + 4];
            dy = arr[i + 5];
            z = arr[i + 3] / sd3;
            arr[i + 3] = sd3 * (m[6] * dx + m[7] * dy + m[8] * z);
            arr[i + 4] = m[0] * dx + m[1] * dy + m[2] * z;
            arr[i + 5] = m[3] * dx + m[4] * dy + m[5] * z;
          }
        }
      };
      f(mesh.t, 6, true);
      f(mesh.l, 3, false);
    };
    // each cabinet built once (ONE_COPY): its copies made here, each a copy of its meshes turned about the
    // cabinet's centre and moved to its place (across, deeper, up); a copy not yet added (design.pendingPlace) as a
    // wireframe
    const place = (re, d, cx, dz0 = 0) => {
      // (Cabinet mode, and the 2-D drawings' section of the model: the cabinet alone)
      const sys = appMode() !== 'cabinet' && !SLICE_OFF,
        // (a copy waiting for OK: the row as it will be, the new one a wireframe on the right)
        // (Cabinet mode: upright and straight on, its tilt and pan are where it stands in the system)
        list = sys ? placesShown(d) : [{ x: 0, y: 0, z: 0, pan: 0 }],
        rotOf = (q) =>
          cabRot(
            { ...d, places: [{ ...q, tilt: sys ? q.tilt : 0, roll: sys ? q.roll : 0 }], tilt: sys ? d.tilt : 0 },
            0,
          ),
        base = objs.filter((ob) => re.test(ob.key)),
        out = [];
      if (!base.length) return;
      // (one copy, where the cabinet is, not turned: its meshes as built, nothing copied)
      if (!dz0 && list.length === 1 && !list[0].pending && !(+list[0].x || +list[0].y || +list[0].z) && !rotOf(list[0]))
        return;
      list.forEach((q, k) => {
        const R = rotOf(q),
          dz = dz0 + sd3 * (+q.z || 0),
          dx = +q.x || 0,
          dy = +q.y || 0;
        for (const ob of base) {
          const m = new H3.Mesh();
          m.t = ob.mesh.t.slice();
          m.l = ob.mesh.l.slice();
          // (its exact surfaces moved with it: the same turn and move, as one matrix)
          m.parts = ob.mesh.parts;
          m.zones = ob.mesh.zones;
          if (m.parts && H3.Nurbs && (R || dz || dx || dy))
            H3.Nurbs.xform(
              m,
              (p) => {
                if (!R) return [p[0] + dz, p[1] + dx, p[2] + dy];
                const r = rotPt(R, p[1], p[2], (p[0] - cx) / sd3);
                return [cx + sd3 * r.z + dz, r.x + dx, r.y + dy];
              },
              [cx, 0, 0],
            );
          if (R) rot3(m, R, cx);
          if (dz || dx || dy)
            for (const [arr, st] of [
              [m.t, 6],
              [m.l, 3],
            ])
              for (let i = 0; i < arr.length; i += st) {
                arr[i] += dz;
                arr[i + 1] += dx;
                arr[i + 2] += dy;
              }
          out.push(
            q.pending
              ? { ...ob, mesh: m, alpha: 0.01, edge: col01(C.accent), place: k, pending: true, nopick: true }
              : { ...ob, mesh: m, place: k },
          );
        }
      });
      for (let i = objs.length - 1; i >= 0; i--) if (re.test(objs[i].key)) objs.splice(i, 1);
      objs.push(...out);
    };
    if (CAB_ONLY) return objs; // (another cabinet's model, built for the scene: placed there)
    place(/^(panel|arc|side|driver|tube|slat|lining|foot):/, design, W / 2);
    if (design.hidden)
      for (const ob of objs)
        if (/^(panel|arc|side|driver|lining|foot):/.test(ob.key))
          ob.alpha = Math.min(ob.alpha == null ? 1 : ob.alpha, 0.15);
    proj.cabs.forEach((d, i) => {
      if (i === proj.active || !d) return;
      place(new RegExp('^other:' + i + '$'), d, W / 2, sd3 * (cabZ(d) - cabZ(design)));
    });
  }
  // the room the mic hears: floor, ceiling, back wall and side walls as faint slabs (open at the front, 1.5 m past
  // the mic), and the mic itself. Across the width, the cabinets' middle plane is W / 2; + is toward the right-hand
  // wall as you face the speakers from the mic. Left out of the camera's framing so the cabinets stay in view.
  if (!CAB_ONLY && micOn() && room) {
    const rm = room,
      mc = proj.mic,
      sd = rm.side || 1,
      T = 20,
      mid = W / 2;
    const zx = (z) => mid + sd * (z - cabZ(design)); // room sideways position -> 3-D across-width
    npcZX = zx;
    objs.push(...npcObjs(zx));
    const xb = rm.xw;
    const rect = (x0, x1, y0, y1) => [
      [x0, y0],
      [x1, y0],
      [x1, y1],
      [x0, y1],
    ];
    const room3 = col01(C.muted),
      roomEdge = col01(C.muted);
    // the room's outline, from its sizes and every surface's turn whether or not that surface is on: the four floor
    // corners where the walls' lines meet (s: out from the back wall, z: across from the room's centre), and the
    // ceiling's height at any s. The floor's shading and grid fill it; the walls that are on are drawn on it.
    const into = -sd,
      tn = (k) => Math.tan((((rm.rot || {})[k] || 0) * Math.PI) / 180),
      tw = tn('wall'),
      tf = tn('front'),
      tl = tn('left'),
      tr = tn('right'),
      W2 = rm.Wr / 2,
      Lr = rm.Lr,
      // (back: s = -tw z; front: s = Lr + tf z; left: z = -W/2 - tl s; right: z = W/2 + tr s)
      zBL = -W2 / (1 - tl * tw || 1),
      zBR = W2 / (1 + tr * tw || 1),
      zFL = (-W2 - tl * Lr) / (1 + tl * tf || 1),
      zFR = (W2 + tr * Lr) / (1 - tr * tf || 1),
      CR = {
        BL: { s: -tw * zBL, z: zBL },
        BR: { s: -tw * zBR, z: zBR },
        FR: { s: Lr + tf * zFR, z: zFR },
        FL: { s: Lr + tf * zFL, z: zFL },
      },
      xOf = (s) => xb + into * s, // (out from the back wall)
      yAt = (s) => rm.yc + s * tn('ceil'); // (the ceiling, sloping up toward the front by its turn)
    // (the outline in 3-D, across and deep, and its four edges as cuts: keep n . (q - a) <= 0)
    const OL = [CR.BL, CR.BR, CR.FR, CR.FL].map((c) => [zx(c.z), xOf(c.s)]),
      OM = [OL.reduce((a, p) => a + p[0], 0) / 4, OL.reduce((a, p) => a + p[1], 0) / 4],
      cuts = OL.map((A, i) => {
        const B = OL[(i + 1) % 4];
        let n = [B[1] - A[1], -(B[0] - A[0])];
        if (n[0] * (OM[0] - A[0]) + n[1] * (OM[1] - A[1]) > 0) n = [-n[0], -n[1]];
        return { a: A.slice(), n };
      });
    // the floor: shaded over the room, then fading out from its edges, whichever walls are on
    // (drawn by the 3-D view's own shader, theme.floorFade: full over the room, outside it exponentially less to nothing
    // as far out as the room's shortest wall is long, its corners rounding)
    floor3 = rm.floor
      ? {
          pts: OL.map((p) => p.slice()),
          z: rm.yf,
          F: Math.max(
            500,
            Math.min(...OL.map((p, i) => Math.hypot(OL[(i + 1) % 4][0] - p[0], OL[(i + 1) % 4][1] - p[1]))),
          ),
          a: 0.16,
          col: room3,
        }
      : null;
    // the floor grid: the outline's extent, each line cut off at its edges (3-D x across the room, y its depth)
    grid3Walls = {
      x0: Math.min(...OL.map((p) => p[0])),
      x1: Math.max(...OL.map((p) => p[0])),
      y0: Math.min(...OL.map((p) => p[1])),
      y1: Math.max(...OL.map((p) => p[1])),
      cuts,
    };
    // the walls that are on: each a flat sheet between its corners, up to the (sloping) ceiling line, outlined
    {
      const sheet = (pts, alpha) => {
        const m = new H3.Mesh(),
          P = pts.map(([x, y, z]) => [zx(z), x, y]);
        m.quad(P[0], P[1], P[2], P[3]);
        for (let i = 0; i < 4; i++) m.line(P[i], P[(i + 1) % 4]);
        m.flat = true;
        objs.push({ key: 'room', mesh: m, color: room3, edge: roomEdge, alpha, nopick: true, nofit: true });
      };
      const wall = (a, b, alpha) =>
        sheet(
          [
            [xOf(a.s), rm.yf, a.z],
            [xOf(b.s), rm.yf, b.z],
            [xOf(b.s), yAt(b.s), b.z],
            [xOf(a.s), yAt(a.s), a.z],
          ],
          alpha,
        );
      if (rm.wall) wall(CR.BL, CR.BR, 0.08);
      if (rm.front) wall(CR.FL, CR.FR, 0.08);
      if (rm.left) wall(CR.BL, CR.FL, 0.06);
      if (rm.right) wall(CR.BR, CR.FR, 0.06);
      if (rm.ceil)
        sheet(
          [CR.BL, CR.BR, CR.FR, CR.FL].map((c) => [xOf(c.s), yAt(c.s), c.z]),
          0.06,
        );
    }
    for (const q of rm.panels || []) {
      // acoustic panels
      if (q.derived) continue;
      const ox = (o) => xb - sd * o,
        pc = col01(KIND(q).col),
        // (a panel of the project's: picked with a click, outlined when it is the one picked)
        panObj = (mesh) =>
          q.pi != null
            ? { key: 'roompan:' + q.pi, mesh, color: pc, edge: pc, alpha: 0.55, nofit: true, hl: activePan === q.pi }
            : { key: 'room', mesh, color: pc, edge: pc, alpha: 0.55, nopick: true, nofit: true },
        slab3 = (poly, a0, a1) => {
          const mesh = H3.prism(poly, a0, a1);
          if (q._rot) {
            // tilted / turned copy: rotate about its centre (3-D across = room z)
            const M = q._box.M,
              c = q._box.c,
              A0 = zx(0),
              kz = zx(1) - zx(0),
              mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
            const f = (arr, stride, withN) => {
              for (let i = 0; i < arr.length; i += stride) {
                const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
                arr[i + 1] = c[0] + p[0];
                arr[i + 2] = c[1] + p[1];
                arr[i] = A0 + kz * (c[2] + p[2]);
                if (withN) {
                  const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]);
                  arr[i + 4] = n[0];
                  arr[i + 5] = n[1];
                  arr[i + 3] = kz * n[2];
                }
              }
            };
            f(mesh.t, 6, true);
            f(mesh.l, 3, false);
          }
          objs.push(panObj(mesh));
        };
      if (q.part === 'seat') continue; // drawn with its back, as one L
      if (q.part === 'back') {
        const st = rm.panels.find((p) => p.grp === q.grp && p.part === 'seat'),
          b = q._box;
        if (!st) continue;
        const L = couchL(b, st._box, q.wall, sd),
          A0 = zx(0),
          kz = zx(1) - zx(0);
        let mesh;
        if (L.ax === 0) {
          const a = zx(b.z0),
            c = zx(b.z1);
          mesh = H3.prism(L.poly, Math.min(a, c), Math.max(a, c));
        } else {
          // a side wall: the L is across the room (z); extrude along x, then put z into the 3-D across slot
          mesh = H3.prism(L.poly, Math.min(b.x0, st._box.x0), Math.max(b.x1, st._box.x1));
          const sw = (arr, stride, withN) => {
            for (let i = 0; i < arr.length; i += stride) {
              const x = arr[i],
                z = arr[i + 1];
              arr[i] = A0 + kz * z;
              arr[i + 1] = x;
              if (withN) {
                const nx = arr[i + 3],
                  nz = arr[i + 4];
                arr[i + 3] = kz * nz;
                arr[i + 4] = nx;
              }
            }
          };
          sw(mesh.t, 6, true);
          sw(mesh.l, 3, false);
        }
        if (q._rot) {
          // a turned couch: about its centre
          const M = b.M,
            c = b.c,
            mv = (v) => [0, 1, 2].map((k) => M[k][0] * v[0] + M[k][1] * v[1] + M[k][2] * v[2]);
          const f = (arr, stride, withN) => {
            for (let i = 0; i < arr.length; i += stride) {
              const p = mv([arr[i + 1] - c[0], arr[i + 2] - c[1], (arr[i] - A0) / kz - c[2]]);
              arr[i + 1] = c[0] + p[0];
              arr[i + 2] = c[1] + p[1];
              arr[i] = A0 + kz * (c[2] + p[2]);
              if (withN) {
                const n = mv([arr[i + 4], arr[i + 5], arr[i + 3] / kz]);
                arr[i + 4] = n[0];
                arr[i + 5] = n[1];
                arr[i + 3] = kz * n[2];
              }
            }
          };
          f(mesh.t, 6, true);
          f(mesh.l, 3, false);
        }
        objs.push(panObj(mesh));
        continue;
      }
      if (q._box) {
        const b = q._box,
          a = zx(b.z0),
          c = zx(b.z1);
        slab3(rect(b.x0, b.x1, b.y0, b.y1), Math.min(a, c), Math.max(a, c));
        continue;
      }
      const ac = (u) => [Math.min(zx(u - q.w / 2), zx(u + q.w / 2)), Math.max(zx(u - q.w / 2), zx(u + q.w / 2))];
      if (q.surf === 'back') {
        const [a, b] = ac(q.u);
        slab3(
          rect(Math.min(xb, xb - sd * q.d), Math.max(xb, xb - sd * q.d), rm.yf + q.v - q.h / 2, rm.yf + q.v + q.h / 2),
          a,
          b,
        );
      } else if (q.surf === 'ceil' || q.surf === 'floor') {
        const [a, b] = ac(q.u),
          y0 = q.surf === 'ceil' ? rm.yc - q.d : rm.yf;
        slab3(
          rect(
            Math.min(ox(q.v - q.h / 2), ox(q.v + q.h / 2)),
            Math.max(ox(q.v - q.h / 2), ox(q.v + q.h / 2)),
            y0,
            y0 + q.d,
          ),
          a,
          b,
        );
      } else {
        const zw = q.surf === 'left' ? -rm.Wr / 2 : rm.Wr / 2,
          zi = q.surf === 'left' ? zw + q.d : zw - q.d,
          a = Math.min(zx(zw), zx(zi)),
          b = Math.max(zx(zw), zx(zi));
        slab3(
          rect(
            Math.min(ox(q.u - q.w / 2), ox(q.u + q.w / 2)),
            Math.max(ox(q.u - q.w / 2), ox(q.u + q.w / 2)),
            rm.yf + q.v - q.h / 2,
            rm.yf + q.v + q.h / 2,
          ),
          a,
          b,
        );
      }
    }
    // the mic: a small orange block on a thin stand down to the floor (and the volume it averages over)
    const micCol = col01(MICC);
    if (volOn()) {
      const v = mc.vol,
        into = -(rm.side || 1),
        sz = cabZ(subCab()),
        xa = rm.xw + into * v.d[0],
        xb2 = rm.xw + into * v.d[1],
        za = zx(v.z[0]), // (from the room's centre)
        zb2 = zx(v.z[1]);
      objs.push({
        key: 'mic',
        mesh: H3.prism(
          rect(Math.min(xa, xb2), Math.max(xa, xb2), rm.yf + v.h[0], rm.yf + v.h[1]),
          Math.min(za, zb2),
          Math.max(za, zb2) + 0.01,
        ),
        color: micCol,
        edge: micCol,
        alpha: 0.14,
        nopick: true,
        nofit: true,
      });
    }
    const aim = micAim(),
      z0 = micZAbs(),
      WM = (o) => [zx(z0 + o[0 + 2]), mc.x + o[0], mc.y + o[1]]; // room offsets (x, y, z) from the mic -> 3-D
    const nv = (a) => {
        const l = Math.hypot(...a) || 1;
        return a.map((q) => q / l);
      },
      cr = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    if (danceOn()) {
      /* Dancing sim: no fixed mic, the NPCs' ears are the mics */
    } else if (!aim) {
      // omni (and the averages): a sphere
      const m = new H3.Mesh(),
        c = WM([0, 0, 0]),
        R = 55,
        NA = 20,
        NB = 10,
        P = (i, k) => {
          const th = (i / NA) * 2 * Math.PI,
            ph = (k / NB) * Math.PI;
          return [
            c[0] + R * Math.sin(ph) * Math.cos(th),
            c[1] + R * Math.sin(ph) * Math.sin(th),
            c[2] + R * Math.cos(ph),
          ];
        };
      for (let k = 0; k < NB; k++)
        for (let i = 0; i < NA; i++) {
          const a = P(i, k),
            b = P(i + 1, k),
            d = P(i, k + 1),
            e = P(i + 1, k + 1);
          if (k) m.tri(a, d, b);
          if (k < NB - 1) m.tri(b, d, e);
        }
      for (let i = 0; i < NA; i++) m.line(P(i, NB / 2), P(i + 1, NB / 2)); // its equator
      objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
    } else {
      // cardioid: an arrow along the aim
      const m = new H3.Mesh();
      const p0 = WM(aim.map((q) => -30 * q)),
        p1 = WM(aim.map((q) => 120 * q)),
        p2 = WM(aim.map((q) => 300 * q)),
        dv = nv([p2[0] - p0[0], p2[1] - p0[1], p2[2] - p0[2]]);
      const e1 = nv(cr(dv, Math.abs(dv[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0])),
        e2 = nv(cr(dv, e1)),
        N = 18;
      const ring = (c, r) =>
        Array.from({ length: N }, (_, i) => {
          const t = (i / N) * 2 * Math.PI;
          return [0, 1, 2].map((k) => c[k] + r * (Math.cos(t) * e1[k] + Math.sin(t) * e2[k]));
        });
      const s0 = ring(p0, 20),
        s1 = ring(p1, 20),
        h1 = ring(p1, 55);
      for (let i = 0; i < N; i++) {
        const j = (i + 1) % N;
        m.quad(s0[i], s0[j], s1[j], s1[i]);
        m.tri(p0, s0[j], s0[i]); // the shaft and its back end
        m.tri(p2, h1[i], h1[j]);
        m.tri(p1, h1[j], h1[i]); // the head and its base
        m.line(h1[i], h1[j]);
        m.line(s0[i], s0[j]);
      }
      objs.push({ key: 'mic', mesh: m, color: micCol, edge: micCol, nopick: true, nofit: true });
    }
  }
  // System mode: one frame for every cabinet, whichever is picked: across the room from its centre line (the scene is
  // built about the picked cabinet's middle plane; moved here so picking another moves nothing, the camera neither).
  // New arrays: the meshes may be the ones kept for next time (otherMeshes)
  // (Cabinet mode: the cabinet's middle across at 0, the 3-D view's origin)
  if (!SLICE_OFF && !CAB_ONLY) {
    const G = appMode() !== 'cabinet' ? ((room && room.side) || 1) * cabZ(design) - W / 2 : -W / 2;
    // (and what's laid out with it after the build: the floor grid, and the NPCs drawn live each frame)
    if (grid3Walls) {
      grid3Walls.x0 += G;
      grid3Walls.x1 += G;
      for (const c of grid3Walls.cuts) c.a[0] += G;
    }
    if (floor3) for (const p of floor3.pts) p[0] += G;
    if (npcZX) {
      const zx0 = npcZX;
      npcZX = (z) => zx0(z) + G;
    }
    if (Math.abs(G) > 1e-9) for (const o of objs) o.mesh = meshMovedX(o.mesh, G);
  }
  // System mode: the cabinet picked (the one being looked at) outlined; the others picked by a click
  if (appMode() !== 'cabinet' && !CAB_ONLY)
    for (const o of objs) {
      if (/^(panel|arc|side|driver|tube|slat|lining|foot):/.test(o.key)) {
        // (a copy picked on its own: only it)
        o.hl = sysIsPicked(proj.active, o.place || 0);
        o.sel = false;
      } else if (o.key.startsWith('other:')) {
        o.nopick = false;
        o.hl = sysIsPicked(+o.key.slice(6), o.place || 0); // (picked with Ctrl + click)
      }
    }
  return objs;
}
let sig3 = '',
  raf3 = 0;
/** redraw the visible 3-D views when the boards, drivers, selection or display settings changed (force = always) */
function sync3d(force) {
  if (!design || !ALL_VPS.some((v) => shownVps().includes(v.id) && is3d(v))) return; // (no 3-D view on show)
  if (force) sig3 = '';
  if (raf3) return;
  raf3 = requestAnimationFrame(() => {
    raf3 = 0;
    sync3dNow();
  });
}
function sync3dNow() {
  const shown = shownVps().filter((id) => is3d(vpRec(id)));
  if (!design || !shown.length) return;
  const sig = JSON.stringify([
    appMode(), // (Cabinet mode: the cabinet alone; System: its copies too)
    proj.npcs || 0,
    micOn() ? [proj.mic, room] : 0,
    proj.cabs.map((d, i) =>
      i === proj.active
        ? 0
        : [
            d.panels,
            d.W,
            d.t,
            d.drivers,
            d.tubes,
            d.slats,
            d.mouths,
            d.holes,
            d.arcs,
            d.views,
            d.joints,
            d.taper,
            d.sideExt,
            d.material,
            d.sidePaint,
            placeKey(d),
            d.hidden,
          ],
    ),
    design.hidden,
    design.panels,
    design.drivers,
    placeKey(design),
    design.selPlace,
    typeof sysPicks !== 'undefined' ? sysPicks : null,
    typeof sysNoPick !== 'undefined' ? sysNoPick : null,
    typeof activePan !== 'undefined' ? activePan : null,
    design.views,
    design.joints,
    design.sideExt,
    design.blocks,
    design.taper,
    design.holes,
    design.slats,
    design.mouths,
    design.tubes, // (round ports: their size, place, count, spacing and offset across)
    design.arcs,
    design.drivers.map((d) => {
      const m = driverDims(d.key);
      return [m.outer, m.depth, m.cutout];
    }),
    design.W,
    design.t,
    design.material,
    design.sidePaint,
    sel,
    UI.mode3d,
    UI.sides,
    C.bg,
    C.accent,
    unit(),
  ]);
  const dirty = sig !== sig3;
  sig3 = sig;
  if (dirty)
    ALL_VPS.forEach((v) => {
      v.stale = true;
    });
  let objs = null;
  for (const v of ALL_VPS) {
    if (!shown.includes(v.id) || !is3d(v)) continue;
    const g = ensure3d(v);
    if (!g) continue;
    if (v.stale) {
      objs = objs || scene3d();
      g.mode = 'shaded'; // (always shaded: the wireframe and ghosted displays are gone; the O slider sees inside)
      g.setScene(objs, {
        bg: col01(C.bg),
        grid: col01(C.grid2),
        sel: col01(C.accent),
        gridStep: isIn() ? 152.4 : 100,
        gridWalls: grid3Walls,
        floorFade: floor3,
      });
      v.stale = false;
    }
    if (v.fresh) {
      g.fit();
      v.fresh = false;
    }
    if ((proj.npcs || []).length && g.setLive) g.setLive('npc', npcObjs(npcZX)); // the dancers at this frame
    g.render();
  }
  photoKick(); // (the Photo display, where it's on: 38-photo.js)
}
const refit3d = () =>
  ALL_VPS.forEach((v) => {
    v.fresh = true;
  });
/** Zoom to fit (H): the viewport in use, 2-D or 3-D, framed on everything in it */
function fitActive() {
  const v = vpRec(activeVp) || VP_MAIN;
  if (is3d(v)) {
    const g = ensure3d(v);
    if (g) {
      g.fit();
      g.render();
    }
    return;
  }
  if (v === VP_MAIN) fit();
  else withPane(v, () => fit());
  draw();
}
function pick3d(key, q) {
  // System mode: a click on a cabinet picks that cabinet (nothing in it is edited here)
  if (appMode() !== 'cabinet') {
    if (!key) return sysDeselect(); // (a click on nothing: nothing picked)
    if (key.startsWith('roompan:')) return pickPanel(+key.slice(8)); // (an acoustic panel)
    const ci = key.startsWith('other:') ? +key.slice(6) : proj.active;
    // (Shift or Ctrl + click: that cabinet, or copy, picked as well, or let go)
    if (q.sub || q.add) return sysToggle(ci, q.place || 0);
    sysNoPick = false;
    if (panSel() || npcSel()) {
      activePan = null;
      activeNpc = null;
      renderCabTabs();
    }
    if (sysPicks.length) {
      sysPicks = [];
      sysPicksChanged();
    }
    if (ci !== proj.active) switchCab(ci);
    // (a cabinet with copies: the copy clicked is picked on its own)
    const pl = copiesOf(design) > 1 ? q.place || 0 : null;
    if (pl !== pickedPlace(design)) {
      design.selPlace = pl;
      refreshSide();
      renderOutliner();
      sync3d();
      draw();
    }
    return;
  }
  const picking = RH() && !!(cmd && cmd.step && cmd.step.select);
  if (!key) {
    if (!q.add && !q.sub && !picking && sel.length) {
      sel = [];
      refreshSide();
      draw();
    }
    return;
  }
  const [t, id] = key.split(':'),
    it = t === 'foot' ? { t: 'feet', id: 1 } : { t, id: +id }; // (a foot: the feet, one object)
  if (q.sub && !RH()) return toggleSel(it); // (Ctrl-click: in or out, the rest kept)
  if (q.sub) sel = sel.filter((s) => !(s.t === it.t && s.id === it.id));
  else if (q.add || picking) {
    if (!isSel(it.t, it.id)) sel = [...sel, it];
  } else sel = [it];
  refreshSide();
  draw();
}
/** Mouse in a 3-D view. Rhino: right-drag rotates a perspective view and pans a parallel one, Shift + right-drag pans,
 *  Ctrl + right-drag zooms, Ctrl + Shift + right-drag rotates, the wheel zooms, a click selects (Shift adds, Ctrl
 *  removes). Classic also rotates with a left-drag. */
function attach3d(v) {
  const c = v.c3,
    g = v.v3;
  let d = null;
  const at = (e) => {
    const r = c.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  c.addEventListener('contextmenu', (e) => e.preventDefault());
  c.addEventListener('pointerdown', (e) => {
    try {
      c.setPointerCapture(e.pointerId);
    } catch (err) {}
    closeCtx();
    setActiveVp(v.id);
    const [x, y] = at(e),
      ctrl = e.ctrlKey || e.metaKey;
    let mode = 'pick';
    // System mode: a selection box over the cabinets, Shift + left-drag or a right-drag as set in Preferences (as in
    // its 2-D views: left to right a window, right to left crossing; Ctrl takes away; the right button's: Shift adds),
    // a left-drag turns the view, a click picks (Shift + click: one more)
    const boxBtn = boxByRight() ? e.button === 2 : e.button === 0 && e.shiftKey;
    if (appMode() !== 'cabinet' && (boxBtn || e.button === 0)) {
      d = {
        x,
        y,
        x0: x,
        y0: y,
        mode: boxBtn ? 'box' : 'orbit',
        button: e.button,
        moved: false,
        add: boxBtn ? boxByRight() && e.shiftKey : e.shiftKey,
        shift: e.shiftKey,
        sub: ctrl,
      };
      return;
    }
    if (e.button === 1) {
      // the middle button: the cut-away, as the O slider (up cuts more away, to the left thickens it), in Cabinet
      // mode; System mode slides the camera (a pan)
      e.preventDefault();
      if (appMode() !== 'cabinet') {
        d = { x, y, x0: x, y0: y, mode: 'pan', button: 1, moved: false };
        return;
      }
      d = { x, y, x0: x, y0: y, mode: 'cut', c0: g.cam.cut || 0, w0: g.cam.cutW || 0, button: 1, moved: false };
      return;
    } else if (e.button === 2 || !RH())
      mode =
        e.shiftKey && ctrl
          ? 'orbit'
          : e.shiftKey
            ? 'pan'
            : ctrl
              ? 'zoom'
              : g.cam.ortho && e.button === 2
                ? 'pan'
                : 'orbit';
    d = { x, y, x0: x, y0: y, mode, button: e.button, moved: false, add: e.shiftKey, sub: ctrl };
  });
  c.addEventListener('pointermove', (e) => {
    if (!d) return;
    const [x, y] = at(e);
    if (!d.moved && hyp(x - d.x0, y - d.y0) < 4) return;
    const dx = x - d.x,
      dy = y - d.y;
    d.x = x;
    d.y = y;
    d.moved = true;
    if (d.mode === 'box') {
      box3d(v, d);
      return;
    }
    if (d.mode === 'cut') {
      const hh = (c.clientHeight || 400) / 2;
      g.cam.cut = clamp(d.c0 + (d.y0 - y) / hh, 0, 1);
      g.cam.cutW = clamp(d.w0 + (d.x0 - x) / hh, 0, 1);
      cut3dSync(v);
    } else if (d.mode === 'orbit') g.orbit(dx, dy);
    else if (d.mode === 'pan') g.pan(dx, dy);
    else if (d.mode === 'zoom') g.zoom(Math.exp(dy * 0.006), d.x0, d.y0);
    else return;
    g.render();
  });
  c.addEventListener('pointerup', () => {
    if (!d) return;
    const q = d;
    d = null;
    if (q.mode === 'box') {
      box3d(v, null);
      if (q.moved) return void box3dPick(v, q);
    }
    if (q.moved) return;
    if (q.button === 0) pick3d(g.pick(q.x0, q.y0), { ...q, add: q.add || q.shift, place: g.pickedCopy() });
    else if (q.button === 2 && RH()) rhRightClick();
  });
  c.addEventListener('pointercancel', () => {
    if (d && d.mode === 'box') box3d(v, null);
    d = null;
  });
  c.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const [x, y] = at(e);
      g.zoom(Math.exp(e.deltaY * 0.0015), x, y);
      g.render();
    },
    { passive: false },
  );
}
/** a 3-D view's selection box as it is dragged (null: put away): drawn over the view, solid left to right (a window),
 *  dashed right to left (crossing) */
function box3d(v, q) {
  let el = v.el.querySelector('.box3d');
  if (!q) return void (el && el.remove());
  if (!el) {
    el = document.createElement('div');
    el.className = 'box3d';
    v.el.appendChild(el);
  }
  const r = v.c3.getBoundingClientRect(),
    host = v.el.getBoundingClientRect(),
    crossing = q.x < q.x0;
  Object.assign(el.style, {
    position: 'absolute',
    pointerEvents: 'none',
    left: r.left - host.left + Math.min(q.x0, q.x) + 'px',
    top: r.top - host.top + Math.min(q.y0, q.y) + 'px',
    width: Math.abs(q.x - q.x0) + 'px',
    height: Math.abs(q.y - q.y0) + 'px',
    border: `1px ${crossing ? 'dashed' : 'solid'} ${C.accent}`,
    background: rgba(C.accent, crossing ? 0.1 : 0.05),
  });
}
/** the cabinets (each copy) a 3-D view's box takes in: left to right those wholly inside it, right to left those it
 *  touches (34-system-flat.js picks them) */
function box3dPick(v, q) {
  const crossing = q.x < q.x0,
    hits = v.v3.boxPick(Math.min(q.x0, q.x), Math.min(q.y0, q.y), Math.max(q.x0, q.x), Math.max(q.y0, q.y)),
    cabOf = (k) =>
      k.startsWith('other:')
        ? +k.slice(6)
        : /^(panel|arc|side|driver|tube|slat|lining|foot):/.test(k)
          ? proj.active
          : null,
    groups = new Map();
  for (const h of hits) {
    const cab = cabOf(h.key);
    if (cab == null) continue;
    const k = cab + ':' + h.place,
      g = groups.get(k) || { cab, place: h.place, all: true, any: false };
    g.all = g.all && h.all;
    g.any = g.any || h.any;
    groups.set(k, g);
  }
  const got = [];
  for (const g of groups.values()) {
    if (!(crossing ? g.any : g.all)) continue;
    const d = g.cab === proj.active ? design : proj.cabs[g.cab];
    if (!d || d.hidden) continue;
    const place = copiesOf(d) > 1 ? g.place : null;
    if (!got.some((x) => x.cab === g.cab && x.place === place)) got.push({ cab: g.cab, place });
  }
  sysApplyPicks(got, q.add, q.sub);
}
/** set the active viewport's view the way Rhino's Top / Front / Right / Perspective commands do (Rhino names the side
 *  view by where the viewer stands: its Right is the cabinet's left side) */
function setViewCmd(name) {
  showView(name === 'Right' ? 'Left' : name === 'Left' ? 'Right' : name, activeVp);
}
// The views offered by every view menu. 2D: Left and Right are the drawing itself, seen from that side; the other
// straight-on views are the 3-D scene flat. 3D: free views of the 3-D scene, with or without perspective.
const VIEW_LIST = [
  ['2D', ['Left', 'Right', 'Top', 'Bottom', 'Front', 'Back']],
  ['3D', ['Perspective', 'Orthographic']],
];
/** the view a viewport shows now (a 3-D one: its camera's) */
function viewOf(id) {
  const v = vpRec(id);
  return is3d(v) && v.v3 ? v.v3.cam.name : vpName(v);
}
/** show a view in viewport `from` (the active one if not given): a 2-D view is the drawing, a 3-D one the scene. Left
 *  and Right turn the side view (in every viewport showing it) */
function showView(name, from) {
  const v = vpRec(from || activeVp) || VP_MAIN,
    three = VIEWS3.includes(name),
    flat = ['Top', 'Bottom', 'Front', 'Back'].includes(name);
  if (!three && !flat) setMirror(name === 'Right');
  UI.panes = { ...(UI.panes || {}), [v.id]: v.id === '2d' && !three ? '' : name };
  if (v.id === '2d' && !three) UI.view2d = flat ? name : '';
  saveUI();
  flatDrag = null;
  v.fitted = false;
  v.fresh = true;
  markVps();
  if (three && ensure3d(v)) v.v3.setView(name);
  if (v.id === '2d' && !three) {
    resize();
    fit();
  }
  draw();
  sync3d(true);
}
function popMenu(host, items) {
  closeCtx();
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML = items
    .map((it, i) =>
      it.head
        ? `<div class="ctxhead">${esc(it.head)}</div>`
        : `<button role="menuitem" data-i="${i}">${it.on == null ? '' : it.on ? '● ' : '○ '}${esc(it.label)}</button>`,
    )
    .join('');
  ctxEl.style.left = '6px';
  ctxEl.style.top = '30px';
  ctxEl.style.maxHeight = Math.max(120, host.clientHeight - 40) + 'px';
  ctxEl.style.overflowY = 'auto';
  host.appendChild(ctxEl);
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        const it = items[+b.dataset.i];
        closeCtx();
        it.run();
      }),
  );
}
function vpMenu(id) {
  setActiveVp(id);
  const l = layoutNow(),
    single = l === '2d' || l === '3d';
  const lay = [
    { head: 'Layout' },
    { label: single ? 'Restore viewports' : 'Maximise', run: () => toggleMax(id) },
    { label: 'Drawing + Perspective', on: l === 'split', run: () => setLayout('split') },
    { label: '4 viewports', on: l === 'four', run: () => setLayout('four') },
    { label: 'Drawing only', on: l === '2d', run: () => setLayout('2d') },
    { label: 'Zoom extents (ZE)', run: () => zoomExtents(false) },
  ];
  const views = VIEW_LIST.flatMap(([head, names]) => [
    { head },
    ...names.map((n) => ({ label: n, on: viewOf(id) === n, run: () => showView(n, id) })),
  ]);
  // (System mode: the 3-D views can be path traced, in a white studio)
  const disp =
    appMode() === 'system' && is3d(vpRec(id))
      ? [{ head: 'Display' }, { label: 'Photo', on: !!(UI.photo3d || {})[id], run: () => togglePhoto(id) }]
      : [];
  popMenu(vpRec(id).el, [...views, ...disp, ...lay]);
}
function initVps() {
  for (const [id, tEl] of [
    ['2d', $('vpTitle2d')],
    ['persp', VPS.find((v) => v.id === 'persp').title],
  ])
    tEl.addEventListener('pointerdown', (e) => vpDockStart(e, id));
  $('vpTitle2d').onclick = () => {
    if (vpDockClickBlock) {
      vpDockClickBlock = false;
      return;
    }
    vpMenu('2d');
  };
  $('vpTitle2d').ondblclick = () => {
    closeCtx();
    toggleMax('2d');
  };
  for (const v of VPS) {
    v.title.onclick = () => {
      if (vpDockClickBlock) {
        vpDockClickBlock = false;
        return;
      }
      vpMenu(v.id);
    };
    v.title.ondblclick = () => {
      closeCtx();
      toggleMax(v.id);
    };
  }
  for (const v of ALL_VPS)
    new ResizeObserver(() => {
      if (!v.v3 || !v.el.classList.contains('show')) return;
      if (v.v3.cam.auto) v.v3.fit();
      v.v3.render();
    }).observe(v.el); // still framed as fitted: keep it framed
  new ResizeObserver(() => {
    // the drawing area changed size (side panel dragged, window resized): re-lay the views
    const vps = $('vps'),
      was = !!vps.dataset.stack;
    vpGrid();
    if (was !== !!vps.dataset.stack) {
      resize();
      draw();
      sync3d(true);
    }
    placeVpSplit();
  }).observe($('board'));
}

/** where a round port's tubes sit across the width: n of them evenly spaced */
/** a round port's tubes across the width: n side by side, tb.gap apart centre to centre (unset: spread evenly over
 *  the width), the row moved tb.zo off the middle */
function tubeAcross(tb) {
  const n = Math.max(1, Math.round(tb.n || 1)),
    W = design.W,
    zo = tb.zo || 0;
  if (tb.gap > 0 && n > 1) return Array.from({ length: n }, (_, i) => W / 2 + zo + (i - (n - 1) / 2) * tb.gap);
  return Array.from({ length: n }, (_, i) => (W * (i + 0.5)) / n + zo);
}
/** a round port's outside diameter (its wall's outside) */
const tubeOD = (tb) => (tb.d || 100) + 2 * TUBE_WALL;
/** the tubes' spacing: closest (touching) and furthest (the outer two at the side panels) */
function tubeGapRange(tb) {
  const n = Math.max(1, Math.round(tb.n || 1)),
    od = tubeOD(tb);
  return { min: od, max: n > 1 ? Math.max(od, (design.W - od) / (n - 1)) : od };
}
/** how far the row of tubes can move off the middle, both ways, and zo kept within it */
function tubeZClamp(tb, zo) {
  const zs = tubeAcross({ ...tb, zo: 0 }),
    half = Math.max(0, design.W / 2 - tubeOD(tb) / 2 - (Math.max(...zs) - Math.min(...zs)) / 2);
  return Math.max(-half, Math.min(half, zo));
}

// ---- the other viewports showing a 2-D view ("panes"): each has its own canvas, view (zoom, pan) and 2-D view; it
// draws and takes events by swapping those in for the main drawing's while the shared code runs
var PANE = null; // the pane whose canvas is swapped in, or null
/** the element of the viewport an event is in (menus and typed boxes open there) */
function vpHost() {
  return PANE ? PANE.el : $('vp2d');
}
/** the flat view a pane shows ('' the side view) */
function paneFlat(v) {
  const n = vpName(v);
  return ['Top', 'Bottom', 'Front', 'Back'].includes(n) ? n : '';
}
function withPane(v, fn) {
  const keep = { cv, ctx, view: { ...view }, mouse, hover, gapTags };
  v.flat = paneFlat(v);
  v.ctx = v.ctx || v.c2.getContext('2d');
  PANE = v;
  cv = v.c2;
  ctx = v.ctx;
  Object.assign(view, v.view2 || {});
  mouse = v.mouse || { x: -1e4, y: -1e4, wx: 0, wy: 0, out: true };
  hover = v.hover || null;
  gapTags = v.gapTags || []; // (each viewport's own distance labels, to click)
  try {
    return fn();
  } finally {
    v.view2 = { ...view };
    v.mouse = mouse;
    v.hover = hover;
    v.gapTags = gapTags;
    PANE = null;
    cv = keep.cv;
    ctx = keep.ctx;
    Object.assign(view, keep.view);
    mouse = keep.mouse;
    hover = keep.hover;
    gapTags = keep.gapTags;
  }
}
/** draw every 2-D pane on show (sized to its box; framed the first time, or after its view or size changed) */
function drawPanes() {
  const shown = shownVps();
  for (const v of VPS) {
    if (!shown.includes(v.id) || is3d(v)) continue;
    const r = v.c2.getBoundingClientRect(),
      dpr = window.devicePixelRatio || 1;
    if (!r.width || !r.height) continue;
    const W = Math.round(r.width * dpr),
      H = Math.round(r.height * dpr);
    if (v.c2.width !== W || v.c2.height !== H) {
      v.c2.width = W;
      v.c2.height = H;
      v.fitted = false;
    }
    v.view2 = { ...(v.view2 || view), w: r.width, h: r.height, dpr };
    withPane(v, () => {
      if (!v.fitted) {
        fit();
        v.fitted = true;
      }
      draw();
    });
  }
}
// a pane's events go to the main drawing's own handlers, with the pane swapped in
for (const v of VPS)
  for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointerleave', 'dblclick', 'wheel', 'contextmenu'])
    v.c2.addEventListener(
      type,
      (e) => {
        if (type === 'contextmenu') return void e.preventDefault();
        if (type === 'pointerdown') {
          try {
            v.c2.setPointerCapture(e.pointerId);
          } catch (err) {}
          setActiveVp(v.id);
        }
        const ev = new e.constructor(e.type, e);
        withPane(v, () => cvMain.dispatchEvent(ev));
        if (ev.defaultPrevented) e.preventDefault();
        draw();
      },
      type === 'wheel' ? { passive: false } : undefined,
    );
/** a superellipse's exponent with the area a bore section's squareness gives it (sq 0 round, 1 square: its area is
 *  (pi + (4 - pi) sq) w h, a superellipse's 4 w h G(1+1/p)^2 / G(1+2/p)); q is a bore point [x, w, h, sq], or with k = 0
 *  hornProfile's {w, h, S} */
function boreP(q, k) {
  const share = k ? (Math.PI + (4 - Math.PI) * (q[3] || 0)) / 4 : q.S / (4 * q.w * q.h);
  const lg = (z) => {
    // log-gamma (Lanczos)
    const g = [
      676.5203681218851, -1259.1392167224028, 771.32342877765313, -176.61502916214059, 12.507343278686905,
      -0.13857109526572012, 9.9843695780195716e-6, 1.5056327351493116e-7,
    ];
    z -= 1;
    let x = 0.99999999999980993;
    g.forEach((v, i) => (x += v / (z + i + 1)));
    const tt = z + 7.5;
    return 0.5 * Math.log(2 * Math.PI) + (z + 0.5) * Math.log(tt) - tt + Math.log(x);
  };
  const f = (p) => Math.exp(2 * lg(1 + 1 / p) - lg(1 + 2 / p));
  if (!(share > Math.PI / 4 + 1e-4)) return 2;
  let lo = 2,
    hi = 60;
  for (let i = 0; i < 40; i++) {
    const m = (lo + hi) / 2;
    if (f(m) < share) lo = m;
    else hi = m;
  }
  return (lo + hi) / 2;
}
