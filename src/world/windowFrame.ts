import * as THREE from 'three';
import { toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { bend, computeLip, ease, seamX as seamOf, type Lip } from '../core/breach';
import { GLASS_Z, type Layout, type Rect } from '../core/layout';
import { Ink, SANS, SERIF } from './ink';
import { grainTexture, roundedRect, slab } from './shapes';

const INK = '#2b2f2e';
const IVORY = 0xf1ece1;
const GRAPHITE = 0x262d31;
/** How far the enclosure's edges are rounded over, and the corner radius of the picture. */
const ROUND = 0.046, INNER = 0.13;

export type ControlName = 'release' | 'sound' | 'reset';
interface Cap { group: THREE.Group; cap: THREE.Mesh; ink: Ink; well: THREE.Mesh; rest: number }

/**
 * The ivory enclosure. It is built as two mouldings from day one: the main frame, and a separate
 * lower-right corner held by a latch. When the latch lets go the water bends that corner open.
 */
export class WindowFrame {
  readonly group = new THREE.Group();
  readonly corner = new THREE.Group();
  readonly latch = new THREE.Group();
  readonly caps: Record<ControlName, Cap>;
  readonly apertureMask: THREE.Mesh;
  readonly apertureSeal: THREE.Mesh;
  private readonly body: THREE.MeshStandardMaterial;
  /** The same ivory with the bezel round the picture: a fine brass line, then graphite down to the glass. */
  private readonly shell: THREE.MeshStandardMaterial;
  private readonly opening = { value: new THREE.Vector4() };
  private readonly dark: THREE.MeshStandardMaterial;
  private readonly recess: THREE.MeshStandardMaterial;
  private readonly glass: THREE.ShaderMaterial;
  private readonly grain = grainTexture();
  private readonly title: Ink;
  private readonly main: THREE.Mesh;
  private readonly cornerMesh: THREE.Mesh;
  private readonly pane: THREE.Mesh;
  private readonly blocker: THREE.Mesh;
  private ribs: THREE.InstancedMesh;
  /** The extra hole that opens under the glass, in the mask and in the depth seal. */
  private readonly gaps: THREE.Mesh[];
  private lip!: Lip;
  private rest = { p: new Float32Array(), n: new Float32Array() };
  private bent = 0;
  /** The height the window hangs at when it is left alone. */
  private level = 0;
  private muted = true;
  private volume = 0.8;

  /** `words` are the ones on the rail. `bare` leaves out sound, reset and the grille. */
  constructor(words: { title: string; button: string; face?: string } = { title: 'Escape the Screen', button: 'Release' }, private readonly bare = false) {
    this.grain.repeat.set(3.2, 3.2);
    this.body = new THREE.MeshStandardMaterial({
      color: IVORY, roughness: 0.36,
      bumpMap: this.grain, bumpScale: 0.11, envMapIntensity: 0.95,
    });
    this.shell = this.body.clone(); this.shell.onBeforeCompile = (s) => this.bezel(s); this.shell.customProgramCacheKey = () => 'shell';
    this.dark = new THREE.MeshStandardMaterial({
      color: GRAPHITE, roughness: 0.34, envMapIntensity: 1.2,
      bumpMap: this.grain, bumpScale: 0.1, // same feature set as the ivory, so they share one program
    });
    this.recess = new THREE.MeshStandardMaterial({ color: 0x4a463e, roughness: 0.8, bumpMap: this.grain, bumpScale: 0.1 });

    const blank = () => new THREE.BufferGeometry();
    this.main = new THREE.Mesh(blank(), this.shell);
    this.cornerMesh = new THREE.Mesh(blank(), this.shell);
    this.corner.add(this.cornerMesh);
    this.group.add(this.main, this.corner);

    const maskMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, depthTest: false });
    maskMat.stencilWrite = true; maskMat.stencilRef = 1;
    maskMat.stencilFunc = THREE.AlwaysStencilFunc; maskMat.stencilZPass = THREE.ReplaceStencilOp;
    const sealMat = new THREE.MeshBasicMaterial({ colorWrite: false, depthFunc: THREE.AlwaysDepth });
    this.apertureMask = new THREE.Mesh(blank(), maskMat);
    this.apertureSeal = new THREE.Mesh(blank(), sealMat);
    this.gaps = [this.apertureMask, this.apertureSeal].map((m) => { const g = new THREE.Mesh(blank(), m.material); g.frustumCulled = false; g.visible = false; m.add(g); return g; });

    // Glass: shade where the bezel overhangs it, and a studio window reflected in it that slides as the window moves.
    this.glass = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uSize: { value: new THREE.Vector2(1, 1) }, uAt: { value: new THREE.Vector2() } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.); }`,
      fragmentShader: `varying vec2 vUv; uniform vec2 uSize, uAt;
        float band(float d, float a, float b, float s){ return smoothstep(a, a + s, d)*(1. - smoothstep(b, b + s, d)); }
        void main(){
          vec2 p = vUv*uSize; vec2 q = uSize - p;
          float sh = .30*exp(-q.y*7.) + .34*exp(-q.y*38.) + .13*exp(-p.x*9.) + .20*exp(-p.x*42.) + .11*exp(-q.x*9.) + .20*exp(-q.x*42.) + .16*exp(-p.y*36.);
          float d = (p.x + uAt.x*1.6 - (p.y + uAt.y*.8)*.52)/uSize.x, high = smoothstep(.05, 1., vUv.y);
          float sheen = (.060*band(d, .30, .53, .012) + .034*band(d, .555, .60, .010))*high*high;
          sheen += .10*exp(-p.y*70.)*smoothstep(0., .25, vUv.x)*smoothstep(1., .75, vUv.x); // the lower edge catches the lamp
          gl_FragColor = vec4(vec3(1.,.985,.96)*sheen, clamp(sh,0.,.72));
        }`,
      blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
    });
    this.pane = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), this.glass);
    this.pane.renderOrder = 2; this.pane.onBeforeRender = () => { this.glass.uniforms.uAt!.value.set(this.group.position.x, this.group.position.y - this.level); };
    // The lagoon is solid as far as the room is concerned: it blocks light but is never drawn.
    this.blocker = new THREE.Mesh(blank(), new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false, side: THREE.DoubleSide }));
    this.blocker.castShadow = true;
    this.group.add(this.pane, this.blocker);

    this.title = new Ink((c, w, h) => {
      const size = Math.min(21, Math.max(15.5, h * 0.54));
      c.font = `500 ${size}px ${words.face ?? SERIF}`;
      c.letterSpacing = '-0.2px';
      const fit = Math.min(1, w / (c.measureText(words.title).width + 2));
      c.font = `500 ${size * fit}px ${words.face ?? SERIF}`;
      c.textBaseline = 'alphabetic';
      c.fillStyle = INK;
      c.fillText(words.title, 0, h / 2 + size * 0.31);
    });
    this.group.add(this.title.mesh);

    // The grille is also the volume: its bars darken from the left as far as it is turned up.
    this.ribs = new THREE.InstancedMesh(blank(), new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.8, bumpMap: this.grain, bumpScale: 0.1 }), 23);
    this.paintRibs();
    this.group.add(this.ribs);

    this.caps = {
      release: this.makeCap(this.dark, 0.05, (c, w, h) => {
        const size = Math.min(15, Math.max(13, h * 0.38));
        c.font = `560 ${size}px ${SANS}`;
        c.textAlign = 'center'; c.textBaseline = 'alphabetic';
        c.fillStyle = '#f2eee4';
        c.fillText(words.button, w / 2, h / 2 + size * 0.35);
      }),
      sound: this.makeCap(this.body, 0.036, (c, w, h) => this.drawSound(c, w, h)),
      reset: this.makeCap(this.body, 0.036, drawReset),
    };

    const bar = new THREE.Mesh(slab(roundedRect(0.36, 0.062, 0.031), 0.05, 0.012), this.dark);
    bar.position.z = 0.05;
    const screw = new THREE.Mesh(new THREE.CylinderGeometry(0.017, 0.017, 0.012, 24).rotateX(Math.PI / 2), this.body);
    screw.position.z = 0.054;
    bar.position.x = 0.13;
    // Pivots on its screw, on the main frame's side of the seam: closed it bridges the seam,
    // half a turn later it lies along the main frame and the corner is free.
    const swing = new THREE.Group();
    swing.position.x = -0.075;
    swing.add(bar, screw);
    this.latch.add(swing);
    this.group.add(this.latch);

    this.group.traverse((o) => {
      if (o instanceof THREE.Mesh && !(o.material instanceof THREE.MeshBasicMaterial) && o !== this.pane) {
        o.castShadow = true; o.receiveShadow = true;
      }
    });
  }

  private makeCap(material: THREE.Material, rest: number, draw: (c: CanvasRenderingContext2D, w: number, h: number) => void): Cap {
    const group = new THREE.Group();
    const well = new THREE.Mesh(new THREE.BufferGeometry(), this.recess);
    const cap = new THREE.Mesh(new THREE.BufferGeometry(), material);
    const ink = new Ink(draw);
    ink.mesh.position.z = 0.0015;
    cap.add(ink.mesh);
    cap.position.z = rest;
    group.add(well, cap);
    this.group.add(group);
    return { group, cap, ink, well, rest };
  }

  private drawSound(c: CanvasRenderingContext2D, w: number, h: number): void {
    // Five tide marks. Flat when muted.
    const u = Math.min(w, h) / 32;
    c.strokeStyle = INK; c.lineWidth = 1.7 * u; c.lineCap = 'round';
    const k = 0.35 + 0.65 * this.volume, bars = this.muted ? [0.6, 0.6, 0.6, 0.6, 0.6] : [2.4, 5, 3.2, 6, 2.6].map((b) => b * k);
    bars.forEach((b, i) => {
      const x = w / 2 + (i - 2) * 3.5 * u;
      c.beginPath(); c.moveTo(x, h / 2 - b * u); c.lineTo(x, h / 2 + b * u); c.stroke();
    });
    if (this.muted) {
      c.beginPath(); c.moveTo(w / 2 - 6.6 * u, h / 2 + 6.6 * u); c.lineTo(w / 2 + 6.6 * u, h / 2 - 6.6 * u); c.stroke();
    }
  }

  setSound(muted: boolean, volume: number): void { this.muted = muted; this.volume = volume; this.caps.sound.ink.redraw(); this.paintRibs(); }

  private paintRibs(): void {
    const n = this.ribs.count, lit = this.muted ? 0 : Math.round(this.volume * n), on = new THREE.Color(0x1f3f44), off = new THREE.Color(0x8d8677);
    for (let i = 0; i < n; i++) this.ribs.setColorAt(i, i < lit ? on : off);
    this.ribs.instanceColor!.needsUpdate = true;
  }

  setLayout(l: Layout, dpr: number): void {
    const { w, h, radius: r, depth } = l.win;
    const o = l.opening;
    const ri = INNER; this.opening.value.set(o.x, o.y, o.w / 2, o.h / 2); this.level = l.home.y;
    const x0 = -w / 2, x1 = w / 2, y0 = -h / 2, y1 = h / 2;
    const ix0 = o.x - o.w / 2, ix1 = o.x + o.w / 2, iy0 = o.y - o.h / 2, iy1 = o.y + o.h / 2;
    const seamX = seamOf(l);
    const seamY = y0 + (l.waterY - y0) + 0.42;

    // Counter-clockwise, starting at the bottom seam and running round to the right-hand seam.
    const m = new THREE.Shape();
    m.moveTo(seamX, iy0); m.lineTo(ix0 + ri, iy0);
    m.absarc(ix0 + ri, iy0 + ri, ri, Math.PI * 1.5, Math.PI, true);
    m.lineTo(ix0, iy1 - ri); m.absarc(ix0 + ri, iy1 - ri, ri, Math.PI, Math.PI / 2, true);
    m.lineTo(ix1 - ri, iy1); m.absarc(ix1 - ri, iy1 - ri, ri, Math.PI / 2, 0, true);
    m.lineTo(ix1, seamY); m.lineTo(x1, seamY);
    m.lineTo(x1, y1 - r); m.absarc(x1 - r, y1 - r, r, 0, Math.PI / 2, false);
    m.lineTo(x0 + r, y1); m.absarc(x0 + r, y1 - r, r, Math.PI / 2, Math.PI, false);
    m.lineTo(x0, y0 + r); m.absarc(x0 + r, y0 + r, r, Math.PI, Math.PI * 1.5, false);
    m.lineTo(seamX, y0); m.closePath();

    const c = new THREE.Shape();
    // Many short lengths instead of one long edge, so it can bend.
    const run = (a: number, b: number, y: number) => { for (let i = 1; i <= 40; i++) c.lineTo(a + ((b - a) * i) / 40, y); };
    c.moveTo(seamX, y0); run(seamX, x1 - r, y0);
    c.absarc(x1 - r, y0 + r, r, -Math.PI / 2, 0, false);
    c.lineTo(x1, seamY); c.lineTo(ix1, seamY); c.lineTo(ix1, iy0 + ri);
    c.absarc(ix1 - ri, iy0 + ri, ri, 0, -Math.PI / 2, true);
    run(ix1 - ri, seamX, iy0); c.closePath();

    this.swap(this.main, this.mould(m, depth, seamX, seamY, iy0, ix1));
    this.swap(this.cornerMesh, this.mould(c, depth, seamX, seamY, iy0, ix1));

    const ap = new THREE.ShapeGeometry(roundedRect(o.w + 0.03, o.h + 0.03, ri, o.x, o.y), 16).translate(0, 0, GLASS_Z);
    this.swap(this.apertureMask, ap);
    this.swap(this.apertureSeal, ap.clone());
    this.swap(this.blocker, ap.clone().translate(0, 0, -0.1));
    this.pane.position.set(o.x, o.y, GLASS_Z + 0.004);
    this.pane.scale.set(o.w, o.h, 1);
    this.glass.uniforms.uSize!.value.set(o.w, o.h);

    const k = l.controls;
    this.title.set(k.title.w, k.title.h, l.ppu, dpr);
    this.title.mesh.position.set(k.title.x, k.title.y, 0.002);
    for (const name of ['release', 'sound', 'reset'] as const) this.placeCap(this.caps[name], k[name], l.ppu, dpr);

    this.caps.sound.group.visible = this.caps.reset.group.visible = !this.bare;
    this.ribs.visible = !!k.grip && !this.bare;
    if (k.grip) {
      const n = this.ribs.count, mat = new THREE.Matrix4();
      this.swap(this.ribs, slab(roundedRect(0.013, k.grip.h, 0.0065), 0.012, 0.003, 4));
      for (let i = 0; i < n; i++) {
        mat.makeTranslation(k.grip.x + (i / (n - 1) - 0.5) * k.grip.w, k.grip.y, 0.006);
        this.ribs.setMatrixAt(i, mat);
      }
      this.ribs.instanceMatrix.needsUpdate = true;
      this.ribs.computeBoundingSphere();
    }

    this.latch.position.set(seamX, (y0 + iy0) / 2 + 0.004, 0);

    this.lip = computeLip(l);
    const g = this.cornerMesh.geometry;
    this.rest = { p: Float32Array.from(g.getAttribute('position').array), n: Float32Array.from(g.getAttribute('normal').array) };
    for (const m of this.gaps) this.swap(m, new THREE.PlaneGeometry(1, 1, 48, 1));
    const open = this.bent; this.bent = -1; this.setOpen(open);
  }

  /** One moulding: well rounded everywhere, except where the two halves meet, which stays a hairline. */
  private mould(shape: THREE.Shape, depth: number, seamX: number, seamY: number, iy0: number, ix1: number): THREE.BufferGeometry {
    const g = slab(shape, depth, ROUND, 24, 6), p = g.getAttribute('position'), near = (v: number) => (Math.abs(v) < ROUND + 1e-4 ? v * 0.13 : v);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), y = p.getY(i);
      if (y < iy0 + ROUND + 1e-3) p.setX(i, seamX + near(x - seamX));
      if (x > ix1 - 1e-3) p.setY(i, seamY + near(y - seamY));
    }
    const out = toCreasedNormals(g, 0.5); if (out !== g) g.dispose();
    // Where each point sits when nothing is bent, so the bezel stays put as the corner opens.
    const q = out.getAttribute('position'), rest = new Float32Array(q.count * 2); for (let i = 0; i < q.count; i++) { rest[i * 2] = q.getX(i); rest[i * 2 + 1] = q.getY(i); }
    out.setAttribute('aRest', new THREE.BufferAttribute(rest, 2)); return out;
  }

  private bezel(s: THREE.WebGLProgramParametersWithUniforms): void {
    s.uniforms.uOpening = this.opening;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nattribute vec2 aRest; varying vec2 vRest;').replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = aRest;');
    s.fragmentShader = s.fragmentShader.replace('#include <common>', `#include <common>
      varying vec2 vRest; uniform vec4 uOpening; float brass, black;`)
      .replace('#include <color_fragment>', `#include <color_fragment>
        { vec2 b = abs(vRest - uOpening.xy) - uOpening.zw + ${INNER.toFixed(3)}; float d = length(max(b, 0.)) + min(max(b.x, b.y), 0.) - ${INNER.toFixed(3)}, e = max(fwidth(d), 1e-4);
          black = 1. - smoothstep(.0170 - e, .0170 + e, d); brass = (1. - black)*(1. - smoothstep(.0300 - e, .0300 + e, d));
          diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(.80,.58,.32), brass), vec3(.040,.047,.052), black); }`)
      .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\nroughnessFactor = mix(mix(roughnessFactor, .30, brass), .42, black);')
      .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\nmetalnessFactor = mix(metalnessFactor, .35, brass);');
  }

  /** Bends the corner. 0 is sealed; 1 is as far as it goes. The hole under the glass follows the metal exactly. */
  setOpen(open: number): void {
    if (open === this.bent) return;
    this.bent = open;
    const p = this.lip, { p: P, n: N } = this.rest, g = this.cornerMesh.geometry, ap = g.getAttribute('position'), an = g.getAttribute('normal'), e = 1e-3;
    const a = new THREE.Vector3(), b = new THREE.Vector3(), n = new THREE.Vector3(), t = new THREE.Vector3(), q = new THREE.Vector3();
    for (let i = 0; i < ap.count; i++) {
      const x = P[i * 3]!, y = P[i * 3 + 1]!, z = P[i * 3 + 2]!, o = bend(p, open, [x, y, z]);
      n.set(N[i * 3]!, N[i * 3 + 1]!, N[i * 3 + 2]!);
      t.set(Math.abs(n.x) < 0.6 ? 1 : 0, Math.abs(n.x) < 0.6 ? 0 : 1, 0).cross(n).normalize(); q.copy(n).cross(t);
      a.set(...bend(p, open, [x + t.x * e, y + t.y * e, z + t.z * e])).sub(n.set(...o)); b.set(...bend(p, open, [x + q.x * e, y + q.y * e, z + q.z * e])).sub(n);
      a.cross(b).normalize();
      ap.setXYZ(i, o[0], o[1], o[2]); an.setXYZ(i, a.x, a.y, a.z);
    }
    ap.needsUpdate = an.needsUpdate = true;
    for (const m of this.gaps) {
      m.visible = open > 0.001;
      const v = m.geometry.getAttribute('position'), right = p.x1 + 0.03;
      for (let i = 0; i < v.count; i++) { const s = (i % 49) / 48, x = p.x0 + (right - p.x0) * s, low = i >= 49; v.setXYZ(i, x + (low ? 0 : open * 0.03 * s), low ? p.sill - p.drop * open * ease(p, Math.min(x, p.x1)) - 0.05 * open : p.sill + 0.2, GLASS_Z); }
      v.needsUpdate = true;
    }
  }

  private placeCap(cap: Cap, r: Rect, ppu: number, dpr: number): void {
    cap.group.position.set(r.x, r.y, 0);
    const rad = r.h / 2;
    this.swap(cap.well, new THREE.ShapeGeometry(roundedRect(r.w + 0.024, r.h + 0.024, rad + 0.012), 20).translate(0, 0, 0.0012));
    this.swap(cap.cap, slab(roundedRect(r.w, r.h, rad), 0.07, 0.014, 24));
    cap.ink.set(r.w, r.h, ppu, dpr);
  }

  private swap(mesh: THREE.Mesh, g: THREE.BufferGeometry): void { mesh.geometry.dispose(); mesh.geometry = g; }

  dispose(): void {
    for (const root of [this.group, this.apertureMask, this.apertureSeal]) {
      root.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    }
    for (const m of this.gaps) m.geometry.dispose();
    this.ribs.dispose();
    this.title.dispose();
    for (const c of Object.values(this.caps)) c.ink.dispose();
    this.grain.dispose();
  }
}

/** Reset: a level line with the tide going back under it. */
function drawReset(c: CanvasRenderingContext2D, w: number, h: number): void {
  const u = Math.min(w, h) / 32;
  c.save();
  c.translate(w / 2, h / 2); c.scale(u, u);
  c.strokeStyle = INK; c.lineWidth = 1.7; c.lineCap = 'round'; c.lineJoin = 'round';
  c.beginPath(); c.arc(0, 0.4, 5.9, -Math.PI * 0.72, Math.PI * 0.86); c.stroke();
  c.beginPath(); c.moveTo(-8.0, -4.3); c.lineTo(-3.9, -4.5); c.lineTo(-3.7, -8.3); c.stroke();
  c.restore();
}
