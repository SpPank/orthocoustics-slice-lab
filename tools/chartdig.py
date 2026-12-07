"""Read curves off spec-sheet graph images (frequency response, impedance).

A graph is a plot frame with straight grid lines and one curve. The steps, shared by every brand (a brand's runner
says only where its graphs come from, the curve's colour and the dB labels):
  1. grid: the frame and the grid lines, as long straight runs of dark pixels (find_grid);
  2. axes: a log axis (frequency, impedance) from the spacing of its lines alone, which fits only one place in the
     1, 2, 3 ... 9, 10 pattern (fit_log_axis); its decade from a hint (the frame starts at 10 or 20 Hz; an
     impedance's lowest point sits near Re). A linear dB axis from its top and bottom labels (lin_axis);
  3. curve: the dark (or coloured) pixels left once the grid lines are taken out, followed column by column
     (trace), gaps where it crossed a grid line filled in;
  4. out: the curve at 1/24 octave (resample), and a preview with the traced curve drawn over the graph, to check.
"""
import math
import numpy as np
from PIL import Image, ImageDraw

MANT = [1, 2, 3, 4, 5, 6, 7, 8, 9]


def load(path):
    im = Image.open(path).convert('RGB')
    return im, np.asarray(im).astype(np.int16)


def gray(rgb):
    return (rgb[..., 0] * 0.299 + rgb[..., 1] * 0.587 + rgb[..., 2] * 0.114).astype(np.int16)


def runs(flags):
    """[lo, hi] index runs where flags is true"""
    out, s = [], None
    for i, f in enumerate(flags):
        if f and s is None:
            s = i
        elif not f and s is not None:
            out.append((s, i - 1))
            s = None
    if s is not None:
        out.append((s, len(flags) - 1))
    return out


def find_grid(g, dark=110, frac=0.6, line_mask=None):
    """The plot frame and its grid lines: {left, right, top, bottom, v: [(lo, hi)], h: [(lo, hi)]}.
    A line is a run of columns (rows) dark over most of the frame's height (width). line_mask: the pixels that can
    be grid (default: dark ones)."""
    m = ((g < dark) if line_mask is None else line_mask).copy()
    H, W = m.shape
    m[:, :3] = m[:, -3:] = False  # (an image's own border is not the plot's frame)
    m[:3, :] = m[-3:, :] = False
    # rough frame from long rows, then refine within it
    hr = [r for r in runs(m.mean(1) > 0.3)]
    if len(hr) < 2:
        return None
    top, bottom = hr[0][0], hr[-1][1]
    vc = runs(m[top:bottom + 1].mean(0) > frac)
    if len(vc) < 2:
        return None
    left, right = vc[0][0], vc[-1][1]
    hc = runs(m[:, left:right + 1].mean(1) > frac)
    if len(hc) < 2:
        return None
    top, bottom = hc[0][0], hc[-1][1]
    vc = runs(m[top:bottom + 1].mean(0) > frac)
    if len(vc) < 2 or right - left < 100 or bottom - top < 60:
        return None
    return {'left': left, 'right': right, 'top': top, 'bottom': bottom, 'v': vc, 'h': hc}


def find_grid_auto(g, levels=(110, 150, 190, 222, 240), frac=0.6):
    """find_grid at the darkness that finds the most lines (black grids, grey ones, dark decade lines over light
    ones); with the level used ('dark')"""
    best = None
    for lv in levels:
        G = find_grid(g, dark=lv, frac=frac)
        if not G or len(G['v']) < 6 or len(G['h']) < 3:
            continue
        n = len(G['v']) + len(G['h'])
        if best is None or n > best[0]:
            best = (n, dict(G, dark=lv))
    return best[1] if best else None


def centers(rr):
    return [(a + b) / 2 for a, b in rr]


def seq_from(m0, n):
    """n values of the 1-2-...-9 pattern from mantissa m0 (in units of the first decade)"""
    v, m, e = [], m0, 0
    while len(v) < n:
        v.append(m * 10 ** e)
        m += 1
        if m == 10:
            m, e = 1, e + 1
    return v


