# 城区平面对照图: 北向上(绘图 y=-z, z 南为正)。地形晕渲+水系+河流+路网+建筑+步行街+山峰+牌坊。
import json
import math
import numpy as np
import matplotlib
matplotlib.use('Agg')
import matplotlib.pyplot as plt
from matplotlib import font_manager
font_manager.fontManager.addfont('/usr/share/fonts/opentype/noto/NotoSansCJK-Regular.ttc')
plt.rcParams['font.family'] = 'Noto Sans CJK JP'  # ttc 首面为 JP, 覆盖全部所需汉字
plt.rcParams['axes.unicode_minus'] = False

ROOT = '/home/pan/work/online-yangshuo'
o = json.load(open(f'{ROOT}/web/world/osm.json'))
t = json.load(open(f'{ROOT}/web/world/terrain.json'))
P = (lambda q: (q[0], q[-1]))

# terrain.json 无 dx/dz: 与 web/js/terrain.js 同一组常数
SX, SZ = t['size_m']['x'], t['size_m']['z']
cols, rows = t['cols'], t['rows']
dx = SX / (cols - 1)
dz = SZ / (rows - 1)

h = np.array(t['h'], dtype=float).reshape(rows, cols)  # 行0=北, 列0=西
# SRTM 空洞(<-200)先用邻域均值填掉, 否则晕渲在洞边缘爆刺斑
if (h < -200).any():
    hh = np.where(h < -200, np.nan, h)
    for _ in range(8):
        pad = np.pad(hh, 1, mode='edge')
        avg = (pad[:-2, 1:-1] + pad[2:, 1:-1] + pad[1:-1, :-2] + pad[1:-1, 2:]) / 4
        hh = np.where(np.isnan(hh), avg, hh)
    h = np.nan_to_num(hh, nan=float(np.nanmean(hh)))
ty = h
gy, gx = np.gradient(ty)  # gy=d/d行(向南), gx=d/d列(向东); 每格梯度
gx = gx / dx  # 换每米
gy = gy / dz
# 光从西北(方位315°/高度45°): 单位光矢量 L=(东-0.707, 北+0.707, 天顶+0.707)
# dot(n,L) ∝ 0.707·(dh/de − dh/dn) + 0.707; dh/de=gx, dh/dn=−gy → 0.707·(gx+gy)+0.707
shade = np.clip((0.7 * (gx + gy) + 0.7) / (1.226 * np.sqrt(1 + gx * gx + gy * gy)), 0, 1)

