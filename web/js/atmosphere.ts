import * as THREE from 'three';
import { rng } from './util.ts';

// 用线性半浮点保留高于白色的天光与太阳高光。由 Three 对这张小全景图做一次预滤波。
function skylight() {
  const width=256, height=128, pixels=new Uint16Array(width*height*4);
  const sky=new THREE.Color(0x99cfff), horizon=new THREE.Color(0xffe6bc);
  const earth=new THREE.Color(0x826549), color=new THREE.Color();
  // 同一片天空按立体角积分为九个球谐系数，均衡档只计算漫反射，省去逐像素环境贴图采样。
  const probe=new THREE.LightProbe(), basis=Array<number>(9);
  const direction=new THREE.Vector3(), radiance=new THREE.Vector3();
  for (let y=0;y<height;y++) {
    const pitch=((y+.5)/height-.5)*Math.PI;
    const h=Math.sin(pitch), ring=Math.cos(pitch);
    const solidAngle=ring*2*Math.PI*Math.PI/(width*height);
    for (let x=0;x<width;x++) {
      const yaw=((x+.5)/width-.5)*2*Math.PI;
      direction.set(Math.cos(yaw)*ring,h,Math.sin(yaw)*ring);
      color.copy(horizon).lerp(h>0 ? sky : earth,Math.min(1,Math.abs(h)*3));
      const light=Math.max(0,h*.84+direction.z*.54);
      const gain=(h<0 ? .3 : .85)+8*Math.pow(light,64);
      THREE.SphericalHarmonics3.getBasisAt(direction,basis);
      radiance.set(color.r,color.g,color.b).multiplyScalar(gain*solidAngle);
      for (let j=0;j<9;j++) probe.sh.coefficients[j].addScaledVector(radiance,basis[j]);
      const offset=4*(y*width+x);
      pixels[offset]=THREE.DataUtils.toHalfFloat(color.r*gain);
      pixels[offset+1]=THREE.DataUtils.toHalfFloat(color.g*gain);
      pixels[offset+2]=THREE.DataUtils.toHalfFloat(color.b*gain);
      pixels[offset+3]=THREE.DataUtils.toHalfFloat(1);
    }
  }
  const map=new THREE.DataTexture(pixels,width,height,THREE.RGBAFormat,THREE.HalfFloatType);
  map.mapping=THREE.EquirectangularReflectionMapping;
  map.colorSpace=THREE.LinearSRGBColorSpace;
  map.minFilter=map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return {map,probe};
}

// 云和水波共用一张可平铺的噪声，缩小时取 mip 层抑制高频闪烁。
function noiseMap() {
  const random=rng(527);
  const map=new THREE.DataTexture(Uint8Array.from({length:128*128},()=>random()*256),128,128,THREE.RedFormat);
  map.wrapS=map.wrapT=THREE.RepeatWrapping;
  map.generateMipmaps=true;
  map.minFilter=THREE.LinearMipmapLinearFilter;
  map.magFilter=THREE.LinearFilter;
  map.needsUpdate=true;
  return map;
}

