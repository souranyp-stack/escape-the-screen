import { FISH } from './fishShader';

/**
 * Raw GLSL 3 heads. Skipping three's prefix lets the screen and the reflection share one program
 * each, which halves the shader build time; `uScreen` picks display or linear output instead.
 */
const PRECISION = 'precision highp float; precision highp int; precision highp sampler2D;\n';
export const VERT_HEAD = PRECISION + /* glsl */ `
#define varying out
uniform mat4 modelMatrix, modelViewMatrix, projectionMatrix;
uniform vec3 cameraPosition;
in vec3 position; in vec3 normal;
`;
export const FRAG_HEAD = PRECISION + /* glsl */ `
#define varying in
#define FRAG
out vec4 outColor;
uniform float uScreen;
// Khronos PBR Neutral, matching the renderer's setting for the rest of the scene.
vec3 neutral(vec3 c){
  const float s = .8 - .04, d = .15;
  float x = min(c.r, min(c.g, c.b));
  c -= x < .08 ? x - 6.25*x*x : .04;
  float p = max(c.r, max(c.g, c.b));
  if(p < s) return c;
  float k = 1. - s, np = 1. - k*k/(p + k - s);
  c *= np/p;
  return mix(c, vec3(np), 1. - 1./(d*(p - np) + 1.));
}
vec3 present(vec3 c){
  if(uScreen < .5) return c;
  c = clamp(neutral(c), 0., 1.);
  c = mix(1.055*pow(c, vec3(1./2.4)) - .055, c*12.92, vec3(lessThanEqual(c, vec3(.0031308))));
  return c + (fract(52.9829189*fract(dot(gl_FragCoord.xy, vec2(.06711056,.00583715)))) - .5)/255.;
}
`;

/**
 * Shared GLSL for everything seen through the glass. Lagoon space: y = 0 is still water, one unit is
 * about a metre, the glass is z = 0 and the scene runs away along -z.
 */
