import * as THREE from 'three';
import { rng, hash, lerp, makeCanvas, canvasTexture } from './util.ts';

export const PITCH = 3.5, FLOORH = 3.2, SHOPH = 3.6;
const BAYS = 4, FLOORS = 4, S = 60;
const AW = BAYS * PITCH * S, AH = FLOORS * FLOORH * S;

// 立面单元类型: 贴图与 3D 挂件(空调/阳台)共用同一张表, 保证贴图画的门和凸出来的阳台对得上
export const CELL_WINDOW = 0, CELL_WIDE = 1, CELL_AC = 2, CELL_BALCONY = 3, CELL_ENCLOSED = 4, CELL_BLANK = 5;

const WALLS = [
  { base: '#d9cfb8', kind: 'tile', frame: '#8b9096', band: '#c6bba2', trim: '#efe7d4' },
  { base: '#cfd3d1', kind: 'paint', frame: '#6e7379', band: '#b9bdbc', trim: '#e6e9e8' },
  { base: '#e4dcc8', kind: 'paint', frame: '#7c5d3f', band: '#d0c7b0', trim: '#f3ecd9' },
  { base: '#a9654c', kind: 'brick', frame: '#5b4737', band: '#8f5641', trim: '#c98a6e' },
  { base: '#b8c0b7', kind: 'stone', frame: '#5f666a', band: '#a2aba1', trim: '#d3dad2' },
  { base: '#c8d1d8', kind: 'tile', frame: '#4b5661', band: '#b1bcc5', trim: '#e2e9ee' },
  { base: '#8e9089', kind: 'brick', frame: '#4a382b', band: '#7b7972', trim: '#a8a49a' },   // 西街青砖
];

