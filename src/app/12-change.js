// src/app/12-change.js: Change plumbing: changed() / liveChanged() re-solve, redraw and autosave after an edit;
// status flashes; auto path regeneration.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- change plumbing
let saveTimer = null,
  liveRaf = 0;
// Air paths found from the boards (HornGeom.autoPaths). Hand-drawn or hand-edited paths are never replaced.
let lastAuto = 0;
function regenAutoPaths() {
  try {
    HG.computeJoints(design);
  } catch (e) {}
  if (!design.autoPaths) return;
  lastAuto = performance.now();
  let found = [];
  try {
    found = HG.autoPaths(design);
  } catch (e) {
    console.error(e);
    return;
  }
  const manual = design.paths.filter((p) => !p.auto),
    old = design.paths.filter((p) => p.auto);
  const mute = design.autoMute || [];
  const endOf = (pts) => pts[pts.length - 1];
  const walls = design.panels.flatMap((q) => HG.quadEdges(HG.panelQuad(q, design.t)));
  const fresh = [];
  for (const a of found) {
    const e = endOf(a.pts);
    if (manual.some((m) => [m.pts[0], endOf(m.pts)].some((q) => hyp(q.x - e.x, q.y - e.y) < 120))) continue;
    if (mute.some((q) => hyp(q.x - a.opening.x, q.y - a.opening.y) < 120)) continue;
    let prev = null,
      bd = 250;
    for (const o of old) {
      const oe = endOf(o.pts),
        d = hyp(oe.x - e.x, oe.y - e.y);
      if (d < bd && !fresh.some((f) => f.id === o.id)) {
        bd = d;
        prev = o;
      }
    }
    const pts = tidyPath(a.pts, walls, a.port);
    const q = prev
      ? { ...prev, pts, opening: a.opening }
      : { id: nid(), name: null, pts, loss: 1, auto: true, opening: a.opening };
    fresh.push(q);
  }
  design.paths = [...manual, ...fresh];
  fresh.forEach((q) => {
    if (!q.name) q.name = nextPathName();
  });
}
/** A found path tidied up. Each leg within 15 degrees of level or upright is made exactly so and moved to the middle
 *  of its channel (measured across the leg at its middle); a bend between an upright and a level leg goes where their
 *  centre-lines cross. Then each bend of about a right angle is bevelled: the centre of a square bend runs across the
 *  corner, not into it, so the corner is cut at 45 degrees, half the narrower leg's width back from it, and the path's
 *  length follows the middle of the channel. */
