import { GLASS_Z, type Layout } from './layout';
import { seeded } from './random';

/**
 * Where the roots go, and how they bend. No drawing here, so tests can check the two things that matter: a root
 * always touches what it lies on, and never passes through it.
 */
export type V3 = [number, number, number];
/** A place on a surface with the way out of it. A zero normal means free air. */
interface Stop { p: V3; n: V3 }
export interface RootSpec {
  name: string;
  /** Radius at the base and at the tip, and full length. */
  r0: number; r1: number; len: number;
  /** When it starts and how long it takes, as shares of the whole growth. */
  at: number; takes: number;
  seed: number;
  /** Springs from another root, this far along it. */
  from?: { root: number; s: number };
  /** Along the frame, in window space. */
  frame: Stop[];
  /** After the frame it drops to the desk and runs through these points: x in window space, z in front of the glass. */
  desk?: [number, number][];
  leaves?: number;
}

const add = (a: V3, b: V3, k = 1): V3 => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
/** How much of the radius stands clear of the surface: a root presses in very slightly. */
export const PRESS = 0.92;
/** Where roots inside the lagoon reach the glass (x). The island plants matching ones; see island.ts. */
export const ROOT_DOORS = [-2.5, -1.55, -0.95] as const;

/** Distance from the ivory frame, in window space. Negative inside it. The sunken corner is left out: no root goes there. */
export function frameDistance(l: Layout, p: V3): number {
  const { w, h, radius, depth } = l.win, o = l.opening;
  const box = (x: number, y: number, hw: number, hh: number, r: number) => { const a = Math.abs(x) - hw + r, b = Math.abs(y) - hh + r; return Math.hypot(Math.max(a, 0), Math.max(b, 0)) + Math.min(Math.max(a, b), 0) - r; };
  const flat = Math.max(box(p[0], p[1], w / 2, h / 2, radius), -box(p[0] - o.x, p[1] - o.y, o.w / 2, o.h / 2, 0.13)), thick = Math.abs(p[2] + depth / 2) - depth / 2, r = 0.028;
  return Math.hypot(Math.max(flat + r, 0), Math.max(thick + r, 0)) + Math.min(Math.max(flat, thick) + r, 0) - r;
}
/** Moves a point out of the frame until it is `r` away. */
function clearFrame(l: Layout, p: V3, r: number): void {
  for (let i = 0; i < 3; i++) {
    const d = frameDistance(l, p); if (d >= r) return;
    const e = 1e-3, g: V3 = [frameDistance(l, [p[0] + e, p[1], p[2]]) - d, frameDistance(l, [p[0], p[1] + e, p[2]]) - d, frameDistance(l, [p[0], p[1], p[2] + e]) - d], k = Math.max(len(g), 1e-6);
    for (let j = 0; j < 3; j++) p[j]! += (g[j]! / k) * (r - d);
  }
}

