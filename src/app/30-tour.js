// src/app/30-tour.js: The tour: pop-ups that walk a first visit through building a box: pick a driver, draw the
// baffle, mount the driver, close it into a sealed box, see it in 3-D, change its width, reshape it (undo, Shift), make
// it ported and set a joint, then read the Decay (and Qts), Air velocity (chuffing, as the power goes up) and Excursion tabs. Each step
// puts its pop-up beside the part it is about; nothing is dimmed or outlined and the page stays usable. Skip, at the
// pop-up's top right, ends the whole tour. A step that asks for something has no Next until it is done. The tour's
// intro opens every time the app does (with Continue my work as the recommended button when the project already has
// work in it), and again from the help panel's Take the tour.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- tour
/** the welcome page's note on graphics acceleration: where this browser turns it on (a page can't open the browser's
 *  own settings, so the address is there to copy into the address bar) */
function gpuTip() {
  const ua = navigator.userAgent || '',
    b = /Edg\//.test(ua)
      ? ['Edge', 'edge://settings/system', 'Use graphics acceleration when available']
      : /OPR\//.test(ua)
        ? ['Opera', 'opera://settings/system', 'Use hardware acceleration when available']
        : /Vivaldi/.test(ua)
          ? ['Vivaldi', 'vivaldi://settings/webpages/', 'Use Hardware Acceleration (at the bottom)']
          : navigator.brave
            ? ['Brave', 'brave://settings/system', 'Use graphics acceleration when available']
            : /Firefox\//.test(ua)
              ? [
                  'Firefox',
                  'about:preferences#general',
                  'Use hardware acceleration when available (untick Use recommended performance settings under Performance)',
                ]
              : /Chrome\//.test(ua)
                ? ['Chrome', 'chrome://settings/system', 'Use graphics acceleration when available']
                : null;
  return b
    ? `<p class="gputip">For the best performance, make sure graphics acceleration is on: paste <code>${b[1]}</code> <button type="button" data-copy="${b[1]}" title="Copy the address, then paste it into ${b[0]}'s address bar">Copy</button> into ${b[0]}'s address bar and turn on <b>${b[2]}</b>.</p>`
    : '<p class="gputip">For the best performance, make sure graphics (hardware) acceleration is on in your browser’s settings.</p>';
}
// (a Copy button in a pop-up: its address to the clipboard)
document.addEventListener('click', (e) => {
  const b = e.target.closest && e.target.closest('[data-copy]');
  if (!b) return;
  const done = () => {
    b.textContent = 'Copied';
    setTimeout(() => (b.textContent = 'Copy'), 1500);
  };
  if (navigator.clipboard && navigator.clipboard.writeText)
    navigator.clipboard.writeText(b.dataset.copy).then(done, () => {});
});
const toolNow = () => (cmd && CMDTOOL[cmd.name]) || tool;
const toolBtn = (id) => document.querySelector(`#tools [data-tool=${id}]`);
const sealed = () =>
  design.panels.length >= 4 && !!A && !!A.regions && A.regions.some((r) => r && r.kind === 'chamber' && !r.unused);
