// node scripts/shot.mjs <outDir> [name:w:h:dpr:query[:touch] ...]   (all sizes in parallel)
import { launch, open } from './browser.mjs';
const [dir, ...specs] = process.argv.slice(2);
const list = specs.length ? specs : ['desktop:1440:900:2:debug', 'wide:1920:1080:2:debug', 'mobile:390:844:3:debug:touch'];
await Promise.all(list.map(async (s) => {
  const [name, w, h, dpr, query, touch] = s.split(':');
  const b = await launch(); // one browser each: background tabs get no animation frames
  const { page, log } = await open(b, { w: +w, h: +h, dpr: +dpr, query, touch: !!touch });
  await page.screenshot({ path: `${dir}/${name}.png` });
  console.log(name, log.length ? log : 'no console errors');
  await b.close();
}));
