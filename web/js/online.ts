import * as THREE from 'three';
import { makePlayer } from './player.ts';
import type { Fleet, Vehicle } from './vehicles.ts';
import { hitsPerson } from './physics.ts';

type Pose = { x:number; y:number; z:number; yaw:number; walk:boolean; vehicle:number|null; seated:boolean; lifting:boolean };
type Peer = {
  pose: Pose; position: THREE.Vector3; avatar: ReturnType<typeof makePlayer>;
  name: string; tag?: THREE.Sprite;
};

function nameTag(name:string) {
  const canvas = document.createElement('canvas');
  const c = canvas.getContext('2d');
  const font = '600 26px "PingFang SC","Noto Sans CJK SC",system-ui,sans-serif';
  c.font = font;
  const w = canvas.width = Math.ceil(c.measureText(name).width) + 60;
  canvas.height = 52;
  c.beginPath();
  c.roundRect(1, 1, w-2, 50, 25);
  c.fillStyle = '#102927eb';
  c.fill();
  c.lineWidth = 2;
  c.strokeStyle = '#eff8e866';
  c.stroke();
  c.beginPath();
  c.arc(23, 26, 6, 0, Math.PI*2);
  c.fillStyle = '#98e4bb';
  c.fill();
  c.fillStyle = '#fff9ec';
  c.font = font;
  c.textBaseline = 'middle';
  c.fillText(name, 39, 27);
  const map = new THREE.CanvasTexture(canvas);
  map.colorSpace = THREE.SRGBColorSpace;
  const tag = new THREE.Sprite(new THREE.SpriteMaterial({
    map, sizeAttenuation:false, depthTest:true, depthWrite:false, toneMapped:false, fog:false
  }));
  tag.name = name;
  tag.center.set(.5, 0);
  return tag;
}

function releaseTag(peer:Peer) {
  if (!peer.tag) return;
  peer.tag.removeFromParent();
  peer.tag.material.map.dispose();
  peer.tag.material.dispose();
  peer.tag = undefined;
}

