// src/app/33-outliner-properties.js: the side panel under the graph, laid out like Blender's: the Outliner (the project
// as a tree) on top, the Properties editor below it.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.
//
// The Properties editor has a column of tabs down its left side, from the widest scope to the narrowest:
//   System, Mic | Cabinet, DSP | Object
// and each tab is a stack of panels that fold shut by their headers (Ctrl-click a header: only that one stays open).
// The sections are drawn elsewhere (refreshLegend under the graph, the inspectors in 17-inspector.js); they wait out of
// sight in #legend2 / #foldHome, and organizeProps() moves the open tab's sections into its panels.
// (Everything here is a function declaration or a var: the boot code in 29-boot.js runs before this file's own lines.)

/** a fold-up panel, for an inspector that builds its own; key names it in UI.shut (the folded ones) */
function pnl(key, title, body, shutByDefault) {
  return `<section class="ppanel${panelShut(key, shutByDefault) ? ' shut' : ''}" data-k="${key}"><button class="phead" type="button"><i class="chev"></i>${title}</button><div class="pbody">${body}</div></section>`;
}
/** the same, written in two halves around a long run of markup: pnlOpen(key, title) … PNL_END */
function pnlOpen(key, title, shutByDefault) {
  return `<section class="ppanel${panelShut(key, shutByDefault) ? ' shut' : ''}" data-k="${key}"><button class="phead" type="button"><i class="chev"></i>${title}</button><div class="pbody">`;
}
function panelShut(key, dflt) {
  const s = UI.shut || {};
  return key in s ? !!s[key] : !!dflt;
}
/** the side panel's little line icons (14 px, drawn in the text colour) */
function icon(name) {
  const P = {
    system:
      '<rect x="2.5" y="1.8" width="9" height="4.6" rx=".8"/><rect x="2.5" y="7.6" width="9" height="4.6" rx=".8"/>',
    cabinet:
      '<rect x="3" y="1.5" width="8" height="11" rx="1"/><circle cx="7" cy="8.4" r="2.2"/><circle cx="7" cy="4.1" r=".9"/>',
    board: '<path d="M2 10.4 10.4 2 12 3.6 3.6 12z"/>',
    arc: '<path d="M2.5 11.5a9 9 0 0 1 9-9"/><path d="M5 11.5a6.5 6.5 0 0 1 6.5-6.5"/>',
    driver: '<circle cx="7" cy="7" r="5"/><circle cx="7" cy="7" r="1.8"/>',
    tube: '<rect x="1.5" y="4.5" width="11" height="5" rx="1"/>',
    path: '<path d="M1.8 10.5c3 0 2.2-7 5.2-7s2.2 7 5.2 7"/>',
    boundary: '<path d="M2 12 12 2" stroke-dasharray="1.6 1.8"/>',
    feet: '<rect x="2" y="2.5" width="10" height="6.5" rx=".8"/><path d="M3.8 9v2.8M10.2 9v2.8"/>',
    fiber:
      '<path d="M1.5 5c1.4-2 2.8 2 4.2 0s2.8 2 4.2 0 2.8 2 2.6 0M1.5 9.4c1.4-2 2.8 2 4.2 0s2.8 2 4.2 0 2.8 2 2.6 0"/>',
    group: '<path d="M2 5h10v7H2z"/><path d="M1.5 2.5h11V5h-11z"/>',
    mic: '<rect x="5" y="1.5" width="4" height="7" rx="2"/><path d="M3.3 7a3.7 3.7 0 0 0 7.4 0M7 10.7V12.6"/>',
    room: '<path d="M2 6.4 7 2.4l5 4V12H2z"/><path d="M5.6 12V9h2.8v3"/>',
    dsp: '<path d="M3.5 2v10M7 2v10M10.5 2v10"/><rect x="2" y="7.4" width="3" height="2" rx=".5"/><rect x="5.5" y="3.4" width="3" height="2" rx=".5"/><rect x="9" y="8.6" width="3" height="2" rx=".5"/>',
    object: '<path d="M7 1.8 12 4.6v4.8L7 12.2 2 9.4V4.6z"/><path d="M2 4.6 7 7.4l5-2.8M7 7.4v4.8"/>',
    panel: '<rect x="3" y="2" width="8" height="10" rx=".5"/><path d="M5.2 4.4v5.2M7 4.4v5.2M8.8 4.4v5.2"/>',
    person: '<circle cx="7" cy="3.6" r="1.8"/><path d="M3.4 12.4c0-3 1.6-5 3.6-5s3.6 2 3.6 5"/>',
    eye: '<path d="M1.5 7S3.8 3.4 7 3.4 12.5 7 12.5 7 10.2 10.6 7 10.6 1.5 7 1.5 7z"/><circle cx="7" cy="7" r="1.5"/>',
    eyeoff:
      '<path d="M1.5 7S3.8 3.4 7 3.4 12.5 7 12.5 7 10.2 10.6 7 10.6 1.5 7 1.5 7z" opacity=".45"/><path d="M2.5 2.5l9 9"/>',
  };
  return `<svg class="ic" viewBox="0 0 14 14" aria-hidden="true">${P[name] || '<rect x="2" y="2" width="10" height="10" rx="1.5"/>'}</svg>`;
}

// ---------------------------------------------------------------- the Outliner

var olRows = [], // the rows on show, top to bottom (the tree flattened)
  olQuery = '';
/** a design's objects, kind by kind (only the kinds it has) */
function outlineGroups() {
  const names = partNames(),
    len = (p) => fmtL(hyp(p.x2 - p.x1, p.y2 - p.y1)),
    pathName = (p) => (!p.name ? 'Air path' : p.name.length <= 2 ? 'Path ' + p.name : p.name);
  return [
    [
      'boards',
      'Boards',
      'board',
      design.panels
        .filter((p) => !p.arc)
        .map((p) => ({
          t: 'panel',
          id: p.id,
          name: names.get(p.id),
          note: len(p) + (p.fabric ? ' · grille' : ''),
          ren: { get: () => p.name || '', set: (v) => (v ? (p.name = v) : delete p.name) },
        })),
    ],
    [
      'arcs',
      'Curved boards',
      'arc',
      (design.arcs || []).map((g, i) => ({
        t: 'arc',
        id: g.id,
        name: 'Curved board ' + (i + 1),
        note: fmtL(arcGeom(g).len),
      })),
    ],
    [
      'drivers',
      'Drivers',
      'driver',
      drawnDrivers().map(({ d, twin }) => {
        const b = driverBoard(d);
        return {
          t: 'driver',
          id: d.id,
          ...(twin ? { twin: true } : {}),
          name: drvModel(d.key),
          note:
            [drvWhich(d.id, twin), !d.iso && d.n > 1 ? d.n + ' ×' : ''].filter(Boolean).join(' · ') +
            (b ? (drvWhich(d.id, twin) || d.n > 1 ? ' · ' : '') + 'on ' + names.get(b.p.id) : ''),
        };
      }),
    ],
    [
      'tubes',
      'Round ports',
      'tube',
      (design.tubes || []).map((tb) => ({
        t: 'tube',
        id: tb.id,
        name: tubeName(tb),
        note: `${fmtL(tb.d || 100)} × ${fmtL(tb.L || 0)}${(tb.n || 1) > 1 ? ' · ' + tb.n + ' ×' : ''}`,
      })),
    ],
    [
      'paths',
      'Air paths',
      'path',
      design.paths.map((p) => ({
        t: 'path',
        id: p.id,
        name: pathName(p),
        note: p.auto ? 'auto' : '',
        ren: { get: () => p.name || '', set: (v) => (p.name = v || p.name) },
      })),
    ],
    [
      'fiber',
      'Fiberglass',
      'fiber',
      [
        ...(design.fills || []).map((f, i) => ({
          t: 'fill',
          id: f.id,
          name: 'Fill ' + (i + 1),
          note: `${Math.round((f.amt != null ? f.amt : 1) * 100)} % · ${fiberKg(f.dens)} kg/m³`,
        })),
        ...(design.linings || []).map((ln, i) => ({
          t: 'lining',
          id: ln.id,
          name: 'Lining ' + (i + 1),
          note: `${fmtL(ln.d)} · ${fiberKg(ln.dens)} kg/m³ · on ${ln.pid === -1 ? 'Side 1' : ln.pid === -2 ? 'Side 2' : names.get(ln.pid) || 'board'}`,
        })),
      ],
    ],
    [
      'feet',
      'Feet',
      'feet',
      (() => {
        const f = feetOf(design);
        return f ? [{ t: 'feet', id: 1, name: 'Feet', note: `4 × ${fmtL(f.D)} × ${fmtL(f.H)}` }] : [];
      })(),
    ],
    [
      'bounds',
      'Boundaries',
      'boundary',
      design.boundaries.map((b, i) => ({ t: 'boundary', id: b.id, name: 'Boundary ' + (i + 1), note: '' })),
    ],
  ].filter((g) => g[3].length);
}
/** the project as rows: System > its cabinets > (the one being edited) its objects by kind; in System mode the room's
 *  panels and NPC mics as well */