function tidyPath(pts0, walls, port) {
  // first the finder's points thinned out: a point that hardly turns the path (under 20 degrees, within 10 mm of the
  // line between its neighbours) goes, and so does one within 15 mm of the point before it; a real bend stays
  const thin = (pts) => {
    const q = pts.slice();
    for (let again = true; again;) {
      again = false;
      for (let i = 1; i < q.length - 1; i++) {
        const a = q[i - 1],
          b = q[i],
          c = q[i + 1],
          la = hyp(b.x - a.x, b.y - a.y),
          lc = hyp(c.x - b.x, c.y - b.y),
          lac = hyp(c.x - a.x, c.y - a.y) || 1,
          turn =
            la && lc
              ? Math.acos(
                  Math.max(-1, Math.min(1, ((b.x - a.x) * (c.x - b.x) + (b.y - a.y) * (c.y - b.y)) / (la * lc))),
                )
              : 0,
          off = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)) / lac;
        if (la < 15 || (turn < (20 * Math.PI) / 180 && off < 10)) {
          q.splice(i, 1);
          again = true;
          break;
        }
      }
    }
    return q;
  };
  const P = thin(pts0.map((q) => ({ x: q.x, y: q.y }))),
    n = P.length,
    near = Math.tan((15 * Math.PI) / 180),
    ray = (x, y, dx, dy) => HG.castRay(walls, x, y, dx, dy);
  // each leg: 'v' upright at x, 'h' level at y, or null (slanting, left as it is)
  const legs = [];
  for (let i = 0; i < n - 1; i++) {
    const a = P[i],
      b = P[i + 1],
      dx = b.x - a.x,
      dy = b.y - a.y;
    // (a stub in the middle of the path, under 60 mm, is not a leg to straighten: centred in the turn it sits in, it
    // would pull its neighbours askew; the first and last legs always are, whatever their length)
    const stub = i > 0 && i < n - 2 && hyp(dx, dy) < 60,
      k = stub ? null : Math.abs(dx) <= near * Math.abs(dy) ? 'v' : Math.abs(dy) <= near * Math.abs(dx) ? 'h' : null;
    // the middle across: measured at five points along the leg, at the narrowest one. A short leg turning out of a
    // channel can have its own middle still in that channel, where the measure across runs the channel's whole length
    // (a leg rising out of a level channel into the gap past a shelf's end would be put halfway along the shelf).
    let at = k === 'v' ? (a.x + b.x) / 2 : k === 'h' ? (a.y + b.y) / 2 : null,
      best = 4000;
    if (k)
      for (const f of [0.15, 0.32, 0.5, 0.68, 0.85]) {
        const x = a.x + dx * f,
          y = a.y + dy * f,
          [lo, hi] = k === 'v' ? [ray(x, y, -1, 0), ray(x, y, 1, 0)] : [ray(x, y, 0, -1), ray(x, y, 0, 1)];
        if (!isFinite(lo) || !isFinite(hi) || lo + hi >= best) continue;
        best = lo + hi;
        at = (k === 'v' ? x : y) + (hi - lo) / 2;
      }
    legs.push({ k, at, len: hyp(dx, dy) });
  }
  const put = (q, leg) => {
    if (leg && leg.k === 'v') q.x = leg.at;
    else if (leg && leg.k === 'h') q.y = leg.at;
  };
  put(P[0], legs[0]);
  if (n > 1) put(P[n - 1], legs[n - 2]);
  for (let i = 1; i < n - 1; i++) {
    const a = legs[i - 1],
      b = legs[i];
    // an upright leg sets x, a level one y: the bend lands where the two centre-lines cross. Two upright (or two level)
    // legs in a row: a leg into an opening (the first or the last) keeps its line, else the longer one's line wins (a
    // short one after it would tilt it)
    if (a.k && a.k === b.k) put(P[i], i === n - 2 ? b : i === 1 ? a : a.len >= b.len ? a : b);
    else {
      put(P[i], a);
      put(P[i], b);
    }
  }
  // Both ends sit exactly on their openings, level with the corners of the boards there: walking a leg from its
  // inner point toward the end, the opening is where one side's wall runs out (the channel suddenly widens). The
  // finder stops a port's inner end a little way into the chamber and runs the mouth end past the mouth; the solver
  // finds the same planes itself, so this only puts the drawn path where the port really starts and ends.
  const toOpening = (end, inner) => {
    // walking from the inner point toward the end, the opening is where the wall on either side suddenly runs out
    // (its distance jumps), not where the channel just widens: a flared or slanted port keeps going
    const L = hyp(end.x - inner.x, end.y - inner.y);
    if (!(L > 1)) return;
    const ux = (end.x - inner.x) / L,
      uy = (end.y - inner.y) / L,
      at = (d) => ({ x: inner.x + ux * d, y: inner.y + uy * d }),
      sides = (d) => {
        const q = at(d);
        return [ray(q.x, q.y, -uy, ux), ray(q.x, q.y, uy, -ux)];
      },
      jump = (a, b) => !(b[0] <= a[0] * 1.5 + 15 && b[1] <= a[1] * 1.5 + 15);
    let prev = sides(L * 0.25),
      lo = L * 0.25,
      hi = null;
    if (!isFinite(prev[0]) || !isFinite(prev[1])) return;
    for (let d = lo + 2; d <= L + 1e-6; d += 2) {
      const cur = sides(d);
      if (jump(prev, cur)) {
        hi = d;
        break;
      }
      prev = cur;
      lo = d;
    }
    if (hi == null) return false; // walls on both sides all the way: leave the end where it is
    for (let k = 0; k < 14; k++) {
      const m = (lo + hi) / 2,
        cur = sides(m);
      if (jump(sides(lo), cur)) hi = m;
      else lo = m;
    }
    const q = at(lo); // the last point with both walls: on the opening's line
    end.x = q.x;
    end.y = q.y;
    return true;
  };
  if (n >= 2) {
    if (port) {
      // a port's inner end: the finder stops it where the channel is narrowest, which on a slanted or flared port can
      // be well inside the duct, so look on along its first leg (as far again, at least 300 mm) for where it opens.
      // Only while it is still walled in on both sides: an end already out past the duct (where a rounded-over board
      // end lets the finder stop just beyond it) is only brought back to the opening, never sent on into the box.
      const L0 = hyp(P[0].x - P[1].x, P[0].y - P[1].y) || 1,
        ux = (P[0].x - P[1].x) / L0,
        uy = (P[0].y - P[1].y) / L0,
        wide = (q) => ray(q.x, q.y, -uy, ux) + ray(q.x, q.y, uy, -ux), // across the leg, wall to wall
        inDuct = wide(P[0]) <= 1.5 * wide({ x: (P[0].x + P[1].x) / 2, y: (P[0].y + P[1].y) / 2 }) + 15;
      if (inDuct) {
        const k = (L0 + Math.max(L0, 300)) / L0,
          ext = { x: P[1].x + (P[0].x - P[1].x) * k, y: P[1].y + (P[0].y - P[1].y) * k };
        if (toOpening(ext, P[1])) {
          P[0].x = ext.x;
          P[0].y = ext.y;
        }
      } else toOpening(P[0], P[1]);
    }
    toOpening(P[n - 1], P[n - 2]);
  }
  // how wide the channel is across a leg, measured at its middle
  const across = (a, b) => {
    const L = hyp(b.x - a.x, b.y - a.y) || 1,
      nx = -(b.y - a.y) / L,
      ny = (b.x - a.x) / L,
      mx = (a.x + b.x) / 2,
      my = (a.y + b.y) / 2,
      w = HG.castRay(walls, mx, my, nx, ny) + HG.castRay(walls, mx, my, -nx, -ny);
    return isFinite(w) ? w : Infinity;
  };
  const out = [P[0]];
  for (let i = 1; i < n - 1; i++) {
    const a = P[i - 1],
      b = P[i],
      c = P[i + 1],
      la = hyp(b.x - a.x, b.y - a.y),
      lc = hyp(c.x - b.x, c.y - b.y);
    if (!la || !lc) {
      out.push(b);
      continue;
    }
    const ua = { x: (b.x - a.x) / la, y: (b.y - a.y) / la },
      uc = { x: (c.x - b.x) / lc, y: (c.y - b.y) / lc },
      turn = Math.acos(Math.max(-1, Math.min(1, ua.x * uc.x + ua.y * uc.y))); // 0: straight on
    const w = Math.min(across(a, b), across(b, c)),
      r = Math.min(w / 2, la * 0.45, lc * 0.45);
    if (turn > Math.PI / 3 && turn < (2 * Math.PI) / 3 && isFinite(r) && r > 2) {
      out.push({ x: b.x - ua.x * r, y: b.y - ua.y * r }, { x: b.x + uc.x * r, y: b.y + uc.y * r });
    } else out.push(b);
  }
  if (n > 1) out.push(P[n - 1]);
  return out.map((q) => ({ x: Math.round(q.x * 10) / 10, y: Math.round(q.y * 10) / 10 }));
}
/** the project besides its cabinets, as it is saved (shl.project, a downloaded project, the tour's keep) */
function projParts() {
  return { active: proj.active, stack: proj.stack, mic: proj.mic, meas: proj.meas || [], npcs: proj.npcs || [] };
}
function saveProject() {
  roomCheck(); // (a change to the room: an undo step for it)
  proj.cabs[proj.active] = design;
  LS.set('shl.design', JSON.stringify(design));
  LS.set(
    'shl.project',
    JSON.stringify({
      cabs: proj.cabs.map((d, i) => (i === proj.active ? null : d)),
      ...projParts(),
      names: proj.cabs.map((d) => d.name),
    }),
  );
}
/** saved 0.4 s after the last of a run of changes */
function saveSoon() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(saveProject, 400);
}
/** Cabinet mode: the cabinet's lowest point at 0, its middle front to back at 0 (and across, in 3-D: scene3d): its
 *  boards moved to it. Its place in the system (Up, Back) is left as it was: Up is from its lowest point, whatever
 *  its shape, so 0 still stands it on the cabinet below (or the floor). */
