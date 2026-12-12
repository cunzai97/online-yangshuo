import * as THREE from 'three';
import { makeCollision, findSpawn } from './js/world.ts';
import { openWorld, streamTiles } from './js/tiles.ts';
import { makeGraphics } from './js/graphics.ts';
import { makePhysics } from './js/physics.ts';
import { makeOnline } from './js/online.ts';
import { makePlayer } from './js/player.ts';
import { makeDrive, willFit } from './js/ride.ts';
import { makeVehicles, vehicleHints, type Vehicle } from './js/vehicles.ts';
import { makeVehicleView } from './js/vehicleView.ts';
import { makeProfilePanel, readProfile } from './js/profile.ts';
import { bindControls } from './js/controls.ts';
import { hash, lerp } from './js/util.ts';
import { makeGround, buildTerrain } from './js/terrain.ts';
import { buildCity } from './js/city.ts';
import { shopSites } from './js/shopSites.ts';
import { makeShops } from './js/shops.ts';
import { buildRoads } from './js/roads.ts';
import { buildStreet } from './js/street.ts';
import { buildXijie } from './js/xijie.ts';
import { makeLandmarks } from './js/loader.ts';
import { makeVisibility } from './js/visibility.ts';
import { makeWorldMap, drawMapOverlay, clampZoom, mapPoint, nearestPlace } from './js/map2d.ts';

// 角度差折到 (-π, π], 用于朝向缓动走最短弧
const wrapA = (a) => { a = (a + Math.PI) % (2 * Math.PI); return (a < 0 ? a + 2 * Math.PI : a) - Math.PI; };

