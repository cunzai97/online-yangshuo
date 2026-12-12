import * as THREE from 'three';

export const hash = (n: number) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

// 确定性随机数(贴图/布局必须可复现, 否则每次刷新街景都不一样)
export function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6D2B79F5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const cv = document.createElement('canvas');
  cv.width = w; cv.height = h;
  return [cv, cv.getContext('2d')];
}

export function canvasTexture(cv: HTMLCanvasElement, { repeat = true, aniso = 8 } = {}) {
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = repeat ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = aniso;
  return t;
}

// 往三角形包里塞一个三角形, 法线按顶点顺序叉乘得出
export function pushTri(bag, p1, p2, p3, uv1, uv2, uv3) {
  const ux = p2[0] - p1[0], uy = p2[1] - p1[1], uz = p2[2] - p1[2];
  const vx = p3[0] - p1[0], vy = p3[1] - p1[1], vz = p3[2] - p1[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const l = Math.hypot(nx, ny, nz) || 1;
  nx /= l; ny /= l; nz /= l;
  bag.pos.push(...p1, ...p2, ...p3);
  bag.uv.push(...uv1, ...uv2, ...uv3);
  bag.nor.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
}

// 保证三角形朝上(屋面/路面)
export function pushTriUp(bag, p1, p2, p3, uv1, uv2, uv3) {
  const ny = (p2[2] - p1[2]) * (p3[0] - p1[0]) - (p2[0] - p1[0]) * (p3[2] - p1[2]);
  if (ny >= 0) pushTri(bag, p1, p2, p3, uv1, uv2, uv3);
  else pushTri(bag, p1, p3, p2, uv1, uv3, uv2);
}

export function mkMesh(bag, mat: THREE.Material) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(bag.pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(bag.uv, 2));
  if (bag.col) g.setAttribute('color', new THREE.Float32BufferAttribute(bag.col, 3));
  if (bag.nor) g.setAttribute('normal', new THREE.Float32BufferAttribute(bag.nor, 3));
  else g.computeVertexNormals();
  return new THREE.Mesh(g, mat);
}

// 把几个几何体按各自变换烘成一个带顶点色的几何体(没有 BufferGeometryUtils, 自己拼)
export function mergeGeos(list: {geo: THREE.BufferGeometry; m?: THREE.Matrix4; c?: number[]}[]) {
  const pos = [], nor = [], col = [], index = [];
  for (const { geo, m, c = [1, 1, 1] } of list) {
    const g = geo.clone();
    if (m) g.applyMatrix4(m);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    const offset = pos.length / 3;
    for (let i = 0; i < (g.index?.count ?? p.length / 3); i++) {
      index.push(offset + (g.index ? g.index.getX(i) : i));
    }
    for (let i = 0; i < p.length; i += 3) {
      pos.push(p[i], p[i + 1], p[i + 2]);
      nor.push(n[i], n[i + 1], n[i + 2]);
      col.push(c[0], c[1], c[2]);
    }
  }
  const out = new THREE.BufferGeometry();
  out.setIndex(index);
  out.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  out.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  out.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return out;
}
