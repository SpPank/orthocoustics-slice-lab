"""Measure a driver's dust cap (and whizzer / phase plug) from a product photo seen from the front, at an angle.

The frame's front face is a circle of known diameter (dims.outer_dia). In a photo taken from in front and above it is
an ellipse: its width is the diameter, its height gives the camera's tilt (b / a = cos tilt). The dust cap's rim is a
smaller circle further back, on the cone: its ellipse has the same tilt, its width gives the cap's diameter and the
drop of its centre below the frame's centre gives how far back it sits (drop / sin tilt). Orthographic camera assumed
(product photos are shot from far off; a few per cent).

  1. the frame: the photo's background (near white, reached from the border) is cut away; the outline's left and
     right ends are the frame's width, its top edge the far half of the ellipse: least squares for the centre height
     and the half-height (outliers such as mounting ears trimmed);
  2. the rings inside it: every ellipse of the frame's tilt centred under the frame's centre, scored by how strongly
     the photo's brightness changes across it all the way round (a low percentile of the edge strength along it, so a
     partial edge does not count); the best few distinct ones are the candidates;
  3. a contact sheet shows each photo with the frame (green) and the candidates (A red, B orange, C cyan) labelled
     with the diameter and depth each would mean; a person picks one, or none.

Usage (from the repo):  python tools/conecap.py fit <tasks.json> <out.json> [--sheet <dir>]
  tasks.json: [{"key": "B&C|12NDL76", "outer": 315, "photo": "<path to an image>", ...}, ...]
  out.json:   the same list with "frame": {xc, yc, a, b}, "tilt" (degrees), "cands": [{d, z, ac, dy, k, score}]
The picks are turned into data/cone_caps.json by tools/conecap_merge.py.
"""
import json, os, sys, math, warnings

warnings.filterwarnings('ignore')
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

WORK = 700  # photos are worked on at this width (px)


def load(path):
    im = Image.open(path)
    if im.mode in ('RGBA', 'LA', 'P'):
        im = im.convert('RGBA')
        bg = Image.new('RGBA', im.size, (255, 255, 255, 255))
        im = Image.alpha_composite(bg, im)
    im = im.convert('RGB')
    if im.width != WORK:
        im = im.resize((WORK, max(1, round(im.height * WORK / im.width))), Image.LANCZOS)
    return im


def background(im, tol=28):
    """pixels of the near-white (or near the corner colour) background reached from the border: True"""
    a = np.asarray(im).astype(np.int16)
    h, w, _ = a.shape
    corners = np.array([a[0, 0], a[0, -1], a[-1, 0], a[-1, -1]])
    ref = np.median(corners, axis=0)
    near = (np.abs(a - ref).max(axis=2) <= tol) | (a.min(axis=2) >= 238)
    img = Image.fromarray((near * 255).astype(np.uint8), 'L').copy()  # (a copy: an array's own image ignores floodfill)
    for x in range(0, w, 7):
        for y in (0, h - 1):
            if img.getpixel((x, y)) == 255:
                ImageDraw.floodfill(img, (x, y), 128)
    for y in range(0, h, 7):
        for x in (0, w - 1):
            if img.getpixel((x, y)) == 255:
                ImageDraw.floodfill(img, (x, y), 128)
    return np.asarray(img) == 128


def _arc_fit(top, xs, xc, a):
    """the top edge's columns against the far half of an ellipse centred at xc of half-width a: (yc, b, q, frac)"""
    u = (xs - xc) / a
    m = (np.abs(u) <= 0.88) & (top[xs] >= 0)
    if m.sum() < 15:
        return None
    X, Y = np.sqrt(1 - u[m] ** 2), top[xs][m]
    keep = np.ones(len(X), bool)
    for _ in range(6):
        if keep.sum() < 8:
            return None
        A = np.stack([np.ones(keep.sum()), -X[keep]], 1)
        (yc, b), *_ = np.linalg.lstsq(A, Y[keep], rcond=None)
        res = Y - (yc - b * X)
        s = max(1.5, 2.5 * np.median(np.abs(res[keep])))
        keep = np.abs(res) <= s
    q = float(np.median(np.abs(res[keep]))) if keep.any() else 99
    return float(yc), float(abs(b)), q, float(keep.mean())


