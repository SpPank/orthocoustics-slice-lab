// Builds the single-file app: dist/SliceHornLab.html (open locally) and dist/artifact.html (web publish body)
const fs = require('fs'),
  path = require('path');
const root = __dirname;
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');

// ---- driver library: WinISD folder + Parts Express scrape (if present)
const lib = [];
const winisd = path.join(process.env.USERPROFILE || '', 'OneDrive', 'Documents', 'WinISD', 'drivers');
const num = (v, s = 1) => (v != null && v !== '' && isFinite(+v) && +v !== 0 ? +(+v * s).toPrecision(6) : undefined);
if (fs.existsSync(winisd)) {
  for (const f of fs.readdirSync(winisd)) {
    if (!/\.wdr$/i.test(f)) continue;
    const kv = {};
    fs.readFileSync(path.join(winisd, f), 'latin1')
      .split(/\r?\n/)
      .forEach((l) => {
        const m = /^([^=]+)=(.*)$/.exec(l);
        if (m) kv[m[1].trim()] = m[2].trim();
      });
    if (!num(kv.Fs) || !num(kv.Sd)) continue;
    const b = (kv.Brand || '').trim(),
      m = (kv.Model || f.replace(/\.wdr$/i, '')).trim();
    lib.push({
      k: `WinISD:${b} ${m}`,
      b,
      m,
      src: 'WinISD',
      Fs: num(kv.Fs),
      Qes: num(kv.Qes),
      Qms: num(kv.Qms),
      Vas: num(kv.Vas, 1000),
      Re: num(kv.Re),
      Le: num(kv.Le, 1000),
      Sd: num(kv.Sd, 1e4),
      Mms: num(kv.Mms, 1000),
      Bl: num(kv.BL),
      Xmax: num(kv.Xmax, 1000),
      Pe: num(kv.Pe),
      disp: num(kv.DVol, 1000) || undefined, // (the driver's own volume, L: taken off its chamber)
    });
  }
}
// traced side profiles from the technical drawings (tools/extract_profiles.py)
let PROF = {};
try {
  PROF = JSON.parse(fs.readFileSync(path.join(root, 'data', 'profiles.json'), 'utf8'));
} catch (e) {}
const sheetFiles = fs.existsSync(path.join(root, 'data', 'sheets'))
  ? fs.readdirSync(path.join(root, 'data', 'sheets'))
  : [];
