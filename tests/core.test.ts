import { Vector3 } from 'three';
import { clumpGeometry, frondGeometry, leafGeometry, tubeGeometry, tuftGeometry } from '../src/world/flora';
import { createTerrain } from '../src/world/terrain';
import { describe, expect, it } from 'vitest';
import { FixedClock } from '../src/core/clock';
import { computeLayout, FOLDER_H, FOLDER_W } from '../src/core/layout';
import { EscapeMachine } from '../src/core/machine';
import { chooseTier, lightAssets, QualityGovernor, TIERS } from '../src/core/quality';
import { seeded } from '../src/core/random';
import { CAMERA_Z, GLASS_Z } from '../src/core/layout';
import { computeTank, depthAt, FAR, GRAVITY, MAX_SPEED, WAVE_DEPTH, waterPush } from '../src/core/tank';
import { WindowBody } from '../src/interaction/windowBody';

const SIZES: [number, number][] = [[1440, 900], [1920, 1080], [390, 844], [360, 640], [768, 1024], [844, 390], [1024, 768], [2560, 1080]];

describe('clock', () => {
  it('takes the same number of steps at 30, 60 and 144 fps', () => {
    const run = (fps: number) => { const c = new FixedClock(120); let n = 0; for (let i = 0; i < fps * 2; i++) n += c.advance(1 / fps, () => {}); return n; };
    expect(Math.abs(run(60) - run(30))).toBeLessThanOrEqual(1);
    expect(Math.abs(run(144) - run(30))).toBeLessThanOrEqual(1);
  });
  it('drops long gaps instead of replaying them', () => {
    expect(new FixedClock(120, 0.1).advance(30, () => {})).toBe(12);
  });
});

describe.each(SIZES)('layout %i x %i', (w, h) => {
  const l = computeLayout(w, h);
  it('keeps the window on screen everywhere it can be dragged', () => {
    const { bounds: b, win, view } = l;
    expect(b.minX - win.w / 2).toBeGreaterThanOrEqual(view.left - 1e-9);
    expect(b.maxX + win.w / 2).toBeLessThanOrEqual(view.right + 1e-9);
    expect(b.maxY + win.h / 2).toBeLessThanOrEqual(view.top + 1e-9);
    expect(b.minY - win.h / 2).toBeGreaterThan(0);
    expect(l.home.y).toBeGreaterThanOrEqual(b.minY);
    expect(l.home.y).toBeLessThanOrEqual(b.maxY);
  });
  it('keeps folders in shot and clear of the window at full swing', () => {
    const swing = Math.sin(0.07) * l.win.w / 2; // furthest a turned window reaches forward
    for (const f of l.folders) {
      expect(f.z - Math.abs(Math.sin(f.ry)) * FOLDER_W / 2 - 0.13 * FOLDER_H).toBeGreaterThan(swing);
      const near = 8.5 / (8.5 - f.z);
      expect((Math.abs(f.x) + FOLDER_W * f.s / 2) * near).toBeLessThan(l.view.right);
    }
  });
  it('rests the waterline just under the lip of the sill, so no cut edge shows', () => {
    const sill = l.opening.y - l.opening.h / 2;
    expect(l.waterY).toBeLessThan(sill);
    expect(l.waterY).toBeGreaterThan(sill - 0.1); // near enough for a wave to top it
  });
  it('keeps rail controls apart and inside the frame', () => {
    const { title, sound, reset, release } = l.controls;
    const row = [title, sound, reset, release];
    for (let i = 1; i < row.length; i++) expect(row[i]!.x - row[i]!.w / 2).toBeGreaterThan(row[i - 1]!.x + row[i - 1]!.w / 2);
    expect(release.x + release.w / 2).toBeLessThan(l.win.w / 2);
    expect(title.w * l.ppu).toBeGreaterThan(90);
  });
});

