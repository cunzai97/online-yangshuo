import * as THREE from 'three';
import { lerp, mergeGeos, rng } from './util.ts';
import { makeCollision, type Ground, type World } from './world.ts';
import type { buildRoads } from './roads.ts';
import type { makeVisibility } from './visibility.ts';

// 保持行道树原有包围范围，冠顶向阳、枝下偏青，三团叶簇共用一次绘制。
export function crownShape() {
  const leaf = new THREE.IcosahedronGeometry(1);
  const cluster = (x:number,y:number,z:number,r:number,light:number) => ({
    geo:leaf, c:[light,light,.96],
    m:new THREE.Matrix4().makeScale(r,r*.92,r).setPosition(x,y,z),
  });
  const crown = mergeGeos([
    cluster(.04,.26,-.13,.78,1.06),
    cluster(-.43,-.14,.11,.59,.82),
    cluster(.42,-.2,.14,.56,.76),
  ]);
  const {color,position} = crown.attributes;
  for (let i=0;i<position.count;i++) {
    const y=position.getY(i);
    color.setXYZ(i,color.getX(i)*(.94+y*.58),color.getY(i)*(.93+y*.39),.82-.17*y);
  }
  return crown;
}

// 芦苇有深浅两层叶片和穗子。竹梢向水面倾斜，叶簇之间留出透光缝隙。
function bankClump(bamboo:boolean) {
  const random=rng(bamboo?3618:124), parts=[];
  const add=(geo:THREE.BufferGeometry,hex:number)=>parts.push({geo,c:new THREE.Color(hex).toArray()});
  add(new THREE.IcosahedronGeometry(1).scale(1.88,.33,1.21).translate(0,-.06,.32),bamboo?0x45612c:0x808e38);
  if (!bamboo) {
    for(let i=0;i<4;i++){
      const r=.32+random()*.62;
      add(new THREE.IcosahedronGeometry(r).scale(1,.69,.78).rotateY(i)
        .translate((random()-.5)*3,.035,-.34-random()*.48),[0x776e59,0x807f6b,0xaaa893][i%3]);
    }
  }
  for (let i=0;i<(bamboo?6:24);i++) {
    const x=(random()-.5)*3.3, z=random()-.46;
    const h=bamboo?4+random()*5.7:.5+random()*1.54;
    const lean=(random()-.5)*.48;
    if (bamboo) {
      const bow=random()*.29;
      add(new THREE.CylinderGeometry(.036,.094,h+.87,5,1,true)
        .translate(0,h/2-.435,0).rotateZ(-lean).rotateX(-bow).translate(x,0,z),i%2?0x728a36:0x496e42);
      for(let j=0;j<7;j++) {
        const f=h*(.58+j*.067), a=i+j*2.4, r=.74+random()*.77;
        add(new THREE.OctahedronGeometry(r).scale(1,.31,.59).rotateZ((random()-.42)*.8)
          .translate(.58*r,0,0).rotateY(a).translate(f*Math.sin(lean),f*Math.cos(lean),0)
          .rotateX(-bow).translate(x,0,z), j<2?0x1d5d43:j<6?0x448240:0x88a344);
      }
    } else {
      add(new THREE.ConeGeometry(.132,h+.48,3,1,true).translate(0,h/2-.24,0)
        .rotateZ(lean*2.4).translate(x,0,z),[0x456630,0x77902e,0xb5ac47,0x558346][i%4]);
      if(i%6===0) {
        add(new THREE.CylinderGeometry(.021,.032,h+1,3,1,true).translate(x,h/2+.08,z),0x8a7d37);
        add(new THREE.OctahedronGeometry(.088).scale(1,3.4,1).translate(x,h+.66,z),0xffde98);
      }
    }
  }
  return mergeGeos(parts);
}

