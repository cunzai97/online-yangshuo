import * as THREE from 'three';
import { hash, lerp, clamp, pushTri, pushTriUp, mkMesh, makeCanvas, canvasTexture } from './util.ts';
import { asphaltTexture, sidewalkTexture, concreteTexture, dirtTexture } from './textures.ts';
import { slate } from './finishes.ts';
import { crownShape } from './vegetation.ts';

// 与 pipeline/build_world.py 的 TOWN_X/TOWN_Z 一致: 只有城区才铺人行道
const TOWN_X = [3200, 6800], TOWN_Z = [-5200, -1200];
export const inTown = (x, z) => x >= TOWN_X[0] && x <= TOWN_X[1] && z >= TOWN_Z[0] && z <= TOWN_Z[1];

const SW_IN = 0.15;          // 路缘石宽
const SW_W = 3.85;           // 人行道宽 (SW_IN + SW_W = 4.0 = pipeline 的 SETBACK, 人行道外沿正好贴建筑立面)
const CELL = 16;             // 路面查询网格
const bag = () => ({ pos: [], uv: [], nor: [] });

// 烘焙和客户端共用路段与横断面算法，分块边界不重新算接缝。
export function prepareRoads(osm: import("./world.ts").World, ground: import("./world.ts").Ground, bake: boolean) {
  const { groundY } = ground;
  const meta = osm.meta || {};
  const PED_SETBACK = meta.pedSetback ?? 2.5;
  // 路面贴地: 取邻域最高值, 避免地形从路中间顶穿。
  // 用下切前的 h0 而不是河床: 跨河的路按原始地面铺就自然成桥/堤, 不会一头扎进水里
  const { groundY0 } = ground;
  const gy = (x, z, r = 1.5) => Math.max(groundY0(x, z), groundY0(x + r, z), groundY0(x - r, z), groundY0(x, z + r), groundY0(x, z - r));

  const asph = bag(), walk = bag(), cob = bag(), dirt = bag();
  // 石板以西街的东北—西南方向为基准。交叉街共用纹理坐标，路口不会出现两种砖缝。
  const slabUV = ([x,,z]) => [(x-z)*Math.SQRT1_2/8, (x+z)*Math.SQRT1_2/8];
  const mark = { pos: [], uv: [], nor: [], col: [] };
  const curb = { pos: [], uv: [], nor: [], col: [] };
  const segs = [];
  const grid = new Map();
  const key = (cx, cz) => cx * 4096 + cz;
  // 按铺装四边形的真实外接框登记: 斜接会把角点推到 1.67*omax 之外, 按半径登记会漏查
  const addSeg = (s) => {
    segs.push(s);
    const o0 = s.offs[0], o1 = s.offs[s.offs.length - 1];
    const x0 = Math.min(s.x0 + s.oxA * o0, s.x0 + s.oxA * o1, s.x1 + s.oxB * o0, s.x1 + s.oxB * o1);
    const x1 = Math.max(s.x0 + s.oxA * o0, s.x0 + s.oxA * o1, s.x1 + s.oxB * o0, s.x1 + s.oxB * o1);
    const z0 = Math.min(s.z0 + s.ozA * o0, s.z0 + s.ozA * o1, s.z1 + s.ozB * o0, s.z1 + s.ozB * o1);
    const z1 = Math.max(s.z0 + s.ozA * o0, s.z0 + s.ozA * o1, s.z1 + s.ozB * o0, s.z1 + s.ozB * o1);
    for (let cx = Math.floor(x0 / CELL); cx <= Math.floor(x1 / CELL); cx++) {
      for (let cz = Math.floor(z0 / CELL); cz <= Math.floor(z1 / CELL); cz++) {
        const k = key(cx, cz);
        let l = grid.get(k);
        if (!l) grid.set(k, l = []);
        l.push(s);
      }
    }
  };
  const yAt = (s, t, o) => {
    const oa = s.offs;
    let i = 0;
    while (i < oa.length - 2 && o > oa[i + 1]) i++;
    const f = clamp((o - oa[i]) / (oa[i + 1] - oa[i] || 1), 0, 1);
    return lerp(lerp(s.yA[i], s.yB[i], t), lerp(s.yA[i + 1], s.yB[i + 1], t), f);
  };
  // 段内 (t 沿路, o 横向) -> 世界坐标
  const pt = (s, t, o, ex = 0) => [
    lerp(s.x0, s.x1, t) + lerp(s.oxA, s.oxB, t) * o,
    yAt(s, t, o) + ex,
    lerp(s.z0, s.z1, t) + lerp(s.ozA, s.ozB, t) * o,
  ];
  const strip = (s,from,to,lift=0) => [pt(s,0,from,lift),pt(s,0,to,lift),pt(s,1,to,lift),pt(s,1,from,lift)];
  const quad = (b, s, o0, o1, ex, uvA, uvB, uvC, uvD) => {
    const [A,B,C,D] = strip(s,o0,o1,ex);
    pushTriUp(b, A, B, C, uvA, uvB, uvC);
    pushTriUp(b, A, C, D, uvA, uvC, uvD);
  };

  const lampSpots = [], treeSpots = [];

  // 第一遍: 把每条路的车行带(人行道也含在内)登记进网格。
  // 双幅路/平行路的人行道经常整条压在邻路车行带上, 不剔除就会互相盖出斑块和"广场"。
  const isPed = (rd) => rd.c === 'pedestrian' || rd.n === '西街' || rd.n === '县前街';
  const bandW = (rd) => (isPed(rd) ? rd.w / 2 + PED_SETBACK : rd.w / 2);
  const paving = new Map<number, import('./world.ts').XYZ[]>();
  const footGrid = new Map();
  osm.roads.forEach((rd, ri) => {
    const raw = rd.p;
    if (!raw || raw.length < 2) return;
    if (!bake && isPed(rd)) paving.set(ri, raw);
    const W = bandW(rd);
    for (let i = 0; i < raw.length - 1; i++) {
      const ax = raw[i][0], az = raw[i][2], bx = raw[i + 1][0], bz = raw[i + 1][2];
      for (let cx = Math.floor((Math.min(ax, bx) - W) / CELL); cx <= Math.floor((Math.max(ax, bx) + W) / CELL); cx++) {
        for (let cz = Math.floor((Math.min(az, bz) - W) / CELL); cz <= Math.floor((Math.max(az, bz) + W) / CELL); cz++) {
          const k = key(cx, cz);
          let l = footGrid.get(k);
          if (!l) footGrid.set(k, l = []);
          l.push(ri);
        }
      }
    }
  });
  const overOtherRoad = (x, z, skip, only:'all'|'ped'|'lane' = 'all') => {
    const l = footGrid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const ri of l) {
      if (ri === skip || (only==='ped' && !isPed(osm.roads[ri])) || (only==='lane' && osm.roads[ri].t>=4)) continue;
      const raw = osm.roads[ri].p;
      if (!raw) continue;
      const W = only==='lane' ? osm.roads[ri].w/2 : bandW(osm.roads[ri]);
      for (let i = 0; i < raw.length - 1; i++) {
        const ax = raw[i][0], az = raw[i][2], dx = raw[i + 1][0] - ax, dz = raw[i + 1][2] - az;
        const l2 = dx * dx + dz * dz || 1;
        const t = clamp(((x - ax) * dx + (z - az) * dz) / l2, 0, 1);
        const px = ax + dx * t - x, pz = az + dz * t - z;
        if (px * px + pz * pz < W * W) return true;
      }
    }
    return false;
  };

  // 同宽步行街在 OSM 中会拆成多条 way。接上连续段，让转角共用截面和高度。
  for (const [i, p] of paving) {
    const [x, , z] = p.at(-1);
    const matches = [...paving].filter(([j,q]) => j !== i && q[0][0] === x && q[0][2] === z);
    if (matches.length !== 1) continue;
    const [j,q] = matches[0];
    if (osm.roads[i].w !== osm.roads[j].w || osm.roads[i].t !== osm.roads[j].t) continue;
    const [ax, , az] = p.at(-2), [bx, , bz] = q[1];
    if ((x - ax) * (bx - x) + (z - az) * (bz - z) <= 0) continue;
    paving.set(j, p.slice(0, -1).concat(q));
    paving.delete(i);
  }

  osm.roads.forEach((rd, ri) => {
    const cls = rd.c, hw = rd.w / 2, tier = rd.t;
    const ped = isPed(rd);
    const minor = tier >= 4;
    // 每条路抬升量不同: 路口两条路重叠时高的一层稳定胜出, 不再深度打架
    const lift = 0.08 + tier * 0.02 + hash(ri * 1.91) * 0.012;
    // 烘焙只生成车道细节和固定停车点，沿用原始路段，避免改动车辆编号。
    const raw = ped && !bake ? paving.get(ri) : rd.p;
    if (!raw || raw.length < 2) return;
    const town = raw.some((p) => inTown(p[0], p[2]));
    const step = town ? 8 : 30;

    const pts = [];
    for (let i = 0; i < raw.length - 1; i++) {
      const x0 = raw[i][0], z0 = raw[i][2], x1 = raw[i + 1][0], z1 = raw[i + 1][2];
      const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
      for (let k = 0; k < n; k++) pts.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]);
    }
    pts.push([raw[raw.length - 1][0], raw[raw.length - 1][2]]);
    const N = pts.length;
    if (N < 2) return;

    const dir = (a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1], l = Math.hypot(dx, dz) || 1; return [dx / l, dz / l]; };
    const W = ped ? hw + PED_SETBACK : hw;                  // 铺装半宽
    const swIn = hw + SW_IN, swOut = hw + SW_IN + SW_W;
    const hasSW = town && !ped && !minor;
    const offs = ped ? [-W, -W / 2, 0, W / 2, W] : [-hw, 0, hw];
    // 小径尽头接入步行街时，把最后一段收在石板下，避免泥地覆盖街心。
    const endsOnPaving = p => minor && !ped && overOtherRoad(p[0], p[1], ri, 'ped');
    const startOnPed = endsOnPaving(pts[0]), endOnPed = endsOnPaving(pts[N - 1]);

    const nodes = [];
    let dist = 0;
    for (let i = 0; i < N; i++) {
      const [x, z] = pts[i];
      if (i > 0) dist += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
      const dIn = i > 0 ? dir(pts[i - 1], pts[i]) : dir(pts[0], pts[1]);
      const dOut = i < N - 1 ? dir(pts[i], pts[i + 1]) : dir(pts[N - 2], pts[N - 1]);
      const n0 = [-dIn[1], dIn[0]], n1 = [-dOut[1], dOut[0]];
      let mx = n0[0] + n1[0], mz = n0[1] + n1[1];
      const ml = Math.hypot(mx, mz);
      if (ml < 1e-4) { mx = n0[0]; mz = n0[1]; } else { mx /= ml; mz /= ml; }
      const sc = 1 / Math.max(0.6, mx * n0[0] + mz * n0[1]);   // 斜接修正, 拐弯处路面不收窄
      const ox = mx * sc, oz = mz * sc;
      const rise = (startOnPed && i < 2) || (endOnPed && i >= N - 2) ? 0.06 : lift;
      const ys = offs.map((o) => gy(x + ox * o, z + oz * o) + rise);
      const secM = new Map(offs.map((o, k) => [o, ys[k]]));
      if (hasSW) {
        const yl = ys[2] + 0.15, yr = ys[0] + 0.15;
        const ylo = Math.max(yl, gy(x + ox * swOut, z + oz * swOut) + 0.15);
        const yro = Math.max(yr, gy(x - ox * swOut, z - oz * swOut) + 0.15);
        secM.set(-swIn, yr).set(-swOut, yro).set(swIn, yl).set(swOut, ylo);
      }
      nodes.push({ x, z, ox, oz, dist, secM, town: inTown(x, z) });
    }

    for (let i = 0; i < N - 1; i++) {
      const a = nodes[i], b = nodes[i + 1];
      const dx = b.x - a.x, dz = b.z - a.z, len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      // 人行道带大部分压在别的路车行带上时这一侧不铺(双幅路/路口);
      // 只压住一小半的(路边小径横穿)保留, 否则会在路缘漏出地形缝
      const bandMid = (swIn + swOut) / 2;
      const swOK = (sgn) => {
        if (!hasSW) return false;
        let hit = 0;
        for (const tt of [0.2, 0.5, 0.8]) {
          for (const o of [swIn + 0.25, bandMid, swOut - 0.25]) {
            const x = lerp(a.x, b.x, tt) + lerp(a.ox, b.ox, tt) * (sgn * o);
            const z = lerp(a.z, b.z, tt) + lerp(a.oz, b.oz, tt) * (sgn * o);
            if (overOtherRoad(x, z, ri)) hit++;
          }
        }
        return hit < 5;
      };
      const swL = swOK(-1), swR = swOK(1);
      const oa = [], ya = [], yb = [];
      for (const o of offs) { oa.push(o); ya.push(a.secM.get(o)); yb.push(b.secM.get(o)); }
      if (swL) { oa.unshift(-swOut, -swIn); ya.unshift(a.secM.get(-swOut), a.secM.get(-swIn)); yb.unshift(b.secM.get(-swOut), b.secM.get(-swIn)); }
      if (swR) { oa.push(swIn, swOut); ya.push(a.secM.get(swIn), a.secM.get(swOut)); yb.push(b.secM.get(swIn), b.secM.get(swOut)); }
      const s = {
        x0: a.x, z0: a.z, x1: b.x, z1: b.z, len, len2: len * len,
        oxA: a.ox, ozA: a.oz, oxB: b.ox, ozB: b.oz,
        nx: -dz / len, nz: dx / len,
        offs: oa, yA: ya, yB: yb,
        d0: a.dist, d1: b.dist, omax: oa[oa.length - 1],
        hw, ped, minor, tier, ri, swL, swR, slabs: null,
      };
      addSeg(s);
      const uvOf = (o, d) => [(o + W) / 16, d / 16];
      const d0 = a.dist, d1 = b.dist;

      if (!bake) {
        const mesh = ped ? cob : cls === 'track' || tier >= 5 ? dirt : asph;
        s.slabs = [];
        for (let k = 0; k < offs.length - 1; k++) {
          const o0 = offs[k], o1 = offs[k + 1];
          const corners = strip(s,o0,o1);
          s.slabs.push(corners);
          const [a,b,c,d] = corners;
          const [ua,ub,uc,ud] = ped ? corners.map(slabUV) :
            [uvOf(o0,d0),uvOf(o1,d0),uvOf(o1,d1),uvOf(o0,d1)];
          pushTriUp(mesh,a,b,c,ua,ub,uc);
          pushTriUp(mesh,a,c,d,ua,uc,ud);
        }
      }

      if (hasSW) {
        // 人行道铺装 + 路缘石立面 + 外沿裙边
        // 人行道从车行带边缘(hw)起铺: 若从 swIn 起铺, 4.0~4.15m 会漏一条地形缝
        for (const sgn of [1, -1]) {
          if (sgn > 0 ? !s.swR : !s.swL) continue;
          // 短路段即使大半在路边，端部也可能把路缘伸进横向车道。
          if ([a,b].some(p=>overOtherRoad(p.x+p.ox*sgn*bandMid,p.z+p.oz*sgn*bandMid,ri,'lane'))) continue;
          const i0 = sgn * hw, i1 = sgn * swOut;
          if (!bake) { s.slabs.push(strip(s,i0,i1,.12)); continue; }
          const u0 = sgn > 0 ? 0 : 1, u1 = sgn > 0 ? 1 : 0;
          const vw = SW_IN + SW_W;
          quad(walk, s, i0, i1, 0.12,
            [u0, d0 / vw], [u1, d0 / vw], [u1, d1 / vw], [u0, d1 / vw]);
          const ci = i0;
          const A = pt(s, 0, ci, -0.3), B = pt(s, 1, ci, -0.3), C = pt(s, 1, ci, 0.12), D = pt(s, 0, ci, 0.12);
          pushTri(curb, A, B, C, [0, 0], [len / 2, 0], [len / 2, 0.42]);
          pushTri(curb, A, C, D, [0, 0], [len / 2, 0.42], [0, 0.42]);
          const co = sgn > 0 ? swOut : -swOut;
          const E = pt(s, 0, co, 0), F = pt(s, 1, co, 0);
          const gE = groundY(E[0], E[2]) - 0.6, gF = groundY(F[0], F[2]) - 0.6;
          pushTri(curb, [E[0], gE, E[2]], [F[0], gF, F[2]], F, [0, 0], [len / 2, 0], [len / 2, 1]);
          pushTri(curb, [E[0], gE, E[2]], F, E, [0, 0], [len / 2, 1], [0, 1]);
          for (let k = 0; k < 12; k++) curb.col.push(0.72, 0.72, 0.72);
        }
      } else if (bake && !ped) {
        // 城外道路: 两侧裙边盖住贴地缝隙
        for (const sgn of [1, -1]) {
          const co = sgn * W;
          const E = pt(s, 0, co, 0), F = pt(s, 1, co, 0);
          const gE = groundY(E[0], E[2]) - 0.5, gF = groundY(F[0], F[2]) - 0.5;
          pushTri(curb, [E[0], gE, E[2]], [F[0], gF, F[2]], F, [0, 0], [len / 2, 0], [len / 2, 1]);
          pushTri(curb, [E[0], gE, E[2]], F, E, [0, 0], [len / 2, 1], [0, 1]);
          for (let k = 0; k < 6; k++) curb.col.push(0.5, 0.47, 0.42);
        }
      }

      // 标线: 中心黄虚线 + 白色边线
      if (bake && !ped && !minor && rd.w >= 7) {
        const mk = (o0, o1, col) => {
          const c = col ? [1, 1, 1] : [0.95, 0.75, 0.15];
          const n0 = mark.pos.length / 3;
          quad(mark, s, o0, o1, 0.02, [0, 0], [1, 0], [1, 1], [0, 1]);
          for (let k = n0; k < mark.pos.length / 3; k++) mark.col.push(c[0], c[1], c[2]);
        };
        for (let k = Math.floor(d0 / 10); k * 10 < d1; k++) {
          const e0 = Math.max(d0, k * 10), e1 = Math.min(d1, k * 10 + 4);
          if (e1 - e0 < 0.3) continue;
          const t0 = (e0 - d0) / (d1 - d0), t1 = (e1 - d0) / (d1 - d0);
          const A = pt(s, t0, -0.08, 0.02), B = pt(s, t0, 0.08, 0.02), C = pt(s, t1, 0.08, 0.02), D = pt(s, t1, -0.08, 0.02);
          const n0 = mark.pos.length / 3;
          pushTriUp(mark, A, B, C, [0, 0], [1, 0], [1, 1]);
          pushTriUp(mark, A, C, D, [0, 0], [1, 1], [0, 1]);
          for (let k2 = n0; k2 < mark.pos.length / 3; k2++) mark.col.push(0.95, 0.75, 0.15);
        }
        if (rd.w >= 10) { mk(hw - 0.42, hw - 0.27, true); mk(-hw + 0.27, -hw + 0.42, true); }
      }

      // 行道树 / 路灯落点(城区, 避开路口)
      if (!bake && hasSW) {
        const span = d1 - d0;
        for (const [every, off, sink] of [[13, swOut - 0.7, treeSpots], [27, hw + 0.55, lampSpots]] as const) {
          for (let k = Math.floor(d0 / every); k * every < d1; k++) {
            const e = k * every;
            if (e < d0 + 0.5 || e > d1 - 0.5 || span < 1) continue;
            const t = (e - d0) / span;
            const side = (k % 2) ? 1 : -1;
            if (side > 0 ? !s.swR : !s.swL) continue;
            const p = pt(s, t, side * off, 0.12);
            if (!inTown(p[0], p[2])) continue;
            sink.push([p[0], p[1], p[2], side, s]);
          }
        }
      }
    }
  });

  // 铺装四边形: p = P0 + t*D + o*M(t), M(t) 是两端斜接法向的线性过渡。
  // 反解出 t∈[0,1] 的根，用于道路边界判断和离线车位查询。
  // 旧写法把 t 夹到 [0,1] 再按 omax 半径外延并取最大: 每段端点的高度会盖住下一段的坡面, 下坡就成了一级级台阶。
  let hitO = 0;
  const locate = (s, x, z) => {
    const dx = s.x1 - s.x0, dz = s.z1 - s.z0;
    const qx = x - s.x0, qz = z - s.z0;
    const mx = s.oxB - s.oxA, mz = s.ozB - s.ozA;
    // 落在某条横断面上的条件: cross(q - t*d, M0 + t*dm) = 0, 展开成 t 的二次式
    const c0 = qx * s.ozA - qz * s.oxA;
    const c1 = qx * mz - qz * mx - (dx * s.ozA - dz * s.oxA);
    const c2 = dz * mx - dx * mz;
    let t0 = -1, t1 = -1;
    if (Math.abs(c2) < 1e-9) {
      if (Math.abs(c1) > 1e-12) t0 = -c0 / c1;
    } else {
      const disc = c1 * c1 - 4 * c2 * c0;
      if (disc < 0) return -1;
      const r = Math.sqrt(disc);
      t0 = (-c1 + r) / (2 * c2);
      t1 = (-c1 - r) / (2 * c2);
    }
    let t = 0, o = 0, best = Infinity, found = false;
    for (let i = 0; i < 2; i++) {
      const tt = i ? t1 : t0;
      if (tt < -1e-6 || tt > 1 + 1e-6) continue;
      const ax = s.oxA + mx * tt, az = s.ozA + mz * tt;
      const oo = ((qx - dx * tt) * ax + (qz - dz * tt) * az) / (ax * ax + az * az);
      // 急弯处四边形自交会出现两个根, 取更靠近路中线的一支
      if (Math.abs(oo) < best) { best = Math.abs(oo); t = tt; o = oo; found = true; }
    }
    if (!found) return -1;
    hitO = o;
    return t < 0 ? 0 : t > 1 ? 1 : t;
  };

  // 行驶时按渲染三角形取高，避免圆形端帽把相邻路段的路缘带进车道。
  const slabY = (x, z, a, b, c) => {
    const bx = b[0] - a[0], bz = b[2] - a[2], cx = c[0] - a[0], cz = c[2] - a[2];
    const det = bx * cz - bz * cx;
    if (Math.abs(det) < 1e-8) return -1e9;
    const u = ((x - a[0]) * cz - (z - a[2]) * cx) / det;
    const v = (bx * (z - a[2]) - bz * (x - a[0])) / det;
    if (u < -1e-8 || v < -1e-8 || u + v > 1 + 1e-8) return -1e9;
    return a[1] + u * (b[1] - a[1]) + v * (c[1] - a[1]);
  };
  const walkAt = (x, z) => {
    const l = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return -1e9;
    let best = -1e9;
    for (const s of l) {
      if (s.slabs) {
        for (const [a,b,c,d] of s.slabs) {
          best = Math.max(best, slabY(x,z,a,b,c), slabY(x,z,a,c,d));
        }
        continue;
      }
      // 离线停车点仍按原路网选址，保持车辆编号和位置稳定。
      const t = locate(s, x, z);
      if (t < 0) continue;
      const o = hitO, oa = s.offs;
      if (o < oa[0] - 1e-4 || o > oa[oa.length - 1] + 1e-4) continue;
      // 人行道面比查询面高一个路缘台阶(0.12), 否则行人脚陷进铺装里
      let y = yAt(s, t, o);
      if ((s.swL || s.swR) && Math.abs(o) > s.hw + 0.01) y += 0.12;
      if (y > best) best = y;
    }
    return best;
  };
  const surfaceAt = (x, z) => Math.max(groundY(x, z), walkAt(x, z));
  // 点是否落在别的路的路面上(用来剔除路口上的树/灯)
  const onAsphalt = (x, z, self) => {
    const l = grid.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!l) return false;
    for (const s of l) {
      if (s === self || s.ped) continue;
      const t = locate(s, x, z);
      if (t >= 0 && Math.abs(hitO) < s.hw + 0.3) return true;
    }
    return false;
  };

  return { asph, dirt, cob, walk, curb, mark, treeSpots, lampSpots, surfaceAt, walkAt, onAsphalt, segs, pt };
}

