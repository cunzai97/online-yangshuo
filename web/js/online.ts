import * as THREE from 'three';
import { makePlayer } from './player.ts';

type Pose = { x:number; y:number; z:number; yaw:number; walk:boolean };
type Peer = { pose: Pose; position: THREE.Vector3; avatar: ReturnType<typeof makePlayer> };

export function makeOnline(scene: THREE.Scene, surfaceAt: (x:number,z:number) => number,
  setMode: (name:string) => void) {
  const selected = new URLSearchParams(location.search).get('room');
  const room = selected || '西街';
  const status = document.getElementById('room');
  const stats = {connected:false, peers:0, visible:0};
  const peers = new Map<string,Peer>();
  let socket: WebSocket | undefined, last = 0;
  function remove(id: string) {
    peers.get(id)?.avatar.dispose();
    peers.delete(id);
    stats.peers = peers.size;
  }
  function show() {
    status.textContent = stats.connected ? room + ' · ' + (stats.peers + 1) + ' 人 · L 离开 · 共享昼夜' : 'L 加入联机';
  }
  function connect() {
    const url = new URL('/ws', location.href);
    url.protocol = location.protocol === 'https:' ? 'wss:' : 'ws:';
    url.searchParams.set('room', room);
    const ws = socket = new WebSocket(url);
    status.textContent = '正在加入 ' + room;
    ws.onmessage = event => {
      const m = JSON.parse(event.data);
      if (m.type === 'hello') stats.connected = true;
      if (m.type === 'light' || m.type === 'hello') setMode(m.light);
      if (m.type === 'pose') {
        const existing = peers.get(m.id);
        if (existing) { existing.pose = m; return; }
        const avatar = makePlayer(scene, surfaceAt, () => false, true, 0xb44136);
        peers.set(m.id, {pose:m, position:new THREE.Vector3(m.x,m.y,m.z), avatar});
        stats.peers = peers.size;
      }
      if (m.type === 'leave') remove(m.id);
      show();
    };
    ws.onclose = ev => {
      for (const id of peers.keys()) remove(id);
      socket = undefined;
      stats.connected = false;
      stats.visible = 0;
      show();
      if (ev.code !== 1000) status.textContent = '联机中断 · L 重试';
    };
  }
  function send(message: object) {
    if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount < 16384) socket.send(JSON.stringify(message));
  }
  function update(x:number,y:number,z:number,yaw:number,walk:boolean,dt:number) {
    if (!stats.connected) return;
    const now = performance.now();
    if (now - last >= 100) {
      send({type:'pose', x,y,z,yaw,walk});
      last = now;
    }
    stats.visible = 0;
    for (const {avatar, pose, position} of peers.values()) {
      const dx = position.x, dz = position.z;
      const distance = Math.hypot(pose.x-x, pose.z-z);
      if (!pose.walk || distance > 100 || distance < 0.6) {
        avatar.hide();
        position.set(pose.x,pose.y,pose.z);
        continue;
      }
      position.lerp(pose, Math.hypot(pose.x-dx, pose.z-dz) > 8 ? 1 : 1-Math.exp(-14*dt));
      avatar.remote(dt, now/1000, position, pose.yaw, position.x-dx, position.z-dz);
      stats.visible++;
    }
  }
  addEventListener('keydown', e => {
    if (e.code !== 'KeyL' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
    if (socket) socket.close(1000);
    else connect();
  });
  addEventListener('pagehide', () => socket?.close(1000));
  show();
  return {update, stats, joinSelected: () => { if (selected && !socket) connect(); },
    light:(light:string) => send({type:'light', light})};
}
