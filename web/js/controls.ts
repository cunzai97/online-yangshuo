type Keys = Record<string,boolean>;

export function bindControls(canvas:HTMLCanvasElement, keys:Keys, action:(code:string)=>void,
    look:(dx:number,dy:number)=>void, stop:()=>void) {
  const guide = document.getElementById('guide');
  const stick = document.getElementById('stick');
  const knob = stick.firstElementChild as HTMLElement;
  const touch = document.getElementById('touchAction');
  const reset = () => {
    for (const key of Object.keys(keys)) keys[key] = false;
    knob.style.transform = '';
    stop();
  };
  const release = () => {
    reset();
    if (document.pointerLockElement) document.exitPointerLock();
  };
  addEventListener('blur', reset);
  document.addEventListener('visibilitychange',reset);
  document.addEventListener('pointerlockchange', () => {
    guide.hidden = !!document.pointerLockElement;
    if (!guide.hidden) reset();
  });
  document.addEventListener('pointerlockerror', () => {
    guide.textContent = '拖动街景控制视角 · WASD 移动';
  });
  canvas.onclick = event => {
    if (document.pointerLockElement || event.pointerType === 'touch') return;
    canvas.requestPointerLock?.()?.catch(() => { guide.textContent = '拖动街景控制视角 · WASD 移动'; });
  };
  addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas && !document.querySelector('dialog[open]')) look(e.movementX,e.movementY);
  });
  let x = 0, y = 0;
  canvas.onpointerdown = e => {
    if (document.pointerLockElement) return;
    x = e.clientX; y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId) || document.pointerLockElement) return;
    const scale = e.pointerType === 'touch' ? 2.1 : 1;
    look((e.clientX-x)*scale,(e.clientY-y)*scale);
    x = e.clientX; y = e.clientY;
  };

  // 摇杆与键盘走同一条运动和碰撞路径，拖出控件后松手也会复位。
  function steer(e:PointerEvent) {
    const rect = stick.getBoundingClientRect();
    const dx = e.clientX-rect.left-rect.width/2, dy = e.clientY-rect.top-rect.height/2;
    const scale = 1/Math.max(1,Math.hypot(dx,dy)/32);
    knob.style.transform = 'translate('+dx*scale+'px,'+dy*scale+'px)';
    keys.KeyW = dy*scale < -12; keys.KeyS = dy*scale > 12;
    keys.KeyA = dx*scale < -12; keys.KeyD = dx*scale > 12;
  }
  stick.onpointerdown = e => { stick.setPointerCapture(e.pointerId); steer(e); };
  stick.onpointermove = e => { if (stick.hasPointerCapture(e.pointerId)) steer(e); };
  stick.onlostpointercapture = () => {
    keys.KeyW = keys.KeyA = keys.KeyS = keys.KeyD = false;
    knob.style.transform = '';
  };
  touch.onpointerdown = e => { touch.setPointerCapture(e.pointerId); keys.Space = true; };
  touch.onlostpointercapture = () => { keys.Space = false; };

  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-key]')) {
    button.onclick = () => { button.blur(); action(button.dataset.key); };
  }
  for (const dialog of document.querySelectorAll('dialog')) {
    for (const button of dialog.querySelectorAll<HTMLButtonElement>('.close,.cancel')) button.onclick = () => dialog.close();
    dialog.onclick = e => {
      if (e.target !== dialog) return;
      const box = dialog.getBoundingClientRect();
      if (e.clientX < box.left || e.clientX > box.right || e.clientY < box.top || e.clientY > box.bottom) dialog.close();
    };
  }
  addEventListener('keydown', e => {
    if (e.isComposing || e.metaKey || e.altKey || (e.ctrlKey && e.code !== 'ControlLeft')) return;
    const open = document.querySelector<HTMLDialogElement>('dialog[open]');
    if (open) {
      if (!(e.target instanceof HTMLInputElement) && !e.repeat &&
          e.code === (open.id === 'profile' ? 'KeyI' : open.id==='directory' ? 'KeyJ' : 'KeyH')) open.close();
      return;
    }
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    if (['Space','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    keys[e.code] = true;
    action(e.code);
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  return release;
}
