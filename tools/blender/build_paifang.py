# 西街牌坊（益田西街）参数化建模 — 参考 refs/xijie/day_01.jpg / day_02.jpg / hist_01.jpg / night_01.jpg
# 用法: blender -b --python tools/blender/build_paifang.py
# 产出: models/xijie_paifang.glb + captures/paifang_{day,night}_v2.png
import bpy, os, glob, math

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..'))
MODELS = os.path.join(ROOT, 'web', 'models')
CAPS = os.path.join(ROOT, 'captures')
os.makedirs(MODELS, exist_ok=True)
os.makedirs(CAPS, exist_ok=True)
TAG = 'v5'

# ---- 尺寸(米), 取自照片比例 ----
COL_X = (4.5, 10.5)          # 内/外柱中心
COL_W = 0.95
COL_TOP = 8.2
SIDE_RX = 7.5                # 侧间屋顶中心
MAIN = dict(a=6.5, b=8.6, d=2.7, hz=13.6, ez=11.3, ru=0.5, u=1.6)
SIDE = dict(a=2.6, b=3.4, d=1.7, hz=10.8, ez=9.2, ru=0.3, u=0.9)


def mat(name, color, rough=0.7, metal=0.0, emit=None, emit_str=0.0):
    m = bpy.data.materials.new(name)
    b = m.node_tree.nodes['Principled BSDF']
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    if emit is not None:
        b.inputs['Emission Color'].default_value = (*emit, 1)
        b.inputs['Emission Strength'].default_value = emit_str
    return m


def link(ob):
    bpy.context.collection.objects.link(ob)
    return ob


def box(name, cx, cy, cz, sx, sy, sz, m):
    bpy.ops.mesh.primitive_cube_add(size=1, location=(cx, cy, cz))
    ob = bpy.context.active_object
    ob.name = name
    ob.scale = (sx, sy, sz)
    ob.data.materials.append(m)
    return ob


def clamp01(v):
    return max(0.0, min(1.0, v))


def eave_z(x, b, ez, u):
    return ez + u * clamp01((abs(x) / b - 0.70) / 0.30) ** 2


def roof(name, cx, p, m, nx=28, ny=13):
    a, b, d, hz, ez, ru, u = p['a'], p['b'], p['d'], p['hz'], p['ez'], p['ru'], p['u']
    verts, faces = [], []
    for i in range(nx):
        x = -b + 2 * b * i / (nx - 1)
        zr = hz + ru * clamp01((abs(x) / a - 0.75) / 0.25) ** 2
        ze = eave_z(x, b, ez, u)
        for j in range(ny):
            t = j / (ny - 1)
            tr = abs(2 * t - 1)
            y = -d + 2 * d * t
            z = zr + (ze - zr) * (tr ** 0.75)
            verts.append((cx + x, y, z))
    for i in range(nx - 1):
        for j in range(ny - 1):
            v0 = i * ny + j
            faces.append((v0, v0 + ny, v0 + ny + 1, v0 + 1))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    ob = link(bpy.data.objects.new(name, me))
    ob.data.materials.append(m)
    sol = ob.modifiers.new('sol', 'SOLIDIFY')
    sol.thickness = 0.16
    for pg in me.polygons:
        pg.use_smooth = True
    return ob


def dougong(name, cy, z0, x0, x1, n, m):
    box(name + '_bd', (x0 + x1) / 2, cy + 0.45, z0 + 0.3, (x1 - x0) + 0.8, 0.35, 1.1, m)
    for k in range(n):
        x = x0 + (x1 - x0) * k / max(1, n - 1)
        box(f'{name}_a{k}', x, cy, z0, 1.0, 0.20, 0.20, m)
        box(f'{name}_b{k}', x, cy, z0 + 0.24, 0.55, 0.55, 0.24, m)
        box(f'{name}_c{k}', x, cy, z0 + 0.50, 1.35, 0.18, 0.18, m)


