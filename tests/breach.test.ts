import { describe, expect, it } from 'vitest';
import { bend, computeLip, ease, LIP_DROP, Reservoir, Strain, weir } from '../src/core/breach';
import { computeLayout } from '../src/core/layout';
import { EscapeMachine, type EscapeState } from '../src/core/machine';
import { WindowBody } from '../src/interaction/windowBody';
import { LIP } from '../src/world/spillShaders';

const layout = computeLayout(1440, 900), lip = computeLip(layout), DT = 1 / 120;
const run = (r: Reservoir, seconds: number, open = 1, draining = false) => { for (let t = 0; t < seconds - 1e-9; t += DT) r.step(DT, open, draining); };

describe('the bent corner', () => {
  it('leaves the frame untouched when shut, and stays joined to it at the seam when open', () => {
    expect(bend(lip, 0, [lip.x1 - 0.3, lip.sill, 0])).toEqual([lip.x1 - 0.3, lip.sill, 0]);
    const seam = bend(lip, 1, [lip.x0, lip.sill, 0]);
    seam.forEach((v, i) => expect(v).toBeCloseTo([lip.x0, lip.sill, 0][i]!, 6));
  });
  it('sinks steadily below still water', () => {
    expect(ease(lip, lip.x0)).toBe(0);
    expect(ease(lip, lip.x0 + lip.ramp)).toBeGreaterThan(0.9);
    expect(LIP_DROP * ease(lip, lip.x1 - 0.2)).toBeGreaterThan(lip.over);
    expect(lip.over).toBeGreaterThan(0); // shut, nothing leaks
  });
  it('is the same lip in the shaders', () => {
    // Runs the shader's own text as JavaScript.
    const js = LIP.replace(/^uniform.*$/gm, '').replace(/float (\w+)\(([^)]*)\)/g, (_, n: string, a: string) => `function ${n}(${a.replace(/float /g, '')})`)
      .replace(/\bfloat /g, 'let ').replace(/\b(sin|sqrt|pow|min|max)\(/g, 'Math.$1(').replace(/(^|[^\w.])\.(\d)/g, '$10.$2').replace(/(\d)\.(?!\d)/g, '$1.0');
    const u = { uLip: { x: lip.x0, y: lip.x1, z: lip.ramp, w: lip.sill }, uGive: { x: lip.drop, y: lip.over, z: 1 }, clamp: (v: number, a: number, b: number) => Math.min(Math.max(v, a), b) };
    const gl = new Function(...Object.keys(u), `${js}; return { give, weir, outlet };`)(...Object.values(u)) as { give(x: number): number; weir(h: number, g: number): number; outlet(x: number, e: number, h: number, s: number): number };
    for (let x = lip.x0 - 0.2; x < lip.x1; x += 0.05) expect(gl.give(x)).toBeCloseTo(ease(lip, x), 6);
    for (const [h, g] of [[0.05, 0.18], [0.12, 0.18], [0.3, 0.18], [0.5, 0.02], [-0.1, 0.18], [0.1, 0]] as const) expect(gl.weir(h, g)).toBeCloseTo(weir(h, g), 6);
    expect(gl.outlet(lip.x0 - 0.1, 1, 1, 1)).toBe(0);
  });
  it('pours harder with more water behind it, and never when shut or dry', () => {
    expect(weir(0.1, 0)).toBe(0); expect(weir(0, 0.1)).toBe(0);
    let was = 0; for (let h = 0.01; h < 0.6; h += 0.01) { const q = weir(h, 0.18); expect(q).toBeGreaterThanOrEqual(was); was = q; }
  });
});

describe('the books', () => {
  it('never lose water: poured out = on the desk + run off', () => {
    const r = new Reservoir(lip);
    run(r, 12); expect(r.out).toBeGreaterThan(0.3); expect(r.out).toBeCloseTo(r.pool + r.run, 6);
    run(r, 2, 0, true); expect(r.out).toBeCloseTo(r.pool + r.run, 6); expect(r.pool).toBeLessThan(0.03);
  });
  it('pour nothing while the corner is shut', () => { const r = new Reservoir(lip); run(r, 5, 0); expect(r.out).toBe(0); expect(r.fall).toBe(0); });
  it('start with a rush, then settle within 20 s with the lagoon barely lower', () => {
    const r = new Reservoir(lip); let peak = 0, at = 0;
    for (let i = 1; i < 60 * 120 && !at; i++) { r.step(DT, 1, false); peak = Math.max(peak, r.flow); if (r.steady) at = i * DT; }
    expect(at).toBeGreaterThan(6); expect(at).toBeLessThan(20);
    expect(peak).toBeGreaterThan(3 * r.flow); expect(r.fall).toBeGreaterThan(0.02); expect(r.fall).toBeLessThan(0.1);
    r.clear(); expect([r.fall, r.flow, r.out, r.pool, r.run]).toEqual([0, 0, 0, 0, 0]); expect(r.steady).toBe(false);
  });
});

describe('breaking it by force', () => {
  const feel = (path: (t: number) => number, seconds: number) => {
    const b = new WindowBody(layout), s = new Strain(); let gave = 0, top = 0;
    b.dragging = true;
    for (let t = 0; t < seconds; t += DT) { b.aim(path(t), layout.home.y); b.step(DT); if (s.step(DT, Math.hypot(b.ax, b.ay)) && !gave) gave = t; top = Math.max(top, s.level); }
    return { gave, top };
  };
  it('a slow drag never does it, however long', () => { expect(feel((t) => 1.2 * Math.sin(t * 1.6), 60)).toEqual({ gave: 0, top: 0 }); });
  it('one quick move only loosens it', () => { const r = feel((t) => (t < 0.5 ? 0 : Math.min(1.2, (t - 0.5) * 8)), 4); expect(r.gave).toBe(0); expect(r.top).toBeGreaterThan(0.1); });
  it('shaking it hard does, in a few seconds', () => { const r = feel((t) => 0.9 * Math.sin(t * 2 * Math.PI * 2), 8); expect(r.gave).toBeGreaterThan(0.5); expect(r.gave).toBeLessThan(5); });
  it('one long push counts once: it must ease off before it can count again', () => {
    const s = new Strain(); s.step(DT, 80); const once = s.level;
    for (let i = 0; i < 60; i++) s.step(DT, i % 2 ? 80 : 40); // chatters above the low mark
    expect(s.level).toBeLessThanOrEqual(once);
    s.step(DT, 5); s.step(DT, 80); expect(s.level).toBeGreaterThan(once);
  });
  it('forgets, and ignores jolts for a moment after a reset', () => {
    const s = new Strain(); s.step(DT, 80); for (let i = 0; i < 1800; i++) s.step(DT, 0); expect(s.level).toBeLessThan(0.01);
    s.rest(1); s.step(DT, 80); expect(s.level).toBe(0);
    const j = new Strain(); j.excuse(); j.step(DT, 80); expect(j.level).toBe(0); // a stalled page is not a throw
  });
});

describe('the whole story', () => {
  it('runs in order, cannot be restarted part way, and can be reset from anywhere', () => {
    const path: EscapeState[] = ['STRAINING', 'BREACHING', 'FLOODING', 'SETTLED'];
    for (let n = 1; n <= path.length; n++) {
      const m = new EscapeMachine(); for (const s of path.slice(0, n)) { expect(m.go(s)).toBe(true); expect(m.go('STRAINING')).toBe(false); }
      expect(m.go('RESETTING')).toBe(true); expect(m.go('RESETTING')).toBe(false); expect(m.go('STRAINING')).toBe(false); expect(m.go('SEALED')).toBe(true);
    }
  });
});
