"""将仓库已有地形和 OSM 快照烘焙为底图和 256 m 近景块，无需联网。"""
import gzip
import hashlib
import json
from pathlib import Path
import shutil
import struct
import subprocess
import tempfile

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'web' / 'world'
OUT = ROOT / '.generated'
SIZE = 256


def write(name, data):
    packed = gzip.compress(data, compresslevel=5, mtime=0)
    filename = f'{name}-{hashlib.sha256(packed).hexdigest()[:16]}.ysb'
    (OUT / 'world' / filename).write_bytes(packed)
    return filename


def encode(data):
    return json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode()


def bake(tmp):
    subprocess.run(['node', '--experimental-strip-types', 'pipeline/bake-roads.mjs', tmp],
                   cwd=ROOT, check=True)
    tiles = {}
    # 保留整片三角形，按第一顶点入块，跨边界的三角形只发一次。
    for layer, (name, stride) in enumerate([('walk', 8), ('curb', 11), ('mark', 11)]):
        data = (tmp / name).read_bytes()
        step = stride * 4 * 3
        assert len(data) % step == 0
        for i in range(0, len(data), step):
            x, _, z = struct.unpack_from('<fff', data, i)
            key = (int(x // SIZE), int(z // SIZE))
            if key not in tiles:
                tiles[key] = [bytearray() for _ in range(3)]
            tiles[key][layer].extend(data[i:i + step])
    entries = []
    for (x, z), parts in sorted(tiles.items()):
        header = struct.pack('<4siiIII', b'YST1', x, z, *(len(p) for p in parts))
        entries.append([x, z, write(f'{x}_{z}', header + b''.join(parts))])

    terrain = json.loads((SOURCE / 'terrain.json').read_bytes())
    n = terrain['rows'] * terrain['cols']
    heights = b''.join(struct.pack(f'<{n}f', *terrain.pop(k)) for k in ('h', 'h0'))
    osm = json.loads((tmp / 'city.json').read_bytes())
    (OUT / 'world' / 'vehicles.json').write_bytes(encode(osm['vehicles']))
    # 来源街名项还带有海拔和道路分类，HUD 和地图只显示名称。
    osm['street'] = {k: v[0] if isinstance(v, list) else v for k, v in osm['street'].items()}
    meta = encode(dict(terrain=terrain, osm=osm, content=json.loads((SOURCE / 'content.json').read_bytes())))
    base = write('base', struct.pack('<4sII', b'YSB1', n, len(meta)) + heights + meta)
    (OUT / 'world' / 'manifest.json').write_bytes(encode(dict(version=1, size=SIZE, base=base, tiles=entries)))
    print(f'{len(entries)} tiles, {sum(p.stat().st_size for p in (OUT/"world").glob("*.ysb")):,} bytes')


if __name__ == '__main__':
    (OUT / 'world').mkdir(parents=True, exist_ok=True)
    for old in (OUT / 'world').glob('*.ysb'):
        old.unlink()
    shutil.copytree(ROOT / 'web' / 'models', OUT / 'models', dirs_exist_ok=True)
    with tempfile.TemporaryDirectory() as tmp:
        bake(Path(tmp))
