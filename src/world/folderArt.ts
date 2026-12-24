import * as THREE from 'three';
import { seeded } from '../core/random';

/** What a folder is about. It decides the pattern stamped on the cloth and the papers inside. */
export type Subject = 'tides' | 'notes' | 'charts';
type Ctx = CanvasRenderingContext2D;
const TAU = Math.PI * 2;

export const canvas = (w: number, h: number): [HTMLCanvasElement, Ctx] => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')!]; };
export function texture(c: HTMLCanvasElement, colour: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c); t.colorSpace = colour ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 8; return t;
}

/** Book cloth: single threads across and down, each its own thickness and shade, as fine as the picture allows. */
function weave(w: number, h: number, seed: number): Float32Array {
  const r = seeded(seed), out = new Float32Array(w * h), warp = Float32Array.from({ length: w }, () => r() - 0.5), weft = Float32Array.from({ length: h }, () => r() - 0.5);
  const slow = (a: Float32Array) => a.map((_, i) => { let v = 0; for (let k = -6; k <= 6; k++) v += a[(i + k + a.length) % a.length]!; return v / 5; }), sx = slow(warp), sy = slow(weft);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const over = ((x >> 1) + (y >> 1)) & 1, tx = (x >> 1) % w, ty = (y >> 1) % h;
    out[y * w + x] = (over ? warp[tx]! + 0.22 : weft[ty]! - 0.22) * 0.8 + sx[x]! * 0.26 + sy[y]! * 0.30 + (r() - 0.5) * 0.3;
  }
  return out;
}

/** The motif, in units where the cover is 1 wide and y runs up from its foot. It grows from the right; the name sits lower left. */
function motif(c: Ctx, what: Subject): void {
  c.lineCap = c.lineJoin = 'round';
  const line = (pts: [number, number][]) => { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); c.stroke(); };
  if (what === 'tides') {
    // A low moon, and the swell it raises. Kept towards the middle: the next folder stands over the right side.
    c.beginPath(); c.arc(0.555, 0.338, 0.050, 0, TAU); c.fill();
    for (let i = 0; i < 8; i++) {
      const y0 = 0.262 - i * 0.032, from = 0.445 + 0.010 * i + 0.045 * Math.sin(i * 2.1), pts: [number, number][] = [];
      for (let k = 0; k <= 60; k++) { const u = k / 60, x = from + (1.02 - from) * u, swell = Math.min(1, u * 3); pts.push([x, y0 + swell * (0.020 * Math.sin(x * 15 - i * 0.75) + 0.006 * Math.sin(x * 31 + i))]); }
      line(pts);
    }
  } else if (what === 'notes') {
    // One fern frond, leaning in from the lower right corner.
    const at = (t: number): [number, number] => [0.90 - 0.10 * t - 0.17 * t * t, 0.025 + 0.37 * t - 0.02 * t * t];
    line(Array.from({ length: 24 }, (_, k) => at(k / 23)));
    for (let i = 1; i < 17; i++) {
      const t = i / 17, [x, y] = at(t), len = 0.105 * Math.sin(Math.PI * Math.min(1, 0.22 + t * 0.80)) + 0.008;
      for (const side of [-1, 1]) {
        const a = Math.PI * (0.57 + 0.19 * t) + side * 0.98, ex = x + Math.cos(a) * len, ey = y + Math.sin(a) * len, nx = -Math.sin(a) * len * 0.17, ny = Math.cos(a) * len * 0.17;
        c.beginPath(); c.moveTo(x, y); c.quadraticCurveTo((x + ex) / 2 + nx, (y + ey) / 2 + ny, ex, ey); c.quadraticCurveTo((x + ex) / 2 - nx, (y + ey) / 2 - ny, x, y); c.fill();
      }
    }
  } else {
    // Depth lines round an island.
    for (let i = 0; i < 8; i++) {
      const R = 0.030 + i * 0.026, pts: [number, number][] = [];
      for (let k = 0; k <= 90; k++) { const a = (k / 90) * TAU, q = R * (1 + 0.20 * Math.sin(a * 2 + 0.7) + 0.10 * Math.sin(a * 3 - i * 0.22) + 0.05 * Math.sin(a * 5 + i * 0.4)); pts.push([0.79 + Math.cos(a) * q * 1.12, 0.225 + Math.sin(a) * q * 0.86]); }
      if (i) line(pts); else { c.beginPath(); pts.forEach(([x, y]) => c.lineTo(x, y)); c.fill(); }
    }
  }
}

