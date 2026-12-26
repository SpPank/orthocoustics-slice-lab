// src/app/10-joints-keyboard.js: Right-click menus (driver, corner joint), corner joints, the perpendicular slide
// that keeps joints connected, keyboard shortcuts, cursors.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- joint menu (right-click a corner)
let ctxEl = null;
function closeCtx() {
  if (ctxEl) {
    ctxEl.remove();
    ctxEl = null;
  }
}
function setMount(d, style) {
  if (!mountsOf(d.key).includes(style || 'front')) style = 'front'; // (not one this kind of driver can have)
  commit();
  const prev = d.mountStyle;
  d.mountStyle = style === 'rear' || style === 'flush' || style === 'rflush' ? style : undefined;
  const hb = driverHits(d);
  if (hb) {
    d.mountStyle = prev;
    undo.pop();
    flash(`That way it would cut into ${hitName(hb)}, so it was left as it was.`);
    refreshSide();
    draw();
    return;
  }
  changed();
}
/** why a driver can't be doubled up: {iso, along} each a reason, or '' when it fits */
function dupBlocked(d) {
  const out = { iso: '', along: '' };
  if (isCD(specOf(d.key))) return { iso: 'Not for compression drivers.', along: 'Not for compression drivers.' };
  if (d.iso) out.iso = out.along = 'It is an isobarik pair already.';
  else {
    const was = { iso: d.iso, n: d.n };
    d.iso = true;
    d.n = 2;
    const hb = driverHits(d);
    d.iso = was.iso;
    d.n = was.n;
    if (!d.iso) delete d.iso;
    if (hb) out.iso = `The second driver would cut into ${hitName(hb)}.`;
    const most = Math.max(1, Math.floor((design.W + 0.5) / driverDims(d.key).outer));
    if ((d.n || 1) + 1 > most)
      out.along = `Only ${most} fit side by side: the cabinet is ${fmtL(design.W)} ${intoScreen()} inside.`;
  }
  return out;
}
/** a second driver like d: an isobarik pair on its hole, or one more along the width (into the screen) */
function duplicateDriver(d, how) {
  const why = dupBlocked(d)[how];
  if (why) return flash(why);
  commit();
  if (how === 'iso') {
    d.iso = true;
    d.n = 2;
  } else d.n = (d.n || 1) + 1;
  sel = [{ t: 'driver', id: d.id }];
  changed();
}
/** the menu just made (ctxEl) shown in the viewport beside the pointer at (sx, sy), kept inside it */
function placeCtx(sx, sy) {
  const host = vpHost();
  host.appendChild(ctxEl);
  ctxEl.style.left = Math.min(sx + 6, host.clientWidth - ctxEl.offsetWidth - 8) + 'px';
  ctxEl.style.top = Math.min(sy + 6, host.clientHeight - ctxEl.offsetHeight - 8) + 'px';
}
/** a small right-click menu of actions: items [[label, run]] */
function openActionMenu(title, items, sx, sy) {
  closeCtx();
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">${esc(title)}</div>` +
    items.map(([t], i) => `<button role="menuitem" data-i="${i}">${esc(t)}</button>`).join('');
  placeCtx(sx, sy);
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        closeCtx();
        items[+b.dataset.i][1]();
      }),
  );
}
/** Delete, from a right-click menu: that object selected and removed (one undo step) */
function deleteThis(t, id) {
  sel = [{ t, id }];
  deleteSel();
}
/** Right-click an air path: show its throat (the end it starts from) and mouth sizes, drawn across each opening */
function openPathMenu(p, sx, sy) {
  closeCtx();
  const se = p.showEnds || {},
    opts = [
      ['throat', 'Throat size', !!se.throat],
      ['mouth', 'Mouth size', !!se.mouth],
    ];
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Path ${esc(p.name || '')}</div>` +
    opts
      .map(
        ([v, t, on]) =>
          `<button role="menuitemcheckbox" aria-checked="${on}" data-v="${v}">${on ? '☑' : '☐'} ${esc(t)}</button>`,
      )
      .join('') +
    '<button role="menuitem" data-v="del">Delete path</button>';
  placeCtx(sx, sy);
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        closeCtx();
        if (b.dataset.v === 'del') return deleteThis('path', p.id);
        p.showEnds = { ...(p.showEnds || {}), [b.dataset.v]: !(p.showEnds || {})[b.dataset.v] };
        saveProject();
        draw();
      }),
  );
}
function openDriverMenu(d, sx, sy) {
  closeCtx();
  const spec = specOf(d.key) || {},
    m = d.mountStyle || 'front';
  const can = mountsOf(d.key),
    opts = [
      ['front', 'Front mount · flange on the face the cone fires from', m === 'front'],
      ['flush', 'Flush mount · flange set into the baffle, level with its face', m === 'flush'],
      ['rflush', 'Rear flush mount · fitted from inside, flange set into the back face', m === 'rflush'],
      ['rear', 'Rear mount · fitted from inside, fires through the cutout', m === 'rear'],
      ['flip', 'Basket to the other side of the board (F)', false],
      ['iso', 'Duplicate (isobarik)', false],
      ['along', 'Duplicate (orthogonal)', false],
      ['del', 'Delete', false],
    ].filter(([v]) => !MOUNT_NAMES[v] || can.includes(v));
  const why = dupBlocked(d);
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Driver · ${esc(spec.m || 'driver')}</div>` +
    opts
      .map(([v, t, on]) =>
        v === 'del'
          ? `<button role="menuitem" data-v="del">${esc(t)}</button>`
          : v === 'iso' || v === 'along'
            ? `<button role="menuitem" data-v="${v}" ${why[v] ? `disabled title="${esc(why[v])}"` : `title="${v === 'iso' ? 'A second one on the same hole, on the board’s other side, the cones facing each other' : 'A second one beside it, ' + esc(intoScreen()) + ' (into the screen)'}"`}>${esc(t)}</button>`
            : `<button role="menuitemradio" aria-checked="${on}" data-v="${v}">${v === 'flip' ? '⇅ ' : on ? '● ' : '○ '}${esc(t)}</button>`,
      )
      .join('');
  placeCtx(sx, sy);
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        closeCtx();
        if (b.dataset.v === 'del') {
          // (the one right-clicked: an isobarik pair's second one is selected as such)
          if (!sel.some((q) => q.t === 'driver' && q.id === d.id)) sel = [{ t: 'driver', id: d.id }];
          return deleteSel();
        }
        if (b.dataset.v === 'iso' || b.dataset.v === 'along') return duplicateDriver(d, b.dataset.v);
        if (b.dataset.v === 'flip') {
          commit();
          d.nx = -d.nx;
          d.ny = -d.ny;
          if (d.mount) d.mount.side = -d.mount.side;
          const hb = driverHits(d);
          if (hb) {
            undo.pop();
            d.nx = -d.nx;
            d.ny = -d.ny;
            if (d.mount) d.mount.side = -d.mount.side;
            flash(`Flipped, it would cut into ${hitName(hb)}, so it was left as it was.`);
            draw();
            return;
          }
          changed();
          return;
        }
        setMount(d, b.dataset.v);
      }),
  );
}
/** the corner of a board that faces the air (no other board covers or touches it) under screen point (sx, sy), for bevelling it: {p, end, side,
 *  x, y, cut, i, handle: 'size' | 'angle', F: its frame} or null */
