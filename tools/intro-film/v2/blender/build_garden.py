# Haunted garden (0-5.4 s): darkness and a flickering flashlight, a swoop over the maze, a steaming footprint.
# Blender -b --factory-startup --python build_garden.py -- [--test out_folder]
import bpy, math, os, sys, random
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
T = sec
rng = random.Random(7)

sc = reset()
import_level('garden')

# --- Surfaces ---------------------------------------------------------------
def hedge():
    m, n, l, b = new_material('FilmHedge')
    tc = put(n, 'ShaderNodeTexCoord', -1300, 0)
    leaf = put(n, 'ShaderNodeTexVoronoi', -1000, 150, **{'Scale': 26.0, 'Randomness': 1.0})
    big = put(n, 'ShaderNodeTexNoise', -1000, -200, **{'Scale': 0.8, 'Detail': 6.0})
    for t in (leaf, big):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    ramp = put(n, 'ShaderNodeValToRGB', -700, 200)
    ramp.color_ramp.elements[0].color = (0.004, 0.018, 0.006, 1)
    ramp.color_ramp.elements[1].color = (0.05, 0.13, 0.035, 1)
    l.new(leaf.outputs['Distance'], ramp.inputs['Fac'])
    tint = put(n, 'ShaderNodeMix', -450, 150, data_type='RGBA', blend_type='MULTIPLY')
    tint.inputs['Factor'].default_value = 0.6
    l.new(ramp.outputs['Color'], tint.inputs[6])
    shade = put(n, 'ShaderNodeValToRGB', -700, -200)
    shade.color_ramp.elements[0].color = (0.45, 0.5, 0.45, 1)
    shade.color_ramp.elements[1].color = (1.0, 1.0, 0.9, 1)
    l.new(big.outputs['Fac'], shade.inputs['Fac'])
    l.new(shade.outputs['Color'], tint.inputs[7])
    l.new(tint.outputs[2], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.55
    inp(b, 'Subsurface Weight', 'Subsurface').default_value = 0.2
    if 'Subsurface Radius' in b.inputs:
        b.inputs['Subsurface Radius'].default_value = (0.2, 0.6, 0.1)
    bump = put(n, 'ShaderNodeBump', -300, -300, **{'Strength': 0.6, 'Distance': 0.04})
    l.new(leaf.outputs['Distance'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def ground():
    m, n, l, b = new_material('FilmMud')
    tc = put(n, 'ShaderNodeTexCoord', -1200, 0)
    nz = put(n, 'ShaderNodeTexNoise', -900, 100, **{'Scale': 0.6, 'Detail': 10.0, 'Roughness': 0.65})
    wet = put(n, 'ShaderNodeTexNoise', -900, -250, **{'Scale': 0.25, 'Detail': 3.0})
    for t in (nz, wet):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    ramp = put(n, 'ShaderNodeValToRGB', -600, 150)
    ramp.color_ramp.elements[0].color = (0.012, 0.01, 0.006, 1)
    ramp.color_ramp.elements[1].color = (0.06, 0.05, 0.03, 1)
    l.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    l.new(ramp.outputs['Color'], b.inputs['Base Color'])
    puddle = put(n, 'ShaderNodeMapRange', -600, -250, **{'From Min': 0.5, 'From Max': 0.56, 'To Min': 0.75, 'To Max': 0.05})
    l.new(wet.outputs['Fac'], puddle.inputs['Value'])
    l.new(puddle.outputs['Result'], b.inputs['Roughness'])
    bump = put(n, 'ShaderNodeBump', -300, -300, **{'Strength': 0.5})
    l.new(nz.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


assign([o for o in bpy.data.objects if o.name.startswith('walls')], hedge())
for m in mats_named('Material_2'):
    mix = next((x for x in m.node_tree.nodes if x.type == 'MIX'), None)
    if mix:
        mix.blend_type = 'MULTIPLY'
        mix.inputs['Factor'].default_value = 1.0
        mix.inputs[7].default_value = (0.05, 0.14, 0.035, 1)
for name in ('GuideBeam', 'GuideLight', 'GuideOrb', 'GuidePost'):
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name])
assign(objects_with('Material_0'), ground())
for m in mats_named('LampGlow'):
    glow(m, (1.0, 0.62, 0.25), 18.0)


def centre(o):
    return o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8)


for i, o in enumerate(o for m in mats_named('LampGlow') for o in objects_with(m.name)):
    light(f'Lamp{i}', 'POINT', centre(o), 220, (1.0, 0.6, 0.28), shadow_soft_size=0.1)

# --- Night sky, moon and mist ----------------------------------------------
world((0.012, 0.02, 0.045), 1.0, fog_density=0.012, fog_color=(0.55, 0.65, 0.85), anisotropy=0.4)
moon_light = light('MoonLight', 'SUN', (0, 0, 30), 2.2, (0.6, 0.72, 1.0), angle=math.radians(1.5))
moon_light.rotation_euler = (math.radians(55), 0, math.radians(200))
bpy.ops.mesh.primitive_uv_sphere_add(radius=6, location=(-40, 70, 45), segments=48, ring_count=24)
moon = bpy.context.object
moon.name = 'Moon'
mm, _, _, mb = new_material('FilmMoon')
mb.inputs['Base Color'].default_value = (0.8, 0.85, 1.0, 1)
glow(mm, (0.8, 0.88, 1.0), 6.0)
moon.data.materials.append(mm)
setting(moon, 'visible_volume_scatter', False)
eevee(samples=int(os.environ.get('SAMPLES', 64)), bloom=0.8, exposure=1.0)

# Fireflies: small glowing dots that drift.
fm, _, _, fb = new_material('FilmFirefly')
fb.inputs['Base Color'].default_value = (0.7, 1.0, 0.3, 1)
glow(fm, (0.75, 1.0, 0.35), 30.0)
for i in range(70):
    x, y = rng.uniform(2, 48), -rng.uniform(2, 40)
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.03, location=(x, y, rng.uniform(0.4, 2.6)), segments=8, ring_count=6)
    f = bpy.context.object
    f.name = f'Firefly{i}'
    f.data.materials.append(fm)
    for frame in range(0, T(5.4) + 1, 10):
        f.location = (x + 0.4 * math.sin(frame * 0.05 + i), y + 0.4 * math.cos(frame * 0.04 + i * 2), f.location.z + 0.02 * math.sin(frame * 0.1 + i))
        f.keyframe_insert('location', frame=frame)

