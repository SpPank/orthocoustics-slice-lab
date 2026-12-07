"""Cones and dust caps from product photos, brand by brand (the steps around tools/conecap.py).

  python tools/conecap_run.py lib                      the built library (index.html) -> tools/raw/cc/lib.json
  python tools/conecap_run.py models <slug> <regex>    the brand's models (impedance versions and copies as one)
                                                       -> tools/raw/cc/<slug>/models.json
  python tools/conecap_run.py fetch <slug>             their photos: Parts Express product pages (by SKU) and the
                                                       photos inside the maker's datasheet PDFs we already have
  python tools/conecap_run.py fit <slug>               fit every photo, pick the best view per model, contact sheets
                                                       -> fits.json, sheets/sheet_NNN.png
  python tools/conecap_run.py merge [slugs]            every brand's picks.json (or just these) -> data/cone_caps.json
  python tools/conecap_run.py pick <slug> <lines.txt>  picks as short lines (see cmd_pick); hints re-fit at once
  python tools/conecap_run.py depth <slug>             picks measured straight on: their depth from a photo at an
                                                       angle (the same diameter, only the drop searched)
  python tools/conecap_run.py check <slug>             the app's cone and cap (tools/conecap_shape.js) drawn back
                                                       onto each picked photo -> check/check_NNN.png

picks.json (written by whoever looks at the sheets): {"<model key>": {"photo": n, "ring": "A" | {"d": mm, "z": mm},
  "cone": "s" | "c", "cap": "dome" | "low" | "flat" | "inv" | "plug" | "none", "wz": "B" (a whizzer's ring), "note": ""}}
  or {"<model key>": {"skip": "why"}} when no photo shows it. A model's extra photos (maker's site) can be listed in
  tools/raw/cc/<slug>/extra.json: {"<model key>": ["https://...jpg", ...]}.
"""
import json, os, re, sys, time, math, urllib.request, urllib.parse, warnings
import numpy as np

warnings.filterwarnings('ignore')
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import conecap as C
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CC = os.path.join(ROOT, 'tools', 'raw', 'cc')
UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36'
PE_IMG = 'https://www.parts-express.com/SSP%20Applications/PartsExpress@SuiteCentric/SCA%202019.1/img/'


def jload(p, d=None):
    try:
        return json.load(open(p, encoding='utf8'))
    except Exception:
        return d


def jsave(p, o):
    os.makedirs(os.path.dirname(p), exist_ok=True)
    json.dump(o, open(p, 'w', encoding='utf8'), indent=1, ensure_ascii=False)


def norm(s):
    return re.sub(r'[^A-Z0-9]', '', str(s or '').upper())


def bnorm(b):
    return re.sub(r'(SPEAKERS|AUDIO|PRO)$', '', norm(b))


def base(m):
    m = re.sub(r'\s*\((spec sheet|discontinued)\)', '', str(m or ''))
    return re.sub(r'\s+\d+(\.\d+)?Ω$', '', m).strip()


def mnorm(b, m):
    """as build.js: the model without the brand in front or an impedance version's -4 / -8 / -16"""
    k = norm(re.sub(r'[-\s](4|8|16)(\s*ohms?)?$', '', base(m), flags=re.I))
    for p in (norm(b), bnorm(b)):
        if p and k.startswith(p) and len(k) > len(p) + 1:
            return k[len(p) :]
    return k


def get(url, path=None, tries=2):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': UA})
            data = urllib.request.urlopen(req, timeout=30).read()
            time.sleep(0.3)
            if path:
                os.makedirs(os.path.dirname(path), exist_ok=True)
                open(path, 'wb').write(data)
            return data
        except Exception as e:
            err = e
            time.sleep(1.0)
    print('  get failed', url, err)
    return None


# ---------------------------------------------------------------- lib, models
def cmd_lib():
    h = open(os.path.join(ROOT, 'index.html'), encoding='utf8').read()
    i = h.index('window.DRIVER_LIB=') + len('window.DRIVER_LIB=')
    j = h.index(';window.HORN_LIB')
    lib = json.loads(h[i:j])
    jsave(os.path.join(CC, 'lib.json'), lib)
    print(len(lib), 'drivers')


def mfr_rows():
    rows = jload(os.path.join(ROOT, 'data', 'mfr_drivers.json'), [])
    return {(r['brand'], r['model']): r for r in rows}


