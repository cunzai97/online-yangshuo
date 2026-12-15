import * as THREE from 'three';
import { hash, lerp, clamp, mergeGeos } from './util.ts';
import { findSpawn, makeCollision, type VehicleSite, type World } from './world.ts';
import { createPedestrians } from './pedestrians.ts';
import { hitsPerson } from './physics.ts';
import { distanceSq, type Vehicle } from './vehicles.ts';

const TOWN_X = [3200, 6800], TOWN_Z = [-5200, -1200];
const inTown = (x, z) => x >= TOWN_X[0] && x <= TOWN_X[1] && z >= TOWN_Z[0] && z <= TOWN_Z[1];

// 离线生成同一份初始车位给浏览器和房间服务。编号只由道路快照及点位顺序决定。
export function vehicleSites(osm: World, roads: ReturnType<typeof import('./roads.ts').prepareRoads>) {
  const sites: VehicleSite[] = [];
  const { blocked } = makeCollision(osm.buildings);
  const spawn = findSpawn(osm, blocked);
  function clear(x: number, z: number, yaw: number, margin: number) {
    if (sites.some(v => (v.x-x)**2 + (v.z-z)**2 < 2.25**2)) return false;
    const y = roads.surfaceAt(x,z);
    for (const d of [-.5, 0, .7]) {
      const a = x - Math.sin(yaw)*d, b = z - Math.cos(yaw)*d;
      if (blocked(a,b,margin) || Math.abs(roads.surfaceAt(a,b)-y) > .25) return false;
    }
    return true;
  }
  function add(kind: VehicleSite['kind'], x: number, z: number, yaw: number) {
    sites.push({ id:sites.length, kind, x:+x.toFixed(3), z:+z.toFixed(3), yaw:+yaw.toFixed(5) });
  }
  function pair(x: number, z: number, yaw: number, side: number) {
    const sin = Math.sin(yaw), cos = Math.cos(yaw);
    // 微向街心偏转，让第一辆起步时能绕开前面停着的第二辆。
    const angle = yaw + Math.sign(side)*.35;
    const ax = x + side*cos, az = z - side*sin;
    const bx = ax - 2.8*sin, bz = az - 2.8*cos;
    // 步行街两侧店面还要摆放桌椅，预留 1.5 米外摆空间。
    if (!clear(ax,az,angle,2) || !clear(bx,bz,angle,2)) return;
    add('bike',ax,az,angle);
    add('scooter',bx,bz,angle);
  }
  pair(spawn.x - 4*Math.sin(spawn.yaw), spawn.z - 4*Math.cos(spawn.yaw), spawn.yaw, 1.7);
  for (const line of osm.ped) {
    let next = 35;
    for (let i=1; i<line.length; i++) {
      const [x,,z] = line[i-1], dx = line[i][0]-x, dz = line[i][2]-z;
      const len = Math.hypot(dx,dz);
      for (; next <= len; next += 65) {
        if (next < 3 || next+4 > len) continue;
        const a = x + dx*next/len, b = z + dz*next/len;
        if (Math.hypot(a-spawn.x,b-spawn.z)>20) pair(a,b,Math.atan2(-dx,-dz),-1.95);
      }
      next -= len;
    }
  }
  // 普通街道沿用原来的路边车辆分布，朝向改为沿路，车头沿模型局部 -Z。
  for (const s of roads.segs) {
    if (s.ped || s.minor || s.tier > 3 || !inTown((s.x0+s.x1)/2,(s.z0+s.z1)/2)) continue;
    const k = Math.floor(s.d0 / 7);
    if (hash(s.ri * 5.1 + k * 2.3) > .42) continue;
    const t = (k * 7 + 2 - s.d0) / (s.d1 - s.d0 || 1);
    if (t < 0 || t > 1) continue;
    const side = hash(s.ri * 3.3 + k) > .5 ? 1 : -1;
    const offset = side*(s.hw + .85);
    const x = lerp(s.x0,s.x1,t) + lerp(s.oxA,s.oxB,t)*offset;
    const z = lerp(s.z0,s.z1,t) + lerp(s.ozA,s.ozB,t)*offset;
    const yaw = Math.atan2(-side*(s.x1-s.x0),-side*(s.z1-s.z0));
    if (Math.hypot(x-spawn.x,z-spawn.z)<12 || roads.onAsphalt(x,z,s) || !clear(x,z,yaw,.5)) continue;
    add(hash(s.ri + k*1.7) < .5 ? 'bike' : 'scooter',x,z,yaw);
  }
  return sites;
}

