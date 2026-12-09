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

默认出生在西街中段，第一人称步行：点击画面锁定鼠标，WASD 走动，Shift 跑，V 切步行/飞行，
1/2/3 切白天/黄昏/夜，HUD 实时显示当前街道名。
初始机位/模式可用 URL 参数覆盖：`?mode=day|dusk|night`、`?cam=x,z,高度,yaw,pitch`
（米制局部坐标，原点在 110.45E/24.75N，x 向东，z 向北为负）。

## 无头截图自检（不影响前台显示器）

```bash
# 用 playwright 无头 Chromium + canvas.toDataURL 读像素, 不碰 GUI 显示器
node tools/shot.mjs <名字> '?mode=day|dusk|night[&cam=x,z,alt,yaw,pitch]' [等待ms]
# 截图存 captures/<名字>.png, 同时打印 console/page 错误
```

注意 tools/node_modules 是指向 ~/work/multica/node_modules 的软链（提供 playwright）。
本机 `page.screenshot()` / CDP 截图对 WebGL 页面会超时，必须用 canvas.toDataURL；
渲染器因此开了 `preserveDrawingBuffer: true`（对真机无副作用）。

## 街景细节（全是程序化，无外部素材）

- 建筑立面：窗格/防盗网/污渍贴图按米级 UV 平铺，夜景亮窗用 emissiveMap；底层商铺带（啤酒鱼/米粉/特产等中文招牌）；阳台、空调外机、屋顶水塔/太阳能用 InstancedMesh
- 街道：沥青路面带中心黄虚线，人行道、行道树、路灯（夜间地面光斑）
- 西街：成串红灯笼 + 行人 NPC + 石板步行路面
- 三种光照模式（天空渐变穹顶 + 雾 + 万家灯火）

## 数据管线

```bash
python3 pipeline/dem.py          # raw/N24E110.hgt -> web/world/terrain.json
python3 pipeline/build_world.py  # raw/merged.json -> web/world/osm.json
```

`raw/merged.json` 由 Overpass 分块查询合并而来（主站封了本机 IP，用 maps.mail.ru 镜像，
大查询要按象限拆块否则 504）。查询语句在 `raw/q_*.txt`。

## 本轮修复的根因（v3）

- **地面消失/闪烁**：路面三角形绕序朝下被背面剔除 → 路面/人行道/步行街全部设 DoubleSide；
  立面底部原来锚在绝对 0 导致 120m 高墙，改为锚定建筑基底高程 b.y
- **高程真源统一**：OSM 路网高程与 SRTM 地形不一致（差 5–14m 导致路面埋地下），
  路面和玩家地面统一用 terrain 双线性采样 sampleY + lift；城区地形下压 4m 保证路面盖住地形
- **招牌摩尔纹**：UV 按世界长度重复导致密集竖条 → 每面招牌独立 0..1 UV + ClampToEdge
- **建筑形态**：小楼双坡瓦顶 / 平顶女儿墙 / 屋顶水塔太阳能，打破裸方块轮廓
- **街道家具**：电线杆+悬空电线+电动车（实例化），西街石板铺装
- **移动手感**：速度惯性缓动 + 脚步 bob/sway + NPC 朝向沿路；出生点自动找开阔处

## 已知限制（demo 范围）

- 建筑是程序化盒子+立面贴图，无室内；地标（碧莲峰等）未手工建模，只有文字标签
- 补楼沿路网但不完全符合真实地块；县城外围真实就是大片空地（鸟瞰可见），非 bug
- 步行有建筑碰撞但无载具/NPC 交互；水面是静态平面；夜景招牌发光较弱

## 数据署名

地图数据 © OpenStreetMap contributors (ODbL)。地形 SRTM（公共领域）。代码 MIT。