export const COMMON = /* glsl */ `
#define PI 3.14159265
precision highp sampler2DShadow;
uniform float uTime, uShift, uReflectOn, uClip, uSea; // uSea: how far the lagoon has fallen since the corner broke
uniform vec2 uPixels;
uniform vec4 uTank; // the solver's grid: left edge, 1/width, shear, 1/a. See core/tank.ts
uniform sampler2D uSurf, uFlow;
uniform vec3 uSun, uCam;
uniform vec4 uDomain;
uniform sampler2D uTerrain, uNoise, uWaves, uCaustics, uFoam, uSky, uRock, uRockN, uSand, uSandN, uDunes, uReflect;
uniform sampler2DShadow uShadow;
uniform mat4 uShadowNear, uShadowFar;
uniform int uSteps;

const vec3 SUN = vec3(1.0, 0.875, 0.655) * 4.75;
const vec3 AMB = vec3(0.56, 0.68, 0.84) * 0.92;       // open sky
const vec3 BOUNCE = vec3(0.62, 0.50, 0.33) * 0.62;     // light coming back up off the sand
const vec3 HAZE = vec3(0.62, 0.78, 0.90);
// Per metre. Red goes first, which is what turns shallow water turquoise.
const vec3 ABSORB = vec3(0.78, 0.135, 0.112);
const vec3 DEEP = vec3(0.006, 0.225, 0.262);

float hash(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031,.1030,.0973)); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float luma(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }

// Value noise with analytic derivatives: x = value in [-1,1], yz = gradient.
vec3 noised(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
  vec4 q = texelFetch(uNoise, ivec2(i) & 255, 0); // all four lattice corners; see createNoiseLattice()
  float a = q.x, b = q.y, c = q.z, d = q.w;
  float k1 = b-a, k2 = c-a, k4 = a-b-c+d;
  return vec3(-1.+2.*(a + k1*u.x + k2*u.y + k4*u.x*u.y), 2.*du*vec2(k1 + k4*u.y, k2 + k4*u.x));
}

/** Top-down map: r = height of sand or rock, g = rock, b = metres inland (negative = out to sea). */
vec4 ground(vec2 xz){
  vec2 q = vec2(xz.x - uShift, xz.y);
  vec2 uv = (q - uDomain.xy) / uDomain.zw;
  vec4 g = textureLod(uTerrain, uv, 0.);
  vec2 o = max(max(-uv, uv - 1.), 0.) * uDomain.zw; // past the map the bed just falls away
  g.r -= (o.x + o.y) * .5; g.b -= o.x + o.y;
  g.g *= step(o.x + o.y, 0.);
  return g;
}
float bed(vec2 xz){ return ground(xz).r; }
vec3 bedNormal(vec2 p){
  const float e = .035;
  return normalize(vec3(bed(p-vec2(e,0))-bed(p+vec2(e,0)), 2.*e, bed(p-vec2(0,e))-bed(p+vec2(0,e))));
}

/** The wash: each wave runs up the beach, stops, and drains back. Uneven along the shore. */
float swash(vec2 p){
  float ph = uTime*.62 + noised(p*.33).x*1.9 + p.x*.22;
  float w = sin(ph + .45*sin(ph));
  return .040*w + .012*sin(uTime*1.37 + p.x*1.7 + p.y*1.2);
}
/** Where p falls in the solver's grid (xy) and how far the solver speaks for it (z). */
vec3 tank(vec2 p){
  float D = max(-p.y, 0.), u = (p.x - uTank.z*D - uTank.x)*uTank.y;
  return vec3(u, log(1. + D*uTank.w), (1. - smoothstep(8.6, 11.8, D))*smoothstep(-.01, .02, u));
}
float swell(vec2 p){ return .020*sin(p.x*.9 + p.y*1.35 + uTime*1.05) + .013*sin(p.x*-1.7 + p.y*2.1 + uTime*1.5); }
/** Open sea and the far cove, beyond the solver's reach. */
float outerY(vec2 p, float inland){
  return uSea + swell(p)*exp(p.y*.015)*smoothstep(0., -2.5, p.y) + swash(p)*smoothstep(-3.2, -.2, inland)*smoothstep(.1, -1.2, p.y);
}
/** Height of the sea. The solver near the window, a gentle swell beyond it, blended over three metres. */
float surfaceY(vec2 p){
  vec3 t = tank(p); float g = ground(p).b;
  float inner = t.z > 0. ? textureLod(uSurf, t.xy, 0.).r + swell(p)*.6*smoothstep(-1.2, -2.6, g)*smoothstep(0., -2.5, p.y) : 0.;
  return t.z < 1. ? mix(outerY(p, g), inner, t.z) : inner;
}
/** xy = slope, z = curvature of the solver's waves. */
vec3 surfaceSlope(vec2 p, float g){
  vec3 t = tank(p), s = vec3(0.); vec2 o = vec2(0.);
  if(t.z > 0.){
    s = textureLod(uSurf, t.xy, 0.).yzw;
    if(t.x > 1.){ vec2 n = normalize(vec2(1., uTank.z)); s.xy -= 2.*dot(s.xy, n)*n; } // past the frame the water is its mirror image
    float k = .6*smoothstep(-1.2, -2.6, g)*smoothstep(0., -2.5, p.y);
    s.xy += k*(.020*vec2(.9, 1.35)*cos(p.x*.9 + p.y*1.35 + uTime*1.05) + .013*vec2(-1.7, 2.1)*cos(p.x*-1.7 + p.y*2.1 + uTime*1.5));
  }
  if(t.z < 1.){
    const float e = .05;
    o = vec2(outerY(p+vec2(e,0.), g) - outerY(p-vec2(e,0.), g), outerY(p+vec2(0.,e), g) - outerY(p-vec2(0.,e), g))/(2.*e);
  }
  return vec3(mix(o, s.xy, t.z), s.z*t.z);
}
/** x = foam, y = how wet the sand is, zw = flow. */
vec4 flow(vec2 p){ vec3 t = tank(p); return textureLod(uFlow, t.xy, 0.)*t.z; }

#ifdef FRAG
/** Photographed sky, compressed so the window sees a wide sweep of it. */
vec3 sky(vec3 d, float lod){
  vec2 uv = vec2(.33 + atan(d.x, -d.z)*.66, .022 + max(d.y, 0.)*2.4);
  vec3 c = textureLod(uSky, vec2(uv.x, min(uv.y, .97)), lod).rgb;
  // The source sky leans violet over dry land: turn it to sea air.
  float cl = smoothstep(.42, .80, c.r/max(c.b, .01)); // cloud
  c = mix(c*vec3(.72,1.02,1.03), c*vec3(1.10,1.07,1.0)*1.12, cl);
  c = mix(HAZE*1.02, c, smoothstep(-.004, .075, d.y));
  return c * 1.12;
}

float shadowTap(vec3 q){ return texture(uShadow, q); }
/** 1 in sun, 0 in shade. Two maps share one atlas: the beach, and the distant arch. */
float shadowAt(vec3 p, vec3 n, float soft){
  bool far = p.z < -34.;
  float bias = far ? .22 : .022;
  vec4 h = (far ? uShadowFar : uShadowNear) * vec4(p + n*bias - vec3(uShift, 0., 0.), 1.);
  vec3 q = h.xyz;
  vec2 lo = far ? vec2(.5, 0.) : vec2(0.), c = (q.xy - lo) / vec2(.5, 1.);
  if(c.x < .004 || c.x > .996 || c.y < .004 || c.y > .996 || q.z > 1.) return 1.;
  const mat2 R = mat2(.83, .56, -.56, .83);
  vec2 r = vec2(.5, 1.) * soft / 2048.;
  float s = shadowTap(vec3(q.xy + R*vec2(.62,.24)*r, q.z)) + shadowTap(vec3(q.xy + R*vec2(-.24,.62)*r, q.z))
          + shadowTap(vec3(q.xy + R*vec2(-.62,-.24)*r, q.z)) + shadowTap(vec3(q.xy + R*vec2(.24,-.62)*r, q.z));
  return s * .25;
}

vec3 ambient(vec3 n){ return mix(BOUNCE, AMB, smoothstep(-.75, .85, n.y)) + vec3(.10,.09,.07); }
/** Sea air: distance washes everything towards the horizon. */
vec3 haze(vec3 c, float dist){ return mix(c, HAZE, (1. - exp(-max(dist-12., 0.)*.0016))*.80); }

/** Ray-traced caustic net. Two copies drift apart and only their overlap stays bright. */
vec3 caustic(vec2 p, vec4 g){
  vec2 w = (textureLod(uWaves, p*.11 + uTime*.012, 2.).rg - .5)*.16;
  vec3 a = textureGrad(uCaustics, p*.21 + w + vec2(uTime*.021, uTime*.013), g.xy*.21, g.zw*.21).rgb;
  vec3 b = textureGrad(uCaustics, mat2(.8,.6,-.6,.8)*p*.18 - w + vec2(-uTime*.017, uTime*.019), mat2(.8,.6,-.6,.8)*g.xy*.18, mat2(.8,.6,-.6,.8)*g.zw*.18).rgb;
  vec3 c = min(a, b);
  return .56 + c*c*8.*1.25;
}

vec3 sandAlbedo(vec2 p){
  vec3 t = texture(uSand, p*.42).rgb, t2 = texture(uSand, p*.097 + .3).rgb;
  float l = luma(t) / .262, l2 = luma(t2) / .262;
  vec3 c = mix(vec3(.70,.585,.425), vec3(.80,.715,.575), clamp(.5 + (l2-1.)*1.3 + noised(p*.6).x*.35, 0., 1.));
  return c * mix(1., l, .62);
}
vec3 rockAlbedo(vec2 p){ vec3 t = texture(uRock, p*.32).rgb; return t*t*vec3(1.75,1.62,1.38) + t*.12; }

#ifdef FISHY
${FISH}
#endif
/* Follows a refracted ray to the sea bed and returns what it brings back. Marching the height
   field gives real refraction, of rocks as well as sand, without a second full render. */
vec3 underwater(vec3 ro, vec3 rd, float lit, vec4 grad){
  float t = .012, dt, prev = 0.; bool hit = false; vec3 p = ro;
  for(int i=0;i<uSteps;i++){
    p = ro + rd*t;
    float gap = p.y - bed(p.xz);
    if(gap < .003){ hit = true; break; }
    prev = t;
    dt = max(gap/(abs(rd.y) + .5), .02 + t*4./float(uSteps));
    t += dt;
    if(t > 14.) break;
  }
  if(!hit) t = 14.;
  if(hit){
    float a = prev, b = t;
    for(int i=0;i<4;i++){ float m = .5*(a+b); p = ro+rd*m; if(p.y < bed(p.xz)) b = m; else a = m; }
    t = b; p = ro + rd*t;
  }
  t = min(t, 14.);
  vec3 trans = exp(-ABSORB*t);
  // Light scattered back by the water itself, brighter over pale sand.
  vec3 col = mix(DEEP, vec3(.012,.27,.29), exp(-t*.36)) * (1. - exp(-vec3(.20,.27,.27)*t)) * mix(.55, 1.05, lit);
  if(hit){
    float depth = max(-p.y, 0.);
    vec4 g = ground(p.xz);
    vec3 n = bedNormal(p.xz);
    float rf = 1. - smoothstep(2.5, 7., t);
    vec2 q = p.xz + .25*vec2(noised(p.xz*1.3).x, noised(p.xz*1.1+5.).x);
    n = normalize(n + vec3(.13*cos(q.x*19. + q.y*7.), 0., .06*cos(q.x*19. + q.y*7.))*rf*smoothstep(.03,.25,depth)*(1.-g.g));
    vec3 sd = normalize(vec3(uSun.x*.7, uSun.y*1.25, uSun.z*.7)); // the sun stands higher under water
    float sun = max(dot(n, sd), 0.);
#ifdef FISHY
    sun *= fishShade(p, sd);
#endif
    vec3 cs = mix(vec3(1.), caustic(p.xz + p.y*sd.xz/sd.y, grad*(1. + t*.15)), smoothstep(.02,.14,depth)*exp(-depth*.42));
    // The solver's own waves are lenses: a crest gathers sunlight on the bed below it, a trough spreads it.
    vec3 tk = tank(p.xz + depth*sd.xz/sd.y);
    float lens = tk.z > 0. ? textureLod(uSurf, tk.xy, 0.).a*tk.z*min(depth, .7) : 0.;
    cs *= clamp(1./max(1. + .50*lens, .30), .64, 1.9);
    vec3 light = SUN*sun*cs*lit*exp(-ABSORB*depth*1.05) + ambient(n)*exp(-ABSORB*depth*.7);
    vec3 alb = mix(sandAlbedo(p.xz)*.86, rockAlbedo(p.xz)*vec3(.62,.66,.42), g.g);
    col += alb * light/PI * trans;
  }
#ifdef FISHY
  // Anything swimming between the surface and the bed.
  vec3 sf = normalize(vec3(uSun.x*.7, uSun.y*1.25, uSun.z*.7)); float ft; vec4 fish = fishAlong(ro, rd, length(grad.xy)*.6, sf, SUN*lit*.62, AMB*.8, ft);
  if(fish.a > .004 && ft < t) col = mix(col, fish.rgb*exp(-ABSORB*(ft + .25)*1.25) + mix(DEEP, vec3(.012,.27,.29), exp(-ft*.36))*(1. - exp(-vec3(.20,.27,.27)*ft)), fish.a*.92);
#endif
  return col;
}

/** Bends a normal by a tangent-space map without stored tangents. */
vec3 bend(vec3 n, vec3 p, vec2 uv, vec2 m){
  vec3 dp1 = dFdx(p), dp2 = dFdy(p); vec2 d1 = dFdx(uv), d2 = dFdy(uv);
  vec3 a = cross(dp2, n), b = cross(n, dp1);
  vec3 T = a*d1.x + b*d2.x, B = a*d1.y + b*d2.y;
  float k = inversesqrt(max(max(dot(T,T), dot(B,B)), 1e-12));
  return normalize(n + (T*m.x + B*m.y)*k);
}
float ggx(vec3 n, vec3 v, float rough){
  vec3 h = normalize(uSun + v); float nh = max(dot(n,h),0.), a = rough*rough, a2 = a*a, d = nh*nh*(a2-1.)+1.;
  float lh = max(dot(uSun,h), .05);
  return a2/(PI*d*d) / (4.*max(lh*lh, .1)*(rough + .5));
}
#endif
`;

