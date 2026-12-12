import * as THREE from 'three';
import { shopfront } from './shopfront.ts';
import { roofTiles } from './finishes.ts';
import { hash, clamp, pushTri, pushTriUp, mkMesh, mergeGeos } from './util.ts';
import {
  PITCH, FLOORH, SHOPH, CELL_AC, CELL_BALCONY,
  facadeAtlas, shopTexture, signTexture, roofFlatTexture, concreteTexture, railTexture, awningTexture,
} from './textures.ts';

const FAC_STYLES = 7, SHOP_STYLES = 18, SIGN_STYLES = 8;
// 与 shopfront 的八类门面一一对应，复用米粉、啤酒鱼、客栈和咖啡灯箱。
const WEST_SIGNS = [1, 8, 0, 2, 7, 9, 10, 11];
const BAYS = 4, FLOORS = 4;

// 竖直墙四边形: front=true 表示 (A,B,C) 从外侧看是逆时针
function wallQuad(bag, ax, az, bx, bz, y0, y1, ua, ub, v0, v1, nx, nz, c0, c1, front, rgb?: number[]) {
  const A = [ax, y0, az], B = [bx, y0, bz], C = [bx, y1, bz], D = [ax, y1, az];
  const uvA = [ua, v0], uvB = [ub, v0], uvC = [ub, v1], uvD = [ua, v1];
  const put = (p, uv, c) => {
    bag.pos.push(p[0], p[1], p[2]); bag.uv.push(uv[0], uv[1]); bag.nor.push(nx, 0, nz);
    if (bag.col) bag.col.push(rgb ? c * rgb[0] : c, rgb ? c * rgb[1] : c, rgb ? c * rgb[2] : c);
  };
  if (front) { put(A, uvA, c0); put(B, uvB, c0); put(C, uvC, c1); put(A, uvA, c0); put(C, uvC, c1); put(D, uvD, c1); }
  else { put(A, uvA, c0); put(C, uvC, c1); put(B, uvB, c0); put(A, uvA, c0); put(D, uvD, c1); put(C, uvC, c1); }
}

