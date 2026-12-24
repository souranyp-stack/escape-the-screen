import * as THREE from 'three';
import gsap from 'gsap';
import { Reservoir, Strain } from './core/breach';
import { FixedClock } from './core/clock';
import { Sound, type SoundState } from './audio/sound';
import { Cues, type Where } from './core/cues';
import { CAMERA_Z, computeLayout, COVE, FOLDER_H, FOLDER_W, WALL_Z, type Layout } from './core/layout';
import { EscapeMachine, type EscapeState } from './core/machine';
import { chooseTier, QualityGovernor, type Tier } from './core/quality';
import { Leap } from './core/shoal';
import { BEATS, SHOT, Story } from './core/story';
import { Temper } from './core/temper';
import { View } from './core/view';
import { DragController } from './interaction/drag';
import { WindowBody } from './interaction/windowBody';
import { Controls } from './ui/controls';
import type { Assets } from './world/assets';
import { Desktop } from './world/desktop';
import { Folders, type Folder } from './world/folders';
import { Slosh } from './core/slosh';
import { Greenery } from './world/greenery';
import { Lagoon } from './world/lagoon';
import { Roots } from './world/roots';
import { grainTexture } from './world/shapes';
import { lipUniforms, Spill } from './world/spill';
import { Wildlife } from './world/wildlife';
import { WindowFrame, type ControlName } from './world/windowFrame';

const MUTE_KEY = 'escape-the-screen:muted', VOLUME_KEY = 'escape-the-screen:volume';
/** Turning the sound up or off does not count as taking over from the story. */
const SOUND_IDS = new Set(['sound', 'volume']), SOUND_KEYS = new Set(['m', '-', '_', '=', '+', 'shift']);
/** Seconds after the corner gives way when the pool is deep enough for fish. */
const FISH_AT = 5;
/** How much more the corner takes from a visitor's hand, so there is time to let go and see the window shake back. */
const GRIP = 1.6;

export interface AppOptions { canvas: HTMLCanvasElement; host: HTMLElement; status: HTMLElement; params: URLSearchParams; assets: Assets }

export class App {
  readonly renderer: THREE.WebGLRenderer;
  readonly clock = new FixedClock(120);
  readonly view = new View();
  readonly machine = new EscapeMachine();
  readonly body: WindowBody;
  readonly frame = new WindowFrame();
  readonly lagoon: Lagoon;
  readonly desktop: Desktop;
  readonly folders: Folders;
  readonly spill: Spill;
  readonly roots: Roots;
  readonly greenery: Greenery;
  readonly wildlife: Wildlife;
  readonly books: Reservoir;
  readonly strain = new Strain();
  /** Shaken and let go, the window shakes back. */
  readonly temper = new Temper();
  /** Where the pointer was last seen, on the plane of the window. */
  private hand: { x: number; y: number } | null = null;
  readonly cues = new Cues();
  readonly controls: Controls;
  readonly drag: DragController;
  layout: Layout;
  muted: boolean;
  /** 0..1 */
  volume: number;
  readonly sound: Sound;
  private slosh = new Slosh();
  frameMs: number[] = [];

  private readonly governor: QualityGovernor;
  private readonly world = new THREE.Scene();
  private readonly maskScene = new THREE.Scene();
  private readonly sealScene = new THREE.Scene();
  private readonly carrierMask = new THREE.Group();
  private readonly carrierSeal = new THREE.Group();
  private readonly grain = grainTexture();
  private reflection: THREE.WebGLRenderTarget | null = null;
  private readonly abort = new AbortController();
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private readonly manual: boolean;
  private readonly sizes = new ResizeObserver(() => this.resize());
  private raf = 0;
  private last = 0;
  private dpr = 1;
  private lost = false;
  private ready = false;
  private turn = false;
  /** Frames left in which both mirrors must be redrawn, after a resize. */
  private settle = 3;
  private lastPose = { x: 0, y: 0, roll: 0, yaw: 0 };
  /** The corner: how far it is open, and how far it trembles under strain. Tweened. */
  private readonly corner = { open: 0, shiver: 0 };
  private story: gsap.core.Timeline | null = null;
  /** The recorded story while it plays, and whether it is still waiting for a calm, sealed window. */
  private show: Story | null = null;
  private waiting = false;
  private lift: gsap.core.Tween | null = null;
  private floodFor = 0;
  /** Seconds since the corner gave way. Life follows the water out. */
  private outFor = 0;
  private asked = 0;
  private answer: Float32Array | null = null;
  private readonly pose = new THREE.Matrix4();
  private readonly turnBy = new THREE.Euler();
  private readonly spin = new THREE.Quaternion();
  private readonly at = new THREE.Vector3();
  private readonly unit = new THREE.Vector3(1, 1, 1);
  private readonly carry = new THREE.Vector3();