function outlineRows() {
  const rows = [],
    q = (olQuery || '').trim().toLowerCase(),
    hit = (r) => !q || (r.name + ' ' + r.note).toLowerCase().includes(q),
    shut = (k) => !q && !!(UI.olShut || {})[k],
    room = appMode() !== 'cabinet',
    many = proj.cabs.length > 1 || appMode() !== 'cabinet';
  let d0 = 0;
  if (many) {
    rows.push({
      k: 'sys',
      d: 0,
      ic: 'system',
      name: 'System',
      note: proj.cabs.length + (proj.cabs.length > 1 ? ' cabinets' : ' cabinet'),
      fold: true,
      tab: 'system',
    });
    d0 = 1;
  }
  // System mode: every cabinet folded to start with (UI.olOpen: the ones opened); its parts below it, and picking one
  // goes to Cabinet mode on that cabinet
  if (room && (!many || !shut('sys'))) {
    proj.cabs.forEach((c, i) => {
      const cur = i === proj.active,
        d = cur ? design : c;
      if (!d) return;
      const k = 'scab' + i,
        closed = !q && !(UI.olOpen || {})[k];
      rows.push({
        k,
        d: d0,
        ic: 'cabinet',
        name: d.name || 'Cabinet ' + (i + 1),
        note: '',
        fold: true,
        open: true,
        shut: closed,
        cab: i,
        cur,
        eye: { on: !d.hidden, btn: `#cabTabs [data-eye="${i}"]` },
      });
      if (closed) return;
      // its copies, by number (a click opens the cabinet's System panel, where they are placed)
      const P = placesOf(d, true);
      if (P.length > 1)
        P.forEach((q, k) =>
          rows.push({
            k: 's' + i + 'pl' + k,
            d: d0 + 1,
            ic: 'cabinet',
            name: String(k + 1), // (its number: the copy it is)
            place: k,
            cab: i,
            cur,
          }),
        );
      let groups = [];
      try {
        groups = withDesign(d, outlineGroups); // (its parts' names and lengths are its own)
      } catch (e) {}
      for (const [gk, title, ic, items] of groups) {
        const shown = items.filter(hit);
        if (!shown.length) continue;
        const kg = 's' + i + gk;
        rows.push({ k: kg, d: d0 + 1, ic: 'group', name: title, note: String(items.length), fold: true });
        if (!shut(kg))
          for (const it of shown)
            rows.push({ ...it, k: 's' + i + it.t + it.id + (it.twin ? 'b' : ''), d: d0 + 2, ic, sysCab: i });
      }
    });
  } else if (!many || !shut('sys'))
    proj.cabs.forEach((c, i) => {
      const cur = i === proj.active,
        d = cur ? design : c;
      rows.push({
        k: 'cab' + i,
        d: d0,
        ic: 'cabinet',
        name: d.name || 'Cabinet ' + (i + 1),
        note: cur && many ? 'editing' : '',
        fold: cur,
        cab: i,
        cur,
        eye: many ? { on: !d.hidden, btn: `#cabTabs [data-eye="${i}"]` } : null,
        ren: cur ? { get: () => design.name || '', set: (v) => (design.name = v || 'Untitled') } : null,
      });
      if (!cur || shut('cab' + i)) return;
      for (const [gk, title, ic, items] of outlineGroups()) {
        const shown = items.filter(hit);
        if (!shown.length) continue;
        rows.push({ k: gk, d: d0 + 1, ic: 'group', name: title, note: String(items.length), fold: true });
        if (!shut(gk))
          for (const it of shown) rows.push({ ...it, k: it.t + it.id + (it.twin ? 'b' : ''), d: d0 + 2, ic });
      }
    });
  if (room) {
    const pans = ((proj.mic && proj.mic.panels) || []).map((p, i) => ({
        k: 'pan' + i,
        ic: 'panel',
        name: p.name || KIND(p).label + ' ' + (i + 1),
        note: KIND(p).label.toLowerCase(),
        pan: i,
        eye: { on: !p.hidden, btn: `#cabTabs [data-peye="${i}"]` },
      })),
      npcs = (DANCE_OFF ? [] : proj.npcs || []).map((n, i) => ({
        k: 'npc' + i,
        ic: 'person',
        name: n.name || 'Mic',
        note: 'Mic',
        npc: i,
        eye: {
          on: !n.hidden,
          fn: () => {
            n.hidden = !n.hidden || undefined;
            saveProject();
            draw();
            npcKick();
            npcMoved();
          },
        },
      })),
      kids = [...pans, ...npcs].filter(hit);
    rows.push({ k: 'room', d: 0, ic: 'room', name: 'Room', note: '', fold: true, tab: 'mic' });
    if (!shut('room')) for (const r of kids) rows.push({ ...r, d: 1 });
  }
  return rows;
}
function renderOutliner() {
  const el = $('outliner');
  if (!el) return;
  const on = UI.showList !== false;
  el.hidden = !on;
  if (!on || el.querySelector('.olren')) return; // (hidden, or a name being typed: leave it be)
  if (!el.firstElementChild) {
    el.innerHTML = `<div class="olhead"><input type="search" class="olsearch" placeholder="Search" aria-label="Search the outliner" spellcheck="false"></div><div class="oltree" role="tree"></div>`;
    const s = el.querySelector('.olsearch');
    s.oninput = () => {
      olQuery = s.value;
      renderOutliner();
    };
    s.onkeydown = (e) => e.stopPropagation(); // (the drawing's single-key shortcuts stay out of the box)
    bindOutliner(el.querySelector('.oltree'));
  }
  olRows = outlineRows();
  const pick = (r) =>
    r.t === 'driver'
      ? isSelDrv(r.id, r.twin)
      : r.t
        ? isSel(r.t, r.id)
        : r.pan != null
          ? r.pan === activePan
          : r.npc != null
            ? r.npc === activeNpc
            : r.place != null
              ? appMode() !== 'cabinet'
                ? sysIsPicked(r.cab, r.place)
                : r.cab === proj.active && pickedPlace(design) === r.place
              : r.cab != null && appMode() !== 'cabinet'
                ? sysPicks.some((q) => q.cab === r.cab) // (picked with Ctrl + click, besides the panel's)
                : false;
  el.querySelector('.oltree').innerHTML = olRows.length
    ? olRows
        .map((r, i) => {
          const shut = r.shut != null ? r.shut : !(olQuery || '').trim() && !!(UI.olShut || {})[r.k];
          return `<div class="olrow${pick(r) ? ' on' : ''}${r.cur ? ' cur' : ''}" role="treeitem" data-i="${i}" style="--d:${r.d}"${r.fold ? ` aria-expanded="${!shut}"` : ''}><span class="oltw${r.fold ? (shut ? ' shut' : '') : ' none'}"></span><span class="olname"${r.ren ? ' title="Double-click to rename"' : ''}>${esc(r.name)}</span><span class="olnote">${esc(r.note || '')}</span>${r.eye ? `<button class="oleye${r.eye.on ? '' : ' off'}" type="button" title="${r.eye.on ? 'Hide: leave it out of the sound and the picture' : 'Hidden. Click to show it again'}" aria-pressed="${!r.eye.on}">${icon(r.eye.on ? 'eye' : 'eyeoff')}</button>` : ''}</div>`;
        })
        .join('')
    : '<div class="note olnone">Nothing drawn yet.</div>';
}
/** the Outliner's clicks: the arrow folds, a row selects (Shift / Ctrl adds or removes) and the Properties editor
 *  turns to it, a name double-clicked is renamed, the eye hides; hovering an object lights it up in the drawing */
