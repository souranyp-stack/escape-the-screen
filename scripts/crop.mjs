// node scripts/crop.mjs <outDir> name:x:y:w:h ...   Captures the page once at 1440x900 @2 and saves 100% crops (CSS px).
import { launch, open } from './browser.mjs';
const [dir, q, ...specs] = process.argv.slice(2);
const b = await launch(); const { page, log } = await open(b, { w: 1440, h: 900, dpr: 2, query: q || 'debug' });
await Promise.all([]); for (const s of specs) { const [n, x, y, w, h] = s.split(':'); await page.screenshot({ path: `${dir}/${n}.png`, clip: { x: +x, y: +y, width: +w, height: +h } }); }
console.log(log.length ? log : 'no console errors'); await b.close();