/** The roots for a layout. Thick ones cross the sill; thinner ones spring from them. */
export function rootSpecs(l: Layout): RootSpec[] {
  const wide = l.kind === 'landscape', { w, h, border: B, radius: R } = l.win, sill = l.opening.y - l.opening.h / 2, x0 = -w / 2, y0 = -h / 2;
  const front = (x: number, v: number): Stop => ({ p: [x, sill - v * (sill - y0), 0], n: [0, 0, 1] });
  const inside = (x: number, up: number): Stop[] => [{ p: [x - 0.05, sill + up, GLASS_Z - 0.16], n: [0, 1, 0] }, { p: [x, sill + up * 0.6, GLASS_Z], n: [0, 1, 0] }];
  const crest = (x: number): Stop => ({ p: [x, sill - 0.008, -0.008], n: [0, 0.71, 0.71] });
  const edge = (x: number): Stop => ({ p: [x, y0 + 0.008, -0.008], n: [0, -0.71, 0.71] });
  // Round the lower left corner on the front face, then up the narrow left side.
  const corner = (deg: number, d: number): Stop => { const a = (deg * Math.PI) / 180, k = R - d; return { p: [x0 + R + Math.cos(a) * k, y0 + R + Math.sin(a) * k, 0], n: [0, 0, 1] }; };
  const side = (up: number, u: number): Stop => ({ p: [x0 + u * B, y0 + up, 0], n: [0, 0, 1] });
  const rim = (up: number): Stop => ({ p: [x0 + 0.008, y0 + up, -0.008], n: [-0.71, 0, 0.71] });
  const flank = (up: number, z: number): Stop => ({ p: [x0, y0 + up, z], n: [-1, 0, 0] });
  const air = (x: number, up: number, z: number): Stop => ({ p: [x0 + x, y0 + up, z], n: [0, 0, 0] });
  const [a, b, c] = wide ? ROOT_DOORS : [ROOT_DOORS[1], ROOT_DOORS[2], NaN];
  const climb = Math.min(2.5, h - 1.1);

  const list: RootSpec[] = [
    // 0. The great one: along the sill, over the edge, across the desk towards the water.
    { name: 'great', r0: 0.056, r1: 0.013, len: wide ? 4.5 : 3.6, at: 0, takes: 0.95, seed: 11,
      frame: [...inside(b, 0.01), crest(b + 0.05), front(b + 0.16, 0.34), front(b + 0.36, 0.62), front(b + 0.56, 0.5), front(b + 0.74, 0.86), edge(b + 0.82)],
      desk: wide ? [[b + 1.20, 0.46], [b + 1.46, 0.60], [b + 1.70, 0.58], [b + 1.98, 0.80], [b + 2.40, 0.96], [b + 2.8, 0.90], [b + 3.3, 1.1]] : [[b + 1.12, 0.46], [b + 1.30, 0.72], [b + 1.22, 1.0], [b + 1.50, 1.26], [b + 1.9, 1.34]] },
    // 1. The climber: left along the sill, round the corner, up the side.
    { name: 'climber', r0: 0.046, r1: 0.011, len: wide ? climb + 1.25 : climb + 0.8, at: 0.05, takes: 0.95, seed: 12, leaves: wide ? 7 : 6,
      frame: [...inside(a, 0.0), crest(a - 0.05), front(a - 0.16, 0.45), ...(wide ? [front(a - 0.34, 0.60), front(a - 0.50, 0.42)] : []), corner(255, 0.07), corner(225, 0.055), corner(195, 0.07), side(0.52, 0.62), side(0.74, 0.40), side(0.96, 0.58), rim(1.22), flank(1.46, -0.09), rim(1.72), side(1.94, 0.42), side(2.16, 0.6), rim(2.42), flank(2.66, -0.1), flank(3.0, -0.12)] },
    // 2. Over the edge below the climber and out to the left.
    { name: 'left', r0: 0.036, r1: 0.010, len: wide ? 3.0 : 2.3, at: 0.17, takes: 0.72, seed: 13, from: { root: 1, s: 0.27 },
      frame: [front(a - 0.10, 0.72), edge(a - 0.05)],
      desk: wide ? [[a + 0.34, 0.44], [a + 0.36, 0.70], [a + 0.12, 0.92], [a + 0.10, 1.22], [a - 0.22, 1.46], [a - 0.3, 1.8]] : [[a + 0.26, 0.42], [a + 0.18, 0.68], [a + 0.30, 0.94], [a + 0.12, 1.2]] },
    // 3. A fork of the great one, turning back on the desk.
    { name: 'fork', r0: 0.034, r1: 0.009, len: wide ? 2.9 : 2.2, at: 0.26, takes: 0.66, seed: 14, from: { root: 0, s: 0.52 },
      frame: [front(b + 0.40, 0.88), edge(b + 0.44)],
      desk: wide ? [[b + 0.10, 0.44], [b - 0.10, 0.62], [b - 0.14, 0.90], [b - 0.42, 1.06], [b - 0.70, 1.34], [b - 1.0, 1.4]] : [[b + 0.14, 0.42], [b - 0.02, 0.66], [b + 0.04, 0.92], [b - 0.24, 1.12]] },
    // 4, 5. Fine ones that part from their parents on the desk.
    { name: 'fine a', r0: 0.020, r1: 0.006, len: 1.05, at: 0.52, takes: 0.46, seed: 15, from: { root: 0, s: wide ? 2.5 : 2.3 }, frame: [], desk: wide ? [[b + 1.62, 0.86], [b + 1.56, 1.12], [b + 1.76, 1.36], [b + 1.70, 1.6]] : [[b + 1.44, 0.80], [b + 1.70, 0.90], [b + 1.94, 0.80]] },
    { name: 'fine b', r0: 0.018, r1: 0.005, len: 0.95, at: 0.50, takes: 0.44, seed: 16, from: { root: 3, s: 1.62 }, frame: [], desk: [[b + 0.06, 0.92], [b + 0.24, 1.10], [b + 0.22, 1.36]] },
    // 6, 7. Creepers that twine round the climber and stray into the air.
    { name: 'creeper a', r0: 0.013, r1: 0.005, len: wide ? climb + 0.85 : climb + 0.5, at: 0.16, takes: 0.84, seed: 17, leaves: 9, from: { root: 1, s: wide ? 0.62 : 0.42 },
      frame: [corner(236, 0.02), corner(204, 0.10), side(0.44, 0.24), side(0.66, 0.76), rim(0.90), flank(1.10, -0.06), air(-0.15, 1.34, -0.04), air(-0.17, 1.56, 0.0), flank(1.80, -0.06), rim(2.0), side(2.24, 0.66), rim(2.5), air(-0.10, 2.78, 0.0), flank(3.05, -0.05)] },
    { name: 'creeper b', r0: 0.010, r1: 0.004, len: wide ? 1.75 : 1.5, at: 0.30, takes: 0.62, seed: 18, leaves: 5, from: { root: 1, s: wide ? 1.12 : 0.92 },
      frame: [rim(0.52), air(-0.12, 0.64, 0.02), air(-0.24, 0.90, 0.03), air(-0.20, 1.20, 0.02), flank(1.42, -0.10), rim(1.64), side(1.84, 0.7), side(2.05, 0.3), rim(2.2)] },
    // 8, 9. Hair roots hanging from the edge.
    { name: 'hair a', r0: 0.009, r1: 0.003, len: 0.42, at: 0.42, takes: 0.4, seed: 19, from: { root: 0, s: 0.80 }, frame: [front(b + 0.62, 0.8), edge(b + 0.63)], desk: [[b + 0.60, 0.16], [b + 0.5, 0.3]] },
    { name: 'hair b', r0: 0.008, r1: 0.003, len: 0.34, at: 0.46, takes: 0.4, seed: 20, from: { root: 1, s: 0.42 }, frame: [front(a - 0.26, 0.8), edge(a - 0.27)], desk: [[a - 0.24, 0.14], [a - 0.34, 0.3]] },
  ];
  // Companions: thinner, twining along the big ones, so no root hangs as a lone pole.
  list.push(
    { name: 'twin great', r0: 0.024, r1: 0.007, len: wide ? 2.7 : 2.2, at: 0.10, takes: 0.8, seed: 22, from: { root: 0, s: 0.22 },
      frame: [front(b + 0.20, 0.72), front(b + 0.40, 0.22), front(b + 0.58, 0.80), edge(b + 0.68)], desk: wide ? [[b + 1.02, 0.30], [b + 1.30, 0.36], [b + 1.62, 0.28], [b + 1.96, 0.42]] : [[b + 0.86, 0.3], [b + 0.96, 0.60], [b + 0.86, 0.88], [b + 1.0, 1.2]] },
    { name: 'twin left', r0: 0.021, r1: 0.006, len: wide ? 2.1 : 1.7, at: 0.24, takes: 0.7, seed: 23, from: { root: 1, s: 0.20 },
      frame: [front(a + 0.02, 0.6), edge(a + 0.05)], desk: wide ? [[a + 0.22, 0.34], [a + 0.52, 0.52], [a + 0.60, 0.80], [a + 0.92, 0.96]] : [[a + 0.16, 0.30], [a + 0.36, 0.52], [a + 0.5, 0.82]] },
    { name: 'twin fork', r0: 0.016, r1: 0.005, len: 1.5, at: 0.34, takes: 0.6, seed: 24, from: { root: 3, s: 0.10 },
      frame: [front(b + 0.36, 0.9), edge(b + 0.34)], desk: [[b + 0.20, 0.26], [b + 0.24, 0.50], [b + 0.08, 0.72]] },
  );
  // An aerial root that lets itself down towards the water and stops short of it.
  if (wide) list.push({ name: 'third', r0: 0.034, r1: 0.007, len: 1.22, at: 0.20, takes: 0.7, seed: 21,
    frame: [...inside(c, 0.0), crest(c + 0.04), front(c + 0.12, 0.5), edge(c + 0.17)], desk: [[c + 0.42, 0.40], [c + 0.80, 0.34], [c + 1.22, 0.42]] });
  // Under a window hung high they hang in the air instead of lying on the desk, so they grow longer: a curtain, uneven at the hem.
  if (l.raise) for (const s of list) if (s.desk) s.len += Math.max(0, l.raise) * ({ great: 0.62, fork: 0.40, left: 0.52, third: 0.30, 'twin great': 0.50, 'twin left': 0.66, 'twin fork': 0.34, 'hair a': 0.34, 'hair b': 0.24 }[s.name] ?? 0.15);
  if (l.raise) for (const s of list) s.leaves ??= { left: 7, great: 6, 'twin great': 5, 'twin left': 5 }[s.name];
  return list;
}

