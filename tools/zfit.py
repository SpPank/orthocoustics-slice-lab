"""Fit the semi-inductance voice-coil model (Thorborg & Futtrup, as src/core.js voiceCoilZ uses it) to a driver's
published impedance curve:

    Z = Re' + jw Leb + [ jw Le2 || Ke sqrt(jw) || Rss ]  +  Bl^2 / (Rms + jw Mms + 1 / (jw Cms))

The motional part comes from the driver's T/S figures (Fs, Qms, Mms or Vas/Sd, Bl or Qes, Re) and is held fixed;
Re' is the voice coil's DC resistance, held at Re; Leb, Le2, Ke and Rss are fitted to log|Z| from 1.5 x Fs to 20 kHz (the curves are magnitudes only), by
Levenberg-Marquardt on the logs of the four values (all stay positive). A fit is kept only where it follows the curve
(rms error under 0.6 dB) and improves on plain Re + jw Le.

fit(z_pts, ts) -> {Rep, Leb (mH), Le2 (mH), Ke (sH), Rss, err_db, err_plain_db} or None
"""
import math
import numpy as np


def motional(w, ts):
    Fs, Qms, Re = ts['Fs'], ts.get('Qms'), ts['Re']
    Mms = (ts.get('Mms_g') or 0) / 1000.0
    Bl = ts.get('Bl')
    ws = 2 * math.pi * Fs
    if not Mms and ts.get('Vas_L') and ts.get('Sd_cm2'):
        Cms = ts['Vas_L'] / 1000 / (1.18 * 343 ** 2 * (ts['Sd_cm2'] / 1e4) ** 2)
        Mms = 1 / (ws ** 2 * Cms)
    if not Mms or not Qms:
        return None
    Cms = 1 / (ws ** 2 * Mms)
    Rms = ws * Mms / Qms
    if not Bl and ts.get('Qes'):
        Bl = math.sqrt(ws * Mms * Re / ts['Qes'])
    if not Bl:
        return None
    return Bl ** 2 / (Rms + 1j * w * Mms + 1 / (1j * w * Cms))


def vc(w, p):
    Rep, Leb, Le2, Ke, Rss = p
    Y = 1 / (1j * w * Le2) + 1 / (Ke * np.sqrt(1j * w)) + 1 / Rss
    return Rep + 1j * w * Leb + 1 / Y


def fit(z_pts, ts):
    if not z_pts or not ts.get('Fs') or not ts.get('Re'):
        return None
    f = np.array([p[0] for p in z_pts], float)
    zm = np.array([p[1] for p in z_pts], float)
    keep = (f >= 1.5 * ts['Fs']) & (f <= 20000) & np.isfinite(zm) & (zm > 0)
    f, zm = f[keep], zm[keep]
    if len(f) < 20:
        return None
    w = 2 * math.pi * f
    zmot = motional(w, ts)
    if zmot is None:
        return None
    target = np.log(zm)
    Re = ts['Re']
    Le = (ts.get('Le_mH') or 0.5) / 1000

    def resid(lp):
        return np.log(np.abs(vc(w, [Re, *np.exp(lp)]) + zmot)) - target

    best = None
    lo = np.log(np.array([1e-8, 1e-7, 1e-6, Re * 0.3]))
    hi = np.log(np.array([0.05, 0.2, 10, 1e4]))
    for start in ([Le * 0.1, Le * 1.5, Le * 30, Re * 8], [Le * 0.3, Le * 3, Le * 10, Re * 20], [Le * 0.05, Le, Le * 60, Re * 4]):
        lp = np.log(np.array(start))
        lam = 1e-2
        r = resid(lp)
        for _ in range(200):
            J = np.empty((len(r), 4))
            for k in range(4):
                d = np.zeros(4); d[k] = 1e-5
                J[:, k] = (resid(lp + d) - r) / 1e-5
            A = J.T @ J
            g = J.T @ r
            step = np.linalg.solve(A + lam * np.diag(np.diag(A) + 1e-12), -g)
            lp2 = np.clip(lp + step, lo, hi)
            r2 = resid(lp2)
            if (r2 ** 2).sum() < (r ** 2).sum():
                lp, r, lam = lp2, r2, lam * 0.3
                if np.abs(step).max() < 1e-6:
                    break
            else:
                lam *= 10
                if lam > 1e8:
                    break
        e = float(np.sqrt(np.mean(r ** 2))) * 20 / math.log(10)  # (natural-log residual -> dB)
        if best is None or e < best[0]:
            best = (e, np.exp(lp))
    err, p = best
    plain = np.log(np.abs(Re + 1j * w * Le + zmot)) - target
    err_plain = float(np.sqrt(np.mean(plain ** 2))) * 20 / math.log(10)
    if err > 0.6 or err >= err_plain:
        return None
    Leb, Le2, Ke, Rss = p
    if Rss >= 0.99e4:
        Rss = 0  # (at its limit: not needed; the app leaves a zero out)
    return {'Rep': round(float(Re), 3), 'Leb': round(float(Leb) * 1000, 4), 'Le2': round(float(Le2) * 1000, 4),
            'Ke': round(float(Ke), 5), 'Rss': round(float(Rss), 2), 'err_db': round(err, 2), 'err_plain_db': round(err_plain, 2)}