// Each step: its title and text (HTML); at, the element it points at (looked up each time, so it can change as the
// step goes on; none: a pop-up in the middle); side, where the pop-up goes beside it ('inside': in its top right
// corner, for the drawing); done, true once the step's task is done; auto, move on by itself when it is (only for
// a click on a tool or tab: anything drawn in the drawing waits on Next, so it can be looked at first).
const TOUR = [
  {
    pos: (w, h) => {
      // the middle of the work area (not of the window: the side panel is not part of it)
      const r = $('vps').getBoundingClientRect();
      return [r.left + (r.width - w) / 2, r.top + (r.height - h) / 2];
    },
    title: 'Welcome to Orthocoustics Slice Lab',
    body: () =>
      '<p>Draw a speaker cabinet’s <b>side view</b> as boards, drop in a driver, and see how it performs: SPL, ' +
      'impedance, excursion and more, from the same 1-D model Hornresp uses.</p>' +
      (tourResume
        ? '<p>Pick up the tutorial where you left off with <b>Continue tutorial</b>, or <b>Start over</b> from a ' +
          'blank workspace.</p>'
        : tourWork
          ? '<p>Pick up where you left off with <b>Continue my work</b>, or press <b>Next</b> to open the ' +
            '<b>Tutorial</b>: a blank workspace where these pop-ups walk you through building a box. Your project is ' +
            'kept: <b>Back</b> to this page brings it back.</p>'
          : '<p>Press <b>Next</b> to open the <b>Tutorial</b>, a blank workspace where these pop-ups walk you through ' +
            'building a box, or <b>Skip</b> to start on your own.</p>') +
      gpuTip(),
  },
  {
    at: () => $('pickerWrap'),
    pulse: () => [], // the whole driver section: no pulsing
    also: () => [$('drvList')], // the driver list, while it is open: the pop-up keeps off it
    side: 'below',
    align: 'start', // under the picker's left end: the list drops from its right end
    title: 'Pick a speaker driver',
    body:
      '<p>Search the library by model, brand or size, or narrow it with <b>Brand</b> and <b>Size</b>. ' +
      '<b>Import driver…</b> reads a WinISD .wdr, a Hornresp file or a ' +
      'spec-sheet PDF.</p><p>The driver picked here is the one you’ll mount on the box. Pick one to go on.</p>',
    done: () => !!specOf(design.driverKey),
    auto: true, // picked: straight on to the Panel tool
    demo: () => tourDemoDriver(),
  },
  {
    at: () => toolBtn('panel'),
    side: 'right',
    title: 'Pick the Panel tool',
    body: '<p>Click the <b>Panel</b> icon or press <span class="kbd">{panel}</span> on your keyboard.</p>',
    noUndo: true, // nothing to undo: it only picks a tool
    picks: 'panel', // passed over, either way, when the tool is already in hand
    done: () => toolNow() === 'panel',
    auto: true,
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    title: 'Draw the first board: the baffle',
    body: () =>
      design.panels.length
        ? '<p>Done. Undo to try again or click “Next”.</p>'
        : '<p>Click in the drawing and drag to draw the first wood panel: your driver’s <b>baffle</b>.</p>',
    done: () => design.panels.length >= 1,
    pos: () => {
      // once drawn: beside the board, with Next. Before that: where the Panel step's pop-up was (right of the tool)
      const b = besideBoards(design.panels);
      if (b) return b;
      if (tourAt.at) return null; // placed already: it stays (an Undo doesn't move it)
      const r = toolBtn('panel').getBoundingClientRect();
      return [r.right + 18, r.top - 6];
    },
    tint: true, // the board turns from red to wood as it reaches the right length
    demo: () => tourDemoBaffle(),
  },
  {
    at: () => $('drvDrag'),
    side: 'below',
    title: 'Mount the driver',
    body: '<p>Drag the <b>driver button</b> in the search box onto the baffle, and let go.</p>',
    done: () => (design.drivers || []).length >= 1,
    auto: true, // mounted: straight on to flipping and mounting it
    demo: () => tourDemoMount(),
  },
  {
    at: () => $('vp2d'),
    pos: () => (tourAt.at ? null : besideDriver()), // placed right of the driver once; flipping it doesn't move this
    noUndo: true, // (its right-click menu opens over the pop-up, which stays put)
    title: 'Flip it, or mount it inside',
    body:
      '<p>Press <span class="kbd">F</span> to reverse which way the driver faces.</p>' +
      '<p><b>Drag</b> the driver across the board to step through every mounting, both ways.</p>' +
      '<p><b>Right-click</b> the driver to mount it: <b>Front mount</b> puts its flange on the outside of the box, ' +
      '<b>Flush mount</b> sets it into the baffle, level with its face, and <b>Rear mount</b> fits it from the ' +
      'inside, firing through the cutout.</p>',
    demo: () => tourDemoFlip(),
  },
  {
    at: () => toolBtn('box'),
    side: 'right',
    title: 'Pick the Box tool',
    body: '<p>Click the <b>Box</b> icon or press <span class="kbd">{box}</span> to build the rest of the box at once.</p>',
    noUndo: true, // nothing to undo: it only picks a tool
    picks: 'box', // passed over, either way, when the tool is already in hand
    done: () => toolNow() === 'box',
    auto: true,
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    pos: (pw, ph) => {
      // its bottom left corner just above the overall depth dimension (placed once: it stays as the box grows)
      if (tourAt.at || !overallAt) return null;
      const cr = cv.getBoundingClientRect();
      return [cr.left + overallAt.left, cr.top + overallAt.yd - 40 - ph]; // clear of the dimension once the box (and its top) is added
    },
    title: 'Build the box on the baffle',
    undo: true, // Undo beside Next once the box is built
    body:
      '<p>Point at the <b>baffle</b> (it gets an outline), then drag straight back on the driver’s magnet side, ' +
      'until the box is about 18" (46 cm) deep inside. Let go: the top, bottom and back are added and the box is closed.</p>',
    done: sealed,
    demo: () => tourDemoBoxOn(),
  },
  {
    at: () => $('vpTitle2d'),
    side: 'right',
    title: 'A sealed box: see it in 3-D',
    skip: () => layoutNow() !== '2d', // passed over when the 3-D view is open already
    noUndo: true, // nothing to undo: it only opens a view
    body:
      '<p>That’s a sealed enclosure. The curves on the right are its response: SPL here, and impedance, excursion ' +
      'and more on the tabs above the graph.</p>' +
      '<p>Click the view’s name at its top left and pick <b>Drawing + Perspective</b> to see the box in 3-D beside the drawing.</p>',
    done: () => layoutNow() !== '2d',
    demo: () => tourDemo3d(),
    auto: true, // a pick in the menu: on to the camera at once
  },
  {
    at: () => $('vpPersp'),
    side: 'inside',
    title: '3D Navigation',
    body:
      '<table class="tourkeys"><tbody>' +
      [
        ['Drag', 'Turn (orbit)'],
        ['Shift + drag', 'Slide (pan)'],
        ['Middle-button drag', 'Cut away (up) · ghost (left)'],
        ['O, bottom right', 'The same, as a slider'],
        ['Wheel', 'Zoom'],
        ['Ctrl + drag', 'Zoom'],
        ['Right-drag in Top, Front…', 'Slide (pan)'],
        ['Click', 'Select a board'],
        ['View name ▾, top left', 'Top, Bottom, Front, Back, Left, Right, Perspective, Orthographic'],
        ['Double-click the view name', 'Fill the window / back'],
      ]
        .map(([k, v]) => `<tr><td><b>${k}</b></td><td>${v}</td></tr>`)
        .join('') +
      '</tbody></table>',
    noUndo: true, // Next is always there: trying the camera is optional
    demo: () => tourDemoCut3d(),
  },
  {
    at: () => $('statW'),
    side: 'above',
    title: 'Change the box width',
    flash: 'tour-statw', // the width box is small and low down: it pulses all through this step
    body:
      '<p>Type a new <b>width</b> in the line at the bottom of the drawing: the cabinet’s outside width, how far the ' +
      'side view extends into the screen. The box’s volume and every area scale with it, and a dashed <b>Before</b> ' +
      'curve shows how far the response moved.</p>',
    noUndo: true, // Next is always there: trying the slider is optional
  },
  {
    at: () => toolBtn('select'),
    side: 'right',
    title: 'Pick the Select tool',
    body: '<p>Click the <b>Select</b> icon or press <span class="kbd">{select}</span> on your keyboard.</p>',
    noUndo: true, // nothing to undo: it only picks a tool
    picks: 'select', // passed over, either way, when the tool is already in hand
    done: () => toolNow() === 'select',
    auto: true,
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    title: 'Drag a corner',
    body: () =>
      '<p>Click the <b>baffle</b> near its foot: its ends get round handles. ' +
      `Now drag the <b>bottom ${design.mirror ? 'right' : 'left'} corner</b>, the baffle’s foot, a few inches.</p>`,
    // done the moment a corner is let go of where it leaves a board slanting (no longer square to the others)
    done: (s0) => {
      if (drag || JSON.stringify(design.panels) === s0.geo) return false;
      if (!design.panels.some((p) => Math.abs(p.x1 - p.x2) > 0.5 && Math.abs(p.y1 - p.y2) > 0.5)) return false;
      // the corner that moved: the board ends that are not where they were
      const was = new Map(JSON.parse(s0.geo).map((p) => [p.id, p])),
        moved = [];
      for (const p of design.panels) {
        const o = was.get(p.id);
        if (!o) continue;
        for (const e of [1, 2])
          if (hyp(p['x' + e] - o['x' + e], p['y' + e] - o['y' + e]) > 0.5) moved.push({ x: p['x' + e], y: p['y' + e] });
      }
      const pts = moved;
      if (pts.length)
        tourCorner = {
          x: pts.reduce((m, q) => m + q.x, 0) / pts.length,
          y: pts.reduce((m, q) => m + q.y, 0) / pts.length,
        };
      return true;
    },
    auto: true, // on to the Oops at once, beside that corner
  },
  {
    at: () => $('vp2d'),
    // beside the dragged corner, on its side away from the middle of the box (placed once)
    pos: (pw, ph) => {
      if (tourAt.at || !tourCorner) return null;
      const cb = cabBounds(),
        cr = cv.getBoundingClientRect(),
        [sx, sy] = w2s(tourCorner.x, tourCorner.y),
        [mx, my] = cb ? w2s((cb.x0 + cb.x1) / 2, (cb.y0 + cb.y1) / 2) : [sx - 1, sy - 1],
        g = 18;
      const vr = $('vp2d').getBoundingClientRect(), // kept inside the drawing
        x = cr.left + (sx >= mx ? sx + g : sx - g - pw),
        y = cr.top + (sy >= my ? sy + g : sy - g - ph);
      return [
        Math.max(vr.left + 8, Math.min(vr.right - pw - 8, x)),
        Math.max(vr.top + 8, Math.min(vr.bottom - ph - 8, y)),
      ];
    },
    side: 'inside',
    title: 'Oops, that’s not right!',
    body:
      '<p>The bottom board came along: joined ends move together. Press <span class="kbd">Ctrl Z</span> to undo it ' +
      '(<span class="kbd">Ctrl Y</span> redoes).</p>',
    // done once everything since the corner drag began is undone
    done: () => undo.length <= (tourStarts[tourStep - 1] != null ? tourStarts[tourStep - 1] : 0),
    auto: true, // on to the Shift-drag the moment the drag is undone
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    title: 'Move one end on its own',
    body:
      '<p>Hold <span class="kbd">Shift</span> while you drag to move one board’s end by itself. Click the bottom ' +
      'board to select it, then hold Shift and drag its back end <b>in</b> a couple inches: the back wall stays put ' +
      'and a gap opens under it.</p>',
    done: () => ported(),
    demo: () => tourDemoGap(),
  },
  {
    at: () => toolBtn('panel'),
    side: 'right',
    title: 'Make it a ported box',
    body:
      '<p>That gap is a port, but a very short one. To make it a real one, pick the <b>Panel</b> tool (click it or ' +
      'press <span class="kbd">{panel}</span>) and draw a new board about 2" (5 cm) <b>below the box</b>, as wide ' +
      'as it. Then hold <span class="kbd">Shift</span> and drag the <b>back</b> panel’s foot down onto it.</p>' +
      '<p>The old bottom is now a shelf, and the air under it is the port. A longer or narrower port tunes the box ' +
      'lower.</p>',
    done: () => portLen() >= 100,
    demo: () => tourDemoShelf(),
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    title: 'Set the joint',
    // (the back run on past the bottom, a T rather than a corner: there it's a dado)
    body: () =>
      '<p><b>Right-click</b> the corner where the back meets the new bottom to choose how the two boards join. ' +
      ((portJoint() || {}).j && portJoint().j.tee
        ? 'Try <b>Dado in Back</b>.</p>'
        : 'Try <b>Rabbet in Bottom</b>.</p>'),
    // (done once that corner has a joint style of its own: auto no longer)
    done: () => {
      const pj = portJoint();
      return !!pj && !!design.joints && design.joints[pj.j.key] != null;
    },
    demo: () => tourDemoJoint(),
  },
  {
    at: () => document.querySelector('.chartwrap'),
    side: 'left',
    title: 'Congratulations!',
    body: () => {
      const fb = tuning();
      return (
        '<p>You just made a <b>ported enclosure</b>.' +
        (fb
          ? ` It’s tuned to <b>${fb.toFixed(0)} Hz</b>: there the air in the port bounces on the air in the box.`
          : '') +
        '</p><p>Compare the SPL curve with the sealed box’s: it holds up deeper, then falls away faster below the ' +
        'tuning.</p>'
      );
    },
  },
  {
    at: () => tabBtn('decay'),
    side: 'below',
    title: 'The Decay tab',
    body: '<p>Click <b>Decay</b> to see how long each frequency keeps sounding after the music stops.</p>',
    done: () => tab === 'decay',
    auto: true,
  },
  {
    at: () => document.querySelector('.chartwrap'),
    side: 'left',
    title: 'Decay, and which box suits a driver',
    body: () => {
      const q = qts();
      return (
        '<p>Each frequency’s ring-down after the signal stops: the longer it hangs on, the boomier the bass.</p>' +
        '<p>A driver’s <b>Qts</b> says which box suits it. Higher Qts (<b>0.45 and up</b>) suits a <b>sealed</b> box, ' +
        'lower Qts (<b>below 0.35</b>) a <b>ported</b> one, and in between either works. It sets the low-end extension (how deep it goes) and ' +
        'the transient response (how fast the bass stops): sealed rolls off gently and rings less, ported goes ' +
        'deeper for its size but rings longer around the tuning.</p>' +
        (q
          ? `<p>This driver’s Qts is <b>${q.toFixed(2)}</b>: ${q >= 0.45 ? 'a sealed box suits it.' : q >= 0.35 ? 'so this could go either way; ported or sealed.' : 'a ported box suits it.'}</p>`
          : '')
      );
    },
  },
  {
    at: () => tabBtn('vel'),
    side: 'below',
    title: 'Air velocity',
    body: '<p>Click <b>Air velocity</b> to see how fast the air moves in the port.</p>',
    done: () => tab === 'vel',
    auto: true,
  },
  {
    at: () => $('pwrCol'),
    side: 'left', // left of the Power slider
    title: 'Where chuffing happens',
    body:
      '<p>The curve is the air speed in the port at each frequency, at the power you’ve set. The dashed line is that ' +
      'port’s limit: past it the air tears off the port’s edges and <b>chuffs</b>, a huffing, whistling noise ' +
      'instead of clean bass. It’s fastest just around the tuning frequency.</p>' +
      '<p>Drag the <b>Power</b> slider up and watch the curve climb toward its dashed limit.</p>',
    done: () => !!chuffing(),
    stuck: () => pw() >= 9990, // full power and the port still clean: let the tour go on
    auto: true,
    delay: 900, // not while the slider is still being dragged
  },
  {
    at: () => $('pwrCol'),
    side: 'left', // left of the Power slider
    title: 'That’s chuffing',
    body: () => {
      const c = chuffing(),
        hz = (v) => (v < 100 ? v.toFixed(0) : (+v.toPrecision(2)).toFixed(0));
      return (
        (c
          ? `<p>At <b>${fmtW(pw())}</b> the port goes past its limit from <b>${hz(c.runs[0][0])} to ${hz(c.runs[0][1])} Hz</b> ` +
            '(the red band): it would chuff there.</p>'
          : '<p>Once the curve crosses its dashed line (it turns red there), the port chuffs.</p>') +
        '<p>To fix it: a bigger port (a taller slot, and longer to keep the tuning), rounded port edges (next), or ' +
        'less power down low, such as a high-pass filter below the tuning.</p>'
      );
    },
  },
  {
    at: () => $('vp2d'),
    side: 'inside',
    pos: (pw) => {
      // the drawing's top right corner, clear of the port it zooms in on (placed once)
      if (tourAt.at) return null;
      const vr = $('vp2d').getBoundingClientRect();
      return [vr.right - pw - 12, vr.top + 12];
    },
    title: 'Round the port’s edges',
    body:
      '<p>Square edges trip the air as it rushes in and out, so the port chuffs early. Rounded ones let it flow.</p>' +
      '<p>Zoom in on the port’s <b>mouth</b> (its outside end) with the mouse wheel, and drag each board corner there ' +
      'straight <b>into the board</b> to round it over. Do the same at the <b>throat</b> (its inside end), then zoom ' +
      'back out (<span class="kbd">{fit}</span>). The dashed limit on the Air velocity graph rises as they round.</p>',
    // no Next until one of the port's corners is rounded
    done: () =>
      portOpenCorners().some((e) => e.corners.some(({ p, i }) => p.bev && p.bev[['1+', '2+', '2-', '1-'][i]])),
    demo: () => tourDemoPortEdges(),
  },
  {
    at: () => tabBtn('exc'),
    side: 'below',
    title: 'Excursion',
    body: '<p>Click <b>Excursion</b> to see how far the cone moves.</p>',
    done: () => tab === 'exc',
    auto: true,
  },
  {
    at: () => document.querySelector('.chartwrap'),
    side: 'left',
    title: 'Reading excursion',
    body:
      '<p>The peak cone movement at each frequency, at the power you’ve set. The dashed line is the driver’s ' +
      '<b>Xmax</b>: past it (red) the motor runs out of control and distortion climbs, and much further risks ' +
      'damage. In a ported box it dips at the tuning, where the port does the work, and rises fast below it: a ' +
      'high-pass filter there keeps the cone in check.</p>',
  },
  {
    // beside the HPF in the DSP tab; if the DSP was turned off, under the View menu that turns it on
    at: () => (UI.showDsp ? dspCard('hp') : $('btnView')),
    side: () => (UI.showDsp ? 'left' : 'below'),
    title: 'A high-pass filter',
    body: () =>
      (UI.showDsp
        ? '<p>Keep the cone in check below the tuning: in the <b>DSP</b> tab, tick <b>HPF</b>.</p>'
        : '<p>Keep the cone in check below the tuning: click <b>View</b> in the menu bar, then <b>DSP</b> under ' +
          'Side panel. In the DSP tab, tick <b>HPF</b>.</p>') +
      '<p>It turns the drive down below the tuning, where the port no longer holds the cone, so the excursion stays ' +
      'under Xmax.</p>',
    done: () => !!(design.dsp && design.dsp.hp && design.dsp.hp.on),
    demo: async () => {
      if (!UI.showDsp) await tourDemoOpenDsp();
      if (tourEl) await tourDemoHpf();
    },
  },
  {
    at: () => document.querySelector('#tools [data-act=help]'),
    side: 'right',
    title: 'You’ve built a ported box',
    close: true, // one button, Close (no Back, no Skip)
    body:
      '<p>You drew a cabinet, mounted a driver, tuned a port, rounded its edges and tamed the excursion with a ' +
      'high-pass filter. That’s the tutorial.</p>' +
      '<p>To go further (horns, compression drivers, stacks of cabinets, the room), read the ' +
      '<a href="https://github.com/SpPank/orthocoustics-slice-lab#readme" target="_blank" rel="noopener">documentation</a>. ' +
      'The <b>help</b> button <span class="kbd">?</span> lists the tools and shortcuts and runs this tutorial again.</p>',
  },
];
/** a DSP filter's card (hp, lp), its tab brought to the front first */
function dspCard(k) {
  if (!document.querySelector('.ppage[data-tab="dsp"]') && UI.showDsp) {
    openTab('dsp');
    organizeProps();
  }
  return document.querySelector(`.ppage[data-tab="dsp"] .dspc[data-k="${k}"]`);
}
// the checks and numbers the later steps use
const tabBtn = (id) => document.querySelector(`#tabs [data-tab=${id}]`);
const ported = () => !!A && !!A.regions && A.regions.some((r) => r && r.kind === 'chamber' && r.fb > 0);
const tuning = () => {
  const r = A && A.regions && A.regions.find((q) => q && q.kind === 'chamber' && q.fb > 0);
  return r ? r.fb : 0;
};
/** the longest path from a chamber out to the room (mm): a port */
const portLen = () =>
  Math.max(
    0,
    ...((A && A.paths) || [])
      .filter((P) => P.ends && P.ends.some((e) => e.kind === 'chamber') && P.ends.some((e) => e.kind === 'open'))
      .map((P) => P.sB - P.sA),
  );
