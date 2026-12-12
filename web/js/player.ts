import * as THREE from 'three';
import { clamp, lerp } from './util.ts';
import { outfits, buildOutfit } from './outfits.ts';
import { placeOnWheels, type Ride } from './ride.ts';

export function makePlayer(scene: THREE.Scene, surfaceAt: (x: number, z: number) => number, blocked: import("./world.ts").Blocked, third: boolean, outfit = 0) {
  if (!Number.isInteger(outfit) || !outfits[outfit]) outfit = 0;
  const state = {third, visible:false, distance:0, facing:0, outfit, ride:'walk' as Ride};
  const root = new THREE.Group();
  root.rotation.order = 'YXZ';
  scene.add(root);
  const material = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.88, emissive:0x1e1916});
  let clothes = buildOutfit(outfit);
  const parts: {key:keyof typeof clothes; mesh:THREE.Mesh}[] = [];
  function part(parent:THREE.Object3D, key:keyof typeof clothes) {
    const mesh = new THREE.Mesh(clothes[key],material);
    parts.push({key,mesh});
    parent.add(mesh);
    return mesh;
  }
  const body = part(root,'body');
  const limbs = [-1,1].map(side => {
    const arm = part(body,'arm'), forearm = part(arm,'forearm');
    arm.position.set(side*.315,.47,0);
    forearm.position.y = -.295;
    const thigh = part(root,'thigh'), calf = part(thigh,'calf'), shoe = part(calf,'shoe');
    calf.position.y = shoe.position.y = -.425;
    return {side,arm,forearm,thigh,calf,shoe};
  });
  function setOutfit(id:number) {
    if (id === state.outfit || !Number.isInteger(id) || !outfits[id]) return;
    const next = buildOutfit(id);
    for (const {key,mesh} of parts) mesh.geometry = next[key];
    for (const geometry of Object.values(clothes)) geometry.dispose();
    clothes = next;
    state.outfit = id;
  }
  function setRide(id:Ride) {
    state.ride = id;
  }

  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d'), grad = ctx.createRadialGradient(32,32,1,32,32,32);
  grad.addColorStop(0,'#000a'); grad.addColorStop(1,'#0000');
  ctx.fillStyle = grad; ctx.fillRect(0,0,64,64);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(1.5,1.12).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas), transparent:true, depthWrite:false,
      polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
  scene.add(shadow);
  let zoom = 3.65, distance = zoom, facing, stride = 0, duck = 0, phase = 0;
  const up = new THREE.Vector3(0,1,0), normal = new THREE.Vector3();
  function show(v) {
    root.visible = shadow.visible = state.visible = v;
    if (!v) state.distance = 0;
  }
  show(false);
  function scroll(delta) {
    if (!delta) return;
    if (!state.third && delta > 0) { state.third = true; zoom = 1.6; }
    else if (state.third) {
      zoom = clamp(zoom + delta*.006, 1.2, 7);
      if (zoom <= 1.2) { state.third = false; zoom = 1.6; }
    }
  }
  // 将握把从车架坐标变换到俯身后的肩部，按两节等长手臂反求肘角。
  function ridePose(pedal:number) {
    const bike = state.ride === 'bike';
    const hip = bike ? 1.01 : .87, tilt = bike ? -.33 : -.13;
    body.position.y = hip;
    body.rotation.x = tilt;
    const y = (bike ? 1.125 : 1.06)-hip, zHandle = bike ? -.525 : -.50;
    const down = .47-y*Math.cos(tilt)-zHandle*Math.sin(tilt);
    const ahead = y*Math.sin(tilt)-zHandle*Math.cos(tilt);
    const elbow = Math.acos(clamp(Math.hypot(down,ahead)/.59,0,1));
    for (const {side,arm,forearm,thigh,calf,shoe} of limbs) {
      arm.rotation.set(Math.atan2(ahead,down)-elbow,0,0);
      forearm.rotation.x = 2*elbow;
      // 自行车的脚底跟随曲柄，电动车的脚底固定在踏板上。
      const drop = hip-.115-(bike ? .33-side*.155*Math.cos(pedal) : .19);
      const step = (bike ? .19+side*.155*Math.sin(pedal) : .31)-.05;
      const knee = Math.acos(clamp(Math.hypot(drop,step)/.85,0,1));
      thigh.position.set(side*.17,hip,0);
      thigh.rotation.x = Math.atan2(step,drop)+knee;
      calf.rotation.x = -2*knee;
      shoe.rotation.x = -thigh.rotation.x-calf.rotation.x;
    }
  }
  function update(camera: THREE.PerspectiveCamera | null, dt: number, time: number, x: number, z: number,
    yaw: number, pitch: number, dx: number, dz: number, jump: number, vy: number, crouch: boolean, dip: number, heading = yaw, pedal = 0) {
    if (!state.third) { show(false); facing = yaw; return; }
    const travel = Math.hypot(dx,dz);
    facing ??= yaw;
    const riding = state.ride !== 'walk';
    if (riding) facing = heading;
    else if (travel > 0) {
      const a = Math.atan2(-dx,-dz) - facing;
      facing += Math.atan2(Math.sin(a),Math.cos(a)) * (1 - Math.exp(-15*dt));
    }
    state.facing = facing;
    const speed = dt > 0 ? travel/dt : 0;
    stride = lerp(stride, Math.min(1,speed/2.4), 1-Math.exp(-16*dt));
    duck = lerp(duck, crouch ? 1 : 0, 1-Math.exp(-12*dt));
    phase += travel * 4.1;
    const ground = surfaceAt(x,z), target = ground + 1.1 + jump - .32*duck;
    if (camera) {
      const tilt = clamp(pitch-.145,-1.15,.23);
      const bx = Math.sin(yaw)*Math.cos(tilt), bz = Math.cos(yaw)*Math.cos(tilt);
      const wanted = zoom + (riding ? .85 : 0) + .5*clamp((speed-2.4)/2.6,0,1);
      distance = lerp(distance,wanted,1-Math.exp(-7*dt));
      // 镜头碰墙立即收近，障碍消失后再平滑回弹。保留第一人称机位作狭小空间回退。
      for (let d=.18; d<=distance+.18; d+=.16) {
        const cx=x+bx*d, cz=z+bz*d;
        if (blocked(cx,cz,.32) || target-Math.sin(tilt)*d < surfaceAt(cx,cz)+.36) {
          distance = Math.max(0,d-.35);
          break;
        }
      }
      if (distance < 1.05) { show(false); return; }
      state.distance = distance;
      camera.position.set(x+bx*distance,target-Math.sin(tilt)*distance,z+bz*distance);
      camera.rotation.set(tilt,yaw,0,'YXZ');
    }
    show(true);
    shadow.position.set(x,ground+.022,z);
    normal.set(surfaceAt(x-.22,z)-surfaceAt(x+.22,z),.44,surfaceAt(x,z-.22)-surfaceAt(x,z+.22));
    shadow.quaternion.setFromUnitVectors(up,normal.normalize());
    shadow.material.opacity = 1/(1+jump*2);
    if (riding) {
      placeOnWheels(root,surfaceAt,x,z,facing);
      ridePose(pedal);
      return;
    }
    root.position.set(x,ground+jump,z);
    root.rotation.set(0,facing,0);
    const sin = Math.sin(facing), cos = Math.cos(facing);
    const hip = .93-.30*duck-dip-.035*stride*Math.abs(Math.sin(phase));
    body.position.y = hip+.007*Math.sin(time*2.8);
    body.rotation.x = -.28*duck-.1*stride;
    for (const {side,arm,forearm,thigh,calf,shoe} of limbs) {
      const swing = side*Math.sin(phase)*stride;
      const step = jump > 0 ? side*.13 : .245*swing;
      const lift = jump > 0 ? .11+side*.055*Math.sign(vy) : Math.max(0,side*Math.cos(phase))*stride*.125;
      const foot = surfaceAt(x+side*.117*cos-step*sin,z-side*.117*sin-step*cos);
      // 两段等长腿按各自落脚点解膝角，鞋底保持水平。
      const drop = hip-.115-lift-(jump > 0 ? 0 : foot-ground);
      const bend = Math.acos(clamp(Math.hypot(drop,step)/.85,0,1));
      // 斜坡下侧超过腿长时略降髋关节，避免鞋底悬空。
      const reach = Math.sqrt(.85**2-step**2);
      thigh.position.set(side*.117,hip-Math.max(0,drop-reach),0);
      thigh.rotation.x = Math.atan2(step,drop)+bend;
      calf.rotation.x = -2*bend;
      shoe.rotation.x = -thigh.rotation.x-calf.rotation.x;
      arm.rotation.x = jump > 0 ? -.8 : -.57*swing;
      arm.rotation.z = side*(jump > 0 ? .72 : .09);
      forearm.rotation.x = .10+.25*stride;
    }
  }
  function remote(dt:number,time:number,p:THREE.Vector3,yaw:number,dx:number,dz:number,pedal=0) {
    if (Math.hypot(dx,dz) < 0.001) facing = yaw;
    update(null,dt,time,p.x,p.z,yaw,0,dx,dz,Math.max(0,p.y-surfaceAt(p.x,p.z)),0,false,0,yaw,pedal);
  }
  function dispose() {
    root.removeFromParent();
    shadow.removeFromParent();
    for (const geometry of Object.values(clothes)) geometry.dispose();
    material.dispose();
    shadow.material.map.dispose();
    shadow.material.dispose();
    shadow.geometry.dispose();
  }
  return {root, state, setOutfit, setRide, scroll, update, remote, dispose, hide:()=>show(false)};
}
