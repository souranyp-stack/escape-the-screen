import { describe, expect, it } from 'vitest';
import { Strain } from '../src/core/breach';
import { computeLayout } from '../src/core/layout';
import { BEATS, SHOT, Story } from '../src/core/story';
import { WindowBody } from '../src/interaction/windowBody';
const DT = 1 / 120;
/** The story with a real window on its spring and the real strain, and a stand-in for the tweens. */
function play(w: number, h: number, calm = false, pace = BEATS) {
  const l = computeLayout(w, h), b = new WindowBody(l), s = new Story(l, calm, pace), strain = new Strain(), log: string[] = []; b.calm = calm; let st = 'SEALED', since = 0, by = '', far = 0, t = 0, early = 0;
  for (; t < 60; t += DT) {
    const f = s.step(DT, st); since += DT; const go = (n: string) => { st = n; since = 0; log.push(`${n}@${t.toFixed(1)}`); };
    if (f.act === 'end') break;
    if (f.act === 'force') { by = 'force'; go('STRAINING'); } if (f.act === 'reset') go('RESETTING');
    b.dragging = f.held; b.aim(f.x, f.y); b.step(DT); far = Math.max(far, Math.abs(b.x - l.home.x));
    if (st === 'SEALED' && s.out < 0 && !calm && strain.step(DT, Math.hypot(b.ax, b.ay))) { by = 'hand'; go('STRAINING'); }
    if (s.t < pace.shake) early = Math.max(early, strain.level);
    if (st === 'STRAINING' && since > 0.42) go('BREACHING'); else if (st === 'BREACHING' && since > 0.85) go('FLOODING'); else if (st === 'RESETTING' && since > 2.5) go('SEALED');
  }
  return { log, by, far, t, early, b, l };
}
describe('story', () => {
  for (const [w, h] of [[1440, 900], [1920, 1080], [2560, 1080], [390, 844], [1080, 1920]] as const) it(`runs from sealed to sealed at ${w} x ${h}`, () => {
    const r = play(w, h); console.log(`${w}x${h}: ${r.by}, ${r.t.toFixed(1)} s, ${r.log.join(' ')}`);
    expect(r.log.map((q) => q.split('@')[0])).toEqual(['STRAINING', 'BREACHING', 'FLOODING', 'RESETTING', 'SEALED']);
    expect(r.by).toBe('hand'); expect(r.early).toBeLessThan(0.05); expect(r.t).toBeGreaterThan(22); expect(r.t).toBeLessThan(30); expect(Math.hypot(r.b.x - r.l.home.x, r.b.y - r.l.home.y)).toBeLessThan(0.002);
  });
  it('is gentler, and still complete, with reduced motion', () => { const r = play(1440, 900, true); expect(r.by).toBe('force'); expect(r.far).toBeLessThan(0.4); expect(r.log.length).toBe(5); });
  for (const [w, h] of [[1920, 1080], [1080, 1920]] as const) it(`has a 20 second cut that keeps to the shot list at ${w} x ${h}`, () => {
    const r = play(w, h, false, SHOT), at = (n: string) => Number(r.log.find((q) => q.startsWith(n))!.split('@')[1]); console.log(`cut ${w}x${h}: ${r.by}, ${r.t.toFixed(2)} s, ${r.log.join(' ')}`);
    expect(at('BREACHING')).toBeGreaterThan(5.4); expect(at('BREACHING')).toBeLessThan(6.6); expect(at('RESETTING')).toBeCloseTo(17.6, 0); expect(r.t).toBeLessThan(20.3); expect(r.early).toBeLessThan(0.05);
  });
  it('plays the same way twice', () => { const a = play(1440, 900), b = play(1440, 900); expect(a.log).toEqual(b.log); expect(a.b.x).toBe(b.b.x); });
});
