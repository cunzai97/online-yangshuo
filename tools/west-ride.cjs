// BENCH_URL=http://127.0.0.1:38411/ node tools/west-ride.cjs [输出目录]
// 默认保存节点截图和轨迹，RECORD=1 另存 900 帧不带 HUD 的 JPEG。
// 真实键鼠输入，从出生点一路到花间客栈阳台，不用地图、传送或测试专用角色接口。
// 以 100 ms 推进浏览器时钟，便于在软件渲染下重放。此脚本不测设备帧率。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {BENCH_URL='http://127.0.0.1:38411/',CHROMIUM,SHOT_GL,RECORD,GFX='fast'}=process.env;
const out=process.argv[2] || 'captures/west-ride';
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const distance=(a,b)=>Math.hypot(a.x-b.x,a.z-b.z);
const yawTo=(a,b)=>Math.atan2(a.x-b.x,a.z-b.z);
const path=[[4110.2,-3167.8],[4076.3,-3202.3],[4067.4,-3215.8],[4050.6,-3234.4]];
// 第一段留出左侧停放的两辆车，拐过路口后收向街中。
function lane(s) {
  for(let i=1;i<path.length;i++){
    const [x,z]=path[i-1],dx=path[i][0]-x,dz=path[i][1]-z;
    const len=Math.hypot(dx,dz);
    if(s<=len || i===path.length-1){
      const side=i===1 ? .65 : 0;
      return {x:x+(dx*s-dz*side)/len,z:z+(dz*s+dx*side)/len};
    }
    s-=len;
  }
}

