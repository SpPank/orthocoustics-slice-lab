// src/app/28-number-drag.js: TouchDesigner-style number dragging (scrub a number field, the value ladder).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- TouchDesigner-style number dragging
// Every number box: drag left/right on it to slide the value (Shift = 10x finer, Ctrl = 10x coarser); a plain click
// still types. Middle-button (or Alt + left) drag opens the value ladder: move up/down to pick the step
// (1000 … 0.001), then left/right to change the value by that step. Values apply live, like typing them.
const LADDER = [1000, 100, 10, 1, 0.1, 0.01, 0.001];
/** the ladder's steps: lengths in the grid's unit get only the sensible ones (inches: a foot down to 1/100; mm: a metre down to 1) */
const ladderFor = (el) =>
  el.dataset.int
    ? [1] // (a count: one at a time)
    : isFtIn(el)
      ? isIn()
        ? [304.8, 25.4] // (mm: a foot, an inch; the box keeps to whole inches)
        : [1000, 100, 10] // (mm: a metre, 0.1, 0.01 m; the box keeps to centimetres)
      : el.dataset.deg
        ? appMode() !== 'cabinet'
          ? [1, 0.1]
          : [15, 10, 5, 1]
        : el.dataset.len
          ? unit() === 'in'
            ? [12, 1, 0.1, 0.01]
            : unit() === 'mm'
              ? [1000, 100, 10, 1]
              : [100, 10, 1, 0.1]
          : LADDER;
const isNumField = (el) =>
  !!(
    el &&
    el.tagName === 'INPUT' &&
    el.type === 'text' &&
    !el.disabled &&
    !el.readOnly &&
    el.id !== 'drvSearch' &&
    /^\s*[-+]?(\d+\.?\d*|\.\d+)\s*$/.test(el.value)
  );
/** a distance shown in ft'in" (imperial) or metres (metric): typed, or moved with the middle button an inch or a
 *  centimetre at a time */
