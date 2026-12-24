import * as THREE from 'three';
import { computeLip, type Lip } from '../core/breach';
import { CAMERA_Z, COVE, FOLDER_W, WALL_Z, type Layout } from '../core/layout';
import type { Tier } from '../core/quality';
import {
  DROP_FRAG, DROP_FRAG_DRAW, DROP_VERT, EMIT_FRAG, FLOOR_BED, LAND_FRAG, LAND_VERT, POOL_FRAG, POOL_SURF_FRAG, PROBE_FRAG, RIPPLE_FRAG, SHEET_FRAG, SHEET_VERT,
} from './spillShaders';
import type { Water } from './water';
import { QUAD_VERT } from './waterShaders';
import { Readback } from './readback';
import type { Splash } from './wildlife';

/** Ticks a parcel can be followed for. A window hung high needs longer. */
const rowsFor = (l: Layout) => (l.raise ? 176 : 80), TONGUE = 6;
/** Parcels leave on every tick, so the sheet bends smoothly however fast the window moves. What they do on landing is worked out every other tick: each pass has a fixed cost, which adds up when the GPU is shared. */
const PER_STEP = 2;
type U = Record<string, THREE.IUniform>;
type RT = THREE.WebGLRenderTarget;

/** What the desk needs to draw the pool. Shared by reference with the floor's material. */
export interface PoolUniforms { tPool: { value: THREE.Texture | null }; tPoolFx: { value: THREE.Texture | null }; uPoolDom: { value: THREE.Vector4 }; uPoolCells: { value: THREE.Vector2 }; uPoolOn: { value: number }; uPoolTime: { value: number } }

export interface SpillStats { pool: number; air: number; row: number; high: number; area: number; drops: number; finite: boolean }

/** The lip as the shaders see it. The lagoon's outlet and the sheet that hangs from it share these. */
export const lipUniforms = () => ({ uLip: { value: new THREE.Vector4() }, uGive: { value: new THREE.Vector3() } });

/**
 * The water once it has escaped. Every tick a row of parcels leaves the lip with the window's own motion in it; they
 * fall freely in world space, and where they land their volume is handed to the pool. Nothing is keyframed, and
 * nothing can pile up: the ring, the pool and the drops are textures of fixed size.
 */
export class Spill {
  /** The sheet and the drops: drawn after everything solid. */
  readonly scene = new THREE.Scene();
  readonly poolMesh: THREE.Mesh;
  /** Something is still wet: worth simulating and drawing. */
  active = false;
  /** 0..1, empties the pool. */
  drain = 0;
  spray = 1;
  lip: Lip;
  private ringA!: RT; private drops: RT[] = [];
  private pool: RT[] = []; private ripple: RT[] = []; private surf!: RT; private add!: RT;
  private readonly quadScene = new THREE.Scene();
  private readonly pointScene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly points: THREE.Points;
  private readonly back = new Readback(32);
  private readonly probed = this.target(8, 1, THREE.FloatType);
  private readonly m: Record<'probe' | 'emit' | 'bed' | 'pool' | 'ripple' | 'surf' | 'drop' | 'landSheet' | 'landDrops', THREE.RawShaderMaterial>;
  private readonly sheets: THREE.Mesh[] = [];
  private readonly beads: THREE.Mesh; private readonly froth: THREE.Mesh;
  private readonly draw: THREE.RawShaderMaterial[] = [];
  private readonly step = { value: PER_STEP / 120 };
  private readonly shared; private readonly ring; private readonly dom; private readonly grab: U;
  private rows = 80;
  /** How far the sheet may flap. On a long fall more than a little would fold it over itself. */
  private readonly loose = new THREE.Vector3(0.4, 0.4, 0);
  /** Pushes the pool along the floor: m/s2, its top speed, and how much of the fall counts as water. */
  readonly sweep = new THREE.Vector3(0, 1.7, 1);
  private head = 0; private ticks = 0; private now = 0; private fresh = true; private stale = true;
  private cols = 0; private nDrops = 0; private cells = new THREE.Vector2();
  private grabTex: THREE.FramebufferTexture | null = null;
  private layout: Layout;