export const TERRAIN_VERT = /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main(){
  vP = position + vec3(uShift * SHIFTED, 0., 0.); vN = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.);
}`;

export const SAND_FRAG = /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main(){
  if(uClip > .5 && vP.y < uSea) discard;
  float dist = distance(vP, uCam);
  vec3 n = normalize(vN), v = normalize(uCam - vP);
  vec2 q = vP.xz;
  float g = ground(q).b;
  float level = surfaceY(q);
  float above = vP.y - level;
  // The wash leaves a dark, packed, mirror-smooth strip that fades as it dries.
  float edge = .055*noised(q*1.1).x + .022*noised(q*3.7).x;
  float wet = 1. - smoothstep(.42, 1.05 + edge*4., g);
  wet = max(wet, smoothstep(.12, .75, flow(q).y + edge*2.)); // wherever a wave has just been
  float film = 1. - smoothstep(.0, .030, above);
  float dry = 1. - wet;

  vec2 m1 = texture(uSandN, q*.42).rg - .5, m2 = texture(uSandN, mat2(.6,.8,-.8,.6)*q*.13).rg - .5;
  vec2 wq = q + .5*vec2(noised(q*.5).x, noised(q*.45 + 4.).x);
  vec2 m3 = texture(uDunes, wq*.16).rg - .5;
  vec2 bump = m1*mix(.12, .85, dry) + m2*mix(.1, .9, dry) + m3*dry*.55 + noised(q*1.3).yz*.055*dry;
  n = normalize(n + vec3(bump.x, 0., -bump.y));

  vec3 alb = sandAlbedo(q);
  alb *= mix(vec3(1.), vec3(.56,.50,.43), wet);
  // Dry weed and shell grit left along the last high tide.
  float line = exp(-pow((g - 1.05 - .5*noised(q*.7).x)/.17, 2.));
  alb *= 1. - .5*line*smoothstep(.35, .85, noised(q*9.).x*.5+.5)*smoothstep(.2,.7,noised(q*31.).x*.5+.5);

  float sh = shadowAt(vP, n, 3.2);
  float nl = max(dot(n, uSun), 0.);
  vec3 col = alb/PI * (SUN*nl*sh + ambient(n)*mix(.78, 1., sh));
  // Wet sand mirrors the cliffs and the sky.
  vec3 wn = normalize(mix(vec3(0.,1.,0.), n, .16));
  float fr = .022 + .978*pow(1. - max(dot(wn, v), 0.), 5.);
  vec3 r = reflect(-v, wn); r.y = abs(r.y);
  vec3 refl = sky(r, 3.);
  if(uReflectOn > .5) refl = textureLod(uReflect, gl_FragCoord.xy/uPixels + wn.xz*vec2(.10,.16), 1.6).rgb;
  col = mix(col, refl, fr*wet*mix(.62, .95, film));
  col += SUN*ggx(wn, v, .16)*wet*sh*.05;
  outColor = vec4(present(haze(col, dist)), 1.);
}`;

