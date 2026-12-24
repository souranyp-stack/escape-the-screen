import '@fontsource-variable/newsreader/wght.css';
import '@fontsource-variable/instrument-sans/wght.css';
import './style.css';
import { App } from './app';
import { lightAssets } from './core/quality';
import { loadAssets } from './world/assets';

const params = new URLSearchParams(location.search);
const root = document.querySelector<HTMLElement>('#app')!;
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;

function fallback(): void {
  root.classList.add('no-webgl');
  canvas.remove();
  const box = document.createElement('section');
  box.className = 'fallback';
  box.innerHTML = `<img src="/poster.webp" alt="An ivory window standing on a dark floor, holding a tropical cove with limestone cliffs, a leaning palm and a sea arch." />
    <p>This scene needs WebGL 2. Turn on hardware acceleration, or open it in a current version of Chrome, Edge, Safari or Firefox.</p>`;
  root.append(box);
}

function supported(): boolean {
  if (params.has('nowebgl')) return false;
  const probe = document.createElement('canvas').getContext('webgl2');
  probe?.getExtension('WEBGL_lose_context')?.loseContext();
  return !!probe;
}

async function start(): Promise<void> {
  if (!supported()) return fallback();
  const light = lightAssets({ coarse: matchMedia('(pointer: coarse)').matches, side: Math.min(screen.width, screen.height), saveData: !!(navigator as { connection?: { saveData?: boolean } }).connection?.saveData, override: params.get('assets') });
  // Lettering is drawn into textures, so the faces must be ready first.
  const [assets] = await Promise.all([loadAssets(12, import.meta.env.BASE_URL + (light ? 'lite/' : '')), Promise.allSettled([
    document.fonts.load('500 20px "Newsreader Variable"'),
    document.fonts.load('560 14px "Instrument Sans Variable"'),
  ])]);
  performance.mark('fonts');
  try {
    const app = new App({ canvas, host: document.querySelector<HTMLElement>('#controls')!, status: document.querySelector<HTMLElement>('#status')!, params, assets });
    performance.mark('built');
    await app.prepare();
    performance.mark('compiled');
    if (params.has('debug')) { Object.assign(window, { __ets: app }); if (params.get('debug') === 'hits') root.classList.add('show-hits'); }
    requestAnimationFrame(() => root.classList.add('ready'));
    import.meta.hot?.dispose(() => { app.dispose(); assets.dispose(); });
  } catch (err) {
    console.error(err);
    fallback();
  }
}
start().catch((err) => { console.error(err); fallback(); });
