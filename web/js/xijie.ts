import * as THREE from 'three';
import { hash, makeCanvas, rng } from './util.ts';
import { timberFinish, timberGeometry } from './finishes.ts';

// 以 5m 店面为母版。局部 +Z 朝街，X 轴按开间缩放；桌椅等保持实际尺寸。
function model(draw) {
  const parts = [];
  const put = (geo, color, x, y, z, pitch = 0, roll = 0) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch, 0, roll));
    parts.push({ geo, m: m.setPosition(x, y, z), c: new THREE.Color(color).toArray() });
  };
  const box = (color, x, y, z, w, h, d, pitch, roll) =>
    put(new THREE.BoxGeometry(w, h, d), color, x, y, z, pitch, roll);
  draw(box, put);
  return timberGeometry(parts);
}

const wood = 0x874729, dark = 0x4f2b20, honey = 0xbb7950, brass = 0xe6aa50;
function gallery(style) {
  return model((box, put) => {
    const beam = [wood, 0x963c27, 0x734734][style];
    const deck = style !== 2;
    // 石柱础、抱柱、门楣和铜包角。
    for (const s of [-1, 1]) {
      const x = 2.39 * s;
      box(0x686659, x, 0.05, 0.12, 0.25, 0.75, 0.27);
      box(beam, x, 1.91, 0.11, 0.18, 3, 0.21);
      box(dark, x, 2.37, 0.19, 0.29, 0.1, 0.24);
      box(brass, x, 0.48, 0.12, 0.2, 0.05, 0.24);
      box(beam, s * 0.9375, 1.12, 0.046, 0.07, 2.24, 0.09);
      box(brass, s * 0.08, 1.01, 0.088, 0.035, 0.33, 0.07);
      box(beam, x, 3.09, 0.44, 0.13, 0.11, 1.05, -0.57);
      box(honey, x, 2.79, .23, .185, .09, .29);
      box(dark, x, 3.31, .31, .26, .13, .63);
      box(brass, x, 3.31, .63, .085, .085, .025, 0, Math.PI/4);
      // 靛染布帘只遮两侧橱窗，不越过中央门洞和上方店招。
      if (style===2) {
        box(wood,s*1.67,2.535,.27,1.48,.055,.06);
        for (let k=-1;k<=1;k++) {
          const u=s*1.67+k*.432;
          box(0x2b6570,u,2.33,.28,.419,.411,.025);
          box(0xf9dfaa,u,2.17,.296,.42,.023,.01);
          box(0xf3dca3,u,2.35,.297,.115,.115,.012,0,Math.PI/4);
          box(0x346a70,u,2.35,.305,.062,.062,.009,0,Math.PI/4);
        }
      }
    }
    box(dark, 0, 2.4, 0.1, 5, 0.12, 0.24);
    box(beam, 0, 2.17, 0.065, 1.96, 0.065, 0.13);
    box(beam, 0, 3.37, 0.1, 5, 0.1, 0.25);
    box(0x77746a, 0, 0.03, 0.14, 4.82, 0.16, 0.32);
    // 小青瓦出挑，半圆筒瓦带封口，露出椽头。
    function eave(y, reach) {
      box(dark, 0, y - 0.11, reach - 0.16, 5, 0.18, 0.22);
      box(0x384149, 0, y + 0.14, reach / 2, 5.04, 0.095, reach + 0.12, 0.28 / reach);
      for (let i = 0; i < 23; i++) {
        const x = (i - 11) * 0.218;
        const tile = [0x536572,0x5e717a,0x697b82,0x495c68,0x526775][i%5];
        put(new THREE.CylinderGeometry(0.069, 0.065, reach + 0.16, 7),
          tile, x, y + 0.196, reach * 0.5, Math.PI / 2 + 0.28 / reach);
        if (i % 2 === 0) box(honey, x, y - 0.105, reach - 0.07, 0.09, 0.09, 0.27);
      }
    }
    if (!deck) eave(3.48, 1.04);
    else {
      box(beam, 0, 3.56, 0.54, 5, 0.18, 1.11);
      box(honey, 0, 3.52, 1.1, 5.02, 0.05, 0.07);
      for (const x of [-2.35, 2.35]) box(beam, x, 5, 0.95, 0.14, 2.9, 0.15);
      for (const y of [3.77, 4.48]) box(beam, 0, y, 1, 4.9, 0.11, 0.12);
      box(honey, 0, 4.55, 1, 4.95, 0.045, 0.155);
      for (let j = -4; j <= 4; j++) {
        const x = j * 0.51;
        box(beam, x, 4.13, 1, 0.05, 0.64, 0.07);
        if (style === 0) {
          for (const dir of [-1, 1]) box(wood, x + 0.25, 4.13, 1, 0.044, 0.78, 0.05, 0, dir * 0.64);
        } else box(beam, x + 0.25, 4.13, 1, 0.05, 0.64, 0.06);
      }
    }
    eave(6.31, deck ? 1.39 : 0.92);
    box(dark, 0, 6, 0.84, 0.07, 0.09, 1.8);
    for (const x of [-2.08, 2.08]) box(brass, x, 3.17, 0.85, 0.025, 0.67, 0.025);
  });
}

