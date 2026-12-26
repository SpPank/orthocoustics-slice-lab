// src/app/18-driver-picker-files.js: The driver picker (search, list, choose), modal dialogs, downloads, the WinISD
// file parser.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- driver picker
function setPickerText() {
  const s = specOf(design.driverKey);
  $('drvSearch').value = s ? label(s) : '';
  $('drvClear').hidden = !s;
}
// the search box's ✕: no driver picked (the drivers already on boards stay as they are)
$('drvClear').addEventListener('pointerdown', (e) => {
  e.preventDefault();
  commit();
  design.driverKey = '';
  $('drvSearch').blur();
  $('drvList').hidden = true;
  setPickerText();
  changed();
});
const BRANDS = {
  bc: /^B&C/i,
  eminence: /^Eminence/i,
  faital: /^Faital/i,
  lavoce: /^Lavoce/i,
  celestion: /^Celestion/i,
  beyma: /^Beyma/i,
  dayton: /^Dayton/i,
  grs: /^GRS/i,
  hivi: /^HiVi/i,
  visaton: /^Visaton/i,
  tangband: /^Tang ?Band/i,
  morel: /^Morel/i,
  aurum: /^Aurum/i,
  selenium: /^Selenium/i,
};
const nominal = (d) => {
  if (d.size) return +d.size;
  const dc = (2 * Math.sqrt((d.Sd || 0) / Math.PI)) / 2.54; // effective cone dia, inches
  return [6.5, 8, 10, 12, 15, 18, 21].reduce((a, b) => (Math.abs(b * 0.82 - dc) < Math.abs(a * 0.82 - dc) ? b : a), 8);
};
const squash = (v) =>
  String(v || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ''); // "B&C 18SW115-4" -> "bc18sw1154"
const TS_GET = {
  fs: (d) => d.Fs,
  qts: (d) => (d.Qes && d.Qms ? (d.Qes * d.Qms) / (d.Qes + d.Qms) : d.Qts),
  qes: (d) => d.Qes,
  qms: (d) => d.Qms,
  vas: (d) => d.Vas,
  xmax: (d) => d.Xmax,
  pe: (d) => d.Pe,
  re: (d) => d.Re,
  sd: (d) => d.Sd,
  bl: (d) => d.Bl,
  mms: (d) => d.Mms,
  le: (d) => d.Le,
};
/** One search word -> a test on a driver. A word can be text (brand or model; case, spaces and punctuation don't
 *  matter), a size (18" or 18in), an impedance (8ohm), neo / ferrite, or a T/S limit (fs<35, xmax>=10, qts<0.4, pe>1000). */
