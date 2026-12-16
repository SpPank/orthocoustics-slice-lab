// src/app/39-feet.js: Feet under a cabinet (the toolbar's Feet button): four round feet sized from its outside volume.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- feet
// design.feet: {on: true, D?, H?, gap? (mm)}, set and cleared by the Feet button. Each foot is a cylinder FEET_PER().D
// inches across and FEET_PER().H inches tall per cubic foot of the cabinet's outside volume (a 10 ft³ box: 2" across, 1" tall), one
// under each bottom corner, its edge one diameter in from both sides of that corner; D, H and gap (from the corner's
// sides to the foot's edge), once typed in Properties, are fixed, the rest follow the box as it is resized. They are
// one object, selected as {t: 'feet', id: 1}. The cabinet stands on them: in Cabinet mode its feet's bottoms are on the
// floor line (floorCab), in the room on the floor (roomUpdate), on the cabinet below (pushCab) and in the physics
// (physBodies).
// (no top-level values here: start-up draws and solves before this part has run, so the sizes live in the
// functions: FEET_PER)
/** a cabinet's feet: {D, H, gap (mm), auto: {D, H, gap} (as the box sizes them), y0 (the bottom of its boards, what
 *  they stand under), pts: [{x, z}] (each foot's centre: x deep, z across the straight model's width, its side panels'
 *  outsides at -t and W + t)}, or null */
/** the feet's size per ft³ of outside volume: inches across and tall */
function FEET_PER() {
  return { D: 0.2, H: 0.1 };
}
function feetOf(d) {
  d = d || design;
  if (!d || !d.feet || !(d.panels || []).length) return null;
  const b = boxOf(d);
  if (!b) return null;
  const F = d.feet,
    t = d.t || 18,
    W = d.W || 0,
    V = ((b.x1 - b.x0) * (b.y1 - b.y0) * (W + 2 * t)) / 1e9 / 0.028316846592, // (outside, ft³)
    K = FEET_PER(),
    aD = Math.max(1, K.D * V * 25.4),
    aH = Math.max(1, K.H * V * 25.4),
    D = F.D > 0 ? +F.D : aD,
    H = F.H > 0 ? +F.H : aH,
    gap = F.gap >= 0 ? +F.gap : D,
    // (gap in from each side to the foot's edge; a box too small for that: they meet in its middle)
    inset = (lo, hi) => {
      const g = Math.min(gap + D / 2, (hi - lo) / 2);
      return [lo + g, hi - g];
    },
    [xa, xb] = inset(b.x0, b.x1),
    [za, zb] = inset(-t, W + t);
  return {
    D,
    H,
    gap,
    auto: { D: aD, H: aH, gap: D },
    y0: b.y0,
    pts: [
      { x: xa, z: za },
      { x: xb, z: za },
      { x: xa, z: zb },
      { x: xb, z: zb },
    ],
  };
}
/** how tall a cabinet's feet are (mm), 0 without them */
function feetH(d) {
  const f = feetOf(d);
  return f ? f.H : 0;
}
/** where a foot's centre is across the width, with the side panels angled (design.taper): z of the straight model
 *  (0..W inside, -t..0 and W..W + t the side panels) at x, y */
