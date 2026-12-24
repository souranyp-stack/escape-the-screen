import { LIP_SLIDE, LIP_TILT } from '../core/breach';
import { GLASS_Z } from '../core/layout';
import { FRAG_HEAD, VERT_HEAD } from './lagoonShaders';

/**
 * Everything that happens to the water once it is out: over the lip, through the air, on to the desk.
 * All of it lives in one world space, in metres and seconds.
 */
const f = (v: number) => v.toFixed(4);

/** The lip, and the flow over it. A copy of core/breach.ts for the GPU; tests hold the two together. */
export const LIP = /* glsl */ `
uniform vec4 uLip;      // x0, x1, ramp, height of the whole sill
uniform vec3 uGive;     // how far the sill has dropped (at most), sill above still water, open 0..1
float give(float x){ float t = clamp((x - uLip.x)/uLip.z, 0., 1.), s = t*t*t*(t*(t*6. - 15.) + 10.); return s*(.93 + .07*sin((x - uLip.x)*3.1 + .4)); }
float weir(float head, float gap){
  if(head <= 0. || gap <= 0.) return 0.;
  float free = .52*sqrt(9.81)*pow(head, 1.5);
  return head > gap ? min(free, .62*gap*sqrt(19.62*max(head - gap*.5, 0.))) : free;
}
/** Outflow for water standing at eta (lagoon space) in a cell this deep; never more than the cell can spare. */
float outlet(float x, float eta, float h, float spare){
  if(x < uLip.x || x > uLip.y) return 0.;
  float gap = uGive.x*uGive.z*give(x);
  return min(weir(min(eta - uGive.y + gap, h), gap), h*spare);
}`;

const NOISE = /* glsl */ `
uniform sampler2D uNoise;
vec3 noised(vec2 p){
  vec2 i = floor(p), f = p - i;
  vec2 u = f*f*f*(f*(f*6.-15.)+10.), du = 30.*f*f*(f*(f-2.)+1.);
  vec4 q = texelFetch(uNoise, ivec2(i) & 255, 0);
  float a = q.x, b = q.y, c = q.z, d = q.w, k1 = b-a, k2 = c-a, k4 = a-b-c+d;
  return vec3(-1.+2.*(a + k1*u.x + k2*u.y + k4*u.x*u.y), 2.*du*vec2(k1 + k4*u.y, k2 + k4*u.x));
}
vec4 rnd4(vec2 p){ vec4 q = fract(p.xyxy*vec4(.1031,.1030,.0973,.1099)); q += dot(q, q.wzxy + 33.33); return fract((q.xxyz + q.yzzw)*q.zywx); }
`;

/** The ring of water parcels: one column per place along the lip, one row per tick. */
const RING = /* glsl */ `
uniform sampler2D uRingA, uRingB;   // A: where it left (xyz) and how much (m2/s).  B: how fast (xyz) and the level behind the glass
uniform ivec2 uRing;                // columns, rows
uniform int uHead;                  // newest row
uniform float uDt, uAge, uNow;      // seconds per row, age of the newest row used, time now
const float G = 9.81;
ivec2 cell(int c, int back){ int r = (uHead - back) % uRing.y; return ivec2(clamp(c, 0, uRing.x-1), r < 0 ? r + uRing.y : r); }
vec3 flight(vec4 a, vec4 b, float t){ return a.xyz + b.xyz*t - vec3(0., .5*G*t*t, 0.); }
float landing(vec4 a, vec4 b, float y){ return (b.y + sqrt(max(b.y*b.y + 2.*G*(a.y - y), 0.)))/G; }
`;

const HEAD = 'precision highp float; precision highp int; precision highp sampler2D;\n';

/** One row of the ring: what left the lip during this tick. */
export const EMIT_FRAG = HEAD + NOISE + LIP + /* glsl */ `
uniform sampler2D uS; uniform ivec2 uN; uniform vec4 uGrid; // the lagoon solver's state
uniform mat4 uPose; uniform vec3 uCarry; uniform float uNow, uSpare, uCols, uWaterY, uRough;
layout(location=0) out vec4 A; layout(location=1) out vec4 B;
void main(){
  float s = gl_FragCoord.x/uCols, x = mix(uLip.x, uLip.y, s);
  float g = (x - uGrid.x)/(uGrid.y - uGrid.x)*float(uN.x) - .5; int i = int(floor(g)); float w = g - floor(g);
  vec4 a = texelFetch(uS, ivec2(clamp(i, 0, uN.x-1), 0), 0), b = texelFetch(uS, ivec2(clamp(i+1, 0, uN.x-1), 0), 0);
  float ca = outlet(x, a.x+a.w, a.x, uSpare), cb = outlet(x, b.x+b.w, b.x, uSpare), q = mix(ca, cb, w);
  float eta = mix(a.x+a.w, b.x+b.w, w), side = mix(a.x > .01 ? a.y/a.x : 0., b.x > .01 ? b.y/b.x : 0., w);
  float k = uGive.z*give(x), an = ${f(LIP_TILT)}*k;
  float u = clamp(1.30*pow(9.81*max(q, 0.), 1./3.), .30, 2.6);
  // Uneven where it breaks away: slow swells of flow, and quick flutter.
  u *= 1. + uRough*(.17*noised(vec2(x*4.3, uNow*1.3)).x + .10*noised(vec2(x*13., uNow*3.1 + 7.)).x);
  vec3 p = vec3(x, uLip.w - uGive.x*k - ${f(-GLASS_Z)}*sin(an) + q/u, ${f(GLASS_Z)} + ${f(-GLASS_Z)}*cos(an) + ${f(LIP_SLIDE)}*k - .012);
  float e = 2.*s - 1.;
  vec3 v = vec3(clamp(side, -1., 1.)*.45 - .30*e*abs(e)*abs(e) + uRough*.10*noised(vec2(x*9., uNow*2.2 + 31.)).x, -sin(an)*u*.8, cos(an)*u);
  A = vec4((uPose*vec4(p, 1.)).xyz, q);
  B = vec4(mat3(uPose)*v + uCarry, min(eta, uGive.y - .004) + uWaterY);
}`;

