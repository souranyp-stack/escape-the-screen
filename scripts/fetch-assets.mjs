// Downloads the CC0 source scans from Poly Haven into assets-src/ (git-ignored). Skips files already there.
import { mkdir, stat, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
const UA = { headers: { 'User-Agent': 'asset-fetch/1.0' } };
const ROOT = 'assets-src/polyhaven';
const TEXTURES = { rock_boulder_dry: '4k', marble_cliff_05: '4k', palm_tree_bark: '2k', damp_beach_sand: '2k', dense_sand: '2k', aerial_beach_01: '2k' };
const MODELS = { potted_plant_02: '2k', fern_02: '2k', weed_plant_02: '2k', shrub_01: '2k', shrub_03: '2k', shrub_04: '2k', nettle_plant: '2k',
  namaqualand_boulder_04: '1k', namaqualand_boulder_05: '1k', namaqualand_boulder_06: '1k', rock_moss_set_01: '2k', dry_branches_medium_01: '1k' };
const SKY = 'kloofendal_48d_partly_cloudy_puresky';
const api = async (id) => (await fetch(`https://api.polyhaven.com/files/${id}`, UA)).json();
const jobs = [];
for (const [id, r] of Object.entries(TEXTURES)) { const f = await api(id); for (const m of ['Diffuse', 'nor_gl', 'arm']) { const x = f[m][r].jpg; jobs.push([x.url, `${id}/${m}.jpg`, x.size]); } }
for (const [id, r] of Object.entries(MODELS)) { const g = (await api(id)).gltf[r].gltf; jobs.push([g.url, `${id}/${id}.gltf`, g.size]); for (const [p, x] of Object.entries(g.include)) jobs.push([x.url, `${id}/${p}`, x.size]); }
// The glTF colour maps come without transparency; the cut-out masks are separate files.
for (const [id, k] of [['potted_plant_02', 'leaves_alpha'], ['fern_02', 'Alpha'], ['weed_plant_02', 'Alpha'], ['shrub_03', 'Alpha'], ['nettle_plant', 'Alpha']]) { const x = (await api(id))[k]['2k']; const v = x.png ?? x.jpg; jobs.push([v.url, `${id}/alpha.img`, v.size]); }
{ const f = await api(SKY); jobs.push([f.hdri['4k'].hdr.url, `${SKY}/sky_4k.hdr`, f.hdri['4k'].hdr.size]); jobs.push([f.tonemapped.url, `${SKY}/sky_full.jpg`, f.tonemapped.size]); }
let bytes = 0;
const one = async ([url, path, size]) => {
  if (new URL(url).hostname !== 'dl.polyhaven.org') throw new Error(`unexpected host: ${url}`);
  const out = join(ROOT, path);
  if (path.includes('..')) throw new Error(path);
  if ((await stat(out).catch(() => null))?.size === size) return;
  const r = await fetch(url, UA); if (!r.ok) throw new Error(`${r.status} ${url}`);
  const b = Buffer.from(await r.arrayBuffer()); if (b.length !== size) throw new Error(`size mismatch ${path}`);
  await mkdir(dirname(out), { recursive: true }); await writeFile(out, b); bytes += b.length;
};
const q = [...jobs]; await Promise.all(Array.from({ length: 10 }, async () => { while (q.length) await one(q.shift()); }));
console.log(`${jobs.length} files, ${(bytes / 1e6).toFixed(0)} MB downloaded, ${(jobs.reduce((a, j) => a + j[2], 0) / 1e6).toFixed(0)} MB total`);