declare global {
  interface Window { __ready?: boolean; __stats: Record<string, unknown> }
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

async function main() {
  const lock = document.getElementById('lock');
  const hud = document.getElementById('hud');
  const closeMap = document.getElementById('closeMap');
  const profilePanel = document.querySelector<HTMLDialogElement>('#profile')!;
  const helpPanel = document.querySelector<HTMLDialogElement>('#helpPanel')!;
  const directory = document.querySelector<HTMLDialogElement>('#directory');
  const inPanel = () => profilePanel.open || helpPanel.open || directory.open;
  const { terrain: t, osm, content, worker, manifest } = await openWorld();
  lock.textContent = '正在搭建西街…';
  const ground = makeGround(t);
  const { groundY } = ground;

  const scene = new THREE.Scene();
  // near 不能太小: 24 位深度下 near=0.15 时 500m 外的共面墙就开始闪
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.4, 12000);

  const params = new URLSearchParams(location.search);
  const graphics = makeGraphics(scene, camera, params);
  const { renderer } = graphics;
  document.body.appendChild(renderer.domElement);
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
    release();
    mapOpen = v;
    hud.hidden = v;
    closeMap.hidden = !v;
    mapCv.style.display = v ? 'block' : 'none';
    if (v) {
      worldMap ??= makeWorldMap(osm, content);
      sizeMap();
    }
  };
  closeMap.onclick = () => setMap(false);
  addEventListener('wheel', (e) => {
    if (inPanel() || e.ctrlKey) return;
    if (!mapOpen) {
      if (mode === 'walk') {
        e.preventDefault();
        player.scroll(e.deltaY * (e.deltaMode ? 32 : 1));
        updateHud();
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
    const hit = nearestPlace(worldMap, p.x, p.z, (x, z) => insideBuilding(x,z,R_BODY) || blocked(x,z,R_BODY));
    if (!hit) return;
    if (!park(false)) return;
    stand();
    rooms.reset();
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
    hudStreet.textContent = name;
  });
  const sites = shopSites(osm.buildings);
  const city = buildCity(osm, ground, sites);
  for (const m of [...city.facMeshes, ...city.shpMeshes, ...city.signMeshes]) scene.add(m);
  scene.add(city.roofMesh, city.tileMesh, city.plainMesh, city.acMesh, city.balcMesh, city.railMesh,
    city.awnMesh, city.tankMesh, city.solarMesh, city.shedMesh, city.eaveMesh);

  const roads = buildRoads(osm, ground, insideBuilding);
  const tiles = streamTiles(scene, worker, manifest, roads.detailMaterials, params);
  for (const m of roads.meshes) scene.add(m);
  scene.add(roads.trunkMesh, roads.crownMesh, roads.poleMesh, roads.armMesh, roads.headMesh, roads.glowMesh);

  const street = buildStreet(osm, ground, roads, insideBuilding);
  for (const m of street.meshes) scene.add(m);
  const west = buildXijie(city.fronts, roads, street.poleSpots, insideBuilding);
  for (const mesh of west.meshes) {
    scene.add(mesh);
    visibility.track(mesh, 16, null, 62);
  }
  const R_BODY = 0.38;
  lock.textContent = '正在准备漫游…';
  const walls = osm.buildings.flatMap(b=>sites.find(s=>s.building===b)?.walls ?? [b]);
  const physics = await makePhysics(walls,west.obstacles,roads.surfaceAt,R_BODY);
  const {blocked:insideWall} = makeCollision(walls);
  const { blocked: insideFurniture } = makeCollision(west.obstacles);
  const blocked = (x, z, r) => insideWall(x, z, r) || insideFurniture(x, z, r);

  for (const mesh of [...roads.meshes, ...city.facMeshes, ...city.shpMeshes, city.tileMesh, city.plainMesh, city.roofMesh]) {
    visibility.surface(mesh);
  }
  visibility.lanterns(city.eaveMesh, 0.16, 1, [0.85, 0.10, 0.07]);
  visibility.lanterns(street.lanMesh, 0.27, 0.84, [0.86, 0.10, 0.08]);
  for (const mesh of [
    city.acMesh, city.balcMesh, city.railMesh, city.awnMesh, city.tankMesh, city.solarMesh, city.shedMesh,
    roads.trunkMesh, roads.crownMesh, roads.poleMesh, roads.armMesh, roads.headMesh, roads.glowMesh,
    street.poleMesh,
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

  const outside = new THREE.Group();
  const labels = new THREE.Group();
  for (const obj of [...scene.children]) (obj instanceof THREE.Sprite ? labels : outside).add(obj);
  outside.add(labels);
  scene.add(outside);
  const rooms = makeShops(sites,scene,roads.surfaceAt,city.westMats);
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
    scene.fog.color.set(m.fog[0]); (scene.fog as THREE.FogExp2).density = m.fog[1];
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
  let {x:px, z:pz, yaw:yawW} = findSpawn(osm,blocked);
  let py = 0, pitchW = -.05;
  // 相机朝向向鼠标目标缓动, 转头有重量而不是 1:1 跟手
  let viewYaw = yawW, viewPitch = pitchW;
  let vy = 0, jumpOff = 0, onGround = true, eyeH = EYE_STAND, landDip = 0, fovCur = 68;
  let startYaw = 2.1, flyPitch = -0.15;
  const keys: Record<string, boolean> = {};
  // 返回 true 表示被挡(全挡或沿墙滑), 用来把速度压下去避免贴墙嗡嗡抖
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

  const fleet = makeVehicles(osm.vehicles,blocked);
  const vehicles = makeVehicleView(scene,roads.surfaceAt);
  function move(x:number,z:number,dx:number,dz:number) {
    const result = physics.move(x,z,dx,dz);
    if (fleet.obstructed(x,z,result.x,result.z)) return {x,z,hit:true};
    if (rooms.blocked(result.x,result.z,!!fleet.mounted)) {
      // 沿家具和楼梯边缘滑动，保留 Rapier 已经裁过的位移。
      if (!rooms.blocked(result.x,z,!!fleet.mounted)) return {x:result.x,z,hit:true};
      if (!rooms.blocked(x,result.z,!!fleet.mounted)) return {x,z:result.z,hit:true};
      return {x,z,hit:true};
    }
    return result;
  }
  const hints = vehicleHints(fleet,roads.surfaceAt);
  const online = makeOnline(scene,(x,z)=>rooms.surface(x,z,true),setMode,fleet,rideChanged,notify,rooms.light,stand);
  let profile = readProfile();
  const player = makePlayer(scene,rooms.surface,(x,z,r)=>blocked(x,z,r)||rooms.blocked(x,z,false,true),
    params.get('view') === 'third',profile.outfit);
  const drive = makeDrive();
  let mouseTurn = 0;
  let frame = 0, speedCur = 0, walkPhase = 0, last = performance.now();
  const kmh = document.getElementById('kmh');
  const toast = document.getElementById('toast');
  let fade:number;
  function notify(message:string) {
    clearTimeout(fade);
    toast.textContent = message;
    toast.hidden = false;
    fade = window.setTimeout(()=>{ toast.hidden = true; },2600);
  }
  function updateHud() {
    const {third,ride} = player.state;
    const flying = mode === 'fly';
    document.getElementById('myName').textContent = profile.name;
    document.getElementById('view').textContent = third ? '第三人称' : '第一人称';
    document.getElementById('flight').textContent = flying ? '落地' : '飞行';
    document.querySelector<HTMLButtonElement>('[data-key="KeyF"]').disabled = flying;
    document.getElementById('motion').hidden = ride === 'walk';
    document.getElementById('touchAction').textContent = flying ? '上升' : ride === 'walk' ? '跳跃' : '刹车';
  }
  function resetMotion() {
    drive.reset();
    mouseTurn = speedCur = 0;
    kmh.textContent = '0';
  }
  let seatOrigin:{x:number,z:number,yaw:number,pitch:number}|null = null;
  let seatYaw = 0;
  function stand() {
    if (!seatOrigin) return;
    px=seatOrigin.x; pz=seatOrigin.z; yawW=seatOrigin.yaw; pitchW=seatOrigin.pitch;
    seatOrigin=null;
    player.setSeated(false);
  }
  function sit() {
    if (seatOrigin) { stand(); return; }
    const s = rooms.active;
    if (!s?.furniture || !rooms.stats.seat || !onGround) { notify('靠近店里的座椅再坐下'); return; }
    const seat = s.furniture.seat;
    for (const code of ['KeyW','KeyA','KeyS','KeyD','ArrowUp','ArrowLeft','ArrowDown','ArrowRight']) keys[code]=false;
    seatOrigin = {x:px,z:pz,yaw:yawW,pitch:pitchW};
    [px,pz] = s.at(seat.x,seat.z);
    seatYaw = s.yaw+seat.yaw;
    yawW = seatYaw - (player.state.third ? .82 : .33);
    pitchW = player.state.third ? -.25 : -.22;
    resetMotion();
    player.setSeated(true);
  }
  function visit(slug:string) {
    const shop = rooms.shops.find(s=>s.slug===slug);
    if (!shop || !park(false)) return;
    if (mode==='fly') {
      mode='walk'; player.hide(); eyeH=EYE_STAND;
    }
    stand(); rooms.reset(); resetMotion();
    [px,pz] = shop.at(0,4);
    yawW = viewYaw = shop.yaw;
    pitchW = viewPitch = -.045;
    vy=jumpOff=landDip=0; onGround=true;
    py = roads.surfaceAt(px,pz)+EYE_STAND;
    updateHud();
  }
  const list = document.getElementById('destinations');
  for (const s of rooms.shops) {
    const button=document.createElement('button');
    button.dataset.shop=s.slug;
    button.textContent=s.name;
    button.onclick=()=>{directory.close(); visit(s.slug);};
    list.appendChild(button);
  }
  const roomBar=document.getElementById('shopTools');
  const sitButton=roomBar.querySelector<HTMLButtonElement>('[data-key="KeyE"]');
  const lightButton=roomBar.querySelector<HTMLButtonElement>('[data-key="KeyR"]');
  function updateShopHud() {
    const s = rooms.active;
    roomBar.hidden = !s;
    document.getElementById('guide').style.visibility = s ? 'hidden' : '';
    if (s) {
      const name = s.name+(s.id===3 ? rooms.upstairs ? ' · 二楼' : ' · 一楼' : '');
      if (hudStreet.textContent!==name) hudStreet.textContent=name;
      sitButton.disabled=!rooms.stats.seat && !seatOrigin;
      sitButton.hidden=rooms.upstairs || rooms.stats.height>0;
      const action = seatOrigin ? '起身' : rooms.stats.seat ? '坐下' : '靠近椅子';
      const sitLabel=sitButton.querySelector('span');
      if (sitLabel.textContent!==action) sitLabel.textContent=action;
      const light=s.light?'关灯':'开灯';
      const label=lightButton.querySelector('span');
      if (label.textContent!==light) label.textContent=light;
    }
  }
  function rideChanged(car:Vehicle|null) {
    resetMotion();
    if (car) {
      px = car.x; pz = car.z; yawW = car.yaw;
      viewYaw = yawW; pitchW = -.07;
      vy = jumpOff = landDip = 0; onGround = true;
      player.state.third = true;
      notify((car.kind === 'bike' ? '自行车' : '小电驴') + ' · 空格刹车 · B 停车下车');
    }
    player.setRide(car?.kind ?? 'walk');
    updateHud();
  }
  function park(stepAside:boolean) {
    const car = fleet.mounted;
    if (!car) return true;
    const spot = stepAside && fleet.stepOff(car);
    if (stepAside && !spot) { notify('车旁没有空位，移到开阔处再停车'); return false; }
    if (!online.park(car)) return false;
    if (spot) {
      px = spot.x; pz = spot.z;
      py = roads.surfaceAt(px,pz)+EYE_STAND;
      notify(online.stats.connected ? '已停车，同游的人可以接手' : '已停车，车留在这里');
    }
    return true;
  }
  function interact() {
    if (rooms.active) { notify('请到店外找车'); return; }
    if (mode !== 'walk') { notify('先按 V 落地再骑车'); return; }
    if (fleet.mounted) { park(true); return; }
    if (!onGround) { notify('双脚落地后再上车'); return; }
    fleet.scan(px,pz);
    const v = fleet.nearest;
    if (!v) { notify(hints.directions(px,pz,yawW)); return; }
    if (!willFit(v.x,v.z,v.yaw,physics.move)) { notify('这辆车周围太窄，试试旁边的车'); return; }
    resetMotion();
    online.mount(v,px,pz,yawW);
  }
  const editProfile = makeProfilePanel(renderer, (next,saved) => {
    if (mode === 'walk' && profile.outfit !== next.outfit) player.state.third = true;
    profile = next;
    player.setOutfit(profile.outfit);
    online.setProfile(profile.name,profile.outfit);
    updateHud();
    notify(saved ? '已换好装扮 · ' + profile.name : '本机存储不可用，本次漫游仍可使用');
  });
  online.setProfile(profile.name,profile.outfit);
  if (params.get('cam')) {
    const [a, b, c2, d, e] = params.get('cam').split(',').map(Number);
    px = a; pz = b; mode = 'fly';
    startYaw = d || 0;
    if (e !== undefined && !Number.isNaN(e)) flyPitch = e;
    camera.position.set(a, groundY(a, b) + (c2 || 130), b);
  }
  if (params.get('shop') && !params.get('cam')) visit(params.get('shop'));
  if (params.get('zoom')) mapZoom = clampZoom(Number(params.get('zoom')));

  function look(x:number,y:number) {
    if (mapOpen) return;
    const d = .0022;
    if (mode === 'walk') {
      if (!fleet.mounted) yawW -= x*d;
      else mouseTurn = THREE.MathUtils.clamp(mouseTurn-x*d,-.5,.5);
      pitchW = THREE.MathUtils.clamp(pitchW-y*d,-1.3,1.3);
    } else {
      startYaw -= x*d;
      flyPitch = THREE.MathUtils.clamp(flyPitch-y*d,-1.4,1.4);
    }
  }
  function action(code:string) {
    if (mapOpen) {
      if (code === 'KeyM' || code === 'Escape') setMap(false);
      else keys[code] = false;
      return;
    }
    if (online.waiting && code !== 'KeyL') { keys[code] = false; return; }
    switch (code) {
      case 'KeyJ': release(); directory.showModal(); return;
      case 'KeyE': if (rooms.active) sit(); return;
      case 'KeyR': if (rooms.active) online.roomLight(rooms.active.id,!rooms.active.light); return;
      case 'KeyI': release(); editProfile(profile); return;
      case 'KeyH': release(); helpPanel.showModal(); return;
      case 'KeyL': if (park(true)) online.toggle(); return;
      case 'KeyG': graphics.cycle(); return;
      case 'KeyP': graphics.togglePanel(); return;
      case 'KeyV': toggleMode(); updateHud(); return;
      case 'KeyM': setMap(true); return;
      case 'KeyF':
        if (mode === 'walk') { player.state.third = !player.state.third; updateHud(); }
        return;
      case 'KeyB': interact(); return;
      case 'Time': case 'Digit1': case 'Digit2': case 'Digit3': {
        const times = ['day','dusk','night'];
        setMode(times[code === 'Time' ? (times.indexOf(modeName)+1)%3 : Number(code.slice(-1))-1]);
        online.light(modeName);
        return;
      }
    }
  }
  const release = bindControls(renderer.domElement,keys,action,look,resetMotion);
  function toggleMode() {
    resetMotion();
    if (mode === 'walk') {
      if (rooms.active) { notify('请先走出店铺再起飞'); return; }
      if (!park(true)) return;
      mode = 'fly';
      player.hide();
      camera.position.set(px, groundY(px, pz) + 130, pz);
      startYaw = yawW;
      viewYaw = startYaw; viewPitch = flyPitch;
      vy = 0; jumpOff = 0; onGround = true; landDip = 0;
      fovCur = 68; camera.fov = 68; camera.updateProjectionMatrix();
    } else {
      if (insideBuilding(camera.position.x,camera.position.z,R_BODY) || blocked(camera.position.x,camera.position.z,R_BODY)) {
        notify('下方有建筑或外摆，移到街道上方再落地');
        return;
      }
      const pitch = -.1;
      const yaw = player.prepareLanding(camera.position.x,camera.position.z,startYaw,pitch);
      if (yaw === null) {
        notify('这里放不下第三人称镜头，请移到开阔处再落地');
        return;
      }
      mode = 'walk';
      px = camera.position.x; pz = camera.position.z;
      yawW = yaw; pitchW = pitch;
      viewYaw = yawW; viewPitch = pitchW;
      eyeH = EYE_STAND; vy = 0; jumpOff = 0; onGround = true;
      py = roads.surfaceAt(px, pz) + EYE_STAND;
    }
  }

  const hudStreet = document.getElementById('street');
  const fwd = new THREE.Vector3(), right = new THREE.Vector3();

  function tick(now) {
    // dt 必须钳到 [0, 0.1]: 启动首帧的 rAF 时间戳可能早于 performance.now(),
    // 负 dt 会让 1-exp(-k*dt) 变成大负数, 速度/位置一步就发散到 1e8
    const dt = Math.min(Math.max(now - last, 0) / 1000, 0.1);
    last = now;

    if (mode === 'walk') {
      const riding = fleet.mounted;
      if (seatOrigin && (keys.KeyW||keys.KeyS||keys.KeyA||keys.KeyD||keys.ArrowLeft||keys.ArrowRight||keys.ArrowUp||keys.ArrowDown)) stand();
      const crouch = !seatOrigin && !riding && !!(keys.ControlLeft || keys.KeyC);
      const lastX = px, lastZ = pz;
      const rx = Math.cos(yawW), rz = -Math.sin(yawW);
      if (riding) {
        const step = drive.step(riding.kind,dt,keys,px,pz,yawW,move,mouseTurn);
        mouseTurn = 0;
        fleet.drive(riding,step.x,step.z,step.yaw);
        px = riding.x; pz = riding.z; yawW = riding.yaw;
        speedCur = Math.abs(step.speed);
        const speed = String(Math.round(speedCur*3.6));
        if (kmh.textContent !== speed) kmh.textContent = speed;
      } else if (!online.waiting && !seatOrigin) {
        const run = !!(keys.ShiftLeft || keys.ShiftRight);
        const forward = +!!(keys.KeyW || keys.ArrowUp) - +!!(keys.KeyS || keys.ArrowDown);
        const side = +!!(keys.KeyD || keys.ArrowRight) - +!!(keys.KeyA || keys.ArrowLeft);
        const ml = Math.hypot(forward,side);
        const target = ml ? (crouch ? SPD_CROUCH : run ? SPD_RUN : SPD_WALK) : 0;
        speedCur = lerp(speedCur, target, 1 - Math.exp((ml ? -9 : -12) * dt));
        if (ml) {
          const step = speedCur * dt / ml;
          const next = move(px,pz,(forward*rz+side*rx)*step,(-forward*rx+side*rz)*step);
          px = next.x; pz = next.z;
          if (next.hit) speedCur *= 1 - Math.min(0.6,7*dt);
          walkPhase += ml * step * 2.4;
        }
        if (keys.Space && onGround && !crouch && !rooms.active) { vy = JUMP_V; onGround = false; }
      }
      const previous = rooms.active;
      rooms.sync(px,pz,true);
      if (previous!==rooms.active || player.state.indoor!==!!rooms.active) {
        player.setIndoor(!!rooms.active);
        camera.near=rooms.active ? .09 : .4;
        camera.updateProjectionMatrix();
        if (!rooms.active) hudStreet.textContent=streetAt(px,pz)||'西街';
        if (rooms.active?.id===3) notify('花间客栈 · 左侧楼梯通往二楼客房');
      }
      const moving = !riding && (px !== lastX || pz !== lastZ);
      if (!onGround) {
        vy += GRAV * dt;
        jumpOff += vy * dt;
        if (jumpOff <= 0) {
          jumpOff = 0; onGround = true;
          landDip = Math.min(0.11, -vy * 0.016);
          vy = 0;
        }
      }
      eyeH = lerp(eyeH, seatOrigin ? 1.31 : crouch ? EYE_CROUCH : EYE_STAND, 1 - Math.exp(-12 * dt));
      landDip = lerp(landDip, 0, 1 - Math.exp(-9 * dt));
      const sf = Math.min(1, speedCur / SPD_WALK);
      const bob = moving && onGround ? Math.abs(Math.sin(walkPhase)) * 0.05 * sf : 0;
      const sway = moving && onGround ? Math.sin(walkPhase) * 0.012 * sf : 0;
      const gy = rooms.surface(px,pz) + eyeH + jumpOff + bob - landDip;
      py = onGround ? lerp(py, gy, 1 - Math.exp(-14 * dt)) : gy;
      camera.position.set(px + rx * sway, py, pz + rz * sway);
      viewYaw += wrapA(yawW - viewYaw) * (1 - Math.exp(-16 * dt));
      viewPitch += (pitchW - viewPitch) * (1 - Math.exp(-16 * dt));
      const bt = now * 0.001;
      const idle = 1 - Math.min(1, speedCur / 0.5);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(
        viewPitch + Math.sin(walkPhase * 2) * (riding ? 0 : 0.006) + Math.sin(bt * 1.5) * 0.0022 * idle,
        viewYaw + Math.sin(bt * 1.05) * 0.0016 * idle,
        sway * 0.5);
      player.update(camera, dt, bt, px, pz, viewYaw, viewPitch, px-lastX, pz-lastZ, jumpOff, vy, crouch, landDip, seatOrigin ? seatYaw : yawW, riding?.pedal);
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
      if (keys.KeyE || keys.Space) camera.position.y += speed;
      const gy = groundY(camera.position.x, camera.position.z) + 2.2;
      if (camera.position.y < gy) camera.position.y = gy;
      camera.rotation.order = 'YXZ';
      camera.rotation.set(flyPitch, startYaw, 0);
    }

    if (mode==='fly') rooms.sync(px,pz,false);
    online.update(px,rooms.surface(px,pz)+jumpOff,pz,seatOrigin ? seatYaw : fleet.mounted ? yawW : viewYaw,
      mode==='walk',dt,!!seatOrigin);
    // 弹窗仅在换装和旋转时单独画人物，保留最后一帧街景和房间的实时同步。
    if (inPanel() && frame >= 3) {
      graphics.pause();
      requestAnimationFrame(tick);
      return;
    }
    street.update(dt);

    if ((frame++ & 15) === 0 && !rooms.active) {
      const s = streetAt(mode === 'walk' ? px : camera.position.x, mode === 'walk' ? pz : camera.position.z);
      hudStreet.textContent = s || '郊野';
    }
    sky.mesh.position.copy(camera.position);
    // 河名标签按距离放大: 固定世界尺寸的 sprite 在几百米外只有十几个像素, 读不出字
    for (const L of riverLbls) {
      const k = Math.min(12, Math.max(1, camera.position.distanceTo(L.p) / 25));
      L.spr.scale.set(L.w * k, L.h * k, 1);
    }
    const frustum = visibility.update(camera);
    rooms.update(camera,frustum,dt,modeName,px,pz,mode==='walk' && !fleet.mounted,online.atDoor);
    outside.visible=rooms.stats.outside;
    labels.visible=!rooms.active;
    updateShopHud();
    fleet.scan(px,pz);
    hints.update(camera,mode === 'walk' && !rooms.active,online.waiting);
    vehicles.update(fleet.all,camera,player.state.visible ? null : fleet.mounted?.id ?? null,frustum);
    landmarks.update(camera.position, frustum);
    tiles.update(camera.position);
    if (!mapOpen || frame <= 3) graphics.draw();
    else graphics.pause();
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
    if (frame === 3) {
      lock.hidden = true;
      hud.hidden = mapOpen;
      window.__ready = true;
      online.joinSelected();
    }
    requestAnimationFrame(tick);
  }

  setMode(params.get('mode') || 'dusk');
  updateHud();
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
    graphics.resize();
    if (mapOpen) sizeMap();
  });
  const poseStat = [0, 0, 0];
  window.__stats = {
    player: player.state, vehicles: fleet.stats, shops:rooms.stats,
    stream: landmarks.stats, tiles: tiles.stats, graphics: graphics.stats, physics: physics.stats, online: online.stats,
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