def aoFish(name, x, y, z, flip, m):
    bpy.ops.mesh.primitive_cone_add(radius1=0.30, radius2=0.05, depth=1.5,
                                    location=(x, y, z + 0.55))
    ob = bpy.context.active_object
    ob.name = name
    ob.rotation_euler = (0, flip * 0.95, 0)
    ob.data.materials.append(m)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.20, location=(x, y, z + 0.05))
    bpy.context.active_object.data.materials.append(m)
    bpy.ops.mesh.primitive_cone_add(radius1=0.16, radius2=0.03, depth=0.9,
                                    location=(x + flip * 0.45, y, z + 1.25))
    ob2 = bpy.context.active_object
    ob2.name = name + '_fork'
    ob2.rotation_euler = (0, -flip * 0.5, 0)
    ob2.data.materials.append(m)


def lantern(name, x, y, z, m_cap, night):
    bpy.ops.mesh.primitive_cylinder_add(radius=0.30, depth=0.55, location=(x, y, z))
    ob = bpy.context.active_object
    ob.name = name
    mm = mat(name + '_m', (0.75, 0.08, 0.06), rough=0.5,
             emit=(1.0, 0.25, 0.1) if night else None,
             emit_str=5.0 if night else 0.0)
    ob.data.materials.append(mm)
    for dz in (0.32, -0.32):
        bpy.ops.mesh.primitive_cylinder_add(radius=0.16, depth=0.10, location=(x, y, z + dz))
        bpy.context.active_object.data.materials.append(m_cap)
    bpy.ops.mesh.primitive_cone_add(radius1=0.05, radius2=0.01, depth=0.35,
                                    location=(x, y, z - 0.55))
    bpy.context.active_object.data.materials.append(m_cap)


def eave_led(name, cx, p, m):
    b, d, ez, u = p['b'], p['d'], p['ez'], p['u']
    n = 26
    for i in range(n):
        x = -b + 2 * b * i / (n - 1)
        box(f'{name}_{i}', cx + x, -d * 0.96, eave_z(x, b, ez, u) + 0.10,
            2 * b / n * 0.92, 0.10, 0.09, m)


