import * as THREE from 'three';
import { GLASS_Z, type Layout } from '../core/layout';
import type { Tier } from '../core/quality';
import { computeTank, type Push } from '../core/tank';
import type { Assets } from './assets';
import { plantIsland, type Kit } from './island';
import { createNoiseLattice, createTerrain, DOMAIN } from './terrain';
import { Water } from './water';
import { shoalUniforms, type ShoalUniforms } from './wildlife';
import {
  COMMON, DEPTH_FRAG, DEPTH_VERT, FRAG_HEAD, LEAF_FRAG, MODEL_VERT, PLAN_FRAG, PLAN_VERT, ROCK_FRAG, SAND_FRAG, SECTION_FRAG, SECTION_VERT,
  SKY_FRAG, SKY_VERT, SURFACE_FRAG, SURFACE_VERT, TERRAIN_VERT, VERT_HEAD,
} from './lagoonShaders';

/** Direction towards the sun: high, off to the right and a little behind the viewer, as in the reference. */
export const SUN_DIR = new THREE.Vector3(0.47, 0.68, 0.50).normalize();

const PLAN_SIZE = 1024;
const SHADOW_SIZE = 2048;
type Uniforms = Record<string, THREE.IUniform>;

/** Everything seen through the glass. `root` is parented to the window, so it travels with it. */
export class Lagoon {
  readonly scene = new THREE.Scene();
  /** Copies the window's transform; `root` sits at the waterline on the glass. */
  readonly carrier = new THREE.Group();
  private readonly corner = new THREE.Vector3(); private readonly rect = new THREE.Vector4();
  readonly root = new THREE.Group();
  readonly uniforms;
  readonly terrain = createTerrain();
  readonly noise = createNoiseLattice();
  private readonly section: THREE.Mesh;
  private readonly sea: THREE.Mesh;
  /** The same sea once more with fish in it, drawn only in the small rectangle where they are: they would slow every other pixel. */
  private readonly fishy: THREE.Mesh;
  private readonly sky: THREE.Mesh;
  private readonly materials: THREE.RawShaderMaterial[] = [];
  private readonly casters: THREE.InstancedMesh[] = [];
  private readonly solids: THREE.InstancedMesh[] = [];
  /** Rocks the sea draws by itself; see `sunk` in island.ts. */
  private readonly sunk: THREE.InstancedMesh[] = [];
  private readonly leaves: { mesh: THREE.InstancedMesh; full: number }[] = [];
  private readonly plan: THREE.WebGLRenderTarget;
  private readonly shadow: THREE.WebGLRenderTarget;
  private mirror: THREE.WebGLRenderTarget | null = null;
  private readonly white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
  private readonly flat = new THREE.DataTexture(new Uint8Array([128, 128, 255, 255]), 1, 1);
  private baked = false;
  private layout: Layout;
  /** The tank has been rebuilt and still has to be filled. */
  private dry = true;
  water!: Water;

