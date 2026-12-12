export type Point = [number, number];
export type XYZ = [number, number, number];
export interface Footprint { p: Point[] }
export interface Building extends Footprint { h: number; z?: number; shop?: number }
export interface Road { p: XYZ[]; n?: string; t: number; w: number; c: string }
export interface World {
  buildings: Building[]; roads: Road[]; ped: XYZ[][]; street: Record<string, string>;
  rivers: {L: XYZ[]; R: XYZ[]; C: XYZ[]; w?: number; n?: string}[];
  waters: {p: Point[]; y: number}[]; peaks: {x: number; z: number; name: string}[];
  waterMask: string[]; meta: {pedSetback?: number};
}
export interface Terrain {
  cols: number; rows: number; h: Float32Array; h0: Float32Array;
  size_m: {x: number; z: number};
}
export interface Landmark { id: string; at: Point; rot?: number }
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
