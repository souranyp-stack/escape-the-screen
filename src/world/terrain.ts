import * as THREE from 'three';
import { seeded, valueNoise2 } from '../core/random';

/** Terrain covers this patch of lagoon space. y = 0 is the waterline. */
export const DOMAIN = { x: -16, z: -27.5, w: 28, d: 28 } as const;
const N = 512;

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(Math.max((v - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};
const smax = (a: number, b: number, k: number) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.max(a, b) + h * h * k * 0.25;
};

export interface Terrain {
  /** Red = height, green = metres inland. The rocks are added on the GPU, see Lagoon.bakePlan(). */
  texture: THREE.DataTexture;
  height(x: number, z: number): number;
  inland(x: number, z: number): number;
  /** Where the waterline crosses this z. */
  shoreX(z: number): number;
}

/** A crescent beach: it fills the front left corner, curves away under the cliffs and round a small cove behind. */
export function createTerrain(): Terrain {
  const n1 = valueNoise2(5601), n2 = valueNoise2(5602);

  // Waterline read off the reference picture and put back into metres. Pairs of z and x.
  const SHORE = [[1, 0.55], [0, 0.42], [-1.5, 0.12], [-3.2, -0.42], [-5.5, -1.35], [-8.5, -2.35], [-11.5, -3.0], [-14.5, -2.7], [-17, -1.6], [-30, -1.0]] as const;
  const shoreX = (z: number) => {
    let i = 0; while (i < SHORE.length - 2 && z < SHORE[i + 1]![0]) i++;
    const a = SHORE[i]!, b = SHORE[i + 1]!, t = smooth(0, 1, (z - a[0]) / (b[0] - a[0]));
    return a[1] + (b[1] - a[1]) * (t * 0.5 + ((z - a[0]) / (b[0] - a[0])) * 0.5) + 0.16 * n1(z * 0.5, 3.1) + 0.05 * n1(z * 1.7, 9.4);
  };
  const inland = (x: number, z: number): number => {
    const left = (shoreX(z) - x) * 0.84;
    const back = Math.min(-z - 18.2 + 0.5 * n1(x * 0.4, 5.5), 4.4 - x + 0.4 * n1(z * 0.4, 8.5));
    return smax(left, back, 2.4);
  };
  const height = (x: number, z: number): number => {
    const s = inland(x, z);
    if (s > 0) {
      const rise = 0.092 * s + 0.75 * (1 - Math.exp(-(s ** 1.7) * 0.075));
      // The sand settles down to the lip of the sill, so the frame never cuts through a bank of it.
      const front = 0.02 + 0.98 * smooth(0.25, -3.4, z);
      return (rise + smooth(0.5, 2.4, s) * (0.075 * n1(x * 0.8, z * 0.8) + 0.028 * n2(x * 2.3, z * 2.3))) * front + 0.03 * smooth(-1.6, 0, z) * smooth(0, 0.5, s);
    }
    const d = -s;
    return -0.095 * d - 0.50 * (1 - Math.exp(-(d ** 1.5) * 0.28)) - 1.9 * smooth(3.2, 13, d + Math.max(0, -z - 6) * 0.35)
      + smooth(0.3, 1.6, d) * 0.055 * n1(x * 0.8 + 7, z * 0.8);
  };

  const data = new Uint16Array(N * N * 4);
  for (let j = 0; j < N; j++) {
    const z = DOMAIN.z + ((j + 0.5) / N) * DOMAIN.d;
    for (let i = 0; i < N; i++) {
      const x = DOMAIN.x + ((i + 0.5) / N) * DOMAIN.w, k = (j * N + i) * 4;
      data[k] = THREE.DataUtils.toHalfFloat(height(x, z)); data[k + 1] = THREE.DataUtils.toHalfFloat(inland(x, z));
    }
  }
  const texture = new THREE.DataTexture(data, N, N, THREE.RGBAFormat, THREE.HalfFloatType);
  texture.minFilter = texture.magFilter = THREE.LinearFilter;
  texture.wrapS = texture.wrapT = THREE.ClampToEdgeWrapping;
  texture.needsUpdate = true;

  return { texture, height, inland, shoreX };
}

/** 256 x 256 random lattice with each texel holding its own value and its three neighbours'. */
export function createNoiseLattice(): THREE.DataTexture {
  const n = 256, rnd = seeded(5610);
  const v = Uint8Array.from({ length: n * n }, () => Math.floor(rnd() * 256));
  const data = new Uint8Array(n * n * 4);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
    const k = (j * n + i) * 4, i1 = (i + 1) % n, j1 = (j + 1) % n;
    data[k] = v[j * n + i]!; data[k + 1] = v[j * n + i1]!; data[k + 2] = v[j1 * n + i]!; data[k + 3] = v[j1 * n + i1]!;
  }
  const t = new THREE.DataTexture(data, n, n, THREE.RGBAFormat);
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.needsUpdate = true;
  return t;
}