function boardCornerAt(sx, sy) {
  let best = null;
  for (const p of design.panels) {
    if (p.arc || !pickable(p)) continue;
    const q = HG.panelQuad(p, design.t);
    for (const [i, end, side] of [
      [0, 1, 1],
      [3, 1, -1],
      [1, 2, 1],
      [2, 2, -1],
    ]) {
      // within the blue ring round the board's end point (where its centre-line ends) the end is for dragging the board's
      // length, over the bevel's cut and dots, even when bevels have cut that end to a point
      {
        const [ex, ey] = w2s(end === 1 ? p.x1 : p.x2, end === 1 ? p.y1 : p.y2);
        if (hyp(ex - sx, ey - sy) < END_R) continue;
      }
      // a bevelled corner is found along its cut, a square one at its point (within a quarter of the board's thickness)
      const cut = HG.cornerCut(p, design.t, i, q);
      let d;
      if (cut) d = screenDist(sx, sy, cut);
      else {
        const [x, y] = w2s(q[i].x, q[i].y);
        d = hyp(x - sx, y - sy);
      }
      if (d > Math.max(6, 0.25 * (p.t || design.t) * view.k) || (best && d >= best.d)) continue;
      // an end cut to fit a joint can't be bevelled (it would notch the joint), but for a mitre's outer corner, which
      // is bevelled as one corner across both boards
      const F = HG.cornerFrame(p, design.t, i, q);
      if (F.blocked) continue;
      // a corner another board covers or touches (where a joint closes it) can't be bevelled; one facing the air can,
      // even at a joined end (the shelf's lower corner under a baffle standing on it, at a port's mouth)
      const c0 = q[i];
      if (
        !F.mitre &&
        design.panels.some((o) => {
          if (o === p || o.arc) return false;
          const oq = HG.panelOutline(o, design.t);
          return (
            HG.pointInQuad(oq, c0.x, c0.y) ||
            HG.quadEdges(oq).some(([a, b]) => {
              const n = nearestOnSeg(c0.x, c0.y, a, b);
              return hyp(n.x - c0.x, n.y - c0.y) < 1;
            })
          );
        })
      )
        continue;
      // which handle: the cut's end on the long face sets the angle; the corner, the cut or its end on the board's end
      // set the size (a mitre's corner has only its size)
      let handle = 'size';
      if (cut && !F.mitre) {
        const [bx, by] = w2s(F.c.x + F.ex[0] * F.b, F.c.y + F.ex[1] * F.b);
        if (hyp(bx - sx, by - sy) <= Math.max(6, 0.25 * (p.t || design.t) * view.k)) handle = 'angle';
      }
      best = { p, end, side, d, x: q[i].x, y: q[i].y, cut, i, handle, F };
    }
  }
  // a rabbet's outside corner (the strip's): bevelled as one corner across both boards
  for (const pc of HG.jointPieces()) {
    const p = design.panels.find((q) => q.id === pc.id),
      o = design.panels.find((q) => q.id === pc.other);
    if (!p || !o || !pc.cut || !pickable(p)) continue;
    const F = rabFrame(pc),
      near = (r) =>
        [1, 2].some((e) => {
          const [ex, ey] = w2s(e === 1 ? r.x1 : r.x2, e === 1 ? r.y1 : r.y2);
          return hyp(ex - sx, ey - sy) < END_R;
        });
    if (near(p) || near(o)) continue; // (the ends' rings: for the boards' lengths)
    let d;
    if (pc.cut.curve) d = screenDist(sx, sy, pc.cut.curve);
    else {
      const [x, y] = w2s(F.c.x, F.c.y);
      d = hyp(x - sx, y - sy);
    }
    if (d > Math.max(6, 0.25 * (p.t || design.t) * view.k) || (best && d >= best.d)) continue;
    best = { p, d, x: F.c.x, y: F.c.y, cut: pc.cut.curve, handle: 'size', F };
  }
  return best;
}
/** how far screen point (sx, sy) is from the polyline pts ([{x, y}] in the drawing), in px */
function screenDist(sx, sy, pts) {
  let d = Infinity;
  const sp = pts.map((v) => w2s(v.x, v.y));
  for (let k = 0; k < sp.length - 1; k++) {
    const n = nearestOnSeg(sx, sy, { x: sp[k][0], y: sp[k][1] }, { x: sp[k + 1][0], y: sp[k + 1][1] });
    d = Math.min(d, hyp(n.x - sx, n.y - sy));
  }
  return d;
}
/** a rabbet's outside corner as a bevel frame (the mitre's kind: one size, along both faces; ey the bisector) */
function rabFrame(pc) {
  const c = pc.cut;
  return {
    key: pc.key,
    rab: pc.key,
    bev: c.bev,
    c: c.C,
    ex: c.e1,
    ey: c.bis,
    a: c.a,
    b: c.a,
    mitre: { exB: c.e2, k: c.k, most: c.most },
  };
}
/** set a rabbet's outside-corner bevel (joint key; b null: none), kept with the joint ('~bev') */
function setRabBev(key, b) {
  design.joints = { ...(design.joints || {}) };
  if (b) design.joints[key + '~bev'] = { mm: b.mm, shape: b.shape };
  else delete design.joints[key + '~bev'];
  HG.computeJoints(design);
}
/** the frame of the rabbet corner with joint key, as it is now */
function rabFrameOf(key) {
  const pc = HG.jointPieces().find((q) => q.key === key);
  return pc && pc.cut ? rabFrame(pc) : null;
}
/** The other board at a mitre's outer corner (corner i of board p): {p, i, key} or null */
function mitrePartner(p, i) {
  const c = HG.panelQuad(p, design.t)[i];
  for (const o of design.panels) {
    if (o === p || o.arc) continue;
    const oq = HG.panelQuad(o, design.t);
    for (let j = 0; j < 4; j++)
      if (hyp(oq[j].x - c.x, oq[j].y - c.y) < 0.6) {
        const F = HG.cornerFrame(o, design.t, j, oq);
        if (F.mitre) return { p: o, i: j, key: F.key };
      }
  }
  return null;
}
/** set a mitre's outer-corner bevel on both its boards (b null: none) */
function setMitreBev(p, key, i, b) {
  for (const [bp, k] of [[p, key], ...((m) => (m ? [[m.p, m.key]] : []))(mitrePartner(p, i))]) {
    bp.bev = { ...(bp.bev || {}) };
    if (b) bp.bev[k] = { ...b };
    else delete bp.bev[k];
    if (!Object.keys(bp.bev).length) delete bp.bev;
  }
}
/** a board doubled up (two layers glued face to face: twice as thick), or back to one. Its outer face stays where it
 *  is, so the cabinet's outside doesn't change: the second layer goes inside. The outer face: the one its drivers fire
 *  out of, else the one away from the cabinet's middle. p.dbl keeps its own thickness from before (0: the cabinet's) */
