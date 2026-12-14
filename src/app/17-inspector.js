// src/app/17-inspector.js: The side panel inspector: sliders, number inputs, the NPC bar, board and driver
// properties, copies, positions.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- inspector
/** a volume in litres as shown: ft³ (2 decimals) in imperial, litres (1 decimal) otherwise; and its unit; and back */
const volUnit = () => (isIn() ? 'ft³' : 'L');
const volOut = (L) => (isIn() ? +(L / 28.3168).toFixed(2) : +(+L).toFixed(1));
const volIn = (v) => (isIn() ? v * 28.3168 : v);
function numIn(id, val, attrs = '') {
  return `<input class="num" id="${id}" type="text" inputmode="decimal" value="${val}" ${attrs}>`;
}

// ---- sliders: live while dragging (no inspector rebuild), one undo step per drag
let sliding = false,
  slideRedo = null;
function slideStart() {
  if (sliding) return;
  slideRedo = redo.slice();
  commit();
  sliding = true;
}
/** A slider press ends on release, key-up or loss of focus, whether or not the value moved. (A press that moves nothing
 *  fires no `change` event; waiting for one left `sliding` set, and the width slider and Design panel frozen on whatever
 *  they showed at that moment, old limits included.) */
function slideEnd() {
  if (!sliding) return;
  sliding = false;
  if (undo.length && undo[undo.length - 1] === snapshot()) {
    undo.pop();
    redo.push(...(slideRedo || []));
    refreshSide();
  } // nothing moved: no undo step
  else changed();
  slideRedo = null;
}
addEventListener('pointerup', slideEnd, true);
addEventListener('pointercancel', slideEnd, true);
const r2 = (v) => Math.round(v * 100) / 100;
/** tick marks along a length slider: every foot when the grid is in inches, every metre in cm / mm; small labels
 *  on each when they fit, else on every 5th. Positions follow the thumb's travel (8 px in from each end). */
