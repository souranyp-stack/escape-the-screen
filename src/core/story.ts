import type { Layout } from './layout';

/**
 * Beats, in seconds. `drag`, `shake`, `force` and `resetAt` count from the start, the rest from the moment the corner gives:
 * when a hand carries the window once more, when it resets, when the roots set off and how long they take, when a fish may leap.
 * `rest` is the pause after the window has sealed itself, before the story ends or starts over.
 */
export interface Pace { drag: number; shake: number; force: number; letGo: number; again: number; still: number; reset: number; resetAt?: number; roots: number; rootsTake: number; leap: number; rest: number }
/** The pace of a visit, and of the story on `S`. */
export const BEATS: Pace = { drag: 1.5, shake: 4.5, force: 7.6, letGo: 0.45, again: 13.6, still: 16.7, reset: 17.6, roots: 4.2, rootsTake: 10, leap: 9, rest: 1.2 };
/** The 20 second shot: 0 calm, 3 drag and slosh, 6 the spill, 10 roots and a growing pool, 15 the fish, 17.6 reset, 20 sealed. */
export const SHOT: Pace = { drag: 2.9, shake: 4.5, force: 5.95, letGo: 0.45, again: 99, still: 99, reset: 99, resetAt: 17.55, roots: 3.3, rootsTake: 7.4, leap: 7.4, rest: 0.1 };

export interface Frame { /** A hand is on the window. */ held: boolean; x: number; y: number; act: 'force' | 'reset' | 'end' | null }

const smooth = (a: number, b: number, v: number) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/**
 * The whole story on its own, for recording: a calm look, a slow drag, a hard shake until the corner gives, the flood,
 * roots, the fish, one more gentle drag, and a reset. It only moves a hand and presses Reset; everything else is the
 * same simulation a visitor plays with. Same clock, same steps, so a fresh page plays it the same way every time.
 */
export class Story {
  /** Seconds since the start, and since the corner gave. */
  t = 0; out = -1;
  private sealed = -1; private asked = false; private forced = false;
  constructor(private l: Layout, private readonly calm = false, readonly pace: Pace = BEATS) {}
  setLayout(l: Layout): void { this.l = l; }

  /** `state` is where the window's own story stands. */
  step(dt: number, state: string): Frame {
    const BEATS = this.pace, l = this.l, h = l.home, b = l.bounds, wide = l.kind === 'landscape', f: Frame = { held: false, x: h.x, y: h.y, act: null };
    this.t += dt;
    if (this.out < 0 && (state === 'BREACHING' || state === 'FLOODING')) this.out = 0; else if (this.out >= 0) this.out += dt;
    const t = this.t, u = this.out, rx = Math.min(0.75, (b.maxX - b.minX) * 0.36), room = Math.max(0, b.maxY - h.y), k = this.calm ? 0.35 : 1;
    if (u < 0) {
      // Slowly right and back, enough to set the lagoon swinging. Then hard, side to side.
      const s = t - BEATS.drag, q = t - BEATS.shake; f.held = t >= BEATS.drag;
      f.x += rx * k * Math.sin(s * 1.9) * smooth(0, 0.9, s) * (1 - smooth(BEATS.shake - BEATS.drag - 0.5, BEATS.shake - BEATS.drag, s)); f.y += room * 0.25 * k * smooth(0, 2, s) * Math.sin(s * 1.1);
      if (q > 0) { const a = smooth(0, 0.9, q) * k, w = Math.tanh(2.6 * Math.sin(q * 12.6)); f.x += a * Math.min(0.85, (b.maxX - b.minX) * 0.42) * w; if (!wide) f.y += a * Math.min(0.4, room) * 0.5 * (1 + w); }
      if (!this.forced && t >= BEATS.force && state === 'SEALED') { this.forced = true; f.act = 'force'; }
      return f;
    }
    // Lighter by all that water, it rises. Later a hand carries it gently across, and the water comes along.
    const up = Math.min(b.maxY, h.y + (wide ? 0.36 : 0.62)); f.held = u < BEATS.letGo || (u >= BEATS.again && u < BEATS.still);
    f.y = h.y + (up - h.y) * smooth(BEATS.letGo, BEATS.letGo + 1.9, u);
    const g = u - BEATS.again, long = BEATS.still - BEATS.again; if (g > 0 && g < long) { f.x += rx * 0.8 * k * Math.sin((g / long) * Math.PI * 2) * smooth(0, 0.5, g) * (1 - smooth(long - 0.5, long, g)); f.y -= Math.min(0.12, up - h.y) * Math.sin((g / long) * Math.PI); }
    if ((u >= BEATS.reset || t >= (BEATS.resetAt ?? Infinity)) && !this.asked) { this.asked = true; f.act = 'reset'; }
    if (this.asked) { f.y = h.y; if (state === 'SEALED') { if (this.sealed < 0) this.sealed = 0; this.sealed += dt; if (this.sealed >= BEATS.rest) f.act = 'end'; } }
    return f;
  }
}
