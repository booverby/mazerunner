# Creepy crypt (5.4-8.5 s): candles go out toward the camera, a giant shadow crosses the far wall, its hat rolls in.
# Blender -b --factory-startup --python build_crypt.py -- [--test out_folder]
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
T = sec
COL_X = cell(13)
CAM_Y0, CAM_Y1 = -(cell(11) - 0.3), -(cell(10) + 0.1)
SIDE_Y = -cell(9)            # the side opening to the right of the hall
END_Y = -cell(4.5)           # the dead end

sc = reset()
import_level('dungeon')


def stone(name, scale, dark, light_, mortar, vertical=False):
    m, n, l, b = new_material(name)
    tc = put(n, 'ShaderNodeTexCoord', -1300, 0)
    brick = put(n, 'ShaderNodeTexBrick', -1000, 150, **{'Scale': scale, 'Mortar Size': 0.02, 'Bias': 0.0, 'Brick Width': 0.6, 'Row Height': 0.28})
    brick.inputs['Color1'].default_value = (*dark, 1)
    brick.inputs['Color2'].default_value = (*light_, 1)
    brick.inputs['Mortar'].default_value = (*mortar, 1)
    grime = put(n, 'ShaderNodeTexNoise', -1000, -250, **{'Scale': 2.5, 'Detail': 10.0, 'Roughness': 0.65})
    vec = tc.outputs['Object']
    if vertical:  # walls run both ways: lay bricks along (x + y) and stack them up z
        sep = put(n, 'ShaderNodeSeparateXYZ', -1500, 200)
        l.new(tc.outputs['Object'], sep.inputs[0])
        run = put(n, 'ShaderNodeMath', -1350, 250, operation='ADD')
        l.new(sep.outputs[0], run.inputs[0])
        l.new(sep.outputs[1], run.inputs[1])
        comb = put(n, 'ShaderNodeCombineXYZ', -1200, 200)
        l.new(run.outputs[0], comb.inputs[0])
        l.new(sep.outputs[2], comb.inputs[1])
        vec = comb.outputs[0]
    for t in (brick, grime):
        l.new(vec, t.inputs['Vector'])
    mix = put(n, 'ShaderNodeMix', -650, 100, data_type='RGBA', blend_type='MULTIPLY')
    mix.inputs['Factor'].default_value = 0.7
    l.new(brick.outputs['Color'], mix.inputs[6])
    l.new(grime.outputs['Color'], mix.inputs[7])
    l.new(mix.outputs[2], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.82
    bump = put(n, 'ShaderNodeBump', -350, -250, **{'Strength': 0.7, 'Distance': 0.05})
    mortar_h = put(n, 'ShaderNodeMath', -650, -250, operation='ADD')
    l.new(brick.outputs['Fac'], mortar_h.inputs[0])
    l.new(grime.outputs['Fac'], mortar_h.inputs[1])
    l.new(mortar_h.outputs[0], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


assign([o for o in bpy.data.objects if o.name.startswith('walls')], stone('FilmCryptWall', 1.4, (0.2, 0.17, 0.13), (0.34, 0.29, 0.22), (0.06, 0.05, 0.04), vertical=True))
assign(objects_with('Material_3'), stone('FilmCryptFloor', 0.45, (0.14, 0.12, 0.1), (0.22, 0.19, 0.15), (0.03, 0.025, 0.02)))
ceiling = stone('FilmCryptCeiling', 1.1, (0.1, 0.085, 0.07), (0.16, 0.14, 0.11), (0.03, 0.025, 0.02))
for m in mats_named('Material_7'):
    assign(objects_with(m.name), ceiling)
for name in ('GuideBeam', 'GuideLight', 'GuideOrb', 'GuidePost'):
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name])
for m in mats_named('TorchGlow', 'CandleGlow'):
    glow(m, (1.0, 0.55, 0.18), 25.0)


def centre(o):
    return o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8)


# The level's torches flicker gently.
flames = [centre(o) for m in mats_named('TorchGlow', 'CandleGlow') for o in objects_with(m.name)]
for i, p in enumerate(flames):
    lt = light(f'Torch{i}', 'POINT', p, 90, (1.0, 0.55, 0.2), shadow_soft_size=0.08)
    for f in range(T(5.4), T(8.5) + 1, 3):
        lt.data.energy = 90 * (0.8 + 0.2 * math.sin(f * 1.7 + i) * math.sin(f * 0.6 + i * 3))
        lt.data.keyframe_insert('energy', frame=f)

