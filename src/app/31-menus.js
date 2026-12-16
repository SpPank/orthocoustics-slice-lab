// src/app/31-menus.js: The menu bar's Edit menu (Undo, Redo, Add a tool, Preferences), the View menu (fit, side, grid,
// layout) and the Preferences window,
// where the toolbar's shortcut keys can be changed. Preferences is not modal: the page stays as it is behind it,
// and a click outside it closes it. Ctrl+, (Cmd+, on a Mac) opens it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- menus
const MAC = /Mac|iPhone|iPad/.test(navigator.platform || '');
const MOD = MAC ? '⌘' : 'Ctrl+';
const KEY_NAMES = {
  select: 'Select & move',
  panel: 'Panel (board)',
  fabric: 'See-through wall',
  arc: 'Curved board',
  box: 'Box shell',
  path: 'Air path',
  fiber: 'Fiberglass',
  tube: 'Round port',
  hole: 'Hole',
  fit: 'Zoom to fit',
  autopath: 'Automatic air paths',
  center: 'Centre paths',
  align: 'Align ends',
  feet: 'Feet',
};
function renderEditMenu() {
  const kb = (k) => `<span class="mkey">${esc(k)}</span>`;
  $('editMenu').innerHTML =
    `<button role="menuitem" data-m="undo">Undo ${kb(MOD + 'Z')}</button>` +
    `<button role="menuitem" data-m="redo">Redo ${kb(MOD + 'Y')}</button>` +
    '<hr>' +
    '<div class="msub"><button role="menuitem" aria-haspopup="true">Add <span class="mkey">▸</span></button>' +
    '<div class="menupop msubpop" role="menu">' +
    ORDER.filter((id) => TOOLS.some((t) => t.id === id))
      .map((id) => `<button role="menuitem" data-tool="${id}">${esc(KEY_NAMES[id])} ${kb(keyOf(id))}</button>`)
      .join('') +
    '</div></div>' +
    '<hr>' +
    `<button role="menuitem" data-m="prefs">Preferences… ${kb(MOD + ',')}</button>`;
}
/** the presets (the hidden Start from list), as menu items (its groups as headings) */
function presetItems() {
  const it = (o) => `<button role="menuitem" data-preset="${esc(o.value)}">${esc(o.textContent)}</button>`;
  let h = '';
  for (const n of $('preset').children)
    if (n.tagName === 'OPTGROUP') h += `<div class="menuhead">${esc(n.label)}</div>` + [...n.children].map(it).join('');
    else if (n.value) h += it(n);
  return h;
}
/** File → New: a fresh project with one empty design (Ctrl+Z brings the last cabinet back) */
function newDesign() {
  commit();
  freshProject(baseDesign('Untitled'));
  UI.mode = 'cabinet'; // (New opens in Cabinet mode; set before the solve)
  sel = [];
  refit3d();
  fit();
  changed();
  setPickerText();
  renderSnap();
  renderViewSide();
  setMode('cabinet');
}
function renderFileMenu() {
  const many = proj.cabs.length > 1,
    kb = (k) => `<span class="mkey">${esc(k)}</span>`;
  $('fileMenu').innerHTML =
    `<button role="menuitem" data-f="new">New ${kb(MOD + 'N')}</button>` +
    `<div class="msub"><button role="menuitem" aria-haspopup="true" title="${esc(MOD + 'Shift+N')}">New from Preset <span class="mkey">▸</span></button>` +
    `<div class="menupop msubpop" role="menu">${presetItems()}</div></div>` +
    '<hr>' +
    `<button role="menuitem" data-f="open">Open… ${kb(MOD + 'O')}</button>` +
    `<button role="menuitem" data-f="paste">Paste design…</button>` +
    '<hr>' +
    `<button role="menuitem" data-f="save">${many ? `Save project (${proj.cabs.length} cabinets)` : 'Save (.json)'} ${kb(MOD + 'S')}</button>` +
    (many ? `<button role="menuitem" data-f="saveOne">Save this cabinet</button>` : '') +
    `<button role="menuitem" data-f="copy">Copy JSON</button>` +
    '<hr>' +
    `<button role="menuitem" data-f="dxf">Side profile (.dxf)</button>` +
    `<button role="menuitem" data-f="csv">Response (.csv)</button>` +
    `<button role="menuitem" data-f="cut">Cut list</button>` +
    `<button role="menuitem" data-f="report">Hornresp numbers</button>`;
}
function renderViewMenu() {
  const kb = (k) => `<span class="mkey">${esc(k)}</span>`,
    item = (attr, text, on, extra) =>
      `<button role="menuitemradio" aria-checked="${!!on}" ${attr}><span>${on ? '●' : '<i></i>'} ${esc(text)}</span>${extra || ''}</button>`,
    l = layoutNow();
  $('viewMenu').innerHTML =
    '<div class="menusect">Drawing window</div>' +
    `<button role="menuitem" data-v="fit">Zoom to fit ${kb(keyOf('fit'))}</button>` +
    '<hr>' +
    VIEW_LIST.map(
      ([head, names]) =>
        `<div class="menuhead">${head}</div>` +
        names
          .map((n) =>
            item(`data-view="${n}"`, n, viewOf(activeVp === '2d' || activeVp == null ? '2d' : activeVp) === n),
          )
          .join(''),
    ).join('') +
    '<hr>' +
    '<div class="msub"><button role="menuitem" aria-haspopup="true">Grid <span class="mkey">▸</span></button>' +
    '<div class="menupop msubpop" role="menu">' +
    Object.entries(SNAPS)
      .map(([k, v]) => item(`data-snap="${k}"`, v.label, design.snap === k))
      .join('') +
    '</div></div>' +
    item('data-dims="1"', 'Overall dimensions', !UI.hideDims) +
    '<hr>' +
    item('data-layout="2d"', 'Drawing only', l === '2d') +
    item('data-layout="split"', 'Drawing and 3-D view', l === 'split') +
    item('data-layout="four"', '4 viewports', l === 'four') +
    '<hr><div class="menusect">Side panel</div>' +
    item('data-panel="showGraph"', 'Graph', UI.showGraph !== false) +
    item('data-panel="showList"', 'Outliner', UI.showList !== false) +
    item('data-panel="showDsp"', 'DSP', UI.showDsp) +
    item('data-panel="showCab"', 'Cabinet', UI.showCab !== false) +
    item('data-panel="showProps"', 'Properties', UI.showProps !== false) +
    (appMode() === 'cabinet' ? '' : item('data-panel="showSys"', 'System', UI.showSys !== false)) +
    item('data-panel="showMic"', 'Mic', UI.showMic);
}
const MENUS = [
  ['btnFile', 'fileMenu', renderFileMenu],
  ['btnEdit', 'editMenu', renderEditMenu],
  ['btnView', 'viewMenu', renderViewMenu],
];
/** open one of the menu bar's menus (its pop-up's id), closing the others; null closes them all */
function openMenu(id) {
  for (const [btn, pop, render] of MENUS) {
    const on = pop === id;
    if (on) render();
    $(pop).hidden = !on;
    $(btn).setAttribute('aria-expanded', String(on));
  }
}
for (const [btn, pop] of MENUS)
  $(btn).onclick = (e) => {
    e.stopPropagation();
    openMenu($(pop).hidden ? pop : null);
  };
