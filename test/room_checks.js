// Accuracy checks for the room model, the mic pickups, the passive crossover and the room's absorption, run inside the
// app (they need its room solver, on the GPU and the CPU). Load the app (node serve.js, http://localhost:8765/), then in
// the page:   await (await fetch('/test/room_checks.js')).text().then(eval);  await roomChecks('all')
// or one phase at a time: 'wall' 'box' 'modes' 'swap' 'mic' 'xo' 'pinna' 'dir' 'abs' 'conv'. Each returns { pass, ... } numbers.
// The checks change the project's mic and room while they run and put them back afterwards (use a scratch tab).
window.roomChecks = async function (phase) {
  const S = window.SHL,
    T = S._t,
    HC = T.HC,
    proj = S.proj,
    mic0 = JSON.parse(JSON.stringify(proj.mic));
  const out = {};
  const logF = (a, b, n) => Array.from({ length: n }, (_, i) => a * Math.pow(b / a, i / (n - 1)));
  const db = (p) => 20 * Math.log10(Math.hypot(p.r, p.i) + 1e-30);
  const S1 = { rad: [{ p1: HC.cx(1) }] }; // one source, 1 (its room transfer is the answer)
  /** a tiny omni point source at p (room coordinates, mm) */
  const geoAt = (p) => {
    const g = [{ x: p.x, y: p.y, nx: 0, ny: 0, S: 1e-8 }];
    g.copies = [0];
    g.zc = p.z;
    g.free = 1;
    return g;
  };
  const ptAt = (p, o, extra) => {
    const q = Object.assign({ x: p.x, y: p.y, z: p.z, o }, extra || {});
    q.k = T.sKey(q) + '|' + o;
    return q;
  };
  const setRoom = (o) => {
    Object.assign(
      proj.mic,
      {
        mode: 'omni',
        bounces: 10,
        pan: 0,
        panels: [],
        floor: false,
        wall: false,
        ceil: false,
        sides: false,
        mat: { floor: 'concrete', ceil: 'concrete', wall: 'concrete', sides: 'concrete' },
      },
      o,
    );
    if (proj.mic.vol) proj.mic.vol.on = false;
    S.roomUpdate();
    return T.room;
  };
  const restore = () => {
    Object.keys(proj.mic).forEach((k) => delete proj.mic[k]);
    Object.assign(proj.mic, JSON.parse(JSON.stringify(mic0)));
    T.TEST.scat0 = false;
    S.roomUpdate();
  };
  const gpuJob = (geo, F, pts) =>
    new Promise((res) => {
      const st = T.gpuRoom(geo, F, () => res('done'), pts);
      if (st !== 'pending') res(st);
    });
  const cpuP = (geo, f, pt, o) => T.micP(S1, geo, f, pt, [o])[0];
  const gpuP = (geo, f, pt) => T.micP(S1, geo, f, pt);
  const r0 = () => {
    const m = proj.mic;
    return Math.hypot(m.x - m.ax, m.y - m.ay, m.z || 0) / 1000;
  };
  /** images along one axis between walls at 0 (has0) and L (has1): [position, hits on wall 0, hits on wall 1], written
   *  out on their own (not the app's chain()): u + 2nL hits each wall |n| times; 2nL - u hits wall 1 n times and wall 0
   *  n - 1 times (n >= 1), or wall 0 |n| + 1 times and wall 1 |n| times (n <= 0) */
  const axis = (u, L, has0, has1, M) => {
    const o = [[u, 0, 0]];
    if (has0 && has1)
      for (let n = -M; n <= M; n++) {
        if (n) o.push([2 * n * L + u, Math.abs(n), Math.abs(n)]);
        o.push(n >= 1 ? [2 * n * L - u, n - 1, n] : [2 * n * L - u, -n + 1, -n]);
      }
    else if (has0) o.push([-u, 1, 0]);
    else if (has1) o.push([2 * L - u, 0, 1]);
    return o;
  };
  /** the reference: every image up to `order` reflections, each reflection the plane-wave coefficient (z cos - 1)/(z cos + 1)
   *  of its surface at its own angle (exact, or at the middle of the app's angle bins), 1/r and r/c delay; an image with
   *  a single reflection as a spherical wave, R + (1 - R) F(w), w = (cos + 1/z) sqrt(i k d / 2) (Weyl - van der Pol),
   *  F from the app's table (checked against scipy's wofz) */
  const refP = (rm, src, mc, f, order, exact) => {
    const c = HC.AIR.c,
      w = 2 * Math.PI * f,
      R0 = r0(),
      a0 = -rm.Wr / 2,
      M = Math.ceil(order / 2) + 2;
    const zs = {};
    for (const sf of ['floor', 'ceil', 'wall', 'sides']) zs[sf] = T.zOf(T.surfAlpha(rm, sf, f));
    const Rf = (sf, cs) => {
      const cc = exact ? cs : (Math.min(T.RNB - 1, Math.floor(cs * T.RNB)) + 0.5) / T.RNB,
        z = zs[sf];
      return (z * cc - 1) / (z * cc + 1);
    };
    const Qf = (sf, cs, d) => {
      const cc = exact ? cs : (Math.min(T.RNB - 1, Math.floor(cs * T.RNB)) + 0.5) / T.RNB,
        z = zs[sf],
        R = (z * cc - 1) / (z * cc + 1),
        F = T.gwF(((cc + 1 / z) * Math.sqrt((w / c) * d)) / 2);
      return { r: R + (1 - R) * F.r, i: (1 - R) * F.i };
    };
    const xs = [[src.x, 0]];
    if (rm.wall) xs.push([2 * rm.xw - src.x, 1]);
    const ys = axis(src.y - rm.yf, rm.H, rm.floor, rm.ceil, M),
      zz = rm.sides ? axis(src.z - a0, rm.Wr, true, true, M) : [[src.z - a0, 0, 0]];
    let pr = 0,
      pi = 0;
    for (const [x, nw] of xs)
      for (const [y, nf, nc] of ys)
        for (const [z, nl, nr] of zz) {
          if (nw + nf + nc + nl + nr > order) continue;
          const ex = mc.x - x,
            ey = mc.y - rm.yf - y,
            ez = a0 + z - mc.z,
            D = Math.hypot(ex, ey, ez),
            d = Math.max(0.05, D / 1000);
          const one = nw + nf + nc + nl + nr === 1,
            g = one
              ? nf || nc
                ? Qf(nf ? 'floor' : 'ceil', Math.abs(ey) / D, d)
                : nw
                  ? Qf('wall', Math.abs(ex) / D, d)
                  : Qf('sides', Math.abs(ez) / D, d)
              : {
                  r:
                    Math.pow(Rf('floor', Math.abs(ey) / D), nf) *
                    Math.pow(Rf('ceil', Math.abs(ey) / D), nc) *
                    Math.pow(Rf('wall', Math.abs(ex) / D), nw) *
                    Math.pow(Rf('sides', Math.abs(ez) / D), nl + nr),
                  i: 0,
                };
          const ph = (-w * (d - R0)) / c;
          pr += (g.r * Math.cos(ph) - g.i * Math.sin(ph)) / d;
          pi += (g.r * Math.sin(ph) + g.i * Math.cos(ph)) / d;
        }
    return { r: pr, i: pi };
  };
  /** how far a list of complex answers is from a reference: the worst dB difference (away from deep notches, where the
   *  reference is above a fifth of its median) and the worst complex difference against the median level */
  const cmp = (A, B) => {
    const mags = B.map((p) => Math.hypot(p.r, p.i)).sort((a, b) => a - b),
      med = mags[mags.length >> 1];
    let dbMax = 0,
      cxMax = 0;
    A.forEach((a, i) => {
      const b = B[i],
        m = Math.hypot(b.r, b.i);
      cxMax = Math.max(cxMax, Math.hypot(a.r - b.r, a.i - b.i) / med);
      if (m > 0.2 * med) dbMax = Math.max(dbMax, Math.abs(db(a) - db(b)));
    });
    return { dbMax: +dbMax.toFixed(5), cxRel: +cxMax.toExponential(2) };
  };
  const inRoom = (rm) => {
    const into = -(rm.side || 1);
    return (d, h, z) => ({ x: rm.xw + into * d, y: rm.yf + h, z });
  };

  try {
    // ---- 1. one surface at a time, one reflection: the app (CPU and GPU) against the two-path answer
    if (phase === 'wall' || phase === 'all') {
      T.TEST.scat0 = true;
      const F = logF(20, 4000, 40),
        res = {};
      for (const [name, cfg] of [
        ['floor', { floor: true }],
        ['back wall', { wall: true }],
        ['ceiling', { ceil: true }],
        ['side walls', { sides: true }],
        ['floor + back wall', { floor: true, wall: true }],
      ]) {
        const rm = setRoom(
            Object.assign(
              { mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'sheetrock' } },
              cfg,
            ),
          ),
          P = inRoom(rm);
        const src = P(800, 400, 300),
          mc = P(3000, 1200, -500),
          order = name === 'floor + back wall' ? 2 : 1,
          geo = geoAt(src),
          pt = ptAt(mc, order);
        const cpu = F.map((f) => cpuP(geo, f, pt, order)),
          bin = F.map((f) => refP(rm, src, mc, f, order, false)),
          ex = F.map((f) => refP(rm, src, mc, f, order, true));
        await gpuJob(geo, F, [pt]);
        const gpu = F.map((f) => gpuP(geo, f, pt));
        res[name] = { cpuVsRef: cmp(cpu, bin), gpuVsRef: cmp(gpu, bin), angleBins: cmp(bin, ex) };
      }
      out.wall = res;
    }
    // ---- 2a. the whole box, up to 10 reflections: every image, its hit count per surface and its loss
    if (phase === 'box' || phase === 'all') {
      T.TEST.scat0 = true;
      const F = logF(20, 2000, 30),
        res = {};
      for (const order of [4, 10]) {
        const rm = setRoom({
            floor: true,
            wall: true,
            ceil: true,
            sides: true,
            mat: { floor: 'hardwood', ceil: 'sheetrock', wall: 'sheetrock', sides: 'concrete' },
          }),
          P = inRoom(rm);
        const src = P(600, 350, -900),
          mc = P(3200, 1150, 700),
          geo = geoAt(src),
          pt = ptAt(mc, order);
        const cpu = F.map((f) => cpuP(geo, f, pt, order)),
          bin = F.map((f) => refP(rm, src, mc, f, order, false)),
          ex = F.map((f) => refP(rm, src, mc, f, order, true));
        await gpuJob(geo, F, [pt]);
        const gpu = F.map((f) => gpuP(geo, f, pt));
        res['order ' + order] = { cpuVsRef: cmp(cpu, bin), gpuVsRef: cmp(gpu, bin), angleBins: cmp(bin, ex) };
      }
      out.box = res;
    }
    // ---- 2b. modes: between hard parallel surfaces the response peaks at n c / 2L (floor-ceiling, and wall to wall)
    if (phase === 'modes' || phase === 'all') {
      T.TEST.scat0 = true;
      const res = {},
        c = HC.AIR.c;
      for (const [name, cfg, Lof] of [
        ['floor-ceiling', { floor: true, ceil: true }, (rm) => rm.H],
        ['side wall to side wall', { sides: true }, (rm) => rm.Wr],
      ]) {
        const rm = setRoom(cfg),
          P = inRoom(rm),
          L = Lof(rm) / 1000;
        const src = name === 'floor-ceiling' ? P(1500, 40, 0) : P(1500, 1200, -rm.Wr / 2 + 40),
          mc = name === 'floor-ceiling' ? P(1800, 40, 0) : P(1800, 1200, -rm.Wr / 2 + 40);
        const geo = geoAt(src),
          pt = ptAt(mc, 10),
          fmax = Math.min(400, (4.5 * c) / (2 * L)),
          F = [];
        for (let f = 15; f <= fmax; f += 0.25) F.push(f);
        const m = F.map((f) => Math.hypot(...Object.values(cpuP(geo, f, pt, 10))));
        const peaks = [];
        for (let i = 1; i < m.length - 1; i++) if (m[i] > m[i - 1] && m[i] >= m[i + 1]) peaks.push(F[i]);
        const rows = [];
        for (let n = 1; (n * c) / (2 * L) < fmax - 2; n++) {
          const fn = (n * c) / (2 * L),
            got = peaks.reduce((b, p) => (Math.abs(p - fn) < Math.abs(b - fn) ? p : b), Infinity);
          rows.push({ n, expect: +fn.toFixed(2), peak: got, errPct: +(((got - fn) / fn) * 100).toFixed(2) });
        }
        res[name] = { L_m: +L.toFixed(3), rows };
      }
      out.modes = res;
    }
    // ---- 3. swap the source and the mic: the same answer, in the furnished room (panels, shelves, couch, absorbers)
    if (phase === 'swap' || phase === 'all') {
      const res = {},
        F = logF(20, 2000, 30);
      for (const scat0 of [true, false]) {
        T.TEST.scat0 = scat0;
        const rm = setRoom({
            floor: mic0.floor,
            wall: mic0.wall,
            ceil: mic0.ceil,
            sides: mic0.sides,
            mat: mic0.mat,
            panels: mic0.panels || [],
            scat: mic0.scat,
          }),
          P = inRoom(rm);
        const A = P(700, 300, -1200),
          B = P(3400, 1200, 600),
          gA = geoAt(A),
          gB = geoAt(B),
          pB = ptAt(B, 10),
          pA = ptAt(A, 10);
        const ab = F.map((f) => cpuP(gA, f, pB, 10)),
          ba = F.map((f) => cpuP(gB, f, pA, 10));
        await gpuJob(gA, F, [pB]);
        await gpuJob(gB, F, [pA]);
        const abG = F.map((f) => gpuP(gA, f, pB)),
          baG = F.map((f) => gpuP(gB, f, pA));
        res[scat0 ? 'no scattering' : 'scattering on (' + (mic0.scat || 'furnished') + ')'] = {
          panels: (rm.panels || []).length,
          blocks: (rm.blocks || []).length,
          cpu: cmp(ab, ba),
          gpu: cmp(abG, baG),
        };
      }
      out.swap = res;
    }
    // ---- 4. the mic pickups: the cardioid's pan, and an ear on the sphere head, direct sound only
    if (phase === 'mic' || phase === 'all') {
      T.TEST.scat0 = true;
      const F = [63, 250, 1000, 4000];
      setRoom({ floor: true, wall: true, ceil: true, sides: true, mode: 'cardioid', bounces: 0, pan: 0 });
      const aim = T.micAim(),
        M = { x: proj.mic.x, y: proj.mic.y, z: S.micZAbs() },
        src = { x: M.x + 2000 * aim[0], y: M.y + 2000 * aim[1], z: M.z + 2000 * aim[2] };
      const rows = [],
        base = {};
      for (const pan of [0, 30, 60, 90, 120, 150, 179]) {
        proj.mic.pan = pan;
        S.roomUpdate();
        const geo = geoAt(src); // a fresh source each time: its cache key (which holds the aim) is kept on it, as the app makes a new one every solve
        const cpu = cpuP(geo, 1000, null, 0);
        await gpuJob(geo, [1000], [null]);
        const gpu = gpuP(geo, 1000, null);
        if (pan === 0) {
          base.c = db(cpu);
          base.g = db(gpu);
        }
        const want = 20 * Math.log10((1 + Math.cos((pan * Math.PI) / 180)) / 2);
        rows.push({
          pan,
          want: +want.toFixed(3),
          cpu: +(db(cpu) - base.c).toFixed(3),
          gpu: +(db(gpu) - base.g).toFixed(3),
        });
      }
      out.cardioid = rows;
      // an ear facing +x (an 0, el 0) on its own, sound from angles off that: |p_ear| / |p_open| should be the sphere's |H|
      setRoom({ floor: true, wall: true, ceil: true, sides: true, bounces: 0 });
      const sph = (f, th) => {
        // the rigid sphere, written out again (Duda & Martens): |H| at angle th from the ear
        const A = 0.0875,
          mu = (2 * Math.PI * f * A) / HC.AIR.c,
          Mx = Math.ceil(mu + 25),
          cx = HC.cx;
        const h = [
          cx(Math.sin(mu) / mu, -Math.cos(mu) / mu),
          cx(Math.sin(mu) / (mu * mu) - Math.cos(mu) / mu, -Math.cos(mu) / (mu * mu) - Math.sin(mu) / mu),
        ];
        for (let m = 1; m <= Mx; m++) h.push(HC.sub(HC.scl(h[m], (2 * m + 1) / mu), h[m - 1]));
        const u = Math.cos(th);
        let P0 = 1,
          P1 = u,
          s = cx(0);
        const IP = [cx(1), cx(0, -1), cx(-1), cx(0, 1)];
        for (let m = 0; m <= Mx; m++) {
          const Pm = m === 0 ? 1 : m === 1 ? u : ((2 * m - 1) * u * P1 - (m - 1) * P0) / m;
          if (m >= 2) {
            P0 = P1;
            P1 = Pm;
          }
          const dh = m === 0 ? HC.scl(h[1], -1) : HC.sub(h[m - 1], HC.scl(h[m], (m + 1) / mu));
          s = HC.add(s, HC.div(HC.scl(IP[(((m - 1) % 4) + 4) % 4], (2 * m + 1) * Pm), dh));
        }
        return HC.abs(s) / (mu * mu);
      };
      const rm = T.room,
        P = inRoom(rm),
        Mm = P(3000, 1200, 0),
        er = [];
      for (const th of [0, 45, 90, 135, 180]) {
        const t = (th * Math.PI) / 180,
          s2 = { x: Mm.x + 1500 * Math.cos(t), y: Mm.y, z: Mm.z + 1500 * Math.sin(t) },
          g = geoAt(s2),
          q = T.earQuant(0, 0);
        const ear = ptAt(Mm, 0, { an: q.an, el: q.el }),
          open = ptAt(Mm, 0);
        await gpuJob(g, F, [ear, open]);
        for (const f of F) {
          const want = 20 * Math.log10(sph(f, t)),
            cpu = db(cpuP(g, f, ear, 0)) - db(cpuP(g, f, open, 0)),
            gpu = db(gpuP(g, f, ear)) - db(gpuP(g, f, open));
          er.push({ angle: th, f, want: +want.toFixed(3), cpu: +cpu.toFixed(3), gpu: +gpu.toFixed(3) });
        }
      }
      out.ear = {
        worstCpu: +Math.max(...er.map((r) => Math.abs(r.cpu - r.want))).toFixed(3),
        worstGpu: +Math.max(...er.map((r) => Math.abs(r.gpu - r.want))).toFixed(3),
        rows: er,
      };
    }
    // ---- 5. the passive crossover's fit: into a resistor (textbook values), and into real-ish loads (how close to the target)
    if (phase === 'xo' || phase === 'all') {
      const fc = 1000,
        FIT = Array.from({ length: 48 }, (_, k) => fc * Math.pow(2, -3 + (6 * k) / 47)),
        R = 8,
        res = {};
      const dev = (kind, type, n, vals, Z) => {
        let m = 0,
          ph = 0;
        for (const f of logF(fc / 8, fc * 8, 97)) {
          const h = T.pxoLadder(kind, vals, 2 * Math.PI * f, Z(f)).H,
            t = HC.dspH(
              kind === 'lp' ? { lp: { on: true, type, order: n, f: fc } } : { hp: { on: true, type, order: n, f: fc } },
              f,
            );
          if (HC.abs(t) > 0.1) {
            m = Math.max(m, Math.abs(db(h) - db(t)));
            let d = ((Math.atan2(h.i, h.r) - Math.atan2(t.i, t.r)) * 180) / Math.PI;
            d = ((d + 540) % 360) - 180;
            ph = Math.max(ph, Math.abs(d));
          }
        }
        return { dbMax: +m.toFixed(3), phaseMaxDeg: +ph.toFixed(2) };
      };
      const val = (v, k, kind) => {
        const isL = (kind === 'lp') === (k % 2 === 0);
        return isL ? 'L ' + (v * 1000).toFixed(4) + ' mH' : 'C ' + (v * 1e6).toFixed(3) + ' uF';
      };
      // second order into 8 ohms has a closed form: LR2 L = R / (pi fc), C = 1 / (4 pi fc R); BW2 L = sqrt2 R / (2 pi fc), C = 1 / (sqrt2 2 pi fc R)
      const book = {
        LR: { L: R / (Math.PI * fc), C: 1 / (4 * Math.PI * fc * R) },
        BW: { L: (Math.SQRT2 * R) / (2 * Math.PI * fc), C: 1 / (Math.SQRT2 * 2 * Math.PI * fc * R) },
      };
      for (const type of ['LR', 'BW'])
        for (const kind of ['lp', 'hp']) {
          const v = T.pxoFitLadder(kind, type, 2, fc, FIT, () => HC.cx(R), R),
            L = kind === 'lp' ? v[0] : v[1],
            C = kind === 'lp' ? v[1] : v[0];
          res[`${type}2 ${kind} into 8 ohm`] = {
            L_mH: +(L * 1000).toFixed(4),
            book_L_mH: +(book[type].L * 1000).toFixed(4),
            C_uF: +(C * 1e6).toFixed(3),
            book_C_uF: +(book[type].C * 1e6).toFixed(3),
            errPct: +Math.max(Math.abs(L / book[type].L - 1), Math.abs(C / book[type].C - 1)).toFixed(5) * 100,
            ...dev(kind, type, 2, v, () => HC.cx(R)),
          };
        }
      for (const type of ['LR', 'BW'])
        for (const n of [3, 4])
          for (const kind of ['lp', 'hp']) {
            if (type === 'LR' && n === 3) continue;
            const v = T.pxoFitLadder(kind, type, n, fc, FIT, () => HC.cx(R), R);
            res[`${type}${n} ${kind} into 8 ohm`] = {
              parts: v.map((x, k) => val(x, k, kind)).join(', '),
              ...dev(kind, type, n, v, () => HC.cx(R)),
            };
          }
      // a woofer's coil (6 ohm, 0.5 mH) and a compression driver's (6 ohm, a 20 ohm resonance at 800 Hz, Q 3)
      const Zw = (f) => HC.cx(6, 2 * Math.PI * f * 0.0005),
        Zcd = (f) => {
          const x = f / 800 - 800 / f;
          return HC.add(HC.cx(6, 2 * Math.PI * f * 0.00005), HC.div(HC.cx(14), HC.cx(1, 3 * x)));
        };
      for (const [name, kind, Z, R0] of [
        ['LR4 lp into 6 ohm + 0.5 mH', 'lp', Zw, 6],
        ['LR4 hp into a resonant compression driver', 'hp', Zcd, 7],
      ]) {
        const v = T.pxoFitLadder(kind, 'LR', 4, fc, FIT, (i) => Z(FIT[i]), R0);
        res[name] = { parts: v.map((x, k) => val(x, k, kind)).join(', '), ...dev(kind, 'LR', 4, v, Z) };
      }
      // the same two loads with a Zobel across the woofer and a trap across the compression driver (both fitted by the app):
      // how flat the load gets (worst |Z| against Re from fc/2 up, or within 1.5 octaves of the resonance) and the fit after
      const zf = (Z, a, b, Re) => {
        let m = 0;
        for (const f of logF(a, b, 61)) m = Math.max(m, Math.abs(20 * Math.log10(HC.abs(Z(f)) / Re)));
        return +m.toFixed(2);
      };
      const zob = T.pxoZobel(FIT, FIT.map(Zw), fc),
        Zw2 = (f) => T.pxoComp(zob, Zw(f), 2 * Math.PI * f);
      const trap = T.pxoTrap(FIT, FIT.map(Zcd), fc),
        Zcd2 = (f) => T.pxoComp(trap, Zcd(f), 2 * Math.PI * f);
      for (const [name, kind, Z, R0, q, flat] of [
        ['LR4 lp into 6 ohm + 0.5 mH, with Zobel', 'lp', Zw2, 6, zob, [Zw, Zw2, fc / 2, 8 * fc, 6]],
        ['LR4 hp into the compression driver, with trap', 'hp', Zcd2, 6, trap, [Zcd, Zcd2, 800 / 2.83, 800 * 2.83, 6]],
      ]) {
        const v = T.pxoFitLadder(kind, 'LR', 4, fc, FIT, (i) => Z(FIT[i]), R0);
        res[name] = {
          comp: Object.fromEntries(
            Object.entries(q).map(([k, x]) => [k, +(k === 'C' ? x * 1e6 : k === 'L' ? x * 1000 : x).toFixed(3)]),
          ),
          loadDevDb: { before: zf(flat[0], flat[2], flat[3], flat[4]), after: zf(flat[1], flat[2], flat[3], flat[4]) },
          parts: v.map((x, k) => val(x, k, kind)).join(', '),
          ...dev(kind, 'LR', 4, v, Z),
        };
      }
      out.xo = res;
    }
    // ---- 9. absorption: does a surface given alpha absorb alpha (random incidence, Paris), with the app's 48 angle bins?
    // ---- the outer ear: the app's sphere head x outer-ear fit against KEMAR (test/kemar_pinna_residual.json: what the
    //      sphere misses next to the MIT measurements, third-octave smoothed), rms over all 710 directions by frequency
    if (phase === 'pinna' || phase === 'all') {
      const K = await (await fetch('/test/kemar_pinna_residual.json')).json(),
        w = K.dirs.map((d) => Math.cos((d[0] * Math.PI) / 180)),
        W = w.reduce((a, b) => a + b, 0);
      out.pinna = K.f.map((f, j) => {
        let s0 = 0,
          s1 = 0;
        K.dirs.forEach((d, i) => {
          const want = d[4 + j],
            got = T.pinnaDb(f, d[1], d[2], d[3]);
          s0 += w[i] * want * want;
          s1 += w[i] * (want - got) ** 2;
        });
        return {
          f: Math.round(f),
          sphereOnlyRms: +Math.sqrt(s0 / W).toFixed(2),
          withOuterEarRms: +Math.sqrt(s1 / W).toFixed(2),
        };
      });
    }
    // ---- box diffraction: a cone in a 330 x 330 x 270 mm box (the app's piston x sphere-box pattern) against a
    //      boundary-element solve of that box (Boundary Lab, test/bem_sealed_directivity.json), and the GPU against the CPU
    if (phase === 'dir' || phase === 'all') {
      const d = await (await fetch('/test/bem_sealed_directivity.json')).json(),
        c = d.c,
        a = d.a_m,
        R = 1.05 * Math.cbrt((3 * 0.33 * 0.33 * 0.27) / (4 * Math.PI));
      const er = { sphere: [], old: [] };
      d.freqs.forEach((f, j) => {
        if (f > 1600) return;
        d.angles.forEach((ang, i) => {
          if (!ang) return;
          const bem = d.extra.spl_dB_10m_from_box_centre[i][j] - d.extra.spl_dB_10m_from_box_centre[0][j],
            k = (2 * Math.PI * f) / c,
            ct = Math.cos((ang * Math.PI) / 180);
          er.sphere.push(20 * Math.log10(T.dirOf(k * a, ct, k * R)) - bem);
          er.old.push(20 * Math.log10(T.dirOf(k * a, ct, 0)) - bem);
        });
      });
      const st = (v) => ({
        rms: +Math.sqrt(v.reduce((s, x) => s + x * x, 0) / v.length).toFixed(2),
        worst: +Math.max(...v.map(Math.abs)).toFixed(2),
      });
      // the box's forward gain in a room (dirOf against free air): the BEM's on-axis level over the same driver and box
      // solved in free space (half space less 6 dB), below 300 Hz (above it the cone's own beaming and a box mode come in)
      const fg = { now: [], before: [] };
      {
        const net = {
            space: 1,
            eg: 2.83,
            dist: 10,
            nodes: ['box'],
            ducts: [],
            chambers: [{ node: 'box', V: 0.294 * 0.294 * 0.252 }],
            radiators: [],
            drivers: [
              {
                front: 'air',
                rear: 'box',
                n: 1,
                d: { Sd: 202.13, Bl: 7.9, Mmd: 39.7, Cms: 0.86e-3, Rms: 1.25, Le: 0.29, Re: 3.3 },
              },
            ],
            lumped: [],
            modal: [],
          },
          Pn = HC.prepare(net);
        d.freqs.forEach((f, j) => {
          if (f > 300) return;
          const k = (2 * Math.PI * f) / c,
            gain =
              d.extra.spl_dB_10m_from_box_centre[0][j] - (db(HC.solveAt(Pn, f, {}).pff) - db({ r: 2e-5, i: 0 }) - 6.02);
          fg.now.push(20 * Math.log10(T.dirOf(k * a, 1, k * R, true)) - gain);
          fg.before.push(-gain);
        });
      }
      T.TEST.scat0 = true;
      const rm = setRoom({ floor: true, wall: true, mat: { floor: 'hardwood', wall: 'sheetrock' } }),
        P = inRoom(rm),
        F = logF(30, 3000, 30),
        src = P(800, 400, 0);
      const g = [{ x: src.x, y: src.y, nx: -(rm.side || 1), ny: 0, S: Math.PI * a * a, br: R }];
      g.copies = [0];
      g.zc = src.z;
      g.free = 1;
      const rows = [];
      for (const [name, mp] of [
        ['in front', P(3000, 1200, 300)],
        ['to the side', P(800, 1000, 2000)],
        ['behind', P(200, 900, -400)],
      ]) {
        const gg = Object.assign(
            g.map((q) => ({ ...q })),
            { copies: [0], zc: src.z, free: 1 },
          ),
          pt = ptAt(mp, 2);
        const cpu = F.map((f) => cpuP(gg, f, pt, 2));
        await gpuJob(gg, F, [pt]);
        const gpu = F.map((f) => gpuP(gg, f, pt));
        rows.push({ mic: name, gpuVsCpu: cmp(gpu, cpu) });
      }
      out.dir = {
        vsBEM_30to180deg_50to1600Hz: { sphereBox: st(er.sphere), oldRule: st(er.old), R: +R.toFixed(3) },
        forwardGainVsBEM_50to300Hz: { now: st(fg.now), beforeNone: st(fg.before) },
        gpuVsCpu: rows,
      };
    }
    if (phase === 'abs' || phase === 'all') {
      const rows = [];
      for (const a of [0.01, 0.05, 0.1, 0.2, 0.4, 0.6, 0.8, 0.9]) {
        const z = T.zOf(a),
          R = (c) => (z * c - 1) / (z * c + 1);
        let ex = 0;
        const N = 20000;
        for (let k = 0; k < N; k++) {
          const c = (k + 0.5) / N;
          ex += ((1 - R(c) ** 2) * 2 * c) / N;
        }
        let bin = 0;
        for (let b = 0; b < T.RNB; b++) {
          const c = (b + 0.5) / T.RNB;
          bin += ((1 - R(c) ** 2) * (2 * b + 1)) / (T.RNB * T.RNB);
        }
        rows.push({ alpha: a, z: +z.toFixed(3), exact: +ex.toFixed(4), binned: +bin.toFixed(4) });
      }
      out.absorption = rows;
      // people: their sabins spread over the room's surfaces
      const rm = T.room;
      if (rm && rm.ppl)
        out.people = {
          ppl: rm.ppl,
          S_m2: +rm.S.toFixed(1),
          rows: [125, 500, 2000].map((f) => ({
            f,
            personA: +T.personA(f).toFixed(3),
            addedAlpha: +(T.surfAlpha(rm, 'wall', f) - T.alphaOf(rm.mat.wall, f)).toFixed(5),
            want: +((rm.ppl * T.personA(f)) / rm.S).toFixed(5),
          })),
        };
    }
    // ---- 10. convergence: how much the answer still moves with more reflections, and with more points in the average
    if (phase === 'conv' || phase === 'all') {
      T.TEST.scat0 = false;
      const rm = setRoom({
          floor: mic0.floor,
          wall: mic0.wall,
          ceil: mic0.ceil,
          sides: mic0.sides,
          mat: mic0.mat,
          panels: mic0.panels || [],
          scat: mic0.scat,
        }),
        P = inRoom(rm);
      const F = logF(20, 2000, 80),
        src = P(300, 400, (S.subCab && 0) || -1000),
        geo = geoAt(src),
        M = { x: mic0.x, y: mic0.y, z: S.micZAbs() };
      const ords = [2, 4, 6, 8, 10, 12, 14, 16, 18, 20],
        pts = ords.map((o) => ptAt(M, o));
      await gpuJob(geo, F, pts); // 10 bounce counts: the app splits them into GPU jobs of 8
      const curves = pts.map((pt) => F.map((f) => db(gpuP(geo, f, pt))));
      const band = (a, b) => F.map((f, i) => (f >= a && f < b ? i : -1)).filter((i) => i >= 0),
        rms = (A, B, idx) => Math.sqrt(idx.reduce((s, i) => s + (A[i] - B[i]) ** 2, 0) / idx.length);
      out.bounces = ords.slice(1).map((o, k) => ({
        from: ords[k],
        to: o,
        rms20_100: +rms(curves[k], curves[k + 1], band(20, 100)).toFixed(2),
        rms100_500: +rms(curves[k], curves[k + 1], band(100, 500)).toFixed(2),
        rms500_2k: +rms(curves[k], curves[k + 1], band(500, 2001)).toFixed(2),
      }));
      // the spatial average's density: the same 9 x 9 x 3 x m grid the app uses, in the saved box
      const v = mic0.vol || { z: [-600, 600], d: [2500, 3700], h: [1000, 1600] },
        into = -(rm.side || 1),
        sz = M.z - (mic0.z || 0);
      const ax = (r, n) =>
        Math.abs(r[1] - r[0]) < 1
          ? [(r[0] + r[1]) / 2]
          : Array.from({ length: n }, (_, i) => r[0] + ((r[1] - r[0]) * i) / (n - 1));
      const avgs = [];
      for (const mult of [0.125, 0.5, 1, 2, 8]) {
        const k = Math.cbrt(mult),
          nz = Math.max(2, Math.round(9 * k)),
          nh = Math.max(1, Math.round(3 * k)),
          g = [];
        for (const zz of ax(v.z, nz))
          for (const dd of ax(v.d, nz))
            for (const hh of ax(v.h, nh)) g.push(ptAt({ x: rm.xw + into * dd, y: rm.yf + hh, z: sz + zz }, 10));
        await gpuJob(geo, F, g);
        avgs.push({
          mult,
          n: g.length,
          y: F.map(
            (f) =>
              10 *
              Math.log10(
                g.reduce((s, pt) => {
                  const p = gpuP(geo, f, pt);
                  return s + p.r * p.r + p.i * p.i;
                }, 0) / g.length,
              ),
          ),
        });
      }
      const last = avgs[avgs.length - 1];
      out.density = avgs.map((a) => ({
        mult: a.mult,
        points: a.n,
        rmsVsX8_20_100: +rms(a.y, last.y, band(20, 100)).toFixed(2),
        rmsVsX8_100_500: +rms(a.y, last.y, band(100, 500)).toFixed(2),
        rmsVsX8_500_2k: +rms(a.y, last.y, band(500, 2001)).toFixed(2),
      }));
    }
  } finally {
    restore();
  }
  return out;
};