describe('window body', () => {
  const l = computeLayout(1440, 900);
  const shake = () => {
    const b = new WindowBody(l), rnd = seeded(7); b.dragging = true;
    let peak = 0;
    for (let i = 0; i < 1200; i++) { if (i % 12 === 0) b.aim((rnd() - 0.5) * 9, l.home.y + (rnd() - 0.5) * 6); b.step(1 / 120); peak = Math.max(peak, Math.abs(b.push.x)); }
    return { b, peak };
  };
  it('is deterministic', () => { expect(shake().b.sample(1)).toEqual(shake().b.sample(1)); });
  it('never leaves its limits and never pushes the water harder than allowed', () => {
    const { b, peak } = shake();
    expect(b.x).toBeGreaterThanOrEqual(l.bounds.minX); expect(b.x).toBeLessThanOrEqual(l.bounds.maxX);
    expect(peak).toBeGreaterThan(5); expect(peak).toBeLessThan(12.3);
  });
  it('pushes the water back when it sets off and forward when it stops, then leaves it alone', () => {
    const b = new WindowBody(l); b.dragging = true; b.aim(1.2, l.home.y);
    for (let i = 0; i < 6; i++) b.step(1 / 120);
    expect(b.push.x).toBeLessThan(-3);
    let fwd = 0; for (let i = 0; i < 40; i++) { b.step(1 / 120); fwd = Math.max(fwd, b.push.x); }
    expect(fwd).toBeGreaterThan(3);
    for (let i = 0; i < 600; i++) b.step(1 / 120);
    expect(Math.abs(b.push.x)).toBeLessThan(1e-3); expect(b.x).toBeCloseTo(1.2, 3);
  });
  it('hardly pushes when moved slowly', () => {
    const b = new WindowBody(l); b.dragging = true; let peak = 0;
    for (let i = 0; i < 480; i++) { b.aim(i / 480, l.home.y); b.step(1 / 120); peak = Math.max(peak, Math.abs(b.push.x)); }
    expect(peak).toBeLessThan(1.2);
  });
  it('does not push at all when motion is reduced', () => {
    const b = new WindowBody(l); b.calm = true; b.dragging = true; b.aim(1, l.home.y); b.nudge(-20);
    for (let i = 0; i < 60; i++) b.step(1 / 120);
    expect([b.roll, b.yaw, b.push.x + 0, b.push.z, b.push.g]).toEqual([0, 0, 0, 0, GRAVITY]);
  });
});

describe('water tank', () => {
  const t = createTerrain(), shore = (d: number) => t.shoreX(-d);
  it.each(SIZES)('is cut to the frame at %i x %i, with beach to spare', (w, h) => {
    const l = computeLayout(w, h);
    for (const q of Object.values(TIERS)) {
      const k = computeTank(l, q.tank, shore);
      expect(k.xi1).toBeCloseTo(l.opening.w / 2, 9);                       // the wall is the inside of the frame
      expect(k.shear).toBeCloseTo(k.xi1 / (CAMERA_Z - GLASS_Z), 9);        // and runs back along the line of sight
      expect(depthAt(k, 0)).toBe(0); expect(depthAt(k, 1)).toBeCloseTo(FAR, 9);
      for (let d = 0; d < FAR - 1; d += 0.5) expect(k.xi0 + k.shear * d).toBeLessThan(shore(d) + l.shoreShift - 0.5);
    }
  });
  it.each(SIZES)('stays inside the stability limit at %i x %i', (w, h) => {
    for (const q of Object.values(TIERS)) {
      const k = computeTank(computeLayout(w, h), q.tank, shore);
      expect(k.limit).toBeGreaterThan(MAX_SPEED + 0.6 * Math.sqrt(GRAVITY * WAVE_DEPTH)); // racing water is thin
      expect(k.limit).toBeGreaterThan(1.5 * Math.sqrt(GRAVITY * WAVE_DEPTH));
    }
  });
  it('limits every push, in both directions alike', () => {
    for (const a of [1, 40, 260, 1e6]) { const p = waterPush(a, a, 0), n = waterPush(-a, -a, 0); expect(p.x).toBeCloseTo(-n.x, 9); expect(Math.abs(p.x)).toBeLessThanOrEqual(12); expect(n.g).toBeGreaterThan(4); }
  });
});