function bindOutliner(tree) {
  const rowOf = (e) => {
    const n = e.target.closest('.olrow');
    return n ? { n, r: olRows[+n.dataset.i] } : null;
  };
  const fold = (r) => {
    if (r.open) {
      // (a System-mode cabinet: folded unless opened)
      UI.olOpen = { ...(UI.olOpen || {}) };
      if (UI.olOpen[r.k]) delete UI.olOpen[r.k];
      else UI.olOpen[r.k] = true;
      saveUI();
      return renderOutliner();
    }
    UI.olShut = { ...(UI.olShut || {}) };
    if (UI.olShut[r.k]) delete UI.olShut[r.k];
    else UI.olShut[r.k] = true;
    saveUI();
    renderOutliner();
  };
  const leaveRoomPick = () => {
    if (!panSel() && !npcSel()) return;
    activePan = null;
    activeNpc = null;
    renderCabTabs();
    refreshLegend();
  };
  // (Shift: a run of rows from the anchor, the last row clicked or Ctrl-clicked, to here; cur: where the arrows are)
  let anchorK = null,
    curK = null;
  const keyOf = (r) => (r && r.t ? r.t + ':' + r.id + (r.twin ? ':t' : '') : null),
    itemOf = (r) => (r.twin ? { t: r.t, id: r.id, twin: true } : { t: r.t, id: r.id }),
    drawn = () => [...tree.querySelectorAll('.olrow')].map((n) => olRows[+n.dataset.i]),
    run = (aK, bK) => {
      const rs = drawn(),
        a = rs.findIndex((r) => keyOf(r) === aK),
        b = rs.findIndex((r) => keyOf(r) === bK);
      if (a < 0 || b < 0) return null;
      return rs
        .slice(Math.min(a, b), Math.max(a, b) + 1)
        .filter((r) => r && r.t)
        .map(itemOf);
    };
  tree.onclick = (e) => {
    const o = rowOf(e);
    if (!o || !o.r) return;
    const r = o.r;
    if (e.target.closest('.oleye')) {
      if (r.eye.fn) r.eye.fn();
      else {
        const b = document.querySelector(r.eye.btn); // (the cabinet bar's own eye does the hiding)
        if (b) b.click();
      }
      return renderOutliner();
    }
    if (e.target.closest('.oltw') && r.fold) return fold(r);
    if (r.t && r.sysCab != null) {
      // a part of a cabinet, picked in System mode: Cabinet mode, editing that cabinet, the part selected
      if (r.sysCab !== proj.active) switchCab(r.sysCab);
      setMode('cabinet');
      sel = [itemOf(r)];
      openTab('props');
      saveUI();
      refreshSide();
      draw();
      return;
    }
    if (r.t) {
      leaveRoomPick();
      const it = itemOf(r),
        k = keyOf(r),
        same = (s) => s.t === it.t && s.id === it.id && !!s.twin === !!it.twin,
        span = e.shiftKey && anchorK && run(anchorK, k);
      if (span) sel = span;
      else if (e.ctrlKey || e.metaKey) sel = sel.some(same) ? sel.filter((s) => !same(s)) : [...sel, it];
      else sel = [it];
      if (!span) anchorK = k;
      curK = k;
      openTab('props');
    } else if (r.pan != null) {
      selectPanel(r.pan);
      openTab('props');
    } else if (r.npc != null) {
      selectNpc(r.npc);
      openTab('props');
    } else if (r.cab != null) {
      leaveRoomPick();
      // (System mode, Shift or Ctrl + click: that cabinet, or copy, picked as well, or let go)
      if (appMode() !== 'cabinet' && (e.ctrlKey || e.metaKey || e.shiftKey))
        return sysToggle(r.cab, r.place != null ? r.place : null);
      sysNoPick = false; // (picked again)
      if (sysPicks.length) sysPicks = [];
      if (!r.cur) switchCab(r.cab);
      // (a copy's row: that copy picked on its own, its place in the Cabinet tab's System panel; the cabinet's own
      // row: the whole cabinet, every copy)
      design.selPlace = r.place != null ? r.place : null;
      sel = [];
      openTab('cabinet');
      if (r.place != null)
        UI.subOpen = [...(Array.isArray(UI.subOpen) ? UI.subOpen : []).filter((k) => k !== 'system'), 'system'];
      sync3d();
    } else if (r.tab) {
      openTab(r.tab);
      saveUI();
      return organizeProps();
    } else return fold(r); // (a kind's row: open or fold it)
    saveUI();
    refreshSide();
    draw();
  };
  // the up and down arrows: the row above or below the selected one that can be selected, as clicking it; with Shift,
  // the run from the anchor grows or shrinks to it
  tree.tabIndex = 0;
  tree.onpointerdown = () => tree.focus({ preventScroll: true });
  tree.onkeydown = (e) => {
    if ((e.key !== 'ArrowUp' && e.key !== 'ArrowDown') || e.target !== tree) return;
    e.preventDefault();
    e.stopPropagation(); // (not the drawing's nudge)
    const rows = [...tree.querySelectorAll('.olrow')],
      can = (n) => {
        const r = olRows[+n.dataset.i];
        return r && (r.t || r.pan != null || r.npc != null);
      },
      // (the selected row from the selection itself, not the drawn rows: they may not be redrawn yet)
      on = rows.findIndex((n) => {
        const r = olRows[+n.dataset.i];
        return (
          r &&
          (r.t
            ? sel.some((q) => q.t === r.t && q.id === r.id)
            : r.pan != null
              ? r.pan === activePan
              : r.npc != null && r.npc === activeNpc)
        );
      }),
      dir = e.key === 'ArrowDown' ? 1 : -1,
      // (where the arrows were, while it is still selected: a pick elsewhere starts again from the selection)
      held = new Set(sel.map((q) => q.t + ':' + q.id + (q.twin ? ':t' : ''))),
      at = held.has(curK) ? rows.findIndex((n) => keyOf(olRows[+n.dataset.i]) === curK) : -1;
    if (!held.has(anchorK)) anchorK = null;
    let i = at >= 0 ? at : on < 0 ? (dir > 0 ? -1 : rows.length) : on;
    const from = rows[i] && keyOf(olRows[+rows[i].dataset.i]); // (the row the arrows start from)
    for (i += dir; i >= 0 && i < rows.length && !can(rows[i]); i += dir);
    if (i < 0 || i >= rows.length) return;
    const r = olRows[+rows[i].dataset.i];
    if (e.shiftKey && r && r.t) {
      const k = keyOf(r);
      if (!anchorK) anchorK = from || k;
      curK = k;
      sel = run(anchorK, k) || [itemOf(r)];
      openTab('props');
      saveUI();
      refreshSide();
      draw();
    } else rows[i].click();
    const n = tree.querySelectorAll('.olrow')[i];
    if (n) n.scrollIntoView({ block: 'nearest' });
    tree.focus({ preventScroll: true });
  };
  tree.ondblclick = (e) => {
    const o = rowOf(e);
    if (!o || !o.r || !o.r.ren || !e.target.closest('.olname')) return;
    const r = o.r,
      span = o.n.querySelector('.olname'),
      inp = document.createElement('input');
    inp.className = 'olren';
    inp.value = r.ren.get();
    span.replaceWith(inp);
    inp.focus();
    inp.select();
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const v = inp.value.trim();
      inp.remove();
      if (keep && v !== r.ren.get()) {
        commit();
        r.ren.set(v);
        changed();
      }
      renderOutliner();
    };
    inp.onkeydown = (ev) => {
      ev.stopPropagation();
      if (ev.key === 'Enter') finish(true);
      if (ev.key === 'Escape') finish(false);
    };
    inp.onblur = () => finish(true);
  };
  tree.onpointerover = (e) => {
    const o = rowOf(e),
      h = o && o.r && o.r.t && (o.r.sysCab == null || o.r.sysCab === proj.active) ? { t: o.r.t, id: o.r.id } : null;
    if ((hover && hover.t) === (h && h.t) && (hover && hover.id) === (h && h.id)) return;
    hover = h;
    draw();
  };
  tree.onpointerleave = () => {
    hover = null;
    draw();
  };
}
// ---------------------------------------------------------------- the Properties editor

var propsQueued = false,
  lastSelKey = null; // (the selection last time: a new one brings Properties forward; none, as the app opens, Cabinet)
/** sections change often (every redraw of the graph's settings, every inspector): sort them into the tabs once, after
 *  the code that changed them has finished */
/** The side panel's scroll positions, kept through every rebuild. A change rebuilds its contents (the inspector's
 *  parts, then the tabs: organizeProps), and while a page is short the browser drops its scroll to the top. So where
 *  each was scrolled to is noted as it is scrolled (not the browser's own drops: those come just after a rebuild),
 *  and put back after each rebuild and again once it has laid out. */
var SIDE_SCROLLERS = '#propsEd, #propsEd .pmid, #propsEd .ppage, #propsEd .oltree', // (var: in use at start-up)
  sideScrollAt = new Map(), // key -> scrollTop, as last scrolled
  sideRebuiltAt = 0, // (when the panel was last rebuilt: scrolls just after are the browser's, not the user's)
  sideUserAt = 0; // (the wheel, a key or a press last: a scroll right after one is the user's, rebuild or not)
for (const t of ['wheel', 'keydown', 'pointerdown', 'touchmove'])
  document.addEventListener(
    t,
    () => {
      sideUserAt = performance.now();
    },
    { capture: true, passive: true },
  );