$('viewMenu').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  const { v, view: name, snap, layout, panel, dims } = b.dataset;
  if (v === 'fit') fitActive();
  else if (name) showView(name, activeVp);
  else if (dims) {
    UI.hideDims = !UI.hideDims;
    saveUI();
    draw();
  } else if (panel) {
    UI[panel] = /^show(Obj|Cab|Sys|List|Graph|Props)$/.test(panel) ? UI[panel] === false : !UI[panel]; // (these start on)
    if (panel === 'showProps' && UI.showProps !== false) UI.showObj = true; // (what Properties draws from)
    saveUI();
    refreshSide();
    drawChart();
  } else if (snap) $('snapSeg').querySelector(`[data-snap=${snap}]`).click();
  else if (layout) setLayout(layout);
  else return; // "Grid" itself: its list opens beside it
  openMenu(null);
};
$('fileMenu').onclick = (e) => {
  const b = e.target.closest('button'),
    f = b && b.dataset.f;
  if (b && b.dataset.preset) {
    // (the same as picking it in Start from)
    openMenu(null);
    const s = $('preset');
    s.value = b.dataset.preset;
    return s.onchange({ target: s });
  }
  if (!f) return;
  openMenu(null);
  if (f === 'new') newDesign();
  else if (f === 'open') $('fileIn').click();
  else if (f === 'paste') setTimeout(pasteDesign, 0);
  else if (f === 'save') downloadProject();
  else if (f === 'saveOne') downloadCabinet();
  else if (f === 'copy') (copyText(JSON.stringify(design)), flash('Copied'));
  else if (f === 'dxf') download(fileSafe(design.name) + '_profile.dxf', toDXF(), 'application/dxf');
  else if (f === 'csv') download(fileSafe(design.name) + '_response.csv', toCSV(), 'text/csv');
  else if (f === 'cut') cutList();
  else if (f === 'report') report();
};
$('editMenu').onclick = (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.dataset.m === 'undo') doUndo();
  else if (b.dataset.m === 'redo') doRedo();
  else if (b.dataset.m === 'prefs') setTimeout(openPrefs, 0);
  else if (b.dataset.tool) pickTool(b.dataset.tool);
  else return; // "Add" itself: its list opens beside it
  openMenu(null);
};
document.addEventListener('pointerdown', (e) => {
  if (MENUS.some(([, pop]) => !$(pop).hidden) && !e.target.closest('.menubar')) openMenu(null);
});

