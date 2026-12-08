// src/app/16-audio-playback.js: Sound through the curves: pink noise, live tab / input audio, the room impulse
// response for Room playback (auralization), live spectra.
// One of the app's parts: build.js joins src/app/*.js in order inside one function, so they share one scope.

// ---------------------------------------------------------------- pink noise through the SPL graph
// Pink noise (equal energy per octave) shaped by one of the SPL graph's curves, played through the sound card: a
// flat response sounds like plain pink noise. Each loop is one period of noise built in the frequency domain (random
// phases, magnitude = pink x the curve), so it repeats with no seam. Only the curve's shape is heard: the level is
// set by the Volume slider, not the curve's dB SPL. It follows the curve as it changes (crossfading).
var NZ = {
  ctx: null,
  src: null,
  g: null,
  on: false,
  sig: '',
  label: LS.get('shl.noiseCurve') || '',
  vol: +(LS.get('shl.noiseVol') || -18),
  lvol: +(LS.get('shl.liveVol') || 0),
  mode: LS.get('shl.noiseSrc') || 'noise',
  acc: LS.get('shl.noiseAcc') !== '0',
  out: LS.get('shl.noiseOut') || '',
  t: 0,
  busy: false,
}; // mode: 'noise', 'tab' or 'dev:<input id>'
function fftIn(re, im) {
  // in-place radix-2 complex FFT (inverse when called on the conjugate)
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let b = n >> 1;
    for (; j & b; b >>= 1) j ^= b;
    j ^= b;
    if (i < j) {
      [re[i], re[j]] = [re[j], re[i]];
      [im[i], im[j]] = [im[j], im[i]];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const a = (-2 * Math.PI) / len,
      wr = Math.cos(a),
      wi = Math.sin(a),
      h = len >> 1;
    for (let i = 0; i < n; i += len) {
      let cr = 1,
        ci = 0;
      for (let k = 0; k < h; k++) {
        const p = i + k,
          q = p + h,
          tr = re[q] * cr - im[q] * ci,
          ti = re[q] * ci + im[q] * cr;
        re[q] = re[p] - tr;
        im[q] = im[p] - ti;
        re[p] += tr;
        im[p] += ti;
        const t = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = t;
      }
    }
  }
}
/** what the noise can play: every SPL curve on its own (both channels alike), and each NPC's two ears as a stereo
 *  pair (left ear in the left channel, right ear in the right): [{ label, L, R }] */
function noiseChoices() {
  const all = (chartCfg && tab === 'spl' && (chartCfg.all || chartCfg.series)) || [];
  const ok = all.filter(
    (q) => q.x && q.y && q.y.length > 4 && q.label && !/^Target|^Unfiltered|^Live (in|out)/.test(q.label),
  );
  const out = [];
  ok.forEach((q) => {
    const m = /^(.*) · left ear(.*)$/.exec(q.label),
      r = m && ok.find((p) => p.label === `${m[1]} · right ear${m[2]}`);
    if (r) out.push({ label: `${m[1]} · both ears${m[2].replace(/\)$/, ', stereo)') || ' (stereo)'}`, L: q, R: r });
  });
  return ok.map((q) => ({ label: q.label, L: q, R: q })).concat(out);
}
/** the one to play: the chosen one, else the stack sum, else the mic, else the first */
function noiseCurve() {
  const ok = noiseChoices();
  return (
    ok.find((q) => q.label === NZ.label) ||
    ok.find((q) => /^Stack/.test(q.label)) ||
    ok.find((q) => /^Mic|ear/.test(q.label)) ||
    ok[0] ||
    null
  );
}
/** curve c ({x: Hz, y: dB}) read at any frequency: straight lines between its points on a log scale, its ends held */
function logInterp(c) {
  const X = c.x,
    Y = c.y,
    lx = X.map(Math.log);
  return (f) => {
    const l = Math.log(f);
    if (l <= lx[0]) return Y[0];
    if (l >= lx[lx.length - 1]) return Y[Y.length - 1];
    let a = 0,
      b = lx.length - 1;
    while (b - a > 1) {
      const m = (a + b) >> 1;
      if (lx[m] > l) b = m;
      else a = m;
    }
    const t = (l - lx[a]) / (lx[b] - lx[a]);
    return Y[a] + t * (Y[b] - Y[a]);
  };
}
/** one loop of pink noise through choice q (its L and R curves, x: Hz, y: dB) at sample rate fs: about 2.7 s, the
 *  louder channel's rms at -18 dBFS. Both channels share the noise (the same random phases), so a pair differs only
 *  by its two curves, as the same sound reaching two ears. */
function noiseBuffer(q, fs) {
  const N = 1 << 17,
    top = Math.max(...[q.L, q.R].flatMap((c) => c.y.filter(isFinite)));
  const aL = logInterp(q.L),
    aR = q.R === q.L ? aL : logInterp(q.R),
    mag = (at, f, w) => {
      const v0 = at(f),
        v = isFinite(v0) ? v0 : -200;
      return (w * Math.pow(10, (Math.max(v, top - 80) - top) / 20)) / Math.sqrt(f);
    };
  // both channels in one complex FFT: Z = L + i R (each Hermitian, sharing the random phases), conjugated so the
  // forward transform gives the inverse; then the real part is L and minus the imaginary part is R
  const re = new Float64Array(N),
    im = new Float64Array(N);
  for (let k = 1; k < N / 2; k++) {
    const f = (k * fs) / N;
    if (f < 10 || f > 20000) continue;
    const w = (f < 15 ? (f - 10) / 5 : 1) * (f > 18000 ? (20000 - f) / 2000 : 1); // fade out below 15 Hz and above 18 kHz
    const ph = 2 * Math.PI * Math.random(),
      c = Math.cos(ph),
      s = Math.sin(ph),
      mL = mag(aL, f, w),
      mR = aR === aL ? mL : mag(aR, f, w);
    // L[k] = mL e^{i ph}, R[k] = mR e^{i ph}; Z[k] = L[k] + i R[k], Z[N-k] = conj(L[k]) + i conj(R[k]); store conj(Z)
    re[k] = mL * c - mR * s;
    im[k] = -(mL * s + mR * c);
    re[N - k] = mL * c + mR * s;
    im[N - k] = -(-mL * s + mR * c);
  }
  fftIn(re, im);
  const xs = aR === aL ? [re] : [re, im.map((v) => -v)];
  const rms = Math.max(
    ...xs.map((x) => {
      let s = 0;
      for (let k = 0; k < N; k++) s += x[k] * x[k];
      return Math.sqrt(s / N);
    }),
  );
  let g = Math.pow(10, -18 / 20) / (rms || 1),
    pk = 0;
  xs.forEach((x) => {
    for (let k = 0; k < N; k++) pk = Math.max(pk, Math.abs(x[k] * g));
  });
  if (pk > 0.98) g *= 0.98 / pk; // never clip
  const buf = NZ.ctx.createBuffer(2, N, fs);
  [0, 1].forEach((ch) => {
    const x = xs[Math.min(ch, xs.length - 1)],
      D = buf.getChannelData(ch);
    for (let k = 0; k < N; k++) D[k] = x[k] * g;
  });
  return buf;
}
/** equal-power fades (sin / cos): two unrelated noises crossfaded this way keep a steady level, no dip midway */
const NZ_UP = Float32Array.from({ length: 64 }, (_, i) => Math.sin(((i / 63) * Math.PI) / 2)),
  NZ_DN = Float32Array.from({ length: 64 }, (_, i) => Math.cos(((i / 63) * Math.PI) / 2));
const NZ_X = 0.26; // each crossfade lasts as long as the gap between rebuilds, so a moving curve morphs continuously
function noisePlay(q) {
  const c = NZ.ctx,
    src = c.createBufferSource(),
    g = c.createGain(),
    t = c.currentTime + 0.01;
  src.buffer = noiseBuffer(q, c.sampleRate);
  src.loop = true;
  src.connect(g);
  g.connect(NZ.g);
  g.gain.setValueAtTime(0, c.currentTime);
  g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X);
  src.start(c.currentTime);
  if (NZ.src) {
    const o = NZ.src;
    o.g.gain.cancelScheduledValues(c.currentTime);
    o.g.gain.setValueAtTime(1, c.currentTime);
    o.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X);
    o.s.stop(t + NZ_X + 0.02);
  } // crossfade from the last loop
  NZ.src = { s: src, g };
}
const curveSig = (c) =>
  c.y.length + ':' + c.y.reduce((a, v, i) => a + (isFinite(v) ? v * ((i % 7) + 1) : 0), 0).toFixed(2);
