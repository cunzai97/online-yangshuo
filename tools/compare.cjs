// 只读两次采样结果，生成可离线打开的单文件报告，无需再启动浏览器。
const fs = require('node:fs');
const assert = require('node:assert/strict');
const names = { shopday: '西街店面 · 白天', shopnight: '西街店面 · 夜间',
  street: '西街 · 黄昏', third: '西街 · 第三人称', aerial: '县城 · 白天俯瞰', night: '西街 · 夜景', route: '西街牌坊 · 两次往返' };
const labels = { first_ms: '导航至首帧', mean_ms: '平均帧间隔', p50_ms: 'P50', p95_ms: 'P95',
  triangles: '三角形', calls: '绘制次数', models: '起点 GLB 资源', buffers: '起点缓冲区',
  textures: '起点纹理', resident: '起点合计', peak: '全程分配峰值' };
const number = v => v.toLocaleString('en-US', { maximumFractionDigits: 1 });
const escape = s => s.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function routeTable(a, b) {
  const size = c => number((c.bufferBytes + c.textureBytes) / 1048576);
  const duration = c => c.transition_ms ? (c.transition_ms / 1000).toFixed(2) : '—';
  const rows = ['牌坊', '远郊 ①', '返回 ①', '远郊 ②', '返回 ②'].map((label, i) => {
    const c = b.checkpoints[i];
    return `<tr><th>${label}</th><td>${size(a.checkpoints[i])}</td><td>${size(c)}</td>
      <td>${duration(a.checkpoints[i])} → ${duration(c)}</td>
      <td>${c.tiles?.active ?? '—'}</td><td>${c.stream.active ?? '—'}</td><td>${c.stream.released ?? '—'}</td>
      <td>${c.stream.reused ?? '—'}</td></tr>`;
  });
  return `<h3>跨区驻留变化 · MiB</h3><table><thead><tr><th>位置</th><th>基线</th><th>本次</th>
    <th>切换耗时 · 秒</th><th>分块</th><th>地标</th><th>累计卸载</th><th>缓存命中</th></tr></thead><tbody>${rows.join('')}</tbody></table>
    <p>固定机位采样结束后连续往返两次。切换耗时按基线 → 本次显示，从设置位置到请求结束后再出一帧，至少两帧，含渲染。最后三列是本次地标计数，截图取自出发点。</p>`;
}

function compare(before, after, cases) {
  assert(before && after, '用法: node tools/compare.cjs 基线目录 本次目录');
  const sections = cases.map(name => {
    assert(Object.hasOwn(names, name), '未知机位');
    const [a, b] = [before, after].map(dir => JSON.parse(fs.readFileSync(dir + '/' + name + '.json')));
    assert.deepEqual(a.env, b.env, name + ' 的浏览器、设备、机位或采样设置不同');
    const { browser, gpu, frames, viewport, sync } = b.env;
    const rows = Object.entries(labels).map(([key, label]) => {
      const old = a.metrics[key], now = b.metrics[key];
      if (old == null || now == null) return '';
      const delta = old ? (now / old - 1) * 100 : 0;
      const unit = key.endsWith('_ms') ? ' ms' : ['triangles', 'calls'].includes(key) ? '' : ' MiB';
      return `<tr><th>${label}</th><td>${number(old)}${unit}</td><td>${number(now)}${unit}</td>
        <td class="${delta > 0 ? 'up' : delta < 0 ? 'down' : ''}">${old ? (delta > 0 ? '+' : '') + delta.toFixed(1) + '%' : '—'}</td></tr>`;
    }).join('');
    const shots = [before, after].map((dir, i) => {
      const src = fs.readFileSync(dir + '/' + name + '.png', 'base64');
      return `<img alt="${i ? '本次' : '基线'}" src="data:image/png;base64,${src}">`;
    }).join('');
    return `<section><h2>${names[name]}</h2>
      <p>${viewport.width} × ${viewport.height} · ${frames} 帧 · ${sync ? '逐帧同步读回 1 像素' : '浏览器动画回调间隔'}</p>
      <table><thead><tr><th>指标</th><th>基线</th><th>本次</th><th>变化</th></tr></thead><tbody>${rows}</tbody></table>
      ${name === 'route' ? routeTable(a, b) : ''}
      <label><input type="checkbox"> 显示基线画面<span>${shots}</span></label>
      <small>Chromium ${escape(browser)} · ${escape(gpu)}</small></section>`;
  });
  const path = after + '/report.html';
  fs.writeFileSync(path, `<!doctype html><html lang="zh"><meta charset="utf-8">
    <meta name="viewport" content="width=device-width,initial-scale=1"><title>阳朔漫游 · 性能对比</title>
    <style>
    body{max-width:920px;margin:auto;padding:3vw;color:#162d38;background:#f4f6f5;font:16px/1.6 system-ui}
    section{background:white;padding:3%;border-radius:16px;margin:22px 0}h1,h2{margin:0}
    p,small{color:#516671}table{width:100%;text-align:right;font-variant-numeric:tabular-nums;border-collapse:collapse}
    td,th{padding:7px 1%;border-bottom:1px solid #dee8e9}th:first-child{text-align:left}
    .down{color:#007758}.up{color:#ac4319}label{display:block;margin:18px 0 6px;cursor:pointer}
    img{display:block;width:100%;margin-top:8px;border-radius:8px}
    input:not(:checked)~span img:first-child,input:checked~span img:last-child{display:none}
    @media(max-width:560px){body{font-size:12px}}
    </style><h1>阳朔漫游 · 性能对比</h1>
    <p>基线 ${escape(before)} → 本次 ${escape(after)}。三角形和绘制次数取每帧中位数。点击画面切换前后，行人位置可能变化。</p>
    <p>首帧允许分块和地标仍在加载，稳定帧等二者就绪后采集。GLB 按资源体大小统计。显存按 WebGL 缓冲区和二维纹理分配估算，含 mip 层，不含默认帧缓冲和驱动开销。</p>
    ${sections.join('')}</html>`);
  console.log(path);
}

module.exports = compare;
if (require.main === module) compare(process.argv[2], process.argv[3],
  process.env.CASE ? [process.env.CASE] : Object.keys(names).filter(name =>
    fs.existsSync(process.argv[2] + '/' + name + '.json') || fs.existsSync(process.argv[3] + '/' + name + '.json')));
