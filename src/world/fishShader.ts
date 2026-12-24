/** Most fish one patch of water can hold. */
export const SHOAL_MAX = 6;

/**
 * Fish seen through water. The water's own shaders follow the bent ray below the surface and ask here what it meets,
 * so ripples, depth and light treat a fish exactly as they treat the bed.
 */
export const FISH = /* glsl */ `
uniform vec4 uFishA[${SHOAL_MAX}];  // x, y, z
uniform vec4 uFishB[${SHOAL_MAX}];  // length, tail beat, sway, seen
uniform vec2 uFishC[${SHOAL_MAX}];  // cos and sin of its heading
uniform vec4 uShoal;                // centre x, z and reach; how many
/** rgb = its colour under 'sun' (light arriving at the fish) and 'fill', a = cover. 'px' is a pixel's size there. */
vec4 fishAlong(vec3 o, vec3 d, float px, vec3 toSun, vec3 sun, vec3 fill, out float far){
  vec4 best = vec4(0.); far = 1e3;
  vec2 away = o.xz - uShoal.xy; if(dot(away, away) > uShoal.z*uShoal.z) return best;
  // Which fish the ray passes closest to, for its size. Only that one is worked out in full.
  int hit = -1; float near = .42;
  for(int i=0;i<int(uShoal.w);i++){ vec3 c = o - uFishA[i].xyz; float tm = -dot(c, d), L = uFishB[i].x; vec3 m = c + d*tm; float k = dot(m, m)/(L*L); if(uFishB[i].w > .01 && tm > 0. && k < near){ near = k; hit = i; } }
  if(hit < 0) return best;
  vec4 A = uFishA[hit], B = uFishB[hit]; vec2 turn = uFishC[hit]; float L = B.x, ch = turn.x, sh = turn.y; vec3 c = o - A.xyz; float tm = -dot(c, d);
  vec3 e = vec3(c.x*ch + c.z*sh, c.y, c.z*ch - c.x*sh)/L, r = vec3(d.x*ch + d.z*sh, d.y, d.z*ch - d.x*sh);
  float u = clamp(e.x + r.x*tm/L, -.55, .5), back = .5 - u;
  e.z -= B.z*(.08 + .92*back*back)*sin(u*6.5 + B.y);
  const vec3 S = vec3(.40, .112, .060); vec3 f = (e - vec3(.09,0.,0.))/S, g = r/S; float a = dot(g, g), b = dot(f, g), cl = sqrt(max(dot(f, f) - b*b/a, 0.)), w = px/(L*.09) + .04;
  float body = 1. - smoothstep(1. - w, 1. + w, cl), t = (-b - sqrt(max(b*b - a*(dot(f, f) - 1.), 0.)))/a;
  vec3 n = normalize((f + g*t)/S + 1e-5);
  // The tail, a forked blade standing on edge.
  float rz = abs(r.z) < .06 ? (r.z < 0. ? -.06 : .06) : r.z; vec2 q = (e - r*e.z/rz).xy; float back2 = -.27 - q.x, h = abs(q.y), aw = px/L + .008;
  float tail = smoothstep(0., aw, back2)*smoothstep(-aw, aw, .022 + back2*.60 - h)*smoothstep(-aw, aw, .115 + h*.75 - back2);
  float cover = max(body, tail*.75)*B.w; if(cover <= .004) return best;
  if(body < tail) n = vec3(0., .25, -sign(r.z)*.97);
  vec3 N = vec3(n.x*ch - n.z*sh, n.y, n.x*sh + n.z*ch), alb = mix(vec3(.44,.50,.50), vec3(.050,.066,.050), smoothstep(.05, .62, n.y)); alb = mix(alb, vec3(.60,.62,.58), smoothstep(-.1, -.6, n.y));
  float nl = max(dot(N, toSun), 0.), hi = pow(max(dot(N, normalize(toSun - d)), 0.), 24.); far = tm;
  return vec4(alb*(sun*nl + fill)/3.14159 + sun*hi*.16*smoothstep(.7, .1, n.y), cover);
}
/** Share of the sun a bed point still gets, past the fish above it. */
float fishShade(vec3 p, vec3 toSun){
  float s = 1.; vec2 away = p.xz - uShoal.xy; if(dot(away, away) > uShoal.z*uShoal.z) return s; // most water has no fish near it
  int hit = -1; float near = .8;
  for(int i=0;i<int(uShoal.w);i++){ vec3 A = uFishA[i].xyz; vec2 q = p.xz + toSun.xz/toSun.y*(A.y - p.y) - A.xz; float k = dot(q, q)/(uFishB[i].x*uFishB[i].x); if(uFishB[i].w > .01 && A.y > p.y && k < near){ near = k; hit = i; } }
  if(hit < 0) return s;
  vec4 A = uFishA[hit], B = uFishB[hit]; vec2 turn = uFishC[hit], q = p.xz + toSun.xz/toSun.y*(A.y - p.y) - A.xz; float soft = 1. + (A.y - p.y)*.8;
  q = vec2(q.x*turn.x + q.y*turn.y, q.y*turn.x - q.x*turn.y)/B.x; q.y -= B.z*.4*sin(q.x*6.5 + B.y)*(.5 - q.x);
  q /= vec2(.46, .13)*soft; return 1. - .50*B.w*exp(-dot(q, q)*1.4)/soft;
}
`;