// ---- Preferences
let prefsEl = null,
  keyWait = null; // the shortcut waiting for its new key
function openPrefs() {
  openMenu(null);
  if (prefsEl) return;
  prefsEl = document.createElement('div');
  prefsEl.className = 'prefs';
  prefsEl.setAttribute('role', 'dialog');
  prefsEl.setAttribute('aria-label', 'Preferences');
  document.body.appendChild(prefsEl);
  renderPrefs();
}
function closePrefs() {
  if (!prefsEl) return;
  prefsEl.remove();
  prefsEl = null;
  keyWait = null;
}
function renderPrefs() {
  if (!prefsEl) return;
  prefsEl.innerHTML =
    '<h3>Preferences</h3><h4>Toolbar and shortcut keys</h4>' +
    '<p class="note">Drag a tool to move it on the toolbar. Each key stays with its place: a tool takes the key of the place you drop it in. Click a key, then press the new one.</p>' +
    '<div class="prefcols"><div class="prefkeys">' +
    ORDER.map(
      (id) =>
        `<div class="prefrow" data-id="${id}"><i aria-hidden="true">⠿</i><span>${esc(KEY_NAMES[id])}</span></div>`,
    ).join('') +
    '</div><div class="prefslots">' +
    KEYS.map(
      (k, i) =>
        `<button class="kbd prefkey ${keyWait === i ? 'wait' : ''}" data-k="${i}">${keyWait === i ? 'press a key…' : esc(k.toUpperCase())}</button>`,
    ).join('') +
    '</div></div><div class="row"><button data-reset>Reset to defaults</button></div>' +
    '<h4>System mode</h4>' +
    `<div class="row" title="How a selection box over the cabinets is drawn in System mode's views, 2-D and 3-D">Selection box <span class="micseg" id="boxSelSeg"><button data-boxsel="shift" class="${boxByRight() ? '' : 'on'}">Shift + left-drag</button><button data-boxsel="right" class="${boxByRight() ? 'on' : ''}">Right-drag</button></span></div>` +
    '<h4>Drawing</h4>' +
    `<label class="row"><input type="checkbox" id="showLbl" ${design.labelsAlways ? 'checked' : ''}> Always show the boards' names</label>` +
    `<label class="row"><input type="checkbox" id="dsAutoPath" ${design.autoPaths ? 'checked' : ''}> Find air paths automatically from the boards (mouths and vents)</label>` +
    `<label class="row"><input type="checkbox" id="dsAuto" ${design.autoCenter ? 'checked' : ''}> Centre hand-drawn paths in their channel</label>` +
    `<label class="row" title="Round every board end of this cabinet to the mm grid and every board angle to the degree step, keeping joints joined">Quantize <input type="number" id="dsQmm" step="any" value="${design.qMm || 1}" style="width:5em"> mm <input type="number" id="dsQdeg" step="any" value="${design.qDeg || 5}" style="width:5em"> ° <button id="dsQuant">Quantize</button></label>` +
    '<div class="row"><button class="primary" data-close>Done</button></div>';
  prefsEl.querySelectorAll('[data-boxsel]').forEach(
    (b) =>
      (b.onclick = () => {
        UI.boxSel = b.dataset.boxsel;
        saveUI();
        renderPrefs();
      }),
  );
  // the drawing's settings (kept with the design, so each cabinet has its own)
  $('showLbl').onchange = (e) => {
    design.labelsAlways = e.target.checked;
    draw();
  };
  $('dsAutoPath').onchange = (e) => {
    commit();
    design.autoPaths = e.target.checked;
    design.autoMute = [];
    renderTools();
    changed();
  };
  $('dsAuto').onchange = (e) => {
    commit();
    design.autoCenter = e.target.checked;
    changed();
  };
  $('dsQuant').onclick = (e) => {
    e.preventDefault(); // (inside its label: the click doesn't go on to the first box)
    const mm = Math.max(0.1, +$('dsQmm').value || 1),
      dg = Math.max(0.5, +$('dsQdeg').value || 5);
    design.qMm = mm;
    design.qDeg = dg;
    quantizeBuild(mm, dg);
  };
  prefsEl.querySelectorAll('.prefrow').forEach(dragRow);
  prefsEl.querySelectorAll('.prefkey').forEach((b) => (b.onclick = () => ((keyWait = +b.dataset.k), renderPrefs())));
  prefsEl.querySelector('[data-reset]').onclick = () => {
    LS.set('shl.order', '');
    loadOrder('');
    KEYS = [...SLOT_DEFAULTS];
    saveKeys();
  };
  prefsEl.querySelector('[data-close]').onclick = closePrefs;
}
/** drag a row up or down: the list reorders under the pointer, and the toolbar follows when it is let go */
function dragRow(row) {
  row.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.target.closest('button')) return;
    e.preventDefault();
    const list = row.parentElement;
    row.classList.add('drag');
    const move = (ev) => {
      const next = [...list.children].find((r) => {
        const b = r.getBoundingClientRect();
        return r !== row && ev.clientY < b.top + b.height / 2;
      });
      if (next !== row.nextElementSibling) list.insertBefore(row, next || null);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      row.classList.remove('drag');
      LS.set('shl.order', JSON.stringify([...list.children].map((r) => r.dataset.id)));
      loadOrder(LS.get('shl.order'));
      renderTools();
      renderPrefs();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
  });
}
function saveKeys() {
  LS.set('shl.keys', KEYS.some((k, i) => k !== SLOT_DEFAULTS[i]) ? JSON.stringify({ v: 2, keys: KEYS }) : '');
  applyKeys();
  renderTools();
  renderPrefs();
}
// a click outside the window closes it (the page behind is not dimmed or blocked)
document.addEventListener('pointerdown', (e) => {
  if (prefsEl && !prefsEl.contains(e.target) && !e.target.closest('.menubar')) closePrefs();
});
// Ctrl / Cmd + , opens Preferences; while a shortcut waits for its key, the next key is it (Esc cancels)
window.addEventListener(
  'keydown',
  (e) => {
    if (keyWait != null) {
      e.preventDefault();
      e.stopPropagation();
      if (e.key === 'Escape') keyWait = null;
      else if (e.key.length === 1 && e.key !== ' ' && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const k = e.key.toLowerCase(),
          had = KEYS.findIndex((v, n) => n !== keyWait && v.toLowerCase() === k);
        if (had >= 0) KEYS[had] = KEYS[keyWait]; // the two swap
        KEYS[keyWait] = k;
        keyWait = null;
        saveKeys();
        return;
      } else return;
      renderPrefs();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key === ',') {
      e.preventDefault();
      e.stopPropagation();
      prefsEl ? closePrefs() : openPrefs();
    }
    // File: Ctrl / Cmd + N new, + Shift + N new from a preset (the list opened), + O open, + S save (every cabinet)
    // (a browser may keep Ctrl + N and Ctrl + Shift + N for its own windows; an installed app window passes them on)
    if ((e.ctrlKey || e.metaKey) && !e.altKey) {
      const k = (e.key || '').toLowerCase(),
        go = (fn) => {
          e.preventDefault();
          e.stopPropagation();
          closePrefs();
          openMenu(null);
          fn();
        };
      if (k === 'n' && !e.shiftKey) go(newDesign);
      else if (k === 'n' && e.shiftKey)
        go(() => {
          openMenu('fileMenu');
          const m = $('fileMenu').querySelector('.msub'),
            b = m && m.querySelector('.msubpop button');
          if (m) m.classList.add('open'); // (the presets' list open, its first one ready for the arrow keys or Enter)
          if (b) b.focus();
        });
      else if (k === 'o' && !e.shiftKey) go(() => $('fileIn').click());
      else if (k === 's' && !e.shiftKey) go(downloadProject);
    }
  },
  true,
);