const noiseSig = (q) => q.label + ':' + curveSig(q.L) + (q.R !== q.L ? '|' + curveSig(q.R) : '');
// ---- live audio through the same curves: a browser tab's sound (screen-share a tab with its audio), or any audio
// input (a virtual cable such as VB-Audio's, carrying everything the computer plays). Each curve becomes a
// minimum-phase filter (no added delay), 8192 taps, levelled so pink-ish music keeps its loudness; two convolvers take
// turns, crossfading at equal power as the curve changes (as the noise does).
const LIVE_M = 1 << 15,
  LIVE_T = 8192;
/** the minimum-phase impulse response of one curve c at sample rate fs, its gain set by norm (or worked out: the
 *  pink-weighted mean power over 20 Hz to 20 kHz at 1); returns { h, norm } */
function liveIR(c, fs, top, norm) {
  const M = LIVE_M,
    at = logInterp(c);
  const H = new Float64Array(M / 2 + 1);
  for (let k = 0; k <= M / 2; k++) {
    const f = Math.max(1, (k * fs) / M),
      v0 = at(f),
      v = isFinite(v0) ? v0 : -200,
      w = f < 10 ? 1e-4 : f < 15 ? Math.max(1e-4, (f - 10) / 5) : 1;
    H[k] = Math.max(1e-4, w * Math.pow(10, (Math.max(v, top - 80) - top) / 20));
  }
  if (!norm) {
    let s = 0,
      n = 0;
    for (let k = 1; k <= M / 2; k++) {
      const f = (k * fs) / M;
      if (f < 20 || f > 20000) continue;
      s += (H[k] * H[k]) / f;
      n += 1 / f;
    }
    norm = Math.sqrt(s / n) || 1;
  }
  const re = new Float64Array(M),
    im = new Float64Array(M);
  for (let k = 0; k <= M / 2; k++) {
    re[k] = Math.log(H[k] / norm);
    if (k > 0 && k < M / 2) re[M - k] = re[k];
  }
  fftIn(re, im); // the real cepstrum (x M: the log spectrum is real and even, so forward = M x inverse)
  for (let n = 0; n < M; n++) {
    re[n] = (n === 0 || n === M / 2 ? re[n] : n < M / 2 ? 2 * re[n] : 0) / M;
    im[n] = 0;
  } // folded: the minimum-phase cepstrum
  fftIn(re, im); // its spectrum's log: exp of it is the minimum-phase response
  for (let k = 0; k < M; k++) {
    const e = Math.exp(re[k]),
      p = im[k];
    re[k] = e * Math.cos(p);
    im[k] = -e * Math.sin(p);
  } // conjugated, so the forward FFT gives the inverse
  fftIn(re, im);
  const h = new Float32Array(LIVE_T),
    F = 1024;
  for (let n = 0; n < LIVE_T; n++)
    h[n] = (re[n] / M) * (n < LIVE_T - F ? 1 : 0.5 + 0.5 * Math.cos((Math.PI * (n - LIVE_T + F)) / F)); // the tail faded out
  return { h, norm };
}
/** the convolver buffer for choice q (an NPC pair: left and right ears, levelled together) */
function liveBuffer(q, fs) {
  const top = Math.max(...[q.L, q.R].flatMap((c) => c.y.filter(isFinite)));
  const a = liveIR(q.L, fs, top),
    b = q.R === q.L ? a : liveIR(q.R, fs, top, a.norm);
  NZ.ref = top + 20 * Math.log10(a.norm); // the curve's pink-weighted mean level (where pink noise at -18 dBFS lands, for the live spectra)
  const buf = NZ.ctx.createBuffer(2, LIVE_T, fs);
  buf.getChannelData(0).set(a.h);
  buf.getChannelData(1).set(b.h);
  return buf;
}
/** start a live source: 'tab' (the browser asks which tab, with its audio) or an input device id */
async function liveStart(q) {
  const md = navigator.mediaDevices;
  if (!md)
    throw new Error(
      'This page has no access to audio devices (open the app from GitHub Pages or locally, in Chrome or Edge).',
    );
  let st;
  if (NZ.mode === 'tab') {
    st = await md.getDisplayMedia({
      video: true,
      audio: {
        suppressLocalAudioPlayback: true,
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
      },
      preferCurrentTab: false,
      selfBrowserSurface: 'exclude',
      systemAudio: 'exclude',
      surfaceSwitching: 'include',
    });
    st.getVideoTracks().forEach((t) => t.stop());
    if (!st.getAudioTracks().length)
      throw new Error('No sound came with that share: pick a tab and tick "Share tab audio".');
  } else
    st = await md.getUserMedia({
      audio: {
        deviceId: { exact: NZ.mode.slice(4) },
        echoCancellation: false,
        noiseSuppression: false,
        autoGainControl: false,
        channelCount: 2,
      },
    });
  convStart(q, NZ.ctx.createMediaStreamSource(st), st);
}
/** source -> two convolvers taking turns -> Volume; analysers on the way in and out. It starts on the curve's own
 *  filter (instant) and, with Room reverb on, crossfades to the room's impulse response once that is worked out. */
function convStart(q, src, st) {
  const c = NZ.ctx;
  NZ.stream = st || null;
  NZ.in = src;
  NZ.cv = [0, 1].map(() => {
    const v = c.createConvolver(),
      g = c.createGain();
    v.normalize = false;
    v.channelCount = 2;
    v.channelCountMode = 'explicit';
    /* a mono input feeds both sides */ NZ.in.connect(v);
    v.connect(g);
    g.connect(NZ.g);
    g.gain.value = 0;
    return { v, g };
  });
  const mkAn = () => {
    const a = c.createAnalyser();
    a.fftSize = 16384;
    a.smoothingTimeConstant = 0.8;
    a.minDecibels = -160;
    a.maxDecibels = 0;
    return a;
  };
  NZ.anIn = mkAn();
  NZ.in.connect(NZ.anIn);
  NZ.anOut = mkAn();
  NZ.cv.forEach((o) => o.g.connect(NZ.anOut)); // what comes in, and what comes out of the filters (before Volume)
  clearInterval(NZ.rta);
  NZ.lg = false;
  NZ.rta = setInterval(() => {
    if (NZ.on && NZ.anIn && tab === 'spl') {
      drawChart();
      if (!NZ.lg) {
        NZ.lg = true;
        refreshLegend();
      }
    }
  }, 100); // the legend once, when the live curves first appear
  NZ.ci = 0;
  NZ.cv[0].v.buffer = liveBuffer(q, c.sampleRate);
  NZ.cv[0].g.gain.setValueCurveAtTime(NZ_UP, c.currentTime + 0.01, 0.1);
  if (st)
    st.getAudioTracks().forEach((t) => {
      t.onended = () => {
        if (NZ.stream === st) {
          noiseStop();
          drawChart();
          refreshLegend();
          flash('Live input ended.');
        }
      };
    });
  NZ.sig = noiseSig(q);
  NZ.t = performance.now();
  NZ.token = (NZ.token || 0) + 1;
  auralKick(q);
}
/** swap in a new filter (a curve's, or the room's impulse response): the idle convolver takes it, then an equal-power crossfade */
function convSet(buf) {
  const c = NZ.ctx,
    k = 1 - NZ.ci,
    a = NZ.cv[NZ.ci],
    b = NZ.cv[k],
    t = c.currentTime + 0.01;
  b.v.buffer = buf;
  b.g.gain.cancelScheduledValues(c.currentTime);
  b.g.gain.setValueAtTime(0, c.currentTime);
  b.g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X);
  a.g.gain.cancelScheduledValues(c.currentTime);
  a.g.gain.setValueAtTime(1, c.currentTime);
  a.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X);
  NZ.ci = k;
}
/** the curve's pink-weighted mean level (dB): where the live spectra are placed */
function curveRef(q) {
  const c = q.L,
    X = c.x,
    Y = c.y;
  let s = 0,
    n = 0;
  for (let i = 1; i < X.length; i++) {
    const f = X[i];
    if (f < 20 || f > 20000 || !isFinite(Y[i])) continue;
    const w = Math.log(X[i] / X[i - 1]);
    s += Math.pow(10, Y[i] / 10) * w;
    n += w;
  }
  return n ? 10 * Math.log10(s / n) : 0;
}
const nzStat = (t) => {
  NZ.stat = t;
  const e = $('noiseStat');
  if (e) e.textContent = t;
};
/** with Room reverb on and a curve that has a room or a system behind it: work out its impulse response (in the
 *  background, one job at a time; a newer curve waits its turn) and crossfade to it */