  constructor(layout: Layout, private tier: Tier, assets: Assets, private readonly outlet: Uniforms, readonly shoal: ShoalUniforms = shoalUniforms()) {
    const m = assets.maps;
    this.layout = layout;
    this.white.colorSpace = THREE.SRGBColorSpace;
    this.white.needsUpdate = this.flat.needsUpdate = true;
    this.plan = new THREE.WebGLRenderTarget(PLAN_SIZE, PLAN_SIZE, { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const depth = new THREE.DepthTexture(SHADOW_SIZE * 2, SHADOW_SIZE, THREE.UnsignedIntType);
    depth.compareFunction = THREE.LessEqualCompare;
    depth.minFilter = depth.magFilter = THREE.LinearFilter;
    this.shadow = new THREE.WebGLRenderTarget(SHADOW_SIZE * 2, SHADOW_SIZE, { depthTexture: depth, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });

    this.uniforms = {
      uTime: { value: 0 }, uScreen: { value: 1 }, uClip: { value: 0 }, uSea: { value: 0 }, uReflectOn: { value: 0 },
      uShift: { value: 0 }, uTank: { value: new THREE.Vector4(0, 1, 0, 1) },
      uSurf: { value: null as THREE.Texture | null }, uFlow: { value: null as THREE.Texture | null }, uPixels: { value: new THREE.Vector2(1, 1) },
      uSun: { value: SUN_DIR }, uCam: { value: new THREE.Vector3() },
      uDomain: { value: new THREE.Vector4(DOMAIN.x, DOMAIN.z, DOMAIN.w, DOMAIN.d) },
      uTerrain: { value: this.plan.texture }, uNoise: { value: this.noise },
      uWaves: { value: m.waves }, uCaustics: { value: m.caustics }, uFoam: { value: m.foam }, uSky: { value: m.sky },
      uRock: { value: m.rock }, uRockN: { value: m['rock-n'] }, uSand: { value: m.sand }, uSandN: { value: m['sand-n'] }, uDunes: { value: m['dunes-n'] },
      uReflect: { value: null as THREE.Texture | null },
      uShadow: { value: depth }, uShadowNear: { value: new THREE.Matrix4() }, uShadowFar: { value: new THREE.Matrix4() },
      uSteps: { value: tier.marchSteps }, ...this.shoal,
    };
    this.scene.add(this.carrier);
    this.carrier.add(this.root);

    const kit: Kit = {
      assets, terrain: this.terrain, detail: tier.foliage,
      rock: (map, normal, o = {}) => this.material(MODEL_VERT, ROCK_FRAG, {
        uMap: { value: map }, uNormal: { value: normal ?? this.flat }, uBump: { value: o.bump ?? 1 }, uGain: { value: o.gain ?? 1 }, uWind: { value: 0 },
        uKind: { value: new THREE.Vector4(o.detail ?? 0.8, o.tide ?? 0.3, o.moss ?? 0.5, o.scale ?? 0.6) }, uLeaf: { value: new THREE.Vector4() },
      }, { side: THREE.DoubleSide }),
      leaf: (map, normal, o = {}) => this.material(MODEL_VERT, LEAF_FRAG, {
        uMap: { value: map ?? this.white }, uNormal: { value: normal ?? this.flat }, uBump: { value: normal ? o.bump ?? 1 : 0 }, uGain: { value: o.gain ?? 1 },
        uLeaf: { value: new THREE.Vector4(map ? 1 : 0, o.gloss ?? 1, 0, 0) }, uWind: { value: o.wind ?? 1 },
      }, { side: THREE.DoubleSide, alphaToCoverage: true }),
      add: (geometry, material, matrices, o = {}) => {
        const mesh = new THREE.InstancedMesh(geometry, material, matrices.length);
        matrices.forEach((x, i) => mesh.setMatrixAt(i, x));
        mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(matrices.length * 3).fill(1), 3);
        o.tints?.forEach((c, i) => mesh.setColorAt(i, c));
        mesh.renderOrder = o.leaf ? 1 : 0;
        if (o.sunk) { mesh.frustumCulled = false; this.sunk.push(mesh); this.solids.push(mesh); return mesh; }
        this.root.add(mesh);
        if (o.leaf) this.leaves.push({ mesh, full: matrices.length });
        if (o.cast !== false) this.casters.push(mesh);
        if (o.solid) this.solids.push(mesh);
        return mesh;
      },
    };
    plantIsland(kit);

    const sand = new THREE.Mesh(this.sandGeometry(), this.material(TERRAIN_VERT, SAND_FRAG));
    sand.renderOrder = 2;
    this.sea = new THREE.Mesh(this.waterGeometry(tier.waterSegments), this.material(SURFACE_VERT, SURFACE_FRAG, {}, { side: THREE.DoubleSide }));
    this.sea.renderOrder = 3;
    const live = this.material(SURFACE_VERT, SURFACE_FRAG, {}, { side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2 }); live.defines.FISHY = '';
    this.fishy = new THREE.Mesh(this.sea.geometry, live); this.fishy.renderOrder = 3.5;
    this.fishy.onBeforeRender = (r, _s, camera) => { r.state.scissor(this.fishRect(r, camera)); r.state.setScissorTest(true); };
    this.fishy.onAfterRender = (r) => { r.state.setScissorTest(false); };
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(900, 48, 24), this.material(SKY_VERT, SKY_FRAG, {}, { side: THREE.DoubleSide, depthWrite: false }));
    this.sky.renderOrder = 4; // nearest first, so hidden pixels are never shaded
    this.section = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.material(SECTION_VERT, SECTION_FRAG, {}, { alphaToCoverage: true }));
    this.root.add(sand, this.sea, this.fishy, this.sky, this.section);

