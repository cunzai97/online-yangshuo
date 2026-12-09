import * as THREE from 'three';

// ================= 坐标: x 东, y 上, z 南(正). 原点 110.45E/24.75N =================
const PITCH = 3.5, FLOORH = 3.2, SHOPH = 3.6;
const hash = (n) => { let x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const lerp = (a, b, t) => a + (b - a) * t;

async function loadJSON(p) {
  const r = await fetch(p);
  if (!r.ok) throw new Error(p + ' ' + r.status);
  return r.json();
}

// ================= 程序化贴图工厂 =================
function facadeTextures(i) {
  // 一个模块 = PITCH 宽 x FLOORH 高, px/m = 64
  const S = 64, W = Math.round(PITCH * S), H = Math.round(FLOORH * S);
  const day = document.createElement('canvas'); day.width = W; day.height = H;
  const night = document.createElement('canvas'); night.width = W; night.height = H;
  const d = day.getContext('2d'), n = night.getContext('2d');
  const wallCols = ['#d9cdb4', '#c9cdcb', '#dcbeb2', '#e8e5dd', '#cdb391', '#b9bfc4', '#d4c3a5', '#c6b7a6'];
  const base = wallCols[i % wallCols.length];
  for (const c of [d, n]) {
    c.fillStyle = base; c.fillRect(0, 0, W, H);
    // 瓷砖缝
    c.strokeStyle = 'rgba(0,0,0,0.07)'; c.lineWidth = 1;
    for (let y = 0; y < H; y += 0.62 * S) { c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    for (let x = 0; x < W; x += 0.62 * S) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); }
    // 污渍
    const rnd = (k) => hash(i * 31 + k * 7.7);
    for (let k = 0; k < 5; k++) {
      const x = rnd(k) * W, y = H * (0.55 + rnd(k + 9) * 0.45), r = (6 + rnd(k + 4) * 16);
      c.fillStyle = `rgba(60,55,45,${0.05 + rnd(k + 2) * 0.07})`;
      c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
    }
  }
  // 窗户: 每模块两扇
  const winW = 1.15 * S, winH = 1.45 * S, sill = 0.85 * S;
  for (let wi = 0; wi < 2; wi++) {
    const wx = (PITCH / 4 + wi * PITCH / 2) * S - winW / 2;
    // 窗洞阴影
    d.fillStyle = 'rgba(0,0,0,0.30)'; d.fillRect(wx - 3, sill - 3, winW + 6, winH + 6);
    n.fillStyle = 'rgba(0,0,0,0.30)'; n.fillRect(wx - 3, sill - 3, winW + 6, winH + 6);
    // 铝合金框 + 玻璃
    const g1 = d.createLinearGradient(wx, sill, wx + winW, sill + winH);
    g1.addColorStop(0, '#31434f'); g1.addColorStop(0.5, '#4e6b7a'); g1.addColorStop(1, '#26343d');
    d.fillStyle = g1; d.fillRect(wx, sill, winW, winH);
    d.strokeStyle = '#9aa0a6'; d.lineWidth = 2.5;
    d.strokeRect(wx, sill, winW, winH);
    d.beginPath(); d.moveTo(wx + winW / 2, sill); d.lineTo(wx + winW / 2, sill + winH); d.stroke();
    // 防盗网(一半概率)
    if (hash(i * 13 + wi * 5) > 0.5) {
      d.strokeStyle = 'rgba(150,150,150,0.75)'; d.lineWidth = 1.5;
      for (let x = wx + 4; x < wx + winW; x += 7) { d.beginPath(); d.moveTo(x, sill); d.lineTo(x, sill + winH); d.stroke(); }
    }
    // 夜景: 亮灯窗
    const lit = hash(i * 71 + wi * 19) > 0.42;
    if (lit) {
      const warm = hash(i * 3 + wi) > 0.3 ? 'rgba(255,196,110,1)' : 'rgba(160,210,255,1)';
      n.fillStyle = warm; n.fillRect(wx + 2, sill + 2, winW - 4, winH - 4);
    } else {
      n.fillStyle = '#0a0e12'; n.fillRect(wx + 2, sill + 2, winW - 4, winH - 4);
    }
    n.strokeStyle = '#555b60'; n.lineWidth = 2; n.strokeRect(wx, sill, winW, winH);
  }
  const mk = (cv) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    return t;
  };
  return { day: mk(day), night: mk(night) };
}

const SHOPS_A = ['阿婆', '旺角', '漓江', '山水', '桂海', '西街', '月亮', '刘三姐', '桂林', '好人家', '老兵', '小厨娘'];
const SHOPS_B = ['啤酒鱼', '桂林米粉', '螺蛳粉', '老友粉', '奶茶', '烤鱼', '酸嘢', '咖啡', '特产', '客栈', '民宿', '豆浆油条', '海鲜排档', '旅拍'];
const SHOP_BG = ['#c2392b', '#1e6b3a', '#2b4ea0', '#d9a520', '#7a3b8a', '#b3541e', '#246b6b', '#8c1f3d'];

