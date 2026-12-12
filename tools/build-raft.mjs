// node --experimental-strip-types tools/build-raft.mjs。单位为米，筏首朝 -Z。
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import * as T from 'three';
import {GLTFExporter} from 'three/addons/exporters/GLTFExporter.js';
import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';
import {mergeGeos} from '../web/js/util.ts';

const scene=new T.Scene(), V=(...xyz)=>new T.Vector3(...xyz), up=V(0,1,0);
const wood=0x743d25, bamboo=0xe0a459, straw=0xffcb74, rope=0x482c20, cream=0xffe4ac;
const teal=0x0e7973, pine=0x145253, red=0xc63523, blue=0x214879, ink=0x202431, skin=0xdd9061;
const matte=new T.MeshStandardMaterial({vertexColors:true,roughness:.81});
const parts=[], sides=[-1,1], pi=Math.PI;
function part(color,geo) { parts.push({geo,c:new T.Color(color).toArray()}); }
function box(color,x,y,z,w,h,d) { part(color,new T.BoxGeometry(w,h,d).translate(x,y,z)); }
function ball(color,x,y,z,w,h,d,r=0) {
  part(color,new T.SphereGeometry(.5,10,6).scale(w,h,d).rotateX(r).translate(x,y,z));
}
function rod(color,a,b,r,tip=r,n=8) {
  const start=V(...a), axis=V(...b).sub(start);
  const mid=start.addScaledVector(axis,.5);
  const geo=new T.CylinderGeometry(tip,r,axis.length(),n);
  geo.applyQuaternion(new T.Quaternion().setFromUnitVectors(up,axis.normalize()));
  part(color,geo.translate(mid.x,mid.y,mid.z));
}
function mesh(name,material=matte) {
  const m=new T.Mesh(mergeGeos(parts),material);
  parts.length=0;
  m.name=name;
  scene.add(m);
  return m;
}