function wallPattern(c, st, R) {
  if (st.kind === 'tile') {
    c.strokeStyle = 'rgba(0,0,0,0.055)'; c.lineWidth = 1;
    for (let y = 0; y < AH; y += 9) { c.beginPath(); c.moveTo(0, y + 0.5); c.lineTo(AW, y + 0.5); c.stroke(); }
    for (let x = 0; x < AW; x += 18) { c.beginPath(); c.moveTo(x + 0.5, 0); c.lineTo(x + 0.5, AH); c.stroke(); }
  } else if (st.kind === 'brick') {
    const bw = 15, bh = 5;
    for (let r = 0; r * bh < AH; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let x = -bw; x < AW + bw; x += bw) {
        const v = R();
        c.fillStyle = `rgba(${v > 0.5 ? 255 : 0},${v > 0.5 ? 220 : 0},${v > 0.5 ? 200 : 0},${0.03 + v * 0.07})`;
        c.fillRect(x + off + 0.5, r * bh + 0.5, bw - 1, bh - 1);
      }
      c.fillStyle = 'rgba(230,215,200,0.28)';
      c.fillRect(0, r * bh, AW, 1);
    }
  } else if (st.kind === 'stone') {
    for (let i = 0; i < 2600; i++) {
      const a = R() * 0.12;
      c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a})`;
      c.fillRect(R() * AW, R() * AH, 1 + R() * 2, 1 + R() * 2);
    }
  } else {
    for (let i = 0; i < 26; i++) {
      c.fillStyle = `rgba(0,0,0,${0.015 + R() * 0.03})`;
      c.beginPath(); c.arc(R() * AW, R() * AH, 20 + R() * 70, 0, 7); c.fill();
    }
  }
}

function drawWindow(d, n, x, yTop, w, h, spec, st) {
  const glass = d.createLinearGradient(x, yTop, x + w * 0.7, yTop + h);
  glass.addColorStop(0, '#2a3944'); glass.addColorStop(0.45, '#5a7383'); glass.addColorStop(1, '#1d2831');
  d.fillStyle = 'rgba(0,0,0,0.30)'; d.fillRect(x - 4, yTop - 4, w + 8, h + 8);
  d.fillStyle = glass; d.fillRect(x, yTop, w, h);
  d.fillStyle = 'rgba(255,255,255,0.10)';
  d.beginPath(); d.moveTo(x + w * 0.12, yTop); d.lineTo(x + w * 0.34, yTop);
  d.lineTo(x + w * 0.14, yTop + h); d.lineTo(x - w * 0.08, yTop + h); d.closePath(); d.fill();
  if (spec.curtain) {
    d.fillStyle = spec.curtain;
    d.fillRect(x + 2, yTop + 2, spec.curtainSide ? w * 0.34 : w - 4, h - 4);
  }
  d.strokeStyle = spec.frame; d.lineWidth = 3;
  d.strokeRect(x + 1.5, yTop + 1.5, w - 3, h - 3);
  d.lineWidth = 2;
  const panels = spec.panels;
  for (let k = 1; k < panels; k++) {
    const px = x + (w * k) / panels;
    d.beginPath(); d.moveTo(px, yTop); d.lineTo(px, yTop + h); d.stroke();
  }
  if (spec.cage) {
    d.strokeStyle = 'rgba(160,163,166,0.85)'; d.lineWidth = 1.4;
    for (let px = x - 3; px <= x + w + 3; px += 7) { d.beginPath(); d.moveTo(px, yTop - 3); d.lineTo(px, yTop + h + 3); d.stroke(); }
    d.beginPath(); d.moveTo(x - 3, yTop + h * 0.5); d.lineTo(x + w + 3, yTop + h * 0.5); d.stroke();
    d.strokeRect(x - 3, yTop - 3, w + 6, h + 6);
  }
  if (spec.awning) {
    d.fillStyle = spec.awning;
    d.beginPath(); d.moveTo(x - 8, yTop - 16); d.lineTo(x + w + 8, yTop - 16);
    d.lineTo(x + w + 12, yTop - 4); d.lineTo(x - 12, yTop - 4); d.closePath(); d.fill();
    d.fillStyle = 'rgba(0,0,0,0.22)'; d.fillRect(x - 12, yTop - 5, w + 24, 3);
  }
  // 窗台
  d.fillStyle = st.trim; d.fillRect(x - 6, yTop + h + 2, w + 12, 5);
  d.fillStyle = 'rgba(0,0,0,0.18)'; d.fillRect(x - 6, yTop + h + 7, w + 12, 2);

  // 夜间
  n.fillStyle = 'rgba(0,0,0,0.30)'; n.fillRect(x - 4, yTop - 4, w + 8, h + 8);
  if (spec.lit) {
    const g2 = n.createLinearGradient(0, yTop, 0, yTop + h);
    g2.addColorStop(0, spec.lit); g2.addColorStop(1, spec.litLow);
    n.fillStyle = g2; n.fillRect(x + 2, yTop + 2, w - 4, h - 4);
    if (spec.curtain) { n.fillStyle = 'rgba(40,25,15,0.45)'; n.fillRect(x + 2, yTop + 2, spec.curtainSide ? w * 0.3 : w * 0.25, h - 4); }
    n.fillStyle = 'rgba(20,14,10,0.5)';
    n.fillRect(x + w * 0.55, yTop + h * 0.45, w * 0.16, h * 0.55);   // 人影/家具剪影
  } else {
    n.fillStyle = '#05080c'; n.fillRect(x + 2, yTop + 2, w - 4, h - 4);
  }
  n.strokeStyle = '#3a3f44'; n.lineWidth = 2; n.strokeRect(x + 1, yTop + 1, w - 2, h - 2);
  for (let k = 1; k < panels; k++) {
    const px = x + (w * k) / panels;
    n.beginPath(); n.moveTo(px, yTop); n.lineTo(px, yTop + h); n.stroke();
  }
}

function drawCell(d, n, cx0, top, bot, type, spec, st, R) {
  const cw = PITCH * S, mid = cx0 + cw / 2;
  const Y = (m) => bot - m * S;
  if (type === CELL_BLANK) {
    // 通风口 + 立管
    d.fillStyle = 'rgba(0,0,0,0.25)'; d.fillRect(mid - 14, Y(2.5), 28, 12);
    d.fillStyle = st.trim; d.fillRect(mid - 16, Y(2.5) - 2, 32, 3);
    d.fillStyle = 'rgba(0,0,0,0.12)'; d.fillRect(cx0 + 12, top, 5, bot - top);
    return;
  }
  if (type === CELL_ENCLOSED) {
    // 封闭阳台: 矮墙 + 通长窗
    const w = 2.75 * S, x = mid - w / 2;
    d.fillStyle = 'rgba(0,0,0,0.10)'; d.fillRect(x - 4, Y(0.95), w + 8, 0.95 * S);
    d.fillStyle = st.trim; d.fillRect(x - 6, Y(0.98), w + 12, 5);
    drawWindow(d, n, x, Y(2.55), w, 1.55 * S, { ...spec, panels: 4, cage: false, awning: null }, st);
    return;
  }
  if (type === CELL_BALCONY) {
    // 阳台门 + 栏杆(3D 阳台板在 city.js 里挂)
    const w = 1.0 * S, x = mid - w / 2;
    drawWindow(d, n, x, Y(2.15), w, 2.1 * S, { ...spec, panels: 2, cage: false, awning: null }, st);
    d.strokeStyle = 'rgba(120,124,128,0.9)'; d.lineWidth = 2;
    for (let px = x - 6; px <= x + w + 6; px += 9) { d.beginPath(); d.moveTo(px, Y(1.05)); d.lineTo(px, Y(0.05)); d.stroke(); }
    d.beginPath(); d.moveTo(x - 8, Y(1.05)); d.lineTo(x + w + 8, Y(1.05)); d.stroke();
    d.beginPath(); d.moveTo(x - 8, Y(0.1)); d.lineTo(x + w + 8, Y(0.1)); d.stroke();
    return;
  }
  const w = (type === CELL_WIDE ? 2.1 : 1.5) * S;
  drawWindow(d, n, mid - w / 2, Y(2.4), w, 1.5 * S, spec, st);
  if (type === CELL_AC) {
    // 空调位: 画一个支架, 3D 外机挂在这
    d.fillStyle = 'rgba(0,0,0,0.16)'; d.fillRect(mid - 30, Y(0.62), 60, 4);
    d.fillStyle = 'rgba(0,0,0,0.10)'; d.fillRect(mid - 30, Y(0.62) + 4, 60, 22);
  }
}

export function facadeAtlas(styleIdx) {
  const st = WALLS[styleIdx % WALLS.length];
  const [day, d] = makeCanvas(AW, AH);
  const [night, n] = makeCanvas(AW, AH);
  const R = rng(9001 + styleIdx * 131);
  d.fillStyle = st.base; d.fillRect(0, 0, AW, AH);
  n.fillStyle = '#000'; n.fillRect(0, 0, AW, AH);
  wallPattern(d, st, R);

  const cells = [];
  const cw = PITCH * S, ch = FLOORH * S;
  const weights = [0.24, 0.2, 0.18, 0.18, 0.14, 0.06];
  for (let fl = 0; fl < FLOORS; fl++) {
    const row = [];
    for (let by = 0; by < BAYS; by++) {
      let r = R(), type = 0;
      for (let k = 0; k < weights.length; k++) { r -= weights[k]; if (r <= 0) { type = k; break; } }
      const spec = {
        panels: type === CELL_WIDE ? 3 : 2,
        frame: st.frame,
        cage: R() < 0.4,
        awning: R() < 0.22 ? ['#8c3a2e', '#2f5c7a', '#4c6b3a', '#7a6a3a'][Math.floor(R() * 4)] : null,
        curtain: R() < 0.55 ? ['rgba(236,228,210,0.55)', 'rgba(200,214,226,0.5)', 'rgba(226,196,196,0.5)'][Math.floor(R() * 3)] : null,
        curtainSide: R() < 0.5,
        lit: (R() < 0.55) as boolean | string,
        litLow: null,
      };
      if (spec.lit) {
        const warm = R() < 0.72;
        spec.lit = warm ? 'rgba(255,206,130,1)' : 'rgba(170,214,255,1)';
        spec.litLow = warm ? 'rgba(240,150,70,0.85)' : 'rgba(110,160,220,0.8)';
      }
      const top = AH - (fl + 1) * ch, bot = AH - fl * ch;
      drawCell(d, n, by * cw, top, bot, type, spec, st, R);
      row.push(type);
    }
    cells.push(row);
  }
  // 腰线
  for (let fl = 0; fl <= FLOORS; fl++) {
    const y = AH - fl * ch;
    d.fillStyle = st.band; d.fillRect(0, y - 9, AW, 9);
    d.fillStyle = 'rgba(0,0,0,0.16)'; d.fillRect(0, y - 1, AW, 2);
    d.fillStyle = 'rgba(255,255,255,0.10)'; d.fillRect(0, y - 10, AW, 2);
  }
  // 污渍: 窗台下流痕 + 斑块
  for (let i = 0; i < 60; i++) {
    const x = R() * AW, y = R() * AH, len = 20 + R() * 80;
    const g = d.createLinearGradient(0, y, 0, y + len);
    g.addColorStop(0, `rgba(50,45,38,${0.10 + R() * 0.12})`); g.addColorStop(1, 'rgba(50,45,38,0)');
    d.fillStyle = g; d.fillRect(x, y, 3 + R() * 9, len);
  }
  for (let i = 0; i < 24; i++) {
    d.fillStyle = `rgba(55,60,45,${0.04 + R() * 0.06})`;
    d.beginPath(); d.arc(R() * AW, R() * AH, 10 + R() * 40, 0, 7); d.fill();
  }
  return {
    day: canvasTexture(day, { aniso: 8 }),
    night: canvasTexture(night, { aniso: 4 }),
    cells,
  };
}

// ---------------- 底层商铺 ----------------
const SHOP_NAMES = [
  ['阿婆', '啤酒鱼'], ['旺角', '桂林米粉'], ['漓江', '螺蛳粉'], ['山水', '老友粉'],
  ['桂海', '奶茶'], ['西街', '烤鱼'], ['月亮', '酸嘢'], ['刘三姐', '咖啡'],
  ['桂林', '特产'], ['好人家', '客栈'], ['老兵', '民宿'], ['小厨娘', '豆浆油条'],
  ['渔火', '海鲜排档'], ['遇龙', '旅拍'], ['阳朔', '啤酒鱼'], ['金桂', '桂林米粉'],
];
const SHOP_BG = ['#c2392b', '#1e6b3a', '#2b4ea0', '#d9a520', '#7a3b8a', '#b3541e', '#246b6b', '#8c1f3d',
  '#0f5c8c', '#a8321e', '#3d6b2b', '#6b2b5c', '#1f4f6b', '#8a6a1e', '#b03030', '#2f6b4f'];
const SHOP_W = 6 * 64, SHOP_H = Math.round(SHOPH * 64);

// 西街门面体: 4=红漆木柱+格子门窗, 5=青砖勒脚+木板门+格子窗
function drawXijieBody(d, n, variant, bodyTop, bodyBot) {
  const H = bodyBot - bodyTop;
  if (variant === 4) {
    d.fillStyle = '#4a2f1d'; d.fillRect(6, bodyTop, SHOP_W - 12, H);
    n.fillStyle = '#0a0704'; n.fillRect(6, bodyTop, SHOP_W - 12, H);
    const lat = (x0, x1, y0, y1) => {
      d.fillStyle = 'rgba(58,40,24,0.9)'; d.fillRect(x0, y0, x1 - x0, y1 - y0);
      d.strokeStyle = '#8a5a34'; d.lineWidth = 2;
      for (let x = x0; x <= x1; x += 11) { d.beginPath(); d.moveTo(x, y0); d.lineTo(x, y1); d.stroke(); }
      for (let y = y0; y <= y1; y += 11) { d.beginPath(); d.moveTo(x0, y); d.lineTo(x1, y); d.stroke(); }
      d.strokeStyle = '#5f3a20'; d.lineWidth = 3; d.strokeRect(x0, y0, x1 - x0, y1 - y0);
      n.fillStyle = 'rgba(255,186,105,0.85)'; n.fillRect(x0, y0, x1 - x0, y1 - y0);
      n.strokeStyle = '#241408'; n.lineWidth = 2;
      for (let x = x0; x <= x1; x += 11) { n.beginPath(); n.moveTo(x, y0); n.lineTo(x, y1); n.stroke(); }
      for (let y = y0; y <= y1; y += 11) { n.beginPath(); n.moveTo(x0, y); n.lineTo(x1, y); n.stroke(); }
    };
    lat(SHOP_W * 0.10, SHOP_W * 0.44, bodyTop + 10, bodyBot - 6);
    lat(SHOP_W * 0.56, SHOP_W * 0.90, bodyTop + 10, bodyBot - 6);
    for (const cx of [SHOP_W * 0.055, SHOP_W * 0.5, SHOP_W * 0.945]) {
      d.fillStyle = '#8c2f22'; d.fillRect(cx - 9, bodyTop, 18, H);
      d.fillStyle = 'rgba(0,0,0,0.25)'; d.fillRect(cx + 5, bodyTop, 4, H);
      d.fillStyle = 'rgba(255,255,255,0.10)'; d.fillRect(cx - 9, bodyTop, 3, H);
    }
  } else {
    d.fillStyle = '#8e9089'; d.fillRect(6, bodyTop, SHOP_W - 12, H);
    d.strokeStyle = 'rgba(0,0,0,0.18)'; d.lineWidth = 1;
    for (let y = bodyTop; y < bodyBot; y += 7) { d.beginPath(); d.moveTo(6, y + 0.5); d.lineTo(SHOP_W - 6, y + 0.5); d.stroke(); }
    n.fillStyle = '#0b0c0b'; n.fillRect(6, bodyTop, SHOP_W - 12, H);
    const dw = SHOP_W * 0.30;
    d.fillStyle = '#5f4128'; d.fillRect(SHOP_W / 2 - dw / 2, bodyTop + 6, dw, H - 10);
    d.strokeStyle = 'rgba(0,0,0,0.35)'; d.lineWidth = 2;
    for (let x = SHOP_W / 2 - dw / 2 + 8; x < SHOP_W / 2 + dw / 2; x += 9) { d.beginPath(); d.moveTo(x, bodyTop + 6); d.lineTo(x, bodyBot - 4); d.stroke(); }
    n.fillStyle = 'rgba(255,170,90,0.5)'; n.fillRect(SHOP_W / 2 - dw / 2, bodyTop + 6, dw, H - 10);
    n.fillStyle = '#1a0f06';
    for (let x = SHOP_W / 2 - dw / 2 + 8; x < SHOP_W / 2 + dw / 2; x += 9) n.fillRect(x, bodyTop + 6, 2, H - 10);
    for (const [x0, x1] of [[SHOP_W * 0.10, SHOP_W * 0.36], [SHOP_W * 0.64, SHOP_W * 0.90]]) {
      d.fillStyle = 'rgba(58,40,24,0.9)'; d.fillRect(x0, bodyTop + 14, x1 - x0, H * 0.5);
      d.strokeStyle = '#6b4a2f'; d.lineWidth = 2;
      for (let x = x0; x <= x1; x += 10) { d.beginPath(); d.moveTo(x, bodyTop + 14); d.lineTo(x, bodyTop + 14 + H * 0.5); d.stroke(); }
      d.beginPath(); d.moveTo(x0, bodyTop + 14 + H * 0.25); d.lineTo(x1, bodyTop + 14 + H * 0.25); d.stroke();
      n.fillStyle = 'rgba(255,186,105,0.85)'; n.fillRect(x0, bodyTop + 14, x1 - x0, H * 0.5);
      n.strokeStyle = '#241408'; n.lineWidth = 2;
      for (let x = x0; x <= x1; x += 10) { n.beginPath(); n.moveTo(x, bodyTop + 14); n.lineTo(x, bodyTop + 14 + H * 0.5); n.stroke(); }
    }
  }
  d.fillStyle = 'rgba(0,0,0,0.22)'; d.fillRect(6, bodyBot - 8, SHOP_W - 12, 8);
}

export function shopTexture(i) {
  const [day, d] = makeCanvas(SHOP_W, SHOP_H);
  const [night, n] = makeCanvas(SHOP_W, SHOP_H);
  const R = rng(400 + i * 37);
  const bg = SHOP_BG[i % SHOP_BG.length];
  const name = SHOP_NAMES[i % SHOP_NAMES.length].join('');
  const signH = Math.round(1.3 * 64);
  const variant = i >= 16 ? i - 12 : i % 4;   // 16/17: 西街门面

  for (const c of [d, n]) {
    c.fillStyle = '#1d2227'; c.fillRect(0, 0, SHOP_W, SHOP_H);
    c.fillStyle = bg; c.fillRect(0, 0, SHOP_W, signH);
    c.fillStyle = 'rgba(255,255,255,0.16)'; c.fillRect(0, 0, SHOP_W, 5);
    c.fillStyle = 'rgba(0,0,0,0.28)'; c.fillRect(0, signH - 6, SHOP_W, 6);
    c.strokeStyle = 'rgba(255,240,200,0.55)'; c.lineWidth = 3;
    c.strokeRect(7, 7, SHOP_W - 14, signH - 18);
  }
  const fs = name.length > 4 ? 40 : 48;
  for (const [c, fg] of [[d, '#fdf3d6'], [n, '#fffaf0']] as const) {
    c.fillStyle = fg;
    c.font = `bold ${fs}px "Noto Sans CJK SC","Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(name, SHOP_W / 2, signH / 2 - 2);
  }
  // 招牌角标
  d.fillStyle = '#f6d24a'; d.beginPath(); d.arc(SHOP_W - 34, 30, 18, 0, 7); d.fill();
  d.fillStyle = '#7a1d14'; d.font = 'bold 18px system-ui,sans-serif'; d.textAlign = 'center'; d.textBaseline = 'middle';
  d.fillText('正', SHOP_W - 34, 31);

  const bodyTop = signH + 6, bodyBot = SHOP_H - 8;
  if (variant === 1) {
    // 卷帘门
    for (const [c, base] of [[d, '#8d9297'], [n, '#101316']] as const) {
      c.fillStyle = base; c.fillRect(10, bodyTop, SHOP_W - 20, bodyBot - bodyTop);
      c.strokeStyle = c === d ? 'rgba(0,0,0,0.22)' : 'rgba(255,255,255,0.04)'; c.lineWidth = 1;
      for (let y = bodyTop + 6; y < bodyBot; y += 8) { c.beginPath(); c.moveTo(10, y); c.lineTo(SHOP_W - 10, y); c.stroke(); }
    }
    d.fillStyle = 'rgba(0,0,0,0.25)'; d.fillRect(10, bodyBot - 16, SHOP_W - 20, 16);
  } else if (variant === 4 || variant === 5) {
    drawXijieBody(d, n, variant, bodyTop, bodyBot);
  } else {
    // 玻璃门脸
    const g = d.createLinearGradient(0, bodyTop, 0, bodyBot);
    g.addColorStop(0, '#8194a2'); g.addColorStop(0.5, '#516470'); g.addColorStop(1, '#33424c');
    d.fillStyle = g; d.fillRect(8, bodyTop, SHOP_W - 16, bodyBot - bodyTop);
    // 店内: 吊顶灯带 + 货架 + 货品, 免得整面玻璃是一块黑
    d.fillStyle = 'rgba(255,236,190,0.55)'; d.fillRect(20, bodyTop + 8, SHOP_W - 40, 7);
    for (let sy = bodyTop + 46; sy < bodyBot - 30; sy += 40) {
      d.fillStyle = 'rgba(24,28,32,0.6)'; d.fillRect(18, sy, SHOP_W * 0.44, 5);
      for (let k = 0; k < 9; k++) {
        const gw = 9 + R() * 12, gx = 20 + R() * (SHOP_W * 0.42 - gw);
        d.fillStyle = `hsl(${Math.floor(R() * 360)},${35 + R() * 30}%,${48 + R() * 22}%)`;
        d.fillRect(gx, sy - 16 - R() * 8, gw, 16 + R() * 8);
      }
    }
    d.fillStyle = 'rgba(255,255,255,0.10)';
    d.beginPath(); d.moveTo(40, bodyTop); d.lineTo(110, bodyTop); d.lineTo(60, bodyBot); d.lineTo(-10, bodyBot); d.closePath(); d.fill();
    d.strokeStyle = '#9aa0a5'; d.lineWidth = 3;
    d.strokeRect(8, bodyTop, SHOP_W - 16, bodyBot - bodyTop);
    d.beginPath(); d.moveTo(SHOP_W / 2, bodyTop); d.lineTo(SHOP_W / 2, bodyBot); d.stroke();
    d.beginPath(); d.moveTo(SHOP_W * 0.27, bodyTop); d.lineTo(SHOP_W * 0.27, bodyBot); d.stroke();
    d.beginPath(); d.moveTo(SHOP_W * 0.73, bodyTop); d.lineTo(SHOP_W * 0.73, bodyBot); d.stroke();
    // 门把手
    d.fillStyle = '#d8dde0'; d.fillRect(SHOP_W / 2 - 9, bodyTop + 70, 5, 26); d.fillRect(SHOP_W / 2 + 4, bodyTop + 70, 5, 26);
    if (variant === 3) {
      // 菜单牌
      d.fillStyle = '#f1ead8'; d.fillRect(SHOP_W * 0.76, bodyTop + 12, 74, 92);
      d.fillStyle = '#7a2a22'; d.font = 'bold 15px system-ui,sans-serif'; d.textAlign = 'left'; d.textBaseline = 'top';
      ['啤酒鱼', '米粉', '酸嘢', '凉茶'].forEach((t, k) => d.fillText(t, SHOP_W * 0.76 + 8, bodyTop + 20 + k * 20));
    }
    if (variant === 2) {
      // 柜台
      d.fillStyle = '#5a4634'; d.fillRect(20, bodyBot - 60, SHOP_W * 0.42, 60);
      d.fillStyle = '#7a6248'; d.fillRect(20, bodyBot - 64, SHOP_W * 0.42, 8);
    }
    // 夜间店内透光
    const g2 = n.createLinearGradient(0, bodyTop, 0, bodyBot);
    g2.addColorStop(0, 'rgba(255,220,150,0.98)'); g2.addColorStop(1, 'rgba(255,170,85,0.6)');
    n.fillStyle = '#07090c'; n.fillRect(0, signH, SHOP_W, SHOP_H - signH);
    n.fillStyle = g2; n.fillRect(10, bodyTop + 2, SHOP_W - 20, bodyBot - bodyTop - 4);
    // 货架/货品剪影: 夜里从外面看是暗的, 室内灯光从缝里透出来
    n.fillStyle = 'rgba(70,40,22,0.75)';
    for (let sy = bodyTop + 46; sy < bodyBot - 30; sy += 40) n.fillRect(18, sy, SHOP_W * 0.44, 6);
    for (let k = 0; k < 16; k++) {
      const gw = 12 + ((k * 37) % 14), gx = 20 + ((k * 53) % Math.floor(SHOP_W * 0.42 - gw));
      const sy = bodyTop + 46 + (k % 3) * 40;
      n.fillRect(gx, sy - 18, gw, 18);
    }
    n.fillStyle = 'rgba(45,28,16,0.55)';
    n.fillRect(SHOP_W * 0.14, bodyTop + 26, 18, bodyBot - bodyTop - 40);
    n.fillRect(SHOP_W * 0.62, bodyTop + 34, 26, bodyBot - bodyTop - 48);
    n.fillRect(SHOP_W * 0.80, bodyTop + 20, 16, bodyBot - bodyTop - 34);
  }
  // 台阶
  d.fillStyle = '#6c6f72'; d.fillRect(0, bodyBot, SHOP_W, 8);
  d.fillStyle = 'rgba(0,0,0,0.25)'; d.fillRect(0, bodyBot, SHOP_W, 2);
  n.fillStyle = '#0b0d10'; n.fillRect(0, bodyBot, SHOP_W, 8);
  return {
    day: canvasTexture(day, { repeat: false, aniso: 8 }),
    night: canvasTexture(night, { repeat: false, aniso: 4 }),
  };
}