export function makeOnline(scene: THREE.Scene, surfaceAt: (x:number,z:number) => number,
  setMode:(name:string)=>void, fleet:Fleet, changed:(v:Vehicle|null)=>void, notify:(text:string)=>void,
  setRoomLight:(shop:number,on:boolean)=>void, stand?:()=>void) {
  const selected = new URLSearchParams(location.search).get('room');
  const room = selected || '西街';
  const status = document.getElementById('room');
  const roomAction = document.getElementById('roomAction');
  const peers = new Map<string,Peer>();
  const localLights:Record<number,boolean> = {0:true,1:true,2:true,3:true,4:true,7:true};
  const stats = {
    connected:false, peers:0, visible:0, roomLights:{...localLights},
    get nearby() {
      return [...peers.values()].filter(p => p.avatar.state.visible && p.tag?.visible)
        .map(p => ({name:p.tag.name, outfit:p.avatar.state.outfit, ride:p.avatar.state.ride,
          seated:p.avatar.state.seated, x:p.position.x, y:p.position.y, z:p.position.z}));
    }
  };
  let socket: WebSocket | undefined, last = 0, sent: Pose | undefined;
  let profile = {type:'profile', name:'游客', outfit:0};
  let pending = true, waiting = false;
  function applyLight(shop:number,on:boolean) {
    if (stats.roomLights[shop] === on) return;
    stats.roomLights[shop] = on;
    setRoomLight(shop,on);
  }
  function applyLights(lights:Record<number,boolean>) {
    for (const key in localLights) applyLight(+key,lights?.[key] ?? true);
  }
  function roomLight(shop:number,on:boolean) {
    if (!Object.hasOwn(localLights,shop)) return;
    if (!stats.connected) localLights[shop] = on;
    else if (!send({type:'roomLight',shop,on})) {
      notify('店内灯光未同步，请稍后再试');
      return;
    }
    applyLight(shop,on);
  }
  function hitsWalker(x:number,z:number,tx:number,tz:number) {
    for (const {pose,position} of peers.values()) {
      if (!pose.walk || pose.vehicle != null) continue;
      if (hitsPerson(x,z,tx,tz,position.x,position.z,.76) && Math.abs(position.y-surfaceAt(x,z))<1.65) return true;
    }
    return false;
  }
  function atDoor(x:number,z:number) {
    for (const {pose} of peers.values()) {
      if (pose.walk && pose.vehicle == null && (x-pose.x)**2 + (z-pose.z)**2 < 9 &&
          Math.abs(pose.y-surfaceAt(x,z)) < 1.5) return true;
    }
    return false;
  }
  function setProfile(name:string, outfit:number) {
    if (name === profile.name && outfit === profile.outfit) return;
    profile = {type:'profile', name, outfit};
    pending = true;
  }
  function remove(id: string) {
    const peer = peers.get(id);
    if (!peer) return;
    releaseTag(peer);
    peer.avatar.dispose();
    peers.delete(id);
    stats.peers = peers.size;
  }
  function show() {
    status.textContent = stats.connected ? room + ' · ' + (stats.peers + 1) + ' 人' : '加入同游';
    roomAction.textContent = stats.connected ? '退出同游' : '共享昼夜';
  }
  function connect() {
    const url = new URL('/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('room', room);
    const ws = socket = new WebSocket(url);
    status.textContent = '正在加入…';
    ws.onmessage = event => {
      const m = JSON.parse(event.data);
      if (m.type === 'hello') {
        stats.connected = true;
        notify('已加入同游 · '+room);
        applyLights(m.roomLights);
        fleet.enter(m.id,m.vehicles);
        changed(null);
        pending = true;
        sent = undefined;
        last = 0;
      }
      if (m.type === 'light' || m.type === 'hello') setMode(m.light);
      if (m.type === 'roomLight') {
        applyLight(m.shop,m.on);
        return;
      }
      if (m.type === 'seatDenied') {
        // 迟到的回包不能把后来换到另一个座位的人拉起来。
        if (sent?.seated && sent.x === m.x && sent.z === m.z) {
          stand?.();
          notify('这个座位已经有人了');
        }
        return;
      }
      if (m.type === 'denied') {
        waiting = false;
        notify(m.reason);
        return;
      }
      if (m.type === 'vehicle') {
        const was = fleet.mounted;
        fleet.apply(m.vehicle);
        if (was !== fleet.mounted) {
          waiting = false;
          changed(fleet.mounted);
        }
        return;
      }
      if (m.type === 'profile') {
        const peer = peers.get(m.id);
        if (!peer) return;
        if (peer.name !== m.name) releaseTag(peer);
        peer.name = m.name;
        peer.avatar.setOutfit(m.outfit);
        return;
      }
      if (m.type === 'pose') {
        const existing = peers.get(m.id);
        if (existing) { existing.pose = m; return; }
        const avatar = makePlayer(scene, surfaceAt, () => false, true);
        peers.set(m.id, {pose:m, position:new THREE.Vector3(m.x,m.y,m.z), avatar, name:'游客'});
        stats.peers = peers.size;
      }
      if (m.type === 'leave') remove(m.id);
      show();
    };
    ws.onclose = ev => {
      for (const id of peers.keys()) remove(id);
      socket = undefined;
      waiting = false;
      if (stats.connected) {
        fleet.leave();
        applyLights(localLights);
        changed(null);
      }
      stats.connected = false;
      stats.visible = 0;
      show();
      if (ev.reason === 'room full') status.textContent = '房间已满';
      else if (ev.reason === 'invalid room') status.textContent = '房间名无效';
      else if (ev.code !== 1000) status.textContent = '已断开 · 重试';
      notify(ev.code === 1000 ? '已退出同游' : status.textContent);
    };
  }
  function send(message: object) {
    if (socket?.readyState !== WebSocket.OPEN || socket.bufferedAmount >= 16384) return false;
    socket.send(JSON.stringify(message));
    return true;
  }
  function mount(v:Vehicle,x:number,z:number,yaw:number) {
    if (waiting) return;
    if (socket) {
      if (!stats.connected || !send({type:'mount',vehicle:v.id,x,y:surfaceAt(x,z),z,yaw})) {
        notify('同游连接尚未就绪，请稍后再试');
        return;
      }
      waiting = true;
    } else {
      fleet.apply({...v,rider:'local'});
      changed(v);
    }
  }
  function park(v:Vehicle) {
    if (stats.connected && !send({type:'park',vehicle:v.id,x:v.x,y:surfaceAt(v.x,v.z),z:v.z,yaw:v.yaw})) {
      notify('停车未同步，请稍后再试');
      return false;
    }
    fleet.apply({...v,rider:null});
    changed(null);
    return true;
  }
  function update(x:number,y:number,z:number,yaw:number,walk:boolean,dt:number,seated=false) {
    if (!stats.connected) return;
    const now = performance.now();
    if (pending && send(profile)) pending = false;
    const vehicle = fleet.mounted?.id ?? null;
    const lifting = !!fleet.mounted?.lifting;
    if (!waiting && now - last >= 100 && (!sent || sent.x !== x || sent.y !== y || sent.z !== z ||
        sent.yaw !== yaw || sent.walk !== walk || sent.vehicle !== vehicle || sent.seated !== seated ||
        sent.lifting !== lifting || now - last >= 2000)) {
      const pose = {type:'pose', x,y,z,yaw,walk,vehicle,seated,lifting};
      if (send(pose)) { sent = pose; last = now; }
    }
    stats.visible = 0;
    for (const [id,peer] of peers) {
      const {avatar, pose, position} = peer;
      const dx = position.x, dz = position.z;
      const distance = Math.hypot(pose.x-x, pose.y-y, pose.z-z);
      const hidden = !pose.walk || distance > 100 || distance < 0.6;
      position.lerp(pose, hidden || Math.hypot(pose.x-dx, pose.z-dz) > 8 ? 1 : 1-Math.exp(-14*dt));
      const v = pose.vehicle == null ? null : fleet.all[pose.vehicle];
      const ridden = v?.rider === id ? v : null;
      if (ridden) fleet.drive(ridden,position.x,position.z,pose.yaw,dt,!!pose.lifting);
      if (hidden) { avatar.hide(); continue; }
      avatar.setRide(ridden?.kind ?? 'walk');
      avatar.setSeated(!!pose.seated);
      avatar.remote(dt,now/1000,position,pose.yaw,position.x-dx,position.z-dz,ridden);
      if (walk && distance < 30) {
        if (!peer.tag) {
          peer.tag = nameTag(peer.name);
          avatar.root.add(peer.tag);
        }
        const tag = peer.tag;
        tag.visible = true;
        tag.position.y = ridden ? 2.22 : pose.seated ? 1.74 : 2.13;
        tag.material.opacity = Math.min(1, (30-distance)/6);
        // 固定约 26px 高，保留场景深度测试，让墙面遮住姓名牌。
        const s = .67 / innerHeight;
        const image = tag.material.map.image as HTMLCanvasElement;
        tag.scale.set(image.width*s, image.height*s, 1);
      } else if (peer.tag) peer.tag.visible = false;
      stats.visible++;
    }
  }
  function toggle() {
    if (socket) socket.close(1000);
    else connect();
  }
  addEventListener('pagehide', () => socket?.close(1000));
  show();
  return {update, stats, toggle, mount, park, roomLight, atDoor, hitsWalker, get waiting(){return waiting;}, setProfile, joinSelected: () => { if (selected && !socket) connect(); },
    light:(light:string) => send({type:'light', light})};
}
