import * as THREE from 'three';
import { GRAVITY, MAX_SPEED, WAVE_DEPTH, type Push, type Tank } from '../core/tank';
import { BED_FRAG, FOAM_FRAG, LEVEL_FRAG, QUAD_VERT, STEP_FRAG, SURF_FRAG } from './waterShaders';

export interface WaterStats { volume: number; high: number; low: number; left: number; right: number; speed: number; foam: number; finite: boolean }

/**
 * The lagoon's water: a shallow-water simulation on the GPU, in fixed steps. Waves travel, bend round rocks,
 * run up the sand and rebound off the frame because the equations say so; nothing here is keyframed.
 */
export class Water {
  /** Height, slope and curvature, ready to sample. */
  readonly surf: THREE.WebGLRenderTarget;
  private readonly state: THREE.WebGLRenderTarget[];
  private readonly aux: THREE.WebGLRenderTarget;
  private readonly level: THREE.WebGLRenderTarget;
  private readonly foam: THREE.WebGLRenderTarget[];
  private readonly scene = new THREE.Scene();
  private readonly camera = new THREE.Camera();
  private readonly quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private readonly m: Record<'bed' | 'step' | 'level' | 'surf' | 'foam', THREE.RawShaderMaterial>;
  private time = 0;
  private foamDt = 0;
  private fresh = true;
  /** Closes the open sea and stops the swell, to test the solver as a sealed tank. */
  sealed = false;
  /** Extra damping, 0..1. Reset uses it to quiet the water. */
  hush = 0;
  /** Level the open sea holds the lagoon to. It falls while water escapes. */
  sea = 0;
  /** The most the outlet may take from a cell, as a share of its depth times metres per second. */
  readonly spare: number;

  constructor(readonly tank: Tank, common: string, shared: Record<string, THREE.IUniform>, outlet: Record<string, THREE.IUniform>) {
    const { nx, nz } = tank;
    this.spare = (0.3 * tank.a * (Math.exp(1 / nz) - 1)) / tank.dt;
    const make = (w: number, h: number, type: THREE.TextureDataType, filter: THREE.MagnificationTextureFilter) => {
      const t = new THREE.WebGLRenderTarget(w, h, { type, minFilter: filter as THREE.MinificationTextureFilter, magFilter: filter, depthBuffer: false, generateMipmaps: false });
      t.texture.wrapS = THREE.MirroredRepeatWrapping; t.texture.wrapT = THREE.ClampToEdgeWrapping;
      return t;
    };
    this.state = [0, 1].map(() => make(nx, nz, THREE.FloatType, THREE.NearestFilter));
    this.state.push(make(nx, nz, THREE.FloatType, THREE.NearestFilter));
    this.aux = make(nx, nz, THREE.HalfFloatType, THREE.NearestFilter);
    this.level = make(nx, nz, THREE.FloatType, THREE.NearestFilter);
    this.surf = make(nx, nz, THREE.HalfFloatType, THREE.LinearFilter);
    this.foam = [0, 1].map(() => make(nx * 2, nz * 2, THREE.HalfFloatType, THREE.LinearFilter));

    const grid = { uN: { value: new THREE.Vector2(nx, nz) }, uGrid: { value: new THREE.Vector4(tank.xi0, tank.xi1, tank.a, tank.shear) } };
    const mat = (f: string, own: Record<string, THREE.IUniform>) => new THREE.RawShaderMaterial({
      glslVersion: THREE.GLSL3, vertexShader: QUAD_VERT, fragmentShader: f, depthTest: false, depthWrite: false, uniforms: { ...grid, ...own },
    });
    const tex = () => ({ value: null as THREE.Texture | null });
    this.m = {
      bed: mat(BED_FRAG(common), { ...shared, uWaveDepth: { value: WAVE_DEPTH }, uPart: { value: 0 } }),
      step: mat(STEP_FRAG, {
        uS: tex(), uS0: tex(), uAux: { value: this.aux.texture }, uDt: { value: tank.dt }, uG: { value: GRAVITY }, uTime: { value: 0 }, uSwell: { value: 0.05 },
        uDamp: { value: 0.2 }, uDrink: { value: 0 }, uOpen: { value: 1 }, uMaxSpeed: { value: MAX_SPEED }, uPush: { value: new THREE.Vector2() }, uStage: { value: 0 }, uSea: { value: 0 }, uSpare: { value: this.spare }, ...outlet,
      }),
      level: mat(LEVEL_FRAG, { uS: tex() }),
      surf: mat(SURF_FRAG, { uE: { value: this.level.texture } }),
      foam: mat(FOAM_FRAG, { uS: tex(), uSurf: { value: this.surf.texture }, uOld: tex(), uSize: { value: new THREE.Vector2(nx * 2, nz * 2) }, uDt: { value: 0 }, uFresh: { value: 1 } }),
    };
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }

  /** Depth and flow right now, straight from the solver. */
  get newest(): THREE.Texture { return this.state[0]!.texture; }

  get flow(): THREE.Texture { return this.foam[0]!.texture; }

