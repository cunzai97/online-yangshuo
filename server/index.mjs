import { mkdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { WebSocketServer, WebSocket } from 'ws';

const sites = JSON.parse(readFileSync('dist/world/vehicles.json', 'utf8'));
const app = new Hono();
app.get('/health', c => c.json({ok: true}));
app.use('*', serveStatic({root: './dist', precompressed:true}));
const server = serve({fetch: app.fetch, hostname: process.env.HOST || '127.0.0.1',
  port: Number(process.env.PORT || 38411)}, info => console.log('Yangshuo ready', info.port));

mkdirSync('.data', {recursive: true});
// 只持久化用户主动选择的房间光照。不存玩家、位置、访问日志或性能数据。
const db = new DatabaseSync(process.env.ROOM_DB || '.data/rooms.sqlite');
db.exec('CREATE TABLE IF NOT EXISTS rooms (name TEXT PRIMARY KEY, light TEXT NOT NULL)');
const read = db.prepare('SELECT light FROM rooms WHERE name=?');
const save = db.prepare('INSERT OR REPLACE INTO rooms VALUES (?,?)');
const rooms = new Map();
const wss = new WebSocketServer({server, path: '/ws', maxPayload: 512, verifyClient({origin,req}) {
  if (!origin) return false;
  return origin === 'http://' + req.headers.host || origin === 'https://' + req.headers.host;
}});
function send(ws, data) {
  if (ws.readyState === WebSocket.OPEN) {
    if (ws.bufferedAmount > 65536) return ws.terminate();
    ws.send(JSON.stringify(data));
  }
}
const validPosition = ({x,y,z,yaw}) => [x,y,z,yaw].every(n => Number.isFinite(n) && Math.abs(n) < 50000);
const distance = (a,b) => Math.hypot(a.x-b.x, a.z-b.z);
wss.on('connection', (ws, req) => {
  const name = new URL(req.url, 'http://localhost').searchParams.get('room');
  if (!name || !/^[\p{L}\p{N}_-]{1,32}$/u.test(name)) return ws.close(1008, 'invalid room');
  // 每个房间只保存被用过的车，未动过的停车位共用离线底图。
  const room = rooms.get(name) || {peers:new Map(), vehicles:new Map(),
    roomLights:{0:true,1:true,2:true,3:true,4:true,7:true}};
  const {peers, vehicles, roomLights} = room;
  if (peers.size >= 16) return ws.close(1008, 'room full');
  rooms.set(name, room);
  const id = randomUUID();
  let mounted = null;
  const broadcast = (msg, includeSelf = false) => {
    for (const peer of peers.values()) if (includeSelf || peer !== ws) send(peer, msg);
  };
  function pose({x,y,z,yaw,lifting}, walk, seated = false) {
    const first = !ws.pose;
    const ride = mounted ? sites[mounted.id].kind : 'walk';
    ws.pose = {type:'pose', id, x,y,z,yaw,walk, seated:seated && walk && !mounted, vehicle:mounted?.id ?? null,
      ride, lifting:ride === 'scooter' && lifting === true};
    broadcast(ws.pose);
    if (first && ws.profile) broadcast(ws.profile);
  }
  function park() {
    if (!mounted) return;
    mounted.rider = null;
    broadcast({type:'vehicle',vehicle:mounted},true);
    mounted = null;
  }
  const deny = reason => send(ws,{type:'denied',reason});
  send(ws, {type:'hello', id, light:read.get(name)?.light || 'dusk', roomLights, vehicles:[...vehicles.values()]});
  for (const peer of peers.values()) {
    if (!peer.pose) continue;
    send(ws, peer.pose);
    if (peer.profile) send(ws, peer.profile);
  }
  peers.set(id, ws);
  ws.missed = 0;
  ws.on('pong', () => { ws.missed = 0; });
  ws.on('error', () => ws.terminate());
  let lastMove = 0;
  ws.on('message', (data, binary) => {
    ws.missed = 0;
    if (binary) return ws.close(1003);
    let message;
    try { message = JSON.parse(data.toString()); } catch { return ws.close(1007); }
    if (message?.type === 'light' && ['day','dusk','night'].includes(message.light)) {
      if (read.get(name)?.light !== message.light) save.run(name, message.light);
      broadcast({type:'light', light:message.light});
    } else if (message?.type === 'roomLight') {
      const {shop,on} = message;
      if (!Number.isInteger(shop) || !Object.hasOwn(roomLights,shop) || typeof on !== 'boolean') return;
      if (roomLights[shop] === on) return;
      roomLights[shop] = on;
      broadcast({type:'roomLight',shop,on},true);
    } else if (message?.type === 'profile') {
      const {outfit} = message;
      const nickname = typeof message.name === 'string' ? message.name.trim() : '';
      if (!/^[\p{L}\p{N} _·-]{1,12}$/u.test(nickname) || !Number.isInteger(outfit) || outfit < 0 || outfit > 3) return;
      if (ws.profile?.name === nickname && ws.profile.outfit === outfit) return;
      ws.profile = {type:'profile', id, name:nickname, outfit};
      // 客户端按首个位置创建角色，资料只在创建后和变更时发送。
      if (ws.pose) broadcast(ws.profile);
    } else if (message?.type === 'mount') {
      const key = message.vehicle;
      if (!Number.isInteger(key) || !sites[key] || !validPosition(message)) return deny('车辆不可用');
      if (mounted) return deny('请先下车');
      const car = vehicles.get(key) || sites[key];
      if (car.rider) return deny('这辆车已经有人骑了');
      // 位置每秒发送十次，使用按键当时的位置判距，限制它与最近一次步行位置的偏差。
      if (distance(message,car) > 2.4 || (ws.pose && (!ws.pose.walk || distance(message,ws.pose) > 1.5))) {
        return deny('请走近车辆再上车');
      }
      mounted = {id:key, x:car.x, z:car.z, yaw:car.yaw, rider:id};
      vehicles.set(key,mounted);
      broadcast({type:'vehicle',vehicle:mounted},true);
      pose({...mounted, y:message.y},true);
    } else if (message?.type === 'park') {
      if (!mounted || mounted.id !== message.vehicle) return deny('你没有骑这辆车');
      // 保留刹车到下车之间尚未发送的最后一段路，传送则留在上次骑行位置。
      const position = validPosition(message) && distance(mounted,message) <= 3 ? message : ws.pose;
      const {x,z,yaw} = position;
      Object.assign(mounted,{x,z,yaw});
      park();
      pose(position,true);
    } else if (message?.type === 'pose') {
      const {x,y,z,yaw,walk,vehicle = null,seated = false} = message;
      if (!validPosition(message) || typeof walk !== 'boolean' || typeof seated !== 'boolean') return;
      if (vehicle !== null && mounted?.id !== vehicle) return;
      const now = performance.now();
      if (mounted && (!walk || vehicle === null)) park();
      else if (now - lastMove < 50) return;
      lastMove = now;
      // 座位锚点固定。使用房间内最新姿态相互排斥，起身或离开即自动释放。
      if (seated && walk && !mounted) {
        for (const peer of peers.values()) {
          if (peer !== ws && peer.pose?.seated && Math.abs(peer.pose.y-y) < .8 && distance(peer.pose,message) < .6) {
            return send(ws,{type:'seatDenied',x,z});
          }
        }
      }
      if (mounted) Object.assign(mounted,{x,z,yaw});
      pose(message,walk,seated);
    }
  });
  ws.on('close', () => {
    peers.delete(id);
    park();
    broadcast({type:'leave', id});
    if (!peers.size) rooms.delete(name);
  });
});
const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (ws.missed >= 3) ws.terminate();
    else { ws.missed++; ws.ping(); }
  }
}, 30000);
heartbeat.unref();