export const SURFACE_VERT = /* glsl */ `
varying vec3 vP;
void main(){
  vec3 p = position;
  p.y = surfaceY(p.xz);
  vP = p;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.);
}`;

export const SURFACE_FRAG = /* glsl */ `
varying vec3 vP;
vec2 slope(vec2 p, float scale, vec2 drift){ return (texture(uWaves, p*scale + drift*uTime).rg - .5); }
void main(){
  vec3 v = normalize(uCam - vP);
  float dist = distance(uCam, vP);
  vec4 g = ground(vP.xz);
  float depth = vP.y - g.r;
  if(depth < -.004) discard;
  float calm = smoothstep(0., .42, depth);
  // Four drifting copies of one measured sea. Opposing directions keep it from looking like a slide.
  vec2 q = vP.xz;
  vec2 s = slope(q, .055, vec2(.0052, .0088))*.62 + slope(mat2(.8,.6,-.6,.8)*q, .137, vec2(-.011, .017))*.52
         + slope(mat2(.28,-.96,.96,.28)*q, .33, vec2(.027, -.021))*.40 + slope(q.yx, .83, vec2(-.05, .043))*.24*(1.-smoothstep(9.,30.,dist));
  float swell = mix(.34, 1., calm) * mix(1., 1.35, smoothstep(6., 40., dist));
  vec4 fl = flow(q);
  float speed = length(fl.zw), sim = tank(q).z;
  s *= .50*swell*(1. + 1.1*smoothstep(.12, 1.3, speed)); // moving water is rougher
  vec3 wave = surfaceSlope(q, g.b);
  vec2 big = wave.xy;
  vec3 n = normalize(vec3(-s.x-big.x, 1., -s.y-big.y));
  float nv = max(dot(n, v), .03);
  float fr = .02 + .98*pow(1.-nv, 5.);
  fr *= mix(.62, .80, smoothstep(6., 40., dist));      // facets that face the eye reflect less than flat water

  float lit = shadowAt(vP, vec3(0.,1.,0.), 5.);
  // Only the broad waves bend the view of the bed; fine chop would smear the light net into blots.
  vec3 rd = refract(-v, normalize(vec3(n.x*.42, n.y, n.z*.42)), 1./1.333);
  vec3 body = underwater(vP, rd, lit, vec4(dFdx(vP.xz), dFdy(vP.xz)));

  vec3 r = reflect(-v, n); r.y = abs(r.y)*.94 + .012; r = normalize(r);
  vec3 refl = sky(r, 2.);
  if(uReflectOn > .5){
    vec2 uv = gl_FragCoord.xy/uPixels + n.xz*vec2(.085, .20)*mix(1., .30, smoothstep(5., 60., dist));
    refl = textureLod(uReflect, uv, 1.2).rgb;
  }
  vec3 col = mix(body, refl, fr);
  col += SUN*min(ggx(n, v, .085), 26.)*fr*.55*lit;       // sun glints

  // ---- foam -------------------------------------------------------------------------------------
  float inland = g.b, fp = length(fwidth(q));
  vec4 dq = vec4(dFdx(q), dFdy(q))*.60;
  // Metres to the water's edge: depth over how fast the depth changes. A sheet draining off the beach is thin all over, but only its rim froths.
  vec2 jx = dFdx(q), jy = dFdy(q), jd = vec2(dFdx(depth), dFdy(depth));
  float edge = depth / max(length(vec2(jd.x*jy.y - jd.y*jx.y, jd.y*jx.x - jd.x*jy.x))/max(abs(jx.x*jy.y - jx.y*jy.x), 1e-9), .012);
  // Most of the sea has none, and is spared the work.
  if(depth < .78 || fl.x > .015 || (sim < 1. && inland > -2.8)){
  vec2 warp = (textureLod(uWaves, q*.21 + uTime*.01, 1.).rg - .5)*.22;
  vec2 fq = q*.60 + warp + big*.12;
  // The pattern rides the current: two copies slide with it and hand over to each other before they stretch.
  vec2 ride = fl.zw*.45*.60;
  float c1 = fract(uTime/.45), c2 = fract(uTime/.45 + .5), hand = abs(1. - 2.*c1);
  vec2 qa = fq - ride*(c1 - .5), qb = fq - ride*(c2 - .5);
  vec3 f1 = mix(textureGrad(uFoam, qa, dq.xy, dq.zw).rgb, textureGrad(uFoam, qb, dq.xy, dq.zw).rgb, hand), f2 = mix(textureGrad(uFoam, qa*2.3, dq.xy*2.3, dq.zw*2.3).rgb, textureGrad(uFoam, qb*2.3, dq.xy*2.3, dq.zw*2.3).rgb, hand);
  float lace = max(f1.r, f2.r*.62), froth = max(f1.g*.55 + f2.g*.7, lace);
  // Leading edge of the wash: dense froth, breaking into lace behind it.
  float wob = .5 + .5*noised(q*2.3 + uTime*.12).x;
  // Only water on the move froths. A film left lying on the sand is clear.
  float busy = max(1. - sim, clamp(.22 + fl.x*1.6 + smoothstep(.10, .55, speed), 0., 1.));
  float lead = (1. - smoothstep(.0, .004 + .011*wob, depth))*busy*mix(1., 1. - smoothstep(.05, .16 + .14*wob, edge), sim);
  float trail = (1. - smoothstep(.02, .16 + .16*f1.b, depth))*mix(.45, 1., busy);
  // Small breakers walking in over the shelf.
  float ph = inland*1.05 - uTime*.155 + noised(q*.42).x*.55;
  float saw = fract(-ph), crest = smoothstep(.0, .035, saw)*exp(-saw*(4.5 + 4.*wob));
  float brk = crest * smoothstep(-2.7, -.9, inland) * smoothstep(.05, -.5, inland) * smoothstep(-.5, .5, noised(q*.31 + 7. + uTime*.03).x + .25) * (1. - sim);
  float cover = clamp(max(lead*.80 + trail*(.42 + .26*wob) + brk*.72, .0), 0., 1.1);
  float tex = froth*.85 + .18*f1.b;
  float foam = smoothstep(.98 - cover, 1.62 - cover*.80, tex) * smoothstep(.0, .12, cover);
  foam = max(foam, lead*smoothstep(.12, 1.0, tex + .10*wob)*.90);
  // White water from the solver: solid when fresh, then holes open up and it thins to lace.
  float bub = mix(f2.g, .32, smoothstep(.02, .07, fp)), web = max(f1.r, f2.r*.74);
  float solid = smoothstep(1. - fl.x*1.08, 1.42 - fl.x*.88, web*.80 + fl.x*(.17 + .42*f1.b) + (bub - .32)*.26);
  foam = max(foam, solid*min(1., fl.x*3.));
  float pile = clamp(f1.r*.34 + f2.r*.80 + bub*.12 + f1.b*.22, 0., 1.);
  foam *= .84 + .20*smoothstep(.05, .6, pile); // even thick foam is bubbles
  // Rocks standing in the water churn it up all round.
  float rock = 0.; if(depth < .75) for(int i=0;i<4;i++){ float a = float(i)*1.571 + .6; rock = max(rock, ground(q + vec2(cos(a),sin(a))*.16).g); }
  float churn = rock*(1. - smoothstep(.05, .75, depth));
  churn *= .55 + .55*noised(q*1.6 + uTime*.21).x*.8 + .25;
  foam = max(foam, smoothstep(1.02 - churn, 1.7 - churn*.85, froth + .25*f1.b)*min(churn*2., 1.));
  foam *= 1. - smoothstep(.05, .30, fp)*.45;
  float sh = mix(.50, 1., lit);
  vec3 fc = (SUN*vec3(.60,.665,.76)*sh*max(dot(normalize(n + vec3(-(f2.g-.4)*.25, 0., .1)), uSun), .3) + ambient(n)) / PI * vec3(.96,.98,.97);
  fc *= mix(vec3(.50,.70,.76), vec3(1.12), smoothstep(.06, .58, pile)); // hollows between bubbles hold blue shade
  col = mix(col, fc, clamp(foam, 0., 1.)*.93);
  }
  // The very edge is a film too thin to see.
  col = mix(col, body, (1. - smoothstep(-.004, .006, depth))*.6);

  // Broken white water at the foot of the distant rocks comes from the same height test in their shader.
  col = haze(col, dist);
  outColor = vec4(present(col), 1.);
}`;