/** Where the desk lies, for the pool's grid. */
const POOL = /* glsl */ `
uniform vec4 uDom;                  // left, back, 1/width, 1/depth
uniform vec2 uCells;
`;

/** Parcels touching down this tick: their water, their push and their weight go into the pool. */
export const LAND_VERT = HEAD + NOISE + RING + POOL + /* glsl */ `
in vec3 position; uniform float uWide, uDrops, uStep; uniform sampler2D uD0, uD1; uniform ivec2 uDSize;
out vec4 vAdd;
void main(){
  gl_PointSize = 3.; gl_Position = vec4(2., 2., 2., 1.); vAdd = vec4(0.);
  int id = gl_VertexID; vec2 at; float cellArea = 1./(uDom.z*uDom.w*uCells.x*uCells.y);
  if(uDrops < .5){
    int c = id % uRing.x, back = id / uRing.x;
    vec4 a = texelFetch(uRingA, cell(c, back), 0); if(a.w <= 1e-6) return;
    vec4 b = texelFetch(uRingB, cell(c, back), 0);
    float t = float(back)*uDt, tl = landing(a, b, .02);
    if(!(tl > t - uStep && tl <= t)) return;
    vec3 p = flight(a, b, tl); at = p.xz;
    float dh = a.w*uWide/float(uRing.x)*uDt/cellArea, vy = G*tl - b.y;
    vAdd = vec4(dh, dh*b.xz*.42, dh*vy*(.15 + 1.35*noised(vec2(a.x*7., uNow*9.)).x + .9*noised(vec2(a.x*19., uNow*17.)).x));
  } else {
    ivec2 q = ivec2(id % uDSize.x, id / uDSize.x);
    vec4 d = texelFetch(uD0, q, 0), e = texelFetch(uD1, q, 0);
    float kind = floor(e.w), size = fract(e.w), t = uNow - d.w, tl = landing(d, e, .02);
    if(kind > 1.5 || size <= 0. || !(tl > t - uStep && tl <= t)) return;
    at = flight(d, e, tl).xz; vAdd = vec4(0., 0., 0., size*size*size*110.); gl_PointSize = 3.;
  }
  vec2 uv = (at - uDom.xy)*uDom.zw; if(any(lessThan(uv, vec2(0.))) || any(greaterThan(uv, vec2(1.)))) { vAdd = vec4(0.); return; }
  gl_Position = vec4((floor(uv*uCells) + .5)/uCells*2. - 1., 0., 1.);
}`;
export const LAND_FRAG = HEAD + /* glsl */ `
in vec4 vAdd; out vec4 o;
void main(){ vec2 d = abs(floor(gl_PointCoord*3.) - 1.); o = vAdd*(.5 - .25*d.x)*(.5 - .25*d.y); }`;

/** The desk as the pool feels it: level, curving up at the wall, with a barely raised rim, and folders standing on it. */
export const FLOOR_BED = HEAD + NOISE + POOL + /* glsl */ `
uniform sampler2D uP; uniform float uKeep; uniform vec4 uBasin, uCove; uniform vec4 uFolder[3]; out vec4 o; // keep: a folder moved, so the water stays. basin: centre, radii.  cove: foot z, radius, visible front
void main(){
  vec2 p = uDom.xy + gl_FragCoord.xy/uCells/uDom.zw;
  float r = length((p - uBasin.xy)/uBasin.zw) + .10*noised(p*.9 + 3.).x + .04*noised(p*2.6).x;
  float b = .036*smoothstep(.80, 1.12, r) + .0025*noised(p*1.7 + 9.).x;
  float d = uCove.x - p.y; if(d > 0.) b += uCove.y - sqrt(max(uCove.y*uCove.y - d*d, 0.));
  for(int i=0;i<3;i++){ vec4 k = uFolder[i]; vec2 q = p - k.xy; float c = cos(k.z), s = sin(k.z); q = vec2(c*q.x - s*q.y, s*q.x + c*q.y); if(abs(q.x) < k.w && abs(q.y) < .045) b = 1.; }
  vec4 was = uKeep > .5 && b < .5 ? texelFetch(uP, ivec2(gl_FragCoord.xy), 0) : vec4(0.);
  o = vec4(was.w > .5 ? vec3(0.) : was.xyz, b);
}`;