function toggleDouble(id) {
  const run = () => {
    const p = design.panels.find((q) => q.id === id);
    if (!p) return;
    commit();
    const T0 = p.t || design.t,
      T1 = p.dbl != null ? p.dbl || design.t : 2 * T0;
    if (p.dbl != null) {
      if (p.dbl) p.t = p.dbl;
      else delete p.t;
      delete p.dbl;
    } else {
      p.dbl = p.t || 0;
      p.t = T1;
    }
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      nx = -(p.y2 - p.y1) / L,
      ny = (p.x2 - p.x1) / L,
      d = [...design.drivers, ...(design.tubes || [])].find((q) => q.mount && q.mount.pid === id && !q.twinOf);
    let out;
    if (d) out = Math.sign(d.nx * nx + d.ny * ny) || 1;
    else {
      const xs = design.panels.flatMap((q) => [q.x1, q.x2]),
        ys = design.panels.flatMap((q) => [q.y1, q.y2]),
        cx = (Math.min(...xs) + Math.max(...xs)) / 2,
        cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      out = Math.sign(((p.x1 + p.x2) / 2 - cx) * nx + ((p.y1 + p.y2) / 2 - cy) * ny) || 1;
    }
    // (the middle of the board moves in by half the change, the outer face kept)
    const sh = -out * ((T1 - T0) / 2);
    p.x1 = r1(p.x1 + nx * sh);
    p.x2 = r1(p.x2 + nx * sh);
    p.y1 = r1(p.y1 + ny * sh);
    p.y2 = r1(p.y2 + ny * sh);
    changed();
  };
  // (from a flat view's menu: on the model, once the view's boards have been written back)
  if (VIEW) setTimeout(run, 0);
  else run();
}
/** a driver's (t 'driver') or a round port's ('tube') right-click menu, selecting it */
function partMenu(t, o, sx, sy, twin) {
  sel = [twin ? { t, id: o.id, twin: true } : { t, id: o.id }];
  refreshSide();
  if (t === 'driver') openDriverMenu(o, sx, sy);
  else openActionMenu(tubeName(o), [['Delete', () => deleteThis('tube', o.id)]], sx, sy);
  return true;
}
/** Right-click menu for the corner (or driver) at the pointer. Returns false when there is neither. */
function openJointMenu(sx, sy) {
  closeCtx();
  {
    const [wx, wy] = s2w(sx, sy),
      h = hit(wx, wy);
    const o =
      h && (h.t === 'driver' ? design.drivers : h.t === 'tube' ? design.tubes || [] : []).find((q) => q.id === h.id);
    if (o) return partMenu(h.t, o, sx, sy, h.twin);
    if (h && h.t === 'path') {
      const p = design.paths.find((q) => q.id === h.id);
      if (p) {
        openPathMenu(p, sx, sy);
        return true;
      }
    }
  }
  // a slat (the side view: its outline, or its face where the slice shows it): its menu
  if (!flatView()) {
    const [wx, wy] = s2w(sx, sy),
      sl = slatAt(wx, wy);
    if (sl) return slatMenu(sl, sx, sy);
  }
  const joints = design._joints || (A && A.joints) || []; // (a flat view's boards carry their own)
  let best = null;
  const [wx0, wy0] = s2w(sx, sy);
  for (const j of joints) {
    const [x, y] = w2s(j.x, j.y),
      d = hyp(x - sx, y - sy),
      dw = hyp(j.x - wx0, j.y - wy0);
    if ((d < 22 || dw < 1.5 * design.t) && (!best || d < best.d)) best = { j, d };
  }
  if (!best) {
    // a board (or a curved one, or a boundary) under the pointer: its menu, Delete; else what is selected
    const [wx, wy] = s2w(sx, sy),
      h = hit(wx, wy),
      names = partNames();
    if (h && (h.t === 'panel' || h.t === 'pend')) {
      const items = [],
        sj = !flatView() && sideTees(h.id);
      if (sj && sj.keys.length) {
        const J = (design.views && design.views[sj.ax] && design.views[sj.ax].joints) || {},
          on = sj.keys.every((k) => J[k] === 'dado');
        items.push([
          `${on ? '● ' : '○ '}Dado into sides`,
          () => {
            commit();
            const st = (design.views && design.views[sj.ax]) || { bev: {}, joints: {} };
            st.joints = { ...(st.joints || {}) };
            for (const k of sj.keys) {
              if (on) delete st.joints[k];
              else st.joints[k] = 'dado';
            }
            design.views = { ...(design.views || {}), [sj.ax]: st };
            changed();
          },
        ]);
      }
      if (h.id > 0) {
        const M = VIEW ? VIEW.model : design,
          mp = M.panels.find((q) => q.id === h.id);
        if (mp) items.push([`${mp.dbl != null ? '● ' : '○ '}Double baffle`, () => toggleDouble(h.id)]);
      }
      items.push(['Delete board', () => deleteThis('panel', h.id)]);
      return (openActionMenu(names.get(h.id) || 'Board', items, sx, sy), true);
    }
    if (h && h.t === 'arc')
      return (openActionMenu('Curved board', [['Delete curved board', () => deleteThis('arc', h.id)]], sx, sy), true);
    if (h && h.t === 'boundary')
      return (openActionMenu('Boundary', [['Delete boundary', () => deleteThis('boundary', h.id)]], sx, sy), true);
    if (sel.length)
      return (
        openActionMenu(
          sel.length > 1 ? sel.length + ' selected' : 'Selected',
          [['Delete selected', deleteSel]],
          sx,
          sy,
        ),
        true
      );
    return false; // (nothing there: no menu, no note)
  }
  const j = best.j,
    names = partNames();
  const na = names.get(j.a.id) || 'Board',
    nb = names.get(j.b.id) || 'Board';
  const autoWho = j.tee ? nb : j.type === 'auto' ? names.get(+j.resolved.split(':')[1]) : null;
  let autoTxt = autoWho;
  if (!autoTxt) {
    // what auto would pick, for the label
    const tmp = { ...design, joints: { ...(design.joints || {}) } };
    delete tmp.joints[j.key];
    const r = HG.computeJoints(tmp).find((q) => q.key === j.key);
    HG.computeJoints(design);
    autoTxt = r ? names.get(+r.resolved.split(':')[1]) : '?';
  }
  const opts = j.tee
    ? [
        ['auto', `Auto · end cut flush to ${nb}`],
        ['dado', `Dado in ${nb}`],
        ['square', 'Square end'],
      ]
    : [
        ['auto', `Auto · ${autoTxt} runs through`],
        ['through:' + j.a.id, `${na} runs through, ${nb} butts`],
        ['through:' + j.b.id, `${nb} runs through, ${na} butts`],
        ['butt:' + j.a.id, `${nb} butts onto ${na} (${na} keeps a square end)`],
        ['butt:' + j.b.id, `${na} butts onto ${nb} (${nb} keeps a square end)`],
        ['rabbet:' + j.a.id, `Rabbet in ${na}`],
        ['rabbet:' + j.b.id, `Rabbet in ${nb}`],
        ['miter', 'Miter (both cut on the bisector)'],
        ['square', 'Square ends (boards overlap)'],
      ];
  const hasBlock = !!((design.blocks && design.blocks[j.key]) || j.type === 'block');
  ctxEl = document.createElement('div');
  ctxEl.className = 'ctxmenu';
  ctxEl.setAttribute('role', 'menu');
  ctxEl.innerHTML =
    `<div class="ctxhead">Joint · ${esc(na)} + ${esc(nb)}</div>` +
    opts
      .map(
        ([v, t]) =>
          `<button role="menuitemradio" aria-checked="${j.type === v}" data-v="${esc(v)}">${j.type === v ? '● ' : '○ '}${esc(t)}</button>`,
      )
      .join('') +
    // (a corner block goes with any of them: on or off by itself)
    (j.tee
      ? ''
      : `<button role="menuitemcheckbox" aria-checked="${hasBlock}" data-cb="1">${hasBlock ? '☑ ' : '☐ '}Corner block</button>`);
  placeCtx(sx, sy);
  ctxEl.oncontextmenu = (e) => e.preventDefault();
  ctxEl.querySelectorAll('button').forEach(
    (b) =>
      (b.onclick = () => {
        commit();
        if (b.dataset.cb) {
          design.blocks = { ...(design.blocks || {}) };
          if (hasBlock) delete design.blocks[j.key];
          else design.blocks[j.key] = true;
          if (design.joints && design.joints[j.key] === 'block') delete design.joints[j.key]; // (the old way)
          if (!Object.keys(design.blocks).length) delete design.blocks;
          closeCtx();
          return changed();
        }
        design.joints = design.joints || {};
        if (b.dataset.v === 'auto') delete design.joints[j.key];
        else design.joints[j.key] = b.dataset.v;
        closeCtx();
        changed();
      }),
  );
  jointHi = { ...j, where: whereKey() }; // (ringed only in the view it was opened in)
  draw();
  return true;
}
let jointHi = null;
/** where board id's ends land on the side panels, in the flat view that sees it edge-on (upright or steep boards from
 *  above, level or shallow ones from the front): {ax, keys} (those joints' keys in design.views[ax]), or null */
