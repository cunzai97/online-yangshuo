import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { clamp, makeCanvas, mergeGeos } from './util.ts';

interface Walker {
  x:number; z:number; scale:number; yaw:number; phase:number;
  shirt:number; pants:number; skin:number; style:number;
}

// 头饰、随身物件与上衣一起转动。衣裤和四肢跨造型合批，只给视野内的人上传矩阵。
export function createPedestrians(capacity:number, surfaceAt:(x:number,z:number)=>number) {
  const meshes:THREE.InstancedMesh[] = [];
  const cloth = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.86});
  const box = new THREE.BoxGeometry();
  const soft = new RoundedBoxGeometry(1,1,1,1,.21);
  const ball = new THREE.SphereGeometry(.5,10,7);
  const bead = new THREE.SphereGeometry(.5,6,4);
  const band = new THREE.CylinderGeometry(.5,.5,1,12);
  const list:Parameters<typeof mergeGeos>[0] = [];
  function part(color:number, x:number,y:number,z:number, w:number,h:number,d:number,
    geo:THREE.BufferGeometry=box, roll=0) {
    const m = new THREE.Matrix4().makeRotationZ(roll).scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    list.push({geo,m,c:new THREE.Color(color).toArray()});
  }
  function batch(n=1) {
    const mesh = new THREE.InstancedMesh(mergeGeos(list),cloth,capacity*n);
    list.length=0;
    mesh.castShadow=mesh.receiveShadow=true;
    meshes.push(mesh);
    return mesh;
  }
  const cream=0xffedc3, leather=0x77432d, ink=0x291e26, white=0xffffff;
  part(white,0,.247,0,.408,.53,.259,soft);
  part(white,0,.432,0,.528,.109,.154,soft);
  part(0xe8dfd0,0,.044,0,.412,.065,.265,soft);
  part(0xdcded2,0,.507,0,.236,.052,.202,band);
  part(0xe2d6cc,.108,.309,-.13,.105,.09,.012);
  const shirt=batch();
  part(white,0,-.107,0,.134,.295,.183,soft);
  part(0xc8bdab,0,-.222,0,.14,.05,.188,soft);
  const sleeve=batch(2);
  part(white,0,-.122,0,.105,.264,.116,soft);
  part(white,0,-.251,-.012,.129,.152,.134,bead);
  const arm=batch(2);
  part(white,0,-.179,0,.16,.449,.193,soft);
  const thigh=batch(2);
  part(white,0,-.178,0,.143,.42,.155,soft);
  part(0xd0c4bb,0,-.33,0,.144,.051,.157);
  const shin=batch(2);
  part(0x5a3a31,0,-.023,-.045,.163,.115,.269,soft);
  part(cream,0,-.074,-.045,.165,.037,.274,soft);
  part(cream,0,.008,-.137,.104,.027,.028);
  const shoe=batch(2);
  const looks=[0x352430,0x40262a,0x261e29,0x593b2f].map((hair,id)=>{
    part(white,0,.545,0,.146,.14,.146,band);
    part(white,0,.697,-.014,.335,.355,.333,ball);
    part(hair,0,.739,.049,.358,.346,.294,ball);
    part(hair,-.012,.824,-.059,.341,.153,.28,ball,.18);
    for (const side of [-1,1]) {
      part(white,side*.163,.688,-.021,.055,.079,.06,bead);
      part(hair,side*.142,.759,-.079,.046,.113,.076,bead);
      part(ink,side*.059,.702,-.169,.028,.043,.025,bead);
      part(0xff947c,side*.096,.659,-.145,.048,.025,.019,bead);
      part(0x7b3a33,side*.013,.633,-.167,.029,.009,.008,box,side*.23);
    }
    if (id===0) {
      // 斗笠、绑绳和靛布衫上的盘扣。
      part(0xf9c569,0,.924,0,.669,.201,.669,new THREE.CylinderGeometry(.068,.5,1,18));
      part(leather,0,.828,0,.668,.026,.668,band);
      for(const side of [-1,1]) part(leather,side*.152,.685,-.087,.012,.321,.014,box,-side*.52);
      for(let i=0;i<4;i++) part(cream,0,.14+i*.089,-.137,.085,.017,.016);
    } else if (id===1) {
      // 旅行帽和双肩帆布包。
      part(0xffefbf,0,.856,-.011,.401,.211,.407,ball);
      part(0x276b67,0,.824,-.011,.398,.041,.397,band);
      part(0x276b67,0,.815,-.17,.351,.039,.249,soft);
      part(0xb56831,0,.246,.175,.333,.381,.156,soft);
      part(0xf6ad44,0,.31,.229,.346,.158,.113,soft);
      for(const side of [-1,1]) {
        part(leather,side*.126,.303,-.13,.038,.394,.026,box,side*.08);
        part(cream,side*.094,.269,.283,.034,.054,.015);
      }
    } else if (id===2) {
      // 花簪、发髻和斜挎小包。
      part(hair,.018,.877,.114,.261,.242,.231,ball);
      part(0xe56242,0,.842,.096,.262,.038,.241,band);
      for (let i=0;i<5;i++) part(cream,.138+.041*Math.cos(i*1.257),.838+.041*Math.sin(i*1.257),-.105,.052,.05,.045,bead);
      part(0xffac31,.138,.838,-.127,.056,.056,.04,bead);
      for (const side of [-1,1]) part(leather,-.005,.259,side*.137,.034,.56,.019,box,-.59);
      part(0xaf4128,-.137,.089,-.158,.202,.174,.106,soft);
      part(0xf7c35e,-.137,.1,-.213,.047,.043,.017);
    } else {
      // 墨镜、挂脖相机和相机带。
      for (const side of [-1,1]) {
        part(0x203847,side*.069,.7,-.169,.12,.068,.035,soft);
        part(0x91d5da,side*.063,.706,-.189,.018,.044,.006,box,-.4);
        part(ink,side*.094,.395,-.138,.022,.247,.015,box,-side*.36);
        part(ink,side*.136,.505,-.012,.025,.022,.252);
      }
      part(ink,0,.501,.109,.271,.02,.039);
      part(ink,0,.704,-.171,.048,.013,.019);
      part(0x383a40,0,.236,-.174,.212,.132,.082,soft);
      part(0xb4c4bd,0,.274,-.22,.195,.023,.018);
      part(ink,0,.233,-.231,.099,.099,.075,band.clone().rotateX(Math.PI/2));
      part(0x3b7381,0,.233,-.271,.06,.06,.012,bead);
    }
    return batch();
  });
  const [cv,ctx]=makeCanvas(64,64);
  const fade=ctx.createRadialGradient(32,32,1,32,32,32);
  fade.addColorStop(0,'#170e0a80'); fade.addColorStop(1,'#170e0a00');
  ctx.fillStyle=fade;
  ctx.fillRect(0,0,64,64);
  const shadow=new THREE.InstancedMesh(new THREE.PlaneGeometry(1.12,1.12).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(cv),transparent:true,depthWrite:false,
      polygonOffset:true,polygonOffsetFactor:-2,polygonOffsetUnits:-2}),capacity);
  meshes.push(shadow);
  for(const mesh of meshes) {
    mesh.frustumCulled=false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.count=0;
  }
  const base=new THREE.Matrix4(), joint=new THREE.Matrix4(), rot=new THREE.Matrix4();
  const scale=new THREE.Vector3(), color=new THREE.Color();
  function place(mesh:THREE.InstancedMesh, tint?:number) {
    if(tint!==undefined) mesh.setColorAt(mesh.count,color.setHex(tint));
    mesh.setMatrixAt(mesh.count++,joint);
  }
  function draw(p:Walker, y:number) {
    const {x,z,scale:k,yaw,phase}=p;
    const sx=Math.sin(yaw), cz=Math.cos(yaw);
    const swing=Math.sin(phase), rise=Math.cos(phase);
    const hip=.847-.038*Math.abs(swing);
    base.makeRotationY(yaw).scale(scale.setScalar(k)).setPosition(x,y,z);
    // 用地面局部斜率摆放接触阴影，两脚独立踩在坡面上。
    const dx=(surfaceAt(x+.21,z)-surfaceAt(x-.21,z))/.42;
    const dz=(surfaceAt(x,z+.21)-surfaceAt(x,z-.21))/.42;
    joint.makeScale(k,1,k).setPosition(x,y+.023,z);
    joint.elements[1]=k*dx; joint.elements[9]=k*dz;
    place(shadow);
    joint.makeTranslation(.014*rise,hip,0).multiply(rot.makeRotationY(-.1*swing)).premultiply(base);
    place(shirt,p.shirt);
    place(looks[p.style],p.skin);
    for(let side=-1;side<=1;side+=2) {
      const s=side*swing;
      joint.makeTranslation(side*.256,hip+.431,0).multiply(rot.makeRotationX(-.48*s-.11)).premultiply(base);
      place(sleeve,p.shirt);
      joint.multiply(rot.makeTranslation(0,-.245,0)).multiply(rot.makeRotationX(.29-.11*s));
      place(arm,p.skin);
      const lift=.108*Math.max(0,side*rise);
      const step=lift>0 ? .283*s : .18*Math.asin(s);
      const foot=surfaceAt(x+k*(side*.102*cz-step*sx),z-k*(side*.102*sx+step*cz));
      const ankle=.0925+lift+(foot-y)/k;
      const drop=Math.min(hip-ankle,Math.sqrt(.79**2-step**2));
      const knee=Math.acos(clamp(Math.hypot(drop,step)/.79,0,1));
      const angle=Math.atan2(step,drop)+knee;
      joint.makeTranslation(side*.102,drop+ankle,0).multiply(rot.makeRotationX(angle)).premultiply(base);
      place(thigh,p.pants);
      joint.multiply(rot.makeTranslation(0,-.395,0)).multiply(rot.makeRotationX(-2*knee));
      place(shin,p.pants);
      joint.multiply(rot.makeTranslation(0,-.395,0)).multiply(rot.makeRotationX(2*knee-angle));
      place(shoe);
    }
  }
  function begin() { for (const mesh of meshes) mesh.count=0; }
  function finish() {
    for(const mesh of meshes) {
      mesh.visible=mesh.count>0;
      if(!mesh.visible) continue;
      for(const attr of [mesh.instanceMatrix,mesh.instanceColor]) {
        if(!attr) continue;
        attr.clearUpdateRanges();
        attr.addUpdateRange(0,mesh.count*attr.itemSize);
        attr.needsUpdate=true;
      }
    }
  }
  return {meshes,begin,draw,finish};
}