function sideScrollKey(el) {
  if (el.id) return '#' + el.id;
  const c = el.classList.contains('pmid') ? 'mid' : el.classList.contains('oltree') ? 'ol' : 'page';
  return c + ':' + (el.dataset.sub || el.dataset.tab || '');
}
document.addEventListener(
  'scroll',
  (e) => {
    const el = e.target;
    if (!(el instanceof Element) || !el.matches(SIDE_SCROLLERS)) return;
    const now = performance.now(),
      key = sideScrollKey(el),
      v = sideScrollAt.get(key);
    // just after a rebuild a scroll is the browser's (a page cut short drops it), unless the user has just scrolled and
    // the page is long enough for where it was (the graph redrawing a dancer's ears rebuilds it a few times a second)
    if (
      now - sideRebuiltAt < 300 &&
      !(now - sideUserAt < 500 && (v == null || v <= el.scrollHeight - el.clientHeight + 1))
    )
      return;
    sideScrollAt.set(key, el.scrollTop);
  },
  true,
);
/** the side panel is being rebuilt: its scroll positions are put back after (now, and once it has laid out) */
function keepSideScroll() {
  sideRebuiltAt = performance.now();
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      restoreSideScroll();
    }),
  );
}
function restoreSideScroll() {
  if (!sideScrollAt || !sideScrollAt.size) return;
  sideRebuiltAt = performance.now();
  for (const el of document.querySelectorAll(SIDE_SCROLLERS)) {
    const v = sideScrollAt.get(sideScrollKey(el));
    if (v != null && Math.abs(el.scrollTop - v) > 1) el.scrollTop = v;
  }
}
function scheduleProps() {
  if (propsQueued) return;
  propsQueued = true;
  queueMicrotask(() => {
    propsQueued = false;
    organizeProps();
  });
}
/** the tabs, widest scope first: [key, name, icon, group] (a line between the groups) */
function propTabs() {
  const room = appMode() !== 'cabinet';
  return [
    ['graph', 'Graph', '', 0],
    ['outliner', 'Outliner', '', 0],
    ['system', 'System', 'system', 0],
    ['mic', room ? 'Room and mic' : 'Mic', room ? 'room' : 'mic', 0],
    ['cabinet', 'Cabinet', '', 1],
    ['props', 'Properties', '', 1],
    ['dsp', 'DSP', 'dsp', 1],
    ['results', 'Results', '', 2],
  ];
}
/** what the Object tab shows, in words: the selection's kind (its panel's name) and name (in the header) */
function objWords() {
  const pq = panSel() || npcSel();
  if (pq) return { kind: panSel() ? KIND(pq).label : 'Mic', name: pq.name || (panSel() ? KIND(pq).label : 'Mic') };
  if (sel.length > 1) return { kind: 'Selection', name: sel.length + ' objects' };
  const h = $('insp') && $('insp').querySelector('h3'),
    name = h && h.firstChild ? h.firstChild.textContent.trim() : '',
    kind = {
      panel: 'Board',
      arc: 'Curved board',
      driver: 'Driver',
      tube: 'Round port',
      path: 'Air path',
      boundary: 'Boundary',
      fill: 'Fiberglass fill',
      lining: 'Fiberglass lining',
      feet: 'Feet',
    }[sel[0] && sel[0].t];
  if (!sel.length) return { kind: 'Nothing selected', name: '' };
  return { kind: kind || name || 'Properties', name: name || kind || '' };
}
function organizeProps() {
  const ed = $('propsEd');
  if (!ed) return;
  keepSideScroll(); // (rebuilt: its scroll positions put back after)
  if (!layoutReset) {
    // (the app opens with the default arrangement, whatever it was dragged to last time)
    layoutReset = true;
    UI.ptabTree = DEFAULT_TABS();
    UI.ptabCap = {};
    UI.subTree = { ...(UI.subTree || {}), cabinet: DEFAULT_CAB_SUBS() };
    // (the Room and mic tab: Microphone above Room, both open)
    UI.subTree.mic = { dir: 'col', kids: [['mic'], ['room']] };
    UI.shut = { ...(UI.shut || {}), mic: false, room: false };
    UI.subPin = { ...(UI.subPin || {}), cabinet: 'results' }; // (Results pinned to the Cabinet tab's bottom: in view, the rest scrolling above it)
  }
  renderOutliner();
  // the field being typed in keeps the keyboard (moving it about would take it away)
  const fo = document.activeElement,
    fsel = fo && /^(text|search|number)$/.test(fo.type) ? [fo.selectionStart, fo.selectionEnd] : null;
  // 1. every section back out of sight (a panel lifted out of its inspector to be arranged goes back into it first)
  for (const pn of [...ed.querySelectorAll('.ppanel')])
    if (pn._ph) {
      if (pn._ph.parentNode) pn._ph.replaceWith(pn);
      else pn.remove(); // (its inspector has been redrawn: this is an old copy)
      pn._ph = null;
    }
  for (const el of [...ed.querySelectorAll('.pbody > [data-home="legend2"]')]) $('legend2').appendChild(el);
  for (const id of [
    'sideTop',
    'outliner',
    'stats',
    'cabInsp',
    'sysInsp',
    'insp',
    'ptabNote-dsp',
    'ptabNote-mic',
    'ptabNote-system',
  ])
    if ($(id)) $('foldHome').appendChild($(id));
  // 2. each section to its tab and its panel (at: its place on the page)
  const take = (id) => {
    const e = $(id);
    return e && !e.hidden ? e : null;
  };
  const roomPick = !!(panSel() || npcSel()),
    P = [];
  for (const el of [...$('legend2').children]) {
    el.dataset.home = 'legend2';
    const ttl = ((el.querySelector('.tunettl') || {}).textContent || '').trim(),
      bar = el.dataset.bar;
    if (el.dataset.pick) P.push({ tab: 'props', key: 'r-' + ttl, title: ttl || 'Properties', el });
    else if (el.classList.contains('dspbar')) P.push({ tab: 'dsp', key: 'dsp', title: 'Crossover and EQ', el });
    else if (bar === 'target') {
      // the target curve's buttons go in the DSP panel's left column, under Flat EQ / Bypass all; without a DSP
      // panel they keep one of their own
      const head = $('legend2').querySelector('.dspbar .dsphead');
      if (head) {
        let box = head.querySelector('.tgtools');
        if (!box) head.insertAdjacentHTML('beforeend', '<div class="tgtools" title="The target curve"></div>');
        box = head.querySelector('.tgtools');
        for (const n of [...el.childNodes]) if (!(n.classList && n.classList.contains('tunettl'))) box.appendChild(n);
      } else if (el.childElementCount > 1) P.push({ tab: 'dsp', key: 'target', title: 'Target curve', el, at: 1 });
    } else if (bar === 'mic') P.push({ tab: 'mic', key: 'mic', title: 'Mic', el });
    else if (bar === 'room')
      P.push({ tab: 'mic', key: 'room', title: 'Room', el }); // (its own sub-tab beside Microphone)
    else if (ttl === 'Box modes') P.push({ tab: 'cabinet', key: 'modes', title: 'Box modes', el, at: 11, fam: 'cab' });
    else if (ttl) P.push({ tab: 'x:' + ttl, key: 'x-' + ttl, title: ttl, el });
  }
  P.push({ tab: 'graph', el: $('sideTop'), bare: true }); // (the graph, its tabs and the lines under it)
  if (take('outliner')) P.push({ tab: 'outliner', el: $('outliner'), bare: true });
  // the cabinet's own settings: the Cabinet tab; what is selected: the Properties tab
  // Results: a sub-tab of the Cabinet tab
  if (take('stats')) P.push({ tab: 'cabinet', key: 'results', title: 'Results', el: $('stats'), at: 10, fam: 'cab' });
  if (take('cabInsp')) P.push({ tab: 'cabinet', el: $('cabInsp'), bare: true, at: 12, fam: 'cab' }); // (it has panels of its own)
  if (take('sysInsp')) P.push({ tab: 'system', key: 'stack', title: 'Place in the stack', el: $('sysInsp') });
  if (take('insp') && !roomPick)
    // (always there: with nothing selected it says how to select something)
    P.push(
      $('insp').querySelector(':scope > .ppanel')
        ? { tab: 'props', el: $('insp'), bare: true } // (an inspector with panels of its own: a driver's)
        : { tab: 'props', key: 'obj', title: objWords().kind, el: $('insp') },
    );
  // 3. the tabs, laid out as a tree of splits (UI.ptabTree): a split is { dir: 'col' (stacked) | 'row' (side by
  // side), kids }, a leaf is a group of tab keys (a row of tabs with its open tab's page below; the open ones in
  // UI.ptabOpen). A tab not placed yet joins the first group that isn't the Outliner; the Outliner starts on top.
  // a tab closed with its x (or unticked under View → Side panel) is left out
  // a tab ticked under View → Side panel always shows: with nothing to show yet, a line saying why
  {
    const why = {
      dsp: UI.showDsp && 'Add a driver first.',
      mic: UI.showMic && 'Add a driver first.',
      system: UI.showSys !== false && appMode() !== 'cabinet' && 'Select a cabinet.',
    };
    for (const [k, w] of Object.entries(why)) {
      if (!w || P.some((p) => p.tab === k)) continue;
      let el = $('ptabNote-' + k);
      if (!el) {
        el = document.createElement('div');
        el.id = 'ptabNote-' + k;
        el.className = 'note';
        $('foldHome').appendChild(el);
      }
      el.textContent = w;
      P.push({ tab: k, el, bare: true });
    }
  }
  const closed = { graph: UI.showGraph === false, props: UI.showProps === false, cabinet: UI.showCab === false };
  for (let i = P.length - 1; i >= 0; i--) if (closed[P[i].tab]) P.splice(i, 1);
  const tabs = [
      ...propTabs(),
      ...[...new Set(P.filter((p) => p.tab.startsWith('x:')).map((p) => p.tab))].map((t) => [t, t.slice(2), '', 3]),
    ].filter((t) => P.some((p) => p.tab === t[0])),
    name = new Map(tabs.map((t) => [t[0], t[1]]));
  let tree =
    UI.ptabTree ||
    (UI.ptabGrid
      ? { dir: 'col', kids: UI.ptabGrid.map((row) => (row.length > 1 ? { dir: 'row', kids: row } : row[0])) }
      : UI.ptabRows
        ? { dir: 'col', kids: UI.ptabRows.map((r) => r) } // (the layouts of before)
        : DEFAULT_TABS());
  tree = JSON.parse(JSON.stringify(tree));
  for (const g of leaves(tree)) {
    const ks = g.map((k) => (k === 'object' ? 'props' : k)); // (the Object tab of before)
    g.splice(0, g.length, ...ks.filter((k, i) => name.has(k) && ks.indexOf(k) === i));
  }
  const placed = (k) => leaves(tree).some((g) => g.includes(k));
  if (tree.dir !== 'col') tree = { dir: 'col', kids: [tree] };
  if (name.has('outliner') && !placed('outliner')) tree.kids.unshift(['outliner']);
  if (!placed('graph')) tree.kids.unshift(['graph']); // (the graph starts on top, in a row of its own)
  // the Cabinet tab, new beside Properties, joins it (the layouts of before had one Properties tab for both)
  if (name.has('cabinet') && !placed('cabinet')) {
    const g = leaves(tree).find((q) => q.includes('props'));
    if (g) g.splice(g.indexOf('props'), 0, 'cabinet');
  }
  if (name.has('results') && !placed('results')) tree.kids.push(['results']); // (Results starts in a row of its own, last)
  for (const t of tabs)
    if (!placed(t[0])) {
      const g = leaves(tree).find((q) => q.length && !q.includes('outliner') && !q.includes('results'));
      if (g) g.push(t[0]);
      else tree.kids.push([t[0]]);
    }
  tree = tidyTree(tree) || { dir: 'col', kids: [] };
  if (Array.isArray(tree) || tree.dir !== 'col') tree = { dir: 'col', kids: [tree] }; // (the whole is always a stack)
  // the app opens with the Graph in front in its group (the Outliner, or whatever shares it, behind)
  if (!graphFronted) {
    graphFronted = true;
    const g = leaves(tree).find((q) => q.includes('graph'));
    if (g) UI.ptabOpen = [...(Array.isArray(UI.ptabOpen) ? UI.ptabOpen : []).filter((k) => !g.includes(k)), 'graph'];
  }
  // a new selection brings the Properties tab to the front of its group; with nothing selected, the Cabinet
  const selKey = roomPick ? 'r' + activePan + '/' + activeNpc : sel.map((q) => q.t + q.id).join();
  if (selKey !== lastSelKey) {
    lastSelKey = selKey;
    const want = selKey ? 'props' : 'cabinet',
      g = leaves(tree).find((q) => q.includes(want));
    if (g) UI.ptabOpen = [...(Array.isArray(UI.ptabOpen) ? UI.ptabOpen : []).filter((k) => !g.includes(k)), want];
  }
  const openSet = Array.isArray(UI.ptabOpen) ? UI.ptabOpen : [],
    openOf = (g) => g.find((k) => openSet.includes(k)) || (g.includes('cabinet') ? 'cabinet' : g[0]);
  // 4. drawn: each split a flex box, each group its tabs (whose settings they are at the end) and its page
  // each page keeps its scroll position through the rebuild
  for (const pg of ed.querySelectorAll('.ppage')) pageTop[pg.dataset.sub || pg.dataset.tab] = pg.scrollTop;
  const top = ed.scrollTop,
    midTop = (ed.querySelector('.pmid') || {}).scrollTop || 0,
    html = (n, path, style) =>
      Array.isArray(n)
        ? `<div class="pgroup${(UI.ptabMin || []).some((k) => n.includes(k)) ? ' min' : ''}${
            // (the row with the Graph or Outliner locked to the top of the side panel, Results' to the bottom)
            path.indexOf('.') < 0 && n.some((k) => k === 'graph' || k === 'outliner') ? ' g-top' : ''
          }${path.indexOf('.') < 0 && n.includes('results') ? ' g-bottom' : ''}" data-path="${path}"${
            // (a stacked row is as tall as its open tab holds; its line dragged up caps that tab lower: UI.ptabCap)
            // (the Graph: as tall as dragged, taller or shorter, its plot taking up the difference)
            (UI.ptabCap || {})[openOf(n)]
              ? ` style="${openOf(n) === 'graph' ? 'height' : 'max-height'}: ${UI.ptabCap[openOf(n)]}px"`
              : style || ''
          }><div class="ptabs" role="tablist">${n
            .map(
              (k) =>
                `<button class="ptab${k === openOf(n) ? ' on' : ''}" type="button" role="tab" data-tab="${esc(k)}" title="Click to open. Drag: onto tabs to join them; onto any side of a page to sit on that side of it" aria-selected="${k === openOf(n)}">${esc(name.get(k))}${k === openOf(n) ? ctxHtml(k) : ''}${TAB_SWITCH[k] ? `<span class="ptabx" title="Close ${esc(name.get(k))} (View → Side panel brings it back)" aria-label="Close ${esc(name.get(k))}">×</span>` : ''}</button>`,
            )
            .join('')}</div><div class="ppage" data-tab="${esc(openOf(n))}" data-sub="${esc(openOf(n))}"></div></div>`
        : `<div class="psplit ${n.dir}" data-path="${path}"${style || ''}>${midWrap(
            n,
            path,
            n.kids.map((c, i) => [
              i ? `<div class="psash" data-path="${path}" data-i="${i - 1}" title="Drag to resize"></div>` : '',
              html(
                c,
                path === '' ? String(i) : path + '.' + i,
                n.dir === 'row' && n.sizes && n.sizes.length === n.kids.length && n.sizes[i] != null
                  ? ` style="flex: ${n.sizes[i]} 1 0px"`
                  : '', // (stacked rows: as tall as they hold)
              ),
            ]),
          )}</div>`,
    // the side panel's stack: the rows between the top one (Graph, Outliner) and the bottom one (Results) in a box of
    // their own that scrolls, so its scroll bar runs only beside them (the lines on its two ends stay outside it)
    midWrap = (n, path, parts) => {
      const flat = () => parts.map(([s, h]) => s + h).join('');
      if (path !== '' || n.dir !== 'col') return flat();
      const isTop = (c) => Array.isArray(c) && c.some((k) => k === 'graph' || k === 'outliner'),
        a = isTop(n.kids[0]) ? 1 : 0,
        b =
          Array.isArray(n.kids[n.kids.length - 1]) && n.kids[n.kids.length - 1].includes('results')
            ? n.kids.length - 1
            : n.kids.length;
      if (b - a < 1 || (a === 0 && b === n.kids.length)) return flat();
      const mid = parts
        .slice(a, b)
        .map(([s, h], j) => (j ? s + h : h))
        .join('');
      return (
        parts
          .slice(0, a)
          .map(([s, h]) => s + h)
          .join('') +
        parts[a][0] +
        `<div class="psplit col pmid">${mid}</div>` +
        parts
          .slice(b)
          .map(([s, h]) => s + h)
          .join('')
      );
    };
  ed.innerHTML = html(tree, '');
  ed.querySelectorAll('.ppage').forEach((page) => {
    for (const p of P.filter((q) => q.tab === page.dataset.tab).sort((a, b) => (a.at ?? 5) - (b.at ?? 5))) {
      if (p.bare) {
        page.appendChild(p.el);
        continue;
      }
      page.insertAdjacentHTML('beforeend', pnl(p.key, esc(p.title), ''));
      page.lastElementChild.querySelector('.pbody').appendChild(p.el);
    }
    // which family each panel is in (the cabinet's, or the selection's): a family starts its own group of sub-tabs
    for (const p of P.filter((q) => q.tab === page.dataset.tab)) {
      const pns = p.bare ? [...p.el.querySelectorAll(':scope > .ppanel')] : [p.el.closest('.ppanel')];
      for (const pn of pns) if (pn) pn.dataset.fam = p.fam || 'own';
    }
    arrangePanels(page);
  });
  treeNow = tree;
  // (the Graph as tall as dragged, but never so short its plot is under half its default: a height kept from before)
  {
    const pg = ed.querySelector('.ppage[data-tab="graph"]'),
      g = pg && pg.parentElement,
      cr = pg && pg.querySelector('.chartrow');
    if (g && cr && g.style.height) {
      const over = pg.scrollHeight - pg.clientHeight; // (what doesn't fit: the plot is at its least, 145 px)
      if (over > 1) g.style.height = g.getBoundingClientRect().height + over + 'px';
    }
  }
  ed.scrollTop = top;
  if (ed.querySelector('.pmid')) ed.querySelector('.pmid').scrollTop = midTop;
  for (const pg of ed.querySelectorAll('.ppage')) pg.scrollTop = pageTop[pg.dataset.sub || pg.dataset.tab] || 0;
  restoreSideScroll(); // (where they were before the change's rebuild, when one is under way)
  if (fo && fo !== document.activeElement && fo.isConnected) {
    fo.focus({ preventScroll: true });
    if (fsel) fo.setSelectionRange(fsel[0], fsel[1]);
  }
  bindProps();
}
/** the group just above a line in a stack (the scrolling box's last one, for the line under that box), else null */
function groupAbove(sh) {
  let g = sh.previousElementSibling;
  if (g && g.classList.contains('pmid')) g = g.lastElementChild;
  return g && g.classList.contains('pgroup') ? g : null;
}
var layoutReset = false,
  lastTabClick = {}, // (the last tab clicked, and when: two quick clicks fold its group)
  graphFronted = false, // (the Graph brought to the front once, as the app opens)
  treeNow = null,
  pageTop = {}; // each page's scroll position
