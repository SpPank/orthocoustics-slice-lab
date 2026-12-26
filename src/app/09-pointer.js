// src/app/09-pointer.js: Pointer input on the drawing: drawing boards, boxes and paths, dragging, mounting and
// placing drivers.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- pointer handling
function pt(e) {
  const r = cv.getBoundingClientRect();
  return [e.clientX - r.left, e.clientY - r.top];
}
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('pointerdown', (e) => {
  try {
    cv.setPointerCapture(e.pointerId);
  } catch (err) {}
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  mouse = { x: sx, y: sy, wx, wy };
  closeCtx();
  setActiveVp(PANE ? PANE.id : '2d'); // (a pane's events run through here too)
  // the middle button: the view's slice, as its O slider (up and down moves it, to the left thickens it); in System
  // mode it slides the view (a pan), as in the 3-D view
  if (e.button === 1 && !spaceDown) {
    e.preventDefault(); // (no autoscroll)
    if (appMode() !== 'cabinet') {
      drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: false, button: 1 };
      return;
    }
    const r = sliceRange(),
      k = whereKey();
    if (r) drag = { kind: 'slice', sx, sy, k, r, v0: SLICE[k] ?? sliceSet() ?? r.mid, w0: SLICEW[k] || 0 };
    return;
  }
  if (spaceDown) {
    drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true, button: e.button };
    return;
  }
  // System mode: the cabinets are built in Cabinet mode; here only where they stand. A drag on the cabinet
  // in the side view moves it; anywhere else (and in the flat views) pans
  if (appMode() !== 'cabinet') {
    // (every view, the side view too, as the 3-D scene draws it: the cabinet, or the copy, under the pointer)
    // (the mic, in any view: dragged where it hears from)
    if (e.button === 0 && micOn()) {
      const m = sysMicUV(sysFv()),
        [mx, my] = w2s(m[0], m[1]);
      if (Math.hypot(sx - mx, sy - my) < 15 || (sysFv() === 'Side' && Math.hypot(sx - mx, sy - (my + 6)) < 15)) {
        drag = { kind: 'sysmic', wx, wy, du: 0, dv: 0, fv: sysFv() };
        return;
      }
    }
    // (a selection box over the cabinets, Shift + left-drag or the right button as set in Preferences (boxByRight):
    // left to right a window, right to left crossing; Ctrl takes away; the right button's: Shift adds; one that doesn't
    // drag stays a click: Shift + click picks one more, a right-click as before)
    if (boxByRight() ? e.button === 2 : e.button === 0 && e.shiftKey) {
      drag = {
        kind: 'sysbox',
        wx,
        wy,
        x2: wx,
        y2: wy,
        sx,
        sy,
        click: true,
        button: e.button,
        add: boxByRight() && e.shiftKey,
        sub: e.ctrlKey || e.metaKey,
      };
      return;
    }
    let fi = e.button === 0 ? sysFlatHit(wx, wy) : null;
    // (an acoustic panel, where no cabinet is in front of it)
    if (fi == null && e.button === 0) {
      const pp = sysPanHit(wx, wy);
      if (pp != null) return pickPanel(pp);
    }
    // (Shift or Ctrl + click: that cabinet, or copy, picked as well, or let go)
    if (fi != null && (e.ctrlKey || e.metaKey || e.shiftKey)) {
      sysToggle(fi, sysHitPlace);
      return;
    }
    // (a click on one already picked with others: they all move together; a click elsewhere picks only it)
    const hitPl = fi != null && copiesOf(fi === proj.active ? design : proj.cabs[fi]) > 1 ? sysHitPlace : null,
      group = fi != null && sysPicks.length > 0 && sysIsPicked(fi, hitPl == null ? 0 : hitPl);
    if (fi != null && (sysNoPick || panSel() || npcSel())) {
      sysNoPick = false;
      activePan = null;
      activeNpc = null;
      renderCabTabs();
    }
    if (fi != null && !group) {
      if (sysPicks.length) sysPicks = [];
      // (a click on a cabinet picks it: the one the panel shows, outlined)
      if (fi !== proj.active) switchCab(fi);
    }
    if (fi != null) {
      commit();
      // (a cabinet with copies: the copy under the pointer is picked on its own, and moves on its own)
      const pl = hitPl;
      if (!group && pl !== pickedPlace(design)) {
        design.selPlace = pl;
        refreshSide();
        renderOutliner();
      }
      drag = {
        kind: 'sysmove',
        i: fi,
        place: pl,
        // (several picked: every one of them moves)
        list: group ? sysAllPicks().map((q) => ({ i: q.cab, place: q.place })) : null,
        wx,
        wy,
        ax: 0,
        ay: 0,
        moved: false,
      };
    } else
      // (on nothing: a drag pans; a click lets go of what was picked)
      drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: e.button === 0, empty: true, button: e.button };
    return;
  }
  // the right button: a selection box (left to right a window, right to left crossing, as Rhino's; Shift: the points
  // inside it, the boards' ends and the paths' corners); a right-click without a drag opens the menu
  if (e.button === 2) {
    drag = { kind: 'marquee', rhino: true, wx, wy, x2: wx, y2: wy, button: 2, click: true, pts: e.shiftKey };
    drag.sub = e.ctrlKey || e.metaKey;
    return;
  }
  // a selected point (or several): dragged together
  if (e.button === 0 && selPts && selPts.key === whereKey()) {
    const on = selPts.pts.find((q) => {
      const P = ptPos(q),
        [x, y] = P ? w2s(P.x, P.y) : [-1e9, -1e9];
      return hyp(x - sx, y - sy) < 8;
    });
    if (on) {
      commit();
      drag = { kind: 'pts', wx, wy, orig: selPts.pts.map(ptPos) };
      return;
    }
    selPts = null;
  }
  if (RH() && cmdWantsPoint()) {
    cmdGotPoint(cmdPoint(wx, wy));
    return;
  } // a running command is asking for a point
  const gt = e.button === 0 && gapAt(sx, sy);
  if (gt) {
    e.preventDefault();
    editGap(gt);
    return;
  } // a distance label (a driver's gaps, a board's lengths): type the distance
  if (flatView() && !VIEW) {
    if (e.button === 0) flatDown(e, sx, sy);
    return;
  } // Top, Bottom, Front, Back: a driver or port seen end-on, placing on a face (the rest runs below on the view's boards)
  if (micOn() && (!danceOn() || npcAtMic(micNpc())) && e.button === 0) {
    const [mx, my] = w2s(proj.mic.x, proj.mic.y);
    if (Math.hypot(sx - mx, sy - (my + 6)) < 15) {
      drag = { kind: 'mic', moved: false };
      draw();
      return;
    }
  }
  // a free board corner with the Select tool: drag it inward to bevel it (the size), or drag the bevel's end on the
  // long face along it (the angle)
  if (e.button === 0 && tool === 'select') {
    const bc = boardCornerAt(sx, sy);
    if (bc) {
      drag = { kind: 'bevel', bc, moved: false };
      return;
    }
  }
  // the room's ceiling and back wall move with a drag, but not while a drawing tool is out: the back wall sits flush
  // with the cabinet's back, so a board started on the back face would grab the wall instead
  const drawingTool = ['panel', 'fabric', 'boundary', 'arc', 'box', 'path'].includes(tool);
  if (micOn() && e.button === 0 && !drawingTool && room && room.ceil) {
    const [, cys] = w2s(0, room.yc);
    if (Math.abs(sy - cys) < 7) {
      drag = { kind: 'ceil' };
      cv.style.cursor = 'ns-resize';
      draw();
      return;
    }
  }
  if (micOn() && e.button === 0 && !drawingTool && room && room.wall) {
    const [wxs, wys] = w2s(room.xw, room.yf);
    if (Math.abs(sx - wxs) < 7 && (!room.floor || sy <= wys + 4)) {
      drag = { kind: 'wall' };
      cv.style.cursor = 'ew-resize';
      draw();
      return;
    }
  }
  if (tool === 'select') {
    const h = hit(wx, wy),
      picking = RH() && !!(cmd && cmd.step && cmd.step.select);
    // off the boards: a slat's hole (or a selected one's corner), or a slat by its outline (32-flat-views.js)
    const sh = !h && slatHoleAt(wx, wy),
      sl = !h && !sh && slatAt(wx, wy),
      fb = !h && !sh && !sl && fiberAt(wx, wy); // (fiberglass: a lining's band, or inside a filled chamber)
    // Ctrl-click: that thing in or out of the selection, the rest kept (Rhino mode keeps its own: Ctrl takes out)
    if (!RH() && (e.ctrlKey || e.metaKey)) {
      const it = sh ? { t: 'hole', id: sh.h.id } : sl ? { t: 'slat', id: sl.id } : h ? selOf(h) : fb || null;
      if (it) {
        if (h && h.twin) it.twin = true;
        toggleSel(it);
        return;
      }
    }
    // (the feet under the cabinet: 39-feet.js)
    if (!h && !sh && !sl && !(fb && fb.t === 'lining') && !RH() && feetAt(wx, wy)) return void pickFeet(e);
    if (sh) {
      sel = [{ t: 'hole', id: sh.h.id }];
      commit();
      drag = { kind: 'shole', hh: sh, pts0: sh.h.pts.map((q) => [...q]), q0: [wx, wy], moved: false };
      refreshSide();
      draw();
      return;
    }
    // Shift-click an acoustic panel (a lining): it in or out of the selection, to set several at once (not a filled
    // chamber: Shift-drag there still box-selects; Ctrl-click takes a fill)
    if (fb && fb.t === 'lining' && !h && e.shiftKey && !RH()) return void toggleSel({ t: 'lining', id: fb.id });
    if (fb && fb.t === 'lining' && !h) {
      // an acoustic panel (a lining): moved along its board like a board (onto another board's face too), or one end
      // pulled; on a side panel, its outline moved or an edge pulled
      const ln = (design.linings || []).find((q) => q.id === fb.id);
      if (ln) {
        sel = [{ t: 'lining', id: ln.id }];
        commit();
        const p = ln.pid > 0 || flatView() ? design.panels.find((q) => q.id === ln.pid) : null;
        drag = {
          kind: 'linmove',
          ln,
          end: fb.end,
          edges: fb.edges,
          span: p ? linSpan(ln, p) : null,
          rect: !p ? linRect(ln) : null,
          wx,
          wy,
          moved: false,
        };
        refreshSide();
        draw();
        return;
      }
    }
    if (fb && fb.t === 'fill' && !h) {
      // a chamber's fill: dragged by its seed (into another chamber, it fills that one)
      const f = design.fills.find((q) => q.id === fb.id);
      sel = [fb];
      commit();
      drag = { kind: 'fillmove', f, x0: f.x, y0: f.y, wx, wy, moved: false };
      refreshSide();
      draw();
      return;
    }
    if (sl) {
      sel = [{ t: 'slat', id: sl.id }];
      commit();
      drag = { kind: 'slatmove', s: sl, o: slatSnap(sl), wx, wy, moved: false };
      refreshSide();
      draw();
      return;
    }
    // a mouth in the side panel (40-mouths.js): by its outline, a selected one's corner, or inside a selected one
    const mh = !h && !sh && !fb && mouthHit(wx, wy);
    if (mh) {
      sel = [{ t: 'mouth', id: mh.m.id }];
      commit();
      drag = { kind: 'mouth', m: mh.m, i: mh.i, pts0: mh.m.pts.map((q) => ({ ...q })), wx, wy, moved: false };
      refreshSide();
      draw();
      return;
    }
    if (!h) {
      if (RH())
        drag = {
          kind: 'marquee',
          wx,
          wy,
          x2: wx,
          y2: wy,
          rhino: true,
          add: e.shiftKey || picking,
          sub: e.ctrlKey || e.metaKey,
        }; // window / crossing box
      else if (e.shiftKey) drag = { kind: 'marquee', wx, wy, x2: wx, y2: wy };
      else {
        sel = fb ? [fb] : []; // (dragging still pans)
        drag = { kind: 'pan', sx, sy, tx: view.tx, ty: view.ty, click: true };
        refreshSide();
      }
      draw();
      return;
    }
    if (RH()) {
      // Ctrl-click removes, Shift-click adds, and dragging one of several selected things moves them all
      const st = selOf(h);
      if (e.ctrlKey || e.metaKey) {
        sel = sel.filter((q) => !(q.t === st.t && q.id === st.id));
        refreshSide();
        draw();
        return;
      }
      if (e.shiftKey || picking) {
        if (!isSel(st.t, st.id)) sel = [...sel, st];
        refreshSide();
        if (picking) {
          draw();
          return;
        }
        // Shift-click adds to the selection, and a drag that follows still works: several things move together
        // (Shift keeps the move square); a single board falls through to its normal grab, with Ortho flipped.
        if (sel.length > 1) {
          commit();
          drag = moveDrag(wx, wy);
          draw();
          return;
        }
      }
      if (sel.length > 1 && isSel(st.t, st.id)) {
        commit();
        drag = moveDrag(wx, wy);
        refreshSide();
        draw();
        return;
      }
    }
    commit();
    if (h.t === 'arcpt') {
      sel = [{ t: 'arc', id: h.id }];
      drag = { kind: 'arcpt', id: h.id, k: h.k };
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'arc') {
      sel = [{ t: 'arc', id: h.id }];
      const g = design.arcs.find((q) => q.id === h.id);
      drag = { kind: 'arcmove', id: h.id, wx, wy, orig: JSON.parse(JSON.stringify(g)), moved: false };
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'pend' || h.t === 'bend') {
      const st = h.t === 'pend' ? 'panel' : 'boundary';
      if (!isSel(st, h.id)) {
        sel = [{ t: st, id: h.id }];
        refreshSide();
      }
      const arr0 = h.t === 'pend' ? design.panels : design.boundaries,
        p0 = arr0.find((q) => q.id === h.id);
      const ex = h.end === 1 ? p0.x1 : p0.x2,
        ey = h.end === 1 ? p0.y1 : p0.y2;
      drag = { kind: h.t, id: h.id, end: h.end, ex, ey, joints: jointEnds(h.t, h.id, h.end) };
      return;
    }
    if (h.t === 'panel' && h.zone === 'perp') {
      sel = [{ t: 'panel', id: h.id }];
      drag = startPerp(h.id, wx, wy);
      refreshSide();
      draw();
      return;
    }
    if (h.t === 'vert') {
      sel = [{ t: 'path', id: h.id }];
      drag = { kind: 'vert', id: h.id, i: h.i };
      refreshSide();
      return;
    }
    if (h.t === 'tubeflare' || h.t === 'tubelen' || h.t === 'tubedia' || h.t === 'cutflare') {
      drag = { kind: h.t, id: h.id, end: h.end, face: h.face, sg: h.sg };
      return;
    }
    if (h.t === 'tube') {
      if (!isSel('tube', h.id)) sel = e.shiftKey ? [...sel, { t: 'tube', id: h.id }] : [{ t: 'tube', id: h.id }];
      const tb = design.tubes.find((q) => q.id === h.id),
        along = ((wx - tb.x) * tb.nx + (wy - tb.y) * tb.ny) / (hyp(tb.nx, tb.ny) || 1);
      // (held by its tube, behind the board: pulled across, the tube follows the pointer and the open end turns)
      drag = { kind: 'tube', id: h.id, rel: along > 0 ? -1 : 1 };
      refreshSide();
      return;
    }
    if (h.t === 'driver') {
      // (each of an isobarik pair is selected on its own; dragging either moves the two)
      const it = h.twin ? { t: 'driver', id: h.id, twin: true } : { t: 'driver', id: h.id };
      if (!isSelDrv(h.id, h.twin)) sel = e.shiftKey ? [...sel, it] : [it];
      const dd = design.drivers.find((q) => q.id === h.id),
        gl = hyp(dd.nx, dd.ny) || 1;
      const along = ((wx - dd.x) * dd.nx + (wy - dd.y) * dd.ny) / gl; // + = in front of the cone
      const snap0 = {
        x: dd.x,
        y: dd.y,
        nx: dd.nx,
        ny: dd.ny,
        mount: dd.mount ? { ...dd.mount } : dd.mount,
        mountStyle: dd.mountStyle,
      };
      drag = { kind: 'driver', id: h.id, rel: along > 0 ? -1 : 1, flipped: false, good: snap0, bad: null };
      if (!isCD(specOf(dd.key))) drag.mount8 = mountStepStart(dd, wx, wy);
      refreshSide();
      return;
    }
    const t = h.t;
    if (!isSel(t, h.id)) sel = e.shiftKey ? [...sel, { t, id: h.id }] : [{ t, id: h.id }];
    drag = moveDrag(wx, wy);
    refreshSide();
    draw();
    return;
  }
  if (tool === 'panel' || tool === 'boundary' || tool === 'fabric') {
    const s = draft ? snap(wx, wy) : alignStart(snap(wx, wy), { x: wx, y: wy }); // (a new board's start: flush with faces)
    // a click on a driver (not on a board's end or corner, where a new board may start) selects it with Select
    const drv = !draft && s.kind !== 'end' && s.kind !== 'corner' && driverAt(wx, wy);
    if (drv) {
      setTool('select');
      sel = [{ t: 'driver', id: drv.id }];
      refreshSide();
      draw();
      return;
    }
    if (!draft)
      draft = {
        kind: tool === 'fabric' ? 'panel' : tool,
        fabric: tool === 'fabric',
        x1: s.x,
        y1: s.y,
        x2: s.x,
        y2: s.y,
        down: true,
      };
    else {
      finishLine();
    }
    draw();
    return;
  }
  if (tool === 'arc') {
    if (!draft) {
      const s = snap(wx, wy);
      draft = { kind: 'arc', stage: 1, a: { x: s.x, y: s.y }, b: { x: s.x, y: s.y } };
    } else if (draft.stage === 1) {
      if (hyp(draft.b.x - draft.a.x, draft.b.y - draft.a.y) * view.k > 10) {
        draft.stage = 2;
        draft.m = { x: (draft.a.x + draft.b.x) / 2, y: (draft.a.y + draft.b.y) / 2 };
      }
    } else {
      commit();
      const g = { id: nid(), a: draft.a, m: draft.m, b: draft.b };
      (design.arcs = design.arcs || []).push(g);
      draft = null;
      sel = [{ t: 'arc', id: g.id }];
      changed();
      const G = arcGeom(g);
      flash(
        G.c
          ? `Curved board: radius ${fmtL(G.c.r)}, ${((Math.abs(G.sweep) * 180) / Math.PI).toFixed(0)}° — drag its ends or the round middle handle to reshape it.`
          : 'That came out straight — drag the round middle handle sideways to bend it.',
      );
    }
    draw();
    return;
  }
  if (tool === 'box') {
    const base = boxBase(wx, wy);
    if (base) {
      // pressed on a board: drag out from it, square to it, and the other three sides of a box are added
      draft = { kind: 'boxon', id: base.id, side: 1, d: 0 };
      draw();
      return;
    }
    const s = snap(wx, wy, { noObjects: true });
    draft = { kind: 'box', x1: s.x, y1: s.y, x2: s.x, y2: s.y };
    return;
  }
  if (tool === 'mouth') return void mouthClick(wx, wy, e);
  if (tool === 'path') {
    const s = snap(wx, wy, { noObjects: true, from: draft && draft.pts[draft.pts.length - 1], free: e.shiftKey });
    if (!draft) draft = { kind: 'path', pts: [{ x: s.x, y: s.y }] };
    else {
      const last = draft.pts[draft.pts.length - 1];
      if (hyp(last.x - s.x, last.y - s.y) < 3 / view.k) {
        finishPath();
        return;
      }
      draft.pts.push({ x: s.x, y: s.y });
    }
    draw();
    return;
  }
  if (tool === 'driver') {
    // on a driver that is already there (any of its drawing, the part over the baffle too): select it with the Select
    // tool instead of mounting another on top
    const there = driverAt(wx, wy);
    if (there) {
      setTool('select');
      sel = [{ t: 'driver', id: there.id }];
      refreshSide();
      draw();
      return;
    }
    placeDriver(wx, wy);
    return;
  }
  if (tool === 'hole') {
    // a 3" weight-saving hole through the board clicked, where the view's slice crosses it
    const there = hit(wx, wy),
      p = there && (there.t === 'panel' || there.t === 'pend') && design.panels.find((q) => q.id === there.id);
    if (!p || p.arc) {
      // (inside a slat, off the boards: a hole through the slat, seen face-on from the side)
      const sl = !flatView() && slatsByZ().find((s) => wx > s.x0 && wx < s.x1 && wy > s.y0 && wy < s.y1);
      if (sl) return void addHole({ slat: sl, ...sl }, wx, wy);
      return void flash('Click a board or a slat.');
    }
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
    addHole(p, ((wx - p.x1) * (p.x2 - p.x1) + (wy - p.y1) * (p.y2 - p.y1)) / L, sliceSet() ?? design.W / 2);
    return;
  }
  if (tool === 'tube') {
    const there = hit(wx, wy);
    if (there && (there.t === 'tubeflare' || there.t === 'tubelen' || there.t === 'tubedia')) {
      // the selected port's handles work with this tool too
      commit();
      drag = { kind: there.t, id: there.id, end: there.end };
      return;
    }
    if (there && there.t === 'tube') {
      setTool('select');
      sel = [{ t: 'tube', id: there.id }];
      refreshSide();
      draw();
      return;
    }
    // press on a board and drag: along the board sets its diameter, away from it its length (a plain click: 4" × 8")
    const b = nearestPanel(wx, wy);
    if (!b || b.d > 120 / view.k + design.t)
      return void flash('Click on (or next to) a board to put a round port through it.');
    drag = { kind: 'tubedraw', p: b.p, wx, wy, sx: e.clientX, sy: e.clientY, tb: null };
    return;
  }
  if (tool === 'fiber') {
    placeFiber(wx, wy);
    return;
  }
});
const moveDrag = (wx, wy) => ({
  kind: 'move',
  wx,
  wy,
  orig: JSON.parse(
    JSON.stringify({
      panels: design.panels,
      paths: design.paths,
      drivers: design.drivers,
      boundaries: design.boundaries,
      arcs: design.arcs || [],
    }),
  ),
  moved: false,
});
/** put one thing in the selection, or take it out if it is there (Ctrl-click) */
function toggleSel(it) {
  const same = (q) => q.t === it.t && q.id === it.id && !!q.twin === !!it.twin;
  sel = sel.some(same) ? sel.filter((q) => !same(q)) : [...sel, it];
  refreshSide();
  draw();
}
/** the selectable thing a hit belongs to (a grabbed end or vertex selects its board, divider, curved board or path) */
function selOf(h) {
  if (h.t === 'pend') return { t: 'panel', id: h.id };
  if (h.t === 'bend') return { t: 'boundary', id: h.id };
  if (h.t === 'arcpt') return { t: 'arc', id: h.id };
  if (h.t === 'vert') return { t: 'path', id: h.id };
  return { t: h.t, id: h.id };
}
cv.addEventListener('pointermove', (e) => {
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  mouse = { x: sx, y: sy, wx, wy };
  if (RH()) showCoords(wx, wy);
  if (drag && drag.kind === 'sysmic') {
    const g = snapStep();
    drag.du = Math.round((wx - drag.wx) / g) * g;
    drag.dv = Math.round((wy - drag.wy) / g) * g;
    draw();
    return;
  }
  if (drag && drag.kind === 'sysbox') {
    drag.x2 = wx;
    drag.y2 = wy;
    if (hyp(sx - drag.sx, sy - drag.sy) > 3) drag.click = false;
    draw();
    return;
  }
  if (drag && drag.kind === 'sysmove') {
    cv.style.cursor = 'grabbing';
    const g = snapStep(),
      du = Math.round((wx - drag.wx) / g) * g;
    let dv = Math.round((wy - drag.wy) / g) * g;
    // (from the front, back or side: no lower than the floor)
    if (sysHasFloor(sysFv()) && dv < 0) {
      if (drag.below == null) drag.below = sysRoomBelow(drag.list || [{ i: drag.i, place: drag.place }]);
      dv = Math.max(dv, -drag.below);
    }
    // (a ground-stacked cabinet: held by the physics as it is dragged, what stands on it carried or not)
    if (drag.live == null && (du || dv))
      drag.live = physGrab(drag.list || [{ i: drag.i, place: drag.place }], sysFv(), {
        i: drag.i,
        place: drag.place,
        u: drag.wx,
        v: drag.wy,
      });
    if (drag.live) {
      drag.du = du;
      drag.dv = dv;
      drag.moved = true;
      if (phys && phys.grab) {
        phys.grab.du = du;
        phys.grab.dv = dv;
      }
      return;
    }
    if (du !== drag.ax || dv !== drag.ay) {
      // (only its picture moves while dragging; the cabinet is moved once, when let go)
      drag.ax = du;
      drag.ay = dv;
      drag.moved = true;
      draw();
    }
    return;
  }
  if (drag && drag.kind === 'cabmove') {
    const g = snapStep(),
      dx = Math.round((wx - drag.wx) / g) * g,
      dy = Math.round((wy - drag.wy) / g) * g;
    if (dx !== drag.ax || dy !== drag.ay) {
      // (its outline moves while dragging; the cabinet is moved once, when let go)
      drag.ax = dx;
      drag.ay = dy;
      drag.moved = true;
      draw();
    }
    return;
  }
  if (drag && drag.kind === 'slice') {
    // (as the slider: half the view's height is the whole cabinet, up or to the left)
    const { r, k } = drag,
      per = (r.hi - r.lo) / (view.h / 2 || 1);
    SLICE[k] = clamp(drag.v0 + (drag.sy - sy) * per, r.lo, r.hi);
    SLICEW[k] = clamp(drag.w0 + (drag.sx - sx) / (view.h / 2 || 1), 0, 1); // (the thickness: a share of the way)
    draw();
    return;
  }
  // System mode: a hand over a cabinet (or the mic): it can be picked up and moved
  if (appMode() !== 'cabinet' && !drag) {
    let over = sysFlatHit(wx, wy) != null;
    if (!over && micOn()) {
      const m = sysMicUV(sysFv()),
        [mx, my] = w2s(m[0], m[1]);
      over = Math.hypot(sx - mx, sy - my) < 15;
    }
    const c = over ? 'grab' : '';
    if (cv.style.cursor !== c) cv.style.cursor = c;
    if (hover) ((hover = null), draw());
    return;
  }
  if (flatView() && !VIEW && !(drag && drag.kind === 'pan')) {
    flatMove(sx, sy);
    return;
  }
  if (drag) {
    if (drag.kind === 'pan') {
      view.tx = drag.tx + sx - drag.sx;
      view.ty = drag.ty + sy - drag.sy;
      if (hyp(sx - drag.sx, sy - drag.sy) > 3) {
        drag.click = false;
        view.auto = false;
      }
      draw();
      return;
    }
    if (flatView() && !VIEW) return;
    if (drag.kind === 'marquee') {
      drag.x2 = wx;
      drag.y2 = wy;
      if (hyp(sx - w2s(drag.wx, drag.wy)[0], sy - w2s(drag.wx, drag.wy)[1]) > 3) drag.click = false;
      draw();
      return;
    }
    if (drag.kind === 'linmove') {
      dragLining(drag, wx, wy);
      drag.moved = true;
      liveChanged();
      return;
    }
    if (drag.kind === 'fillmove') {
      drag.f.x = r1(drag.x0 + wx - drag.wx);
      drag.f.y = r1(drag.y0 + wy - drag.wy);
      drag.moved = true;
      liveChanged();
      return;
    }
    if (drag.kind === 'mouth') {
      mouthDrag(drag, wx, wy);
      drag.moved = true;
      liveChanged();
      return;
    }
    if (drag.kind === 'shole' || drag.kind === 'slatmove') {
      if (drag.kind === 'shole') dragHole(drag.hh, drag, [wx, wy]);
      else moveSlat(drag.s, drag.o, wx - drag.wx, wy - drag.wy, 0);
      drag.moved = true;
      liveChanged();
      return;
    }
    if (drag.kind === 'pts') {
      // every selected point by the same move, to the grid
      const g = snapStep(),
        dx = Math.round((wx - drag.wx) / g) * g,
        dy = Math.round((wy - drag.wy) / g) * g;
      selPts.pts.forEach((q, i) => setPtPos(q, drag.orig[i].x + dx, drag.orig[i].y + dy));
      liveChanged();
      return;
    }
    if (drag.kind === 'mic') {
      if (volOn()) {
        // the whole volume moves with it
        const v = proj.mic.vol,
          into = -(room.side || 1);
        let dc = into * (wx - room.xw) - (v.d[0] + v.d[1]) / 2,
          hc = wy - room.yf - (v.h[0] + v.h[1]) / 2;
        dc = Math.max(dc, -v.d[0]);
        hc = Math.max(hc, -v.h[0]);
        if (room.ceil) hc = Math.min(hc, room.H - v.h[1]);
        v.d = [v.d[0] + dc, v.d[1] + dc];
        v.h = [v.h[0] + hc, v.h[1] + hc];
        volCentre();
      } else {
        proj.mic.x = wx;
        proj.mic.y = wy;
        proj.mic.auto = false;
        npcEarClamp();
      }
      drag.moved = true;
      micLive();
      return;
    }
    if (drag.kind === 'ceil' && room) {
      let H = wy - room.yf;
      if (snapStep()) H = Math.round(H / snapStep()) * snapStep();
      proj.mic.ceilH = Math.max(300, H);
      roomUpdate();
      micLive();
      return;
    }
    if (drag.kind === 'wall' && room) {
      let g = room.side * (wx - room.back);
      if (snapStep()) g = Math.round(g / snapStep()) * snapStep();
      proj.mic.gap = Math.max(0, g);
      roomUpdate();
      micLive();
      return;
    }
    if (drag.kind === 'bevel') {
      cv.style.cursor = bevelCursor(drag.bc);
      const { p, F, handle } = drag.bc,
        mx = wx - F.c.x,
        my = wy - F.c.y;
      if (!drag.moved) {
        commit();
        drag.moved = true;
      }
      const cur = { mm: 0, shape: 0, ang: 45, ...(F.bev || {}) }; // a new bevel starts rounded
      if (handle === 'angle' && cur.mm > 0) {
        // along the long face, 1 mm steps: the angle follows from the two lengths
        const b = Math.max(1, Math.min(0.45 * F.L, Math.round(mx * F.ex[0] + my * F.ex[1])));
        cur.ang = Math.max(15, Math.min(75, (Math.atan(cur.mm / b) * 180) / Math.PI));
      } else if (F.rab) {
        // a rabbet's outside corner: inward along the bisector, one size for both faces (and both boards), 1 mm steps
        const most = Math.floor(F.mitre.most);
        cur.mm = Math.max(0, Math.min(most, Math.round((mx * F.ey[0] + my * F.ey[1]) * F.mitre.k)));
        setRabBev(F.rab, cur.mm > 0 ? { mm: cur.mm, shape: cur.shape } : null);
        drag.bc = { ...drag.bc, F: rabFrameOf(F.rab) || F };
        liveChanged();
        return;
      } else if (F.mitre) {
        // a mitre's outer corner: inward along the joint's bisector; the size is each face's length, 1 mm steps
        const most = Math.floor(F.mitre.most);
        cur.mm = Math.max(0, Math.min(most, Math.round((mx * F.ey[0] + my * F.ey[1]) * F.mitre.k)));
        setMitreBev(p, F.key, drag.bc.i, cur.mm > 0 ? { mm: cur.mm, shape: cur.shape, ang: 45 } : null);
        drag.bc = { ...drag.bc, F: HG.cornerFrame(p, design.t, drag.bc.i) };
        liveChanged();
        return;
      } else {
        // inward along the board's end, 1 mm steps
        cur.mm = Math.max(0, Math.min(Math.floor(F.T), Math.round(mx * F.ey[0] + my * F.ey[1])));
      }
      p.bev = { ...(p.bev || {}) };
      if (cur.mm > 0) p.bev[F.key] = { mm: cur.mm, shape: cur.shape, ang: cur.ang };
      else delete p.bev[F.key];
      // the two bevels at one end share the board's end: past the meeting point, this one pushes the other back
      const other = F.key[0] + (F.key[1] === '+' ? '-' : '+'),
        ob = p.bev[other];
      if (ob && cur.mm + ob.mm > F.T) {
        const left = Math.floor(F.T - cur.mm);
        if (left > 0) p.bev[other] = { ...ob, mm: left };
        else delete p.bev[other];
      }
      if (!Object.keys(p.bev).length) delete p.bev;
      drag.bc = { ...drag.bc, F: HG.cornerFrame(p, design.t, drag.bc.i) };
      drag.bc.F.c = F.c; // (the square corner stays the reference)
      liveChanged();
      return;
    }
    if (drag.kind === 'pend' || drag.kind === 'bend') {
      const arr = drag.kind === 'pend' ? design.panels : design.boundaries;
      const p = arr.find((q) => q.id === drag.id);
      const other = drag.end === 1 ? { x: p.x2, y: p.y2 } : { x: p.x1, y: p.y1 };
      // ends joined at this corner move together; holding Shift pulls this end loose on its own
      const together = !looseKey(e) && drag.joints.length;
      const excl = new Set([p.id, ...(together ? drag.joints.filter((j) => j.kind === 'pend').map((j) => j.id) : [])]);
      let s = snap(wx, wy, { from: other, exclude: excl, free: e.altKey });
      if (s.kind !== 'corner') s = alignEnd(s, other, excl, { x: wx, y: wy }); // Align: line up with other faces
      if (drag.end === 1) {
        p.x1 = r2(s.x);
        p.y1 = r2(s.y);
      } else {
        p.x2 = r2(s.x);
        p.y2 = r2(s.y);
      }
      const dx = together ? s.x - drag.ex : 0,
        dy = together ? s.y - drag.ey : 0;
      for (const j of drag.joints) {
        const q = (j.kind === 'pend' ? design.panels : design.boundaries).find((r) => r.id === j.id);
        if (!q) continue;
        if (j.end === 1) {
          q.x1 = r2(j.x + dx);
          q.y1 = r2(j.y + dy);
        } else {
          q.x2 = r2(j.x + dx);
          q.y2 = r2(j.y + dy);
        }
      }
      drag.loose = !!(looseKey(e) && drag.joints.length);
      snapInfo = s;
      liveChanged();
      return;
    }
    if (drag.kind === 'arcpt') {
      const g = design.arcs.find((q) => q.id === drag.id);
      if (!g) return;
      if (drag.k === 'm') {
        // bend handle: the arc passes through the cursor
        const s = snap(wx, wy, { noObjects: true });
        g.m = { x: rr2(s.x), y: rr2(s.y) };
      } else {
        const excl = new Set(design.panels.filter((q) => q.arc === g.id).map((q) => q.id));
        const mid0 = arcMid(g),
          s = snap(wx, wy, { exclude: excl, from: drag.k === 'a' ? g.b : g.a, free: e.altKey });
        g[drag.k] = { x: rr2(s.x), y: rr2(s.y) };
        g.m = mid0;
        snapInfo = s; // ends move, the bend stays put
      }
      liveChanged();
      return;
    }
    if (drag.kind === 'arcmove') {
      const g = design.arcs.find((q) => q.id === drag.id);
      if (!g) return;
      const gs = snapStep();
      let dx = Math.round((wx - drag.wx) / gs) * gs,
        dy = Math.round((wy - drag.wy) / gs) * gs;
      if (orthoKey(e)) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      for (const k of ['a', 'm', 'b']) g[k] = { x: drag.orig[k].x + dx, y: drag.orig[k].y + dy };
      drag.moved = drag.moved || dx || dy;
      liveChanged();
      return;
    }
    if (drag.kind === 'vert') {
      const p = design.paths.find((q) => q.id === drag.id);
      const prev = p.pts[drag.i - 1] || p.pts[drag.i + 1];
      const s = snap(wx, wy, { noObjects: true, from: prev, free: e.shiftKey });
      p.pts[drag.i] = { x: s.x, y: s.y };
      p.auto = false;
      liveChanged();
      return;
    }
    if (drag.kind === 'cutflare') {
      // the flare's size: how far the pointer is in from the corner, along its diagonal (the two faces' flares share
      // the board's thickness)
      const d = design.drivers.find((q) => q.id === drag.id),
        c = d && cutCorners(d).find((q) => q.face === drag.face && q.sg === drag.sg);
      if (c) {
        const other = cutFlare(d, drag.face === 'f' ? 'b' : 'f').mm,
          mm = clamp(
            Math.round(((wx - c.C.x) * c.dir[0] + (wy - c.C.y) * c.dir[1]) * Math.SQRT2),
            0,
            Math.max(0, c.T - other),
          );
        d.cutFlare = { ...(d.cutFlare || {}), [drag.face]: { mm, shape: cutFlare(d, drag.face).shape } };
      }
      liveChanged();
      return;
    }
    if (drag.kind === 'tubelen' || drag.kind === 'tubedia') {
      // the length: the inner end pulled along the tube (never shorter than the board is thick); the diameter: the
      // wall pulled out from the axis; both on the grid
      const tb = (design.tubes || []).find((q) => q.id === drag.id);
      if (tb) {
        const G = tubeGeom(tb),
          g = snapStep(),
          rel = { x: wx - tb.x, y: wy - tb.y };
        if (drag.kind === 'tubelen')
          tb.L = Math.max(tubeBoardT(tb), Math.round((G.vo - (rel.x * G.nx + rel.y * G.ny)) / g) * g);
        else {
          const u = Math.abs(rel.x * G.ux + rel.y * G.uy);
          tb.d = Math.max(g, Math.round((2 * Math.max(0, u - TUBE_WALL)) / g) * g);
        }
      }
      liveChanged();
      return;
    }
    if (drag.kind === 'tubeflare') {
      // the flare's size: how far the handle is pulled along the tube from its end, up to half the tube
      const tb = (design.tubes || []).find((q) => q.id === drag.id);
      if (tb) {
        const G = tubeGeom(tb),
          v = (wx - tb.x) * G.nx + (wy - tb.y) * G.ny,
          mm = clamp(Math.round(drag.end === 'o' ? G.vo - v : v - G.vi), 0, Math.floor(G.L / 2)),
          f = tubeFlare(tb, drag.end);
        tb.flare = { ...(tb.flare || {}), [drag.end]: { mm, shape: f.shape } };
      }
      liveChanged();
      return;
    }
    if (drag.kind === 'tubedraw') {
      drag.tb = hyp(e.clientX - drag.sx, e.clientY - drag.sy) > 4 ? tubeFromDrag(drag, wx, wy) : null;
      draw();
      return;
    }
    if (drag.kind === 'tube') {
      const tb = (design.tubes || []).find((q) => q.id === drag.id);
      if (tb) moveDriverTo(tb, wx, wy, true, drag.rel); // (along its board; across it, the tube turns round)
      liveChanged();
      return;
    }
    if (drag.kind === 'driver') {
      const d = design.drivers.find((q) => q.id === drag.id),
        before = Math.sign(d.nx * 1e3 + d.ny);
      const style0 = d.mountStyle;
      moveDriverTo(d, wx, wy, true, drag.rel);
      if (drag.mount8) mountStepMove(d, drag.mount8, wx, wy);
      drag.bad = driverHits(d);
      if (!drag.bad)
        drag.good = {
          x: d.x,
          y: d.y,
          nx: d.nx,
          ny: d.ny,
          mount: d.mount ? { ...d.mount } : d.mount,
          mountStyle: d.mountStyle,
        };
      if (drag.bad)
        flash(
          `The driver would cut into ${partNames().get(drag.bad.id) || 'a board'} — let go and it returns to the last spot where it fits.`,
        );
      else if (Math.sign(d.nx * 1e3 + d.ny) !== before)
        flash(`${MOUNT_NAMES[d.mountStyle || 'front']} · the cone now fires the other way.`);
      else if (d.mountStyle !== style0) flash(MOUNT_NAMES[d.mountStyle || 'front'] + '.');
      liveChanged();
      return;
    }
    if (drag.kind === 'perp') {
      applyPerp(drag, wx, wy);
      liveChanged();
      return;
    }
    if (drag.kind === 'move') {
      const g = snapStep();
      let dx = Math.round((wx - drag.wx) / g) * g,
        dy = Math.round((wy - drag.wy) / g) * g;
      if (orthoKey(e)) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
      }
      const o = drag.orig;
      // faces snap onto faces: a moved board's outline lines up, across and up, with the other boards' outlines
      // (its bottom face lands on a shelf's top face, its side flush with a wall) when within 10 px
      {
        const ids = new Set(sel.filter((q) => q.t === 'panel').map((q) => q.id));
        if (ids.size) {
          const mine = o.panels.filter((q) => ids.has(q.id)).flatMap((q) => HG.panelOutline(q, design.t)),
            theirs = design.panels.filter((q) => !ids.has(q.id) && !q.arc).flatMap((q) => HG.panelOutline(q, design.t)),
            rx = wx - drag.wx,
            ry = wy - drag.wy,
            tol = 10 / view.k;
          const near = (k, raw) => {
            let best = null;
            for (const m of mine)
              for (const t of theirs) {
                const d = t[k] - (m[k] + raw);
                if (Math.abs(d) < tol && (!best || Math.abs(d) < Math.abs(best))) best = d;
              }
            return best == null ? null : raw + best;
          };
          const sx2 = near('x', rx),
            sy2 = near('y', ry);
          if (sx2 != null && !(orthoKey(e) && dx === 0)) dx = sx2;
          if (sy2 != null && !(orthoKey(e) && dy === 0)) dy = sy2;
        }
      }
      for (const s of sel) {
        if (s.t === 'arc') {
          const p = (design.arcs || []).find((q) => q.id === s.id),
            q = (o.arcs || []).find((q) => q.id === s.id);
          if (p && q) for (const k of ['a', 'm', 'b']) p[k] = { x: q[k].x + dx, y: q[k].y + dy };
        }
        if (s.t === 'panel' || s.t === 'boundary') {
          const k = s.t === 'panel' ? 'panels' : 'boundaries',
            p = design[k].find((q) => q.id === s.id),
            q = o[k].find((q) => q.id === s.id);
          if (p && q) {
            p.x1 = q.x1 + dx;
            p.x2 = q.x2 + dx;
            p.y1 = q.y1 + dy;
            p.y2 = q.y2 + dy;
          }
        }
        if (s.t === 'path') {
          const p = design.paths.find((q) => q.id === s.id),
            q = o.paths.find((q) => q.id === s.id);
          if (p && q) {
            p.pts = q.pts.map((v) => ({ x: v.x + dx, y: v.y + dy }));
            if (dx || dy) p.auto = false;
          }
        }
        if (s.t === 'driver') {
          const p = design.drivers.find((q) => q.id === s.id),
            q = o.drivers.find((q) => q.id === s.id);
          if (p && q) {
            p.x = q.x + dx;
            p.y = q.y + dy;
            if (!sel.some((t) => t.t === 'panel' && p.mount && t.id === p.mount.pid)) mountDriver(p);
          }
        }
      }
      drag.moved = drag.moved || dx || dy;
      liveChanged();
      return;
    }
  }
  if (RH() && cmdWantsPoint()) {
    const p = cmdPoint(wx, wy);
    cmd.cur = p;
    snapInfo = p;
    if (cmd.step.live) cmd.step.live(p);
    cv.style.cursor = 'crosshair';
    draw();
    return;
  }
  if (draft) {
    if (draft.kind === 'panel' || draft.kind === 'boundary') {
      let s = snap(wx, wy, { from: { x: draft.x1, y: draft.y1 }, free: e.shiftKey });
      if (s.kind !== 'corner') s = alignEnd(s, { x: draft.x1, y: draft.y1 }, null, { x: wx, y: wy }); // Align
      draft.x2 = s.x;
      draft.y2 = s.y;
      snapInfo = s;
      draw();
      return;
    }
    if (draft.kind === 'box') {
      const s = snap(wx, wy, { noObjects: true });
      draft.x2 = s.x;
      draft.y2 = s.y;
      draw();
      return;
    }
    if (draft.kind === 'boxon') {
      const p = design.panels.find((q) => q.id === draft.id);
      if (p) {
        const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
          d = ((wx - p.x1) * -(p.y2 - p.y1) + (wy - p.y1) * (p.x2 - p.x1)) / L, // how far square off the board
          face = (p.t || design.t) / 2,
          step = snapStep(),
          inside = Math.max(step, Math.round((Math.abs(d) - face - design.t) / step) * step); // the inside, on the grid
        draft.side = d < 0 ? -1 : 1;
        draft.d = inside + face + design.t;
      }
      draw();
      return;
    }
    if (draft.kind === 'arc') {
      if (draft.stage === 1) {
        const s = snap(wx, wy, { from: draft.a, free: e.shiftKey });
        draft.b = { x: s.x, y: s.y };
        snapInfo = s;
      } else {
        const s = snap(wx, wy, { noObjects: true });
        draft.m = { x: s.x, y: s.y };
      }
      draw();
      return;
    }
    if (draft.kind === 'path') {
      const s = snap(wx, wy, { noObjects: true, from: draft.pts[draft.pts.length - 1], free: e.shiftKey });
      draft.cur = s;
      draw();
      return;
    }
    if (draft.kind === 'mouth') return void draw();
  }
  if (tool === 'panel' || tool === 'boundary' || tool === 'fabric')
    snapInfo = draft ? snap(wx, wy) : alignStart(snap(wx, wy), { x: wx, y: wy });
  else snapInfo = null;
  // (the Round port tool: a port and its handles answer the pointer too)
  const h =
    tool === 'select'
      ? hit(wx, wy)
      : tool === 'tube'
        ? ((q) => (q && /^tube/.test(q.t) ? q : null))(hit(wx, wy))
        : null;
  hover = h;
  const bc = tool === 'select' ? boardCornerAt(sx, sy) : null,
    sh = tool === 'select' && !h && !bc && !flatView() ? slatHoleAt(wx, wy) : null;
  holeHot = sh && sh.arc != null ? { id: sh.h.id, i: sh.arc } : null;
  cv.style.cursor = bc ? bevelCursor(bc) : sh && (sh.k != null || sh.arc != null) ? 'crosshair' : cursorFor(h);
  draw();
});
/** a bevel handle's cursor: on the corner and the size's dot, a two-way arrow at 45° to the board, pointing at the
 *  corner (on a level board, a diagonal); on the angle's dot, the ordinary pointer */