function shopTextures(i) {
  const S = 48, W = Math.round(6 * S), H = Math.round(3.6 * S); // 6m 门面 x 3.6m
  const day = document.createElement('canvas'); day.width = W; day.height = H;
  const night = document.createElement('canvas'); night.width = W; night.height = H;
  const d = day.getContext('2d'), n = night.getContext('2d');
  const bg = SHOP_BG[i % SHOP_BG.length];
  const name = SHOPS_A[(i * 5 + 3) % SHOPS_A.length] + SHOPS_B[(i * 7 + 1) % SHOPS_B.length];
  const signH = 1.35 * S;
  for (const c of [d, n]) {
    // 门脸
    c.fillStyle = '#20262b'; c.fillRect(0, 0, W, H);
    // 招牌底
    c.fillStyle = bg; c.fillRect(0, 0, W, signH);
    c.fillStyle = 'rgba(0,0,0,0.18)'; c.fillRect(0, signH - 5, W, 5);
  }
  // 招牌字
  const fs = name.length > 4 ? 26 : 34;
  for (const [c, fg] of [[d, '#f5e9c8'], [n, '#fff8e0']]) {
    c.font = `bold ${fs}px system-ui, sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(name, W / 2, signH / 2 + 1);
  }
  // 白天玻璃
  const g = d.createLinearGradient(0, signH, 0, H);
  g.addColorStop(0, '#33424d'); g.addColorStop(1, '#1c262e');
  d.fillStyle = g; d.fillRect(6, signH + 6, W - 12, H - signH - 10);
  d.strokeStyle = '#8d9296'; d.lineWidth = 2;
  d.strokeRect(6, signH + 6, W - 12, H - signH - 10);
  d.beginPath(); d.moveTo(W * 0.5, signH + 6); d.lineTo(W * 0.5, H - 4); d.stroke();
  // 夜间: 店内透光
  n.fillStyle = '#0a0d10'; n.fillRect(0, signH, W, H - signH);
  const g2 = n.createLinearGradient(0, signH, 0, H);
  g2.addColorStop(0, 'rgba(255,214,140,0.95)'); g2.addColorStop(1, 'rgba(255,170,80,0.55)');
  n.fillStyle = g2; n.fillRect(10, signH + 10, W - 20, H - signH - 16);
  n.fillStyle = 'rgba(60,40,20,0.5)'; // 人影/货架剪影
  n.fillRect(W * 0.18, signH + 26, 16, H - signH - 44);
  n.fillRect(W * 0.68, signH + 30, 20, H - signH - 50);
  const mk = (cv) => {
    const t = new THREE.CanvasTexture(cv);
    t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { day: mk(day), night: mk(night) };
}

function cobbleTexture() {
  const W = 512, H = 512;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#6b6860'; c.fillRect(0, 0, W, H);
  const tw = 58, th = 30;
  for (let r = 0; r < H / th + 1; r++) {
    const off = r % 2 ? tw / 2 : 0;
    for (let x = -tw; x < W + tw; x += tw) {
      const px = x + off, py = r * th;
      const v = hash(r * 31 + x * 7);
      const g = Math.floor(88 + v * 34);
      c.fillStyle = `rgb(${g},${g - 2},${g - 7})`;
      c.fillRect(px + 1.5, py + 1.5, tw - 3, th - 3);
      c.strokeStyle = 'rgba(30,28,25,0.5)'; c.lineWidth = 1;
      c.strokeRect(px + 1.5, py + 1.5, tw - 3, th - 3);
    }
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function asphaltTexture() {
  const W = 1024, H = 128; // 20m x 路宽
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const c = cv.getContext('2d');
  c.fillStyle = '#43454b'; c.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const a = hash(i) * 0.16;
    c.fillStyle = hash(i + 1) > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.6})`;
    c.fillRect(hash(i * 2) * W, hash(i * 3) * H, 2 + hash(i * 5) * 3, 2 + hash(i * 7) * 2);
  }
  // 中心黄虚线 (国标: 2m划/4m空)
  c.fillStyle = '#d8b23a';
  for (let x = 0; x < W; x += 307) c.fillRect(x, H / 2 - 2.5, 102, 5);
  // 白色边线
  c.fillStyle = 'rgba(235,235,230,0.85)';
  c.fillRect(0, 5, W, 4); c.fillRect(0, H - 9, W, 4);
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function roofTexture() {
  const cv = document.createElement('canvas'); cv.width = 256; cv.height = 256;
  const c = cv.getContext('2d');
  c.fillStyle = '#8b8e90'; c.fillRect(0, 0, 256, 256);
  c.strokeStyle = 'rgba(0,0,0,0.18)'; c.lineWidth = 2;
  for (let x = 0; x <= 256; x += 64) { c.beginPath(); c.moveTo(x, 0); c.lineTo(x, 256); c.stroke(); }
  for (let y = 0; y <= 256; y += 64) { c.beginPath(); c.moveTo(0, y); c.lineTo(256, y); c.stroke(); }
  for (let i = 0; i < 30; i++) {
    c.fillStyle = `rgba(40,40,40,${0.04 + hash(i + 77) * 0.08})`;
    c.beginPath(); c.arc(hash(i * 3) * 256, hash(i * 5) * 256, 6 + hash(i) * 26, 0, 7); c.fill();
  }
  const t = new THREE.CanvasTexture(cv);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ================= 高度采样 =================
function makeHeightSampler(t) {
  const { cols, rows, h, size_m } = t;
  const dx = size_m.x / (cols - 1), dz = size_m.z / (rows - 1);
  return (x, z) => {
    let ci = Math.round(x / dx), r = Math.round((z + size_m.z) / dz);
    ci = Math.max(0, Math.min(cols - 1, ci));
    r = Math.max(0, Math.min(rows - 1, r));
    return h[r * cols + ci];
  };
}

// ================= 城市(建筑) =================
const FAC_MAT_COUNT = 8, SHOP_MAT_COUNT = 8;

function buildCity(osm) {
  const fac = Array.from({ length: FAC_MAT_COUNT }, () => ({ pos: [], uv: [], nor: [] }));
  const shp = Array.from({ length: SHOP_MAT_COUNT }, () => ({ pos: [], uv: [], nor: [] }));
  const roof = { pos: [], uv: [], nor: [] };
  const ac = [], balc = [], tanks = [], solars = [];

  for (let bi = 0; bi < osm.buildings.length; bi++) {
    const b = osm.buildings[bi];
    const poly = b.p, n = poly.length;
    if (n < 3) continue;
    const style = Math.floor(hash(bi * 1.37) * FAC_MAT_COUNT);
    const shopIdx = Math.floor(hash(bi * 2.91 + 5) * SHOP_MAT_COUNT);
    const uoff = Math.floor(hash(bi * 3.7) * 3);
    const y0 = b.y, top = b.y + b.h;
    // 质心 (决定外法线方向)
    let mx = 0, mz = 0;
    for (const [x, z] of poly) { mx += x / n; mz += z / n; }
    // 周长累计
    let dist = 0;
    const shop = b.shop === 1 && b.h >= SHOPH + 2;
    for (let i = 0; i < n; i++) {
      const [ax, az] = poly[i], [bx2, bz2] = poly[(i + 1) % n];
      const dx = bx2 - ax, dz = bz2 - az;
      const len = Math.hypot(dx, dz);
      if (len > 0.5) {
        let nx = dz / len, nz = -dx / len;
        // 外法线: 边中点减质心与法线点积定号
        const px = (ax + bx2) / 2 - mx, pz = (az + bz2) / 2 - mz;
        if (nx * px + nz * pz < 0) { nx = -nx; nz = -nz; }
        const u0 = dist / PITCH + uoff, u1 = (dist + len) / PITCH + uoff;
        // 从街面看 u 向右时文字才不镜像: d·r<0 则翻转 u
        const mir = (dx * nz - dz * nx) / len < 0;
        const ua = mir ? u1 : u0, ub = mir ? u0 : u1;
        // 立面(地上部分) —— 底部必须锚定在建筑基底高程 b.y, 不是绝对 0!
        const fy = b.y + (shop ? SHOPH : 0);
        const bag = fac[style];
        const put = (x, y, z, u, v) => {
          bag.pos.push(x, y, z); bag.uv.push(u, v); bag.nor.push(nx, 0, nz);
        };
        const vB = (fy - b.y) / FLOORH, vT = (top - b.y) / FLOORH;
        put(ax, fy, az, ua, vB);
        put(bx2, top, bz2, ub, vT);
        put(bx2, fy, bz2, ub, vB);
        put(ax, fy, az, ua, vB);
        put(ax, top, az, ua, vT);
        put(bx2, top, bz2, ub, vT);
        // 商铺带
        if (shop) {
          const s = shp[shopIdx];
          // 每面招牌独立 0..1 UV, 不按世界长度重复 —— 杜绝摩尔纹竖条
          const suA = mir ? 1 : 0, suB = mir ? 0 : 1;
          const putS = (x, yy, z, u, v) => { s.pos.push(x, yy, z); s.uv.push(u, v); s.nor.push(nx, 0, nz); };
          putS(ax, y0, az, suA, 0);
          putS(bx2, y0 + SHOPH, bz2, suB, 1);
          putS(bx2, y0, bz2, suB, 0);
          putS(ax, y0, az, suA, 0);
          putS(ax, y0 + SHOPH, az, suA, 1);
          putS(bx2, y0 + SHOPH, bz2, suB, 1);
        }
        // 空调外机 + 阳台
        const floors = Math.floor((top - fy) / FLOORH);
        for (let f = 0; f < floors; f++) {
          if ((bi + f) % 3 === 0) {
            const yy = fy + f * FLOORH + 2.15;
            const cx2 = (ax + bx2) / 2 + nx * 0.14, cz2 = (az + bz2) / 2 + nz * 0.14;
            ac.push([cx2, yy, cz2, Math.atan2(nx, nz)]);
          }
          if (shop && f === 0 && hash(bi * 11 + i) > 0.62) {
            // 阳台(二层挑出)
            const yy = fy + 0.15;
            const cx2 = (ax + bx2) / 2 + nx * 0.42, cz2 = (az + bz2) / 2 + nz * 0.42;
            balc.push([cx2, yy, cz2, Math.atan2(nx, nz), Math.min(len * 0.7, 2.6)]);
          }
        }
      }
      dist += len;
    }
    // 屋顶扇形
    let area = 0;
    for (let i = 0; i < n; i++) {
      const [ax, az] = poly[i], [bx2, bz2] = poly[(i + 1) % n];
      area += ax * bz2 - bx2 * az;
    }
    // ---- 屋顶造型: 平顶女儿墙 / 双坡瓦顶 / 顶棚退台 ----
    const rh = hash(bi * 53 + 7);
    const isSmall = area < 160 && b.h < 12;
    const gable = isSmall && rh < 0.55;      // 小楼双坡顶
    const parapet = !gable && rh < 0.75;     // 平顶加女儿墙
    const e1x = poly[1][0] - poly[0][0], e1z = poly[1][1] - poly[0][1];
    const nyUp = e1z * (mx - poly[0][0]) - e1x * (mz - poly[0][1]);
    const rev = nyUp < 0;
    const tri = (p1, p2, p3, u1, u2, u3) => {
      if (!rev) roof.pos.push(...p1, ...p2, ...p3);
      else roof.pos.push(...p3, ...p2, ...p1);
      roof.uv.push(...u1, ...u2, ...u3);
      roof.nor.push(0, 1, 0, 0, 1, 0, 0, 1, 0);
    };
    if (!gable) {
      // 平屋顶扇形
      for (let i = 0; i < n; i++) {
        const [ax, az] = poly[i], [bx2, bz2] = poly[(i + 1) % n];
        tri([ax, top, az], [bx2, top, bz2], [mx, top, mz],
            [ax / 8, az / 8], [bx2 / 8, bz2 / 8], [mx / 8, mz / 8]);
      }
      // 女儿墙: 沿每条边立 0.7m 矮墙(外侧)
      if (parapet && area > 40) {
        const ph = 0.7;
        for (let i = 0; i < n; i++) {
          const [ax, az] = poly[i], [bx2, bz2] = poly[(i + 1) % n];
          const ex = bx2 - ax, ez = bz2 - az, el = Math.hypot(ex, ez) || 1;
          const px = ez / el, pz = -ex / el; // 外法线(近似, 与立面一致)
          const ox = (ax + bx2) / 2 - mx, oz = (az + bz2) / 2 - mz;
          const s = px * ox + pz * oz < 0 ? -1 : 1;
          const wx = ax + px * 0.12 * s, wz = az + pz * 0.12 * s;
          const wx2 = bx2 + px * 0.12 * s, wz2 = bz2 + pz * 0.12 * s;
          // 墙外侧两面(法线水平)
          roof.pos.push(wx, top, wz, wx2, top, wz2, wx2, top + ph, wz2,
                        wx, top, wz, wx2, top + ph, wz2, wx, top + ph, wz);
          const wallN = [px * s, 0, pz * s];
          for (let k = 0; k < 6; k++) roof.nor.push(...wallN);
          for (let k = 0; k < 6; k++) roof.uv.push(k % 2, k > 2 ? 1 : 0);
        }
      }
    } else {
      // 双坡瓦顶: 沿建筑包围盒长轴起脊
      let bx0 = 1e9, bx1 = -1e9, bz0 = 1e9, bz1 = -1e9;
      for (const [x, z] of poly) { bx0 = Math.min(bx0, x); bx1 = Math.max(bx1, x); bz0 = Math.min(bz0, z); bz1 = Math.max(bz1, z); }
      const alongX = (bx1 - bx0) >= (bz1 - bz0);
      const ridge = 1.6 + hash(bi * 59) * 1.2;
      if (alongX) {
        const rz = (bz0 + bz1) / 2;
        // 两个斜面
        roof.pos.push(bx0, top, bz0, bx1, top, bz0, bx1, top + ridge, rz,
                      bx0, top, bz0, bx1, top + ridge, rz, bx0, top + ridge, rz);
        roof.pos.push(bx0, top + ridge, rz, bx1, top + ridge, rz, bx1, top, bz1,
                      bx0, top + ridge, rz, bx1, top, bz1, bx0, top, bz1);
        // 两端山墙三角
        roof.pos.push(bx0, top, bz0, bx0, top + ridge, rz, bx0, top, bz1);
        roof.pos.push(bx1, top, bz0, bx1, top, bz1, bx1, top + ridge, rz);
      } else {
        const rx = (bx0 + bx1) / 2;
        roof.pos.push(bx0, top, bz0, rx, top + ridge, bz0, rx, top + ridge, bz1,
                      bx0, top, bz0, rx, top + ridge, bz1, bx0, top, bz1);
        roof.pos.push(rx, top + ridge, bz0, bx1, top, bz0, bx1, top, bz1,
                      rx, top + ridge, bz0, bx1, top, bz1, rx, top + ridge, bz1);
        roof.pos.push(bx0, top, bz0, bx0, top, bz1, rx, top + ridge, bz1);
        roof.pos.push(bx1, top, bz0, rx, top + ridge, bz0, bx1, top, bz1);
      }
      const vn = roof.pos.length / 3 - (alongX ? 14 : 14);
      for (let k = vn; k < roof.pos.length / 3; k++) roof.nor.push(0, 0.35, 0.94);
      for (let k = roof.uv.length / 2; k < roof.pos.length / 3; k++) roof.uv.push(0.5, 0.5);
    }
    // 屋顶物件(仅平顶)
    if (!gable && area > 55) {
      if (hash(bi * 17) > 0.45) {
        const ang = hash(bi * 23) * 6.28, rad = Math.min(Math.sqrt(area), 12) * 0.28 * hash(bi * 29);
        tanks.push([mx + Math.cos(ang) * rad, top + 0.55, mz + Math.sin(ang) * rad]);
      }
      if (hash(bi * 31) > 0.62) {
        const ang = hash(bi * 37) * 6.28, rad = Math.min(Math.sqrt(area), 12) * 0.3 * hash(bi * 41);
        solars.push([mx + Math.cos(ang) * rad, top + 0.35, mz + Math.sin(ang) * rad, hash(bi * 43) * 3.1]);
      }
    }
  }

  const mkMesh = (bag, mat, autoNormals = false) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bag.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(bag.uv, 2));
    if (autoNormals) g.computeVertexNormals();
    else g.setAttribute('normal', new THREE.Float32BufferAttribute(bag.nor, 3));
    return new THREE.Mesh(g, mat);
  };
  const facMats = [], shpMats = [];
  const facMeshes = [], shpMeshes = [];
  for (let i = 0; i < FAC_MAT_COUNT; i++) {
    const tx = facadeTextures(i);
    const m = new THREE.MeshStandardMaterial({
      map: tx.day, roughness: 0.85, side: THREE.DoubleSide,
      emissiveMap: tx.night, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0,
    });
    m.userData = { day: tx.day, night: tx.night, isFacade: true };
    facMats.push(m);
    if (fac[i].pos.length) facMeshes.push(mkMesh(fac[i], m));
  }
  for (let i = 0; i < SHOP_MAT_COUNT; i++) {
    const tx = shopTextures(i);
    const m = new THREE.MeshStandardMaterial({
      map: tx.day, roughness: 0.6, side: THREE.DoubleSide,
      emissiveMap: tx.night, emissive: new THREE.Color(1, 1, 1), emissiveIntensity: 0,
    });
    shpMats.push(m);
    if (shp[i].pos.length) shpMeshes.push(mkMesh(shp[i], m));
  }
  const roofMesh = mkMesh(roof, new THREE.MeshStandardMaterial({ map: roofTexture(), roughness: 1, side: THREE.DoubleSide }), true);

  // Instanced 小件
  const mkInst = (geo, mat, list, fn) => {
    const im = new THREE.InstancedMesh(geo, mat, list.length);
    const mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0);
    list.forEach((it, i2) => { fn(mtx, q, up, it, i2); im.setMatrixAt(i2, mtx); });
    im.instanceMatrix.needsUpdate = true;
    return im;
  };
  const acMesh = mkInst(new THREE.BoxGeometry(0.62, 0.52, 0.24),
    new THREE.MeshStandardMaterial({ color: 0xc4c8c6, roughness: 0.9 }), ac,
    (mtx, q, up, [x, y, z, az]) => { q.setFromAxisAngle(up, az); mtx.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1)); });
  const balcMesh = mkInst(new THREE.BoxGeometry(1, 0.14, 0.9),
    new THREE.MeshStandardMaterial({ color: 0xb8b4aa, roughness: 0.95 }), balc,
    (mtx, q, up, [x, y, z, az, w]) => { q.setFromAxisAngle(up, az); mtx.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(w, 1, 1)); });
  const tankMesh = mkInst(new THREE.CylinderGeometry(0.75, 0.75, 1.15, 8),
    new THREE.MeshStandardMaterial({ color: 0x9fa4a8, roughness: 0.55, metalness: 0.4 }), tanks,
    (mtx, q, up, [x, y, z]) => { mtx.compose(new THREE.Vector3(x, y, z), new THREE.Quaternion(), new THREE.Vector3(1, 1, 1)); });
  const solarMesh = mkInst(new THREE.BoxGeometry(1.5, 0.06, 2.2),
    new THREE.MeshStandardMaterial({ color: 0x2c3e66, roughness: 0.3, metalness: 0.5 }), solars,
    (mtx, q, up, [x, y, z, az]) => {
      const euler = new THREE.Euler(-0.5, az, 0, 'YXZ');
      q.setFromEuler(euler);
      mtx.compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(1, 1, 1));
    });
  return { facMeshes, shpMeshes, roofMesh, acMesh, balcMesh, tankMesh, solarMesh, facMats, shpMats };
}

