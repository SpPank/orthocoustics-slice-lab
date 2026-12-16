// A passive radiator box against Hornresp's own results for the same numbers: a Dayton RSS315HFA-8 in 50 L with
// one RSS315-PR, 2.83 V, 2 pi, the box lumped ("masked"). The record is test/fixtures/pr_rss315_50L_record.txt
// (imported, then Ctrl + double-click on Fr to make it a passive radiator: Sp1 506.70, Mmp 286.84, Cmp 1.91E-04,
// Rmp 8.26, which Hornresp's record format can't hold); its Acoustical Power chart data is
// test/fixtures/pr_rss315_50L_export.txt. The app's network for it: the woofer and the passive radiator, each a
// cone between the box and the air, the radiator with no motor (Bl 0) and never driven.
const fs = require('fs');
const path = require('path');
const H = require('../src/core.js').HornCore;
const ref = fs
  .readFileSync(path.join(__dirname, 'fixtures', 'pr_rss315_50L_export.txt'), 'utf8')
  .split(/\r?\n/)
  .filter((l) => /^\d/.test(l))
  .map((l) => {
    const v = l.split('\t').map(Number);
    return { f: v[0], spl: v[4], ze: v[5], xd: v[6] };
  });
const woofer = { Sd: 506.7, Bl: 18, Cms: 2.65e-4, Rms: 10.82, Mmd: 180.84, Le: 1.56, Re: 6.5 };
const pr = { Sd: 506.7, Bl: 0, Cms: 1.91e-4, Rms: 8.26, Mmd: 286.84, Le: 0, Re: 1, pr: true };
const net = {
  space: 1,
  eg: 2.83,
  nodes: ['box'],
  drivers: [
    { front: 'air', rear: 'box', d: woofer },
    { front: 'air', rear: 'box', d: pr, drive: 0, pr: true },
  ],
  chambers: [{ node: 'box', V: 0.05 }],
  radiators: [],
  ducts: [],
  lumped: [],
};
const P = H.prepare(net),
  bands = [
    [10, 200],
    [200, 1000],
    [1000, 20000],
  ];
for (const [f0, f1] of bands) {
  let eS = 0,
    eZ = 0,
    eX = 0,
    w = null;
  for (const r of ref.filter((q) => q.f >= f0 && q.f < f1)) {
    const s = H.solveAt(P, r.f),
      spl = 20 * Math.log10(H.abs(s.pff) / 2e-5),
      ze = H.abs(s.Zin),
      xd = H.abs(s.drv[0].x) * 1000 * Math.SQRT2,
      dS = spl - r.spl;
    eS = Math.max(eS, Math.abs(dS));
    eZ = Math.max(eZ, (Math.abs(ze - r.ze) / r.ze) * 100);
    if (r.xd > 0.01) eX = Math.max(eX, (Math.abs(xd - r.xd) / r.xd) * 100);
    if (!w || Math.abs(dS) > Math.abs(w.dS)) w = { f: r.f, dS, spl, ref: r.spl };
  }
  console.log(
    `PR box ${f0}-${f1} Hz: max |dSPL| ${eS.toFixed(3)} dB, max dZe ${eZ.toFixed(2)} %, max dXd ${eX.toFixed(2)} %` +
      `  (worst SPL @ ${w.f.toFixed(1)} Hz: ${w.spl.toFixed(2)} vs Hornresp ${w.ref.toFixed(2)})`,
  );
}