// ---------------- 竖招牌(灯箱) ----------------
const SIGN_NAMES = ['啤酒鱼', '桂林米粉', '客栈', '奶茶', '特产', '旅拍', '螺蛳粉', '咖啡', '茶坊', '织物', '酒坊', '书屋'];
const SIGN_BG = ['#c0392b', '#1f6f8b', '#b8860b', '#2e7d5b', '#7b3f8f', '#c2571e', '#b03030', '#3b5b9a', '#1e5343', '#32465a', '#793124', '#485233'];

export function signTexture(i) {
  const W = 96, H = 300;
  const [day, d] = makeCanvas(W, H);
  const [night, n] = makeCanvas(W, H);
  const bg = SIGN_BG[i % SIGN_BG.length];
  const name = SIGN_NAMES[i % SIGN_NAMES.length];
  for (const c of [d, n]) {
    c.fillStyle = bg; c.fillRect(0, 0, W, H);
    c.strokeStyle = 'rgba(255,245,215,0.7)'; c.lineWidth = 4;
    c.strokeRect(6, 6, W - 12, H - 12);
  }
  const chars = [...name];
  const fs = Math.min(58, Math.floor((H - 40) / chars.length) - 6);
  for (const [c, fg] of [[d, '#fff6dc'], [n, '#ffffff']] as const) {
    c.fillStyle = fg;
    c.font = `bold ${fs}px "Noto Sans CJK SC","Microsoft YaHei","PingFang SC",system-ui,sans-serif`;
    c.textAlign = 'center'; c.textBaseline = 'middle';
    const step = (H - 40) / chars.length;
    chars.forEach((ch, k) => c.fillText(ch, W / 2, 20 + step * (k + 0.5)));
  }
  return {
    day: canvasTexture(day, { repeat: false, aniso: 8 }),
    night: canvasTexture(night, { repeat: false, aniso: 4 }),
  };
}

