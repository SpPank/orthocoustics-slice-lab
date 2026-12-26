// src/app/02-library.js: The driver library (window.DRIVER_LIB plus user imports): specOf() looks a driver up by key;
// driver dimensions, the cabinet-width limits drivers set, and the horn a compression driver is paired with
// (hornFor).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- driver library
const LIB = (window.DRIVER_LIB || []).slice();
const LIBMAP = new Map(LIB.map((d) => [d.k, d]));
function specOf(key) {
  return (design && design.custom && design.custom[key]) || LIBMAP.get(key) || null; // (no design yet at start-up)
}
const hrCache = new Map();
function hrOf(key, cdk) {
  const s = specOf(key);
  if (!s) return null;
  const sig = JSON.stringify(s) + (cdk || '');
  if (hrCache.has(sig)) return hrCache.get(sig);
  let hr = null;
  try {
    hr = HC.tsToDriver(s);
    if (!isFinite(hr.Bl) || !isFinite(hr.Cms) || hr.Mmd <= 0) hr = null;
  } catch (e) {
    hr = null;
  }
  if (hr) {
    hr.Pe = s.Pe || 0;
    hr.Xmax = s.Xmax || 0;
    hr.disp = s.disp || 0; // (its own volume from the spec sheet, L)
    // a coaxial or triaxial cone: the compression driver through its middle (s.cdk, its own library model), fired
    // through the pole into the cone; a triaxial's maker gives the crossover between its two rings
    // (a woofer with a mount for one, s.cx 'mt': the one screwed on, the placed driver's own pick, cdk)
    const ek = s.cx === 'mt' ? cdk : s.cdk,
      e = ek && ek !== key ? hrOf(ek) : null;
    if (e) {
      hr.emb = s.tri && s.tri.xo_Hz && e.xo ? { ...e, xo: { ...e.xo, f: +s.tri.xo_Hz[1] || e.xo.f } } : e;
      hr.embKey = ek;
      hr.embCov = s.cxCov || [90, 90]; // (its coverage: the mic hears it as a horn of the cone's size)
    }
  }
  hrCache.set(sig, hr);
  return hr;
}
/** Cabinet width (the extrusion, into the screen) allowed by the biggest driver: at least its frame + 2", at most 2 x its
 *  frame, and a new design starts one driver size up. (Minimum: frame + 1".) */