/** the mounted driver's Qts, from its spec (Qes Qms / (Qes + Qms) where only those are given) */
const qts = () => {
  const d = (design.drivers || [])[0],
    s = d && specOf(d.key || design.driverKey);
  if (!s) return 0;
  return s.Qts > 0 ? s.Qts : s.Qes > 0 && s.Qms > 0 ? (s.Qes * s.Qms) / (s.Qes + s.Qms) : 0;
};
/** where a port goes past its chuffing limit in the shown range at the current power (as the Air velocity tab marks
 *  it in red), or null */
const chuffing = () => {
  if (!R || !R.ports || !R.vel) return null;
  const kv = kAmp(),
    [f0, f1] = fRange();
  for (let k = 0; k < R.ports.length; k++) {
    if (!R.ports[k]) continue;
    const runs = overBands(R.f, portRatio(k, kv)).filter(([a, b]) => b >= f0 && a <= f1);
    if (runs.length) return { k, runs: runs.map(([a, b]) => [Math.max(a, f0), Math.min(b, f1)]) };
  }
  return null;
};
/** a step's text, with {tool} written as that tool's shortcut key (they can be changed in Preferences) */
const tourText = (s) =>
  (typeof s.body === 'function' ? s.body() : s.body).replace(/\{(\w+)\}/g, (m, id) =>
    KEY_DEFAULTS[id] ? esc(keyOf(id)) : m,
  );
const tourStarts = [], // the undo history's length as each step began
  tourSkipped = new Set(); // the steps passed over on the way forward
/** is one of a pick step's tools already in hand */
const tourHeld = (s) => !!s.picks && [].concat(s.picks).includes(toolNow());
/** the box's front board: the leftmost upright one (the front is design -x) */
const baffle = () =>
  design.panels
    .filter((p) => Math.abs(p.x2 - p.x1) < Math.abs(p.y2 - p.y1))
    .sort((a, b) => a.x1 + a.x2 - (b.x1 + b.x2))[0] || design.panels[0];
let tourEl = null,
  tourStep = 0,
  tourTimer = 0,
  tourWork = false, // the project already has work in it: the intro offers Continue my work
  tourOld = null, // Start over: the tutorial as it was left ({at, proj, settings, undo, redo}), for Back to bring back
  tourCorner = null, // where the corner dragged in the tour was let go (the Oops pop-up goes beside it)
  tourResume = 0, // the step the tutorial was left at (localStorage shl.tourStep): the intro offers Continue tutorial
  tourAt = null; // the step's start: {W, geo: the boards, was: its task already done when shown, next: the auto move's timer}
const hasWork = () => [design, ...proj.cabs].some((c) => c && ((c.panels || []).length || (c.drivers || []).length));
/** Start the tour: at its intro (every time the app opens, and from the help panel), or at step `at` (Start from →
 *  Tutorial, which has opened the workspace already). */
