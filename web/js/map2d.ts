// M 键俯视地图: 静态底图按 1px/m 从 osm.json 烘一次(北向上), 每帧只切玩家窗口并叠 marker/指北/比例尺
// 世界 x 向东、z 向南为正 → 画布 y 向下即北向上, 无需翻轴
// osm 折线顶点长度不一(建筑/道路 [x,y,z], 部分水体 [x,z]), 统一用 Z() 取末位

const MARGIN = 300;
const CORE_C = 120, CORE_MIN = 15; // 120m 格 >=15 栋才算连续城区: 阈值太低村庄(3~9栋)会混进范围
const Z = (q) => q[q.length - 1];

export function makeWorldMap(osm: import("./world.ts").World, content: import("./world.ts").Landmark[]) {
  const cnt = new Map();
  const cen = (b) => {
    let cx = 0, cz = 0;
    for (const q of b.p) { cx += q[0]; cz += Z(q); }
    return [cx / b.p.length, cz / b.p.length];
  };
  for (const b of osm.buildings) {
    const [cx, cz] = cen(b);
    const k = Math.floor(cx / CORE_C) + ',' + Math.floor(cz / CORE_C);
    cnt.set(k, (cnt.get(k) || 0) + 1);
  }
  const core = new Set();
  for (const [k, v] of cnt) {
    if (v < CORE_MIN) continue;
    const [gx, gz] = k.split(',').map(Number);
    for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) core.add((gx + i) + ',' + (gz + j));
  }
  let x0 = Infinity, z0 = Infinity, x1 = -Infinity, z1 = -Infinity;
  const feed = (x, z) => {
    if (x < x0) x0 = x; if (x > x1) x1 = x;
    if (z < z0) z0 = z; if (z > z1) z1 = z;
  };
  // 只取城区建筑定范围: 郊野孤楼会把包围盒拉到整幅 tile, 底图内存爆掉
  for (const b of osm.buildings) {
    const [cx, cz] = cen(b);
    if (!core.has(Math.floor(cx / CORE_C) + ',' + Math.floor(cz / CORE_C))) continue;
    for (const q of b.p) feed(q[0], Z(q));
  }
  x0 -= MARGIN; x1 += MARGIN; z0 -= MARGIN; z1 += MARGIN;
  const W = Math.round(x1 - x0), H = Math.round(z1 - z0);
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  const PX = (x) => x - x0, PY = (z) => z - z0;
  c.fillStyle = '#20242a'; c.fillRect(0, 0, W, H);
  const poly = (p, close) => {
    c.beginPath(); c.moveTo(PX(p[0][0]), PY(Z(p[0])));
    for (const q of p.slice(1)) c.lineTo(PX(q[0]), PY(Z(q)));
    if (close) c.closePath();
  };

  for (const w of osm.waters || []) {
    const p = w.p || [];
    if (p.length < 3) continue;
    poly(p, true); c.fillStyle = '#39628a'; c.fill();
  }
  for (const rv of osm.rivers || []) {
    const L = rv.L || [];
    if (L.length < 2) continue;
    // rivers.L 三元组 = [x, z, 高程]
    c.beginPath(); c.moveTo(PX(L[0][0]), PY(L[0][1]));
    for (const q of L.slice(1)) c.lineTo(PX(q[0]), PY(q[1]));
    c.strokeStyle = '#39628a'; c.lineWidth = Math.max(2, Math.min(10, (rv.w || 30) / 12)); c.stroke();
  }
  c.fillStyle = 'rgba(154,154,146,0.40)';
  for (const b of osm.buildings) {
    const p = b.p;
    if (p.length < 3) continue;
    poly(p, true); c.fill();
  }
  c.lineCap = 'round';
  for (const rd of osm.roads) {
    const p = rd.p || [];
    if (p.length < 2) continue;
    poly(p, false);
    c.strokeStyle = rd.n === '西街' ? '#ff7a00' : (rd.t ?? 9) <= 2 ? '#6a6a64' : '#4c4c47';
    c.lineWidth = rd.n === '西街' ? 5 : (rd.t ?? 9) <= 2 ? 2.4 : 1.2;
    c.stroke();
  }
  c.strokeStyle = '#2e7d4f'; c.lineWidth = 2;
  for (const l of osm.ped || []) {
    const p = l || [];
    if (p.length < 2) continue;
    poly(p, false); c.stroke();
  }
  for (const it of content || []) {
    c.beginPath(); c.arc(PX(it.at[0]), PY(it.at[1]), 6, 0, Math.PI * 2);
    c.fillStyle = '#d22'; c.fill();
    c.strokeStyle = '#fff'; c.lineWidth = 1.5; c.stroke();
  }
  // 传送落点候选: 路段 + 路名, 点击落到离得最近的那条路中央, 不会掉进楼里或河里
  const segs = [];
  for (const rd of osm.roads) {
    const p = rd.p || [];
    for (let i = 1; i < p.length; i++) segs.push([p[i - 1][0], Z(p[i - 1]), p[i][0], Z(p[i]), rd.n || '']);
  }
  for (const l of osm.ped || []) {
    for (let i = 1; i < l.length; i++) segs.push([l[i - 1][0], Z(l[i - 1]), l[i][0], Z(l[i]), '步行街']);
  }
  return { cv, x0, z0, W, H, segs, note: '', view: null };
}

