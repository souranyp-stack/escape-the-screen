import * as THREE from 'three';
import { CAMERA_Z, type Layout } from '../core/layout';
import { seeded } from '../core/random';
import { PRESS, radiusAt, RootSystem, type Strand } from '../core/roots';

/** Fixed detail of one root's skin: worked out once, so nothing swims as it grows. */
interface Skin { rings: number; sides: number; first: number; shade: number; swell: Float32Array; tilt: Float32Array; age: Float32Array }
const SHADE = [[-1, 0], [-0.5, 0.42], [0, 0.78], [0.5, 0.42], [1, 0]] as const;
export type Pose = { x: number; y: number; yaw: number; roll: number };

/**
 * Draws the roots: one skin for all of them, rebuilt from the strands whenever something moves, and under it a soft
 * dark line where each one touches the frame or the desk. A shadow map is too coarse to show that contact.
 */
export class Roots {
  readonly group = new THREE.Group();
  readonly system: RootSystem;
  readonly material: THREE.MeshStandardMaterial;
  private readonly mesh: THREE.Mesh;
  private readonly under: THREE.Mesh;
  private skins: Skin[] = [];
  private drawn = -1;
  private stale = true;
  private eyeY = 0;

  constructor(layout: Layout, bark: THREE.Texture, barkN: THREE.Texture, private fine: boolean) {
    this.system = new RootSystem(layout); this.eyeY = layout.eyeY;
    this.material = new THREE.MeshStandardMaterial({ map: bark, normalMap: barkN, normalScale: new THREE.Vector2(1.5, 1.5), roughness: 0.74, vertexColors: true, envMapIntensity: 0.55 });
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), this.material);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    this.under = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: 0x05080a, transparent: true, depthWrite: false, vertexColors: true, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    this.under.renderOrder = 1;
    this.mesh.frustumCulled = this.under.frustumCulled = false;
    this.group.add(this.mesh, this.under); this.group.visible = false;
    this.build();
  }

  setLayout(l: Layout): void { this.system.setLayout(l); this.eyeY = l.eyeY; this.build(); }

  private build(): void {
    const sys = this.system; let verts = 0, tris = 0, sv = 0, st = 0;
    this.skins = sys.strands.map((s) => {
      const sp = s.spec, r = seeded(sp.seed * 97), sides = sp.r0 > 0.03 ? (this.fine ? 14 : 9) : sp.r0 > 0.015 ? 9 : 6, rings = Math.ceil(sp.len / (this.fine ? Math.max(0.014, sp.r0 * 0.42) : Math.max(0.026, sp.r0 * 0.7))) + 1;
      const swell = new Float32Array(rings * (sides + 1)), tilt = new Float32Array(rings * (sides + 1)), age = new Float32Array(rings);
      const ph = Array.from({ length: 8 }, () => r() * 6.28), knots = Array.from({ length: Math.ceil(sp.len * 2.4) }, () => ({ at: r() * sp.len, a: r() * 6.28, k: 0.18 + 0.30 * r(), w: 0.030 + 0.04 * r() }));
      for (let i = 0; i < rings; i++) {
        const d = (i / (rings - 1)) * sp.len; age[i] = 0.5 + 0.5 * Math.sin(d * 7.3 + ph[7]!);
        // Lobed and slowly twisting, with knuckles: a root is never a pipe.
        const f = (a: number) => {
          let v = 0.15 * Math.sin(a * 2 + ph[0]! + d * 4.1) + 0.10 * Math.sin(a * 3 + ph[1]! - d * 6.3) + 0.06 * Math.sin(a * 5 + ph[2]! + d * 9.7) + 0.09 * Math.sin(d * 13 + ph[3]!) + 0.07 * Math.sin(d * 29 + ph[4]!);
          for (const k of knots) { const q = (d - k.at) / k.w; if (q * q < 6) v += k.k * Math.exp(-q * q) * (0.55 + 0.45 * Math.cos(a - k.a)); }
          return 1 + v;
        };
        for (let k = 0; k <= sides; k++) { const a = (k / sides) * Math.PI * 2, j = i * (sides + 1) + k; swell[j] = f(a); tilt[j] = -(f(a + 0.05) - f(a - 0.05)) / 0.1 / swell[j]!; }
      }
      const o: Skin = { rings, sides, first: verts, shade: sv, swell, tilt, age };
      verts += rings * (sides + 1); tris += (rings - 1) * sides * 2; sv += rings * SHADE.length; st += (rings - 1) * (SHADE.length - 1) * 2;
      return o;
    });
    const g = new THREE.BufferGeometry(), u = new THREE.BufferGeometry(), idx = new Uint32Array(tris * 3), uid = new Uint32Array(st * 3), uv = new Float32Array(verts * 2); let q = 0, w = 0;
    this.skins.forEach((s, n) => {
      const sp = sys.strands[n]!.spec, tile = 1.5, around = 0.14 + sp.r0 * 5; // fibres run along the root
      for (let i = 0; i < s.rings; i++) for (let k = 0; k <= s.sides; k++) { const j = (s.first + i * (s.sides + 1) + k) * 2; uv[j] = (i / (s.rings - 1)) * sp.len * tile + n * 0.21; uv[j + 1] = (k / s.sides) * around + n * 0.37; }
      for (let i = 0; i < s.rings - 1; i++) {
        for (let k = 0; k < s.sides; k++) { const a = s.first + i * (s.sides + 1) + k, b = a + s.sides + 1; idx.set([a, a + 1, b, b, a + 1, b + 1], q); q += 6; }
        for (let k = 0; k < SHADE.length - 1; k++) { const a = s.shade + i * SHADE.length + k, b = a + SHADE.length; uid.set([a, a + 1, b, b, a + 1, b + 1], w); w += 6; }
      }
    });
    const buf = (n: number, size: number) => new THREE.BufferAttribute(new Float32Array(n * size), size).setUsage(THREE.DynamicDrawUsage);
    g.setAttribute('position', buf(verts, 3)); g.setAttribute('normal', buf(verts, 3)); g.setAttribute('color', buf(verts, 3)); g.setAttribute('uv', new THREE.BufferAttribute(uv, 2)); g.setIndex(new THREE.BufferAttribute(idx, 1));
    u.setAttribute('position', buf(sv, 3)); u.setAttribute('color', buf(sv, 4)); u.setIndex(new THREE.BufferAttribute(uid, 1));
    this.mesh.geometry.dispose(); this.under.geometry.dispose(); this.mesh.geometry = g; this.under.geometry = u; this.stale = true;
  }

  /** Before drawing. `pose` is the window as drawn; `alpha` blends the last two steps for what hangs free. */
  update(pose: Pose, alpha: number): void {
    const g = this.system.grown; this.group.visible = g > 0;
    if (!g) { this.drawn = 0; return; }
    if (!this.stale && g === this.drawn && this.system.quick < 1e-3) return;
    this.drawn = g; this.stale = false;
    const place = RootSystem.place(pose);
    this.system.strands.forEach((s, i) => this.skin(s, this.skins[i]!, RootSystem.reach(s.spec, g), place, alpha));
    for (const m of [this.mesh, this.under]) for (const n of ['position', 'normal', 'color']) { const a = m.geometry.getAttribute(n) as THREE.BufferAttribute | undefined; if (a) a.needsUpdate = true; }
  }

  private skin(s: Strand, k: Skin, reach: number, place: (p: [number, number, number]) => [number, number, number], alpha: number): void {
    const P = this.mesh.geometry.getAttribute('position').array as Float32Array, N = this.mesh.geometry.getAttribute('normal').array as Float32Array, C = this.mesh.geometry.getAttribute('color').array as Float32Array;
    const U = this.under.geometry.getAttribute('position').array as Float32Array, A = this.under.geometry.getAttribute('color').array as Float32Array;
    const n = s.n, X = new Float32Array(n * 3), sp = s.spec;
    for (let i = 0; i < n; i++) { const p = i && i <= s.held ? place(s.goal[i]!) : null, a = s.pos[i]!, b = s.was[i]!; for (let j = 0; j < 3; j++) X[i * 3 + j] = p ? p[j]! : b[j]! + (a[j]! - b[j]!) * alpha; }
    if (!s.spec.from) X.set(place(s.goal[0]!), 0);
    const c = [0, 0, 0], t = [0, 0, 0], sn = [0, 0, 0], side = [0, 0, 0], up = [0, 0, 0]; let ox = 0, oy = 0, oz = 0;
    for (let i = 0; i < k.rings; i++) {
      const d = Math.min((i / (k.rings - 1)) * sp.len, reach), q = Math.min(d / s.gap, n - 1.0001), i1 = Math.floor(q), f = q - i1, i0 = Math.max(i1 - 1, 0), i2 = i1 + 1, i3 = Math.min(i1 + 2, n - 1), f2 = f * f, f3 = f2 * f;
      for (let j = 0; j < 3; j++) {
        const a = X[i0 * 3 + j]!, b = X[i1 * 3 + j]!, e = X[i2 * 3 + j]!, h = X[i3 * 3 + j]!;
        c[j] = 0.5 * (2 * b + (e - a) * f + (2 * a - 5 * b + 4 * e - h) * f2 + (3 * b - a - 3 * e + h) * f3);
        t[j] = 0.5 * (e - a + 2 * (2 * a - 5 * b + 4 * e - h) * f + 3 * (3 * b - a - 3 * e + h) * f2);
        sn[j] = s.out[i1]![j]! + (s.out[i2]![j]! - s.out[i1]![j]!) * f;
      }
      const tl = 1 / Math.max(Math.hypot(t[0]!, t[1]!, t[2]!), 1e-9); t[0]! *= tl; t[1]! *= tl; t[2]! *= tl;
      // Carry the last ring's direction along, so the skin never spins.
      if (!i) { side[0] = Math.abs(t[1]!) < 0.8 ? -t[2]! : 1; side[1] = 0; side[2] = Math.abs(t[1]!) < 0.8 ? t[0]! : 0; }
      const dt = side[0]! * t[0]! + side[1]! * t[1]! + side[2]! * t[2]!; for (let j = 0; j < 3; j++) side[j]! -= t[j]! * dt;
      const sl = 1 / Math.max(Math.hypot(side[0]!, side[1]!, side[2]!), 1e-9); for (let j = 0; j < 3; j++) side[j]! *= sl;
      up[0] = t[1]! * side[2]! - t[2]! * side[1]!; up[1] = t[2]! * side[0]! - t[0]! * side[2]!; up[2] = t[0]! * side[1]! - t[1]! * side[0]!;
      // Young wood is thin; it thickens behind the tip for as long as the root lives.
      const left = reach - d, young = Math.sqrt(Math.min(1, left / 0.05)) * (0.34 + 0.66 * (1 - Math.exp(-left / 0.55))), full = radiusAt(sp, d), r = left <= 0 ? 0 : full * young, hold = Math.min(1, Math.hypot(sn[0]!, sn[1]!, sn[2]!));
      // A thin young root lies down on the surface its grown self will fill.
      const sink = (full - r) * PRESS; for (let j = 0; j < 3; j++) c[j]! -= sn[j]! * sink;
      const fresh = Math.exp(-left / 0.16), tone = 0.40 + 0.12 * k.age[i]!, R = tone * (1 + 0.9 * fresh), G = tone * (0.80 + 0.86 * fresh), B = tone * (0.64 + 0.5 * fresh);
      for (let v = 0; v <= k.sides; v++) {
        const a = (v / k.sides) * Math.PI * 2, co = Math.cos(a), si = Math.sin(a), j = k.first + i * (k.sides + 1) + v, w = r * k.swell[i * (k.sides + 1) + v]!, tl2 = k.tilt[i * (k.sides + 1) + v]!;
        const nx = side[0]! * co + up[0]! * si, ny = side[1]! * co + up[1]! * si, nz = side[2]! * co + up[2]! * si, tx = up[0]! * co - side[0]! * si, ty = up[1]! * co - side[1]! * si, tz = up[2]! * co - side[2]! * si;
        P[j * 3] = c[0]! + nx * w; P[j * 3 + 1] = c[1]! + ny * w; P[j * 3 + 2] = c[2]! + nz * w;
        N[j * 3] = nx + tx * tl2; N[j * 3 + 1] = ny + ty * tl2; N[j * 3 + 2] = nz + tz * tl2;
        // Darker underneath, and in the grooves.
        const face = nx * sn[0]! + ny * sn[1]! + nz * sn[2]!, ao = (1 - 0.72 * hold * Math.min(1, Math.max(0, 0.25 - face) * 1.1)) * Math.min(1.12, 0.45 + 0.6 * k.swell[i * (k.sides + 1) + v]!);
        C[j * 3] = R * ao; C[j * 3 + 1] = G * ao; C[j * 3 + 2] = B * ao;
      }
      // The contact line lies on the surface itself.
      let lx = t[1]! * sn[2]! - t[2]! * sn[1]!, ly = t[2]! * sn[0]! - t[0]! * sn[2]!, lz = t[0]! * sn[1]! - t[1]! * sn[0]!; const ll = Math.hypot(lx, ly, lz); if (ll > 0.2) { lx /= ll; ly /= ll; lz /= ll; ox = lx; oy = ly; oz = lz; } else { lx = ox; ly = oy; lz = oz; }
      const desk = sn[1]! > 0.75 && i1 > s.held, gap = desk ? Math.max(0, c[1]! - r * PRESS) : 0, dark = Math.max(0, (hold - 0.75) * 4) * Math.exp(-gap / 0.03) * Math.min(1, r / 0.006), wide = r * 2.3 + 0.012;
      for (let v = 0; v < SHADE.length; v++) {
        const j = k.shade + i * SHADE.length + v, w = SHADE[v]![0] * wide;
        U[j * 3] = c[0]! - sn[0]! * (r * PRESS - 0.001) + lx * w; U[j * 3 + 1] = desk ? 0.0012 : c[1]! - sn[1]! * (r * PRESS - 0.001) + ly * w; U[j * 3 + 2] = c[2]! - sn[2]! * (r * PRESS - 0.001) + lz * w;
        // Drawn a little nearer along the line of sight: same place on screen, but it clears the frame's bevels at a bend.
        if (!desk) { const ex = -U[j * 3]!, ey = this.eyeY - U[j * 3 + 1]!, ez = CAMERA_Z - U[j * 3 + 2]!, b = Math.min(0.022, r * 0.9) / Math.hypot(ex, ey, ez); U[j * 3]! += ex * b; U[j * 3 + 1]! += ey * b; U[j * 3 + 2]! += ez * b; }
        A[j * 4] = A[j * 4 + 1] = A[j * 4 + 2] = 1; A[j * 4 + 3] = SHADE[v]![1] * dark;
      }
    }
  }

  dispose(): void { for (const m of [this.mesh, this.under]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); } }
}
