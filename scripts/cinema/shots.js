// The film, shot by shot. `sim` is where the scene stands (seconds since the latch was let go), `secs` how long the shot lasts on
// screen, so sim much shorter than secs is slow motion. Keys run from k = 0 to 1. `on` is the point in focus, `open` the lens opening in metres,
// `shutter` the share of each frame the shutter stays open (all of it when left out).
// With a `hand`, sim counts on the hand's own clock, which starts in a calm scene, or `after` seconds of flood.
// `words` lie over the picture: [from, to, lines, x, y of the first baseline, size], seconds and shares of the frame; *word* is set in mint.
// `quake` knocks the camera about, on the same clock as the scene.
const out = (k) => 1 - (1 - k) ** 2, io = (k) => k * k * (3 - 2 * k), slowOut = (k) => (k < 0.12 ? (k * k) / 0.24 : k - 0.06) / 0.94, line = (k) => k;
const go = (a, b, t) => io(Math.min(1, Math.max(0, (t - a) / (b - a))));
// A hand on the window, as in the 404 film: it comes in, takes the bar, carries the window in a wide arc, shakes it at 2.6 a second, harder and
// harder, and stops dead. Then nobody holds it, and it starts to jump by itself: two knocks, a fit, and a lunge at the pointer, which runs.
// x, y and roll are how the window is held, away from its place; cx and cy how far the pointer is from the bar. `loose`: the pointer is not on the window.
export const BEAT = { shake: [2.5, 5.9], knocks: [7.55, 8.2], fit: [8.75, 10.05], lunge: 10.15, swing: [1.5, 3.7] };
const rattle = (t, [a, b], from, to, tilt, hz = 2.6) => { const q = t - a, k = Math.min(1, q / 0.15) * Math.min(1, Math.max(0, (b - t) / 0.12)), size = from + (to - from) * io(Math.min(1, Math.max(0, q / (b - a) / 0.8))), w = 2 * Math.PI * hz * q; return q > 0 && t < b ? [size * Math.sin(w) * k, size * 0.2 * Math.abs(Math.sin(w)) * k, -size * tilt * Math.sin(w - 0.5) * k] : [0, 0, 0]; };
const knock = (t, a, size, side) => { const q = t - a; return q > 0 && q < 0.9 ? [side * size * 0.35 * Math.sin(Math.min(1, q / 0.3) * Math.PI), q < 0.26 ? size * Math.sin((q / 0.26) * Math.PI) : 0, side * size * 0.32 * Math.exp(-q * 6) * Math.sin(q * 24)] : [0, 0, 0]; };
const STOP = BEAT.shake[1], add = (...v) => [0, 1, 2].map((i) => v.reduce((s, x) => s + x[i], 0));
const shaken = (t) => {
  const r = add(rattle(t, BEAT.shake, 0.55, 0.92, 0.13), knock(t, BEAT.knocks[0], 0.4, 1), knock(t, BEAT.knocks[1], 0.6, -1), rattle(t, BEAT.fit, 0.16, 0.36, 0.42, 4.4)), off = go(STOP + 0.45, STOP + 1.2, t), flee = 1 - (1 - Math.min(1, Math.max(0, (t - BEAT.knocks[0] - 0.05) / 0.5))) ** 3, leap = go(BEAT.lunge, BEAT.lunge + 0.28, t), run = Math.max(0, t - BEAT.lunge - 0.08) ** 2 * 9;
  return { down: t > 0.8, held: t > 0.8 && t < STOP + 0.4, loose: t > STOP + 0.4, x: -1.1 * go(0.85, 1.5, t) + 2.2 * go(1.4, 2.1, t) - 1.1 * go(2.0, 2.55, t) + 1.15 * leap + r[0], y: 0.2 * go(0.85, 1.5, t) - 0.08 * go(1.5, 2.5, t) - 0.12 * go(STOP, STOP + 0.4, t) + 0.12 * leap + r[1], roll: 0.07 * go(0.9, 1.4, t) - 0.15 * go(1.4, 2.0, t) + 0.08 * go(2.05, 2.55, t) - 0.17 * leap + r[2], cx: 3.5 * (1 - go(-0.1, 0.72, t)) + 1.5 * off + 1.35 * flee + run, cy: -1.9 * (1 - go(-0.1, 0.72, t)) ** 1.4 - 1.3 * off - 0.35 * flee + 0.35 * run };
};
const swung = (t) => { const r = rattle(t, BEAT.swing, 0.5, 0.8, 0.075); return { down: t > 0, held: t > 0, x: -1.05 * go(0, 0.75, t) + 2.0 * go(0.65, 1.4, t) - 0.95 * go(1.3, 1.75, t) + r[0], y: r[1], roll: 0.035 * go(0.05, 0.6, t) - 0.075 * go(0.65, 1.3, t) + 0.04 * go(1.35, 1.75, t) + r[2], cx: 0, cy: 0 }; };
const thud = (list) => (t) => list.reduce(([x, y, r], [a, v]) => { const q = t - a, k = q > 0 ? v * Math.exp(-q * 7) : 0; return [x + 0.4 * k * Math.sin(q * 47), y + k * Math.sin(q * 58), r + 0.25 * k * Math.sin(q * 39)]; }, [0, 0, 0]);
export const SHOTS = [
  { id: '1-paradise', sim: [-7.4, -1.6], secs: 5.8, n: 10, ease: (k) => { const q = Math.min(1, k / 0.9); return io(q) * 0.7 + q * q * q * (q * (6 * q - 15) + 10) * 0.3; }, log: true, words: [[-1.2, 2.3, ['What if your screen', 'came to life?'], 0.5, 0.45, 0.086], [4.0, 5.6, ['This is a *web *page.'], 0.5, 0.945, 0.05]],
    keys: [{ eye: [0.55, 2.34, 1.25], look: [0.6, 2.32, -9], mm: 28, on: [0, 2, -4], open: 0 }, { eye: [0, 2.0, 9.0], look: [0, 2.3, -9], mm: 30, on: [0, 2, 0], open: 0.012 }] },
  { id: '1b-shake', hand: shaken, sim: [0.05, 4.6], secs: 4.55, shutter: 0.6, n: 20, ease: io, words: [[2.45, 4.1, ['Shake *it.'], 0.5, 0.945, 0.058]],
    keys: [{ eye: [1.2, 1.7, 9.1], look: [0.05, 2.14, 0], mm: 30, on: [0, 2.2, 0.2], open: 0.012 }, { eye: [0.4, 1.5, 8.7], look: [0, 2.12, 0], mm: 30, on: [0, 2.2, 0.2], open: 0.012 }] },
  { id: '1c-slam', hand: shaken, sim: [4.5, 6.6], secs: 3.2, shutter: 0.6, n: 20, ease: line, words: [[0.35, 1.7, ['*Harder.'], 0.5, 0.945, 0.058]],
    keys: [{ eye: [1.15, 0.76, 3.1], look: [2.2, 1.08, 0], mm: 33, on: [2.2, 0.8, 0], open: 0.016 }, { eye: [1.4, 0.72, 2.8], look: [2.35, 0.86, 0], mm: 38, on: [2.2, 0.8, 0], open: 0.016 }] },
  { id: '1d-alive', hand: shaken, sim: [7.1, 10.95], secs: 3.85, shutter: 0.6, n: 20, ease: io, words: [[1.6, 3.1, ['Now it shakes *back.'], 0.5, 0.945, 0.058]], quake: thud([[7.81, 0.06], [8.46, 0.1], [8.95, 0.035], [9.3, 0.04], [9.7, 0.05], [10.38, 0.05]]),
    keys: [{ eye: [-1.7, 0.62, 7.9], look: [0.15, 1.98, 0], mm: 27, on: [0, 2.0, 0.2], open: 0.014 }, { eye: [-1.2, 0.58, 6.9], look: [0.15, 1.98, 0], mm: 27, on: [0, 2.0, 0.2], open: 0.014 }] },
  { id: '2-latch', sim: [0, 0.6], secs: 1.7, n: 24, ease: out,
    keys: [{ eye: [1.90, 0.58, 1.32], look: [1.24, 0.56, 0.18], mm: 58, on: [1.2, 0.49, 0.2], open: 0.011 }, { eye: [1.74, 0.54, 1.20], look: [1.18, 0.54, 0.18], mm: 58, on: [1.14, 0.49, 0.2], open: 0.011 }] },
  { id: '3-crack', sim: [0.44, 0.9], secs: 1.4, n: 40, ease: line,
    keys: [{ eye: [4.22, 0.78, 1.75], look: [3.13, 0.86, 0.1], mm: 60, on: [3.28, 0.86, 0.16], open: 0.015 }, { eye: [4.08, 0.80, 1.45], look: [3.16, 0.92, 0.1], mm: 60, on: [3.28, 0.9, 0.16], open: 0.015 }] },
  { id: '4-breach', sim: [0.88, 2.38], secs: 3.3, words: [[1.35, 2.85, ['Oops.'], 0.05, 0.89, 0.072, 'left']], n: 14, ease: out,
    keys: [{ eye: [2.75, 0.14, 2.15], look: [2.35, 0.50, 0], mm: 27, on: [2.3, 0.5, 0.2], open: 0.022 }, { eye: [2.45, 0.13, 3.05], look: [2.25, 0.62, 0], mm: 27, on: [2.3, 0.4, 0.5], open: 0.022 }] },
  { id: '5-front', sim: [2.4, 4.7], secs: 3.0, n: 24, ease: line,
    keys: [{ eye: [5.55, 0.17, 2.25], look: [2.7, 0.46, 0.2], mm: 40, on: [4.45, 0.3, 0.75], open: 0.022 }, { eye: [5.25, 0.15, 2.5], look: [2.5, 0.46, 0.2], mm: 40, on: [2.9, 0.3, 0.6], open: 0.022 }] },
  { id: '6-roots', noShoal: true, sim: [5.7, 9.7], secs: 3.2, words: [[0.4, 2.0, ['Everything gets *out.'], 0.5, 0.9, 0.058]], shutter: 0.45, n: 24, ease: line,
    keys: [{ eye: [-3.75, 0.86, 1.95], look: [-2.55, 1.0, 0.1], mm: 42, on: [-2.45, 0.9, 0.22], open: 0.018 }, { eye: [-2.75, 0.84, 1.75], look: [-1.75, 0.84, 0.1], mm: 42, on: [-1.9, 0.8, 0.25], open: 0.018 }] },
  { id: '7-leaves', sim: [9.2, 11.4], secs: 2.2, n: 30, ease: line,
    keys: [{ eye: [-3.15, 1.72, 2.1], look: [-3.2, 1.86, 0.1], mm: 56, on: [-3.45, 1.9, 0.25], open: 0.014 }, { eye: [-3.35, 1.92, 1.9], look: [-3.24, 2.0, 0.1], mm: 56, on: [-3.45, 2, 0.25], open: 0.014 }] },
  { id: '8-fish', sim: [12.02, 13.16], secs: 2.8, words: [[0.55, 2.0, ['Even *the *fish.'], 0.735, 0.2, 0.05]], shutter: 0.4, n: 24, ease: line,
    keys: [{ eye: [2.75, 0.3, 3.95], look: [3.02, 0.42, 0.95], mm: 47, on: [3, 0.2, 0.93], open: 0.017 }, { eye: [2.8, 0.31, 3.93], look: [3.16, 0.7, 1], mm: 47, on: [3.12, 0.9, 1], open: 0.017 }, { eye: [2.86, 0.32, 3.9], look: [3.36, 0.92, 1.07], mm: 47, on: [3.36, 1.18, 1.08], open: 0.017 }, { eye: [2.92, 0.32, 3.88], look: [3.55, 0.74, 1.14], mm: 47, on: [3.6, 0.85, 1.17], open: 0.017 }, { eye: [2.98, 0.32, 3.86], look: [3.7, 0.4, 1.2], mm: 47, on: [3.79, 0.1, 1.25], open: 0.017 }] },
  { id: '8b-swing', hand: swung, after: 14.5, sim: [0.1, 4.9], secs: 4.8, shutter: 0.6, n: 14, ease: line, words: [[0.5, 1.9, ['Shake it *again.'], 0.5, 0.945, 0.058]],
    keys: [{ eye: [1.9, 0.6, 7.2], look: [0.45, 2.02, 0], mm: 25, on: [1.6, 1, 0.3], open: 0.016 }, { eye: [1.4, 0.65, 7.4], look: [0.35, 2.02, 0], mm: 25, on: [1.6, 1, 0.3], open: 0.016 }] },
  { id: '9-title', sim: [14.2, 21.8], secs: 7.6, n: 10, ease: (k) => { const q = Math.min(1, k / 0.8); return 1 - (1 - q) ** 2.3; }, words: [[3.0, 7.3, ['Escape', 'the *Screen.'], 0.062, 0.475, 0.054, 'left', 'Filmed inside a web browser']], black: [6.6, 7.4],
    keys: [{ eye: [1.6, 0.75, 5.2], look: [1.0, 1.45, 0], mm: 30, on: [2, 1, 0], open: 0.02 }, { eye: [-0.8, 1.9, 8.6], look: [-1.2, 1.95, 0], mm: 31, on: [0, 1.8, 0], open: 0.015 }, { eye: [-1.95, 2.6, 11.4], look: [-2.15, 2.08, 0], mm: 32, on: [0, 1.8, 0], open: 0.012 }] },
];
export const LENGTH = SHOTS.reduce((s, x) => s + x.secs, 0);