  constructor(private readonly o: AppOptions) {
    const q = o.params;
    this.manual = q.has('manual');
    this.governor = new QualityGovernor(chooseTier({
      coarse: matchMedia('(pointer: coarse)').matches,
      cores: navigator.hardwareConcurrency || 8,
      override: q.get('quality'),
    }));

    this.renderer = new THREE.WebGLRenderer({
      canvas: o.canvas, antialias: true, stencil: true, alpha: false, powerPreference: 'high-performance',
    });
    const r = this.renderer;
    r.autoClear = false;
    r.info.autoReset = false;
    r.setClearColor(0x15191a, 1);
    r.toneMapping = THREE.NeutralToneMapping;
    r.toneMappingExposure = 1;
    r.shadowMap.enabled = true;
    r.shadowMap.type = THREE.PCFShadowMap;
    r.shadowMap.autoUpdate = false;

    this.layout = computeLayout(o.canvas.clientWidth || innerWidth, o.canvas.clientHeight || innerHeight);
    this.body = new WindowBody(this.layout);
    this.desktop = new Desktop(r, this.tier, this.grain, o.assets.maps);
    const outlet = lipUniforms();
    this.lagoon = new Lagoon(this.layout, this.tier, o.assets, outlet);
    this.spill = new Spill(this.layout, this.tier, { noise: this.lagoon.noise, foam: o.assets.maps.foam }, outlet, this.desktop.pool, this.desktop.poolMat);
    this.books = new Reservoir(this.spill.lip);
    this.folders = new Folders(this.grain);
    const maps = o.assets.maps, fine = this.tier.foliage > 0.6;
    this.roots = new Roots(this.layout, maps.bark, maps['bark-n'], fine);
    this.greenery = new Greenery(this.layout, this.roots.system, o.assets.models.fern, fine);
    this.frame.group.add(this.greenery.group);
    this.wildlife = new Wildlife(this.layout, this.lagoon.terrain, this.lagoon.shoal, this.desktop.shoal);
    this.world.environment = this.desktop.env.texture;
    this.world.add(this.desktop.group, this.spill.poolMesh, this.frame.group, this.folders.group, this.roots.group, this.wildlife.group);
    this.carrierMask.add(this.frame.apertureMask);
    this.carrierSeal.add(this.frame.apertureSeal);
    this.maskScene.add(this.carrierMask);
    this.sealScene.add(this.carrierSeal);

    this.controls = new Controls(o.host, this.view);
    this.muted = readMuted(); this.volume = readVolume();
    this.sound = new Sound(!this.muted, this.volume, this.manual, (s) => this.heard(s));
    this.cues.on((c, k, at) => this.sound.cue(c, k, at, this.clock.renderTime));
    this.buildControls();
    this.drag = new DragController(o.canvas, this.view, this.body, () => this.layout);

    // Tweens run on simulation time, so a capture replays them exactly.
    gsap.ticker.remove(gsap.updateRoot);
    gsap.updateRoot(0);

    const on = { signal: this.abort.signal };
    this.sizes.observe(o.canvas);
    window.addEventListener('keydown', this.onKey, on);
    // Any hand on the page takes over from the story.
    window.addEventListener('pointerdown', (e) => { if (!(e.target instanceof HTMLElement && SOUND_IDS.has(e.target.id))) this.stopStory(); }, { ...on, capture: true });
    for (const t of ['pointerdown', 'pointermove'] as const) window.addEventListener(t, (e) => { const r = o.canvas.getBoundingClientRect(); this.hand = this.view.toPlane(e.clientX - r.left, e.clientY - r.top); }, { ...on, capture: true, passive: true });
    document.addEventListener('visibilitychange', () => { this.last = 0; if (document.hidden) this.drag.end(); }, on);
    this.motion.addEventListener('change', () => { this.body.calm = this.motion.matches; }, on);
    o.canvas.addEventListener('webglcontextlost', (e) => { e.preventDefault(); this.lost = true; this.free(); }, on);
    o.canvas.addEventListener('webglcontextrestored', () => { this.lost = false; this.world.environment = this.desktop.rebake(this.renderer); this.lagoon.bake(this.renderer); this.resize(true); }, on);
    this.body.calm = this.motion.matches;

    this.resize(true);
    this.frame.setSound(this.muted, this.volume);
  }

  /** Builds every shader in parallel before the first frame, so the page never freezes on one. */
  async prepare(): Promise<void> {
    const r = this.renderer;
    this.lagoon.bake(r);
    const jobs: Promise<unknown>[] = [this.folders.ready];
    for (const [target, camera] of [[null, this.view.camera], [this.reflection, this.view.mirror]] as const) {
      if (target === null && camera !== this.view.camera) continue; // no reflection on this tier
      r.setRenderTarget(target);
      for (const s of [this.maskScene, this.lagoon.scene, this.sealScene, this.world, this.spill.scene]) jobs.push(r.compileAsync(s, camera));
    }
    this.spill.warm(r, this.lagoon.water);
    r.setRenderTarget(null);
    await Promise.all(jobs);
    // Draw once with everything that is still hidden, shadows included, so nothing is built the moment it first appears.
    const hidden: THREE.Object3D[] = []; this.world.traverse((o) => { if (!o.visible) { hidden.push(o); o.visible = true; } });
    r.shadowMap.needsUpdate = true; r.render(this.world, this.view.camera); for (const o of hidden) o.visible = false; r.shadowMap.needsUpdate = true;
    this.ready = true;
    this.render();
    if (this.o.params.has('story')) this.playStory();
    if (!this.manual) this.raf = requestAnimationFrame(this.loop);
  }

