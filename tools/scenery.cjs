// 在漓江同一机位验证动态 GLB、镜面、昼夜、画质切换和跨区卸载。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const {CHROMIUM,SHOT_GL,BENCH_URL='http://127.0.0.1:38411/'}=process.env;
async function test() {
  const browser=await chromium.launch({executablePath:CHROMIUM,
    args:SHOT_GL==='swift'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
  try {
    const page=await browser.newPage({viewport:{width:480,height:320}});
    page.setDefaultTimeout(120000);
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
    await page.addInitScript(()=>{
      window.__THREE_DEVTOOLS__=new EventTarget();
      window.reflections=0;
      __THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(!detail.isScene) return;
        detail.onAfterRender=(r,scene,cam)=>{
          if(!scene.fog || !cam.isPerspectiveCamera) return;
          if (cam.layers.mask===2) { window.reflections++; return; }
          window.world=scene;
          window.eye=cam;
          window.renderer=r;
        };
      });
    });
    await page.goto(new URL('?verify=1&mode=day&cam=4370.5,-3192.5,5.2,0,-.14',BENCH_URL).href);
    const ready=()=>page.waitForFunction(()=>window.__ready && !__stats.stream.pending && !__stats.tiles.pending);
    await ready();
    const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    async function state() {
      await frame();
      return page.evaluate(()=>{
        const boat=world.getObjectByName('BambooRaft'), pole=world.getObjectByName('BambooPole');
        return {boat:boat?.parent.position.toArray(),pole:pole?.quaternion.toArray(),
          shadow:renderer.shadowMap.enabled,environment:!!world.environment,reflections,
          probe:world.children.some(o=>o.isLightProbe && o.visible && o.intensity>0),
          gl:renderer.getContext().getError(),tier:__stats.graphics.tier,post:__stats.graphics.post};
      });
    }
    const first=await state(), next=await state();
    assert(first.boat && first.pole && first.reflections && first.shadow && first.probe);
    assert.notDeepEqual(first.boat,next.boat);
    assert.notDeepEqual(first.pole,next.pole);
    assert(Math.abs(next.boat[1]-106.04)<.04);
    for(const [key,tier] of [['2','high'],['3','fast'],['1','balanced']]) {
      await page.keyboard.press(key);
      await page.keyboard.press('g');
      await page.waitForFunction(()=>!__stats.graphics.loading);
      const a=await state(), b=await state();
      assert.equal(b.tier,tier);
      assert.equal(b.shadow,tier!=='fast');
      assert.equal(b.environment,tier==='high');
      assert.equal(b.probe,tier==='balanced');
      assert.equal(b.post,tier==='high');
      assert.equal(b.reflections>a.reflections,b.shadow);
      assert.equal(b.gl,0);
      console.log('OK',tier,'镜面帧',b.reflections);
    }
    await page.evaluate(()=>eye.position.set(9400,620,-7000));
    await frame(); await ready();
    assert.equal((await state()).boat,undefined);
    await page.evaluate(()=>eye.position.set(4370.5,109,-3192.5));
    await frame(); await ready();
    assert((await state()).boat);
    assert(await page.evaluate(()=>!__stats.stream.errors&&!__stats.tiles.errors));
    assert.deepEqual(errors,[]);
    console.log('OK 竹筏位移、撑篙动画、跨区卸载和重载');
  } finally {await browser.close();}
}
test().catch(e=>{console.error(e);process.exitCode=1;});
