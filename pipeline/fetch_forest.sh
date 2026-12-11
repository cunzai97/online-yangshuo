#!/bin/sh
# 补楼林地剔除用: 拉 OSM landuse(forest/wood/grass/meadow/farmland) 多边形。
# overpass-api.de 封本机; 镜像整框必 504, 拆 2x2 象限再对半分(森林区多边形大)。
# bbox 属性顺序是 south,west,north,east。输出 raw/forest_<bbox>.json, 合并脚本见提交 b9bee39 后的会话记录:
#   python3 - <<'PY'
#   import json, glob
#   rings = []
#   for f in glob.glob('raw/forest_*.json'):
#       try: d = json.load(open(f))
#       except Exception: continue
#       for e in d.get('elements', []):
#           gs = e.get('geometry') if e['type'] == 'way' else [g for m in e.get('members', []) for g in (m.get('geometry') or [])]
#           if len(gs) >= 4: rings.append([[g['lon'], g['lat']] for g in gs])
#   json.dump(rings, open('raw/forest.json', 'w'))
#   PY
for q in 24.75,110.45,24.786,110.505 24.75,110.505,24.768,110.5325 24.768,110.505,24.786,110.5325 \
         24.75,110.5325,24.786,110.56 24.786,110.45,24.803,110.4775 24.803,110.45,24.82,110.4775 \
         24.786,110.4775,24.803,110.505 24.803,110.4775,24.82,110.505 24.786,110.505,24.803,110.5325 \
         24.803,110.505,24.82,110.5325 24.786,110.5325,24.803,110.56 24.803,110.5325,24.82,110.56; do
  out="raw/forest_${q//,/_}.json"
  [ -s "$out" ] && head -c 1 "$out" | grep -q '{' && continue
  printf '[out:json][timeout:240];\n(way["landuse"~"^(forest|wood|grass|meadow|farmland)$"](%s);relation["landuse"~"^(forest|wood|grass|meadow|farmland)$"](%s));\nout geom;\n' "$q" "$q" > raw/q_forest.txt
  curl -sS -x http://127.0.0.1:7900 --data-binary @raw/q_forest.txt \
    https://maps.mail.ru/osm/tools/overpass/api/interpreter -o "$out"
  head -c 12 "$out"; echo " <= $q"
done
