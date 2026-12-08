// src/app/23-cabinets.js: Cabinet tabs: switching, adding, keeping each cabinet's own undo history.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- cabinets (tabs) and how they stack up
function renderCabTabs() {
  renderModeSeg(); // (the mode can follow the project: a second cabinet, the mic)
  const el = $('cabTabs');
  if (!el) return;
  proj.cabs[proj.active] = design;
  el.innerHTML =
    proj.cabs
      .map(
        (d, i) =>
          `<button class="cab ${i === proj.active && !panSel() && !npcSel() ? 'on' : ''}" role="tab" aria-selected="${i === proj.active}" data-i="${i}" title="${i === proj.active ? 'Double-click to rename' : 'Switch to this cabinet'}">${esc(d.name || 'Cabinet ' + (i + 1))}</button><button class="eye ${d.hidden ? 'off' : ''}" data-eye="${i}" title="${d.hidden ? 'Hidden: not heard and not drawn. Click to show it again' : 'Hide this cabinet: leave it out of the sound and the picture'}" aria-label="${d.hidden ? 'Show' : 'Hide'} ${esc(d.name || 'cabinet')}" aria-pressed="${!!d.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${d.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button>${proj.cabs.length > 1 ? `<button class="x" data-x="${i}" title="Remove this cabinet from the project" aria-label="Remove ${esc(d.name || 'cabinet')}">×</button>` : ''}`,
      )
      .join('') +
    (appMode() === 'cabinet' ? '' : `<button id="cabAdd" title="Add a cabinet to this project">+ Cabinet</button>`) +
    (appMode() === 'cabinet' ? [] : (proj.mic && proj.mic.panels) || [])
      .map(
        (q, i) =>
          `<button class="pan ${kindOf(q)} ${i === activePan ? 'on' : ''}" data-pe="${i}" title="Select this ${KIND(q).label.toLowerCase()}: its properties and position show under the graph">${esc(q.name || KIND(q).label + ' ' + (i + 1))}</button><button class="eye ${q.hidden ? 'off' : ''}" data-peye="${i}" title="${q.hidden ? 'Hidden: not heard and not drawn. Click to show it again' : 'Hide this panel'}" aria-label="${q.hidden ? 'Show' : 'Hide'} ${esc(q.name || 'panel')}" aria-pressed="${!!q.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${q.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button><button class="x" data-px="${i}" title="Remove this panel" aria-label="Remove ${esc(q.name || 'panel')}">×</button>`,
      )
      .join('') +
    (appMode() === 'cabinet'
      ? ''
      : `<button id="panAdd" title="Add an acoustic panel on a wall, the floor or the ceiling">+ Panel</button>`) +
    // the room's mic: + Mic puts it in (SPL as it hears it, in the room); then its tab and an x to take it out
    (appMode() === 'cabinet'
      ? ''
      : micOn()
        ? `<button class="npc" id="micSel" title="The mic: its place, pickup and the room">Mic</button><button class="x" id="micOff" title="Remove the mic" aria-label="Remove the mic">×</button>`
        : `<button id="micAdd" title="Add a mic: SPL as it hears it, in the room">+ Mic</button>`) +
    (appMode() === 'cabinet' || DANCE_OFF ? [] : proj.npcs || [])
      .map(
        (n, i) =>
          `<button class="npc ${i === activeNpc ? 'on' : ''}" style="--npc:${npcCol(n)}" data-ne="${i}" title="Select this dancer: its position and facing show under the graph">${esc(n.name || 'Mic')}</button><button class="eye ${n.hidden ? 'off' : ''}" data-neye="${i}" title="${n.hidden ? 'Hidden. Click to show it again' : 'Hide this dancer'}" aria-label="${n.hidden ? 'Show' : 'Hide'} ${esc(n.name || 'Mic')}" aria-pressed="${!!n.hidden}"><svg viewBox="0 0 24 24" width="14" height="14"><path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="currentColor"/>${n.hidden ? '<path d="M3 3l18 18" stroke="currentColor" stroke-width="2.4"/>' : ''}</svg></button><button class="x" data-nx="${i}" title="Remove this dancer" aria-label="Remove ${esc(n.name || 'Mic')}">×</button>`,
      )
      .join('') +
    (appMode() === 'cabinet' || DANCE_OFF
      ? ''
      : `<button id="npcAdd" ${(proj.npcs || []).length >= NPC_MAX ? 'disabled title="Two mics at most for now"' : 'title="Add a person with a mic at each ear: dancing, or sitting on the couch (heard with Pickup → NPC)"'}>+ NPC</button>`) +
    '<span class="grow"></span>' +
    (proj.cabs.length > 1 && appMode() !== 'cabinet' // (the stack is System mode's)
      ? `<label title="Draw every cabinet and their sum on the SPL graph"><input type="checkbox" id="cabStack" ${proj.stack ? 'checked' : ''}> Show the stack on SPL</label>`
      : '');
  el.querySelectorAll('[data-i]').forEach((b) => {
    b.onclick = () => {
      if (panSel() || npcSel()) {
        activePan = null;
        activeNpc = null;
        renderCabTabs();
        refreshLegend();
        draw();
      }
      switchCab(+b.dataset.i);
    };
    b.ondblclick = async () => {
      if (+b.dataset.i !== proj.active) return;
      const n = await askText('Cabinet name', design.name || '');
      if (n != null && n.trim()) {
        commit();
        design.name = n.trim();
        changed();
      }
    };
  });
  el.querySelectorAll('[data-x]').forEach((b) => (b.onclick = () => delCab(+b.dataset.x)));
  el.querySelectorAll('[data-eye]').forEach(
    (b) =>
      (b.onclick = () => {
        const i = +b.dataset.eye,
          d = i === proj.active ? design : proj.cabs[i];
        if (!d) return;
        d.hidden = !d.hidden || undefined;
        if (i !== proj.active) proj.cabs[i] = d;
        changed();
      }),
  );
  if ($('cabAdd')) $('cabAdd').onclick = addCab; // (each only in its mode)
  if ($('panAdd')) $('panAdd').onclick = () => panelDialog(-1);
  const micSet = (on) => {
    proj.mic = proj.mic || {};
    proj.mic.on = on;
    if (on && !isFinite(proj.mic.x)) proj.mic.auto = true;
    if (on) UI.showMic = true;
    saveUI();
    simulate();
    saveProject();
    if (on) openTab('mic');
    if (on && !micOn()) flash('Add a driver first: the mic goes 1 m out from it.');
    renderCabTabs();
    refreshLegend();
    draw();
  };
  if ($('micAdd')) $('micAdd').onclick = () => micSet(true);
  if ($('micOff')) $('micOff').onclick = () => micSet(false);
  if ($('micSel'))
    $('micSel').onclick = () => {
      UI.showMic = true;
      openTab('mic');
      saveUI();
      refreshLegend();
    };
  if ($('npcAdd')) $('npcAdd').onclick = addNpc;
  el.querySelectorAll('[data-ne]').forEach((b) => {
    b.onclick = () => selectNpc(+b.dataset.ne);
    b.ondblclick = async () => {
      const n = proj.npcs[+b.dataset.ne],
        v = n && (await askText('Name', n.name || ''));
      if (v != null && v.trim()) {
        n.name = v.trim();
        saveProject();
        renderCabTabs();
        draw();
      }
    };
  });
  el.querySelectorAll('[data-neye]').forEach(
    (b) =>
      (b.onclick = () => {
        const n = proj.npcs[+b.dataset.neye];
        if (!n) return;
        n.hidden = !n.hidden || undefined;
        saveProject();
        renderCabTabs();
        draw();
        npcKick();
        npcMoved();
      }),
  );
  el.querySelectorAll('[data-nx]').forEach(
    (b) =>
      (b.onclick = async () => {
        const i = +b.dataset.nx,
          n = proj.npcs[i];
        if (!n || !(await askOk(`Remove “${n.name || 'Mic'}”?`))) return;
        proj.npcs.splice(i, 1);
        if (activeNpc === i) activeNpc = null;
        else if (activeNpc > i) activeNpc--;
        saveProject();
        renderCabTabs();
        refreshLegend();
        draw();
        npcMoved();
      }),
  );
  el.querySelectorAll('[data-pe]').forEach((b) => (b.onclick = () => selectPanel(+b.dataset.pe)));
  el.querySelectorAll('[data-peye]').forEach(
    (b) =>
      (b.onclick = () => {
        const q = proj.mic.panels[+b.dataset.peye];
        if (!q) return;
        q.hidden = !q.hidden || undefined;
        panelsChanged();
      }),
  );
  el.querySelectorAll('[data-px]').forEach(
    (b) =>
      (b.onclick = async () => {
        const i = +b.dataset.px,
          q = proj.mic.panels[i];
        if (!q || !(await askOk(`Remove “${q.name || 'Panel ' + (i + 1)}”?`))) return;
        proj.mic.panels.splice(i, 1);
        if (activePan === i) activePan = null;
        else if (activePan > i) activePan--;
        panelsChanged();
        refreshLegend();
      }),
  );
  if ($('cabStack'))
    $('cabStack').onchange = (e) => {
      proj.stack = e.target.checked;
      saveProject();
      drawChart();
      refreshLegend();
    };
}
function showCab() {
  sel = [];
  if (cmd) endCmd();
  // (Cabinet mode: each cabinet's own cameras, as they were when it was last on screen; framed the first time)
  // (System mode: the views stay where they are, every cabinet is in them)
  if (appMode() === 'cabinet' && !(design.cam && camApply(design.cam))) {
    refit3d();
    fit();
  }
  changed();
  setPickerText();
  renderSnap();
  renderViewSide();
}
function parkHist() {
  proj.hist[proj.active] = { u: undo.splice(0), r: redo.splice(0) };
}
function takeHist() {
  const h = proj.hist[proj.active];
  if (h) {
    undo.push(...h.u);
    redo.push(...h.r);
  }
}
function switchCab(i) {
  if (i === proj.active || !proj.cabs[i]) return;
  if (appMode() === 'cabinet') design.cam = camSnap(); // (its cameras, for when it comes back)
  proj.cabs[proj.active] = design;
  parkHist();
  proj.active = i;
  design = proj.cabs[i];
  takeHist();
  showCab();
}
/** Add cabinet d to the project, stacked on top of the others and centred, and switch to it. */
function pushCab(d) {
  const top = proj.cabs.reduce(
      (m, c, i) => {
        const b = boxOf(i === proj.active ? design : c);
        return b && b.y1 > m.y1 ? b : m;
      },
      { y1: -Infinity },
    ),
    me = boxOf(design),
    b = boxOf(d);
  delete d.cam; // (a new cabinet is framed afresh)
  if (appMode() === 'cabinet') design.cam = camSnap();
  if (top && me && b && isFinite(top.y1)) shiftDesign(d, (me.x0 + me.x1) / 2 - (b.x0 + b.x1) / 2, top.y1 - b.y0); // stacked on top, centred
  proj.cabs[proj.active] = design;
  parkHist();
  proj.cabs.push(d);
  proj.active = proj.cabs.length - 1;
  design = d;
  showCab();
}
function addCab() {
  modal(
    `<h3 style="margin:0">Add a cabinet</h3><div class="note">Each cabinet has its own boards, width, drivers and DSP. They share one space: the new one is placed on top of the others, and the others show faded while you edit it. Select all (Ctrl+A) and move to place it somewhere else.</div>
      <div class="row"><button id="aCopy" class="primary">Copy of “${esc(design.name)}”</button><button id="aBlank">Blank</button></div>
      <label class="note">Or start from a preset:</label><div class="row"><select id="aPre">${$('preset').innerHTML.replace(/<option value="(mine|tutorial)".*?<\/option>/g, '')}</select></div>`,
    (m, close) => {
      const add = (d) => {
        close();
        pushCab(d);
        flash(`Added “${d.name}”. Double-click its tab to rename it.`);
      };
      m.querySelector('#aCopy').onclick = () => {
        const d = JSON.parse(JSON.stringify(design));
        d.name = (design.name || 'Cabinet') + ' copy';
        add(d);
      };
      m.querySelector('#aBlank').onclick = () =>
        add(
          Object.assign(baseDesign('Cabinet ' + (proj.cabs.length + 1)), {
            W: design.W,
            t: design.t,
            snap: design.snap,
          }),
        ); // (a blank one has no boards, so nothing to move)
      m.querySelector('#aPre').onchange = (e) => {
        if (e.target.value) add(makePreset(e.target.value));
      };
    },
  );
}
// ---------------------------------------------------------------- acoustic panels (not cabinets)
// proj.mic.panels: [{name, surf, u, v, w, h, d, dens (kg/m3), gap, hidden}] -- see SURF for what u and v measure
const LBFT3 = 16.0185; // kg/m3 per lb/ft3
const imperial = () => unit() === 'in';