function sideTees(id) {
  const p = design.panels.find((q) => q.id === id);
  if (!p || p.arc) return null;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ax = Math.abs(p.y2 - p.y1) / L >= 0.7 ? 'x' : 'y',
    keep = SLICE_OFF;
  let js = [];
  try {
    SLICE_OFF = true; // (where it crosses the middle)
    js = HG.computeJoints(viewDesign(ax === 'x' ? 'Top' : 'Front'));
  } catch (e) {
  } finally {
    SLICE_OFF = keep;
    HG.computeJoints(design);
  }
  return { ax, keys: js.filter((j) => j.tee && j.a.id === id).map((j) => j.key) };
}
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') closeCtx();
});
document.addEventListener('pointerdown', (e) => {
  if (ctxEl && !ctxEl.contains(e.target) && e.target !== cv) {
    closeCtx();
    draw();
  }
});

// ---------------------------------------------------------------- corner joints
/** Other board / divider ends that meet this end at a corner (centre-line ends within about half a board
 *  thickness: covers ends snapped to the same point, to a board's corner, or the box tool's lapped corners). */
function jointEnds(kind, id, end) {
  const arr = kind === 'pend' ? design.panels : design.boundaries,
    p = arr.find((q) => q.id === id);
  if (!p) return [];
  const ex = end === 1 ? p.x1 : p.x2,
    ey = end === 1 ? p.y1 : p.y2;
  const tol = 0.75 * design.t + 4 / view.k;
  const out = [];
  for (const [k, list] of [
    ['pend', design.panels],
    ['bend', design.boundaries],
  ]) {
    for (const q of list) {
      if (k === kind && q.id === id) continue;
      for (const e2 of [1, 2]) {
        const x = e2 === 1 ? q.x1 : q.x2,
          y = e2 === 1 ? q.y1 : q.y2;
        if (hyp(x - ex, y - ey) <= tol) out.push({ kind: k, id: q.id, end: e2, x, y });
      }
    }
  }
  return out;
}

