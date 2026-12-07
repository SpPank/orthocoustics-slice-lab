// The cone and dust cap the app draws for each driver, for checking them against the photos (tools/conecap_run.py
// check): the app's own coneShape and driverDims (src/app/02-library.js) run on the built library.
//   node tools/conecap_shape.js <keys.json> <out.json> [<cone caps.json>]
//   keys.json: [{"key": model key, "entry": a library key}]  ->  out.json: {key: {rimZ, cone: [[r, z from the
//   frame's front face], ...], plug, own}}
const fs = require('fs'),
  path = require('path');
const root = path.join(__dirname, '..');
const src = fs.readFileSync(path.join(root, 'src', 'app', '02-library.js'), 'utf8');
const fnText = (name) => {
  const i = src.indexOf('function ' + name + '(');
  let j = src.indexOf('{', i),
    depth = 0;
  for (; j < src.length; j++) {
    if (src[j] === '{') depth++;
    else if (src[j] === '}' && --depth === 0) break;
  }
  return src.slice(i, j + 1);
};
const lib = JSON.parse(fs.readFileSync(path.join(root, 'tools', 'raw', 'cc', 'lib.json'), 'utf8'));
// (the cone and cap data: a file named on the command line, else data/cone_caps.json as it is now)
const cc = (() => {
  try {
    return JSON.parse(fs.readFileSync(process.argv[4] || path.join(root, 'data', 'cone_caps.json'), 'utf8'));
  } catch (e) {
    return {};
  }
})();
const MAP = new Map(lib.map((d) => [d.k, d]));
const make = new Function(
  'specOf',
  fnText('driverDims') + '\n' + fnText('coneShape') + '\nreturn {driverDims, coneShape};',
);
const [keysFile, outFile] = process.argv.slice(2);
const out = {};
for (const { key, entry } of JSON.parse(fs.readFileSync(keysFile, 'utf8'))) {
  const s0 = MAP.get(entry);
  if (!s0) continue;
  const s = { ...s0, cc: cc[key] || s0.cc }; // (the data file as it is now, before a rebuild)
  const { driverDims, coneShape } = make((k) => (k === entry ? s : null));
  const dm = driverDims(entry);
  // as driverLocal (13-drawing.js) places it, front mounted without a traced outline
  const fl = Math.max(4, dm.flange * 0.6),
    rimZ = fl + 4,
    span = dm.depth - 4 - dm.magDepth;
  const cs = coneShape(s, dm, rimZ, span - dm.depth * 0.12, Math.max(8, span));
  const f = (a) => a && a.map(([r, z]) => [r, z + rimZ]);
  out[key] = {
    rimZ,
    r0: dm.cone / 2,
    rO: cs.rO,
    rI: cs.rI,
    rC: cs.rC,
    rings: cs.rings,
    cone: f(cs.cone),
    plug: f(cs.plug),
    own: cs.own,
    zN: cs.zN + rimZ,
  };
}
fs.writeFileSync(outFile, JSON.stringify(out));