function bevelCursor(bc) {
  if (bc.handle === 'angle') return 'default';
  const d = bc.F.mitre ? bc.F.ey : [bc.F.ex[0] + bc.F.ey[0], bc.F.ex[1] + bc.F.ey[1]], // (a mitre's: its bisector)
    [x0, y0] = w2s(0, 0),
    [x1, y1] = w2s(d[0], d[1]),
    a = ((Math.atan2(y1 - y0, x1 - x0) * 180) / Math.PI + 180) % 180, // 0..180 on screen
    k = Math.round(a / 45) % 4;
  return ['ew-resize', 'nwse-resize', 'ns-resize', 'nesw-resize'][k];
}
cv.addEventListener('pointerleave', () => {
  if (drag) return;
  mouse.out = true;
  hover = null;
  draw();
});
cv.addEventListener('pointerup', (e) => {
  if (drag && drag.kind === 'pan' && drag.empty && drag.button === 0) {
    // (System mode: a click on nothing, not a drag: nothing picked)
    const w = drag;
    drag = null;
    if (w.click) sysDeselect();
    else draw();
    return;
  }
  if (drag && drag.kind === 'sysbox') {
    const w = drag;
    // (a right-click that didn't drag: as before, a right-click; a Shift + click: that cabinet, or copy, picked as well)
    if (w.click && w.button === 0) {
      drag = null;
      const fi = sysFlatHit(w.wx, w.wy);
      if (fi != null) sysToggle(fi, sysHitPlace);
      draw();
      return;
    } else if (w.click) drag = { kind: 'pan', button: 2, click: true, sx: w.sx, sy: w.sy, tx: view.tx, ty: view.ty };
    else {
      drag = null;
      sysBoxPick(w);
      draw();
      return;
    }
  }
  if (drag && drag.kind === 'sysmic') {
    // the mic let go: moved there, and heard from there
    const w = drag;
    drag = null;
    if (w.du || w.dv) {
      commit();
      sysMicMove(w.fv, w.du, w.dv);
      saveProject();
      simulate();
      sync3d();
    }
    draw();
    return;
  }
  if (drag && drag.kind === 'sysmove') {
    const w = drag;
    drag = null;
    if (w.live) {
      // (let go: it falls or settles from there; its new place written when all is still)
      physRelease(w.du || 0, w.dv || 0);
      return;
    }
    if (w.moved && (w.ax || w.ay)) {
      const moved = w.list || [{ i: w.i, place: w.place }];
      for (const q of moved) sysFlatMove(q.i, w.ax, w.ay, q.place);
      saveProject();
      physSoon(moved); // (let go: the physics settles them, and what stands on them, where they were put)
      changed();
    } else {
      undo.pop();
      // (a plain click on one of several picked: only it, now)
      if (w.list) {
        sysPicks = [];
        if (w.i !== proj.active) switchCab(w.i);
        design.selPlace = w.place;
        sysPicksChanged();
      } else draw();
    }
    return;
  }
  if (drag && drag.kind === 'cabmove') {
    const w = drag;
    drag = null;
    if (w.moved && (w.ax || w.ay)) {
      shiftDesign(design, w.ax, w.ay);
      changed();
    } else {
      undo.pop();
      draw();
    }
    return;
  }
  if (drag && drag.kind === 'slice') {
    drag = null;
    renderStatus(); // (the O lit, its slider where the slice is)
    return;
  }
  if (flatDrag) return flatUp();
  if (drag && drag.kind === 'tubedraw') {
    const dr = drag;
    drag = null;
    if (!dr.tb)
      placeTube(dr.wx, dr.wy); // a click: the standard size
    else {
      commit();
      dr.tb.id = nid();
      (design.tubes || (design.tubes = [])).push(dr.tb);
      sel = [{ t: 'tube', id: dr.tb.id }];
      changed();
    }
    draw();
    return;
  }
  if (e.button === 0 && !(cmd && cmd.step)) rh.dist = rh.ang = null; // a typed distance / angle lasts for one point
  if (drag && (drag.kind === 'ceil' || drag.kind === 'wall')) {
    drag = null;
    cv.style.cursor = '';
    simulate();
    saveProject();
    draw();
    return;
  }
  if (drag && drag.kind === 'mic') {
    drag = null;
    if (micMoved) {
      cancelAnimationFrame(micMoved);
      micMoved = 0;
    }
    simulate();
    saveProject();
    draw();
    return;
  }
  // (a right-click that didn't drag: the menu, as from a pan)
  if (drag && drag.kind === 'marquee' && drag.button === 2 && drag.click)
    drag = { kind: 'pan', button: 2, click: true };
  if (
    drag &&
    (drag.kind === 'shole' ||
      drag.kind === 'slatmove' ||
      drag.kind === 'fillmove' ||
      drag.kind === 'linmove' ||
      drag.kind === 'mouth')
  ) {
    const was = drag;
    drag = null;
    if (was.moved) changed();
    else {
      undo.pop();
      draw();
    }
    return;
  }
  if (drag && drag.kind === 'pts') {
    drag = null;
    changed();
    return;
  }
  if (drag && drag.kind === 'marquee' && drag.pts) {
    pickPts(drag);
    drag = null;
    draw();
    return;
  }
  if (drag) {
    if (drag.kind === 'marquee' && drag.rhino) rhMarquee(drag);
    else if (drag.kind === 'marquee') {
      const x0 = Math.min(drag.wx, drag.x2),
        x1 = Math.max(drag.wx, drag.x2),
        y0 = Math.min(drag.wy, drag.y2),
        y1 = Math.max(drag.wy, drag.y2);
      const inside = (x, y) => x >= x0 && x <= x1 && y >= y0 && y <= y1;
      sel = [];
      design.panels.forEach((p) => {
        if (pickable(p) && inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'panel', id: p.id });
      });
      design.boundaries.forEach((p) => {
        if (inside(p.x1, p.y1) && inside(p.x2, p.y2)) sel.push({ t: 'boundary', id: p.id });
      });
      design.paths.forEach((p) => {
        if (p.pts.every((q) => inside(q.x, q.y))) sel.push({ t: 'path', id: p.id });
      });
      design.drivers.forEach((p) => {
        if (inside(p.x, p.y)) sel.push({ t: 'driver', id: p.id });
      });
      refreshSide();
    } else if (drag.kind === 'move' && !drag.moved) {
      undo.pop();
    } else if (drag.kind === 'arcmove' && !drag.moved) {
      undo.pop();
    } else if (drag.kind === 'arcpt' || drag.kind === 'arcmove') {
      changed();
    } else if (drag.kind === 'perp' && !drag.moved) {
      undo.pop();
    } else if (
      drag.kind === 'driver' &&
      drag.bad &&
      drag.bad.driver &&
      design.drivers.find((q) => q.id === drag.id).key === drag.bad.driver.key
    ) {
      // let go on a driver of the same model: back where it was, then the choice of stacking it with that one
      const d = design.drivers.find((q) => q.id === drag.id),
        [sx, sy] = pt(e);
      if (d && drag.good) Object.assign(d, drag.good);
      const onto = drag.bad.driver;
      drag = null;
      draw();
      openStackMenu(onto, d, sx, sy);
      return;
    } else if (drag.kind === 'driver' && drag.bad) {
      const d = design.drivers.find((q) => q.id === drag.id);
      if (d && drag.good) Object.assign(d, drag.good);
      drag = null;
      changed();
      flash('Moved back to the last position where the driver fits.');
      return;
    } else if (drag.kind === 'pan' && drag.button === 2 && drag.click) {
      const [sx, sy] = pt(e);
      drag = null;
      if (flatView() && !VIEW && flatMenu(sx, sy)) return; // (a driver or port seen end-on)
      if (RH()) rhRightClick(sx, sy);
      else openJointMenu(sx, sy);
      return;
    } else if (
      drag.kind === 'driver' ||
      drag.kind === 'tube' ||
      drag.kind === 'tubeflare' ||
      drag.kind === 'tubelen' ||
      drag.kind === 'tubedia' ||
      drag.kind === 'cutflare' ||
      drag.kind === 'move' ||
      (drag.kind === 'bevel' && drag.moved) ||
      drag.kind === 'pend' ||
      drag.kind === 'vert' ||
      drag.kind === 'bend' ||
      drag.kind === 'perp'
    ) {
      if (drag.kind === 'vert' && design.autoCenter) {
        /* keep manual position */
      }
      changed();
    }
    drag = null;
    snapInfo = null;
    draw();
    return;
  }
  if (draft && (draft.kind === 'panel' || draft.kind === 'boundary') && draft.down) {
    draft.down = false;
    if (hyp(draft.x2 - draft.x1, draft.y2 - draft.y1) > 4 / view.k) finishLine();
    draw();
    return;
  }
  if (draft && draft.kind === 'boxon') {
    const boards = boxOnBoards(draft),
      draft0 = draft;
    draft = null;
    if (boards) {
      commit();
      const ids = boards.map((b) => {
        const id = nid();
        design.panels.push({ id, x1: r1(b.x1), y1: r1(b.y1), x2: r1(b.x2), y2: r1(b.y2) });
        return id;
      });
      boxRabbets([draft0.id, ...ids]);
      sel = [{ t: 'panel', id: ids[2] }]; // the far board: the box's inside sizes show, to type into
      changed();
    }
    draw();
    return;
  }
  if (draft && draft.kind === 'box') {
    const x0 = Math.min(draft.x1, draft.x2),
      x1 = Math.max(draft.x1, draft.x2),
      y0 = Math.min(draft.y1, draft.y2),
      y1 = Math.max(draft.y1, draft.y2);
    draft = null;
    addBoxShell(x0, y0, x1, y1);
    draw();
  }
});
/** the straight board under a point, for the Box tool to build on */
function boxBase(wx, wy) {
  return (
    design.panels.find(
      (p) =>
        !p.arc &&
        !p.fabric &&
        HG.pointInQuad(HG.panelQuad({ ...p, t: (p.t || design.t) + 4 / view.k }, design.t), wx, wy),
    ) || null
  );
}
/** the three boards that make a box on board draft.id, reaching draft.d from its centre-line to the box's outside on
 *  side draft.side: two square to it that cap its ends (an upright baffle gets a top and bottom over its ends, a
 *  level board gets uprights over its ends), and the far one fitted between those. null: too small */