# --- Speedster: a dark shape that runs along row 5 -------------------------
spd = Speedster(os.environ.get('SPEEDSTER'))
ROW5 = -cell(5)
spd.eyes(0, (1.0, 0.15, 0.1), 3.0)
spd.horror(0, 0.0)
for f in range(0, T(5.4) + 1):
    t = f / FPS
    u = min(1.0, max(0.0, (t - 2.55) / 1.25))
    x = cell(0.4) + (cell(6.5) - cell(0.4)) * u
    spd.place(f, x, ROW5, facing=math.radians(90), lean=0.25)   # facing +X, the way it runs
    spd.pose(f, t * math.tau * 2.8, 1.0, 1.0)

# --- Footprint, still steaming --------------------------------------------
PRINT = Vector((cell(3) + 1.2, ROW5 + 0.25, 0.0))
pm, _, _, pb = new_material('FilmPrint')
pb.inputs['Base Color'].default_value = (0.004, 0.003, 0.002, 1)
pb.inputs['Roughness'].default_value = 0.08
for k, (dx, dy) in enumerate(((0.0, 0.0), (0.34, 0.07))):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=0.5, location=PRINT + Vector((dx, dy, -0.015)), segments=24, ring_count=12)
    o = bpy.context.object
    o.name = f'Footprint{k}'
    o.scale = (0.3, 0.16, 0.04) if k == 0 else (0.14, 0.13, 0.035)
    o.data.materials.append(pm)
bpy.ops.mesh.primitive_cube_add(size=1, location=PRINT + Vector((0.1, 0, 0.45)))
steam = bpy.context.object
steam.name = 'Steam'
steam.scale = (0.7, 0.6, 0.9)
sm = bpy.data.materials.new('FilmSteam')
sm.use_nodes = True
sn, sl = sm.node_tree.nodes, sm.node_tree.links
sn.remove(next(x for x in sn if x.type == 'BSDF_PRINCIPLED'))
vol = put(sn, 'ShaderNodeVolumePrincipled', 0, 0)
vol.inputs['Color'].default_value = (0.8, 0.85, 0.9, 1)
noise = put(sn, 'ShaderNodeTexNoise', -600, 0, noise_dimensions='4D', **{'Scale': 3.0, 'Detail': 4.0})
grad = put(sn, 'ShaderNodeTexGradient', -600, -300, gradient_type='SPHERICAL')
tcs = put(sn, 'ShaderNodeTexCoord', -900, 0)
sl.new(tcs.outputs['Object'], noise.inputs['Vector'])
sl.new(tcs.outputs['Object'], grad.inputs['Vector'])
mul = put(sn, 'ShaderNodeMath', -300, 0, operation='MULTIPLY')
sl.new(noise.outputs['Fac'], mul.inputs[0])
sl.new(grad.outputs['Fac'], mul.inputs[1])
dens = put(sn, 'ShaderNodeMath', -150, 0, operation='MULTIPLY')
dens.inputs[1].default_value = 18.0
sl.new(mul.outputs[0], dens.inputs[0])
sl.new(dens.outputs[0], vol.inputs['Density'])
sl.new(vol.outputs[0], next(x for x in sn if x.type == 'OUTPUT_MATERIAL').inputs['Volume'])
noise.inputs['W'].default_value = 0.0
noise.inputs['W'].keyframe_insert('default_value', frame=T(4.0))
noise.inputs['W'].default_value = 1.5
noise.inputs['W'].keyframe_insert('default_value', frame=T(5.4))
steam.data.materials.append(sm)

