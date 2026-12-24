import * as THREE from 'three';
import { COVE, WALL_Z, type Layout } from '../core/layout';
import type { Tier } from '../core/quality';
import { FISH } from './fishShader';
import type { PoolUniforms } from './spill';
import { shoalUniforms } from './wildlife';

const SLATE = 0x2e363b;
/** The usual lights, with the desk's own reading of the shadow map. */
const KEYED = THREE.ShaderChunk.lights_fragment_begin.replace(/getShadow\( directionalShadowMap\[ i \], directionalLightShadow\.shadowMapSize, directionalLightShadow\.shadowIntensity, /, 'deskLight( directionalShadowMap[ i ], directionalLightShadow.shadowMapSize, ');

/** Reads the pool's surface with a soft B-spline, so its grid never shows. */
const POOL_GLSL = /* glsl */ `
vec4 soft(sampler2D t, vec2 uv){
  vec2 p = uv*uPoolCells - .5, i = floor(p), f = p - i, a = 1. - f;
  vec2 w0 = a*a*a/6., w1 = (4. - 6.*f*f + 3.*f*f*f)/6., w3 = f*f*f/6., w2 = 1. - w0 - w1 - w3, g0 = w0 + w1, g1 = w2 + w3, h0 = (i - .5 + w1/g0)/uPoolCells, h1 = (i + 1.5 + w3/g1)/uPoolCells;
  return (texture2D(t, vec2(h0.x,h0.y))*g0.x + texture2D(t, vec2(h1.x,h0.y))*g1.x)*g0.y + (texture2D(t, vec2(h0.x,h1.y))*g0.x + texture2D(t, vec2(h1.x,h1.y))*g1.x)*g1.y;
}
float shine(vec3 n, vec3 v, vec3 l, float a){ vec3 h = normalize(l + v); float nh = max(dot(n,h),0.), a2 = a*a, d = nh*nh*(a2 - 1.) + 1.; return a2/(3.14159*d*d)/(4.*max(dot(l,h)*dot(l,h), .1)*(a + .5)); }
`;
const POOL_MAIN = /* glsl */ `
  vec2 uv = (vW.xz - uPoolDom.xy)*uPoolDom.zw;
  vec4 w = soft(tPool, uv), fx = between(tPoolFx, uv);
  float cover = clamp((w.w - .0050)/clamp(fwidth(w.w), 1e-5, .003) + .5, 0., 1.);
  if(cover <= 0.) discard;
  float depth = w.w, T = uPoolTime; vec2 q = vW.xz;
  vec3 V = normalize(cameraPosition - vW);
  // Fine chop, livelier near the fall and quiet at the rim.
  float stir = smoothstep(.0, .7, fx.z), lively = smoothstep(.004, .022, depth)*(.30 + 1.3*stir);
  vec2 chop = (texture2D(tWaves, q*.31 + vec2(.021,-.016)*T).rg - .5)*.55 + (texture2D(tWaves, mat2(.8,.6,-.6,.8)*q*.83 + vec2(-.05,.038)*T).rg - .5)*.40;
  vec2 sl = clamp(w.yz*1.35, -1.2, 1.2) + chop*lively*.26;
  vec3 n = normalize(vec3(-sl.x, 1., -sl.y));
  // The desk below, wetted, its key light gathered into a moving net.
  float lit = clamp(dot(reflectedLight.directDiffuse, vec3(.33))/max(dot(diffuseColor.rgb, vec3(.33))*.38, 1e-4), 0., 1.6);
  // One broad net carries the shape and a second, drifting the other way, makes it breathe. Red and blue bend
  // by slightly different amounts, which is what gives real caustics their coloured fringes.
  vec2 sway = (texture2D(tWaves, q*.17 + vec2(.013,-.01)*T, 2.5).rg - .5)*.05, ss = clamp(w.yz, -1., 1.)*.11;
  vec2 cq = q*.215 + ss + sway + vec2(.012,.008)*T, cr = mat2(.8,.6,-.6,.8)*q*.31 + ss - sway + vec2(-.012,.014)*T; const vec2 split = vec2(.0009,.0006);
  vec3 ca = vec3(texture2D(tCaustics, cq - split).r, texture2D(tCaustics, cq).g, texture2D(tCaustics, cq + split).b), cb = texture2D(tCaustics, cr).rgb;
  vec3 net = ca*(.22 + 1.35*cb) + .16*cb*cb;
  float deep = smoothstep(.006, .030, depth);
  float fallNear = exp(-length((q - vec2(uWin.x + uWinHalf.x*.62, .35))*vec2(.62, 1.))*.85);
  // Daylight from the lagoon comes down through the opening and is strongest on the desk in front of it.
  float day = exp(-dot((q - vec2(uWin.x + uWinHalf.x*.30, 1.25))*vec2(.36, .62), (q - vec2(uWin.x + uWinHalf.x*.30, 1.25))*vec2(.36, .62)));
  vec3 keep = exp(-vec3(11., 3.6, 3.4)*min(depth, .12)*1.7);
  float patchy = .16 + 1.25*smoothstep(.30, .72, texture2D(tFoam, q*.071 + T*.004).b), sun = (.10 + 1.0*day + .7*fallNear)*patchy*deep*(.35 + .65*lit);
  vec3 bed = outgoingLight*.50, gold = mix(vec3(1.,.76,.42), vec3(.62,1.,.88), clamp(fallNear*1.1, 0., .75))*(net*.12 + net*net*.75)*sun;
  vec3 body = vec3(.020,.150,.158)*(1. - exp(-depth*26.))*(.30 + .60*lit)*(.05 + 1.75*fallNear + .85*day);
  // Fish below, met by the bent ray. They fade where it is too shallow to swim.
  vec3 down = refract(-V, normalize(vec3(-sl.x*.35, 1., -sl.y*.35)), .75), below = vW + down*(vW.y/max(-down.y, .2)); const vec3 sunW = vec3(.2645, .8745, .4283);
  gold *= fishShade(vec3(below.x, 0., below.z), sunW); bed *= fishShade(vec3(below.x, 0., below.z), sunW);
  vec3 col = bed*keep + gold + body;
  float ft; vec4 fish = fishAlong(vW, down, length(vec2(fwidth(vW.x), fwidth(vW.z)*.3))*.8, sunW, vec3(1.,.95,.87)*(1.7*lit + 1.5*day)*(.9 + 1.6*dot(net, vec3(.33))), vec3(.34,.42,.43), ft);
  col = mix(col, fish.rgb*exp(-vec3(11.,3.6,3.4)*ft) + body*.4, fish.a*smoothstep(.016, .030, depth)*.95);
  // The window, the fall and the folders, mirrored where they really stand.
  vec3 rn = normalize(vec3(-(clamp(w.yz, -.9, .9) + chop*lively*.10), 1.).xzy); // the finest chop only blurs a reflection
  vec3 R = reflect(-V, rn); R.y = abs(R.y)*.98 + .02;
  float fr = .02 + .98*pow(1. - max(dot(n, V), 0.), 5.);
  vec3 seen = vec3(.05,.06,.065);
  if(uReflectOn > .5){
    float t = clamp((vW.z + .02)/max(-R.z, .12), .05, 7.);
    vec4 m = uReflectMatrix*vec4(vec3(vW.x, 0., vW.z) + R*t, 1.);
    seen = min(textureLod(tReflect, m.xy/m.w, .9 + 2.*stir).rgb, vec3(3.));
  }
  col = mix(col, seen, clamp(fr*1.5, 0., 1.));
  col += vec3(1.,.95,.87)*2.5*min(shine(n, V, normalize(vec3(4.2,8.2,6.4) - vec3(0.,1.6,-.6)), .06), 30.)*.035*lit;
  // Foam: solid where the fall strikes, opening into lace as it drifts off.
  vec2 fq = q*.92 + sl*.06 + chop*.12; vec3 f1 = texture2D(tFoam, fq + .01*T, .6).rgb, f2 = texture2D(tFoam, mat2(.6,.8,-.8,.6)*fq*2.2, .8).rgb, f3 = texture2D(tFoam, mat2(.28,-.96,.96,.28)*q*.31 - .006*T, 1.).rgb;
  float a = fx.z, web = f1.r*.36 + f2.r*.20 + f1.g*.40 + f2.g*.30 + (f3.b - .5)*.55 + (f1.b - .5)*.25, foam = smoothstep(.98 - a*1.05, 1.66 - a*1.0, web + a*.10)*smoothstep(.03, .45, a);
  vec3 fc = vec3(.93,.965,.97)*(vec3(1.,.95,.87)*.80*(.52 + .48*lit)*max(dot(normalize(n + vec3((f2.g - .4)*.4, 0., .1)), vec3(.405,.637,.656)) + .25, .3) + vec3(.12,.15,.16))*mix(.62, 1.05, smoothstep(.1, .6, f2.g*.7 + f1.r*.4));
  col = mix(col, fc, foam*.94);
  // A bright bead of surface along the rim.
  col += vec3(.55,.62,.64)*(1. - smoothstep(.005, .010, depth))*.05*(.3 + .7*lit);
  outgoingLight = col; diffuseColor.a = cover;
#if 0
  { float damp = 0.;`;

/**
 * The key light as the desk receives it. The window's own shadow is worked out from where it hangs: crisp where the desk is
 * close behind it, wide and soft on the far wall, as from a large lamp. The shadow map adds everything in front of it.
 */
const SOFT_SHADOW = /* glsl */ `
uniform vec4 uKey; // towards the lamp, and one over the depth the shadow map spans
float edgeOf(float x, float h, float w){ return 1./(1. + exp(-(x + h)/w)) - 1./(1. + exp(-(x - h)/w)); }
float deskLight(sampler2DShadow map, vec2 size, float bias, float radius, vec4 c){
  vec3 p = vW - vec3(uWin.xy, 0.), n = vec3(sin(uWin.z), 0., cos(uWin.z));
  float t = -dot(p, n)/dot(uKey.xyz, n), dark = 0.; c.xyz /= c.w; c.z += bias;
  if(t > 0.){
    float m = max(t - .27, 0.); vec3 q = p + uKey.xyz*m; vec2 a = vec2(dot(q, vec3(n.z, 0., -n.x)), q.y); float r = -uWin.w; a = vec2(cos(r)*a.x - sin(r)*a.y, sin(r)*a.x + cos(r)*a.y);
    float w = .030 + .058*m; dark = edgeOf(a.x, uWinHalf.x, w)*edgeOf(a.y, uWinHalf.y, w)*smoothstep(0., .12, t);
    c.z -= (t + .06)*uKey.w; radius *= 1. + .9*t; // only what stands in front of the window, and softer the farther it falls
  }
  float lit = 1.; int taps = t > 0. ? 8 : 5; // more only where it is spread wide, none where the window already hides the lamp
  if(dark < .96 && c.x >= 0. && c.x <= 1. && c.y >= 0. && c.y <= 1. && c.z <= 1. && c.z >= 0.){
    float phi = fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715))))*6.2831853; lit = 0.;
    for(int i = 0; i < taps; i++){ float a = float(i)*2.39996323 + phi, r = sqrt((float(i) + .5)/float(taps)); lit += texture(map, vec3(c.xy + vec2(cos(a), sin(a))*r*radius/size, c.z)); }
    lit /= float(taps);
  }
  return min(lit, 1. - .93*dark);
}`;

/** The dark studio: a satin floor that receives the water, curving up into a wall. */
export class Desktop {
  readonly group = new THREE.Group();
  readonly floor: THREE.Mesh;
  readonly key: THREE.DirectionalLight;
  env: THREE.WebGLRenderTarget;
  readonly reflectionUniforms = {
    tReflect: { value: null as THREE.Texture | null },
    uReflectMatrix: { value: new THREE.Matrix4() },
    uReflectOn: { value: 0 },
    uWin: { value: new THREE.Vector4() },
    uWinHalf: { value: new THREE.Vector2(1, 1) },
    uKey: { value: new THREE.Vector4(0, 1, 0, 1) },
  };
  /** The pool lying on the desk. Filled in by Spill. */
  readonly pool: PoolUniforms = {
    tPool: { value: null }, tPoolFx: { value: null }, uPoolDom: { value: new THREE.Vector4(0, 0, 1, 1) }, uPoolCells: { value: new THREE.Vector2(1, 1) }, uPoolOn: { value: 0 }, uPoolTime: { value: 0 },
  };
  readonly poolMat: THREE.MeshStandardMaterial;
  /** The fish in it. */
  readonly shoal = shoalUniforms();
  private readonly floorMat: THREE.MeshStandardMaterial;
  private readonly wallMat: THREE.MeshStandardMaterial;
  private readonly wall: THREE.Mesh;
  private readonly shaft: THREE.SpotLight;

  constructor(renderer: THREE.WebGLRenderer, tier: Tier, grain: THREE.Texture, private readonly maps: { waves: THREE.Texture; caustics: THREE.Texture; foam: THREE.Texture }, stone = SLATE) {
    const floorGrain = grain.clone();
    floorGrain.repeat.set(3, 3); floorGrain.needsUpdate = true;
    const base = { color: stone, roughness: 0.62, metalness: 0, bumpMap: floorGrain, bumpScale: 0.18, envMapIntensity: 0.2, dithering: true };
    this.floorMat = new THREE.MeshStandardMaterial(base);
    this.wallMat = new THREE.MeshStandardMaterial(base);
    // The pool is the same desk, seen through water: same light, same shadows, plus what the water does to them.
    this.poolMat = new THREE.MeshStandardMaterial({ ...base, alphaToCoverage: true });
    this.patch(this.floorMat, 1);
    this.patch(this.wallMat, 0);
    this.patch(this.poolMat, 2);

    const foot = WALL_Z + COVE; // where the floor starts to curve
    const W = 60;
    this.floor = new THREE.Mesh(new THREE.PlaneGeometry(W, 12).rotateX(-Math.PI / 2).translate(0, 0, foot + 6), this.floorMat);

    const pts: [number, number, number, number][] = []; // y, z, ny, nz
    for (let i = 0; i <= 40; i++) {
      const a = (i / 40) * Math.PI / 2;
      pts.push([COVE - Math.cos(a) * COVE, foot - Math.sin(a) * COVE, Math.cos(a), Math.sin(a)]);
    }
    pts.push([24, WALL_Z, 0, 1]);
    const pos: number[] = [], nor: number[] = [], uv: number[] = [], idx: number[] = [];
    pts.forEach(([y, z, ny, nz], i) => {
      for (const x of [-W / 2, W / 2]) { pos.push(x, y, z); nor.push(0, ny, nz); uv.push(x / 4, (y - z) / 4); }
      if (i) { const a = (i - 1) * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); }
    });
    const wg = new THREE.BufferGeometry();
    wg.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    wg.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    wg.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    wg.setIndex(idx);
    this.wall = new THREE.Mesh(wg, this.wallMat);
    this.floor.receiveShadow = this.wall.receiveShadow = true;
    const fuv = this.floor.geometry.getAttribute('uv');
    for (let i = 0; i < fuv.count; i++) fuv.setXY(i, fuv.getX(i) * (W / 4), fuv.getY(i) * 3);
    this.group.add(this.floor, this.wall);

    // Key: warm, from upper right and in front of the window.
    this.key = new THREE.DirectionalLight(0xfff8ee, 2.5);
    this.key.position.set(4.2, 8.2, 6.4);
    this.key.target.position.set(0, 1.6, -0.6);
    this.key.castShadow = true;
    this.key.shadow.mapSize.setScalar(tier.shadowMap);
    this.key.shadow.bias = -0.8 / tier.shadowMap; // coarser maps need more room, or surfaces shade themselves
    this.key.shadow.radius = 11;
    this.key.shadow.normalBias = 0.02;
    Object.assign(this.key.shadow.camera, { left: -7, right: 7, top: 6.5, bottom: -5, near: 1, far: 20 });
    this.group.add(this.key, this.key.target);

    // A shaft of late light across the wall, echoing the sun's side of the lagoon.
    const shaft = this.shaft = new THREE.SpotLight(0xffe9d0, 58, 0, 0.36, 0.95, 1.6);
    shaft.position.set(9.5, 9.5, 2.2);
    shaft.target.position.set(2.6, 2.6, WALL_Z);
    this.group.add(shaft, shaft.target);

    this.env = this.makeEnvironment(renderer);
  }

  /** The baked lighting lives only on the GPU, so a lost context means baking it again. */
  rebake(renderer: THREE.WebGLRenderer): THREE.Texture {
    this.env.dispose();
    this.env = this.makeEnvironment(renderer);
    return this.env.texture;
  }

  /** Softbox environment for the enclosure's highlights. Rendered once into a small PMREM. */
  private makeEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0b0e0f);
    const box = (color: number, k: number, w: number, h: number, p: [number, number, number]) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide }));
      m.position.set(...p); m.lookAt(0, 0, 0); scene.add(m);
    };
    box(0xfff7ec, 9, 5, 3, [5, 6, 5]);
    box(0xdfeaf0, 2.6, 6, 5, [-7, 3, 4]);
    box(0xffffff, 1.3, 14, 2, [0, 9, 0]);
    box(0x33393b, 1, 20, 20, [0, -4, 0]);
    box(0x59676b, 1, 20, 6, [0, 1, 11]);
    const pmrem = new THREE.PMREMGenerator(renderer);
    const rt = pmrem.fromScene(scene, 0.03);
    pmrem.dispose();
    scene.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    return rt;
  }

  private patch(m: THREE.MeshStandardMaterial, kind: 0 | 1 | 2): void {
    const pool = kind === 2;
    m.onBeforeCompile = (s) => {
      Object.assign(s.uniforms, this.reflectionUniforms, this.pool, pool ? this.shoal : {}, { uIsFloor: { value: kind ? 1 : 0 }, tWaves: { value: this.maps.waves }, tCaustics: { value: this.maps.caustics }, tFoam: { value: this.maps.foam } });
      s.vertexShader = s.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vW; varying vec4 vRefl; uniform mat4 uReflectMatrix; uniform sampler2D tPool; uniform vec4 uPoolDom;')
        .replace('#include <begin_vertex>', pool ? '#include <begin_vertex>\ntransformed.y += .0015 + max(textureLod(tPool, (position.xz - uPoolDom.xy)*uPoolDom.zw, 0.).x, 0.);' : '#include <begin_vertex>')
        .replace('#include <project_vertex>', '#include <project_vertex>\nvW = (modelMatrix*vec4(transformed,1.)).xyz; vRefl = uReflectMatrix*vec4(vW,1.);');
      s.fragmentShader = s.fragmentShader
        .replace('#include <common>', `#include <common>
          varying vec3 vW; varying vec4 vRefl;
          uniform sampler2D tReflect, tPool, tPoolFx, tWaves, tCaustics, tFoam; uniform float uReflectOn, uIsFloor, uPoolOn, uPoolTime; uniform vec4 uWin, uPoolDom; uniform vec2 uWinHalf, uPoolCells;
          uniform mat4 uReflectMatrix;
          // Full-float textures cannot be filtered everywhere, so blend the four neighbours by hand.
          vec4 between(sampler2D t, vec2 uv){ vec2 p = uv*uPoolCells - .5, f = fract(p); ivec2 i = ivec2(floor(p)), m = ivec2(uPoolCells) - 1;
            return mix(mix(texelFetch(t, clamp(i, ivec2(0), m), 0), texelFetch(t, clamp(i + ivec2(1,0), ivec2(0), m), 0), f.x), mix(texelFetch(t, clamp(i + ivec2(0,1), ivec2(0), m), 0), texelFetch(t, clamp(i + ivec2(1,1), ivec2(0), m), 0), f.x), f.y); }
          ${pool ? POOL_GLSL + FISH : ''}
          float boxShade(vec2 p, vec2 b, float soft){ vec2 d = abs(p) - b; float o = length(max(d,0.)) + min(max(d.x,d.y),0.); return 1. - smoothstep(-soft, soft, o); }`)
        .replace('#include <shadowmap_pars_fragment>', `#include <shadowmap_pars_fragment>\n${SOFT_SHADOW}`)
        .replace('#include <lights_fragment_begin>', KEYED)
        .replace('#include <opaque_fragment>', `
          {
            // Ambient occlusion the shadow map cannot give: under the window, and behind it.
            float lift = max(uWin.y - uWinHalf.y, 0.);
            float under = boxShade(vW.xz - vec2(uWin.x, -.18), vec2(uWinHalf.x, .16), .30 + lift*.9) * (.62/(1.+lift*1.6)) * smoothstep(1.2, 0., vW.y);
            float behind = boxShade(vW.xy - uWin.xy, uWinHalf - .1, 1.3) * .26 * smoothstep(-.6, -2.3, vW.z);
            outgoingLight *= 1. - clamp(under + behind, 0., .85);
            // Daylight from the lagoon falling out onto the floor in front of the glass.
            if(uIsFloor > .5){
              float z = max(vW.z, 0.);
              vec2 sx = (vec2(-1.,1.)*uWinHalf.x + uWin.x - vW.x) / sqrt(z*z + uWin.y*uWin.y + .05);
              float side = (atan(sx.y) - atan(sx.x)) / 3.14159;
              float lo = max(uWin.y - uWinHalf.y, .05), hi = uWin.y + uWinHalf.y;
              float facing = .5*(z/sqrt(z*z + lo*lo) - z/sqrt(z*z + hi*hi));
              outgoingLight += diffuseColor.rgb * vec3(.62,.86,.90) * side * facing * 1.5;
            }
            ${pool ? POOL_MAIN : `
            float damp = 0.;
            if(uIsFloor*uPoolOn > .5){ vec2 q = (vW.xz - uPoolDom.xy)*uPoolDom.zw; if(all(greaterThan(q, vec2(0.))) && all(lessThan(q, vec2(1.)))) damp = smoothstep(.12, .75, between(tPoolFx, q).w); outgoingLight *= 1. - .42*damp; }
            if(uReflectOn * uIsFloor > .5){`}
              vec2 uv = vRefl.xy / vRefl.w;
              float d = max(vW.z + .2, 0.);
              float spread = (.0035 + .0105*d)*(1. - .55*damp);
              vec3 acc = vec3(0.); float wsum = 0.;
              float rot = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898,78.233)))*43758.5453)*6.2831;
              for(int i=0;i<14;i++){
                float fi = float(i) + .5, r = sqrt(fi/14.), a = fi*2.39996 + rot;
                vec2 o = vec2(cos(a)*.55, sin(a)*1.5)*r*spread;
                acc += min(textureLod(tReflect, uv+o, 1. + 9.*spread*10.).rgb, vec3(3.)); wsum += 1.;
              }
              vec3 V = normalize(cameraPosition - vW);
              float fr = .045 + .955*pow(1. - max(V.y,0.), 5.);
              float edge = smoothstep(${(WALL_Z + COVE).toFixed(3)}, ${(WALL_Z + COVE + 0.9).toFixed(3)}, vW.z);
              outgoingLight += acc/wsum * fr * edge * (1.15 + .5*damp);
            }
            ${pool ? '#endif' : ''}
          }
          #include <opaque_fragment>`);
    };
    m.customProgramCacheKey = () => (pool ? 'pool' : 'desk'); // floor and wall share one program
  }

  setLayout(l: Layout): void {
    this.reflectionUniforms.uWinHalf.value.set(l.win.w / 2, l.win.h / 2);
    if (l.raise) { // the lamps go up with the window, and their shadows reach down to the floor and out to its left edge
      this.key.position.set(4.2, 8.2 + l.raise, 6.4); this.key.target.position.set(0, 1.6 + l.raise, -0.6);
      Object.assign(this.key.shadow.camera, { left: Math.min(-7, l.view.left - 1), right: 7, top: 6.5, bottom: -5 - l.raise, near: 1, far: 22 + l.raise }); this.key.shadow.normalBias = 0.034; this.key.shadow.camera.updateProjectionMatrix();
      this.shaft.position.set(9.5, 9.5 + l.raise, 2.2); this.shaft.target.position.set(2.6, 2.6 + l.raise, WALL_Z);
    }
    const to = this.key.position.clone().sub(this.key.target.position).normalize(), c = this.key.shadow.camera; this.reflectionUniforms.uKey.value.set(to.x, to.y, to.z, 1 / (c.far - c.near));
  }

  setTier(t: Tier): void {
    this.key.shadow.mapSize.setScalar(t.shadowMap);
    this.key.shadow.bias = -0.8 / t.shadowMap;
    this.key.shadow.map?.dispose();
    this.key.shadow.map = null;
  }

  /** Where the window hangs and how it is turned. */
  update(x: number, y: number, yaw = 0, roll = 0): void {
    this.reflectionUniforms.uWin.value.set(x, y, yaw, roll);
  }

  dispose(): void {
    this.floor.geometry.dispose(); this.wall.geometry.dispose();
    this.floorMat.bumpMap?.dispose();
    this.floorMat.dispose(); this.wallMat.dispose(); this.poolMat.dispose();
    this.key.shadow.map?.dispose();
    this.key.dispose();
    this.env.dispose();
  }
}