// ---- the mode, in the top bar: Cabinet (one cabinet), System (the cabinets together, with the mic and the room)
function setMode(mode) {
  if (mode === 'room') mode = 'system'; // (the old Room mode is System now)
  if (mode === 'cabinet' && typeof NZ !== 'undefined' && NZ && NZ.on) noiseStop(); // (listening is System mode's)
  const was = appMode();
  if (was !== mode) modeCams(was, mode);
  // (System mode: no cut-away in 3-D, its O is Cabinet mode's)
  if (mode !== 'cabinet')
    for (const v of ALL_VPS)
      if (v.v3) {
        v.v3.cam.cut = 0;
        v.v3.cam.cutW = 0;
        const pop = v.el.querySelector('.cut3d .slicepop');
        if (pop) pop.remove();
      }
  if (was !== mode && mode === 'system') UI.olOpen = {}; // (the Outliner's cabinets folded again)
  UI.mode = mode;
  // (its lowest point at 0, its middle at 0: moved, it is worked out again, its chambers where its boards now are)
  const moved = mode === 'cabinet' && floorCab(design);
  if (mode === 'cabinet' && phys) physEnd(); // (a fall in progress: written where it is)
  saveUI();
  renderCabTabs(); // (it redraws this switch too)
  refreshSide();
  refreshLegend();
  if (modeRefit) {
    modeRefit = false;
    fit();
  }
  if (moved) changed();
  else if (was !== mode) simulate(); // (Cabinet mode's curve is one copy, System mode's every copy)
  draw();
  sync3d(true); // (a 3-D camera seen the first time in this mode: framed on the new scene)
  physSoon(); // (System mode: anything left unheld falls)
}
/** each mode keeps its own cameras: every 3-D viewport's camera and every 2-D drawing's zoom and pan (UI.cams[mode]);
 *  leaving a mode keeps them, coming back puts them back; a mode seen the first time is framed afresh */
