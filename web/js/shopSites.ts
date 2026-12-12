import type { Building, Point } from './world.ts';

// 绑定西街补楼的临街边中点，建筑数组重排不影响店名。只选进深完整、无交叠的铺位。
const addresses = [
  ['cafe','岩下咖啡',4,4110.98,-3175.57],
  ['rice','桂花米粉',0,4103.97,-3182.70],
  ['inn','花间客栈',3,4096.96,-3189.84],
  ['tea','漓水茶坊',1,4088.40,-3181.43],
  ['fish','渔火啤酒鱼',2,4081.39,-3188.56],
  ['books','山水书屋',7,4068.50,-3223.53],
] as const;

export function shopSites(buildings:Building[]) {
  const shops:Site[] = [];
  for (const [slug,name,id,mx,mz] of addresses) {
    const building = buildings.find(({p})=>p.length===4 &&
      Math.hypot((p[0][0]+p[1][0])/2-mx,(p[0][1]+p[1][1])/2-mz)<.05);
    if (!building) continue;
    const [a,b,c] = building.p;
    const x = (a[0]+b[0])/2, z = (a[1]+b[1])/2;
    const yaw = Math.atan2(b[0]-c[0],b[1]-c[1]);
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    const at = (u:number,v:number):Point => [x+u*cos+v*sin,z-u*sin+v*cos];
    const local = (px:number,pz:number):Point => [(px-x)*cos-(pz-z)*sin,(px-x)*sin+(pz-z)*cos];
    function wall(u:number,v:number,w:number,d:number): Building {
      return {p:[at(u-w/2,v-d/2),at(u+w/2,v-d/2),at(u+w/2,v+d/2),at(u-w/2,v+d/2)],h:building.h};
    }
    const walls = [wall(0,-9.8,9.2,.4)];
    for (const side of [-1,1]) {
      walls.push(wall(side*4.5,-4.85,.2,9.9),wall(side*2.85,-.04,3.5,.2));
    }
    shops.push({slug,name,id,x,z,yaw,at,local,walls,building,lintel:0});
  }
  return shops;
}

export interface Site {
  slug:string; name:string; id:number; x:number; z:number; yaw:number; lintel:number;
  building:Building; walls:Building[]; at:(u:number,v:number)=>Point; local:(x:number,z:number)=>Point;
}