def fit_frame(im, region=None):
    """the frame's front face: {xc, yc, a, b, q}. The outline's left and right ends are the frame's width; when the
    photo shows two drivers side by side (a front and a back view overlapping), the ellipse anchored at one end with
    the best-fitting width. region = (x0, x1): only those columns."""
    bg = background(im)
    obj = ~bg
    h, w = obj.shape
    xs_all = np.arange(w)
    cols = np.where(obj.any(axis=0))[0]
    if region:
        cols = cols[(cols >= region[0]) & (cols <= region[1])]
    if len(cols) < 20:
        return None
    top = np.array([np.argmax(obj[:, x]) if obj[:, x].any() else -1 for x in range(w)], float)
    x0, x1 = int(cols.min()), int(cols.max())
    span = np.arange(x0, x1 + 1)
    best = None
    r = _arc_fit(top, span, (x0 + x1) / 2, (x1 - x0) / 2)
    if r:
        best = {'xc': (x0 + x1) / 2, 'a': (x1 - x0) / 2, 'yc': r[0], 'b': r[1], 'q': r[2], 'fit_frac': r[3], 'how': 'full'}
    if not best or best['q'] > 1.5 or best['fit_frac'] < 0.8:
        # anchored at the left end, then the right: the width that fits the top edge best
        W = x1 - x0
        for side in (-1, 1):
            for a in np.arange(0.2 * W, 0.5 * W, 2.0):
                xc = x0 + a if side < 0 else x1 - a
                cs = np.arange(int(xc - a), int(xc + a) + 1)
                cs = cs[(cs >= x0) & (cs <= x1)]
                r = _arc_fit(top, cs, xc, a)
                if not r or r[3] < 0.75 or r[1] < 0.05 * a:
                    continue
                cand = {'xc': float(xc), 'a': float(a), 'yc': r[0], 'b': r[1], 'q': r[2], 'fit_frac': r[3],
                        'how': 'left' if side < 0 else 'right'}
                # (a wider ellipse that fits about as well wins: a small arc fits anything)
                score = r[2] + 3 * (1 - r[3]) - 0.004 * a
                if not best or score < best['q'] + 3 * (1 - best['fit_frac']) - 0.004 * best['a']:
                    best = cand
    if best:
        best = {k: (float(v) if not isinstance(v, str) else v) for k, v in best.items()}
        # a line drawing (a light disc inside a thin outline) is not a photo
        yy, xx = np.mgrid[0:h, 0:w]
        inside = ((xx - best['xc']) / best['a']) ** 2 + ((yy - best['yc']) / max(best['b'], 1)) ** 2 <= 0.8
        g = np.asarray(im.convert('L'), float)
        best['lum'] = float(g[inside].mean()) if inside.any() else 255.0
        # the background inside the ellipse: none for a frame seen from the front; a lot when the outline's top was
        # a motor (a view from behind)
        best['bgin'] = float(bg[inside].mean()) if inside.any() else 1.0
    return best


def grad(im):
    g = np.asarray(im.convert('L').filter(ImageFilter.GaussianBlur(1.2))).astype(np.float32)
    gy, gx = np.gradient(g)
    return gx, gy


def ring_scores(gx, gy, xc, yc, a, k, acs, dys, n=160, pct=30):
    """score[i, j] for the ellipse (half-width acs[i], half-height acs[i] * k) centred at (xc, yc + dys[j]): how
    strongly and how evenly the brightness steps across it, one way (the cap lighter or darker than the cone all
    round), along its far side and ends (the near side can hide behind the frame's near rim in a steep view)"""
    h, w = gx.shape
    t = np.linspace(0.85 * np.pi, 2.15 * np.pi, n)  # (y = yc + b sin t: sin t < 0 is the far, upper side)
    ct, st = np.cos(t), np.sin(t)
    out = np.zeros((len(acs), len(dys)), np.float32)
    for i, ac in enumerate(acs):
        bc = ac * k
        nx, ny = ct / ac, st / max(bc, 1e-6)
        nl = np.hypot(nx, ny)
        nx, ny = nx / nl, ny / nl
        X = np.clip(np.round(xc + ac * ct).astype(int), 0, w - 1)
        Ys = yc + np.asarray(dys)[:, None] + bc * st[None, :]
        Y = np.clip(np.round(Ys).astype(int), 0, h - 1)
        e = gx[Y, X[None, :]] * nx[None, :] + gy[Y, X[None, :]] * ny[None, :]
        out[i] = np.maximum(np.percentile(e, pct, axis=1), np.percentile(-e, pct, axis=1))
    return out


