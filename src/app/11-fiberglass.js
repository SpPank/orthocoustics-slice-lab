// src/app/11-fiberglass.js: Fiberglass stuffing regions; deleting and duplicating the selection.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- fiberglass
// design.fills: [{id, x, y, amt (0..1), dens (kg/m3)}]: a seed point inside the chamber it fills.
// design.linings: [{id, pid, side (+1/-1), d (mm), dens (kg/m3)}]: a layer on one face of a board.
/** the region (chamber or air path) at a point, -1 if none */
function regionAtPt(x, y) {
  const g = A && A.g;
  if (!g) return -1;
  const i = Math.floor((x - g.x0) / g.c),
    j = Math.floor((y - g.y0) / g.c);
  return i < 0 || j < 0 || i >= g.nx || j >= g.ny ? -1 : g.lab[j * g.nx + i];
}
/** the board face under a point: {p, side} when within the board or a few px outside it (not faceAt: that name is
 *  the flat views' board seen face-on) */
function boardFaceAt(x, y) {
  let best = null,
    bd = Infinity;
  for (const p of design.panels) {
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L;
    const u = (x - p.x1) * ux + (y - p.y1) * uy;
    if (u < 0 || u > L) continue;
    const v = (x - p.x1) * -uy + (y - p.y1) * ux; // across the board, + on the left of p1 -> p2
    const dd = Math.abs(v);
    if (dd < t / 2 + 14 / view.k && dd < bd) {
      bd = dd;
      best = { p, side: v >= 0 ? 1 : -1 };
    }
  }
  return best;
}
function placeFiber(x, y) {
  design.fills = design.fills || [];
  design.linings = design.linings || [];
  const f = boardFaceAt(x, y);
  if (f) {
    // a board face: line it (or pick the lining already there). The face with air behind it wins; the click side only when both have air
    const p = f.p,
      t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L;
    const u = clamp((x - p.x1) * ux + (y - p.y1) * uy, 0, L),
      air = (sd) => {
        const o = sd * (t / 2 + 6),
          r = A && A.regions && A.regions[regionAtPt(p.x1 + ux * u - uy * o, p.y1 + uy * u + ux * o)];
        return !!(r && (r.kind === 'chamber' || r.kind === 'path'));
      };
    const a1 = air(1),
      a2 = air(-1);
    if (a1 !== a2) f.side = a1 ? 1 : -1;
    if (p.fabric) {
      const b = boxOf(design);
      if (b) {
        const cx = (b.x0 + b.x1) / 2 - (p.x1 + p.x2) / 2,
          cy = (b.y0 + b.y1) / 2 - (p.y1 + p.y2) / 2;
        f.side = cx * -uy + cy * ux >= 0 ? 1 : -1;
      }
    } // fabric: line its inside
    const ex = design.linings.find((q) => q.pid === f.p.id && q.side === f.side);
    if (ex) {
      sel = [{ t: 'lining', id: ex.id }];
      refreshSide();
      draw();
      return;
    }
    const onFab = !!f.p.fabric,
      ln = { id: nid(), pid: f.p.id, side: f.side, d: onFab ? 50.8 : 25.4, dens: onFab ? 48 : 16 };
    commit();
    design.linings.push(ln);
    sel = [{ t: 'lining', id: ln.id }];
    changed();
    flash(
      onFab
        ? 'Lined the fabric with 2" of 48 kg/m³ fiberglass. In a cabinet with no driver against a wall, the rest of its depth is an air gap behind it.'
        : 'Lined that face with 1" of 16 kg/m³ fiberglass: set its thickness and density on the right.',
    );
    return;
  }
  const l = regionAtPt(x, y),
    r = A && A.regions && A.regions[l];
  if (!design.drivers.length) {
    // no driver: an absorber (e.g. an acoustic panel): fill its outline
    const b = boxOf(design);
    if (!b || x < b.x0 || x > b.x1 || y < b.y0 || y > b.y1) {
      flash('Click inside the cabinet to fill it.');
      return;
    }
    const ex = (design.fills || [])[0];
    if (ex) {
      sel = [{ t: 'fill', id: ex.id }];
      refreshSide();
      draw();
      return;
    }
    commit();
    const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 48 };
    design.fills.push(fl);
    sel = [{ t: 'fill', id: fl.id }];
    changed();
    flash(
      'Filled with 48 kg/m³ fiberglass (rigid board). Against a wall, the floor or the ceiling it now absorbs in the room: see the Mic bar.',
    );
    return;
  }
  if (!r) {
    flash('Click inside a chamber to fill it, or on a board face to line it.');
    return;
  }
  if (r.kind !== 'chamber') {
    flash('That is an air path: line its walls instead (click on a board face).');
    return;
  }
  const ex = design.fills.find((q) => regionAtPt(q.x, q.y) === l);
  if (ex) {
    sel = [{ t: 'fill', id: ex.id }];
    refreshSide();
    draw();
    return;
  }
  commit();
  const fl = { id: nid(), x: +x.toFixed(1), y: +y.toFixed(1), amt: 1, dens: 16 };
  design.fills.push(fl);
  sel = [{ t: 'fill', id: fl.id }];
  changed();
  flash('Filled that chamber with 16 kg/m³ fiberglass: set the amount and density on the right.');
}
/** the fiberglass under a point of the side view, for the Select tool: a lining (its band on the board face) or the
 *  fill of the chamber there: {t: 'lining' | 'fill', id}, or null */
