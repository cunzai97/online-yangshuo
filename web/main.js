import * as THREE from 'three';

// ============ 坐标约定 ============
// x 向东(米), y 向上(米), z 向南为正。原点 = (110.45E, 24.75N)。
// terrain.json: rows 从北到南 => z = -size_z + r*dz

const state = { terrain: null, osm: null };

async function loadJSON(p) {
  const r = await fetch(p);
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

// ---------- 地形 ----------
function buildTerrain(t) {
  const { cols, rows, h, size_m } = t;
  const dx = size_m.x / (cols - 1);
  const dz = size_m.z / (rows - 1);
  const pos = new Float32Array(cols * rows * 3);
  const col = new Float32Array(cols * rows * 3);
  const c = new THREE.Color();
  for (let r = 0; r < rows; r++) {
    for (let ci = 0; ci < cols; ci++) {
      const i = r * cols + ci;
      pos[i * 3] = ci * dx;
      pos[i * 3 + 1] = h[i];
      pos[i * 3 + 2] = -size_m.z + r * dz;
      // 坡度: 与右/下邻差
      const hR = h[r * cols + Math.min(ci + 1, cols - 1)];
      const hD = h[Math.min(r + 1, rows - 1) * cols + ci];
      const slope = Math.max(Math.abs(hR - h[i]), Math.abs(hD - h[i])) / Math.min(dx, dz);
      // 噪声变化
      const n = ((ci * 73856093) ^ (r * 19349663)) >>> 0;
      const v = ((n % 1000) / 1000 - 0.5) * 0.12;
      if (slope > 0.75) {
        c.setHSL(0.08, 0.10, 0.38 + v);           // 喀斯特岩壁 灰褐
      } else if (slope > 0.45) {
        c.setHSL(0.24, 0.28, 0.30 + v);           // 坡地疏林
      } else if (h[i] < 130) {
        c.setHSL(0.22, 0.35, 0.34 + v);           // 平地植被
      } else {
        c.setHSL(0.25, 0.32, 0.32 + v);
      }
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
    }
  }
  const idx = [];
  for (let r = 0; r < rows - 1; r++) {
    for (let ci = 0; ci < cols - 1; ci++) {
      const a = r * cols + ci, b = a + 1, d = a + cols, e = d + 1;
      idx.push(a, d, b, b, d, e);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, metalness: 0 });
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'terrain';
  return mesh;
}

// 双线性采样地形高度 (world x,z -> y)
function makeHeightSampler(t) {
  const { cols, rows, h, size_m } = t;
  const dx = size_m.x / (cols - 1);
  const dz = size_m.z / (rows - 1);
  return (x, z) => {
    let ci = Math.round(x / dx);
    let r = Math.round((z + size_m.z) / dz);
    ci = Math.max(0, Math.min(cols - 1, ci));
    r = Math.max(0, Math.min(rows - 1, r));
    return h[r * cols + ci];
  };
}

// ---------- 建筑 ----------
const BCOLORS = [0xe8e0cf, 0xdcd2c0, 0xcfc6b4, 0xefe7d6, 0xc4bcae, 0xe2d9c6, 0xd8cfbc];

function buildBuildings(osm, sampleY) {
  const geos = [];
  for (const b of osm.buildings) {
    const shape = new THREE.Shape();
    shape.moveTo(b.p[0][0], -b.p[0][1]);
    for (let i = 1; i < b.p.length; i++) shape.lineTo(b.p[i][0], -b.p[i][1]);
    shape.closePath();
    let geo;
    try {
      geo = new THREE.ExtrudeGeometry(shape, { depth: b.h, bevelEnabled: false, steps: 1 });
    } catch (e) { continue; }
    // ExtrudeGeometry 在 XY 平面, 挤出沿 +Z; rotateX(-90°) 后 +Z->+Y, shape y -> -z? 验证: (a,b,0)->(a,0,-b)
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, b.y, 0);
    // 顶点色
    const n = geo.attributes.position.count;
    const base = new THREE.Color(BCOLORS[(b.p[0][0] * 13 + b.p[0][1] * 7) >>> 0 ? Math.abs(Math.round(b.p[0][0] + b.p[0][1] * 3)) % BCOLORS.length : 0]);
    const colArr = new Float32Array(n * 3);
    const nrm = geo.attributes.normal;
    const c = new THREE.Color();
    for (let i = 0; i < n; i++) {
      c.copy(base);
      if (nrm && nrm.getY(i) > 0.9) c.multiplyScalar(0.8);       // 屋顶压暗
      else c.multiplyScalar(0.96 + 0.04 * ((i * 2654435761 >>> 8) % 100) / 100); // 墙面轻微变化
      colArr[i * 3] = c.r; colArr[i * 3 + 1] = c.g; colArr[i * 3 + 2] = c.b;
    }
    geo.setAttribute('color', new THREE.BufferAttribute(colArr, 3));
    geos.push(geo.toNonIndexed ? (geo.index ? geo.toNonIndexed() : geo) : geo);
  }
  return mergeGeos(geos);
}