function boxOnBoards(d) {
  const p = design.panels.find((q) => q.id === d.id);
  if (!p) return null;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    t = design.t,
    h = t / 2,
    face = (p.t || t) / 2,
    D = d.d;
  if (!(D - face - t >= t && L > 3 * t)) return null;
  const ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    nx = -uy * d.side,
    ny = ux * d.side,
    at = (a, b) => [p.x1 + ux * a + nx * b, p.y1 + uy * a + ny * b],
    board = (from, to) => {
      const [x1, y1] = at(...from),
        [x2, y2] = at(...to);
      return { x1, y1, x2, y2 };
    };
  return [board([-h, -face], [-h, D]), board([L + h, -face], [L + h, D]), board([0, D - h], [L, D - h])];
}
/** four boards inside the outline x0..x1, y0..y1 (the box tool and the Rectangle command); false if it is too small */
function addBoxShell(x0, y0, x1, y1) {
  if (!(x1 - x0 > 3 * design.t && y1 - y0 > 3 * design.t)) return false;
  commit();
  const t = design.t,
    h = t / 2;
  const add = (a, b, c, d) => design.panels.push({ id: nid(), x1: a, y1: b, x2: c, y2: d });
  add(x0, y0 + h, x1, y0 + h);
  add(x0, y1 - h, x1, y1 - h);
  add(x0 + h, y0 + t, x0 + h, y1 - t);
  add(x1 - h, y0 + t, x1 - h, y1 - t);
  boxRabbets(design.panels.slice(-4).map((p) => p.id));
  // (drawn in a flat view: viewWriteBack makes a whole cabinet of it when there is none yet)
  if (VIEW) VIEW.g.box = { ids: design.panels.slice(-4).map((p) => p.id), x0, y0, x1, y1 };
  changed();
  return true;
}
/** a new box's joints, the default: the level boards (top, bottom) hold rabbets for the upright ones and for the side
 *  panels (Front view); the side panels hold rabbets for the uprights (Top view) */
