import { Strain } from './breach';

/** What the window feels, and where things are. World units, like the window's own place. */
export interface Sense {
  /** Smoothed acceleration of the window, and its speed. */ ax: number; ay: number; speed: number;
  /** A hand has it. */ held: boolean;
  x: number; y: number;
  /** Where the pointer was last seen, if ever. */ hand: { x: number; y: number } | null;
  room: { minX: number; maxX: number; minY: number; maxY: number };
  /** How far it may go: all the way to breaking its own corner, only a stir because it is open already, or nothing. */
  may: 'break' | 'stir' | null;
}
export type Beat = 'wake' | 'thump' | 'rattle' | 'burst';
export interface Act { x: number; y: number; tilt: number; beat: Beat | null; /** How hard, 0..1. */ k: number }

/** Shaken at least this much (see Strain), it takes offence: three hard jolts. One quick throw, two at most, is not enough. */
export const ROUSED = 0.62;
/** Seconds of peace after the hand lets go. Long enough to think it is over. */
export const PAUSE = 0.9;
/** Seconds since it woke. The same beats as the film: two knocks, a fit, a lunge at the pointer, and the corner goes. */
export const TEMPER = { knocks: [0, 0.65], fit: [1.2, 2.5], lunge: 2.6, burst: 4.3, stir: [0.7, 1.7] } as const;
/** Seconds a knock is in the air, and shakes per second in the fit. */
const HOP = 0.26, HZ = 4.4, WIND = 0.2;

const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);
const smooth = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };

/**
 * The window's temper. Shaken hard and then let go, it waits a moment, and shakes back: it knocks twice, has a fit,
 * throws itself at the pointer and hunts it, until the strain of it all breaks the corner. A hand on it calms it at once.
 * It only says where the window wants to be. The spring, the water and the corner are the same as for a visitor's hand.
 */
export class Temper {
  private readonly feel = new Strain();
  /** The way the last jolt went. */
  private jolt = { x: 0, y: 0 };
  private angry = 0; private quiet = 0;
  private t = -1; private from = { x: 0, y: 0 }; private small = false;
  private side = 1; private tx = 0; private ty = 0;
  constructor() { this.feel.limit = Infinity; }

  get active(): boolean { return this.t >= 0; }
  /** How far its own fit has worked the corner loose, 0..1. */
  get fray(): number { return this.active && !this.small ? 0.6 + 0.4 * smooth(0, TEMPER.burst, this.t) : 0; }

  /** Forgets the insult, and feels nothing for a moment. */
  rest(seconds = 1): void { this.t = -1; this.angry = this.quiet = 0; this.feel.rest(seconds); }
  /** Stops a fit in progress. Does nothing to one still brewing. */
  calm(): void { if (this.active) this.rest(); }
  /** The page stalled: what felt like a jolt was not one. */
  excuse(): void { this.feel.excuse(); }

  /** Returns where it throws itself, or null while it keeps still. */
  step(dt: number, s: Sense): Act | null {
    if (!s.may) { if (this.active || this.angry) this.rest(); return null; }
    if (this.active) {
      if (s.held || (s.may === 'stir') !== this.small) { this.rest(); return null; }
      return this.act(dt, s);
    }
    // Thrown the other way is a new jolt, even if the push never eased off in between, as when a thumb shakes it in a loop.
    const a = Math.hypot(s.ax, s.ay), was = this.feel.level, back = s.ax * this.jolt.x + s.ay * this.jolt.y < -0.3 * a;
    this.feel.step(dt, back ? 0 : a); if (back) this.jolt = { x: 0, y: 0 }; else if (this.feel.level > was) this.jolt = { x: s.ax / a, y: s.ay / a };
    this.angry = this.feel.level >= ROUSED ? 4 : Math.max(0, this.angry - dt);
    this.quiet = s.held || s.speed > 0.5 ? 0 : this.quiet + dt;
    if (!this.angry || this.quiet < PAUSE) return null;
    this.t = 0; this.from = { x: s.x, y: s.y }; this.small = s.may === 'stir'; this.tx = s.x; this.ty = s.y;
    this.side = this.toward(s);
    return { x: s.x, y: s.y, tilt: 0, beat: 'wake', k: 1 };
  }

