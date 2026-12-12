import { mkdirSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { Hono } from 'hono';
import { serve } from '@hono/node-server';
import { serveStatic } from '@hono/node-server/serve-static';
import { WebSocketServer, WebSocket } from 'ws';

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
wss.on('connection', (ws, req) => {
  const name = new URL(req.url, 'http://localhost').searchParams.get('room');
  if (!name || !/^[\p{L}\p{N}_-]{1,32}$/u.test(name)) return ws.close(1008, 'invalid room');
  const peers = rooms.get(name) || new Map();
  if (peers.size >= 16) return ws.close(1008, 'room full');
  rooms.set(name, peers);
  const id = randomUUID();
  const broadcast = msg => {
    for (const peer of peers.values()) if (peer !== ws) send(peer, msg);
  };
  send(ws, {type:'hello', id, light:read.get(name)?.light || 'dusk'});
  for (const peer of peers.values()) if (peer.pose) send(ws, peer.pose);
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
    } else if (message?.type === 'pose') {
      const {x,y,z,yaw,walk} = message;
      if (![x,y,z,yaw].every(n => Number.isFinite(n) && Math.abs(n) < 50000) || typeof walk !== 'boolean') return;
      const now = performance.now();
      if (now - lastMove < 50) return;
      lastMove = now;
      ws.pose = {type:'pose', id, x,y,z,yaw,walk};
      broadcast(ws.pose);
    }
  });
  ws.on('close', () => {
    peers.delete(id);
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
