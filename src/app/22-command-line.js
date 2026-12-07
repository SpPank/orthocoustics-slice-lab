// src/app/22-command-line.js: The Rhino-style command line (def() command table, prompts, autocomplete), the status
// bar (Grid Snap / Ortho / Osnap), selection boxes, move / copy / rotate, zoom.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ================================================================ Rhino-style command line
// Type a command name or alias (M, Co, Ro, Mi, L, ZS, ZE ...) and press Enter or Space. While a command asks for a
// point: click, or type x,y (absolute), r x,y or @x,y (relative), d<a (polar), a distance, or <angle. Enter, Space
// and a right-click repeat the last command; Esc cancels. Grid Snap / Ortho / Osnap are on the status bar.
const cmdIn = $('cmdIn'),
  hist = [],
  CMD = {},
  ALIAS = {};
let lastPt = null,
  acItems = [],
  acHi = 0;
function def(name, aliases, help, run, o) {
  CMD[name] = Object.assign({ name, aliases, help, run }, o || {});
  for (const a of aliases) ALIAS[a] = name;
}
function echo(t) {
  hist.push(t);
  if (hist.length > 60) hist.shift();
  const el = $('cmdHist');
  if (el)
    el.innerHTML = hist
      .slice(-2)
      .map((l) => `<div>${esc(l)}</div>`)
      .join('');
}
function showPrompt() {
  const st = cmd && cmd.step,
    el = $('cmdPrompt');
  if (el) el.textContent = st ? (typeof st.prompt === 'function' ? st.prompt() : st.prompt) + ':' : 'Command:';
  markTool();
}
const cmdWantsPoint = () => !!(cmd && cmd.step && cmd.step.onPoint && !cmd.step.select);
/** next prompt of the running command. o.from = anchor for Ortho and typed distances, o.rel = base for relative
 *  coordinates, o.live(cur) / o.preview(cur) = feedback while the pointer moves, o.onNumber, o.opts = { Name: fn }. */
