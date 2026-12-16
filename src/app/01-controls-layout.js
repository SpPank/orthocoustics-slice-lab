// src/app/01-controls-layout.js: Per-browser UI preferences (UI): Rhino-style or Classic controls, which viewports
// show, the modelling aids.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- controls (Rhino-style or Classic) + viewport layout
// Kept per browser, not in the design file: how the mouse and keys behave, which viewports show, the modelling aids.
// The Rhino-style command line is offered only when the app runs on this computer (opened from disk, or served on
// localhost); the public page keeps the classic controls. localStorage shl.rhino = 'off' hides it locally too, to
// see exactly what the public page shows.
const RH_OK =
  (location.protocol === 'file:' || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname)) &&
  LS.get('shl.rhino') !== 'off';
// the view settings a new visitor starts with
const UI_DEFAULTS = {
  controls: 'classic',
  layout: null,
  prev: null,
  max3d: 'persp',
  ortho: false,
  gsnap: true,
  osnap: true,
  alignEnds: true, // the toolbar's Align: board ends line up with other boards' faces
  mode3d: 'shaded',
  sides: 'show',
  mode: '', // 'cabinet' | 'system' (the mode switch; an older 'room' is System); '' works it out from the project
  view2d: '', // the drawing pane's flat view (Top, Bottom, Front, Back), '' for the side view
  showMic: true, // the side panel's Mic tab (View menu): on to start (its SPL at the mic puts the mic in)
  showDsp: true,
};
const UI = Object.assign(
  { ...UI_DEFAULTS },
  (() => {
    try {
      return JSON.parse(LS.get('shl.ui') || '{}');
    } catch (e) {
      return {};
    }
  })(),
);
UI.controls = 'classic'; // the Rhino / Classic switch is gone (the command-line code stays, unused)
// the DSP tab is on to start since 0.1: settings saved before then (with it off, the old default) get it on once
if (!UI.dspOnByDefault) {
  UI.showDsp = true;
  UI.dspOnByDefault = true;
}
const RH = () => RH_OK && UI.controls === 'rhino';
const saveUI = () => LS.set('shl.ui', JSON.stringify(UI));
/** System mode's selection box: drawn with the right button (Preferences), else Shift + the left button (the default) */
const boxByRight = () => UI.boxSel === 'right';
const mods = { shift: false, ctrl: false, alt: false }; // modifier keys right now (Shift flips Ortho in Rhino mode)
for (const ev of ['keydown', 'keyup', 'pointerdown', 'pointermove'])
  window.addEventListener(
    ev,
    (e) => {
      mods.shift = !!e.shiftKey;
      mods.ctrl = !!(e.ctrlKey || e.metaKey);
      mods.alt = !!e.altKey;
    },
    true,
  );
const rh = { dist: null, ang: null }; // typed constraints for the next point: a distance, an angle
let cmd = null,
  lastCmd = null; // the running command, and the one Enter repeats
const orthoKey = (e) => (RH() ? UI.ortho !== !!e.shiftKey : !!e.shiftKey); // constrain a drag to one axis?
const looseKey = (e) => (RH() ? !!e.altKey : !!e.shiftKey); // drag one board end without the ends joined to it?