/** Cloth and foil for one folder: its colour, and height, roughness and metal in one picture. `ratio` = height over width. */
export function cover(what: Subject, colour: number, foil: string, ratio: number, seed: number): { map: THREE.Texture; relief: THREE.Texture } {
  const w = 1024, h = Math.round(w * ratio), [cc, c] = canvas(w, h), [rc, r] = canvas(w, h), t = weave(w, h, seed), a = c.createImageData(w, h), b = r.createImageData(w, h);
  const k = new THREE.Color(colour).convertLinearToSRGB(), base = [k.r * 255, k.g * 255, k.b * 255];
  for (let i = 0; i < w * h; i++) {
    const v = t[i]!, m = 1 + v * 0.17;
    for (let j = 0; j < 3; j++) a.data[i * 4 + j] = base[j]! * m; a.data[i * 4 + 3] = 255;
    b.data[i * 4] = 140 + v * 90; b.data[i * 4 + 1] = 206 + v * 22; b.data[i * 4 + 2] = 0; b.data[i * 4 + 3] = 255;
  }
  c.putImageData(a, 0, 0); r.putImageData(b, 0, 0);
  // Pressed into the cloth: a soft shoulder first, then the foil at the bottom of it.
  for (const [ctx, ink, soft] of [[c, foil, 'rgba(0,0,0,.20)'], [r, 'rgb(70,96,70)', 'rgba(105,206,0,.6)']] as const) for (const pass of [soft, ink]) {
    ctx.save(); ctx.translate(0, h); ctx.scale(w, -w); ctx.strokeStyle = ctx.fillStyle = pass; ctx.lineWidth = pass === ink ? 0.0062 : 0.0105; motif(ctx, what); ctx.restore();
  }
  return { map: texture(cc, true), relief: texture(rc, false) };
}

/** A sheet of paper with something on it. Only its upper part shows until the folder is opened. */
export function sheet(what: Subject | 'blank', w: number, h: number): THREE.Texture {
  const W = 640, H = Math.round((W * h) / w), [el, c] = canvas(W, H), r = seeded(what.length * 31 + 7);
  c.fillStyle = what === 'charts' ? '#d9e3dc' : what === 'blank' ? '#d8cdb6' : '#efe8d8'; c.fillRect(0, 0, W, H);
  c.lineCap = c.lineJoin = 'round';
  if (what === 'tides') {
    c.strokeStyle = 'rgba(47,86,86,.22)'; c.lineWidth = 1.5; for (let x = 32; x < W; x += 36) { c.beginPath(); c.moveTo(x, 24); c.lineTo(x, H - 20); c.stroke(); } for (let y = 24; y < H; y += 36) { c.beginPath(); c.moveTo(32, y); c.lineTo(W - 28, y); c.stroke(); }
    for (const [ink, wide, amp, ph] of [['#1f6f70', 6, 34, 0], ['#c98a4b', 4, 20, 1.3]] as const) for (const y0 of [70, 210, 350]) { c.strokeStyle = ink; c.lineWidth = wide; c.beginPath(); for (let x = 32; x <= W - 28; x += 4) c.lineTo(x, y0 - amp * Math.sin(x * 0.022 + ph + y0) * (0.75 + 0.25 * Math.sin(x * 0.006))); c.stroke(); }
  } else if (what === 'notes') {
    c.strokeStyle = 'rgba(60,80,90,.20)'; c.lineWidth = 1.5; for (let y = 58; y < H; y += 30) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.strokeStyle = 'rgba(52,62,72,.62)'; c.lineWidth = 2.1; // handwriting, too small to read
    for (let y = 52; y < H - 20; y += 30) { let x = 40; const end = W * (0.45 + 0.45 * r()); while (x < end) { const word = 22 + r() * 50; c.beginPath(); c.moveTo(x, y); for (let q = 0; q < word;) { const tall = r() < 0.22 ? 17 : r() < 0.1 ? -7 : 7.5; c.bezierCurveTo(x + q + 5, y - 1, x + q + 7, y - tall, x + q + 3.5, y - tall); c.bezierCurveTo(x + q + 1, y - tall, x + q + 3, y, x + q + 7, y); q += 7; } c.stroke(); x += word + 13; } }
  } else if (what === 'charts') {
    const land = (R: number) => { c.beginPath(); for (let k = 0; k <= 80; k++) { const a = (k / 80) * TAU, q = R * (1 + 0.24 * Math.sin(a * 2 + 1) + 0.12 * Math.sin(a * 5) + 0.05 * Math.sin(a * 9 + 2)); c.lineTo(W * 0.34 + Math.cos(a) * q * 1.7, H * 0.27 + Math.sin(a) * q); } c.closePath(); };
    for (let i = 6; i > 0; i--) { land(38 + i * 26); c.fillStyle = `rgba(62,132,138,${0.10})`; c.fill(); c.strokeStyle = 'rgba(38,92,102,.45)'; c.lineWidth = 2; c.stroke(); }
    land(40); c.fillStyle = '#dcc79c'; c.fill(); c.strokeStyle = '#6f6247'; c.lineWidth = 3; c.stroke();
    c.strokeStyle = 'rgba(38,70,80,.28)'; c.lineWidth = 1.5; for (let i = 0; i < 16; i++) { const a = (i / 16) * TAU; c.beginPath(); c.moveTo(W * 0.80, H * 0.24); c.lineTo(W * 0.80 + Math.cos(a) * W, H * 0.24 + Math.sin(a) * W); c.stroke(); }
    c.setTransform(1, 0, 0, 1, W * 0.80, H * 0.24); for (let i = 0; i < 8; i++) { c.rotate(TAU / 8); c.fillStyle = i % 2 ? '#27474f' : '#b4583c'; const L = i % 2 ? 58 : 36; c.beginPath(); c.moveTo(0, -L); c.lineTo(8, 0); c.lineTo(-8, 0); c.fill(); } c.setTransform(1, 0, 0, 1, 0, 0);
  }
  return texture(el, true);
}