/** One root as a row of evenly spaced points. */
export class Strand {
  readonly n: number; readonly gap: number;
  /** World positions now and one step ago, and speeds. */
  readonly pos: V3[]; readonly was: V3[]; private readonly vel: V3[];
  /** Where each point wants to be, and the way out of the surface it lies on. Window space. */
  readonly goal: V3[]; readonly out: V3[]; readonly rad: number[];
  /** Points up to here are held by the frame. */
  held = 0;
  private readonly onDesk: boolean[];
  /** Where each point is headed this step, in the world. */
  private readonly want: V3[];
  constructor(readonly spec: RootSpec) {
    this.n = Math.max(8, Math.round(spec.len / clamp(spec.r0 * 1.4, 0.015, 0.07)) + 1); // thin ones need closer points to follow an edge
    this.gap = spec.len / (this.n - 1);
    const z = (): V3[] => Array.from({ length: this.n }, () => [0, 0, 0]);
    this.pos = z(); this.was = z(); this.vel = z(); this.goal = z(); this.out = z(); this.want = z(); this.onDesk = new Array(this.n).fill(false);
    this.rad = Array.from({ length: this.n }, (_, i) => radiusAt(spec, i * this.gap));
  }

  /** Lays the wished-for path for a desk this far below the window's centre. */
  route(l: Layout, desk: number, start: V3 | null): void {
    const s = this.spec, r = seeded(s.seed * 31), stops: Stop[] = [];
    if (start) stops.push({ p: start, n: [0, 0, 0] });
    stops.push(...s.frame);
    let hung = Infinity;
    if (s.desk) {
      const first = s.desk[0]!, from = stops[stops.length - 1]!, drop = from.p[1] - desk;
      hung = stops.length - 1;
      if (s.frame.length) { // free fall between the frame's edge and the desk: out a little, down, and splay
        const dx = first[0] - from.p[0], j = (r() - 0.5) * 0.34 * Math.min(0.8, drop), h = (r() - 0.5) * 0.2 * Math.min(0.8, drop);
        // Falls steeply at first and meets the desk at a slant, with a lazy S on the way: weight, not a pole.
        if (l.raise) { // a long way down: each finds its own way, in slow bends that widen towards the tip
          const a = r() * 6.28, b = r() * 6.28, c = r() * 6.28, lean = (r() - 0.5) * 0.9;
          for (let y = 0.16; y < drop - 0.2; y += 0.24) { const g = Math.min(1, y / 1.1); stops.push({ p: [from.p[0] + lean * (y / 3) ** 1.3 + g * (0.15 * Math.sin(y * 2.3 + a) + 0.055 * Math.sin(y * 5.9 + b)) - g * 0.15 * Math.sin(a), from.p[1] - y, 0.05 + g * (0.10 + 0.10 * Math.sin(y * 2.9 + c)) + 0.05 * y], n: [0, 0, 0] }); }
        } else for (const t of [0.2, 0.45, 0.72]) stops.push({ p: [from.p[0] + dx * t ** 1.7 + j * Math.sin(t * 5.2), from.p[1] - drop * (1 - (1 - t) ** 1.9), first[1] * t ** 1.5 + 0.03 + h * Math.sin(t * 3.1) ** 2], n: [0, 0, 0] });
      }
      for (const [x, z] of s.desk) stops.push({ p: [x, desk, z], n: [0, 1, 0] });
      const e = s.desk[s.desk.length - 1]!, d = s.desk[s.desk.length - 2] ?? [from.p[0], from.p[2]], k = 1.2 / Math.max(Math.hypot(e[0] - d[0], e[1] - d[1]), 0.05);
      stops.push({ p: [e[0] + (e[0] - d[0]) * k, desk, e[1] + (e[1] - d[1]) * k], n: [0, 1, 0] }); // runway, so a low window never leaves it short
    } else { const e = stops[stops.length - 1]!, d = stops[stops.length - 2]!; stops.push({ p: add(e.p, add(e.p, d.p, -1), 3), n: e.n }); }

    // Walk a smooth curve through the stops, lifting it off each surface by the root's own radius, and drop a point every `gap`.
    let i = 0, gone = 0, last: V3 | null = null; this.held = this.n - 1;
    const at = (k: number) => stops[clamp(k, 0, stops.length - 1)]!;
    walk: for (let k = 0; k < stops.length - 1; k++) for (let q = 0, m = Math.max(4, Math.ceil(len(add(at(k + 1).p, at(k).p, -1)) / (this.gap * 0.4))); q <= m; q++) {
      const t = q / m, c = spline(at(k - 1).p, at(k).p, at(k + 1).p, at(k + 2).p, t), n = spline(at(k - 1).n, at(k).n, at(k + 1).n, at(k + 2).n, t), nl = len(n), u = nl > 1 ? 1 / nl : 1;
      const rad = radiusAt(s, gone), p = add(c, n, u * rad * PRESS);
      if (p[2] > GLASS_Z + 0.02) clearFrame(l, p, rad * PRESS);
      p[1] = Math.max(p[1], desk + rad * PRESS);
      if (last) { gone += len(add(p, last, -1)); }
      while (i < this.n && gone >= i * this.gap - 1e-9) {
        this.goal[i] = [...p]; this.out[i] = [n[0] * u, n[1] * u, n[2] * u]; this.onDesk[i] = k > hung && n[1] > 0.6;
        if (k >= hung && this.held === this.n - 1) this.held = Math.max(0, i - 1);
        i++;
      }
      last = p; if (i >= this.n) break walk;
    }
    while (i < this.n) { this.goal[i] = add(this.goal[i - 1]!, [0, 0, 1], this.gap); this.out[i] = [...this.out[i - 1]!]; this.onDesk[i] = this.onDesk[i - 1]!; i++; }
    if (start && !s.frame.length) this.held = 0;
  }