def cmd_models(slug, rx):
    lib = jload(os.path.join(CC, 'lib.json'))
    mfr = mfr_rows()
    R = re.compile(rx, re.I)
    models = {}
    for d in lib:
        if d.get('type') == 'cd' or not R.search(d.get('b') or ''):
            continue
        fk = bnorm(d['b']) + '|' + mnorm(d['b'], d.get('m'))
        m = models.setdefault(fk, {'fk': fk, 'entries': [], 'skus': [], 'pdfs': [], 'urls': [], 'names': []})
        m['entries'].append(d['k'])
        m['names'].append(base(d.get('m')))
        dims = d.get('dims') or {}
        if dims.get('outer_dia'):
            m['outer'] = max(m.get('outer') or 0, dims['outer_dia'])
        if dims.get('vc_dia'):
            m['vc'] = dims['vc_dia']
        if d.get('size'):
            m['size'] = d['size']
        if d.get('Sd'):
            m['Sd'] = d['Sd']
        if d.get('hf'):
            m['hf'] = True
        u = d.get('url') or ''
        mm = re.search(r'-(\d{3}-\d{3,4})$', u)
        if 'parts-express.com' in u and mm and mm.group(1) not in m['skus']:
            m['skus'].append(mm.group(1))
        if u and u not in m['urls']:
            m['urls'].append(u)
        r = mfr.get((d['b'], re.sub(r'\s+\d+Ω$', '', base(d.get('m')))))
        if r:
            for f in (r.get('datasheet_file'),):
                if f and f not in m['pdfs']:
                    m['pdfs'].append(f)
            if r.get('product_url') and r['product_url'] not in m['urls']:
                m['urls'].append(r['product_url'])
    out = []
    for m in models.values():
        # the key: brand and the shortest plain name (no impedance suffix)
        ks = sorted(m['entries'], key=lambda k: k.startswith('WinISD:'))  # (a catalog's spelling before WinISD's)
        b = next(d['b'] for d in lib if d['k'] == ks[0])
        nm = sorted(set(m['names']), key=lambda s: (bool(re.search(r'[-\s](4|8|16)$', s)), len(s)))[0]
        m['key'] = f'{b}|{nm}'
        if not m.get('outer'):
            # no frame size in the data: the one the app draws (driverDims: 1.2 x the cone's diameter from Sd), so
            # the cap keeps the photo's proportion to the frame drawn
            m['outer_guess'] = True
            m['outer'] = round(1.2 * 20 * math.sqrt(m['Sd'] / math.pi)) if m.get('Sd') else None
        out.append(m)
    out.sort(key=lambda m: m['key'])
    jsave(os.path.join(CC, slug, 'models.json'), out)
    print(len(out), 'models;', sum(1 for m in out if m['skus']), 'with a Parts Express SKU;',
          sum(1 for m in out if m['pdfs']), 'with a datasheet PDF;', sum(1 for m in out if m.get('outer_guess')), 'size guessed')


# ---------------------------------------------------------------- photos
def pe_images(sku, d, page_url=None):
    """the product's photos: the names on its product page, else HR_0 and ALT_0, ALT_1, ... up to the first missing"""
    html_p = os.path.join(d, 'pages', sku + '.html')
    h = open(html_p, encoding='utf8', errors='ignore').read() if os.path.exists(html_p) else ''
    if sku + '_' not in h and page_url:
        data = get(page_url, html_p)
        h = data.decode('utf8', 'ignore') if data else ''
    names = []
    for n in re.findall(re.escape(sku) + r'_(HR_\d+\.default|ALT_\d+|HR_\d+)\.jpg', h):
        if n not in names:
            names.append(n)
    probe = not names
    if probe:
        names = ['HR_0.default'] + [f'ALT_{i}' for i in range(6)]
    out = []
    for n in names:
        p = os.path.join(d, 'img', f'{sku}_{n}.jpg')
        if not os.path.exists(p):
            get(PE_IMG + f'{sku}_{n}.jpg?resizeid=104&resizeh=600&resizew=600', p)
        if os.path.exists(p) and os.path.getsize(p) > 3000:
            out.append({'path': p, 'src': f'https://www.parts-express.com/{sku} ({n})'})
        elif probe and n.startswith('ALT'):
            break
    return out