function floorCab(d) {
  const b = boxOf(d);
  if (!b) return false;
  // (and its middle, front to back, at 0)
  const y0 = b.y0 - feetH(d), // (on its feet, when it has them)
    x0 = Math.round(((b.x0 + b.x1) / 2) * 100) / 100;
  if (Math.abs(y0) < 0.05 && Math.abs(x0) < 0.05) return false;
  shiftDesign(d, -x0, -y0);
  // (where it stands in the system, its Up and Back, stays as last set: a cabinet reshaped still stands on the one
  // below it, its new lowest point there)
  return true;
}
/** a shaped brace whose outline was left behind when its cabinet was moved (before the move took outlines along): its
 *  outline, and the holes in it, put back in its box (x0-x1, y0-y1), which did move */
function slatsBack(d) {
  for (const sl of (d && d.slats) || []) {
    if (!Array.isArray(sl.poly) || sl.poly.length < 3 || sl.x0 == null || sl.y0 == null) continue;
    const xs = sl.poly.map((q) => q[0]),
      ys = sl.poly.map((q) => q[1]),
      dx = Math.min(sl.x0, sl.x1) - Math.min(...xs),
      dy = Math.min(sl.y0, sl.y1) - Math.min(...ys),
      w = Math.max(...xs) - Math.min(...xs),
      h = Math.max(...ys) - Math.min(...ys);
    // (only a plain shift: the same size as its box, somewhere else)
    if (
      (Math.abs(dx) < 0.05 && Math.abs(dy) < 0.05) ||
      Math.abs(w - Math.abs(sl.x1 - sl.x0)) > 0.5 ||
      Math.abs(h - Math.abs(sl.y1 - sl.y0)) > 0.5
    )
      continue;
    const r = (v) => Math.round(v * 100) / 100;
    sl.poly = sl.poly.map(([x, y]) => [r(x + dx), r(y + dy)]);
    for (const hl of d.holes || [])
      if (hl.sid === sl.id && Array.isArray(hl.pts)) hl.pts = hl.pts.map(([x, y]) => [r(x + dx), r(y + dy)]);
  }
}
/** a cabinet with one copy: where it stands across the room all in its Off centre (the copy's own Across folded in),
 *  so the panel's Off centre is where it is */
