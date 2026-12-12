import * as THREE from 'three';
import { makePlayer } from './player.ts';
import { outfits } from './outfits.ts';

const storageKey = 'yangshuo.profile';
const validName = (s:string) => /^[\p{L}\p{N} _·-]{1,12}$/u.test(s);
type Profile = {name:string, outfit:number};

export function readProfile(): Profile {
  try {
    const p = JSON.parse(localStorage.getItem(storageKey) || 'null');
    if (typeof p?.name === 'string' && validName(p.name.trim()) && Number.isInteger(p.outfit) && outfits[p.outfit])
      return {name:p.name.trim(),outfit:p.outfit};
  } catch { /* 浏览器可限制站点存储，仍允许临时游玩。 */ }
  return {name:'游客' + Math.floor(1000 + Math.random()*9000),outfit:0};
}

// 复用街景的 WebGL 上下文，只在切换装扮或拖动时渲染，关窗释放预览资源。
function makePreview(renderer:THREE.WebGLRenderer, holder:HTMLElement, outfit:number) {
  const scene = new THREE.Scene();
  const camera = new THREE.OrthographicCamera(-1.13,1.13,1.28,-1.28,.1,12);
  camera.position.set(0,1.85,5);
  camera.lookAt(0,1,0);
  const key = new THREE.DirectionalLight(0xfff0d9,2.2);
  key.position.set(-2,4,3);
  scene.add(key,new THREE.HemisphereLight(0xfffaff,0xd8e2dc,2.05));
  const model = makePlayer(scene,()=>0,()=>false,true,outfit);
  const canvas = document.createElement('canvas');
  const w = canvas.width = 500, h = canvas.height = 566;
  const ctx = canvas.getContext('2d')!;
  const image = ctx.createImageData(w,h);
  const target = new THREE.WebGLRenderTarget(w,h,{colorSpace:THREE.SRGBColorSpace,samples:4});
  holder.replaceChildren(canvas);
  let angle = Math.PI-.52, raf = 0;
  function draw() {
    raf = 0;
    model.root.rotation.y = angle;
    const prev = renderer.getRenderTarget(), alpha = renderer.getClearAlpha();
    const clear = renderer.autoClear;
    try {
      renderer.autoClear = true;
      renderer.setClearAlpha(0);
      renderer.setRenderTarget(target);
      renderer.render(scene,camera);
      renderer.setRenderTarget(null);
      renderer.readRenderTargetPixels(target,0,0,w,h,new Uint8Array(image.data.buffer));
      ctx.putImageData(image,0,0);
    } finally {
      renderer.setRenderTarget(prev);
      renderer.setClearAlpha(alpha);
      renderer.autoClear = clear;
    }
  }
  let lastX = 0;
  canvas.onpointerdown = e => { canvas.setPointerCapture(e.pointerId); lastX = e.clientX; };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId)) return;
    angle += (e.clientX-lastX)*.02;
    lastX = e.clientX;
    if (!raf) raf = requestAnimationFrame(draw);
  };
  return {
    show(id:number) {
      model.setOutfit(id);
      model.remote(0,0,new THREE.Vector3(),0,0,0);
      if (!raf) raf = requestAnimationFrame(draw);
    },
    dispose() {
      cancelAnimationFrame(raf);
      canvas.remove();
      target.dispose();
      model.dispose();
    }
  };
}

export function makeProfilePanel(renderer:THREE.WebGLRenderer, apply:(p:Profile,saved:boolean)=>void) {
  const dialog = document.querySelector<HTMLDialogElement>('#profile')!;
  const input = document.querySelector<HTMLInputElement>('#nickname')!;
  const hint = document.getElementById('nameHint');
  const choices = document.getElementById('outfits');
  const save = document.querySelector<HTMLButtonElement>('#saveProfile')!;
  let preview:ReturnType<typeof makePreview>;
  let selection = 0;
  for (const [id,look] of outfits.entries()) {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.outfit = String(id);
    button.innerHTML = '<svg viewBox="0 0 40 40" aria-hidden="true"><path fill="'+look.color+
      '" d="m3 10 10-5q7 8 14 0l10 5 2 11-8 2-1-4v16H10V19l-1 4-8-2z"/>'+
      '<path stroke="#fff9dd" fill="none" stroke-width="2" d="M14 6q6 12 12 0M20 13v19M23 19h5"/></svg>';
    button.append(look.name);
    choices.appendChild(button);
  }
  function refresh() {
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('.choices button')) {
      const active = Number(button.dataset.outfit) === selection;
      button.setAttribute('aria-pressed',String(active));
    }
    document.getElementById('lookName').textContent = outfits[selection].name;
    document.getElementById('lookDesc').textContent = outfits[selection].description;
    preview.show(selection);
  }
  for (const button of dialog.querySelectorAll<HTMLButtonElement>('.choices button')) {
    button.onclick = () => {
      selection = Number(button.dataset.outfit);
      refresh();
    };
  }
  function validate() {
    const name = input.value.trim();
    document.getElementById('count').textContent = Array.from(name).length+' / 12';
    save.disabled = !validName(name);
    hint.classList.toggle('error',save.disabled);
    input.setAttribute('aria-invalid',String(save.disabled));
    hint.textContent = save.disabled ? '请输入 1–12 个中英文或数字，可含空格、·、-、_' : '名称和穿搭保存在本机，同游时对方可见。';
    return !save.disabled;
  }
  input.oninput = validate;
  dialog.querySelector('form').onsubmit = e => {
    e.preventDefault();
    if (!validate()) return;
    const p = {name:input.value.trim(),outfit:selection};
    let saved = true;
    try { localStorage.setItem(storageKey,JSON.stringify(p)); } catch { saved = false; }
    apply(p,saved);
    dialog.close();
  };
  return (p:Profile) => {
    input.value = p.name;
    selection = p.outfit;
    validate();
    preview = makePreview(renderer,document.getElementById('model'),selection);
    dialog.addEventListener('close',preview.dispose,{once:true});
    dialog.showModal();
    dialog.scrollTop = 0;
    refresh();
  };
}
