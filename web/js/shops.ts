import * as THREE from 'three';
import { clamp, lerp, mergeGeos } from './util.ts';
import { furnish } from './furnish.ts';
import { shopShell } from './shopShell.ts';
import type { Site } from './shopSites.ts';

const rise = 3.45;
type Furnished = ReturnType<typeof furnish>;
type Shell = ReturnType<typeof shopShell>;

function staircase() {
  const parts:Parameters<typeof mergeGeos>[0] = [];
  const cube = new THREE.BoxGeometry();
  function board(x:number,y:number,z:number,w:number,h:number,d:number,color:number,angle=0) {
    const m = new THREE.Matrix4().makeRotationX(angle).scale(new THREE.Vector3(w,h,d)).setPosition(x,y,z);
    parts.push({geo:cube,m,c:new THREE.Color(color).toArray()});
  }
  // 从前厅沿左墙上楼，背面留出进入客房的走廊。
  for (let i=0;i<20;i++) {
    const h = rise*(i+1)/20, z = -1.65-i*.30;
    board(-3.5,h/2,z,1.8,h,.30,0x714029);
    board(-3.5,h-.023,z+.015,1.82,.046,.33,0xc58952);
    if (i%2===0) board(-2.64,h+.36,z,.067,.93,.067,0x653624);
  }
  board(-2.64,rise/2+.79,-4.5,.10,.095,7.02,0x995c34,Math.atan(rise/6));
  board(-2.64,rise+.45,-4.5,.08,.96,6,0x754429);
  board(-2.64,rise+.94,-4.5,.13,.08,6.1,0xbd8451);
  board(-3.5,rise+.44,-1.5,1.8,.96,.08,0x754429);
  board(-3.5,rise+.94,-1.5,1.8,.08,.13,0xbd8451);
  const mesh = new THREE.Mesh(mergeGeos(parts),new THREE.MeshStandardMaterial({vertexColors:true}));
  mesh.material.userData.indoor = true;
  return mesh;
}

function recycle(group:THREE.Group) {
  group.removeFromParent();
  const materials = new Set<THREE.Material>();
  group.traverse(obj=>{
    if (!(obj instanceof THREE.Mesh)) return;
    if (obj instanceof THREE.InstancedMesh) obj.dispose();
    obj.geometry.dispose();
    for (const m of [obj.material].flat()) materials.add(m);
  });
  for (const m of materials) {
    const map=(m as THREE.MeshStandardMaterial).map;
    if (!map?.userData.shared) map?.dispose();
    m.dispose();
  }
}

function lighting(house:Shell, furniture:Furnished, on:boolean, night:boolean) {
  // 调节木料、墙纸及柜台的反射色，不改变街道或隔壁的灯光。
  function shade(obj:THREE.Object3D) {
    if (!(obj instanceof THREE.Mesh)) return;
    for (const mat of [obj.material].flat()) {
      if (!mat.color || mat.transparent) continue;
      obj.receiveShadow = true;
      const data = mat.userData;
      data.base ??= mat.color.clone();
      mat.color.copy(data.base).multiplyScalar(on ? (night ? 1.55 : 1.05) : (night ? .33 : .72));
      if (mat.emissive) {
        data.emission ??= mat.emissive.clone();
        mat.emissive.copy(data.emission).multiplyScalar(on ? 1 : .05);
      }
    }
  }
  furniture.group.traverse(shade);
  house.group.traverse(obj=>{ if (obj instanceof THREE.Mesh && obj.material?.userData?.indoor) shade(obj); });
  for (const m of house.lights) (m as THREE.MeshStandardMaterial).emissiveIntensity = on ? 1.7 : 0;
}

