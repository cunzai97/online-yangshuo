import * as THREE from 'three';
import { canvasTexture, makeCanvas, mergeGeos, rng } from './util.ts';

const walnut = 0x713c28, ebony = 0x412723, honey = 0xc6854d, gold = 0xe8bb69;
const porcelain = 0xfff1cc, ink = 0x263133, jade = 0x418c78, red = 0xc34a2e;
const signs = {
  0: ['桂花米粉','招牌卤菜粉   12','鲜汤牛肉粉   16','酸笋叉烧粉   15'],
  1: ['漓水茶坊','桂花乌龙','金桂红茶','山泉毛尖'],
  2: ['渔火啤酒鱼','漓江啤酒鱼','阳朔田螺酿','荷叶糯米饭'],
  3: ['花间客栈','前台接待','二楼客房','行李寄存'],
  4: ['岩下咖啡','桂花拿铁   26','手冲单品   32','青柠冷萃   24'],
  7: ['山水书屋','桂北风物','山水游记','诗歌散文'],
};

// 柜台背后的分店手绘招贴，山色、印章和菜单共用一张小图。
function panel(variant:number) {
  const [cv,c] = makeCanvas(768,352);
  const random = rng(761+variant);
  const [title,...items] = signs[variant];
  const base = ['#812f21','#174f48','#702e29','#633e31','#26383c','','','#4c5d46'][variant];
  c.fillStyle = '#fce5b8'; c.fillRect(0,0,768,352);
  c.fillStyle = '#df7541'; c.beginPath(); c.arc(337,157,46,0,Math.PI*2); c.fill();
  for (let row=0;row<3;row++) {
    c.fillStyle = ['#acaa86','#719078','#366258'][row];
    const bottom = 246+row*23;
    c.beginPath(); c.moveTo(0,bottom);
    for (let i=0;i<7;i++) {
      const x = i*75, top = bottom-19-random()*(119-row*13);
      c.bezierCurveTo(x+19,bottom-8,x+7,top,x+37,top);
      c.bezierCurveTo(x+68,top,x+53,bottom-12,x+75,bottom);
    }
    c.lineTo(0,bottom); c.fill();
  }
  c.fillStyle = '#97ad88'; c.fillRect(0,291,500,61);
  c.fillStyle = '#fff2c8';
  for (let i=0;i<26;i++) c.fillRect(random()*451,295+random()*46,random()*62,2);
  c.fillStyle = base; c.fillRect(458,0,310,352);
  c.textBaseline='middle'; c.textAlign='center';
  c.fillStyle = base; c.font='bold 68px "STKaiti","KaiTi","Noto Serif CJK SC",serif';
  c.fillText(title,211,70,369);
  c.fillStyle = '#b63624'; c.fillRect(410,46,29,55);
  c.fillStyle = '#fff0cd'; c.font='21px serif'; c.fillText('阳',424,61); c.fillText('朔',424,85);
  c.font='bold 32px "STSong","Noto Serif CJK SC",serif';
  for (const [i,text] of items.entries()) {
    c.fillText(text,608,93+i*82,248);
    c.fillRect(491,129+i*82,232,1);
  }
  c.strokeStyle='#f6cc82'; c.lineWidth=3; c.strokeRect(11,11,746,330);
  return canvasTexture(cv,{repeat:false,aniso:2});
}

