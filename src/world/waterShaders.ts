import { LIP } from './spillShaders';

/** Shallow-water solver. Finite volumes on the sheared grid of core/tank.ts, in SI units. */
const HEAD = /* glsl */ `
precision highp float; precision highp int; precision highp sampler2D;
uniform ivec2 uN; uniform vec4 uGrid; // xi0, xi1, a, shear
#define uShear uGrid.w
float depthOf(float v){ return uGrid.z*(exp(v) - 1.); }
vec2 place(vec2 st){ float D = depthOf(st.y); return vec2(mix(uGrid.x, uGrid.y, st.x) + uShear*D, D); } // x, D
`;
export const QUAD_VERT = /* glsl */ `
in vec3 position; void main(){ gl_Position = vec4(position.xy, 0., 1.); }`;

/** Lays the sea bed into the grid and works out where the sea is open and where swell is born. */
export const BED_FRAG = (common: string) => HEAD + common + /* glsl */ `
uniform float uWaveDepth; uniform int uPart;
out vec4 o;
void main(){
  vec2 st = gl_FragCoord.xy/vec2(uN), p = place(st);
  vec4 g = vec4(0.);
  for(int j=0;j<3;j++) for(int i=0;i<3;i++){ vec2 q = place((floor(gl_FragCoord.xy) + (vec2(i,j)+.5)/3.)/vec2(uN)); g += ground(vec2(q.x, -q.y)); }
  g /= 9.;
  float b = min(g.r, 2.5);
  if(b < 0.) b = -uWaveDepth*tanh(-b/uWaveDepth);
  if(uPart == 0){ o = vec4(max(0., -b), 0., 0., b); return; }
  float open = smoothstep(8.6, 12.5, p.y);
  float born = exp(-pow((g.b + 2.7)/.62, 2.))*smoothstep(-.12, -.35, b)*(1. - smoothstep(8., 11., p.y));
  float ph = noised(vec2(p.x, -p.y)*.30 + 11.).x*1.5 - p.y*.16;
  o = vec4(open*open*3.5, born, ph, (1. - smoothstep(5., 11., p.y))*(1. + .50*noised(vec2(p.x*.55, p.y*.95) + 3.).x + .22*noised(vec2(p.x, p.y)*2.1 + 8.).x));
  // sponge, wavemaker, its phase, and how much of the frame's push is felt: uneven, so no wave front is ruler-straight
}`;