# --- Cameras ---------------------------------------------------------------
flash = light('Flashlight', 'SPOT', (0, 0, 0), 0, (0.85, 0.93, 1.0), spot_size=math.radians(50), spot_blend=0.6, shadow_soft_size=0.05)


def follow(cam_obj):
    flash.parent = cam_obj
    flash.location = (0.25, -0.25, 0.1)
    flash.rotation_euler = (0, 0, 0)


def bind(cam_obj, frame):
    marker = sc.timeline_markers.new(cam_obj.name, frame=frame)
    marker.camera = cam_obj


# Shot 1, 0-2.2 s: nose to the hedge, the flashlight stutters on.
c1 = camera('GardenDark', lens=28)
c1.location = (cell(5), -5.7, 1.55)
look_at(c1, (cell(5) + 0.3, -3.9, 1.6))
for f in range(0, T(2.2)):
    t = f / FPS
    c1.location.x = cell(5) + 0.08 * t
    c1.keyframe_insert('location', frame=f)
bind(c1, 0)
follow(c1)


def flash_power(frame, value):
    flash.data.energy = value
    flash.data.keyframe_insert('energy', frame=frame)


for t, v in ((0, 0), (1.2, 0), (1.23, 120), (1.3, 10), (1.42, 0), (1.47, 160), (1.55, 30), (1.62, 0), (1.66, 140), (2.15, 170)):
    flash_power(T(t), v)

# Shot 2, 2.2-4.2 s: a swoop down over the maze while something runs below.
c2 = camera('GardenSwoop', lens=22)
for f in range(T(2.2), T(4.2) + 1):
    u = (f - T(2.2)) / (T(4.2) - T(2.2))
    e = u * u * (3 - 2 * u)
    c2.location = Vector((cell(0.6), -cell(1.2), 11.0)).lerp(Vector((cell(2.2), -cell(3.6), 5.2)), e)
    target = Vector((cell(3.0), -cell(5.4), 0.0)).lerp(Vector((cell(5.5), -cell(5.2), 0.8)), e)
    look_at(c2, target, roll=math.radians(-6) * (1 - e))
    c2.keyframe_insert('location', frame=f)
    c2.keyframe_insert('rotation_euler', frame=f)
bind(c2, T(2.2))
flash_power(T(2.2), 0)

# Shot 3, 4.2-5.4 s: down at ground level, a footprint that is still steaming.
c3 = camera('GardenPrint', lens=32)
for f in range(T(4.2), T(5.4) + 1):
    u = (f - T(4.2)) / (T(5.4) - T(4.2))
    c3.location = PRINT + Vector((-1.5 + 0.4 * u, -0.35, 0.75 - 0.1 * u))
    look_at(c3, PRINT + Vector((0.2, 0.05, 0.05)))
    c3.keyframe_insert('location', frame=f)
    c3.keyframe_insert('rotation_euler', frame=f)
bind(c3, T(4.2))
low = light('PrintLight', 'SPOT', PRINT + Vector((-1.5, -1.8, 1.4)), 0, (0.85, 0.93, 1.0), spot_size=math.radians(40), spot_blend=0.8)
look_at(low, PRINT)
low.data.energy = 0
low.data.keyframe_insert('energy', frame=T(4.19))
low.data.energy = 260
low.data.keyframe_insert('energy', frame=T(4.2))

# The intro opens black: dark until the flashlight comes on.
sc.view_settings.exposure = 1.0
sc.frame_start, sc.frame_end = 0, T(5.4) - 1

out = save('garden')
print('SAVED', out)

if '--test' in ARGS:
    folder = ARGS[ARGS.index('--test') + 1]
    sc.render.resolution_percentage = 50
    for t in (1.5, 2.6, 3.3, 4.0, 4.9):
        render_still(os.path.join(folder, f'garden_{t:.1f}.png'), T(t))
    print('TEST DONE')
