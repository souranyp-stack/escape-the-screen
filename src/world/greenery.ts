import * as THREE from 'three';
import { bend, computeLip, ease, type Lip } from '../core/breach';
import type { Layout } from '../core/layout';
import { seeded } from '../core/random';
import { ROOT_DOORS, RootSystem, type RootSystem as Sys, type V3 } from '../core/roots';
import { seat, type Part } from './assets';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z);
/** Something small that lives on the frame. `lip` ones ride the bent corner. */
interface Bud { p: V3; n: THREE.Vector3; turn: number; size: number; at: number; lip: boolean }

/** Heart-shaped leaf with its stalk: stalk from the origin along +y, blade beyond it facing +z. uv = place on the blade. */
function heartLeaf(): THREE.BufferGeometry {
  const pos: number[] = [], uv: number[] = [], idx: number[] = [], rings = 7, seg = 30, stalk = 0.42;
  // Outline as distance from where the stalk joins, by angle from the tip.
  const K = [[0, 1.0], [0.16, 0.80], [0.45, 0.63], [0.9, 0.545], [1.5, 0.50], [2.1, 0.47], [2.6, 0.42], [2.95, 0.27], [Math.PI, 0.10]] as const;
  const rim = (a: number) => { a = Math.abs(a); let i = 0; while (i < K.length - 2 && a > K[i + 1]![0]) i++; const [a0, r0] = K[i]!, [a1, r1] = K[i + 1]!, t = (a - a0) / (a1 - a0); return r0 + (r1 - r0) * t * t * (3 - 2 * t) * 0.5 + (r1 - r0) * t * 0.5; };
  const put = (x: number, y: number, u = x, v = y) => { const fold = 0.30 * Math.abs(x) - 0.42 * x * x, droop = -0.30 * Math.max(y, 0) ** 2 - 0.10 * Math.min(y, 0) ** 2; pos.push(x, stalk + y, fold + droop + 0.018 * Math.sin(y * 13 + Math.abs(x) * 6) * Math.min(1, Math.abs(x) * 4)); uv.push(u, v); };
  put(0, 0);
  for (let j = 1; j <= rings; j++) for (let i = 0; i <= seg; i++) { const a = -Math.PI + (i / seg) * Math.PI * 2, r = rim(a) * (j / rings) ** 0.9; put(Math.sin(a) * r, Math.cos(a) * r); }
  for (let i = 0; i < seg; i++) idx.push(0, 2 + i, 1 + i);
  for (let j = 0; j < rings - 1; j++) for (let i = 0; i < seg; i++) { const a = 1 + j * (seg + 1) + i, b = a + seg + 1; idx.push(a, a + 1, b, a + 1, b + 1, b); }
  // The stalk: a thin bowed strip, seen from either side.
  const s = pos.length / 3; for (let i = 0; i <= 5; i++) { const t = i / 5; for (const k of [-1, 1]) { pos.push(k * 0.013 * (1.3 - 0.5 * t), t * stalk, -0.10 * Math.sin(t * Math.PI) * (1 - t * 0.4)); uv.push(9, 0); } if (i) { const a = s + i * 2; idx.push(a - 2, a - 1, a, a - 1, a + 1, a); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** A cushion of moss: short shoots leaning out in every direction, dark at the root and light at the tip. */
function mossTuft(seed: number, shoots: number): THREE.BufferGeometry {
  const r = seeded(seed), pos: number[] = [], nor: number[] = [], col: number[] = [], up = V(0, 1, 0), s = V(), d = V(), n = V();
  for (let i = 0; i < shoots; i++) {
    const a = i * 2.39996, q = Math.sqrt((i + 0.5) / shoots), lean = q * 1.25; d.set(Math.cos(a) * Math.sin(lean), Math.cos(lean), Math.sin(a) * Math.sin(lean)).normalize();
    s.crossVectors(d, up); if (s.lengthSq() < 0.01) s.set(1, 0, 0); s.normalize().applyAxisAngle(d, r() * 3.1);
    const b = V(Math.cos(a) * q * 0.42, 0, Math.sin(a) * q * 0.42), L = 0.42 + r() * 0.5, w = 0.085 + r() * 0.05, tip = b.clone().addScaledVector(d, L), mid = b.clone().addScaledVector(d, L * 0.55);
    n.copy(d).lerp(up, 0.35).normalize();
    for (const [p, c] of [[b.clone().addScaledVector(s, -w * 0.5), 0.30], [mid.clone().addScaledVector(s, w), 0.80], [tip, 1.25], [b.clone().addScaledVector(s, w * 0.5), 0.30], [tip, 1.25], [mid.clone().addScaledVector(s, -w), 0.80]] as const) { pos.push(p.x, p.y, p.z); nor.push(n.x, n.y, n.z); col.push(c, c, c * 0.92); }
  }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/**
 * What grows on the roots and the frame: heart leaves on the creepers, moss where it stays wet, and a few ferns.
 * All of it is fixed to the window, so it only has to be placed again while it grows.
 */
export class Greenery {
  readonly group = new THREE.Group();
  private readonly leaf: THREE.InstancedMesh; private readonly moss: THREE.InstancedMesh; private readonly ferns: THREE.InstancedMesh[];
  private leaves: { p: THREE.Vector3; q: THREE.Quaternion; size: number; s: number; root: number; at: number }[] = [];
  private tufts: Bud[] = []; private sprigs: (Bud & { kind: number })[] = [];
  private lip!: Lip; private was = { g: -1, open: -1 };
  private readonly fernFit: THREE.Matrix4[];

  constructor(l: Layout, private readonly sys: Sys, fern: Part[], fine: boolean) {
    const leafMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.36, side: THREE.DoubleSide, envMapIntensity: 0.8 });
    leafMat.onBeforeCompile = (s) => {
      s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nvarying vec2 vLeaf;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvLeaf = uv;');
      s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
        varying vec2 vLeaf; float vein;
        // Side veins leave the midrib and sweep towards the tip.
        float veins(vec2 p){ float x = abs(p.x), y = p.y - x*.95 + x*x*.35, k = abs(fract(y*5.6 + .15) - .5)/5.6, w = .012*(1. - x*1.3), px = max(fwidth(p.x), fwidth(p.y)); return max(1. - smoothstep(.004, .016*(1. - .6*p.y) + px, x), (1. - smoothstep(w*.3, w + px, k))*.75*min(1., .02/(px + .01))*smoothstep(.55, .40, x)); }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          if(vLeaf.x > 5.) { diffuseColor.rgb *= vec3(.16,.15,.045); vein = 0.; }
          else { vein = veins(vLeaf); float rim = length(vLeaf)*1.2; diffuseColor.rgb *= mix(vec3(.036,.120,.018), vec3(.075,.205,.026), smoothstep(.1, .9, rim)*.6 + .25*sin(vLeaf.y*9.)*.3); diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.21,.33,.085)*vColor.rgb, vein*.62); }`)
        // Quilted between the veins. Kept broad: a sharp crease would break into dots at a distance.
        // Quilted between the veins. The slope is worked out exactly: measured from pixel to pixel it breaks into dots.
        .replace('#include <normal_fragment_maps>', `if(vLeaf.x < 5.){
          float x = abs(vLeaf.x), a = (vLeaf.y - x*.95 + x*x*.35)*35.186 + .94, e = smoothstep(0., .12, x), sl = -sin(a)*35.186*.0034*e; vec2 g = vec2(sl*(-.95 + .7*x)*sign(vLeaf.x), sl);
          vec3 p1 = dFdx(-vViewPosition), p2 = dFdy(-vViewPosition), u = cross(p2, normal), v = cross(normal, p1); vec2 d1 = dFdx(vLeaf), d2 = dFdy(vLeaf); vec3 T = u*d1.x + v*d2.x, B = u*d1.y + v*d2.y;
          normal = normalize(normal - (T*g.x + B*g.y)*inversesqrt(max(max(dot(T,T), dot(B,B)), 1e-12))*faceDirection); }`)
        // Sunlight that comes through from the back, yellower than what bounces off the front.
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          #if NUM_DIR_LIGHTS > 0
          { float through = max(dot(-normal, directionalLights[0].direction), 0.); reflectedLight.directDiffuse += through*directionalLights[0].color*vec3(.17,.30,.025)*(1. - .5*vein)*RECIPROCAL_PI*1.6*vColor.rgb; }
          #endif`);
    };
    this.leaf = new THREE.InstancedMesh(heartLeaf(), leafMat, l.raise ? 64 : 40);
    this.moss = new THREE.InstancedMesh(mossTuft(5, fine ? 30 : 16), new THREE.MeshStandardMaterial({ roughness: 0.95, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.4 }), fine ? 1100 : 520);
    const kinds = [fern[2] ?? fern[0]!, fern[1] ?? fern[0]!]; // the two smallest
    const fernMat = new THREE.MeshStandardMaterial({ map: kinds[0]!.map, normalMap: kinds[0]!.normal, roughness: 0.6, side: THREE.DoubleSide, alphaTest: 0.45, envMapIntensity: 0.5 });
    this.fernFit = kinds.map((k) => seat(k.geometry, 1, 'x'));
    this.ferns = kinds.map((k) => new THREE.InstancedMesh(k.geometry.clone(), fernMat, 4));
    for (const m of [this.leaf, this.moss, ...this.ferns]) { m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.group.add(m); }
    this.leaf.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.leaf.instanceMatrix.count * 3).fill(1), 3);
    this.moss.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(this.moss.instanceMatrix.count * 3).fill(1), 3);
    this.group.visible = false;
    this.setLayout(l);
  }

  setLayout(l: Layout): void {
    this.lip = computeLip(l); this.was = { g: -1, open: -1 };
    const r = seeded(404), wide = l.kind === 'landscape', sill = l.opening.y - l.opening.h / 2, y0 = -l.win.h / 2, X = V(1, 0, 0), Y = V(0, 1, 0);
    // Roots only follow the frame once routed; do it for the window at home.
    this.sys.rest({ x: l.home.x, y: l.home.y, yaw: 0, roll: 0 });
    this.leaves = [];
    this.sys.strands.forEach((s, root) => {
      const n = s.spec.leaves ?? 0;
      for (let i = 0; i < n; i++) {
        const d = s.spec.len * (0.30 + 0.66 * ((i + 0.5 + (r() - 0.5) * 0.5) / n)), k = Math.min(s.n - 2, Math.round(d / s.gap)), g = s.goal[k]!, o = V(...s.out[k]!); if (o.lengthSq() < 0.2) o.set(-0.4, 0, 0.9); o.normalize();
        // The tip hangs; the face turns to the light, up and to the right.
        const flip = i % 2 ? 1 : -1, tip = V(flip * (0.5 + r() * 0.5) - 0.25, -0.15 - r() * 0.65, 0.25 + r() * 0.3).addScaledVector(o, 0.35).normalize(), face = V(0.25 + (r() - 0.5) * 0.7, 0.55 + r() * 0.3, 0.85).addScaledVector(o, 0.3); face.addScaledVector(tip, -face.dot(tip)).normalize();
        const m = new THREE.Matrix4().makeBasis(V().crossVectors(tip, face).normalize(), tip, face);
        this.leaves.push({ p: V(...g).addScaledVector(o, s.rad[k]! * 0.6), q: new THREE.Quaternion().setFromRotationMatrix(m), size: (0.125 + 0.075 * r()) * (1 - 0.25 * (i / n)), s: d, root, at: r() });
      }
    });
    const c = new THREE.Color(); this.leaves.forEach((_, i) => { const w = r(); this.leaf.setColorAt(i, c.setRGB(0.85 + 0.5 * w, 0.88 + 0.28 * w, 0.75 + 0.3 * r(), THREE.LinearSRGBColorSpace)); });

    // Moss: thick round the seam and down the bend, where water always runs; thin patches where roots cross the sill.
    this.tufts = []; const most = this.moss.instanceMatrix.count, lip = this.lip, N = V(0, 0.5, 0.86).normalize();
    const patch = (x: number, spread: number, n: number, onLip: boolean, at: number, low = 0.7) => {
      for (let i = 0; i < n && this.tufts.length < most; i++) {
        const g = (r() + r() + r() - 1.5) / 1.5, px = x + g * spread, v = r() ** 1.7 * low, top = r() < 0.30; if (px < -l.win.w / 2 + 0.2 || px > lip.x1 - 0.02) continue;
        const p: V3 = top ? [px, sill + 0.002, -0.012 - 0.085 * r()] : [px, sill - 0.006 - v * (sill - y0), v < 0.12 ? -0.010 : 0.0];
        this.tufts.push({ p, n: top ? Y : v < 0.12 ? N : V(0, 0.12, 1).normalize(), turn: r() * 6.28, size: (0.013 + 0.019 * r()) * (1 - 0.55 * v / low) * (1 - 0.35 * Math.abs(g)), at: at + 0.35 * Math.abs(g) + 0.1 * r(), lip: onLip });
      }
    };
    const f = most / 1100;
    patch(lip.x0 + lip.ramp * 0.45, lip.ramp * 0.75, 430 * f, true, 0.12, 0.85); patch(lip.x1 - 0.07, 0.14, 130 * f, true, 0.2, 0.9);
    const doors = wide ? ROOT_DOORS : ROOT_DOORS.slice(1); doors.forEach((x, i) => patch(x + 0.02, 0.15 + 0.03 * i, 170 * f, false, 0.22 + 0.1 * i, 0.42));
    this.tufts.forEach((_, i) => { const w = r(), o = r() < 0.22; this.moss.setColorAt(i, o ? c.setRGB(0.36 + 0.10 * w, 0.27, 0.045, THREE.LinearSRGBColorSpace) : c.setRGB(0.15 + 0.10 * w, 0.235 + 0.10 * w, 0.032, THREE.LinearSRGBColorSpace)); });

    this.sprigs = [
      { p: [doors[0]! + 0.10, sill + 0.004, -0.05], n: V(0.1, 0.75, 0.6).normalize(), turn: 0.4, size: 0.34, at: 0.36, lip: false, kind: 0 },
      { p: [doors[1] ?? 0, sill + 0.004, -0.05], n: V(-0.2, 0.8, 0.5).normalize(), turn: 2.4, size: 0.30, at: 0.48, lip: false, kind: 1 },
      { p: [lip.x0 + 0.05, sill + 0.002, -0.04], n: V(-0.3, 0.8, 0.5).normalize(), turn: 4.0, size: 0.24, at: 0.55, lip: true, kind: 0 },
    ];
    for (const m of [this.leaf, this.moss]) if (m.instanceColor) m.instanceColor.needsUpdate = true;
    void X;
  }

  /** `open` is how far the corner stands open, `grown` the age of the roots. */
  update(grown: number, open: number): void {
    this.group.visible = grown > 0;
    if (!grown || (grown === this.was.g && Math.abs(open - this.was.open) < 1e-4)) return;
    this.was = { g: grown, open };
    const M = new THREE.Matrix4(), Q = new THREE.Quaternion(), P = V(), S = V(), Y = V(0, 1, 0), T = new THREE.Quaternion(), pop = (t: number) => { t = Math.min(Math.max(t, 0), 1); return t * t * (3 - 2 * t); };
    this.leaves.forEach((k, i) => {
      const spec = this.sys.strands[k.root]!.spec, past = RootSystem.reach(spec, grown) - k.s, t = pop(past / 0.55), z = k.size * t;
      // It unrolls as it grows: folded narrow at first, then broad.
      this.leaf.setMatrixAt(i, M.compose(P.copy(k.p), T.copy(k.q).multiply(Q.setFromAxisAngle(V(1, 0, 0), (1 - t) * 1.1)), S.set(z * (0.35 + 0.65 * t), z, z)));
    });
    this.leaf.count = this.leaves.length; this.leaf.instanceMatrix.needsUpdate = true;
    const place = (b: Bud, size: number, fit?: THREE.Matrix4) => {
      let n = b.n; P.set(...b.p);
      if (b.lip) { P.set(...bend(this.lip, open, b.p)); const a = 0.34 * open * ease(this.lip, Math.min(b.p[0], this.lip.x1)); n = b.n.clone().applyAxisAngle(V(1, 0, 0), a); }
      M.compose(P, Q.setFromUnitVectors(Y, n).multiply(T.setFromAxisAngle(Y, b.turn)), S.setScalar(size)); if (fit) M.multiply(fit); return M;
    };
    this.tufts.forEach((b, i) => this.moss.setMatrixAt(i, place(b, b.size * pop((grown - b.at) / 0.28))));
    this.moss.count = this.tufts.length; this.moss.instanceMatrix.needsUpdate = true;
    this.ferns.forEach((m, kind) => { let n = 0; for (const b of this.sprigs) if (b.kind === kind) m.setMatrixAt(n++, place(b, b.size * pop((grown - b.at) / 0.35), this.fernFit[kind])); m.count = n; m.instanceMatrix.needsUpdate = true; });
  }

  dispose(): void { for (const m of [this.leaf, this.moss, ...this.ferns]) { m.geometry.dispose(); (m.material as THREE.Material).dispose(); m.dispose(); } }
}