// 折线按固定步长重采样, 同时算出切向/法向, 方便按距离取值
function resample(raw, step) {
  const pts = [];
  for (let i = 0; i < raw.length - 1; i++) {
    const x0 = raw[i][0], z0 = raw[i][2], x1 = raw[i + 1][0], z1 = raw[i + 1][2];
    const n = Math.max(1, Math.ceil(Math.hypot(x1 - x0, z1 - z0) / step));
    for (let k = 0; k < n; k++) pts.push([x0 + (x1 - x0) * k / n, z0 + (z1 - z0) * k / n]);
  }
  pts.push([raw[raw.length - 1][0], raw[raw.length - 1][2]]);
  const out = [];
  let dist = 0;
  for (let i = 0; i < pts.length; i++) {
    const [x, z] = pts[i];
    if (i > 0) dist += Math.hypot(x - pts[i - 1][0], z - pts[i - 1][1]);
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let tx = b[0] - a[0], tz = b[1] - a[1];
    const l = Math.hypot(tx, tz) || 1; tx /= l; tz /= l;
    out.push({ x, z, d: dist, tx, tz, nx: -tz, nz: tx });
  }
  return { nodes: out, len: dist, step };
}
// 按距离取点(线性插值), 超出两端就夹住
function at(line, s) {
  const { nodes, step } = line;
  const f = clamp(s / step, 0, nodes.length - 1);
  const i = Math.min(nodes.length - 2, Math.floor(f)), t = f - i;
  const a = nodes[i], b = nodes[i + 1];
  return {
    x: lerp(a.x, b.x, t), z: lerp(a.z, b.z, t),
    tx: lerp(a.tx, b.tx, t), tz: lerp(a.tz, b.tz, t),
    nx: lerp(a.nx, b.nx, t), nz: lerp(a.nz, b.nz, t),
  };
}

