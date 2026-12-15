// 不依赖浏览器帧率，沿真实转向、分段扫掠和停车逻辑检查骑行。
import assert from 'node:assert/strict';
import {makeDrive,placeOnWheels,scooterRadius,front,rear} from '../web/js/ride.ts';
import {makeVehicles} from '../web/js/vehicles.ts';
import {Object3D,Vector3} from 'three';
import {hitsPerson} from '../web/js/physics.ts';

const forward={KeyW:true}, left={KeyW:true,KeyA:true};
for (const fps of [10,30,60,120]) {
  const drive=makeDrive();
  let car={x:0,z:0,yaw:0,speed:0}, walker=null;
  const fleet=makeVehicles([{id:0,kind:'scooter',x:0,z:0,yaw:0}],()=>false);
  const v=fleet.all[0];
  fleet.apply({...v,rider:'local'});
  function move(x,z,dx,dz) {
    if (walker && hitsPerson(x,z,x+dx,z+dz,walker.x,walker.z,.70)) return {x,z,hit:true};
    return {x:x+dx,z:z+dz,hit:false};
  }
  function run(keys,frames=1,mouse=0) {
    for(let i=0;i<frames;i++){
      car=drive.step('scooter',1/fps,keys,car.x,car.z,car.yaw,move,mouse);
      fleet.drive(v,car.x,car.z,car.yaw,1/fps,car.lifting);
    }
    return car;
  }
  run(forward,fps);
  assert(v.pitch>.015 && v.pitch<.03 && v.lean===0,'加速时前叉卸载');
  run(forward,fps);
  assert(Math.abs(car.speed-10)<1e-6);
  assert(run(left).yaw<.02,'起转不能跳变');
  run(left,fps-1);
  const turning=car.yaw;
  assert(v.lean>.3 && v.lean<=.38 && v.steer>0,'左转时车身和前轮都朝向弯内');
  assert(turning>.40 && turning<.50,'满速转弯幅度');
  run(forward,fps);
  assert(car.yaw-turning>.04 && car.yaw-turning<.11,'松开后逐渐回正');
  assert(Math.abs(v.lean)<.005 && Math.abs(v.steer)<.005,'出弯后恢复直立');
  const straight=car.yaw;
  assert(run(forward,1,.5).yaw-straight<.02,'单帧鼠标突跳');
  run({},fps);
  assert(car.speed>6 && car.speed<9,'松油门滑行');
  run({Space:true},fps/2);
  assert(v.pitch<-.035 && v.pitch>=-.045,'制动时车头下压');
  assert.equal(run({Space:true},fps/2).speed,0);
  fleet.apply({...v,rider:null});
  assert(v.speed===0 && v.pitch===0 && v.lean===0 && v.steer===0,'下车清除悬挂和压弯状态');

  drive.reset();
  car={x:0,z:0,yaw:0,speed:0};
  fleet.apply({...v,...car,rider:'local'});
  walker={x:0,z:-18};
  run({...forward,ShiftLeft:true},4*fps);
  assert.equal(car.speed,0);
  assert(!car.lifting && car.z-walker.z>=1.32 && car.z-walker.z<1.6,'撞人必须落轮、停车');
  const stopped=car.z;
  assert(run({KeyS:true},fps).z>stopped+1,'碰撞后能倒车脱离');
}
assert(hitsPerson(0,0,2,0,1,.69,.70),'两端都在圆外的侧擦也须检测');
assert(!hitsPerson(0,0,2,0,1,.72,.70),'留有间隙应能通过');
assert(!hitsPerson(.1,0,.2,0,0,0,.70),'初始重叠允许退出');
// 以车轮轴心为参照，核对平路和坡道上翘头时的支点。
for(const slope of [0,-.15,.15]){
  const root=new Object3D(), ground=(x,z)=>slope*z;
  const axle=z=>root.localToWorld(new Vector3(0,scooterRadius,z));
  placeOnWheels(root,ground,0,0,0);
  const pivot=axle(rear), height=axle(front).y;
  placeOnWheels(root,ground,0,0,0,1);
  assert(pivot.distanceTo(axle(rear))<1e-6 && axle(front).y>height+.5,'翘头支点不应漂移');
}
console.log('OK 转向、回正、压弯、制动俯仰、翘头、行人碰撞和倒车脱离');

for (const [model, kmh, brake] of [['bike',21.6,10],['sport',48,12],['retro',30,8.5],['touring',42,10.5],['scooter',36,10]]) {
  const drive=makeDrive();
  const move=(x,z,dx,dz)=>({x:x+dx,z:z+dz,hit:false});
  const step=keys=>drive.step(model,.05,keys,0,0,0,move).speed;
  for (let i=0;i<80;i++) step(forward);
  assert(Math.abs(step(forward)*3.6-kmh)<1e-6,model+' 最高车速');
  assert(Math.abs(step({Space:true})-(kmh/3.6-brake*.05))<1e-6,model+' 制动');
}
console.log('OK 五种车型的最高车速和制动');
