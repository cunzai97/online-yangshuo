export type Point = [number, number];
export type XYZ = [number, number, number];
export interface Footprint { p: Point[] }
export interface Building extends Footprint { h: number; z?: number; shop?: number }
export interface Road { p: XYZ[]; n?: string; t: number; w: number; c: string }
export interface VehicleSite { id: number; kind: 'bike' | 'scooter'; x: number; z: number; yaw: number }
export interface World {
  vehicles: VehicleSite[];
  buildings: Building[]; roads: Road[]; ped: XYZ[][]; street: Record<string, string>;
  rivers: {L: XYZ[]; R: XYZ[]; C: XYZ[]; w?: number; n?: string}[];
  waters: {p: Point[]; y: number}[]; peaks: {x: number; z: number; name: string}[];
  waterMask: string[]; meta: {pedSetback?: number};
}
export interface Terrain {
  cols: number; rows: number; h: Float32Array; h0: Float32Array;
  size_m: {x: number; z: number};
}
export interface Landmark { id: string; at: Point; rot?: number; river?: string }
export interface Base { osm: World; terrain: Terrain; content: Landmark[] }
export type Tile = [x: number, z: number, file: string];
export interface Manifest {version: number; size: number; base: string; tiles: Tile[]}
export type TileData = {file: string; layers: Float32Array[]};
export type Blocked = (x: number, z: number, radius?: number) => boolean;
export type Ground = ReturnType<typeof import('./terrain.ts').makeGround>;
export interface Front {
  cx: number; cz: number; nx: number; nz: number; y0: number;
  bw: number; variant: number; seed: number; clearance: number;
}

// 建筑碰撞: 16m 网格 + 多边形射线法(比 AABB 准, L 形/凹形楼不会把空地也堵死)
const OFF8 = [[1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707], [-1, 0], [-0.707, -0.707], [0, -1], [0.707, -0.707]];
export function makeCollision(buildings: Footprint[]) {
  const CS = 16;
  const grid = new Map();
  const polys = [];
  for (const b of buildings) {
    if (b.p.length < 3) continue;
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const [x, z] of b.p) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      minz = Math.min(minz, z); maxz = Math.max(maxz, z);
    }
    const poly = { p: b.p, minx, maxx, minz, maxz };
    polys.push(poly);
    for (let cx = Math.floor(minx / CS); cx <= Math.floor(maxx / CS); cx++) {
      for (let cz = Math.floor(minz / CS); cz <= Math.floor(maxz / CS); cz++) {
        const k = cx + ',' + cz;
        let l = grid.get(k);
        if (!l) grid.set(k, l = []);
        l.push(poly);
      }
    }
  }
  const inPoly = (p, x, z) => {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const x1 = p[i][0], z1 = p[i][1], x2 = p[j][0], z2 = p[j][1];
      if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) c = !c;
    }
    return c;
  };
  const blocked = (x, z, r = 0) => {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const l = grid.get((cx + dx) + ',' + (cz + dz));
        if (!l) continue;
        for (const b of l) {
          if (x < b.minx - r || x > b.maxx + r || z < b.minz - r || z > b.maxz + r) continue;
          if (inPoly(b.p, x, z)) return true;
          if (r > 0) for (const [ox, oz] of OFF8) if (inPoly(b.p, x + ox * r, z + oz * r)) return true;
        }
      }
    }
    return false;
  };
  return { blocked, polys };
}

export function findSpawn(osm: World, blocked: Blocked) {
  // 离线停车点与客户端共用西街出生基准，朝前留出 18 米。
  const line = osm.ped[0] || [];
  for (let k = 1; k < line.length; k++) {
    const [x0, , z0] = line[k - 1], [x1, , z1] = line[k];
    const seg = Math.hypot(x1 - x0, z1 - z0);
    if (seg < 20) continue;
    const ux = (x1 - x0) / seg, uz = (z1 - z0) / seg;
    for (let s = 0; s <= seg - 18; s += 3) {
      const x = x0 + ux * s, z = z0 + uz * s;
      let clear = true;
      for (let q = 0; q <= 18; q += 3) {
        if (blocked(x + ux * q, z + uz * q, 0.38)) { clear = false; break; }
      }
      if (clear) return { x, z, yaw: Math.atan2(-ux, -uz) };
    }
  }
  return { x: 4120, z: -3050, yaw: -Math.PI / 2 };
}