  /** Where a point this far along sits now. */
  point(s: number, from: V3[] = this.pos): V3 { const k = clamp(s / this.gap, 0, this.n - 1.0001), i = Math.floor(k), f = k - i; return spline(from[Math.max(i - 1, 0)]!, from[i]!, from[i + 1]!, from[Math.min(i + 2, this.n - 1)]!, f); }

  /** Jumps to the wished-for path. */
  rest(place: (p: V3) => V3): void { for (let i = 0; i < this.n; i++) { this.pos[i] = place(this.goal[i]!); this.was[i] = [...this.pos[i]!]; this.vel[i] = [0, 0, 0]; } }

  /** One step. `place` takes window space to the world, `back` the other way. Returns how fast the quickest point moved. */
  step(dt: number, l: Layout, place: (p: V3) => V3, back: (p: V3) => V3, start: V3 | null): number {
    const { n, pos, was, vel, goal, rad } = this, h = this.held; let quick = 0;
    for (let i = 0; i < n; i++) {
      was[i] = [...pos[i]!]; const want = this.want[i] = place(goal[i]!);
      if (start && !i) { pos[0] = [...start]; continue; }
      if (i <= h) { pos[i] = [...want]; continue; }
      if (this.onDesk[i]) want[1] = rad[i]! * PRESS;
      // Hanging lengths swing back quickly; what lies on the desk drags, and small offsets are left alone.
      const far = (i - h) / Math.max(1, n - 1 - h), k = this.onDesk[i] ? 7.5 - 3.5 * far : 15 - 6 * far, z = this.onDesk[i] ? 1.1 : 0.62, p = pos[i]!, v = vel[i]!;
      const d = Math.hypot(want[0] - p[0], want[1] - p[1], want[2] - p[2]), grip = this.onDesk[i] ? clamp((d - 0.002) / 0.02, 0, 1) : 1;
      if (d < 4e-4 && len(v) < 0.02) { v[0] = v[1] = v[2] = 0; continue; }
      for (let j = 0; j < 3; j++) { v[j]! += (k * k * grip * (want[j]! - p[j]!) - 2 * z * k * v[j]!) * dt; p[j]! += v[j]! * dt; }
    }
    // Like rope: it holds against a pull, and hardly at all against a push, or a sinking window would buckle it into a corkscrew.
    for (let it = 0; it < 4; it++) for (let i = h; i < n - 1; i++) {
      const a = pos[i]!, b = pos[i + 1]!, d = Math.max(Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), 1e-6), slack = (d - this.gap) / d, e = slack > 0 ? slack : slack * 0.06, wa = i <= h || (start && !i) ? 0 : 0.5, wb = 1 - wa;
      for (let j = 0; j < 3; j++) { const m = (b[j]! - a[j]!) * e; a[j]! += m * wa; b[j]! -= m * wb; }
    }
    // Wood resists a bend: neighbours share how far they are from their natural line, so it bows as a whole and never crumples.
    for (let it = 0; it < 5; it++) for (let i = Math.max(h + 1, 1); i < n; i++) {
      const w = this.want, a = i - 1, b = Math.min(i + 1, n - 1), p = pos[i]!;
      for (let j = 0; j < 3; j++) p[j]! += 0.4 * ((pos[a]![j]! - w[a]![j]! + pos[b]![j]! - w[b]![j]!) / 2 - (p[j]! - w[i]![j]!));
    }
    // Whatever is still too long after that is pulled in from the frame outwards, so a hard throw never stretches a root.
    for (let i = h; i < n - 1; i++) { const a = pos[i]!, b = pos[i + 1]!, d = Math.hypot(b[0] - a[0], b[1] - a[1], b[2] - a[2]), m = this.gap * 1.12; if (d > m) for (let j = 0; j < 3; j++) b[j] = a[j]! + ((b[j]! - a[j]!) * m) / d; }
    for (let i = h + 1; i < n; i++) {
      const p = pos[i]!, r = rad[i]! * PRESS;
      if (i > h + 1 && p[2] < 0.4 && p[2] > GLASS_Z) { const q = back(p); if (frameDistance(l, q) < r) { clearFrame(l, q, r); pos[i] = place(q); } }
      const o = pos[i]!; o[1] = Math.max(o[1], r);
      for (let j = 0; j < 3; j++) vel[i]![j] = (o[j]! - was[i]![j]!) / dt;
      quick = Math.max(quick, len(vel[i]!));
    }
    return quick;
  }
}

