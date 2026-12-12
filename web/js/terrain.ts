import * as THREE from 'three';
import { hash, lerp } from './util.ts';
import { groundDetailTexture } from './textures.ts';

// 地面高程唯一真源: 与地形网格完全一致的三角形插值(对角线 b-d), 路面/建筑/行人/玩家都用它
export function makeGround(t: import("./world.ts").Terrain) {
  const { cols, rows, h, size_m } = t;
  const dx = size_m.x / (cols - 1), dz = size_m.z / (rows - 1);
  const sampler = (arr) => (x, z) => {
    const fx = x / dx, fz = (z + size_m.z) / dz;
    let ci = Math.floor(fx), r = Math.floor(fz);
    if (ci < 0) ci = 0; else if (ci > cols - 2) ci = cols - 2;
    if (r < 0) r = 0; else if (r > rows - 2) r = rows - 2;
    let u = fx - ci, v = fz - r;
    if (u < 0) u = 0; else if (u > 1) u = 1;
    if (v < 0) v = 0; else if (v > 1) v = 1;
    const i = r * cols + ci;
    const a = arr[i], b = arr[i + 1], d = arr[i + cols], e = arr[i + cols + 1];
    return (u + v <= 1) ? a + (b - a) * u + (d - a) * v : e + (d - e) * (1 - u) + (b - e) * (1 - v);
  };
  const groundY = sampler(h);
  // h0 = 河道下切前的原始地面: 桥/堤要按原始地形铺, 否则路面会被拽进水里
  const h0 = t.h0 || h;
  return { cols, rows, h, h0, dx, dz, groundY, groundY0: sampler(h0) };
}

// 城区判定: 120m 网格里建筑数 >= 3 的格子(再外扩一圈), 用来决定人行道/行道树/路灯
export function makeTownMask(osm: import("./world.ts").World) {
  const C = 120;
  const cnt = new Map();
  for (const b of osm.buildings) {
    let cx = 0, cz = 0;
    for (const [x, z] of b.p) { cx += x; cz += z; }
    const k = Math.floor(cx / b.p.length / C) + ',' + Math.floor(cz / b.p.length / C);
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  const town = new Set();
  for (const [k, v] of cnt) {
    if (v < 3) continue;
    const [gx, gz] = k.split(',').map(Number);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) town.add((gx + i) + ',' + (gz + j));
  }
  return (x, z) => town.has(Math.floor(x / C) + ',' + Math.floor(z / C));
}

function vnoise(x, z) {
  const xi = Math.floor(x), zi = Math.floor(z);
  const xf = x - xi, zf = z - zi;
  const a = hash(xi * 13.7 + zi * 71.3), b = hash((xi + 1) * 13.7 + zi * 71.3);
  const c = hash(xi * 13.7 + (zi + 1) * 71.3), d = hash((xi + 1) * 13.7 + (zi + 1) * 71.3);
  const u = xf * xf * (3 - 2 * xf), v = zf * zf * (3 - 2 * zf);
  return lerp(lerp(a, b, u), lerp(c, d, u), v);
}

export function buildTerrain(t: import("./world.ts").Terrain, ground: import("./world.ts").Ground) {
  const { cols, rows, h, dx, dz } = ground;
  const pos = new Float32Array(cols * rows * 3), col = new Float32Array(cols * rows * 3);
  const uv = new Float32Array(cols * rows * 2);
  const c = new THREE.Color();
  for (let r = 0; r < rows; r++) {
    for (let ci = 0; ci < cols; ci++) {
      const i = r * cols + ci;
      const wx = ci * dx, wz = -t.size_m.z + r * dz;
      pos[i * 3] = wx; pos[i * 3 + 1] = h[i]; pos[i * 3 + 2] = wz;
      uv[i * 2] = wx / 6; uv[i * 2 + 1] = wz / 6;
      const hR = h[r * cols + Math.min(ci + 1, cols - 1)], hD = h[Math.min(r + 1, rows - 1) * cols + ci];
      const slope = Math.max(Math.abs(hR - h[i]), Math.abs(hD - h[i])) / Math.min(dx, dz);
      const n1 = vnoise(wx / 90, wz / 90), n2 = vnoise(wx / 23 + 40, wz / 23 + 17);
      const v = (n2 - 0.5) * 0.06;
      if (slope > 0.85) c.setHSL(0.09, 0.10, 0.40 + v);                 // 裸岩
      else if (slope > 0.45) c.setHSL(0.24, 0.32, 0.27 + v);            // 灌木坡
      else if (h[i] < 135) {
        // 平坝: 农田拼块
        const f = vnoise(wx / 160 + 7, wz / 160 + 3);
        if (f > 0.62) c.setHSL(0.13, 0.42, 0.40 + v);                    // 稻田/旱地
        else if (f > 0.34) c.setHSL(0.21, 0.40, 0.33 + v);
        else c.setHSL(0.26, 0.36, 0.30 + v);
      } else c.setHSL(0.25 + (n1 - 0.5) * 0.05, 0.36, 0.28 + v);        // 林地
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
  }
  const idx = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let ci = 0; ci < cols - 1; ci++) {
      const a = r * cols + ci, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.96, map: groundDetailTexture() }));
}