def pdf_images(rel, d):
    import pymupdf

    path = os.path.join(ROOT, 'data', rel)
    if not os.path.exists(path):
        return []
    out = []
    doc = pymupdf.open(path)
    for pno in range(min(2, len(doc))):
        for n, img in enumerate(doc[pno].get_images(full=True)):
            try:
                pix = pymupdf.Pixmap(doc, img[0])
                if pix.width < 200 or pix.height < 120:
                    continue
                if pix.n - pix.alpha >= 4:
                    pix = pymupdf.Pixmap(pymupdf.csRGB, pix)
                import hashlib

                p = os.path.join(d, 'img', f'pdf_{hashlib.md5(rel.encode()).hexdigest()[:10]}_{pno}_{n}.png')
                if not os.path.exists(p):
                    os.makedirs(os.path.dirname(p), exist_ok=True)
                    pix.save(p)
                out.append({'path': p, 'src': f'{os.path.basename(rel)} (photo {pno}.{n})'})
            except Exception as e:
                print('  pdf image', rel, e)
    return out


def cmd_fetch(slug):
    d = os.path.join(CC, slug)
    models = jload(os.path.join(d, 'models.json'))
    extra = jload(os.path.join(d, 'extra.json'), {})
    for i, m in enumerate(models):
        ph = []
        for sku in m['skus']:
            ph += pe_images(sku, d, next((u for u in m['urls'] if u.endswith(sku)), None))
        for rel in m['pdfs']:
            ph += pdf_images(rel, d)
        for u in extra.get(m['key'], []):
            ext = os.path.splitext(urllib.parse.urlparse(u).path)[1] or '.jpg'
            p = os.path.join(d, 'img', f'x_{i}_{len(ph)}{ext}')  # (numbered, never named after the driver)
            if not os.path.exists(p):
                get(u, p)
            if os.path.exists(p):
                ph.append({'path': p, 'src': u})
        m['photos'] = ph
        print(f'{i + 1}/{len(models)} {m["key"]}: {len(ph)} photos', flush=True)
    jsave(os.path.join(d, 'models.json'), models)


# ---------------------------------------------------------------- fit + sheets
def goodness(fr, cands):
    """how good a photo is for measuring: a front view at an angle, the frame well fitted, nothing but the driver
    inside its ellipse (a view from behind fits the motor's top, with background inside)"""
    if not fr:
        return -1
    if fr.get('bgin', 0) > 0.06:
        return -0.5
    t = fr['tilt']
    g = 3 if 35 <= t <= 78 else 1.8 if 15 <= t < 35 else 1.2 if t < 15 else 0
    g -= min(2, fr['q'] / 2) + 4 * fr.get('bgin', 0) + 2 * max(0, 0.9 - fr.get('fit_frac', 1))
    g += min(1.0, fr['a'] / 300)  # (a bigger frame: more pixels on the cap)
    return g


def thumb_strip(photos, chosen, size=72):
    S = Image.new('RGB', (size * max(1, len(photos)), size + 14), 'white')
    dr = ImageDraw.Draw(S)
    for n, p in enumerate(photos):
        try:
            im = Image.open(p['path']).convert('RGB')
            im.thumbnail((size - 4, size - 4))
            S.paste(im, (n * size + 2, 2))
        except Exception:
            pass
        dr.text((n * size + 3, size), f'{n}', fill=(200, 0, 0) if n == chosen else (0, 0, 0))
    return S


def tile_for(m, n, ph, fr, cands, size=660, height=640):
    im = C.load(ph['path'])
    # (the tile says its number only, never the driver's brand or model: models.json[n] is the model)
    t = C.overlay(im, fr, cands, f"{n}" + (' (size?)' if m.get('outer_guess') else ''), size)
    strip = thumb_strip(m['photos'], m.get('best'))
    strip.thumbnail((size, 64))
    t.thumbnail((size, height - strip.height - 4))
    T = Image.new('RGB', (size, height), 'white')
    T.paste(t, (0, 0))
    T.paste(strip, (0, height - strip.height))
    ImageDraw.Draw(T).rectangle([0, 0, size - 1, height - 1], outline=(200, 200, 200))
    return T


