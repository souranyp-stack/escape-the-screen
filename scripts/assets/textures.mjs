// Resizes the CC0 photo textures for the web. Nothing is enlarged.
import sharp from 'sharp';
const S = 'assets-src/polyhaven', OUT = 'public/env';
const job = (src, name, w, q = 82, f = (s) => s) => f(sharp(`${S}/${src}`, { limitInputPixels: false })).resize(w, null, { withoutEnlargement: true, kernel: 'lanczos3' }).webp({ quality: q, smartSubsample: true }).toFile(`${OUT}/${name}.webp`);
/** Normal in RG, roughness (or brightness, for the rock grain) in B, packed into one picture: one fetch instead of two. */
const pack = async (id, name, w, luma = false) => {
  const n = await sharp(`${S}/${id}/nor_gl.jpg`).resize(w).removeAlpha().raw().toBuffer(), a = await sharp(`${S}/${id}/arm.jpg`).resize(w).removeAlpha().raw().toBuffer();
  const c = luma ? await sharp(`${S}/${id}/Diffuse.jpg`).resize(w).greyscale().raw().toBuffer({ resolveWithObject: true }) : null;
  for (let i = 0; i < w * w; i++) n[i * 3 + 2] = c ? c.data[i * c.info.channels] : a[i * 3 + 1];
  await sharp(n, { raw: { width: w, height: w, channels: 3 } }).webp({ quality: 88, smartSubsample: true }).toFile(`${OUT}/${name}.webp`);
};
const sky = 'kloofendal_48d_partly_cloudy_puresky/sky_full.jpg';
await Promise.all([
  job('rock_boulder_dry/Diffuse.jpg', 'rock', 2048), pack('rock_boulder_dry', 'rock-n', 2048, true),
  job('dense_sand/Diffuse.jpg', 'sand', 2048), pack('dense_sand', 'sand-n', 2048),
  pack('aerial_beach_01', 'dunes-n', 1024),
  job('palm_tree_bark/Diffuse.jpg', 'bark', 2048), pack('palm_tree_bark', 'bark-n', 2048),
  job(sky, 'sky', 4096, 90, (s) => s.extract({ left: Number(process.env.SKY_X ?? 2700), top: 860, width: 4096, height: 1190 })),
]);
console.log('photo textures done');