/** a page's panels as sub-tabs: each group a column of word tabs on its left and the open one's settings beside them;
 *  the groups stacked or side by side as you arranged them (UI.subTree[tab]: a tree of splits like the tabs', its leaves
 *  groups of panel keys; the open ones in UI.subOpen). A panel not placed yet joins the group of the one before it. */
function arrangePanels(page) {
  const els = [...page.querySelectorAll('.ppanel')];
  if (!els.length) return;
  const byKey = new Map(els.map((e) => [e.dataset.k, e])),
    order = els.map((e) => e.dataset.k);
  // a panel lifted out of its inspector leaves a marker in its place: it goes back there, unless the inspector has
  // drawn itself afresh meanwhile (the marker gone), when it is an old copy and is dropped
  for (const e of els)
    if (e.parentElement !== page && !e.parentElement.closest('.pl-split')) {
      e._ph = document.createComment('panel ' + e.dataset.k);
      e.parentElement.insertBefore(e._ph, e);
    }
  let T = JSON.parse(
    JSON.stringify((UI.subTree || {})[page.dataset.sub || page.dataset.tab] || { dir: 'col', kids: [] }),
  );
  const walk = (n) => {
    if (Array.isArray(n)) return n.filter((k) => byKey.has(k));
    n.kids = n.kids.map(walk);
    return n;
  };
  T = walk(T);
  if (Array.isArray(T) || T.dir !== 'col') T = { dir: 'col', kids: [T] };
  // a panel not placed yet joins the group of the one before it in its own family (the cabinet's, or the selection's),
  // else starts a group at the end
  const fam = (k) => byKey.get(k).dataset.fam || '';
  order.forEach((k, i) => {
    if (pLeaves(T).includes(k)) return;
    const prev = order
        .slice(0, i)
        .reverse()
        .find((q) => fam(q) === fam(k) && pLeaves(T).includes(q)),
      g = prev ? pGroupOf(T, prev) : null;
    if (g) g.splice(g.indexOf(prev) + 1, 0, k);
    else T.kids.push([k]);
  });
  T = pTidy(T);
  if (Array.isArray(T) || T.dir !== 'col') T = { dir: 'col', kids: [T] };
  const opens = Array.isArray(UI.subOpen) ? UI.subOpen : [],
    build = (n, path) => {
      const box = document.createElement('div');
      if (!Array.isArray(n)) {
        box.className = 'pl-split ' + n.dir;
        n.kids.forEach((c, i) => box.appendChild(build(c, path === '' ? String(i) : path + '.' + i)));
        return box;
      }
      const o = n.find((k) => opens.includes(k)) || n[0];
      // the group pinned to the bottom of its tab: it stays in view, the rest scrolls above it
      box.className = 'sgroup' + (n.includes(subPinOf(page.dataset.sub || page.dataset.tab)) ? ' pinned' : '');
      box.dataset.path = path;
      box.innerHTML = `<div class="stabs" role="tablist">${n
        .map(
          (k) =>
            `<button class="stab${k === o ? ' on' : ''}" type="button" role="tab" data-sk="${esc(k)}" aria-selected="${k === o}" title="Click to show. Drag: onto other tabs to join them; onto a side of a page to sit on that side of it">${byKey.get(k).querySelector('.phead').textContent}</button>`,
        )
        .join('')}</div><div class="sbody"></div>`;
      for (const k of n) {
        const pn = byKey.get(k);
        pn.classList.toggle('soff', k !== o);
        box.querySelector('.sbody').appendChild(pn);
      }
      return box;
    };
  const root = build(T, '');
  page.appendChild(root);
  // a pinned group sits below the scrolling part, so the scroll bar runs only beside what scrolls
  const pin = root.querySelector(':scope > .sgroup.pinned');
  if (pin) page.appendChild(pin);
  page._ptree = T;
}
/** the sub-tab pinned to the bottom of tab k: the user's (null or none: none) */
function subPinOf(k) {
  const p = UI.subPin || {};
  return k in p ? p[k] : undefined;
}
/** the groups of a sub-tab tree, and the group a key is in */
function pGroups(n) {
  return Array.isArray(n) ? [n] : n.kids.flatMap(pGroups);
}
function pGroupOf(n, k) {
  return pGroups(n).find((g) => g.includes(k)) || null;
}
/** in a sub-tab tree: its keys; without empty groups or splits of one */
function pLeaves(n) {
  return pGroups(n).flat();
}
function pTidy(n) {
  if (Array.isArray(n)) return n.length ? n : null;
  const kids = n.kids
    .map(pTidy)
    .filter(Boolean)
    .flatMap((c) => (!Array.isArray(c) && c.dir === n.dir ? c.kids : [c]));
  return !kids.length ? null : kids.length === 1 ? kids[0] : { dir: n.dir, kids };
}
/** the side panel's layout each time the app opens: Graph and Outliner on top, then DSP, System and Mic, then
 *  Properties, then Cabinet (its sub-tabs stacked: System, Build, Acoustics, Config, and Results pinned to its bottom) */