const isFtIn = (el) =>
  !!(
    el &&
    el.tagName === 'INPUT' &&
    el.type === 'text' &&
    !el.disabled &&
    !el.readOnly &&
    (el.dataset.ftin || /^\s*-?\d+'\d+(\.\d+)?"?\s*$/.test(el.value))
  );
const decOf = (st) => Math.max(0, Math.ceil(-Math.log10(st) - 1e-9));
let ladderEl = null;
/** the panel may rebuild while a value is dragged: keep following the box that now shows this parameter */
function scrubEl() {
  const sc = scrub;
  if (sc.el.isConnected) return sc.el;
  const n = sc.id ? document.getElementById(sc.id) : document.querySelectorAll('input[type=text]')[sc.idx];
  if (n && n.tagName === 'INPUT') {
    sc.el = n;
    n.classList.add('scrubbable');
  }
  return sc.el;
}
function scrubApply(v) {
  const sc = scrub;
  if (!sc) return;
  scrubEl();
  const d = Math.min(6, Math.max(sc.dec, decOf(sc.step))),
    mn = parseFloat(sc.el.dataset.min); // (a field with a floor: dragged down, it stops there)
  if (isFinite(mn) && v < mn) v = mn;
  const mx = parseFloat(sc.el.dataset.max); // (and a ceiling)
  if (isFinite(mx) && v > mx) v = mx;
  if (sc.el.dataset.int) v = Math.round(v); // (a count: whole numbers)
  sc.v = v;
  sc.el.value = sc.fmt ? sc.fmt(v) : String(+v.toFixed(d));
  if (sc.raf) return; // one change per frame: the panel re-solves once per frame at most
  sc.raf = requestAnimationFrame(() => {
    if (!scrub) return;
    scrub.raf = 0;
    scrubFire();
  });
}
function scrubFire() {
  const el = scrubEl();
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
  scrub.fired = el.value;
}
const el2deg = (el) => !!(el && el.dataset.deg);
function ladderShow(sc, x, y) {
  ladderEl = document.createElement('div');
  ladderEl.className = 'ladder';
  ladderEl.innerHTML = sc.lad
    .map(
      (st, i) =>
        `<div class="lrow ${i === sc.row ? 'on' : ''}">${
          sc.fmt
            ? isIn()
              ? { 304.8: 'ft', 25.4: 'in' }[st]
              : { 1000: 'm', 100: '0.1', 10: '0.01' }[st]
            : el2deg(sc.el)
              ? st + '°'
              : st >= 1
                ? st
                : st.toFixed(decOf(st))
        }${sc.el.dataset.len && unit() === 'in' && st === 12 ? ' (1 ft)' : ''}</div>`,
    )
    .join(''); // (the steps only: the value shows in its own box)
  document.body.appendChild(ladderEl);
  const rowH = 22;
  ladderEl.style.left = x - 34 + 'px';
  ladderEl.style.top = y - rowH * sc.row - rowH / 2 + 'px';
}
function ladderRow(i) {
  if (!ladderEl) return;
  ladderEl.querySelectorAll('.lrow').forEach((r, k) => r.classList.toggle('on', k === i));
}
document.addEventListener(
  'pointerover',
  (e) => {
    if (isNumField(e.target)) e.target.classList.add('scrubbable');
  },
  true,
);
/** open the ladder for a drag in progress (middle button, Alt + left, or a still left-button hold of a second) */
function ladderOpen(sc, x, y) {
  const lad = sc.lad,
    step = sc.step;
  sc.row = Math.max(
    0,
    lad.indexOf(
      lad.reduce((a, q) => (Math.abs(Math.log10(q / step)) < Math.abs(Math.log10(a / step)) ? q : a), lad[0]),
    ),
  );
  sc.ladder = true;
  sc.step = lad[sc.row];
  sc.row0 = sc.row;
  sc.y0 = y;
  sc.xp = x;
  sc.locked = false;
  ladderShow(sc, x, y);
}
document.addEventListener(
  'pointerdown',
  (e) => {
    const el = e.target;
    const ftin = isFtIn(el);
    if (!isNumField(el) && !(e.button === 1 && ftin)) return;
    // the middle button on a distance or an angle: an inch (or a centimetre), or a degree, at a time; on anything else
    // (and Alt + left anywhere) the value ladder
    // the middle button (or Alt + left): the value ladder; on a distance or an angle it starts on an inch (a
    // centimetre) or a degree, so a straight sideways drag moves it by that
    const fixed =
      (e.button === 1 || (e.button === 0 && e.altKey)) &&
      (ftin || !!el.dataset.len || !!el.dataset.deg || !!el.dataset.int);
    if (ftin && !isFinite(parseRoomLen(el.value))) return;
    const ladder = e.button === 1 || (e.button === 0 && e.altKey);
    if (!ladder && (e.button !== 0 || document.activeElement === el)) return; // a focused box: click to place the caret, as usual
    e.preventDefault();
    e.stopPropagation();
    const v0 = ftin ? parseRoomLen(el.value) : parseFloat(el.value),
      dec = ftin ? 0 : ((el.value.split('.')[1] || '').match(/\d*/) || [''])[0].length;
    const whole = el.id === 'dN' || el.id === 'cabCopies'; // counts stay whole numbers
    const step = fixed
      ? el.dataset.int
        ? 1
        : el.dataset.deg
          ? 1
          : ftin
            ? isIn()
              ? 25.4
              : 10 // (mm: the value is ft'in" or metres)
            : unit() === 'in'
              ? 1
              : unit() === 'cm'
                ? 1
                : 10
      : +el.dataset.step
        ? +el.dataset.step // (a field with its own step: a cabinet's place moves an inch at a time)
        : dec > 0
          ? Math.pow(10, -dec)
          : !whole && Math.abs(v0) < 10 && !el.dataset.deg
            ? 0.1
            : 1; // small whole numbers (Q 3, 0 dB) still slide finely
    scrub = {
      lad: ladderFor(el),
      fmt: ftin ? (v) => roomLen(v, 2) : null, // (ft'in" or metres, from mm)
      el,
      id: el.id,
      idx: [...document.querySelectorAll('input[type=text]')].indexOf(el),
      x0: e.clientX,
      y0: e.clientY,
      v0,
      v: v0,
      dec,
      step,
      ladder: false,
      row: 0,
      vb: v0,
      acc: 0,
      moved: false,
      committed: false,
      raf: 0,
    };
    try {
      el.setPointerCapture(e.pointerId);
    } catch (err) {}
    document.documentElement.classList.add('scrubbing'); // (a left-right arrow while a value is dragged)
    if (ladder) ladderOpen(scrub, e.clientX, e.clientY);
    else {
      const sc = scrub;
      sc.hold = setTimeout(() => {
        if (scrub === sc && !sc.moved) ladderOpen(sc, sc.x0, sc.y0);
      }, 1000);
    } // no middle button: hold still for a second
  },
  true,
);
document.addEventListener(
  'pointermove',
  (e) => {
    const sc = scrub;
    if (!sc) return;
    if (sc.ladder) {
      e.preventDefault();
      if (!sc.locked) {
        // picking the step: up / down chooses the row
        const cur = Math.max(0, Math.min(sc.lad.length - 1, sc.row0 + Math.round((e.clientY - sc.y0) / 22)));
        if (cur !== sc.row) {
          sc.row = cur;
          sc.step = sc.lad[cur];
          ladderRow(cur);
        }
        if (Math.abs(e.clientX - sc.xp) < 6) return;
        // sideways: the step holds, the ladder goes, and the pointer stays put until the button is released
        sc.locked = true;
        sc.vb = sc.v;
        sc.acc = e.clientX - sc.xp;
        if (ladderEl) {
          ladderEl.remove();
          ladderEl = null;
        }
        // (no pointer lock: the left-right arrow stays in sight)
      } else sc.acc += e.movementX || 0;
      const n = Math.round(sc.acc / 8);
      if (n || sc.moved) {
        sc.moved = true;
        scrubApply(sc.vb + n * sc.step);
      }
      return;
    }
    const dx = e.clientX - sc.x0;
    if (!sc.moved && Math.abs(dx) < 4) return;
    if (sc.hold) {
      clearTimeout(sc.hold);
      sc.hold = 0;
    } // moved before the hold: an ordinary drag
    sc.moved = true;
    e.preventDefault();
    const k = e.shiftKey ? 0.1 : e.ctrlKey || e.metaKey ? 10 : 1;
    const st = sc.step * k;
    if (k !== (sc.k || 1)) {
      sc.vb = sc.v;
      sc.x0 = e.clientX;
      sc.k = k;
    } // changing Shift/Ctrl mid-drag carries on from here
    scrubApply((sc.k ? sc.vb : sc.v0) + Math.round((e.clientX - sc.x0) / 4) * st);
  },
  true,
);
const scrubEnd = (e) => {
  const sc = scrub;
  if (!sc) return;
  if (sc.hold) {
    clearTimeout(sc.hold);
    sc.hold = 0;
  }
  if (document.pointerLockElement)
    try {
      document.exitPointerLock();
    } catch (err) {}
  if (sc.raf) {
    cancelAnimationFrame(sc.raf);
    sc.raf = 0;
  }
  if (sc.moved) {
    // the last value always lands
    const str = sc.fmt ? sc.fmt(sc.v) : String(+sc.v.toFixed(Math.min(6, Math.max(sc.dec, decOf(sc.step)))));
    if (sc.fired !== str) {
      const el = scrubEl();
      el.value = str;
      scrubFire();
    }
  }
  if (ladderEl) {
    ladderEl.remove();
    ladderEl = null;
  }
  scrub = null;
  document.documentElement.classList.remove('scrubbing');
  if (!sc.moved && !sc.ladder && e && e.type === 'pointerup' && document.contains(sc.el)) {
    sc.el.focus();
    sc.el.select();
  } // a click: type
};
document.addEventListener('pointerup', scrubEnd, true);
document.addEventListener('pointercancel', scrubEnd, true);
document.addEventListener(
  'auxclick',
  (e) => {
    if (e.button === 1 && (isNumField(e.target) || isFtIn(e.target))) e.preventDefault();
  },
  true,
); // no middle-click paste / autoscroll