/**
 * The pool: a thin sheet of water spreading over the desk. Shallow water again, with one addition: a film thinner
 * than surface tension allows cannot creep on to dry desk, which is what gives puddles their rounded, standing edge.
 */
export const POOL_FRAG = HEAD + NOISE + POOL + /* glsl */ `
uniform sampler2D uP, uAdd; uniform float uDt, uDrain, uPart; uniform vec4 uCove; uniform vec3 uSweep; out vec4 o; // uSweep: sideways push in m/s2, top speed, share of the fall that counts.
// uPart: how much of uAdd this step takes
const float G = 9.81, DRY = .0012;
vec4 at(ivec2 c){ vec4 s = texelFetch(uP, clamp(c, ivec2(0), ivec2(uCells)-1), 0); return vec4(s.x, s.x < DRY ? vec2(0.) : s.yz/s.x, s.w); }
float hc;
/** Flow through one face as the cell on side L (or R) feels it. */
vec3 face(vec4 L, vec4 R, vec2 n, bool sideL){
  float z = max(L.w, R.w), a = max(0., L.x + L.w - z), b = max(0., R.x + R.w - z), me = sideL ? L.x : R.x, mine = sideL ? a : b;
  float own = .5*G*(me*me - mine*mine); // the step in the desk pushes back
  if((R.x < DRY && a < hc) || (L.x < DRY && b < hc)) return vec3(0., .5*G*me*me*n);
  vec2 t = vec2(-n.y, n.x); float ul = dot(L.yz, n), ur = dot(R.yz, n), cl = sqrt(G*a), cr = sqrt(G*b);
  float s0 = min(min(ul - cl, ur - cr), 0.), s1 = max(max(ul + cl, ur + cr), 0.);
  if(s1 - s0 < 1e-6) return vec3(0., own*n);
  vec3 Ul = a*vec3(1., ul, 0.), Ur = b*vec3(1., ur, 0.);
  vec3 F = (s1*(Ul*ul + vec3(0., .5*G*a*a, 0.)) - s0*(Ur*ur + vec3(0., .5*G*b*b, 0.)) + s0*s1*(Ur - Ul))/(s1 - s0);
  F.z = F.x*(F.x > 0. ? dot(L.yz, t) : dot(R.yz, t));
  return vec3(F.x, (F.y + own)*n + F.z*t);
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); vec2 cell = 1./(uDom.zw*uCells), p = uDom.xy + gl_FragCoord.xy*cell;
  hc = .0185*(1. + .60*noised(p*1.5 + 4.).x + .14*noised(p*4.3).x);
  vec4 C = at(c), W = at(c-ivec2(1,0)), E = at(c+ivec2(1,0)), S = at(c-ivec2(0,1)), N = at(c+ivec2(0,1)), add = texelFetch(uAdd, c, 0);
  vec3 U = vec3(C.x, C.yz*C.x);
  U -= uDt/cell.x*(face(C, E, vec2(1.,0.), true) - face(W, C, vec2(1.,0.), false));
  U -= uDt/cell.y*(face(C, N, vec2(0.,1.), true) - face(S, C, vec2(0.,1.), false));
  U += add.xyz*uPart*uSweep.z;
  float h = clamp(U.x, 0., .22); vec2 v = h > 1e-5 ? U.yz/max(h, 1e-5) : vec2(0.);
  v.x += uDt*uSweep.x*step(.004, h);
  v /= 1. + uDt*(.55 + .0011/max(h*h, 1e-5));
  float sp = length(v); v *= min(1., uSweep.y/max(sp, 1e-4));
  // Off the front edge of the desk, out of shot, it runs away. On reset it drains everywhere, thin places first.
  vec2 e = min(p - uDom.xy, uDom.xy + 1./uDom.zw - p);
  h *= exp(-uDt*(4.*smoothstep(uCove.z, uCove.z + .25, p.y) + 5.*(1. - smoothstep(.0, .25, min(e.x, e.y + .3)))));
  h = max(0., h - uDt*uDrain*(.012 + h*2.2 + .010*noised(p*3.).x));
  o = vec4(h, v*h, C.w);
}`;

