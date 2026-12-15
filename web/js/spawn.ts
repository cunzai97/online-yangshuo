import { inTown, type buildRoads } from './roads.ts';
import { makeTownMask } from './terrain.ts';
import { makeCollision, type Blocked, type World } from './world.ts';

// 只决定玩家进入时的位置，离线车位继续使用固定的西街基准。
export function townSpawn(osm:World, roads:Pick<ReturnType<typeof buildRoads>,'walkAt'|'surfaceAt'>,
  blocked:Blocked, nearWalker:(x:number,z:number)=>boolean, random=Math.random) {
  const core=makeTownMask(osm,15); // 与漫游地图的城区密度一致，排除郊外村落。
  const wet=new Set(osm.waterMask);
  // 水域跨度远大于房屋，使用较粗的查询网格，最终仍按实际多边形判定。
  const pond=makeCollision(osm.waters,128).blocked;
  const candidates=[];
  for(const road of osm.roads) {
    if(!road.n || !['pedestrian','residential','unclassified'].includes(road.c)) continue;
    for(let i=1;i<road.p.length;i++) {
      const [x,,z]=road.p[i-1], [bx,,bz]=road.p[i];
      const dx=bx-x, dz=bz-z, len=Math.hypot(dx,dz);
      if(len>=12 && inTown(x,z) && inTown(bx,bz)) candidates.push({x,z,dx,dz,len});
    }
  }
  // 不放回抽取。沿街面向前方，身后给跟随镜头留出 4 米。
  while(candidates.length) {
    const i=Math.floor(random()*candidates.length);
    const {x,z,dx,dz,len}=candidates[i];
    candidates[i]=candidates[candidates.length-1];
    candidates.pop();
    const dir=random()<.5 ? 1 : -1;
    const t=(6+random()*(len-12))/len;
    const px=x+dx*t, pz=z+dz*t, ux=dx*dir/len, uz=dz*dir/len;
    if(!core(px,pz) || nearWalker(px,pz)) continue;
    const nearby=osm.vehicles.filter(v=>(v.x-px)**2+(v.z-pz)**2<8**2);
    let clear=true, last=roads.walkAt(px-ux*4,pz-uz*4);
    for(let d=-4;d<=6;d+=.5) {
      const x=px+ux*d, z=pz+uz*d, y=roads.walkAt(x,z);
      if(!Number.isFinite(y) || y < -1e8 || y<roads.surfaceAt(x,z) || Math.abs(y-last)>.2 ||
          nearby.some(v=>(v.x-x)**2+(v.z-z)**2<1.5**2) ||
          wet.has(Math.floor(x/48)+','+Math.floor(z/48)) || pond(x,z,.5) || blocked(x,z,.6)) {
        clear=false;
        break;
      }
      last=y;
    }
    if(clear) return {x:px,z:pz,yaw:Math.atan2(-ux,-uz)};
  }
  return null;
}
