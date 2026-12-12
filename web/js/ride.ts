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
  let speed = 0;
  function step(ride:Ride, dt:number, keys:Record<string,boolean>, x:number, z:number, yaw:number, move:Move, mouseTurn = 0) {
    const bike = ride === 'bike';
    const throttle = (keys.KeyW || keys.ArrowUp ? 1 : 0) - (keys.KeyS || keys.ArrowDown ? 1 : 0);
    const steer = (keys.KeyA || keys.ArrowLeft ? 1 : 0) - (keys.KeyD || keys.ArrowRight ? 1 : 0);
    const target = keys.Space || ride === 'walk' ? 0 : throttle > 0 ? (bike ? 6 : 10) : throttle * 1.8;
    const acceleration = keys.Space ? 13 : speed * target < 0 ? 8 : !target ? 2.6 : bike ? 3.5 : 5;
    speed += clamp(target - speed, -acceleration*dt, acceleration*dt);
    const distance = speed * dt;
    const turn = mouseTurn + steer * (speed < 0 ? -1 : 1) * dt * (2.1 - .08*Math.abs(speed));
    // 分段扫过转弯的内外侧。允许原地转向和倒车脱困，不让车头滑进墙里。
    const count = Math.ceil((Math.abs(distance) + Math.abs(turn)*offsets[0]) / .25);
    for (let i = 0; i < count; i++) {
      const next = yaw + turn/count;
      const dx = -Math.sin(next), dz = -Math.cos(next);
      const nx = x + dx*distance/count, nz = z + dz*distance/count;
      for (const d of offsets) {
        const sx = x - Math.sin(yaw)*d, sz = z - Math.cos(yaw)*d;
        const tx = nx + dx*d, tz = nz + dz*d;
        if (tx === sx && tz === sz) continue;
        const result = move(sx, sz, tx-sx, tz-sz);
        if (result.hit && Math.hypot(result.x-tx, result.z-tz) > .0001) {
          speed = 0;
          return {x, z, yaw, speed};
        }
      }
      x = nx; z = nz; yaw = next;
    }
    return {x, z, yaw, speed};
  }
  return {step, reset: () => { speed = 0; }};
}

export const front = -.685, rear = .435;

// 人和车是两个独立模型，按同一对轮胎接地点确定高度和俯仰。
export function placeOnWheels(root:THREE.Object3D, surfaceAt:(x:number,z:number)=>number, x:number,z:number,yaw:number) {
  const sin = Math.sin(yaw), cos = Math.cos(yaw);
  const a = surfaceAt(x+front*sin,z+front*cos), b = surfaceAt(x+rear*sin,z+rear*cos);
  root.position.set(x,lerp(b,a,rear/(rear-front)),z);
  root.rotation.set(Math.atan2(a-b,rear-front),yaw,0,'YXZ');
}
