// 无头 Chromium 截图: 用 canvas.toDataURL 读像素, 不影响前台显示器
// 用法: node tools/shot.mjs <name> [query] [waitMs]
import { chromium } from 'playwright';
import { mkdirSync, writeFileSync, statSync } from 'fs';

const name = process.argv[2] || 'shot';
const query = process.argv[3] || '';
const waitMs = Number(process.argv[4] || 5000);
mkdirSync('captures', { recursive: true });

const browser = await chromium.launch({
  headless: true,
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader',
         '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-dev-shm-usage'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 }, deviceScaleFactor: 1 });
const errors = [];
page.on('console', m => { if (m.type() === 'error') errors.push('CONSOLE: ' + m.text().slice(0, 250)); });
page.on('pageerror', e => errors.push('PAGEERROR: ' + e.message.slice(0, 250)));
try {
  await page.goto('http://127.0.0.1:38411/' + query, { waitUntil: 'domcontentloaded', timeout: 20000 });
  await page.waitForFunction(() => window.__ready === true, null, { timeout: 90000 });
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
