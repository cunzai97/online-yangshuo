import * as THREE from 'three';
import { makePlayer } from './js/player.js';
import { hash, lerp } from './js/util.js';
import { makeGround, buildTerrain } from './js/terrain.js';
import { buildCity } from './js/city.js';
import { buildRoads } from './js/roads.js';
import { buildStreet } from './js/street.js';
import { buildXijie } from './js/xijie.js';
import { makeLandmarks } from './js/loader.js';
import { makeVisibility } from './js/visibility.js';
import { makeWorldMap, drawMapOverlay, clampZoom, mapPoint, nearestPlace } from './js/map2d.js';

// 角度差折到 (-π, π], 用于朝向缓动走最短弧
const wrapA = (a) => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };

async function loadJSON(p, optional = false) {
  const r = await fetch(p);
  if (optional && r.status === 404) return [];
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

function makeSky() {
  // 半径必须明显小于相机 far: 球面压在远裁剪面上时, 三角形内部能画出来、顶点附近被裁成黑色
  const geo = new THREE.SphereGeometry(11000, 32, 20);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false,
    uniforms: {
      topColor: { value: new THREE.Color().setHex(0x4a6a9c, THREE.LinearSRGBColorSpace) },
      midColor: { value: new THREE.Color().setHex(0xb98a6a, THREE.LinearSRGBColorSpace) },
      botColor: { value: new THREE.Color().setHex(0xe8b06a, THREE.LinearSRGBColorSpace) },
    },
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix*modelViewMatrix*vec4(position,1.0); }',
    fragmentShader: `varying vec3 vP; uniform vec3 topColor; uniform vec3 midColor; uniform vec3 botColor;
      void main(){
        float h = normalize(vP).y;
        vec3 c = h > 0.06 ? mix(midColor, topColor, smoothstep(0.06, 0.5, h))
                          : mix(midColor, botColor, smoothstep(0.06, -0.12, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.frustumCulled = false;
  return { mesh, mat };
}

function makeLabel(text, big = false) {
  const S = big ? 44 : 30;
  const cv = document.createElement('canvas');
  const c = cv.getContext('2d');
  c.font = `600 ${S}px "Noto Sans CJK SC","Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
  const w = Math.ceil(c.measureText(text).width) + 24;
  cv.width = w; cv.height = S + 24;
  c.font = `600 ${S}px "Noto Sans CJK SC","Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
  c.fillStyle = 'rgba(15,18,22,0.55)';
  c.beginPath(); c.roundRect(0, 0, w, S + 24, 10); c.fill();
  c.fillStyle = '#fff'; c.textBaseline = 'middle';
  c.fillText(text, 12, (S + 24) / 2 + 2);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  const spr = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthTest: false, transparent: true }));
  const k = big ? 30 : 15;
  spr.scale.set(w / k, (S + 24) / k, 1);
  return spr;
}

// 建筑碰撞: 16m 网格 + 多边形射线法(比 AABB 准, L 形/凹形楼不会把空地也堵死)
const OFF8 = [[1, 0], [0.707, 0.707], [0, 1], [-0.707, 0.707], [-1, 0], [-0.707, -0.707], [0, -1], [0.707, -0.707]];
function makeCollision(buildings) {
  const CS = 16;
  const grid = new Map();
  const polys = [];
  for (const b of buildings) {
    if (b.p.length < 3) continue;
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9;
    for (const [x, z] of b.p) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      minz = Math.min(minz, z); maxz = Math.max(maxz, z);
    }
    const poly = { p: b.p, minx, maxx, minz, maxz };
    polys.push(poly);
    for (let cx = Math.floor(minx / CS); cx <= Math.floor(maxx / CS); cx++) {
      for (let cz = Math.floor(minz / CS); cz <= Math.floor(maxz / CS); cz++) {
        const k = cx + ',' + cz;
        let l = grid.get(k);
        if (!l) grid.set(k, l = []);
        l.push(poly);
      }
    }
  }
  const inPoly = (p, x, z) => {
    let c = false;
    for (let i = 0, j = p.length - 1; i < p.length; j = i++) {
      const x1 = p[i][0], z1 = p[i][1], x2 = p[j][0], z2 = p[j][1];
      if ((z1 > z) !== (z2 > z) && x < (x2 - x1) * (z - z1) / (z2 - z1) + x1) c = !c;
    }
    return c;
  };
  const blocked = (x, z, r = 0) => {
    const cx = Math.floor(x / CS), cz = Math.floor(z / CS);
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const l = grid.get((cx + dx) + ',' + (cz + dz));
        if (!l) continue;
        for (const b of l) {
          if (x < b.minx - r || x > b.maxx + r || z < b.minz - r || z > b.maxz + r) continue;
          if (inPoly(b.p, x, z)) return true;
          if (r > 0) for (const [ox, oz] of OFF8) if (inPoly(b.p, x + ox * r, z + oz * r)) return true;
        }
      }
    }
    return false;
  };
  return { blocked, polys };
}

async function main() {
  const [t, osm, content] = await Promise.all([
    loadJSON('world/terrain.json'), loadJSON('world/osm.json'), loadJSON('world/content.json', true),
  ]);
  const ground = makeGround(t);
  const { groundY } = ground;

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  // near 不能太小: 24 位深度下 near=0.15 时 500m 外的共面墙就开始闪
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.4, 12000);

  const visibility = makeVisibility(scene);
  const terrain = buildTerrain(t, ground);
  visibility.surface(terrain, 512);
  scene.add(terrain);

  // 水面: OSM 多边形 + 河带。河带是 pipeline 由 river 中心线外扩两岸生成的,
  // 每站带自己的水面高程 —— 一条河只用一个 y 会把水面切穿山体或吊在半空
  {
    const pos = [], idx = [];
    let n = 0;
    for (const w of osm.waters) {
      const shape = new THREE.Shape();
      shape.moveTo(w.p[0][0], -w.p[0][1]);
      for (let i = 1; i < w.p.length; i++) shape.lineTo(w.p[i][0], -w.p[i][1]);
      shape.closePath();
      let tris;
      try { tris = THREE.ShapeUtils.triangulateShape(shape.getPoints(0), []); } catch (e) { continue; }
      for (const p of w.p) pos.push(p[0], w.y + 0.05, p[1]);
      for (const tr of tris) idx.push(n + tr[0], n + tr[1], n + tr[2]);
      n += w.p.length;
    }
    for (const rv of osm.rivers || []) {
      const L = rv.L, R = rv.R;
      for (let i = 0; i < L.length; i++) pos.push(L[i][0], L[i][2], L[i][1], R[i][0], R[i][2], R[i][1]);
      for (let i = 0; i < L.length - 1; i++) {
        const a = n + i * 2;
        idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
      }
      n += L.length * 2;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    // DoubleSide: 河带三角形绕序和湖沼多边形相反时不会整条消失;
    // depthWrite=false: 河带和水面多边形交叠处不互相切出斑马纹
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({
      color: 0x2f6d8a, roughness: 0.38, metalness: 0.05, transparent: true, opacity: 0.92,
      side: THREE.DoubleSide, depthWrite: false,
    })));
  }

  // 手模场景需要净空: 内容放置点半径内的建筑(真实+补楼)剔除, 否则牌坊糊在楼群里
  const keep = content.map((e) => [e.at[0], e.at[1], 16]);
  if (keep.length) {
    osm.buildings = osm.buildings.filter((b) => !keep.some(([kx, kz, r]) =>
      b.p.some(([x, z]) => (x - kx) ** 2 + (z - kz) ** 2 < r * r)));
  }

  // 西街门面楼: OSM 真实建筑沿步行街稀疏, 沿西街步行街中心线按退线补一排铺面块(city.js 渲染成西街立面)
  {
    const rnd = (k) => { const s = Math.sin(k * 127.1) * 43758.5453; return s - Math.floor(s); };
    const dSeg = (x, z, [ax, az, bx, bz]) => {
      const dx = bx - ax, dz = bz - az, l2 = dx * dx + dz * dz || 1;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / l2));
      return Math.hypot(ax + dx * t - x, az + dz * t - z);
    };
    const xjRoadSeg = [];
    for (const rd of osm.roads || []) {
      if (rd.n !== '西街' || !rd.p || rd.p.length < 2) continue;
      for (let i = 0; i < rd.p.length - 1; i++) xjRoadSeg.push([rd.p[i][0], rd.p[i][2], rd.p[i + 1][0], rd.p[i + 1][2]]);
    }
    let sb = 0;
    for (const l of osm.ped || []) {
      if (!l || l.length < 2) continue;
      let isXj = false;
      for (let i = 0; i < l.length - 1 && !isXj; i++) {
        for (const s of xjRoadSeg) if (dSeg(l[i][0], l[i][2], s) < 8) { isXj = true; break; }
      }
      if (!isXj) continue;
      for (let i = 0; i < l.length - 1; i++) {
        const ax = l[i][0], az = l[i][2], bx = l[i + 1][0], bz = l[i + 1][2];
        const seg = Math.hypot(bx - ax, bz - az);
        if (seg < 4) continue;
        const tx = (bx - ax) / seg, tz = (bz - az) / seg, nx = -tz, nz = tx;
        for (let d = 5; d < seg - 4; d += 10) {
          const x = ax + tx * d, z = az + tz * d;
          if (content.some((e) => (e.at[0] - x) ** 2 + (e.at[1] - z) ** 2 < 324)) continue;
          let near = false;
          for (const b of osm.buildings) {
            let cx = 0, cz = 0;
            for (const [px, pz] of b.p) { cx += px; cz += pz; }
            cx /= b.p.length; cz /= b.p.length;
            if ((cx - x) ** 2 + (cz - z) ** 2 < 81) { near = true; break; }
          }
          if (near) continue;
          for (const sg of [1, -1]) {
            const o = sg * 6.0, dep = sg * 10;
            const c1 = [x + nx * o - tx * 4.6, z + nz * o - tz * 4.6];
            const c2 = [x + nx * o + tx * 4.6, z + nz * o + tz * 4.6];
            osm.buildings.push({
              p: [c1, c2, [c2[0] + nx * dep, c2[1] + nz * dep], [c1[0] + nx * dep, c1[1] + nz * dep]],
              h: 8.5 + rnd(sb++ * 1.7) * 5, shop: 1, z: 3,
            });

          }
        }
      }
    }
  }

  const { blocked: insideBuilding } = makeCollision(osm.buildings);

  // M 键俯视地图: 底图烘一次(含西街补的铺面, 让地图和你眼前看到的世界同一份数据), 每帧只切窗口
  let worldMap;
  const mapCv = document.createElement('canvas');
  mapCv.id = 'worldmap';
  Object.assign(mapCv.style, {
    position: 'fixed', left: '0', top: '0', width: '100%', height: '100%',
    display: 'none', background: 'rgba(12,14,18,0.94)', cursor: 'crosshair', zIndex: '30',
  });
  document.body.appendChild(mapCv);
  const mapCtx = mapCv.getContext('2d');
  let mapOpen = false, mapZoom = 800;
  const sizeMap = () => { mapCv.width = innerWidth; mapCv.height = innerHeight; };
  const setMap = (v) => {
    mapOpen = v;
    mapCv.style.display = v ? 'block' : 'none';
    if (v) {
      worldMap ??= makeWorldMap(osm, content);
      sizeMap();
    }
  };
  addEventListener('wheel', (e) => {
    if (!mapOpen) {
      if (mode === 'walk') {
        e.preventDefault();
        player.scroll(e.deltaY * (e.deltaMode ? 32 : 1));
      }
      return;
    }
    e.preventDefault();
    mapZoom = clampZoom(mapZoom * Math.exp(e.deltaY * 0.0012));
  }, { passive: false });
  // 点地图传送: 落到离点击点最近那条路上还能站人的地方, 站进楼里/河里没意义
  mapCv.addEventListener('click', (e) => {
    if (!mapOpen) return;
    const p = mapPoint(worldMap, e.clientX, e.clientY);
    if (!p) return;
    const hit = nearestPlace(worldMap, p.x, p.z, (x, z) => blocked(x, z, R_BODY));
    if (!hit) return;
    const name = streetAt(hit.x, hit.z) || hit.name || '无名路';
    worldMap.note = '已传送: ' + name;
    poseStat[0] = Math.round(hit.x); poseStat[1] = Math.round(hit.z);
    if (mode === 'walk') {
      px = hit.x; pz = hit.z;
      vy = 0; jumpOff = 0; landDip = 0; onGround = true;
      py = roads.surfaceAt(px, pz) + eyeH;
    } else {
      camera.position.set(hit.x, groundY(hit.x, hit.z) + 130, hit.z);
    }
    hudStreet.textContent = '你在: ' + name;
  });
  const city = buildCity(osm, ground);
  for (const m of [...city.facMeshes, ...city.shpMeshes, ...city.signMeshes]) scene.add(m);
  scene.add(city.roofMesh, city.tileMesh, city.plainMesh, city.acMesh, city.balcMesh, city.railMesh,
    city.awnMesh, city.tankMesh, city.solarMesh, city.shedMesh, city.eaveMesh);

  const roads = buildRoads(osm, ground, insideBuilding);
  for (const m of roads.meshes) scene.add(m);
  scene.add(roads.trunkMesh, roads.crownMesh, roads.poleMesh, roads.armMesh, roads.headMesh, roads.glowMesh);

  const street = buildStreet(osm, ground, roads, insideBuilding);
  for (const m of street.meshes) scene.add(m);
  const west = buildXijie(city.fronts, roads, street.poleSpots, insideBuilding);
  for (const mesh of west.meshes) {
    scene.add(mesh);
    visibility.track(mesh, 16, null, 62);
  }
  const { blocked: insideFurniture } = makeCollision(west.obstacles);
  const blocked = (x, z, r) => insideBuilding(x, z, r) || insideFurniture(x, z, r);

  for (const mesh of [...roads.meshes, ...city.facMeshes, ...city.shpMeshes, city.tileMesh, city.plainMesh, city.roofMesh]) {
    visibility.surface(mesh);
  }
  visibility.lanterns(city.eaveMesh, 0.16, 1, [0.85, 0.10, 0.07]);
  visibility.lanterns(street.lanMesh, 0.27, 0.84, [0.86, 0.10, 0.08]);
  for (const mesh of [
    city.acMesh, city.balcMesh, city.railMesh, city.awnMesh, city.tankMesh, city.solarMesh, city.shedMesh,
    roads.trunkMesh, roads.crownMesh, roads.poleMesh, roads.armMesh, roads.headMesh, roads.glowMesh,
    street.bikeMesh, street.poleMesh,
  ]) visibility.track(mesh);

  const landmarks = makeLandmarks(scene, ground, content);

  // 郊野树: 避开建筑、路面与河道
  {
    const { cols, rows, h, dx, dz } = ground;
    const occupied = new Set();
    for (const b of osm.buildings) {
      for (const [x, z] of b.p) occupied.add(`${Math.round(x / 60)},${Math.round(z / 60)}`);
    }
    const wet = new Set(osm.waterMask || []);   // 48m 格, 与 pipeline 的 MASK_CELL 一致
    const spots = [];
    for (let r = 2; r < rows - 2; r += 2) {
      for (let ci = 2; ci < cols - 2; ci += 2) {
        const x = ci * dx, z = -t.size_m.z + r * dz;
        const y = h[r * cols + ci];
        if (y > 320) continue;
        if (wet.has(Math.floor(x / 48) + ',' + Math.floor(z / 48))) continue;
        const hR = h[r * cols + Math.min(ci + 2, cols - 1)], hD = h[Math.min(r + 2, rows - 1) * cols + ci];
        const slope = Math.max(Math.abs(hR - y), Math.abs(hD - y)) / (2 * Math.min(dx, dz));
        if (slope > 0.6) continue;
        const rnd = hash(ci * 7919 + r * 104729);
        const inTown = occupied.has(`${Math.round(x / 60)},${Math.round(z / 60)}`);
        if (rnd > (inTown ? 0.08 : 0.62)) continue;
        if (roads.walkAt(x, z) > -1e8) continue;
        spots.push([x, y, z, 0.7 + rnd * 0.9]);
      }
    }
    const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.25, 0.4, 3, 5),
      new THREE.MeshStandardMaterial({ color: 0x5d4a35, roughness: 1 }), spots.length);
    const crowns = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 0),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1, flatShading: true }), spots.length);
    const mtx = new THREE.Matrix4(), c2 = new THREE.Color();
    spots.forEach(([x, y, z, s], i) => {
      mtx.makeScale(s, s, s); mtx.setPosition(x, y + 1.5 * s, z); trunks.setMatrixAt(i, mtx);
      mtx.setPosition(x, y + 4.2 * s, z); crowns.setMatrixAt(i, mtx);
      c2.setHSL(0.27 + hash(i * 1.3) * 0.06, 0.42, 0.36 + hash(i * 2.9) * 0.12);
      crowns.setColorAt(i, c2);
    });
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    scene.add(trunks, crowns);
    visibility.track(trunks, 256);
    visibility.track(crowns, 256);
  }

  // 标签
  const seenName = new Set();
  for (const pk of osm.peaks) {
    if (!pk.name || seenName.has(pk.name)) continue;
    seenName.add(pk.name);
    const spr = makeLabel(pk.name);
    spr.position.set(pk.x, groundY(pk.x, pk.z) + 60, pk.z);
    scene.add(spr);
  }
  if (osm.ped && osm.ped[0]) {
    const p = osm.ped[0], mid = p[Math.floor(p.length / 2)];
    const spr = makeLabel('西街', true);
    spr.position.set(mid[0], groundY(mid[0], mid[2]) + 12, mid[2]);
    scene.add(spr);
  }
  // 河名: 一条河标一次, 标在离城区最近的那站, 这样开局就能看见"漓江"两个字
  const riverLbls = [];
  {
    const TX = 5000, TZ = -3200;   // 与 pipeline/roads.js 的 TOWN_X/TOWN_Z 中心一致
    const best = new Map();
    for (const rv of osm.rivers || []) {
      if (!rv.n) continue;
      for (const c of rv.C) {
        const d = (c[0] - TX) ** 2 + (c[1] - TZ) ** 2;
        const cur = best.get(rv.n);
        if (!cur || d < cur.d) best.set(rv.n, { d, n: rv.n, c });
      }
    }
    for (const { n, c } of best.values()) {
      const spr = makeLabel(n, true);
      const p = new THREE.Vector3(c[0], c[2] + 26, c[1]);
      spr.position.copy(p);
      scene.add(spr);
      riverLbls.push({ spr, p, w: spr.scale.x, h: spr.scale.y });
    }
  }

  // ================= 光照与天象 =================
  const hemi = new THREE.HemisphereLight(0xd8e8f5, 0x77775c, 0.9);
  scene.add(hemi);
  const sun = new THREE.DirectionalLight(0xfff2d8, 1.8);
  sun.position.set(-3500, 2500, 2600);
  scene.add(sun);
  const sky = makeSky();
  scene.add(sky.mesh);
  scene.fog = new THREE.FogExp2(0x9a8a92, 0.00042);

  const MODES = {
    day: {
      hemi: [1.05, 0xd8e8f5, 0x8a8a70], sun: [2.0, 0xfff2d8, new THREE.Vector3(-3500, 5000, 2600)],
      sky: [0x4a7ac0, 0xa9c2dc, 0xd8dce0], fog: [0xb8c6d4, 0.0006],
      facade: 0, shop: 0, sign: 0, lamp: 0, pool: 0, lantern: 0, lpool: 0,
    },
    dusk: {
      hemi: [0.6, 0x8a92b8, 0x5c5548], sun: [1.0, 0xff9a5a, new THREE.Vector3(-4200, 900, 2100)],
      sky: [0x2e3f6e, 0x8a6a82, 0xe8965a], fog: [0x7a6274, 0.0011],
      facade: 0.45, shop: 0.75, sign: 0.9, lamp: 1.0, pool: 0.30, lantern: 0.9, lpool: 0.12,
    },
    night: {
      hemi: [0.72, 0x5a6a92, 0x3a3830], sun: [0.22, 0x9ab0d8, new THREE.Vector3(-3000, 4000, -2000)],
      sky: [0x0a1226, 0x18243e, 0x2a2f42], fog: [0x1a2034, 0.0009],
      facade: 0.95, shop: 0.85, sign: 1.3, lamp: 2.4, pool: 0.55, lantern: 1.4, lpool: 0.38,
    },
  };
  const nightMaps = [...city.facMats, ...city.shpMats, ...city.signMats].map(mat => [mat, mat.emissiveMap]);
  let modeName = 'dusk';
  function setMode(name) {
    if (!MODES[name]) name = 'dusk';
    modeName = name;
    const m = MODES[name];
    hemi.intensity = m.hemi[0]; hemi.color.set(m.hemi[1]); hemi.groundColor.set(m.hemi[2]);
    sun.intensity = m.sun[0]; sun.color.set(m.sun[1]); sun.position.copy(m.sun[2]);
    sky.mat.uniforms.topColor.value.setHex(m.sky[0], THREE.LinearSRGBColorSpace);
    sky.mat.uniforms.midColor.value.setHex(m.sky[1], THREE.LinearSRGBColorSpace);
    sky.mat.uniforms.botColor.value.setHex(m.sky[2], THREE.LinearSRGBColorSpace);
    scene.fog.color.set(m.fog[0]); scene.fog.density = m.fog[1];
    for (const [mat, texture] of nightMaps) {
      const next = name === 'day' ? null : texture;
      if (mat.emissiveMap === next) continue;
      if (!next) texture.dispose();
      mat.emissiveMap = next;
      mat.needsUpdate = true;
    }
    for (const fm of city.facMats) fm.emissiveIntensity = m.facade;
    for (const sm of city.shpMats) sm.emissiveIntensity = m.shop;
    for (const sm of city.signMats) sm.emissiveIntensity = m.sign;
    roads.headMat.emissiveIntensity = m.lamp;
    roads.glowMat.opacity = m.pool;
    roads.glowMat.visible = m.pool > 0;
    street.lanMat.emissiveIntensity = m.lantern;
    if (city.eaveMat) city.eaveMat.emissiveIntensity = m.lantern;
    street.poolMat.opacity = m.lpool;
    street.poolMat.visible = m.lpool > 0;
    west.glow.visible = m.shop > 0;
    west.glow.opacity = m.shop * 0.32;
    document.getElementById('modeName').textContent =
      name === 'day' ? '白天' : name === 'dusk' ? '黄昏' : '夜';
  }

  // ================= 玩家 =================
  // 速度按真实人标定: 路人 1.05–1.6 m/s, 玩家快走 2.4 / 跑 5.0 / 蹲行 1.0
  const EYE_STAND = 1.62, EYE_CROUCH = 1.02;
  const SPD_WALK = 2.4, SPD_RUN = 5.0, SPD_CROUCH = 1.0;
  const GRAV = -16.5, JUMP_V = 4.3;
  let mode = 'walk';
  let px = 4120, pz = -3050, py = 0, yawW = -Math.PI / 2, pitchW = -0.05;
  // 相机朝向向鼠标目标缓动, 转头有重量而不是 1:1 跟手
  let viewYaw = yawW, viewPitch = pitchW;
  let vy = 0, jumpOff = 0, onGround = true, eyeH = EYE_STAND, landDip = 0, fovCur = 68;
  let startYaw = 2.1, flyPitch = -0.15;
  const keys = {};
  const R_BODY = 0.38;
  // 返回 true 表示被挡(全挡或沿墙滑), 用来把速度压下去避免贴墙嗡嗡抖
  const tryMove = (nx, nz) => {
    if (!blocked(nx, nz, R_BODY)) { px = nx; pz = nz; return false; }
    if (!blocked(nx, pz, R_BODY)) { px = nx; return true; }
    if (!blocked(px, nz, R_BODY)) { pz = nz; return true; }
    return true;
  };
  const streetAt = (x, z, maxR = 2) => {
    const cx = Math.floor(x / 40), cz = Math.floor(z / 40);
    for (let r = 0; r <= maxR; r++) {
      for (let dx = -r; dx <= r; dx++) {
        for (let dz = -r; dz <= r; dz++) {
          if (r > 0 && Math.max(Math.abs(dx), Math.abs(dz)) !== r) continue;
          const s = osm.street[(cx + dx) + ',' + (cz + dz)];
          if (s) return s;
        }
      }
    }
    return null;
  };

  // 出生点: 西街 polyline 上找一段 18m 无建筑的开阔处
  {
    const line = (osm.ped && osm.ped[0]) || null;
    if (line && line.length > 2) {
      let found = false;
      for (let k = 1; k < line.length && !found; k++) {
        const [x0, , z0] = line[k - 1], [x1, , z1] = line[k];
        const seg = Math.hypot(x1 - x0, z1 - z0);
        if (seg < 20) continue;
        for (let s = 0; s <= seg - 18 && !found; s += 3) {
          const t = s / seg, tx = x0 + (x1 - x0) * t, tz = z0 + (z1 - z0) * t;
          const ux = (x1 - x0) / seg, uz = (z1 - z0) / seg;
          let ok = true;
          for (let q2 = 0; q2 <= 18; q2 += 3) {
            if (blocked(tx + ux * q2, tz + uz * q2, R_BODY)) { ok = false; break; }
          }
          if (ok) { px = tx; pz = tz; yawW = Math.atan2(-ux, -uz); found = true; }
        }
      }
    }
  }

  const params = new URLSearchParams(location.search);
  const player = makePlayer(scene, roads.surfaceAt, blocked, params.get('view') === 'third');
  if (params.get('cam')) {
    const [a, b, c2, d, e] = params.get('cam').split(',').map(Number);
    px = a; pz = b; mode = 'fly';
    startYaw = d || 0;
    if (e !== undefined && !Number.isNaN(e)) flyPitch = e;
    camera.position.set(a, groundY(a, b) + (c2 || 130), b);
  }
  if (params.get('zoom')) mapZoom = clampZoom(Number(params.get('zoom')));

  const lock = document.getElementById('lock');
  lock.addEventListener('click', () => renderer.domElement.requestPointerLock());
  document.addEventListener('pointerlockchange', () => {
    lock.style.display = document.pointerLockElement ? 'none' : 'flex';
  });
  addEventListener('mousemove', (e) => {
    if (!document.pointerLockElement) return;
    const d = 0.0022;
    if (mode === 'walk') {
      yawW -= e.movementX * d;
      pitchW = Math.max(-1.3, Math.min(1.3, pitchW - e.movementY * d));
    } else {
      startYaw -= e.movementX * d;
      flyPitch = Math.max(-1.4, Math.min(1.4, flyPitch - e.movementY * d));
    }
  });
  addEventListener('keydown', (e) => {
    keys[e.code] = true;
    if (e.repeat) return;
    if (e.code === 'KeyF' && mode === 'walk' && !mapOpen) player.state.third = !player.state.third;
    if (e.code === 'KeyV') toggleMode();
    if (e.code === 'KeyM') setMap(!mapOpen);
    if (e.code === 'Digit1') setMode('day');
    if (e.code === 'Digit2') setMode('dusk');
    if (e.code === 'Digit3') setMode('night');
  });
  addEventListener('keyup', (e) => { keys[e.code] = false; });
  function toggleMode() {
    if (mode === 'walk') {
      mode = 'fly';
      player.hide();
      camera.position.set(px, groundY(px, pz) + 130, pz);
      startYaw = yawW;
      viewYaw = startYaw; viewPitch = flyPitch;
      vy = 0; jumpOff = 0; onGround = true; landDip = 0;
      fovCur = 68; camera.fov = 68; camera.updateProjectionMatrix();
    } else {
      mode = 'walk';
      px = camera.position.x; pz = camera.position.z;
      yawW = startYaw; pitchW = -0.1;
      viewYaw = yawW; viewPitch = pitchW;
      eyeH = EYE_STAND; vy = 0; jumpOff = 0; onGround = true;
      py = roads.surfaceAt(px, pz) + EYE_STAND;
    }
  }

  const hudStreet = document.getElementById('street');
  let frame = 0, speedCur = 0, walkPhase = 0, last = performance.now();
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();

  function tick(now) {
    // dt 必须钳到 [0, 0.1]: 启动首帧的 rAF 时间戳可能早于 performance.now(),
    // 负 dt 会让 1-exp(-k*dt) 变成大负数, 速度/位置一步就发散到 1e8
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
    last = now;

    if (mode === 'walk') {
      const crouch = !!(keys.ControlLeft || keys.KeyC);
      const run = !!(keys.ShiftLeft || keys.ShiftRight);
      let mx = 0, mz = 0;
      const fx = -Math.sin(yawW), fz = -Math.cos(yawW);
      const rx = -fz, rz = fx;
      if (keys.KeyW || keys.ArrowUp) { mx += fx; mz += fz; }
      if (keys.KeyS || keys.ArrowDown) { mx -= fx; mz -= fz; }
      if (keys.KeyA || keys.ArrowLeft) { mx -= rx; mz -= rz; }
      if (keys.KeyD || keys.ArrowRight) { mx += rx; mz += rz; }
      const ml = Math.hypot(mx, mz);
      const moving = ml > 0;
      const lastX = px, lastZ = pz;
      // 松键时目标必须是 0: 曾经无条件 lerp 到 walk 速度, 与减速互相打架,
      // 平衡点 0.49 m/s —— 松手后角色永远停不下来
      const target = moving ? (crouch ? SPD_CROUCH : run ? SPD_RUN : SPD_WALK) : 0;
      speedCur = lerp(speedCur, target, 1 - Math.exp((moving ? -9 : -12) * dt));
      if (moving) {
        const step = speedCur * dt;
        if (tryMove(px + mx / ml * step, pz + mz / ml * step)) speedCur *= 1 - Math.min(0.6, 7 * dt);
        walkPhase += step * 2.4;
      }
      if (keys.Space && onGround && !crouch) { vy = JUMP_V; onGround = false; }
      if (!onGround) {
        vy += GRAV * dt;
        jumpOff += vy * dt;
        if (jumpOff <= 0) {
          jumpOff = 0; onGround = true;
          landDip = Math.min(0.11, -vy * 0.016);
          vy = 0;
        }
      }
      eyeH = lerp(eyeH, crouch ? EYE_CROUCH : EYE_STAND, 1 - Math.exp(-12 * dt));
      landDip = lerp(landDip, 0, 1 - Math.exp(-9 * dt));
      const sf = Math.min(1, speedCur / SPD_WALK);
      const bob = moving && onGround ? Math.abs(Math.sin(walkPhase)) * 0.05 * sf : 0;
      const sway = moving && onGround ? Math.sin(walkPhase) * 0.012 * sf : 0;
      const gy = roads.surfaceAt(px, pz) + eyeH + jumpOff + bob - landDip;
      py = onGround ? lerp(py, gy, 1 - Math.exp(-14 * dt)) : gy;
      camera.position.set(px + rx * sway, py, pz + rz * sway);
      viewYaw += wrapA(yawW - viewYaw) * (1 - Math.exp(-16 * dt));
      viewPitch += (pitchW - viewPitch) * (1 - Math.exp(-16 * dt));
      const bt = now * 0.001;
      const idle = 1 - Math.min(1, speedCur / 0.5);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(
        viewPitch + Math.sin(walkPhase * 2) * 0.006 + Math.sin(bt * 1.5) * 0.0022 * idle,
        viewYaw + Math.sin(bt * 1.05) * 0.0016 * idle,
        sway * 0.5);
      player.update(camera, dt, bt, px, pz, viewYaw, viewPitch, px-lastX, pz-lastZ, jumpOff, vy, crouch, landDip);
      const fovT = 68 + 6 * Math.min(1, Math.max(0, (speedCur - SPD_WALK) / (SPD_RUN - SPD_WALK))) - (crouch ? 2 : 0);
      fovCur = lerp(fovCur, fovT, 1 - Math.exp(-5 * dt));
      if (Math.abs(camera.fov - fovCur) > 0.01) { camera.fov = fovCur; camera.updateProjectionMatrix(); }
    } else {
      const speed = (keys.ShiftLeft || keys.ShiftRight ? 800 : 220) * dt;
      fwd.set(-Math.sin(startYaw), 0, -Math.cos(startYaw));
      right.set(-fwd.z, 0, fwd.x);
      if (keys.KeyW) camera.position.addScaledVector(fwd, speed);
      if (keys.KeyS) camera.position.addScaledVector(fwd, -speed);
      if (keys.KeyA) camera.position.addScaledVector(right, -speed);
      if (keys.KeyD) camera.position.addScaledVector(right, speed);
      if (keys.KeyQ) camera.position.y -= speed;
      if (keys.KeyE) camera.position.y += speed;
      const gy = groundY(camera.position.x, camera.position.z) + 2.2;
      if (camera.position.y < gy) camera.position.y = gy;
      camera.rotation.order = 'YXZ';
      camera.rotation.set(flyPitch, startYaw, 0);
    }

    street.update(dt);

    if ((frame++ & 15) === 0) {
      const s = streetAt(mode === 'walk' ? px : camera.position.x, mode === 'walk' ? pz : camera.position.z);
      hudStreet.textContent = s ? '你在: ' + s[0] : '你在: 郊野';
    }
    sky.mesh.position.copy(camera.position);
    // 河名标签按距离放大: 固定世界尺寸的 sprite 在几百米外只有十几个像素, 读不出字
    for (const L of riverLbls) {
      const k = Math.min(12, Math.max(1, camera.position.distanceTo(L.p) / 25));
      L.spr.scale.set(L.w * k, L.h * k, 1);
    }
    const frustum = visibility.update(camera);
    landmarks.update(camera.position, frustum);
    renderer.render(scene, camera);
    // 无头验收要能实时读到传送后的落点, 出生时那一份 stats 不够用(软渲染几 fps 时 16 帧要好几秒)
    poseStat[0] = Math.round(mode === 'walk' ? px : camera.position.x);
    poseStat[1] = Math.round(mode === 'walk' ? pz : camera.position.z);
    poseStat[2] = Math.round(mapZoom);
    // 朝向取相机真实视线: 步行用 viewYaw(带缓动)、飞行用 startYaw, 两条路径都无需分别处理
    if (mapOpen) {
      camera.getWorldDirection(fwd);
      drawMapOverlay(mapCtx, mapCv.width, mapCv.height, worldMap, {
        x: mode === 'walk' ? px : camera.position.x,
        z: mode === 'walk' ? pz : camera.position.z,
        yaw: Math.atan2(-fwd.x, -fwd.z),
      }, mapZoom);
    }
    if (frame === 3) window.__ready = true;
    requestAnimationFrame(tick);
  }

  setMode(params.get('mode') || 'dusk');
  if (params.get('map') === '1') setMap(true);
  if (mode === 'walk') {
    py = roads.surfaceAt(px, pz) + EYE_STAND;
    camera.position.set(px, py, pz);
    camera.rotation.order = 'YXZ';
    camera.rotation.set(pitchW, yawW, 0);
    viewYaw = yawW; viewPitch = pitchW;
  } else {
    camera.rotation.order = 'YXZ';
    camera.rotation.set(flyPitch, startYaw, 0);
  }
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
    if (mapOpen) sizeMap();
  });
  const poseStat = [0, 0, 0];
  window.__stats = {
    player: player.state,
    stream: landmarks.stats,
    west: { fronts: city.fronts.length, props: west.obstacles.length },
    city: osm.buildings.length, roads: roads.stats, street: street.stats, eave: city.eaveMesh.count,
    spawn: [Math.round(px), Math.round(pz), +yawW.toFixed(3)], pose: poseStat,
  };
  console.log('STATS ' + JSON.stringify(window.__stats));
  requestAnimationFrame(tick);
}

main().catch((e) => {
  document.getElementById('lock').textContent = '加载失败: ' + e.message;
  console.error(e);
});
