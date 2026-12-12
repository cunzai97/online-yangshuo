import * as THREE from 'three';
import type { VehicleSite, Blocked } from './world.ts';

export type Vehicle = VehicleSite & {rider:string|null; pedal:number};
export type VehicleChange = Pick<Vehicle,'id'|'x'|'z'|'yaw'|'rider'>;
export type Fleet = ReturnType<typeof makeVehicles>;
const reach = 2.4;
const labels = {bike:'自行车',scooter:'小电驴'};

// ID 对应离线清单下标。单人街景和房间各自保留停车位置，换房不携带车辆。
export function makeVehicles(sites:VehicleSite[], blocked:Blocked) {
  const create = ():Vehicle[] => sites.map(site=>({...site,rider:null,pedal:0}));
  const solo = create();
  let all = solo, self = 'local';
  let mounted:Vehicle|null = null;
  let nearest:Vehicle|null = null, closest:Vehicle|null = null;
  let x = 0, z = 0;
  const parked:Vehicle[] = [];

  function apply(change:VehicleChange) {
    const v = all[change.id];
    if (!v) return;
    Object.assign(v,change);
    if (v.rider === self) mounted = v;
    else if (v === mounted) mounted = null;
  }
  function enter(id:string, changes:VehicleChange[]) {
    mounted = nearest = closest = null;
    self = id;
    all = create();
    for (const change of changes) apply(change);
  }
  function leave() {
    mounted = nearest = closest = null;
    self = 'local';
    all = solo;
  }
  function drive(v:Vehicle, nx:number, nz:number, yaw:number) {
    v.pedal += ((nx-v.x)*Math.sin(yaw)+(nz-v.z)*Math.cos(yaw))*1.48;
    v.x = nx;
    v.z = nz;
    v.yaw = yaw;
  }
  // 街道两侧有门面、花箱等障碍，隔墙不能取车。
  function clearPath(tx:number,tz:number,r:number) {
    const steps = Math.ceil(Math.hypot(tx-x,tz-z)/.2);
    for (let i=1; i<=steps; i++) {
      if (blocked(x+(tx-x)*i/steps,z+(tz-z)*i/steps,r)) return false;
    }
    return true;
  }
  function scan(px:number,pz:number) {
    x = px; z = pz;
    nearest = closest = null;
    parked.length = 0;
    let min = Infinity, near = reach*reach;
    for (const v of all) {
      if (v.rider) continue;
      const d2 = (v.x-x)**2 + (v.z-z)**2;
      if (d2 < 16) parked.push(v);
      if (mounted) continue;
      if (d2 < min) { min = d2; closest = v; }
      if (d2 <= near && clearPath(v.x,v.z,.12)) { near = d2; nearest = v; }
    }
  }
  // 只把近处停放的车当作障碍，沿两轮之间的线段检查行人或车辆探头。
  function distanceSq(v:Vehicle,x:number,z:number) {
    const dx = x-v.x, dz = z-v.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
    const along = THREE.MathUtils.clamp(dx*sin+dz*cos,-.685,.435);
    return (dx-along*sin)**2+(dz-along*cos)**2;
  }
  function obstructed(x:number,z:number,tx:number,tz:number) {
    for (const v of parked) {
      if (v.rider) continue;
      const d = distanceSq(v,tx,tz);
      // 在旧停车位落地时仍能走出来。
      if (d < .64**2 && d < distanceSq(v,x,z)) return true;
    }
    return false;
  }
  // 两侧优先，避开邻车、店面和外摆。
  function stepOff(v:Vehicle) {
    x = v.x; z = v.z;
    let fallback = null;
    for (const angle of [0,Math.PI,.65,-.65,Math.PI-.65,Math.PI+.65,Math.PI/2,-Math.PI/2]) {
      const d = Math.abs(Math.cos(angle)) < .5 ? 1.45 : 1.05;
      const tx = v.x+Math.cos(v.yaw+angle)*d, tz = v.z-Math.sin(v.yaw+angle)*d;
      if (!clearPath(tx,tz,.38)) continue;
      const spot = {x:tx,z:tz};
      if (!parked.some(other=>other!==v && distanceSq(other,tx,tz)<1.2**2)) return spot;
      if (!obstructed(x,z,tx,tz)) fallback ??= spot;
    }
    return fallback;
  }
  const stats = {
    get mounted() { return mounted?.id ?? null; },
    get nearest() { return nearest?.id ?? null; },
    get nearby() { return all.filter(v=>(v.x-x)**2+(v.z-z)**2 < 25**2); },
    count: sites.length,
  };
  return {stats,enter,leave,apply,drive,scan,stepOff,obstructed,
    get all() {return all;}, get mounted() {return mounted;},
    get nearest() {return nearest;}, get closest() {return closest;},
  };
}

export function vehicleHints(fleet:Fleet, surfaceAt:(x:number,z:number)=>number) {
  const hint = document.getElementById('vehicleHint');
  const button = document.querySelector<HTMLButtonElement>('nav [data-key="KeyB"]');
  const label = document.getElementById('travel');
  const icon = document.getElementById('travelIcon');
  const position = new THREE.Vector3();
  function directions(x:number,z:number,yaw:number) {
    const v = fleet.closest;
    if (!v) return '附近没有空车';
    const dx = v.x-x, dz = v.z-z;
    const bearing = Math.round((Math.atan2(dx,-dz)+yaw)/(Math.PI/4));
    const dir = ['前方','右前方','右侧','右后方','身后','左后方','左侧','左前方'][(bearing%8+8)%8];
    return dir+'约 '+Math.max(1,Math.round(Math.hypot(dx,dz)))+' 米有'+labels[v.kind]+'，走近后上车';
  }
  function update(camera:THREE.Camera,walking:boolean,waiting:boolean) {
    const car = fleet.mounted, near = fleet.nearest, v = near || fleet.closest;
    const text = waiting ? '取车中' : car ? '下车' : near ? '上车' : '找车';
    if (label.textContent !== text) label.textContent = text;
    button.classList.toggle('ready',!!near && walking);
    button.disabled = !walking || waiting;
    const href = '#'+(car?.kind ?? near?.kind ?? 'bike');
    if (icon.getAttribute('href') !== href) icon.setAttribute('href',href);
    if (car || !walking || !v || waiting) { hint.hidden = true; return; }
    position.set(v.x,surfaceAt(v.x,v.z)+1.48,v.z);
    const distance = camera.position.distanceTo(position);
    if (distance > 13) { hint.hidden = true; return; }
    position.project(camera);
    const sx = (position.x+1)*innerWidth/2, sy = (1-position.y)*innerHeight/2;
    hint.hidden = Math.abs(position.z)>1 || sx<0 || sx>innerWidth || sy<78 || sy>innerHeight-80;
    if (hint.hidden) return;
    const title = near ? '上车 · '+labels[v.kind] : labels[v.kind]+' · 走近骑行';
    const span = hint.querySelector('span');
    if (span.textContent !== title) {
      span.textContent = title;
      hint.querySelector('use').setAttribute('href','#'+v.kind);
    }
    hint.classList.toggle('ready',!!near);
    hint.style.left = Math.max(84,Math.min(innerWidth-84,sx))+'px';
    hint.style.top = sy+'px';
  }
  return {update,directions};
}