def fit_log_axis(pos, lo=None, hi=None):
    """Fit grid-line positions (pixels, increasing with value or not) to the 1..9 x 10^k pattern, robust to missing
    or extra lines: every scale (pixels a decade) and offset is tried and scored by how near each line is to a
    pattern line (capped) plus a penalty for each pattern line inside [lo, hi] with no line found there; then refined
    by least squares on the lines that fit. Returns (value_at(px), px_at(v), rms px, inliers) with values in units of
    an arbitrary decade (the caller scales by its own decade)."""
    p = np.sort(np.asarray(pos, float))
    lo = p[0] if lo is None else lo
    hi = p[-1] if hi is None else hi
    span = hi - lo
    L = np.log10(np.array(MANT, float))  # (0 .. 0.954)

    def score_at(sign, b, shifts):
        ph = (sign * p / b) % 1.0  # each line's place in its decade, before the shift
        d = (ph[None, :, None] - shifts[:, None, None] - L[None, None, :]) % 1.0
        d = np.minimum(d, 1 - d).min(2) * b  # (shifts, lines) px to the nearest pattern line
        cost = np.minimum(d, 3.0).sum(1)
        k = int(np.argmin(cost))
        sh = float(shifts[k])
        # pattern lines inside the range with no line near: penalty
        u0, u1 = sorted((sign * lo / b - sh, sign * hi / b - sh))
        pred = [e + l for e in range(int(math.floor(u0)) - 1, int(math.ceil(u1)) + 1) for l in L if u0 - 1e-6 <= e + l <= u1 + 1e-6]
        miss = sum(1 for v in pred if np.min(np.abs(p - sign * (v + sh) * b)) > 2.5) if pred else 99
        return cost[k] + 1.5 * miss, sh

    best = None
    coarse = np.arange(0, 1, 0.004)
    for sign in (1, -1):
        for b in np.arange(max(25.0, span / 6), span / 1.1, 1.0):
            sc, sh = score_at(sign, b, coarse)
            if best is None or sc < best[0]:
                best = (sc, sign, b, sh)
    # finer, around the coarse best
    _, sign, b0, _ = best
    fine = np.arange(0, 1, 0.001)
    for b in np.arange(b0 - 1.0, b0 + 1.0, 0.1):
        sc, sh = score_at(sign, b, fine)
        if sc < best[0]:
            best = (sc, sign, b, sh)
    _, sign, b, sh = best
    # refine: each line that fits gets its pattern value; least squares p = a + B log10(v)
    vals, pts = [], []
    for q in p:
        u = sign * q / b - sh
        e = math.floor(u)
        cands = [(abs(u - (e + l)), e + l) for l in L] + [(abs(u - (e + 1)), e + 1)]
        dist, uv = min(cands)
        if dist * b <= 2.5:
            vals.append(uv)
            pts.append(q)
    A = np.vstack([np.ones(len(vals)), vals]).T
    (a, B), *_ = np.linalg.lstsq(A, np.array(pts), rcond=None)
    rms = float(np.sqrt(np.mean((A @ np.array([a, B]) - np.array(pts)) ** 2)))
    return (lambda px: 10 ** ((px - a) / B)), (lambda val: a + B * math.log10(val)), rms, len(vals)


def lin_axis(p_top, p_bot, v_top, v_bot):
    """a linear axis from two lines' pixel rows and values"""
    k = (v_bot - v_top) / (p_bot - p_top)
    return lambda px: v_top + (px - p_top) * k


def curve_mask(rgb, g, mode='dark', dark=140):
    if mode == 'dark':
        return g < dark
    r, gg, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    if mode == 'red':
        return (r - np.maximum(gg, b) > 60) & (r > 120)
    if mode == 'blue':
        return (b - np.maximum(r, gg) > 50) & (b > 100)
    if mode == 'green':
        return (gg - np.maximum(r, b) > 40) & (gg > 90)
    raise ValueError(mode)