def build(night=False):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    m_stone = mat('stone', (0.55, 0.54, 0.50), rough=0.85)
    m_dark = mat('stone_dark', (0.16, 0.16, 0.17), rough=0.8)
    m_tile = mat('tile', (0.33, 0.34, 0.36), rough=0.6)
    nt = m_tile.node_tree
    tc = nt.nodes.new('ShaderNodeTexCoord')
    wv = nt.nodes.new('ShaderNodeTexWave')
    bp = nt.nodes.new('ShaderNodeBump')
    wv.inputs['Scale'].default_value = 2.5
    wv.bands_direction = 'X'
    bp.inputs['Strength'].default_value = 0.6
    cr = nt.nodes.new('ShaderNodeValToRGB')
    cr.color_ramp.elements[0].position = 0.42
    cr.color_ramp.elements[0].color = (0.20, 0.21, 0.23, 1)
    cr.color_ramp.elements[1].position = 0.58
    cr.color_ramp.elements[1].color = (0.36, 0.37, 0.40, 1)
    nt.links.new(tc.outputs['Object'], wv.inputs['Vector'])
    nt.links.new(wv.outputs['Fac'], bp.inputs['Height'])
    nt.links.new(bp.outputs['Normal'], nt.nodes['Principled BSDF'].inputs['Normal'])
    nt.links.new(wv.outputs['Fac'], cr.inputs['Fac'])
    nt.links.new(cr.outputs['Color'], nt.nodes['Principled BSDF'].inputs['Base Color'])
    m_red = mat('vermilion', (0.48, 0.10, 0.07), rough=0.6)
    m_white = mat('plaque', (0.92, 0.90, 0.84), rough=0.5,
                  emit=(1.0, 0.85, 0.6) if night else None, emit_str=1.2 if night else 0.0)
    m_gold = mat('gold', (0.83, 0.62, 0.18), rough=0.35, metal=0.8)
    m_silk = mat('silk', (0.72, 0.09, 0.08), rough=0.6)
    m_lat = mat('lattice', (0.42, 0.13, 0.08), rough=0.7,
                emit=(1.0, 0.5, 0.2) if night else None, emit_str=0.35 if night else 0.0)
    m_led = mat('led', (1.0, 0.72, 0.35), rough=0.4,
                emit=(1.0, 0.72, 0.35), emit_str=10.0 if night else 0.0)

    # 柱 + 础
    for sx in (-1, 1):
        for cx in COL_X:
            x = sx * cx
            box('plinth', x, 0, 0.55, 1.35, 1.35, 1.1, m_dark)
            box('shaft', x, 0, (1.1 + COL_TOP) / 2, COL_W, COL_W, COL_TOP - 1.1, m_stone)
            box('cap', x, 0, COL_TOP + 0.12, 1.15, 1.15, 0.25, m_stone)

    # 梁枋
    box('beam_c', 0, 0, 7.6, 9.9, 0.85, 0.9, m_stone)
    for sx in (-1, 1):
        box('beam_s', sx * SIDE_RX, 0, 7.5, 6.6, 0.8, 0.8, m_stone)

    # 匾额 + 花格 + 雕带
    box('plaque_frame', 0, -0.5, 9.5, 5.7, 0.2, 2.3, m_lat)
    box('plaque', 0, -0.62, 9.5, 5.2, 0.25, 1.9, m_white)
    for sx in (-1, 1):
        box('lattice', sx * 3.6, -0.45, 9.5, 2.0, 0.22, 2.2, m_lat)
        box('lattice_s', sx * 7.5, -0.45, 8.5, 3.0, 0.22, 1.6, m_lat)
    box('frieze_lo', 0, -0.47, 8.35, 9.0, 0.22, 0.7, m_stone)
    box('frieze_hi', 0, -0.47, 10.15, 9.8, 0.22, 0.8, m_stone)

    # 屋顶 + 斗拱 + 正脊/鸱吻
    roof('roof_main', 0, MAIN, m_tile)
    dougong('dg_main_f', -MAIN['d'] * 0.8, MAIN['ez'] - 0.85,
            -MAIN['b'] * 0.82, MAIN['b'] * 0.82, 17, m_red)
    dougong('dg_main_b', MAIN['d'] * 0.8, MAIN['ez'] - 0.85,
            -MAIN['b'] * 0.82, MAIN['b'] * 0.82, 17, m_red)
    box('ridge', 0, 0, MAIN['hz'] + 0.2, MAIN['a'] * 1.96, 0.55, 0.5, m_tile)
    for sx in (-1, 1):
        aoFish('chiwen', sx * MAIN['a'] * 0.98, 0, MAIN['hz'] + 0.35, sx, m_stone)
        aoFish('ridge_fish', sx * MAIN['a'] * 0.45, 0, MAIN['hz'] + 0.4, sx * 0.5, m_stone)
    for sx in (-1, 1):
        roof(f'roof_side{sx}', sx * SIDE_RX, SIDE, m_tile)
        dougong(f'dg_side{sx}_f', -SIDE['d'] * 0.8, SIDE['ez'] - 0.75,
                sx * SIDE_RX - SIDE['b'] * 0.78, sx * SIDE_RX + SIDE['b'] * 0.78, 12, m_red)
        dougong(f'dg_side{sx}_b', SIDE['d'] * 0.8, SIDE['ez'] - 0.75,
                sx * SIDE_RX - SIDE['b'] * 0.78, sx * SIDE_RX + SIDE['b'] * 0.78, 12, m_red)
        box(f'ridge_s{sx}', sx * SIDE_RX, 0, SIDE['hz'] + 0.18, SIDE['a'] * 1.9, 0.45, 0.4, m_tile)
        aoFish(f'chiwen_s{sx}', sx * (SIDE_RX + SIDE['a'] * 0.95), 0, SIDE['hz'] + 0.3, sx, m_stone)
    if night:
        eave_led('led_main', 0, MAIN, m_led)
        for sx in (-1, 1):
            eave_led(f'led_side{sx}', sx * SIDE_RX, SIDE, m_led)

    # 红绸 + 绣球
    cu = bpy.data.curves.new('silk', 'CURVE')
    cu.dimensions = '3D'
    cu.bevel_depth = 0.12
    sp = cu.splines.new('BEZIER')
    sp.bezier_points.add(2)
    for bp, (x, z) in zip(sp.bezier_points, [(-4.5, 8.3), (0, 7.5), (4.5, 8.3)]):
        bp.co = (x, -0.7, z)
        bp.handle_left_type = 'AUTO'
        bp.handle_right_type = 'AUTO'
    ob = link(bpy.data.objects.new('silk', cu))
    ob.data.materials.append(m_silk)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.45, location=(0, -0.78, 7.75))
    bpy.context.active_object.data.materials.append(m_silk)

    # 灯笼
    for (x, y, z) in [(-8.3, -2.2, 10.2), (8.3, -2.2, 10.2), (-8.3, 2.2, 10.2), (8.3, 2.2, 10.2),
                      (-10.9, -1.2, 8.6), (10.9, -1.2, 8.6), (-10.9, 1.2, 8.6), (10.9, 1.2, 8.6)]:
        lantern(f'lan{x}_{y}', x, y, z, m_gold, night)

    # 匾额文字
    fonts = glob.glob('/usr/share/fonts/**/*CJK*', recursive=True)
    if fonts:
        fc = bpy.data.curves.new('txt', 'FONT')
        fc.body = '益田西街'
        fc.font = bpy.data.fonts.load(fonts[0])
        fc.size = 1.5
        fc.extrude = 0.03
        fc.align_x = 'CENTER'
        ob = link(bpy.data.objects.new('txt', fc))
        ob.location = (0, -0.8, 8.95)
        ob.rotation_euler = (math.pi / 2, 0, 0)
        ob.data.materials.append(m_gold)

    # 环境 + 相机
    w = bpy.data.worlds.new('w')
    bpy.context.scene.world = w
    bg = w.node_tree.nodes['Background']
    if night:
        bg.inputs[0].default_value = (0.008, 0.010, 0.020, 1)
        bg.inputs[1].default_value = 1.0
    else:
        bg.inputs[0].default_value = (0.35, 0.55, 0.85, 1)
        bg.inputs[1].default_value = 1.0
        bpy.ops.object.light_add(type='SUN', location=(20, -30, 40))
        sun = bpy.context.active_object
        sun.data.energy = 3.0
        sun.rotation_euler = (math.radians(50), 0, math.radians(20))
    cam_d = bpy.data.cameras.new('cam')
    cam_d.lens = 55
    cam = link(bpy.data.objects.new('cam', cam_d))
    cam.location = (0, -42, 6.8)
    cam.rotation_euler = (math.pi / 2, 0, 0)
    bpy.context.scene.camera = cam

    sc = bpy.context.scene
    sc.render.engine = 'CYCLES'
    sc.cycles.device = 'CPU'
    sc.cycles.samples = 48
    sc.cycles.use_denoising = True
    sc.render.resolution_x = 1600
    sc.render.resolution_y = 1000
    tag = 'night' if night else 'day'
    sc.render.filepath = os.path.join(CAPS, f'paifang_{tag}_{TAG}.png')
    bpy.ops.render.render(write_still=True)
    if not night:
        bpy.ops.export_scene.gltf(filepath=os.path.join(MODELS, 'xijie_paifang.glb'),
                                  export_format='GLB', export_apply=True)


build(night=False)
build(night=True)
print('PAIFANG_DONE')