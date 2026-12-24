// Location scouting: stills through the film camera. node scripts/cinema/scout.mjs <plan.json> <outdir> [samples] [w]
// plan: [{ id, t (seconds since the latch was let go; negative = before), eye, look, mm, focus, f, roll }], t ascending
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { launch, open } from '../browser.mjs';
const [plan, out, n = '12', w = '1920'] = process.argv.slice(2), shots = JSON.parse(readFileSync(plan)); mkdirSync(out, { recursive: true });
const b = await launch([], 100000), { page, log } = await open(b, { w: 1920, h: 1080, dpr: +w / 1920, query: 'debug&manual&quality=high' });
await page.addScriptTag({ type: 'module', content: "import '/scripts/cinema/lens.js'; window.__lens = new window.__Lens(window.__ets);" }); await page.waitForFunction(() => window.__lens, { timeout: 8000 });
await page.evaluate(() => { window.__now = -2; });
for (const s of shots) {
  const url = await page.evaluate((s, n) => { const L = window.__lens, a = window.__ets; const to = s.t ?? 0; if (window.__now < 0 && to >= 0) { L.skip(-window.__now); window.__now = 0; a.release(); } if (to > window.__now) { L.skip(to - window.__now); window.__now = to; } L.shot = s; L.frame(n, 0); return a.renderer.domElement.toDataURL('image/jpeg', 0.93); }, s, +n);
  writeFileSync(`${out}/${s.id}.jpg`, Buffer.from(url.split(',')[1], 'base64'));
}
console.log(log.length ? log : `${shots.length} stills, clean`); await b.close(); process.exit(0);