    // Everything here only exists where the aperture marked the stencil.
    for (const x of this.materials) { x.stencilWrite = true; x.stencilRef = 1; x.stencilFunc = THREE.EqualStencilFunc; }
    for (const o of this.root.children) o.frustumCulled = false;
    this.setLayout(layout);
  }

  private material(v: string, f: string, own: Uniforms = {}, extra: THREE.ShaderMaterialParameters = {}): THREE.RawShaderMaterial {
    const m = new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3,
      uniforms: { ...this.uniforms, ...own },
      defines: { SHIFTED: f === SAND_FRAG ? '1.' : '0.' },
      vertexShader: VERT_HEAD + COMMON + v,
      fragmentShader: FRAG_HEAD + COMMON + f,
      ...extra,
    });
    // Scans carry no `aux`: mid tint, open sky, wind from their own height.
    (m as unknown as { defaultAttributeValues: Record<string, number[]> }).defaultAttributeValues = { aux: [0.5, 1, -1, 0] };
    this.materials.push(m);
    return m;
  }

  /** A tank cut to the frame. Rebuilt only when the frame's proportions or the quality change; otherwise the water carries on. */
  private buildWater(): void {
    const t = computeTank(this.layout, this.tier.tank, (d) => this.terrain.shoreX(-d)), old = this.water as Water | undefined;
    if (old && JSON.stringify(old.tank) === JSON.stringify(t)) return;
    old?.dispose();
    this.water = new Water(t, COMMON, this.uniforms, this.outlet);
    const u = this.uniforms;
    u.uTank.value.set(t.xi0, 1 / (t.xi1 - t.xi0), t.shear, 1 / t.a);
    u.uSurf.value = this.water.surf.texture;
    u.uFlow.value = this.water.flow;
    this.dry = true;
  }

  private sandGeometry(): THREE.BufferGeometry {
    const nx = 260, nz = 260, pos = new Float32Array((nx + 1) * (nz + 1) * 3), index: number[] = [];
    for (let j = 0; j <= nz; j++) {
      const z = 0.02 - ((j / nz) ** 1.6) * 27; // denser rows close to the glass, where the camera is
      for (let i = 0; i <= nx; i++) {
        const x = -15.5 + (i / nx) * 24, k = (j * (nx + 1) + i) * 3;
        pos[k] = x; pos[k + 1] = this.terrain.height(x, z); pos[k + 2] = z;
        if (i < nx && j < nz) { const a = j * (nx + 1) + i, b = a + nx + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(index);
    g.computeVertexNormals();
    return g;
  }

  private waterGeometry(segs: number): THREE.BufferGeometry {
    const nz = Math.round(segs * 0.7), pos: number[] = [], index: number[] = [];
    for (let j = 0; j <= nz; j++) {
      const t = j / nz, z = 0.01 - (t * 2.4 + t ** 6 * 640), half = 5 + -z * 0.75; // widens with distance so the horizon is always covered
      for (let i = 0; i <= segs; i++) {
        pos.push((i / segs * 2 - 1) * half, 0, z);
        if (i < segs && j < nz) { const a = j * (segs + 1) + i, b = a + segs + 1; index.push(a, a + 1, b, b, a + 1, b + 1); }
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(index);
    return g;
  }

  /** Runs once, and again after a lost context: the sun never moves, so its shadows only need drawing once. */
  bake(r: THREE.WebGLRenderer): void {
    const u = this.uniforms, shift = u.uShift.value, scene = new THREE.Scene(), holder = new THREE.Group();
    const parents = new Map<THREE.Object3D, THREE.Material | THREE.Material[]>();
    const temp: THREE.Material[] = [];
    const borrow = (list: THREE.InstancedMesh[], v: string, f: string, own: Uniforms) => {
      for (const o of list) {
        const src = o.material as THREE.RawShaderMaterial;
        parents.set(o, src);
        const m = new THREE.RawShaderMaterial({
          glslVersion: THREE.GLSL3, vertexShader: VERT_HEAD + COMMON + v, fragmentShader: FRAG_HEAD + COMMON + f, side: THREE.DoubleSide,
          uniforms: { ...u, uMap: src.uniforms.uMap!, uLeaf: src.uniforms.uLeaf!, uWind: { value: 0 }, ...own },
        });
        temp.push(m); o.material = m; holder.add(o);
      }
    };
    const giveBack = () => { for (const [o, m] of parents) { (o as THREE.Mesh).material = m as THREE.Material; if (this.sunk.includes(o as THREE.InstancedMesh)) o.removeFromParent(); else this.root.add(o); } parents.clear(); };
    const old = r.getRenderTarget();
    scene.add(holder);
    u.uShift.value = 0;
    u.uTerrain.value = null as unknown as THREE.Texture; // never read while it is being written

    // 1. Height map seen from above.
    const quad = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1, PLAN_SIZE / 8, PLAN_SIZE / 8), undefined, 1);
    quad.setMatrixAt(0, new THREE.Matrix4()); quad.frustumCulled = false;
    const base: THREE.IUniform = { value: this.terrain.texture };
    const ground = new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader: VERT_HEAD + COMMON + PLAN_VERT, fragmentShader: FRAG_HEAD + COMMON + PLAN_FRAG, side: THREE.DoubleSide, uniforms: { ...u, uWind: { value: 0 }, uIsRock: { value: 0 }, uBase: base } });
    quad.material = ground; temp.push(ground);
    borrow(this.solids, PLAN_VERT, PLAN_FRAG, { uIsRock: { value: 1 }, uBase: base });
    scene.add(quad);
    const cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 2);
    r.setRenderTarget(this.plan); r.clear(); r.render(scene, cam);
    giveBack(); scene.remove(quad); quad.geometry.dispose();
    u.uTerrain.value = this.plan.texture;

    // 2. The sun's view of the beach on the left of the atlas, of the arch on the right.
    borrow(this.casters, DEPTH_VERT, DEPTH_FRAG, {});
    const views: [THREE.Box3, THREE.Matrix4][] = [
      [new THREE.Box3(new THREE.Vector3(-13, -0.6, -27), new THREE.Vector3(6.5, 8, 1)), u.uShadowNear.value],
      [new THREE.Box3(new THREE.Vector3(-6, 0, -146), new THREE.Vector3(68, 32, -104)), u.uShadowFar.value],
    ];
    r.setRenderTarget(this.shadow); this.shadow.scissorTest = false; this.shadow.viewport.set(0, 0, SHADOW_SIZE * 2, SHADOW_SIZE); r.setRenderTarget(this.shadow); r.clear();
    views.forEach(([box, out], i) => {
      const c = new THREE.OrthographicCamera(), mid = box.getCenter(new THREE.Vector3());
      c.position.copy(mid).addScaledVector(SUN_DIR, 60); c.up.set(0, 0, -1); c.lookAt(mid); c.updateMatrixWorld();
      const b = new THREE.Box3(), p = new THREE.Vector3();
      for (let k = 0; k < 8; k++) b.expandByPoint(p.set(k & 1 ? box.max.x : box.min.x, k & 2 ? box.max.y : box.min.y, k & 4 ? box.max.z : box.min.z).applyMatrix4(c.matrixWorldInverse));
      Object.assign(c, { left: b.min.x, right: b.max.x, bottom: b.min.y, top: b.max.y, near: -b.max.z - 30, far: -b.min.z + 30 });
      c.updateProjectionMatrix();
      this.shadow.viewport.set(i * SHADOW_SIZE, 0, SHADOW_SIZE, SHADOW_SIZE);
      r.setRenderTarget(this.shadow); r.render(scene, c);
      out.set(0.25, 0, 0, 0.25 + i * 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(c.projectionMatrix).multiply(c.matrixWorldInverse);
    });
    giveBack();
    u.uShift.value = shift;
    for (const m of temp) m.dispose();
    r.setRenderTarget(old);
    this.baked = true;
    this.refill(r);
  }

  /** Where this camera stands in lagoon space. Every mesh hangs directly off `root`, so one answer serves all. */
  look(camera: THREE.Camera): void {
    this.uniforms.uCam.value.setFromMatrixPosition(camera.matrixWorld);
    this.root.worldToLocal(this.uniforms.uCam.value);
  }

  /**
   * Draws the scene upside down through the water plane, for still-water reflections. `area` is the part
   * of the canvas (0..1) the sea can cover. When not `fresh` the last picture is kept.
   */
  reflect(r: THREE.WebGLRenderer, camera: THREE.Camera, width: number, height: number, area: { x: number; y: number; w: number; h: number }, fresh: boolean): void {
    const s = this.tier.mirror, u = this.uniforms;
    u.uReflectOn.value = 0;
    if (!s || !this.baked) return;
    if (this.mirror && !fresh) { u.uReflectOn.value = 1; return; }
    const w = Math.round(width * s), h = Math.round(height * s);
    if (!this.mirror || this.mirror.width !== w || this.mirror.height !== h) {
      this.mirror?.dispose();
      this.mirror = new THREE.WebGLRenderTarget(w, h, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
      this.mirror.scissorTest = true;
    }
    // Only the sea looks into this picture, so only the part of the window it can fill is drawn.
    this.mirror.scissor.set(Math.max(0, Math.floor(area.x * w)), Math.max(0, Math.floor(area.y * h)), Math.ceil(area.w * w), Math.ceil(area.h * h));
    const hidden = [this.sea, this.section], fishy = this.fishy.visible; this.fishy.visible = false;
    u.uReflect.value = null; u.uClip.value = 1; u.uScreen.value = 0;
    this.root.scale.y = -1; this.root.position.y += u.uSea.value * 2; this.root.updateMatrixWorld(true);
    for (const o of hidden) o.visible = false;
    this.thin(0.4);
    this.look(camera);
    r.setRenderTarget(this.mirror); r.clear(); r.render(this.scene, camera);
    for (const o of hidden) o.visible = true; this.fishy.visible = fishy;
    this.thin(1);
    this.root.scale.y = 1; this.root.position.y -= u.uSea.value * 2; this.root.updateMatrixWorld(true);
    u.uReflect.value = this.mirror.texture; u.uClip.value = 0; u.uScreen.value = 1;
    u.uPixels.value.set(width, height);
    u.uReflectOn.value = 1;
  }

  /** Fish are drawn on screen only, never in the blurred mirrors. */
  set fishOn(on: boolean) { this.fishy.visible = on && this.shoal.uShoal.value.w > 0; }

  /** Drawing-buffer pixels covering every fish, its shadow, and the water in front that bends them into view. */
  private fishRect(r: THREE.WebGLRenderer, camera: THREE.Camera): THREE.Vector4 {
    const c = r.domElement, v = this.corner; let x0 = 1, x1 = -1, y0 = 1, y1 = -1;
    for (let i = 0; i < this.shoal.uShoal.value.w; i++) { const f = this.shoal.uFishA.value[i]!; for (let k = 0; k < 8; k++) {
      v.set(f.x + (k & 1 ? 0.36 : -0.36), k & 2 ? 0.14 : -0.12, f.z + (k & 4 ? 0.62 : -0.36)).applyMatrix4(this.root.matrixWorld); v.project(camera);
      x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); y0 = Math.min(y0, v.y); y1 = Math.max(y1, v.y); } }
    const X = Math.floor((Math.max(x0, -1) + 1) / 2 * c.width), Y = Math.floor((Math.max(y0, -1) + 1) / 2 * c.height);
    return this.rect.set(X, Y, Math.max(0, Math.ceil((Math.min(x1, 1) + 1) / 2 * c.width) - X), Math.max(0, Math.ceil((Math.min(y1, 1) + 1) / 2 * c.height) - Y));
  }

  /** Reflections are blurred, so they get by with a share of the big leaf batches. */
  thin(share: number): void {
    for (const { mesh, full } of this.leaves) mesh.count = full > 12 ? Math.ceil(full * share) : full;
  }

  setLayout(l: Layout): void {
    this.root.position.set(l.opening.x, l.waterY, GLASS_Z - 0.01);
    this.uniforms.uShift.value = l.shoreShift;
    this.layout = l;
    this.buildWater();
    const bottom = l.opening.y - l.opening.h / 2 - l.waterY - 0.02, top = 1.0;
    this.section.geometry.dispose();
    this.section.geometry = new THREE.PlaneGeometry(l.opening.w + 0.04, top - bottom).translate(0, (top + bottom) / 2, 0);
  }

  setTier(t: Tier): void {
    this.tier = t;
    this.uniforms.uSteps.value = t.marchSteps;
    this.sea.geometry.dispose();
    this.fishy.geometry = this.sea.geometry = this.waterGeometry(t.waterSegments);
    this.buildWater();
    if (!t.mirror) { this.uniforms.uReflectOn.value = 0; this.uniforms.uReflect.value = null; this.mirror?.dispose(); this.mirror = null; }
  }

  /** Level of the open sea, 0 or below. */
  set seaLevel(v: number) { this.uniforms.uSea.value = this.water.sea = v; }

  /** Moves the water on by one tick of the clock. */
  tick(r: THREE.WebGLRenderer, dt: number, push: Push, swell: number): void {
    if (this.dry) this.refill(r);
    this.water.step(r, dt, push, swell);
  }

  private refill(r: THREE.WebGLRenderer): void {
    if (!this.baked) return;
    this.uniforms.uSurf.value = this.uniforms.uFlow.value = null; // never read while they are being written
    this.water.fill(r);
    this.uniforms.uSurf.value = this.water.surf.texture;
    this.dry = false;
  }

  update(r: THREE.WebGLRenderer, time: number): void {
    if (this.dry) this.refill(r);
    this.uniforms.uTime.value = time;
    this.water.publish(r);
    this.uniforms.uFlow.value = this.water.flow;
  }

  dispose(): void {
    this.root.traverse((o) => { if (o instanceof THREE.Mesh) o.geometry.dispose(); if (o instanceof THREE.InstancedMesh) o.dispose(); });
    for (const m of this.sunk) { m.geometry.dispose(); m.dispose(); }
    for (const m of this.materials) m.dispose();
    for (const t of [this.terrain.texture, this.noise, this.white, this.flat]) t.dispose();
    this.water.dispose(); this.plan.dispose(); this.shadow.depthTexture?.dispose(); this.shadow.dispose(); this.mirror?.dispose();
  }
}