function searchTest(tok) {
  let m;
  if ((m = /^(fs|qts|qes|qms|vas|xmax|pe|re|sd|bl|mms|le)(<=|>=|<|>|=)(\d*\.?\d+)$/.exec(tok))) {
    const get = TS_GET[m[1]],
      op = m[2],
      v = +m[3];
    return {
      kind: 'ts',
      test: (d) => {
        const x = get(d);
        return (
          x != null &&
          isFinite(x) &&
          (op === '<'
            ? x < v
            : op === '<='
              ? x <= v
              : op === '>'
                ? x > v
                : op === '>='
                  ? x >= v
                  : Math.abs(x - v) <= Math.max(0.5, v * 0.02))
        );
      },
    };
  }
  if ((m = /^(\d+(?:\.\d+)?)(?:"|”|''|in|inch)$/.exec(tok))) {
    const n = +m[1];
    return { kind: 'size', test: (d) => Math.abs(nominal(d) - n) < 0.6 };
  }
  if ((m = /^(\d+)(?:ohms?|ω|r)$/.exec(tok))) {
    const n = +m[1],
      re = new RegExp('(^|[^0-9])' + n + '\\s*Ω');
    return {
      kind: 'ohm',
      test: (d) => re.test(d.m || '') || (!/Ω/.test(d.m || '') && d.Re >= n * 0.58 && d.Re <= n * 0.98),
    };
  }
  if (/^(neo|neodymium)$/.test(tok)) return { kind: 'mag', test: (d) => magType(d) === 'neo' };
  if (/^(ferrite|ceramic)$/.test(tok)) return { kind: 'mag', test: (d) => magType(d) === 'ferrite' };
  const sq = squash(tok);
  if (!sq) return { kind: 'none', test: () => true };
  const asSize = /^(8|10|12|15|18|21|24)$/.test(tok) ? +tok : 0;
  return {
    kind: 'text',
    sq,
    test: (d) => squash(`${d.b} ${d.m} ${d.src || ''}`).includes(sq) || (asSize && Math.round(nominal(d)) === asSize),
  };
}
function pickerList(q) {
  const seenK = new Set(),
    all = [...Object.values(design.custom || {}), ...LIB].filter(
      (d) => d && !d.hide && !seenK.has(d.k) && seenK.add(d.k),
    ); // (a bare compression driver is listed as its pairings with horns)
  const tests = q
    .toLowerCase()
    .replace(/\s*(<=|>=|<|>|=)\s*/g, '$1')
    .split(/\s+/)
    .filter(Boolean)
    .map(searchTest);
  const brand = $('drvBrand').value,
    size = $('drvSize').value;
  let res = all.filter((d) => tests.every((t) => t.test(d)));
  if (brand === 'user') res = res.filter((d) => d.user || /^User import/.test(d.src || ''));
  else if (brand) res = res.filter((d) => BRANDS[brand].test(d.b || '') && /^PE|datasheet/.test(d.src || '')); // Parts Express + manufacturer sheets
  if (size === 'pr')
    res = res.filter((d) => isPR(d)); // PR: passive radiators
  else if (size === 'all8') res = res.filter((d) => !isPR(d) && nominal(d) >= 8 && nominal(d) <= 24);
  else if (size === 'cd')
    res = res.filter((d) => (isCD(d) && !isCoax(d)) || d.hf === true); // HF: compression drivers and tweeters
  else if (size === 'coax')
    res = res.filter((d) => isCoax(d) || !!d.cx); // Coax: two or three units in one driver (a coaxial compression driver, a coaxial or triaxial cone)
  else if (size) res = res.filter((d) => !isCD(d) && !isPR(d) && d.hf !== true && Math.round(nominal(d)) === +size);
  const rank = (d) => (/^PE|datasheet/.test(d.src || '') ? 0 : /WinISD/.test(d.src || '') ? 1 : 2);
  const rank2 = (d) => (d.user ? -1 : rank(d));
  const words = tests.filter((t) => t.kind === 'text').map((t) => t.sq);
  const rel = (d) => {
    if (!words.length) return 0;
    const mdl = squash(d.m);
    return words.some((w) => mdl.startsWith(w)) ? 0 : words.some((w) => mdl.includes(w)) ? 1 : 2;
  }; // model matches before brand / source matches
  const byName = (a, b) => (a.b + a.m).localeCompare(b.b + b.m);
  res.sort(
    brand || size || tests.some((t) => t.kind !== 'text')
      ? (a, b) => rel(a) - rel(b) || nominal(a) - nominal(b) || rank2(a) - rank2(b) || byName(a, b)
      : (a, b) => rel(a) - rel(b) || rank2(a) - rank2(b) || byName(a, b),
  );
  pickTotal = res.length;
  return res.slice(0, brand || tests.length ? 400 : 80);
}
let pickTotal = 0;
let pickHi = 0,
  pickRes = [];
function showPicker() {
  const q = $('drvSearch').value;
  pickRes = pickerList(q === label(specOf(design.driverKey)) ? '' : q);
  const el = $('drvList');
  const srcTag = (d) =>
    d.user || /^User import/.test(d.src || '')
      ? 'yours'
      : /spec sheet/.test(d.src || '')
        ? 'spec sheet'
        : /product page/.test(d.src || '')
          ? 'Parts Express'
          : /datasheet/.test(d.src || '')
            ? 'maker'
            : /WinISD/.test(d.src || '')
              ? 'WinISD'
              : d.src || '';
  const num = (v, dp) => (v == null || !isFinite(v) ? '' : (+v).toFixed(dp));
  const row = (d, i) =>
    `<div class="${i === pickHi ? 'hi' : ''}${d.k === design.driverKey ? ' cur' : ''}" data-i="${i}" title="${esc(d.src || '')}"><span>${esc(d.b)} ${esc(d.m)}${d.prof ? ' <span class="auto" title="Outline traced from the technical drawing">drawing</span>' : ''}</span>` +
    `<small>${isCD(d) ? `${+((d.Exit || 25) / 25.4).toFixed(1)}" ${isCoax(d) ? 'coaxial ' : ''}compression driver` : nominal(d) + '"' + (isPR(d) ? ' passive radiator' : d.cx === 'tri' ? ' triaxial' : d.cx === 'mt' ? ' coaxial (screw-on CD)' : d.cx ? ' coaxial' : '')}${d.Fs ? ' · Fs ' + num(d.Fs, 0) : ''}${d.Xmax ? ' · Xmax ' + num(d.Xmax, d.Xmax < 10 ? 1 : 0) : ''}${d.Pe ? ' · ' + num(d.Pe, 0) + ' W' : ''} · ${esc(srcTag(d))}</small></div>`;
  el.innerHTML =
    pickRes.map(row).join('') ||
    `<div class="pickhead">No driver matches that. Try fewer words${$('drvBrand').value || $('drvSize').value ? ', set Brand and Size back to All,' : ''} or use Import driver… to add your own.</div>`;
  el.hidden = false;
  // drop the list straight down from the search box, kept inside the window
  const pr = el.parentElement.getBoundingClientRect(),
    sr = $('drvSearch').parentElement.getBoundingClientRect(),
    lw = Math.min(600, innerWidth - 16);
  el.style.left = Math.max(8 - pr.left, Math.min(sr.left - pr.left, innerWidth - 8 - lw - pr.left)) + 'px';
  el.style.top = sr.bottom - pr.top + 3 + 'px';
  const hi = el.querySelector('.hi');
  if (hi && hi.scrollIntoView) hi.scrollIntoView({ block: 'nearest' });
  el.querySelectorAll('[data-i]').forEach(
    (n) =>
      (n.onmousedown = (e) => {
        e.preventDefault();
        choose(pickRes[+n.dataset.i]);
      }),
  );
}
function choose(d) {
  if (!d) return;
  // a width still at its default (or a design with nothing drawn yet) follows the new driver's default
  const follow = !design.panels.length || Math.abs(design.W - widthRange().def) < 1;
  design.driverKey = d.k;
  const targets = sel.filter((s) => s.t === 'driver');
  commit();
  const apply = targets.length ? targets.map((s) => design.drivers.find((q) => q.id === s.id)) : design.drivers;
  apply.forEach((q) => {
    if (q) {
      q.key = d.k;
      if (d.horn) delete q.horn;
    }
  }); // a driver + horn pairing brings its own horn
  if (follow) design.W = widthRange().def;
  else clampWidth(true);
  $('drvList').hidden = true;
  setPickerText();
  $('drvSearch').blur();
  changed();
}
$('drvSearch').addEventListener('focus', () => {
  $('drvSearch').value = '';
  pickHi = 0;
  showPicker();
}); // empty box = the placeholder says what you can type
for (const id of ['drvBrand', 'drvSize'])
  $(id).addEventListener('change', () => {
    pickHi = 0;
    $('drvSearch').value = '';
    $('drvSearch').focus();
    showPicker();
  });
$('drvSearch').addEventListener('input', () => {
  pickHi = 0;
  showPicker();
});
$('drvSearch').addEventListener('blur', () =>
  setTimeout(() => {
    $('drvList').hidden = true;
    setPickerText();
  }, 120),
);
$('drvSearch').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    pickHi = Math.min(pickRes.length - 1, pickHi + 1);
    showPicker();
    e.preventDefault();
  }
  if (e.key === 'ArrowUp') {
    pickHi = Math.max(0, pickHi - 1);
    showPicker();
    e.preventDefault();
  }
  if (e.key === 'Enter') choose(pickRes[pickHi]);
  if (e.key === 'Escape') $('drvSearch').blur();
});