// ---------------------------------------------------------------- perpendicular slide (keeps joints connected)
function startPerp(id, wx, wy) {
  const P = design.panels.find((q) => q.id === id);
  const L = hyp(P.x2 - P.x1, P.y2 - P.y1) || 1,
    ux = (P.x2 - P.x1) / L,
    uy = (P.y2 - P.y1) / L,
    nx = -uy,
    ny = ux;
  const tP = P.t || design.t,
    tol = 2 + 4 / view.k;
  const orig = JSON.parse(JSON.stringify({ panels: design.panels, drivers: design.drivers }));
  // other boards whose ends touch this one: they stretch along their own direction to stay joined
  const joined = [];
  for (const Q of design.panels) {
    if (Q.id === id) continue;
    for (const end of [1, 2]) {
      const ex = end === 1 ? Q.x1 : Q.x2,
        ey = end === 1 ? Q.y1 : Q.y2,
        ox = end === 1 ? Q.x2 : Q.x1,
        oy = end === 1 ? Q.y2 : Q.y1;
      const along = (ex - P.x1) * ux + (ey - P.y1) * uy,
        across = (ex - P.x1) * nx + (ey - P.y1) * ny;
      const tQ = Q.t || design.t;
      if (along < -tQ / 2 - tol || along > L + tQ / 2 + tol || Math.abs(across) > tP / 2 + tol) continue;
      const ql = hyp(ex - ox, ey - oy) || 1;
      joined.push({ id: Q.id, end, qx: (ex - ox) / ql, qy: (ey - oy) / ql });
    }
  }
  // this board's own ends that butt into other boards: they slide along those boards
  const ends = [];
  for (const end of [1, 2]) {
    const ex = end === 1 ? P.x1 : P.x2,
      ey = end === 1 ? P.y1 : P.y2;
    for (const B of design.panels) {
      if (B.id === id) continue;
      const q = HG.panelQuad({ ...B, t: (B.t || design.t) + 2 * tol }, design.t);
      const Bl = hyp(B.x2 - B.x1, B.y2 - B.y1) || 1,
        bux = (B.x2 - B.x1) / Bl,
        buy = (B.y2 - B.y1) / Bl;
      const ext = {
        x1: B.x1 - bux * tol,
        y1: B.y1 - buy * tol,
        x2: B.x2 + bux * tol,
        y2: B.y2 + buy * tol,
        t: (B.t || design.t) + 2 * tol,
      };
      if (!HG.pointInQuad(HG.panelQuad(ext, design.t), ex, ey) && !HG.pointInQuad(q, ex, ey)) continue;
      const bnx = -buy,
        bny = bux;
      if (Math.abs(ux * bnx + uy * bny) < 0.15) continue; // running parallel: nothing to slide along
      ends.push({ end, bx: B.x1, by: B.y1, bnx, bny, off: (ex - B.x1) * bnx + (ey - B.y1) * bny });
      break;
    }
  }
  const drivers = design.drivers
    .filter(
      (d) =>
        HG.project(
          [
            { x: P.x1, y: P.y1 },
            { x: P.x2, y: P.y2 },
          ],
          d.x,
          d.y,
        ).d <
        tP * 0.75,
    )
    .map((d) => d.id);
  return { kind: 'perp', id, wx, wy, nx, ny, ux, uy, orig, joined, ends, drivers, moved: false, d: 0 };
}
/** (exact: as typed, no snapping to the grid or to other boards' faces) */
function applyPerp(dr, wx, wy, exact) {
  const g = snapStep(),
    raw = (wx - dr.wx) * dr.nx + (wy - dr.wy) * dr.ny;
  let d = exact ? raw : Math.round(raw / g) * g;
  if (!exact) {
    // faces snap onto faces: the board's two faces line up with the other boards' corners and faces, measured across
    // it, when within 10 px (its bottom lands on a shelf's top, say)
    const P0 = dr.orig.panels.find((q) => q.id === dr.id),
      joined = new Set((dr.joined || []).map((j) => j.id)),
      mine = HG.panelOutline(P0, design.t).map((v) => v.x * dr.nx + v.y * dr.ny),
      tol = 10 / view.k;
    let best = null;
    for (const o of design.panels) {
      if (o.id === dr.id || joined.has(o.id) || o.arc) continue;
      for (const v of HG.panelOutline(o, design.t)) {
        const t = v.x * dr.nx + v.y * dr.ny;
        for (const m of mine) {
          const dd = t - (m + raw);
          if (Math.abs(dd) < tol && (best == null || Math.abs(dd) < Math.abs(best))) best = dd;
        }
      }
    }
    if (best != null) d = raw + best;
  }
  dr.d = d;
  dr.moved = dr.moved || d !== 0;
  const O = dr.orig,
    P = design.panels.find((q) => q.id === dr.id),
    P0 = O.panels.find((q) => q.id === dr.id);
  const sx = dr.nx * d,
    sy = dr.ny * d;
  // shift the whole board, then keep any end that butts into another board on that board's face
  const bx0 = P0.x1 + sx,
    by0 = P0.y1 + sy;
  const endPt = (end) => {
    const e = dr.ends.find((q) => q.end === end);
    if (!e) return end === 1 ? [P0.x1 + sx, P0.y1 + sy] : [P0.x2 + sx, P0.y2 + sy];
    const t = (e.off - ((bx0 - e.bx) * e.bnx + (by0 - e.by) * e.bny)) / (dr.ux * e.bnx + dr.uy * e.bny);
    return [bx0 + dr.ux * t, by0 + dr.uy * t];
  };
  const [ax, ay] = endPt(1),
    [cx2, cy2] = endPt(2);
  P.x1 = r2(ax);
  P.y1 = r2(ay);
  P.x2 = r2(cx2);
  P.y2 = r2(cy2);
  for (const j of dr.joined) {
    // boards joined to this one stretch along their own direction
    const Q = design.panels.find((q) => q.id === j.id),
      Q0 = O.panels.find((q) => q.id === j.id);
    const dot = j.qx * dr.nx + j.qy * dr.ny;
    let mx, my;
    if (Math.abs(dot) < 0.15) {
      mx = sx;
      my = sy;
    } else {
      const lam = d / dot;
      mx = j.qx * lam;
      my = j.qy * lam;
    }
    if (j.end === 1) {
      Q.x1 = r2(Q0.x1 + mx);
      Q.y1 = r2(Q0.y1 + my);
    } else {
      Q.x2 = r2(Q0.x2 + mx);
      Q.y2 = r2(Q0.y2 + my);
    }
  }
  for (const id of dr.drivers) {
    const D = design.drivers.find((q) => q.id === id),
      D0 = O.drivers.find((q) => q.id === id);
    D.x = r2(D0.x + sx);
    D.y = r2(D0.y + sy);
  }
}
function cursorFor(h) {
  if (!h) return tool === 'select' ? 'default' : 'crosshair';
  if (h.t === 'panel' && h.zone === 'perp') {
    const p = design.panels.find((q) => q.id === h.id);
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
    // board normal on screen (y flipped), folded to 0..180°
    let a = (Math.atan2(((p.x2 - p.x1) / L) * -1, (MX() * -(p.y2 - p.y1)) / L) * 180) / Math.PI; // screen angle of (nx, -ny)
    a = ((a % 180) + 180) % 180;
    return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
  }
  if (h.t === 'pend' || h.t === 'bend' || h.t === 'vert') return 'crosshair';
  if (h.t === 'cutflare') {
    // a driver's cutout corner: across the corner, into the board
    const d = design.drivers.find((q) => q.id === h.id),
      c = d && cutCorners(d).find((q) => q.face === h.face && q.sg === h.sg);
    if (c) return dirCursor(MX() * c.dir[0], -c.dir[1]);
  }
  if (h.t === 'tubelen' || h.t === 'tubedia' || h.t === 'tubeflare') {
    // a round port's size handles: a two-way arrow the way the handle moves (along the tube, or across it)
    const tb = (design.tubes || []).find((q) => q.id === h.id);
    if (tb) {
      const G = tubeGeom(tb);
      if (h.t === 'tubeflare') {
        // a flare: across the corner (out from the bore and back from the end at once)
        const a = h.end === 'o' ? -1 : 1,
          dx = (h.sg || 1) * G.ux + a * G.nx,
          dy = (h.sg || 1) * G.uy + a * G.ny;
        return dirCursor(MX() * dx, -dy);
      }
      return h.t === 'tubedia' ? dirCursor(MX() * G.ux, -G.uy) : dirCursor(MX() * G.nx, -G.ny);
    }
  }
  return 'move'; // (anything that drags whole: the four-way arrow)
}
/** a two-way resize cursor along the screen direction (sx, sy) (y down) */
function dirCursor(sx, sy) {
  let a = (Math.atan2(sy, sx) * 180) / Math.PI;
  a = ((a % 180) + 180) % 180;
  return a < 22.5 || a >= 157.5 ? 'ew-resize' : a < 67.5 ? 'nwse-resize' : a < 112.5 ? 'ns-resize' : 'nesw-resize';
}

