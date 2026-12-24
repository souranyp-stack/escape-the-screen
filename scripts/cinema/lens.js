// A film camera for the real page. It frees the page's fixed camera, and builds every film frame from many renders spread over
// the lens opening and the shutter time, so focus and motion blur are what a lens would give and not a filter. Served by Vite.
import * as THREE from 'three';
import { write } from './words.js';

const vert = 'varying vec2 v; void main(){ v = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const quadOf = (frag, uniforms, extra = {}) => { const m = new THREE.ShaderMaterial({ vertexShader: vert, fragmentShader: `varying vec2 v;\n${frag}`, uniforms, depthTest: false, depthWrite: false, toneMapped: false, ...extra }), s = new THREE.Scene(); const q = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), m); q.frustumCulled = false; s.add(q); return { s, u: uniforms }; };

export class Lens {
  constructor(app) {
    this.a = app; const r = this.r = app.renderer, c = r.domElement; this.flat = new THREE.OrthographicCamera(); this.W = c.width; this.H = c.height;
    this.shot = { eye: [0, 2.5, 8], look: [0, 2.4, 0], mm: 35, focus: 8, f: 0, roll: 0 };
    app.seaArea = () => ({ x: 0, y: 0, w: 1, h: 1 }); // the sea may be anywhere in the picture now
    const pour = app.spill.render.bind(app.spill); app.spill.render = (R, cam, screen, x, y) => pour(R, cam, screen, x, y, { left: 0, right: 1e-3, bottom: 0 }); // water bends the whole picture behind it
    app.controls.update = () => {};
    if (app.reflection) app.reflection.scissorTest = false;
    // The page only floods the part of the desk it can see. A film sees more, so the same pool gets room to end by itself.
    const l = app.layout, v = l.view, wide = v.right - v.left; app.spill.setLayout({ ...l, view: { left: v.left - 1.2, right: v.right + 1.2, top: v.top, bottom: v.bottom - 2.5 }, basin: [wide * 0.1, 0.85, wide * 0.47, 2.9] });
    this.tex = new THREE.FramebufferTexture(this.W, this.H); this.tex.minFilter = this.tex.magFilter = THREE.LinearFilter; this.tex.generateMipmaps = false;
    this.sum = new THREE.WebGLRenderTarget(this.W, this.H, { type: THREE.HalfFloatType, depthBuffer: false, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    // Bright spots are opened up again before they are averaged, so a glint out of focus stays a bright disc.
    this.add = quadOf('uniform sampler2D t; uniform float k; void main(){ vec3 c = pow(texture2D(t, v).rgb, vec3(2.2)); gl_FragColor = vec4(c/(1. - .86*max(c.r, max(c.g, c.b)))*k, 1.); }', { t: { value: this.tex }, k: { value: 1 } }, { blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneFactor, blendEquation: THREE.AddEquation });
    this.title = document.createElement('canvas'); this.title.width = this.W; this.title.height = this.H; this.titleTex = new THREE.CanvasTexture(this.title); this.titleTex.generateMipmaps = false; this.titleTex.premultiplyAlpha = true; this.titleTex.minFilter = THREE.LinearFilter;
    this.out = quadOf(`
      uniform sampler2D t, tTitle; uniform vec2 px; uniform float seed, fade, titleOn, dim, expo, warm, flash;
      float h(vec2 p){ vec3 q = fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
      float n(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h(i), h(i + vec2(1,0)), f.x), mix(h(i + vec2(0,1)), h(i + vec2(1,1)), f.x), f.y); }
      vec3 wide(float l, float s){ vec3 a = vec3(0.); for(int i = 0; i < 12; i++){ float k = float(i), q = sqrt((k + .5)/12.)*s; a += textureLod(t, v + vec2(cos(k*2.4), sin(k*2.4)*px.x/px.y)*q, l).rgb; } return a/12.; }
      void main(){
        vec3 c = texture2D(t, v).rgb, g1 = wide(4., .010), g2 = wide(6., .045);
        c += max(g1 - .75, 0.)*.05*vec3(1.,.72,.5) + g2*.022*vec3(1.,.9,.78); // halation close in, a breath of glow farther out
        c *= expo; c = c/(1. + .86*max(c.r, max(c.g, c.b)));
        float l = dot(c, vec3(.2126,.7152,.0722));
        c = mix(vec3(l), c, .93); c *= mix(vec3(.93,1.0,1.06), vec3(1.05,1.0,.93), smoothstep(.02, .55, l) + warm);
        vec2 q = (v - .5)*vec2(1., .62); c *= 1. - .62*smoothstep(.16, .62, length(q)); // the corners fall off
        c = pow(max(c, 0.), vec3(1./2.2));
        c = mix(c, c*c*(3. - 2.*c), .24);
        vec2 p = v*px; float gr = (n(p*.62 + seed*vec2(17.3, 91.7)) + n(p*.31 + seed*vec2(-53.1, 37.9))*.6 - .8);
        c += gr*.040*(1. - .65*smoothstep(.25, .9, l))*smoothstep(-.05, .10, l + .03);
        c = c*fade*dim + flash;
        vec4 w = texture2D(tTitle, v)*titleOn; c = c*(1. - w.a) + w.rgb;
        c += (h(p + seed*7.) - .5)/255.;
        gl_FragColor = vec4(c, 1.);
      }`, { t: { value: this.sum.texture }, tTitle: { value: this.titleTex }, px: { value: new THREE.Vector2(this.W, this.H) }, seed: { value: 0 }, fade: { value: 1 }, titleOn: { value: 0 }, dim: { value: 1 }, expo: { value: 1.18 }, warm: { value: 0 }, flash: { value: 0 } });
  }

  /** Puts a hand on the window. `path(t)` says where it holds it; the window, the water and the roots do the rest. */
  hold(path, sealed) {
    const a = this.a, b = a.body, step = b.step.bind(b), base = { x: b.targetX, y: b.targetY }, s = a.strain; let t = 0, tilt = 0; a.lift?.kill();
    const m0 = b.layout.bounds; b.layout = { ...b.layout, bounds: { minX: m0.minX - 1, maxX: m0.maxX + 1, minY: m0.minY - 0.2, maxY: m0.maxY + 1 } }; // the page keeps the window in view; here the camera does
    b.step = (dt) => { t += dt; const h = path(t); b.dragging = h.down; b.aim(base.x + (h.down ? h.x : 0), base.y + (h.down ? h.y : 0)); const was = b.roll; b.roll -= tilt; step(dt); b.prev.roll = was; tilt += ((h.roll ?? 0) - tilt) * (1 - Math.exp(-dt * 40)); b.roll += tilt; };
    if (sealed) s.step = () => false; // the corner holds until the shot that breaks it
    const k = 256, c = document.createElement('canvas'); c.width = c.height = k; const g = c.getContext('2d'), p = new Path2D('M0 0 L0 17.2 L4.1 13.4 L6.9 19.9 L9.9 18.6 L7.2 12.3 L12.6 12.1 Z');
    g.scale(k / 24, k / 24); g.translate(3, 2); g.lineJoin = 'round'; g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 14; g.shadowOffsetY = 7; g.strokeStyle = '#f7f2e8'; g.lineWidth = 2.5; g.stroke(p); g.shadowColor = 'transparent'; g.fillStyle = '#14181a'; g.fill(p);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; const m = new THREE.Mesh(new THREE.PlaneGeometry(1, 1).translate(0.5 - 3 / 24, -0.5 + 2 / 24, 0), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
    m.layers.set(3); a.view.camera.layers.enable(3); m.renderOrder = 50; a.world.add(m); const rail = a.layout.controls.title.y;
    this.point = () => { const h = path(t - (1 - a.clock.alpha) * a.clock.step), w = b.sample(a.clock.alpha), at = h.loose ? { x: base.x, y: base.y, roll: 0 } : w, px = 0.75 + h.cx, py = rail + 0.02 + h.cy, cr = Math.cos(at.roll), sr = Math.sin(at.roll); m.position.set(at.x + px * cr - py * sr, at.y + px * sr + py * cr, 0.34); m.scale.setScalar(h.held ? 0.36 : 0.4); };
  }

  /** Shaken this hard the sea turns white all over. Seen from close by it needs its colour back, so only thick foam stays white. */
  lace() { let n = 0; this.a.lagoon.scene.traverse((o) => { const m = o.material, k = 'clamp(foam, 0., 1.)*.93'; if (m?.fragmentShader?.includes(k)) { m.fragmentShader = m.fragmentShader.replace(k, 'smoothstep(.30, 1.25, foam)*.80'); m.needsUpdate = true; n++; } }); if (!n) throw new Error('the foam has moved'); }

  /** Points the camera, seen through one spot of the lens opening (dx, dy in metres off the axis). */
  aim(dx = 0, dy = 0) {
    const s = this.shot, v = this.a.view, c = v.camera, m = v.mirror, n = c.near = m.near = s.near ?? 0.04, eye = new THREE.Vector3(...s.eye);
    c.position.copy(eye); c.up.set(0, 1, 0); c.lookAt(new THREE.Vector3(...s.look)); c.rotateZ(s.roll ?? 0); c.updateMatrixWorld();
    c.position.add(new THREE.Vector3(dx, dy, 0).applyQuaternion(c.quaternion)); c.updateMatrixWorld();
    const hx = 18 / s.mm * n, hy = hx * this.H / this.W, sx = -dx * n / s.focus, sy = -dy * n / s.focus;
    c.projectionMatrix.makePerspective(-hx + sx, hx + sx, hy + sy, -hy + sy, n, c.far); c.projectionMatrixInverse.copy(c.projectionMatrix).invert();
    m.projectionMatrix.makePerspective(-hx - sx, hx - sx, hy + sy, -hy + sy, n, c.far); m.projectionMatrixInverse.copy(m.projectionMatrix).invert();
    m.matrix.makeScale(1, -1, 1).multiply(c.matrixWorld).multiply(new THREE.Matrix4().makeScale(-1, 1, 1)); m.matrixWorld.copy(m.matrix); m.matrixWorldInverse.copy(m.matrix).invert();
    v.reflectionMatrix(this.a.desktop.reflectionUniforms.uReflectMatrix.value);
  }

  /** One finished film frame: `n` looks through the lens while `seconds` of the scene go by. `move(k)` sets this.shot for k in 0..1. */
  frame(n, seconds, move = null) {
    const { r, a } = this, clear = r.autoClear;
    r.setRenderTarget(this.sum); r.setClearColor(0, 0); r.clear(); r.setClearColor(0x15191a, 1); r.setRenderTarget(null);
    for (let i = 0; i < n; i++) {
      if (move) move((i + 0.5) / n);
      const s = this.shot, open = s.open ?? 0, q = Math.sqrt((i + 0.5) / n) * open, w = i * 2.39996323 + this.out.u.seed.value * 6.2831853; // turned a little every frame, so the pattern of looks never shows
      const j = [((i * 0.7548776662) % 1 - 0.5) / this.W, ((i * 0.5698402910) % 1 - 0.5) / this.H];
      this.aim(Math.cos(w) * q, Math.sin(w) * q); const e = a.view.camera.projectionMatrix.elements; e[8] += j[0] * 2; e[9] += j[1] * 2; a.view.camera.projectionMatrixInverse.copy(a.view.camera.projectionMatrix).invert();
      this.point?.(); if (seconds) a.advance(seconds / n); else a.render();
      r.setRenderTarget(null); r.copyFramebufferToTexture(this.tex); this.add.u.k.value = 1 / n;
      r.autoClear = false; this.sum.texture.generateMipmaps = i === n - 1; r.setRenderTarget(this.sum); r.render(this.add.s, this.flat);
    }
    r.setRenderTarget(null); this.out.u.seed.value = (this.out.u.seed.value + 0.6180339) % 1; r.render(this.out.s, this.flat); r.autoClear = clear;
  }

  /** The lettering over the picture, `t` seconds into the shot. */
  letter(words, t) { this.soft ??= Object.assign(document.createElement('canvas'), { width: 960, height: 540 }); const on = write(this.title.getContext('2d'), this.soft, words, t); this.out.u.titleOn.value = on ? 1 : 0; if (on) this.titleTex.needsUpdate = true; }

  /** A moment with the shutter closed. */
  pass(seconds) { const a = this.a; a.clock.advance(seconds, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); a.listen(); }

  /** Runs the scene without filming it. */
  skip(seconds) { const a = this.a; for (let i = Math.round(seconds * 60); i > 0; i--) { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); a.listen(); } }
}
window.__Lens = Lens;
