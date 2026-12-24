import { describe, expect, it } from 'vitest';
import { mix } from '../src/core/mix';
import { Slosh } from '../src/core/slosh';

const DT = 1 / 120, still = { flow: 0, drop: 0.5, slosh: 0, x: 2 };

describe('the mix', () => {
  it('has no waterfall without water, and the shore always', () => { for (let t = 0; t < 600; t += 7) { const m = mix(still, t); expect(m.fall).toBe(0); expect(m.trickle).toBe(0); expect(m.slosh).toBe(0); expect(m.shore).toBeGreaterThan(0.25); expect(m.shore).toBeLessThan(0.7); } });
  it('gets louder with every bit of flow, with no step and no dip where the trickle hands over', () => {
    let was = 0; for (let f = 0; f <= 1.0001; f += 0.005) { const m = mix({ ...still, flow: f }, 0), power = Math.hypot(m.fall, m.trickle); expect(power).toBeGreaterThan(was - 0.02); expect(Math.abs(power - was)).toBeLessThan(0.09); was = power; }
    expect(was).toBeGreaterThan(1);
  });
  it('is louder and brighter for a longer, fuller fall', () => { expect(mix({ ...still, flow: 0.5, drop: 0.9 }, 0).fall).toBeGreaterThan(mix({ ...still, flow: 0.5, drop: 0.2 }, 0).fall); expect(mix({ ...still, flow: 0.9 }, 0).bright).toBeGreaterThan(mix({ ...still, flow: 0.1 }, 0).bright); });
  it('stays sane whatever it is fed', () => { for (const v of [-3, 0, 1, 50]) for (const x of Object.values(mix({ flow: v, drop: v, slosh: v, x: v }, 1e6))) { expect(Number.isFinite(x)).toBe(true); expect(x).toBeGreaterThanOrEqual(0); } });
});

describe('the swing of the lagoon, for the ear', () => {
  const run = (s: Slosh, seconds: number, push: (t: number) => number) => { const hits: number[] = []; for (let t = 0; t < seconds; t += DT) { const h = s.step(DT, push(t)); if (h) hits.push(h); } return hits; };
  it('is silent at rest and for a slow drag', () => { const s = new Slosh(); expect(run(s, 10, (t) => 0.4 * Math.sin(t * 0.9))).toEqual([]); expect(s.energy).toBeLessThan(0.12); });
  it('laps left and right in turn after a shove, ever softer, then stops', () => { const s = new Slosh(), h = run(s, 20, (t) => (t < 0.35 ? 9 : 0)); expect(h.length).toBeGreaterThan(2); expect(h.length).toBeLessThan(12); h.slice(1).forEach((v, i) => { expect(v * h[i]!).toBeLessThan(0); expect(Math.abs(v)).toBeLessThanOrEqual(Math.abs(h[i]!)); }); expect(s.energy).toBeLessThan(0.02); });
  it('never laps faster than twice a second, however hard it is shaken', () => { const s = new Slosh(); expect(run(s, 10, (t) => 20 * Math.sign(Math.sin(t * 40))).length).toBeLessThanOrEqual(22); expect(s.energy).toBeLessThanOrEqual(1); });
  it('forgets everything on reset', () => { const s = new Slosh(); run(s, 1, () => 9); s.still(); expect(s.energy).toBe(0); expect(s.step(DT, 0)).toBe(0); });
});