/** Thick at the base, thin at the tip, with most of the taper early on. */
export const radiusAt = (s: RootSpec, d: number) => s.r1 + (s.r0 - s.r1) * (1 - clamp(d / s.len, 0, 1)) ** 1.25;

function spline(a: V3, b: V3, c: V3, d: V3, t: number): V3 {
  const t2 = t * t, t3 = t2 * t, f = (i: 0 | 1 | 2) => 0.5 * (2 * b[i] + (c[i] - a[i]) * t + (2 * a[i] - 5 * b[i] + 4 * c[i] - d[i]) * t2 + (3 * b[i] - a[i] - 3 * c[i] + d[i]) * t3);
  return [f(0), f(1), f(2)];
}

/** All the roots, tied to one window. */
export class RootSystem {
  strands: Strand[] = [];
  /** 0 = nothing yet, 1 = fully grown. */
  grown = 0;
  private desk = NaN;
  private pose = { x: 0, y: 0, yaw: 0, roll: 0 };
  /** Fastest point in the last step, so drawing can rest when nothing moves. */
  quick = 0;
  constructor(private l: Layout) { this.setLayout(l); }

  setLayout(l: Layout): void { this.l = l; this.strands = rootSpecs(l).map((s) => new Strand(s)); this.desk = NaN; }

