import * as THREE from 'three';
import { Reservoir } from '../core/breach';
import { FixedClock } from '../core/clock';
import { Leap } from '../core/shoal';
import { chooseTier, QualityGovernor, type Tier } from '../core/quality';
import { View } from '../core/view';
import { WindowBody } from '../interaction/windowBody';
import type { Assets } from '../world/assets';
import { Desktop } from '../world/desktop';
import { Lagoon } from '../world/lagoon';
import { grainTexture } from '../world/shapes';
import { Greenery } from '../world/greenery';
import { Roots } from '../world/roots';
import { lipUniforms, Spill } from '../world/spill';
import { Wildlife } from '../world/wildlife';
import { WindowFrame } from '../world/windowFrame';
import { Board } from './boards';
import type { HeroLayout } from './layout';

/** Extra picture above and below the screen, so a fast scroll never shows an edge before the next frame. */
const SPARE = 110;
/** Seconds from the press to the corner giving way, and how long it takes to open. */
const YIELD = 0.34, OPENS = 0.85;
/** Seconds after the press at which the first card comes down, and the wait before each next one. */
const FIRST = 0.78, NEXT = 0.26;
/** Seconds after the corner gives way: roots set out, how long they take, fish arrive, the first leap, and the wait before each of the others. */
const ROOTS = 1.0, ROOTS_TAKE = 7.5, FISH = 3.2, LEAP = 5.2, AGAIN = 9, LEAPS = 4;
const THICK = 0.004;

export interface HeroOptions {
  canvas: HTMLCanvasElement; stage: HTMLElement; cards: HTMLElement[]; button: HTMLElement; assets: Assets; pictures: THREE.Texture[];
  layout: HeroLayout; params: URLSearchParams; words: { title: string; button: string; face?: string }; stone: number;
}

/**
 * The water hero. It reuses the parts of Escape the Screen and adds one idea: the canvas is a normal part of the page. It scrolls
 * with it, and is only moved, and redrawn for its new place, in the same frame. So nothing here ever takes over scrolling.
 */
export class HeroScene {
  readonly renderer: THREE.WebGLRenderer;
  readonly clock = new FixedClock(120);
  /** What the canvas shows, and the whole stage. The second one places HTML. */
  readonly view = new View(); readonly page = new View();
  readonly body: WindowBody; readonly frame: WindowFrame; readonly lagoon: Lagoon; readonly desktop: Desktop; readonly spill: Spill; readonly books: Reservoir; readonly roots: Roots; readonly greenery: Greenery; readonly wildlife: Wildlife;
  readonly boards: Board[];
  layout: HeroLayout;
  paused = false;
  /** Seconds since the water was let out, or -1. */
  since = -1;
  frameMs: number[] = [];
  private readonly governor: QualityGovernor;
  private readonly world = new THREE.Scene(); private readonly maskScene = new THREE.Scene(); private readonly sealScene = new THREE.Scene();
  private readonly carrierMask = new THREE.Group(); private readonly carrierSeal = new THREE.Group();
  private readonly grain = grainTexture();
  private readonly paper: THREE.MeshStandardMaterial;
  private reflection: THREE.WebGLRenderTarget | null = null;
  private readonly abort = new AbortController();
  private readonly manual: boolean;
  private raf = 0; private last = 0; private dpr = 1; private lost = false; private ready = false; private seen = true;
  private top = -1; private tall = 0; private flip = false; private fresh = 3; private stale = true;
  private scroll = 0; private speed = 0; private sway = 0;
  private leaps = 0; private rested = 0; private half = false; private hung = { x: 0, y: 0, yaw: 0, roll: 0 };
  private asked = 0; private answer: Float32Array | null = null;
  private grip: { dx: number; dy: number; id: number } | null = null;
  private readonly pose = new THREE.Matrix4(); private readonly carry = new THREE.Vector3(); private readonly at = new THREE.Vector3(); private readonly spin = new THREE.Quaternion(); private readonly euler = new THREE.Euler(); private readonly one = new THREE.Vector3(1, 1, 1);

