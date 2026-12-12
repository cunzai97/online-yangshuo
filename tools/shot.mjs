// 无头 Chromium 截图: 用 canvas.toDataURL 读像素, 不影响前台显示器
// 用法: node tools/shot.mjs <name> [query] [waitMs]
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, statSync } from 'fs';
const { chromium } = createRequire(import.meta.url)('playwright');

const name = process.argv[2] || 'shot';
const query = process.argv[3] || '';
const waitMs = Number(process.argv[4] || 5000);
mkdirSync('captures', { recursive: true });

// 默认走硬件 GL(本机 AMD RX 7900 XT / V100); SHOT_GL=swift 可切回软件渲染做对照
const glArgs = process.env.SHOT_GL === 'swift'
  ? ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader']
  : ['--use-gl=angle', '--use-angle=gl', '--ignore-gpu-blocklist', '--enable-gpu-rasterization'];
const browser = await chromium.launch({
  executablePath: process.env.CHROMIUM,
  headless: true,
  args: ['--no-sandbox', ...glArgs, '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 250)); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 250)));
try {
  const url = new URL(query, process.env.BENCH_URL || 'http://127.0.0.1:38411/');
  url.searchParams.set('verify', '1');
  await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() => window.__ready && !window.__stats.stream?.pending && !window.__stats.tiles?.pending &&
    !window.__stats.graphics?.loading, null, { timeout: 90000 });
  await page.waitForTimeout(waitMs);
  const sel = process.argv[5] || 'canvas';
  const data = await page.evaluate((s) => {
    const cv = document.querySelector(s);
    return cv ? cv.toDataURL('image/png') : 'NO_CANVAS';
  }, sel);
  if (!data.startsWith('data:image/png;base64,')) throw new Error('bad canvas data: ' + data.slice(0, 80));
  const path = `captures/${name}.png`;
  writeFileSync(path, Buffer.from(data.split(',')[1], 'base64'));
  console.log('SHOT ' + path + ' ' + statSync(path).size + ' bytes');
  console.log('STATS ' + JSON.stringify(await page.evaluate(() => window.__stats || null)));
  console.log(errors.length ? errors.slice(0, 10).join('\n') : 'NO_ERRORS');
} catch (e) {
  console.error('FAIL: ' + e.message);
  process.exitCode = 1;
} finally {
  await browser.close();
}
