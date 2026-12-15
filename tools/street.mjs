// 在西街转角向下投射射线，用渲染三角形独立核对脚下高度和河面遮挡。
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {Ray,Vector3} from 'three';
import {makeGround} from '../web/js/terrain.ts';
import {prepareRoads} from '../web/js/roads.ts';
import {makeCollision} from '../web/js/world.ts';
import {townSpawn} from '../web/js/spawn.ts';
import {distanceSq} from '../web/js/vehicles.ts';
import {rng} from '../web/js/util.ts';

const read = name=>readFileSync('dist/world/'+name);
const data = gunzipSync(read(JSON.parse(read('manifest.json')).base));
const n = data.readUInt32LE(4);
const {osm,terrain} = JSON.parse(data.subarray(12+8*n).toString());
terrain.h = new Float32Array(data.buffer,data.byteOffset+12,n);
terrain.h0 = new Float32Array(data.buffer,data.byteOffset+12+4*n,n);
const roads = prepareRoads(osm,makeGround(terrain),false);
const origin = new Vector3(4076.3,400,-3202.3), hit = new Vector3();
const ray = new Ray(origin,new Vector3(0,-1,0));
const paving=[], dirt=[], water=[];
for (const [mesh,triangles] of [[roads.cob,paving],[roads.dirt,dirt]]) {
  for (let i=0;i<mesh.pos.length;i+=9) {
    if (Math.hypot(mesh.pos[i]-origin.x,mesh.pos[i+2]-origin.z)>50) continue;
    triangles.push([0,3,6].map(j=>new Vector3().fromArray(mesh.pos,i+j)));
  }
}
for (const {L,R} of osm.rivers) {
  const point = ([x,z,y])=>new Vector3(x,y,z);
  for (let i=1;i<L.length;i++) {
    if (Math.hypot(L[i][0]-origin.x,L[i][1]-origin.z)>80) continue;
    const [a,b,c,d]=[L[i-1],R[i-1],R[i],L[i]].map(point);
    water.push([a,b,c],[a,c,d]);
  }
}
function height(triangles) {
  let y=-Infinity;
  for (const [a,b,c] of triangles) if (ray.intersectTriangle(a,b,c,false,hit)) y=Math.max(y,hit.y);
  return y;
}
let crossings=0;
for (let i=-30;i<100;i++) {
  const angle=i<0 ? Math.atan2(33.9,34.5) : Math.atan2(8.9,13.5);
  const s=Math.sin(angle), c=Math.cos(angle);
  for (let j=-28;j<=28;j++) {
    origin.x=4076.3+(-i*s+j*c)*.2;
    origin.z=-3202.3+(-i*c-j*s)*.2;
    const y=height(paving), river=height(water);
    if (Number.isFinite(river)) crossings++;
    assert(Number.isFinite(y) && y>height(dirt) && y>river,'铺装缺口或穿模 '+origin.toArray());
    assert(Math.abs(roads.surfaceAt(origin.x,origin.z)-y)<1e-5,'脚下高度不符 '+origin.toArray());
  }
}
assert(crossings>0,'没有覆盖过水路段');
console.log('OK 西街铺装与落脚高度，覆盖过水点',crossings);

// 36 km/h、60 帧/秒，沿中心线两侧逐帧检查路缘是否误伸进车道。
for (const name of ['桂花路','叠翠路']) {
  let samples=0, peak=0;
  for (const rd of osm.roads.filter(r=>r.n===name)) {
    for (let i=1;i<rd.p.length;i++) {
      const [x,,z]=rd.p[i-1], dx=rd.p[i][0]-x, dz=rd.p[i][2]-z;
      const len=Math.hypot(dx,dz);
      for (const offset of [-1.15,1.15]) {
        let last;
        for (let d=0;d<len;d+=1/6) {
          const y=roads.surfaceAt(x+(dx*d+dz*offset)/len,z+(dz*d-dx*offset)/len);
          if (last!==undefined) { peak=Math.max(peak,Math.abs(y-last)); samples++; }
          last=y;
        }
      }
    }
  }
  assert(samples>0 && peak<.08,name+' 车道高度跳变 '+peak);
  console.log('OK',name,samples,'次相邻采样，最大高差（厘米）',Math.round(peak*1000)/10);
}

// 按实际河道断面和两轮间的车身线段复核，不依赖出生选择时的水域粗格和车辆包围圈。
const blocked=makeCollision(osm.buildings).blocked;
const river=makeCollision(osm.rivers.flatMap(({L,R})=>
  L.slice(1).map((p,i)=>({p:[L[i],p,R[i+1],R[i]]})))).blocked;
const random=rng(24837), cells=new Set();
for(let i=0;i<128;i++) {
  const start=townSpawn(osm,roads,blocked,()=>false,random);
  assert(start,'城内没有可用的出生点');
  const {x,z,yaw}=start;
  assert(x>=3200 && x<=6800 && z>=-5200 && z<=-1200);
  cells.add(Math.floor(x/120)+','+Math.floor(z/120));
  for(let d=-4;d<=6;d+=.5) {
    const u=x-Math.sin(yaw)*d, v=z-Math.cos(yaw)*d;
    assert(roads.walkAt(u,v)>0 && !blocked(u,v,.38) && !river(u,v,.38),'出生点周围不可走');
    assert(!osm.vehicles.some(car=>distanceSq(car,u,v)<.64**2),'出生点附近有车辆挡路');
  }
}
assert(cells.size>=5,'出生范围过于集中');
assert.equal(townSpawn(osm,roads,()=>true,()=>false,random),null);
assert.equal(townSpawn(osm,roads,blocked,()=>true,random),null);
console.log('OK 城内随机出生，覆盖街区网格',cells.size);