function boxRabbets(ids) {
  const P = ids.map((id) => design.panels.find((q) => q.id === id)).filter(Boolean),
    level = new Set(P.filter((p) => Math.abs(p.y2 - p.y1) < Math.abs(p.x2 - p.x1)).map((p) => p.id)),
    mine = new Set(P.map((p) => p.id)),
    corners = (d) => HG.computeJoints(d).filter((j) => !j.tee && mine.has(j.a.id) + mine.has(j.b.id) >= 1);
  try {
    design.joints = { ...(design.joints || {}) };
    for (const j of corners(design)) {
      if (!mine.has(j.a.id) || !mine.has(j.b.id)) continue;
      const la = level.has(j.a.id),
        lb = level.has(j.b.id);
      if (la !== lb) design.joints[j.key] = 'rabbet:' + (la ? j.a.id : j.b.id);
    }
    for (const [fv, ax] of [
      ['Front', 'y'],
      ['Top', 'x'],
    ]) {
      let vd;
      HG.computeJoints(design); // (a view is laid out from the model's joints, not the last view's)
      const keepSO = SLICE_OFF; // (as it was: this can run inside a section's own build)
      SLICE_OFF = true; // (the views' middle, where every board of the box crosses)
      try {
        vd = viewDesign(fv);
      } finally {
        SLICE_OFF = keepSO;
      }
      const st = { bev: {}, ...((design.views && design.views[ax]) || {}) };
      st.joints = { ...(st.joints || {}) };
      for (const j of corners(vd)) {
        const side = j.a.id < 0 ? j.a.id : j.b.id < 0 ? j.b.id : 0,
          other = side === j.a.id ? j.b.id : j.a.id;
        if (!side || !mine.has(other)) continue;
        if (ax === 'y' && level.has(other)) st.joints[j.key] = 'rabbet:' + other;
        if (ax === 'x' && !level.has(other)) st.joints[j.key] = 'rabbet:' + side;
      }
      design.views = { ...(design.views || {}), [ax]: st };
    }
  } catch (e) {
    console.warn('box joints', e);
  }
  HG.computeJoints(design);
}
cv.addEventListener('dblclick', (e) => {
  if (appMode() !== 'cabinet') return; // (System and Room: nothing to edit here)
  const [sx, sy] = pt(e),
    [wx, wy] = s2w(sx, sy);
  if (flatView() && !VIEW) {
    // a flat view: a round port's flare switches between round and straight (a board's corner: below, on the view's
    // boards)
    const h = flatHit(sx, sy);
    if (h && h.tubeH && h.tubeH.kind === 'flare') {
      const f = tubeFlare(h.tb, h.tubeH.end);
      commit();
      h.tb.flare = { ...(h.tb.flare || {}), [h.tubeH.end]: { mm: f.mm, shape: f.shape >= 0.5 ? 0 : 1 } };
      changed();
    }
    return;
  }
  if (tool === 'select' || tool === 'tube') {
    // a round port's flare handle: double-click switches the flare between round and straight
    const ht = hit(wx, wy);
    if (ht && ht.t === 'cutflare') {
      const d = design.drivers.find((q) => q.id === ht.id),
        f = cutFlare(d, ht.face);
      commit();
      d.cutFlare = { ...(d.cutFlare || {}), [ht.face]: { mm: f.mm, shape: f.shape >= 0.5 ? 0 : 1 } };
      changed();
      return;
    }
    if (ht && ht.t === 'tubeflare') {
      const tb = design.tubes.find((q) => q.id === ht.id),
        f = tubeFlare(tb, ht.end);
      commit();
      tb.flare = { ...(tb.flare || {}), [ht.end]: { mm: f.mm, shape: f.shape >= 0.5 ? 0 : 1 } };
      changed();
      return;
    }
    // a bevel: double-click switches it between straight and round
    const bc = boardCornerAt(sx, sy);
    if (bc && bc.cut && bc.F.rab) {
      const b = bc.F.bev;
      commit();
      setRabBev(bc.F.rab, { ...b, shape: (b.shape == null ? 1 : b.shape) >= 0.5 ? 0 : 1 });
      changed();
      return;
    }
    if (bc && bc.cut) {
      const b = bc.p.bev[bc.F.key],
        nb = { ...b, shape: (b.shape == null ? 1 : b.shape) >= 0.5 ? 0 : 1 };
      commit();
      if (bc.F.mitre) setMitreBev(bc.p, bc.F.key, bc.i, nb);
      else bc.p.bev = { ...bc.p.bev, [bc.F.key]: nb };
      changed();
      return;
    }
  }
  if (tool === 'path' && draft) {
    finishPath();
    return;
  }
  if (tool === 'mouth' && draft) return void finishMouth();
  if (tool === 'select') {
    const h = hit(wx, wy);
    if (h && h.t === 'path') {
      commit();
      const p = design.paths.find((q) => q.id === h.id);
      const n = nearestOnSeg(wx, wy, p.pts[h.seg - 1], p.pts[h.seg]);
      p.pts.splice(h.seg, 0, { x: Math.round(n.x), y: Math.round(n.y) });
      changed();
    }
  }
});
cv.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault();
    const [sx, sy] = pt(e),
      [wx, wy] = s2w(sx, sy);
    const f = Math.exp(-e.deltaY * 0.0015);
    view.k = clamp(view.k * f, 0.03, 20);
    view.auto = false;
    view.tx = sx - MX() * wx * view.k;
    view.ty = sy + wy * view.k;
    draw();
  },
  { passive: false },
);