function auralKick(q) {
  if (!(NZ.acc && appMode() !== 'cabinet') || !NZ.cv || !auralTarget(q)) {
    // (room reverb: System mode only)
    nzStat('');
    return false;
  }
  if (NZ.aJob) {
    NZ.aMore = true;
    return true;
  }
  NZ.aJob = true;
  NZ.aMore = false;
  const tok = NZ.token,
    live = () => NZ.on && NZ.cv && NZ.token === tok,
    t0 = performance.now();
  if (!NZ.aDone) nzStat('room…');
  auralBuffer(q, NZ.ctx, live)
    .then((r) => {
      NZ.aJob = false;
      if (r && live()) {
        convSet(r.buf);
        NZ.ref = curveRef(q);
        NZ.aDone = true;
        NZ.aMs = performance.now() - t0;
        nzStat(r.t.kind === 'room' ? 'room' : 'system');
      } else if (live() && !r) nzStat(gpuWanted() ? '' : 'room needs GPU');
      if (NZ.aMore && live()) {
        NZ.aMore = false;
        const q2 = noiseCurve();
        if (q2) auralKick(q2);
      }
    })
    .catch((e) => {
      NZ.aJob = false;
      console.warn('room playback', e);
      nzStat('room failed');
    });
  return true;
}
function liveUpdate(q) {
  const c = NZ.ctx,
    k = 1 - NZ.ci,
    a = NZ.cv[NZ.ci],
    b = NZ.cv[k],
    t = c.currentTime + 0.01;
  b.v.buffer = liveBuffer(q, c.sampleRate);
  b.g.gain.cancelScheduledValues(c.currentTime);
  b.g.gain.setValueAtTime(0, c.currentTime);
  b.g.gain.setValueCurveAtTime(NZ_UP, t, NZ_X);
  a.g.gain.cancelScheduledValues(c.currentTime);
  a.g.gain.setValueAtTime(1, c.currentTime);
  a.g.gain.setValueCurveAtTime(NZ_DN, t, NZ_X);
  NZ.ci = k;
}
const liveMode = () => NZ.mode !== 'noise';
const nzVol = () => (liveMode() ? NZ.lvol : NZ.vol);
// ---- the room's own impulse response, for playback that sounds like being there: every path at its own time (the
// direct sound, each reflection up to the Bounces setting, at each ear for an NPC), each copy of a cabinet fed its own
// side of the music (true stereo: the left speakers play the left channel), then a diffuse tail: the scattered energy
// and the decay carried on past the last bounce, octave by octave, at the rate the paths themselves decay.
const AUR = { solves: new Map(), ty: 0 };
/** let the page breathe between chunks of work: a message-channel tick (a background tab doesn't hold it back the way it holds timers) */
const AUR_MC = new MessageChannel(),
  AUR_Q = [];
AUR_MC.port1.onmessage = () => {
  const r = AUR_Q.shift();
  if (r) r();
};
const AUR_SLICE = 10; // ms of work before the page gets a turn (it draws a frame in between)
const aurYield = () =>
  new Promise((r) => {
    AUR_Q.push(() => {
      AUR.ty = performance.now();
      r();
    });
    AUR_MC.port2.postMessage(0);
  });