export function buildRoads(osm: import("./world.ts").World, ground: import("./world.ts").Ground, blocked: import("./world.ts").Blocked) {
  const { asph, dirt, cob, treeSpots, lampSpots, surfaceAt, walkAt, onAsphalt, segs, pt } = prepareRoads(osm, ground, false);
  // ---- 行道树 ----
  const trees = treeSpots.filter(([x, y, z, side, s]) => !onAsphalt(x, z, s) && !(blocked && blocked(x, z, 0.6)));
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color(), up = new THREE.Vector3(0, 1, 0);
  const trunkMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.11, 0.17, 1, 6),
    new THREE.MeshStandardMaterial({ color: 0x5a4634, roughness: 1 }), trees.length);
  const crownMesh = new THREE.InstancedMesh(crownShape(),
    new THREE.MeshStandardMaterial({ vertexColors:true, roughness: 1, flatShading: true }), trees.length);
  trees.forEach(([x, y, z], i) => {
    const h = 2.6 + hash(i * 3.3) * 1.2, r = 1.5 + hash(i * 5.7) * 0.9;
    mtx.compose(pos.set(x, y + h / 2, z), q.identity(), scl.set(1, h, 1));
    trunkMesh.setMatrixAt(i, mtx);
    mtx.compose(pos.set(x, y + h + r * 0.55, z), q.identity(), scl.set(r, r * 0.85, r));
    crownMesh.setMatrixAt(i, mtx);
    const g = 0.32 + hash(i * 7.1) * 0.16;
    crownMesh.setColorAt(i, col.setRGB(g * 0.62, g, g * 0.42));
  });
  trunkMesh.instanceMatrix.needsUpdate = true;
  crownMesh.instanceMatrix.needsUpdate = true;
  if (crownMesh.instanceColor) crownMesh.instanceColor.needsUpdate = true;

  // ---- 路灯 ----
  const lamps = lampSpots.filter(([x, y, z, side, s]) => !onAsphalt(x, z, s));
  const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 6.4, 6),
    new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6, metalness: 0.5 }), lamps.length);
  const armMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(1.5, 0.07, 0.07),
    new THREE.MeshStandardMaterial({ color: 0x3a3f44, roughness: 0.6, metalness: 0.5 }), lamps.length);
  const headMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, emissive: 0xffd9a0, emissiveIntensity: 0, roughness: 0.4 });
  const headMesh = new THREE.InstancedMesh(new THREE.BoxGeometry(0.62, 0.1, 0.26), headMat, lamps.length);
  const glowTex = (() => {
    const [cv, c] = makeCanvas(128, 128);
    const g = c.createRadialGradient(64, 64, 2, 64, 64, 64);
    g.addColorStop(0, 'rgba(255,214,150,0.95)'); g.addColorStop(0.45, 'rgba(255,190,120,0.35)'); g.addColorStop(1, 'rgba(255,170,90,0)');
    c.fillStyle = g; c.fillRect(0, 0, 128, 128);
    return canvasTexture(cv, { repeat: false, aniso: 1 });
  })();
  const glowMat = new THREE.MeshBasicMaterial({
    map: glowTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending,
    depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const glowMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), glowMat, lamps.length);
  lamps.forEach(([x, y, z, side, s], i) => {
    // 灯臂朝路中: 落点处沿路的横向向量乘 side 即"从路中指向灯"
    const t = clamp(((x - s.x0) * (s.x1 - s.x0) + (z - s.z0) * (s.z1 - s.z0)) / s.len2, 0, 1);
    const lx = lerp(s.oxA, s.oxB, t) * side, lz = lerp(s.ozA, s.ozB, t) * side;
    const az = Math.atan2(lz, -lx);                        // 绕 y 转后局部 +x 指向路中
    mtx.compose(pos.set(x, y + 3.2, z), q.identity(), scl.set(1, 1, 1));
    poleMesh.setMatrixAt(i, mtx);
    q.setFromAxisAngle(up, az);
    mtx.compose(pos.set(x - lx * 0.7, y + 6.35, z - lz * 0.7), q, scl.set(1, 1, 1));
    armMesh.setMatrixAt(i, mtx);
    mtx.compose(pos.set(x - lx * 1.4, y + 6.28, z - lz * 1.4), q, scl.set(1, 1, 1));
    headMesh.setMatrixAt(i, mtx);
    const gp = pt(s, t, side * Math.max(0, s.hw - 1.6), 0.05);   // 光斑贴在路面上
    mtx.compose(pos.set(gp[0], gp[1], gp[2]), q.identity(), scl.set(11, 1, 11));
    glowMesh.setMatrixAt(i, mtx);
  });
  for (const m of [poleMesh, armMesh, headMesh, glowMesh]) m.instanceMatrix.needsUpdate = true;

  // ---- 材质 ----
  const meshes = [];
  const add = (b, mat) => { if (b.pos.length) meshes.push(mkMesh(b, mat)); };
  add(asph, new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.93 }));
  add(dirt, new THREE.MeshStandardMaterial({ map: dirtTexture(), roughness: 1 }));
  add(cob, new THREE.MeshStandardMaterial(slate()));
  const detailMaterials = [
    new THREE.MeshStandardMaterial({ map: sidewalkTexture(), roughness: 0.9 }),
    new THREE.MeshStandardMaterial({ map: concreteTexture(), roughness: 0.95, vertexColors: true, side: THREE.DoubleSide }),
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }),
  ];

  return {
    meshes, detailMaterials, trunkMesh, crownMesh, poleMesh, armMesh, headMesh, glowMesh, headMat, glowMat,
    surfaceAt, walkAt, onAsphalt, segs,
    stats: { segs: segs.length, trees: trees.length, lamps: lamps.length },
  };
}