// ---------------- 路面/人行道/屋面 ----------------
export function asphaltTexture() {
  const N = 512;                       // 16m x 16m
  const [cv, c] = makeCanvas(N, N);
  const R = rng(11);
  c.fillStyle = '#3d3f45'; c.fillRect(0, 0, N, N);
  for (let i = 0; i < 12000; i++) {
    const a = R() * 0.15;
    c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${a})` : `rgba(0,0,0,${a * 1.5})`;
    c.fillRect(R() * N, R() * N, 1 + R() * 2, 1 + R() * 2);
  }
  // 磨损/修补色差: 用软边, 硬边矩形贴在路面上像悬浮的半透明贴片
  for (let i = 0; i < 6; i++) {
    const x = R() * N, y = R() * N, r = 40 + R() * 70;
    const dark = R() > 0.5;
    const g = c.createRadialGradient(x, y, r * 0.15, x, y, r);
    g.addColorStop(0, dark ? 'rgba(20,20,24,0.22)' : 'rgba(88,90,96,0.17)');
    g.addColorStop(1, dark ? 'rgba(20,20,24,0)' : 'rgba(88,90,96,0)');
    c.fillStyle = g;
    c.beginPath(); c.ellipse(x, y, r, r * (0.45 + R() * 0.5), R() * 3.14, 0, 7); c.fill();
  }
  c.strokeStyle = 'rgba(14,14,17,0.30)'; c.lineWidth = 1.0;
  for (let i = 0; i < 4; i++) {
    let x = R() * N, y = R() * N;
    c.beginPath(); c.moveTo(x, y);
    for (let k = 0; k < 12; k++) { x += (R() - 0.5) * 44; y += (R() - 0.5) * 44; c.lineTo(x, y); }
    c.stroke();
  }
  for (let i = 0; i < 7; i++) {
    const x = R() * N, y = R() * N, r = 10 + R() * 26;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(8,8,10,0.34)'); g.addColorStop(1, 'rgba(8,8,10,0)');
    c.fillStyle = g; c.beginPath(); c.arc(x, y, r, 0, 7); c.fill();
  }
  // 井盖
  c.fillStyle = '#2a2c30'; c.beginPath(); c.arc(256, 256, 20, 0, 7); c.fill();
  c.strokeStyle = '#55585e'; c.lineWidth = 2; c.beginPath(); c.arc(256, 256, 18, 0, 7); c.stroke();
  c.strokeStyle = '#3c3f44'; c.lineWidth = 1.5;
  for (let k = -12; k <= 12; k += 6) { c.beginPath(); c.moveTo(256 + k, 240); c.lineTo(256 + k, 272); c.stroke(); }
  return canvasTexture(cv, { aniso: 16 });
}

export function sidewalkTexture() {
  const N = 256;                       // 4.0m 宽 x 4.0m 长 (SW_IN+SW_W)
  const [cv, c] = makeCanvas(N, N);
  const R = rng(23);
  c.fillStyle = '#8a8983'; c.fillRect(0, 0, N, N);
  // 错缝铺砖 0.48m x 0.24m, 单砖明度差要小, 否则整条路像噪点
  const tw = 32, th = 16;
  for (let r = 0; r * th < N; r++) {
    const off = (r % 2) ? tw / 2 : 0;
    for (let x = -tw; x < N + tw; x += tw) {
      const g = 132 + Math.floor(R() * 14);
      c.fillStyle = `rgb(${g + 4},${g + 2},${g - 4})`;
      c.fillRect(x + off + 1, r * th + 1, tw - 2, th - 2);
    }
  }
  // 靠路缘一侧的深色石条 (u=0 永远是路缘侧)
  c.fillStyle = 'rgba(58,58,56,0.30)';
  c.fillRect(0, 0, Math.round(0.32 * (N / 4.0)), N);
  // 盲道: 沿人行道方向连续, 所以画成贯穿 v 的竖条
  const x0 = Math.round(1.55 * (N / 4.0)), w = Math.round(0.4 * (N / 4.0));
  c.fillStyle = '#c9a227'; c.fillRect(x0, 0, w, N);
  c.fillStyle = 'rgba(0,0,0,0.20)';
  for (let y = 4; y < N; y += 12) c.fillRect(x0 + 3, y, w - 6, 6);
  for (let i = 0; i < 8; i++) {
    c.fillStyle = `rgba(40,40,36,${0.03 + R() * 0.04})`;
    c.beginPath(); c.ellipse(R() * N, R() * N, 10 + R() * 22, 6 + R() * 14, R() * 3.14, 0, 7); c.fill();
  }
  return canvasTexture(cv, { aniso: 16 });
}

export function cobbleTexture() {
  const N = 512;                       // 4m x 4m
  const [cv, c] = makeCanvas(N, N);
  const R = rng(31);
  c.fillStyle = '#4f4d47'; c.fillRect(0, 0, N, N);
  const tw = 76, th = 38;
  for (let r = 0; r * th < N; r++) {
    const off = r % 2 ? tw / 2 : 0;
    for (let x = -tw; x < N + tw; x += tw) {
      const v = R();
      const g = 104 + Math.floor(v * 44);
      const warm = R() * 10;
      c.fillStyle = `rgb(${g + warm},${g + warm * 0.4},${g - 8})`;
      c.fillRect(x + off + 2, r * th + 2, tw - 4, th - 4);
      if (R() < 0.25) {
        c.fillStyle = `rgba(70,84,52,${0.10 + R() * 0.16})`;   // 缝里青苔
        c.fillRect(x + off + 2, r * th + th - 8, tw - 4, 6);
      }
    }
  }
  for (let i = 0; i < 3000; i++) {
    c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${R() * 0.08})` : `rgba(0,0,0,${R() * 0.10})`;
    c.fillRect(R() * N, R() * N, 1 + R() * 2, 1 + R() * 2);
  }
  return canvasTexture(cv, { aniso: 16 });
}

