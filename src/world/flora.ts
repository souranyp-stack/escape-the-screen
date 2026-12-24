import * as THREE from 'three';
import { seeded } from '../core/random';

/**
 * Plants built leaf by leaf. Real geometry instead of cut-out cards: edges stay sharp at 4K, sunlight
 * passes through each blade, and nothing shimmers. `aux` = tint 0..1, skylight 0..1, wind, distance to tip.
 */
class Builder {
  readonly pos: number[] = []; readonly nor: number[] = []; readonly uv: number[] = []; readonly aux: number[] = []; readonly idx: number[] = [];
  get count(): number { return this.pos.length / 3; }
  v(p: THREE.Vector3, n: THREE.Vector3, u: number, w: number, a: readonly [number, number, number, number]): number {
    this.pos.push(p.x, p.y, p.z); this.nor.push(n.x, n.y, n.z); this.uv.push(u, w); this.aux.push(...a);
    return this.count - 1;
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(this.aux, 4));
    g.setIndex(this.idx);
    return g;
  }
}

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
const DOWN = V(0, -1, 0);

/** A folded blade: ridge along the middle, two halves falling away from it. */
function blade(b: Builder, o: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, len: number, width: number, seg: number, droop: number, fold: number, aux: readonly [number, number, number, number], tipWind = 0, belly = 0.3): void {
  const p = o.clone(), d = dir.clone().normalize(), s = V(), up = V(), nl = V(), nr = V();
  let prev = -1;
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    up.crossVectors(side, d).normalize(); s.crossVectors(d, up).normalize();
    // Quick swell from the stalk, long taper to a point.
    const w = width * Math.min(1, t / belly + 0.25) * (1 - t ** 2.6) + width * 0.02;
    nl.copy(up).addScaledVector(s, -fold).normalize(); nr.copy(up).addScaledVector(s, fold).normalize();
    const a = [aux[0], aux[1], aux[2] + tipWind * t * t, Math.max(aux[3], t)] as const;
    const L = b.v(p.clone().addScaledVector(s, -w).addScaledVector(up, -w * fold), nl, -1, t, a);
    b.v(p.clone(), up, 0, t, a);
    b.v(p.clone().addScaledVector(s, w).addScaledVector(up, -w * fold), nr, 1, t, a);
    if (prev >= 0) { const q = prev; b.idx.push(q, q + 1, L, L, q + 1, L + 1, q + 1, q + 2, L + 1, L + 1, q + 2, L + 2); }
    prev = L;
    p.addScaledVector(d, len / seg);
    d.lerp(DOWN, (droop * (t + 0.25)) / seg).normalize();
  }
}

export interface FrondOptions { seed: number; leaflets: number; seg: number; /** How far the stalk bends over, radians. */ bend: number; /** 0 = leaflets held up, 1 = hanging. */ hang: number }