fig, (a1, a2) = plt.subplots(1, 2, figsize=(17, 8.5), gridspec_kw={'width_ratios': [1.15, 1]})
for ax, (bx0, bx1, bz0, bz1), title in [
    (a1, (0, SX, -SZ, 0), '城区全图'),
    (a2, (3680, 4400, -3320, -2840), '西街街区'),
]:
    # extent: 世界 x∈[0,SX], z∈[-SZ,0] → 绘图 y=-z∈[0,SZ]; 行0(北)在顶部
    ax.imshow(shade, cmap='gray', origin='upper', extent=[0, SX, 0, SZ], alpha=0.5)
    for w in o.get('waters') or []:
        p = w.get('p') or []
        if len(p) < 3:
            continue
        xy = [P(q) for q in p]
        ax.fill([x for x, _ in xy], [-z for _, z in xy], color='#7fa8c9', alpha=0.75, lw=0)
    for rv in o.get('rivers') or []:
        L = rv.get('L') or []
        if len(L) < 2:
            continue
        # L 三元组 = [x, z, 高程]: z 取 q[1], 不是 q[-1]
        ax.plot([q[0] for q in L], [-q[1] for q in L], color='#4a7fb5', lw=max(1.5, min(8, rv.get('w', 30) / 12)), alpha=0.85)
    for b in o['buildings']:
        xy = [P(q) for q in b['p']]
        ax.fill([x for x, _ in xy], [-z for _, z in xy], color='#9a9a92', alpha=0.35, lw=0)
    for rd in o['roads']:
        p = rd.get('p') or []
        if len(p) < 2:
            continue
        col, lw = ('#5a5a55', 1.6) if (rd.get('t') or 9) <= 2 else ('#8b8b85', 0.8)
        ax.plot([q[0] for q in p], [-q[-1] for q in p], color=col, lw=lw, solid_capstyle='round')
    for i, l in enumerate(o.get('ped') or []):
        p = l or []
        ax.plot([q[0] for q in p], [-q[-1] for q in p], color='#2e7d4f', lw=2.2, alpha=0.9)
    # 西街可能拆成多条 way(东段+西尾), 全部画出来, 不做节点数过滤
    xj = [rd for rd in o['roads'] if rd.get('n') == '西街' and len(rd.get('p') or []) > 1]
    for rd in xj:
        p = rd['p']
        ax.plot([q[0] for q in p], [-q[-1] for q in p], color='#ff7a00', lw=4, solid_capstyle='round')
    lng = max(xj, key=lambda r: len(r['p'])) if xj else None
    if lng:
        p = lng['p']
        mx, mz = p[len(p) // 2][0], p[len(p) // 2][-1]
        ax.annotate('西街', (mx, -mz), color='#ff7a00', fontsize=13, weight='bold')
    # 参照街道标签: 取该名称最长 way 的中点
    for nm in ('滨江路', '蟠桃路', '县前街'):
        cand = [rd for rd in o['roads'] if rd.get('n') == nm and len(rd.get('p') or []) > 3]
        if not cand:
            continue
        p = max(cand, key=lambda r: sum(math.dist(r['p'][i][:2], r['p'][i + 1][:2]) for i in range(len(r['p']) - 1)))['p']
        q = p[len(p) // 2]
        ax.annotate(nm, (q[0] + 25, -q[-1] + 25), color='#444', fontsize=9)
    for pk in o.get('peaks') or []:
        ax.plot(pk['x'], -pk['z'], marker='^', color='#7a4a1f', ms=7)
        if pk.get('name'):
            ax.annotate(pk['name'], (pk['x'] + 30, -pk['z'] + 20), color='#5b3a16', fontsize=9)
    for it in json.load(open(f'{ROOT}/web/world/content.json')):
        ax.plot(it['at'][0], -it['at'][1], marker='*', color='#c22', ms=16)
        ax.annotate(it['id'], (it['at'][0] + 20, -it['at'][1]), color='#c22', fontsize=10, weight='bold')
    # 漓江标签: 取近城段(距城区中心最近)的中点
    best = None
    for rv in o.get('rivers') or []:
        if rv.get('n') != '漓江':
            continue
        for q in rv.get('L') or []:
            dd = (q[0] - 4100) ** 2 + (q[1] + 3100) ** 2
            if best is None or dd < best[0]:
                best = (dd, q)
    if best:
        q = best[1]
        ax.annotate('漓江', (q[0] + 40, -q[1]), color='#2a5f95', fontsize=12, weight='bold')
    ax.set_xlim(bx0, bx1); ax.set_ylim(-bz1, -bz0)
    ax.set_aspect('equal')
    ax.set_title(f'{title}  北向上')
    # 指北针: 箭头朝上=北
    ax.annotate('', (bx0 + (bx1 - bx0) * 0.05, -bz0 - (bz1 - bz0) * 0.18),
                (bx0 + (bx1 - bx0) * 0.05, -bz0 - (bz1 - bz0) * 0.08),
                arrowprops=dict(arrowstyle='->', lw=2))
    ax.text(bx0 + (bx1 - bx0) * 0.05 - 30, -bz0 - (bz1 - bz0) * 0.06, 'N', fontsize=12)
fig.tight_layout()
fig.savefig(f'{ROOT}/captures/map_town.png', dpi=110)
print('saved', f'{ROOT}/captures/map_town.png')