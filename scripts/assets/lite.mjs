// The same scans and pictures at the size the resort hero shows them: public/ -> public/lite/. Nothing is enlarged. node scripts/assets/lite.mjs
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dequantize, meshopt, simplify, textureCompress, weld } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import sharp from 'sharp';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const OUT = 'public/lite'; await Promise.all(['env', 'models'].map((d) => mkdir(`${OUT}/${d}`, { recursive: true })));
/** Longest side of each model's pictures, and the share of its triangles that is kept. */
const MODELS = { cliff: [1536, 0.45], arch: [768, 0.4], boulders: [1024, 0.5], trunk: [1024, 0.3], heart: [1024, 1], fern: [512, 1], shrub: [512, 1], weed: [512, 1], stones: [512, 0.6], branches: [512, 0.7], 'cliff-lo': [0, 0.5], 'boulders-lo': [0, 0.7] };
/** Width and quality. Data pictures (normals, waves) keep more. */
const ENV = { sky: [2048, 80], rock: [1024, 74], 'rock-n': [1024, 78], sand: [1024, 74], 'sand-n': [1024, 78], 'dunes-n': [512, 82], bark: [512, 72], 'bark-n': [512, 76], waves: [1024, 88], caustics: [1024, 84], foam: [1024, 80] };
let total = 0; const note = (n, a, b) => { total += b; console.log(n.padEnd(14), `${(a / 1e6).toFixed(2)} -> ${(b / 1e6).toFixed(2)} MB`); };
await Promise.all([
  ...Object.entries(MODELS).map(async ([n, [size, keep]]) => {
    const src = `public/models/${n}.glb`, doc = await io.read(src);
    if (keep < 1) await doc.transform(dequantize(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: keep, error: 0.02 }));
    if (size) await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [size, size], quality: 78 }));
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high', quantizePosition: 14, quantizeNormal: 8, quantizeTexcoord: 12 }));
    const b = await io.writeBinary(doc); await writeFile(`${OUT}/models/${n}.glb`, b); note(n, (await readFile(src)).length, b.length);
  }),
  ...(await readdir('public/env')).map(async (f) => {
    const n = f.replace('.webp', ''), [w, q] = ENV[n], a = await readFile(`public/env/${f}`), b = await sharp(a).resize(w, null, { withoutEnlargement: true, kernel: 'lanczos3' }).webp({ quality: q, smartSubsample: true, effort: 6 }).toBuffer();
    await writeFile(`${OUT}/env/${f}`, b); note(n, a.length, b.length);
  }),
]);
console.log(`total ${(total / 1e6).toFixed(1)} MB`);
