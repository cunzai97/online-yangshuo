import * as THREE from 'three';
import { hash, lerp, clamp, mergeGeos } from './util.ts';

const TOWN_X = [3200, 6800], TOWN_Z = [-5200, -1200];
const inTown = (x, z) => x >= TOWN_X[0] && x <= TOWN_X[1] && z >= TOWN_Z[0] && z <= TOWN_Z[1];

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
  const up = new THREE.Vector3(0, 1, 0), pos = new THREE.Vector3(), scl = new THREE.Vector3(), col = new THREE.Color();
  const T = (x, y, z) => new THREE.Matrix4().makeTranslation(x, y, z);
  const R = (ax, ay, az) => new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(ax, ay, az));

  // ---------------- 步行街灯笼串 ----------------
  const pedLines = (osm.ped || []).filter((l) => l && l.length >= 2).map((l) => resample(l, 2));
  const lanterns = [], wireV = [], poleSpots = [], poolSpots = [];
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

  const lanGeo = mergeGeos([
    { geo: new THREE.SphereGeometry(0.27, 12, 9), m: T(0, 0, 0).multiply(new THREE.Matrix4().makeScale(1, 0.84, 1)), c: [0.86, 0.10, 0.08] },
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.07, 10), m: T(0, 0.24, 0), c: [0.85, 0.65, 0.2] },
    { geo: new THREE.CylinderGeometry(0.11, 0.11, 0.07, 10), m: T(0, -0.24, 0), c: [0.85, 0.65, 0.2] },
    { geo: new THREE.CylinderGeometry(0.012, 0.012, 0.12, 4), m: T(0, 0.31, 0), c: [0.1, 0.1, 0.1] },
  ]);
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
      shirt: SHIRTS[Math.floor(hash(i * 17.1) * SHIRTS.length)],
      pants: [0x2b3440, 0x3a3a3a, 0x4a3f33, 0x24303f][Math.floor(hash(i * 19.3) * 4)],
      skin: [0xe8c4a0, 0xd9ad88, 0xf0cfb0][Math.floor(hash(i * 23.9) * 3)],
    });
  }
  const N = npcs.length;
  const mk = (geo, mat, n = N) => new THREE.InstancedMesh(geo, mat, Math.max(1, n));
  const std = (o) => new THREE.MeshStandardMaterial({ roughness: 0.85, ...o });
  const torsoMesh = mk(new THREE.BoxGeometry(0.42, 0.6, 0.24), std({ color: 0xffffff }));
  const headMesh = mk(new THREE.SphereGeometry(0.125, 10, 8), std({ color: 0xffffff }));
  const hairMesh = mk(new THREE.SphereGeometry(0.135, 10, 6, 0, Math.PI * 2, 0, Math.PI * 0.45), std({ color: 0x1c1814 }));
  const legMesh = mk(new THREE.BoxGeometry(0.16, 0.82, 0.18), std({ color: 0xffffff }), N * 2);
  const armMesh = mk(new THREE.BoxGeometry(0.11, 0.58, 0.12), std({ color: 0xffffff }), N * 2);
  npcs.forEach((p, i) => {
    torsoMesh.setColorAt(i, col.setHex(p.shirt));
    headMesh.setColorAt(i, col.setHex(p.skin));
    // 四肢是 i*2 / i*2+1 两个实例, 颜色要写到这两个槽上
    legMesh.setColorAt(i * 2, col.setHex(p.pants));
    legMesh.setColorAt(i * 2 + 1, col.setHex(p.pants));
    armMesh.setColorAt(i * 2, col.setHex(p.shirt));
    armMesh.setColorAt(i * 2 + 1, col.setHex(p.shirt));
  });
  for (const m of [torsoMesh, headMesh, hairMesh, legMesh, armMesh]) {
    m.frustumCulled = false;
    if (m.instanceColor) m.instanceColor.needsUpdate = true;
    if (N) meshes.push(m);
  }

  const base = new THREE.Matrix4(), tmp = new THREE.Matrix4(), rot = new THREE.Matrix4(), out = new THREE.Matrix4();
  const place = (im, i, hx, hy, hz, ang, len) => {
    out.copy(base);
    tmp.makeTranslation(hx, hy, hz); out.multiply(tmp);
    if (ang) { rot.makeRotationX(ang); out.multiply(rot); }
    if (len) { tmp.makeTranslation(0, -len / 2, 0); out.multiply(tmp); }
    im.setMatrixAt(i, out);
  };
  const update = (dt) => {
    for (let i = 0; i < N; i++) {
      const p = npcs[i];
      p.s += p.dir * p.speed * dt;
      if (p.s > p.line.len - 1.5) { p.s = p.line.len - 1.5; p.dir = -1; }
      if (p.s < 1.5) { p.s = 1.5; p.dir = 1; }
      const a = at(p.line, p.s);
      const x = a.x + a.nx * p.off, z = a.z + a.nz * p.off;
      const y = surfaceAt(x, z);
      // 朝向沿行走方向, 转弯时平滑过去
      const hx = a.tx * p.dir, hz = a.tz * p.dir;
      p.yaw = p.yaw === undefined ? Math.atan2(hx, hz) : p.yaw + (Math.atan2(hx, hz) - p.yaw) * Math.min(1, dt * 6);
      p.phase += p.speed * dt * 3.4;
      const sw = Math.sin(p.phase) * 0.55;
      base.makeRotationY(p.yaw);
      base.scale(scl.set(p.scale, p.scale, p.scale));
      base.setPosition(x, y, z);
      place(torsoMesh, i, 0, 1.1, 0, 0, 0);
      place(headMesh, i, 0, 1.49, 0, 0, 0);
      place(hairMesh, i, 0, 1.51, 0, 0, 0);
      place(legMesh, i * 2, 0.11, 0.82, 0, sw, 0.82);
      place(legMesh, i * 2 + 1, -0.11, 0.82, 0, -sw, 0.82);
      place(armMesh, i * 2, 0.245, 1.38, 0, -sw * 0.8, 0.58);
      place(armMesh, i * 2 + 1, -0.245, 1.38, 0, sw * 0.8, 0.58);
    }
    if (!N) return;
    for (const m of [torsoMesh, headMesh, hairMesh, legMesh, armMesh]) m.instanceMatrix.needsUpdate = true;
  };
  update(0);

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

  // ---------------- 路边电动车 ----------------
  const bikes = [];
  for (const s of roads.segs) {
    if (s.ped || s.minor || s.tier > 3) continue;
    if (!inTown((s.x0 + s.x1) / 2, (s.z0 + s.z1) / 2)) continue;
    const k = Math.floor(s.d0 / 7);
    if (hash(s.ri * 5.1 + k * 2.3) > 0.42) continue;
    const t = (k * 7 + 2 - s.d0) / (s.d1 - s.d0 || 1);
    if (t < 0 || t > 1) continue;
    const side = hash(s.ri * 3.3 + k) > 0.5 ? 1 : -1;
    const ox = lerp(s.oxA, s.oxB, t) * side, oz = lerp(s.ozA, s.ozB, t) * side;
    const o = s.hw + 0.85;
    const x = lerp(s.x0, s.x1, t) + ox * o, z = lerp(s.z0, s.z1, t) + oz * o;
    if (onAsphalt(x, z, s) || (blocked && blocked(x, z, 0.5))) continue;
    const y = surfaceAt(x, z);
    bikes.push([x, y, z, Math.atan2(-oz, ox) + (hash(s.ri + k * 1.7) - 0.5) * 0.5]);
  }
  const bikeGeo = mergeGeos([
    { geo: new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14), m: R(Math.PI / 2, 0, 0).premultiply(T(0.56, 0.3, 0)), c: [0.1, 0.1, 0.11] },
    { geo: new THREE.CylinderGeometry(0.3, 0.3, 0.08, 14), m: R(Math.PI / 2, 0, 0).premultiply(T(-0.56, 0.3, 0)), c: [0.1, 0.1, 0.11] },
    { geo: new THREE.BoxGeometry(0.95, 0.2, 0.3), m: T(0, 0.52, 0), c: [1, 1, 1] },
    { geo: new THREE.BoxGeometry(0.34, 0.09, 0.26), m: T(-0.3, 0.74, 0), c: [0.13, 0.13, 0.14] },
    { geo: new THREE.BoxGeometry(0.07, 0.62, 0.07), m: R(0, 0, -0.22).premultiply(T(0.44, 0.78, 0)), c: [0.2, 0.2, 0.21] },
    { geo: new THREE.BoxGeometry(0.06, 0.06, 0.52), m: T(0.5, 1.06, 0), c: [0.12, 0.12, 0.13] },
    { geo: new THREE.BoxGeometry(0.36, 0.34, 0.36), m: T(-0.66, 0.82, 0), c: [0.92, 0.86, 0.5] },
  ]);
  const bikeMesh = new THREE.InstancedMesh(bikeGeo,
    new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }), Math.max(1, bikes.length));
  const BIKES = [0x2f6fb5, 0xb5372f, 0xdedcd6, 0x3d8a5c, 0x2a2d33, 0xd8a02e, 0x7a4f9a];
  bikes.forEach(([x, y, z, az], i) => {
    q.setFromAxisAngle(up, az);
    mtx.compose(pos.set(x, y, z), q, scl.set(1, 1, 1));
    bikeMesh.setMatrixAt(i, mtx);
    bikeMesh.setColorAt(i, col.setHex(BIKES[Math.floor(hash(i * 4.1) * BIKES.length)]));
  });
  bikeMesh.count = bikes.length;
  bikeMesh.instanceMatrix.needsUpdate = true;
  if (bikeMesh.instanceColor) bikeMesh.instanceColor.needsUpdate = true;
  if (bikes.length) meshes.push(bikeMesh);

  return {
    meshes, update, lanMat, poolMat, lanMesh, bikeMesh, poleMesh, poleSpots,
    stats: { lanterns: lanterns.length, npcs: N, poles: poles.length, bikes: bikes.length },
  };
}