/** Rings and chop on the pool, foam that rides its current, and the damp it leaves. x = height, y = rate, z = foam, w = damp */
export const RIPPLE_FRAG = HEAD + NOISE + POOL + /* glsl */ `
uniform sampler2D uR, uP, uAdd; uniform float uDt, uDrain; uniform vec4 uPoke; out vec4 o; // poke: something breaks the surface at x, z; radius, strength
vec4 at(ivec2 c){ return texelFetch(uR, clamp(c, ivec2(0), ivec2(uCells)-1), 0); }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); vec2 cell = 1./(uDom.zw*uCells);
  vec4 C = at(c), P = texelFetch(uP, c, 0), add = texelFetch(uAdd, c, 0);
  float l = .5*(at(c+ivec2(1,0)).x + at(c-ivec2(1,0)).x + at(c+ivec2(0,1)).x + at(c-ivec2(0,1)).x)*4./3.
          + (at(c+ivec2(1,1)).x + at(c+ivec2(-1,1)).x + at(c+ivec2(1,-1)).x + at(c+ivec2(-1,-1)).x)/6. - C.x*10./3.;
  float in_ = smoothstep(.003, .014, P.x);
  float v = C.y + uDt*.34*l/(cell.x*cell.y);
  v -= add.w*9.;
  vec2 pk = uDom.xy + gl_FragCoord.xy*cell - uPoke.xy; float poke = uPoke.w*exp(-dot(pk, pk)/max(uPoke.z*uPoke.z, 1e-4)); v -= poke*1.4;
  v *= exp(-uDt*(.55 + 26.*(1. - in_))); v = clamp(v, -.9, .9);
  float y = (C.x + v*uDt)*exp(-uDt*(.22 + 20.*(1. - in_))); y = clamp(y, -.045, .06);
  vec2 vel = P.x > .002 ? P.yz/P.x : vec2(0.);
  vec2 q = gl_FragCoord.xy - vel*uDt/cell - .5; ivec2 i = ivec2(floor(q)); vec2 f = q - floor(q);
  float foam = mix(mix(at(i).z, at(i+ivec2(1,0)).z, f.x), mix(at(i+ivec2(0,1)).z, at(i+ivec2(1,1)).z, f.x), f.y);
  foam += min(add.x*85. + poke*.8, .8)*(1.12 - foam);
  foam *= exp(-uDt*mix(1.9, .62, smoothstep(.8, .1, foam)))*mix(exp(-uDt*7.), 1., in_)*(1. - uDt*uDrain*1.2);
  float soak = .25*(at(c+ivec2(1,0)).w + at(c-ivec2(1,0)).w + at(c+ivec2(0,1)).w + at(c-ivec2(0,1)).w); // damp creeps outwards, so its edge is soft
  float damp = max(mix(C.w, soak, .22)*exp(-uDt*(.05 + uDrain*1.75)), smoothstep(.0008, .004, P.x));
  o = vec4(y, v, clamp(foam, 0., 1.15), damp);
}`;

/** Water around eight places on the desk, for things that float or swim there: depth and current, averaged over a hand's breadth. */
export const PROBE_FRAG = HEAD + POOL + /* glsl */ `
uniform sampler2D uP; uniform vec2 uAt[8]; out vec4 o;
void main(){
  vec2 p = uAt[int(gl_FragCoord.x)]; vec3 s = vec3(0.); float n = 0.;
  for(int i=0;i<12;i++){ float a = float(i)*2.39996, r = .10 + .16*float(i)/12.; vec2 q = (p + vec2(cos(a), sin(a))*r - uDom.xy)*uDom.zw; if(any(lessThan(q, vec2(0.))) || any(greaterThan(q, vec2(1.)))) continue; vec4 t = texelFetch(uP, ivec2(q*uCells), 0); if(t.w > .5) continue; s += vec3(t.x, t.yz); n += 1.; }
  s /= max(n, 1.); o = vec4(s.x, s.x > .002 ? s.yz/s.x : vec2(0.), 1.);
}`;

/** What the renderer samples. x = surface height, yz = slope, w = depth of water (smoothed, for the edge). */
export const POOL_SURF_FRAG = HEAD + POOL + /* glsl */ `
uniform sampler2D uP, uR; out vec4 o;
vec2 g(ivec2 c){ c = clamp(c, ivec2(0), ivec2(uCells)-1); float h = texelFetch(uP, c, 0).x; return vec2(h, texelFetch(uR, c, 0).x*smoothstep(.003, .012, h)); }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); vec2 cell = 1./(uDom.zw*uCells); vec2 n[9]; int k = 0; vec2 m = vec2(0.);
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 v = g(c + ivec2(i,j)); n[k++] = v; m += v*float((2-abs(i))*(2-abs(j)))/16.; }
  float a[9]; for(int i=0;i<9;i++) a[i] = n[i].x + n[i].y;
  vec2 s = vec2((a[2]-a[0]) + 2.*(a[5]-a[3]) + (a[8]-a[6]), (a[6]-a[0]) + 2.*(a[7]-a[1]) + (a[8]-a[2]))/(8.*cell);
  o = vec4(m.x + m.y, s, m.x);
}`;

/**
 * Drops. Each slot is empty, or holds one drop from birth to landing; the number of slots is the spray budget.
 * 0: thrown up where the sheet strikes. 1: shed from the sheet as it tears. 2: froth at the foot of the fall. 3: mist.
 * D0 = where and when it was born, D1 = velocity, kind + size.
 */
