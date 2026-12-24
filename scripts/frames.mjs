// Stills at chosen moments on the simulated clock. node scripts/frames.mjs <outDir> x:y:w:h name:seconds[:dragX] ...
import { launch, open } from './browser.mjs';
const [dir, clip, ...list] = process.argv.slice(2), [x, y, width, height] = clip.split(':').map(Number);
const b = await launch(); const { page, log } = await open(b, { w: 1440, h: 900, dpr: 2, query: 'debug&manual' });
let now = 0;
for (const s of list) { const [n, t, dx] = s.split(':'); 
  await page.evaluate((d, dx) => { const a = window.__ets; if (dx) { a.body.dragging = true; a.body.aim(dx, a.layout.home.y); } for (let i = 0; i < Math.round(d * 60); i++) { a.clock.advance(1 / 60, (dt) => a.tick(dt)); a.lagoon.update(a.renderer, a.clock.renderTime); } a.advance(1 / 60); }, +t - now, +(dx ?? 0)); now = +t;
  await page.screenshot({ path: `${dir}/${n}.png`, clip: { x, y, width, height } }); }
console.log(log.length ? log : 'no console errors'); await b.close();
