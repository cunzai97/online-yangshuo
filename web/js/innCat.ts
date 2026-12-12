import * as THREE from 'three';
import { mergeGeos } from './util.ts';

// 花间客栈二层的小掌柜，原点在脚底，面向局部 -Z。
export function innCat() {
  const orange=0xf79236, ginger=0xb94b1c, milk=0xfff0cf, ink=0x361e1f, pink=0xfb8475;
  const fur=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.85,emissive:0x211407});
  const parts:Parameters<typeof mergeGeos>[0]=[];
  const ball=new THREE.SphereGeometry(.5,10,7);
  const cone=new THREE.ConeGeometry(.5,1,6);
  function part(color:number,x:number,y:number,z:number,w:number,h:number,d:number,roll=0,geo:THREE.BufferGeometry=ball) {
    const m=new THREE.Matrix4().makeRotationZ(roll).scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    parts.push({geo,m,c:new THREE.Color(color).toArray()});
  }
  function finish() {
    const mesh=new THREE.Mesh(mergeGeos(parts),fur);
    parts.length=0;
    return mesh;
  }
  const sides=[-1,1];
  part(orange,0,.1465,.028,.22,.293,.237);
  part(milk,0,.146,-.037,.154,.237,.156);
  for(const s of sides) {
    part(orange,.067*s,.079,.048,.139,.156,.177);
    part(orange,.056*s,.111,-.065,.067,.179,.084,-s*.09);
    part(milk,.056*s,.0335,-.089,.087,.067,.095);
    part(milk,.103*s,.027,.012,.057,.054,.093);
    for(let j=0;j<2;j++) part(ginger,s*(.131-j*.005),.073+j*.036,.06,.015,.015,.066);
  }
  part(0xca3528,0,.245,-.006,.207,.054,.198,0,new THREE.CylinderGeometry(.5,.5,1,14));
  part(0xffcc4f,0,.212,-.112,.043,.043,.043);
  part(ink,0,.208,-.133,.021,.004,.006);
  const body=finish();

  const crown=new THREE.SphereGeometry(.5,48,32);
  part(orange,0,0,0,.303,.235,.248,0,crown);
  part(milk,0,-.044,-.027,.268,.15,.204);
  for(const s of sides) {
    part(orange,.099*s,.093,.004,.136,.157,.123,-s*.27,cone);
    part(pink,.099*s,.096,-.031,.087,.112,.067,-s*.27,cone);
    part(milk,.035*s,-.049,-.105,.092,.076,.077);
    part(ink,.064*s,.004,-.108,.046,.059,.032);
    part(0xffffff,.064*s-.007,.015,-.123,.014,.016,.009);
    part(pink,.098*s,-.031,-.084,.039,.018,.017);
    part(ink,.013*s,-.059,-.142,.035,.006,.006,s*.35);
    for(let j=0;j<2;j++) {
      part(milk,.123*s,-.051-j*.013,-.112,.109,.004,.004,s*(.14-.32*j));
    }
  }
  part(pink,0,-.037,-.144,.032,.021,.015);
  const head=finish();
  // 额间和脸颊的狸花纹直接着色，侧看时仍贴合脸部。
  const pos=head.geometry.attributes.position;
  const stripe=new THREE.Color(ginger);
  for(let i=0;i<crown.attributes.position.count;i++) {
    const x=Math.abs(pos.getX(i)), y=pos.getY(i), z=pos.getZ(i);
    const brow=y>.051 && z<0 && Math.min(x,Math.abs(x-.046))<.008+(y-.05)*.17;
    const cheek=x>.105 && Math.abs(z)<.087 && Math.abs(Math.abs(y-.018)-.017)<.007;
    if (brow || cheek) head.geometry.attributes.color.setXYZ(i,stripe.r,stripe.g,stripe.b);
  }
  head.position.set(0,.343,-.022);

  // 绒尾沿卧板卷起，分段换色但仍只绘制一次。
  const curl=new THREE.CatmullRomCurve3([[0,0,0],[.095,-.027,0],[.185,-.025,-.052],
    [.221,.017,-.106],[.202,.087,-.154],[.159,.114,-.157]].map(p=>new THREE.Vector3(...p)));
  const tube=new THREE.TubeGeometry(curl,24,.023,8);
  const cap=new THREE.SphereGeometry(.023,8,5).translate(.159,.114,-.157);
  const tailGeo=mergeGeos([{geo:tube},{geo:cap,c:new THREE.Color(milk).toArray()}]);
  for(let i=0;i<tube.attributes.position.count;i++) {
    const t=tube.attributes.uv.getX(i);
    const c=new THREE.Color(t>.81 ? milk : t%.23<.081 ? ginger : orange);
    tailGeo.attributes.color.setXYZ(i,c.r,c.g,c.b);
  }
  const tail=new THREE.Mesh(tailGeo,fur);
  tail.position.set(.059,.067,.067);
  body.add(head,tail);
  body.onBeforeRender=()=>{
    const t=performance.now()*.001;
    head.rotation.set(.17+.04*Math.sin(t*1.7),.21*Math.sin(t*.97),.084*Math.cos(t*1.4));
    tail.rotation.y=.21*Math.sin(t*2.43);
    head.updateMatrixWorld();
    tail.updateMatrixWorld();
  };
  return body;
}