function planter(raised) {
  return model((box, put) => {
    const rand = rng(raised ? 82 : 318);
    if (raised) box(0x935031, 0, 0, 0, 1.48, 0.22, 0.28);
    else {
      put(new THREE.CylinderGeometry(0.29, 0.19, 0.52, 10), 0x8c5136, 0, 0.19, 0);
      put(new THREE.CylinderGeometry(0.32, 0.32, 0.09, 10), 0xcb885a, 0, 0.45, 0);
    }
    for (let j = 0; j < 26; j++) {
      const x = raised ? rand() * 1.5 - 0.75 : (rand() - 0.5) * 0.51;
      const y = raised ? 0.17 - rand() * rand() * 0.47 : 0.57 + rand() * 0.52;
      const z = raised ? 0.12 + rand() * 0.14 : (rand() - 0.5) * 0.32;
      const green = [0x295937, 0x568c49, 0x93bc58, 0x366445][j % 4];
      put(new THREE.IcosahedronGeometry(0.15).scale(1, raised ? 0.64 : 1.9, 0.78), green, x, y, z, 0, (rand() - 0.5) * 2.2);
      if (raised && j % 2) put(new THREE.OctahedronGeometry(0.108), j % 3 ? 0xf04468 : 0xffb094, x, y + 0.08, z + 0.078);
      if (!raised && j%3===0) put(new THREE.OctahedronGeometry(.079), j%2?0xffb541:0xff754a, x,y+.24,z+.04);
    }
    if (raised) {
      for (let i=0;i<3;i++) {
        const u=-.56+i*.49;
        for (let j=0;j<3+i;j++) {
          put(new THREE.OctahedronGeometry(.14).scale(1,1.3,.7), j%2?0x387053:0x6fa84c, u+.07*(j%2),-.11-j*.14,.24,0,i-.6);
          if (j%2) put(new THREE.OctahedronGeometry(.081),0xf4507e,u+.11,-.1-j*.14,.32);
        }
      }
    }
  });
}

function teaSet(parasol) {
  return model((box, put) => {
    for (const x of [-0.53, 0.53]) {
      box(honey, x, 0.42, 0, 0.34, 0.07, 0.36);
      for (const z of [-0.13, 0.13]) box(wood, x, 0.18, z, 0.24, 0.45, 0.055);
    }
    put(new THREE.CylinderGeometry(0.37, 0.37, 0.08, 12), honey, 0, 0.74, 0);
    box(dark, 0, 0.32, 0, 0.115, 0.8, 0.115);
    for (const x of [-0.17, 0.17]) put(new THREE.CylinderGeometry(0.05, 0.04, 0.1, 8), 0xeee2bb, x, 0.83, 0);
    if (!parasol) return;
    box(wood, 0, 1.73, 0, 0.047, 2, 0.047);
    for (let i = 0; i < 8; i++) {
      const panel = new THREE.CylinderGeometry(0.045, 0.97, 0.38, 1, 1, true, i * Math.PI / 4, Math.PI / 4);
      put(panel, i % 2 ? 0x1d7978 : 0x56a39a, 0, 2.32, 0);
    }
  });
}

// 橱窗暖光和接触阴影沿路面坡度铺开。
function groundPatch(roads, x, z, yaw, width, depth) {
  const slopeX = (roads.surfaceAt(x + 0.4, z) - roads.surfaceAt(x - 0.4, z)) / 0.8;
  const slopeZ = (roads.surfaceAt(x, z + 0.4) - roads.surfaceAt(x, z - 0.4)) / 0.8;
  const patch = new THREE.Matrix4().makeRotationY(yaw).scale(new THREE.Vector3(width, 1, depth));
  const a = patch.elements;
  a[1] = a[0] * slopeX + a[2] * slopeZ;
  a[9] = a[8] * slopeX + a[10] * slopeZ;
  return patch.setPosition(x, roads.surfaceAt(x, z) + 0.025, z);
}

