import * as THREE from 'three';
import { mergeGeos, rng, clamp } from './util.ts';

// 同一高度场生成切线空间法线和缝隙阴影。数据纹理保持线性，只有底色使用 sRGB。
type Texel = (r:number,g:number,b:number,height:number,roughness:number,occlusion:number)=>void;
function finish(size:number, paint:(x:number,y:number,set:Texel)=>void) {
  const n = size*size, heights = new Float32Array(n);
  const color = new Uint8Array(4*n), normal = new Uint8Array(4*n), mask = new Uint8Array(4*n);
  let i = 0;
  const set:Texel = (r,g,b,h,rough,ao)=>{
    const k = i*4;
    color[k]=clamp(r,0,255); color[k+1]=clamp(g,0,255); color[k+2]=clamp(b,0,255); color[k+3]=255;
    heights[i]=h;
    mask[k]=255*clamp(ao,0,1); mask[k+1]=255*clamp(rough,0,1); mask[k+3]=255;
  };
  for (i=0;i<n;i++) paint(i%size,Math.floor(i/size),set);
  for (i=0;i<n;i++) {
    const x=i%size;
    const dx=heights[x ? i-1 : i+size-1]-heights[x===size-1 ? i-size+1 : i+1];
    const dy=heights[(i-size+n)%n]-heights[(i+size)%n];
    const k=127.5/Math.sqrt(dx*dx+dy*dy+4);
    normal[i*4]=128+dx*k; normal[i*4+1]=128+dy*k; normal[i*4+2]=128+2*k; normal[i*4+3]=255;
  }
  const texture = (pixels:Uint8Array)=>{
    const t = new THREE.DataTexture(pixels,size,size);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.anisotropy = 4;
    t.generateMipmaps = t.needsUpdate = true;
    return t;
  };
  const map=texture(color), normalMap=texture(normal), roughnessMap=texture(mask);
  map.colorSpace=THREE.SRGBColorSpace;
  return {map,normalMap,roughnessMap,aoMap:roughnessMap};
}

export function slate() {
  // 8 米方块内铺 16×8 块青石。错缝跨贴图边界时仍属于同一块砖。
  const random=rng(77);
  const blocks=Array.from({length:128},()=>({
    light:random()*28-14, warm:random()*15-7, polish:.43+random()*.24, offset:random()*20,
  }));
  return finish(512,(x,y,set)=>{
    const row=y>>6, u=(x+16*(row%2))%512;
    const tile=blocks[row*16+(u>>5)], dx=Math.abs(u%32-15.5), dy=Math.abs(y%64-31.5);
    const grit=random()-.5;
    const vein=Math.sin((x+y)*Math.PI/32+tile.offset+Math.sin(y*.52+tile.offset));
    const edge=Math.min(16-dx,32-dy,(46-dx-dy)*.72)+grit*.6+vein*.18;
    const bevel=clamp((edge-.48)/1.75,0,1);
    const nick=random()<.024 && edge<3 ? .46 : 0;
    const wear=bevel*(1-nick);
    const tone=92+wear*(68+tile.light+grit*14+vein*4)-nick*15;
    set(tone+tile.warm-6,tone+1,tone+5-tile.warm*.45,
      wear*1.16+grit*.086+vein*.09, .94+wear*(tile.polish-.94+grit*.1+vein*.04),.59+.41*wear);
  });
}

export function roofTiles() {
  const random=rng(53);
  return finish(256,(x,y,set)=>{
    const ridge=Math.cos((x%32+.5)*Math.PI/16);
    const lip=clamp((y%32+1)/4,0,1);
    const value=84+ridge*18+lip*19+random()*8;
    set(value-12,value,value+10,ridge*2.1+lip*1.1,.65-ridge*.08,.74+.26*lip);
  });
}

let timberMaps:ReturnType<typeof finish>;
export function timberFinish() {
  if (timberMaps) return timberMaps;
  const random=rng(941);
  timberMaps=finish(256,(x,y,set)=>{
    // 非木质零件在图角采一小块中性色，可与木构件继续合批。
    if (x<16 && y<16) return set(255,255,255,0,.78,1);
    const a=x*Math.PI/128, b=y*Math.PI/128;
    const knot=Math.sin(a+Math.sin(5*b))*.9+Math.sin(2*a+3*b)*.4;
    const grain=Math.sin(19*b+3*knot)*.44+Math.sin(61*b+knot)*.19+(random()-.5)*.45;
    const shade=241+grain*22;
    set(shade+5,shade,shade-5,grain*.19,.54+.12*grain,1);
  });
  for (const t of Object.values(timberMaps)) t.userData.shared=true;
  return timberMaps;
}

// 合批前各零件保持独立 UV，梁、板和柱子的木纹沿各自的长边延伸。
export function timberGeometry(parts:Parameters<typeof mergeGeos>[0]) {
  const g=mergeGeos(parts);
  const uv=new Float32Array(g.attributes.position.count*2);
  let cursor=0;
  const scale=new THREE.Vector3();
  for (const {geo,m,c} of parts) {
    const source=geo.attributes.uv, normal=geo.attributes.normal;
    const wood=geo instanceof THREE.BoxGeometry && c[0]>c[1]*1.6 && c[1]>c[2]*1.4;
    scale.setFromMatrixScale(m);
    if (wood) {
      scale.x*=geo.parameters.width; scale.y*=geo.parameters.height; scale.z*=geo.parameters.depth;
    }
    const phase=(cursor%113)/113;
    for (let i=0;i<source.count;i++) {
      const u=source.getX(i), v=source.getY(i);
      if (!wood) {
        uv[cursor++]=(u+1)*.016; uv[cursor++]=(v+1)*.016;
        continue;
      }
      const w=normal.getX(i) ? scale.z : scale.x, h=normal.getY(i) ? scale.z : scale.y;
      uv[cursor++]=phase+(w>h?u*w:v*h)/2.1;
      uv[cursor++]=phase+(w>h?v*h:u*w)/.87;
    }
  }
  return g.setAttribute('uv',new THREE.BufferAttribute(uv,2));
}