def find_rings(im, fr, outer, rmin=0.06, rmax=0.62, top=5, both=False):
    """both: the ring may sit either side of the frame's centre (a photo taken from one side, worked on transposed)"""
    gx, gy = grad(im)
    a, b = fr['a'], fr['b']
    k = b / a
    sin_t = math.sqrt(max(0.0, 1 - k * k))
    acs = np.arange(rmin, rmax, 0.004) * a
    dmax = max(0.06, 1.25 * sin_t) * a
    dys = np.arange(-dmax if both else -0.04 * a, dmax, max(1.0, 0.004 * a))
    S = ring_scores(gx, gy, fr['xc'], fr['yc'], a, k, acs, dys)
    # a ring must lie inside the frame's ellipse
    for i, ac in enumerate(acs):
        for j, dy in enumerate(dys):
            if abs(dy) + ac * k > b * 1.02 or ac > a * 0.98:
                S[i, j] = 0
    cands = []
    S2 = S.copy()
    for _ in range(top * 4):
        i, j = np.unravel_index(np.argmax(S2), S2.shape)
        if S2[i, j] <= 0:
            break
        ac, dy = float(acs[i]), float(dys[j])
        # refine the tilt of this ring a little (perspective: a deeper ring is seen slightly more face-on)
        best = (S2[i, j], k)
        for kk in np.linspace(k * 0.85, min(1.0, k * 1.15), 9):
            s = ring_scores(gx, gy, fr['xc'], fr['yc'], a, kk, [ac], [dy])[0, 0]
            if s > best[0]:
                best = (s, float(kk))
        cands.append({'ac': ac, 'dy': dy, 'k': best[1], 'score': float(best[0])})
        # suppress its neighbourhood
        di = max(2, int(0.05 * a / (0.004 * a)))
        dj = max(2, int(0.05 * a / max(1.0, 0.004 * a)))
        S2[max(0, i - di) : i + di + 1, max(0, j - dj) : j + dj + 1] = 0
        if len(cands) >= top:
            break
    mm = outer / (2 * a)  # mm per px
    for c in cands:
        c['d'] = round(2 * c['ac'] * mm, 1)
        c['z'] = round(abs(c['dy']) * mm / sin_t, 1) if sin_t > 0.25 else None
    return cands


COLS = [(230, 40, 40), (255, 150, 0), (0, 200, 230), (190, 60, 255), (60, 200, 60)]


def ell(dr, xc, yc, a, b, col, w=2):
    dr.ellipse([xc - a, yc - b, xc + a, yc + b], outline=col, width=w)


def _draw_rings(im, fr, cands, w=2):
    im = im.copy()
    dr = ImageDraw.Draw(im)
    try:
        fb = ImageFont.truetype('arialbd.ttf', max(11, int(fr['a'] / 16) if fr else 12))
    except Exception:
        fb = ImageFont.load_default()
    T = bool(fr and fr.get('T'))  # (worked on transposed: x and y swap back here)
    E = (lambda x, y, a, b, col, w=2: ell(dr, y, x, b, a, col, w)) if T else (lambda *q, **kw: ell(dr, *q, **kw))
    if fr:
        E(fr['xc'], fr['yc'], fr['a'], fr['b'], (40, 200, 40), w)
        for n, c in enumerate(cands):
            col = COLS[n % len(COLS)]
            E(fr['xc'], fr['yc'] + c['dy'], c['ac'], c['ac'] * c['k'], col, w)
            # its letter beside it, alternating sides so neighbours do not overlap
            side = -1 if n % 2 == 0 else 1
            x, y = fr['xc'] + side * (c['ac'] + 4) - (12 if side < 0 else 0), fr['yc'] + c['dy'] - 7
            if T:
                x, y = fr['yc'] + c['dy'] - 6, fr['xc'] + side * (c['ac'] + 6) - (14 if side < 0 else 0)
            dr.text((x, y), 'ABCDE'[n], fill=col, font=fb, stroke_width=2, stroke_fill='white')
    return im


