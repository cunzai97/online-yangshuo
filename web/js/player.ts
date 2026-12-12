import * as THREE from 'three';
import { clamp, lerp } from './util.ts';

export function makePlayer(scene: THREE.Scene, surfaceAt: (x: number, z: number) => number, blocked: import("./world.ts").Blocked, third: boolean, jacket = 0x249c98) {
  const group = parent => {
    const g = new THREE.Group();
    parent.add(g);
    return g;
  };
  const root = group(scene), body = group(root);
  const cube = new THREE.BoxGeometry(), ball = new THREE.SphereGeometry(.5, 12, 8);
  const materials = new Map();
  function part(parent, color, x, y, z, w, h, d, geo: THREE.BufferGeometry = cube) {
    if (!materials.has(color)) materials.set(color, new THREE.MeshStandardMaterial({
      color, roughness: .88, emissive: color, emissiveIntensity: .23,
    }));
    const m = new THREE.Mesh(geo, materials.get(color));
    m.position.set(x, y, z);
    m.scale.set(w, h, d);
    parent.add(m);
    return m;
  }
  const skin = 0xf6b27e, pants = 0x29334a, cap = 0xffb039;
  part(body, jacket, 0,.28,0, .46,.57,.29);
  part(body, pants, 0,.01,0, .4,.17,.26);
  part(body, skin, 0,.62,0, .16,.14,.16);
  part(body, skin, 0,.79,-.025, .38,.41,.37, ball);
  part(body, 0x342537, 0,.84,.042, .4,.38,.35, ball);
  part(body, cap, 0,.947,0, .425,.26,.42, ball);
  part(body, cap, 0,.905,-.172, .41,.038,.29);
  part(body, 0xba5426, 0,.30,.197, .37,.46,.18);
  part(body, 0xf18a37, 0,.43,.24, .38,.19,.14);
  part(body, cap, 0,.19,.295, .28,.15,.055);
  part(body, 0xffe4b3, 0,.4,.315, .09,.065,.012);
  part(body, 0x342537, 0,.93,.203, .09,.024,.019);
  part(body, 0xe4d7a9, 0,.563,.207, .29,.084,.09, ball);
  const limbs = [-1,1].map(side => {
    part(body, 0x653a2c, side*.143,.466,.305, .027,.17,.02);
    part(body, 0xffdf91, side*.143,.435,.318, .042,.038,.014);
    part(body, 0x252333, side*.073,.795,-.191, .029,.041,.018);
    part(body, 0x653a2c, side*.16,.36,-.151, .049,.41,.022);
    const arm = group(body);
    arm.position.set(side*.30,.47,0);
    part(arm, jacket, 0,-.128,0, .145,.32,.19);
    part(arm, skin, 0,-.39,-.025, .112,.26,.127);
    part(arm, skin, 0,-.53,-.043, .13,.16,.14, ball);
    const thigh = group(root), calf = group(thigh), shoe = group(calf);
    calf.position.y = shoe.position.y = -.425;
    part(thigh, pants, 0,-.212,0, .175,.45,.19);
    part(calf, 0x33465a, 0,-.207,0, .15,.44,.16);
    part(shoe, 0x9f472a, 0,-.03,-.05, .17,.117,.295);
    part(shoe, 0xffead4, 0,-.095,-.05, .18,.04,.31);
    return {side,arm,thigh,calf,shoe};
  });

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
  const state = { third, visible:false, distance:0, facing:0 };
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
  function update(camera: THREE.PerspectiveCamera | null, dt: number, time: number, x: number, z: number,
    yaw: number, pitch: number, dx: number, dz: number, jump: number, vy: number, crouch: boolean, dip: number) {
    if (!state.third) { show(false); facing = yaw; return; }
    const travel = Math.hypot(dx,dz);
    facing ??= yaw;
    if (travel > 0) {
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
      const wanted = zoom + .5*clamp((speed-2.4)/2.6,0,1);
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
    root.position.set(x,ground+jump,z);
    root.rotation.y = facing;
    const hip = .93-.30*duck-dip-.035*stride*Math.abs(Math.sin(phase));
    body.position.y = hip+.007*Math.sin(time*2.8);
    body.rotation.x = -.28*duck-.1*stride;
    const sin = Math.sin(facing), cos = Math.cos(facing);
    for (const {side,arm,thigh,calf,shoe} of limbs) {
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
    }
    shadow.position.set(x,ground+.022,z);
    normal.set(surfaceAt(x-.22,z)-surfaceAt(x+.22,z),.44,surfaceAt(x,z-.22)-surfaceAt(x,z+.22));
    shadow.quaternion.setFromUnitVectors(up,normal.normalize());
    shadow.material.opacity = 1/(1+jump*2);
  }
  function remote(dt:number,time:number,p:THREE.Vector3,yaw:number,dx:number,dz:number) {
    if (Math.hypot(dx,dz) < 0.001) facing = yaw;
    update(null,dt,time,p.x,p.z,yaw,0,dx,dz,Math.max(0,p.y-surfaceAt(p.x,p.z)),0,false,0);
  }
  function dispose() {
    root.removeFromParent();
    shadow.removeFromParent();
    cube.dispose();
    ball.dispose();
    for (const mat of materials.values()) mat.dispose();
    shadow.material.map.dispose();
    shadow.material.dispose();
    shadow.geometry.dispose();
  }
  return {state, scroll, update, remote, dispose, hide:()=>show(false)};
}
