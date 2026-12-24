import '@fontsource-variable/instrument-sans/wdth.css';
import './resort.css';
import { iso, money, quote, today, VILLAS, type Stay } from './booking';
import { heroLayout, type HeroLayout } from './layout';
import type { HeroScene } from './scene';

const $ = <T extends HTMLElement>(s: string) => document.querySelector<T>(s)!;
const params = new URLSearchParams(location.search), root = document.documentElement;
const stage = $('#stage'), cards = [...document.querySelectorAll<HTMLElement>('.card')], form = $<HTMLFormElement>('#stay-form'), price = $('#price'), pause = $<HTMLButtonElement>('#pause');
/** Room around the window in the poster, in metres. scripts/resort.mjs cuts it with the same number. */
const POSTER_ROOM = 1.25;
let layout: HeroLayout, scene: HeroScene | null = null;

/* ---------------------------------------------------------------- layout: works with or without the 3D */
function lay(): void {
  layout = heroLayout(root.clientWidth, innerHeight);
  const { box, hero, stage: tall, margin, formTop, ppu } = layout, m = POSTER_ROOM * ppu, v = (n: string, px: number) => root.style.setProperty(n, `${px}px`);
  v('--hero', hero); v('--stage', tall); v('--margin', margin); v('--form', formTop); v('--foot', layout.footTop); v('--winy', box.top); v('--intro', Math.max(260, box.left - margin - Math.max(32, root.clientWidth * 0.035)));
  v('--px', box.left - m); v('--py', box.top - m); v('--pw', box.width + m * 2); v('--ph', box.height + m * 2);
  layout.cards.forEach(({ px }, i) => { const s = cards[i]!.style; s.width = `${px.width}px`; s.height = `${px.height}px`; if (!scene) s.transform = `translate(${px.left}px, ${px.top}px)`; });
  scene?.setLayout(layout);
}
lay();
let size = `${root.clientWidth}`, tall = innerHeight;
addEventListener('resize', () => {
  const w = `${root.clientWidth}`; // a phone's address bar coming and going is not a new layout
  if (w === size && Math.abs(innerHeight - tall) < 130 && matchMedia('(pointer: coarse)').matches) return;
  size = w; tall = innerHeight; lay();
});
const bar = $('.bar'), onScroll = () => { bar.classList.toggle('down', scrollY > 24); if (scene && scrollY > layout.hero * 0.05) letIn(); };
addEventListener('scroll', onScroll, { passive: true });

/* ---------------------------------------------------------------- booking */
const field = (n: keyof Stay) => form.elements.namedItem(n) as HTMLInputElement | HTMLSelectElement;
const villa = field('villa') as HTMLSelectElement, first = today() + 1;
for (const v of VILLAS) villa.add(new Option(v.name, v.id));
$('.rows').innerHTML = VILLAS.map((v) => `<div class="row"><h3>${v.name}</h3><span>Sleeps ${v.sleeps}</span><span>${money(v.night)} a night</span><button class="button small" type="button" data-villa="${v.id}" aria-label="Choose the ${v.name}">Choose</button></div>`).join('');
field('from').setAttribute('min', iso(first)); field('to').setAttribute('min', iso(first + 1));
const read = (): Stay => ({ from: field('from').value, to: field('to').value, villa: villa.value, guests: Number(field('guests').value) });