// ---------------------------------------------------------------- file menu / modals
function modal(html, wire) {
  const m = document.createElement('div');
  m.className = 'modal';
  m.innerHTML = `<div class="box" role="dialog" aria-modal="true">${html}<div class="row" style="justify-content:flex-end"><button data-close>Close</button></div></div>`;
  document.body.appendChild(m);
  const close = () => m.remove();
  m.addEventListener('mousedown', (e) => {
    if (e.target === m) close();
  });
  m.querySelectorAll('[data-close]').forEach((b) => (b.onclick = close));
  if (wire) wire(m, close);
  return m;
}
/** a question in the app's own dialog, not the browser's (a browser can answer confirm() and prompt() itself, or not
 *  show them at all, as an embedded one does): resolves with true / the text typed on OK, false / null on Cancel, Esc
 *  or a click outside. text: the question; input: the starting text, for a name (none: a yes / no question) */
function askBox(text, ok, input) {
  return new Promise((res) => {
    const m = document.createElement('div'),
      named = input != null;
    m.className = 'modal';
    m.innerHTML = `<div class="box askbox" role="dialog" aria-modal="true"><div>${esc(text)}</div>${named ? `<input type="text" class="askin" value="${esc(input)}">` : ''}<div class="row" style="justify-content:flex-end"><button data-no>Cancel</button><button class="primary" data-ok>${esc(ok)}</button></div></div>`;
    document.body.appendChild(m);
    const inp = m.querySelector('.askin'),
      end = (v) => {
        m.remove();
        document.removeEventListener('keydown', key, true);
        res(v);
      },
      yes = () => end(named ? inp.value : true),
      no = () => end(named ? null : false),
      key = (e) => {
        if (e.key === 'Escape') (e.preventDefault(), e.stopPropagation(), no());
        else if (e.key === 'Enter') (e.preventDefault(), e.stopPropagation(), yes());
      };
    document.addEventListener('keydown', key, true);
    m.addEventListener('mousedown', (e) => {
      if (e.target === m) no();
    });
    m.querySelector('[data-no]').onclick = no;
    m.querySelector('[data-ok]').onclick = yes;
    (inp || m.querySelector('[data-ok]')).focus();
    if (inp) inp.select();
  });
}
/** yes / no, in the app's own dialog (askBox) */
function askOk(text, ok = 'Remove') {
  return askBox(text, ok);
}
/** a name, in the app's own dialog (askBox): the text typed, or null */
function askText(label, value = '') {
  return askBox(label, 'OK', value);
}
// Inside the claude.ai viewer files go through the downloads capability; opened locally, a normal download link.
let dlNs = null;
if (window.claude && window.claude.use)
  window.claude
    .use('downloads')
    .then((ns) => {
      dlNs = ns;
    })
    .catch(() => {});