const IN = 25.4;
function widthRange(d) {
  d = d || design;
  const keys = (d.drivers || []).map((q) => q.key).concat(d.driverKey ? [d.driverKey] : []);
  const hs = (d.drivers || []).map((q) =>
    withDesign(d, () => {
      const h = hornFor(q);
      return h ? (q.hrot ? h.flangeH : h.flangeW) : 0;
    }),
  ); // a horn's flange across the width
  const dia = Math.max(0, ...keys.map((k) => driverDims(k).outer).filter(isFinite), ...hs) || 460;
  // the limits come from what is mounted (drivers, their horns, round ports side by side), not the driver picked in
  // the search box: with nothing mounted, any width from 1" to 48"
  const placed = Math.max(0, ...(d.drivers || []).map((q) => driverDims(q.key).outer).filter(isFinite), ...hs),
    // (with the side panels angled, W is the width at their pivot, the biggest driver: a part needs its room there and
    // where it is, the narrowest the side panels are across its reach along its board)
    T = d.taper,
    gain = (x, y) => {
      if (!T || !T.s) return 0;
      const a = T.s[0] || [0, 0],
        b = T.s[1] || [0, 0];
      return ((b[0] || 0) - (a[0] || 0)) * (x - T.x) + ((b[1] || 0) - (a[1] || 0)) * (y - T.y);
    },
    lack = (o, size) => {
      const l = Math.hypot(o.nx || 0, o.ny || 0) || 1,
        ux = -(o.ny || 0) / l,
        uy = (o.nx || 0) / l,
        h = size / 2;
      // (and W itself: the straight model, before it is angled, holds it at W)
      return size - Math.min(0, gain(o.x - ux * h, o.y - uy * h), gain(o.x + ux * h, o.y + uy * h));
    },
    need = Math.max(
      0,
      ...(d.drivers || []).map((q, i) => {
        const s = Math.max(driverDims(q.key).outer || 0, hs[i] || 0);
        return isFinite(s) && s ? lack(q, s + 1 * IN) : 0;
      }),
    ),
    tubes = Math.max(
      0,
      ...(d.tubes || []).map((t) => lack(t, Math.max(1, Math.round(t.n || 1)) * ((t.d || 100) + 2 * 3 + 6))),
    );
  const min = Math.round(Math.max(1 * IN, need, tubes)),
    max = Math.round(Math.max(placed ? 2 * placed : 48 * IN, min));
  // the default: one driver size up from the biggest driver (a 12" gets 15", 15" gets 18"); a compression driver on
  // its horn, or no driver yet: the horn or frame + 3"
  const specs = keys.map((k) => specOf(k)).filter((s) => s && !isCD(s));
  let def = Math.round(dia + 3 * IN);
  if (specs.length) {
    const n = Math.max(...specs.map(nominal)),
      up = [3, 4, 5, 5.25, 6.5, 8, 10, 12, 15, 18, 21, 24, 27, 30].find((v) => v > n + 0.01) || n + 3;
    def = Math.min(max, Math.max(min, Math.round(up * IN)));
  }
  return { dia, min, def, max };
}
function clampWidth(note) {
  const r = widthRange(),
    w0 = design.W;
  design.W = Math.min(r.max, Math.max(r.min, design.W));
  if (note && design.W !== w0)
    flash(
      `Cabinet width set to ${toU(design.W)} ${snapMode().unit}: it has to stay between the driver + 1" and 2 x the driver.`,
    );
}
function driverDims(key) {
  const s = specOf(key) || {};
  const d = s.dims || {};
  const Dc = 2 * Math.sqrt((s.Sd || 855) / Math.PI) * 10; // effective cone dia mm
  const outer = d.outer_dia || Dc * 1.2;
  return {
    outer,
    cutout: d.cutout_dia || outer * 0.9,
    depth: d.depth_total || outer * 0.47,
    mag: d.magnet_dia || outer * 0.55,
    magDepth: d.magnet_depth || outer * 0.15,
    flange: d.flange_thickness || 10,
    cone: Dc,
    measured: !!(s.dims && s.dims.outer_dia),
  };
}
/** A driver's surround, cone and dust cap (or whizzer, phase plug) as [r, z] profiles, z the depth behind the cone's
 *  rim (mm). spec.cc is its shape as the maker's or store's photos show it (data/cone_caps.json, carried by build.js):
 *  so / sr = the surround's outer and inner diameters, cone 's' straight, 'c' curved or 'd' a shallow spherical dish
 *  (the dust cap flush in it, its seam at cap / zc), cap = dust cap diameter, ch =
 *  its height (+ a dome, - dished in), zc = the cap's rim behind the flange's front face, wz / zw = a whizzer's
 *  diameter and rim depth, plug / zp = a phase plug's diameter and its tip's depth. Without it: a half-roll surround
 *  about the Sd radius, a straight cone with a domed cap. rimZ: the rim behind the flange's front face; zGen: the
 *  generic neck depth; zMax: the deepest the neck can go (the motor's top).
 *  Returns {cone: the surround's outer edge to the axis, one sheet; plug: a closed profile or null; zN: the neck; rN;
 *  rO, rI: the surround's edges; rings: radii seen end-on} */
