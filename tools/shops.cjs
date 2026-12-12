// 通过逛店菜单抵达门外，用真实移动键进出，记录门口、店内的绘制量和截图。
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {CHROMIUM,SHOT_GL,BENCH_URL='http://127.0.0.1:38411/',SHOP}=process.env;
const out=process.argv[2] || 'captures/rooms';
const shops=['cafe','rice','tea','fish','books','inn'];

async function test() {
  assert(!SHOP || shops.includes(SHOP));
  fs.mkdirSync(out,{recursive:true});
  const browser=await chromium.launch({executablePath:CHROMIUM,
    args: SHOT_GL==='swift'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
  const failures=[];
  try {
    const page=await browser.newPage({viewport:{width:800,height:500}});
    page.setDefaultTimeout(70000);
    page.on('pageerror',e=>failures.push(e.message));
    page.on('console',m=>{if(m.type()==='error') failures.push(m.text());});
    await page.addInitScript(swift=>{
      const pixel=new Uint8Array(4);
      window.__THREE_DEVTOOLS__=new EventTarget();
      __THREE_DEVTOOLS__.addEventListener('observe',({detail})=>{
        if(detail.isWebGLRenderer) window.renderer=detail;
        if(swift && detail.isScene) detail.onAfterRender=r=>{
          if (r.getRenderTarget()) return;
          const gl=r.getContext();
          gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
        };
      });
    },SHOT_GL==='swift');
    const key=k=>page.keyboard.press(k);
    const stats=()=>page.evaluate(()=>window.__stats.shops);
    const frame=()=>page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const results=[];
    async function shot(label) {
      await frame();
      const data=await page.evaluate(()=>{
        const {shops:s,graphics:g}=__stats;
        return {shop:s.shop,level:s.level,local:s.local,height:s.height,door:s.door,
          calls:g.calls,triangles:g.triangles,near:s.near,detailed:s.detailed,freed:s.freed,
          gl:renderer.getContext().getError(),...renderer.info.memory};
      });
      assert.equal(data.gl,0);
      await page.screenshot({path:out+'/'+label+'.png'});
      results.push({label,...data});
      console.log(label,JSON.stringify(data));
    }
    async function move(k,until,fast=false) {
      if (fast) await page.keyboard.down('Shift');
      await page.keyboard.down(k);
      try { await page.waitForFunction(until,null,{timeout:40000}); }
      finally { await page.keyboard.up(k); if(fast) await page.keyboard.up('Shift'); }
    }
    async function turn() {
      await page.mouse.move(520,240);
      await page.mouse.down();
      await page.mouse.move(520-Math.PI/.0022,240,{steps:3});
      await page.mouse.up();
      await page.evaluate(()=>document.exitPointerLock());
      await frame();
    }
    async function stairs() {
      await move('a',()=>__stats.shops.local[0]<-3.1);
      await move('w',()=>__stats.shops.local[1]<-8.1);
      assert.equal((await stats()).level,2);
      await move('d',()=>__stats.shops.local[0]>-.13);
      await move('s',()=>__stats.shops.local[1]>-3.6);
      await shot('upstairs');
      await move('s',()=>__stats.shops.local[1]>.56);
      await turn();
      await shot('balcony');
      await turn();
      await move('w',()=>__stats.shops.local[1]<-8.1);
      await move('a',()=>__stats.shops.local[0]<-3.1);
      await move('s',()=>__stats.shops.local[1]>-1.12);
      assert.equal((await stats()).level,1);
      await move('d',()=>__stats.shops.local[0]>-.15);
    }
    await page.goto(new URL('?verify=1&mode=day&radius=192',BENCH_URL).href);
    await page.waitForFunction(()=>window.__ready && !__stats.tiles.pending);
    assert.equal((await stats()).sites.length,6);
    for (const slug of SHOP ? [SHOP]:shops) {
      try {
        await key('j');
        await page.click('[data-shop="'+slug+'"]');
        await frame();
        assert.equal((await stats()).level,0);
        if(slug==='cafe') await shot('entrance');
        await move('w',()=>__stats.shops.local[1]<-.78);
        const entry=await stats();
        assert(entry.door>.9 && entry.shop===slug && entry.level===1);
        if(slug==='inn') await stairs();
        await move('w',()=>__stats.shops.local[1]<-2.47);
        assert.equal((await stats()).seat,true);
        await shot(slug);
        if(slug==='cafe') {
          await key('3');
          await shot('night');
          await key('r');
          await page.waitForFunction(()=>!__stats.shops.lit);
          await shot('dark');
          await key('r');
          await key('f');
          await key('e');
          await page.waitForFunction(()=>__stats.player.seated);
          await shot('seated');
          await key('f'); await key('e'); await key('1');
          await page.waitForFunction(()=>!__stats.player.seated);
        }
        await move('s',()=>!__stats.shops.shop);
        assert.equal((await stats()).level,0);
        console.log('OK',slug,'进出');
      } catch(e) {
        const state=await stats();
        failures.push([slug,e.message,state.shop,state.local,state.level]);
        console.log('FAIL',failures.at(-1));
        await page.screenshot({path:out+'/'+slug+'-failed.png'});
      }
    }
    fs.writeFileSync(out+'/shops.json',JSON.stringify(results,null,2));
    assert.deepEqual(failures,[]);
  } finally { await browser.close(); }
}
test().catch(e=>{console.error(e);process.exitCode=1});
