// Drawn horns against the same horns entered in Hornresp by their numbers.
//
// validate.js shows the solver (core.js) matches Hornresp when both get the same numbers: segment areas and lengths,
// chamber volumes. This checks the step before that: turning a drawing of boards into those numbers (geom.js:
// measuring the area along the air path, finding the chambers and their volumes). Each case draws a horn whose
// Hornresp numbers are known, lets the app measure it, and compares the result.
//
//   1. FLH v1: the 15BG100 front-loaded horn of test/fixtures/15BG100_FLH_v1.txt (S1 280 cm², S2 2100 cm²,
//      exponential, 340 cm; front chamber Vtc 2300 cm³ with Atc 855 cm²; rear chamber Vrc 50 L), drawn straight,
//      against Hornresp's own export of it (test/fixtures/flh_v1_export.txt). The air path drawn (a) from the
//      throat, (b) from inside the front chamber, (c) found automatically.
//   2. A pipe closed at one end (600 cm², 2 m), the driver 300 mm from the closed end with a sealed 20 L box behind
//      it, against the same pipe built from its numbers (as Hornresp would take them; core.js gives Hornresp's
//      answer for those, see validate.js). The air path drawn (a) from the closed end's board, (b) starting half a
//      height short of it, (c) found automatically.
//   3. FLH v1 folded once, against the straight horn's Hornresp export. Not pass / fail: a 1-D model, Hornresp's
//      or this one, has no exact answer for a fold. It shows how far the app's reading of the bends (the area
//      measured across each corner's diagonal) moves the result from the straight horn's.
//
// Pass: SPL within 0.5 dB and impedance within 10 % of the reference, 10-500 Hz. Run: node test/drawn_vs_hornresp.js
global.HornCore = require('../src/core.js').HornCore;
const G = require('../src/geom.js').HornGeom;
const H = global.HornCore;
const fs = require('fs');
const path = require('path');

const FMAX = 500,
  TOL_SPL = 0.5,
  TOL_ZE = 10;
const T = 18; // board thickness, mm
const W = 400; // inside width, mm: areas are height x W
const drv = { Sd: 855, Bl: 23, Cms: 8.14e-5, Rms: 10.86, Mmd: 215, Le: 1.6, Re: 5.1 }; // B&C 15BG100, as in Hornresp
const lib = () => drv;

function readExport(file) {
  return fs
    .readFileSync(file, 'utf8')
    .split(/\r?\n/)
    .filter((l) => /^\d/.test(l))
    .map((l) => {
      const v = l.split('\t').map(Number);
      return { f: v[0], spl: v[4], ze: v[5] };
    })
    .filter((r) => r.f <= FMAX);
}

// ---------------------------------------------------------------- drawing helpers (mm, y up)
function newDrawing() {
  const panels = [];
  const board = (x1, y1, x2, y2) => panels.push({ id: panels.length + 1, x1, y1, x2, y2 });
  // a board whose face p -> q touches the air; the board lies on the side away from the air point (ax, ay)
  const face = (p, q, ax, ay) => {
    const dx = q.x - p.x,
      dy = q.y - p.y,
      l = Math.hypot(dx, dy);
    let nx = -dy / l,
      ny = dx / l;
    if ((ax - (p.x + q.x) / 2) * nx + (ay - (p.y + q.y) / 2) * ny > 0) {
      nx = -nx;
      ny = -ny;
    }
    board(p.x + (nx * T) / 2, p.y + (ny * T) / 2, q.x + (nx * T) / 2, q.y + (ny * T) / 2);
  };
  // a run of faces; air(p, q) gives a point in the air beside each one
  const faces = (pts, air) => {
    for (let i = 1; i < pts.length; i++) face(pts[i - 1], pts[i], ...air(pts[i - 1], pts[i]));
  };
  return { panels, board, face, faces };
}
const design = (dr, paths, drivers) => ({ W, t: T, space: 1, eg: 2.83, panels: dr.panels, paths, drivers });
const autoPaths = (d) => ({ ...d, paths: G.autoPaths(d).map((a, i) => ({ id: 100 + i, pts: a.pts })) });