function mergeGeos(geos) {
  let total = 0;
  const list = [];
  for (const g of geos) {
    const ng = g.index ? g.toNonIndexed() : g;
    list.push(ng);
    total += ng.attributes.position.count;
  }
  const pos = new Float32Array(total * 3);
  const col = new Float32Array(total * 3);
  let o = 0;
  for (const g of list) {
    const n = g.attributes.position.count;
    pos.set(g.attributes.position.array, o * 3);
    if (g.attributes.color) col.set(g.attributes.color.array, o * 3);
    o += n;
  }
  const out = new THREE.BufferGeometry();
  out.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  out.setAttribute('color', new THREE.BufferAttribute(col, 3));
  out.computeVertexNormals();
  return out;
}

// ---------- 路网 ----------
const ROAD_STYLE = {
  motorway: [0x3c3c40, 0.9], trunk: [0x3c3c40, 0.9], primary: [0x4a4a54, 0.8],
  secondary: [0x545460, 0.8], tertiary: [0x5e5e6a, 0.7], unclassified: [0x686874, 0.7],
  residential: [0x70707c, 0.7], living_street: [0x70707c, 0.7], pedestrian: [0x787884, 0.7],
  service: [0x7e7e88, 0.6], track: [0x8a7d62, 0.6], path: [0x9a8d72, 0.5],
  footway: [0x9a8d72, 0.5], steps: [0x9a8d72, 0.5], cycleway: [0x9a8d72, 0.5],
};

function buildRoads(osm, sampleY) {
  const byMat = new Map();
  for (const rd of osm.roads) {
    const [color, lift] = ROAD_STYLE[rd.c] || [0x666666, 0.15];
    if (!byMat.has(color)) byMat.set(color, { pos: [], idx: [], n: 0 });
    const bag = byMat.get(color);
    const hw = rd.w / 2;
    const n = rd.p.length;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = rd.p[i];
      // 方向: 前后段平均
      let dx = 0, dz = 0;
      if (i > 0) { dx += rd.p[i][0] - rd.p[i - 1][0]; dz += rd.p[i][2] - rd.p[i - 1][2]; }
      if (i < n - 1) { dx += rd.p[i + 1][0] - rd.p[i][0]; dz += rd.p[i + 1][2] - rd.p[i][2]; }
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len, nz = dx / len;   // XZ 平面法向
      const gy = sampleY(x, z) + lift;
      bag.pos.push(x + nx * hw, gy, z + nz * hw);
      bag.pos.push(x - nx * hw, gy, z - nz * hw);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = bag.n + i * 2;
      bag.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    bag.n += n * 2;
  }
  const meshes = [];
  for (const [color, bag] of byMat) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bag.pos, 3));
    g.setIndex(bag.idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.9 }));
    meshes.push(m);
  }
  return meshes;
}