const ZOOM_MIN = 150, ZOOM_MAX = 3000; // 窗口宽(米): 再近底图 1px/m 就糊, 再远整个城区一屏看满
export const clampZoom = (v) => Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, v));
const BAR = [5, 10, 20, 50, 100, 200, 500, 1000, 2000];

// pose = {x, z, yaw}; 窗口永远以玩家为中心, 底图边缘外留底色(钳窗口会让 marker 撒谎)
export function drawMapOverlay(c, W, H, map, pose, zoomM) {
  const ppm = W / zoomM;
  const halfW = W / 2 / ppm, halfH = H / 2 / ppm;
  const cx = pose.x, cz = pose.z;
  c.clearRect(0, 0, W, H);
  c.imageSmoothingEnabled = ppm < 1; // 缩小时不开平滑, 1px 宽的灰路会被抽样直接吃掉
  const sx0 = Math.max(0, cx - halfW - map.x0), sy0 = Math.max(0, cz - halfH - map.z0);
  const sx1 = Math.min(map.W, cx + halfW - map.x0), sy1 = Math.min(map.H, cz + halfH - map.z0);
  const sw = sx1 - sx0, sh = sy1 - sy0;
  if (sw > 0 && sh > 0) {
    c.drawImage(map.cv, sx0, sy0, sw, sh,
      (sx0 + map.x0 - (cx - halfW)) * ppm, (sy0 + map.z0 - (cz - halfH)) * ppm, sw * ppm, sh * ppm);
  }
  map.view = { cx, cz, ppm, halfW, halfH };
  const mx = W / 2, my = H / 2;
  // 视锥: 画布角从 +x 轴顺时针量, 朝向 yaw 的画布角 = -π/2 - yaw
  // 半径取「实际能看清远距离」而不是窗口大小, 否则拉到 3km 时视锥糊成一片盖住全城
  c.beginPath(); c.moveTo(mx, my);
  const a0 = -Math.PI / 2 - pose.yaw, half = 0.62, cr = Math.min(halfH * 0.9, 280 * ppm);
  c.arc(mx, my, cr, a0 - half, a0 + half);
  c.closePath(); c.fillStyle = 'rgba(255,90,60,0.22)'; c.fill();
  // 玩家点
  c.beginPath(); c.arc(mx, my, 6, 0, Math.PI * 2);
  c.fillStyle = '#ff3b30'; c.fill(); c.strokeStyle = '#fff'; c.lineWidth = 2; c.stroke();
  // 指北针 + 比例尺(挑一个条长在 170px 以内的整数距离, 缩放后不会短成一坨)
  c.fillStyle = '#e8e8e2'; c.font = 'bold 14px sans-serif';
  c.fillText('N', 18, 30);
  c.beginPath(); c.moveTo(22, 38); c.lineTo(22, 62); c.strokeStyle = '#e8e8e2'; c.lineWidth = 2; c.stroke();
  let bar = BAR[0];
  for (const L of BAR) if (L * ppm <= 170) bar = L;
  c.fillRect(18, H - 26, bar * ppm, 3);
  c.fillText(bar >= 1000 ? bar / 1000 + 'km' : bar + 'm', 18, H - 32);
  c.textAlign = 'right';
  c.fillText('滚轮缩放 · 点击地图传送', W - 16, 26);
  if (map.note) c.fillText(map.note, W - 16, 46);
  c.textAlign = 'left';
}

// 画布点 → 世界坐标(点击传送用), view 由上一帧 drawMapOverlay 写好
export function mapPoint(map, sx, sy) {
  const v = map.view;
  if (!v) return null;
  return { x: v.cx - v.halfW + sx / v.ppm, z: v.cz - v.halfH + sy / v.ppm };
}

// 离 (x,z) 最近的路中点; bad(x,z) 判该点是否不可站(压在楼上), 优先给可站的, 全无则退回最近
export function nearestPlace(map, x, z, bad) {
  let b1 = Infinity, ok = null, b2 = Infinity, any = null;
  for (const s of map.segs) {
    const dx = s[2] - s[0], dz = s[3] - s[1];
    const t = Math.max(0, Math.min(1, ((x - s[0]) * dx + (z - s[1]) * dz) / (dx * dx + dz * dz || 1)));
    const px = s[0] + dx * t, pz = s[1] + dz * t;
    const d = (x - px) * (x - px) + (z - pz) * (z - pz);
    if (d < b2) { b2 = d; any = { x: px, z: pz, name: s[4] }; }
    if (d < b1 && !(bad && bad(px, pz))) { b1 = d; ok = { x: px, z: pz, name: s[4] }; }
  }
  return ok || any;
}