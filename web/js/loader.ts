import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// 单个静态地标内部合批，保留不同地标之间的视锥裁剪。
function batchLandmark(root) {
  root.updateMatrixWorld();
  const groups = new Map();
  root.traverseVisible(node => {
    if (!node.isMesh || node.children.length || node.isSkinnedMesh || node.isInstancedMesh ||
        node.morphTargetInfluences || Array.isArray(node.material) || node.material.transparent ||
        node.matrixWorld.determinant() <= 0) return;
    const g = node.geometry;
    const key = [node.material.id, !!g.index, ...Object.keys(g.attributes).sort()].join(',');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(node);
  });
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    const merged = mergeGeometries(group.map(node => node.geometry.clone().applyMatrix4(node.matrixWorld)));
    if (!merged) continue;
    root.add(new THREE.Mesh(merged, group[0].material));
    for (const node of group) node.removeFromParent();
  }
}

// 每次独立解析一份 GLB，资源不和其他地标或程序化城市共享。
function release(root) {
  root.removeFromParent();
  const resources = new Set<{dispose(): void}>();
  let bytes = 0;
  let reusable = true;
  root.traverse(node => {
    if (node.geometry) resources.add(node.geometry);
    if (node.isInstancedMesh || node.skeleton || node.morphTargetInfluences) reusable = false;
    if (node.isInstancedMesh) resources.add(node);
    if (node.skeleton) resources.add(node.skeleton);
    if (!node.material) return;
    for (const mat of [node.material].flat()) {
      resources.add(mat);
      for (const v of Object.values(mat)) if (v instanceof THREE.Texture) resources.add(v);
    }
  });
  for (const r of resources) {
    if (r instanceof THREE.BufferGeometry) {
      bytes += r.index?.array.byteLength || 0;
      for (const name of Object.keys(r.attributes)) bytes += r.getAttribute(name).array.byteLength;
    }
    r.dispose();
    if (r instanceof THREE.Texture) {
      reusable = false;
      if (r.image instanceof ImageBitmap) r.image.close();
    }
  }
  return reusable && bytes <= 8 * 1024 * 1024;
}

export function makeLandmarks(scene: THREE.Scene, ground: import("./world.ts").Ground, list: import("./world.ts").Landmark[]) {
  const loader = new GLTFLoader();
  const stats = { active: 0, pending: 0, loaded: 0, reused: 0, released: 0, errors: 0 };
  const entries = list.map(({ id, at: [x, z], rot = 0 }) => ({
    url: new URL(`models/${id}.glb`, document.baseURI),
    position: new THREE.Vector3(x, ground.groundY(x, z), z),
    yaw: THREE.MathUtils.degToRad(rot), distance: Infinity, failed: false,
    root: null as THREE.Group | null, request: null as AbortController | null,
  }));
  let inflight = 0;
  // 仅留最近一个小型无纹理地标的 CPU 副本。Three.js 会在重新入场时上传已释放的缓冲。
  let cached = null;
  async function load(e: typeof entries[number]) {
    const request = e.request = new AbortController();
    inflight++;
    try {
      const res = await fetch(e.url, { signal: request.signal });
      if (!res.ok) throw Error('HTTP ' + res.status);
      const gltf = await loader.parseAsync(await res.arrayBuffer(), new URL('.', e.url).href);
      // 解码期间可能已传送，不能把过期结果重新挂回场景。
      if (request.signal.aborted) return release(gltf.scene);
      if (!gltf.animations.length) batchLandmark(gltf.scene);
      e.root = gltf.scene;
      e.root.position.copy(e.position);
      e.root.rotation.y = e.yaw;
      scene.add(e.root);
      stats.loaded++;
      stats.active++;
    } catch (error) {
      if (!request.signal.aborted) {
        e.failed = true;
        stats.errors++;
        console.error('地标加载失败', e.url.href, error);
      }
    } finally {
      inflight--;
      e.request = null;
    }
  }
  const sphere = new THREE.Sphere();
  function update(position: THREE.Vector3, frustum: THREE.Frustum) {
    const queue = [];
    for (const e of entries) {
      e.distance = position.distanceTo(e.position);
      const keep = !!(e.root || e.request);
      // 近处转身前预取，远处只加载视野内地标。扩大退出范围，避免边缘反复请求。
      sphere.set(e.position, keep ? 120 : 48);
      const wanted = e.distance < (keep ? 300 : 180) ||
        (e.distance < (keep ? 2500 : 2000) && frustum.intersectsSphere(sphere));
      if (!wanted) {
        e.request?.abort();
        e.failed = false;
        if (e.root) {
          if (release(e.root)) cached = { entry: e, root: e.root };
          e.root = null;
          stats.active--;
          stats.released++;
        }
      } else if (cached?.entry === e) {
        e.root = cached.root;
        cached = null;
        scene.add(e.root);
        stats.reused++;
        stats.active++;
      } else if (!e.root && !e.request && !e.failed) queue.push(e);
    }
    stats.pending = queue.length + inflight;
    queue.sort((a, b) => a.distance - b.distance);
    for (const e of queue) {
      if (inflight >= 2) break;
      load(e);
    }
  }
  return { update, stats };
}