function riverBanks(osm:World,ground:Ground,roads:ReturnType<typeof buildRoads>,
    visibility:ReturnType<typeof makeVisibility>,scene:THREE.Scene) {
  const random=rng(2142), {blocked}=makeCollision(osm.buildings);
  const banks:[number[][],number[][]]=[[],[]];
  const {groundY}=ground;
  for(const {L,R,C,w} of osm.rivers) {
    if(w<30) continue;
    for(const side of [L,R]) for(let i=1;i<C.length;i++) {
      const a=C[i-1], b=C[i], u=side[i-1], v=side[i];
      const span=Math.hypot(v[0]-u[0],v[1]-u[1]);
      for(let s=random()*3;s<span;s+=1.7+random()*4.6) {
        const t=s/span, y=lerp(a[2],b[2],t), cx=lerp(a[0],b[0],t), cz=lerp(a[1],b[1],t);
        if(groundY(cx,cz)>=y) continue;
        const dx=lerp(u[0],v[0],t)-cx, dz=lerp(u[1],v[1],t)-cz;
        const width=Math.hypot(dx,dz);
        if(width<9) continue;
        // 河带与实测三角面会提前相交。找实际露出的滩头，不沿河带外框种植。
        let lo=0, hi=1;
        for(let j=0;j<8;j++) {
          const m=(lo+hi)*.5;
          if(groundY(cx+dx*m,cz+dz*m)<y) lo=m; else hi=m;
        }
        const nx=dx/width,nz=dz/width;
        const density=Math.sin(cx*.067+cz*.12)+Math.cos(cz*.059-cx*.028);
        for(let bamboo=0;bamboo<2;bamboo++) {
          if(random()>(bamboo ? .21 : .79)+density*.23) continue;
          const d=width*hi+(bamboo?4+random()*6:random()*2.3-.85);
          const x=cx+nx*d,z=cz+nz*d,g=groundY(x,z);
          if(Math.abs(g-y)>3 || blocked(x,z,3) || roads.walkAt(x,z)>-1e8) continue;
          const size=.7+random()*.72;
          if(Math.abs(groundY(x+nz*2,z-nx*2)-groundY(x-nz*2,z+nx*2))>1.3) continue;
          if(roads.walkAt(x+2*nz,z-2*nx)>-1e8 || roads.walkAt(x-2*nz,z+2*nx)>-1e8) continue;
          banks[bamboo].push([x,g,z,Math.atan2(nx,nz)+(random()-.5)*.56,size,
            bamboo?size:size+Math.max(0,y-g)*.41]);
        }
      }
    }
  }
  const mat=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.94,side:THREE.DoubleSide,flatShading:true});
  const time={value:0};
  mat.onBeforeCompile=shader=>{
    shader.uniforms.bankTime=time;
    shader.vertexShader='uniform float bankTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 foot=instanceMatrix[3].xyz;
      transformed.x+=sin(bankTime*1.42+dot(foot.xz,vec2(.22,.34))+position.x*.21)*max(0.,position.y-.5)*.038;
      transformed*=1.-smoothstep(228.,340.,distance(cameraPosition,foot));
    `);
  };
  const m=new THREE.Matrix4(),scale=new THREE.Vector3(),color=new THREE.Color();
  banks.forEach((points,i)=>{
    if(!points.length) return;
    const mesh=new THREE.InstancedMesh(bankClump(!!i),mat,points.length);
    points.forEach(([x,y,z,yaw,size,h],j)=>{
      m.makeRotationY(yaw).scale(scale.set(size,h,size));
      mesh.setMatrixAt(j,m.setPosition(x,y,z));
      mesh.setColorAt(j,color.setRGB(.7+random()*.55,.78+random()*.38,.77+random()*.51));
    });
    mesh.onBeforeRender=()=>{time.value=performance.now()*.001;};
    mesh.layers.enable(1);
    mesh.castShadow=mesh.receiveShadow=true;
    scene.add(mesh);
    visibility.track(mesh,42,null,340);
  });
}

// 用凸脊上的石笋补出 DEM 采不到的峰顶剪影。近景回落到实测地表，飞行和步行共用原高度。
function ridgeShape() {
  const sides=9;
  const radius=[0,.35,.54,.61,1.15,.94], height=[1,.91,.72,.33,-.22,-3.7];
  const shape=new THREE.CylinderGeometry(1,1,2,sides,height.length-1,true);
  const pos=shape.attributes.position, tint=new Float32Array(pos.count*3);
  const moss=new THREE.Color(0x325e48), limestone=new THREE.Color(0x86907a);
  for (let i=0;i<pos.count;i++) {
    const j=Math.floor(i/(sides+1)), a=i%(sides+1)%sides;
    const w=radius[j]*(1+.31*Math.sin(8*a+.27*j));
    const y=height[j]+radius[j]*Math.cos(a*4.7)*.21;
    // 峰顶偏斜，底部收回山中，避免陡坡背面露出开口。
    pos.setXYZ(i,pos.getX(i)*w+.23*Math.max(0,y),y,pos.getZ(i)*w);
    const color=moss.clone().lerp(limestone,j===2 || j===3 ? .54+.40*Math.cos(a*4.3) : 0);
    color.multiplyScalar((j===0 ? 1.3 : .78)+.26*Math.sin(a*5.2)).toArray(tint,i*3);
  }
  shape.computeVertexNormals();
  shape.setAttribute('color',new THREE.BufferAttribute(tint,3));
  return shape;
}

export function buildGrove(osm:World, ground:Ground, roads:ReturnType<typeof buildRoads>,
    visibility:ReturnType<typeof makeVisibility>, scene:THREE.Scene, grain:THREE.Texture) {
  const {cols,rows,dx,dz,h,groundY}=ground;
  const random=rng(816), wet=new Set(osm.waterMask);
  const town=new Set<string>();
  const block=(x:number,z:number)=>Math.round(x/60)+','+Math.round(z/60);
  for (const b of osm.buildings) for (const [x,z] of b.p) town.add(block(x,z));
  const spots=[], ridges=[];
  for (let r=2;r<rows-2;r++) {
    for (let i=2;i<cols-2;i++) {
      const p=r*cols+i;
      const slope=Math.hypot((h[p+1]-h[p-1])/(2*dx),(h[p+cols]-h[p-cols])/(2*dz));
      const upland=THREE.MathUtils.smoothstep(h[p],119,155);
      const crest=h[p]-(h[p+2]+h[p-2]+h[p+2*cols]+h[p-2*cols])*.25;
      const rock=h[p]>240 && crest>11 && slope<.86 && random()<.58;
      if (!rock && (slope>1 || random()>.1+.58*upland)) continue;
      const x=(i+random()-.5)*dx, z=(r-rows+1+random()-.5)*dz;
      if (town.has(block(x,z)) || wet.has(Math.floor(x/48)+','+Math.floor(z/48))) continue;
      if (roads.walkAt(x,z)>-1e8) continue;
      const y=groundY(x,z);
      if (rock) ridges.push([x,y,z,25+random()*18,Math.min(74,crest*(1.7+random()*1.8))]);
      else spots.push([x,y,z,1+random()*.68+upland*1.28,upland]);
    }
  }
  const canopy=crownShape().scale(4.2,3.4,4.2).translate(0,3.8,0);
  const trunk=new THREE.CylinderGeometry(.12,.38,4.5,5,1,true).translate(0,1.65,0);
  const tree=mergeGeos([{geo:canopy},{geo:trunk,c:[.51,.13,.08]}]);
  tree.attributes.color.array.set(canopy.attributes.color.array);
  const material=new THREE.MeshStandardMaterial({vertexColors:true,roughness:.95,flatShading:true});
  const wind={value:0};
  material.onBeforeCompile = shader => {
    shader.uniforms.groveTime=wind;
    shader.vertexShader='uniform float groveTime;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      vec3 root=instanceMatrix[3].xyz;
      float phase=dot(root.xz,vec2(.092,.056));
      float sway=sin(phase+groveTime*1.3)+.4*sin(phase*2.7+groveTime*2.9);
      transformed.x+=sway*.095*smoothstep(1.,7.,position.y);
      // 远处树冠逐渐并入林地底色，避免分格卸载时整片跳变。
      transformed*=1.-smoothstep(1450.,2080.,distance(cameraPosition,root));
    `);
  };
  const trees=new THREE.InstancedMesh(tree,material,spots.length);
  trees.onBeforeRender=()=>{wind.value=performance.now()*.001;};
  const m=new THREE.Matrix4(), scale=new THREE.Vector3(), leaf=new THREE.Color();
  spots.forEach(([x,y,z,s,upland],i)=>{
    m.makeRotationY(random()*Math.PI*2).scale(scale.set(s,s*(.7+random()*.27),s*(.77+random()*.32)));
    trees.setMatrixAt(i,m.setPosition(x,y,z));
    trees.setColorAt(i,leaf.setHSL(.215+.126*upland+random()*.085,.39,.398+random()*.13-.129*upland,THREE.SRGBColorSpace));
  });
  const rock=new THREE.MeshStandardMaterial({map:grain,vertexColors:true,roughness:1,flatShading:true});
  rock.onBeforeCompile = shader => {
    shader.vertexShader=shader.vertexShader.replace('#include <begin_vertex>',`
      #include <begin_vertex>
      float d=distance(cameraPosition,instanceMatrix[3].xyz);
      transformed*=smoothstep(110.,255.,d)*(1.-smoothstep(2050.,2680.,d));
      vMapUv=uv*vec2(2.,.52)+fract(instanceMatrix[3].xz);
    `);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      diffuseColor.rgb*=clamp(1.+(texture2D(map,vMapUv).r-.86)*11.,.38,1.55);
    `);
  };
  const cliffs=new THREE.InstancedMesh(ridgeShape(),rock,ridges.length);
  ridges.forEach(([x,y,z,w,h],i)=>{
    m.makeRotationY(random()*Math.PI*2).scale(scale.set(w,h,w*(.66+random()*.45)));
    cliffs.setMatrixAt(i,m.setPosition(x,y,z));
  });
  for (const mesh of [trees,cliffs]) {
    scene.add(mesh);
    mesh.layers.enable(1);
    visibility.track(mesh,160,null,mesh===trees ? 2080 : 2680);
  }
  riverBanks(osm,ground,roads,visibility,scene);
}