const profFor = (rel) => {
  const p = rel && PROF[rel.split(String.fromCharCode(92)).join('/')];
  return p && p.ok && p.profile ? p.profile : undefined;
};
const peProf = (sku) => {
  if (!sku) return undefined;
  const mine = sheetFiles.filter((n) => n.startsWith(sku + '-')).sort();
  const f = mine.find((n) => /draw/i.test(n));
  if (f) return profFor('sheets/' + f);
  const sh = mine.find((n) => /spec-sheet/i.test(n));
  return sh ? profFor('sheets/' + sh) : undefined;
}; // Lavoce: the drawing is on the spec sheet
const pe = path.join(root, 'data', 'pe_drivers.json');
let peCount = 0;
if (fs.existsSync(pe)) {
  try {
    const peRows = JSON.parse(fs.readFileSync(pe, 'utf8'));
    for (const extra of ['pe_lavoce.json', 'pe_celestion.json', 'pe_beyma.json', 'pe_hifi.json']) {
      // more brands (Parts Express + spec sheets)
      const f = path.join(root, 'data', extra);
      if (fs.existsSync(f)) {
        try {
          peRows.push(...JSON.parse(fs.readFileSync(f, 'utf8')));
        } catch (e) {
          console.warn(extra + ' not readable:', e.message);
        }
      }
    }
    const peCountN = {};
    peRows.forEach((d) => {
      const n = d.brand + ' ' + d.model + '|' + d.source;
      peCountN[n] = (peCountN[n] || 0) + 1;
    });
    for (const d0 of peRows) {
      const d =
        peCountN[d0.brand + ' ' + d0.model + '|' + d0.source] > 1 &&
        d0.nominal_ohms &&
        !new RegExp('-' + d0.nominal_ohms + '$').test(d0.model)
          ? { ...d0, model: `${d0.model} ${d0.nominal_ohms}Ω` }
          : d0;
      if (!d.Fs || !d.Sd_cm2 || !(d.Qes || d.Qts) || !d.Re) continue;
      const tag = d.source === 'spec_sheet' ? 'PE spec sheet' : 'PE product page';
      const Qes = d.Qes || (d.Qts && d.Qms ? 1 / (1 / d.Qts - 1 / d.Qms) : undefined);
      lib.push({
        k: `PE:${d.brand} ${d.model}${d.source === 'spec_sheet' ? ' [sheet]' : ''}`,
        b: d.brand,
        m: d.model + (d.source === 'spec_sheet' ? ' (spec sheet)' : ''),
        src: tag,
        Fs: d.Fs,
        Qes,
        Qms: d.Qms,
        Vas: d.Vas_L,
        Re: d.Re,
        Le: d.Le_mH,
        Sd: d.Sd_cm2,
        Mms: d.Mms_g,
        Bl: d.Bl,
        Xmax: d.Xmax_mm,
        Pe: d.Pe_W,
        Z: d.nominal_ohms || undefined,
        Xlim: d.Xlim_mm || d.Xdamage_mm || undefined,
        XlimK: d.Xlim_mm ? 'Xlim' : d.Xdamage_mm ? 'Xdamage' : undefined,
        url: d.url,
        dims: d.dims || undefined,
        disp: (d.dims && d.dims.displacement_L) || d.displacement_L || undefined, // (from the spec sheet, L)
        size: d.size_in || undefined,
        hf: d.pe_category === 'tweeters' || undefined, // (a tweeter: under HF in the Size menu, with the compression drivers)
        prof: d.prof_file ? profFor(d.prof_file) : peProf(d.sku), // (prof_file: one traced from the maker's own drawing)
        mag: /neodymium|\bneo\b/i.test(d.pe_title || '')
          ? 'neo'
          : /ferrite/i.test(d.pe_title || '')
            ? 'ferrite'
            : undefined,
      });
      peCount++;
    }
  } catch (e) {
    console.warn('pe_drivers.json not readable yet:', e.message);
  }
}
// Passive radiators from Parts Express (data/pe_pr.json, read off each product page; tools/raw/pe_pr_scrape.json):
// a cone on its suspension with no motor (type 'pr': Bl 0, never driven). Listed under PR in the Size menu.
let prCount = 0;
try {
  const IN = 25.4,
    rows = JSON.parse(fs.readFileSync(path.join(root, 'data', 'pe_pr.json'), 'utf8'));
  for (const r of rows) {
    if (!r.Fs || !r.Sd_cm2 || !r.Qms || !(r.Mms_g || r.Vas_ft3)) continue;
    const outer = r.outer_in * IN;
    lib.push({
      k: `PE:Dayton Audio ${r.model}`,
      b: 'Dayton Audio',
      m: r.model,
      src: 'PE product page',
      type: 'pr',
      Fs: r.Fs,
      Qms: r.Qms,
      Vas: r.Vas_ft3 ? +(r.Vas_ft3 * 28.3168).toFixed(1) : undefined,
      Sd: r.Sd_cm2,
      Mms: r.Mms_g,
      Xmax: r.Xmax_mm,
      url: 'https://www.parts-express.com/' + r.slug,
      size: r.size_in,
      dims: {
        outer_dia: +outer.toFixed(1),
        cutout_dia: r.cutout_in ? +(r.cutout_in * IN).toFixed(1) : undefined,
        // (none listed: about as deep as its sister models, a quarter of its size and a bit)
        depth_total: r.depth_in ? +(r.depth_in * IN).toFixed(1) : +(outer * 0.27).toFixed(1),
        bolt_circle: r.bolt_in ? +(r.bolt_in * IN).toFixed(1) : undefined,
        bolt_count: r.holes || undefined,
      },
      mag: 'neo', // (drawn from its outline: no magnet)
      cc: /alumin/i.test(r.cone || '') ? { cone: 'd' } : undefined, // (an aluminium cone: a shallow dish, no dust cap)
    });
    prCount++;
  }
} catch (e) {
  console.warn('pe_pr.json not readable:', e.message);
}
// Manufacturer-site datasheets (Faital Pro / Eminence models not stocked by Parts Express)
const mfr = path.join(root, 'data', 'mfr_drivers.json');
let mfrCount = 0;
if (fs.existsSync(mfr)) {
  try {
    const seen = new Set(lib.map((d) => d.k));
    const rows = JSON.parse(fs.readFileSync(mfr, 'utf8'));
    const count = {};
    rows.forEach((d) => {
      const n = d.brand + ' ' + d.model;
      count[n] = (count[n] || 0) + 1;
    });
    for (const d of rows) {
      if (!d.Fs || !d.Sd_cm2 || !(d.Qes || d.Qts) || !d.Re) continue;
      // impedance versions share a model name: keep each one, labelled with its impedance
      const model = count[d.brand + ' ' + d.model] > 1 && d.nominal_ohms ? `${d.model} ${d.nominal_ohms}Ω` : d.model;
      const k = `MFR:${d.brand} ${model}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const Qes = d.Qes || (d.Qts && d.Qms ? 1 / (1 / d.Qts - 1 / d.Qms) : undefined);
      lib.push({
        k,
        b: d.brand,
        m: model + (d.discontinued ? ' (discontinued)' : ''),
        src: `${d.brand} datasheet`,
        Fs: d.Fs,
        Qes,
        Qms: d.Qms,
        Vas: d.Vas_L,
        Re: d.Re,
        Le: d.Le_mH,
        Sd: d.Sd_cm2,
        Mms: d.Mms_g,
        Bl: d.Bl,
        Xmax: d.Xmax_mm,
        Pe: d.Pe_W,
        Z: d.nominal_ohms || undefined,
        Xlim: d.Xlim_mm || d.Xdamage_mm || undefined,
        XlimK: d.Xlim_mm ? 'Xlim' : d.Xdamage_mm ? 'Xdamage' : undefined,
        url: d.url,
        dims: d.dims || undefined,
        disp: (d.dims && d.dims.displacement_L) || d.displacement_L || undefined, // (from the spec sheet, L)
        size: d.size_in || undefined,
        mag: d.mag || undefined,
        // a cone with a compression driver through its middle: 'co' coaxial, 'tri' triaxial (its MF and HF units'
        // published figures in tri); the cone is the driver the app solves, the Coax size filter lists it too
        cx: d.coaxial === 'triaxial' ? 'tri' : d.coaxial === 'mount' ? 'mt' : d.coaxial ? 'co' : undefined, // (mt: a mount for a screw-on 1" one)
        tri: d.triaxial || undefined,
        cdk: d.cd_key || undefined, // (the compression driver through its middle: a library key, its own model)
        cxCov: d.cd_cov || undefined, // (and its coverage, horizontal x vertical, degrees)
        prof:
          d.prof ||
          (d.prof_file ? profFor(d.prof_file) : undefined) ||
          (d.drawing_file ? profFor('sheets_mfr/' + path.basename(d.drawing_file)) : undefined),
      }); // d.prof: an outline read off the drawing by hand
      mfrCount++;
    }
  } catch (e) {
    console.warn('mfr_drivers.json not readable yet:', e.message);
  }
}
// Datasheet dimensions for drivers whose source has none (data/dims_overrides.json)
try {
  const ov = JSON.parse(fs.readFileSync(path.join(root, 'data', 'dims_overrides.json'), 'utf8'));
  for (const d of lib)
    if (ov[d.k]) {
      const o = { ...ov[d.k] };
      delete o._source;
      d.dims = { ...(d.dims || {}), ...o };
    }
} catch (e) {}
// Impedance variants of the same driver share one frame: borrow a traced outline from a sibling (same brand, same base
// model, same frame diameter and depth) when an entry has none of its own.
{
  const base = (d) =>
    (d.b || '') +
    '|' +
    String(d.m || '')
      .replace(/\s*\(spec sheet\)|\s*\(discontinued\)/g, '')
      .replace(/\s*\d+\s*Ω$/, '')
      .replace(/-(4|8|16)$/, '')
      .trim()
      .toUpperCase();
  const fit = (a, b) =>
    !a.dims ||
    !b.dims ||
    ((!a.dims.outer_dia || !b.dims.outer_dia || Math.abs(a.dims.outer_dia - b.dims.outer_dia) < 3) &&
      (!a.dims.depth_total || !b.dims.depth_total || Math.abs(a.dims.depth_total - b.dims.depth_total) < 4));
  const withProf = new Map();
  for (const d of lib)
    if (d.prof) {
      const k = base(d);
      if (!withProf.has(k)) withProf.set(k, []);
      withProf.get(k).push(d);
    }
  let shared = 0;
  for (const d of lib)
    if (!d.prof) {
      const sib = (withProf.get(base(d)) || []).find((q) => fit(d, q));
      if (sib) {
        d.prof = sib.prof;
        shared++;
      }
    }
  console.log(`outlines shared between impedance variants: ${shared}`);
}
// horns and compression drivers (data/horns.json): the drivers join the library, the horns go in a list of their own
let hornJs = '',
  cdCount = 0;
try {
  const hj = JSON.parse(fs.readFileSync(path.join(root, 'data', 'horns.json'), 'utf8'));
  const hornK = new Map((hj.horns || []).map((h) => [h.k, h])),
    drvK = new Map((hj.drivers || []).map((d) => [d.k, d]));
  for (const d of hj.drivers || []) lib.push({ ...d, hide: true }); // the bare driver: older designs still find it, the list shows its pairings
  for (const c of hj.combos || []) {
    // each driver + horn pairing is a driver of its own
    const d = drvK.get(c.driver),
      h = hornK.get(c.horn);
    if (!d || !h) {
      console.warn('combo not found:', c);
      continue;
    }
    lib.push({
      ...d,
      k: `${d.k} + ${h.k}`,
      m: `${d.m} + ${h.b === d.b ? '' : h.b.replace(/ Audio$/, '') + ' '}${h.m}`,
      horn: h.k,
      base: d.k,
      src: `${d.src}; horn: ${h.src}`,
    });
    cdCount++;
  }
  hornJs = 'window.HORN_LIB=' + JSON.stringify(hj.horns || []) + ';';
} catch (e) {
  console.warn('no horns.json:', e.message);
}
// The second "(spec sheet)" copy of a driver is left out of the list (hidden: older designs and presets that use it
// still find it). Where the spec sheet is the only entry under a name, it stays, under the plain name.
{
  const SHEET = /\s*\(spec sheet\)/i,
    name = (d, m) => `${d.b} ${m}`.toLowerCase(),
    plain = new Set(lib.filter((d) => !SHEET.test(d.m || '')).map((d) => name(d, d.m)));
  let hidden = 0;
  for (const d of lib) {
    if (!SHEET.test(d.m || '')) continue;
    const m = d.m.replace(SHEET, '');
    if (plain.has(name(d, m))) {
      d.hide = true;
      hidden++;
    } else d.m = m;
  }
  console.log(`spec-sheet copies hidden from the list: ${hidden}`);
}
for (const d of lib) for (const k of Object.keys(d)) if (d[k] === undefined) delete d[k];
let defJs = '';
try {
  const dd = JSON.parse(fs.readFileSync(path.join(root, 'data', 'default_design.json'), 'utf8'));
  defJs = 'window.DEFAULT_PROJECT=' + JSON.stringify(dd) + ';';
} catch (e) {
  console.warn('no default_design.json:', e.message);
}
// whole designs kept as presets (data/presets/<key>.json, picked by that key in Start from)
try {
  const dir = path.join(root, 'data', 'presets'),
    all = {};
  for (const f of fs.readdirSync(dir))
    if (f.endsWith('.json')) all[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8'));
  defJs += 'window.PRESET_DESIGNS=' + JSON.stringify(all) + ';';
} catch (e) {
  console.warn('no data/presets:', e.message);
}
let npcJs = ''; // dancers for the NPC mics: joint paths exported from Blender (data/npc_*.json)
try {
  const rdc = (f) => JSON.parse(fs.readFileSync(path.join(root, 'data', f), 'utf8'));
  npcJs =
    'window.NPC_CLIPS=' +
    JSON.stringify({
      dance01f03: rdc('npc_dance01_flavor03.json'),
      dance01f01: rdc('npc_dance01_flavor01.json'),
      couchM01: rdc('npc_couch_m01.json'),
      couchM02: rdc('npc_couch_m02.json'),
    }) +
    ';';
} catch (e) {
  console.warn('no NPC clip:', e.message);
}
// The manufacturers' published response and impedance curves (data/driver_curves.json, traced from their graphs or
// read from their files by tools/chartdig.py and the brand runners): {"brand|model|ohms": {fr: [k0, [dB...]] at
// 1/24 octave from 1000 * 2^(k0/24) Hz, z: [k0, [ohm...]] at 1/12 octave, ref, src}}
try {
  const cur = JSON.parse(fs.readFileSync(path.join(root, 'data', 'driver_curves.json'), 'utf8'));
  const base = (m) =>
    String(m || '')
      .replace(/\s*\((spec sheet|discontinued)\)/g, '')
      .replace(/\s+\d+(\.\d+)?Ω$/, '')
      .trim();
  let n = 0;
  for (const d of lib) {
    const c = cur[`${d.b}|${base(d.m)}|${d.Z}`];
    if (!c) continue;
    if (c.fr) d.fr = c.fr;
    if (c.z) d.zc = c.z;
    d.frRef = c.ref || undefined;
    d.frSrc = c.src || undefined;
    // the semi-inductance voice coil fitted to that impedance curve: in the Model panel, off until ticked
    if (c.semi && !d.adv) {
      const { Rep, Leb, Le2, Ke, Rss } = c.semi;
      d.adv = {
        Rep,
        Leb,
        Le2,
        Ke,
        Rss,
        semi: false,
        from: `fit to the published impedance curve (${c.semi.err_db} dB rms)`,
      };
    }
    n++;
  }
  // the same drivers spelled differently (the WinISD library: "B&C Speakers", "TangBand", "B&C 15DS100", no nominal
  // impedance): brand and model compared without spaces, punctuation or a trailing Speakers / Audio / Pro, the
  // impedance from the file's Re; an ambiguous match is left out. They get the curves, not the voice-coil fit (made
  // with the catalog row's own T/S).
  const norm = (s) =>
      String(s || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, ''),
    bnorm = (b) => norm(b).replace(/(SPEAKERS|AUDIO|PRO)$/, ''),
    mnorm = (b, m) => {
      const k = norm(base(m));
      for (const p of [norm(b), bnorm(b)])
        if (p && k.startsWith(p) && k.length > p.length + 1) return k.slice(p.length);
      return k;
    },
    ohmOf = (d) => d.Z || (d.Re > 0 ? (d.Re < 4.3 ? 4 : d.Re < 9 ? 8 : 16) : undefined);
  const fuzzy = new Map();
  for (const [k, c] of Object.entries(cur)) {
    const [b, m, z] = k.split('|');
    const fk = `${bnorm(b)}|${mnorm(b, m)}|${z}`;
    fuzzy.set(fk, fuzzy.has(fk) && fuzzy.get(fk) !== c ? null : c);
  }
  let nf = 0;
  for (const d of lib) {
    if (d.fr || d.zc) continue;
    const c = fuzzy.get(`${bnorm(d.b)}|${mnorm(d.b, d.m)}|${ohmOf(d)}`);
    if (!c) continue;
    if (c.fr) d.fr = c.fr;
    if (c.z) d.zc = c.z;
    d.frRef = c.ref || undefined;
    d.frSrc = c.src || undefined;
    nf++;
  }
  console.log(`manufacturer curves: ${n} drivers, ${nf} more matched by name (WinISD library)`);
} catch (e) {
  if (e.code !== 'ENOENT') console.warn('driver_curves.json:', e.message);
}
// Each driver's cone and dust cap as its product photos show them (data/cone_caps.json, measured by
// tools/conecap.py): {"brand|model": {so, sr, cone: 's' straight / 'c' curved, cap, ch, zc, wz, zw, plug, zp, vc, ...}} (mm;
// see coneShape in src/app/02-library.js). Every impedance version of a model shares it; the WinISD library's
// spellings match by name as the curves do. Drivers without one are drawn with a generic cone.
try {
  const cc = JSON.parse(fs.readFileSync(path.join(root, 'data', 'cone_caps.json'), 'utf8'));
  const KEEP = ['so', 'sr', 'cone', 'cap', 'ch', 'zc', 'wz', 'zw', 'plug', 'zp', 'vc'];
  const pick = (c) => {
    const o = {};
    for (const k of KEEP) if (c[k] != null) o[k] = c[k];
    return o;
  };
  const base = (m) =>
      String(m || '')
        .replace(/\s*\((spec sheet|discontinued)\)/g, '')
        .replace(/\s+\d+(\.\d+)?Ω$/, '')
        .trim(),
    norm = (s) =>
      String(s || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, ''),
    bnorm = (b) => norm(b).replace(/(SPEAKERS|AUDIO|PRO)$/, ''),
    // (the model without the brand in front, nor an impedance version's -4 / -8 / -16 at the end)
    mnorm = (b, m) => {
      let k = norm(base(m).replace(/[-\s](4|8|16)(\s*ohms?)?$/i, ''));
      for (const p of [norm(b), bnorm(b)])
        if (p && k.startsWith(p) && k.length > p.length + 1) {
          k = k.slice(p.length);
          break;
        }
      return k;
    };
  const exact = new Map(),
    fuzzy = new Map(),
    bare = new Map(); // (a WinISD file with no brand: the model alone, when only one brand has it)
  for (const [k, c] of Object.entries(cc)) {
    if (k.startsWith('_')) continue;
    const [b, m] = k.split('|');
    exact.set(`${b}|${base(m)}`, c);
    const fk = `${bnorm(b)}|${mnorm(b, m)}`,
      mk = mnorm(b, m);
    fuzzy.set(fk, fuzzy.has(fk) && fuzzy.get(fk) !== c ? null : c);
    bare.set(mk, bare.has(mk) && bare.get(mk) !== c ? null : c);
  }
  let n = 0;
  for (const d of lib) {
    if (d.type === 'cd' || d.type === 'coax' || d.type === 'pr') continue; // (a passive radiator: its own shape, below)
    const c =
      exact.get(`${d.b}|${base(d.m)}`) ||
      fuzzy.get(`${bnorm(d.b)}|${mnorm(d.b, d.m)}`) ||
      (!d.b && mnorm('', d.m).length > 4 ? bare.get(mnorm('', d.m)) : null);
    if (!c) continue;
    d.cc = pick(c);
    n++;
  }
  console.log(`cones and caps from photos: ${n} of ${lib.filter((d) => d.type !== 'cd').length} drivers`);
} catch (e) {
  if (e.code !== 'ENOENT') console.warn('cone_caps.json:', e.message);
}
// drivers' and horns' net weights, from the makers' spec sheets (data/weights.json): the cabinet's estimated weight
let kgJs = '';
try {
  const w = JSON.parse(fs.readFileSync(path.join(root, 'data', 'weights.json'), 'utf8')),
    o = {};
  for (const [k, v] of Object.entries(w)) if (v && v.kg > 0) o[k] = v.kg;
  kgJs = 'window.PART_KG=' + JSON.stringify(o) + ';';
} catch (e) {
  console.warn('no weights.json:', e.message);
}
const libJs = 'window.DRIVER_LIB=' + JSON.stringify(lib) + ';' + hornJs + defJs + npcJs + kgJs;

// ---- the app: src/app/NN-*.js joined in file-name order inside one function, so they share one scope (see
// ARCHITECTURE.md). dist/app.js keeps the joined copy for debugging.
const appFiles = fs
  .readdirSync(path.join(root, 'src', 'app'))
  .filter((f) => /^\d\d-.*\.js$/.test(f))
  .sort();
const appJs =
  '/* Orthocoustics Slice Lab — editor + charts. Depends on HornCore, HornGeom, Horn3D, DRIVER_LIB. Built from src/app/*.js. */\n' +
  "(function () {\n  'use strict';\n" +
  appFiles.map((f) => `// ==== src/app/${f}\n` + rd('src/app/' + f)).join('\n') +
  '})();\n';

const page = rd('src/template.html')
  .replace('/*CSS*/', () => rd('src/style.css'))
  .replace('/*LIB*/', () => libJs)
  .replace('/*CORE*/', () => rd('src/core.js'))
  .replace('/*GEOM*/', () => rd('src/geom.js'))
  .replace('/*V3D*/', () => rd('src/view3d.js'))
  .replace('/*NURBS3D*/', () => rd('src/nurbs3d.js'))
  .replace('/*APP*/', () => appJs);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist', 'app.js'), appJs);
fs.writeFileSync(path.join(root, 'dist', 'artifact.html'), page);
fs.writeFileSync(path.join(root, 'dist', 'driver_lib.json'), JSON.stringify(lib)); // the same library, for other local tools
const full =
  '<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">\n' +
  page.replace(/<div class="app">/, '</head>\n<body>\n<div class="app">') +
  '\n</body>\n</html>\n';
fs.writeFileSync(path.join(root, 'SliceHornLab.html'), full);
fs.writeFileSync(path.join(root, 'index.html'), full); // GitHub Pages entry point
console.log(`drawing profiles: ${lib.filter((d) => d.prof).length}`);
console.log(
  `built: ${lib.length} drivers (${peCount} from Parts Express, ${prCount} passive radiators, ${mfrCount} from manufacturer sites, ${cdCount} compression drivers), ${(full.length / 1024).toFixed(0)} KB`,
);