/** One coconut frond, length 1, growing along +x with y up. */
export function frondGeometry(o: FrondOptions): THREE.BufferGeometry {
  const r = seeded(o.seed), b = new Builder();
  const at: { p: THREE.Vector3; d: THREE.Vector3 }[] = [];
  const N = 40, p = V();
  const twist = (r() - 0.5) * 0.5;
  for (let i = 0; i <= N; i++) {
    const t = i / N, a = 0.12 - o.bend * t ** 1.45, yaw = twist * t * t;
    const d = V(Math.cos(a) * Math.cos(yaw), Math.sin(a), Math.cos(a) * Math.sin(yaw));
    at.push({ p: p.clone(), d });
    p.addScaledVector(d, 1 / N);
  }
  const Z = V(0, 0, 1);
  // Stalk: broad and pale at the base, a thread at the tip.
  const ring = 6; let last = -1;
  for (let i = 0; i <= 16; i++) {
    const t = i / 16, q = at[Math.min(N, Math.round(t * N))]!, rad = 0.0135 * (1 - t) ** 0.8 + 0.0012 + 0.014 * Math.exp(-t * 16);
    const s = V().crossVectors(q.d, V(0, 1, 0)).normalize(); if (s.lengthSq() < 0.5) s.copy(Z);
    const u = V().crossVectors(s, q.d).normalize(), st = b.count;
    for (let k = 0; k < ring; k++) {
      const a = (k / ring) * Math.PI * 2, n = V().addScaledVector(s, Math.cos(a)).addScaledVector(u, Math.sin(a));
      b.v(q.p.clone().addScaledVector(n, rad * (k % 3 === 0 ? 1.35 : 0.8)), n, 0, 0, [0.95, 0.8, t * t, 0.75 - t * 0.3]);
      if (last >= 0) { const k1 = (k + 1) % ring; b.idx.push(last + k, last + k1, st + k, st + k, last + k1, st + k1); }
    }
    last = st;
  }
  for (let i = 0; i < o.leaflets; i++) for (const side of [-1, 1]) {
    const t = 0.15 + 0.85 * ((i + (side > 0 ? 0.45 : 0) + (r() - 0.5) * 0.5) / o.leaflets);
    if (t > 0.995 || r() < 0.035) continue; // storms take a few
    const f = t * N, k = Math.min(N - 1, Math.floor(f)), q = at[k]!, q2 = at[k + 1]!;
    const base = q.p.clone().lerp(q2.p, f - k), fwd = q.d;
    const out = V().crossVectors(fwd, V(0, 1, 0)).normalize().multiplyScalar(side);
    const up = V().crossVectors(out, fwd).multiplyScalar(side).normalize(); if (up.y < 0) up.negate();
    const sweep = 0.42 + 0.95 * t ** 1.5 + (r() - 0.5) * 0.18;
    const dir = V().addScaledVector(out, Math.cos(sweep)).addScaledVector(fwd, Math.sin(sweep)).addScaledVector(up, 0.42 - 0.75 * o.hang + (r() - 0.5) * 0.22);
    const len = 0.34 * Math.sin(Math.PI * Math.min(1, 0.20 + 0.80 * t) ** 0.85) ** 0.72 * (0.9 + r() * 0.2) + 0.05;
    blade(b, base, dir, V().crossVectors(dir, up).normalize(), len, 0.0082 * (1.15 - 0.45 * t), o.seg, 0.55 + 1.15 * o.hang + r() * 0.3, 0.5,
      [r(), 0.62 + 0.38 * t, t * t, 0], 0.35, 0.16);
  }
  return b.build();
}

/** The cheapest leaf that still catches light like one: a kite folded along its midrib, two triangles. */
function kite(b: Builder, o: THREE.Vector3, dir: THREE.Vector3, side: THREE.Vector3, len: number, width: number, aux: readonly [number, number, number, number], round: THREE.Vector3): void {
  const up = V().crossVectors(side, dir).normalize(), nl = up.clone().addScaledVector(side, -0.45).lerp(round, 0.42).normalize(), nr = up.clone().addScaledVector(side, 0.45).lerp(round, 0.42).normalize(), nm = up.clone().lerp(round, 0.42).normalize();
  const mid = o.clone().addScaledVector(dir, len * 0.42).addScaledVector(up, -width * 0.35), s = b.v(o, nm, 0, 0, aux);
  b.v(mid.clone().addScaledVector(side, -width), nl, -1, 0.42, aux); b.v(mid.addScaledVector(side, width), nr, 1, 0.42, aux);
  b.v(o.clone().addScaledVector(dir, len).addScaledVector(up, -len * 0.16), nm, 0, 1, [aux[0], aux[1], aux[2] + 0.2, 0.6]);
  b.idx.push(s, s + 3, s + 1, s, s + 2, s + 3);
}