export function furnish(variant:number, detail:boolean) {
  const group = new THREE.Group();
  const blocks:{x:number,z:number,w:number,d:number,level:number}[] = [];
  const seat = {x:1.46,z:-3,yaw:-Math.PI/2};
  const random = rng(4870+variant);
  const tea = variant===1, fish = variant===2, inn = variant===3, coffee = variant===4, books = variant===7;
  const fabric = [0xb63e28,0x226c65,0x9e3428,0x9c493b,0x30666b,0,0,0x486b56][variant];
  const wood = tea || inn ? 0x77402b : coffee ? 0x935c38 : 0xa25328;
  const parts:Parameters<typeof mergeGeos>[0] = [];
  const cube = new THREE.BoxGeometry(), ball = new THREE.SphereGeometry(.5,9,6);
  const round = new THREE.CylinderGeometry(.5,.5,1,12), bowl = new THREE.CylinderGeometry(.5,.31,1,14);
  const shade = new THREE.CylinderGeometry(.30,.5,1,12);
  const shadows:THREE.Matrix4[] = [];
  const levelY = 3.45;
  function put(color:number,x:number,y:number,z:number,w:number,h:number,d:number,
               geo:THREE.BufferGeometry=cube,rz=0,ry=0) {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0,ry,rz,'YXZ'));
    m.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    parts.push({geo,m,c:new THREE.Color(color).toArray()});
  }
  function solid(x:number,z:number,w:number,d:number,level=0) {
    blocks.push({x,z,w,d,level});
    if (detail) shadows.push(new THREE.Matrix4().makeScale(w+.52,1,d+.52).setPosition(x,level*levelY+.013,z));
  }
  function lamp(x:number,y:number,z:number) {
    put(ebony,x,y+.03,z,.23,.06,.23,round);
    put(gold,x,y+.23,z,.04,.42,.04,round);
    put(0xffcc6c,x,y+.5,z,.39,.32,.39,shade);
    if (detail) for (const k of [-1,1]) put(walnut,x,y+.5+k*.15,z,.313-k*.072,.022,.313-k*.072,round);
  }
  function plant(x:number,z:number,y=0) {
    solid(x,z,.56,.56,y>0?1:0);
    put(fabric,x,y+.28,z,.56,.56,.56,bowl);
    if (detail) put(gold,x,y+.53,z,.57,.052,.57,round);
    for (let i=0;i<(detail?10:3);i++) {
      const a=i*2.4;
      put([0x29694c,0x539043,0x92ae52][i%3],x+.16*Math.cos(a),y+.89,z-.16*Math.sin(a),.19,1.11-.15*(i%3),.09,ball,-.29-(i%3)*.29,a);
    }
  }
  function rug(x:number,z:number,w:number,d:number,y=0) {
    put(fabric,x,y+.003,z,w,.006,d);
    if (!detail) return;
    for (const s of [-1,1]) {
      put(gold,x,y+.007,z+s*(d/2-.11),w-.16,.002,.04);
      put(gold,x+s*(w/2-.10),y+.007,z,.04,.002,d-.2);
      for (let i=-3;i<=3;i++) put(porcelain,x+i*w*.108,y+.008,z+s*(d/2-.24),.095,.002,.095,cube,0,.785);
    }
  }
  function chair(x:number,z:number,dir:number) {
    const wide = coffee || inn;
    solid(x,z,.57,wide?1.38:.55);
    const w = wide?1.38:.53;
    if (wide) {
      put(walnut,x,.19,z,.54,.34,w-.06);
      put(fabric,x,.35,z,.62,.20,w);
      put(fabric,x-dir*.29,.68,z,.13,.65,w);
      for (const s of [-1,1]) {
        put(fabric,x,.46,z+s*(w/2-.06),.64,.40,.12);
        if (detail) put(s>0?gold:0xd97340,x-dir*.13,.64,z+s*.29,.19,.4,.44,cube,dir*.21);
      }
      return;
    }
    put(wood,x,.4,z,.51,.10,w);
    if (!detail) {
      put(walnut,x,.18,z,.38,.36,.38);
      return;
    }
    for (const s of [-1,1]) {
      put(ebony,x+dir*.19,.18,z+s*.2,.064,.36,.064);
      put(walnut,x-dir*.2,.46,z+s*.2,.064,.92,.064);
    }
    put(walnut,x-dir*.2,.85,z,.08,.12,.52);
    for (const dz of [-.12,0,.12]) put(honey,x-dir*.2,.61,z+dz,.041,.37,.036);
    put(fabric,x+.027*dir,.441,z,.39,.025,.43);
  }
  function cup(x:number,z:number,y:number) {
    put(porcelain,x,y+.016,z,.2,.032,.2,round);
    put(tea?jade:porcelain,x,y+.086,z,.133,.12,.133,bowl);
    put(tea?0xbf6d29:0x51291f,x,y+.146,z,.116,.003,.116,round);
    if (coffee) put(0xe8ae64,x,y+.149,z,.066,.002,.088,round);
  }
  function dining(x:number,z:number) {
    const y = coffee || inn ? .58 : .76;
    const w = fish ? 1.4 : 1.19;
    if (tea || coffee || books || inn) rug(x,z,3.04,2.15);
    solid(x,z,w,1.4);
    put(wood,x,y-.06,z,w,.12,1.4,fish?round:cube);
    put(ebony,x,.09,z,.82,.15,.82,round);
    put(walnut,x,y*.43,z,.23,y*.86,.23,round);
    chair(x-1.07,z,1);
    chair(x+1.07,z,-1);
    if (!detail) return;
    if (!fish) put(fabric,x,y+.004,z,.32,.008,1.39);
    if (variant===0) {
      for (const s of [-1,1]) {
        put(porcelain,x+s*.36,y+.076,z,.32,.15,.32,bowl);
        put(0xd78229,x+s*.36,y+.153,z,.279,.009,.279,round);
        for (let i=0;i<8;i++) put(i%2 ? 0x589433 : 0xffeeb6,x+s*.36+.084*Math.cos(i),y+.167,z+.071*Math.sin(i),.05,.02,.04,ball);
        for (let i=0;i<2;i++) put(ebony,x+s*.36,y+.17,z+.035*i,.018,.42,.018,round,1.38);
      }
    } else if (fish) {
      put(porcelain,x,y+.045,z,.73,.08,.91,bowl);
      put(red,x,y+.09,z,.62,.02,.82,round);
      put(gold,x,y+.13,z,.32,.15,.59,ball);
      put(ink,x+.068,y+.188,z+.19,.036,.036,.036,ball);
      for (const s of [-1,1]) put(0xa0b65c,x+s*.205,y+.12,z,.09,.052,.37,ball);
      for (const s of [-1,1]) cup(x+s*.49,z,y);
    } else if (books) {
      put(red,x,y+.03,z,.52,.05,.38);
      for (const s of [-1,1]) put(porcelain,x+s*.12,y+.069,z,.245,.039,.34,cube,s*.11);
      lamp(x,y,z-.46);
    } else {
      for (const s of [-1,1]) cup(x+s*.345,z+.12,y);
      if (tea) {
        put(0x9b4325,x,y+.13,z-.19,.33,.26,.33,ball);
        put(0x73341e,x,y+.25,z-.19,.19,.052,.19,round);
        put(0x9b4325,x+.17,y+.16,z-.19,.065,.22,.065,round,-.92);
      } else lamp(x,y,z-.33);
    }
  }
  function shelf(x:number,z:number,w:number,side=0) {
    const yaw = -side*Math.PI/2;
    solid(x,z,side ? .49 : w,side ? w : .49);
    function piece(color:number,u:number,y:number,v:number,a:number,b:number,c:number,geo:THREE.BufferGeometry=cube) {
      put(color,x+u*Math.cos(yaw)+v*Math.sin(yaw),y,z-u*Math.sin(yaw)+v*Math.cos(yaw),a,b,c,geo,0,yaw);
    }
    piece(ebony,0,1.28,-.20,w,2.56,.09);
    for (const s of [-1,1]) piece(wood,s*(w-.08)/2,1.28,0,.08,2.56,.45);
    piece(walnut,0,.28,0,w,.56,.47);
    piece(honey,0,2.57,0,w+.09,.08,.53);
    if (!detail) return;
    const colors = [jade,red,0x37515f,honey,0xe1bb7a,0x783634,0x525633];
    for (let i=0;i<4;i++) {
      const y = .60+i*.49;
      piece(wood,0,y-.028,0,w,.056,.48);
      piece(gold,0,y-.046,.243,w,.009,.009);
      if (books || inn) {
        for (let u=-w/2+.1;u<w/2-.19;) {
          const width = .075+random()*.088, h=.26+random()*.144;
          piece(colors[Math.floor(random()*colors.length)],u+width*.5,y+h/2,.014,width-.007,h,.32);
          piece(porcelain,u+width*.5,y+.09,.176,width*.78,.028,.007);
          u+=width;
        }
      } else {
        for (let u=-w/2+.25;u<=w/2-.21;u+=.36) {
          const h = .245+random()*.105;
          piece(tea ? colors[i] : (fish?0x356247:0x9a482c),u,y+h/2,.02,.216,h,.216,round);
          piece(gold,u,y+h,.02,.223,.049,.223,round);
          piece(porcelain,u,y+.15,.125,.105,.10,.012);
          piece(red,u,y+.15,.134,.05,.054,.008);
        }
      }
    }
    for (const s of [-1,1]) {
      piece(wood,s*w*.24,.30,.238,w*.45,.42,.026);
      piece(gold,s*.081,.3,.262,.05,.05,.03);
    }
  }

  function aquarium() {
    const x = -3.91, z = -5.96;
    solid(x,z,.83,2.72);
    put(ebony,x,.43,z,.83,.86,2.72);
    put(0x156078,x-.33,1.43,z,.09,1.13,2.69);
    put(0x59bdbc,x,1.97,z,.77,.07,2.65);
    put(walnut,x,2.05,z,.87,.13,2.77);
    for (const s of [-1,1]) put(walnut,x,1.4,z+1.32*s,.78,1.11,.064);
    if (!detail) return;
    for (let i=0;i<9;i++) {
      const dx=x+random()*.29, y=1.11+random()*.68, dz=z-1+i*.245;
      put(i%3 ? 0xff9934 : 0xfff4ba,dx,y,dz,.12,.14,.34,ball);
      put(red,dx,y,dz-.18,.069,.129,.11,ball);
      put(ink,dx+.047,y+.027,dz+.086,.022,.027,.025,ball);
      put(0x95b768,x-.13,.95,dz,.13,.26+random()*.32,.16,ball,.43);
      put(0x90eee0,dx+.04,1.72+random()*.19,dz,.031,.031,.031,ball);
    }
    const pane = new THREE.Mesh(new THREE.PlaneGeometry(2.62,1.08),
      new THREE.MeshBasicMaterial({color:0x5ce5ee,transparent:true,opacity:.24,depthWrite:false}));
    pane.rotation.y = Math.PI/2;
    pane.position.set(x+.394,1.405,z);
    group.add(pane);
  }

  function counter() {
    if (fish) {
      // 正厅围桌，保留左右两侧通往水族箱、后厨的通道。
      for (const x of [-1.62,1.62]) {
        dining(x,-7.06);
        if (detail) {
          put(red,x,2.6,-7.06,.62,.56,.62,ball);
          put(gold,x,2.32,-7.06,.32,.065,.32,round);
          put(red,x,2.19,-7.06,.06,.23,.06,round);
          put(ebony,x,3.08,-7.06,.025,.56,.025);
        }
      }
      board();
      return;
    }
    if (books) {
      // 通顶书架和双面陈列台。
      shelf(0,-9.18,4.17);
      for (const s of [-1,1]) {
        const x = s*1.82;
        solid(x,-6.09,1.05,2.58);
        put(walnut,x,.46,-6.09,.92,.9,2.41);
        put(wood,x,.95,-6.09,1.05,.1,2.58);
        if (detail) {
          lamp(x,1,-6.8);
          for (let i=0;i<4;i++) for(let j=0;j<=i;j++) {
            put([red,honey,jade,0x304353][(i+j)%4],x+s*.162*(i%2),1.04+j*.078,-5.18-i*.39,.41,.075,.31,cube,0,.064*(i+j));
          }
        }
      }
      return;
    }
    if (tea) {
      // 茶席朝向街口，配竹帘、茶海和矮凳。
      const z = -7.01;
      solid(0,z,3.86,1.22);
      rug(0,z,4.75,3.55);
      put(wood,0,.65,z,3.86,.18,1.22);
      for(const side of [-1,1]) {
        put(walnut,side*1.55,.28,z,.32,.56,1.10);
        for (const d of [-1,1]) {
          const x=side*1.22;
          solid(x,z+d,.6,.59);
          put(ebony,x,.18,z+d,.5,.34,.5,round);
          put(jade,x,.37,z+d,.65,.13,.65,round);
        }
      }
      if (detail) {
        put(jade,0,.747,z,3.82,.015,.69);
        put(ebony,0,.784,z,1.37,.062,.77);
        for (const side of [-1,1]) {
          for (let i=0;i<3;i++) cup(side*(.73+i*.28),z+.15,.76);
          for (let i=0;i<23;i++) put(honey,side*2.7,3.21-i*.021,-5.74,2.75,.017,.045);
        }
        put(0xa04823,0,.99,z,.56,.42,.56,ball);
        put(0x743621,0,1.18,z,.33,.043,.33,round);
        put(0x993e18,0,1.24,z,.08,.08,.08,ball);
        put(0xa04823,.32,1.04,z,.12,.39,.12,round,-.99);
        put(0x77391d,-.29,1.03,z,.07,.37,.07,round,.52);
      }
      board();
      return;
    }
    const x = inn ? .72 : 0, z = inn ? -7.03 : -7.43;
    const width = inn?4.12:5.05;
    solid(x,z,width,.89);
    put(walnut,x,.49,z,width,.98,.88);
    put(ebony,x,.086,z,width+.04,.17,.89);
    put(honey,x,1,z,width+.12,.09,.98);
    put(fabric,x,.557,z+.447,width-.19,.71,.02);
    if (!detail) return;
    for (let i=-8;i<=8;i++) put(wood,x+i*(width-.23)/16,.55,z+.47,.054,.76,.04);
    put(gold,x,.912,z+.49,width,.035,.05);
    lamp(x+width*.39,1.045,z);
    // 柜台按店型摆放瓷碗、咖啡机或客栈铃。
    if (coffee) {
      put(ink,-.96,1.11,z,.98,.13,.60);
      put(0x908676,-.96,1.39,z-.14,.92,.51,.24);
      put(fabric,-.96,1.64,z,.99,.28,.59);
      for (const s of [-1,1]) {
        put(ink,-.96+s*.22,1.46,z+.15,.124,.15,.124,round);
        put(gold,-.96+s*.22,1.66,z+.302,.098,.096,.034,ball);
        cup(-.96+s*.22,z+.15,1.177);
        put(0x552d24,-.96+s*.22,1.92,z,.30,.28,.30,bowl);
        put(ink,-.96+s*.22,2.06,z,.326,.036,.326,round);
      }
    } else if (variant===0) {
      put(ink,-1.25,1.08,z,1.67,.07,.73);
      put(0xa6ac9f,-1.58,1.33,z,.52,.45,.52,round);
      put(ebony,-1.58,1.585,z,.58,.06,.58,round);
      put(ink,-1.58,1.66,z,.09,.1,.09,round);
      for (let i=0;i<5;i++) put(porcelain,-.86,1.165+.042*i,z,.31,.14,.31,bowl);
      for (let i=0;i<3;i++) {
        put(porcelain,.23+i*.38,1.11,z,.29,.143,.29,bowl);
        put([red,jade,gold][i],.23+i*.38,1.18,z,.25,.026,.25,round);
      }
    } else if (inn) {
      put(ebony,.5,1.067,z,.36,.04,.31,round);
      put(gold,.5,1.115,z,.28,.265,.28,ball);
      put(ebony,.5,1.27,z,.065,.058,.065,round);
      for(let i=0;i<3;i++) put(i===1 ? porcelain : fabric,-.39,1.09+i*.065,z,.54,.064,.39);
    }
    board();
  }
  function board() {
    if (!detail) return;
    const boardZ = -9.37;
    put(ebony,0,1.98,boardZ,3.97,1.85,.075);
    const art = new THREE.Mesh(new THREE.PlaneGeometry(3.8,1.73),
      new THREE.MeshBasicMaterial({map:panel(variant)}));
    art.position.set(0,1.98,boardZ+.042);
    group.add(art);
  }

  dining(2.53,-3);
  counter();
  if (inn) {
    rug(.2,-4.95,2.24,2.22);
    plant(-1.79,-4.8);
    plant(3.84,-6.72);
    // 二层留出街侧阳台与后侧楼梯的连通通道。
    const y=levelY;
    solid(2.58,-5.29,2.08,2.53,1);
    rug(2.58,-5.1,2.71,3.78,y);
    put(walnut,2.58,y+.28,-5.29,2.08,.50,2.53);
    put(honey,2.58,y+.68,-6.55,2.14,1.36,.13);
    put(porcelain,2.58,y+.56,-5.26,2.01,.28,2.39);
    put(0xe8b982,2.58,y+.72,-4.93,2.03,.077,1.57);
    put(fabric,2.58,y+.78,-4.53,2.05,.05,.43);
    for (const s of [-1,1]) put(0xfff5d4,2.58+s*.465,y+.79,-6,.83,.21,.46,ball);
    solid(3.94,-6.2,.54,.61,1);
    put(wood,3.94,y+.31,-6.2,.54,.62,.61);
    lamp(3.94,y+.62,-6.2);
    plant(3.78,-1.56,y);
    // 客房床尾织带、靠垫与后墙梳妆台，留出楼梯口的横向通道。
    solid(0,-9.14,2.58,.66,1);
    put(wood,0,y+.79,-9.14,2.64,.105,.70);
    for (const s of [-1,1]) {
      put(walnut,s*1.14,y+.39,-9.14,.13,.78,.56);
      put(honey,s*.60,y+.64,-9.08,1.16,.19,.53);
      put(gold,s*.6,y+.64,-8.8,.10,.055,.035);
      put(walnut,2.58+s*1.015,y+.92,-6.48,.11,.96,.15);
      put(0xa34630,2.58+s*.45,y+.95,-6.2,.67,.40,.19,ball);
      put(0xffdda3,2.58+s*.45,y+.946,-6.109,.092,.092,.02,cube,Math.PI/4);
      put(gold,2.58,y+.81,-4.53+s*.16,2.036,.02,.03);
    }
    if (detail) {
      for (let i=-4;i<=4;i++) put(porcelain,2.58+i*.2,y+.812,-4.53,.092,.016,.092,cube,0,Math.PI/4);
      for (let i=0;i<3;i++) put(i===1 ? gold:jade,.77,y+.88+i*.061,-9.12,.42,.062,.29,cube,0,i*.2);
      lamp(-.83,y+.85,-9.12);
      for (let i=0;i<10;i++) put(walnut,1.73+.19*i,y+1.09,-6.47,.052,.54,.07);
    }
  } else {
    dining(-2.53,-2.55);
    shelf(-3.19,-9.18,2.08);
    shelf(3.19,-9.18,2.08);
    if (fish) aquarium();
    else shelf(-4.03,-6.12,books?3.45:2.89,-1);
    if (books || tea) shelf(4.03,-6.18,3.33,1);
    else plant(3.79,-5.87);
    plant(-3.82,-.65);
    if (variant===0) {
      solid(2.54,-5.48,1.71,.66);
      put(wood,2.54,.43,-5.48,1.71,.86,.66);
      put(honey,2.54,.92,-5.48,1.83,.12,.73);
      if (detail) for(let i=0;i<4;i++) cup(1.92+i*.4,-5.45,.98);
    }
  }

  const furniture = new THREE.Mesh(mergeGeos(parts),new THREE.MeshStandardMaterial({
    vertexColors:true,roughness:.83,emissive:0x20170f,
  }));
  group.add(furniture);
  if (shadows.length) {
    const [cv,c] = makeCanvas(64,64);
    const fade = c.createRadialGradient(32,32,3,32,32,32);
    fade.addColorStop(0,'#160e0bc9'); fade.addColorStop(.59,'#160e0b62'); fade.addColorStop(1,'#160e0b00');
    c.fillStyle=fade; c.fillRect(0,0,64,64);
    const patches = new THREE.InstancedMesh(new THREE.PlaneGeometry(1,1).rotateX(-Math.PI/2),
      new THREE.MeshBasicMaterial({map:canvasTexture(cv,{repeat:false}),transparent:true,depthWrite:false,
        polygonOffset:true,polygonOffsetFactor:-1,polygonOffsetUnits:-1}),shadows.length);
    shadows.forEach((m,i)=>patches.setMatrixAt(i,m));
    group.add(patches);
  }
  return {group,blocks,seat};
}