const AUR_N = 1 << 16;
/** what a curve stands for: { kind: 'free' | 'room', cabs: [cabinet designs], pts: [mic points] } or null */
function auralTarget(q) {
  if (!q || (q.L !== q.R && !/both ears/.test(q.label))) return null;
  const lab = q.label,
    vis = proj.cabs.map((d, i) => (i === proj.active ? design : d)).filter((d) => d && !d.hidden);
  const ears = (who, side) => {
    const pts = micPts();
    if (!pts || !pts.ears) return null;
    const g = pts.ears.find((e) => e.who === who && e.side === side);
    if (!g) return null;
    const n = proj.npcs[who] || {},
      c = npcClip(n),
      k = c ? Math.floor(npcFrameOf(c) / npcStep(c)) % g.idx.length : 0;
    return pts[g.idx[k]];
  };
  const npcOf = (name) => (proj.npcs || []).findIndex((n) => (n.name || 'Mic') === name);
  let m;
  if (/^Stack/.test(lab)) return { kind: 'free', cabs: vis };
  if ((m = /^(.*) · (left|right) ear \(now\)$/.exec(lab))) {
    const w = npcOf(m[1]),
      p = w >= 0 && ears(w, m[2] === 'left' ? 'L' : 'R');
    return p ? { kind: 'room', cabs: vis, pts: [p] } : null;
  }
  if ((m = /^(.*) · both ears/.exec(lab))) {
    const w = npcOf(m[1]),
      a = w >= 0 && ears(w, 'L'),
      b = w >= 0 && ears(w, 'R');
    return a && b ? { kind: 'room', cabs: vis, pts: [a, b] } : null;
  }
  if (/^Mic \(/.test(lab)) return micOn() ? { kind: 'room', cabs: vis, pts: [null] } : null;
  const one = vis.find((d) => lab.startsWith((d.name || '') + ' (')) || (lab === 'This design' ? design : null);
  return one ? { kind: 'free', cabs: [one] } : null;
}
/** a cabinet solved on the playback grid (cached per cabinet state): its amp and DSP applied, each radiator's 1 m
 *  pressure (p1, for the room) and the free-field 1 m pressure, as Float64Array re/im pairs */
async function auralSolve(d, fl, live) {
  const key = JSON.stringify(d) + pwrRef + ':' + fl.length + ':' + fl[0];
  const hit = AUR.solves.get(key);
  if (hit) {
    hit.t = performance.now();
    return hit;
  }
  const c = cabSetup(d);
  if (!c) return null;
  const nF = fl.length,
    nR = c.P2.radiators.length,
    p1 = Array.from({ length: nR }, () => new Float64Array(2 * nF)),
    ff = new Float64Array(2 * nF),
    cp = copiesOf(d);
  const gd = Float64Array.from(fl, (f) => HC.abs(HC.dspH(c.dsp, f))),
    gmax = Math.max(...gd); // where its own DSP has it 100 dB down or more, it adds nothing: not solved
  for (let j = 0; j < nF; j++) {
    if (j % 25 === 0 && performance.now() - AUR.ty > AUR_SLICE) {
      await aurYield();
      if (!live()) return null;
    }
    if (gd[j] < gmax * 1e-5) continue;
    const f = fl[j],
      s = solveCab(c.P2, f, d),
      g = HC.scl(HC.dspH(c.dsp, f), c.k);
    s.rad.forEach((r, i) => {
      if (r.p1) {
        const v = HC.mul(r.p1, g);
        p1[i][2 * j] = v.r;
        p1[i][2 * j + 1] = v.i;
      }
    });
    const v = HC.mul(HC.scl(s.pff, cp), g);
    ff[2 * j] = v.r;
    ff[2 * j + 1] = v.i;
  }
  const hg = []; // a horn's forward gain (its pattern is in the GPU's sum)
  for (const g of c.geo || []) {
    hg.push(g && g.hz ? await hornGainOn(g.hz, fl, live) : null);
    if (!live()) return null;
  }
  const out = { c, p1, ff, hg, t: performance.now() };
  AUR.solves.set(key, out);
  if (AUR.solves.size > 6) {
    const old = [...AUR.solves.entries()].sort((a, b) => a[1].t - b[1].t)[0][0];
    AUR.solves.delete(old);
  }
  return out;
}
/** a horn's forward gain (hornGain, 4 pi) on the playback grid fl. It is smooth in frequency, so it is worked out
 *  exactly every 1/96 octave and interpolated between (in log gain): about 1,000 directivity integrals instead of one
 *  for each of the grid's 27,000 bins (seconds of work), and the page gets a turn between chunks. */
async function hornGainOn(hz, fl, live) {
  const nF = fl.length,
    out = new Float64Array(nF),
    STEP = 1 / 96,
    l0 = Math.log2(fl[0]),
    nN = Math.max(1, Math.ceil((Math.log2(fl[nF - 1]) - l0) / STEP)),
    G = new Float64Array(nN + 1);
  for (let n = 0; n <= nN; n++) {
    if (n % 16 === 0 && performance.now() - AUR.ty > AUR_SLICE) {
      await aurYield();
      if (!live()) return null;
    }
    G[n] = Math.log(hornGain(hz, Math.pow(2, l0 + n * STEP), true));
  }
  for (let j = 0; j < nF; j++) {
    const x = (Math.log2(fl[j]) - l0) / STEP,
      n = Math.min(nN - 1, Math.max(0, Math.floor(x))),
      a = x - n;
    out[j] = Math.exp(G[n] + a * (G[n + 1] - G[n]));
  }
  return out;
}
/** one copy of a cabinet's radiators on its own (for true stereo) */
function geoCopy(geo, k) {
  const o = geo.map((g) =>
    g ? Object.assign({}, g, g.cp ? { cp: [g.cp[k]], cn: [g.cn[k]], cva: g.cva ? [g.cva[k]] : undefined } : {}) : null,
  );
  o.free = geo.free;
  o.copies = [geo.copies[k]];
  o.zc = geo.zc;
  return o;
}
/** the four true-stereo responses (inL->outL, inL->outR, inR->outL, inR->outR) of target t on grid fl, as complex
 *  spectra, and the scattered energy of each: null if this can't be worked out (no GPU for a room) */
async function auralSpectra(t, fl, live) {
  const nF = fl.length,
    H = [0, 1, 2, 3].map(() => new Float64Array(2 * nF)),
    E = [0, 1, 2, 3].map(() => new Float64Array(nF)),
    H0 = t.kind === 'room' ? [0, 1, 2, 3].map(() => new Float64Array(2 * nF)) : null;
  let pass0 = false;
  const add = (ch, j, r, i, e, w) => {
    if (pass0) {
      H0[ch][2 * j] += r * w;
      H0[ch][2 * j + 1] += i * w;
      return;
    }
    H[ch][2 * j] += r * w;
    H[ch][2 * j + 1] += i * w;
    E[ch][j] += (e || 0) * w * w;
  };
  for (const d of t.cabs) {
    const S = await auralSolve(d, fl, live);
    if (!S || !live()) return null;
    if (t.kind === 'free') {
      for (let j = 0; j < nF; j++) {
        add(0, j, S.ff[2 * j], S.ff[2 * j + 1], 0, 1);
        add(3, j, S.ff[2 * j], S.ff[2 * j + 1], 0, 1);
      }
      continue;
    }
    const geo = S.c.geo;
    if (!geo || !room || !gpuWanted()) return null;
    const zs = geo.copies.map((z) => z + (geo.zc || 0)),
      zm = zs.reduce((a, b) => a + b, 0) / zs.length;
    for (let k = 0; k < zs.length; k++) {
      const side = zs.length < 2 || Math.abs(zs[k] - zm) < 1 ? 'C' : zs[k] < zm ? 'L' : 'R'; // the left side wall is at -z: copies toward it play the left channel
      for (const ns of [false, true]) {
        // as it is, then every path kept specular (for the tail)
        const g1 = geoCopy(geo, k),
          pts = t.pts;
        if (ns) g1.noScat = true;
        pass0 = ns;
        const st = await new Promise((res) => {
          const r = gpuRoom(g1, fl, () => res('done'), pts);
          if (r !== 'pending') res(r);
        });
        if (st === 'cpu' || !live()) return null;
        const Lc = TCACHE.get(tKey(g1)) || [];
        pts.forEach((pt, oi) => {
          const pk = ptKey(pt),
            e = Lc.find((q) => q.pIndex.has(pk) && q.fIndex.get(fl[0]) === 0 && q.nF === nF);
          if (!e) return;
          const D = e.data,
            base = e.pIndex.get(pk) * e.nR * nF * 4,
            outs = pts.length === 1 ? [0, 1] : [oi]; // a single point (the mic, or one ear) feeds both outputs
          for (let j = 0; j < nF; j++) {
            let pr = 0,
              pi = 0,
              Ed = 0;
            for (let i = 0; i < S.p1.length; i++) {
              const a = S.p1[i],
                r = a[2 * j],
                im = a[2 * j + 1];
              if (!r && !im) continue;
              if (!g1[i]) {
                pr += r;
                pi += im;
                continue;
              }
              const h = S.hg[i] ? S.hg[i][j] : 1,
                o = base + (i * nF + j) * 4,
                tr = D[o] * h,
                ti = D[o + 1] * h;
              pr += r * tr - im * ti;
              pi += r * ti + im * tr;
              Ed += (r * r + im * im) * D[o + 2] * h * h;
            }
            for (const o of outs) {
              if (side === 'L' || side === 'C') add(o, j, pr, pi, Ed, side === 'C' ? 0.5 : 1); // inL -> out o: channels 0 (outL) and 1 (outR)
              if (side === 'R' || side === 'C') add(2 + o, j, pr, pi, Ed, side === 'C' ? 0.5 : 1); // inR -> out o: channels 2 (outL) and 3 (outR)
            }
          }
        });
        TCACHE.delete(tKey(g1)); // one-off: don't let it push the simulation's own room out of the cache
      }
      pass0 = false;
    }
  }
  return { H, E, H0 };
}
/** octave bands for the tail (centre frequencies), and a power-complementary split of the grid between them */
const AUR_BANDS = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000, 16000];
function bandWeights(f) {
  // the weight (power) of each band at f: raised-cosine in log2 f, summing to 1
  const x = Math.log2(Math.max(1, f) / 31.5),
    w = new Float64Array(AUR_BANDS.length);
  if (x <= 0) {
    w[0] = 1;
    return w;
  }
  if (x >= AUR_BANDS.length - 1) {
    w[AUR_BANDS.length - 1] = 1;
    return w;
  }
  const i = Math.floor(x),
    a = x - i;
  w[i] = Math.cos((a * Math.PI) / 2) ** 2;
  w[i + 1] = Math.sin((a * Math.PI) / 2) ** 2;
  return w;
}
let AUR_RNG = 12345;
const aurRand = () => {
  AUR_RNG = (AUR_RNG * 1664525 + 1013904223) >>> 0;
  return AUR_RNG / 4294967296;
};
const gauss = () => {
  let u = 0;
  while (!u) u = aurRand();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * aurRand());
};
/** the impulse responses at sample rate fs: each spectrum to time (the coherent paths), then a diffuse tail in each
 *  octave, from a second pass with every path kept specular (no scattering): the scattered sound is the energy the
 *  paths lost to scattering, at the times they lost it (so it decays only as the surfaces absorb it), scaled to the
 *  scattered energy the model gives; and past the last bounce, the all-specular decay carries on (its Schroeder fit,
 *  -5 to -20 dB) where the paths run out. The tail is noise, its two ears partly alike (a diffuse field's coherence). */
