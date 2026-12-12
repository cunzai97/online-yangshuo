import { NoColorSpace } from 'three';
import { makeCanvas, canvasTexture, rng } from './util.ts';

// 匾额、漆木、店内陈列色。门框从 160 到 352 像素，门楣离地 2.17m，与立体门柱对齐。
const shops = [
  ['桂花米粉', '#993a25', '#723920', '#d88d3c'],
  ['漓水茶坊', '#154e44', '#523327', '#6f9a74'],
  ['渔火啤酒鱼', '#632220', '#793329', '#df6138'],
  ['花间客栈', '#50352c', '#845337', '#b8604b'],
  ['岩下咖啡', '#263331', '#664837', '#af8149'],
  ['桂北织物', '#294761', '#4b3128', '#4d7c8e'],
  ['老街酿造', '#31201a', '#843529', '#bd4027'],
  ['山水书屋', '#464e35', '#694633', '#87a077'],
];

export function shopfront(i: number) {
  const [name, lacquer, wood, accent] = shops[i];
  // 日照、发光两次绘制用同一个种子，窗格、货品的轮廓重合。
  function paint(lit) {
    const [cv, c] = makeCanvas(512, 320);
    const random = rng(518 + 91 * i);
    const timber = lit ? '#1c0e09' : wood;
    const edge = lit ? '#482010' : '#bd8c5c';
    const shade = lit ? '#040202' : '#281b19';
    const rect = (x, y, w, h, color) => {
      c.fillStyle = color;
      c.fillRect(x, y, w, h);
    };
    const frame = (x, y, w, h, color, width = 1) => {
      c.strokeStyle = color;
      c.lineWidth = width;
      c.strokeRect(x, y, w, h);
    };
    const label = (text, x, y, size, color) => {
      c.font = `bold ${size}px "STKaiti","KaiTi","Noto Serif CJK SC","Songti SC",serif`;
      c.fillStyle = color;
      c.textAlign = 'center';
      c.textBaseline = 'middle';
      c.fillText(text, x, y);
    };
    rect(0, 0, 512, 320, timber);
    for (let x = 0; x < 512; x += 23) {
      rect(x, 0, 2, 320, '#160f0a77');
      rect(x + 2, 0, 1, 320, '#ebac6740');
    }
    for (let k = 0; k < 1100; k++) {
      rect(random() * 512, random() * 320, 0.7, random() * 38, k % 2 ? '#fff0ab16' : '#13060042');
    }

    // 临街橱窗，书脊、扎染布、酒坛与后排灯具。
    for (const [x, w] of [[18, 134], [168, 176], [360, 134]]) {
      const door = x === 168;
      const bottom = door ? 284 : 256;
      const g = c.createLinearGradient(0, 133, 0, bottom);
      g.addColorStop(0, lit ? '#673014' : '#251e1a');
      g.addColorStop(0.48, lit ? '#f6b35e' : '#90775d');
      g.addColorStop(1, lit ? '#602f11' : '#292526');
      rect(x, 133, w, bottom - 133, g);
      for (let u = 5; u < w; u += 15) rect(x + u, 133, 2, 94, '#35211751');
      if (door) {
        rect(x + 18, 202, w - 36, 47, shade);
        rect(x + 15, 199, w - 30, 4, edge);
        for (let u = 24; u < w - 20; u += 13) rect(x + u, 208, 9, 37, timber);
        for (let u = -3; u <= 3; u++) {
          c.beginPath(); c.moveTo(256 + u * 12, 248); c.lineTo(256 + u * 28, 284);
          c.strokeStyle = '#381e1677'; c.lineWidth = 1; c.stroke();
        }
      } else if (i === 5) {
        for (let k = 0; k < 5; k++) {
          const ax = x + 4 + k * 26, h = 78 + random() * 23;
          rect(ax, 143, 23, h, k % 2 ? '#2c5060' : '#822f2a');
          for (let v = 0; v < h - 9; v += 11) {
            rect(ax + 2, 147 + v, 19, 2, '#eac788');
            rect(ax + 10, 151 + v, 4, 4, '#ede1c4');
          }
        }
      } else {
        for (const y of [195, 222, 249]) {
          for (let u = 5; u < w - 14;) {
            const bw = i === 7 ? 4 + random() * 4 : 10 + random() * 7;
            const h = 11 + random() * 10;
            const color = [accent, '#b39863', '#426055', '#813622', '#5c4234'][Math.floor(random() * 5)];
            if (i === 6 || i === 1) {
              c.fillStyle = i === 6 ? '#38241d' : color;
              c.beginPath(); c.ellipse(x + u + bw / 2, y - h / 2, bw / 2, h / 2, 0, 0, 7); c.fill();
              rect(x + u + 2, y - h, bw - 4, 3, i === 6 ? '#c73220' : '#331c0e');
            } else rect(x + u, y - h, bw - 1, h, color);
            rect(x + u + 2, y - h + 5, bw - 4, i === 7 ? 2 : 5, '#ffe0a2bb');
            u += bw + 1;
          }
          rect(x, y, w, 5, shade);
          rect(x, y, w, 1, edge);
        }
      }
      for (const offset of [0.26, 0.74]) {
        const ax = x + w * offset, ay = 147 + random() * 15;
        const halo = c.createRadialGradient(ax, ay, 2, ax, ay, 34);
        halo.addColorStop(0, lit ? '#fff2a5' : '#ffc67488');
        halo.addColorStop(1, '#ffaa4200');
        rect(ax - 34, 133, 68, 65, halo);
        rect(ax - 1, 133, 2, ay - 133, shade);
        rect(ax - 9, ay - 5, 18, 7, '#602c18');
        rect(ax - 8, ay + 2, 16, 3, '#ffebaa');
      }
      // 玻璃倒影与嵌板
      if (!lit) {
        c.fillStyle = '#abd0db35';
        c.beginPath(); c.moveTo(x, 133); c.lineTo(x + w, 133);
        c.lineTo(x + w, 154); c.lineTo(x, 210); c.fill();
      }
      const panels = door ? 2 : 3;
      const step = w / panels;
      for (let k = 0; k < panels; k++) {
        const u = x + k * step;
        frame(u, 133, step, bottom - 133, shade, 5);
        frame(u + 3, 136, step - 6, bottom - 139, edge);
        frame(u + 4, bottom + 7, step - 8, 299 - bottom, shade, 3);
        frame(u + 7, bottom + 10, step - 14, 293 - bottom, edge);
      }
      if (door) for (const u of [246, 262]) {
        rect(u, 210, 4, 34, '#9c6437');
        rect(u + 1, 211, 1, 32, '#ffda8c');
      }
    }

    // 通花横窗、收边与压在门头下的阴影。
    rect(12, 104, 488, 21, lit ? '#e4a354' : '#493931');
    for (let x = 12; x < 499; x += 27) {
      frame(x, 104, 27, 21, shade, 3);
      frame(x + 6, 108, 15, 13, timber, 3);
      rect(x + 12, 104, 3, 9, timber);
    }
    rect(0, 126, 512, 6, shade);
    rect(0, 310, 512, 10, lit ? '#090704' : '#635e54');
    const shadow = c.createLinearGradient(0, 100, 0, 155);
    shadow.addColorStop(0, '#1209049c'); shadow.addColorStop(1, '#12090400');
    rect(0, 100, 512, 55, shadow);

    // 招牌为独立漆匾，按字数留出印章和金色回纹。
    const w = name.length * 65 + 118, left = (512 - w) / 2;
    rect(0, 0, 512, 19, shade);
    rect(left - 4, 22, w + 8, 80, shade);
    rect(left, 22, w, 75, lacquer);
    for (let k = 0; k < 130; k++) rect(left + random() * (w - 68), 23 + random() * 72, random() * 68, 1, '#33140122');
    const gold = lit ? '#ffcc75' : '#efcd83';
    frame(left + 4, 26, w - 8, 67, gold, 1.5);
    for (const x of [left + 10, left + w - 22]) {
      for (const y of [31, 76]) frame(x, y, 12, 12, gold, 2);
    }
    for (let k = 0; k < name.length; k++) {
      const x = 251 + (k - (name.length - 1) / 2) * 65;
      label(name[k], x + 2, 61, 53, shade);
      label(name[k], x, 58, 53, i % 3 === 1 ? '#fff2cb' : gold);
    }
    rect(left + w - 47, 51, 19, 25, '#b52d1e');
    label('桂', left + w - 38, 64, 15, '#ffe6b0');
    return canvasTexture(cv, { repeat: false, aniso: lit ? 4 : 8 });
  }
  // 抛光橱窗和漆匾响应街景环境光，木窗棂仍保留哑光。
  const [roughness,c] = makeCanvas(256,160);
  c.fillStyle='#fff'; c.fillRect(0,0,256,160);
  c.fillStyle='#aaa'; c.fillRect(38,14,180,30);
  for (const [x,w,n] of [[18,134,3],[168,176,2],[360,134,3]]) {
    c.fillStyle='#505050';
    for (let k=0;k<n;k++) c.fillRect((x+k*w/n+4)/2,69,(w/n-8)/2,56);
  }
  const map=canvasTexture(roughness,{repeat:false,aniso:2});
  map.colorSpace=NoColorSpace;
  return { day: paint(false), night: paint(true), roughness:map };
}