function prepare(site:Site, scene:THREE.Scene, street:(x:number,z:number)=>number, facade:THREE.Material) {
  let floor = street(site.x,site.z);
  for (let u=-4.5;u<=4.5;u+=.5) for (let v=-9.5;v<=0;v+=.5) {
    floor = Math.max(floor,street(...site.at(u,v)));
  }
  floor += .045;
  const group = new THREE.Group();
  group.position.set(site.x,floor,site.z);
  group.rotation.y = site.yaw;
  scene.add(group);
  const upper = site.lintel-floor;
  const height = upper + (site.id===3 ? 3.2 : 0);
  const far = new THREE.Mesh(new THREE.PlaneGeometry(9.38,height+.8),facade);
  far.position.y = (height-.8)/2;
  group.add(far);
  const entry = street(...site.at(0,1.5));
  const [cx,cz] = site.at(0,-4);
  const bounds = new THREE.Sphere(new THREE.Vector3(cx,floor+2.5,cz),8.8);
  return {...site,floor,entry,group,far,bounds,upper,light:true,dirty:true,door:0,detail:false,
    house:null as Shell|null, furniture:null as Furnished|null};
}
type Shop = ReturnType<typeof prepare>;

export function makeShops(sites:Site[], scene:THREE.Scene, street:(x:number,z:number)=>number, facades:THREE.Material[]) {
  const shops = sites.map(s=>prepare(s,scene,street,facades[s.id]));
  let active:Shop|null = null, upstairs=false;
  const glow = new THREE.PointLight(0xffc080,0,8,1.6);
  scene.add(glow);
  glow.visible = false;
  let previousMode = '';
  const stats = {shop:'',level:0,local:[0,0],height:0,lit:false,seat:false,near:0,detailed:0,freed:0,
    outside:true, door:0, sites:shops.map(({slug,name,id,x,z,yaw})=>({slug,name,id,x,z,yaw}))};
  function locate(x:number,z:number) {
    for (const s of shops) {
      if (Math.abs(x-s.x)>12 || Math.abs(z-s.z)>12) continue;
      const [u,v] = s.local(x,z);
      if (Math.abs(u)<=4.58 && v>=-9.75 && v<=(upstairs && s.id===3 ? 1.65 : 0)) return s;
    }
    return null;
  }
  function heightAt(shop:Shop,u:number,v:number) {
    if (shop.id!==3) return 0;
    if (u < -2.6 && v<=-1.5 && v>=-7.5) return rise*(-v-1.5)/6;
    return upstairs ? rise : 0;
  }
  function surface(x:number,z:number,remote=false) {
    for (const s of shops) {
      if (Math.abs(x-s.x)>12 || Math.abs(z-s.z)>12) continue;
      const [u,v] = s.local(x,z);
      if (v < -9.8 || Math.abs(u)>4.54) continue;
      if (v<=0 || (!remote && upstairs && s.id===3 && v<=1.65)) return s.floor+(remote ? 0 : heightAt(s,u,v));
      if (v<=1.5 && Math.abs(u)<=1.25) return Math.max(street(x,z),lerp(s.floor,s.entry,v/1.5));
    }
    return street(x,z);
  }
  function sync(x:number,z:number,walk:boolean) {
    active = walk ? locate(x,z) : null;
    const [u,v] = active ? active.local(x,z) : [0,0];
    if (active?.id!==3) upstairs=false;
    else if (u < -2.6) {
      if (v <= -7.5 && stats.local[1]>=-7.5 && stats.local[0]<-2.6) upstairs=true;
      if (v >= -1.5 && stats.local[1]<=-1.5 && stats.local[0]<-2.6) upstairs=false;
    }
    stats.shop = active?.slug ?? '';
    stats.local[0] = u; stats.local[1] = v;
    stats.level = upstairs ? 2 : active ? 1 : 0;
    stats.height = active ? heightAt(active,u,v) : 0;
    stats.lit = active?.light ?? false;
    const seat = active?.furniture?.seat;
    stats.seat = !!seat && !upstairs && Math.hypot(seat.x-u,seat.z-v)<2.15;
  }
  function blocked(x:number,z:number,vehicle:boolean,camera=false) {
    if (active?.id===3 && upstairs) {
      const [u,v]=active.local(x,z);
      if (v>1.22 || (v>0 && Math.abs(u)>3.85)) return true;
    }
    const s = locate(x,z);
    if (!s) return false;
    if (vehicle) return true;
    const [u,v] = s.local(x,z);
    if (s.id===3) {
      if (v > -7.78 && v < -1.23 && Math.abs(u+2.6)<.31) return true;
      if (u < -2.6 && (upstairs ? Math.abs(v+1.5)<.3 : Math.abs(v+7.5)<.3)) {
        // 只允许从正确一端进入楼梯，另一端由护栏挡住。
        if (upstairs ? stats.local[1]>-1.5 : stats.local[1]<-7.5) return true;
      }
    }
    if (camera) return false;
    return !!s.furniture?.blocks.some(b=>b.level===(upstairs?1:0) &&
      Math.abs(u-b.x)<b.w/2+.31 && Math.abs(v-b.z)<b.d/2+.31);
  }
  function light(id:number,on:boolean) {
    const s=shops.find(s=>s.id===id);
    if (s) { s.light=on; s.dirty=true; }
  }
  function update(camera:THREE.PerspectiveCamera,frustum:THREE.Frustum,dt:number,mode:string,
    x:number,z:number,walk:boolean,atDoor:(x:number,z:number)=>boolean) {
    stats.near=stats.detailed=stats.door=0;
    glow.visible=false;
    // 视锥完全背对门窗时，室内墙体挡住了整个街景。
    const view = new THREE.Vector3();
    camera.getWorldDirection(view);
    const horizontal = Math.atan(Math.tan(camera.fov*Math.PI/360)*camera.aspect);
    stats.outside = !active || active.local(camera.position.x,camera.position.z)[1]>-.2 ||
      view.x*Math.sin(active.yaw)+view.z*Math.cos(active.yaw)>-Math.sin(horizontal);
    for (const s of shops) {
      const distance = Math.hypot(camera.position.x-s.x,camera.position.z-s.z,camera.position.y-s.floor);
      const near = distance < (s.house ? 55 : 50);
      const detail = distance < (s.detail ? 18 : 15);
      s.group.visible = s===active || (stats.outside && (distance<11 || frustum.intersectsSphere(s.bounds)));
      s.far.visible = !near;
      if (!near) {
        if (s.house) {
          recycle(s.house.group);
          recycle(s.furniture.group);
          s.house=s.furniture=null;
          s.door=0; s.detail=false;
          stats.freed++;
        }
        continue;
      }
      stats.near++;
      if (!s.house) {
        s.house = shopShell(s.id,s.name,s.upper,s.floor-s.entry);
        if (s.id===3) s.house.group.add(staircase());
        s.house.group.traverse(o=>{
          if (o instanceof THREE.Mesh && !o.material.transparent) o.castShadow=o.receiveShadow=true;
        });
        s.group.add(s.house.group);
      }
      if (!s.furniture || detail!==s.detail) {
        if (s.furniture) recycle(s.furniture.group);
        s.furniture=furnish(s.id,detail);
        s.group.add(s.furniture.group);
        s.detail=detail;
        s.dirty=true;
      }
      if (detail) stats.detailed++;
      if (s.dirty || previousMode!==mode) {
        lighting(s.house,s.furniture,s.light,mode!=='day');
        s.dirty=false;
      }
      const local = walk && (!upstairs || s.id!==3) && Math.hypot(x-s.x,z-s.z)<3;
      const open = local || atDoor(s.x,s.z);
      s.door=clamp(s.door+(open?1:-1)*dt*3.5,0,1);
      s.house.doors.forEach((door,i)=>{door.rotation.y = (i?-1:1)*s.door*Math.PI/2;});
      if (s===active || local) {
        stats.door=s.door;
        if (s.light) {
          glow.visible=true;
          glow.intensity=mode==='day'? 10:18;
          const [lx,lz]=s.at(0,-4.4);
          glow.position.set(lx,s.floor+2.42+stats.height,lz);
        }
      }
    }
    previousMode=mode;
  }
  return {shops,stats,blocked,sync,surface,light,update,get active(){return active;},
    get upstairs(){return upstairs;},reset(){upstairs=false;active=null;}};
}