async function auralIRs(S, fl, fs, stereoEars, roomTail, pause) {
  // pause: awaited between pieces of work (each a few FFTs) on the page's own thread; null in the worker
  const N = AUR_N,
    nF = fl.length,
    df = fs / N,
    out = [],
    PRE = 0.1; // PRE: a lead-in (s) so paths shorter than the time-zero distance don't wrap round; trimmed off afterwards
  const NB = AUR_BANDS.length,
    BW = AUR_BANDS.map(() => new Float64Array(N / 2 + 1));
  for (let k = 0; k <= N / 2; k++) {
    const w = bandWeights(k * df);
    for (let b = 0; b < NB; b++) BW[b][k] = w[b];
  } // each band's weight on every bin
  const fade = (f) =>
    (f < 10 ? 0 : f < 15 ? (f - 10) / 5 : 1) * (f > 18000 ? 0.5 * (1 + Math.cos((Math.PI * (f - 18000)) / 2000)) : 1);
  const toTime = (spec) => {
    const re = new Float64Array(N),
      im = new Float64Array(N);
    for (let k = 0; k < N / 2; k++) {
      re[k] = spec.re[k];
      im[k] = -spec.im[k];
      if (k > 0) {
        re[N - k] = spec.re[k];
        im[N - k] = spec.im[k];
      }
    }
    fftIn(re, im);
    for (let n = 0; n < N; n++) re[n] /= N;
    return re;
  };
  const gridSpec = (Hc) => {
    const re = new Float64Array(N / 2),
      im = new Float64Array(N / 2);
    for (let j = 0; j < nF; j++) {
      const k = Math.round(fl[j] / df);
      if (k > 0 && k < N / 2) {
        const f = fl[j],
          w = fade(f),
          ph = -2 * Math.PI * f * PRE,
          c = Math.cos(ph),
          sn = Math.sin(ph),
          a = Hc[2 * j] * w,
          b = Hc[2 * j + 1] * w;
        re[k] = a * c - b * sn;
        im[k] = a * sn + b * c;
      }
    }
    return { re, im };
  };
  const bandOf = (spec, b) => {
    const o = { re: new Float64Array(N / 2), im: new Float64Array(N / 2) };
    for (let k = 1; k < N / 2; k++) {
      const w = BW[b][k];
      if (!w) continue;
      const a = Math.sqrt(w);
      o.re[k] = spec.re[k] * a;
      o.im[k] = spec.im[k] * a;
    }
    return toTime(o);
  };
  const smooth = (h, sec) => {
    const W = Math.max(8, Math.round(sec * fs)),
      e = new Float64Array(N);
    let acc = 0;
    for (let n = 0; n < N; n++) {
      acc += h[n] * h[n];
      if (n >= W) acc -= h[n - W] * h[n - W];
      e[Math.max(0, n - (W >> 1))] = acc / W;
    }
    return e;
  }; // centred running mean of the energy
  const frac = AUR_BANDS.map((_, b) => {
    let s = 0;
    for (let k = 1; k < N / 2; k++) s += BW[b][k] * fade(k * df) ** 2;
    return s / (N / 2);
  }); // the share of white noise's energy each band keeps
  const noiseBase = []; // per input side and band: one noise, partly shared between the two ears (a diffuse field's coherence there)
  for (let ch = 0; ch < 4; ch++) {
    if (pause) await pause();
    const spec = gridSpec(S.H[ch]);
    let any = false;
    for (let k = 0; k < N / 2; k++)
      if (spec.re[k] || spec.im[k]) {
        any = true;
        break;
      }
    if (!any) {
      out.push(new Float64Array(N));
      continue;
    }
    const h = toTime(spec);
    if (!roomTail || !S.H0) {
      out.push(h);
      continue;
    }
    const spec0 = gridSpec(S.H0[ch]),
      tail = new Float64Array(N);
    for (let b = 0; b < NB; b++) {
      if (pause) await pause();
      // this band: the paths as they are (some energy scattered off them), and the same paths all kept specular
      const hb = bandOf(spec, b),
        h0 = bandOf(spec0, b),
        es = smooth(hb, 0.03),
        e0 = smooth(h0, 0.03);
      let eD = 0;
      for (let j = 0; j < nF; j++) eD += (2 / N) * S.E[ch][j] * (BW[b][Math.round(fl[j] / df)] || 0) * fade(fl[j]) ** 2; // the scattered energy the model gives (Parseval: one-sided bins, x 2 / N)
      // the total's decay, fitted on the all-specular paths' Schroeder curve, -5 to -20 dB: it carries on past the last bounce
      const sch = new Float64Array(N);
      let s2 = 0;
      for (let n = N - 1; n >= 0; n--) {
        s2 += h0[n] * h0[n];
        sch[n] = s2;
      }
      const tot = sch[0];
      if (!(tot > 0)) continue;
      let a5 = -1,
        a20 = -1;
      for (let n = 0; n < N; n++) {
        const L = 10 * Math.log10(sch[n] / tot);
        if (a5 < 0 && L <= -5) a5 = n;
        if (a20 < 0 && L <= -20) {
          a20 = n;
          break;
        }
      }
      let line = null;
      if (a5 >= 0 && a20 > a5 + 4) {
        let sx = 0,
          sy = 0,
          sxx = 0,
          sxy = 0,
          c = 0;
        for (let n = a5; n <= a20; n++) {
          const y = 10 * Math.log10(sch[n] / tot);
          sx += n;
          sy += y;
          sxx += n * n;
          sxy += n * y;
          c++;
        }
        const slope = (c * sxy - sx * sy) / (c * sxx - sx * sx),
          kDec = (slope / 10) * Math.LN10; // energy ~ exp(kDec n)
        if (kDec < 0) {
          const e5 = sch[a5] * -kDec;
          line = (n) => e5 * Math.exp(kDec * (n - a5));
        } // Schroeder's level at a5 says how much remains: S = e / -k
      }
      if (pause) await pause();
      // the tail's energy over time: what scattering moved off the paths (all-specular minus as-is), scaled to the
      // scattered energy the model gives, plus whatever the decay line has that the paths no longer do (past the last bounce)
      const dEnv = new Float64Array(N);
      let dSum = 0;
      for (let n = 0; n < N; n++) {
        dEnv[n] = Math.max(0, e0[n] - es[n]);
        dSum += dEnv[n];
      }
      const dk = dSum > 0 && eD > 0 ? eD / dSum : 0;
      const side = ch < 2 ? 0 : 1,
        outI = ch % 2,
        key = side * 16 + b;
      if (!noiseBase[key]) {
        const fc = AUR_BANDS[b],
          kd = ((2 * Math.PI * fc) / HC.AIR.c) * 0.175,
          rho = stereoEars ? Math.abs(Math.sin(kd) / kd) : 1;
        const A = new Float64Array(N),
          B = new Float64Array(N);
        for (let n = 0; n < N; n++) {
          A[n] = gauss();
          B[n] = gauss();
        }
        noiseBase[key] = { A, B, rho };
      }
      const nb = noiseBase[key],
        nz = new Float64Array(N);
      let anyN = false;
      for (let n = 0; n < N; n++) {
        const fill = line && n > a5 ? Math.max(0, line(n) - e0[n]) : 0,
          env = fill + dk * dEnv[n];
        if (!(env > 0)) continue;
        const g = outI === 0 ? nb.A[n] : nb.rho * nb.A[n] + Math.sqrt(1 - nb.rho * nb.rho) * nb.B[n];
        nz[n] = g * Math.sqrt(env);
        anyN = true;
      }
      if (!anyN) continue;
      // keep the noise in its band, at the envelope's energy
      const re = Float64Array.from(nz),
        im = new Float64Array(N);
      fftIn(re, im);
      for (let k = 0; k <= N / 2; k++) {
        const w = Math.sqrt(BW[b][k] / (frac[b] || 1)) * fade(k * df);
        re[k] *= w;
        im[k] *= w;
        if (k > 0 && k < N / 2) {
          re[N - k] *= w;
          im[N - k] *= w;
        }
      }
      for (let k = 0; k < N; k++) im[k] = -im[k];
      fftIn(re, im);
      for (let n = 0; n < N; n++) tail[n] += re[n] / N;
    }
    const o = new Float64Array(N);
    for (let n = 0; n < N; n++) o[n] = h[n] + tail[n];
    out.push(o);
  }
  return out;
}
// ---- auralIRs is about 40 FFTs of 65,536 points per channel (half a second or more). It runs in a Web Worker, so
// the drawing never waits for it; the worker is made from these same functions' source (no separate file to load).
// Where the page can't start one (some sandboxes), it runs here, a band at a time, the page drawing in between.
let AUR_W = null; // { w, jobs } once started; false: no worker here
function aurWorker() {
  if (AUR_W !== null) return AUR_W;
  try {
    const src = [
      `const AUR_N = ${AUR_N}, AUR_BANDS = ${JSON.stringify(AUR_BANDS)}, HC = { AIR: { c: ${HC.AIR.c} } };`,
      `let AUR_RNG = 12345;`,
      `const aurRand = ${aurRand}, gauss = ${gauss};`,
      String(fftIn),
      String(bandWeights),
      String(auralIRs),
      `onmessage = async (e) => {
        const { id, S, fl, fs, se, rt } = e.data;
        try {
          const ir = await auralIRs(S, fl, fs, se, rt, null);
          postMessage({ id, ir }, ir.map((x) => x.buffer));
        } catch (err) { postMessage({ id, err: String(err) }); }
      };`,
    ].join('\n');
    const url = URL.createObjectURL(new Blob([src], { type: 'text/javascript' })),
      w = new Worker(url),
      jobs = new Map();
    URL.revokeObjectURL(url);
    w.onmessage = (e) => {
      const j = jobs.get(e.data.id);
      if (!j) return;
      jobs.delete(e.data.id);
      if (e.data.ir) j.res(e.data.ir);
      else {
        console.warn('room playback worker failed; working on the page thread', e.data.err);
        auralIRsHere(j.a).then(j.res, j.rej);
      }
    };
    w.onerror = (e) => {
      // it couldn't load (or broke): from now on the jobs run on the page's thread
      e.preventDefault();
      console.warn('room playback worker unavailable; working on the page thread', e.message || '');
      AUR_W = false;
      w.terminate();
      for (const j of jobs.values()) auralIRsHere(j.a).then(j.res, j.rej);
      jobs.clear();
    };
    AUR_W = { w, jobs, n: 0 };
  } catch (e) {
    AUR_W = false;
  }
  return AUR_W;
}
const auralIRsHere = (a) =>
  auralIRs(a.S, a.fl, a.fs, a.se, a.rt, async () => {
    if (performance.now() - AUR.ty > AUR_SLICE) await aurYield();
  });