// 两端上翘的九根毛竹，按中心线的切向套竹节和缆绳。
for(let i=-4;i<=4;i++) {
  const x=.166*i, end=.018*Math.abs(i);
  const line=new T.CatmullRomCurve3([V(x,.32,2.96-end),V(x,.115,2.45),V(x,.025,1.86),
    V(x,.018,0),V(x,.025,-1.86),V(x,.135,-2.48),V(x,.445,-3.07+end)]);
  part([0xc28644,bamboo,0xcd914a,0xeab561][(i+4)%4],new T.TubeGeometry(line,25,.084,8));
  for(let j=0;j<=11;j++) {
    const t=j===0||j===11 ? j/11 : (j+.15*Math.sin(i*9+j))/11;
    const p=line.getPointAt(t), axis=line.getTangentAt(t);
    rod(j===0||j===11 ? straw : 0x996136,p.toArray(),p.clone().addScaledVector(axis,.021).toArray(),.087);
    if (j===0||j===11) {
      const tip=p.clone().addScaledVector(axis,j===0 ? -.004 : .023);
      rod(rope,tip.toArray(),tip.addScaledVector(axis,.002).toArray(),.058);
    }
  }
}
for(const z of [-2.34,-1.84,-.59,.55,1.62,2.38]) {
  const y=Math.abs(z)>2 ? .196 : .122;
  rod(wood,[-.78,y,z],[.78,y,z],.04);
  for (const x of [-.67,-.17,.17,.67]) {
    for (const s of sides) rod(rope,[x+s*.034,y+.007,z-.072],[x-s*.034,y+.047,z+.064],.015);
  }
}
for(let i=0;i<24;i++) box(i%3===0?bamboo:0xc38648,0,.179,-1.94+i*.155,1.325,.05,.15);
for(const s of sides) {
  const x=s*.644;
  box(wood,x,.226,-.14,.062,.055,3.73);
  for(const z of [-.61,1.56]) {
    rod(wood,[x,.17,z],[x,1.392,z],.037);
    rod(bamboo,[x,.78,z],[x,1.32,z+(z<0?.44:-.44)],.024);
    rod(rope,[x,1.244,z],[x,1.31,z],.044);
  }
  rod(bamboo,[x,.535,-.61],[x,.535,1.56],.036);
  rod(wood,[x,1.345,-.77],[x,1.345,1.73],.041);
}
for (const z of [-.19,1.06]) {
  for(const s of sides) {
    box(wood,s*.419,.349,z,.064,.307,.242);
    box(red,s*.267,.522,z,.488,.073,.321);
    box(wood,s*.42,.609,z+.166,.059,.445,.055);
  }
  box(bamboo,0,.47,z,1.103,.072,.376);
  box(wood,0,.763,z+.166,1.11,.114,.056);
}
// 弧顶布棚，用纵向竹肋压实布面，前后檐各有一道挑边。
function arch(a,z) { return [.756*Math.sin(a),1.333+.515*Math.cos(a),z]; }
for(let i=0;i<14;i++) {
  const a=pi*(i/14-.5), b=a+pi/14;
  const [x,y]=arch(a,0), [u,v]=arch(b,0);
  const stripe=i===1||i===12;
  part(stripe?cream:i%2?teal:0x1b8982,new T.BoxGeometry(Math.hypot(u-x,v-y)+.008,.033,2.52)
    .rotateZ(Math.atan2(v-y,u-x)).translate((x+u)/2,(y+v)/2,.475));
  if(i%2===0) rod(pine,arch(a,-.783),arch(a,1.734),.019);
  for(const z of [-.79,1.74]) rod(straw,arch(a,z),arch(b,z),.027);
}
for (const s of sides) {
  for(let i=0;i<12;i++) {
    const z=-.677+i*.21;
    box(pine,s*.752,1.287,z,.028,.108,.209);
    ball(i%3===1?straw:teal,s*.752,1.241,z,.04,.122,.211);
  }
  const x=s*.555;
  rod(rope,[x,1.683,-.795],[x,1.453,-.795],.009);
  for (const y of [1.456,1.129]) rod(straw,[x,y-.022,-.795],[x,y+.022,-.795],.066);
  rod(red,[x,.943,-.795],[x,1.127,-.795],.037,.011);
  rod(straw,[x,1.044,-.795],[x,1.072,-.795],.029);
}
// 船尾的鱼篓、篾条和提手。
for (const [x,z,k] of [[-.304,2.16,1],[.221,2.243,.73]]) {
  const y=.183;
  rod(0x98511e,[x,y,z],[x,y+.364*k,z],.19*k,.245*k,16);
  for(let i=0;i<9;i++) {
    const r=(.189+.007*i)*k, h=y+i*.042*k;
    rod(i===8?wood:bamboo,[x,h,z],[x,h+.029*k,z],r,r+.004,16);
  }
  for(let i=0;i<12;i++) {
    const a=i*pi/6, p=(r,h)=>[x+Math.sin(a)*r*k,y+h*k,z+Math.cos(a)*r*k];
    rod(straw,p(.187,0),p(.244,.35),.009);
  }
  rod(rope,[x,y+.361*k,z],[x,y+.365*k,z],.21*k,.21*k,16);
  part(bamboo,new T.TorusGeometry(.217*k,.014,5,14,pi).translate(x,y+.37*k,z));
}
// 鸬鹚站在横木上，一只晒翅，另一只回头望水。
for(const s of sides) {
  const x=s*.45,z=s<0?-2.39:2.45, y=.254;
  for(const side of sides) {
    rod(ink,[x+side*.046,y,z],[x+side*.058,y+.156,z],.018);
    if(s<0) {
      ball(0x243644,x+side*.25,y+.275,z+.016,.509,.091,.216);
      for(let k=0;k<5;k++) ball(ink,x+side*(.193+k*.063),y+.261,z+.126,.071,.041,.167,-.093);
    }
    else ball(0x2c3b48,x+side*.084,y+.217,z,.078,.135,.347,-.29);
  }
  ball(ink,x,y+.209,z,.219,.217,.377,.31);
  rod(ink,[x,y+.225,z-.111],[x,y+.495,z-.135],.068,.042);
  ball(ink,x,y+.495,z-.153,.133,.128,.165);
  ball(cream,x,y+.46,z-.196,.076,.072,.085);
  rod(0xf09227,[x,y+.488,z-.205],[x+.086*s,y+.464,z-.335],.035,.008);
  for(const d of sides) ball(straw,x+d*.061,y+.512,z-.173,.018,.018,.018);
}
for(const s of sides) {
  const x=.034+s*.176,z=-1.49+s*.175;
  box(ink,x,.247,z-.057,.157,.09,.278);
  box(0xd4a46a,x,.217,z-.057,.161,.027,.288);
  rod(skin,[x,.282,z],[x,.568,z],.051,.072);
  rod(0x233759,[x,.491,z],[.034+s*.099,1.025,-1.49],.095,.111);
  rod(0x48768f,[x,.478,z],[x,.563,z],.099);
}
mesh('BambooRaft');
for(const s of sides) ball(0xff502e,s*.555,1.295,-.795,.266,.327,.266);
mesh('FestivalLanterns',new T.MeshStandardMaterial({vertexColors:true,emissive:0xe7360c,emissiveIntensity:.72}));

