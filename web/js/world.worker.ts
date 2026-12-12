import type { Base, Manifest, Tile } from './world.ts';

const worker = self as unknown as {postMessage(data: unknown, transfer?: Transferable[]): void};
const active = new Map<string, AbortController>();
let queue: Tile[] = [];

async function unpack(file: string, signal?: AbortSignal) {
  const res = await fetch('/world/' + file, {signal});
  if (!res.ok || !res.body) throw Error(file + ' HTTP ' + res.status);
  const raw = res.body.pipeThrough(new DecompressionStream('gzip'));
  return new Response(raw).arrayBuffer();
}

async function boot() {
  const res = await fetch('/world/manifest.json', {cache: 'no-cache'});
  if (!res.ok) throw Error('manifest HTTP ' + res.status);
  const manifest: Manifest = await res.json();
  if (manifest.version !== 1 || manifest.size !== 256) throw Error('地图清单版本不匹配');
  const data = await unpack(manifest.base);
  const header = new Uint32Array(data, 0, 3);
  const n = header[1], offset = 12 + n * 8;
  if (header[0] !== 0x31425359 || offset + header[2] !== data.byteLength) throw Error('底图损坏');
  const base: Base = JSON.parse(new TextDecoder().decode(new Uint8Array(data, offset)));
  if (base.terrain.rows * base.terrain.cols !== n) throw Error('高程网格不匹配');
  base.terrain.h = new Float32Array(data, 12, n);
  base.terrain.h0 = new Float32Array(data, 12 + n * 4, n);
  worker.postMessage({base, manifest}, [data]);
}

async function readTile([x,z,file]: Tile) {
  const ctrl = new AbortController();
  active.set(file, ctrl);
  try {
    const data = await unpack(file, ctrl.signal);
    const head = new Int32Array(data, 0, 6);
    if (head[0] !== 0x31545359 || head[1] !== x || head[2] !== z) throw Error('分块坐标不匹配');
    let offset = 24;
    const layers = [8,11,11].map((stride, i) => {
      const bytes = head[i + 3];
      if (bytes < 0 || bytes % (stride * 12)) throw Error('三角形数据不完整');
      const vertices = new Float32Array(data, offset, bytes / 4);
      offset += bytes;
      return vertices;
    });
    if (offset !== data.byteLength) throw Error('分块长度不匹配');
    if (!ctrl.signal.aborted) worker.postMessage({file, layers}, [data]);
  } catch (err) {
    if (!ctrl.signal.aborted) worker.postMessage({file, error: String(err)});
  } finally {
    if (active.get(file) === ctrl) active.delete(file);
    pump();
  }
}
function pump() {
  while (queue.length && active.size < 6) void readTile(queue.shift()!);
}
self.onmessage = ({data}: MessageEvent<Tile[]>) => {
  const wanted = new Set(data.map(t => t[2]));
  for (const [file, ctrl] of active) {
    if (!wanted.has(file)) {
      ctrl.abort();
      active.delete(file);
    }
  }
  queue = data.filter(t => !active.has(t[2]));
  pump();
};
boot().catch(error => worker.postMessage({error: String(error)}));
