# Ghost cave shots (8.5-13.1 s): the empty corridor, the eyes, the attack.
# Blender -b --factory-startup --python build_cave.py -- [--test out_folder]
import bpy, math, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import *
from mathutils import Vector

ARGS = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
ROW_Y = -cell(9)          # the corridor along row 9
FAR_X = cell(11)          # where the Speedster waits
CAM_X0, CAM_X1 = cell(8) - 1, cell(8) + 0.5

sc = reset()
import_level('ice')

# --- Surfaces ---------------------------------------------------------------
def ice_wall():
    m, n, l, b = new_material('FilmIceWall')
    tc = put(n, 'ShaderNodeTexCoord', -1400, 0)
    noise = put(n, 'ShaderNodeTexNoise', -1100, 200, **{'Scale': 0.55, 'Detail': 10.0, 'Roughness': 0.62})
    fine = put(n, 'ShaderNodeTexNoise', -1100, -150, **{'Scale': 9.0, 'Detail': 6.0, 'Roughness': 0.5})
    vor = put(n, 'ShaderNodeTexVoronoi', -1100, -450, feature='DISTANCE_TO_EDGE', **{'Scale': 0.7, 'Randomness': 1.0})
    for t in (noise, fine):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    warp = put(n, 'ShaderNodeVectorMath', -1250, -450, operation='MULTIPLY_ADD')
    warp.inputs[1].default_value = (0.35, 0.35, 0.35)
    l.new(noise.outputs['Color'], warp.inputs[0])
    l.new(tc.outputs['Object'], warp.inputs[2])
    l.new(warp.outputs[0], vor.inputs['Vector'])
    mask_noise = put(n, 'ShaderNodeTexNoise', -1100, -750, **{'Scale': 0.35, 'Detail': 2.0})
    l.new(tc.outputs['Object'], mask_noise.inputs['Vector'])
    mask = put(n, 'ShaderNodeMapRange', -900, -750, **{'From Min': 0.52, 'From Max': 0.62})
    l.new(mask_noise.outputs['Fac'], mask.inputs['Value'])
    ramp = put(n, 'ShaderNodeValToRGB', -800, 250)
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.32, (0.004, 0.03, 0.08, 1)
    e[1].position, e[1].color = 0.72, (0.18, 0.48, 0.72, 1)
    mid = e.new(0.52); mid.color = (0.03, 0.16, 0.34, 1)
    l.new(noise.outputs['Fac'], ramp.inputs['Fac'])
    edge = put(n, 'ShaderNodeMapRange', -800, -450, **{'From Min': 0.0, 'From Max': 0.012, 'To Min': 1.0, 'To Max': 0.0})
    l.new(vor.outputs['Distance'], edge.inputs['Value'])
    crack = put(n, 'ShaderNodeMath', -650, -500, operation='MULTIPLY')
    l.new(edge.outputs['Result'], crack.inputs[0])
    l.new(mask.outputs['Result'], crack.inputs[1])
    col = put(n, 'ShaderNodeMix', -500, 200, data_type='RGBA', blend_type='SCREEN')
    col.inputs['Factor'].default_value = 0.0
    l.new(crack.outputs[0], col.inputs['Factor'])
    l.new(ramp.outputs['Color'], col.inputs[6])
    col.inputs[7].default_value = (0.5, 0.85, 1.0, 1)
    l.new(col.outputs[2], b.inputs['Base Color'])
    rough = put(n, 'ShaderNodeMapRange', -500, -100, **{'To Min': 0.04, 'To Max': 0.38})
    l.new(fine.outputs['Fac'], rough.inputs['Value'])
    l.new(rough.outputs['Result'], b.inputs['Roughness'])
    inp(b, 'Subsurface Weight', 'Subsurface').default_value = 0.25
    if 'Subsurface Radius' in b.inputs:
        b.inputs['Subsurface Radius'].default_value = (0.2, 0.55, 1.0)
    inp(b, 'Coat Weight', 'Coat').default_value = 0.2
    inp(b, 'Coat Roughness').default_value = 0.04
    inp(b, 'Emission Color', 'Emission').default_value = (0.25, 0.8, 1.0, 1)
    em = put(n, 'ShaderNodeMath', -500, -450, operation='MULTIPLY', **{})
    em.inputs[1].default_value = 0.6
    l.new(crack.outputs[0], em.inputs[0])
    l.new(em.outputs[0], inp(b, 'Emission Strength'))
    bump = put(n, 'ShaderNodeBump', -300, -250, **{'Strength': 0.35, 'Distance': 0.08})
    l.new(noise.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def ice_floor():
    m, n, l, b = new_material('FilmIceFloor')
    tc = put(n, 'ShaderNodeTexCoord', -1200, 0)
    vor = put(n, 'ShaderNodeTexVoronoi', -900, -300, feature='DISTANCE_TO_EDGE', **{'Scale': 0.45})
    scratch = put(n, 'ShaderNodeTexNoise', -900, 100, **{'Scale': 14.0, 'Detail': 4.0})
    for t in (vor, scratch):
        l.new(tc.outputs['Object'], t.inputs['Vector'])
    b.inputs['Base Color'].default_value = (0.02, 0.09, 0.16, 1)
    rough = put(n, 'ShaderNodeMapRange', -600, 100, **{'To Min': 0.02, 'To Max': 0.14})
    l.new(scratch.outputs['Fac'], rough.inputs['Value'])
    l.new(rough.outputs['Result'], b.inputs['Roughness'])
    crack = put(n, 'ShaderNodeMapRange', -600, -300, **{'From Max': 0.004, 'To Min': 0.06, 'To Max': 0.0})
    l.new(vor.outputs['Distance'], crack.inputs['Value'])
    inp(b, 'Emission Color', 'Emission').default_value = (0.3, 0.85, 1.0, 1)
    l.new(crack.outputs['Result'], inp(b, 'Emission Strength'))
    inp(b, 'Coat Weight', 'Coat').default_value = 1.0
    inp(b, 'Coat Roughness').default_value = 0.02
    return m


def snow():
    m, n, l, b = new_material('FilmSnow')
    b.inputs['Base Color'].default_value = (0.75, 0.84, 0.95, 1)
    b.inputs['Roughness'].default_value = 0.75
    inp(b, 'Subsurface Weight', 'Subsurface').default_value = 0.4
    tc = put(n, 'ShaderNodeTexCoord', -900, 0)
    nz = put(n, 'ShaderNodeTexNoise', -700, -200, **{'Scale': 6.0, 'Detail': 8.0})
    l.new(tc.outputs['Object'], nz.inputs['Vector'])
    bump = put(n, 'ShaderNodeBump', -400, -200, **{'Strength': 0.3})
    l.new(nz.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


def clear_ice():
    m, n, l, b = new_material('FilmClearIce')
    b.inputs['Base Color'].default_value = (0.6, 0.88, 1.0, 1)
    b.inputs['Roughness'].default_value = 0.06
    b.inputs['IOR'].default_value = 1.31
    inp(b, 'Transmission Weight', 'Transmission').default_value = 1.0
    m.surface_render_method = 'DITHERED' if hasattr(m, 'surface_render_method') else None
    return m


def rock():
    m, n, l, b = new_material('FilmCeiling')
    tc = put(n, 'ShaderNodeTexCoord', -900, 0)
    nz = put(n, 'ShaderNodeTexNoise', -700, 0, **{'Scale': 1.2, 'Detail': 12.0, 'Roughness': 0.7})
    l.new(tc.outputs['Object'], nz.inputs['Vector'])
    ramp = put(n, 'ShaderNodeValToRGB', -450, 100)
    ramp.color_ramp.elements[0].color = (0.005, 0.012, 0.025, 1)
    ramp.color_ramp.elements[1].color = (0.06, 0.13, 0.2, 1)
    l.new(nz.outputs['Fac'], ramp.inputs['Fac'])
    l.new(ramp.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.45
    bump = put(n, 'ShaderNodeBump', -300, -250, **{'Strength': 0.8})
    l.new(nz.outputs['Fac'], bump.inputs['Height'])
    l.new(bump.outputs['Normal'], b.inputs['Normal'])
    return m


wall_objs = [o for o in bpy.data.objects if o.name.startswith('walls')]
assign(wall_objs, ice_wall())
assign([o for o in bpy.data.objects if o.name.startswith('ceiling-cave')], rock())
assign(objects_with('Material_2'), ice_floor())
snow_mat = snow()
for m in mats_named('Snow'):
    assign(objects_with(m.name), snow_mat)
ice_mat = clear_ice()
for m in mats_named('Ice', 'ClearIce'):
    assign(objects_with(m.name), ice_mat)
for m in mats_named('CrystalGlow'):
    glow(m, (0.3, 0.95, 1.0), 6.0)
for m in mats_named('LampGlow'):
    glow(m, (0.55, 0.9, 1.0), 10.0)

# Real light from the crystals and frozen lanterns, so they light the ice around them.
def centre(o):
    return o.matrix_world @ (sum((Vector(c) for c in o.bound_box), Vector()) / 8)

for i, o in enumerate(objects_with(mats_named('CrystalGlow')[0].name) if mats_named('CrystalGlow') else []):
    light(f'Crystal{i}', 'POINT', centre(o) + Vector((0, 0, 0.25)), 60, (0.3, 0.9, 1.0), shadow_soft_size=0.3)
for i, o in enumerate(o for m in mats_named('LampGlow') for o in objects_with(m.name)):
    light(f'Lantern{i}', 'POINT', centre(o), 60, (0.55, 0.88, 1.0), shadow_soft_size=0.15)

# --- Atmosphere -------------------------------------------------------------
world((0.006, 0.014, 0.03), 1.0, fog_density=0.03, fog_color=(0.45, 0.7, 1.0), anisotropy=0.5)
eevee(samples=int(os.environ.get('SAMPLES', 64)), bloom=0.7, exposure=1.0)

# --- Speedster --------------------------------------------------------------
spd = Speedster(os.environ.get('SPEEDSTER'))
FACE = math.radians(-90)          # faces down the corridor, toward the camera
T = sec

# Waits in the dark at the far end, eyes shut.
spd.place(T(8.5), FAR_X, ROW_Y, facing=FACE)
spd.place(T(11.65), FAR_X, ROW_Y, facing=FACE)
spd.horror(T(8.5), 0.0)
spd.eyes(T(8.5), (0.2, 1.0, 1.0), 0.0)
spd.eyes(T(9.95), (0.2, 1.0, 1.0), 0.0)
spd.eyes(T(10.2), (0.2, 1.0, 1.0), 9.0)          # the eyes open in the beam
for a, b in ((10.85, 10.9), (11.0, 11.05)):      # a double blink
    spd.eyes(T(a), (0.2, 1.0, 1.0), 0.0)
    spd.eyes(T(b), (0.2, 1.0, 1.0), 9.0)
spd.horror(T(11.2), 0.0)
spd.horror(T(11.5), 0.25)                        # the smile widens in the dark
for f in range(T(8.5), T(11.7)):
    spd.pose(f, 0.0, 0.0, 0.0)

# Second hit: it is already running, much closer.
RUN_FROM, RUN_TO = cell(8) + 7.5, CAM_X1 + 1.6
steps = T(13.1) - T(11.7)
for k in range(steps + 1):
    f = T(11.7) + k
    u = k / steps
    x = RUN_FROM + (RUN_TO - RUN_FROM) * (u ** 0.85)
    spd.place(f, x, ROW_Y, facing=FACE, lean=0.22)
    spd.pose(f, (f / FPS) * math.tau * 2.4, 1.0, 1.0)
spd.horror(T(11.7), 0.4)
spd.horror(T(12.15), 1.0)                        # the smile tears open
spd.eyes(T(11.7), (1.0, 0.12, 0.08), 4.0)

# --- Camera and flashlight --------------------------------------------------
cam = camera('CaveCam', lens=24)
flash = light('Flashlight', 'SPOT', (0, 0, 0), 700, (0.82, 0.93, 1.0), spot_size=math.radians(46), spot_blend=0.75, shadow_soft_size=0.05)
flash.data.use_custom_distance = True
flash.data.cutoff_distance = 9.0
flash.parent = cam
flash.location = (0.25, -0.25, 0.1)
flash.rotation_euler = (math.radians(2), math.radians(-2), 0)


def place_camera(frame, x, yaw=0.0, pitch=0.0, roll=0.0, eye=1.6, z_off=0.0):
    cam.location = (x, ROW_Y + z_off, eye)
    cam.rotation_euler = (math.radians(90) + pitch, roll, math.radians(-90) + yaw)
    cam.keyframe_insert('location', frame=frame)
    cam.keyframe_insert('rotation_euler', frame=frame)


for f in range(T(8.5), T(13.1) + 1):
    t = f / FPS
    u = min(1.0, (t - 8.5) / 3.2)
    x = CAM_X0 + (CAM_X1 - CAM_X0) * (u * u * (3 - 2 * u))
    shake = 0.0 if t < 12.0 else 0.035 * min(1.0, (t - 12.0) / 0.8)
    place_camera(f, x, yaw=0.03 * math.sin(t * 1.3) + shake * math.sin(t * 47),
                 pitch=0.02 + shake * math.sin(t * 53), roll=shake * 0.5 * math.sin(t * 31),
                 z_off=shake * math.sin(t * 61))


def flash_power(frame, value):
    flash.data.energy = value
    flash.data.keyframe_insert('energy', frame=frame)


flash_power(T(8.5), 700)
for a, v in ((11.3, 700), (11.33, 60), (11.38, 600), (11.42, 0)):   # the flashlight dies
    flash_power(T(a), v)
flash_power(T(11.66), 0)
flash_power(T(11.7), 650)                       # and snaps back on at the second hit
flash_power(T(12.9), 280)
flash_power(T(13.05), 0)

sc.frame_start, sc.frame_end = T(8.5), T(13.1)
for o in bpy.data.objects:
    for fc in (o.animation_data.action.fcurves if o.animation_data and o.animation_data.action and hasattr(o.animation_data.action, 'fcurves') else []):
        for kp in fc.keyframe_points:
            kp.interpolation = 'LINEAR'

out = save('cave')
print('SAVED', out)

if '--test' in ARGS:
    folder = ARGS[ARGS.index('--test') + 1]
    sc.render.resolution_percentage = 50
    for t in (9.0, 10.5, 11.9, 12.7):
        render_still(os.path.join(folder, f'cave_{t:.1f}.png'), T(t))
    print('TEST DONE')
