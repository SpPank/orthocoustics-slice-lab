// src/app/40-mouths.js: Mouths cut through a side panel (design.mouths: {id, side (0: the panel at z = 0, the one
// toward you in the side view; 1: at z = W), pts: [{x, y}, ...], the outline in the side view}). An air path that ends
// under one is open there, its area the mouth's over that path's air (geom.js); the mic hears it facing out of the
// panel (25-microphone.js); 3-D cuts it out of the panel (21-viewports-3d.js). Drawn with the Mouth tool (click its
// corners, click the first again or double-click to close), moved by dragging its outline, a corner by its handle;
// which side it is on and its area in Properties.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

/** the mouths through side panel id (-1: the panel at z = 0, -2: at z = W), as [[x, y], ...] for the 3-D slab */
function mouthsOn(id) {
  const side = id === -2 ? 1 : 0;
  return HG.mouthsOf(design)
    .filter((m) => (m.side ? 1 : 0) === side)
    .map((m) => m.pts.map((q) => [q.x, q.y]));
}
/** a mouth's area as the units show it */
const fmtArea = (mm2) => (isIn() ? `${(mm2 / 645.16).toFixed(0)} in²` : `${(mm2 / 100).toFixed(0)} cm²`);
/** the side panel's range across the width (straight model) */
const mouthZ = (m) => (m.side ? [design.W, design.W + design.t] : [-design.t, 0]);

/** the mouths: from the side their outline, the air under them tinted; from Top / Front / Bottom / Back the gap each
 *  cuts in its side panel, edge-on. A selected one in the selection colour, its corners as handles */
function drawMouths() {
  const fv = flatView();
  ctx.save();
  for (const m of HG.mouthsOf(design)) {
    const on = isSel('mouth', m.id);
    ctx.strokeStyle = on ? C.accent : C.air;
    ctx.lineWidth = on ? 2 : 1.4;
    ctx.setLineDash([6, 4]);
    if (fv) {
      const xs = m.pts.map((q) => q.x),
        ys = m.pts.map((q) => q.y),
        [z0, z1] = mouthZ(m),
        r = flatRect(fv, Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys), z0, z1),
        [a, b] = w2s(r.u0, r.v1),
        [c, d] = w2s(r.u1, r.v0);
      ctx.fillStyle = rgba(C.air, 0.25);
      ctx.fillRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      ctx.strokeRect(Math.min(a, c), Math.min(b, d), Math.abs(c - a), Math.abs(d - b));
      continue;
    }
    ctx.beginPath();
    m.pts.forEach((q, i) => (i ? ctx.lineTo(...w2s(q.x, q.y)) : ctx.moveTo(...w2s(q.x, q.y))));
    ctx.closePath();
    ctx.fillStyle = rgba(C.air, 0.12);
    ctx.fill();
    ctx.stroke();
    if (on) {
      ctx.setLineDash([]);
      ctx.fillStyle = C.accent;
      for (const q of m.pts) {
        const [x, y] = w2s(q.x, q.y);
        ctx.fillRect(x - 3.5, y - 3.5, 7, 7);
      }
    }
  }
  ctx.restore();
}
/** the mouth drawn so far with the Mouth tool, to the pointer */
function drawMouthDraft(d) {
  ctx.save();
  ctx.strokeStyle = C.accent;
  ctx.lineWidth = 1.5;
  ctx.setLineDash([6, 4]);
  ctx.beginPath();
  [...d.pts, { x: mouse.wx, y: mouse.wy }].forEach((q, i) =>
    i ? ctx.lineTo(...w2s(q.x, q.y)) : ctx.moveTo(...w2s(q.x, q.y)),
  );
  ctx.stroke();
  const [x, y] = w2s(d.pts[0].x, d.pts[0].y);
  ctx.setLineDash([]);
  ctx.strokeRect(x - 5, y - 5, 10, 10); // (click it to close)
  ctx.restore();
}
/** the Mouth tool's click: a corner, or (on the first or the last corner) the outline closed */
function mouthClick(wx, wy, e) {
  const last = draft && draft.kind === 'mouth' ? draft.pts[draft.pts.length - 1] : null,
    s = snap(wx, wy, { noObjects: true, from: last, free: e.shiftKey });
  if (!last) draft = { kind: 'mouth', pts: [{ x: s.x, y: s.y }] };
  else {
    const near = (q) => hyp(q.x - s.x, q.y - s.y) < 6 / view.k;
    if (near(draft.pts[0]) || near(last)) return finishMouth();
    draft.pts.push({ x: s.x, y: s.y });
  }
  draw();
}
function finishMouth() {
  const d = draft;
  draft = null;
  if (!d || d.pts.length < 3) return draw();
  commit();
  const m = { id: nid(), side: design.mirror ? 1 : 0, pts: d.pts.map((q) => ({ x: r1(q.x), y: r1(q.y) })) };
  (design.mouths || (design.mouths = [])).push(m);
  sel = [{ t: 'mouth', id: m.id }];
  changed();
}
/** under the pointer, from the side: a selected mouth's corner ({m, i}), a selected mouth's inside or any mouth's
 *  outline ({m, i: -1}), or null */
function mouthHit(wx, wy) {
  if (flatView()) return null;
  const tol = 6 / view.k,
    ms = HG.mouthsOf(design);
  for (const m of ms)
    if (isSel('mouth', m.id)) {
      const i = m.pts.findIndex((q) => hyp(q.x - wx, q.y - wy) < tol);
      if (i >= 0) return { m, i };
    }
  for (const m of ms) {
    const edge = m.pts.some((a, i) => {
      const b = m.pts[(i + 1) % m.pts.length],
        n = nearestOnSeg(wx, wy, a, b);
      return hyp(n.x - wx, n.y - wy) < tol;
    });
    if (edge || (isSel('mouth', m.id) && HG.mouthAt({ mouths: [m] }, wx, wy))) return { m, i: -1 };
  }
  return null;
}
/** a mouth dragged: its corner i to the pointer (snapped), or the whole outline by the move */
function mouthDrag(dr, wx, wy) {
  if (dr.i >= 0) {
    const s = snap(wx, wy, { noObjects: true });
    dr.m.pts[dr.i] = { x: r1(s.x), y: r1(s.y) };
    return;
  }
  const g = snapStep(),
    dx = Math.round((wx - dr.wx) / g) * g,
    dy = Math.round((wy - dr.wy) / g) * g;
  dr.m.pts = dr.pts0.map((q) => ({ x: r1(q.x + dx), y: r1(q.y + dy) }));
}
/** Properties for a selected mouth: its area, and the side panel it is cut through */
function mouthInspector(el, m) {
  const near = design.mirror ? 1 : 0;
  el.innerHTML = `<h3>Mouth <span class="pill">${fmtArea(HG.mouthMid(m).A)}</span></h3>
    <div class="grid2"><label>Side <select id="mthSide"><option value="${near}">Near</option><option value="${1 - near}">Far</option></select></label></div>`;
  $('mthSide').value = String(m.side ? 1 : 0);
  $('mthSide').onchange = (e) => {
    commit();
    m.side = +e.target.value;
    changed();
  };
}