// ================= 路网 =================
const PAVED = { motorway: [0.9, 14], trunk: [0.9, 12], primary: [0.8, 10], secondary: [0.8, 8], tertiary: [0.7, 7], unclassified: [0.7, 5.5], residential: [0.7, 5], living_street: [0.7, 4.5] };
const MINORC = { pedestrian: [0x7a766c, 0.62], service: [0x6f6f78, 0.6], track: [0x8a7d62, 0.6], path: [0x9a8d72, 0.5], footway: [0x9a8d72, 0.5], steps: [0x9a8d72, 0.5], cycleway: [0x9a8d72, 0.5] };

function edgeVert(bag, x, y, z, u, v) {
  bag.pos.push(x, y, z); bag.uv.push(u, v);
}

function buildRoads(osm, sampleY) {
  const paved = { pos: [], uv: [] };
  const walk = { pos: [], uv: [] };   // 人行道
  const minorByColor = new Map();
  const lamps = [], streetTrees = [], lampsPool = [];

  const stripGeo = { pos: [], uv: [], idx: [] };
  const stripWalk = { pos: [], uv: [], idx: [] };
  const minorGeo = { pos: [], uv: [], idx: [] };
  const pedGeo = { pos: [], uv: [], idx: [] };       // 步行街石板

  const addStrip = (bag, pts, w, lift, side) => {
    const n = pts.length;
    let acc = 0; const us = [0];
    for (let i = 1; i < n; i++) {
      acc += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][2] - pts[i - 1][2]);
      us.push(acc / 20);
    }
    const base = bag.pos.length / 3;
    for (let i = 0; i < n; i++) {
      const [x, y, z] = pts[i];
      let dx = 0, dz = 0;
      if (i > 0) { dx += x - pts[i - 1][0]; dz += pts[i][2] - pts[i - 1][2]; }
      if (i < n - 1) { dx += pts[i + 1][0] - x; dz += pts[i + 1][2] - z; }
      const len = Math.hypot(dx, dz) || 1;
      const nx = -dz / len, nz = dx / len;
      const gy = sampleY(x, z) + lift;
      if (side === 0) {
        const hw = w / 2;
        bag.pos.push(x + nx * hw, gy, z + nz * hw, x - nx * hw, gy, z - nz * hw);
      } else {
        // 人行道: 位于 +side 一侧外侧
        const c1 = w / 2 + 0.15, c2 = c1 + 2.5;
        const s = side;
        bag.pos.push(x + nx * c1 * s, gy + 0.12, z + nz * c1 * s, x + nx * c2 * s, gy + 0.12, z + nz * c2 * s);
      }
      bag.uv.push(us[i], 0, us[i], 1);
    }
    for (let i = 0; i < n - 1; i++) {
      const a = base + i * 2;
      bag.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  };

  for (const rd of osm.roads) {
    const pc = PAVED[rd.c], mc = MINORC[rd.c];
    if (pc) {
      addStrip(stripGeo, rd.p, rd.w, pc[0], 0);
      if (rd.w >= 7 || rd.c === 'pedestrian') {
        if (rd.w >= 7) {
        addStrip(stripWalk, rd.p, rd.w, pc[0] + 0.12, 1);
        addStrip(stripWalk, rd.p, rd.w, pc[0] + 0.12, -1);
        // 路灯 + 行道树
        let acc = 0;
        for (let i = 1; i < rd.p.length; i++) {
          const [x0, y0, z0] = rd.p[i - 1], [x1, y1, z1] = rd.p[i];
          const seg = Math.hypot(x1 - x0, z1 - z0);
          let dx = (x1 - x0) / (seg || 1), dz = (z1 - z0) / (seg || 1);
          const nx = -dz, nz = dx;
          let k = Math.floor(acc / 20), a = acc;
          while (a < acc + seg) {
            const t = a - acc;
            const px = x0 + dx * t, pz = z0 + dz * t;
            const sideSign = k % 2 ? 1 : -1;
            const gy = sampleY(px, pz);
            if (k % 2 === 0) {
              lamps.push([px + nx * (rd.w / 2 + 1.1) * sideSign, gy, pz + nz * (rd.w / 2 + 1.1) * sideSign]);
            } else if (rd.c !== 'living_street') {
              streetTrees.push([px + nx * (rd.w / 2 + 2.4) * sideSign, gy, pz + nz * (rd.w / 2 + 2.4) * sideSign, 0.9 + hash(px * 3 + pz * 7) * 0.5]);
            }
            k++; a += 20;
          }
          acc += seg;
        }
        }
      }
    } else if (mc) {
      if (rd.c === 'pedestrian') {
        const base = pedGeo.pos.length / 3, n = rd.p.length;
        let acc = 0;
        for (let i = 0; i < n; i++) {
          const [x, y, z] = rd.p[i];
          if (i > 0) acc += Math.hypot(x - rd.p[i - 1][0], z - rd.p[i - 1][2]);
          let dx = 0, dz = 0;
          if (i > 0) { dx += x - rd.p[i - 1][0]; dz += z - rd.p[i - 1][2]; }
          if (i < n - 1) { dx += rd.p[i + 1][0] - x; dz += rd.p[i + 1][2] - z; }
          const len = Math.hypot(dx, dz) || 1, nx = -dz / len, nz = dx / len;
          const gy = sampleY(x, z) + mc[1], hw = rd.w / 2;
          pedGeo.pos.push(x + nx * hw, gy, z + nz * hw, x - nx * hw, gy, z - nz * hw);
          pedGeo.uv.push(acc / 8, 0, acc / 8, 1);
        }
        for (let i = 0; i < n - 1; i++) {
          const a = base + i * 2;
          pedGeo.idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
        }
      } else {
        addStrip(minorGeo, rd.p, rd.w, mc[1], 0);
      }
    }
  }

  const mkStrip = (bag, mat) => {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(bag.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(bag.uv, 2));
    g.setIndex(bag.idx);
    g.computeVertexNormals();
    return new THREE.Mesh(g, mat);
  };
  const pavedMesh = mkStrip(stripGeo, new THREE.MeshStandardMaterial({ map: asphaltTexture(), roughness: 0.95, side: THREE.DoubleSide }));
  const walkMesh = mkStrip(stripWalk, new THREE.MeshStandardMaterial({ color: 0x9b9b95, roughness: 1, side: THREE.DoubleSide }));
  const minorMesh = mkStrip(minorGeo, new THREE.MeshStandardMaterial({ color: 0x8a8378, roughness: 1, side: THREE.DoubleSide }));
  const pedMesh = mkStrip(pedGeo, new THREE.MeshStandardMaterial({ map: cobbleTexture(), roughness: 0.95, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));

  // 树
  const trunkG = new THREE.CylinderGeometry(0.16, 0.24, 4.2, 5);
  const crownG = new THREE.IcosahedronGeometry(3.0, 0);
  const im1 = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x5d4a35, roughness: 1 }), streetTrees.length);
  const im2 = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: 0x41603a, roughness: 1, flatShading: true }), streetTrees.length);
  const mtx = new THREE.Matrix4(), col = new THREE.Color();
  streetTrees.forEach(([x, y, z, s], i) => {
    mtx.makeScale(s, s, s); mtx.setPosition(x, y + 2.1 * s, z); im1.setMatrixAt(i, mtx);
    mtx.setPosition(x, y + 5.6 * s, z); im2.setMatrixAt(i, mtx);
    col.setHSL(0.28 + hash(i * 1.7) * 0.05, 0.40, 0.38 + hash(i * 2.3) * 0.10);
    im2.setColorAt(i, col);
  });
  if (im2.instanceColor) im2.instanceColor.needsUpdate = true;

  // 路灯: 杆 + 灯头 + 地面光斑
  const lampPole = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.06, 0.09, 6.5, 5),
    new THREE.MeshStandardMaterial({ color: 0x3a3d40, roughness: 0.8 }), lamps.length);
  const lampHead = new THREE.InstancedMesh(new THREE.SphereGeometry(0.22, 6, 5),
    new THREE.MeshStandardMaterial({ color: 0x666666, emissive: 0xffd9a0, emissiveIntensity: 0 }), lamps.length);
  const lampPool = new THREE.InstancedMesh(new THREE.CircleGeometry(3.4, 12).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xffc878, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), lamps.length);
  lamps.forEach(([x, y, z], i) => {
    mtx.makeTranslation(x, y + 3.25, z); lampPole.setMatrixAt(i, mtx);
    mtx.makeTranslation(x, y + 6.55, z); lampHead.setMatrixAt(i, mtx);
    mtx.makeTranslation(x, y + 1.05, z); lampPool.setMatrixAt(i, mtx);
  });
  return { pavedMesh, walkMesh, minorMesh, pedMesh, treeMeshes: [im1, im2], lampMeshes: [lampPole, lampHead, lampPool] };
}