  /** Tweens still running or waiting. None are left once a reset has come to rest. */
  get tweens(): number { return gsap.globalTimeline.getChildren(true, true, true).length; }

  get tier(): Tier { return this.governor.tier; }

  private buildControls(): void {
    const w = this.frame.group.matrixWorld;
    const move = this.controls.add({ id: 'move', label: 'Move the window. Arrow keys move it, Shift moves it further, Home centres it.', world: w, keyboardOnly: true });
    move.addEventListener('keydown', (e) => { if (this.drag.key(e)) { this.temper.calm(); e.preventDefault(); } });
    this.controls.slide({ id: 'volume', label: 'Volume', world: w, value: this.volume * 100, onInput: (v) => this.setVolume(v / 100) });
    const sound = this.controls.add({ id: 'sound', label: 'Sound', world: w, onPress: () => { if (!this.slid) this.toggleMute(); this.slid = false; } });
    this.slideOn(sound);
    this.controls.add({ id: 'reset', label: 'Reset', world: w, onPress: () => this.reset() });
    const release = this.controls.add({ id: 'release', label: 'Release', world: w, onPress: () => this.release() });
    sound.setAttribute('aria-pressed', String(!this.muted));
    release.setAttribute('aria-pressed', 'false');
    for (const f of this.folders.items) {
      const id = `folder-${f.name.toLowerCase().replace(/\s/g, '-')}`;
      const el = this.controls.add({ id, label: `${f.name} folder`, world: f.group.matrixWorld, onPress: () => this.toggleFolder(f, el) });
      el.setAttribute('aria-expanded', 'false');
      const hover = (v: number) => { if (!f.open) this.leanFolder(f, v, 0.35, 'power2.out'); };
      el.addEventListener('pointerenter', () => hover(0.2));
      el.addEventListener('pointerleave', () => hover(0));
    }
    for (const name of ['release', 'sound', 'reset'] as const) {
      const el = this.o.host.querySelector<HTMLElement>(`#${name}`)!;
      el.addEventListener('pointerdown', () => this.pressCap(name, true));
      for (const t of ['pointerup', 'pointerleave', 'pointercancel']) el.addEventListener(t, () => this.pressCap(name, false));
    }
  }

  private pressCap(name: ControlName, down: boolean): void {
    const c = this.frame.caps[name];
    const held = name === 'release' && this.machine.state !== 'SEALED' && this.machine.state !== 'RESETTING';
    gsap.to(c.cap.position, { z: down || held ? c.rest * 0.22 : c.rest, duration: down ? 0.07 : 0.28, ease: 'power2.out', overwrite: true });
  }

  private toggleFolder(f: Folder, el: HTMLElement): void {
    f.open = f.open ? 0 : 1;
    el.setAttribute('aria-expanded', String(!!f.open));
    this.leanFolder(f, f.open, this.body.calm ? 0.01 : 0.6, 'power3.out');
  }

  private leanFolder(f: Folder, to: number, duration: number, ease: string): void {
    gsap.to(f, { lean: to, duration, ease, overwrite: true, onUpdate: () => this.folders.show(f, f.lean) });
  }

  toggleMute(): void {
    this.muted = !this.muted;
    try { localStorage.setItem(MUTE_KEY, this.muted ? '1' : '0'); } catch { /* private mode */ }
    this.frame.setSound(this.muted, this.volume); this.sound.setMuted(this.muted);
    this.o.host.querySelector('#sound')!.setAttribute('aria-pressed', String(!this.muted));
    this.say(this.muted ? 'Sound off' : 'Sound on');
  }

