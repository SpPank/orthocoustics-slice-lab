"""Sizes read off a driver's traced side outline (data/profiles.json: [[z mm from the flange face back, r mm], ...]):
the WinISD-style dimensions a datasheet's tables often leave out.

  basket_dia   the basket just behind the flange: 2 x the radius right after the flange's step
  magnet_dia   the motor: 2 x the radius of the flat section at the back (the magnet and its plates)
  magnet_depth from the back of the driver to the front of that flat section

The motor is only read where it shows as a flat section at the back (at least 8 % of the depth, nearly constant
radius); where the basket's legs hide it (small neodymium motors) nothing is returned rather than a guess.
Checked against Faital Pro drawings that state the magnet's size (tools/drawdims.py --check)."""
import json, os, sys


def basket_dia(prof, flange):
    """2 x the largest radius in the stretch just behind the flange"""
    if not prof or not flange:
        return None
    depth = prof[-1][0]
    z0, z1 = flange + 0.3, flange + 0.3 + 0.12 * depth
    rs = [r for z, r in prof if z0 <= z <= z1 and r > 0]
    # the outline is piecewise linear: also the radius where it crosses z0
    for (za, ra), (zb, rb) in zip(prof[:-1], prof[1:]):
        if za <= z0 <= zb and zb > za:
            rs.append(ra + (rb - ra) * (z0 - za) / (zb - za))
    return round(2 * max(rs), 1) if rs else None


def motor(prof):
    """(magnet_dia, magnet_depth) from the flat section at the back, or (None, None)"""
    if not prof or len(prof) < 4:
        return None, None
    depth = prof[-1][0]
    segs = []
    for (za, ra), (zb, rb) in zip(prof[:-1], prof[1:]):
        L = zb - za
        if L <= 0 or za < 0.45 * depth or ra <= 0 or rb <= 0:
            continue
        if abs(rb - ra) <= 0.12 * L + 0.5:  # nearly flat
            segs.append((za, zb, (ra + rb) / 2, L))
    if not segs:
        return None, None
    # the radius with the most flat length behind it (within 4 %)
    best = max(segs, key=lambda s: sum(t[3] for t in segs if abs(t[2] - s[2]) <= 0.04 * s[2]))
    r = best[2]
    flat = [s for s in segs if abs(s[2] - r) <= 0.04 * r]
    if sum(s[3] for s in flat) < 0.08 * depth:
        return None, None
    # the motor's front: walking forward from the flat stretch, where the outline first grows past it
    zf = min(s[0] for s in flat)
    for (za, ra), (zb, rb) in reversed(list(zip(prof[:-1], prof[1:]))):
        if zb <= zf and max(ra, rb) > r * 1.08:
            zf = zb
            break
    return round(2 * r, 1), round(depth - zf, 1)


if __name__ == '__main__' and '--check' in sys.argv:
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    P = json.load(open(os.path.join(root, 'data', 'profiles.json'), encoding='utf8'))
    rows = json.load(open(os.path.join(root, 'data', 'mfr_drivers.json'), encoding='utf8'))
    err = []
    for d in rows:
        dims = d.get('dims') or {}
        p = P.get('sheets_mfr/' + os.path.basename(d.get('drawing_file') or ''))
        if not (p and p.get('ok') and dims.get('magnet_dia') and dims.get('magnet_depth')):
            continue
        md, mz = motor(p['profile'])
        bd = basket_dia(p['profile'], dims.get('flange_thickness') or p.get('flange'))
        print(f"{d['model']:12s} stated {dims['magnet_dia']:6.1f} {dims['magnet_depth']:5.1f} | read {md} {mz} | basket {bd} outer {dims['outer_dia']}")
        if md:
            err.append((md - dims['magnet_dia'], mz - dims['magnet_depth']))
    if err:
        import statistics as st
        print('n', len(err), 'dia err median', st.median(e[0] for e in err), 'max', max(abs(e[0]) for e in err),
              '| depth err median', st.median(e[1] for e in err), 'max', max(abs(e[1]) for e in err))
