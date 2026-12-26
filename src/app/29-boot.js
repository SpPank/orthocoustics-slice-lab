// src/app/29-boot.js: Start-up: the preset menu and global events, the first solve and draw, and window.SHL (hooks
// for tests and other local tools).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- boot
$('preset').onchange = (e) => {
  if (e.target.value === 'tutorial' || e.target.value === 'mine') {
    const v = e.target.value;
    e.target.value = '';
    if (v === 'tutorial') {
      openTutorial();
      startTour(1); // straight to the first real step: the workspace is open
    } else restoreMine();
    return;
  } // (30-tour.js)
  if (!e.target.value) return;
  // the shipped starting project, every cabinet of it (data/default_design.json): opened as a project, in System mode
  if (e.target.value === 'default' && DEF && DEF.project) {
    e.target.value = '';
    loadDesign(JSON.parse(JSON.stringify(DEF.project)));
    setMode(proj.cabs.length > 1 ? 'system' : 'cabinet');
    return;
  }
  // a whole project kept as a preset (data/presets/<key>.json with its cabinets, room and mic): opened as one
  const kp = window.PRESET_DESIGNS && window.PRESET_DESIGNS[e.target.value];
  if (kp && Array.isArray(kp.cabs)) {
    e.target.value = '';
    loadDesign(JSON.parse(JSON.stringify(kp))); // (its own undo step)
    setMode(proj.cabs.length > 1 ? 'system' : 'cabinet');
    return;
  }
  commit();
  freshProject(makePreset(e.target.value)); // (the room, its panels, NPC mics and other cabinets go too)
  UI.mode = 'cabinet'; // one cabinet: Cabinet mode (set before the solve, so the room stays out of it)
  e.target.value = '';
  sel = [];
  refit3d();
  fit();
  changed();
  setPickerText();
  renderSnap();
  renderViewSide();
  renderViewSide();
  setMode('cabinet'); // (its switch and side panel)
};
// (the old "Room sim 6th order" starting project, its Sub and Top in a room, is retired: a browser still holding it
// starts over as a first visit)
try {
  const old = JSON.parse(LS.get('shl.project') || 'null');
  if (old && Array.isArray(old.names) && old.names.join('|') === 'Sub|Top') {
    localStorage.removeItem('shl.project');
    localStorage.removeItem('shl.design');
  }
} catch (e) {}
const saved = LS.get('shl.design');
// a first visit: nothing saved in this browser yet. It opens on a blank design. (The tour's intro, 30-tour.js, opens
// on every visit.)
const FIRST_VISIT = !saved && !LS.get('shl.project');
try {
  design = saved ? Object.assign(baseDesign('Untitled'), JSON.parse(saved)) : null;
} catch (e) {
  design = null;
}
// (a first visit, or nothing kept: the shipped starting project, every cabinet of it, when there is one)
var defProjectOpened = false;
if (!design && DEF && DEF.project && Array.isArray(DEF.project.cabs) && DEF.project.cabs.length) {
  const P = JSON.parse(JSON.stringify(DEF.project));
  proj.cabs = P.cabs.map((c) => Object.assign(baseDesign('Cabinet'), c));
  proj.active = Math.max(0, Math.min(proj.cabs.length - 1, P.active || 0));
  proj.stack = P.stack !== false;
  if (P.mic && typeof P.mic === 'object') proj.mic = Object.assign(micDefaults(), P.mic);
  design = proj.cabs[proj.active];
  defProjectOpened = true;
}
if (!design) design = makePreset(FIRST_VISIT || !DEF ? 'blank' : 'default');
if (FIRST_VISIT && !defProjectOpened) design.driverKey = ''; // a new visitor picks their own driver (the tour's step 2)
if (FIRST_VISIT) design.snap = 'in1'; // and starts on a 1" grid
if (FIRST_VISIT) proj.mic.on = false; // with no mic drawn yet
try {
  // the other cabinets of the project (the one on screen is shl.design)
  const pj = JSON.parse(LS.get('shl.project') || 'null');
  if (pj && pj.mic && typeof pj.mic === 'object') proj.mic = Object.assign(micDefaults(), pj.mic);
  if (pj && Array.isArray(pj.meas)) proj.meas = pj.meas;
  if (pj && Array.isArray(pj.npcs)) proj.npcs = pj.npcs;
  // the project was saved but not the cabinet on screen (a first visit where only the mic or room changed): that cabinet
  // is the shipped project's, so take it from there rather than the single-cabinet default
  if (
    !saved &&
    pj &&
    Array.isArray(pj.cabs) &&
    pj.cabs[pj.active] === null &&
    DEF &&
    DEF.project &&
    DEF.project.cabs &&
    DEF.project.cabs[pj.active] &&
    (pj.names || [])[pj.active] === DEF.project.cabs[pj.active].name
  )
    design = Object.assign(baseDesign('Untitled'), JSON.parse(JSON.stringify(DEF.project.cabs[pj.active])));
  if (pj && Array.isArray(pj.cabs) && pj.cabs.length > 1 && pj.cabs[pj.active] === null) {
    proj.cabs = pj.cabs.map((d, i) => (i === pj.active ? design : Object.assign(baseDesign('Cabinet'), d)));
    proj.active = pj.active;
    proj.stack = pj.stack !== false;
  }
} catch (e) {
  /* one cabinet */
}
if (!proj.cabs.length) proj.cabs = [design];
for (const c of proj.cabs) foldAcross(c); // (a one-copy cabinet's place across the room: all in its Off centre)
for (const c of proj.cabs) centreTaper(c); // (an angled cabinet slid off its place by an older re-pivot: back on it)
for (const c of proj.cabs) if (c && c.taper) withDesign(c, repivotTaper); // (angled side panels: about the driver)
for (const c of proj.cabs) if (c) dropSlipPulls(c);
if (!SNAPS[design.snap]) design.snap = design.units === 'in' ? 'in01' : 'mm';
if (design.showLabels == null) design.showLabels = true;
if (design.autoPaths == null) design.autoPaths = true;
readColors();
const mq = window.matchMedia('(prefers-color-scheme: dark)');
const reTheme = () => {
  readColors();
  draw();
  drawChart();
  sync3d(true);
};
mq.addEventListener ? mq.addEventListener('change', reTheme) : mq.addListener(reTheme);
new MutationObserver(reTheme).observe(document.documentElement, {
  attributes: true,
  attributeFilter: ['data-theme'],
});
loadUserDrivers().forEach(registerUser);
$('helpClose').onclick = () => setHelp(false);
Object.values(design.custom || {}).forEach((d) => {
  if (d && /^user:/.test(d.k || '') && !LIBMAP.has(d.k)) registerUser({ ...d });
});
$('drvImport').onclick = openImport;
renderTools();
renderTabs();
setTool('select');
setPickerText();
renderSnap();
renderViewSide();
defLayout = '2d'; // the drawing alone by default: the 3-D view is opened from its button (or the tour)
{
  const hr = $('helpRhino');
  if (hr) hr.style.display = 'none'; // the Rhino-style controls are switched off
}
renderCtl();
renderOsbar();
initVps();
applyLayout();
showPrompt();
if (RH()) echo('Rhino-style controls are on. Type a command (M, Co, Ro, Mi, L, ZS, ZE ...) and press Enter.');
new ResizeObserver(resize).observe($('vp2d'));
new ResizeObserver(() => {
  const cr = chartCv.getBoundingClientRect();
  chartCv.width = Math.round(cr.width * view.dpr);
  chartCv.height = Math.round(cr.height * view.dpr);
  drawChart();
}).observe(chartCv);
gpuInit();
regenAutoPaths(); // a design saved or shipped without its paths (the default project) gets them before the first solve
analyse();
resize();
roomCheck(); // (the room as it opens: the first change to it is an undo step back to this)
renderCabTabs();
npcKick();
window.SHL = {
  get sel() {
    return sel;
  },
  set sel(v) {
    sel = v;
    draw();
  },
  get gapTags() {
    return gapTags;
  },
  stack: () => stackSeries(),
  get T() {
    return T;
  },
  headMag,
  headDif,
  /** test internals (test/room_checks.js) */
  _t: {
    micP,
    micImgs,
    gpuRoom,
    ptKey,
    posKey,
    sKey,
    alphaOf,
    zOf,
    gwF,
    bounceQ,
    surfTabs,
    RNB,
    RNP,
    Z_TAB,
    scatOf,
    TEST,
    NZ,
    noiseBuffer,
    noiseCurve,
    noiseChoices,
    liveIR,
    liveSeries,
    auralTarget,
    auralBuffer,
    auralSpectra,
    auralIRs,
    cabSetup,
    fftIn,
    earQuant,
    earDir,
    earUp,
    pinna,
    pinnaDb,
    PINNA,
    dirOf,
    boxR,
    sphMu,
    pxoLadder,
    pxoFitLadder,
    pxoZobel,
    pxoTrap,
    pxoComp,
    get curP() {
      return curP;
    },
    solveCab,
    hit,
    w2s,
    cutCorners,
    viewDesign,
    /** (tests) what a flat view's boards have under canvas point (sx, sy) */
    viewHit(sx, sy) {
      const g = viewStart(flatView());
      viewBegin(g);
      try {
        const [wx, wy] = s2w(sx, sy);
        return { wx, wy, h: hit(wx, wy), n: design.panels.length };
      } finally {
        viewEnd();
      }
    },
    get VIEW() {
      return VIEW;
    },
    /** (tests) fn run in a pane ('top', 'front'…): its canvas and view */
    pane: (id, fn) => withPane(vpRec(id), fn),
    get design() {
      return design;
    },
    portComp,
    portStatus,
    personA,
    surfAlpha,
    micAim,
    maxOrder,
    HC,
    FREQS,
    get room() {
      return room;
    },
  },
  quantizeBuild,
  quantizeIn,
  get design() {
    return design;
  },
  get A() {
    return A;
  },
  get R() {
    return R;
  },
  get proj() {
    return proj;
  },
  get room() {
    return room;
  },
  roomUpdate,
  switchCab,
  addCab,
  cabGeo,
  micZAbs,
  subCab,
  bounceHits,
  chain,
  micPts,
  volOn,
  respOf,
  changed,
  /** test: one frequency at some of the volume's points, from the GPU's cache and from the CPU */
  micTest: (f, idxs) => {
    const Pp = HC.prepare(A.net),
      s = HC.solveAt(Pp, f),
      pts = micPts();
    return idxs.map((i) => {
      const pt = pts[i],
        g = micP(s, curGeo, f, pt),
        keep = UI.gpu;
      UI.gpu = false;
      const c = micP(s, curGeo, f, pt);
      UI.gpu = keep;
      return { i, gpu: g, cpu: c };
    });
  },
  w2s,
  s2w,
  hit: (x, y) => hit(...s2w(x, y)),
  moveDriverTo,
  driverHits,
  get drag() {
    return drag;
  },
  makePreset, // the built-in designs, for other local tools (the 3D Modeler lists and opens them)
  UI,
  runCmd,
  setControls,
  setLayout,
  get sel() {
    return sel;
  },
  set sel(v) {
    sel = v;
    refreshSide();
    draw();
  },
  get cmd() {
    return cmd;
  },
  get view3d() {
    return VPS.map((v) => ({ id: v.id, v3: v.v3 }));
  },
};