function ask(prompt, onPoint, o = {}) {
  cmd.step = {
    prompt,
    onPoint,
    from: o.from || null,
    rel: o.rel || o.from || null,
    live: o.live || null,
    preview: o.preview || null,
    onNumber: o.onNumber || null,
    opts: o.opts || null,
    onEnter: o.onEnter || null,
    select: !!o.select,
    snapOpt: o.snapOpt || null,
  };
  cmd.cur = null;
  rh.dist = rh.ang = null;
  showPrompt();
  draw();
}
function endCmd(msg) {
  cmd = null;
  rh.dist = rh.ang = null;
  draft = null;
  snapInfo = null;
  showPrompt();
  if (msg) echo(msg);
  draw();
}
function cmdCancel(quiet) {
  if (!cmd) return false;
  endCmd(quiet ? null : 'Cancelled.');
  return true;
}
function runCmd(name) {
  const c = CMD[name];
  if (!c) return;
  echo('Command: ' + name);
  if (c.transparent) {
    c.run({ flags: {} });
    return;
  } // zooms, views and toggles run inside another command, as in Rhino
  if (cmd) endCmd();
  if (tool !== 'select') {
    tool = 'select';
    draft = null;
    renderTools();
    $('hint').textContent = hintOf('select');
  }
  if (!c.norepeat) lastCmd = name;
  cmd = { name, flags: {}, cur: null, step: null };
  c.run(cmd);
  if (cmd && !cmd.step) cmd = null;
  showPrompt();
  draw();
}
function cmdPoint(wx, wy) {
  const st = cmd.step;
  return snap(wx, wy, { ...(st.snapOpt || {}), from: st.from || undefined });
}
function cmdGotPoint(p) {
  const st = cmd.step;
  rh.dist = rh.ang = null;
  snapInfo = null;
  lastPt = { x: r2(p.x), y: r2(p.y) };
  st.onPoint(lastPt);
}
/** Enter, Space or a right-click: finish the step, or repeat the last command */
function cmdEnter() {
  if (cmd && cmd.step) {
    if (cmd.step.onEnter) cmd.step.onEnter();
    else endCmd();
    return;
  }
  if (tool === 'path' && draft) {
    finishPath();
    return;
  }
  if (tool !== 'select') {
    setTool('select');
    return;
  }
  if (lastCmd) runCmd(lastCmd);
}
function rhRightClick(sx, sy) {
  if (cmd || tool !== 'select') {
    cmdEnter();
    return;
  }
  if (sx != null && openJointMenu(sx, sy)) return; // a corner or a driver under the pointer keeps its menu
  cmdEnter();
}
const NUM = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
/** text typed while a command or drawing tool is running; true when it was an option, a point, a distance or an angle */
function cmdTyped(txt) {
  const st = cmd && cmd.step,
    t = txt.toLowerCase(),
    compact = txt.replace(/\s+/g, ''),
    U = UDIV[unit()];
  if (st && st.opts) {
    const keys = Object.keys(st.opts),
      k = keys.find((q) => q.toLowerCase() === t) || keys.find((q) => q.toLowerCase().startsWith(t));
    if (k) {
      st.opts[k]();
      if (cmd) showPrompt();
      draw();
      return true;
    }
  }
  let m = new RegExp(`^([r@])?(${NUM}),(${NUM})$`, 'i').exec(compact);
  if (m) {
    if (!cmdWantsPoint()) {
      echo(
        cmd ? 'This step does not take a point.' : 'Start a command first (L line, M move ...), then type the point.',
      );
      return true;
    }
    const base = m[1] ? st.rel || lastPt || { x: 0, y: 0 } : { x: 0, y: 0 };
    cmdGotPoint({ x: base.x + MX() * +m[2] * U, y: base.y + +m[3] * U });
    return true;
  }
  m = new RegExp(`^(${NUM})?<(${NUM})$`).exec(compact);
  if (m) {
    const a = (+m[2] * Math.PI) / 180;
    if (m[1] != null && cmdWantsPoint() && st.from) {
      const d = +m[1] * U;
      cmdGotPoint({ x: st.from.x + MX() * Math.cos(a) * d, y: st.from.y + Math.sin(a) * d });
      return true;
    }
    rh.ang = a;
    if (m[1] != null) rh.dist = Math.abs(+m[1]) * U;
    echo(`Angle locked at ${+m[2]}°.`);
    draw();
    return true;
  }
  const v = /^[-+.\d]/.test(compact) ? parseL(txt) : NaN;
  if (isFinite(v)) {
    if (st && st.onNumber) {
      st.onNumber(v, parseFloat(compact));
      return true;
    }
    if ((st && st.from) || (!cmd && tool !== 'select')) {
      rh.dist = Math.abs(v);
      echo(`Distance locked at ${fmtL(rh.dist, isIn() ? 3 : 1)}. Pick the direction.`);
      draw();
      return true;
    }
    if (st) {
      echo('Pick a point first.');
      return true;
    }
  }
  return false;
}
function resolveCmd(raw) {
  const t = raw
    .toLowerCase()
    .replace(/^[_'!\-]+/, '')
    .replace(/\s+/g, '');
  if (acHi > 0 && acItems[acHi]) return acItems[acHi].name;
  if (ALIAS[t]) return ALIAS[t];
  const names = Object.keys(CMD);
  return (
    names.find((n) => n.toLowerCase() === t) ||
    (acItems[0] && acItems[0].name) ||
    names.find((n) => n.toLowerCase().startsWith(t)) ||
    null
  );
}
function hideAc() {
  acItems = [];
  acHi = 0;
  const el = $('cmdAc');
  if (el) el.hidden = true;
}
function renderAc() {
  const el = $('cmdAc');
  el.hidden = !acItems.length;
  el.innerHTML = acItems
    .map(
      (c, i) =>
        `<div class="${i === acHi ? 'hi' : ''}" data-n="${c.name}"><span><b>${c.name}</b>${c.aliases.length ? ' &nbsp;' + c.aliases.map((a) => a.toUpperCase()).join(', ') : ''}</span><small>${esc(c.help)}</small></div>`,
    )
    .join('');
  el.querySelectorAll('div').forEach(
    (d) =>
      (d.onmousedown = (e) => {
        e.preventDefault();
        const n = d.dataset.n;
        cmdIn.value = '';
        hideAc();
        cmdIn.blur();
        runCmd(n);
      }),
  );
}
function updateAc() {
  const t = cmdIn.value
    .trim()
    .toLowerCase()
    .replace(/^[_'!\-]+/, '');
  acItems = [];
  acHi = 0;
  if (t && /[a-z]/.test(t) && !/^[r@]?[-+.\d]/.test(t.replace(/^4v/, 'v'))) {
    const score = (c) => {
      const ns = [c.name, ...c.aliases].map((s) => s.toLowerCase());
      return ns.includes(t) ? 0 : ns.some((s) => s.startsWith(t)) ? 1 : c.name.toLowerCase().includes(t) ? 2 : 9;
    };
    acItems = Object.values(CMD)
      .map((c) => ({ c, s: score(c) }))
      .filter((q) => q.s < 9)
      .sort((a, b) => a.s - b.s)
      .slice(0, 9)
      .map((q) => q.c);
  }
  renderAc();
}
function cmdSubmit() {
  const raw = cmdIn.value.trim();
  if (!raw) {
    hideAc();
    cmdIn.blur();
    cmdEnter();
    return;
  }
  const used = cmdTyped(raw),
    name = used ? null : resolveCmd(raw);
  cmdIn.value = '';
  hideAc();
  cmdIn.blur();
  if (used) return;
  if (name) runCmd(name);
  else echo(`Unknown command: ${raw}`);
}
cmdIn.addEventListener('input', updateAc);
cmdIn.addEventListener('blur', () =>
  setTimeout(() => {
    if (document.activeElement !== cmdIn) hideAc();
  }, 150),
);
cmdIn.addEventListener('keydown', (e) => {
  e.stopPropagation(); // keys typed here never reach the window handler (Enter would otherwise run twice)
  const k = e.key,
    empty = !cmdIn.value;
  if (k === 'Enter' || k === ' ') {
    e.preventDefault();
    cmdSubmit();
  } else if (k === 'Escape') {
    e.preventDefault();
    cmdIn.value = '';
    hideAc();
    cmdIn.blur();
    if (!cmdCancel()) {
      draft = null;
      if (tool !== 'select') setTool('select');
      else {
        sel = [];
        refreshSide();
      }
      draw();
    }
  } else if (k === 'Tab') {
    e.preventDefault();
    if (acItems[acHi]) {
      cmdIn.value = acItems[acHi].name;
      updateAc();
    }
  } else if ((k === 'ArrowDown' || k === 'ArrowUp') && acItems.length) {
    e.preventDefault();
    acHi = (acHi + (k === 'ArrowDown' ? 1 : acItems.length - 1)) % acItems.length;
    renderAc();
  } else if (k === 'F8') {
    e.preventDefault();
    toggleAid('ortho');
  } else if (k === 'F9') {
    e.preventDefault();
    toggleAid('gsnap');
  } else if (k === 'Backspace' && empty) cmdIn.blur();
  else if (k === 'Delete' && empty) {
    e.preventDefault();
    cmdIn.blur();
    deleteSel();
  } else if ((e.ctrlKey || e.metaKey) && empty && /^[zy]$/i.test(k)) {
    e.preventDefault();
    if (k.toLowerCase() === 'z' && !e.shiftKey) doUndo();
    else doRedo();
  }
});
/** keys while nothing is being typed (Rhino mode). true = handled here; false = the classic handler takes it */
function rhKey(e) {
  const k = e.key,
    a = document.activeElement;
  if (e.ctrlKey || e.metaKey) {
    if (k.toLowerCase() === 'a') {
      e.preventDefault();
      runCmd('SelAll');
      return true;
    }
    return false;
  }
  if (k === 'F8') {
    e.preventDefault();
    toggleAid('ortho');
    return true;
  }
  if (k === 'F9') {
    e.preventDefault();
    toggleAid('gsnap');
    return true;
  }
  if (k === 'Enter' || k === ' ') {
    if (a && a.tagName === 'BUTTON' && !a.closest('#board, #tools')) return true; // a focused button elsewhere keeps Enter / Space
    e.preventDefault();
    if (a && a.tagName === 'BUTTON') a.blur();
    cmdEnter();
    return true;
  }
  if (k === 'Escape') return cmdCancel();
  if (k.length === 1 && !e.altKey && /[a-z0-9.,<@_'\-]/i.test(k)) {
    e.preventDefault();
    cmdIn.focus();
    cmdIn.value += k;
    updateAc();
    return true;
  }
  return false;
}

// ---- status bar: cursor position, Grid Snap / Ortho / Osnap
const AIDS = { gsnap: 'Grid Snap', ortho: 'Ortho', osnap: 'Osnap' };
function renderOsbar() {
  const el = $('osBar');
  el.hidden = !RH();
  $('cmdBar').hidden = !RH();
  if (!RH()) return;
  el.innerHTML =
    '<span class="coords" id="osCoords">x —   y —</span>' +
    [
      ['gsnap', 'F9'],
      ['ortho', 'F8, or hold Shift'],
      ['osnap', 'snap to corners, ends, middles and faces'],
    ]
      .map(
        ([k, tip]) =>
          `<button data-k="${k}" class="${UI[k] ? 'on' : ''}" aria-pressed="${!!UI[k]}" title="${AIDS[k]} (${tip})">${AIDS[k]}</button>`,
      )
      .join('') +
    '<span class="grow"></span><span class="note" id="osSel"></span>';
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => toggleAid(b.dataset.k)));
}
function toggleAid(k) {
  UI[k] = !UI[k];
  saveUI();
  renderOsbar();
  echo(`${AIDS[k]} ${UI[k] ? 'on' : 'off'}.`);
  draw();
}
function showCoords(wx, wy) {
  const el = $('osCoords'),
    u = unit(),
    dp = u === 'mm' ? 1 : 2;
  if (el) el.textContent = `x ${((MX() * wx) / UDIV[u]).toFixed(dp)}   y ${(wy / UDIV[u]).toFixed(dp)} ${u}`;
}
function rhStatus() {
  if (!RH()) return;
  const el = $('osSel');
  if (el) el.textContent = sel.length ? `${sel.length} selected` : '';
}
function renderCtl() {
  const el = $('ctlSeg');
  if (!el) return;
  if (!RH_OK) {
    el.closest('.field').style.display = 'none';
    return;
  }
  el.innerHTML = [
    ['rhino', 'Rhino', 'Command line, Rhino mouse buttons and aliases (M, ZS, ZE ...)'],
    ['classic', 'Classic', 'Single-key tools (V, P, D ...) and left-drag panning'],
  ]
    .map(([k, v, tip]) => `<button class="${UI.controls === k ? 'on' : ''}" data-c="${k}" title="${tip}">${v}</button>`)
    .join('');
  el.querySelectorAll('button').forEach((b) => (b.onclick = () => setControls(b.dataset.c)));
}
function setControls(c) {
  if (UI.controls === c || (c === 'rhino' && !RH_OK)) return;
  cmdCancel(true);
  UI.controls = c;
  saveUI();
  renderCtl();
  renderOsbar();
  renderViewSide();
  setTool('select');
  refreshSide();
  applyLayout();
  showPrompt();
}

// ---- selection boxes, and moving / copying / turning what is selected
/** Rhino selection box: dragged left to right = window (wholly inside), right to left = crossing (anything it touches) */
function rhMarquee(d) {
  const [ax, ay] = w2s(d.wx, d.wy),
    [bx, by] = w2s(d.x2, d.y2);
  if (hyp(bx - ax, by - ay) < 4) {
    if (!d.add && !d.sub) sel = [];
    refreshSide();
    return;
  } // a click on nothing deselects
  const crossing = bx < ax,
    x0 = Math.min(d.wx, d.x2),
    x1 = Math.max(d.wx, d.x2),
    y0 = Math.min(d.wy, d.y2),
    y1 = Math.max(d.wy, d.y2);
  const inside = (p) => p.x >= x0 && p.x <= x1 && p.y >= y0 && p.y <= y1;
  const rect = [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
  ];
  const segHit = (a, b) => inside(a) || inside(b) || rect.some((c, i) => segCross(a, b, c, rect[(i + 1) % 4]));
  const polyHit = (q) => (crossing ? q.some(inside) || polyOverlap(q, rect) : q.every(inside));
  const found = [];
  for (const p of design.panels)
    if (!p.arc && pickable(p) && polyHit(HG.panelQuad(p, design.t))) found.push({ t: 'panel', id: p.id });
  // slats the side view's slice shows (their box)
  if (!flatView())
    for (const s of design.slats || [])
      if (
        slatPickable(s) &&
        polyHit([
          { x: s.x0, y: s.y0 },
          { x: s.x1, y: s.y0 },
          { x: s.x1, y: s.y1 },
          { x: s.x0, y: s.y1 },
        ])
      )
        found.push({ t: 'slat', id: s.id });
  for (const g of design.arcs || []) {
    const qs = design.panels.filter((p) => p.arc === g.id).map((p) => HG.panelQuad(p, design.t));
    if (qs.length && (crossing ? qs.some(polyHit) : qs.every(polyHit))) found.push({ t: 'arc', id: g.id });
  }
  for (const b of design.boundaries) {
    const a = { x: b.x1, y: b.y1 },
      c = { x: b.x2, y: b.y2 };
    if (crossing ? segHit(a, c) : inside(a) && inside(c)) found.push({ t: 'boundary', id: b.id });
  }
  for (const p of design.paths) {
    if (p.auto) continue;
    if (crossing ? p.pts.some((q, i) => i && segHit(p.pts[i - 1], q)) : p.pts.every(inside))
      found.push({ t: 'path', id: p.id });
  } // found paths follow the boards on their own
  for (const dr of design.drivers) {
    const sh = driverShapesWorld(dr);
    if (crossing ? sh.some(polyHit) : sh.every(polyHit)) found.push({ t: 'driver', id: dr.id });
  }
  const has = (list, s) => list.some((q) => q.t === s.t && q.id === s.id);
  sel = d.sub ? sel.filter((s) => !has(found, s)) : d.add ? [...sel, ...found.filter((s) => !has(sel, s))] : found;
  refreshSide();
}
function selItems() {
  const it = { panels: [], arcs: [], bounds: [], paths: [], drivers: [] },
    arcIds = new Set();
  for (const s of sel) {
    if (s.t === 'panel') {
      const p = design.panels.find((q) => q.id === s.id);
      if (p && p.arc) arcIds.add(p.arc);
      else if (p) it.panels.push(p);
    } else if (s.t === 'arc') arcIds.add(s.id);
    else if (s.t === 'boundary') {
      const p = design.boundaries.find((q) => q.id === s.id);
      if (p) it.bounds.push(p);
    } else if (s.t === 'path') {
      const p = design.paths.find((q) => q.id === s.id);
      if (p) it.paths.push(p);
    } else if (s.t === 'driver') {
      const p = design.drivers.find((q) => q.id === s.id);
      if (p) it.drivers.push(p);
    }
  }
  it.arcs = (design.arcs || []).filter((g) => arcIds.has(g.id));
  return it;
}
/** pt(x, y) -> [x, y] moves points; vec(x, y) turns directions (a driver's facing). copy = leave the originals. Returns the new selection. */
function applyXform(it, pt, vec, copy) {
  const ns = [],
    P = (x, y) => {
      const q = pt(x, y);
      return [r2(q[0]), r2(q[1])];
    };
  const seg = (list, t, p0) => {
    const p = copy ? { ...p0, id: nid() } : p0,
      a = P(p0.x1, p0.y1),
      b = P(p0.x2, p0.y2);
    p.x1 = a[0];
    p.y1 = a[1];
    p.x2 = b[0];
    p.y2 = b[1];
    if (copy) list.push(p);
    ns.push({ t, id: p.id });
  };
  for (const p0 of it.panels) seg(design.panels, 'panel', p0);
  for (const g0 of it.arcs) {
    const g = copy ? { ...g0, id: nid() } : g0,
      pts = ['a', 'm', 'b'].map((k) => P(g0[k].x, g0[k].y));
    ['a', 'm', 'b'].forEach((k, i) => {
      g[k] = { x: pts[i][0], y: pts[i][1] };
    });
    if (copy) design.arcs.push(g);
    ns.push({ t: 'arc', id: g.id });
  }
  for (const b0 of it.bounds) seg(design.boundaries, 'boundary', b0);
  for (const p0 of it.paths) {
    const pts = p0.pts.map((v) => {
        const q = P(v.x, v.y);
        return { x: q[0], y: q[1] };
      }),
      p = copy ? { ...p0, id: nid(), name: nextPathName() } : p0;
    p.pts = pts;
    p.auto = false;
    if (copy) design.paths.push(p);
    ns.push({ t: 'path', id: p.id });
  }
  for (const d0 of it.drivers) {
    // after the boards, so each driver re-attaches to the board it now sits on
    const d = copy ? { ...d0, id: nid() } : d0,
      q = P(d0.x, d0.y),
      n = vec ? vec(d0.nx, d0.ny) : [d0.nx, d0.ny];
    d.x = q[0];
    d.y = q[1];
    d.nx = n[0];
    d.ny = n[1];
    if (copy) design.drivers.push(d);
    mountDriver(d);
    ns.push({ t: 'driver', id: d.id });
  }
  return ns;
}
function rubber(a, b) {
  const [x0, y0] = w2s(a.x, a.y),
    [x1, y1] = w2s(b.x, b.y);
  ctx.save();
  ctx.setLineDash([3, 3]);
  ctx.strokeStyle = C.muted;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(x0, y0);
  ctx.lineTo(x1, y1);
  ctx.stroke();
  ctx.restore();
}
/** dashed outline of the selection as it would land */
function drawGhost(it, pt) {
  ctx.save();
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 1.3;
  ctx.setLineDash([5, 3]);
  const poly = (ps, closed) => {
    ctx.beginPath();
    ps.forEach((v, i) => {
      const q = pt(v.x, v.y),
        [x, y] = w2s(q[0], q[1]);
      if (i) ctx.lineTo(x, y);
      else ctx.moveTo(x, y);
    });
    if (closed) ctx.closePath();
    ctx.stroke();
  };
  for (const p of it.panels) poly(HG.panelQuad(p, design.t), true);
  for (const g of it.arcs) for (const p of design.panels) if (p.arc === g.id) poly(HG.panelQuad(p, design.t), true);
  for (const b of it.bounds)
    poly([
      { x: b.x1, y: b.y1 },
      { x: b.x2, y: b.y2 },
    ]);
  for (const p of it.paths) poly(p.pts);
  for (const d of it.drivers) for (const sh of driverShapesWorld(d)) poly(sh, true);
  ctx.restore();
}
function drawCmdPreview() {
  const st = cmd.step,
    cur = cmd.cur;
  if (!cur || !st) return;
  if (st.from) rubber(st.from, cur);
  if (st.preview) st.preview(cur);
  if (st.from && !draft) {
    const [x, y] = w2s(cur.x, cur.y),
      dx = MX() * (cur.x - st.from.x),
      dy = cur.y - st.from.y;
    tag(
      `${fmtL(hyp(dx, dy), isIn() ? 2 : undefined)} · ${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)}°`,
      x + 14,
      y - 14,
      C.accent,
    );
  }
}
function selBounds() {
  const it = selItems(),
    xs = [],
    ys = [],
    add = (v) => {
      xs.push(v.x);
      ys.push(v.y);
    };
  for (const p of it.panels) HG.panelQuad(p, design.t).forEach(add);
  for (const g of it.arcs) for (const p of design.panels) if (p.arc === g.id) HG.panelQuad(p, design.t).forEach(add);
  for (const b of it.bounds) {
    add({ x: b.x1, y: b.y1 });
    add({ x: b.x2, y: b.y2 });
  }
  for (const p of it.paths) p.pts.forEach(add);
  for (const d of it.drivers) driverShapesWorld(d).forEach((sh) => sh.forEach(add));
  return xs.length ? [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)] : null;
}
const vpList = (all) => (all ? shownVps() : [activeVp]);
function zoomExtents(all) {
  sync3dNow(); // frame the model as it is now, not as it was last drawn
  for (const id of vpList(all)) {
    const v = vpRec(id);
    if (is3d(v)) {
      if (v.v3) {
        v.v3.fit();
        v.v3.render();
      }
    } else if (id === '2d') fit();
    else v.fitted = false; // (framed as it is drawn)
  }
  draw();
}
function zoomSelected(all) {
  const b = selBounds();
  if (!b) {
    echo('Nothing is selected. Select something first, then ZS.');
    return;
  }
  const keys = new Set(sel.map((s) => s.t + ':' + s.id));
  sync3dNow();
  for (const id of vpList(all)) {
    const v = vpRec(id);
    if (is3d(v)) {
      if (v.v3) {
        v.v3.fit(keys);
        v.v3.render();
      }
    } else if (id === '2d') fitBox(b[0], b[1], b[2], b[3]);
    else withPane(v, () => fitBox(b[0], b[1], b[2], b[3]));
  }
  draw();
}
/** commands that work on a selection ask for one first when nothing is selected, as Rhino does */
function needSel(what, then) {
  if (sel.length) {
    then();
    return;
  }
  cmd.step = {
    prompt: `Select objects to ${what}. Press Enter when done`,
    select: true,
    onEnter: () => {
      if (!sel.length) {
        endCmd('Nothing selected.');
        return;
      }
      then();
    },
  };
  showPrompt();
}
function lineCmd(chain) {
  const face = () => `Face=${align === 'center' ? 'Centre' : align === 'left' ? 'Left' : 'Right'}`;
  const opts = {
    Face: () => {
      align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center';
    },
  };
  const second = (p) =>
    ask(
      () => `${chain ? 'Next point of the boards' : 'End of the board'} ( ${face()} )`,
      (q) => {
        if (hyp(q.x - p.x, q.y - p.y) < 5) {
          draft = null;
          echo('Too short for a board.');
          return;
        }
        draft = { kind: 'panel', x1: p.x, y1: p.y, x2: q.x, y2: q.y };
        finishLine();
        if (chain) second(q);
        else endCmd();
      },
      {
        from: p,
        opts,
        live: (cur) => {
          draft = { kind: 'panel', x1: p.x, y1: p.y, x2: cur.x, y2: cur.y };
        },
      },
    );
  ask(() => `Start of the board ( ${face()} )`, second, { opts });
}
const copyTxt = () => `Copy=${cmd && cmd.flags.copy ? 'Yes' : 'No'}`;
const copyOpt = () => ({
  Copy: () => {
    cmd.flags.copy = !cmd.flags.copy;
  },
});

def('Move', ['m'], 'Move the selection', () =>
  needSel('move', () => {
    const it = selItems();
    ask('Point to move from', (p0) =>
      ask(
        'Point to move to',
        (p1) => {
          commit();
          applyXform(it, (x, y) => [x + p1.x - p0.x, y + p1.y - p0.y], null, false);
          changed();
          endCmd();
        },
        { from: p0, preview: (cur) => drawGhost(it, (x, y) => [x + cur.x - p0.x, y + cur.y - p0.y]) },
      ),
    );
  }),
);
def('Copy', ['co', 'cp'], 'Copy the selection', () =>
  needSel('copy', () => {
    const it = selItems();
    let made = false;
    ask('Point to copy from', (p0) => {
      const next = () =>
        ask(
          'Point to copy to. Press Enter when done',
          (p1) => {
            if (!made) {
              commit();
              made = true;
            }
            sel = applyXform(it, (x, y) => [x + p1.x - p0.x, y + p1.y - p0.y], null, true);
            changed();
            next();
          },
          { from: p0, preview: (cur) => drawGhost(it, (x, y) => [x + cur.x - p0.x, y + cur.y - p0.y]) },
        );
      next();
    });
  }),
);
def('Rotate', ['ro'], 'Turn the selection about a point', () =>
  needSel('rotate', () => {
    const it = selItems();
    const rot = (c, a) => {
      const cs = Math.cos(a),
        sn = Math.sin(a);
      return [
        (x, y) => [c.x + (x - c.x) * cs - (y - c.y) * sn, c.y + (x - c.x) * sn + (y - c.y) * cs],
        (x, y) => [x * cs - y * sn, x * sn + y * cs],
      ];
    };
    const done = (c, a) => {
      const copy = !!cmd.flags.copy,
        f = rot(c, a);
      commit();
      const ns = applyXform(it, f[0], f[1], copy);
      if (copy) sel = ns;
      changed();
      endCmd(`Rotated ${((a * MX() * 180) / Math.PI).toFixed(1)}°.`);
    };
    ask('Centre of rotation', (c) =>
      ask(
        () => `Angle or first reference point ( ${copyTxt()} )`,
        (p1) => {
          const a0 = Math.atan2(p1.y - c.y, p1.x - c.x);
          ask(
            () => `Second reference point ( ${copyTxt()} )`,
            (p2) => done(c, Math.atan2(p2.y - c.y, p2.x - c.x) - a0),
            {
              from: c,
              opts: copyOpt(),
              preview: (cur) => drawGhost(it, rot(c, Math.atan2(cur.y - c.y, cur.x - c.x) - a0)[0]),
            },
          );
        },
        { from: c, opts: copyOpt(), onNumber: (mm, deg) => done(c, (deg * MX() * Math.PI) / 180) },
      ),
    );
  }),
);
def('Mirror', ['mi'], 'Mirror the selection across a line', () =>
  needSel('mirror', () => {
    const it = selItems();
    cmd.flags.copy = true;
    const refl = (a, b) => {
      const dx = b.x - a.x,
        dy = b.y - a.y,
        L2 = dx * dx + dy * dy || 1,
        vec = (x, y) => {
          const k = (2 * (x * dx + y * dy)) / L2;
          return [k * dx - x, k * dy - y];
        };
      return [
        (x, y) => {
          const q = vec(x - a.x, y - a.y);
          return [a.x + q[0], a.y + q[1]];
        },
        vec,
      ];
    };
    ask(
      () => `Start of the mirror line ( ${copyTxt()} )`,
      (a) =>
        ask(
          () => `End of the mirror line ( ${copyTxt()} )`,
          (b) => {
            if (hyp(b.x - a.x, b.y - a.y) < 0.5) {
              echo('The mirror line needs two different points.');
              return;
            }
            const copy = !!cmd.flags.copy,
              f = refl(a, b);
            commit();
            const ns = applyXform(it, f[0], f[1], copy);
            if (copy) sel = ns;
            changed();
            endCmd();
          },
          {
            from: a,
            opts: copyOpt(),
            preview: (cur) => {
              if (hyp(cur.x - a.x, cur.y - a.y) > 0.5) drawGhost(it, refl(a, cur)[0]);
            },
          },
        ),
      { opts: copyOpt() },
    );
  }),
);
def('Line', ['l', 'board', 'panel'], 'Draw one board', () => lineCmd(false));
def('Polyline', ['pl'], 'Draw boards end to end', () => lineCmd(true));
def('Rectangle', ['rec', 'box'], 'Box shell: four boards inside an outline', () =>
  ask(
    'First corner of the box (outside)',
    (p) =>
      ask(
        'Other corner',
        (q) => {
          draft = null;
          const ok = addBoxShell(Math.min(p.x, q.x), Math.min(p.y, q.y), Math.max(p.x, q.x), Math.max(p.y, q.y));
          endCmd(ok ? null : 'Too small for a box.');
        },
        {
          rel: p,
          snapOpt: { noObjects: true },
          live: (cur) => {
            draft = { kind: 'box', x1: p.x, y1: p.y, x2: cur.x, y2: cur.y };
          },
        },
      ),
    { snapOpt: { noObjects: true } },
  ),
);
def('Arc', ['a'], 'Curved board (bent ply)', () => setTool('arc'));
def('AirPath', ['path'], 'Draw an air path by hand', () => setTool('path'));
def('Driver', ['dr', 'speaker'], 'Mount a driver on a board', () => setTool('driver'));
def('Delete', ['del', 'erase'], 'Delete the selection', () => deleteSel(), { norepeat: true });
def('Distance', ['di', 'dist'], 'Measure between two points', () =>
  ask('First point', (a) =>
    ask(
      'Second point',
      (b) => {
        const dx = MX() * (b.x - a.x),
          dy = b.y - a.y,
          dp = isIn() ? 3 : 1;
        endCmd(
          `Distance = ${fmtL(hyp(dx, dy), dp)}   dx = ${fmtL(dx, dp)}   dy = ${fmtL(dy, dp)}   angle = ${((Math.atan2(dy, dx) * 180) / Math.PI).toFixed(1)}°`,
        );
      },
      { from: a },
    ),
  ),
);
def('Width', ['w'], 'Set the cabinet width', () =>
  ask(() => `Cabinet width <${fmtL(design.W)}>`, null, {
    onNumber: (mm) => {
      commit();
      design.W = Math.abs(mm);
      clampWidth(true);
      changed();
      endCmd(`Cabinet width ${fmtL(design.W)}.`);
    },
  }),
);
def('Flip', [], 'Flip the selected driver to the other side of its board', () => {
  const ds = sel.filter((s) => s.t === 'driver');
  if (!ds.length) {
    echo('Select a driver first.');
    return;
  }
  commit();
  ds.forEach((s) => {
    const d = design.drivers.find((q) => q.id === s.id);
    d.nx = -d.nx;
    d.ny = -d.ny;
    if (d.mount) d.mount.side = -d.mount.side;
  });
  changed();
});
def(
  'SelAll',
  [],
  'Select everything',
  () => {
    sel = [
      ...design.panels.filter((p) => !p.arc).map((p) => ({ t: 'panel', id: p.id })),
      ...(design.arcs || []).map((g) => ({ t: 'arc', id: g.id })),
      ...design.boundaries.map((b) => ({ t: 'boundary', id: b.id })),
      ...design.drivers.map((d) => ({ t: 'driver', id: d.id })),
      ...design.paths.filter((p) => !p.auto).map((p) => ({ t: 'path', id: p.id })),
    ];
    refreshSide();
    draw();
  },
  { transparent: true },
);
def(
  'SelNone',
  [],
  'Deselect everything',
  () => {
    sel = [];
    refreshSide();
    draw();
  },
  { transparent: true },
);
def('Undo', ['u'], 'Undo', () => doUndo(), { norepeat: true });
def('Redo', [], 'Redo', () => doRedo(), { norepeat: true });
def('Zoom', ['z'], 'Zoom: Extents, Selected or All', () =>
  ask('Zoom ( Extents  Selected  All )', null, {
    opts: {
      Extents: () => {
        zoomExtents(false);
        endCmd();
      },
      Selected: () => {
        zoomSelected(false);
        endCmd();
      },
      All: () => {
        zoomExtents(true);
        endCmd();
      },
    },
  }),
);
def('ZE', [], 'Zoom Extents', () => zoomExtents(false), { transparent: true });
def('ZEA', [], 'Zoom Extents, all viewports', () => zoomExtents(true), { transparent: true });
def('ZS', [], 'Zoom Selected', () => zoomSelected(false), { transparent: true });
def('ZSA', [], 'Zoom Selected, all viewports', () => zoomSelected(true), { transparent: true });
def('Ortho', ['o'], 'Ortho on / off (F8)', () => toggleAid('ortho'), { transparent: true });
def('Snap', ['s'], 'Grid Snap on / off (F9)', () => toggleAid('gsnap'), { transparent: true });
def('Osnap', [], 'Object snaps on / off', () => toggleAid('osnap'), { transparent: true });
def('4View', [], 'Four viewports: Top, Perspective, Front, drawing', () => setLayout('four'), { transparent: true });
def('MaxViewport', ['max'], 'Maximise / restore the active viewport', () => toggleMax(activeVp), {
  transparent: true,
});
for (const n of ['Perspective', 'Top', 'Front', 'Right', 'Left', 'Back'])
  def(n, [], `Set the active viewport to ${n}`, () => setViewCmd(n), { transparent: true });
def('Shaded', ['shadedviewport'], '3-D display: shaded', () => setMode3d('shaded'), { transparent: true });
def('Wireframe', ['wireframeviewport'], '3-D display: wireframe', () => setMode3d('wireframe'), {
  transparent: true,
});
def('Ghosted', ['ghostedviewport'], '3-D display: ghosted (see-through)', () => setMode3d('ghosted'), {
  transparent: true,
});
def('SidePanels', [], 'Side panels in 3-D: shown or hidden', () => setSides(UI.sides === 'hide' ? 'show' : 'hide'), {
  transparent: true,
});
def('CutList', [], 'Show the cut list', () => cutList(), { norepeat: true });
def('Help', [], 'How to use it', () => setHelp(true), { transparent: true });
def('Classic', [], 'Switch back to the classic controls', () => setControls('classic'), { norepeat: true });