# Candles line both walls of the hall. They go out one by one, from the far end toward the camera.
wax, _, _, wb = new_material('FilmWax')
wb.inputs['Base Color'].default_value = (0.75, 0.7, 0.55, 1)
inp(wb, 'Subsurface Weight', 'Subsurface').default_value = 0.5
flame_m, _, _, fb = new_material('FilmFlame')
glow(flame_m, (1.0, 0.6, 0.2), 40.0)
hall = []
y = END_Y - 1.0
k = 0
while y > CAM_Y1 - 0.5:
    for side in (-1, 1):
        if side == 1 and abs(y - SIDE_Y) < 2.3:
            continue                     # no candles in front of the side opening
        h = 0.25 + 0.2 * ((k * 7) % 3)
        x = COL_X + side * 1.55
        bpy.ops.mesh.primitive_cylinder_add(radius=0.045, depth=h, vertices=16, location=(x, y + 0.1 * side, h / 2))
        bpy.context.object.data.materials.append(wax)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.025, location=(x, y + 0.1 * side, h + 0.04), segments=12, ring_count=8)
        flame = bpy.context.object
        flame.scale = (1, 1, 1.8)
        flame.data.materials.append(flame_m)
        lt = light(f'Candle{k}', 'POINT', (x, y + 0.1 * side, h + 0.12), 18, (1.0, 0.58, 0.22), shadow_soft_size=0.03)
        hall.append((y, flame, lt))
        k += 1
    y -= 2.2
hall.sort(key=lambda c: -c[0])
for i, (cy, flame, lt) in enumerate(hall):
    out_at = 6.0 + 1.5 * i / max(1, len(hall) - 1)
    for t, v, sz in ((5.4, 18, 1.0), (out_at, 18, 1.0), (out_at + 0.05, 30, 1.3), (out_at + 0.1, 0, 0.0)):
        lt.data.energy = v
        lt.data.keyframe_insert('energy', frame=T(t))
        flame.scale = (sz, sz, 1.8 * sz)
        flame.keyframe_insert('scale', frame=T(t))
print('TORCHES', len(flames), 'CANDLES', len(hall))

world((0.002, 0.0015, 0.001), 1.0, fog_density=0.0)
bpy.ops.mesh.primitive_cube_add(size=1, location=(COL_X, (CAM_Y0 + END_Y) / 2, 1.7))
dust = bpy.context.object
dust.name = 'CryptDust'
dust.scale = (14, abs(CAM_Y0 - END_Y) + 10, 3.4)
dm = bpy.data.materials.new('FilmDust')
dm.use_nodes = True
dn = dm.node_tree.nodes
dn.remove(next(x for x in dn if x.type == 'BSDF_PRINCIPLED'))
dv = put(dn, 'ShaderNodeVolumePrincipled', 0, 0)
dv.inputs['Color'].default_value = (0.9, 0.75, 0.6, 1)
dv.inputs['Density'].default_value = 0.025
dv.inputs['Anisotropy'].default_value = 0.5
dm.node_tree.links.new(dv.outputs[0], next(x for x in dn if x.type == 'OUTPUT_MATERIAL').inputs['Volume'])
dust.data.materials.append(dm)
eevee(samples=int(os.environ.get('SAMPLES', 64)), bloom=0.8, exposure=1.0)

# --- The Speedster crosses the side opening; a lamp behind it throws its shadow huge across the hall's left wall.
spd = Speedster(os.environ.get('SPEEDSTER'))
spd.eyes(T(5.4), (1.0, 0.15, 0.1), 2.0)
spd.horror(T(5.4), 0.6)
for f in range(T(5.4), T(8.5) + 1):
    t = f / FPS
    u = min(1.0, max(0.0, (t - 6.5) / 0.7))
    yy = SIDE_Y + 2.6 - 5.2 * u
    spd.place(f, cell(14) + 0.6, yy if 6.4 < t < 7.3 else SIDE_Y + 30, facing=math.radians(180), lean=0.2)
    spd.pose(f, t * math.tau * 2.4, 1.0, 1.0)
