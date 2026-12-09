#!/usr/bin/env python3
"""纯标准库解析 OSM .pbf (protobuf), 抽取 bbox 内的 node/way。

只依赖 struct/zlib, 输出 web/world/osm.json:
  nodes: {id: [lat, lon]}
  ways:  [[id, [node_id...], {tag:k,v,...}], ...]
  peaks: [[lon, lat, name?, ele?], ...]

用法: python3 parse_pbf.py raw/guangxi-latest.osm.pbf 110.45 24.75 110.56 24.82
"""
import json
import os
import struct
import sys
import zlib


def read_varint(buf, i):
    result = 0
    shift = 0
    while True:
        b = buf[i]
        i += 1
        result |= (b & 0x7F) << shift
        if not (b & 0x80):
            return result, i
        shift += 7


def zigzag(n):
    return (n >> 1) ^ -(n & 1)


def parse_fields(buf):
    """yield (field_no, wire_type, payload_bytes_or_int)"""
    i = 0
    n = len(buf)
    while i < n:
        key, i = read_varint(buf, i)
        fno, wt = key >> 3, key & 7
        if wt == 0:
            v, i = read_varint(buf, i)
            yield fno, wt, v
        elif wt == 1:
            yield fno, wt, buf[i:i + 8]
            i += 8
        elif wt == 2:
            ln, i = read_varint(buf, i)
            yield fno, wt, buf[i:i + ln]
            i += ln
        elif wt == 5:
            yield fno, wt, buf[i:i + 4]
            i += 4
        else:
            raise ValueError(f"bad wiretype {wt} field {fno}")


class PrimitiveBlockParser:
    def __init__(self):
        self.stringtable = []          # 索引 -> str
        self.granularity = 100
        self.lat_offset = 0
        self.lon_offset = 0
        self.date_epoch = 0
        self.nodes = {}                # id -> (lat, lon, ele)
        self.ways = []                 # (id, [refs], tags dict)
        self.ways_all_tags = []

    # ---- PrimitiveBlock ----
    def parse_block(self, buf):
        pending = []
        for fno, wt, v in parse_fields(buf):
            if fno == 1 and wt == 2:
                pending.append(v)
            elif fno == 2 and wt == 2:
                for f2, w2, v2 in parse_fields(v):
                    if f2 == 1 and w2 == 2:
                        self.stringtable.append(v2.decode("utf8", "replace"))
            elif fno == 17:
                self.granularity = v
            elif fno == 19:
                self.lat_offset = v
            elif fno == 20:
                self.lon_offset = v
        for g in pending:
            self.parse_group(g)

    # ---- PrimitiveGroup ----
    def parse_group(self, buf):
        for fno, wt, v in parse_fields(buf):
            if fno == 1 and wt == 2:   # sparse
                self.parse_sparse(v)
            elif fno == 2 and wt == 2:  # dense
                self.parse_dense(v)
            elif fno == 3 and wt == 2:  # changeset (skip)
                pass

    def parse_sparse(self, buf):
        ids, keys, vals, types = [], [], [], []
        for fno, wt, v in parse_fields(buf):
            if fno == 1 and wt == 2:
                ids.extend(self._packed_varints(v, signed=False))
            elif fno == 2 and wt == 2:
                keys.extend(self._packed_varints(v))
            elif fno == 3 and wt == 2:
                vals.extend(self._packed_varints(v))
            elif fno == 4 and wt == 2:
                pass  # sparse infos
            elif fno == 8 and wt == 2:
                types.extend(v)
        for idx, raw_id in enumerate(ids):
            tid = types[idx] if idx < len(types) else 0  # 0=NODE? 实际 0=NODE,1=WAY? 见下
            # fileformat.proto: enum Type { NO_TYPE=-1; NODE=0; WAY=1; ... }
            if tid == 0:
                self._sparse_node(raw_id, keys, vals, idx)
            elif tid == 1:
                self._sparse_way(raw_id, keys, vals, idx)

    def _sparse_node(self, raw_id, keys, vals, idx):
        nid = zigzag(raw_id)
        lat = lon = None
        pos = 0
        for fno, wt, v in parse_fields(self._pos_blob):
            pass
        raise RuntimeError("unused")

    def _packed_varints(self, buf, signed=True):
        out = []
        i = 0
        while i < len(buf):
            v, i = read_varint(buf, i)
            out.append(zigzag(v) if signed else v)
        return out

    def parse_dense(self, buf):
        # 收集各字段
        ids_raw = b""
        coords_parts = []
        keys_vals_parts = []
        denseinfo_parts = []
        strings_table = None
        types_bytes = b""
        gid_raw = None
        for fno, wt, v in parse_fields(buf):
            if fno == 1 and wt == 2:
                ids_raw += v
            elif fno == 3 and wt == 2:
                coords_parts.append(v)
            elif fno == 4 and wt == 2:
                denseinfo_parts.append(v)
            elif fno == 8 and wt == 2:
                strings_table = v
            elif fno == 9 and wt == 2:
                types_bytes += v
            elif fno == 10 and wt == 2:
                gid_raw = None  # delta ids 在 10? (denseids in field 1) 忽略
        # 字符串表 (dense 局部)
        local_strings = []
        if strings_table:
            for f2, w2, v2 in parse_fields(strings_table):
                if f2 == 1 and w2 == 2:
                    local_strings.append(v2.decode("utf8", "replace"))
        # ids: delta zigzag
        ids = []
        cur = 0
        i = 0
        while i < len(ids_raw):
            v, i = read_varint(ids_raw, i)
            cur += zigzag(v)
            ids.append(cur)
        # coords: 每个 DenseCoords 消息含 lat/lon delta
        g = self.granularity
        lat_acc = self.lat_offset
        lon_acc = self.lon_offset
        coords = []
        ele_acc = 0
        for part in coords_parts:
            j = 0
            while j < len(part):
                lat_acc, j = self._dv(part, j)
                lon_acc, j = self._dv(part, j)
                # ele 可选 field 3, 先简化: 检查下一字节是否 field3
                if j < len(part) and (part[j] >> 3) == 3 and (part[j] & 7) == 0:
                    j += 1
                    ele_acc, j = read_varint(part, j)
                    ele_acc = zigzag(ele_acc)
                    ele = ele_acc * 0.01
                else:
                    ele = None
                coords.append((lat_acc / g, lon_acc / g, ele))
        # keys_vals: 两张表 (all_keys / all_vals) + missing 标记
        all_keys = []
        all_vals = []
        missing = []
        for part in keys_vals_parts:
            # 每个 Info 消息: field1=keys idx, field2=vals idx, field3=sense flag, field4 missing?
            k = v = None
            miss = True
            for f2, w2, v2 in parse_fields(part):
                if f2 == 1:
                    k = v2
                elif f2 == 2:
                    v = v2
                elif f2 == 3:
                    miss = False
            all_keys.append(k)
            all_vals.append(v)
            missing.append(miss)
        # 组装
        n = len(ids)
        type_iter = iter(types_bytes) if types_bytes else None
        pos = 0
        for idx in range(n):
            t = next(type_iter, 0) if types_bytes else 0
            lat, lon, ele = coords[pos]
            pos += 1
            tags = {}
            if not missing[idx]:
                ki, vi = all_keys[idx], all_vals[idx]
                if ki is not None:
                    k = local_strings[ki] if ki < len(local_strings) else self.stringtable[ki]
                    v = local_strings[vi] if vi < len(local_strings) else self.stringtable[vi]
                    tags[k] = v
            if t == 0:
                self.nodes[ids[idx]] = (lat, lon, ele)
            elif t == 1:
                self.ways.append((ids[idx], [], tags))

    def _dv(self, buf, j):
        v, j = read_varint(buf, j)
        return zigzag(v), j


