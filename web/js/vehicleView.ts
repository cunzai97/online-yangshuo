import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { front, rear, placeOnWheels, scooterRadius, models, type Model } from './ride.ts';
import type { Vehicle } from './vehicles.ts';

type Point = [number, number, number];
function build(model:Model) {
  const bike = model === 'bike';
  const r = bike ? .325 : scooterRadius;
  const paint = models[model].paint, cream = 0xffe8b6, leather = 0x763f2c;
  const black = 0x232435, steel = 0xb6c6cd, red = 0xff4025;
  // 车身、轮组和曲柄各自合并，颜色烘进顶点，不为每个零件增加绘制调用。
  const parts:THREE.BufferGeometry[] = [];
  function add(g:THREE.BufferGeometry, color:number, x:number, y:number, z:number) {
    const rgb = new THREE.Color(color);
    if (color === red || color === 0xfff5bf) rgb.multiplyScalar(3);
    const colors = new Float32Array(3*g.getAttribute('position').count);
    for (let i=0; i<colors.length; i+=3) rgb.toArray(colors, i);
    g.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    parts.push(g.translate(x,y,z));
  }
  function bake() {
    const geometry = mergeGeometries(parts);
    parts.length = 0;
    return geometry;
  }
  function box(color:number, x:number,y:number,z:number, w:number,h:number,d:number, angle=0) {
    add(new THREE.BoxGeometry(w,h,d).rotateX(angle), color,x,y,z);
  }
  function oval(color:number, x:number,y:number,z:number, w:number,h:number,d:number) {
    add(new THREE.SphereGeometry(.5,12,8).scale(w,h,d), color,x,y,z);
  }
  function tube(color:number, radius:number, a:Point, b:Point) {
    const from = new THREE.Vector3(...a), to = new THREE.Vector3(...b);
    const axis = to.clone().sub(from);
    const g = new THREE.CylinderGeometry(radius,radius,axis.length(),8);
    g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0,1,0),axis.normalize()));
    const mid = from.lerp(to,.5);
    add(g,color,mid.x,mid.y,mid.z);
  }
  function ring(color:number, radius:number, thickness:number, y=0,z=0, arc=2*Math.PI,start=0) {
    const g = new THREE.TorusGeometry(radius,thickness,7,28,arc).rotateZ(start).rotateY(Math.PI/2);
    add(g,color,0,y,z);
  }
  const tire = bike ? .026 : .056, rim = r-2*tire;
  ring(black,r-tire,tire);
  ring(cream,rim,.015);
  tube(steel,bike ? .043 : .106,[-.058,0,0],[.058,0,0]);
  const spokes = bike ? 8 : 4;
  for (let i=0; i<spokes; i++) {
    const y = rim*Math.sin(i*Math.PI/spokes), z = rim*Math.cos(i*Math.PI/spokes);
    tube(steel,bike ? .005 : .019,[0,y,z],[0,-y,-z]);
  }
  box(paint,0,rim*.83,0,.025,.021,.066);
  const wheel = bake();
  let crank:THREE.BufferGeometry | undefined;
  if (bike) {
    for (const s of [-1,1]) {
      tube(steel,.015,[s*.103,0,0],[s*.103,-s*.155,0]);
      tube(black,.024,[s*.103,-s*.155,0],[s*.217,-s*.155,0]);
    }
    crank = bake();
    // 蜂蜜色低跨车架、奶油色挡泥板和后货架。
    tube(paint,.039,[0,.33,-.19],[0,.82,-.565]);
    tube(paint,.021,[0,.61,-.08],[0,.83,-.56]);
    tube(paint,.027,[0,.33,-.19],[0,.89,0]);
    tube(steel,.024,[-.105,.33,-.19],[.105,.33,-.19]);
    tube(black,.081,[.073,.33,-.19],[.086,.33,-.19]);
    for (const s of [-1,1]) tube(black,.006,[.079,.33+s*.081,-.19],[.079,r+s*.037,rear]);
    tube(steel,.023,[0,.78,-.558],[0,1.09,-.47]);
    oval(leather,0,.884,-.02,.25,.092,.34);
    ring(cream,.35,.021,r,rear,2.8,.28);
    ring(cream,.35,.021,r,front,2.42,.51);
    box(leather,0,.72,.432,.265,.034,.43);
    // 车篮保留透空的篾条，侧面能看见前灯。
    tube(steel,.015,[0,.799,-.56],[0,.799,-.701]);
    box(0xb77239,0,.79,-.762,.355,.031,.26);
    for (let i=0; i<4; i++) {
      const y = .84+i*.048;
      for (const s of [-1,1]) {
        box(0xe39b54,0,y,-.762+s*.13,.372,.031,.014);
        box(0xe39b54,s*.178,y,-.762,.014,.031,.26);
      }
    }
    for (const s of [-1,1]) {
      for (const t of [-1,1]) box(leather,s*.165,.886,-.762+t*.125,.018,.213,.018);
      tube(paint,.016,[s*.07,r,rear],[s*.05,.785,-.035]);
      tube(paint,.022,[s*.074,r,rear],[s*.07,.33,-.19]);
      tube(steel,.01,[s*.078,r,rear],[s*.102,.714,.58]);
      tube(cream,.021,[s*.078,r,front],[s*.033,.83,-.574]);
    }
    box(red,0,.69,.663,.101,.066,.026);
    oval(0xfff5bf,0,.916,-.915,.084,.084,.063);
  } else {
    // 薄荷绿电驴，踏板、双色车壳和反光尾灯。
    box(black,0,.124,-.22,.44,.111,.63);
    box(cream,0,.181,-.22,.438,.018,.61);
    oval(paint,0,.495,.19,.57,.618,1.04);
    oval(cream,0,.658,.166,.565,.21,1.08);
    oval(leather,0,.746,.147,.536,.141,.88);
    box(red,0,.6,.686,.32,.086,.065);
    box(cream,0,.48,.686,.192,.106,.018,-.24);
    oval(paint,0,.5,-.515,.49,.861,.251);
    tube(steel,.036,[0,.765,-.553],[0,1.073,-.51]);
    ring(paint,.292,.068,r,front,2.05,.42);
    tube(cream,.123,[0,1.056,-.45],[0,1.056,-.625]);
    oval(0xfff5bf,0,1.056,-.625,.208,.208,.071);
    for (const s of [-1,1]) {
      tube(steel,.033,[s*.096,r,front],[s*.086,.79,-.54]);
      tube(black,.043,[s*.093,r,rear],[s*.128,.295,.027]);
      tube(steel,.011,[s*.187,1.058,-.528],[s*.284,1.266,-.574]);
      oval(black,s*.289,1.268,-.574,.141,.098,.049);
      oval(steel,s*.289,1.268,-.555,.117,.078,.028);
      oval(cream,s*.239,.6,.429,.072,.067,.243);
    }
  }
  const grip = bike ? 1.125 : 1.06, z = bike ? -.525 : -.5;
  for (const s of [-1,1]) {
    tube(steel,.021,[0,bike ? 1.09 : grip,bike ? -.47 : z],[s*.282,grip,z]);
    tube(black,.027,[s*.244,grip,z],[s*.397,grip,z]);
  }
  const body = bake();
  // 中景只保留车轮、车架和车座轮廓，整车共用一次绘制。
  for (const z of [front,rear]) {
    add(new THREE.TorusGeometry(r-tire,tire,4,10).rotateY(Math.PI/2),black,0,r,z);
  }
  box(paint,0,.38,-.15,bike ? .09 : .44,bike ? .09 : .24,1.16);
  box(paint,0,.67,-.56,bike ? .09 : .34,.84,.12,.2);
  box(paint,0,.61,.1,bike ? .085 : .5,.45,bike ? .10 : .89,-.2);
  box(leather,0,bike ? .88 : .76,.08,bike ? .24 : .55,.12,bike ? .33 : .82);
  box(black,0,grip,-.5,.78,.05,.05);
  if (bike) box(0xe39b54,0,.88,-.76,.37,.21,.26);
  return {r, body, wheel, crank, distant:bake()};
}