caster = light('ShadowLamp', 'SPOT', (cell(15) + 1.2, SIDE_Y, 1.0), 4000, (1.0, 0.6, 0.3), spot_size=math.radians(80), spot_blend=0.3, shadow_soft_size=0.02)
look_at(caster, (COL_X - 2.0, SIDE_Y, 1.6))

# --- Its top hat rolls out of the junction toward the camera and topples.
hm, _, _, hb = new_material('FilmHat')
hb.inputs['Base Color'].default_value = (0.012, 0.01, 0.014, 1)
hb.inputs['Roughness'].default_value = 0.7
hat = bpy.data.objects.new('RollingHat', None)
sc.collection.objects.link(hat)
bpy.ops.mesh.primitive_cylinder_add(radius=0.24, depth=0.46, vertices=48, location=(0, 0, 0.23))
crown = bpy.context.object
bpy.ops.mesh.primitive_cylinder_add(radius=0.42, depth=0.035, vertices=48, location=(0, 0, 0.0))
brim = bpy.context.object
bpy.ops.mesh.primitive_cylinder_add(radius=0.245, depth=0.06, vertices=48, location=(0, 0, 0.06))
band = bpy.context.object
bm, _, _, bb = new_material('FilmHatBand')
bb.inputs['Base Color'].default_value = (0.35, 0.02, 0.03, 1)
for part, mat in ((crown, hm), (brim, hm), (band, bm)):
    part.data.materials.append(mat)
    part.parent = hat
    bpy.ops.object.select_all(action='DESELECT')
    part.select_set(True)
    bpy.context.view_layer.objects.active = part
    bpy.ops.object.shade_smooth()
HAT_START, HAT_STOP = SIDE_Y, CAM_Y1 + 3.0
for f in range(T(5.4), T(8.5) + 1):
    t = f / FPS
    if t < 7.05:
        hat.location = (COL_X + 3.0, HAT_START, -3.0)        # hidden below the floor until it appears
        hat.rotation_euler = (0, math.radians(90), 0)
    else:
        u = min(1.0, (t - 7.05) / 1.05)
        e = 1 - (1 - u) ** 3
        y = HAT_START + (HAT_STOP - HAT_START) * e
        dx = 3.0 * (1 - min(1.0, (t - 7.05) / 0.3))          # comes in from the side passage
        roll = ((HAT_START - y) + dx) / 0.42
        wobble = 0.25 * math.sin(t * 9) * (1 - e)
        topple = max(0.0, (t - 8.05) / 0.3)
        hat.location = (COL_X + dx + wobble * 0.2, y, 0.42 * (1 - min(1.0, topple)) + 0.02)
        hat.rotation_euler = (roll, math.radians(90) * (1 - min(1.0, topple)), wobble)
    hat.keyframe_insert('location', frame=f)
    hat.keyframe_insert('rotation_euler', frame=f)

# --- Camera: a slow, low push down the vaulted hall.
cam = camera('CryptCam', lens=26)
for f in range(T(5.4), T(8.5) + 1):
    t = f / FPS
    u = (t - 5.4) / 3.1
    e = u * u * (3 - 2 * u)
    cam.location = (COL_X + 0.15 * math.sin(t * 0.8), CAM_Y0 + (CAM_Y1 - CAM_Y0) * e, 1.05)
    look_at(cam, (COL_X - 0.4, cam.location.y + 10, 1.2 + 0.15 * math.sin(t * 0.7)))
    cam.keyframe_insert('location', frame=f)
    cam.keyframe_insert('rotation_euler', frame=f)

# Out of black on the cut.
vs = sc.view_settings
for t, v in ((5.4, -8.0), (5.62, 0.4)):
    vs.exposure = v
    vs.keyframe_insert('exposure', frame=T(t))
sc.frame_start, sc.frame_end = T(5.4), T(8.5) - 1

out = save('crypt')
print('SAVED', out)

if '--test' in ARGS:
    folder = ARGS[ARGS.index('--test') + 1]
    sc.render.resolution_percentage = 50
    for t in (5.8, 6.8, 7.4, 8.3):
        render_still(os.path.join(folder, f'crypt_{t:.1f}.png'), T(t))
    print('TEST DONE')