  /** Turning it up while muted turns the sound on. */
  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, Math.round(v * 20) / 20));
    try { localStorage.setItem(VOLUME_KEY, String(this.volume)); } catch { /* private mode */ }
    this.o.host.querySelector<HTMLInputElement>('#volume')!.value = String(this.volume * 100);
    this.sound.setVolume(this.volume);
    if (this.muted && this.volume > 0) this.toggleMute(); else this.frame.setSound(this.muted, this.volume);
  }

  private slid = false;
  /** Phones have no room for the grille: there, hold the sound button and slide sideways. */
  private slideOn(el: HTMLElement): void {
    let x = 0, from = 0, held = false; const on = { signal: this.abort.signal };
    el.addEventListener('pointerdown', (e) => { held = true; this.slid = false; x = e.clientX; from = this.muted ? 0 : this.volume; el.setPointerCapture(e.pointerId); }, on);
    el.addEventListener('pointermove', (e) => { if (!held || (!this.slid && Math.abs(e.clientX - x) < 10)) return; this.slid = true; this.setVolume(from + (e.clientX - x) / 160); }, on);
    for (const t of ['pointerup', 'pointercancel'] as const) el.addEventListener(t, () => { held = false; }, on);
  }

  private heard(s: SoundState): void {
    if (s === 'failed') { this.muted = true; this.frame.setSound(true, this.volume); this.o.host.querySelector('#sound')!.setAttribute('aria-pressed', 'false'); this.say('Sound could not be loaded'); }
  }

  /** Middle of the open corner, in the room. */
  private lipAt(): Where { const p = this.spill.lip, b = this.body; return { x: b.x + (p.x0 + p.x1) / 2, y: b.y + p.sill, z: 0.1 }; }

  /**
   * Lets the lagoon out. The button does it, and so does throwing the window about hard enough. Once it has begun,
   * asking again changes nothing until a reset has finished.
   */
  release(byForce = false): void {
    if (!this.machine.go('STRAINING')) return;
    const calm = this.body.calm, turn = this.frame.latch.children[0]!.rotation, c = this.corner;
    this.o.host.querySelector('#release')!.setAttribute('aria-pressed', 'true');
    this.pressCap('release', false);
    this.folders.rest(); this.spill.shove(this.renderer, this.folders.items.map((k) => k.drift)); this.answer = null; this.asked = 0;
    this.spill.clear(); this.books.clear(); this.strain.rest();
    this.story?.kill();
    gsap.killTweensOf([turn, c]);
    this.cues.send('latch', this.lipAt());
    this.say('Latch open');
    if (!byForce) this.body.nudge(-24);
    const at = calm ? 0.3 : byForce ? 0.42 : 0.86;
    const t = this.story = gsap.timeline();
    t.to(turn, { z: -Math.PI, duration: calm ? 0.01 : byForce ? 0.34 : 0.62, ease: byForce ? 'power2.out' : 'power3.inOut' }, 0)
      // The moulding takes the load: it gives a little, trembles, then goes.
      .call(() => this.cues.send('strain', this.lipAt()), undefined, at * 0.5)
      .to(c, { open: 0.13, duration: at * 0.5, ease: 'power2.in' }, at * 0.5)
      .to(c, { shiver: calm ? 0 : 1, duration: at * 0.45, ease: 'power2.in' }, at * 0.55)
      .call(() => {
        this.machine.go('BREACHING'); this.cues.send('breach', this.lipAt());
        this.body.surge(2.6);
        this.say('The corner gives way and the lagoon pours out');
        this.rise(calm ? 2.4 : 1.7);
      }, undefined, at)
      .to(c, { open: 1, duration: calm ? 1.6 : 0.85, ease: calm ? 'sine.inOut' : 'back.out(1.25)' }, at)
      .to(c, { shiver: 0, duration: 0.6, ease: 'power2.out' }, at)
      .call(() => { this.machine.go('FLOODING'); this.cues.send('flood', this.lipAt()); }, undefined, at + (calm ? 1.6 : 0.85));
  }

  /** Lighter by all that water, the window floats up a little, and the fall grows taller. A hand on the window wins. */
  private rise(seconds: number): void {
    const { home, bounds, kind } = this.layout, from = this.body.targetY, to = Math.min(Math.max(from, home.y + (kind === 'landscape' ? 0.36 : 0.62)), bounds.maxY), k = { v: from };
    this.lift?.kill();
    if (this.body.dragging || to - from < 0.02) return;
    this.lift = gsap.to(k, { v: to, duration: seconds, ease: 'sine.inOut', onUpdate: () => {
      if (this.body.dragging || Math.abs(this.body.targetY - last) > 1e-6) { this.lift?.kill(); return; } // someone moved it
      this.body.aim(this.body.targetX, k.v); last = this.body.targetY;
    } });
    let last = this.body.targetY;
  }

  reset(): void {
    this.drag.end();
    const wet = this.spill.active || this.corner.open > 0.2;
    if (!this.machine.go('RESETTING')) return;
    const turn = this.frame.latch.children[0]!.rotation, c = this.corner, d = this.body.calm ? 0.01 : 0.5, shut = wet ? 0.8 : d * 0.7;
    this.story?.kill(); this.lift?.kill();
    gsap.killTweensOf([turn, c]);
    this.cues.send('drain', { ...this.lipAt(), y: 0 }, wet ? 1 : 0);
    const t = this.story = gsap.timeline({ onComplete: () => {
      this.spill.clear(); this.spill.setTier(this.tier); this.books.clear(); this.wildlife.clear(); this.folders.rest(); this.answer = null; this.asked = 0; this.strain.rest(); this.slosh.still();
      this.lagoon.seaLevel = 0; this.corner.open = this.corner.shiver = 0;
      this.machine.go('SEALED'); this.cues.send('seal', this.lipAt());
      this.pressCap('release', false);
      this.o.host.querySelector('#release')!.setAttribute('aria-pressed', 'false');
      this.say('Window sealed');
    } });
    t.to(c, { open: 0, shiver: 0, duration: shut, ease: 'power2.inOut' }, 0).to(turn, { z: 0, duration: d, ease: 'power3.inOut' }, shut * 0.75);
    const aloft = this.wildlife.leap.left; // a fish in the air gets its water back first
    if (wet) t.to(this.spill, { drain: 1, duration: 0.7, ease: 'power1.in' }, 0.1 + aloft).to({}, { duration: 0.01 }, 2.3 + aloft); // the desk drains, then dries
    this.body.goHome();
    this.folders.items.forEach((f) => { if (f.open) this.toggleFolder(f, this.o.host.querySelector(`#folder-${f.name.toLowerCase().replace(/\s/g, '-')}`)!); });
  }

  private onKey = (e: KeyboardEvent): void => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.repeat) return;
    const k = e.key.toLowerCase();
    if (k === 's') { if (this.playing) this.stopStory(); else this.playStory(); return; }
    if (!SOUND_KEYS.has(k) && !(e.target instanceof HTMLInputElement)) this.stopStory();
    if (k === 'r') this.release();
    else if (k === 'm') this.toggleMute();
    else if (k === '-' || k === '_') this.setVolume(this.volume - 0.1);
    else if (k === '=' || k === '+') this.setVolume((this.muted ? 0 : this.volume) + 0.1);
    else if (k === '0' || k === 'escape') this.reset();
  };

  get playing(): boolean { return this.show !== null; }

  /** Plays the whole story by itself, from a sealed window at rest. Resets first if it has to. */
  playStory(): void {
    this.drag.end(); this.temper.rest(); if (this.machine.state !== 'SEALED') this.reset(); else this.body.goHome();
    this.show = new Story(this.layout, this.body.calm, this.o.params.get('story') === '20' ? SHOT : BEATS); this.waiting = true;
    document.documentElement.classList.add('story'); this.say('Playing the story. Press any key to take over.');
  }

  stopStory(): void {
    if (!this.show) return;
    this.show = null; this.body.release(); document.documentElement.classList.remove('story'); this.say('You have the window');
  }

  private direct(dt: number): void {
    const b = this.body, h = this.layout.home; if (!this.show) return;
    if (this.waiting) { if (this.machine.state !== 'SEALED' || Math.hypot(b.x - h.x, b.y - h.y) > 0.004 || Math.hypot(b.vx, b.vy) > 0.01) return; this.waiting = false; this.strain.rest(0.5); }
    const f = this.show.step(dt, this.machine.state);
    if (f.act === 'force') this.release(true);
    else if (f.act === 'reset') this.reset();
    else if (f.act === 'end') { if (this.o.params.get('story') === 'loop') this.playStory(); else this.stopStory(); return; }
    b.dragging = f.held; b.aim(f.x, f.y);
  }

  private say(t: string): void { this.o.status.textContent = t; }

  resize(force = false): void {
    const c = this.o.canvas;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const forced = Number(this.o.params.get('dpr'));
    const full = Math.min(devicePixelRatio || 1, this.tier.maxDpr);
    const dpr = forced || Math.max(Math.min(full, 1.25), full * this.governor.scale); // never softer than an ordinary screen
    if (!force && w === this.layout.vw && h === this.layout.vh && dpr === this.dpr) return;
    this.drag?.end(); this.temper.rest(0.2);
    this.dpr = dpr;
    this.layout = computeLayout(w, h);
    const l = this.layout;
    this.renderer.setPixelRatio(dpr);
    this.renderer.setSize(w, h, false);
    this.view.setLayout(l);
    this.show?.setLayout(l);
    this.body.setLayout(l);
    this.frame.setLayout(l, dpr);
    this.lagoon.setLayout(l);
    this.spill.setLayout(l);
    this.books.setLip(this.spill.lip);
    this.desktop.setLayout(l);
    this.folders.setLayout(l, dpr);
    this.roots.setLayout(l); this.greenery.setLayout(l); this.roots.system.rest(this.body); this.wildlife.setLayout(l);
    this.buildReflection(w * dpr, h * dpr);
    this.settle = 3;

    this.controls.setPpu(l.ppu);
    const k = l.controls;
    for (const n of ['release', 'sound', 'reset'] as const) this.controls.place(n, k[n]);
    this.o.host.querySelector<HTMLElement>('#volume')!.hidden = !k.grip; if (k.grip) this.controls.place('volume', k.grip);
    this.controls.place('move', { x: 0, y: 0, w: l.win.w, h: l.win.h });
    this.folders.items.forEach((f, i) => {
      const s = l.folders[i]!.s;
      this.controls.place(`folder-${f.name.toLowerCase().replace(/\s/g, '-')}`, { x: 0, y: FOLDER_H / 2 + 0.03, w: FOLDER_W, h: FOLDER_H + 0.06 }, s);
    });
    this.render();
  }

  private buildReflection(w: number, h: number): void {
    this.reflection?.dispose();
    this.reflection = null;
    const u = this.desktop.reflectionUniforms;
    const s = Math.min(this.tier.reflection, 1440 / w); // the floor blurs it: more pixels than this are never seen
    u.uReflectOn.value = s > 0 ? 1 : 0;
    u.tReflect.value = null;
    if (!s) return;
    this.reflection = new THREE.WebGLRenderTarget(Math.round(w * s), Math.round(h * s), {
      type: THREE.HalfFloatType, stencilBuffer: true, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter,
    });
    // Only the strip of screen the floor covers is ever sampled, so only that strip is drawn.
    const l = this.layout, far = CAMERA_Z - (WALL_Z + COVE);
    const horizon = l.eyeY - (l.eyeY * CAMERA_Z) / far;
    const strip = Math.min(1, Math.max(0, (horizon - l.view.bottom) / (l.view.top - l.view.bottom) + 0.05));
    this.reflection.scissor.set(0, 0, this.reflection.width, Math.ceil(this.reflection.height * strip));
    this.reflection.scissorTest = true;
    u.tReflect.value = this.reflection.texture;
    this.view.reflectionMatrix(u.uReflectMatrix.value);
  }

  private loop = (now: number): void => {
    this.raf = requestAnimationFrame(this.loop);
    if (this.lost) return;
    const ms = this.last ? now - this.last : 0;
    this.last = now;
    if (ms > 60) { this.strain.excuse(); this.temper.excuse(); }
    if (ms) {
      this.frameMs.push(ms);
      if (this.frameMs.length > 600) this.frameMs.shift();
      if (!this.o.params.get('quality') && this.governor.sample(ms, this.drawCost)) this.applyTier();
    }
    this.advance(ms / 1000);
  };

  /** Milliseconds to draw one frame to completion. Best of three, so a passing hiccup is ignored. */
  private drawCost = (): number => {
    const g = this.renderer.getContext(), px = new Uint8Array(4);
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const t = performance.now();
      this.render();
      g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); // waits for the GPU
      best = Math.min(best, performance.now() - t);
    }
    return best;
  };

  private applyTier(): void {
    this.lagoon.setTier(this.tier);
    if (!this.spill.active) this.spill.setTier(this.tier); // water already on the desk keeps its detail until the next reset
    this.desktop.setTier(this.tier);
    this.resize(true);
  }

  /** One step of the simulation: the window moves, and the water inside feels it. */
  private tick(dt: number): void {
    this.direct(dt);
    this.stir(dt);
    this.body.step(dt);
    const w = this.lagoon.water, quiet = this.machine.state === 'RESETTING';
    w.hush += ((quiet ? 1 : 0) - w.hush) * (1 - Math.exp(-dt * (quiet ? 14 : 2.2)));
    const b = this.body, c = this.corner, st = this.machine.state;
    if (st === 'SEALED' && !b.calm) {
      const was = this.strain.level; this.strain.limit = this.show ? 1 : GRIP;
      if (this.temper.active) this.strain.rest(0.3); // its own fit ends when it says so
      else if (this.strain.step(dt, Math.hypot(b.ax, b.ay))) this.release(true);
      else if (this.strain.level > was) this.cues.send('jolt', this.lipAt(), Math.min(1, this.strain.level));
    }
    // Each jolt works the corner looser, so you can see it is about to go.
    const loose = st === 'SEALED' ? Math.max(Math.min(1, this.strain.level), this.temper.fray) * 0.09 : 0;
    this.spill.open = Math.max(0, c.open + loose + c.shiver * 0.035 * Math.sin(this.clock.time * 71) * Math.sin(this.clock.time * 23));
    b.clearance = 0.17 * Math.min(1, this.spill.open);
    const draining = st === 'RESETTING';
    if (this.spill.open > 0.2 || this.spill.active) {
      this.books.step(dt, this.spill.open, draining);
      this.lagoon.seaLevel = -this.books.fall;
    }
    this.lagoon.tick(this.renderer, dt, b.push, b.calm ? 0.5 : 1);
    if (this.spill.active || (this.spill.open > 0.2 && st !== 'SEALED')) {
      const soft = (v: number) => 2.4 * Math.tanh((v * 0.36) / 2.4);
      this.carry.set(soft(b.vx), soft(b.vy), 0);
      this.spill.spray = b.calm ? 0.35 : 1;
      this.spill.tick(this.renderer, dt, w, this.poseOf(b.x, b.y, b.yaw, b.roll), this.carry, b.calm ? 0.5 : 1);
    }
    if (st === 'FLOODING') { this.floodFor += dt; if (this.books.steady || this.floodFor > 30) { this.machine.go('SETTLED'); this.cues.send('settle', this.lipAt()); this.say('The pool has settled'); } } else this.floodFor = 0;
    this.grow(dt, st);
    this.live(dt, st);
    const L = this.cues.levels, hit = this.slosh.step(dt, b.push.x); L.flow = Math.min(1, this.books.flow / 0.14); L.slosh = this.slosh.energy;
    if (hit) this.cues.send('lap', { x: b.x + (Math.sign(hit) * this.layout.win.w) / 2, y: b.y - this.layout.win.h / 2, z: 0 }, Math.abs(hit));
  }

  /** Lets the window have its temper. It says where it throws itself; everything after that is the usual simulation. */
  private stir(dt: number): void {
    const b = this.body, st = this.machine.state;
    const may = b.calm || this.show ? null : st === 'SEALED' ? 'break' : st === 'FLOODING' || st === 'SETTLED' ? 'stir' : null;
    const act = this.temper.step(dt, { ax: b.ax, ay: b.ay, speed: Math.hypot(b.vx, b.vy), held: b.dragging, x: b.x, y: b.y, hand: this.hand, room: this.layout.bounds, may });
    if (!act) { b.driven = false; b.tilt = 0; return; }
    if (act.beat === 'burst') { b.driven = false; b.tilt = 0; b.goHome(); this.release(true); return; }
    b.driven = true; b.tilt = act.tilt; this.lift?.kill(); b.aim(act.x, act.y);
    if (act.beat === 'wake') this.say('The window shakes back');
    else if (act.beat) this.cues.send(act.beat, { x: b.x, y: b.y - this.layout.win.h / 2, z: 0 }, act.k);
  }

  /** Roots set off once the water has had its moment, and draw back when the corner is shut. */
  private grow(dt: number, st: EscapeState): void {
    const sys = this.roots.system, was = sys.grown;
    this.outFor = st === 'BREACHING' || st === 'FLOODING' || st === 'SETTLED' ? this.outFor + dt : 0;
    const pace = this.show?.pace ?? BEATS;
    if (this.outFor > pace.roots) sys.grown = Math.min(1, was + dt / pace.rootsTake);
    else if (!this.outFor && was) sys.grown = Math.max(0, was - dt * (0.12 + was * 0.75 + 0.2));
    if (!sys.grown) return;
    if (!was) { sys.rest(this.body); this.cues.send('roots', { x: this.body.x - this.layout.win.w * 0.35, y: 0.5, z: 0.2 }); this.say('Roots creep over the sill'); }
    sys.step(dt, this.body);
  }

  /** The fish: always in the lagoon, and in the pool once there is one. */
  private live(dt: number, st: EscapeState): void {
    const w = this.wildlife, b = this.body, home = b.x, leaving = st === 'RESETTING';
    if (this.outFor > FISH_AT) w.arrive(home);
    if (this.spill.active && !leaving && ++this.asked % (st === 'SETTLED' && Math.hypot(b.push.x, b.push.z) < 0.5 ? 240 : 60) === 0) {
      // Reading from the GPU can hold up a frame, so it is rare, and rarer in a calm pool. Answers are used one turn after they were asked for, live or not, so every run is the same.
      const v = this.answer, s = Leap.spots(this.layout, home), f = this.folders.items.map((k) => k.drift); this.answer = null;
      if (v) { w.wet = { from: v[0]!, to: v[4]! }; f.forEach((d, i) => d.feel(v[8 + i * 4]!, v[9 + i * 4]!, v[10 + i * 4]!)); }
      this.spill.probe(this.renderer, [s.from, s.to, ...f], (n) => { this.answer = n; }, this.manual);
    }
    this.folders.step(dt, leaving, b.calm);
    if (this.spill.active) this.spill.shove(this.renderer, this.folders.items.map((k) => k.drift));
    const was = w.leap.phase, hit = w.step(dt, Math.min(1, Math.hypot(b.push.x, b.push.z) / 14), home, leaving, this.outFor > (this.show?.pace ?? BEATS).leap && !b.calm);
    if (hit) this.spill.splash(hit);
    if (w.leap.phase !== was) { if (w.leap.phase === 'air') { this.cues.send('leap', { ...w.leap.p }); this.say('A silver fish leaps beside the fall'); } else if (was === 'air') this.cues.send('splash', { ...w.leap.p }); }
  }

  private poseOf(x: number, y: number, yaw: number, roll: number): THREE.Matrix4 {
    return this.pose.compose(this.at.set(x, y, 0), this.spin.setFromEuler(this.turnBy.set(0, yaw, roll)), this.unit);
  }

  /** Brings the tweens up to simulation time. */
  private pump(): void { gsap.updateRoot(this.clock.renderTime); }

  /** Moves time on by `delta` seconds and draws. The loop and the capture mode both use this. */
  advance(delta: number): void {
    this.clock.advance(delta, (dt) => this.tick(dt));
    this.pump();
    this.listen();
    this.render();
  }

  /** Hands the scene to the ear. */
  private listen(): void {
    const L = this.cues.levels, at = this.lipAt();
    this.sound.follow({ flow: L.flow, drop: at.y - this.spill.lip.drop * this.spill.open, slosh: L.slosh, x: at.x }, this.clock.renderTime);
  }

  render(): void {
    if (!this.ready) return;
    const s = this.body.sample(this.clock.alpha);
    for (const g of [this.frame.group, this.lagoon.carrier, this.carrierMask, this.carrierSeal]) {
      g.position.set(s.x, s.y, 0);
      g.rotation.set(0, s.yaw, s.roll);
      g.updateMatrixWorld(true);
    }
    this.lagoon.update(this.renderer, this.body.calm ? this.clock.renderTime * 0.35 : this.clock.renderTime);
    this.frame.setOpen(this.spill.open);
    this.roots.update(s, this.clock.alpha);
    this.wildlife.update((1 - this.clock.alpha) * this.clock.step);
    this.greenery.update(this.roots.system.grown, this.spill.open);
    this.spill.update(this.renderer, this.frame.group.matrixWorld, (1 - this.clock.alpha) * this.clock.step);
    this.desktop.update(s.x, s.y, s.yaw, s.roll);
    this.folders.group.updateMatrixWorld(true);

    const r = this.renderer;
    r.info.reset();
    r.shadowMap.needsUpdate = true;
    // At rest the two mirrors take turns. While the window moves the water's is always fresh; the floor's is so
    // blurred that every other frame still does. Captures draw both every time.
    const moving = Math.hypot(s.x - this.lastPose.x, s.y - this.lastPose.y) > 2e-4 || Math.abs(s.roll - this.lastPose.roll) > 2e-5 || Math.abs(s.yaw - this.lastPose.yaw) > 2e-5;
    this.lastPose = { x: s.x, y: s.y, roll: s.roll, yaw: s.yaw };
    const both = this.manual || this.settle-- > 0; this.turn = !this.turn;
    const floorMirror = this.reflection && (this.tier.name !== 'low' || this.spill.active);
    this.desktop.reflectionUniforms.uReflectOn.value = floorMirror ? 1 : 0;
    if (this.reflection && floorMirror && (both || this.turn)) {
      this.desktop.floor.visible = this.spill.poolMesh.visible = false;
      // Unbound while it is being drawn into: the wall shares the floor's shader and would loop.
      const u = this.desktop.reflectionUniforms.tReflect;
      u.value = null;
      this.lagoon.uniforms.uScreen.value = 0;
      this.lagoon.uniforms.uReflectOn.value = 0;
      this.lagoon.thin(0.3);
      this.draw(this.view.mirror, this.reflection);
      this.lagoon.thin(1);
      u.value = this.reflection.texture;
      this.lagoon.uniforms.uScreen.value = 1;
      this.desktop.floor.visible = true; this.spill.poolMesh.visible = this.spill.active;
    }
    this.lagoon.reflect(r, this.view.camera, r.domElement.width, r.domElement.height, this.seaArea(s.x, s.y, s.roll), both || moving || !this.turn);
    this.draw(this.view.camera, null);
    this.controls.update();
  }

  /** Where the sea can appear on the canvas, as fractions, with room for the window's tilt. */
  private seaArea(x: number, y: number, roll: number): { x: number; y: number; w: number; h: number } {
    const { opening: o, view: v, eyeY } = this.layout, W = v.right - v.left, H = v.top - v.bottom, pad = 0.3 + (o.w / 2) * Math.abs(Math.sin(roll));
    const top = Math.max(eyeY, y + o.y - o.h / 2 + 0.2) + pad, bottom = y + o.y - o.h / 2 - pad;
    return { x: (x + o.x - o.w / 2 - pad - v.left) / W, y: (bottom - v.bottom) / H, w: (o.w + pad * 2) / W, h: Math.min(top - bottom, o.h + pad * 2) / H };
  }

  /** The four passes described in BUILD_PLAN.md. */
  private draw(camera: THREE.Camera, target: THREE.WebGLRenderTarget | null): void {
    const r = this.renderer;
    r.setRenderTarget(target);
    if (target) target.texture.generateMipmaps = false;
    r.clear();
    r.render(this.maskScene, camera);
    this.lagoon.look(camera); this.lagoon.fishOn = !target;
    r.render(this.lagoon.scene, camera);
    r.clearDepth();
    r.render(this.sealScene, camera);
    const wet = this.spill.active;
    if (target && !wet) target.texture.generateMipmaps = true;
    r.render(this.world, camera);
    if (target) target.texture.generateMipmaps = true;
    const b = this.lastPose; this.spill.render(r, camera, !target, b.x, b.y);
  }

  /** Lets go of everything on the GPU. The scene itself stays usable: three uploads it again when it is next drawn. */
  private free(): void {
    this.lagoon.dispose(); this.frame.dispose(); this.folders.dispose(); this.spill.dispose(); this.desktop.dispose(); this.roots.dispose(); this.greenery.dispose(); this.wildlife.dispose();
    this.grain.dispose();
    this.reflection?.dispose();
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.abort.abort();
    this.sizes.disconnect();
    this.drag.dispose();
    this.sound.dispose();
    gsap.globalTimeline.clear();
    this.controls.dispose();
    this.free();
    this.renderer.dispose();
  }
}

function readMuted(): boolean {
  try { return localStorage.getItem(MUTE_KEY) !== '0'; } catch { return true; }
}

function readVolume(): number {
  try { const s = localStorage.getItem(VOLUME_KEY), v = Number(s); return s !== null && v >= 0 && v <= 1 ? v : 0.8; } catch { return 0.8; }
}
