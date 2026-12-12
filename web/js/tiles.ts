import * as THREE from 'three';
import type {Base, Manifest, Tile, TileData} from './world.ts';

export function openWorld() {
  const worker = new Worker(new URL('./world.worker.ts', import.meta.url), {type: 'module'});
  return new Promise<Base & {worker: Worker; manifest: Manifest}>((resolve, reject) => {
    worker.onerror = event => reject(Error(event.message));
    worker.onmessage = ({data}) => {
      if (data.error) return reject(Error(data.error));
      resolve({...data.base, worker, manifest: data.manifest});
    };
  });
}

// 同材质跨块共用，卸载只销毁本块独占的缓冲。
export function streamTiles(scene: THREE.Scene, worker: Worker, manifest: Manifest,
  materials: THREE.Material[], params: URLSearchParams) {
  const mobile = matchMedia('(pointer: coarse)').matches;
  const radius = THREE.MathUtils.clamp(Number(params.get('radius')) || (mobile ? 256 : 480), 192, 1600);
  const stats = { radius, active: 0, pending: 0, loaded: 0, released: 0, errors: 0 };
  const loaded = new Map<string, THREE.Mesh[]>();
  const pending = new Set<string>();
  const ready = new Map<string, TileData>();
  const failed = new Set<string>();
  let lastX = Infinity, lastZ = Infinity;

  worker.onmessage = ({data}) => {
    if (!pending.has(data.file)) return;
    if (data.error) {
      failed.add(data.file);
      pending.delete(data.file);
      stats.errors++;
      console.error('分块加载失败', data.file, data.error);
    } else ready.set(data.file, data);
  };
  worker.onerror = event => {
    stats.errors++;
    console.error('世界数据 Worker 错误', event.message);
    pending.clear();
  };

  function plan(x: number, z: number) {
    const size = manifest.size;
    const distance = ([i,j]: Tile) => Math.hypot(Math.max(i*size-x, x-(i+1)*size, 0),
      Math.max(j*size-z, z-(j+1)*size, 0));
    const requests: Tile[] = [];
    for (const tile of manifest.tiles) {
      const key = tile[2], d = distance(tile);
      if (d > radius + 128) {
        const meshes = loaded.get(key);
        if (meshes) {
          for (const m of meshes) { m.removeFromParent(); m.geometry.dispose(); }
          loaded.delete(key);
          stats.released++;
        }
        failed.delete(key);
      }
      if (d > radius) {
        pending.delete(key);
        ready.delete(key);
      } else if (!loaded.has(key) && !failed.has(key)) {
        pending.add(key);
        if (!ready.has(key)) requests.push(tile);
      }
    }
    worker.postMessage(requests.sort((a,b) => distance(a) - distance(b)));
  }
  function update({x, z}: THREE.Vector3) {
    if (Math.hypot(x - lastX, z - lastZ) > 32) {
      lastX = x; lastZ = z;
      plan(x, z);
    }
    const deadline = performance.now() + (mobile ? 2 : 4);
    for (const [file, {layers}] of ready) {
      const meshes: THREE.Mesh[] = [];
      layers.forEach((array, i) => {
        if (!array.length) return;
        const buf = new THREE.InterleavedBuffer(array, i === 0 ? 8 : 11);
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.InterleavedBufferAttribute(buf, 3, 0));
        g.setAttribute('normal', new THREE.InterleavedBufferAttribute(buf, 3, 3));
        g.setAttribute('uv', new THREE.InterleavedBufferAttribute(buf, 2, 6));
        if (i) g.setAttribute('color', new THREE.InterleavedBufferAttribute(buf, 3, 8));
        g.computeBoundingSphere();
        const mesh = new THREE.Mesh(g, materials[i]);
        mesh.receiveShadow=true;
        meshes.push(mesh);
        scene.add(mesh);
      });
      loaded.set(file, meshes);
      ready.delete(file);
      pending.delete(file);
      stats.loaded++;
      if (performance.now() >= deadline) break;
    }
    stats.active = loaded.size;
    stats.pending = pending.size;
  }
  return {update, stats};
}