function sliderTicks(min, max) {
  min = +min;
  max = +max;
  if (!(max > min)) return '';
  const ft = unit() === 'in',
    u = ft ? 304.8 : 1000,
    k0 = Math.ceil(min / u - 1e-9),
    k1 = Math.floor(max / u + 1e-9),
    n = k1 - k0 + 1;
  if (n < 1 || n > 60) return '';
  const every = n <= 8 ? 1 : n <= 30 ? 5 : 10;
  let h = '';
  for (let k = k0; k <= k1; k++) {
    const f = (k * u - min) / (max - min),
      x = `calc(8px + (100% - 16px) * ${f.toFixed(4)})`;
    h += `<i style="left:${x}"></i>`;
    if (k % every === 0) h += `<b style="left:${x}">${k}${ft ? '′' : ' m'}</b>`;
  }
  return `<div class="ticks" aria-hidden="true">${h}</div>`;
}
/** a from-to slider: two thumbs on one track, a number box for each end */
function rangeRow(id, labelTxt, lo, hi, min, max, step) {
  const pc = (v) => ((100 * (v - min)) / (max - min || 1)).toFixed(2);
  return `<div class="sl sl2"><label>${labelTxt}</label><div class="rw dual"><span class="fill" style="left:${pc(lo)}%;width:${(pc(hi) - pc(lo)).toFixed(2)}%"></span><input type="range" id="${id}A" min="${min}" max="${max}" step="${step}" value="${lo}" aria-label="${labelTxt} from"><input type="range" id="${id}B" min="${min}" max="${max}" step="${step}" value="${hi}" aria-label="${labelTxt} to">${sliderTicks(min, max)}</div><input class="num" id="${id}A_t" type="text" inputmode="decimal" data-len="1" value="${toU(lo)}" aria-label="${labelTxt} from"><input class="num" id="${id}B_t" type="text" inputmode="decimal" data-len="1" value="${toU(hi)}" aria-label="${labelTxt} to"><span class="u">${USUF[unit()].trim()}</span></div>`;
}
/** the selected dancer: where it stands, which way it faces, and the dance playing or held */
function npcBarHtml() {
  const n = npcSel();
  if (!n) return '';
  const c = npcClip(n);
  return `<div class="tunebar" data-bar="npc"><span class="tunettl bartitle">${esc(n.name || 'Mic')}</span>
      <span class="note">${c ? `${esc(c.name)} · ${(c.frames.length / c.fps).toFixed(1)} s loop` : 'No clip loaded'}. ${micMode() === 'dance' ? 'NPC pickup is listening at its ears.' : 'Hidden until Pickup → NPC is picked in the Mic bar: then it shows and is heard through its ears.'}</span>
      ${npcControlsHtml(n)}</div>`;
}
/** an NPC's place: out from the back wall, off centre, which way it faces, and the clip playing or held */
function npcControlsHtml(n) {
  return (
    `<span class="surf"><span>Pose</span><span class="micseg">${['dance', 'sit'].map((k) => `<button class="${(n.kind || 'dance') === k ? 'on' : ''}" data-nkind="${k}" ${k === 'sit' && !couchSeat() ? 'disabled title="Add a couch (+ Panel) first"' : ''}>${NPC_KINDS[k].label}</button>`).join('')}</span></span>` +
    npcControlsBody(n)
  );
}
function npcControlsBody(n) {
  const sz = room ? cabZ(subCab()) : 0,
    zlo = room && room.sides ? -sz - room.Wr / 2 + 200 : -5000,
    zhi = room && room.sides ? -sz + room.Wr / 2 - 200 : 5000;
  const dhi = Math.max(6096, Math.ceil(room && room.L ? room.L + 1524 : 0), Math.ceil(+n.d || 0)),
    fc = Math.round(+n.face || 0);
  if (n.kind === 'sit') {
    const seat = couchSeat();
    return `<button id="npcPlay" title="Play or hold the clip">${npcPlay ? 'Pause' : 'Play'}</button>
      ${
        seat
          ? `<span class="surf" title="Where along the couch it sits (from one end to the other, as the couch runs along its wall). Picking a place someone else is in swaps you."><span>Seat</span><span class="micseg">${Array.from(
              { length: couchSeats(seat) },
              (_, i) => {
                const who = (proj.npcs || []).find((q) => q !== n && q.kind === 'sit' && seatOf(q, seat) === i);
                return `<button class="${seatOf(n, seat) === i ? 'on' : ''}" data-nseat="${i}" ${who ? `title="${esc(who.name || 'Mic')} is here: swap"` : ''}>${i + 1}${who ? '·' : ''}</button>`;
              },
            ).join('')}</span></span>`
          : ''
      }
      <span class="note">${seat ? `Seated on <b>${esc(seat.name)}</b>: it sits where the couch is and moves with it.` : 'No couch in the room: it stays where it was last seated.'}</span>`;
  }
  return `<button id="npcPlay" title="Play or hold the clip">${npcPlay ? 'Pause' : 'Play'}</button>
      ${
        room
          ? `<div class="roomsl" title="Out from the back wall to the dancer's spot">${sliderRow('npcD', 'From back wall', +n.d || 0, 0, dhi, snapMode().step)}</div>
      <div class="roomsl" title="Sideways from ${esc(subCab().name || 'the sub')}'s middle: + toward the right-hand wall as you face the speakers">${sliderRow('npcZ', 'Off centre', Math.max(zlo, Math.min(zhi, +n.z || 0)), Math.ceil(zlo), Math.floor(zhi), snapMode().step)}</div>
      <div class="roomsl" title="Which way the dancer faces: 0 toward the speakers, + turned toward the right-hand wall, ±180 facing away"><div class="sl volmult"><label for="npcFace">Facing</label><div class="rw"><input type="range" id="npcFace" min="-180" max="180" step="1" value="${fc}"></div><span class="note" id="npcFaceV">${fc > 0 ? '+' : ''}${fc}°</span></div></div>`
          : '<span class="note warn">Turn on the mic and its room (floor and back wall) to place the dancer.</span>'
      }`;
}
/** Dancing sim in the Mic bar: the NPCs' controls in place of the mic's position (a chooser when there are several) */
let micNpcI = 0;
const micNpc = () => {
  const L = proj.npcs || [];
  if (!L.length) return null;
  micNpcI = Math.max(0, Math.min(L.length - 1, activeNpc != null ? activeNpc : micNpcI));
  return L[micNpcI];
};
/** a new NPC from the Mic panel: shown there (the mic stays the one picked) */
function micAddNpc() {
  addNpc();
  if (activeNpc == null) return;
  micNpcI = activeNpc;
  activeNpc = null;
  renderCabTabs();
  refreshLegend();
  draw();
}
/** the NPC pickup's + (another, up to NPC_MAX) and × (the one shown) */
function npcAddDel() {
  const L = proj.npcs || [];
  return `<span class="row npcad">${L.length < NPC_MAX ? '<button id="mnpcAdd" title="Add an NPC: a person with a mic at each ear">+</button>' : ''}${L.length ? `<button id="mnpcDel" title="Remove ${esc((micNpc() || {}).name || 'this NPC')}">×</button>` : ''}</span>`;
}
function micNpcHtml() {
  const L = proj.npcs || [],
    n = micNpc();
  if (!n) return '';
  return `${npcAddDel()}${L.length > 1 ? `<span class="surf"><span>NPC</span><span class="micseg npcseg">${L.map((q, i) => `<button class="${i === micNpcI ? 'on' : ''}" style="${i === micNpcI ? `background:${npcCol(q)};color:#fff` : `color:${npcCol(q)}`}" data-mnpc="${i}" title="${q.kind === 'sit' ? 'Sitting' : 'Dancing'}${q.hidden ? ' (hidden)' : ''}">${esc(q.name || 'Mic')}</button>`).join('')}</span></span>` : `<span class="note"><b>${esc(n.name || 'Mic')}</b> · ${n.kind === 'sit' ? 'sitting' : 'dancing'}</span>`}
      ${npcControlsHtml(n)}`;
}
function bindNpcBar(n) {
  n = n || npcSel();
  if (!n) return;
  document.querySelectorAll('#sideScroll [data-mnpc]').forEach((b) => {
    b.onclick = () => {
      micNpcI = +b.dataset.mnpc;
      refreshLegend();
    };
  });
  document.querySelectorAll('#sideScroll [data-nkind]').forEach((b) => {
    b.onclick = () => setNpcKind(n, b.dataset.nkind);
  });
  document.querySelectorAll('#sideScroll [data-nseat]').forEach((b) => {
    b.onclick = () => {
      // move along the couch (swapping with whoever is there)
      const seat = couchSeat();
      if (!seat) return;
      const i = +b.dataset.nseat,
        mine = seatOf(n, seat);
      const other = (proj.npcs || []).find((q) => q !== n && q.kind === 'sit' && seatOf(q, seat) === i);
      (proj.npcs || []).forEach((q) => {
        if (q.kind === 'sit' && q.seat == null) q.seat = seatOf(q, seat);
      }); // fix everyone's place first
      if (other) other.seat = mine;
      n.seat = i;
      sig3 = '';
      saveProject();
      refreshLegend();
      draw();
      npcMoved();
    };
  });
  if ($('npcPlay'))
    $('npcPlay').onclick = () => {
      if (npcPlay) {
        npcHeld = npcTime();
        npcPlay = false;
      } else {
        npcT0 = performance.now() - npcHeld * 1000;
        npcPlay = true;
        npcKick();
      }
      refreshLegend();
    };
  for (const [id, key] of [
    ['npcD', 'd'],
    ['npcZ', 'z'],
  ]) {
    const r = $(id),
      t = $(id + '_t');
    if (!r) continue;
    r.oninput = () => {
      n[key] = +r.value;
      if (t) t.value = toU(+r.value);
      draw();
    };
    r.onchange = () => {
      n[key] = +r.value;
      saveProject();
      draw();
      npcMoved();
    };
    if (t)
      t.onchange = () => {
        const v = parseL(t.value);
        if (isFinite(v)) {
          n[key] = v;
          r.value = v;
          saveProject();
          draw();
          npcMoved();
        }
      };
  }
  if ($('npcFace')) {
    const r = $('npcFace');
    r.oninput = () => {
      n.face = +r.value;
      $('npcFaceV').textContent = `${n.face > 0 ? '+' : ''}${n.face}°`;
      draw();
    };
    r.onchange = () => {
      n.face = +r.value;
      saveProject();
      draw();
      npcMoved();
    };
  }
}
// a fold-out heading opened or hidden: remembered (its own toggle event doesn't bubble, so it is caught on the way down)
document.addEventListener(
  'toggle',
  (e) => {
    const d = e.target;
    if (!d.matches || !d.matches('details.fold')) return;
    UI.fold = { ...(UI.fold || {}), [d.dataset.k]: d.open };
    saveUI();
  },
  true,
);
/** Config: each driver in the cabinet, its mounting, its place along its board, and its buttons */
/** parallel or series: for two or more of the same driver */
function wireHtml(id) {
  return `<div class="grid2"><label title="Parallel: each gets the amp's voltage. Series: one current through every coil">Wiring <select id="${id}"><option value="parallel">Parallel</option><option value="series">Series</option></select></label></div>`;
}
function configDriversHtml() {
  return design.drivers
    .map((d, n) => {
      const s = specOf(d.key) || {},
        cd = isCD(s),
        b = driverBoard(d),
        [lo, hi] = b ? driverFitRange(d) : [0, 0];
      return `<div class="cfgdrv">
        <div class="cfghead">${design.drivers.length > 1 ? `Driver ${n + 1} · ` : ''}${esc(drvModel(d.key))}${d.iso ? ' · isobarik pair' : (d.n || 1) > 1 ? ` · ${d.n} along the width` : ''}${d.iso || (d.n || 1) > 1 ? ` <button id="cSplit${d.id}" title="Back to a single driver">Single</button>` : ''}</div>
        <div class="grid2">
          <label ${cd && !hornFor(d) ? 'style="display:none"' : ''}>Mounting <select id="cMount${d.id}">${mountsOf(
            d.key,
          )
            .map(
              (k) =>
                `<option value="${k}">${{ front: 'Front', flush: 'Flush', rflush: 'Rear flush', rear: 'Rear' }[k]}</option>`,
            )
            .join('')}</select></label>
        </div>
        ${b ? sliderRow('cPos' + d.id, 'Position', b.u, lo, hi, gridStep()) : ''}
        ${d.iso || (d.n || 1) > 1 ? wireHtml('cWire' + d.id) : ''}
        ${n === design.drivers.length - 1 && design.drivers.length > 1 && design.drivers.every((q) => q.key === d.key) ? wireHtml('dWire') : ''}
        <div class="row"><button id="cFlip${d.id}" title="Or drag the woofer's basket across the board">${cd ? 'Fire the other way (F)' : 'Basket to other side (F)'}</button><button id="cUse${d.id}">Use for new drivers</button>${s.user ? `<button id="cForget${d.id}" title="Remove it from your User drivers (designs that use it keep their copy)">Forget imported driver</button>` : ''}</div>
      </div>`;
    })
    .join('');
}
function bindConfigDrivers() {
  for (const d of design.drivers) {
    const s = specOf(d.key) || {},
      id = d.id;
    if ($('cMount' + id)) {
      $('cMount' + id).value = d.mountStyle || 'front';
      $('cMount' + id).onchange = (e) => setMount(d, e.target.value);
    }
    bindSlider('cPos' + id, (v) => setDriverPos(d, v));
    if ($('cWire' + id)) {
      $('cWire' + id).value = d.wiring || 'parallel';
      $('cWire' + id).onchange = (e) => {
        commit();
        d.wiring = e.target.value;
        changed();
      };
    }
    if ($('cSplit' + id))
      $('cSplit' + id).onclick = () => {
        commit();
        d.n = 1;
        delete d.iso;
        changed();
      };
    if ($('cFlip' + id))
      $('cFlip' + id).onclick = () => {
        commit();
        d.nx = -d.nx;
        d.ny = -d.ny;
        if (d.mount) d.mount.side = -d.mount.side;
        changed();
      };
    if ($('cUse' + id))
      $('cUse' + id).onclick = () => {
        design.driverKey = d.key;
        setPickerText();
        flash('New drivers will use ' + label(s));
      };
    if ($('cForget' + id))
      $('cForget' + id).onclick = () => {
        LS.set(USER_KEY, JSON.stringify(loadUserDrivers().filter((x) => x.k !== d.key)));
        const i = LIB.findIndex((x) => x.k === d.key);
        if (i >= 0) LIB.splice(i, 1);
        LIBMAP.delete(d.key);
        flash('Removed from your User drivers; this design keeps its copy.');
        inspector();
      };
  }
}
/** a fold-out heading inside a panel (a small arrow to its left opens or hides what follows, up to </details>);
 *  remembered in UI.fold */
function foldOpen(key, title, openByDefault) {
  const f = UI.fold || {},
    open = key in f ? f[key] : openByDefault;
  return `<details class="fold" data-k="${key}" ${open ? 'open' : ''}><summary>${title}</summary>`;
}
/** closes a panel opened with pnlOpen() (33-outliner-properties.js); here, as this runs at start-up */
var PNL_END = '</div></section>';
/** the sheet thicknesses you can buy in the cabinet's material: [mm, name]. Baltic birch comes in metric plies (sold
 *  as the nearest inch fraction in the US); MDF in true inches where the grid is in inches, else metric. */
function stockT(mat = design.material) {
  const inch = isIn();
  if (mat === 'mdf')
    return inch
      ? [
          [6.35, '¼'],
          [9.525, '⅜'],
          [12.7, '½'],
          [15.875, '⅝'],
          [19.05, '¾'],
          [25.4, '1'],
        ].map(([t, n]) => [t, n + '"'])
      : [6, 9, 12, 15, 16, 18, 19, 22, 25].map((t) => [t, String(t)]);
  return [
    [3, '⅛'],
    [6, '¼'],
    [9, '⅜'],
    [12, '½'],
    [15, '⅝'],
    [18, '¾'],
    [24, '1'],
  ].map(([t, n]) => [t, inch ? n + '"' : String(t)]);
}
/** the stock thickness nearest t (mm) */
function nearT(t, S = stockT()) {
  return S.reduce((b, v) => (Math.abs(v[0] - t) < Math.abs(b[0] - t) ? v : b))[0];
}
/** a Thickness slider that stops only at the stock thicknesses */
function tSlider(id, tNow) {
  const S = stockT(),
    i = S.findIndex((v) => v[0] === nearT(tNow, S));
  return `<div class="sl"><label for="${id}">Thickness</label><div class="rw"><input type="range" id="${id}" min="0" max="${S.length - 1}" step="1" value="${i}"><span class="tks">${S.map((v) => `<b>${v[1]}</b>`).join('')}</span></div><span class="tval" id="${id}_v">${fmtL(S[i][0], isIn() ? 3 : 1)}</span><span class="u"></span></div>`;
}
/** a Paint row: its colour (the wood's when bare) and × back to the bare wood */
function paintRow(id, paint) {
  return `<div class="grid2"><label>Paint <span class="colrow"><input type="color" id="${id}" value="${paint || woodOf().f}">${paint ? `<button id="${id}X" title="Bare wood">×</button>` : ''}</span></label></div>`;
}
/** set(v): the colour picked on paintRow(id), or undefined for bare wood */
function bindPaint(id, set) {
  $(id).onchange = (e) => {
    commit();
    set(e.target.value);
    changed();
  };
  if ($(id + 'X'))
    $(id + 'X').onclick = () => {
      commit();
      set(undefined);
      changed();
    };
}
/** every board of the cabinet painted c (undefined: all bare wood) */
function paintAll(c) {
  for (const q of [
    ...design.panels.filter((p) => !p.fabric && p.arc == null),
    ...(design.slats || []),
    ...(design.arcs || []),
  ])
    if (c) q.paint = c;
    else delete q.paint;
  if (c) design.sidePaint = [c, c];
  else delete design.sidePaint;
}
/** set(t): the thickness picked on tSlider(id) (the cabinet's own thickness: no setting of the part's own) */
function bindT(id, set) {
  const S = stockT(),
    r = $(id);
  r.oninput = () => ($(id + '_v').textContent = fmtL(S[+r.value][0], isIn() ? 3 : 1));
  r.onchange = () => {
    commit();
    const v = S[+r.value][0];
    set(Math.abs(v - design.t) < 0.05 ? undefined : v);
    changed();
  };
}
function sliderRow(id, labelTxt, val, min, max, step, isAngle) {
  const shown = isAngle ? val.toFixed(1) : toU(val);
  return `<div class="sl"><label for="${id}">${labelTxt}</label><div class="rw"><input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${val}">${isAngle ? '' : sliderTicks(min, max)}</div><input class="num" id="${id}_t" type="text" inputmode="decimal" ${isAngle ? 'data-deg="1"' : 'data-len="1"'} value="${shown}" aria-label="${String(labelTxt || 'value').replace(/<[^>]+>/g, '')}"><span class="u">${isAngle ? '°' : USUF[unit()].trim()}</span></div>`;
}
function bindSlider(id, apply, isAngle, root) {
  const r = (root || document).querySelector('#' + CSS.escape(id)),
    tbox = (root || document).querySelector('#' + CSS.escape(id + '_t'));
  if (!r) return;
  const start = slideStart;
  r.addEventListener('pointerdown', start);
  r.addEventListener('keydown', start);
  r.addEventListener('input', () => {
    start();
    // (a length: to the grid with Snap on, else free, to a tenth of a mm)
    const v = +r.value,
      rs = (x) => Math.round(x / snapStep()) * snapStep();
    apply(isAngle ? v : rs(v));
    if (tbox) tbox.value = isAngle ? v.toFixed(1) : toU(rs(v));
    liveChanged();
  });
  ['change', 'keyup', 'blur'].forEach((ev) => r.addEventListener(ev, slideEnd));
  if (tbox)
    tbox.addEventListener('change', () => {
      commit();
      apply(isAngle ? +tbox.value : parseL(tbox.value));
      changed();
    });
}
function pivotOf(p) {
  const g = design.growFrom || 'start';
  return g === 'end'
    ? { x: p.x2, y: p.y2, f: 1 }
    : g === 'center'
      ? { x: (p.x1 + p.x2) / 2, y: (p.y1 + p.y2) / 2, f: 0.5 }
      : { x: p.x1, y: p.y1, f: 0 };
}
function setPanelLength(p, Lnew) {
  Lnew = Math.max(gridStep(), Lnew);
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
    ux = (p.x2 - p.x1) / L,
    uy = (p.y2 - p.y1) / L,
    pv = pivotOf(p);
  p.x1 = r2(pv.x - ux * Lnew * pv.f);
  p.y1 = r2(pv.y - uy * Lnew * pv.f);
  p.x2 = r2(p.x1 + ux * Lnew);
  p.y2 = r2(p.y1 + uy * Lnew);
}
function setPanelAngle(p, deg) {
  const L = hyp(p.x2 - p.x1, p.y2 - p.y1),
    a = (deg * Math.PI) / 180,
    ux = Math.cos(a),
    uy = Math.sin(a),
    pv = pivotOf(p);
  p.x1 = r2(pv.x - ux * L * pv.f);
  p.y1 = r2(pv.y - uy * L * pv.f);
  p.x2 = r2(p.x1 + ux * L);
  p.y2 = r2(p.y1 + uy * L);
}
// driver position along the board it sits on
function driverBoard(d) {
  const mp = d.mount && design.panels.find((q) => q.id === d.mount.pid);
  if (mp) {
    const L = hyp(mp.x2 - mp.x1, mp.y2 - mp.y1) || 1;
    return { p: mp, L, u: d.mount.f * L };
  }
  const b = nearestPanel(d.x, d.y);
  if (!b) return null;
  const p = b.p,
    L = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1;
  return { p, L, u: hyp(b.n.x - p.x1, b.n.y - p.y1) };
}
/** where along its board a driver fits, as [from, to] (the stretch round where it is now, between whatever it would cut
 *  into either side) */
function driverFitRange(d) {
  const b = driverBoard(d);
  if (!b) return [0, 0];
  const keep = { x: d.x, y: d.y, f: d.mount && d.mount.f },
    p = b.p,
    fits = (u) => {
      d.x = p.x1 + ((p.x2 - p.x1) / b.L) * u;
      d.y = p.y1 + ((p.y2 - p.y1) / b.L) * u;
      if (d.mount) d.mount.f = u / b.L;
      return !driverHits(d);
    };
  const step = Math.max(1, b.L / 400);
  let lo = b.u,
    hi = b.u;
  if (fits(b.u)) {
    while (lo - step >= 0 && fits(lo - step)) lo -= step;
    while (hi + step <= b.L && fits(hi + step)) hi += step;
  } else [lo, hi] = [0, b.L];
  d.x = keep.x;
  d.y = keep.y;
  if (d.mount) d.mount.f = keep.f;
  return [lo, hi];
}
function setDriverPos(d, u) {
  const b = driverBoard(d);
  if (!b) return;
  const p = b.p,
    put = (v) => {
      d.x = r2(p.x1 + ((p.x2 - p.x1) / b.L) * v);
      d.y = r2(p.y1 + ((p.y2 - p.y1) / b.L) * v);
      if (d.mount) d.mount.f = v / b.L;
      else mountDriver(d);
    };
  u = clamp(u, 0, b.L);
  // the driver can't cut into another board (as when it is dragged): it stops at the last place along the board
  // where it still fits, going from where it is toward where it was asked to go
  const from = b.u,
    startOk = !driverHits(d);
  put(u);
  if (!startOk || !driverHits(d)) return;
  let lo = from,
    hi = u;
  for (let k = 0; k < 24; k++) {
    const m = (lo + hi) / 2;
    put(m);
    if (driverHits(d)) hi = m;
    else lo = m;
  }
  put(hi);
  const hit = driverHits(d);
  put(lo);
  flash(`The driver stops here: any further and it would cut into ${(hit && partNames().get(hit.id)) || 'a board'}.`);
}
/** the cabinet types (Build → Type), in the order they stack from the floor up */
var CAB_TYPES = [
  ['infrasub', 'Infrasub'],
  ['sub', 'Subwoofer'],
  ['kick', 'Kick Bin'],
  ['full', 'Full Range'],
  ['mid', 'Mid Range'],
  ['horn', 'Horn Box'],
];
/** where a cabinet's sound sits: the middle (geometric) of its filters' band, or the whole band without them */
function cabMidHz(d) {
  const f = (d && d.dsp) || {},
    hp = f.hp && f.hp.on ? +f.hp.f || 20 : 20,
    lp = f.lp && f.lp.on ? +f.lp.f || 20000 : 20000;
  return Math.sqrt(hp * lp);
}
/** a cabinet's place among the types (no type chosen: guessed from its band) */
function cabTypeRank(d) {
  const k = CAB_TYPES.findIndex((t) => t[0] === (d && d.type));
  if (k >= 0) return k;
  const f = cabMidHz(d);
  return f < 80 ? 1 : f < 200 ? 2 : 3;
}
/** the cabinets as they stack from the floor up: by type first, then the lowest in frequency, then the biggest box
 *  (then the biggest driver): the order Up counts from, each one standing on the one before it */
function stackOrder() {
  const all = proj.cabs.map((c, i) => (i === proj.active ? design : c)).filter((c) => c && c.panels),
    size = (d) => {
      const b = boxOf(d);
      return b ? (b.x1 - b.x0) * (b.y1 - b.y0) * ((d.W || 0) + 2 * (d.t || 18)) : 0;
    },
    drv = (d) => Math.max(0, ...(d.drivers || []).map((q) => driverDims(q.key).outer || 0));
  return all
    .slice()
    .sort(
      (a, b) => cabTypeRank(a) - cabTypeRank(b) || cabMidHz(a) - cabMidHz(b) || size(b) - size(a) || drv(b) - drv(a),
    );
}
/** the cabinet below d in the stack (null: d is the lowest, on the floor) */
function stackBelow(d) {
  const o = stackOrder(),
    k = o.indexOf(d);
  return k > 0 ? o[k - 1] : null;
}
/** where a cabinet's bottom and top are in the system (its own height plus its first copy's Up shift) */
function sysSpan(d, raw) {
  const b = boxOf(d),
    y = +(placesOf(d, raw)[0] || {}).y || 0;
  return b ? [b.y0 + y, b.y1 + y] : [y, y];
}
/** Up: how far its bottom is above the top of the cabinet below (or the floor, the lowest one) */
function upOf(d, raw) {
  const b = stackBelow(d);
  return Math.round((sysSpan(d, raw)[0] - (b ? sysSpan(b, raw)[1] : 0)) * 100) / 100;
}
/** a cabinet's copies laid side by side, centred on its own spot, gap apart (Across): n of them, every one with the
 *  cabinet's own up, back and pan */
function layoutCopies(d, n, gap, pitch, lastPan) {
  const P = placesOf(d, true),
    q0 = P[0] || {},
    // (every copy the first one's pan; the last one lastPan, when given)
    pans = Array.from({ length: n }, (_, k) => (k === n - 1 && lastPan != null ? lastPan : +q0.pan || 0)),
    zs = rowZs(d, pans, gap, pitch); // (pitch: the step one for every cabinet, System tab)
  // (each copy its own tilt from here on: the first one's, to start with)
  const tilt = tiltOf(d, 0, true);
  d.places = Array.from({ length: n }, (_, k) => ({
    x: +q0.x || 0,
    y: +q0.y || 0,
    z: zs[k],
    pan: pans[k],
    ...(tilt ? { tilt } : {}),
  }));
  delete d.copies;
  delete d.copyGap;
  delete d.pans;
  delete d.turn;
}
/** the copies side by side again, gap apart, each keeping its pan (turned ones moved apart so they don't overlap) */
function respace(d, gap) {
  const P = ownPlaces(d);
  if (P.length < 2) return;
  const S = [...P].sort((a, b) => (+a.z || 0) - (+b.z || 0)),
    zs = rowZs(
      d,
      S.map((q) => +q.pan || 0),
      gap,
    );
  S.forEach((q, k) => (q.z = zs[k]));
}
/** the gap between a cabinet's copies, when they are evenly side by side (else null: moved apart one by one) */
function copyGapOf(d) {
  const P = placesOf(d, true);
  if (P.length < 2) return 0;
  // (the room between each two neighbours, their turned outlines', the same all along)
  const S = [...P].sort((a, b) => (+a.z || 0) - (+b.z || 0)),
    gs = S.slice(1).map((q, k) => (+q.z || 0) - (+S[k].z || 0) - copyHalf(d, S[k].pan) - copyHalf(d, q.pan));
  return gs.every((g) => Math.abs(g - gs[0]) < 0.5) ? Math.max(0, gs[0]) : null;
}
/** a cabinet's copies (System mode): its tilt, up, back and pan; then, once it has copies, how far apart they are
 *  (Across) and each one's x; + Copy shows a new copy as a wireframe (design.pendingPlace) until OK adds it */
/** where the cabinet (or copy pk) is now, dragged or moved by the physics, when that isn't where it was set: in red,
 *  under the fields ('' when it is where it was set) */
function simRowHtml(d, pk) {
  const P = placesOf(d, true),
    ks = pk == null ? P.map((_, k) => k) : [pk];
  if (!ks.some((k) => P[k] && simOf(d, P[k]))) return '';
  const U = USUF[unit()].trim(),
    E = placesOf(d),
    k0 = ks[0],
    n2 = (v) => +(+v || 0).toFixed(2),
    up = upOf(d) + (pk == null ? 0 : (+E[pk].y || 0) - (+E[0].y || 0)),
    dz = (+E[k0].z || 0) - (+P[k0].z || 0),
    it = (l, v, u) => `<span>${l} ${v}${u}</span>`;
  return `<div class="posrow plsim" title="Where it is now, dragged or moved by the physics (the fields: where it starts). Set: start here">${[
    it('Tilt', n2(tiltOf(d, k0)), '°'),
    it('Up', toU(up), U),
    pk == null ? (dz ? it('Off centre', toU((+d.off || 0) + dz), U) : '') : it('Across', toU(+E[pk].z || 0), U),
    it('Back', toU(+E[k0].x || 0), U),
    it('Pan', n2(E[k0].pan), '°'),
    rollOf(d, k0) ? it('Roll', n2(rollOf(d, k0)), '°') : '',
  ].join('')}</div>`;
}
function copyRowHtml(d = design, all = false) {
  const U = USUF[unit()].trim(),
    // (the starting places, as set: the physics' result is drawn, not shown here)
    P = placesOf(d, true),
    // (dragged, a place moves an inch at a time: 1", 2.5 cm or 25 mm)
    inch = unit() === 'in' ? 1 : unit() === 'cm' ? 2.5 : 25,
    f = (attr, v, len = true) =>
      `<input class="num" type="text" inputmode="decimal" ${len ? `data-len="1" data-step="${inch}"` : 'data-deg="1"'} ${attr} value="${v}" style="width:4.2em">`,
    pend = d.pendingPlace,
    gap = copyGapOf(d),
    // (up, back and pan: the cabinet's, every copy's together; blank when its copies have been moved or turned apart)
    // (a copy picked on its own: its place alone)
    pk = all ? null : pickedPlace(d),
    // (a copy's labels, double-clicked: that value as the copy it was made from, Copy 1)
    lab = (k, text, tip) =>
      pk
        ? `<span class="plmatch" data-plmatch="${k}" title="${tip ? tip + '. ' : ''}Double-click: ${k === 'z' || k === 'pan' ? 'mirror Copy 1' : 'as Copy 1'}">${text}</span>`
        : `<span${tip ? ` title="${tip}"` : ''}>${text}</span>`,
    Q = pk == null ? P : [P[pk]],
    same = (k, len = true) =>
      Q.every((q) => (+q[k] || 0) === (+Q[0][k] || 0)) ? (len ? toU(+Q[0][k] || 0) : +(+Q[0][k] || 0).toFixed(2)) : '';
  return `<div class="posrow plrow">
      ${
        !all && multiPicks()
          ? `<span class="pln" title="Several picked (Shift or Ctrl + click): these settings change every one of them. Up, Back and Across move them together; a mirrored one turns the other way">${multiPicks().length} picked</span>`
          : pk == null
            ? ''
            : `<span class="pln" title="This copy alone: pick the cabinet in the Outliner for every copy">Copy ${pk + 1}</span>`
      }
      ${
        all
          ? ''
          : `${lab('tilt', 'Tilt', '+ raises the front')}<input class="num" id="cabTilt" data-deg="1" type="text" inputmode="decimal" placeholder="mixed" value="${(() => {
              const ts = (pk == null ? P.map((_, k) => k) : [pk]).map((k) => tiltOf(d, k, true));
              return ts.every((v) => v === ts[0]) ? +ts[0].toFixed(2) : '';
            })()}" style="width:3.6em"><span class="u">°</span>`
      }
      ${
        all
          ? ''
          : `${lab(
              'y',
              'Up',
              (() => {
                const b = stackBelow(d);
                return b ? `Above the top of ${esc(b.name || 'the cabinet below')}` : 'Above the floor';
              })(),
            )}${f('data-cab="y" placeholder="mixed"', toU(upOf(d, true) + (pk == null ? 0 : (+P[pk].y || 0) - (+P[0].y || 0))))}<span class="u">${U}</span>${pk == null ? '' : `${lab('z', 'Across', "Across the room, from the cabinet's own spot")}${f('data-cab="z"', toU(+P[pk].z || 0))}<span class="u">${U}</span>`}${lab('x', 'Back')}${f('data-cab="x" placeholder="mixed"', same('x'))}<span class="u">${U}</span>${lab('pan', 'Pan')}${f('data-cab="pan" placeholder="mixed"', same('pan', false), false)}<span class="u">°</span>${
              // (Reset: upright and straight on again, and where the physics had left it dropped)
              `<button data-plreset="1" title="Every cabinet: tilt, pan and roll back to 0, and where it was dragged or the physics moved it dropped">Reset</button><button data-plset="1" title="Every cabinet: where it was dragged or the physics moved it (red) made its starting place">Set</button>`
            }`
      }
    </div>${all ? '' : simRowHtml(d, pk)}
    ${
      pend
        ? `<div class="posrow plrow"><span class="pln">New</span>${
            pend.mirror
              ? `<span title="The other side of the room's centre line, as far off it and turned the other way">Mirrored</span>`
              : `<span title="The gap between the copies, side by side">Across</span>${f('data-pngap="1" data-min="0"', toU(+pend.gap || 0))}<span class="u">${U}</span>`
          }<span title="${all ? "The new stack's pan: always the opposite of the others'" : "The new one's pan: always the opposite of the others'"}">Pan</span>${f('data-pnpan="1"', +(-(+(P[0] || {}).pan || 0)).toFixed(2), false)}<span class="u">°</span><button class="primary" data-plok="1">OK</button><button data-plcancel="1">Cancel</button></div>`
        : `${
            all || P.length < 2
              ? ''
              : `<div class="posrow plrow"><span>${P.length} copies</span><span title="The gap between the copies, side by side">Across</span>${f('data-plgap="1" data-min="0" placeholder="mixed"', gap == null ? '' : toU(gap))}<span class="u">${U}</span>${P.map((q, k) => `<button class="plx" data-plx="${k}" title="Remove copy ${k + 1}">${k + 1} ×</button>`).join('')}</div>`
          }<div class="posrow"><button data-pladd="1" title="Add a copy beside it: shown as a wireframe until OK">+ Copy</button></div>${
            all
              ? ''
              : `<div class="posrow"><label title="Ground stack: it falls, tips or slides when it isn't held up flat (the physics); Fly: it hangs where it is put">Installation <select data-install="1"><option value="ground"${d.install === 'fly' ? '' : ' selected'}>Ground stack</option><option value="fly"${d.install === 'fly' ? ' selected' : ''}>Fly</option></select></label></div>`
          }`
    }`;
}
/** several cabinets or copies picked (System mode): [{d, i, place}] the panel's first, else null (one, or the System
 *  tab's every cabinet) */
function multiPicks() {
  const P = typeof sysAllPicks === 'function' ? sysAllPicks() : [];
  if (P.length < 2) return null;
  return P.map((q) => ({ d: q.cab === proj.active ? design : proj.cabs[q.cab], i: q.cab, place: q.place })).filter(
    (q) => q.d,
  );
}
/** a placement field set with several picked: Up, Back and Across move every one by as much as the first one moved
 *  (they keep their places to each other); Tilt is each one's; Pan each one's, a mirrored one (turned the other way
 *  from the first) the opposite */
function multiPlace(M, key, v) {
  const one = (t) => t.place != null && copiesOf(t.d) > 1, // (a copy picked on its own, else every copy of it)
    f = M[0],
    FP = ownPlaces(f.d),
    fq = FP[one(f) ? f.place : 0],
    r2 = (x) => Math.round(x * 100) / 100,
    was =
      key === 'y'
        ? upOf(f.d, true) + (one(f) ? (+fq.y || 0) - (+FP[0].y || 0) : 0)
        : key === 'tilt'
          ? tiltOf(f.d, one(f) ? f.place : 0, true)
          : +fq[key] || 0,
    dv = v - was,
    p0 = +fq.pan || 0;
  const lift = new Set();
  for (const t of M) {
    const P = ownPlaces(t.d),
      ks = one(t) ? [t.place] : P.map((_, k) => k);
    for (const k of ks) {
      const q = P[k];
      if (key === 'pan') q.pan = r2(Math.abs(p0) > 0.01 && Math.abs((+q.pan || 0) + p0) < 0.01 ? -v : v);
      else if (key === 'tilt') q.tilt = r2(v);
      else q[key] = r2((+q[key] || 0) + dv);
      lift.add(t.i + ':' + k);
    }
    if (key === 'tilt' && !one(t)) t.d.tilt = r2(v);
  }
  // (nothing under the floor: a copy that would go below it, as it now stands, stops on it)
  if (key === 'y' || key === 'pan' || key === 'tilt')
    for (const s of lift) {
      const [i, k] = s.split(':').map(Number),
        d = i === proj.active ? design : proj.cabs[i],
        lo = sysLowest([{ i, place: k }]);
      if (lo < 0) ownPlaces(d)[k].y = r2((+ownPlaces(d)[k].y || 0) - lo);
    }
}
function bindCopyRow(root = document.getElementById('cabInsp'), all = false) {
  if (!root) return;
  const cabs = () => (all ? [design, ...proj.cabs.filter((c, i) => c && i !== proj.active)] : [design]),
    done = () => {
      saveProject();
      changed();
    },
    // (System tab: every cabinet's copies the same step apart, the widest one's, so the stack stays lined up and no
    // cabinet moves against another)
    // (turned, a cabinet needs more room across: the step the widest of them needs at its pan)
    pitchAll = () =>
      all ? Math.max(...cabs().map((d) => 2 * copyHalf(d, +(placesOf(d, true)[0] || {}).pan || 0))) : 0,
    // (a new copy, not yet added: where it would go, beside the row, gap from the last one)
    pendAt = (d, gap) => {
      const P = placesOf(d, true),
        q0 = P[0] || {},
        right = Math.max(...P.map((q) => +q.z || 0));
      // the second copy: the first mirrored across the room's centre line, turned the other way (a stereo pair), when
      // it stands far enough off centre for the two to clear each other
      if (P.length === 1) {
        const off = +d.off || 0,
          at = off + (+q0.z || 0);
        if (Math.abs(at) >= copyHalf(d, +q0.pan || 0) + 1) {
          d.pendingPlace = {
            x: +q0.x || 0,
            y: +q0.y || 0,
            z: Math.round((-2 * off - (+q0.z || 0)) * 100) / 100,
            pan: -(+q0.pan || 0),
            gap,
            mirror: true,
          };
          return;
        }
      }
      d.pendingPlace = {
        x: +q0.x || 0,
        y: +q0.y || 0,
        z: right + (pitchAll() || copyPitch(d)) + gap,
        pan: +q0.pan || 0,
        gap,
        ...(all ? { pitch: pitchAll() } : {}),
      };
    };
  if (!all && root.querySelector('#cabTilt'))
    root.querySelector('#cabTilt').onchange = (e) => {
      const v = parseFloat(e.target.value);
      if (!isFinite(v) || Math.abs(v) > 180) return refreshSide();
      commit();
      const M = multiPicks();
      if (M) {
        multiPlace(M, 'tilt', v);
        return changed();
      }
      // (a copy picked on its own: its tilt alone; else the cabinet's, every copy's)
      const pk = pickedPlace(design);
      if (pk != null) ownPlaces(design)[pk].tilt = +v.toFixed(2);
      else {
        design.tilt = +v.toFixed(2);
        for (const q of ownPlaces(design)) if (q.tilt != null) q.tilt = design.tilt;
      }
      // (tilted, a corner that would go under the floor lifts the copy onto it)
      const P = ownPlaces(design);
      (pk != null ? [pk] : P.map((_, k) => k)).forEach((k) => {
        const lo = sysLowest([{ i: proj.active, place: k }]);
        if (lo < 0) P[k].y = Math.round(((+P[k].y || 0) - lo) * 100) / 100;
      });
      changed();
    };
  // a copy's label double-clicked: that value as Copy 1's, the copy it was made from (across and pan mirrored: the
  // copies stand side by side, turned toward each other)
  root.querySelectorAll('[data-plmatch]').forEach((el) => {
    el.ondblclick = (e) => {
      e.preventDefault();
      const pk = pickedPlace(design);
      if (!pk) return;
      commit();
      const P = ownPlaces(design),
        q = P[pk],
        s = P[0],
        k = el.dataset.plmatch;
      if (k === 'tilt') q.tilt = tiltOf(design, 0, true);
      else if (k === 'z' || k === 'pan') q[k] = -(+s[k] || 0);
      else q[k] = +s[k] || 0;
      done();
    };
  });
  // the cabinet's up, back and pan: every copy's
  root.querySelectorAll('[data-cab]').forEach((el) => {
    el.onchange = () => {
      const key = el.dataset.cab,
        v = key === 'pan' ? parseFloat(el.value) : parseL(el.value);
      if (!isFinite(v) || (key === 'pan' && Math.abs(v) > 180)) return refreshSide();
      commit();
      // (several picked: every one of them)
      const M = multiPicks();
      if (M) {
        multiPlace(M, key, v);
        return done();
      }
      const pk = pickedPlace(design);
      if (pk != null) {
        // (a copy picked on its own: only it moves; up from where it is now)
        const P = ownPlaces(design),
          q = P[pk],
          was = key === 'y' ? upOf(design, true) + (+q.y || 0) - (+P[0].y || 0) : +q[key] || 0;
        q[key] = Math.round(((+q[key] || 0) + v - was) * 100) / 100;
      } else if (key === 'y') {
        // (up: its bottom that far above the top of the cabinet below; every copy moved by the same)
        const dy = v - upOf(design, true);
        for (const q of ownPlaces(design)) q.y = Math.round(((+q.y || 0) + dy) * 100) / 100;
      } else {
        const gap = key === 'pan' ? copyGapOf(design) : null;
        for (const q of ownPlaces(design)) q[key] = Math.round(v * 100) / 100;
        if (gap != null) respace(design, gap); // (turned: moved apart so they don't overlap)
      }
      // (nothing under the floor: a copy that would go below it, tilted as it stands, stops on it)
      if (key === 'y' || key === 'pan') {
        const P = ownPlaces(design);
        (pk != null ? [pk] : P.map((_, k) => k)).forEach((k) => {
          const lo = sysLowest([{ i: proj.active, place: k }]);
          if (lo < 0) P[k].y = Math.round(((+P[k].y || 0) - lo) * 100) / 100;
        });
      }
      done();
    };
  });
  // Reset: every cabinet, every copy: the physics' result dropped, back where it was set, upright and straight on
  const rs = root.querySelector('[data-plreset]');
  if (rs)
    rs.onclick = () => {
      commit();
      physDrop(); // (a fall or a shake in progress: not written over the reset)
      proj.cabs.forEach((c, i) => {
        const d = i === proj.active ? design : c;
        if (!d) return;
        ownPlaces(d).forEach((q, k) => {
          delete q.sim;
          q.pan = 0;
          q.tilt = 0; // (0 of its own: not the cabinet's tilt, if that isn't 0)
          delete q.roll;
          if (physSettled) physSettled.delete(i + ':' + k);
        });
        d.tilt = 0; // (the whole cabinet: its own tilt too)
      });
      done();
    };
  // Set: every cabinet, every copy: where it was dragged or the physics moved it, made its starting place
  const st = root.querySelector('[data-plset]');
  if (st)
    st.onclick = () => {
      commit();
      physDrop(); // (a fall or a shake in progress: set where the last one left it)
      proj.cabs.forEach((c, i) => {
        const d = i === proj.active ? design : c;
        if (!d) return;
        ownPlaces(d).forEach((q, k) => {
          const sm = simOf(d, q);
          delete q.sim;
          if (!sm) return;
          for (const f of ['x', 'y', 'z', 'pan']) q[f] = +sm[f] || 0;
          if (sm.tilt != null) q.tilt = sm.tilt;
          if (sm.roll) q.roll = sm.roll;
          else delete q.roll;
          if (physSettled) physSettled.set(i + ':' + k, JSON.stringify(placesOf(d)[k]));
        });
      });
      done();
    };
  // how it is installed: stacked on the ground (the physics moves it) or flown (it hangs where it is put)
  const ins = root.querySelector('[data-install]');
  if (ins)
    ins.onchange = () => {
      commit();
      // (several picked: every one of them)
      for (const d of new Set([design, ...(multiPicks() || []).map((t) => t.d)]))
        if (ins.value === 'fly') d.install = 'fly';
        else delete d.install;
      done();
    };
  // the gap between the copies: laid out side by side again, that far apart
  const g = root.querySelector('[data-plgap]');
  if (g)
    g.onchange = () => {
      const v = parseL(g.value);
      if (!(v >= 0)) return refreshSide();
      commit();
      respace(design, v);
      done();
    };
  root.querySelectorAll('[data-plx]').forEach((b) => {
    b.onclick = () => {
      commit();
      const P = ownPlaces(design);
      if (P.length < 2) return;
      const gap = copyGapOf(design);
      P.splice(+b.dataset.plx, 1);
      delete design.selPlace;
      if (gap != null) respace(design, gap);
      done();
    };
  });
  // + Copy: a new copy beside the row, a wireframe until OK (in the System tab: one for every cabinet), as far
  // from the last as the copies are apart
  const add = root.querySelector('[data-pladd]');
  if (add)
    add.onclick = () => {
      for (const d of cabs()) pendAt(d, all ? 0 : copyGapOf(d) || 0);
      saveProject();
      refreshSide();
      draw();
    };
  const pg = root.querySelector('[data-pngap]');
  if (pg)
    pg.onchange = () => {
      const v = parseL(pg.value);
      if (!(v >= 0)) return refreshSide();
      for (const d of cabs()) if (d.pendingPlace) pendAt(d, v);
      refreshSide();
      draw();
    };
  // the new one's pan: the others turned the opposite way, so the two stay mirrored until OK
  const pp = root.querySelector('[data-pnpan]');
  if (pp)
    pp.onchange = () => {
      const v = parseFloat(pp.value);
      if (!isFinite(v) || Math.abs(v) > 180) return refreshSide();
      commit();
      // (System tab: every cabinet's stack turned the one way, the new stack the other)
      for (const d of cabs()) {
        const gap = copyGapOf(d);
        for (const q of ownPlaces(d)) q.pan = Math.round(-v * 100) / 100;
        if (gap != null) respace(d, gap);
      }
      // (the new one shown again: beside the row in the System tab, or mirrored across the room)
      for (const d of cabs()) if (d.pendingPlace && (all || d.pendingPlace.mirror)) pendAt(d, +d.pendingPlace.gap || 0);
      done();
    };
  const ok = root.querySelector('[data-plok]'),
    no = root.querySelector('[data-plcancel]');
  if (ok)
    ok.onclick = () => {
      commit();
      // (one more, all side by side and centred, the new gap apart)
      for (const d of cabs()) {
        if (!d.pendingPlace) continue;
        const gap = +d.pendingPlace.gap || 0,
          pitch = +d.pendingPlace.pitch || 0;
        const pend = d.pendingPlace;
        delete d.pendingPlace;
        if (pend.mirror) {
          // (the mirrored copy just where it was shown: the first one's height, depth and tilt, across and pan mirrored)
          const P = ownPlaces(d),
            q0 = P[0] || {},
            tilt = tiltOf(d, 0, true);
          P.push({
            x: pend.x,
            y: pend.y,
            z: pend.z,
            pan: pend.pan,
            ...(tilt ? { tilt } : {}),
            ...(q0.roll ? { roll: -q0.roll } : {}),
          });
        }
        // (the new one keeps the opposite pan it was shown with; it is the copy picked, on its own)
        else layoutCopies(d, copiesOf(d) + 1, gap, pitch, -(+(placesOf(d, true)[0] || {}).pan || 0));
        if (d === design) d.selPlace = d.places.length - 1;
      }
      done();
    };
  if (no)
    no.onclick = () => {
      for (const d of cabs()) delete d.pendingPlace;
      saveProject();
      refreshSide();
      draw();
    };
}
/** Cabinet width (the dimension into the screen) lives in the pinned top of the side panel, so it is always in reach. */
function widthBar() {
  const el = $('widthBar');
  if (!el) return;
  const wr = widthRange();
  el.title =
    'Inside width of the cabinet: how far the side view extends into the screen. Every air-path area (throat, mouth, ports) and every chamber volume is the side-view size × this width. The driver sets the limits: its frame + 1" up to 2 × its frame. A new design starts one driver size up (a 12" gets 15").';
  el.hidden = true;
  el.innerHTML = '';
  return; // the width lives in the Position tab now
  el.innerHTML =
    sliderRow(
      'dsWs',
      cabName() ? `<span class="cabtag">${esc(cabName())}</span> width` : 'Cabinet width',
      design.W,
      wr.min,
      wr.max,
      snapMode().step,
    ) + '<div class="wnote" id="wNote"></div>';
  bindSlider(
    'dsWs',
    (v) => {
      ghostSnap();
      const r = widthRange();
      design.W = Math.min(r.max, Math.max(r.min, v));
    },
    false,
    el,
  );
  widthNote();
}
/** Which of the app's two modes it is in: 'cabinet' (one cabinet) or 'system' (the cabinets together, with the mic
 *  and the room). Picked with the mode switch (UI.mode; a saved 'room', the old third mode, is System); until then
 *  worked out from the project: the room mic on, or several cabinets, is System. */
function appMode() {
  if (UI.mode === 'cabinet' || UI.mode === 'system' || UI.mode === 'room')
    return UI.mode === 'cabinet' ? 'cabinet' : 'system'; // picked
  if (typeof micOn === 'function' && micOn()) return 'system';
  return proj.cabs.length > 1 ? 'system' : 'cabinet';
}
/** the Position tab: for the cabinet on screen, its copies, tilt, pan, off centre and width; for a selected panel,
 *  its surface, spot, width and copies */
function posBarHtml() {
  const U = USUF[unit()].trim(),
    q = panSel(),
    cap = (t) => t[0].toUpperCase() + t.slice(1);
  if (q) {
    const S = SURF[q.surf] || SURF.back,
      K = KIND(q),
      fl = !!K.floor,
      n = Math.max(1, Math.round(q.copies || 1));
    const f = (k, v, w = 4.6, len = true) =>
      `<input class="num" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} data-pp="${k}" value="${v}" style="width:${w}em">`;
    const off = q.surf === 'floor' ? 'floor' : q.surf === 'ceil' ? 'ceiling' : 'wall';
    return `<div class="tunebar posbar" data-bar="pos"><span class="tunettl">Position</span>
        <div class="possec"><div class="poshead">${esc(q.name || K.label)}</div>
        <div class="posrow"><span>Goes on</span><select data-pp="surf" aria-label="Surface">${Object.entries(SURF)
          .filter(([k]) => !fl || /^(back|left|right)$/.test(k))
          .map(([k, v]) => `<option value="${k}" ${k === q.surf ? 'selected' : ''}>${v[0]}</option>`)
          .join('')}</select>
          <span>${cap(S[1])}</span>${f('u', toU(q.u))}<span class="u">${U}</span>
          ${fl ? '<span class="note">standing on the floor</span>' : `<span>${S[2]}</span>${f('v', toU(q.v))}<span class="u">${U}</span>`}</div>
        <div class="posrow" title="How far it stands off the ${off}${kindOf(q) === 'fiber' ? ': an air space behind the fiberglass, which makes it absorb lower' : ''}${fl ? '. More than 3" and it stands free: it only blocks what passes through it' : ''}"><span>Air gap (off the ${off})</span>${f('gap', toU(q.gap || 0))}<span class="u">${U}</span></div>
        <div class="posrow"><span>Width</span>${f('w', toU(q.w))}<span class="u">${U}</span>
          <span>Copies</span>${f('copies', n, 3.2, false)}<span>side by side, gap</span>${f('copyGap', toU(q.copyGap || 0))}<span class="u">${U}</span>
          ${n > 1 ? `<span class="note">copies go ${q.surf === 'left' || q.surf === 'right' ? 'out from the back wall' : 'toward the right-hand wall'}</span>` : ''}</div>
        ${kindOf(q) === 'fiber' ? `<div class="posrow" title="Tilt about the panel's width, through its centre, for every copy (applied before each copy's pan): + leans the top out from the wall; on the floor it raises the edge farther from the back wall, on the ceiling it lowers it. A tilted panel stands at an angle: it soaks what passes through it instead of lying flat as a layer."><span>Tilt</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-pp="tilt" value="${+(q.tilt || 0)}" style="width:3.6em"><span class="u">°</span></div>` : ''}
        ${kindOf(q) === 'couch' ? `<div class="posrow" title="Turn the whole couch about the vertical through its own centre: + swings it toward the right-hand wall as you face the speakers from the mic. It is nudged back into the room if it would go through the wall. A turned couch stands free: it soaks and blocks what passes through it, not as a layer on the wall or floor."><span>Rotation</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-pp="crot" value="${+(q.crot || 0)}" style="width:4em"><span class="u">°</span>${q.crot ? '<span class="note">stands free: absorbs and blocks what passes through it</span>' : ''}</div>` : ''}
        ${
          kindOf(q) === 'couch'
            ? ''
            : `<div class="posrow" title="Turn about the vertical axis through each copy's own centre: + swings its face toward the right-hand wall as you face the speakers from the mic. A turned copy stands off the surface at an angle: it soaks what passes through it (on the way to the wall and back) instead of lying flat as a layer.">
          ${Array.from({ length: n }, (_, k) => `<span>${k ? '' : 'Pan'}${n > 1 ? ' ' + (k + 1) : ''}</span><input class="num" type="text" inputmode="decimal" data-deg="1" data-ppan="${k}" value="${+((q.pans || [])[k] || 0)}" style="width:3.6em"><span class="u">°</span>`).join('')}
          ${(q.pans || []).some((p) => p) || q.tilt ? `<span class="note">a turned or tilted copy counts as an absorber in the way, not a layer on the ${off}</span>` : ''}</div>`
        }</div></div>`;
  }
  if (appMode() === 'cabinet') return ''; // a single cabinet: nothing to place (its width is typed in the status line)
  const Wr = room ? room.Wr : (proj.mic && proj.mic.roomW) || 4876.8,
    [lo, hi] = cabZRange(design, Wr);
  return `<div class="tunebar posbar" data-bar="pos"><span class="tunettl">Position</span>
      <div class="possec"><div class="poshead">${cabName() ? `<span class="cabtag">${esc(cabName())}</span>` : 'This cabinet'}</div>${
        appMode() === 'cabinet'
          ? '' // copies, tilt, pan and the spot across the room belong to a system or a room
          : `${copyRowHtml()}
      <div class="roomsl">${sliderRow('posOff', 'Off centre', cabZ(design) - offBase(design), Math.ceil(lo - offBase(design)), Math.floor(hi - offBase(design)), snapMode().step)}</div><div class="note" id="posNote"></div>`
      }</div></div>`; // (the width: the W slider under the Front and Top views)
}
function bindPosBar() {
  const q = panSel();
  if (q) {
    document.querySelectorAll('#sideScroll [data-ppan]').forEach((el) => {
      el.onchange = () => {
        // each copy's own pan
        const v = parseFloat(el.value),
          k = +el.dataset.ppan;
        if (!isFinite(v) || Math.abs(v) > 180) {
          el.value = +((q.pans || [])[k] || 0);
          return;
        }
        const n = Math.max(1, Math.round(q.copies || 1));
        q.pans = Array.from({ length: n }, (_, j) => +((q.pans || [])[j] || 0));
        q.pans[k] = +v.toFixed(2);
        panelsChanged();
        refreshLegend();
      };
    });
    document.querySelectorAll('#sideScroll [data-pp]').forEach((el) => {
      el.onchange = () => {
        const k = el.dataset.pp;
        if (k === 'surf') {
          q.surf = el.value;
          Object.assign(q, panelSpot(q.surf, q.w, q.h, !!KIND(q).floor));
          if (KIND(q).floor) q.v = q.h / 2;
        } else if (k === 'crot') {
          const v = parseFloat(el.value);
          if (!isFinite(v) || v < -180 || v > 180) {
            flash('Rotation: −180° to +180°.');
            el.value = +(q.crot || 0);
            return;
          }
          q.crot = +v.toFixed(2) || undefined;
        } else if (k === 'tilt') {
          const v = parseFloat(el.value);
          if (!isFinite(v) || Math.abs(v) > 90) {
            el.value = +(q.tilt || 0);
            return;
          }
          q.tilt = +v.toFixed(2) || undefined;
        } else if (k === 'copies') {
          const v = Math.round(parseFloat(el.value));
          if (!(v >= 1 && v <= 24)) {
            el.value = q.copies || 1;
            return;
          }
          q.copies = v;
        } else {
          const v = parseL(el.value);
          if (!isFinite(v)) {
            el.value = toU(q[k] || 0);
            return;
          }
          if (k === 'w') {
            const err = kindErr({ ...q, w: v });
            if (err) {
              flash(err);
              el.value = toU(q.w);
              return;
            }
          }
          if ((k === 'copyGap' || k === 'gap') && v < 0) {
            el.value = toU(q[k] || 0);
            return;
          }
          q[k] = v;
        }
        panelsChanged();
        refreshLegend();
      };
    });
    return;
  }
  bindCopyRow();
  bindPosOff();
}
/** a selected treatment's own properties (no DSP: it has no driver) */
function panelPropsHtml() {
  const q = panSel(),
    k = kindOf(q),
    K = KINDS[k],
    U = USUF[unit()].trim(),
    dU = imperial() ? 'lb/ft³' : 'kg/m³',
    dv = (kg) => +(imperial() ? kg / LBFT3 : kg).toFixed(imperial() ? 2 : 1);
  const f = (key, v, len = true) =>
    `<input class="num" type="text" inputmode="decimal" ${len ? 'data-len="1"' : ''} data-pq="${key}" value="${v}" style="width:5em">`;
  return `<div class="tunebar posbar panprops" data-bar="panel"><span class="tunettl">${K.label}</span>
      <div class="possec"><div class="posrow">
        <span>Name</span><input type="text" data-pq="name" value="${esc(q.name || '')}" style="width:9em">
        <span>Type</span><select data-pq="kind">${kindOpts(k)}</select>
        <button data-pq="del">Remove</button></div>
      <div class="posrow"><span>${K.hLabel || 'Height'}</span>${f('h', toU(q.h))}<span class="u">${U}</span>
        <span>${K.dLabel || 'Thickness'}</span>${f('d', toU(q.d))}<span class="u">${U}</span>
        ${k === 'couch' ? `<span>Seat height</span>${f('seat', toU(q.seat || COUCH_SEAT))}<span class="u">${U}</span>` : ''}
        ${k === 'shelf' ? `<span>Fullness</span>${f('full', Math.round((q.full != null ? q.full : 0.9) * 100), false)}<span class="u">%</span>` : k === 'fiber' ? `<span>Density</span>${f('dens', dv(q.dens || 48), false)}<span class="u">${dU}</span>` : ''}</div>
      <div class="note">${KIND_TXT[k]}${K.floor ? ` ${K.hLabel || 'Height'} ${K.lim.h[0]}–${K.lim.h[1]}", depth ${K.lim.d[0]}–${K.lim.d[1]}".` : ''}${room ? '' : ' Turn on the room surfaces in the Mic bar for it to count.'}</div></div></div>`;
}
function bindPanelProps() {
  const q = panSel();
  if (!q) return;
  document.querySelectorAll('#sideScroll [data-pq]').forEach((el) => {
    const key = el.dataset.pq;
    if (key === 'del') {
      el.onclick = async () => {
        const i = activePan;
        if (!(await askOk(`Remove “${q.name || 'this one'}”?`))) return;
        proj.mic.panels.splice(i, 1);
        activePan = null;
        panelsChanged();
        refreshLegend();
      };
      return;
    }
    el.onchange = () => {
      if (key === 'name') q.name = el.value.trim() || undefined;
      else if (key === 'kind') applyKind(q, el.value);
      else {
        const n = { ...q };
        if (key === 'full') n.full = parseFloat(el.value) / 100;
        else if (key === 'dens') {
          let v = parseFloat(el.value);
          if (imperial()) v *= LBFT3;
          n.dens = +v.toFixed(2);
        } else {
          n[key] = parseL(el.value);
          if (KIND(q).floor && key === 'h') n.v = n[key] / 2;
        }
        const err = kindErr(n);
        if (err) {
          flash(err);
          return refreshLegend();
        }
        Object.assign(q, n);
      }
      panelsChanged();
      refreshLegend();
    };
  });
}
/** where Off centre counts from: the middle of the room */
function offBase(d) {
  return 0; // (the room's middle, for every cabinet: a stack centred in the room reads 0 all the way up)
}
/** off centre: this cabinet's own spot across the room. Re-solves the mic only (no undo step), like the room sliders */
function bindPosOff() {
  const r = $('posOff'),
    t = $('posOff_t');
  if (!r) return;
  if (t) t.dataset.step = unit() === 'in' ? 1 : unit() === 'cm' ? 2.5 : 25; // (dragged: an inch at a time)
  const base = offBase(design),
    setv = (v) => {
      const nv = Math.round((v + base) * 100) / 100,
        dv = nv - (+design.off || 0);
      // (several picked: the others moved across by as much)
      for (const d of new Set((multiPicks() || []).map((t) => t.d)))
        if (d !== design) d.off = Math.round(((+d.off || 0) + dv) * 100) / 100;
      design.off = nv;
      roomUpdate();
      posNote();
    };
  r.onpointerdown = () => {
    commit(); // (an undo step for the move)
    roomHold = true;
  };
  r.onkeydown = () => {
    if (!roomHold) commit();
    roomHold = true;
  };
  r.oninput = () => {
    setv(+r.value);
    if (t) t.value = toU(+r.value);
    micLive();
  };
  r.onchange = () => {
    roomHold = false;
    simulate();
    saveProject();
  };
  if (t)
    t.onchange = () => {
      const v = parseL(t.value);
      if (isFinite(v)) {
        commit();
        setv(v);
        r.value = v;
      }
      simulate();
      saveProject();
      draw();
    };
  posNote();
}
function posNote() {
  const el = $('posNote');
  if (!el) return;
  const z = cabZ(design),
    sides = room && room.sides;
  el.innerHTML = `${Math.abs(z) < 1 ? 'Centred' : sides ? `${fmtL(room.Wr / 2 - z)} to the right wall, ${fmtL(room.Wr / 2 + z)} to the left` : `${fmtL(Math.abs(z))} ${z > 0 ? 'right' : 'left'} of centre`}.`;
}
/** the line under the width slider: what the width is doing to the air path, and how far the response has moved */
function widthNote() {
  const el = $('wNote');
  if (!el) return;
  const wr = widthRange(),
    u = snapMode().unit,
    bits = [];
  if (design.W < wr.min)
    bits.push(
      `<span class="warn">Narrower than the driver + 1" (${toU(wr.min)} ${u}); moving the slider brings it into range.</span>`,
    );
  else if (design.W > wr.max)
    bits.push(
      `<span class="warn">Wider than 2 × the driver (${toU(wr.max)} ${u}); moving the slider brings it into range.</span>`,
    );
  const P = A && A.paths && A.paths[0],
    e = P && P.ends,
    cm2 = (v) => (v * 1e4).toFixed(0);
  if (e)
    bits.push(
      `${e[0].kind === 'open' ? 'Mouth' : e[0].kind === 'chamber' && e[0].endCorr ? 'Port' : 'Throat'} <b>${cm2(e[0].S)}</b> → ${e[1].kind === 'open' ? 'mouth' : 'end'} <b>${cm2(e[1].S)} cm²</b>`,
    );
  const ch = ((A && A.regions) || []).filter((r) => r && r.kind === 'chamber' && !r.unused);
  if (ch.length) bits.push(`chamber${ch.length > 1 ? 's' : ''} <b>${ch.map((r) => fmtV(r.Vnet)).join(' + ')}</b>`);
  bits.push(`outside ${toU(design.W + 2 * design.t)} ${u}`);
  const gd = ghostDelta();
  if (gd)
    bits.push(
      `<span class="wdelta">vs ${fmtL(gd.W)}: ${Math.abs(gd.d) < 0.05 ? 'no change' : `up to ${gd.d > 0 ? '+' : '−'}${Math.abs(gd.d).toFixed(1)} dB (at ${gd.f.toFixed(0)} Hz)`}</span>`,
    );
  else bits.push(`range ${toU(wr.min)}–${toU(wr.max)} ${u}`);
  el.innerHTML = bits.join(' · ');
}
var sideRefreshes = 0; // (how many times the side panel has been redrawn: changed() skips its own if the solve just did)
function refreshSide() {
  if (VIEW) return void (VIEW.want.side = true);
  keepSideScroll(); // (the side panel stays where it was scrolled to through the rebuild)
  sideRefreshes++;
  drawChart();
  refreshLegend();
  stats();
  if (sliding) {
    widthNote();
    return;
  }
  const a = document.activeElement,
    fid = a && a.type === 'range' ? a.id : '';
  widthBar();
  inspector();
  restoreSideScroll();
  if (fid) {
    const e = $(fid);
    if (e && e !== document.activeElement) e.focus({ preventScroll: true });
  } // the rebuild replaces the sliders: keep the keyboard on the one in use
}
/** The properties under the graph, each shown or hidden in the View menu (Parameters panel): the selected object's,
 *  the cabinet's, and the system's (its place in the stack: System mode only) */
