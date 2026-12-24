// Bakes the tileable water maps: wave slopes from an ocean spectrum, ray-traced caustics, cellular foam.
// Name maps to bake only those: node scripts/assets/water.mjs caustics
import sharp from 'sharp';
const only = process.argv.slice(2), want = (n) => !only.length || only.includes(n);
const OUT = 'public/env';
const rng = (a) => () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const gauss = (r) => Math.sqrt(-2 * Math.log(1 - r() + 1e-12)) * Math.cos(2 * Math.PI * r());
function fft1(re, im, o, s, n) {
  for (let i = 1, j = 0; i < n; i++) { let b = n >> 1; for (; j & b; b >>= 1) j ^= b; j ^= b; if (i < j) { const a = o + i * s, c = o + j * s; [re[a], re[c]] = [re[c], re[a]]; [im[a], im[c]] = [im[c], im[a]]; } }
  for (let len = 2; len <= n; len <<= 1) { const an = 2 * Math.PI / len; for (let k = 0; k < len / 2; k++) { const wr = Math.cos(an * k), wi = Math.sin(an * k);
    for (let i = k; i < n; i += len) { const a = o + i * s, b = a + (len / 2) * s; const xr = re[b] * wr - im[b] * wi, xi = re[b] * wi + im[b] * wr; re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi; } } }
}
const ifft2 = (re, im, n) => { for (let j = 0; j < n; j++) fft1(re, im, j * n, 1, n); for (let i = 0; i < n; i++) fft1(re, im, i, n, n); return re; };
/** Random sea: height and slopes. kLo..kHi in cycles per tile, `fall` the spectral slope, `dir` how strongly it follows the wind. */
function sea(n, seed, kLo, kHi, fall, dir) {
  const r = rng(seed), H = [0, 1, 2].map(() => [new Float64Array(n * n), new Float64Array(n * n)]);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const kx = i < n / 2 ? i : i - n, ky = j < n / 2 ? j : j - n, k = Math.hypot(kx, ky), a = gauss(r), b = gauss(r);
    if (k < kLo || k > kHi) continue;
    const c = (kx * 0.45 + ky * 0.89) / k, amp = k ** -fall * Math.exp(-((kLo / k) ** 4)) * Math.exp(-((k / kHi) ** 4)) * (1 - dir + dir * c * c), q = j * n + i;
    H[0][0][q] = a * amp; H[0][1][q] = b * amp;
    H[1][0][q] = -b * amp * kx; H[1][1][q] = a * amp * kx; H[2][0][q] = -b * amp * ky; H[2][1][q] = a * amp * ky;
  }
  const out = H.map(([re, im]) => ifft2(re, im, n));
  return out;
}
const rms = (a) => Math.sqrt(a.reduce((s, v) => s + v * v, 0) / a.length);
const save = (name, n, ch, fn, o = { lossless: true }) => { const d = Buffer.alloc(n * n * ch); for (let i = 0; i < n * n; i++) { const v = fn(i); for (let c = 0; c < ch; c++) d[i * ch + c] = Math.max(0, Math.min(255, Math.round(v[c] * 255))); } return sharp(d, { raw: { width: n, height: n, channels: ch } }).webp(o).toFile(`${OUT}/${name}.webp`); };
if (want('waves')) { // Slopes stored at 4 sigma; the shader scales them back.
  const n = 512, [h, sx, sy] = sea(n, 41, 3, 150, 2.05, 0.55), k = 1 / (4 * (rms(sx) + rms(sy)) / 2), kh = 1 / (4 * rms(h));
  await save('waves', n, 3, (i) => [0.5 + 0.5 * sx[i] * k, 0.5 + 0.5 * sy[i] * k, 0.5 + 0.5 * h[i] * kh]);
}
if (want('caustics')) { // Photons through a smooth swell onto a flat bed. Red, green and blue bend by slightly different amounts.
  const n = 512, N = 1024, m = 4096, [, sx, sy] = sea(n, 77, 3, 22, 2.6, 0.1), s = (rms(sx) + rms(sy)) / 2;
  const acc = [0, 1, 2].map(() => new Float32Array(N * N));
  const at = (a, x, y) => { const i = Math.floor(x), j = Math.floor(y), u = x - i, v = y - j, g = (p, q) => a[((q + n) % n) * n + ((p + n) % n)]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  for (let j = 0; j < m; j++) for (let i = 0; i < m; i++) {
    const x = i / m * n, y = j / m * n, gx = at(sx, x, y) / s, gy = at(sy, x, y) / s;
    for (let c = 0; c < 3; c++) { const d = 10.5 + c * 0.45; const px = (x - gx * d + n * 4) * (N / n), py = (y - gy * d + n * 4) * (N / n); const a = Math.floor(px), b = Math.floor(py), u = px - a, v = py - b;
      for (const [p, q, w] of [[a, b, (1 - u) * (1 - v)], [a + 1, b, u * (1 - v)], [a, b + 1, (1 - u) * v], [a + 1, b + 1, u * v]]) acc[c][(q % N) * N + (p % N)] += w; }
  }
  const mean = (m * m) / (N * N);
  await save('caustics', N, 3, (i) => acc.map((a) => (a[i] / mean / 8) ** 0.5), { quality: 88 }); // decode: v*v*8
}
if (want('foam')) { // Foam: bubble walls at three scales. R = open lace, G = tight bubbles, B = soft patches.
  const n = 1024;
  const cells = (g, seed) => { const r = rng(seed); return Float32Array.from({ length: g * g * 2 }, () => r()); };
  const wall = (x, y, g, c) => { const i = Math.floor(x), j = Math.floor(y); let a = 9, b = 9, ax = 0, ay = 0, bx = 0, by = 0; for (let q = -2; q <= 2; q++) for (let p = -2; p <= 2; p++) { const k = (((j + q) % g + g) % g * g + ((i + p) % g + g) % g) * 2, dx = i + p + c[k] - x, dy = j + q + c[k + 1] - y, d = dx * dx + dy * dy; if (d < a) { b = a; bx = ax; by = ay; a = d; ax = dx; ay = dy; } else if (d < b) { b = d; bx = dx; by = dy; } } const ex = bx - ax, ey = by - ay, l = Math.hypot(ex, ey) || 1; return ((ax + bx) * ex + (ay + by) * ey) / (2 * l); };
  const c1 = cells(9, 1), c2 = cells(22, 2), c3 = cells(56, 3), [w1] = sea(256, 5, 1, 9, 2, 0), [w2] = sea(256, 6, 1, 9, 2, 0), [w3] = sea(256, 8, 1, 14, 1.8, 0);
  const a1 = 0.013 / rms(w1), a2 = 0.013 / rms(w2), a3 = 0.22 / rms(w3), t = (w, x, y) => { const i = Math.floor(x * 256), j = Math.floor(y * 256), u = x * 256 - i, v = y * 256 - j, g = (p, q) => w[((q % 256) * 256) + (p % 256)]; return (g(i, j) * (1 - u) + g(i + 1, j) * u) * (1 - v) + (g(i, j + 1) * (1 - u) + g(i + 1, j + 1) * u) * v; };
  const line = (d, w) => Math.max(0, 1 - d / w) ** 1.6;
  await save('foam', n, 3, (k) => { const x = (k % n) / n, y = Math.floor(k / n) / n, X = x + t(w1, x, y) * a1, Y = y + t(w2, x, y) * a2, p = 0.5 + t(w3, x, y) * a3;
    const l1 = line(wall(X * 9, Y * 9, 9, c1), 0.10 + 0.22 * p), l2 = line(wall(X * 22, Y * 22, 22, c2), 0.12 + 0.24 * p), l3 = line(wall(X * 56, Y * 56, 56, c3), 0.34);
    return [Math.min(1, l1 + l2 * 0.6 * p + l3 * 0.16 * l1), Math.min(1, l2 * 0.75 + l3 * 0.6), p]; }, { quality: 90 });
}
console.log('water maps done');
