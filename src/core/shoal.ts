import { computeLip } from './breach';
import type { Layout } from './layout';
import { seeded } from './random';
import { GRAVITY } from './tank';

/** One small fish. Heading 0 looks along +x and turns towards +z. */
export interface Fish { x: number; y: number; z: number; heading: number; speed: number; length: number; /** Phase and size of the tail beat. */ beat: number; sway: number; /** 0 = not there, 1 = there. */ seen: number }
export interface Zone { x: number; z: number; rx: number; rz: number }

const TAU = Math.PI * 2, wrap = (a: number) => a - TAU * Math.round(a / TAU);

/**
 * A few fish in one patch of water. Each beats its tail in bursts and glides between them, turns towards a place it
 * likes, and keeps a body's length from the others. The tail beats as fast as the fish swims, never on its own.
 */
export class Shoal {
  readonly fish: Fish[];
  private readonly mood: { next: number; burst: number; aim: [number, number] }[];
  private readonly r: () => number;
  private time = 0;
  constructor(sizes: number[], public zone: Zone | ((i: number) => Zone), private readonly depth: (x: number, z: number) => number, seed: number) {
    const r = this.r = seeded(seed);
    this.fish = sizes.map((length, i) => { const zone = this.home(i), a = r() * TAU, q = Math.sqrt(r()) * 0.8; return { x: zone.x + Math.cos(a) * q * zone.rx, y: 0, z: zone.z + Math.sin(a) * q * zone.rz, heading: r() * TAU, speed: length * 1.5, length, beat: r() * TAU, sway: 0, seen: 1 }; });
    this.mood = sizes.map((_, i) => ({ next: r() * 2, burst: 0, aim: [this.home(i).x, this.home(i).z] }));
    for (const f of this.fish) f.y = depth(f.x, f.z);
  }

  private home(i: number): Zone { return typeof this.zone === 'function' ? this.zone(i) : this.zone; }

  /** `fear` 0..1 makes them dart. `skip` is a fish someone else is steering. */
  step(dt: number, fear = 0, skip = -1): void {
    this.time += dt;
    this.fish.forEach((f, i) => {
      if (i === skip) return;
      const z = this.home(i);
      const m = this.mood[i]!; m.next -= dt;
      if (m.next <= 0) {
        // A new place to go: most stay with the shoal's slow drift round the zone.
        const a = this.time * 0.22 + i * 0.35 + (this.r() - 0.5) * 1.6, q = 0.35 + 0.5 * this.r(); m.aim = [z.x + Math.cos(a) * z.rx * q, z.z + Math.sin(a) * z.rz * q];
        m.next = 0.8 + 1.8 * this.r(); m.burst = 1;
      }
      let tx = m.aim[0] - f.x, tz = m.aim[1] - f.z;
      for (const g of this.fish) if (g !== f && g.seen > 0) { const dx = f.x - g.x, dz = f.z - g.z, d = Math.hypot(dx, dz), k = Math.max(0, 1 - d / (f.length * 2.2)); tx += (dx / (d + 1e-4)) * k * 0.6; tz += (dz / (d + 1e-4)) * k * 0.6; }
      this.swim(f, dt, Math.atan2(tz, tx), f.length * (1.1 + 3.2 * m.burst + 9 * fear), 2.4 + 5 * fear);
      m.burst *= Math.exp(-dt * 1.5);
      f.y += (this.depth(f.x, f.z) - f.y) * (1 - Math.exp(-dt * 2));
    });
  }

