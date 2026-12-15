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

// 按 120 米网格中的建筑数量划定城区，再外扩一圈。
export function makeTownMask(osm: import("./world.ts").World, minBuildings = 3) {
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
    if (v < minBuildings) continue;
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
      const patch = vnoise(wx / 115, wz / 115);
      const high = THREE.MathUtils.smoothstep(h[i], 118, 196);
      c.setHSL(.21 + .085*patch + .164*high, .37, .41 - .137*high + .12*(patch-.5),THREE.SRGBColorSpace);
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
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: .96, map: groundDetailTexture() });
  // 真地形一格约 30 米。保留顶点与三角面，用同一张平铺纹理补出林带、石灰岩溶沟和田埂。
  material.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec4 vLand;\n' + shader.vertexShader.replace('#include <begin_vertex>', `
      #include <begin_vertex>
      vLand = vec4(position, 1.0-normal.y);
    `);
    shader.fragmentShader = 'varying vec4 vLand;\n' + shader.fragmentShader.replace('#include <color_fragment>', `
      #include <color_fragment>
      vec2 p = vLand.xz;
      float clump = (texture2D(map, p/245.0).r-.86)*6.;
      vec2 furrow = p*.0065 + vec2(.23,-.17)*clump*.055 + vLand.y*vec2(.001,.0007);
      float rib = (texture2D(map, furrow).r-.86)*6.;
      float limestone = smoothstep(.22,.4,vLand.w+clump*.09+rib*.083);
      vec3 cliff = mix(vec3(.055,.099,.091),vec3(.311,.323,.255),smoothstep(-.3,.52,rib+.22*clump));
      diffuseColor.rgb *= clamp(1.+clump*.52+rib*.25,.51,1.45);
      diffuseColor.rgb = mix(diffuseColor.rgb,cliff,limestone);
      float fields = (1.-smoothstep(119.,138.,vLand.y))*(1.-smoothstep(.003,.034,vLand.w));
      vec2 plot = mat2(.84,.54,-.54,.84)*p/vec2(36.,61.);
      plot += sin(plot.yx*.61)*.22;
      float crop = textureLod(map,(floor(plot)+.5)/32.,1.).r;
      vec2 edge = abs(fract(plot)-.5);
      float border = smoothstep(.45,.5,max(edge.x,edge.y));
      vec3 rice = mix(vec3(.079,.185,.078),vec3(.342,.322,.108),smoothstep(.798,.93,crop));
      diffuseColor.rgb = mix(diffuseColor.rgb,rice*(1.+clump*.24-border*.45),fields*.64);
    `);
  };
  return new THREE.Mesh(g, material);
}
