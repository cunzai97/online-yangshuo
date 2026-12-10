# 网上阳朔 · 正式项目规划与开发规范

状态：2026-12-10 修订 v3。重点定为**场景级超现实还原**：每一处街景以真实照片为参考、
Blender 手模、glTF 进世界。骨架（资产目录/scatter/content.json/check.sh）是支撑手段、
按需在场景里程碑里补，不再是开发目标本身。多人仍为留槽（附录）。demo 阶段（v1–v6）到此为止。

## 北极星：真实街景的超现实还原

体验目标一句话：**走进西街就觉得是阳朔**——每一处街景、每一栋楼的细节都对着真实形貌还原，
像真实场景一样；新场景能不断往上加，不用推倒重来。

做法：参考实景照片（`refs/<场景>/`，版权照片不进公开仓库）→ Blender 建模 → 导出 .glb →
Three.js GLTFLoader 加载 → content.json 摆放 → 无头截图与参考照片对比验收。
程序化底世界（OSM 建筑/地形/路网）保留做基底；手模留给"值得走进去看"的街景与地标。

多人不先行：多人会放大世界现状，包括缺陷。架构钩子留好（附录），启动时不改骨架。

## 骨架的职责：把所有内容收进三个受认可入口

骨架不写功能。它保证此后加任何内容都不改骨架代码：

1. **生成器规则**（config 驱动）：林带/田块/行道树这类批量程序化内容 → 管线配置
2. **资产目录条目**（asset catalog）：可复用 props，打磨出的是变体而不是新资产
3. **内容放置**（content.json）：手工打磨的地点，不改生成器

### 资产目录 `js/core/assets.js`（含变体与材质共享）

一个资产一条目：

```js
{ id: 'lantern',
  variants: [ {name:'small', geo(size)}, {name:'big', geo(size)} ],   // 打磨出变体, 不是新资产
  mat: 'matRedSilk',            // 材质按 id 引用, 全目录共享, 不逐 mesh 新建
  footprint: {w,d,h}, collide: true,
  place: ['sidewalk','roof','shop'], scale: [0.8,1.2] }
```

- city/street/systems 一律按 id 引用，**禁止内联建几何**（把现有内联几何搬进目录是 M0 的一部分）
- 复用 = 多个系统放同一个 id；打磨一个变体 = 改一处、全世界生效
- 预算字段（面数/贴图尺寸）由 check.sh 断言，防资产膨胀

### 放置规则 `systems/scatter.js`

输入 = 资产 id + 放置域（人行道/屋顶/田野/空地）+ 密度 + 间距；输出 = 实例矩阵。
放置域判定复用现有查询：`roads.walkAt` / 城区 mask / 水 mask / `groundY` 坡度。
新增"撒东西"的内容 = 加一行 scatter 调用，不写新几何代码。

### 手工打磨层 `web/world/content.json`

OSM 管线负责"地图上有的"，content.json 负责"我们想加的"：地标、广场、精装店招、桥头、江边步道。
格式 `{ id, kind: 资产id|组, at:[x,z], rot, params }`，加载时与 OSM 数据合并；git 跟踪、确定性；
**打磨某个地点不改生成器**。条目超过 ~200 条再按 256m 格拆文件，现在不单文件分块。

### 确定性生成（现在锁死，成本近零）

运行时程序化内容一律 `hash(worldSeed, x, z)` 取种子，**禁用 Math.random**：
两个客户端不同步内容也能生成同一个世界。这条现在是打磨一致性保障（刷新世界不变形），
将来多人启动时直接变成同步前提。worldSeed 写进 config.json；换 seed = 换全世界，重验收成本写明。

### 分块友好（留口，现在不做）

所有空间查询走 256m 格键（碰撞/路网网格已是这个形状），禁止每帧全数组遍历；
实例 mesh 按资产 id 分组。将来做流式或大世界时按格键切子集，骨架不动。

### 扩展点（留槽不做）

GLTF 真模型 = `js/core/loader.js` + 预算门 + 挂进资产目录 + 署名表必填。
当前"零手工建模"不变；此槽只在地标需要时打开。

### 内容验收（进 check.sh）

- 截图巡览：自动飞关键机位（西街/江边/广场/各地标）对比基线图，观感回归直接点名
- 空间 lint：content 放置不穿建筑/路/水（加载时断言）
- 按模块统计断言：每模块一行 stats（实例数/drawcall），回归点名到模块；预算超了红

## 架构与模块划分（M0 落地形态）

```
web/
  main.js                  # 只做 bootstrap: 加载数据 → 建 ctx → 注册模块 → 跑 loop
  js/
    core/                  # 不认识任何业务: ctx.js / loop.js / util.js / textures.js / assets.js
    world/                 # terrain.js water.js labels.js sky.js: 只读世界数据+config,
                           #   产出 mesh 与 groundY 真源(从 main.js 里搬出来)
    city.js roads.js street.js
    systems/               # 新系统: scatter.js npc.js traffic.js interact.js …, 一系统一模块
    net/                   # 留槽: protocol.js + client.js, M4 前不写实现
  server/                  # 留槽: 多人启动时才建
  world/*.json + config.json + content.json
```

依赖方向单向无环：`core ← world ← city/street/systems`。
模块契约统一为 `export function create(ctx) → { meshes, update(dt), dispose? }`；
跨模块只走 `ctx.queries`；main.js 不 import 模块内部细节，只按顺序注册。
**加一个模块 = 写一个文件 + main.js 一行注册；关掉一个模块 = 删一行。**