function makeBatches(scene:THREE.Scene, vehicles:Vehicle[]) {
  const meshes:THREE.InstancedMesh[] = [];
  const paint = new THREE.MeshStandardMaterial({vertexColors:true, roughness:.54, metalness:.1});
  function batch(geo:THREE.BufferGeometry, capacity:number, material:THREE.Material = paint) {
    const mesh = new THREE.InstancedMesh(geo,material,capacity);
    mesh.castShadow=mesh.receiveShadow=!material.transparent;
    mesh.frustumCulled = false;
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    scene.add(mesh);
    meshes.push(mesh);
    return mesh;
  }
  function group(model:Model) {
    const n = vehicles.filter(v=>v.model === model).length;
    const {r,body,wheel,crank,distant} = build(model);
    return {r, body:batch(body,n), wheel:batch(wheel,n*2), crank:crank && batch(crank,n), distant:batch(distant,n)};
  }
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const gradient = ctx.createRadialGradient(32,32,2,32,32,32);
  gradient.addColorStop(0,'#000a'); gradient.addColorStop(1,'#0000');
  ctx.fillStyle = gradient;
  ctx.fillRect(0,0,64,64);
  const shadow = batch(new THREE.PlaneGeometry(1.02,2.65).rotateX(-Math.PI/2).translate(0,.02,-.12),vehicles.length,
    new THREE.MeshBasicMaterial({map:new THREE.CanvasTexture(canvas), transparent:true, depthWrite:false,
      polygonOffset:true, polygonOffsetFactor:-2, polygonOffsetUnits:-2}));
  const groups = new Map<Model,ReturnType<typeof group>>();
  for (const {model} of vehicles) if (!groups.has(model)) groups.set(model,group(model));
  return {meshes,shadow,groups};
}

