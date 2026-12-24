// Presses Release and takes stills on the simulated clock. node scripts/moments.mjs <outDir> [w:h:dpr:quality] name:seconds[:dragX[:dragY]] ...
// Seconds count from the press. "reset" as a name prefix (reset1:12) presses Reset at that moment instead of just looking.
import { launch, open } from './browser.mjs';
const [dir, size, ...list] = process.argv.slice(2), [w, h, dpr, q = 'high'] = size.split(':');
const b = await launch([], 110000); const { page, log } = await open(b, { w: +w, h: +h, dpr: +dpr, query: `debug&manual&quality=${q}` });
await page.evaluate(() => { const a = window.__ets; for (let i = 0; i < 60; i++) a.advance(1 / 60); a.release(); });
let now = 0;
for (const s of list) {
  const [n, t, dx, dy] = s.split(':');
  await page.evaluate((d, dx, dy) => { const a = window.__ets, L = a.layout;
    if (dx !== null) { a.body.dragging = true; a.body.aim(dx, L.home.y + dy); }
    const n = Math.round(d * 60); for (let i = 0; i < n; i++) { if (i > n - 3) a.advance(1 / 60); else { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); } } }, +t - now, dx === undefined ? null : +dx, +(dy ?? 0));
  now = +t; if (n.startsWith('reset')) await page.evaluate(() => window.__ets.reset());
  await page.screenshot({ path: `${dir}/${n}.png` });
}
console.log(await page.evaluate(() => { const a = window.__ets; return { state: a.machine.state, books: { ...a.books, lip: undefined }, spill: a.spill.stats(a.renderer) }; }), log.length ? log : 'no console errors');
await b.close(); process.exit(0);