function fiberAt(x, y) {
  if (flatView()) return null; // (the flat views show a chamber's fill only as dots in the section)
  for (const ln of design.linings || []) {
    const p = design.panels.find((q) => q.id === ln.pid);
    if (!p) continue;
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L,
      u = (x - p.x1) * ux + (y - p.y1) * uy,
      v = ((x - p.x1) * -uy + (y - p.y1) * ux) * ln.side; // (out from the lined face)
    if (u >= 0 && u <= L && v >= t / 2 - 1 && v <= t / 2 + ln.d + 1) return { t: 'lining', id: ln.id };
  }
  const l = regionAtPt(x, y);
  if (l < 0) return null;
  const f = (design.fills || []).find((q) => regionAtPt(q.x, q.y) === l);
  return f ? { t: 'fill', id: f.id } : null;
}
/** A fill is a seed point in its chamber (the side view), not tied to any board: when the boards round it all move by
 *  the same amount (the cabinet dragged, nudged, moved by command or in a flat view), the seed goes with them. Checked
 *  on every change against the boards and fills as they were at the last one; a fill that moved itself (undo, typed)
 *  stays where it is. */
var fillMemo = new WeakMap(); // (var: read by draw(), which can run before this part has) design -> {panels: id -> [x1, y1, x2, y2], fills: id -> [x, y]}
function carryFills() {
  const d = design;
  if (!d || !d.panels) return;
  const prev = fillMemo.get(d),
    now = {
      panels: new Map(d.panels.map((p) => [p.id, [p.x1, p.y1, p.x2, p.y2]])),
      fills: new Map((d.fills || []).map((f) => [f.id, [f.x, f.y]])),
    };
  if (prev && (d.fills || []).length) {
    // the boards' outlines as they were, for a ray from the seed each way
    const old = d.panels
      .filter((p) => !p.arc && prev.panels.has(p.id))
      .map((p) => {
        const [x1, y1, x2, y2] = prev.panels.get(p.id);
        return { id: p.id, q: HG.panelQuad({ ...p, x1, y1, x2, y2 }, d.t) };
      });
    const hit = (x, y, dx, dy) => {
      let best = null;
      for (const o of old)
        o.q.forEach((a, i) => {
          const b = o.q[(i + 1) % o.q.length],
            ex = b.x - a.x,
            ey = b.y - a.y,
            den = dx * ey - dy * ex;
          if (Math.abs(den) < 1e-12) return;
          const t = ((a.x - x) * ey - (a.y - y) * ex) / den,
            u = ((a.x - x) * dy - (a.y - y) * dx) / den;
          if (t > 0 && u >= 0 && u <= 1 && (!best || t < best.t)) best = { t, id: o.id };
        });
      return best && best.id;
    };
    for (const f of d.fills) {
      const was = prev.fills.get(f.id);
      if (!was || was[0] !== f.x || was[1] !== f.y) continue; // (it moved itself)
      const ids = [
        [1, 0],
        [-1, 0],
        [0, 1],
        [0, -1],
      ]
        .map(([dx, dy]) => hit(f.x, f.y, dx, dy))
        .filter((id) => id != null);
      if (ids.length < 3) continue; // (not closed in: nothing to follow)
      const mv = ids.map((id) => {
        const a = prev.panels.get(id),
          b = now.panels.get(id);
        return b ? [b[0] - a[0], b[1] - a[1], b[2] - a[2], b[3] - a[3]] : null;
      });
      if (mv.some((m) => !m || Math.abs(m[0] - m[2]) > 0.01 || Math.abs(m[1] - m[3]) > 0.01)) continue; // (reshaped)
      const [dx, dy] = mv[0];
      if (
        (Math.abs(dx) < 0.01 && Math.abs(dy) < 0.01) ||
        mv.some((m) => Math.abs(m[0] - dx) > 0.01 || Math.abs(m[1] - dy) > 0.01)
      )
        continue; // (still, or not all the same way: a change in shape, not a move)
      f.x = +(f.x + dx).toFixed(1);
      f.y = +(f.y + dy).toFixed(1);
      now.fills.set(f.id, [f.x, f.y]);
    }
  }
  fillMemo.set(d, now);
}
const fiberKg = (v) => (typeof v === 'number' && v > 0 ? v : { light: 8, std: 16, dense: 32 }[v] || 16);
/** draw fills (dotted over the chamber) and linings (a band on the board face) */
function drawFiber() {
  const col = '#e0a85a',
    g = A && A.g;
  if (g && (design.fills || []).length) {
    for (const fl of design.fills) {
      if (!design.drivers.length) {
        // an absorber cabinet: dots over its whole outline
        const b = boxOf(design);
        if (!b) continue;
        const sp = 14 / view.k;
        ctx.fillStyle = rgba(col, isSel('fill', fl.id) ? 0.9 : 0.55);
        for (let yy = b.y0 + sp / 2; yy < b.y1; yy += sp)
          for (let xx = b.x0 + sp / 2; xx < b.x1; xx += sp) {
            const [px, py] = w2s(xx, yy);
            ctx.fillRect(px - 1, py - 1, 2, 2);
          }
        continue;
      }
      const l = regionAtPt(fl.x, fl.y);
      if (l < 1) continue;
      const s = isSel('fill', fl.id),
        step = Math.max(1, Math.round(10 / (g.c * view.k))) * 2,
        a = Math.min(1, fl.amt != null ? fl.amt : 1);
      ctx.fillStyle = rgba(col, s ? 0.9 : 0.55);
      for (let j = 0; j < g.ny; j += step)
        for (let i = (j / step) % 2 ? step / 2 : 0; i < g.nx; i += step) {
          if (g.lab[j * g.nx + i] !== l) continue;
          if (a < 1 && ((i * 7 + j * 13) % 100) / 100 > a) continue; // a part fill shows fewer dots
          const [px, py] = w2s(g.x0 + (i + 0.5) * g.c, g.y0 + (j + 0.5) * g.c);
          ctx.fillRect(px - 1, py - 1, 2, 2);
        }
      if (appMode() !== 'cabinet') continue; // (its marker, to drag it by: Cabinet mode's)
      const [sx, sy] = w2s(fl.x, fl.y);
      ctx.strokeStyle = col;
      ctx.lineWidth = s ? 2.5 : 1.5;
      ctx.beginPath();
      ctx.arc(sx, sy, 5, 0, 7);
      ctx.stroke();
    }
  }
  for (const ln of design.linings || []) {
    const p = design.panels.find((q) => q.id === ln.pid);
    if (!p) continue;
    const t = p.t || design.t,
      L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
      ux = (p.x2 - p.x1) / L,
      uy = (p.y2 - p.y1) / L,
      nx = -uy,
      ny = ux;
    const o0 = (ln.side * t) / 2,
      o1 = ln.side * (t / 2 + ln.d),
      s = isSel('lining', ln.id);
    const q = [
      [p.x1 + nx * o0, p.y1 + ny * o0],
      [p.x2 + nx * o0, p.y2 + ny * o0],
      [p.x2 + nx * o1, p.y2 + ny * o1],
      [p.x1 + nx * o1, p.y1 + ny * o1],
    ].map(([x, y]) => w2s(x, y));
    ctx.beginPath();
    q.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.closePath();
    ctx.fillStyle = rgba(col, s ? 0.6 : 0.4);
    ctx.fill();
    ctx.strokeStyle = col;
    ctx.lineWidth = s ? 2 : 1;
    ctx.setLineDash([3, 2]);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}
function deleteSel() {
  if (appMode() !== 'cabinet' && !sel.length) return void delPickedCabs(); // (System mode: the picked cabinets)
  if (!sel.length) return;
  commit();
  const keep = []; // (drivers still there, one fewer: they stay selected)
  for (const s of sel) {
    if (s.t === 'panel') design.panels = design.panels.filter((p) => p.id !== s.id);
    if (s.t === 'arc') {
      design.arcs = (design.arcs || []).filter((g) => g.id !== s.id);
      design.panels = design.panels.filter((p) => p.arc !== s.id);
    }
    if (s.t === 'boundary') design.boundaries = design.boundaries.filter((p) => p.id !== s.id);
    if (s.t === 'hole') design.holes = (design.holes || []).filter((h) => h.id !== s.id);
    if (s.t === 'slat') {
      design.slats = (design.slats || []).filter((q) => q.id !== s.id);
      design.holes = (design.holes || []).filter((h) => h.sid !== s.id);
    }
    if (s.t === 'path') {
      const gone = design.paths.find((p) => p.id === s.id);
      if (gone && gone.auto && gone.opening) (design.autoMute = design.autoMute || []).push(gone.opening);
      design.paths = design.paths.filter((p) => p.id !== s.id);
    }
    if (s.t === 'driver') {
      // one driver at a time: an isobarik pair loses its second one, a row along the width one of its copies
      const d = design.drivers.find((p) => p.id === s.id);
      if (d && d.iso) {
        // the pair's first one deleted: the second stays, so the driver turns round to where that one was
        if (!s.twin) {
          d.nx = -d.nx;
          d.ny = -d.ny;
          if (d.mount) d.mount.side = -d.mount.side;
        }
        delete d.iso;
        d.n = 1;
        keep.push({ t: 'driver', id: d.id });
      } else if (d && (d.n || 1) > 1) {
        d.n -= 1;
        keep.push(s);
      } else design.drivers = design.drivers.filter((p) => p.id !== s.id);
    }
    if (s.t === 'tube') design.tubes = (design.tubes || []).filter((q) => q.id !== s.id);
    if (s.t === 'fill') design.fills = (design.fills || []).filter((q) => q.id !== s.id);
    if (s.t === 'lining') design.linings = (design.linings || []).filter((q) => q.id !== s.id);
  }
  sel = keep;
  changed();
}
function duplicate() {
  if (!sel.length) return;
  commit();
  const off = 50,
    ns = [];
  for (const s of sel) {
    if (s.t === 'panel') {
      const p = { ...design.panels.find((q) => q.id === s.id), id: nid() };
      p.x1 += off;
      p.x2 += off;
      design.panels.push(p);
      ns.push({ t: 'panel', id: p.id });
    }
    if (s.t === 'path') {
      const o = design.paths.find((q) => q.id === s.id);
      const p = { ...o, id: nid(), name: nextPathName(), pts: o.pts.map((v) => ({ x: v.x + off, y: v.y })) };
      design.paths.push(p);
      ns.push({ t: 'path', id: p.id });
    }
    if (s.t === 'driver') {
      const o = design.drivers.find((q) => q.id === s.id),
        p = { ...structuredClone(o), id: nid() }, // (its own mounting: flipping one doesn't flip both)
        b = o.mount && design.panels.find((q) => q.id === o.mount.pid);
      if (b) {
        // along its board, clear of the original (back the other way when the board ends first)
        const step = (driverDims(o.key).outer + 10) / (hyp(b.x2 - b.x1, b.y2 - b.y1) || 1),
          f = clamp(o.mount.f + (o.mount.f + step <= 1 ? step : -step), 0, 1);
        Object.assign(p, { x: b.x1 + (b.x2 - b.x1) * f, y: b.y1 + (b.y2 - b.y1) * f });
        p.mount.f = f;
      } else p.x += off;
      design.drivers.push(p);
      ns.push({ t: 'driver', id: p.id });
    }
  }
  sel = ns;
  changed();
}
