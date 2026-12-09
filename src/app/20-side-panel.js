// src/app/20-side-panel.js: The side panel splitter, mirror, view and snap settings.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- side panel width (drag the splitter)
const mainEl = document.querySelector('.main'),
  splitter = $('splitter');
const SIDE_DEFAULT = 804; // the side panel's width each time the app opens (narrower windows clamp it)
function setSideWidth(px, save) {
  const total = mainEl.getBoundingClientRect().width;
  const w = Math.round(clamp(px, 300, Math.max(320, total - 51 - 8 - 420))); // the drawing + 3-D view keep at least 420 px
  mainEl.style.setProperty('--side-w', w + 'px');
  if (splitter) splitter.setAttribute('aria-valuenow', String(w));
  if (save) LS.set('shl.sideW', String(w));
  return w;
}
if (splitter) {
  // it opens at SIDE_DEFAULT px, whatever it was dragged to last time (dragging it still works meanwhile)
  setSideWidth(SIDE_DEFAULT, false);
  let sd = null;
  splitter.addEventListener('pointerdown', (e) => {
    try {
      splitter.setPointerCapture(e.pointerId);
    } catch (err) {}
    sd = { x: e.clientX, w: $('insp').closest('.side').getBoundingClientRect().width };
    splitter.classList.add('drag');
    e.preventDefault();
  });
  splitter.addEventListener('pointermove', (e) => {
    if (sd) setSideWidth(sd.w - (e.clientX - sd.x), false);
  });
  const end = () => {
    if (!sd) return;
    sd = null;
    splitter.classList.remove('drag');
    setSideWidth(parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')), true);
  };
  splitter.addEventListener('pointerup', end);
  splitter.addEventListener('pointercancel', end);
  splitter.addEventListener('dblclick', () => setSideWidth(SIDE_DEFAULT, true));
  splitter.addEventListener('keydown', (e) => {
    const cur = parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')) || SIDE_DEFAULT,
      st = e.shiftKey ? 80 : 20;
    if (e.key === 'ArrowLeft') {
      setSideWidth(cur + st, true);
      e.preventDefault();
    }
    if (e.key === 'ArrowRight') {
      setSideWidth(cur - st, true);
      e.preventDefault();
    }
  });
  window.addEventListener('resize', () =>
    setSideWidth(parseFloat(getComputedStyle(mainEl).getPropertyValue('--side-w')) || SIDE_DEFAULT, false),
  );
}

function setMirror(want) {
  if (!!design.mirror === !!want) return;
  const cx = view.w / 2,
    [wx] = s2w(cx, 0); // keep the same spot in the middle of the screen
  design.mirror = !!want;
  view.tx = cx - MX() * wx * view.k;
  regionImg = null;
  renderViewSide();
  draw();
  LS.set('shl.design', JSON.stringify(design));
}
function renderViewSide() {
  const el = $('viewSeg');
  if (!el) return;
  // Classic names the cabinet's own side; Rhino names the view by where the viewer stands, so the same drawing
  // (mouth on the left) is the cabinet's left side and Rhino's Right view.
  const opts = RH()
    ? [
        ['left', 'Right', "Rhino's Right view (the cabinet's mouth is on the left)"],
        ['right', 'Left', "Rhino's Left view"],
      ]
    : [
        ['left', 'Left', 'Look at the cabinet from its left side'],
        ['right', 'Right', 'Look at the cabinet from its right side'],
      ];
  el.innerHTML = opts
    .map(
      ([k, v, tip]) =>
        `<button class="${(design.mirror ? 'right' : 'left') === k ? 'on' : ''}" data-side="${k}" title="${tip}">${v}</button>`,
    )
    .join('');
  el.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        setMirror(b.dataset.side === 'right');
        if (flatView()) setView2d(''); // back to the side view
      }),
  );
  markVps();
}
function renderSnap() {
  const el = $('snapSeg'),
    ck = $('snapChk');
  ck.checked = !!UI.gsnap; // Snap off: drags and drawn points go where the pointer is (the same switch as Grid Snap, F9)
  ck.onchange = () => UI.gsnap !== ck.checked && toggleAid('gsnap');
  el.innerHTML = Object.entries(SNAPS)
    .map(
      ([k, v]) =>
        `<button class="${design.snap === k ? 'on' : ''}" data-snap="${k}" title="Snap and round to ${v.label}">${v.label}</button>`,
    )
    .join('');
  el.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        design.snap = b.dataset.snap;
        renderSnap();
        draw();
        refreshSide();
        LS.set('shl.design', JSON.stringify(design));
      }),
  );
}