function startTour(at = 0) {
  if (helpOpen) setHelp(false);
  endTour();
  tourOld = null;
  tourWork = hasWork();
  tourResume = at === 0 && isTutorial() ? Math.min(TOUR.length - 1, +LS.get('shl.tourStep') || 0) : 0;
  tourStarts.length = 0;
  tourSkipped.clear();
  tourEl = document.createElement('div');
  tourEl.className = 'tour';
  tourEl.innerHTML =
    '<div class="tourpop" role="dialog" aria-labelledby="tourTitle">' +
    '<div class="tourhead"><h3 id="tourTitle"></h3><button class="tourskip">Skip</button></div><div class="tourbody"></div>' +
    '<div class="tourfoot"><button class="tourback">Back</button><button class="tourundo">Undo</button>' +
    '<button class="primary tourcont">Continue my work</button><span class="tourgap"></span>' +
    '<button class="tourshow">Show me</button><button class="tournext">Next</button></div></div>';
  document.body.appendChild(tourEl);
  tourDraggable(tourEl.querySelector('.tourpop'));
  tourEl.querySelector('.tourskip').onclick = quitTour;
  // Back goes to the step before and undoes everything done since it began, so it can be done afresh; Undo takes
  // back one action and stays
  tourEl.querySelector('.tourback').onclick = () => {
    if (tourStep < 1) return;
    if (tourStep === 1) {
      // back to the welcome: undo its Next. After Start over that brings back the tutorial as it was left (and
      // Continue tutorial with it); otherwise it takes away the Tutorial opened over the user's project
      if (tourOld) {
        const o = tourOld;
        tourOld = null;
        applySettings(o.settings);
        loadDesign(JSON.parse(o.proj));
        undo.splice(0, undo.length, ...o.undo);
        redo.splice(0, redo.length, ...o.redo);
        setPickerText();
        renderSnap();
        renderViewSide();
        fit();
        draw();
        tourResume = o.at;
        LS.set('shl.tourStep', String(o.at));
      } else loadKept();
      return showTourStep(0);
    }
    // from the baffle: undo it if drawn, and back to the driver, leaving the tool and the picked driver as they are
    if (TOUR[tourStep].tint) {
      while (design.panels.length && undo.length) doUndo();
      setPickerText();
      return showTourStep(1);
    }
    // a step that only picks the tool already in hand is passed over, as going forward
    let i = tourStep - 1;
    while (i > 1 && (tourHeld(TOUR[i]) || (TOUR[i].skip && tourSkipped.has(i)))) i--;
    // Back from a step that only picks a tool undoes nothing: the work before it stays (Back never changes the tool)
    const start = TOUR[tourStep].picks ? undo.length : tourStarts[i] != null ? tourStarts[i] : tourAt.undoLen;
    while (undo.length > start) doUndo();
    setPickerText();
    showTourStep(i);
  };
  tourEl.querySelector('.tourundo').onclick = () => {
    doUndo();
    tourTick();
  };
  tourEl.querySelector('.tourshow').onclick = () => {
    const s = TOUR[tourStep];
    if (s.demo && !tourDemoing) {
      tourDemoing = true;
      Promise.resolve(s.demo())
        .catch((e) => console.error(e))
        .finally(() => (tourDemoing = false));
    }
  };
  tourEl.querySelector('.tourcont').onclick = () => {
    if (!tourResume) return quitTour();
    // a step that uses a tool, left after its pick step: if that tool isn't in hand now (a reload starts on Select),
    // pick it up again first
    let i = tourResume;
    if (i > 1 && TOUR[i - 1].picks && !tourHeld(TOUR[i - 1])) i--;
    showTourStep(i);
  };
  tourEl.querySelector('.tournext').onclick = tourNext;
  window.addEventListener('resize', tourTick);
  tourTimer = setInterval(tourTick, 250); // follow the page (panels open, tools change) and watch for each step's task
  showTourStep(at);
}
function tourNext() {
  if (tourStep >= TOUR.length - 1) return quitTour();
  if (tourStep === 0) {
    if (tourResume) {
      // Start over: keep the tutorial as it was left, so Back can bring it back
      proj.cabs[proj.active] = design;
      tourOld = {
        at: tourResume,
        proj: JSON.stringify({ cabs: proj.cabs, ...projParts() }),
        settings: settingsNow(),
        undo: undo.slice(),
        redo: redo.slice(),
      };
      tourResume = 0;
    }
    openTutorial(); // the rest of the tour runs in the Tutorial workspace
  }
  let i = tourStep + 1;
  // a step that only picks a tool already in hand is passed over
  // passed over: a step that only picks a tool already in hand, and one whose work is done already (a drawn box)
  while (tourHeld(TOUR[i]) || (TOUR[i].skip && TOUR[i].skip())) {
    tourSkipped.add(i);
    tourStarts[i++] = undo.length;
  }
  tourSkipped.delete(i);
  showTourStep(i);
}
// ---- the Tutorial preset: a blank project (one empty cabinet, the default room) that the tour's steps run in.
// Opening it over a project with work in it keeps that project (localStorage shl.beforeTutorial), and Back to the
// tour's first page brings it back.
const isTutorial = () => proj.cabs.length === 1 && design.name === 'Tutorial';
function openTutorial() {
  if (hasWork() && !isTutorial()) {
    proj.cabs[proj.active] = design;
    LS.set('shl.beforeTutorial', JSON.stringify({ ...projParts(), cabs: proj.cabs, settings: settingsNow() }));
  }
  // the Tutorial is a new visitor's page: every setting at its default and no driver picked (step 2 picks one)
  const d = Object.assign(baseDesign('Tutorial'), { snap: 'in1', driverKey: '' });
  d.W = widthRange(Object.assign({}, d, { driverKey: DEFAULT_DRIVER })).def;
  applySettings({});
  loadDesign({ cabs: [d], active: 0, stack: true, mic: { on: false, panels: [] }, meas: [], npcs: [] }); // no mic yet
  setLayout('2d'); // the tour opens the 3-D view itself
  setTool('select');
  setPickerText();
  renderSnap();
  renderViewSide();
  fit();
  draw();
  renderMine();
}
/** the browser's settings (not part of a design): view, side panel, chart tab, shortcut keys */
const SETTING_KEYS = ['shl.ui', 'shl.sideW', 'shl.tab', 'shl.keys', 'shl.order'];
const settingsNow = () => Object.fromEntries(SETTING_KEYS.map((k) => [k, LS.get(k) || '']));
/** put those settings back to a saved set ({}: all defaults) and apply them */
function applySettings(saved) {
  for (const k of SETTING_KEYS) LS.set(k, saved[k] || '');
  const read = (k) => {
    try {
      return JSON.parse(saved[k] || '{}');
    } catch (e) {
      return {};
    }
  };
  Object.assign(UI, UI_DEFAULTS, read('shl.ui'), { controls: 'classic' });
  loadOrder(saved['shl.order']);
  loadKeys(saved['shl.keys']);
  tab = saved['shl.tab'] || 'spl';
  if (saved['shl.sideW']) setSideWidth(+saved['shl.sideW'], false); // (none saved: the side column keeps its width)
  align = 'center';
  $('drvBrand').value = $('drvSize').value = '';
  renderTools();
  renderTabs();
  applyLayout();
}
/** the kept project (before the tutorial) goes back on screen, with its settings; false if none is kept */
function loadKept() {
  let p = null;
  try {
    p = JSON.parse(LS.get('shl.beforeTutorial') || 'null');
  } catch (e) {}
  if (!p) return false;
  if (p.settings) applySettings(p.settings);
  loadDesign(p);
  setPickerText();
  renderSnap();
  renderViewSide();
  LS.set('shl.beforeTutorial', '');
  renderMine();
  return true;
}
/** Start from → My project: the project the Tutorial was opened over */
function restoreMine() {
  endTour();
  if (loadKept()) flash('Your project is back.');
}
/** (the kept project is no longer listed in Start from: Back to the tour's first page brings it back) */
function renderMine() {
  const o = $('preset') && $('preset').querySelector('option[value=mine]');
  if (o) o.remove();
}
/** leave the tour for good (Skip, Finish, Continue my work): the next start offers no Continue tutorial */
function quitTour() {
  LS.set('shl.tourStep', '');
  tourOld = null;
  endTour();
}
function endTour() {
  if (!tourEl) return;
  clearInterval(tourTimer);
  if (tourAt) clearTimeout(tourAt.next);
  window.removeEventListener('resize', tourTick);
  tourEl.remove();
  document.body.classList.remove(...[...document.body.classList].filter((c) => c.startsWith('tour-')));
  tourEl = null;
  tourPulse();
}
/** what is to be clicked or dragged pulses, mildly (class tourpulse in style.css) */
let tourPulsing = [];
function tourPulse(...els) {
  els = els.filter(Boolean);
  for (const el of tourPulsing) if (!els.includes(el)) el.classList.remove('tourpulse');
  tourPulsing = els;
  for (const el of els) el.classList.add('tourpulse');
}
function showTourStep(i) {
  if (tourAt) clearTimeout(tourAt.next);
  tourStep = i;
  if (i >= 1) LS.set('shl.tourStep', String(i)); // where to pick the tutorial up next time
  const s = TOUR[i],
    last = i === TOUR.length - 1;
  tourAt = { W: design.W, geo: JSON.stringify(design.panels) };
  tourAt.was = !!(s.done && s.done(tourAt));
  tourEl.querySelector('#tourTitle').textContent = s.title;
  tourEl.querySelector('.tourbody').innerHTML = tourAt.body = tourText(s);
  tourEl.querySelector('.tourback').hidden = i < 1 || !!s.close; // from step 2 on (not on the closing one)
  tourEl.querySelector('.tourundo').hidden = true; // (tourTick shows it beside Next on the drawing steps)
  tourAt.undoLen = tourStarts[i] = undo.length; // Back from the next step undoes back to here
  // the recommended button is filled in: Continue my work on the intro when there is work, otherwise Next (Finish)
  const cont = i === 0 && (tourWork || !!tourResume),
    next = tourEl.querySelector('.tournext');
  next.textContent = s.close ? 'Close' : last ? 'Finish' : i === 0 && tourResume ? 'Start over' : 'Next';
  next.classList.toggle('primary', !cont);
  tourEl.querySelector('.tourcont').hidden = !cont;
  tourEl.querySelector('.tourcont').textContent = tourResume ? 'Continue tutorial' : 'Continue my work';
  tourEl.querySelector('.tourskip').hidden = last;
  tourTick();
}
/** each tick: has the step's task just been done (then tick it off, and move on if the step does), and where is its part */
function tourTick() {
  if (!tourEl) return;
  const s = TOUR[tourStep];
  if (typeof s.body === 'function') {
    // text with live numbers (the tuning, the chuffing range): refresh it when they change
    const b = tourText(s);
    if (b !== tourAt.body) tourEl.querySelector('.tourbody').innerHTML = tourAt.body = b;
  }
  if (s.done && (tourAt.ok || tourAt.was) && !s.done(tourAt)) {
    // undone: the step's task is open again
    tourAt.ok = tourAt.was = false;
    clearTimeout(tourAt.next);
  }
  tourEl.querySelector('.tourundo').disabled = !undo.length;
  if (s.done && !tourAt.was && !tourAt.ok && s.done(tourAt)) {
    tourAt.ok = true;
    if (s.pos) tourAt.moved = null; // what it sits beside has just appeared: back beside it, wherever it was dragged
    if (s.auto) {
      if (!s.delay) return tourNext(); // at once
      tourAt.next = setTimeout(tourNext, s.delay);
    }
  }
  // a step that asks for something has no Next until it is done (Skip still ends the tour): a step that moves on by
  // itself never shows it, one that waits (the 3-D view, the width) shows it once done. Its part pulses meanwhile,
  // unless that is the whole drawing.
  const waiting = !!s.done && !tourAt.was && !tourAt.ok && !(s.stuck && s.stuck());
  tourEl.querySelector('.tournext').hidden =
    waiting || (!!s.done && !!s.auto && !tourAt.was && !(s.stuck && s.stuck()));
  // Undo only beside Next, on the steps that draw (the baffle, the box): once it is drawn
  tourEl.querySelector('.tourundo').hidden = !(s.tint || s.undo) || tourEl.querySelector('.tournext').hidden;
  // a step can make a part pulse all along (through a class on the page, as that part is redrawn often)
  document.body.classList.remove(...[...document.body.classList].filter((c) => c.startsWith('tour-')));
  if (s.flash) document.body.classList.add(s.flash);
  const els = !waiting ? [] : s.pulse ? s.pulse() : [s.at && s.at()];
  tourPulse(...els.filter((el) => el !== $('vp2d')));
  const show = tourEl.querySelector('.tourshow');
  show.hidden = !(s.demo && (waiting || !s.done));
  show.disabled = tourDemoing;
  placeTour();
}
/** Ring the step's parts (nothing is dimmed) and put the pop-up on the step's side of its main part, moved or flipped to stay on screen and moved off the other parts. */
function placeTour() {
  const s = TOUR[tourStep],
    el = s.at && s.at(),
    want = typeof s.side === 'function' ? s.side() : s.side,
    vw = window.innerWidth,
    vh = window.innerHeight,
    pad = 6,
    gap = 12,
    m = 12;
  const rectOf = (e) => {
    const r = e && e.getClientRects().length ? e.getBoundingClientRect() : null;
    return r && r.width >= 1 && r.height >= 1 ? r : null;
  };
  let r = rectOf(el);
  if (r && !tourAt.scrolled && (r.top < 0 || r.bottom > vh)) {
    // scrolled out of sight in the side panel: bring it in, once per step (the next tick rings it there)
    tourAt.scrolled = true;
    el.scrollIntoView({ block: 'center' });
    r = el.getBoundingClientRect();
  }
  const boxOf = (q) => ({
    l: Math.max(0, q.left - pad),
    t: Math.max(0, q.top - pad),
    r: Math.min(vw, q.right + pad),
    b: Math.min(vh, q.bottom + pad),
  });
  const box = r ? boxOf(r) : { l: vw / 2, t: vh / 2, r: vw / 2, b: vh / 2 },
    others = r ? ((s.also && s.also()) || []).map(rectOf).filter(Boolean).map(boxOf) : [];
  const pop = tourEl.querySelector('.tourpop'),
    pw = pop.offsetWidth,
    ph = pop.offsetHeight;
  let x, y;
  // (once placed beside something, it stays there if that goes away, as when the board is undone)
  const at = s.pos && (s.pos(pw, ph) || tourAt.at);
  if (at) {
    tourAt.at = at;
    [x, y] = at;
  } else if (!r) {
    x = (vw - pw) / 2;
    y = (vh - ph) / 2;
  } else if (want === 'inside') {
    x = box.r - pw - m;
    y = box.t + m;
  } else {
    // the step's side first, then the opposite one, then whichever has the most room
    const room = { below: vh - box.b, above: box.t, right: vw - box.r, left: box.l },
      need = { below: ph + gap, above: ph + gap, right: pw + gap, left: pw + gap },
      opp = { below: 'above', above: 'below', right: 'left', left: 'right' };
    let side = [want, opp[want]].find((k) => room[k] >= need[k] + m);
    if (!side) side = Object.keys(room).sort((a, b) => room[b] - need[b] - (room[a] - need[a]))[0];
    const cx = (box.l + box.r) / 2;
    if (side === 'below' || side === 'above') {
      x = s.align === 'start' ? box.l : cx - pw / 2;
      y = side === 'below' ? box.b + gap : box.t - gap - ph;
    } else {
      x = side === 'right' ? box.r + gap : box.l - gap - pw;
      y = box.t; // its top level with the part's top
    }
  }
  const clampX = (v) => Math.max(m, Math.min(vw - pw - m, v));
  if (tourAt.moved) [x, y] = tourAt.moved; // dragged there by the user: it stays for this step
  x = clampX(x);
  y = Math.max(m, Math.min(vh - ph - m, y));
  // keep off the step's other parts (an open list): to their left, else their right
  for (const o of tourAt.moved ? [] : others) {
    if (x < o.r && x + pw > o.l && y < o.b && y + ph > o.t) {
      if (o.l - gap - pw >= m) x = o.l - gap - pw;
      else if (o.r + gap + pw <= vw - m) x = o.r + gap;
    }
  }
  pop.style.left = x + 'px';
  pop.style.top = y + 'px';
}
/** While the baffle is being drawn in step 3: the board's colour for its length L (mm). Red up to the driver's own size,
 *  natural wood from one driver size up (the size step 3 asks for), blended between; null at any other time. */