def fit_model(m, photo=None, hint=None):
    res = []
    for n, ph in enumerate(m.get('photos', [])):
        if photo is not None and n != photo:
            res.append(None)
            continue
        task = {'photo': ph['path'], 'outer': m['outer'] or 300, 'top': 5}
        if hint:
            task.update(hint)
        try:
            im, fr, cands = C.fit_one(task)
        except Exception as e:
            fr, cands = None, []
        res.append({'frame': fr, 'cands': cands, 'g': goodness(fr, cands)})
    return res


def cmd_fit(slug, only=None):
    d = os.path.join(CC, slug)
    models = jload(os.path.join(d, 'models.json'))
    fits = jload(os.path.join(d, 'fits.json'), {}) if only else {}
    hints = jload(os.path.join(d, 'hints.json'), {})
    tiles, ns = [], 0
    sd = os.path.join(d, 'sheets' if not only else 'resheets')
    if os.path.isdir(sd):
        for f in os.listdir(sd):
            os.remove(os.path.join(sd, f))
    for n, m in enumerate(models):
        if only and m['key'] not in only:
            continue
        if not m.get('photos') or not m.get('outer'):
            fits[m['key']] = {'none': 'no photos' if not m.get('photos') else 'no size'}
            continue
        h = hints.get(m['key'], {})
        hk = {k: v for k, v in h.items() if k in ('rmin', 'rmax', 'region', 'top', 'square')}
        if h.get('w'):  # (the cap's width as a fraction of the frame's, read off the ruler: search within 12 % of it)
            hk.update(rmin=h['w'] * 0.88, rmax=h['w'] * 1.12, top=3)
        res = fit_model(m, h.get('photo'), hk)
        best = h.get('photo')
        if best is None:
            best = max(range(len(res)), key=lambda i: res[i]['g'] if res[i] else -9)
        m['best'] = best
        r = res[best]
        fits[m['key']] = {'best': best, 'frame': r['frame'], 'cands': r['cands'],
                          'all': [{'tilt': x['frame']['tilt'] if x and x['frame'] else None, 'g': x['g'] if x else None} for x in res]}
        tiles.append(tile_for(m, n, m['photos'][best], r['frame'], r['cands']))
        if len(tiles) == 6:
            C.sheet(tiles, os.path.join(sd, f'sheet_{ns:03d}.png'), 2)
            tiles, ns = [], ns + 1
        print(f'{n} {m["key"]}: photo {best}, tilt {r["frame"]["tilt"]:.0f}' if r['frame'] else f'{n} {m["key"]}: no frame', flush=True)
    if tiles:
        os.makedirs(sd, exist_ok=True)
        C.sheet(tiles, os.path.join(sd, f'sheet_{ns:03d}.png'), 2)
    jsave(os.path.join(d, 'fits.json'), fits)
    jsave(os.path.join(d, 'models.json'), models)


# ---------------------------------------------------------------- picks from short lines
def cmd_pick(slug, path):
    """picks written as lines '<tile number or model key> <what> [cap kind] [cone] [note ...]' (a key with spaces in
    quotes). what: a candidate letter (A-E), 'skip', 'w=0.31' (the cap's width read off the ruler: a hint, re-fit),
    'photo=2' (use that photo: a hint, re-fit), 'photo=2,square' (straight on, a square or many-sided frame),
    'wz=B' after the letter for a whizzer, 'none' (no ring: a seamless cone) and a note after ' -- '. Each pick takes
    the candidates of the fit as it stands (fits.json)."""
    import shlex

    d = os.path.join(CC, slug)
    models = jload(os.path.join(d, 'models.json'), [])
    fits = jload(os.path.join(d, 'fits.json'), {})
    picks = jload(os.path.join(d, 'picks.json'), {})
    hints = jload(os.path.join(d, 'hints.json'), {})
    refit = []
    for line in open(path, encoding='utf8'):
        line = line.split('#')[0].strip()
        if not line:
            continue
        # (a note after ' -- ' is taken as it stands: its words are never read as kinds)
        line, _, note2 = line.partition(' -- ')
        t = shlex.split(line, posix=False)
        t = [x.strip('"') for x in t]
        key = models[int(t[0])]['key'] if t[0].isdigit() else t[0]
        what = t[1]
        rest = t[2:]
        if what == 'skip':
            picks[key] = {'skip': ' '.join(rest) or 'no usable photo'}
            continue
        if what.startswith(('w=', 'photo=')):
            h = {}
            for kv in what.split(','):
                if kv == 'square':
                    h['square'] = True
                else:
                    k, v = kv.split('=')
                    h[k] = float(v) if k == 'w' else int(v)
            hints[key] = h
            refit.append(key)
            continue
        f = fits.get(key, {})
        # what = 'none': no ring at all (a seamless cone, e.g. a dish with no cap seam: its depth stays generic)
        pk = {'ring': None if what == 'none' else what, 'cap': 'none' if what == 'none' else 'dome', 'cone': 's',
              'photo': f.get('best'), 'cands': f.get('cands', []), 'frame': f.get('frame')}
        notes = []
        for r in rest:
            if r in CAP_H or r in ('plug', 'none'):
                pk['cap'] = r
            elif r in ('s', 'c', 'd'):
                pk['cone'] = r
            elif r.startswith('wz='):
                pk['wz'] = r[3:]
            else:
                notes.append(r)
        if notes or note2:
            pk['note'] = ' '.join(notes + ([note2.strip()] if note2 else []))
        picks[key] = pk
    jsave(os.path.join(d, 'picks.json'), picks)
    jsave(os.path.join(d, 'hints.json'), hints)
    print(len(picks), 'picks;', len(refit), 'to re-fit')
    if refit:
        cmd_fit(slug, refit)