export const STEP_FRAG = HEAD + LIP + /* glsl */ `
uniform sampler2D uS, uS0, uAux;    // h, h*u, h*w, bed   (w points away from the viewer)
uniform float uDt, uG, uTime, uSwell, uDamp, uOpen, uMaxSpeed, uSea, uSpare, uDrink;
uniform vec2 uPush; uniform int uStage;
out vec4 o;
const float DRY = 2e-4;
vec2 wallN;
/** h, u, w, bed. Past a wall it returns the mirror image, which is what makes waves rebound. */
vec4 at(ivec2 c){
  bvec2 lo = lessThan(c, ivec2(0)), hi = greaterThanEqual(c, uN);
  ivec2 m = ivec2(lo.x ? -1-c.x : hi.x ? 2*uN.x-1-c.x : c.x, lo.y ? -1-c.y : hi.y ? 2*uN.y-1-c.y : c.y);
  vec4 s = texelFetch(uS, m, 0);
  float h = s.x; vec2 v = h < DRY ? vec2(0.) : s.yz*2.*h/(h*h + max(h*h, 6.4e-5));
  if(lo.x || hi.x) v -= 2.*dot(v, wallN)*wallN;
  if(lo.y || hi.y) v.y = -v.y;
  return vec4(h, v, s.w);
}
vec4 lim(vec4 a, vec4 b){ // minmod with a little compression
  vec4 c = .5*(a+b), m = min(min(1.35*abs(a), 1.35*abs(b)), abs(c));
  return mix(vec4(0.), sign(c)*m, vec4(greaterThan(a*b, vec4(0.))));
}
/** Half-slopes of h, u, w and the surface. */
vec4 slope(vec4 a, vec4 c, vec4 b){
  if(c.x < DRY) return vec4(0.);
  vec4 A = vec4(a.xyz, a.x+a.w), C = vec4(c.xyz, c.x+c.w), B = vec4(b.xyz, b.x+b.w);
  return .5*lim(C-A, B-C);
}
/** Flow across one face with outward normal n, as felt by the cell on side L (sideL) or side R. */
vec3 face(vec4 L, vec4 dL, vec4 R, vec4 dR, vec2 n, bool sideL){
  float hl = L.x + dL.x, hr = R.x - dR.x, el = L.x + L.w + dL.w, er = R.x + R.w - dR.w;
  float zl = el - hl, zr = er - hr, z = max(zl, zr), a = max(0., el - z), b = max(0., er - z);
  vec2 vl = L.yz + dL.yz, vr = R.yz - dR.yz, t = vec2(-n.y, n.x);
  float ul = dot(vl, n), ur = dot(vr, n), cl = sqrt(uG*a), cr = sqrt(uG*b);
  float s0 = min(min(ul - cl, ur - cr), 0.), s1 = max(max(ul + cl, ur + cr), 0.);
  vec3 F = vec3(0.);
  if(s1 - s0 > 1e-6){
    vec3 Ul = a*vec3(1., ul, dot(vl,t)), Ur = b*vec3(1., ur, dot(vr,t));
    vec3 Fl = Ul*ul + vec3(0., .5*uG*a*a, 0.), Fr = Ur*ur + vec3(0., .5*uG*b*b, 0.);
    F = (s1*Fl - s0*Fr + s0*s1*(Ur - Ul))/(s1 - s0);
    F.z = F.x > 0. ? F.x*dot(vl,t) : F.x*dot(vr,t);
  }
  // Pressure of the sloping bed. Cancels exactly in still water, so a calm sea stays perfectly calm.
  float s = sideL ? .5*uG*(a*a - hl*hl + (hl + L.x)*(L.w - zl)) : .5*uG*(b*b - hr*hr + (hr + R.x)*(R.w - zr));
  F.y -= s;
  return vec3(F.x, F.y*n + F.z*t);
}
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  float len = sqrt(1. + uShear*uShear); wallN = vec2(1., -uShear)/len;
  float dx = (uGrid.y - uGrid.x)/float(uN.x), dz = depthOf(float(c.y+1)/float(uN.y)) - depthOf(float(c.y)/float(uN.y));
  vec4 C = at(c), W = at(c-ivec2(1,0)), E = at(c+ivec2(1,0)), S = at(c-ivec2(0,1)), N = at(c+ivec2(0,1));
  vec4 U = texelFetch(uS, c, 0);
  // Dry land with dry neighbours has nothing to do.
  vec3 dU = vec3(0.);
  if(max(max(max(C.x, W.x), max(E.x, S.x)), N.x) > 0.){
    vec4 WW = at(c-ivec2(2,0)), EE = at(c+ivec2(2,0)), SS = at(c-ivec2(0,2)), NN = at(c+ivec2(0,2));
    vec4 cx = slope(W, C, E), cz = slope(S, C, N);
    dU -= (face(C, cx, E, slope(C, E, EE), wallN, true) - face(W, slope(WW, W, C), C, cx, wallN, false))*len/dx;
    dU -= (face(C, cz, N, slope(C, N, NN), vec2(0.,1.), true) - face(S, slope(SS, S, C), C, cz, vec2(0.,1.), false))/dz;
  }
  vec4 aux = texelFetch(uAux, c, 0);
  dU.yz += C.x*uPush*aux.w;
  float eta = C.x + C.w;
  if(c.y == 0 && uGive.z > 0. && C.x > .004){                      // the broken corner: this much runs out over the lip, and takes its motion with it
    float D = .5*dz, q = outlet(mix(uGrid.x, uGrid.y, (float(c.x) + .5)/float(uN.x)) + uShear*D, eta, C.x, uSpare);
    dU -= q/dz*vec3(1., C.yz);
  }
  if(C.x > .04){
    dU.x -= uOpen*(aux.x + .05)*(eta - uSea);                               // the open sea takes up and gives back water
    dU.yz -= uOpen*aux.x*C.x*C.yz;
    float t = uTime*1.72 + aux.z;                                  // sets of swell: three close periods beating together
    dU.x += uSwell*aux.y*(sin(t) + .55*sin(t*.713 + 1.3) + .35*sin(t*1.41 + aux.z*2.));
  }
  vec3 q = U.xyz + uDt*dU;
  if(uStage == 1) q = .5*(texelFetch(uS0, c, 0).xyz + q);
  q.x = max(q.x, 0.);
  if(uStage == 1){
    float h = q.x; vec2 v = h < DRY ? vec2(0.) : q.yz/h;
    float sp = length(v);
    v /= 1. + uDt*(uDamp + .010*sp/max(h, .004));                  // drag against the bed, strongest where it is thin
    sp = length(v); v *= min(1., uMaxSpeed/max(sp, 1e-4));
    if(h < .006) h = max(0., h - uDt*.0018*uOpen);                 // a film this thin soaks into the sand
    h = max(0., h - uDt*uDrink*smoothstep(-.02, .01, U.w - uSea)); // a reset takes back what the big wave left up the beach
    q = vec3(h, v*h);
  }
  o = vec4(q, U.w);
}`;

