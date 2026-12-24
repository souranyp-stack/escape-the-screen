// Physics checks on the real solver, read back from the GPU. node scripts/water.mjs
import { launch, open } from './browser.mjs';
const b = await launch(); const { page, log } = await open(b, { w: 1440, h: 900, dpr: 1, query: `debug&manual&quality=${process.argv[2] ?? 'high'}` });
const out = await page.evaluate(() => {
  const a = window.__ets, L = a.lagoon, r = a.renderer, W = () => L.water, still = { x: 0, z: 0, g: 9.81 };
  const go = (s, push = still, swell = 0) => { for (let i = 0; i < Math.round(s * 60); i++) { W().step(r, 1 / 60, typeof push === 'function' ? push(i / 60) : push, swell); W().publish(r); } return W().stats(r); };
  const home = a.layout.home, out = {};
  out.tank = W().tank;
  // 1. A sealed tank of still water must stay still and keep every drop, over a bumpy bed and round rocks.
  W().fill(r); W().sealed = true; const v0 = W().stats(r).volume; let s = go(10); out.still = { speed: s.speed, high: s.high, low: s.low, lost: (s.volume - v0) / v0 };
  // 2. Shove it: still every drop.
  s = go(0.25, { x: 6.5, z: 1, g: 9.81 }); const kicked = s; s = go(8); out.shoved = { high: kicked.high, lost: (s.volume - v0) / v0, finite: s.finite };
  W().sealed = false;
  // 3. A real drag through the window body: which way does it pile up, and how long until it is calm?
  const drag = (path, secs) => { a.body.snapHome(); W().fill(r); a.body.dragging = true; const t = []; for (let i = 0; i < secs * 60; i++) { const p = path(i / 60); a.body.aim(p, home.y); for (let k = 0; k < 2; k++) { a.body.step(1 / 120); W().step(r, 1 / 120, a.body.push, 0); } W().publish(r); if (i % 6 === 5) { const q = W().stats(r); t.push([+(i / 60 + 1 / 60).toFixed(1), +q.left.toFixed(3), +q.right.toFixed(3), +q.high.toFixed(2), +q.speed.toFixed(2), +q.foam.toFixed(4)]); } } return t; };
  out.quickRight = drag(() => 1.2, 9); out.quickLeft = drag(() => -1.2, 9); out.slow = drag((t) => Math.min(t / 6, 1) * 1.2, 7);
  // 4. Thirty seconds of violent shaking.
  a.body.dragging = true; let hi = 0, sp = 0, fin = true; for (let k = 0; k < 60; k++) { for (let i = 0; i < 30; i++) { if (i % 5 === 0) a.body.aim(Math.sin(k * 7.3 + i) * 1.7, home.y + Math.cos(k * 3.1 + i) * 0.4); for (let q = 0; q < 2; q++) { a.body.step(1 / 120); W().step(r, 1 / 120, a.body.push, 1); } } W().publish(r); const q = W().stats(r); hi = Math.max(hi, q.high); sp = Math.max(sp, q.speed); fin &&= q.finite; }
  a.body.dragging = false; out.storm = { high: hi, speed: sp, finite: fin }; out.after = [2, 4, 6].map(() => { const q = go(2, still, 1); return [q.high, q.speed]; });
  return out;
});
const row = (t) => t.map((x) => x.join(' ')).join('\n    ');
console.log('tank', out.tank); console.log('still', out.still); console.log('shoved', out.shoved);
for (const k of ['quickRight', 'quickLeft', 'slow']) console.log(k, 't left right high speed foam\n   ', row(k === 'slow' ? out[k].filter((_, i) => i % 8 === 7) : out[k].filter((_, i) => i < 20 || i % 8 === 7)));
console.log('storm', out.storm, 'after 2/4/6 s', out.after); console.log(log.length ? log : 'no console errors');
await b.close(); process.exit(0);
