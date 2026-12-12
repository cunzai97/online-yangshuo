import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { canvasTexture, makeCanvas, mergeGeos, rng } from './util.ts';
import { timberFinish, timberGeometry } from './finishes.ts';
import { innCat } from './innCat.ts';

// 上段为漆匾，中段为临江山水挂画，底段为灯笼的透光绢面。
function artwork(name:string, lacquer:number, variant:number) {
  const [cv,c] = makeCanvas(512,512);
  const random = rng(304+variant);
  const fill = (color:string,x:number,y:number,w:number,h:number) => {
    c.fillStyle = color;
    c.fillRect(x,y,w,h);
  };
  const border = (x:number,y:number,w:number,h:number) => c.strokeRect(x,y,w,h);
  fill('#'+new THREE.Color(lacquer).getHexString(),0,0,512,108);
  for (let i=0;i<260;i++) fill('#160d0a22',random()*512,random()*108,70*random(),1);
  c.strokeStyle = '#e2af63'; c.lineWidth = 2;
  border(8,7,496,94); border(12,11,488,86);
  for (const x of [14,482]) for (const y of [13,79]) {
    border(x,y,16,16); border(x+5,y+5,6,6);
  }
  const text = (word:string,x:number,y:number,size:number,color:string) => {
    c.fillStyle = color;
    c.font = 'bold '+size+'px "STKaiti","KaiTi","Noto Serif CJK SC","Songti SC",serif';
    c.textAlign = 'center'; c.textBaseline = 'middle';
    c.fillText(word,x,y);
  };
  for (let i=0;i<name.length;i++) {
    const x = 241 + (i-(name.length-1)/2)*(name.length === 5 ? 79 : 92);
    text(name[i],x+2,58,69,'#1d0d08');
    text(name[i],x,55,69,'#ffe5a8');
  }
  fill('#b63120',457,40,27,32);
  text('桂',470,57,22,'#fff1be');

  fill('#ebd4ab',0,108,512,276);
  c.fillStyle = '#c96339';
  c.beginPath(); c.arc(115+variant*26,171,25,0,2*Math.PI); c.fill();
  for (const [layer,color] of ['#a8afa0','#73928a','#3e6964','#264642'].entries()) {
    const base = 275+layer*17;
    c.fillStyle = color;
    c.beginPath(); c.moveTo(0,base);
    for (let i=-1;i<9;i++) {
      const x = i*68+random()*29, y = base-35-random()*(115-12*layer);
      c.bezierCurveTo(x-21,base-8,x-24,y,x,y);
      c.bezierCurveTo(x+21,y,x+17,base-15,x+39,base);
    }
    c.lineTo(512,base); c.closePath(); c.fill();
  }
  for (let i=0;i<74;i++) fill('#53776e99',random()*512,330+random()*44,random()*52,1.6);
  fill('#442f1b',304,353,96,5);
  fill('#ac6140',327,340,42,13);
  fill('#442f1b',320,336,56,5);
  fill('#ae3622',34,140,15,22);

  const glow = c.createLinearGradient(0,384,0,512);
  glow.addColorStop(0,'#941e1a'); glow.addColorStop(.45,'#ff6133'); glow.addColorStop(1,'#bc2516');
  c.fillStyle = glow; c.fillRect(0,384,512,128);
  for (let x=0;x<512;x+=32) fill('#892018aa',x,384,4,128);
  for (const y of [402,494]) fill('#ffbb48',0,y,512,4);
  return canvasTexture(cv,{repeat:false,aniso:4});
}

type Parts = Parameters<typeof mergeGeos>[0];
const cube = new THREE.BoxGeometry();
const drum = new THREE.CylinderGeometry(.5,.5,1,10);
const globe = new THREE.SphereGeometry(.5,12,8);
const tile = new THREE.CylinderGeometry(.5,.5,1,7);

function batch(parts:Parts) {
  return (color:number,x:number,y:number,z:number,w:number,h:number,d:number,
          roll=0,pitch=0,geo:THREE.BufferGeometry=cube) => {
    const m = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(pitch,0,roll));
    m.scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    parts.push({geo,m,c:new THREE.Color(color).toArray()});
  };
}