/** A photograph printed with a white border. The picture is drawn in once it has loaded. */
export function print(url: string): { map: THREE.CanvasTexture; ready: Promise<void> } {
  const [el, c] = canvas(512, 400), map = texture(el, true) as THREE.CanvasTexture; c.fillStyle = '#f3efe5'; c.fillRect(0, 0, 512, 400); c.fillStyle = '#6d8f92'; c.fillRect(22, 22, 468, 330);
  const img = new Image(); img.src = url;
  return { map, ready: img.decode().then(() => { const s = Math.max(468 / img.width, 330 / img.height), w = 468 / s, h = 330 / s; c.drawImage(img, (img.width - w) / 2, (img.height - h) / 2, w, h, 22, 22, 468, 330); map.needsUpdate = true; }, () => { /* a plain print is fine */ }) };
}

/** A pressed fern, flat but not quite: one frond with its leaflets. Stands on its stalk, `size` high. */
export function pressedFern(size: number): THREE.BufferGeometry {
  const pos: number[] = [], idx: number[] = [], bend = (t: number): [number, number] => [0.16 * t * t * size, t * size];
  const leaf = (x: number, y: number, a: number, len: number, wide: number, z: number) => {
    const n = pos.length / 3, d = [Math.cos(a), Math.sin(a)] as const;
    for (const [u, v] of [[0, 0], [0.3, 1], [0.62, 0.72], [1, 0], [0.62, -0.72], [0.3, -1]] as const) pos.push(x + d[0] * u * len - d[1] * v * wide, y + d[1] * u * len + d[0] * v * wide, z + 0.012 * u * u * (v + 0.4) * (len / 0.1));
    idx.push(n, n + 1, n + 5, n + 1, n + 2, n + 4, n + 1, n + 4, n + 5, n + 2, n + 3, n + 4);
  };
  for (let i = 0; i < 12; i++) { const [x0, y0] = bend(i / 12), [x1, y1] = bend((i + 1) / 12), n = pos.length / 3, w = 0.0035 * (1 - i / 14); pos.push(x0 - w, y0, 0.001, x0 + w, y0, 0.001, x1 + w, y1, 0.001, x1 - w, y1, 0.001); idx.push(n, n + 1, n + 2, n, n + 2, n + 3); }
  for (let i = 0; i < 17; i++) { const t = 0.30 + (i / 17) * 0.70, [x, y] = bend(t), len = size * 0.215 * Math.sin(Math.PI * Math.min(1, 0.30 + (i / 17) * 0.72)) + 0.006, lean = 0.28 * t; for (const s of [-1, 1]) leaf(x, y, Math.PI / 2 - lean - s * (1.12 - 0.35 * t), len, len * 0.105, 0); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals(); return g;
}