  /** Turns and drives one fish. */
  swim(f: Fish, dt: number, towards: number, speed: number, agile: number): void {
    const turn = wrap(towards - f.heading), rate = Math.max(-agile, Math.min(agile, turn * agile * 1.25));
    f.heading = wrap(f.heading + rate * dt); f.speed += (speed - f.speed) * (1 - Math.exp(-dt * 3));
    f.x += Math.cos(f.heading) * f.speed * dt; f.z += Math.sin(f.heading) * f.speed * dt;
    // About one beat for every 0.7 body lengths, as measured in small fish.
    const lengths = f.speed / f.length; f.beat += dt * TAU * Math.max(0.6, lengths / 0.7); f.sway += (Math.min(0.16, 0.035 + lengths * 0.020 + Math.abs(rate) * 0.012) - f.sway) * (1 - Math.exp(-dt * 6));
  }
}

export type LeapPhase = 'waiting' | 'run' | 'air' | 'done';
export interface Vec { x: number; y: number; z: number }

/** One leap: a run-up under water, then nothing but gravity, then the water again. */
export class Leap {
  phase: LeapPhase = 'waiting';
  /** Position and velocity while in the air. */
  p: Vec = { x: 0, y: 0, z: 0 }; v: Vec = { x: 0, y: 0, z: 0 };
  from: Vec = { x: 0, y: 0, z: 0 }; to: Vec = { x: 0, y: 0, z: 0 };
  /** Where it leaves and lands, next to the fall for a window standing at x. */
  static spots(l: Layout, x: number): { from: Vec; to: Vec; high: number } {
    const p = computeLip(l), y = 0.05, k = l.fish; if (k) return { from: { x: x + k.from[0], y, z: k.from[1] }, to: { x: x + k.to[0], y, z: k.to[1] }, high: k.high };
    return l.kind === 'landscape' ? { from: { x: x + p.x1 - 0.20, y, z: 0.92 }, to: { x: x + p.x1 + 0.62, y, z: 1.25 }, high: 1.18 } : { from: { x: x + p.x0 + 0.27, y, z: 1.0 }, to: { x: x + p.x0 - 0.13, y, z: 1.22 }, high: 1.02 };
  }
  aim(l: Layout, x: number): void { const s = Leap.spots(l, x), up = Math.sqrt(2 * GRAVITY * (s.high - s.from.y)), t = (2 * up) / GRAVITY; this.from = s.from; this.to = s.to; this.v = { x: (s.to.x - s.from.x) / t, y: up, z: (s.to.z - s.from.z) / t }; }
  jump(): void { this.phase = 'air'; this.p = { ...this.from }; }
  /** Returns true on the step it meets the water again. */
  step(dt: number): boolean {
    if (this.phase !== 'air') return false;
    const { p, v } = this; p.x += v.x * dt; p.y += v.y * dt - 0.5 * GRAVITY * dt * dt; p.z += v.z * dt; v.y -= GRAVITY * dt;
    if (v.y < 0 && p.y <= this.to.y) { p.y = this.to.y; this.phase = 'done'; return true; }
    return false;
  }
  /** Seconds still to fly. */
  get left(): number { return this.phase === 'air' ? (this.v.y + Math.sqrt(Math.max(this.v.y ** 2 + 2 * GRAVITY * (this.p.y - this.to.y), 0))) / GRAVITY : 0; }
  clear(): void { this.phase = 'waiting'; }
}

/**
 * Where the desk's fish keep to: the clear, dark water beside the fall. Straight in front of it the pool mirrors the
 * bright falling water and hides whatever swims below. On a wide desk the first fish, the one that leaps, keeps to the right.
 */
export function poolZone(l: Layout, x: number, i = 0): Zone {
  const p = computeLip(l), own = l.fish?.zones; if (own) { const [a, z, rx, rz] = own[Math.min(i, own.length - 1)]!; return { x: x + a, z, rx, rz }; }
  if (l.kind === 'portrait') return { x: x + p.x0 - 0.42, z: 1.16, rx: 0.52, rz: 0.22 };
  return i === 0 ? { x: x + p.x1 + 0.32, z: 1.38, rx: 0.42, rz: 0.26 } : { x: x + p.x0 - 0.62, z: 1.22, rx: 0.62, rz: 0.36 };
}