/** A rounded mass of leaves for distant trees and scrub. Normals lean outwards so the whole crown shades as one. */
export function clumpGeometry(seed: number, leaves: number, size: number): THREE.BufferGeometry {
  const r = seeded(seed), b = new Builder();
  const lobes = Array.from({ length: 6 }, () => ({ c: V((r() - 0.5) * 1.1, 0.25 + r() * 0.55, (r() - 0.5) * 1.1), s: 0.28 + r() * 0.24 }));
  for (let i = 0; i < leaves; i++) {
    const l = lobes[Math.floor(r() * lobes.length)]!;
    const z = r() * 2 - 1, a = r() * Math.PI * 2, q = Math.sqrt(1 - z * z), n = V(q * Math.cos(a), z, q * Math.sin(a));
    const rad = l.s * (0.70 + 0.26 * r() + 0.1 * r() ** 6), p = l.c.clone().addScaledVector(n, rad);
    if (p.y < 0.02) continue;
    const dir = V((r() - 0.5) * 2.4, (r() - 0.3) * 1.6, (r() - 0.5) * 2.4).add(n).normalize();
    const ao = Math.min(1, 0.22 + 0.62 * Math.max(0, p.y) + 0.25 * (rad / l.s - 0.6));
    const long = size * (0.6 + r() * 0.8);
    kite(b, p, dir, V().crossVectors(dir, n).normalize(), long, long * 0.27, [r(), ao, 0.4 * p.y, 0], n);
  }
  return b.build();
}

/** A long-bladed tuft: beach grass, pandanus, young palms at the tree line. */
export function tuftGeometry(seed: number, blades: number, width: number): THREE.BufferGeometry {
  const r = seeded(seed), b = new Builder();
  for (let i = 0; i < blades; i++) {
    const a = i * 2.39996 + r() * 0.4, lift = 1.35 - 1.15 * (i / blades) + (r() - 0.5) * 0.2;
    const dir = V(Math.cos(a) * Math.cos(lift), Math.sin(lift), Math.sin(a) * Math.cos(lift));
    blade(b, V(Math.cos(a) * 0.03, 0, Math.sin(a) * 0.03), dir, V(-Math.sin(a), 0, Math.cos(a)), 0.75 + r() * 0.35, width * (0.8 + r() * 0.4), 6, 0.9 + r() * 0.7, 0.4, [r(), 0.55 + 0.35 * r(), 0, 0], 0.5, 0.25);
  }
  return b.build();
}

/** One fallen leaf, lying flat. */
export function leafGeometry(): THREE.BufferGeometry {
  const b = new Builder(); blade(b, V(-0.5, 0.02, 0), V(1, 0.25, 0).normalize(), V(0, 0, 1), 1, 0.13, 6, 0.7, 0.25, [0.5, 1, 0, 0], 0, 0.3);
  return b.build();
}

/** Tapered, gnarled tube along a path: roots, vines and small trunks. */
export function tubeGeometry(path: THREE.Vector3[], r0: number, r1: number, seed: number, knots = 0.18, sides = 9, tile = 3): THREE.BufferGeometry {
  const r = seeded(seed), b = new Builder(), curve = new THREE.CatmullRomCurve3(path, false, 'centripetal');
  const len = curve.getLength(), n = Math.max(6, Math.ceil(len / Math.max(0.035, r0 * 1.1))), fr = curve.computeFrenetFrames(n, false);
  const ph = [r() * 6, r() * 6, r() * 6]; let last = -1, v = 0;
  for (let i = 0; i <= n; i++) {
    const t = i / n, c = curve.getPointAt(t), rad = (r0 + (r1 - r0) * t ** 0.8), st = b.count;
    v = t * len * tile;
    for (let k = 0; k <= sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const bump = 1 + knots * (Math.sin(a * 2 + ph[0]! + t * len * 5) * 0.6 + Math.sin(a * 3 + ph[1]! - t * len * 8) * 0.4 + Math.sin(t * len * 17 + ph[2]!) * 0.35);
      const nn = V().addScaledVector(fr.normals[i]!, Math.cos(a)).addScaledVector(fr.binormals[i]!, Math.sin(a));
      b.v(c.clone().addScaledVector(nn, rad * bump), nn, v * 0.5, k / sides * 0.35, [0.5, 1, 0, 0]);
      if (last >= 0 && k < sides) b.idx.push(last + k, st + k, last + k + 1, last + k + 1, st + k, st + k + 1);
    }
    last = st;
  }
  return b.build();
}