export const SECTION_VERT = TERRAIN_VERT;
/** Water or sand pressed against the glass. The waterline rests on the sill, so this only shows while it sloshes. */
export const SECTION_FRAG = /* glsl */ `
varying vec3 vP; varying vec3 vN;
void main(){
  float px = fwidth(vP.y);
  float wy = surfaceY(vec2(vP.x, 0.)), sy = bed(vec2(vP.x, 0.));
  float cover = clamp((max(wy, sy) - vP.y)/px + .5, 0., 1.);
  if(cover <= 0.) discard;
  vec3 v = normalize(uCam - vP);
  vec3 sand = sandAlbedo(vP.xy + 31.)*vec3(.80,.74,.66) * (SUN*.62 + AMB*.8)/PI;
  vec3 rd = refract(-v, vec3(0.,0.,1.), 1./1.333);
  vec3 water = underwater(vP, rd, 1., vec4(.004,0.,0.,.004));
  // Pressed against the glass: sunlit just under the surface, clouded with bubbles where it churned, a bright bead along the top.
  float under = max(wy - vP.y, 0.), churn = flow(vec2(vP.x, -.05)).x;
  vec2 bq = vP.xy*vec2(1.1, .8) + vec2(uTime*.03, -uTime*.10);
  vec3 bt = texture(uFoam, bq).rgb;
  water += vec3(.10,.40,.36)*SUN.g*.16*exp(-under*5.)*(.7 + .6*bt.b);
  water = mix(water, (SUN*.42 + AMB)/PI*vec3(.80,1.,.98), clamp(churn*1.3, 0., 1.)*exp(-under*4.)*smoothstep(.25, .95, bt.g*.7 + bt.r*.5 + bt.b*.35));
  water = mix(water, (SUN*.55 + AMB)/PI, exp(-pow((under - .007)/.0055, 2.))*.75);
  water *= 1. - .45*exp(-pow((under - .022)/.010, 2.));
  vec3 col = mix(water, sand, clamp((sy - vP.y)/px + .5, 0., 1.));
  outColor = vec4(present(col), cover);
}`;