// ================= 西街氛围: 红灯笼串 + 行人 =================
function buildXiJie(osm, sampleY) {
  const lanterns = [];
  for (const line of osm.ped) {
    let acc = 0;
    for (let i = 1; i < line.length; i++) {
      const [x0, y0, z0] = line[i - 1], [x1, y1, z1] = line[i];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      let a = acc;
      while (a < acc + seg) {
        const t = (a - acc) / seg;
        const px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        const gy = sampleY(px, pz);
        for (const side of [-1.2, 1.2]) {
          const dx = (x1 - x0) / (seg || 1), dz = (z1 - z0) / (seg || 1);
          lanterns.push([px - dz * side, gy + 4.6, pz + dx * side]);
        }
        a += 4.5;
      }
      acc += seg;
    }
  }
  const im = new THREE.InstancedMesh(new THREE.SphereGeometry(0.2, 7, 6),
    new THREE.MeshStandardMaterial({ color: 0xff4a30, emissive: 0xff3020, emissiveIntensity: 0 }), lanterns.length);
  const mtxL = new THREE.Matrix4();
  lanterns.forEach(([x, y, z], i) => { mtxL.makeTranslation(x, y, z); im.setMatrixAt(i, mtxL); });
  // 灯笼地灯池: 隔一个放一个, 小尺寸低透明度
  const poolSpots = lanterns.filter((_, i) => i % 2 === 0);
  const poolMesh = new THREE.InstancedMesh(new THREE.CircleGeometry(1.6, 10).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0xff6a40, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }), poolSpots.length);
  poolSpots.forEach(([x, y, z], i) => { mtxL.makeTranslation(x, sampleY(x, z) + 0.66, z); poolMesh.setMatrixAt(i, mtxL); });
  // 行人
  const bodyG = new THREE.CylinderGeometry(0.25, 0.25, 1.3, 6); bodyG.translate(0, 0.65, 0);
  const headG = new THREE.SphereGeometry(0.28, 7, 6); headG.translate(0, 1.5, 0);
  const g = new THREE.BufferGeometry();
  // 手动合并 body+head
  const bp = bodyG.attributes.position.array, hp = headG.attributes.position.array;
  const bn = bodyG.attributes.normal.array, hn = headG.attributes.normal.array;
  g.setAttribute('position', new THREE.Float32BufferAttribute([...bp, ...hp], 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute([...bn, ...hn], 3));
  const NPC_N = 42;
  const npcMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.9 });
  const npcs = new THREE.InstancedMesh(g, npcMat, NPC_N);
  npcs.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(NPC_N * 3), 3);
  const walkers = [];
  const lines = osm.ped;
  const col = new THREE.Color();
  for (let i = 0; i < NPC_N; i++) {
    const line = lines[i % lines.length];
    let len = 0;
    for (let k = 1; k < line.length; k++) len += Math.hypot(line[k][0] - line[k - 1][0], line[k][2] - line[k - 1][2]);
    walkers.push({ line, t: hash(i * 1.1) * len, v: (0.5 + hash(i * 2.2)) * (hash(i * 3.3) > 0.5 ? 1 : -1) });
    col.setHSL(hash(i * 4.4), 0.55, 0.5 + hash(i * 5.5) * 0.3);
    npcs.setColorAt(i, col);
  }
  const pointAt = (w, tt) => {
    let acc = 0;
    const line = w.line;
    for (let k = 1; k < line.length; k++) {
      const seg = Math.hypot(line[k][0] - line[k - 1][0], line[k][2] - line[k - 1][2]);
      if (acc + seg >= tt || k === line.length - 1) {
        const f = Math.max(0, Math.min(1, (tt - acc) / seg));
        const x = line[k - 1][0] + (line[k][0] - line[k - 1][0]) * f;
        const z = line[k - 1][2] + (line[k][2] - line[k - 1][2]) * f;
        const y = line[k - 1][1] + (line[k][1] - line[k - 1][1]) * f;
        return [x, y, z];
      }
      acc += seg;
    }
    return [line[0][0], line[0][1], line[0][2]];
  };
  return { lanternMesh: im, lanternPool: poolMesh, npcs, walkers, pointAt, lanternMat: im.material };
}

