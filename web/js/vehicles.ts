import * as THREE from 'three';
import type { VehicleSite, Blocked } from './world.ts';
import { front, rear, modelOf, models, type Model } from './ride.ts';

const upright = {lifting:false, wheelie:0, speed:0, lean:0, pitch:0, steer:0};
export type Vehicle = VehicleSite & {model:Model; rider:string|null; pedal:number} & typeof upright;
export type VehicleChange = Pick<Vehicle,'id'|'x'|'z'|'yaw'|'rider'>;
export type Fleet = ReturnType<typeof makeVehicles>;
const reach = 2.4;


// 两轮之间的线段同时用于车辆碰撞、下车选点和行人避让。
export function distanceSq(v:Vehicle,x:number,z:number) {
  const dx = x-v.x, dz = z-v.z, sin = Math.sin(v.yaw), cos = Math.cos(v.yaw);
  const along = THREE.MathUtils.clamp(dx*sin+dz*cos,front,rear);
  return (dx-along*sin)**2+(dz-along*cos)**2;
}

// ID 对应离线清单下标。单人街景和房间各自保留停车位置，换房不携带车辆。
export function makeVehicles(sites:VehicleSite[], blocked:Blocked) {
  const create = ():Vehicle[] => sites.map(site=>({...site,model:modelOf(site),rider:null,pedal:0,...upright}));
  const solo = create();
  let all = solo, self = 'local';
  let mounted:Vehicle|null = null;
  let nearest:Vehicle|null = null, closest:Vehicle|null = null;
  let x = 0, z = 0;
  const nearby:Vehicle[] = [];

  function apply(change:VehicleChange) {
    const v = all[change.id];
    if (!v) return;
    Object.assign(v,change);
    if (!v.rider) Object.assign(v,upright);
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
  function drive(v:Vehicle, nx:number, nz:number, yaw:number, dt:number, lifting:boolean) {
    // 同游只传起落意图，两端按帧时间平滑抬起和落回。
    v.lifting = v.kind === 'scooter' && lifting;
    v.wheelie = THREE.MathUtils.clamp(v.wheelie + dt*(v.lifting ? 1.9 : -3.2),0,1);
    // 只按实际走过的弧线压弯，碰撞停住或在原地打方向时自动立正。
    const travel = -(nx-v.x)*Math.sin(yaw)-(nz-v.z)*Math.cos(yaw);
    v.pedal -= travel*1.48;
    if (dt>0) {
      const speed = THREE.MathUtils.clamp(travel/dt,-1.8,models[v.model].max);
      const delta = yaw-v.yaw;
      const rate = Math.atan2(Math.sin(delta),Math.cos(delta))/dt;
      const lean = THREE.MathUtils.clamp(Math.atan(speed*rate/9.81),-.38,.38);
      const steer = Math.abs(speed)<.15 ? 0 : Math.atan((rear-front)*rate/speed);
      const contact = 1-v.wheelie;
      v.lean = THREE.MathUtils.damp(v.lean,lean*contact,8,dt);
      v.steer = THREE.MathUtils.damp(v.steer,THREE.MathUtils.clamp(steer,-.54,.54)*contact,17,dt);
      // 加减速引起前后悬挂压缩量差，限制在约 5 cm 内。远端低频同步不推算瞬时加速度。
      const load = v.rider===self ? THREE.MathUtils.clamp((speed-v.speed)*.0045/dt,-.045,.035) : 0;
      v.pitch = THREE.MathUtils.damp(v.pitch,load*contact,12,dt);
      v.speed = speed;
    }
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
    nearby.length = 0;
    let min = Infinity, near = reach*reach;
    for (const v of all) {
      if (v === mounted) continue;
      const d2 = (v.x-x)**2 + (v.z-z)**2;
      if (d2 < 16) nearby.push(v);
      if (mounted || v.rider) continue;
      if (d2 < min) { min = d2; closest = v; }
      if (d2 <= near && clearPath(v.x,v.z,.12)) { near = d2; nearest = v; }
    }
  }
  function obstructed(x:number,z:number,tx:number,tz:number) {
    for (const v of nearby) {
      if (v === mounted) continue;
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
      if (!nearby.some(other=>other!==v && distanceSq(other,tx,tz)<1.2**2)) return spot;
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

export function vehicleHints(fleet:Fleet) {
  const hint = document.getElementById('vehicleHint');
  const button = document.querySelector<HTMLButtonElement>('nav [data-key="KeyB"]');
  const label = document.getElementById('travel');
  const icon = document.getElementById('travelIcon');
  function bearingTo(v:Vehicle,x:number,z:number,yaw:number) {
    const dx = v.x-x, dz = v.z-z;
    const bearing = Math.round((Math.atan2(dx,-dz)+yaw)/(Math.PI/4));
    const dir = ['前方','右前方','右侧','右后方','身后','左后方','左侧','左前方'][(bearing%8+8)%8];
    return dir+'约 '+Math.max(1,Math.round(Math.hypot(dx,dz)))+' 米';
  }
  function directions(x:number,z:number,yaw:number) {
    const v = fleet.closest;
    return v ? bearingTo(v,x,z,yaw)+'有'+models[v.model].name+'，走近后上车' : '附近没有空车';
  }
  function list(x:number,z:number,yaw:number) {
    const rows = document.getElementById('nearbyRides');
    rows.replaceChildren();
    for (const key of Object.keys(models) as Model[]) {
      const model=models[key];
      let best:Vehicle|null=null, d=Infinity;
      for (const v of fleet.all) {
        if (v.rider || v.model!==key) continue;
        const dist=(v.x-x)**2+(v.z-z)**2;
        if(dist<d){ best=v; d=dist; }
      }
      const row=document.createElement('div');
      row.style.setProperty('--paint','#'+model.paint.toString(16).padStart(6,'0'));
      row.textContent=model.name;
      const distance=document.createElement('span');
      distance.textContent=best ? bearingTo(best,x,z,yaw) : '暂无空车';
      row.append(distance);
      rows.append(row);
    }
  }
  function update(walking:boolean,waiting:boolean) {
    const car = fleet.mounted, near = fleet.nearest;
    const text = waiting ? '取车中' : car ? '下车' : near ? '上车' : '找车';
    if (label.textContent !== text) label.textContent = text;
    button.classList.toggle('ready',!!near && walking);
    button.disabled = !walking || waiting;
    const href = '#'+(car?.kind ?? near?.kind ?? 'bike');
    if (icon.getAttribute('href') !== href) icon.setAttribute('href',href);
    hint.hidden = !!car || !walking || !near || waiting;
    if (hint.hidden) return;
    const title = '骑上'+models[near.model].name;
    const span = hint.querySelector('span');
    if (span.textContent !== title) {
      span.textContent = title;
      hint.querySelector('use').setAttribute('href','#'+near.kind);
    }
  }
  return {update,directions,list};
}
