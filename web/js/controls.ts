type Keys = Record<string,boolean>;

export function bindControls(canvas:HTMLCanvasElement, keys:Keys, action:(code:string)=>void,
    look:(dx:number,dy:number)=>void, stop:()=>void) {
  const guide = document.getElementById('guide');
  const menu = document.querySelector<HTMLDialogElement>('#menu');
  const opener = document.getElementById('openMenu');
  const stick = document.getElementById('stick');
  const knob = stick.firstElementChild as HTMLElement;
  const touch = document.getElementById('touchAction');
  const lift = document.getElementById('touchLift');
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
    opener.hidden = !!document.pointerLockElement;
    if (!document.pointerLockElement) reset();
  });
  document.addEventListener('pointerlockerror', () => {
    guide.textContent = '拖动街景控制视角 · Tab 打开菜单';
    guide.hidden = false;
    window.setTimeout(()=>{ guide.hidden = true; },5000);
  });
  canvas.onclick = event => {
    if (dragged || document.pointerLockElement || event.pointerType === 'touch') return;
    canvas.requestPointerLock?.()?.catch(() => { /* pointerlockerror 给出拖动提示 */ });
  };
  addEventListener('mousemove', e => {
    if (document.pointerLockElement === canvas && !document.querySelector('dialog[open]')) look(e.movementX,e.movementY);
  });
  let x = 0, y = 0, dragged = false;
  canvas.onpointerdown = e => {
    if (document.pointerLockElement) return;
    guide.hidden = true;
    dragged = false;
    x = e.clientX; y = e.clientY;
    canvas.setPointerCapture(e.pointerId);
  };
  canvas.onpointermove = e => {
    if (!canvas.hasPointerCapture(e.pointerId) || document.pointerLockElement) return;
    if (!dragged && Math.hypot(e.clientX-x,e.clientY-y)<3) return;
    const scale = e.pointerType === 'touch' ? 2.1 : 1;
    dragged = true;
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
  lift.onpointerdown = e => { lift.setPointerCapture(e.pointerId); keys.touchLift = true; };
  lift.onlostpointercapture = () => { keys.touchLift = false; };

  for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-key]')) {
    button.onclick = () => {
      button.blur();
      if (menu.open) menu.close();
      guide.hidden = true;
      action(button.dataset.key);
    };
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
      if (e.target instanceof HTMLInputElement || e.repeat) return;
      if (open === menu) menu.querySelector<HTMLButtonElement>(`[data-key="${e.code}"]`)?.click();
      else if (e.code === (open.id === 'profile' ? 'KeyI' : open.id==='directory' ? 'KeyJ' : 'KeyH')) open.close();
      return;
    }
    if (e.code === 'Tab') {
      if (e.shiftKey || e.target instanceof HTMLButtonElement || document.getElementById('hud').hidden) return;
      e.preventDefault();
      if (!e.repeat) opener.click();
      return;
    }
    if (e.code === 'Space' && e.target instanceof HTMLButtonElement) return;
    if (['Space','ArrowUp','ArrowDown','ArrowRight','ArrowLeft'].includes(e.code)) e.preventDefault();
    if (e.repeat) return;
    guide.hidden = true;
    keys[e.code] = true;
    action(e.code);
  });
  addEventListener('keyup', e => { keys[e.code] = false; });
  return release;
}