/** Shows the price, or what is missing. While someone is still filling it in, only `strict` complains about empty dates. */
function show(strict: boolean): ReturnType<typeof quote> {
  const s = read(), a = quote(s, first), waiting = !strict && (!s.from || !s.to);
  for (const n of ['from', 'to', 'guests', 'villa'] as const) field(n).toggleAttribute('aria-invalid', false);
  price.classList.toggle('bad', !a.ok && !waiting);
  if (a.ok) { const { nights, free, total, villa: v } = a.quote; price.innerHTML = `<b>${money(total)}</b> for ${nights} ${nights === 1 ? 'night' : 'nights'} in the ${v.name}${free ? ', with one night free' : ''}.`; }
  else if (waiting) price.textContent = 'Choose your dates to see the price.';
  else { price.textContent = a.why; field(a.field).setAttribute('aria-invalid', 'true'); }
  return a;
}
form.addEventListener('input', (e) => {
  if (e.target === field('from') && field('from').value) { const a = Date.parse(field('from').value) / 86400000; field('to').setAttribute('min', iso(a + 1)); }
  show(false);
});
form.addEventListener('submit', (e) => {
  const a = show(true);
  if (!a.ok) { e.preventDefault(); field(a.field).focus(); return; }
  if (form.getAttribute('action')) return; // a real site: the browser takes the visitor there with the choices in the address
  e.preventDefault(); form.dispatchEvent(new CustomEvent('stay', { bubbles: true, detail: { ...read(), ...a.quote, villa: a.quote.villa.id } }));
  price.innerHTML += ' This is a demo, so nothing was sent.';
});
const goBook = () => $('#book').scrollIntoView({ block: 'start' });
document.addEventListener('click', (e) => {
  const t = e.target as HTMLElement, pick = t.closest<HTMLElement>('[data-pick]')?.dataset.pick, id = t.closest<HTMLElement>('[data-villa]')?.dataset.villa;
  if (id) { villa.value = id; show(false); goBook(); (field('from').value ? villa : field('from')).focus({ preventScroll: true }); }
  if (!pick) return;
  e.preventDefault(); goBook();
  if (pick === 'offer') { const a = field('from').value ? Date.parse(field('from').value) / 86400000 : first + 13; field('from').value = iso(a); field('to').value = iso(a + 4); show(false); }
  (pick === 'villa' ? villa : field('from')).focus({ preventScroll: true });
});

/* ---------------------------------------------------------------- water */
function letIn(placed = false): void {
  if (!scene || scene.since >= 0) return;
  scene.release(placed); pause.hidden = false;
}
$('#open').addEventListener('click', () => letIn());
$('#let-in').addEventListener('click', () => letIn());
for (const c of cards) c.addEventListener('focus', () => { // reached by keyboard: no waiting, and the page goes to where the card now is
  if (!c.matches(':focus-visible')) return; letIn(); scene?.settle(); requestAnimationFrame(() => requestAnimationFrame(() => c.scrollIntoView({ block: 'center' })));
});
pause.addEventListener('click', () => {
  if (!scene) return; scene.paused = !scene.paused; if (scene.paused) scene.settle();
  pause.setAttribute('aria-pressed', String(scene.paused)); pause.textContent = scene.paused ? 'Play the water' : 'Pause the water';
});

/** Moving water is an extra. Without WebGL 2, with reduced motion or data saving on, the still page is the whole page. */
function wanted(): boolean {
  if (params.has('still') || matchMedia('(prefers-reduced-motion: reduce)').matches || (navigator as { connection?: { saveData?: boolean } }).connection?.saveData) return false;
  const g = document.createElement('canvas').getContext('webgl2'); g?.getExtension('WEBGL_lose_context')?.loseContext(); return !!g;
}
async function start(): Promise<void> {
  const [{ HeroScene }, { loadAssets }, THREE] = await Promise.all([import('./scene'), import('../world/assets'), import('three')]);
  const base = import.meta.env.BASE_URL + (params.get('assets') === 'full' ? '' : 'lite/');
  const [assets, pictures] = await Promise.all([loadAssets(8, base), Promise.all(cards.map(async (c) => { const t = await new THREE.TextureLoader().loadAsync(import.meta.env.BASE_URL + c.dataset.picture!.replace(/^\//, '')); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; return t; })), document.fonts.load('560 14px "Instrument Sans Variable"')]);
  const s = new HeroScene({ canvas: $<HTMLCanvasElement>('#water'), stage, cards, button: $('#open'), assets, pictures, layout, params, words: { title: 'The lagoon, from your steps', button: 'Open', face: "'Instrument Sans Variable'" }, stone: Number(`0x${params.get('stone') ?? 'cfd3cd'}`) });
  // Someone who has already scrolled keeps their cards where they are.
  const late = scrollY > layout.hero * 0.05; if (late) for (const b of s.boards) b.rest(true);
  await s.prepare(); scene = s; lay();
  if (late) letIn(true);
  root.classList.add('live'); performance.mark('water');
  if (params.has('debug')) Object.assign(window, { __hero: s });
  import.meta.hot?.dispose(() => s.dispose());
}
function begin(): void { if (wanted()) start().catch((e) => { console.error(e); scene = null; root.classList.remove('live'); lay(); }); else $('#let-in').textContent = 'See the villas'; }
// The page comes first: the 3D is fetched once everything visible has loaded.
if (document.readyState === 'complete') begin(); else addEventListener('load', () => setTimeout(begin, 50));