export const DROP_FRAG = HEAD + NOISE + RING + /* glsl */ `
uniform sampler2D uD0, uD1; uniform ivec2 uDSize; uniform float uTick, uSpray, uStep; uniform vec4 uShare, uBurst, uBurstV; // burst: a splash at xyz using this share of the free drops; its push and spread
layout(location=0) out vec4 A; layout(location=1) out vec4 B;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy); A = texelFetch(uD0, c, 0); B = texelFetch(uD1, c, 0);
  float size = fract(B.w), kind = floor(B.w), age = uNow - A.w;
  float life = kind < 1.5 ? landing(A, B, .015) : kind < 2.5 ? .42 + size*1.4 : 1.1;
  if(size > 0. && age < life) return;
  A = vec4(0.); B = vec4(0.);
  vec4 r = rnd4(gl_FragCoord.xy + fract(uTick*.0137)*vec2(911., 577.)), s = rnd4(gl_FragCoord.yx*1.7 + fract(uTick*.0191)*vec2(733., 389.) + 17.);
  float slot = (float(c.y*uDSize.x + c.x) + .5)/float(uDSize.x*uDSize.y);
  kind = slot < uShare.x ? 0. : slot < uShare.y ? 1. : slot < uShare.z ? 2. : 3.;
  if(uBurst.w > 0. && slot < uShare.y && s.w < uBurst.w){
    float an = r.w*6.2832, q = sqrt(s.z), k = .30 + .75*s.y*s.y; // a crown: the fastest go highest
    A = vec4(uBurst.xyz + vec3(cos(an), 0., sin(an))*q*.035, uNow - s.x*uStep); B = vec4(uBurstV.x*k + cos(an)*q*uBurstV.w, uBurstV.y*k*(1.15 - .4*q), uBurstV.z*k + sin(an)*q*uBurstV.w*.8, .0032 + .0115*pow(r.z, 3.2)); return;
  }
  if(s.w > (kind < .5 ? .055 : kind < 1.5 ? .05 : kind < 2.5 ? .09 : .02)*uSpray*uStep*120.) return;  // staggered, so no two share a beat
  int col = int(r.x*float(uRing.x)); float back = .30;
  vec4 a, b; for(int i=0;i<3;i++){ a = texelFetch(uRingA, cell(col, int(back/uDt)), 0); b = texelFetch(uRingB, cell(col, int(back/uDt)), 0); if(a.w <= 1e-5) return; back = landing(a, b, .02); if(int(back/uDt) >= uRing.y - 2) return; }
  if(a.w < .06*r.y*r.y) return;                                                              // little water, few drops
  float hit = min(G*back - b.y, 6.6), small = pow(r.z, 3.2), ang = r.w*6.2832;
  float born = uNow - s.x*uStep;
  if(kind < .5){
    vec3 p = flight(a, b, back); float up = hit*(.12 + .58*pow(s.y, 2.2)), out_ = hit*(.05 + .24*s.z);
    A = vec4(p.x, .03, p.z, born); B = vec4(b.x*.35 + cos(ang)*out_, up, b.z*.30 + sin(ang)*out_*.8 + .10, .0045 + .0165*small);
  } else if(kind < 1.5){
    float t = back*(.25 + .65*s.y); int row = int(t/uDt); vec4 a2 = texelFetch(uRingA, cell(col, row), 0), b2 = texelFetch(uRingB, cell(col, row), 0); if(a2.w <= 1e-5) return;
    vec3 v = b2.xyz - vec3(0., G*t, 0.); A = vec4(flight(a2, b2, t) + vec3(0., 0., .012), born);
    B = vec4(v + vec3((s.z - .5)*.34, (r.y - .5)*.3, (r.w - .25)*.30), 1. + .005 + .015*small);
  } else {
    vec3 p = flight(a, b, back); float up = kind < 2.5 ? hit*(.07 + .38*s.y*s.y) : .16 + .2*s.y;
    A = vec4(p.x + (s.z - .5)*.05, .015, p.z + (r.y - .35)*.09, born);
    B = vec4(b.x*.3 + cos(ang)*.22, up, b.z*.25 + sin(ang)*.18 + .06, kind + (kind < 2.5 ? .05 + .12*r.z*r.z : .16 + .22*r.z));
  }
}`;

/* ---------------------------------------------------------------------------------------------- drawing */

const LIGHT = /* glsl */ `
const vec3 KEY = vec3(.4053, .6369, .6562);               // the studio's key light, see desktop.ts
const vec3 KEYC = vec3(1., .945, .87)*2.5/3.14159;
const vec3 ROOM = vec3(.105,.125,.135);
/** What water sees when it mirrors the studio: softboxes, a pale ceiling, darkness. */
vec3 studio(vec3 r){
  float k = max(dot(r, normalize(vec3(5.,6.,5.))), 0.), f = max(dot(r, normalize(vec3(-7.,3.,4.))), 0.);
  return vec3(1.,.96,.90)*(7.*smoothstep(.90, .975, k) + .5*pow(k, 6.)) + vec3(.80,.92,1.)*(1.7*smoothstep(.86, .95, f) + .16*pow(f, 4.)) + vec3(.55)*smoothstep(.86, 1., r.y) + ROOM*.35;
}
vec3 fromScreen(vec3 c){ return mix(c/12.92, pow((c + .055)/1.055, vec3(2.4)), step(.04045, c)); }
`;