export function makeVehicleView(scene:THREE.Scene, surfaceAt:(x:number,z:number)=>number) {
  const frame = new THREE.Object3D();
  const transform = new THREE.Matrix4(), steering = new THREE.Matrix4();
  const bounds = new THREE.Sphere(new THREE.Vector3(),1.35);
  let batches:ReturnType<typeof makeBatches>;
  function update(vehicles:Vehicle[], camera:THREE.Camera, hideId:number|null, frustum:THREE.Frustum) {
    batches ??= makeBatches(scene,vehicles);
    for (const mesh of batches.meshes) mesh.count = 0;
    for (const v of vehicles) {
      const dx = camera.position.x-v.x, dz = camera.position.z-v.z;
      if (v.id === hideId || dx*dx + dz*dz > 110*110) continue;
      placeOnWheels(frame,surfaceAt,v.x,v.z,v.yaw,v.wheelie,v.lean,v.pitch);
      bounds.center.copy(frame.position).y += .64;
      const dist2 = camera.position.distanceToSquared(bounds.center);
      if (dist2 > 110*110 || !frustum.intersectsSphere(bounds)) continue;
      frame.updateMatrix();
      const {body,wheel,crank,distant,r} = batches.groups.get(v.model)!;
      if (dist2 > 20*20) {
        distant.setMatrixAt(distant.count++,frame.matrix);
        continue;
      }
      body.setMatrixAt(body.count++,frame.matrix);
      if (!v.rider) batches.shadow.setMatrixAt(batches.shadow.count++, frame.matrix);
      if (crank) {
        transform.makeRotationX(v.pedal).setPosition(0,.33,-.19).premultiply(frame.matrix);
        crank.setMatrixAt(crank.count++,transform);
      }
      // 悬挂只作用于车架和骑手，轮胎需要保持贴地。
      if (v.pitch) { frame.rotation.x-=v.pitch; frame.updateMatrix(); }
      transform.makeRotationX(v.pedal/(1.48*r));
      if (v.steer) transform.premultiply(steering.makeRotationY(v.steer));
      transform.setPosition(0,r,front).premultiply(frame.matrix);
      wheel.setMatrixAt(wheel.count++,transform);
      transform.makeRotationX(v.pedal/(1.48*r)).setPosition(0,r,rear).premultiply(frame.matrix);
      wheel.setMatrixAt(wheel.count++,transform);
    }
    for (const mesh of batches.meshes) {
      mesh.visible = mesh.count > 0;
      if (!mesh.visible) continue;
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0,mesh.count*16);
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
  return {update};
}
