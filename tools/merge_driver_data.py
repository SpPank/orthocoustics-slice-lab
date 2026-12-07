"""Fold the per-brand checking results (tools/raw/fr/<brand>/: curves.json, patch.json, profiles_check.json,
profiles_new.json) into the data files.

  data/driver_curves.json  {"brand|model|ohms": {fr: [k0, [dB...]] (1/24 octave, f = 1000 * 2^(k/24) Hz),
                            z: [k0, [ohm...]] (1/12 octave, f = 1000 * 2^(k/12) Hz), ref, src, how,
                            semi: the semi-inductance voice coil fitted to z (tools/zfit.py)}}
  data/*.json rows         patched fields set; each row gets mfr_check: {date, src, changed: {field: [old, new]}}
                           (dims fields as dims.<key>; basket_dia and vc_dia are new dims fields)
  data/profiles.json       outlines judged bad by eye: ok false, with the reason in notes; new outlines traced from
                           the manufacturers' own drawings added; rows point at theirs with prof_file

Run from the repo root:  python tools/merge_driver_data.py [--dry] [--only bc,faital,...]
"""
import json, math, os, sys, glob, datetime
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import zfit

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.path.join(ROOT, 'data')
STAGE = os.path.join(ROOT, 'tools', 'raw', 'fr')
FILES = ['pe_drivers.json', 'pe_hifi.json', 'pe_beyma.json', 'pe_celestion.json', 'pe_lavoce.json', 'mfr_drivers.json']
DRY = '--dry' in sys.argv
ONLY = sys.argv[sys.argv.index('--only') + 1].split(',') if '--only' in sys.argv else None  # (staging folders to take)
TODAY = datetime.date.today().isoformat()


def js_num(v):
    """a number the way the app's JSON prints it (8.0 -> '8'); None -> 'undefined' (build.js keys)"""
    if v is None or v == '':
        return 'undefined'
    v = float(v)
    return str(int(v)) if v == int(v) else repr(v)


def sig(v, n=3):
    if v is None or not math.isfinite(v) or v <= 0:
        return None
    return round(v, max(0, n - 1 - int(math.floor(math.log10(abs(v))))))


def compact(pts, ppo, kind):
    """[[f, v], ...] at 1/24 octave -> [k0, [v...]] at 1/ppo octave (gaps as null)"""
    if not pts:
        return None
    by = {}
    for f, v in pts:
        k = round(math.log2(f / 1000.0) * 24)
        if ppo == 12:
            if k % 2:
                continue
            k //= 2
        by[k] = v
    ks = sorted(by)
    k0, k1 = ks[0], ks[-1]
    vals = []
    for k in range(k0, k1 + 1):
        v = by.get(k)
        vals.append(None if v is None else (round(v, 1) if kind == 'db' else sig(v)))
    return [k0, vals]


def load(f):
    return json.load(open(os.path.join(DATA, f), encoding='utf8'))


def save(f, obj, indent=1):
    """in the files' own format (1-space indent, no trailing newline; profiles.json 0); the curves one driver a line"""
    if DRY:
        return
    if f == 'driver_curves.json':
        s = '{\n' + ',\n'.join(f'{json.dumps(k, ensure_ascii=False)}: {json.dumps(v, ensure_ascii=False, separators=(",", ":"))}' for k, v in obj.items()) + '\n}'
    else:
        s = json.dumps(obj, ensure_ascii=False, indent=indent)
    open(os.path.join(DATA, f), 'w', encoding='utf8').write(s)


rows = {f: load(f) for f in FILES if os.path.exists(os.path.join(DATA, f))}
curves = load('driver_curves.json') if os.path.exists(os.path.join(DATA, 'driver_curves.json')) else {}
profiles = load('profiles.json')
stats = {'curves': 0, 'rows_patched': 0, 'fields': 0, 'prof_bad': 0, 'prof_new': 0, 'prof_linked': 0}