  constructor(layout: Layout, private tier: Tier, common: { noise: THREE.Texture; foam: THREE.Texture }, private readonly lipU: ReturnType<typeof lipUniforms>, readonly poolU: PoolUniforms, poolMaterial: THREE.Material) {
    this.layout = layout; this.rows = rowsFor(layout);
    this.lip = computeLip(layout);
    this.shared = { uNoise: { value: common.noise }, uFoam: { value: common.foam }, uScreen: { value: 1 }, uEye: { value: new THREE.Vector3() }, ...this.lipU };
    const tex = () => ({ value: null as THREE.Texture | null });
    this.ring = { uRingA: tex(), uRingB: tex(), uRing: { value: [1, 80] }, uHead: { value: 0 }, uDt: { value: 1 / 120 }, uAge: { value: 0 }, uNow: { value: 0 } };
    this.dom = { uDom: poolU.uPoolDom, uCells: poolU.uPoolCells };
    this.grab = { uGrab: tex(), uGrabOn: { value: 0 }, uGrabRect: { value: new THREE.Vector4() } };
    const s = this.shared, r = this.ring, d = this.dom, dropU = { uD0: tex(), uD1: tex(), uDSize: { value: [1, 1] } };
    const pass = (fragmentShader: string, uniforms: U, vertexShader = QUAD_VERT, extra: THREE.ShaderMaterialParameters = {}) =>
      new THREE.RawShaderMaterial({ glslVersion: THREE.GLSL3, vertexShader, fragmentShader, depthTest: false, depthWrite: false, uniforms, ...extra });
    const sum: THREE.ShaderMaterialParameters = { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendSrcAlpha: THREE.OneFactor, blendDstAlpha: THREE.OneFactor, transparent: true };
    const step = this.step;
    const landU = { uStep: step, ...s, ...r, ...d, ...dropU, uWide: { value: 1 } };
    this.m = {
      emit: pass(EMIT_FRAG, { ...s, ...r, uS: tex(), uN: { value: [1, 1] }, uGrid: { value: new THREE.Vector4() }, uPose: { value: new THREE.Matrix4() }, uCarry: { value: new THREE.Vector3() }, uSpare: { value: 0 }, uCols: { value: 1 }, uWaterY: { value: 0 }, uRough: { value: 1 } }),
      bed: pass(FLOOR_BED, { ...s, ...d, uP: tex(), uKeep: { value: 0 }, uBasin: { value: new THREE.Vector4() }, uCove: { value: new THREE.Vector4() }, uFolder: { value: [0, 1, 2].map(() => new THREE.Vector4()) } }),
      pool: pass(POOL_FRAG, { ...s, ...d, uP: tex(), uAdd: tex(), uDt: r.uDt, uPart: { value: 1 / PER_STEP }, uDrain: { value: 0 }, uCove: { value: new THREE.Vector4() }, uSweep: { value: this.sweep } }),
      ripple: pass(RIPPLE_FRAG, { ...s, ...d, uR: tex(), uP: tex(), uAdd: tex(), uDt: step, uDrain: { value: 0 }, uPoke: { value: new THREE.Vector4() } }),
      probe: pass(PROBE_FRAG, { ...d, uP: tex(), uAt: { value: Array.from({ length: 8 }, () => new THREE.Vector2()) } }),
      surf: pass(POOL_SURF_FRAG, { ...d, uP: tex(), uR: tex() }),
      drop: pass(DROP_FRAG, { uStep: step, ...s, ...r, ...dropU, uTick: { value: 0 }, uSpray: { value: 1 }, uBurst: { value: new THREE.Vector4() }, uBurstV: { value: new THREE.Vector4() }, uShare: { value: new THREE.Vector4(0.56, 0.80, 0.985, 1) } }),
      landSheet: pass(LAND_FRAG, { ...landU, uDrops: { value: 0 } }, LAND_VERT, sum),
      landDrops: pass(LAND_FRAG, { ...landU, uDrops: { value: 1 } }, LAND_VERT, sum),
    };
    this.quad.frustumCulled = false; this.quadScene.add(this.quad);
    const pg = new THREE.BufferGeometry(); pg.setAttribute('position', new THREE.BufferAttribute(new Uint8Array(layout.raise ? 32768 : 16384), 1)); pg.boundingSphere = new THREE.Sphere(); // only the vertex number matters
    this.points = new THREE.Points(pg); this.points.frustumCulled = false; this.pointScene.add(this.points);

    // Drawn over the finished room with premultiplied colour, so clear water adds its glints and hides nothing.
    const film: THREE.ShaderMaterialParameters = { depthTest: true, side: THREE.DoubleSide, transparent: true, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor };
    for (const layer of [0, 1]) {
      const m = pass(SHEET_FRAG, { ...s, ...r, ...d, ...this.grab, uPose: { value: new THREE.Matrix4() }, uPool: tex(), uLoose: { value: this.loose }, uTongue: { value: TONGUE }, uWide: { value: 1 }, uLayer: { value: layer } }, SHEET_VERT, film);
      const mesh = new THREE.Mesh(new THREE.BufferGeometry(), m);
      mesh.renderOrder = layer; this.sheets.push(mesh); this.draw.push(m);
    }
    const bead = pass(DROP_FRAG_DRAW, { ...s, ...r, ...dropU, uFirst: { value: 0 } }, DROP_VERT, film), lump = pass(DROP_FRAG_DRAW, { ...s, ...r, ...dropU, uFirst: { value: 0 } }, DROP_VERT, film);
    this.beads = new THREE.Mesh(new THREE.InstancedBufferGeometry(), bead); this.froth = new THREE.Mesh(new THREE.InstancedBufferGeometry(), lump);
    this.froth.renderOrder = 2; this.beads.renderOrder = 3; this.draw.push(bead, lump);
    for (const o of [...this.sheets, this.froth, this.beads]) { o.frustumCulled = false; this.scene.add(o); }

    this.poolMesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), poolMaterial);
    this.poolMesh.frustumCulled = false; this.poolMesh.receiveShadow = true; this.poolMesh.renderOrder = -1; this.poolMesh.visible = false;
    this.build();
    this.setLayout(layout);
  }

  private target(w: number, h: number, type: THREE.TextureDataType, count = 1, filter: THREE.MagnificationTextureFilter = THREE.NearestFilter): RT {
    return new THREE.WebGLRenderTarget(w, h, { type, count, minFilter: filter as THREE.MinificationTextureFilter, magFilter: filter, depthBuffer: false, generateMipmaps: false });
  }

  /** Sizes that depend on quality. */
  private build(): void {
    const t = this.tier.spill;
    this.ringA?.dispose(); this.drops.forEach((d) => d.dispose());
    this.cols = t.cols; this.ringA = this.target(t.cols, this.rows, THREE.FloatType, 2);
    const w = 64, h = Math.ceil(t.drops / 64); this.nDrops = w * h;
    this.drops = [0, 1].map(() => this.target(w, h, THREE.FloatType, 2));
    this.ring.uRing.value = [t.cols, this.rows];
    this.ring.uRingA.value = this.ringA.textures[0]!; this.ring.uRingB.value = this.ringA.textures[1]!;
    for (const m of [this.m.drop, this.m.landSheet, this.m.landDrops, ...this.draw]) if (m.uniforms.uDSize) m.uniforms.uDSize.value = [w, h];
    const pos: number[] = [], idx: number[] = [], rows = TONGUE + this.rows - 6;
    for (let j = 0; j <= rows; j++) for (let i = 0; i < t.cols; i++) { pos.push(i, j, 0); if (i && j) { const a = j * t.cols + i; idx.push(a - t.cols - 1, a - 1, a, a - t.cols - 1, a, a - t.cols); } }
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx);
    this.sheets.forEach((s, i) => { if (!i) s.geometry.dispose(); s.geometry = g; s.visible = i < t.layers; });
    const share = 0.80, split = Math.floor(this.nDrops * share);
    for (const [mesh, first, n] of [[this.beads, 0, split], [this.froth, split, this.nDrops - split]] as const) {
      const q = new THREE.InstancedBufferGeometry();
      q.setAttribute('position', new THREE.Float32BufferAttribute([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0], 3)); q.setIndex([0, 1, 2, 0, 2, 3]); q.instanceCount = n;
      mesh.geometry.dispose(); mesh.geometry = q; (mesh.material as THREE.RawShaderMaterial).uniforms.uFirst!.value = first;
    }
    this.fresh = true;
  }

  setLayout(l: Layout): void {
    this.layout = l; this.lip = computeLip(l);
    const p = this.lip; if (l.raise) this.loose.set(0.24, 0.05, 1);
    this.lipU.uLip.value.set(p.x0, p.x1, p.ramp, p.sill); this.lipU.uGive.value.set(p.drop, p.over, this.lipU.uGive.value.z);
    // The part of the desk in shot, with a margin.
    const slope = (l.eyeY - l.view.bottom) / CAMERA_Z, front = Math.min(CAMERA_Z - l.eyeY / slope, 4.6), foot = WALL_Z + COVE;
    const wide = (l.view.right - l.view.left), mid = (l.view.right + l.view.left) / 2, half = (wide / 2) * 1.14 + 0.35, back = foot - 0.35, depth = front + 0.55 - back;
    const cell = Math.max(this.tier.spill.cell, (half * 2) / (l.raise ? 370 : 420)), nx = Math.round((half * 2) / cell), nz = Math.round(depth / cell);
    const dom = this.poolU.uPoolDom.value, was = `${dom.x} ${dom.y} ${dom.z} ${dom.w} ${this.cells.x}`;
    dom.set(mid - half, back, 1 / (half * 2), 1 / depth);
    const b = this.m.bed.uniforms;
    b.uCove!.value.set(foot, COVE, front, 0); this.m.pool.uniforms.uCove!.value.copy(b.uCove!.value);
    if (l.basin) b.uBasin!.value.set(...l.basin); else b.uBasin!.value.set(wide * (l.kind === 'landscape' ? 0.10 : 0.06), 0.85, wide * (l.kind === 'landscape' ? 0.47 : 0.66), 2.9);
    l.folders.forEach((k, i) => { const f = b.uFolder!.value[i]; if (this.active) f.w = (FOLDER_W / 2) * k.s; else f.set(k.x, k.z, k.ry, (FOLDER_W / 2) * k.s); }); // in water, shove() moves them
    if (was !== `${dom.x} ${dom.y} ${dom.z} ${dom.w} ${nx}`) {
      for (const t of [...this.pool, ...this.ripple, this.surf as RT | undefined, this.add as RT | undefined]) t?.dispose();
      this.cells.set(nx, nz); this.poolU.uPoolCells.value.set(nx, nz);
      this.pool = [0, 1].map(() => this.target(nx, nz, THREE.FloatType)); this.ripple = [0, 1].map(() => this.target(nx, nz, THREE.FloatType));
      this.surf = this.target(nx, nz, THREE.HalfFloatType, 1, THREE.LinearFilter); this.add = this.target(nx, nz, THREE.HalfFloatType);
      const sx = Math.round(nx * 0.6), sz = Math.round(nz * 0.6);
      this.poolMesh.geometry.dispose();
      this.poolMesh.geometry = new THREE.PlaneGeometry(half * 2, depth, sx, sz).rotateX(-Math.PI / 2).translate(mid, 0, back + depth / 2);
      const uv = this.poolMesh.geometry.getAttribute('uv'), q = this.poolMesh.geometry.getAttribute('position');
      for (let i = 0; i < uv.count; i++) uv.setXY(i, q.getX(i) / 4, -q.getZ(i) / 4);
      this.fresh = true;
    }
    for (const m of [...this.sheets.map((s) => s.material as THREE.RawShaderMaterial), this.m.landSheet, this.m.landDrops]) m.uniforms.uWide!.value = p.x1 - p.x0;
  }

  setTier(t: Tier): void { if (t.name === this.tier.name) return; this.tier = t; this.build(); this.setLayout(this.layout); if (!t.spill.grab) this.dropGrab(); }

  /** How far the corner stands open. The lagoon's outlet reads the same number. */
  set open(v: number) { this.lipU.uGive.value.z = v; }
  get open(): number { return this.lipU.uGive.value.z; }

  /** The folders drifted. Once one has moved about a cell, the water is told where they stand now. */
  shove(r: THREE.WebGLRenderer, at: { x: number; z: number; yaw: number }[]): void {
    const f = this.m.bed.uniforms.uFolder!.value as THREE.Vector4[], cell = 1 / (this.poolU.uPoolDom.value.z * this.cells.x), far = Math.max(...at.map((p, i) => Math.hypot(p.x - f[i]!.x, p.z - f[i]!.y) + Math.abs(p.yaw - f[i]!.z) * f[i]!.w));
    if (far < cell * 0.7) return;
    at.forEach((p, i) => { f[i]!.x = p.x; f[i]!.y = p.z; f[i]!.z = p.yaw; });
    if (!this.active || this.fresh) { this.fresh = true; return; }
    const old = r.getRenderTarget(), u = this.m.bed.uniforms; u.uKeep!.value = 1; u.uP!.value = this.pool[0]!.texture;
    this.quadPass(r, this.m.bed, this.pool[1]!); this.pool.reverse(); r.setRenderTarget(old);
  }

  /** Something strikes or leaves the pool. Drawn from the same drops as the fall. One at a time: a later, bigger one wins. */
  splash(s: Splash): void {
    const b = this.m.drop.uniforms, k = this.m.ripple.uniforms.uPoke!.value as THREE.Vector4;
    if (s.share >= b.uBurst!.value.w) { b.uBurst!.value.set(s.x, s.y, s.z, s.share); b.uBurstV!.value.set(s.vx, s.vy, s.vz, s.wide); }
    if (s.ring > k.w) k.set(s.x, s.z, 0.055, s.ring);
  }

  private quadPass(r: THREE.WebGLRenderer, m: THREE.RawShaderMaterial, to: RT): void { this.quad.material = m; r.setRenderTarget(to); r.render(this.quadScene, this.camera); }

  /** Dry desk, empty air. */
  private wipe(r: THREE.WebGLRenderer): void {
    const old = r.getRenderTarget(), c = new THREE.Color(), a = r.getClearAlpha(); r.getClearColor(c); r.setClearColor(0, 0);
    this.ringA.viewport.set(0, 0, this.cols, this.rows); this.ringA.scissorTest = false;
    for (const t of [this.ringA, ...this.drops, ...this.ripple, this.surf]) { r.setRenderTarget(t); r.clear(true, false, false); }
    r.setClearColor(c, a);
    this.m.bed.uniforms.uKeep!.value = 0; this.m.bed.uniforms.uP!.value = null;
    this.quadPass(r, this.m.bed, this.pool[0]!); this.quadPass(r, this.m.bed, this.pool[1]!);
    this.head = 0; this.ticks = 0; this.now = 0; this.fresh = false; this.stale = true;
    this.poolU.tPool.value = this.surf.texture; this.poolU.tPoolFx.value = this.ripple[0]!.texture;
    r.setRenderTarget(old);
  }

  /** Forgets every drop. Called when a reset has finished, and before a new breach. */
  clear(): void { this.back.ignore(); this.fresh = true; this.active = false; this.drain = 0; this.poolU.uPoolOn.value = 0; this.poolMesh.visible = false; }

  /** One tick. `pose` is the window as simulated, `carry` the share of its speed the water takes along. */
  tick(r: THREE.WebGLRenderer, dt: number, water: Water, pose: THREE.Matrix4, carry: THREE.Vector3, rough: number): void {
    if (this.fresh) this.wipe(r);
    const old = r.getRenderTarget(), { emit, landSheet, landDrops, pool, ripple, drop } = this.m;
    this.ticks++; this.now += dt; this.head = (this.head + 1) % this.rows;
    const u = this.ring; u.uDt.value = dt; u.uNow.value = this.now; u.uHead.value = this.head;

    const e = emit.uniforms, k = water.tank;
    e.uS!.value = water.newest; e.uN!.value = [k.nx, k.nz]; e.uGrid!.value.set(k.xi0, k.xi1, k.a, k.shear);
    e.uPose!.value.copy(pose); e.uCarry!.value.copy(carry); e.uSpare!.value = water.spare; e.uCols!.value = this.cols; e.uWaterY!.value = this.layout.waterY; e.uRough!.value = rough;
    u.uRingA.value = u.uRingB.value = null; // being written
    this.ringA.viewport.set(0, this.head, this.cols, 1);
    this.quadPass(r, emit, this.ringA);
    u.uRingA.value = this.ringA.textures[0]!; u.uRingB.value = this.ringA.textures[1]!;
    this.active = true;
    if (this.ticks % PER_STEP) { r.setRenderTarget(old); return; }
    this.step.value = dt * PER_STEP;

    r.setRenderTarget(this.add); const c = new THREE.Color(), a = r.getClearAlpha(); r.getClearColor(c); r.setClearColor(0, 0); r.clear(true, false, false); r.setClearColor(c, a);
    this.setDrops(this.drops[0]!);
    for (const [m, n] of [[landSheet, this.cols * (this.rows - 2)], [landDrops, this.nDrops]] as const) { this.points.material = m; this.points.geometry.setDrawRange(0, n); r.render(this.pointScene, this.camera); }

    pool.uniforms.uAdd!.value = ripple.uniforms.uAdd!.value = this.add.texture;
    pool.uniforms.uDrain!.value = ripple.uniforms.uDrain!.value = this.drain;
    // The pool itself still takes small steps: a wave may not cross a whole cell in one.
    for (let i = 0; i < PER_STEP; i++) { pool.uniforms.uP!.value = this.pool[0]!.texture; this.quadPass(r, pool, this.pool[1]!); this.pool.reverse(); }
    ripple.uniforms.uR!.value = this.ripple[0]!.texture; ripple.uniforms.uP!.value = this.pool[0]!.texture;
    this.quadPass(r, ripple, this.ripple[1]!); this.ripple.reverse(); ripple.uniforms.uPoke!.value.w = 0;

    drop.uniforms.uTick!.value = this.ticks; drop.uniforms.uSpray!.value = this.spray;
    this.quadPass(r, drop, this.drops[1]!); drop.uniforms.uBurst!.value.w = 0; this.drops.reverse(); this.setDrops(this.drops[0]!);
    this.stale = true;
    r.setRenderTarget(old);
  }

  private setDrops(t: RT): void {
    for (const m of [this.m.drop, this.m.landDrops, ...this.draw]) if (m.uniforms.uD0) { m.uniforms.uD0.value = t.textures[0]!; m.uniforms.uD1!.value = t.textures[1]!; }
  }

  /**
   * How deep the water is and how fast it runs at up to eight places on the desk: x = depth, yz = current. Asked of
   * the GPU without waiting, so an answer arrives a few frames later; `now` waits for it, for captures and tests.
   */
  probe(r: THREE.WebGLRenderer, at: { x: number; z: number }[], done: (v: Float32Array) => void, now: boolean): void {
    if (this.back.busy || !this.active || this.fresh) return;
    const old = r.getRenderTarget(), u = this.m.probe.uniforms, v = u.uAt!.value as THREE.Vector2[]; at.forEach((p, i) => v[i]!.set(p.x, p.z)); u.uP!.value = this.pool[0]!.texture;
    this.quadPass(r, this.m.probe, this.probed);
    if (now) { const o = new Float32Array(32); r.readRenderTargetPixels(this.probed, 0, 0, 8, 1, o); done(o); }
    else this.back.ask(r.getContext() as WebGL2RenderingContext, (v) => { if (this.active) done(v); });
    r.setRenderTarget(old);
  }

  /** Before drawing: `pose` is the window as drawn, `lag` how far (seconds) the picture trails the newest tick. */
  update(r: THREE.WebGLRenderer, pose: THREE.Matrix4, lag: number): void {
    this.back.poll(r.getContext() as WebGL2RenderingContext);
    const on = this.active;
    this.poolMesh.visible = on; this.poolU.uPoolOn.value = on ? 1 : 0;
    if (!on) return;
    if (this.stale) {
      const old = r.getRenderTarget(), s = this.m.surf.uniforms;
      this.poolU.tPool.value = null;
      s.uP!.value = this.pool[0]!.texture; s.uR!.value = this.ripple[0]!.texture; this.quadPass(r, this.m.surf, this.surf);
      this.poolU.tPool.value = this.surf.texture; this.poolU.tPoolFx.value = this.ripple[0]!.texture; this.stale = false;
      r.setRenderTarget(old);
    }
    // The newest row may still be in the picture's future: start from the one before it.
    const u = this.ring; u.uHead.value = (this.head - 1 + this.rows) % this.rows; u.uAge.value = u.uDt.value - lag; u.uNow.value = this.now - lag; this.poolU.uPoolTime.value = this.now - lag;
    for (const s of this.sheets) { const v = (s.material as THREE.RawShaderMaterial).uniforms; v.uPose!.value.copy(pose); v.uPool!.value = this.surf.texture; }
  }

  /** Draws sheet and drops over whatever is already there. On screen, water bends a copy of the picture behind it. */
  render(r: THREE.WebGLRenderer, camera: THREE.Camera, screen: boolean, x: number, y: number, view: { left: number; right: number; bottom: number } = this.layout.view): void {
    if (!this.active) return;
    this.shared.uScreen.value = screen ? 1 : 0; this.shared.uEye.value.setFromMatrixPosition(camera.matrixWorld);
    const g = this.grab; g.uGrabOn!.value = 0;
    if (screen && this.tier.spill.grab) {
      const long = this.layout.raise ? this.layout.raise + 0.6 : 0, c = r.domElement, px = c.width / (view.right - view.left), W = Math.min(c.width, Math.round((this.lip.x1 - this.lip.x0 + 1.3) * px)), H = Math.min(c.height, Math.round((1.9 + long) * px));
      if (!this.grabTex || this.grabTex.image.width !== W || this.grabTex.image.height !== H) {
        this.grabTex?.dispose(); this.grabTex = new THREE.FramebufferTexture(W, H); this.grabTex.minFilter = this.grabTex.magFilter = THREE.LinearFilter; this.grabTex.generateMipmaps = false;
      }
      const gx = Math.round(Math.min(Math.max((x + this.lip.x0 - 0.65 - view.left) * px, 0), c.width - W)), gy = Math.round(Math.min(Math.max((y + this.lip.sill - 1.45 - long - view.bottom) * px, 0), c.height - H));
      r.copyFramebufferToTexture(this.grabTex, new THREE.Vector2(gx, gy));
      g.uGrab!.value = this.grabTex; g.uGrabOn!.value = 1; g.uGrabRect!.value.set(gx, gy, 1 / W, 1 / H);
    }
    r.render(this.scene, camera);
  }

  private dropGrab(): void { this.grabTex?.dispose(); this.grabTex = null; this.grab.uGrab!.value = null; this.grab.uGrabOn!.value = 0; }

  /** Builds every program ahead of time: run one dry tick, then forget it. */
  warm(r: THREE.WebGLRenderer, water: Water): void {
    for (let i = 0; i < PER_STEP; i++) this.tick(r, 1 / 120, water, new THREE.Matrix4(), new THREE.Vector3(), 0);
    this.update(r, new THREE.Matrix4(), 0);
    const old = r.getRenderTarget(); this.m.probe.uniforms.uP!.value = this.pool[0]!.texture; this.quadPass(r, this.m.probe, this.probed); r.setRenderTarget(old);
    this.clear();
  }

  /** Cubic metres that left the lip in the newest tick. For tests. */
  row(r: THREE.WebGLRenderer): number {
    const a = new Float32Array(this.cols * 4); let sum = 0;
    r.readRenderTargetPixels(this.ringA, 0, this.head, this.cols, 1, a, undefined, 0);
    for (let i = 3; i < a.length; i += 4) sum += a[i]!;
    return (sum * (this.lip.x1 - this.lip.x0) * this.ring.uDt.value) / this.cols;
  }

  /** Reads the books back from the GPU. Slow: for tests only. */
  stats(r: THREE.WebGLRenderer): SpillStats {
    const { x: nx, y: nz } = this.cells, d = this.poolU.uPoolDom.value, area = 1 / (d.z * d.w * nx * nz), p = new Float32Array(nx * nz * 4);
    const o: SpillStats = { pool: 0, air: 0, row: 0, high: 0, area: 0, drops: 0, finite: true };
    if (this.fresh) return o;
    r.readRenderTargetPixels(this.pool[0]!, 0, 0, nx, nz, p);
    for (let i = 0; i < p.length; i += 4) { const h = p[i]!; if (!Number.isFinite(h + p[i + 1]! + p[i + 2]!)) o.finite = false; o.pool += h * area; o.high = Math.max(o.high, h); if (h > 0.006) o.area += area; }
    const a = new Float32Array(this.cols * this.rows * 4), b = new Float32Array(this.cols * this.rows * 4), w = (this.lip.x1 - this.lip.x0) / this.cols, dt = this.ring.uDt.value;
    r.readRenderTargetPixels(this.ringA, 0, 0, this.cols, this.rows, a, undefined, 0); r.readRenderTargetPixels(this.ringA, 0, 0, this.cols, this.rows, b, undefined, 1);
    for (let j = 0; j < this.rows; j++) for (let i = 0; i < this.cols; i++) {
      const k = (j * this.cols + i) * 4, q = a[k + 3]!, t = ((this.head - j + this.rows) % this.rows) * dt, vy = b[k + 1]!;
      if (j === this.head) o.row += q * w * dt;
      if (t < (vy + Math.sqrt(Math.max(vy * vy + 19.62 * (a[k + 1]! - 0.02), 0))) / 9.81) o.air += q * w * dt;
    }
    const n = this.drops[0]!, e = new Float32Array(this.nDrops * 4); r.readRenderTargetPixels(n, 0, 0, n.width, n.height, e, undefined, 1);
    for (let i = 3; i < e.length; i += 4) if (e[i]! > 0) o.drops++;
    return o;
  }

  dispose(): void {
    this.back.forget();
    for (const t of [this.ringA, ...this.drops, ...this.pool, ...this.ripple, this.surf, this.add, this.probed]) t.dispose();
    for (const m of [...Object.values(this.m), ...this.draw]) m.dispose();
    for (const o of [this.quad, this.points, this.sheets[0]!, this.beads, this.froth, this.poolMesh]) o.geometry.dispose();
    this.dropGrab();
  }
}