export function buildCity(osm: import("./world.ts").World, ground: import("./world.ts").Ground, shops:import('./shopSites.ts').Site[]) {
  const { groundY } = ground;
  const atlases = Array.from({ length: FAC_STYLES }, (_, i) => facadeAtlas(i));
  const fac = Array.from({ length: FAC_STYLES }, () => ({ pos: [], uv: [], nor: [], col: [] }));
  const fronts: import("./world.ts").Front[] = [];
  const shp = Array.from({ length: SHOP_STYLES + WEST_SIGNS.length }, () => ({ pos: [], uv: [], nor: [] }));
  const flat = { pos: [], uv: [], nor: [] };
  const tile = { pos: [], uv: [], nor: [] };
  const plain = { pos: [], uv: [], nor: [], col: [] };
  const ac = [], awn = [], sign = [], balc = [], rail = [], tanks = [], solars = [], sheds = [], eaveLan = [];

  // 西街门面: 贴近西街折线的楼走西街立面/门面(青砖+红漆木+密招牌+檐下灯笼)
  const xjSegs = [];
  for (const rd of osm.roads || []) {
    if (rd.n !== '西街' || !rd.p || rd.p.length < 2) continue;
    for (let i = 0; i < rd.p.length - 1; i++) xjSegs.push([rd.p[i][0], rd.p[i][2], rd.p[i + 1][0], rd.p[i + 1][2]]);
  }
  // 西街的步行街中心线也纳入判定: 补的门面块挂在 ped 中心线两侧, 只认 road 线会漏掉偏移
  for (const l of osm.ped || []) {
    if (!l || l.length < 2) continue;
    let isXj = false;
    for (let i = 0; i < l.length - 1 && !isXj; i++) {
      const x = l[i][0], z = l[i][2];
      for (const [ax, az, bx, bz] of xjSegs) {
        const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
        if (Math.hypot(ax + dx * t - x, az + dz * t - z) < 8) { isXj = true; break; }
      }
    }
    if (!isXj) continue;
    for (let i = 0; i < l.length - 1; i++) xjSegs.push([l[i][0], l[i][2], l[i + 1][0], l[i + 1][2]]);
  }
  // 二层木廊只给外法线朝向步行街的墙面。
  const streetDistance = (x, z, nx = 0, nz = 0) => {
    let best = Infinity;
    for (const [ax, az, bx, bz] of xjSegs) {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
      const px = ax + dx * t - x, pz = az + dz * t - z;
      const d = Math.hypot(px, pz);
      if ((!nx && !nz) || px * nx + pz * nz > 0.82 * d) best = Math.min(best, d);
    }
    return best;
  };

  for (let bi = 0; bi < osm.buildings.length; bi++) {
    const b = osm.buildings[bi];
    const site = shops.find(s=>s.building===b);
    const poly = b.p, n = poly.length;
    if (n < 3) continue;
    let cx0 = 0, cz0 = 0;
    for (const [x, z] of poly) { cx0 += x; cz0 += z; }
    const xj = streetDistance(cx0 / n, cz0 / n) < 13;
    // 立面样式按地段选池(实景参考): 老街/街巷 米黄白灰+砖石, 干道 涂料/冷瓷, 城外 石/灰
    const POOL = xj ? [6, 6, 0, 2] : b.z === 3 || b.z === 1 ? [0, 2, 3, 4] : b.z === 2 ? [1, 5, 0] : [4, 1];
    const style = POOL[Math.floor(hash(bi * 1.37) * POOL.length)];
    const cells = atlases[style].cells;

    // 地面: 沿轮廓每 3m 采样, 墙脚取平均, 低于墙脚的部分用勒脚补齐
    let gmin = 1e9, gsum = 0, gcnt = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = poly[i], [bx, bz] = poly[(i + 1) % n];
      const steps = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 3));
      for (let k = 0; k < steps; k++) {
        const y = groundY(ax + (bx - ax) * k / steps, az + (bz - az) * k / steps);
        gmin = Math.min(gmin, y); gsum += y; gcnt++;
      }
    }
    const y0 = gsum / gcnt;
    const ybot = Math.min(y0 - 0.5, gmin - 0.4);
    const shop = (b.shop === 1 || xj) && b.h >= SHOPH + 2;
    const fy = y0 + (shop ? SHOPH : 0);
    const floors = Math.max(1, Math.round((y0 + b.h - fy) / FLOORH));
    const top = fy + floors * FLOORH;
    const vT = floors;

    let mx = 0, mz = 0;
    for (const [x, z] of poly) { mx += x / n; mz += z / n; }
    // 每栋楼外扩一个确定性微偏移: 共面墙(OSM 里相邻楼共用墙)不再深度打架
    const eps = 0.004 + (bi % 61) * 0.004;
    const op = poly.map(([x, z], i) => {
      const [px, pz] = poly[(i - 1 + n) % n], [qx, qz] = poly[(i + 1) % n];
      let n1x = z - pz, n1z = -(x - px); const l1 = Math.hypot(n1x, n1z) || 1; n1x /= l1; n1z /= l1;
      let n2x = qz - z, n2z = -(qx - x); const l2 = Math.hypot(n2x, n2z) || 1; n2x /= l2; n2z /= l2;
      let dx = n1x + n2x, dz = n1z + n2z; const l = Math.hypot(dx, dz) || 1; dx /= l; dz /= l;
      if (dx * (x - mx) + dz * (z - mz) < 0) { dx = -dx; dz = -dz; }
      return [x + dx * eps, z + dz * eps];
    });

    const uoff = Math.floor(hash(bi * 3.7) * BAYS);
    const tint = 0.88 + hash(bi * 5.3) * 0.16;
    // 墙面底色按地段(实景参考): 老街/街巷 白灰抹灰偏暖, 干道 冷灰混凝土, 城外素灰
    const wallTint = b.z === 3 || b.z === 1 ? [1.10, 1.02, 0.86] : b.z === 2 ? [0.9, 0.93, 0.97] : [0.96, 0.96, 0.94];
    const edges = [];
    let dist = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = op[i], [bx, bz] = op[(i + 1) % n];
      const dx = bx - ax, dz = bz - az, len = Math.hypot(dx, dz);
      if (len < 0.5) continue;
      let nx = dz / len, nz = -dx / len;
      if (nx * ((ax + bx) / 2 - mx) + nz * ((az + bz) / 2 - mz) < 0) { nx = -nx; nz = -nz; }
      const front = (nx * -dz + nz * dx) > 0;
      // 从街面看 u 向右, 招牌文字才不镜像
      const mir = (dx * nz - dz * nx) < 0;
      const frontage = shop && xj && len >= 3.4 && streetDistance((ax + bx) / 2, (az + bz) / 2, nx, nz) < 10;
      const u0 = dist / PITCH + uoff, u1 = (dist + len) / PITCH + uoff;
      const ua = mir ? u1 : u0, ub = mir ? u0 : u1;
      edges.push({ ax, az, bx, bz, len, nx, nz, front, mir, u0, u1, ua, ub, dist });

      // 可进店铺只替换临街首层，客栈连同二层阳台开门。其余三面与屋顶沿用原建筑。
      if (site && i===0) {
        site.lintel = fy;
        const cut = site.id===3 ? FLOORH : 0;
        if (top>fy+cut) wallQuad(fac[style],ax,az,bx,bz,fy+cut,top,ua/BAYS,ub/BAYS,cut/FLOORH/FLOORS,vT/FLOORS,nx,nz,tint*.74,tint,front,wallTint);
        dist += len;
        continue;
      }
      // 立面(商铺带以上): 图集是 BAYS×FLOORS 格, uv 每格对应一个开间/一层, 故整体除格数
      wallQuad(fac[style], ax, az, bx, bz, fy, top, ua / BAYS, ub / BAYS, 0, vT / FLOORS, nx, nz, tint * 0.74, tint, front, wallTint);
      // 勒脚: 墙脚低于地面的部分
      wallQuad(plain, ax, az, bx, bz, ybot, y0, 0, len / 2, 0, 1, nx, nz, 0.55, 0.72, front);

      if (shop) {
        // 商铺带: 长墙拆成若干 6m 开间, 每间独立招牌(不拉伸)
        const nBays = Math.max(1, Math.round(len / 6));
        for (let k = 0; k < nBays; k++) {
          const t0 = k / nBays, t1 = (k + 1) / nBays;
          const sx0 = ax + dx * t0, sz0 = az + dz * t0, sx1 = ax + dx * t1, sz1 = az + dz * t1;
          const seed = bi * 7.13 + i * 3.7 + k * 1.9;
          const variant = (bi * 3 + i + k * 5) % WEST_SIGNS.length;
          const si = frontage ? SHOP_STYLES + variant : xj ? 16 + Math.floor(hash(seed) * 2) : Math.floor(hash(seed) * 16);
          wallQuad(shp[si], sx0, sz0, sx1, sz1, y0, y0 + SHOPH, mir ? 1 : 0, mir ? 0 : 1, 0, 1, nx, nz, 1, 1, front);
          const bw = len / nBays, cx = (sx0 + sx1) / 2, cz = (sz0 + sz1) / 2;
          if (frontage) {
            fronts.push({ cx, cz, nx, nz, y0, bw, variant, seed, clearance: streetDistance(cx, cz) });
          } else if (hash(bi * 3.1 + i * 1.7 + k * 2.3) < 0.5) {
            awn.push([cx + nx * 0.62, y0 + SHOPH - 0.42, cz + nz * 0.62, Math.atan2(nx, nz), Math.max(1.2, bw - 0.5), Math.floor(hash(bi * 9.1 + i + k) * 6)]);
          }
          if (hash(bi * 4.3 + i * 2.9 + k * 0.7) < (xj ? 0.8 : 0.3)) {
            const depth = frontage ? 1.68 : 0.45;
            const type = frontage ? WEST_SIGNS[variant] : Math.floor(hash(bi * 6.7 + i * 2 + k) * SIGN_STYLES);
            sign.push([cx + nx * depth, y0 + SHOPH + (frontage ? 1.47 : 1.7), cz + nz * depth, Math.atan2(nx, nz), type]);
          }
          if (xj) {
            for (const qq of frontage ? [-0.416, 0.416] : [-0.28, 0.28]) {
              const depth = frontage ? 0.85 : 0.55;
              eaveLan.push([cx + (dx / len) * bw * qq + nx * depth, y0 + SHOPH - 0.9, cz + (dz / len) * bw * qq + nz * depth]);
            }
          }
        }
      }

      // 空调外机 / 阳台: 跟着立面贴图的单元类型走, 贴图画的门和凸出来的阳台对得上
      // 贴图 u = u0 + d/PITCH (或镜像时 u1 - d/PITCH), 单元中心在 u = 整数 + 0.5
      const cellD = (c) => (mir ? (u1 - c - 0.5) * PITCH : (c + 0.5 - u0) * PITCH);
      const c0 = mir ? Math.floor(u1 - 0.5) : Math.ceil(u0 - 0.5);
      const cStep = mir ? -1 : 1;
      for (let f = 0; f < floors; f++) {
        if (frontage && f === 0) continue;
        const yb = fy + f * FLOORH;
        for (let c = c0; ; c += cStep) {
          const d = cellD(c);
          if (d > len - 0.4) break;
          if (d < 0.4) continue;
          const type = cells[f % FLOORS][((c % BAYS) + BAYS) % BAYS];
          if (type === CELL_AC) {
            ac.push([ax + (dx / len) * d + nx * 0.16, yb + 0.5, az + (dz / len) * d + nz * 0.16, Math.atan2(nx, nz)]);
          } else if (type === CELL_BALCONY) {
            const w = Math.min(PITCH * 0.86, 3.0);
            const px = ax + (dx / len) * d, pz = az + (dz / len) * d;
            balc.push([px + nx * 0.5, yb + 0.02, pz + nz * 0.5, Math.atan2(nx, nz), w]);
            rail.push([px + nx * 0.97, yb + 0.5, pz + nz * 0.97, Math.atan2(nx, nz), w]);
          }
        }
      }
      dist += len;
    }

    // ---- 屋顶 ----
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = op[i], [bx, bz] = op[(i + 1) % n];
      area += ax * bz - bx * az;
    }
    area = Math.abs(area) / 2;
    let kind = 'flat';
    if (n === 4) {
      const ed = (i) => {
        const [ax, az] = op[i], [bx, bz] = op[(i + 1) % 4];
        const l = Math.hypot(bx - ax, bz - az) || 1;
        return [(bx - ax) / l, (bz - az) / l, l];
      };
      const [e0x, e0z, l0] = ed(0), [e1x, e1z, l1] = ed(1), [e2x, e2z] = ed(2), [e3x, e3z] = ed(3);
      const rect = Math.abs(e0x * e2x + e0z * e2z) > 0.985 && Math.abs(e1x * e3x + e1z * e3z) > 0.985
        && Math.abs(e0x * e1x + e0z * e1z) < 0.12;
      const rh = hash(bi * 53 + 7);
      if (rect && area < 240 && b.h < 14) kind = rh < 0.45 ? 'gable' : (rh < 0.6 ? 'hip' : 'flat');
      if (kind !== 'flat') {
        const along = l0 >= l1 ? [e0x, e0z] : [e1x, e1z];
        const across = l0 >= l1 ? [e1x, e1z] : [e0x, e0z];
        let s0 = 1e9, s1 = -1e9, t0 = 1e9, t1 = -1e9;
        for (const [x, z] of op) {
          const s = (x - mx) * along[0] + (z - mz) * along[1];
          const t = (x - mx) * across[0] + (z - mz) * across[1];
          s0 = Math.min(s0, s); s1 = Math.max(s1, s); t0 = Math.min(t0, t); t1 = Math.max(t1, t);
        }
        const W = (s, t, y) => [mx + along[0] * s + across[0] * t, y, mz + along[1] * s + across[1] * t];
        const ov = 0.45, tm = (t0 + t1) / 2;
        const ridgeH = clamp((t1 - t0) * 0.3, 1.2, 2.8);
        const slope = ridgeH / (tm - t0);
        const ye = top - ov * slope;
        const sl = Math.hypot(tm - (t0 - ov), ridgeH + ov * slope) / 2;
        const uv = (s, v) => [s / 2, v];
        if (kind === 'gable') {
          for (const te of [t0 - ov, t1 + ov]) {
            pushTriUp(tile, W(s0 - ov, te, ye), W(s1 + ov, te, ye), W(s1 + ov, tm, top + ridgeH), uv(s0, 0), uv(s1, 0), uv(s1, sl));
            pushTriUp(tile, W(s0 - ov, te, ye), W(s1 + ov, tm, top + ridgeH), W(s0 - ov, tm, top + ridgeH), uv(s0, 0), uv(s1, sl), uv(s0, sl));
          }
        } else {
          const inset = (t1 - t0) / 2;
          const rs0 = s0 + inset, rs1 = s1 - inset;
          if (rs1 - rs0 < 0.6) kind = 'flat';
          else {
            for (const te of [t0 - ov, t1 + ov]) {
              pushTriUp(tile, W(s0 - ov, te, ye), W(s1 + ov, te, ye), W(rs1, tm, top + ridgeH), uv(s0, 0), uv(s1, 0), uv(rs1, sl));
              pushTriUp(tile, W(s0 - ov, te, ye), W(rs1, tm, top + ridgeH), W(rs0, tm, top + ridgeH), uv(s0, 0), uv(rs1, sl), uv(rs0, sl));
            }
            const sl2 = Math.hypot(inset + ov, ridgeH + ov * slope) / 2;
            for (const se of [s0 - ov, s1 + ov]) {
              const sr = se < (s0 + s1) / 2 ? rs0 : rs1;
              pushTriUp(tile, W(se, t0 - ov, ye), W(se, t1 + ov, ye), W(sr, tm, top + ridgeH), uv(t0, 0), uv(t1, 0), uv(tm, sl2));
            }
          }
        }
        if (kind !== 'flat') {
          // 山墙三角: 接在立面材质上, 纹理延续
          for (const sEnd of [s0, s1]) {
            let best = null, bestD = 1e9;
            for (const e of edges) {
              const s = ((e.ax + e.bx) / 2 - mx) * along[0] + ((e.az + e.bz) / 2 - mz) * along[1];
              const par = Math.abs((e.bx - e.ax) * across[0] + (e.bz - e.az) * across[1]) / e.len;
              if (par < 0.95) continue;
              if (Math.abs(s - sEnd) < bestD) { bestD = Math.abs(s - sEnd); best = e; }
            }
            if (!best || bestD > 0.6) continue;
            const e = best;
            const tA = (e.ax - mx) * across[0] + (e.az - mz) * across[1];
            const tB = (e.bx - mx) * across[0] + (e.bz - mz) * across[1];
            const uAt = (t) => e.ua + (e.ub - e.ua) * ((t - tA) / (tB - tA || 1));
            const A = [e.ax, top, e.az], B = [e.bx, top, e.bz], C = W(sEnd, tm, top + ridgeH);
            const uvA = [e.ua, vT], uvB = [e.ub, vT], uvC = [uAt(tm), vT + ridgeH / FLOORH];
            if (e.front) pushTri(fac[style], A, B, C, uvA, uvB, uvC);
            else pushTri(fac[style], A, C, B, uvA, uvC, uvB);
            if (fac[style].col) {
              for (let k = 0; k < 3; k++) fac[style].col.push(tint * wallTint[0], tint * wallTint[1], tint * wallTint[2]);
            }
          }
        }
      }
    }

    if (kind === 'flat') {
      // 平屋面 + 女儿墙
      for (let i = 0; i < n; i++) {
        const [ax, az] = op[i], [bx, bz] = op[(i + 1) % n];
        pushTriUp(flat, [ax, top, az], [bx, top, bz], [mx, top, mz],
          [ax / 8, az / 8], [bx / 8, bz / 8], [mx / 8, mz / 8]);
      }
      if (area > 40) {
        const ph = 0.65;
        for (const e of edges) {
          const { ax, az, bx, bz, nx, nz, front, len } = e;
          wallQuad(plain, ax, az, bx, bz, top, top + ph, 0, len / 2, 0, 0.4, nx, nz, tint * 0.9, tint, front);
          // 压顶
          const ix = -nx * 0.22, iz = -nz * 0.22;
          pushTriUp(plain, [ax, top + ph, az], [bx, top + ph, bz], [bx + ix, top + ph, bz + iz],
            [0, 0], [len / 2, 0], [len / 2, 0.2]);
          pushTriUp(plain, [ax, top + ph, az], [bx + ix, top + ph, bz + iz], [ax + ix, top + ph, az + iz],
            [0, 0], [len / 2, 0.2], [0, 0.2]);
          if (plain.col) for (let k = 0; k < 6; k++) plain.col.push(tint * wallTint[0], tint * wallTint[1], tint * wallTint[2]);
        }
      }
      // 屋顶杂物
      if (area > 55) {
        const rad = Math.min(Math.sqrt(area), 12) * 0.28;
        if (hash(bi * 17) > 0.45) {
          const ang = hash(bi * 23) * 6.28, r = rad * hash(bi * 29);
          tanks.push([mx + Math.cos(ang) * r, top + 0.6, mz + Math.sin(ang) * r]);
        }
        if (hash(bi * 31) > 0.62) {
          const ang = hash(bi * 37) * 6.28, r = rad * hash(bi * 41);
          solars.push([mx + Math.cos(ang) * r, top + 0.4, mz + Math.sin(ang) * r, hash(bi * 43) * 3.1]);
        }
        if (hash(bi * 47) > 0.72 && area > 90) {
          const ang = hash(bi * 51) * 6.28, r = rad * 0.5 * hash(bi * 59);
          sheds.push([mx + Math.cos(ang) * r, top + 1.3, mz + Math.sin(ang) * r, hash(bi * 61) * 3.1,
            2.6 + hash(bi * 67) * 2.4, 2.6, 2.2 + hash(bi * 71) * 1.6, 0.75 + hash(bi * 73) * 0.25]);
        }
      }
    }
  }

  // ---- 材质与网格 ----
  const facMats = [], shpMats = [], facMeshes = [], shpMeshes = [];
  for (let i = 0; i < FAC_STYLES; i++) {
    const tx = atlases[i];
    const m = new THREE.MeshStandardMaterial({
      map: tx.day, roughness: 0.83, vertexColors: true,
      bumpMap: tx.brick ? tx.day : null, bumpScale: .035,
      emissiveMap: tx.night, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0,
    });
    facMats.push(m);
    if (fac[i].pos.length) facMeshes.push(mkMesh(fac[i], m));
  }
  for (let i = 0; i < shp.length; i++) {
    const tx = i < SHOP_STYLES ? {...shopTexture(i),roughness:null} : shopfront(i - SHOP_STYLES);
    const m = new THREE.MeshStandardMaterial({
      map: tx.day, roughness: .72,
      roughnessMap: tx.roughness,
      emissiveMap: tx.night, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0,
    });
    shpMats.push(m);
    if (shp[i].pos.length) shpMeshes.push(mkMesh(shp[i], m));
  }
  const roofMesh = mkMesh(flat, new THREE.MeshStandardMaterial({ map: roofFlatTexture(), roughness: 1 }));
  const tileMesh = mkMesh(tile, new THREE.MeshStandardMaterial(roofTiles()));
  const plainMesh = mkMesh(plain, new THREE.MeshStandardMaterial({
    map: concreteTexture(), roughness: 0.95, vertexColors: true, side: THREE.DoubleSide,
  }));

  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), euler = new THREE.Euler();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const mkInst = (geo, mat, list, fn, colorFn?: Function) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    list.forEach((it, i) => {
      fn(it, i);
      im.setMatrixAt(i, mtx);
      if (colorFn) im.setColorAt(i, colorFn(it, i));
    });
    im.instanceMatrix.needsUpdate = true;
    if (im.instanceColor) im.instanceColor.needsUpdate = true;
    return im;
  };
  const acMesh = mkInst(new THREE.BoxGeometry(0.62, 0.5, 0.26),
    new THREE.MeshStandardMaterial({ color: 0xc9cdcb, roughness: 0.9 }), ac,
    ([x, y, z, az]) => { q.setFromAxisAngle(up, az); mtx.compose(pos.set(x, y, z), q, scl.set(1, 1, 1)); });
  const balcMesh = mkInst(new THREE.BoxGeometry(1, 0.12, 1.0),
    new THREE.MeshStandardMaterial({ color: 0xb9b5ab, roughness: 0.95 }), balc,
    ([x, y, z, az, w]) => { q.setFromAxisAngle(up, az); mtx.compose(pos.set(x, y, z), q, scl.set(w, 1, 1)); });
  const railMesh = mkInst(new THREE.BoxGeometry(1, 0.95, 0.05),
    new THREE.MeshStandardMaterial({ map: railTexture(), alphaTest: 0.5, roughness: 0.5, metalness: 0.4 }), rail,
    ([x, y, z, az, w]) => { q.setFromAxisAngle(up, az); mtx.compose(pos.set(x, y, z), q, scl.set(w, 1, 1)); });
  const AWN_COL = [0xb0382c, 0x2f5c7a, 0x4c6b3a, 0x9a7a2e, 0x6b3f6b, 0x8a8f94];
  const awnMesh = mkInst(new THREE.BoxGeometry(1, 0.06, 1.25),
    new THREE.MeshStandardMaterial({ map: awningTexture(), color: 0xffffff, roughness: 0.8 }), awn,
    ([x, y, z, az, w]) => { euler.set(0.35, az, 0, 'YXZ'); q.setFromEuler(euler); mtx.compose(pos.set(x, y, z), q, scl.set(w, 1, 1)); },
    ([, , , , , ci]) => col.setHex(AWN_COL[ci % AWN_COL.length]));
  const tankMesh = mkInst(new THREE.CylinderGeometry(0.75, 0.75, 1.15, 10),
    new THREE.MeshStandardMaterial({ color: 0xa4a9ad, roughness: 0.5, metalness: 0.45 }), tanks,
    ([x, y, z]) => { mtx.compose(pos.set(x, y, z), q.identity(), scl.set(1, 1, 1)); });
  const solarMesh = mkInst(new THREE.BoxGeometry(1.5, 0.06, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x1c2b4d, roughness: 0.45, metalness: 0.1 }), solars,
    ([x, y, z, az]) => { euler.set(-0.5, az, 0, 'YXZ'); q.setFromEuler(euler); mtx.compose(pos.set(x, y, z), q, scl.set(1, 1, 1)); });
  const shedMesh = mkInst(new THREE.BoxGeometry(1, 1, 1),
    new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 }), sheds,
    ([x, y, z, az, w, h, d]) => { q.setFromAxisAngle(up, az); mtx.compose(pos.set(x, y, z), q, scl.set(w, h, d)); },
    ([, , , , , , , c]) => col.setRGB(c, c * 0.98, c * 0.94));

  // 竖招牌: 每种灯箱一个 InstancedMesh
  const signMeshes = [], signMats = [];
  for (let i = 0; i <= Math.max(...WEST_SIGNS); i++) {
    const list = sign.filter((s) => s[4] === i);
    if (!list.length) continue;
    const tx = signTexture(i);
    const m = new THREE.MeshStandardMaterial({
      map: tx.day, roughness: 0.55,
      emissiveMap: tx.night, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0,
    });
    signMats.push(m);
    signMeshes.push(mkInst(new THREE.BoxGeometry(0.14, 2.4, 0.75), m, list,
      ([x, y, z, az]) => { q.setFromAxisAngle(up, az); mtx.compose(pos.set(x, y, z), q, scl.set(1, 1, 1)); }));
  }

  const eaveMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.55, emissive: new THREE.Color(1, 0.12, 0.06), emissiveIntensity: 0,
  });
  const eaveMesh = new THREE.InstancedMesh(mergeGeos([
    { geo: new THREE.SphereGeometry(0.16, 10, 8), m: new THREE.Matrix4(), c: [0.85, 0.10, 0.07] },
    { geo: new THREE.CylinderGeometry(0.065, 0.065, 0.05, 8), m: new THREE.Matrix4().makeTranslation(0, 0.16, 0), c: [0.85, 0.65, 0.2] },
  ]), eaveMat, Math.max(1, eaveLan.length));
  const eM = new THREE.Matrix4();
  eaveLan.forEach(([x, y, z], i) => { eaveMesh.setMatrixAt(i, eM.makeTranslation(x, y, z)); });
  eaveMesh.count = eaveLan.length;
  eaveMesh.instanceMatrix.needsUpdate = true;

  return {
    eaveMesh, eaveMat, fronts,
    facMeshes, shpMeshes, roofMesh, tileMesh, plainMesh,
    acMesh, balcMesh, railMesh, awnMesh, tankMesh, solarMesh, shedMesh, signMeshes,
    facMats, shpMats, signMats, westMats:shpMats.slice(SHOP_STYLES),
  };
}
