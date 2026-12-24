import { GLASS_Z, type Layout } from './layout';
import { GRAVITY } from './tank';

/**
 * The broken corner, as numbers. The mesh that bends, the hole in the mask, the solver's outlet and the falling
 * sheet all read the same lip from here (the shaders carry a copy of `ease`), so they cannot drift apart.
 */
export interface Lip {
  /** Where the sill starts to give, and the inside of the frame's right side. Window space. */
  x0: number; x1: number;
  /** Length of the bend. */
  ramp: number;
  /** Top of the unbroken sill, in window space, and how far it can sink. */
  sill: number; drop: number;
  /** Sill height above still water. The glass ends here: water escapes below it. */
  over: number;
}
export const LIP_DROP = 0.18;
/** How far the front of the sill leans out, and slides forward, when fully open. */
export const LIP_TILT = 0.34;
export const LIP_SLIDE = 0.05;

export function computeLip(l: Layout): Lip {
  const o = l.opening, sill = o.y - o.h / 2;
  return { x0: seamX(l), x1: o.x + o.w / 2, ramp: l.kind === 'landscape' ? 0.52 : 0.4, sill, drop: LIP_DROP, over: sill - l.waterY };
}
export const seamX = (l: Layout) => l.win.w / 2 - l.win.w * (l.kind === 'landscape' ? 0.33 : 0.44);

/** 0 where the sill is whole, 1 where it has given way. Slightly uneven, as bent things are. */
export function ease(p: Lip, x: number): number {
  const t = Math.min(Math.max((x - p.x0) / p.ramp, 0), 1), s = t * t * t * (t * (t * 6 - 15) + 10);
  return s * (0.93 + 0.07 * Math.sin((x - p.x0) * 3.1 + 0.4));
}

/** Moves one point of the corner moulding to where it sits when the corner is `open` (0..1). */
export function bend(p: Lip, open: number, v: [number, number, number]): [number, number, number] {
  const [x, y, z] = v, k = open * ease(p, Math.min(x, p.x1)), a = LIP_TILT * k, c = Math.cos(a), s = Math.sin(a);
  // The bar rolls forward about the top of the sill; the upright only follows it down and leans out.
  const up = Math.min(Math.max((y - p.sill - 0.02) / 0.22, 0), 1), side = Math.min(Math.max((x - p.x1 + 0.10) / 0.12, 0), 1), roll = 1 - up * up * (3 - 2 * up);
  const dy = y - p.sill, dz = z - GLASS_Z, by = p.sill + dy * c - dz * s, bz = GLASS_Z + dy * s + dz * c + LIP_SLIDE * k;
  return [x + open * 0.10 * side * Math.max(dy, 0), y + (by - y) * roll - p.drop * k, z + (bz - z) * roll + LIP_SLIDE * k * (1 - roll) * 0.6];
}

/** Flow over the lip, in square metres per second per metre of lip. `head` is water above the lip, `gap` the height of the opening under the glass. */
export function weir(head: number, gap: number): number {
  if (head <= 0 || gap <= 0) return 0;
  const free = 0.52 * Math.sqrt(GRAVITY) * head ** 1.5;
  return head > gap ? Math.min(free, 0.62 * gap * Math.sqrt(2 * GRAVITY * Math.max(head - gap / 2, 0))) : free;
}

/**
 * The books. How far the lagoon has fallen, how much has poured out, how much lies on the desk and how much has run
 * off its front edge. It sets the sea level the solver returns to, and tells the story when to move on.
 */
export class Reservoir {
  /** Metres the lagoon has fallen. */
  fall = 0;
  /** Cubic metres per second over the lip, and the totals. */
  flow = 0; out = 0; pool = 0; run = 0;
  /** Seconds since the corner opened. */
  private since = 0;
  constructor(private lip: Lip) {}
  setLip(p: Lip): void { this.lip = p; }

  step(dt: number, open: number, draining: boolean): void {
    const p = this.lip, n = 24, w = (p.x1 - p.x0) / n;
    if (open > 0.5) this.since += dt;
    // The first wave stands well above the sea behind it. Measured in the solver: about a hand's breadth, gone in five seconds.
    const wave = draining ? 0 : 0.10 * Math.exp(-((this.since / 3) ** 2));
    let q = 0, calm = 0;
    for (let i = 0; i < n; i++) { const gap = p.drop * open * ease(p, p.x0 + (i + 0.5) * w), h = gap - p.over - this.fall; calm += weir(h, gap) * w; q += weir(gap > p.over ? h + wave : h, gap) * w; }
    this.flow = q; this.out += q * dt;
    this.fall += dt * (calm / 5 - this.fall * (draining ? 1.6 : 0.24)); // the open sea slowly makes up the loss
    const lost = draining ? this.pool * 2.4 : this.away;
    this.pool = Math.max(0, this.pool + (q - lost) * dt); this.run += lost * dt;
  }
  /** True once as much runs off the desk as falls on to it. */
  get steady(): boolean { return this.since > 6 && Math.abs(this.flow - this.away) < 0.3 * this.flow; }
  /** What runs off the front edge of the desk, out of shot. */
  private get away(): number { return 0.06 * Math.max(0, this.pool - 0.33); }
  clear(): void { this.since = this.fall = this.flow = this.out = this.pool = this.run = 0; }
}

/**
 * Feels how roughly the window is being thrown about. A jolt counts once, when the push passes a high mark, and
 * cannot count again until it has eased below a low one. Slow moves never count, however long they last.
 */
export class Strain {
  /** 0 and up. At `limit` the corner gives. */
  level = 0;
  /** What the corner takes before it gives. */
  limit = 1;
  private armed = true;
  private cool = 0;
  constructor(readonly high = 46, readonly low = 16, private readonly jolts = 4.6, private readonly memory = 2.6) {}
  /** Returns true on the step the corner gives way. `a` is the window's smoothed acceleration. */
  step(dt: number, a: number): boolean {
    this.level *= Math.exp(-dt / this.memory);
    this.cool = Math.max(0, this.cool - dt);
    if (this.armed && a > this.high && !this.cool) { this.armed = false; this.level += Math.min(1.35, 0.7 + a / 200) / this.jolts; }
    else if (a < this.low) this.armed = true;
    if (this.level < this.limit) return false;
    this.level = 0; return true;
  }
  /** The page stalled, so the pointer jumped without anyone throwing it: ignore jolts for a moment. */
  excuse(seconds = 0.3): void { this.cool = Math.max(this.cool, seconds); }
  /** Forget everything, and ignore jolts for a moment. */
  rest(seconds = 1): void { this.level = 0; this.cool = seconds; this.armed = true; }
}
