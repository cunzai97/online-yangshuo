import type { Building, Footprint } from './world.ts';

// 车辆的每个探头沿位移扫过行人圆柱。初始重叠时仍允许往外退。
export function hitsPerson(x:number,z:number,tx:number,tz:number,px:number,pz:number,radius:number) {
  const dx=tx-x, dz=tz-z, ax=px-x, az=pz-z;
  const along = ax*dx+az*dz;
  if (along<=0) return false;
  const t = Math.min(1,along/(dx*dx+dz*dz));
  return (ax-t*dx)**2+(az-t*dz)**2 < radius*radius;
}

// 把凹形墙体逐边铺成一个静态三角网格，保留门洞和内凹角。地面高度仍由铺装查询决定。
export async function makePhysics(buildings: Building[], obstacles: Footprint[],
  surfaceAt: (x: number, z: number) => number, radius: number) {
  const {default: R} = await import('@dimforge/rapier3d-compat');
  await R.init();
  const world = new R.World({x: 0, y: 0, z: 0});
  const vertices: number[] = [], faces: number[] = [];
  function walls({p}: Footprint, height: number) {
    const first = vertices.length / 3;
    for (let i = 0; i < p.length; i++) {
      const [x,z] = p[i];
      const ground = surfaceAt(x,z);
      vertices.push(x, ground - 1, z, x, ground + height, z);
      const a = first + 2*i, b = first + 2*((i+1) % p.length);
      if (x !== p[(i+1)%p.length][0] || z !== p[(i+1)%p.length][1]) faces.push(a,b,b+1, a,b+1,a+1);
    }
  }
  for (const b of buildings) walls(b, Math.max(3,b.h));
  for (const o of obstacles) walls(o, 1.2);
  world.createCollider(R.ColliderDesc.trimesh(new Float32Array(vertices),new Uint32Array(faces)));
  const capsule = world.createCollider(R.ColliderDesc.capsule(0.5, radius));
  const controller = world.createCharacterController(0.015);
  controller.setSlideEnabled(true);
  world.step(); // 静态世界只建一次空间索引
  const stats = {engine: 'Rapier ' + R.version(), triangles: faces.length / 3, contacts: 0};
  function move(x: number,z: number,dx: number,dz: number) {
    capsule.setTranslation({x, y:surfaceAt(x,z) + 0.9, z});
    controller.computeColliderMovement(capsule, {x:dx,y:0,z:dz});
    const delta = controller.computedMovement();
    const hit = controller.numComputedCollisions() > 0;
    if (hit) stats.contacts++;
    return {x:x+delta.x,z:z+delta.z,hit};
  }
  return {move, stats};
}
