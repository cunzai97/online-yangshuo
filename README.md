# 网上阳朔 · DEMO

浏览器里的阳朔 3D 世界可行性验证 demo。走「网上桂林/网上南宁」同款数据驱动路线，**零手工建模**：

- **地形**：SRTM 1弧秒 DEM（N24E110）→ 397×254 网格，喀斯特峰林由真实高程生成（69–544m）
- **路网**：OpenStreetMap（Overpass 拉取，1087 条路），按等级生成可飞行穿越的路面带
- **建筑**：OSM 真实建筑 462 栋 + 沿路网程序化补楼 ~1000 栋（阳朔 OSM 建筑覆盖稀疏，纯靠真实数据城区会很空）
- **水系**：OSM 水面多边形（含漓江段），水面高程取 DEM 低位值
- **渲染**：Three.js r160（本地 vendor，无外部依赖），纯静态页面

## 运行

```bash
cd web && python3 -m http.server 38411 --bind 127.0.0.1
# 打开 http://127.0.0.1:38411/
```

操作：点击画面锁定鼠标，WASD 移动，Q/E 升降，Shift 加速。
初始机位可用 URL 参数覆盖：`?cam=x,z,高度,yaw,pitch`（米制局部坐标，原点在 110.45E/24.75N，x 向东，z 向北为负）。

## 数据管线

```bash
python3 pipeline/dem.py          # raw/N24E110.hgt -> web/world/terrain.json
python3 pipeline/build_world.py  # raw/merged.json -> web/world/osm.json
```

`raw/merged.json` 由 Overpass 分块查询合并而来（主站封了本机 IP，用 maps.mail.ru 镜像，
大查询要按象限拆块否则 504）。查询语句在 `raw/q_*.txt`。

## 已知限制（demo 范围）

- 建筑精细度低（盒子+屋顶），无纹理、无室内；地标（碧莲峰、西街等）未手工建模，只有文字标签
- 补楼是程序化的，位置沿路网但不完全符合真实地块
- 只有飞行视角，无角色/载具/碰撞玩法
- 水面是静态平面

## 数据署名

地图数据 © OpenStreetMap contributors (ODbL)。地形 SRTM（公共领域）。代码 MIT。