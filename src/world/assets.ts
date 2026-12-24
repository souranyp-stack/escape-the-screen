import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';

/** One mesh of a scan, already in the scan's own space, with the pictures it is painted with. */
export interface Part { name: string; geometry: THREE.BufferGeometry; map: THREE.Texture; normal: THREE.Texture | null }
export type ModelName = 'cliff' | 'cliff-lo' | 'arch' | 'boulders' | 'boulders-lo' | 'trunk' | 'heart' | 'fern' | 'shrub' | 'weed' | 'stones' | 'branches';
export type MapName = 'waves' | 'caustics' | 'foam' | 'sky' | 'rock' | 'rock-n' | 'sand' | 'sand-n' | 'dunes-n' | 'bark' | 'bark-n';

const MODELS: ModelName[] = ['cliff', 'cliff-lo', 'arch', 'boulders', 'boulders-lo', 'trunk', 'heart', 'fern', 'shrub', 'weed', 'stones', 'branches'];
/** These come out of the generator facing +x; the picture they were made from looks down -z. */
const TRIPO = new Set<ModelName>(['cliff', 'cliff-lo', 'arch', 'boulders', 'boulders-lo', 'trunk']);
const COLOUR: MapName[] = ['sky', 'rock', 'sand', 'bark'];
const DATA: MapName[] = ['waves', 'caustics', 'foam', 'rock-n', 'sand-n', 'dunes-n', 'bark-n'];

export interface Assets { models: Record<ModelName, Part[]>; maps: Record<MapName, THREE.Texture>; dispose(): void }

/** Loads every scan and picture side by side. `aniso` keeps ground textures sharp at a low angle. */
export async function loadAssets(aniso: number, base = import.meta.env.BASE_URL): Promise<Assets> {
  const bitmaps = new THREE.ImageBitmapLoader();
  bitmaps.setOptions({ imageOrientation: 'flipY', premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  const maps = {} as Record<MapName, THREE.Texture>, models = {} as Record<ModelName, Part[]>;
  await Promise.all([
    ...[...COLOUR, ...DATA].map(async (n) => {
      const t = new THREE.Texture(await bitmaps.loadAsync(`${base}env/${n}.webp`));
      t.flipY = false; // already turned while decoding
      t.colorSpace = COLOUR.includes(n) ? THREE.SRGBColorSpace : THREE.NoColorSpace;
      t.wrapS = t.wrapT = n === 'sky' ? THREE.ClampToEdgeWrapping : THREE.RepeatWrapping;
      t.anisotropy = n === 'sky' ? 1 : aniso;
      t.needsUpdate = true;
      maps[n] = t;
    }),
    ...MODELS.map(async (n) => {
      const g = await gltf.loadAsync(`${base}models/${n}.glb`);
      g.scene.updateMatrixWorld(true);
      const parts: Part[] = [];
      g.scene.traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const m = o.material as THREE.MeshStandardMaterial;
        for (const t of [m.map, m.normalMap]) if (t) t.anisotropy = Math.min(aniso, 8);
        parts.push({ name: o.name, geometry: flatten(o.geometry, o.matrixWorld, TRIPO.has(n) ? -Math.PI / 2 : 0), map: m.map!, normal: m.normalMap });
        m.dispose();
      });
      models[n] = parts;
    }),
  ]);
  return {
    models, maps,
    dispose() {
      for (const t of Object.values(maps)) { (t.image as ImageBitmap).close?.(); t.dispose(); }
      for (const p of Object.values(models).flat()) { p.geometry.dispose(); p.map.dispose(); p.normal?.dispose(); }
    },
  };
}

/** Unpacks quantised attributes and bakes the node transform in, so instance matrices are all that is left. */
function flatten(src: THREE.BufferGeometry, world: THREE.Matrix4, turn: number): THREE.BufferGeometry {
  const g = new THREE.BufferGeometry();
  const float = (name: string, size: number): THREE.BufferAttribute => {
    const a = src.getAttribute(name), out = new Float32Array(a.count * size);
    for (let i = 0; i < a.count; i++) for (let k = 0; k < size; k++) out[i * size + k] = a.getComponent(i, k);
    return new THREE.BufferAttribute(out, size);
  };
  g.setAttribute('position', float('position', 3)); g.setAttribute('normal', float('normal', 3)); g.setAttribute('uv', float('uv', 2));
  g.setIndex(src.index);
  g.applyMatrix4(world);
  if (turn) g.rotateY(turn);
  g.computeBoundingBox();
  src.dispose();
  return g;
}

/** Fits a model to a width, stands it on y = 0 and centres it. Returns the matrix that does so. */
export function seat(g: THREE.BufferGeometry, width: number, axis: 'x' | 'y' = 'x'): THREE.Matrix4 {
  const b = g.boundingBox!, s = width / (b.max[axis] - b.min[axis]);
  return new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-(b.min.x + b.max.x) / 2, -b.min.y, -(b.min.z + b.max.z) / 2));
}