function foldAcross(d) {
  if (!d || !Array.isArray(d.places) || d.places.length !== 1) return;
  const q = d.places[0],
    z = +q.z || 0;
  if (!z) return;
  const sim = simOf(d, q);
  d.off = Math.round(((+d.off || 0) + z) * 100) / 100;
  q.z = 0;
  if (sim) {
    sim.z = Math.round(((+sim.z || 0) - z) * 100) / 100;
    sim.of = placeSig(d, q);
  }
}
function changed() {
  if (VIEW) return void (VIEW.want.changed = true); // (a flat view's boards: after they are written back)
  sliding = false;
  foldAcross(design);
  for (const c of proj.cabs) if (c && c !== design) foldAcross(c);
  slatsBack(design);
  for (const c of proj.cabs) if (c && c !== design) slatsBack(c);
  syncArcsIn(design);
  syncDrivers();
  if (appMode() === 'cabinet') floorCab(design);
  try {
    carryFlatJoints(); // (a side panel run on past a rabbeted board: that corner a dado now)
  } catch (e) {}
  try {
    carryFills(); // (a fill goes with its cabinet when that is moved)
  } catch (e) {}
  try {
    carryLinings(); // (an acoustic panel sized to the box goes with it when that is resized)
  } catch (e) {}
  regenAutoPaths();
  const rs = sideRefreshes;
  analyse();
  draw();
  if (sideRefreshes === rs) refreshSide(); // (the solve redraws it when it finishes: not twice)
  physSoon(); // (System mode: anything now left unheld falls: 37-physics.js)
  saveSoon();
  renderCabTabs();
}
// closing or reloading the page inside the save's 0.4 s wait still saves the last change
window.addEventListener('pagehide', () => {
  if (!design) return;
  clearTimeout(saveTimer);
  saveProject();
});
function liveChanged() {
  if (VIEW) return void (VIEW.want.live = true);
  if (liveRaf) return;
  liveRaf = requestAnimationFrame(() => {
    liveRaf = 0;
    syncArcsIn(design);
    syncDrivers();
    try {
      carryLinings(); // (live, as a size slides)
    } catch (e) {}
    if (design.autoPaths && performance.now() - lastAuto > 180 && !(drag && drag.kind === 'vert')) regenAutoPaths();
    analyse();
    draw();
  });
}
let flashTimer = null;
/** a short message in the top-left of the drawing, gone after a moment (the standing tool hint isn't shown) */
function flash(msg) {
  const h = $('hint');
  h.textContent = msg;
  h.style.color = 'var(--accent)';
  h.classList.add('flash');
  clearTimeout(flashTimer);
  flashTimer = setTimeout(() => {
    h.style.color = '';
    h.classList.remove('flash');
    h.textContent = hintOf(tool);
  }, 2600);
}