// a sealed box behind a baffle: the baffle's back face at x = xb, the box Hr tall (inside), V litres
function rearBox(dr, xb, Hr, V) {
  const Dr = (V * 1e6) / W / Hr,
    xc = xb + T / 2; // the baffle's centre-line
  dr.board(xc, -Hr / 2 - T, xc, Hr / 2 + T);
  for (const s of [1, -1]) dr.board(xb, s * (Hr / 2 + T / 2), xb - Dr - T, s * (Hr / 2 + T / 2));
  dr.board(xb - Dr - T / 2, -Hr / 2 - T, xb - Dr - T / 2, Hr / 2 + T);
}

// ---------------------------------------------------------------- 1. FLH v1, straight
const FLH = { S1: 280, S2: 2100, L: 3400, Vtc: 2300, Atc: 855, Vrc: 50 }; // cm², cm², mm, cm³, cm², L
const flhH = (s) => ((FLH.S1 * 100) / W) * Math.pow(FLH.S2 / FLH.S1, s / FLH.L); // height (mm) at s mm from the throat
const Hc = (FLH.Atc * 100) / W, // the front chamber: Atc tall, Vtc / Atc deep
  Dc = (FLH.Vtc * 1000) / (FLH.Atc * 100);

// the front chamber, its baffle and the rear box; the horn's throat at x = 0
function flhChambers(dr) {
  for (const s of [1, -1]) {
    dr.board(T / 2, (s * flhH(0)) / 2, T / 2, s * (Hc / 2 + T)); // the chamber's front board, above / below the throat
    dr.board(-Dc - T, s * (Hc / 2 + T / 2), T, s * (Hc / 2 + T / 2)); // its top / bottom
  }
  rearBox(dr, -Dc - T, 360, FLH.Vrc);
}
const flhDriver = [{ id: 1, x: -Dc - T / 2, y: 0, nx: 1, ny: 0, key: 'drv' }];

function flhStraight(pathStart) {
  const dr = newDrawing(),
    N = 24;
  for (const s of [1, -1]) {
    const pts = [];
    for (let i = 0; i <= N; i++) pts.push({ x: (FLH.L * i) / N, y: (s * flhH((FLH.L * i) / N)) / 2 });
    dr.faces(pts, (p, q) => [(p.x + q.x) / 2, 0]);
  }
  flhChambers(dr);
  const pth = [
    {
      id: 100,
      pts: [
        { x: pathStart, y: 0 },
        { x: FLH.L + 60, y: 0 },
      ],
    },
  ];
  return design(dr, pth, flhDriver);
}

// ---------------------------------------------------------------- 3. FLH v1, folded once
// Built the usual way: one board between the legs, the flare on the outer walls. Leg 1 runs +x under the middle
// board from the throat (x = 0) to x = a, turns up through a channel hv wide, and leg 2 runs back -x over it to the
// mouth, flush with the back of the rear box. The front chamber and the rear box sit under the middle board too.
// s along the centre-line, measured down the middle of each leg and the turn, is the Hornresp length.
function flhFolded(auto) {
  const dr = newDrawing(),
    N = 12,
    Hr = 360,
    Dr = (FLH.Vrc * 1e6) / W / Hr,
    xL = -Dc - 2 * T - Dr; // the cabinet's left side: the rear box's back, and the mouth
  // the turn's length along the centre-line depends on a; a few rounds settle it
  let a = 1300,
    hv,
    h2,
    turn;
  for (let i = 0; i < 8; i++) {
    turn = hv = flhH(a + 180);
    h2 = flhH(a + 360);
    turn = hv + T + (flhH(a) + h2) / 2; // across to the middle of the turn, up it, back to leg 2's middle
    hv = flhH(a + turn / 2);
    h2 = flhH(a + turn);
    a = (FLH.L - turn + xL) / 2;
  }
  const s2 = (x) => a + turn + (a - x); // centre-line position along leg 2
  const xs = (x0, x1) => Array.from({ length: N + 1 }, (_, i) => x0 + ((x1 - x0) * i) / N);
  dr.board(xL, T / 2, a, T / 2); // the middle board, from the cabinet's left side to the turn
  dr.faces([...xs(0, a).map((x) => ({ x, y: -flhH(x) })), { x: a + hv, y: -flhH(a) }], (p) => [p.x, p.y / 2]); // leg 1's floor
  dr.face({ x: a + hv, y: -flhH(a) }, { x: a + hv, y: T + h2 }, a, 0); // the turn's outer wall
  dr.faces([{ x: a + hv, y: T + h2 }, ...xs(a, xL).map((x) => ({ x, y: T + flhH(s2(x)) }))], (p) => [p.x, T + 10]); // leg 2's roof
  // the front chamber under the middle board: the throat at its top, its front board below the throat
  dr.board(T / 2, -flhH(0), T / 2, -Hc - T);
  dr.board(-Dc - T, -Hc - T / 2, T, -Hc - T / 2);
  // the baffle and the rear box (its top is the middle board)
  dr.board(-Dc - T / 2, -Hr - T, -Dc - T / 2, T);
  dr.board(-Dc - T, -Hr - T / 2, xL, -Hr - T / 2);
  dr.board(xL + T / 2, -Hr - T, xL + T / 2, 0);
  const mid1 = xs(0, a).map((x) => ({ x, y: -flhH(x) / 2 })),
    mid2 = xs(a, xL).map((x) => ({ x, y: T + flhH(s2(x)) / 2 }));
  const pth = [
    {
      id: 100,
      pts: [
        ...mid1,
        { x: a + hv / 2, y: -flhH(a) / 2 },
        { x: a + hv / 2, y: T + h2 / 2 },
        ...mid2,
        { x: xL - 60, y: mid2[N].y },
      ],
    },
  ];
  const d = design(dr, pth, [{ id: 1, x: -Dc - T / 2, y: -Hc / 2, nx: 1, ny: 0, key: 'drv' }]);
  return auto ? autoPaths(d) : d;
}