// ---------- 水面 ----------
function buildWater(osm) {
  const pos = [], idx = [];
  let n = 0;
  for (const w of osm.waters) {
    const shape = new THREE.Shape();
    shape.moveTo(w.p[0][0], -w.p[0][1]);
    for (let i = 1; i < w.p.length; i++) shape.lineTo(w.p[i][0], -w.p[i][1]);
    shape.closePath();
    let tris;
    try { tris = THREE.ShapeUtils.triangulateShape(shape.getPoints(0), []); } catch (e) { continue; }
    for (const p of w.p) pos.push(p[0], w.y, p[1]);
    for (const t of tris) idx.push(n + t[0], n + t[1], n + t[2]);
    n += w.p.length;
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({
    color: 0x2f6d8a, roughness: 0.25, metalness: 0.1,
    transparent: true, opacity: 0.92,
  }));
  return m;
}

// ---------- 树 ----------
function buildTrees(t, osm, sampleY) {
  const { cols, rows, size_m } = t;
  const dx = size_m.x / (cols - 1);
  const dz = size_m.z / (rows - 1);
  // 建筑占用的粗略网格, 树不进城区
  const occupied = new Set();
  for (const b of osm.buildings) {
    for (const [x, z] of b.p) {
      occupied.add(`${Math.round(x / 60)},${Math.round(z / 60)}`);
    }
  }
  const spots = [];
  const stride = 4;
  for (let r = 2; r < rows - 2; r += stride) {
    for (let ci = 2; ci < cols - 2; ci += stride) {
      const x = ci * dx, z = -size_m.z + r * dz;
      const y = t.h[r * cols + ci];
      if (y > 320) continue;
      const hR = t.h[r * cols + ci + 2], hD = t.h[(r + 2) * cols + ci];
      const slope = Math.max(Math.abs(hR - y), Math.abs(hD - y)) / (2 * Math.min(dx, dz));
      if (slope > 0.5) continue;
      const inTown = occupied.has(`${Math.round(x / 60)},${Math.round(z / 60)}`);
      const rnd = (((ci * 7919 + r * 104729) >>> 0) % 100) / 100;
      if (inTown && rnd > 0.06) continue;
      if (!inTown && rnd > 0.55) continue;
      spots.push([x, y, z, 0.7 + rnd * 0.9]);
    }
  }
  const trunkG = new THREE.CylinderGeometry(0.25, 0.4, 3, 5);
  const crownG = new THREE.IcosahedronGeometry(2.6, 0);
  const trunkM = new THREE.MeshStandardMaterial({ color: 0x5d4a35, roughness: 1 });
  const crownM = new THREE.MeshStandardMaterial({ color: 0x3f6132, roughness: 1, flatShading: true });
  const trunks = new THREE.InstancedMesh(trunkG, trunkM, spots.length);
  const crowns = new THREE.InstancedMesh(crownG, crownM, spots.length);
  const mtx = new THREE.Matrix4();
  const col = new THREE.Color();
  spots.forEach(([x, y, z, s], i) => {
    mtx.makeScale(s, s, s);
    mtx.setPosition(x, y + 1.5 * s, z);
    trunks.setMatrixAt(i, mtx);
    mtx.setPosition(x, y + 4.2 * s, z);
    crowns.setMatrixAt(i, mtx);
    col.setHSL(0.29 + (i % 7) * 0.006, 0.35, 0.30 + (i % 5) * 0.03);
    crowns.setColorAt(i, col);
  });
  crowns.instanceColor.needsUpdate = true;
  return [trunks, crowns];
}

// ---------- 标签 ----------
function makeLabel(text) {
  const pad = 12;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  ctx.font = 'bold 34px system-ui, sans-serif';
  const w = Math.ceil(ctx.measureText(text).width) + pad * 2;
  cv.width = w; cv.height = 56;
  const c2 = cv.getContext('2d');
  c2.font = 'bold 34px system-ui, sans-serif';
  c2.fillStyle = 'rgba(0,0,0,0.45)';
  c2.roundRect(0, 0, w, 56, 10);
  c2.fill();
  c2.fillStyle = '#fff';
  c2.textBaseline = 'middle';
  c2.fillText(text, pad, 30);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  spr.scale.set(w / 22, 56 / 22, 1);
  return spr;
}

