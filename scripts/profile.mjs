// What each part of the lagoon costs: time per frame with only that part shown. node scripts/profile.mjs
import { launch, open } from './browser.mjs';
const b = await launch(); const { page } = await open(b, { w: 1440, h: 900, dpr: 2, query: 'debug&quality=high&manual' });
console.log(await page.evaluate(() => {
  const a = window.__ets, L = a.lagoon, g = a.renderer.getContext(), px = new Uint8Array(4), kids = [...L.root.children];
  // Back-to-back frames keep the GPU at full clock; one read at the end waits for all of them. Best of three.
  const time = () => { let best = 1e9; for (let k = 0; k < 3; k++) { const s = performance.now(); for (let i = 0; i < 12; i++) a.advance(1 / 60); g.readPixels(0, 0, 1, 1, g.RGBA, g.UNSIGNED_BYTE, px); best = Math.min(best, (performance.now() - s) / 12); } return +best.toFixed(1); };
  const src = (o) => o.material.fragmentShader, is = (k) => kids.filter((o) => k(o));
  const groups = { leaves: is((o) => src(o).includes('uLeaf.y')), rock: is((o) => src(o).includes('uKind.x')), sand: is((o) => src(o).includes('Dry weed')), water: is((o) => src(o).includes('Leading edge')), sky: is((o) => src(o).includes('Faint shafts')), all: kids };
  time(); const out = { full: time() };
  for (const [n, list] of Object.entries(groups)) { if (n === 'all') { kids.forEach((o) => o.layers.disable(0)); out.nothing = time(); kids.forEach((o) => o.layers.enable(0)); continue; }
    kids.forEach((o) => { if (!list.includes(o)) o.layers.disable(0); }); out['only ' + n] = time(); kids.forEach((o) => o.layers.enable(0)); }
  const m = L.tier; L.tier = { ...m, mirror: 0 }; out['no water mirror'] = time(); L.tier = m;
  const w = L.water.step; L.water.step = () => {}; out['no wave solver'] = time(); L.water.step = w;
  const r = a.reflection; a.reflection = null; out['no floor mirror'] = time(); a.reflection = r;
  return out;
})); await b.close();