// ---------------------------------------------------------------- keyboard
window.addEventListener('keydown', (e) => {
  if (/input|select|textarea/i.test(document.activeElement.tagName)) return;
  if (RH() && rhKey(e)) return; // Rhino mode: letters and numbers go to the command line, Enter / Space repeat, F8 / F9 toggle
  const k = e.key;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? doRedo() : doUndo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') {
    e.preventDefault();
    doRedo();
    return;
  }
  // (System mode: Delete / Backspace remove the picked cabinets)
  if (appMode() !== 'cabinet' && (k === 'Delete' || k === 'Backspace') && !e.ctrlKey && !e.metaKey && !e.altKey) {
    e.preventDefault();
    delPickedCabs();
    return;
  }
  // (System mode: the cabinets aren't edited here; undo / redo of a move only)
  if (appMode() !== 'cabinet' && k !== 'Escape' && keyOf('fit') !== k.toUpperCase()) return;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'd') {
    e.preventDefault();
    inActiveView(() => duplicate()); // (Delete, F, the arrows and this: on the active viewport's drawing, 32-flat-views.js)
    return;
  }
  if (k === ' ') {
    spaceDown = true;
    return;
  }
  if (k === '?') {
    setHelp(!helpOpen);
    return;
  }
  if (k === '/') {
    e.preventDefault();
    $('drvSearch').focus();
    return;
  }
  if (k === 'Escape' && helpOpen) {
    setHelp(false);
    return;
  }
  if (k === 'Escape') {
    draft = null;
    drag = null;
    if (tool !== 'select') setTool('select');
    else {
      sel = [];
      refreshSide();
    }
    draw();
    return;
  }
  if (k === 'Enter' && draft && draft.kind === 'path') {
    finishPath();
    return;
  }
  if (k === 'Enter' && draft && draft.kind === 'mouth') return void finishMouth();
  if (k === 'Delete' || k === 'Backspace') {
    inActiveView(() => deleteSel());
    return;
  }
  // the toolbar's buttons under the tools: H fit, J automatic air paths, K centre paths, L align (keys as
  // set).
  const act = ['fit', 'autopath', 'center', 'align', 'feet'].find((a) => keyOf(a) && keyOf(a) === k.toUpperCase());
  if (act && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const b = document.querySelector(`#tools [data-act=${act}]`);
    if (b) b.click();
    return;
  }
  if (k.toLowerCase() === 'x' && (tool === 'panel' || tool === 'fabric')) {
    align = align === 'center' ? 'left' : align === 'left' ? 'right' : 'center';
    flash('Drawing ' + (align === 'center' ? 'the board centre-line' : `the ${align} face of the board`));
    draw();
    return;
  }
  if (k.toLowerCase() === 'f') {
    inActiveView(() => {
      const ds = sel.map((s) => s.t === 'driver' && design.drivers.find((q) => q.id === s.id)).filter(Boolean);
      if (!ds.length) return;
      commit();
      ds.forEach((d) => {
        d.nx = -d.nx;
        d.ny = -d.ny;
        if (d.mount) d.mount.side = -d.mount.side;
      });
      changed();
    });
    return;
  }
  if (k.startsWith('Arrow') && sel.length) {
    e.preventDefault();
    const st = e.shiftKey ? 10 : 1;
    const dx = k === 'ArrowLeft' ? -st : k === 'ArrowRight' ? st : 0,
      dy = k === 'ArrowDown' ? -st : k === 'ArrowUp' ? st : 0;
    inActiveView((endOn) => nudge(dx, dy, endOn));
    return;
  }
  const t = TOOLS.find((t) => t.key === k.toUpperCase());
  if (t && !e.ctrlKey && !e.metaKey) setTool(t.id);
});
/** the arrow keys: the selection moved by (dx, dy) on screen. endOn: drivers seen end-on in a flat view (across the
 *  width and along their board, the way the arrows point there) */
