import { describe, expect, it } from 'vitest';
import { Drifter, folderSide, TETHER } from '../src/core/drift';
import { computeLayout, FOLDER_W } from '../src/core/layout';
const DT = 1 / 120, sizes = [[1440, 900], [2560, 1080], [390, 844], [820, 1180]] as const;
describe('floating folders', () => {
  it('stay put on a dry desk, whatever they are told about currents', () => { const d = new Drifter({ x: 1, z: 1, ry: 0.2, s: 1 }, 0); d.feel(0.004, 1, 1); for (let t = 0; t < 10; t += DT) d.step(DT, false, false); expect(Math.hypot(d.x - 1, d.z - 1)).toBeLessThan(1e-3); expect(d.lift).toBe(0); expect(Math.abs(d.roll) + Math.abs(d.pitch)).toBeLessThan(1e-6); });
  it('drift where the water goes, within the tether, facing us, and never sink', () => {
    for (const [w, h] of sizes) computeLayout(w, h).folders.forEach((spot, i) => { for (const [u, v] of [[0.5, 0.2], [-0.8, 0.1], [0.05, 0.02], [3, 3]] as const) {
      const d = new Drifter(spot, i), most = { far: 0, yaw: 0, sunk: 0, roll: 0, pitch: 0 }; // the worst of every step, checked once: a million expects take seconds
      for (let t = 0; t < 30; t += DT) { d.feel(0.05, u, v); d.step(DT, false, false); most.far = Math.max(most.far, Math.hypot(d.x - spot.x, d.z - spot.z)); most.yaw = Math.max(most.yaw, Math.abs(d.yaw)); most.sunk = Math.max(most.sunk, -d.lift); most.roll = Math.max(most.roll, Math.abs(d.roll)); most.pitch = Math.max(most.pitch, Math.abs(d.pitch)); }
      expect(most.far).toBeLessThanOrEqual(TETHER + 1e-9); expect(most.yaw).toBeLessThan(0.75); expect(most.sunk).toBeLessThanOrEqual(0); expect(most.roll).toBeLessThan(0.16); expect(most.pitch).toBeLessThan(0.2); expect(Number.isFinite(d.x + d.z + d.yaw)).toBe(true);
      if (u > 0.4) expect(d.x).toBeGreaterThan(spot.x + 0.02);
    } });
  });
  it('stay in view and apart', () => { for (const [w, h] of sizes) { const l = computeLayout(w, h); l.folders.forEach((a, i) => { for (const b of l.folders.slice(i + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(FOLDER_W * 0.9); }); } });
  it('stay whole on screen in a strong outward current', () => { for (const [w, h] of sizes) { const l = computeLayout(w, h); l.folders.forEach((s, i) => { const d = new Drifter(s, i, folderSide(l, s)), at = Math.max(folderSide(l, s), Math.abs(s.x)); let far = 0; for (let t = 0; t < 12; t += DT) { d.feel(0.06, 1.2 * Math.sign(s.x || 1), 0); d.step(DT, false, false); far = Math.max(far, Math.abs(d.x)); } expect(far).toBeLessThanOrEqual(at + 1e-9); expect(Math.abs(s.x)).toBeLessThan(folderSide(l, s) + 0.12); }); } });
  it('are back in their places two seconds after a reset', () => { const d = new Drifter({ x: 0, z: 1, ry: 0.2, s: 1 }, 1); for (let t = 0; t < 12; t += DT) { d.feel(0.05, 0.7, 0.3); d.step(DT, false, false); } expect(Math.hypot(d.x, d.z - 1)).toBeGreaterThan(0.08); for (let t = 0; t < 2; t += DT) d.step(DT, true, false); expect(Math.hypot(d.x, d.z - 1)).toBeLessThan(0.003); expect(Math.abs(d.yaw - 0.2)).toBeLessThan(0.003); expect(d.lift).toBeLessThan(0.001); });
});