for d in sorted(glob.glob(os.path.join(STAGE, '*', ''))):
    name = os.path.basename(os.path.dirname(d))
    if ONLY and name not in ONLY:
        continue
    # corrections first (the voice-coil fit below uses the corrected T/S)
    p = os.path.join(d, 'patch.json')
    if os.path.exists(p):
        for key, ch in json.load(open(p, encoding='utf8')).items():
            parts = key.split('|')
            model, f, ohms = (parts + [None])[:3] if len(parts) <= 3 else ('|'.join(parts[:-2]), parts[-2], parts[-1])
            mine = [r for r in rows.get(f, []) if r.get('model') == model]
            if ohms is None and len({js_num(r.get('nominal_ohms')) for r in mine}) > 1:
                print('patch skipped (which impedance?):', key)
                continue
            for r in mine:
                if ohms is not None and js_num(r.get('nominal_ohms')) != js_num(ohms):
                    continue
                changed = {}
                for fld, new in (ch.get('set') or {}).items():
                    if fld.startswith('_') or new is None:
                        continue
                    if fld.startswith('dims.'):
                        dk = fld[5:]
                        r.setdefault('dims', {})
                        old = r['dims'].get(dk)
                        if old != new:
                            r['dims'][dk] = new
                            changed[fld] = [old, new]
                    else:
                        old = r.get(fld)
                        if old != new:
                            r[fld] = new
                            changed[fld] = [old, new]
                if changed:
                    r['mfr_check'] = {'date': TODAY, 'src': ch.get('src'), 'changed': changed, **({'why': ch['why']} if ch.get('why') else {})}
                    stats['rows_patched'] += 1
                    stats['fields'] += len(changed)
                elif ch.get('src'):
                    r['mfr_check'] = {'date': TODAY, 'src': ch.get('src'), 'changed': {}}
    # curves
    p = os.path.join(d, 'curves.json')
    if os.path.exists(p):
        for c in json.load(open(p, encoding='utf8')):
            if not (c.get('fr') or c.get('z')):
                continue
            cands = [r for r in rows.get(c.get('file'), []) if r.get('model') == c['model']]
            row = next((r for r in cands if js_num(r.get('nominal_ohms')) == js_num(c.get('ohms'))), None)
            if row is None and len({js_num(r.get('nominal_ohms')) for r in cands}) == 1:
                row = cands[0]
            if row is None:
                print('curve skipped (no row with that impedance):', c.get('brand'), c['model'], c.get('ohms'), c.get('file'))
                continue
            ohms = row.get('nominal_ohms') if row else c.get('ohms')
            key = f"{c['brand']}|{c['model']}|{js_num(ohms)}"
            # the semi-inductance voice coil fitted to the impedance curve (tools/zfit.py), with the row's T/S
            semi = zfit.fit(c.get('z'), row) if (c.get('z') and row) else None
            curves[key] = {k: v for k, v in {
                'fr': compact(c.get('fr'), 24, 'db'),
                'z': compact(c.get('z'), 12, 'ohm'),
                'ref': c.get('fr_ref'),
                'src': c.get('fr_src') or c.get('z_src'),
                'how': c.get('how'),
                'semi': semi,
            }.items() if v}
            stats['curves'] += 1
    # outlines judged by eye
    p = os.path.join(d, 'profiles_check.json')
    if os.path.exists(p):
        for k, v in json.load(open(p, encoding='utf8')).items():
            if k in profiles and v.get('verdict') == 'bad' and profiles[k].get('ok') is not False:
                profiles[k]['ok'] = False
                profiles[k]['notes'] = (profiles[k].get('notes') or []) + [f"checked by eye {TODAY}: {v.get('why', 'wrong')}"]
                stats['prof_bad'] += 1
    # outlines traced from the manufacturer's own drawings, and which rows use them
    p = os.path.join(d, 'profiles_new.json')
    if os.path.exists(p):
        for k, v in json.load(open(p, encoding='utf8')).items():
            rowsfor = v.pop('rows', [])
            profiles[k] = v
            stats['prof_new'] += 1
            if v.get('ok'):
                for mk in rowsfor:
                    model, f = mk.rsplit('|', 1)
                    for r in rows.get(f, []):
                        if r.get('model') == model:
                            r['prof_file'] = k
                            stats['prof_linked'] += 1

for f, rr in rows.items():
    save(f, rr)
save('driver_curves.json', dict(sorted(curves.items())))
save('profiles.json', profiles, indent=0)
print(('DRY ' if DRY else '') + json.dumps(stats))