def _seen(fr):
    """the frame as it shows in the photo (a transposed fit swapped back)"""
    if fr and fr.get('T'):
        return {**fr, 'xc': fr['yc'], 'yc': fr['xc'], 'a': fr['b'], 'b': fr['a']}
    return fr


def overlay(im, fr, cands, label, size=440, zoom=True):
    """a review tile: the cone's centre enlarged with the candidate rings, under it the whole frame small and the
    candidates' numbers"""
    full = _draw_rings(im, fr, cands, 1)
    sf = _seen(fr)
    tile_h = size + 58
    if sf:
        x0 = max(0, int(sf['xc'] - sf['a'] * 1.08))
        x1 = min(im.width, int(sf['xc'] + sf['a'] * 1.08))
        y0 = max(0, int(sf['yc'] - sf['b'] - sf['a'] * 0.06))
        y1 = min(im.height, int(sf['yc'] + max(sf['b'], sf['a'] * 0.4) + sf['a'] * 0.1))
        whole = full.crop((x0, y0, x1, y1))
    else:
        whole = full
    if zoom and sf:
        # the centre: what lies within 0.6 of the frame's half-width of the cone's middle (the rings' span)
        ys = [sf['yc']] + [sf['yc'] + c['dy'] for c in cands] if not fr.get('T') else [sf['yc']]
        xs = [sf['xc']] + ([sf['xc'] + c['dy'] for c in cands] if fr.get('T') else [])
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2
        hw = sf['a'] * 0.62 if not fr.get('T') else sf['a'] * 0.62 + (max(xs) - min(xs)) / 2
        hh = max(sf['b'] * 0.62 + (max(ys) - min(ys)) / 2, hw * 0.45)
        big = _draw_rings(im.resize((im.width * 2, im.height * 2), Image.LANCZOS), _scale(fr, 2), [_scale(c, 2) for c in cands], 2)
        # a ruler along the top: ticks at every 0.05 of the frame's width either side of its middle (the cap's width
        # as a fraction of the frame's: read off where its edges fall), labelled every 0.1
        if not fr.get('T'):
            rd = ImageDraw.Draw(big)
            try:
                fr_ = ImageFont.truetype('arialbd.ttf', 20)
            except Exception:
                fr_ = ImageFont.load_default()
            ry = int(2 * (cy - hh)) + 2
            for kk in range(-12, 13):
                x = 2 * (sf['xc'] + kk * 0.05 * sf['a'])
                L = 22 if kk % 2 == 0 else 12
                rd.line([(x, ry), (x, ry + L)], fill=(255, 255, 0), width=3)
                if kk % 2 == 0 and kk:
                    rd.text((x - 14, ry + L), f'{abs(kk) * 0.05:.1f}'.lstrip('0'), fill=(255, 255, 0), font=fr_,
                            stroke_width=2, stroke_fill='black')
        crop = big.crop((int(2 * (cx - hw)), int(2 * (cy - hh)), int(2 * (cx + hw)), int(2 * (cy + hh))))
        crop.thumbnail((size, int(size * 0.6)))
        whole.thumbnail((size // 2, size // 4))
        tile = Image.new('RGB', (size, crop.height + max(whole.height, 120) + 8), 'white')
        tile.paste(crop, ((size - crop.width) // 2, 0))
        tile.paste(whole, (0, crop.height + 6))
        tx, ty = size // 2 + 6, crop.height + 8
    else:
        whole.thumbnail((size, size))
        tile = Image.new('RGB', (size, size + 58), 'white')
        tile.paste(whole, ((size - whole.width) // 2, 0))
        tx, ty = 4, size + 2
    dr = ImageDraw.Draw(tile)
    try:
        f = ImageFont.truetype('arial.ttf', 13)
    except Exception:
        f = ImageFont.load_default()
    lines = [label]
    lines += [f"{'ABCDE'[n]} {c['d']:.0f}" + (f" / {c['z']:.0f} deep" if c.get('z') is not None else '') for n, c in enumerate(cands)]
    if fr:
        lines.append(f"tilt {fr.get('tilt', 0):.0f}  fit {fr['q']:.1f}px")
    for n, t in enumerate(lines):
        dr.text((tx, ty + 16 * n), t[:40], fill=(0, 0, 0) if n else (0, 0, 160), font=f)
    return tile


def _scale(o, k):
    if not o:
        return o
    return {kk: (v * k if kk in ('xc', 'yc', 'a', 'b', 'ac', 'dy') else v) for kk, v in o.items()}


def sheet(tiles, path, cols=4):
    if not tiles:
        return
    w, h = tiles[0].size
    rows = math.ceil(len(tiles) / cols)
    os.makedirs(os.path.dirname(path) or '.', exist_ok=True)
    S = Image.new('RGB', (cols * w, rows * h), 'white')
    for n, t in enumerate(tiles):
        S.paste(t, ((n % cols) * w, (n // cols) * h))
    S.save(path)


def square_frame(im):
    """a square or many-sided frame seen straight on: its outline's box (the data's diameter is its width)"""
    obj = ~background(im)
    ys, xs = np.where(obj)
    if len(xs) < 100:
        return None
    x0, x1, y0, y1 = xs.min(), xs.max(), ys.min(), ys.max()
    return {'xc': (x0 + x1) / 2, 'yc': (y0 + y1) / 2, 'a': (x1 - x0) / 2, 'b': min((x1 - x0), (y1 - y0)) / 2,
            'q': 0.0, 'fit_frac': 1.0, 'how': 'square', 'lum': 0.0, 'bgin': 0.0}


def fit_one(task):
    im = load(task['photo'])
    work, T = im, False
    if task.get('square'):
        fr = square_frame(im)
        if not fr:
            return im, None, []
        fr['b'] = fr['a']  # (straight on)
        fr['tilt'] = 0.0
        return im, fr, find_rings(im, fr, task['outer'], task.get('rmin', 0.06), task.get('rmax', 0.62), task.get('top', 5))
    fr = fit_frame(im, task.get('region'))
    if fr and fr['b'] / fr['a'] > 1.05 and not task.get('region'):
        # taller than wide: taken from one side, so the depth runs across: worked on transposed
        frT = fit_frame(im.transpose(Image.TRANSPOSE))
        if frT and frT['b'] / frT['a'] <= 1.02 and frT['q'] <= max(2.0, fr['q'] * 1.5):
            work, fr, T = im.transpose(Image.TRANSPOSE), frT, True
            fr['T'] = True
    if not fr or fr['b'] / fr['a'] < 0.12 or fr['b'] / fr['a'] > 1.08 or fr.get('lum', 0) > 200:
        return im, None, []
    fr['tilt'] = math.degrees(math.acos(min(1.0, fr['b'] / fr['a'])))
    cands = find_rings(
        work, fr, task['outer'], task.get('rmin', 0.06), task.get('rmax', 0.62), task.get('top', 5), both=T
    )
    return im, fr, cands


def main():
    args = sys.argv[1:]
    if not args or args[0] != 'fit':
        print(__doc__)
        return
    tasks = json.load(open(args[1], encoding='utf8'))
    out_path = args[2]
    sheet_dir = args[args.index('--sheet') + 1] if '--sheet' in args else None
    per = int(args[args.index('--per') + 1]) if '--per' in args else 12
    out, tiles, n_sheet = [], [], 0
    for n, t in enumerate(tasks):
        try:
            im, fr, cands = fit_one(t)
        except Exception as e:
            print('fail', t.get('key'), e)
            im, fr, cands = None, None, []
        r = dict(t)
        r['frame'] = fr
        r['cands'] = cands
        out.append(r)
        if sheet_dir and im is not None:
            tiles.append(overlay(im, fr, cands, f"{n} {t.get('label') or t['key']}"))
            if len(tiles) == per:
                os.makedirs(sheet_dir, exist_ok=True)
                sheet(tiles, os.path.join(sheet_dir, f'sheet_{n_sheet:03d}.png'))
                tiles, n_sheet = [], n_sheet + 1
    if sheet_dir and tiles:
        os.makedirs(sheet_dir, exist_ok=True)
        sheet(tiles, os.path.join(sheet_dir, f'sheet_{n_sheet:03d}.png'))
    json.dump(out, open(out_path, 'w', encoding='utf8'), indent=1)
    print(f'{len(out)} photos, {sum(1 for r in out if r["frame"])} frames found')


if __name__ == '__main__':
    main()