/** Surface height, carried a little way under the dry sand so the shoreline comes from the sharp bed map, not this grid. */
export const LEVEL_FRAG = HEAD + /* glsl */ `
uniform sampler2D uS; out vec4 o;
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec4 C = texelFetch(uS, c, 0);
  float near = 0., wn = 0., wide = 0., ww = 0.;
  for(int j=-3;j<=3;j++) for(int i=-3;i<=3;i++){
    ivec2 q = c + ivec2(i,j); q = ivec2(q.x < 0 ? -1-q.x : q.x >= uN.x ? 2*uN.x-1-q.x : q.x, q.y < 0 ? -1-q.y : min(q.y, uN.y-1));
    vec4 s = texelFetch(uS, q, 0);
    float wet = smoothstep(.0012, .006, s.x), d2 = float(i*i + j*j), e = s.x + s.w;
    float k = exp(-d2*.55)*wet; near += k*e; wn += k;
    k = exp(-d2*.16)*wet; wide += k*e; ww += k;
  }
  float wet = smoothstep(.0012, .006, C.x);
  float e = ww > .02 ? mix(min(wide/ww, C.w + .001), wn > .001 ? near/wn : C.w, wet) : min(C.w - .03, .10); // never carried up the side of a dry rock
  o = vec4(e, ww > .02 ? 1. : 0., C.x, 1.);
}`;

/** x = height, yz = slope along x and z, w = curvature, which is what focuses sunlight on the bed. */
export const SURF_FRAG = HEAD + /* glsl */ `
uniform sampler2D uE; out vec4 o;
vec2 e(ivec2 q){ q = ivec2(q.x < 0 ? -1-q.x : q.x >= uN.x ? 2*uN.x-1-q.x : q.x, q.y < 0 ? -1-q.y : min(q.y, uN.y-1)); return texelFetch(uE, q, 0).xy; }
void main(){
  ivec2 c = ivec2(gl_FragCoord.xy);
  vec2 C = e(c);
  float n[9]; int k = 0;
  for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 v = e(c+ivec2(i,j)); n[k++] = v.y > .5 ? v.x : C.x; }
  float dx = (uGrid.y - uGrid.x)/float(uN.x), dz = depthOf(float(c.y+1)/float(uN.y)) - depthOf(float(c.y)/float(uN.y));
  float gx = ((n[2]-n[0]) + 2.*(n[5]-n[3]) + (n[8]-n[6]))/(8.*dx), gd = ((n[6]-n[0]) + 2.*(n[7]-n[1]) + (n[8]-n[2]))/(8.*dz);
  float xx = (n[3]+n[5]-2.*n[4])/(dx*dx), dd = (n[1]+n[7]-2.*n[4])/(dz*dz), xd = (n[8]+n[0]-n[2]-n[6])/(4.*dx*dz);
  float curve = (1.+uShear*uShear)*xx - 2.*uShear*xd + dd;
  o = vec4(C.x, gx, -(gd - uShear*gx), clamp(curve, -30., 30.)*C.y);
}`;