/** The falling sheet. Rows 0..TONGUE run from the glass over the lip; the rest are parcels in free fall. */
export const SHEET_VERT = VERT_HEAD + NOISE + RING + LIP + POOL + /* glsl */ `
uniform mat4 viewMatrix, uPose; uniform sampler2D uPool; uniform float uTongue, uWide, uLayer; uniform vec3 uLoose; // uLoose: most it may flap out and sideways, and 1 to keep neighbours from crossing on a long fall
varying vec3 vP, vN, vT; varying vec4 vF; varying vec3 vK; // F: along the lip, time of leaving, thickness, fall 0..1.  K: age, flow, tongue
vec4 A(int c, int b){ return texelFetch(uRingA, cell(c, b), 0); } vec4 B(int c, int b){ return texelFetch(uRingB, cell(c, b), 0); }
float ahead(){ return 1. + uLayer*.24; }
/** A point of the sheet, before it meets the pool. */
vec3 point(int c, float row, out float t, out vec4 a, out vec4 b){
  float s = (float(clamp(c, 0, uRing.x-1)) + .5)/float(uRing.x), x = mix(uLip.x, uLip.y, s);
  if(row <= uTongue){
    // Tied to the window as drawn, not as last simulated.
    a = A(c, 0); b = B(c, 0); t = 0.;
    float k = uGive.z*give(x), an = ${f(LIP_TILT)}*k, u = clamp(1.30*pow(9.81*max(a.w, 0.), 1./3.), .30, 2.6), r = row/uTongue;
    vec3 end = vec3(x, uLip.w - uGive.x*k - ${f(-GLASS_Z)}*sin(an) + a.w/u, ${f(GLASS_Z)} + ${f(-GLASS_Z)}*cos(an) + ${f(LIP_SLIDE)}*k - .012);
    float top = max(b.w, end.y), y = mix(top, end.y, r*r*(1.6 - .6*r)); // the surface dips as it gathers speed
    y = max(y, mix(uLip.w - uGive.x*k + .05*k*sin(an), end.y - a.w/u, r) + .007*smoothstep(0., .002, a.w));
    return (uPose*vec4(x, y + uLayer*.004*r, mix(${f(GLASS_Z)} - .006, end.z, r), 1.)).xyz;
  }
  int back = int(row - uTongue - 1.);
  a = A(c, back); b = B(c, back); t = float(back)*uDt + uAge;
  if(a.w <= 1e-6){ a = vec4(A(c, max(back - 1, 0)).xyz, 0.); }
  if(uLoose.z > .5){ float v = 0., w = 0.; for(int i=-3;i<=3;i++){ int k = clamp(c + i*3, 0, uRing.x-1); float q = A(k, back).w > 1e-6 ? 1. : 0.; v += B(k, back).x*q; w += q; } if(w > 0.) b.x = v/w; }
  b.z *= ahead();
  vec3 p = flight(a, b, t);
  // Loose water flaps: small waves grow as it falls.
  float e = uNow - t;
  float slack = min(t*t, uLoose.x), side = min(t*t, uLoose.y);
  p.z += slack*(.55*noised(vec2(x*5.5 + uLayer*7., e*3.1)).x + .30*noised(vec2(x*17., e*6.5 + 5.)).x);
  p.x += side*.34*noised(vec2(x*8. + 40., e*4.3 + uLayer*9.)).x;
  return p;
}
void main(){
  int c = int(position.x + .5); float row = position.y, t, t1, t2; vec4 a, b, a1, b1, a2, b2;
  vec3 p = point(c, row, t, a, b);
  vec3 dc = point(c+1, row, t1, a1, b1) - point(c-1, row, t2, a2, b2), dr = point(c, row+1., t1, a1, b1) - point(c, max(row-1., 0.), t2, a2, b2);
  vec3 n = cross(dr, dc); float area = length(n)*.25;
  n = area > 1e-9 ? n/(area*4.) : vec3(0., 0., 1.); if(dot(n, vec3(0., .3, 1.)) < 0.) n = -n;
  float th = row <= uTongue ? .022 : a.w*uWide/float(uRing.x)*uDt/max(area, 1e-7);
  vec2 uv = (p.xz - uDom.xy)*uDom.zw; float floor_ = max(textureLod(uPool, uv, 0.).x, 0.) + .002;
  float tl = landing(a, b, floor_);
  if(row > uTongue && t > tl) { p = point(c, row, t1, a1, b1) - (flight(a, b, t) - flight(a, b, tl)); p.y = floor_; }
  vP = p; vN = n; vT = length(dc) > 1e-6 ? normalize(dc) : vec3(1.,0.,0.);
  vF = vec4(mix(uLip.x, uLip.y, (float(c) + .5)/float(uRing.x)), uNow - t + (row <= uTongue ? (1. - row/uTongue)*.10 : 0.), min(th, .06), row <= uTongue ? 0. : clamp(t/max(tl, .05), 0., 1.3));
  // Close to where the flow stops or starts the sheet is ragged, not cut.
  float whole = 1.; if(row > uTongue && a.w > 1e-6){ int back = int(row - uTongue - 1.); whole = clamp(min(min(A(c, back+7).w, A(c, back+3).w), min(A(c, max(back-7, 0)).w, A(c, max(back-3, 0)).w))/a.w, 0., 1.); }
  vF.z *= mix(.10, 1., whole);
  vK = vec3(t, a.w*mix(.25, 1., whole), clamp(row/uTongue, 0., 1.));
  gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
}`;
export const SHEET_FRAG = FRAG_HEAD + NOISE + LIGHT + /* glsl */ `
varying vec3 vP, vN, vT; varying vec4 vF; varying vec3 vK;
uniform vec3 uEye; uniform float uLayer, uGrabOn; uniform sampler2D uGrab, uFoam; uniform vec4 uGrabRect;
void main(){
  float s = vF.x, e = vF.y, fall = vF.w; if(vK.y < 2e-5) discard;
  // Ropes, strands and threads. They leave the lip side by side and are drawn out by the fall. Threads finer than a pixel are left out.
  float o = uLayer*23.7, px = fwidth(s), fine = 1. - smoothstep(.10, .34, px*47.);
  vec3 a = noised(vec2(s*4.7 + o, e*1.7)), b = noised(vec2(s*15. + a.x*.9 + o, e*3.3 + 9.)), c = noised(vec2(s*47. + b.x*1.1, e*6.1 + o))*fine;
  float grow = smoothstep(.0, .55, fall + vK.z*.10 - .05), amp = mix(.22, 1., grow);
  float rel = 1. + (.62*a.x + .56*b.x + .30*c.x)*amp;
  float th = vF.z*max(rel, 0.);
  float ds = vF.z*(.62*a.y*4.7 + .56*b.y*15. + .13*c.y*47.)*amp, de = (.62*a.z*1.7 + .56*b.z*3.3 + .2*c.z*6.1)*amp;
  // Where it gets too thin it tears: holes open, then strands part.
  float need = mix(.0003, .0024 + .0026*uLayer, smoothstep(.22, 1.05, fall))*(1. + uLayer*1.3), x = th/need;
  float cover = smoothstep(.55, 1.25, x);
  float ends = 1. - smoothstep(.95, 1.03, fall);
  cover *= smoothstep(2e-5, .0030, vK.y*max(1. + .8*b.x + .5*a.x, .1));
  if(cover < .01) discard;
  vec3 V = normalize(uEye - vP), N = normalize(vN), T = normalize(vT), F = cross(N, T);
  vec3 n = normalize(N - T*clamp(ds*1.5, -1.3, 1.3) - F*de*.10); if(dot(n, V) < 0.05) n = normalize(n + V*(.05 - dot(n, V)));
  float nv = max(dot(n, V), 0.), fr = .02 + .98*pow(1. - nv, 5.);
  // White water: torn edges and fast thin places, more of it the further it has fallen. It keeps to the ropes, so clear water shows between.
  float rim = 1. - smoothstep(.9, 2.2, x);
  vec3 bt = texture(uFoam, vec2(s*1.1 + o*.1, e*.42)).rgb, bt2 = texture(uFoam, vec2(s*2.9 - o*.1, e*.95)).rgb;
  float rope = .5 + .5*(.70*b.x + .35*a.x + .28*c.x), old = smoothstep(.06, 1., fall);
  float air = smoothstep(1.02 - old*.62, 1.50 - old*.55, rope + .42*bt.g + .30*bt2.g) + rim*.34*old + smoothstep(.78, 1.0, fall)*.50;
  air = clamp(air, 0., 1.)*smoothstep(-.02, .22, fall + .15*c.x);
  float path = th/max(nv, .3);
  vec3 keep = exp(-vec3(20., 4.2, 4.6)*path);
  float down = exp(-fall*1.9);
  // Lagoon water still full of daylight; it dims as it leaves the window behind.
  vec3 glow = vec3(.12,.38,.37)*(1. - exp(-path*mix(46., 40., down)))*(.62 + .34*down)*(1. + .35*b.x*amp);
  vec3 r = reflect(-V, n), mir = studio(r);
  vec3 back = vec3(.02,.028,.032);
  if(uGrabOn > .5){
    vec2 uv = (gl_FragCoord.xy - uGrabRect.xy)*uGrabRect.zw + vec2(dot(n - N, T), dot(n - N, F))*vec2(.055, .070)*mix(.45, 1., grow);
    back = fromScreen(textureLod(uGrab, clamp(uv, .002, .998), 0.).rgb);
  }
  float lit = max(dot(n, KEY)*.6 + .4, 0.);
  vec3 white = vec3(.90,.95,.96)*(KEYC*lit*.86 + ROOM*1.5 + vec3(.03,.11,.12)*down)*(.66 + .40*bt2.g + .22*rope + .10*c.x);
  vec3 spec = KEYC*3.14*pow(max(dot(n, normalize(KEY + V)), 0.), 46.)*.85;
  vec3 water = glow*(.7 + .5*lit) + mir*fr + spec;
  float w = air*.86;
  vec3 col; float al;
  if(uGrabOn > .5){ col = mix(back*keep*(1. - fr) + water, white, w); al = cover; }
  else { al = cover*mix(1. - luma3(keep)*(1. - fr), 1., w); col = mix(water, white, w)/max(mix(1. - luma3(keep)*(1. - fr), 1., w), .05); }
  al *= mix(1., .0, 1. - ends);
  outColor = vec4(present(col)*al, al);
}`.replace('void main(){', 'float luma3(vec3 c){ return dot(c, vec3(.2126,.7152,.0722)); }\nvoid main(){');