async function test(){
  fs.mkdirSync(out,{recursive:true});
  if(RECORD)fs.mkdirSync(out+'/frames',{recursive:true});
  const browser=await chromium.launch({executablePath:CHROMIUM,
    args:SHOT_GL==='swift'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
  const page=await browser.newPage({viewport:{width:768,height:432}});
  const errors=[], checkpoints=[], trace=[];
  const down=new Set();
  let state,frame=0;
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
  async function hold(...next){
    for(const k of down)if(!next.includes(k)){await page.keyboard.up(k);down.delete(k)}
    for(const k of next)if(!down.has(k)){await page.keyboard.down(k);down.add(k)}
  }
  function mark(name){
    const entry={name,seconds:frame/10,...state};
    checkpoints.push(entry);
    console.log(name,entry.seconds,entry.x.toFixed(2),entry.z.toFixed(2),entry.shop,entry.level,entry.local);
    return page.screenshot({path:out+'/'+name+'.png'});
  }
  async function tick(n=1){
    for(let i=0;i<n;i++){
      assert(++frame<=900,'超过 90 秒，最后落点 '+JSON.stringify(state));
      await page.clock.fastForward(100);
      const data=await page.evaluate(record=>{
        const {player,vehicles,shops,street,graphics}=__stats;
        const car=vehicles.nearby.find(v=>v.id===vehicles.mounted);
        const c=window.eye, f=c.getWorldDirection(c.position.clone());
        // 由实际镜头位置和第三人称距离反推角色坐标，第一人称距离为零。
        return {x:c.position.x+f.x*player.distance,z:c.position.z+f.z*player.distance,
          yaw:c.rotation.y,ride:player.ride,car,shop:shops.shop,level:shops.level,door:shops.door,
          local:shops.local,height:shops.height,contacts:street.contacts,tier:graphics.tier,
          image:record?window.renderer.domElement.toDataURL('image/jpeg',.92):null};
      },!!RECORD);
      const {image,...now}=data;
      if(image)fs.writeFileSync(out+'/frames/'+String(frame).padStart(4,'0')+'.jpg',Buffer.from(image.split(',')[1],'base64'));
      if(state && state.ride===now.ride)assert(distance(now,state)<1.15,'单帧位移异常');
      state=now;
      trace.push({frame,keys:[...down],...now});
      if(frame%50===0)console.log('t',frame/10,now.x.toFixed(2),now.z.toFixed(2),now.yaw.toFixed(2),now.car?.speed?.toFixed(2),now.contacts);
    }
  }
  async function until(keys,done,limit){
    await hold(...keys);
    try{
      for(let i=0;i<limit;i++){
        if(done(state))return;
        await tick();
      }
      assert(done(state),'移动超时 '+keys+' '+JSON.stringify(state));
    }finally{await hold()}
  }
  async function turn(angle,frames=12,vertical=0){
    const dx=-wrap(angle-state.yaw)/.0022,dy=-vertical/.0022;
    if(Math.hypot(dx,dy)<4)return;
    await page.mouse.move(420,210);
    await page.mouse.down();
    for(let j=1;j<=frames;j++){
      const t=(1-Math.cos(Math.PI*j/frames))/2;
      await page.mouse.move(420+dx*t,210+dy*t);
      await tick();
    }
    await page.mouse.up();
    await tick(3);
    assert(Math.abs(wrap(state.yaw-angle))<.025,'转向未完成 '+state.yaw+' / '+angle);
  }
  try{
    await page.addInitScript(()=>{
      window.__THREE_DEVTOOLS__=new EventTarget();
      __THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(detail.isWebGLRenderer)window.renderer=detail;
        if(detail.isScene)detail.onAfterRender=(r,s,c)=>{
          if(s.fog && c.isPerspectiveCamera && !r.getRenderTarget())window.eye=c;
        };
      });
    });
    const epoch=Date.now();
    await page.clock.install({time:epoch});
    await page.clock.pauseAt(epoch+1000);
    await page.goto(new URL('?spawn=west&view=third&mode=dusk&radius=192&verify=1&gfx='+GFX,BENCH_URL).href);
    const deadline=Date.now()+100000;
    while(!await page.evaluate(()=>window.__ready && window.eye && !__stats.tiles.pending)){
      assert(!errors.length && Date.now()<deadline,'未就绪 '+errors.join(' '));
      await page.clock.fastForward(100);
      await new Promise(r=>setTimeout(r,60));
    }
    const sites=await page.evaluate(()=>__stats.shops.sites);
    const inn=sites.find(s=>s.slug==='inn'),books=sites.find(s=>s.slug==='books');
    const entrance={x:inn.x+6*Math.sin(inn.yaw),z:inn.z+6*Math.cos(inn.yaw)};
    await tick(2);
    assert(distance(state,lane(0))<1);
    await mark('start');
    await turn(state.yaw-.56,26,.09);
    await tick(7);
    await turn(.77663,27,-.09);
    await hold('w');
    for(let i=0;i<40;i++){
      await tick();
      if(await page.evaluate(()=>__stats.vehicles.nearest===1))break;
    }
    await hold();
    await page.keyboard.press('b');await tick(9);
    assert.equal(state.car?.id,1);
    assert.equal(state.ride,'scooter');
    await mark('scooter');
    let s=6.8, shown=false, lifted=false;
    for(let i=0;i<300;i++){
      const c=state.car;
      while(s<69.5 && distance(c,lane(s+.1))<distance(c,lane(s)))s+=.1;
      if(s>68.6-c.speed*c.speed/20)break;
      const err=wrap(yawTo(c,lane(s+4))-c.yaw)-.15*c.speed*Math.tan(c.steer)/1.12;
      const keys=[];
      if(s>24 && s<29)keys.push('w','Shift');
      else if(c.speed<3.1)keys.push('w');
      if(Math.abs(err)>.052)keys.push(err>0?'a':'d');
      await hold(...keys);
      await tick();
      if(!shown && s>22){shown=true;await mark('shops')}
      if(!lifted && state.car.wheelie===1){lifted=true;await mark('wheelie')}
    }
    assert(lifted,'骑行中未完成翘头');
    await until(['Space'],a=>Math.abs(a.car.speed)<.01,20);
    await tick(5);
    const parked=state.car;
    assert(s>66 && distance(parked,books)<8.4 && Math.abs(parked.speed)<.01,'停车位置不符 '+JSON.stringify(parked));
    await mark('brake');
    await page.keyboard.press('b');await tick(7);
    assert.equal(state.ride,'walk');
    const bike=await page.evaluate(()=>__stats.vehicles.nearby.find(v=>v.id===1));
    assert(bike && !bike.rider && distance(parked,bike)<.01);
    await turn(yawTo(state,books),16,.095);
    await mark('books');
    await tick(21);
    // 原路步行回客栈，经过转弯再对齐入口，避开车位和外摆。
    for(const point of [lane(48),entrance]){
      await turn(yawTo(state,point),18);
      await until(['w'],a=>distance(a,point)<.32,145);
    }
    await turn(inn.yaw,22,-.095);
    await mark('inn');
    await until(['w'],a=>a.shop==='inn' && a.local[1]<-.78,44);
    assert(state.level===1 && state.door>.9);
    await page.keyboard.press('f');await tick(5);
    await mark('lobby');
    await tick(8);
    await until(['a'],a=>a.local[0]<-3.12,25);
    await until(['w'],a=>a.local[1]<-8.1,45);
    assert(state.level===2 && state.height>2);
    await until(['d'],a=>a.local[0]>-.13,23);
    await turn(inn.yaw+Math.PI,35);
    await until(['w'],a=>a.local[1]>-3.6,30);
    await mark('room');
    await turn(inn.yaw+Math.PI-.58,14,-.13);
    await turn(inn.yaw+Math.PI,15,.13);
    await until(['w'],a=>a.local[1]>.56,26);
    assert(state.shop==='inn' && state.level===2 && state.local[1]<1.25);
    await mark('balcony');
    await turn(inn.yaw+Math.PI-.76,23,-.18);
    await tick(8);
    await turn(inn.yaw+Math.PI+.69,45,.2);
    await tick(900-frame);
    await mark('dusk');
    assert.deepEqual(errors,[]);
    assert(await page.evaluate(()=>!__stats.tiles.errors && !__stats.stream.errors && !renderer.getContext().isContextLost()));
    console.log('OK 西街黄昏，90 秒游戏时间，停车后步行进店上楼');
  }catch(e){
    await page.screenshot({path:out+'/failed.png'}).catch(()=>{});
    throw e;
  }finally{
    fs.writeFileSync(out+'/ride.json',JSON.stringify({stepMs:100,errors,checkpoints,trace}));
    await browser.close();
  }
}
test().catch(e=>{console.error(e);process.exitCode=1});
