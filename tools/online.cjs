// 两个独立浏览器上下文在临时数据库上跑真实联机。不会触碰正在运行的房间。
const {chromium} = require('playwright');
const {spawn} = require('node:child_process');
const {once} = require('node:events');
const assert = require('node:assert/strict');

async function test() {
  const child = spawn(process.execPath, ['server/index.mjs'], {
    env:{...process.env, HOST:'127.0.0.1', PORT:'0', ROOM_DB:':memory:'}, stdio:['ignore','pipe','inherit']
  });
  let browser;
  try {
    const [line] = await Promise.race([once(child.stdout,'data'), once(child,'exit').then(()=>{throw Error('服务未启动')})]);
    const origin = 'http://127.0.0.1:' + line.toString().trim().split(' ').at(-1);
    browser = await chromium.launch({executablePath:process.env.CHROMIUM,
      args:process.env.SHOT_GL === 'swift'?['--use-angle=swiftshader','--enable-unsafe-swiftshader']:[]});
    const errors = [], sockets = [];
    async function open(query) {
      const page = await browser.newPage({viewport:{width:480,height:270}});
      page.setDefaultTimeout(90000);
      // 两个 SwiftShader 页面共用软件设备，逐帧读一个像素，避免堆积几十帧命令。
      if (process.env.SHOT_GL === 'swift') await page.addInitScript(() => {
        const pixel = new Uint8Array(4);
        window.__THREE_DEVTOOLS__ = new EventTarget();
        window.__THREE_DEVTOOLS__.addEventListener('observe', ({detail}) => {
          if (detail.isScene) detail.onAfterRender = renderer => {
            if (renderer.getRenderTarget()) return;
            const gl = renderer.getContext();
            gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          };
        });
      });
      page.on('pageerror', e=>errors.push(e.message));
      page.on('console', m=>{if(m.type()==='error') errors.push(m.text())});
      page.on('websocket', s=>sockets.push(s.url()));
      page.on('request', req=>{if (/^https?:/.test(req.url()) && new URL(req.url()).origin!==origin) errors.push(req.url())});
      await page.goto(origin+'/?verify=1&spawn=west&radius=192&'+query);
      await page.waitForFunction(()=>window.__ready || document.querySelector('#lock')?.textContent.includes('加载失败'));
      assert(await page.evaluate(()=>!!window.__ready), errors.join('\n'));
      return page;
    }
    const a = await open('mode=day');
    async function customize(name,outfit) {
      await a.keyboard.press('i');
      const field = a.locator('#nickname');
      await field.fill(name);
      // 输入快捷键字母时，不应触发同游、骑车或关闭人物面板。
      await field.press('End');
      await field.pressSequentially('lbi');
      assert.equal(await field.inputValue(),name+'lbi');
      await a.locator(`button[data-outfit="${outfit}"]`).click();
      await a.locator('#saveProfile').click();
      await a.locator('#profile').waitFor({state:'hidden'});
    }
    await customize('漓江',1);
    assert.equal(sockets.length,0);
    await a.keyboard.press('l');
    await a.waitForFunction(()=>window.__stats.online.connected);
    const b = await open('room=西街');
    await b.waitForFunction(()=>window.__stats.online.peers===1 && window.__stats.online.connected);
    async function approach(page) {
      assert.equal(await page.evaluate(()=>window.__stats.vehicles.nearest),null);
      await page.keyboard.down('w');
      await page.waitForFunction(()=>window.__stats.vehicles.nearest===0);
      await page.keyboard.up('w');
    }
    const bike = page => page.evaluate(()=>window.__stats.vehicles.nearby.find(v=>v.id===0));
    await approach(a);
    await b.waitForFunction(()=>window.__stats.online.visible===1);
    const expectPeer = (name,outfit,ride) => b.waitForFunction(expected =>
      window.__stats.online.nearby.some(p =>
        p.name === expected.name && p.outfit === expected.outfit && p.ride === expected.ride
      ), {name,outfit,ride});
    await expectPeer('漓江lbi',1,'walk');
    await customize('西街',3);
    await expectPeer('西街lbi',3,'walk');
    await a.keyboard.press('3');
    await b.waitForFunction(()=>document.querySelector('[data-key=Digit3]').getAttribute('aria-pressed')==='true');
    await approach(b);
    const start = await bike(a);
    assert.equal(start.kind,'bike');
    assert.equal(start.rider,null);
    // 同一辆车同时上车，只能有一个骑手。下车后另一人可以接手。
    await Promise.all([a,b].map(p=>p.keyboard.press('b')));
    await Promise.all([a,b].map(p=>p.waitForFunction(()=>
      window.__stats.vehicles.nearby.some(v=>v.id===0 && v.rider))));
    const seats = await Promise.all([a,b].map(p=>p.evaluate(()=>window.__stats.vehicles.mounted)));
    assert.equal(seats.filter(id=>id===0).length,1);
    assert.equal(seats.filter(id=>id===null).length,1);
    const [first,second] = seats[0]===0 ? [a,b] : [b,a];
    const rider = (await bike(first)).rider;
    assert.equal((await bike(second)).rider,rider);
    await second.waitForFunction(()=>window.__stats.online.nearby.some(p=>p.ride==='bike'));
    await first.keyboard.press('b');
    await second.waitForFunction(()=>window.__stats.vehicles.nearest===0);
    await second.keyboard.press('b');
    await second.waitForFunction(()=>window.__stats.vehicles.mounted===0);
    await first.waitForFunction(previous=>window.__stats.vehicles.nearby.some(v=>
      v.id===0 && v.rider && v.rider!==previous),rider);
    await second.keyboard.down('w');
    await first.waitForFunction(({x,z})=>window.__stats.vehicles.nearby.some(v=>
      v.id===0 && Math.hypot(v.x-x,v.z-z)>=2),start);
    await second.keyboard.up('w');
    // 直接关页，不经过下车或 L 离开逻辑，验证服务器会释放座位。
    await second.close();
    await first.waitForFunction(()=>window.__stats.online.peers===0 &&
      window.__stats.vehicles.nearby.some(v=>v.id===0 && v.rider===null));
    const parked = await bike(first);
    assert(Math.hypot(parked.x-start.x,parked.z-start.z)>=2,'断线后车辆应留在骑行终点');
    // 仍在房间里的人看见的停放点，后来加入的人也应该收到。
    const late = await open('room=西街');
    await late.waitForFunction(()=>window.__stats.online.connected && window.__stats.online.peers===1);
    const copy = await bike(late);
    assert.equal(copy.rider,null);
    assert.equal(copy.x,parked.x);
    assert.equal(copy.z,parked.z);
    // 进同一间茶坊，独立验证灯光、同座互斥与离开后恢复单机状态。
    await Promise.all([first,late].map(async p=>{
      await p.keyboard.press('j');
      await p.locator('[data-shop="tea"]').click();
      await p.keyboard.down('Shift');
      await p.keyboard.down('w');
      await p.waitForFunction(()=>__stats.shops.shop==='tea' && __stats.shops.seat);
      await p.keyboard.up('w');
      await p.keyboard.up('Shift');
    }));
    await first.keyboard.press('r');
    await late.waitForFunction(()=>!__stats.shops.lit && __stats.online.roomLights[4]);
    await first.keyboard.press('e');
    await late.waitForFunction(()=>__stats.online.nearby.some(p=>p.seated));
    await late.keyboard.press('e');
    await late.waitForFunction(()=>document.querySelector('#toast').textContent.includes('座位已经有人') && !__stats.player.seated);
    await first.keyboard.press('e');
    await late.waitForFunction(()=>!__stats.online.nearby.some(p=>p.seated));
    await late.keyboard.press('e');
    await first.waitForFunction(()=>__stats.online.nearby.some(p=>p.seated));
    await late.keyboard.press('l');
    await late.waitForFunction(()=>!__stats.online.connected && __stats.shops.lit);
    await first.waitForFunction(()=>window.__stats.online.peers===0);
    assert.equal(sockets.length,3);
    assert.deepEqual(errors,[]);
    console.log('OK 单人零连接、输入隔离、姓名牌、换装、同步夜景、同车互斥、下车交接、断线原地停车、后来者同一车位、店内灯光与座位交接',parked);
  } finally {
    await browser?.close();
    child.kill();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1});