export function slabTexture() {
  const N = 640;                       // 8m x 8m; 青石板 1m 长(沿街) x 0.5m 宽
  const [cv, c] = makeCanvas(N, N);
  const R = rng(77);
  c.fillStyle = '#565b60'; c.fillRect(0, 0, N, N);   // 缝底
  const sw = 40, sh = 80;
  for (let r = 0; r * sh < N; r++) {
    const off = r % 2 ? sw / 2 : 0;
    for (let x = -sw; x < N + sw; x += sw) {
      const L = 44 + R() * 14;
      c.fillStyle = `hsl(${192 + R() * 14}, ${5 + R() * 4}%, ${L}%)`;
      c.fillRect(x + off + 1.5, r * sh + 1.5, sw - 3, sh - 3);
      c.fillStyle = 'rgba(255,255,255,0.05)';
      c.fillRect(x + off + 1.5, r * sh + 1.5, sw - 3, 2);
    }
  }
  for (let i = 0; i < 260; i++) {
    c.fillStyle = `rgba(30,34,36,${0.03 + R() * 0.05})`;
    c.fillRect(R() * N, R() * N, 2 + R() * 10, 2 + R() * 8);
  }
  for (let i = 0; i < 40; i++) {
    c.fillStyle = `rgba(210,214,210,${0.02 + R() * 0.03})`;
    c.beginPath(); c.arc(R() * N, R() * N, 8 + R() * 30, 0, 7); c.fill();
  }
  return canvasTexture(cv, { aniso: 8 });
}

