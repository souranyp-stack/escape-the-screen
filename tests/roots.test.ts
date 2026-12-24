import { describe, expect, it } from 'vitest';
import { computeLayout } from '../src/core/layout';
import { frameDistance, PRESS, RootSystem, type V3 } from '../src/core/roots';

const layouts = { desktop: computeLayout(1440, 900), wide: computeLayout(1920, 1080), phone: computeLayout(390, 844) };
const at = (x: number, y: number) => ({ x, y, yaw: 0, roll: 0 });
/** Deepest any root sinks into the frame or the desk, as a share of its own radius (only parts outside the glass). */
const sunk = (s: RootSystem, l: typeof layouts.desktop, q: ReturnType<typeof at>) => {
  let worst = { by: 0, who: '' }; const back = RootSystem.back(q);
  for (const r of s.strands) for (let d = 0.06; d < r.spec.len; d += 0.02) {
    const p = r.point(d), rad = r.rad[Math.round(d / r.gap)]!, local = back(p) as V3; if (local[2] < -0.10) continue;
    const by = Math.max(rad - frameDistance(l, local), rad - p[1]) / rad;
    if (r.spec.from && d < 0.16) continue; // still inside its parent
    if (by > worst.by) worst = { by, who: `${r.spec.name} @${d.toFixed(2)} of ${r.spec.len.toFixed(2)}: ${local.map((v) => v.toFixed(3))}` };
  }
  return worst;
};

describe.each(Object.entries(layouts))('roots, %s', (_, l) => {
  it.each([0, 0.36, 0.62])('lie on what they cross without passing through it (window raised %f)', (up) => {
    const s = new RootSystem(l), q = at(0, Math.min(l.home.y + up, l.bounds.maxY)); s.rest(q);
    const w = sunk(s, l, q); expect(w.by, w.who).toBeLessThan(0.36);
  });
  it('touch the desk, and stay on it to the tip', () => {
    const s = new RootSystem(l), q = at(0, l.home.y + 0.2); s.rest(q);
    for (const r of s.strands.filter((k) => k.spec.desk && k.spec.len > 0.9 && k.spec.name !== 'third')) { const e = r.pos[r.n - 1]!; expect(e[1], r.spec.name).toBeCloseTo(r.rad[r.n - 1]! * PRESS, 2); }
  });
  it('keep their length and stay out of the desk however the window is thrown', () => {
    const s = new RootSystem(l), b = l.bounds; let q = at(0, l.home.y); s.rest(q); let stretch = 0, low = 0, bad = 0;
    for (let t = 0; t < 4; t += 1 / 120) {
      const k = Math.min(1, t * 2); q = { x: k * b.maxX * Math.sin(t * 5), y: l.home.y + k * (b.maxY - l.home.y) * (0.5 + 0.5 * Math.sin(t * 7)), yaw: 0.05 * Math.sin(t * 5), roll: 0.02 * Math.sin(t * 9) };
      s.step(1 / 120, q);
      for (const r of s.strands) { let total = 0; for (let i = 1; i < r.n; i++) { const a = r.pos[i - 1]!, c = r.pos[i]!; if (!Number.isFinite(c[0] + c[1] + c[2])) bad++; total += Math.hypot(c[0] - a[0], c[1] - a[1], c[2] - a[2]); low = Math.min(low, c[1]); } stretch = Math.max(stretch, total / r.spec.len); }
    }
    expect(bad).toBe(0); expect(low).toBeGreaterThan(-1e-6); expect(stretch).toBeLessThan(1.25);
  });
  it('come to rest again, so drawing can stop', () => {
    const s = new RootSystem(l); s.rest(at(0, l.home.y)); for (let i = 0; i < 60; i++) s.step(1 / 120, at(i / 120, l.home.y)); for (let i = 0; i < 480; i++) s.step(1 / 120, at(0.5, l.home.y));
    expect(s.quick).toBeLessThan(4e-3);
  });
  it('lie smooth while the window sinks', () => {
    const s = new RootSystem(l), y1 = l.home.y + 0.36; s.grown = 1; s.rest(at(0, y1)); let worst = 0;
    for (let i = 0; i < 120; i++) { const t = i / 120, k = t * t * (3 - 2 * t); s.step(1 / 120, at(0, y1 - 0.36 * k)); if (i % 10) continue;
      for (const q of s.strands) { // turning back and forth from one point to the next is what a corkscrew looks like
        let zig = 0; for (let j = q.held + 2; j < q.n - 2; j++) { const a = q.pos[j - 1]!, b = q.pos[j]!, c = q.pos[j + 1]!, d = q.pos[j + 2]!, u = (p: readonly number[], o: readonly number[]) => (o[0]! - p[0]!) , w = (p: readonly number[], o: readonly number[]) => (o[2]! - p[2]!); const t1 = u(a, b) * w(b, c) - w(a, b) * u(b, c), t2 = u(b, c) * w(c, d) - w(b, c) * u(c, d), g = q.gap * q.gap; if (t1 * t2 < 0) zig += Math.min(Math.abs(t1), Math.abs(t2)) / g; }
        worst = Math.max(worst, zig / q.n); } }
    expect(worst).toBeLessThan(0.05);
  });
  it('cost little to simulate', () => {
    const s = new RootSystem(l); s.rest(at(0, l.home.y)); for (let i = 0; i < 200; i++) s.step(1 / 120, at(Math.sin(i / 30), l.home.y));
    const t = performance.now(); for (let i = 0; i < 240; i++) s.step(1 / 120, at(Math.sin(i / 30), l.home.y)); const ms = (performance.now() - t) / 240;
    console.log(`${s.strands.reduce((n, k) => n + k.n, 0)} points, ${ms.toFixed(3)} ms a step`); expect(ms).toBeLessThan(2);
  });
  it('grow from nothing to full length without ever shrinking', () => {
    for (const r of new RootSystem(l).strands) { let was = 0; for (let g = 0; g <= 1.0001; g += 0.02) { const v = RootSystem.reach(r.spec, g); expect(v).toBeGreaterThanOrEqual(was); was = v; } expect(was).toBeCloseTo(r.spec.len, 3); }
  });
});
