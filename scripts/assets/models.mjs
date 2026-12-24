// Turns the raw scans and Tripo models into web GLBs: welded, simplified, quantised, WebP textures.
// node scripts/assets/models.mjs [name ...]
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { dedup, join, meshopt, prune, simplify, textureCompress, transformMesh, weld, unpartition, flatten } from '@gltf-transform/functions';
import { MeshoptDecoder, MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';
import { existsSync } from 'node:fs';
import { dirname } from 'node:path';
import sharp from 'sharp';
await Promise.all([MeshoptDecoder.ready, MeshoptEncoder.ready, MeshoptSimplifier.ready]);
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({ 'meshopt.decoder': MeshoptDecoder, 'meshopt.encoder': MeshoptEncoder });
const P = 'assets-src/polyhaven', T = 'assets-src/tripo', OUT = 'public/models';
const ph = (id, o) => [`${P}/${id}/${id}.gltf`, o];
const JOBS = {
  cliff: [`${T}/cliff.glb`, { tris: 90000, tex: 4096 }], arch: [`${T}/arch.glb`, { tris: 60000, tex: 2048 }],
  'cliff-lo': [`${T}/cliff.glb`, { tris: 32000, bare: true }], 'boulders-lo': [`${T}/boulders.glb`, { tris: 8000, bare: true }],
  boulders: [`${T}/boulders.glb`, { tris: 45000, tex: 2048 }], trunk: [`${T}/trunk.glb`, { tris: 70000, tex: 4096 }],
  heart: ph('potted_plant_02', { tex: 2048, keep: /leaves/ }), fern: ph('fern_02', { tex: 1024 }), shrub: ph('shrub_03', { tex: 1024 }),
  weed: ph('weed_plant_02', { tex: 1024 }), nettle: ph('nettle_plant', { tex: 1024, keep: /tall|medium/ }),
  stones: ph('rock_moss_set_01', { tris: 9000, tex: 1024 }), branches: ph('dry_branches_medium_01', { tris: 4500, tex: 1024 }),
};
const names = process.argv.slice(2);
await Promise.all(Object.entries(JOBS).filter(([n]) => !names.length || names.includes(n)).map(async ([name, [src, o]]) => {
  if (!existsSync(src)) return console.log(name, 'source missing, skipped');
  const doc = await io.read(src), root = doc.getRoot();
  root.listAnimations().forEach((a) => a.dispose());
  if (o.keep) root.listNodes().forEach((n) => { if (n.getMesh() && !o.keep.test(n.getName())) n.dispose(); });
  // Only colour and normal are used; roughness comes from the shader.
  root.listMaterials().forEach((m) => { m.setMetallicRoughnessTexture(null).setOcclusionTexture(null).setEmissiveTexture(null); });
  // Merge the cut-out mask into the colour map.
  if (existsSync(`${dirname(src)}/alpha.img`)) for (const m of root.listMaterials()) {
    const t = m.getBaseColorTexture(), rgb = sharp(Buffer.from(t.getImage())).removeAlpha(), { width, height } = await rgb.metadata();
    const a = await sharp(`${dirname(src)}/alpha.img`).resize(width, height).extractChannel(0).raw().toBuffer();
    const px = await rgb.raw().toBuffer(), out = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) { out[i * 4] = px[i * 3]; out[i * 4 + 1] = px[i * 3 + 1]; out[i * 4 + 2] = px[i * 3 + 2]; out[i * 4 + 3] = a[i]; }
    t.setImage(await sharp(out, { raw: { width, height, channels: 4 } }).png().toBuffer()).setMimeType('image/png').setURI('');
  }
  // Low-detail copies borrow the pictures of the full model.
  if (o.bare) root.listMaterials().forEach((m) => { m.setBaseColorTexture(null).setNormalTexture(null); });
  const count = () => root.listMeshes().reduce((a, m) => a + m.listPrimitives().reduce((b, p) => b + p.getIndices().getCount() / 3, 0), 0);
  await doc.transform(weld(), prune({ keepAttributes: true })); const before = count();
  if (o.tris && before > o.tris) await doc.transform(simplify({ simplifier: MeshoptSimplifier, ratio: o.tris / before, error: 0.05, lockBorder: false }));
  await doc.transform(dedup(), ...(o.bare ? [] : [textureCompress({ encoder: sharp, targetFormat: 'webp', resize: [o.tex, o.tex], quality: 84 })]), prune({ keepAttributes: true }), unpartition(),
    meshopt({ encoder: MeshoptEncoder, level: 'medium', quantizePosition: 16, quantizeNormal: 10, quantizeTexcoord: 14 }));
  const b = await io.writeBinary(doc); const { writeFile, mkdir } = await import('node:fs/promises'); await mkdir(OUT, { recursive: true }); await writeFile(`${OUT}/${name}.glb`, b);
  console.log(name, `${before} -> ${count()} tris, ${(b.length / 1e6).toFixed(2)} MB`, root.listTextures().map((t) => `${t.getName() || t.getURI()} ${t.getSize()?.join('x')}`).join(' | '), root.listMaterials().map((m) => m.getAlphaMode()).join());
}));