export const SKY_VERT = /* glsl */ `
varying vec3 vP;
void main(){
  vP = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
}`;
export const SKY_FRAG = /* glsl */ `
varying vec3 vP;
void main(){
  vec3 d = normalize(vP - uCam);
  vec3 c = sky(d, 0.);
  // Faint shafts falling from the sun, high on the right.
  vec2 s = vec2(atan(d.x,-d.z), d.y) - vec2(.62, .52);
  float a = atan(s.x, -s.y), sh = noised(vec2(a*26., 3.)).x*.6 + noised(vec2(a*61., 9.)).x*.4;
  c += vec3(1.,.93,.78)*smoothstep(-.1,.9,sh)*smoothstep(-.02,.16,d.y)*smoothstep(-.12,.30,d.x)*.075;
  outColor = vec4(present(c), 1.);
}`;

/** Placement comes from instance matrices, so single models and whole forests share one program. */
const INSTANCED = /* glsl */ `
in mat4 instanceMatrix; in vec3 instanceColor; in vec2 uv; in vec4 aux;
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec4 vAux; varying vec3 vTint;
uniform float uWind;
void place(){
  vec4 p = instanceMatrix * vec4(position, 1.);
  p.x += uShift;
  mat3 m = mat3(instanceMatrix);
  vN = m * (normal / vec3(dot(m[0],m[0]), dot(m[1],m[1]), dot(m[2],m[2])));
  // Sea breeze: a slow lean plus a quick flutter that grows towards the leaf tips.
  float w = uWind * (aux.z < 0. ? max(position.y, 0.)*.35 : aux.z);
  if(w > 0.){
    float a = uTime*1.1 + p.x*.35 + p.z*.27;
    vec3 sway = vec3(sin(a) + .45*sin(a*2.3 + 1.), .35*sin(a*1.7 + aux.x*6.), .7*cos(a*.8 + .5));
    vec3 flut = vec3(sin(uTime*6.3 + aux.x*40. + p.y*5.), cos(uTime*7.1 + aux.x*31.), sin(uTime*5.2 + aux.x*57.));
    p.xyz += (sway*.055 + flut*.010*(.3 + aux.w)) * w;
  }
  vP = p.xyz; vUv = uv; vAux = aux; vTint = instanceColor;
}`;