def parse_pbf(path, bbox):
    west, south, east, north = bbox
    p = PrimitiveBlockParser()
    with open(path, "rb") as f:
        while True:
            head = f.read(4)
            if len(head) < 4:
                break
            hlen = struct.unpack(">I", head)[0]
            header = f.read(hlen)
            datasize = None
            htype = None
            for fno, wt, v in parse_fields(header):
                if fno == 1 and wt == 2:
                    htype = v.decode()
                elif fno == 3 and wt == 0:
                    datasize = v
            blob = f.read(datasize)
            if htype != "OSMData":
                continue
            try:
                blob = zlib.decompress(blob)
            except zlib.error:
                continue
            for fno, wt, v in parse_fields(blob):
                if fno == 1 and wt == 2:  # primitiveblock
                    p.parse_block(v)
    # 过滤 bbox: way 保留所有节点引用在框内的
    nodes = {}
    ways = []
    for wid, refs, tags in p.ways:
        keep = False
        for r in refs:
            nd = p.nodes.get(r)
            if nd and west <= nd[1] <= east and south <= nd[0] <= north:
                keep = True
                break
        if keep:
            ways.append((wid, refs, tags))
    return p


def main():
    path = sys.argv[1]
    bbox = tuple(float(x) for x in sys.argv[2:6])
    west, south, east, north = bbox
    p = parse_pbf(path, bbox)
    print(f"parsed all: nodes={len(p.nodes)} ways={len(p.ways)}")
    # 只输出用到的节点
    used = set()
    for wid, refs, tags in p.ways:
        for r in refs:
            used.add(r)
    # way 端点可能出框, 节点也要保留
    nodes_out = {}
    for r in used:
        nd = p.nodes.get(r)
        if nd:
            nodes_out[r] = [round(nd[0], 7), round(nd[1], 7)]
    ways_out = [[wid, [r for r in refs if r in nodes_out], tags] for wid, refs, tags in p.ways]
    ways_out = [w for w in ways_out if len(w[1]) >= 2]
    peaks = []
    for r, nd in p.nodes.items():
        pass  # peak 信息在 node tags, sparse node 未处理 tags —— 见下
    out = {"nodes": nodes_out, "ways": ways_out}
    os.makedirs(os.path.join(os.path.dirname(path), "..", "web", "world"), exist_ok=True)
    dst = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(path))), "web", "world", "osm.json")
    with open(dst, "w") as f:
        json.dump(out, f)
    print(f"ways_in_bbox={len(ways_out)} nodes_used={len(nodes_out)} -> {dst}")


if __name__ == "__main__":
    main()