function coneShape(s, dm, rimZ, zGen, zMax) {
  const cc = (s && s.cc) || {},
    rSd = dm.cone / 2,
    // the surround: a half roll from the frame's opening in to the cone's edge, its middle about at the Sd radius (Sd
    // counts half the surround)
    rO = cc.so ? cc.so / 2 : Math.max(rSd * 1.03, Math.min(dm.cutout / 2, rSd * 1.15)),
    r0 = Math.max(rSd * 0.75, Math.min(rO - 4, cc.sr ? cc.sr / 2 : 2 * rSd - rO)), // (the cone's edge)
    vc = (s && s.dims && s.dims.vc_dia) || cc.vc || 0,
    rN = vc ? Math.min(0.6 * r0, Math.max(0.1 * r0, vc / 2 + 1)) : 0.28 * r0, // the neck: on the voice coil's former
    curved = cc.cone === 'c',
    f = (t) => (curved ? 0.35 * t + 0.65 * t * t : t), // (curved: flatter at the rim, steeper at the neck)
    tOf = (r) => Math.min(1, Math.max(0, (r0 - r) / (r0 - rN || 1)));
  const plugR = cc.plug ? Math.min(cc.plug / 2, rN) : 0,
    rC = plugR ? rN : Math.max(rN, Math.min(r0 - 3, cc.cap ? cc.cap / 2 : rN * 1.15 + 0.05 * r0));
  let zN = Math.max(4, Math.min(zMax, zGen));
  if (cc.zc != null) {
    // the cap's rim, seen in the photos, lies on the cone: carry the cone's line on to the neck
    const zr = cc.zc - rimZ,
      tc = tOf(rC);
    zN = tc > 0.98 ? zr : zr / f(Math.max(tc, 0.05));
    zN = Math.max(4, Math.min(zMax, Math.max(zr, zN)));
  }
  const zOf = (r) => zN * f(tOf(r)),
    cone = [];
  // the surround's roll, up from the frame's opening and down to the cone's edge, its crest behind the frame's face
  const hR = Math.max(0, Math.min((rO - r0) / 2, rimZ - 1));
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI;
    cone.push([(rO + r0) / 2 + ((rO - r0) / 2) * Math.cos(a), -hR * Math.sin(a)]);
  }
  if (cc.cone === 'd') {
    // a dish: one sphere from the cone's edge to the middle, through the cap's seam where the photos show it
    const sag = (R, r) => R - Math.sqrt(Math.max(0, R * R - r * r)); // (how far a sphere of radius R drops by r)
    let D = Math.min(zMax, Math.max(0.06 * r0, zGen * 0.6)); // (a driver shallower than its motor: still a dish)
    if (cc.zc != null && cc.cap) {
      const rS = Math.min(cc.cap / 2, r0 - 2),
        zS = Math.max(0.5, cc.zc - rimZ); // (the seam's depth below the rim)
      let lo = r0,
        hi = 1e5;
      for (let i = 0; i < 60; i++) {
        const R = (lo + hi) / 2;
        if (sag(R, r0) - sag(R, rS) > zS) lo = R;
        else hi = R;
      }
      D = Math.min(zMax, sag(lo, r0));
    }
    D = Math.max(1, Math.min(0.6 * r0, D)); // (a shallow dish: never past a hemisphere)
    const R = (r0 * r0 + D * D) / (2 * D),
      zD = (r) => D - sag(R, r);
    for (let i = 0; i <= 12; i++) cone.push([r0 * (1 - i / 12), zD(r0 * (1 - i / 12))]);
    const rS = cc.cap ? Math.min(cc.cap / 2, r0 - 2) : 0;
    return { cone, plug: null, zN: zD(rN), rN, rC: rS, rO, rI: r0, rings: [rO, r0, ...(rS ? [rS] : [])], own: !!s.cc };
  }
  const n = curved ? 10 : 1;
  for (let i = 0; i <= n; i++) {
    const r = r0 - ((r0 - rC) * i) / n;
    cone.push([r, zOf(r)]);
  }
  const zc = zOf(rC),
    h = cc.ch != null ? cc.ch : plugR ? 0 : 0.3 * rC;
  let rW = 0;
  if (cc.wz && !plugR) {
    // a whizzer: a small cone from the cap's rim out to its own, in front of the cone (a thin sheet: out and back)
    rW = Math.max(rC + 2, Math.min(cc.wz / 2, 0.9 * r0));
    const zW = Math.min(zOf(rW) - 3, Math.max(0, cc.zw != null ? cc.zw - rimZ : zc * 0.45));
    cone.push([rW, zW], [rW - 0.6, zW + 1.2], [rC, zc]);
  }
  if (plugR) cone.push([0, zN]);
  else if (Math.abs(h) < 0.5) cone.push([0, zc]);
  else {
    // a spherical cap: + domed out, - dished in
    const R = (rC * rC + h * h) / (2 * Math.abs(h));
    for (let i = 1; i <= 8; i++) {
      const r = rC * (1 - i / 8);
      cone.push([r, zc - Math.sign(h) * (Math.sqrt(R * R - r * r) - (R - Math.abs(h)))]);
    }
  }
  let plug = null;
  if (plugR) {
    // a phase plug on the pole: from the neck out to its tip, rounded
    const zT = Math.min(zN - 4, cc.zp != null ? cc.zp - rimZ : zN * 0.3);
    plug = [[0, zN]];
    for (let i = 0; i <= 8; i++) {
      const a = (i / 8) * (Math.PI / 2);
      plug.push([plugR * Math.cos(a), zN - (zN - zT) * Math.sin(a)]);
    }
  }
  const rings = [rO, r0, ...(rW ? [rC, rW] : [plugR || rC])];
  return { cone, plug, zN, rN, rC, rO, rI: r0, rings, own: !!(s && s.cc) };
}
const label = (s) => (s ? `${s.b} ${s.m}` : '—');
// ---------------------------------------------------------------- horns (data/horns.json), for compression drivers
// A compression driver (spec.type 'cd') screws onto a horn: d.horn is its key ('none': the bare exit), d.hrot turns it
// 90 degrees (wide side up and down). The mouth sits on the board's front face; the horn and driver are behind it.
const HORNS = (window.HORN_LIB || []).slice(),
  HORNMAP = new Map(HORNS.map((h) => [h.k, h]));