function modeCams(from, to) {
  try {
    UI.cams = { ...(UI.cams || {}) };
    // (Cabinet mode's are each cabinet's own: design.cam; System mode's are the project's)
    if (from === 'cabinet') design.cam = camSnap();
    else UI.cams[from] = camSnap();
    if (!camApply(to === 'cabinet' ? design.cam || UI.cams.cabinet : UI.cams[to])) modeRefit = true;
  } catch (e) {
    console.warn('mode cameras', e);
  }
}
/** every viewport's camera as it is: the 3-D cameras and the 2-D drawings' zoom and pan */
function camSnap() {
  const pick = (c) => c && { k: c.k, tx: c.tx, ty: c.ty };
  return {
    main: pick(view),
    vps: Object.fromEntries(
      ALL_VPS.map((v) => [v.id, { c3: v.v3 ? JSON.parse(JSON.stringify(v.v3.cam)) : null, v2: pick(v.view2) }]),
    ),
  };
}
/** put cameras S back (those it lacks framed afresh); false when the main drawing has none to go back to */
function camApply(S) {
  for (const v of ALL_VPS) {
    const o = S && S.vps && S.vps[v.id];
    if (v.v3) {
      if (o && o.c3) Object.assign(v.v3.cam, o.c3);
      else v.fresh = true; // (framed when the new scene is set)
    }
    if (o && o.v2 && v.view2) Object.assign(v.view2, o.v2);
    else if (v.view2) v.fitted = false;
  }
  if (S && S.main) {
    Object.assign(view, S.main);
    return true;
  }
  return false;
}
var modeRefit = false;
/** the mode switch: the mode in force lit, also when it is worked out from the project (UI.mode left empty) */
function renderModeSeg() {
  const el = $('modeSeg');
  if (!el) return;
  const now = appMode();
  document.body.dataset.mode = now; // (what only one mode shows: the stylesheet)
  el.innerHTML = [
    ['cabinet', 'Cabinet', 'One cabinet'],
    ['system', 'System', 'The cabinets together, in the room'],
  ]
    .map(
      ([k, name, tip]) =>
        `<button type="button" data-mode="${k}" class="${now === k ? 'on' : ''}" aria-pressed="${now === k}" title="${tip}">${name}</button>`,
    )
    .join('');
}
$('modeSeg').onclick = (e) => {
  const b = e.target.closest('button[data-mode]');
  if (!b) return;
  if (b.dataset.mode !== appMode()) setMode(b.dataset.mode);
};
renderModeSeg();
