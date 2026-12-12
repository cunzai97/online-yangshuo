import * as THREE from 'three';
import { mergeGeos, makeCanvas, canvasTexture } from './util.ts';

// 只注册世界坐标下的静态物件。按格裁剪，按材质批量画，避免每个格子都增加一次 draw call。
export function makeVisibility(scene: THREE.Scene) {
  const frustum = new THREE.Frustum(), vp = new THREE.Matrix4();
  const batches = [];

  function cellAt(grid, size, x, z) {
    const key = Math.floor(x / size) + ',' + Math.floor(z / size);
    let cell = grid.get(key);
    if (!cell) {
      cell = { box: new THREE.Box3(), ids: [] };
      grid.set(key, cell);
    }
    return cell;
  }

  function upload(attribute, count, offset = 0) {
    attribute.clearUpdateRanges();
    attribute.addUpdateRange(offset * attribute.itemSize, count * attribute.itemSize);
    attribute.needsUpdate = true;
  }

  // 只有可见格子或细节层发生变化才重填缓冲。切换距离留 8m 回差，避免临界点抖动。
  function select(cells, mesh, position?: THREE.Vector3, distant?: THREE.InstancedMesh, range?: number) {
    let changed = false;
    for (const cell of cells) {
      let target = null;
      // 镜头外的近处屋檐和树也会把阴影投进画面。
      if (frustum.intersectsBox(cell.box) || (shadows && mesh.castShadow && cell.box.distanceToPoint(eye)<24)) {
        if (range) {
          if (cell.box.distanceToPoint(position) < range + (cell.target ? 8 : 0)) target = mesh;
        } else {
          const distance = cell.target === distant ? 32 : 40;
          target = distant && cell.box.distanceToPoint(position) > distance ? distant : mesh;
        }
      }
      if (cell.target !== target) {
        cell.target = target;
        changed = true;
      }
    }
    return changed;
  }

  // 建筑、路面在 CPU 侧按格整理。每种材质只用一个可复用的显存缓冲区。
  function streamSurface(mesh, cells) {
    const source = mesh.geometry;
    source.computeBoundingSphere();
    const sphere = source.boundingSphere;
    const total = source.attributes.position.count;
    const names = Object.keys(source.attributes);
    for (const cell of cells) {
      cell.count = cell.ids.length;
      cell.data = {};
      for (const name of names) {
        const attr = source.attributes[name];
        const packed = new THREE.BufferAttribute(new Float32Array(cell.count * attr.itemSize), attr.itemSize);
        for (let i = 0; i < cell.count; i++) packed.copyAt(i, attr, cell.ids[i]);
        cell.data[name] = packed;
      }
      cell.ids = null;
    }
    mesh.frustumCulled = false;
    mesh.geometry = new THREE.BufferGeometry();
    let capacity = 0, used = 0, hidden = 0;
    function allocate(count) {
      mesh.geometry.dispose();
      const g = mesh.geometry = new THREE.BufferGeometry();
      g.boundingSphere = sphere;
      capacity = Math.min(total, Math.ceil(count * 1.25));
      if (!capacity) return;
      for (const name of names) {
        const size = cells[0].data[name].itemSize;
        g.setAttribute(name, new THREE.BufferAttribute(new Float32Array(capacity * size), size)
          .setUsage(THREE.DynamicDrawUsage));
      }
      const Index = capacity >= 65535 ? Uint32Array : Uint16Array;
      g.setIndex(new THREE.BufferAttribute(new Index(capacity), 1).setUsage(THREE.DynamicDrawUsage));
    }
    batches.push(() => {
      const changed = select(cells, mesh);
      if (!changed && hidden !== 1) return;
      let count = 0, missing = 0;
      for (const c of cells) {
        if (!c.target) continue;
        count += c.count;
        if (c.offset == null) missing += c.count;
      }
      mesh.visible = count > 0;
      if (!count) {
        if (++hidden === 2 && capacity) {
          allocate(0);
          // 只释放当前表面独占的贴图，共享木料可能正被别的店面使用。
          const m=mesh.material;
          for (const tex of new Set([m.map,m.emissiveMap,m.normalMap,m.roughnessMap,m.aoMap])) {
            if (tex instanceof THREE.Texture && !tex.userData.shared) tex.dispose();
          }
        }
        return;
      }
      hidden = 0;
      // 优先复用驻留格子，尾部放不下时压实，低于半满时归还多余空间。
      const resize = count > capacity || count * 2 < capacity;
      if (resize || used + missing > capacity) {
        used = 0;
        for (const c of cells) c.offset = null;
      }
      if (resize) allocate(count);
      const { attributes, index } = mesh.geometry;
      const start = used;
      let n = 0;
      for (const c of cells) {
        if (!c.target) continue;
        if (c.offset == null) {
          c.offset = used;
          for (const name of names) {
            const attr = attributes[name];
            attr.array.set(c.data[name].array, used * attr.itemSize);
          }
          used += c.count;
        }
        for (let j = 0; j < c.count; j++) index.array[n++] = c.offset + j;
      }
      if (used > start) for (const name of names) upload(attributes[name], used - start, start);
      mesh.geometry.setDrawRange(0, n);
      upload(index, n);
    });
  }

  // 地形共享格点，保留索引网格。建筑、路面按完整三角形分格，不改变碰撞数据。
  function surface(mesh, size = 256) {
    const g = mesh.geometry, pos = g.attributes.position;
    const count = g.index?.count ?? pos.count;
    const grid = new Map(), point = new THREE.Vector3();
    for (let i = 0; i < count; i += 3) {
      const first = g.index ? g.index.getX(i) : i;
      const cell = cellAt(grid, size, pos.getX(first), pos.getZ(first));
      for (let j = i; j < i + 3; j++) {
        const id = g.index ? g.index.getX(j) : j;
        cell.ids.push(id);
        cell.box.expandByPoint(point.fromBufferAttribute(pos, id));
      }
    }
    const cells = [...grid.values()];
    if (!g.index) return streamSurface(mesh, cells);
    const Index = pos.count >= 65535 ? Uint32Array : Uint16Array;
    for (const cell of cells) cell.ids = new Index(cell.ids);
    const index = new THREE.BufferAttribute(new Index(count), 1).setUsage(THREE.DynamicDrawUsage);
    g.setIndex(index);
    batches.push(() => {
      if (!select(cells, mesh)) return;
      let n = 0;
      for (const cell of cells) {
        if (!cell.target) continue;
        index.array.set(cell.ids, n);
        n += cell.ids.length;
      }
      g.setDrawRange(0, n);
      if (n) upload(index, n);
    });
  }

  function track(mesh: THREE.InstancedMesh, size = 128, distant: THREE.InstancedMesh | null = null, range = 0) {
    if (!mesh.count) return;
    const matrices = mesh.instanceMatrix.clone();
    const colors = mesh.instanceColor?.clone();
    const grid = new Map();
    const m = new THREE.Matrix4(), bounds = new THREE.Box3();
    mesh.geometry.computeBoundingBox();
    for (let i = 0; i < mesh.count; i++) {
      mesh.getMatrixAt(i, m);
      const cell = cellAt(grid, size, m.elements[12], m.elements[14]);
      // 用完整几何范围，跨格的树冠、阳台等不能在视野边缘消失。
      cell.box.union(bounds.copy(mesh.geometry.boundingBox).applyMatrix4(m));
      cell.ids.push(i);
    }
    const cells = [...grid.values()];
    const levels = distant ? [mesh, distant] : [mesh];
    for (const level of levels) {
      level.frustumCulled = false;
      level.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      level.instanceColor?.setUsage(THREE.DynamicDrawUsage);
    }
    batches.push(position => {
      if (!select(cells, mesh, position, distant, range)) return;
      for (const level of levels) level.count = 0;
      for (const { target, ids } of cells) {
        if (!target) continue;
        for (const i of ids) {
          target.instanceMatrix.copyAt(target.count, matrices, i);
          if (colors) target.instanceColor.copyAt(target.count, colors, i);
          target.count++;
        }
      }
      for (const level of levels) {
        if (range) level.visible = level.count > 0;
        if (!level.count) continue;
        upload(level.instanceMatrix, level.count);
        if (level.instanceColor) upload(level.instanceColor, level.count);
      }
    });
  }

  // 灯芯向上下两端变暗，避开挂绳和铜盖。远近几何按相同的灯体高度取样。
  function lanterns(mesh: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshStandardMaterial>, radius: number, heightScale: number, color: number[]) {
    if (!mesh.count) return;
    const geo = new THREE.IcosahedronGeometry(radius).scale(1, heightScale, 1);
    const low = new THREE.InstancedMesh(mergeGeos([{ geo, c: color }]), mesh.material, mesh.count);
    const [cv, ctx] = makeCanvas(4, 128);
    const light = ctx.createLinearGradient(0, 0, 0, 128);
    for (const [y, hex] of [[0, '#000'], [0.11, '#711205'], [0.5, '#ff9550'], [0.89, '#711205'], [1, '#000']] as const) {
      light.addColorStop(y, hex);
    }
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, 4, 128);
    ctx.fillStyle = '#88200d';
    for (let y = 18; y < 116; y += 9) ctx.fillRect(0, y, 4, 1);
    mesh.material.emissive.setRGB(1, 0.6, 0.15);
    mesh.material.emissiveMap = canvasTexture(cv, { repeat: false, aniso: 1 });
    for (const g of [mesh.geometry, low.geometry]) {
      const pos = g.attributes.position;
      const uv = new THREE.BufferAttribute(new Float32Array(pos.count * 2), 2);
      for (let i = 0; i < pos.count; i++) uv.setXY(i, 0.5, 0.5 + pos.getY(i) / (2 * radius * heightScale));
      g.setAttribute('uv', uv);
    }
    scene.add(low);
    track(mesh, 12, low);
  }

  const eye=new THREE.Vector3();
  let shadows=false;
  function update(camera: THREE.PerspectiveCamera, castShadows:boolean) {
    shadows=castShadows;
    eye.copy(camera.position);
    camera.updateMatrixWorld();
    frustum.setFromProjectionMatrix(vp.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    for (const batch of batches) batch(camera.position);
    return frustum;
  }

  return { surface, track, lanterns, update };
}
