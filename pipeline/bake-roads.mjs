// 与浏览器共用路段剖面算法。只在离线阶段生成需要分块的高密度三角形。
import { readFileSync, writeFileSync } from 'node:fs';
import { prepareRoads } from '../web/js/roads.ts';
import { makeGround } from '../web/js/terrain.ts';
import { vehicleSites } from '../web/js/street.ts';

const read = name => JSON.parse(readFileSync('web/world/' + name + '.json', 'utf8'));
const osm = read('osm');
const content = read('content');
const SHOP_DEPTH = 10;

function dSeg(x, z, [ax, az, bx, bz]) {
  const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
  return Math.hypot(ax + dx * t - x, az + dz * t - z);
}

function supplement() {
  // 手模场景需要净空: 内容放置点半径内的建筑(真实+补楼)剔除, 否则牌坊糊在楼群里
  const keep = content.map((e) => [e.at[0], e.at[1], 16]);
  if (keep.length) {
    osm.buildings = osm.buildings.filter((b) => !keep.some(([kx, kz, r]) =>
      b.p.some(([x, z]) => (x - kx) ** 2 + (z - kz) ** 2 < r * r)));
  }

  // 西街门面楼: OSM 真实建筑沿步行街稀疏, 沿西街步行街中心线按退线补一排铺面块(city.js 渲染成西街立面)
  {
    const rnd = (k) => { const s = Math.sin(k * 127.1) * 43758.5453; return s - Math.floor(s); };
    const xjRoadSeg = [];
    for (const rd of osm.roads || []) {
      if (rd.n !== '西街' || !rd.p || rd.p.length < 2) continue;
      for (let i = 0; i < rd.p.length - 1; i++) xjRoadSeg.push([rd.p[i][0], rd.p[i][2], rd.p[i + 1][0], rd.p[i + 1][2]]);
    }
    let sb = 0;
    for (const l of osm.ped || []) {
      if (!l || l.length < 2) continue;
      let isXj = false;
      for (let i = 0; i < l.length - 1 && !isXj; i++) {
        for (const s of xjRoadSeg) if (dSeg(l[i][0], l[i][2], s) < 8) { isXj = true; break; }
      }
      if (!isXj) continue;
      for (let i = 0; i < l.length - 1; i++) {
        const ax = l[i][0], az = l[i][2], bx = l[i + 1][0], bz = l[i + 1][2];
        const seg = Math.hypot(bx - ax, bz - az);
        if (seg < 4) continue;
        const tx = (bx - ax) / seg, tz = (bz - az) / seg, nx = -tz, nz = tx;
        for (let d = 5; d < seg - 4; d += 10) {
          const x = ax + tx * d, z = az + tz * d;
          if (content.some((e) => (e.at[0] - x) ** 2 + (e.at[1] - z) ** 2 < 324)) continue;
          let near = false;
          for (const b of osm.buildings) {
            let cx = 0, cz = 0;
            for (const [px, pz] of b.p) { cx += px; cz += pz; }
            cx /= b.p.length; cz /= b.p.length;
            if ((cx - x) ** 2 + (cz - z) ** 2 < 81) { near = true; break; }
          }
          if (near) continue;
          for (const sg of [1, -1]) {
            const o = sg * 6.0, dep = sg * SHOP_DEPTH;
            const c1 = [x + nx * o - tx * 4.6, z + nz * o - tz * 4.6];
            const c2 = [x + nx * o + tx * 4.6, z + nz * o + tz * 4.6];
            osm.buildings.push({
              p: [c1, c2, [c2[0] + nx * dep, c2[1] + nz * dep], [c1[0] + nx * dep, c1[1] + nz * dep]],
              h: 8.5 + rnd(sb++ * 1.7) * 5, shop: 1, z: 3,
            });

          }
        }
      }
    }
  }

}
supplement();
const out = process.argv[2];
const ground = makeGround(read('terrain'));
const roads = prepareRoads(osm, ground, true);
// 步行街的路基保留了原地形，窄于地形网格的溪流经平滑后可能悬在上面。
// 只校正与路面或沿街铺面相交的断面，给断面间的地形起伏留 30 厘米。
const streets = roads.segs.filter(s => s.ped);
for (const { L, R, C, w } of osm.rivers) {
  if (w >= Math.min(ground.dx, ground.dz)) continue;
  for (const [i, [x, z, y]] of C.entries()) {
    if (!streets.some(s => dSeg(x, z, [s.x0, s.z0, s.x1, s.z1]) <= s.omax + w / 2 + SHOP_DEPTH)) continue;
    const floor = Math.min(...[L[i], C[i], R[i]].map(([u, v]) => ground.groundY0(u, v)));
    L[i][2] = C[i][2] = R[i][2] = Math.min(y, floor - 0.30);
  }
}
osm.vehicles = vehicleSites(osm, roads);
writeFileSync(out + '/city.json', JSON.stringify(osm));
const { walk, curb, mark } = roads;
for (const [name, bag] of Object.entries({walk, curb, mark})) {
  const stride = bag.col ? 11 : 8;
  const data = new Float32Array(bag.pos.length / 3 * stride);
  for (let i = 0, j = 0; i < bag.pos.length / 3; i++) {
    for (const attr of ['pos', 'nor', 'uv', 'col']) {
      if (!bag[attr]) continue;
      const width = attr === 'uv' ? 2 : 3;
      for (let k = 0; k < width; k++) data[j++] = bag[attr][i * width + k];
    }
  }
  writeFileSync(out + '/' + name, data);
}