function finishLine() {
  const d = draft;
  draft = null;
  if (hyp(d.x2 - d.x1, d.y2 - d.y1) < 5) return;
  commit();
  if (d.kind === 'boundary') {
    design.boundaries.push({ id: nid(), x1: d.x1, y1: d.y1, x2: d.x2, y2: d.y2 });
    changed();
    return;
  }
  let { x1, y1, x2, y2 } = d;
  if (align !== 'center') {
    // drawn line is a face: shift centre-line by t/2 to the chosen side
    const L = hyp(x2 - x1, y2 - y1),
      nx = -(y2 - y1) / L,
      ny = (x2 - x1) / L,
      s = ((align === 'left' ? 1 : -1) * design.t) / 2;
    x1 += nx * s;
    x2 += nx * s;
    y1 += ny * s;
    y2 += ny * s;
  }
  const p = { id: nid(), x1: r1(x1), y1: r1(y1), x2: r1(x2), y2: r1(y2), ...(d.fabric ? { fabric: true } : {}) };
  design.panels.push(p);
  sel = [{ t: 'panel', id: p.id }];
  changed();
}
const r1 = (v) => Math.round(v * 10) / 10;
function finishPath() {
  const d = draft;
  draft = null;
  if (!d || d.pts.length < 2) {
    draw();
    return;
  }
  commit();
  const p = { id: nid(), name: nextPathName(), pts: d.pts, loss: 1 };
  if (design.autoCenter) centerPath(p);
  design.paths.push(p);
  sel = [{ t: 'path', id: p.id }];
  changed();
}
function nearestPanel(wx, wy) {
  let best = null;
  for (const p of design.panels) {
    const n = nearestOnSeg(wx, wy, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 });
    const d = hyp(n.x - wx, n.y - wy);
    if (!best || d < best.d) best = { p, n, d };
  }
  return best;
}
// rel: when dragging, +1 if the pointer holds the basket side, -1 if it holds the cone side. Pulling the pointer
// clearly across the board puts the basket (and magnet) on that side, flipping which way the cone fires.
function moveDriverTo(d, wx, wy, keepFacing, rel) {
  let b = nearestPanel(wx, wy);
  if (!b) {
    d.x = wx;
    d.y = wy;
    return;
  }
  // while dragging, stay on the current board unless the pointer is clearly nearer another one
  const own = rel && d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (own && b.p.id !== own.id) {
    const n = nearestOnSeg(wx, wy, { x: own.x1, y: own.y1 }, { x: own.x2, y: own.y2 }),
      dOwn = hyp(n.x - wx, n.y - wy);
    if (dOwn < 2.5 * b.d + (own.t || design.t) * 3) b = { p: own, n, d: dOwn };
  }
  const p = b.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L;
  // along the board it steps by the grid (the selected units), counted from the board's end; near the middle of the
  // board it locks to the middle (within 1.5", or 18 px when zoomed far out)
  const mid = { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2 };
  if (hyp(b.n.x - mid.x, b.n.y - mid.y) < Math.max(38.1, 18 / view.k)) b = { ...b, n: mid };
  else {
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      s0 = (b.n.x - p.x1) * ((p.x2 - p.x1) / L) + (b.n.y - p.y1) * ((p.y2 - p.y1) / L),
      st = Math.max(0, Math.min(L, Math.round(s0 / snapStep()) * snapStep()));
    b = { ...b, n: { x: p.x1 + ((p.x2 - p.x1) / L) * st, y: p.y1 + ((p.y2 - p.y1) / L) * st } };
  }
  d.x = r1(b.n.x);
  d.y = r1(b.n.y);
  if (keepFacing) {
    const s = Math.sign(nx * d.nx + ny * d.ny) || 1;
    d.nx = nx * s;
    d.ny = ny * s;
    if (rel) {
      const sd = (wx - b.n.x) * nx + (wy - b.n.y) * ny; // pointer's side of the board
      if (Math.abs(sd) > (p.t || design.t) / 2 + 10 / view.k) {
        const basket = Math.sign(sd) * rel;
        d.nx = -nx * basket;
        d.ny = -ny * basket;
      }
    }
  } else {
    const s = Math.sign((wx - b.n.x) * nx + (wy - b.n.y) * ny) || 1;
    d.nx = nx * s;
    d.ny = ny * s;
  }
  mountDriver(d);
}
// A driver is attached to the board it sits on: {pid, f = fraction along the board, side = which face it fires from}.
// Its position is re-derived from that board after every edit, so moving or re-sizing the baffle carries the driver.
function mountDriver(d) {
  let best = null;
  for (const p of design.panels) {
    const n = nearestOnSeg(d.x, d.y, { x: p.x1, y: p.y1 }, { x: p.x2, y: p.y2 });
    const dd = hyp(n.x - d.x, n.y - d.y);
    if (!best || dd < best.d) best = { p, n, d: dd };
  }
  if (!best || best.d > (best.p.t || design.t) * 0.75 + 2) {
    d.mount = null;
    return;
  }
  const p = best.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L;
  d.mount = {
    pid: p.id,
    f: clamp(hyp(best.n.x - p.x1, best.n.y - p.y1) / L, 0, 1),
    side: Math.sign(nx * d.nx + ny * d.ny) || 1,
  };
}
function syncDrivers() {
  for (const d of [...design.drivers, ...(design.tubes || [])]) {
    if (d.mount === undefined) mountDriver(d); // older designs and presets: attach once
    if (!d.mount) continue;
    const p = design.panels.find((q) => q.id === d.mount.pid);
    if (!p) {
      d.mount = null;
      continue;
    }
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      nx = -(p.y2 - p.y1) / L,
      ny = (p.x2 - p.x1) / L,
      w = d.mount.was; // the board's ends when the driver was last placed on it
    if (w) {
      // one end of the board moved (a board stretched or shrunk by its neighbour, or its end dragged): the driver keeps
      // its distance from the end that stayed put, so it stays where it is. A board moved whole carries it along.
      const m1 = hyp(p.x1 - w[0], p.y1 - w[1]) > 0.01,
        m2 = hyp(p.x2 - w[2], p.y2 - w[3]) > 0.01,
        L0 = hyp(w[2] - w[0], w[3] - w[1]) || 1;
      if (m1 !== m2) d.mount.f = clamp(m2 ? (d.mount.f * L0) / L : 1 - ((1 - d.mount.f) * L0) / L, 0, 1);
    }
    d.mount.was = [p.x1, p.y1, p.x2, p.y2];
    d.x = Math.round((p.x1 + (p.x2 - p.x1) * d.mount.f) * 100) / 100;
    d.y = Math.round((p.y1 + (p.y2 - p.y1) * d.mount.f) * 100) / 100;
    d.nx = nx * d.mount.side;
    d.ny = ny * d.mount.side;
  }
}
/** the driver whose drawing covers a point, or null */
function driverAt(wx, wy) {
  return (
    design.drivers.find((d0) =>
      (d0.iso ? [d0, isoTwin(d0)] : [d0]).some((d) => {
        const loc = driverLocal(d);
        return (
          hyp(d.x - wx, d.y - wy) < 16 / view.k ||
          (loc.outline
            ? inPoly(driverWorld(d, loc.outline), wx, wy)
            : [loc.flange, loc.basket, loc.magnet, loc.cone].some((a) => HG.pointInQuad(driverWorld(d, a), wx, wy)))
        );
      }),
    ) || null
  );
}
/** a new driver on the board nearest a point, facing as the View switch says (not yet in the design), or null */
function newDriverAt(wx, wy) {
  const b = nearestPanel(wx, wy);
  if (!b || b.d > 120 / view.k + design.t) return null;
  const d = { id: -1, x: 0, y: 0, nx: 1, ny: 0, key: design.driverKey, n: 1, wiring: 'parallel' };
  moveDriverTo(d, wx, wy, false);
  // on an upright board it fires out the cabinet's front, which the View switch puts on screen: left in the Left view,
  // right in the Right view (design -x either way), whichever side was pointed at. F flips it.
  if (Math.abs(d.nx) > Math.abs(d.ny) && d.nx > 0) {
    d.nx = -d.nx;
    d.ny = -d.ny;
    mountDriver(d);
  }
  mountByPointer(d, wx, wy);
  return d;
}
/** Adding a driver with the pointer off to one side of the board picks its mounting, the same eight as dragging one
 *  across: the body goes on the pointer's side (so the cone fires the other way), and the further out, the further
 *  back it sits: front, flush, rear flush, then rear mount, a step every 16 px from the board's face. On the board
 *  itself it stays a front mount, firing out of the cabinet's front. */