# ---------------------------------------------------------------- depth: a cap measured straight on, found at an angle
def ring_of(p, cands):
    r = p.get('ring')
    if isinstance(r, dict):
        return r
    if isinstance(r, str) and r and 'ABCDE'.index(r) < len(cands):
        return cands['ABCDE'.index(r)]
    return None


def cmd_depth(slug):
    """for picks whose ring has no depth (a straight-on photo): the same diameter searched for in the model's photos
    taken at an angle (only the ring's drop below the frame's centre is free) -> pick['zfit']"""
    d = os.path.join(CC, slug)
    models = {m['key']: m for m in jload(os.path.join(d, 'models.json'), [])}
    fits = jload(os.path.join(d, 'fits.json'), {})
    picks = jload(os.path.join(d, 'picks.json'), {})
    n = 0
    for key, p in picks.items():
        if p.get('skip') or key not in models:
            continue
        rc = ring_of(p, p.get('cands') or fits.get(key, {}).get('cands', []))
        p.pop('zfit', None)
        if not rc or rc.get('z') is not None:
            continue
        m = models[key]
        best = None
        for i, ph in enumerate(m.get('photos', [])):
            im = C.load(ph['path'])
            fr = C.fit_frame(im)
            if not fr or fr.get('bgin', 1) > 0.06 or fr['q'] > 1.5 or fr.get('lum', 0) > 200:
                continue
            k = fr['b'] / fr['a']
            if not 0.25 <= k <= 0.85:
                continue
            fr['tilt'] = math.degrees(math.acos(k))
            ac = rc['d'] / m['outer'] * fr['a']
            gx, gy = C.grad(im)
            st = math.sqrt(1 - k * k)
            # (a cap sits 4 to 22 % of the frame's diameter behind its front face: the picks measured at an angle
            # all fall in 8 to 15 %)
            mm = m['outer'] / (2 * fr['a'])
            dys = np.arange(0.04 * m['outer'] * st / mm, 0.22 * m['outer'] * st / mm, 1.0)
            acs = [ac * 0.97, ac, ac * 1.03]
            S = C.ring_scores(gx, gy, fr['xc'], fr['yc'], fr['a'], k, acs, dys)
            i0, j0 = np.unravel_index(np.argmax(S), S.shape)
            sc = float(S[i0, j0])
            if not best or sc > best['score']:
                mm = m['outer'] / (2 * fr['a'])
                best = {'photo': i, 'frame': fr, 'ac': float(acs[i0]), 'dy': float(dys[j0]), 'k': k, 'score': sc,
                        'z': round(float(dys[j0]) * mm / st, 1), 'd': rc['d']}
        if best and best['score'] >= 1.0:
            p['zfit'] = best
            n += 1
            print(f'{key}: depth {best["z"]} from photo {best["photo"]} (score {best["score"]:.1f})')
    jsave(os.path.join(d, 'picks.json'), picks)
    print(n, 'depths found')