function tourDraftTint(L) {
  if (!tourEl || !TOUR[tourStep].tint || design.panels.length) return null;
  const spec = specOf(design.driverKey),
    n = spec ? nominal(spec) : 12,
    up = DRIVER_SIZES.find((v) => v > n + 0.01) || n + 3,
    u = Math.max(0, Math.min(1, (L / 25.4 - n) / (up - n)));
  const rgb = (h) => {
      const c = document.createElement('canvas').getContext('2d');
      c.fillStyle = h;
      const v = c.fillStyle; // the browser's #rrggbb
      return [1, 3, 5].map((i) => parseInt(v.slice(i, i + 2), 16));
    },
    a = rgb('#e5484d'),
    b = rgb(C.birch),
    m = a.map((v, i) => Math.round(v + (b[i] - v) * u));
  return `rgba(${m.join(',')},0.8)`;
}
// ---- Show me: a red cursor that does a step itself, through the app's own tools
let tourDemoing = false;
// a baffle one driver size up from the driver picked: 8" -> 10", 12" -> 15", 18" -> 21"
const DRIVER_SIZES = [3, 4, 5, 5.25, 6.5, 8, 10, 12, 15, 18, 21, 24, 27, 30];
const tourWait = (ms) => new Promise((r) => setTimeout(r, ms));
/** run f(u) for u from 0 to 1 over ms, eased in and out */
const tourTween = (ms, f) =>
  new Promise((res) => {
    const t0 = performance.now();
    const step = (t) => {
      const u = Math.min(1, (t - t0) / ms);
      f(u < 0.5 ? 2 * u * u : 1 - Math.pow(-2 * u + 2, 2) / 2);
      if (u < 1) requestAnimationFrame(step);
      else res();
    };
    requestAnimationFrame(step);
  });
/** the red cursor, at (x, y) on the page; made on first use, from the Show me button */
function tourCursor() {
  let c = tourEl && tourEl.querySelector('.tourcursor');
  if (!c && tourEl) {
    c = document.createElement('div');
    c.className = 'tourcursor';
    c.innerHTML =
      '<svg viewBox="0 0 24 24" width="26" height="26" aria-hidden="true"><path d="M3 2l15 9-6.5 1.6L15 20l-2.6 1.4-3.6-7.6L3 18z"/></svg>';
    tourEl.appendChild(c);
    const b = tourEl.querySelector('.tourshow').getBoundingClientRect();
    c.pos = [b.left + b.width / 2, b.top + b.height / 2];
  }
  return c;
}
const putCursor = (c, x, y) => {
  c.pos = [x, y];
  c.style.transform = `translate(${x}px, ${y}px)`;
};
async function moveCursor(x, y, ms = 650) {
  const c = tourCursor();
  if (!c) return;
  c.hidden = false;
  const [x0, y0] = c.pos;
  await tourTween(ms, (u) => putCursor(c, x0 + (x - x0) * u, y0 + (y - y0) * u));
}
async function clickCursor() {
  const c = tourCursor();
  if (!c) return;
  c.classList.add('down');
  await tourWait(160);
  c.classList.remove('down');
}
/** Show me in a drop-down: a page can't open a real one, so a look-alike of its list opens under it, the cursor
 *  moves down to the option, it lights up and is clicked, and the list closes. */
async function pickInDropdown(sel, value) {
  const r = sel.getBoundingClientRect(),
    d = document.createElement('div');
  d.className = 'tourdrop';
  d.innerHTML = [...sel.children]
    .map((o) =>
      o.tagName === 'OPTGROUP'
        ? `<div class="grp">${esc(o.label)}</div>` +
          [...o.children]
            .map((c) => `<div class="opt in" data-v="${esc(c.value)}">${esc(c.textContent)}</div>`)
            .join('')
        : `<div class="opt" data-v="${esc(o.value)}">${esc(o.textContent)}</div>`,
    )
    .join('');
  Object.assign(d.style, { left: r.left + 'px', top: r.bottom + 2 + 'px', minWidth: r.width + 'px' });
  tourEl.insertBefore(d, tourEl.querySelector('.tourcursor'));
  await tourWait(250);
  const o = d.querySelector(`[data-v="${CSS.escape(value)}"]`);
  if (o) {
    const q = o.getBoundingClientRect();
    await moveCursor(q.left + Math.min(40, q.width / 2), q.top + q.height / 2, 550);
    o.classList.add('hi');
    await clickCursor();
    await tourWait(150);
  }
  d.remove();
  // (the list gone, the cursor goes back up onto the drop-down, not left over whatever was under the option)
  if (o) await moveCursor(r.left + Math.min(60, r.width / 2), r.top + r.height / 2, 300);
}
/** Step 2's Show me: Brand → Eminence, "LAB" typed in the search, then the LAB 12 in the list, as a person would */
async function tourDemoDriver() {
  const target = (LIBMAP.get('PE:Eminence LAB 12') || LIB.find((d) => /LAB ?12$/i.test(d.k)) || {}).k;
  if (!target) return;
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2];
  };
  for (const [id, v] of [['drvBrand', 'eminence']]) {
    await moveCursor(...centre($(id)));
    if (!tourEl) return;
    await clickCursor();
    await pickInDropdown($(id), v);
    if (!tourEl) return;
    $(id).value = v; // (no change event: that would drop the driver list at once; it waits for the click)
    await tourWait(450);
  }
  // then into the search box, typing L, A, B over about a second: the list narrows as it goes
  const box = $('drvSearch');
  await moveCursor(...centre(box));
  if (!tourEl) return;
  await clickCursor();
  pickHi = 0;
  box.focus(); // the drivers drop down
  if ($('drvList').hidden) showPicker();
  let first = true;
  for (const ch of 'LAB') {
    await tourWait(first ? 500 : 330); // half a second to see the list, then typing
    first = false;
    box.value += ch;
    box.dispatchEvent(new Event('input'));
  }
  await tourWait(400);
  const i = pickRes.findIndex((d) => d.k === target),
    row = i >= 0 && $('drvList').querySelector(`[data-i="${i}"]`);
  if (!row) return;
  row.scrollIntoView({ block: 'nearest' });
  await moveCursor(...centre(row));
  if (!tourEl) return;
  await clickCursor();
  row.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, cancelable: true })); // the picker's own choose()
  await tourWait(500);
  const c = tourEl && tourEl.querySelector('.tourcursor');
  if (c) c.hidden = true;
}
/** 3D Navigation's Show me: the O in the 3-D view's corner opens its slider, the knob goes up (the faces nearest the
 *  camera cut away), then to the left (a ghosted band either side), and a double-click on O puts it all back */