  /** Which side the pointer is on. Never seen: the side with more room. */
  private toward(s: Sense): number { const d = s.hand ? s.hand.x - s.x : s.room.maxX + s.room.minX - 2 * s.x; return d < 0 ? -1 : 1; }

  private act(dt: number, s: Sense): Act | null {
    const was = this.t, t = (this.t += dt), T = TEMPER, r = s.room, o: Act = { x: this.from.x, y: this.from.y, tilt: 0, beat: null, k: 0 };
    const wide = Math.min(1, (r.maxX - r.minX) / 1.8), high = Math.min(1, Math.max(0, r.maxY - this.from.y) / 0.6);
    const passed = (at: number) => was < at && t >= at, beat = (b: Beat, k: number) => { o.beat = b; o.k = k; };
    const knock = (at: number, size: number, side: number) => {
      const q = t - at; if (q <= 0 || q > 0.9) return;
      o.x += side * size * 0.35 * wide * Math.sin(Math.min(1, q / 0.3) * Math.PI); o.y += q < HOP ? size * high * Math.sin((q / HOP) * Math.PI) : 0;
      o.tilt += side * size * 0.32 * Math.exp(-q * 6) * Math.sin(q * 24);
      if (passed(at + HOP)) beat('thump', size / 0.6);
    };
    const fit = (a: number, b: number, from: number, to: number) => {
      const q = t - a; if (q <= 0 || t >= b) return;
      const k = Math.min(1, q / 0.15) * Math.min(1, (b - t) / 0.12), size = from + (to - from) * smooth(0, 0.8, q / (b - a)), w = 2 * Math.PI * HZ * q;
      o.x += size * wide * Math.sin(w) * k; o.y += size * 0.35 * high * Math.abs(Math.sin(w)) * k; o.tilt -= size * 0.42 * Math.sin(w - 0.5) * k;
      if (Math.floor((q - dt) * HZ * 2 + 0.5) !== Math.floor(q * HZ * 2 + 0.5)) beat('rattle', 0.4 + 0.6 * smooth(0, 1, q / (b - a)));
    };
    if (this.small) {
      knock(0, 0.34, this.side); fit(T.stir[0], T.stir[1], 0.1, 0.2);
      if (t >= T.stir[1]) { this.rest(); return null; }
      return o;
    }
    knock(T.knocks[0], 0.4, this.side); knock(T.knocks[1], 0.6, -this.side); fit(T.fit[0], T.fit[1], 0.16, 0.36);
    if (t < T.lunge) { this.tx = o.x; this.ty = o.y; this.side = this.toward(s); return o; }
    // Draws back, leaps, and then goes wherever the pointer goes.
    const q = t - T.lunge, hand = s.hand ?? { x: this.from.x + this.side * 2, y: this.from.y };
    let want = hand.x;
    if (q < WIND) want = this.from.x - this.side * 0.45 * wide;
    else if (q < 0.55) want = this.side > 0 ? Math.max(hand.x, this.from.x + 0.9 * wide) : Math.min(hand.x, this.from.x - 0.9 * wide);
    want = clamp(want, r.minX, r.maxX);
    const ease = 1 - Math.exp(-dt * (q < WIND ? 12 : 15)), up = this.from.y + clamp((hand.y - this.from.y) * 0.35, -0.1, 0.4) * high;
    this.tx += (want - this.tx) * ease; this.ty += (up + 0.12 * high - this.ty) * ease;
    o.x = this.tx; o.y = this.ty + 0.05 * high * Math.abs(Math.sin(q * 19)); o.tilt = -0.17 * clamp((want - this.tx) / 0.6, -1, 1) + 0.03 * Math.sin(q * 41);
    if (passed(T.lunge + WIND + 0.14)) beat('thump', 0.9);
    if (t >= T.burst) { beat('burst', 1); this.rest(); }
    return o;
  }
}
