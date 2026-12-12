import type * as THREE from 'three';
import { clamp, lerp } from './util.ts';

export type Ride = 'walk' | 'bike' | 'scooter';
type Move = (x:number, z:number, dx:number, dz:number) => {x:number, z:number, hit:boolean};

// 沿车身布置三个半径 38 cm 的碰撞探头，共用步行的 Rapier 扫掠。
const offsets = [.63, 0, -.37];
export function willFit(x:number, z:number, yaw:number, move:Move) {
  return offsets.every(d => !d || !move(x, z, -Math.sin(yaw)*d, -Math.cos(yaw)*d).hit);
}

export function makeDrive() {
  let speed = 0, steering = 0;
  function step(ride:Ride, dt:number, keys:Record<string,boolean>, x:number, z:number, yaw:number, move:Move, mouseTurn = 0) {
    const bike = ride === 'bike';
    const throttle = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const keysTurn = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    const target = keys.Space || ride === 'walk' ? 0 : throttle > 0 ? (bike ? 6 : 10) : throttle * 1.8;
    const drag = 1.45 + .013*speed*speed;
    const acceleration = keys.Space ? 10 : speed * target < 0 ? 8 : !target ? drag : bike ? 3.5 : 5;
    const previous = speed;
    speed += clamp(target - speed, -acceleration*dt, acceleration*dt);
    const v = (previous+speed)/2, distance = v*dt;

    // 鼠标速度和按键共同控制把角。按轴距计算转弯，高速时限制侧向加速度。
    const steer = clamp(keysTurn + (dt ? mouseTurn/(1.15*dt) : 0),-1,1);
    const old = steering;
    steering = lerp(steering,steer,1-Math.exp(-dt/(steer ? .18 : .14)));
    const wheelbase = rear-front, absV = Math.abs(v);
    const maxRate = Math.min(1.1,5.5/Math.max(1,absV));
    const lock = Math.min(.54,Math.atan(wheelbase*maxRate/Math.max(.1,absV)));
    const turn = distance*Math.tan(lock*(old+steering)/2)/wheelbase;
    // 分段扫过转弯的内外侧，防止快速转弯时车头穿过障碍物。
    const count = Math.ceil((Math.abs(distance) + Math.abs(turn)*offsets[0]) / .25);
    for (let i = 0; i < count; i++) {
      const next = yaw + turn/count, mid = (yaw+next)/2;
      const dx = -Math.sin(next), dz = -Math.cos(next);
      const nx = x - Math.sin(mid)*distance/count, nz = z - Math.cos(mid)*distance/count;
      for (const d of offsets) {
        const sx = x - Math.sin(yaw)*d, sz = z - Math.cos(yaw)*d;
        const tx = nx + dx*d, tz = nz + dz*d;
        if (tx === sx && tz === sz) continue;
        const result = move(sx, sz, tx-sx, tz-sz);
        if (result.hit && Math.hypot(result.x-tx, result.z-tz) > .0001) {
          speed = 0;
          return {x, z, yaw, speed, lifting:false};
        }
      }
      x = nx; z = nz; yaw = next;
    }
    const lifting = ride === 'scooter' && throttle > 0 && speed >= 1.5 && !keys.Space &&
      !!(keys.ShiftLeft || keys.ShiftRight || keys.touchLift);
    return {x, z, yaw, speed, lifting};
  }
  return {step, reset: () => { speed = steering = 0; }};
}

export const front = -.685, rear = .435, scooterRadius = .245;

// 人和车是两个独立模型，按同一对轮胎接地点确定高度和俯仰。
export function placeOnWheels(root:THREE.Object3D, surfaceAt:(x:number,z:number)=>number, x:number,z:number,yaw:number,
  wheelie=0, lean=0, suspension=0) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const a = surfaceAt(x+front*sin,z+front*cos), b = surfaceAt(x+rear*sin,z+rear*cos);
  const slope = Math.atan2(a-b,rear-front);
  const pitch = slope + .60*wheelie;
  root.position.set(x,lerp(b,a,rear/(rear-front)),z);
  if (wheelie) {
    // 绕后轮轴心转动，补偿车架原点的位移，保持后轮接地。
    const ds = Math.sin(pitch)-Math.sin(slope), dc = Math.cos(slope)-Math.cos(pitch);
    const back = rear*dc - scooterRadius*ds;
    root.position.x += sin*back;
    root.position.z += cos*back;
    root.position.y += rear*ds + scooterRadius*dc;
  }
  root.rotation.set(pitch+suspension,yaw,lean,'YXZ');
}
