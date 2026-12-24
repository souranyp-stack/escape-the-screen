// Thirty seconds of hard dragging with a real pointer, on the live clock. node scripts/stress.mjs [w h dpr] [flood]
import { launch, open } from './browser.mjs';
const [w = 1440, h = 900, dpr = 2] = process.argv.slice(2).filter((a) => a !== 'flood').map(Number), flood = process.argv.includes('flood');
const b = await launch([], 60000); const { page, log } = await open(b, { w, h, dpr });
const read = () => page.evaluate(() => { const a = window.__ets, s = a.lagoon.water.stats(a.renderer); return { high: s.high, speed: s.speed, finite: s.finite, tier: `${a.tier.name} ${a.renderer.domElement.width}x${a.renderer.domElement.height}`, gpu: JSON.stringify(a.renderer.info.memory), heap: performance.memory.usedJSHeapSize / 1e6 }; });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
if (flood) await page.evaluate(() => window.__ets.release());
await wait(flood ? 4000 : 1500); const before = await read();
await page.evaluate(() => { window.__ets.frameMs.length = 0; window.__all = []; const p = window.__ets.frameMs.push.bind(window.__ets.frameMs); window.__ets.frameMs.push = (v) => (window.__all.push(v), p(v)); });
await page.mouse.move(w / 2, h * 0.5); await page.mouse.down();
const t0 = Date.now(); let high = 0, speed = 0, finite = true, k = 0, next = 3000;
while (Date.now() - t0 < 30000) {
  k++; const hold = k % 9 === 0; // now and then an abrupt stop
  await page.mouse.move(w / 2 + (k % 2 ? 1 : -1) * w * (0.08 + 0.22 * Math.abs(Math.sin(k * 1.7))), h * (0.5 + 0.1 * Math.sin(k * 2.3)), { steps: 5 }); await wait(hold ? 600 : 90);
  if (Date.now() - t0 > next) { next += 3000; const s = await read(); high = Math.max(high, s.high); speed = Math.max(speed, s.speed); finite &&= s.finite; }
}
await page.mouse.up(); const story = await page.evaluate(() => { const a = window.__ets, s = a.spill.stats(a.renderer); return `${a.machine.state}, pool ${s.pool.toFixed(2)} m3, deepest ${s.high.toFixed(2)} m, ${s.drops} drops, water finite ${s.finite}`; });
const raw = await page.evaluate(() => window.__all), fps = (l) => (1000 * l.length / l.reduce((x, y) => x + y)).toFixed(1), third = Math.floor(raw.length / 3);
const firstLast = `${fps(raw.slice(0, third))} in the first third, ${fps(raw.slice(-third))} in the last`;
const ms = raw.sort((x, y) => x - y), q = (p) => ms[Math.floor(ms.length * p)].toFixed(1);
await wait(7000); const after = await read();
console.log(`${w}x${h}@${dpr}: ${k} throws in 30 s. ${fps(ms)} fps average (${firstLast}), frame median ${q(.5)} ms, p95 ${q(.95)} ms, p99 ${q(.99)} ms`);
console.log(`highest water ${high.toFixed(2)} m, fastest ${speed.toFixed(2)} m/s, finite ${finite && after.finite}; 7 s later: high ${after.high.toFixed(3)} m`);
console.log(story);
console.log(`tier ${before.tier} -> ${after.tier}; GPU objects ${before.gpu} -> ${after.gpu}; heap ${before.heap.toFixed(0)} -> ${after.heap.toFixed(0)} MB`, log.length ? log : 'no console errors');
await b.close(); process.exit(0);
