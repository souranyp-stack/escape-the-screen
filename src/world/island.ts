import * as THREE from 'three';
import { seeded } from '../core/random';
import { ROOT_DOORS } from '../core/roots';
import { seat, type Assets, type Part } from './assets';
import { clumpGeometry, frondGeometry, leafGeometry, tubeGeometry, tuftGeometry } from './flora';
import type { Terrain } from './terrain';

export interface RockOptions { detail?: number; tide?: number; moss?: number; scale?: number; bump?: number; gain?: number }
export interface LeafOptions { gloss?: number; bump?: number; gain?: number; wind?: number }
export interface AddOptions { cast?: boolean; /** Joins the height map the water reads. */ solid?: boolean; /** Lies wholly under water: the sea draws it, so the mesh is only used for the height map. */ sunk?: boolean; leaf?: boolean; tints?: THREE.Color[] }
/** What the planting code may use. Lagoon supplies it. */
export interface Kit {
  assets: Assets; terrain: Terrain; /** Share of the foliage to plant, 0..1. */ detail: number;
  rock(map: THREE.Texture, normal: THREE.Texture | null, o?: RockOptions): THREE.RawShaderMaterial;
  leaf(map: THREE.Texture | null, normal: THREE.Texture | null, o?: LeafOptions): THREE.RawShaderMaterial;
  add(g: THREE.BufferGeometry, m: THREE.Material, at: THREE.Matrix4[], o?: AddOptions): THREE.InstancedMesh;
}

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const M = (p: THREE.Vector3, ry = 0, s: number | THREE.Vector3 = 1, rx = 0, rz = 0) =>
  new THREE.Matrix4().compose(p, new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')), typeof s === 'number' ? V(s, s, s) : s);
const C = (r: number, g: number, b: number) => new THREE.Color().setRGB(r, g, b, THREE.LinearSRGBColorSpace);

interface Spot { p: THREE.Vector3; n: THREE.Vector3 }
/** Picks points on a placed model where `keep` says plants could hold on. */
function scatter(g: THREE.BufferGeometry, at: THREE.Matrix4, count: number, seed: number, keep: (p: THREE.Vector3, n: THREE.Vector3) => boolean): Spot[] {
  const r = seeded(seed), pos = g.getAttribute('position'), ix = g.index!, tris = ix.count / 3, out: Spot[] = [];
  const a = V(0, 0, 0), b = V(0, 0, 0), c = V(0, 0, 0), n = V(0, 0, 0), sum = new Float32Array(tris); let total = 0;
  for (let i = 0; i < tris; i++) {
    a.fromBufferAttribute(pos, ix.getX(i * 3)); b.fromBufferAttribute(pos, ix.getX(i * 3 + 1)); c.fromBufferAttribute(pos, ix.getX(i * 3 + 2));
    total += n.crossVectors(b.sub(a), c.sub(a)).length(); sum[i] = total;
  }
  for (let tries = 0; out.length < count && tries < count * 40; tries++) {
    const want = r() * total; let lo = 0, hi = tris - 1; while (lo < hi) { const m = (lo + hi) >> 1; if (sum[m]! < want) lo = m + 1; else hi = m; }
    a.fromBufferAttribute(pos, ix.getX(lo * 3)).applyMatrix4(at); b.fromBufferAttribute(pos, ix.getX(lo * 3 + 1)).applyMatrix4(at); c.fromBufferAttribute(pos, ix.getX(lo * 3 + 2)).applyMatrix4(at);
    let u = r(), v = r(); if (u + v > 1) { u = 1 - u; v = 1 - v; }
    const p = a.clone().addScaledVector(b.sub(a), u).addScaledVector(c.sub(a), v); n.crossVectors(b, c).normalize();
    if (keep(p, n)) out.push({ p, n: n.clone() });
  }
  return out;
}

export function plantIsland(k: Kit): void {
  const { assets: { models, maps }, terrain } = k, r = seeded(902);
  const lay = (x: number, z: number, dy = 0) => V(x, terrain.height(x, z) + dy, z);
  const many = (n: number) => Math.max(1, Math.round(n * k.detail));
  const only = (p: Part[]) => p[0]!;

  // ---- rock ---------------------------------------------------------------------------------------
  const cliff = only(models.cliff), arch = only(models.arch), boulders = only(models.boulders);
  const cliffFit = seat(cliff.geometry, 1), archFit = seat(arch.geometry, 1), bouldersFit = seat(boulders.geometry, 1);
  const put = (fit: THREE.Matrix4, x: number, y: number, z: number, ry: number, w: number, tall = 1, flip = 1) => M(V(x, y, z), ry, V(w * flip, w * tall, w)).multiply(fit);

  const cliffs = [
    put(cliffFit, -8.2, 0.1, -12.6, 0.42, 9.6, 1.12),
    put(cliffFit, -3.4, 0.2, -22.4, 0.10, 9.0, 0.92, -1),
    put(cliffFit, -7.4, -0.25, -5.6, 0.9, 5.2, 1.5, -1),
  ];
  k.add(cliff.geometry, k.rock(cliff.map, cliff.normal, { detail: 0.85, scale: 1.1, tide: 0.32, moss: 0.40, gain: 1.5 }), cliffs.slice(0, 1), { solid: true });
  k.add(only(models['cliff-lo']).geometry, k.rock(cliff.map, cliff.normal, { detail: 0.85, scale: 1.1, tide: 0.32, moss: 0.40, gain: 1.5 }), cliffs.slice(1), { solid: true });

  const groups = [
    put(bouldersFit, -4.5, 0.15, -11.0, 0.35, 3.3),
    put(bouldersFit, 1.7, -0.45, -18.6, 0.15, 6.0, 0.95),
    put(bouldersFit, 3.5, -0.5, -23.2, -0.5, 6.0, 0.9),
    put(bouldersFit, -1.0, -0.42, -9.0, 2.7, 1.7, 0.95),
    put(bouldersFit, 1.9, -1.25, -7.4, 1.2, 2.6, 0.5),
    put(bouldersFit, 3.3, -1.55, -11.5, 4.1, 3.6, 0.5),
    put(bouldersFit, 0.75, -0.72, -4.1, 5.2, 1.0, 0.45),
  ];
  const lo = only(models['boulders-lo']).geometry, rocky = k.rock(boulders.map, boulders.normal, { detail: 0.8, scale: 1.5, tide: 0.30, moss: 0.35, gain: 1.22 });
  k.add(boulders.geometry, rocky, groups.slice(0, 2), { solid: true });
  k.add(lo, rocky, groups.slice(2, 4), { solid: true });
  k.add(lo, rocky, groups.slice(4), { solid: true, sunk: true });

  const archAt = [put(archFit, 28, -0.8, -122, 0.22, 36, 1.06)];
  k.add(arch.geometry, k.rock(arch.map, arch.normal, { detail: 0.7, scale: 0.10, tide: 1.7, moss: 0.4, gain: 1.65 }), archAt);
  const stack = [put(bouldersFit, 70, -2, -196, 0.3, 12, 1.15), put(bouldersFit, 12, -1.6, -104, 1.0, 5, 0.5), put(bouldersFit, 60, -1.6, -118, 2.0, 6, 0.55)];
  k.add(lo, k.rock(boulders.map, boulders.normal, { detail: 0.7, scale: 0.12, tide: 1.6, moss: 0.6, gain: 1.25 }), stack, { cast: false });

  // Loose stones along the wash and at the foot of the cliffs.
  const stones = models.stones, stoneMat = k.rock(stones[0]!.map, stones[0]!.normal, { detail: 0.5, scale: 1.3, tide: 0.12, moss: 0.1, gain: 3.2 });
  stones.forEach((s) => {
    const fit = seat(s.geometry, 1), at: THREE.Matrix4[] = [];
    for (let j = 0; j < 15; j++) {
      const z = -1 - r() ** 0.8 * 15, line = r() < 0.55; let x = -7 + r() * 9;
      if (line) { x = -6; while (terrain.inland(x, z) > 0.15 + r() * 0.5 && x < 3) x += 0.06; }
      if (terrain.inland(x, z) < -0.6) continue;
      const w = 0.05 + 0.24 * r() ** 3.2 + (line ? 0 : 0.02);
      at.push(M(lay(x, z, -w * 0.18), r() * 6.28, w, (r() - 0.5) * 0.5, (r() - 0.5) * 0.5).multiply(fit));
    }
    if (at.length) k.add(s.geometry, stoneMat, at);
  });

  // ---- the leaning palm ---------------------------------------------------------------------------
  const trunk = only(models.trunk), tb = trunk.geometry.boundingBox!;
  const fit = new THREE.Matrix4().makeTranslation(0, -tb.min.y, 0), h = tb.max.y - tb.min.y;
  const place = (p: THREE.Vector3, ry: number, tall: number, lean = 0) => M(p, ry, tall / h, 0, lean).multiply(fit);
  const tip = V(0, 0, 0); let nTip = 0; const pos = trunk.geometry.getAttribute('position');
  for (let i = 0; i < pos.count; i++) if (pos.getY(i) > tb.max.y - h * 0.045) { tip.x += pos.getX(i); tip.y += pos.getY(i); tip.z += pos.getZ(i); nTip++; }
  tip.divideScalar(nTip);
  const palm = place(lay(-3.75, -2.5, -0.10), 0, 3.75, -0.05);
  k.add(trunk.geometry, k.rock(trunk.map, trunk.normal, { detail: 0, tide: 0.05, moss: 0, gain: 2.4, bump: 1 }), [palm]);
  const crown = tip.clone().applyMatrix4(palm);

  // Four ages of frond, from the upright new ones to the old skirt.
  const fine = k.detail > 0.6;
  const ages = [[0.55, 0.15], [1.0, 0.42], [1.45, 0.72], [1.75, 0.98]].map(([bend, hang], i) => frondGeometry({ seed: 70 + i, leaflets: fine ? 78 : 52, seg: fine ? 5 : 3, bend: bend!, hang: hang! }));
  const far = [[0.75, 0.3], [1.35, 0.65], [1.8, 0.95]].map(([bend, hang], i) => frondGeometry({ seed: 80 + i, leaflets: 26, seg: 2, bend: bend!, hang: hang! }));
  const frondMat = k.leaf(null, null, { gloss: 1 });
  const crowns = (set: THREE.BufferGeometry[], list: { at: THREE.Vector3; len: number; n: number; lean?: THREE.Vector3 }[]) => {
    const at = set.map((): THREE.Matrix4[] => []), tints = set.map((): THREE.Color[] => []);
    for (const c of list) for (let i = 0; i < c.n; i++) {
      const age = (i + 0.5) / c.n, a = i * 2.39996 + r() * 0.35, up = 1.28 - 1.62 * age ** 0.9 + (r() - 0.5) * 0.16;
      const q = new THREE.Quaternion().setFromEuler(new THREE.Euler((r() - 0.5) * 0.5, -a, up, 'YXZ'));
      if (c.lean) q.premultiply(new THREE.Quaternion().setFromUnitVectors(V(0, 1, 0), c.lean));
      const v = Math.min(set.length - 1, Math.floor(age * set.length));
      at[v]!.push(new THREE.Matrix4().compose(c.at.clone().add(V(0, 0.05 * (1 - age), 0)), q, V(1, 1, 1).multiplyScalar(c.len * (0.72 + 0.36 * Math.sin(Math.PI * Math.min(1, age + 0.22))) * (0.92 + r() * 0.16))));
      tints[v]!.push(age > 0.93 ? C(0.24, 0.17, 0.055) : C(0.085 + 0.050 * age + r() * 0.03, 0.190 + r() * 0.04, 0.014 + r() * 0.008));
    }
    set.forEach((g, i) => { if (at[i]!.length) k.add(g, frondMat, at[i]!, { leaf: true, tints: tints[i]! }); });
  };
  crowns(ages, [{ at: crown, len: 2.75, n: 24, lean: V(0.34, 0.94, 0.05).normalize() }]);
  // Husks and nuts tucked under the crown.
  const nut = new THREE.SphereGeometry(1, 20, 14), bark = k.rock(maps.bark, maps['bark-n'], { detail: 0, tide: 0.05, moss: 0, gain: 0.55 });
  k.add(nut, bark, Array.from({ length: 7 }, (_, i) => M(crown.clone().add(V(Math.cos(i * 0.9) * 0.13, -0.10 - (i % 2) * 0.09, Math.sin(i * 0.9) * 0.13)), i, V(0.085, 0.105, 0.085))), { tints: Array.from({ length: 7 }, (_, i) => (i % 3 ? C(0.55, 0.62, 0.18) : C(0.8, 0.52, 0.25))) });

  // ---- palms further back -------------------------------------------------------------------------
  const barkFar = k.rock(maps.bark, maps['bark-n'], { detail: 0, tide: 0.05, moss: 0, gain: 0.75 });
  const small: { at: THREE.Vector3; len: number; n: number; lean?: THREE.Vector3 }[] = [];
  const grow = (x: number, y: number, z: number, tall: number, lean: number, len: number, dz = 0) => {
    const base = V(x, y, z), top = V(x + lean, y + tall, z + dz);
    k.add(tubeGeometry([base, V(x + lean * 0.25, y + tall * 0.4, z + dz * 0.3), V(x + lean * 0.65, y + tall * 0.78, z + dz * 0.7), top], 0.10 * tall ** 0.4, 0.055 * tall ** 0.4, Math.floor(x * 91 + 7000), 0.05, 8, 1.2), barkFar, [new THREE.Matrix4()]);
    small.push({ at: top, len, n: 17 });
  };
  grow(0.4, 1.4, -24.5, 6.0, 0.7, 2.5); grow(1.9, 1.0, -25.5, 3.7, 0.5, 2.1); grow(3.5, 1.1, -26.2, 2.7, 0.5, 1.8);
  grow(-1.6, 1.4, -21.0, 4.3, 0.9, 2.4); grow(-4.3, 1.2, -16.8, 5.0, 1.1, 2.6); grow(-6.2, 3.4, -15.5, 4.2, 0.9, 2.5);
  crowns(far, small);

  // ---- jungle -------------------------------------------------------------------------------------
  const green = (n: number) => Array.from({ length: n }, () => { const w = r(); return C(0.076 + 0.046 * w, 0.132 + 0.055 * r(), 0.012 + 0.010 * r()); });
  const scrub = [clumpGeometry(31, fine ? 1700 : 700, 0.088), clumpGeometry(32, fine ? 1700 : 700, 0.088)], canopy = clumpGeometry(33, fine ? 560 : 400, 0.092), thicket = clumpGeometry(34, fine ? 850 : 500, 0.118);
  const bushMat = k.leaf(null, null, { gloss: 0.45, wind: 0.6 });
  const strew = (g: THREE.BufferGeometry, spots: Spot[], lo: number, hi: number, sink = 0.35) => {
    if (!spots.length) return;
    k.add(g, bushMat, spots.map(({ p, n }) => { const s = lo + (hi - lo) * r() ** 1.6; return M(p.clone().addScaledVector(n, -s * 0.1).add(V(0, -s * sink, 0)), r() * 6.28, V(s * (0.85 + r() * 0.4), s * (0.75 + r() * 0.5), s)); }), { leaf: true, tints: green(spots.length) });
  };
  const ledge = (y: number, up = 0.55) => (p: THREE.Vector3, n: THREE.Vector3) => p.y > y && Math.abs(n.y) > up;
  strew(scrub[0]!, scatter(cliff.geometry, cliffs[0]!, many(34), 11, ledge(3.9, 0.62)), 0.5, 1.25);
  strew(thicket, scatter(cliff.geometry, cliffs[1]!, many(40), 12, ledge(3.4, 0.6)), 0.6, 1.5);
  strew(scrub[1]!, scatter(boulders.geometry, groups[2]!, many(14), 14, ledge(1.6, 0.6)), 0.5, 1.2);
  strew(canopy, scatter(arch.geometry, archAt[0]!, many(150), 15, (p, n) => p.y > 11 && n.y > 0.6 || p.y > 6 && n.y > 0.85), 1.3, 3.4);
  strew(canopy, scatter(boulders.geometry, stack[0]!, many(24), 16, ledge(5, 0.6)), 1, 2.6);
  // The wooded slope behind the beach.
  const slope: Spot[] = [];
  for (let i = 0; i < many(70); i++) { const x = -9 + r() * 13.6, z = (x < 0.5 ? -24.5 : -21) - r() * (x < 0.5 ? 3 : 6.5); slope.push({ p: V(x, 0.7 + Math.max(0, (-z - 20) * 0.45) * (1 - smooth(1.5, 7, x)) + r() * 0.5, z), n: V(0, 1, 0) }); }
  strew(thicket, slope, 1.1, 2.6, 0.25);
  const foot: Spot[] = [];
  for (let i = 0; i < many(34); i++) { const x = -8 + r() * 6.5, z = -9.5 - r() * 9; if (terrain.inland(x, z) > 1.5) foot.push({ p: lay(x, z), n: V(0, 1, 0) }); }
  strew(scrub[0]!, foot, 0.4, 1.1, 0.2);
  const tuft = [tuftGeometry(51, 26, 0.028), tuftGeometry(52, 18, 0.05)];
  tuft.forEach((g) => {
    const at: THREE.Matrix4[] = [];
    for (let j = 0; j < many(26); j++) { const x = -7.5 + r() * 6, z = -4.5 - r() * 13; if (terrain.inland(x, z) > 1.9) at.push(M(lay(x, z, -0.02), r() * 6.28, 0.35 + r() * 0.75)); }
    if (at.length) k.add(g, bushMat, at, { leaf: true, tints: green(at.length) });
  });

  // ---- scanned plants close to the glass ----------------------------------------------------------
  const plant = (parts: Part[], o: LeafOptions, list: [part: number, x: number, z: number, size: number, ry: number, dy?: number, rx?: number, rz?: number][]) => {
    const mats = new Map<THREE.Texture, THREE.Material>();
    const by = new Map<number, THREE.Matrix4[]>();
    for (const [i, x, z, s, ry, dy = 0, rx = 0, rz = 0] of list) {
      const p = parts[i % parts.length]!;
      const m = M(dy > 0.4 ? V(x, dy, z) : lay(x, z, dy), ry, s, rx, rz).multiply(seat(p.geometry, 1, 'x'));
      by.set(i % parts.length, [...(by.get(i % parts.length) ?? []), m]);
    }
    for (const [i, at] of by) { const p = parts[i]!; if (!mats.has(p.map)) mats.set(p.map, k.leaf(p.map, p.normal, o)); k.add(p.geometry, mats.get(p.map)!, at, { leaf: true }); }
  };
  plant(models.heart, { gloss: 0.75, gain: 1.25, wind: 0.5 }, [
    [0, -3.05, -0.75, 0.85, 0.4], [0, -2.45, -0.55, 0.62, 2.2], [0, -3.35, -1.6, 1.0, 1.3], [0, -1.25, -0.42, 0.42, 4.0],
    [0, -3.55, -1.5, 0.95, 5.0, 1.15], [0, -3.75, -1.9, 1.05, 3.4, 1.85], [0, -3.7, -2.0, 0.9, 0.2, 2.6], [0, -4.6, -5.5, 1.3, 2.0], [0, -5.4, -8.0, 1.5, 0.9],
  ]);
  plant(models.fern, { gloss: 0.7, gain: 1.3, wind: 0.7 }, [
    [0, -2.75, -2.3, 0.85, 0.5], [1, -3.0, -3.2, 1.0, 2.2], [0, -4.3, -4.6, 1.2, 1.0], [1, -5.6, -9.0, 1.4, 4.0], [0, -4.0, -8.2, 1.2, 3.0], [1, -3.1, -13.2, 1.5, 0.3], [2, -2.0, -0.62, 0.4, 1.0], [0, -5.2, -6.6, 1.5, 5.2],
  ]);
  plant(models.weed, { gloss: 0.9, gain: 1.25, wind: 0.5 }, [[0, -1.75, -1.15, 0.34, 0.6], [1, -2.6, -4.3, 0.42, 2.0], [2, -1.55, -5.4, 0.34, 4.1], [3, -3.5, -6.2, 0.5, 1.0], [0, -4.4, -7.2, 0.6, 3.2]]);
  plant(models.shrub, { gloss: 0.9, gain: 1.1, wind: 0.6 }, [[0, -4.6, -3.6, 0.8, 0.4], [1, -4.9, -4.4, 0.8, 2.4], [2, -4.4, -6.2, 0.6, 4.0], [3, -5.0, -7.1, 0.6, 1.0], [0, -6.2, -9.6, 1.1, 5.0], [1, -3.9, -13.6, 1.2, 0.8]]);

  // ---- roots and driftwood ------------------------------------------------------------------------
  const rootMat = k.rock(maps.bark, maps['bark-n'], { detail: 1, scale: 3.4, tide: 0.02, moss: 0.05, gain: 0.55, bump: 1.6 });
  const root = (pts: [number, number, number][], a: number, b: number, seed: number) => k.add(tubeGeometry(wander(pts, seed).map(([x, up, z]) => lay(x, z, up)), a, b, seed, 0.34, 12, 2.2), rootMat, [new THREE.Matrix4()]);
  root([[-3.6, 0.35, -2.0], [-3.0, 0.22, -1.35], [-2.45, 0.20, -0.85], [-2.05, 0.05, -0.55], [-1.5, 0.05, -0.38], [-0.95, 0.10, -0.30], [-0.45, -0.03, -0.26]], 0.105, 0.022, 1);
  root([[-3.7, 0.25, -1.7], [-3.2, 0.32, -0.9], [-2.7, 0.10, -0.5], [-2.2, 0.03, -0.30], [-1.75, -0.02, -0.2]], 0.085, 0.030, 2);
  root([[-3.2, 0.10, -2.1], [-2.6, 0.12, -1.75], [-2.1, 0.03, -1.6], [-1.6, 0.05, -1.35], [-1.15, -0.04, -1.3]], 0.060, 0.012, 3);
  root([[-1.95, 0.02, -0.52], [-1.6, 0.13, -0.6], [-1.25, 0.08, -0.66], [-0.95, -0.02, -0.62]], 0.034, 0.010, 4);
  root([[-3.55, 2.9, -1.45], [-3.35, 2.1, -1.2], [-3.45, 1.4, -1.05], [-3.2, 0.7, -0.9], [-3.05, 0.0, -0.7]], 0.013, 0.024, 5);
  root([[-3.6, 3.0, -1.7], [-3.5, 2.2, -1.35], [-3.25, 1.5, -1.25], [-3.4, 0.8, -1.05], [-3.3, 0.0, -0.8]], 0.010, 0.018, 6);
  // The ones that reach the glass. Outside, core/roots.ts picks them up at the same places.
  const [ra, rb, rc] = ROOT_DOORS;
  root([[-2.75, 0.10, -0.62], [ra - 0.12, 0.10, -0.30], [ra, 0.058, -0.05], [ra, 0.056, 0.0]], 0.050, 0.044, 7);
  root([[-2.2, 0.03, -0.42], [rb - 0.24, 0.09, -0.28], [rb - 0.02, 0.066, -0.05], [rb, 0.064, 0.0]], 0.058, 0.054, 8);
  root([[-1.5, 0.05, -0.42], [rc - 0.16, 0.09, -0.24], [rc, 0.046, -0.04], [rc, 0.045, 0.0]], 0.040, 0.034, 9);
  const wood = models.branches, woodMat = k.rock(wood[0]!.map, wood[0]!.normal, { detail: 0, tide: 0.05, moss: 0, gain: 1.2 });
  wood.forEach((w, i) => {
    const fitW = seat(w.geometry, 1, 'x'), span = (w.geometry.boundingBox!.max.z - w.geometry.boundingBox!.min.z) / (w.geometry.boundingBox!.max.x - w.geometry.boundingBox!.min.x);
    const at = [[-1.0, -2.4, 0.42, 0.6], [-2.2, -5.6, 0.6, 2.0], [-3.2, -8.6, 0.9, 1.1], [-0.55, -1.15, 0.26, 2.7], [-2.9, -3.9, 0.5, 0.2], [-3.6, -12.4, 1.2, 1.8]].filter((_, j) => j % wood.length === i)
      .map(([x, z, s, ry]) => M(lay(x!, z!, -0.012), ry!, s! / span).multiply(fitW));
    if (at.length) k.add(w.geometry, woodMat, at);
  });
  // Fallen leaflets on the sand.
  const litter: THREE.Matrix4[] = [], litterTint: THREE.Color[] = [];
  for (let i = 0; i < 90; i++) { const z = -0.4 - r() * 12, x = -6 + r() * 6; const s = terrain.inland(x, z); if (s < 0.75) continue; litter.push(M(lay(x, z, 0.004), r() * 6.28, 0.07 + 0.13 * r(), (r() - 0.5) * 0.3, (r() - 0.5) * 0.3)); litterTint.push(C(0.20 + r() * 0.15, 0.115 + r() * 0.08, 0.035)); }
  k.add(leafGeometry(), k.leaf(null, null, { gloss: 0.3, wind: 0 }), litter, { leaf: true, tints: litterTint });
}

/** Adds the small kinks a root picks up on its way round stones. */
function wander(pts: [number, number, number][], seed: number): [number, number, number][] {
  const r = seeded(seed * 77 + 5), out: [number, number, number][] = [];
  pts.forEach((p, i) => {
    out.push(p); const q = pts[i + 1]; if (!q) return;
    for (const t of [0.33, 0.67]) out.push([p[0] + (q[0] - p[0]) * t + (r() - 0.5) * 0.09, p[1] + (q[1] - p[1]) * t + (r() - 0.5) * 0.05, p[2] + (q[2] - p[2]) * t + (r() - 0.5) * 0.09]);
  });
  return out;
}

function smooth(a: number, b: number, v: number): number { const t = Math.min(Math.max((v - a) / (b - a), 0), 1); return t * t * (3 - 2 * t); }