  /** Window space to world, for a window turned by yaw then roll. */
  static place(q: { x: number; y: number; yaw: number; roll: number }): (p: V3) => V3 {
    const cy = Math.cos(q.yaw), sy = Math.sin(q.yaw), cr = Math.cos(q.roll), sr = Math.sin(q.roll);
    return ([x, y, z]) => { const a = x * cr - y * sr, b = x * sr + y * cr; return [a * cy + z * sy + q.x, b + q.y, -a * sy + z * cy]; };
  }
  static back(q: { x: number; y: number; yaw: number; roll: number }): (p: V3) => V3 {
    const cy = Math.cos(q.yaw), sy = Math.sin(q.yaw), cr = Math.cos(q.roll), sr = Math.sin(q.roll);
    return (p) => { const X = p[0] - q.x, Y = p[1] - q.y, a = X * cy - p[2] * sy, z = X * sy + p[2] * cy; return [a * cr + Y * sr, -a * sr + Y * cr, z]; };
  }

  private route(y: number): void {
    if (Math.abs(y - this.desk) < 1e-5) return;
    this.desk = y;
    for (const s of this.strands) { const f = s.spec.from; s.route(this.l, -y, f ? this.strands[f.root]!.point(f.s, this.strands[f.root]!.goal) : null); }
  }

  /** Forgets all motion and lies as it would at rest. */
  rest(q: { x: number; y: number; yaw: number; roll: number }): void {
    this.pose = { ...q }; this.route(q.y); const place = RootSystem.place(q); for (const s of this.strands) s.rest(place); this.quick = 1;
  }

  step(dt: number, q: { x: number; y: number; yaw: number; roll: number }): void {
    this.route(q.y);
    const place = RootSystem.place(q), back = RootSystem.back(q), w = this.pose; let quick = Math.hypot(q.x - w.x, q.y - w.y) / dt + Math.abs(q.yaw - w.yaw) / dt + Math.abs(q.roll - w.roll) / dt;
    for (const s of this.strands) { const f = s.spec.from; quick = Math.max(quick, s.step(dt, this.l, place, back, f ? this.strands[f.root]!.point(f.s) : null)); }
    this.quick = quick; this.pose = { x: q.x, y: q.y, yaw: q.yaw, roll: q.roll };
  }

  /** Length grown so far. Tips set off fast and slow down as they age. */
  static reach(s: RootSpec, grown: number): number { const t = clamp((grown - s.at) / s.takes, 0, 1); return s.len * (1 - (1 - t) ** 1.7); }
}
