// Triangle, call and timing summary for one size. node scripts/info.mjs [w h dpr query]
import { launch, open } from './browser.mjs';
const [w = 1440, h = 900, dpr = 2, query = 'debug&quality=high'] = process.argv.slice(2);
const b = await launch(); const { page, log } = await open(b, { w: +w, h: +h, dpr: +dpr, query });
console.log(await page.evaluate(() => { const a = window.__ets, g = a.renderer.getContext(), px = new Uint8Array(4), t = [];
  for (let i = 0; i < 40; i++) { const s = performance.now(); a.advance(1 / 60); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); t.push(performance.now() - s); }
  t.sort((x, y) => x - y); const i = a.renderer.info; const m = (n) => performance.getEntriesByName(n)[0]?.startTime | 0;
  return { tris: i.render.triangles, calls: i.render.calls, programs: i.programs.length, textures: i.memory.textures, median: +t[20].toFixed(1), p95: +t[38].toFixed(1), fonts: m('fonts'), built: m('built'), compiled: m('compiled') }; }), log);
await b.close();
