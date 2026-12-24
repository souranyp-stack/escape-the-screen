import { describe, expect, it } from 'vitest';
import { Strain } from '../src/core/breach';
import { computeLayout } from '../src/core/layout';
import { PAUSE, Temper, TEMPER, type Beat, type Sense } from '../src/core/temper';
import { WindowBody } from '../src/interaction/windowBody';

const DT = 1 / 120, sizes = [[1440, 900], [1920, 1080], [2560, 1080], [1024, 768], [390, 844], [1080, 1920]] as const;
type Opts = { shake?: number; hand?: (t: number, b: WindowBody) => Sense['hand']; grab?: number; may?: Sense['may']; seconds?: number; size?: readonly [number, number]; path?: (t: number) => number };
/** Shakes a real window on its spring for `shake` seconds, lets go, and watches. Times count from letting go. */
function run({ shake = 1.2, hand = () => null, grab = Infinity, may = 'break', seconds = 8, size = [1440, 900], path }: Opts = {}) {
  const l = computeLayout(...size), b = new WindowBody(l), m = new Temper(), beats: [Beat, number][] = [], xs: number[] = []; let low = Infinity, tilt = 0, far = 0, woke = -1;
  const reach = Math.max(0.35, Math.min(0.9, l.bounds.maxX));
  for (let t = -shake; t < seconds; t += DT) {
    const held = t < 0 || t >= grab; b.dragging = held; if (t < 0) { const v = path ? path(t + shake) : reach * Math.sign(Math.sin((t + shake) * 15)); b.aim(v, l.home.y + (l.kind === 'portrait' ? 0.3 * Math.sign(v) + 0.3 : 0)); }
    const act = m.step(DT, { ax: b.ax, ay: b.ay, speed: Math.hypot(b.vx, b.vy), held, x: b.x, y: b.y, hand: hand(t, b), room: l.bounds, may });
    if (act?.beat) { beats.push([act.beat, t]); if (act.beat === 'wake') woke = t; }
    if (act && act.beat !== 'burst') { b.driven = true; b.tilt = act.tilt; b.aim(act.x, act.y); } else if (b.driven) { b.driven = false; b.tilt = 0; b.goHome(); }
    b.step(DT); xs.push(b.x);
    if (woke >= 0) { const { w, h } = l.win; low = Math.min(low, b.y - (h / 2) * Math.cos(b.roll) - (w / 2) * Math.abs(Math.sin(b.roll))); tilt = Math.max(tilt, Math.abs(b.roll)); far = Math.max(far, Math.abs(b.x - l.home.x)); }
  }
  return { beats, names: beats.map((q) => q[0]), woke, low, tilt, far, xs, b, l, m };
}

describe('the window shakes back', () => {
  for (const size of sizes) it(`after a hard shake at ${size.join(' x ')}: waits, knocks, has a fit, lunges, and breaks`, () => {
    const r = run({ size }); expect(r.names[0]).toBe('wake'); expect(r.woke).toBeGreaterThan(PAUSE - 0.05); expect(r.woke).toBeLessThan(2);
    expect(r.names.filter((n) => n === 'thump').length).toBe(3); expect(r.names.filter((n) => n === 'rattle').length).toBeGreaterThan(8);
    expect(r.names.filter((n) => n === 'burst').length).toBe(1); expect(r.beats.at(-1)![0]).toBe('burst'); expect(r.beats.at(-1)![1] - r.woke).toBeCloseTo(TEMPER.burst, 1);
    expect(r.low).toBeGreaterThan(0); expect(r.tilt).toBeGreaterThan(0.06); expect(r.tilt).toBeLessThan(0.3); // leans well over, never through the desk
    expect(Math.hypot(r.b.x - r.l.home.x, r.b.y - r.l.home.y)).toBeLessThan(0.01); expect(r.b.roll).toBeCloseTo(0, 4);
  });
  it('lets a slow drag and a single quick throw go by', () => {
    expect(run({ shake: 20, path: (t) => 1.2 * Math.sin(t * 1.6) }).beats).toEqual([]);
    expect(run({ shake: 1.5, path: (t) => (t < 0.3 ? 0 : 1.2) }).beats).toEqual([]);
  });
  it('feels a thumb shaking it in a loop, where the push never eases off', () => {
    const l = computeLayout(390, 844), m = new Temper(), out: string[] = []; for (let t = 0; t < 3; t += DT) { const on = t < 1.3, w = t * 15, act = m.step(DT, { ax: on ? 200 * Math.cos(w) : 0, ay: on ? 200 * Math.sin(w) : 0, speed: on ? 3 : 0, held: on, x: 0, y: l.home.y, hand: null, room: l.bounds, may: 'break' }); if (act?.beat) out.push(act.beat); }
    expect(out[0]).toBe('wake');
  });
  it('forgets if it is held still long enough', () => { expect(run({ shake: 8, path: (t) => (t < 1.2 ? 0.9 * Math.sign(Math.sin(t * 15)) : 0) }).beats).toEqual([]); });
  it('goes for the pointer, whichever side it is on, and follows when it runs', () => {
    const last = (r: ReturnType<typeof run>, t: number) => r.xs[Math.round((1.2 + r.woke + t) / DT)]!;
    const right = run({ hand: () => ({ x: 1.4, y: 2.4 }) }), left = run({ hand: () => ({ x: -1.4, y: 2.4 }) }); expect(last(right, 3.8)).toBeGreaterThan(1.1); expect(last(left, 3.8)).toBeLessThan(-1.1);
    const runs = run({ hand: (t, b) => ({ x: t < 4.6 ? 1.4 : -1.4, y: b.y }) }); expect(Math.max(...runs.xs.slice(-720))).toBeGreaterThan(1); expect(last(runs, 4.2)).toBeLessThan(-1);
  });
  it('is calmed at once by a hand, and does not start again by itself', () => { const r = run({ grab: 2.2, seconds: 12 }); expect(r.names[0]).toBe('wake'); expect(r.names).not.toContain('burst'); expect(r.beats.at(-1)![1]).toBeLessThan(2.3); expect(r.m.active).toBe(false); });
  it('only stirs once the corner is open, and keeps still when it may not', () => { const r = run({ may: 'stir', seconds: 20 }); expect(r.names.filter((n) => n === 'wake').length).toBe(1); expect(r.names).not.toContain('burst'); expect(r.names).toContain('rattle'); expect(run({ may: null }).beats).toEqual([]); });
  it('is the same every time', () => { expect(run().xs).toEqual(run().xs); });
  it('the corner takes more from a hand, and still gives in the end', () => {
    const gave = (limit: number) => { const l = computeLayout(1440, 900), b = new WindowBody(l), s = new Strain(); s.limit = limit; b.dragging = true; for (let t = 0; t < 12; t += DT) { b.aim(0.9 * Math.sign(Math.sin(t * 13)), l.home.y); b.step(DT); if (s.step(DT, Math.hypot(b.ax, b.ay))) return t; } return Infinity; };
    console.log(`gives after ${gave(1).toFixed(1)} s, with grip ${gave(1.6).toFixed(1)} s`); expect(gave(1.6)).toBeGreaterThan(gave(1) + 0.7); expect(gave(1.6)).toBeLessThan(6);
  });
});