function feetZ(d, x, y, zn) {
  const W = d.W || 0,
    a = HG.sideZ(d, 0, x, y),
    b = HG.sideZ(d, 1, x, y);
  return zn < 0 ? a + zn : zn > W ? b + zn - W : a + (zn / (W || 1)) * (b - a);
}
/** the side-view points of a cabinet's feet (their bottom corners), for the physics' box */
function feetPts(d) {
  const f = feetOf(d);
  return f
    ? f.pts.flatMap((p) => [
        [p.x - f.D / 2, f.y0 - f.H],
        [p.x + f.D / 2, f.y0 - f.H],
      ])
    : [];
}
/** the model the feet are on: a flat view's gesture runs on its own boards (VIEW), the feet are the model's */
function feetModel() {
  return VIEW ? VIEW.model : design;
}
/** the Feet button: four feet on the cabinet (selected, to size them), or off again */
function toggleFeet() {
  if (!(design.panels || []).length) return void flash('Draw the box first: its feet are sized from its volume.');
  commit();
  if (design.feet) {
    delete design.feet;
    sel = sel.filter((s) => s.t !== 'feet');
  } else {
    design.feet = { on: true };
    sel = [{ t: 'feet', id: 1 }];
  }
  renderTools();
  changed();
  const f = feetOf(design);
  flash(f ? `Four feet, ${fmtL(f.D)} across and ${fmtL(f.H)} tall.` : 'Feet off.');
}
/** the feet under a point of the drawing (the side view's, or a flat view's: its u, v), for the Select tool */
function feetAt(wx, wy) {
  const d = feetModel(),
    f = feetOf(d);
  if (!f) return false;
  const fv = flatView(),
    R = f.D / 2,
    e = 4 / view.k; // (a few pixels round it)
  if (!fv) return f.pts.some((p) => Math.abs(wx - p.x) <= R + e && wy >= f.y0 - f.H - e && wy <= f.y0 + e);
  const P = plane(fv).uv;
  return f.pts.some((p) => {
    const z = feetZ(d, p.x, f.y0, p.z);
    if (fv === 'Front' || fv === 'Back') {
      const [ua] = P(p.x, f.y0, z - R),
        [ub] = P(p.x, f.y0, z + R);
      return wx >= Math.min(ua, ub) - e && wx <= Math.max(ua, ub) + e && wy >= f.y0 - f.H - e && wy <= f.y0 + e;
    }
    const [u, v] = P(p.x, f.y0, z);
    return hyp(wx - u, wy - v) <= R + e;
  });
}
/** a click on the feet: they are selected (Ctrl or Shift: in or out of the selection) */
function pickFeet(e) {
  const it = { t: 'feet', id: 1 };
  if (e && (e.ctrlKey || e.metaKey || e.shiftKey)) return toggleSel(it);
  sel = [it];
  refreshSide();
  draw();
}
/** the feet in the drawing: from the side or the front and back, under the bottom; from below, round; from above,
 *  dashed (out of sight under the box). Selected: in the selection colour */
function drawFeet() {
  const f = feetOf(design);
  if (!f) return;
  const fv = flatView(),
    R = f.D / 2,
    y1 = f.y0,
    y0 = f.y0 - f.H,
    on = isSel('feet', 1);
  ctx.save();
  ctx.fillStyle = 'rgba(40, 40, 40, 0.9)';
  ctx.strokeStyle = on ? C.accent : C.ink;
  ctx.lineWidth = on ? 2 : 1;
  const box = (u0, u1, v0, v1) => {
    const [a, b] = w2s(u0, v1),
      [c, e] = w2s(u1, v0);
    ctx.beginPath();
    ctx.rect(Math.min(a, c), Math.min(b, e), Math.abs(c - a), Math.abs(e - b));
    ctx.fill();
    ctx.stroke();
  };
  if (!fv) {
    // (from the side: the two along the depth, each pair across the width one behind the other)
    for (const x of [...new Set(f.pts.map((p) => p.x))]) box(x - R, x + R, y0, y1);
  } else {
    const P = plane(fv).uv;
    for (const p of f.pts) {
      const z = feetZ(design, p.x, f.y0, p.z);
      if (fv === 'Front' || fv === 'Back') {
        const [ua] = P(p.x, y1, z - R),
          [ub] = P(p.x, y1, z + R);
        box(Math.min(ua, ub), Math.max(ua, ub), y0, y1);
      } else {
        const [u, v] = P(p.x, y1, z),
          [cx, cy] = w2s(u, v);
        ctx.beginPath();
        ctx.arc(cx, cy, R * view.k, 0, 2 * Math.PI);
        if (fv === 'Top') {
          ctx.setLineDash([4, 3]);
          ctx.stroke();
          ctx.setLineDash([]);
        } else {
          ctx.fill();
          ctx.stroke();
        }
      }
    }
  }
  ctx.restore();
}
/** the feet in 3-D: a short cylinder down from the bottom of the boards under each corner, every copy across the row
 *  (picked by a click in Cabinet mode: 'foot:' keys select the feet) */