/** the impulse responses (auralIRs) for spectra S, in the worker when there is one */
function auralIRsRun(S, fl, fs, se, rt) {
  const a = { S: { H: S.H, E: S.E, H0: S.H0 }, fl, fs, se, rt },
    W = aurWorker();
  if (!W) return auralIRsHere(a);
  return new Promise((res, rej) => {
    const id = ++W.n;
    W.jobs.set(id, { res, rej, a });
    W.w.postMessage({ id, ...a });
  });
}
/** the whole job for choice q: spectra on the grid, then the four impulse responses as a true-stereo buffer, levelled
 *  like the curve filter (pink-weighted 0 dB) and trimmed to start 2 ms before the first sound */
async function auralBuffer(q, ctx, live) {
  const t = auralTarget(q);
  if (!t) return null;
  const fs = ctx.sampleRate,
    df = fs / AUR_N,
    fl = [];
  for (let k = Math.ceil(10 / df); k * df <= 20000; k++) fl.push(k * df);
  const S = await auralSpectra(t, fl, live);
  if (!S || !live()) return null;
  const ir = await auralIRsRun(S, fl, fs, !!(t.pts && t.pts.length === 2), t.kind === 'room');
  if (!live()) return null;
  // level: the pink-weighted mean power of what each ear (output) hears from both sides together, coherent plus scattered
  let pw = 0,
    pn = 0;
  for (let j = 0; j < fl.length; j++) {
    const f = fl[j];
    if (f < 20) continue;
    for (const [a, b] of [
      [0, 2],
      [1, 3],
    ]) {
      const r = S.H[a][2 * j] + S.H[b][2 * j],
        i = S.H[a][2 * j + 1] + S.H[b][2 * j + 1];
      pw += (r * r + i * i + S.E[a][j] + S.E[b][j]) / f;
    }
    pn += 2 / f;
  }
  const g = 1 / Math.sqrt(pw / pn || 1); // the filters' own response is the spectrum: level it to 0 dB, pink-weighted
  let pk = 0;
  ir.forEach((x) => {
    for (let n = 0; n < x.length; n++) pk = Math.max(pk, Math.abs(x[n]));
  });
  let st = 0;
  for (; st < AUR_N; st++) if (ir.some((x) => Math.abs(x[st]) > 1e-3 * pk)) break;
  st = Math.max(0, st - Math.round(0.002 * fs));
  let end = AUR_N - 1;
  while (end > st && ir.every((x) => Math.abs(x[end]) < 1e-6 * pk)) end--;
  const len = Math.max(128, end - st + 1),
    buf = ctx.createBuffer(4, len, fs);
  ir.forEach((x, ch) => {
    const D = buf.getChannelData(ch);
    for (let n = 0; n < len; n++) D[n] = (x[st + n] || 0) * g;
  });
  return { buf, t, st: st / fs, ms: 0 };
}
/** the live audio's spectrum in and out (1/6-octave bands, 20 Hz to 20 kHz, from the analysers' running average),
 *  placed so pink noise at -18 dBFS would put Live in flat at the curve's mean level and Live out on the curve itself */
