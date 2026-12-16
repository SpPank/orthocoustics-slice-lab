// src/app/19-driver-import.js: Driver import (WinISD, Hornresp, spec-sheet PDF or text via pdf.js), opening a design
// file, exports (DXF, cut list, report, CSV).
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ======================= driver import (WinISD / Hornresp / spec-sheet PDF or text) =======================
const USER_KEY = 'shl.userDrivers';
function loadUserDrivers() {
  try {
    return JSON.parse(LS.get(USER_KEY) || '[]');
  } catch (e) {
    return [];
  }
}
function registerUser(d) {
  d.user = true;
  const i = LIB.findIndex((x) => x.k === d.k);
  if (i >= 0) LIB[i] = d;
  else LIB.push(d);
  LIBMAP.set(d.k, d);
}
const num = (v) => {
  if (v == null) return undefined;
  const x = parseFloat(String(v).replace(',', '.'));
  return isFinite(x) ? x : undefined;
};
function draftFromWdr(text) {
  const w = parseWdr(text);
  if (!w) return null;
  return {
    brand: w.b,
    model: w.m,
    Fs: w.Fs,
    Re: w.Re,
    Le: w.Le,
    Qms: w.Qms,
    Qes: w.Qes,
    Vas: w.Vas,
    Sd: w.Sd,
    Mms: w.Mms,
    Bl: w.Bl,
    Xmax: w.Xmax,
    Pe: w.Pe,
    from: 'WinISD .wdr',
  };
}
function draftFromHornresp(text, fname) {
  const kv = {};
  text.split(/\r?\n/).forEach((l) => {
    const m = /^\s*([A-Za-z][A-Za-z0-9' ]*?)\s*=\s*([-+0-9.Ee]+)\s*$/.exec(l);
    if (m && !(m[1].trim() in kv)) kv[m[1].trim()] = +m[2];
  });
  if (!(kv.Sd > 0 && kv.Bl > 0 && kv.Cms > 0 && kv.Mmd > 0 && kv.Re > 0)) return null;
  const ts = HC.driverToTS({
    Sd: kv.Sd,
    Bl: kv.Bl,
    Cms: kv.Cms,
    Rms: kv.Rms || 1,
    Mmd: kv.Mmd,
    Re: kv.Re,
    Le: kv.Le || 0,
  });
  // advanced sections: in both Hornresp record and driver files the order is Re', Leb, Le, Ke, Rss, then Rms, Ams
  const seq = [];
  text.split(/\r?\n/).forEach((l) => {
    const mm = /^\s*([A-Za-z][A-Za-z0-9' -]*?)\s*=\s*([-+0-9.Ee]+)\s*$/.exec(l);
    if (mm) seq.push([mm[1].trim(), +mm[2]]);
  });
  const ia = seq.findIndex((q) => q[0] === "Re'");
  const after = (name, from) => {
    for (let i = from; i < seq.length; i++) if (seq[i][0] === name) return [seq[i][1], i];
    return [undefined, from];
  };
  let adv;
  if (ia >= 0) {
    const [Rep, i1] = [seq[ia][1], ia],
      [Leb, i2] = after('Leb', i1),
      [Le2, i3] = after('Le', i2),
      [Ke, i4] = after('Ke', i3),
      [Rss, i5] = after('Rss', i4),
      [Rms2, i6] = after('Rms', i5),
      [Ams] = after('Ams', i6);
    const flag = (re) => {
      const mm = re.exec(text);
      return mm ? +mm[1] === 1 : null;
    };
    const semiFlag = flag(/Semi-?Inductance(?: Model Flag)?\s*=\s*([01])/i),
      fddFlag = flag(/(?:Damping Model Flag|^\s*Damping)\s*=\s*([01])/im);
    adv = {
      Rep,
      Leb,
      Le2,
      Ke,
      Rss,
      Rms2,
      Ams,
      semi: semiFlag != null ? semiFlag : Rep > 0 && (Ke > 0 || Le2 > 0 || Leb > 0),
      fdd: fddFlag != null ? fddFlag : Ams > 0,
    };
    if (!(adv.semi || adv.fdd) && !(Rep > 0 || Ams > 0)) adv = undefined;
  }
  const cm = /^\s*Comment\s*=\s*(.+)$/m.exec(text),
    first = text.split(/\r?\n/).find((l) => l.trim() && !/=/.test(l));
  const name = (cm && cm[1].trim()) || (first && first.trim()) || fname.replace(/\.[^.]+$/, '');
  return {
    brand: '',
    model: name,
    Fs: +ts.Fs.toFixed(2),
    Re: kv.Re,
    Le: kv.Le,
    Qms: +ts.Qms.toFixed(3),
    Qes: +ts.Qes.toFixed(3),
    Vas: +ts.Vas.toFixed(1),
    Sd: kv.Sd,
    Mms: +ts.Mms.toFixed(2),
    Bl: kv.Bl,
    Xmax: kv.Xmax,
    Pe: kv.Pmax,
    from: 'Hornresp',
    ...(adv
      ? {
          Rep: adv.Rep,
          Leb: adv.Leb,
          Le2: adv.Le2,
          Ke: adv.Ke,
          Rss: adv.Rss,
          Rms2: adv.Rms2,
          Ams: adv.Ams,
          semi: adv.semi,
          fdd: adv.fdd,
        }
      : {}),
    notes: ['Fs, Qms, Qes, Vas and Mms worked out from Hornresp’s Sd, Bl, Cms, Rms, Mmd.'].concat(
      adv && (adv.semi || adv.fdd)
        ? [
            `Advanced model imported: ${[adv.semi && 'semi-inductance', adv.fdd && 'frequency-dependent damping'].filter(Boolean).join(' + ')}.`,
          ]
        : [],
    ),
  };
}
/** Pick a T/S table out of spec-sheet text (PDF text layer or pasted). Units are converted; every value goes to review. */
function draftFromSpecText(text, fname) {
  const T = text.replace(/\u00a0/g, ' ').replace(/[ \t]+/g, ' ');
  const N = '([0-9]+(?:[.,][0-9]+)?)';
  const find = (re) => {
    const m = re.exec(T);
    return m ? m : null;
  };
  const d = { from: 'spec sheet', notes: [] };
  let m;
  if (
    (m = find(
      new RegExp(
        '\\b(?:Fs|F\\s?s|Resonan(?:ce|t) frequency|Free air resonance)\\b[^0-9\\n]{0,40}?' + N + '\\s*Hz',
        'i',
      ),
    ))
  )
    d.Fs = num(m[1]);
  if (
    (m = find(
      new RegExp(
        '\\b(?:Re|R\\s?e|DC resistance|D\\.?C\\.? resistance)\\b[^0-9\\n]{0,30}?' + N + '\\s*(?:Ω|ohms?|Ohm)',
        'i',
      ),
    ))
  )
    d.Re = num(m[1]);
  if ((m = find(new RegExp('\\bQ\\s?ms\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qms = num(m[1]);
  if ((m = find(new RegExp('\\bQ\\s?es\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qes = num(m[1]);
  if ((m = find(new RegExp('\\bQ\\s?ts\\b[^0-9\\n]{0,20}?' + N, 'i')))) d.Qts = num(m[1]);
  if (
    (m = find(
      new RegExp(
        '\\bV\\s?as\\b[^0-9\\n]{0,40}?' +
          N +
          '\\s*(l\\b|lt|lit(?:er|re)s?|dm3|dm³|dm\\b|ft3|ft³|ft\\b|cu\\.?\\s*ft|cubic\\s*f|m3|m³)',
        'i',
      ),
    ))
  ) {
    // bare dm/ft: superscript 3 split off by the PDF
    const v = num(m[1]),
      u = m[2].toLowerCase();
    d.Vas = /ft|cubic/.test(u) ? v * 28.3168 : /m3|m³/.test(u) && !/dm/.test(u) ? v * 1000 : v;
  }
  if (
    (m = find(
      new RegExp(
        '\\b(?:Sd|S\\s?d|Effective (?:piston|radiating|cone) area|Piston area)\\b[^0-9\\n]{0,40}?' +
          N +
          '\\s*(cm2|cm²|cm\\^2|cm\\b|sq\\.?\\s*cm|m2|m²|in2|in²|sq\\.?\\s*in)',
        'i',
      ),
    ))
  ) {
    // bare cm: superscript 2 split off
    const v = num(m[1]),
      u = m[2].toLowerCase();
    d.Sd = /in/.test(u) ? v * 6.4516 : /cm/.test(u) ? v : v * 1e4;
  }
  // subscripted labels (B&C: big "V"/"S", small "as"/"d" on another baseline): fall back to the unit
  if (
    d.Vas == null &&
    (m = find(new RegExp('\\bV(?:\\s*as)?\\b[^0-9\\n]{0,12}?' + N + '\\s*(dm3|dm³|lit(?:er|re)s?|ft3|ft³)', 'i')))
  ) {
    const v = num(m[1]);
    d.Vas = /ft/i.test(m[2]) ? v * 28.3168 : v;
  }
  if (
    d.Sd == null &&
    (m = find(new RegExp('\\bS(?:\\s*d)?\\b[^0-9\\n]{0,12}?' + N + '\\s*(cm2|cm²|m2|m²|in2|in²)', 'i')))
  ) {
    const v = num(m[1]),
      u = m[2].toLowerCase();
    d.Sd = /in/.test(u) ? v * 6.4516 : /cm/.test(u) ? v : v * 1e4;
  }
  if (
    (m = find(new RegExp('\\b(?:Mms|M\\s?ms|Moving mass)\\b[^0-9\\n]{0,40}?' + N + '\\s*(kg|g\\b|gr|grams?)', 'i')))
  ) {
    const v = num(m[1]);
    d.Mms = /kg/i.test(m[2]) ? v * 1000 : v;
  }
  if (
    (m = find(
      new RegExp(
        '\\b(?:BL|B\\s?L|Bl|B\\s?x\\s?L|Force factor)\\b[^0-9\\n]{0,40}?' + N + '\\s*(?:T\\s?[·.x*]?\\s?m|Tm|N/A|Wb/m)',
        'i',
      ),
    ))
  )
    d.Bl = num(m[1]);
  if (
    (m = find(new RegExp('\\b(?:Le|L\\s?e|Voice coil inductance|Inductance)\\b[^0-9\\n]{0,40}?' + N + '\\s*mH', 'i')))
  )
    d.Le = num(m[1]);
  if (
    (m = find(
      new RegExp('\\b(?:X\\s?max|Maximum linear excursion|Linear excursion)\\b[^0-9\\n]{0,50}?' + N + '\\s*mm', 'i'),
    ))
  )
    d.Xmax = num(m[1]);
  if (
    (m = find(
      new RegExp(
        '(?:AES|continuous|nominal|rated|RMS)\\s*power(?:\\s*handling)?(?:\\s*\\([^)]*\\))?[^0-9\\n]{0,40}?' +
          N +
          '\\s*W',
        'i',
      ),
    ))
  )
    d.Pe = num(m[1]);
  if ((m = find(new RegExp('(?:overall|outside|outer|total)\\s*diameter[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i'))))
    d.outer = num(m[1]);
  if (
    (m = find(
      new RegExp(
        '(?:baffle\\s*)?cut-?\\s?out(?:\\s*diameter)?(?:\\s*\\(front\\))?[^0-9\\n]{0,30}?' + N + '\\s*mm',
        'i',
      ),
    ))
  )
    d.cutout = num(m[1]);
  // "Depth" at the start of a row (mounting info), not "winding depth" / "gap depth"
  if (
    (m =
      find(
        new RegExp(
          '(?:^|\\n)[ \\t]*(?:overall\\s*|total\\s*|mounting\\s*)?depth\\b[^0-9\\n]{0,30}?' + N + '\\s*mm',
          'i',
        ),
      ) || find(new RegExp('(?:overall|total)\\s*depth[^0-9\\n]{0,30}?' + N + '\\s*mm', 'i')))
  )
    d.depth = num(m[1]);
  const sz =
    /\b(6\.5|8|10|12|15|18|21)\s*(?:"|”|''|-?\s*inch|in\b)/i.exec(T) ||
    /\b(8|10|12|15|18|21)(?=[A-Z])/.exec(fname || '');
  if (sz) d.size = num(sz[1]);
  const brands = [
    'B&C',
    'Eminence',
    'Faital',
    'Beyma',
    'RCF',
    '18 Sound',
    'Precision Devices',
    'Celestion',
    'JBL',
    'Lavoce',
    'Dayton',
    'Ciare',
    'BMS',
    'PHL',
    'Acoustic Elegance',
    'Peavey',
    'Sica',
  ];
  d.brand = brands.find((b) => T.toLowerCase().includes(b.toLowerCase())) || '';
  d.model = (fname || 'Imported driver')
    .replace(/\.[^.]+$/, '')
    .replace(/^[0-9-]+--?/, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\b(spec|sheet|datasheet|technical|drawing|mfr)\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const got = ['Fs', 'Re', 'Qms', 'Qes', 'Qts', 'Vas', 'Sd', 'Mms', 'Bl', 'Le', 'Xmax'].filter((k) => d[k] != null);
  d.notes.push(
    `Read ${got.length} of 11 T/S values from the text${got.length < 6 ? ' — check the fields below' : ''}.`,
  );
  return d;
}
let pdfjsReady = null;
function loadPdfJs() {
  if (pdfjsReady) return pdfjsReady;
  const add = (src) =>
    new Promise((res, rej) => {
      const el = document.createElement('script');
      el.src = src;
      el.onload = res;
      el.onerror = () => rej(new Error('could not load ' + src));
      document.head.appendChild(el);
    });
  const B = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/';
  pdfjsReady = add(B + 'pdf.worker.min.js')
    .then(() => add(B + 'pdf.min.js'))
    .then(() => {
      const lib = window['pdfjs-dist/build/pdf'];
      lib.GlobalWorkerOptions.workerSrc = B + 'pdf.worker.min.js';
      return lib;
    });
  return pdfjsReady;
}
async function pdfText(file) {
  const lib = await loadPdfJs();
  const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  // spec tables are laid out in columns (all labels, then all values), so rebuild rows from positions:
  // items at the same height are one row, read left to right ("Re ... 4.6 Ω")
  let out = '';
  for (let i = 1; i <= Math.min(doc.numPages, 6); i++) {
    const tc = await (await doc.getPage(i)).getTextContent();
    const items = tc.items
      .filter((it) => it.str && it.str.trim())
      .map((it) => ({ s: it.str.trim(), x: it.transform[4], y: it.transform[5], h: Math.abs(it.transform[3]) || 8 }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const rows = [];
    for (const it of items) {
      const r = rows.find((q) => Math.abs(q.y - it.y) < Math.max(3, 0.6 * it.h));
      if (r) r.items.push(it);
      else rows.push({ y: it.y, items: [it] });
    }
    rows.sort((a, b) => b.y - a.y);
    for (const r of rows)
      out +=
        r.items
          .sort((a, b) => a.x - b.x)
          .map((q) => q.s)
          .join(' ') + '\n';
    out += '\n';
  }
  return out;
}
async function draftFromFile(f) {
  if (/\.pdf$/i.test(f.name)) return draftFromSpecText(await pdfText(f), f.name);
  const text = await f.text();
  if (/\.wdr$/i.test(f.name) || /^\s*\[Driver\]/.test(text)) return draftFromWdr(text);
  const hr = draftFromHornresp(text, f.name);
  if (hr) return hr;
  return draftFromSpecText(text, f.name);
}
const IMPORT_FIELDS = [
  ['brand', 'Brand', ''],
  ['model', 'Model', ''],
  ['size', 'Nominal size', 'in'],
  ['Fs', 'Fs', 'Hz'],
  ['Re', 'Re', 'Ω'],
  ['Le', 'Le', 'mH'],
  ['Qms', 'Qms', ''],
  ['Qes', 'Qes', ''],
  ['Qts', 'Qts', ''],
  ['Vas', 'Vas', 'L'],
  ['Sd', 'Sd', 'cm²'],
  ['Mms', 'Mms', 'g'],
  ['Bl', 'BL', 'T·m'],
  ['Xmax', 'Xmax', 'mm'],
  ['Pe', 'Power (AES)', 'W'],
  ['outer', 'Frame diameter', 'mm'],
  ['cutout', 'Cutout', 'mm'],
  ['depth', 'Depth', 'mm'],
  ['Rep', "Re' semi-ind.", 'Ω'],
  ['Leb', 'Leb free', 'mH'],
  ['Le2', 'Le bound', 'mH'],
  ['Ke', 'Ke', 'sH'],
  ['Rss', 'Rss', 'Ω'],
  ['Rms2', 'Rms FDD', 'N·s/m'],
  ['Ams', 'Ams', 'm/N'],
];
function openImport() {
  modal(
    `<h3 style="margin:0">Import a driver</h3>
      <div class="note">WinISD <b>.wdr</b>, Hornresp driver or record <b>.txt</b>, a manufacturer <b>spec sheet PDF</b>, or the spec text pasted below. You can check and fix every value before it is saved to your <b>User</b> drivers.</div>
      <div class="row"><button id="impPick" class="primary">Choose file…</button><input type="file" id="impFile" accept=".wdr,.txt,.pdf,.csv,.dat" hidden><span id="impMsg" class="note"></span></div>
      <textarea id="impPaste" placeholder="…or paste the spec table text here (e.g. Fs 36 Hz, Re 5.1 Ω, Qms 5, Qes 0.49, Vas 83 L, Sd 855 cm², BL 23.9 Tm)" style="min-height:90px"></textarea>
      <div class="row"><button id="impRead">Read pasted text</button></div>
      <div id="impForm"></div>`,
    (m, close) => {
      const show = (d) => {
        if (!d) {
          m.querySelector('#impMsg').textContent = 'No driver data found in that file.';
          return;
        }
        if (d.Qts && d.Qms && !d.Qes) d.Qes = +(1 / (1 / d.Qts - 1 / d.Qms)).toFixed(3);
        const f = m.querySelector('#impForm');
        f.innerHTML = `<h3 style="margin:6px 0 0">Check the values <span class="pill">${esc(d.from)}</span></h3>
          ${(d.notes || []).map((n) => `<div class="note">${esc(n)}</div>`).join('')}
          <div class="grid2">${IMPORT_FIELDS.map(([k, lab, u]) => `<label>${lab}${u ? ' (' + u + ')' : ''}<input type="text" data-k="${k}" value="${d[k] != null ? esc(String(typeof d[k] === 'number' ? +d[k].toFixed(4) : d[k])) : ''}"></label>`).join('')}</div>
          <div id="impCheck" class="note"></div>
          <div class="row"><button id="impSave" class="primary">Save to my drivers</button></div>`;
        const read = () => {
          const o = { from: d.from, semi: d.semi, fdd: d.fdd };
          f.querySelectorAll('[data-k]').forEach((i) => {
            const k = i.dataset.k,
              v = i.value.trim();
            o[k] = ['brand', 'model'].includes(k) ? v : num(v);
          });
          if (o.Qts && o.Qms && !o.Qes) o.Qes = 1 / (1 / o.Qts - 1 / o.Qms);
          return o;
        };
        const check = () => {
          const o = read(),
            miss = ['Fs', 'Re', 'Sd'].filter((k) => !(o[k] > 0));
          if (!(o.Qes > 0)) miss.push('Qes (or Qts + Qms)');
          if (!(o.Qms > 0)) miss.push('Qms');
          if (!(o.Vas > 0) && !(o.Mms > 0)) miss.push('Vas or Mms');
          const el = f.querySelector('#impCheck');
          if (miss.length) {
            el.innerHTML = `<b>Still needed:</b> ${miss.join(', ')}`;
            return null;
          }
          let note = '';
          if (o.Qts && o.Qes && o.Qms) {
            const q = 1 / (1 / o.Qes + 1 / o.Qms);
            if (Math.abs(q - o.Qts) / o.Qts > 0.05) note += ` Qts ${o.Qts} does not match Qes/Qms (${q.toFixed(3)}).`;
          }
          el.innerHTML =
            'All the values needed for the simulation are present.' + (note ? ' <b>Check:</b>' + esc(note) : '');
          return o;
        };
        f.querySelectorAll('[data-k]').forEach((i) => i.addEventListener('input', check));
        check();
        f.querySelector('#impSave').onclick = () => {
          const o = check();
          if (!o) return;
          const model = o.model || 'Imported driver',
            brand = o.brand || 'User';
          const e = {
            k: 'user:' + brand + ' ' + model,
            b: brand,
            m: model,
            src: 'User import (' + o.from + ')',
            Fs: o.Fs,
            Qes: o.Qes,
            Qms: o.Qms,
            Vas: o.Vas,
            Re: o.Re,
            Le: o.Le,
            Sd: o.Sd,
            Mms: o.Mms,
            Bl: o.Bl,
            Xmax: o.Xmax,
            Pe: o.Pe,
            size: o.size,
            dims: o.outer ? { outer_dia: o.outer, cutout_dia: o.cutout, depth_total: o.depth } : undefined,
            adv:
              o.Rep > 0 || o.Ams > 0
                ? {
                    Rep: o.Rep,
                    Leb: o.Leb,
                    Le2: o.Le2,
                    Ke: o.Ke,
                    Rss: o.Rss,
                    Rms2: o.Rms2,
                    Ams: o.Ams,
                    semi: o.semi != null ? !!o.semi : o.Rep > 0,
                    fdd: o.fdd != null ? !!o.fdd : o.Ams > 0,
                  }
                : undefined,
          };
          Object.keys(e).forEach((k) => e[k] === undefined && delete e[k]);
          try {
            const hr = HC.tsToDriver(e);
            if (!(hr.Mmd > 0) || !isFinite(hr.Bl)) throw 0;
          } catch (err) {
            f.querySelector('#impCheck').innerHTML =
              '<b>These values do not make a working driver</b> (check Sd, Mms/Vas and Qes).';
            return;
          }
          const list = loadUserDrivers().filter((x) => x.k !== e.k);
          list.push(e);
          LS.set(USER_KEY, JSON.stringify(list));
          registerUser(e);
          commit();
          design.custom = design.custom || {};
          design.custom[e.k] = { ...e };
          design.driverKey = e.k;
          sel
            .filter((q) => q.t === 'driver')
            .forEach((q) => {
              const dr = design.drivers.find((r) => r.id === q.id);
              if (dr) dr.key = e.k;
            });
          $('drvBrand').value = 'user';
          setPickerText();
          changed();
          close();
          flash(`Saved ${brand} ${model} to your User drivers.`);
        };
      };
      m.querySelector('#impPick').onclick = () => m.querySelector('#impFile').click();
      m.querySelector('#impFile').onchange = async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        m.querySelector('#impMsg').textContent = /\.pdf$/i.test(file.name) ? 'Reading the PDF…' : 'Reading…';
        try {
          show(await draftFromFile(file));
          m.querySelector('#impMsg').textContent = file.name;
        } catch (err) {
          m.querySelector('#impMsg').textContent = 'Could not read that file: ' + err.message;
        }
      };
      m.querySelector('#impRead').onclick = () => {
        const t = m.querySelector('#impPaste').value;
        if (t.trim()) show(draftFromHornresp(t, 'pasted') || draftFromSpecText(t, 'Pasted driver'));
      };
    },
  );
}

function loadDesign(d) {
  dimsIn = false;
  if (d && Array.isArray(d.cabs) && d.cabs.length && d.cabs.every((c) => c && Array.isArray(c.panels))) {
    // a whole project
    commit();
    proj.cabs = d.cabs.map((c) => Object.assign(baseDesign('Cabinet'), c));
    for (const c of proj.cabs) foldAcross(c); // (a one-copy cabinet's place across the room: all in its Off centre)
    for (const c of proj.cabs) centreTaper(c); // (an angled cabinet slid off its place by an older re-pivot: back on it)
    for (const c of proj.cabs) if (c.taper) withDesign(c, repivotTaper); // (angled side panels: about the driver)
    for (const c of proj.cabs) dropSlipPulls(c);
    proj.hist = [];
    proj.stack = d.stack !== false;
    proj.meas = Array.isArray(d.meas) ? d.meas : [];
    proj.npcs = Array.isArray(d.npcs) ? d.npcs : [];
    activeNpc = null;
    if (d.mic && typeof d.mic === 'object') proj.mic = Object.assign(micDefaults(), d.mic);
    proj.active = Math.max(0, Math.min(proj.cabs.length - 1, d.active || 0));
    design = proj.cabs[proj.active];
    undo.length = 0;
    redo.length = 0;
    roomBase = null; // (its own room: no step back to the old one)
    showCab();
    return;
  }
  if (!d || !Array.isArray(d.panels)) throw new Error('bad');
  commit();
  design = Object.assign(baseDesign('Untitled'), d);
  if (!SNAPS[design.snap]) design.snap = design.units === 'in' ? 'in01' : 'mm';
  sel = [];
  refit3d();
  fit();
  changed();
  setPickerText();
  renderSnap();
  renderViewSide();
}
function toDXF() {
  const out = ['0', 'SECTION', '2', 'ENTITIES'];
  const line = (a, b, layer) =>
    out.push(
      '0',
      'LINE',
      '8',
      layer,
      '10',
      a.x.toFixed(3),
      '20',
      a.y.toFixed(3),
      '30',
      '0',
      '11',
      b.x.toFixed(3),
      '21',
      b.y.toFixed(3),
      '31',
      '0',
    );
  HG.computeJoints(design);
  for (const p of design.panels) {
    const q = HG.panelQuad(p, design.t);
    for (let i = 0; i < 4; i++) line(q[i], q[(i + 1) % 4], 'PANELS');
  }
  for (const p of design.paths) for (let i = 1; i < p.pts.length; i++) line(p.pts[i - 1], p.pts[i], 'AIRPATH');
  out.push('0', 'ENDSEC', '0', 'EOF');
  return out.join('\n');
}
function cutList() {
  const names = partNames();
  HG.computeJoints(design);
  const rows = design.panels
    .filter((p) => !p.arc)
    .map((p) => {
      const q = HG.panelQuad(p, design.t),
        L0 = hyp(p.x2 - p.x1, p.y2 - p.y1) || 1,
        nx = -(p.y2 - p.y1) / L0,
        ny = (p.x2 - p.x1) / L0;
      const e1 = hyp(q[1].x - q[0].x, q[1].y - q[0].y),
        e2 = hyp(q[2].x - q[3].x, q[2].y - q[3].y);
      const bev = (a, b) => {
        const dx = b.x - a.x,
          dy = b.y - a.y,
          l = hyp(dx, dy) || 1;
        return Math.round(((Math.acos(Math.min(1, Math.abs(dx * nx + dy * ny) / l)) * 180) / Math.PI) * 2) / 2;
      };
      return {
        L: Math.max(e1, e2),
        t: p.t || design.t,
        name: names.get(p.id),
        role: roleOf(p),
        b1: bev(q[0], q[3]),
        b2: bev(q[1], q[2]),
      };
    });
  const groups = new Map();
  rows.forEach((r) => {
    const k = r.role + '|' + r.L.toFixed(1) + '|' + r.t + '|' + [r.b1, r.b2].sort().join('/');
    const g = groups.get(k);
    if (g) {
      g.n++;
      g.names.push(r.name);
    } else groups.set(k, { ...r, n: 1, names: [r.name] });
  });
  const s = A ? HG.summary(design, A) : null;
  const order = HG.ROLES;
  const lines = [...groups.values()]
    .sort((a, b) => order.indexOf(a.role) - order.indexOf(b.role) || b.L - a.L)
    .map(
      (g) =>
        `${g.names.join(', ').padEnd(26)} ${String(g.n).padStart(2)} ×  ${fmtL(g.L, isIn() ? 3 : 1).padStart(10)}  ×  ${fmtL(design.W, isIn() ? 3 : 1)}   (${fmtL(g.t, isIn() ? 3 : 1)} board)${g.b1 || g.b2 ? `   ends cut ${g.b1}° / ${g.b2}°` : ''}`,
    );
  (design.arcs || []).forEach((g, i) => {
    const G = arcGeom(g),
      tt = g.t || design.t;
    lines.push(
      `${('Curved board ' + (i + 1)).padEnd(26)}  1 ×  ${fmtL(G.len, isIn() ? 3 : 1)} bent length × ${fmtL(design.W, 1)}, ${G.c ? 'radius ' + fmtL(G.c.r, 1) + ' (centre-line), ' + ((Math.abs(G.sweep) * 180) / Math.PI).toFixed(0) + '°' : 'straight'} — ${Math.ceil(tt / 3)} × 3 mm bending ply over formers`,
    );
  });
  if (s)
    lines.push('', ` 2 ×  side panels, outline ${fmtL(s.D, 1)} × ${fmtL(s.H, 1)} (trace the profile from the DXF)`);
  const area =
    (rows.reduce((a, r) => a + r.L * design.W, 0) +
      (design.arcs || []).reduce((a, g) => a + arcGeom(g).len * design.W, 0)) /
      1e6 +
    (s ? (2 * s.D * s.H) / 1e6 : 0);
  modal(
    `<h3 style="margin:0">Cut list · ${esc(design.name)}</h3><pre>${esc(lines.join('\n'))}</pre><div class="note">Lengths are long-point lengths after the corner joints are cut. "Ends cut" gives each end's bevel from square (0° = square cut); change a joint by right-clicking the corner. Total sheet area ≈ ${area.toFixed(2)} m² (${(area / 2.977).toFixed(2)} of a 4×8 sheet, before kerf and waste).</div>`,
  );
}
function report() {
  if (!A || !A.net) return;
  const n = A.net,
    L = [];
  L.push(
    `Design: ${design.name}   Ang = ${{ 0.5: '4.0', 1: '2.0', 2: '1.0', 4: '0.5' }[design.space]} x Pi   Eg = ${design.eg} V`,
    '',
  );
  n.drivers.forEach((d) => {
    const h = d.d;
    L.push(
      `Driver ${label(specOf(design.drivers.find((q) => q.id === d.id).key))} x${d.n} (${d.wiring})`,
      `  Sd = ${h.Sd.toFixed(2)} cm²  Bl = ${h.Bl.toFixed(2)}  Cms = ${h.Cms.toExponential(2)}  Rms = ${h.Rms.toFixed(2)}  Mmd = ${h.Mmd.toFixed(2)} g  Le = ${h.Le.toFixed(2)} mH  Re = ${h.Re.toFixed(2)}`,
      `  front → ${d.front}   rear → ${d.rear}`,
    );
    if (h.hf)
      L.push(
        `  (a coaxial: this is its midrange unit. Its HF unit, which Hornresp has no place for: Sd = ${h.hf.Sd} cm²  Bl = ${h.hf.Bl}  Cms = ${h.hf.Cms.toExponential(2)}  Rms = ${h.hf.Rms}  Mmd = ${h.hf.Mmd} g  Le = ${h.hf.Le} mH  Re = ${h.hf.Re}  Vtc = ${h.hf.cd.Vtc} cm³)`,
      );
    if (h.cd) {
      // a compression driver: its front chamber, exit and horn, as Hornresp takes them
      const di = A.driverInfo.find((q) => q.d.id === d.id),
        hn = di && di.horn,
        Se = (Math.PI * h.cd.exit * h.cd.exit) / 400;
      L.push(`  Vtc = ${h.cd.Vtc} cm³   Atc = ${h.Sd.toFixed(2)} cm²   Vrc = 0 (its back chamber is in Cms)`);
      if (h.cd.exitL > 0)
        L.push(
          `  exit: S1 = ${Se.toFixed(2)} cm²  S2 = ${Se.toFixed(2)} cm²  L12 = ${(h.cd.exitL / 10).toFixed(2)} cm`,
        );
      if (hn)
        L.push(
          `  horn ${hn.b} ${hn.m}: S2 = ${((Math.PI * hn.throat * hn.throat) / 400).toFixed(2)} cm²  S3 = ${((hn.mouthW * hn.mouthH) / 100).toFixed(1)} cm²  L23 = ${(hn.L / 10).toFixed(2)} cm (${hn.flare === 'con' ? 'Con' : 'Exp'})   ${hn.covH}° × ${hn.covV}°`,
        );
    }
  });
  L.push('');
  for (const P of A.paths) {
    L.push(`Path ${P.src.name}: length ${(P.m.L / 10).toFixed(1)} cm, ends: ${P.ends.map((e) => e.kind).join(' → ')}`);
    // Hornresp-style breakdown at the drawn vertices (Par = linear-area segments)
    const vs = [];
    let acc = 0;
    P.src.pts.forEach((v, i) => {
      if (i) acc += hyp(v.x - P.src.pts[i - 1].x, v.y - P.src.pts[i - 1].y);
      const smp = P.m.samples.reduce((a, s) => (Math.abs(s.s - acc) < Math.abs(a.s - acc) ? s : a), P.m.samples[0]);
      vs.push({ s: acc, S: (smp.h * design.W) / 100 });
    });
    vs.forEach((v, i) =>
      L.push(
        `  S${i + 1} = ${v.S.toFixed(1)} cm²${i ? `   L${i}${i + 1} = ${((v.s - vs[i - 1].s) / 10).toFixed(2)} cm (Par)` : ''}`,
      ),
    );
  }
  L.push('');
  A.regions.forEach((r) => {
    if (r && r.kind === 'chamber' && !r.unused)
      L.push(`Chamber ${r.label}: ${r.Vnet.toFixed(2)} L${r.fb ? `, Helmholtz ${r.fb.toFixed(1)} Hz` : ''}`);
  });
  L.push(
    '',
    'Areas at bends are measured, so they will not match a hand-entered Hornresp model exactly; use these numbers as the starting point for a Hornresp record.',
  );
  modal(
    `<h3 style="margin:0">Hornresp cross-check</h3><pre>${esc(L.join('\n'))}</pre><div class="row"><button id="rCopy">Copy</button></div>`,
    (m) => (m.querySelector('#rCopy').onclick = (e) => copyText(L.join('\n'), e.target)),
  );
}
function toCSV() {
  if (!R) return '';
  const rows = ['freq_Hz,spl_dB,spl_unfiltered_dB,ze_ohm,ze_phase_deg,excursion_mm,group_delay_ms,max_spl_dB'];
  R.f.forEach((f, i) =>
    rows.push(
      [
        f.toFixed(3),
        R.spl[i].toFixed(3),
        R.splRaw[i].toFixed(3),
        R.ze[i].toFixed(4),
        R.zePh[i].toFixed(2),
        R.x[i].toFixed(4),
        R.gd[i].toFixed(3),
        isFinite(R.maxSpl[i]) ? R.maxSpl[i].toFixed(2) : '',
      ].join(','),
    ),
  );
  return rows.join('\n');
}
