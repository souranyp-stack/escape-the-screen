import * as THREE from 'three';
import { computeLip } from '../core/breach';
import type { Layout } from '../core/layout';
import { Leap, poolZone, Shoal, type Fish } from '../core/shoal';
import type { Terrain } from './terrain';
import { SHOAL_MAX } from './fishShader';

export interface ShoalUniforms { uFishA: { value: THREE.Vector4[] }; uFishB: { value: THREE.Vector4[] }; uFishC: { value: THREE.Vector2[] }; uShoal: { value: THREE.Vector4 } }
export const shoalUniforms = (): ShoalUniforms => ({ uFishA: { value: Array.from({ length: SHOAL_MAX }, () => new THREE.Vector4()) }, uFishB: { value: Array.from({ length: SHOAL_MAX }, () => new THREE.Vector4()) }, uFishC: { value: Array.from({ length: SHOAL_MAX }, () => new THREE.Vector2(1, 0)) }, uShoal: { value: new THREE.Vector4() } });

const LEAPER = 0.29;
/** A slender silverside, nose at +x, length 1. `skin` = along the body, up the flank (-1..1), part (0 body, 1 fin). */
function fishGeometry(): THREE.BufferGeometry {
  const pos: number[] = [], skin: number[] = [], idx: number[] = [];
  // u, half height, half width, middle
  const K = [[0, 0.003, 0.003, 0.002], [0.015, 0.014, 0.010, 0.002], [0.05, 0.030, 0.020, 0.002], [0.12, 0.052, 0.033, 0.001], [0.22, 0.072, 0.042, -0.002], [0.36, 0.083, 0.045, -0.005], [0.5, 0.078, 0.040, -0.005], [0.64, 0.058, 0.029, -0.002], [0.76, 0.036, 0.018, 0.002], [0.85, 0.024, 0.011, 0.004], [0.90, 0.025, 0.006, 0.004]] as const;
  const at = (u: number, c: 1 | 2 | 3) => { let i = 0; while (i < K.length - 2 && u > K[i + 1]![0]) i++; const a = K[Math.max(i - 1, 0)]!, b = K[i]!, d = K[i + 1]!, e = K[Math.min(i + 2, K.length - 1)]!, t = (u - b[0]) / (d[0] - b[0]), m0 = (d[c] - a[c]) / (d[0] - a[0] || 1), m1 = (e[c] - b[c]) / (e[0] - b[0] || 1), h = d[0] - b[0], t2 = t * t, t3 = t2 * t; return (2 * t3 - 3 * t2 + 1) * b[c] + (t3 - 2 * t2 + t) * h * m0 + (3 * t2 - 2 * t3) * d[c] + (t3 - t2) * h * m1; };
  const R = 44, S = 22;
  for (let i = 0; i <= R; i++) { const u = 0.90 * (i / R) ** 1.35; for (let k = 0; k <= S; k++) { const a = (k / S) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a); pos.push(0.5 - u, at(u, 3) + s * at(u, 1), c * at(u, 2) * (1 - 0.18 * Math.abs(s))); skin.push(u, s, 0); if (i && k < S) { const q = i * (S + 1) + k, p = q - S - 1; idx.push(p, q, p + 1, p + 1, q, q + 1); } } }
  // Fins: thin fans, drawn from both sides. Each is a row of rays from root to rim.
  const fin = (root: (t: number) => [number, number, number], rim: (t: number) => [number, number, number], n: number) => {
    const s = pos.length / 3; for (let i = 0; i <= n; i++) { const t = i / n, a = root(t), b = rim(t); for (let j = 0; j <= 3; j++) { const q = j / 3; pos.push(a[0] + (b[0] - a[0]) * q, a[1] + (b[1] - a[1]) * q, a[2] + (b[2] - a[2]) * q); skin.push(t * n, q, 1); } }
    for (let i = 0; i < n; i++) for (let j = 0; j < 3; j++) { const a = s + i * 4 + j; idx.push(a, a + 4, a + 1, a + 1, a + 4, a + 5); }
  };
  const top = (u: number) => at(u, 3) + at(u, 1) * 0.94, low = (u: number) => at(u, 3) - at(u, 1) * 0.94;
  for (const s of [1, -1]) fin((t) => [0.5 - 0.885 - 0.01 * t, 0.004 + s * 0.022 * (1 - t) , 0], (t) => [0.5 - 1.0 + 0.055 * t ** 0.7, 0.004 + s * (0.105 * (1 - t) ** 1.1 + 0.004), 0], 9);
  fin((t) => [0.5 - (0.44 + 0.13 * t), top(0.44 + 0.13 * t), 0], (t) => [0.5 - (0.49 + 0.12 * t), top(0.46 + 0.13 * t) + 0.062 * (1 - t) ** 0.8 + 0.006, 0], 8);
  fin((t) => [0.5 - (0.62 + 0.14 * t), low(0.62 + 0.14 * t), 0], (t) => [0.5 - (0.655 + 0.13 * t), low(0.63 + 0.14 * t) - 0.044 * (1 - t) ** 0.9 - 0.004, 0], 8);
  for (const s of [1, -1]) {
    fin((t) => [0.5 - (0.225 + 0.012 * t), -0.022 - 0.016 * t, s * at(0.23, 2) * 0.92], (t) => [0.5 - (0.345 - 0.05 * t), -0.020 - 0.060 * t, s * (at(0.23, 2) + 0.040 - 0.016 * t)], 6);
    fin((t) => [0.5 - (0.46 + 0.02 * t), low(0.46) + 0.006, s * 0.014], (t) => [0.5 - (0.53 - 0.03 * t), low(0.5) - 0.022 - 0.020 * t, s * 0.026], 4);
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('skin', new THREE.Float32BufferAttribute(skin, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** What the leap asks of the water. */
export interface Splash { x: number; y: number; z: number; vx: number; vy: number; vz: number; /** Share of the free drops used, how widely they scatter, and the ring it leaves. */ share: number; wide: number; ring: number }

/**
 * Five small fish in the lagoon, and three that ride out with the flood and settle in the desk's pool. One of those
 * leaps, once. They come and go with the water: none is ever drawn where it is too shallow to swim.
 */
export class Wildlife {
  readonly group = new THREE.Group();
  lagoon!: Shoal; pool!: Shoal;
  readonly leap = new Leap();
  private readonly mesh: THREE.Mesh; private readonly bend = { value: new THREE.Vector2() };
  private layout: Layout;
  /** Water under the leap's start and end, in metres. Measured by the pool. */
  wet = { from: 0, to: 0 };
  /** Seconds since the pool's fish arrived, and whether they are leaving. */
  private here = 0;
  /** The run-up: how long it has lasted, and whether the fish has committed. */
  private running = 0; private set = false;

  constructor(l: Layout, private readonly terrain: Terrain, private readonly inside: ShoalUniforms, private readonly outside: ShoalUniforms) {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, metalness: 0.22, roughness: 0.32, clearcoat: 1, clearcoatRoughness: 0.12, envMapIntensity: 3.4, side: THREE.DoubleSide });
    m.onBeforeCompile = (s) => {
      s.uniforms.uBend = this.bend;
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec3 skin; varying vec3 vSkin, vPart; uniform vec2 uBend; float flex(float x){ float b = .5 - x; return uBend.x*(.06 + .94*b*b)*sin(x*6.5 + uBend.y); }')
        .replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n{ float d = (flex(position.x + .01) - flex(position.x - .01))/.02; objectNormal = normalize(objectNormal - vec3(d*objectNormal.z, 0., 0.)); }')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\ntransformed.z += flex(position.x); vSkin = skin; vPart = position;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vSkin, vPart; float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)))*43758.5453); } float dull;')
        .replace('#include <color_fragment>', `#include <color_fragment>
          { float u = vSkin.x, v = vSkin.y; dull = 0.;
            if(vSkin.z > .5){ float ray = .5 + .5*cos(u*6.2832); diffuseColor.rgb = mix(vec3(.40,.43,.36), vec3(.20,.24,.21), ray*.6); dull = .8; }
            else {
              // Scales in staggered rows, each catching the light a little differently.
              vec2 g = vec2(u*44., v*7.); g.x += .5*mod(floor(g.y), 2.); vec2 c = fract(g) - vec2(.35,.5); float edge = smoothstep(.34, .56, length(c)), on = smoothstep(.20, .26, u)*smoothstep(.92, .8, u);
              vec3 back = vec3(.055,.105,.115), flank = vec3(.70,.76,.78), belly = vec3(.86,.86,.82);
              vec3 k = mix(flank, back, smoothstep(.18, .66, v)); k = mix(k, belly, smoothstep(-.25, -.8, v));
              k *= mix(1., (.80 + .34*hash(floor(g)))*(1. - .32*edge), on);
              k = mix(k, vec3(.42,.66,.72), .55*exp(-pow((v - .16)/.09, 2.))*smoothstep(.2,.3,u)); // the silverside's stripe
              k *= 1. - .45*exp(-pow((u - (.205 + .035*(1. - v*v)))/.006, 2.))*step(-.9, v); // gill cover
              vec2 e = (vPart.xy - vec2(.5 - .078, .014))/.0155; float ed = length(e);
              if(ed < 1.25){ k = mix(vec3(.80,.78,.62), vec3(.006), smoothstep(.62, .54, ed)); k = mix(k, vec3(.10,.12,.12), smoothstep(1., 1.2, ed)); dull = smoothstep(.62,.54,ed); }
              k *= 1. - .5*smoothstep(.020, .006, abs(vPart.y + .010 - (.5 - vPart.x)*.12))*smoothstep(.045, .02, u); // mouth
              diffuseColor.rgb = k; dull = max(dull, smoothstep(.3, .7, v)*.35);
            } }`)
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor *= 1. - dull;');
    };
    this.mesh = new THREE.Mesh(fishGeometry(), m); this.mesh.castShadow = true; this.mesh.visible = false; this.mesh.frustumCulled = false; this.mesh.scale.setScalar(LEAPER);
    this.group.add(this.mesh);
    this.layout = l; this.setLayout(l);
  }

  setLayout(l: Layout): void {
    if (this.lagoon && l.vw === this.layout.vw && l.vh === this.layout.vh) { this.layout = l; return; } // only the picture quality changed
    this.mesh.scale.setScalar(l.fish?.sizes[0] ?? LEAPER);
    this.layout = l; const wide = l.kind === 'landscape', sh = l.shoreShift;
    this.lagoon = new Shoal([0.21, 0.18, 0.20, 0.17, 0.19], wide ? { x: 2.15, z: -1.40, rx: 0.80, rz: 0.48 } : { x: 1.05, z: -1.15, rx: 0.45, rz: 0.35 }, (x, z) => Math.min(-0.10, Math.max(-0.30, this.terrain.height(x - sh, z) + 0.10)), 71);
    this.settle(0); this.write(this.inside, this.lagoon.fish, 1.6);
  }

  /** Puts the pool's fish where the fall lands, unseen, ready to swim out of the foam. */
  private settle(x: number): void {
    const zone = (i: number) => poolZone(this.layout, x, i), mid = computeLip(this.layout); this.pool = new Shoal(this.layout.fish?.sizes ?? [LEAPER, 0.125, 0.115], zone, () => 0.026, 72);
    this.pool.fish.forEach((f, i) => { const right = zone(i).x > x + mid.x1; f.x = right ? x + mid.x1 - 0.15 : x + mid.x0 + 0.12 + i * 0.12; f.z = 0.70 + i * 0.05; f.seen = 0; f.heading = right ? 0.7 : 2.4; });
    this.here = 0; this.leap.clear();
  }
  clear(): void { this.settle(0); this.mesh.visible = false; this.outside.uShoal.value.w = 0; }

  /** True while the pool can be home to fish: from a while after the flood starts. */
  arrive(x: number): void { if (!this.here) { this.settle(x); this.here = 1e-6; } }

  /** One step. `fear` 0..1 for the lagoon; `leaving` once the desk begins to drain. Returns what splashes. */
  step(dt: number, fear: number, x: number, leaving: boolean, mayLeap: boolean): Splash | null {
    this.lagoon.step(dt, fear); let out: Splash | null = null;
    if (!this.here) return null;
    this.here += dt; const L = this.leap, f = this.pool.fish[0]!; this.pool.zone = (i) => poolZone(this.layout, x, i);
    if (mayLeap && L.phase === 'waiting' && !leaving && this.wet.from > 0.034 && this.wet.to > 0.030) { L.aim(this.layout, x); L.phase = 'run'; this.running = 0; this.set = false; }
    this.pool.step(dt, leaving ? 1 : 0, L.phase === 'run' || L.phase === 'air' ? 0 : -1);
    if (L.phase === 'run') {
      // Come round behind the start, then commit: straight at it, flat out.
      const s = L.from, dir = Math.atan2(L.v.z, L.v.x), d = Math.hypot(s.x - f.x, s.z - f.z), bx = s.x - Math.cos(dir) * 0.45 - f.x, bz = s.z - Math.sin(dir) * 0.45 - f.z; this.running += dt;
      if (Math.hypot(bx, bz) < 0.16 || this.running > 2.5) this.set = true;
      this.pool.swim(f, dt, this.set ? Math.atan2(s.z - f.z, s.x - f.x) : Math.atan2(bz, bx), this.set ? 1.3 : 0.6, this.set ? 24 : 6);
      if (leaving) L.phase = 'done'; else if (d < 0.06) { L.jump(); f.seen = 0; out = { x: f.x, y: 0.05, z: f.z, vx: L.v.x * 0.5, vy: 1.7, vz: L.v.z * 0.5, share: 0.05, wide: 0.42, ring: 0.5 }; }
    } else if (L.phase === 'air') {
      f.beat += dt * 26; f.sway += (0.20 - f.sway) * (1 - Math.exp(-dt * 8));
      const landed = L.step(dt); f.x = L.p.x; f.z = L.p.z; f.heading = Math.atan2(L.v.z, L.v.x);
      if (landed) { f.speed = 0.9; f.seen = 0.4; out = { x: L.p.x, y: 0.05, z: L.p.z, vx: L.v.x * 0.35, vy: 1.9, vz: L.v.z * 0.3, share: 0.11, wide: 0.75, ring: 1 }; }
      // Water streams off it on the way up.
      else if (L.v.y > -1.2) out = { x: L.p.x - L.v.x * 0.03, y: L.p.y - L.v.y * 0.03, z: L.p.z, vx: L.v.x * 0.72, vy: L.v.y * 0.72, vz: L.v.z * 0.7, share: 0.0045, wide: 0.16, ring: 0 };
    }
    for (const g of this.pool.fish) if (!(g === f && L.phase === 'air')) g.seen = Math.max(0, Math.min(1, g.seen + dt * (leaving ? -3.2 : this.here > 0.4 ? 1.3 : 0)));
    return out;
  }

  private write(u: ShoalUniforms, fish: Fish[], margin: number): void {
    let x0 = 1e9, x1 = -1e9, z0 = 1e9, z1 = -1e9; fish.forEach((f, i) => { u.uFishA.value[i]!.set(f.x, f.y, f.z, 0); u.uFishC.value[i]!.set(Math.cos(f.heading), Math.sin(f.heading)); u.uFishB.value[i]!.set(f.length, f.beat, f.sway, f.seen); if (f.seen > 0) { x0 = Math.min(x0, f.x); x1 = Math.max(x1, f.x); z0 = Math.min(z0, f.z); z1 = Math.max(z1, f.z); } });
    u.uShoal.value.set((x0 + x1) / 2, (z0 + z1) / 2, x1 < x0 ? 0 : Math.hypot(x1 - x0, z1 - z0) / 2 + margin, x1 < x0 ? 0 : fish.length);
  }

  /** Before drawing. `back` = seconds the picture trails the newest step. */
  update(back: number): void {
    this.write(this.inside, this.lagoon.fish, 0.75); this.write(this.outside, this.here ? this.pool.fish : [], 0.35);
    const L = this.leap, up = L.phase === 'air'; this.mesh.visible = up; if (!up) return;
    const f = this.pool.fish[0]!, { p, v } = L, vy = v.y + 9.81 * back, m = this.mesh; m.position.set(p.x - v.x * back, p.y - v.y * back, p.z - v.z * back);
    // It points where it flies, and rolls a little so its silver flank, not its dark back, faces us whichever way it goes.
    const d = new THREE.Vector3(v.x, vy, v.z).normalize(), z = new THREE.Vector3().crossVectors(d, new THREE.Vector3(0, 1, 0)).normalize(), y = new THREE.Vector3().crossVectors(z, d);
    m.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(d, y, z)).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -Math.sign(v.x) * (0.34 + 0.25 * (vy / 4))));
    this.bend.value.set(f.sway * 1.1, f.beat);
  }

  dispose(): void { this.mesh.geometry.dispose(); (this.mesh.material as THREE.Material).dispose(); }
}
