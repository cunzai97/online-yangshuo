// node tools/bench.cjs captures/after [captures/before]
const { chromium } = require('playwright');
const fs = require('node:fs');
const assert = require('node:assert/strict');
const { BENCH_URL = 'http://127.0.0.1:38411/', CHROMIUM, SHOT_GL, CASE, FRAMES = '24' } = process.env;
const [out, baseline] = process.argv.slice(2);
const views = {
  shopday: '?mode=day&cam=4110.2,-3167.8,2.2,0.46,0.09',
  shopnight: '?mode=night&cam=4110.2,-3167.8,2.2,0.46,0.09',
  street: '?mode=dusk',
  third: '?mode=day&view=third',
  aerial: '?mode=day&cam=4150,-2480,420,0,-0.58',
  night: '?mode=night&cam=4110,-3168,3,0.777,-0.05',
  route: '?mode=dusk&cam=3870,-2916,22,0,-0.28',
};
const frames = Number(FRAMES);
const sync = SHOT_GL === 'swift';
const viewport = { width: 1280, height: 720 };

async function measure(browser, name) {
  const page = await browser.newPage({ viewport });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  page.on('response', r => { if (!r.ok() && r.status() !== 304) errors.push(r.status() + ' ' + r.url()); });
  // 直接读 Three.js 计数器，旧版页面也能测。采样区间内不跨进程取数或截图。
  await page.addInitScript(require('./gl-meter.cjs'));
  await page.addInitScript(sync => {
    window.__THREE_DEVTOOLS__ = new EventTarget();
    window.__THREE_DEVTOOLS__.addEventListener('observe', ({ detail }) => {
      if (detail.isWebGLRenderer) window.renderer = detail;
      if (detail.isScene) detail.onAfterRender = (renderer, scene, camera) => {
        if (window.firstFrame || renderer.getRenderTarget()) return;
        window.camera = camera;
        const gl = renderer.getContext();
        if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
        window.firstFrame = performance.now();
      };
    });
  }, sync);
  try {
    const url = new URL(views[name], BENCH_URL);
    if (!url.searchParams.has('cam')) url.searchParams.set('spawn', 'west');
    url.searchParams.set('verify', '1');
    await page.goto(url.href);
    await page.waitForFunction(() => window.__ready || document.querySelector('#lock').textContent.includes('加载失败'),
      null, { timeout: 90000 });
    const result = await page.evaluate(async ({ frames, sync, route }) => {
      if (!window.__ready) throw Error(document.querySelector('#lock').textContent);
      const { info, domElement } = window.renderer;
      const gl = window.renderer.getContext();
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const gpu = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
      // 软件渲染有很长的命令队列。读回一个像素等当前帧完成，不能把排队速度当成出帧速度。
      const pixel = new Uint8Array(4);
      const next = () => new Promise(resolve => requestAnimationFrame(() => {
        if (sync) gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, pixel);
        resolve(performance.now());
      }));
      const settle = async () => {
        const start = performance.now();
        do {
          await next();
          if (performance.now() - start > 60000) throw Error('等待资源超时');
        } while (window.__stats.stream?.pending || window.__stats.tiles?.pending);
        return (await next()) - start;
      };
      await settle();
      let prev = await next(), frame = info.render.frame;
      const samples = [];
      for (let i = 0; i < frames; i++) {
        const now = await next();
        const r = info.render;
        if (gl.isContextLost() || r.frame <= frame || !r.triangles) throw Error('渲染中断');
        samples.push({ ms: now - prev, triangles: r.triangles, calls: r.calls });
        prev = now;
        frame = r.frame;
      }
      const snapshot = () => ({
        ...window.glMeter(), ...info.memory, triangles: info.render.triangles,
        position: window.camera.position.toArray(), stream: { ...window.__stats.stream },
        tiles: { ...window.__stats.tiles },
        modelBytes: performance.getEntriesByType('resource')
          .filter(e => e.name.endsWith('.glb')).reduce((sum, e) => sum + e.encodedBodySize, 0),
      });
      const checkpoints = [snapshot()];
      const png = domElement.toDataURL();
      const stats = structuredClone(window.__stats);
      if (route) {
        // 飞行模式保留位置，下一帧由原 tick 更新地面高度、视锥和资源。
        const home = window.camera.position.clone();
        for (let i = 0; i < 2; i++) {
          for (const away of [true, false]) {
            if (away) window.camera.position.set(9400, 620, -7000);
            else window.camera.position.copy(home);
            const transition_ms = await settle();
            checkpoints.push({ ...snapshot(), transition_ms });
          }
        }
      }
      if (gl.isContextLost() || gl.getError()) throw Error('WebGL 错误');
      return { gpu, samples, stats, png, first_ms: window.firstFrame, checkpoints };
    }, { frames, sync, route: name === 'route' });
    assert.deepEqual(errors, []);
    const { png, samples, gpu, stats, first_ms, checkpoints } = result;
    const start = checkpoints[0];
    for (const c of checkpoints) {
      assert(!c.unsupported && c.bufferBytes > 0 && c.textureBytes > 0 && c.triangles > 0,
        'WebGL 分配统计不完整或场景为空 ' + JSON.stringify(c));
      assert(!c.stream.errors, '地标加载失败');
      if (stats.tiles) {
        assert(!c.tiles.errors && !c.tiles.pending && c.tiles.active > 0, '分块未就绪 ' + JSON.stringify(c.tiles));
        if (c.tiles.radius === 480) assert(c.tiles.active <= 36, '默认半径加载过多块');
      }
    }
    if (name === 'route') {
      const [, far, back, far2, back2] = checkpoints;
      assert(far.position[0] === 9400 && back.position[0] === 3870 && back.modelBytes > 0);
      if (stats.tiles) {
        assert(far.tiles.released >= start.tiles.active && back2.tiles.loaded > back.tiles.loaded, '分块未按位置换入换出');
        assert.equal(back2.tiles.active, start.tiles.active);
      }
      if (stats.stream) {
        assert(start.stream.active && !far.stream.active && back.stream.active && !far2.stream.active && back2.stream.active);
        assert(far.freedBytes > start.freedBytes && back2.stream.loaded + back2.stream.reused >= 3 && back2.stream.released >= 2);
        assert.equal(back2.stream.reused, 2, '牌坊回程未命中 CPU 缓存');
        assert.equal(back2.modelBytes, start.modelBytes, '回程重复请求牌坊');
        for (const [a, b] of [[start, back], [back, back2], [far, far2]]) {
          assert.equal(b.triangles, a.triangles, '返回同一位置后绘制量未恢复');
          assert(b.bufferBytes + b.textureBytes <= a.bufferBytes + a.textureBytes + 65536, '回程资源持续增长');
        }
      }
      console.table(checkpoints.map(c => ({ ...c.stream, bufferBytes: c.bufferBytes, textureBytes: c.textureBytes,
        transition_ms: c.transition_ms })));
    }
    assert(png.startsWith('data:image/png;base64,'), '画布读取失败');
    fs.writeFileSync(out + '/' + name + '.png', Buffer.from(png.split(',')[1], 'base64'));
    const quantile = (key, p) => samples.map(s => s[key]).sort((a,b) => a-b)[Math.ceil(p * frames) - 1];
    const mib = bytes => bytes / 1048576;
    const metrics = { first_ms, mean_ms: samples.reduce((sum, s) => sum + s.ms, 0) / frames,
      p50_ms: quantile('ms', .5), p95_ms: quantile('ms', .95),
      triangles: quantile('triangles', .5), calls: quantile('calls', .5),
      models: mib(start.modelBytes), buffers: mib(start.bufferBytes), textures: mib(start.textureBytes),
      resident: mib(start.bufferBytes + start.textureBytes), peak: mib(checkpoints.at(-1).peakBytes) };
    const env = { browser: browser.version(), gpu, viewport, frames, sync, view: views[name] };
    const file = '/' + name + '.json';
    fs.writeFileSync(out + file, JSON.stringify({ env, metrics, samples, stats, checkpoints }, null, 2));
    const base = baseline && JSON.parse(fs.readFileSync(baseline + file));
    if (base) assert.deepEqual(env, base.env, '浏览器、渲染设备、机位或采样设置不同');
    console.log(name, gpu);
    for (const [k, v] of Object.entries(metrics)) {
      const old = base?.metrics[k];
      console.log(k.padEnd(12), old ? old.toFixed(1) + ' → ' : '', v.toFixed(1),
        old ? '(' + ((v / old - 1) * 100).toFixed(1) + '%)' : '');
    }
  } catch (e) {
    console.error(name, errors);
    throw e;
  } finally {
    await page.close();
  }
}

(async () => {
  assert(out && (!CASE || Object.hasOwn(views, CASE)) && Number.isInteger(frames) && frames > 0,
    '用法: [CASE=shopday|shopnight|street|third|aerial|night|route] [FRAMES=24] node tools/bench.cjs 输出目录 [基线目录]');
  fs.mkdirSync(out, { recursive: true });
  if (baseline) assert.notEqual(fs.realpathSync(out), fs.realpathSync(baseline), '不能覆盖基线');
  const args = SHOT_GL === 'swift' ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] : [];
  const browser = await chromium.launch({ executablePath: CHROMIUM, args });
  // 旧版六场景基线不含人物，第三人称单独按需运行。
  const cases = CASE ? [CASE] : Object.keys(views).filter(name => name !== 'third');
  try {
    for (const name of cases) await measure(browser, name);
  } finally {
    await browser.close();
  }
  if (baseline) require('./compare.cjs')(baseline, out, cases);
})().catch(e => { console.error(e); process.exitCode = 1; });