# ---------------------------------------------------------------- check: the app's shape drawn back onto the photo
def cmd_check(slug):
    import subprocess

    d = os.path.join(CC, slug)
    models = {m['key']: m for m in jload(os.path.join(d, 'models.json'), [])}
    fits = jload(os.path.join(d, 'fits.json'), {})
    picks = jload(os.path.join(d, 'picks.json'), {})
    keys = [{'key': k, 'entry': models[k]['entries'][0]} for k, p in picks.items() if k in models and not p.get('skip')]
    n_of = {m['key']: i for i, m in enumerate(jload(os.path.join(d, 'models.json'), []))}
    kf, of, cf = (os.path.join(d, n) for n in ('check_keys.json', 'check_shapes.json', 'check_cc.json'))
    jsave(kf, keys)
    jsave(cf, entries(slug))  # (this brand's picks as they stand, not data/cone_caps.json)
    subprocess.run(['node', os.path.join(ROOT, 'tools', 'conecap_shape.js'), kf, of, cf], check=True)
    shapes = jload(of, {})
    tiles, ns = [], 0
    sd = os.path.join(d, 'check')
    if os.path.isdir(sd):
        for f in os.listdir(sd):
            os.remove(os.path.join(sd, f))
    for k in keys:
        key, m, p = k['key'], models[k['key']], picks[k['key']]
        sh, f = shapes.get(key), fits.get(key, {})
        photo = p.get('photo', f.get('best'))
        fr = p.get('frame') or f.get('frame')
        if p.get('zfit'):  # (the depth came from a photo at an angle: show that one)
            photo, fr = p['zfit']['photo'], p['zfit']['frame']
        if not sh or fr is None or photo is None:
            continue
        im = C.load(m['photos'][photo]['path'])
        dr = ImageDraw.Draw(im)
        mmpx = m['outer'] / (2 * fr['a'])
        ct = fr['b'] / fr['a']
        st = math.sqrt(max(0, 1 - ct * ct))

        # (a photo worked on transposed: the depth runs across, to the side the picked ring lies)
        T = bool(fr.get('T'))
        cands = p.get('cands') or f.get('cands', [])
        pr = p.get('ring')
        sg = 1  # (a depth from a second photo was searched below the frame's centre only)
        if not p.get('zfit') and isinstance(pr, str) and pr and 'ABCDE'.index(pr) < len(cands):
            sg = 1 if cands['ABCDE'.index(pr)]['dy'] >= 0 else -1

        def E(x, y, a, b, col, w):
            C.ell(dr, y, x, b, a, col, w) if T else C.ell(dr, x, y, a, b, col, w)

        def ring(r, z, col, w=1):
            E(fr['xc'], fr['yc'] + sg * z * st / mmpx, r / mmpx, r * ct / mmpx, col, w)

        E(fr['xc'], fr['yc'], fr['a'], fr['b'], (40, 200, 40), 1)
        # only the rings that matter: the surround's two edges (blue), the dust cap's rim and half-way up its dome
        # (red), a whizzer's rim (red), a phase plug's base and middle (orange)
        cone = sh['cone']
        at = lambda r0: min(cone, key=lambda q: abs(q[0] - r0) + (0 if q[1] >= 0 else 1e3))
        ring(cone[0][0], cone[0][1], (0, 120, 255), 2)
        ring(sh['rI'], at(sh['rI'])[1], (0, 120, 255), 2)
        if sh.get('rC'):
            ring(sh['rC'], at(sh['rC'])[1], (255, 40, 40), 2)
            ring(sh['rC'] / 2, at(sh['rC'] / 2)[1], (255, 40, 40), 1)
        for r in sh.get('rings', [])[3:]:
            ring(r, at(r)[1], (255, 40, 40), 1)
        if sh.get('plug'):
            pl = sh['plug']
            ring(pl[1][0], pl[1][1], (255, 160, 0), 2)
            ring(pl[len(pl) // 2][0], pl[len(pl) // 2][1], (255, 160, 0), 1)
        tiles.append(C.overlay(im, fr, [], f'{n_of[key]}  zN {sh["zN"]:.0f}', 660))
        if len(tiles) == 6:
            C.sheet(tiles, os.path.join(sd, f'check_{ns:03d}.png'), 2)
            tiles, ns = [], ns + 1
    if tiles:
        os.makedirs(sd, exist_ok=True)
        C.sheet(tiles, os.path.join(sd, f'check_{ns:03d}.png'), 2)
    print(ns + (1 if tiles else 0), 'check sheets in', sd)


# ---------------------------------------------------------------- merge
CAP_H = {'dome': 0.13, 'low': 0.07, 'flat': 0.0, 'inv': -0.08}  # (height / diameter: as the check sheets show the photos' caps)


def entries(slug):
    """one brand's picks as data/cone_caps.json entries"""
    d = os.path.join(CC, slug)
    picks = jload(os.path.join(d, 'picks.json'), {})
    fits = jload(os.path.join(d, 'fits.json'), {})
    models = {m['key']: m for m in jload(os.path.join(d, 'models.json'), [])}
    out = {}
    for key, p in picks.items():
        if p.get('skip') or key not in models:
            continue
        m, f = models[key], fits.get(key, {})
        photo = p.get('photo', f.get('best'))
        cands = p.get('cands') or f.get('cands', [])

        def ring(r):
            if isinstance(r, dict):
                return r
            if isinstance(r, str) and r and 'ABCDE'.index(r) < len(cands):
                return cands['ABCDE'.index(r)]
            return None

        rc = ring(p.get('ring'))
        e = {'cone': p.get('cone', 's')}
        kind = p.get('cap', 'dome')
        if rc:
            z = rc.get('z') if rc.get('z') is not None else (p.get('zfit') or {}).get('z')
            if kind == 'plug':
                e['plug'] = round(rc['d'])
                if z is not None:  # (the plug's ring is its base, where it leaves the cone: the neck; its tip in front)
                    e['zc'] = round(z, 1)
                    e['zp'] = round(max(0, z - rc['d'] / 2))
            elif kind == 'none':
                pass  # (no dust cap: the ring was only a guide)
            else:
                e['cap'] = round(rc['d'])
                e['ch'] = round(CAP_H.get(kind, 0.13) * rc['d'], 1)
                if z is not None:
                    e['zc'] = round(z, 1)
        for f2 in ('sr', 'so'):  # (the surround's inner / outer edge: a ring letter or {"d": mm})
            rs = ring(p.get(f2))
            if rs:
                e[f2] = round(rs['d'])
        rw = ring(p.get('wz'))
        if rw:
            e['wz'] = round(rw['d'])
            if rw.get('z') is not None:
                e['zw'] = round(rw['z'], 1)
        if m.get('vc'):
            e['vc'] = m['vc']
        if photo is not None and m.get('photos') and photo < len(m['photos']):
            e['src'] = m['photos'][photo]['src']
        if p.get('note'):
            e['note'] = p['note']
        out[key] = e
        for k2 in p.get('also', []):  # (other models with the very same cone, e.g. a re-badged version)
            out[k2] = dict(e, note=(e.get('note', '') + f' (as {key})').strip())
    return out


def cmd_merge(only=None):
    out = {'_about': 'Cones and dust caps measured from product photos (tools/conecap.py, tools/conecap_run.py). mm. '
           'cone: s straight / c curved; cap: dust cap diameter; ch: its height (+ domed, - dished); zc: its rim '
           'behind the frame front face; wz / zw: whizzer diameter and rim depth; plug / zp: phase plug diameter '
           'and tip depth; vc: voice coil diameter; src: the photo.'}
    # (later slugs win: 'user', photos the user sent, comes after the brands; only: merge just these slugs)
    for slug in sorted(os.listdir(CC), key=lambda x: (x == 'user', x)):
        if os.path.isdir(os.path.join(CC, slug)) and (not only or slug in only):
            e = entries(slug)
            out.update(e)
            if e:
                print(f'{slug}: {len(e)}')
    jsave(os.path.join(ROOT, 'data', 'cone_caps.json'), out)
    print(len(out) - 1, 'models written to data/cone_caps.json')


if __name__ == '__main__':
    a = sys.argv[1:]
    if not a:
        print(__doc__)
    elif a[0] == 'lib':
        cmd_lib()
    elif a[0] == 'models':
        cmd_models(a[1], a[2])
    elif a[0] == 'fetch':
        cmd_fetch(a[1])
    elif a[0] == 'fit':
        cmd_fit(a[1], a[2:] or None)
    elif a[0] == 'check':
        cmd_check(a[1])
    elif a[0] == 'depth':
        cmd_depth(a[1])
    elif a[0] == 'pick':
        cmd_pick(a[1], a[2])
    elif a[0] == 'merge':
        cmd_merge(a[1:] or None)