// ================= 街道家具: 电线杆 / 电线 / 电动车 =================
function buildStreetProps(osm, sampleY) {
  const poles = [];
  for (const line of osm.ped) {
    for (let i = 1; i < line.length; i++) {
      const [x0, y0, z0] = line[i - 1], [x1, y1, z1] = line[i];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      if (seg < 1) continue;
      const nx = -(z1 - z0) / seg, nz = (x1 - x0) / seg;
      for (let a = 0; a < seg; a += 13) {
        const t = a / seg;
        const px = x0 + (x1 - x0) * t, pz = z0 + (z1 - z0) * t;
        const side = (Math.round(a / 13) % 2) ? 1 : -1;
        poles.push([px + nx * 3.0 * side, sampleY(px, pz), pz + nz * 3.0 * side]);
      }
    }
  }
  // 电线: 相邻杆之间 2 条下垂线
  const wirePts = [];
  for (let i = 0; i < poles.length - 1; i++) {
    const [ax, ay, az] = poles[i], [bx, by, bz] = poles[i + 1];
    const d = Math.hypot(bx - ax, bz - az);
    if (d > 17 || d < 0.5) continue;
    for (const off of [-0.28, 0.28]) {
      const segs = 5;
      const sag = (tt) => Math.sin(tt * Math.PI) * 0.75;
      for (let ss = 0; ss < segs; ss++) {
        const t0 = ss / segs, t1 = (ss + 1) / segs;
        wirePts.push(
          ax + (bx - ax) * t0 + off, ay + 7.0 - sag(t0), az + (bz - az) * t0,
          ax + (bx - ax) * t1 + off, ay + 7.0 - sag(t1), az + (bz - az) * t1,
        );
      }
    }
  }
  const poleMesh = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.09, 0.13, 7.0, 6),
    new THREE.MeshStandardMaterial({ color: 0x554b3e, roughness: 1 }), poles.length);
  const crossArm = new THREE.InstancedMesh(new THREE.BoxGeometry(1.2, 0.12, 0.12),
    new THREE.MeshStandardMaterial({ color: 0x554b3e, roughness: 1 }), poles.length);
  const pm = new THREE.Matrix4();
  poles.forEach(([x, y, z], i) => {
    pm.makeTranslation(x, y + 3.5, z); poleMesh.setMatrixAt(i, pm);
    pm.makeTranslation(x, y + 6.85, z); crossArm.setMatrixAt(i, pm);
  });
  const wireGeo = new THREE.BufferGeometry();
  wireGeo.setAttribute('position', new THREE.Float32BufferAttribute(wirePts, 3));
  const wireMesh = new THREE.LineSegments(wireGeo,
    new THREE.LineBasicMaterial({ color: 0x1a1a1e, transparent: true, opacity: 0.8 }));

  // 电动车
  const bikes = [];
  for (const line of osm.ped) {
    for (let i = 1; i < line.length; i++) {
      const [x0, y0, z0] = line[i - 1], [x1, y1, z1] = line[i];
      const seg = Math.hypot(x1 - x0, z1 - z0);
      if (seg < 6) continue;
      const dx = (x1 - x0) / seg, dz = (z1 - z0) / seg;
      const nx = -dz, nz = dx;
      for (let a = 2; a < seg - 2; a += 9) {
        for (const side of [-1, 1]) {
          if (hash(a * 3.1 + i * 7.7 + side) > 0.55) {
            const px = x0 + dx * a + nx * 2.3 * side;
            const pz = z0 + dz * a + nz * 2.3 * side;
            bikes.push([px, sampleY(px, pz), pz, Math.atan2(dx, dz)]);
          }
        }
      }
    }
  }
  const bikeBody = new THREE.InstancedMesh(new THREE.BoxGeometry(0.52, 0.38, 1.5),
    new THREE.MeshStandardMaterial({ color: 0x444a52, roughness: 0.65 }), bikes.length);
  const wheelGeo = new THREE.TorusGeometry(0.27, 0.06, 5, 10);
  wheelGeo.rotateY(Math.PI / 2);
  const bikeWheels = new THREE.InstancedMesh(wheelGeo,
    new THREE.MeshStandardMaterial({ color: 0x151518, roughness: 1 }), bikes.length * 2);
  const bm = new THREE.Matrix4(), bq = new THREE.Quaternion(), u = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  bikes.forEach(([x, y, z, az], i) => {
    bq.setFromAxisAngle(u, az);
    bm.compose(new THREE.Vector3(x, y + 0.58, z), bq, new THREE.Vector3(1, 1, 1));
    bikeBody.setMatrixAt(i, bm);
    c.setHSL(hash(i * 2.7), 0.45, 0.42); bikeBody.setColorAt(i, c);
    const fx = Math.sin(az), fz = Math.cos(az);
    bm.compose(new THREE.Vector3(x + fx * 0.55, y + 0.29, z + fz * 0.55), bq, new THREE.Vector3(1, 1, 1));
    bikeWheels.setMatrixAt(i * 2, bm);
    bm.compose(new THREE.Vector3(x - fx * 0.55, y + 0.29, z - fz * 0.55), bq, new THREE.Vector3(1, 1, 1));
    bikeWheels.setMatrixAt(i * 2 + 1, bm);
  });
  if (bikeBody.instanceColor) bikeBody.instanceColor.needsUpdate = true;
  return { poleMesh, crossArm, wireMesh, bikeBody, bikeWheels };
}