  constructor(private readonly o: HeroOptions) {
    const q = o.params; this.manual = q.has('manual'); this.layout = o.layout;
    this.governor = new QualityGovernor(chooseTier({ coarse: matchMedia('(pointer: coarse)').matches, cores: navigator.hardwareConcurrency || 8, override: q.get('quality') }));
    const r = this.renderer = new THREE.WebGLRenderer({ canvas: o.canvas, antialias: true, stencil: true, alpha: false, powerPreference: 'high-performance' });
    r.autoClear = false; r.info.autoReset = false; r.setClearColor(o.stone, 1); r.toneMapping = THREE.NeutralToneMapping; r.shadowMap.enabled = true; r.shadowMap.type = THREE.PCFShadowMap; r.shadowMap.autoUpdate = false;
    const l = this.layout, m = o.assets.maps, outlet = lipUniforms();
    this.body = new WindowBody(l);
    this.frame = new WindowFrame(o.words, true);
    this.desktop = new Desktop(r, this.tier, this.grain, m, o.stone);
    this.lagoon = new Lagoon(l, this.tier, o.assets, outlet);
    this.spill = new Spill(l, this.tier, { noise: this.lagoon.noise, foam: m.foam }, outlet, this.desktop.pool, this.desktop.poolMat);
    this.books = new Reservoir(this.spill.lip);
    const fine = this.tier.foliage > 0.6;
    this.roots = new Roots(l, m.bark, m['bark-n'], fine); this.greenery = new Greenery(l, this.roots.system, o.assets.models.fern, fine); this.frame.group.add(this.greenery.group);
    this.wildlife = new Wildlife(l, this.lagoon.terrain, this.lagoon.shoal, this.desktop.shoal);
    this.paper = new THREE.MeshStandardMaterial({ color: 0xf4efe5, roughness: 0.8, bumpMap: this.grain, bumpScale: 0.1, envMapIntensity: 0.6 });
    this.boards = o.pictures.map((p, i) => new Board(i, this.paper, p));
    this.world.environment = this.desktop.env.texture;
    this.world.add(this.desktop.group, this.spill.poolMesh, this.frame.group, this.roots.group, this.wildlife.group, ...this.boards.map((b) => b.group));
    this.carrierMask.add(this.frame.apertureMask); this.carrierSeal.add(this.frame.apertureSeal); this.maskScene.add(this.carrierMask); this.sealScene.add(this.carrierSeal);
    const on = { signal: this.abort.signal };
    document.addEventListener('visibilitychange', () => { this.last = 0; }, on);
    o.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; document.documentElement.classList.remove('live'); }, on);
    o.canvas.addEventListener('webglcontextrestored', () => location.reload(), on);
    this.takeHold(on);
    this.setLayout(l);
  }

  get tier(): Tier { return this.governor.tier; }

  async prepare(): Promise<void> {
    const r = this.renderer, jobs: Promise<unknown>[] = [];
    this.lagoon.bake(r);
    for (const [target, camera] of [[null, this.view.camera], [this.reflection, this.view.mirror]] as const) {
      if (!target && camera !== this.view.camera) continue;
      r.setRenderTarget(target); for (const s of [this.maskScene, this.lagoon.scene, this.sealScene, this.world, this.spill.scene]) jobs.push(r.compileAsync(s, camera));
    }
    this.spill.warm(r, this.lagoon.water); r.setRenderTarget(null);
    await Promise.all(jobs);
    // Once with everything that is still hidden, so nothing is built the moment it first appears.
    const hidden: THREE.Object3D[] = []; this.world.traverse((k) => { if (!k.visible) { hidden.push(k); k.visible = true; } });
    r.shadowMap.needsUpdate = true; r.render(this.world, this.view.camera); for (const k of hidden) k.visible = false;
    this.ready = true; this.render();
    const watch = new IntersectionObserver(([e]) => { this.seen = e!.isIntersecting; this.last = 0; }); watch.observe(this.o.stage); this.abort.signal.addEventListener('abort', () => watch.disconnect());
    if (!this.manual) this.raf = requestAnimationFrame(this.loop);
  }

  /** Lets the water out. Asking again changes nothing. `placed` leaves the cards where they already are. */
  release(placed = false): void {
    if (this.since >= 0) return;
    this.since = 0; this.paused = false; this.spill.clear(); this.books.clear(); this.wildlife.clear(); this.leaps = 0; this.rested = 0;
    for (const b of this.boards) b.rest(placed);
    this.spill.shove(this.renderer, this.boards);
    this.body.nudge(-24);
  }

  /** Straight to the end: cards in place, whatever the water is doing. */
  settle(): void { for (const b of this.boards) if (b.way < 1) b.rest(true); this.stale = true; }

  setLayout(l: HeroLayout): void {
    const full = Math.min(devicePixelRatio || 1, this.tier.maxDpr), forced = Number(this.o.params.get('dpr'));
    this.layout = l; this.dpr = forced || Math.max(Math.min(full, 1.25), full * this.governor.scale);
    this.tall = Math.min(l.stage, innerHeight + SPARE * 2);
    this.renderer.setPixelRatio(this.dpr); this.renderer.setSize(l.vw, this.tall, false);
    this.o.canvas.style.height = `${this.tall}px`;
    this.page.setLayout(l); this.body.setLayout(l); this.frame.setLayout(l, this.dpr); this.lagoon.setLayout(l); this.spill.setLayout(l); this.books.setLip(this.spill.lip); this.desktop.setLayout(l); this.roots.setLayout(l); this.greenery.setLayout(l); this.roots.system.rest(this.body); this.wildlife.setLayout(l);
    for (const b of this.boards) b.setLayout(l);
    this.reflection?.dispose(); this.reflection = null;
    const u = this.desktop.reflectionUniforms, w = l.vw * this.dpr, h = this.tall * this.dpr, s = Math.min(this.tier.reflection, 1440 / w);
    u.tReflect.value = null; u.uReflectOn.value = 0;
    if (s > 0) this.reflection = new THREE.WebGLRenderTarget(Math.round(w * s), Math.round(h * s), { type: THREE.HalfFloatType, stencilBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    this.top = -1; this.fresh = 3; this.stale = true; this.render();
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.lost || !this.seen) return;
    const ms = this.last ? now - this.last : 0; this.last = now;
    if (ms) { this.frameMs.push(ms); if (this.frameMs.length > 600) this.frameMs.shift(); if (!this.paused && !this.o.params.get('quality') && this.governor.sample(ms, this.cost)) this.applyTier(); }
    this.advance(ms / 1000);
  };

  private cost = (): number => {
    const g = this.renderer.getContext(), px = new Uint8Array(4); let best = Infinity;
    for (let i = 0; i < 3; i++) { const t = performance.now(); this.stale = true; this.render(); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); best = Math.min(best, performance.now() - t); }
    return best;
  };

  private applyTier(): void { this.lagoon.setTier(this.tier); if (!this.spill.active) this.spill.setTier(this.tier); this.desktop.setTier(this.tier); this.setLayout(this.layout); }

  advance(delta: number): void {
    // Scrolling moves the window through the room, so the lagoon leans a little with it.
    const y = this.scrolled(), v = delta > 0 ? (y - this.scroll) / this.layout.ppu / Math.max(delta, 1 / 120) : 0;
    this.sway += (THREE.MathUtils.clamp((v - this.speed) * 0.5, -5, 5) - this.sway) * Math.min(1, delta * 14); this.speed = v; this.scroll = y;
    if (!this.paused) this.clock.advance(delta, (dt) => this.tick(dt));
    this.render();
  }

  /** How far the corner stands open: it gives, trembles, then swings past its rest and back. */
  private open(t: number): number {
    if (t < 0) return 0; const a = YIELD * 0.5;
    if (t < YIELD) { const k = Math.max(0, (t - a) / a); return 0.13 * k * k + 0.03 * k * Math.sin(t * 71) * Math.sin(t * 23); }
    const k = Math.min(1, (t - YIELD) / OPENS) - 1, s = 1.25; return 0.13 + 0.87 * (1 + (s + 1) * k ** 3 + s * k * k);
  }

  private tick(dt: number): void {
    const b = this.body, l = this.lagoon; b.step(dt);
    if (this.since >= 0) { const was = this.since; this.since += dt; if (was < YIELD && this.since >= YIELD) b.surge(2.6); }
    const t = this.since; this.spill.open = Math.max(0, this.open(t));
    this.frame.latch.children[0]!.rotation.z = -Math.PI * (t < 0 ? 0 : 1 - (1 - Math.min(1, t / 0.3)) ** 3);
    if (this.spill.open > 0.2 || this.spill.active) { this.books.step(dt, this.spill.open, false); l.seaLevel = -this.books.fall; }
    // The fall sends its water along the floor, toward the cards' places.
    const wide = this.layout.kind === 'landscape'; this.spill.sweep.set(t < 0 ? 0 : -(wide ? 5 : 1.2) * Math.exp(-((Math.max(0, t - 2) / 3.6) ** 2)) - (wide ? 0.12 : 0), wide ? 2.3 : 1.7, wide ? 2.6 : 1.2);
    const push = b.push; push.z += this.sway;
    l.tick(this.renderer, dt, push, 1);
    if (this.spill.active || this.spill.open > 0.2) {
      const soft = (v: number) => 2.4 * Math.tanh((v * 0.36) / 2.4);
      this.spill.tick(this.renderer, dt, l.water, this.pose.compose(this.at.set(b.x, b.y, 0), this.spin.setFromEuler(this.euler.set(0, b.yaw, b.roll)), this.one), this.carry.set(soft(b.vx), soft(b.vy), 0), 1);
      const riding = this.boards.some((k) => k.way < 1);
      if (++this.asked % (riding ? 10 : 90) === 0) { const v = this.answer; this.answer = null; const s = Leap.spots(this.layout, b.x); if (v) { this.wildlife.wet = { from: v[0]!, to: v[4]! }; this.boards.forEach((k, i) => k.feel(v[8 + i * 4]!, v[9 + i * 4]!, v[10 + i * 4]!)); } this.spill.probe(this.renderer, [s.from, s.to, ...this.boards], (n) => { this.answer = n; }, this.manual); }
      this.boards.forEach((k, i) => {
        if (t > FIRST + i * NEXT && k.fall(dt)) this.spill.splash({ x: k.x, y: 0.05, z: k.z + 0.15, vx: -0.5, vy: 2.6, vz: 0.9, wide: 0.6, share: 0.16, ring: 0.5 });
        k.step(dt, t > 1.9 + i * 0.3);
      }); this.spill.shove(this.renderer, this.boards);
    }
    this.live(dt, t - YIELD);
  }

  /** Roots creep out over the sill, and fish come with the water. `out` = seconds since the corner gave way. */
  private live(dt: number, out: number): void {
    const sys = this.roots.system, w = this.wildlife, b = this.body, L = w.leap;
    if (out > ROOTS) { if (!sys.grown) sys.rest(b); sys.grown = Math.min(1, sys.grown + dt / ROOTS_TAKE); if ((this.half = !this.half)) sys.step(dt * 2, b); } // they hang quietly: every other step is plenty
    if (out > FISH) w.arrive(b.x);
    if (L.phase === 'done' && this.leaps < LEAPS && (this.rested += dt) > AGAIN) { this.rested = 0; L.clear(); }
    const was = L.phase, hit = w.step(dt, Math.min(1, Math.hypot(b.push.x, b.push.z) / 14), b.x, false, out > LEAP);
    if (hit) this.spill.splash(hit); if (was === 'waiting' && L.phase === 'run') this.leaps++;
  }

  /** Px of the stage that have scrolled past the top of the screen. */
  private scrolled(): number { return -this.o.stage.getBoundingClientRect().top; }

  render(): void {
    if (!this.ready) return;
    const l = this.layout, top = Math.round(THREE.MathUtils.clamp(this.scrolled() - SPARE, 0, l.stage - this.tall)), moved = top !== this.top;
    if (this.paused && !moved && !this.stale) return;
    if (moved) { this.top = top; this.o.canvas.style.transform = `translateY(${top}px)`; this.view.setLayout(l, { top, height: this.tall }); }
    this.stale = false;
    const s = this.body.sample(this.clock.alpha), lag = (1 - this.clock.alpha) * this.clock.step, r = this.renderer, c = r.domElement;
    for (const g of [this.frame.group, this.lagoon.carrier, this.carrierMask, this.carrierSeal]) { g.position.set(s.x, s.y, 0); g.rotation.set(0, s.yaw, s.roll); g.updateMatrixWorld(true); }
    this.lagoon.update(r, this.clock.renderTime); this.frame.setOpen(this.spill.open); 
    // Their skin is laid by hand, so while the window hangs still and they only grow, every other picture will do.
    const still = Math.hypot(s.x - this.hung.x, s.y - this.hung.y) + Math.abs(s.roll - this.hung.roll) + Math.abs(s.yaw - this.hung.yaw) < 4e-4; this.hung = { ...s };
    if (!still || this.manual || !this.flip) { this.roots.update(s, this.clock.alpha); this.greenery.update(this.roots.system.grown, this.spill.open); } this.wildlife.update(lag);
    this.spill.update(r, this.frame.group.matrixWorld, lag); this.desktop.update(s.x, s.y, s.yaw, s.roll);
    r.info.reset(); r.shadowMap.needsUpdate = true;
    const bottom = top + this.tall, both = this.manual || moved || this.fresh-- > 0, u = this.desktop.reflectionUniforms; this.flip = !this.flip;
    // Above the fold there is no floor to mirror anything, and below it no lagoon to draw.
    const floor = bottom > l.footTop && this.reflection && (this.tier.name !== 'low' || this.spill.active), glass = top < l.box.top + l.box.height + 40;
    u.uReflectOn.value = floor ? 1 : 0; this.view.reflectionMatrix(u.uReflectMatrix.value);
    if (floor && this.reflection && (both || this.flip)) {
      this.desktop.floor.visible = this.spill.poolMesh.visible = false; u.tReflect.value = null; this.lagoon.uniforms.uScreen.value = 0; this.lagoon.uniforms.uReflectOn.value = 0; this.lagoon.thin(0.3);
      this.draw(this.view.mirror, this.reflection, true);
      this.lagoon.thin(1); u.tReflect.value = this.reflection.texture; this.lagoon.uniforms.uScreen.value = 1; this.desktop.floor.visible = true; this.spill.poolMesh.visible = this.spill.active;
    }
    if (glass) this.lagoon.reflect(r, this.view.camera, c.width, c.height, this.sea(s.x, s.y), both || !this.flip || Math.abs(s.x) > 2e-4);
    this.draw(this.view.camera, null, glass);
    this.place();
  }

  private sea(x: number, y: number): { x: number; y: number; w: number; h: number } {
    const { opening: o, view: v, eyeY, ppu } = this.layout, W = v.right - v.left, H = this.tall / ppu, low = v.top - (this.top + this.tall) / ppu, pad = 0.3;
    const t = Math.max(eyeY, y + o.y - o.h / 2 + 0.2) + pad, b = y + o.y - o.h / 2 - pad;
    return { x: (x + o.x - o.w / 2 - pad - v.left) / W, y: (b - low) / H, w: (o.w + pad * 2) / W, h: Math.min(t - b, o.h + pad * 2) / H };
  }

  private draw(camera: THREE.Camera, target: THREE.WebGLRenderTarget | null, glass: boolean): void {
    const r = this.renderer, wet = this.spill.active, l = this.layout; r.setRenderTarget(target);
    if (target) target.texture.generateMipmaps = false;
    r.clear();
    if (glass) { r.render(this.maskScene, camera); this.lagoon.look(camera); this.lagoon.fishOn = !target; r.render(this.lagoon.scene, camera); r.clearDepth(); r.render(this.sealScene, camera); }
    if (target && !wet) target.texture.generateMipmaps = true;
    r.render(this.world, camera);
    if (target) target.texture.generateMipmaps = true;
    this.spill.render(r, camera, !target, this.body.x, this.body.y, { left: l.view.left, right: l.view.right, bottom: l.view.top - (this.top + this.tall) / l.ppu });
  }

  /** Lays the words on the boards with the matrices the GPU used. */
  private place(): void {
    const { cards, button } = this.o, k = this.layout.controls.release, ppu = this.layout.ppu;
    this.boards.forEach((b, i) => {
      const s = b.spot, el = cards[i]!; el.style.transform = this.page.cssMatrix(b.group.matrixWorld.clone().multiply(LIFT), 0, s.h / 2, s.w, s.h, s.px.width / s.w);
      const seen = b.clear; el.style.opacity = String(seen); el.classList.toggle('here', seen > 0.5);
    });
    const m = 44 / ppu, w = Math.max(k.w, m), h = Math.max(k.h, m); button.style.width = `${w * ppu}px`; button.style.height = `${h * ppu}px`; button.style.transform = this.page.cssMatrix(this.frame.group.matrixWorld, k.x, k.y, w, h, ppu);
  }

  /** With a mouse the window can be tugged and springs back. Touch is left alone: there it scrolls the page. */
  private takeHold(on: { signal: AbortSignal }): void {
    const el = this.o.canvas, at = (e: PointerEvent) => { const r = this.o.stage.getBoundingClientRect(); return this.page.toPlane(e.clientX - r.left, e.clientY - r.top); };
    const inside = (p: { x: number; y: number }) => Math.abs(p.x - this.body.x) < this.layout.win.w / 2 && Math.abs(p.y - this.body.y) < this.layout.win.h / 2;
    el.addEventListener('pointerdown', (e) => { if (e.pointerType !== 'mouse' || e.button) return; const p = at(e); if (!inside(p)) return; this.grip = { dx: p.x - this.body.x, dy: p.y - this.body.y, id: e.pointerId }; el.setPointerCapture(e.pointerId); this.body.dragging = true; el.style.cursor = 'grabbing'; }, on);
    el.addEventListener('pointermove', (e) => { const p = at(e), g = this.grip; if (!g) { if (e.pointerType === 'mouse') el.style.cursor = inside(p) ? 'grab' : ''; return; } this.body.aim(p.x - g.dx, p.y - g.dy); }, on);
    for (const n of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) el.addEventListener(n, () => { if (!this.grip) return; this.grip = null; el.style.cursor = 'grab'; this.body.goHome(); }, on);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf); this.abort.abort();
    for (const x of [this.lagoon, this.roots, this.greenery, this.wildlife, this.frame, this.spill, this.desktop, this.paper, this.grain, ...this.boards]) x.dispose();
    this.reflection?.dispose(); this.renderer.dispose();
  }
}
const LIFT = new THREE.Matrix4().makeTranslation(0, 0, THICK);