let RTA_W2 = 0;
function liveSeries() {
  if (!NZ || !NZ.on || !NZ.anIn || !NZ.anOut || NZ.ref == null) return [];
  const an = [NZ.anIn, NZ.anOut],
    n = an[0].frequencyBinCount,
    N = 2 * n,
    fs = NZ.ctx.sampleRate,
    df = fs / N;
  if (!RTA_W2) {
    for (let i = 0; i < N; i++) {
      const w = 0.42 - 0.5 * Math.cos((2 * Math.PI * i) / N) + 0.08 * Math.cos((4 * Math.PI * i) / N);
      RTA_W2 += w * w;
    }
  } // the analyser's Blackman window
  const S = (2 * N * N) / RTA_W2,
    K = NZ.ref + 18 + 10 * Math.log10(60) + 20 * Math.log10(2 / Math.sqrt(Math.PI)); // bin power to band power (dBFS), then onto the graph; the analyser averages amplitude, which reads noise 1.05 dB low
  const fc = Array.from({ length: 60 }, (_, i) => 20 * Math.pow(2, (i + 0.5) / 6));
  const one = (a) => {
    const d = new Float32Array(n);
    a.getFloatFrequencyData(d);
    return fc.map((f) => {
      const lo = f * Math.pow(2, -1 / 12),
        hi = f * Math.pow(2, 1 / 12);
      let s = 0,
        c = 0;
      for (let k = Math.ceil(lo / df); k <= Math.floor(hi / df) && k < n; k++) {
        s += Math.pow(10, d[k] / 10);
        c++;
      }
      if (!c) {
        const k = Math.min(n - 1, Math.round(f / df));
        s = Math.pow(10, d[k] / 10);
        c = 1;
      }
      const v = 10 * Math.log10((((S * s) / c) * (hi - lo)) / df / N) + K;
      return isFinite(v) && v > K - 100 ? v : NaN;
    });
  };
  const src = NZ.mode === 'tab' ? 'tab audio' : NZ.mode === 'noise' ? 'pink noise' : 'audio input',
    cur = noiseCurve();
  return [
    {
      x: fc,
      y: one(an[0]),
      color: C.muted,
      width: 1.4,
      dash: [5, 3],
      label: 'Live in (' + src + ')',
      key: 'live:in',
    },
    {
      x: fc,
      y: one(an[1]),
      color: C.ok || C.accent,
      width: 2,
      label: 'Live out (through ' + (cur ? cur.label : 'the curve') + ')',
      key: 'live:out',
    },
  ];
}
/** after each chart draw: rebuild the noise or the live filter when its curve changed (at most about 4 times a second), refresh the menu */
function noiseSync() {
  const sel = $('noiseSel');
  if (sel && document.activeElement !== sel) {
    const labs = noiseChoices().map((q) => q.label),
      cur = noiseCurve();
    const want = labs.join('\n');
    if (sel.dataset.l !== want) {
      sel.innerHTML = labs.map((l) => `<option>${esc(l)}</option>`).join('');
      sel.dataset.l = want;
    }
    if (cur) sel.value = cur.label;
  }
  if (!NZ.on || NZ.starting) return;
  const q = noiseCurve();
  if (!q) return;
  const sg = noiseSig(q);
  if (sg === NZ.sig) return;
  const now = performance.now();
  if (now - NZ.t < NZ_X * 1000) {
    clearTimeout(NZ.tm);
    NZ.tm = setTimeout(noiseSync, NZ_X * 1000 + 10);
    return;
  }
  NZ.t = now;
  NZ.sig = sg;
  if (NZ.cv) {
    if (!auralKick(q)) liveUpdate(q);
  } else noisePlay(q);
}
function noiseStop() {
  NZ.on = false;
  NZ.sig = '';
  const c = NZ.ctx;
  if (!c) return;
  const t = c.currentTime;
  const fade = (gp) => {
    const v = gp.value;
    gp.cancelScheduledValues(t);
    gp.setValueAtTime(v, t);
    gp.linearRampToValueAtTime(0, t + 0.1);
  };
  if (NZ.src) {
    fade(NZ.src.g.gain);
    NZ.src.s.stop(t + 0.12);
    NZ.src = null;
  }
  if (NZ.cv) {
    const cv = NZ.cv,
      inp = NZ.in,
      st = NZ.stream;
    cv.forEach((o) => fade(o.g.gain));
    setTimeout(() => {
      try {
        inp.disconnect();
        cv.forEach((o) => {
          o.v.disconnect();
          o.g.disconnect();
        });
      } catch (e) {
        /* gone */
      }
      if (st) st.getTracks().forEach((tr) => tr.stop());
      if (inp && inp.stop)
        try {
          inp.stop();
        } catch (e) {
          /* stopped */
        }
    }, 150);
    NZ.cv = NZ.in = NZ.stream = null;
  }
  NZ.token = (NZ.token || 0) + 1;
  NZ.aDone = false;
  nzStat('');
  clearInterval(NZ.rta);
  NZ.rta = null;
  NZ.anIn = NZ.anOut = null;
}
/** the audio inputs and outputs, by name once the browser has been allowed to name them */
async function audioDevs() {
  try {
    const L = await navigator.mediaDevices.enumerateDevices();
    NZ.inDevs = L.filter(
      (d) => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications',
    );
    NZ.outDevs = L.filter(
      (d) => d.kind === 'audiooutput' && d.deviceId && d.deviceId !== 'default' && d.deviceId !== 'communications',
    );
  } catch (e) {
    NZ.inDevs = [];
    NZ.outDevs = [];
  }
}
function noiseSrcHtml() {
  const o = (v, l) => `<option value="${esc(v)}" ${NZ.mode === v ? 'selected' : ''}>${esc(l)}</option>`;
  const ins = (NZ.inDevs || []).filter((d) => d.label);
  return (
    o('noise', 'Pink noise') +
    o('tab', 'Tab audio…') +
    ins.map((d) => o('dev:' + d.deviceId, 'In: ' + d.label)).join('') +
    (ins.length ? '' : '<option value="ask">Audio input…</option>')
  );
}
function noiseOutHtml() {
  if (!window.AudioContext || !AudioContext.prototype.setSinkId) return '';
  const outs = (NZ.outDevs || []).filter((d) => d.label);
  return `<select id="noiseOut" aria-label="Output device" title="Where it plays (pick your real speakers or headphones, not the virtual cable)"><option value="">Default output</option>${outs.map((d) => `<option value="${esc(d.deviceId)}" ${NZ.out === d.deviceId ? 'selected' : ''}>${esc('Out: ' + d.label)}</option>`).join('')}${outs.length ? '' : '<option value="ask">Pick output…</option>'}</select>`;
}
function bindNoise() {
  const b = $('noiseBtn');
  if (!b) return;
  b.onclick = async () => {
    if (NZ.on) {
      const live = !!NZ.anIn;
      noiseStop();
      if (live) drawChart();
      refreshLegend();
      return;
    }
    const q = noiseCurve();
    if (!q) {
      flash('No SPL curve to play.');
      return;
    }
    if (!NZ.ctx) {
      const c = (NZ.ctx = new (window.AudioContext || window.webkitAudioContext)()),
        lim = c.createDynamicsCompressor();
      NZ.g = c.createGain();
      lim.threshold.value = -2;
      lim.knee.value = 0;
      lim.ratio.value = 20;
      lim.attack.value = 0.002;
      lim.release.value = 0.15;
      NZ.g.connect(lim);
      lim.connect(c.destination);
    } // a safety limiter: acts only near full scale (music through a bass boost)
    if (NZ.ctx.state === 'suspended') await NZ.ctx.resume();
    if (NZ.out && NZ.ctx.setSinkId) {
      try {
        await NZ.ctx.setSinkId(NZ.out);
      } catch (e) {
        flash('Could not switch the output device: ' + e.message);
      }
    }
    NZ.g.gain.value = Math.pow(10, nzVol() / 20);
    NZ.sig = noiseSig(q);
    NZ.t = performance.now();
    if (liveMode()) {
      NZ.on = true;
      NZ.starting = true;
      try {
        await liveStart(q);
      } catch (e) {
        NZ.on = false;
        NZ.starting = false;
        flash(
          e && e.name === 'NotAllowedError'
            ? 'Not allowed: the browser (or this page) refused audio capture.'
            : 'Live input: ' + ((e && e.message) || e),
        );
        refreshLegend();
        return;
      }
      NZ.starting = false;
    } else if (NZ.acc && appMode() !== 'cabinet' && auralTarget(q)) {
      // pink noise through the room: a flat pink loop into the convolvers
      NZ.on = true;
      const c = NZ.ctx,
        flat = { x: [5, 40000], y: [0, 0], label: 'flat' },
        b = c.createBufferSource();
      b.buffer = noiseBuffer({ label: 'flat', L: flat, R: flat }, c.sampleRate);
      b.loop = true;
      b.start();
      convStart(q, b, null);
    } else {
      NZ.on = true;
      noisePlay(q);
    }
    physVibeSync(); // (System mode: the cabinets shake as the sound plays)
    refreshLegend();
  };
  const src = $('noiseSrc');
  if (src)
    src.onchange = async () => {
      let v = src.value;
      if (v === 'ask') {
        try {
          const st = await navigator.mediaDevices.getUserMedia({ audio: true });
          st.getTracks().forEach((t) => t.stop());
          await audioDevs();
          const cable = (NZ.inDevs || []).find((d) => /cable output|virtual/i.test(d.label)) || (NZ.inDevs || [])[0];
          v = cable ? 'dev:' + cable.deviceId : 'noise';
        } catch (e) {
          flash('No access to audio inputs.');
          v = NZ.mode;
        }
      }
      const was = NZ.on;
      if (was) noiseStop();
      NZ.mode = v;
      LS.set('shl.noiseSrc', v);
      refreshLegend();
      if (was && v !== 'tab' && $('noiseBtn')) $('noiseBtn').onclick(); // carry on playing from the new source (a tab needs its own click to pick)
    };
  const out = $('noiseOut');
  if (out)
    out.onchange = async () => {
      const v = out.value;
      if (v === 'ask') {
        try {
          const st = await navigator.mediaDevices.getUserMedia({ audio: true });
          st.getTracks().forEach((t) => t.stop());
          await audioDevs();
        } catch (e) {
          flash('No access to audio devices.');
        }
        refreshLegend();
        return;
      }
      NZ.out = v;
      LS.set('shl.noiseOut', v);
      if (NZ.ctx && NZ.ctx.setSinkId) {
        try {
          await NZ.ctx.setSinkId(v);
        } catch (e) {
          flash('Could not switch the output device: ' + e.message);
        }
      }
    };
  const s = $('noiseSel');
  if (s)
    s.onchange = () => {
      NZ.label = s.value;
      LS.set('shl.noiseCurve', s.value);
      noiseSync();
    };
  const ac = $('noiseAcc');
  if (ac)
    ac.onchange = () => {
      NZ.acc = ac.checked;
      LS.set('shl.noiseAcc', NZ.acc ? '1' : '0');
      if (NZ.on) {
        const was = NZ.mode;
        noiseStop();
        NZ.mode = was;
        $('noiseBtn') && $('noiseBtn').onclick();
      }
    };
  const vv = $('noiseVol');
  if (vv)
    vv.oninput = () => {
      if (liveMode()) {
        NZ.lvol = +vv.value;
        LS.set('shl.liveVol', String(NZ.lvol));
      } else {
        NZ.vol = +vv.value;
        LS.set('shl.noiseVol', String(NZ.vol));
      }
      if (NZ.g) NZ.g.gain.setTargetAtTime(Math.pow(10, nzVol() / 20), NZ.ctx.currentTime, 0.03);
    };
  if (!NZ.devAsked && navigator.mediaDevices) {
    NZ.devAsked = true;
    audioDevs().then(() => {
      if ((NZ.inDevs || []).some((d) => d.label)) refreshLegend();
    });
  } // named already if the browser was allowed before
  noiseSync();
}