function nudge(dx, dy, endOn) {
  commit();
  if (endOn) {
    const M = plane(flatView()).inv(dx, dy);
    for (const s of sel) {
      const d = s.t === 'driver' && design.drivers.find((q) => q.id === s.id);
      if (!d) continue;
      if (M.z) d.zo = (d.zo || 0) + M.z;
      if (M.x || M.y) moveDriverTo(d, d.x + M.x, d.y + M.y, true);
    }
    changed();
    return;
  }
  {
    for (const s of sel) {
      if (s.t === 'panel' || s.t === 'boundary') {
        const p = (s.t === 'panel' ? design.panels : design.boundaries).find((q) => q.id === s.id);
        if (!p) continue;
        p.x1 += dx;
        p.x2 += dx;
        p.y1 += dy;
        p.y2 += dy;
      }
      if (s.t === 'path')
        design.paths
          .find((q) => q.id === s.id)
          .pts.forEach((v) => {
            v.x += dx;
            v.y += dy;
          });
      if (s.t === 'driver') {
        const d = design.drivers.find((q) => q.id === s.id);
        if (!d) continue;
        d.x += dx;
        d.y += dy;
        if (!sel.some((t) => t.t === 'panel' && d.mount && t.id === d.mount.pid)) mountDriver(d);
      }
    }
    changed();
  }
}
window.addEventListener('keyup', (e) => {
  if (e.key === ' ') spaceDown = false;
});