// ================= 天空 =================
function makeSky() {
  const geo = new THREE.SphereGeometry(15000, 24, 16);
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

// ================= 标签 =================
function makeLabel(text, big = false) {
  const S = big ? 46 : 30;
  const cv = document.createElement('canvas');
  const ctx = cv.getContext('2d');
  ctx.font = `bold ${S}px system-ui, sans-serif`;
  const w = Math.ceil(ctx.measureText(text).width) + 24;
  cv.width = w; cv.height = S + 24;
  const c = cv.getContext('2d');
  c.font = `bold ${S}px system-ui, sans-serif`;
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

// ================= 主流程 =================
async function main() {
  const [t, osm] = await Promise.all([loadJSON('world/terrain.json'), loadJSON('world/osm.json')]);
  const sampleY = makeHeightSampler(t);

  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(innerWidth, innerHeight);
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(68, innerWidth / innerHeight, 0.15, 16000);

  // 地形
  const { cols, rows, h, size_m } = t;
  {
    const dx = size_m.x / (cols - 1), dz = size_m.z / (rows - 1);
    const pos = new Float32Array(cols * rows * 3), col = new Float32Array(cols * rows * 3);
    const c = new THREE.Color();
    for (let r = 0; r < rows; r++) {
      for (let ci = 0; ci < cols; ci++) {
        const i = r * cols + ci;
        const wx = ci * dx, wz = -size_m.z + r * dz;
        // 城区范围内地形下压 4m, 保证路面/建筑基底浮在地形之上, 杜绝地形穿透
        const inTown = wx > 2800 && wx < 7200 && wz > -5600 && wz < -900;
        pos[i * 3] = wx; pos[i * 3 + 1] = h[i] - (inTown ? 4 : 0); pos[i * 3 + 2] = wz;
        const hR = h[r * cols + Math.min(ci + 1, cols - 1)], hD = h[Math.min(r + 1, rows - 1) * cols + ci];
        const slope = Math.max(Math.abs(hR - h[i]), Math.abs(hD - h[i])) / Math.min(dx, dz);
        const v = ((Math.sin(ci * 12.9898 + r * 78.233) * 43758.5453) % 1 + 1) % 1 * 0.1 - 0.05;
        if (slope > 0.75) c.setHSL(0.08, 0.10, 0.40 + v);
        else if (slope > 0.45) c.setHSL(0.24, 0.30, 0.30 + v);
        else if (h[i] < 130) c.setHSL(0.22, 0.38, 0.32 + v);
        else c.setHSL(0.25, 0.34, 0.30 + v);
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
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 })));
  }

  // 水面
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
      for (const p of w.p) pos.push(p[0], w.y, p[1]);
      for (const tr of tris) idx.push(n + tr[0], n + tr[1], n + tr[2]);
      n += w.p.length;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    scene.add(new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0x2f6d8a, roughness: 0.25, metalness: 0.1, transparent: true, opacity: 0.92 })));
  }

  // 城市 + 路网 + 街道氛围
  const city = buildCity(osm);
  for (const m of city.facMeshes) scene.add(m);
  for (const m of city.shpMeshes) scene.add(m);
  scene.add(city.roofMesh, city.acMesh, city.balcMesh, city.tankMesh, city.solarMesh);
  const roads = buildRoads(osm, sampleY);
  scene.add(roads.pavedMesh, roads.walkMesh, roads.minorMesh, roads.pedMesh);
  // (调试钩子已移除)
  for (const m of roads.treeMeshes) scene.add(m);
  for (const m of roads.lampMeshes) scene.add(m);
  const xijie = buildXiJie(osm, sampleY);
  const props = buildStreetProps(osm, sampleY);
  scene.add(xijie.lanternMesh, xijie.lanternPool, xijie.npcs);
  scene.add(props.poleMesh, props.crossArm, props.wireMesh, props.bikeBody, props.bikeWheels);

  // 郊野树(原有逻辑保留, 简化)
  {
    const dx = size_m.x / (cols - 1), dz = size_m.z / (rows - 1);
    const occupied = new Set();
    for (const b of osm.buildings) {
      for (const [x, z] of b.p) occupied.add(`${Math.round(x / 60)},${Math.round(z / 60)}`);
    }
    const spots = [];
    for (let r = 2; r < rows - 2; r += 2) {
      for (let ci = 2; ci < cols - 2; ci += 2) {
        const x = ci * dx, z = -size_m.z + r * dz;
        let y = t.h[r * cols + ci];
        const inTownBox = x > 2800 && x < 7200 && z > -5600 && z < -900;
        if (inTownBox) y -= 4; // 与地形下压一致
        if (y > 320) continue;
        const hR = t.h[r * cols + Math.min(ci + 2, cols - 1)], hD = t.h[Math.min(r + 2, rows - 1) * cols + ci];
        const slope = Math.max(Math.abs(hR - t.h[r * cols + ci]), Math.abs(hD - t.h[r * cols + ci])) / (2 * Math.min(dx, dz));
        if (slope > 0.6) continue;
        const inTown = occupied.has(`${Math.round(x / 60)},${Math.round(z / 60)}`);
        const rnd = hash(ci * 7919 + r * 104729);
        if (inTown && rnd > 0.08) continue;
        if (!inTown && rnd > 0.62) continue;
        spots.push([x, y, z, 0.7 + rnd * 0.9]);
      }
    }
    const trunkG = new THREE.CylinderGeometry(0.25, 0.4, 3, 5);
    const crownG = new THREE.IcosahedronGeometry(2.6, 0);
    const trunks = new THREE.InstancedMesh(trunkG, new THREE.MeshStandardMaterial({ color: 0x5d4a35, roughness: 1 }), spots.length);
    const crowns = new THREE.InstancedMesh(crownG, new THREE.MeshStandardMaterial({ color: 0x3f6132, roughness: 1, flatShading: true }), spots.length);
    const mtx = new THREE.Matrix4();
    const col2 = new THREE.Color();
    spots.forEach(([x, y, z, s], i) => {
      mtx.makeScale(s, s, s); mtx.setPosition(x, y + 1.5 * s, z); trunks.setMatrixAt(i, mtx);
      mtx.setPosition(x, y + 4.2 * s, z); crowns.setMatrixAt(i, mtx);
      col2.setHSL(0.27 + hash(i * 1.3) * 0.06, 0.42, 0.36 + hash(i * 2.9) * 0.12);
      crowns.setColorAt(i, col2);
    });
    if (crowns.instanceColor) crowns.instanceColor.needsUpdate = true;
    scene.add(trunks, crowns);
  }

  // 标签
  const seenName = new Set();
  for (const pk of osm.peaks) {
    if (!pk.name || seenName.has(pk.name)) continue;
    seenName.add(pk.name);
    const spr = makeLabel(pk.name);
    spr.position.set(pk.x, sampleY(pk.x, pk.z) + 60, pk.z);
    scene.add(spr);
  }
  {
    const p = osm.ped[0];
    if (p) {
      const mid = p[Math.floor(p.length / 2)];
      const spr = makeLabel('西街', true);
      spr.position.set(mid[0], sampleY(mid[0], mid[2]) + 10, mid[2]);
      scene.add(spr);
    }
  }

  // ================= 光照与天象模式 =================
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
      hemi: [0.85, 0xd8e8f5, 0x77775c], sun: [1.8, 0xfff2d8, new THREE.Vector3(-3500, 5000, 2600)],
      sky: [0x4a7ac0, 0xa9c2dc, 0xd8dce0], fog: [0xb8c6d4, 0.0006],
      facade: 0, shop: 0, lamp: 0, pool: 0, lantern: 0, lpool: 0,
    },
    dusk: {
      hemi: [0.6, 0x8a92b8, 0x5c5548], sun: [1.0, 0xff9a5a, new THREE.Vector3(-4200, 900, 2100)],
      sky: [0x2e3f6e, 0x8a6a82, 0xe8965a], fog: [0x7a6274, 0.0011],
      facade: 0.45, shop: 0.75, lamp: 1.0, pool: 0.30, lantern: 1.2, lpool: 0.06,
    },
    night: {
      hemi: [0.55, 0x5a6a92, 0x3a3830], sun: [0.22, 0x9ab0d8, new THREE.Vector3(-3000, 4000, -2000)],
      sky: [0x0a1226, 0x18243e, 0x2a2f42], fog: [0x1a2034, 0.0009],
      facade: 0.95, shop: 0.85, lamp: 2.4, pool: 0.55, lantern: 2.2, lpool: 0.13,
    },
  };
  let modeName = 'dusk';
  function setMode(name) {
    modeName = name;
    const m = MODES[name];
    hemi.intensity = m.hemi[0]; hemi.color.set(m.hemi[1]); hemi.groundColor.set(m.hemi[2]);
    sun.intensity = m.sun[0]; sun.color.set(m.sun[1]); sun.position.copy(m.sun[2]);
    sky.mat.uniforms.topColor.value.setHex(m.sky[0], THREE.LinearSRGBColorSpace);
    sky.mat.uniforms.midColor.value.setHex(m.sky[1], THREE.LinearSRGBColorSpace);
    sky.mat.uniforms.botColor.value.setHex(m.sky[2], THREE.LinearSRGBColorSpace);
    scene.fog.color.set(m.fog[0]); scene.fog.density = m.fog[1];
    for (const fm of city.facMats) fm.emissiveIntensity = m.facade;
    for (const sm of city.shpMats) sm.emissiveIntensity = m.shop;
    roads.lampMeshes[1].material.emissiveIntensity = m.lamp;
    roads.lampMeshes[2].material.opacity = m.pool;
    xijie.lanternMat.emissiveIntensity = m.lantern;
    xijie.lanternPool.material.opacity = m.lpool;
    document.getElementById('modeName').textContent =
      name === 'day' ? '白天' : name === 'dusk' ? '黄昏' : '夜';
  }

  // ================= 玩家 =================
  let mode = 'walk';
  const keys = {};
  addEventListener('keydown', e => {
    keys[e.code] = true;
    if (e.code === 'KeyV') toggleMode();
    if (e.code === 'Digit1') setMode('day');
    if (e.code === 'Digit2') setMode('dusk');
    if (e.code === 'Digit3') setMode('night');
  });
  addEventListener('keyup', e => { keys[e.code] = false; });

  // 步行: 建筑 AABB 网格
  const cellSize = 24;
  const bgrid = new Map();
  for (const b of osm.buildings) {
    let minx = 1e9, maxx = -1e9, minz = 1e9, maxz = -1e9, cxx = 0, czz = 0;
    for (const [x, z] of b.p) {
      minx = Math.min(minx, x); maxx = Math.max(maxx, x);
      minz = Math.min(minz, z); maxz = Math.max(maxz, z);
      cxx += x; czz += z;
    }
    if (maxx - minx < 0.3 || maxz - minz < 0.3) continue;
    const box = { minx: minx - 0.4, maxx: maxx + 0.4, minz: minz - 0.4, maxz: maxz + 0.4 };
    for (let cx = Math.floor(minx / cellSize); cx <= Math.floor(maxx / cellSize); cx++) {
      for (let cz = Math.floor(minz / cellSize); cz <= Math.floor(maxz / cellSize); cz++) {
        const k = cx + ',' + cz;
        if (!bgrid.has(k)) bgrid.set(k, []);
        bgrid.get(k).push(box);
      }
    }
  }
  const collide = (x, z) => {
    const cx = Math.floor(x / cellSize), cz = Math.floor(z / cellSize);
    let best = null;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = bgrid.get((cx + dx) + ',' + (cz + dz));
        if (!list) continue;
        for (const b of list) {
          if (x > b.minx && x < b.maxx && z > b.minz && z < b.maxz) {
            const px = Math.min(x - b.minx, b.maxx - x);
            const pz = Math.min(z - b.minz, b.maxz - z);
            if (!best || Math.min(px, pz) < best.pen) best = { px, pz, pen: Math.min(px, pz), b };
          }
        }
      }
    }
    if (!best) return [x, z];
    const b = best.b;
    if (best.px < best.pz) x = (x - b.minx < b.maxx - x) ? b.minx : b.maxx;
    else z = (z - b.minz < b.maxz - z) ? b.minz : b.maxz;
    return [x, z];
  };
  // 街道网格: 当前路名 + 街面高度 (就近 2 格内搜索)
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

  // 出生点: 西街 polyline 中点, 沿街道朝向
  let px = 4120, pz = -3050, py = 0, yawW = -Math.PI / 2, pitchW = 0;
  {
    const line = (osm.ped && osm.ped[0]) || null;
    if (line && line.length > 2) {
      let len = 0;
      for (let i = 1; i < line.length; i++) len += Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]);
      let acc = 0, mi = 1;
      for (let i = 1; i < line.length; i++) {
        const s = Math.hypot(line[i][0] - line[i - 1][0], line[i][2] - line[i - 1][2]);
        if (acc + s >= len / 2) { mi = i; break; }
        acc += s;
      }
      // 沿 polyline 逐段采样, 找连续 18m 无建筑阻挡的开阔处出生
      const clearAt = (x, z) => {
        const [sx, sz] = collide(x, z);
        return Math.hypot(sx - x, sz - z) < 0.05;
      };
      let found = false;
      for (let k = 1; k < line.length && !found; k++) {
        const [x0, , z0] = line[k - 1], [x1, , z1] = line[k];
        const seg = Math.hypot(x1 - x0, z1 - z0);
        for (let s = 0; s <= seg - 18; s += 3) {
          const t = s / seg, tx = x0 + (x1 - x0) * t, tz = z0 + (z1 - z0) * t;
          const ux = (x1 - x0) / seg, uz = (z1 - z0) / seg;
          let ok = true;
          for (let q = 0; q <= 18; q += 3) {
            if (!clearAt(tx + ux * q, tz + uz * q)) { ok = false; break; }
          }
          if (ok) { px = tx; pz = tz; yawW = Math.atan2(-ux, -uz); found = true; break; }
        }
      }
      if (!found) {
        const dx = line[mi][0] - line[mi - 1][0], dz = line[mi][2] - line[mi - 1][2];
        yawW = Math.atan2(-dx, -dz);
      }
    }
  }
  const q = new URLSearchParams(location.search).get('cam');
  let startYaw = 2.1;
  if (q) {
    const [a, b, c2, d, e] = q.split(',').map(Number);
    px = a; pz = b; mode = 'fly'; startYaw = d;
    camera.position.set(a, sampleY(a, b) + (c2 || 130), b);
  }

  const lock = document.getElementById('lock');
  lock.addEventListener('click', () => renderer.domElement.requestPointerLock());
  document.addEventListener('pointerlockchange', () => {
    lock.style.display = document.pointerLockElement ? 'none' : 'flex';
  });
  addEventListener('mousemove', e => {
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
  function toggleMode() {
    if (mode === 'walk') {
      mode = 'fly';
      camera.position.set(px, sampleY(px, pz) + 130, pz);
      startYaw = yawW;
    } else {
      mode = 'walk';
      px = camera.position.x; pz = camera.position.z;
      yawW = startYaw; pitchW = -0.1;
    }
  }

  // 高度: 地形 vs 街面取 max
  // 高程统一真源: 路面网格用 sampleY+lift, 玩家地面必须完全一致, 不用 OSM 高程
  const liftFor = (cls) => (PAVED[cls] ? PAVED[cls][0] : (MINORC[cls] ? MINORC[cls][1] : 0.6));
  const groundAt = (x, z) => {
    const g = sampleY(x, z);
    const s = streetAt(x, z, 1);
    if (s) return g + liftFor(s[2]) + 0.02;
    return g;
  };

  const hudStreet = document.getElementById('street');
  let frame = 0;
  let speedCur = 0, walkPhase = 0;
  const fwd = new THREE.Vector3();
  let flyPitch = -0.15;
  let last = performance.now();

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.1);
    last = now;

    if (mode === 'walk') {
      const run = keys.ShiftLeft || keys.ShiftRight ? 2.4 : 1;
      const target = 4.6 * run;
      speedCur = lerp(speedCur, target, 1 - Math.exp(-9 * dt));
      let mx = 0, mz = 0;
      const fx = -Math.sin(yawW), fz = -Math.cos(yawW);
      const rx = -fz, rz = fx;
      if (keys.KeyW || keys.ArrowUp) { mx += fx; mz += fz; }
      if (keys.KeyS || keys.ArrowDown) { mx -= fx; mz -= fz; }
      if (keys.KeyA || keys.ArrowLeft) { mx -= rx; mz -= rz; }
      if (keys.KeyD || keys.ArrowRight) { mx += rx; mz += rz; }
      const ml = Math.hypot(mx, mz);
      const moving = (keys.KeyW || keys.KeyS || keys.KeyA || keys.KeyD ||
                      keys.ArrowUp || keys.ArrowDown || keys.ArrowLeft || keys.ArrowRight);
      if (ml > 0) {
        const step = speedCur * dt;
        px += mx / ml * step;
        pz += mz / ml * step;
        walkPhase += step * 2.4;
      } else {
        speedCur = lerp(speedCur, 0, 1 - Math.exp(-12 * dt));
      }
      [px, pz] = collide(px, pz);
      // 脚步起伏: 垂直 bob + 轻微左右摇
      const bob = moving ? Math.abs(Math.sin(walkPhase)) * 0.055 * Math.min(1, speedCur / 4) : 0;
      const sway = moving ? Math.sin(walkPhase) * 0.012 : 0;
      const gy = groundAt(px, pz) + 1.62 + bob;
      py = lerp(py, gy, 1 - Math.exp(-14 * dt));
      camera.position.set(px + rx * sway, py, pz + rz * sway);
      camera.rotation.order = 'YXZ';
      camera.rotation.set(pitchW + (moving ? Math.sin(walkPhase * 2) * 0.006 : 0), yawW, sway * 0.5);
    } else {
      const speed = (keys.ShiftLeft || keys.ShiftRight ? 800 : 220) * dt;
      fwd.set(-Math.sin(startYaw), 0, -Math.cos(startYaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      if (keys.KeyW) camera.position.addScaledVector(fwd, speed);
      if (keys.KeyS) camera.position.addScaledVector(fwd, -speed);
      if (keys.KeyA) camera.position.addScaledVector(right, -speed);
      if (keys.KeyD) camera.position.addScaledVector(right, speed);
      if (keys.KeyQ) camera.position.y -= speed;
      if (keys.KeyE) camera.position.y += speed;
      const gy = sampleY(camera.position.x, camera.position.z) + 2.2;
      if (camera.position.y < gy) camera.position.y = gy;
      camera.rotation.order = 'YXZ';
      camera.rotation.set(flyPitch, startYaw, 0);
    }

    // NPC 走动
    for (let i = 0; i < xijie.walkers.length; i++) {
      const w = xijie.walkers[i];
      w.t += w.v * dt * (0.9 + hash(i) * 0.6);
      const tt = Math.abs(w.t % 200) - 10;
      const [x, y, z] = xijie.pointAt(w, Math.max(0.5, tt));
      const [x2, , z2] = xijie.pointAt(w, Math.max(0.5, tt + 0.6 * Math.sign(w.v)));
      const facing = Math.atan2(-(x2 - x), -(z2 - z));
      const bob = Math.abs(Math.sin(now * 0.006 + i)) * 0.05;
      const mtx = new THREE.Matrix4().compose(
        new THREE.Vector3(x, groundAt(x, z) + bob, z),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), facing),
        new THREE.Vector3(1, 1, 1));
      xijie.npcs.setMatrixAt(i, mtx);
    }
    xijie.npcs.instanceMatrix.needsUpdate = true;

    if ((frame++ & 15) === 0) {
      const s = streetAt(px, pz);
      hudStreet.textContent = s ? '你在: ' + s[0] : '你在: 郊野';
    }
    sky.mesh.position.copy(camera.position);
    renderer.render(scene, camera);
    requestAnimationFrame(tick);
  }

  setMode(new URLSearchParams(location.search).get('mode') || 'dusk');
  py = groundAt(px, pz) + 1.62;
  camera.position.set(px, py, pz);
  addEventListener('resize', () => {
    camera.aspect = innerWidth / innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(innerWidth, innerHeight);
  });
  requestAnimationFrame(tick);
}

main().catch(e => {
  document.getElementById('lock').textContent = '加载失败: ' + e.message;
  console.error(e);
});