function mountByPointer(d, wx, wy) {
  const p = d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (!p || isCD(specOf(d.key))) return; // (a horn driver goes on the face: Flush mount is picked in its menu)
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L,
    a = (wx - d.x) * nx + (wy - d.y) * ny, // the pointer across the board, from its centre-line
    out = Math.abs(a) - (p.t || design.t) / 2;
  if (out <= 0) return;
  const s = a > 0 ? -1 : 1; // fires away from the pointer
  d.nx = nx * s;
  d.ny = ny * s;
  d.mount.side = s;
  const list = mountsOf(d.key),
    style = list[Math.min(list.length - 1, Math.floor(out / (16 / view.k)))];
  if (style === 'front') delete d.mountStyle;
  else d.mountStyle = style;
}
function placeDriver(wx, wy) {
  const d = newDriverAt(wx, wy);
  if (!d) {
    flash('Drop it on (or next to) a board to mount the driver.');
    return;
  }
  commit();
  d.id = nid();
  design.drivers.push(d);
  sel = [{ t: 'driver', id: d.id }];
  changed();
}
// ---- the driver button beside the search box: drag it onto a board to mount the picked driver, in any 2-D viewport.
// While it is over a board the driver shows there faded (dropGhost, painted by draw(); in a flat view on the face
// under the pointer, dropFace); dropped on a driver already there, that one is selected instead. The tool in hand
// stays as it is.
let dropGhost = null,
  dropFace = null;