export function buildXijie(fronts: import("./world.ts").Front[], roads: ReturnType<typeof import("./roads.ts").buildRoads>, poleSpots: number[][], blocked: import("./world.ts").Blocked) {
  const obstacles: import("./world.ts").Footprint[] = [], meshes: THREE.InstancedMesh[] = [], shadows: THREE.Matrix4[] = [], pools: THREE.Matrix4[] = [];
  // 灯杆底部半径 12 cm，人物、车轮和跟随镜头共用这份轮廓。
  for (const [x,,z] of poleSpots) {
    obstacles.push({p:[[x-.12,z-.12],[x+.12,z-.12],[x+.12,z+.12],[x-.12,z+.12]]});
  }
  const groups = Array.from({ length: 7 }, () => []);
  for (const { cx, cz, nx, nz, bw, y0, seed, variant, clearance } of fronts) {
    const yaw = Math.atan2(nx, nz);
    const at = (x: number, z: number): [number, number] => [cx + nz * x + nx * z, cz - nx * x + nz * z];
    const place = (id, x, y, z, scale = 1) => {
      const [wx, wz] = at(x, z);
      groups[id].push(new THREE.Matrix4().makeRotationY(yaw)
        .scale(new THREE.Vector3(scale, 1, 1)).setPosition(wx, y, wz));
    };
    const style = Math.floor(hash(seed + 11) * 3);
    place(style, 0, y0, 0, bw / 5);
    pools.push(groundPatch(roads, cx + nx * 0.38, cz + nz * 0.38, yaw, bw * 1.45, 5.2));
    const side = hash(seed + 3) > 0.5 ? 1 : -1;
    if (style !== 2) place(3, side * bw * 0.235, y0 + 4.35, 1.14);
    // 只占用橱窗前空间，给中门、灯杆、步行带留空。
    if (clearance < 4.8 || bw < 4) continue;
    for (const s of [-side, side]) {
      const tea = s === side && [0, 1, 2, 4, 6].includes(variant) && bw >= 4.45;
      if (!tea && hash(seed + s * 17) < 0.4) continue;
      const offset = s * bw * 0.34, depth = tea ? 1.03 : 0.59;
      const [x, z] = at(offset, depth);
      const w = tea ? 0.73 : 0.32, d = tea ? 0.4 : 0.32;
      if (blocked(x, z, d) || poleSpots.some(([px, , pz]) => (px - x) ** 2 + (pz - z) ** 2 < (w + 0.24) ** 2)) continue;
      const y = roads.surfaceAt(x, z);
      const p = [[-w, -d], [w, -d], [w, d], [-w, d]].map(([a, b]) => at(offset + a, depth + b));
      if (p.some(([px, pz]) => blocked(px, pz) || Math.abs(roads.surfaceAt(px, pz) - y) > 0.135)) continue;
      place(tea ? (variant === 4 || variant === 1 ? 6 : 5) : 4, offset, y, depth);
      obstacles.push({ p });
      shadows.push(groundPatch(roads, x, z, yaw, w * 3.25, d * 3.3));
    }
  }
  const shapes = [gallery(0), gallery(1), gallery(2), planter(true), planter(false), teaSet(false), teaSet(true)];
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, ...timberFinish(), side: THREE.DoubleSide });
  groups.forEach((list, id) => {
    if (!list.length) return;
    const mesh = new THREE.InstancedMesh(shapes[id], mat, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    meshes.push(mesh);
  });
  function patches(list, color, blending) {
    const [canvas, ctx] = makeCanvas(64, 64);
    const fade = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, '#fff');
    fade.addColorStop(1, '#ffffff00');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 64, 64);
    const shade = new THREE.MeshBasicMaterial({ color, blending, map: new THREE.CanvasTexture(canvas),
      transparent: true, opacity: 0.68, depthWrite: false });
    const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry().rotateX(-Math.PI / 2), shade, list.length);
    list.forEach((m, i) => mesh.setMatrixAt(i, m));
    meshes.push(mesh);
    return shade;
  }
  patches(shadows, 0x140a06, THREE.NormalBlending);
  const glow = patches(pools, 0xffaa60, THREE.AdditiveBlending);
  return { meshes, obstacles, glow };
}