/** Foam and wet sand live on after the wave that made them. x = foam, y = wetness, zw = flow along x and z. */
export const FOAM_FRAG = HEAD + /* glsl */ `
uniform sampler2D uS, uSurf, uOld; uniform vec2 uSize; uniform float uDt, uFresh; out vec4 o;
vec3 state(vec2 st){ // h, u, w: bilinear by hand, 32-bit textures need not support filtering
  vec2 g = st*vec2(uN) - .5; ivec2 i = ivec2(floor(g)); vec2 f = g - floor(g); vec3 s = vec3(0.);
  for(int k=0;k<4;k++){ ivec2 d = ivec2(k&1, k>>1); vec4 t = texelFetch(uS, clamp(i+d, ivec2(0), uN-1), 0);
    s += vec3(t.x, t.x > 5e-4 ? t.yz/t.x : vec2(0.))*(d.x==1?f.x:1.-f.x)*(d.y==1?f.y:1.-f.y); }
  return s;
}
/** Catmull-Rom in five taps, held between its neighbours: foam keeps its edges as it travels. */
float carry(vec2 st){
  vec2 p = st*uSize, c = floor(p - .5) + .5, f = p - c;
  vec2 w0 = f*(-.5+f*(1.-.5*f)), w1 = 1.+f*f*(-2.5+1.5*f), w2 = f*(.5+f*(2.-1.5*f)), w3 = f*f*(-.5+.5*f), w12 = w1+w2;
  vec2 a = (c-1.)/uSize, b = (c+w2/w12)/uSize, d = (c+2.)/uSize;
  float m = texture(uOld, b).x, l = texture(uOld, vec2(a.x,b.y)).x, r = texture(uOld, vec2(d.x,b.y)).x, u = texture(uOld, vec2(b.x,a.y)).x, v = texture(uOld, vec2(b.x,d.y)).x;
  float s = m*w12.x*w12.y + l*w0.x*w12.y + r*w3.x*w12.y + u*w12.x*w0.y + v*w12.x*w3.y, w = w12.x*w12.y + (w0.x+w3.x)*w12.y + w12.x*(w0.y+w3.y);
  return clamp(s/w, min(min(l,r),min(min(u,v),m)), max(max(l,r),max(max(u,v),m)));
}
void main(){
  vec2 st = gl_FragCoord.xy/uSize, px = 1./vec2(uN);
  vec3 s = state(st);
  float dDdv = uGrid.z*exp(st.y), wide = uGrid.y - uGrid.x;
  vec2 rate = vec2((s.y - uShear*s.z)/wide, s.z/dDdv);             // velocity in grid terms
  float foam = uFresh > .5 ? 0. : carry(st - rate*uDt);
  float wet = uFresh > .5 ? 0. : textureLod(uOld, st, 0.).y;
  vec3 a = state(st-vec2(px.x,0.)), b = state(st+vec2(px.x,0.)), c = state(st-vec2(0.,px.y)), d = state(st+vec2(0.,px.y));
  float div = ((b.y-a.y) - uShear*(b.z-a.z))/(2.*wide*px.x) + (d.z-c.z)/(2.*dDdv*px.y);
  vec4 f = texture(uSurf, st);
  float speed = length(s.yz), steep = length(f.yz), in_ = smoothstep(.002, .010, s.x);
  // White water: where flow piles into itself on a steep face, and at the racing tip of the wash.
  float brk = smoothstep(.8, 3.2, -div)*smoothstep(.09, .30, steep);
  float tip = smoothstep(.45, 1.5, speed)*(1.-smoothstep(.015, .09, s.x));
  foam += uDt*in_*(brk*14. + tip*1.5)*(1.15 - foam);
  foam *= exp(-uDt*mix(1.15, .42, smoothstep(.75, .15, foam)))*mix(exp(-uDt*2.2), 1., in_); // dense foam thins fast, the last lace lingers
  wet = max(wet*exp(-uDt/16.), smoothstep(.0008, .004, s.x));
  o = vec4(clamp(foam, 0., 1.2), wet, s.y, -s.z);
}`;
