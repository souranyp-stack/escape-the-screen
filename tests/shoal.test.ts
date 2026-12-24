import { describe, expect, it } from 'vitest';
import { computeLip } from '../src/core/breach';
import { computeLayout } from '../src/core/layout';
import { poolZone, Shoal } from '../src/core/shoal';
import { Wildlife, shoalUniforms } from '../src/world/wildlife';
import type { Terrain } from '../src/world/terrain';

const DT = 1 / 120, layouts = { desktop: computeLayout(1440, 900), phone: computeLayout(390, 844) };
const sea = { height: (x: number) => -0.3 * Math.max(x, 0) } as unknown as Terrain;

describe.each(Object.entries(layouts))('fish, %s', (_, l) => {
  const make = () => new Wildlife(l, sea, shoalUniforms(), shoalUniforms());
  it('stay in their patch of water and never beat a tail without moving', () => {
    const s = new Shoal([0.2, 0.12, 0.12], { x: 2, z: 1.3, rx: 1.2, rz: 0.4 }, () => 0.026, 3);
    for (let t = 0; t < 40; t += DT) { s.step(DT, t > 20 && t < 21 ? 1 : 0); for (const f of s.fish) { expect(Math.abs(f.x - 2)).toBeLessThan(2.1); expect(Math.abs(f.z - 1.3)).toBeLessThan(1.1); expect(f.sway).toBeLessThan(0.06 + 0.05 * (f.speed / f.length)); } }
  });
  it('one leaps, once: gravity alone carries it, and it lands in water beside the fall', () => {
    const w = make(); w.arrive(0); w.wet = { from: 0.05, to: 0.045 }; let jumps = 0, was: string = w.leap.phase, high = 0, air = 0; const rings: number[] = []; let vy = NaN;
    for (let t = 0; t < 12; t += DT) {
      const s = w.step(DT, 0, 0, false, t > 2); if (s?.ring) rings.push(s.ring);
      if (w.leap.phase === 'air') { if (was !== 'air') { jumps++; vy = NaN; } if (!Number.isNaN(vy)) expect((w.leap.v.y - vy) / DT).toBeCloseTo(-9.81, 3); vy = w.leap.v.y; high = Math.max(high, w.leap.p.y); air += DT; expect(w.pool.fish[0]!.seen).toBe(0); }
      was = w.leap.phase;
    }
    const p = computeLip(l), z = w.leap.to; expect(jumps).toBe(1); expect(rings).toEqual([0.5, 1]); expect(high).toBeGreaterThan(0.6); expect(high).toBeLessThan(1.25); expect(air).toBeGreaterThan(0.6); expect(air).toBeLessThan(1);
    expect(Math.abs(w.leap.p.x - z.x)).toBeLessThan(0.03); expect(z.x > p.x1 || z.x < p.x0).toBe(true); expect(Math.abs(z.x)).toBeLessThan(l.view.right - 0.2);
  });
  it('none leaps on to a dry desk', () => { const w = make(); w.arrive(0); w.wet = { from: 0.05, to: 0.01 }; for (let t = 0; t < 8; t += DT) w.step(DT, 0, 0, false, true); expect(w.leap.phase).toBe('waiting'); });
  it('all leave the pool before it is empty', () => { const w = make(); w.arrive(0); for (let t = 0; t < 4; t += DT) w.step(DT, 0, 0, false, false); expect(w.pool.fish.every((f) => f.seen === 1)).toBe(true); for (let t = 0; t < 0.4; t += DT) w.step(DT, 0, 0, true, false); expect(w.pool.fish.every((f) => f.seen === 0)).toBe(true); });
  it('keep clear of the folders', () => { for (const z of [poolZone(l, 0, 0), poolZone(l, 0, 1)]) for (const f of l.folders) expect(((f.x - z.x) / (z.rx + 0.36)) ** 2 + ((f.z - z.z) / (z.rz + 0.1)) ** 2).toBeGreaterThan(1); });
});