/** run fn([wx, wy], [sx, sy]) for the drawing under page point (x, y) (a 2-D pane's swapped in; sx, sy on its canvas,
 *  for a flat view's own boards, which convert it themselves), fn(null) off the drawings */
function atDrop(x, y, fn) {
  // (by the canvases' own rectangles: a status chip or hint over the drawing doesn't stop a drop there)
  const inside = (c) => {
      const r = c.getBoundingClientRect();
      return r.width > 0 && x >= r.left && x <= r.right && y >= r.top && y <= r.bottom;
    },
    shown = shownVps(),
    pv = VPS.find((v) => shown.includes(v.id) && !is3d(v) && inside(v.c2)),
    run = () => {
      const r = cv.getBoundingClientRect();
      return fn(s2w(x - r.left, y - r.top), [x - r.left, y - r.top]);
    };
  if (pv) return withPane(pv, run);
  return shown.includes('2d') && !is3d(VP_MAIN) && inside(cvMain) ? run() : fn(null);
}
/** in a flat view, fn run with its own boards in (what it does there goes to the model after) */
function onViewBoards(fn, fv = flatView()) {
  if (!fv || VIEW) return fn(); // (VIEW: they are in already)
  const g = viewStart(fv);
  viewBegin(g);
  try {
    return fn();
  } finally {
    viewEnd();
  }
}
/** show the dragged driver at page (x, y): the tag under the pointer, and faded on the board it would go on */
function dragDriverTo(tag, x, y) {
  tag.style.left = x + 12 + 'px';
  tag.style.top = y + 12 + 'px';
  dropGhost = dropFace = null;
  atDrop(x, y, (w, sp) => {
    if (!w) return;
    const fv = flatView(),
      F = fv && faceAt(fv, ...w);
    if (F) return void (dropFace = { ...F, where: whereKey() });
    const ghost = (q) => (driverAt(...q) ? null : newDriverAt(...q));
    if (!fv) dropGhost = ghost(w);
    else {
      // (on the view's boards, without writing anything back; the point in their own frame)
      const keep = design;
      design = viewDesign(fv);
      HG.computeJoints(design);
      try {
        dropGhost = ghost(s2w(...sp));
      } finally {
        design = keep;
        HG.computeJoints(design);
      }
    }
    if (dropGhost) dropGhost.where = whereKey();
  });
  const sp = specOf(design.driverKey);
  tag.textContent =
    (sp ? label(sp) : 'Driver') + (dropGhost && !isCD(sp) ? ' · ' + MOUNT_NAMES[dropGhost.mountStyle || 'front'] : '');
  draw();
}
function driverTag() {
  const tag = document.createElement('div'),
    s = specOf(design.driverKey);
  tag.className = 'drvtag';
  tag.textContent = s ? label(s) : 'Driver';
  document.body.appendChild(tag);
  return tag;
}
function dropDriver(tag, x, y) {
  tag.remove();
  dropGhost = dropFace = null;
  atDrop(x, y, (w0, sp) => {
    if (!w0) return;
    const fv = flatView(),
      F = fv && faceAt(fv, ...w0);
    if (F) return placeOnFace('driver', fv, F); // (a face seen front on, or from above or below)
    onViewBoards(() => {
      const w = s2w(...sp), // (in the frame of what is swapped in: a flat view's own boards)
        there = driverAt(...w);
      if (there) {
        // dropped on a driver of the same model: stack it with that one (isobarik, or one more along the width)
        if (there.key === design.driverKey) {
          const r = cv.getBoundingClientRect();
          return openStackMenu(there, null, x - r.left, y - r.top);
        }
        sel = [{ t: 'driver', id: there.id }];
        refreshSide();
        return;
      }
      placeDriver(...w);
    });
  });
  draw();
}
$('drvDrag').addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  e.preventDefault();
  if (!specOf(design.driverKey)) {
    flash('Pick a driver first, then drag it onto a board.');
    return;
  }
  const tag = driverTag();
  dragDriverTo(tag, e.clientX, e.clientY);
  const move = (ev) => dragDriverTo(tag, ev.clientX, ev.clientY);
  const up = (ev) => {
    window.removeEventListener('pointermove', move);
    window.removeEventListener('pointerup', up);
    window.removeEventListener('pointercancel', up);
    if (ev.type === 'pointercancel') {
      tag.remove();
      dropGhost = null;
      draw();
    } else dropDriver(tag, ev.clientX, ev.clientY);
  };
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', up);
  window.addEventListener('pointercancel', up);
});

// ---- typing into a hole-gap label: the distance from that end of the board to the edge of the driver's cutout
function editGap(g) {
  if (g.kind !== 'in' && g.kind !== 'len' && !design.drivers.some((q) => q.id === g.id)) return;
  const fv = VIEW && VIEW.g.fv, // (a label on a flat view's boards: typed onto them, and from them to the model)
    inp = document.createElement('input'),
    host = vpHost(),
    hr = host.getBoundingClientRect(),
    cr = cv.getBoundingClientRect(),
    bare = unit() === 'in' ? 'inches' : 'mm';
  // sits exactly over the label, with its text selected; it only grows (to the right) once the text outgrows it
  inp.className = 'gapedit';
  inp.value = g.text || '';
  inp.title = `Type a distance: 2, 2.5", 1 1/2 in, 60 mm, 6 cm… (no unit: ${bare})`;
  Object.assign(inp.style, {
    left: cr.left - hr.left + g.x + 'px',
    top: cr.top - hr.top + g.y + 'px',
    width: g.w + 'px',
  });
  host.appendChild(inp);
  const fit = () => {
    ctx.font = `600 11px ${C.font}`;
    inp.style.width = Math.max(g.w, ctx.measureText(inp.value).width + 12) + 'px';
  };
  inp.addEventListener('input', fit);
  setTimeout(() => {
    inp.focus();
    inp.select();
  }, 0);
  let done = false;
  const finish = (ok) => {
    if (done) return;
    done = true;
    const txt = inp.value.trim(),
      v = parseLen(txt);
    inp.remove();
    if (!ok || !txt) return;
    if (!isFinite(v)) {
      flash(`Couldn't read "${txt}". Try 2, 2.5", 1 1/2 in, 60 mm or 6 cm.`);
      return;
    }
    onViewBoards(() => setGap(g, v), fv);
  };
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation(); // the app's own keys (F, numbers…) stay out of the box
    if (e.key === 'Enter') finish(true);
    else if (e.key === 'Escape') finish(false);
  });
  inp.addEventListener('blur', () => finish(true));
}
/** a typed label's distance put in: a board's length, a box's inside size, a driver's distance from its board's end
 *  (or, in a flat view, from a side panel) */
function setGap(g, v) {
  if (g.kind === 'in') return setInside(g, v);
  if (g.kind === 'zgap') return setZGap(g, v);
  if (g.kind === 'len') return setPanelLen(g, v);
  const d = design.drivers.find((q) => q.id === g.id),
    p = d && d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (!p) return;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    r = driverDims(d.key).cutout / 2,
    s = g.end === 0 ? v + r : L - r - v; // where the driver's middle goes along the board
  commit();
  d.mount.f = clamp(s / L, 0, 1);
  d.x = r1(p.x1 + (p.x2 - p.x1) * d.mount.f);
  d.y = r1(p.y1 + (p.y2 - p.y1) * d.mount.f);
  changed();
}

/** is board p upright (k 'x': its two ends at one x) or level (k 'y'), to within about half a degree: a board drawn a
 *  millimetre off true still counts */