/** a cabinet's estimated weight and where its weight sits: its boards (each one's length x thickness x the inside
 *  width, and the two side panels' outline x thickness, at Baltic birch's or MDF's density) and its drivers and horns
 *  (their makers' net weights, data/weights.json; each sits behind its mounting point, by about 0.4 of its depth).
 *  { kg, com: [x, y, 0] (in the drawing's frame, mm; the middle across), missing: the parts with no weight yet } */
function cabMass(d) {
  const rho = d.material === 'mdf' ? 750 : 680, // (kg/m³)
    W = d.W || 0,
    t0 = d.t || 18,
    pts = cabOutline(d, t0);
  let kg = 0,
    mx = 0,
    my = 0;
  const add = (m, x, y) => {
    kg += m;
    mx += m * x;
    my += m * y;
  };
  for (const p of d.panels || []) {
    const t = p.t || t0,
      across = Array.isArray(p.zr) && p.zr.length === 2 ? Math.abs(p.zr[1] - p.zr[0]) : W;
    add((Math.hypot(p.x2 - p.x1, p.y2 - p.y1) * t * across * rho) / 1e9, (p.x1 + p.x2) / 2, (p.y1 + p.y2) / 2);
  }
  if (pts.length >= 3) {
    // (the two side panels: the outline's area and middle)
    const h = window.Horn3D.hull(pts);
    let a = 0,
      cx = 0,
      cy = 0;
    h.forEach((P, i) => {
      const Q = h[(i + 1) % h.length],
        c = P[0] * Q[1] - Q[0] * P[1];
      a += c;
      cx += (P[0] + Q[0]) * c;
      cy += (P[1] + Q[1]) * c;
    });
    if (Math.abs(a) > 1e-6) add((2 * (Math.abs(a) / 2) * t0 * rho) / 1e9, cx / (3 * a), cy / (3 * a));
  }
  const KG = window.PART_KG || {},
    names = Object.keys(KG).sort((a, b) => b.length - a.length),
    missing = [];
  for (const q of d.drivers || []) {
    const n = Math.max(1, (q.n || 1) * (q.iso ? 2 : 1)),
      dm = driverDims(q.key) || {},
      L = Math.hypot(q.nx || 0, q.ny || 0) || 1,
      back = 0.4 * (dm.depth || 100),
      x = q.x - ((q.nx || 0) / L) * back,
      y = q.y - ((q.ny || 0) / L) * back;
    // (a key is "XX:Brand Model 8Ω" or, a compression driver on its horn, "CD:Brand Driver 16Ω + Brand Horn")
    for (const part of String(q.key)
      .replace(/^[^:]*:/, '')
      .split(' + ')) {
      const nm = part.trim(),
        k = names.find((x) => nm === x || (nm.startsWith(x) && !/[A-Za-z0-9]/.test(nm[x.length])));
      if (k) add(KG[k] * n, x, y);
      else missing.push(nm);
    }
  }
  return { kg, com: kg > 0 ? [mx / kg, my / kg, 0] : null, missing };
}
/** a cabinet's estimated weight: { kg, missing } (cabMass) */
function cabWeight(d) {
  const m = cabMass(d);
  return { kg: m.kg, missing: m.missing };
}
function stats() {
  const el = $('stats');
  const items = [];
  if (R && (design.drivers || []).some((q) => isCD(specOf(q.key)))) {
    // a horn top: its passband, both -6 dB points, and its limit in the 2-8 kHz band
    const f = R.f,
      band = f.map((v, i) => [v, R.spl[i]]).filter(([v]) => v >= 300 && v <= 20000);
    const mx = Math.max(...band.map((b) => b[1])),
      pass = band
        .filter((b) => b[1] > mx - 10)
        .map((b) => b[1])
        .sort((a, b) => a - b),
      ref = pass[Math.floor(pass.length / 2)];
    const lo = band.find((b) => b[1] >= ref - 6),
      hi = band
        .slice()
        .reverse()
        .find((b) => b[1] >= ref - 6),
      hz = (v) => (v >= 1000 ? (v / 1000).toFixed(1) + ' kHz' : v.toFixed(0) + ' Hz');
    items.push(
      ['Passband level', `${ref.toFixed(1)} dB`],
      ['−6 dB', `${lo ? hz(lo[0]) : '—'} to ${hi ? hz(hi[0]) : '—'}`],
    );
    items.push(['Min impedance', `${Math.min(...R.ze).toFixed(2)} Ω`]);
    const ms = R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= 2000 && f[i] <= 8000);
    if (ms.length && R.Pe) items.push(['Max SPL 2–8 kHz', `${Math.min(...ms).toFixed(1)} dB`]);
  } else if (R) {
    const f = R.f,
      band = f.map((v, i) => [v, R.spl[i]]).filter(([v]) => v >= 10 && v <= 300);
    const mx = Math.max(...band.map((b) => b[1]));
    const pass = band
      .filter((b) => b[1] > mx - 10)
      .map((b) => b[1])
      .sort((a, b) => a - b);
    const ref = pass[Math.floor(pass.length / 2)];
    const lowX = (db) => {
      for (let i = 0; i < band.length; i++) if (band[i][1] >= ref - db) return band[i][0];
      return NaN;
    };
    items.push(
      ['Passband level', `${ref.toFixed(1)} dB`],
      ['−3 dB / −6 dB', `${lowX(3).toFixed(0)} / ${lowX(6).toFixed(0)} Hz`],
    );
    const hu = humpOf(R.f, R.splRaw);
    if (hu) items.push(['Low hump', `${hu.f.toFixed(1)} Hz · ${hu.db.toFixed(1)} dB`]);
    const xm = Math.max(...R.x.filter((_, i) => f[i] >= 15 && f[i] <= 300));
    items.push([`Peak excursion`, `${xm.toFixed(2)} mm`]);
    const zmin = Math.min(...R.ze.filter((_, i) => f[i] <= 500));
    items.push(['Min impedance', `${zmin.toFixed(2)} Ω`]);
    const ms = R.maxSpl.filter((v, i) => isFinite(v) && f[i] >= 40 && f[i] <= 100);
    if (ms.length && (R.Pe || R.Xmax)) items.push(['Max SPL 40–100 Hz', `${Math.min(...ms).toFixed(1)} dB`]);
  }
  if (A && A.paths && A.paths.length) {
    const P = A.paths[0];
    items.push([`Path ${P.src.name} length`, fmtL(P.m.L)]);
    const e = P.ends;
    if (e)
      items.push([`Path ${P.src.name} start → end`, `${(e[0].S * 1e4).toFixed(0)} → ${(e[1].S * 1e4).toFixed(0)} cm²`]);
  }
  if (A && A.regions)
    A.regions.forEach((r) => {
      if (r && r.kind === 'chamber' && !r.unused)
        items.push(['Chamber', `${fmtV(r.Vnet)}${r.fb ? ' · ' + r.fb.toFixed(0) + ' Hz' : ''}`]);
    });
  {
    // the cabinet's estimated weight (its boards, drivers and horns); "+" when some part has no weight yet
    const w = cabWeight(design);
    if (w.kg > 0)
      items.push([
        'Weight',
        `${w.kg.toFixed(1)} kg · ${(w.kg * 2.20462).toFixed(0)} lb${w.missing.length ? ' +' : ''}`,
      ]);
  }
  el.innerHTML = items
    .slice(0, 12)
    .map(([a, b]) => `<div><span>${esc(a)}</span><b title="${esc(b)}">${esc(b)}</b></div>`)
    .join('');
  el.hidden = !items.length;
}