def trace(mask, grid, excl=(), pad=3, grid_pad=1, max_gap=14):
    """The curve's row at each column inside the frame (nan where none). Grid lines are blanked first. It starts at
    a clean column (one short run) near the middle and follows the curve both ways, each column taking the run
    nearest the row before."""
    m = mask.copy()
    L, R, T, B = grid['left'], grid['right'], grid['top'], grid['bottom']
    for lo, hi in grid['v']:
        m[:, max(0, lo - grid_pad):hi + grid_pad + 1] = False
    for lo, hi in grid['h']:
        m[max(0, lo - grid_pad):hi + grid_pad + 1, :] = False
    for x0, y0, x1, y1 in excl:
        m[max(0, y0):y1, max(0, x0):x1] = False
    xs = np.arange(L + pad, R - pad + 1)
    cols = [runs(m[T + pad:B - pad + 1, x]) for x in xs]
    ys = np.full(len(xs), np.nan)
    n = len(xs)
    order = sorted(range(n), key=lambda i: abs(i - n * 0.4))
    seed = next((i for i in order if len(cols[i]) == 1 and cols[i][0][1] - cols[i][0][0] < 6), None)
    if seed is None:
        return xs, ys

    def run_from(i0, step):
        prev = None
        i = i0
        while 0 <= i < n:
            rr = cols[i]
            if rr:
                if prev is None:
                    lo, hi = rr[0]
                else:
                    lo, hi = min(rr, key=lambda r: min(abs(r[0] + T + pad - prev), abs(r[1] + T + pad - prev)))
                y = T + pad + (lo + hi) / 2
                if prev is None or abs(y - prev) < (B - T) * 0.35:  # (a far jump is something else: skip it)
                    ys[i] = y
                    prev = y
            i += step

    run_from(seed, 1)
    run_from(seed, -1)
    ok = ~np.isnan(ys)
    if ok.sum() >= 2:
        idx = np.nonzero(ok)[0]
        for a, b in zip(idx[:-1], idx[1:]):
            if 1 < b - a <= max_gap:
                ys[a + 1:b] = np.interp(np.arange(a + 1, b), [a, b], [ys[a], ys[b]])
    return xs, ys


def resample(fs, vals, ppo=24, log_vals=False):
    """values at 1/ppo octave (frequencies on the ISO series around 1 kHz) inside the traced range; [[f, v], ...]"""
    ok = ~np.isnan(vals)
    fs, vals = np.asarray(fs)[ok], np.asarray(vals)[ok]
    if len(fs) < 5:
        return []
    order = np.argsort(fs)
    fs, vals = fs[order], vals[order]
    lf = np.log2(fs / 1000.0)
    k0, k1 = math.ceil(lf[0] * ppo), math.floor(lf[-1] * ppo)
    out = []
    for k in range(k0, k1 + 1):
        x = k / ppo
        # only where the trace has data near (not across a long gap)
        j = np.searchsorted(lf, x)
        if j == 0 or j >= len(lf) or lf[j] - lf[j - 1] > 1 / 6:
            continue
        v = float(np.interp(x, lf, np.log(vals) if log_vals else vals))
        out.append([round(1000 * 2 ** x, 2), float(f'{math.exp(v):.4g}') if log_vals else round(v, 2)])  # (log values: 4 significant figures, whatever their decade)
    return out


def preview(im, xs, ys, path, grid=None, scale=2):
    """the graph with the traced curve over it (red), for checking by eye"""
    p = im.copy().convert('RGB')
    d = ImageDraw.Draw(p)
    pts = [(x, y) for x, y in zip(xs, ys) if not np.isnan(y)]
    for (x0, y0), (x1, y1) in zip(pts[:-1], pts[1:]):
        if x1 - x0 <= 3:
            d.line([(x0, y0), (x1, y1)], fill=(255, 0, 0), width=2)
    if grid:
        d.rectangle([grid['left'], grid['top'], grid['right'], grid['bottom']], outline=(0, 160, 255))
    if scale != 1:
        p = p.resize((p.width * scale // 2, p.height * scale // 2))
    p.save(path)
    return p