const spline = (a, b, c, d, t) => 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3);
/** Where the camera is at k (0..1 of the shot). */
export function at(shot, k) {
  const e = Math.min(1, Math.max(0, shot.ease(k))), K = shot.keys, n = K.length - 1, i = Math.min(n - 1, Math.floor(e * n)), t = e * n - i, get = (j) => K[Math.max(0, Math.min(n, j))];
  const mix = (f) => (n === 1 ? f(K[0]) + (f(K[1]) - f(K[0])) * t : spline(f(get(i - 1)), f(get(i)), f(get(i + 1)), f(get(i + 2)), t)), v3 = (name) => [0, 1, 2].map((q) => mix((x) => x[name][q]));
  const eye = v3('eye'), look = v3('look'), on = v3('on');
  if (shot.log) { const a = K[0].eye[2], b = K[1].eye[2], z = a * (b / a) ** e, r = (z - a) / (b - a); for (const q of [0, 1, 2]) eye[q] = K[0].eye[q] + (K[1].eye[q] - K[0].eye[q]) * r; } // an even pull back: each second the same share farther
  const d = look.map((v, q) => v - eye[q]), len = Math.hypot(...d), focus = Math.max(0.2, on.reduce((s, v, q) => s + ((v - eye[q]) * d[q]) / len, 0));
  const [qx, qy, roll] = shot.quake?.(shot.sim[0] + k * (shot.sim[1] - shot.sim[0])) ?? [0, 0, 0]; for (const p of [eye, look]) { p[0] += qx; p[1] += qy; }
  return { eye, look, focus, roll, mm: mix((x) => x.mm), open: Math.max(0, mix((x) => x.open)) };
}
