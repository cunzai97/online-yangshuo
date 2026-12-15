// 用同一落点比较第三、第一人称，镜头必须在落地后的连续帧中保持有效。
const {chromium} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {CHROMIUM,SHOT_GL,BENCH_URL='http://127.0.0.1:38411/'} = process.env;
const out = process.argv[2] || 'captures/landing';

async function test() {
  fs.mkdirSync(out,{recursive:true});
  const browser = await chromium.launch({executablePath:CHROMIUM,
    args:SHOT_GL==='swift'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
  try {
    const page = await browser.newPage({viewport:{width:640,height:360}});
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    page.on('console',m=>{if(m.type()==='error') errors.push(m.text());});
    page.setDefaultTimeout(90000);
    const v = ()=>page.keyboard.press('v');
    async function open(cam='') {
      await page.goto(new URL('?view=third&mode=day&verify=1&radius=192'+(cam?'&cam='+cam:'&spawn=west'),BENCH_URL).href);
      await page.waitForFunction(()=>window.__ready || document.querySelector('#lock')?.textContent.includes('加载失败'));
      assert(await page.evaluate(()=>!!window.__ready),errors.join('\n'));
      return page.evaluate(()=>__stats.spawn);
    }
    async function land([x,z],third=true) {
      await v();
      const frames=await page.evaluate(async()=>{
        const result=[];
        for(let i=0;i<5;i++) {
          await new Promise(requestAnimationFrame);
          const {player,pose}=__stats;
          result.push({...player,position:pose.slice(0,2),mode:document.getElementById('flight').textContent});
        }
        return result;
      });
      for(const f of frames) {
        assert.equal(f.mode,'飞行');
        assert.deepEqual(f.position,[x,z]);
        assert.equal(f.third,third);
        assert.equal(f.visible,third,JSON.stringify(f));
        if(third) assert(f.distance>=1.05);
      }
      return frames.at(-1);
    }
    const start=await open();
    await v();
    await page.waitForFunction(()=>!__stats.player.visible);
    const normal=await land(start);
    assert(Math.abs(normal.facing-start[2])<.001,'开阔处必须保留原朝向');
    // 岩下咖啡右侧窗外，角色有落脚点，但原朝向会让跟随镜头进墙。
    const wall=await open('4112.02,-3173.51,130,2.3474,-0.15');
    const near=await land(wall);
    assert(Math.abs(near.facing-wall[2])>.01,'应避开身后的墙');
    await page.screenshot({path:out+'/wall.png'});
    await v();
    await land(wall);
    await page.keyboard.press('f');
    await v();
    await land(wall,false);
    await open('4113.83,-3178.37,130,0,-.15');
    await v();
    await page.waitForFunction(()=>document.getElementById('toast').textContent.includes('建筑'));
    assert.equal(await page.textContent('#flight'),'落地');
    assert.deepEqual(errors,[]);
    console.log('OK 开阔地、贴墙连续起落、第一人称、建筑上方拒绝落地',near);
  } finally {await browser.close();}
}
test().catch(e=>{console.error(e); process.exitCode=1;});