async function tourDemoCut3d() {
  const v = VPS.find((q) => q.id === 'persp'),
    b = v && v.el.querySelector('.cut3d .slicebtn');
  if (!b || !v.v3) return;
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  await moveCursor(...centre(b));
  if (!tourEl) return;
  await clickCursor();
  if (!v.el.querySelector('.slicepop')) b.click();
  await tourWait(400);
  const sl = v.el.querySelector('.slicer');
  if (!sl) return;
  const r = sl.getBoundingClientRect(),
    at = (u) => [r.left + r.width / 2, r.bottom - u * r.height],
    cam = v.v3.cam,
    c = tourCursor();
  // up: the cut-away
  await moveCursor(...at(cam.cut || 0), 450);
  if (!tourEl) return;
  c.classList.add('down');
  await tourTween(1400, (u) => {
    cam.cut = 0.55 * u;
    sl.value = cam.cut;
    putCursor(c, ...at(cam.cut));
    cut3dSync(v);
    v.v3.render();
  });
  if (!tourEl) return;
  // to the left: the ghosted thickness
  const [x0, y0] = at(cam.cut);
  await tourTween(1100, (u) => {
    cam.cutW = 0.35 * u;
    putCursor(c, x0 - 0.35 * u * r.height, y0);
    cut3dSync(v);
    v.v3.render();
  });
  c.classList.remove('down');
  await tourWait(900);
  if (!tourEl) return;
  // a double-click on O: all solid again
  await moveCursor(...centre(b), 600);
  if (!tourEl) return;
  await clickCursor();
  await clickCursor();
  b.ondblclick();
  await tourWait(300);
  if (tourEl) c.hidden = true;
}
/** See it in 3-D's Show me: the cursor clicks the view's name, its menu opens, and Drawing + Perspective is picked */
async function tourDemo3d() {
  const centre = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + Math.min(r.width / 2, 60), r.top + r.height / 2];
  };
  const t = $('vpTitle2d');
  if (!t) return setLayout('split');
  await moveCursor(...centre(t));
  if (!tourEl) return;
  await clickCursor();
  t.click(); // (its own menu)
  await tourWait(450);
  const item = ctxEl && [...ctxEl.querySelectorAll('button')].find((b) => /Drawing \+ Perspective/.test(b.textContent));
  if (!item) return setLayout('split');
  await moveCursor(...centre(item), 550);
  if (!tourEl) return;
  item.classList.add('hi');
  await clickCursor();
  await tourWait(150);
  item.click();
  await tourWait(300);
  const c = tourEl && tourEl.querySelector('.tourcursor');
  if (c) c.hidden = true;
}
/** Mount the driver's Show me: the cursor drags the driver button onto the middle of the baffle */
async function tourDemoMount() {
  const b = baffle();
  if (!b || !specOf(design.driverKey)) return;
  const from = $('drvDrag').getBoundingClientRect(),
    x0 = from.left + from.width / 2,
    y0 = from.top + from.height / 2;
  await moveCursor(x0, y0, 750);
  if (!tourEl) return;
  const c = tourCursor(),
    cr = cv.getBoundingClientRect(),
    [sx, sy] = w2s((b.x1 + b.x2) / 2, (b.y1 + b.y2) / 2),
    x = cr.left + sx,
    y = cr.top + sy;
  await clickCursor();
  c.classList.add('down');
  const tag = driverTag();
  await tourTween(1200, (u) => {
    const px = x0 + (x - x0) * u,
      py = y0 + (y - y0) * u;
    putCursor(c, px, py);
    dragDriverTo(tag, px, py);
  });
  await tourWait(300);
  c.classList.remove('down');
  if (tourEl)
    dropDriver(tag, x, y); // the app's own drop
  else tag.remove();
  await tourWait(500);
  if (tourEl) c.hidden = true;
}
/** The pop-up can be dragged by any part of it that is neither text nor a button. */
function tourDraggable(pop) {
  const overText = (x, y) => {
    const walk = document.createTreeWalker(pop, NodeFilter.SHOW_TEXT),
      range = document.createRange();
    while (walk.nextNode()) {
      if (!walk.currentNode.textContent.trim()) continue;
      range.selectNodeContents(walk.currentNode);
      for (const r of range.getClientRects())
        if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
    return false;
  };
  const free = (e) => !e.target.closest('button') && !overText(e.clientX, e.clientY);
  let from = null;
  pop.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || !free(e)) return;
    e.preventDefault();
    const r = pop.getBoundingClientRect();
    from = [e.clientX - r.left, e.clientY - r.top];
    try {
      pop.setPointerCapture(e.pointerId);
    } catch (err) {}
    pop.style.cursor = 'grabbing';
  });
  pop.addEventListener('pointermove', (e) => {
    if (!from) {
      pop.style.cursor = e.target.closest('button') ? '' : free(e) ? 'grab' : 'text';
      return;
    }
    tourAt.moved = [e.clientX - from[0], e.clientY - from[1]];
    placeTour();
  });
  for (const type of ['pointerup', 'pointercancel'])
    pop.addEventListener(type, () => {
      from = null;
      pop.style.cursor = '';
    });
}
/** The screen point just right of the boards, level with their top, or null */
function besideBoards(panels) {
  if (!panels.length) return null;
  const cr = cv.getBoundingClientRect(),
    pts = panels.flatMap((p) => HG.panelQuad(p, design.t).map((q) => w2s(q.x, q.y)));
  return [cr.left + Math.max(...pts.map((q) => q[0])) + 40, cr.top + Math.min(...pts.map((q) => q[1]))];
}
/** The screen point just right of the mounted driver's drawing (flange to magnet), level with its top, or null */
function besideDriver() {
  const d = (design.drivers || [])[0];
  if (!d) return null;
  const dim = driverDims(d.key),
    cr = cv.getBoundingClientRect(),
    h = dim.outer / 2,
    pts = [
      [dim.flange, h],
      [dim.flange, -h],
      [-dim.depth, h],
      [-dim.depth, -h],
    ].map(([a, t]) => w2s(d.x + d.nx * a - d.ny * t, d.y + d.ny * a + d.nx * t));
  return [cr.left + Math.max(...pts.map((p) => p[0])) + 40, cr.top + Math.min(...pts.map((p) => p[1]))];
}
/** The flip step's Show me: the cursor drags the driver across its board, stepping through the eight mountings to
 *  one end, back to the other, and lets go on a front-facing flush mount (one undo step). */
async function tourDemoFlip() {
  const d = (design.drivers || [])[0];
  if (!d || isCD(specOf(d.key))) return;
  setTool('select');
  const cr = cv.getBoundingClientRect(),
    x0 = d.x,
    y0 = d.y,
    m0 = mountStepOf(d);
  if (!m0) return;
  const toScreen = (a) => {
    const [sx, sy] = w2s(x0 + m0.n.x * a, y0 + m0.n.y * a);
    return [cr.left + sx, cr.top + sy];
  };
  await moveCursor(...toScreen(0), 750);
  if (!tourEl) return;
  const c = tourCursor();
  sel = [{ t: 'driver', id: d.id }];
  commit();
  c.classList.add('down');
  const m = mountStepStart(d, x0, y0),
    step = 16 / view.k,
    dead = 4 / view.k,
    // the pull across the board that lands k steps from where the drag began
    pull = (k) => (k ? Math.sign(k) * (dead + (Math.abs(k) + 0.1) * step) : 0),
    i0 = m0.i,
    flush = i0 < 4 ? 2 : 5; // front flush, firing the way it does now
  let a = 0,
    at = i0;
  for (const to of [0, 7, flush]) {
    if (!tourEl) break;
    const a0 = a,
      a1 = pull(to - i0);
    let last = d.mountStyle + d.nx;
    await tourTween(Math.max(500, Math.abs(to - at) * 260), (u) => {
      a = a0 + (a1 - a0) * u;
      putCursor(c, ...toScreen(a));
      mountStepMove(d, m, x0 + m0.n.x * a, y0 + m0.n.y * a);
      if (d.mountStyle + d.nx !== last) {
        last = d.mountStyle + d.nx;
        flash(MOUNT_NAMES[d.mountStyle || 'front']);
        liveChanged();
      }
    });
    at = to;
    await tourWait(350);
  }
  c.classList.remove('down');
  changed();
  await tourWait(400);
  if (tourEl) c.hidden = true;
}
/** The baffle step's Show me: draw the baffle, from the end nearer the cursor, right of the middle of the drawing (the
 *  box goes behind it, to the left), as a person would: the board grows under the cursor with its length showing. */
async function tourDemoBaffle() {
  const spec = specOf(design.driverKey),
    n = spec ? nominal(spec) : 12,
    L = (DRIVER_SIZES.find((v) => v > n + 0.01) || n + 3) * 25.4; // mm
  if (toolNow() !== 'panel') pickTool('panel');
  let cr = cv.getBoundingClientRect();
  if (L * view.k > cr.height * 0.6) {
    // too close in to show the whole board: step back around the middle
    const [mx, my] = s2w(cr.width / 2, cr.height / 2);
    fitBox(mx - L, mx + L, my - L * 0.8, my + L * 0.8);
    draw();
  }
  const IN = 25.4,
    [wx, wy] = s2w(cr.width * (design.mirror ? 0.58 : 0.42), cr.height * 0.52), // room behind the driver for the box
    x = Math.round(wx / IN) * IN,
    y0 = Math.round((wy - L / 2) / IN) * IN,
    y1 = y0 + L,
    at = (y) => {
      const [sx, sy] = w2s(x, y);
      return [cr.left + sx, cr.top + sy];
    };
  // from whichever end is nearer the cursor, to the other
  const cur = tourCursor().pos,
    far = (v) => Math.hypot(at(v)[0] - cur[0], at(v)[1] - cur[1]),
    [ya, yb] = far(y1) <= far(y0) ? [y1, y0] : [y0, y1];
  await moveCursor(...at(ya), 750);
  if (!tourEl) return;
  const c = tourCursor(),
    first = snap(x, ya);
  snapInfo = first; // the grid-lock marker, as under the mouse
  draw();
  await tourWait(300);
  c.classList.add('down');
  draft = { kind: 'panel', fabric: false, x1: first.x, y1: first.y, x2: first.x, y2: first.y, down: true };
  await tourTween(1600, (u) => {
    const y = ya + (yb - ya) * u;
    putCursor(c, ...at(y));
    if (draft) {
      // the end locks to the grid exactly as it does under the mouse, so the board grows a step at a time
      const q = snap(x, y, { from: { x: draft.x1, y: draft.y1 } });
      draft.x2 = q.x;
      draft.y2 = q.y;
      snapInfo = q;
      draw();
    }
  });
  await tourWait(250);
  c.classList.remove('down');
  if (draft) {
    const end = snap(x, yb, { from: { x: first.x, y: first.y } });
    Object.assign(draft, { x1: first.x, y1: first.y, x2: end.x, y2: end.y }); // whatever the real mouse did meanwhile
    snapInfo = null;
    finishLine(); // the board, as if drawn by hand (it ticks the step off)
  }
  await tourWait(500);
  if (tourEl) c.hidden = true;
}
/** The port step's Show me: a new board drawn 2" below the box (its top face 2" under the box's underside, as wide as
 *  the box), then the back panel's foot brought straight down onto its top face (that end alone). The old bottom becomes a shelf; the 2" of air under it is the port. (y is up.) */