function trueTo(p, k) {
  return !p.arc && Math.abs(p[k + 2] - p[k + 1]) < Math.max(0.5, 0.01 * hyp(p.x2 - p.x1, p.y2 - p.y1));
}
// ---- square boxes: four straight boards, two level and two upright, closing a rectangle. Typing one of the four's
// inside length moves the box's far side (setPanelLen).
/** every such box: {L, R, B, T: the boards, x0, x1, y0, y1: the inside} */
function squareBoxes() {
  const ps = design.panels.filter((p) => !p.arc && !p.fabric),
    up = ps.filter((p) => trueTo(p, 'x') && Math.abs(p.y1 - p.y2) > 1),
    lev = ps.filter((p) => trueTo(p, 'y') && Math.abs(p.x1 - p.x2) > 1),
    th = (p) => (p.t || design.t) / 2,
    // the inside faces of the low (left, bottom) and high side, where a board a hair off true comes furthest in
    in0 = (p, k) => Math.max(p[k + 1], p[k + 2]) + th(p),
    in1 = (p, k) => Math.min(p[k + 1], p[k + 2]) - th(p),
    span = (p, a, b, k) => Math.min(p[k + 1], p[k + 2]) <= a + 1 && Math.max(p[k + 1], p[k + 2]) >= b - 1,
    out = [];
  if (up.length > 30 || lev.length > 30) return out;
  for (const L of up)
    for (const R of up) {
      const x0 = in0(L, 'x'),
        x1 = in1(R, 'x');
      if (x1 - x0 < 1) continue;
      for (const B of lev)
        for (const T of lev) {
          const y0 = in0(B, 'y'),
            y1 = in1(T, 'y');
          if (y1 - y0 < 1) continue;
          if (!span(B, x0, x1, 'x') || !span(T, x0, x1, 'x') || !span(L, y0, y1, 'y') || !span(R, y0, y1, 'y'))
            continue;
          // the smallest box only: no other board of the four kinds sits between these
          out.push({ L, R, B, T, x0, x1, y0, y1 });
        }
    }
  // keep the tightest box for each board set (nested combinations are larger)
  return out.filter(
    (b) =>
      !out.some(
        (o) =>
          o !== b &&
          o.x0 >= b.x0 - 0.5 &&
          o.x1 <= b.x1 + 0.5 &&
          o.y0 >= b.y0 - 0.5 &&
          o.y1 <= b.y1 + 0.5 &&
          (o.x1 - o.x0) * (o.y1 - o.y0) < (b.x1 - b.x0) * (b.y1 - b.y0) - 1,
      ),
  );
}
const holdsDriver = (p) => design.drivers.some((d) => d.mount && d.mount.pid === p.id);
/** type a new inside width ('w') or height ('h') for the square box of boards g.ids: the board that moves is the far
 *  one (not the one carrying a driver), and the boards running into it stretch or shrink with it */
function setInside(g, v) {
  const b = squareBoxes().find(
    (q) => q.L.id === g.ids.L && q.R.id === g.ids.R && q.B.id === g.ids.B && q.T.id === g.ids.T,
  );
  if (!b || !(v > design.t)) {
    if (b) flash('Too small for a box.');
    return;
  }
  const W = g.axis === 'w',
    delta = v - (W ? b.x1 - b.x0 : b.y1 - b.y0),
    [lo, hi] = W ? [b.L, b.R] : [b.B, b.T],
    moveHi = !holdsDriver(hi) || holdsDriver(lo),
    mover = moveHi ? hi : lo,
    sign = moveHi ? 1 : -1,
    k = W ? 'x' : 'y',
    old = mover[k + 1],
    cross = W ? [b.B, b.T] : [b.L, b.R];
  commit();
  mover[k + 1] += sign * delta;
  mover[k + 2] += sign * delta;
  for (const p of cross) {
    // the end of each crossing board nearer the moved board goes with it
    const e = Math.abs(p[k + 1] - old) < Math.abs(p[k + 2] - old) ? 1 : 2;
    p[k + e] += sign * delta;
  }
  changed();
}

/** type a board's outside (g.end 'out') or inside ('in') length. A side of a square box moves the way the box's inside
 *  sizes do (the far board, the others stretching to it); any other board grows or shrinks at its end point. */
function setPanelLen(g, v) {
  const p = design.panels.find((q) => q.id === g.id);
  if (!p) return;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    inn = panelInside(p),
    now = g.end === 'in' && inn ? inn.s1 - inn.s0 : L,
    delta = v - now;
  if (!(L + delta > design.t)) {
    flash('Too short for a board.');
    return;
  }
  const level = trueTo(p, 'y'),
    k = level ? 'x1' : 'y1',
    // (a side of several: the box at its far end, so its length is what changes)
    b = squareBoxes()
      .filter((q) => (level ? [q.B, q.T] : [q.L, q.R]).includes(p))
      .sort((q, r) => r[k] - q[k])[0];
  if (b) {
    const axis = level ? 'w' : 'h',
      cur = level ? b.x1 - b.x0 : b.y1 - b.y0;
    return setInside({ axis, ids: { L: b.L.id, R: b.R.id, B: b.B.id, T: b.T.id } }, cur + delta);
  }
  commit(); // (a driver on it keeps its place: syncDrivers)
  p.x2 = r1(p.x2 + ((p.x2 - p.x1) / L) * delta);
  p.y2 = r1(p.y2 + ((p.y2 - p.y1) / L) * delta);
  changed();
}

/** the direction into the screen, as the drawing shows it: the width in the side view, the height from the top or
 *  bottom, the depth from the front or back */
function intoScreen() {
  const v = UI.view2d || '';
  return v === 'top' || v === 'bottom' ? 'height' : v === 'front' || v === 'back' ? 'depth' : 'width';
}
/** a driver dropped onto another of the same model: Isobarik (the two stacked one behind the other, moving together)
 *  or along the width (side by side across the cabinet). `moved`: the driver dragged onto it (removed when they stack),
 *  or null for a new one from the picker */
function openStackMenu(onto, moved, sx, sy) {
  const most = Math.max(1, Math.floor((design.W + 0.5) / driverDims(onto.key).outer));
  const join = (how) => {
    commit();
    if (moved) design.drivers = design.drivers.filter((q) => q.id !== moved.id);
    if (how === 'iso') {
      onto.iso = true;
      onto.n = 2;
    } else {
      const n = (onto.n || 1) + 1;
      if (onto.iso || n > most) {
        undo.pop();
        if (moved) design.drivers.push(moved);
        flash(
          onto.iso
            ? 'That one is an isobarik pair already.'
            : `Only ${most} fit side by side here: the cabinet is ${fmtL(design.W)} wide inside.`,
        );
        return draw();
      }
      onto.n = n;
    }
    sel = [{ t: 'driver', id: onto.id }];
    changed();
  };
  openActionMenu(
    'Stack with this driver',
    [
      ['Isobarik', () => join('iso')],
      ['Along ' + intoScreen(), () => join('along')],
    ],
    sx,
    sy,
  );
}

// ---- dragging a driver across its board steps it through eight mountings: with the cone firing one way, from the
// body furthest back to furthest forward, rear, rear flush, flush and front mount; then, turned to fire the other
// way, front, flush, rear flush and rear. Each step is a short pull (16 px) across the board, in either direction.
const MOUNT_ORDER = ['rear', 'rflush', 'flush', 'front'];
const MOUNT_NAMES = { front: 'Front mount', flush: 'Flush mount', rflush: 'Rear flush mount', rear: 'Rear mount' };
/** the mountings driver `key` can have: a horn driver (compression or coaxial) and a dome tweeter go on the front of the
 *  baffle only (front, or its flange set in flush); a cone driver can also be fitted from inside */
function mountsOf(key) {
  const s = specOf(key) || {};
  return isCD(s) || s.hf ? ['front', 'flush'] : ['front', 'flush', 'rflush', 'rear'];
}
/** the driver's board normal (unit) and its place in the eight: 0-3 firing along the normal, 4-7 against it */
function mountStepOf(d) {
  const p = d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (!p) return null;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    n = { x: -(p.y2 - p.y1) / L, y: (p.x2 - p.x1) / L },
    k = Math.max(0, MOUNT_ORDER.indexOf(d.mountStyle || 'front')),
    s = Math.sign(n.x * d.nx + n.y * d.ny) || 1;
  return { pid: p.id, n, i: s > 0 ? k : 7 - k };
}
function mountStepStart(d, wx, wy) {
  const m = mountStepOf(d);
  return m && { ...m, wx, wy };
}
function mountStepMove(d, m, wx, wy) {
  const cur = mountStepOf(d);
  if (!cur) return;
  // a different board: count from here, along its own normal
  if (cur.pid !== m.pid) Object.assign(m, cur, { wx, wy, i: cur.i });
  const step = 16 / view.k,
    dead = 4 / view.k,
    a = (wx - m.wx) * m.n.x + (wy - m.wy) * m.n.y, // how far the pointer has pulled across the board
    k = Math.sign(a) * Math.round(Math.max(0, Math.abs(a) - dead) / step),
    // (a dome tweeter: front or flush only, firing either way: places 2-5 of the eight)
    i = clamp(m.i + k, mountsOf(d.key).length < 4 ? 2 : 0, mountsOf(d.key).length < 4 ? 5 : 7),
    s = i < 4 ? 1 : -1;
  d.mountStyle = MOUNT_ORDER[i < 4 ? i : 7 - i];
  if (d.mountStyle === 'front') delete d.mountStyle;
  d.nx = m.n.x * s;
  d.ny = m.n.y * s;
  if (d.mount) d.mount.side = s; // (m.n is the mounting board's own normal, as mountDriver counts it)
}

// ---- round ports (design.tubes): a tube through a board, its open end flush with one face, its body (L long) behind
// it; {id, x, y, nx, ny: the way the open end faces, mount, d: inside diameter, L: length (mm), n: side by side,
// flare: {o, i: {mm, shape}} at its open and inner ends}. Placed and dragged like a driver.
/** a new round port where the pointer is: its tube goes to the pointer's side of the board (on the board itself it
 *  opens out of the cabinet's front, as a driver fires), 4" across and 8" long */
function newTubeAt(wx, wy) {
  const b = nearestPanel(wx, wy);
  if (!b || b.d > 120 / view.k + design.t) return null;
  const tb = { id: -1, x: 0, y: 0, nx: 1, ny: 0, d: 101.6, L: 203.2, n: 1 };
  moveDriverTo(tb, wx, wy, false);
  const p = tb.mount && design.panels.find((q) => q.id === tb.mount.pid);
  if (!p) return null;
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    nx = -(p.y2 - p.y1) / L,
    ny = (p.x2 - p.x1) / L,
    a = (wx - tb.x) * nx + (wy - tb.y) * ny,
    s =
      Math.abs(a) > (p.t || design.t) / 2
        ? a > 0
          ? -1
          : 1 // the open end away from the pointer
        : Math.abs(nx) > Math.abs(ny)
          ? nx > 0
            ? -1
            : 1 // an upright board: out of the front
          : Math.sign(tb.nx * nx + tb.ny * ny) || 1;
  tb.nx = nx * s;
  tb.ny = ny * s;
  tb.mount.side = s;
  return tb;
}
/** the round port being drawn: from where the press was on board dr.p to the pointer. Its diameter is how far the
 *  pointer has gone along the board (centred between the two), its length how far out from the board (the tube on the
 *  pointer's side, its open end flush with the far face); both on the grid */
function tubeFromDrag(dr, wx, wy) {
  const p = dr.p,
    L0 = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L0,
    uy = (p.y2 - p.y1) / L0,
    nx = -uy,
    ny = ux,
    T = p.t || design.t, // (never shorter than the board is thick)
    g = snapStep(),
    s0 = clamp((dr.wx - p.x1) * ux + (dr.wy - p.y1) * uy, 0, L0),
    s1 = clamp((wx - p.x1) * ux + (wy - p.y1) * uy, 0, L0),
    across = (wx - p.x1) * nx + (wy - p.y1) * ny,
    d = Math.max(g, Math.round(Math.abs(s1 - s0) / g) * g),
    L = Math.max(T, Math.round((Math.abs(across) + T / 2) / g) * g),
    sc = clamp(s0 + ((s1 >= s0 ? 1 : -1) * d) / 2, 0, L0),
    sd = across > 0 ? -1 : 1;
  return {
    id: -1,
    x: r1(p.x1 + ux * sc),
    y: r1(p.y1 + uy * sc),
    nx: nx * sd,
    ny: ny * sd,
    d,
    L,
    n: 1,
    mount: { pid: p.id, f: sc / L0, side: sd },
  };
}
function placeTube(wx, wy) {
  const tb = newTubeAt(wx, wy);
  if (!tb) return void flash('Click on (or next to) a board to put a round port through it.');
  commit();
  tb.id = nid();
  (design.tubes || (design.tubes = [])).push(tb);
  sel = [{ t: 'tube', id: tb.id }];
  changed();
}