function DEFAULT_TABS() {
  return {
    dir: 'col',
    kids: [['graph', 'outliner'], ['dsp', 'system', 'mic'], ['props'], ['cabinet']],
  };
}
function DEFAULT_CAB_SUBS() {
  return { dir: 'col', kids: [['system'], ['build'], ['acoustics'], ['config'], ['results']] };
}
/** each tab's switch in UI (View → Side panel), which its x turns off */
var TAB_SWITCH = {
  graph: 'showGraph',
  outliner: 'showList',
  dsp: 'showDsp',
  props: 'showProps',
  cabinet: 'showCab',
  system: 'showSys',
  mic: 'showMic',
};
/** bring tab k to the front in its group */
function openTab(k) {
  const g = (treeNow && leaves(treeNow).find((q) => q.includes(k))) || [k];
  UI.ptabOpen = [...(Array.isArray(UI.ptabOpen) ? UI.ptabOpen : []).filter((q) => !g.includes(q)), k];
}
/** the groups (leaves) of a layout tree, top-left to bottom-right */
function leaves(n) {
  return Array.isArray(n) ? [n] : n.kids.flatMap(leaves);
}
/** a layout tree without empty groups, and without splits of one (their one part takes their place) */
function tidyTree(n) {
  if (Array.isArray(n)) return n.length ? n : null;
  const kids = n.kids
    .map(tidyTree)
    .filter(Boolean)
    .flatMap((c) => (!Array.isArray(c) && c.dir === n.dir ? c.kids : [c]));
  if (!kids.length) return null;
  if (kids.length === 1) return kids[0];
  const t = { dir: n.dir, kids };
  if (n.sizes && n.sizes.length === kids.length && kids.length === n.kids.length) t.sizes = n.sizes; // (sizes you dragged)
  return t;
}
/** at the end of a row of tabs: what its open tab's settings belong to (the tab itself already says what they are) */
function ctxHtml(tab) {
  const cab = design.name || 'Untitled',
    line = (a, extra) => `<span class="pctx">${a ? `<span>${esc(a)}</span>` : ''}${extra || ''}</span>`;
  if (tab === 'system') return line(proj.cabs.length + (proj.cabs.length > 1 ? ' cabinets' : ' cabinet'));
  if (tab === 'mic' || tab === 'outliner' || tab === 'graph') return line('');
  if (tab === 'dsp' || tab === 'cabinet') return line(cab);
  if (tab === 'props') {
    if (!sel.length && !panSel() && !npcSel()) return line('');
    const pill = $('insp') && $('insp').querySelector('h3 .pill');
    return line(objWords().name, pill && !panSel() && !npcSel() ? pill.outerHTML : '');
  }
  return line('');
}
/** the tabs and the panels' headers (bound once: the rows are rebuilt often, their parent is not) */
function bindProps() {
  const ed = $('propsEd');
  if (ed.dataset.bound) return;
  ed.dataset.bound = '1';
  // click a tab: open it. Drag it onto a row of tabs to join them there; onto a page, near one of its four sides (the
  // outer quarter), to sit on that side of it; into the middle of a page to join its tabs; below everything for a new
  // row at the very bottom
  const target = (ev, b, skip) => {
    // the outside edge (8 px) of a stack or a row of groups: on that side of the whole of it (innermost first)
    for (const sp of [...ed.querySelectorAll('.psplit:not(.pmid)')].reverse()) {
      if (skip && sp.contains(skip) && [...sp.children].filter((c) => !c.classList.contains('psash')).length < 2)
        continue;
      const r = sp.getBoundingClientRect();
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) continue;
      const side = [
        ['left', ev.clientX - r.left],
        ['right', r.right - ev.clientX],
        ['above', ev.clientY - r.top],
        ['under', r.bottom - ev.clientY],
      ].sort((a, c) => a[1] - c[1])[0];
      if (side[1] < 8) return { path: sp.dataset.path, el: sp, how: side[0] };
    }
    for (const g of ed.querySelectorAll('.pgroup')) {
      if (g === skip) continue; // (a group dragged by its strip doesn't land on itself)
      const bar = g.querySelector('.ptabs').getBoundingClientRect(),
        r = g.getBoundingClientRect(),
        at = { path: g.dataset.path, el: g };
      if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top - 4 || ev.clientY > r.bottom + 4) continue;
      if (ev.clientY <= bar.bottom + 4) {
        if (ev.clientY < bar.top + 3) return { ...at, how: 'above' }; // (a row's very top edge)
        const others = [...g.querySelectorAll('.ptab')].filter((t) => t !== b);
        // the empty end of the row, past its last tab: beside the group, on its right
        const lastTab = others[others.length - 1];
        if (lastTab && ev.clientX > lastTab.getBoundingClientRect().right + 24) return { ...at, how: 'right' };
        let i = others.findIndex((t) => {
          const q = t.getBoundingClientRect();
          return ev.clientX < q.left + q.width / 2;
        });
        return { ...at, how: 'in', i: i < 0 ? others.length : i };
      }
      const fx = (ev.clientX - r.left) / r.width,
        fy = (ev.clientY - bar.bottom) / Math.max(1, r.bottom - bar.bottom),
        near = [
          ['left', fx],
          ['right', 1 - fx],
          ['above', fy],
          ['under', 1 - fy],
        ].sort((a, c) => a[1] - c[1])[0];
      return { ...at, how: near[1] < 0.25 ? near[0] : 'in', i: 1e9 };
    }
    const last = ed.lastElementChild && ed.lastElementChild.getBoundingClientRect();
    return last && ev.clientY > last.bottom - 4 ? { how: 'below' } : null;
  };
  const marks = ['drop-left', 'drop-right', 'drop-in', 'drop-above', 'drop-under'],
    mark = (t) => {
      ed.querySelectorAll('.pgroup, .psplit').forEach((g) => g.classList.remove(...marks));
      ed.classList.toggle('drop-below', !!t && t.how === 'below');
      if (t && t.el) t.el.classList.add('drop-' + t.how);
    };
  // the line between two groups (or stacks of them): drag it to give one more room and the other less
  ed.addEventListener('pointerdown', (e) => {
    const sh = e.target.closest('.psash');
    if (!sh || e.button !== 0) return;
    e.preventDefault();
    const box = sh.parentElement,
      row = box.classList.contains('row'),
      parts = [...box.children].filter((c) => !c.classList.contains('psash')),
      i = +sh.dataset.i,
      size = (c) => (row ? c.getBoundingClientRect().width : c.getBoundingClientRect().height),
      px = parts.map(size),
      // (a stacked row: no taller than its open tab holds)
      grp = !row ? groupAbove(sh) : null,
      tabK = grp && (grp.querySelector(':scope > .ptabs .ptab.on') || {}).dataset,
      mh = grp ? grp.style.maxHeight : '';
    if (!row && !grp) return; // (a stack of rows above the line: each sizes itself)
    // (the Graph: its plot, with the Power column beside it, stretched or squeezed to fit: taller than its default
    // 290 px, or down to half that)
    const graph = !!tabK && tabK.tab === 'graph',
      cr = graph && grp.querySelector('.chartrow'),
      gMin = cr ? grp.getBoundingClientRect().height - cr.getBoundingClientRect().height + 145 : 60;
    if (grp) grp.style.maxHeight = 'none';
    const nat = grp ? (graph ? Infinity : grp.getBoundingClientRect().height) : 0;
    if (grp && !graph) grp.style.maxHeight = mh;
    const p0 = row ? e.clientX : e.clientY,
      pair = px[i] + px[i + 1];
    const start = px[i], // (every move measured from where the drag began: the line stays under the pointer)
      mv = (ev) => {
        if (!row) {
          // (stacked rows: the one above the line as tall as dragged, the rows below moved down or up with it; the
          // panel scrolls)
          px[i] = Math.max(gMin, Math.min(nat, start + ev.clientY - p0));
          if (graph) grp.style.height = px[i] + 'px';
          else grp.style.maxHeight = px[i] + 'px';
          return;
        }
        const a = Math.max(60, Math.min(pair - 60, start + ev.clientX - p0));
        px.splice(i, 2, a, pair - a);
        parts.forEach((c, k) => (c.style.flex = `0 0 ${px[k]}px`));
      },
      up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        if (!row) {
          const k = tabK && tabK.tab;
          if (k) {
            UI.ptabCap = { ...(UI.ptabCap || {}) };
            if (px[i] >= nat - 2) delete UI.ptabCap[k];
            else UI.ptabCap[k] = Math.round(px[i]);
            saveUI();
          }
          return;
        }
        const T = JSON.parse(JSON.stringify(treeNow)),
          path = sh.dataset.path,
          node = path === '' ? T : path.split('.').reduce((n, k) => n.kids[+k], T);
        node.sizes = px.map((v) => Math.round(v));
        UI.ptabTree = T;
        saveUI();
        if (row) parts.forEach((c, k) => (c.style.flex = `${px[k]} 1 0px`)); // (shares again when the panel resizes)
      };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  // a double-click on the line under a stacked row: back to as tall as it holds
  ed.addEventListener('dblclick', (e) => {
    const sh = e.target.closest('.psash');
    if (!sh || sh.parentElement.classList.contains('row')) return;
    const g = groupAbove(sh),
      on = g && g.querySelector(':scope > .ptabs .ptab.on');
    if (!on || !(UI.ptabCap || {})[on.dataset.tab]) return;
    UI.ptabCap = { ...UI.ptabCap };
    delete UI.ptabCap[on.dataset.tab];
    saveUI();
    organizeProps();
  });
  // a tab, or the empty strip beside a group's tabs (the whole group, every tab in it, moves together)
  ed.addEventListener('pointerdown', (e) => {
    const tb = e.target.closest('.ptab'),
      strip = !tb && e.target.closest('.ptabs');
    if ((!tb && !strip) || e.button !== 0) return;
    if (tb && e.target.closest('.ptabx')) {
      // its x: the tab closes (as unticking it under View → Side panel)
      e.preventDefault();
      UI[TAB_SWITCH[tb.dataset.tab]] = false;
      saveUI();
      refreshSide();
      return;
    }
    const grp = (tb || strip).closest('.pgroup'),
      path = grp.dataset.path,
      mine = path.split('.').reduce((n, k) => n.kids[+k], treeNow),
      b = tb || grp, // (what moves under the pointer)
      key = tb ? tb.dataset.tab : grp.querySelector('.ppage').dataset.tab,
      keys = tb ? [key] : [...mine],
      x0 = e.clientX,
      y0 = e.clientY;
    if (strip) e.preventDefault();
    let moved = false;
    const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        moved = true;
        b.classList.add('dragging');
        b.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`;
        mark(target(ev, b, strip ? grp : null));
      },
      up = (ev) => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        b.classList.remove('dragging');
        b.style.transform = '';
        mark(null);
        const opens = [...ed.querySelectorAll('.ppage')].map((p) => p.dataset.tab);
        if (!moved) {
          if (!tb) return;
          const g = leaves(treeNow).find((q) => q.includes(key));
          // a second click on the same tab within 0.4 s (a double-click): its group folds down to its row of tabs
          // (minimised), or opens back up. (The browser's own dblclick can't be used: the first click redraws the tab.)
          const now = performance.now();
          if (lastTabClick.key === key && now - lastTabClick.t < 400) {
            lastTabClick = {};
            const min = (UI.ptabMin || []).filter((k) => !g.includes(k));
            UI.ptabMin = min.length < (UI.ptabMin || []).length ? min : [...min, key];
            saveUI();
            organizeProps();
            return;
          }
          lastTabClick = { key, t: now };
          UI.ptabOpen = [...opens.filter((k) => !g.includes(k)), key];
          // its stack forgets the heights dragged on it, so the tab opens showing all of itself
          const T = JSON.parse(JSON.stringify(treeNow)),
            ps = path.split('.'),
            par = ps.length > 1 ? ps.slice(0, -1).reduce((n, k) => n.kids[+k], T) : T;
          if (par.dir === 'col' && par.sizes) {
            delete par.sizes;
            UI.ptabTree = T;
          }
        } else {
          const t = target(ev, b, strip ? grp : null);
          if (!t) return;
          // in a copy of the layout: find where it landed, take the tab out of where it was, put it there, tidy up
          let T = JSON.parse(JSON.stringify(treeNow));
          const nodeAt = (path) => (path === '' ? T : path.split('.').reduce((n, i) => n.kids[+i], T)),
            parentOf = (path) => {
              const ps = path.split('.');
              return { par: ps.length > 1 ? nodeAt(ps.slice(0, -1).join('.')) : T, idx: +ps[ps.length - 1] };
            };
          const dest = t.path != null ? nodeAt(t.path) : null,
            { par, idx } = t.path ? parentOf(t.path) : {};
          for (const g of leaves(T))
            for (const k of keys) {
              const i = g.indexOf(k);
              if (i >= 0) g.splice(i, 1);
            }
          if (t.how === 'below') T.kids.push([...keys]);
          else if (t.how === 'in') dest.splice(Math.min(t.i, dest.length), 0, ...keys);
          else if (t.path === '') {
            // a side of the whole layout
            if (t.how === 'above') T.kids.unshift([...keys]);
            else if (t.how === 'under') T.kids.push([...keys]);
            else T = { dir: 'col', kids: [{ dir: 'row', kids: t.how === 'left' ? [[...keys], T] : [T, [...keys]] }] };
          } else {
            const dir = t.how === 'left' || t.how === 'right' ? 'row' : 'col',
              first = t.how === 'left' || t.how === 'above';
            if (par.dir === dir) par.kids.splice(first ? idx : idx + 1, 0, [...keys]);
            else par.kids[idx] = { dir, kids: first ? [[...keys], dest] : [dest, [...keys]] };
          }
          UI.ptabTree = tidyTree(T);
          UI.ptabOpen = [...opens.filter((k) => k !== key), key]; // each group keeps its open tab; the moved one opens
        }
        saveUI();
        organizeProps();
      };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  // a sub-tab: click it to show it; drag it onto a column of sub-tabs to join them there, onto the outer quarter of a
  // group's page to sit on that side of it, into the middle of one to join its tabs, or below the last to go at the end
  ed.addEventListener('pointerdown', (e) => {
    const b = e.target.closest('.stab');
    if (!b || e.button !== 0) return;
    const page = b.closest('.ppage'),
      key = b.dataset.sk,
      x0 = e.clientX,
      y0 = e.clientY;
    if (!page || !page._ptree) return;
    let moved = false,
      t = null;
    const where = (ev) => {
      // the bottom 24 px of the page's visible area: pinned to the bottom (also on a page that scrolls)
      // (the page's bottom as seen: the side panel's, when the page runs on below it)
      const pr = page.getBoundingClientRect(),
        vb = Math.min(pr.bottom, $('propsEd').getBoundingClientRect().bottom);
      if (ev.clientX >= pr.left && ev.clientX <= pr.right && ev.clientY > vb - 24 && ev.clientY < vb + 40)
        return { how: 'end' };
      for (const g of page.querySelectorAll('.sgroup')) {
        const r = g.getBoundingClientRect(),
          strip = g.querySelector('.stabs').getBoundingClientRect();
        if (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom) continue;
        const at = { path: g.dataset.path, el: g };
        if (ev.clientX <= strip.right + 4) {
          const others = [...g.querySelectorAll('.stab')].filter((q) => q !== b);
          let i = others.findIndex((q) => {
            const qr = q.getBoundingClientRect();
            return ev.clientY < qr.top + qr.height / 2;
          });
          return { ...at, how: 'in', i: i < 0 ? others.length : i };
        }
        const fx = (ev.clientX - strip.right) / Math.max(1, r.right - strip.right),
          fy = (ev.clientY - r.top) / r.height,
          near = [
            ['left', fx],
            ['right', 1 - fx],
            ['above', fy],
            ['under', 1 - fy],
          ].sort((a, c) => a[1] - c[1])[0];
        return { ...at, how: near[1] < 0.25 ? near[0] : 'in', i: 1e9 };
      }
      const r = page.getBoundingClientRect(),
        rb = Math.min(r.bottom, $('propsEd').getBoundingClientRect().bottom);
      return ev.clientX >= r.left && ev.clientX <= r.right && ev.clientY > rb - 30 && ev.clientY < rb + 40
        ? { how: 'end' }
        : null;
    };
    const unmark = () =>
      page
        .querySelectorAll('.sgroup')
        .forEach((q) => q.classList.remove('drop-left', 'drop-right', 'drop-above', 'drop-under', 'drop-in'));
    const mv = (ev) => {
        if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 6) return;
        moved = true;
        b.classList.add('dragging');
        b.style.transform = `translate(${ev.clientX - x0}px, ${ev.clientY - y0}px)`;
        unmark();
        t = where(ev);
        if (t && t.el) t.el.classList.add('drop-' + t.how);
      },
      up = () => {
        window.removeEventListener('pointermove', mv);
        window.removeEventListener('pointerup', up);
        b.classList.remove('dragging');
        b.style.transform = '';
        unmark();
        const shown = [...ed.querySelectorAll('.stab.on')].map((q) => q.dataset.sk);
        if (!moved) {
          const g = pGroupOf(page._ptree, key) || [];
          UI.subOpen = [...shown.filter((k) => !g.includes(k)), key];
        } else {
          if (!t) return;
          const T = JSON.parse(JSON.stringify(page._ptree)),
            nodeAt = (path) => (path === '' ? T : path.split('.').reduce((n, i) => n.kids[+i], T)),
            ps = t.path != null ? t.path.split('.') : [],
            dest = t.path != null ? nodeAt(t.path) : null,
            par = ps.length > 1 ? nodeAt(ps.slice(0, -1).join('.')) : T,
            idx = +ps[ps.length - 1];
          for (const g of pGroups(T)) {
            const i = g.indexOf(key);
            if (i >= 0) g.splice(i, 1);
          }
          if (t.how === 'end') T.kids.push([key]);
          else if (t.how === 'in') dest.splice(Math.min(t.i, dest.length), 0, key);
          else {
            const dir = t.how === 'left' || t.how === 'right' ? 'row' : 'col',
              first = t.how === 'left' || t.how === 'above';
            if (par === T && T.kids[idx] !== dest) T.kids.push([key]);
            else if (par.dir === dir) par.kids.splice(first ? idx : idx + 1, 0, [key]);
            else par.kids[idx] = { dir, kids: first ? [[key], dest] : [dest, [key]] };
          }
          UI.subTree = { ...(UI.subTree || {}), [page.dataset.sub || page.dataset.tab]: pTidy(T) };
          // dropped below the last group: pinned to the bottom of the tab (the rest scrolls above it); anywhere else:
          // not pinned
          const pk = page.dataset.sub || page.dataset.tab,
            pins = { ...(UI.subPin || {}) };
          if (t.how === 'end') pins[pk] = key;
          else if (subPinOf(pk) === key) pins[pk] = null; // (unpinned: not the default pin either)
          UI.subPin = pins;
          UI.subOpen = [...shown.filter((k) => k !== key), key];
        }
        saveUI();
        organizeProps();
      };
    window.addEventListener('pointermove', mv);
    window.addEventListener('pointerup', up);
  });
  ed.addEventListener('click', (e) => {
    const h = e.target.closest('.phead');
    if (!h) return;
    const me = h.closest('.ppanel'),
      all = [...me.closest('.ppage').querySelectorAll('.ppanel')];
    UI.shut = { ...(UI.shut || {}) };
    if (e.ctrlKey || e.metaKey) {
      // Ctrl-click: this one open, every other one on its page shut
      for (const p of all) {
        p.classList.toggle('shut', p !== me);
        UI.shut[p.dataset.k] = p !== me;
      }
    } else {
      const shut = !me.classList.contains('shut');
      me.classList.toggle('shut', shut);
      UI.shut[me.dataset.k] = shut;
    }
    saveUI();
  });
}