// 腰、双臂、竹篙分开合批，手掌位置始终跟随篙上的握点。
box(blue,0,.238,0,.428,.538,.281);
box(ink,0,.044,0,.453,.091,.297);
box(0x427e98,0,.108,0,.433,.026,.285);
rod(0x427e98,[0,.493,0],[0,.536,0],.122);
for (const s of sides) {
  ball(blue,.192*s,.431,0,.165,.163,.189);
  rod(0x477d94,[s*.105,.317,.145],[0,.41,.145],.012);
}
box(straw,0,.281,-.141,.031,.392,.013);
for(let i=0;i<4;i++) box(cream,0,.148+i*.087,-.154,.112,.015,.012);
rod(skin,[0,.446,0],[0,.625,0],.081);
ball(skin,0,.681,-.017,.346,.355,.348);
ball(ink,0,.746,.032,.373,.318,.344);
for(const s of sides) {
  ball(ink,s*.064,.69,-.179,.028,.037,.017);
  rod(rope,[s*.056,.5,-.104],[s*.237,.812,-.091],.008);
}
rod(straw,[0,.789,0],[0,1.038,0],.352,.026,24);
rod(wood,[0,.779,0],[0,.806,0],.352,.352,24);
rod(0xaa772d,[0,.976,0],[0,.991,0],.138,.115,16);
const torso=mesh('Boatman');
rod(bamboo,[0,-2.225,0],[0,1.08,0],.031,.024);
for(let i=-5;i<3;i++) rod(wood,[0,i*.39,0],[0,i*.39+.028,0],.032);
const pole=mesh('BambooPole');
const arms=sides.map(s=>{
  rod(blue,[0,-.04,0],[0,.361,0],.098,.075);
  rod(0x6395b2,[0,.279,0],[0,.359,0],.089);
  const sleeve=mesh(s<0?'LeftSleeve':'RightSleeve');
  rod(skin,[0,-.028,0],[0,.338,0],.068,.045);
  ball(skin,0,.355,0,.137,.146,.138);
  return [sleeve,mesh(s<0?'LeftHand':'RightHand')];
});
const moving=[torso,pole,...arms.flat()];
const times=[],frames=moving.map(()=>({pos:[],rot:[]}));
function aim(m,a,b) {
  const axis=b.clone().sub(a);
  m.position.copy(a);
  m.quaternion.setFromUnitVectors(up,axis.normalize());
}
for (let i=0;i<=36;i++) {
  const a=i*pi/18, lift=Math.max(0,-Math.sin(a));
  times.push(i/12);
  torso.position.set(.034,1.011,-1.555);
  torso.rotation.set(-.083+.101*Math.cos(a),-.44-.065*Math.sin(a),-.084);
  pole.position.set(.415+.026*lift,1.376+.128*lift,-2.064+.046*Math.cos(a));
  pole.rotation.set(.246*Math.cos(a),0,.353);
  const top=V(0,.79,0).applyQuaternion(torso.quaternion).add(torso.position);
  const rodDir=up.clone().applyQuaternion(pole.quaternion);
  const distance=top.clone().sub(pole.position).cross(rodDir).length();
  assert(distance>.385,'竹篙与斗笠间隙不足 '+distance);
  for (const [j,s] of sides.entries()) {
    const shoulder=V(.205*s,.436,0).applyQuaternion(torso.quaternion).add(torso.position);
    const wrist=V(0,s<0 ? .241 : -.205,0).applyQuaternion(pole.quaternion).add(pole.position);
    const axis=wrist.clone().sub(shoulder), length=axis.length();
    assert(length<.71,'竹篙握点超出臂展 '+length);
    axis.normalize();
    const bend=V(s*.76,-1,.39);
    bend.addScaledVector(axis,-bend.dot(axis)).setLength(Math.sqrt(.355**2-(length/2)**2));
    const elbow=shoulder.clone().lerp(wrist,.5).add(bend);
    aim(arms[j][0],shoulder,elbow);
    aim(arms[j][1],elbow,wrist);
  }
  moving.forEach((m,j)=>{
    frames[j].pos.push(...m.position.toArray());
    frames[j].rot.push(...m.quaternion.toArray());
  });
}
const clip=new T.AnimationClip('Poling',3,moving.flatMap((m,j)=>[
  new T.VectorKeyframeTrack(m.name+'.position',times,frames[j].pos),
  new T.QuaternionKeyframeTrack(m.name+'.quaternion',times,frames[j].rot),
]));
// Node 的 Blob 已支持 arrayBuffer，补上导出器调用的 FileReader 回调。
globalThis.FileReader=class {
  async readAsArrayBuffer(blob) {this.result=await blob.arrayBuffer(); this.onloadend();}
};
const bytes=await new GLTFExporter().parseAsync(scene,{binary:true,animations:[clip]});
const check=await new GLTFLoader().parseAsync(bytes,'');
assert.equal(check.animations[0].tracks.length,12);
const triangles=check.scene.children.reduce((count,m)=>count+m.geometry.index.count/3,0);
const bounds=new T.Box3().setFromObject(check.scene,true);
assert(bounds.min.z < -3 && bounds.max.z > 2.8 && triangles<30000);
writeFileSync(new URL('../web/models/lijiang_raft.glb',import.meta.url),new Uint8Array(bytes));
console.log({triangles,bytes:bytes.byteLength,bounds});
