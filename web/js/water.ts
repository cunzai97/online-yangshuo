import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import type { World } from './world.ts';
import type { makeAtmosphere } from './atmosphere.ts';

export function makeWater(geometry:THREE.BufferGeometry, rivers:World['rivers'],
  sky:ReturnType<typeof makeAtmosphere>['uniforms'],wake:THREE.Vector4) {
  // 河道逐站有高差，只把最近的宽河段当作反射平面，水面顶点仍严格贴合原河道。
  const mirror = new Reflector(new THREE.BufferGeometry(),{textureWidth:512,textureHeight:320,multisample:0});
  mirror.rotation.x=-Math.PI/2;
  const transform = new THREE.Matrix4(), inverse=new THREE.Matrix4();
  const reflect = {value:0};
  const shader = new THREE.ShaderMaterial({
    side:THREE.DoubleSide, transparent:true, depthWrite:false, forceSinglePass:true,
    uniforms:{...sky, mirrorMap:{value:mirror.getRenderTarget().texture},
      transform:{value:transform}, reflection:reflect,wake:{value:wake}},
    vertexShader:`
      varying vec3 pos;
      void main(){
        pos=position;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
      }`,
    fragmentShader:`
      uniform float clock,night,twilight,reflection;
      uniform vec4 wake;
      uniform sampler2D noiseMap,mirrorMap;
      uniform mat4 transform;
      uniform vec3 sunlight,direction,horizon,haze;
      varying vec3 pos;
      void main(){
        vec3 view=normalize(cameraPosition-pos);
        float dist=distance(cameraPosition,pos);
        vec2 p=pos.xz*.012;
        vec2 drift=clock*vec2(.0024,-.006);
        vec2 waves=vec2(texture2D(noiseMap,p*vec2(.34,1.35)+drift).r,
          texture2D(noiseMap,mat2(.8,.45,-.5,.74)*p-drift*.64).r)-.5;
        vec3 n=normalize(vec3(waves.x*.21,1.,waves.y*.18));
        vec3 r=reflect(-view,n);
        float fresnel=pow(1.-clamp(dot(n,view),0.,1.),3.);
        vec3 deep=mix(vec3(.008,.173,.165),vec3(.012,.095,.115),twilight);
        deep=mix(deep,vec3(.006,.027,.048),night);
        vec3 sky=mix(horizon,vec3(.18,.47,.55)*(1.-night*.93),smoothstep(0.,.95,r.y));
        vec3 surface=mix(deep,sky,.065+.36*fresnel);
        if(reflection>0.){
          vec4 q=transform*vec4(pos,1.);
          vec2 uv=q.xy/q.w+waves*vec2(.028,.045);
          vec3 reflected=texture2D(mirrorMap,clamp(uv,.002,.998)).rgb;
          surface=mix(surface,reflected*vec3(.66,.83,.84),reflection*(.22+.58*fresnel));
        }
        float glint=max(dot(r,direction),0.);
        float streak=smoothstep(.39,.49,waves.x)*smoothstep(.19,.4,waves.y);
        surface+=sunlight*(pow(glint,95.)*.36+pow(glint,820.)*2.4+streak*.62);
        surface*=1.+.24*waves.y;
        vec2 local=pos.xz-wake.xy;
        if(dot(local,local)<110. && dot(wake.zw,wake.zw)>.5){
          float across=abs(dot(local,vec2(wake.w,-wake.z)));
          float along=dot(local,wake.zw);
          float arc=across-.55-.21*(along+2.8)+.18*waves.y;
          float froth=exp(-18.*abs(arc))+.28*exp(-9.*abs(arc-.4));
          surface+=sunlight*froth*smoothstep(-3.,-2.,along)*(1.-smoothstep(-2.,8.,along))*.46;
          surface*=.58+.42*smoothstep(.35,1.12,length(vec2(across,along*.29)));
        }
        gl_FragColor=vec4(mix(surface,haze,1.-exp(-dist*dist*.00000042)),.96);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const mesh=new THREE.Mesh(geometry,shader);
  const broad=rivers.filter(r=>r.w>=30);
  function update(camera:THREE.PerspectiveCamera,tier:string) {
    reflect.value=0;
    if (tier==='fast') return;
    const eye=camera.position;
    let nearest=160, height=0;
    for (const {C,w} of broad) for (let i=1;i<C.length;i++) {
      const [x,z,y]=C[i-1], dx=C[i][0]-x, dz=C[i][1]-z;
      const t=THREE.MathUtils.clamp(((eye.x-x)*dx+(eye.z-z)*dz)/(dx*dx+dz*dz||1),0,1);
      const d=Math.hypot(eye.x-x-t*dx,eye.z-z-t*dz)-w*.5;
      if (d<nearest) { nearest=d; height=y+t*(C[i][2]-y); }
    }
    if (nearest>92 || eye.y<height || eye.y-height>170) return;
    reflect.value=(1-THREE.MathUtils.smoothstep(nearest,24,92))*(1-THREE.MathUtils.smoothstep(eye.y-height,60,170));
    mirror.position.y=height;
    mirror.updateMatrixWorld();
    mirror.getReflectionCamera(camera).layers.set(1);
  }
  mesh.onBeforeRender=(renderer,scene,camera,geometry,material,group)=>{
    if (!reflect.value || scene.overrideMaterial || material!==shader) return;
    mirror.onBeforeRender(renderer,scene,camera,geometry,material,group);
    const uniforms=(mirror.material as THREE.ShaderMaterial).uniforms;
    transform.copy(uniforms.textureMatrix.value).multiply(inverse.copy(mirror.matrixWorld).invert());
  };
  return {mesh,update};
}