function feet3d(objs) {
  const f = feetOf(design),
    H3 = window.Horn3D;
  if (!f || !H3) return;
  const R = f.D / 2,
    prof = [
      [0, 0],
      [R, 0],
      [R, f.H],
      [0, f.H],
    ];
  f.pts.forEach((p, k) => {
    const mesh = new H3.Mesh(),
      z = feetZ(design, p.x, f.y0, p.z);
    for (const o of copyOffsets3(design)) mesh.add(H3.revolve(prof, [p.x, f.y0], [0, -1], z + o, 24));
    objs.push({
      key: 'foot:' + k,
      mesh,
      color: [0.13, 0.13, 0.13],
      edge: [0.32, 0.32, 0.32],
      mat: 'horn',
      sel: isSel('feet', 1),
    });
  });
}
/** the feet's Properties: their diameter, height and distance from the corners (blank: sized from the box) */
function feetInspHtml() {
  const f = feetOf(design);
  if (!f) return '';
  const F = design.feet,
    U = USUF[unit()].trim(),
    fld = (id, k) =>
      numIn(
        id,
        F[k] != null && F[k] >= 0 && (k === 'gap' || F[k] > 0) ? toU(F[k]) : '',
        `data-len="1" placeholder="${toU(f.auto[k])}"`,
      );
  return `<h3>Feet</h3>
        <div class="grid2">
          <label>Diameter (${U}) ${fld('ftD', 'D')}</label>
          <label>Height (${U}) ${fld('ftH', 'H')}</label>
          <label title="From each side of its corner to the foot's edge">From corners (${U}) ${fld('ftG', 'gap')}</label>
        </div>
        <div class="note">Blank: from the box, ${FEET_PER().D}" across and ${FEET_PER().H}" tall per ft³, a diameter from the corners.</div>
        ${design.drivers
          .map((d) => {
            const g = coneGap(d);
            return g && (g.surf === 'floor' || g.surf === 'cabinet below')
              ? `<div class="note">${esc(drvModel(d.key))}: ${fmtL(g.h)} to the ${g.surf} (free from ${fmtL(gapFree(g.a))})</div>`
              : '';
          })
          .join('')}
        <div class="row"><button id="ftDel" title="Take the feet off (Del)">Delete</button></div>`;
}
function bindFeetInsp() {
  const set = (id, k, min) => {
    const el = $(id);
    if (!el) return;
    el.onchange = () => {
      const s = el.value.trim(),
        v = s === '' ? null : parseL(s);
      if (v != null && !(v >= min)) return void refreshSide();
      commit();
      if (v == null) delete design.feet[k];
      else design.feet[k] = Math.round(v * 10) / 10;
      changed();
    };
  };
  set('ftD', 'D', 1);
  set('ftH', 'H', 1);
  set('ftG', 'gap', 0);
  if ($('ftDel')) $('ftDel').onclick = () => deleteSel();
}

// ---------------------------------------------------------------- gaps: a cone close to a surface
// A cone firing at a surface close in front of it (a passive radiator or woofer firing down at the floor under the
// feet, or at the cabinet below in a stack; up at the ceiling; back at the room's back wall) has to push its air out
// sideways through the gap. The air in it moves with the cone: radial flow under a piston of radius a, h from the
// surface, carries an acoustic mass ρ/(8πh) under the cone and ρ·ln(R/a)/(2πh) out to the edge of the cabinet's face
// (R: that face's equivalent radius), where it leaves. What is more than the free-air load every cone already has in
// the solve (a baffled piston's, 8ρ/(3π²a)) goes on in series with its radiation (gapM, acoustic kg/m⁴): with a big
// gap, nothing. The air leaves the cone's rim through 2π·a·h, fastest there: that ring is checked as a port is (its
// speed on the Air velocity graph against a square-cut opening's limit, a Max SPL limit and the compression
// estimate). A rule of thumb from the flow's kinetic energy, not a field solve; good for gaps under about a/2.
/** what is under a cabinet: the y it stands on (the floor under its feet in Cabinet mode with a floor, the floor or
 *  the cabinet below in the room), or null */
