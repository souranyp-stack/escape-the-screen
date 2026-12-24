// Quick stills of the escape at given seconds after Release, with crops. node scripts/look.mjs <outDir> w:h:dpr:quality "name:seconds:cropW:cropH:cropX:cropY" ...
// Crops are in device pixels; leave them out for the whole frame. Uses the page's own clock, so results repeat exactly.
import { launch, open } from './browser.mjs';
import { execFileSync } from 'node:child_process';
const [dir, size, ...list] = process.argv.slice(2), [w, h, dpr, q = 'high'] = size.split(':');
const b = await launch([], 100000), { page, log } = await open(b, { w: +w, h: +h, dpr: +dpr, query: `debug&manual&quality=${q}` });
await page.evaluate(() => { const a = window.__ets; for (let i = 0; i < 20; i++) a.advance(1 / 60); a.release(); });
let now = 0;
for (const s of list) {
  const [n, t, cw, ch, cx, cy] = s.split(':');
  if (+t > now) { await page.evaluate((d) => { const a = window.__ets, n = Math.round(d * 60); for (let i = 0; i < n; i++) { if (i > n - 3) a.advance(1 / 60); else { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); a.pump(); } } }, +t - now); now = +t; }
  await page.screenshot({ path: `${dir}/${n}.png` });
  if (cw) { execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', `${dir}/${n}.png`, '-vf', `crop=${cw}:${ch}:${cx}:${cy}`, `${dir}/${n}_.png`]); execFileSync('mv', [`${dir}/${n}_.png`, `${dir}/${n}.png`]); }
}
console.log(log.length ? log : 'no console errors'); await b.close(); process.exit(0);