async function tourDemoShelf() {
  const b = baffle();
  if (!b) return;
  const IN = 25.4,
    T = (p) => p.t || design.t,
    upright = (p) => Math.abs(p.x2 - p.x1) < Math.abs(p.y2 - p.y1),
    mid = (p) => (p.x1 + p.x2) / 2,
    back = design.panels
      .filter((p) => upright(p) && p !== b && !p.arc)
      .sort((p, q) => Math.abs(mid(q) - mid(b)) - Math.abs(mid(p) - mid(b)))[0],
    bottom = design.panels
      .filter((p) => !upright(p) && !p.arc)
      .sort((p, q) => (p.y1 + p.y2) / 2 - (q.y1 + q.y2) / 2)[0];
  if (!back || !bottom) return;
  const dir = Math.sign(mid(back) - mid(b)) || 1, // from the baffle toward the back
    under = (bottom.y1 + bottom.y2) / 2 - T(bottom) / 2, // the box's underside
    y = under - 2 * IN - design.t / 2, // the new board's centre-line: its top face 2" lower
    outx = design.panels.filter((p) => !p.arc).flatMap((p) => HG.panelOutline(p, design.t).map((v) => v.x)),
    xa = dir > 0 ? Math.min(...outx) : Math.max(...outx), // the box's outside faces, front and back (flush with them)
    xz = dir > 0 ? Math.max(...outx) : Math.min(...outx);
  // step back a little first: the whole box and the room under it, where the new board goes, in view
  const outy = design.panels.filter((p) => !p.arc).flatMap((p) => HG.panelOutline(p, design.t).map((v) => v.y));
  await tourZoom(() => fitBox(Math.min(...outx), Math.max(...outx), y - 4 * IN, Math.max(...outy)));
  if (!tourEl) return;
  const cr = cv.getBoundingClientRect(),
    at = (x, yy) => {
      const [sx, sy] = w2s(x, yy);
      return [cr.left + sx, cr.top + sy];
    };
  // 1. the new board, under the box
  const had = new Set(design.panels.map((p) => p.id));
  if (toolNow() !== 'panel') pickTool('panel');
  await moveCursor(...at(xa, y), 750);
  if (!tourEl) return;
  const c = tourCursor(),
    first = { x: xa, y }; // (exactly on the face: not on the grid)
  snapInfo = first;
  draw();
  await tourWait(300);
  c.classList.add('down');
  draft = { kind: 'panel', fabric: false, x1: first.x, y1: first.y, x2: first.x, y2: first.y, down: true };
  await tourTween(1400, (u) => {
    const x = xa + (xz - xa) * u;
    putCursor(c, ...at(x, y));
    if (draft) {
      const q = snap(x, y, { from: { x: draft.x1, y: draft.y1 } });
      draft.x2 = q.x;
      draft.y2 = q.y;
      snapInfo = q;
      draw();
    }
  });
  await tourWait(250);
  c.classList.remove('down');
  if (draft) {
    Object.assign(draft, { x1: xa, y1: y, x2: xz, y2: y });
    snapInfo = null;
    finishLine(); // the board, as if drawn by hand
  }
  await tourWait(500);
  if (!tourEl) return;
  // 2. the back panel's foot, Shift-dragged straight down onto the new board's top face (that end alone: the old
  // bottom stays where it is). Moved by its coordinates, so it stays exactly upright, landing on the board's top.
  pickTool('select');
  const bk = design.panels.find((p) => p.id === back.id);
  if (!bk) return;
  // (the new board's top face as it now is: a board drawn under the box lifts the whole cabinet back onto the floor)
  const nb = design.panels.find((p) => !had.has(p.id) && !p.arc),
    footEnd = bk.y1 < bk.y2 ? 1 : 2,
    fx = footEnd === 1 ? bk.x1 : bk.x2,
    fy = Math.min(bk.y1, bk.y2),
    top = nb ? (nb.y1 + nb.y2) / 2 + T(nb) / 2 : y + design.t / 2;
  sel = [{ t: 'panel', id: bk.id }];
  await moveCursor(...at(fx, fy), 700);
  if (!tourEl) return;
  hover = { t: 'pend', id: bk.id, end: footEnd, zone: 'end' }; // its end's ring shows under the cursor
  draw();
  await tourWait(400);
  c.classList.add('down');
  commit();
  await tourTween(1200, (u) => {
    const yy = fy + (top - fy) * u;
    putCursor(c, ...at(fx, yy));
    if (footEnd === 1) [bk.x1, bk.y1] = [fx, yy];
    else [bk.x2, bk.y2] = [fx, yy];
    liveChanged();
  });
  if (footEnd === 1) [bk.x1, bk.y1] = [fx, top];
  else [bk.x2, bk.y2] = [fx, top];
  await tourWait(250);
  c.classList.remove('down');
  hover = null;
  changed();
  await tourWait(500);
  if (tourEl) c.hidden = true;
}
/** the ported box's corner where the back meets the new bottom (the lowest level board): {j, back, bottom}, or null */
function portJoint() {
  const b = baffle();
  if (!b) return null;
  const upright = (p) => Math.abs(p.x2 - p.x1) < Math.abs(p.y2 - p.y1),
    mid = (p) => (p.x1 + p.x2) / 2,
    back = design.panels
      .filter((p) => upright(p) && p !== b && !p.arc)
      .sort((p, q) => Math.abs(mid(q) - mid(b)) - Math.abs(mid(p) - mid(b)))[0],
    bottom = design.panels
      .filter((p) => !upright(p) && !p.arc)
      .sort((p, q) => (p.y1 + p.y2) / 2 - (q.y1 + q.y2) / 2)[0];
  if (!back || !bottom) return null;
  // (their corner; or, the back run on past the bottom, the T where they meet)
  const both = (q) => (q.a.id === back.id && q.b.id === bottom.id) || (q.a.id === bottom.id && q.b.id === back.id),
    J = HG.computeJoints(design),
    j = J.find((q) => !q.tee && both(q)) || J.find((q) => q.tee && both(q));
  return j ? { j, back, bottom } : null;
}
/** The joint step's Show me: a right-click on the back and new bottom's corner opens its joint menu, the cursor goes
 *  down to Rabbet in Bottom and clicks it */
async function tourDemoJoint() {
  const pj = portJoint();
  if (!pj) return;
  const cr = cv.getBoundingClientRect(),
    [sx, sy] = w2s(pj.j.x, pj.j.y);
  await moveCursor(cr.left + sx, cr.top + sy, 750);
  if (!tourEl) return;
  await clickCursor();
  closeCtx();
  if (!openJointMenu(sx, sy) || !ctxEl) return;
  await tourWait(450);
  const btn = ctxEl.querySelector(pj.j.tee ? '[data-v="dado"]' : `[data-v="rabbet:${pj.bottom.id}"]`);
  if (!btn || !tourEl) return closeCtx();
  const q = btn.getBoundingClientRect();
  await moveCursor(q.left + Math.min(60, q.width / 2), q.top + q.height / 2, 550);
  if (!tourEl) return closeCtx();
  btn.classList.add('hi');
  await clickCursor();
  btn.click(); // the menu's own: the joint set, the menu closed
  await tourWait(500);
  const c = tourEl && tourEl.querySelector('.tourcursor');
  if (c) c.hidden = true;
}
/** The Shift step's Show me: the bottom board selected, then (Shift shown on the cursor) its back end dragged in
 *  until a 2" gap is left between it and the back wall's inside face: that end alone, the back wall stays put. (y up) */
async function tourDemoGap() {
  const b = baffle();
  if (!b) return;
  const IN = 25.4,
    T = (p) => p.t || design.t,
    upright = (p) => Math.abs(p.x2 - p.x1) < Math.abs(p.y2 - p.y1),
    mid = (p) => (p.x1 + p.x2) / 2,
    back = design.panels
      .filter((p) => upright(p) && p !== b && !p.arc)
      .sort((p, q) => Math.abs(mid(q) - mid(b)) - Math.abs(mid(p) - mid(b)))[0],
    bottom = design.panels
      .filter((p) => !upright(p) && !p.arc)
      .sort((p, q) => (p.y1 + p.y2) / 2 - (q.y1 + q.y2) / 2)[0];
  if (!back || !bottom) return;
  // the 3-D view off first (its button in the toolbar), so the drawing has the whole window
  if (layoutNow() !== '2d') {
    const v = document.querySelector('#tools [data-act=v3d]');
    if (v) {
      const r = v.getBoundingClientRect();
      await moveCursor(r.left + r.width / 2, r.top + r.height / 2, 700);
      if (!tourEl) return;
      await clickCursor();
      v.click();
    } else setLayout('2d');
    await tourWait(450);
    if (!tourEl) return;
  }
  const dir = Math.sign(mid(back) - mid(b)) || 1, // from the baffle toward the back
    e = dir * (bottom.x2 - bottom.x1) > 0 ? 2 : 1, // the bottom's end on the back's side
    ex = bottom['x' + e],
    ey = bottom['y' + e],
    tx = mid(back) - (dir * T(back)) / 2 - dir * 2 * IN; // 2" short of the back wall's inside face
  if (toolNow() !== 'select') pickTool('select');
  const cr = cv.getBoundingClientRect(),
    at = (x, y) => {
      const [sx, sy] = w2s(x, y);
      return [cr.left + sx, cr.top + sy];
    };
  // 1. a click on the bottom board, near the middle: it is selected, its ends get their handles
  await moveCursor(...at((bottom.x1 + bottom.x2) / 2, (bottom.y1 + bottom.y2) / 2), 700);
  if (!tourEl) return;
  const c = tourCursor();
  await clickCursor();
  sel = [{ t: 'panel', id: bottom.id }];
  refreshSide();
  draw();
  await tourWait(400);
  // 2. Shift held: its back end dragged in, by itself
  await moveCursor(...at(ex, ey), 600);
  if (!tourEl) return;
  c.dataset.key = 'Shift';
  hover = { t: 'pend', id: bottom.id, end: e, zone: 'end' };
  draw();
  await tourWait(500);
  c.classList.add('down');
  commit();
  const p = design.panels.find((q) => q.id === bottom.id);
  await tourTween(1200, (u) => {
    const x = ex + (tx - ex) * u;
    putCursor(c, ...at(x, ey));
    if (p) p['x' + e] = x;
    liveChanged();
  });
  if (p) p['x' + e] = tx;
  await tourWait(250);
  c.classList.remove('down');
  delete c.dataset.key;
  hover = null;
  changed();
  await tourWait(500);
  if (tourEl) c.hidden = true;
}
/** The DSP step's Show me: the View menu opened, then its DSP item clicked */
async function tourDemoOpenDsp() {
  const b = $('btnView');
  if (!b) return;
  const mid = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  await moveCursor(...mid(b), 700);
  if (!tourEl) return;
  await clickCursor();
  if ($('viewMenu').hidden) b.click();
  await tourWait(400);
  const it = document.querySelector('#viewMenu [data-panel="showDsp"]');
  if (!it) return;
  await moveCursor(...mid(it), 600);
  if (!tourEl) return;
  await clickCursor();
  if (!UI.showDsp) it.click();
  await tourWait(400);
  const c = tourCursor();
  if (c) c.hidden = true;
}
/** The high-pass step's Show me: HPF ticked */
async function tourDemoHpf() {
  const mid = (el) => {
    const r = el.getBoundingClientRect();
    return [r.left + r.width / 2, r.top + r.height / 2];
  };
  const card = dspCard('hp');
  if (!card) return;
  const cb = card.querySelector('input[data-f="on"]');
  await moveCursor(...mid(cb), 700);
  if (!tourEl) return;
  await clickCursor();
  if (!cb.checked) cb.click();
  await tourWait(400);
  const c = tourCursor();
  if (c) c.hidden = true;
}
/** The port's two ends and, at each, the board corners that edge its opening (the ones the simulation counts for its
 *  edge rounding: portEdge in 06-simulation.js): [{ mouth, q (the opening's middle), h (its height), corners: [{ p, i }] }],
 *  the mouth first */