// 门槛中心是原点，+Z 朝街，-Z 深入店堂。两扇门和墙体各有自己的枢轴。
export function shopShell(variant:number,name:string,upper:number,approach:number) {
  const inn = variant === 3;
  const group = new THREE.Group();
  const random = rng(527+variant);
  const lacquer = [0x8c3022,0x14483e,0x761e19,0x682638,0x263637,0x284459,0x46241c,0x414c34][variant];
  const wood = [0x984c2e,0x785235,0x8c3b20,0x864423,0x613728,0x633f2c,0x703225,0x653e2a][variant];
  const trim = 0xb9753c, deep = 0x45251b, brass = 0xe5aa58, slate = 0x545657;
  const outside:Parts=[], inside:Parts=[], shades:Parts=[];
  const out=batch(outside), room=batch(inside), glow=batch(shades);
  const paint:THREE.BufferGeometry[]=[];
  const plane = (x:number,y:number,z:number,w:number,h:number,top:number,bottom:number,turn=0) => {
    const art = new THREE.PlaneGeometry(w,h).rotateY(turn).translate(x,y,z);
    const uv = art.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setY(i,1-(bottom-(bottom-top)*uv.getY(i))/512);
    paint.push(art);
  };
  const timber = new THREE.MeshStandardMaterial({vertexColors:true,...timberFinish(),emissive:0x130b06});
  const interior = new THREE.MeshStandardMaterial({vertexColors:true,...timberFinish(),emissive:0x251709});
  interior.userData.indoor = true;
  const light = new THREE.MeshStandardMaterial({vertexColors:true,emissive:0xffad48,emissiveIntensity:1.3});

  // 两侧横窗共六个开间，半高木裙、通花上楣，中段留空看向街市。
  function storefront(y:number,top:number) {
    out(deep,0,y+2.695,0,9.27,.09,.24);
    const cap = Math.max(.2,top-y-2.64);
    out(wood,0,y+2.65+cap/2,0,9.38,cap,.145);
    for (const s of [-1,1]) {
      // 原建筑为消除共面闪烁，轮廓向外偏移最多 17cm；抱柱封住交接处。
      out(deep,s*4.607,(y+top)/2,.061,.36,top-y+.018,.394);
      out(trim,s*4.61,(y+top)/2,.263,.17,top-y,.028);
      for (const x of [1.19,4.49]) {
        out(wood,s*x,y+1.35,0,.18,2.71,.22);
        out(trim,s*x,y+2.51,0,.24,.14,.26);
        out(0x71695d,s*x,y+.11,0,.23,.23,.26);
        out(brass,s*x,y+.25,0,.205,.038,.24);
      }
      const mid = s*2.84;
      out(deep,mid,y+.31,0,3.22,.63,.135);
      out(trim,mid,y+.644,0,3.24,.076,.24);
      out(wood,mid,y+2.18,0,3.21,.068,.125);
      for (const u of [-1,0,1]) {
        const x = mid+u*1.055;
        out(wood,x,y+.32,0,.98,.5,.154);
        out(lacquer,x,y+.32,0,.85,.36,.166);
        out(trim,x,y+.32,0,.19,.19,.18,Math.PI/4);
        out(wood,x-.52,y+1.585,0,.066,1.99,.115);
        // 回纹亮子、嵌铜菱心
        for (const k of [-1,0,1]) {
          const cx = x+k*.337;
          out(wood,cx-.167,y+2.41,0,.03,.395,.076);
          for (const sign of [-1,1]) {
            out(trim,cx+.066*sign,y+2.41,0,.03,.365,.051,sign*.42);
          }
          out(brass,cx,y+2.41,0,.068,.068,.08,Math.PI/4);
        }
      }
    }
  }
  storefront(0,Math.max(upper+.1,3.4));
  // 两扇外窗合并绘制，保留敞开的中门和二层阳台。只从街上看得到玻璃的反光。
  const windows=mergeGeometries([-1,1].map(side=>new THREE.PlaneGeometry(3.15,1.47).translate(side*2.84,1.41,.014)));
  const pane=new THREE.MeshStandardMaterial({color:0x94c5d1,metalness:.32,roughness:.13,envMapIntensity:1.8,
    transparent:true,opacity:.16,depthWrite:false});
  group.add(new THREE.Mesh(windows,pane));
  for (const s of [-1,1]) out(0x696155,s*2.939,-.36,.02,3.688,.714,.26);
  const doors = [-1,1].map(s=>{
    const pivot = new THREE.Group();
    pivot.position.set(s*1.1,0,0);
    const parts:Parts=[];
    const leaf=batch(parts);
    const cx=-s*.55;
    for (const x of [-.492,.492]) leaf(wood,cx+x,1.34,0,.105,2.55,.10);
    for (const y of [.11,.72,2.16,2.57]) leaf(wood,cx,y,0,1.06,.105,.11);
    leaf(deep,cx,.415,0,.91,.53,.072);
    leaf(lacquer,cx,.415,0,.787,.411,.084);
    leaf(trim,cx,.415,0,.218,.218,.093,Math.PI/4);
    for (const x of [-.29,0,.29]) {
      leaf(wood,cx+x,1.45,0,.03,1.39,.061);
      for (const r of [-1,1]) leaf(trim,cx+x,2.367,0,.032,.41,.071,r*.71);
    }
    for (const y of [.93,1.96]) leaf(wood,cx,y,0,.91,.034,.064);
    for (const face of [-1,1]) {
      leaf(brass,-s*.128,1.12,.109*face,.042,.36,.04);
      for (const y of [.96,1.28]) leaf(brass,-s*.128,y,.058*face,.07,.067,.09);
    }
    pivot.add(new THREE.Mesh(timberGeometry(parts),timber));
    group.add(pivot);
    return pivot;
  });
  // 斜铺青石的顶面与地板、街面相接，侧边厚度藏在地形下。
  const slope = Math.atan2(approach,1.5);
  const length = Math.hypot(1.5,approach);
  for (let i=0;i<4;i++) {
    const t = (i+.5)/4;
    out(i%2 ? 0x9b9180 : 0xaba08b,0,-approach*t-.11*Math.cos(slope),1.5*t-.11*Math.sin(slope),
      2.5,.22,length/4-.003,0,slope);
  }
  out(deep,0,3,.26,3.62,.7,.145);
  out(brass,0,3,.34,3.53,.676,.027);
  plane(0,3,.357,3.49,.65,2,106);
  for (const s of [-1,1]) {
    const x=s*2.32;
    out(deep,x,3.09,.95,.033,.54,.033);
    const lantern = new THREE.SphereGeometry(.286,16,10).scale(1,1.23,1).translate(x,2.68,.95);
    const uv = lantern.attributes.uv;
    for (let i=0;i<uv.count;i++) uv.setY(i,.006+.235*uv.getY(i));
    paint.push(lantern);
    for (const y of [2.36,3]) out(brass,x,y,.95,.271,.074,.271,0,0,drum);
    out(0xc63e1b,x,2.22,.95,.047,.274,.047,0,0,drum);
    out(brass,x,2.12,.95,.062,.041,.062,0,0,drum);
    // 檐下承木与夹角花饰。
    out(wood,s*4.24,2.90,.31,.18,.13,.92,0,-.62);
    out(trim,s*4.24,2.67,.15,.255,.117,.366);
    out(brass,s*4.24,2.67,.34,.083,.083,.025,Math.PI/4);
    if (variant===0 || variant===2) {
      out(wood,s*2.86,2.52,.22,3.25,.055,.052);
      for(let i=-2;i<=2;i++) {
        const u=s*2.86+i*.586;
        out(lacquer,u,2.291,.235,.572,.459,.018);
        out(brass,u,2.124,.25,.572,.023,.018);
        out(0xffe5ae,u,2.329,.25,.165,.165,.018,Math.PI/4);
        out(lacquer,u,2.329,.263,.093,.093,.011,Math.PI/4);
      }
    }
  }

  // 二层木廊、出檐与筒瓦。旅店的栏杆围住可以走出的阳台。
  const deck = inn ? 3.45 : Math.max(3.45,upper+.08);
  const reach = inn ? 1.6 : 1.19;
  const top = upper+3.2;
  if (inn) storefront(deck,top+.06);
  out(wood,0,deck-.088,reach/2,8.65,.176,reach);
  out(trim,0,deck-.086,reach,8.74,.058,.04);
  for (const s of [-1,1]) {
    out(wood,4.23*s,(deck+top)/2,reach-.06,.149,top-deck,.145);
    out(deep,4.23*s,deck+.97,reach/2,.098,.107,reach);
    for (let j=1;j<=5;j++) out(wood,s*4.23,deck+.5,j*reach/6,.058,.91,.058);
    out(wood,s*4.215,deck-.36,reach*.34,.155,.128,1.07,0,-.58);
  }
  for (const y of [.17,.95]) out(deep,0,deck+y,reach-.058,8.61,.102,.095);
  out(trim,0,deck+1.02,reach-.058,8.72,.054,.126);
  if (inn) {
    // 卧板坐在栏杆顶面，向街侧挑出，客人进出仍走原来的过道。
    out(wood,-.33,deck+1.072,reach+.109,.646,.05,.438);
    out(brass,-.33,deck+1.071,reach-.111,.638,.012,.006);
    const cat=innCat();
    cat.position.set(-.39,deck+1.097,reach+.162);
    cat.rotation.y=-.37;
    group.add(cat);
  }
  for (let i=-8;i<=8;i++) {
    out(wood,i*.5,deck+.55,reach-.057,.062,.77,.063);
    if (i<8) out(trim,i*.5+.25,deck+.55,reach-.057,.045,.84,.047,(i%2 ? 1 : -1)*.56);
  }
  // 木栏边的花箱与藤蔓在外侧，不占客栈阳台通行空间。
  const flowers=[0xf8ba46,0xff9279,0xff6642,0xf05967,0xff8d60,0,0,0xe796da][variant];
  const leaves=new THREE.IcosahedronGeometry(.5);
  for (const side of [-1,1]) {
    const u=side*(variant%2 ? 2.9 : 1.63);
    out(deep,u,deck+.68,reach+.13,1.83,.27,.31);
    out(trim,u,deck+.795,reach+.13,1.88,.052,.322);
    for (let k=0;k<12;k++) {
      const x=u-.83+k*.151, y=deck+.83+random()*.139;
      const green=[0x557f39,0x699e4a,0x295c3a][k%3];
      out(green,x,y,reach+.18,.386,.462,.365,k,0,leaves);
      out(flowers,x,y+.09,reach+.32,.176,.172,.172,k,0,leaves);
      if(k%4===0) for(let j=0;j<3;j++) {
        out(green,x+.061*(j%2),y-.19-j*.166,reach+.35,.189,.32,.183,j-.8,0,leaves);
      }
    }
  }
  out(deep,0,top-.174,reach+.13,9.3,.18,.167);
  const eave = reach+.38, tilt = Math.atan2(.34,eave);
  out(slate,0,top+.052,eave/2,9.46,.098,eave+.12,0,tilt);
  for (let j=-21;j<=21;j++) {
    const x=j*.22;
    out(j%3 ? 0x505761 : 0x3a414c,x,top+.13,eave/2,.141,eave+.166,.141,0,Math.PI/2+tilt,tile);
    if (j%2) out(trim,x,top-.218,reach+.13,.107,.099,.334);
  }

  // 室内地板按所有楼梯边沿切分，板材朝向和色差随业态变化。
  const stone = variant===0 || variant===2;
  const floorColors = stone ? (variant===0 ? [0xb8aa91,0xb7aa97,0xb2a68e] : [0xa96843,0xbb7950,0xad6745])
    : (variant===7 ? [0x875330,0x74452d,0x7d4c30] : [0xc58750,0xb57946,0xbe8048]);
  function floor(x:number,z:number,w:number,d:number,y:number,split:boolean) {
    room(split ? 0xa56a40 : deep,x,y-.061,z,w,.078,d);
    const rows=Math.ceil(d/(stone ? .78 : .35));
    const cols=Math.ceil(w/(stone ? .78 : 2.65));
    for (let i=0;i<rows;i++) {
      for (let j=0;j<cols;j++) {
        const color=floorColors[Math.floor(random()*floorColors.length)];
        room(color,x-w/2+(j+.5)*w/cols,y-.016,z-d/2+(i+.5)*d/rows,w/cols-.009,.032,d/rows-.009);
      }
    }
  }
  floor(0,-4.82,8.92,9.68,0,false);
  if (inn) {
    floor(.93,-4.82,7.06,9.68,deck,true);
    floor(-3.53,-.73,1.86,1.54,deck,true);
    floor(-3.53,-8.58,1.86,2.16,deck,true);
  } else room(0x9e663d,0,3.4,-4.8,8.92,.1,9.65);

  function hall(y:number,h:number) {
    const plaster = [0xf3dbb0,0xd7dec1,0xffd399,0xffdfb1,0xe8caab,0,0,0xd6c392][variant];
    room(plaster,0,y+h/2,-9.67,8.99,h+.045,.14);
    for (const s of [-1,1]) {
      room(plaster,4.47*s,y+h/2,-4.81,.14,h+.045,9.68);
      room(wood,4.38*s,y+.45,-4.8,.072,.91,9.59);
      room(deep,4.36*s,y+.938,-4.8,.103,.075,9.63);
      room(trim,4.36*s,y+.99,-4.8,.082,.037,9.63);
      for (let k=1;k<22;k++) room(trim,4.338*s,y+.45,-k*.432,.028,.854,.035);
      if (s===-1 && inn) continue;
      room(deep,4.369*s,y+1.93,-1.75,.068,1.49,2.67);
      room(brass,4.328*s,y+1.93,-1.75,.024,1.409,2.582);
      plane(4.31*s,y+1.93,-1.75,2.49,1.34,113,377,-s*Math.PI/2);
    }
    for (let j=0;j<4;j++) {
      const z=-.25-3*j, cut=inn && (j===1 || j===2);
      room(deep,cut ? .93 : 0,y+h-.079,z,cut ? 7.06 : 8.91,.174,.177);
      room(trim,cut ? .93 : 0,y+h-.17,z,cut ? 7.06 : 8.91,.038,.116);
      for (const s of [-1,1]) {
        if (cut && s===-1) continue;
        room(wood,s*4.29,y+h/2,z,.158,h,.196);
        room(trim,s*4.29,y+h-.32,z,.206,.175,.275);
      }
    }
    for (const x of [-2.25,2.25]) {
      room(deep,x,y+h-.038,-4.78,.092,.108,9.56);
      glow(0xffd385,x,y+h-.106,-4.78,.036,.026,9.35);
      for (const z of [-2.1,-5.04,-7.88]) {
        // 金属收口，灯罩下沿保持在人物头顶外。
        const cy = y+h-.57;
        room(deep,x,y+h-.213,z,.023,.45,.023);
        room(wood,x,cy+.167,z,.22,.079,.22,0,0,drum);
        glow(0xffdc9a,x,cy,z,.408,.369,.408,0,0,variant%2 ? globe : drum);
        const rim = variant%2 ? .25 : .429;
        for (const s of [-1,1]) room(wood,x,cy+s*.168,z,rim,.038,rim,0,0,drum);
        if (variant%2===0) for (let k=0;k<10;k++) {
          const angle=k*Math.PI/5;
          room(trim,x+Math.cos(angle)*.205,cy,z+Math.sin(angle)*.205,.018,.346,.018);
        }
      }
    }
  }
  hall(0,3.35);
  if (inn) {
    const ceiling = Math.min(top-.025,6.64);
    room(0xa86e45,0,ceiling+.05,-4.82,8.94,.10,9.68);
    hall(deck,ceiling-deck);
    // 楼梯口对面的山水屏风，复用门匾图集中的壁画。
    room(deep,0,deck+1.84,-9.54,3.26,1.63,.10);
    room(brass,0,deck+1.84,-9.48,3.17,1.55,.04);
    plane(0,deck+1.84,-9.45,3.10,1.49,113,377);
    for (const side of [-1,1]) {
      for (let i=0;i<9;i++) room(wood,side*(1.76+i*.18),deck+1.5,-9.53,.055,3,.10);
      room(deep,side*2.47,deck+2.62,-9.40,.12,.5,.36);
      glow(0xffcb75,side*2.47,deck+2.23,-9.18,.31,.46,.31,0,0,drum);
    }
  }

  group.add(new THREE.Mesh(timberGeometry(outside),timber));
  group.add(new THREE.Mesh(timberGeometry(inside),interior));
  group.add(new THREE.Mesh(mergeGeos(shades),light));
  group.add(new THREE.Mesh(mergeGeometries(paint),
    new THREE.MeshBasicMaterial({map:artwork(name,lacquer,variant)})));
  return {group,doors,lights:[light]};
}