export function makeAtmosphere(scene:THREE.Scene,renderer:THREE.WebGLRenderer) {
  const sun=new THREE.DirectionalLight(), hemi=new THREE.HemisphereLight();
  scene.add(sun,sun.target,hemi);
  const field=22;
  Object.assign(sun.shadow.camera,{left:-field,right:field,top:field,bottom:-field,near:1,far:150});
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.normalBias=.032;
  sun.shadow.bias=-.00016;
  sun.shadow.radius=2.1;
  renderer.shadowMap.type=THREE.PCFShadowMap;
  const {map,probe}=skylight();
  scene.add(probe);
  scene.fog=new THREE.FogExp2(0xcce1dd,.001);

  const uniforms={
    zenith:{value:new THREE.Color()}, horizon:{value:new THREE.Color()}, haze:{value:new THREE.Color()},
    sunlight:{value:new THREE.Color()}, direction:{value:new THREE.Vector3()},
    noiseMap:{value:noiseMap()}, clock:{value:0}, night:{value:0}, twilight:{value:0},
  };
  const sky=new THREE.Mesh(new THREE.SphereGeometry(9000,36,24),new THREE.ShaderMaterial({
    uniforms, side:THREE.BackSide, depthWrite:false,
    vertexShader:`
      varying vec3 ray;
      void main(){
        ray=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      varying vec3 ray;
      uniform vec3 zenith,horizon,haze,sunlight,direction;
      uniform float clock,night,twilight;
      uniform sampler2D noiseMap;
      float noise(vec2 p){
        vec2 t=fract(p);
        return texture2D(noiseMap,(floor(p)+t*t*(3.-2.*t)+.5)/128.).r;
      }
      float clouds(vec2 p){
        mat2 m=mat2(1.7,1.1,-1.1,1.7);
        return .52*noise(p)+.27*noise(m*p)+.14*noise(m*m*p)+.07*noise(m*m*m*p);
      }
      void main(){
        vec3 d=normalize(ray);
        float h=max(0.,d.y), beam=max(0.,dot(d,direction));
        vec3 color=mix(horizon,zenith,smoothstep(.02,.95,pow(h,.6)));
        color+=sunlight*(pow(beam,8.)*.26+pow(beam,105.)*.56);
        if(night>.5){
          vec2 cell=vec2(atan(d.z,d.x),asin(h))*260.;
          float star=texture2D(noiseMap,(floor(cell)+.5)/128.).r;
          color+=step(.992,star)*(1.-smoothstep(.03,.38,length(fract(cell)-.5)))*smoothstep(.05,.32,h);
        }
        color+=sunlight*3.*smoothstep(.99938,.99963,beam);
        vec2 uv=d.xz/(h+.115)*vec2(1.85,2.6)+vec2(clock*.013,1.9);
        float amount=clouds(uv);
        float edge=smoothstep(.514,.64,amount)*smoothstep(.035,.21,h);
        vec3 lit=mix(vec3(1.45,1.38,1.23),vec3(1.65,.79,.38),twilight);
        vec3 cloud=mix(lit,mix(horizon,zenith,.33),smoothstep(.58,.86,amount));
        color=mix(color,mix(cloud,horizon*.6,night),edge*.86);
        gl_FragColor=vec4(mix(haze,color,smoothstep(-.075,.065,d.y)),1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  }));
  sky.frustumCulled=false;
  sky.renderOrder=100;
  scene.add(sky);
  for (const o of [sky,hemi,sun,probe]) o.layers.enable(1);
  let fill=1;
  function setMode(name:string,m) {
    const day=name==='day', night=name==='night';
    uniforms.night.value=night?1:0;
    uniforms.twilight.value=name==='dusk'?1:0;
    uniforms.zenith.value.set(m.sky[0]);
    uniforms.horizon.value.set(m.sky[1]);
    uniforms.haze.value.set(m.fog[0]);
    uniforms.sunlight.value.set(m.sun[1]).multiplyScalar(night ? .48 : 1.35);
    uniforms.direction.value.copy(m.sun[2]).normalize();
    fill=m.hemi[0];
    hemi.color.set(m.hemi[1]);
    hemi.groundColor.set(m.hemi[2]);
    sun.color.set(m.sun[1]);
    sun.intensity=m.sun[0];
    sun.shadow.intensity=day ? .87 : .73;
    scene.fog.color.set(m.fog[0]);
    (scene.fog as THREE.FogExp2).density=m.fog[1];
    scene.environmentIntensity=day ? .28 : night ? .083 : .18;
    renderer.toneMappingExposure=day ? .91 : night ? 1.22 : 1.08;
  }

  const across=new THREE.Vector3(), up=new THREE.Vector3(), center=new THREE.Vector3();
  function update(camera:THREE.Camera,seconds:number,quality:string) {
    const eye=camera.position;
    sky.position.copy(eye);
    uniforms.clock.value=seconds;
    const fast=quality==='fast';
    const size=quality==='high'?1536:1024;
    sun.castShadow=renderer.shadowMap.enabled=!fast;
    scene.environment=quality==='high'?map:null;
    probe.visible=quality==='balanced';
    probe.intensity=scene.environmentIntensity;
    hemi.intensity=fill+(fast?scene.environmentIntensity*1.5:0);
    if(sun.shadow.mapSize.x!==size || (fast && sun.shadow.map)){
      sun.shadow.map?.depthTexture?.dispose();
      sun.shadow.map?.dispose();
      sun.shadow.map=null;
      sun.shadow.mapSize.setScalar(size);
    }
    // 阴影相机跟随视点，沿光源局部坐标对齐纹素，减轻慢走时屋檐阴影的抖动。
    const light=uniforms.direction.value;
    across.crossVectors(camera.up,light).normalize();
    up.crossVectors(light,across);
    center.copy(eye);
    const step=field*2/size;
    for(const axis of [across,up]){
      const coord=eye.dot(axis);
      center.addScaledVector(axis,Math.round(coord/step)*step-coord);
    }
    sun.target.position.copy(center);
    sun.position.copy(center).addScaledVector(light,80);
  }
  return {setMode,update,uniforms};
}