// ---------- 主流程 ----------
async function main() {
  const [t, osm] = await Promise.all([loadJSON('world/terrain.json'), loadJSON('world/osm.json')]);
  state.terrain = t; state.osm = osm;
  const sampleY = makeHeightSampler(t);

  const renderer = new THREE.WebGLRenderer({ antialias: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0xa8c4dc);
  scene.fog = new THREE.Fog(0xa8c4dc, 2500, 9500);

  const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 16000);

  // 光照
  const hemi = new THREE.HemisphereLight(0xd8e8f5, 0x77775c, 1.05);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 2.0);
  sun.position.set(-4000, 6000, 3000);
  scene.add(sun);

  // 世界
  scene.add(buildTerrain(t));
  scene.add(buildWater(osm));
  const bGeo = buildBuildings(osm, sampleY);
  if (bGeo) scene.add(new THREE.Mesh(bGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 })));
  for (const m of buildRoads(osm, sampleY)) scene.add(m);
  for (const m of buildTrees(t, osm, sampleY)) scene.add(m);

  // 山峰/地标标签
  const seenName = new Set();
  for (const pk of osm.peaks) {
    if (!pk.name || seenName.has(pk.name)) continue;
    seenName.add(pk.name);
    const y = sampleY(pk.x, pk.z);
    const spr = makeLabel(pk.name);
    spr.position.set(pk.x, y + 55, pk.z);
    scene.add(spr);
  }

  // ---- 飞行控制 ----
  const keys = {};
  addEventListener('keydown', e => { keys[e.code] = true; });
  addEventListener('keyup', e => { keys[e.code] = false; });
  let yaw = Math.PI * 0.15, pitch = -0.25;
  const lock = document.getElementById('lock');
  lock.addEventListener('click', () => renderer.domElement.requestPointerLock());
  document.addEventListener('pointerlockchange', () => {
    lock.style.display = document.pointerLockElement ? 'none' : 'flex';
  });
  addEventListener('mousemove', e => {
    if (!document.pointerLockElement) return;
    yaw -= e.movementX * 0.0022;
    pitch = Math.max(-1.45, Math.min(1.45, pitch - e.movementY * 0.0022));
  });

  // 初始机位: 可用 ?cam=x,z,alt,yaw,pitch 覆盖
  const q = new URLSearchParams(location.search).get('cam');
  let startX = 4900, startZ = -3900, alt = 90, y0 = 2.2, p0 = -0.12;
  if (q) {
    const [a, b, c, d, e] = q.split(',').map(Number);
    startX = a; startZ = b; alt = c; y0 = d; p0 = e;
  }
  const cam = new THREE.Vector3(startX, sampleY(startX, startZ) + alt, startZ);
  camera.position.copy(cam);
  yaw = y0; pitch = p0;

  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });

  const fwd = new THREE.Vector3(), right = new THREE.Vector3();
  let last = performance.now();
  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;
    const speed = (keys.ShiftLeft || keys.ShiftRight ? 900 : 220) * dt;
    fwd.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    right.set(-fwd.z, 0, fwd.x).normalize();
    if (keys.KeyW || keys.ArrowUp) camera.position.addScaledVector(fwd, speed);
    if (keys.KeyS || keys.ArrowDown) camera.position.addScaledVector(fwd, -speed);
    if (keys.KeyA || keys.ArrowLeft) camera.position.addScaledVector(right, -speed);
    if (keys.KeyD || keys.ArrowRight) camera.position.addScaledVector(right, speed);
    if (keys.KeyQ) camera.position.y -= speed;
    if (keys.KeyE) camera.position.y += speed;
    // 地面约束
    const gy = sampleY(camera.position.x, camera.position.z) + 2.2;
    if (camera.position.y < gy) camera.position.y = gy;
    camera.lookAt(camera.position.x + fwd.x, camera.position.y + fwd.y, camera.position.z + fwd.z);
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }
  requestAnimationFrame(tick);
}

main().catch(e => {
  document.getElementById('lock').textContent = '加载失败: ' + e.message;
  console.error(e);
});