```js
ctx = { scene, config, osm, ground,        // 数据与场景
        queries: { roads, city, street },  // 每模块注册对外查询, 跨模块只走这里
        bus,                               // 进程内松耦合事件(UI 级), on/emit
        net }                              // 留槽接口; 空实现但签名固定
```

### 为什么这样拆后续开发方便

- 单模块可独立开发与验收：mesh 只经注册进场景；出回归时按模块统计直接点名
- 查询走 ctx：模块内部怎么改都不影响调用方；改查询签名被 check.sh 立刻抓出来
- 网络边界只有 ctx.net：留槽期是空实现，将来替换实现时玩法/打磨代码一行不改
- protocol 单文件真源（留槽期也先立规矩）：加字段改一处，杜绝临场加字段

### 每个模块的统一开发回路

1. 动数据 → `python3 pipeline/build_world.py` 重生成（确认幂等）
2. 动代码 → 起服务 + `node tools/shot.mjs <模块名> '?cam=…'` 看截图
3. 提交 → `tools/check.sh`（巡览截图 + STATS + 性能计数 + 空间 lint）全绿

## 里程碑（场景还原线）

| # | 内容 | 验收门 | 量级 |
|---|------|--------|------|
| M0 | 场景管线打通：Blender 脚本建模 → .glb → GLTFLoader → content.json 摆放；首资产=西街牌坊（refs/xijie 参考） | 无头截图对参考照片 + 无 console 错误 | 小 |
| M1 | 西街街段：店面模块组（竖招/木格扇/雨棚/灯笼串）、青石板铺装、金色拱廊 | 街景级截图逐处对比参考 | 中 |
| M2 | 逐场景照片还原扩展：江边/城门/亭阁/地标，一套参考照片一个场景 | 每场景对比门 | 中-大 |
| M3 | 骨架按需补齐：资产目录（变体/材质共享）、scatter、check.sh 门接管手模资产 | check.sh 全绿 | 小-中 |
| M4 | 交互与生气：E 键交互、NPC 调度、车流 | 交互断言 + 巡览 | 中 |
| M5 | 留槽：多人（附录），由启动条件触发 | 双客户端同步断言 | 按需 |

顺序不可换：场景没还原到"值得走进去"之前，不做 M4 系统扩张、更不做 M5。
骨架代码（M3）只在手模资产多到需要复用时才补，不提前。

## 砍单（高成本低收益，明确不做）

语音聊天、匹配大厅、反作弊军备竞赛、跨服、全量持久化、移动端优化、服务端渲染地形。
都不碰「世界是否可信、是否值得走」；疼了再回来按实现难度×收益重评。

## 开发规范（可执行的门，不是厚文档）

1. **常量/配置单一真源**。世界参数由管线生成 `web/world/config.json`，前端零魔法数。
   现状违例（改一漏一就是错位）：`TOWN_X/TOWN_Z` 在 `pipeline/build_world.py`、`web/js/roads.js`、
   `web/js/street.js` 三处；水遮罩 48m 格子在 `web/main.js` 硬写（管线里叫 `MASK_CELL`）；
   每弧秒米数在 `pipeline/dem.py` 与 `build_world.py` 各存一份。
2. **数据可再生**。`web/world/*.json` 只由管线产出，`raw/` 是唯一输入；下切这类有状态操作
   必须能从 `h0` 重放（v6 河床下切已这么做）。提交前提 = 重跑管线结果一致。
3. **验收门**。`tools/check.sh` 一键全绿才提交；本机 `page.screenshot()` 对 WebGL 会超时，
   必须 canvas.toDataURL；渲染器保持 `preserveDrawingBuffer: true`。
4. **模块边界与几何真源**。每系统一个 `web/js/` 模块、自持 mesh 与查询、对外只暴露接口；
   地面高程唯一真源 `groundY`（`terrain.js`），路面/建筑/行人/玩家一律走它或 `roads.surfaceAt`。
5. **协议先行且带版本**（留槽期也立规矩）。所有网络消息 schema 集中一个文件、握手带版本号；
   禁止临场加字段。多人启动前不写实现。
6. **进程规范**。`run.sh` 只管起服务+开浏览器，不改系统设置（电源档等一律不碰）；
   找进程用 socket 查询（`ss -ltnpH 'sport = :PORT'`），禁止 `pkill`/`pgrep -f`（会自匹配 wrapper shell）。

## 附录：多人留槽（现在不做，设计保留以免返工）

启动条件：世界打磨到"值得和人一起走"，由用户拍板。启动时架构零改动，因为钩子已留：
`ctx.net` 空实现同签名、protocol.js 单文件真源、确定性生成、状态归属表（下表）。

最小形态（届时 ~300 行）：单 Node 进程内存态 WS 中继（roster + 位置 10Hz 广播 + 事件转发），
无 DB/Redis/容器。世界静态数据仅 2.3MB（osm 0.90 + terrain 1.41），客户端全量加载，
**不需要分块流式、不需要服务端地形**。

状态归属登记表（多人启动时按此登记，不临场决定）：

| 系统 | 状态归属 | 理由 |
|------|----------|------|
| 地形/水/建筑/路网 | 客户端本地 | 静态数据，无需同步 |
| 玩家位置 | 服务端中继广播 | 多人核心 |
| 街景 NPC/电动车 | 客户端本地 | 纯氛围，分歧不可见 |
| 共享道具(门/灯笼/车) | 服务端权威事件 | 否则两人看到不同开关 |
| 车流 | 客户端本地（M4 前） | sim 成本高，氛围优先 |

## 数据与署名（不变）

地图 © OpenStreetMap contributors (ODbL)；地形 SRTM 公共领域；代码 MIT。
多人上线后服务端日志不存位置历史（M4 之前），避免隐私面扩大。