export const MODEL_VERT = INSTANCED + /* glsl */ `
void main(){ place(); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;

/** Limestone and bark. uKind: x = rock detail, y = tide line, z = greenery on ledges, w = detail tiles per metre. */
export const ROCK_FRAG = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec4 vAux; varying vec3 vTint;
uniform sampler2D uMap, uNormal;
uniform vec4 uKind; uniform float uBump, uGain;
void main(){
  if(uClip > .5 && vP.y < uSea) discard;
  float dist = distance(vP, uCam);
  vec3 v = normalize(uCam - vP), n0 = normalize(vN);
  if(dot(n0, v) < -.35) n0 = -n0;
  vec2 nm = texture(uNormal, vUv).rg*2. - 1.;
  vec3 n = bend(n0, vP, vUv, nm*uBump);
  vec3 alb = texture(uMap, vUv).rgb * uGain;
  if(uKind.x < .05) alb = mix(alb, textureLod(uMap, vUv, 7.).rgb*uGain, .50)*vec3(.99,1.03,1.04); // lift stains baked into the scan

  // Fine grain from a scanned rock, laid on from the two sides that face it best.
  if(uKind.x > 0.){
    vec3 w = pow(abs(n0), vec3(4.)); w /= w.x + w.y + w.z;
    vec3 p = vP*uKind.w;
    vec3 bx = texture(uRockN, p.zy).rgb - vec3(.5,.5,0.), by = texture(uRockN, p.xz).rgb - vec3(.5,.5,0.), bz = texture(uRockN, p.xy).rgb - vec3(.5,.5,0.);
    float d = dot(vec3(bx.z, by.z, bz.z), w); d = d*d / .36;
    alb *= mix(1., clamp(d, .45, 1.6), .45*uKind.x) ;
    alb = mix(vec3(luma(alb))*vec3(1.06,1.0,.90), alb, .55); // sun-bleached limestone: the scans are browner than that
    n = normalize(n + (vec3(0., bx.y, bx.x)*w.x + vec3(by.x, 0., -by.y)*w.y + vec3(bz.x, bz.y, 0.)*w.z)*.55*uKind.x);
  }
  float nz = noised(vP.xz*.8 + vP.y*.6).x, nf = noised(vP.xy*4.1 + vP.z*3.).x;
  // Moss and creepers settle on ledges.
  float moss = uKind.z * smoothstep(.45, .92, n0.y + .30*nz + .12*nf);
  alb = mix(alb, vec3(.075,.110,.026)*(1. + .5*nf), moss);
  // Tide: ochre weed above the water, dark and wet below it.
  float ty = vP.y / uKind.y + .20*nz + .10*nf;
  float ochre = smoothstep(1.35, .55, ty)*smoothstep(-.1, .4, ty);
  alb = mix(alb, alb*vec3(1.02,.78,.40), ochre*.75);
  float wet = 1. - smoothstep(.10, .62, ty);
  alb *= mix(vec3(1.), vec3(.40,.37,.30), wet);

  float sh = shadowAt(vP, n0, 2.2);
  float nl = max(dot(n, uSun), 0.) * smoothstep(-.12, .22, dot(n0, uSun));
  // Pockets in the scan are darker: treat that as occlusion of the skylight.
  float cav = mix(1., smoothstep(.0, .34, luma(alb)) , .30) * mix(.62, 1., vAux.y);
  float nearGround = mix(1., .62, exp(-max(vP.y,0.)*2.2)*uKind.x);
  vec3 col = alb*vTint/PI * (SUN*nl*sh + ambient(n)*cav*nearGround*mix(.86,1.,sh));
  float rough = mix(.78, .28, wet);
  float fr = .03 + .97*pow(1. - max(dot(n,v),0.), 5.);
  col += SUN*ggx(n, v, rough)*sh*nl*.035*(1. + wet*2.) + sky(reflect(-v,n), 5.)*fr*wet*.35;
  // White water where the sea meets the rock.
  vec2 beside = vP.xz + n0.xz*.16; // the sea next to the rock: under it there is none
  float lap = 1. - smoothstep(.0, .055*uKind.y, abs(vP.y - surfaceY(beside)) - .05*uKind.y*nf);
  lap *= 1. - smoothstep(-.1, .5, ground(beside).b);
  col = mix(col, (SUN*.5*sh + AMB)/PI, lap*.55*step(.05, uKind.x));
  outColor = vec4(present(haze(col, dist)), 1.);
}`;