export function roofFlatTexture() {
  const N = 256;                       // 8m x 8m
  const [cv, c] = makeCanvas(N, N);
  const R = rng(41);
  c.fillStyle = '#7f8284'; c.fillRect(0, 0, N, N);
  for (let i = 0; i < 2500; i++) {
    c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${R() * 0.07})` : `rgba(0,0,0,${R() * 0.09})`;
    c.fillRect(R() * N, R() * N, 1 + R() * 2, 1 + R() * 2);
  }
  c.strokeStyle = 'rgba(0,0,0,0.16)'; c.lineWidth = 1.5;
  for (let k = 0; k <= N; k += 64) {
    c.beginPath(); c.moveTo(k, 0); c.lineTo(k, N); c.stroke();
    c.beginPath(); c.moveTo(0, k); c.lineTo(N, k); c.stroke();
  }
  for (let i = 0; i < 9; i++) {
    // 污渍要淡: 平屋面 8m 一循环, 画重了满屏都是同一个圆斑
    c.fillStyle = `rgba(35,36,38,${0.03 + R() * 0.045})`;
    c.beginPath();
    c.ellipse(R() * N, R() * N, 10 + R() * 26, 6 + R() * 16, R() * 3.14, 0, 7);
    c.fill();
  }
  return canvasTexture(cv, { aniso: 8 });
}

export function roofTileTexture() {
  const N = 256;                       // 4m x 4m
  const [cv, c] = makeCanvas(N, N);
  const R = rng(53);
  c.fillStyle = '#6a4a3c'; c.fillRect(0, 0, N, N);
  const rowH = 16, colW = 21;
  for (let r = 0; r * rowH < N; r++) {
    for (let x = 0; x < N; x += colW) {
      const v = R();
      const g = 96 + Math.floor(v * 30);
      c.fillStyle = `rgb(${g + 14},${g - 14},${g - 26})`;
      c.fillRect(x + 1, r * rowH, colW - 2, rowH - 3);
      c.fillStyle = 'rgba(0,0,0,0.30)';
      c.fillRect(x, r * rowH + rowH - 3, colW, 3);
    }
    c.fillStyle = 'rgba(255,240,220,0.08)';
    c.fillRect(0, r * rowH, N, 2);
  }
  for (let i = 0; i < 10; i++) {
    c.fillStyle = `rgba(30,34,26,${0.03 + R() * 0.05})`;
    c.beginPath();
    c.ellipse(R() * N, R() * N, 8 + R() * 20, 5 + R() * 12, R() * 3.14, 0, 7);
    c.fill();
  }
  return canvasTexture(cv, { aniso: 8 });
}

export function dirtTexture() {
  const N = 256;                       // 6m x 6m
  const [cv, c] = makeCanvas(N, N);
  const R = rng(67);
  c.fillStyle = '#847a66'; c.fillRect(0, 0, N, N);
  for (let i = 0; i < 5000; i++) {
    const v = R();
    c.fillStyle = v > 0.5 ? `rgba(255,250,235,${v * 0.10})` : `rgba(40,34,26,${v * 0.16})`;
    c.fillRect(R() * N, R() * N, 1 + R() * 2.5, 1 + R() * 2.5);
  }
  for (let i = 0; i < 14; i++) {
    c.fillStyle = `rgba(60,66,44,${0.06 + R() * 0.12})`;
    c.beginPath(); c.arc(R() * N, R() * N, 8 + R() * 28, 0, 7); c.fill();
  }
  return canvasTexture(cv, { aniso: 8 });
}

export function concreteTexture() {
  const N = 128;
  const [cv, c] = makeCanvas(N, N);
  const R = rng(71);
  c.fillStyle = '#77787a'; c.fillRect(0, 0, N, N);
  for (let i = 0; i < 1500; i++) {
    c.fillStyle = R() > 0.5 ? `rgba(255,255,255,${R() * 0.08})` : `rgba(0,0,0,${R() * 0.10})`;
    c.fillRect(R() * N, R() * N, 1 + R() * 2, 1 + R() * 2);
  }
  return canvasTexture(cv, { aniso: 4 });
}

// 地表细节: 地形网格一格 ~28m, 顶点色在街景级看就是一片平绿; 叠一张可平铺的明暗细节图
export function groundDetailTexture() {
  const N = 256;
  const [cv, c] = makeCanvas(N, N);
  const img = c.createImageData(N, N);
  const lat = (x, y, p) => hash((((x % p) + p) % p) * 7.31 + (((y % p) + p) % p) * 19.7);
  const smooth = (x, y, p) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const xf = x - xi, yf = y - yi;
    const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
    const a = lat(xi, yi, p), b = lat(xi + 1, yi, p), cc = lat(xi, yi + 1, p), d = lat(xi + 1, yi + 1, p);
    return lerp(lerp(a, b, u), lerp(cc, d, u), v);
  };
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const n = smooth(x / N * 16, y / N * 16, 16) * 0.55
        + smooth(x / N * 48, y / N * 48, 48) * 0.3
        + lat(x, y, 256) * 0.15;
      const g = 255 - Math.floor(n * 34);
      const i = (y * N + x) * 4;
      img.data[i] = g; img.data[i + 1] = g; img.data[i + 2] = g; img.data[i + 3] = 255;
    }
  }
  c.putImageData(img, 0, 0);
  return canvasTexture(cv, { aniso: 8 });
}

// 阳台栏杆: 透明底 + 竖杆, 配合 alphaTest
export function railTexture() {
  const N = 128;
  const [cv, c] = makeCanvas(N, N);
  c.clearRect(0, 0, N, N);
  c.fillStyle = '#6f7477';
  c.fillRect(0, 0, N, 10);
  c.fillRect(0, N - 12, N, 12);
  for (let x = 3; x < N; x += 16) c.fillRect(x, 0, 6, N);
  return canvasTexture(cv, { aniso: 4 });
}

// 遮阳棚: 竖条纹, 颜色由实例色决定
export function awningTexture() {
  const W = 128, H = 32;
  const [cv, c] = makeCanvas(W, H);
  for (let x = 0; x < W; x += 16) {
    c.fillStyle = (x / 16) % 2 ? '#ffffff' : '#b4b4b4';
    c.fillRect(x, 0, 16, H);
  }
  c.fillStyle = 'rgba(0,0,0,0.22)'; c.fillRect(0, H - 7, W, 7);
  return canvasTexture(cv, { aniso: 4 });
}
