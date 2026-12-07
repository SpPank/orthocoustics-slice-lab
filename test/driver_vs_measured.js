// The model against a real measurement: B&C 15DS115-4 on its own (an infinite baffle, 2 V, 1 m), from the library's
// spec-sheet Thiele-Small values, against B&C's measured curve from the same spec sheet (digitized:
// D:\Speaker Building\B&C 15DS115 6th order\bc_measured_digitized.csv). Run: node test/driver_vs_measured.js
'use strict';
const fs = require('fs'),
  path = require('path');
const H = require('../src/core.js').HornCore;
const lib = JSON.parse(fs.readFileSync(path.join(__dirname, '../data/pe_drivers.json'), 'utf8'));
const L = Array.isArray(lib) ? lib : lib.drivers;
const e = L.find((d) => d.model === '15DS115' && d.nominal_ohms === 4);
const ts = {
  Fs: e.Fs,
  Qes: e.Qes,
  Qms: e.Qms,
  Vas: e.Vas_L,
  Re: e.Re,
  Le: e.Le_mH,
  Sd: e.Sd_cm2,
  Mms: e.Mms_g,
  Bl: e.Bl,
};
const drv = H.tsToDriver(ts);
const meas = fs
  .readFileSync('D:/Speaker Building/B&C 15DS115 6th order/bc_measured_digitized.csv', 'utf8')
  .split(/\r?\n/)
  .filter((l) => /^\d/.test(l))
  .map((l) => l.split(',').map(Number));

// an infinite baffle: the front radiates into half space, the back into a closed volume big enough not to matter
const net = (mode) => ({
  space: 1,
  eg: 2.0,
  splMode: mode,
  nodes: ['f', 'r'],
  ducts: [],
  chambers: [{ node: 'r', V: 1e3 }],
  radiators: [{ node: 'f', S: e.Sd_cm2 / 1e4, label: 'cone' }],
  drivers: [{ front: 'f', rear: 'r', d: drv, n: 1 }],
  lumped: [],
});
const P = { power: H.prepare(net()), pressure: H.prepare(net('pressure')) };
const spl = (Pp, f) => 20 * Math.log10(H.abs(H.solveAt(Pp, f).pff) / 2e-5);
const bandRows = meas.filter(([f]) => f >= 30 && f <= 600);
const d = { power: [], pressure: [] };
for (const [f, m] of bandRows) for (const k of ['power', 'pressure']) d[k].push({ f, m, s: spl(P[k], f) });
console.log(
  `B&C 15DS115-4 (Fs ${e.Fs}, Qts ${((e.Qes * e.Qms) / (e.Qes + e.Qms)).toFixed(3)}, Sd ${e.Sd_cm2} cm2, Re ${e.Re}, Le ${e.Le_mH} mH), 2 V / 1 m, infinite baffle; ${bandRows.length} measured points 30-600 Hz`,
);
for (const k of ['pressure', 'power']) {
  const rows = d[k],
    off = rows.reduce((a, r) => a + (r.m - r.s), 0) / rows.length;
  const sh = rows.map((r) => r.m - r.s - off),
    rms = Math.sqrt(sh.reduce((a, v) => a + v * v, 0) / sh.length),
    worst = rows[sh.reduce((b, v, i) => (Math.abs(v) > Math.abs(sh[b]) ? i : b), 0)];
  console.log(
    `  ${k === 'pressure' ? 'on-axis pressure' : 'power response (Hornresp)'}: level offset measured - model ${off.toFixed(2)} dB; shape after that: ${rms.toFixed(2)} dB rms, worst ${(worst.m - worst.s - off).toFixed(2)} dB at ${worst.f.toFixed(0)} Hz`,
  );
}
console.log('  f (Hz)   measured   model (pressure)   difference');
for (const f of [40, 60, 80, 100, 150, 200, 300, 400, 500, 600]) {
  const r = d.pressure.reduce((b, q) => (Math.abs(q.f - f) < Math.abs(b.f - f) ? q : b));
  console.log(
    `  ${r.f.toFixed(0).padStart(6)}   ${r.m.toFixed(1).padStart(8)}   ${r.s.toFixed(1).padStart(16)}   ${(r.m - r.s).toFixed(1).padStart(10)}`,
  );
}