function supportY(des) {
  const b = boxOf(des);
  if (!b) return null;
  const bottom = b.y0 - feetH(des);
  if (appMode() === 'cabinet') return (des.space || 1) >= 1 ? bottom : null;
  let best = room && room.floor && room.yf <= bottom + 1 ? room.yf : null;
  proj.cabs.forEach((c, i) => {
    const d = i === proj.active ? design : c;
    if (!d || d === des || d.hidden) return;
    const cb = boxOf(d);
    if (cb && cb.y1 <= bottom + 1 && cb.x1 > b.x0 && cb.x0 < b.x1 && (best == null || cb.y1 > best)) best = cb.y1;
  });
  return best;
}
/** a placed driver's gap to the surface its cone fires at: {h (mm), a (mm, the cone's radius), R (mm), surf, M
 *  (acoustic kg/m⁴ more than free air, all its cones), A (m², the rim's ring, all its cones), name}, or null (nothing
 *  close in front of it) */
function coneGap(dd, des) {
  des = des || design;
  const s = specOf(dd.key);
  if (!s || isCD(s) || !dd.mount) return null;
  const p = des.panels.find((q) => q.id === dd.mount.pid),
    hr = hrOf(dd.key),
    b = boxOf(des);
  if (!p || !hr || !b) return null;
  const T = p.t || des.t,
    L = hyp(dd.nx, dd.ny) || 1,
    nx = dd.nx / L,
    ny = dd.ny / L,
    fx = dd.x + (nx * T) / 2, // (the face of its board it fires from)
    fy = dd.y + (ny * T) / 2,
    a = Math.sqrt((hr.Sd * 100) / Math.PI), // (mm)
    Wout = (des.W || 0) + 2 * (des.t || 18);
  const cands = [];
  if (ny < -0.7) {
    const ys = supportY(des);
    if (ys != null)
      cands.push({
        h: fy - ys,
        surf: appMode() === 'cabinet' || ys === (room && room.yf) ? 'floor' : 'cabinet below',
        face: (b.x1 - b.x0) * Wout,
      });
  }
  if (room && appMode() !== 'cabinet') {
    if (ny > 0.7 && room.ceil) cands.push({ h: room.yc - fy, surf: 'ceiling', face: (b.x1 - b.x0) * Wout });
    if (room.wall && nx * room.side > 0.7)
      cands.push({ h: (room.xw - fx) * room.side, surf: 'wall', face: (b.y1 - b.y0) * Wout });
  }
  const c = cands.filter((q) => q.h > -1).sort((u, v) => u.h - v.h)[0];
  if (!c) return null;
  const h = Math.max(2, c.h), // (flat on it: a sliver of air still, never none)
    R = Math.max(a, Math.sqrt(c.face / Math.PI)),
    hm = h / 1000,
    am = a / 1000,
    Mgap = HC.AIR.rho / (8 * Math.PI * hm) + (HC.AIR.rho * Math.log(R / a)) / (2 * Math.PI * hm),
    Mfree = (8 * HC.AIR.rho) / (3 * Math.PI * Math.PI * am),
    n = dd.iso ? 1 : Math.max(1, dd.n || 1); // (side by side: their gaps in parallel; an isobarik pair: one cone)
  if (Mgap <= Mfree && h > a / 2) return null; // (far enough: free air)
  return {
    h,
    a,
    R,
    surf: c.surf,
    M: Math.max(0, Mgap - Mfree) / n,
    A: n * 2 * Math.PI * am * hm,
    name: `${drvModel(dd.key)} ${c.surf} gap`,
  };
}
/** the gap a cone needs to see no restriction: its ring as big as its cone, h = a / 2 (mm) */
function gapFree(a) {
  return a / 2;
}
