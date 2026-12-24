// Frame cost on this machine. Other GPU work skews it: on a shared machine read the quickest 10%, which it affects least.
// Name a row to run only that one: node scripts/perf.mjs 1440x900. Add "flood" to measure with the corner open and the desk wet.
// "gpu+cpu" draws frames back to back and waits for each to finish; "live" is the browser's own frame pacing while dragging.
import { launch, open } from './browser.mjs';
const b = await launch([], 80000), flood = process.argv.includes('flood'), only = process.argv.slice(2).find((a) => a !== 'flood');
const q = (a, p) => a.sort((x, y) => x - y)[Math.floor(a.length * p)].toFixed(1);
for (const [name, w, h, dpr, tier] of [['1440x900 @2x', 1440, 900, 2, 'high'], ['1920x1080 @2x (4K)', 1920, 1080, 2, 'high'], ['390x844 @2x', 390, 844, 2, 'medium'], ['1440x900 low', 1440, 900, 1.25, 'low']]) {
  if (only && !name.startsWith(only)) continue;
  const { page } = await open(b, { w, h, dpr, query: `debug&quality=${tier}` });
  if (flood) { await page.evaluate(() => window.__ets.release()); await new Promise((r) => setTimeout(r, 4500)); }
  await page.evaluate(() => { const a = window.__ets; a.frameMs.length = 0; let i = 0; window.__d = setInterval(() => { a.body.dragging = true; a.body.aim(Math.sin(++i / 6) * 1.2, a.layout.home.y); }, 16); });
  await new Promise((r) => setTimeout(r, 3000));
  const live = await page.evaluate(() => { clearInterval(window.__d); return window.__ets.frameMs.slice(); });
  const cost = await page.evaluate(() => {
    const a = window.__ets, g = a.renderer.getContext(), px = new Uint8Array(4), out = [];
    for (let i = 0; i < 70; i++) { const t = performance.now(); a.advance(1 / 60); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); if (i > 9) out.push(performance.now() - t); }
    return out;
  });
  const info = await page.evaluate(() => ({ calls: window.__ets.renderer.info.render.calls, tris: window.__ets.renderer.info.render.triangles }));
  console.log(`${name} [${tier}]${flood ? ' flooding' : ''}  gpu+cpu quickest 10% ${q(cost, .1)} ms, median ${q(cost, .5)} ms, p95 ${q(cost, .95)} ms | live median ${q(live, .5)} ms, p95 ${q(live, .95)} ms | ${info.calls} draws, ${(info.tris / 1000).toFixed(0)}k tris`);
  await page.close();
}
await b.close();
process.exit(0);