/** Leaves of every kind: thin, waxy, and lit through from behind. uLeaf: x = uses its picture's mask, y = gloss, z = flip v shading */
export const LEAF_FRAG = /* glsl */ `
varying vec3 vP; varying vec3 vN; varying vec2 vUv; varying vec4 vAux; varying vec3 vTint;
uniform sampler2D uMap, uNormal;
uniform vec4 uLeaf; uniform float uBump, uGain;
void main(){
  if(uClip > .5 && vP.y < uSea) discard;
  vec4 t = texture(uMap, vUv);
  float cover = 1.;
  if(uLeaf.x > .5){ cover = clamp((t.a - .42)/max(fwidth(t.a), .02) + .5, 0., 1.); if(cover < .02) discard; }
  float dist = distance(vP, uCam);
  vec3 v = normalize(uCam - vP), n = normalize(vN);
  if(!gl_FrontFacing) n = -n;
  if(uBump > 0.) n = bend(n, vP, vUv, (texture(uNormal, vUv).rg*2. - 1.)*uBump*(gl_FrontFacing ? 1. : -1.));
  vec3 alb = t.rgb * uGain * vTint;
  if(uLeaf.x < .5){ // drawn leaves: midrib, veins and a little age
    float rib = exp(-pow(vUv.x/.10, 2.));
    alb *= mix(vec3(1.), vec3(1.55,1.30,1.1), rib*.45) * (.90 + .10*sin(vUv.y*120. + abs(vUv.x)*14.));
    alb = mix(alb, alb*vec3(1.5,1.12,.55), smoothstep(.70, 1., vAux.w)*smoothstep(.55, 1., vAux.x)*.7);
    alb *= .78 + .44*vAux.x;
  }
  alb *= vec3(1.14, 1.07, .82); // sun-ripened: the reference leans to gold, not blue-green
  float ao = vAux.y;
  float sh = shadowAt(vP, vec3(0.), 2.2);
  float nl = dot(n, uSun);
  // Sunlight that passes through comes out yellow-green and saturated.
  float l = max(luma(alb), .001);
  vec3 through = pow(alb/l, vec3(1.25)) * l * vec3(2.5,2.15,.55);
  vec3 col = alb/PI*(SUN*max(nl,0.)*sh + ambient(n)*ao*.95) + through/PI*SUN*(max(-nl,0.) + .16)*sh*.95*mix(.6,1.,ao);
  col += through/PI*AMB*.25*ao;
  float fr = .035 + .965*pow(1. - max(dot(n,v),0.), 5.);
  vec3 r = reflect(-v, n);
  col += (mix(HAZE, AMB, .5)*fr*.42*ao*smoothstep(-.35,.4,r.y) + SUN*ggx(n, v, .34)*max(nl,0.)*sh*.085) * uLeaf.y;
  outColor = vec4(present(haze(col, dist)), cover);
}`;

/** Depth only, for the sun's shadow maps. */
export const DEPTH_VERT = INSTANCED + /* glsl */ `
void main(){ place(); gl_Position = projectionMatrix * modelViewMatrix * vec4(vP, 1.); }`;
export const DEPTH_FRAG = /* glsl */ `
varying vec2 vUv; uniform sampler2D uMap; uniform vec4 uLeaf;
void main(){ if(uLeaf.x > .5 && texture(uMap, vUv).a < .4) discard; outColor = vec4(1.); }`;

/** Looking straight down: writes the sand, then the rocks, into the map the water reads. */
export const PLAN_VERT = INSTANCED + /* glsl */ `
uniform float uIsRock; uniform sampler2D uBase;
void main(){
  place();
  if(uIsRock < .5){ vP = vec3(uDomain.x + uv.x*uDomain.z, textureLod(uBase, uv, 0.).r, uDomain.y + uv.y*uDomain.w); }
  vec2 q = (vP.xz - uDomain.xy)/uDomain.zw;
  vUv = q;
  gl_Position = vec4(q*2. - 1., clamp(.5 - vP.y*.05, -1., 1.), 1.);
}`;
export const PLAN_FRAG = /* glsl */ `
varying vec3 vP; varying vec2 vUv; uniform float uIsRock; uniform sampler2D uBase;
void main(){ vec4 b = textureLod(uBase, vUv, 0.); outColor = uIsRock > .5 ? vec4(max(vP.y, b.r), step(b.r + .01, vP.y), b.g, 1.) : vec4(b.r, 0., b.g, 1.); }`;