export function buildStreet(osm: import("./world.ts").World, ground: import("./world.ts").Ground, roads: ReturnType<typeof import("./roads.ts").buildRoads>, blocked: import("./world.ts").Blocked) {
  const { groundY } = ground;
  const { surfaceAt, onAsphalt } = roads;
  const meshes = [];
  const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3();
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);

  // ---------------- 步行街灯笼串 ----------------
  const pedLines = (osm.ped || []).filter((l) => l && l.length >= 2).map((l) => resample(l, 2));
  const lanterns = [], wireV = [], poleSpots = [], poolSpots = [];
  // 路口有交叉的灯串，不能把立杆插在另一条街的通行带或车位里。
  const paving = roads.segs.filter(s=>s.ped);
  const inWay = ([x,z]) => paving.some(s => {
    const dx = x-s.x0, dz = z-s.z0;
    const dot = dx*(s.x1-s.x0)+dz*(s.z1-s.z0);
    return dot>=0 && dot<=s.len2 && Math.abs(dx*s.nx+dz*s.nz)<1.65;
  }) || osm.vehicles.some(v=>(x-v.x)**2+(z-v.z)**2 < 1.1**2);
  for (const line of pedLines) {
    for (let s = 8; s < line.len - 6; s += 12) {
      const p = at(line, s);
      // 两侧落点往里收, 直到不撞墙(西街不少真实楼贴着路沿)
      let half = 4.3;
      for (; half >= 1.8; half -= 0.35) {
        if (!(blocked && (blocked(p.x + p.nx * half, p.z + p.nz * half, 0.3)
          || blocked(p.x - p.nx * half, p.z - p.nz * half, 0.3)))) break;
      }
      if (half < 1.8) continue;
      const top = 4.7, sag = 0.55;
      const ends = [];
      for (const sg of [1, -1]) ends.push([p.x + p.nx * half * sg, p.z + p.nz * half * sg]);
      if (ends.some(inWay)) continue;
      const y0 = surfaceAt(ends[0][0], ends[0][1]);
      const y1 = surfaceAt(ends[1][0], ends[1][1]);
      poleSpots.push([ends[0][0], y0, ends[0][1]], [ends[1][0], y1, ends[1][1]]);
      const mx2 = (ends[0][0] + ends[1][0]) / 2, mz2 = (ends[0][1] + ends[1][1]) / 2;
      poolSpots.push([mx2, surfaceAt(mx2, mz2) + 0.05, mz2]);
      const NSEG = 10;
      let prev = null;
      for (let k = 0; k <= NSEG; k++) {
        const t = k / NSEG;
        const x = lerp(ends[0][0], ends[1][0], t), z = lerp(ends[0][1], ends[1][1], t);
        const y = lerp(y0, y1, t) + top - sag * 4 * t * (1 - t);
        if (prev) wireV.push(prev[0], prev[1], prev[2], x, y, z);
        prev = [x, y, z];
        if (k > 0 && k < NSEG && k % 2 === 1) lanterns.push([x, y - 0.34, z]);
      }
    }
  }
  const poleGeo = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.09, 0.12, 4.9, 8), m: T(0, 2.45, 0), c: [0.20, 0.15, 0.11] },
    { geo: new THREE.BoxGeometry(0.34, 0.14, 0.34), m: T(0, 4.85, 0), c: [0.16, 0.12, 0.09] },
  ]);
  const poleMesh = new THREE.InstancedMesh(poleGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), Math.max(1, poleSpots.length));
  poleSpots.forEach(([x, y, z], i) => {
    mtx.compose(pos.set(x, y - 0.1, z), q.identity(), scl.set(1, 1, 1));
    poleMesh.setMatrixAt(i, mtx);
  });
  poleMesh.count = poleSpots.length;
  poleMesh.instanceMatrix.needsUpdate = true;
  if (poleSpots.length) meshes.push(poleMesh);

  const silk = new THREE.SphereGeometry(.27,24,10).scale(1,.84,1);
  const lanGeo = mergeGeos([
    { geo: silk, c: [0.86, 0.10, 0.08] },
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.07, 10), m: T(0, 0.24, 0), c: [0.85, 0.65, 0.2] },
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.07, 10), m: T(0, -0.24, 0), c: [0.85, 0.65, 0.2] },
    { geo: new THREE.CylinderGeometry(.012,.012,.08,4), m:T(0,.30,0), c:[.1,.1,.1] },
    { geo: new THREE.CylinderGeometry(.013,.053,.18,8), m:T(0,-.36,0), c:[.67,.031,.013] },
    { geo: new THREE.CylinderGeometry(.034,.034,.034,8), m:T(0,-.315,0), c:[1,.52,.089] },
  ]);
  // 织骨沿经线压暗，灯芯的日夜发光仍由远近景共用。
  for(let i=0;i<silk.attributes.position.count;i++) {
    if(Math.round(silk.attributes.uv.getX(i)*24)%2===0) lanGeo.attributes.color.setXYZ(i,.52,.042,.021);
  }
  const lanMat = new THREE.MeshStandardMaterial({
    vertexColors: true, roughness: 0.55, emissive: new THREE.Color(1, 0.1, 0.05), emissiveIntensity: 0,
  });
  const lanMesh = new THREE.InstancedMesh(lanGeo, lanMat, Math.max(1, lanterns.length));
  lanterns.forEach(([x, y, z], i) => {
    e.set(0, hash(i * 2.7) * 6.28, 0);
    q.setFromEuler(e);
    mtx.compose(pos.set(x, y, z), q, scl.set(1, 1, 1));
    lanMesh.setMatrixAt(i, mtx);
  });
  lanMesh.count = lanterns.length;
  lanMesh.instanceMatrix.needsUpdate = true;
  if (lanterns.length) meshes.push(lanMesh);
  // 裁剪器换入新的一批近景时重取静止姿态。绕悬点摆动，避免反复累乘让挂绳漂移。
  const rest = lanMesh.instanceMatrix.clone();
  const swing = new THREE.Matrix4();
  let elapsed=0, version=-1;
  function sway(dt:number) {
    elapsed+=dt;
    if (!dt || !lanMesh.count) return;
    const matrix=lanMesh.instanceMatrix;
    if (version!==matrix.version) rest.array.set(matrix.array.subarray(0,lanMesh.count*16));
    for (let i=0;i<lanMesh.count;i++) {
      mtx.fromArray(rest.array,i*16);
      const {x,z}=pos.setFromMatrixPosition(mtx);
      const angle=.092*Math.sin(elapsed*2.68+x*.39+z*.61)+.041*Math.sin(elapsed*1.17+z*.23);
      swing.makeRotationZ(angle).setPosition(.34*Math.sin(angle),.34*(1-Math.cos(angle)),0);
      lanMesh.setMatrixAt(i,mtx.multiply(swing));
    }
    matrix.needsUpdate=true;
    version=matrix.version;
  }

  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wireV, 3));
  const wireMesh = new THREE.LineSegments(wireGeo, new THREE.LineBasicMaterial({ color: 0x141414 }));
  if (wireV.length) meshes.push(wireMesh);

  // 灯笼把石板路映红: 每串灯下一块加色光斑
  const poolMat = new THREE.MeshBasicMaterial({
    map: (() => {
      const cv = document.createElement('canvas'); cv.width = cv.height = 128;
      const c = cv.getContext('2d');
      const g = c.createRadialGradient(64, 64, 4, 64, 64, 64);
      g.addColorStop(0, 'rgba(255,90,50,0.9)'); g.addColorStop(0.5, 'rgba(230,60,40,0.35)'); g.addColorStop(1, 'rgba(200,40,30,0)');
      c.fillStyle = g; c.fillRect(0, 0, 128, 128);
      const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; return t;
    })(),
    transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  const poolMesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), poolMat, Math.max(1, poolSpots.length));
  poolSpots.forEach(([x, y, z], i) => {
    mtx.compose(pos.set(x, y, z), q.identity(), scl.set(11, 1, 11));
    poolMesh.setMatrixAt(i, mtx);
  });
  poolMesh.count = poolSpots.length;
  poolMesh.instanceMatrix.needsUpdate = true;
  if (poolSpots.length) meshes.push(poolMesh);

  // 光晕与可见灯笼共用实例矩阵。用最近两串的暖光照亮行人、青石和店铺，远处保留地面光斑。
  const halo = new THREE.InstancedMesh(new THREE.PlaneGeometry(1.82,1.82),
    new THREE.ShaderMaterial({
      transparent:true,depthWrite:false,blending:THREE.AdditiveBlending,
      vertexShader:`
        varying vec2 offset;
        void main(){
          offset=uv-.5;
          vec4 center=modelViewMatrix*instanceMatrix[3];
          center.xy+=position.xy;
          gl_Position=projectionMatrix*center;
        }`,
      fragmentShader:`
        varying vec2 offset;
        void main(){
          float r=dot(offset,offset);
          gl_FragColor=vec4(1.,.36,.075,.37*exp(-21.*r));
        }`,
    }),lanMesh.count);
  halo.instanceMatrix=lanMesh.instanceMatrix;
  halo.frustumCulled=false;
  const lights=[new THREE.PointLight(0xffa34f,0,10,1.8),new THREE.PointLight(0xffac5d,0,10,1.8)];
  meshes.push(halo,...lights);
  function illuminate(x:number,z:number,mode:string,indoors:boolean) {
    halo.count=lanMesh.count;
    halo.visible=mode!=='day' && halo.count>0;
    const lit=mode!=='day' && !indoors;
    for(const light of lights) light.visible=lit;
    if(!lit) return;
    let first=Infinity, second=Infinity;
    for (const [cx,y,cz] of poolSpots) {
      const d=(x-cx)**2+(z-cz)**2;
      if(d>=second) continue;
      if(d<first) {
        second=first; first=d;
        lights[1].position.copy(lights[0].position);
        lights[0].position.set(cx,y+3.52,cz);
      } else {
        second=d;
        lights[1].position.set(cx,y+3.52,cz);
      }
    }
    lights.forEach((light,i)=>{
      const distance=Math.sqrt(i?second:first);
      light.intensity=(mode==='night'?12:6)*(1-THREE.MathUtils.smoothstep(distance,6,12));
    });
  }

  // ---------------- 行人 ----------------
  const NPC_N = 78;
  const SHIRTS = [0xb8493a, 0x3f6fa8, 0xd8d2c4, 0x4d7f58, 0x8a5a9a, 0xd9a441, 0x2f3b4a, 0xc96f8a, 0x6d8a9c, 0xe8e2d6];
  const npcs = [];
  const total = pedLines.reduce((a, l) => a + l.len, 0) || 1;
  for (let i = 0; i < NPC_N && pedLines.length; i++) {
    // 按长度加权挑一条街
    let r = hash(i * 9.7 + 1) * total, li = 0;
    while (li < pedLines.length - 1 && r > pedLines[li].len) { r -= pedLines[li].len; li++; }
    const line = pedLines[li];
    npcs.push({
      line, s: r, dir: hash(i * 3.1) > 0.5 ? 1 : -1,
      speed: 1.05 + hash(i * 5.3) * 0.55,
      off: (hash(i * 7.9) - 0.5) * 6.4,
      phase: hash(i * 11.3) * 6.28,
      scale: 0.92 + hash(i * 13.7) * 0.16,
      style: Math.floor(hash(i*13.25+8)*4),
      shirt: SHIRTS[Math.floor(hash(i * 17.1) * SHIRTS.length)],
      pants: [0x2b3440, 0x3a3a3a, 0x4a3f33, 0x24303f][Math.floor(hash(i * 19.3) * 4)],
      skin: [0xffc99b, 0xe5ac83, 0xffdbb9][Math.floor(hash(i * 23.9) * 3)],
    });
  }
  const N = npcs.length;
  const nearWalker = (x:number,z:number) => npcs.some(p=>(p.x-x)**2+(p.z-z)**2<1.8**2);
  const people = createPedestrians(N,surfaceAt);
  if (N) meshes.push(...people.meshes);
  const stats = { lanterns: lanterns.length, npcs: N, visible:0, contacts:0, poles:0, bikes:osm.vehicles.length };
  function hitsWalker(x:number,z:number,tx:number,tz:number) {
    for (const p of npcs) {
      if (Math.abs(p.x-x)>2 || Math.abs(p.z-z)>2) continue;
      if (hitsPerson(x,z,tx,tz,p.x,p.z,.38+.32*p.scale)) {
        stats.contacts++;
        return true;
      }
    }
    return false;
  }
  const bounds = new THREE.Sphere(new THREE.Vector3(),1.1);
  const update = (dt:number, rider:Vehicle|null, camera?:THREE.Vector3, frustum?:THREE.Frustum) => {
    sway(dt);
    people.begin();
    let visible = 0;
    for (const p of npcs) {
      const last = p.s;
      p.s += p.dir * p.speed * dt;
      if (p.s > p.line.len - 1.5) { p.s = p.line.len - 1.5; p.dir = -1; }
      if (p.s < 1.5) { p.s = 1.5; p.dir = 1; }
      const a = at(p.line, p.s);
      let x = a.x + a.nx * p.off, z = a.z + a.nz * p.off;
      // 车停下后，迎面走来的行人也不能继续穿过车身。优先侧让，无路时折返。
      if (rider && Math.abs(x-rider.x)<2 && Math.abs(z-rider.z)<2 && distanceSq(rider,x,z)<.9**2) {
        const side = (x-rider.x)*a.nx+(z-rider.z)*a.nz;
        const shift = (side<0 ? -1 : 1)*dt*1.7;
        const sx = p.x+a.nx*shift, sz = p.z+a.nz*shift;
        if (Math.abs(p.off+shift)<3.3 && !blocked(sx,sz,.33) && distanceSq(rider,sx,sz)>distanceSq(rider,p.x,p.z)) {
          p.s=last; p.off+=shift; x=sx; z=sz;
        } else if (distanceSq(rider,x,z)<distanceSq(rider,p.x,p.z)) {
          p.s=last; p.dir*=-1; x=p.x; z=p.z;
        }
      }
      if (dt>0) p.phase += Math.hypot(x-p.x,z-p.z) / (.18 * p.scale);
      p.x=x; p.z=z;
      // 碰撞始终跟随真实坐标，只为近处、镜头内的行人提交肢体矩阵。
      if (camera && (x-camera.x)**2+(z-camera.z)**2>140**2) continue;
      const y = surfaceAt(x, z);
      bounds.center.set(x,y+.86,z);
      if (frustum && !frustum.intersectsSphere(bounds)) continue;
      visible++;
      // 和主角一样沿 -Z 走，角差折返避免跨越 ±π 时原地转一圈。
      const yaw = Math.atan2(-a.tx*p.dir,-a.tz*p.dir);
      p.yaw ??= yaw;
      const turn = yaw-p.yaw;
      p.yaw += Math.atan2(Math.sin(turn),Math.cos(turn)) * (1-Math.exp(-9*dt));
      people.draw(p,y);
    }
    stats.visible = visible;
    people.finish();
  };
  update(0,null);

  // ---------------- 城外电线杆 + 下垂电线 ----------------
  const poles = [], wireV2 = [];
  const seen = new Set();
  for (const s of roads.segs) {
    if (s.ped || s.minor || s.tier > 3) continue;
    if (inTown((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2)) continue;
    const ri = s.ri, k = Math.floor(s.d0 / 45);
    if (hash(ri * 7.7 + k * 3.3) > 0.55) continue;
    const key2 = `${ri}:${k}`;
    if (seen.has(key2)) continue;
    seen.add(key2);
    const t = (k * 45 - s.d0) / (s.d1 - s.d0 || 1);
    if (t < 0 || t > 1) continue;
    const ox = lerp(s.oxA, s.oxB, t), oz = lerp(s.ozA, s.ozB, t);
    const o = s.hw + 1.4;
    const x = lerp(s.x0, s.x1, t) + ox * o, z = lerp(s.z0, s.z1, t) + oz * o;
    if (onAsphalt(x, z, s)) continue;
    const y = groundY(x, z);
    const az = Math.atan2(-oz, ox);                  // 横担沿横向(垂直于线路方向)
    poles.push([x, y, z, az]);
    // 往下一根杆拉三根线
    const nx2 = lerp(s.x0, s.x1, t) + ox * o + (s.x1 - s.x0) / (s.len || 1) * 45;
    const nz2 = lerp(s.z0, s.z1, t) + oz * o + (s.z1 - s.z0) / (s.len || 1) * 45;
    for (const [dx, dy] of [[0, 7.6], [0.55, 7.3], [-0.55, 7.3]]) {
      const ax = x + Math.cos(poles[poles.length - 1][3]) * dx, az = z - Math.sin(poles[poles.length - 1][3]) * dx;
      const bx = nx2 + Math.cos(poles[poles.length - 1][3]) * dx, bz = nz2 - Math.sin(poles[poles.length - 1][3]) * dx;
      const yb = groundY(bx, bz) + dy;
      for (let j = 0; j < 6; j++) {
        const u0 = j / 6, u1 = (j + 1) / 6;
        const y0 = lerp(y + dy, yb, u0) - 1.1 * 4 * u0 * (1 - u0);
        const y1 = lerp(y + dy, yb, u1) - 1.1 * 4 * u1 * (1 - u1);
        wireV2.push(lerp(ax, bx, u0), y0, lerp(az, bz, u0), lerp(ax, bx, u1), y1, lerp(az, bz, u1));
      }
    }
  }
  const upoleGeo = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.11, 0.15, 8, 8), m: T(0, 4, 0), c: [0.42, 0.38, 0.34] },
    { geo: new THREE.BoxGeometry(1.5, 0.1, 0.1), m: T(0, 7.35, 0), c: [0.3, 0.27, 0.24] },
    { geo: new THREE.BoxGeometry(0.9, 0.08, 0.08), m: T(0, 6.7, 0), c: [0.3, 0.27, 0.24] },
  ]);
  const upoleMesh = new THREE.InstancedMesh(upoleGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }), Math.max(1, poles.length));
  poles.forEach(([x, y, z, az], i) => {
    q.setFromAxisAngle(up, az);
    mtx.compose(pos.set(x, y - 0.2, z), q, scl.set(1, 1, 1));
    upoleMesh.setMatrixAt(i, mtx);
  });
  upoleMesh.count = poles.length;
  upoleMesh.instanceMatrix.needsUpdate = true;
  if (poles.length) meshes.push(upoleMesh);
  const wireGeo2 = new THREE.BufferGeometry();
  wireGeo2.setAttribute('position', new THREE.Float32BufferAttribute(wireV2, 3));
  if (wireV2.length) meshes.push(new THREE.LineSegments(wireGeo2, new THREE.LineBasicMaterial({ color: 0x161616 })));

  stats.poles = poles.length;
  return {meshes, update, illuminate, hitsWalker, nearWalker, lanMat, poolMat, lanMesh, poleMesh, poleSpots, stats};
}