/** Drops, froth and mist: small quads facing the viewer, stretched along the way they fly. */
export const DROP_VERT = VERT_HEAD + /* glsl */ `
uniform mat4 viewMatrix;
uniform sampler2D uD0, uD1; uniform ivec2 uDSize; uniform float uNow, uFirst;
varying vec2 vQ; varying vec4 vD; varying vec3 vW; // D: kind, age 0..1, seed, stretch
void main(){
  int id = gl_InstanceID + int(uFirst); ivec2 c = ivec2(id % uDSize.x, id / uDSize.x);
  vec4 a = texelFetch(uD0, c, 0), b = texelFetch(uD1, c, 0);
  float kind = floor(b.w), size = fract(b.w), t = uNow - a.w;
  float tl = (b.y + sqrt(max(b.y*b.y + 19.62*(a.y - .015), 0.)))/9.81, life = kind < 1.5 ? tl : kind < 2.5 ? .42 + size*1.4 : 1.1;
  gl_Position = vec4(2., 2., 2., 1.); vQ = vec2(0.); vD = vec4(0.); vW = vec3(0.);
  if(size <= 0. || t < 0. || t > life) return;
  float drag = kind > 2.5 ? .8 : kind > 1.5 ? 5.2 : 9.81;
  vec3 p = a.xyz + b.xyz*t - vec3(0., .5*drag*t*t, 0.), v = b.xyz - vec3(0., drag*t, 0.);
  p.y = max(p.y, .012);
  vec4 q = viewMatrix*vec4(p, 1.); vec3 vv = mat3(viewMatrix)*v;
  float k = t/life, sz = kind < 1.5 ? size : size*(kind < 2.5 ? .55 + 1.1*sqrt(k) : .7 + 1.3*k), sp = length(vv.xy);
  vec2 dir = kind < 1.5 && sp > .05 ? vv.xy/sp : vec2(cos(a.w*91.), sin(a.w*91.));
  float len = kind < 1.5 ? sz*.5 + sp*.0062 : sz*.5;
  q.xy += dir*position.y*len*2. + vec2(-dir.y, dir.x)*position.x*sz;
  if(kind > 1.5) q.z += sz*.35;
  vQ = position.xy*2.; vD = vec4(kind, k, fract(a.w*37.7 + float(id)*.618), sz*.5/len); vW = p;
  gl_Position = projectionMatrix*q;
}`;
export const DROP_FRAG_DRAW = FRAG_HEAD + LIGHT + /* glsl */ `
varying vec2 vQ; varying vec4 vD; varying vec3 vW; uniform sampler2D uFoam;
void main(){
  float r2 = dot(vQ, vQ); if(r2 > 1.) discard;
  float k = vD.y;
  if(vD.x < 1.5){
    // A clear bead: dark below, the softbox bright near the top, a lit rim at the bottom.
    float a = smoothstep(1., .55, r2)*vD.w; a = max(a, .22*smoothstep(1., .3, r2));
    float hi = exp(-dot(vQ - vec2(.25,.35), vQ - vec2(.25,.35))*7.), low = smoothstep(.2, 1., r2)*max(-vQ.y, 0.);
    vec3 c = vec3(.10,.17,.18) + KEYC*(1.9*hi + .75*low) + ROOM;
    outColor = vec4(present(c*1.15)*a*.95, a*.80);
  } else if(vD.x < 2.5){
    // Froth: a lump of white water that breaks into beads as it rises.
    vec2 uv = vQ*.050 + vec2(vD.z*7.3, vD.z*3.1);
    vec3 t = textureLod(uFoam, uv, 2.4).rgb, t2 = textureLod(uFoam, uv*2.3 + .3, 1.8).rgb;
    float body = (1. - r2)*(1.10 - .45*k) + (t.g - .45)*1.05 + (t2.g - .45)*.45, thr = mix(.42, .98, k);
    float a = smoothstep(thr, thr + .42, body)*(1. - k*k*.7)*smoothstep(1., .80, r2);
    float up = clamp(.5 + .5*vQ.y + (t2.g - .4)*.6, 0., 1.);
    vec3 c = vec3(.93,.965,.97)*(KEYC*(.42 + .62*up) + ROOM*1.5);
    outColor = vec4(present(c)*a, a)*.80;
  } else {
    float a = (1. - r2); a *= a*.050*smoothstep(0., .2, k)*(1. - k);
    outColor = vec4(present(vec3(.75,.80,.82))*a, a);
  }
}`;