// ---------------------------------------------------------------- 2. closed pipe, driver near the closed end
const PIPE = { h: 150, L: 2000, xd: 150, Vb: 20 }; // height mm, length mm, driver from the closed end mm, box L
function pipe(pathStart) {
  const dr = newDrawing(),
    h = PIPE.h;
  dr.board(-T / 2, -h / 2 - T, -T / 2, h / 2 + T); // the closed end
  dr.board(-T, -h / 2 - T / 2, PIPE.L, -h / 2 - T / 2); // bottom
  dr.board(-T, h / 2 + T / 2, PIPE.L, h / 2 + T / 2); // top: the driver's baffle
  // the sealed box on top, around the driver: 200 mm long, its height for Vb
  const Lb = 200,
    Hb = (PIPE.Vb * 1e6) / W / Lb,
    x0 = PIPE.xd - Lb / 2,
    y0 = h / 2 + T;
  dr.board(x0 - T / 2, y0, x0 - T / 2, y0 + Hb + T);
  dr.board(x0 + Lb + T / 2, y0, x0 + Lb + T / 2, y0 + Hb + T);
  dr.board(x0 - T, y0 + Hb + T / 2, x0 + Lb + T, y0 + Hb + T / 2);
  const pth = [
    {
      id: 100,
      pts: [
        { x: pathStart, y: 0 },
        { x: PIPE.L + 60, y: 0 },
      ],
    },
  ];
  return design(dr, pth, [{ id: 1, x: PIPE.xd, y: h / 2 + T / 2, nx: 0, ny: -1, key: 'drv' }]);
}
// the same pipe from its numbers: closed end -> 300 mm -> driver -> 1700 mm -> mouth, the box on the driver's back
function pipeNet() {
  const S = (PIPE.h * W) / 1e6,
    cyl = (L) => ({ type: 'cyl', S1: S, S2: S, L: L / 1000 });
  return {
    space: 1,
    eg: 2.83,
    nodes: ['end', 'drv', 'mouth', 'box'],
    ducts: [
      { a: 'end', b: 'drv', pieces: [cyl(PIPE.xd)] },
      { a: 'drv', b: 'mouth', pieces: [cyl(PIPE.L - PIPE.xd)] },
    ],
    chambers: [{ node: 'box', V: PIPE.Vb / 1000 }],
    radiators: [{ node: 'mouth', S, label: 'mouth' }],
    drivers: [{ front: 'drv', rear: 'box', d: drv, n: 1 }],
  };
}