async function download(name, text, type) {
  if (window.claude && window.claude.use) {
    if (!dlNs) {
      flash('Saving files is not available in this view. Use "Copy" instead.');
      return;
    }
    const allowed = /\.(json|csv|txt|md|svg|html)$/i.test(name);
    const fname = allowed ? name : name + '.txt';
    try {
      await dlNs.save({ filename: fname, data: text });
      if (!allowed) flash(`Saved as ${fname} — rename it to ${name}.`);
    } catch (e) {
      if (e && e.code !== 'declined') flash('Could not save the file here (' + (e && e.code) + ').');
    }
    return;
  }
  try {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: type || 'text/plain' }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => {
      URL.revokeObjectURL(a.href);
      a.remove();
    }, 500);
  } catch (e) {}
}
function copyText(text, btn) {
  const done = () => {
    if (btn) {
      const o = btn.textContent;
      btn.textContent = 'Copied';
      setTimeout(() => (btn.textContent = o), 1400);
    }
  };
  try {
    navigator.clipboard.writeText(text).then(done, () => {});
  } catch (e) {}
}
const fileSafe = (s) =>
  (s || 'design')
    .replace(/[^\w\- ]+/g, '')
    .trim()
    .replace(/\s+/g, '_');
// ---- the File menu's actions (the menu itself: 31-menus.js)
/** the whole project (every cabinet) when it has more than one, else this design */
function downloadProject() {
  proj.cabs[proj.active] = design;
  if (proj.cabs.length > 1)
    download(
      fileSafe(proj.cabs.map((d) => d.name).join(' + ')) + '.json',
      JSON.stringify(
        {
          app: 'slice-horn-lab-project',
          ...projParts(),
          cabs: proj.cabs,
        },
        null,
        1,
      ),
      'application/json',
    );
  else downloadCabinet();
}
const downloadCabinet = () =>
  download(fileSafe(design.name) + '.json', JSON.stringify(design, null, 1), 'application/json');
/** a design's JSON pasted in, to load */
function pasteDesign() {
  modal(
    `<h3 style="margin:0">Paste design</h3><textarea id="mPaste" placeholder='{"name": ...}'></textarea>
    <div class="row"><button id="mLoadPaste" class="primary">Load</button></div>`,
    (m, close) => {
      m.querySelector('#mPaste').focus();
      m.querySelector('#mLoadPaste').onclick = () => {
        try {
          loadDesign(JSON.parse(m.querySelector('#mPaste').value));
          close();
        } catch (e) {
          m.querySelector('#mPaste').style.borderColor = 'var(--bad)';
        }
      };
    },
  );
}
$('fileIn').onchange = async (e) => {
  for (const f of e.target.files) {
    const text = await f.text();
    if (/\.wdr$/i.test(f.name) || /^\s*\[Driver\]/.test(text)) {
      const d = parseWdr(text);
      if (d) {
        commit();
        design.custom[d.k] = d;
        design.driverKey = d.k;
        setPickerText();
        changed();
        flash('Imported ' + label(d));
      }
    } else {
      try {
        loadDesign(JSON.parse(text));
      } catch (err) {
        flash('That file is not a Orthocoustics Slice Lab design.');
      }
    }
  }
  e.target.value = '';
};
function parseWdr(text) {
  const kv = {};
  text.split(/\r?\n/).forEach((l) => {
    const m = /^([^=]+)=(.*)$/.exec(l);
    if (m) kv[m[1].trim()] = m[2].trim();
  });
  if (!kv.Fs) return null;
  const n = (k, s = 1) => (kv[k] != null && kv[k] !== '' ? +kv[k] * s : undefined);
  return {
    k: `custom:${kv.Brand} ${kv.Model}`,
    b: kv.Brand || '',
    m: kv.Model || 'driver',
    src: 'imported .wdr',
    Fs: n('Fs'),
    Qes: n('Qes'),
    Qms: n('Qms'),
    Vas: n('Vas', 1000),
    Re: n('Re'),
    Le: n('Le', 1000),
    Sd: n('Sd', 1e4),
    Mms: n('Mms', 1000),
    Bl: n('BL'),
    Xmax: n('Xmax', 1000),
    Pe: n('Pe'),
  };
}