function portOpenCorners() {
  const P = A && (A.paths || []).find((q) => q.endInfo && q.ends && q.ends.some((e) => e.kind === 'open'));
  if (!P) return [];
  // each end's opening: its middle, and the two points where its walls end (the throat's are often not measured: then
  // the corners within half the port's height, as the mouth gives it, of its middle)
  const ends = P.endInfo.map((e, k) => {
    if (!e || e.closed) return null;
    const q = e.at || e.smp;
    if (!q || !isFinite(q.x)) return null;
    const measured = isFinite(q.dL0) && isFinite(q.dR0);
    return {
      mouth: !!(P.ends[k] && P.ends[k].kind === 'open'),
      q,
      h: measured ? q.dL0 + q.dR0 : null,
      sides: measured
        ? [
            { x: q.x + q.nx * q.dL0, y: q.y + q.ny * q.dL0 },
            { x: q.x - q.nx * q.dR0, y: q.y - q.ny * q.dR0 },
          ]
        : null,
    };
  });
  const hKnown = (ends.find((e) => e && e.h) || {}).h || 4 * design.t;
  const out = [];
  for (const end of ends) {
    if (!end) continue;
    const corners = [],
      seen = [];
    for (const p of design.panels) {
      if (p.arc) continue;
      const quad = HG.panelQuad(p, design.t),
        reach = 0.75 * (p.t || design.t) + 4;
      quad.forEach((c, i) => {
        const near = end.sides
          ? end.sides.some((s) => hyp(c.x - s.x, c.y - s.y) < reach)
          : hyp(c.x - end.q.x, c.y - end.q.y) < hKnown / 2 + reach;
        if (!near || seen.some((v) => hyp(v.x - c.x, v.y - c.y) < 1)) return;
        seen.push(c);
        corners.push({ p, i });
      });
    }
    out.push({ mouth: end.mouth, q: end.q, h: end.h || hKnown, corners });
  }
  return out.sort((a, b) => b.mouth - a.mouth); // (the mouth first)
}
/** the drawing's view, eased from where it is to where `set` would put it (fitBox, fit …) */
async function tourZoom(set, ms = 800) {
  const a = { k: view.k, tx: view.tx, ty: view.ty, auto: view.auto };
  set();
  const b = { k: view.k, tx: view.tx, ty: view.ty, auto: view.auto };
  Object.assign(view, a);
  await tourTween(ms, (u) => {
    view.k = a.k * Math.pow(b.k / a.k, u);
    view.tx = a.tx + (b.tx - a.tx) * u;
    view.ty = a.ty + (b.ty - a.ty) * u;
    draw();
  });
  Object.assign(view, b);
  draw();
}
/** The port-edges step's Show me: zoom in on the mouth, round over each board corner at its opening by dragging it
 *  into the board (a full round, the board's thickness), zoom out; then the same at the throat (a bullnose there). Through the app's own
 *  pointer handling, as a hand would do it. */
async function tourDemoPortEdges() {
  const ends = portOpenCorners();
  if (!ends.length) return void flash('No port to round yet.');
  if (toolNow() !== 'select') pickTool('select');
  sel = [];
  const send = (type, [px, py]) =>
    cv.dispatchEvent(
      new PointerEvent(type, {
        clientX: px,
        clientY: py,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        bubbles: true,
      }),
    );
  for (const end of ends) {
    const r = Math.max(end.h, 3 * design.t);
    await tourZoom(() => fitBox(end.q.x - r, end.q.x + r, end.q.y - r, end.q.y + r));
    if (!tourEl) return;
    // at the throat the port wall's end is rounded on both corners, a half-thickness round on each (a bullnose: its
    // back, facing the box, as well as its face to the port); at the mouth each corner gets one full round-over
    const PAIR = { 0: 3, 3: 0, 1: 2, 2: 1 }, // a board end's two corners
      todo = [];
    const cb = cabBounds(),
      inside = (v) => !cb || (v.x > cb.x0 + 1 && v.x < cb.x1 - 1 && v.y > cb.y0 + 1 && v.y < cb.y1 - 1);
    for (const { p, i } of end.corners) {
      if (todo.some((o) => o.p === p && o.i === i)) continue;
      const listed = end.corners.some((o) => o.p === p && o.i === PAIR[i]),
        // a board end at the throat inside the box: both its corners rounded, a half-thickness round each (a bullnose)
        both = !end.mouth && (listed || inside(HG.panelQuad(p, design.t)[PAIR[i]]));
      todo.push({ p, i, half: both });
      if (both && !todo.some((o) => o.p === p && o.i === PAIR[i])) todo.push({ p, i: PAIR[i], half: true });
    }
    for (const { p, i, half } of todo) {
      const F = HG.cornerFrame(p, design.t, i);
      if (F.blocked || F.mitre) continue;
      const cr = cv.getBoundingClientRect(),
        S = (x, y) => {
          const [sx, sy] = w2s(x, y);
          return [cr.left + sx, cr.top + sy];
        },
        from = S(F.c.x, F.c.y),
        bc = boardCornerAt(from[0] - cr.left, from[1] - cr.top);
      if (!bc || bc.p.id !== p.id || bc.i !== i) continue; // (covered, or not a corner that can be rounded)
      const mm = Math.floor(half ? F.T / 2 : F.T),
        to = S(F.c.x + F.ey[0] * mm, F.c.y + F.ey[1] * mm);
      await moveCursor(...from, 600);
      if (!tourEl) return;
      const c = tourCursor();
      send('pointermove', from); // the corner lights up under the cursor
      await tourWait(350);
      c.classList.add('down');
      send('pointerdown', from);
      await tourTween(900, (u) => {
        const pt = [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u];
        putCursor(c, ...pt);
        send('pointermove', pt);
      });
      await tourWait(200);
      c.classList.remove('down');
      send('pointerup', to);
      await tourWait(450);
    }
    await tourZoom(() => fit());
    if (!tourEl) return;
    await tourWait(500);
  }
  const c = tourCursor();
  if (c) c.hidden = true;
}
/** The box step's Show me: press on the baffle near its top end (clear of the driver) and drag straight back on
 *  the magnet side, through the app's own pointer handling */
async function tourDemoBoxOn() {
  const b = baffle(),
    d = design.drivers[0];
  if (!b) return;
  if (toolNow() !== 'box') pickTool('box');
  const L = hyp(b.x2 - b.x1, b.y2 - b.y1) || 1,
    ux = (b.x2 - b.x1) / L,
    uy = (b.y2 - b.y1) / L,
    D = 18 * 25.4 + (b.t || design.t) / 2 + design.t, // 18" inside: from the baffle's centre-line, past its back face and the back board
    back = d ? [-d.nx, -d.ny] : [design.mirror ? -1 : 1, 0], // away from the way the driver fires
    p0 = [b.x1 + ux * 25.4, b.y1 + uy * 25.4];
  let cr = cv.getBoundingClientRect();
  const at = ([x, y]) => {
      const [sx, sy] = w2s(x, y);
      return [cr.left + sx, cr.top + sy];
    },
    from = at(p0),
    to = at([p0[0] + back[0] * D, p0[1] + back[1] * D]),
    send = (type, [px, py]) =>
      cv.dispatchEvent(
        new PointerEvent(type, {
          clientX: px,
          clientY: py,
          button: 0,
          buttons: type === 'pointerup' ? 0 : 1,
          bubbles: true,
        }),
      );
  await moveCursor(...from, 750);
  if (!tourEl) return;
  const c = tourCursor();
  send('pointermove', from); // the baffle lights up under the cursor
  await tourWait(400);
  c.classList.add('down');
  send('pointerdown', from);
  await tourTween(1500, (u) => {
    const p = [from[0] + (to[0] - from[0]) * u, from[1] + (to[1] - from[1]) * u];
    putCursor(c, ...p);
    send('pointermove', p);
  });
  await tourWait(250);
  c.classList.remove('down');
  send('pointerup', to);
  await tourWait(500);
  if (tourEl) c.hidden = true;
}
// look again right after anything the user does, so a finished step moves on without waiting for the next tick
for (const type of ['click', 'mousedown', 'pointerup', 'keyup', 'change'])
  document.addEventListener(type, () => tourEl && setTimeout(tourTick, 0), true);
$('helpTour').onclick = () => startTour();
renderMine();
setTimeout(startTour, 400); // the welcome every time the app opens (its Next opens the Tutorial)
