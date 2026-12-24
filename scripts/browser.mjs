import puppeteer from 'puppeteer-core';
import { existsSync } from 'node:fs';

const CHROME = process.env.CHROME_PATH ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
export const BASE = process.env.BASE_URL ?? 'http://localhost:5178';

/** Headless, muted, on the real GPU. Nothing opens on screen and nothing can make a sound. */
export async function launch(extra = [], limitMs = 45000) {
  if (!existsSync(CHROME)) throw new Error('Set CHROME_PATH to a Chrome binary');
  const b = await puppeteer.launch({ executablePath: CHROME, headless: true, args: ['--mute-audio', '--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', ...extra] });
  // Hard stop: closes only the browser this call started.
  const dog = setTimeout(() => { console.error(`gave up after ${limitMs} ms`); b.process()?.kill('SIGKILL'); process.exit(1); }, limitMs);
  dog.unref();
  process.on('exit', () => { if (b.process()?.exitCode === null) b.process().kill('SIGKILL'); }); // never leave one running behind
  b.on('disconnected', () => clearTimeout(dog));
  // Closing can hang when the GPU is busy elsewhere: allow 3 s, then stop this browser, and only this one.
  const close = b.close.bind(b), child = b.process();
  b.close = async () => { await Promise.race([close().catch(() => {}), new Promise((r) => setTimeout(r, 3000))]); clearTimeout(dog); if (child && child.exitCode === null) child.kill('SIGKILL'); };
  return b;
}

export async function open(browser, { w, h, dpr = 2, touch = false, query = 'debug', media = [] }) {
  const page = await browser.newPage();
  const log = [];
  page.on('console', (m) => { if (['error', 'warn', 'warning'].includes(m.type()) && log.length < 5) log.push(`${m.type()}: ${m.text().slice(0, 700)}`); });
  page.on('pageerror', (e) => log.push(`pageerror: ${e.message}`));
  await page.setViewport({ width: w, height: h, deviceScaleFactor: dpr, isMobile: touch, hasTouch: touch });
  if (media.length) await page.emulateMediaFeatures(media);
  await page.goto(`${BASE}/?${query}`, { waitUntil: 'load' });
  // Stop at the first page error instead of sitting out the clock.
  const dead = new Promise((_, no) => { const t = setInterval(() => { if (log.some((l) => /^(pageerror|error)/.test(l))) { clearInterval(t); no(new Error(log.join('\n').slice(0, 1500))); } }, 100); t.unref(); setTimeout(() => clearInterval(t), 27000).unref(); });
  dead.catch(() => {});
  await Promise.race([page.waitForSelector('#app.ready, #app.no-webgl', { timeout: 25000 }), dead]).catch((e) => { console.error(e.message, log); process.exit(1); });
  await page.addStyleTag({ content: '#view{opacity:1!important;transition:none!important}' });
  await new Promise((r) => setTimeout(r, 250));
  return { page, log };
}