function inspector() {
  scheduleProps(); // (the Properties editor sorts these into its tabs)
  const objOn = UI.showObj !== false,
    cabOn = UI.showCab !== false;
  for (const [ids, on] of [
    [['objHead', 'insp'], objOn],
    [['cabHead', 'stats', 'cabInsp'], cabOn],
  ])
    for (const id of ids) if ($(id)) $(id).hidden = !on;
  if (cabOn) cabinetInsp();
  systemInsp();
  if (objOn) objectInsp();
}
function systemInsp() {
  const el = $('sysInsp'),
    head = $('sysHead'),
    on = UI.showSys !== false && appMode() !== 'cabinet' && !panSel() && !npcSel();
  head.hidden = el.hidden = !on;
  if (!on) return void (el.innerHTML = '');
  el.innerHTML = allPosHtml();
  bindAllPos();
}
/** the System tab: for every cabinet in the workspace at once: + Copy (a copy of each, a wireframe until OK) and the
 *  spot across the room (each cabinet's own copies and tilt under Cabinet -> System) */
function allPosHtml() {
  const Wr = room ? room.Wr : (proj.mic && proj.mic.roomW) || 4876.8,
    [lo, hi] = cabZRange(design, Wr);
  return `<div class="tunebar posbar" data-bar="pos"><span class="tunettl">Position</span>
      <div class="possec"><div class="poshead">All cabinets</div>${copyRowHtml(design, true)}
      <div class="roomsl">${sliderRow('sysOff', 'Off centre', cabZ(design), Math.ceil(lo), Math.floor(hi), snapMode().step)}</div></div></div>`;
}
function bindAllPos() {
  bindCopyRow($('sysInsp'), true);
  const all = (fn) => {
    commit();
    fn(design);
    proj.cabs.forEach((d, i) => {
      if (i !== proj.active && d) fn(d);
    });
    changed();
  };
  const r = $('sysOff'),
    t = $('sysOff_t');
  if (t) t.dataset.step = unit() === 'in' ? 1 : unit() === 'cm' ? 2.5 : 25; // (dragged: an inch at a time)
  const set = (v) => {
    if (!isFinite(v)) return;
    all((d) => (d.off = v));
    roomUpdate();
  };
  if (r) r.onchange = () => set(+r.value);
  if (t) t.onchange = () => set(parseL(t.value));
}
function objectInsp() {
  const el = $('insp');
  let h = '';
  const one = sel.length === 1 ? sel[0] : null;
  if (one && one.t === 'panel') {
    const p = design.panels.find((q) => q.id === one.id);
    if (!p && one.id < 0) {
      // a flat view's side panel: its angles, seen from above and from the front
      const k = one.id === -2 ? 1 : 0,
        g = (design.taper && design.taper.s && design.taper.s[k]) || [0, 0],
        deg = (v) => (Math.atan(v || 0) * 180) / Math.PI;
      el.innerHTML = `<h3>Side ${k + 1}</h3>
        ${sliderRow('slSx', 'Angle, top', deg(g[0]), -45, 45, 0.5, true)}
        ${sliderRow('slSy', 'Angle, front', deg(g[1]), -45, 45, 0.5, true)}
        ${paintRow('sdPaint', (design.sidePaint || [])[k])}`;
      bindPaint('sdPaint', (c) => {
        const sp = (design.sidePaint || [0, 0]).slice(0, 2);
        sp[k] = c || 0;
        if (sp[0] || sp[1]) design.sidePaint = sp;
        else delete design.sidePaint;
      });
      bindSlider('slSx', (v) => setSideSlope(k, 'x', Math.tan((v * Math.PI) / 180)), true);
      bindSlider('slSy', (v) => setSideSlope(k, 'y', Math.tan((v * Math.PI) / 180)), true);
      return;
    }
    if (!p) {
      sel = [];
      return inspector();
    }
    const names = partNames(),
      pi = partInfo(p.id);
    const L = hyp(p.x2 - p.x1, p.y2 - p.y1),
      ang = (Math.atan2(p.y2 - p.y1, p.x2 - p.x1) * 180) / Math.PI,
      tNow = p.t || design.t;
    const mx = (p.x1 + p.x2) / 2,
      my = (p.y1 + p.y2) / 2,
      span = Math.max(600, L);
    h += `<h3>${esc(names.get(p.id))} <span class="pill">${fmtL(L)} × ${fmtL(zRange(p)[1] - zRange(p)[0])} × ${fmtL(p.t || design.t, isIn() ? 3 : 1)}</span></h3>
        <div class="grid2">
          <label>Name <input type="text" id="pName" value="${esc(p.name || '')}" placeholder="${esc(names.get(p.id))}"></label>
          <label title="An acoustically transparent wall closes the outline but sound passes straight through it: a speaker grille, or the fabric face of an acoustic panel">Material <select id="pFab"><option value="wood" ${p.fabric ? '' : 'selected'}>Board (solid)</option><option value="fabric" ${p.fabric ? 'selected' : ''}>Acoustically transparent (grille / fabric)</option></select></label>
          <label>Role <select id="pRole"><option value="">Auto (${esc(pi ? pi.auto : '—')})</option>${HG.ROLES.map((r) => `<option value="${r}">${cap(r)}</option>`).join('')}</select></label>
        </div>
        ${pi ? `<div class="note pval">${p.role ? 'Deduced' : 'Auto'}: <b>${esc(cap(pi.auto))}</b>, because ${esc(pi.why || 'nothing else matched')}.</div>` : ''}
        ${sliderRow('slLen', 'Length', L, gridStep(), Math.max(L * 2, L + 600), gridStep())}
        <div class="grid2"><label title="Which part of the board stays put when its length or angle changes">Resize from <select id="growFrom"><option value="start">Start end</option><option value="center">Middle</option><option value="end">Far end</option></select></label></div>
        ${sliderRow('slAng', 'Angle', ang, -180, 180, 0.5, true)}
        ${sliderRow('slTw', 'Tilt', (Math.atan(p.tw || 0) * 180) / Math.PI, -45, 45, 0.5, true)}
        ${sliderRow('slMx', 'Move left / right', mx, mx - span, mx + span, gridStep())}
        ${sliderRow('slMy', 'Move down / up', my, my - span, my + span, gridStep())}
        ${tSlider('pTs', tNow)}
        ${p.fabric ? '' : paintRow('pPaint', p.paint)}`;
    el.innerHTML = h;
    if ($('pPaint')) bindPaint('pPaint', (c) => (c ? (p.paint = c) : delete p.paint));
    $('pRole').value = p.role || '';
    $('growFrom').value = design.growFrom || 'start';
    $('pRole').onchange = (e) => {
      commit();
      p.role = e.target.value || undefined;
      changed();
    };
    if ($('pFab'))
      $('pFab').onchange = (e) => {
        commit();
        p.fabric = e.target.value === 'fabric' || undefined;
        changed();
      };
    $('pName').onchange = (e) => {
      commit();
      p.name = e.target.value.trim() || undefined;
      changed();
    };
    $('growFrom').onchange = (e) => {
      design.growFrom = e.target.value;
    };
    bindSlider('slLen', (v) => setPanelLength(p, v));
    bindSlider('slAng', (v) => setPanelAngle(p, v), true);
    // (turned across the width, about its line through the middle)
    bindSlider(
      'slTw',
      (v) => {
        const tw = Math.tan((v * Math.PI) / 180);
        if (Math.abs(tw) < 1e-4) delete p.tw;
        else p.tw = tw;
      },
      true,
    );
    bindSlider('slMx', (v) => {
      const d = v - (p.x1 + p.x2) / 2;
      p.x1 = r2(p.x1 + d);
      p.x2 = r2(p.x2 + d);
    });
    bindSlider('slMy', (v) => {
      const d = v - (p.y1 + p.y2) / 2;
      p.y1 = r2(p.y1 + d);
      p.y2 = r2(p.y2 + d);
    });
    bindT('pTs', (v) => (p.t = v));
    return;
  }
  if (one && one.t === 'hole') {
    // a weight-saving hole: its width (across the cabinet), height (along its board) and corners' rounding
    const h = (design.holes || []).find((q) => q.id === one.id),
      sl = h && h.sid != null && (design.slats || []).find((q) => q.id === h.sid),
      p = h && (sl ? { slat: sl, ...sl } : holeBoard(h)),
      kW = sl ? 0 : 1; // (its width: across the cabinet on a board; on a slat, seen from the side, along the depth)
    if (!h || !p) {
      sel = [];
      return inspector();
    }
    const S = h.pts.map((q) => q[1 - kW]),
      Z = h.pts.map((q) => q[kW]),
      w = Math.max(...Z) - Math.min(...Z),
      hh = Math.max(...S) - Math.min(...S),
      b = holeBounds(p),
      a = HG.holeArea(h);
    // (each corner's rounding: h.rc, numbered as the drawing numbers its corners; Corners sets all four)
    const rc = h.pts.map((_, i) => (h.rc && h.rc[i] != null ? h.rc[i] : h.r || 0)),
      rMax = Math.max(1, Math.min(w, hh) / 2);
    el.innerHTML = `<h3>Hole <span class="pill">${fmtL(w)} × ${fmtL(hh)} · ${(a.A / 100).toFixed(0)} cm²</span></h3>
      ${sliderRow('hoW', 'Width', w, 1, Math.max(w, kW ? b.z1 - b.z0 : b.s1 - b.s0), gridStep())}
      ${sliderRow('hoH', 'Height', hh, 1, Math.max(hh, kW ? b.s1 - b.s0 : b.z1 - b.z0), gridStep())}
      ${sliderRow('hoR', 'Corners', Math.max(...rc), 0, rMax, 0.5)}
      ${rc.map((r, i) => sliderRow('hoR' + i, String(i + 1), r, 0, rMax, 0.5)).join('')}`;
    // (a size: the corners spread from the middle, kept inside the board's margin)
    const size = (k, v) => {
      const lo = k ? b.z0 : b.s0,
        hi = k ? b.z1 : b.s1,
        V = h.pts.map((q) => q[k]),
        c = clamp((Math.min(...V) + Math.max(...V)) / 2, lo + v / 2, hi - v / 2),
        old = Math.max(...V) - Math.min(...V) || 1,
        c0 = (Math.min(...V) + Math.max(...V)) / 2;
      h.pts = h.pts.map((q) => {
        const n = [...q];
        n[k] = r1(clamp(c + ((q[k] - c0) * v) / old, lo, hi));
        return n;
      });
    };
    bindSlider('hoW', (v) => size(kW, Math.max(1, v)));
    bindSlider('hoH', (v) => size(1 - kW, Math.max(1, v)));
    bindSlider('hoR', (v) => {
      h.r = Math.max(0, v);
      delete h.rc;
    });
    rc.forEach((_, i) =>
      bindSlider('hoR' + i, (v) => {
        h.rc = h.pts.map((__, j) => (h.rc && h.rc[j] != null ? h.rc[j] : h.r || 0));
        h.rc[i] = Math.max(0, v);
      }),
    );
    return;
  }
  if (one && one.t === 'slat') {
    // a slat (parallel to the side panels): where it stands across the width, its thickness and its box from the side
    const s = (design.slats || []).find((q) => q.id === one.id);
    if (!s) {
      sel = [];
      return inspector();
    }
    const cb = cabBounds() || { x0: 0, x1: 1000, y0: 0, y1: 1000 };
    el.innerHTML = `<h3>Slat <span class="pill">${fmtL(s.x1 - s.x0)} × ${fmtL(s.y1 - s.y0)} × ${fmtL(s.t || design.t, isIn() ? 3 : 1)}</span></h3>
      ${sliderRow('slZ', 'Across', s.z, 0, design.W, gridStep())}
      ${tSlider('slT', s.t || design.t)}
      ${sliderRow('slX0', 'Front', s.x0, cb.x0, cb.x1, gridStep())}
      ${sliderRow('slX1', 'Back', s.x1, cb.x0, cb.x1, gridStep())}
      ${sliderRow('slY0', 'Bottom', s.y0, cb.y0, cb.y1, gridStep())}
      ${sliderRow('slY1', 'Top', s.y1, cb.y0, cb.y1, gridStep())}
      ${paintRow('stPaint', s.paint)}`;
    bindPaint('stPaint', (c) => (c ? (s.paint = c) : delete s.paint));
    bindSlider('slZ', (v) => (s.z = r1(clamp(v, 0, design.W))));
    bindT('slT', (v) => (s.t = v));
    // (a shaped one's corners on that edge go with it)
    bindSlider('slX0', (v) => slatEdge(s, 'x0', r1(Math.min(v, s.x1 - 1))));
    bindSlider('slX1', (v) => slatEdge(s, 'x1', r1(Math.max(v, s.x0 + 1))));
    bindSlider('slY0', (v) => slatEdge(s, 'y0', r1(Math.min(v, s.y1 - 1))));
    bindSlider('slY1', (v) => slatEdge(s, 'y1', r1(Math.max(v, s.y0 + 1))));
    return;
  }
  if (one && one.t === 'arc') {
    const g = (design.arcs || []).find((q) => q.id === one.id);
    if (!g) {
      sel = [];
      return inspector();
    }
    const G = arcGeom(g),
      deg = (Math.abs(G.sweep) * 180) / Math.PI,
      chord = hyp(g.b.x - g.a.x, g.b.y - g.a.y),
      tt = g.t || design.t;
    const n = (design.arcs || []).indexOf(g) + 1,
      plies = Math.ceil(tt / 3);
    h += `<h3>Curved board ${n} <span class="pill">${G.c ? 'R ' + fmtL(G.c.r) + ' · ' + deg.toFixed(0) + '°' : 'straight'}</span></h3>
        <div class="note">Centre-line length <b>${fmtL(G.len)}</b> (the ply's bent length), chord ${fmtL(chord)}, ${fmtL(tt, isIn() ? 3 : 1)} thick × ${fmtL(design.W)} wide.
          Make it from ${plies} × 3 mm bending ply glued over formers, or ${Math.max(2, Math.round(G.len / 150))} or more 18 mm formers cut to the curve across the width.</div>
        ${G.c ? sliderRow('slArcR', 'Radius', G.c.r, Math.max(chord / 2 + 1, 10), Math.max(chord * 3, G.c.r * 2), gridStep()) : ''}
        <div class="grid2"><label>Thickness (blank = ${fmtL(design.t, isIn() ? 3 : 1)}) ${numIn('arcT', g.t ? toU(g.t) : '')}</label>
          <label>Role <select id="arcRole"><option value="">Auto</option>${HG.ROLES.map((r) => `<option value="${r}">${cap(r)}</option>`).join('')}</select></label></div>
        ${paintRow('arcPaint', g.paint)}
        <div class="row"><button id="arcFlip">Bend the other way</button><button id="arcStraight">Make it straight</button></div>
        <div class="note">Drag the square end handles to move its ends, the round handle to bend it, or the board itself to move it. It's simulated as ${Math.max(1, arcPts(g).length - 1)} short straight pieces.</div>`;
    el.innerHTML = h;
    bindPaint('arcPaint', (c) => (c ? (g.paint = c) : delete g.paint));
    $('arcRole').value = g.role || '';
    $('arcRole').onchange = (e) => {
      commit();
      g.role = e.target.value || undefined;
      changed();
    };
    $('arcT').onchange = (e) => {
      commit();
      const v = e.target.value.trim();
      g.t = v ? parseL(v) : undefined;
      changed();
    };
    const setR = (r) => {
      // keep the ends, put the bend point on the same side at the new radius
      const cx = (g.a.x + g.b.x) / 2,
        cy = (g.a.y + g.b.y) / 2,
        half = hyp(g.b.x - g.a.x, g.b.y - g.a.y) / 2;
      r = Math.max(r, half + 0.5);
      const mm = arcMid(g),
        ux = -(g.b.y - g.a.y) / (2 * half),
        uy = (g.b.x - g.a.x) / (2 * half),
        side = Math.sign((mm.x - cx) * ux + (mm.y - cy) * uy) || 1;
      const big = Math.abs(arcGeom(g).sweep) > Math.PI,
        sag = big ? r + Math.sqrt(r * r - half * half) : r - Math.sqrt(r * r - half * half);
      g.m = { x: rr2(cx + ux * side * sag), y: rr2(cy + uy * side * sag) };
    };
    if (G.c) bindSlider('slArcR', setR);
    $('arcFlip').onclick = () => {
      commit();
      const cx = (g.a.x + g.b.x) / 2,
        cy = (g.a.y + g.b.y) / 2,
        mm = arcMid(g);
      g.m = { x: rr2(2 * cx - mm.x), y: rr2(2 * cy - mm.y) };
      changed();
    };
    $('arcStraight').onclick = () => {
      commit();
      design.panels.push({
        id: nid(),
        x1: g.a.x,
        y1: g.a.y,
        x2: g.b.x,
        y2: g.b.y,
        t: g.t,
        ...(g.paint ? { paint: g.paint } : {}),
      });
      design.arcs = design.arcs.filter((q) => q.id !== g.id);
      sel = [];
      changed();
    };
    return;
  }
  if (one && one.t === 'path') {
    const p = design.paths.find((q) => q.id === one.id);
    if (!p) {
      sel = [];
      return inspector();
    }
    const P = A && A.paths && A.paths.find((q) => q.src.id === p.id);
    const ends = P && P.ends ? P.ends : [];
    const endTxt = (e) =>
      !e
        ? '—'
        : e.kind === 'open'
          ? '<span class="pill air">radiates (mouth)</span>'
          : e.kind === 'closed'
            ? '<span class="pill">closed</span>'
            : e.kind === 'chamber'
              ? `<span class="pill ch">into chamber${e.endCorr ? ' + end correction' : ''}</span>`
              : `<span class="pill path">joins path ${nameOf(e.path)}</span>`;
    h += `<h3>Air path ${esc(p.name)} <span class="pill path">${P ? fmtL(P.m.L) : ''}</span></h3>
        <div class="note">Start: ${endTxt(ends[0])} ${ends[0] ? (ends[0].S * 1e4).toFixed(0) + ' cm²' : ''}<br>End: ${endTxt(ends[1])} ${ends[1] ? (ends[1].S * 1e4).toFixed(0) + ' cm²' : ''}</div>
        <div class="grid2">
          <label>Name <input type="text" id="pathName" value="${esc(p.name)}"></label>
          <label>Wall-loss multiplier ${numIn('pathLoss', p.loss != null ? p.loss : 1)}</label>
          <label>Start end correction <select id="ecS"><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
          <label>End end correction <select id="ecE"><option value="auto">auto</option><option value="on">on</option><option value="off">off</option></select></label>
        </div>
        <div class="note">${p.auto ? '<b>Found automatically</b> from the boards; it re-routes whenever you move a board. Dragging one of its points makes it yours.' : '<b>Drawn by hand</b>; the program will not change it.'}</div>
        <div class="row">${p.auto ? '<button id="pathKeep">Keep this shape</button>' : design.autoPaths ? '<button id="pathAuto">Let the program route it</button>' : ''}</div>
        <div class="row"><button id="pathCenter">Centre in channel</button><button id="pathRev">Reverse direction</button></div>
        <div class="note">The cross-section is measured every 8 mm by casting rays from the centre-line to the nearest boards on each side, × the internal width (${fmtL(design.W)}). An end that sits in a narrow duct opening into a larger chamber gets Hornresp's inner end correction (auto). Loss multiplier only applies when wall losses are on.</div>`;
    el.innerHTML = h;
    $('ecS').value = p.ecStart || 'auto';
    $('ecE').value = p.ecEnd || 'auto';
    $('ecS').onchange = (e) => {
      commit();
      p.ecStart = e.target.value;
      changed();
    };
    $('ecE').onchange = (e) => {
      commit();
      p.ecEnd = e.target.value;
      changed();
    };
    $('pathName').onchange = (e) => {
      commit();
      p.name = e.target.value || p.name;
      changed();
    };
    $('pathLoss').onchange = (e) => {
      commit();
      p.loss = +e.target.value || 0;
      changed();
    };
    $('pathCenter').onclick = () => {
      commit();
      centerPath(p);
      changed();
    };
    $('pathRev').onclick = () => {
      commit();
      p.pts.reverse();
      changed();
    };
    if ($('pathKeep'))
      $('pathKeep').onclick = () => {
        commit();
        p.auto = false;
        changed();
      };
    if ($('pathAuto'))
      $('pathAuto').onclick = () => {
        commit();
        p.auto = true;
        changed();
      };
    return;
  }
  if (one && one.t === 'tube') {
    const tb = (design.tubes || []).find((q) => q.id === one.id);
    if (!tb) {
      sel = [];
      return inspector();
    }
    const ti = A && A.tubeInfo && A.tubeInfo.find((q) => q.tb.id === tb.id),
      reg = ti && ti.inner.kind === 'chamber' ? A.regions[ti.inner.label] : null,
      most = Math.max(1, Math.floor(design.W / ((tb.d || 100) + 2 * TUBE_WALL + 6)));
    h += `<h3>${esc(tubeName(tb))}</h3>
        ${pnlOpen('tube', 'Round port')}
        <div class="grid2">
          <label>Diameter ${numIn('tbD', toU(tb.d || 100), 'data-len="1"')}</label>
          <label>Length ${numIn('tbL', toU(tb.L || 0), 'data-len="1"')}</label>
          <label>Count ${numIn('tbN', tb.n || 1)}</label>
          <label>Flare out ${numIn('tbFo', toU(tubeFlare(tb, 'o').mm), 'data-len="1"')}</label>
          <label>Flare in ${numIn('tbFi', toU(tubeFlare(tb, 'i').mm), 'data-len="1"')}</label>
        </div>
        ${
          (tb.n || 1) > 1
            ? sliderRow(
                'tbGap',
                'Spacing',
                tubeAcross(tb)[1] - tubeAcross(tb)[0],
                tubeGapRange(tb).min,
                tubeGapRange(tb).max,
                snapStep(),
              )
            : ''
        }
        ${sliderRow('tbZo', 'Across', tb.zo || 0, -design.W / 2, design.W / 2, snapStep())}
        ${reg && reg.fb ? `<div class="note">fb ${reg.fb.toFixed(1)} Hz</div>` : ''}${PNL_END}`;
    el.innerHTML = h;
    // the tubes' spacing (centre to centre) and the row's place across the width (off the middle), kept inside
    if ($('tbGap'))
      bindSlider('tbGap', (v) => {
        const r = tubeGapRange(tb);
        tb.gap = clamp(v, r.min, r.max);
        const zo = tubeZClamp(tb, tb.zo || 0);
        if (zo) tb.zo = zo;
        else delete tb.zo;
      });
    bindSlider('tbZo', (v) => {
      const zo = tubeZClamp(tb, v);
      if (zo) tb.zo = zo;
      else delete tb.zo;
    });

    // (min: refused below it; floor: raised to it)
    const len = (id, key, min, floor = 0) =>
      ($(id).onchange = (e) => {
        const v = parseL(e.target.value);
        if (!(v >= min)) return void (e.target.value = toU(tb[key] || 0));
        commit();
        tb[key] = Math.max(v, floor);
        changed();
      });
    len('tbD', 'd', 10);
    len('tbL', 'L', 0, tubeBoardT(tb)); // (never shorter than the board is thick)
    $('tbN').onchange = (e) => {
      const n = Math.round(+e.target.value);
      if (!(n >= 1)) return void (e.target.value = tb.n || 1);
      if (n > most) flash(`${most} fit side by side across the ${fmtL(design.W)} inside width.`);
      commit();
      tb.n = Math.min(n, most);
      if (tb.gap) tb.gap = clamp(tb.gap, tubeGapRange(tb).min, tubeGapRange(tb).max); // (still fits)
      const zo = tubeZClamp(tb, tb.zo || 0);
      if (zo) tb.zo = zo;
      else delete tb.zo;
      changed();
    };
    for (const [id, end] of [
      ['tbFo', 'o'],
      ['tbFi', 'i'],
    ])
      $(id).onchange = (e) => {
        const v = parseL(e.target.value),
          f = tubeFlare(tb, end);
        if (!(v >= 0)) return void (e.target.value = toU(f.mm));
        commit();
        tb.flare = {
          ...(tb.flare || {}),
          [end]: { mm: Math.min(v, Math.max(tb.L || 0, tubeBoardT(tb)) / 2), shape: f.shape },
        };
        changed();
      };
    return;
  }
  if (one && one.t === 'driver') {
    const d = design.drivers.find((q) => q.id === one.id);
    if (!d) {
      sel = [];
      return inspector();
    }
    const s = specOf(d.key) || {};
    const ts = HC.driverToTS(hrOf(d.key) || { Sd: 855, Mmd: 200, Cms: 1e-4, Rms: 5, Re: 5, Bl: 20 });
    const cd = isCD(s),
      hn = hornFor(d);
    const fields = cd
      ? [
          ['Re', 'Ω'],
          ['Le', 'mH'],
          ['Bl', 'T·m'],
          ['Sd', 'cm²'],
          ['Mmd', 'g'],
          ['Cms', 'm/N'],
          ['Rms', 'N·s/m'],
          ['Vtc', 'cm³ front chamber'],
          ['Exit', 'mm'],
          ['ExitL', 'mm exit length'],
          ['Pe', 'W'],
          ['Z', 'Ω nominal'],
        ]
      : [
          ['Fs', 'Hz'],
          ['Vas', 'L'], // (Qts, worked out, is shown between these two)
          ['Qes', ''],
          ['Qms', ''],
          ['Re', 'Ω'],
          ['Le', 'mH'],
          ['Sd', 'cm²'],
          ['Mms', 'g'],
          ['Bl', 'T·m'],
          ['Xmax', 'mm'],
          ['Xlim', 'mm'],
          ['Pe', 'W'],
          ['Z', 'Ω nominal'],
        ];
    const hornInfo = hn
      ? `${hn.mouthW} × ${hn.mouthH} mm mouth, ${hn.L} mm ${hn.flare === 'con' ? 'conical' : 'exponential'} flare from a ${hn.throat} mm throat (cutoff ${Math.round(((Math.log((hn.mouthW * hn.mouthH) / ((Math.PI * hn.throat * hn.throat) / 4)) / (hn.L / 1000)) * HC.AIR.c) / (4 * Math.PI))} Hz), ${hn.covH}° × ${hn.covV}°${d.hrot ? ' turned on its side' : ''}. Cutout ${d.hrot ? hn.cutH + ' × ' + hn.cutW : hn.cutW + ' × ' + hn.cutH} mm.`
      : "No horn: the driver's exit opens straight onto the board's front face.";
    // (the driver's name heads its own page, not the tab)
    const cx = isCoax(s),
      xo = cx ? coaxXo(d, s) : null;
    h += `<h3>${cx ? 'Coaxial driver' : cd ? 'Compression driver' : 'Driver'}</h3>
        ${pnlOpen('drv', cx ? 'Coaxial driver' : cd ? 'Compression driver' : 'Driver')}
        <div class="drvtitle">${esc(drvModel(d.key))}${(() => {
          const w = drvWhich(d.id, one.twin);
          return w ? ` <span class="drvwhich" title="Which driver of the drawing this is">${w}</span>` : '';
        })()}</div>
        ${
          cd
            ? `<div class="grid2">
          <label>Horn <select id="dHorn">${(() => {
            const cs = combosOf(s);
            return (
              cs.length
                ? cs.map((q) => {
                    const h = HORNMAP.get(q.horn) || {};
                    return `<option value="${esc(q.k)}" ${hn && hn.k === q.horn ? 'selected' : ''}>${esc((h.b || '') + ' ' + (h.m || q.horn))} (${h.covH}° × ${h.covV}°)</option>`;
                  })
                : HORNS.map(
                    (q) =>
                      `<option value="h:${esc(q.k)}" ${hn && hn.k === q.k ? 'selected' : ''}>${esc(q.b + ' ' + q.m)} (${q.covH}° × ${q.covV}°)</option>`,
                  )
            ).join('');
          })()}<option value="none" ${!hn ? 'selected' : ''}>None (bare exit)</option></select></label>
          <label class="row" style="align-self:end"><input type="checkbox" id="dHrot" ${d.hrot ? 'checked' : ''} ${hn ? '' : 'disabled'}> Turned 90° (wide side up and down)</label>
        </div><div class="note">${esc(hornInfo)}${hn && hn.src ? ` <a href="${esc(hn.url || '#')}" target="_blank" rel="noopener">${esc(hn.src)}</a>` : ''}</div>`
            : ''
        }
        ${
          cx
            ? `<div class="grid2">
          <label title="Between its two units: the midrange unit is low-passed here, the HF unit high-passed">MF / HF (Hz) ${numIn('dXoF', xo.f)}</label>
          <label>Filter <select id="dXoT">${[
            ['LR', 2],
            ['LR', 4],
            ['LR', 8],
            ['BW', 2],
            ['BW', 3],
            ['BW', 4],
          ]
            .map(
              ([t, n]) =>
                `<option value="${t}${n}" ${xo.type === t && +xo.order === n ? 'selected' : ''}>${t} ${n * 6} dB/oct</option>`,
            )
            .join('')}<option value="off" ${xo.off ? 'selected' : ''}>None</option></select></label>
          <label title="The HF unit's level against the midrange unit's">HF (dB) ${numIn('dXoDb', xo.hfDb || 0)}</label>
          <label class="row" style="align-self:end"><input type="checkbox" id="dXoInv" ${xo.hfInv ? 'checked' : ''}> HF inverted</label>
        </div>`
            : ''
        }
        ${foldOpen('ts', 'T/S parameters', true)}
        ${cx ? '<div class="note">MF</div>' : ''}
        <table class="ts"><tbody>${fields
          .map(
            ([k, u]) =>
              `<tr><td>${k}${(u = k === 'Vas' ? volUnit() : u) ? ' (' + u + ')' : ''}</td><td><input id="ts_${k}" type="text" readonly tabindex="-1" class="tsro" title="From the driver's data sheet (import a driver to use other figures)" value="${s[k] == null ? '' : k === 'Vas' ? volOut(s[k]) : s[k]}"></td></tr>` +
              // Qts, from Qes and Qms (Qes·Qms / (Qes + Qms)): shown, not set
              (k === 'Fs'
                ? `<tr title="Worked out from Qes and Qms: Qes·Qms / (Qes + Qms)"><td>Qts</td><td><span class="ro">${s.Qes > 0 && s.Qms > 0 ? ((s.Qes * s.Qms) / (s.Qes + s.Qms)).toFixed(3) : s.Qts > 0 ? s.Qts : '—'}</span></td></tr>`
                : ''),
          )
          .join('')}</tbody></table>
        ${
          cx && s.hf
            ? `<div class="note">HF</div><table class="ts"><tbody>${fields
                .filter(([k]) => s.hf[k] != null)
                .map(
                  ([k, u]) =>
                    `<tr><td>${k}${u ? ' (' + u + ')' : ''}</td><td><input type="text" readonly tabindex="-1" class="tsro" value="${s.hf[k]}"></td></tr>`,
                )
                .join('')}</tbody></table>`
            : ''
        }
        </details>${foldOpen('model', 'Model', false)}
        <div class="grid2">
          <label title="The air the driver's own basket and magnet take up inside the box: taken off its chamber's volume (blank: the spec sheet's figure, shown greyed, or none)">Driver body volume (${volUnit()}) ${numIn('dDisp', d.disp != null ? volOut(d.disp) : '', s.disp ? `placeholder="${volOut(s.disp)}"` : '')}</label>
          <label>Data from <input type="text" value="${esc(s.src || 'custom')}" disabled></label>
        </div>
        ${(() => {
          const a = s.adv || {};
          const f = (id, lab, v) =>
            `<tr><td>${lab}</td><td><input id="${id}" type="text" value="${v != null ? v : ''}"></td></tr>`;
          return `<div class="adv">
          <label class="row note"><input type="checkbox" id="advSemi" ${a.semi ? 'checked' : ''}> Semi-inductance voice coil (Thorborg &amp; Futtrup)</label>
          <table class="ts"><tbody>${f('adv_Rep', "Re' (Ω)", a.Rep)}${f('adv_Leb', 'Leb free (mH)', a.Leb)}${f('adv_Le2', 'Le bound (mH)', a.Le2)}${f('adv_Ke', 'Ke (sH)', a.Ke)}${f('adv_Rss', 'Rss (Ω)', a.Rss)}</tbody></table>
          <label class="row note"><input type="checkbox" id="advFdd" ${a.fdd ? 'checked' : ''}> Frequency-dependent damping (FDD)</label>
          <table class="ts"><tbody>${f('adv_Rms2', 'Rms FDD (N·s/m)', a.Rms2)}${f('adv_Ams', 'Ams (m/N)', a.Ams)}</tbody></table>
          <div class="note">Voice coil: Ze = Re' + jωLeb + [ jωLe ∥ Ke√(jω) ∥ Rss ]. FDD adds 1/(ω·Ams) to the cone's damping. A zero value leaves that element out. These come from a Hornresp file or an impedance-curve fit; with the boxes unticked the plain Re + Le model is used.</div></div>`;
        })()}
        ${cd ? `<div class="note">Diaphragm resonance ${hrOf(d.key) ? Math.round(1 / (2 * Math.PI * Math.sqrt((hrOf(d.key).Mmd / 1000) * hrOf(d.key).Cms))) : '—'} Hz (with its own back chamber) · Qes ${ts.Qes.toFixed(2)} · Qms ${ts.Qms.toFixed(2)}. The diaphragm drives its front chamber, then its exit, then the horn; the mouth radiates from the board's front face. At the mic, the horn's coverage sets its pattern and its forward gain (directivity factor Q). ${s.fit ? esc(s.fit) : ''}</div>` : ''}
        <div class="note">Simulated with Mmd ${hrOf(d.key) ? hrOf(d.key).Mmd.toFixed(cd ? 3 : 1) : '—'} g · Cms ${hrOf(d.key) ? hrOf(d.key).Cms.toExponential(3) : '—'} m/N · Rms ${hrOf(d.key) ? hrOf(d.key).Rms.toFixed(2) : '—'} kg/s · Qts ${ts.Qts.toFixed(3)}. Editing a Model value makes a design-local copy of this driver. ${s.prof ? "Body outline traced from the manufacturer's technical drawing." : driverDims(d.key).measured ? 'Body size from the drawing / spec sheet dimensions (no traceable side view).' : 'Body shape estimated from Sd (no drawing data).'}</div></details>${PNL_END}`;
    el.innerHTML = h;
    if ($('dHorn'))
      $('dHorn').onchange = (e) => {
        // another pairing of the same driver (or its bare exit)
        commit();
        const v = e.target.value;
        if (v === 'none') d.horn = 'none';
        else if (v.startsWith('h:')) d.horn = v.slice(2);
        else {
          d.key = v;
          delete d.horn;
          design.driverKey = v;
          setPickerText();
        }
        clampWidth(true);
        changed();
      };
    if ($('dXoF')) {
      // a coaxial's own crossover: kept on the placed driver (d.xo), over its spec's
      const setXo = (o) => {
        commit();
        d.xo = Object.assign({}, d.xo || {}, o);
        changed();
      };
      $('dXoF').onchange = (e) => +e.target.value > 0 && setXo({ f: +e.target.value });
      $('dXoT').onchange = (e) => {
        const v = e.target.value;
        setXo(v === 'off' ? { off: true } : { off: false, type: v.slice(0, 2), order: +v.slice(2) });
      };
      $('dXoDb').onchange = (e) => setXo({ hfDb: +e.target.value || 0 });
      $('dXoInv').onchange = (e) => setXo({ hfInv: e.target.checked });
    }
    if ($('dHrot'))
      $('dHrot').onchange = (e) => {
        commit();
        d.hrot = e.target.checked;
        clampWidth(true);
        changed();
      };
    $('dDisp').onchange = (e) => {
      commit();
      const v = e.target.value.trim();
      d.disp = v === '' ? undefined : volIn(+v);
      changed();
    };
    const editable = () => {
      // copy-on-write: edits make a design-local copy of the driver
      let key = d.key;
      if (!design.custom[key]) {
        const copy = JSON.parse(
          JSON.stringify({ ...s, src: 'edited', k: 'custom:' + (s.b || '') + ' ' + (s.m || 'driver') + ' (edited)' }),
        );
        key = copy.k;
        design.custom[key] = copy;
        for (const q of design.drivers) if (q.key === d.key) q.key = key;
      }
      return design.custom[key];
    };
    const advSet = (k, v) => {
      commit();
      const e = editable();
      e.adv = { ...(e.adv || {}) };
      e.adv[k] = v;
      changed();
    };
    $('advSemi').onchange = (e) => {
      const ed = editable();
      if (e.target.checked && !(ed.adv && ed.adv.Rep)) {
        advSet('Rep', ed.Re);
        advSet('Leb', ed.Le || 0);
      }
      advSet('semi', e.target.checked);
    };
    $('advFdd').onchange = (e) => advSet('fdd', e.target.checked);
    for (const k of ['Rep', 'Leb', 'Le2', 'Ke', 'Rss', 'Rms2', 'Ams'])
      $('adv_' + k).onchange = (e) => advSet(k, e.target.value === '' ? undefined : +e.target.value);
    for (const [k] of fields)
      $('ts_' + k).onchange = (e) => {
        commit();
        let key = d.key;
        if (!design.custom[key]) {
          const copy = { ...s, src: 'edited', k: 'custom:' + (s.b || '') + ' ' + (s.m || 'driver') + ' (edited)' };
          key = copy.k;
          design.custom[key] = copy;
          for (const q of design.drivers) if (q.key === d.key) q.key = key;
        }
        design.custom[key][k] =
          e.target.value === '' ? undefined : k === 'Vas' ? volIn(+e.target.value) : +e.target.value;
        if (k === 'Vas' || k === 'Fs') {
          /* keep Mms consistent with Vas when user edits compliance */ if (k === 'Vas')
            design.custom[key].Mms = undefined;
        }
        changed();
      };
    return;
  }
  if (one && (one.t === 'fill' || one.t === 'lining')) {
    const isFill = one.t === 'fill',
      arr = isFill ? design.fills || [] : design.linings || [],
      it = arr.find((q) => q.id === one.id);
    if (!it) {
      sel = [];
      return inspector();
    }
    const kg = fiberKg(it.dens),
      fp = HG.fiberProps(kg),
      r = isFill ? A && A.regions && A.regions[regionAtPt(it.x, it.y)] : null;
    h += `<h3>Fiberglass ${isFill ? 'fill' : 'lining'}</h3>
        <div class="grid2">
          ${isFill ? `<label>Amount (% of the chamber) ${numIn('fbAmt', Math.round((it.amt != null ? it.amt : 1) * 100))}</label>` : `<label>Thickness (${USUF[unit()].trim()}) ${numIn('fbD', toU(it.d), 'data-len="1"')}</label>`}
          <label>Density (kg/m³) ${numIn('fbKg', kg)}</label>
        </div>
        <div class="note">${isFill ? `Filling makes the chamber act bigger at low frequencies (the fibres take up the heat of compression; up to +40% when full) and damps it around the changeover. ${r ? `Chamber ${fmtV(r.Vnet || r.V)}.` : ''}` : 'A lining soaks up sound travelling past it (more at higher frequencies), and takes its thickness out of the airway.'}
          At ${kg} kg/m³: heat-exchange changeover ${(fp.wt / 2 / Math.PI).toFixed(0)} Hz, flow resistivity ${Math.round(fp.sigma / 100) * 100} Pa·s/m². Loose batts are about 10–16 kg/m³, rigid board (OC 703) about 48.</div>
        <div class="row"><button id="fbDel" title="Take this fiberglass out (Del)">Delete</button></div>
`;
    el.innerHTML = h;
    const upd = (fn) => (e) => {
      const v = fn(e.target.value);
      if (v == null) {
        inspector();
        return;
      }
      commit();
      Object.assign(it, v);
      changed();
    };
    if ($('fbAmt'))
      $('fbAmt').onchange = upd((v) => {
        const n = parseFloat(v);
        return n > 0 ? { amt: Math.min(100, n) / 100 } : null;
      });
    if ($('fbD'))
      $('fbD').onchange = upd((v) => {
        const n = parseL(v);
        return n > 0 ? { d: Math.min(300, n) } : null;
      });
    $('fbKg').onchange = upd((v) => {
      const n = parseFloat(v);
      return n >= 2 && n <= 200 ? { dens: n } : null;
    });
    $('fbDel').onclick = deleteSel; // (the selection is this fiberglass)
    return;
  }
  if (sel.length > 1) {
    el.innerHTML = `<h3>${sel.length} items selected</h3><div class="note">Drag to move them together, arrow keys nudge 1 mm (Shift: 10 mm), Ctrl+D duplicates, Del deletes.</div>`;
    return;
  }
  el.innerHTML =
    '<div class="note">Nothing selected: click a board, a driver or an air path to see its properties here.</div>';
}
/** the cabinet's own design settings (each board's own are under Object properties) */
function cabinetInsp() {
  const el = $('cabInsp');
  let h = '';
  // what it is made of, then how it sounds (the drawing's own settings are in Preferences)
  h += pnl(
    'build',
    'Build',
    `<div class="grid2">
        <label>Name <input type="text" id="dsName" value="${esc(design.name)}"></label>
        <label title="What the cabinet is: where it goes in the stack (then its frequency, then its size)">Type <select id="dsType"><option value="">—</option>${['sub', 'kick', 'full', 'mid', 'horn', 'infrasub'].map((k) => `<option value="${k}">${CAB_TYPES.find((t) => t[0] === k)[1]}</option>`).join('')}</select></label>
        <label>Material <select id="dsMat"><option value="birch">Baltic birch</option><option value="mdf">MDF</option></select></label>
        <label title="Paints every board; each board's own Paint can change it after">Paint <span class="colrow"><input type="color" id="dsCol" value="${mainC().f}">${mainC().m === 'paint' ? '<button id="dsColX" title="Bare wood">×</button>' : ''}</span></label>
        <label>Board thickness <select id="dsT">${(() => {
          const S = stockT(),
            off = !S.some((v) => Math.abs(v[0] - design.t) < 0.05);
          return (off ? [[design.t]] : S)
            .concat(off ? S : [])
            .map(
              (v) =>
                `<option value="${v[0]}" ${Math.abs(v[0] - design.t) < 0.05 ? 'selected' : ''}>${fmtL(v[0], isIn() ? 3 : 1)}${v[1] && isIn() ? ` (${v[1]})` : ''}</option>`,
            )
            .join('');
        })()}</select></label>
      </div>`,
  );
  // Config: the cabinet's drivers: each one's mounting and place on its board (and wiring, for two or more of the same)
  if (design.drivers.length) h += pnl('config', 'Config', `${configDriversHtml()}`);
  h += pnl(
    'acoustics',
    'Acoustics',
    `<div class="grid2">
        <label>Radiation space <select id="dsSpace"><option value="0.5">4π free space</option><option value="1">2π on the floor</option><option value="2">1π floor + wall</option><option value="4">½π corner</option></select></label>
        <label>Vent leakage QL ${numIn('dsQL', design.QL)}</label>
        <label>Wall friction <select id="dsLoss"><option value="0">off (Hornresp)</option><option value="1">on (Kirchhoff)</option></select></label>
        <label title="Resize the side view (boards, path, driver) until the low hump lands here">Low hump to (Hz) <span class="row" style="flex-wrap:nowrap">${numIn('dsHump', design.humpTarget || 35)}<button id="dsTune">Tune</button></span></label>
      </div>
      ${(() => {
        const bm = boxModesHtml();
        return bm ? foldOpen('modes', 'Box modes', false) + bm + '</details>' : '';
      })()}`,
  );
  // System (System mode): this cabinet's own copies, tilt, pans and spot across the room
  if (appMode() !== 'cabinet')
    h += pnl(
      'system',
      'System',
      `${copyRowHtml()}<div class="roomsl">${(() => {
        const Wr = room ? room.Wr : (proj.mic && proj.mic.roomW) || 4876.8,
          [lo, hi] = cabZRange(design, Wr);
        const b = offBase(design);
        return sliderRow(
          'posOff',
          'Off centre',
          cabZ(design) - b,
          Math.ceil(lo - b),
          Math.floor(hi - b),
          snapMode().step,
        );
      })()}</div><div class="note" id="posNote"></div>`,
    );
  el.innerHTML = h;
  if (appMode() !== 'cabinet') {
    bindCopyRow();
    bindPosOff();
  }
  $('dsMat').value = design.material;
  $('dsSpace').value = String(design.space);
  $('dsLoss').value = design.losses ? '1' : '0';
  const on = (id, fn) =>
    ($(id).onchange = (e) => {
      commit();
      fn(e.target);
      changed();
    });
  on('dsName', (t) => (design.name = t.value || 'Untitled'));
  on('dsT', (t) => (design.t = +t.value));
  on('dsCol', (t) => paintAll(t.value));
  if ($('dsColX'))
    $('dsColX').onclick = () => {
      commit();
      paintAll();
      changed();
    };
  on('dsMat', (t) => {
    // (every thickness goes to the nearest one sold in the new material)
    design.material = t.value;
    const S = stockT();
    design.t = nearT(design.t, S);
    for (const q of [...design.panels, ...(design.slats || [])])
      if (q.t) q.t = Math.abs(nearT(q.t, S) - design.t) < 0.05 ? undefined : nearT(q.t, S);
  });
  $('dsType').value = design.type || '';
  on('dsType', (t) => {
    if (t.value) design.type = t.value;
    else delete design.type;
  });
  bindConfigDrivers();
  // the cabinet's drivers to the amp (shown with more than one driver)
  if ($('dWire')) {
    $('dWire').value = design.wiring || 'parallel';
    on('dWire', (t) => (design.wiring = t.value));
  }
  on('dsSpace', (t) => (design.space = +t.value));
  on('dsQL', (t) => (design.QL = +t.value || 0));
  on('dsLoss', (t) => (design.losses = t.value === '1'));
  $('dsTune').onclick = () => {
    const v = +$('dsHump').value;
    if (v > 10 && v < 200) {
      design.humpTarget = v;
      tuneHump(v);
    }
  };
  // System mode places the cabinets, Cabinet mode builds them: there its Build, Acoustics and Config are shown, not
  // changed (their buttons gone, the rest read-only)
  if (appMode() !== 'cabinet')
    for (const k of ['build', 'acoustics', 'config']) {
      const pn = el.querySelector(`.ppanel[data-k="${k}"] > .pbody`);
      if (!pn) continue;
      pn.classList.add('locked');
      pn.title = 'Shown only: change it in Cabinet mode';
      for (const c of pn.querySelectorAll('input, select, textarea, button')) {
        if (c.tagName === 'BUTTON') c.hidden = true;
        else c.disabled = true;
      }
    }
}