describe('state and quality', () => {
  it('ignores repeated release and always finds its way back', () => {
    const m = new EscapeMachine();
    expect(m.go('STRAINING')).toBe(true); expect(m.go('STRAINING')).toBe(false);
    expect(m.go('RESETTING')).toBe(true); expect(m.go('STRAINING')).toBe(false); expect(m.go('SEALED')).toBe(true);
  });
  it('keeps quality when the browser is only throttled', () => {
    const g = new QualityGovernor(TIERS.high); let probes = 0;
    for (let i = 0; i < 2000; i++) g.sample(66, () => { probes++; return 5; });
    expect(g.tier.name).toBe('high');
    expect(probes).toBeLessThan(6);
  });
  it('gives up sharpness before detail, only after sustained slowness, and never climbs back', () => {
    const g = new QualityGovernor(TIERS.high), slow = () => 30, seen: string[] = [];
    for (let i = 0; i < 90; i++) g.sample(40, slow);
    expect([g.tier.name, g.scale]).toEqual(['high', 1]);
    for (let i = 0; i < 900; i++) if (g.sample(40, slow)) seen.push(`${g.tier.name} ${g.scale}`);
    expect(seen).toEqual(['high 0.84', 'high 0.7', 'medium 0.84', 'low 1']);
    for (let i = 0; i < 500; i++) g.sample(8, slow);
    expect(g.tier.name).toBe('low');
  });
  it('sends the lighter files to phones and to anyone saving data, and to nobody else', () => {
    const env = { coarse: true, side: 390, saveData: false };
    expect(lightAssets(env)).toBe(true); expect(lightAssets({ ...env, side: 820 })).toBe(false); expect(lightAssets({ ...env, coarse: false })).toBe(false); // phone, tablet, small window on a computer
    expect(lightAssets({ coarse: false, side: 1080, saveData: true })).toBe(true); expect(lightAssets({ ...env, override: 'full' })).toBe(false); expect(lightAssets({ coarse: false, side: 1080, saveData: false, override: 'lite' })).toBe(true);
  });
  it('notices when every other frame is dropped, and leaves a steady 60 alone', () => {
    const a = new QualityGovernor(TIERS.high), b = new QualityGovernor(TIERS.high), slow = () => 20;
    for (let i = 0; i < 120; i++) { a.sample(i % 2 ? 16.7 : 33.3, slow); b.sample(i % 20 ? 16.7 : 33.3, slow); }
    for (let i = 0; i < 2000; i++) a.sample(i % 2 ? 16.7 : 33.3, slow);
    expect([a.tier.name, a.scale]).toEqual(['high', 0.7]); // softer, but every leaf still there
    expect(b.scale).toBe(1);
    const m = new QualityGovernor(TIERS.medium); for (let i = 0; i < 120; i++) m.sample(40, slow);
    expect([m.tier.name, m.scale]).toEqual(['low', 1]);
    expect(chooseTier({ coarse: true, cores: 8 }).name).toBe('medium');
    expect(chooseTier({ coarse: false, cores: 12, override: 'low' }).name).toBe('low');
  });
});

describe('island', () => {
  const t = createTerrain(), sill = 0.05; // lagoon space: how far the sill stands above still water
  it('never lifts sand far enough above the sill to show a cut bank', () => {
    for (let x = -4; x <= 4; x += 0.1) expect(t.height(x, 0)).toBeLessThan(sill + 0.02);
  });
  it('is dry on the left, sea on the right, and falls away steadily into deep water', () => {
    expect(t.height(-3, -3)).toBeGreaterThan(0.1);
    expect(t.height(3, -3)).toBeLessThan(-0.4);
    expect(t.inland(-3, -3)).toBeGreaterThan(0); expect(t.inland(3, -3)).toBeLessThan(0);
    expect(t.height(9, -14)).toBeLessThan(t.height(4, -14));
  });
  it('grows the same plants every time, with sound geometry', () => {
    const make = () => [frondGeometry({ seed: 70, leaflets: 40, seg: 3, bend: 1, hang: 0.4 }), clumpGeometry(31, 200, 0.1), tuftGeometry(51, 10, 0.03), leafGeometry(),
      tubeGeometry([new Vector3(), new Vector3(0.3, 0.4, 0), new Vector3(1, 0.5, 0.2)], 0.1, 0.02, 3)];
    make().forEach((g, i) => {
      const p = g.getAttribute('position'), n = g.getAttribute('normal'), ix = g.index!;
      expect(Array.from(p.array)).toEqual(Array.from(make()[i]!.getAttribute('position').array));
      expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
      for (let k = 0; k < ix.count; k++) expect(ix.getX(k)).toBeLessThan(p.count);
      for (let k = 0; k < n.count; k += 7) expect(Math.hypot(n.getX(k), n.getY(k), n.getZ(k))).toBeCloseTo(1, 3);
    });
  });
  it('keeps a frond within one length, so crowns stay the size they are planted at', () => {
    const g = frondGeometry({ seed: 72, leaflets: 60, seg: 4, bend: 1.45, hang: 0.72 }); g.computeBoundingSphere();
    expect(g.boundingSphere!.radius).toBeLessThan(0.75);
  });
});
