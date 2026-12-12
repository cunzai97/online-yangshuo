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
            const gl = renderer.getContext();
            gl.readPixels(0,0,1,1,gl.RGBA,gl.UNSIGNED_BYTE,pixel);
          };
        });
      });
      page.on('pageerror', e=>errors.push(e.message));
      page.on('console', m=>{if(m.type()==='error') errors.push(m.text())});
      page.on('websocket', s=>sockets.push(s.url()));
      page.on('request', req=>{if (/^https?:/.test(req.url()) && new URL(req.url()).origin!==origin) errors.push(req.url())});
      await page.goto(origin+'/?verify=1&radius=192&'+query);
      await page.waitForFunction(()=>window.__ready || document.querySelector('#lock').textContent.includes('加载失败'));
      assert(await page.evaluate(()=>!!window.__ready), errors.join('\n'));
      return page;
    }
    const a = await open('mode=day');
    assert.equal(sockets.length,0);
    await a.keyboard.press('l');
    await a.waitForFunction(()=>window.__stats.online.connected);
    const b = await open('room=西街');
    await b.waitForFunction(()=>window.__stats.online.peers===1 && window.__stats.online.connected);
    await a.keyboard.down('w');
    await b.waitForFunction(()=>window.__stats.online.visible===1);
    await a.keyboard.up('w');
    await a.keyboard.press('3');
    await b.waitForFunction(()=>document.querySelector('#modeName').textContent==='夜');
    await b.keyboard.press('l');
    await a.waitForFunction(()=>window.__stats.online.peers===0);
    assert.equal(sockets.length,2);
    assert.deepEqual(errors,[]);
    console.log('OK 单人零连接、双人移动可见、同步夜景、离开清理',await a.evaluate(()=>window.__stats.online));
  } finally {
    await browser?.close();
    child.kill();
  }
}
test().catch(err=>{console.error(err);process.exitCode=1});