const isCD = (s) => !!(s && (s.type === 'cd' || s.type === 'coax'));
/** a passive radiator (spec.type 'pr'): a cone with no motor, never driven */
const isPR = (s) => !!(s && s.type === 'pr');
/** a coaxial compression driver (spec.type 'coax'): two units into one exit. The spec's own set is its midrange unit,
 *  spec.hf its high-frequency unit, spec.xo the crossover between them (a placed driver's d.xo overrides it) */
const isCoax = (s) => !!(s && s.type === 'coax');
const coaxXo = (d, s) =>
  Object.assign({ f: 4000, type: 'LR', order: 4, hfDb: 0, hfInv: false }, (s && s.xo) || {}, (d && d.xo) || {});
/** the horn a placed driver fires through (null: not a compression driver, or no horn) */
function hornFor(d) {
  if (!d) return null;
  const s = specOf(d.key);
  if (!isCD(s) || d.horn === 'none') return null;
  return (
    HORNMAP.get(s.horn) || HORNMAP.get(d.horn) || HORNS.find((h) => h.throat === (s.Exit || 25)) || HORNS[0] || null
  ); // a pairing's own horn; a bare driver (older designs): the one picked for it, else one that fits
}
/** the library's pairings of a compression driver with a horn: every one with the same driver */
/** the 1" compression drivers that screw onto a coaxial woofer's mount (s.cx 'mt'): the library's bare ones */
const screwOnCDs = () => LIB.filter((q) => q.type === 'cd' && !q.builtin && !q.base && !q.horn && /^CD:/.test(q.k) && (q.Exit || 25) <= 26); // (not one built into a coaxial)
const combosOf = (s) => LIB.filter((q) => isCD(q) && q.horn && q.base && q.base === (s.base || s.k));