  private pass(r: THREE.WebGLRenderer, m: THREE.RawShaderMaterial, to: THREE.WebGLRenderTarget): void {
    this.quad.material = m;
    r.setRenderTarget(to);
    r.render(this.scene, this.camera);
  }

  /** Still water over the current sea bed. Needs the height map, so it runs after Lagoon.bake(). */
  fill(r: THREE.WebGLRenderer): void {
    const old = r.getRenderTarget(), { bed } = this.m;
    bed.uniforms.uPart!.value = 1; this.pass(r, bed, this.aux);
    bed.uniforms.uPart!.value = 0; this.pass(r, bed, this.state[0]!);
    this.fresh = true; this.foamDt = 0; this.time = 0;
    this.publish(r);
    r.setRenderTarget(old);
  }

  /** Moves the water on by `dt` seconds under a constant push. */
  step(r: THREE.WebGLRenderer, dt: number, push: Push, swell: number): void {
    const old = r.getRenderTarget(), n = Math.max(1, Math.round(dt / this.tank.dt)), u = this.m.step.uniforms, s = this.state;
    u.uSea!.value = this.sea; u.uPush!.value.set(push.x, push.z); u.uG!.value = push.g;
    u.uSwell!.value = this.sealed ? 0 : 0.05 * swell; u.uOpen!.value = this.sealed ? 0 : 1; u.uDamp!.value = 0.2 + this.hush * 5; u.uDrink!.value = this.hush > 0.5 ? 0.09 : 0;
    for (let i = 0; i < n; i++) {
      this.time += this.tank.dt; u.uTime!.value = this.time;
      u.uStage!.value = 0; u.uS!.value = u.uS0!.value = s[0]!.texture; this.pass(r, this.m.step, s[1]!);
      u.uStage!.value = 1; u.uS!.value = s[1]!.texture; this.pass(r, this.m.step, s[2]!);
      s.unshift(s.pop()!); // newest first
    }
    this.foamDt += dt;
    r.setRenderTarget(old);
    if (this.foamDt > 0.03) this.publish(r); // on a slow frame foam laid in one long stride would show as stripes
  }

  /** Turns the newest state into what the scene samples. Once a frame is enough, unless frames are long. */
  publish(r: THREE.WebGLRenderer): void {
    if (!this.fresh && !this.foamDt) return;
    const old = r.getRenderTarget(), { level, surf, foam } = this.m, f = this.foam;
    level.uniforms.uS!.value = foam.uniforms.uS!.value = this.state[0]!.texture;
    this.pass(r, level, this.level);
    this.pass(r, surf, this.surf);
    foam.uniforms.uOld!.value = f[0]!.texture; foam.uniforms.uDt!.value = this.foamDt; foam.uniforms.uFresh!.value = this.fresh ? 1 : 0;
    this.pass(r, foam, f[1]!);
    f.reverse(); this.fresh = false; this.foamDt = 0;
    r.setRenderTarget(old);
  }

  /** Reads the water back from the GPU. Slow: for tests only. */
  stats(r: THREE.WebGLRenderer): WaterStats {
    const { nx, nz, xi0, xi1, a } = this.tank, d = new Float32Array(nx * nz * 4), f = new Uint16Array(nx * nz * 16);
    r.readRenderTargetPixels(this.state[0]!, 0, 0, nx, nz, d);
    r.readRenderTargetPixels(this.foam[0]!, 0, 0, nx * 2, nz * 2, f);
    const o: WaterStats = { volume: 0, high: -9, low: 9, left: 0, right: 0, speed: 0, foam: 0, finite: true };
    const dx = (xi1 - xi0) / nx; let nl = 0, nr = 0;
    for (let j = 0; j < nz; j++) {
      const dz = a * (Math.exp((j + 1) / nz) - Math.exp(j / nz));
      for (let i = 0; i < nx; i++) {
        const k = (j * nx + i) * 4, h = d[k]!, e = h + d[k + 3]!;
        if (!Number.isFinite(h + d[k + 1]! + d[k + 2]!)) o.finite = false;
        o.volume += h * dx * dz;
        if (h < 0.02) continue;
        o.high = Math.max(o.high, e); o.low = Math.min(o.low, e); o.speed = Math.max(o.speed, Math.hypot(d[k + 1]!, d[k + 2]!) / h);
        if (j < nz * 0.2) { if (i > nx - 12) { o.right += e; nr++; } else if (d[k + 3]! < 0 && d[k + 3]! > -0.14) { o.left += e; nl++; } }
      }
    }
    o.right /= nr || 1; o.left /= nl || 1;
    for (let k = 0; k < f.length; k += 4) o.foam += THREE.DataUtils.fromHalfFloat(f[k]!);
    o.foam /= f.length / 4;
    return o;
  }

  dispose(): void {
    for (const t of [...this.state, this.aux, this.level, this.surf, ...this.foam]) t.dispose();
    for (const m of Object.values(this.m)) m.dispose();
    this.quad.geometry.dispose();
  }
}
