// How well the NPC ear mics (a cardioid at each ear, aimed straight out to the side) stand in for a real head.
// Reference: the rigid-sphere head (Duda & Martens, "Range dependence of the response of a spherical head model",
// J. Acoust. Soc. Am. 104(5), 1998), plane-wave incidence, radius 8.75 cm, ears at +/-90 degrees. Measured heads (KEMAR)
// follow it within a few dB below about 5 kHz; above that the pinna adds detail the sphere has none of.
// Run: node test/ear_accuracy.js
'use strict';
const A = 0.0875,
  C = 344;

// complex helpers
const cx = (r, i = 0) => ({ r, i }),
  add = (a, b) => cx(a.r + b.r, a.i + b.i),
  mul = (a, b) => cx(a.r * b.r - a.i * b.i, a.r * b.i + a.i * b.r);
const div = (a, b) => {
    const d = b.r * b.r + b.i * b.i;
    return cx((a.r * b.r + a.i * b.i) / d, (a.i * b.r - a.r * b.i) / d);
  },
  abs = (a) => Math.hypot(a.r, a.i);
const scl = (a, k) => cx(a.r * k, a.i * k);

/** spherical Hankel functions of the first kind h_0..h_M at x, and their derivatives */
function hankel(x, M) {
  const h = [cx(Math.sin(x) / x, -Math.cos(x) / x)]; // h0 = j0 + i y0
  h.push(cx(Math.sin(x) / (x * x) - Math.cos(x) / x, -Math.cos(x) / (x * x) - Math.sin(x) / x)); // h1
  for (let m = 1; m < M + 1; m++) h.push(add(scl(h[m], (2 * m + 1) / x), scl(h[m - 1], -1))); // upward: stable for h
  const dh = h.slice(0, M + 1).map((hm, m) => (m === 0 ? scl(h[1], -1) : add(h[m - 1], scl(hm, -(m + 1) / x))));
  return dh;
}
/** Legendre polynomials P_0..P_M at u */
function legendre(u, M) {
  const P = [1, u];
  for (let m = 1; m < M; m++) P.push(((2 * m + 1) * u * P[m] - m * P[m - 1]) / (m + 1));
  return P;
}

/** the sphere's pressure at a point on its surface, relative to the free-field pressure at the sphere's centre, for a
 *  plane wave arriving at angle th (radians) from that point's direction. |H| -> 1 at low frequency, 2 facing it at high. */
function sphereH(f, th, conj) {
  const mu = (2 * Math.PI * f * A) / C,
    M = Math.ceil(mu + 25),
    dh = hankel(mu, M),
    P = legendre(Math.cos(th), M);
  let s = cx(0);
  for (let m = 0; m <= M; m++) {
    const ip = [cx(1), cx(0, -1), cx(-1), cx(0, 1)][(((m - 1) % 4) + 4) % 4]; // (-i)^(m-1)
    const d = conj ? cx(dh[m].r, -dh[m].i) : dh[m];
    s = add(s, div(scl(ip, (2 * m + 1) * P[m]), d));
  }
  return scl(s, 1 / (mu * mu));
}
// pick the Hankel kind that matches the e^(i w t) convention of the (-i)^(m-1) factor: the one giving |H| -> 2 facing the
// source at high frequency and |H| -> 1 at low frequency
const pick = (() => {
  const t = (cj) => Math.abs(abs(sphereH(20000, 0, cj)) - 2) + Math.abs(abs(sphereH(20, 0, cj)) - 1);
  return t(false) < t(true) ? false : true;
})();
const sph = (f, th) => abs(sphereH(f, th, pick));
const dB = (v) => 20 * Math.log10(Math.max(v, 1e-6));

// the app's ear: a cardioid aimed straight out from its side of the head: (1 + cos th) / 2, the same at every frequency
const card = (th) => (1 + Math.cos(th)) / 2;

// a source at azimuth az (0 = straight ahead, 90 = right): the angle between where it comes from and each ear's axis
const angR = (az) => Math.acos(Math.cos(((az - 90) * Math.PI) / 180)),
  angL = (az) => Math.acos(Math.cos(((az + 90) * Math.PI) / 180));

const F = [31.5, 63, 125, 250, 500, 1000, 2000, 4000, 8000];
const pad = (s, n) => String(s).padStart(n);
console.log(`Reference check: rigid sphere a = ${A * 100} cm (Hankel kind ${pick ? 2 : 1}).`);
console.log(
  `  facing the source: ${dB(sph(20, 0)).toFixed(2)} dB at 20 Hz, ${dB(sph(20000, 0)).toFixed(2)} dB at 20 kHz (expect 0 and +6.02)`,
);
console.log(
  `  far side (180 deg): ${dB(sph(500, Math.PI)).toFixed(2)} dB at 500 Hz, ${dB(sph(4000, Math.PI)).toFixed(2)} dB at 4 kHz (the bright spot)`,
);

console.log('\nInteraural level difference, right minus left ear (dB): source to the right at each azimuth');
for (const az of [30, 60, 90]) {
  console.log(`\n  azimuth ${az} deg        ` + F.map((f) => pad(f >= 1000 ? f / 1000 + 'k' : f, 7)).join(''));
  console.log(
    '  sphere head (real)  ' +
      F.map((f) =>
        pad(
          dB(sph(f, angR(az))) - dB(sph(f, angL(az))) > 0
            ? (dB(sph(f, angR(az))) - dB(sph(f, angL(az)))).toFixed(1)
            : (dB(sph(f, angR(az))) - dB(sph(f, angL(az)))).toFixed(1),
          7,
        ),
      ).join(''),
  );
  const ci = dB(card(angR(az))) - dB(card(angL(az)));
  console.log('  cardioid ears (app) ' + F.map(() => pad(ci > 99 ? 'inf' : ci.toFixed(1), 7)).join(''));
}

console.log("\nEach ear's level against free field (dB), source straight ahead (0 deg): both ears the same");
console.log('                      ' + F.map((f) => pad(f >= 1000 ? f / 1000 + 'k' : f, 7)).join(''));
console.log('  sphere head (real)  ' + F.map((f) => pad(dB(sph(f, angR(0))).toFixed(1), 7)).join(''));
console.log('  cardioid ears (app) ' + F.map(() => pad(dB(card(angR(0))).toFixed(1), 7)).join(''));

// diffuse field: the average power over every direction of arrival (uniform over the sphere: uniform in cos)
const diffuse = (fn) => {
  let s = 0;
  const N = 400;
  for (let k = 0; k < N; k++) {
    const u = -1 + ((k + 0.5) * 2) / N;
    s += fn(Math.acos(u)) ** 2;
  }
  return 10 * Math.log10(s / N);
};
console.log("\nDiffuse sound (the room's scattered energy) at one ear, against free field (dB)");
console.log('                      ' + F.map((f) => pad(f >= 1000 ? f / 1000 + 'k' : f, 7)).join(''));
console.log('  sphere head (real)  ' + F.map((f) => pad(diffuse((th) => sph(f, th)).toFixed(1), 7)).join(''));
console.log('  cardioid ears (app) ' + F.map(() => pad((10 * Math.log10(1 / 3)).toFixed(1), 7)).join(''));
