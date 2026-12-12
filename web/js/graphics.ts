import * as THREE from 'three';
import type { EffectComposer } from 'postprocessing';

export function makeGraphics(scene: THREE.Scene, camera: THREE.PerspectiveCamera, params: URLSearchParams) {
  const verify = params.has('verify');
  const mobile = matchMedia('(pointer: coarse)').matches;
  const renderer = new THREE.WebGLRenderer({
    powerPreference: 'high-performance', antialias: false, preserveDrawingBuffer: verify,
  });
  renderer.info.autoReset = false;
  const gl = renderer.getContext();
  const tiers = ['fast', 'balanced', 'high'];
  const labels = ['极速', '均衡', '精细'];
  let tier = tiers.indexOf(params.get('gfx') || '');
  if (tier < 0) tier = mobile ? 0 : 1;
  let post: EffectComposer | undefined;
  let revision = 0, last = 0, elapsed = 0, frames = 0, smooth = 0;
  const stats = {tier: '', dpr: 1, fps: 0, ms: 0, calls: 0, triangles: 0, post: false, loading: false};
  const panel = document.createElement('div');
  panel.id = 'perf';
  const label = document.getElementById('quality');
  document.body.appendChild(panel);
  let device = '';
  function showPanel(open: boolean) {
    panel.hidden = !open;
    if (open && !device) {
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      device = gl.getParameter(ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER);
    }
  }
  showPanel(params.has('stats'));
  const limit = () => Math.min(devicePixelRatio, mobile ? [0.85,1,1.2][tier] : [1,1.5,2][tier]);
  function resize(dpr = stats.dpr) {
    stats.dpr = verify ? 1 : Math.min(dpr, limit());
    renderer.setDrawingBufferSize(innerWidth, innerHeight, stats.dpr);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    post?.setSize(innerWidth, innerHeight);
  }
  function fallback(err: unknown) {
    console.warn('精细后处理不可用，恢复均衡渲染', err);
    renderer.setRenderTarget(null);
    setTier(1);
    label.textContent += '（精细不可用）';
  }
  async function setTier(next: number) {
    const id = ++revision;
    tier = next;
    stats.tier = tiers[tier];
    stats.post = false;
    renderer.toneMapping=THREE.ACESFilmicToneMapping;
    post?.dispose();
    post = undefined;
    stats.loading = tier === 2;
    label.textContent = labels[tier] + (stats.loading ? ' · 加载中' : '');
    resize(limit());
    if (!stats.loading) return;
    try {
      const {makePost} = await import('./post.ts');
      if (id !== revision) return;
      post = makePost(renderer, scene, camera);
      renderer.toneMapping=THREE.NoToneMapping;
      stats.post = true;
      stats.loading = false;
      label.textContent = labels[tier];
    } catch (err) {
      if (id === revision) fallback(err);
    }
  }
  void setTier(tier);
  const cycle = () => { void setTier((tier + 1) % tiers.length); };
  const togglePanel = () => showPanel(panel.hidden);
  const pause = () => { last = elapsed = frames = smooth = 0; };
  document.addEventListener('visibilitychange', pause);
  function draw() {
    const now = performance.now();
    if (last) { elapsed += now - last; frames++; }
    last = now;
    if (elapsed >= 750) {
      stats.ms = Math.round(10 * elapsed / frames) / 10;
      stats.fps = Math.round(1000 * frames / elapsed);
      elapsed = frames = 0;
      if (!panel.hidden) panel.textContent = device + '\n' + stats.fps + ' FPS · ' + stats.ms + ' ms · DPR ' +
        stats.dpr.toFixed(2) + '\n' + stats.calls + ' 次绘制 · ' + stats.triangles.toLocaleString() + ' 三角形';
      // 降档快、回升慢。截图和性能回归固定同一分辨率。
      if (!verify) {
        const target = mobile ? 33 : 16.7;
        smooth = stats.ms < target * 1.05 ? smooth + 1 : 0;
        if (stats.ms > target * 1.4 && stats.dpr > 0.75) resize(Math.max(0.75, stats.dpr - 0.125));
        if (smooth >= 4 && stats.dpr < limit()) { resize(stats.dpr + 0.125); smooth = 0; }
      }
    }
    renderer.info.reset();
    if (post) {
      try { post.render(); } catch (err) { fallback(err); renderer.render(scene, camera); }
    } else renderer.render(scene, camera);
    stats.calls = renderer.info.render.calls;
    stats.triangles = renderer.info.render.triangles;
  }
  return {renderer, draw, resize, stats, cycle, togglePanel, pause};
}