// ---------------------------------------------------------------- compare
function curve(net, fs) {
  const P = H.prepare(net);
  return fs.map((f) => {
    const s = H.solveAt(P, f, {});
    return { f, spl: 20 * Math.log10(H.abs(s.pff) / 2e-5), ze: H.abs(s.Zin) };
  });
}
function check(name, d, ref, nominal) {
  const A = G.analyse(d, lib);
  const got = curve(
    A.net,
    ref.map((r) => r.f),
  );
  let dS = 0,
    fS = 0,
    dZ = 0;
  const band = [0, 0, 0];
  got.forEach((g, i) => {
    const e = g.spl - ref[i].spl;
    if (Math.abs(e) > Math.abs(dS)) {
      dS = e;
      fS = g.f;
    }
    const bi = g.f < 100 ? 0 : g.f < 200 ? 1 : 2;
    band[bi] = Math.max(band[bi], Math.abs(e));
    dZ = Math.max(dZ, (Math.abs(g.ze - ref[i].ze) / ref[i].ze) * 100);
  });
  // what the app measured: duct length, chamber volumes, the mouth
  let len = 0;
  for (const du of A.net.ducts) for (const p of du.pieces) len += p.L * 1000;
  const vols = A.net.chambers.map((c) => c.V * 1000).sort((x, y) => y - x);
  const mouth = A.net.radiators.map((r) => r.S * 1e4);
  const pass = Math.abs(dS) <= TOL_SPL && dZ <= TOL_ZE;
  console.log(
    `${nominal.report ? '  --  ' : pass ? '  ok  ' : ' FAIL '} ${name.padEnd(34)} ` +
      `SPL max ${dS >= 0 ? '+' : ''}${dS.toFixed(2)} dB @ ${fS.toFixed(0).padStart(3)} Hz ` +
      `(<100 Hz ${band[0].toFixed(2)}, 100-200 ${band[1].toFixed(2)}, 200-${FMAX} ${band[2].toFixed(2)}), Ze ${dZ.toFixed(1).padStart(4)} %` +
      (A.warnings.length ? '  warnings: ' + A.warnings.join(' ') : ''),
  );
  console.log(
    `        measured: length ${len.toFixed(0)} mm (${nominal.L}), chambers ${vols.map((v) => v.toFixed(v < 10 ? 3 : 2)).join(' + ')} L (${nominal.V}), ` +
      `mouth ${mouth.map((m) => m.toFixed(0)).join(', ')} cm² (${nominal.mouth})`,
  );
  return nominal.report || pass;
}

module.exports = { flhStraight, flhFolded, pipe, pipeNet, autoPaths, curve, lib, PIPE, FLH };
if (require.main === module) {
  const ref1 = readExport(path.join(__dirname, 'fixtures', 'flh_v1_export.txt'));
  const n1 = { L: FLH.L, V: `${FLH.Vrc} + ${FLH.Vtc / 1000}`, mouth: FLH.S2 };
  const ref2 = curve(
    pipeNet(),
    ref1.map((r) => r.f),
  );
  const n2 = { L: PIPE.L, V: PIPE.Vb, mouth: (PIPE.h * W) / 100 };
  let ok = true;
  console.log('1. FLH v1 drawn straight, against Hornresp (flh_v1_export.txt)');
  ok = check('a. path drawn from the throat', flhStraight(0), ref1, n1) && ok;
  ok = check('b. path drawn from the front chamber', flhStraight(-Dc / 2), ref1, n1) && ok;
  ok = check('c. automatic path', autoPaths(flhStraight(0)), ref1, n1) && ok;
  console.log(`2. closed pipe, driver ${PIPE.xd} mm from the closed end, against the pipe from its numbers`);
  ok = check('a. path drawn from the closed end', pipe(0.5), ref2, n2) && ok;
  ok = check('b. path from half a height short', pipe(PIPE.h / 2), ref2, n2) && ok;
  ok = check('c. automatic path', autoPaths(pipe(0)), ref2, n2) && ok;
  console.log('3. FLH v1 folded once, against the straight horn in Hornresp (shows the fold, no pass / fail)');
  check('a. path drawn down the middle', flhFolded(false), ref1, { ...n1, report: true });
  check('b. automatic path', flhFolded(true), ref1, { ...n1, report: true });
  console.log(ok ? 'All drawn cases match.' : 'Some drawn cases do not match.');
  process.exitCode = ok ? 0 : 1;
}
